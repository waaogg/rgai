import {deny,minute} from './store.mjs';
import {items} from './offers.mjs';
import {orderNo,priceLabel} from './orders.mjs';
import {visibleCase} from './contacts.mjs';
import {mailHoldUntil} from './mail-audit.mjs';

const products=new Set(['codex-otp','outlook-mail']);
function validProduct(id){if(!products.has(id))deny(422,'请选择有效商品。');return id}
const key=(id,seq)=>'card-delivery/'+id+'/'+seq;
function requireSuper(actor){
 if(actor?.role!=='super')deny(403,'仅超级管理员能维护卡池。')
}
// Never request, expand or preview an imported link. Some providers consume it on first access.
function parseLinks(links){
 if(typeof links!=='string')deny(422,'请每行填写一条 HTTPS 链接。');
 const rows=[];
 for(const [index,line] of links.split(/\r\n?|\n/).entries()){
  // Supplier chat exports sometimes escape the scheme and the line break.
  const raw=line.trim().replace(/^https\\:\/\//i,'https://').replace(/\\$/,'');
  if(!raw)continue;
  if(rows.length>=100)deny(422,'一次最多导入 100 条，请分批导入。');
  const u=raw.length<=2048&&raw.isWellFormed()&&/^https:\/\/[^/?#@]+(?:[/?#]|$)/i.test(raw)
   &&!/[\\<>"\s\p{C}]/u.test(raw)&&URL.parse(raw);
  if(!u||u.protocol!=='https:'||u.href.length>2048||u.username||u.password||
    !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{1,62}$/.test(u.hostname)||
    /\.(localhost|local|internal|lan|home)$/.test(u.hostname))
   deny(422,'第 '+(index+1)+' 行需要完整的 HTTPS 公网域名链接，最多 2048 个字符。本批未导入。');
  rows.push(u.href)
 }
 if(!rows.length)deny(422,'请至少粘贴一条链接。');
 return rows
}

export function cardPool(store,work,orders){
 const {tx,get,run,encrypt,decrypt,sign,throttle}=store;
 const available=(id='codex-otp')=>get('SELECT count(*) n FROM card_pool WHERE issued IS NULL AND product=?',validProduct(id)).n;
 function stats(actor,id='codex-otp'){
  requireSuper(actor);
  const {total,issued}=get('SELECT count(*) total,count(issued) issued FROM card_pool WHERE product=?',validProduct(id));
  return {available:total-issued,issued}
 }
 function importLinks(actor,{links,product:id='codex-otp'},now=Date.now()){
  validProduct(id);
  requireSuper(actor);
  const rows=parseLinks(links);
  return tx(()=>{
   let added=0;
   for(const url of rows){
    const fp=sign('card-pool',url);
    added+=run('INSERT INTO card_pool(fingerprint,payload,added,added_by,product) VALUES(?,?,?,?,?) ON CONFLICT(fingerprint) DO NOTHING',
     fp,encrypt('card-stock/'+fp,url),now,actor.name,id).changes
   }
   return {...stats(actor,id),added,duplicates:rows.length-added}
  })
 }
 const eligible=(t,offer)=>t.topic==='选择和费用'&&products.has(offer?.id);
 function status(t,offer){
  if(!eligible(t,offer))return undefined;
  const issued=!!get('SELECT 1 FROM card_deliveries WHERE case_id=?',t.id);
  const result={available:available(offer.id),issued,blocked:issued?'':orders.deliveryOrder(t.id,offer).blocked};
  return offer.id==='codex-otp'?result:{...result,product:offer.id,amount:offer.amount}
 }
 // threads.admin holds BEGIN IMMEDIATE and checks the ticket version and request receipt.
 function issue(t,offer,actor,now,append){
  work.requireMine(t.id,actor);
  if(!eligible(t,offer))deny(409,'仅限本商品的购买咨询工单发卡。');
  if(get('SELECT 1 FROM card_deliveries WHERE case_id=?',t.id))deny(409,'本工单已发卡，请勿重复操作。');
  if(offer.id==='outlook-mail'&&mailHoldUntil(get))deny(409,'超级管理员已暂停新的邮箱发卡，请稍后刷新。');
  const product=items[validProduct(offer.id)];
  const card=get('SELECT id,fingerprint,payload FROM card_pool WHERE issued IS NULL AND product=? ORDER BY id LIMIT 1',product.id);
  if(!card)deny(409,'卡池暂无库存，请联系超级管理员补充链接。');
  throttle('issue-card/'+actor.name,12,minute,now);
  const number=orders.completeDelivery(t,actor,product,now);
  const body=product.id==='outlook-mail'?[product.name+' · '+priceLabel(Math.round(product.amount*100)),'订单 '+orderNo(number)+' 已发卡',
   '专属邮箱链接长期有效，直到管理员手动撤销。收件可用性受邮箱和令牌状态影响。请妥善保管链接并勿转发。',
   '如遇收信问题，请在本工单联系售后。'].join('\n'):[product.name+' · '+priceLabel(Math.round(product.amount*100)),'订单 '+orderNo(number)+' 已发卡',
   '用浏览器打开链接查看号码，无需卡密。每条链接只能接收 1 条短信，请勿转发。',
   '请求短信后请等待 30–60 秒。每隔 1 分钟可换号，最多换 6 次。',
   '仍未收到短信，请在本工单申请售后。核实未收到后安排退款，通常在晚间处理。'].join('\n');
  const seq=append(t.id,'staff',body,now,[],true);
  const url=decrypt('card-stock/'+card.fingerprint,card.payload);
  if(!run('UPDATE card_pool SET issued=?,payload=NULL WHERE id=? AND issued IS NULL',now,card.id).changes)
   deny(409,'库存有变化，请刷新后重试。');
  run('INSERT INTO card_deliveries(case_id,seq,order_number,card_id,payload) VALUES(?,?,?,?,?)',
   t.id,seq,number,card.id,encrypt(key(t.id,seq),url));
  work.log(t.id,actor.name,'issueCard',now,orderNo(number));
  return seq
 }
 // The conversation, emails, guest polling and staff APIs never contain the URL.
 function reveal(owner,{id,seq}){
  if(!owner||typeof id!=='string'||!Number.isSafeInteger(seq))deny(404,'找不到这条发卡记录。');
  const row=get('SELECT d.payload FROM card_deliveries d JOIN cases c ON c.id=d.case_id WHERE c.id=? AND d.seq=? AND '+visibleCase,id,seq,owner,owner);
  if(!row)deny(404,'找不到这条发卡记录。');
  throttle('delivery/'+owner,30,minute);
  return {url:decrypt(key(id,seq),row.payload)}
 }
 return {available,stats,importLinks,status,issue,reveal}
}
