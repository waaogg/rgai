import {createServer} from 'node:http';
import {createReadStream, statSync, readdirSync} from 'node:fs';
import {Readable} from 'node:stream';
import {dirname,join,relative,extname,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import gate from './gate.mjs';
import {makeInbox} from './inbox/http.mjs';
const root=dirname(fileURLToPath(import.meta.url)),staticRoot=join(root,'static');
const port=Number(process.env.TEST_PORT||3791),socket=process.env.LISTEN_FDS==='1';
const origin=process.env.APP_ORIGIN||'http://127.0.0.1:'+port;
if(new URL(origin).origin!==origin||socket&&!origin.startsWith('https://'))throw Error('invalid origin');
const inbox=makeInbox({origin,gate,socket});
if(gate.public&&(!inbox||!/^[\da-f]{64}$/.test(process.env.VISITOR_KEY||'')))throw Error('Production backend missing');
const files=new Map();
for(const e of readdirSync(staticRoot,{recursive:true,withFileTypes:true})){
 if(!e.isFile())continue;
 const f=join(e.parentPath,e.name);
 files.set('/'+relative(staticRoot,f).split(sep).join('/'),f);
}
const gatePublic=new Set(['/entry/mark.webp','/entry/wide.webp','/entry/tall.webp']);
const types={'.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.html':'text/html; charset=utf-8','.webp':'image/webp','.jpg':'image/jpeg','.woff2':'font/woff2','.mp4':'video/mp4','.txt':'text/plain; charset=utf-8','.gz':'application/octet-stream'};
const policy="default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; worker-src 'self'; connect-src 'self'; img-src 'self' data: blob:; media-src 'self' data: blob:; font-src 'self' data:; frame-ancestors 'none'; object-src 'none'; form-action 'self'; base-uri 'none'";
const server=createServer(async(req,res)=>{
 try{
  res.setHeader('Cache-Control','private, no-store');
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('X-Frame-Options','DENY');
  if(!gate.public||req.url.startsWith('/desk')||req.url.startsWith('/support/'))res.setHeader('X-Robots-Tag','noindex, nofollow, noarchive');
  res.setHeader('Referrer-Policy','same-origin');
  res.setHeader('Cross-Origin-Resource-Policy','same-origin');
  const {method}=req;
  if(!['GET','HEAD','POST'].includes(method))return res.writeHead(405,{Allow:'GET, HEAD, POST'}).end();
  const url=new URL(req.url,origin),path=url.pathname;
  if(url.origin!==origin||url.username||url.password)return res.writeHead(400).end();
  if(inbox&&await inbox(req,res,url))return;
  if(!gatePublic.has(path)||method==='POST'){
   const headers=new Headers();
   for(const name of ['cookie','origin','sec-fetch-site','content-type','content-length'])if(req.headers[name])headers.set(name,req.headers[name]);
   headers.set('cf-connecting-ip',socket?(req.headers['x-real-ip']||'local'):(req.socket.remoteAddress||'local'));
   const opts={method,headers};
   if(method==='POST'){opts.body=Readable.toWeb(req);opts.duplex='half'}
   const out=await gate.fetch(new Request(url,opts),process.env);
   if(out.headers.get('Set-Cookie'))res.setHeader('Set-Cookie',out.headers.get('Set-Cookie'));
   if(out.status!==204){
    res.writeHead(out.status,Object.fromEntries(out.headers));
    return res.end(Buffer.from(await out.arrayBuffer()));
   }
  }
  let file=files.get(path);
  if(gate.public&&['/','/index.html','/full','/full/'].includes(path))file=join(root,'full.html');
  else if(['/','/index.html','/install','/install/'].includes(path))file=join(root,'friend.html');
  else if(!gate.public&&['/full/','/full'].includes(path))file=join(root,url.searchParams.get('edit')==='1'?'edit.html':'full.html');
  if(!file)return res.writeHead(404).end();
  const ext=extname(file);
  if(ext==='.html')res.setHeader('Content-Security-Policy',policy);
  else if(path.startsWith('/device-ocr/')||gatePublic.has(path))res.setHeader('Cache-Control','private, max-age=86400');
  const size=statSync(file).size;
  let start=0,end=size-1,code=200;
  res.setHeader('Content-Type',types[ext]||'application/octet-stream');
  res.setHeader('Accept-Ranges','bytes');
  const range=method==='GET'&&req.headers.range;
  if(range){
   const m=/^bytes=(\d*)-(\d*)$/i.exec(range);
   start=m?.[1]?Number(m[1]):Math.max(0,size-Number(m?.[2]||0));
   if(m?.[1]&&m[2])end=Math.min(end,Number(m[2]));
   if(!m||start>end)return res.writeHead(416,{'Content-Range':'bytes */'+size}).end();
   code=206;res.setHeader('Content-Range','bytes '+start+'-'+end+'/'+size);
  }
  res.writeHead(code,{'Content-Length':end-start+1});
  if(method==='HEAD')return res.end();
  const stream=createReadStream(file,{start,end});
  res.once('close',()=>stream.destroy());stream.on('error',()=>res.destroy()).pipe(res);
 }catch(e){
  console.error('web error',e.name,e.code||'');
  if(!res.headersSent)res.writeHead(500);
  res.end();
 }
});
// Keep accepted requests alive while systemd queues new connections on its socket.
function drain(){
 const limit=setTimeout(()=>server.closeAllConnections(),27000);
 limit.unref();server.close(()=>{clearTimeout(limit);process.exit(0)});
}
process.once('SIGTERM',drain);process.once('SIGINT',drain);
server.headersTimeout=12000;
server.requestTimeout=90000;
server.listen(socket?{fd:3}:{host:'127.0.0.1',port},()=>console.log(gate.public?'website ready':'preview ready',origin));

