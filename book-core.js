/* Fixed book weights; no pending normalization, X-Flow equations or five-level thresholds. */
(function(root){
'use strict';
const stakes=typeof module!=='undefined'?require('./book-data.js'):root.BOOK_STAKES;
const VERSION='book-20261018';
const metricIds=stakes.flatMap(st=>st.indicators.map(i=>i.id));
const core=typeof module!=='undefined'?require('./openflow-core.js'):root.OpenFlowCore;
const {pct,band,ahp,completeAHP,scoring}=core.PROFILES.book;
const assess=scoring(stakes.map(st=>({
 id:st.id,weight:st.stakeWeight,indicators:st.indicators.map(i=>({id:i.id,weight:i.w})),
})));
function score(values){
 const {subjects,missing,total}=assess(values);
 const groups=Object.fromEntries(subjects.map(({id,score})=>[id,score]));
 return {groups,missing,total,weightVersion:VERSION};
}
function valuesOf(records,field){return Object.fromEntries(metricIds.map(id=>[id,records?.[id]?.[field]]));}
function evidenceGaps(records){return metricIds.filter(id=>{const r=records?.[id];return !r||!pct(r.baseline)||!r.source?.trim()||!r.observedAt||!r.owner?.trim()||!r.method?.trim()||!r.raw?.trim()||r.quality!=='已核验';});}
function evaluate(project){
 const baseline=score(valuesOf(project.metrics,'baseline')),target=score(valuesOf(project.metrics,'target')),actual=score(valuesOf(project.metrics,'actual'));
 const evidenceMissing=evidenceGaps(project.metrics);
 const actualMissing=metricIds.filter(id=>{const r=project.metrics[id];return !pct(r.actual)||!r.actualSource?.trim()||!r.actualDate||r.actualQuality!=='已核验';});
 return {baseline,target,actual,evidenceMissing,actualMissing,measurementStatus:'换算细则待作者确认；仅为已输入百分比的加权核算',modelStatus:'X-Flow方程与参数待确认，正式动态模拟未启用',gradeStatus:'五级评价阈值待确认，未评级'};
}
function actionEvaluation(project,action){
 const current=score(valuesOf(project.metrics,'baseline'));
 const after=score(Object.fromEntries(metricIds.map(id=>[id,pct(action.targets?.[id])?action.targets[id]:project.metrics[id].baseline])));
 const known=['cost','months','staff'].every(k=>Number.isFinite(action[k])&&action[k]>=0)&&['budget','months','staff'].every(k=>Number.isFinite(project.limits[k])&&project.limits[k]>=0);
 const feasible=known? action.cost<=project.limits.budget&&action.months<=project.limits.months&&action.staff<=project.limits.staff:null;
 const groupChanges=Object.fromEntries(stakes.map(st=>[st.id,current.groups[st.id]===null||after.groups[st.id]===null?null:after.groups[st.id]-current.groups[st.id]]));
 return {feasible,after,delta:current.total===null||after.total===null?null:after.total-current.total,groupChanges,scope:'人工目标假设的静态差额，不是因果预测或投入产出率'};
}
const api={VERSION,metricIds,pct,score,band,ahp,completeAHP,valuesOf,evaluate,actionEvaluation};
if(typeof module!=='undefined')module.exports=api;else root.BookCore=api;
})(typeof window!=='undefined'?window:globalThis);
