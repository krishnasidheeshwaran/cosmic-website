import {chromium} from '@playwright/test';
import assert from 'node:assert/strict';
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--enable-unsafe-swiftshader']});
try{
for(const [name,width,height,touch,block] of [['phone',390,844,true,true],['tablet-portrait',820,1180,true,false],['tablet-landscape',1180,820,true,false],['desktop',1440,900,false,false]]){
 if(process.env.QA_DEVICES&&!process.env.QA_DEVICES.split(',').includes(name))continue;
 const context=await browser.newContext({viewport:{width,height},isMobile:touch,hasTouch:touch});const p=await context.newPage();const errors=[],reports=[];p.on('pageerror',e=>errors.push(e.message));
 await p.route('**/api/worldengine-visit',r=>{reports.push(r.request().postDataJSON());return r.fulfill({status:204})});
 await p.addInitScript(block=>{window.allowVideo=!block;const play=HTMLMediaElement.prototype.play;HTMLMediaElement.prototype.play=function(){if(!window.allowVideo){this.autoplay=false;this.pause();return Promise.reject(new DOMException('Policy test','NotAllowedError'));}return play.call(this)};document.addEventListener('click',e=>{if(e.target.id==='camera-start')window.allowVideo=true;},true);const O=RTCPeerConnection;window.peers=[];window.RTCPeerConnection=class extends O{constructor(...a){super(...a);window.peers.push(this)}};},block);
 await p.goto(process.env.QA_URL||'http://localhost:8096/worldengine');
 if(block){await p.locator('#camera-start').waitFor({state:'visible',timeout:90000});assert.equal(await p.locator('#navigation-guide').isVisible(),false);const peers=await p.evaluate(()=>window.peers.length);await p.waitForTimeout(10000);assert.equal(await p.evaluate(()=>window.peers.length),peers,'Policy block must not reconnect');await p.locator('#camera-start').tap();}
 await p.waitForFunction(()=>document.getElementById('connection-indicator').dataset.connection==='live'&&!document.getElementById('camera-video').paused,{},{timeout:90000});
 const box=await p.locator(width>850?'#rf':'#native').boundingBox();const x=box.x+box.width*.65,y=box.y+box.height*.5;
 if(touch){
  const cdp=await context.newCDPSession(p);let points=[];
  const send=async(type,ps)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:ps.map(([id,x,y])=>({id,x,y,radiusX:5,radiusY:5,force:1}))});
  await send('touchStart',[[0,x,y]]);for(let i=1;i<=6;i++)await send('touchMove',[[0,x+i*5,y+i*2]]);await send('touchEnd',[]);
  await p.locator('#guide-next').click();
  assert.equal(await p.locator('#guide-next').isDisabled(),true);
  await send('touchStart',[[0,x-35,y],[1,x+35,y]]);for(let i=1;i<=6;i++)await send('touchMove',[[0,x-35-i*4,y+i],[1,x+35+i*4,y+i]]);await send('touchEnd',[]);
  await p.locator('#guide-next').click();
  await send('touchStart',[[0,x-35,y],[1,x+35,y]]);for(let i=1;i<=6;i++)await send('touchMove',[[0,x-35+i*4,y+i*2],[1,x+35+i*4,y+i*2]]);await send('touchEnd',[]);
 }else{
  // The desktop guide covers the left panel; practice on the right panel.
  const r=await p.locator('#rf').boundingBox();const rx=r.x+r.width*.7,ry=r.y+r.height*.5;
  await p.mouse.move(rx,ry);await p.mouse.down();await p.mouse.move(rx+40,ry+20,{steps:10});await p.mouse.up();await p.locator('#guide-next').click();
  await p.mouse.move(rx,ry);await p.mouse.wheel(0,160);await p.locator('#guide-next').click();
  await p.mouse.move(rx,ry);await p.mouse.down({button:'right'});await p.mouse.move(rx-35,ry+15,{steps:10});await p.mouse.up({button:'right'});
 }
 await p.locator('#guide-next').click();await p.locator('#reset').click();await p.locator('#top').click();await p.locator('#guide-next').click();assert.equal(await p.locator('#guide-next').textContent(),'Done');await p.locator('#guide-next').click();assert.equal(await p.locator('#play').textContent(),'Play');
 assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'Horizontal overflow');
 await p.locator('#native').scrollIntoViewIfNeeded();await p.screenshot({path:`output/device-${name}.png`});
 await p.evaluate(()=>dispatchEvent(new Event('pagehide')));await p.waitForTimeout(200);assert.equal(reports.at(-1).engagement.loading.rf_loaded,true);assert.equal(reports.at(-1).engagement.loading.carla_displayed,true);if(block)assert.equal(reports.at(-1).engagement.loading.autoplay_blocked,true);
 assert.deepEqual(errors,[]);console.log(name+': live video, gesture completion, presets, Done and layout passed');await context.close();
}
}finally{await browser.close()}
