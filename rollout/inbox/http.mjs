import {readFileSync} from 'node:fs';
import {deny,minute,openDesk} from './store.mjs';
import {staffAccounts} from './accounts.mjs';
import {policyName} from './intake.mjs';
import {maxRequest,parseUpload} from '../files/attachments.mjs';
import {conversations} from './threads.mjs';
import {createAdvisor} from './advisor.mjs';
import {createAssist} from './assist.mjs';
import {callbackPath,readCallback} from '../mail/brevo-inbound.mjs';
import {testInbox,stopInbox} from '../mail/brevo-setup.mjs';
import {mailAudit,mailHistory,suspendMail,mailHoldForDesk} from './mail-audit.mjs';
const deskCookie='__Host-gg-inbox';
const contentPolicy="default-src 'none'; style-src 'self'; script-src 'self'; connect-src 'self'; img-src 'self' blob:; form-action 'self'; frame-ancestors 'none'; base-uri 'none'";
const cookie=(req,key)=>String(req.headers.cookie||'').split(/;\s*/).find(v=>v.startsWith(key+'='))?.slice(key.length+1)||'';
const answer=(res,code,obj)=>{res.statusCode=code;res.setHeader('Content-Type','application/json; charset=utf-8');res.end(JSON.stringify(obj))};
let activeUploads=0;
function originCheck(req,origin){
 if(req.headers.origin!==origin||!['same-origin','none',undefined].includes(req.headers['sec-fetch-site']))deny(403,'请从本站操作。');
 }
