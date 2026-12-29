/* Anonymous members receive a server-signed, origin-only session on their first page view. */
import {createHmac,randomBytes,timingSafeEqual} from 'node:crypto';
const days=30*86400;
const name='__Host-miaowu';
function key(env){
 if(!/^[\da-f]{64}$/.test(env.VISITOR_KEY||''))throw Error('Missing visitor key');
 return Buffer.from(env.VISITOR_KEY,'hex');
}
const mac=(value,env)=>createHmac('sha256',key(env)).update('visitor-cookie-v1\n'+value).digest('hex');
function identity(raw,env){
 if(!/^[a-f0-9]{48}\.\d{10}\.[a-f0-9]{64}$/.test(raw))return '';
 const [id,until,signature]=raw.split('.');
 if(Number(until)<Date.now()/1000||!timingSafeEqual(Buffer.from(mac(id+'.'+until,env)),Buffer.from(signature)))return '';
 return id;
}
const readCookie=headers=>String(headers.get('cookie')||'').split(/;\s*/).find(v=>v.startsWith(name+'='))?.slice(name.length+1)||'';
export default {
 public:true,identity,
 async fetch(request,env){
  const url=new URL(request.url);
  const id=identity(readCookie(request.headers),env);
  if(url.pathname==='/session-check')return new Response(null,{status:id?204:401});
  if(request.method!=='GET'&&request.method!=='HEAD')return new Response('找不到此页面。',{status:404});
  const headers=new Headers();
  if(request.method==='GET'&&['/','/index.html','/full','/full/','/install','/install/'].includes(url.pathname)){
   const stamp=(id||randomBytes(24).toString('hex'))+'.'+String(Math.floor(Date.now()/1000)+days);
   headers.set('Set-Cookie',name+'='+stamp+'.'+mac(stamp,env)+'; Secure; HttpOnly; SameSite=Lax; Path=/; Max-Age='+days);
  }
  return new Response(null,{status:204,headers})
 }
};
