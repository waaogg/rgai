// Run with Node 24, Playwright and Chrome installed. No target supplied = isolated loopback fixture.
// A separate HTTPS test deployment can be selected explicitly with TEST_URL and TRIAL_PASS.
'use strict';
const assert = require('node:assert/strict');
const {randomBytes,randomInt} = require('node:crypto');
const {spawn} = require('node:child_process');
const {once} = require('node:events');
const {createServer} = require('node:net');
const path = require('node:path');
const {chromium} = require('playwright');
const serverScript = path.resolve(__dirname,'../dist/server.mjs');
const fixture = path.resolve(__dirname,'../ocr/fixtures/w10cn.png');
const external = Boolean(process.env.TEST_URL);
const key = external ? process.env.TRIAL_PASS : String(randomInt(0,1e10)).padStart(10,'0');
const clean = x=>String(x).split(key||'REDACTED').join('[redacted]').slice(0,520);
let server, browser, origin, stage='startup';
const result={target:external?'HTTPS test site':'loopback',passed:[],scriptErrors:[],consoleErrors:[],unexpected:[],ocrAssets:[]};
async function setup() {
  if(external){
    const url=new URL(process.env.TEST_URL);
    if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash||url.pathname!=='/')
      throw Error('TEST_URL must be an HTTPS origin.');
    if(!/^\d{10}$/.test(key||''))throw Error('Set TRIAL_PASS for HTTPS test mode.');
    return url.origin;
  }
  const probe=createServer();
  probe.listen(0,'127.0.0.1');
  await once(probe,'listening');
  const port=String(probe.address().port);
  await new Promise(resolve=>probe.close(resolve));
  const endpoint='http://127.0.0.1:'+port;
  const env={...process.env,TEST_PORT:port,APP_ORIGIN:endpoint,TRIAL_PASS:key,TRIAL_SIGNING_KEY:randomBytes(32).toString('hex')};
  delete env.LISTEN_FDS;
  server=spawn(process.execPath,[serverScript],{env,windowsHide:true,stdio:['ignore','pipe','pipe']});
  server.stderr.on('data',chunk=>console.error(clean(chunk)));
  await new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(Error('Local server startup timed out')),9000);
    server.once('error',reject);
    server.once('exit',code=>{clearTimeout(timer);reject(Error('Local server exited with '+code))});
    server.stdout.on('data',chunk=>{if(String(chunk).includes('preview ready')){clearTimeout(timer);resolve()}});
  });
  return endpoint;
}