async function input(req,origin,limit=1024){
 originCheck(req,origin);
 if(!/^application\/json(?:;|$)/i.test(req.headers['content-type']||''))deny(415,'不支持的请求格式。');
 if(Number(req.headers['content-length'])>limit)deny(413,'内容过长，请分开发送。');
 let size=0,bytes=[];
 for await(const part of req){size+=part.length;if(size>limit)deny(413,'请缩短内容。');bytes.push(part)}
 let body;
 try{body=JSON.parse(Buffer.concat(bytes).toString('utf8'))}catch{deny(400,'请检查提交内容。')}
 if(!body||Array.isArray(body)||typeof body!=='object')deny(400,'请检查提交内容。');
 return body;
}
async function messageInput(req,origin,canUpload,throttle,ip){
 const type=req.headers['content-type']||'';
 if(!/^multipart\/form-data;/i.test(type))return {entry:await input(req,origin,8192),uploads:[]};
 originCheck(req,origin);
 if(!canUpload)deny(415,'该操作不支持附件。');
 if(!Number.isSafeInteger(Number(req.headers['content-length']))||Number(req.headers['content-length'])>maxRequest)deny(413,'单条消息附件合计不能超过 10 MB。');
 throttle('uploads/'+ip,15,minute);
 if(activeUploads>=3)deny(429,'同时上传人数较多，稍后再试。');
 activeUploads++;
 try{
  let size=0;const chunks=[];
  for await(const part of req){size+=part.length;if(size>maxRequest)deny(413,'上传内容过大。');chunks.push(part)}
  return await parseUpload(Buffer.concat(chunks),type)
 }finally{activeUploads--}
}
function download(res,files,id,owner,url){
 const file=files.fetch(id,owner,url.searchParams.get('view')==='thumb');
 const disposition=file.mime.startsWith('image/')&&url.searchParams.get('download')!=='1'?'inline':'attachment';
 res.setHeader('Content-Security-Policy',"default-src 'none'; sandbox; frame-ancestors 'none'; base-uri 'none'");
 res.setHeader('Cache-Control','private, no-store, max-age=0');
 res.setHeader('Content-Type',file.mime);
 res.setHeader('Content-Length',file.body.length);
 res.setHeader('Content-Disposition',disposition+"; filename=\"attachment\"; filename*=UTF-8''"+encodeURIComponent(file.name).replace(/['()*]/g,c=>'%'+c.charCodeAt(0).toString(16)));
 res.end(file.body);
}
function image(res,file){
 res.setHeader('Content-Security-Policy',"default-src 'none'; sandbox");
 res.setHeader('Cache-Control','private, no-store, max-age=0');
 res.setHeader('Content-Type',file.mime);
 res.setHeader('Content-Length',file.body.length);
 res.setHeader('Content-Disposition','inline');
 res.end(file.body)
}
const deskFiles=new Map([['/desk/calendar.css','calendar.css'],['/desk/calendar.js','calendar.js'],['/desk/workbench.css','workbench.css'],['/desk/workbench.js','workbench.js'],['/desk/','desk.html'],['/desk/app.js','desk.js'],['/desk/style.css','desk.css'],['/desk/attachments.js','parts.js'],['/desk/attachments.css','parts.css']]);
deskFiles.set('/desk/mail-admin.css','mail-admin.css');
deskFiles.set('/desk/mail-admin.js','mail-admin.js');
export function makeInbox({origin,gate,socket,env=process.env}){
 if(!env.INBOX_KEY)return null;
 const store=openDesk(env),threads=conversations(store),advisor=createAdvisor(store,{env});
 const {get,sign,tx,throttle}=store;
 const assistant=createAssist(store,threads,{env});
 const staff=staffAccounts(store,{origin,socket,env});
 const docs=new Map([...deskFiles].map(([route,name])=>[route,readFileSync(new URL('./'+name,import.meta.url))]));
 if(staff.local)docs.set('/desk/',Buffer.from(docs.get('/desk/').toString().replace('id="username"','id="username" value="local"')));
 return async function handle(req,res,url){
  const path=url.pathname,method=req.method,write=method==='POST';
  if(!path.startsWith('/support/api/')&&!path.startsWith('/desk/')&&path!=='/desk')return false;
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('Content-Security-Policy',contentPolicy);
  try{
   if(path===callbackPath){
    if(!write||url.search)deny(404,'操作不存在。');
    await readCallback(store,req,origin);answer(res,200,{ok:true});return true
   }
   if(!write&&path==='/desk'){res.writeHead(302,{Location:'/desk/'});res.end();return true}
   if(!write&&docs.has(path)){
    const ext=path.split('.').at(-1);
    res.setHeader('Content-Type',(ext==='js'?'text/javascript':ext==='css'?'text/css':'text/html')+'; charset=utf-8');
    res.end(method==='HEAD'?undefined:docs.get(path));return true;
   }
   if(!['GET','POST'].includes(method))deny(405,'请刷新页面。');
   const api=method+' '+path;
   const ip=sign('rate',socket?(req.headers['x-real-ip']||'proxy'):(req.socket.remoteAddress||'local'));
   let reply;
   if(path.startsWith('/support/api/')){
    const auth=await gate.fetch(new Request(new URL('/session-check',origin),{headers:{Cookie:req.headers.cookie||''}}),env);
    const raw=cookie(req,'__Host-miaowu');
    if(!raw||auth.status!==204)deny(401,'当前浏览器的会话已过期，请刷新页面。');
    const owner=sign('visitor',gate.identity?gate.identity(raw,env):raw);
    if(api==='GET /support/api/card'){image(res,threads.work.picture(Number(url.searchParams.get('seq')),owner));return true}
    if(method==='GET'&&path.startsWith('/support/api/files/')){
     download(res,threads.files,path.slice('/support/api/files/'.length),owner,url);return true
    }
    if(api==='POST /support/api/consult'){
     const data=await input(req,origin,8192),controller=new AbortController();
     res.once('close',()=>controller.abort());
     reply=await advisor.ask(owner,ip,data,controller.signal);
     if(res.destroyed)return true;
    }
    else if(api==='GET /support/api/consult')reply={enabled:advisor.enabled};
    else if(api==='POST /support/api/delivery'){
     res.setHeader('Cache-Control','private, no-store');
     reply=threads.revealDelivery(owner,await input(req,origin))
    }
    else if(api==='GET /support/api/current')reply={thread:threads.current(owner,url.searchParams.get('id')||'')};
    else if(api==='GET /support/api/list'){
     const before=Number(url.searchParams.get('before')||0);
     if(!Number.isSafeInteger(before)||before<0)deny(400,'分页编号无效。');
     const items=threads.listing(owner,null,null,before);
     reply={items,next:items.length===100?Number(items.at(-1).code.slice(3)):0}
    }else if(api==='POST /support/api/history'){
     const inputData=await input(req,origin);
     if(inputData.action==='restore')reply=threads.restore(owner,ip,inputData);
     else if(inputData.action==='backup')reply=threads.backup(owner,inputData);
     else deny(400,'操作无效。')
    }
    else if(api==='POST /support/api/seen'){
     const data=await input(req,origin);threads.acknowledge(owner,data.id,data.seq);reply={ok:true}
    }
    else if(api==='POST /support/api/update'){
     const data=await input(req,origin);reply=data.action==='receipt'?threads.receipt(data,null,owner):{thread:threads.transition(owner,data)}
    }
    else if(api==='POST /support/api/send'){
     throttle('ip/'+ip,45,minute);
     const {entry:data,uploads}=await messageInput(req,origin,true,throttle,ip);
     if(gate.public&&!data.id&&data.disclosure!==policyName)deny(422,'工单说明已更新，请刷新后核对。');
     if(!data.id&&!get('SELECT 1 FROM requests WHERE scope=? AND req=?',owner,typeof data.request==='string'?data.request:''))throttle('first/'+ip,15,minute*30);
     reply={thread:threads.guest(owner,data,Date.now(),uploads)}
    }else deny(404,'找不到此操作。');
   }else{
    const sid=cookie(req,deskCookie);
    const named=sign('staff',sid);
    const actor=/^[a-f0-9]{72}$/.test(sid)?staff.resolve(named):null;
    const setSession=(val,seconds)=>res.setHeader('Set-Cookie',deskCookie+'='+val+'; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age='+seconds);
    const signed=value=>{setSession(value.raw,value.seconds);return value.body};
    if(api==='POST /desk/api/login'){
     reply=signed(await staff.login(await input(req,origin),ip,named))
    }else if(api==='GET /desk/api/session')reply=staff.reply(actor);
    else if(api==='POST /desk/api/logout'){
     await input(req,origin);staff.logout(named);setSession('',0);reply={authenticated:false}
    }else{
     if(!actor)deny(401,'请先登录管理面板。');
     if(req.headers['x-desk-actor']&&req.headers['x-desk-actor']!==actor.name)deny(401,'账号已切换，请重新登录。');
     if(actor.must_change&&api!=='POST /desk/api/password')deny(403,'请先设置新密码。');
     if(['/desk/api/mail','/desk/api/accounts'].includes(path)&&actor.role!=='super')deny(403,'仅超级管理员可操作。');
     if(method==='GET'&&path.startsWith('/desk/api/files/')){
      download(res,threads.files,path.slice('/desk/api/files/'.length),null,url);return true
     }
     if(api==='GET /desk/api/card'){image(res,threads.work.picture(Number(url.searchParams.get('seq')),null));return true}
     if(api==='GET /desk/api/channel'){
      if(actor.role!=='super')deny(403,'仅超级管理员能维护收款码。');
      image(res,threads.work.codeImage(url.searchParams.get('channel'),url.searchParams.get('v')));return true
     }
     if(write)throttle('staff-requests/'+named,160,minute);
     // Only bulk stock imports may use a larger JSON body on the existing upload route.
     const importing=api==='POST /desk/api/act'&&url.searchParams.get('pool')==='import';
     if(importing&&actor.role!=='super')deny(403,'仅超级管理员能维护卡池。');
     const {entry:data,uploads}=importing?{entry:await input(req,origin,256*1024),uploads:[]}:
      api==='POST /desk/api/act'?await messageInput(req,origin,true,throttle,ip):{entry:write?await input(req,origin):null,uploads:[]};
     if(write){
      staff.live(named,actor);
      if(api==='POST /desk/api/act'&&data.action==='draft')throttle('staff-draft/'+named,85,minute);
      else if(api!=='POST /desk/api/read')throttle('staff-write/'+named,50,minute)
     }
     if(api==='POST /desk/api/password')reply=signed(await staff.change(actor,named,data,ip));
     else if(api==='GET /desk/api/accounts')reply=staff.members();
     else if(api==='POST /desk/api/accounts')reply=await staff.toggle(actor,named,data,ip);
     else if(api==='GET /desk/api/list')reply=url.searchParams.has('since')?
      {...threads.deskList(actor,url.searchParams),outlookHoldUntil:mailHoldForDesk(get)}:{items:threads.list(actor)};
     else if(api==='GET /desk/api/outlook-audit'){
      res.setHeader('Cache-Control','private, no-store');
      reply=mailAudit(store,actor)
     }else if(api==='GET /desk/api/outlook-history'){
      res.setHeader('Cache-Control','private, no-store');
      reply=mailHistory(store,actor,url.searchParams)
     }else if(api==='POST /desk/api/outlook-hold'){
      res.setHeader('Cache-Control','private, no-store');
      reply=suspendMail(store,actor,data)
     }
     else if(api==='GET /desk/api/channels')reply={channels:threads.work.channelList()};
     else if(api==='GET /desk/api/card-pool')reply=threads.pool.stats(actor,url.searchParams.get('product')||'codex-otp');
     else if(importing){
      if(data.action!=='importCards')deny(400,'请使用卡池导入。');
      reply=threads.pool.importLinks(actor,data)
     }
     else if(api==='GET /desk/api/alerts')reply={items:threads.alerts(actor)};
     else if(api==='POST /desk/api/read')reply=data.action==='receipt'?threads.receipt(data,actor):{thread:threads.staffRead(data.code?threads.byCode(data.code):data.id,actor,data.mark!==false)};
     else if(api==='POST /desk/api/assist'){
      const controller=new AbortController();res.once('close',()=>controller.abort());
      reply=await assistant(actor,data,controller.signal,()=>staff.live(named,actor));
      if(res.destroyed)return true
     }
     else if(api==='POST /desk/api/act'){
      if(data.action==='viewUU'||data.action==='viewContact'){
       if(uploads.length)deny(400,'不接受附件。');
       staff.live(named,actor);
       res.setHeader('Cache-Control','private, no-store');
       reply=data.action==='viewUU'?threads.revealUU(data,actor):threads.revealContact(data,actor)
      }else if(data.action==='configureCode'){
       if(actor.role!=='super')deny(403,'仅超级管理员能设置收款码。');
       if(!staff.local)await staff.check(actor,data.current,ip);
       staff.live(named,actor);
       reply=threads.work.configure(actor,data,uploads)
      }else if(data.action==='draft'){
       if(uploads.length)deny(400,'附件需要在发送时选择。');
       reply=threads.saveDraft(data,actor)
      }else reply={thread:threads.admin(data,Date.now(),uploads,actor)}
     }
     else if(api==='GET /desk/api/mail')reply=store.redactedSettings();
     else if(api==='POST /desk/api/mail'){
      const operation=data.action;
      if(operation==='save'){
       throttle('settings/'+ip,18,60*minute);
       tx(()=>store.config(data));
      }else if(operation==='senderTest'&&data.confirmed===true){
       throttle('settings/'+ip,18,60*minute);
       tx(()=>store.trialSender(data,staff.reply(actor).user.email));
      }else if(operation==='inboxProbe'&&data.confirmed===true){
       if(!socket||origin!=='https://rgai.waaogg.cn')deny(403,'仅正式站可发出收信测试。');
       await testInbox(store,'forward');
      }else if(operation==='inboxStop'&&data.confirmed===true){
       tx(()=>stopInbox(store));
      }else if(operation==='restoreSender'&&data.confirmed===true){
       tx(()=>store.restoreSender());
      }else if(operation==='retryAuth'&&data.confirmed===true){
       tx(()=>store.retryAuth(data.id));
      }else if(operation==='test'&&data.confirmed===true){
       tx(()=>store.challenge());
      }else if(operation==='verify'){
       const settings=store.redactedSettings();
       if(!settings.trial&&!settings.pendingTo&&settings.to.includes(',')&&data.both!==true)deny(400,'请先确认所有收件邮箱都已收到验证邮件。');
       const ok=tx(()=>store.verify(data.code,Date.now(),data.sender===true));if(!ok)deny(400,'验证码无效或已过期。请核对邮件中的六位数字。');
      }else if(['enable','pause','clear'].includes(operation)&&data.confirmed===true){
       tx(()=>store.changeState(operation));
      }else deny(400,'需要单独确认操作。');
      reply=store.redactedSettings();
     }else deny(404,'操作不存在。');
    }
   }
   answer(res,200,reply);
  }catch(e){
   if(!e.publicStatus)console.error('inbox request failed',e.code||'internal');
   if(!res.headersSent)answer(res,e.publicStatus||503,{error:e.publicStatus?e.message:'暂时没有拿到回执，请刷新核实后再试。'});
  }
  return true;
 }
}
