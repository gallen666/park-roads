"""Rebuild passive public reading copies. Requires beautifulsoup4, lxml, json5, markdown-it-py."""
from functools import cache
from html import escape
import json
from pathlib import Path
import re
import subprocess
from urllib.parse import unquote, urlsplit

from bs4 import BeautifulSoup, Comment, NavigableString, Tag
import json5
from markdown_it import MarkdownIt

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'material-history'
BASE = '0646f9fc4bd66e507a9545d1771876ecde05ee64'
END = '2cd95adc78c6bb19786e70d12acb4af126a14aba'
NAMES = {
    'index.html': ('home', '首页与园区情景沙盘'),
    'PDTMM-1.0.html': ('pdtmm', 'PDTMM 1.0 认证体系'),
    'PDTMM-Training.html': ('training', 'PDTMM 认证师培训'),
    'Park-ROADS-Radar.html': ('radar', '全球产业与科技雷达'),
    'Park-ROADS五系统产品架构.html': ('systems', 'Park-ROADS 五系统产品架构'),
    'book-workbench.html': ('book-workbench', '书稿五步工作台'),
    'book-design.html': ('book-design', '书稿设计范围'),
    'README.md': ('readme', 'Park-ROADS 项目说明'),
    'docs/book-alignment-20261018.md': ('book-alignment', '书稿与平台修订记录'),
    'docs/book-design-pending-20261018.txt': ('book-scope', '书稿设计范围说明'),
    'book-data.js': ('book-data', '书稿指标与权重'),
    'growth-os/index.html': ('growth', '增长工作台'),
    'legalflow/index.html': ('legalflow', '合同审查'),
    'finance/index.html': ('finance', '财务审查'),
    'contact/index.html': ('contact', '联系与预约'),
    'privacy/index.html': ('privacy', '联系入口隐私说明'),
    'management-os/index.html': ('management', '经营管理系统'),
    'empower/index.html': ('empower', '企业赋能'),
    'government-parks/index.html': ('government', '政府与园区建议版')
}
DATA = {
    'STAKES':'七个利益相关方与指标权重','INDICATOR_INFO':'指标案例、影响与时间',
    'PARKS':'五个园区的三期数据','PARK_C_PHASES':'园区 C 阶段记录','ROLES':'七方角色与目标',
    'SCENARIOS':'预设情景参数','THESIS_ROLES':'论文的角色解读',
    'SURVEY_NEEDS':'七方需求问卷与选项','METHOD_TABLE':'指标考察方法',
    'SURVEY_LIST':'问卷附录目录','STAKE_WEIGHTS_STD':'七方标准权重','phases':'阶段实施路线',
    'WORKBENCHES':'十个经营工作台','WORKBENCH_TEMPLATES':'经营教学模板','SEQUOIA_PAGES':'商业计划书十页结构'
}
OPS_DATA = {'BOOTSTRAP_MODULE_NAMES':'经营框架目录','TIANLONG':'十部经营框架教学示例',
            'STATS_SCOPE':'统计口径','GENERATION_REVIEW_NOTICE':'经营草案复核说明'}
FIELDS = dict(x.split('=',1) for x in '''id=编号 name=名称 short=简称 stakeWeight=主体权重 indicators=指标 w=指标权重 def=默认值 desc=说明 time=时间 real=旧版案例 impacts=影响 y1=第一期 y2=第二期 y3=第三期 label=名称 month=月份 dtsi=DTSI phase=阶段 note=说明 key=标识 num=原值 obj=目标 kpi=KPI label=名称 weight=权重 takeaway=原文解读 action=行动 appendix=附录 questions=问题 q=题目 opts=选项 type=类型 title=标题 count=数量 priority=优先级 all=全体 gov=政府 asset=资产 ops=运营 biz=企业 res=科研 tal=人才 com=居民 fields=填写项 tool=工具 method=方法 app=应用 prompt=提示 target=目标 actions=行动 stake=主体 keys=要点 rows=内容 practice=实践'''.split())
CALCULATIONS = {'computeStakeScore':'主体得分','computeDTSI':'DTSI 总分','simulate':'传导、时滞与模拟',
                'getDTSIGrade':'历史分级','narrate':'原版情景解读模板','aiDiagnose':'诊断计算',
                'findMostSimilarPark':'园区相似度参照','ihExportReport':'历史诊断报告结构',
                'buildInsightCards':'诊断卡片与建议模板','buildRoadmap':'实施路线与阶段选择',
                'showNeedsResult':'问卷结果解读','showScoringResult':'指标评分结果说明',
                'renderAHP':'AHP 对比题设计','showAHPResult':'AHP 权重与一致性',
                'extractFromBP':'商业计划书关键词示例','exportSequoiaBP':'商业计划书报告结构'}
