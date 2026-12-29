// Authenticate the provider first. Attest an individual reply with the private
// marker issued to that precise recipient. Parsed headers are not a DKIM proof.
import {day,deny,recipients,same,senderRoute} from '../inbox/store.mjs';
export const senderAddress='support@waaogg.cn';
export const inboundDomain='reply.waaogg.cn';
export const inboundAddress='support@'+inboundDomain;
export const callbackPath='/desk/api/brevo/inbound';
export const hookSecret=(store,version,origin)=>store.sign('brevo-hook/v1',origin+'\n'+version);
export const isSender=cfg=>cfg.relay?.kind==='brevo_api'&&cfg.relay.from.toLowerCase()===senderAddress;
export function usingBrevo(store,row,cfg){
 return !!(row?.enabled&&row.verified&&isSender(cfg)&&store.get(
  'SELECT 1 FROM brevo_incoming WHERE version=? AND route=? AND active_at IS NOT NULL',row.version,senderRoute(cfg.relay)));
}
export function needsImap(store,row,cfg,now=Date.now()){
 if(!usingBrevo(store,row,cfg))return cfg.provider==='netease';
 // Drain only outstanding old conversations, at most for their normal reply window.
 return !!store.get("SELECT 1 FROM mail_refs r JOIN jobs j ON r.job_id=j.id JOIN cases c ON c.id=j.case_id WHERE j.version=? AND r.created>=? AND j.status IN ('accepted','unknown','sending') AND c.status<>'closed' AND NOT EXISTS (SELECT 1 FROM brevo_reply_keys b WHERE b.job_id=r.job_id) LIMIT 1",row.version,now-7*day)
}
export function personalize(store,job,mail,to){
 if(!mail.reply||!mail.mid||!mail.mid.startsWith('mwr4-'))throw Error('Missing private reference');
 const old=mail.mid.slice(5);
 const swap=(body,tag)=>{
  const i=body.lastIndexOf('MWR4-'+old);if(i<0)throw Error('Missing reply marker');
  return body.slice(0,i)+'MWBR-'+tag+body.slice(i+45)
 };
 const versions=recipients(to).map(email=>{
  const address=email.toLowerCase();
  const tag=store.sign('brevo-reply/v1',job.version+'\n'+job.uniq+'\n'+address).slice(0,40);
  store.run('INSERT OR IGNORE INTO brevo_reply_keys(tag,job_id,recipient) VALUES(?,?,?)',
   store.sign('brevo-reference',tag),job.id,store.sign('staff-email',address));
  return {to:[{email}],textContent:swap(mail.text,tag),htmlContent:swap(mail.html,tag)}
 });
 return {...mail,versions}
}
const str=(v,max)=>typeof v==='string'&&v.length<=max?v:'';
const addr=v=>str(typeof v==='string'?v:v?.Address,160).trim().toLowerCase();
const has=(arr,value)=>Array.isArray(arr)&&arr.some(m=>addr(m)===value);
const reToken=/\bmwbr-([a-f0-9]{40})\b/ig;
const refPattern=/\bMW-(\d{6,12})\b/ig;
function probe(store,row,cfg,hook,item,plain,html,now){
 const mode=hook.mode;
 if(!isSender(cfg)||hook.route!==senderRoute(cfg.relay)||!hook.probe||hook.expires<=now||addr(item.From)!==senderAddress)return;
 if(!has(item.To,mode==='direct'?inboundAddress:senderAddress))return;
 const code=(plain+'\n'+html).match(/\brgai-check-([0-9a-f]{48})\b/i)?.[1];
 if(!code||!same(hook.probe,store.sign('brevo-probe',mode+'\n'+code)))return;
 const field=mode==='direct'?'direct_at':'active_at';
 store.run('UPDATE brevo_incoming SET '+field+'=?,probe=NULL,expires=NULL,result=?,checked=? WHERE version=? AND probe=?',now,
  mode==='direct'?'direct_ok':'active',now,row.version,hook.probe);
}
function capture(store,row,cfg,hook,item,now){
 if(!item||typeof item!=='object'||!has(item.Recipients,inboundAddress))return;
 const plain=str(item.RawTextBody,350000),html=str(item.RawHtmlBody,400000);
 const author=addr(item.From);
 if(author===senderAddress)return probe(store,row,cfg,hook,item,plain,html,now);
 if(!usingBrevo(store,row,cfg)||!has(item.To,senderAddress))return;
 if(!recipients(cfg.to).some(e=>e.toLowerCase()===author))return;
 const subject=str(item.Subject,360),id=str(item.MessageId,512);
 if(!subject||!id||/[\u0000-\u001f\u007f]/.test(subject+id)||/^(?:fw[d]?|转发|自动回复|退信|邮件退回|自动答复|自动应答|out of office|auto[ -]?(?:reply|response)|undeliverable|delivery status)/i.test(subject.trim()))return;
 const headers=item.Headers;
 if(!headers||Array.isArray(headers)||typeof headers!=='object')return;
 const unique=new Set();
 for(const [name,v] of Object.entries(headers)){
  const k=name.toLowerCase();
  if(['from','subject','message-id','to','auto-submitted'].includes(k)&&(unique.has(k)||typeof v!=='string'))return;
  unique.add(k);
  if(k==='auto-submitted'&&!/^no$/i.test(v))return;
  if(['x-autoreply','x-autorespond','x-auto-response','list-id','x-autoreply-from'].includes(k))return;
  if((k==='precedence'&&/bulk|junk|list|auto_reply/i.test(String(v)))||(k==='content-type'&&/multipart\/report/i.test(String(v))))return;
 }
 const numbers=[...subject.matchAll(refPattern)];
 if(numbers.length!==1)return;
 const replyHeaders=Object.entries(headers).filter(([k])=>/^(in-reply-to|references)$/i.test(k)).map(([,v])=>str(v,4096));
 const source=[plain,html,str(item.InReplyTo,2048),...replyHeaders].join('\n');
 const tokens=new Set([...source.matchAll(reToken)].map(m=>m[1].toLowerCase()));
 if(tokens.size>12)return;
 const recipient=store.sign('staff-email',author);
 if(store.get("SELECT 1 FROM sqlite_master WHERE type='table' AND name='desk_users'")&&
    store.get('SELECT 1 FROM desk_users WHERE email_id=? AND enabled=0',recipient))return;
 // Some clients include several generations of the conversation. Every marker must
 // authenticate this same recipient, ticket, sender configuration and open cycle.
 const keys=[...tokens].map(t=>store.sign('brevo-reference',t));
 const refs=keys.map(k=>store.get("SELECT j.id,b.tag,r.created,r.cycle FROM brevo_reply_keys b JOIN jobs j ON b.job_id=j.id JOIN mail_refs r ON r.job_id=j.id JOIN ticket_info t ON t.case_id=j.case_id WHERE b.tag=? AND b.recipient=? AND t.number=? AND t.policy>=3 AND j.version=? AND r.created>=? AND j.status IN ('accepted','unknown','sending')",k,recipient,Number(numbers[0][1]),row.version,now-7*day));
 if(refs.some(r=>!r||r.cycle!==refs[0].cycle))return;
 const record=refs.sort((a,b)=>b.created-a.created||b.id-a.id)[0];
 if(!record)return;
 const digest=record.tag;
 const hash=store.sign('mail-inbound',author+'\n'+id);
 if(store.get('SELECT 1 FROM mail_receipts WHERE message_hash=? UNION SELECT 1 FROM brevo_queue WHERE message_hash=?',hash,hash))return;
 const score=Number(item.Spam?.Score??item.SpamScore??0);
 if(!Number.isFinite(score)||score>=8){
  store.run("INSERT OR IGNORE INTO mail_receipts(message_hash,job_id,received,result) VALUES(?,?,?,'unverified')",hash,record.id,now);return
 }
 const usage=store.get('SELECT count(*) n,COALESCE(sum(length(payload)),0) bytes FROM brevo_queue');
 if(usage.n>=120||usage.bytes>16*1024*1024)deny(503,'请稍后重试。');
 const data={plain,html,recipient,digest,parts:item.Attachments??[],signature:str(item.ExtractedMarkdownSignature,4096)};
 store.run('INSERT INTO brevo_queue(message_hash,job_id,payload,received,due) VALUES(?,?,?,?,?)',
  hash,record.id,store.encrypt('brevo-event/'+hash,JSON.stringify(data)),now,now);
 store.run('UPDATE brevo_incoming SET last_received=? WHERE version=?',now,row.version)
}
export function authorizeCallback(store,origin,authorization){
 const row=store.setting();
 if(!row||!same(authorization,'Bearer '+hookSecret(store,row.version,origin))||
  !store.get('SELECT 1 FROM brevo_incoming WHERE version=?',row.version))deny(401,'收信凭据无效。');
 return row.version
}
export function acceptCallback(store,version,data,now=Date.now()){
 if(!data||!Array.isArray(data.items)||data.items.length>100)deny(400,'请检查邮件格式。');
 store.tx(()=>{
  const row=store.setting();
  if(row?.version!==version||!row.enabled||!row.verified)return;
  const cfg=store.unpack(row);
  for(const item of data.items){
   const hook=store.get('SELECT * FROM brevo_incoming WHERE version=?',row.version);
   if(!hook)return;
   capture(store,row,cfg,hook,item,now)
  }
 })
}
let reading=0;
export async function readCallback(store,req,origin){
 const version=authorizeCallback(store,origin,req.headers.authorization);
 if(!/^application\/json(?:;|$)/i.test(req.headers['content-type']||''))deny(415,'请使用 JSON。');
 const limit=1024*1024;
 if(+(req.headers['content-length']||0)>limit)deny(413,'邮件超出限制。');
 if(reading>=4)deny(503,'请稍后重试。');
 reading++;
 try{
  const chunks=[];let length=0;
  for await(const chunk of req){length+=chunk.length;if(length>limit)deny(413,'邮件超出限制。');chunks.push(chunk)}
  let body;try{body=JSON.parse(Buffer.concat(chunks).toString('utf8'))}catch{deny(400,'请检查邮件格式。')}
  acceptCallback(store,version,body)
 }finally{reading--}
}
