'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const file=p=>fs.readFileSync(path.join(__dirname,'..','public',p),'utf8');
function native({testMode=false,confirm=()=>({ok:true,verified:true}),earned=true}={}){
 const listeners={},clicks=[],shown=[],cancelled=[],adViews=[];
 const clock={n:1000};
 const online={getAccount:()=>({nickname:'local-test'}),adMobRequest:async(e,p)=>{
  if(e==='admob-ticket')return {ok:true,ticket:'test-ticket'};
  return confirm(p);
 },cancelAdMobTicket:id=>cancelled.push(id)};
 const bridge={initialize:async()=>({configured:true,testMode}),showRewarded:async p=>{shown.push(p);return {earned,testMode};}};
 const w={AbyssalAgeBand:'adult',Capacitor:{getPlatform:()=>'android',Plugins:{AbyssalAdMob:bridge}},AbyssalOnline:online,addEventListener:(e,f)=>listeners[e]=f};
 const context={window:w,document:{getElementById:()=>null,readyState:'complete'},navigator:{onLine:true},Date:{now:()=>clock.n},queueMicrotask,setTimeout:(fn,ms)=>{clock.n+=ms;queueMicrotask(fn)},console:{warn(){}}};
 vm.runInNewContext(file('abyssal-admob.js'),context);
 const attempt=()=>new Promise(resolve=>{w.adBreak({type:'reward',name:'abyssal-wheel',beforeReward:show=>show(),beforeAd:()=>clicks.push('before'),afterAd:()=>clicks.push('after'),adViewed:id=>adViews.push(id),adBreakDone:r=>resolve(r.breakStatus)});});
 return {attempt,shown,adViews,cancelled,w,listeners,clicks};
}
test('Android test ad never grants production currency',async()=>{
 const p=native({testMode:true});assert.equal(await p.attempt(),'testAd');
 assert.equal(p.shown.length,1);assert.deepEqual(p.adViews,[]);assert.deepEqual(p.cancelled,[]);
});
test('late Android verification can be resumed without displaying another ad',async()=>{
 let verified=false;const p=native({confirm:()=>({ok:true,verified})});
 assert.equal(await p.attempt(),'verificationPending');
 assert.equal(p.shown.length,1);assert.deepEqual(p.cancelled,[]);
 await new Promise(setImmediate);
 verified=true;
 assert.equal(await p.attempt(),'viewed');
 assert.equal(p.shown.length,1);assert.deepEqual(p.adViews,['test-ticket']);
 assert.deepEqual(p.clicks,['before','after']);
});
test('closing native ad does not grant a reward and cancels the unused ticket',async()=>{
 const p=native({earned:false});assert.equal(await p.attempt(),'dismissed');assert.deepEqual(p.adViews,[]);assert.deepEqual(p.cancelled,['test-ticket']);
});
test('native support does not initialize a rewarded request for teen players',async()=>{
 const p=native();p.w.AbyssalAgeBand='teen';assert.equal(await p.attempt(),'notReady');assert.deepEqual(p.shown,[]);
});
function web(protocol,flags={}){
 const events={},mounted=[],window={Capacitor:{isNativePlatform:()=>Boolean(flags.native)},addEventListener:(e,f)=>events[e]=f};
 const index=file('index.html');
 const script=index.match(/<!-- Optional fonts[^]*?<script>([^]*?)<\/script>/)[1];
 const document={createElement:tag=>({tag,dataset:{},remove(){this.removed=true;}}),head:{appendChild:e=>mounted.push(e)}};
 const navigator={onLine:true};vm.runInNewContext(script,{window,document,navigator,location:{protocol,hostname:'game.example'}});
 events.load();return {window,events,mounted};
}
test('browser only advertises rewarded H5 after Google reports readiness',()=>{
 const p=web('https:');assert.equal(p.window.adBreak,undefined);assert.equal(p.mounted.filter(e=>e.tag==='script').length,1);
 p.window.adsbygoogle[0].onReady();assert.equal(typeof p.window.adBreak,'function');
 p.events.online();assert.equal(p.mounted.length,2);
});
test('failed web SDK retries without duplicating font or configuration; native stays isolated',()=>{
 const p=web('https:');p.mounted[1].onerror();assert.equal(p.window.adsbygoogle.length,0);
 p.events.online();assert.equal(p.window.adsbygoogle.length,1);assert.equal(p.mounted.filter(e=>e.tag==='link').length,1);
 for(const target of [web('abyssal:'),web('https:',{native:true})])assert.equal(target.mounted.filter(e=>e.tag==='script').length,0);
});
