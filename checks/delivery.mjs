import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {readFileSync,mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createRequire} from 'node:module';
import {SMTPServer} from 'smtp-server';
import {openDesk,smtpRoute,recipients,token,day,minute} from '../rollout/inbox/store.mjs';
import {conversations} from '../rollout/inbox/threads.mjs';
import {dispatch,sendSMTP,buildNotice} from '../rollout/mail/outbox.mjs';
const nm=createRequire(import.meta.url)('../rollout/mail/node_modules/nodemailer');
const cert=readFileSync(new URL('../temp/loopback-test.pem',import.meta.url)),key=readFileSync(new URL('../temp/loopback-test.key',import.meta.url));
const example={provider:'custom',port:587,host:'relay.example.invalid',from:'ops@example.invalid',auth:token(),user:'relay_id',to:'one@example.invalid,two@example.invalid'};
const db=openDesk({INBOX_DIR:mkdtempSync(join(tmpdir(),'delivery-case-')),INBOX_KEY:randomBytes(32).toString('hex')});
const brevo={...example,provider:'brevo',user:'portal@smtp-brevo.com'};
assert.deepEqual(smtpRoute(brevo),{host:'smtp-relay.brevo.com',port:465,user:brevo.user});
assert.throws(()=>db.config({...brevo,auth:'xkeysib-'+token()}));
assert.throws(()=>db.config({...brevo,user:''}));
db.tx(()=>db.config(brevo));assert.equal(db.unpack(db.setting()).user,brevo.user);assert.equal(db.redactedSettings().host,'smtp-relay.brevo.com');
db.changeState('clear');
const cases=conversations(db),getReport=()=>db.redactedSettings().jobs[0];
const src='https://local.invalid';
const n=Date.now();
for(const host of ['::1','localhost','127.0.0.1','http://relay.invalid','a.lan','b.local','b:25'])assert.throws(()=>smtpRoute({...example,host}));
for(const port of [25,'25a',-1,8080])assert.throws(()=>smtpRoute({...example,port}));
for(const x of ['a@example.invalid,a@example.invalid','a@example.invalid,','a@example.invalid,b@example.invalid,c@example.invalid,d@example.invalid'])assert.throws(()=>recipients(x));
assert.equal(recipients(example.to).length,2);
assert.equal(recipients(example.to+',third@example.invalid').length,3);
let mode='partial',deliveries=0,successTLS=0,untrusted=false;
const sink=new SMTPServer({secure:false,key,cert,authMethods:['LOGIN','PLAIN'],
 onAuth(a,s,cb){if(s.secure&&a.username===example.user&&a.password===example.auth){successTLS++;cb(null,{user:'user'})}else cb(new Error('test credentials'))},
 onRcptTo(addr,s,cb){
  if(mode==='partial'&&addr.address.startsWith('two@'))return cb(Object.assign(new Error('example declined'),{responseCode:550}));
  cb()
 },
 onData(stream,s,cb){stream.on('data',()=>{});stream.on('end',()=>{deliveries++;cb(null,'ok')})}
});
sink.on('error',e=>{if(!untrusted)console.error('Loopback listener error',e.code)});
await new Promise(ok=>sink.listen(0,'127.0.0.1',ok));
const driver=(cfg,msg,id)=>sendSMTP(cfg,msg,id,{resolve:async()=>['8.8.4.4'],createTransport:opts=>{
 assert.equal(opts.port,587);assert.equal(opts.secure,false);assert.equal(opts.requireTLS,true);
 return nm.createTransport({...opts,port:sink.server.address().port,host:'127.0.0.1',servername:'localhost',tls:{...opts.tls,servername:'localhost',...untrusted?{}:{ca:cert}}})
}});
try{
 db.tx(()=>db.config(example));
 const poll=dispatch(db,src,driver);
 db.tx(()=>db.challenge(n));
 await poll(n);
 assert.equal(deliveries,1);
 assert.equal(getReport().result,'partial');assert.equal(getReport().status,'failed');
 assert(!db.redactedSettings().awaiting);assert.throws(()=>db.changeState('enable'));
 assert.equal(await poll(n+50000),false);
 mode='accept';db.tx(()=>db.challenge(n+minute+1));
 const row=db.get('SELECT * FROM jobs ORDER BY id DESC LIMIT 1');
 const proof=db.decrypt('test/'+row.uniq,row.code);
 assert.equal(db.verify(proof,n+minute+1),false);
 await poll(n+minute+1);
 assert.equal(getReport().status,'accepted');assert.equal(successTLS,2);
 assert(db.verify(proof,n+minute+2));db.changeState('enable');
 untrusted=true;
 await assert.rejects(()=>driver(example,buildNotice('test',n,src,'345678'),token()));
 assert.equal(deliveries,2);assert.equal(successTLS,2);
 const client=token(),create=(urgent=false)=>({urgent,source:'full',text:'演示用问题',topic:'其他问题',request:randomUUID(),consent:true});
 const t=cases.guest(client,create(),n+2*minute);
 const retry=dispatch(db,src,async()=>{throw Object.assign(Error('unavailable'),{responseCode:451})});
 const start=n+2*minute;
 let point=start;
 for(const d of [15000,60000,180000]){
  await retry(point);assert.equal(getReport().status,'retry');point+=d;assert.equal(getReport().due,point);assert.equal(await retry(point-1),false)
 }
 await retry(point);assert.equal(getReport().status,'failed');assert.equal(getReport().tries,4);
 const other=cases.guest(token(),create(),point+1);
 const maybe=dispatch(db,src,async()=>{throw Object.assign(Error('uncertain'),{command:'DATA'})});
 await maybe(point+1);assert.equal(getReport().status,'unknown');assert.equal(await maybe(point+minute),false);
 const stale=cases.guest(token(),create(),point+2);
 db.run("UPDATE jobs SET status='sending',lease_until=? WHERE case_id=?",point,stale.id);
 await maybe(point+3);assert.equal(getReport().status,'unknown');
 let q=cases.guest(token(),create(true),point+4);
 q=cases.admin({action:'claim',id:q.id,version:q.version,request:randomUUID()},point+5);
 const capture=[];
 const clock=dispatch(db,src,async(c,m)=>capture.push(m));
 await clock(point+2*minute+6);assert.equal(capture.length,1);assert.match(capture[0].subject,/等回复/);
 await clock(point+3*minute+6);assert.equal(capture.length,1);
 const queued=cases.guest(token(),create(),point+7);
 db.tx(()=>db.config({...example,auth:token()}));assert.equal(getReport().status,'cancelled');
 db.tx(()=>db.challenge(point+2*minute));const f=dispatch(db,src,async()=>{throw Object.assign(Error('auth test'),{code:'EAUTH'})});
 await f(point+2*minute);assert.equal(getReport().result,'auth');assert.equal(await f(point+7*minute),false);
 db.cleanup(n+10*day);assert.equal(cases.list().length,0);
 console.log('PASS SMTPS policy, TLS upgrade, reject untrusted certificate, partial recipient refusal, require successful delivery before OTP, transient delays, uncertain outcome, expired lease, escalation, switch configuration and authentication failure');
}finally{sink.close();db.db.close()}
