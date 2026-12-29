'use strict';
const {chromium}=require('playwright');
const path=require('node:path'),fs=require('node:fs'),a=require('node:assert/strict');
const crypto=require('node:crypto');
const dest=path.resolve(__dirname,'../temp/reception');
fs.mkdirSync(dest,{recursive:true});
let test,browser,stage='start',pages=[],errors=[],shapes=[];
const shot=async(p,name)=>p.screenshot({path:path.join(dest,name+'.png'),animations:'disabled'});
const shotElement=async(p,selector,name)=>p.locator(selector).screenshot({path:path.join(dest,name+'.png'),animations:'disabled'});
const wait=(p,s,q)=>p.waitForFunction(([s,q])=>document.querySelector(s)?.textContent.includes(q),[s,q]);
const request=async(p,url,data)=>p.evaluate(async({url,data})=>{
 const r=await fetch(url,data?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}:{});
 return {status:r.status,data:r.headers.get('content-type').includes('json')?await r.json():null,cache:r.headers.get('cache-control')}
},{url,data});
function dropReceipt(p,route,action){
 let dropped=false;
 const handler=async r=>{
  if(dropped||action&&r.request().postDataJSON().action!==action)return r.continue();
  const result=await r.fetch();a.equal(result.status(),200);dropped=true;
  await result.dispose();await r.abort('failed')
 };
 return p.route(route,handler).then(()=>async()=>{a(dropped);await p.unroute(route,handler)})
}
const visitor=async p=>(await request(p,'/support/api/current')).data.thread;
async function open(width,height,url='/desk/'){
 const p=await browser.newPage({viewport:{width,height},serviceWorkers:'block',hasTouch:width<600,isMobile:width<600,locale:'zh-CN'});
 p.setDefaultTimeout(8500);pages.push(p);
 await p.route('**/*',r=>{const u=r.request().url();if(u.startsWith(test.origin+'/')||u.startsWith('blob:')||u.startsWith('data:'))return r.continue();errors.push('external');return r.abort()});
 p.on('pageerror',e=>errors.push(e.message.slice(0,95)));p.on('dialog',d=>d.accept());
 await p.goto(test.origin+url,{waitUntil:'domcontentloaded'});return p
}
async function login(p,user){
 await p.fill('#username',user.name);await p.fill('#secret',user.secret);
 await p.click('#loginForm button');await p.waitForSelector('#items [data-thread]')
}
async function widthCheck(p,name){
 const r=await p.evaluate(()=>{
  const targets=[document.documentElement,...document.querySelectorAll('#nav,#threads,#focus,#conversation,#quickReplies,#items,#messages,#customerPanel,#replyArea,.roomHeader,.replyFoot,.workTools,dialog[open],#calendar,#calDays,.calPaper,#calAgenda,#calPicker,#msTickets,#msRecoverForm,#workBody,#msLog,#msFields')];
  const send=document.querySelector('#sendReply')?.getBoundingClientRect();
  return {width:innerWidth,height:innerHeight,send:send&&Math.ceil(send.bottom),overflow:targets.filter(e=>e.clientWidth&&e.scrollWidth>e.clientWidth+2).map(e=>[e.id||e.className||e.tagName,e.scrollWidth-e.clientWidth])}
 });
 shapes.push({name,...r});
 a.deepEqual(r.overflow,[],JSON.stringify(r));if(name.startsWith('desk-'))a(r.send<=r.height,JSON.stringify(r))
}
const bjDay=i=>new Date(Date.now()+28800000+86400000*i).toISOString().slice(0,10);
const select=async(p,code)=>{await p.fill('#searchTicket',code);await p.locator('#items [data-thread]').first().click();await wait(p,'#subject',code)};
const on=async(p,id)=>p.waitForSelector(id+':visible');
const near=async(p,s)=>p.locator(s).scrollIntoViewIfNeeded();
async function main(){
 const demo=await import('./desk-demo.mjs');test=await demo.demo();
 browser=await chromium.launch({channel:'chrome',headless:true,args:['--mute-audio']});
 const {s,box,users}=test;
 const customer=await open(390,844,'/'),second=await open(1280,860,'/'),outsider=await open(340,725,'/');
 await customer.click('header .directDesk');await on(customer,'#msConsent:enabled');
 stage='required name and optional contact';
 await customer.fill('#msInput','想整理一份部门月报，能约个时间带我做一遍吗？');
 if(!await customer.isVisible('#msDetails'))await customer.click('#msAuto');
 await customer.selectOption('#msCat',{label:'选择和费用'});
 await customer.selectOption('#msField-product',{label:demo.items.office.label});await customer.selectOption('#msField-member',{label:'没有会员'});
 await customer.click('#msAuto');await customer.check('#msConsent');await customer.click('#msSubmit');
 a.equal((await visitor(customer)),null);a(await customer.evaluate(()=>document.activeElement.id==='msNickname'));
 await customer.fill('#msNickname','松子同学');await customer.selectOption('#msKind','wechat');await customer.fill('#msContact','demo_squirrel');
 a.equal(await customer.locator('#msKeepHistory,#msBindKeep').count(),0);a.match(await customer.textContent('#msLinkOptions'),/30 天/);await near(customer,'#msNickname');
 await widthCheck(customer,'visitor-contact');await shot(customer,'visitor-contact');
 await customer.click('#msSubmit');await wait(customer,'#msHistoryTitle','保存专属');
 await customer.waitForFunction(()=>document.querySelector('#msSavedCode')?.textContent?.length>20);
 const code=await customer.textContent('#msSavedCode');
 const t=await visitor(customer);a.equal(t.nickname,'松子同学');a(!JSON.stringify(t).includes('demo_squirrel'));
 await customer.click('#msHistoryConfirm');a(!await customer.isVisible('#msHistoryDialog'));
 a.equal(await customer.textContent('#msSavedCode'),'');
 stage='inbox search, contact permission and invitation';
 const desk=await open(1440,960);await login(desk,users[0]);
 await desk.fill('#searchTicket','松子同学');await desk.click('#items [data-thread]');await wait(desk,'#subject','松子同学');
 a(!await desk.isVisible('#viewContact'));
 await desk.click('#startBooking');await desk.fill('#bookStart',bjDay(2)+'T10:30');await desk.selectOption('#bookDuration','90');
 await shot(desk,'staff-propose');await desk.click('#bookAdjust');await wait(desk,'#bookingState','待访客确认');
 await desk.click('#viewContact');await wait(desk,'#contactValue','demo_squirrel');await desk.click('#workClose');
 a(!await desk.locator('#workBody').textContent());await customer.click('#msRefresh');await on(customer,'#msAccept');
 a.equal(await customer.locator('#msUUSteps a').getAttribute('href'),'https://uuyc.163.com/download/');
 await customer.click('#msPlanHelp');await on(customer,'#msUUDialog');await widthCheck(customer,'visitor-guide');await shot(customer,'visitor-guide');
 await customer.click('#msUUDismiss');await customer.click('#msAccept');await wait(customer,'#msPlanTitle','已确认');
 await desk.click('#refresh');await wait(desk,'#bookingState','已确认');
 stage='create service order, then cross-device recovery';
 await desk.click('#recordOrder');await desk.fill('#orderName','办公实操');await desk.fill('#orderFee','129');await shotElement(desk,'#workDialog','record-order');await desk.click('#saveOrder');
 await wait(desk,'#orderItems','已登记');
 for(const p of [second,outsider]){
  await p.click('header .directDesk');await p.waitForSelector('#msConsent:enabled');await p.click('#msFindNew');
  a.match(await p.textContent('#msRecoveryHelp'),/30 天/);
  if(p===second)await shotElement(p,'#msHistoryDialog','recover-form');
  await p.selectOption('#msRecoverKind','wechat');await p.fill('#msRecoverContact','demo_squirrel');
  await p.fill('#msRecoveryCode','wrong');await p.click('#msHistoryConfirm');await wait(p,'#msFindError','不正确');
  a.equal((await request(p,'/support/api/current?id='+t.id)).status,404);await widthCheck(p,'new-device')
 }
 await second.fill('#msRecoveryCode',code);await second.click('#msHistoryConfirm');await wait(second,'#msRows','松子同学');
 await second.selectOption('#msHistoryFilter','orders');await wait(second,'#msRows','MO-');await shotElement(second,'#miaSupport','restored-list');
 a.equal((await second.textContent('#msSavedCode')),'');
 await second.click('#msRows [data-ticket]');await wait(second,'#msTitle',t.code);await wait(second,'#msOrderList','办公实操');
 a.equal(await second.inputValue('#msRecoveryCode'),'');
 await second.fill('#msInput','好的，我会提前准备好。');await second.click('#msSubmit');await wait(second,'#msLog','提前准备');
 await desk.click('#refresh');await wait(desk,'#messages','提前准备');
 stage='UU invitation in a separate consent dialog';
 const dummy='设备ID：000000000\n设备验证码：TST0ONLY',invite='https://uuyc.163.com/invite/'+'0'.repeat(32);
 await desk.click('#uuButton');await desk.click('#confirmUU');await wait(desk,'#uuButton','等待 UU');
 await customer.click('#msRefresh');await wait(customer,'#msUUOpen','发送 UU 邀请');
 await customer.fill('#msInput','【网易UU远程】测试邀请\n'+dummy+'\n链接：'+invite);
 await on(customer,'#msUUDialog');a.equal(await customer.inputValue('#msInput'),'');
 await customer.click('#msUUShare');await wait(customer,'#msUUError','确认授权');
 await customer.check('#msUUConsent');await customer.click('#msUUShare');await wait(customer,'#msUUOpen','共享中');
 a.equal(await customer.inputValue('#msUUInput'),'');
 const share=await visitor(customer);
 a(!JSON.stringify(share).includes('TST0ONLY'));a(!JSON.stringify(share).includes(invite));
 await desk.click('#refresh');await wait(desk,'#uuButton','查看 UU');
 await desk.click('#uuButton');await wait(desk,'#uuCode','TST0ONLY');await on(desk,'#uuVisit');
 await shotElement(desk,'#workDialog','staff-uu-synthetic');
 await desk.evaluate(()=>{let copy='';Object.defineProperty(navigator,'clipboard',{value:{writeText:async v=>{copy=v},readText:async()=>copy}})});
 await desk.bringToFront();await desk.click('#uuCodeCopy');await wait(desk,'#uuCodeCopy','已复制');
 a.equal(await desk.evaluate(()=>navigator.clipboard.readText()),'TST0ONLY');
 await desk.click('#uuCopyAll');await wait(desk,'#uuCopyAll','已复制');
 a((await desk.evaluate(()=>navigator.clipboard.readText())).includes(invite));
 await desk.evaluate(()=>navigator.clipboard.writeText(''));
 await desk.click('#uuStop');await wait(desk,'#uuButton','UU 远程');
 a(!await desk.locator('#uuCode').count());
 await customer.click('#msRefresh');await wait(customer,'#msUUOpen','UU 远程');
 await customer.click('#msUUOpen');await customer.fill('#msUUInput',dummy);await customer.check('#msUUConsent');await customer.click('#msUUShare');
 await wait(customer,'#msUUOpen','共享中');
 await desk.click('#refresh');await wait(desk,'#uuButton','查看 UU');await desk.click('#uuButton');await on(desk,'#uuCode');
 a.equal(await desk.locator('#uuVisit').count(),0);
 await customer.click('#msUUOpen');await customer.click('#msUURevoke');await wait(customer,'#msUUOpen','UU 远程');
 await desk.waitForSelector('#uuCode',{state:'detached',timeout:12000});
 stage='calendar and quick scheduling including mobile';
 const booked=(i,h,action='confirmTime',staff=users[0])=>{
  const names=['小满','阿穗','小岚','佳佳','周先生','海棠','可可','林同学'];
  const task=box.guest(crypto.randomUUID(),demo.request({nickname:names[(h+i)%names.length]}));
  return box.admin({id:task.id,request:crypto.randomUUID(),version:task.version,action,at:bjDay(i)+'T'+String(h).padStart(2,'0')+':00',minutes:60},Date.now(),[],staff)
 };
 for(const n of [0,1,2,3,4,6,7,9,11,13,15,17,19,20]){
  if(!n)continue;
  booked(n,n===2?13:10+n%9,n%3?'confirmTime':'proposeTime')
 }
 booked(2,17,'proposeTime',users[1]);
 const future=box.guest(crypto.randomUUID(),demo.request({nickname:'来预约的阿朵'}));
 await desk.click('#bookCalendar');await on(desk,'#calendar');await wait(desk,'#calAgenda','松子同学');await wait(desk,'#calCount','3 项');
 a.equal(await desk.inputValue('#calDate'),bjDay(2));await shot(desk,'calendar');await widthCheck(desk,'calendar');
 await desk.click('#calWeekMode');await widthCheck(desk,'week');a.equal(await desk.locator('#calDays button').count(),7);
 await desk.selectOption('#calOwner','staff/'+users[1].name);await wait(desk,'#calCount','1 项');await wait(desk,'#calAgenda',users[1].name);
 await desk.selectOption('#calOwner','my');await wait(desk,'#calCount','2 项');await desk.selectOption('#calOwner','');
 await shot(desk,'calendar-week');
 await desk.selectOption('#calFilter','proposed');await wait(desk,'#calCount','1 项');await desk.selectOption('#calFilter','');
 await desk.click('#calGridMode');await desk.locator('[data-case="'+t.code+'"]').click();await wait(desk,'#subject','松子同学');
 await desk.click('#calendarTab');await desk.click('#calAdd');await desk.fill('#calFind','阿朵');await shotElement(desk,'#calPicker','choose-ticket');await desk.click('#calMatches button');
 await wait(desk,'#subject',future.code);a.equal(await desk.inputValue('#bookStart'),bjDay(2)+'T10:00');
 await desk.fill('#bookStart',bjDay(2)+'T11:00');await wait(desk,'#slotWarning','松子同学');
 await desk.fill('#bookStart',bjDay(2)+'T15:00');await desk.click('#bookConfirm');await wait(desk,'#bookingState','已确认');
 await desk.click('#calendarTab');await wait(desk,'#calAgenda','阿朵');
 await desk.reload({waitUntil:'domcontentloaded'});await on(desk,'#calendar');
 for(const [width,height] of [[1260,790],[980,770],[768,960],[390,844],[320,650]]){
  await desk.setViewportSize({width,height});await desk.fill('#calDate',bjDay(2));await desk.dispatchEvent('#calDate','change');
  await wait(desk,'#calAgenda','松子同学');await widthCheck(desk,'calendar-'+width);
  if(width===390){await desk.locator('#calDate').blur();await shot(desk,'calendar-mobile')}
 }
 await desk.setViewportSize({width:1280,height:850});await desk.click('#inboxTab');await select(desk,t.code);
 stage='mail hold, safe preview and manual resolution';
 const assigned=box.current(undefined,t.id);
 const seq=assigned.messages.findLast(m=>m.speaker==='guest').seq;
 s.tx(()=>box.emailReply({case_id:t.id,created:Date.now(),cycle:box.staffRead(t.id,users[0],false).cycle,guest_seq:seq},'',[],Date.now(),s.sign('staff-email',users[0].email),
  {method:'review',hold:true,preview:'明天下午可以，我会先带你做一遍。\n——\n课程接待组'}));
 await desk.click('#refresh');await on(desk,'#reviewMail');await desk.click('#reviewMail');await wait(desk,'#workBody','明天下午可以');await shotElement(desk,'#workDialog','review-mail');
 await desk.getByRole('button',{name:'标为已核对'}).click();await desk.waitForSelector('#reviewMail',{state:'hidden'});
 a(!(await visitor(customer)).messages.some(m=>m.text.includes('明天下午可以')));
 stage='unlink and confirm access revocation';
 await customer.click('#msRefresh');await customer.click('#msBackup');await wait(customer,'#msHistoryTitle','保存专属');
 await customer.click('#msUnlink');await wait(customer,'#msBackup','关联联系方式');
 a.equal((await request(second,'/support/api/current?id='+t.id)).status,404);
 if(!await second.isVisible('#msNickname'))await second.click('#msRefresh');
 await on(second,'#msNickname');
 a.equal(await second.textContent('#msOrderList'),'');a.equal(await second.textContent('#msLog'),'');
 a.equal(s.get('PRAGMA quick_check').quick_check,'ok');
 a.deepEqual(errors,[]);
 console.log('PASS nickname, contact, cross-device restore, ACL, order, UU consent, copy, expiry, calendar, mobile, mail review and unlink')
}
main().catch(async e=>{
 console.error(stage,e.message.slice(0,340),errors.slice(0,2));
 for(const [i,p] of pages.entries())await shot(p,'failed-'+i).catch(()=>{});
 process.exitCode=1
}).finally(async()=>{
 fs.writeFileSync(path.join(dest,'geometry.json'),JSON.stringify(shapes,null,2));
 await browser?.close();await test?.close()
});
