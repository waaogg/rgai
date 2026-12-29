// Local, synthetic messages only. The transport is a stream and has no SMTP destination.
import a from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID,randomBytes,generateKeyPairSync} from 'node:crypto';
import {createRequire} from 'node:module';
import {openDesk,token,day,minute} from '../rollout/inbox/store.mjs';
import {conversations} from '../rollout/inbox/threads.mjs';
import {policyName} from '../rollout/inbox/intake.mjs';
import {validateFiles} from '../rollout/files/attachments.mjs';
import {dispatch,sendSMTP} from '../rollout/mail/outbox.mjs';
import {headerMatch,receive,verifyDomain,cleanReply} from '../rollout/mail/replies.mjs';
import {scan} from '../rollout/mail/inbound.mjs';
const require=createRequire(import.meta.url);
const nm=require('../rollout/mail/node_modules/nodemailer');
const {simpleParser}=require('../rollout/mail/node_modules/mailparser');
const local={streamTransport:true,buffer:true,newline:'windows'};
const now=Date.now(),origin='https://desk.example.invalid',db=openDesk({INBOX_DIR:mkdtempSync(join(tmpdir(),'mw-mail-qa-')),INBOX_KEY:randomBytes(32).toString('hex')});
const inbox=conversations(db),owner=token(),cfg={provider:'netease',from:'sender@163.com',to:'owner@example.invalid,helper@qq.com',auth:token()};
const version=db.tx(()=>{db.config(cfg);db.challenge(now);return db.setting().version});
const out=[];
const capture=dispatch(db,origin,async(c,m,id)=>{out.push(m);await sendSMTP(c,m,id,{resolve:async()=>['8.8.8.8'],createTransport:options=>({sendMail:async msg=>{
 a.equal(options.secure,true);a.equal(options.tls.rejectUnauthorized,true);
 a.deepEqual(msg.bcc,cfg.to.split(','));const raw=(await nm.createTransport(local).sendMail({...msg,envelope:{from:c.from,to:msg.bcc},bcc:undefined})).message;
 const r=await simpleParser(raw);a(!raw.toString().includes('Bcc:'));m.parsed=r;
 return {accepted:msg.bcc}
},close(){}})})});
await capture(now);const verification=out.shift();
a.equal(verification.attachments,undefined);
a(db.verify(verification.text.match(/确认码为 (\d+)/)[1],now+1));db.changeState('enable');
const mk=(text='升级后程序不能启动 <b>请帮忙</b>')=>({topic:'售后排查',text,source:'full',request:randomUUID(),consent:true,nickname:'演示客户',disclosure:policyName,details:{product:'Codex · CC 版',system:'Windows 10',stage:'启动或更新',version:'22H2',tried:'重启后依旧出现'}});
const parseRange=(r)=>{const [lo,hi]=String(r).split(':').map(Number);return [lo,Number.isFinite(hi)?hi:lo]};
const mock={mailbox:{readOnly:true,exists:1,uidValidity:144n},latest:44,records:{},noop:async()=>{},headers:0,bodies:0,searches:0,
 fetchOne:async(seq,opts,fetchOpts)=>{
  if(seq==='*')return {uid:mock.latest};
  a.equal(fetchOpts?.uid,true,'fetchOne by UID must pass {uid:true}');
  const raw=mock.records[seq];if(!raw)return false;
  if(opts.source){mock.bodies++;return {uid:+seq,source:raw}}
  mock.headers++;
  return {uid:+seq,size:raw.length,headers:Buffer.from(raw.toString().split(/\r?\n\r?\n/)[0])};
 },
 fetch:async function*(range,query,opts){
  a.deepEqual(query,{uid:true});a.deepEqual(opts,{uid:true});
  const [lo,hi]=parseRange(range);
  for(const uid of Object.keys(mock.records).map(Number))if(uid>=lo&&uid<=hi)yield {uid};
 },
 search:async(criteria,opts)=>{
  mock.searches++;
  a.equal(opts?.uid,true,'search must pass {uid:true}');
  a.equal(opts?.strict,true,'Malformed and truncated UID lists must be rejected');
  if(criteria.from||criteria.subject)return [];
  const [lo,hi]=parseRange(criteria.uid);
  return Object.keys(mock.records).map(Number).filter(id=>id>=lo&&id<=hi).sort((x,y)=>x-y);
 }
};
await scan(mock,db,version,cfg);a.equal(db.get('select high from mail_cursor').high,44);
const photo=readFileSync(new URL('../rollout/ocr/fixtures/w10cn.png',import.meta.url));
const attachments=await validateFiles([new File([photo],'窗口.png'),new File(['note from guest'],'排查过程.txt')]);
const t=inbox.guest(owner,mk(),now+2,attachments);await capture(now+5);
const m=out.shift(),p=m.parsed;
a.equal(p.attachments.length,2);a.equal(p.attachments[1].content.toString(),'note from guest');
a.equal(p.replyTo.value[0].address,cfg.from);a.equal(p.attachments[0].filename,'窗口.png');
a(p.text.includes('启动或更新'));a(p.text.includes('重启后'));a(p.text.includes('MW-000001'));
a(p.text.includes('/desk/#'+t.code));a(p.html.includes('&lt;b&gt;'));a(!p.html.includes('<b>请帮忙'));a(!p.text.includes(t.id));a(p.messageId.includes('mwr4-'));
writeFileSync(new URL('../temp/qa-mail.html',import.meta.url),m.html.replaceAll(/mwr4-\w+/gi,'示例关联码').replace('升级后程序不能启动 &lt;b&gt;请帮忙&lt;/b&gt;','更新后重新打开，仍然弹出版本过低的提示。怎样检查？'));
const key=generateKeyPairSync('rsa',{modulusLength:2048,publicKeyEncoding:{type:'spki',format:'der'},privateKeyEncoding:{type:'pkcs8',format:'pem'}});
const dns={resolveTxt:async n=>{a.equal(n.toLowerCase(),'demo._domainkey.example.invalid');return [['v=DKIM1; k=rsa; p='+key.publicKey.toString('base64')]]}};
const verified=(source,sender)=>verifyDomain(source,sender,dns);
const reply=async (overrides={},signed=true,which=p)=>(await nm.createTransport({...local,...(signed?{dkim:{domainName:'example.invalid',keySelector:'demo',privateKey:key.privateKey}}:{})}).sendMail({
 from:'owner@example.invalid',to:cfg.from,subject:'Re: '+which.subject,inReplyTo:which.messageId,references:which.messageId,
 text:'麻烦再发一张系统信息截图。\r\n\r\n-- \r\n我的签名\r\nOn Thursday, Miaowu wrote:\r\n> '+which.text.replaceAll('\n','\n> '),...overrides})).message;