SAFE_TAGS = set('article aside blockquote br caption code dd details div dl dt em figcaption figure h1 h2 h3 h4 h5 h6 hr i li main mark ol p pre section small span strong sub summary sup table tbody td th thead tfoot tr ul'.split())
DROP = set('style script link meta iframe template object embed source video audio svg canvas'.split())
UI = set('header nav footer form fieldset legend button label select option textarea'.split())

def git(*args):
    return subprocess.check_output(['git','-c','core.quotePath=false',*args],cwd=ROOT).decode().strip('\n')

@cache
def getfile(commit,path):
    return git('show',commit+':'+path)

def cleaned(text):
    return re.sub(r'\s+', ' ', text).strip()

def textof(tag):
    return cleaned(tag.get_text(' ',strip=True))

def document(content):
    return BeautifulSoup(content, 'lxml')

@cache
def plain(value):
    if not re.search(r'</?[a-zA-Z]\w*(?:\s[^<>]*|/?)>',value):
        return value
    soup = document(value)
    return soup.get_text(' ',strip=True)

@cache
def labels(source):
    # Parse only literal data declarations. Never evaluate archived JavaScript.
    result = {}
    for key in dict(DATA, **OPS_DATA):
        pattern = r'(?m)^\s*const '+key+r'\s*=\s*(?=[\[{\'"])'
        match = re.search(pattern,source)
        if not match:
            continue
        start = match.end()
        value, err, end = json5.parse(source, start=start, consume_trailing=False)
        if err or not re.match(r'\s*;',source[end:]):
            raise ValueError(f'{key}: {err or "unexpected trailing expression"}')
        result[key] = value
    return result

def display(value):
    if isinstance(value,dict):
        fields = []
        for key,val in value.items():
            if key in {'color','icon','emoji'}:
                continue
            fields.append(f'<dt>{escape(FIELDS.get(key,key))}</dt><dd>{display(val)}</dd>')
        return '<dl>'+''.join(fields)+'</dl>'
    if isinstance(value,list):
        return '<ol>'+''.join('<li>'+display(x)+'</li>' for x in value)+'</ol>'
    return escape(plain(str(value))).replace('\n','<br>')

def literal_section(key,title,value):
    return (f'<section class="reader-data" id="data-{key}"><h2>{escape(title)}</h2>'
            +display(value)+'</section>')

def nav_items(sections):
    return '<ul>'+''.join(f'<li><a href="#{escape(id_,quote=True)}">{escape(title)}</a></li>' for id_,title in sections)+'</ul>'

def current_url(path):
    if path in ('README.md','book-data.js') or path.startswith('docs/'):
        return '/#thesis'
    return '/'+path.removesuffix('index.html')

def slug_for(path):
    return NAMES[path][0]

def asset_basename(target):
    u = urlsplit(target)
    if u.scheme or u.netloc or u.query:
        return ''
    return unquote(u.path).removeprefix('./').removeprefix('/')

@cache
def assets():
    return set(git('diff','--name-only','--diff-filter=D',BASE,'ab91ef6').splitlines())

def keep_old_target(target):
    # Legacy backend and sign-in URLs are operational details, not primary materials.
    if not target or re.search(r'(?i)^(javascript:|data:)|/api/|127\.0\.0\.1|localhost|\.workers\.dev|//api\.|trycloudflare|:8787|:8788|ngrok',target):
        return False
    return True

