import {spawn} from 'node:child_process';
import {ocrImage} from '../files/attachments.mjs';
import {fileURLToPath} from 'node:url';
import {extname} from 'node:path';
const reader=fileURLToPath(new URL('./read-document.py',import.meta.url));
function readProcess(image,kind,input,signal){
 return new Promise(resolve=>{
  if(signal.aborted)return resolve('');
  // Never inherit service environment, API tokens, mailbox credentials or script paths from the request.
  const win=process.platform==='win32';
  const cmd=image?(win?'tesseract':'/usr/bin/tesseract'):(win?'python':'/usr/bin/python3');
  const args=image?['stdin','stdout','-l','chi_sim+eng','--psm','6']:['-I','-S','-B',reader,kind];
  const env={PATH:win?process.env.PATH:'/usr/bin:/bin',LANG:'C.UTF-8',OMP_THREAD_LIMIT:'1',...win?{SystemRoot:process.env.SystemRoot}:{}};
  let size=0;const output=[];
  const child=spawn(cmd,args,{windowsHide:true,stdio:['pipe','pipe','ignore'],env,signal,timeout:3600,killSignal:'SIGKILL'});
  child.on('error',()=>resolve(''));child.stdin.on('error',()=>{});
  child.stdout.on('data',bytes=>{size+=bytes.length;if(size>32000)child.kill('SIGKILL');else output.push(bytes)});
  child.on('close',code=>resolve(code===0&&size<=32000?Buffer.concat(output).toString('utf8').trim():''));
  child.stdin.end(input)
 })
}
export async function readAttachment(file,signal){
 const kind=extname(file.name).toLowerCase().slice(1);
 if(['txt','csv','log','json','md'].includes(kind)){
  const bytes=file.body.subarray(0,30000);
  return {kind,text:bytes.toString('utf8').replaceAll('\u0000','').trim(),partial:file.body.length>bytes.length}
 }
 const image=file.mime.startsWith('image/');
 if(!image&&!['pdf','docx','pptx','xlsx'].includes(kind))return {kind,text:''};
 let data=file.body;
 if(image)data=await ocrImage(data);
 return {kind,text:await readProcess(image,kind,data,signal),partial:true}
}
