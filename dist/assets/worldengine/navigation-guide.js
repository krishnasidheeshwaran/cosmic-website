const $=id=>document.getElementById(id);
const panel=$('navigation-guide'),help=$('controls-help'),play=$('play');
const storageKey='cosmic-worldengine-navigation-v1';
let touch=matchMedia('(pointer: coarse)').matches,step=0,opened=false,automatic=false;
let seen=false;
try{seen=localStorage.getItem(storageKey)==='done';}catch{}
function updateCopy(){
 $('gesture-hints').textContent=touch
  ?'One finger to orbit · Pinch to zoom · Two fingers to pan'
  :'Drag to orbit · Scroll to zoom · Right-drag to pan';
 const steps=touch?[
  ['Explore the world','Drag with one finger to orbit. Both views move together.'],
  ['Move closer','Pinch to zoom. Drag with two fingers to pan.'],
  ['Start the motion','Tap Play when you’re ready to start actor motion.']
 ]:[
  ['Explore the world','Drag to orbit. Both views move together.'],
  ['Move closer','Scroll to zoom. Right-drag to pan.'],
  ['Start the motion','Press Play when you’re ready to start actor motion.']
 ];
 $('guide-title').textContent=steps[step][0];$('guide-copy').textContent=steps[step][1];
 $('guide-next').textContent=step===2?'Got it':'Next';
}
function target(){return step===2?play:$('native');}
function position(){
 if(!opened)return;
 const bounds=target().getBoundingClientRect();
 const height=panel.offsetHeight,width=panel.offsetWidth;
 let top=bounds.bottom+14;
 const above=top+height>innerHeight-12;
 if(above)top=bounds.top-height-14;
 panel.style.top=Math.max(12,Math.min(innerHeight-height-12,top))+'px';
 const left=Math.max(12,Math.min(innerWidth-width-12,bounds.left+Math.min(bounds.width/2,180)-width/2));
 panel.style.left=left+'px';
 panel.style.setProperty('--pointer-left',Math.max(20,Math.min(width-20,bounds.left+bounds.width/2-left))+'px');
 panel.classList.toggle('above',above);
}
function showStep(){
 document.querySelectorAll('.guide-target').forEach(e=>e.classList.remove('guide-target'));
 target().classList.add('guide-target');
 updateCopy();
 target().scrollIntoView({block:'nearest',behavior:'smooth'});
 position();
}
function open(fromHelp=false){
 opened=true;step=0;panel.hidden=false;showStep();
 if(fromHelp)$('guide-next').focus();
}
function close(){
 opened=false;seen=true;panel.hidden=true;
 document.querySelectorAll('.guide-target').forEach(e=>e.classList.remove('guide-target'));
 try{localStorage.setItem(storageKey,'done');}catch{}
}
$('guide-next').onclick=()=>{if(step===2){close();help.focus();}else{step++;showStep();}};
$('guide-dismiss').onclick=()=>{close();help.focus();};
help.onclick=()=>open(true);
play.addEventListener('click',()=>{if(opened)close();});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&opened)close();});
document.addEventListener('pointerdown',e=>{
 if(!['touch','mouse'].includes(e.pointerType))return;
 const next=e.pointerType==='touch';
 if(next!==touch){touch=next;updateCopy();position();}
},{passive:true});
addEventListener('resize',position);addEventListener('scroll',position,{passive:true});
const ready=new MutationObserver(()=>{
 if(!play.disabled&&!seen&&!automatic){automatic=true;open();}
});
ready.observe(play,{attributes:true,attributeFilter:['disabled']});
updateCopy();
if(!play.disabled&&!seen){automatic=true;open();}
