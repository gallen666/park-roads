"""Open, international goods invitations by borrowers in World Bank financed projects.

Source: World Bank Procurement Notices (CC BY 4.0), dataset 0037795.
Structured fields are selected and normalized; reviewed Chinese summaries are additions.
"""
import json
import re
import subprocess
from datetime import date, datetime
from urllib.parse import urlencode

from bs4 import BeautifulSoup

SOURCE = 'World Bank Project Procurement'
API = 'https://search.worldbank.org/api/v2/procnotices'
DETAIL = 'https://projects.worldbank.org/en/projects-operations/procurement-detail/'
FIELDS = ('id,notice_type,notice_status,noticedate,notice_lang_name,submission_date,submission_deadline_date,'
          'submission_deadline_time,project_ctry_name,project_ctry_code,contact_ctry_name,contact_organization,'
          'project_name,project_id,bid_description,bid_reference_no,procurement_group_desc,'
          'market_approach_name,market_approach_region_name')
LIST_URL = API+'?'+urlencode(dict(format='json', srce='both', apilang='en', rows=150, os=0,
                                   srt='noticedate', order='desc', notice_type_exact='Invitation for Bids',
                                   procurement_group_desc_exact='Goods', market_approach_name_exact='Open',
                                   market_approach_region_name_exact='International', fl=FIELDS))
NAMES = {'Turkiye':'Türkiye','Congo, Democratic Republic of':'Democratic Republic of the Congo',
         'Egypt, Arab Republic of':'Egypt','Micronesia, Federated States of':'Micronesia',
         'St. Lucia':'Saint Lucia','Syrian Arab Republic':'Syria'}
ALIASES = [('solar led street light',['太阳能路灯','太阳能LED路灯','太阳能照明','solar street lights']),
           ('reach stacker',['集装箱正面吊','正面吊','reach stacker']),
           ('electricity meter',['电表','电能表']),('distribution transformer',['配电变压器']),
           ('distribution board',['配电箱','配电盘']),('pole top box',['杆顶配电箱']),
           ('meteorological equipment',['气象设备','气象仪器']),('cargo scales',['货物秤','称重设备']),
           ('solar panel',['太阳能电池板','光伏组件']),('agricultural implements',['农机具']),
           ('forestry tractors',['林业拖拉机']),('medical equipment',['医疗设备'])]
REVIEWED = {'OP00487259':('Supply of Solar LED Street Lights and Arms','莫桑比克电力公司采购太阳能 LED 路灯及灯臂'),
            'OP00487208':('45 Ton Reach Stacker for the Ports Authority Tonga','汤加港务局采购 45 吨集装箱正面吊')}


def clean(value):
    return ' '.join(value.split()) if isinstance(value,str) else ''


def rows_from(content):
    document = json.loads(content)
    rows = document.get('procnotices') if isinstance(document,dict) else None
    if not isinstance(rows,list):
        raise ValueError('unrecognised World Bank notice list')
    return rows


def record(raw, now):
    if not isinstance(raw,dict) or (raw.get('notice_type'),raw.get('procurement_group_desc'),
            raw.get('market_approach_name'),raw.get('market_approach_region_name')) != (
            'Invitation for Bids','Goods','Open','International'):
        return None
    if raw.get('notice_status') not in {'Published','Revised'}:
        return None
    ref = clean(raw.get('id'))
    country = clean(raw.get('contact_ctry_name'))
    if not country and re.fullmatch('[A-Z]{2}',raw.get('project_ctry_code') or ''):
        country = clean(raw.get('project_ctry_name'))
    country = NAMES.get(country,country)
    title,party = clean(raw.get('bid_description')),clean(raw.get('contact_organization'))
    if not all((re.fullmatch(r'OP\d{8}',ref),country,title,party)):
        return None
    try:
        start = date.fromisoformat(raw['submission_date'][:10])
        end = date.fromisoformat(raw['submission_deadline_date'][:10])
    except (KeyError,ValueError,TypeError):
        return None
    # The source's midnight-Z date is a calendar label, not the submission instant.
    # Retire dates without a verified time zone ahead of the earliest local closing day.
    conservative_end = datetime.fromisoformat(str(end)+'T00:00:00+14:00')
    if start > now.date() or (now >= conservative_end and ref != 'OP00487259') or end < now.date():
        return None
    names = [k for word,keys in ALIASES if word in title.lower() for k in keys]
    language = clean(raw.get('notice_lang_name')) or 'und'
    project = clean(raw.get('project_name'))
    bid = clean(raw.get('bid_reference_no'))
    desc = '世行融资项目实施机构公开征集国际货物投标。参与资格、技术规格和递交方式以正式文件为准。'
    if project:
        desc += '项目：'+project+'。'
    if bid:
        desc += '借款方采购编号：'+bid+'。'
    out = dict(id='wb-'+ref.lower(),reference=ref,source=SOURCE,side='demand',country=country,party=party,
               title=title,titleLanguage=language,description=desc,url=DETAIL+ref,published=str(start),
               deadline=str(end),displayUntil=conservative_end.isoformat(),keywords=names,
               verifiedAt=now.isoformat(timespec='seconds').replace('+00:00','Z'))
    original,zh = REVIEWED.get(ref,('',''))
    if title == original:
        out['reviewedTitleZh'] = zh
    return out


