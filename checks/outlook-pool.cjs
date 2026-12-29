'use strict';
// Run against an existing local --live build. Never follow an imported link.
const a=require('node:assert/strict'),{chromium}=require('playwright');
const {spawn}=require('node:child_process'),{once}=require('node:events');
const fs=require('node:fs'),os=require('node:os'),net=require('node:net'),path=require('node:path');
const {randomBytes}=require('node:crypto');
const root=path.resolve(__dirname,'..'),out=path.join(root,'temp');
const random=()=>randomBytes(32).toString('hex');
const wait=(p,selector,text)=>p.waitForFunction(([s,t])=>document.querySelector(s)?.textContent.includes(t),[selector,text]);
const shot=async(p,name)=>{
 await p.evaluate(()=>document.fonts.ready.then(()=>{}));
 await p.screenshot({path:path.join(out,'card-'+name+'.png'),animations:'disabled'})
};
const read=(p,url)=>p.evaluate(async u=>(await fetch(u)).json(),url);
const deliveryPath='/support/api/delivery';
const product='Outlook 邮箱 · ¥5.99/个';

(async()=>{
 const {hash}=await import('../rollout/inbox/store.mjs');
 fs.mkdirSync(out,{recursive:true});
 const probe=net.createServer().listen(0,'127.0.0.1');await once(probe,'listening');
 const port=probe.address().port;await new Promise(resolve=>probe.close(resolve));
 const origin='http://127.0.0.1:'+port,secret=random(),dir=fs.mkdtempSync(path.join(os.tmpdir(),'mw-cards-'));
 const env={TEST_PORT:String(port),APP_ORIGIN:origin,VISITOR_KEY:random(),DESK_HASH:hash(secret),INBOX_KEY:random(),INBOX_DIR:dir,RGAI_AI_ENABLED:'0'};
 for(const k of ['SystemRoot','TEMP','TMP','PATH'])if(process.env[k])env[k]=process.env[k];
 const errors=[];
 let server,browser,stage='launch';
 try{
  server=spawn(process.execPath,[path.join(root,'rollout/dist-live/server.mjs')],{env,stdio:['ignore','pipe','inherit'],windowsHide:true});
  await Promise.race([once(server.stdout,'data'),once(server,'exit').then(()=>{throw Error('local server stopped')})]);
  browser=await chromium.launch({channel:'chrome',headless:true,args:['--mute-audio']});
  async function visit(url,mobile=false){
   // Each page has a separate session, including the second visitor.
   const p=await browser.newPage({viewport:mobile?{width:390,height:844}:{width:1440,height:960},
    hasTouch:mobile,isMobile:mobile,reducedMotion:'reduce',locale:'zh-CN',serviceWorkers:'block'});
   p.setDefaultTimeout(8500);
   p.on('pageerror',e=>errors.push(e.message.slice(0,120)));
   p.on('dialog',d=>{errors.push('unexpected '+d.type());return d.dismiss()});
   await p.context().route('**/*',r=>{
    const u=r.request().url();
    if(u.startsWith(origin+'/')||u.startsWith('blob:')||u.startsWith('data:'))return r.continue();
    errors.push('unexpected external request');return r.abort()
   });
   await p.goto(origin+url);return p
  }

  stage='mobile product and consultation';
  const buyer=await visit('/#install/outlook-mail',true);
  let reveals=0;
  buyer.on('request',r=>{if(r.url()===origin+deliveryPath)reveals++});
  await buyer.waitForSelector('#moDialog [data-ask=outlook-mail]');
  await buyer.locator('#moDialog .mo-cover').evaluate(img=>img.decode());
  a.equal(await buyer.innerText('#moDialogTitle'),'Outlook 邮箱');
  a.equal(await buyer.textContent('#moDialog .mo-cost'),'¥5.99/个');
  a.equal(await buyer.locator('#moDialog [data-book]').count(),0);
  await shot(buyer,'offer');
  await buyer.getByRole('button',{name:'咨询客服购买',exact:true}).click();
  await buyer.waitForSelector('#miaSupport[open]');
  a.equal(await buyer.inputValue('#msCat'),'选择和费用');
  a.equal(await buyer.inputValue('#msField-product'),product);
  await buyer.fill('#msNickname','演示客户');await buyer.check('#msConsent');await buyer.click('#msSubmit');
  await wait(buyer,'#msTitle','MW-000001');
  const {thread:first}=await read(buyer,'/support/api/current');
  a.equal(first.topic,'选择和费用');a.equal(first.orders.length,0);

  stage='claim and check empty stock';
  const desk=await visit('/desk/');
  await desk.fill('#secret',secret);await desk.click('#loginForm button');
  await desk.click('#items [data-thread="'+first.id+'"]');
  await desk.waitForSelector('#sendCard:visible');
  a.equal(await desk.innerText('#dispatchTitle'),product);
  a(await desk.isDisabled('#sendCard'));
  await desk.click('#take');await wait(desk,'#meta','我接待');
  await wait(desk,'#dispatchHint','暂无库存');a(await desk.isDisabled('#sendCard'));
  await desk.click('#outlookPoolSettings');await desk.click('#maPool');await desk.waitForSelector('#poolLinks');
  a(await desk.isDisabled('#importCards'));
  a.deepEqual(await desk.locator('.poolSummary b').allTextContents(),['0 条','0 条']);
  await shot(desk,'pool');

  stage='bulk import with duplicate';
  const links=Array.from({length:24},(_,i)=>'https://cards.example.invalid/demo/claim?item='+(i+1));
  const batch=[links[0],links[0],...links.slice(1)].join('\n');
  a(Buffer.byteLength(batch)>1024);
  await desk.fill('#poolLinks',batch);await desk.click('#importCards');
  await wait(desk,'#poolResult','已导入 24 条，跳过重复链接 1 条');
  a.equal(await desk.inputValue('#poolLinks'),'');
  a.deepEqual(await desk.locator('.poolSummary b').allTextContents(),['24 条','0 条']);
  await desk.click('#workClose');await desk.click('#inboxTab');
  await desk.waitForSelector('#sendCard:enabled');await wait(desk,'#dispatchHint','剩余 24 条');
  a.equal(await desk.innerText('#sendCard'),'一键发卡');
  await shot(desk,'ready');

  stage='single dispatch and completed order';
  await desk.click('#sendCard');await wait(desk,'#sendCard','已发卡');
  await wait(desk,'#dispatchHint','剩余 23 条');a(await desk.isDisabled('#sendCard'));
  await wait(desk,'#messages','MO-000001 已发卡');
  a(!(await desk.content()).includes(links[0]));
  a.deepEqual(await read(desk,'/desk/api/card-pool?product=outlook-mail'),{available:23,issued:1});
  await shot(desk,'issued');

  stage='private customer receipt';
  await buyer.click('#msRefresh');await buyer.waitForSelector('.msRevealDelivery');
  a.equal(reveals,0);a.equal(await buyer.locator('.msDelivery a').count(),0);
  const {thread}=await read(buyer,'/support/api/current');
  a(!JSON.stringify(thread).includes('cards.example.invalid'));
  a.equal(thread.id,first.id);a.equal(thread.orders.length,1);
  a.equal(thread.orders[0].state,'done');a.equal(thread.orders[0].price,'¥5.99');
  const deliveries=thread.messages.filter(m=>m.delivery);
  a.equal(deliveries.length,1);a.equal(deliveries[0].speaker,'staff');
  const payload={id:thread.id,seq:deliveries[0].seq};
  await shot(buyer,'receipt');
  const result=buyer.waitForResponse(origin+deliveryPath);
  await buyer.click('.msRevealDelivery');
  const response=await result;
  a.equal(response.status(),200);a.match(response.headers()['cache-control'],/no-store/);
  a.deepEqual(response.request().postDataJSON(),payload);a.equal(reveals,1);
  const anchor=buyer.locator('.msDelivery a');
  await anchor.waitFor();a.equal(await anchor.getAttribute('href'),links[0]);
  const rel=(await anchor.getAttribute('rel')).split(/\s+/);
  a(rel.includes('noopener')&&rel.includes('noreferrer'));
  a.equal(await anchor.getAttribute('referrerpolicy'),'no-referrer');
  a(await buyer.locator('.msDelivery button.msCopyDelivery').isVisible());
  await shot(buyer,'customer');
  await buyer.click('#msClose');await anchor.waitFor({state:'detached'});
  a(!(await buyer.evaluate(()=>JSON.stringify([localStorage,sessionStorage]))).includes('cards.example.invalid'));

  stage='second visitor has no access';
  const other=await visit('/');
  const denied=await other.evaluate(async({url,payload})=>{
   const r=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
   return {status:r.status,body:await r.text()}
  },{url:deliveryPath,payload});
  a.equal(denied.status,404);a(!denied.body.includes('cards.example.invalid'));
  a.deepEqual(errors,[]);
  console.log('PASS Outlook purchase consultation, empty pool, bulk deduplication, FIFO dispatch, completed order, private reveal and visitor isolation.');
 }catch(e){
  console.error('Card pool failed at',stage,errors);throw e
 }finally{
  if(browser)await browser.close();
  if(server?.exitCode===null){const stopped=once(server,'exit');server.kill();await stopped}
  fs.rmSync(dir,{recursive:true,force:true})
 }
})().catch(e=>{console.error(e);process.exitCode=1});
