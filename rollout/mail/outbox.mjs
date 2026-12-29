import nodemailer from 'nodemailer';
import {sendBrevo} from './brevo.mjs';
import {usingBrevo,personalize,senderAddress} from './brevo-inbound.mjs';
import {composeTicket} from './ticket.mjs';
import {mailAddress,minute,token,recipients,smtpRoute,senderRoute} from '../inbox/store.mjs';
import {Resolver} from 'node:dns/promises';
import {BlockList,isIPv4} from 'node:net';
import {networkInterfaces} from 'node:os';
const reserved=new BlockList();
for(const [network,len] of [['0.0.0.0',8],['10.0.0.0',8],['100.64.0.0',10],['127.0.0.0',8],['169.254.0.0',16],['172.16.0.0',12],['192.0.0.0',24],['192.0.2.0',24],['192.88.99.0',24],['192.168.0.0',16],['198.18.0.0',15],['198.51.100.0',24],['203.0.113.0',24],['224.0.0.0',3]])reserved.addSubnet(network,len);
export async function relayAddress(host,resolve=domain=>new Resolver({timeout:3000,tries:2}).resolve4(domain)){
 const addresses=await resolve(host);
 const own=new Set(Object.values(networkInterfaces()).flat().map(x=>x.address));
 if(!addresses.length||addresses.some(ip=>!isIPv4(ip)||reserved.check(ip)||own.has(ip)))throw Object.assign(Error('Use a public SMTP service'),{code:'EROUTE'});
 return addresses[0];
}
const notices=Object.freeze({
 supplement:['工单有补充','有新的资料，请到站内查看。'],
 bookUpdate:['预约有变化','请到站内核对最新的安装安排。'],
 first:['有一条新咨询','一位访客已主动提交问题，请登录站内查看。'],
 urgent:['客户希望真人接待','有一条新请求需要接手，请回站认领。'],
 followup:['客户有新回复','你接待的咨询有新消息，请回站继续处理。'],
 unclaimed:['真人请求仍未接手','这条咨询还没有人接手，请核实当前队列。'],
 noanswer:['有人仍在等回复','你已接手这条咨询，请回站确认是否已答复。'],
 test:['收件邮箱验证','有人正在为喵喵屋配置咨询提醒。如果不是你本人操作，请忽略这封邮件。']
});
export function buildNotice(kind,at,origin,proof=''){
 if(!Object.hasOwn(notices,kind))throw Error('Unsupported notice');
 const u=new URL(origin);
 if(u.origin!==origin||!['https:','http:'].includes(u.protocol)||u.username||u.password)throw Error('Invalid desk origin');
 const [title,body]=notices[kind];
 const issued=new Date(at+8*3600000).toISOString().slice(0,16).replace('T',' ');
 return {subject:'【喵喵屋】'+title,text:['喵喵屋 · 安装咨询',title,'',body,
  kind==='test'?'收件确认码为 '+proof+'，有效期 15 分钟。请仅在你已登录的接待后台输入，切勿转发。':'邮件仅作提醒，具体内容与当前进度请在站内查看。',
  '','管理面板 '+origin+'/desk/','北京时间 '+issued,'','此邮箱仅用于发送客服提醒，请勿直接回复。'].join('\n')};
}
export async function sendSMTP(config,message,mid,hooks={}){
 const {from,to,auth}=config,targets=recipients(to);
 const {host,port,user}=smtpRoute(config);
 mailAddress(from);
 const ip=await relayAddress(host,hooks.resolve);
 const client=(hooks.createTransport||nodemailer.createTransport)({
  host:ip,port,name:'rgai.waaogg.cn',secure:port===465,requireTLS:port!==465,servername:host,auth:{user,pass:auth},
  tls:{minVersion:'TLSv1.2',rejectUnauthorized:true,servername:host},
  connectionTimeout:9000,greetingTimeout:7000,socketTimeout:16000,dnsTimeout:6000,
  disableFileAccess:true,disableUrlAccess:true,logger:false,debug:false
 });
 try{
  const result=await client.sendMail({from:{name:'喵喵屋接待',address:from},bcc:targets,subject:message.subject,
   text:message.text,html:message.html,attachments:message.attachments,replyTo:message.reply?(config.replyFrom||from):undefined,messageId:'<'+(message.mid||mid)+'@'+from.split('@')[1]+'>',disableFileAccess:true,disableUrlAccess:true,
   headers:{'Auto-Submitted':'auto-generated','X-Auto-Response-Suppress':'All'}});
  if(result.accepted?.length&&result.accepted.length!==targets.length)throw Object.assign(new Error('Partial acceptance'),{code:'EPARTIAL'});
  if(!result.accepted?.length)throw Object.assign(new Error('Recipient was not accepted'),{code:'EENVELOPE'});
 }finally{client.close()}
}
export function sendMail(config,message,mid){
 return config.kind==='brevo_api'?sendBrevo(config,message,mid):sendSMTP(config,message,mid)
}
function assess(e){
 if(e?.code==='EAPIUNKNOWN')return ['uncertain',false];
 if(e?.code==='EAPIAUTH')return ['api_auth',false];
 if(e?.code==='EAPIDENIED')return ['api_denied',false];
 if(e?.code==='EAPILIMIT')return ['api_limit',true];
 if(e?.code==='EAPIINVALID')return ['api_rejected',false];
 const num=Number(e?.responseCode)||0;
 if(e?.code==='EROUTE')return ['route',false];
 if(e?.code==='EPARTIAL')return ['partial',false];
 if(e?.code==='EAUTH'&&num>=400&&num<500)return ['temporary_auth',true];
 if(e?.code==='EAUTH'||[530,534,535].includes(num))return ['auth',false];
 if(num>=400&&num<500)return ['temporary',true];
 if(e?.code==='EENVELOPE'||num>=500)return ['rejected',false];
 if(e?.code==='ETLS'||String(e?.code).includes('CERT'))return ['tls',false];
 if(e?.command==='DATA'&&!num)return ['uncertain',false];
 return [num>=400?'temporary':'network',true];
}
export function dispatch(store,origin,deliver=sendMail){
 const {run,get,setting,unpack,decrypt,tx,sign}=store;
 function valid(job,current,now){
  if(!current||job.version!==current.version)return false;
  if(job.kind==='test')return job.uniq===current.challenge&&current.expires>now&&!!job.code;
  if(!current.enabled||!current.verified||job.at<now-86400000)return false;
  const c=get('SELECT * FROM cases WHERE id=?',job.case_id);
  if(!c||c.status==='closed')return false;
  if(job.kind==='supplement'||job.kind==='bookUpdate')return !c.answeredAt;
  if(job.kind==='first')return c.status==='waiting';
  if(['urgent','unclaimed'].includes(job.kind))return c.status==='urgent'&&!c.claimedAt;
  if(job.kind==='followup')return c.status==='claimed'&&!c.answeredAt;
  if(job.kind==='noanswer')return c.status==='claimed'&&!c.answeredAt;
  return false;
 }
 // A verified 163 mailbox shares one authorization code for IMAP and SMTP.
 // Permit only one delayed retry after a definite pre-DATA authentication
 // refusal. A live reader alone does not prove SMTP credentials are valid.
 function readerReady(version,now){
  return !!get("SELECT 1 FROM mail_cursor WHERE version=? AND result='ready' AND healthy BETWEEN ? AND ?",version,now-90000,now+1000);
 }
 function recent(version,key,accepted,since){
  return get(`SELECT 1 FROM jobs j LEFT JOIN sender_attempts d ON d.job_id=j.id
   WHERE j.version=? AND COALESCE(d.route,'')=? AND j.checked>?
   AND ((?=1 AND j.status='accepted') OR (?=0 AND j.result='auth')) LIMIT 1`,version,key,since,Number(accepted),Number(accepted))
 }
 function reserve(now){
  return tx(()=>{
   run(`UPDATE jobs SET status='unknown',result='uncertain',checked=?,code=NULL WHERE status='sending' AND lease_until<?`,now,now);
   const job=get(`SELECT * FROM jobs WHERE status IN ('pending','retry') AND due<=?
    ORDER BY CASE kind WHEN 'test' THEN 0 WHEN 'urgent' THEN 1 ELSE 2 END,due,id LIMIT 1`,now);
   if(!job)return null;
   const current=setting();
   if(!valid(job,current,now)){
    run("UPDATE jobs SET status='cancelled',result='stale',checked=?,code=NULL WHERE id=?",now,job.id);return {skipped:true}
   }
   const config=unpack(current);
   const trial=job.kind==='test'&&config.trial?.ref===job.uniq?config.trial:null;
   const relay=trial?.relay||config.relay;
   const key=senderRoute(relay);
   if(['auth_hold','auth_cooldown','auth_ready','waiting_relay'].includes(job.result)&&job.case_id){
    // Do not replay a burst of outdated notifications for one conversation.
    // Keep each distinct attachment payload, even when text can be merged.
    const merged=get(`SELECT 1 FROM jobs j JOIN ticket_info t ON t.case_id=j.case_id
     WHERE j.case_id=? AND j.version=? AND t.policy>=3 AND j.id>? AND j.at<=?
      AND (j.status IN ('accepted','sending') OR (j.status IN ('pending','retry') AND j.due<=?))
      AND NOT EXISTS(SELECT 1 FROM mail_targets mt JOIN attachments a ON mt.target_seq=a.seq WHERE mt.job_id=?) LIMIT 1`,
      job.case_id,job.version,job.id,now,now+4*minute,job.id);
    if(merged){run("UPDATE jobs SET status='cancelled',result='merged',checked=? WHERE id=?",now,job.id);return {skipped:true}}
   }
   if(job.result==='auth_hold'||job.result==='auth_cooldown'){
    const legacy=job.result==='auth_hold'&&job.due-job.checked>=15*minute&&!relay&&config.provider==='netease'
     &&recent(job.version,key,true,now-86400000);
    const allowed=(job.result==='auth_cooldown'||legacy)&&job.tries===1&&readerReady(job.version,now)
     &&!recent(job.version,key,false,now-15*minute);
    if(!allowed){
     run("UPDATE jobs SET status='failed',result='auth',checked=? WHERE id=?",now,job.id);
     return {skipped:true};
    }
   }
   if(!job.tries&&job.kind!=='test'){
    const paused=get("SELECT max(due) due FROM jobs WHERE version=? AND status='retry' AND result='auth_cooldown' AND due>?",job.version,now);
    if(paused?.due){run("UPDATE jobs SET due=?,result='waiting_relay' WHERE id=?",paused.due+5000,job.id);return {skipped:true}}
   }
   const count=get(`SELECT count(*) n FROM jobs WHERE id<>? AND kind<>'test' AND status IN ('accepted','unknown','sending','failed','retry') AND checked>?`,job.id,now-3600000).n;
   if(job.kind!=='test'&&count>=120){
    run("UPDATE jobs SET status='failed',result='hourly_limit',checked=? WHERE id=?",now,job.id);return {skipped:true}
   }
   const lease=token();
   run("UPDATE jobs SET status='sending',tries=tries+1,lease=?,lease_until=?,checked=? WHERE id=?",lease,now+2*minute,now,job.id);
   run('INSERT OR REPLACE INTO sender_attempts(job_id,route,trial_kind) VALUES(?,?,?)',job.id,key,trial?.relay.kind||null);
   return {job,config,lease,trial,relay,key}
  });
 }
 return async function poll(now=Date.now()){
  const slot=reserve(now);
  if(!slot)return false;if(slot.skipped)return true;
  const {job,config,lease,trial,relay,key:routeKey}=slot;
  let status='accepted',reason=relay?.kind==='brevo_api'?'api_ok':'smtp_ok',due=job.due;
  try{
   // Only one verified sender or one explicit test may handle a delivery.
   const to=trial?.verifyTo||(job.kind==='test'&&config.pendingTo?config.pendingTo:config.to);
   const currentRow=setting();
   const webReply=!!job.case_id&&!trial&&currentRow?.version===job.version&&usingBrevo(store,currentRow,config);
   const route=relay?{...relay,to,replyFrom:webReply?senderAddress:config.from}:{...config,to};
   delete route.trial;delete route.pendingTo;
   const proof=job.kind==='test'?decrypt('test/'+job.uniq,job.code):'';
   let mail=(job.case_id&&composeTicket(store,job,origin,config.provider,now,relay?.kind,webReply))||buildNotice(job.kind,job.at,origin,proof);
   if(webReply&&mail.reply)mail=personalize(store,job,mail,to);
   await deliver(route,mail,sign('message-id',job.uniq).slice(0,32));
  }catch(e){
   const [key,retry]=assess(e);reason=key;
   const delays=key==='api_limit'?[60000,180000]:[15000,60000,180000];
   if(key==='uncertain')status='unknown';
   else if(job.kind!=='test'&&job.tries===0&&key==='auth'&&recent(job.version,routeKey,true,now-86400000)){
    const cool=e.code==='EAUTH'&&Number(e.responseCode)===535&&!relay&&config.provider==='netease'&&readerReady(job.version,now)
     &&!recent(job.version,routeKey,false,now-15*minute);
    status='retry';reason=cool?'auth_cooldown':'auth_hold';due=now+(cool?2:15)*minute;
   }else if(key==='temporary_auth'&&job.kind!=='test'&&job.tries===0){
    status='retry';due=now+minute;
   }else if(key!=='temporary_auth'&&retry&&job.tries<delays.length&&job.kind!=='test'){
    status='retry';due=now+delays[job.tries];
   }else status='failed';
  }
  tx(()=>{
   run("UPDATE jobs SET status=?,result=?,checked=?,due=?,lease=NULL,lease_until=NULL,code=NULL WHERE lease=? AND status='sending'",status,reason,now,due,lease);
   if(status==='accepted'&&!trial){
    run("UPDATE jobs SET result='auth_ready',due=? WHERE status='retry' AND result IN ('auth_hold','auth_cooldown') AND version=? AND checked<? AND due>? AND kind<>'test' AND tries=1 AND COALESCE((SELECT route FROM sender_attempts WHERE job_id=jobs.id),'')=?",now+5000,job.version,now,now,routeKey);
   }
   if(job.kind==='test'&&status==='failed'){
    const row=setting();
    if(row?.challenge===job.uniq)store.discardTrial(row);
    run("UPDATE settings SET proof=NULL,challenge=NULL,expires=NULL WHERE challenge=?",job.uniq)
   }
  });
  return true;
 }
}

