import {openDesk} from '../inbox/store.mjs';
import {dispatch} from './outbox.mjs';
import {processNext} from './brevo-process.mjs';
import {setTimeout as wait} from 'node:timers/promises';
const store=openDesk(), poll=dispatch(store,process.env.APP_ORIGIN);
let active=true,pulse=0,purge=0;
const controller=new AbortController();
const inbox=process.env.RECEIVE_MAIL==='1'?(await import('./inbound.mjs')).watch(store,controller.signal).catch(()=>{console.error('inbound listener stopped');process.exitCode=1;active=false}):Promise.resolve();
process.on('SIGTERM',()=>{active=false});
process.on('SIGINT',()=>{active=false});
while(active){
 try{
  const now=Date.now();
  if(now-purge>=3600000){store.cleanup(now);purge=now}
  if(now-pulse>=15000){store.run('DELETE FROM uu_shares WHERE expires<=?',now);store.run("INSERT OR REPLACE INTO meta VALUES('alive',?)",String(now));pulse=now}
  const outgoing=await poll(now);
  if(!await processNext(store)&&!outgoing)await wait(1100);
 }catch(e){console.error('mail worker temporarily unavailable',e.code||'internal');await wait(4200)}
}
controller.abort();await inbox;
store.db.close();
