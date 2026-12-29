import {ImapFlow} from 'imapflow';
import {setTimeout as delay} from 'node:timers/promises';
import {relayAddress} from './outbox.mjs';
import {headerMatch,rawLimit,receive} from './replies.mjs';
const headerNames=['From','To','Subject','Message-ID','In-Reply-To','References','Content-Type','Auto-Submitted','X-Autoreply','X-Autorespond','X-Autoreply-From','X-Auto-Response','List-ID','Precedence'];
const box='INBOX';
const batchLimit=50;
export async function login(config){
 if(config.provider!=='netease')throw Error('No receiving mailbox');
 const hostname='imap.163.com';
 const client=new ImapFlow({host:await relayAddress(hostname),port:993,secure:true,servername:hostname,
  tls:{servername:hostname,minVersion:'TLSv1.2',rejectUnauthorized:true},auth:{user:config.from,pass:config.auth},
  clientInfo:{name:'Miaowu Desk',vendor:'Waaogg',version:'4.0'},logger:false,logRaw:false,disableAutoIdle:true,disableCompression:true,
  disableBinary:true,connectionTimeout:15000,greetingTimeout:11000,socketTimeout:45000,
  maxLiteralSize:rawLimit+65536,maxResponseSize:rawLimit+1024*1024});
 client.on('error',()=>{});
 try{
  await client.connect();
  const m=await client.mailboxOpen(box,{readOnly:true});
  if(!m.readOnly||!m.uidValidity)throw Error('Read-only mailbox required');
  return client;
 }catch(e){client.close();throw e}
}
async function latest(client){
 if(!client.mailbox.exists)return 0;
 // 163 can omit UIDNEXT even after STATUS. Only request the greatest UID.
 const m=await client.fetchOne('*',{uid:true});
 if(!Number.isSafeInteger(m?.uid)||m.uid<=0)throw Error('UID not returned');
 return m.uid;
}
// A well-formed but incomplete SEARCH can still pass ImapFlow's strict parser.
// Re-sample the mailbox next poll before trusting a range that lost its upper bound.
async function newUIDs(client,initial,high,active){
 const range=(initial.high+1)+':'+high;
 let ids;
 try{ids=await client.search({uid:range},{uid:true,strict:true})}
 catch(e){
  // A repeated malformed SEARCH response may be isolated to that command.
  // Never continue a connection after an unclassified transport error.
  if(initial.result!=='network'||e.code!=='InvalidSearchResponse')throw e;
  ids=[];
 }
 if(!active())return null;
 if(!Array.isArray(ids))throw Error('Mailbox search unavailable');
 const inRange=id=>Number.isSafeInteger(id)&&id>initial.high&&id<=high;
 const found=new Set(ids.filter(inRange));
 if(!found.has(high)&&initial.result!=='network')return null;
 if(found.size<high-initial.high){
  // Gaps can be expunges or omitted live messages, even when SEARCH returned
  // the latest UID. Cross-check once by range, without probing every missing
  // number. Finish the UID-only stream before any header or body command.
  let verifiedHigh=false;
  for await(const {uid} of client.fetch(range,{uid:true},{uid:true})){
   if(uid===high)verifiedHigh=true;
   if(inRange(uid))found.add(uid);
  }
  if(!verifiedHigh)return null;
 }
 return [...found].sort((a,b)=>a-b);
}
function mark(store,version,validity,high,status,now=Date.now()){
 store.run('INSERT INTO mail_cursor(version,validity,high,healthy,result) VALUES(?,?,?,?,?) ON CONFLICT(version) DO UPDATE SET validity=excluded.validity,high=excluded.high,healthy=excluded.healthy,result=excluded.result',version,validity,high,now,status);
}
export async function scan(client,store,version,config,attempts=new Map(),opts={}){
 await client.noop();
 if(!client.mailbox?.readOnly||!client.mailbox?.uidValidity)throw Error('Read-only mailbox lost');
 const validity=String(client.mailbox.uidValidity);
 const active=()=>{
  if(!client.mailbox?.readOnly||String(client.mailbox.uidValidity)!==validity)throw Error('Read-only mailbox changed');
  const row=store.setting();
  return row?.enabled&&row.verified&&row.version===version;
 };
 const high=await latest(client);
 if(!active())return false;
 const initial=store.get("SELECT * FROM mail_cursor WHERE version=?",version);
 if(!initial||!initial.validity||initial.validity!==validity){attempts.clear();mark(store,version,validity,high,'ready');return false}
 if(high<=initial.high){attempts.clear();mark(store,version,validity,initial.high,'ready');return false}
 // Only enumerate newly arrived UIDs; 163 search misses replies when filtered by from/subject.
 // Inspect headers in memory first so unrelated messages never read bodies or change flags.
 const candidates=await newUIDs(client,initial,high,active);
 if(!active())return false;
 if(!candidates){mark(store,version,validity,initial.high,'network');return false}
 const limit=Number.isSafeInteger(opts.batchLimit)&&opts.batchLimit>0?Math.min(opts.batchLimit,batchLimit):batchLimit;
 const hasMore=candidates.length>limit;
 const batch=hasMore?candidates.slice(0,limit):candidates;
 // Drop retry state for expunged messages. UID values are not contiguous.
 for(const uid of attempts.keys())if(!candidates.includes(uid))attempts.delete(uid);
 let advanced=initial.high,saved=initial.high;
 const flush=()=>{
  if(advanced>saved){mark(store,version,validity,advanced,'ready');saved=advanced}
 };
 for(const uid of batch){
  if(!active()){flush();return false}
  const msg=await client.fetchOne(String(uid),{headers:headerNames,size:true,uid:true},{uid:true});
  if(!active()){flush();return false}
  if(!msg||msg.uid!==uid||!msg.headers?.length){
   const n=(attempts.get(uid)||0)+1;
   if(n<3){attempts.set(uid,n);flush();return false}
   attempts.delete(uid);advanced=uid;continue;
  }
  let meta;
  try{meta=await headerMatch(msg.headers,config)}catch{attempts.delete(uid);advanced=uid;continue}
  if(!meta){attempts.delete(uid);advanced=uid;continue}
  const dest=store.get("SELECT r.job_id FROM mail_refs r JOIN jobs j ON j.id=r.job_id JOIN ticket_info t ON j.case_id=t.case_id WHERE t.number=? AND j.version=? ORDER BY j.id DESC LIMIT 1",meta.number,version);
  if(!dest){attempts.delete(uid);advanced=uid;continue}
  const receiptHash=meta.messageId?store.sign('mail-inbound',meta.sender+'\n'+meta.messageId):store.sign('mail-import',version+'/'+validity+'/'+uid);
  if(meta.messageId&&store.get('SELECT 1 FROM mail_receipts WHERE message_hash=?',receiptHash)){
   attempts.delete(uid);advanced=uid;continue;
  }
  const bad=reason=>store.run('INSERT OR IGNORE INTO mail_receipts(message_hash,job_id,received,result) VALUES(?,?,?,?)',receiptHash,dest.job_id,Date.now(),reason);
  if(!msg.size||msg.size>rawLimit){bad('files');attempts.delete(uid);advanced=uid;continue}
  if(!active()){flush();return false}
  const loaded=await client.fetchOne(String(uid),{source:true,uid:true},{uid:true});
  if(!active()){flush();return false}
  const n=(attempts.get(uid)||0)+1;
  if(!loaded||loaded.uid!==uid||!loaded.source){
   if(n<3){attempts.set(uid,n);flush();return false}
   attempts.delete(uid);bad('invalid');advanced=uid;continue;
  }
  try{
   const result=await receive(store,loaded.source,{lastAttempt:n>=3,...(opts.verify?{verify:opts.verify}:{})});
   if(result==='later'&&n<3){attempts.set(uid,n);flush();return false}
   if(result==='later')bad('outdated');
  }catch(e){
   if(n<3){attempts.set(uid,n);flush();return false}
   bad('invalid');
  }
  attempts.delete(uid);
  advanced=uid;
  flush();
 }
 flush();
 return hasMore;
}
import {needsImap} from './brevo-inbound.mjs';
export async function watch(store,signal){
 let client=null,version='',config=null,failures=0;
 const attempts=new Map();
 const pause=async ms=>{try{await delay(ms,undefined,{signal})}catch{}};
 const stop=async()=>{if(client){const c=client;client=null;try{await c.logout()}catch{c.close()}}};
 signal.addEventListener('abort',()=>client?.close(),{once:true});
 try{
  while(!signal.aborted){
   try{
    const row=store.setting();
    if(!row?.enabled||!row.verified||row.version!==version){
     await stop();version=row?.version||'';attempts.clear();config=null;failures=0;
    }
    if(!row?.enabled||!row.verified){await pause(6000);continue}
    // A new recipient may complete verification without replacing the IMAP
    // mailbox or resetting its watermark. Refresh the header allowlist too.
    config=store.unpack(row);
    if(!needsImap(store,row,config)){await stop();await pause(15000);continue}
    if(!client?.usable){await stop();client=await login(config)}
    const more=await scan(client,store,version,config,attempts);
    failures=0;
    await pause(more?2000:14000);
   }catch(e){
    if(signal.aborted)return;
    const reason=e.authenticationFailed?'login':'network';
    const before=store.get('SELECT * FROM mail_cursor WHERE version=?',version);
    if(version)mark(store,version,before?.validity||'',before?.high||0,reason);
    await stop();
    await pause(reason==='login'?300000:Math.min(120000,12000*2**Math.min(failures++,4)));
   }
  }
 }finally{await stop()}
}
