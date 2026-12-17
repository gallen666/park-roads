"""Read public market publications. No enterprise profiles, contact details or credentials."""
import argparse
import csv
import io
import json
import re
import subprocess
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import quote, urlencode, urljoin, urlsplit
from xml.etree import ElementTree

from bs4 import BeautifulSoup

from brazil import collect_pncp
from world_bank import collect_world_bank
from global_supply import collect_supply

EEN = 'https://een.ec.europa.eu/partnering-opportunities'
HK = 'https://pcms2.gld.gov.hk/iportal/TenderNotice.xml'
CANADA = 'https://canadabuys.canada.ca/opendata/pub/openTenderNotice-ouvertAvisAppelOffres.csv'
EEN_TYPES = {'demand': ('Business request', 'BR', '4294', 'EEN Business Request'),
             'supply': ('Business offer', 'BO', '4330', 'EEN Business Offer')}
HK_SOURCE = 'HK GLD e-Tender Box'
CA_SOURCE = 'CanadaBuys'
# Keep the two existing commercial buyer cases in scope while valid. Their
# original pages must still validate on every run, including ID and status.
TRACKED = {
    'BRSI20261202032': 'slovenian-agricultural-cooperative-seeks-international-suppliers-and',
    'BRNL20261210040': 'dutch-b2b-wholesaler-hygiene-horeca-and-healthcare-consumables-own-glove',
}
# These narrow translations describe the product in the named official profile.
# Re-check source terms before attaching a translated label on subsequent runs.
CURATED_TERMS = {
    'BRSI20261202032': [('vacuum packaging', ['真空包装机','食品包装机','真空包装设备','vacuum packaging machine']),
                         ('meat slicer', ['切片机','肉类切片机'])],
    'BOUA20261216063': [('machining', ['CNC精密加工','精密机加工件','数控加工','CNC machining','CNC precision machining'])],
    'BRNL20261210040': [('glove', ['手套','一次性手套'])],
    'BRLT20261211034': [('pre-painted galvanized steel coil', ['预涂镀锌钢卷','彩涂镀锌钢卷','PPGI'])],
    'BRPL20261204015': [('combination spanner', ['两用扳手','梅开扳手']),
                         ('open end', ['开口扳手'])],
}
# Only display an editor-reviewed translation while this exact primary title remains current.
REVIEWED_TITLES = {
    'BRLT20261211034': ('A Lithuanian family-owned metal fencing manufacturer is looking for pre-painted galvanized steel coil (PPGI) to work under commercial or supplier agreements',
                        '立陶宛围栏制造商寻购彩涂镀锌钢卷（PPGI）'),
    'BOUA20261216063': ('A Ukrainian manufacturer offers CNC precision machining and contract production of metal components under a manufacturing agreement',
                        '乌克兰制造商承接 CNC 精密加工与金属零部件按图生产'),
    'BRSI20261202032': ('Slovenian agricultural cooperative seeks international suppliers and distributors of professional meat processing, dry-ageing and packaging equipment under supplier agreements',
                        '斯洛文尼亚农业合作社寻购肉类加工、干式熟成及包装设备'),
}
PRODUCT_TERMS = [
    ('galvanized steel coil', '镀锌钢卷'), ('packaged food', '包装食品'),
    ('waterproof trousers', '防水裤'), ('baby changing bag', '婴儿换洗包'),
    ('machining', '机加工'), ('office seating', '办公座椅'),
    ('storage container', '仓储集装箱'), ('water meter', '水表'),
    ('desktop computer', '台式电脑'), ('freight container', '货运集装箱'),
    ('freeze dryer', '冻干机'), ('solar panel', '太阳能板'),
    ('lathe', '车床'), ('packaging machine', '包装机'),
]
ALLIANCES = {'supplier agreement','outsourcing agreement','commercial agreement','manufacturing agreement'}


def clean(value):
    return ' '.join((value or '').split())


def stamp(now):
    return now.astimezone(timezone.utc).isoformat(timespec='seconds').replace('+00:00', 'Z')


