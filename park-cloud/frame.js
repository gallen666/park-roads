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
  addEventListener('DOMContentLoaded',()=>{
    for(const id of ['assessment-project','assessment-period','up-park','up-period','park-name','park-period']){
      const input=document.getElementById(id);if(input)input.readOnly=true;
    }
    const isolationCopy=document.querySelector('#setup .section-head p, #project .sec-heading p');
    if(isolationCopy)isolationCopy.textContent='本期评分、共用证据和整改记录随当前账号保存。';
  });
})();
