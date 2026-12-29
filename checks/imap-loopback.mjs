// Exercise the pinned IMAP client against a synthetic, loopback-only mailbox.
// Allow EXAMINE and header PEEK, never SELECT, STORE or a body download.
import {createServer} from 'node:net';
import {once} from 'node:events';
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import test from 'node:test';
import {scan} from '../rollout/mail/inbound.mjs';
const {ImapFlow}=createRequire(new URL('../rollout/mail/package.json',import.meta.url))('imapflow');

test('incomplete UID searches recover over read-only IMAP without reading unrelated bodies',{timeout:12000},async t=>{
 const header=Buffer.from('From: other@example.invalid\r\nTo: team@example.invalid\r\nSubject: unrelated\r\n\r\n');
 let cursor={validity:'57',high:22,result:'ready'},headers=0,searches=0,uidFetches=0;
 let burst=false;
 const seen=[];
 const unexpected=[];
 const server=createServer(socket=>{
  socket.on('error',()=>{});
  socket.setEncoding('utf8');
  socket.write('* OK [CAPABILITY IMAP4rev1] offline mailbox\r\n');
  let pending='';
  socket.on('data',chunk=>{
   pending+=chunk;
   let p;
   while((p=pending.indexOf('\r\n'))>=0){
    const line=pending.slice(0,p);pending=pending.slice(p+2);
    const first=line.indexOf(' '),tag=line.slice(0,first),cmd=line.slice(first+1);
    const ok=(data='')=>socket.write(data+tag+' OK done\r\n');
    if(/^LOGIN /i.test(cmd))socket.write(tag+' OK [CAPABILITY IMAP4rev1] done\r\n');
    else if(/^CAPABILITY/i.test(cmd))ok('* CAPABILITY IMAP4rev1\r\n');
    else if(/^LSUB /i.test(cmd))ok();
    else if(/^LIST /i.test(cmd))ok('* LIST (\\HasNoChildren) "/" "INBOX"\r\n');
    else if(/^EXAMINE /i.test(cmd))socket.write('* 2 EXISTS\r\n* OK [UIDVALIDITY 57] stable\r\n* OK [UIDNEXT 24] next\r\n* FLAGS (\\Seen)\r\n'+tag+' OK [READ-ONLY] ready\r\n');
    else if(/^NOOP/i.test(cmd))ok(burst?'* 5 EXISTS\r\n':'');
    else if(/^FETCH 2 \(?UID\)?$/i.test(cmd))ok('* 2 FETCH (UID 23)\r\n');
    else if(/^FETCH 5 \(?UID\)?$/i.test(cmd))ok('* 5 FETCH (UID 26)\r\n');
    else if(/^UID SEARCH UID 24:26$/i.test(cmd))ok('* SEARCH 24 26\r\n');
    else if(/^UID FETCH 24:26 \(?UID\)?$/i.test(cmd)){
     uidFetches++;ok('* 3 FETCH (UID 24)\r\n* 4 FETCH (UID 25)\r\n* 5 FETCH (UID 26)\r\n');
    }else if(/^UID FETCH 2[456] /i.test(cmd)&&cmd.includes('BODY.PEEK[HEADER.FIELDS')&&!cmd.includes('BODY.PEEK[]')){
     const id=Number(cmd.split(' ')[2]);seen.push(id);
     ok('* '+(id-21)+' FETCH (UID '+id+' RFC822.SIZE 140 BODY[HEADER.FIELDS (FROM TO SUBJECT)] {'+header.length+'}\r\n'+header.toString()+')\r\n');
    }
    else if(/^UID SEARCH UID 23:23$/i.test(cmd)){
     searches++;
     // The first command lacks an untagged answer entirely. The next two have valid empty answers.
     ok(searches===1?'':'* SEARCH\r\n');
    }else if(/^UID FETCH 23:23 \(?UID\)?$/i.test(cmd)){
     uidFetches++;ok('* 2 FETCH (UID 23)\r\n');
    }else if(/^UID FETCH 23 /i.test(cmd)&&cmd.includes('BODY.PEEK[HEADER.FIELDS')&&!cmd.includes('BODY.PEEK[]')){
     headers++;
     ok('* 2 FETCH (UID 23 RFC822.SIZE 140 BODY[HEADER.FIELDS (FROM TO SUBJECT)] {'+header.length+'}\r\n'+header.toString()+')\r\n');
    }else if(/^LOGOUT/i.test(cmd))socket.end('* BYE closing\r\n'+tag+' OK done\r\n');
    else{unexpected.push(cmd.split(' ')[0]);socket.write(tag+' BAD unexpected\r\n')}
   }
  });
 });
 server.listen(0,'127.0.0.1');
 await once(server,'listening');
 const client=new ImapFlow({host:'127.0.0.1',port:server.address().port,secure:false,auth:{user:'local',pass:'synthetic'},
  logger:false,disableAutoIdle:true,doSTARTTLS:false,socketTimeout:3500,connectionTimeout:2500,greetingTimeout:2500});
 t.after(()=>{client.close();server.close()});
 client.on('error',()=>{});
 const store={
  setting:()=>({enabled:true,verified:true,version:'local'}),
  get:sql=>sql.includes('FROM mail_cursor')?cursor:null,
  run(sql,version,validity,high,time,result){cursor={validity,high,result}}
 };
 await client.connect();
 await client.mailboxOpen('INBOX',{readOnly:true});
 const poll=()=>scan(client,store,'local',{provider:'netease',from:'team@example.invalid',to:'staff@example.invalid'});
 await assert.rejects(poll,{code:'InvalidSearchResponse'});
 assert.equal(cursor.high,22);
 await poll();
 assert.equal(cursor.high,22);assert.equal(headers,0);
 await poll();
 assert.deepEqual(cursor,{validity:'57',high:23,result:'ready'});
 assert.equal(searches,3);assert.equal(uidFetches,1);assert.equal(headers,1);
 // The tail is present, but the server silently dropped the middle UID.
 burst=true;await poll();await poll();
 assert.deepEqual(seen,[24,25,26]);
 assert.equal(uidFetches,2);assert.equal(cursor.high,26);
 assert.deepEqual(unexpected,[]);
});
