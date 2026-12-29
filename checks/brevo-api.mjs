// In-memory transport only. Do not send any sample mail or use external DNS.
import a from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {basename,dirname,join,resolve} from 'node:path';
import {randomUUID,randomBytes} from 'node:crypto';
import {createRequire} from 'node:module';
import {openDesk,token,minute} from '../rollout/inbox/store.mjs';
import {policyName} from '../rollout/inbox/intake.mjs';
import {conversations} from '../rollout/inbox/threads.mjs';
import {validateFiles} from '../rollout/files/attachments.mjs';
import {receive} from '../rollout/mail/replies.mjs';
import {dispatch,sendMail} from '../rollout/mail/outbox.mjs';
import {sendBrevo} from '../rollout/mail/brevo.mjs';
const require=createRequire(import.meta.url),nm=require('../rollout/mail/node_modules/nodemailer');
const dir=mkdtempSync(join(tmpdir(),'mw-api-'));
const db=openDesk({INBOX_DIR:dir,INBOX_KEY:randomBytes(32).toString('hex')});
const origin='https://portal.example.invalid',owner='staff@example.invalid',extra='new@example.invalid';
const base={from:'tester@163.com',to:owner+',other@example.invalid',provider:'netease',auth:token()};
const api={from:'mail@example.invalid',kind:'brevo_api',auth:token()};
const saved=globalThis.fetch;
let now=Date.now(),payload,effect='ok',calls=0,transportError=null;
const proof=()=>payload.textContent.match(/确认码为 (\d{6})/)[1];
const tick=()=>now+=minute+1100;
const settings=()=>db.redactedSettings(),active=()=>db.unpack(db.setting());
const last=()=>settings().jobs[0];
const mock=async(url,options)=>{
 try{
  a.equal(url,'https://api.brevo.com/v3/smtp/email');
  a.equal(options.method,'POST');a.equal(options.redirect,'error');
  a.equal(options.headers['api-key'],api.auth);a(options.signal instanceof AbortSignal);
  a(!options.body.includes(api.auth));a(!options.body.includes(base.auth));
  payload=JSON.parse(options.body);calls++;
  a.match(payload.headers.idempotencyKey,/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/);
 }catch(e){transportError=e;throw e}
 if(effect==='timeout')throw Error('simulated timeout');
 if(effect==='malformed')return new Response('bad',{status:201});
 if(effect==='partial')return Response.json({messageIds:['one']},{status:201});
 if(effect==='duplicate')return Response.json({code:'duplicate_parameter'},{status:400});
 if(typeof effect==='number')return Response.json({}, {status:effect});
 return Response.json(payload.to?{messageId:randomUUID()}:{messageIds:payload.messageVersions.map(()=>randomUUID())},{status:201});
};
const tx=f=>db.tx(f);
const poll=dispatch(db,origin,async(route,letter,mid)=>{
 if(route.kind!=='brevo_api'){transportError=Error('unexpected fallback');throw transportError}
 await sendMail(route,letter,mid)
});
const sample={source:'full',topic:'其他问题',text:'请帮我安排安装。',consent:true,nickname:'演示客户',disclosure:policyName,details:{context:'费用或续费'}};
const inbox=conversations(db);
const newTicket=(id,files=[])=>inbox.guest(id,{...sample,request:randomUUID()},now,files);
try{
 globalThis.fetch=mock;
 let first;
 tx(()=>{db.config(base);db.challenge(now)});
 await dispatch(db,origin,async(c,m)=>{first=m.text.match(/确认码为 (\d{6})/)[1]})(now);
 a(tx(()=>db.verify(first,now)));
 tx(()=>{db.changeState('enable');db.stageRecipient(extra)});
 const version=db.setting().version;
 const held=newTicket(token());await dispatch(db,origin,async()=>{throw Object.assign(Error('fixture'),{code:'EAUTH',responseCode:535})})(++now);
 const hold=()=>db.get('SELECT result FROM jobs WHERE case_id=? ORDER BY id LIMIT 1',held.id).result;
 a.equal(hold(),'auth_hold');
 a.throws(()=>tx(()=>db.trialSender({...api,auth:'xsmtpsib-'+token()},owner,tick())),/API/);
 for(const [mode,result] of [[401,'api_auth'],[403,'api_denied'],[429,'api_limit'],[400,'api_rejected']]){
  effect=mode;tx(()=>db.trialSender(api,owner,tick()));const before=calls;
  await poll(now);if(transportError)throw transportError;
  a.equal(calls,before+1);a.equal(last().result,result);a.equal(last().status,'failed');
  a.equal(last().sameConfig,0);a.equal(last().testedSender,'brevo_api');
  a.equal(settings().trial,null);a.equal(active().relay,undefined);a.equal(active().pendingTo,extra);
  a.equal(hold(),'auth_hold');
 }
 effect='ok';tx(()=>db.trialSender(api,owner,tick()));await poll(now);
 a.equal(hold(),'auth_hold');a.equal(last().sameConfig,0);
 a.equal(settings().trial.status,'accepted');a.equal(active().relay,undefined);
 a(!JSON.stringify(settings()).includes(api.auth));
 a.equal(payload.replyTo,undefined);a.deepEqual(payload.to,[{email:owner}]);a(!payload.textContent.includes(sample.text));
 a(tx(()=>db.verify(proof(),now,true)));a.equal(last().sameConfig,1);a.equal(hold(),'auth_hold');
 a.equal(active().from,base.from);a.equal(active().relay.kind,'brevo_api');a.equal(db.setting().version,version);
 tx(()=>db.challenge(tick()));await poll(now);a.deepEqual(payload.to,[{email:extra}]);a(tx(()=>db.verify(proof(),now)));
 a.equal(active().to,base.to+','+extra);a.equal(active().pendingTo,undefined);
 db.run("INSERT INTO mail_cursor VALUES(?, 'a', 12, ?, 'ready')",version,now);
 const id=token(),files=await validateFiles([new File(['Hello'],'notes.txt'),new File(['diagnostic data'],'app.log')]);
 const ticket=newTicket(id,files);await poll(++now);if(transportError)throw transportError;
 a.equal(last().status,'accepted');a.equal(payload.to,undefined);a.equal(payload.bcc,undefined);
 a.deepEqual(payload.messageVersions,active().to.split(',').map(email=>({to:[{email}]})));
 a.equal(payload.replyTo.email,base.from);a.equal(payload.sender.email,api.from);
 a.equal(payload.attachment.length,1);a.equal(payload.attachment[0].name,'notes.txt');
 a.equal(Buffer.from(payload.attachment[0].content,'base64').toString(),'Hello');
 a(payload.textContent.includes('仅在管理面板'));a(payload.htmlContent.includes('仅在管理面板'));
 a(!JSON.stringify(payload).includes('diagnostic data'));
 const raw=(await nm.createTransport({streamTransport:true,buffer:true,newline:'windows'}).sendMail({
  from:extra,to:payload.replyTo.email,subject:'Re: '+payload.subject,inReplyTo:'<changed@provider.invalid>',
  text:'好的，稍后我来安排。\r\n\r\nOn Tuesday, support wrote:\r\n> '+payload.textContent.replaceAll('\n','\n> ')
 })).message;
 a.equal(await receive(db,raw,{now:now+100,verify:async()=>'pass'}),'posted');
 a.equal(inbox.current(id,ticket.id).messages.at(-1).speaker,'staff');
 for(const mode of ['timeout','malformed','duplicate',500,'partial']){
  effect=mode;now+=100;newTicket(token());const before=calls;
  await poll(++now);a.equal(calls,before+1);
  a.equal(last().result,mode==='partial'?'partial':'uncertain');
  a.equal(last().status,mode==='partial'?'failed':'unknown');a.equal(await poll(++now),false)
 }
 effect=429;newTicket(token());await poll(++now);
 a.equal(last().status,'retry');const batch=payload.headers.idempotencyKey;
 effect='ok';now+=minute;await poll(now);a.equal(last().status,'accepted');a.equal(payload.headers.idempotencyKey,batch);
 tx(()=>db.restoreSender());a.equal(active().relay,undefined);a.equal(last().sameConfig,0);
 a.equal(active().from,base.from);a.equal(active().auth,base.auth);a.equal(active().to,base.to+','+extra);
 if(transportError)throw transportError;
 console.log('PASS Brevo API, private delivery, isolated sender tests, allowed files, original reply routing, limited retries, stable batch keys and uncertain results')
}finally{
 globalThis.fetch=saved;db.db.close();
 if(dirname(resolve(dir))===resolve(tmpdir())&&basename(dir).startsWith('mw-api-'))rmSync(dir,{recursive:true,force:true})
}
