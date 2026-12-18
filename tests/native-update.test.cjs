'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const read=p=>fs.readFileSync(path.join(root,p),'utf8');

test('native build version matches package version',()=>{
 const pkg=require('../package.json');
 const client=read('public/client-build.js');
 assert.match(client,new RegExp("version:'"+pkg.version.replace(/\./g,'\\.')+"'"));
});

test('server exposes stable Android and Windows update channels without forcing upgrades',()=>{
 const server=read('server.js');
 assert.match(server,/app\.get\('\/api\/client-update'/);
 assert.match(server,/Abyssal-Android\.apk/);
 assert.match(server,/Abyssal-Setup\.exe/);
 assert.match(server,/Abyssal-Android-build\.json/);
 assert.match(server,/required:false/);
 assert.match(server,/latestVersion:published\.version/);
 assert.match(server,/serverVersion:APP_VERSION/);
 assert.match(server,/app\.get\('\/api\/native-release\/:platform'/);
});

test('installed clients verify promoted artifact metadata and ask before installing',()=>{
 const updater=read('public/update-manager.js');
 assert.match(updater,/AbyssalOffline\?\.nativeAssets/);
 assert.match(updater,/metadataUrl/);
 assert.match(updater,/published\.version/);
 assert.match(updater,/published\.sha256/);
 assert.match(updater,/published\.updatable!==true/);
 assert.match(updater,/sessionStorage\.setItem\('abyssalUpdateDeferred'/);
 assert.match(updater,/checkNativeUpdateBtn/);
 assert.match(updater,/navigator\.onLine===false/);
 assert.match(updater,/modal\(data\)/);
 assert.match(updater,/now\.addEventListener\('click',\(\)=>installNative/);
 assert.match(updater,/if\(installingNative\)/);
 assert.match(updater,/checkPlayUpdate/);
 assert.match(updater,/startPlayUpdate/);
 assert.match(read('scripts/configure-android.cjs'),/com\.google\.android\.play:app-update:2\.1\.0/);
 assert.match(read('desktop/main.cjs'),/pipeline\(Readable\.fromWeb/);
 assert.match(updater,/AbyssalLoadingScreen\?\.beginUpdate/);
});

test('web boot loads branded startup and updater locally and therefore remains offline-capable',()=>{
 const html=read('public/index.html');
 assert.match(html,/client-build\.js/);
 assert.match(html,/loading-screen\.js/);
 assert.match(html,/loading-screen\.css/);
 assert.match(html,/update-manager\.js/);
 assert.match(html,/update-manager\.css/);
 assert.match(html,/abyssal-startup-ready/);
 assert.match(html,/id="checkNativeUpdateBtn"/);
 const loading=read('public/loading-screen.js');
 assert.match(loading,/assets\/branding\/loading\/0\.b64/);
 assert.match(loading,/assets\/branding\/icon\/0\.b64/);
 assert.match(loading,/MODO OFFLINE/);
 assert.match(loading,/resolveUpdateGate/);
 const offline=read('public/offline-ui.js');
 assert.match(offline,/Capacitor/);
 assert.match(offline,/nativeAssets/);
});

test('Android CI publishes versioned stable metadata after building the APK',()=>{
 const ci=read('.github/workflows/ci.yml');
 assert.match(ci,/CLIENT_VERSION=\$\(node -p "require\('\.\/package\.json'\)\.version"\)/);
 assert.match(read('scripts/publish-android-stable.cjs'),/updatable:true,signing:'release'/);
 assert.match(ci,/apksigner.*verify Abyssal-Android\.apk/);
 assert.match(ci,/group: abyssal-stable-android/);
 assert.match(read('scripts/publish-android-stable.cjs'),/versionCode/);
 assert.match(ci,/assembleRelease/);
 assert.match(read('scripts/publish-android-stable.cjs'),/publishStable/);
 assert.match(ci,/android\/app\/src\/main\/assets\/public\/update-manager\.js/);
});


test('native icon builds use the generated kraken artwork instead of the legacy SVG',()=>{
 const buildIcons=read('scripts/build-app-icons.cjs');
 assert.match(buildIcons,/public','assets','branding','icon/);
 assert.match(buildIcons,/readChunkedBase64/);
 assert.doesNotMatch(buildIcons,/abyssal-icon\.svg/);
 for(const file of [
  'public/assets/branding/icon/0.b64',
  'public/assets/branding/icon/1.b64',
  'public/assets/branding/icon/2.b64',
  'public/assets/branding/loading/0.b64',
  'public/assets/branding/loading/5.b64'
 ]){
  assert.ok(fs.statSync(path.join(root,file)).size>1000,file+' should contain embedded artwork');
 }
});

test('Android AdMob is native, consent-gated and never grants demo ad rewards',()=>{
 const generator=read('scripts/configure-android-admob.cjs');
 const adapter=read('public/abyssal-admob.js');
 const ci=read('.github/workflows/ci.yml');
 assert.match(generator,/com\.google\.android\.gms\.ads\.APPLICATION_ID/);
 assert.match(generator,/consent\.canRequestAds\(\)/);
 assert.match(generator,/RewardedAd\.load/);
 assert.ok(adapter.indexOf('result?.testMode||status.testMode')<adapter.indexOf('if(earned&&ticket)'));
 assert.match(adapter,/finish\('testAd'\);return;/);
 assert.match(ci,/ABYSSAL_ADMOB_APP_ID/);
 assert.match(ci,/ABYSSAL_ADMOB_TEST_MODE != 'true'/);
});


test('Windows starts fullscreen with keyboard exit and bounded verified downloads',()=>{
 const main=read('desktop/main.cjs');
 assert.match(main,/fullscreen: true/);
 assert.match(main,/input.key === 'F11'/);
 assert.match(main,/window\.once\('ready-to-show', showGame\)/);
 assert.match(main,/window\.show\(\);\s*window\.setFullScreen\(true\)/);
 assert.doesNotMatch(main,/input.key === 'Escape'/);
 assert.match(main,/fs\.promises\.mkdtemp/);
 assert.match(main,/signal: controller.signal/);
 assert.match(main,/total!==declaredSize/);
 assert.match(main,/clearTimeout\(timeout\)/);
});
