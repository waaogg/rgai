// Patches the original, decoded v28 client. Keep transformations bounded and
// fail the build if a future upstream release has changed the relevant block.
function span(src, begin, end, content) {
  const a = src.indexOf(begin), b = src.indexOf(end,a+begin.length);
  if (a < 0 || b < 0 || a !== src.lastIndexOf(begin)) throw Error('Missing or ambiguous block: '+begin);
  return src.slice(0,a)+content+src.slice(b);
}
function sub(src, token, value){
  const a=src.indexOf(token);
  if(a<0||a!==src.lastIndexOf(token))throw Error('Missing or ambiguous line: '+token.slice(0,90));
  return src.slice(0,a)+value+src.slice(a+token.length);
}
function code(fn){const text=fn.toString();return text.slice(text.indexOf('{')+1,text.lastIndexOf('}'))}

export function patchFiles(src) {
  let part = src.slice(src.indexOf('async function handleFiles('),src.indexOf('async function handleAgent('));
  const old = part;
  part = sub(part,'  const hash = await crypto.subtle.digest(',`  if (!env?.BUCKET) return reply(503,'私人存储暂时不可用。');
  try {
  const hash = await crypto.subtle.digest(`);
  part=span(part,'    if (+size > (notes ?', "    if(!result)return reply(409",code(fileWrite));
  part=sub(part,'  return new Response(method === \'HEAD\' ? null : object.body, { status, headers: out });',`  return new Response(method === 'HEAD' ? null : object.body, { status, headers: out });
  } catch {
    out.delete('Content-Length'); out.delete('Content-Range'); out.delete('ETag');
    return reply(503,'私人存储暂时不可用，请稍后重试。');
  }`);
  return sub(src,old,part);
}

async function fileWrite(){
    const community = path[1]==='ai'||path[1]==='study';
    const maxSize = notes ? (community ? 1000000 : 15000) : 80 * 1024 * 1024;
    if (+size > maxSize) return reply(413,notes?'文字不能超过 '+maxSize+' 字节。':'视频不能超过 80 MB。');
    const revision=headers.get('X-Draft-Revision')?.trim();
    if(!revision)return reply(428,'缺少版本，请重新读取。');
    if(revision!=='new'&&!/^"[a-zA-Z0-9._:-]{1,160}"$/.test(revision))return reply(400,'版本信息无效。');
    let body = request.body;
    if (notes) {
      body = await request.arrayBuffer();
      if(body.byteLength!==+size)return reply(400,'文字长度不符。');
      try{
        const text=new TextDecoder('utf-8',{fatal:true}).decode(body);
        if(community){
          const doc=JSON.parse(text);
          const valid=p=>p&&typeof p.liked==='boolean'&&Array.isArray(p.replies)&&p.replies.every(x=>typeof x==='string');
          if(!valid(doc?.sample)||!Array.isArray(doc.posts)||!doc.posts.every(p=>valid(p)&&typeof p.text==='string'&&typeof p.day==='string'&&['talk','check'].includes(p.kind)))return reply(422,'社群数据格式有误。');
        }
      }catch{return reply(400,community?'社群数据格式有误。':'文字编码须为 UTF-8。')}
    } else if(!body||+size<256)return reply(400,'视频不完整。');
    const onlyIf=revision==='new'?{etagDoesNotMatch:'*'}:{etagMatches:revision.slice(1,-1)};
    const result=await env.BUCKET.put(key,body,{httpMetadata:{contentType:notes?textType:mime},onlyIf});
}