def read_url(url):
    # Public HTTP GET only, using the OS certificate bundle on the operator Mac and CI.
    result = subprocess.run(['curl','--fail','--silent','--show-error','--location',
                             '--proto','=https','--proto-redir','=https','--max-redirs','2',
                             '--retry','1','--retry-max-time','18','--connect-timeout','6',
                             '--max-time','18','--max-filesize','32000000',
                             '--user-agent','OpenFlowOne trade index (+https://openflowone.hk/procurement-services/)',
                             url], capture_output=True, check=True, timeout=40)
    return result.stdout


def official_een(url):
    u = urlsplit(url)
    return u.scheme == 'https' and u.netloc == 'een.ec.europa.eu' and re.fullmatch(
        r'/partnering-opportunities/[a-z0-9-]+', u.path) and not (u.query or u.fragment)


def terms(text):
    lower = text.lower()
    return [translation for english, translation in PRODUCT_TERMS if english in lower]


def list_profiles(content, side):
    doc = BeautifulSoup(content, 'html.parser')
    profile, prefix, _, _ = EEN_TYPES[side]
    cards = doc.select('.ecl-card__body')
    if not cards:
        raise ValueError('unrecognised EEN search results')
    records = {}
    for card in cards:
        tags = [clean(el.get_text()) for el in card.select('.ecl-content-block__primary-meta-item')]
        link = card.select_one('.ecl-content-block__title a[href]')
        if len(tags) != 2 or tags[0].lower() != profile.lower() or not link:
            continue
        url = urljoin(EEN, link['href'])
        if re.fullmatch(prefix+r'[A-Z]{2}\d{11}', tags[1]) and official_een(url):
            records[tags[1]] = url
    if not records:
        raise ValueError('EEN filter returned no corresponding references')
    return records


def parse_profile(content, ref, url, side, now):
    expected, _, _, source = EEN_TYPES[side]
    doc = BeautifulSoup(content, 'html.parser')
    fields = {dt.get_text(' ', strip=True): dt.find_next_sibling('dd') for dt in doc.select('dt')}
    def field(key):
        return fields[key].get_text(' ', strip=True) if fields.get(key) else ''
    def items(key):
        return [clean(li.get_text()) for li in fields[key].select('li')] if fields.get(key) else []
    if field('POD Reference') != ref or not official_een(url) or field('Profile Type').lower() != expected.lower():
        raise ValueError('EEN detail no longer confirms reference or type')
    start, end = (datetime.strptime(x.strip(), '%d %B %Y').date()
                  for x in field('Term of Validity').split(' - '))
    if not start <= now.date() <= end:
        return None
    contracts = items('Type of partnership')
    if not ALLIANCES.intersection(a.lower() for a in contracts):
        return None
    country = field("Company's Country")
    title = clean(doc.h1.get_text(' ', strip=True)) if doc.h1 else ''
    if not title or not country:
        raise ValueError('EEN detail missing company country or title')
    if country in {'United Kingdom','UK'}:
        return None
    text = (title+' '+field('Short Summary')).lower()
    if re.search(r'\b(investors?|investment partner|business succession|acqui[rs][ei]|pilot sites?|test sites?)\b', title, re.I):
        return None
    if side == 'demand' and not re.search(
        r'\b(suppliers?|sourcing|supply of|purchas\w*|manufactur(?:ers?|ing partners?)|producers?|'
        r'providers?|procurement|contract manufacturers?|subcontractors?)\b', text):
        return None
    # The coded profile direction alone is not sufficient for a supplier lead.
    if side == 'supply' and re.search(r'\boffers? (?:a |an )?(?:joint venture|investment partnership)\b', title, re.I):
        return None
    if side == 'supply' and not re.search(
        r'\b(offers?|offering|manufactur\w*|distributors?|distribut(?:e|ion)|supply|supplies|supplying|'
        r'outsourcing|commerciali[sz]\w*|selling|market their|export\w*)\b', text):
        return None
    targets = items('Targeted Countries')
    # Use only the specific technical section for individually verified aliases.
    evidence = (text+' '+field('Technical Specification or Expertise Sought')).lower()
    aliases = [v for keyword, values in CURATED_TERMS.get(ref, []) if keyword in evidence for v in values]
    desc = ('企业寻购或委托制造' if side == 'demand' else '企业对外供货或提供承包服务')+'。合作形式：'+', '.join(contracts)+'。'
    if ref == 'BRLT20261211034' and all(t in evidence for t in ('200 tonnes','0,42-0,50','1250mm','36 µm','ral7016pm')):
        desc += '买方预计每年采购约200吨，厚0.42–0.50毫米、母卷宽1,250毫米，涂层36微米，主要颜色RAL7016PM。此数是采购意向。'
    role = field('Expected Role of a Partner').lower()
    if ref == 'BOUA20261216063' and all(t in text+' '+role for t in ('milling','turning','small-batch','technical drawings','material specifications')):
        desc += '厂方承接来图铣削和车削，可做小批量及系列生产。核价时需提供图纸、材料规格和质量要求。'
    if ref == 'BRSI20261202032' and 'vacuum packaging' in evidence and 'spare parts' in role:
        desc += '买方寻购专业真空包装设备，关注技术参数、备件供应和售后服务。'
    if targets:
        desc += '原文列示的伙伴地区：'+', '.join(targets)+'。'
    region = None
    if re.search(r'\b(?:to|for|seeks?|seeking) (?:an? )?European (?:[a-z -]+)\b', title, re.I):
        region = 'Europe'
        desc += '标题指定欧洲的合作方，联系前核对申请主体所在地。'
    original, translation = REVIEWED_TITLES.get(ref, ('',''))
    reviewed_title = {'reviewedTitleZh':translation} if original == title else {}
    return dict(id='een-'+ref.lower(), **reviewed_title, side=side, reference=ref, source=source, title=title,
                country=country, party='EEN · '+ref, targetCountries=targets, **({'targetRegion':region} if region else {}),
                description=desc, url=url, published=str(start), deadline=str(end), verifiedAt=stamp(now),
                keywords=list(dict.fromkeys(aliases+terms(title))))


