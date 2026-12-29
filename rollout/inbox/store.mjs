/* Private ticket inbox. Only confirmed submissions reach this database. Node 24+. */
import {DatabaseSync} from 'node:sqlite';
import {setupWork} from './work-schema.mjs';
import {randomBytes,createCipheriv,createDecipheriv,createHmac,timingSafeEqual,createHash,randomInt} from 'node:crypto';
import {mkdirSync} from 'node:fs';
import {join} from 'node:path';
export const minute=60_000, day=86400000;
export const providers=Object.freeze({qq:'smtp.qq.com',exmail:'smtp.exmail.qq.com',netease:'smtp.163.com',mail126:'smtp.126.com',sina:'smtp.sina.com',gmail:'smtp.gmail.com'});
export const token=()=>randomBytes(18).toString('hex');
export function deny(status,message){throw Object.assign(new Error(message),{publicStatus:status})}
export function same(a,b){return typeof a==='string'&&typeof b==='string'&&Buffer.byteLength(a)===Buffer.byteLength(b)&&timingSafeEqual(Buffer.from(a),Buffer.from(b))}
export function textField(x,max=3600){
 const s=typeof x==='string'?x.normalize('NFC').trim():'';
 if(!s||s.length>1200||Buffer.byteLength(s)>max||/[\x00-\x08\x0B-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(s.replaceAll('\r\n','\n')))deny(400,'请填写简短的问题，最多 1200 字。');
 if(/MWK(?:[\s-]?[0-9a-f]){24}\b/i.test(s.normalize('NFKC')))deny(422,'找回码请自己保存，不要发送给他人。');
 if(/uuyc\s*\.\s*163\s*\.\s*com|(?:设备\s*(?:id|编号|码|验证码)|连接码|远程(?:协助)?码)\s*[:：是为]?\s*[a-z0-9-]{4,}|网易\s*UU\s*远程.*(?:复制本消息|开始协助)/i.test(s.normalize('NFKC').replace(/[\u200b-\u200f\ufeff]/g,'')))deny(422,'请用工单里的「UU 远程」专用入口发送连接信息。');
 if(/(?:sk-[A-Za-z0-9_-]{12,}|-----BEGIN [\w ]*PRIVATE KEY|(?:密[码钥]|验证码|授权码|口令|token|bearer|password|api[_ -]?key)\s*(?:是|[=:：])?\s*[a-z0-9\/_\-.!@#$%+]{4,}|(?:^|[^\d])1[3-9]\d{9}(?:$|[^\d])|\S+@\w[\w.-]*[.][a-z]{2,})/i.test(s))deny(422,'请移除联系方式、密码、验证码或密钥，仅保留问题描述。');
 return s;
}
export function mailAddress(s){
 if(typeof s!=='string'||s.length>150||!/^[a-z0-9][a-z0-9._+-]{0,63}@[a-z0-9][a-z0-9.-]*[.][a-z]{2,24}$/i.test(s)||/[.]{2}|[.]@/.test(s))deny(400,'请检查发件和收件邮箱，每项只填写一个地址。');
 return s;
}
export function recipients(raw){
 if(typeof raw!=='string'||/[\r\n]/.test(raw)||raw.length>456)deny(400,'请填写一至三个收件地址。');
 const addresses=raw.split(/[,，]/).map(x=>mailAddress(x.trim()));
 if(addresses.length>3||new Set(addresses.map(x=>x.toLowerCase())).size!==addresses.length)deny(400,'最多填写三个不同的收件地址。');
 return addresses;
}
// The receiving account keeps its version when only the sender is replaced.
export const senderRoute=relay=>relay?(relay.id||'legacy'):'';
export function smtpRoute(input){
 if(input.provider==='brevo'){
  const username=typeof input.user==='string'?input.user.trim():'';
  if(!username||!username.includes('@'))deny(400,'请在 Brevo 的 SMTP 页面复制 SMTP 登录名。');
  return {host:'smtp-relay.brevo.com',port:465,user:mailAddress(username)};
 }
 if(input.provider==='custom'){
  const host=typeof input.host==='string'?input.host.trim().toLowerCase():'';
  const port=Number(input.port);
  const username=typeof input.user==='string'&&input.user.trim()?input.user.trim():input.from;
  if(host.length>200||!/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,30}$/.test(host)||/(?:^|\.)(localhost|lan|local|home|internal|test)$/.test(host))deny(400,'请填写服务商的公网 SMTP 域名，不含协议、端口和路径。');
  if(![465,587,2525].includes(port))deny(400,'请选择加密发信端口。');
  if(typeof username!=='string'||!/^[\x21-\x7e]{1,150}$/.test(username))deny(400,'请检查 SMTP 用户名。');
  return {host,port,user:username};
 }
 if(typeof input.provider!=='string'||!Object.hasOwn(providers,input.provider))deny(400,'暂不支持此发件服务。');
 return {host:providers[input.provider],port:465,user:mailAddress(input.from)};
}
export function openDesk(env=process.env){
 const dir=env.INBOX_DIR||env.STATE_DIRECTORY;
 if(!dir||!/^[a-f0-9]{64}$/.test(env.INBOX_KEY||''))throw Error('Missing inbox runtime settings');
 mkdirSync(dir,{recursive:true,mode:0o700});
 const key=Buffer.from(env.INBOX_KEY,'hex');
 const sign=(label,value)=>createHmac('sha256',key).update(label+'\n'+value).digest('hex');
 const encrypt=(label,value)=>{
  const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv);
  cipher.setAAD(Buffer.from(label));
  return Buffer.concat([iv,cipher.update(value,'utf8'),cipher.final(),cipher.getAuthTag()]).toString('base64url');
 };
 const decrypt=(label,str,binary=false)=>{
  const buf=Buffer.from(str,'base64url'),c=createDecipheriv('aes-256-gcm',key,buf.subarray(0,12));
  c.setAAD(Buffer.from(label));c.setAuthTag(buf.subarray(-16));
  const data=Buffer.concat([c.update(buf.subarray(12,-16)),c.final()]);return binary?data:data.toString('utf8');
 };
 const db=new DatabaseSync(join(dir,'consult.sqlite'),{timeout:4000});
 db.exec(`PRAGMA busy_timeout=4000; PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA secure_delete=ON;
 CREATE TABLE IF NOT EXISTS meta(k TEXT PRIMARY KEY,v TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS sessions(sid TEXT PRIMARY KEY,expires INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS cases(
 id TEXT PRIMARY KEY,owner TEXT NOT NULL,source TEXT NOT NULL,topic TEXT NOT NULL,status TEXT NOT NULL,
 born INTEGER NOT NULL,modified INTEGER NOT NULL,urgentAt INTEGER,claimedAt INTEGER,answeredAt INTEGER,
 last_guest INTEGER NOT NULL DEFAULT 0,last_read INTEGER NOT NULL DEFAULT 0,revision INTEGER NOT NULL DEFAULT 1);
 CREATE INDEX IF NOT EXISTS owner_state ON cases(owner,status);
 CREATE INDEX IF NOT EXISTS all_by_owner ON cases(owner,modified);
 CREATE TABLE IF NOT EXISTS messages(
 seq INTEGER PRIMARY KEY,case_id TEXT NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
 private_text TEXT NOT NULL,speaker TEXT NOT NULL,at INTEGER NOT NULL);
 CREATE INDEX IF NOT EXISTS msg_by_case ON messages(case_id,seq);
 CREATE TABLE IF NOT EXISTS ticket_info(
 number INTEGER PRIMARY KEY AUTOINCREMENT,case_id TEXT UNIQUE NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
 consent_at INTEGER NOT NULL, policy INTEGER NOT NULL DEFAULT 2, seen INTEGER NOT NULL DEFAULT 0,cycle INTEGER NOT NULL DEFAULT 1);
 CREATE TABLE IF NOT EXISTS attachments(
 id TEXT PRIMARY KEY,seq INTEGER NOT NULL REFERENCES messages(seq) ON DELETE CASCADE,private_name TEXT NOT NULL,
 mime TEXT NOT NULL,bytes INTEGER NOT NULL,payload BLOB NOT NULL,thumbnail BLOB);
 CREATE INDEX IF NOT EXISTS attachment_message ON attachments(seq);
 CREATE TABLE IF NOT EXISTS milestones(
 id INTEGER PRIMARY KEY AUTOINCREMENT,case_id TEXT NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
 event TEXT NOT NULL,speaker TEXT NOT NULL,at INTEGER NOT NULL);
 CREATE INDEX IF NOT EXISTS milestone_case ON milestones(case_id,id);
 CREATE TABLE IF NOT EXISTS requests(scope TEXT NOT NULL,req TEXT NOT NULL,fingerprint TEXT NOT NULL,case_id TEXT NOT NULL REFERENCES cases(id) ON DELETE CASCADE,at INTEGER NOT NULL,PRIMARY KEY(scope,req));
 CREATE TABLE IF NOT EXISTS settings(id INTEGER PRIMARY KEY CHECK(id=1),version TEXT NOT NULL,config TEXT NOT NULL,enabled INTEGER NOT NULL DEFAULT 0,verified INTEGER NOT NULL DEFAULT 0,proof TEXT,expires INTEGER,tries INTEGER DEFAULT 0,challenge TEXT);
 CREATE TABLE IF NOT EXISTS jobs(
 id INTEGER PRIMARY KEY AUTOINCREMENT,uniq TEXT NOT NULL UNIQUE,case_id TEXT REFERENCES cases(id) ON DELETE CASCADE,
 kind TEXT NOT NULL,version TEXT NOT NULL,status TEXT NOT NULL,due INTEGER NOT NULL,at INTEGER NOT NULL,tries INTEGER NOT NULL DEFAULT 0,
 lease TEXT,lease_until INTEGER,result TEXT,checked INTEGER,code TEXT);
 CREATE INDEX IF NOT EXISTS job_by_due ON jobs(status,due);
 CREATE TABLE IF NOT EXISTS sender_attempts(
  job_id INTEGER PRIMARY KEY REFERENCES jobs(id) ON DELETE CASCADE,
  route TEXT NOT NULL, trial_kind TEXT);
 CREATE TABLE IF NOT EXISTS brevo_incoming(
  version TEXT PRIMARY KEY,hook_id INTEGER NOT NULL,route TEXT NOT NULL,created INTEGER NOT NULL,
  direct_at INTEGER,active_at INTEGER,last_received INTEGER,checked INTEGER,probe TEXT,expires INTEGER,mode TEXT,result TEXT);
 CREATE TABLE IF NOT EXISTS brevo_reply_keys(
  tag TEXT PRIMARY KEY,job_id INTEGER NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  recipient TEXT NOT NULL,UNIQUE(job_id,recipient));
 CREATE TABLE IF NOT EXISTS brevo_queue(
  message_hash TEXT PRIMARY KEY,job_id INTEGER NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  payload TEXT NOT NULL,received INTEGER NOT NULL,due INTEGER NOT NULL,attempts INTEGER NOT NULL DEFAULT 0);
 CREATE INDEX IF NOT EXISTS brevo_queue_due ON brevo_queue(due);
 CREATE TABLE IF NOT EXISTS intake(
  case_id TEXT PRIMARY KEY REFERENCES cases(id) ON DELETE CASCADE,
  payload TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS bookings(
  case_id TEXT PRIMARY KEY REFERENCES cases(id) ON DELETE CASCADE,
  state TEXT NOT NULL, starts INTEGER, ends INTEGER, changed INTEGER NOT NULL);
 CREATE INDEX IF NOT EXISTS booking_time ON bookings(state,starts,ends);
 CREATE TABLE IF NOT EXISTS mail_refs(
  job_id INTEGER PRIMARY KEY REFERENCES jobs(id) ON DELETE CASCADE,
  tag TEXT UNIQUE NOT NULL, cycle INTEGER NOT NULL,guest_seq INTEGER NOT NULL,created INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS mail_receipts(
  message_hash TEXT PRIMARY KEY, job_id INTEGER NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  received INTEGER NOT NULL,result TEXT NOT NULL,posted_seq INTEGER REFERENCES messages(seq) ON DELETE CASCADE);
 CREATE INDEX IF NOT EXISTS receipt_by_msg ON mail_receipts(posted_seq);
 CREATE INDEX IF NOT EXISTS receipt_time ON mail_receipts(received);
 CREATE TABLE IF NOT EXISTS mail_targets(
  job_id INTEGER PRIMARY KEY REFERENCES jobs(id) ON DELETE CASCADE, target_seq INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS intake_flags(case_id TEXT PRIMARY KEY REFERENCES cases(id) ON DELETE CASCADE,synthetic INTEGER NOT NULL DEFAULT 0);
 CREATE TABLE IF NOT EXISTS mail_cursor(
  version TEXT PRIMARY KEY,validity TEXT NOT NULL,high INTEGER NOT NULL,healthy INTEGER NOT NULL,result TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS bucket(k TEXT PRIMARY KEY,n INTEGER NOT NULL,until INTEGER NOT NULL);
 `);
 const get=(sql,...args)=>db.prepare(sql).get(...args);
 const all=(sql,...args)=>db.prepare(sql).all(...args);
 const run=(sql,...args)=>db.prepare(sql).run(...args);
 const tx=f=>{db.exec('BEGIN IMMEDIATE');try{const v=f();db.exec('COMMIT');return v}catch(e){db.exec('ROLLBACK');throw e}};
 const sig=sign('metadata','key-check-v1');
 run("INSERT OR IGNORE INTO meta VALUES('check',?)",sig);
 if(!same(get("SELECT v FROM meta WHERE k='check'").v,sig))throw Error('Inbox key mismatch');
 // R2 already required explicit consent for the opening message. Keep it with that ticket.
 tx(()=>{
  if(get("SELECT 1 FROM sqlite_master WHERE type='index' AND name='one_active' AND sql LIKE 'CREATE UNIQUE%'")){
   db.exec("DROP INDEX one_active; CREATE INDEX one_active ON cases(owner) WHERE status<>'closed'");
  }
  db.exec(`INSERT INTO ticket_info(case_id,consent_at,policy)
   SELECT id,born,1 FROM cases c WHERE NOT EXISTS(SELECT 1 FROM ticket_info t WHERE t.case_id=c.id)
   ORDER BY born,rowid;`);
  setupWork(db);
 });
 function throttle(k,max,span,now=Date.now()){
  const item=get('SELECT * FROM bucket WHERE k=?',k);
  if(!item||item.until<=now)run('INSERT OR REPLACE INTO bucket VALUES(?,1,?)',k,now+span);
  else if(item.n>=max)deny(429,'操作稍频繁，请稍后再试。');
  else run('UPDATE bucket SET n=n+1 WHERE k=?',k);
 }
 const setting=()=>get('SELECT * FROM settings WHERE id=1');
 const unpack=row=>JSON.parse(decrypt('settings/'+row.version,row.config));
 // Add a recipient without pausing existing deliveries or exposing earlier tickets.
 // The additional address is verified separately and is never an allowed reply
 // sender until it has supplied its own mailbox proof.
 function stageRecipient(address){
  const row=setting();
  if(!row?.verified)deny(409,'需要已验证的原收件设置。');
  const config=unpack(row),target=mailAddress(address).toLowerCase();
  if(recipients(config.to).some(x=>x.toLowerCase()===target)||config.pendingTo===target)return false;
  if(config.pendingTo||get("SELECT 1 FROM jobs WHERE kind='test' AND status IN ('pending','retry','sending')"))deny(409,'请先处理上一次验证。');
  recipients(config.to+','+target);
  config.pendingTo=target;
  run('UPDATE settings SET config=?,proof=NULL,challenge=NULL,expires=NULL,tries=0 WHERE id=1',
   encrypt('settings/'+row.version,JSON.stringify(config)));
  return true
 }
 function saveMail(row,cfg){
  run('UPDATE settings SET config=? WHERE id=1 AND version=?',encrypt('settings/'+row.version,JSON.stringify(cfg)),row.version)
 }
 function trialSender(input,operator,now=Date.now()){
  const row=setting();
  if(!row?.enabled||!row.verified)deny(409,'请先启用已有的收信邮箱。');
  const cfg=unpack(row);
  if(cfg.provider!=='netease')deny(409,'仅适用于保留 163 收信的配置。');
  const kind=input.kind;
  if(!['brevo','brevo_api','resend','qq','netease'].includes(kind))deny(400,'请重新选择发信服务。');
  const from=kind==='netease'?cfg.from:mailAddress(input.from);
  const auth=typeof input.auth==='string'?input.auth.trim():'';
  if(!/^[!-~]{6,180}$/.test(auth))deny(400,'请填写服务商提供的专用凭据。');
  if(kind==='brevo'&&/^xkeysib-/i.test(auth))deny(400,'请使用 Brevo SMTP 密钥。');
  if(kind==='brevo_api'&&/^(?:xsmtpsib-|smtp-)/i.test(auth))deny(400,'请使用 Brevo API 密钥，或改选 Brevo SMTP。');
  if(kind==='qq'&&!/@(?:qq\.com|foxmail\.com|vip\.qq\.com)$/i.test(from))deny(400,'请填写 QQ 发件邮箱地址。');
  const candidate=kind==='resend'?{provider:'custom',host:'smtp.resend.com',port:465,user:'resend'}:
   kind==='brevo'?{provider:kind,user:input.user}:{provider:kind};
  const route=kind==='brevo_api'?{}:smtpRoute({...candidate,from});
  const targets=recipients(cfg.to);
  const verifyTo=operator||targets[0];
  if(!targets.some(a=>a.toLowerCase()===verifyTo.toLowerCase()))deny(403,'请使用已验证的接待邮箱。');
  if(row.challenge&&row.expires>now&&row.tries<5)deny(409,'请先完成上一次验证，或等确认码到期。');
  const ref=challenge(now);
  cfg.trial={ref,verifyTo,relay:{id:ref,kind,provider:candidate.provider,from,auth,...route}};
  saveMail(row,cfg)
 }
 function discardTrial(row){
  if(!row)return;
  const cfg=unpack(row);
  if(cfg.trial){delete cfg.trial;saveMail(row,cfg)}
 }
 function restoreSender(){
  const row=setting();if(!row)deny(409,'还没有保存邮箱配置。');
  if(get("SELECT 1 FROM jobs WHERE status='sending' LIMIT 1"))deny(409,'邮件正在发送，请稍后重试。');
  const cfg=unpack(row);
  delete cfg.relay;delete cfg.trial;
  saveMail(row,cfg);
  run("UPDATE jobs SET status='cancelled',code=NULL WHERE kind='test' AND status IN ('pending','retry')");
  run('UPDATE settings SET challenge=NULL,proof=NULL,expires=NULL WHERE id=1')
 }
 function config(input){
  const {provider,from,to,auth}=input;
  const route=smtpRoute(input);
  mailAddress(from);const targets=recipients(to).join(',');
  const domains={qq:['qq.com','foxmail.com','vip.qq.com'],netease:['163.com'],mail126:['126.com'],gmail:['gmail.com','googlemail.com'],sina:['sina.com','sina.cn']};
  if(domains[provider]&&!domains[provider].includes(from.split('@')[1].toLowerCase()))deny(400,'发件邮箱与所选服务不匹配。');
  if(typeof auth!=='string'||auth.trim().length<6||auth.length>180||/[\x00-\x1f\x7f]/.test(auth))deny(400,'请使用发件邮箱提供的专用授权码，不能用网页登录密码。');
  if(provider==='brevo'&&/^xkeysib-/i.test(auth.trim()))deny(400,'请使用 Brevo 的 SMTP 密钥，不能使用 API 密钥。');
  const version=token();
  run('INSERT OR REPLACE INTO settings(id,version,config) VALUES(1,?,?)',version,encrypt('settings/'+version,JSON.stringify({from,to:targets,provider,auth:auth.trim(),...['custom','brevo'].includes(provider)?route:{}})));
  run("DELETE FROM meta WHERE k='targets'");
  cancelJobs();
 }
 function cancelJobs(){
  run("UPDATE jobs SET status='cancelled',result='settings_changed',code=NULL WHERE status IN ('pending','retry')");
 }
 function queue(kind,uniq,id,at,due=at,code=null,seq=0){
  const setup=setting();
  const deliver=!!setup&&(kind==='test'||(setup.enabled===1&&setup.verified===1));
  const info=run(`INSERT OR IGNORE INTO jobs(uniq,case_id,kind,version,status,due,at,code)
   VALUES(?,?,?,?,?,?,?,?)`,uniq,id,kind,setup?.version||'inactive',deliver?'pending':'preview',due,at,code);
  if(info.changes&&seq>0)run('INSERT INTO mail_targets(job_id,target_seq) VALUES(?,?)',info.lastInsertRowid,seq);
 }
 function challenge(now=Date.now()){
  const setup=setting();if(!setup)deny(409,'请先保存发件配置。');
  const prev=unpack(setup).trial;
  if(prev?.ref===setup.challenge&&setup.expires>now&&setup.tries<5)deny(409,'请先完成发信通道验证。');
  if(prev)discardTrial(setup);
  if(get("SELECT 1 FROM jobs WHERE kind='test' AND at>? LIMIT 1",now-minute))deny(429,'每分钟最多发一封验证邮件，请稍后再试。');
  if(get("SELECT count(*) AS n FROM jobs WHERE kind='test' AND at>?",now-day).n>=10)deny(429,'今天的验证邮件已达上限。');
  if(get("SELECT 1 FROM jobs WHERE kind='test' AND status IN ('retry','pending','sending')"))deny(409,'上一封验证邮件仍在处理。');
  const digits=String(randomInt(100000,1000000)),ref=token();
  run('UPDATE settings SET challenge=?,proof=?,expires=?,tries=0 WHERE id=1',ref,sign('challenge/'+ref,digits),now+15*minute);
  queue('test',ref,null,now,now,encrypt('test/'+ref,digits));return ref;
 }
 function verify(code,now=Date.now(),sender=false){
  const row=setting();if(!row||!row.challenge||row.expires<now||row.tries>=5||typeof code!=='string'||!/^\d{6}$/.test(code))return false;
  if(!get("SELECT 1 FROM jobs WHERE uniq=? AND status IN ('accepted','unknown')",row.challenge))return false;
  if(!same(sign('challenge/'+row.challenge,code),row.proof)){run('UPDATE settings SET tries=tries+1 WHERE id=1');return false}
  const cfg=unpack(row);
  const relay=!!cfg.trial&&cfg.trial.ref===row.challenge;
  if(relay!==sender)deny(409,'验证内容已变化，请刷新确认。');
  if(relay){
   cfg.relay=cfg.trial.relay;delete cfg.trial;saveMail(row,cfg)
  }else if(cfg.pendingTo){
   cfg.to=recipients(cfg.to+','+cfg.pendingTo).join(',');
   delete cfg.pendingTo;
   run('UPDATE settings SET config=? WHERE id=1',encrypt('settings/'+row.version,JSON.stringify(cfg)))
  }
  run('UPDATE settings SET verified=1,challenge=NULL,proof=NULL,expires=NULL WHERE id=1');
  run("UPDATE jobs SET status='cancelled',code=NULL WHERE kind='test' AND status IN ('pending','retry')");
  return true;
 }
 function changeState(action){
  const row=setting();if(!row)deny(409,'请先配置邮箱。');
  if(action==='enable'){
   if(!row.verified)deny(409,'收件地址验证通过后才能启用。');
   run('UPDATE settings SET enabled=1 WHERE id=1');
  }else if(action==='pause'){
   run('UPDATE settings SET enabled=0,challenge=NULL,proof=NULL,expires=NULL WHERE id=1');cancelJobs();
  }else if(action==='clear'){
   run('DELETE FROM settings');cancelJobs();
  }else deny(404,'操作不存在。');
 }
 function seedTargets(value){
  if(setting()||get("SELECT 1 FROM meta WHERE k='targets'"))return false;
  run("INSERT INTO meta VALUES('targets',?)",encrypt('targets',recipients(value).join(',')));return true;
 }
 function redactedSettings(){
  const row=setting(),v=row?unpack(row):{};
  const trial=v.trial&&row.challenge===v.trial.ref&&row.expires>Date.now()&&row.tries<5?v.trial:null;
  const preset=!row&&get("SELECT v FROM meta WHERE k='targets'")?.v;
  const incoming=row&&get('SELECT healthy,result FROM mail_cursor WHERE version=?',row.version);
  const parser=row&&get(`SELECT direct_at,active_at,last_received,checked,expires,mode,result,route=? AS currentRoute
   FROM brevo_incoming WHERE version=?`,senderRoute(v.relay),row.version);
  const receipts=all(`SELECT r.received,r.result,t.number,a.method FROM mail_receipts r LEFT JOIN mail_analysis a USING(message_hash) JOIN jobs j ON j.id=r.job_id JOIN ticket_info t ON t.case_id=j.case_id ORDER BY r.received DESC LIMIT 20`);
  return {relay:v.relay?{kind:v.relay.kind,from:v.relay.from}:null,
   trial:trial?{kind:trial.relay.kind,from:trial.relay.from,verifyTo:trial.verifyTo,
    status:get('SELECT status FROM jobs WHERE uniq=?',trial.ref)?.status}:null,
   incoming:incoming||null,brevoInbox:parser||null,receipts,from:v.from||'',pendingTo:v.pendingTo||'',activeTo:row?.verified?v.to:'',
   to:v.pendingTo?v.to+','+v.pendingTo:v.to||(preset?decrypt('targets',preset):''),provider:v.provider||'custom',host:v.host||'',port:v.port||465,user:v.user||'',configured:!!row,enabled:!!row?.enabled,verified:!!row?.verified,awaiting:!!row?.challenge&&row.expires>Date.now()&&row.tries<5,
   health:Number(get("SELECT v FROM meta WHERE k='alive'")?.v||0),jobs:all(`SELECT j.id,j.case_id,j.kind,j.status,j.at,j.due,j.tries,j.result,j.checked,t.number,d.trial_kind AS testedSender,
    (j.version=s.version AND COALESCE(d.route,'')=?) AS sameConfig,
    (j.version=s.version AND j.status='failed' AND j.result='auth' AND j.tries<3 AND t.policy>=3 AND COALESCE(f.synthetic,0)=0
     AND c.status IN ('waiting','urgent','claimed') AND c.answeredAt IS NULL
     AND NOT EXISTS(SELECT 1 FROM jobs j2 WHERE j2.case_id=j.case_id AND j2.id>j.id AND j2.status IN ('sending','accepted','unknown'))) AS retryable
     FROM jobs j LEFT JOIN settings s ON s.id=1 LEFT JOIN cases c ON j.case_id=c.id LEFT JOIN ticket_info t ON j.case_id=t.case_id
     LEFT JOIN intake_flags f ON f.case_id=j.case_id LEFT JOIN sender_attempts d ON d.job_id=j.id
     ORDER BY j.id DESC LIMIT 30`,senderRoute(v.relay))};
 }
 // Only a confirmed owner action can requeue a definite pre-DATA refusal.
 // Never requeue accepted, uncertain, partial or verification messages.
 function retryAuth(id,now=Date.now()){
  const setup=setting();
  if(!Number.isSafeInteger(id)||!setup?.enabled||!setup.verified)deny(409,'请先核对正在使用的邮箱配置。');
  const job=get(`SELECT j.id FROM jobs j JOIN cases c ON c.id=j.case_id
   JOIN ticket_info t ON t.case_id=j.case_id
   LEFT JOIN intake_flags f ON f.case_id=j.case_id
   WHERE j.id=? AND j.version=? AND j.status='failed' AND j.result='auth'
   AND j.kind<>'test' AND j.at>? AND j.checked<=? AND j.tries<3
   AND t.policy>=3 AND COALESCE(f.synthetic,0)=0
   AND c.status IN ('waiting','urgent','claimed') AND c.answeredAt IS NULL
   AND NOT EXISTS(SELECT 1 FROM jobs j2 WHERE j2.case_id=j.case_id AND j2.id>j.id
     AND j2.status IN ('sending','accepted','unknown'))`,id,setup.version,now-day,now-2*minute);
  if(!job)deny(409,'工单状态已变化或暂不适合重试。请刷新后在站内处理。');
  throttle('manual-mail/'+setup.version,1,2*minute,now);
  run("UPDATE jobs SET status='pending',result='auth_ready',due=? WHERE id=?",now,id);
 }
 function cleanup(now=Date.now()){
  tx(()=>{
   const row=setting();
   if(row&&(!row.challenge||row.expires<=now||row.tries>=5))discardTrial(row);
   run('DELETE FROM brevo_incoming WHERE version NOT IN (SELECT version FROM settings)');
   run('DELETE FROM brevo_queue WHERE received<? OR job_id NOT IN (SELECT id FROM jobs WHERE version IN (SELECT version FROM settings))',now-day);
   run("UPDATE brevo_incoming SET probe=NULL,result='expired' WHERE probe IS NOT NULL AND expires<=?",now);
   run('DELETE FROM uu_shares WHERE expires<=?',now);
   run('DELETE FROM bucket WHERE until<?',now);run('DELETE FROM sessions WHERE expires<?',now);
   if(get("SELECT 1 FROM sqlite_master WHERE type='table' AND name='desk_sessions'")){
    run('DELETE FROM desk_sessions WHERE expires<?',now);
    run('DELETE FROM desk_history WHERE at<?',now-90*day)
   }
   run("DELETE FROM mail_cursor WHERE version NOT IN (SELECT version FROM settings)");
   run("DELETE FROM case_profiles WHERE case_id IN (SELECT id FROM cases WHERE modified<?)",now-30*day);
   run("DELETE FROM cases WHERE modified<? AND (modified<? OR id IN (SELECT case_id FROM ticket_info WHERE policy<3)) AND NOT EXISTS(SELECT 1 FROM bookings b WHERE b.case_id=cases.id AND b.state IN ('confirmed','proposed','requested') AND b.ends>?)",now-7*day,now-30*day,now-7*day);
   run('DELETE FROM jobs WHERE at<?',now-7*day);
   run('DELETE FROM staff_drafts WHERE updated<?',now-day);
   run('DELETE FROM cash_history WHERE at<?',now-90*day);
   run("UPDATE jobs SET code=NULL,status='cancelled',result='expired' WHERE kind='test' AND at<? AND status IN ('retry','pending')",now-15*minute);
   run("UPDATE settings SET proof=NULL,challenge=NULL WHERE expires<?",now);
  })
 }
 return {db,sign,encrypt,decrypt,run,get,all,tx,throttle,setting,unpack,seedTargets,queue,challenge,stageRecipient,trialSender,discardTrial,restoreSender,config,verify,changeState,redactedSettings,retryAuth,cleanup};
}
export const hash=x=>createHash('sha256').update(x).digest('hex');

