import {deny,minute,textField} from './store.mjs';
export const orderNo=n=>'MO-'+String(n).padStart(6,'0');
export const priceLabel=cents=>cents===null?'金额未录入':'¥'+(cents/100).toFixed(2);
export function serviceOrders(s,work){
 const {all,get,run,throttle,encrypt,decrypt}=s;
 function format(r){
  return {number:r.number,code:orderNo(r.number),service:decrypt('service-order/'+r.case_id+'/'+r.number,r.service),
   price:priceLabel(r.cents),state:r.state,created:r.created,changed:r.changed}
 }
 function list(id){return all('SELECT * FROM service_orders WHERE case_id=? ORDER BY number DESC',id).map(format)}
 function change(t,actor,input,now){
  const id=t.id;
  work.requireMine(id,actor);throttle('order/'+actor.name,15,minute,now);
  let order;
  if(input.action==='recordOrder'){
   const service=textField(input.service,225);
   if(service.length>60||/[\r\n<>]/.test(service))deny(422,'请简要填写服务项目，最多 60 个字。');
   if(get("SELECT 1 FROM service_orders WHERE case_id=? AND state='open'",id))deny(409,'本工单已有进行中的订单。');
   const amount=input.amount;
   if(typeof amount!=='string'||amount&&!/^(?:0|[1-9]\d{0,5})(?:\.\d{1,2})?$/.test(amount))deny(422,'请核对约定金额，最多两位小数，也可以留空。');
   const cents=amount?Math.round(Number(amount)*100):null;
   const number=run("INSERT INTO service_orders(case_id,service,cents,state,created,changed,actor) VALUES(?,'',?,'open',?,?,?)",id,cents,now,now,actor.name).lastInsertRowid;
   run('UPDATE service_orders SET service=? WHERE number=?',encrypt('service-order/'+id+'/'+number,service),number);
   order={number,service,price:priceLabel(cents),state:'open'}
  }else{
   const state=input.action==='finishOrder'?'done':'cancelled';
   if(!Number.isSafeInteger(input.number)||!run("UPDATE service_orders SET state=?,changed=?,actor=? WHERE number=? AND case_id=? AND state='open'",state,now,actor.name,input.number,id).changes)deny(409,'订单已变化，请刷新后重试。');
   order=format(get('SELECT * FROM service_orders WHERE number=?',input.number))
  }
  work.log(id,actor.name,input.action,now,orderNo(order.number));
  return ['服务订单 '+orderNo(order.number)+' · '+({open:'已登记',done:'已完成',cancelled:'已取消'})[order.state],order.service+' · '+order.price,'服务记录不代表付款或退款结果。'].join('\n')
 }
 function deliveryOrder(id,offer){
  const row=get('SELECT * FROM service_orders WHERE case_id=? ORDER BY number DESC LIMIT 1',id);
  if(!row)return {blocked:''};
  if(row.state!=='open')return {blocked:'原订单已完成或取消，请核对后重新登记订单。'};
  if(row.cents!==Math.round(offer.amount*100)||format(row).service!==offer.name)
   return {blocked:'订单项目或金额不符，请核对后再发卡。'};
  return {number:row.number,blocked:''}
 }
 // Called inside the same write transaction as the card and its message.
 function completeDelivery(t,actor,offer,now){
  let {number,blocked}=deliveryOrder(t.id,offer);
  if(blocked)deny(409,blocked);
  if(!number){
   change(t,actor,{action:'recordOrder',service:offer.name,amount:String(offer.amount)},now)
   number=get("SELECT number FROM service_orders WHERE case_id=? AND state='open'",t.id).number
  }
  change(t,actor,{action:'finishOrder',number},now);
  return number
 }
 return {list,change,deliveryOrder,completeDelivery}
}
