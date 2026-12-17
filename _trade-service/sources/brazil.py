"""Brazil PNCP. Recent electronic procurement notices with identifiable active goods lines."""
import json
import re
import subprocess
import unicodedata
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from urllib.parse import urlencode

SOURCE = 'Brazil PNCP'
PORTAL = 'https://pncp.gov.br'
CATALOGUE = {
    'pneu': '轮胎', 'cafe torrado': '烘焙咖啡', 'cafe soluvel': '速溶咖啡', 'leite em po': '奶粉',
    'oleo lubrificante': '润滑油', 'bomba centrifuga': '离心泵', 'papel a4': 'A4纸',
    'computador': '计算机', 'cabo eletrico': '电缆', 'luminaria': '灯具',
    'cadeira': '座椅', 'impressora': '打印机', 'ar condicionado':'空调',
    'ventilador':'风扇', 'bateria':'电池', 'mesa':'桌子', 'notebook':'笔记本电脑',
}
FAILURES = (ValueError, TypeError, KeyError, OSError, subprocess.SubprocessError)


def fold(text):
    return ''.join(c for c in unicodedata.normalize('NFKD', text.lower()) if not unicodedata.combining(c))


def dates(row, now):
    # Publications sometimes give local dates without a zone. Only keep an open
    # interval under all Brazilian zones. The public card keeps the official day.
    start = datetime.fromisoformat(row['dataAberturaProposta'])
    end = datetime.fromisoformat(row['dataEncerramentoProposta'])
    latest_start = start if start.tzinfo else start.replace(tzinfo=timezone(timedelta(hours=-5)))
    earliest_end = end if end.tzinfo else end.replace(tzinfo=timezone(timedelta(hours=-2)))
    return (end.date().isoformat(),earliest_end.astimezone(timezone.utc).isoformat()) if latest_start <= now < earliest_end else None


def identify(row):
    cnpj, year, seq = str(row['orgaoEntidade']['cnpj']), row['anoCompra'], row['sequencialCompra']
    match = re.fullmatch(r'(\d{14})-1-(\d{1,8})/(\d{4})', row['numeroControlePNCP'])
    if not match or (match[1],int(match[2]),int(match[3])) != (cnpj,seq,year):
        return None
    return cnpj,year,seq


def opportunity(row, lines, now):
    ids = identify(row)
    window = dates(row,now)
    if not ids or not window or row.get('situacaoCompraId')!=1 or row.get('modalidadeId')!=6:
        return None
    # Use item-level status and material classification; a notice may mix goods and services.
    eligible = [i for i in lines if i.get('materialOuServico')=='M' and i.get('situacaoCompraItem')==1
                and i.get('temResultado') is False and i.get('exigenciaConteudoNacional') is not True
                and i.get('tipoBeneficio') in {4,5} and isinstance(i.get('descricao'),str) and i['descricao'].strip()]
    if not eligible:
        return None
    cnpj,year,seq = ids
    line=eligible[0]
    desc=' '.join(line['descricao'].split())[:210]
    code=row['numeroControlePNCP']
    keywords=[cn for term,cn in CATALOGUE.items() if re.search(r'(?<![a-z])'+term+r's?(?![a-z])',fold(desc))]
    description = '巴西电子采购公告。所示为仍在征集的货物项 '+str(line['numeroItem'])+'。'
    if row.get('srp'):
        description+='采用价格登记，实际订货量取决于后续订单。'
    description+='投标主体、当地注册、进口要求、具体规格及截止时区须核对葡语标书。'
    return dict(id=f'pncp-{cnpj}-{year}-{seq}', reference=code, source=SOURCE, country='Brazil',
                side='demand',party=row['orgaoEntidade']['razaoSocial'],title=desc,titleLanguage='pt',
                url=f'{PORTAL}/app/editais/{cnpj}/{year}/{seq}',description=description,
                published=row['dataPublicacaoPncp'][:10],deadline=window[0],displayUntil=window[1],
                keywords=keywords,verifiedAt=now.isoformat(timespec='seconds'))


def collect_pncp(now, fetch):
    today=now.astimezone(timezone(timedelta(hours=-3))).date()
    # Bounded daily sample spanning the previous working day and today; this also covers Monday.
    previous=today-timedelta(days=1)
    while previous.weekday()>4:
        previous-=timedelta(days=1)
    query=urlencode(dict(dataInicial=previous.strftime('%Y%m%d'),dataFinal=today.strftime('%Y%m%d'),
                         codigoModalidadeContratacao=6,pagina=1,tamanhoPagina=50))
    state=dict(source=SOURCE,status='error',checkedAt=now.isoformat(timespec='seconds'),count=0)
    try:
        listing=json.loads(fetch(PORTAL+'/api/consulta/v1/contratacoes/publicacao?'+query))['data']
        if not isinstance(listing,list):
            raise ValueError('PNCP list unavailable')
        chosen=[]
        for row in listing:
            try:
                if row.get('situacaoCompraId')==1 and row.get('modalidadeId')==6 and identify(row) and dates(row,now):
                    if re.search(r'aquisi[cç][aã]o|fornecimento|compra de', row.get('objetoCompra',''),re.I):
                        chosen.append(row)
            except (ValueError,KeyError,TypeError):
                continue
        def inspect(row):
            cnpj,year,seq=identify(row)
            try:
                url=f'{PORTAL}/api/pncp/v1/orgaos/{cnpj}/compras/{year}/{seq}/itens?pagina=1&tamanhoPagina=10'
                lines=json.loads(fetch(url))
                if not isinstance(lines,list): raise ValueError('missing item list')
                return opportunity(row,lines,now), False
            except FAILURES:
                return None, True
        limited=chosen[:12]
        with ThreadPoolExecutor(max_workers=3) as pool:
            checks=list(pool.map(inspect,limited))
        records=[record for record,_ in checks if record]
        failed=sum(failure for _,failure in checks)
        state.update(status='error' if checks and failed==len(checks) else 'partial' if failed else 'ok',
                     count=len(records),found=len(listing),itemsChecked=len(checks),failures=failed)
        return records,[state]
    except FAILURES:
        return [],[state]
