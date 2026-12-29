'use strict';
// Public build only. Never accepts a target URL, mail credentials or a provider key.
const a=require('node:assert/strict'),{chromium}=require('playwright');
const {spawn}=require('node:child_process'),{once}=require('node:events');
const fs=require('node:fs'),net=require('node:net'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto');
const base=path.resolve(__dirname,'..'),out=path.join(base,'temp');
const random=()=>crypto.randomBytes(32).toString('hex');
const pause=(p,ms=140)=>p.waitForTimeout(ms);
const tomorrow=()=>new Date(Date.now()+86400000+28800000).toISOString().slice(0,10);
const shot=(p,n,fullPage=false)=>p.screenshot({path:path.join(out,'offers-'+n+'.jpg'),quality:90,fullPage,animations:'disabled'});
const fit=async p=>{
 const errors=await p.evaluate(()=>{
  const errors=[],rect=e=>e.getBoundingClientRect(),visible=e=>!!e.getClientRects().length;
  const overlap=(x,y)=>x.left<y.right-1&&x.right>y.left+1&&x.top<y.bottom-1&&x.bottom>y.top+1;
  if(document.documentElement.scrollWidth>innerWidth+1)errors.push('viewport');
  for(const e of document.querySelectorAll('.mo-tile,.mo-menu,.mo-name,.mo-actions,.mo-panel,.mo-bar,#moContent,.mo-options,.mo-pick,.mo-table,#msFields,#msDetails,#orderReport,.orderFilters,aside,.layout')){
   if(visible(e)&&e.scrollWidth>e.clientWidth+2)errors.push('wide '+(e.id||e.className));
  }
  for(const el of document.querySelectorAll('.mo-tile')){
   if(!visible(el))continue;
   const names=['.mo-name','.mo-for','ul','.mo-actions','.mo-photo'];
   for(let i=0;i<names.length;i++)for(let j=0;j<i;j++){
    const r=rect(el.querySelector(names[i])),s=rect(el.querySelector(names[j]));
    if(overlap(r,s))errors.push(el.dataset.item+' '+names[i]+' over '+names[j])
   }
  }
  const bubble=document.querySelector('#aiBubble');
  if(bubble&&visible(bubble)&&getComputedStyle(bubble).visibility==='visible'&&!document.querySelector('dialog[open]')){
   for(const n of document.querySelectorAll('.mo-actions button,.mo-name,.mo-for,.mo-copy li,.mo-line .mo-cost,.mo-line-text,.mo-support button,#moCompare,#match,#watchDifference,.mo-tabs button')){
    if(visible(n)&&overlap(rect(n),rect(bubble)))errors.push('bubble over '+n.textContent.slice(0,22))
   }
  }
  return errors
 });
 a.deepEqual(errors,[],p.url()+' '+JSON.stringify(p.viewportSize())+' '+errors.join(', '));
};
(async()=>{
 fs.mkdirSync(out,{recursive:true});
 const {hash}=await import('../rollout/inbox/store.mjs');
 const {items}=await import('../rollout/inbox/offers.mjs');
 const {normalizeIntake}=await import('../rollout/inbox/intake.mjs');
 const fees={quick:'¥99',office:'¥129',pair:'¥159',code:'¥199',skills:'¥19/份',api:'¥39/项',mcp:'¥69/个',account:'¥29/次',answer:'¥19/题',lesson:'¥69/30 分钟',fix:'¥69/次','outlook-mail':'¥5.99/个','codex-otp':'¥9.9/次',clock:'¥499 起',gpt:'¥299',claude:'¥499'};
 a.deepEqual(Object.fromEntries(Object.values(items).map(p=>[p.id,p.fee])),fees);
 a.throws(()=>normalizeIntake('预约咨询',{product:items.claude.label,system:'Windows 11',date:tomorrow(),period:'下午'}));
 const otp=items['codex-otp'];
 a.throws(()=>normalizeIntake('预约咨询',{product:otp.label,system:'Windows 11',date:tomorrow(),period:'下午'}));
 a.throws(()=>normalizeIntake('安装核对',{product:otp.label,system:'Windows 11'}));
 a.equal(normalizeIntake('售后排查',{product:otp.label,system:'Windows 11',stage:'登录或授权'}).product,otp.label);
 const probe=net.createServer().listen(0,'127.0.0.1');await once(probe,'listening');
 const port=probe.address().port;probe.close();
 const origin='http://127.0.0.1:'+port,secret=random(),dir=fs.mkdtempSync(path.join(os.tmpdir(),'miaowu-offers-'));
 const env={...process.env,TEST_PORT:String(port),APP_ORIGIN:origin,VISITOR_KEY:random(),DESK_HASH:hash(secret),INBOX_KEY:random(),INBOX_DIR:dir,RGAI_AI_ENABLED:'0'};
 for(const k of ['TRIAL_PASS','TRIAL_SIGNING_KEY','LISTEN_FDS','OPENCODE_GO_API_KEY','RECEIVE_MAIL','NODE_OPTIONS'])delete env[k];
 let stage='server',server,browser;
 const errors=[],pages=[],requests=[];
 try{
  server=spawn(process.execPath,[path.join(base,'rollout/dist-live/server.mjs')],{env,stdio:['ignore','pipe','inherit'],windowsHide:true});
  await Promise.race([once(server.stdout,'data'),once(server,'exit').then(()=>{throw Error('early exit')})]);
  browser=await chromium.launch({channel:'chrome',headless:true,args:['--mute-audio']});
  const visit=async(width,url='/',mobile=width<600)=>{
   const p=await browser.newPage({viewport:{width,height:mobile?844:900},reducedMotion:'reduce',locale:'zh-CN',serviceWorkers:'block',isMobile:mobile,hasTouch:mobile});pages.push(p);
   p.setDefaultTimeout(5200);p.on('pageerror',e=>errors.push(e.stack.slice(0,350)));
   p.on('response',r=>{if(r.status()>=400&&!r.url().includes('/desk/api/session'))errors.push(r.status()+' '+new URL(r.url()).pathname)});
   p.on('dialog',async d=>{errors.push('unexpected '+d.type());await d.dismiss()});
   await p.route('**/*',r=>{
    const u=r.request().url();
    if(u.endsWith('/support/api/send'))requests.push(r.request().postDataJSON());
    if(u.startsWith(origin+'/')||u.startsWith('data:')||u.startsWith('blob:'))return r.continue();
    errors.push('unexpected external network');return r.abort()
   });
   await p.addInitScript(m=>{
    window.reads=0;const platform=m?'Android':'Windows';
    Object.defineProperty(navigator,'platform',{value:m?'Android':'Win32'});
    Object.defineProperty(navigator,'userAgent',{value:m?'Android Mobile':'Windows NT 10.0'});
    Object.defineProperty(navigator,'userAgentData',{value:{mobile:m,platform,async getHighEntropyValues(){
     window.reads++;return {platformVersion:'16.0.0',architecture:'x86',bitness:'64',model:'private-hint'}
    }}})
   },mobile);
   await p.goto(origin+url,{waitUntil:'load'});await pause(p);return p
  };
  stage='home and direct link';
  const p=await visit(1440),mobile=await visit(390,'/install/');
  a.equal(await p.locator('.doors a').count(),3);
  a.equal(await p.locator('.hero #aiBubble, .hero .mo-tile').count(),0);
  a.equal(await p.locator('#aiBubble').count(),1);
  a.equal(await p.locator('.mo-store:visible').count(),0);
  await shot(p,'home');
  await p.click('.doors a[href="#install"]');await p.waitForSelector('.mo-tile');
  await p.locator('.mo-shot:visible').evaluateAll(images=>Promise.all(images.map(i=>i.decode())));
  a.equal(await p.locator('.mo-tile:visible').count(),4);
  await pause(p);await shot(p,'desktop');await shot(mobile,'phone');
  a.equal(await p.evaluate(()=>window.reads),0);a.equal(await mobile.evaluate(()=>window.reads),0);
  stage='responsive, switching groups and keyboard';
  for(const [i,[width,height]] of [[320,568],[360,720],[375,667],[390,844],[430,932],[520,812],[600,710],[689,812],[690,800],[768,1024],[820,420],[1024,768],[1060,780],[1170,740],[1280,720],[1366,768],[1440,900],[1920,1080]].entries()){
   const page=width<=689?mobile:p;
   await page.setViewportSize({width,height});
   for(const mode of ['start','single','plus']){
    stage='responsive '+width+' '+mode;
    await page.click('#moTab-'+mode);await pause(page,70);await fit(page);
    a.equal(await page.locator('#moTab-'+mode).getAttribute('aria-selected'),'true');
    a.equal(await page.locator('.mo-tile:visible,.mo-line:visible').count(),{start:4,single:9,plus:3}[mode]);
    if(i===0||i===3||i===15){
     await page.click('#moCompare');await page.waitForSelector('.mo-table');await fit(page);
     a.equal(await page.locator('.mo-table tbody tr').count(),{start:4,single:9,plus:3}[mode]);
     await page.keyboard.press('Escape');await page.waitForSelector('#moDialog',{state:'hidden'});await pause(page,60)
    }
   }
  }
  await mobile.setViewportSize({width:390,height:844});await p.setViewportSize({width:1440,height:900});
  await p.focus('#moTab-plus');await p.keyboard.press('ArrowRight');a.equal(await p.getAttribute('#moTab-start','aria-selected'),'true');
  await p.keyboard.press('End');a.equal(await p.getAttribute('#moTab-plus','aria-selected'),'true');
  await p.click('header button[data-time=dawn]');await pause(p);await shot(p,'premium');
  await p.click('#moTab-single');await pause(p);await shot(p,'single');
  await p.click('#moTab-start');await p.click('header button[data-time=dusk]');
  stage='deep link and legacy paths';
  for(const [url,selector] of [['/#install/office','#moDialog [data-book=office]'],['/install/#install/fees','.mo-table'],['/install/#install/codex/cc','#moDialog [data-ask=api]'],['/#install/basic','.mo-office'],['/#install/advanced','.mo-claude'],['/#install/compare','#moDialog video'],['/install/#install/single/compare','.mo-table']]){
   await p.goto(origin+url);await p.waitForSelector(selector);await fit(p)
  }
  await p.goto(origin+'/#install');await p.click('#moCompare');a(p.url().endsWith('#install/fees'));
  await p.reload();await p.waitForSelector('.mo-table');await p.click('#moDialog [data-mo-detail=pair]');a.match(await p.innerText('#moContent'),/非 Fast 版/);await p.click('.mo-x');
  await p.waitForURL('**/#install');await p.click('.mo-code .mo-photo');await p.goBack();await p.waitForSelector('#moDialog',{state:'hidden'});
  await p.goForward();await p.waitForSelector('#moDialog [data-book=code]');await p.click('.mo-x');await p.waitForURL('**/#install');
  stage='movie';
  const r=await fetch(origin+'/offers/intro.mp4',{headers:{Range:'bytes=0-63'}});a.equal(r.status,206);a.equal((await r.arrayBuffer()).byteLength,64);
  await p.click('#watchDifference');await p.waitForFunction(()=>document.querySelector('#moDialog video')?.currentTime>0);
  a.equal(await p.locator('#moDialog video').evaluate(e=>Math.round(e.duration)),32);
  await p.click('[data-sec="15"]');await p.waitForFunction(()=>document.querySelector('#moDialog video').currentTime>=15);
  await p.keyboard.press('Escape');await p.waitForSelector('#aiBubble');
  a.equal(await p.locator('#moDialog video').count(),0);a.equal(await p.evaluate(()=>window.reads),0);
  stage='choices and handoff';
  for(const [k,product] of Object.entries(items)){
   stage='detail '+k;
   await p.click('#moTab-'+product.section);
   await p.locator('#projects [data-mo-detail="'+k+'"]').first().click();await p.waitForSelector('#moDialog[open]');await fit(p);
   a.equal(await p.innerText('#moDialogTitle'),product.name);a.equal(await p.textContent('#moDialog .mo-cost'),product.fee);
   a.equal(await p.locator('#moDialog [data-book]').count(),+product.bookable);
   if(product.choices)await p.locator('.mo-options label').first().click();
   if(k==='claude')a.match(await p.innerText('#moContent'),/封禁.*不补号/);
   if(k==='gpt')a.match(await p.innerText('#moContent'),/抵扣/);
   await p.click(product.bookable?'#moDialog [data-book]':'#moDialog [data-ask]');
   await p.waitForSelector('#miaSupport[open]');await pause(p,95);
   a.equal(await p.inputValue('#msField-product'),product.label);
   a.equal(await p.inputValue('#msCat'),product.bookable?'预约咨询':k==='fix'?'售后排查':'选择和费用');
   if(product.choices)a((await p.inputValue('#msInput')).includes(product.choices[0]));
   if(product.bookable)a.equal(await p.inputValue('#msField-system'),'Windows 11');
   a.equal(await p.isChecked('#msConsent'),false);await p.click('#msClose');await p.waitForSelector('#aiBubble');
  }
  a.equal(await p.evaluate(()=>window.reads),1);a.equal(requests.length,0);
  stage='mobile guide and appointment';
  await mobile.click('#moTab-start');await mobile.click('#match');await mobile.waitForSelector('.mo-pick');await fit(mobile);await shot(mobile,'guide');
  a.match(await mobile.innerText('[data-pick=single]'),/查看 9 项单项服务/);
  await mobile.click('[data-pick=office]');await mobile.locator('.mo-options label').filter({hasText:'制作 PPT'}).click();
  await shot(mobile,'detail');
  await mobile.click('#moDialog [data-book=office]');await mobile.waitForSelector('#msField-date:visible');
  a.equal(await mobile.inputValue('#msField-system'),'其他或不确定');a.equal(await mobile.evaluate(()=>window.reads),0);
  a.equal(await mobile.inputValue('#msField-product'),items.office.label);
  a.match(await mobile.inputValue('#msInput'),/制作 PPT/);
  await mobile.locator('.msQuickChip').filter({hasText:'明天'}).click();
  await mobile.locator('.msQuickChip').filter({hasText:'下午'}).click();
  a.equal(await mobile.inputValue('#msField-date'),tomorrow());a.equal(await mobile.inputValue('#msField-period'),'下午');
  await pause(mobile);await fit(mobile);await shot(mobile,'booking');a.equal(requests.length,0);
  await mobile.fill('#msNickname','演示客户');await mobile.check('#msConsent');await mobile.click('#msSubmit');
  await mobile.waitForFunction(()=>document.getElementById('msPlanTitle').textContent.includes('等待客服'));
  a.equal(requests.length,1);a(!JSON.stringify(requests).includes('private-hint'));
  a.equal(await mobile.innerText('#msTitle'),'MW-000001');
  const own=await mobile.evaluate(()=>fetch('/support/api/list').then(r=>r.json()));
  a.equal(own.items.length,1);a(!('service' in own.items[0]));a(!('details_payload' in own.items[0]));
  a.equal((await p.evaluate(()=>fetch('/support/api/list').then(r=>r.json()))).items.length,0);
  stage='single-service intake';
  await p.click('#moTab-single');await p.click('#projects [data-mo-detail=mcp]');await p.click('#moDialog [data-ask=mcp]');
  await p.fill('#msNickname','演示客户');await p.check('#msConsent');await p.click('#msSubmit');await p.waitForFunction(()=>document.getElementById('msTitle').textContent==='MW-000002');
  a.equal(requests.length,2);
  stage='staff service report';
  const staff=await visit(1260,'/desk/');
  await staff.fill('#secret',secret);await staff.click('#loginForm button');await staff.waitForSelector('#items [data-thread]');
  a.equal(await staff.locator('#items [data-thread]').count(),2);
  await staff.click('#orderReport summary');
  a.match(await staff.innerText('#orderCounts'),/预约中 1/);
  a.equal(await staff.locator('#orderRows tr').count(),2);
  for(const w of [320,390,768,1152,1366]){
   await staff.setViewportSize({width:w,height:860});await pause(staff,60);await fit(staff)
  }
  await staff.selectOption('#orderPhase','requested');a.equal(await staff.locator('#items [data-thread]').count(),1);
  await staff.selectOption('#orderService',items.office.label);
  await staff.click('#items [data-thread]');await staff.waitForSelector('#bookingPanel:visible');
  a.match(await staff.innerText('#intakeList'),/办公实操 · ¥129/);a.match(await staff.innerText('#messages'),/制作 PPT/);
  await shot(staff,'management');await staff.click('#clearOrderFilter');a.equal(await staff.locator('#items [data-thread]').count(),2);
  await staff.fill('#searchTicket','MCP');a.equal(await staff.locator('#items [data-thread]').count(),1);
  await staff.fill('#searchTicket','');
  mobile.removeAllListeners('dialog');mobile.once('dialog',d=>d.accept());
  await mobile.click('#msCancelBook');
  await mobile.waitForFunction(()=>document.getElementById('msPlanTitle').textContent.includes('取消'));
  await staff.click('#refresh');await staff.waitForFunction(()=>document.getElementById('orderCounts').textContent.includes('预约中 0'));
  await staff.click('#orderReport summary');await staff.selectOption('#orderPhase','cancelled');a.equal(await staff.locator('#items [data-thread]').count(),1);
  await staff.click('#logout');await staff.waitForSelector('#loginForm');a.equal(await staff.locator('#orderRows tr').count(),0);
  stage='AI guidance';
  const ai=await visit(1200);
  await ai.click('#aiBubble');await ai.fill('#aiQuestion','想学合并 Excel 表格怎么收费？');await ai.click('#aiSubmit');
  await ai.waitForSelector('#aiLog .aiActions');
  a.match(await ai.textContent('#aiLog'),/办公实操 · ¥129/);
  await ai.locator('#aiLog .aiActions button').filter({hasText:'看服务详情'}).click();
  await ai.waitForSelector('#moDialog [data-book=office]');
  a.equal(requests.length,2);a.deepEqual(errors,[]);
  stage='consult-only service and customer support handoff';
  const buyer=await visit(360,'/#install/codex-otp');
  await buyer.waitForSelector('#moDialog [data-ask=codex-otp]');await fit(buyer);
  a.equal(await buyer.innerText('#moDialog [data-ask=codex-otp]'),'咨询客服购买');
  a.equal(await buyer.locator('#moDialog [data-book]').count(),0);
  await buyer.click('#moDialog [data-ask=codex-otp]');
  await buyer.waitForSelector('#miaSupport[open]');
  a.equal(await buyer.inputValue('#msField-product'),otp.label);
  a.match(await buyer.inputValue('#msInput'),/购买.*Codex 接验证码.*¥9\.9\/次/);
  a.equal(requests.length,2);
  await buyer.fill('#msNickname','演示客户');await buyer.check('#msConsent');await buyer.click('#msSubmit');
  await buyer.waitForFunction(()=>document.getElementById('msTitle').textContent==='MW-000003');
  a.equal(requests[2].topic,'选择和费用');a.equal(requests[2].details.product,otp.label);
  const help=await visit(390);
  await help.click('#aiBubble');await help.fill('#aiQuestion','Codex接验证码怎么收费？');await help.click('#aiSubmit');
  await help.waitForSelector('#aiLog .aiActions');a.match(await help.textContent('#aiLog'),/¥9\.9\/次.*咨询客服购买/);
  await help.locator('#aiLog .aiActions button').filter({hasText:'请客服接手'}).click();
  await help.waitForSelector('#miaSupport[open]');a.equal(await help.inputValue('#msField-product'),otp.label);
  a.equal(await help.inputValue('#msCat'),'选择和费用');a.equal(requests.length,3);a.deepEqual(errors,[]);
  console.log('PASS 15 services, two routes, two palettes, 18 viewport sizes, video range and seeking, consent, bookings, privacy, staff totals, filters, cancellation, AI and consult-only handoff.');
 }catch(e){
  console.error('Failed stage:',stage,errors.slice(0,4));
  for(const [i,p] of pages.entries())await shot(p,'failure-'+i).catch(()=>{});
  throw e
 }finally{
  if(browser)await browser.close();
  if(server?.exitCode===null){const stopped=once(server,'exit');server.kill();await stopped}
  fs.rmSync(dir,{recursive:true,force:true})
 }
})().catch(e=>{console.error(e);process.exitCode=1});
