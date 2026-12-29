// The HTTP endpoint is fixed. A timeout after POST can mean the provider
// already received the email. Never replay or try SMTP on an uncertain result.
import {mailAddress,recipients} from '../inbox/store.mjs';

export const brevoFile=name=>/\.(?:jpe?g|png|pdf|docx|xlsx|pptx|txt|csv)$/i.test(name);

function problem(code){
 return Object.assign(new Error('Transactional mail request failed'),{code});
}

function batchId(hex){
 // dispatch supplies the first 128 bits of a per-job keyed digest.
 if(!/^[a-f0-9]{32}$/i.test(hex))throw problem('EAPIINVALID');
 return [hex.slice(0,8),hex.slice(8,12),'4'+hex.slice(13,16),
  ((parseInt(hex[16],16)&3)|8).toString(16)+hex.slice(17,20),hex.slice(20)].join('-');
}

export async function sendBrevo(config,message,mid,request=fetch){
 const targets=recipients(config.to);
 const payload={
  sender:{name:'喵喵屋接待',email:mailAddress(config.from)},
  subject:message.subject,textContent:message.text,
  headers:{'Auto-Submitted':'auto-generated','X-Auto-Response-Suppress':'All',idempotencyKey:batchId(mid)}
 };
 if(message.reply)payload.replyTo={email:mailAddress(config.replyFrom)};
 if(message.html)payload.htmlContent=message.html;
 if(message.versions){
  if(message.versions.length!==targets.length||message.versions.some((v,i)=>v.to.length!==1||v.to[0].email!==targets[i]))throw problem('EAPIINVALID');
  if(targets.length===1)Object.assign(payload,message.versions[0]);
  else payload.messageVersions=message.versions
 }else if(targets.length===1)payload.to=[{email:targets[0]}];
 else payload.messageVersions=targets.map(email=>({to:[{email}]}));
 if(message.attachments?.length){
  // Only in-memory, validated ticket files are eligible. All originals remain in the panel.
  const parts=message.attachments.filter(part=>brevoFile(part.filename));
  if(parts.length)payload.attachment=parts.map(part=>({name:part.filename,content:part.content.toString('base64')}));
  if(parts.length<message.attachments.length)throw problem('EAPIINVALID');
 }
 let response;
 try{
  response=await request('https://api.brevo.com/v3/smtp/email',{
   method:'POST',redirect:'error',signal:AbortSignal.timeout(18000),
   headers:{accept:'application/json','content-type':'application/json','api-key':config.auth},
   body:JSON.stringify(payload)
  });
 }catch{throw problem('EAPIUNKNOWN')}
 const status=response.status;
 let body;
 try{body=await response.json()}catch{}
 if(status===401)throw problem('EAPIAUTH');
 if(status===403)throw problem('EAPIDENIED');
 if(status===429)throw problem('EAPILIMIT');
 if(status===408||body?.code==='duplicate_parameter')throw problem('EAPIUNKNOWN');
 if(status>=400&&status<500)throw problem('EAPIINVALID');
 if(status!==201)throw problem('EAPIUNKNOWN');
 const ids=body?.messageIds??[body?.messageId];
 if(!Array.isArray(ids)||!ids.length||ids.some(id=>typeof id!=='string'||!id.trim()))throw problem('EAPIUNKNOWN');
 if(new Set(ids).size!==targets.length||ids.length!==targets.length)throw problem('EPARTIAL');
}
