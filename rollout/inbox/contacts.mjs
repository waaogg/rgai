// A contact identifies a set of tickets. Only the original device or a holder of
// the matching private recovery key can join it. Never join by contact alone.
import {randomBytes} from 'node:crypto';
import {deny,same,minute,day,token,mailAddress} from './store.mjs';
// Check the clock on each read, even between cleanup passes or for a retained appointment.
const lifetime=30*day;
export const visibleCase=`(c.owner=? OR (c.modified>=CAST(unixepoch('subsec')*1000 AS INTEGER)-${lifetime} AND c.id IN (SELECT l.case_id FROM case_profiles l JOIN customer_access g ON g.profile=l.profile WHERE g.owner=?)))`;
const types={phone:'手机号',wechat:'微信号',qq:'QQ 号',email:'邮箱'};
function normalize(input){
 const kind=input?.kind;
 if(typeof kind!=='string'||!Object.hasOwn(types,kind)||typeof input.value!=='string'||input.value.length>160)deny(422,'请选择联系方式并核对填写内容。');
 let value=input.value.normalize('NFKC').trim();
 if(kind==='phone'){
  value=value.replace(/[ -]/g,'').replace(/^(?:\+86|0086)(?=1\d{10}$)/,'');
  if(!/^1[3-9]\d{9}$/.test(value))deny(422,'请核对 11 位手机号。')
 }else if(kind==='wechat'){
  if(!/^[a-zA-Z][a-zA-Z0-9_-]{5,19}$/.test(value))deny(422,'微信号为 6 至 20 位，请用字母开头，可含数字、下划线和短横线。')
 }else if(kind==='qq'){
  if(!/^[1-9]\d{4,11}$/.test(value))deny(422,'请填写 5 至 12 位数字的 QQ 号。')
 }else{
  try{value=mailAddress(value).toLowerCase()}catch{deny(422,'请核对邮箱地址。')}
 }
 return {kind,value}
}
function mask(kind,value){
 if(kind==='email'){
  const [a,b]=value.split('@');
  return a[0]+'***@'+b[0]+'***.'+b.split('.').at(-1)
 }
 return value.slice(0,kind==='phone'?3:1)+'••••'+value.slice(kind==='phone'?-4:-2)
}
const freshCode=()=>('MWK-'+randomBytes(12).toString('hex').toUpperCase().match(/.{6}/g).join('-'));
export function customerHistory(s){
 const {get,run,all,sign,encrypt,decrypt,throttle,tx}=s;
 const hash=({kind,value})=>sign('customer-index',kind+'\n'+value.toLowerCase());
 const proof=(key,code)=>sign('customer-proof',key+'\n'+code.replace(/[-\s]/g,'').toUpperCase());
 const decode=p=>JSON.parse(decrypt('identity/'+p.id,p.payload));
 const profile=(id,now=Date.now())=>get('SELECT p.* FROM case_profiles l JOIN customer_profiles p ON p.id=l.profile JOIN cases c ON c.id=l.case_id WHERE l.case_id=? AND c.modified>=?',id,now-lifetime);
 const count=(p,now)=>get('SELECT count(*) n FROM case_profiles l JOIN cases c ON c.id=l.case_id WHERE l.profile=? AND c.modified>=?',p.id,now-lifetime).n;
 function brief(id){
  const p=profile(id);
  if(!p)return null;
  return {kind:p.kind,label:types[p.kind],masked:mask(p.kind,decode(p).value)}
 }
 function link(id,owner,input,now){
  if(input===undefined||input===null)return;
  if(input.allow!==true)deny(422,'请确认使用联系方式关联工单。');
  if(!get('SELECT 1 FROM cases WHERE id=? AND modified>=?',id,now-lifetime))deny(422,'仅可关联最后更新在 30 天内的工单。');
  if(profile(id,now))deny(409,'工单已关联，请刷新后核对。');
  const clean=normalize(input),key=hash(clean);
  let p=get('SELECT p.id FROM customer_profiles p JOIN customer_access g ON p.id=g.profile WHERE g.owner=? AND p.contact_hash=? AND EXISTS(SELECT 1 FROM case_profiles l JOIN cases c ON c.id=l.case_id WHERE l.profile=p.id AND c.modified>=?) ORDER BY g.granted DESC,p.id LIMIT 1',owner,key,now-lifetime);
  if(!p){
   p={id:token()};const code=freshCode();
   run('INSERT INTO customer_profiles VALUES(?,?,?,?,?,?)',p.id,clean.kind,key,encrypt('identity/'+p.id,JSON.stringify({value:clean.value,code})),proof(key,code),now);
   run('INSERT INTO customer_access VALUES(?,?,?)',p.id,owner,now)
  }
  run('INSERT INTO case_profiles(case_id,profile) VALUES(?,?)',id,p.id);
  if(input.includeOld===true){
   const others=all('SELECT id FROM cases c WHERE owner=? AND id<>? AND c.modified>=? AND NOT EXISTS(SELECT 1 FROM case_profiles l WHERE l.case_id=c.id)',owner,id,now-lifetime);
   for(const old of others){
    run('INSERT INTO case_profiles(case_id,profile) VALUES(?,?)',old.id,p.id);
    run('UPDATE cases SET revision=revision+1 WHERE id=?',old.id)
   }
  }
 }
 function bind(t,owner,input,now){
  if(t.owner!==owner||!input.contact)deny(403,'仅原设备可为此工单关联联系方式。');
  throttle('history-link/'+owner,6,10*minute,now);
  link(t.id,owner,input.contact,now);
  run('UPDATE cases SET revision=revision+1 WHERE id=?',t.id)
 }
 function checkProfile(t,owner,now){
  const p=profile(t.id,now);
  if(!p||!get('SELECT 1 FROM customer_access WHERE profile=? AND owner=?',p.id,owner))deny(404,'当前浏览器未关联此记录。');
  return p
 }
 function backup(t,owner,now){
  throttle('history-key/'+owner,10,minute,now);
  const p=checkProfile(t,owner,now);
  return {code:decode(p).code,total:count(p,now),...brief(t.id)}
 }
 function unlink(t,owner,now){
  const p=checkProfile(t,owner,now);
  if(t.owner!==owner)deny(403,'为保护原工单，请在创建工单的设备解除关联。');
  run('DELETE FROM case_profiles WHERE case_id=?',t.id);
  run('UPDATE cases SET revision=revision+1 WHERE id=?',t.id);
  run('DELETE FROM uu_shares WHERE case_id=?',t.id)
 }
 function restore(owner,ip,input,now=Date.now()){
  // Charge invalid attempts outside the transaction too. No account-existence oracle.
  throttle('history-ip/'+ip,30,10*minute,now);throttle('history-device/'+owner,10,10*minute,now);
  const clean=normalize(input.contact),key=hash(clean);
  throttle('history-contact/'+key,15,10*minute,now);
  const raw=typeof input.code==='string'&&input.code.length<80?input.code:'';
  const digest=proof(key,raw);
  return tx(()=>{
   const p=get('SELECT id,secret_hash FROM customer_profiles WHERE contact_hash=? AND secret_hash=?',key,digest);
   const total=p&&same(p.secret_hash,digest)?count(p,now):0;
   if(!total)deny(422,'联系方式或找回码不正确，或已无可找回的关联记录。');
   run('INSERT INTO customer_access VALUES(?,?,?) ON CONFLICT(profile,owner) DO UPDATE SET granted=excluded.granted',p.id,owner,now);
   return {total}
  })
 }
 function reveal(t,actor,work,now=Date.now()){
  return tx(()=>{
   work.requireMine(t.id,actor);
   if(t.status==='closed')deny(409,'已结束的工单无法查看联系方式。');
   const p=profile(t.id);if(!p)deny(404,'未填写联系方式。');
   throttle('contact-read/'+actor.name,20,minute,now);
   throttle('contact-day/'+actor.name,200,day,now);
   work.log(t.id,actor.name,'viewContact',now);
   return {label:types[p.kind],value:decode(p).value}
  })
 }
 return {brief,link,bind,backup,unlink,restore,reveal}
}
