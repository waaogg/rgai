import {visibleCase} from './contacts.mjs';
import {day,deny,minute,textField,token} from './store.mjs';

const channels=['wechat','alipay'];
const title=ch=>ch==='wechat'?'微信':'支付宝';
const channelKey=(ch,v)=>'merchant-picture/'+ch+'/'+v;
const cardKey=(id,seq)=>'merchant/'+id+'/'+seq;
const noteKey=(id,actor)=>'private-note/'+id+'/'+actor;
const draftKey=(id,actor,cycle)=>'private-draft/'+id+'/'+actor+'/'+cycle;
const canRead=(v)=>Number.isSafeInteger(v)&&v>0;
export function staffWork(store){
 const {run,all,get,encrypt,decrypt,throttle,tx}=store;
 const work=id=>get('SELECT * FROM staff_work WHERE case_id=?',id);
 const enabled=actor=>get("SELECT 1 FROM sqlite_master WHERE type='table' AND name='desk_users'")&&get('SELECT 1 FROM desk_users WHERE name=? AND enabled=1 AND must_change=0',actor);
 const staff=()=>get("SELECT 1 FROM sqlite_master WHERE type='table' AND name='desk_users'")?
  all('SELECT name FROM desk_users WHERE enabled=1 AND must_change=0 ORDER BY name').map(x=>x.name):[];
 function log(id,actor,kind,at,target=null,text=null){
  const event=run('INSERT INTO staff_actions(case_id,actor,kind,target,content,at) VALUES(?,?,?,?,?,?)',id,actor,kind,target,text?encrypt(noteKey(id,actor),text):null,at);
  run('UPDATE staff_work SET private_rev=private_rev+1 WHERE case_id=?',id);
  return event.lastInsertRowid
 }
 function requireMine(id,actor,emptyOK=false){
  const assigned=work(id)?.assignee;
  if(assigned&&assigned!==actor.name)deny(409,'这张工单由其他同事接待，请先转交或接管。');
  if(!assigned&&!emptyOK)deny(409,'请先接手这张工单。')
 }
 function own(t,name,now){
  if(!work(t.id).assignee){
   run('UPDATE staff_work SET assignee=? WHERE case_id=?',name,t.id);
   log(t.id,name,'claim',now)
  }
 }
 function mark(id,name,seq){
  if(seq>0)run('INSERT INTO staff_reads(case_id,actor,seq) VALUES(?,?,?) ON CONFLICT(case_id,actor) DO UPDATE SET seq=excluded.seq WHERE excluded.seq>staff_reads.seq',id,name,seq)
 }
 function shift(t,actor,input,now){
  const before=work(t.id).assignee;
  const taking=input.action==='takeover';
  if(!before||before===(taking?actor.name:input.to))deny(409,'接待状态已变化，请重新选择。');
  if(taking&&actor.role!=='super')deny(403,'仅超级管理员可接管。');
  if(!taking)requireMine(t.id,actor);
  const next=taking?actor.name:input.to;
  if(typeof next!=='string'||!enabled(next))deny(422,'请选择已启用并完成首次登录的同事。');
  const reason=textField(input.reason,900);
  run('UPDATE staff_work SET assignee=? WHERE case_id=?',next,t.id);
  log(t.id,actor.name,input.action,now,taking?before:next,reason);
  // Existing replies from an old email cannot be silently posted after reassignment.
  run("UPDATE cases SET claimedAt=? WHERE id=?",now,t.id)
 }
 function publicCard(id,row){
  return {channel:row.channel,method:title(row.channel),merchant:decrypt(cardKey(id,row.seq),row.merchant),
   active:!row.revoked,seq:row.seq}
 }
 function cardList(id){
  return new Map(all('SELECT seq,channel,merchant,revoked FROM cash_cards WHERE case_id=?',id).map(r=>[r.seq,publicCard(id,r)]))
 }
 function channelList(){
  return channels.map(channel=>{
   const c=get('SELECT channel,version,merchant,updated,image IS NOT NULL present FROM cash_channels WHERE channel=?',channel);
   return {channel,label:title(channel),ready:!!c?.present,version:c?.version||'',updated:c?.updated||null,
    merchant:c?.merchant?decrypt('merchant-name/'+channel+'/'+c.version,c.merchant):''}
  })
 }
 function configure(actor,input,uploads,now=Date.now()){
  const {channel,remove=false}=input;
  if(actor.role!=='super')deny(403,'仅超级管理员能维护收款码。');
  if(!channels.includes(channel)||typeof remove!=='boolean')deny(422,'请选择微信或支付宝。');
  const file=uploads[0];
  if(remove?uploads.length:uploads.length!==1||!file.mime.startsWith('image/')||file.body.length>3*1024*1024)
   deny(422,'上传一张不超过 3 MB 的 PNG、JPG 或 WebP 商户收款码。');
  const merchant=remove?'':textField(input.merchant,150);
  if(!remove&&(!input.confirmed||input.confirmed!==true||merchant.length>48||/[\r\n<>]/.test(merchant)))deny(422,'请核实收款方和使用范围后再启用。');
  const v=token();
  return tx(()=>{
   const old=get('SELECT version FROM cash_channels WHERE channel=?',channel);
   if((old?.version||'')!==input.channelVersion)deny(409,'渠道已被更新，请重新打开设置。');
   const names=remove?null:encrypt('merchant-name/'+channel+'/'+v,merchant);
   const sealed=remove?null:encrypt(channelKey(channel,v),file.body);
   run('INSERT OR REPLACE INTO cash_channels VALUES(?,?,?,?,?,?,?)',channel,v,names,sealed,file?.mime||null,now,actor.name);
   run('INSERT INTO cash_history(channel,actor,action,version,at) VALUES(?,?,?,?,?)',channel,actor.name,remove?'disable':'update',v,now);
   if(old){
    run('UPDATE cases SET revision=revision+1 WHERE id IN (SELECT case_id FROM cash_cards WHERE channel=? AND version=? AND revoked IS NULL)',channel,old.version);
    run('UPDATE cash_cards SET revoked=?,revoked_by=? WHERE channel=? AND version=? AND revoked IS NULL',now,actor.name,channel,old.version)
   }
   return {channels:channelList()}
  })
 }
 function codeImage(channel,version){
  if(!channels.includes(channel))deny(404,'收款码不可用。');
  const c=get('SELECT image,mime FROM cash_channels WHERE channel=? AND version=?',channel,version);
  if(!c?.image)deny(404,'收款码已失效。');
  return {mime:c.mime,body:decrypt(channelKey(channel,version),c.image,true)}
 }
 function picture(seq,owner){
  if(!canRead(seq))deny(404,'收款码不可用。');
  const row=get("SELECT p.channel,p.version FROM cash_cards p JOIN cases c ON c.id=p.case_id WHERE p.seq=? AND p.revoked IS NULL AND c.status<>'closed' AND (?=1 OR "+visibleCase+")",seq,owner===null?1:0,owner||'',owner||'');
  if(!row)deny(404,'收款码不可用。');
  return codeImage(row.channel,row.version)
 }
 function sendCard(t,actor,input,now,append){
  requireMine(t.id,actor);
  const c=channelList().find(x=>x.channel===input.channel);
  if(!c?.ready||input.channelVersion!==c.version)deny(409,'此渠道尚未启用或已更新，请刷新确认。');
  if(get('SELECT 1 FROM cash_cards WHERE case_id=? AND revoked IS NULL',t.id))deny(409,'本单已有有效收款卡，请先核对或撤回原卡。');
  throttle('cash/'+actor.name,12,minute,now);
  const seq=append(t.id,'staff','请在本工单核对收款卡与约定金额。已付款请勿重复支付。',now,[],true);
  run('INSERT INTO cash_cards(seq,case_id,channel,version,merchant,created) VALUES(?,?,?,?,?,?)',seq,t.id,c.channel,c.version,encrypt(cardKey(t.id,seq),c.merchant),now);
  run('INSERT INTO staff_authors VALUES(?,?)',seq,actor.name);
  log(t.id,actor.name,'sendCode',now,c.label)
 }
 function revoke(t,actor,input,now){
  if(actor.role!=='super')requireMine(t.id,actor);
  if(!canRead(input.seq)||!run('UPDATE cash_cards SET revoked=?,revoked_by=? WHERE case_id=? AND seq=? AND revoked IS NULL',now,actor.name,t.id,input.seq).changes)deny(409,'收款卡已更新，请刷新。');
  log(t.id,actor.name,'revokeCode',now)
 }
 function getDraft(t,name,now=Date.now()){
  const d=get('SELECT draft_rev,basis,content,updated FROM staff_drafts WHERE case_id=? AND actor=? AND cycle=?',t.id,name,t.cycle);
  if(!d||d.updated<now-day)return {draftRev:0,text:'',basis:t.revision};
  return {draftRev:d.draft_rev,basis:d.basis,text:d.content?decrypt(draftKey(t.id,name,t.cycle),d.content):'',updated:d.updated}
 }
 function saveDraft(t,name,input,now=Date.now()){
  const {basis,draftRev,text,cycle}=input;
  if(cycle!==t.cycle||t.status==='closed'||!canRead(basis)||basis>t.revision)deny(409,'工单状态已改变，请保留原文并刷新。');
  if(typeof text!=='string'||text.length>1200||Buffer.byteLength(text)>3600)deny(422,'请缩短草稿。');
  if(text.trim())textField(text);
  const before=getDraft(t,name,now);
  if(draftRev!==before.draftRev){
   if(before.text===text&&before.basis===basis)return {draftRev:before.draftRev};
   deny(409,'其他页面已经保存新草稿，请核对两个版本。')
  }
  const v=token();
  run('INSERT OR REPLACE INTO staff_drafts VALUES (?,?,?,?,?,?,?)',t.id,name,cycle,v,basis,text?encrypt(draftKey(t.id,name,cycle),text):null,now);
  return {draftRev:v}
 }
 function detail(t,thread,actor){
  const w=work(t.id);
  const trail=all('SELECT actor,kind,at,target,content FROM staff_actions WHERE case_id=? ORDER BY id DESC LIMIT 100',t.id).reverse()
   .map(({content,...v})=>({...v,text:content?decrypt(noteKey(t.id,v.actor),content):''}));
  const authors=new Map(all('SELECT a.seq,a.actor FROM staff_authors a JOIN messages m ON m.seq=a.seq WHERE m.case_id=?',t.id).map(m=>[m.seq,m.actor]));
  for(const m of thread.messages)if(authors.has(m.seq))m.author=authors.get(m.seq);
  return {...thread,assignee:w.assignee,waiting:w.waiting,cycle:t.cycle,privateRev:w.private_rev,seen:t.seen,source:t.source,
   draft:getDraft(t,actor.name),trail,team:staff(),channels:channelList()}
 }
 return {work,requireMine,own,mark,shift,log,cardList,channelList,configure,codeImage,picture,sendCard,revoke,saveDraft,detail,enabled}
}

// Called while disabling a staff account, in the account transaction.
export function releaseWork(store,name,by,now){
 const w=staffWork(store);
 for(const row of store.all("SELECT c.id,c.answeredAt FROM staff_work w JOIN cases c ON c.id=w.case_id WHERE w.assignee=? AND c.status<>'closed'",name)){
  store.run('UPDATE staff_work SET assignee=NULL,waiting=COALESCE(waiting,?) WHERE case_id=?',now,row.id);
  store.run("UPDATE cases SET status='waiting',claimedAt=NULL,revision=revision+1,modified=? WHERE id=?",now,row.id);
  w.log(row.id,by,'release',now,name)
 }
 store.run('DELETE FROM staff_drafts WHERE actor=?',name)
}