def render_article(source, path):
    soup = document(source)
    body = soup.body
    if not body:
        return '', []
    for c in list(body.find_all(string=lambda t:isinstance(t,Comment))):
        c.extract()
    for node in body.find_all(DROP):
        if node.parent:
            node.decompose()
    original_ids = {n.get('id') for n in body.find_all(attrs={'id':True})}
    assigned_ids = set()
    sections = []
    next_id = 0
    for node in list(body.find_all(True)):
        if not node.parent:
            continue
        old = node.name
        attrs = dict(node.attrs)
        node.attrs.clear()
        raw_id = attrs.get('id','')
        if raw_id and raw_id not in assigned_ids and re.fullmatch(r'[a-zA-Z0-9_\-\u4e00-\u9fff]+',raw_id):
            node['id'] = raw_id
            assigned_ids.add(raw_id)
        if old in ('h1','h2') and textof(node):
            title = textof(node)
            ancestor = node.parent
            while ancestor and not ancestor.get('id') and ancestor.name not in ['body','html']:
                ancestor = ancestor.parent
            if ancestor and ancestor.get('id') and ancestor.find(['h1','h2']) is node:
                ident = ancestor['id']
            elif node.has_attr('id'):
                ident = node['id']
            else:
                next_id += 1
                ident = f'reader-heading-{next_id}'
                node['id'] = ident
            sections.append((ident,title))
        if old=='a':
            target = attrs.get('href','').strip()
            if target.startswith('#') and target[1:] in original_ids:
                node['href'] = target
            elif asset_basename(target) in assets():
                node['href'] = '/'+asset_basename(target)
            else:
                node.name = 'span'
                if keep_old_target(target) and not target.startswith('#') and target!=textof(node):
                    note=soup.new_tag('small',attrs={'class':'reader-link-target'})
                    note.string = '（原链接 '+target+'）'
                    node.append(note)
        elif old=='img':
            node.name = 'span'
            node.string = attrs.get('alt','')
        elif old in ('input','textarea'):
            node.name = 'span'
            node.string = attrs.get('placeholder','') or attrs.get('aria-label','')
        elif old in ('b','strong'):
            node.name = 'strong'
        elif old=='table':
            node['class'] = 'reader-table'
            node.wrap(soup.new_tag('div',attrs={'class':'reader-table-wrap'}))
        elif old in ('th','td'):
            for prop in ['rowspan','colspan']:
                if str(attrs.get(prop,'')).isdigit():
                    node[prop] = str(attrs[prop])
        elif old not in SAFE_TAGS:
            node.name = 'p' if old=='option' else 'div' if old in UI - {'button','label'} else 'span'
        if old in ('span','button') and attrs.get('data-go') in original_ids and len(node.contents)>0:
            node.name = 'a'
            node['href'] = '#'+attrs['data-go']
    # Preserve first-level sections in long pages while keeping a short internal index on small pages.
    return ''.join(str(n) for n in body.contents), list(dict.fromkeys(sections))

def calculations(source):
    excerpts = []
    for name,title in CALCULATIONS.items():
        match = re.search(r'(?m)^function '+name+r'\([^\n]*',source)
        if not match:
            continue
        end = source.find('\n}',match.end())+2 if not match.group(0).rstrip().endswith('}') else match.end()
        if end < match.end():
            raise ValueError('unterminated historical function '+name)
        excerpt = source[match.start():end]
        excerpts.append(f'<details><summary>{escape(title)}</summary><pre><code>{escape(excerpt)}</code></pre></details>')
    return ''.join(excerpts)

