(function ticketFiles(){
 'use strict';
 const MB=1024*1024;
 const make=(tag,cls,text)=>{const n=document.createElement(tag);n.className=cls;if(text)n.textContent=text;return n};
 const pretty=n=>n<1024?n+' B':n<MB?Math.ceil(n/1024)+' KB':(n/MB).toFixed(1)+' MB';
 const picture=/\.(jpg|jpeg|png|webp)$/i;
 function icon(type){
  const s=document.createElementNS('http://www.w3.org/2000/svg','svg');
  s.setAttribute('viewBox','0 0 24 24');s.setAttribute('aria-hidden','true');
  const p=document.createElementNS(s.namespaceURI,'path');
  p.setAttribute('d',type==='pic'?'M5 4h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V6q0-2 2-2ZM3 16l5-5 5 5 3-3 5 5M16 8a1.3 1.3 0 1 1-2.6 0 1.3 1.3 0 1 1 2.6 0Z':'M20 11.5 11.4 20a5.4 5.4 0 0 1-7.6-7.6l9.3-9.2a3.7 3.7 0 1 1 5.2 5.2L9.4 17.3A2 2 0 1 1 6.6 14.5l8-8');
  s.append(p);return s
 }
 function inspect(url,name,download){
  const panel=make('dialog','mwPicture'),bar=make('div','mwViewerBar'),img=new Image();
  if(url.includes('/api/card?seq='))panel.dataset.cashSeq=new URL(url,location.href).searchParams.get('seq');
  panel.setAttribute('aria-label','图片预览');img.alt=name;img.src=url;
  const close=make('button','','关闭'),save=make('a','','下载');close.type='button';close.onclick=()=>panel.close();save.href=download||url;save.download=name;
  bar.append(make('span','',name),save,close);panel.append(bar,img);
  document.body.append(panel);panel.addEventListener('close',()=>panel.remove());panel.addEventListener('click',e=>{if(e.target===panel)panel.close()});
  panel.showModal();close.focus()
 }
 function picker(place,area,onChange,fail,prefix){
  const clip=make('div','mwUpload'),bar=make('div','mwChooser'),list=make('div','mwStaged'),note=make('span','mwSize','最多 3 个 · 共 10 MB');
  const tip=make('details','mwTypeHelp');tip.append(make('summary','','格式说明'),make('p','','支持 JPG、PNG、WebP、PDF、DOCX、XLSX、PPTX、TXT、LOG、CSV、MD 和 JSON。可粘贴或拖入文件。图片会重新编码，发送前请遮挡账号、密钥和个人信息。'));
  let selected=[],locked=false,version=0;
  function signal(){version++;onChange()}
  function redraw(){
   list.replaceChildren();list.hidden=!selected.length;
   note.textContent=selected.length?selected.length+' / 3 · '+pretty(selected.reduce((n,t)=>n+t.file.size,0)):'最多 3 个 · 共 10 MB';
   for(const item of selected){
    const f=item.file,row=make('div','mwSlot'),remove=make('button','mwRemove','×');
    if(item.url){
     const v=make('button','mwThumb'),img=new Image();img.src=item.url;img.alt='预览 '+f.name;v.type='button';v.onclick=()=>inspect(item.url,f.name);v.append(img);row.append(v)
    }else row.append(make('b','mwKind',f.name.split('.').pop().toUpperCase()));
    const title=make('span','mwName',f.name);title.title=f.name;
    remove.type='button';remove.disabled=locked;remove.setAttribute('aria-label','移除 '+f.name);
    remove.onclick=()=>{if(locked)return;selected=selected.filter(s=>s!==item);if(item.url)URL.revokeObjectURL(item.url);redraw();signal()};
    row.append(title,make('small','',pretty(f.size)),remove);list.append(row)
   }
   for(const b of bar.querySelectorAll('button,input'))b.disabled=locked||selected.length>=3;
  }
  function add(files){
   if(locked)return;
   const incoming=Array.from(files);if(!incoming.length)return;
   if(incoming.length+selected.length>3)return fail('每条消息最多附 3 个文件。');
   if(incoming.reduce((n,x)=>n+x.size,selected.reduce((n,x)=>n+x.file.size,0))>10*MB)return fail('附件合计超过 10 MB，请分开发送。');
   for(const f of incoming){
    if(!f.size)return fail('空文件无法发送，请重新选择。');
    if(!/\.(jpe?g|png|webp|pdf|docx|xlsx|pptx|txt|log|csv|md|json)$/i.test(f.name))return fail('暂不支持这个文件格式。照片请用 JPG、PNG 或 WebP。');
   }
   for(const file of incoming)selected.push({file,url:picture.test(file.name)?URL.createObjectURL(file):''});
   fail('');redraw();signal()
  }
  for(const [kind,title,accept] of [['pic','图片','image/jpeg,image/png,image/webp'],['doc','文件','.pdf,.docx,.xlsx,.pptx,.txt,.csv,.log,.json,.md,.jpg,.jpeg,.png,.webp']]){
   const control=make('button','mwPick',title),input=make('input','mwFile');control.prepend(icon(kind));control.type='button';control.id=prefix+(kind==='pic'?'Image':'Document');
   input.type='file';input.multiple=true;input.accept=accept;input.hidden=true;input.id=control.id+'Input';input.setAttribute('aria-label','选择'+title);
   control.onclick=()=>input.click();input.onchange=()=>{add(input.files);input.value=''};bar.append(control,input)
  }
  area.addEventListener('paste',e=>{if(e.clipboardData?.files?.length){e.preventDefault();add(e.clipboardData.files)}});
  const region=place.parentElement;
  for(const type of ['dragover','drop','dragleave'])region.addEventListener(type,e=>{
   if(!Array.from(e.dataTransfer?.types||[]).includes('Files'))return;
   e.preventDefault();region.classList.toggle('mwHover',type==='dragover');
   if(type==='drop')add(e.dataTransfer.files)
  });
  bar.append(note);clip.append(bar,list,tip);place.append(clip);
  function clear(){for(const s of selected)if(s.url)URL.revokeObjectURL(s.url);selected=[];redraw();version++}
  redraw();
  return {get count(){return selected.length},get version(){return version},clear,
   lock(x){if(locked!==x){locked=x;redraw()}},
   form(entry){const f=new FormData();f.append('entry',JSON.stringify(entry));for(const s of selected)f.append('uploads',s.file,s.file.name);return f}}
 }
 function display(target,files,staff=false){
  if(!files?.length)return;
  const group=make('div','mwSent');
  for(const file of files){
   const href=(staff?'/desk':'/support')+'/api/files/'+encodeURIComponent(file.id),download=href+'?download=1';
   const box=make('div','mwSentFile');
   if(file.image){
    const b=make('button','mwPicButton'),img=new Image();b.type='button';b.onclick=()=>inspect(href,file.name,download);
    img.loading='lazy';img.src=href+'?view=thumb';img.alt='查看 '+file.name;b.append(img);box.append(b)
   }
   const a=make('a','mwDownload');a.download=file.name;a.href=download;a.title='下载 '+file.name;
   a.append(icon('doc'),make('span','',file.name),make('small','',pretty(file.bytes)));box.append(a);group.append(box)
  }
  target.append(group)
 }
 function showCard(target,card,staff=false){
  const box=make('div','mwPayCard');
  box.append(make('b','mwPayTitle',card.method+'收款码'),make('span','mwPayName','收款方　'+card.merchant));
  if(card.active){
   const href=(staff?'/desk':'/support')+'/api/card?seq='+encodeURIComponent(card.seq);
   const zoom=make('button','mwPayImage'),img=new Image();
   zoom.type='button';img.src=href;img.alt='查看'+card.method+'商户收款码大图';
   zoom.onclick=()=>inspect(href,card.method+'收款码',href);
   img.onerror=()=>{zoom.disabled=true;zoom.textContent='图片不可用，请刷新工单核实。'};
   zoom.append(img);box.append(zoom,make('small','','点击看大图。仅按工单约定的金额支付，请勿发送个人付款码或验证码。'))
  }else box.append(make('small','mwPayOff','已撤回，请勿继续使用。已付款请联系客服核对。'));
  target.append(box)
 }
 function syncCards(t){
  for(const panel of document.querySelectorAll('dialog.mwPicture[data-cash-seq][open]')){
   if(!t?.messages.some(m=>m.card?.active&&String(m.seq)===panel.dataset.cashSeq))panel.close()
  }
 }
 window.MiaowuFiles=Object.freeze({picker,display,showCard,syncCards});
})();
