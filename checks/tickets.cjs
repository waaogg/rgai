'use strict';
// Test-only isolated HTTP server. No external traffic or real recipients.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto'),net=require('node:net'),a=require('node:assert/strict');
const {once}=require('node:events'),{spawn}=require('node:child_process'),{chromium}=require('playwright');
const dir=x=>path.resolve(__dirname,'../temp',x),sample=x=>fs.readFileSync(dir('sample.'+x));
let browser,server,stage='start',store,client,errors=[];
const wait=(p,selector,word)=>p.waitForFunction(([s,w])=>document.querySelector(s)?.textContent.includes(w),[selector,word]);
const shot=(p,x)=>p.screenshot({path:dir(x+'.jpg'),quality:80,animations:'disabled'});
async function run(){
 const {openDesk,hash,day}=await import('../rollout/inbox/store.mjs');
 const {conversations}=await import('../rollout/inbox/threads.mjs');
 const {parseUpload}=await import('../rollout/files/attachments.mjs');
 const trial=String(crypto.randomInt(1e9,1e10)),secret=crypto.randomBytes(32).toString('hex');
 const probe=net.createServer().listen(0,'127.0.0.1');await once(probe,'listening');const port=probe.address().port;probe.close();
 const origin='http://127.0.0.1:'+port,env={...process.env,APP_ORIGIN:origin,TEST_PORT:String(port),TRIAL_PASS:trial,TRIAL_SIGNING_KEY:crypto.randomBytes(32).toString('hex'),DESK_HASH:hash(secret),INBOX_KEY:crypto.randomBytes(32).toString('hex'),INBOX_DIR:fs.mkdtempSync(path.join(os.tmpdir(),'mw-qa-'))};delete env.LISTEN_FDS;
 store=openDesk(env);
 stage='R2 migration';
 const old=conversations(store).guest('old-guest',{source:'friend',topic:'其他问题',text:'测试迁移',request:crypto.randomUUID(),consent:true});
 store.db.exec('DROP TABLE ticket_info; DROP TABLE milestones; DROP TABLE attachments; CREATE UNIQUE INDEX one_active ON cases(owner) WHERE status<>\'closed\'');store.db.close();
 store=openDesk(env);const manager=conversations(store);
 const legacy=manager.current('old-guest');a.equal(legacy.id,old.id);a(legacy.consented);a.equal(legacy.messages[0].text,'测试迁移');a(legacy.code);
 const also=manager.guest('old-guest',{id:old.id,text:'无需再确认',request:crypto.randomUUID()});a.equal(also.messages.length,2);a.equal(also.code,legacy.code);
 a.throws(()=>manager.guest('old-guest',{source:'friend',text:'另一张工单',topic:'预约咨询',request:crypto.randomUUID()}),e=>e.publicStatus===400);
 console.log('PASS R2 migration and consent scope');
 stage='document validation';
 const parse=async(name,buffer)=>{
  const form=new FormData();form.append('entry','{}');form.append('uploads',new Blob([buffer]),name);
  const r=new Response(form);return parseUpload(Buffer.from(await r.arrayBuffer()),r.headers.get('content-type'))
 };
 for(const ext of ['docx','xlsx','pptx','pdf'])a.equal((await parse('文档.'+ext,sample(ext))).uploads.length,1);
 for(const [name,data] of [['file.exe',Buffer.from('dummy')],['wrong.jpg',Buffer.from('not a photo')],['wrong.pdf',Buffer.from('not a pdf')],['sample.docx',sample('docx-unsafe')],['wrong.pptx',sample('xlsx')],['bad.log',Buffer.from('MZ')],['empty.txt',Buffer.alloc(0)],['large.txt',Buffer.alloc(10*1024*1024+1,65)]])await a.rejects(()=>parse(name,data),e=>[400,422,413,415].includes(e.publicStatus));
 console.log('PASS Office/PDF, disallowed type, empty, too large, bad photo, incompatible document');
 stage='start browser';
 server=spawn(process.execPath,[path.resolve(__dirname,'../rollout/dist/server.mjs')],{env,stdio:['ignore','pipe','inherit']});await once(server.stdout,'data');
 browser=await chromium.launch({channel:'chrome',headless:true,args:['--mute-audio']});
 async function view(w,s){
  const p=await browser.newPage({viewport:{width:w,height:w<600?840:880},serviceWorkers:'block',hasTouch:w<600,isMobile:w<600});p.setDefaultTimeout(6900);
  await p.route('**/*',r=>{const u=new URL(r.request().url());if(!/^https?:$/.test(u.protocol)||u.origin===origin)return r.continue();errors.push('external');return r.abort()});
  p.on('pageerror',e=>errors.push(e.message.slice(0,150)));p.on('dialog',d=>d.accept());
  await p.goto(origin+s,{waitUntil:'domcontentloaded'});
  if(s==='/desk/'){await p.fill('#secret',secret);await p.click('#loginForm button');await p.waitForSelector('#mailTab');return p}
  await p.fill('#key',trial);await Promise.all([p.waitForNavigation({waitUntil:'domcontentloaded'}),p.click('form [type=submit]')]);
  await p.locator('[data-ask-store]').first().click();await p.waitForSelector('#msSubmit:enabled');return p
 }
 client=await view(390,'/#install');
 const p=client,b=await view(1080,'/full/#install'),admin=await view(1130,'/desk/');
 const file=(s)=>({name:'问题说明.txt',mimeType:'text/plain',buffer:Buffer.from(s)});
 const shotPath=path.resolve(__dirname,'../rollout/ocr/fixtures/w10cn.png');
 const current=(ctx,id='')=>ctx.evaluate(async id=>(await (await fetch('/support/api/current?id='+encodeURIComponent(id))).json()).thread,id);
 const access=(ctx,url)=>ctx.evaluate(async url=>{const r=await fetch(url);return [r.status,r.headers.get('Content-Disposition'),r.headers.get('Content-Type'),(await r.arrayBuffer()).byteLength]},url);
 const overflow=async(ctx)=>a(await ctx.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2&&[...document.querySelectorAll('#miaSupport[open],#msFields,#msLog,.mwSlot,.mwSent,#replyArea')].every(e=>!e.clientWidth||e.scrollWidth<=e.clientWidth+4)),'overflow');
 stage='create with attachments';
 await p.click('#msAuto');
 await p.selectOption('#msField-product',{index:1});await p.selectOption('#msField-member',{index:1});await p.fill('#msNickname','演示客户');await p.check('#msConsent');await p.fill('#msInput','文档与截图测试');await p.setInputFiles('#msImageInput',shotPath);
 await p.setInputFiles('#msDocumentInput',[file('这里是测试用日志'),{name:'示例.pdf',mimeType:'application/pdf',buffer:sample('pdf')}]);
 a(await p.isChecked('#msConsent'));a.equal(await p.locator('.mwSlot').count(),3);a.equal(await current(p),null);await shot(p,'ticket-preview');
 await p.click('.mwSlot .mwRemove >> nth=2');a.equal(await p.locator('.mwSlot').count(),2);
 await p.click('.mwThumb');await p.waitForSelector('.mwPicture[open]');await p.click('.mwPicture button');a.equal(await current(p),null);
 await p.click('#msSubmit');await wait(p,'#msLog','文档与截图测试');
 const first=await current(p);a.equal(first.messages[0].files.length,2);a(!await p.locator('#msConsent').isVisible());
 const id=first.id,doc=first.messages[0].files[1],photo=first.messages[0].files[0];a.equal(doc.name,'问题说明.txt');a(photo.image);
 await p.locator('.mwPicButton').click();await p.waitForFunction(()=>document.querySelector('.mwPicture img')?.naturalWidth>0);await p.click('.mwPicture button');
 await shot(p,'ticket-view');await overflow(p);
 stage='ownership';
 const url='/support/api/files/'+doc.id;
 const grant=await access(p,url);a.equal(grant[0],200);a.match(grant[1],/^attachment/);a.equal(grant[3],Buffer.byteLength('这里是测试用日志'));
 a.equal((await access(b,url))[0],404);a.equal((await access(b,'/support/api/files/'+photo.id+'?view=thumb'))[0],404);
 a.equal((await access(b,'/desk/api/files/'+doc.id))[0],401);a.equal((await access(b,'/support/api/current?id='+id))[0],404);
 a.equal((await access(admin,'/desk/api/files/'+doc.id))[0],200);
 a.equal((await fetch(origin+url)).status,401);
 const encrypted=store.get('SELECT payload,private_name FROM attachments WHERE id=?',doc.id);a(!Buffer.from(encrypted.payload).includes('这里是测试用日志'));a(!encrypted.private_name.includes('问题说明'));
 stage='followup';
 await p.fill('#msInput','接着问一下');await p.click('#msSubmit');await wait(p,'#msLog','接着问一下');a.equal((await current(p)).messages.length,2);
 await p.click('#msClose');await p.reload({waitUntil:'domcontentloaded'});await p.locator('[data-ask-store]').first().click();await wait(p,'#msTitle',first.code);a(!await p.locator('#msConsent').isVisible());
 await p.setInputFiles('#msDocumentInput',file('只有附件'));await p.click('#msSubmit');await p.waitForFunction(()=>document.querySelectorAll('#msLog .mwDownload').length===3);a.equal((await current(p)).messages.at(-1).text,'');
 stage='admin reply';
 await admin.click('#refresh');await admin.fill('#searchTicket',first.code);await admin.click('[data-thread="'+id+'"]');await wait(admin,'#messages','接着问一下');
 await admin.setViewportSize({width:375,height:790});
 await admin.fill('#reply','按图中位置查看');await admin.setInputFiles('#deskImageInput',shotPath);
 await admin.setInputFiles('#deskDocumentInput',{name:'处理说明.docx',mimeType:'application/octet-stream',buffer:sample('docx')});
 const beforeClaim=(await current(p,id)).messages.length;
 await admin.click('#take');await admin.waitForSelector('#take',{state:'hidden'});
 a.equal(await admin.inputValue('#reply'),'按图中位置查看','Claiming a ticket must not discard the draft');
 a.equal(await admin.locator('#deskPick .mwSlot').count(),2);
 a.equal((await current(p,id)).messages.length,beforeClaim,'Claiming must not send a draft');
 await overflow(admin);await admin.click('#sendReply');await wait(admin,'#messages','按图中位置查看');
 a.equal(await admin.inputValue('#reply'),'');a.equal(await admin.locator('#deskPick .mwSlot').count(),0);
 await admin.setViewportSize({width:1130,height:880});await shot(admin,'ticket-staff');
 await p.click('#msRefresh');await wait(p,'#msLog','处理说明.docx');a.equal((await current(p)).messages.at(-1).files.length,2);
 await overflow(p);await overflow(admin);
 stage='parallel tickets';
 await p.click('#msNew');a(await p.isVisible('#msConsent'));a(!await p.isChecked('#msConsent'));await p.fill('#msInput','第二个独立问题');
 await p.click('#msAuto');
 await p.selectOption('#msField-product',{index:1});await p.selectOption('#msField-member',{index:1});await p.fill('#msNickname','演示客户');await p.check('#msConsent');await p.click('#msSubmit');await wait(p,'#msLog','第二个独立问题');const second=await current(p);a.notEqual(second.code,first.code);
 await p.click('#msMine');await p.waitForSelector('[data-ticket="'+id+'"]');await shot(p,'ticket-list');a.equal(await p.locator('.msTicket').count(),2);await p.click('[data-ticket="'+id+'"]');await wait(p,'#msTitle',first.code);
 a(!(await p.innerText('#msLog')).includes('第二个独立问题'));a(!await p.isVisible('#msConsent'));
 await p.click('#msResolve');await wait(p,'#msState','已结束');await p.click('#msSubmit');await wait(p,'#msState','待接手');a(!await p.isVisible('#msConsent'));a.equal((await current(p,id)).code,first.code);
 for(const w of [320,375,430,760,1220]){await p.setViewportSize({width:w,height:700});await overflow(p);await admin.setViewportSize({width:w,height:790});await overflow(admin)}
 stage='retry and cleanup';
 const checks=await p.evaluate(async id=>{
  const post=async(req,txt)=>{const form=new FormData();form.append('entry',JSON.stringify({id,text:'重试测试',request:req}));form.append('uploads',new File([txt],'note.txt'));return (await fetch('/support/api/send',{method:'POST',body:form})).status};
  const req=crypto.randomUUID();return [await post(req,'相同'),await post(req,'相同'),await post(req,'不同')];
 },id);
 a.deepEqual(checks,[200,200,409]);a.equal((await current(p,id)).messages.filter(m=>m.text==='重试测试').length,1);
 a.equal(store.get('SELECT count(*) total FROM attachments').total,6);
 store.cleanup(Date.now()+9*day);a(store.get('SELECT count(*) total FROM attachments').total>0);store.cleanup(Date.now()+32*day);a.equal(store.get('SELECT count(*) total FROM attachments').total,0);
 a.equal((await access(p,url))[0],404);a.deepEqual(errors,[]);
 console.log('PASS browser tickets, consent once, reload, separate issues, lifecycle, owner checks, attachments, preview, download, desk transfer, search, retry, retention and 5 widths');
}
run().catch(async e=>{console.error(stage,e.message.slice(0,440),errors.slice(0,4));if(client)await shot(client,'ticket-failure');process.exitCode=1}).finally(async()=>{await browser?.close();server?.kill();store?.db.close()});