async function checkpoint(name,fn){
  stage=name;await fn();result.passed.push(name);
}
async function main(){
  origin=await setup();
  browser=await chromium.launch({channel:'chrome',headless:true,args:['--mute-audio']});
  result.browser=browser.version();
  const ctx=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,serviceWorkers:'block',
    userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1'});
  const deadline=external?25000:6000;
  ctx.setDefaultTimeout(deadline);
  ctx.setDefaultNavigationTimeout(Math.max(deadline,15000));
  await ctx.route('**/*',r=>{
    const req=r.request(), u=new URL(req.url());
    if(!['http:','https:'].includes(u.protocol))return r.continue();
    if(u.origin!==origin||!(['GET','HEAD'].includes(req.method())||
      req.method()==='POST'&&['/','/leave'].includes(u.pathname))||u.pathname.startsWith('/orders/')){
      result.unexpected.push([stage,req.method(),u.origin===origin?u.pathname:'cross-origin']);
      return r.abort();
    }
    return r.continue();
  });
  ctx.on('response',r=>{
    const u=new URL(r.url());
    if(u.pathname.startsWith('/device-ocr/'))result.ocrAssets.push([u.pathname,r.status()]);
    if(r.status()>=400&&u.pathname!=='/favicon.ico')result.unexpected.push([stage,r.status(),u.pathname]);
  });
  const p=await ctx.newPage();
  p.on('pageerror',e=>result.scriptErrors.push([stage,clean(e.message)]));
  p.on('console',msg=>{
    if(msg.type()==='error'&&!msg.location().url?.endsWith('/favicon.ico'))
      result.consoleErrors.push([stage,clean(msg.text())]);
  });
  const dialog=p.locator('#installCheck[open]');
  const cmd=name=>dialog.locator('[data-cmd="'+name+'"]').click();
  const next=()=>cmd('next');
  const opt=(k,v)=>dialog.locator('input[name="'+k+'"][value="'+v+'"] + span').click();
  const picked=k=>dialog.locator('input[name="'+k+'"]:checked').evaluateAll(xs=>xs.map(x=>x.value));
  const title=()=>dialog.locator('#icTitle').innerText();
  const nextText=()=>dialog.locator('[data-cmd=next]').innerText();
  const confirm=()=>dialog.locator('#icConfirm').check();
  const go=async suffix=>{
    const resp=await p.goto(origin+suffix,{waitUntil:'domcontentloaded'});
    if(resp)assert.equal(resp.status(),200);
    assert.equal(new URL(p.url()).origin,origin);
  };
  const noPayments=async()=>{
    assert.equal(await p.locator('#payOriginal,#reserveSheet,img[src*="/orders/"]').count(),0);
    assert.doesNotMatch(await dialog.innerText(),/微信收款码|查看收款码|立即支付/);
    assert.match(await dialog.innerText(),/不收款|不提交订单或收款|测试预览/);
  };
  const routeToDevice=async()=>{
    await cmd('revise');
    assert.match(await title(),/准备装/);
  };
  const gate=async pass=>{
    await p.locator('#key').fill(pass);
    await Promise.all([p.waitForNavigation({waitUntil:'domcontentloaded'}),p.locator('form [type=submit]').click()]);
  };
  await checkpoint('gate and protected session',async()=>{
    await go('/#install');
    assert.ok(await p.locator('[name=passcode]').isVisible());
    assert.equal(await p.locator('#match').count(),0);
    if(!external){
      await gate(key==='0000000000'?'0000000001':'0000000000');
      assert.match(await p.locator('#note').innerText(),/口令不对/);
    }
    await gate(key);
    await p.locator('#match').waitFor();
    assert.ok((await ctx.cookies()).some(c=>c.name==='__Host-miaowu'&&c.secure&&c.httpOnly));
  });
  for(const [site,base] of [['friend','/'],['full','/full/']]){
    await checkpoint(site+' multi-select, exclusivity, back and iPhone UA',async()=>{
      await go(base+'#install');
      await p.locator('#match').click();
      await next();
      assert.match(await dialog.locator('#icError').innerText(),/至少/);
      await opt('jobs','explore');await opt('jobs','write');await opt('jobs','web');
      await opt('wishes','open');await opt('wishes','gpt');await opt('wishes','claude');
      assert.deepEqual(await picked('jobs'),['write','web']);
      assert.deepEqual(await picked('wishes'),['gpt','claude']);
      await next();
      await cmd('detect');
      await dialog.locator('.ic-callout').filter({hasText:/手机或平板/}).waitFor();
      assert.deepEqual(await picked('sys'),[]);
      await cmd('back');
      assert.deepEqual(await picked('jobs'),['write','web']);
      assert.deepEqual(await picked('wishes'),['gpt','claude']);
      await next();
    });
    await checkpoint(site+' Windows 7 / 8 and multi-choice summary',async()=>{
      await opt('sys','win');
      for(const v of ['7','8']){
        await opt('win',v);
        assert.match(await dialog.locator('.ic-callout').innerText(),/不支持/);
        await next();await dialog.locator('#product').selectOption('codex-original');
        assert.match(await nextText(),/咨询单/);
        await next();assert.equal(await title(),'我的咨询单');
        assert.match(await dialog.innerText(),/写作、读资料、做网页、写代码/);
        assert.match(await dialog.innerText(),/想用 ChatGPT、想用 Claude/);
        await noPayments();await routeToDevice();
      }
    });
    await checkpoint(site+' Windows 10 manual review',async()=>{
      await opt('win','10');
      await dialog.locator('#icBuild').fill('22H2 · 19045.5011');
      await opt('arch','x64');await next();await opt('site','yes');
      assert.match(await nextText(),/咨询单/);await next();
      assert.match(await dialog.innerText(),/19045\.5011/);
      assert.match(await dialog.innerText(),/现场核对/);
      await noPayments();await routeToDevice();
    });
    await checkpoint(site+' Windows 11 booking preview, no payment, site and device reset',async()=>{
      await opt('win','11');await opt('arch','x64');
      await next();assert.match(await dialog.locator('#icError').innerText(),/核对/);
      await confirm();await next();assert.deepEqual(await picked('site'),[]);
      await opt('site','yes');await next();
      assert.match(await title(),/预约安装/);
      await noPayments();
      await next();assert.match(await dialog.locator('#icError').innerText(),/时段/);
      await opt('part','custom');await dialog.locator('#icFrom').fill('17:30');await dialog.locator('#icTo').fill('16:00');
      await next();assert.match(await dialog.locator('#icError').innerText(),/结束时间/);
      await opt('part','am');await next();assert.equal(await title(),'核对预约信息');
      assert.match(await dialog.innerText(),/按需求核价/);assert.doesNotMatch(await dialog.innerText(),/¥800/);await noPayments();
      await cmd('back');await cmd('back');await opt('site','no');await next();
      assert.equal(await title(),'我的咨询单');
      assert.match(await dialog.innerText(),/暂时不能/);await noPayments();await routeToDevice();
    });
    await checkpoint(site+' Mac M series and Intel',async()=>{
      await opt('sys','mac');await opt('chip','apple');
      await dialog.locator('#mac').selectOption('14');await confirm();await next();
      assert.deepEqual(await picked('site'),[]);
      await opt('site','yes');await next();assert.match(await title(),/预约安装/);
      assert.deepEqual(await picked('part'),[]);
      await cmd('back');await routeToDevice();await opt('chip','intel');
      assert.equal(await dialog.locator('#icConfirm').isChecked(),false);
      await confirm();await next();
      if(await dialog.locator('[name=site]').count())await opt('site','yes');
      assert.match(await nextText(),/咨询单/);await next();
      assert.match(await dialog.innerText(),/Intel/);await noPayments();
      await cmd('reset');assert.deepEqual(await picked('jobs'),[]);await cmd('close');
    });
    await checkpoint(site+' direct product route and browser-only OCR',async()=>{
      await go(base+'#install/codex/original');
      await p.locator('#productGuide').click();assert.match(await title(),/准备装/);
      await cmd('photo');
      await dialog.locator('#icFile').setInputFiles(fixture);
      await dialog.locator('#icCrop').waitFor();
      await next();
      await p.waitForFunction(()=>{
        const q=s=>document.querySelector('#installCheck '+s);
        return q('[data-cmd=next]')?.disabled===false && !!(q('#icRecognized')?.textContent||q('#icError')?.textContent||/失败|不可用|换张|无法|超时/.test(q('#icProgress')?.textContent||''));
      },undefined,{timeout:65000});
      assert.match(await nextText(),/采用识别结果/,await dialog.locator('#icProgress').innerText());
      assert.match(await dialog.locator('#icRecognized').innerText(),/Windows 10.*19045\.5011/);
      await next();assert.deepEqual(await picked('sys'),['win']);assert.deepEqual(await picked('win'),['10']);
      assert.match(await dialog.locator('#icBuild').inputValue(),/22H2.*19045\.5011/);
      await next();assert.match(await nextText(),/咨询单/);await next();await noPayments();await cmd('close');
    });
  }
  await checkpoint('full edit mode reuses the new consultation',async()=>{
    await go('/full/?edit=1#install');await p.locator('#match').click();
    await opt('jobs','web');await opt('wishes','trial');await next();
    assert.match(await title(),/准备装/);await cmd('close');
  });
  await checkpoint('logout and entry gate restored',async()=>{
    await go('/#install');
    await Promise.all([p.waitForNavigation({waitUntil:'domcontentloaded'}),p.locator('form[action="/leave"] button').click()]);
    await p.locator('#key').waitFor();
    await go('/full/#install');await p.locator('#key').waitFor();
  });
  assert.deepEqual(result.scriptErrors,[]);
  assert.deepEqual(result.consoleErrors,[]);
  assert.deepEqual(result.unexpected,[]);
}
main().catch(e=>{result.failed={stage,message:clean(e.message)};process.exitCode=1}).finally(async()=>{
  try{await browser?.close()}finally{
    if(server&&server.exitCode===null&&server.signalCode===null){
      const closed=once(server,'exit');server.kill();await closed;
    }
    console.log(JSON.stringify(result,null,2));
  }
});
