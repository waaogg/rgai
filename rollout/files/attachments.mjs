// Store only after the user submits a message. There is no public static file route.
import sharp from 'sharp';
import yauzl from 'yauzl';
import {visibleCase} from '../inbox/contacts.mjs';
import {deny,hash,token} from '../inbox/store.mjs';
import {extname} from 'node:path';
sharp.cache(false);
sharp.concurrency(1);
export function ocrImage(data){
 return sharp(data,{limitInputPixels:32_000_000}).resize({width:1520,height:1520,fit:'inside',withoutEnlargement:true}).greyscale().png().toBuffer()
}
const MB=1024*1024;
export const maxFiles=3,maxCombined=10*MB, maxRequest=maxCombined+32*1024;
const images={'.png':'png','.jpeg':'jpeg','.jpg':'jpeg','.webp':'webp'};
const texts=new Set(['.txt','.log','.csv','.md','.json']);
const office={'.docx':'word/document.xml','.xlsx':'xl/workbook.xml','.pptx':'ppt/presentation.xml'};
const invalid=()=>deny(422,'文件格式不符或文件已损坏，请核对后重试。');
function cleanName(name){
 const file=String(name).normalize('NFC').replace(/[\x00-\x1f\x7f\u200b-\u200f\u202a-\u202e\u2066-\u2069\\/:"*?<>|]/g,'_').trim();
 if(!file||file.startsWith('.')||file.length>120||Buffer.byteLength(file)>300)deny(422,'请缩短文件名后上传。');
 if(/\.(?:exe|bat|js|msi|sh|hta|cmd|ps1|vbs|scr|svg|lnk|com|jar|html?)(?:\.|$)/i.test(file))deny(422,'暂不接收程序、脚本或网页。');
 return file;
}
async function inspectOffice(buf,required){
 // Inspect only directory metadata, never unzip or execute the document.
 return new Promise((resolve,reject)=>{
  yauzl.fromBuffer(buf,{lazyEntries:true,validateEntrySizes:true,strictFileNames:true},(err,zip)=>{
   if(err||!zip)return reject(Error('bad archive'));
   let done=false,parts=0,total=0,types=false,found=false;
   const stop=ok=>{if(done)return;done=true;zip.close();if(ok)resolve();else reject(Error('bad document'))};
   zip.on('error',()=>stop(false));
   zip.on('entry',item=>{
    const name=item.fileName;total+=item.uncompressedSize;
    if(++parts>2500||total>100*MB||item.isEncrypted()||/vbaProject|activeX|(^|\/)embeddings\/|\.(exe|scr|bat|js|vbs|ps1)$/i.test(name))return stop(false);
    if(name==='[Content_Types].xml')types=true;
    if(name===required)found=true;
    zip.readEntry();
   });
   zip.on('end',()=>stop(types&&found));
   zip.readEntry();
  });
 });
}
async function normalizeImage(data,ext){
 try{
  const p=sharp(data,{failOn:'error',limitInputPixels:32_000_000,sequentialRead:true});
  const meta=await p.metadata();
  if(meta.format!==images[ext]||!meta.width||!meta.height||(meta.pages||1)>1)invalid();
  // Re-encode to remove location and other original EXIF metadata.
  const pixels=p.rotate().resize({width:3600,height:3600,fit:'inside',withoutEnlargement:true});
  let body;
  if(meta.format==='png')body=await pixels.png({compressionLevel:5}).toBuffer();
  else if(meta.format==='jpeg')body=await pixels.jpeg({quality:93,mozjpeg:false}).toBuffer();
  else body=await pixels.webp({quality:93}).toBuffer();
  if(body.length>maxCombined)deny(413,'处理后的图片超过 10 MB，请缩小图片后重试。');
  const thumb=await sharp(body).resize({width:440,height:360,fit:'inside',withoutEnlargement:true}).webp({quality:82}).toBuffer();
  return {body,thumb,mime:'image/'+meta.format};
 }catch(e){if(e.publicStatus)throw e;deny(422,'图片无法读取，请改用清晰的 JPG、PNG 或 WebP 静态图，最多 3200 万像素。')}
}
async function validate(file){
 const name=cleanName(file.name),ext=extname(name).toLowerCase();
 const data=Buffer.from(await file.arrayBuffer());
 const desc={name,signature:hash(data)};
 if(Object.hasOwn(images,ext))return {...desc,...await normalizeImage(data,ext)};
 if(ext==='.pdf'){
  if(!data.subarray(0,8).toString('ascii').startsWith('%PDF-')||!data.subarray(-2048).includes('%%EOF'))invalid();
 }else if(texts.has(ext)){
  if(data.includes(0)||data.subarray(0,2).toString()==='MZ'||data.subarray(0,2).toString()==='PK')invalid();
  if(ext==='.json'){try{JSON.parse(data.toString('utf8').replace(/^\uFEFF/,''))}catch{invalid()}}
 }else if(Object.hasOwn(office,ext)){
  try{await inspectOffice(data,office[ext])}catch{deny(422,'请发送未加密且不含宏或嵌入程序的 Office 文档。')}
 }else deny(415,'可发送 JPG、PNG、WebP、PDF、常见文档和文本日志。暂不支持此类型。');
 return {...desc,body:data,mime:'application/octet-stream',thumb:null};
}
export async function parseUpload(body,type){
 let form,entry;
 try{
  form=await new Response(body,{headers:{'content-type':type}}).formData();
  const meta=form.get('entry');
  if(typeof meta!=='string'||Buffer.byteLength(meta)>8192||form.getAll('entry').length!==1)throw Error();
  entry=JSON.parse(meta);
  if(!entry||Array.isArray(entry)||typeof entry!=='object'||[...form.keys()].some(k=>!['entry','uploads'].includes(k)))throw Error();
 }catch{deny(400,'附件表单不完整，请重新选择文件。')}
 const selected=form.getAll('uploads');
 if(!selected.length||selected.length>maxFiles||selected.some(f=>!(f instanceof File)||!f.size))deny(400,'每次可发 1 至 3 个非空附件。');
 if(selected.reduce((n,f)=>n+f.size,0)>maxCombined)deny(413,'附件合计不能超过 10 MB。');
 return {entry,uploads:await validateFiles(selected)}
}
export async function validateFiles(selected){
 if(!Array.isArray(selected)||selected.length>maxFiles||selected.some(f=>!(f instanceof File)||!f.size)||selected.reduce((n,f)=>n+f.size,0)>maxCombined)deny(413,'单条消息最多 3 个附件，合计 10 MB。');
 const uploads=[];
 for(const f of selected)uploads.push(await validate(f));
 if(uploads.reduce((n,f)=>n+f.body.length,0)>maxCombined)deny(413,'处理后的图片合计超过 10 MB，请缩小后再试。');
 return uploads
}
export function fileStore(s){
 const {all,get,run,decrypt,encrypt}=s;
 function attach(id,seq,uploads){
  if(!uploads.length)return;
  const n=uploads.reduce((sum,x)=>sum+x.body.length,0);
  const perCase=get('SELECT COALESCE(SUM(a.bytes),0) total FROM attachments a JOIN messages m ON m.seq=a.seq WHERE m.case_id=?',id).total;
  if(perCase+n>40*MB)deny(413,'此工单的附件已达 40 MB，请先发文字说明。');
  if(get('SELECT COALESCE(sum(bytes),0) total FROM attachments').total+n>192*MB)deny(507,'附件空间暂满，仍可发送文字。');
  for(const f of uploads){
   const uid=token(),label='file/'+uid+'/';
   const seal=(type,buf)=>Buffer.from(encrypt(label+type,buf),'base64url');
   run('INSERT INTO attachments(id,seq,private_name,mime,bytes,payload,thumbnail) VALUES(?,?,?,?,?,?,?)',
    uid,seq,encrypt(label+'name',f.name),f.mime,f.body.length,seal('content',f.body),f.thumb?seal('thumbnail',f.thumb):null);
  }
 }
 function list(id){
  const rows=all('SELECT a.seq,a.id,private_name,mime,bytes FROM attachments a JOIN messages m ON a.seq=m.seq WHERE m.case_id=? ORDER BY a.rowid',id);
  const groups=new Map();
  for(const row of rows){
   if(!groups.has(row.seq))groups.set(row.seq,[]);
   groups.get(row.seq).push({id:row.id,name:decrypt('file/'+row.id+'/name',row.private_name),bytes:row.bytes,image:row.mime.startsWith('image/')})
  }
  return groups;
 }
 function fetch(uid,owner,mini){
  if(!/^[0-9a-f]{36}$/.test(uid))deny(404,'附件不可用。');
  const f=get('SELECT a.private_name,a.mime,'+(mini?'a.thumbnail':'a.payload')+' blob FROM attachments a JOIN messages m ON m.seq=a.seq JOIN cases c ON m.case_id=c.id WHERE a.id=? AND ('+visibleCase+' OR ?=1)',uid,owner||'',owner||'',owner===null?1:0);
  if(!f?.blob)deny(404,'附件不可用。');
  const label='file/'+uid+'/';
  return {mime:mini?'image/webp':f.mime,name:decrypt(label+'name',f.private_name),body:decrypt(label+(mini?'thumbnail':'content'),f.blob,true)};
 }
 return {attach,list,fetch}
}

