'use strict';
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const TERMS_VERSION = '2026-10-31-v10';
const BOSS_SKINS = ['leviathan','kraken','aberration','angler','maw','devourer'];
const BOSS_BUNDLE_BRL = 3999;
const PAID_SKINS = {
 violet:{name:'Medusa-Coroa Violeta',nameEn:'Violet Crown Jelly',brl:199},
 phantomjelly:{name:'Medusa-Fantasma Gigante',nameEn:'Giant Phantom Jellyfish',brl:199},
 bloodmoon:{name:'Lula-Vampira Carmesim',nameEn:'Crimson Vampire Squid',brl:199},
 toxic:{name:'Anêmona Tóxica',nameEn:'Toxic Anemone',brl:199},
 butterflyray:{name:'Raia-Borboleta',nameEn:'Butterfly Ray',brl:199},
 hawksbill:{name:'Tartaruga-de-Pente',nameEn:'Hawksbill Turtle',brl:199},
 greenland:{name:'Tubarão-da-Groenlândia',nameEn:'Greenland Shark',brl:199},
 reefshark:{name:'Tubarão-branco',nameEn:'Great White Shark',brl:499},
 hammerhead:{name:'Tubarão-martelo',nameEn:'Hammerhead Shark',brl:499},
 saltcroc:{name:'Crocodilo-Marinho',nameEn:'Saltwater Crocodile',brl:499},
 blackcaiman:{name:'Jacaré-Açu',nameEn:'Black Caiman',brl:499},
 abysscroc:{name:'Tubarão-Touro Estuarino',nameEn:'Estuarine Bull Shark',brl:499},
 armoredgator:{name:'Caranguejo-Ferradura Couraçado',nameEn:'Armored Horseshoe Crab',brl:499},
 electriceellegacy:{name:'Enguia-Elétrica Abissal',nameEn:'Abyssal Electric Eel',brl:499},
 leviathan:{name:'Eco do Peixe-Remo Leviatã',nameEn:'Oarfish Leviathan Echo',brl:999},
 kraken:{name:'Eco da Lula-Kraken',nameEn:'Kraken Squid Echo',brl:999},
 aberration:{name:'Eco do Polvo-de-Anéis-Azuis',nameEn:'Blue-Ringed Octopus Echo',brl:999},
 angler:{name:'Núcleo do Peixe-Pescador',nameEn:'Anglerfish Core',brl:999},
 maw:{name:'Fragmento da Enguia-Pelícano',nameEn:'Pelican Eel Fragment',brl:999},
 devourer:{name:'Núcleo da Lula-Colossal',nameEn:'Colossal Squid Core',brl:999}
}
// The shared specimen profile defines the commercial tier for every skin.
const SkinStandard=require('./public/skin-standard.js');
const CuratedSkins=require('./public/abyssal-curated-skins.js');
const AvatarBase=require('./public/avatar-base.js');
const PAID_COSMETICS=Object.freeze(Object.fromEntries(AvatarBase.products.filter(p=>p.currency==='brl').map(p=>[p.key,{name:p.name,nameEn:p.name,brl:p.price}])));
const isAvatarProduct=id=>Object.hasOwn(PAID_COSMETICS,id);
function grantOrder(user,ids){const cosmetics=ids.filter(isAvatarProduct),skins=ids.filter(id=>!isAvatarProduct(id));user.ownedAvatarCosmetics=AvatarBase.normalizeOwned([...(user.ownedAvatarCosmetics||[]),...cosmetics]);user.ownedSkins=[...new Set(['default',...(user.ownedSkins||[]),...skins])];if(skins.length===1)user.equippedSkin=skins[0];}
function revokeOrderItem(user,id){if(isAvatarProduct(id)){user.ownedAvatarCosmetics=AvatarBase.normalizeOwned(user.ownedAvatarCosmetics).filter(x=>x!==id);user.avatarAppearance=AvatarBase.authorized(user.avatarAppearance,user.ownedAvatarCosmetics);}else{user.ownedSkins=(user.ownedSkins||[]).filter(x=>x!==id);if(!user.ownedSkins.includes(user.equippedSkin))user.equippedSkin='default';}}
const orderOwnership=user=>[...(user.ownedSkins||['default']),...AvatarBase.normalizeOwned(user.ownedAvatarCosmetics)];
const BRL_BY_TIER={brl199:199,brl499:499,brl999:999};
const legacyPaidNames={voidwing:'Manta do Nada'};
for(const profile of Object.values(SkinStandard.profiles)){
 const brl=BRL_BY_TIER[profile.tier];if(!brl||PAID_SKINS[profile.id])continue;
 const name=CuratedSkins.byId[profile.id]?.name||legacyPaidNames[profile.id]||profile.id;
 PAID_SKINS[profile.id]={name,nameEn:name,brl};
}
function calculateOrder(productId, ownedSkins, currency='brl') {
 if (String(currency).toLowerCase() !== 'brl') throw new Error('Unsupported currency');
 const code='brl';
 const toMinorUnits=brl=>brl;
 const owned=new Set(Array.isArray(ownedSkins)?ownedSkins.map(String):[]);
 if(productId==='boss_bundle'){
  const skinIds=BOSS_SKINS.filter(id=>!owned.has(id));
  const brlAmount=skinIds.length?Math.round(BOSS_BUNDLE_BRL*(skinIds.length/BOSS_SKINS.length)):0;
  return {productId:productId,skinIds:skinIds,amount:toMinorUnits(brlAmount),brlAmount,currency:code};
 }
 const product=Object.hasOwn(PAID_SKINS,productId)?PAID_SKINS[productId]:PAID_COSMETICS[productId];
 if(!product)throw new Error('Unknown product');
 const brlAmount=owned.has(productId)?0:product.brl;
 return {productId:productId,skinIds:owned.has(productId)?[]:[productId],amount:toMinorUnits(brlAmount),brlAmount,currency:code};
}
function verifyStripeSignature(rawBody,header,secret,nowSeconds) {
 if(!Buffer.isBuffer(rawBody)||!header||!secret)return false;
 const parts=String(header).split(',').map(x=>x.trim());
 const timestamp=Number((parts.find(x=>x.startsWith('t='))||'').slice(2));
 const signatures=parts.filter(x=>x.startsWith('v1=')).map(x=>x.slice(3));
 const now=Number.isFinite(nowSeconds)?nowSeconds:Math.floor(Date.now()/1000);
 if(!Number.isFinite(timestamp)||Math.abs(now-timestamp)>300||!signatures.length)return false;
 const expected=crypto.createHmac('sha256',secret).update(String(timestamp)+'.').update(rawBody).digest('hex');
 return signatures.some(sig=>{if(!/^[a-f0-9]{64}$/i.test(sig))return false;const a=Buffer.from(expected,'hex'),b=Buffer.from(sig,'hex');return a.length===b.length&&crypto.timingSafeEqual(a,b);});
}
function tokenUser(users,token) {
 if(!token||!/^[a-f0-9]{64}$/i.test(token))return null;
 const digest=crypto.createHash('sha256').update(token).digest('hex');
 for(const [key,user] of Object.entries(users||{})){
  if((Array.isArray(user.sessionTokens)?user.sessionTokens:[]).some(x=>x&&Number(x.expiresAt)>Date.now()&&x.hash===digest))return {key,user};
 }
 return null;
}
function hasPurchaseResponsibilityAcceptance(user) {
 return Boolean(user&&user.purchaseResponsibilityAcceptedVersion===TERMS_VERSION&&user.purchaseResponsibilityAcceptedAt);
}
function checkoutPublicOrigin(env=process.env) {
 const configured=String(env.PUBLIC_BASE_URL||'https://abyssal-ej5j.onrender.com').trim();
 try { const url=new URL(configured); if(url.protocol==='https:'&&!url.username&&!url.password)return url.origin; } catch {}
 return null;
}
function liveSalesReady(pool,env=process.env) {
 const key=String(env.STRIPE_SECRET_KEY||'').trim();
 const match=/^(?:sk|rk)_(test|live)_[A-Za-z0-9]+$/.exec(key);
 const webhook=String(env.STRIPE_WEBHOOK_SECRET||'').trim();
 if(env.STRIPE_CHECKOUT_ENABLED==='false'||!match||!/^whsec_\S+$/.test(webhook)||!checkoutPublicOrigin(env))return false;
 // Never charge real money if checkout can only save orders in local files or
 // if the return URL would fall back to the previous hosting provider.
 return match[1]!=='live'||Boolean(pool&&String(env.PUBLIC_BASE_URL||'').trim());
}