def collect_een(side, now, fetch=read_url):
    _, _, facet, source = EEN_TYPES[side]
    found, problems = {}, 0
    for page in range(2):
        try:
            found.update(list_profiles(fetch(EEN+'?'+urlencode({'f[0]':'p:'+facet,'page':page})), side))
        except (ValueError,OSError,subprocess.SubprocessError):
            problems += 1
    discovered = len(found)
    if not discovered:
        raise ValueError('official profile discovery failed')
    if side == 'demand':
        for ref, path in TRACKED.items():
            found.setdefault(ref, EEN+'/'+path)
    def load(entry):
        ref, url = entry
        try:
            return parse_profile(fetch(url), ref, url, side, now), False
        except (ValueError, OSError, subprocess.SubprocessError):
            return None, True
    with ThreadPoolExecutor(max_workers=3) as pool:
        results = list(pool.map(load, found.items()))
    records = [r for r, _ in results if r]
    problems += sum(failed for _,failed in results)
    if not records:
        raise ValueError('no live eligible profiles verified')
    return records, dict(source=source, status='partial' if problems else 'ok', count=len(records),
                         found=discovered, trackedExtra=len(found)-discovered, failures=problems,
                         checkedAt=stamp(now))


def hk_records(content, now):
    root = ElementTree.fromstring(content)
    if root.tag != 'TenderNoticeList':
        raise ValueError('invalid GLD document')
    hkt = timezone(timedelta(hours=8))
    generated = datetime.fromisoformat(root.findtext('GenerationDate','')).replace(tzinfo=hkt)
    if not -timedelta(hours=1) <= now-generated <= timedelta(days=2):
        raise ValueError('stale GLD bulletin')
    records = []
    for row in root.findall('TenderNoticeRecord'):
        def val(tag):
            return clean(row.findtext(tag))
        if val('Status') != 'I':
            continue
        closing = datetime.fromisoformat(val('ClosingDateTime')).replace(tzinfo=hkt)
        issued = datetime.fromisoformat(val('IssueDateTime')).replace(tzinfo=hkt)
        if not issued <= now < closing:
            continue
        ref, title, url, party = val('TenderNo'), val('SubjectEnglish'), val('Link'), val('ReqDepartmentNameEnglish')
        if not ref or not title or not url.startswith('https://pcms2.gld.gov.hk/iprod/#/STA00303?'):
            continue
        records.append(dict(id='hkgld-'+quote(ref,safe='').lower(), side='demand', source=HK_SOURCE,
                            country='Hong Kong', title=title, description=val('SubjectChinese'), party=party,
                            reference=ref, url=url, published=str(issued.date()), deadline=str(closing.date()),
                            deadlineAt=closing.isoformat(), verifiedAt=stamp(now), keywords=terms(title)))
    return records


