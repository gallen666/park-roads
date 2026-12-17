"""Daily verification of public producer catalogues and Sri Lanka's exporter directory."""
import re
import subprocess
from concurrent.futures import ThreadPoolExecutor
from datetime import timezone
from urllib.parse import urljoin, urlsplit

from bs4 import BeautifulSoup

COFFEE = 'https://iguacu.com.br/en/products/bulk/'
BAGS = 'https://www.detpak.com/bags/carry-bags/'
TEA = 'https://rooibosltd.co.za/index.php/products/'
SOLAR = 'https://www.morningstarcorp.com/products/sunlight/'
COCONUT = ('https://www.srilankabusiness.com/exporters-directory/coconut-product-exporters-in-sri-lanka/'
           'kernel-product-manufacturers/coconut-milk-powder-suppliers/')
PRODUCTS = {
    'Spray Dried Instant Coffee': ('喷雾干燥速溶咖啡', ['喷雾干燥咖啡', '速溶咖啡']),
    'Agglomerated Instant Coffee': ('造粒速溶咖啡', ['造粒咖啡', '速溶咖啡']),
    'Freeze Dried Instant Coffee': ('冻干速溶咖啡', ['冻干咖啡', '冻干速溶咖啡', '速溶咖啡']),
    'Coffee Extract': ('咖啡提取液', ['咖啡提取物', '咖啡提取液']),
    'Coffee Oil': ('咖啡油', ['咖啡油']),
}
SOURCE_ERRORS = (ValueError, OSError, subprocess.SubprocessError)


def text(node):
    return ' '.join(node.stripped_strings) if node else ''


def soup(content):
    return BeautifulSoup(content, 'html.parser')


def same_source(url, index, pattern):
    parsed = urlsplit(url)
    return (parsed.scheme == 'https' and parsed.netloc == urlsplit(index).netloc
            and not parsed.query and not parsed.fragment
            and re.fullmatch(pattern, parsed.path))


def repeated_links(doc, index, pattern, select):
    candidates = {}
    for anchor in doc.select(select):
        url = urljoin(index, anchor.get('href', ''))
        if text(anchor) and same_source(url, index, pattern):
            candidates[url] = text(anchor)
    return list(candidates.items())


def coffee_index(content):
    doc = soup(content)
    if not any(text(h) == 'Bulk' for h in doc.select('h1,h4')):
        raise ValueError('Bulk range missing')
    return repeated_links(doc, COFFEE, r'/en/produtos_igc/[a-z0-9-]+/', 'a[href]')[:12]


def coffee_item(content, url, name):
    doc = soup(content)
    canonical = doc.select_one('link[rel=canonical][href]')
    if (not canonical or canonical['href'] != url or text(doc.h1).casefold() != name.casefold()
            or not any(text(h).casefold() == name.casefold() for h in doc.select('h5'))
            or 'bulk' not in text(doc.h1.parent).lower()):
        raise ValueError('Coffee manufacturer no longer lists this bulk product')
    slug = urlsplit(url).path.strip('/').split('/')[-1]
    result = dict(id='iguacu-'+slug, reference=slug, title=name+' — Iguaçu bulk range',
                  party='Cia. Iguaçu de Café Solúvel', keywords=[name],
                  description='厂家将此产品列入大宗供应目录。请向厂家确认等级、包装、批次和目的地交付条件。')
    if name in PRODUCTS:
        zh, terms = PRODUCTS[name]
        result['reviewedTitleZh'] = 'Iguaçu '+zh+'（大宗产品目录）'
        result['keywords'] += terms
    return result


def bags_index(content):
    doc = soup(content)
    if text(doc.h1).casefold() != 'carry bags':
        raise ValueError('Carry bag collection missing')
    return repeated_links(doc, BAGS, r'/bags/[a-z0-9-]+/[a-z]\d{3}[a-z0-9]+/', 'a[href]')[:8]


