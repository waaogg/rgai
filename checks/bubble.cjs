// Run as part of checks/advisor.cjs, sharing its disposable site and fake provider.
const a=require('node:assert/strict');
const sizes=[[320,490],[451,807],[320,568],[360,640],[375,667],[390,844],[414,896],[430,932],[568,320],
 [740,740],[741,740],[768,1024],[844,390],[900,680],[1024,768],[1280,720],[1440,900]];
const settle=p=>p.evaluate(()=>new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(()=>ok())))));
async function fit(p,width,height){
 await p.setViewportSize({width,height});await settle(p);
 const errors=await p.evaluate(()=>{
  const errors=[],rect=s=>document.querySelector(s)?.getBoundingClientRect();
  const bubble=rect('#aiBubble'),nav=rect('body>header nav'),tools=rect('body>header .topright');
  if(document.documentElement.scrollWidth>document.documentElement.clientWidth+1)errors.push('horizontal overflow');
  if(!bubble?.width||bubble.x<0||bubble.right>innerWidth+1||bubble.y<0||bubble.bottom>innerHeight+1)errors.push('launcher outside viewport');
  if(nav?.width&&tools?.width&&nav.right>tools.left&&nav.top<tools.bottom)errors.push('navigation overlap');
  const test='#openBook,.doors a,#match,#watchDifference,.mo-actions button,.mo-name,.mo-compare,.mo-tabs button,.mo-support button,.stage-card .fact,.stage-cta,.stage-title > *,#fv-intent button,.install-help button,.ic-switch button,body>header button';
  for(const node of document.querySelectorAll(test)){
   const r=node.getBoundingClientRect();
   if(r.width&&r.height&&bubble.x<r.right&&bubble.right>r.x&&bubble.y<r.bottom&&bubble.bottom>r.y)
    errors.push('covered '+(node.id||node.className||node.textContent.trim().slice(0,10)));
  }
  return errors
 });
 a.deepEqual(errors,[],p.url()+' '+width+'×'+height+': '+errors.join(', '));
}
async function movie(p,button,name){
 await p.click(button);
 await p.waitForFunction(file=>[...document.querySelectorAll('video')].some(v=>v.offsetWidth>0&&v.currentSrc.endsWith(file)&&v.readyState>=2&&v.currentTime>0&&!v.paused),name);
 a(await p.isHidden('#aiBubble'));a(await p.isHidden('#aiConsult'));
 if(await p.locator('dialog[open]').count())await p.keyboard.press('Escape');
 else await p.evaluate(()=>document.querySelectorAll('video').forEach(v=>v.pause()));
 await p.waitForSelector('#aiBubble',{state:'visible'});
}
module.exports=async function bubble({start,origin,calls}){
 const total=calls.length;
 const p=await start(1340);
 await p.emulateMedia({reducedMotion:'reduce'});
 a.equal(await p.locator('[data-ai-consult]').count(),1);
 a.equal(await p.locator('.hero [data-ai-consult],.ic-switch [data-ai-consult]').count(),0);
 a.equal(await p.locator('.doors a').count(),3);
 a.doesNotMatch(await p.innerText('body'),/问\s*AI/);
 const read=p=>p.evaluate(()=>window.reads);
 for(const scene of ['dusk','dawn']){
  await p.click('header button[data-time='+scene+']');
  for(const [w,h] of sizes)await fit(p,w,h)
 }
 await movie(p,'#showfilm','intro.mp4');
 await p.click('.doors a[href="#install"]');
 await p.waitForSelector('#watchDifference');
 for(const [w,h] of sizes)await fit(p,w,h);
 a.match(await p.innerText('#projects'),/单机快装/);
 await movie(p,'#watchDifference','offers/intro.mp4');
 await p.click('#moTab-plus');
 await p.waitForSelector('.mo-gpt');
 for(const [w,h] of sizes)await fit(p,w,h);
 await p.click('.mo-gpt .mo-info');a(await p.isHidden('#aiBubble'));
 await p.keyboard.press('Escape');await p.waitForSelector('#aiBubble');
 a.equal(await read(p),0);a.equal(calls.length,total);
 await p.goto(origin+'/#home');await settle(p);
 const b=await p.locator('#aiBubble').boundingBox();
 await p.mouse.move(b.x+b.width/2,b.y+b.height/2);await p.mouse.down();
 await p.mouse.move(122,295,{steps:14});await p.mouse.up();await settle(p);
 a.equal(await p.getAttribute('#aiDock','data-edge'),'left');
 a(await p.isHidden('#aiConsult'));a.equal(await read(p),0);
 await p.focus('#aiBubble');await p.keyboard.press('Enter');
 await p.waitForSelector('#aiConsult[open]:not(:modal)');
 a.equal(await p.getAttribute('#aiBubble','aria-expanded'),'true');
 await p.fill('#aiQuestion','未发出的草稿');await p.keyboard.press('Escape');
 await p.waitForSelector('#aiBubble[aria-expanded=false]');
 a.equal(await p.evaluate(()=>document.activeElement.id),'aiBubble');
 await p.click('#aiBubble');a.equal(await p.inputValue('#aiQuestion'),'未发出的草稿');
 await p.mouse.click(720,100);a(await p.isHidden('#aiConsult'));
 await p.click('#aiBubble');await p.fill('#aiQuestion','等待中，电脑能安装吗？');
 const response=p.waitForResponse(r=>r.url()===origin+'/support/api/consult'&&r.request().method()==='POST');
 await p.click('#aiSubmit');await p.click('#aiClose');
 await response;await p.waitForSelector('#aiBubble[data-new]');
 a(await p.isHidden('#aiConsult'));a.match(await p.getAttribute('#aiBubble','aria-label'),/新回复/);
 await p.click('#aiBubble');a.equal(await p.locator('#aiBubble[data-new]').count(),0);
 a.match(await p.innerText('#aiLog'),/DeepSeek/);a.equal(await read(p),1);
 a.equal(calls.length,total+1);
 await p.fill('#aiQuestion','切换屏幕也留着');
 await p.setViewportSize({width:390,height:844});await p.waitForSelector('#aiConsult:modal');
 await p.setViewportSize({width:844,height:390});await settle(p);
 a.equal(await p.inputValue('#aiQuestion'),'切换屏幕也留着');a(await p.isVisible('#aiConsult'));
 await p.click('#aiClose');await settle(p);
 a.equal(await p.locator('body.lock').count(),0);
 const m=await start(390,'/','Android');
 await m.tap('#aiBubble');a(await m.isVisible('#aiConsult:modal'));a(await m.isHidden('#aiBubble'));
 a.equal(await m.evaluate(()=>document.activeElement.id),'aiTitle');
 await movie(m,'#aiVideo','offers/intro.mp4');a.equal(await m.locator('body.lock').count(),0);
 await m.tap('#aiBubble');await m.fill('#aiQuestion','想学一下工具怎么用');
 await m.touchscreen.tap(125,78);await m.waitForSelector('#aiBubble');
 await m.tap('#aiBubble');await m.tap('#aiStaff');await m.waitForSelector('#msInput');
 a.equal(await m.inputValue('#msInput'),'想学一下工具怎么用');
 a(await m.isHidden('#aiBubble'));await m.tap('#msAskAI');
 await m.waitForSelector('#aiConsult:modal');a.equal(await m.inputValue('#aiQuestion'),'想学一下工具怎么用');
 await m.tap('#aiClose');await m.tap('.doors a[href="#install"]');
 await m.tap('#match');a(await m.isHidden('#aiBubble'));a(await m.isVisible('#moDialog .mo-pick'));
 await m.tap('[data-dismiss]');await m.waitForSelector('#aiBubble');await m.tap('#moCheck');a(await m.isVisible('#installCheck .ic-step'));
 await m.tap('[data-cmd=quickAsk]');a(await m.isVisible('#aiConsult:modal'));
 await m.tap('#aiClose');a(await m.isVisible('#installCheck'));a(await m.isHidden('#aiBubble'));
 await m.tap('#installCheck [data-cmd=close]');await m.waitForSelector('#aiBubble');
 // A phone is not the computer to be installed. Never query its detailed architecture.
 a.equal(await read(m),0);a.equal(calls.length,total+1);
 for(const url of ['/#learn','/#growth','/install/']){
  await m.goto(origin+url);await m.waitForSelector('#aiBubble');
  a.equal(await m.locator('[data-ai-consult]').count(),1);
  for(const [w,h] of [[320,568],[390,844],[741,740],[844,390]])await fit(m,w,h);
 }
 // A reply indicator must still fit beside the theme switch and the menu.
 await m.route('**/support/api/list',r=>r.fulfill({json:{items:[{unread:true}]}}));
 await m.evaluate(()=>localStorage.setItem('miaowu.replyMarker','1'));
 await m.goto(origin+'/');
 await m.waitForSelector('.directDesk.hasNote');
 a.match(await m.getAttribute('.directDesk','aria-label'),/新回复/);
 for(const hash of ['#home','#install']){
  await m.goto(origin+'/'+hash);
  for(const w of [320,375,390,451,768])await fit(m,w,780);
 }
 const lesson=await start(390,'/#learn','Android');
 for(const hash of ['learn','learn/discuss','growth','growth/journal','ai','study']){
  await lesson.goto(origin+'/#'+hash);
  await lesson.waitForSelector('body.on-home .doors');
  a.equal(new URL(lesson.url()).hash,'#home');
  a.equal(await lesson.locator('.doors [aria-disabled=true]:not([href])').count(),2);
  a.equal(await lesson.locator('a[href^="#learn"],a[href^="#growth"]').count(),0);
  a.equal(await lesson.locator('#examples:visible,#community:visible,#journal:visible,#library:visible').count(),0);
 }
 await lesson.goto(origin+'/#install/lesson');
 await lesson.click('#moDialog [data-book=lesson]');
 await lesson.waitForSelector('#msField-date:visible');
 a.match(await lesson.inputValue('#msField-product'),/实操教学/);
 a.equal(await lesson.isChecked('#msConsent'),false);
 await lesson.tap('#msClose');
 a.equal(calls.length,total+1);
 console.log('PASS floating consultation, '+sizes.length+' viewports, both themes, keyboard, drag, unread reply, draft, rotation, touch, videos, return to wizard, paused sections and paid lessons');
};
