// Authenticated webhook events are persisted before acknowledgement and processed by the mail worker.
import {day,minute,textField,recipients} from '../inbox/store.mjs';
import {conversations} from '../inbox/threads.mjs';
import {maxFiles,maxCombined,validateFiles} from '../files/attachments.mjs';
import {reviewReply,saveMethod} from './reply-assist.mjs';
import {cleanReply,bodyText,sourceText} from './replies.mjs';
import {isSender} from './brevo-inbound.mjs';

function failure(kind){throw Object.assign(Error('Inbound attachment unavailable'),{kind})}
async function download(parts,auth,request){
 if(!Array.isArray(parts)||parts.length>maxFiles)failure('files');
 const files=[];let total=0;
 for(const part of parts){
  const name=part?.Name,token=part?.DownloadToken;
  if(!name||typeof name!=='string'||name.length>240||typeof token!=='string'||token.length>2048||!/^[a-z0-9_+=.\/-]+$/i.test(token)||/^\.+$/.test(token)||
   !Number.isSafeInteger(part.ContentLength)||part.ContentLength<0||part.ContentLength>maxCombined-total)failure('files');
  const response=await request('https://api.brevo.com/v3/inbound/attachments/'+encodeURIComponent(token),{
   headers:{'api-key':auth,accept:'application/octet-stream'},redirect:'error',signal:AbortSignal.timeout(9500)
  });
  if(!response.ok){
   await response.body?.cancel().catch(()=>{});
   failure(response.status===429||response.status>=500?'retry':'files')
  }
  if(!response.body||Number(response.headers.get('content-length'))>maxCombined-total){
   await response.body?.cancel().catch(()=>{});failure('files')
  }
  const chunks=[];
  for await(const part of response.body){
   total+=part.byteLength;if(total>maxCombined)failure('files');chunks.push(part)
  }
  files.push(new File(chunks,name))
 }
 return validateFiles(files)
}
export async function processNext(s,{request=fetch,now=Date.now(),ai}={}){
 const entry=s.get('SELECT * FROM brevo_queue WHERE due<=? ORDER BY due,received,rowid LIMIT 1',now);
 if(!entry)return false;
 const hash=entry.message_hash;
 const data=JSON.parse(s.decrypt('brevo-event/'+hash,entry.payload));
 const drop=()=>s.run('DELETE FROM brevo_queue WHERE message_hash=?',hash);
 let decision;
 const record=(result,seq=null)=>{
  if(s.get('SELECT 1 FROM jobs WHERE id=?',entry.job_id)){
   s.run('INSERT OR IGNORE INTO mail_receipts(message_hash,job_id,received,result,posted_seq) VALUES(?,?,?,?,?)',hash,entry.job_id,entry.received,result,seq);
   saveMethod(s,hash,decision)
  }
  drop();return true
 };
 const retry=()=>{
  if(entry.attempts>=3||entry.received<now-day)return s.tx(()=>record('invalid'));
  s.run('UPDATE brevo_queue SET attempts=attempts+1,due=? WHERE message_hash=?',now+[5000,30000,2*minute][entry.attempts],hash);
  return true
 };
 const check=()=>{
  const row=s.setting();
  if(!row?.enabled||!row.verified)return null;
  const cfg=s.unpack(row);
  if(!isSender(cfg)||!recipients(cfg.to).some(a=>s.sign('staff-email',a.toLowerCase())===data.recipient))return null;
  if(s.get("SELECT 1 FROM sqlite_master WHERE type='table' AND name='desk_users'")&&
    s.get('SELECT 1 FROM desk_users WHERE email_id=? AND enabled=0',data.recipient))return null;
  const ref=s.get("SELECT r.job_id,r.guest_seq,r.cycle,r.created,j.case_id,j.status FROM jobs j JOIN mail_refs r ON j.id=r.job_id JOIN brevo_reply_keys b ON b.job_id=r.job_id WHERE j.version=? AND j.id=? AND r.created>=? AND b.tag=? AND b.recipient=?",
   row.version,entry.job_id,now-7*day,data.digest,data.recipient);
  if(!ref||s.get('SELECT 1 FROM mail_receipts WHERE message_hash=?',hash))return null;
  return {ref,cfg}
 };
 const first=check();
 if(!first){drop();return true}
 if(first.ref.status==='sending')return retry();
 if(!['accepted','unknown'].includes(first.ref.status))return s.tx(()=>record('outdated'));
 let text,files;
 try{
  const mail={text:data.plain,html:data.html};
  files=await download(data.parts,first.cfg.relay.auth,request);
  decision=await reviewReply(s,first.ref,{body:sourceText(mail),signature:data.signature,hasFiles:files.length>0,legacy:()=>cleanReply(bodyText(mail))},ai);
  if(decision.method==='unavailable'&&entry.attempts<3&&entry.received>=now-day)return retry();
  text=decision.text?textField(decision.text):'';
  if(!decision.hold&&!text&&!files.length)return s.tx(()=>record('empty'))
 }catch(e){
  if(e?.publicStatus)return s.tx(()=>record(e.message?.includes('联系方式')?'sensitive':'invalid'));
  if(e?.kind==='files')return s.tx(()=>record('files'));
  return retry()
 }
 try{return s.tx(()=>{
  const fresh=check();
  if(!fresh||!s.get('SELECT 1 FROM brevo_queue WHERE message_hash=?',hash)){drop();return true}
  if(!['accepted','unknown'].includes(fresh.ref.status))return record('outdated');
  const saved=conversations(s).emailReply(fresh.ref,text,files,now,data.recipient,decision);
  return record(saved.result,saved.seq)
 })}catch(e){if(e.publicStatus)return s.tx(()=>record('invalid'));return retry()}
}
