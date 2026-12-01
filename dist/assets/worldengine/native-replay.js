import * as THREE from './vendor/three.module.js';
import {OrbitControls} from './vendor/OrbitControls.js';
import {motionHeadings} from './motion-heading.mjs';
const $=id=>document.getElementById(id);
fetch('/api/worldengine-visit',{method:'POST',headers:{'Content-Type':'application/json'},keepalive:true,body:JSON.stringify({
 timezone:Intl.DateTimeFormat().resolvedOptions().timeZone,device:/Mobi|Android/i.test(navigator.userAgent)?'mobile':'desktop or tablet',
 viewport:innerWidth+' × '+innerHeight,language:navigator.language,referrer:document.referrer?new URL(document.referrer).origin:''
})}).catch(()=>{});
async function json(name){
 const r=await fetch('/assets/worldengine/'+name+'.json.gz');
 if(!r.ok)throw Error('Replay data unavailable');
 return new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).json();
}
let dirty=true,busy=false,playing=false,index=0,displayIndex=0,elapsed=0,last=null,lastAttempt=0,objectUrl=null;
try{
 const [world,truth,sketch]=await Promise.all([json('rf'),json('reference'),json('sketch')]);
 if(world.frames.some((f,i)=>f.frame!==truth.frames[i]?.frame))throw Error('Replay frame alignment failed');
 const headings=motionHeadings(world.frames);
 const duration=world.frames.at(-1).time_s-world.frames[0].time_s;
 const scene=new THREE.Scene();scene.background=new THREE.Color(0xf5f4ef);
 const camera=new THREE.PerspectiveCamera(2*Math.atan(9/16)*180/Math.PI,16/9,.1,10000);camera.up.set(0,0,1);
 const displayed=camera.clone();
 const renderer=new THREE.WebGLRenderer({antialias:true});renderer.setPixelRatio(Math.min(devicePixelRatio,1.5));$('rf').append(renderer.domElement);
 renderer.domElement.setAttribute('aria-label','RF view. Drag to orbit, scroll to zoom, right-drag to pan.');renderer.domElement.tabIndex=0;
 const controls=[new OrbitControls(camera,$('native')),new OrbitControls(camera,renderer.domElement)];
 controls[1].target=controls[0].target;
 for(const control of controls){control.enableDamping=false;control.minDistance=4;control.maxDistance=450;control.maxPolarAngle=Math.PI*.48;control.addEventListener('change',()=>{dirty=true;});}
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
  $('time').textContent=(frame.time_s-world.frames[0].time_s).toFixed(1)+' / '+duration.toFixed(1)+' s';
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
 async function requestFrame(){
  busy=true;dirty=false;lastAttempt=performance.now();
  const selected=index,pose=camera.clone(),direction=new THREE.Vector3();pose.getWorldDirection(direction);
  const request={index:selected,camera:{position:[pose.position.x,-pose.position.y,pose.position.z],yaw:-Math.atan2(direction.y,direction.x)*180/Math.PI,pitch:Math.asin(direction.z)*180/Math.PI}};
  try{
   const response=await fetch('/api/worldengine-render',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(request),signal:AbortSignal.timeout(22000)});
   if(!response.ok)throw Error(response.status===429?'Renderer busy; retrying':'CARLA unavailable; retrying');
   const result=await response.json();
   if(result.index!==selected||result.source_frame!==world.frames[selected].frame)throw Error('Frame alignment failed');
   const bytes=Uint8Array.from(atob(result.jpeg),c=>c.charCodeAt(0));
   const url=URL.createObjectURL(new Blob([bytes],{type:'image/jpeg'}));
   const image=new Image();image.src=url;await image.decode();
   const previous=objectUrl;objectUrl=url;
   $('camera-image').src=url;displayed.copy(pose);displayIndex=selected;paint();
   if(previous)URL.revokeObjectURL(previous);
   $('play').disabled=false;$('timeline').disabled=false;$('status').textContent='CARLA and RF frame synchronized';
  }catch(error){$('status').textContent=error.message;dirty=true;lastAttempt=performance.now()+1000;}
  finally{busy=false;}
 }
 reset();
 function tick(now){
  if(playing&&last!==null&&!document.hidden){
   elapsed=Math.min(duration,elapsed+(now-last)/1000*Number($('speed').value));
   const previous=index;
   while(index<world.frames.length-1&&world.frames[index+1].time_s-world.frames[0].time_s<=elapsed)index++;
   if(previous!==index)dirty=true;
   if(elapsed===duration){playing=false;$('play').textContent='Play';}
  }
  last=now;
  if(dirty&&!busy&&!document.hidden&&now-lastAttempt>120)requestFrame();
  requestAnimationFrame(tick);
 }
 requestAnimationFrame(tick);
}catch(error){$('status').textContent=error.message;console.error(error);}
