const path=require('node:path'), fs=require('node:fs'), http=require('node:http'), assert=require('node:assert/strict'), { chromium }=require('playwright');
const dir=__dirname;
const requests=[];
const csp="default-src 'none'; script-src 'self' 'wasm-unsafe-eval' 'unsafe-inline'; connect-src 'self'; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; worker-src 'self'; base-uri 'none'; object-src 'none'";
const server=http.createServer((req,res)=>{
 const u=req.url; requests.push([req.method,u]);
 res.setHeader('Content-Security-Policy',csp);
 res.setHeader('X-Content-Type-Options','nosniff');
 if(u==='/'){
   res.setHeader('Content-Type','text/html; charset=utf-8');
   const code=fs.readFileSync(path.join(dir,'reader.js'),'utf8');
   res.end('<!doctype html><html lang=zh><meta charset=utf-8><title>OCR 测试</title><style>body{margin:0;font:24px/1.9 "Microsoft YaHei",sans-serif}#view{padding:24px;width:740px;white-space:pre-line}#view.dark{background:#181a1d;color:white}</style><div id=view></div><script>'+code+'</script></html>');return
 }
 if(/^\/device-ocr\/[\w.-]+$/.test(u)){
   const target=path.join(dir,'assets',path.basename(u));
   if(fs.existsSync(target)){
    res.setHeader('Content-Type',u.endsWith('.js')?'application/javascript':'application/octet-stream');
    res.end(fs.readFileSync(target));return;
   }
 }
 res.writeHead(404);res.end()
});
fs.mkdirSync(path.join(dir,'fixtures'),{recursive:true});
const cases=[
 ['w10cn','关于 Windows\nWindows 10\nMicrosoft Windows\n版本 22H2 (操作系统内部版本 19045.5011)\n© Microsoft Corporation。保留所有权利。',{sys:'win',win:'10',view:'winver',build:'22H2 · 19045.5011'}],
 ['w11cn','Windows 规格\n版本 Windows 11 专业版\n版本 24H2\n操作系统版本 26100.4652\n系统类型 64 位操作系统, 基于 x64 的处理器',{sys:'win',win:'11',build:'24H2 · 26100.4652',arch:'x64',view:'about'}],
 ['w10en','About Windows\nWindows 10\nMicrosoft Windows\nVersion 22H2 (OS Build 19045.5011)',{sys:'win',win:'10',build:'22H2 · 19045.5011'}],
 ['macM','关于本机\nMacBook Air\n芯片 Apple M2\n内存 16 GB\nmacOS Sequoia 15.2',{sys:'mac',chip:'apple',mac:'15',view:'about'}],
 ['macIntel','About This Mac\nMacBook Pro\nProcessor 2.3 GHz Intel Core i5\nMemory 16 GB\nmacOS Ventura 13.5',{sys:'mac',chip:'intel',mac:'13',view:'about'}],
 ['macdark','关于本机\nMacBook Pro\n芯片 Apple M4 Pro\n内存 32 GB\nmacOS 版本 15.6',{sys:'mac',chip:'apple',mac:'15',view:'about'},true],
 ['w7','About Windows\nWindows 7\nMicrosoft Windows\nVersion 6.1 (Build 7601: Service Pack 1)',{sys:'win',win:'7'}],
 ['w81','关于 Windows\nWindows 8.1\nMicrosoft Windows\n版本 6.3 (内部版本 9600)',{sys:'win',win:'8'}],
 ['arm','Windows specifications\nEdition Windows 11 Pro\nVersion 24H2\nOS build 26100.4652\nSystem type 64-bit operating system, ARM64-based processor',{sys:'win',win:'11',arch:'arm'}],
 ['deskMacCN','访达    文件    编辑    显示    前往    窗口    帮助\n\n\n\n\n',{sys:'mac',desktopHint:true,view:'',chip:'',mac:'',win:'',build:'',arch:''}],
 ['deskMacEN','Finder    File    Edit    View    Go    Window    Help\n\n\n\n\n',{sys:'mac',desktopHint:true,view:'',chip:'',mac:'',win:'',build:'',arch:''},true],
 ['deskWinCN','此电脑\n回收站\n\n\n\n在这里输入你要搜索的内容',{sys:'win',desktopHint:true,view:'',chip:'',mac:'',win:'',build:'',arch:''}],
 ['deskWinEN','This PC\nRecycle Bin\n\n\n\nType here to search',{sys:'win',desktopHint:true,view:'',chip:'',mac:'',win:'',build:'',arch:''},true],
 ['deskUnknown','回收站\n\n文件夹\n\n搜索',{sys:'',view:'unknown'}],
 ['form','预约安装 · 预览\nCodex · CC 版\n准备装在哪台电脑上？\nWindows  Mac  不确定\n核对预约信息',{sys:'',view:'unknown'}],
 ['noise','macOS  Windows   PC   Microsoft\nWindows 11  Windows 10\n应用商店   文件管理   桌面',{sys:'',view:'unknown'}],
];
(async()=>{
 await new Promise(done=>server.listen(0,'127.0.0.1',done));
 const origin='http://127.0.0.1:'+server.address().port;
 const browser=await chromium.launch({channel:'chrome',headless:true});
 const p=await browser.newPage();
 const errors=[];
 p.on('pageerror',e=>errors.push(e.message));p.on('console',e=>{if(e.type()==='error')errors.push(e.text())});
 const outside=[];
 await p.route('**/*',r=>{if(new URL(r.request().url()).origin===origin)return r.continue();outside.push(r.request().url());return r.abort()});
 await p.goto(origin);
 let failed=0;
 try{
   for(const [name,src,expected,dark] of cases){
    await p.evaluate(([src,dark])=>{const v=document.getElementById('view');v.textContent=src;v.className=dark?'dark':''},[src,dark]);
    if(name.startsWith('desk')){
      await p.evaluate(([name,src])=>{
        const v=document.getElementById('view');
        const mac=name.startsWith('deskMac');
        v.style.cssText='padding:0;width:1080px;height:620px;position:relative;overflow:hidden;background:linear-gradient(145deg,#275275 0%,#44729b 46%,#305986 47%,#164760 100%);color:white;font-size:21px';
        v.replaceChildren();
        const line=(text,css)=>{const l=document.createElement('div');l.textContent=text;l.style.cssText='position:absolute;'+css;v.appendChild(l)};
        if(mac){
          line(src.trim(),'top:0;left:0;right:0;padding-left:42px;background:#e9f0f7;color:#13263c;');
          line('','left:200px;bottom:10px;width:680px;height:64px;border-radius:24px;background:#ffffff44;');
        }else{
          const parts=src.split('\n').filter(Boolean);
          line(parts[0],'left:38px;top:100px;');
          line(parts[1],'left:28px;top:215px;');
          line(parts[2],'bottom:0;left:0;right:0;padding:7px 100px;background:#101b21;');
        }
      },[name,src]);
    }else await p.evaluate(()=>document.querySelector('#view').removeAttribute('style'));
    const bytes=await p.locator('#view').screenshot({path:path.join(dir,'fixtures',name+'.png')});
    const actual=await p.evaluate(async base=>{
      const file=new Blob([Uint8Array.from(atob(base),c=>c.charCodeAt())],{type:'image/png'});
      const status=[];
      try{return await miaowuOCR.read(file,{onProgress:t=>status.push(t)})}
      catch(e){return {error:e.message,status}}
    },bytes.toString('base64'));
    console.log(name,JSON.stringify(actual));
    if(actual.error){console.log(errors);throw Error('OCR failed')}
    for(const [k,v] of Object.entries(expected)){
      if(v!==actual[k]){console.warn('FAIL',name,k,'expected',v);failed++}
    }
   }
   for(const name of process.argv.slice(2)){
     const src=fs.readFileSync(name);
     const observed=await p.evaluate(async b=>miaowuOCR.read(new Blob([Uint8Array.from(atob(b),c=>c.charCodeAt())],{type:'image/jpeg'})),src.toString('base64'));
     console.log('expected unknown',JSON.stringify(observed));
     assert.equal(observed.sys,'');assert.equal(observed.view,'unknown');
   }
   const cancelled=await p.evaluate(async()=>{
    const ctrl=new AbortController();
    const canvas=document.createElement('canvas');
    const f=await new Promise(r=>canvas.toBlob(r));
    try{await miaowuOCR.read(f,{signal:ctrl.signal,onProgress:t=>{if(t.includes('首次'))setTimeout(()=>ctrl.abort(),0)}})}catch(e){return e.name}
   });
   assert.equal(cancelled,'AbortError');
   console.log('cancellation',cancelled);
   assert.equal(outside.length,0);assert.ok(requests.every(([m])=>m==='GET'));
   console.log('same-origin requests only',Array.from(new Set(requests.map(([m,u])=>u))));
   assert.equal(failed,0);
   assert.deepEqual(errors.filter(e=>!e.includes('404')),[]);
 }finally{await browser.close();server.close();server.closeAllConnections()}
})().catch(e=>{console.error(e);server.close();process.exitCode=1});
