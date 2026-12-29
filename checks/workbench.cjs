'use strict';
const {chromium}=require('playwright');
const path=require('node:path'),fs=require('node:fs'),a=require('node:assert/strict');
const crypto=require('node:crypto');
const dest=path.resolve(__dirname,'../temp/workbench');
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
  const targets=[document.documentElement,...document.querySelectorAll('#nav,#threads,#focus,#conversation,#quickReplies,#items,#messages,#customerPanel,#replyArea,.roomHeader,.replyFoot,.workTools,dialog[open],#workBody,#msLog,#msFields')];
  const send=document.querySelector('#sendReply')?.getBoundingClientRect();
  return {width:innerWidth,height:innerHeight,send:send&&Math.ceil(send.bottom),overflow:targets.filter(e=>e.clientWidth&&e.scrollWidth>e.clientWidth+2).map(e=>[e.id||e.className||e.tagName,e.scrollWidth-e.clientWidth])}
 });
 shapes.push({name,...r});
 a.deepEqual(r.overflow,[],JSON.stringify(r));if(name.startsWith('desk-'))a(r.send<=r.height,JSON.stringify(r))
}
async function setup(p,channel,name,retry=false){
 await p.click('[data-configure="'+channel+'"]');
 const image=await p.evaluate(method=>{
  const c=document.createElement('canvas');c.width=c.height=300;const g=c.getContext('2d');
  g.fillStyle=method==='wechat'?'#e9f6ef':'#e3f0fa';g.fillRect(0,0,300,300);
  g.fillStyle=method==='wechat'?'#24644c':'#205888';g.textAlign='center';g.font='bold 26px sans-serif';
  g.fillText('仅作功能测试',150,143);g.font='20px sans-serif';g.fillText('无法支付',150,187);
  return c.toDataURL().split(',')[1]
 },channel);
 await p.fill('#merchantName',name);await p.setInputFiles('#merchantFile',{name:channel+'.png',mimeType:'image/png',buffer:Buffer.from(image,'base64')});
 await p.check('#merchantCheck');
 if(channel==='wechat')await shotElement(p,'#workDialog','merchant-setup');
 if(retry){
  await p.fill('#cashPassword',crypto.randomUUID());await p.click('#saveChannel');await wait(p,'#workError','密码');
  a.equal(await p.inputValue('#cashPassword'),'');a.equal((await request(p,'/desk/api/channels')).data.channels[0].ready,false)
 }
 await p.fill('#cashPassword',test.users[0].secret);await p.click('#saveChannel');
 await p.waitForSelector('[data-configure="'+channel+'"]');await p.locator('.channelSetting img').first().evaluate(e=>e.decode())
}
async function main(){
 const demo=await import('./desk-demo.mjs');test=await demo.demo();
 browser=await chromium.launch({channel:'chrome',headless:true,args:['--mute-audio']});
 stage='customer opt-in and first message';
 const customer=await open(390,844,'/'),other=await open(1024,780,'/');
 await customer.click('header .directDesk');await customer.waitForSelector('#msConsent:enabled');
 a(!await customer.isChecked('#msAITicket'));
 await customer.fill('#msInput','几张表的列名不一样，可以教我按部门合并，再做一个月度汇总吗？');
 if(!await customer.isVisible('#msDetails'))await customer.click('#msAuto');
 await customer.selectOption('#msCat',{label:'选择和费用'});
 await customer.selectOption('#msField-product',{label:demo.items.office.label});
 await customer.selectOption('#msField-member',{label:'没有会员'});
 if(!await customer.isVisible('#msField-goal'))await customer.click('.msMore > summary');
 await customer.fill('#msField-goal','学习用 Excel 做部门月报');
 await customer.click('#msAuto');await customer.check('#msAITicket');await customer.fill('#msNickname','演示客户');await customer.check('#msConsent');
 await widthCheck(customer,'customer');await shot(customer,'customer-consent');
 await customer.click('#msSubmit');await wait(customer,'#msTitle','MW-');
 const first=await visitor(customer);a(first.aiAllowed);a.equal(first.messages.length,1);const {id,code}=first;
 a.equal((await request(other,'/support/api/current?id='+id)).status,404);
 a.equal((await request(other,'/desk/api/assist',{})).status,401);
 await customer.click('#msAISummary');await customer.click('#msAIChange');await wait(customer,'#msAIChange','允许');
 a(!(await visitor(customer)).aiAllowed);
 await customer.click('#msAIChange');await wait(customer,'#msAIChange','关闭');await customer.click('#msAISummary');
 a((await visitor(customer)).aiAllowed);
 const second=test.box.guest(crypto.randomUUID(),demo.request({text:'想在电脑上使用 Codex，已有会员怎么选？',details:{product:demo.items.gpt.label,member:'ChatGPT 会员'}}));
 for(const text of ['电脑是 Windows 11，装好后能教我调试吗？','软件更新后需要重新配置吗？','我想预约周六的实操教学。','能同时使用两种模型吗？','新电脑上如何接着用？']){
  test.box.guest(crypto.randomUUID(),demo.request({topic:'其他问题',details:{},text}))
 }
 stage='two independent signed-in agents';
 const p=await open(1440,900),b=await open(1280,800);
 await p.route('**/desk/api/mail',r=>r.fulfill({status:503,json:{error:'模拟邮箱离线'}}));
 await login(p,test.users[0]);await login(b,test.users[1]);
 await wait(p,'#mailState','可继续接待');await p.unroute('**/desk/api/mail');
 const choose=(p,key)=>p.click('#items [data-thread="'+key+'"]');
 await choose(p,id);await choose(b,id);await wait(p,'#subject',code);await wait(b,'#subject',code);
 a(await b.isHidden('#cashSettings'));a(await p.isVisible('#cashSettings'));a(await p.isDisabled('[data-pay=wechat]'));
 a.equal((await request(b,'/desk/api/act',{action:'configureCode',channel:'wechat'})).status,403);
 await p.click('#take');await wait(p,'#meta','我接待');
 await b.click('#refresh');await wait(b,'#meta',test.users[0].name);
 a(await b.isDisabled('#sendReply'));a(await b.isDisabled('#assistReply'));
 await p.locator('#serviceArt').evaluate(img=>img.decode());await shot(p,'desk-unconfigured');
 stage='model-off fallback, templates, drafts and no accidental send';
 await p.click('#assistReply');await p.waitForSelector('#adoptReply:enabled');
 a.match(await p.innerText('#workBody'),/本地预设/);a.match(await p.innerText('#workBody'),/本单已授权/);
 await p.click('[data-mode=ask]');await p.waitForSelector('#adoptReply:enabled');await shot(p,'assistant-fallback');await shotElement(p,'#workDialog','assistant-dialog');
 await p.click('#adoptReply');a((await p.inputValue('#reply')).length>0);
 a.equal((await visitor(customer)).messages.length,1);
 await p.fill('#reply','');await p.click('#chooseReply');a.equal(await p.locator('[data-template]').count(),20);
 a(await p.isDisabled('[data-template=R14]'));a(await p.isDisabled('[data-template=R15]'));
 await p.fill('#workBody input[type=search]','费用');await shot(p,'quick-replies');await shotElement(p,'#workDialog','templates-dialog');
 await p.click('[data-template=R04]');a.match(await p.inputValue('#reply'),/129/);
 const draft='可以。我们先对齐几张表里的部门列和日期列，再按部门汇总。';
 await p.fill('#reply',draft);await choose(p,second.id);await wait(p,'#subject',second.code);
 a.equal(await p.inputValue('#reply'),'');await choose(p,id);await wait(p,'#subject',code);a.equal(await p.inputValue('#reply'),draft);
 await p.reload({waitUntil:'domcontentloaded'});await choose(p,id);await wait(p,'#subject',code);
 a.equal(await p.inputValue('#reply'),draft);
 const verifyGuestReceipt=await dropReceipt(customer,'**/support/api/send');
 await customer.fill('#msInput','能再演示一次怎么加新月份吗？');await customer.click('#msSubmit');await wait(customer,'#msLog','加新月份');
 await verifyGuestReceipt();await p.click('#refresh');await p.waitForSelector('#draftAlert:visible');a(await p.isDisabled('#sendReply'));a.equal(await p.inputValue('#reply'),draft);
 await p.click('#confirmDraft');await p.fill('#reply',draft+'我也会演示怎样添加新月份。');
 const verifyStaffReceipt=await dropReceipt(p,'**/desk/api/act','reply');
 await p.press('#reply','Control+Enter');await wait(p,'#messages','添加新月份');await verifyStaffReceipt();
 await customer.click('#msRefresh');await wait(customer,'#msLog','添加新月份');
 a.equal((await visitor(customer)).messages.length,3);
 stage='private note stays internal';
 await p.click('#addNote');await p.fill('#privateText','教客户用脱敏样表练习。');await p.click('#confirmPrivate');
 await wait(p,'#privateTrail','脱敏样表');a.doesNotMatch(JSON.stringify(await visitor(customer)),/脱敏样表|xiaoyu/);
 stage='two protected channel settings, wrong password, access control';
 await p.click('#cashSettings');await p.waitForSelector('[data-configure=wechat]');await shotElement(p,'#workDialog','channels-empty');await setup(p,'wechat','示例商户 · 测试',true);await setup(p,'alipay','示例商户 · 测试');
 await shot(p,'channel-settings');await shotElement(p,'#workDialog','channels-ready');
 const channelSrc=await p.locator('.channelSetting img').first().getAttribute('src');
 a.equal((await request(b,channelSrc)).status,403);a.equal((await request(customer,channelSrc)).status,401);
 await p.click('#workClose');a(await p.isEnabled('#cashPanel [data-pay=wechat]'));
 await p.click('#refresh');await p.waitForSelector('#flash',{state:'hidden'});
 await p.locator('#items button.active').scrollIntoViewIfNeeded();
 await shotElement(p,'#threads','workbench-columns');
 stage='desk geometry and mobile navigation';
 for(const [w,h] of [[1440,900],[1366,768],[1280,720],[1050,768],[960,740],[768,900],[390,844],[360,760],[320,640]]){
  await p.setViewportSize({width:w,height:h});
  if(w<881){await p.click('#toQueue');await choose(p,id)}else await p.evaluate(()=>window.scrollTo(0,0));
  await p.waitForTimeout(180);await widthCheck(p,'desk-'+w);await shot(p,'desk-'+w);
  if(w===390){
   await p.click('#cashMenu');await p.waitForSelector('#workDialog [data-pay=alipay]:enabled');await widthCheck(p,'mobile-pay');
   await shot(p,'mobile-pay');await p.click('#workClose');
   await p.click('#toDetails');await p.waitForTimeout(110);await shot(p,'mobile-info');await p.click('#toChat');
   await p.click('#chooseReply');await widthCheck(p,'mobile-templates');await shot(p,'mobile-templates');await p.click('#workClose')
  }
 }
 await p.setViewportSize({width:1440,height:900});await p.evaluate(()=>window.scrollTo(0,0));
 stage='wechat send, customer image, authorization and withdrawal';
 await p.click('#cashPanel [data-pay=wechat]');await wait(p,'#cashPanel','已发到本单');
 await customer.click('#msRefresh');await customer.waitForSelector('#msLog .mwPayImage img');
 const img=customer.locator('#msLog .mwPayImage img');await img.evaluate(e=>e.decode());
 const href=await img.getAttribute('src');
 a.equal((await request(other,href)).status,404);a.match((await request(customer,href)).cache,/no-store/);
 a.match(await customer.innerText('#msLog'),/微信收款码/);
 await widthCheck(customer,'customer-pay');
 const payRect=await img.evaluate(e=>[e.getBoundingClientRect().top,e.getBoundingClientRect().bottom,document.querySelector('#msBody').getBoundingClientRect().top,document.querySelector('#msBody').getBoundingClientRect().bottom]);
 a(payRect[0]>=payRect[2]&&payRect[1]<=payRect[3],JSON.stringify(payRect));
 await shot(customer,'customer-pay');
 await customer.click('#msLog .mwPayImage');await customer.waitForSelector('.mwPicture[open]');a(await customer.isVisible('.mwPicture[open]'));
 await p.click('#cashPanel .warnAction');await p.waitForSelector('#cashPanel [data-pay=alipay]:enabled');
 a.equal((await request(customer,href)).status,404);
 await customer.waitForSelector('.mwPicture[open]',{state:'hidden'});await customer.click('#msRefresh');await wait(customer,'#msLog','已撤回');a.equal(await customer.locator('.mwPayImage').count(),0);
 await p.click('#cashPanel [data-pay=alipay]');await wait(p,'#cashPanel','已发到本单');
 await customer.click('#msRefresh');await wait(customer,'#msLog','支付宝收款码');
 const alipay=await customer.locator('#msLog .mwPayImage img').getAttribute('src');
 a.equal((await request(customer,alipay)).status,200);
 stage='disable channel revokes issued image';
 await p.click('#cashSettings');await p.locator('.channelSetting').nth(1).locator('.warnAction').click();
 await p.fill('#cashPassword',test.users[0].secret);await p.click('#saveChannel');
 await p.waitForSelector('[data-configure=alipay]');a.equal((await request(customer,alipay)).status,404);
 await p.click('#workClose');await p.click('#refresh');await p.waitForSelector('#cashPanel [data-pay=alipay]:disabled');
 stage='handover and takeover';
 await p.click('#handover');await p.selectOption('#toStaff',test.users[1].name);await p.fill('#privateText','请确认教学时间。');
 await p.click('#confirmPrivate');await wait(p,'#meta',test.users[1].name);a(await p.isDisabled('#reply'));
 await shotElement(p,'#privatePanel','handoff-history');
 await b.click('#refresh');await wait(b,'#meta','我接待');a(await b.isEnabled('#sendReply'));await wait(b,'#privateTrail','请确认教学时间');
 await p.click('#handover');await p.fill('#privateText','继续跟进。');await p.click('#confirmPrivate');
 await wait(p,'#meta','我接待');await b.click('#refresh');await wait(b,'#meta',test.users[0].name);a(await b.isDisabled('#reply'));
 a.doesNotMatch(JSON.stringify(await visitor(customer)),/请确认教学时间|继续跟进|私有|内部|xiaoyu/);
 stage='logout and clear sensitive UI';
 await p.click('#logout');await p.waitForSelector('#sign:visible');
 a.equal(await p.innerText('#privateTrail'),'');a.equal(await p.textContent('#cashPanel'),'');
 a.equal((await request(p,'/desk/api/channels')).status,401);a.deepEqual(errors,[]);
 console.log('PASS staff, customer, consent, drafts, stale data, AI fallback, templates, notes, channel management, access, revoke, handover and mobile');
}
main().catch(async e=>{
 console.error(stage,e.message.slice(0,340),errors.slice(0,2));
 for(const [i,p] of pages.entries())await shot(p,'failed-'+i).catch(()=>{});
 process.exitCode=1
}).finally(async()=>{
 fs.writeFileSync(path.join(dest,'geometry.json'),JSON.stringify(shapes,null,2));
 await browser?.close();await test?.close()
});
