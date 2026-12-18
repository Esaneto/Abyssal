'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const express=require('express');
const {createHash,generateKeyPairSync}=require('node:crypto');
const {once}=require('node:events');
const {mkdtempSync,rmSync}=require('node:fs');
const {tmpdir}=require('node:os');
const {join}=require('node:path');
const {registerPaymentRoutes,PAID_COSMETICS}=require('../payments');
const playCatalog=require('../docs/google-play/products.json').products;
const hash=s=>createHash('sha256').update(s).digest('hex');

test('Play route grants mapped items only for purchased, account-bound receipts and restores once',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'abyssal-play-fulfillment-'));
 const {privateKey}=generateKeyPairSync('rsa',{modulusLength:2048});
 const previous=process.env.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON;
 process.env.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON=JSON.stringify({client_email:'synthetic@example.com',private_key:privateKey.export({type:'pkcs8',format:'pem'})});
 const account='isolated-play-user', token='b'.repeat(64);
 const users={[account]:{ownedSkins:['default'],equippedSkin:'default',ownedAvatarCosmetics:[],sessionTokens:[{hash:hash(token),expiresAt:Date.now()+60000}]}};
 let stored=structuredClone(users), saves=0;
 const ledger=new Map(), receipts=new Map();
 const client={release(){},async query(sql,params){
  if(['BEGIN','COMMIT','ROLLBACK'].includes(sql))return {rowCount:0};
  if(sql.startsWith('SELECT user_key,product_id FROM abyssal_play_purchases')){
   const row=ledger.get(params[0]);return {rowCount:row?1:0,rows:row?[row]:[]};
  }
  if(sql.startsWith('SELECT state_value FROM abyssal_state'))return {rowCount:1,rows:[{state_value:structuredClone(stored)}]};
  if(sql.startsWith('INSERT INTO abyssal_play_purchases')){
   assert.ok(!ledger.has(params[0]));ledger.set(params[0],{user_key:params[3],product_id:params[2]});return {rowCount:1};
  }
  if(sql.startsWith('UPDATE abyssal_state')){stored=JSON.parse(params[0]);return {rowCount:1};}
  throw Error('Unexpected query: '+sql);
 }};
 const pool={async query(sql){assert.ok(sql.startsWith('CREATE TABLE IF NOT EXISTS abyssal_play_purchases'));},async connect(){return client;}};
 const server=express();registerPaymentRoutes({app:server,getUsers:()=>users,getPool:()=>pool,saveUsers:()=>{saves++},dataDir:dir});
 const http=server.listen(0,'127.0.0.1');await once(http,'listening');
 const originalFetch=global.fetch;
 global.fetch=async function(input,...args){
  const url=new URL(String(input));
  if(url.hostname==='oauth2.googleapis.com')return Response.json({access_token:'fake-google-token',expires_in:3600});
  if(url.hostname==='androidpublisher.googleapis.com'){
   assert.equal(args[0].headers.Authorization,'Bearer fake-google-token');
   const parts=url.pathname.split('/').map(decodeURIComponent),productId=parts.at(-3),purchaseToken=parts.at(-1);
   assert.equal(parts[4],'com.esaneto.abyssal');
   const expected=receipts.get(purchaseToken);
   return expected?.productId===productId?Response.json(expected.receipt):Response.json({}, {status:404});
  }
  assert.equal(url.hostname,'127.0.0.1');
  return originalFetch(input,...args);
 };
 t.after(async()=>{
  global.fetch=originalFetch;
  if(previous===undefined)delete process.env.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON;else process.env.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON=previous;
  await new Promise(resolve=>http.close(resolve));
  rmSync(dir,{recursive:true,force:true});
 });
 const base='http://127.0.0.1:'+http.address().port;
 const auth={Authorization:'Bearer '+token};
 const ready=await fetch(base+'/api/payments/play/catalog').then(r=>r.json());assert.equal(ready.ready,true);
 const info=await fetch(base+'/api/payments/play/account',{headers:auth}).then(r=>r.json());assert.equal(info.obfuscatedAccountId,hash(account));
 const verify=(productId,purchaseToken,headers=auth)=>fetch(base+'/api/payments/play/verify',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({productId,purchaseToken})});
 const cosmetic=Object.keys(PAID_COSMETICS)[0];
 const ids=gameId=>playCatalog.find(s=>s.gameId===gameId).productId;
 const p1=ids('violet'),p2=ids(cosmetic);
 const valid={purchaseState:0,orderId:'GPA.0000-0000-0000-00000',obfuscatedExternalAccountId:hash(account)};
 for(const [label,productId,receipt] of [
  ['unpaid-abcdefghijkl',p1,{...valid,purchaseState:2}],
  ['account-abcdefghijkl',p1,{...valid,obfuscatedExternalAccountId:hash('not-the-account')}],
  ['purchased-abcdefghijkl',p1,valid],
  ['cosmetic-abcdefghijkl',p2,{...valid,orderId:'GPA.0000-0000-0000-00001'}],
 ])receipts.set(label,{productId,receipt});
 assert.equal((await verify(p1,'purchased-abcdefghijkl',{})).status,401);
 assert.equal((await verify(p1,'account-abcdefghijkl')).status,403);
 assert.equal((await verify(p1,'unpaid-abcdefghijkl')).status,503);
 assert.deepEqual(stored[account].ownedSkins,['default']);
 assert.equal((await verify(p1,'purchased-abcdefghijkl')).status,200);
 assert.equal((await (await verify(p1,'purchased-abcdefghijkl')).json()).alreadyGranted,true);
 assert.equal((await verify(p2,'cosmetic-abcdefghijkl')).status,200);
 assert.deepEqual(stored[account].ownedSkins,['default','violet']);
 assert.equal(stored[account].ownedAvatarCosmetics.includes(cosmetic),true);
 assert.equal(ledger.size,2);assert.equal(saves,2);
});
