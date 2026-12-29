import {readFileSync as read,writeFileSync as write,mkdirSync as mkdir,cpSync,existsSync} from 'node:fs';
import {dirname,resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {Script} from 'node:vm';
import {publish} from './ops/publish.mjs';
import {storefront} from './offers/render.mjs';
const isPublic=process.argv.includes('--live');
// Run-local builds must not replace files served by an older preview process.
const preview=new URL(import.meta.url).searchParams.get('preview');
if(preview&&!/^\d{4,5}$/.test(preview))throw Error('Invalid local preview port');
const dest=preview?'../temp/local-'+preview:isPublic?'dist-live':'dist';
import {intake,policyName,prices} from './inbox/intake.mjs';
import assert from 'node:assert/strict';
import {patchJournal,patchFiles} from './journal/transform.mjs';
process.chdir(dirname(fileURLToPath(import.meta.url)));
const file=n=>read(n,'utf8').replace(/^\uFEFF/,'').replaceAll('\r\n','\n');
const output=(n,data)=>{n=n.replace(/^dist\//,dest+'/');mkdir(dirname(n),{recursive:true});write(n,data)};
const sub=(s,token,newText)=>{
 const at=s.indexOf(token);assert.ok(at>=0&&at===s.lastIndexOf(token),'Unexpected source anchor '+token.slice(0,65));
 return s.slice(0,at)+newText+s.slice(at+token.length)
};
const span=(s,start,end,repl)=>{
 const a=s.indexOf(start),b=s.indexOf(end,a+1);assert.ok(a>=0&&b>a,start);return s.slice(0,a)+repl+s.slice(b)
};
const get=(s,name)=>JSON.parse(s.split('\n').find(l=>l.startsWith('const '+name+'=')).slice(name.length+7,-1));
let invite=file('../v3/worker/index.js'),main=patchFiles(file('../v28/worker/index.js'));
const srcHTML=get(main,'html');
main=sub(main,'const html='+JSON.stringify(srcHTML)+';','const html='+JSON.stringify(patchJournal(srcHTML))+';');
const mainWorker=(await import('data:text/javascript;base64,'+Buffer.from(main).toString('base64'))).default;
const guest=get(invite,'guestHtml');
const fallback=guest.slice(guest.indexOf('// Keep the same controls'),guest.indexOf('// Establish the saved palette'));
const assets=Object.assign({},get(main,'assets'),get(invite,'entryArt'),get(invite,'assets'),get(invite,'reelMedia'));
delete assets['/orders/wechat.jpg'];
for(const [key,b64] of Object.entries(assets)){
 assert.ok(/^\/[\w./-]+$/.test(key)&&!key.includes('..'));output('dist/static'+key,Buffer.from(b64,'base64'))
}
cpSync('ocr/assets',dest+'/static/device-ocr',{recursive:true});
if(!isPublic)cpSync('offers/art',dest+'/static/offers',{recursive:true,filter:p=>p.endsWith('art')||p.endsWith('-sm.webp')});
if(isPublic){
 cpSync('offers/art',dest+'/static/offers',{recursive:true});
 for(const ext of ['css','js'])output('dist/static/installation/offers.'+ext,file('offers/offers.'+ext));
}
for(const name of ['rules','consult'])output('dist/rules/'+name+'.js',file('rules/'+name+'.js'));
output('dist/static/installation/consult.js',file('rules/consult.js'));
for(const ext of ['js','css'])output('dist/static/installation/advisor.'+ext,file('app/advisor.'+ext));
for(const [target,path] of Object.entries({'rules.js':'rules/rules.js','reader.js':'ocr/reader.js','preflight.js':'app/preflight.js','preflight.css':'app/preflight.css','ask.js':'app/ask.js','ask.css':'app/ask.css','parts.js':'inbox/parts.js','parts.css':'inbox/parts.css'}))output('dist/static/installation/'+target,target==='ask.js'?file(path).replace('/*INTAKE*/null',JSON.stringify({intake,policyName})):file(path));
function enhance(s,kind,localPreview=true){
 const full=kind!=='friend';
 if(full)s=s.replace('<script>','<script>\n'+fallback);
 if(localPreview&&full){
   s=sub(s,"offline=location.protocol==='file:'","offline=true");
   s=s.replaceAll("localStorage.getItem('rgai-'+k)","sessionStorage.getItem('rgai-'+k)").replaceAll("localStorage.setItem('rgai-'+k","sessionStorage.setItem('rgai-'+k");
   s=s.replace("if(offline&&!location.hash){","if(false){").replace("if(!location.hash){\n try{history.replaceState(history.state,'','#install');route()","if(false){\n try{history.replaceState(history.state,'','#install');route()");
   s=s.replaceAll('私人体验，打卡和讨论仅自己可见。','测试预览 · 打卡和讨论只存当前标签页，请勿填写私人信息。').replaceAll('离线版 · 文字保存在当前浏览器，上传的视频只在本次打开期间预览。','测试预览 · 文字只存当前标签页，视频只在本次打开期间预览。');
 }
 s=sub(s,'function begin(next,item=null,viaFees=false,review=false){',`function begin(next,item=null,viaFees=false,review=false){
 if(next==='choose'||next==='install'){
   if(dialog.open)dialog.close();
   window.InstallCheck.open(item?'consult':'choose',item?.key||'');return;
 }`);
 if(kind!=='edit'){
   s=span(s,"const state={key:'',when:'',part:'',device:'',from:'',to:'',page:0,network:{}};","function update(){",`
function selectedProduct(){return catalogByKey[el('#appChoices [aria-current]')?.dataset.key]||null}
function book(){const item=selectedProduct();if(item)window.InstallCheck.open('book',item.key)}
`);
   s=sub(s,"const here=location.hash;if(sheet.open&&state.key!==selectedProduct()?.key)sheet.close();","const here=location.hash;");
 }
 s=s.replaceAll(',"wechatPay":"/orders/wechat.jpg"','');
 s=s.replace(/const price28=\{[^\n]+?\};/g,'const price28=window.MiaoPrices;');
 s=s.replaceAll('¥99',prices.basic).replaceAll('¥800',prices.advanced);
 s=s.replaceAll("listen(theatreWidth,'change',setLayout);","if(theatreWidth.addEventListener)listen(theatreWidth,'change',setLayout);").replaceAll("listen(theatreMouse,'change',setLayout);","if(theatreMouse.addEventListener)listen(theatreMouse,'change',setLayout);");
 s=s.replaceAll('确认后将替换这款产品的原视频。','仅更新当前账号的私人预览，普通访客页面保持不变。').replaceAll('确认后保存到这款产品的介绍页。','仅保存到当前账号的私人预览。');
 s=s.replace('请核对咨询内容。复制后请回微信发给我。','可以先复制留存，也可以核对后发给客服。').replace('<button type="submit" class="btn solid">复制咨询内容</button>','<button type="button" id="msOldContact" class="btn solid">编辑后发给客服</button><button type="submit" class="btn">复制咨询内容</button>');
 const fit=kind==='friend'?'<a class="ic-other" href="/full/#install">体验完整站</a>':'<a class="ic-other" href="/#install">好友试用页</a>';
 if(localPreview){
  s=sub(s,'<div class="install-help">','<div class="ic-switch"><button class="msOpen" data-ask-store type="button" aria-haspopup="dialog"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M20 15a3 3 0 0 1-3 3H9l-5 3V6a3 3 0 0 1 3-3h10a3 3 0 0 1 3 3zM8 9h8m-8 4h4"/></svg>人工客服 · 看回复</button><span>试用不收款</span>'+fit+'</div><div class="install-help">');
  if(full)s=s.replace('<footer><div class="wrap row">','<footer><div class="wrap row"><form method="post" action="/leave"><button class="ic-logoff" type="submit">退出试用</button></form>');
 }
 s=sub(s,"<p id=\"cp-status\" role=\"status\">只复制到剪贴板","<button type=\"button\" class=\"msInline\" data-do=\"ask\">编辑后发给客服</button><p id=\"cp-status\" role=\"status\">复制仅留存本地");
 s=sub(s,"case 'copy':copySheet(btn);break;","case 'ask':window.MiaoSupport.open(copyText(),isProblem()?'售后排查':'安装核对');break;case 'copy':copySheet(btn);break;");
 // Keep the original three homepage links. The shared consultant mounts once,
 // outside the content, so switching sections never creates a second button.
 s=s.replace("launch.innerHTML=playIcon+'<span>看区别</span>'","launch.innerHTML=playIcon+'<span>看视频对比</span>';launch.setAttribute('aria-label','看视频对比入门版和进阶版')");
 const bundle='<script>window.MiaoPrices=Object.freeze('+JSON.stringify(prices)+');</script>'+['rules','consult','reader','preflight','parts','ask','advisor'].map(k=>'<script src="/installation/'+k+'.js"></script>').join('');
 s=sub(s,'</head>','<link rel="icon" href="/entry/mark.webp"><link rel="stylesheet" href="/installation/preflight.css"><link rel="stylesheet" href="/installation/ask.css"><link rel="stylesheet" href="/installation/parts.css"><link rel="stylesheet" href="/installation/advisor.css"></head>');
 const last=s.lastIndexOf('<script>');assert.ok(last>10000);
 s=s.slice(0,last)+bundle+s.slice(last);
 assert.ok(!/\/orders\/wechat|微信收款码|id="payOriginal"/.test(s),'real payment found');
 for(const it of s.matchAll(/<script>([\s\S]*?)<\/script>/g))new Script(it[1]);
 return s;
}
const pages={friend:guest};
for(const name of ['full','edit']){
 const res=await mainWorker.fetch(new Request('https://preview.invalid/'+(name==='edit'?'?edit=1':'')),{});
 pages[name]=await res.text();
}
for(const [name,s] of Object.entries(pages)){
 if(isPublic&&name==='edit')continue;
 const built=isPublic?storefront(publish(enhance(s,name),name==='full'),name==='full'):enhance(s,name);
 if(isPublic){for(const it of built.matchAll(/<script>([\s\S]*?)<\/script>/g))new Script(it[1]);assert.ok(!/好友试用|测试预览|退出试用|私人预览|试用不收款/.test(built),'preview copy');}
 output('dist/'+name+'.html',built);
 console.log(name,Buffer.byteLength(built));
}
const core=invite.slice(0,invite.indexOf('function serveMovie('));
let gate=span(core,"  if((method==='GET'||method==='HEAD')&&Object.hasOwn(entryArt,path)){","  if(path==='/robots.txt')",'');
gate=span(gate,"  if(entry)return secured(method==='HEAD'?null:guestHtml"," }\n};","  return secured(null,204);\n");
gate=sub(gate,"const entry=['/','/index.html','/install','/install/'].includes(path);","const entry=['/','/index.html','/install','/install/','/full','/full/'].includes(path);");
gate=sub(gate,"Location:path.startsWith('/install')?'/install':'/'","Location:(path.startsWith('/full')?'/full/':path.startsWith('/install')?'/install':'/')+(url.searchParams.get('part')==='voice'?'?part=voice':path.startsWith('/full')&&url.searchParams.get('edit')==='1'?'?edit=1':'')");
gate=gate.replace("if(!count||count.until<=now)count=","count=traffic.get(client);if(!count||count.until<=now)count=").replace("if(traffic.size>1024)","if(!traffic.has(client)&&traffic.size>=4096)").replace("return form('尝试次数较多，请稍等一分钟再试。',429);","{const retry=form('尝试次数较多，请稍等一分钟再试。',429);retry.headers.set('Retry-After',String(count.until-now));return retry;}");
gate+="\nconst gateHtml="+JSON.stringify(get(invite,'gateHtml').replace('</head>','<link rel="icon" href="/entry/mark.webp"></head>').replace('专属访问','测试站 · 专属访问').replace('输入访问口令，对比入门版和进阶版。','输入试用口令，体验安装咨询和设备检测。'))+";\n";
output('dist/gate.mjs',isPublic?file('ops/public.mjs'):gate);
if(isPublic)output('dist/static/robots.txt','User-agent: *\nDisallow: /desk/\nDisallow: /support/\n');
output('dist/server.mjs',file('ops/server.mjs'));
// An isolated Windows acceptance server can keep identical native DLLs mapped.
cpSync('files',dest+'/files',{recursive:true,filter:(src,out)=>{
 if(src.endsWith('.package-lock.json'))return false;
 return process.platform!=='win32'||!/[.](dll|node)$/i.test(src)||!existsSync(out)||!read(src).equals(read(out))
}});
cpSync('inbox',dest+'/inbox',{recursive:true});
cpSync('mail',dest+'/mail',{recursive:true,filter:src=>!src.endsWith('.package-lock.json')});
output('dist/manifest.json',JSON.stringify({assets:Object.keys(assets),features:['device-check','ocr-local','booking-requests','guest-inbox','mail-opt-in','tickets','private-attachments','ticket-intake','mail-with-files','mail-replies','ai-consult','advisor-handoff','floating-assistant','staff-workbench','staff-reply-assist','private-merchant-cards','private-card-delivery',...(isPublic?['offer-catalog','guided-order']:[])]}));
console.log('media',Object.keys(assets).length);