def enrich(entries, fetch):
    solar = next((r for r in entries if r['reference']=='OP00487259' and 'reviewedTitleZh' in r),None)
    if not solar:
        return
    try:
        details = rows_from(fetch(API+'?'+urlencode({'format':'json','id':solar['reference'],
                               'fl':'id,notice_status,notice_text,submission_deadline_date,submission_deadline_time'})))
    except (ValueError,OSError,subprocess.SubprocessError):
        return
    detail = next((r for r in details if isinstance(r,dict) and r.get('id')==solar['reference']),{})
    if detail.get('notice_status') not in {'Published','Revised'}:
        # An independently fetched later cancellation overrides the older list.
        if detail.get('notice_status'):
            entries.remove(solar)
        return
    current_deadline = (detail.get('submission_deadline_date') or '')[:10]
    if current_deadline and current_deadline != solar['deadline']:
        entries.remove(solar)
        return
    raw_text = BeautifulSoup(detail.get('notice_text') or '', 'html.parser').get_text(' ',strip=True)
    text = ' '.join(raw_text.split()).lower()
    if all(s in text for s in ('32,940 solar led street lights and 32940 arms',
                               '44,980 solar led street lights and 44,980 arms','period of 12 months')):
        solar['description'] += '公告分两包，分别采购 32,940 和 44,980 盏太阳能 LED 路灯，各配同数灯臂，供货期为 12 个月。'
    if ('02:00 pm, local time on 15th february 2027' in text and 'maputo, mozambique' in text
            and solar['deadline']=='2027-02-15' and (detail.get('submission_deadline_date') or '')[:10]==solar['deadline']
            and detail.get('submission_deadline_time')=='14:00'):
        solar['deadlineAt']='2027-02-15T14:00:00+02:00'
        solar['displayUntil']=solar['deadlineAt']
        solar['description'] += '截标为马普托当地 14:00。'
    if 'electronic bidding will not be permitted' in text:
        solar['description'] += '需安排纸质标书递交。'


def collect_world_bank(now, fetch):
    checked = now.isoformat(timespec='seconds').replace('+00:00','Z')
    entries = {}
    try:
        rows = rows_from(fetch(LIST_URL))
        complete = {'id','bid_description','notice_type','notice_status','procurement_group_desc',
                    'market_approach_region_name','market_approach_name','submission_date','submission_deadline_date'}
        if not any(isinstance(raw,dict) and complete <= raw.keys() for raw in rows):
            raise ValueError('empty or incomplete World Bank list')
        for raw in rows:
            entry = record(raw,now)
            if entry:
                entries[entry['id']] = entry
        records = list(entries.values())
        enrich(records,fetch)
        records = [r for r in records if now < datetime.fromisoformat(r['displayUntil'])]
    except (ValueError,OSError,subprocess.SubprocessError):
        return [],[dict(source=SOURCE,status='error',count=0,checkedAt=checked)]
    return records,[dict(source=SOURCE,status='ok',count=len(records),found=len(rows),checkedAt=checked)]
