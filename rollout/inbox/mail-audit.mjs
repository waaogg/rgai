import {openSync,readSync,closeSync,fstatSync,constants} from 'node:fs';
import {day,minute,deny} from './store.mjs';
import {orderNo} from './orders.mjs';

// This service receives only a numeric safety summary. It has no read access to
// Maildesk's SQLite files, messages, tokens or customer link store.
const reportFile='/run/rgai-mail-audit/overview-v2.json';
const folders=['inbox','junk','sent','drafts','archive','deleted'];
const fields=['schema','generatedAt','total','checked','pending','flagged','markedUsed',
 'reviewed','unchanged','oldestCheckAt','latestReviewAt','links','opened','closed','expired',
 'reauth','syncErrors','linkedIssues','invalidGrant','healthy','audited','completeAudits',
 'latestAuditAt','externalEvidence',...folders.flatMap(k=>[k+'Done',k+'Count'])];
const holdKey='outlook-safety-hold';
const requireSupervisor=actor=>{
 if(actor?.role!=='super')deny(403,'仅超级管理员可以查看和管理邮箱发卡。')
};

export function readMailSummary(now=Date.now(),file=reportFile){
 let fd;
 try{
  fd=openSync(file,constants.O_RDONLY|constants.O_NONBLOCK|constants.O_NOFOLLOW);
  const stat=fstatSync(fd);
  if(!stat.isFile()||stat.size>2048||stat.size<2)return null;
  const bytes=Buffer.alloc(stat.size);
  if(readSync(fd,bytes)!==bytes.length)return null;
  const d=JSON.parse(bytes.toString('utf8'));
  if(!d||Object.keys(d).length!==fields.length||fields.some(k=>!Number.isSafeInteger(d[k])||d[k]<0)||
    d.schema!==2||!d.generatedAt||d.generatedAt>now+minute||d.checked>d.total||
    d.pending+d.flagged+d.markedUsed>d.total||d.reviewed>d.pending||d.unchanged>d.reviewed||
    d.opened>d.links||d.closed+d.expired>d.links||d.latestReviewAt>d.generatedAt+minute||
    d.oldestCheckAt>d.generatedAt+minute||!!d.oldestCheckAt!==!!d.checked||!!d.latestReviewAt!==!!d.reviewed||
    d.healthy+d.reauth+d.syncErrors>d.total||d.invalidGrant>d.reauth+d.syncErrors||
    d.linkedIssues>d.links-d.closed-d.expired||d.audited>d.total||d.completeAudits>d.audited||
    d.latestAuditAt>d.generatedAt+minute||(!d.audited&&d.latestAuditAt)||d.externalEvidence>d.audited||
    folders.some(k=>d[k+'Done']>d.audited||d[k+'Done']<d.completeAudits||
      (!d[k+'Done']&&d[k+'Count'])))return null;
  return {...d,stale:now-d.generatedAt>5*minute}
 }catch{return null}
 finally{if(fd!==undefined)closeSync(fd)}
}
function lastHold(get){
 const row=get('SELECT v FROM meta WHERE k=?',holdKey);
 if(!row)return null;
 let record;
 try{record=JSON.parse(row.v)}catch{record=null}
 if(!Number.isSafeInteger(record?.at)||record.at<=0||record.at>8.64e15-day||typeof record.actor!=='string')
  deny(503,'无法确定邮箱发卡暂停状态，请联系超级管理员。');
 return {at:record.at,actor:record.actor,until:record.at+day}
}
export function mailHoldUntil(get,now=Date.now()){
 const h=lastHold(get);
 return h&&h.until>now?h.until:0
}
// A damaged safety record must not interrupt unrelated ticket polling.
export function mailHoldForDesk(get){
 try{return mailHoldUntil(get)}catch{return -1}
}
export function mailAudit(store,actor,now=Date.now(),file=reportFile){
 requireSupervisor(actor);
 const {get,all}=store;
 const {total,issued}=get("SELECT count(*) total,count(issued) issued FROM card_pool WHERE product='outlook-mail'");
 const recent=all(`SELECT c.issued,d.order_number FROM card_pool c
  LEFT JOIN card_deliveries d ON d.card_id=c.id
  WHERE c.product='outlook-mail' AND c.issued IS NOT NULL ORDER BY c.issued DESC,c.id DESC LIMIT 8`)
  .map(row=>({at:row.issued,order:row.order_number?orderNo(row.order_number):null}));
 return {asOf:now,available:total-issued,issued,recent,hold:lastHold(get),summary:readMailSummary(now,file)}
}
// Order reconciliation only. Do not join conversations or fetch delivery payloads.
export function mailHistory(store,actor,params){
 requireSupervisor(actor);
 const page=params.get('page')||'1',query=(params.get('order')||'').trim().toUpperCase();
 if(!/^[1-9]\d{0,6}$/.test(page)||params.getAll('page').length>1||params.getAll('order').length>1||
    query&&!/^(?:MO-)?\d{1,12}$/.test(query))deny(400,'请输入有效的订单号或页码。');
 const limit=8,filter=query?' AND d.order_number=?':'';
 const args=query?[Number(query.replace(/^MO-/,''))]:[];
 const from=" FROM card_pool c LEFT JOIN card_deliveries d ON d.card_id=c.id WHERE c.product='outlook-mail' AND c.issued IS NOT NULL"+filter;
 const total=store.get('SELECT count(*) n'+from,...args).n;
 const index=Math.min(Number(page),Math.max(1,Math.ceil(total/limit)));
 const items=store.all('SELECT c.issued,d.order_number'+from+' ORDER BY c.issued DESC,c.id DESC LIMIT ? OFFSET ?',...args,limit,(index-1)*limit)
  .map(r=>({at:r.issued,order:r.order_number?orderNo(r.order_number):null}));
 return {total,page:index,items,limit}
}
export function suspendMail(store,actor,data,now=Date.now()){
 requireSupervisor(actor);
 if(data?.confirm!==true||data?.action!=='hold24h'||!Number.isSafeInteger(data.previousAt))deny(400,'请先确认暂停 24 小时。');
 return store.tx(()=>{
  const old=lastHold(store.get);
  if((old?.at||0)!==data.previousAt||old?.until>now)deny(409,'暂停状态已更新，请刷新后查看。');
  const value=JSON.stringify({at:now,actor:actor.name});
  store.run('INSERT INTO meta(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v',holdKey,value);
  return {until:now+day}
 })
}
