(function installDeviceReader(global){
  'use strict';

  // Capture only the device details that can be confirmed by the visitor. Never
  // return arbitrary OCR text, serial numbers, owner names or product IDs.
  const empty = () => ({sys:'',win:'',build:'',arch:'',chip:'',mac:'',view:'unknown'});
  function parse(text){
    const s = String(text || '').slice(0,24000).normalize('NFKC').toLowerCase()
      .replace(/[\s\u200b\u200d\ufeff®©™]+/g,'').replace(/[，,]/g,'.');
    const result = empty();
    if(!s || /安装建议|安装方案|安装咨询|安装预约|预约安装|使用需求|本次想核对|帮我选|待安装电脑|意向日期|拍照识别|电脑选mac|直接预约|weixin|喵喵屋/.test(s))return result;
    const pickOne = a => new Set(a).size===1?a[0]:'';
    const wins = Array.from(s.matchAll(/w[i1l]nd[o0]ws(11|10|8(?:\.1)?|7)(?!\d)/g),m=>m[1].split('.')[0]);
    const win = pickOne(wins);
    const release = pickOne(Array.from(s.matchAll(/(?:version|版本|功能更新|[()])?((?:1[5-9]|2[0-9])h[12])(?=[^a-z0-9]|\(|osbuild|build|$)/g),m=>m[1].toUpperCase()));
    const build = pickOne(Array.from(s.matchAll(/(?:osbuild|操作系统版本|系统版本|os版本|(?:(?:os|系统|操作系统|操作系統))?(?:内部版本(?:号)?|內部版本|版本号|build))[:(\-]?([1-9]\d{3,4}(?:\.\d{1,6})?)(?![\d.])/g),m=>m[1]));
    const aboutWin = /windows规格|windows規格|windowsspecifications|系统类型|系统信息|systemtype|设备规格|裝置規格|devicespecifications|安装日期|installedon/.test(s);
    const titledWin = /关于windows|關於windows|aboutwindows|microsoftwindows|windows操作系统|microsoftcorporation/.test(s);
    // macOS version is only accepted when adjacent to a system label. Ignore
    // version-like digits in the processor model, hardware year and serial.
    const mac = pickOne(Array.from(s.matchAll(/(?:macos(?:tahoe|sequoia|sonoma|ventura|monterey|bigsur|catalina|mojave|highsierra|sierra|[a-z]{3,15})?|osx(?:[a-z]{3,15})?)(?:版本|version)?[:(]?(1[0-9]|2[0-9])(?=[^\d]|$)/g),m=>m[1]));
    const apple = /app[l1]em[1-9](?!\d)|(?:芯片|晶片|chip)[:]?m[1-9](?!\d)/.test(s);
    const intel = /[i1]nte[l1](?:\(r\))?(?:core|xeon|i[3579]|celeron|pentium)|(?:处理器|處理器|processor)[:]?[^\n]{0,24}intel/.test(s);
    const aboutMac = /关于本机|關於這台mac|aboutthismac|macbook|macpro|macmini|macstudio|imac|macos/.test(s);
    const winInfo = !!(win && (aboutWin || titledWin || build || release));
    const macInfo = !!(aboutMac && (mac || apple || intel));
    if((macInfo && wins.length) || (winInfo && aboutMac) || (wins.length && !win))return result;
    if(winInfo){
      result.sys = 'win';
      result.win = win;
      result.view = aboutWin?'about':'winver';
      result.build = [release,build].filter(Boolean).join(' · ');
      const arch = [];
      if(/arm64|aarch64/.test(s))arch.push('arm');
      if(/x64|amd64|x86[_-]64/.test(s))arch.push('x64');
      if(/32位操作系统|32位作業系統|32-bitoperating|32bitoperating|基于x86的处理器|x86-based/.test(s))arch.push('x86');
      result.arch = pickOne(arch);
    }else if(macInfo){
      result.sys='mac';
      result.mac=mac;
      result.chip=apple===intel?'':apple?'apple':'intel';
      result.view='about';
    }
    // A desktop is only a weak family hint. Prefer a visible system pane,
    // reject mixed evidence and never infer a release or CPU from UI chrome.
    if(!result.sys && !wins.length && !mac && !build && !release){
      const menu=/访达文件编辑显示前往窗口帮助|訪達檔案編輯顯示前往視窗輔助說明|finderfileeditviewgowindowhelp/.test(s);
      const bin=/回收站|資源回收筒|recyclebin/.test(s);
      const pc=/此电脑|此電腦|thispc/.test(s);
      const taskbar=/在这里输入你要搜索的内容|在这里输入搜索内容|typeheretosearch|任务视图|taskview|显示桌面|showdesktop|任务栏设置|taskbarsettings/.test(s);
      if(menu && !bin && !pc && !taskbar && !aboutWin && !titledWin){
        return {...empty(),sys:'mac',view:'',desktopHint:true};
      }
      if(bin && pc && taskbar && !menu && !aboutMac && !/访达|訪達|finder/.test(s)){
        return {...empty(),sys:'win',view:'',desktopHint:true};
      }
    }
    return result;
  }

  function abortError(){return new DOMException('已取消识别','AbortError')}
  const imageError = () => new Error('无法读取这张图片。请换成清晰的 JPG 或 PNG 截图，也可以直接手填。');
  async function normalize(file,stopped,sparse=false){
    if(!(file instanceof Blob)||!file.size||file.size>10*1024*1024)throw imageError();
    const img = new Image(), url=URL.createObjectURL(file);
    const canvas=document.createElement('canvas');
    try{
      await new Promise((resolve,reject)=>{
        img.onload=resolve;
        img.onerror=()=>reject(imageError());
        img.src=url;
      });
      if(stopped())throw abortError();
      const w=img.naturalWidth,h=img.naturalHeight;
      if(!w||!h||w*h>24e6||w>12500||h>12500)throw imageError();
      if(sparse && w<h)return null;
      // Make small UI labels readable, while capping decode work on phones.
      const factor=Math.min(2,1600/Math.max(w,h),Math.sqrt(1850000/(w*h)));
      canvas.width=Math.max(1,Math.round(w*factor));canvas.height=Math.max(1,Math.round(h*factor));
      const ctx=canvas.getContext('2d',{alpha:false,willReadFrequently:true});
      if(!ctx)throw imageError();
      ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
      ctx.imageSmoothingQuality='high';ctx.drawImage(img,0,0,canvas.width,canvas.height);
      const pixels=ctx.getImageData(0,0,canvas.width,canvas.height), p=pixels.data;
      let total=0;
      for(let j=0;j<p.length;j+=4){p[j]=.299*p[j]+.587*p[j+1]+.114*p[j+2];total+=p[j]}
      const invert=total*4/p.length<116;
      for(let j=0;j<p.length;j+=4){const l=invert?255-p[j]:p[j];p[j]=p[j+1]=p[j+2]=sparse?(l<90?0:255):1.18*(l-128)+128}
      ctx.putImageData(pixels,0,0);
      const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
      if(!blob)throw imageError();
      return new Uint8Array(await blob.arrayBuffer());
    }finally{
      img.onload=img.onerror=null;
      URL.revokeObjectURL(url);
      canvas.width=canvas.height=1;
    }
  }

  // The pinned Tesseract.js 7 browser worker speaks this small job protocol.
  // Keep the Worker handle from the very first byte, so cancelling a cold
  // download or a failed language load releases the entire OCR engine.
  let running=null;
  async function read(file,{onProgress,signal}={}){
    if(signal?.aborted)throw abortError();
    if(!global.Worker||!global.WebAssembly||!global.AbortController)throw new Error('当前浏览器不支持本机识别，请手动选择系统。');
    if(running)running();
    const ctrl=new AbortController();
    const stop=()=>ctrl.abort();
    running=stop;
    const stopped=()=>ctrl.signal.aborted;
    signal?.addEventListener('abort',stop,{once:true});
    let worker=null, timedOut=false;
    const timer=setTimeout(()=>{timedOut=true;stop()},60000);
    const base=new URL('/device-ocr/',global.location.href).href;
    let previous='';
    function progress(t){if(t!==previous&&!stopped()){previous=t;onProgress?.(t)}}
    let serial=0;
    function job(action,payload,transfers=[]){
      return new Promise((resolve,reject)=>{
        if(stopped()){reject(abortError());return}
        const jobId=String(++serial);
        const cleanup=()=>{
          worker.onerror=worker.onmessage=worker.onmessageerror=null;
          ctrl.signal.removeEventListener('abort',cancel);
        };
        const cancel=()=>{cleanup();reject(abortError())};
        ctrl.signal.addEventListener('abort',cancel,{once:true});
        const fail=()=>{cleanup();reject(new Error('本机识别暂时不可用，请检查网络或直接手填。'))};
        worker.onerror=worker.onmessageerror=fail;
        worker.onmessage=({data:r})=>{
          if(r.jobId!==jobId)return;
          if(r.status==='reject'){fail();return}
          if(r.status==='resolve'){cleanup();resolve(r.data);return}
          if(r.status==='progress' && r.data.status==='recognizing text'){
            progress('正在本机识别文字 · '+Math.round(r.data.progress*100)+'%');
          }
        };
        worker.postMessage({workerId:'device',jobId,action,payload},transfers);
      });
    }
    try{
      progress('正在本机处理图片…');
      const bytes=await normalize(file,stopped);
      if(stopped())throw abortError();
      progress('正在加载本机识别组件，首次使用需要下载约 8 MB…');
      worker=new Worker(base+'worker.min.js');
      await job('load',{options:{lstmOnly:true,corePath:base,logging:false}});
      const langs=['eng','chi_sim'];
      progress('正在加载中英文识别数据…');
      await job('loadLanguage',{langs,options:{langPath:base,cacheMethod:'none',gzip:true,lstmOnly:true}});
      await job('initialize',{langs,oem:1,config:{}});
      await job('setParameters',{params:{tessedit_pageseg_mode:'6',user_defined_dpi:'180'}});
      progress('正在本机提取系统信息…');
      const data=await job('recognize',{image:bytes,options:{},output:{text:true}},[bytes.buffer]);
      if(stopped())throw abortError();
      const result=parse(data.text);
      if(result.sys || /预约|安装|选择|咨询|喵喵|支付|电脑选/.test(data.text))return result;
      // Sparse desktop labels can disappear into a photograph or wallpaper.
      // Only accept a family hint from this aggressive contrast pass.
      const sparse=await normalize(file,stopped,true);
      if(!sparse)return result;
      await job('setParameters',{params:{tessedit_pageseg_mode:'11'}});
      const extra=await job('recognize',{image:sparse,options:{},output:{text:true}},[sparse.buffer]);
      const hint=parse(extra.text);
      return hint.desktopHint?hint:result;
    }catch(e){
      if(timedOut)throw new Error('识别超时，请检查网络或直接手填。');
      if(stopped())throw abortError();
      if(e instanceof Error && /^(本机|无法读取)/.test(e.message))throw e;
      throw new Error('本机识别失败，请重拍系统信息或手动选择。');
    }finally{
      worker?.terminate();clearTimeout(timer);
      signal?.removeEventListener('abort',stop);
      if(running===stop)running=null;
    }
  }
  global.miaowuOCR=Object.freeze({read,parse});
})(window);
