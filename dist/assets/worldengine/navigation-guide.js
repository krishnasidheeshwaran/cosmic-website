const $=id=>document.getElementById(id);
const panel=$('navigation-guide'),play=$('play'),kinds=['orbit','zoom','pan','presets','play'];
let touch=(matchMedia('(pointer: coarse)').matches||navigator.maxTouchPoints>0),step=0,opened=false,lastGesture=0,pending=true;
const practiced=new Set(),pointers=new Map();
const icons=[
 '<ellipse cx="60" cy="32" rx="42" ry="17"/><path d="m94 14 8 8-12 3M50 42V18l20 19-12-1-4 12z"/>',
 '<rect x="43" y="8" width="34" height="48" rx="16"/><path class="demo-motion" d="M60 17v16m-5-11 5-5 5 5M27 39V19m-5 5 5-5 5 5M93 25v20m-5-5 5 5 5-5"/>',
 '<path class="demo-motion" d="M60 9v46M37 32h46M54 15l6-6 6 6M54 49l6 6 6-6M43 26l-6 6 6 6M77 26l6 6-6 6"/>',
 '<path d="M30 18h60v30H30zM40 10l-10 8 10 8M60 25v16m-6-6 6 6 6-6"/>',
 '<circle cx="60" cy="32" r="24"/><path class="demo-motion" d="m54 20 18 12-18 12z"/>'
];
function position(){
 if(!opened)return;
 const bounds=(step===4?play:step===3?$('reset'):$('native')).getBoundingClientRect();
 const width=panel.offsetWidth,height=panel.offsetHeight;
 panel.style.left=Math.max(12,Math.min(innerWidth-width-12,bounds.left+16))+'px';
 panel.style.top=Math.max(12,Math.min(innerHeight-height-12,step>=3?bounds.top-height-14:innerWidth<=850?bounds.bottom+14:bounds.top+16))+'px';
}
function feedback(){
 const ready=!play.disabled&&$('connection-indicator').dataset.connection==='live';
 $('guide-next').disabled=step<4&&(!ready||!practiced.has(step));
 $('guide-feedback').classList.toggle('success',practiced.has(step));
 $('guide-feedback').textContent=practiced.has(step)?'✓ Tried it — both views move together.':!ready?($('connection-indicator').dataset.connection==='failed'?'Reconnecting… Explore these tips while the views return.':'Connecting the views… You can explore these tips while you wait.'):step===4?'You control when motion starts.':step===3?'Try Reset view and Top view to continue.':'Try it in either panel, then select Next.';
 position();
}
function render(){
 const steps=touch?[
 ['Explore the world','Drag with one finger on any panel to orbit.'],['Move closer','Pinch to zoom in / out.'],['Explore your surroundings','Drag with two fingers to pan around the environment.'],['Choose your view','Reset view restores the starting camera angle. Top view switches to an overhead view. Try both buttons, then select Next.'],['Start the motion','Tap Play when you’re ready to start actor motion and see inferences from Cosmic World Engine on the right panel.']
 ]:[
 ['Explore the world','Click and drag on any panel to orbit.'],['Move closer','Scroll to zoom in / out.'],['Explore your surroundings','Hold right click and drag to pan, or use W-A-S-D keys to pan around the environment.'],['Choose your view','Reset view restores the starting camera angle. Top view switches to an overhead view. Try both buttons, then select Next.'],['Start the motion','Press Play when you’re ready to start actor motion and see inferences from Cosmic World Engine on the right panel.']
 ];
 $('gesture-hints').textContent=touch?'One finger to orbit · Pinch to zoom · Two fingers to pan':'Drag to orbit · Scroll to zoom · Right-drag or WASD to pan';
 $('guide-title').textContent=steps[step][0];$('guide-copy').textContent=steps[step][1];
 $('guide-count').textContent=`Explore · ${step+1} / 5`;
 $('guide-progress').replaceChildren(...steps.map((s,i)=>{const b=document.createElement('button');b.type='button';b.disabled=i>0&&!Array.from({length:i},(_,n)=>n).every(n=>practiced.has(n));b.setAttribute('aria-label',`Step ${i+1}: ${s[0]}`);if(i===step)b.setAttribute('aria-current','step');b.classList.toggle('complete',practiced.has(i));b.onclick=()=>{step=i;render();};return b;}));
 $('guide-demo').innerHTML=`<svg viewBox="0 0 120 64" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${touch&&step===1?'<circle cx="42" cy="32" r="7"/><circle cx="78" cy="32" r="7"/><path d="M30 32H12m6-6-6 6 6 6M90 32h18m-6-6 6 6-6 6"/>':touch&&step===2?'<circle cx="46" cy="32" r="7"/><circle cx="66" cy="32" r="7"/><path d="M32 16h50m-6-6 6 6-6 6"/>':icons[step]}</svg><span>${touch?['One finger','Pinch','Two fingers','Reset / Top','Ready?'][step]:['Click + drag','Scroll', 'W A S D','Reset / Top','Ready?'][step]}</span>`;
 $('guide-next').textContent=step===4?'Done':'Next';$('guide-back').disabled=step===0;
 document.querySelectorAll('.guide-target').forEach(e=>e.classList.remove('guide-target'));
 if(opened)(step===4?[play]:step===3?[$('reset'),$('top')]:[$('native'),$('rf')]).forEach(e=>e.classList.add('guide-target'));
 feedback();
}
function isReady(){return !play.disabled&&$('connection-indicator').dataset.connection==='live';}
function readiness(){
 if(pending&&isReady())open();
 else if(opened){panel.hidden=!isReady();document.querySelectorAll('.guide-target').forEach(e=>e.classList.remove('guide-target'));if(isReady())render();}
 feedback();
}
function open(){if(!isReady()){pending=true;return;}pending=false;opened=true;step=0;practiced.clear();triedPresets.clear();panel.hidden=false;render();document.dispatchEvent(new CustomEvent('worldengine:guide',{detail:{action:'shown',step:1}}));}
function close(){pending=false;opened=false;panel.hidden=true;document.querySelectorAll('.guide-target').forEach(e=>e.classList.remove('guide-target'));}
$('guide-next').onclick=()=>{if($('guide-next').disabled)return;if(step===4){document.dispatchEvent(new CustomEvent('worldengine:guide',{detail:{action:'completed',step:5}}));close();if(play.textContent==='Play')play.classList.add('play-prompt');}else{step++;render();}};
$('guide-back').onclick=()=>{step=Math.max(0,step-1);render();};
$('guide-dismiss').onclick=()=>{document.dispatchEvent(new CustomEvent('worldengine:guide',{detail:{action:'skipped',step:step+1}}));close();};$('gesture-hints').onclick=open;
play.addEventListener('click',()=>{play.classList.remove('play-prompt');close();});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&opened)$('guide-dismiss').click();if(/^[wasd]$/i.test(e.key)&&!e.target.closest('button,input,select,textarea,[contenteditable]'))lastGesture=performance.now();},true);
document.addEventListener('pointerdown',e=>{
 const next=e.pointerType==='touch';if(next!==touch&&e.target.closest('.scene')){touch=next;render();}
 if(e.target.closest('.scene'))pointers.set(e.pointerId,[e.clientX,e.clientY]);
},true);
document.addEventListener('pointermove',e=>{const p=pointers.get(e.pointerId);if(p&&Math.hypot(e.clientX-p[0],e.clientY-p[1])>3){lastGesture=performance.now();pointers.set(e.pointerId,[e.clientX,e.clientY]);}},true);
for(const type of ['pointerup','pointercancel'])document.addEventListener(type,e=>pointers.delete(e.pointerId),true);
document.addEventListener('wheel',e=>{if(e.target.closest('.scene'))lastGesture=performance.now();},{capture:true,passive:true});
document.addEventListener('worldengine:view-change',e=>{if(opened&&(e.detail.kinds||[e.detail.kind]).includes(kinds[step])&&performance.now()-lastGesture<500&&lastGesture>0&&!play.disabled&&$('connection-indicator').dataset.connection==='live'){if(!practiced.has(step))document.dispatchEvent(new CustomEvent('worldengine:guide',{detail:{action:'practiced',step:step+1}}));practiced.add(step);feedback();for(const [i,b] of Array.from($('guide-progress').children).entries()){b.classList.toggle('complete',practiced.has(i));b.disabled=i>0&&!Array.from({length:i},(_,n)=>n).every(n=>practiced.has(n));}}});
const triedPresets=new Set();
for(const id of ['reset','top'])$(id).addEventListener('click',()=>{
 if(!opened||step!==3||!isReady())return;
 triedPresets.add(id);
 if(triedPresets.size===2){practiced.add(3);document.dispatchEvent(new CustomEvent('worldengine:guide',{detail:{action:'practiced',step:4}}));render();}
 else $('guide-feedback').textContent=id==='reset'?'Starting view restored. Now try Top view.':'Overhead view selected. Now try Reset view.';
});
new MutationObserver(readiness).observe(play,{attributes:true,attributeFilter:['disabled']});
new MutationObserver(readiness).observe($('connection-indicator'),{attributes:true,attributeFilter:['data-connection']});
addEventListener('resize',position);addEventListener('scroll',position,{passive:true});
addEventListener('pageshow',e=>{if(e.persisted){close();pending=true;readiness();}});
render();readiness();
