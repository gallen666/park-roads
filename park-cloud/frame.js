/* Only the authenticated workspace can supply the two stores for a cloud editor. */
(() => {
  'use strict';
  if(new URLSearchParams(location.search).get('cloud')!=='1')return;
  let editor;
  try {if(parent!==window)editor=parent.ParkCloudFrame?.connect(window);}catch {}
  if(!editor) {
    document.documentElement.style.visibility='hidden';
    location.replace('/park-cloud/');
    return;
  }
  window.ParkCloudEditing=editor;
  document.documentElement.classList.add('cloud-frame');
  const css=document.createElement('link');css.rel='stylesheet';css.href='/park-cloud/frame.css';document.head.append(css);
  document.addEventListener('click',event=>{
    const link=event.target.closest?.('a[href]');
    if(!link || link.hasAttribute('download'))return;
    const target=new URL(link.href,location.href);
    if(target.origin===location.origin&&target.pathname===location.pathname&&target.search===location.search)return;
    event.preventDefault();
    const route={'/park-standard/':'standard','/park-upgrade/':'upgrade','/eco-park/':'eco'}[target.pathname];
    if(target.origin===location.origin && route)editor.go(route);
  },true);
  const viewer=editor.role==='viewer';
  const safeControls=[
    '#assessment-subject','.ast-result button','.ast-toolbar button:nth-child(2)',
    '.stage-select','.subject-chip','.weight-link','#indicator-search','.indicator-card button','.guide-picker select','.guide-tabs button','#up-scenes','#up-export','[data-tab]','[data-check]',
    '#criterion-search','#status-filter','[data-domain]','#export-report','[data-cloud-audit]'
  ].join(',');
  const controls='input,select,textarea,button';
  function protect(node) {
    if(node.matches(controls) && !node.matches(safeControls) && !node.disabled)node.disabled=true;
  }
  function decorate(card) {
    if(card.querySelector('[data-cloud-audit]'))return;
    const eco=location.pathname==='/eco-park/';
    const sceneId=eco?'':document.getElementById('up-scenes')?.value;
    if(!eco&&!sceneId)return;
    const taskId=eco?card.dataset.task:sceneId+'-'+card.dataset.task;
    const link=document.createElement('button');link.type='button';link.className='cloud-audit-link';
    link.dataset.cloudAudit=taskId;link.textContent='查看此项操作记录';
    link.addEventListener('click',()=>editor.showAudit({module:eco?'eco':'upgrade',sceneId,taskId}));
    (card.querySelector('summary,h3')||card.firstElementChild)?.after(link);
  }
  function scan(node) {
    if(!(node instanceof Element))return;
    if(viewer){protect(node);node.querySelectorAll(controls).forEach(protect);}
    if(node.matches('.task-card[data-task]'))decorate(node);
    node.querySelectorAll('.task-card[data-task]').forEach(decorate);
  }
  if(viewer) {
    document.documentElement.classList.add('cloud-viewer');
    document.addEventListener('submit',event=>{event.preventDefault();event.stopImmediatePropagation();},true);
    for(const type of ['click','input','change']){
      document.addEventListener(type,event=>{
        const input=event.target.closest?.(controls);
        if(input && !input.matches(safeControls)){event.preventDefault();event.stopImmediatePropagation();}
      },true);
    }
  }
  addEventListener('DOMContentLoaded',()=>{
    scan(document.body);
    const observer=new MutationObserver(records=>{
      for(const change of records){
        if(change.type==='attributes'){if(viewer)protect(change.target);}
        else change.addedNodes.forEach(scan);
      }
    });
    observer.observe(document.body,{childList:true,subtree:true,attributes:viewer,attributeFilter:viewer?['disabled']:undefined});

    for(const id of ['assessment-project','assessment-period','up-park','up-period','park-name','park-period']){
      const input=document.getElementById(id);if(input)input.readOnly=true;
    }
    const isolationCopy=document.querySelector('#setup .section-head p, #project .sec-heading p');
    if(isolationCopy)isolationCopy.textContent='评分、共用证据和整改记录保存在本园区的本期档案。';
  });
})();
