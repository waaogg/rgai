import {randomBytes} from 'node:crypto';
import {resolveMx} from 'node:dns/promises';
import {deny,minute,senderRoute} from '../inbox/store.mjs';
import {callbackPath,senderAddress,inboundAddress,inboundDomain,hookSecret,isSender} from './brevo-inbound.mjs';
import {sendBrevo} from './brevo.mjs';

const production='https://rgai.waaogg.cn';
const canon=v=>String(v||'').toLowerCase().replace(/\.$/,'');
function current(s){
 const row=s.setting(),cfg=row&&s.unpack(row);
 if(!row?.enabled||!row.verified||!isSender(cfg))deny(409,'请先使用 Brevo API 验证 support@waaogg.cn 发信。');
 return {row,cfg,route:senderRoute(cfg.relay)}
}
async function checkMx(resolve){
 const mx=await resolve(inboundDomain).catch(()=>[]);
 if(mx.length!==2||![1,2].every(i=>mx.some(r=>canon(r.exchange)==='inbound'+i+'.sendinblue.com'&&Number(r.priority)===10*i))){
  deny(409,'收信子域名的两条 Brevo MX 还没有就绪。')
 }
}
// Run only by the operator. Never publish a webhook URL selected by a request.
export async function registerHook(s,origin,{request=fetch,resolve=resolveMx}={}){
 if(origin!==production)deny(400,'只能为正式站创建收信连接。');
 const {row,cfg,route}=current(s);
 await checkMx(resolve);
 const url=origin+callbackPath;
 const existing=s.get('SELECT * FROM brevo_incoming WHERE version=?',row.version);
 const call=async(method,path,body)=>{
  const r=await request('https://api.brevo.com/v3/webhooks'+path,{
   method,redirect:'error',signal:AbortSignal.timeout(12000),
   headers:{'api-key':cfg.relay.auth,'content-type':'application/json',accept:'application/json'},
   ...(body?{body:JSON.stringify(body)}:{})
  });
  const data=await r.json().catch(()=>({}));
  if(r.status===401||r.status===403)deny(403,'请检查 Brevo Webhooks 的读写权限和服务器 IP 授权。');
  if(method==='GET'&&r.status===400&&/webhook record does not exist/i.test(data?.message||''))return {webhooks:[]};
  if(!r.ok)deny(502,'Brevo 收信连接未能配置，返回状态 '+r.status+'。');
  return data
 };
 const token=hookSecret(s,row.version,origin);
 const description='Miaowu reply '+s.sign('brevo-owner',url+'\n'+row.version).slice(0,16);
 const list=await call('GET','?type=inbound');
 if(!Array.isArray(list.webhooks))deny(502,'无法读取 Brevo 收信连接。');
 const matches=list.webhooks.filter(w=>canon(w.domain)===inboundDomain||w.url===url);
 if(matches.length>1||matches.some(w=>w.url!==url||w.description!==description||w.domain&&canon(w.domain)!==inboundDomain)){
  deny(409,'已有其他收信连接，已保留原设置。')
 }
 let id=matches[0]?.id;
 if(!matches.length){
  const made=await call('POST','',{type:'inbound',events:['inboundEmailProcessed'],url,domain:inboundDomain,
   description,auth:{type:'bearer',token}});
  id=made.id
 }
 if(!Number.isSafeInteger(Number(id))||Number(id)<1)deny(502,'Brevo 尚未返回有效的连接编号。');
 s.tx(()=>{
  const fresh=current(s);if(fresh.row.version!==row.version||fresh.route!==route)deny(409,'发信设置已变化。');
  if(existing?.hook_id===Number(id)&&existing.route===route)return;
  s.run('INSERT OR REPLACE INTO brevo_incoming(version,hook_id,route,created,result) VALUES(?,?,?,?,?)',row.version,Number(id),route,Date.now(),'configured')
 });
 return {id:Number(id),created:!matches.length}
}
export async function testInbox(s,mode='forward',{resolve=resolveMx,send=sendBrevo,now=Date.now()}={}){
 if(!['direct','forward'].includes(mode))deny(400,'未知的收信测试。');
 await checkMx(resolve);
 const {row,cfg,route}=current(s);
 const code=randomBytes(24).toString('hex');
 const proof=s.sign('brevo-probe',mode+'\n'+code);
 s.tx(()=>{
  const link=s.get('SELECT * FROM brevo_incoming WHERE version=?',row.version);
  if(!link)deny(409,'请先配置 Brevo 收信回调。');
  if(mode==='forward'&&!link.direct_at)deny(409,'请先核验收信子域名。');
  if(link.probe&&link.expires>now&&link.checked>now-2*minute)deny(429,'测试信正在投递，请等两分钟再试。');
  s.throttle('brevo-probe-'+mode,8,60*minute,now);
  s.run("UPDATE brevo_incoming SET active_at=CASE WHEN route=? THEN active_at ELSE NULL END,route=?,probe=?,checked=?,expires=?,mode=?,result='waiting' WHERE version=?",
   route,route,proof,now,now+15*minute,mode,row.version)
 });
 const message={subject:'【喵喵屋】'+(mode==='direct'?'收信接口':'工单回信转发')+'测试 · 无需回复',
  text:'喵喵屋正在核对工单邮件是否能回到网站。此邮件不含客户资料，无需回复，请勿转发。\n\nrgai-check-'+code};
 try{
  await send({...cfg.relay,to:mode==='direct'?inboundAddress:senderAddress},message,randomBytes(16).toString('hex'))
 }catch(e){
  if(e?.code!=='EAPIUNKNOWN'){
   s.run("UPDATE brevo_incoming SET probe=NULL,result='failed' WHERE version=? AND probe=?",row.version,proof);
   deny(502,'测试信未被接受，请核对 Brevo 发件身份与权限。')
  }
  s.run("UPDATE brevo_incoming SET result='unknown' WHERE version=? AND probe=?",row.version,proof)
 }
}
export function stopInbox(s){
 const row=s.setting();if(!row)return;
 s.run("UPDATE brevo_incoming SET active_at=NULL,mode=NULL,probe=NULL,expires=NULL,result='paused' WHERE version=?",row.version)
}