@cache
def material(path, source, extra):
    if path.endswith('.md'):
        source = MarkdownIt('commonmark').enable('table').render(source)
    if path.endswith('.txt'):
        source = '<p>'+escape(source)+'</p>'
    if path.endswith('.js'):
        body, sections = '', []
    else:
        body, sections = render_article(source,path)
    if path=='empower/index.html' and 'app-bootstrap' in source:
        description = document(source).find('meta',attrs={'name':'description'})
        if description:
            body='<h2>工作台说明</h2><p>'+escape(description['content'])+'</p>'
    if path=='index.html' or path=='book-data.js':
        data = labels(source)
        if extra:
            data = dict(labels(extra),**{k:v for k,v in data.items() if k not in labels(extra)})
        for key,title in DATA.items():
            if key in data:
                sections.append(('data-'+key,title))
                body += literal_section(key,title,data[key])
        if path=='index.html':
            sections.append(('calculation-method','历史计算口径与诊断文案'))
            body += '<section id="calculation-method"><h2>历史计算口径与诊断文案</h2>'+calculations(source)+'</section>'
    if path=='empower/index.html' and extra:
        for key,val in labels(extra).items():
            if key in OPS_DATA:
                sections.append(('data-'+key,OPS_DATA[key]))
                body += literal_section(key,OPS_DATA[key],val)
    return body, sections

def page(row, body, sections):
    path = row['path']
    title = row['title']
    nav = ('<nav class="reader-nav"><a href="/material-history/">历史资料目录</a> · '
           f'<a href="{escape(current_url(path))}">查看现行页面</a></nav>')
    notice = '本页收录当时公开的资料。原文中的认证、价格、合作、案例数字及预测反映当时的表述。现行业务和自评规则请查阅现行页面。'
    if path in ('contact/index.html','privacy/index.html'):
        notice = '本页保存更新前的运营与联系说明，供查阅。现行运营主体和联系信息以现行页面为准。'
    if path.startswith('PDTMM'):
        nav = nav.replace('</nav>', ' · <a href="/park-standard/">园区标准与自评</a></nav>')
    return f'''<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex,follow"><meta name="referrer" content="no-referrer">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'self'; form-action 'none'; base-uri 'none'">
<title>{escape(title)} · {row['date']} 版 | OpenFlowOne 历史资料</title>
<link rel="stylesheet" href="/material-history/history.css"></head>
<body class="history-reader"><main class="reader-wrap"><header class="reader-header">{nav}
<h1>{escape(title)}</h1><p class="reader-meta">历史版本日期 {row['date']}　·　替换日期 {row['replaced']}　·　版本 {row['commit'][:7]}</p>
<p class="reader-notice">{notice}</p></header>
{('<details class="reader-toc"><summary>本页目录</summary>'+nav_items(sections)+'</details>') if sections else ''}
<article class="reader-content">{body}</article><footer class="reader-links">{nav}</footer></main></body></html>
'''

def main():
    (OUT/'versions').mkdir(parents=True, exist_ok=True)
    versions = []
    commits = git('rev-list','--first-parent','--reverse',BASE+'..'+END).splitlines()
    for commit in commits:
        before = git('rev-parse',commit+'^1')
        changed = git('diff','--name-only','--diff-filter=MD',before,commit).splitlines()
        for path in changed:
            if path not in NAMES:
                if path.endswith(('.html','.md','.txt')) and not path.startswith(('.github/','tests/')):
                    raise ValueError('unclassified public path '+path)
                continue
            introduced = git('log','--first-parent','-1','--format=%H',before,'--',path)
            row = {
                'path':path,'title':NAMES[path][1],'date':git('show','-s','--format=%cs',introduced),
                'commit':introduced,'asOfCommit':before,'replaced':git('show','-s','--format=%cs',commit),
                'replacementCommit':commit,'blob':git('rev-parse',before+':'+path),
                'url':f'/material-history/versions/{slug_for(path)}-{commit[:7]}.html',
            }
            source = getfile(before,path)
            extra = ''
            if path=='index.html' and 'window.BOOK_STAKES' in source:
                extra = getfile(before,'book-data.js')
            if path=='empower/index.html' and 'app-bootstrap' in source:
                extra = getfile(before,'empower/js/app.js')
            body, sections = material(path,source,extra)
            row['sections'] = len(sections)
            reading_copy = page(row,body,sections)
            (OUT/'versions'/row['url'].rsplit('/',1)[1]).write_text(re.sub(r'[ \t]+(?=\n)', '', reading_copy))
            versions.append(row)
    (OUT/'versions.json').write_text(json.dumps({'versions':versions},ensure_ascii=False,indent=2)+'\n')
    print(f'{len(versions)} reading copies from {len(commits)} mainline releases')

if __name__=='__main__':
    main()