def canada_records(content, now):
    reader = csv.DictReader(io.StringIO(content.decode('utf-8-sig')))
    if not {'title-titre-eng','tenderStatus-appelOffresStatut-eng','referenceNumber-numeroReference'}.issubset(reader.fieldnames or []):
        raise ValueError('invalid CanadaBuys bulletin')
    records = {}
    for row in reader:
        if row['tenderStatus-appelOffresStatut-eng'] != 'Open' or row['noticeType-avisType-eng'] != 'Request for Proposal':
            continue
        if row['procurementMethod-methodeApprovisionnement-eng'] != 'Competitive - Open bidding' or '*GD' not in row['procurementCategory-categorieApprovisionnement'].split():
            continue
        ref = row['referenceNumber-numeroReference'].lower()
        # Only this native CanadaBuys ID family has a canonical item-detail URL here.
        if not re.fullmatch(r'cb-\d+-\d+', ref):
            continue
        published, closing = row['publicationDate-datePublication'], row['tenderClosingDate-appelOffresDateCloture']
        try:
            start, end = date.fromisoformat(published[:10]), date.fromisoformat(closing[:10])
        except ValueError:
            continue
        # The bulk file supplies a local closing time without a timezone. Suppress
        # closing-day results and direct users to the actual notice for its time.
        if not start <= now.date() < end:
            continue
        title = clean(row['title-titre-eng'])
        if not title:
            continue
        party = clean(row['contractingEntityName-nomEntitContractante-eng'])
        revision = (row['amendmentDate-dateModification'] or published, row['amendmentNumber-numeroModification'])
        item = dict(id='canada-'+ref, side='demand', source=CA_SOURCE, reference=ref,
                    title=title, country='Canada', description='公开竞争的货物采购提案邀请。截止当日时区、进口及响应资格须查原公告。',
                    party=party, url='https://canadabuys.canada.ca/en/tender-opportunities/tender-notice/'+ref,
                    published=str(start), deadline=str(end), verifiedAt=stamp(now), keywords=terms(title))
        if ref not in records or revision > records[ref][0]:
            records[ref] = (revision,item)
    return sorted((item for _,item in records.values()),key=lambda r:(r['published'],r['id']),reverse=True)[:40]


def main(now):
    groups = []
    results = []
    for side in EEN_TYPES:
        try:
            records, summary = collect_een(side, now)
        except (ValueError, OSError, subprocess.SubprocessError):
            records, summary = [], dict(source=EEN_TYPES[side][3], status='error', count=0, checkedAt=stamp(now))
        results.extend(records)
        groups.append(summary)
    for name,url,parse in [(HK_SOURCE,HK,hk_records),(CA_SOURCE,CANADA,canada_records)]:
        try:
            group = parse(read_url(url),now)
            if not group:
                raise ValueError('empty bulletin')
            results.extend(group)
            status, count = 'ok',len(group)
        except (ValueError, OSError, csv.Error, ElementTree.ParseError, subprocess.SubprocessError):
            status, count = 'error',0
        groups.append(dict(source=name,status=status,count=count,checkedAt=stamp(now)))
    for collect in (collect_world_bank, collect_supply, collect_pncp):
        records, states = collect(now,read_url)
        results.extend(records)
        groups.extend(states)
    if not results:
        raise ValueError('no provider verified fresh records; previous publication preserved')
    return dict(updated=stamp(now),sources=groups,records=results)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--json',type=Path,required=True)
    args = parser.parse_args()
    feed = main(datetime.now(timezone.utc))
    staged = args.json.with_suffix('.tmp')
    staged.write_text(json.dumps(feed,ensure_ascii=False,separators=(',',':'))+'\n',encoding='utf-8')
    staged.replace(args.json)
    print(json.dumps(feed['sources'],ensure_ascii=False))
