/* Shared consultation and appointment UI, using a single device state. */
(()=>{
'use strict';
const rules=window.MiaoRules;
const catalog={
 'codex-cc':['Codex · CC 版','codex','codex/cc',''],
 'claude-cc':['Claude Code · CC 版','claude','claude/cc',''],
 'codex-original':['ChatGPT + Codex 桌面版','gpt','codex/original','ChatGPT'],
 'claude-original':['Claude · 官方原版','claude','claude/original','Claude']
};
const prices=window.MiaoPrices;
const offers=prices.items||{};
for(const p of Object.values(offers))catalog[p.id]=[p.name,p.art,p.id,p.id==='gpt'?'ChatGPT':p.id==='claude'?'Claude':''];
const offerKeys=Object.keys(offers).filter(id=>offers[id].bookable||id==='claude');
const jobs={write:'写作、读资料',web:'做网页、写代码',art:'做图、剪视频',explore:'先了解一下'};
const wishes={trial:'想先按量使用',open:'还没想好',gpt:'想用 ChatGPT',claude:'想用 Claude'};
const systems={win:'Windows',mac:'Mac',other:'不确定',mobile:'只想在手机或平板上用'};
const versions={'11':'Windows 11','10':'Windows 10','8':'Windows 8 / 8.1','7':'Windows 7',unknown:'不知道版本'};
const archs={x64:'x64',arm:'ARM64',x86:'32 位',unknown:'不清楚'};
const chips={apple:'Apple 芯片（M 系列）',intel:'Intel 处理器',unknown:'其他或不确定'};
const macs={'27':'27','26':'26','15':'15','14':'14','13':'13','12':'12 或更早',unknown:'其他或不清楚'};
const nets={yes:'可以打开',no:'暂时不能',maybe:'不确定'};
const times={am:'上午',pm:'下午',eve:'晚上',custom:'自选时间'};
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const dayBJ=(n=0)=>new Date(Date.now()+28800000+n*86400000).toISOString().slice(0,10);
const schedule=()=>({when:'',part:'',from:'',to:''});
const computer=()=>({sys:'',win:'',arch:'',build:'',chip:'',mac:'',site:'',spec:'',checked:false,hint:'',...schedule()});
const fresh=()=>({jobs:[],wishes:[],note:'',product:'',...computer()});
let d=fresh(),mode='choose',page='first',serial=0,controller=null,autoTried=false;
let currentImage=null,clip=null,drag=null,answer=null;
const box=document.createElement('dialog');
box.id='installCheck';box.setAttribute('aria-labelledby','icTitle');
box.innerHTML='<div class="ic-top"></div><div class="ic-content" tabindex="-1"></div><div class="ic-bottom"></div>';
document.body.append(box);
const q=s=>box.querySelector(s),main=q('.ic-content'),foot=q('.ic-bottom');
const site=()=>catalog[d.product]?.[3]||'';
const named=key=>catalog[key]?.[0]||'先咨询';
const fee=k=>offers[k]?.fee||(k?'按需求核价':'待确认');
const btn=(k,t,cls='ic-link')=>'<button type="button" class="'+cls+'" data-cmd="'+k+'">'+t+'</button>';
const callout=(t,cls='')=>'<p class="ic-callout'+(cls?' '+cls:'')+'">'+esc(t)+'</p>';
const hint=t=>'<p class="ic-hint">'+t+'</p>';
const title=t=>'<h2 id="icTitle" tabindex="-1">'+t+'</h2>';
const list=(v,a)=>a.map(x=>v[x]).join('、');
const label=(t,id)=>'<label class="ic-label" for="'+id+'">'+t+'</label>';
const isMobileUA=()=>/Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent)||(navigator.maxTouchPoints>1&&/Mac/.test(navigator.platform))||!!navigator.userAgentData?.mobile;
const group=(key,name,labels,style='',multi=false,order=Object.keys(labels))=>{
 const opts=order.map(v=>{
  const on=multi?d[key].includes(v):d[key]===v;
  const wide=(key==='sys'&&v==='mobile')||(key==='win'&&v==='unknown');
  return '<label class="ic-opt'+(wide?' span':'')+(multi?' multi':'')+(on?' selected':'')+'"><input type="'+(multi?'checkbox':'radio')+'" name="'+key+'" value="'+v+'" '+(on?'checked':'')+'><span>'+esc(labels[v])+'</span></label>';
 }).join('');
 return '<fieldset data-group="'+key+'"><legend>'+name+'</legend><div class="ic-grid '+style+'">'+opts+'</div></fieldset>';
};
const dropdown=(id,caption,choices,keys,prompt)=>'<div class="ic-section">'+label(caption,id)+'<select id="'+id+'" data-value="'+id+'"><option value="">'+esc(prompt)+'</option>'+keys.map(k=>'<option value="'+k+'" '+(d[id]===k?'selected':'')+'>'+esc(choices[k])+'</option>').join('')+'</select></div>';
const clearTime=()=>Object.assign(d,schedule());
function invalidate(){d.checked=false;d.site='';clearTime()}
function changeProduct(key){if(key!==d.product){d.product=key;d.site='';clearTime()}}
const heading=()=>d.product?'<div class="ic-direct"><img src="'+(offers[d.product]?'/offers/'+offers[d.product].art+'-sm':'/showroom/16/'+catalog[d.product][1])+'.webp" alt=""><span>'+esc(named(d.product))+'</span><small class="ic-badge">'+esc(fee(d.product))+'</small></div>':'';
function description(){
 if(d.sys==='win')return [versions[d.win]||'Windows',d.build.trim(),archs[d.arch]].filter(Boolean).join(' · ');
 if(d.sys==='mac')return ['Mac',chips[d.chip],d.mac==='unknown'?'系统版本待确认':d.mac?'macOS '+macs[d.mac]:''].filter(Boolean).join(' · ');
 return systems[d.sys]||'待确认';
}
function summary(includeTime=false){
 return [['安装产品',named(d.product)],['主要用途',list(jobs,d.jobs)],['使用偏好',list(wishes,d.wishes)],['具体需求',d.note.trim()],['待装设备',description()],['补充配置',d.spec.trim()],
  [site()+' 官网',site()?nets[d.site]||'待确认':''],['参考服务费',d.product?fee(d.product):''],...(includeTime?[['意向日期',d.when],['北京时间',d.part==='custom'?d.from+' – '+d.to:times[d.part]]]:[])].filter(([,v])=>v);
}
const dl=rows=>'<div class="ic-summary-card"><dl>'+rows.map(([k,v])=>'<dt>'+esc(k)+'</dt><dd>'+esc(v)+'</dd>').join('')+'</dl></div>';
function first(){
 return title('你想用 AI 做什么？')+hint('选几项最贴近的，看看适合的工具和套餐。')+
 group('jobs','主要用途 <small>可多选</small>',jobs,'',true)+
 group('wishes','你更看重哪种方式？ <small>可多选</small>',wishes,'',true)+
 '<details '+(d.note?'open':'')+'><summary><span>补充一句你的想法 <small>选填</small></span></summary><textarea rows="3" maxlength="240" id="icNote" aria-label="补充你的想法" placeholder="比如：想做一个个人作品集网页，或整理 PDF 资料。">'+esc(d.note)+'</textarea>'+hint('请勿填写密码、验证码、密钥或他人隐私。')+'</details>';
}
function device(){
 const w=d.sys==='win',m=d.sys==='mac',old=['7','8'].includes(d.win);
 const mobile=isMobileUA();
 const camera='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M3 6.5h4L9 4h6l2 2.5h4v13H3Z"/><circle cx="12" cy="13" r="4"/></svg>';
 const helper='苹果电脑选 Mac，其他常见电脑选 Windows；不确定可直接点下方识别或拍照。';
 return heading()+title('准备装在哪台电脑上？')+hint(helper)+
 '<div class="ic-grid ic-tools">'+(mobile?btn('photo',camera+'拍照识别','ic-button ic-camera')+btn('detect','检测这台设备','ic-button'):btn('detect','检测这台电脑','ic-button')+btn('photo',camera+'拍照识别','ic-button ic-camera'))+'</div>'+
 (d.hint?callout(d.hint,'ic-auto'):hint(mobile?'正在用手机预约？拍一张电脑的系统信息，或直接在下面选。':'正在用待装电脑？已自动尝试识别；给另一台装请点下面切换或拍照。'))+
 group('sys','待安装电脑的系统',systems,'three')+
 (w?group('win','Windows 版本',versions,'',false,['11','10','8','7','unknown'])+
 (old||d.win==='10'?callout(rules.assess(d).why):'')+
 (!old?hint('怎么查版本？按 <b>Win + R</b>，输入 <b>winver</b> 回车就能看到。'):'')+
 (d.win==='10'?label('版本与内部版本号 <small>选填</small>','icBuild')+'<input id="icBuild" type="text" maxlength="52" value="'+esc(d.build)+'" placeholder="例如 22H2，19045.xxxx">':'')+
 (['10','11'].includes(d.win)?group('arch','系统类型 <small>设置 → 系统 → 关于</small>',archs):''):'')+
 (m?group('chip','芯片或处理器',chips,'stack')+
 '<div class="ic-tips"><span><b>Apple 芯片</b>左上角苹果菜单 → 关于本机，显示 Apple M1/M2/M3/M4</span><span><b>Intel 处理器</b>显示 Intel Core 等</span></div>'+
 dropdown('mac','macOS 版本',macs,['27','26','15','14','13','12','unknown'],'选择版本号的第一段'):'')+
 (['other','mobile'].includes(d.sys)?callout(rules.assess(d).why):'')+
 ((w&&!old||m)?'<details '+(d.spec?'open':'')+'><summary>补充电脑配置 <small>选填</small></summary><input type="text" id="icSpec" value="'+esc(d.spec)+'" maxlength="100" aria-label="补充电脑配置" placeholder="例如 16 GB 内存，剩余空间 50 GB"></details>':'')+
 (needsConfirmation()?'<label class="ic-check'+(d.checked?' checked':'')+'"><input type="checkbox" id="icConfirm" '+(d.checked?'checked':'')+'><span class="ic-check-body"><strong>确认：就是要给这台电脑装</strong><small id="icDeviceSummary">'+esc(description())+'</small></span></label>':'');
}
function needsConfirmation(){
 return d.sys==='mac'&&d.chip&&d.mac||d.sys==='win'&&d.win==='11'&&d.arch;
}
function reviewVisit(){
 const system=d.sys==='win'&&(['10','11'].includes(d.win))||d.sys==='mac'&&['apple','intel'].includes(d.chip);
 return !!(system&&d.product&&offers[d.product]?.bookable!==false&&rules.assess(d).key==='review'&&(!site()||d.win==='10'));
}
function planCard(){
 const offer=offers[d.product];
 if(!offer)return '<div class="ic-plan-card"><p>'+esc(d.product?'已安装的应用可单独配置接入。其他安装需求请咨询客服核价。':window.MiaoConsult.summary(prices))+'</p></div>';
 return '<div class="ic-plan-card"><div class="ic-plan-head"><b>'+esc(offer.name)+'</b><span class="ic-badge">'+esc(offer.fee)+'</span></div><p>'+esc(offer.note)+'</p></div>';
}
function advice(){
 const g=rules.assess(d),rec=rules.recommend(d);
 const keys=[...new Set([...offerKeys,...(d.product?[d.product]:[]),...rec.keys,...Object.keys(catalog).filter(k=>!offers[k])])];
 const names=Object.fromEntries(keys.map(k=>[k,named(k)+' · '+fee(k)+(rec.keys.includes(k)&&!offerKeys.length?'（推荐先看）':'')]));
 const allowTime=g.key==='ok'&&mode!=='consult';
 return title(g.key==='no'||mode!=='choose'?g.title:rec.title)+
 (mode==='choose'&&g.key!=='no'?hint(esc(rec.why)):'')+
 '<div class="ic-device-bar"><span><small>当前核对设备</small><b>'+esc(description())+'</b></span>'+btn('revise','更换设备','ic-chip')+'</div>'+
 dropdown('product','本次核对的服务',names,keys,'暂不选产品，先咨询')+
 planCard()+
 (site()&&g.key!=='no'&&d.sys!=='mobile'?group('site','这台电脑能打开 '+site()+' 官网吗？',nets,'three'):'')+
 callout(g.why)+
 '<div class="ic-chip-row">'+
 (d.product?btn('intro','看产品介绍','ic-chip')+btn('fees','对比服务费','ic-chip'):'')+
 (allowTime?btn('consult','暂不预约，先发咨询','ic-chip'):'')+
 (mode==='consult'&&g.key==='ok'?btn('intent','直接预约安装','ic-chip ic-chip-accent'):'')+
 (reviewVisit()?btn('intent','预约人工核对安装条件','ic-chip ic-chip-accent'):'')+
 btn('reset','重新开始','ic-chip ic-chip-muted')+
 '</div>';
}
function when(){
 return heading()+title(reviewVisit()?'预约核对安装条件':'预约安装')+hint(esc(description()))+
 (reviewVisit()?callout('先约个方便的时间由客服核对条件，确认可行后再安排安装。'):'')+
 '<div class="ic-section">'+label('哪天方便？','icDate')+'<input id="icDate" type="date" min="'+dayBJ()+'" max="'+dayBJ(30)+'" value="'+esc(d.when)+'"></div>'+
 group('part','理想时段 <small>北京时间</small>',times)+
 (d.part==='custom'?'<div class="ic-grid ic-section"><div>'+label('开始时间','icFrom')+'<input id="icFrom" type="time" value="'+esc(d.from)+'"></div><div>'+label('结束时间','icTo')+'<input id="icTo" type="time" value="'+esc(d.to)+'"></div></div>':'')+
 callout('这里只是先登记你的意向时间，客服在工单里确认后才生效。');
}
function finish(){
 const planned=page==='preview',g=rules.assess(d);
 return title(planned?'核对预约信息':'我的咨询单')+dl(summary(planned))+
 (planned?callout('下一步可以修改需求。提交预约申请后，在「我的工单」里查看客服确认的时间。'):callout(g.why))+
 hint(esc(offers[d.product]?.cover||'订阅及用量以所选服务为准')+'。提交申请不收款。')+
 '<div class="ic-chip-row">'+btn('keepCopy','复制一份留存','ic-chip')+btn('revise','修改设备','ic-chip')+btn('reset','重新开始','ic-chip ic-chip-muted')+'</div>'+
 '<textarea id="icManual" readonly hidden rows="6" aria-label="手动复制"></textarea>';
}
function bottom(){
 const back=page==='first'||page==='device'&&mode!=='choose'?'':btn('back','上一步','ic-back');
 const count=d.jobs.length+' 项用途 · '+d.wishes.length+' 项偏好';
 const g=rules.assess(d);
 const next={first:'下一步',device:'查看建议',advice:g.key==='ok'&&mode!=='consult'?'选择意向时间':'整理咨询单',time:'核对预约信息',summary:'带入咨询工单',preview:'带入预约申请',photo:'开始本机识别'}[page];
 foot.innerHTML='<p id="icError" role="alert"></p><div class="ic-actions">'+back+btn('next',next,'ic-primary')+'</div><div class="ic-status" role="status">'+(page==='first'?'已选 '+count:page==='photo'?'图片仅在当前浏览器处理，不上传服务器':page==='device'?'已自动识别可随时改，确认后继续':'预约由客服确认，站内不收款')+'</div>';
}
function render(top=true,focus=''){
 const pages=['first','device','advice','time','summary','preview'];
 const names=['使用需求','设备确认','安装建议','意向时段','咨询单','预约核对'];
 const idx=pages.indexOf(page),prefix=mode==='choose'?'帮我选':mode==='consult'?'先咨询':'预约安装';
 q('.ic-top').innerHTML='<b>'+prefix+'</b><span>'+(names[idx]||'拍照识别')+'</span>'+((idx===0||idx===1||idx===2)?'<span class="ic-step">'+(mode==='choose'?(idx+1)+' / 3':idx+' / 2')+'</span>':'')+
  (page==='photo'?'':'<button type="button" class="ic-ask-now" data-cmd="quickAsk" aria-label="带上本步选项，打开 AI 咨询" title="打开 AI 咨询" aria-haspopup="dialog" aria-controls="aiConsult"><svg viewBox="0 0 30 28" width="28" height="26" fill="none" stroke="currentColor" stroke-width="1.45" aria-hidden="true"><path d="M5 21C1 18 1 8 5 5c4-3 16-3 20 0s4 13 0 16c-3 2-8 2-12 2l-6 3 .9-4Z"/><path stroke-linecap="round" stroke-linejoin="round" d="m8.8 17 3.3-8 3.2 8m-5-2.7h3.9M18 9h3m-1.5 0v8M18 17h3"/></svg></button>')+'<button type="button" data-cmd="close" aria-label="关闭">×</button>';
 const y=main.scrollTop;
 main.innerHTML=({first,device,advice,time:when,summary:finish,preview:finish,photo:photoPage})[page]();
 bottom();
 if(top){main.scrollTop=0;q('#icTitle').focus({preventScroll:true})}
 else{main.scrollTop=y;const el=focus&&q(focus);if(el){el.focus({preventScroll:true});el.closest('label')?.scrollIntoView({block:'nearest'})}}
}
function goto(where){
 page=where;render();
 if(where==='device'&&!d.sys&&!d.hint&&!autoTried)autoDetect();
}
function error(text,field){
 q('#icError').textContent=text;
 const el=field&&q(field);if(el){el.focus({preventScroll:true});(el.closest('fieldset,.ic-check')||el).scrollIntoView({block:'nearest'})}
}
function open(next='choose',key='',fromConsult=null){
 stopPicture();
 mode=next;
 autoTried=false;
 if(fromConsult){
  const hint=window.MiaoConsult.hints(fromConsult);
  // Never turn a browser hint or a question into a confirmed installation.
  if(!d.sys&&!d.checked&&hint.sys){
   Object.assign(d,hint,{hint:'已带入咨询中的设备信息，请核对。'});
   invalidate();
  }
 }
 if(mode!=='choose')changeProduct(key);
 page=mode==='choose'?'first':'device';
 document.querySelectorAll('video').forEach(v=>v.pause());
 document.querySelectorAll('dialog[open]').forEach(dlg=>{if(dlg!==box)dlg.close()});
 if(!box.open)box.showModal();
 document.body.classList.add('lock');render();
 if(page==='device'&&!d.sys&&!d.hint&&!autoTried)autoDetect();
}
window.InstallCheck=Object.freeze({open});
function friendlyDetectText(hint){
 if(hint.sys==='win'){
  const label=[versions[hint.win]||'Windows 电脑',archs[hint.arch]].filter(Boolean).join(' · ');
  return '已自动识别为 '+label+' · 给另一台电脑装请直接点下面切换';
 }
 if(hint.sys==='mac')return ['本机可能是 Mac',hint.chip?'Apple 芯片':'',hint.mac?'macOS '+hint.mac:'','请核对待安装电脑'].filter(Boolean).join(' · ');
 return hint.message;
}
async function autoDetect(){
 autoTried=true;
 const id=++serial;
 const hint=await rules.detect();
 if(id!==serial||page!=='device'||!box.open||d.sys)return;
 if(hint.mobile){d.hint='当前像是手机或平板 · 请按待安装的电脑选择系统，也可以拍照识别。';render(false);return}
 if(!hint.sys)return;
 d.sys=hint.sys;d.win=hint.win||'';d.arch=hint.arch||'';d.mac=hint.mac||'';d.chip=hint.chip||'';d.hint=friendlyDetectText(hint);invalidate();
 render(false);
}
async function detect(){
 const id=++serial;
 const button=q('[data-cmd=detect]');if(button){button.disabled=true;button.textContent='正在读取…'}
 const hint=await rules.detect();
 if(id!==serial||page!=='device'||!box.open)return;
 if(hint.mobile||!hint.sys){d.hint=hint.message;render(false);return}
 const conflict=['sys','win','arch','chip','mac'].some(k=>d[k]&&hint[k]&&d[k]!==hint[k]);
 if(conflict){d.hint=hint.message+' 与已填信息不一致，保留了原选择。请手动核对。';invalidate()}
 else{
  for(const key of ['sys','win','arch','chip','mac'])d[key]=d[key]||hint[key]||'';
  d.hint=friendlyDetectText(hint);invalidate();
 }
 render(false);
}

function photoPage(){
 return title('拍下电脑的系统信息')+
 '<div class="ic-tips"><span><b>Windows</b>按 Win + R，输入 winver 并回车</span><span><b>Mac</b>点左上角苹果菜单 → 关于本机</span></div>'+
 hint('只保留系统、版本和芯片，避开姓名、序列号和聊天通知。普通桌面通常无法判定准确版本。')+
 '<div class="ic-grid">'+btn('camera','拍照','ic-button')+btn('upload','选择截图','ic-button')+'</div>'+
 '<input id="icPhoto" hidden type="file" accept="image/*" capture="environment"><input id="icFile" type="file" accept="image/*" hidden>'+
 '<div id="icCrop" hidden><div class="ic-preview"><canvas id="icCanvas" aria-label="预览图，可拖动框选系统信息区域"></canvas></div><div class="ic-spread">'+btn('rotate','旋转 90°','ic-chip')+btn('whole','恢复整张','ic-chip')+'</div>'+hint('拖动框选系统信息区域，也可以直接识别整张。')+'</div>'+
 '<div id="icProgress" class="ic-hint" role="status">支持截屏、相册和粘贴图片。建议 JPG 或 PNG，单张不超过 10 MB。首次识别需下载约 8 MB 组件。</div><div id="icRecognized"></div>';
}
function releaseImage(){
 currentImage=null;clip=drag=null;
 const canvas=q('#icCanvas');if(canvas){canvas.width=canvas.height=1}
}
function stopPicture(){++serial;controller?.abort();controller=null;releaseImage();answer=null}
function paint(){
 const c=q('#icCanvas');if(!c||!currentImage)return;
 const g=c.getContext('2d');
 c.width=currentImage.width;c.height=currentImage.height;
 g.drawImage(currentImage,0,0);
 if(!clip)return;
 const {x,y,w,h}=clip;
 g.fillStyle='rgba(1,15,12,.56)';
 g.beginPath();g.rect(0,0,c.width,c.height);g.rect(x,y,w,h);g.fill('evenodd');
 g.strokeStyle='#ffe2a0';g.lineWidth=Math.max(2,c.width/260);g.strokeRect(x,y,w,h);
}
function point(e){
 const c=q('#icCanvas'),b=c.getBoundingClientRect();
 return [Math.round(Math.max(0,Math.min(1,(e.clientX-b.left)/b.width))*c.width),Math.round(Math.max(0,Math.min(1,(e.clientY-b.top)/b.height))*c.height)];
}
main.addEventListener('pointerdown',e=>{
 if(e.target.id!=='icCanvas'||controller||!currentImage)return;
 e.target.setPointerCapture?.(e.pointerId);drag=point(e);clip=null;paint()
});
main.addEventListener('pointermove',e=>{
 if(!drag||e.target.id!=='icCanvas'||controller)return;
 const [x,y]=point(e);clip={x:Math.min(drag[0],x),y:Math.min(drag[1],y),w:Math.abs(drag[0]-x),h:Math.abs(drag[1]-y)};paint()
});
for(const evt of ['pointerup','pointercancel'])main.addEventListener(evt,()=>{if(drag){drag=null;if(!clip||clip.w<28||clip.h<25)clip=null;paint()}});
async function loadFile(file){
 if(!file||page!=='photo'||controller)return;
 stopPicture();const id=serial;
 q('#icCrop').hidden=true;q('#icRecognized').replaceChildren();q('#icError').textContent='';
 q('#icProgress').textContent='正在打开图片…';
 q('[data-cmd=next]').textContent='开始本机识别';
 if(!file.size||file.size>10*1024*1024||!/^image\/(jpe?g|png|gif|webp|heic|heif|bmp|avif)$/i.test(file.type)){
  q('#icProgress').textContent='请选择一张 10 MB 内的图片，推荐 JPG 或 PNG。';return
 }
 const img=new Image(),url=URL.createObjectURL(file);
 try{
  await new Promise((resolve,reject)=>{img.onload=resolve;img.onerror=reject;img.src=url});
  if(serial!==id)return;
  const w=img.naturalWidth,h=img.naturalHeight;
  if(!w||!h||w*h>24000000||Math.max(w,h)>12500)throw Error();
  const scale=Math.min(1,2400/Math.max(w,h));
  const c=document.createElement('canvas');c.width=Math.round(w*scale);c.height=Math.round(h*scale);
  const ctx=c.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(img,0,0,c.width,c.height);
  currentImage=c;q('#icCrop').hidden=false;paint();q('#icProgress').textContent='图片已在本机打开。确认内容后点下方按钮。';
 }catch{if(serial===id)q('#icProgress').textContent='图片过大或无法读取，请改用系统信息窗口的 JPG、PNG 截图。'}
 finally{URL.revokeObjectURL(url)}
}
box.addEventListener('paste',e=>{if(page==='photo'&&e.clipboardData?.files[0]){e.preventDefault();loadFile(e.clipboardData.files[0])}});
async function recognize(){
 if(controller)return;
 const source=currentImage;if(!source)return error('请先拍照或选择一张系统信息截图。');
 if(!window.AbortController||!window.miaowuOCR)return error('当前浏览器无法识别，请返回手填。');
 const id=++serial;controller=new AbortController();
 const progress=text=>{if(serial===id)q('#icProgress').textContent=text};
 const setBusy=value=>{for(const k of ['camera','upload','rotate','whole','next'])q('[data-cmd="'+k+'"]').disabled=value};
 setBusy(true);q('#icError').textContent='';q('[data-cmd=back]').textContent='取消识别';
 try{
  const part=clip||{x:0,y:0,w:source.width,h:source.height};
  const c=document.createElement('canvas');c.width=part.w;c.height=part.h;
  c.getContext('2d').drawImage(source,part.x,part.y,part.w,part.h,0,0,part.w,part.h);
  const data=await new Promise(r=>c.toBlob(r,'image/png'));c.width=c.height=1;
  if(id!==serial)return;
  const r=await window.miaowuOCR.read(data,{signal:controller.signal,onProgress:progress});
  if(id!==serial)return;
  if(!r.sys){progress('没有读到可靠的系统信息。请框选 winver 或“关于本机”窗口，换张清晰图片，或返回手动填写。');return}
  const conflict=['sys','win','arch','chip','mac'].some(k=>d[k]&&r[k]&&d[k]!==r[k]);
  answer=r;
  const detected=r.sys==='win'?[versions[r.win]||'Windows',r.build,archs[r.arch]]:['Mac',chips[r.chip],r.mac?'macOS '+r.mac:''];
  progress(r.desktopHint?'仅根据桌面推测系统类型，无法确认版本和芯片。请核对后再选择。':conflict?'识别信息与原填写不一致，请核对是否为同一台电脑。返回可保留原填写。':'识别完成。请核对下方结果，缺少的项目可以手动补充。');
  q('#icRecognized').innerHTML=callout(detected.filter(Boolean).join(' · '))+(conflict?hint('原填写　'+esc(description())):'');
  q('[data-cmd=next]').textContent='采用识别结果';q('#icCrop').hidden=true;releaseImage();main.scrollTop=0;
 }catch(e){if(serial===id)progress(e.message?.includes('请')?e.message:'本机识别失败，请重试或返回手动选择。')}
 finally{if(id===serial){controller=null;setBusy(false);q('[data-cmd=back]').textContent='上一步'}}
}
function useAnswer(){
 const a=answer,version=macs[a.mac]?a.mac:a.mac&&Number(a.mac)<12?'12':'';
 Object.assign(d,computer(),{sys:a.sys,win:a.win,build:a.build,arch:a.arch,chip:a.chip,mac:version,hint:a.desktopHint?'仅按桌面外观推测，仍需本人核对系统和具体版本。':'已采用本机识别结果，请核对下方信息并补充缺少的项目。'});
 stopPicture();goto('device');
}
function checkTime(){
 const g=rules.assess(d);if(g.key!=='ok'&&!reviewVisit()){goto('advice');return false}
 if(rules.expired(d)){
  if(page!=='time')goto('time');
  error(!d.when?'请先选择日期。':!d.part?'请选择意向时段。':d.part==='custom'?'请填写未过期的开始和结束时间，结束时间须晚于开始时间。':'这个时段已过，请更换日期或时段。');return false
 }
 return true
}
async function copy(){
 const planned=page==='preview';
 if(planned&&!checkTime())return;
 const lines=[planned?'喵喵屋 · 预约申请':'喵喵屋 · 安装咨询',...summary(planned).map(([a,b])=>a+' · '+b),planned?'请帮我确认安装条件和时间，感谢！':rules.assess(d).why,offers[d.product]?.note||'订阅及用量以所选服务为准。'];
 const text=lines.join('\n'),id=serial;
 try{await navigator.clipboard.writeText(text);if(id===serial)q('.ic-status').textContent='已复制，提交工单后客服才能看到。'}
 catch{if(id!==serial)return;const area=q('#icManual');area.value=text;area.hidden=false;area.focus();area.select();area.scrollIntoView({block:'nearest'});q('.ic-status').textContent='已选中文字，请长按复制。'}
}
function proceed(){
 if(page==='first'){
  if(!d.jobs.length)return error('请至少选一项用途。拿不准可以选“先了解一下”。','[name=jobs]');
  if(!d.wishes.length)return error('请至少选一项偏好。也可以选“还没想好”。','[name=wishes]');
  const keys=rules.recommend(d).keys;
  if(!d.product&&keys.length===1)changeProduct(keys[0]);
  goto('device');
 }else if(page==='device'){
  if(!d.sys)return error('请选择待安装电脑的系统。','[name=sys]');
  if(d.sys==='win'&&!d.win)return error('请选择 Windows 版本，不确定可以选“不知道版本”。','[name=win]');
  if(d.sys==='win'&&d.win==='11'&&!d.arch)return error('请选择系统类型，也可以选择“不清楚”。','[name=arch]');
  if(d.sys==='mac'&&!d.chip)return error('请确认芯片或选择“其他或不确定”。','[name=chip]');
  if(d.sys==='mac'&&!d.mac)return error('请确认 macOS 版本，也可以选择“其他或不清楚”。','#mac');
  if(needsConfirmation()&&!d.checked)return error('请先勾选下方“确认：就是要给这台电脑装”完成核对。','#icConfirm');
  goto('advice');
 }else if(page==='advice'){
  if(rules.assess(d).key==='ok'&&mode!=='consult'){d.when=d.when||dayBJ(1);goto('time')}
  else goto('summary');
 }else if(page==='time'){if(checkTime())goto('preview')}
 else if(page==='photo'){if(answer)useAnswer();else recognize()}
 else sendToDesk();
}
function sendToDesk(){
 const isTime=page==='preview';
 if(isTime&&!checkTime())return;
 const pairs=summary(isTime);
 if(isTime&&reviewVisit())pairs.unshift(['预约目的','先核对安装条件，确认后再安排安装']);
 const known={product:offers[d.product]?.label||catalog[d.product]?.[0]||'还没选好',system:d.sys==='win'?({'11':'Windows 11','10':'Windows 10','7':'Windows 7 / 8 / 8.1','8':'Windows 7 / 8 / 8.1'}[d.win]||'Windows 版本不详'):d.sys==='mac'?({apple:'Mac · M 系列',intel:'Mac · Intel'}[d.chip]||'Mac 芯片不详'):'其他或不确定',version:d.sys==='win'?d.build:d.sys==='mac'&&d.mac&&d.mac!=='unknown'?'macOS '+macs[d.mac]:'',date:d.when,period:d.part==='custom'?d.from+' – '+d.to:times[d.part]};
 window.MiaoSupport.open(pairs.filter(([k])=>!['意向日期','北京时间','安装产品'].includes(k)).map(([k,v])=>k+' · '+v).join('\n')||(isTime?'希望预约安装，请核对时间。':'请帮我核对安装条件。'),isTime?'预约咨询':'安装核对',known);
}
const reset=()=>{d=fresh();autoTried=false;open('choose')};
function cancelRead(){++serial;const b=q('[data-cmd=detect]');if(b){b.disabled=false;if(b.textContent==='正在读取…')b.textContent=isMobileUA()?'检测这台设备':'检测这台电脑'}}
box.addEventListener('input',e=>{
 const field={icNote:'note',icSpec:'spec',icBuild:'build',icDate:'when',icFrom:'from',icTo:'to'}[e.target.id];
 if(field){cancelRead();d[field]=e.target.value;q('#icError').textContent='';
  if(field==='build'||field==='spec'){invalidate();const c=q('#icConfirm');if(c){c.checked=false;c.closest('.ic-check')?.classList.remove('checked')}}
 }
});
box.addEventListener('change',e=>{
 const el=e.target;
 if(el.type==='file'){const f=el.files[0];el.value='';loadFile(f);return}
 cancelRead();q('#icError').textContent='';
 const key=el.name,v=el.value;
 if(el.id==='icConfirm'){d.checked=el.checked;el.closest('.ic-check')?.classList.toggle('checked',el.checked);return}
 if(el.id==='product'){changeProduct(v);render(false,'#product');return}
 if(el.id==='mac'){d.mac=v;d.hint='';invalidate();render(false,'#mac');return}
 if(key==='jobs'||key==='wishes'){
  const excl=key==='jobs'?'explore':'open';
  d[key]=!el.checked?d[key].filter(k=>k!==v):v===excl?[v]:[...d[key].filter(k=>k!==excl),v];
  changeProduct('');
  for(const i of box.querySelectorAll('[name="'+key+'"]')){i.checked=d[key].includes(i.value);i.closest('label').classList.toggle('selected',i.checked)}
  bottom();return
 }
 if(!['sys','win','arch','chip','site','part'].includes(key))return;
 if(key==='sys'){Object.assign(d,computer(),{sys:v})}
 if(key==='win'){d.win=v;d.build='';d.arch='';d.hint='';invalidate()}
 if(key==='arch'||key==='chip'){d[key]=v;d.hint='';invalidate()}
 if(key==='site'){d.site=v;clearTime()}
 if(key==='part'){d.part=v;d.from='';d.to=''}
 render(false,'[name="'+key+'"][value="'+v+'"]')
});
box.addEventListener('click',e=>{
 const k=e.target.closest('button')?.dataset.cmd;if(!k)return;
 if(k==='close'){box.close();return}
 if(k==='quickAsk'){
  // Only the choices on screen become an editable question. Leave notes,
  // free-text build details and photos out of external model context.
  const subject=[d.product?named(d.product):'',list(jobs,d.jobs),list(wishes,d.wishes),
   window.MiaoConsult.describe(window.MiaoConsult.hints(d))].filter(Boolean).join('，');
  window.MiaoAdvisor.open(subject?subject+'，'+(page==='first'?'选哪款合适？':'安装前还要核对什么？'):'');
  return
 }
 if(k==='askStore'){sendToDesk();return}
 if(k==='keepCopy'){copy();return}
 if(k==='detect')return detect();
 if(k==='camera'||k==='upload'){q(k==='camera'?'#icPhoto':'#icFile').click();return}
 if(k==='whole'){clip=null;paint();return}
 if(k==='rotate'&&currentImage){
  const c=document.createElement('canvas');c.width=currentImage.height;c.height=currentImage.width;
  const g=c.getContext('2d');g.translate(c.width,0);g.rotate(Math.PI/2);g.drawImage(currentImage,0,0);currentImage=c;clip=null;paint();return
 }
 if(page!=='photo')cancelRead();
 if(k==='next')return proceed();
 if(k==='back'){
  if(page==='photo')stopPicture();
  return goto(({device:'first',photo:'device',advice:'device',summary:'advice',time:'advice',preview:'time'})[page]||'first')
 }
 if(k==='photo')return goto('photo');
 if(k==='revise')return goto('device');
 if(k==='reset')return reset();
 if(k==='fees')return error(window.MiaoConsult.summary(prices,offers[d.product]?.section));
 if(k==='intro'&&d.product){box.close();if(window.MiaoOffers)window.MiaoOffers.view(offers[d.product]?.id||'start');else location.hash='install/'+catalog[d.product][2];return}
 if(k==='consult')return goto('summary');
 if(k==='intent'&&(rules.assess(d).key==='ok'||reviewVisit())){d.when=d.when||dayBJ(1);goto('time')}
});
box.addEventListener('close',()=>{if(!box.open){stopPicture();main.replaceChildren();document.body.classList.toggle('lock',!!document.querySelector('dialog[open]'))}});
window.addEventListener('pagehide',()=>{stopPicture();if(box.open&&page==='photo')box.close()});
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&box.open&&page==='preview')checkTime()});
window.addEventListener('pageshow',()=>{if(box.open&&page==='preview')checkTime()});
})();
