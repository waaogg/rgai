// Synthetic mail only. No live addresses, SMTP connections or service credentials.
import a from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {basename,dirname,join,resolve} from 'node:path';
import {randomUUID,randomBytes} from 'node:crypto';
import {createRequire} from 'node:module';
import {openDesk,token,minute} from '../rollout/inbox/store.mjs';
import {policyName} from '../rollout/inbox/intake.mjs';
import {conversations} from '../rollout/inbox/threads.mjs';
import {receive} from '../rollout/mail/replies.mjs';
import {dispatch,sendSMTP} from '../rollout/mail/outbox.mjs';

const require=createRequire(import.meta.url),nm=require('../rollout/mail/node_modules/nodemailer');
const dir=mkdtempSync(join(tmpdir(),'mw-sender-'));
const db=openDesk({INBOX_DIR:dir,INBOX_KEY:randomBytes(32).toString('hex')});
const origin='https://portal.example.invalid',owner='staff@example.invalid';
const primary={from:'tester@163.com',to:owner+',desk@example.invalid',provider:'netease',auth:token()};
const alternate={from:'mail@example.invalid',kind:'brevo',user:'post@example.invalid',auth:token()};
const newAddress='other@example.invalid';
let now=Date.now(),last,route,fail=false,tries=0;
const poll=dispatch(db,origin,async(config,notice,id)=>{
 route=config;
 await sendSMTP(config,notice,id,{resolve:async()=>['8.8.8.8'],createTransport:opts=>({sendMail:async message=>{
  tries++;last=message;
  if(fail)throw Object.assign(new Error('simulated auth error'),{code:'EAUTH',responseCode:535});
  a.equal(opts.tls.rejectUnauthorized,true);
  return {accepted:message.bcc}
 },close(){}})});
});
const code=()=>last.text.match(/确认码为 (\d{6})/)[1];
const tick=()=>now+=minute+1000;
const dbConfig=()=>db.unpack(db.setting());
try{
 db.tx(()=>{db.config(primary);db.challenge(now)});
 await poll(now);a(db.tx(()=>db.verify(code(),now)));db.tx(()=>db.changeState('enable'));
 const version=db.setting().version;
 db.run("INSERT INTO mail_cursor VALUES(?, '150', 471, ?, 'ready')",version,now);
 db.tx(()=>db.stageRecipient(newAddress));
 a.throws(()=>db.tx(()=>db.trialSender(alternate,newAddress,tick())),/已验证/);
 db.tx(()=>db.trialSender(alternate,owner,tick()));
 a.equal(dbConfig().relay,undefined);
 fail=true;const before=tries;await poll(now);a.equal(tries,before+1);
 a(!dbConfig().trial);a(!dbConfig().relay);a.equal(dbConfig().pendingTo,newAddress);
 a.equal(db.setting().version,version);a.equal(db.setting().enabled,1);
 fail=false;db.tx(()=>db.trialSender(alternate,owner,tick()));
 a(!JSON.stringify(db.redactedSettings()).includes(alternate.auth));
 await poll(now);a.equal(route.from,alternate.from);a.deepEqual(last.bcc,[owner]);
 a(!JSON.stringify(route).includes(primary.auth));
 a.throws(()=>db.tx(()=>db.verify(code(),now,false)),/验证内容/);
 a(db.tx(()=>db.verify(code(),now,true)));
 a.equal(dbConfig().from,primary.from);a.equal(dbConfig().relay.from,alternate.from);
 a.equal(dbConfig().to,primary.to);a.equal(dbConfig().pendingTo,newAddress);
 db.tx(()=>db.challenge(tick()));await poll(now);a.deepEqual(last.bcc,[newAddress]);
 a(db.tx(()=>db.verify(code(),now)));
 a.equal(dbConfig().to,primary.to+','+newAddress);
 db.run('UPDATE mail_cursor SET healthy=?',now);
 const tickets=conversations(db),visitor=token();
 const thread=tickets.guest(visitor,{source:'full',topic:'其他问题',request:randomUUID(),consent:true,nickname:'演示客户',disclosure:policyName,details:{context:'费用或续费'},text:'请帮忙核对一下安装费用。'},now+100);
 await poll(now+500);
 a.equal(last.replyTo,primary.from);a.equal(last.from.address,alternate.from);a.equal(last.bcc.length,3);
 a(!JSON.stringify(db.redactedSettings()).includes(alternate.auth));
 const raw=(await nm.createTransport({streamTransport:true,buffer:true,newline:'windows'}).sendMail({
  from:newAddress,to:last.replyTo,subject:'Re: '+last.subject,inReplyTo:last.messageId,references:last.messageId,
  text:'收到，我会帮你核对。\r\n\r\nOn Tuesday, support wrote:\r\n> '+last.text.replaceAll('\n','\n> ')
 })).message;
 const result=await receive(db,raw,{now:now+1000,verify:async()=>'pass'});
 a.equal(result,'posted');a.equal(tickets.current(visitor,thread.id).messages.at(-1).speaker,'staff');
 a.equal(db.get('SELECT high FROM mail_cursor WHERE version=?',version).high,471);
 db.tx(()=>db.restoreSender());a(!dbConfig().relay);a.equal(dbConfig().auth,primary.auth);
 for(const kind of ['resend','qq','netease']){
  db.tx(()=>db.trialSender({...alternate,kind,from:kind==='qq'?'desk@qq.com':alternate.from},owner,tick()));
  await poll(now);
  a.equal(route.kind,kind);a.equal(route.to,owner);a.equal(dbConfig().relay,undefined);
  if(kind==='resend'){a.equal(route.host,'smtp.resend.com');a.equal(route.user,'resend')}
  db.tx(()=>db.restoreSender());
 }
 console.log('PASS staged mail sender, failure isolation, no duplicate, private trial, independent recipient verification, outbound reply address, original ticket and IMAP cursor');
}finally{
 db.db.close();
 if(dirname(resolve(dir))===resolve(tmpdir())&&basename(dir).startsWith('mw-sender-'))rmSync(dir,{recursive:true,force:true})
}