def bag_item(content, url, name):
    doc = soup(content)
    sku = urlsplit(url).path.strip('/').split('/')[-1].upper()
    attrs = {}
    for item in doc.select('dl.data-item'):
        attrs[text(item.dt)] = text(item.dd)
    title = text(doc.h1)
    if (not title or title.casefold().split() != name.casefold().split()
            or attrs.get('Item Code') != sku or attrs.get('Category', '').upper() != 'CARRY BAGS'
            or 'paper' not in attrs.get('Raw Materials', '').lower()):
        raise ValueError('Bag product identity or paper material missing')
    desc = ['厂家产品编号 '+sku]
    dims = attrs.get('Size (L x W x G) (mm)', '')
    if re.fullmatch(r'[\d.]+\s*x\s*[\d.]+\s*x\s*[\d.]+', dims):
        desc.append('长 × 宽 × 侧褶 '+dims+' 毫米')
    if re.fullmatch(r'\d+', attrs.get('Carton', '')):
        desc.append('目录装箱数 '+attrs['Carton']+' 只')
    keys = ['纸袋','纸质手提袋','手提纸袋','paper carry bag',sku]
    if 'twist' in title.lower():
        keys.extend(['扭绳手提袋','扭绳纸袋'])
    return dict(id='detpak-'+sku.lower(), reference=sku, title=title, party='Detpak',
                reviewedTitleZh='Detpak 纸质手提袋 '+sku, keywords=keys,
                description='。'.join(desc)+'。包装数供规格比较，实际产地、供应量、价格和交期需询厂。')


def coconut_index(content):
    doc = soup(content)
    if text(doc.h1).casefold() != 'coconut milk powder':
        raise ValueError('Exporter directory category missing')
    results = {}
    for heading in doc.select('h4'):
        box = heading.parent
        link = box.select_one('a[href*="/company-profiles/"]')
        if not link or not re.search(r'\bcoconut milk powder\b', text(box.p), re.I):
            continue
        url = urljoin(COCONUT, link['href'])
        if same_source(url, COCONUT, r'/exporters-directory/company-profiles/[a-z0-9-]+/'):
            results[url] = text(heading)
    return list(results.items())[:8]


def coconut_item(content, url, name):
    doc = soup(content)
    field = next((label for label in doc.select('span.text-label')
                  if text(label).rstrip(':').strip().casefold() == 'products / services range'), None)
    if text(doc.h1).casefold() != name.casefold() or not field:
        raise ValueError('Exporter profile identity or product range changed')
    if not re.search(r'\bcoconut milk powder\b', text(field.parent), re.I):
        raise ValueError('Exporter profile no longer confirms coconut milk powder')
    slug = urlsplit(url).path.strip('/').split('/')[-1]
    return dict(id='sledb-cmp-'+slug, reference=slug,title='Coconut milk powder — '+name,
                reviewedTitleZh=name+' · 椰奶粉',party=name,keywords=['椰奶粉','椰浆粉','coconut milk powder'],
                description='斯里兰卡出口发展局的企业档案在经营产品中明确列有椰奶粉。请核对配料、脂肪含量、生产主体、规格及出口条款。')


def rooibos_item(content):
    doc = soup(content)
    headings = {text(h).casefold() for h in doc.select('main h2,main h3')}
    if not {'bulk products','rooibos & green rooibos','honeybush & green honeybush'} <= headings or not doc.select_one('#bulk'):
        raise ValueError('Manufacturer bulk tea catalog changed')
    return dict(id='rooibos-ltd-bulk-tea',reference='bulk',url=TEA+'#bulk',title='Bulk rooibos and honeybush tea',
                reviewedTitleZh='Rooibos Ltd 散装南非国宝茶及蜜树茶',party='Rooibos Ltd',
                keywords=['国宝茶','南非国宝茶','路易波士茶','蜜树茶','rooibos','honeybush','散装茶'],
                description='厂家散装系列列有发酵与绿色品种的国宝茶、蜜树茶。等级、切段、起订量和出口包装须由供方核实。')


