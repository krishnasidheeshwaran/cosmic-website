import {manageVideoPlayback} from './video-playback.js';
import * as THREE from './vendor/three.module.js';
import {OrbitControls} from './vendor/OrbitControls.js';
import {motionHeadings} from './motion-heading.mjs';
const $=id=>document.getElementById(id);
function connectionState(state){
 const indicator=$('connection-indicator');
 if(indicator.dataset.connection===state)return;
 indicator.dataset.connection=state;
 $('connection-label').textContent=state==='awaiting-play'?'Tap to show CARLA':state==='paused'?'AWS EC2 session paused':state==='live'?'AWS EC2 Live':state==='failed'?'AWS EC2 connection failed':'Connecting to AWS EC2';
}
addEventListener('offline',()=>connectionState('failed'));
async function json(name){
 const r=await fetch('/assets/worldengine/'+name+'.json.gz');
 if(!r.ok)throw Error('Replay data unavailable');
 return new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).json();
}
let dirty=true,playing=false,index=0,displayIndex=0,elapsed=0,last=null,lastAttempt=0;
try{
 const [world,truth,sketch]=await Promise.all([json('rf-600-v1'),json('reference-600-v1'),json('sketch')]);
 if(world.frames.some((f,i)=>f.frame!==truth.frames[i]?.frame))throw Error('Replay frame alignment failed');
 const headings=motionHeadings(world.frames);
 const duration=world.frames.at(-1).time_s-world.frames[0].time_s;
 const scene=new THREE.Scene();scene.background=new THREE.Color(0xf5f4ef);
 const camera=new THREE.PerspectiveCamera(2*Math.atan(9/16)*180/Math.PI,16/9,.1,10000);camera.up.set(0,0,1);
 const displayed=camera.clone();
 const renderer=new THREE.WebGLRenderer({antialias:true});renderer.setPixelRatio(Math.min(devicePixelRatio,1.5));$('rf').append(renderer.domElement);
 renderer.domElement.setAttribute('aria-label','RF view. Drag to orbit, scroll to zoom, right-drag or WASD to pan.');renderer.domElement.tabIndex=0;
 const controls=[new OrbitControls(camera,$('native')),new OrbitControls(camera,renderer.domElement)];
 controls[1].target=controls[0].target;
 const previousView={target:controls[0].target.clone(),distance:camera.position.distanceTo(controls[0].target)};
 function viewChanged(){
  dirty=true;
  const distance=camera.position.distanceTo(controls[0].target);
  // Two-finger dolly/pan can change both target and camera distance in one update.
  const kinds=[];
  if(previousView.target.distanceToSquared(controls[0].target)>1e-8)kinds.push('pan');
  if(Math.abs(distance-previousView.distance)>1e-6)kinds.push('zoom');
  if(!kinds.length)kinds.push('orbit');
  previousView.target.copy(controls[0].target);previousView.distance=distance;
  document.dispatchEvent(new CustomEvent('worldengine:view-change',{detail:{kind:kinds[0],kinds}}));
 }
 for(const control of controls){control.enableDamping=false;control.minPolarAngle=Math.PI/180;control.minDistance=4;control.maxDistance=450;control.maxPolarAngle=Math.PI*.48;control.addEventListener('change',viewChanged);}
 const panKeys=new Set();
 const isEditing=element=>element?.closest('input,select,textarea,button,[contenteditable="true"]');
 document.addEventListener('keydown',event=>{
  if(event.ctrlKey||event.metaKey||event.altKey||isEditing(event.target))return;
  if(['KeyW','KeyA','KeyS','KeyD'].includes(event.code)){panKeys.add(event.code);event.preventDefault();}
 });
 document.addEventListener('keyup',event=>panKeys.delete(event.code));
 window.addEventListener('blur',()=>panKeys.clear());
 document.addEventListener('visibilitychange',()=>panKeys.clear());
 function keyboardPan(dt){
  if(!panKeys.size)return;
  const forward=new THREE.Vector3();camera.getWorldDirection(forward);forward.z=0;forward.normalize();
  const right=new THREE.Vector3().crossVectors(forward,camera.up).normalize();
  const move=forward.multiplyScalar(Number(panKeys.has('KeyW'))-Number(panKeys.has('KeyS')))
   .addScaledVector(right,Number(panKeys.has('KeyD'))-Number(panKeys.has('KeyA')));
  if(!move.lengthSq())return;
  move.normalize().multiplyScalar(camera.position.distanceTo(controls[0].target)*.6*dt);
  camera.position.add(move);controls[0].target.add(move);controls[0].update();dirty=true;
 }
 scene.add(new THREE.HemisphereLight(0xffffff,0x687689,3));
 for(const values of Object.values(sketch.layers)){
  const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.Float32BufferAttribute(values,3));
  scene.add(new THREE.LineSegments(geometry,new THREE.LineBasicMaterial({color:0x71828a,transparent:true,opacity:.65})));
 }
 const body=new THREE.BoxGeometry(4,1.8,.9),human=new THREE.CapsuleGeometry(.22,.9,4,8);human.rotateX(Math.PI/2);
 const teal=new THREE.MeshStandardMaterial({color:0x008b83}),brown=new THREE.MeshStandardMaterial({color:0x9a652b});
 const circle=new THREE.RingGeometry(2.5,2.6,48),smallCircle=new THREE.RingGeometry(.7,.8,32);
 const blue=new THREE.MeshBasicMaterial({color:0x005aff,side:THREE.DoubleSide,depthTest:false});
 const cache=new Map(),truthGroup=new THREE.Group();scene.add(truthGroup);
 const truthMeshes=truth.frames[0].objects.map(o=>{const m=new THREE.Mesh(o.class==='vehicle'?circle:smallCircle,blue);m.renderOrder=2;truthGroup.add(m);return m;});
 function paint(){
  const frame=world.frames[displayIndex],visible=new Set();
  for(const o of frame.objects){
   visible.add(o.id);let mesh=cache.get(o.id);
   if(!mesh){
    mesh=new THREE.Mesh(o.class==='vehicle'?body:human,teal);
    const ring=new THREE.Mesh(o.class==='vehicle'?circle:smallCircle,new THREE.MeshBasicMaterial({color:0x008b83,side:THREE.DoubleSide}));
    ring.position.z=o.class==='vehicle'?-.55:-.85;mesh.add(ring);cache.set(o.id,mesh);scene.add(mesh);
   }
   mesh.visible=true;mesh.position.fromArray(o.position_m);mesh.position.z+=o.class==='vehicle'?.6:.9;
   mesh.rotation.z=headings[displayIndex].get(String(o.id))||0;
   mesh.material=o.status==='observed'?teal:brown;mesh.children[0].material.color.copy(mesh.material.color);
  }
  for(const [id,mesh] of cache)mesh.visible=visible.has(id);
  for(const [i,o] of truth.frames[displayIndex].objects.entries()){truthMeshes[i].position.set(o.position_m[0],o.position_m[1],.08);}
  truthGroup.visible=$('truth').checked;
  renderer.render(scene,displayed);
  $('timeline').value=displayIndex;

 }
 function reset(top=false){
  const b=world.map.bounds,center=new THREE.Vector3((b[0]+b[3])/2,(b[1]+b[4])/2,0);
  controls[0].target.copy(center);
  camera.position.copy(center).add(top?new THREE.Vector3(0,-2,180):new THREE.Vector3(90,-125,100));
  controls[0].update();dirty=true;
 }
 new ResizeObserver(()=>{const box=$('rf');renderer.setSize(box.clientWidth,box.clientHeight);paint();}).observe($('rf'));
 $('truth').onchange=paint;
 $('reset').onclick=()=>reset();$('top').onclick=()=>reset(true);
 $('timeline').max=world.frames.length-1;
 $('timeline').oninput=()=>{playing=false;$('play').textContent='Play';index=Number($('timeline').value);elapsed=world.frames[index].time_s-world.frames[0].time_s;dirty=true;};
 $('play').onclick=()=>{if(index===world.frames.length-1){index=0;elapsed=0;dirty=true;}playing=!playing;$('play').textContent=playing?'Pause':'Play';};
 document.addEventListener('visibilitychange',()=>{last=null;if(document.hidden){playing=false;$('play').textContent='Play';}});

 const video=$('camera-video');
 let pc,dc,serial=0,reconnectTimer,disposed=false,currentRtp=null,matched=0,lastPresentedAt=0,connectedAt=0,backgroundTimer,hiddenAt=null;
 const playback=manageVideoPlayback(video,$('camera-start'),{
  waiting(){connectionState('awaiting-play');$('play').disabled=true;$('timeline').disabled=true;playing=false;$('play').textContent='Play';},
  resuming(){lastPresentedAt=performance.now();if($('connection-indicator').dataset.connection==='awaiting-play')connectionState('connecting');},
  failed(){ $('camera-message').textContent='Video playback could not start. Tap to retry.';$('camera-message').hidden=false; }
 });
 const metadata=new Map();
 function applyMetadata(message){
  if(video.paused||video.readyState<2)return;
  if(!Number.isInteger(message.index)||!world.frames[message.index])return;
  const pose=message.camera,yaw=pose.yaw*Math.PI/180,pitch=pose.pitch*Math.PI/180;
  displayed.position.set(pose.position[0],-pose.position[1],pose.position[2]);
  displayed.lookAt(displayed.position.clone().add(new THREE.Vector3(Math.cos(pitch)*Math.cos(yaw),-Math.cos(pitch)*Math.sin(yaw),Math.sin(pitch))));
  displayIndex=message.index;paint();
  $('status').textContent='Camera linked · WebRTC';
  $('camera-message').hidden=true;
  if(pc?.connectionState==='connected'&&navigator.onLine)connectionState('live');
  $('status').dataset.matchedFrames=String(++matched);
  $('play').disabled=false;$('timeline').disabled=false;
 }
 function videoFrame(now,meta){
  lastPresentedAt=performance.now();
  currentRtp=meta.rtpTimestamp;
  if(metadata.has(currentRtp))applyMetadata(metadata.get(currentRtp));
  video.dataset.rtp=String(currentRtp);
  if(!disposed)video.requestVideoFrameCallback(videoFrame);
 }
 video.requestVideoFrameCallback(videoFrame);
 function sendState(){
  if(dc?.readyState!=='open'||dc.bufferedAmount>4096)return;
  const direction=new THREE.Vector3();camera.getWorldDirection(direction);
  dc.send(JSON.stringify({seq:++serial,index,camera:{position:[camera.position.x,-camera.position.y,camera.position.z],yaw:-Math.atan2(direction.y,direction.x)*180/Math.PI,pitch:Math.max(-89,Math.min(89,Math.asin(direction.z)*180/Math.PI))}}));
  dirty=false;
 }
 async function connect(){
  if(disposed)return;
  if(document.hidden){reconnectTimer=setTimeout(connect,3000);return;}
  clearTimeout(reconnectTimer);
  const previous=pc;pc=null;if(previous)await previous.close();
  playback.reset();$('play').disabled=true;$('timeline').disabled=true;metadata.clear();currentRtp=null;lastPresentedAt=0;connectedAt=0;
  if($('connection-indicator').dataset.connection!=='failed')connectionState('connecting');
  $('status').textContent='Connecting WebRTC camera';$('camera-message').textContent='Connecting to CARLA...';$('camera-message').hidden=false;
  pc=new RTCPeerConnection({iceServers:[{urls:'stun:stun.l.google.com:19302'}]});
  const connection=pc;
  pc.addTransceiver('video',{direction:'recvonly'});
  dc=pc.createDataChannel('controls',{ordered:false,maxRetransmits:0});
  dc.onopen=()=>{dirty=true;sendState();};
  dc.onmessage=event=>{
   if(pc!==connection)return;
   const message=JSON.parse(event.data);
   if(message.type!=='frame')return;
   metadata.set(message.rtpTimestamp,message);
   while(metadata.size>120)metadata.delete(metadata.keys().next().value);
   if(message.rtpTimestamp===currentRtp)applyMetadata(message);
  };
  pc.ontrack=e=>{if(pc!==connection)return;video.srcObject=new MediaStream([e.track]);playback.start();};
  pc.onconnectionstatechange=()=>{
   if(pc!==connection||disposed)return;
   if(pc.connectionState==='connected')connectedAt=performance.now();
   if(['failed','disconnected','closed'].includes(pc.connectionState)){
    connectionState('failed');
    $('status').textContent='Reconnecting camera…';
    clearTimeout(reconnectTimer);reconnectTimer=setTimeout(connect,3000);
   }
  };
  try{
   await pc.setLocalDescription(await pc.createOffer());
   if(pc.iceGatheringState!=='complete')await new Promise((resolve,reject)=>{
    const timeout=setTimeout(()=>reject(Error('Camera connection timed out')),10000);
    pc.addEventListener('icegatheringstatechange',()=>{if(connection.iceGatheringState==='complete'){clearTimeout(timeout);resolve();}});
   });
   const response=await fetch('/api/worldengine-render?action=offer',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...pc.localDescription.toJSON(),replay:"600-v1",session_protocol:3}),signal:AbortSignal.timeout(25000)});
   if(!response.ok){const failure=await response.json().catch(()=>({}));throw Error(failure.error||'Unable to connect. Retrying shortly.');}
   const answer=await response.json();if(pc!==connection)return;
   await connection.setRemoteDescription(answer);
  }catch(error){if(pc!==connection||disposed)return;connectionState('failed');$('status').textContent=error.message;$('camera-message').textContent=error.message;$('camera-message').hidden=false;reconnectTimer=setTimeout(connect,5000);}
 }
 function releaseBackground(){
  if(!document.hidden||hiddenAt===null)return;
  clearTimeout(reconnectTimer);
  const previous=pc;pc=null;dc=null;previous?.close();
  connectionState('paused');
 }
 document.addEventListener('visibilitychange',()=>{
  clearTimeout(backgroundTimer);
  if(document.hidden){hiddenAt=performance.now();sendState();backgroundTimer=setTimeout(releaseBackground,60000);}
  else{
   const expired=hiddenAt!==null&&performance.now()-hiddenAt>=60000;hiddenAt=null;
   // Browsers suspend video callbacks in hidden tabs. Allow fresh frames to arrive.
   lastPresentedAt=performance.now();
   if(expired||!pc||['closed','failed','disconnected'].includes(pc.connectionState))connect();
   else{sendState();playback.start();}
  }
 });
 const streamWatchdog=setInterval(()=>{
  if(disposed||document.hidden)return;
  if(pc&&['failed','disconnected','closed'].includes(pc.connectionState)){connectionState('failed');connect();return;}
  if(pc?.connectionState!=='connected')return;
  if(video.paused){playback.prompt();return;}
  if(connectedAt&&performance.now()-(lastPresentedAt||connectedAt)>8000){
   connectionState('failed');$('camera-message').textContent='Video connection interrupted. Reconnecting…';$('camera-message').hidden=false;connect();
  }
 },2000);
 window.addEventListener('pagehide',()=>{clearInterval(streamWatchdog);playback.dispose();clearTimeout(backgroundTimer);disposed=true;clearTimeout(reconnectTimer);pc?.close();});
 reset();$('rf').dataset.loaded='true';
 function tick(now){
  if(last!==null&&!document.hidden)keyboardPan(Math.min((now-last)/1000,.05));
  if(playing&&last!==null&&!document.hidden){
   elapsed=Math.min(duration,elapsed+(now-last)/1000*Number($('speed').value));
   const previous=index;
   while(index<world.frames.length-1&&world.frames[index+1].time_s-world.frames[0].time_s<=elapsed)index++;
   if(previous!==index)dirty=true;
   if(elapsed===duration){playing=false;$('play').textContent='Play';}
  }
  last=now;
  if(!document.hidden&&((dirty&&now-lastAttempt>50)||now-lastAttempt>2000)){sendState();lastAttempt=now;}
  requestAnimationFrame(tick);
 }
 requestAnimationFrame(tick);
 connect();
}catch(error){connectionState('failed');$('status').textContent=error.message;$('camera-message').textContent='Unable to load the world views. Please reload to retry.';$('camera-message').hidden=false;console.error(error);}
