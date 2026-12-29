const {spawn}=require('node:child_process'),crypto=require('node:crypto'),path=require('node:path'),{chromium}=require('playwright');
const env={...process.env,TEST_PORT:'3866',TRIAL_PASS:process.env.TRIAL_PASS||String(crypto.randomInt(1000000000,9999999999)),TRIAL_SIGNING_KEY:crypto.randomBytes(32).toString('hex')};
const base=env.TEST_URL||'http://127.0.0.1:3866',proc=env.TEST_URL?null:spawn(process.execPath,[path.resolve(__dirname,'../dist/server.mjs')],{env,windowsHide:true,stdio:'inherit'});
(async()=>{let b;
 try{
 b=await chromium.launch({channel:'chrome',headless:true,args:['--mute-audio']});
 const c=await b.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
 const p=await c.newPage();p.setDefaultTimeout(6000);
 p.on('pageerror',e=>console.log('error',e.message,e.stack?.slice(0,220)));
 p.on('console',m=>{if(m.type()==='error')console.log('console',m.text().slice(0,200))});
 p.on('response',r=>{if(r.status()>=400)console.log('HTTP',r.status(),r.url().slice(0,120))});
 const shot=async n=>{await p.waitForTimeout(550);await p.screenshot({path:path.resolve(__dirname,n+'.jpg'),quality:86});};
 await p.goto(base+'/#install');await shot('gate');
 await p.locator('[name=passcode]').fill(env.TRIAL_PASS);
 await p.locator('[name=passcode]').press('Enter');await p.waitForSelector('#match'); await shot('entry');
 await p.locator('#match').click();await shot('multi');
 await p.locator('#installCheck [name=jobs][value=write]+span').click();await p.locator('[name=wishes][value=trial]+span').click();await p.locator('[data-cmd=next]').click();await shot('device');
 await p.locator('[data-cmd=detect]').click();await shot('detected');
 for(const [name,route] of Object.entries({full:'/full/#install',home:'/full/',edit:'/full/?edit=1#install',intro:'/#install/codex/cc'})){
  await p.goto(base+route);await shot(name);console.log(name,p.url(),await p.locator('body').innerText().then(x=>x.slice(0,135)));
 }
 await p.setViewportSize({width:1366,height:820});await p.goto(base+'/#install');await shot('pc');
 }finally{await b?.close();proc?.kill()}
})().catch(e=>{console.log(e.message.slice(0,400));process.exitCode=1})