function transport(){
function fileError(status,slot){
 const media=slot!=='notes';
 let reason={
  401:'请登录后再试。',403:'写入受限，请从本站打开。',409:media?'视频已在其他页面更新，请重新读取后再决定是否替换。':'其他页面已更新，请核对新版后再保存。',
  413:media?'视频不能超过 80 MB。':'文字容量已满，请精简内容后再保存。',
  428:'缺少版本号，请重新读取后重试。',503:'私人存储暂时不可用，请稍后重试。'
 }[status];
 return Object.assign(Error(reason||'保存失败，请检查网络或文件格式后再试。'),{status});
}
async function getText(k){
 if(offline){
  const raw=localStorage.getItem('rgai-'+k);
  return {text:raw??'',etag:raw===null?'new':'local:'+raw};
 }
 const res=await fetch(fileUrl(k,'notes'),{cache:'no-store'});
 if(res.status===404)return {text:'',etag:'new'};
 if(!res.ok)throw fileError(res.status,'notes');
 const etag=res.headers.get('ETag');
 if(!etag||!res.headers.get('Content-Type')?.startsWith('text/plain'))throw Error('读取失败，请刷新重试。');
 return {text:await res.text(),etag};
}
async function save(k,s,body,priorRevision){
 if(offline){
  if(s==='notes'){
   const raw=localStorage.getItem('rgai-'+k);
   if((raw===null?'new':'local:'+raw)!==priorRevision)throw fileError(409,s);
   localStorage.setItem('rgai-'+k,body);return 'local:'+body;
  }
  const ref=URL.createObjectURL(body);
  if(memory[k+s])URL.revokeObjectURL(memory[k+s]);
  memory[k+s]=ref;return ref;
 }
 if(!priorRevision)throw fileError(428,s);
 const headers={'X-RGAI-Edit':'1','Content-Type':s==='notes'?'text/plain; charset=utf-8':body.type,'X-Draft-Revision':priorRevision};
 const res=await fetch(fileUrl(k,s),{method:'PUT',headers,body});
 if(res.status!==204)throw fileError(res.status,s);
 const etag=res.headers.get('ETag');
 if(!etag)throw Error('未收到新版本号，请重新读取确认。');
 return etag;
}
window.getClubText=getText;
window.saveClubText=(k,text,revision)=>save(k,'notes',text,revision);
}

