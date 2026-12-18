// Standalone HTML reports keep an attributed, offline-readable copy of the server ledger.
(() => {
  'use strict';
  const fields={title:'项目名称',baseline:'基线',goal:'目标',owner:'负责人',due:'截止日期',evidenceIds:'证据关联',status:'状态',date:'复评日期',reviewer:'填报的复核人',actual:'实际结果',position:'顺序'};
  const actions={create:'登记',update:'修改',delete:'移除'};
  function appendix(html,audit,module,sceneId='') {
    const doc=new DOMParser().parseFromString(html,'text/html');
    const section=doc.createElement('section');section.id='park-audit';
    const add=(parent,tag,value)=>{const el=doc.createElement(tag);el.textContent=value;parent.append(el);return el;};
    add(section,'h2','整改与复评操作记录');
    add(section,'p','操作账号取自提交时的登录会话。复评表中填写的复核人另列于业务记录。');
    const events=audit.entries.filter(e=>e.module===module && (module!=='upgrade'||e.sceneId===sceneId));
    if(events.length) {
      const table=doc.createElement('table'),head=table.createTHead().insertRow(),body=table.createTBody();
      for(const title of ['服务器时间（UTC）','操作账号','整改或复评','操作','涉及字段'])add(head,'th',title);
      for(const e of [...events].reverse()){
        const row=body.insertRow();
        row.dataset.eventId=String(e.id);row.dataset.actorId=e.actorId;
        const record=e.taskTitle+'（'+e.taskId+'）'+(e.kind==='review'?' · 第 '+e.reviewNumber+' 次复评 '+(e.reviewDate||''):'');
        for(const v of [new Date(e.at).toISOString(),e.actorName,record,actions[e.operation],e.fields.map(k=>fields[k]||k).join('、')])add(row,'td',v);
        row.cells[1].title='账号 ID '+e.actorId;
      }
      section.append(table);
    }else add(section,'p','本次报告对应的整改和复评暂无已记录的云端操作。');
    add(section,'p','协作记录启用前已存在的内容保留原始业务记录，原操作账号未记录。');
    doc.body.append(section);
    return '<!doctype html>\n'+doc.documentElement.outerHTML;
  }
  window.ParkReportAudit={appendix};
})();
