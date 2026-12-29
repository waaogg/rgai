// node checks/desk-load.mjs --soak     (30 minutes, local isolated database)
import a from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {demo,request} from './desk-demo.mjs';
const soak=process.argv.includes('--soak');
const {origin,box,s,users,close}=await demo();
const duration=soak?1800000:15500,interval=soak?3300:800;
const events=[],customers=[],agents=[],history=1000;
let requests=0,snapshots=0;
const elapsed=()=>performance.now(),ms=x=>Math.round(x*100)/100;
const writes=[],toDesk=[],toGuest=[],sync=[];
const p95=values=>ms([...values].sort((a,b)=>a-b)[Math.ceil(values.length*.95)-1]);
async function query(client,url,body){
 const r=await fetch(origin+url,{headers:{Origin:origin,...client.cookie?{Cookie:client.cookie}:{},...body?{'Content-Type':'application/json'}:{}},
  ...body?{method:'POST',body:JSON.stringify(body)}:{},signal:AbortSignal.timeout(10000)});
 requests++;
 if(!r.ok)throw Error('Local '+url.split('?')[0]+' status '+r.status);
 if(r.headers.get('set-cookie'))client.cookie=r.headers.get('set-cookie').split(';')[0];
 if(url==='/'){await r.arrayBuffer();return}
 return r.json()
}
async function refresh(agent){
 do{
  const start=elapsed(),r=await query(agent,'/desk/api/list?since='+agent.since+'&generation='+agent.generation);
  sync.push(elapsed()-start);
  if(r.reset)agent.ids.clear();
  for(const row of r.items){
   agent.ids.set(row.id,row);
   const e=events.find(item=>item.id===row.id&&item.agent===agent&&!item.replied&&row.revision>=item.version);
   if(!e)continue;
   const {thread}=await query(agent,'/desk/api/read',{id:e.id});
   a.equal(thread.messages.at(-1).text,e.text);toDesk.push(elapsed()-e.sent);
   const data={action:'reply',request:randomUUID(),text:e.answer,id:e.id,version:thread.version};
   const t=elapsed();
   const out=await query(agent,'/desk/api/act',data);writes.push(elapsed()-t);
   a.equal(out.thread.messages.at(-1).text,e.answer);
   e.replied=elapsed();e.seq=out.thread.messages.at(-1).seq;
   if(e.i%17===0){
    const replay=await query(agent,'/desk/api/act',data);a.equal(replay.thread.messages.at(-1).seq,e.seq)
   }
  }
  agent.since=r.since;agent.generation=r.generation;agent.more=r.more;snapshots++
 }while(agent.more)
}
async function poll(c){
 const {thread}=await query(c,'/support/api/current?id='+c.id);
 a.equal(thread.id,c.id);
 for(const e of events){
  if(e.id!==c.id||!e.replied||e.visible)continue;
  if(thread.messages.some(m=>m.seq===e.seq&&m.text===e.answer)){
   e.visible=elapsed();toGuest.push(e.visible-e.replied);
   await query(c,'/support/api/seen',{id:c.id,seq:e.seq})
  }
 }
}
async function main(){
 const init=elapsed();
 for(let i=0;i<history;i++)box.guest(randomUUID(),request({text:'历史样本 '+i}),Date.now()-86400000+i*1250);
 for(let i=0;i<20;i++){
  const client={};await query(client,'/');
  const owner=s.sign('visitor',client.cookie.split('=')[1].split('.')[0]);
  const ticket=box.guest(owner,request({text:'活跃样本 '+i}));
  customers.push({...client,id:ticket.id,owner})
 }
 for(const member of users){
  const agent={since:0,generation:'',ids:new Map()};
  const auth=await query(agent,'/desk/api/login',{username:member.name,secret:member.secret});a(auth.authenticated);
  await refresh(agent);a.equal(agent.ids.size,history+customers.length);
  agents.push(agent)
 }
 console.log('ready',JSON.stringify({soak,history,visitors:customers.length,staff:agents.length,setupMs:ms(elapsed()-init),snapshots}));
 const begin=elapsed(),end=begin+duration;
 let stop=false;
 async function timed(ms,job,offset){
  let next=begin+offset;
  while(!stop&&elapsed()<end+14000){
   await delay(Math.max(1,next-elapsed()));if(stop)return;
   await job();next+=ms
  }
 }
 const consumers=Promise.all([...agents.map((agent,i)=>timed(4500,()=>refresh(agent),1400+i*1250)),
  ...customers.map((client,i)=>timed(4100,()=>poll(client),i*135))]);
 let failure;consumers.catch(e=>{failure=e;stop=true});
 for(let i=0;elapsed()<end-interval&&!failure;i++){
  await delay(Math.max(0,begin+interval*i-elapsed()));
  const c=customers[i%customers.length],agent=agents[i%agents.length],text='访客合成补充 '+i;
  const data={id:c.id,text,request:randomUUID()};
  const start=elapsed(),r=await query(c,'/support/api/send',data);writes.push(elapsed()-start);
  events.push({agent,i,text,id:c.id,sent:elapsed(),answer:'客服合成答复 '+i,version:r.thread.version});
  if(i%17===0){const again=await query(c,'/support/api/send',data);a.equal(r.thread.version,again.thread.version)}
  if(soak&&i%50===0)console.log('progress',i,requests,Math.round((elapsed()-begin)/1000))
 }
 if(failure)throw failure;
 while(elapsed()<end+11500&&(!events.every(e=>e.visible)||elapsed()<end)&&!failure)await delay(150);
 stop=true;await consumers;
 a(events.length>0);a.equal(events.length,toDesk.length);a.equal(events.length,toGuest.length);
 a.equal(s.get('SELECT count(*) n FROM messages').n,history+20+2*events.length);
 for(const c of customers){
  const t=box.current(c.owner,c.id);
  const list=events.filter(e=>e.id===c.id);
  a.equal(t.messages.length,list.length*2+1);
  for(const e of list){
   a.equal(t.messages.filter(m=>m.text===e.text).length,1);a.equal(t.messages.filter(m=>m.text===e.answer).length,1)
  }
 }
 a.equal(s.get('PRAGMA integrity_check').integrity_check,'ok');a.equal(s.all('PRAGMA foreign_key_check').length,0);
 const result={soak,seconds:ms((elapsed()-begin)/1000),history,active:20,operators:2,requests,roundTrips:events.length,
  writeP95: p95(writes),visibleAtDeskP95:p95(toDesk),visibleToVisitorP95:p95(toGuest),pageP95:p95(sync),duplicates:0,lost:0};
 console.log('result',JSON.stringify(result));
 a(result.writeP95<=1000);a(result.visibleAtDeskP95<=5000);a(result.visibleToVisitorP95<=5000)
}
try{await main()}finally{await close()}