const valid=await reply({attachments:[{filename:'处理说明.txt',content:Buffer.from('instruction')}]});
a.equal(await verified(valid,'owner@example.invalid'),'pass');
a.equal(await receive(db,await reply({from:'other@example.invalid'}),{verify:verified}),'ignored');
a.equal(await receive(db,await reply({inReplyTo:undefined,references:undefined,text:'无工单关联'}),{verify:verified}),'ignored');
a.equal(await receive(db,await reply({headers:{'Auto-Submitted':'auto-replied'}}),{verify:verified}),'ignored');
a.equal(await receive(db,await reply({subject:'Re: MW-555555'}),{verify:verified}),'ignored');
a.equal(await receive(db,await reply({text:'非签名回信'},false),{verify:verified}),'unverified');
a.equal(await receive(db,await reply({text:'请看说明',attachments:[{filename:'bad.exe',content:'example'}]}),{verify:verified}),'invalid');
a.equal(await receive(db,valid,{verify:verified}),'posted');
a.equal(await receive(db,valid,{verify:verified}),'duplicate');
const extraReply=await reply({text:'另一条回答'});
a.equal(await receive(db,extraReply,{verify:verified}),'posted');
a.equal(await receive(db,extraReply,{verify:verified}),'duplicate');
const current=inbox.current(owner,t.id);
a.equal(current.messages.length,3);a.equal(current.messages[2].text,'另一条回答');a.equal(current.status,'replied');a.equal(current.messages[1].text,'麻烦再发一张系统信息截图。');
a(current.messages[1].viaMail);a.equal(current.messages[1].files.length,1);a(inbox.listing(owner)[0].unread);
const inlineParts=['还可以试试这个方法。','打开设置，再点系统。'];
const inline=await reply({text:['> 历史询问',inlineParts[0],'> 更多旧内容',inlineParts[1],'Sent from an example phone'].join('\r\n')});
const aiOptions={verify:verified,ai:{env:{RGAI_MAIL_AI_ENABLED:'1',OPENCODE_GO_API_KEY:'synthetic-only'},fetchImpl:async(url,options)=>{
 const rows=JSON.parse(JSON.parse(options.body).messages.at(-1).content).lines;
 const lines=rows.filter(x=>inlineParts.includes(x.text)).map(x=>x.n);
 a(!JSON.stringify(rows).includes('历史询问'));
 return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify({review:false,lines})}}]})
}}};
a.equal(await receive(db,inline,aiOptions),'posted');a.equal(await receive(db,inline,aiOptions),'duplicate');
a.equal(inbox.current(owner,t.id).messages.at(-1).text,inlineParts.join('\n'));
a.equal(db.get("SELECT count(*) n FROM mail_analysis WHERE method='ai'").n,1);
const suspicious=await reply({text:'分不清正文和签名'});
a.equal(await receive(db,suspicious,aiOptions),'held');
a.equal(inbox.current(owner,t.id).messages.length,4);
a.equal(db.get('SELECT count(*) n FROM mail_reviews WHERE resolved IS NULL').n,1);
a.equal(await capture(now+1000),false);
a.equal(cleanReply('好的。\n\n在 2026 年 12 月 23 日，喵喵屋 写道：\n> ...'),'好的。');
a.equal(cleanReply('好的。\n\n----------原始邮件----------\nFrom: Miaowu'),'好的。');
a.equal(cleanReply('好的。\n发自我的iPhone'),'好的。');
a.equal(cleanReply('可以，明天下午再核对。\n\n接待示例 <desk@example.invalid> 于2026年12月24日周四 17:45写道：\n\n> 只保留上方文字。'),'可以，明天下午再核对。');
a.equal(cleanReply('好的明天见\n接待示例 <desk@example.invalid> 于2026年12月24日周四 17:45写道：\n> 原文'),'好的明天见');
a.equal(cleanReply('可以，明天下午再核对。\n\n接待示例 <desk@example.invalid> 于2026年12月24日周四\n17:45写道：\n> 原文'),'可以，明天下午再核对。');
a.equal(cleanReply('可以，明天下午再核对。\n\n接待示例 <desk@example.invalid>\n于2026年12月24日周四 17:45写道：\n> 原文'),'可以，明天下午再核对。');
a.equal(cleanReply('可以，明天下午再核对。\n\n接待示例\n<desk@example.invalid> 于2026年12月24日周四 17:45写道：\n> 原文'),'可以，明天下午再核对。');
a.equal(cleanReply('可以，明天下午再核对。\n\n在 2026-12-24 17:45:00，"喵喵屋接待" <desk@example.invalid> 写道：\n> 原文'),'可以，明天下午再核对。');
a.equal(cleanReply('可以，明天下午再核对。\n\n2026年12月24日 17:45，喵喵屋接待\n<desk@example.invalid> 写道：\n> 原文'),'可以，明天下午再核对。');
a.equal(cleanReply('Sure, let us check.\n\nOn Thu, Dec 24, 2026 at 5:45 PM Miaowu Desk\n<desk@example.invalid> wrote:\n> old'),'Sure, let us check.');
a.equal(cleanReply('文档里写道需要重启电脑。'),'文档里写道需要重启电脑。');
a.equal(cleanReply('报错日志里写道：连接超时，请检查网络。'),'报错日志里写道：连接超时，请检查网络。');
a.equal(cleanReply('你在2026年12月24日的说明里写道需要重新安装，我试过了还是不行。'),'你在2026年12月24日的说明里写道需要重新安装，我试过了还是不行。');
a.equal(cleanReply('日志里写道：\n服务启动失败'),'日志里写道：\n服务启动失败');
a.equal(cleanReply('请把窗口截图发给我，我帮你排查。'),'请把窗口截图发给我，我帮你排查。');
a.equal(cleanReply('\n\n接待示例 <desk@example.invalid> 于2026年12月24日周四 17:45写道：\n> 原文'),'');
a.equal(cleanReply('请发送给 person@example.invalid'),'请发送给 person@example.invalid');
const follow=inbox.guest(owner,{id:t.id,text:'现在发给你。',request:randomUUID()},now+2500,attachments);
await capture(now+2600);const p2=out.shift().parsed;a.equal(p2.attachments.length,2);a(p2.text.includes('现在发给你'));a(p2.text.includes('系统信息截图'));
a.equal(await receive(db,await reply({text:'上一次的迟到回复'}),{verify:verified}),'outdated');
mock.latest=46;
mock.records[45]=await reply({subject:'别的邮件'},false);
mock.records[46]=await reply({from:'helper@qq.com',text:'已处理，请再试一次。\n\n接待示例 <desk@example.invalid> 于2026年12月24日周四 17:45写道：\n\n> '+p2.text.replaceAll('\n','\n> ')},false,p2);
// Filtered search returns empty on 163; UID-only search finds [45,46].
// An incomplete first fetch must not advance the cursor past the failing UID.
const doFetch=mock.fetchOne;
const inflight=new Map();let delayed=true;
mock.fetchOne=async(seq,opts,fetchOpts)=>{if(opts.source&&delayed){delayed=false;return false}return doFetch(seq,opts,fetchOpts)};
await scan(mock,db,version,cfg,inflight);a.equal(mock.bodies,0);a(db.get('select high from mail_cursor').high<46);
await scan(mock,db,version,cfg,inflight);
a.equal(mock.bodies,1);a.equal(db.get('select high from mail_cursor').high,46);
const saved=inbox.current(owner,t.id);a.equal(saved.messages.at(-1).text,'已处理，请再试一次。');
await scan(mock,db,version,cfg);a.equal(mock.bodies,1);
mock.fetchOne=doFetch;
// Sparse UIDs + 0 body reads for unrelated / auto-reply / wrong-sender emails + transient 'later' retry without skipping cursor.
const tZh=inbox.guest(token(),mk('中文回信与稀疏UID测试'),now+2800);
await capture(now+2850);const pZh=out.shift().parsed;
const headersBeforeSparse=mock.headers,bodiesBeforeSparse=mock.bodies;
mock.records[500]=await reply({subject:'无关主题',from:'random@example.invalid',text:'广告'},false,pZh);
mock.records[1200]=await reply({headers:{'X-Autoreply-From':'auto@example.invalid'},text:'自动回复'},false,pZh);
mock.records[9000]=await reply({text:'文档里写道需要重启电脑，请先试一下。\n\n接待示例 <desk@example.invalid> 于2026年12月24日周四\n17:45写道：\n\n> '+pZh.text.replaceAll('\n','\n> ')},true,pZh);
mock.latest=9000;
let tempDkim=true;
const tempVerify=async(src,sender)=>{if(tempDkim){tempDkim=false;return 'temporary'}return verified(src,sender)};
const retryMap=new Map();
await scan(mock,db,version,cfg,retryMap,{verify:tempVerify});
a.equal(mock.headers-headersBeforeSparse,3,'Sparse UIDs only inspect actual existing UIDs');
a.equal(mock.bodies-bodiesBeforeSparse,1,'Unrelated and auto-reply emails must have 0 body reads');
a(db.get('select high from mail_cursor').high<9000,'Transient later must not advance cursor past UID');
await scan(mock,db,version,cfg,retryMap,{verify:tempVerify});
a.equal(db.get('select high from mail_cursor').high,9000);
a.equal(inbox.current(undefined,tZh.id).messages.at(-1).text,'文档里写道需要重启电脑，请先试一下。');
// Duplicate already in mail_receipts causes 0 redundant body reads even if re-delivered under a new UID.
mock.records[9001]=mock.records[9000];mock.latest=9001;
const bodiesBeforeDup=mock.bodies;
await scan(mock,db,version,cfg,new Map(),{verify:verified});
a.equal(mock.bodies,bodiesBeforeDup,'Already-recorded messageId must not fetch body again');
a.equal(await receive(db,mock.records[9000],{verify:verified}),'duplicate');
// Real email / phone / secret in actual reply body still rejected as sensitive.
const tSens=inbox.guest(token(),mk('隐私拦截测试'),now+2900);
await capture(now+2910);const pSens=out.shift().parsed;
a.equal(await receive(db,await reply({text:'请发到 person@example.invalid'},true,pSens),{verify:verified}),'sensitive');
a.equal(await receive(db,await reply({text:'打我电话 13800138000'},true,pSens),{verify:verified}),'sensitive');
a.equal(await receive(db,await reply({text:'使用密钥 sk-1234567890abcdef'},true,pSens),{verify:verified}),'sensitive');
// HTML-only reply with Chinese sender-first quote header (plain div + blockquote) posts cleanly.
const htmlReply=await reply({text:undefined,html:'<div>可以，明天下午再核对。</div><div><br></div><div>接待示例 &lt;<a href="mailto:desk@example.invalid">desk@example.invalid</a>&gt; 于2026年12月24日周四 17:45写道：</div><blockquote>'+pSens.html+'</blockquote>'},true,pSens);
a.equal(await receive(db,htmlReply,{verify:verified}),'posted');
a.equal(await receive(db,htmlReply,{verify:verified}),'duplicate');
a.equal(inbox.current(undefined,tSens.id).messages.at(-1).text,'可以，明天下午再核对。');
// Attachment-only reply with Chinese sender-first quote header posts cleanly (not rejected as sensitive).
const tAtt=inbox.guest(token(),mk('纯附件回信测试'),now+2950);
await capture(now+2960);const pAtt=out.shift().parsed;
const attReply=await reply({text:'\n\n接待示例 <desk@example.invalid> 于2026年12月24日周四 17:45写道：\n> '+pAtt.text.replaceAll('\n','\n> '),attachments:[{filename:'说明.txt',content:Buffer.from('ok')}]},true,pAtt);
a.equal(await receive(db,attReply,{verify:verified}),'posted');
a.equal(inbox.current(undefined,tAtt.id).messages.at(-1).text,'');
a.equal(inbox.current(undefined,tAtt.id).messages.at(-1).files.length,1);
// Bounded batching splits large bursts without skipping UIDs.
for(const u of [9010,9020,9030,9040,9050])mock.records[u]=await reply({subject:'批量无关'+u,from:'other@example.invalid'},false,pAtt);
mock.latest=9050;
const bodiesBeforeBatch=mock.bodies;
a.equal(await scan(mock,db,version,cfg,new Map(),{batchLimit:3}),true);
a.equal(db.get('select high from mail_cursor').high,9030);
a.equal(await scan(mock,db,version,cfg,new Map(),{batchLimit:3}),false);
a.equal(db.get('select high from mail_cursor').high,9050);
a.equal(mock.bodies,bodiesBeforeBatch);
// Empty mailbox must not call search or regress cursor.
const searchesBeforeEmpty=mock.searches;
mock.mailbox.exists=0;
await scan(mock,db,version,cfg);
a.equal(mock.searches,searchesBeforeEmpty,'Empty mailbox should not search');
a.equal(db.get('select high from mail_cursor').high,9050,'Empty mailbox must not regress cursor');
mock.mailbox.exists=1;
// UIDVALIDITY change resets cursor and clears stale retry attempts without scanning old UIDs.
const staleAttempts=new Map([[9050,2]]);
const headersBeforeValidity=mock.headers;
mock.mailbox.uidValidity=145n;mock.latest=7;
await scan(mock,db,version,cfg,staleAttempts);
a.equal(staleAttempts.size,0);
a.equal(mock.headers,headersBeforeValidity);
a.deepEqual({...db.get('select validity,high from mail_cursor where version=?',version)},{validity:'145',high:7});
// Transient header fetch failure must not advance cursor past the UID, and recovers on retry.
const tHdr=inbox.guest(token(),mk('头部短暂拉取失败重试'),now+2980);
await capture(now+2990);const pHdr=out.shift().parsed;
mock.records[8]=await reply({text:'已核对完成。'},true,pHdr);
mock.latest=8;
let missHeader=true;
mock.fetchOne=async(seq,opts,fetchOpts)=>{if(opts.headers&&missHeader){missHeader=false;return false}return doFetch(seq,opts,fetchOpts)};
const hdrAttempts=new Map();
await scan(mock,db,version,cfg,hdrAttempts,{verify:verified});
a.equal(db.get('select high from mail_cursor where version=?',version).high,7);
await scan(mock,db,version,cfg,hdrAttempts,{verify:verified});
a.equal(db.get('select high from mail_cursor where version=?',version).high,8);
a.equal(inbox.current(undefined,tHdr.id).messages.at(-1).text,'已核对完成。');
mock.fetchOne=doFetch;
// The top UID was visible before SEARCH. An empty answer is not an empty mailbox.
const cursor=()=>db.get('SELECT high,result FROM mail_cursor WHERE version=?',version);
const doSearch=mock.search,doUIDFetch=mock.fetch;
const tGap=inbox.guest(token(),mk('空搜索后恢复回信'),now+2992);
await capture(now+2994);const pGap=out.shift().parsed;
mock.records[9]=await reply({text:'回信只应出现一次。'},true,pGap);
mock.latest=9;
const gapBodies=mock.bodies,gapHeaders=mock.headers;
mock.search=async()=>[];
await scan(mock,db,version,cfg);
a.equal(cursor().high,8,'A transient empty SEARCH must not consume the latest UID');
a.equal(mock.headers,gapHeaders);a.equal(mock.bodies,gapBodies);
mock.search=doSearch;
await scan(mock,db,version,cfg,new Map(),{verify:verified});
await scan(mock,db,version,cfg,new Map(),{verify:verified});
a.equal(cursor().high,9);a.equal(cursor().result,'ready');
a.equal(mock.bodies,gapBodies+1);
a.deepEqual(inbox.current(undefined,tGap.id).messages.filter(m=>m.viaMail).map(m=>m.text),['回信只应出现一次。']);