def solar_item(content):
    doc = soup(content)
    canon = doc.select_one('link[rel=canonical][href]')
    body = text(doc).casefold()
    if (not canon or canon['href'] != SOLAR or text(doc.h1).casefold() != 'sunlight'
            or 'solar charge controller' not in body or 'lighting' not in body
            or 'newtown, pa 18940 usa' not in body):
        raise ValueError('Manufacturer, headquarters or product capability missing')
    data = {}
    for row in doc.select('table tr'):
        values = [text(cell) for cell in row.find_all(['th','td'],recursive=False)]
        if len(values) > 1:
            data[values[0]] = values[1:]
    models = data.get('Model', [])
    model = 'SL-10L-12V'
    if model not in models:
        raise ValueError('Controller model no longer listed')
    pos = models.index(model)
    ratings = data.get('Charge Rating', [])
    volts = data.get('Nominal Battery Voltage', [])
    rating = ''
    if pos < len(ratings) and pos < len(volts) and ratings[pos] == '10 amps' and volts[pos] == '12V':
        rating = '。型号参数为额定充电电流 10 A、标称电池电压 12 V'
    return dict(id='morningstar-sunlight-sl-10l-12v',reference=model,url=SOLAR,
                title='SunLight solar lighting charge controller '+model,
                reviewedTitleZh='Morningstar SunLight 太阳能照明控制器 '+model,
                party='Morningstar Corporation',
                keywords=['太阳能照明控制器','太阳能路灯控制器','离网照明控制器',
                          'solar lighting controller','solar charge controller',model],
                description='美国企业的离网太阳能照明控制器目录'+rating+
                            '。美国为品牌主体所在地；生产地、发货地、与灯具及电池的兼容性、库存、报价和保修须另行核实。')


def collect_supply(now, fetch):
    checked = now.astimezone(timezone.utc).isoformat(timespec='seconds').replace('+00:00','Z')
    providers = [
        ('Iguaçu bulk coffee','Brazil',COFFEE,coffee_index,coffee_item,'manufacturer_catalogue'),
        ('Detpak carry bags','Australia',BAGS,bags_index,bag_item,'manufacturer_catalogue'),
        ('Rooibos Ltd tea','South Africa',TEA,None,rooibos_item,'manufacturer_catalogue'),
        ('Morningstar solar controllers','United States',SOLAR,None,solar_item,'manufacturer_catalogue'),
        ('Sri Lanka EDB exporters','Sri Lanka',COCONUT,coconut_index,coconut_item,'exporter_directory'),
    ]

    def collect(provider):
        source, country, url, discover, parse, kind = provider
        found = 0
        errors = 0
        records = []
        try:
            page = fetch(url)
            if discover is None:
                records = [parse(page)]
                found = 1
            else:
                links = discover(page)
                found = len(links)
                def verify(entry):
                    link, name = entry
                    try:
                        return dict(parse(fetch(link),link,name), url=link)
                    except SOURCE_ERRORS:
                        return None
                with ThreadPoolExecutor(max_workers=3) as pool:
                    for record in pool.map(verify,links):
                        if record:
                            records.append(record)
                        else:
                            errors += 1
        except SOURCE_ERRORS:
            errors += 1
        for record in records:
            record.update(side='supply',country=country,source=source,verifiedAt=checked,evidenceType=kind)
        status = 'error' if not records else ('partial' if errors else 'ok')
        return records,dict(source=source,status=status,count=len(records),found=found,failures=errors,checkedAt=checked)

    records, sources = [], []
    with ThreadPoolExecutor(max_workers=len(providers)) as pool:
        for rows, summary in pool.map(collect,providers):
            records.extend(rows)
            sources.append(summary)
    return records, sources
