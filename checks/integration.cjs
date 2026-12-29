'use strict';
// Synthetic test. The only SMTP socket this test opens goes to a local TLS fixture.
const {SMTPServer}=require('smtp-server'),nm=require('../rollout/mail/node_modules/nodemailer');
const {chromium}=require('playwright'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const a=require('node:assert/strict'),crypto=require('node:crypto'),net=require('node:net');
const {once}=require('node:events'),{spawn}=require('node:child_process');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const here=f=>path.resolve(__dirname,'../temp',f);
const auth=crypto.randomBytes(14).toString('hex'),seen=[],errors=[];
const cert=fs.readFileSync(here('loopback-test.pem')),key=fs.readFileSync(here('loopback-test.key'));
let server,browser,receiver,store,stage='boot',origin;
function decode(raw){
 const [headers,...blocks]=raw.split(/\r?\n\r?\n/),body=blocks.join('\n');
 if(/transfer-encoding:\s*base64/i.test(headers))return Buffer.from(body,'base64').toString();
 if(!/quoted-printable/i.test(headers))return body;
 return Buffer.from(body.replace(/=\r?\n/g,'').replace(/=([A-Fa-f0-9]{2})/g,(_,n)=>String.fromCharCode(parseInt(n,16))),'latin1').toString('utf8')
}
async function run(){
 const {openDesk,hash}=await import('../rollout/inbox/store.mjs');
 const {dispatch,sendSMTP,relayAddress}=await import('../rollout/mail/outbox.mjs');
 const routes=['owner@example.invalid','helper@example.invalid'];
 const keyUser='local-only',from='portal@example.invalid',relay='smtp.example.invalid';
 const probe=net.createServer().listen(0,'127.0.0.1');await once(probe,'listening');
 const port=probe.address().port;probe.close();origin='http://127.0.0.1:'+port;
 const secret=crypto.randomBytes(28).toString('hex');
 const env={...process.env,APP_ORIGIN:origin,TEST_PORT:String(port),TRIAL_PASS:String(crypto.randomInt(1e9,1e10)),TRIAL_SIGNING_KEY:crypto.randomBytes(32).toString('hex'),DESK_HASH:hash(secret),INBOX_KEY:crypto.randomBytes(32).toString('hex'),INBOX_DIR:fs.mkdtempSync(path.join(os.tmpdir(),'miaowu-integration-'))};
 delete env.LISTEN_FDS;
 store=openDesk(env);store.seedTargets(routes.join(','));a(!store.seedTargets('else@example.invalid'));
 const pulse=()=>store.run("INSERT OR REPLACE INTO meta VALUES('alive',?)",String(Date.now()));
 pulse();const interval=setInterval(pulse,10000);interval.unref();
 for(const address of ['127.0.0.1','0.1.1.1','10.0.0.1','169.254.169.254','172.16.3.4','192.168.1.7','::1'])await a.rejects(()=>relayAddress(relay,async()=>[address]));
 receiver=new SMTPServer({secure:true,key,cert,authMethods:['LOGIN','PLAIN'],
  onAuth(x,s,cb){if(x.username!==keyUser||x.password!==auth)return cb(new Error('fake account'));cb(null,{user:keyUser})},
  onData(s,session,cb){const parts=[];s.on('data',p=>parts.push(p));s.on('end',()=>{seen.push({targets:session.envelope.rcptTo.map(r=>r.address),raw:Buffer.concat(parts).toString()});cb(null,'Accepted locally')})}
 });
 receiver.on('error',e=>errors.push('fixture '+e.code));
 await new Promise(r=>receiver.listen(0,'127.0.0.1',r));
 let tlsCount=0;
 const poll=dispatch(store,origin,(cfg,msg,id)=>sendSMTP(cfg,msg,id,{
  resolve:async host=>{a.equal(host,relay);return ['8.8.8.8']},
  createTransport:opts=>{
   a.equal(opts.host,'8.8.8.8');a.equal(opts.port,465);a(opts.secure&&opts.tls.rejectUnauthorized);a.equal(opts.tls.servername,relay);tlsCount++;
   return nm.createTransport({...opts,host:'127.0.0.1',port:receiver.server.address().port,servername:'localhost',tls:{...opts.tls,ca:cert,servername:'localhost'}})
  }
 }));
 server=spawn(process.execPath,[path.resolve(__dirname,'../rollout/dist/server.mjs')],{env,stdio:['ignore','pipe','inherit']});
 await Promise.race([once(server.stdout,'data'),sleep(4000)]);
 a.equal((await fetch(origin+'/desk/api/list')).status,401);
 a.equal((await fetch(origin+'/support/api/current')).status,401);
 browser=await chromium.launch({channel:'chrome',headless:true,args:['--mute-audio']});
 async function view(w,h){
  const ctx=await browser.newContext({viewport:{width:w,height:h},isMobile:w<800,hasTouch:w<800,serviceWorkers:'block'});
  ctx.setDefaultTimeout(5200);
  await ctx.route('**/*',r=>{const u=new URL(r.request().url());if(!/^https?:$/.test(u.protocol)||u.origin===origin)return r.continue();errors.push('external');return r.abort()});
  const p=await ctx.newPage();p.on('pageerror',e=>errors.push(e.message.slice(0,160)));p.on('dialog',d=>d.accept());return p
 }
 const shot=(p,name)=>p.screenshot({path:here(name+'.jpg'),quality:74,animations:'disabled'});
 async function width(p){a(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'horizontal overflow')}
 async function visitor(s,w){
  const p=await view(w,w<800?844:850);
  await p.goto(origin+s,{waitUntil:'domcontentloaded'});await p.fill('#key',env.TRIAL_PASS);
  await Promise.all([p.waitForNavigation({waitUntil:'domcontentloaded'}),p.locator('form [type=submit]').click()]);
  await p.locator('[data-ask-store]').first().click();await p.waitForSelector('#msSubmit:enabled');await width(p);return p
 }
 const waitText=(p,sel,sub)=>p.waitForFunction(([k,v])=>document.querySelector(k)?.textContent.includes(v),[sel,sub]);
 const click=(p,s)=>p.locator(s).click();
 const admin=await view(1150,870);
 stage='admin login';await admin.goto(origin+'/desk/');await admin.waitForSelector('#secret');await shot(admin,'desk-login');
 await admin.fill('#secret',env.TRIAL_PASS);await click(admin,'#loginForm button');await waitText(admin,'#signError','账号或密码不正确');
 await admin.fill('#secret',secret);await click(admin,'#loginForm button');await admin.waitForSelector('#mailTab');await click(admin,'#mailTab');
 await waitText(admin,'#worker','正常');a.equal(await admin.inputValue('#to'),routes.join(','));
 await shot(admin,'desk-config');await width(admin);
 await click(admin,'#presetBrevo');a.equal(await admin.inputValue('#provider'),'brevo');a(await admin.locator('#relayHost').isHidden());
 a(await admin.locator('#relayUser').evaluate(e=>e.required));a.equal(await admin.inputValue('#from'),'');a.match(await admin.getAttribute('#from','placeholder'),/已验证/);
 await admin.fill('#relayUser','login@example.invalid');await admin.fill('#auth',auth);
 await admin.setViewportSize({width:350,height:755});await width(admin);await shot(admin,'brevo-settings');
 await admin.setViewportSize({width:1150,height:870});await admin.selectOption('#provider','custom');
 a.equal(await admin.inputValue('#auth'),'');a.equal(await admin.inputValue('#relayUser'),'');a.equal(await admin.inputValue('#to'),routes.join(','));
 a.equal(seen.length,0);
 stage='activate configuration';await admin.fill('#relayHost',relay);await admin.fill('#relayUser',keyUser);
 await admin.fill('#from',from);await admin.fill('#auth',auth);await click(admin,'#configForm button[type=submit]');
 await admin.waitForSelector('#testMail:enabled');a.equal(seen.length,0);a(!JSON.stringify(store.redactedSettings()).includes(auth));
 await click(admin,'#testMail');await admin.waitForSelector('#proof');a.equal(await poll(),true);
 if(seen.length!==1)throw Error('SMTP result '+JSON.stringify(store.redactedSettings().jobs[0]));
 a.deepEqual(seen[0].targets.sort(),[...routes].sort());a(!routes.some(x=>seen[0].raw.includes(x)));
 const proof=decode(seen[0].raw).match(/确认码为 (\d{6})/)[1];
 await admin.fill('#proof',proof);a(!await admin.locator('#verifyForm').evaluate(f=>f.checkValidity()));await admin.check('#both');
 await click(admin,'#verifyForm button');await admin.waitForSelector('#toggleMail:enabled');a.equal(store.setting().enabled,0);
 await click(admin,'#toggleMail');await waitText(admin,'#mode','已启用');
 stage='guest A';const a1=await visitor('/#projects',390);
 const send=async(p,text,urgent=false)=>{
  await p.fill('#msInput',text);if(urgent)await p.check('#msUrgent');if(await p.locator('#msConsent').isVisible()){await p.click('#msAuto');await p.selectOption('#msField-product',{label:urgent?'办公实操 · ¥129':'Codex · CC 版'});await p.selectOption('#msField-member',{index:1});await p.fill('#msNickname','演示客户');await p.check('#msConsent')}await click(p,'#msSubmit');await waitText(p,'#msLog',text)
 };
 await a1.fill('#msInput','确认前不会记录');a(!await a1.locator('#msSend').evaluate(f=>f.checkValidity()));a.equal(store.get('select count(*) n from cases').n,0);
 await shot(a1,'guest-entry');
 await send(a1,'甲方的私密示例问句');a(await poll());a.equal(seen.length,2);await send(a1,'补充一条');a.equal(await poll(),false);
 const caseID=store.get('select id from cases').id;
 await shot(a1,'guest-a');
 stage='guest B';const b=await visitor('/full/#install',1280);a.equal(await b.locator('#msLog').innerText(),'');await send(b,'乙方的示例',true);a(await poll());a.equal(seen.length,3);
 const cross=await b.evaluate(async id=>(await fetch('/support/api/send',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({consent:true,text:'试图写入非本人会话',request:crypto.randomUUID(),id})})).status,caseID);a.equal(cross,404);
 const {simpleParser}=require('../rollout/mail/node_modules/mailparser');
 for(const [i,msg] of seen.entries()){const body=(await simpleParser(msg.raw)).text;if(!i)a(!/甲方|乙方|补充/.test(body));else{a(body.includes(i===1?'甲方':'乙方'));a(!body.includes(i===1?'乙方':'甲方'));a(body.includes(i===1?'Codex · CC 版':'办公实操 · ¥129'));a(!body.includes(i===1?'办公实操 · ¥129':'Codex · CC 版'));a(body.includes('MW-00000'+i))}a(body.includes(origin+'/desk/'));a(!body.includes(caseID));a(!msg.raw.includes('Bcc:'))}
 stage='admin reply';await click(admin,'#inboxTab');await click(admin,'#refresh');await admin.waitForSelector('button[data-thread="'+caseID+'"]');
 await click(admin,'button[data-thread="'+caseID+'"]');await waitText(admin,'#messages','甲方');await click(admin,'#take');await admin.waitForSelector('#reply');
 await admin.fill('#reply','客服演示回复甲方');await click(admin,'#sendReply');await waitText(admin,'#messages','客服演示');
 await shot(admin,'desk-inbox');await click(a1,'#msRefresh');await waitText(a1,'#msLog','客服演示');await click(b,'#msRefresh');a(!(await b.innerText('#msLog')).includes('甲方'));
 await shot(a1,'guest-reply');
 stage='pause';await admin.setViewportSize({width:375,height:812});await width(admin);await shot(admin,'mobile-inbox');
 await click(admin,'#mailTab');await width(admin);await shot(admin,'mobile-settings');await click(admin,'#toggleMail');await waitText(admin,'#mode','暂停');
 await send(a1,'暂停提醒后测试');a.equal(await poll(),false);a.equal(seen.length,3);
 await click(admin,'#clearMail');await admin.waitForSelector('#relayHost');a.equal(store.redactedSettings().configured,false);
 await click(admin,'#logout');await admin.waitForSelector('#secret');a.equal(await admin.evaluate(async()=>(await fetch('/desk/api/list')).status),401);
 clearInterval(interval);a.deepEqual(errors,[]);a.equal(tlsCount,3);
 console.log('PASS Chromium, two editions, two guests, access boundaries, consent, dual BCC, 3 TLS loopback messages, OTP, enable, pause, clear, admin reply and logout');
}
run().catch(e=>{console.error(stage,e.message.slice(0,430),errors.slice(0,3));process.exitCode=1}).finally(async()=>{await browser?.close();server?.kill();receiver?.close();store?.db.close()});
