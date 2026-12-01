// Per-visit cumulative summaries; no persistent cross-visit identifier.
const started=performance.now(),startedAt=new Date().toISOString(),sessionId=crypto.randomUUID();
let visibleStart=document.hidden?null:started,visibleMs=0,hiddenSent=false,sequence=0;
const counts={play:0,pause:0,reset:0,top:0,truth_on:0,truth_off:0,speed_changes:0,tab_hides:0};
const guide={shown:0,practiced:[],completed:false,skipped:0};
function report(reason,beacon=false){
 const now=performance.now();
 const payload={kind:reason==='visit'?'visit':'engagement',sessionId,sequence:++sequence,reason,startedAt,
 timezone:Intl.DateTimeFormat().resolvedOptions().timeZone,device:/Mobi|Android/i.test(navigator.userAgent)?'mobile':'desktop or tablet',viewport:innerWidth+' × '+innerHeight,language:navigator.language,referrer:document.referrer?new URL(document.referrer).origin:'',
 engagement:{elapsed_s:Math.round((now-started)/1000),visible_s:Math.round((visibleMs+(visibleStart===null?0:now-visibleStart))/1000),counts,guide,truth_enabled:document.getElementById('truth').checked,speed:document.getElementById('speed').value}};
 const body=JSON.stringify(payload);
 if(beacon&&navigator.sendBeacon?.('/api/worldengine-visit',new Blob([body],{type:'application/json'})))return;
 fetch('/api/worldengine-visit',{method:'POST',headers:{'Content-Type':'application/json'},body,keepalive:true}).catch(()=>{});
}
document.addEventListener('click',e=>{
 const id=e.target.closest('button')?.id;
 if(id==='play'&&!e.target.closest('button').disabled)counts[document.getElementById('play').textContent==='Play'?'play':'pause']++;
 if(id==='reset')counts.reset++;if(id==='top')counts.top++;
},true);
document.getElementById('truth').addEventListener('change',e=>counts[e.target.checked?'truth_on':'truth_off']++);
document.getElementById('speed').addEventListener('change',()=>counts.speed_changes++);
document.addEventListener('worldengine:guide',e=>{
 const {action,step}=e.detail;
 if(action==='shown')guide.shown++;
 if(action==='practiced'&&!guide.practiced.includes(step))guide.practiced.push(step);
 if(action==='skipped')guide.skipped++;
 if(action==='completed'){guide.completed=true;guide.practiced=[1,2,3,4,5];}
});
function hide(reason){if(hiddenSent)return;hiddenSent=true;if(visibleStart!==null){visibleMs+=performance.now()-visibleStart;visibleStart=null;}counts.tab_hides++;report(reason,true);}
document.addEventListener('visibilitychange',()=>{if(document.hidden)hide('tab hidden');else{hiddenSent=false;visibleStart=performance.now();}});
addEventListener('pagehide',()=>hide('page left'));
addEventListener('pageshow',e=>{if(e.persisted&&!document.hidden){hiddenSent=false;visibleStart=performance.now();}});
// Long visits still produce a partial report if the browser later terminates abruptly.
setInterval(()=>{if(!document.hidden)report('5-minute checkpoint');},300000);
report('visit');
