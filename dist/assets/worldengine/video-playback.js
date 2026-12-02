// Keep user-gesture video playback separate from recorded actor playback.
export function manageVideoPlayback(video,button,{waiting,resuming,failed}){
 let blocked=false,visible=true;
 video.muted=true;video.defaultMuted=true;video.playsInline=true;
 video.setAttribute('muted','');video.setAttribute('playsinline','');video.setAttribute('webkit-playsinline','');
 function prompt(){if(document.hidden||!video.srcObject)return;blocked=true;button.hidden=false;waiting();}
 async function start(){
  if(!video.srcObject)return;
  try{await video.play();blocked=false;button.hidden=true;resuming();}
  catch(error){if(error.name==='NotAllowedError'||error.name==='AbortError')prompt();else{prompt();failed(error);}}
 }
 // OrbitControls listens on the parent pane; don't let it capture this button's tap.
 button.addEventListener('pointerdown',e=>e.stopPropagation());
 button.addEventListener('touchstart',e=>e.stopPropagation(),{passive:true});
 button.addEventListener('click',e=>{e.stopPropagation();start();});
 video.addEventListener('pause',()=>{if(visible)prompt();});
 video.addEventListener('playing',()=>{blocked=false;button.hidden=true;resuming();});
 const observer=new IntersectionObserver(entries=>{
  visible=entries[0].isIntersecting;
  if(visible&&video.paused&&video.srcObject&&!document.hidden&&!blocked)start();
 });observer.observe(video);
 return {start,prompt,reset(){blocked=false;button.hidden=true;},dispose(){observer.disconnect();}};
}