function communitySave(){
 async function save(session,change,done){
   if(session!==current||session.busy||!session.data)return;
   const updated=JSON.parse(JSON.stringify(session.data));
   change(updated);
   session.busy=true;lock(true);notice.textContent='正在保存…';
   const job=Promise.resolve().then(()=>window.saveClubText(session.key,JSON.stringify(updated),session.etag));
   pending.set(session.key,job);
   try{
     session.etag=await job;
     session.data=updated;
     if(done)done();
     if(current===session){notice.textContent='';retry.hidden=true;render(session)}
   }catch(e){
     const detail=e.status?e.message:'未能保存，请检查网络后再试。';
     if(current===session){
       error(detail);
       retry.hidden=![409,428].includes(e.status);
       retry.textContent='保留草稿，重新读取';
     }else session.draft.error=detail;
   }finally{
     if(pending.get(session.key)===job)pending.delete(session.key);
     session.busy=false;
     if(current===session)lock(false);
   }
 }
 function postKeys(posts){
   // Assign a stable key to old records without ids in one pass, oldest first.
   const keys=new Array(posts.length),groups=new Map();
   for(let i=posts.length-1;i>=0;i--){
     const p=posts[i];
     if(p.id){keys[i]='id:'+p.id;continue}
     const key=JSON.stringify([p.kind,p.day,p.text]);
     const ordinal=groups.get(key)||0;
     groups.set(key,ordinal+1);keys[i]=key+'#'+ordinal;
   }
   return keys;
 }
}
function patchCommunity(html){
 let out=span(html,' async function save(session,change,done){',' function todayEntry(s)',code(communitySave));
 const r=(a,b)=>{out=sub(out,a,b)};
 r('const raw=await window.getClubText(key);','const {text:raw,etag}=await window.getClubText(key);');
 r('s.data=validate(raw);render(s);','s.etag=etag;s.data=validate(raw);if(!s.draft.comments)s.draft.comments=new Map();render(s);');
 r("notice.textContent=s.draft.error?'上次保存失败，请检查动态后重试。':'';","notice.textContent=s.draft.error||'';");
 r('[...s.data.posts,s.data.sample].forEach((post,i)=>{', 'const ids=postKeys(s.data.posts);\n   [...s.data.posts,s.data.sample].forEach((post,i)=>{');
 r("comment.hidden=true;box.rows=2;",`const cid=sample?'sample':ids[i];
     const replies=s.draft.comments;
     comment.hidden=!replies.has(cid);
     box.value=replies.get(cid)||'';
     box.oninput=()=>{if(box.value)replies.set(cid,box.value);else replies.delete(cid)};
     box.rows=2;`);
 r("reply.setAttribute('aria-expanded','false');tools.append(like,reply);","reply.setAttribute('aria-expanded',String(!comment.hidden));tools.append(like,reply);");
 r("()=>{comment.hidden=true;reply.setAttribute('aria-expanded','false')}","()=>{replies.delete(cid);box.value='';comment.hidden=true;reply.setAttribute('aria-expanded','false')}");
 r("save(s,data=>target(data).replies.push(text));","save(s,data=>target(data).replies.push(text),()=>replies.delete(cid));");
 r("if(post===today){delete s.draft.check;if(mode==='check')closeEditor()}","replies.delete(cid);if(post===today){delete s.draft.check;if(current===s&&mode==='check')closeEditor()}");
 r('data.posts.unshift({kind,text,day:date,liked:false,replies:[]});',"data.posts.unshift({id:crypto.randomUUID?.()||Date.now()+'-'+Math.random(),kind,text,day:date,liked:false,replies:[]});");
 r('()=>{delete s.draft[kind];closeEditor()}','()=>{delete s.draft[kind];if(current===s)closeEditor()}');
 return out;
}
function noteEditor(){
const drafts={},pendingNotes=new Map(),pendingClips=new Map(),disposers=new Set();
const saveNote=$('#saveNote'),cancelNote=$('#cancelNote');
const conflicts=document.createElement('div');
conflicts.hidden=true;conflicts.className='note-conflict';writing.prepend(conflicts);
function readMode(){
 writing.hidden=true;noteView.hidden=false;edit.hidden=false;conflicts.hidden=true;
}
function setText(k,snapshot){
 cache[k]=snapshot;
 if(k===assetKey)noteView.textContent=snapshot.text||explain[k];
}
function noteBusy(isBusy){
 body.readOnly=isBusy;
 saveNote.disabled=cancelNote.disabled=isBusy;
 writing.setAttribute('aria-busy',String(isBusy));
}
function reviewDraft(k){
 const draft=drafts[k],latest=cache[k];
 const conflict=!!draft&&draft.base!==latest.etag;
 conflicts.hidden=!conflict;conflicts.replaceChildren();
 saveNote.disabled=conflict;
 if(!conflict)return;
 const intro=node('strong','手记已有更新，下方编辑区仍是你的草稿。');
 const theirs=node('pre',latest.text||'（最新内容为空）');
 const merge=node('button','我已核对，在新版本上继续编辑');
 merge.type='button';merge.className='textlink';merge.id='rebaseNote';
 merge.onclick=()=>{
   if(!confirm('确认已核对最新内容？再次保存时将用编辑框里的文字更新手记。'))return;
   drafts[k]={text:body.value,base:latest.etag};
   conflicts.hidden=true;saveNote.disabled=false;body.focus();msg.textContent='请检查合并内容后再保存。';
 };
 conflicts.append(intro,node('p','最新版本'),theirs,merge);
 msg.textContent='请先比对上面的最新内容，合并后再保存。取消可放弃草稿。';
}
edit.onclick=()=>{
 const k=assetKey;
 if(!cache[k]||pendingNotes.has(k))return;
 body.value=drafts[k]?.text??cache[k].text;
 writing.hidden=false;noteView.hidden=true;edit.hidden=true;msg.textContent='';
 noteBusy(false);reviewDraft(k);body.focus();
};
body.oninput=()=>{
 const k=assetKey;
 drafts[k]={text:body.value,base:drafts[k]?.base??cache[k].etag};
};
cancelNote.onclick=()=>{
 if(pendingNotes.has(assetKey))return;
 delete drafts[assetKey];msg.textContent='';readMode();
};
saveNote.onclick=async()=>{
 const key=assetKey,id=revision;
 if(!cache[key]||pendingNotes.has(key)||saveNote.disabled)return;
 const draft=drafts[key]={text:body.value,base:drafts[key]?.base??cache[key].etag};
 if(draft.base!==cache[key].etag){reviewDraft(key);return}
 const text=draft.text.trim();
 noteBusy(true);msg.textContent='正在保存…';
 const job=save(key,'notes',text,draft.base);
 pendingNotes.set(key,job);
 try{
  const etag=await job;
  if(drafts[key]===draft)delete drafts[key];
  if(id===revision){
   setText(key,{text,etag});readMode();
   msg.textContent=offline?'已保存在本机。':'已保存到私人预览。';
  }
 }catch(e){
  if(id!==revision)return;
  msg.textContent=e.message;
  if(e.status===409){
   try{
    const remote=await getText(key);
    if(id===revision)setText(key,remote);
   }catch{if(id===revision)msg.textContent='手记已有更新，请先保留草稿并重新读取。'}
  }
 }finally{
  if(pendingNotes.get(key)===job)pendingNotes.delete(key);
  if(id===revision){noteBusy(false);if(!writing.hidden)reviewDraft(key)}
 }
};
async function readJournal(k,id){
 try{
  const pending=pendingNotes.get(k);
  if(pending)await pending.catch(()=>{});
  if(id!==revision)return;
  const snapshot=await getText(k);
  if(id!==revision)return;
  setText(k,snapshot);edit.disabled=false;
  if(drafts[k])msg.textContent=drafts[k].base!==snapshot.etag?'手记已更新，点“写手记”可比对草稿。':'有未保存的草稿，点“写手记”可继续。';
 }catch(e){
  if(id===revision)noteView.textContent=e.status?e.message:'无法读取文字，请刷新重试。';
 }
}
function clearPreviews(){for(const dispose of disposers)dispose();disposers.clear()}
}