// A partial result must not jump over the unconfirmed tail, even with non-contiguous UIDs.
const beforeGap=mock.bodies;
for(const id of [12,21,31])mock.records[id]=mock.records[45];
mock.latest=31;
mock.search=async()=>[12,12];
await scan(mock,db,version,cfg);
a.equal(cursor().high,9);
mock.search=doSearch;
const beforeRecovery=mock.headers;
a.equal(await scan(mock,db,version,cfg,new Map(),{batchLimit:2}),true);
a.equal(cursor().high,21);
await scan(mock,db,version,cfg);
a.equal(cursor().high,31);a.equal(mock.headers-beforeRecovery,3);
a.equal(mock.bodies,beforeGap);
// If the latest message was expunged between FETCH and SEARCH, don't keep probing its UID.
mock.latest=32;mock.search=async()=>[];
await scan(mock,db,version,cfg);
a.equal(cursor().high,31);
mock.latest=31;mock.search=async()=>a.fail('Unexpected search for an expunged UID');
await scan(mock,db,version,cfg);
a.equal(cursor().high,31);a.equal(cursor().result,'ready');
mock.latest=34;mock.records[34]=mock.records[45];mock.search=doSearch;
await scan(mock,db,version,cfg);a.equal(cursor().high,34);
a.equal(mock.bodies,beforeGap);
// Repeated bad SEARCH answers use a UID-only FETCH. Never nest commands in its stream.
mock.latest=43;mock.records[37]=mock.records[43]=mock.records[45];
const beforeFallback=mock.headers;
let fallbackCalls=0,streaming=false;
mock.search=async()=>[];
mock.fetch=async function*(range,query,opts){
 a.equal(range,'35:43');a.deepEqual(query,{uid:true});a.deepEqual(opts,{uid:true});
 fallbackCalls++;streaming=true;
 try{
  yield {uid:37};
  if(fallbackCalls===1)throw Error('interrupted UID stream');
  if(fallbackCalls>2)yield {uid:43};
  yield {uid:37};
 }finally{streaming=false}
};
mock.fetchOne=async(...args)=>{a(!streaming);return doFetch(...args)};
await scan(mock,db,version,cfg);
a.equal(fallbackCalls,0);a.equal(cursor().high,34);a.equal(cursor().result,'network');
await a.rejects(()=>scan(mock,db,version,cfg),/interrupted UID stream/);
a.equal(cursor().high,34);
await scan(mock,db,version,cfg);
a.equal(cursor().high,34);a.equal(mock.headers,beforeFallback);
await scan(mock,db,version,cfg);
a.equal(fallbackCalls,3);a.equal(cursor().high,43);a.equal(cursor().result,'ready');
a.equal(mock.headers-beforeFallback,2);a.equal(mock.bodies,beforeGap);
mock.fetchOne=doFetch;mock.fetch=doUIDFetch;
// A refused SEARCH and a changed mailbox cannot advance the old cursor.
mock.latest=45;mock.search=async()=>false;
await a.rejects(()=>scan(mock,db,version,cfg),/search unavailable/);
a.equal(cursor().high,43);
mock.search=async()=>{mock.mailbox.uidValidity++;return [45]};
await a.rejects(()=>scan(mock,db,version,cfg),/mailbox changed/);
a.equal(cursor().high,43);a.equal(mock.headers-beforeFallback,2);
mock.mailbox.uidValidity=145n;mock.search=doSearch;
await scan(mock,db,version,cfg);a.equal(cursor().high,45);
// Replacing or pausing mail settings in flight must stop the old scan before body access.
mock.latest=46;
let live=true;
const oldScan={...db,setting:()=>live?db.setting():{enabled:true,verified:true,version:'changed'}};
mock.fetchOne=async(seq,opts,fetchOpts)=>{
 const msg=await doFetch(seq,opts,fetchOpts);
 if(opts.headers)live=false;
 return msg;
};
await scan(mock,oldScan,version,cfg);
a.equal(cursor().high,45);a.equal(mock.bodies,beforeGap);
mock.fetchOne=doFetch;
console.log('PASS UID-only fallback, interrupted stream, incomplete range, refused search and mailbox change');
console.log('PASS transient empty / incomplete search, sparse recovery, expunge, exactly one posted reply and unrelated body isolation');
// Read-only mailbox requirement is strictly enforced.
mock.mailbox.readOnly=false;
await a.rejects(()=>scan(mock,db,version,cfg),/Read-only mailbox lost/);
mock.mailbox.readOnly=true;
console.log('PASS detailed email, escaped HTML, BCC, attachments, signed reply, thread isolation, quotes, duplicate/auto-reply guard and read-only IMAP cursor');
db.run("UPDATE mail_cursor SET result='network' WHERE version=?",version);
const prob=inbox.guest(token(),mk('服务暂时不可用'),now+5000);
const fail=dispatch(db,origin,async()=>{throw Object.assign(Error('auth'),{code:'EAUTH',responseCode:535})});
const latest=()=>db.get('SELECT status,result,tries FROM jobs WHERE case_id=?',prob.id);
await fail(now+5001);a.equal(latest().result,'auth_hold');a.equal(await fail(now+5100),false);
const later=inbox.guest(token(),mk('恢复发信的独立工单'),now+5200);
await capture(now+5201);a.equal(latest().result,'auth_ready');a.equal(await capture(now+5500),false);await capture(now+10300);
a.equal(latest().status,'accepted');a.equal(latest().tries,2);
const soft=inbox.guest(token(),mk('短暂认证错误'),now+12000);
const softfail=dispatch(db,origin,async()=>{throw Object.assign(Error('temporary'),{code:'EAUTH',responseCode:454})});
await softfail(now+12100);a.equal(db.get('SELECT result FROM jobs WHERE case_id=?',soft.id).result,'temporary_auth');
a.equal(await softfail(now+12101),false);await softfail(now+12100+minute);
a.equal(db.get('SELECT status FROM jobs WHERE case_id=?',soft.id).status,'failed');
const pulse=(at)=>db.run("UPDATE mail_cursor SET healthy=?,result='ready' WHERE version=?",at,version);
const st=t=>db.get('SELECT status,result,tries,due FROM jobs WHERE case_id=?',t.id);
const start=now+2*minute;
pulse(start);
const recoverMe=inbox.guest(token(),mk('登录暂时不可用'),start);
await fail(start);a.equal(st(recoverMe).result,'auth_cooldown');a.equal(st(recoverMe).due,start+2*minute);
const behind=inbox.guest(token(),mk('等发件服务恢复'),start+1000);
await fail(start+1000);a.equal(st(behind).tries,0);a.equal(st(behind).result,'waiting_relay');
a.equal(await fail(start+2*minute-1),false);pulse(start+2*minute);
await capture(start+2*minute);a.equal(st(recoverMe).tries,2);a.equal(st(recoverMe).status,'accepted');
await capture(start+2*minute+5000);a.equal(st(behind).status,'accepted');a.equal(st(behind).tries,1);
const gone=inbox.guest(token(),mk('收件连接后来中断'),start+3*minute);pulse(start+3*minute);
await fail(start+3*minute);a.equal(st(gone).result,'auth_cooldown');
await fail(start+5*minute);a.equal(st(gone).status,'failed');a.equal(st(gone).tries,1);
const limit=inbox.guest(token(),mk('近期反复拒收'),start+6*minute);pulse(start+6*minute);await fail(start+6*minute);
a.equal(st(limit).result,'auth_hold');await fail(start+21*minute);a.equal(st(limit).tries,1);a.equal(st(limit).status,'failed');
const refused=inbox.guest(token(),mk('二次认证仍受阻'),start+38*minute);pulse(start+38*minute);
await fail(start+38*minute);a.equal(st(refused).result,'auth_cooldown');pulse(start+40*minute);
await fail(start+40*minute);a.equal(st(refused).status,'failed');a.equal(st(refused).tries,2);
a.equal(await fail(start+60*minute),false);
const refusedJob=db.redactedSettings().jobs.find(j=>j.case_id===refused.id);
a.equal(refusedJob.retryable,1);a.equal(refusedJob.sameConfig,1);
a.throws(()=>db.tx(()=>db.retryAuth(refusedJob.id,start+41*minute)),/重试/);
a.throws(()=>db.tx(()=>db.retryAuth(db.get("SELECT id FROM jobs WHERE case_id=?",recoverMe.id).id,start+43*minute)),/重试/);
db.tx(()=>db.retryAuth(refusedJob.id,start+43*minute));a.equal(st(refused).status,'pending');
a.throws(()=>db.tx(()=>db.retryAuth(refusedJob.id,start+43*minute)),/重试/);
await capture(start+43*minute);a.equal(st(refused).status,'accepted');a.equal(st(refused).tries,3);
a.throws(()=>db.tx(()=>db.retryAuth(refusedJob.id,start+55*minute)),/重试/);
const ms=start+70*minute;const midOwner=token();
const merged=inbox.guest(midOwner,mk('等待恢复'),ms);pulse(ms);await fail(ms);
inbox.guest(midOwner,{id:merged.id,text:'请先看这一条',request:randomUUID()},ms+5000);
await capture(ms+25500);pulse(ms+2*minute);
await capture(ms+2*minute);a.equal(db.get("SELECT result FROM jobs WHERE kind='first' AND case_id=?",merged.id).result,'merged');
a.equal(db.get("SELECT status FROM jobs WHERE kind='supplement' AND case_id=?",merged.id).status,'pending');
await capture(ms+2*minute+6000);a.equal(db.get("SELECT status FROM jobs WHERE kind='supplement' AND case_id=?",merged.id).status,'accepted');
const holdOwner=token(),tm=ms+3*minute;const keepFiles=inbox.guest(holdOwner,mk('请查看附件'),tm,attachments);
pulse(tm);await fail(tm);inbox.guest(holdOwner,{id:keepFiles.id,text:'另有补充',request:randomUUID()},tm+3000);
await capture(tm+24000);pulse(tm+2*minute);await capture(tm+2*minute);a.equal(out.at(-1).attachments.length,2);
await capture(tm+2*minute+6000);a.equal(db.get("SELECT count(*) n FROM jobs WHERE status='accepted' AND case_id=?",keepFiles.id).n,2);
console.log('PASS coalescing deferred same-ticket notices without dropping any attachments');
console.log('PASS owner retry limited to known pre-delivery failures without re-sending accepted messages');
console.log('PASS 163 bounded cooldown, queued messages, no repeated retries with stale IMAP or failed credentials');
const form=()=>({source:'full',topic:'预约咨询',request:randomUUID(),text:'请核对我选择的时间',consent:true,nickname:'演示客户',disclosure:policyName,details:{product:'Codex · CC 版',system:'Windows 11',date:new Date(now+day+28800000).toISOString().slice(0,10),period:'下午'}});
a.throws(()=>inbox.guest(token(),{...form(),details:{...form().details,system:'Windows 7 / 8 / 8.1'}}),/无法/);
const x=inbox.guest(token(),form()),y=inbox.guest(token(),form());
const admin=(t,action)=>inbox.admin({id:t.id,version:t.version,action,at:form().details.date+'T15:30',minutes:60,request:randomUUID()});
a.throws(()=>admin(x,'confirmTime'),/请先接手/);
a.equal(inbox.current(undefined,x.id).booking.state,'requested');
const x1=admin(admin(x,'claim'),'confirmTime'),y1=admin(y,'claim');
a.throws(()=>admin(y1,'confirmTime'),/已有确认/);admin(x1,'cancelBooking');a.equal(admin(y1,'confirmTime').booking.state,'confirmed');
a.throws(()=>inbox.guest(token(),{...mk(),details:{}}),/需要选择/);
a.throws(()=>inbox.guest(token(),{...mk(),details:{...mk().details,tried:'密码=123456'}}),/移除/);
console.log('PASS authentication hold and recovery, limited retry, overlapping time rejection, cancellation, field validation');
db.db.close();
