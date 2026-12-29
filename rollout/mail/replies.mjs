import {reviewReply,saveMethod} from './reply-assist.mjs';
import {simpleParser} from 'mailparser';
import {convert} from 'html-to-text';
import {dkimVerify} from 'mailauth/lib/dkim/verify';
import {Resolver} from 'node:dns/promises';
import {recipients,day,textField} from '../inbox/store.mjs';
import {conversations} from '../inbox/threads.mjs';
import {validateFiles,maxCombined,maxFiles} from '../files/attachments.mjs';
export const rawLimit=16*1024*1024;
const options={skipHtmlToText:true,skipTextToHtml:true,skipImageLinks:true,keepCidLinks:true,maxHtmlLengthToParse:400000};
const tagRE=/\bmwr4-([a-f0-9]{40})\b/ig;
const codeRE=/\bMW-(\d{6,12})\b/i;
const address=a=>a?.value?.length===1?a.value[0].address?.trim().toLowerCase():'';
const auto=x=>/^(?:auto[- ]?(?:reply|response)|out of (?:the )?office|undeliverable|delivery status|自动回复|不在办公室|退信|转发|fwd?|邮件退回|系统退信)\s*[:：\s【\[]/i.test(x||'');
const addresses=a=>(Array.isArray(a)?a:[a]).flatMap(x=>(x?.value||[]).map(y=>y.address?.toLowerCase()));
function metadata(mail,config){
 const sender=address(mail.from);
 if(!sender||!recipients(config.to).some(a=>a.toLowerCase()===sender))return null;
 if(!addresses(mail.to).includes(config.from.toLowerCase()))return null;
 if(mail.headerLines.filter(x=>x.key==='from').length!==1||mail.headerLines.filter(x=>x.key==='subject').length!==1)return null;
 if((mail.subject?.match(/\bMW-\d{6,12}\b/ig)||[]).length!==1||auto(mail.subject))return null;
 const hd=mail.headers;
 if(!/^no$/i.test(String(hd.get('auto-submitted')||'no'))||hd.has('x-autoreply')||hd.has('x-autorespond')||hd.has('list-id')||hd.has('x-autoreply-from')||hd.has('x-auto-response')||/bulk|junk|list|auto_reply/i.test(hd.get('precedence')||'')||hd.get('content-type')?.value==='multipart/report')return null;
 const messageId=typeof mail.messageId==='string'&&mail.messageId.length<=512?mail.messageId:'';
 return {sender,number:Number(mail.subject.match(codeRE)[1]),messageId};
}
export async function headerMatch(buf,config){
 if(!buf||buf.length>65536)return null;
 return metadata(await simpleParser(Buffer.concat([buf,Buffer.from('\r\n\r\n')]),options),config);
}
// Preserve all new text for semantic selection. Structural blockquotes keep their > depth.
// No vendor-specific truncation or "above this line" slicing on the model path.
export function sourceText(mail){
 if(mail.text?.trim())return mail.text;
 if(!mail.html||mail.html.length>400000)return '';
 return convert(mail.html,{wordwrap:false,preserveNewlines:true,baseElements:{selectors:[]},
  selectors:[...['head','title','img','style','script','noscript','template','[hidden]'].map(selector=>({selector,format:'skip'})),
   {selector:'a',options:{ignoreHref:true}},...['h1','h2','h3','h4','h5','h6'].map(selector=>({selector,options:{uppercase:false}}))]})
}
export function bodyText(mail){
 if(mail.text?.trim())return mail.text;
 if(!mail.html||mail.html.length>400000)return '';
 return convert(mail.html,{wordwrap:false,preserveNewlines:true,baseElements:{selectors:[]},selectors:[
  {selector:'head',format:'skip'},{selector:'title',format:'skip'},
  {selector:'blockquote',format:'skip'},{selector:'.gmail_quote',format:'skip'},{selector:'.gmail_attr',format:'skip'},
  {selector:'.gmail_signature',format:'skip'},{selector:'.moz-cite-prefix',format:'skip'},{selector:'.yahoo_quoted',format:'skip'},
  {selector:'#divRplyFwdMsg',format:'skip'},{selector:'.netease_mail_quote',format:'skip'},{selector:'#divNeteaseSirMailSign',format:'skip'},
  {selector:'img',format:'skip'},{selector:'a',options:{ignoreHref:true}},{selector:'style',format:'skip'},{selector:'script',format:'skip'}
 ]});
}
const zhDate='(?:\\d{4}\\s*年\\s*\\d{1,2}\\s*月\\s*\\d{1,2}\\s*日|\\d{4}[-/.]\\d{1,2}[-/.]\\d{1,2}|\\d{1,2}[-/.]\\d{1,2}[-/.]\\d{4})';
const zhTimePart='(?:[（(]?(?:周|週|星期|礼拜)[一二三四五六日天末][）)]?|上午|下午|中午|晚上|凌晨|AM|PM|\\d{1,2}:\\d{2}(?::\\d{2})?|GMT[+-]\\d{1,2}(?::\\d{2})?|[+-]\\d{4}|UTC|CST)';
const zhTime=`(?:[\\s,，]*${zhTimePart}){0,6}`;
const zhTimeOnlyRE=new RegExp(`^(?:[\\s,，]*${zhTimePart})+[\\s,，]*$`,'i');
const zhVerb='(?:[写寫]道|发来邮件|發來郵件|wrote)\\s*[:：]\\s*$';
const zhSenderQuoteRE=new RegExp(`^[^。！？!?\\n]{1,160}\\s*[于於]\\s*${zhDate}${zhTime}\\s*${zhVerb}`,'i');
const zhDateQuoteRE=new RegExp(`^(?:在\\s*)?${zhDate}${zhTime}\\s*[,，\\s]\\s*([^。！？!?\\n]{1,160})\\s*${zhVerb}`,'i');
const zhAtEmailQuoteRE=new RegExp(`^在\\s*[^。！？!?\\n]{0,120}\\S+@\\w[\\w.-]*\\.[a-z]{2,}[^。！？!?\\n]{0,40}\\s*${zhVerb}`,'i');
const enQuoteRE=/^On\s+[^。！？!?\n]{1,220}\bwrote\s*[:：]\s*$/i;
function isQuoteHeader(s){
 if(zhSenderQuoteRE.test(s)||zhAtEmailQuoteRE.test(s)||enQuoteRE.test(s))return true;
 const m=s.match(zhDateQuoteRE);
 return !!m&&!zhTimeOnlyRE.test(m[1]);
}
function startsQuoteHeader(lines,i){
 const s=lines[i].trim();
 if(!s)return false;
 if(isQuoteHeader(s))return true;
 const parts=[s];
 for(let k=1;k<4&&i+k<lines.length;k++){
  const next=lines[i+k].trim();
  if(!next)break;
  parts.push(next);
  if(isQuoteHeader(parts.join(' '))){
   let suffixMatches=false;
   for(let j=1;j<=k;j++){
    if(isQuoteHeader(parts.slice(j).join(' '))){suffixMatches=true;break}
   }
   if(!suffixMatches)return true;
   if(i>0&&!lines[i-1].trim()&&s.length<=60&&!/[。！？!?，,;；]/.test(s)&&/^<\S+@\w[\w.-]*\.[a-z]{2,}>/i.test(parts[1]))return true;
   break;
  }
 }
 return false;
}
export function cleanReply(raw){
 const out=[];
 const lines=String(raw||'').replace(/\r\n?/g,'\n').replace(/[\u200b-\u200f\ufeff]/g,'').split('\n');
 for(let i=0;i<lines.length;i++){
  const s=lines[i].trim();
  if(/^(?:>|﹥|＞)|^[-—_ ]{2,}\s*(?:原始邮件|原邮件|original message|forwarded message|转发邮件|请在此行上方回复)|^(?:发件人|发送时间|原始邮件|From|Sent|To|主题|收件人)\s*[:：]|^【喵喵屋】\s*MW-|^工单关联码\s+(?:MWR4|MWBR)-|^喵喵屋\s+MW-\d+/i.test(s))break;
  if(startsQuoteHeader(lines,i))break;
  if(/^(-{2}|_{4,})$/.test(s)||/^(?:Sent from my |Get Outlook for|发自我的|从我的.{0,35}发送|来自(?:iPhone|手机|QQ邮箱)|使用(?:手机)?QQ邮箱|由我的.{1,30}发出|此邮件由.{1,32}发送|下载 Outlook|此邮件发自)/i.test(s))break;
  if(/^\[?(?:image:|cid:|图片:|附件:)\s*[^]*?\]?$/i.test(s))continue;
  out.push(lines[i].trimEnd());
 }
 const cleaned=out.join('\n').trim().replace(/\n{4,}/g,'\n\n');
 // Refuse to post any fragments of a quoted ticket, a routed token or a staff mailbox.
 if(/(?:mwr4|mwbr)-[0-9a-f]{20}|请在此行上方回复|直接点“回复”|\/desk\/#MW-|工单关联码|签名，?去掉个人/i.test(cleaned))return '';
 return cleaned;
}
export async function verifyDomain(source,sender,resolver=new Resolver({timeout:3300,tries:2})){
 const domain=sender.split('@')[1];
 const {results}=await dkimVerify(source,{maxSignatures:5,rejectRsaSha1:true,resolver:async(name,type)=>{
  const n=name.toLowerCase().replace(/\.$/,'');
  if(type!=='TXT'||!n.endsWith('._domainkey.'+domain)||n.length>252)throw Object.assign(new Error('Unrelated domain'),{code:'ENODATA'});
  return resolver.resolveTxt(n);
 }});
 const match=results.filter(r=>r.signingDomain?.toLowerCase()===domain);
 if(match.some(r=>r.status?.result==='pass'&&!r.status?.underSized))return 'pass';
 if(match.some(r=>r.status?.result==='temperror'))return 'temporary';
 return match.length?'failed':'none';
}
function findRef(store,mail,plain,number){
 const {get,sign}=store;
 const primary=String(mail.inReplyTo||'');
 const fallback=[String(mail.references||''),plain.slice(-26000),String(mail.html||'').slice(-40000)].join('\n');
 const tokens=s=>[...new Set([...s.matchAll(tagRE)].map(m=>m[1].toLowerCase()))];
 const ids=tokens(primary+'\n'+fallback);
 if(!ids.length||ids.length>12)return null;
 const refs=ids.map(id=>get("SELECT r.*,j.case_id,j.version,j.status FROM mail_refs r JOIN jobs j ON j.id=r.job_id JOIN ticket_info t ON t.case_id=j.case_id WHERE r.tag=? AND t.number=? AND t.policy>=3",sign('mail-ref',id),number));
 if(refs.some(r=>!r||r.version!==refs[0].version||r.cycle!==refs[0].cycle))return null;
 return refs.sort((a,b)=>b.created-a.created||b.job_id-a.job_id)[0];
}
export async function receive(store,source,opts={}){
 const now=opts.now||Date.now(),{tx,get,run,sign,setting,unpack}=store;
 const setup=setting();
 if(!setup?.enabled||!setup.verified||source.length>rawLimit)return 'ignored';
 const config=unpack(setup);
 if(config.provider!=='netease')return 'ignored';
 const mail=await simpleParser(source,options),info=metadata(mail,config);
 if(!info||!mail.messageId||mail.messageId.length>512)return 'ignored';
 const plain=sourceText(mail);
 const ref=findRef(store,mail,plain,info.number);
 if(!ref||ref.version!==setup.version||ref.created<now-7*day)return 'ignored';
 if(ref.status==='sending')return 'later';
 if(!['accepted','unknown'].includes(ref.status))return 'ignored';
 const hash=sign('mail-inbound',info.sender+'\n'+mail.messageId);
 const prior=()=>get('SELECT 1 FROM mail_receipts WHERE message_hash=?',hash);
 if(prior())return 'duplicate';
 let decision;
 const record=(result,seq=null)=>{
  run('INSERT OR IGNORE INTO mail_receipts(message_hash,job_id,received,result,posted_seq) VALUES(?,?,?,?,?)',hash,ref.job_id,now,result,seq);
  saveMethod(store,hash,decision);
  return result;
 };
 const signed=await (opts.verify||verifyDomain)(source,info.sender);
 if(signed==='temporary'&&!opts.lastAttempt)return 'later';
 // Some domestic providers omit DKIM. In that case require the private
 // 160-bit reference in both the reply header and the quoted message.
 const sealed=String(mail.inReplyTo||'').match(tagRE)?.[0]?.toLowerCase();
 const hasBoth=sealed&&sign('mail-ref',sealed.slice(5))===ref.tag&&(plain+'\n'+String(mail.html||'')).toLowerCase().includes(sealed);
 if(signed!=='pass'&&!(signed==='none'&&hasBoth&&info.sender.endsWith('@qq.com')))return record('unverified');
 let text,uploads;
 try{
  const parts=mail.attachments.filter(f=>!(f.contentDisposition==='inline'&&f.cid&&f.size<4000&&!f.filename));
  if(parts.length>maxFiles||parts.reduce((n,f)=>n+f.content.length,0)>maxCombined)return record('files');
  uploads=await validateFiles(parts.map((f,i)=>new File([f.content],f.filename||('回信图片'+(i+1)+({'image/png':'.png','image/jpeg':'.jpg','image/webp':'.webp'}[f.contentType]||'')))));
  decision=await reviewReply(store,ref,{body:plain,hasFiles:uploads.length>0,legacy:()=>cleanReply(bodyText(mail))},opts.ai);
  if(decision.method==='unavailable'&&!opts.lastAttempt)return 'later';
  text=decision.text?textField(decision.text):'';
  if(!decision.hold&&!text&&!uploads.length)return record('empty');
 }catch(e){if(!e.publicStatus)throw e;return record(e.message?.includes('联系方式')?'sensitive':'invalid')}
 const inbox=conversations(store);
 try{return tx(()=>{
  if(prior())return 'duplicate';
  const s=setting();
  if(!s?.verified||!s.enabled||s.version!==ref.version)return 'ignored';
  if(!get('SELECT 1 FROM mail_refs WHERE job_id=?',ref.job_id))return 'ignored';
  const saved=inbox.emailReply(ref,text,uploads,now,sign('staff-email',info.sender.toLowerCase()),decision);
  return record(saved.result,saved.seq);
 })}catch(e){if(!e.publicStatus)throw e;return record('invalid')}
}
