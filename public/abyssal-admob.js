(function(root){
 'use strict';
 const isAndroid=()=>root.Capacitor?.getPlatform?.()==='android';
 if(!isAndroid())return;
 const bridge=()=>root.Capacitor?.Plugins?.AbyssalAdMob;
 let active=false,nativeStatus=null;
 const pending=new Map();
 // Until teen-specific native consent/ad request configuration is validated, only adults may request ads.
 const adultEligible=()=>{try{return root.AbyssalAgeBand==='adult'||(!root.AbyssalAgeBand&&JSON.parse(localStorage.getItem('abyssalAgeProfile')||'null')?.band==='adult');}catch{return false;}};
 const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
 function refreshPrivacy(status){
  const button=document.getElementById('adPrivacyOptionsBtn');
  if(button)button.hidden=!status?.privacyRequired;
 }
 function prepare(){
  if(!adultEligible()||!bridge()?.initialize||navigator.onLine===false)return;
  bridge().initialize().then(status=>{nativeStatus=status;refreshPrivacy(status);}).catch(()=>{});
 }
 async function confirmReward(online,placement,record,options,finish){
  const stopAt=Math.min(record.expiresAt,Date.now()+45000);
  while(Date.now()<stopAt){
   if(online?.getAccount?.()?.nickname!==record.owner){finish('notReady');return;}
   let checked=null;
   try{checked=await online.adMobRequest('admob-status',{ticket:record.ticket});}catch{}
   if(checked?.ok&&checked.verified){
    if(online?.getAccount?.()?.nickname!==record.owner){finish('notReady');return;}
    options.adViewed?.(record.ticket);finish('viewed');return;
   }
   if(checked?.terminal){pending.delete(placement);finish('notReady');return;}
   await pause(1500);
  }
  finish('verificationPending');
 }
 root.adBreak=function(options={}){
  const finish=status=>options.adBreakDone?.({breakStatus:status});
  if(!adultEligible()||options.type!=='reward'||active||!bridge()?.showRewarded||navigator.onLine===false){finish('notReady');return;}
  let started=false;
  const show=async()=>{
   if(started||active)return;started=true;active=true;
   let ticket='',earned=false,adStarted=false;
   const online=root.AbyssalOnline,placement=String(options.name||''),owner=online?.getAccount?.()?.nickname;
   try{
    const remembered=pending.get(placement);
    if(remembered?.owner===owner&&remembered.expiresAt>Date.now()){
     await confirmReward(online,placement,remembered,options,finish);return;
    }
    if(remembered)pending.delete(placement);
    const status=nativeStatus||await bridge().initialize();nativeStatus=status;
    if(!status?.configured){finish('notConfigured');return;}
    if(!status.testMode){
     if(!owner){finish('loginRequired');return;}
     const issued=await online?.adMobRequest?.('admob-ticket',{placement});
     if(!issued?.ok||!issued.ticket){finish('notReady');return;}
     ticket=issued.ticket;
    }
    adStarted=true;options.beforeAd?.();
    const result=await bridge().showRewarded({placement,ticket});
    earned=Boolean(result?.earned);
    adStarted=false;options.afterAd?.();
    if(result?.testMode||status.testMode){finish('testAd');return;}
    if(earned&&ticket){
     const record={ticket,owner,expiresAt:Date.now()+9*60*1000};
     pending.set(placement,record);
     await confirmReward(online,placement,record,options,finish);return;
    }
    if(result)options.adDismissed?.();
    finish(result?'dismissed':'notReady');
   }catch(error){console.warn('[AdMob]',error?.message||error);finish('notReady');}
   finally{if(ticket&&!earned)online?.cancelAdMobTicket?.(ticket);active=false;if(adStarted)options.afterAd?.();}
  };
  if(typeof options.beforeReward==='function')options.beforeReward(show);else finish('notReady');
 };
 function bind(){
  const button=document.getElementById('adPrivacyOptionsBtn');
  button?.addEventListener('click',()=>bridge()?.showPrivacyOptions?.().then(refreshPrivacy).catch(console.warn));
  prepare();
 }
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',bind,{once:true});else bind();
 root.addEventListener('online',prepare);
 root.addEventListener('abyssal-wheel-result',e=>{if(e.detail?.ok)pending.delete('abyssal-wheel');});
 root.addEventListener('abyssal-revive-result',e=>{if(e.detail?.ok)pending.delete('abyssal-revive');});
 root.addEventListener('abyssal-admob-solo-claimed',()=>pending.delete('abyssal-revive'));
 root.addEventListener('abyssal-new-dive',()=>pending.delete('abyssal-revive'));
 document.getElementById('ageTermsContinue')?.addEventListener('click',()=>queueMicrotask(prepare));
})(window);
