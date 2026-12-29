// Synthetic Brevo payloads. No real DNS, service credentials, users or external sends.
import a from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {basename,dirname,join,resolve} from 'node:path';
import {openDesk,minute,token,day} from '../rollout/inbox/store.mjs';
import {conversations} from '../rollout/inbox/threads.mjs';
import {policyName} from '../rollout/inbox/intake.mjs';
import {sendBrevo} from '../rollout/mail/brevo.mjs';
import {dispatch} from '../rollout/mail/outbox.mjs';
import {authorizeCallback,acceptCallback,hookSecret,readCallback,usingBrevo,needsImap,callbackPath,senderAddress,inboundAddress,inboundDomain} from '../rollout/mail/brevo-inbound.mjs';
import {registerHook,testInbox,stopInbox} from '../rollout/mail/brevo-setup.mjs';
import {processNext} from '../rollout/mail/brevo-process.mjs';
import {Readable} from 'node:stream';

const folder=mkdtempSync(join(tmpdir(),'mw-hook-'));
const s=openDesk({INBOX_DIR:folder,INBOX_KEY:randomBytes(32).toString('hex')});
const disabled=async()=>{throw Error('Unexpected network')};
const realFetch=globalThis.fetch;globalThis.fetch=disabled;
const origin='https://rgai.waaogg.cn';
const mailboxes=['person1@example.invalid','person2@example.invalid','person3@example.invalid'];
const api=token(),base={from:'example@163.com',to:mailboxes.join(','),provider:'netease',auth:token()};
let now=Date.now(),otp,packet,hook,delivery,requests=0;
const cfg=()=>s.unpack(s.setting()),active=()=>usingBrevo(s,s.setting(),cfg());
const send=async (config,msg,mid)=>{
 delivery={config,msg,mid};
 if(config.kind!=='brevo_api'){otp=msg.text.match(/确认码为 (\d{6})/)?.[1];return}
 await sendBrevo(config,msg,mid,async(url,opts)=>{
  a.equal(url,'https://api.brevo.com/v3/smtp/email');a.equal(opts.headers['api-key'],api);a.equal(opts.redirect,'error');
  packet=JSON.parse(opts.body);otp=packet.textContent.match(/确认码为 (\d{6})/)?.[1];
  return Response.json(packet.messageVersions?{messageIds:packet.messageVersions.map(()=>randomUUID())}:{messageId:randomUUID()},{status:201})
 })
};
const poll=dispatch(s,origin,send);
const dns=async host=>{a.equal(host,inboundDomain);return [1,2].map(i=>({exchange:'inbound'+i+'.sendinblue.com',priority:i*10}))};
const web=async(url,obj)=>{
 requests++;a.equal(obj.headers['api-key'],api);a.equal(obj.redirect,'error');
 if(obj.method==='GET'){
  a.equal(url,'https://api.brevo.com/v3/webhooks?type=inbound');
  return hook?Response.json({webhooks:[hook]}):Response.json({message:'Webhook record does not exist'},{status:400})
 }
 a.equal(url,'https://api.brevo.com/v3/webhooks');a.equal(obj.method,'POST');
 const input=JSON.parse(obj.body);a.equal(input.url,origin+callbackPath);a.equal(input.auth.type,'bearer');a.equal(input.domain,inboundDomain);
 a.deepEqual(input.events,['inboundEmailProcessed']);a.equal(input.type,'inbound');
 hook={...input,id:432};return Response.json({id:432},{status:201})
};
const book=conversations(s),queue=()=>s.get('SELECT count(*) n FROM brevo_queue').n;
const newCase=async()=>{
 const visitor=token();
 const item=book.guest(visitor,{source:'full',topic:'其他问题',request:randomUUID(),text:'想知道应该如何上课。',consent:true,nickname:'演示客户',disclosure:policyName,details:{context:'使用方法'}},++now);
 await poll(++now);return ()=>book.current(visitor,item.id)
};
try{
 s.tx(()=>{s.config(base);s.challenge(now)});await poll(now);
 a(s.tx(()=>s.verify(otp,now)));s.tx(()=>s.changeState('enable'));
 s.tx(()=>s.trialSender({kind:'brevo_api',from:senderAddress,auth:api},mailboxes[0],now+=minute+1000));
 await poll(now);a(s.tx(()=>s.verify(otp,now,true)));
 const v=s.setting().version;
 s.run("INSERT INTO mail_cursor VALUES(?,'42',120,?,'ready')",v,now);
 a(!active());a(needsImap(s,s.setting(),cfg(),now));
 a.throws(()=>authorizeCallback(s,origin,'Bearer '+hookSecret(s,v,origin)),/凭据/);
 await a.rejects(()=>registerHook(s,origin,{request:web,resolve:async()=>[]}),/MX/);
 await a.rejects(()=>registerHook(s,'http://127.0.0.1:1',{request:web,resolve:dns}),/正式站/);
 a.equal(requests,0);
 a((await registerHook(s,origin,{request:web,resolve:dns})).created);
 a(!(await registerHook(s,origin,{request:web,resolve:dns})).created);a.equal(requests,3);
 a.throws(()=>authorizeCallback(s,origin,'Bearer wrong'),/凭据/);
 const bearer='Bearer '+hook.auth.token;
 a.equal(authorizeCallback(s,origin,bearer),v);
 a.throws(()=>authorizeCallback(s,origin+'-wrong',bearer),/凭据/);
 const request=(obj,auth=bearer,ctype='application/json')=>{
  const req=Readable.from([Buffer.from(JSON.stringify(obj))]);
  req.headers={authorization:auth,'content-type':ctype};return req
 };
 await a.rejects(()=>readCallback(s,request({},'Bearer bad'),origin),/凭据/);
 await a.rejects(()=>readCallback(s,request({},bearer,'text/plain'),origin),/JSON/);
 await a.rejects(()=>readCallback(s,request({items:['x'.repeat(1024*1024+1)]}),origin),/超出/);
 await a.rejects(()=>readCallback(s,request({items:Array(101).fill(null)}),origin),/格式/);
 await a.rejects(()=>testInbox(s,'forward',{send,resolve:dns,now}),/子域名/);
 await testInbox(s,'direct',{send,resolve:dns,now});
 a.equal(packet.to[0].email,inboundAddress);
 const returned=()=>({MessageId:randomUUID(),From:{Address:senderAddress},To:[{Address:packet.to[0].email}],
  Recipients:[inboundAddress],RawTextBody:packet.textContent,Subject:packet.subject,Headers:{'Auto-Submitted':'auto-generated'}});
 const first=returned();
 acceptCallback(s,v,{items:[{...first,Recipients:['unrelated@example.invalid']}]},++now);
 a(!s.redactedSettings().brevoInbox.direct_at);
 acceptCallback(s,v,{items:[first]},++now);
 a(s.redactedSettings().brevoInbox.direct_at);a(!active());
 await testInbox(s,'forward',{send,resolve:dns,now});
 a.equal(packet.to[0].email,senderAddress);
 const bounced=returned();
 acceptCallback(s,v,{items:[first,{...bounced,RawTextBody:'unrelated'}, {...bounced,From:{Address:mailboxes[0]}}]},++now);a(!active());
 await readCallback(s,request({items:[bounced]}),origin);a(active());
 a(!needsImap(s,s.setting(),cfg(),now));
 a(!JSON.stringify(s.redactedSettings()).includes(api));a(!JSON.stringify(s.redactedSettings()).includes(hook.auth.token));
 const current=await newCase();
 a.equal(packet.replyTo.email,senderAddress);a.equal(packet.sender.email,senderAddress);
 a.equal(packet.messageVersions.length,3);a.equal(packet.to,undefined);
 const marker=t=>t.match(/MWBR-[0-9a-f]{40}/i)?.[0];
 const tags=packet.messageVersions.map(m=>marker(m.textContent));
 a(tags.every(Boolean));a.equal(new Set(tags).size,3);
 for(const [i,m] of packet.messageVersions.entries()){
  a.equal(marker(m.htmlContent),tags[i]);a.equal(m.to[0].email,mailboxes[i]);
  a(!m.textContent.includes('MWR4-'));a(!m.textContent.includes(base.from))
 }
 const build=(person=0)=>({MessageId:'<'+randomUUID()+'@example.invalid>',From:{Address:mailboxes[person]},
  To:[{Address:senderAddress}],Recipients:[{Address:inboundAddress}],Subject:'Re: '+packet.subject,Headers:{'In-Reply-To':'<rewritten@example.invalid>'},
  RawTextBody:'已收到，周三下午可以上课。\r\n\r\nOn Tuesday, support wrote:\r\n> '+packet.messageVersions[person].textContent.replaceAll('\n','\n> '),
  SpamScore:-1,Attachments:[]});
 const msg=build();
 for(const bad of [{From:{Address:mailboxes[1]}},{MessageId:''},{To:[{Address:inboundAddress}]},
  {Headers:{'Auto-Submitted':'auto-generated'}},{Headers:{From:['a','b']}},{Subject:'Fwd: '+packet.subject},{Subject:'Re: MW-900001'},
  {RawTextBody:'没有私人关联标记'},{RawHtmlBody:tags[1]},{Recipients:['elsewhere@example.invalid']}]){
  acceptCallback(s,v,{items:[{...msg,...bad}]},++now);a.equal(queue(),0)
 }
 acceptCallback(s,v,{items:[msg,msg]},++now);a.equal(queue(),1);
 a(!s.get('SELECT payload FROM brevo_queue').payload.includes('已收到'));
 await processNext(s,{now:++now});a.equal(queue(),0);a.equal(current().messages.length,2);
 a.equal(current().messages.at(-1).text,'已收到，周三下午可以上课。');
 acceptCallback(s,v,{items:[msg,build(1)]},++now);a.equal(queue(),1);
 await processNext(s,{now:++now});a.equal(current().messages.length,2);a.equal(s.redactedSettings().receipts[0].result,'outdated');
 const another={...build(),RawTextBody:'第二次补充，方便时发张截图。\r\n> '+tags[0]};
 acceptCallback(s,v,{items:[another,another]},++now);a.equal(queue(),1);
 await processNext(s,{now:++now});a.equal(current().messages.length,3);
 a.equal(current().messages.at(-1).text,'第二次补充，方便时发张截图。');
 const foot='我再补充一点，先把当前文档保存好。';
 const bottom={...build(),RawTextBody:'',RawHtmlBody:'<blockquote>原工单 '+tags[0]+'</blockquote><div>'+foot+'</div><div>来自我的测试设备</div>'};
 const ai={env:{RGAI_MAIL_AI_ENABLED:'1',OPENCODE_GO_API_KEY:'fixture'},fetchImpl:async(url,opt)=>{
  const rows=JSON.parse(JSON.parse(opt.body).messages.at(-1).content).lines;
  a(!JSON.stringify(rows).includes(tags[0]));
  const lines=rows.filter(r=>r.text===foot).map(r=>r.n);
  return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify({review:false,lines})}}]})
 }};
 acceptCallback(s,v,{items:[bottom,bottom]},++now);a.equal(queue(),1);
 await processNext(s,{now:++now,ai});
 a.equal(current().messages.length,4);a.equal(current().messages.at(-1).text,foot);
 a.equal(s.redactedSettings().receipts[0].method,'ai');
 const rerouted={...build(),RawTextBody:foot+'\r\n> 工单关联码 '+tags[0]};
 const reviewsBefore=s.get('SELECT COUNT(*) n FROM mail_reviews').n;
 acceptCallback(s,v,{items:[rerouted,rerouted]},++now);a.equal(queue(),1);
 await processNext(s,{now:++now,ai:{...ai,fetchImpl:async()=>a.fail('Exact repeats need no model')}});
 a.equal(current().messages.length,4);a.equal(s.redactedSettings().receipts[0].result,'duplicate');
 a.equal(s.get('SELECT COUNT(*) n FROM mail_reviews').n,reviewsBefore);
 a.equal(queue(),0);
 const uncertain={...build(),RawTextBody:'正文与签名混在一行\n> '+tags[0]};
 acceptCallback(s,v,{items:[uncertain]},++now);await processNext(s,{now:++now,ai});
 a.equal(current().messages.length,4);a.equal(s.redactedSettings().receipts[0].result,'held');
 const soon={...build(),RawTextBody:'服务恢复后这条原文只能发一次。\r\n> '+tags[0]};
 acceptCallback(s,v,{items:[soon,soon]},++now);a.equal(queue(),1);
 await processNext(s,{now:++now,ai:{...ai,fetchImpl:async()=>{throw Error('temporary model outage')}}});
 a.equal(queue(),1);a.equal(current().messages.length,4);a.equal(s.get('SELECT attempts FROM brevo_queue').attempts,1);
 let reviews=0;
 await processNext(s,{now:now+=6000,ai:{...ai,fetchImpl:async(url,opt)=>{
  const rows=JSON.parse(JSON.parse(opt.body).messages.at(-1).content);
  reviews++;
  const data=rows.context?{approve:true,lines:[1],review:false}:{lines:[],review:true};
  return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(data)}}]})
 }}});
 a.equal(reviews,2);a.equal(queue(),0);a.equal(current().messages.length,5);
 a.equal(current().messages.at(-1).text,'服务恢复后这条原文只能发一次。');
 a.equal(s.redactedSettings().receipts[0].method,'audit');
 acceptCallback(s,v,{items:[soon]},++now);a.equal(queue(),0);
 const next=await newCase();
 const withFile={...build(2),Attachments:[{Name:'reply.txt',ContentLength:4,DownloadToken:'file-1',ContentType:'text/plain'}]};
 acceptCallback(s,v,{items:[withFile]},++now);
 let calls=0;const download=async(url,opts)=>{
  a.equal(url,'https://api.brevo.com/v3/inbound/attachments/file-1');a.equal(opts.headers['api-key'],api);a.equal(opts.redirect,'error');
  return ++calls===1?new Response('',{status:503}):new Response('demo')
 };
 await processNext(s,{now:++now,request:download});a.equal(queue(),1);a.equal(next().messages.length,1);
 await processNext(s,{now:now+=6000,request:download});a.equal(queue(),0);a.equal(next().messages.length,2);
 a.equal(next().messages.at(-1).files.length,1);
 const rejected=await newCase();
 acceptCallback(s,v,{items:[{...build(),Attachments:[{Name:'test.txt',ContentLength:45000000,DownloadToken:'oversize'}]}]},now);
 await processNext(s,{now:++now});a.equal(rejected().messages.length,1);a.equal(s.redactedSettings().receipts[0].result,'files');
 const stale=build();acceptCallback(s,v,{items:[stale]},now+8*day);a.equal(queue(),0);
 s.tx(()=>stopInbox(s));a(!active());a(needsImap(s,s.setting(),cfg(),now));
 await newCase();a.equal(packet.replyTo.email,base.from);
 acceptCallback(s,v,{items:[bounced]},++now);a(!active());
 a.equal(s.get('PRAGMA quick_check').quick_check,'ok');
 console.log('PASS Brevo bearer auth, isolated MX, two-stage proof, one public reply address, recipient-specific markers, loop rejection, encrypted queue, multiple replies from the same staff mailbox, attachment limits and 163 rollback')
}finally{
 globalThis.fetch=realFetch;s.db.close();
 if(dirname(resolve(folder))===resolve(tmpdir())&&basename(folder).startsWith('mw-hook-'))rmSync(folder,{recursive:true,force:true})
}
