'use strict';
// Loopback only. Real HTTP session and hold, plus a synthetic aggregate for layout checks.
const {chromium}=require('playwright'),a=require('node:assert/strict');
const {spawn}=require('node:child_process'),{once}=require('node:events');
const fs=require('node:fs'),os=require('node:os'),net=require('node:net'),path=require('node:path');
const {randomBytes}=require('node:crypto');
const root=path.resolve(__dirname,'..'),out=path.join(root,'mail-admin-stage/qa');
const random=()=>randomBytes(32).toString('hex');
(async()=>{
 const {hash}=await import('../rollout/inbox/store.mjs');
 fs.mkdirSync(out,{recursive:true});
 const probe=net.createServer().listen(0,'127.0.0.1');await once(probe,'listening');
 const port=probe.address().port;await new Promise(resolve=>probe.close(resolve));
 const origin='http://127.0.0.1:'+port,secret=random(),dir=fs.mkdtempSync(path.join(os.tmpdir(),'mw-audit-'));
 const env={TEST_PORT:String(port),APP_ORIGIN:origin,VISITOR_KEY:random(),DESK_HASH:hash(secret),INBOX_KEY:random(),INBOX_DIR:dir,RGAI_AI_ENABLED:'0'};
 for(const k of ['SystemRoot','TEMP','TMP','PATH'])if(process.env[k])env[k]=process.env[k];
 let server,browser;
 try{
  server=spawn(process.execPath,[path.join(root,'rollout/dist-live/server.mjs')],{env,stdio:['ignore','pipe','inherit'],windowsHide:true});
  await Promise.race([once(server.stdout,'data'),once(server,'exit').then(()=>{throw Error('local server stopped')})]);
  const audit='/desk/api/outlook-audit',suspend='/desk/api/outlook-hold';
  a.equal((await fetch(origin+audit)).status,401);
  a.equal((await fetch(origin+'/desk/api/outlook-history')).status,401);
  a.equal((await fetch(origin+suspend,{method:'POST'})).status,401);
  browser=await chromium.launch({channel:'chrome',headless:true,args:['--mute-audio']});
  const errors=[],p=await browser.newPage({locale:'zh-CN',reducedMotion:'reduce',serviceWorkers:'block'});
  p.setDefaultTimeout(6500);p.on('pageerror',e=>errors.push(e.message.slice(0,120)));
  let state='live';
  await p.route('**/*',async r=>{
   const u=r.request().url();
   if(u===origin+audit&&state!=='live'){
    const now=Date.now(),summary={schema:2,generatedAt:now,total:30,checked:30,pending:20,flagged:0,markedUsed:0,
     reviewed:20,unchanged:0,oldestCheckAt:now-3600000,latestReviewAt:now-600000,links:10,opened:1,closed:0,expired:0,stale:state==='stale',
     healthy:28,reauth:2,invalidGrant:2,syncErrors:0,linkedIssues:2,completeAudits:20,audited:20,latestAuditAt:now-1800000,externalEvidence:0};
    for(const name of ['inbox','sent','junk','archive','deleted','drafts']){
     summary[name+'Done']=20;summary[name+'Count']=name==='inbox'?85:0
    }
    if(state==='partial'){summary.completeAudits=0;summary.archiveDone=0}
    return r.fulfill({json:{asOf:now,summary,hold:null,issued:2,available:8,recent:[{order:'MO-000002',at:now},{order:'MO-000001',at:now-40000}]}})
   }
   if(u.startsWith(origin+'/')||u.startsWith('blob:')||u.startsWith('data:'))return r.continue();
   errors.push('external request');return r.abort()
  });
  await p.goto(origin+'/desk/#outlook-audit');
  await p.fill('#secret',secret);await p.click('#loginForm button');
  const panel=p.locator('#mailAudit');
  await panel.getByText(/邮栈汇总暂不可用/).waitFor();
  a.equal(await p.getAttribute('#outlookPoolSettings','aria-pressed'),'true');
  a.equal(await p.isVisible('#workDialog'),false);
  a.match(await panel.innerText(),/暂不可用/);
  a.equal(await p.locator('#poolLinks').isVisible(),false);
  state='summary';await p.click('#refresh');await panel.locator('.maPending').waitFor();
  a.deepEqual(await panel.locator('.maStats b').allTextContents(),['8','2','1','20']);
  a.match(await panel.innerText(),/2 条未撤销/);a.match(await panel.innerText(),/85 封/);
  a.match(await panel.innerText(),/invalid_grant/);
  a.equal(await panel.locator('#maFolders tbody tr').count(),6);
  a((await panel.innerText()).includes('MO-000002'));
  for(const width of [1440,960,768,390,320]){
   await p.setViewportSize({width,height:width>400?910:760});
   await p.evaluate(()=>document.fonts.ready);
   a(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'layout overflow at '+width);
   await p.screenshot({path:path.join(out,'audit-'+width+'.png'),animations:'disabled',fullPage:true})
  }
  await panel.getByText('查看复核依据',{exact:true}).click();
  await panel.getByText('查看后状态未变').waitFor();
  await p.fill('#maOrder','MO-000079');await p.press('#maOrder','Enter');
  await panel.getByText(/未找到对应/).waitFor();
  await panel.getByText('清除',{exact:true}).click();
  await panel.getByText('暂无发卡记录。').waitFor();
  state='partial';await p.click('#refresh');await panel.getByText(/20 份文件夹审计未完成/).waitFor();
  a.match(await panel.locator('#maFolders tr').filter({hasText:'归档'}).innerText(),/—/);
  state='stale';await p.click('#refresh');await panel.getByText(/汇总已超过/).waitFor();
  a.equal(await panel.locator('.maPending').count(),0);
  await p.click('#maPool');await p.waitForSelector('#poolLinks');
  await p.keyboard.press('Escape');a(p.url().includes('#outlook-audit'));
  await p.click('#inboxTab');a(!p.url().includes('#outlook-audit'));
  a.equal(await panel.innerHTML(),'');
  state='live';await p.click('#outlookPoolSettings');
  await panel.getByText('暂停新发卡',{exact:true}).click();
  a(await p.isDisabled('#holdConfirm'));await p.check('#holdAck');await p.click('#holdConfirm');
  await panel.getByText(/已暂停新发卡/).waitFor();
  const res=await p.request.get(origin+audit);a.equal(res.status(),200);a.match(res.headers()['cache-control'],/no-store/);
  const data=await res.json();a.equal(data.hold.until-data.hold.at,86400000);
  a.equal((await p.request.post(origin+suspend,{headers:{Origin:'https://example.invalid'},data:{}})).status(),403);
  await p.click('#poolSettings');await p.waitForSelector('#poolLinks');
  a.match(await p.innerText('#workTitle'),/Codex/);await p.click('#workClose');
  await p.reload();await panel.getByText(/已暂停新发卡/).waitFor();
  await p.click('#logout');await p.waitForSelector('#loginForm');a.equal(await panel.innerHTML(),'');
  a.deepEqual(errors,[]);
  console.log('PASS direct URL, mobile and desktop, auth, empty/stale/valid summaries, close, hold and unrelated dialog')
 }finally{
  if(browser)await browser.close();
  if(server?.exitCode===null){const stopped=once(server,'exit');server.kill();await stopped}
  fs.rmSync(dir,{recursive:true,force:true})
 }
})().catch(e=>{console.error(e);process.exitCode=1});