function clipEditor(){
  const clipKey=k+'/'+slot;
  let stamp='',file=null,objectURL='',saving=false,timer=0,ready=false;
  const preview=node('video'),controls=node('div'),publish=node('button'),cancel=node('button','取消预览');
  controls.className='journal-proof';preview.controls=true;preview.playsInline=true;preview.preload='auto';
  preview.setAttribute('aria-label','本地视频预览');
  publish.type=cancel.type='button';publish.className='btn clip-save';cancel.className='textlink clip-cancel';
  controls.append(preview,publish,cancel);controls.hidden=true;
  pane.append(controls);status.setAttribute('role','status');
  const active=()=>revision===id&&pane.isConnected;
  function release(){
   clearTimeout(timer);file=null;ready=false;controls.hidden=true;publish.disabled=true;
   preview.onloadeddata=preview.onerror=null;preview.pause();
   if(objectURL){preview.removeAttribute('src');preview.load();URL.revokeObjectURL(objectURL);objectURL=''}
  }
  disposers.add(release);
  cancel.onclick=()=>{if(!saving){release();status.textContent='已取消预览。'}};
  async function inspect(){
   input.disabled=true;
   try{
    const pending=pendingClips.get(clipKey);
    if(pending)await pending.catch(()=>{});
    if(!active())return;
    if(offline){
     stamp=memory[k+slot]||'new';
     if(memory[k+slot])show();else missing();
    }else{
     const res=await fetch(url,{method:'HEAD',cache:'no-store'});
     if(!active())return;
     if(res.status===404){stamp='new';missing()}
     else if(res.ok&&res.headers.get('Content-Type')?.startsWith('video/')&&res.headers.get('ETag')){
      stamp=res.headers.get('ETag');show();
     }else throw Error();
    }
    input.disabled=false;
   }catch{if(active())status.textContent='读取视频失败，请重新进入手记。'}
  }
  inspect();
  input.onchange=()=>{
   const chosen=input.files[0];input.value='';
   if(!chosen||!active()||saving)return;
   release();
   const mime=chosen.type||({mp4:'video/mp4',webm:'video/webm',mov:'video/quicktime'})[chosen.name.split('.').pop().toLowerCase()];
   if(chosen.size>80*1024*1024||chosen.size<256||!['video/mp4','video/quicktime','video/webm'].includes(mime)){
     status.textContent='请选择完整的 MP4、MOV 或 WebM 视频，最大 80 MB。原视频未更改。';return;
   }
   file=chosen.type?chosen:chosen.slice(0,chosen.size,mime);
   video.pause();objectURL=URL.createObjectURL(file);
   const candidate=objectURL;
   controls.hidden=false;publish.disabled=true;
   publish.textContent=offline?'仅本次预览':stamp==='new'?'确认保存':'确认替换';
   status.textContent='请检查预览画面，确认后再保存。';
   const fail=()=>{
    if(candidate!==objectURL||saving)return;
    release();status.textContent='无法预览，请换一段能正常播放的视频。原视频未更改。';
   };
   timer=setTimeout(fail,25000);
   preview.onloadeddata=()=>{
    if(candidate!==objectURL||!active())return;
    if(!preview.videoWidth||!preview.videoHeight||!Number.isFinite(preview.duration)||preview.duration<=0){fail();return}
    clearTimeout(timer);ready=true;publish.disabled=false;
    status.textContent=offline?'仅供本次预览，刷新后恢复。':stamp==='new'?'请确认视频画面和声音。':'请核对预览，确认替换后原视频将被更新。';
   };
   preview.onerror=fail;preview.src=objectURL;
  };
  publish.onclick=async()=>{
   if(!active()||!file||!ready||!stamp||saving||preview.error)return;
   saving=true;input.disabled=cancel.disabled=publish.disabled=true;preview.pause();
   const job=save(k,slot,file,stamp);
   pendingClips.set(clipKey,job);
   status.textContent='正在保存，请保持页面打开。';
   try{
    const etag=await job;
    if(!active())return;
    stamp=etag;release();show();
    status.textContent=offline?'本次预览有效。':'已保存到私人预览。';
   }catch(e){
    if(!active())return;
    status.textContent=e.status?e.message:'保存失败，请检查网络再试。';
    if(e.status===409){
     stamp='';publish.disabled=true;
     pendingClips.delete(clipKey);
     await inspect();
     if(active()&&stamp){
      publish.textContent='确认替换新版';
      status.textContent='其他页面已更新。上方为最新视频，本地预览已保留。核对后再决定是否替换。';
     }
    }
   }finally{
    if(pendingClips.get(clipKey)===job)pendingClips.delete(clipKey);
    if(active()){
     saving=false;input.disabled=!stamp;cancel.disabled=false;publish.disabled=!file||!ready||!stamp;
    }
   }
  };
}

