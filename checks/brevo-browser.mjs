// End-to-end local browser proof. No remote SMTP, DNS, cloud account or live data.
// Run node rollout/build.mjs --live, then node checks/brevo-browser.mjs.
import a from 'node:assert/strict';
import {once} from 'node:events';
import {spawn} from 'node:child_process';
import {randomBytes,randomUUID} from 'node:crypto';
import {createServer} from 'node:net';
import {mkdtempSync,mkdirSync,rmSync} from 'node:fs';
import {basename,dirname,join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
import {openDesk,hash,minute,senderRoute} from '../rollout/inbox/store.mjs';
import {dispatch} from '../rollout/mail/outbox.mjs';
import {sendBrevo} from '../rollout/mail/brevo.mjs';
import {testInbox} from '../rollout/mail/brevo-setup.mjs';
import {hookSecret,senderAddress,inboundAddress,callbackPath,usingBrevo} from '../rollout/mail/brevo-inbound.mjs';
import {processNext} from '../rollout/mail/brevo-process.mjs';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const portProbe=createServer().listen(0,'127.0.0.1');
await once(portProbe,'listening');
const port=portProbe.address().port;await new Promise(ok=>portProbe.close(ok));
const origin='http://127.0.0.1:'+port;
const dir=mkdtempSync(join(tmpdir(),'mw-reply-ui-'));
const rand=()=>randomBytes(32).toString('hex');
const secret=rand(),api=rand(),people=['operator@example.invalid','second@example.invalid'];
const env={...process.env,TEST_PORT:String(port),APP_ORIGIN:origin,INBOX_KEY:rand(),INBOX_DIR:dir,
 DESK_HASH:hash(secret),VISITOR_KEY:rand(),RGAI_AI_ENABLED:'0'};
for(const name of ['LISTEN_FDS','RECEIVE_MAIL','OPENCODE_GO_API_KEY','NODE_OPTIONS','STATE_DIRECTORY','TRIAL_PASS','TRIAL_SIGNING_KEY'])delete env[name];
const s=openDesk(env);
let browser,server,otp,packet,stage='prepare';
const errors=[];
const snap=async (p,name)=>{
 const destination=join(root,'temp','mail-qa');
 mkdirSync(destination,{recursive:true});
 await p.screenshot({path:join(destination,name+'.png'),animations:'disabled',fullPage:name==='staff-ticket'})
};
const send=async(config,message,mid)=>{
 if(config.kind!=='brevo_api'){otp=message.text.match(/确认码为 (\d{6})/)[1];return}
 await sendBrevo(config,message,mid,async(url,opts)=>{
  a.equal(url,'https://api.brevo.com/v3/smtp/email');a.equal(opts.headers['api-key'],api);
  packet=JSON.parse(opts.body);otp=packet.textContent.match(/确认码为 (\d{6})/)?.[1];
  return Response.json(packet.messageVersions?{messageIds:packet.messageVersions.map(()=>randomUUID())}:{messageId:randomUUID()},{status:201})
 })
};
const dispatchOne=dispatch(s,origin,send);
// As in the production loop, the local process owning the queue emits its pulse.
const poll=now=>{
 s.run("INSERT OR REPLACE INTO meta VALUES('alive',?)",String(Date.now()));
 return dispatchOne(now)
};
const wait=(p,id,t)=>p.waitForFunction(([id,t])=>document.querySelector(id)?.textContent.includes(t),[id,t],{timeout:16500});
try{
 const t=Date.now()-3*minute;
 s.tx(()=>{s.config({provider:'netease',from:'example@163.com',auth:rand(),to:people.join(',')});s.challenge(t)});
 await poll(t);a(s.tx(()=>s.verify(otp,t)));s.tx(()=>s.changeState('enable'));
 s.tx(()=>s.trialSender({kind:'brevo_api',from:senderAddress,auth:api},people[0],t+2*minute));
 await poll(t+2*minute);a(s.tx(()=>s.verify(otp,t+2*minute,true)));
 const row=s.setting(),cfg=s.unpack(row),version=row.version;
 // Only the connection metadata is seeded. Both challenges must arrive over HTTP.
 s.run("INSERT INTO brevo_incoming(version,hook_id,route,created,result) VALUES(?,1,?,?,'configured')",version,senderRoute(cfg.relay),t);
 server=spawn(process.execPath,[join(root,'rollout/dist-live/server.mjs')],{env,stdio:['ignore','pipe','inherit']});
 await Promise.race([once(server.stdout,'data'),once(server,'exit').then(()=>{throw Error('test web server did not start')})]);
 const callback=async(items,auth=true)=>{
  const r=await fetch(origin+callbackPath,{method:'POST',redirect:'error',headers:{'content-type':'application/json',
   ...(auth?{authorization:'Bearer '+hookSecret(s,version,origin)}:{})},body:JSON.stringify({items})});
  await r.arrayBuffer();a.equal(r.status,auth?200:401)
 };
 await callback([],false);
 const dns=async()=>[1,2].map(n=>({exchange:'inbound'+n+'.sendinblue.com',priority:10*n}));
 for(const mode of ['direct','forward']){
  await testInbox(s,mode,{send,resolve:dns});
  await callback([{From:{Address:senderAddress},To:[packet.to[0].email],Recipients:[inboundAddress],RawTextBody:packet.textContent}]);
  a.equal(usingBrevo(s,row,cfg),mode==='forward')
 }
 browser=await chromium.launch({channel:'chrome',headless:true,args:['--mute-audio']});
 async function page(w,path){
  const p=await browser.newPage({viewport:{width:w,height:860},locale:'zh-CN',serviceWorkers:'block',isMobile:w<600,hasTouch:w<600});
  p.setDefaultTimeout(8500);p.on('pageerror',e=>errors.push(e.message.slice(0,70)));
  await p.route('**/*',r=>{
   const url=r.request().url();
   if([origin+'/','blob:','data:'].some(x=>url.startsWith(x)))return r.continue();
   errors.push('unexpected external request');return r.abort()
  });
  await p.goto(origin+path,{waitUntil:'domcontentloaded'});return p
 }
 stage='visitor submits';
 const guest=await page(390,'/');
 await guest.click('header .directDesk');await guest.waitForSelector('#msConsent:enabled');await guest.click('#msAuto');
 await guest.selectOption('#msCat',{label:'其他问题'});
 if(await guest.isVisible('#msField-context'))await guest.selectOption('#msField-context',{label:'使用方法'});
 if(await guest.isVisible('#msField-goal'))await guest.fill('#msField-goal','安装后学会整理文件');
 await guest.fill('#msInput','安装好后，能教我用 AI 整理一份会议纪要吗？');
 await guest.fill('#msNickname','演示客户');await guest.check('#msConsent');await guest.click('#msSubmit');await wait(guest,'#msTitle','MW-');
 const code=(await guest.innerText('#msTitle')).trim();a.equal(code,'MW-000001');
 a(await poll());a.equal(packet.sender.email,senderAddress);a.equal(packet.replyTo.email,senderAddress);
 a(packet.subject.includes(code));a.equal(packet.messageVersions.length,2);
 const make=(n,answer,html)=>({
  From:{Address:people[n]},To:[{Address:senderAddress}],Recipients:[inboundAddress],
  Subject:(html?'Re: ':'回复：')+packet.subject,Headers:{From:people[n],Received:['one','two'],'Auto-Submitted':'no'},
  InReplyTo:'<outgoing@example.invalid>',MessageId:'<'+randomUUID()+'@example.invalid>',Spam:{Score:-0.5},Attachments:[],
  ...(html?{RawTextBody:null,RawHtmlBody:'<div>'+answer+'</div><div class="gmail_signature">私人签名</div><div class="gmail_quote"><blockquote>'+packet.messageVersions[n].htmlContent+'</blockquote></div>'}:
   {RawTextBody:answer+'\r\n\r\n来自QQ邮箱\r\n------------------ 原始邮件 ------------------\r\n发件人: 喵喵屋\r\n'+packet.messageVersions[n].textContent})
 });
 const first='可以。我们会一起从一段示例记录里提取待办事项，再核对负责人和日期。';
 const second='不用提前整理资料。教学时用示例文件就可以。';
 stage='webhook, identity, duplicate and HTML';
 const original=make(0,first,true);
 await callback([{...original,From:{Address:people[1]}},{...original,Subject:'Fwd: '+packet.subject}],true);
 a.equal(await processNext(s),false);
 await callback([original,original]);a(await processNext(s));a.equal(await processNext(s),false);
 await wait(guest,'#msLog',first);
 await callback([original,make(1,'过期回复',false)]);a(await processNext(s));a.equal(await processNext(s),false);
 stage='visitor follows up, QQ quoted message';
 await guest.fill('#msInput','我需要提前整理自己的资料吗？');await guest.click('#msSubmit');
 await wait(guest,'#msLog','提前整理自己的资料');
 a(await poll());a(packet.subject.includes(code));a(packet.messageVersions[1].textContent.includes('提前整理自己的资料'));
 await callback([make(1,second,false)]);a(await processNext(s));
 await wait(guest,'#msLog',second);
 const content=await guest.innerText('#msLog');
 for(const text of [first,second])a.equal(content.split(text).length-1,1);
 a.doesNotMatch(content,/MWBR-|MWR4-|@|原始邮件|私人签名|来自QQ邮箱|过期回复|工单关联码|请在此行/);
 a.equal(s.get("SELECT count(*) n FROM mail_receipts WHERE result='posted'").n,2);
 a.equal(s.get("SELECT count(*) n FROM mail_receipts WHERE result='outdated'").n,1);
 await snap(guest,'guest-replies');
 stage='staff verifies receipts';
 const staff=await page(1320,'/desk/');
 await staff.fill('#secret',secret);await staff.click('#loginForm button');
 await staff.locator('#items [data-thread]').filter({hasText:code}).click();
 await wait(staff,'#messages',second);await wait(staff,'#messages','邮件回复');await wait(staff,'#timeline','通过邮件回复');
 await snap(staff,'staff-ticket');
 await staff.click('#mailTab');await wait(staff,'#incomingStatus','Brevo 已验证');await wait(staff,'#inboundRows','回复已发到站内');
 a((await staff.innerText('#brevoInboxInfo')).includes(senderAddress));
 await staff.locator('#inboundRows').locator('..').screenshot({path:join(root,'temp','mail-qa','staff-receipts.png'),animations:'disabled'});
 const other=await page(390,'/');
 a.equal((await other.evaluate(()=>fetch('/support/api/list').then(r=>r.json()))).items.length,0);
 a.deepEqual(errors,[]);a.equal(s.get('PRAGMA quick_check').quick_check,'ok');
 console.log('PASS visitor -> two private Brevo notices -> authenticated HTTP -> mail worker -> mobile conversation and management receipts. HTML and QQ-style quotes, wrong identity, stale and repeated messages, browser isolation.')
}catch(e){console.error('Stage:',stage);throw e}
finally{
 if(browser)await browser.close();
 if(server&&server.exitCode===null){const ended=once(server,'exit');server.kill();await ended}
 s.db.close();
 if(dirname(resolve(dir))===resolve(tmpdir())&&basename(dir).startsWith('mw-reply-ui-'))rmSync(dir,{recursive:true,force:true});
}
