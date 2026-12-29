import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {mkdtempSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {runInNewContext} from 'node:vm';
import {openDesk} from '../rollout/inbox/store.mjs';
import {prices,policyName} from '../rollout/inbox/intake.mjs';
import {conversations} from '../rollout/inbox/threads.mjs';
import {composeTicket} from '../rollout/mail/ticket.mjs';
import {createAdvisor,model} from '../rollout/inbox/advisor.mjs';
import consult from '../rollout/rules/consult.js';

const session=randomUUID(),owner='fixture-visitor',ip='fixture-network',key='fixture-provider';
const data=(s,more={})=>({session,questions:Array.isArray(s)?s:[s],allowModel:true,...more});
const answer={intent:'device',answer:'可以先核对当前的安装权限。',handoff:false};
function fake(value=answer,finish='stop'){
 return Response.json({choices:[{finish_reason:finish,message:{content:typeof value==='string'?value:JSON.stringify(value),reasoning_content:'never forward'}}]});
}
function setup(t,impl=async()=>fake(),options={}){
 const path=mkdtempSync(join(tmpdir(),'mw-ai-test-'));
 const store=openDesk({INBOX_DIR:path,INBOX_KEY:randomBytes(32).toString('hex')});
 t.after(()=>{store.db.close();rmSync(path,{recursive:true,force:true})});
 const calls=[];
 const api=createAdvisor(store,{env:{RGAI_AI_ENABLED:'1',OPENCODE_GO_API_KEY:key},fetchImpl:(...args)=>{calls.push(args);return impl(...args)},...options});
 return {store,calls,ask:(body,id=owner,from=ip,signal)=>api.ask(id,from,body,signal)};
}
const win={sys:'win',win:'11',arch:'x64'};
const plan=(s,hint=win)=>consult.analyze(Array.isArray(s)?s:[s],hint,prices,Date.parse('2026-12-31T11:00:00+08:00'));
test('One browser read across concurrent consumers, Mac ARM and emulated x86',async()=>{
 const code=readFileSync(new URL('../rollout/rules/rules.js',import.meta.url),'utf8');
 for(const [architecture,chip] of [['arm','apple'],['x86','']]){
  let n=0;
  const window={navigator:{userAgentData:{platform:'macOS',getHighEntropyValues:async keys=>{
   assert.deepEqual(Array.from(keys),['platformVersion','architecture','bitness']);n++;
   return {platformVersion:'15.3.1',architecture,bitness:'64'}
  }},userAgent:'Macintosh; Intel Mac OS X 10_15_7'}};
  runInNewContext(code,{window,setTimeout,clearTimeout});
  const [a,b]=await Promise.all([window.MiaoRules.detect(),window.MiaoRules.detect()]);
  assert.equal(b.mac,'15');assert.equal(a.chip,chip);a.sys='changed';
  assert.equal((await window.MiaoRules.detect()).sys,'mac');assert.equal(n,1);
 }
});
test('Visitor corrections override automatic hints. Unknown mobile devices stay unknown',()=>{
 assert.deepEqual(consult.hints({mobile:true,...win}),{});
 assert.deepEqual(consult.hints({...win,ua:'unnecessary',deviceId:123}),win);
 const a=plan(['我的电脑能装吗','换一台 Mac M3，macOS 14 能装 Claude Code CC 版吗？']);
 assert.equal(a.known.system,'Mac · M 系列');assert.equal(a.known.product,'Claude Code · CC 版');
 assert.equal(a.known.version,'macOS 14 · M3');assert(!a.known.version.includes('x64'));
 assert.equal(plan('给另一台电脑装').known.system,'');
 assert.equal(plan('Intel Mac macOS 12，Claude 官方版能装吗').blocked,true);
 assert.equal(plan('我要预约 Win7 安装').topic,'安装核对');
 assert.match(plan('Win 8.1 电脑能装吗').tip,/不支持/);
 assert.match(plan('Win10，明天预约安装').tip,/现场/);
 assert.match(plan('这台电脑能装吗').tip,/核对/);
 assert.equal(plan('我只有 Mac，能装吗',{}).known.system,'Mac 芯片不详');
 assert.equal(plan('我有 ChatGPT Plus 还要花多少钱').known.member,'ChatGPT 会员');
 assert.equal(plan('我没有会员').known.member,'没有会员');
 assert.match(plan('我写文章读资料，选哪款').tip,/网页版/);
 assert.match(plan('想做个人网页，入门版怎么收费').tip,/¥99.*¥129.*¥159.*¥199/);
});
test('Catalogue questions use the same service labels as booking, including corrections and restrictions',()=>{
 assert.equal(Object.keys(prices.items).length,16);
 for(const item of Object.values(prices.items)){
  const suggestion=plan(item.name+'怎么收费？');
  assert.equal(suggestion.known.product,item.label);
  assert.equal(suggestion.offer,item.id);
  if(item.bookable)assert.equal(plan('想预约明天上午'+item.name).kind,'booking');
 }
 assert.equal(plan('想写代码，选哪款？').offer,'code');
 assert.equal(plan('想做一份 PPT，怎么收费？').offer,'office');
 assert.equal(plan('共用一份 OpenCode Go 能接两款软件吗').offer,'pair');
 assert.equal(plan('想接一个 MCP 工具').offer,'mcp');
 assert.equal(plan('想接自己的 API').offer,'api');
 assert.equal(plan(['想学编程','改成合并Excel表格','明天下午预约']).known.product,prices.items.office.label);
 assert.equal(plan('办公实操和单机快装有什么区别').offer,'');
 assert.equal(plan('我想预约 Claude 一条龙').kind,'plan');
 assert.match(plan('Claude 一条龙多少钱').tip,/授权/);
 assert.equal(consult.consistent(plan('量大管饱'), '不限量'),false);
 assert.equal(plan('预约 12月29日上午 9点').offer,'');
 assert.equal(plan('有个 499 的问题').offer,'');
 assert.match(plan('单项服务有哪些').tip,/¥19.*¥39.*¥69/);
 assert.match(plan('高阶套餐怎么收费').tip,/¥499 起.*¥299/);
});
test('Single-use link requests go to staff with a precise decimal price and no appointment',async t=>{
 const item=prices.items['codex-otp'];
 assert.equal(item.label,'Codex 接验证码 · ¥9.9/次');
 assert.equal(item.bookable,false);
 assert.match(plan('单项服务有哪些').tip,/Codex 接验证码 ¥9\.9\/次/);
 assert.match(plan('入门套餐有哪些').tip,/单项服务（¥5\.99 起）/);
 for(const s of ['Codex接验证码多少钱','想预约 Codex 接验证码','能不能买 Codex 接码','9.9元那款','9.90 元','￥9.90']){
  const result=plan(s);
  assert.equal(result.topic,'选择和费用');
  assert.equal(result.known.product,item.label);
  assert.equal(result.staff,true);
  assert.match(result.tip,/¥9\.9\/次.*咨询客服购买/);
 }
 for(const s of ['9点9元','¥9.91','19.9元','19.99元','¥99.9','9.9点'])assert.equal(plan(s).offer,'',s);
 assert.equal(plan('99元').offer,'quick');
 assert.equal(plan('¥99.00').offer,'quick');
 const {ask,calls}=setup(t);
 const result=await ask(data('Codex 接验证码多少钱'));
 assert.equal(result.handoff,true);assert.equal(calls.length,0);
});
test('Appointment intent uses Beijing dates and never implies confirmation',()=>{
 const p=plan('我想预约明天下午安装 Codex CC 版');
 assert.equal(p.kind,'booking');assert.equal(p.known.date,'2027-01-01');
 assert.equal(p.known.period,'下午');assert.equal(p.known.product,'Codex · CC 版');
 assert.match(p.tip,/意向/);
 const b=plan('预约 1月2日 19:00-21:00 安装');assert.equal(b.known.date,'2027-01-02');assert.equal(b.known.period,'19:00-21:00');
 assert.equal(plan('预约后天晚上8点半').known.period,'20:30');
 assert.equal(plan('预约明天下午3：30 到 4：30').known.period,'15:30-16:30');
 assert.equal(plan('预约明天下午两点半').known.period,'14:30');
 assert.equal(plan('预约明天上午十一点15分').known.period,'11:15');
 const correction=plan('想预约明天下午三点，改成后天上午9点吧');
 assert.equal(correction.known.date,'2027-01-02');assert.equal(correction.known.period,'09:00');
 assert.equal(plan('预约2027年2月30日').known.date,undefined);
});
test('CC Switch and official account requirements never get mixed up',async t=>{
 const q='Mac M3，macOS 15，装 Claude Code CC 版前还需要检查什么？';
 const p=plan(q);
 assert.equal(p.key,'claude-cc');assert.match(p.tip,/CC Switch/);
 {
  const bad=setup(t,()=>fake({...answer,answer:'请核对 Claude 官网账号和可用额度。'}));
  const result=await bad.ask(data(q));
  assert.equal(result.source,'local');assert.match(result.tip,/CC Switch/);
 }
 const good=setup(t,()=>fake({...answer,answer:'可以提前确认需要桌面端还是命令行。'}));
 assert.equal((await good.ask(data(q))).source,'model');
 assert.equal(consult.consistent(plan('选择 Claude 官方原版'),'请配置 CC Switch。'),false);
 assert.match(plan('Codex CC 版登录失败').tip,/CC Switch/);
 assert.equal(plan('Claude Code CC 版需要官方账号吗？').key,'claude-cc');
 assert.equal(plan(['我在用 Codex CC','需要核对官方账户吗？']).key,'codex-cc');
 assert.equal(plan('Claude 官方原版和 CC 版有什么区别？').key,'');
 assert.match(plan('CC 版需要官方账号吗？').tip,/CC Switch/);
 const mixed=setup(t,()=>fake({...answer,answer:'请先核对官网账号。'}));
 for(const s of ['Claude Code CC 版需要官方账号吗？','CC 版要核对官方账号吗？']){
  const r=await mixed.ask(data(s));assert.equal(r.source,'local');assert.match(r.tip,/CC Switch/);
 }
});
test('Actual provider shape, private session, bounded non-persistent context',async t=>{
 const {store,ask,calls}=setup(t);
 const body=data(['我在 Windows 10 上能装吗','怎么核对版本号'],{device:win});
 const reply=await ask(body);
 assert.equal(reply.source,'model');assert.equal(reply.answer,answer.answer);
 assert(!JSON.stringify(reply).includes('never forward'));
 assert.match(reply.tip,/Windows 10/);
 await ask(body);await ask(body,'a different visitor');
 const [endpoint,options]=calls[0];
 assert.equal(endpoint,'https://opencode.ai/inference/go/openai/v1/chat/completions');
 assert.equal(options.redirect,'error');assert.equal(options.headers.Authorization,'Bearer '+key);
 const sessionAt=i=>calls[i][1].headers['x-opencode-session'];
 assert.equal(sessionAt(0),sessionAt(1));assert.notEqual(sessionAt(1),sessionAt(2));assert.notEqual(sessionAt(0),session);
 const payload=JSON.parse(options.body);
 assert.equal(payload.model,model);assert.equal(model,'deepseek-v4.1-flash');assert(!payload.tools);
 assert.equal(payload.messages.length,2);
 assert.deepEqual(JSON.parse(payload.messages[1].content),{previous:body.questions.slice(0,-1),question:body.questions.at(-1),device:'Windows 10 · x64'});
 for(const value of [owner,ip,session,key])assert(!options.body.includes(value));
 for(const table of ['cases','messages','jobs','requests','bookings','milestones','intake'])assert.equal(store.get('SELECT count(*) n FROM '+table).n,0);
 assert(!JSON.stringify(store.all('SELECT * FROM bucket')).includes('怎么核对'));
 await ask(data('这次安装费用怎么算？',{device:win}));
 const fees=JSON.parse(calls.at(-1)[1].body);
 assert.equal(JSON.parse(fees.messages[1].content).device,'');
 assert(!fees.messages[0].content.includes('winver'));
});
test('Reject unknown fields, oversize or private context before the provider',async t=>{
 const {ask,calls}=setup(t);
 for(const bad of [
  data('我的邮箱 me@example.invalid'),data('API key: dummy_private_value'),data('验证码是 １２３４５６'),
  data('手机 138 0000 0000'),data('微信号是 wx-abc123'),data('https://example.invalid/a'),
  data('a'.repeat(361)),data(''),data(['旧问题','微信：abcd1234','怎么装']),
  data('问题',{files:[]}),data('问题',{device:{...win,ip:'value'}}),data('问题',{device:{sys:'win',win:'made-up'}}),
  data('问题',{session:22}),data('问题',{allowModel:'true'}),data(['a','b','c','d','e'])
 ])await assert.rejects(ask(bad),e=>[400,422].includes(e.publicStatus),JSON.stringify(bad));
 assert.equal(calls.length,0);
});
test('Bypass provider for human requests, history, complaints and opt-out',async t=>{
 const {ask,calls}=setup(t);
 for(const s of ['请转人工','我要找客服','投诉','我要退款','要远程控制我的电脑','人工客服','查询工单进度','看回复','取消预约','MW-000098']){
  const result=await ask(data(s));assert(result.existing||result.handoff,s);assert.equal(result.source,'local')
 }
 assert.equal((await ask(data('怎么收费',{allowModel:false}))).reason,'disabled');assert.equal(calls.length,0);
 for(const env of [{},{RGAI_AI_ENABLED:'1'},{OPENCODE_GO_API_KEY:key},{RGAI_AI_ENABLED:'0',OPENCODE_GO_API_KEY:key}]){
  const s=setup(t,undefined,{env});assert.equal((await s.ask(data('怎么收费'))).source,'local');assert.equal(s.calls.length,0);
 }
});
test('Invalid output, dangerous advice, failures and timeout fail back to local advice',async t=>{
 const variants=[
  ()=>fake('not json'),()=>fake(answer,'length'),()=>fake({...answer,intent:'__proto__'}),
  ()=>fake({...answer,answer:'已为你提交工单'}),()=>fake({...answer,answer:'免费安装，保证成功'}),
  ()=>fake({...answer,answer:'请支付 50 元'}),()=>fake({...answer,answer:'请执行 powershell 脚本'}),
  ()=>fake({...answer,answer:'<img src=x>'}),()=>fake({...answer,answer:'请打开 https://invalid.local'}),
  ()=>fake({...answer,answer:'请关闭安全软件'}),()=>new Response('a'.repeat(70000)),
  ()=>{throw Error('raw provider error')},()=>new Response('raw provider error',{status:503})
 ];
 for(const impl of variants){
  const {ask}=setup(t,impl);
  const result=await ask(data('Win7 能装吗？'));
  assert.equal(result.source,'local');assert.match(result.tip,/不支持/);
  assert.equal(result.answer,'');assert(!JSON.stringify(result).includes('raw provider'));
 }
 const delay=(_url,{signal})=>new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>resolve(fake()),3000);
  signal.addEventListener('abort',()=>{clearTimeout(timer);reject(signal.reason)},{once:true});
 });
 const s=setup(t,delay,{timeout:20});
 const r=await s.ask(data('想了解费用'));assert.equal(r.reason,'unavailable');
 const c=new AbortController();const pending=s.ask(data('想了解费用'),owner,ip,c.signal);
 c.abort();assert.equal((await pending).source,'local');
});
test('Concurrency, per-visitor, IP, daily budget and cooldown apply before any new model call',async t=>{
 const sample=data('安装费用？');
 const a=setup(t);
 for(let i=0;i<8;i++)assert.equal((await a.ask(sample)).source,'model');
 assert.equal((await a.ask(sample)).reason,'busy');assert.equal(a.calls.length,8);
 for(let i=0;i<12;i++)await a.ask(sample,'visitor-'+i);
 assert.equal((await a.ask(sample,'second')).reason,'busy');assert.equal(a.calls.length,20);
 const b=setup(t,undefined,{env:{RGAI_AI_ENABLED:'1',OPENCODE_GO_API_KEY:key,RGAI_AI_DAILY_LIMIT:'1'}});
 await b.ask(sample);assert.equal((await b.ask(sample,'other','another')).reason,'busy');assert.equal(b.calls.length,1);
 const c=setup(t,()=>new Response('',{status:429}));
 assert.equal((await c.ask(sample)).reason,'unavailable');assert.equal((await c.ask(sample)).reason,'busy');assert.equal(c.calls.length,1);
 let finish;const stalled=new Promise(resolve=>{finish=resolve});
 const d=setup(t,async()=>{await stalled;return fake()});
 const pending=Array.from({length:4},()=>d.ask(sample));
 assert.equal((await d.ask(sample)).reason,'busy');finish();await Promise.all(pending);
 assert.equal((await d.ask(sample)).source,'model');
});
test('Ticket creation, consent, idempotence, routing label and a single notification',t=>{
 const {store}=setup(t),box=conversations(store);
 const entry={topic:'售后排查',consent:true,fromAdvisor:true,source:'full',nickname:'演示客户',disclosure:policyName,request:randomUUID(),
  details:{stage:'登录或授权',system:'Mac · M 系列',product:'Claude Code · CC 版'},text:'已遮挡的报错原文'};
 for(const fields of [{consent:false},{disclosure:''},{fromAdvisor:'yes'}])assert.throws(()=>box.guest(owner,{...entry,...fields}));
 const first=box.guest(owner,entry);assert.equal(box.guest(owner,entry).id,first.id);
 assert.equal(first.fromAdvisor,true);assert.equal(first.events.filter(e=>e.event==='advisorHandoff').length,1);
 assert.equal(box.list()[0].fromAdvisor,1);assert.equal(box.listing('other').length,0);
 const jobs=store.all('SELECT * FROM jobs');assert.equal(jobs.length,1);
 const mail=composeTicket(store,jobs[0],'https://local.invalid','netease');
 for(const part of [mail.text,mail.html]){
  assert.match(part,/AI 转人工/);assert.match(part,/管理面板/);assert.match(part,/已遮挡的报错原文/);
  assert(!part.includes('店'+'主'));assert(!part.includes(answer.answer))
 }
 assert.throws(()=>box.guest(owner,{...entry,id:first.id,request:randomUUID()}));
});
