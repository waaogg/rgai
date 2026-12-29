'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto'),net=require('node:net'),a=require('node:assert/strict');
const {once}=require('node:events'),{spawn}=require('node:child_process'),{chromium}=require('playwright');
const base=path.resolve(__dirname,'..'),dir=x=>path.join(base,'temp',x);
fs.mkdirSync(dir(''),{recursive:true});
const shot=(p,x)=>p.screenshot({path:dir(x+'.jpg'),quality:81,animations:'disabled'});
let server,browser,store,stage='startup',errors=[],pages=[];
const wait=(p,s,t)=>p.waitForFunction(([s,t])=>document.querySelector(s)?.textContent.includes(t),[s,t]);
const nextDay=(d=1)=>new Date(Date.now()+d*86400000+28800000).toISOString().slice(0,10);
async function checkMailStates(staff){
 // No real mailbox or worker. A live IMAP pulse cannot prove SMTP delivery.
 const now=Date.now(),old=now-26*3600000;
 const settings={provider:'netease',configured:true,enabled:true,verified:true,health:now,
  from:'desk@example.invalid',to:'owner@example.invalid',incoming:{healthy:now,result:'ready'},receipts:[],jobs:[]};
 const route='**/desk/api/mail';
 await staff.route(route,r=>r.fulfill({json:settings}));
 await staff.click('#mailTab');await staff.click('#refresh');await wait(staff,'#readerState','已连接');
 const badge=staff.locator('#senderState');
 a.match(await badge.getAttribute('class'),/idle/,'No SMTP result must be neutral');
 settings.jobs=[{kind:'first',sameConfig:1,number:2,status:'failed',result:'auth',at:old,checked:old}];
 await staff.click('#inboxTab');await wait(staff,'#mailState','登录受阻');
 a(await staff.isVisible('#notice'));await staff.click('#goSettings');
 a.match(await badge.getAttribute('class'),/bad/);a.match(await badge.innerText(),/登录/);
 a.match(await staff.getAttribute('#readerState','class'),/ok/);
 a.equal(await staff.locator('#jobs button').filter({hasText:'重试发信'}).count(),0);
 settings.jobs.unshift({kind:'first',sameConfig:1,number:3,status:'accepted',result:'smtp_ok',at:now,checked:now});
 settings.incoming.result='network';
 await staff.click('#refresh');await wait(staff,'#senderState','已接收');
 a.match(await badge.getAttribute('class'),/ok/);a.match(await staff.getAttribute('#readerState','class'),/bad/);
 await staff.click('#inboxTab');await wait(staff,'#mailState','回信连接异常');
 await staff.unroute(route);await staff.click('#refresh');
}
async function checkTabAlerts(staff,box){
 await staff.evaluate(()=>{Notification.permission='denied'});
 await staff.click('#notify');await wait(staff,'#flash','权限未开启');
 a.equal(await staff.getAttribute('#notify','aria-pressed'),'false');
 await staff.evaluate(()=>{Notification.permission='granted'});
 await staff.click('#notify');a.equal(await staff.getAttribute('#notify','aria-pressed'),'true');
 await staff.evaluate(()=>{
  Object.defineProperty(document,'hidden',{configurable:true,value:true});
  document.dispatchEvent(new Event('visibilitychange'));
 });
 const ticket=box.guest(crypto.randomUUID(),{source:'full',topic:'其他问题',text:'后台测试内容不得出现在桌面',request:crypto.randomUUID(),consent:true});
 await staff.waitForFunction(code=>sentNotices.some(n=>n.body.includes(code)),ticket.code,{timeout:12000});
 a.equal(box.list().find(i=>i.id===ticket.id).unread,1,'A background poll must not mark a ticket read');
 await staff.evaluate(()=>{delete document.hidden;document.dispatchEvent(new Event('visibilitychange'))});
 await staff.waitForSelector('[data-thread="'+ticket.id+'"]');
 const updates=await staff.evaluate(()=>sentNotices);
 a.equal(updates.filter(n=>n.body.includes(ticket.code)).length,1,'No duplicate on foreground refresh');
 a(!JSON.stringify(updates).includes('后台测试内容'));
}
async function main(){
 const {openDesk,hash}=await import('../rollout/inbox/store.mjs');
 const secret=crypto.randomBytes(32).toString('hex');
 const probe=net.createServer().listen(0,'127.0.0.1');await once(probe,'listening');const port=probe.address().port;probe.close();
 const origin='http://127.0.0.1:'+port,env={...process.env,APP_ORIGIN:origin,TEST_PORT:String(port),VISITOR_KEY:crypto.randomBytes(32).toString('hex'),DESK_HASH:hash(secret),INBOX_KEY:crypto.randomBytes(32).toString('hex'),INBOX_DIR:fs.mkdtempSync(path.join(os.tmpdir(),'mw-live-qa-'))};delete env.LISTEN_FDS;
 store=openDesk(env);
 server=spawn(process.execPath,[path.join(base,'rollout/dist-live/server.mjs')],{env,stdio:['ignore','pipe','inherit']});await once(server.stdout,'data');
 browser=await chromium.launch({channel:'chrome',headless:true,args:['--mute-audio']});
 async function start(w,s='/'){
  const p=await browser.newPage({viewport:{width:w,height:w<600?846:870},serviceWorkers:'block',hasTouch:w<600,isMobile:w<600,locale:'zh-CN'});
  pages.push(p);p.setDefaultTimeout(6000);
  await p.route('**/*',r=>{const url=r.request().url();if(url.startsWith(origin+'/')||url.startsWith('blob:')||url.startsWith('data:'))return r.continue();errors.push('external');return r.abort()});
  p.on('pageerror',e=>errors.push(e.message.slice(0,120)));p.on('dialog',d=>d.accept());
  await p.goto(origin+s,{waitUntil:'domcontentloaded'});return p;
 }
 stage='production landing';
 const p=await start(390),big=await start(1360),staff=await start(1200,'/desk/');
 await p.waitForSelector('header .directDesk');await big.waitForSelector('header .directDesk');
 await p.waitForTimeout(550);await shot(p,'home-mobile');await shot(big,'home-desktop');
 a.equal(await p.locator('form[action="/leave"]').count(),0);
 await p.click('header .directDesk');
 await p.waitForSelector('#msConsent:enabled');
 a(await p.isHidden('#msDetails'));await p.click('#msAuto');
 await p.selectOption('#msCat',{label:'售后排查'});await p.selectOption('#msField-product',{label:'Codex · CC 版'});
 await p.selectOption('#msField-system',{label:'Windows 10'});
 await p.selectOption('#msField-stage',{label:'启动或更新'});await p.fill('#msField-version','22H2 · 19045');
 await p.fill('#msField-tried','已重启电脑，仍会提示需要更新');
 await p.fill('#msInput','更新后重新打开，仍然弹出版本过低的提示。怎样检查？');
 await p.evaluate(()=>{document.querySelector('#msFields').scrollTop=0});
 await shot(p,'after-sales');
 await big.click('header .directDesk');await big.waitForSelector('#msConsent:enabled');
 await shot(big,'pricing-desktop');
 const wide=async p=>p.evaluate(()=>[document.documentElement.scrollWidth-innerWidth,...[...document.querySelectorAll('dialog[open],#msFields,#msDetails,#msLog,#conversation,#msPlan,header .topright')].filter(e=>e.clientWidth).map(e=>Math.max(0,e.scrollWidth-e.clientWidth))]);
 for(const w of [320,360,390,440,760,1000,1220]){
  await big.setViewportSize({width:w,height:765});const delta=await wide(big);
  a(Math.max(...delta)<3,'width '+w+' overflow '+delta);
 }
 await big.setViewportSize({width:1220,height:869});
 await p.setInputFiles('#msImageInput',path.join(base,'rollout/ocr/fixtures/w10cn.png'));
 await p.click('#msAuto');
 await p.fill('#msNickname','演示客户');await p.check('#msConsent');await shot(p,'after-submit-area');
 await p.click('#msSubmit');await wait(p,'#msTitle','MW-');await p.locator('#msLog .mwPicButton img').evaluate(e=>e.decode());await shot(p,'after-submitted');
 const code=await p.innerText('#msTitle');a.equal(code,'MW-000001');
 await p.reload({waitUntil:'domcontentloaded'});await p.click('header .directDesk');await wait(p,'#msTitle',code);
 a(await p.isHidden('#msConsentBox'));a.match(await p.textContent('#msBriefList'),/Windows 10/);
 await p.fill('#msInput','我在另一台电脑上可以打开。');await p.click('#msSubmit');await wait(p,'#msLog','另一台电脑');
 a.equal((await big.evaluate(()=>fetch('/support/api/list').then(r=>r.json()))).items.length,0);
 await big.click('#msClose');
 stage='booking';
 await big.click('header .directDesk');await big.waitForSelector('#msConsent:enabled');
 await big.click('#msAuto');
 await big.selectOption('#msCat',{label:'预约咨询'});
 await big.selectOption('#msField-product',{label:'Claude Code · CC 版'});
 await big.selectOption('#msField-system',{label:'Windows 10'});
 a.match(await big.innerText('#msContext'),/现场核对/);
 await big.selectOption('#msField-system',{label:'Windows 7 / 8 / 8.1'});
 a(await big.isDisabled('#msSubmit'));await big.click('#msCheckInstead');
 a.equal(await big.inputValue('#msCat'),'安装核对');a.equal(await big.inputValue('#msField-product'),'Claude Code · CC 版');
 a(await big.isEnabled('#msSubmit'));await big.selectOption('#msCat',{label:'预约咨询'});
 await big.selectOption('#msField-system',{label:'Mac · M 系列'});await big.fill('#msInput','');
 await big.fill('#msField-date',nextDay());await big.fill('#msField-period','下午');
 await big.fill('#msNickname','演示客户');await big.check('#msConsent');await big.click('#msSubmit');await wait(big,'#msPlan','等待客服');
 await shot(big,'pending');await shot(big.locator('#miaSupport'),'booking-request');
 stage='desk booking';
 await staff.addInitScript(()=>{
  window.sentNotices=[];window.allowed=0;
  class DeskAlert{
   static permission='default';
   static async requestPermission(){window.allowed++;this.permission='granted';return this.permission}
   constructor(title,options){window.sentNotices.push({title,body:options.body});window.deskAlert=this}
   close(){this.onclose?.()}
  }
  Object.defineProperty(window,'Notification',{value:DeskAlert,configurable:true});
 });
 await staff.reload({waitUntil:'domcontentloaded'});
 await staff.fill('#secret',secret);await staff.click('#loginForm button');await staff.waitForSelector('#items [data-thread]');
 a.equal(await staff.evaluate(()=>allowed),0);
 a.equal(await p.evaluate(()=>fetch('/desk/api/alerts').then(r=>r.status)),401);
 await staff.click('#notify');a.equal(await staff.evaluate(()=>allowed),1);a.equal(await staff.evaluate(()=>sentNotices.length),0);
 await staff.locator('#items [data-thread]').filter({hasText:'MW-000002'}).click();
 await staff.waitForSelector('#take:visible');
 a(await staff.isHidden('#bookActions'));a(await staff.isHidden('#confirmedReply'));
 await staff.click('#take');await staff.waitForSelector('#bookStart:visible');
 a(await staff.isHidden('#confirmedReply'));
 await staff.fill('#bookStart',nextDay()+'T15:30');await staff.selectOption('#bookDuration','60');await shot(staff,'desk-booking');await shot(staff.locator('#conversation'),'book-form');
 await staff.click('#bookAdjust');await wait(staff,'#bookingState','访客确认');
 await big.click('#msRefresh');await big.waitForSelector('#msAccept:visible');await shot(big,'schedule-offer');await shot(big.locator('#miaSupport'),'booking-proposed');
 await big.click('#msAccept');await wait(big,'#msPlanTitle','已确认');await shot(big.locator('#miaSupport'),'booking-agreed');
 await staff.click('#refresh');await wait(staff,'#bookingState','已确认');await shot(staff,'desk-confirmed');await shot(staff.locator('#conversation'),'book-confirmed');
 a(await staff.isVisible('#confirmedReply'));
 await big.click('#msChange');await wait(big,'#msPlanTitle','等待客服');await staff.click('#refresh');
 await wait(staff,'#bookingState','待安排');
 a(await staff.isHidden('#confirmedReply'));
 await staff.fill('#bookStart',nextDay(2)+'T11:00');await staff.click('#bookConfirm');await wait(staff,'#bookingState','已确认');
 await big.click('#msRefresh');await wait(big,'#msPlanTime','11:00');await big.click('#msCancelBook');await wait(big,'#msPlanTitle','取消');
 await staff.goto(origin+'/desk/#MW-000001');await wait(staff,'#subject','MW-000001');await staff.locator('#messages .mwPicButton img').evaluate(e=>e.decode());await shot(staff,'staff-brief');await shot(staff.locator('#conversation'),'ticket-details');
 a.match(await staff.textContent('#intakeView'),/22H2/);await staff.click('#mailTab');await staff.waitForSelector('#incomingStatus:visible');await shot(staff,'staff-mail');
 for(const w of [320,360,390,760,1100]){await staff.setViewportSize({width:w,height:784});a(Math.max(...await wide(staff))<3)}
 stage='landing';
 const direct=await start(390,'/install/');await direct.waitForSelector('[data-ask-store]');await shot(direct,'install-mobile');
 stage='from selection through real submission';
 await direct.goto(origin+'/install/#install');await direct.evaluate(()=>window.InstallCheck.open('choose'));
 const prompt=direct.locator('#installCheck');
 const pick=(field,value)=>prompt.locator('input[name="'+field+'"][value="'+value+'"] + span').click();
 const forward=()=>prompt.locator('[data-cmd=next]').click();
 await pick('jobs','write');await pick('jobs','web');await pick('wishes','trial');await forward();
 await pick('sys','win');await pick('win','11');await pick('arch','x64');await prompt.locator('#icConfirm').check();await forward();
 await prompt.locator('#product').selectOption('codex-cc');await prompt.locator('[data-cmd=intent]').click();await pick('part','pm');await forward();await forward();
 await direct.waitForSelector('#msConsent:enabled');
 a.equal(await direct.inputValue('#msCat'),'预约咨询');a.equal(await direct.inputValue('#msField-date'),nextDay());
 a.equal(await direct.inputValue('#msField-period'),'下午');a.equal(await direct.inputValue('#msField-product'),'Codex · CC 版');
 a.equal(await direct.inputValue('#msField-system'),'Windows 11');a.match(await direct.inputValue('#msInput'),/写作、读资料、做网页、写代码/);
 await direct.fill('#msNickname','演示客户');await direct.check('#msConsent');await direct.click('#msSubmit');await wait(direct,'#msPlanTitle','等待客服');
 a(!(await direct.isVisible('#installCheck')));await direct.click('#msClose');
 stage='desktop notice privacy and opt-in';
 await staff.click('#refresh');await staff.waitForFunction(()=>sentNotices.some(i=>i.body.includes('MW-000003')),undefined,{timeout:10000});
 const notices=await staff.evaluate(()=>sentNotices);
 a.equal(notices.filter(i=>i.body.includes('MW-000003')).length,1);
 for(const notice of notices)a.doesNotMatch(notice.body,/安装|写作|Windows|Codex|macOS|Claude|文件|@/);
 const slim=await staff.evaluate(()=>fetch('/desk/api/alerts').then(r=>r.json()));
 a(slim.items.some(t=>t.code==='MW-000003'));a(slim.items.every(t=>Object.keys(t).sort().join(',')==='code,revision'));
 await staff.evaluate(()=>deskAlert.onclick());await wait(staff,'#subject','MW-000003');
 await staff.click('#notify');a.equal(await staff.getAttribute('#notify','aria-pressed'),'false');
 stage='direct reply and exact links';
 a(await staff.isVisible('#take'));a(await staff.isHidden('#confirmedReply'));
 const longDraft='待'.repeat(1198);
 await staff.fill('#reply',longDraft);await staff.locator('#quickReplies button').first().click();
 a.equal(await staff.inputValue('#reply'),longDraft);a.match(await staff.innerText('#flash'),/上限/);
 await staff.fill('#reply','我会帮你核对安装环境。');
 await staff.click('#sendReply');await wait(staff,'#messages','核对安装环境');
 a.equal(await staff.locator('#timeline li').filter({hasText:'接手工单'}).count(),1);
 a(await staff.isHidden('#take'));a(await staff.isVisible('#bookActions'));
 a(await staff.isHidden('#confirmedReply'));a.match(await staff.textContent('#bookingState'),/待安排/);
 await direct.locator('[data-ask-store]').first().click();await wait(direct,'#msLog','核对安装环境');
 const {conversations}=await import('../rollout/inbox/threads.mjs');
 const box=conversations(store);
 const other=box.guest(crypto.randomUUID(),{request:crypto.randomUUID(),urgent:true,source:'full',topic:'其他问题',text:'提到了 MW-000001 的一张不同工单',consent:true});
 await staff.goto(origin+'/desk/#MW-000001');await staff.reload({waitUntil:'domcontentloaded'});
 await wait(staff,'#subject','MW-000001');
 a.equal(box.list().find(i=>i.id===other.id).unread,1,'An unrelated subject match must not be marked read');
 a.match(await staff.textContent('#intakeView'),/22H2/);
 stage='mail history and distinct delivery states';
 await checkMailStates(staff);
 stage='notification denial, background polling and resume';
 await staff.fill('#searchTicket','');
 await checkTabAlerts(staff,box);
 await staff.fill('#reply','临时草稿');
 await staff.click('#logout');await staff.waitForSelector('#sign:visible');
 a.equal(await staff.getAttribute('#notify','aria-pressed'),'false');
 a.equal(await staff.inputValue('#reply'),'');a.equal(await staff.textContent('#intakeList'),'');
 a.equal(await staff.textContent('#messages'),'');a.equal(await staff.textContent('#subject'),'');
 a.equal(await staff.evaluate(()=>fetch('/desk/api/alerts').then(r=>r.status)),401);
 const edit=await start(1180,'/full/?edit=1');a.equal(await edit.locator('#manageVideo:visible').count(),0);
 for(const page of [p,big,staff,direct,edit])a.doesNotMatch(await page.locator('body').innerText(),/试用口令|退出试用|测试预览|仅供测试|仅供预览|测试站|好友试用/);
 a.deepEqual(errors,[]);
 console.log('PASS public landing, responsive, guided details, images, reload, cookie isolation, direct booking, new times, confirmations, cancellation, links, desk, desktop notification privacy and edit coverage');
}
main().catch(async e=>{console.error(stage,e.message.slice(0,285),errors.slice(0,2));for(const [i,p] of pages.entries())await shot(p,'production-error-'+i).catch(()=>{});process.exitCode=1}).finally(async()=>{await browser?.close();server?.kill();store?.db.close()})

