// Only uses a temporary database, a mock mail transport and an isolated local site.
const a=require('node:assert/strict'),net=require('node:net'),os=require('node:os'),path=require('node:path'),fs=require('node:fs');
const {spawn}=require('node:child_process'),{once}=require('node:events'),{randomUUID,randomBytes}=require('node:crypto');
const {chromium}=require('playwright');
const key=()=>randomBytes(32).toString('hex');
const temp=path.resolve(__dirname,'../temp');
async function main(){
 const {openDesk,day,hash}=await import('../rollout/inbox/store.mjs');
 const {prepareAccounts,staffAccounts}=await import('../rollout/inbox/accounts.mjs');
 const {policyName}=await import('../rollout/inbox/intake.mjs');
 const {dispatch}=await import('../rollout/mail/outbox.mjs');
 const {conversations}=await import('../rollout/inbox/threads.mjs');
 const {chinaDate}=await import('../rollout/inbox/booking.mjs');
 const probe=net.createServer().listen(0,'127.0.0.1');await once(probe,'listening');
 const port=probe.address().port;await new Promise(resolve=>probe.close(resolve));
 const origin='http://127.0.0.1:'+port,dir=fs.mkdtempSync(path.join(os.tmpdir(),'mw-named-'));
 const initial=key().slice(0,12),original=key(),env={...process.env,APP_ORIGIN:origin,TEST_PORT:String(port),INBOX_DIR:dir,INBOX_KEY:key(),VISITOR_KEY:key(),DESK_HASH:hash(original),RGAI_AI_ENABLED:'0'};
 for(const x of ['LISTEN_FDS','RECEIVE_MAIL','TRIAL_PASS','TRIAL_SIGNING_KEY','OPENCODE_GO_API_KEY','NODE_OPTIONS'])delete env[x];
 const store=openDesk(env),box=conversations(store);
 const people=[{name:'primary',role:'super',email:'a@example.invalid',secret:initial},{name:'helper',role:'admin',email:'b@example.invalid',secret:initial}];
 a.throws(()=>staffAccounts(store,{socket:true,origin:'https://example.invalid',env}),/Provision/);
 let server,browser,stage='provision';
 const pages=[],errors=[];
 try{
  const install=await prepareAccounts(store,people);store.tx(install);
  a.throws(()=>store.tx(install),/already exist/);
  const rows=store.all('SELECT * FROM desk_users');
  a.notEqual(rows[0].verifier,rows[1].verifier);a(!JSON.stringify(rows).includes(initial));a(!JSON.stringify(rows).includes('@example.invalid'));
  const cfg={provider:'netease',from:'noreply@163.com',to:'a@example.invalid,existing@example.invalid',auth:key()};
  store.tx(()=>store.config(cfg));
  let delivered=[],proof='';
  const poll=dispatch(store,origin,async (setup,mail)=>{delivered.push(setup.to);proof=mail.text.match(/确认码为 (\d{6})/)?.[1]||''});
  const t=Date.now()-130000;
  store.tx(()=>store.challenge(t));await poll(t);a(store.tx(()=>store.verify(proof,t)));
  store.tx(()=>store.changeState('enable'));store.tx(()=>store.stageRecipient(people[1].email));
  a.equal(store.unpack(store.setting()).to,cfg.to);a(store.setting().enabled);a.equal(store.redactedSettings().pendingTo,people[1].email);
  const oldProof=proof;
  store.tx(()=>store.challenge(t+61000));a(!store.tx(()=>store.verify(oldProof,t+61000)));
  await poll(t+61000);a.equal(delivered.at(-1),people[1].email);
  a(store.tx(()=>store.verify(proof,t+61000)));a.equal(store.redactedSettings().pendingTo,'');
  a.equal(store.unpack(store.setting()).to,cfg.to+','+people[1].email);
  const date=chinaDate(Date.now()+2*day);
  const tickets=people.map(()=>box.guest(randomUUID(),{source:'full',topic:'预约咨询',request:randomUUID(),text:'请核对安装时间',consent:true,nickname:'演示客户',disclosure:policyName,details:{product:'Codex · CC 版',system:'Windows 11',date,period:'下午'}}));
  await poll(Date.now()+40000);a.equal(delivered.at(-1),cfg.to+','+people[1].email);
  stage='server';
  server=spawn(process.execPath,[path.resolve(__dirname,'../rollout/dist-live/server.mjs')],{env,windowsHide:true,stdio:['ignore','pipe','inherit']});
  await Promise.race([once(server.stdout,'data'),once(server,'exit').then(()=>{throw Error('Server exited')})]);
  browser=await chromium.launch({channel:'chrome',headless:true,args:['--mute-audio']});
  async function page(width){
   const p=await browser.newPage({viewport:{width,height:width<600?830:870},locale:'zh-CN',isMobile:width<600,hasTouch:width<600,serviceWorkers:'block'});
   pages.push(p);p.setDefaultTimeout(6000);
   p.on('pageerror',e=>errors.push(e.message));
   await p.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());
   await p.goto(origin+'/desk/');await p.waitForSelector('#username');
   return p
  }
  async function api(p,route,body){
   return p.evaluate(async({route,body})=>{
    const r=await fetch('/desk/api/'+route,body?{method:'POST',body:JSON.stringify(body),headers:{'content-type':'application/json'}}:{});
    return [r.status,await r.json()]
   },{route,body})
  }
  async function fit(p){
   a(await p.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1),'horizontal overflow')
  }
  async function login(p,username,secret){
   await p.fill('#username',username);await p.fill('#secret',secret);await p.click('#loginForm button')
  }
  const root=await page(1280),helper=await page(390);
  await root.screenshot({path:path.join(temp,'staff-sign.jpg'),quality:90});
  await helper.screenshot({path:path.join(temp,'staff-sign-phone.jpg'),quality:90});
  a.equal((await api(root,'login',{secret:original}))[0],401);
  a.equal((await api(root,'login',{username:'local',secret:original}))[0],401);
  a.equal((await api(root,'list'))[0],401);
  const passwords=[key(),key()];
  for(const [i,p] of [root,helper].entries()){
   const u=people[i];stage=u.role+' first login and forced change';
   await login(p,u.name,initial);await p.waitForSelector('#initialForm');
   for(const endpoint of ['list','mail','accounts','alerts','files/none'])a.equal((await api(p,endpoint))[0],403);
   a.equal((await api(p,'act',{action:'claim'}))[0],403);
   await p.reload();await p.waitForSelector('#initialNext');
   a.equal((await api(p,'password',{next:initial}))[0],400);
   await p.fill('#initialNext',passwords[i]);await p.fill('#initialRepeat',passwords[i]);
   await p.click('#initialForm [type=submit]');await p.waitForSelector('#items [data-thread]');
   a.equal((await api(p,'session'))[1].user.email,u.email);
   a.equal(await p.isVisible('#mailTab'),!i);
   if(i){
    for(const [name,data] of [['mail'],['mail',{action:'clear',confirmed:true}],['accounts'],['accounts',{name:'primary',enabled:false}]])a.equal((await api(p,name,data))[0],403);
    a.equal(await p.isVisible('#notice'),false)
   }else a.equal((await api(p,'accounts'))[1].items.length,2);
   stage=u.role+' reply and booking';
   await p.click('[data-thread="'+tickets[i].id+'"]');await p.click('#take');await p.waitForSelector('#bookStart:visible');
   await p.fill('#bookStart',date+(i?'T16:00':'T14:00'));p.once('dialog',dialog=>dialog.accept());await p.click('#bookConfirm');
   await p.waitForFunction(()=>document.getElementById('bookingState').textContent.includes('已确认'));
   await p.fill('#reply','请在预约前准备好电脑。');await p.click('#sendReply');
   await p.waitForFunction(()=>document.getElementById('messages').textContent.includes('准备好电脑'));
   await p.click('#accountTab');await p.waitForSelector('#accountName');await fit(p);
   a.equal(await p.innerText('#accountName'),u.name);
   a.equal(await p.isVisible('#membersCard'),!i);
   if(!i)await p.waitForSelector('#memberList button');
   for(const width of [320,375,390,768,1280]){await p.setViewportSize({width,height:820});await fit(p)}
   a.equal((await api(p,'login',{username:u.name,secret:initial}))[0],401);
  }
  stage='mail channel trial via direct links';
  store.run("INSERT OR REPLACE INTO meta VALUES('alive',?)",String(Date.now()));
  await root.setViewportSize({width:1280,height:900});
  await root.goto(origin+'/desk/#brevo-api');await root.reload();
  await root.waitForSelector('#relayTools[open] #trySender:enabled');
  a.equal(await root.inputValue('#senderKind'),'brevo_api');
  a(await root.isHidden('#senderLogin'));a(await root.isVisible('#senderAddress'));
  await root.selectOption('#senderKind','brevo');a(await root.isVisible('#senderLogin'));
  await root.fill('#senderAuth',key());await root.selectOption('#senderKind','brevo_api');
  a.equal(await root.inputValue('#senderAuth'),'');
  await root.fill('#senderAddress','support@example.invalid');
  for(const width of [1280,760,390,320]){
   await root.setViewportSize({width,height:850});await fit(root);
   if([1280,390].includes(width))await root.screenshot({path:path.join(temp,'sender-'+width+'.jpg'),quality:84,fullPage:true,animations:'disabled'})
  }
  const credential=key();await root.fill('#senderAuth',credential);
  root.once('dialog',d=>d.accept());await root.click('#trySender');
  await root.waitForSelector('#verifyForm:visible');a(await root.isHidden('#testMail'));a(await root.isHidden('#bothRow'));
  a.equal(await root.inputValue('#senderAuth'),'');a(!JSON.stringify((await api(root,'mail'))[1]).includes(credential));
  await poll(Date.now()+500);a.equal(delivered.at(-1),people[0].email);
  a.equal(store.redactedSettings().relay,null);
  await root.click('#refresh');await root.waitForFunction(()=>document.getElementById('relayFeedback').textContent.includes('已接收'));
  await root.fill('#proof',proof);await root.click('#verifyForm button');
  await root.waitForFunction(()=>document.getElementById('senderSaved').textContent.includes('Brevo API'));
  a.equal(store.redactedSettings().relay.kind,'brevo_api');a(!store.redactedSettings().trial);
  await root.goto(origin+'/desk/#brevo');await root.waitForSelector('#relayTools[open] #senderLogin');
  a.equal(await root.inputValue('#senderKind'),'brevo');
  root.once('dialog',d=>d.accept());await root.click('#restoreSender');
  await root.waitForFunction(()=>document.getElementById('senderSaved').textContent.includes('163.com'));
  a.equal(store.redactedSettings().relay,null);await root.click('#accountTab');await root.waitForSelector('#memberList button');
  await helper.goto(origin+'/desk/#brevo-api');a(await helper.isHidden('#settings'));a(await helper.isHidden('#mailTab'));
  a.equal((await api(helper,'mail',{action:'senderTest',kind:'brevo_api',confirmed:true}))[0],403);
  stage='change one password and revoke stale sessions';
  const other=await page(1280);
  await login(other,people[1].name,passwords[1]);await other.waitForSelector('#app');
  const next=key();await helper.fill('#passwordOld',passwords[1]);await helper.fill('#passwordNext',next);await helper.fill('#passwordRepeat',next);
  await helper.click('#passwordForm [type=submit]');
  await helper.waitForFunction(()=>document.getElementById('flash').textContent.includes('密码已更新'));
  a.equal((await api(other,'list'))[0],401);
  a.equal((await api(helper,'list'))[0],200);
  stage='disable and re-enable';
  await root.click('#memberList button');await root.fill('#memberPassword',passwords[0]);await root.click('#memberConfirm [type=submit]');
  await root.waitForFunction(()=>document.getElementById('memberList').textContent.includes('已停用'));
  a.equal((await api(helper,'list'))[0],401);
  a.equal((await api(other,'login',{username:people[1].name,secret:next}))[0],401);
  await root.click('#memberList button');await root.fill('#memberPassword',passwords[0]);await root.click('#memberConfirm [type=submit]');
  await root.waitForFunction(()=>!document.getElementById('memberList').textContent.includes('已停用'));
  a.equal((await api(other,'login',{username:people[1].name,secret:next}))[0],200);
  a.equal((await api(helper,'list'))[0],401);
  a.equal((await api(root,'accounts',{name:people[0].name,enabled:false,current:passwords[0]}))[0],403);
  await root.click('#logout');await root.waitForSelector('#username');
  a.equal((await api(root,'list'))[0],401);a.deepEqual(errors,[]);
  console.log('PASS named accounts, role isolation, first login, password change, revocation, both roles book/reply, separate third mailbox proof, 3-recipient routing and browser-tested Brevo verification')
 }catch(e){console.error('Stage',stage,errors);throw e}
 finally{
  if(browser)await browser.close();
  if(server&&server.exitCode===null){const stopped=once(server,'exit');server.kill();await stopped}
  store.db.close();
  if(path.dirname(path.resolve(dir))===path.resolve(os.tmpdir())&&path.basename(dir).startsWith('mw-named-'))fs.rmSync(dir,{recursive:true,force:true})
 }
}
main().catch(e=>{console.error(e);process.exitCode=1});

