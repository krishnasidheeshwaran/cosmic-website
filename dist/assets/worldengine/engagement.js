// Per-visit cumulative summaries; no persistent cross-visit identifier.
let started,startedAt,sessionId,visibleStart,visibleMs,hiddenSent,hiddenAt,sequence,counts,guide,loading;
function startSession(){
 started=performance.now();startedAt=new Date().toISOString();sessionId=crypto.randomUUID();
 visibleStart=document.hidden?null:started;visibleMs=0;hiddenSent=false;hiddenAt=null;sequence=0;
 counts={play:0,pause:0,reset:0,top:0,truth_on:0,truth_off:0,speed_changes:0,tab_hides:0};
 loading={rf_loaded:document.getElementById('rf').dataset.loaded==='true',carla_displayed:false,carla_first_frame_s:null,autoplay_blocked:false,last_connection:document.getElementById('connection-indicator').dataset.connection||'connecting',connection_failures:0};
 guide={shown:0,practiced:[],completed:false,skipped:0};
 report('visit');
}
function report(reason,beacon=false){
 const now=performance.now();
 const payload={kind:reason==='visit'?'visit':'engagement',sessionId,sequence:++sequence,reason,startedAt,
 timezone:Intl.DateTimeFormat().resolvedOptions().timeZone,device:/Mobi|Android/i.test(navigator.userAgent)?'mobile':'desktop or tablet',viewport:innerWidth+' × '+innerHeight,language:navigator.language,referrer:document.referrer?new URL(document.referrer).origin:'',
 engagement:{elapsed_s:Math.round((now-started)/1000),visible_s:Math.round((visibleMs+(visibleStart===null?0:now-visibleStart))/1000),counts,guide,loading,truth_enabled:document.getElementById('truth').checked,speed:document.getElementById('speed').value}};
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
function hide(reason){if(hiddenSent)return;hiddenSent=true;hiddenAt=performance.now();if(visibleStart!==null){visibleMs+=performance.now()-visibleStart;visibleStart=null;}counts.tab_hides++;report(reason,true);}
document.addEventListener('visibilitychange',()=>{if(document.hidden)hide('tab hidden');else{if(hiddenAt!==null&&performance.now()-hiddenAt>=300000)startSession();else{hiddenSent=false;hiddenAt=null;visibleStart=performance.now();report('tab returned');}}});
addEventListener('pagehide',()=>{hide('tab hidden');report('page left',true);});
addEventListener('pageshow',e=>{if(e.persisted)startSession();});
// Silent database checkpoints keep a visible session alive and preserve crash-recovery data.
setInterval(()=>{if(!document.hidden)report('checkpoint');},30000);
startSession();

const connection=document.getElementById('connection-indicator');
new MutationObserver(()=>{
 const state=connection.dataset.connection;
 loading.last_connection=state;
 if(state==='awaiting-play')loading.autoplay_blocked=true;
 if(state==='failed')loading.connection_failures++;
 if(state==='live'&&!loading.carla_displayed){loading.carla_displayed=true;loading.carla_first_frame_s=Math.round((performance.now()-started)/100)/10;}
}).observe(connection,{attributes:true,attributeFilter:['data-connection']});
new MutationObserver(()=>{loading.rf_loaded=document.getElementById('rf').dataset.loaded==='true';}).observe(document.getElementById('rf'),{attributes:true,attributeFilter:['data-loaded']});
