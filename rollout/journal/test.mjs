// Offline browser fixture. Only loopback requests reach this in-memory Worker fixture.
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
import {setTimeout as delay} from 'node:timers/promises';
import {patchFiles,patchJournal} from './transform.mjs';
import assert from 'node:assert/strict';
const require=createRequire(import.meta.url);
const {chromium}=require('playwright');

const store=new Map();
const BUCKET={
 async head(k){return store.get(k)??null},
 async get(k,opts={}){
   const item=store.get(k);
   if(!item)return null;
   if(opts.onlyIf&&opts.onlyIf.etagMatches!==item.etag)return item;
   const r=opts.range;
   return {...item,body:r?item.data.subarray(r.offset,r.offset+r.length):item.data}
 },
 async put(k,b,{onlyIf,httpMetadata}){
   const old=store.get(k);
   if(onlyIf&&((onlyIf.etagDoesNotMatch==='*'&&old)||(onlyIf.etagMatches&&onlyIf.etagMatches!==old?.etag)))return null;
   const data=Buffer.from(await new Response(b).arrayBuffer());
   const etag=createHash('sha256').update(data).digest('hex').slice(0,32);
   const item={etag,httpEtag:'"'+etag+'"',size:data.length,httpMetadata,data};
   store.set(k,item);return item;
 }
};
const env={BUCKET};
export const launch=()=>chromium.launch({channel:'chrome',headless:true,args:['--mute-audio']});
export const context=async (browser,version,width=1280,logged=true)=>{
 const c=await browser.newContext({viewport:{width,height:width<700?800:900},isMobile:width<700,hasTouch:width<700,serviceWorkers:'block'});
 c.setDefaultTimeout(4300);
 c.issues=[];c.logs=[];c.lag=0;
 c.on('page',p=>p.on('pageerror',e=>c.issues.push(e.message)));
 const server=createServer(async (req,res)=>{
   try{
    const method=req.method,headers=new Headers(req.headers);
    const url=new URL(req.url,c.origin);
    if(url.origin!==c.origin||headers.get('host')!==url.host){res.writeHead(400);res.end();return}

    if(version==='v28'&&logged)headers.set('oai-authenticated-user-id','local-fixture');
    const chunks=[];for await (const chunk of req)chunks.push(chunk);
    const body=chunks.length?Buffer.concat(chunks):null;
    if(method==='PUT'&&c.lag)await delay(c.lag);
    const r=await (version==='preview'?preview:v28).fetch(new Request(url,{method,headers,body}),env);
    c.logs.push({method,url:url.pathname,status:r.status,revision:headers.get('X-Draft-Revision')});
    res.writeHead(r.status,Object.fromEntries(r.headers));
    res.end(Buffer.from(await r.arrayBuffer()));
   }catch(e){c.issues.push(String(e));res.writeHead(500);res.end()}
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));server.unref();
 c.origin='http://127.0.0.1:'+server.address().port;
 c.on('close',()=>{server.close();server.closeAllConnections()});
 await c.route('**/*',route=>new URL(route.request().url()).origin===c.origin?route.continue():route.abort());
 return c;
};
export async function visit(c,hash,path='/'){
 const p=await c.newPage();await p.goto(c.origin+path+'#'+hash,{waitUntil:'domcontentloaded'});return p;
}
export const go=async (p,h)=>{await p.evaluate(hash=>{location.hash=hash},h);await p.waitForTimeout(100)};
const fixture='https://review.invalid';
const raw=readFileSync('v28/worker/index.js','utf8');
const html=JSON.parse(raw.split('\n')[0].slice(11,-1));
const transformed='const html='+JSON.stringify(patchJournal(html))+';'+patchFiles(raw).slice(raw.indexOf('\n'));
const v28=(await import('data:text/javascript;base64,'+Buffer.from(transformed).toString('base64'))).default;
const preview=(await import('data:text/javascript;base64,'+Buffer.from(transformed.replace("offline=location.protocol==='file:'","offline=true")).toString('base64'))).default;
const get=async path=>Buffer.from(await (await v28.fetch(new Request(fixture+path),{})).arrayBuffer());
const f1={name:'sample.mp4',mimeType:'video/mp4',buffer:await get('/intro.mp4')};
const f2={name:'other.mp4',mimeType:'video/mp4',buffer:await get('/codex-qa-short.mp4')};
const headers={'oai-authenticated-user-id':'local-fixture',Origin:fixture,'Sec-Fetch-Site':'same-origin','X-RGAI-Edit':'1','Content-Type':'text/plain'};
const put=async (body,extra={})=>v28.fetch(new Request(fixture+'/files/ai/notes',{method:'PUT',headers:{...headers,'Content-Length':String(Buffer.byteLength(body)),...extra},body}),env);
assert.equal((await put('{}')).status,428);
assert.equal((await put('{}',{'X-Draft-Revision':'new'})).status,422);
assert.equal((await put('x'.repeat(1000001),{'X-Draft-Revision':'new'})).status,413);
const browser=await launch(),c=await context(browser,'v28'),d={issues:c.issues};
try{
 const txt='#writing textarea';
 const local=await context(browser,'preview',390,false);
 const phone=await visit(local,'growth/journal');
 await phone.locator('#manager input').check();await phone.click('#edit');await phone.fill(txt,'本机预览');await phone.click('#saveNote');
 await phone.waitForSelector('#noteView');await go(phone,'home');await go(phone,'growth/journal');
 assert.equal(await phone.innerText('#noteView'),'本机预览');
 assert.equal(local.logs.some(r=>r.url.startsWith('/files/')),false);
 assert.deepEqual(local.issues,[]);await local.close();d.preview='saved to browser storage only';
 const start=async(path='/')=>{const p=await visit(c,'growth/journal',path);await p.locator('#manager input').check();await p.locator('#edit:enabled').waitFor();return p};
 const edit=async(p,s)=>{await p.click('#edit');await p.fill(txt,s)};
 const save=async p=>{await p.click('#saveNote');await p.locator('#writing').waitFor({state:'hidden'})};
 const read=p=>p.textContent('#noteView');
 const a=await start();
 c.lag=600;
 await edit(a,'A-1');await a.click('#saveNote');
 assert.equal(await a.locator(txt).isEditable(),false);
 assert.equal(await a.locator('#cancelNote').isEnabled(),false);
 await a.locator('#writing').waitFor({state:'hidden'});assert.equal(await read(a),'A-1');
 d.pending='read-only and cancellation disabled';
 await edit(a,'A-3');await go(a,'home');c.lag=0;
 const b=await start('/?edit=1');
 await edit(b,'B-1');await save(b);
 await go(a,'growth/journal');await a.locator('#edit:enabled').waitFor();
 assert.equal(await read(a),'B-1');await a.click('#edit');
 assert.equal(await a.inputValue(txt),'A-3');
 assert.equal(await a.locator('#saveNote').isEnabled(),false);
 assert.equal(await a.innerText('.note-conflict pre'),'B-1');
 d.stale='old draft retained; remote version visible and stale save blocked';
 await a.fill(txt,'merged A+B');
 a.once('dialog',dialog=>dialog.accept());await a.click('#rebaseNote');await save(a);
 const fresh=await start();assert.equal(await read(fresh),'merged A+B');
 await edit(b,'B-2');await b.click('#saveNote');await b.waitForSelector('.note-conflict');
 assert.equal(await b.innerText('.note-conflict pre'),'merged A+B');
 assert.equal(await b.inputValue(txt),'B-2');
 assert.equal(await b.locator('#saveNote').isEnabled(),false);d.directConflict='409 retained draft';
 const count=()=>c.logs.filter(l=>l.method==='PUT').length;
 for(const n of [0,1]){
  const clip=p=>p.locator('#clips .clip').nth(n);
  const choose=async (p,f)=>{await clip(p).locator('input[type=file]').setInputFiles(f)};
  const publish=async p=>{let req=p.waitForResponse(r=>r.request().method()==='PUT');await clip(p).locator('.clip-save:enabled').click();return (await req).status()};
  const before=count();
  await choose(a,{...f1,buffer:f1.buffer.subarray(0,128)});
  assert.match(await clip(a).locator('p').innerText(),/原视频未更改/);
  await choose(a,{...f1,buffer:f1.buffer.subarray(0,1024)});
  await a.waitForFunction(i=>document.querySelectorAll('#clips .clip p')[i].innerText.includes('无法预览'),n);
  await choose(a,f1);await clip(a).locator('.clip-save:enabled').waitFor();assert.equal(count(),before);
  assert.equal(await publish(a),204);
  await choose(b,f2);assert.equal(await publish(b),409);
  await b.waitForFunction(i=>document.querySelectorAll('#clips .clip p')[i].innerText.includes('本地预览已保留'),n);
  assert.equal(await clip(b).locator('.clip-save').innerText(),'确认替换新版');
  assert.equal(await publish(b),204);
  assert.equal(await clip(b).locator('.journal-proof').isVisible(),false);
  const writes=c.logs.filter(l=>l.method==='PUT').slice(before);
  assert.equal(writes.length,3);assert.deepEqual(writes.map(l=>l.status),[204,409,204]);
  assert.deepEqual(writes.slice(0,2).map(l=>l.revision),['new','new']);assert.match(writes[2].revision,/^"[a-z0-9]+"$/);
  d[n===0?'intro':'vibe']='preview validated, stale update blocked until explicit confirm';
 }
 const club=await visit(c,'growth');
 const second=await visit(c,'growth');
 await second.locator('.club-sample').waitFor();
 await club.locator('.club-sample .club-action').nth(1).click();
 await club.fill('.club-replybox','一条未提交的评论');
 await club.locator('.club-sample .club-action').first().click();
 await club.waitForFunction(()=>document.querySelector('.club-sample .club-action').innerText==='取消点赞');
 assert.equal(await club.inputValue('.club-replybox'),'一条未提交的评论');
 assert.equal(await club.locator('.club-replybox').isVisible(),true);
 await second.locator('.club-sample .club-action').first().click();
 await second.waitForSelector('.club-retry');assert.match(await second.textContent('.club-alert'),/其他页面已更新/);
 await second.click('.club-retry');await second.waitForSelector('.club-sample');
 d.like='comment retained and stale tab displays 409 detail';
 await club.click('.club-discuss');await club.fill('.club-editor textarea','已保存的内容');
 c.lag=550;
 const saved=club.waitForResponse(r=>r.request().method()==='PUT');
 await club.click('.club-save');await go(club,'learn/discuss');await saved;await go(club,'growth');
 await club.click('.club-discuss');
 assert.equal(await club.locator('.club-bodytext').first().innerText(),'已保存的内容');assert.equal(await club.inputValue('.club-editor textarea'),'');
 assert.equal(await club.inputValue('.club-sample .club-replybox'),'一条未提交的评论');
 d.club='submitted draft cleared after leaving community';
 assert.deepEqual(c.issues,[]);d.writes=c.logs.filter(l=>l.method==='PUT');
 console.log(d);writeFileSync('rollout/journal/verified.json',JSON.stringify(d,null,2));
}finally{await c.close();await browser.close()}