export function patchJournal(html){
 let out=patchCommunity(html);
 const r=(a,b)=>{out=sub(out,a,b)};
 r('cache={},memory={},revs={};','cache={},memory={};');
 out=span(out,'async function getText(k){','window.openSummary=',code(transport));
 out=span(out,'function readMode(){','function node(tag,text)',code(noteEditor));
 out=span(out,' getText(k).then(text=>',' for(const slot of', ' readJournal(k,id);\n');
 out=span(out,'  (async()=>{\n   try{\n    if(offline){if(memory[k+slot])show();else missing()}', '\n }\n}\nconst headerBrand=',code(clipEditor));
 r(" revision++;\n group=area===", " revision++;clearPreviews();\n group=area===");
 r("确认后将替换这款产品的原视频。","仅替换当前账号的预览视频，访客页面不变。");
 r("确认后保存到这款产品的介绍页。","仅保存到当前账号的预览，访客页面不变。");
 r(":'视频已保存。';",":'已保存到私人预览，访客页面不变。';");
 r('</head>',`<style>
 #writing .note-conflict{padding:14px;border:1px solid currentColor;border-radius:10px;margin-bottom:16px}
 #writing .note-conflict pre{white-space:pre-wrap;overflow-wrap:anywhere;font:inherit;max-height:28vh;overflow:auto}
 #clips .journal-proof[hidden],body:not(.editing) #clips .journal-proof{display:none!important}
 #clips .clip-save{margin-right:12px}#clips .clip-save:disabled{opacity:.55;cursor:default}
 </style></head>`);
 return out;
}