const PLAY_PACKAGE='com.esaneto.abyssal';
const PLAY_PRODUCTS=require('./docs/google-play/products.json').products;
const PLAY_BY_ID=new Map(PLAY_PRODUCTS.map(p=>[p.productId,p]));
const PLAY_BY_GAME=new Map(PLAY_PRODUCTS.map(p=>[p.gameId,p]));
const PLAY_TEST_MESSAGE='Em fase de testes';
function playServiceCredentials(){
 try{
  const raw=process.env.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON;
  if(!raw)return null;
  const data=JSON.parse(raw);
  return data.client_email&&data.private_key?data:null;
 }catch{return null;}
}
const jwtBase64=value=>Buffer.from(typeof value==='string'?value:JSON.stringify(value)).toString('base64url');
let playAuth={value:null,until:0};
async function playGoogleAccessToken(){
 const credentials=playServiceCredentials();
 if(!credentials)throw Error('play_credentials_unavailable');
 if(playAuth.value&&Date.now()<playAuth.until-120000)return playAuth.value;
 const now=Math.floor(Date.now()/1000),header={alg:'RS256',typ:'JWT'},claims={
  iss:credentials.client_email,
  scope:'https://www.googleapis.com/auth/androidpublisher',
  aud:'https://oauth2.googleapis.com/token',iat:now,exp:now+3600
 };
 const unsigned=jwtBase64(header)+'.'+jwtBase64(claims);
 const signature=crypto.sign('RSA-SHA256',Buffer.from(unsigned),credentials.private_key).toString('base64url');
 const body=new URLSearchParams({grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer',assertion:unsigned+'.'+signature});
 const response=await fetch('https://oauth2.googleapis.com/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body,signal:AbortSignal.timeout(12000)});
 if(!response.ok)throw Error('play_auth_failed');
 const result=await response.json();
 if(!result.access_token)throw Error('play_auth_missing_token');
 playAuth={value:result.access_token,until:Date.now()+Math.min(3600,Number(result.expires_in)||3600)*1000};
 return playAuth.value;
}
async function playVerifyPurchase(productId,token){
 const access=await playGoogleAccessToken();
 const url='https://androidpublisher.googleapis.com/androidpublisher/v3/applications/'+PLAY_PACKAGE+'/purchases/products/'+encodeURIComponent(productId)+'/tokens/'+encodeURIComponent(token);
 const response=await fetch(url,{headers:{Authorization:'Bearer '+access},signal:AbortSignal.timeout(15000)});
 if(!response.ok)throw Error('play_purchase_verification_failed_'+response.status);
 const result=await response.json();
 if(Number(result.purchaseState)!==0||result.purchaseType===2)throw Error('play_purchase_not_paid');
 if(!result.orderId||!String(result.orderId).startsWith('GPA.'))throw Error('play_order_missing');
 return result;
}
function registerPlayBillingRoutes(app,getUsers,getPool,saveUsers,jsonParser){
 let schemaPromise;
 async function schema(){
  if(!getPool())throw Error('play_database_unavailable');
  if(!schemaPromise)schemaPromise=getPool().query('CREATE TABLE IF NOT EXISTS abyssal_play_purchases (purchase_token TEXT PRIMARY KEY, order_id TEXT NOT NULL, product_id TEXT NOT NULL, user_key TEXT NOT NULL, verified_at TIMESTAMPTZ NOT NULL DEFAULT NOW());');
  try{await schemaPromise;}catch(error){schemaPromise=null;throw error;}
 }
 app.get('/api/payments/play/catalog',(_req,res)=>{
  res.json({ok:true,ready:Boolean(playServiceCredentials()&&getPool()),testMessage:PLAY_TEST_MESSAGE,
   products:PLAY_PRODUCTS.map(p=>({productId:p.productId,gameId:p.gameId}))});
 });
 app.get('/api/payments/play/account',(req,res)=>{
  const auth=String(req.headers.authorization||''),token=auth.startsWith('Bearer ')?auth.slice(7):'';
  const account=tokenUser(getUsers(),token);
  if(!account)return res.status(401).json({ok:false,message:'Entre na sua conta para comprar.'});
  res.json({ok:true,obfuscatedAccountId:crypto.createHash('sha256').update(account.key).digest('hex')});
 });
 app.post('/api/payments/play/verify',jsonParser,async(req,res)=>{
  const auth=String(req.headers.authorization||''),token=auth.startsWith('Bearer ')?auth.slice(7):'';
  const account=tokenUser(getUsers(),token);
  if(!account)return res.status(401).json({ok:false,message:'Entre na sua conta para comprar.'});
  const productId=String(req.body?.productId||''),purchaseToken=String(req.body?.purchaseToken||'');
  const product=PLAY_BY_ID.get(productId);
  if(!product||!product.gameId||product.type!=='non_consumable'||purchaseToken.length<16||purchaseToken.length>4096)
   return res.status(400).json({ok:false,message:'Compra inválida.'});
  if(!playServiceCredentials()||!getPool())return res.status(503).json({ok:false,message:PLAY_TEST_MESSAGE});
  try{
   await schema();
   const receipt=await playVerifyPurchase(productId,purchaseToken);
   const expectedAccount=crypto.createHash('sha256').update(account.key).digest('hex');
   if(receipt.obfuscatedExternalAccountId!==expectedAccount)return res.status(403).json({ok:false,message:'Compra vinculada a outra conta.'});
   const pool=getPool(),client=await pool.connect();
   try{
    await client.query('BEGIN');
    const previous=await client.query('SELECT user_key,product_id FROM abyssal_play_purchases WHERE purchase_token=$1 FOR UPDATE',[purchaseToken]);
    if(previous.rowCount){
     await client.query('COMMIT');
     if(previous.rows[0].user_key!==account.key||previous.rows[0].product_id!==productId)
      return res.status(409).json({ok:false,message:'Compra vinculada a outra conta.'});
     return res.json({ok:true,alreadyGranted:true,message:'Compra restaurada.'});
    }
    const state=await client.query("SELECT state_value FROM abyssal_state WHERE state_key='users' FOR UPDATE");
    const stored=state.rows[0]?.state_value||{},user=stored[account.key];
    if(!user){await client.query('ROLLBACK');return res.status(401).json({ok:false,message:'Conta não encontrada.'});}
    const existing=PLAY_BY_GAME.get(product.gameId);
    if(!existing||existing.productId!==productId){await client.query('ROLLBACK');return res.status(400).json({ok:false,message:'Produto não cadastrado.'});}
    grantOrder(user,[product.gameId]);
    user.purchaseTitles||={storeSupporter:false,bossAbyssal:false};
    user.purchaseTitles.storeSupporter=true;
    await client.query('INSERT INTO abyssal_play_purchases(purchase_token,order_id,product_id,user_key) VALUES($1,$2,$3,$4)',[purchaseToken,receipt.orderId,productId,account.key]);
    await client.query("UPDATE abyssal_state SET state_value=$1::jsonb,updated_at=NOW() WHERE state_key='users'",[JSON.stringify(stored)]);
    await client.query('COMMIT');
    Object.assign(getUsers(),stored);
    saveUsers();
    return res.json({ok:true,message:'Compra confirmada. Item liberado na sua conta.'});
   }catch(error){await client.query('ROLLBACK').catch(()=>{});throw error;}finally{client.release();}
  }catch(error){
   console.warn('[play-billing] Verification unavailable:',error.message);
   return res.status(503).json({ok:false,message:PLAY_TEST_MESSAGE});
  }
 });
}

function registerPaymentRoutes(options) {
 const app=options.app,getUsers=options.getUsers,getPool=options.getPool,saveUsers=options.saveUsers;
 const dataDir=options.dataDir||path.resolve(__dirname,'data');
 const localOrdersFile=path.join(dataDir,'payment_orders.json');
 const localEventsFile=path.join(dataDir,'stripe_events.json');
 function readLocalStore(file,fallback){try{return JSON.parse(fs.readFileSync(file,'utf8'));}catch{return fallback;}}
 function writeLocalStore(file,data){try{fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,JSON.stringify(data,null,2));}catch(err){console.warn('[payments] Erro ao salvar arquivo local:',err.message);}}
 let localOrders=readLocalStore(localOrdersFile,{});
 let localEvents=readLocalStore(localEventsFile,[]);
 const express=require('express');
 const jsonParser=typeof express.json==='function'?express.json({limit:'10kb'}):(_req,_res,next)=>next?.();
 const rawParser=typeof express.raw==='function'?express.raw({type:'application/json',limit:'1mb'}):(_req,_res,next)=>next?.();
 registerPlayBillingRoutes(app,getUsers,getPool,saveUsers,jsonParser);
 let schemaPromise=null;
 async function ensureSchema(){
  const pool=getPool();if(!pool)return;
  if(!schemaPromise)schemaPromise=pool.query(
   'CREATE TABLE IF NOT EXISTS abyssal_payment_orders(order_id TEXT PRIMARY KEY,checkout_session_id TEXT UNIQUE,user_key TEXT NOT NULL,product_id TEXT NOT NULL,skin_ids JSONB NOT NULL,prior_owned JSONB NOT NULL,amount INTEGER NOT NULL,currency TEXT NOT NULL,status TEXT NOT NULL DEFAULT '+ "'pending'"+ ',payment_intent_id TEXT,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW());'+
   'CREATE TABLE IF NOT EXISTS abyssal_stripe_events(event_id TEXT PRIMARY KEY,event_type TEXT NOT NULL,received_at TIMESTAMPTZ NOT NULL DEFAULT NOW());'+
   'CREATE INDEX IF NOT EXISTS abyssal_payment_orders_user_status_idx ON abyssal_payment_orders(user_key,status,created_at);'+
   'CREATE INDEX IF NOT EXISTS abyssal_payment_orders_intent_idx ON abyssal_payment_orders(payment_intent_id);'
  );
  try{await schemaPromise;}catch(e){schemaPromise=null;throw e;}
 }
 app.post('/api/legal/accept',jsonParser,(req,res)=>{
  const auth=String(req.headers.authorization||''),token=auth.startsWith('Bearer ')?auth.slice(7):'';
  const account=tokenUser(getUsers(),token);
  if(!account)return res.status(401).json({ok:false,message:'Entre na sua conta para registrar o aceite.'});
  if(req.body?.termsVersion!==TERMS_VERSION||req.body?.privacyVersion!==TERMS_VERSION||req.body?.termsAccepted!==true||req.body?.privacyAccepted!==true||req.body?.purchaseResponsibilityAccepted!==true)return res.status(400).json({ok:false,message:'Confirme a declaração de responsabilidade e aceite os documentos atuais.'});
  account.user.termsAcceptedVersion=TERMS_VERSION;
  account.user.privacyAcceptedVersion=TERMS_VERSION;
  account.user.purchaseResponsibilityAcceptedVersion=TERMS_VERSION;
  account.user.purchaseResponsibilityAcceptedAt=new Date().toISOString();
  account.user.legalAcceptedAt=new Date().toISOString();
  saveUsers();
  res.json({ok:true,termsVersion:TERMS_VERSION});
 });
 
 app.get('/api/payments/order-status/:orderId', async (req, res) => {
  try {
   await ensureSchema();
   const pool = getPool(), orderId = String(req.params.orderId || '');
   if (pool) {
    const found = await pool.query('SELECT status, skin_ids, user_key FROM abyssal_payment_orders WHERE order_id=$1', [orderId]);
    if (!found.rowCount) return res.status(404).json({ ok: false, message: 'Pedido não encontrado.' });
    const order = found.rows[0];
    return res.json({ ok: true, status: order.status, skinIds: order.skin_ids });
   } else {
    const order = localOrders[orderId];
    if (!order) return res.status(404).json({ ok: false, message: 'Pedido não encontrado.' });
    return res.json({ ok: true, status: order.status, skinIds: order.skinIds });
   }
  } catch (err) {
   res.status(500).json({ ok: false, message: err.message });
  }
 });

 app.get('/api/payments/catalog',(_req,res)=>{res.json({currency:{brl:'BRL'},rates:{brl:1},testOnly:[],predatorySkins:['saltcroc','blackcaiman','reefshark','hammerhead','abysscroc','armoredgator'],bossBundle:{skins:BOSS_SKINS,brl:BOSS_BUNDLE_BRL},liveEnabled:liveSalesReady(getPool())});});
 app.post('/api/payments/checkout',jsonParser,async(req,res)=>{
  try{
   const secret=String(process.env.STRIPE_SECRET_KEY||'').trim();
   const publicOrigin=checkoutPublicOrigin();
   if(!liveSalesReady(getPool())||!publicOrigin)return res.status(503).json({ok:false,message:'Pagamentos temporariamente indisponíveis.'});
   const auth=String(req.headers.authorization||''),token=auth.startsWith('Bearer ')?auth.slice(7):'';
   const account=tokenUser(getUsers(),token);
   if(!account)return res.status(401).json({ok:false,message:'Entre na sua conta para comprar.'});
   const currency='brl';
   const reqProductId = String(req.body&&req.body.productId||'');
   if (!reqProductId) return res.status(400).json({ok:false,message:'Produto não informado.'});
   if(reqProductId!=='boss_bundle'&&!Object.hasOwn(PAID_SKINS,reqProductId)&&!isAvatarProduct(reqProductId))return res.status(400).json({ok:false,message:'Produto indisponível para compra.'});
   const order=calculateOrder(reqProductId,orderOwnership(account.user),'brl');
   if(!order.skinIds.length||!order.amount)return res.status(409).json({ok:false,message:'Você já possui este conteúdo.'});
   await ensureSchema();
   const pool=getPool(),orderId=crypto.randomUUID();
   if(pool){
    const client=await pool.connect();let clientReleased=false;
    try{
     await client.query('BEGIN');
     await client.query('SELECT pg_advisory_xact_lock(hashtext($1))',[account.key]);
     const pending=await client.query("SELECT order_id,checkout_session_id,product_id,currency FROM abyssal_payment_orders WHERE user_key=$1 AND status='pending' AND created_at>NOW()-INTERVAL '45 minutes' ORDER BY created_at DESC LIMIT 1",[account.key]);
     if(pending.rowCount){
      await client.query('ROLLBACK');client.release();clientReleased=true;
      const previous=pending.rows[0];
      if(!previous.checkout_session_id)return res.status(409).json({ok:false,message:'Seu checkout anterior ainda está sendo preparado. Aguarde alguns segundos e tente novamente.'});
      const stripeHeaders={Authorization:'Bearer '+secret};
      const existingResponse=await fetch('https://api.stripe.com/v1/checkout/sessions/'+encodeURIComponent(previous.checkout_session_id),{headers:stripeHeaders});
      const existing=await existingResponse.json();
      if(existingResponse.ok&&existing.status==='open'&&existing.url&&previous.product_id===order.productId&&previous.currency===currency)return res.json({ok:true,url:existing.url,orderId:previous.order_id,reused:true});
      if(existingResponse.ok&&existing.status==='open'&&(previous.product_id!==order.productId||previous.currency!==currency)){
       const expireResponse=await fetch('https://api.stripe.com/v1/checkout/sessions/'+encodeURIComponent(previous.checkout_session_id)+'/expire',{method:'POST',headers:stripeHeaders});
       const expired=await expireResponse.json();
       if(!expireResponse.ok||expired.status!=='expired')return res.status(409).json({ok:false,message:'Você já tem outro checkout aberto. Reabra-o antes de escolher outro produto.'});
       await pool.query("UPDATE abyssal_payment_orders SET status='expired',updated_at=NOW() WHERE order_id=$1 AND status='pending'",[previous.order_id]);
       return res.status(409).json({ok:false,message:'O checkout anterior foi encerrado com segurança. Clique novamente para abrir o pagamento escolhido.'});
      }
      if(existingResponse.ok&&existing.status==='expired'){
       await pool.query("UPDATE abyssal_payment_orders SET status='expired',updated_at=NOW() WHERE order_id=$1 AND status='pending'",[previous.order_id]);
       return res.status(409).json({ok:false,message:'O checkout anterior expirou. Clique novamente para iniciar um novo pagamento.'});
      }
      if(existingResponse.ok&&existing.status==='complete')return res.status(409).json({ok:false,message:existing.payment_status==='paid'?'O pagamento já foi recebido e está sendo confirmado. Aguarde a entrega antes de tentar novamente.':'Este checkout já foi concluído. Atualize a loja e verifique o pedido antes de tentar novamente.'});
      console.error('[payments] Could not safely recover previous checkout:',existing.error&&existing.error.type||existingResponse.status);
      return res.status(409).json({ok:false,message:'Não foi possível confirmar o estado do checkout anterior. Tente novamente em alguns instantes.'});
     }
     const prior=order.skinIds.filter(id=>orderOwnership(account.user).includes(id));
     await client.query('INSERT INTO abyssal_payment_orders(order_id,user_key,product_id,skin_ids,prior_owned,amount,currency,status) VALUES($1,$2,$3,$4::jsonb,$5::jsonb,$6,$7,$8)',[orderId,account.key,order.productId,JSON.stringify(order.skinIds),JSON.stringify(prior),order.amount,currency,'pending']);
     await client.query('COMMIT');
    }catch(e){await client.query('ROLLBACK').catch(()=>{});throw e;}finally{if(!clientReleased)client.release();}
   } else {
    // Armazenamento local efêmero quando DATABASE_URL não está configurada
    const now=Date.now();
    const existingPending=Object.values(localOrders).find(o=>o.userKey===account.key&&o.status==='pending'&&(now-new Date(o.createdAt).getTime())<45*60*1000);
    if(existingPending){
     const stripeHeaders={Authorization:'Bearer '+secret};
     const existingResponse=await fetch('https://api.stripe.com/v1/checkout/sessions/'+encodeURIComponent(existingPending.checkoutSessionId),{headers:stripeHeaders});
     const existing=await existingResponse.json();
     if(existingResponse.ok&&existing.status==='open'&&existing.url&&existingPending.productId===order.productId&&existingPending.currency===currency)return res.json({ok:true,url:existing.url,orderId:existingPending.orderId,reused:true});
     if(existingResponse.ok&&existing.status==='open'&&(existingPending.productId!==order.productId||existingPending.currency!==currency)){
      await fetch('https://api.stripe.com/v1/checkout/sessions/'+encodeURIComponent(existingPending.checkoutSessionId)+'/expire',{method:'POST',headers:stripeHeaders});
      existingPending.status='expired';writeLocalStore(localOrdersFile,localOrders);
      return res.status(409).json({ok:false,message:'O checkout anterior foi encerrado com segurança. Clique novamente para abrir o pagamento escolhido.'});
     }
     if(existingResponse.ok&&existing.status==='expired'){existingPending.status='expired';writeLocalStore(localOrdersFile,localOrders);}
    }
    const prior=order.skinIds.filter(id=>orderOwnership(account.user).includes(id));
    localOrders[orderId]={orderId,userKey:account.key,productId:order.productId,skinIds:order.skinIds,priorOwned:prior,amount:order.amount,currency,status:'pending',createdAt:new Date().toISOString()};
    writeLocalStore(localOrdersFile,localOrders);
   }
   const english=String(req.body?.language||'pt').toLowerCase()==='en',product=PAID_SKINS[order.productId]||PAID_COSMETICS[order.productId];
   const productName=order.productId==='boss_bundle'?(english?'Abyss Boss Collection':'Coleção dos Bosses'):(english?product.nameEn:product.name);
   const form=new URLSearchParams();
   // Hosted Checkout is the default across Stripe API versions; omit renamed ui_mode enum.
   form.set('mode','payment');
   form.set('billing_address_collection','auto');
   form.set('phone_number_collection[enabled]','false');
   form.set('automatic_tax[enabled]','false');
   form.set('allow_promotion_codes','false');
   form.set('submit_type','auto');
   form.set('expires_at',String(Math.floor(Date.now()/1000)+45*60));
   form.set('success_url',publicOrigin+'/?payment=success&session_id={CHECKOUT_SESSION_ID}');
   form.set('cancel_url',publicOrigin+'/?payment=cancelled');
   form.set('client_reference_id',account.key);form.set('locale',english?'en':'pt-BR');
   form.set('line_items[0][quantity]','1');
   form.set('line_items[0][price_data][currency]',currency);
   form.set('line_items[0][price_data][unit_amount]',String(order.amount));
   form.set('line_items[0][price_data][product_data][name]',productName);
   form.set('line_items[0][price_data][product_data][description]',order.productId==='boss_bundle'?String(order.skinIds.length)+' '+(english?'remaining boss skins with gameplay abilities':'skins de boss restantes com habilidades de jogo'):(isAvatarProduct(order.productId)?(english?'Permanent visual cosmetic; no gameplay advantage':'Cosmético visual permanente, sem vantagem de combate'):(english?'Premium skin with gameplay abilities':'Skin premium com habilidades de jogo')));
   form.set('metadata[order_id]',orderId);form.set('metadata[user_key]',account.key);form.set('metadata[product_id]',order.productId);form.set('metadata[skin_ids]',order.skinIds.join(','));
   form.set('payment_intent_data[metadata][order_id]',orderId);form.set('payment_intent_data[metadata][user_key]',account.key);
   let response,session;
   try{response=await fetch('https://api.stripe.com/v1/checkout/sessions',{method:'POST',headers:{Authorization:'Bearer '+secret,'Content-Type':'application/x-www-form-urlencoded','Idempotency-Key':orderId},body:form,signal:AbortSignal.timeout(20000)});session=await response.json();}
   catch(error){console.error('[payments] Stripe connection error:',error.message);return res.status(503).json({ok:false,message:'Não foi possível confirmar a criação do checkout. Tente novamente em instantes.'});}
   if(!response.ok||!session.url){
    if(pool)await pool.query("UPDATE abyssal_payment_orders SET status='failed',updated_at=NOW() WHERE order_id=$1",[orderId]);
    else if(localOrders[orderId]){localOrders[orderId].status='failed';writeLocalStore(localOrdersFile,localOrders);}
    console.error('[payments] Stripe API error status:',response.status,'type:',session.error&&session.error.type,'code:',session.error&&session.error.code,'param:',session.error&&session.error.param,'msg:',session.error&&session.error.message);
    return res.status(502).json({ok:false,message:session?.error?.message||'Não foi possível iniciar o pagamento com a Stripe.'});
   }
   if(pool)await pool.query('UPDATE abyssal_payment_orders SET checkout_session_id=$2,updated_at=NOW() WHERE order_id=$1',[orderId,session.id]);
   else if(localOrders[orderId]){localOrders[orderId].checkoutSessionId=session.id;writeLocalStore(localOrdersFile,localOrders);}
   res.json({ok:true,url:session.url,orderId:orderId});
  }catch(error){console.error('[payments] Checkout error:',error.message);res.status(500).json({ok:false,message:error.message||'Erro ao iniciar o checkout.'});}
 });
 app.post('/api/payments/webhook',rawParser,async(req,res)=>{
  try{
   const secret=String(process.env.STRIPE_WEBHOOK_SECRET||'').trim();
   if(!secret||!verifyStripeSignature(req.body,req.headers['stripe-signature'],secret))return res.status(400).send('Invalid Stripe signature');
   const event=JSON.parse(req.body.toString('utf8'));
   if(Boolean(event.livemode)!==/^(sk|rk)_live_/.test(String(process.env.STRIPE_SECRET_KEY||'')))return res.status(400).send('Stripe mode mismatch');
   await ensureSchema();
   const pool=getPool();let usersChanged=false;
   if(pool){
    const client=await pool.connect();
    try{
     await client.query('BEGIN');
     const inserted=await client.query('INSERT INTO abyssal_stripe_events(event_id,event_type) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING event_id',[event.id,event.type]);
     if(!inserted.rowCount){await client.query('COMMIT');return res.json({received:true,duplicate:true});}
     const session=event.data&&event.data.object;
     if((event.type==='checkout.session.completed'||event.type==='checkout.session.async_payment_succeeded')&&session&&session.payment_status==='paid'){
      const orderId=String(session.metadata&&session.metadata.order_id||'');
      const found=await client.query('SELECT * FROM abyssal_payment_orders WHERE order_id=$1 FOR UPDATE',[orderId]),order=found.rows[0];
      const paidCurrency=String(session.currency||'').toLowerCase();
      const sessionSkins=String(session.metadata?.skin_ids||'').split(',').filter(Boolean).sort();
      const expectedSkins=(Array.isArray(order?.skin_ids)?order.skin_ids:[]).slice().sort();
      const sessionPaymentIntent=typeof session.payment_intent==='string'?session.payment_intent:session.payment_intent?.id||null;
      const orderMatches=order&&Boolean(session.livemode)===/^(sk|rk)_live_/.test(String(process.env.STRIPE_SECRET_KEY||''))&&order.checkout_session_id===session.id&&session.mode==='payment'&&session.payment_status==='paid'&&Number(session.amount_total)===Number(order.amount)&&paidCurrency===order.currency&&session.client_reference_id===order.user_key&&session.metadata?.user_key===order.user_key&&session.metadata?.product_id===order.product_id&&sessionSkins.length===expectedSkins.length&&sessionSkins.every((id,index)=>id===expectedSkins[index]);
      if(orderMatches&&order.status!=='paid'&&order.status!=='refunded'){
       const state=await client.query("SELECT state_value FROM abyssal_state WHERE state_key='users' FOR UPDATE"),stored=state.rows[0]&&state.rows[0].state_value||{},user=stored[order.user_key];
       if(user){
        const skins=Array.isArray(order.skin_ids)?order.skin_ids:[];
        grantOrder(user,skins);
        user.purchaseTitles ||= {storeSupporter:false,bossAbyssal:false};
        user.purchaseTitles.storeSupporter=true;
        if(order.product_id==='boss_bundle'&&skins.length>0)user.purchaseTitles.bossAbyssal=true;
        
        await client.query("UPDATE abyssal_state SET state_value=$1::jsonb,updated_at=NOW() WHERE state_key='users'",[JSON.stringify(stored)]);
        await client.query("UPDATE abyssal_payment_orders SET status='paid',payment_intent_id=$2,updated_at=NOW() WHERE order_id=$1",[orderId,sessionPaymentIntent]);
        Object.assign(getUsers(),stored);usersChanged=true;
       }else await client.query("UPDATE abyssal_payment_orders SET status='orphaned',updated_at=NOW() WHERE order_id=$1",[orderId]);
      }else if(!orderMatches){
       console.warn('[payments] Ignoring checkout event without a matching stored order:',event.id);
       await client.query('COMMIT');
       return res.json({received:true,ignored:true,reason:'order_not_matched'});
      }
     }else if(event.type==='checkout.session.async_payment_failed'||event.type==='checkout.session.expired'){
      const orderId=String(session&&session.metadata&&session.metadata.order_id||'');
      await client.query("UPDATE abyssal_payment_orders SET status=$2,updated_at=NOW() WHERE order_id=$1 AND status='pending'",[orderId,event.type==='checkout.session.expired'?'expired':'failed']);
     }else if(event.type==='charge.refunded'){
      const charge=session||{},pi=typeof charge.payment_intent==='string'?charge.payment_intent:charge.payment_intent&&charge.payment_intent.id;
      if(pi&&Number(charge.amount_refunded)>=Number(charge.amount)){
       const found=await client.query("SELECT * FROM abyssal_payment_orders WHERE payment_intent_id=$1 AND status='paid' FOR UPDATE",[pi]);
       for(const order of found.rows){
        const state=await client.query("SELECT state_value FROM abyssal_state WHERE state_key='users' FOR UPDATE"),stored=state.rows[0]&&state.rows[0].state_value||{},user=stored[order.user_key];
        if(user){
         const skins=Array.isArray(order.skin_ids)?order.skin_ids:[],prior=new Set(Array.isArray(order.prior_owned)?order.prior_owned:[]);
         for(const id of skins){if(prior.has(id))continue;const other=await client.query("SELECT 1 FROM abyssal_payment_orders WHERE user_key=$1 AND order_id<>$2 AND status='paid' AND skin_ids @> $3::jsonb LIMIT 1",[order.user_key,order.order_id,JSON.stringify([id])]);if(!other.rowCount)revokeOrderItem(user,id);}
         if(!user.ownedSkins.includes(user.equippedSkin))user.equippedSkin='default';
         await client.query("UPDATE abyssal_state SET state_value=$1::jsonb,updated_at=NOW() WHERE state_key='users'",[JSON.stringify(stored)]);Object.assign(getUsers(),stored);usersChanged=true;
        }
        await client.query("UPDATE abyssal_payment_orders SET status='refunded',updated_at=NOW() WHERE order_id=$1",[order.order_id]);
       }
      }
     }
     await client.query('COMMIT');
    }catch(e){await client.query('ROLLBACK').catch(()=>{});throw e;}finally{client.release();}
   } else {
    // Webhook local quando PostgreSQL não está conectado
    if(localEvents.includes(event.id))return res.json({received:true,duplicate:true});
    localEvents.push(event.id);
    writeLocalStore(localEventsFile,localEvents);
    const session=event.data&&event.data.object;
    if((event.type==='checkout.session.completed'||event.type==='checkout.session.async_payment_succeeded')&&session&&session.payment_status==='paid'){
     const orderId=String(session.metadata&&session.metadata.order_id||'');
     const order=localOrders[orderId];
     if(order&&order.status!=='paid'&&order.status!=='refunded'&&order.checkoutSessionId===session.id&&session.mode==='payment'&&Number(session.amount_total)===Number(order.amount)&&String(session.currency||'').toLowerCase()===order.currency&&session.client_reference_id===order.userKey&&session.metadata?.user_key===order.userKey&&session.metadata?.product_id===order.productId&&String(session.metadata?.skin_ids||'').split(',').filter(Boolean).sort().join(',')===(order.skinIds||[]).slice().sort().join(',')){
      const allUsers=getUsers();
      const user=allUsers[order.userKey];
      if(user){
       const skins=Array.isArray(order.skinIds)?order.skinIds:[];
       grantOrder(user,skins);
       user.purchaseTitles ||= {storeSupporter:false,bossAbyssal:false};
       user.purchaseTitles.storeSupporter=true;
       if(order.productId==='boss_bundle'&&skins.length>0)user.purchaseTitles.bossAbyssal=true;
       
       order.status='paid';
       order.paymentIntentId=typeof session.payment_intent==='string'?session.payment_intent:session.payment_intent?.id||null;
       writeLocalStore(localOrdersFile,localOrders);
       usersChanged=true;
      }
     }
    } else if(event.type==='charge.refunded'){
     const pi=typeof session?.payment_intent==='string'?session.payment_intent:session?.payment_intent?.id;if(pi&&Number(session.amount_refunded)>=Number(session.amount)){for(const order of Object.values(localOrders)){if(order.paymentIntentId!==pi||order.status!=='paid')continue;const user=getUsers()[order.userKey];if(user){for(const id of order.skinIds||[]){if((order.priorOwned||[]).includes(id)||Object.values(localOrders).some(o=>o!==order&&o.userKey===order.userKey&&o.status==='paid'&&(o.skinIds||[]).includes(id)))continue;revokeOrderItem(user,id);}usersChanged=true;}order.status='refunded';}writeLocalStore(localOrdersFile,localOrders);}
    } else if(event.type==='checkout.session.async_payment_failed'||event.type==='checkout.session.expired'){
     const orderId=String(session&&session.metadata&&session.metadata.order_id||'');
     if(localOrders[orderId]){localOrders[orderId].status=event.type==='checkout.session.expired'?'expired':'failed';writeLocalStore(localOrdersFile,localOrders);}
    }
   }
   if(usersChanged)saveUsers();
   res.json({received:true});
  }catch(error){console.error('[payments] Webhook failed:',error.message);res.status(500).send('Webhook processing failed');}
 });
}
module.exports={registerPaymentRoutes,calculateOrder,verifyStripeSignature,liveSalesReady,hasPurchaseResponsibilityAcceptance,TERMS_VERSION,BOSS_SKINS,BOSS_BUNDLE_BRL,PAID_SKINS,PAID_COSMETICS,grantOrder,revokeOrderItem};
