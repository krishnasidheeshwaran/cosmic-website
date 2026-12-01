import * as THREE from './vendor/three.module.js';
import {OrbitControls} from './vendor/OrbitControls.js';
import {loadTexturedCity} from './textured-city.js';
import {motionHeadings} from './motion-heading.mjs';
const $ = id => document.getElementById(id);
fetch('/api/worldengine-visit',{method:'POST',headers:{'Content-Type':'application/json'},keepalive:true,body:JSON.stringify({
 timezone:Intl.DateTimeFormat().resolvedOptions().timeZone,
 device:navigator.userAgentData?.mobile ? 'mobile' : /Mobi|Android/i.test(navigator.userAgent)?'mobile':'desktop or tablet',
 viewport:innerWidth+' Ã— '+innerHeight,language:navigator.language,
 referrer:document.referrer ? new URL(document.referrer).origin : ''
})}).catch(()=>{});
const json = async name => {
 const response = await fetch('/assets/worldengine/'+name+'.gz');
 if(!response.ok) throw Error('Replay asset unavailable');
 const stream=response.body.pipeThrough(new DecompressionStream('gzip'));
 return new Response(stream).json();
};
let playing=false,index=0,elapsed=0,last=null,active=0;
const views=[];
const bodyGeometry=new THREE.BoxGeometry(4,1.8,.9);
const headGeometry=new THREE.CapsuleGeometry(.25,1.1,4,8);
headGeometry.rotateX(Math.PI/2);
const observed=new THREE.MeshStandardMaterial({color:0x005aff,roughness:.8});
const ringGeometry=new THREE.RingGeometry(2.5,2.56,48);
const humanRingGeometry=new THREE.RingGeometry(.7,.76,32);
const predicted=new THREE.MeshStandardMaterial({color:0xb97922,roughness:.8});
try {
 const [world,reference,sketch]=await Promise.all([json('rf.json'),json('reference.json'),json('sketch.json')]);
 if(world.frames.length!==reference.frames.length || world.frames.some((f,i)=>f.frame!==reference.frames[i].frame)) throw Error('Replay frame alignment failed');
 const headings=motionHeadings(world.frames);
 for(const [i,id] of ['reference','rf'].entries()){
  const host=$(id),scene=new THREE.Scene();
  scene.background=new THREE.Color(0xf4f7fb);
  const camera=new THREE.PerspectiveCamera(48,1,.1,10000);camera.up.set(0,0,1);
  const renderer=new THREE.WebGLRenderer({antialias:true});
  renderer.setPixelRatio(Math.min(devicePixelRatio,1.5));host.append(renderer.domElement);
  const controls=new OrbitControls(camera,renderer.domElement);controls.enableDamping=false;
  renderer.domElement.addEventListener('pointerdown',()=>active=i);
  renderer.domElement.addEventListener('wheel',()=>active=i,{passive:true});
  scene.add(new THREE.HemisphereLight(0xffffff,0x687689,1.8));
  const sun=new THREE.DirectionalLight(0xfff5df,2.2);sun.position.set(-100,-50,150);scene.add(sun);
  for(const values of (i ? Object.values(sketch.layers) : [])){
   const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.Float32BufferAttribute(values,3));
   scene.add(new THREE.LineSegments(geometry,new THREE.LineBasicMaterial({color:i?0x6e8190:0x94a4b0,transparent:true,opacity:.55})));
  }
  const cache=new Map();
  views.push({scene,camera,renderer,controls,cache});
  new ResizeObserver(()=>{const w=host.clientWidth,h=host.clientHeight;renderer.setSize(w,h);camera.aspect=w/h;camera.updateProjectionMatrix();}).observe(host);
 }
 function reset(top=false){
  const b=world.map.bounds,c=new THREE.Vector3((b[0]+b[3])/2,(b[1]+b[4])/2,0),span=Math.max(b[3]-b[0],b[4]-b[1]);
  for(const v of views){v.controls.target.copy(c);v.camera.position.copy(c).add(top?new THREE.Vector3(0,-.01,span*1.5):new THREE.Vector3(span*.6,-span*.9,span*.8));v.controls.update();}
 }
 function paint(){
  for(const [side,v] of views.entries()){
   const objects=(side?world:reference).frames[index].objects,visible=new Set();
   for(const actor of objects){
    visible.add(actor.id);
    let mesh=v.cache.get(actor.id);
    if(!mesh){mesh=new THREE.Mesh(actor.class==='vehicle'?bodyGeometry:headGeometry,observed);const ring=new THREE.Mesh(actor.class==='vehicle'?ringGeometry:humanRingGeometry,new THREE.MeshBasicMaterial({color:side?0x005aff:0x008b83,side:THREE.DoubleSide}));
    ring.position.z=actor.class==='vehicle'?-.55:-.85;mesh.add(ring);
    v.cache.set(actor.id,mesh);v.scene.add(mesh);}
    mesh.visible=true;mesh.position.fromArray(actor.position_m);mesh.position.z+=actor.class==='vehicle'?.6:.9;
    mesh.rotation.z=side?(headings[index].get(String(actor.id))||0):(actor.yaw_rad||0);
    mesh.material=actor.status==='observed'?observed:predicted;
   }
   for(const [id,mesh] of v.cache)mesh.visible=visible.has(id);
  }
  $('timeline').value=index;
  $('time').textContent=(world.frames[index].time_s-world.frames[0].time_s).toFixed(1)+' / '+duration.toFixed(1)+' s';
 }
 const duration=world.frames.at(-1).time_s-world.frames[0].time_s;
 $('timeline').max=world.frames.length-1;$('timeline').disabled=false;$('play').disabled=false;
 $('play').onclick=()=>{if(index===world.frames.length-1){index=0;elapsed=0;}playing=!playing;$('play').textContent=playing?'Pause':'Play';};
 $('timeline').oninput=()=>{playing=false;$('play').textContent='Play';index=Number($('timeline').value);elapsed=world.frames[index].time_s-world.frames[0].time_s;paint();};
 $('reset').onclick=()=>reset();$('top').onclick=()=>reset(true);
 document.addEventListener('visibilitychange',()=>{last=null;});
 reset();paint();$('status').textContent='Loading textured city…';
 loadTexturedCity(views[0].scene,(done,total)=>{$('status').textContent='Loading city '+Math.round(done/total*100)+'%';})
 .then(()=>{$('status').textContent='Views synchronized';})
 .catch(error=>{$('status').textContent='City geometry could not load. Reload to retry.';console.error(error);});
 function tick(now){
  if(playing && last!==null && !document.hidden){
   elapsed=Math.min(duration,elapsed+(now-last)/1000*Number($('speed').value));
   while(index<world.frames.length-1 && world.frames[index+1].time_s-world.frames[0].time_s<=elapsed)index++;
   if(elapsed===duration){playing=false;$('play').textContent='Play';}paint();
  }
  last=now;
  const source=views[active],target=views[1-active];
  target.camera.position.copy(source.camera.position);target.camera.quaternion.copy(source.camera.quaternion);target.controls.target.copy(source.controls.target);
  for(const v of views)v.renderer.render(v.scene,v.camera);
  requestAnimationFrame(tick);
 }
 requestAnimationFrame(tick);
}catch(error){$('status').textContent='Unable to load replay. Please reload to retry.';console.error(error);}
