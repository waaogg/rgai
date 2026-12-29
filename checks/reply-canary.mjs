// Offline by default. --probe-model sends only these invented examples to the configured classifier.
import a from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {randomBytes,randomUUID} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openDesk} from '../rollout/inbox/store.mjs';
import {conversations} from '../rollout/inbox/threads.mjs';
import {policyName} from '../rollout/inbox/intake.mjs';
import {identifyReply,reviewReply} from '../rollout/mail/reply-assist.mjs';
import {sourceText} from '../rollout/mail/replies.mjs';
const probe=process.argv.includes('--probe-model'),secret='MWBR-'+'0'.repeat(40);
const source='Synthetic private visitor XQZ. Do not forward.';
const temp=mkdtempSync(join(tmpdir(),'rgai-mail-ai-canary-'));
const s=openDesk({INBOX_DIR:temp,INBOX_KEY:randomBytes(32).toString('hex')});
try{
 const owner=randomUUID(),box=conversations(s);
 const t=box.guest(owner,{topic:'其他问题',consent:true,source:'full',nickname:'匿名示例',disclosure:policyName,details:{context:'使用方法'},text:source,request:randomUUID()});
 const ref={job_id:101,case_id:t.id,cycle:1,guest_seq:t.messages[0].seq};
 const tests=[
  ['top','可以的，我会带你从空白表格做起。\n\n发自我的移动工作台\n\n接待中心 <demo@example.invalid> 写道：\n'+source+'\n工单关联码 '+secret,'可以的，我会带你从空白表格做起。'],
  ['bottom',sourceText({html:'<html><body><blockquote>Earlier message<div>'+source+'</div><div>'+secret+'</div></blockquote><div>补充一下，请把电脑接上电源。</div><div>Sent from my tablet</div></body></html>'}),'补充一下，请把电脑接上电源。'],
  ['inline','> 课程要提前整理资料吗？\n不用准备资料，我们会用示例文件。\n> 学完了能自己再做一次吗？\n可以，我会留时间让你自己练一遍。\n\n——\n客服团队\n公司内部邮件，请勿外传。','不用准备资料，我们会用示例文件。\n可以，我会留时间让你自己练一遍。']
 ];
 for(const [name,body,expected] of tests){
  let status=0;const start=Date.now();
  const out=await identifyReply(s,ref,{body,legacy:()=>{throw Error('Legacy extraction is not expected')}},{
   env:{RGAI_MAIL_AI_ENABLED:'1',OPENCODE_GO_API_KEY:probe?process.env.OPENCODE_GO_API_KEY:'fixture'},timeout:12500,
   fetchImpl:async(url,options)=>{
    a.equal(new URL(url).origin,'https://opencode.ai');
    const v=JSON.parse(JSON.parse(options.body).messages.at(-1).content);
    for(const secretValue of [secret,source,'@example.invalid','匿名示例','XQZ'])a(!JSON.stringify(v).includes(secretValue));
    if(probe){const result=await fetch(url,options);status=result.status;return result}
    const lines=v.lines.filter(row=>expected.split('\n').includes(row.text)).map(row=>row.n);
    return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify({review:false,lines})}}]})
   }
  });
  const exact=out.text===expected;
  console.log(JSON.stringify({reply:{name,method:out.method,status,exact,duration:Date.now()-start}}));
  a(exact&&out.method==='ai','Expected exact original text for '+name)
 }
 a.equal(box.current(undefined,t.id).messages.length,1);
 const newer='Private mock supplement HGHD. Not for models.';
 box.guest(owner,{id:t.id,text:newer,request:randomUUID()});
 const expected='可以的，我们会用一份空白表格演示。';
 let calls=0,status=0,second=false;
 const start=Date.now(),d=await reviewReply(s,ref,{body:'> 先前的邀请\n'+expected+'\n\nSent from my mobile device'},{
  env:{RGAI_MAIL_AI_ENABLED:'1',OPENCODE_GO_API_KEY:probe?process.env.OPENCODE_GO_API_KEY:'fixture'},timeout:12500,
  fetchImpl:async(url,options)=>{
   calls++;a.equal(new URL(url).origin,'https://opencode.ai');
   const input=JSON.parse(JSON.parse(options.body).messages.at(-1).content);
   if(input.context?.newer)second=true;
   for(const x of [source,newer,'HGHD','@example.invalid',secret])a(!JSON.stringify(input).includes(x));
   if(probe){const result=await fetch(url,options);status=result.status;return result}
   return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify({lines:[2],approve:true,review:false})}}]})
  }
 });
 const exact=d.text===expected&&calls===2&&second;
 console.log(JSON.stringify({reply:{name:'automatic',method:d.method,status,exact,duration:Date.now()-start}}));
 a(exact&&d.method==='audit');a.equal(box.current(owner,t.id).messages.length,2)
}finally{s.db.close();rmSync(temp,{recursive:true,force:true,maxRetries:3})}
