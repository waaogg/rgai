/* Synthetic visitor, isolated database, no mail service. Never inherit AI access. */
'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto');
const net=require('node:net'),{once}=require('node:events'),{spawn}=require('node:child_process');
const a=require('node:assert/strict'),{chromium}=require('playwright');
const root=path.resolve(__dirname,'..'),temp=path.join(root,'temp');
const token=()=>crypto.randomBytes(32).toString('hex');
const show=(p,n)=>p.screenshot({path:path.join(temp,'ai-'+n+'.jpg'),quality:87,animations:'disabled'});
const wait=(p,css,text)=>p.waitForFunction(([s,v])=>document.querySelector(s)?.textContent.includes(v),[css,text]);
const forbidden='店'+'主';
async function fixture(){
 globalThis.fetch=async(url,opt)=>{
  a.equal(url,'https://opencode.ai/inference/go/openai/v1/chat/completions');
  a.equal(opt.headers.Authorization,'Bearer test-key');
  const req=JSON.parse(opt.body),payload=JSON.parse(req.messages[1].content);
  a.equal(req.model,'deepseek-v4.1-flash');a.deepEqual(Object.keys(payload),['previous','question','device']);
  process.send({questions:[...payload.previous,payload.question],device:payload.device});
  if(payload.question.includes('模拟断线'))throw Error('provider down');
  if(payload.question.includes('等待中'))await new Promise(resolve=>{
   const timer=setTimeout(resolve,3500);opt.signal.addEventListener('abort',()=>{clearTimeout(timer);resolve()});
  });
  const body={answer:'建议先打开对应官网，核对是否可以正常访问。',intent:'device',handoff:false};
  return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(body)}}]});
 };
 await import('../rollout/dist-live/server.mjs');
}
async function main(){
 fs.mkdirSync(temp,{recursive:true});
 const {openDesk,hash}=await import('../rollout/inbox/store.mjs');
 const {conversations}=await import('../rollout/inbox/threads.mjs');
 const socket=net.createServer().listen(0,'127.0.0.1');await once(socket,'listening');
 const port=socket.address().port;socket.close();
 const origin='http://127.0.0.1:'+port,password=token();
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'mw-advisor-'));
 const env={...process.env,APP_ORIGIN:origin,TEST_PORT:String(port),VISITOR_KEY:token(),INBOX_KEY:token(),
  DESK_HASH:hash(password),INBOX_DIR:dir,RGAI_AI_ENABLED:'1',OPENCODE_GO_API_KEY:'test-key',RGAI_AI_DAILY_LIMIT:'99'};
 for(const k of ['RECEIVE_MAIL','LISTEN_FDS','TRIAL_PASS','TRIAL_SIGNING_KEY','NODE_OPTIONS'])delete env[k];
 const server=spawn(process.execPath,[__filename,'--fixture'],{env,stdio:['ignore','pipe','inherit','ipc']});
 const store=openDesk(env),tickets=conversations(store),calls=[],errors=[],pages=[];
 let browser,stage='start';
 server.on('message',m=>calls.push(m));
 try{
  await Promise.race([once(server.stdout,'data'),once(server,'exit').then(()=>{throw Error('fixture stopped')})]);
  browser=await chromium.launch({channel:'chrome',headless:true,args:['--mute-audio']});
  async function start(width,url='/',platform='Windows',slow=false){
   const p=await browser.newPage({viewport:{width,height:width>600?888:822},locale:'zh-CN',hasTouch:width<600,isMobile:width<600,serviceWorkers:'block'});
   p.setDefaultTimeout(6500);pages.push(p);
   await p.route('**/*',r=>{const u=r.request().url();if(u.startsWith(origin+'/')||u.startsWith('data:')||u.startsWith('blob:'))return r.continue();
    errors.push('unexpected browser network');return r.abort()});
   p.on('pageerror',e=>errors.push(e.stack?.slice(0,350)||e.message));
   await p.addInitScript(({platform,slow})=>{
    window.reads=0;
    Object.defineProperty(navigator,'userAgent',{value:platform==='Windows'?'Windows NT 10.0':platform==='macOS'?'Macintosh Intel Mac OS X':'Android Mobile'});
    Object.defineProperty(navigator,'platform',{value:platform==='Windows'?'Win32':platform==='macOS'?'MacIntel':'Android'});
    Object.defineProperty(navigator,'maxTouchPoints',{value:platform==='Android'?3:0});
    Object.defineProperty(navigator,'userAgentData',{value:{platform,mobile:platform==='Android',async getHighEntropyValues(){
     window.reads++;
     if(slow)await new Promise(r=>setTimeout(r,700));
     return {platformVersion:'15.0.0',architecture:platform==='macOS'?'arm':'x86',bitness:'64',model:'should remain private'}
    }}});
   },{platform,slow});
   await p.goto(origin+url,{waitUntil:'domcontentloaded'});return p;
  }
  async function fit(p){
   const overflow=await p.evaluate(()=>[document.documentElement.scrollWidth-innerWidth,...Array.from(document.querySelectorAll(
    'dialog[open],#aiFlow,#aiSend,.aiComposer,#msFields,#msCatPills,#msDetails,#msFold,.mast .shell,.ic-switch,.stage-card .fact'
   )).filter(e=>e.clientWidth).map(e=>e.scrollWidth-e.clientWidth)]);
   a(Math.max(...overflow)<3,'horizontal overflow '+overflow);
  }
  async function ask(p,s){
   await p.fill('#aiQuestion',s);await p.press('#aiQuestion','Enter');
   await p.waitForFunction(()=>document.querySelector('#aiSubmit')?.textContent==='发送'&&!document.querySelector('#aiLog [aria-busy]'));
  }
  stage='endpoint access';
  const url=origin+'/support/api/consult';
  a.equal((await fetch(url)).status,401);
  const cookie=(await fetch(origin)).headers.get('set-cookie').split(';')[0];
  const body=JSON.stringify({questions:['费用？'],session:crypto.randomUUID(),allowModel:true});
  async function post(body,ref=origin,type='application/json'){
   return fetch(url,{method:'POST',headers:{Cookie:cookie,Origin:ref,'Content-Type':type},body});
  }
  a.equal((await post(body,'https://elsewhere.invalid')).status,403);
  a.equal((await post(body,origin,'text/plain')).status,415);
  a.equal((await post('0'.repeat(8193))).status,413);
  a.equal((await post(body.replace('费用？','账号：hello@example.invalid'))).status,422);
  a.equal((await post(body.replace('费用？','微信号是 wx-1234'))).status,422);
  a.equal(calls.length,0);
  stage='first question and privacy';
  const p=await start(1260);
  await p.click('#aiBubble');await wait(p,'#aiDevice','Windows 11');
  a.equal(await p.evaluate(()=>document.activeElement.id),'aiQuestion');
  await show(p,'desktop');await fit(p);
  a.match(await p.innerText('#aiNotice'),/OpenCode Go/);
  await ask(p,'微信号是 wx-example');a(await p.isVisible('#aiError'));a.equal(calls.length,0);
  await p.fill('#aiQuestion','未完成拼音');
  await p.dispatchEvent('#aiQuestion','keydown',{key:'Enter',isComposing:true});
  a.equal(calls.length,0);await p.fill('#aiQuestion','');
  await p.click('#aiStarters button:first-child');await wait(p,'.aiLabel','DeepSeek');
  a.equal(calls.length,1);a.deepEqual(calls[0],{questions:['这台电脑能装吗？'],device:'Windows 11 · x64'});
  await p.click('.aiActions button:first-child');
  await p.waitForSelector('#installCheck[open]');
  a(await p.isChecked('[name=win][value="11"]'));a(await p.isChecked('[name=arch][value=x64]'));
  a(!await p.isChecked('#icConfirm'));await p.keyboard.press('Escape');
  await p.click('#aiBubble');a.equal(await p.evaluate(()=>window.reads),1);
  await p.click('#aiDevice');await ask(p,'怎么收费？');
  a.match(await p.innerText('#aiLog'),/¥99.*¥129.*¥159.*¥199/);a.equal(calls.at(-1).device,'');
  await p.click('#aiClear');
  await ask(p,'我用 Mac M2 macOS 14，Claude Code CC 版登录失败');
  a.equal(calls.at(-1).device,'macOS 14 · M 系列');
  a.equal(calls.at(-1).questions.length,1);
  a.equal(tickets.list().length,0);a.equal(store.get('SELECT count(*) n FROM jobs').n,0);
  a(!await p.evaluate(()=>JSON.stringify(localStorage).includes('登录失败')||JSON.stringify(sessionStorage).includes('登录失败')));
  stage='one explicit handoff';
  await p.click('#aiStaff');await p.waitForSelector('#miaSupport[open]');
  a(!await p.isChecked('#msConsent'));a.equal(await p.inputValue('#msCat'),'售后排查');
  a.equal(await p.inputValue('#msField-stage'),'登录或授权');a.equal(await p.inputValue('#msField-system'),'Mac · M 系列');
  a.equal(await p.inputValue('#msField-version'),'macOS 14 · M2');
  a.equal(await p.inputValue('#msField-product'),'Claude Code · CC 版');
  a(!await p.isVisible('#msDetails'));a(!await p.inputValue('#msInput').then(s=>s.includes('对应官网')));
  await p.click('#msSubmit');a.equal(tickets.list().length,0);
  await p.fill('#msInput','更正，待装电脑是 Win10。');a.equal(await p.inputValue('#msField-system'),'Windows 10');
  a.equal(await p.inputValue('#msField-version'),'');
  await p.fill('#msInput','已自行核对并修改，登录仍然失败。');await p.fill('#msNickname','演示客户');await p.check('#msConsent');await p.click('#msSubmit');
  await wait(p,'#msTitle','MW-');a.equal(tickets.list().length,1);
  const item=tickets.list()[0];a.equal(item.fromAdvisor,1);
  a.equal(item.title,'已自行核对并修改，登录仍然失败。');
  a.equal(store.get('SELECT count(*) n FROM jobs').n,1);
  a(await p.isHidden('#msConsent'));a.equal(await p.evaluate(()=>window.reads),1);
  stage='manager reply and original ticket access';
  const staff=await start(375,'/desk/');
  await staff.waitForSelector('#loginForm');a.match(await staff.title(),/管理面板/);
  a(!await staff.innerText('body').then(v=>v.includes(forbidden)));
  await staff.fill('#secret',password);await staff.click('#loginForm button');
  await wait(staff,'#items','AI 转人工');await staff.click('#items button');
  await wait(staff,'#meta','AI 转人工');a.match(await staff.innerText('#messages'),/已自行核对并修改/);
  a.match(await staff.textContent('#timeline'),/AI 转人工/);
  a.match(await staff.title(),/管理面板/);a(await staff.isVisible('.brand span'));
  for(const width of [320,360,375,760,1200]){await staff.setViewportSize({width,height:840});await fit(staff)}
  await show(staff,'desk');await staff.fill('#reply','请核对官方账号状态。');await staff.click('#sendReply');
  await wait(staff,'#messages','核对官方账号');
  await p.click('#msRefresh');await wait(p,'#msLog','请核对官方账号');
  await p.click('#msClose');await p.click('#aiBubble');a(await p.isVisible('#aiWelcome'));
  const n=calls.length;
  await p.fill('#aiQuestion','查询工单进度');await p.press('#aiQuestion','Enter');await wait(p,'#msRows',item.code);
  a.equal(calls.length,n);
  await p.click('#msRows button');await wait(p,'#msLog','请核对官方账号');
  await staff.click('#logout');await staff.waitForSelector('#loginForm');a.match(await staff.title(),/管理面板/);
  stage='mobile and booking';
  const m=await start(390,'/install/','Android');
  await m.click('[data-ai-consult]');a(await m.isHidden('#aiDevice'));a.equal(await m.evaluate(()=>window.reads),0);
  await show(m,'mobile');await ask(m,'我想预约明天下午安装 Codex CC 版，用 Windows 11');
  await show(m,'booking');await m.click('.aiActions button:last-child');
  a.equal(await m.inputValue('#msCat'),'预约咨询');
  a.equal(await m.inputValue('#msField-date'),new Date(Date.now()+32*3600000).toISOString().slice(0,10));
  a.equal(await m.inputValue('#msField-period'),'下午');
  a.equal(await m.inputValue('#msField-system'),'Windows 11');
  await fit(m);await show(m,'handoff');
  await m.fill('#msInput','想改成后天上午九点安装 Codex CC 版，用 Windows 11');
  a.equal(await m.inputValue('#msField-date'),new Date(Date.now()+56*3600000).toISOString().slice(0,10));
  a.equal(await m.inputValue('#msField-period'),'09:00');
  a.match(await m.innerText('#msAuto'),/09:00/);
  await m.click('#msAuto');await m.fill('#msField-period','10:30');await m.click('#msAuto');
  await m.fill('#msInput','想改成后天上午九点安装 Codex CC 版，用 Windows 11，具体以表单为准。');
  a.equal(await m.inputValue('#msField-period'),'10:30');
  await m.fill('#msNickname','演示客户');await m.check('#msConsent');await m.click('#msSubmit');await wait(m,'#msPlanTitle','等待客服');
  a.equal(tickets.list().find(x=>x.topic==='预约咨询').booked,'requested');
  a.equal(calls.length,n+1);a(!JSON.stringify(calls).includes('自行核对'));
  stage='manual requests, timeout, stopping and opening unfinished consultations';
  const narrow=await start(320,'/','Android');
  await fit(narrow);await show(narrow,'small-home');
  await narrow.click('#aiBubble');await fit(narrow);await show(narrow,'small');
  await ask(narrow,'模拟断线，Win 10 安装有什么要求');await wait(narrow,'.aiLabel','站内解答');
  a.match(await narrow.innerText('#aiLog'),/现场/);
  await narrow.fill('#aiQuestion','等待中');await narrow.press('#aiQuestion','Enter');await wait(narrow,'#aiSubmit','停止');
  await narrow.click('#aiSubmit');a.match(await narrow.innerText('#aiLog'),/已停止/);
  await ask(narrow,'我想了解入门版的费用');a.deepEqual(calls.at(-1).questions,['我想了解入门版的费用']);
  await narrow.click('#aiClear');
  const before=calls.length;
  await narrow.fill('#aiQuestion','我要退款，请转人工');await narrow.press('#aiQuestion','Enter');
  await narrow.waitForSelector('#msSource');a.equal(calls.length,before);a.equal(tickets.list().length,2);
  await fit(narrow);await show(narrow,'staff-request');
  await narrow.click('#msClose');await narrow.click('#aiBubble');
  narrow.once('dialog',d=>d.dismiss());await narrow.click('#aiStaff');
  a(await narrow.isVisible('#aiConsult'));await narrow.click('#aiClose');
  await narrow.click('.directDesk');a.equal(await narrow.inputValue('#msInput'),'我要退款，请转人工');
  stage='slow device hint and direct manual form';
  const late=await start(960,'/','Windows',true);
  await late.click('.directDesk');await late.waitForSelector('#msSubmit:enabled');
  await late.fill('#msInput','我的 Mac M3 登录失败');
  await late.waitForFunction(()=>window.reads===1);await late.waitForTimeout(850);
  a.equal(await late.inputValue('#msField-system'),'Mac · M 系列');
  a.equal(await late.inputValue('#msField-version'),'M3');
  a(await late.isHidden('#msDetails'));await late.click('#msAuto');
  await late.selectOption('#msField-system',{label:'Windows 10'});
  a.equal(await late.inputValue('#msField-version'),'');
  await late.fill('#msInput','我的 Mac M3 登录失败，请核对其他电脑');
  a.equal(await late.inputValue('#msField-version'),'');
  await late.fill('#msInput','登录失败，想请客服核对');a.equal(await late.inputValue('#msField-system'),'Windows 10');
  await late.fill('#msNickname','演示客户');await late.check('#msConsent');await late.click('#msSubmit');await wait(late,'#msTitle','MW-');
  a.equal(tickets.list().length,3);a.equal(tickets.list().filter(i=>i.fromAdvisor).length,2);
  stage='responsive themes and no unintended writes';
  const mac=await start(390,'/','macOS');
  await mac.evaluate(()=>document.documentElement.dataset.scene='dawn');
  await mac.click('#aiBubble');await wait(mac,'#aiDevice','macOS 15');
  await show(mac,'light');
  for(const [width,height] of [[320,568],[390,674],[712,420],[960,744],[1440,960]]){
   await mac.setViewportSize({width,height});await fit(mac);
   a(await mac.locator('#aiSubmit').evaluate(e=>e.getBoundingClientRect().bottom<=innerHeight));
  }
  a.equal(await mac.evaluate(()=>window.reads),1);
  stage='short visual viewport, transfer while waiting for a reply';
  await mac.setViewportSize({width:390,height:812});
  await mac.evaluate(()=>{
   Object.defineProperty(visualViewport,'height',{value:384,configurable:true});
   visualViewport.dispatchEvent(new Event('resize'));
  });
  await mac.waitForSelector('#aiConsult[data-keyboard]');
  a(await mac.locator('#aiSubmit').evaluate(e=>e.getBoundingClientRect().bottom<=384));
  await mac.fill('#aiQuestion','等待中，Mac 无法启动软件');await mac.press('#aiQuestion','Enter');
  await wait(mac,'#aiSubmit','停止');await mac.click('#aiStaff');
  await mac.waitForSelector('#msSource');a.equal(await mac.inputValue('#msInput'),'等待中，Mac 无法启动软件');
  a(await mac.locator('#msSubmit').evaluate(e=>e.getBoundingClientRect().bottom<=384));
  a.equal(tickets.list().length,3);
  await show(mac,'keyboard');
  stage='skip the wizard, protect private notes, general appointment inquiry';
  const quick=await start(320,'/install/#install','Android');
  await quick.evaluate(()=>window.InstallCheck.open('choose'));
  await quick.click('#installCheck [name="jobs"][value="web"] + span');
  await quick.click('#installCheck details summary');
  await quick.fill('#icNote','个人备注仅用于人工核对');
  const countBefore=calls.length;
  await fit(quick);await show(quick,'wizard');
  await quick.click('#installCheck .ic-ask-now');
  a.match(await quick.inputValue('#aiQuestion'),/做网页/);
  a.doesNotMatch(await quick.inputValue('#aiQuestion'),/个人备注/);
  a.equal(calls.length,countBefore);
  await quick.click('#aiClose');a.equal(await quick.inputValue('#icNote'),'个人备注仅用于人工核对');
  await quick.click('#installCheck [data-cmd=close]');await quick.click('[data-ask-store]');
  await quick.waitForSelector('#msSubmit:enabled');await quick.fill('#msInput','想先问下什么时候能预约？');
  a.equal(await quick.inputValue('#msCat'),'其他问题');
  a(await quick.isHidden('#msDetails'));a(await quick.isEnabled('#msSubmit'));
  await quick.fill('#msInput','想预约明天下午安装 Claude Code CC 版');
  a.equal(await quick.inputValue('#msCat'),'预约咨询');
  a.equal(await quick.inputValue('#msField-period'),'下午');
  a.equal(await quick.inputValue('#msField-product'),'Claude Code · CC 版');
  a(await quick.isHidden('#msDetails'));
  await quick.fill('#msNickname','演示客户');await quick.check('#msConsent');await quick.click('#msSubmit');await wait(quick,'#msPlanTitle','等待客服');
  a.equal(tickets.list().length,4);a.equal(calls.length,countBefore);
  stage='floating consultation and video navigation';
  await require('./bubble.cjs')({start,origin,calls});
  a.equal(tickets.list().length,4);
  a.equal(errors.length,0,JSON.stringify(errors));
  console.log('PASS AI consultation, data minimisation, one device read, mobile, transfer consent, booking, reply, isolation, fallback, drafts and responsive views');
 }catch(e){
  console.error('Failed stage',stage,errors);for(const [i,p] of pages.entries())await show(p,'error-'+i).catch(()=>{});
  throw e
 }finally{
  if(browser)await browser.close();
  if(server.exitCode===null){const stopped=once(server,'exit');server.kill();await stopped}
  store.db.close();fs.rmSync(dir,{recursive:true,force:true});
 }
}
(process.argv[2]==='--fixture'?fixture():main()).catch(e=>{console.error(e);process.exitCode=1});
