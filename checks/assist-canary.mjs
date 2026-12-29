// Synthetic canary: the only optional network probe uses this file's fixed fixture.
import a from 'node:assert/strict';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {randomBytes,randomUUID} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openDesk} from '../rollout/inbox/store.mjs';
import {conversations} from '../rollout/inbox/threads.mjs';
import {policyName} from '../rollout/inbox/intake.mjs';
import {items} from '../rollout/inbox/offers.mjs';
import {createAssist} from '../rollout/inbox/assist.mjs';
import {readAttachment} from '../rollout/inbox/file-context.mjs';
import {validateFiles} from '../rollout/files/attachments.mjs';
const ocr=process.argv.includes('--ocr');
const probe=process.argv.includes('--probe-model');
const kinds=['pdf','docx','xlsx','pptx',...ocr?['png']:[]];
const results={};
for(const kind of kinds){
 const src=kind==='png'?new URL('./w10cn.png',import.meta.url):new URL('../temp/assist-fixtures/fixture.'+kind,import.meta.url);
 const [file]=await validateFiles([new File([readFileSync(src)],'fixture.'+kind)]);
 const r=await readAttachment(file,AbortSignal.timeout(4900));
 a(r.text.toLowerCase().includes(kind==='png'?'windows':kind),'Failed to extract '+kind);
 results[kind]=true
}
console.log(JSON.stringify({reader:results}));
if(probe){
 const temp=mkdtempSync(join(tmpdir(),'rgai-assist-fixture-'));
 const store=openDesk({INBOX_DIR:temp,INBOX_KEY:randomBytes(32).toString('hex')});
 try{
  const box=conversations(store),agent={name:'demo',role:'admin'},owner=randomUUID();
  const uploads=await validateFiles([new File(['示例表格的两列分别是部门、数量。'],'teaching.txt')]);
  const t=box.guest(owner,{source:'full',topic:'选择和费用',consent:true,aiConsent:true,request:randomUUID(),
   nickname:'演示客户',disclosure:policyName,details:{product:items.office.label,member:'没有会员',goal:'合并表格'},text:'我刚开始学 Excel，几张表可以按部门汇总吗？'},Date.now(),uploads);
  const current=box.staffRead(t.id,agent,false);
  let http=0;
  const suggest=createAssist(store,box,{fetchImpl:async(url,o)=>{
   const u=new URL(url);
   a.equal(u.origin,'https://opencode.ai');
   const q=JSON.parse(JSON.parse(o.body).messages.at(-1).content);
   a.equal(q.对话.length,1);a(q.附件文字[0].文字.includes('数量'));
   const r=await fetch(url,o);http=r.status;return r
  }});
  const start=Date.now();
  const out=await suggest(agent,{id:t.id,version:current.version,privateRev:current.privateRev,mode:'reply'});
  const previewOnly=box.current(owner,t.id).messages.length===1;
  console.log(JSON.stringify({ai:{source:out.source,reason:out.reason||'',http,ms:Date.now()-start,
   length:out.text.length,previewOnly,attachmentRead:out.info.read,onTopic:/汇总|合并|部门|表格/.test(out.text)}}));
  a.equal(out.source,'model');a(previewOnly);a.equal(out.info.read,1);a(out.text.length>0)
 }finally{store.db.close();rmSync(temp,{recursive:true,force:true,maxRetries:3})}
}
