'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const express=require('express');
const {createHash,createHmac}=require('node:crypto');
const {once}=require('node:events');
const {mkdtempSync,writeFileSync,rmSync}=require('node:fs');
const {tmpdir}=require('node:os');
const {join}=require('node:path');
const {registerPaymentRoutes,calculateOrder,PAID_COSMETICS}=require('../payments');

test('Stripe signed unpaid, async success, replay and refund preserve item state',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'abyssal-fulfillment-'));
 const webhook='whsec_localFakeWebhook';
 const previous=process.env.STRIPE_WEBHOOK_SECRET, previousKey=process.env.STRIPE_SECRET_KEY;
 process.env.STRIPE_WEBHOOK_SECRET=webhook;process.env.STRIPE_SECRET_KEY='rk_test_localFakeKey';
 const token='a'.repeat(64),account='isolated-player';
 const users={[account]:{ownedSkins:['default'],equippedSkin:'default',ownedAvatarCosmetics:[],sessionTokens:[{hash:createHash('sha256').update(token).digest('hex'),expiresAt:Date.now()+60000}]}};
 const cosmetic=Object.keys(PAID_COSMETICS)[0];assert.ok(cosmetic);
 const specs=['violet',cosmetic].map((productId,index)=>{
  const orderId='sandbox-fulfillment-'+index, checkoutSessionId='cs_test_local_'+index, paymentIntentId='pi_test_local_'+index;
  const price=calculateOrder(productId,['default']);
  return [orderId,{...price,orderId,userKey:account,checkoutSessionId,paymentIntentId,priorOwned:[],status:'pending',createdAt:new Date().toISOString()}];
 });
 writeFileSync(join(dir,'payment_orders.json'),JSON.stringify(Object.fromEntries(specs)));
 const app=express();let saves=0;
 registerPaymentRoutes({app,getUsers:()=>users,getPool:()=>null,saveUsers:()=>{saves++},dataDir:dir});
 const server=app.listen(0,'127.0.0.1');await once(server,'listening');
 t.after(async()=>{
  await new Promise(resolve=>server.close(resolve));
  rmSync(dir,{recursive:true,force:true});
  if(previous===undefined)delete process.env.STRIPE_WEBHOOK_SECRET;else process.env.STRIPE_WEBHOOK_SECRET=previous;
  if(previousKey===undefined)delete process.env.STRIPE_SECRET_KEY;else process.env.STRIPE_SECRET_KEY=previousKey;
 });
 const base='http://127.0.0.1:'+server.address().port;
 const post=(id,type,object)=>{
  const raw=JSON.stringify({id,type,livemode:false,data:{object}}),now=Math.floor(Date.now()/1000);
  const digest=createHmac('sha256',webhook).update(String(now)+'.').update(raw).digest('hex');
  return fetch(base+'/api/payments/webhook',{method:'POST',headers:{'content-type':'application/json','stripe-signature':'t='+now+',v1='+digest},body:raw});
 };
 const status=async id=>(await fetch(base+'/api/payments/order-status/'+id)).json();
 for(const [id,order] of specs){
  const session={id:order.checkoutSessionId,mode:'payment',currency:'brl',amount_total:order.amount,payment_intent:order.paymentIntentId,client_reference_id:account,metadata:{order_id:id,user_key:account,product_id:order.productId,skin_ids:order.skinIds.join(',')}};
  const ownership=()=>[...users[account].ownedSkins,...users[account].ownedAvatarCosmetics];
  assert.equal((await post('evt_unpaid_'+id,'checkout.session.completed',{...session,payment_status:'unpaid'})).status,200);
  assert.equal((await status(id)).status,'pending');assert.ok(!ownership().includes(order.productId));
  assert.equal((await post('evt_paid_'+id,'checkout.session.async_payment_succeeded',{...session,payment_status:'paid'})).status,200);
  assert.equal((await status(id)).status,'paid');assert.ok(ownership().includes(order.productId));
  assert.equal((await (await post('evt_paid_'+id,'checkout.session.async_payment_succeeded',{...session,payment_status:'paid'})).json()).duplicate,true);
  assert.equal(ownership().filter(x=>x===order.productId).length,1);
  assert.equal((await post('evt_refund_'+id,'charge.refunded',{payment_intent:order.paymentIntentId,amount:order.amount,amount_refunded:order.amount})).status,200);
  assert.equal((await status(id)).status,'refunded');assert.ok(!ownership().includes(order.productId));
 }
 assert.equal(saves,4);
});
