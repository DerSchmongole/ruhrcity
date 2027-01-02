// missions-ui: aus dem frueheren Monolith extrahiert. Spielzustand kommt ueber ctx.
import { $ } from '../ui/dom.js'
import { canvas, PI } from '../render/core.js'

export function install(ctx) {

function msPhotoEl(src){
 if(src){const im=document.createElement('img');im.className='mPhoto';im.src=src;im.alt='Foto der Zielperson';im.draggable=false;return im}
 const d=document.createElement('div');d.className='mPhoto gen';d.textContent='👤';return d
}
function msCard(m,active){
 const card=document.createElement('div');card.className='mCard2'+(active?' active':'')
 if(ctx.MS_TGT_TYPES.includes(m.type))card.appendChild(msPhotoEl(m.photo||null))
 const b=document.createElement('div');b.className='mBody'
 const head=document.createElement('div')
 head.innerHTML='<div class="mType">'+ctx.msTypeLabel(m.type)+'</div><div class="mTitle">'+m.title+'</div><div class="mDesc">'+m.desc+'</div>'
 b.appendChild(head)
 if(m.place&&ctx.MS_TGT_TYPES.includes(m.type)){const w=document.createElement('div');w.className='mWhere';w.textContent='Zuletzt gesehen: '+m.place;b.appendChild(w)}
 const act=document.createElement('div');act.className='mAct'
 const rw=document.createElement('span');rw.className='mReward';rw.textContent='+'+m.reward+' $';act.appendChild(rw)
 if(active){
  const rem=ctx.msIsGuest()?Math.max(0,m.rem||0):(m.failAt?m.failAt-ctx.time:0)
  const st=document.createElement('span');st.className='mMeta';st.textContent=ctx.msStatusText(m)+(rem>0?' · ⏱ '+ctx.msFmt(rem):'');act.insertBefore(st,rw)
  const ab=document.createElement('button');ab.type='button';ab.className='mBtn';ab.textContent='Aufgeben';ab.onclick=()=>ctx.msAbandon(m);act.appendChild(ab)
 }else{
  const full=ctx.MISSIONS.active.length>=ctx.MS_MAX_ACTIVE,noThugs=ctx.msIsGuest()?!!m.blocked:(m.type==='ambush'&&ctx.msThugCandidates().length<2)
  const btn=document.createElement('button');btn.type='button';btn.className='mBtn go';btn.textContent=full?'Max. 3 Aufträge':noThugs?'Keine Schläger in der Nähe':'Annehmen';btn.disabled=full||noThugs
  btn.onclick=()=>{if(ctx.msAccept(m))renderMissions()}
  act.insertBefore(btn,rw)
 }
 b.appendChild(act);card.appendChild(b)
 return card
}
function renderMissions(){
 const act=$('msActive'),off=$('msOffers');if(!act||!off)return
 $('msStats').textContent='Erledigt: '+ctx.MISSIONS.done+' · Verdient: '+ctx.MISSIONS.earned+' $ · Bargeld: '+ctx.cash+' $'
 act.innerHTML=''
 if(!ctx.MISSIONS.active.length)act.innerHTML='<div class="mEmpty">Keine aktiven Aufträge. Nimm rechts einen Auftrag an.</div>'
 for(const m of ctx.MISSIONS.active)act.appendChild(msCard(m,true))
 off.innerHTML=''
 if(!ctx.MISSIONS.offers.length)off.innerHTML='<div class="mEmpty">Gerade keine neuen Aufträge. Erfülle zuerst einen laufenden Auftrag.</div>'
 for(const o of ctx.MISSIONS.offers)off.appendChild(msCard(o,false))
}
function toggleMissions(force){
 if(ctx.pauseOpen)return
 const was=ctx.missionsOpen
 ctx.missionsOpen=force===undefined?!ctx.missionsOpen:!!force
 $('missions').hidden=!ctx.missionsOpen
 if(ctx.missionsOpen){
  ctx.keys={};ctx.edgeX=ctx.edgeY=0;ctx.playerBlocking=false;ctx.playerPunch=null
  if(!ctx.MISSIONS.offers.length&&!ctx.msIsGuest())ctx.refreshOffers()
  renderMissions()
  if(document.pointerLockElement){ctx.missionsUnlock=true;document.exitPointerLock()}
 }else if(was&&ctx.running&&!ctx.bustedState&&!(typeof ctx.arrest!=='undefined'&&ctx.arrest.active)&&!ctx.jailed){
  try{canvas.requestPointerLock?.()?.catch(ctx.fallback)}catch{ctx.fallback()}
 }
}
function drawMissionsBig(k,X,Z,S){
 for(const m of ctx.MISSIONS.active){
  if(m.lastSeen&&ctx.MS_TGT_TYPES.includes(m.type)){
   const cx=X(m.lastSeen.x),cz=Z(m.lastSeen.z),R=17*S
   k.save()
   k.fillStyle='rgba(255,92,66,.12)';k.strokeStyle='#ff6a4dcc';k.lineWidth=2;k.setLineDash([7,5])
   k.beginPath();k.arc(cx,cz,R,0,2*PI);k.fill();k.stroke();k.setLineDash([])
   k.font='bold 11px Arial';k.textAlign='center';k.lineJoin='round';k.strokeStyle='rgba(10,12,18,.9)';k.lineWidth=3
   k.strokeText('ZULETZT GESEHEN',cx,cz-R-6);k.fillStyle='#ffd0c4';k.fillText('ZULETZT GESEHEN',cx,cz-R-6)
   k.restore()
  }
  if(m.area){
   const cx=X(m.area.x),cz=Z(m.area.z),R=m.area.r*S
   k.save()
   k.fillStyle='rgba(255,179,71,.13)';k.strokeStyle='#ffb347dd';k.lineWidth=2.5;k.setLineDash([9,6])
   k.beginPath();k.arc(cx,cz,R,0,2*PI);k.fill();k.stroke();k.setLineDash([])
   k.font='bold 12px Arial';k.textAlign='center';k.lineJoin='round';k.strokeStyle='rgba(10,12,18,.9)';k.lineWidth=3
   k.strokeText('SUCHGEBIET',cx,cz-R-7);k.fillStyle='#ffd9a0';k.fillText('SUCHGEBIET',cx,cz-R-7)
   k.restore()
  }
  for(const mk of m.markers||[]){
   const q=ctx.msMarkerPos(mk),c='#'+(mk.color||ctx.MS_COL.goal).toString(16).padStart(6,'0')
   const px=X(q[0]),pz=Z(q[1])
   k.save()
   k.strokeStyle=c;k.lineWidth=3;k.beginPath();k.arc(px,pz,10+Math.sin(ctx.time*4)*2.5,0,2*PI);k.stroke()
   k.fillStyle=c;k.beginPath();k.arc(px,pz,5,0,2*PI);k.fill()
   k.font='bold 12px Arial';k.textAlign='center';k.lineJoin='round';k.strokeStyle='rgba(10,12,18,.9)';k.lineWidth=3
   k.strokeText(mk.label||'',px,pz-15);k.fillStyle='#fff';k.fillText(mk.label||'',px,pz-15)
   k.restore()
  }
 }
}
function drawMissionsMini(k){
 for(const m of ctx.MISSIONS.active){
  if(m.lastSeen&&ctx.MS_TGT_TYPES.includes(m.type)){
   k.fillStyle='rgba(255,92,66,.16)';k.strokeStyle='rgba(255,106,77,.9)';k.lineWidth=.8
   k.beginPath();k.arc(m.lastSeen.x,m.lastSeen.z,17,0,2*PI);k.fill();k.stroke()
  }
  if(m.area){
   k.fillStyle='rgba(255,179,71,.16)';k.strokeStyle='rgba(255,179,71,.95)';k.lineWidth=.8
   k.beginPath();k.arc(m.area.x,m.area.z,m.area.r,0,2*PI);k.fill();k.stroke()
  }
  for(const mk of m.markers||[]){
   const q=ctx.msMarkerPos(mk)
   k.fillStyle='#'+(mk.color||ctx.MS_COL.goal).toString(16).padStart(6,'0')
   k.beginPath();k.arc(q[0],q[1],1.7,0,2*PI);k.fill()
   k.strokeStyle='#fff';k.lineWidth=.5;k.beginPath();k.arc(q[0],q[1],2.7+Math.sin(ctx.time*4)*.5,0,2*PI);k.stroke()
  }
 }
}
function updateMissionMapInfo(){
 const box=$('bmSearch');if(!box)return
 const hd=document.createElement('h3');hd.textContent='Missionen ('+ctx.MISSIONS.active.length+'/3)';box.appendChild(hd)
 if(!ctx.MISSIONS.active.length){const d=document.createElement('div');d.className='row dim';d.textContent='Keine aktiven Aufträge – J öffnet die Missionen.';box.appendChild(d);return}
 for(const m of ctx.MISSIONS.active){
  const d=document.createElement('div');d.className='row'
  const sp=document.createElement('span');sp.className='lbl';sp.textContent=m.title+': ';d.appendChild(sp)
  d.appendChild(document.createTextNode(ctx.msStatusText(m)+(m.place&&ctx.MS_TGT_TYPES.includes(m.type)?' · zuletzt '+m.place:'')+(m.failAt?' · ⏱ '+ctx.msFmt(m.failAt-ctx.time):'')))
  box.appendChild(d)
 }
}
$('missionsClose').onclick=()=>toggleMissions(false)
  Object.defineProperties(ctx, {
    "drawMissionsBig": { configurable: true, enumerable: true, get: () => drawMissionsBig, set: v => { drawMissionsBig = v } },
    "drawMissionsMini": { configurable: true, enumerable: true, get: () => drawMissionsMini, set: v => { drawMissionsMini = v } },
    "msCard": { configurable: true, enumerable: true, get: () => msCard, set: v => { msCard = v } },
    "msPhotoEl": { configurable: true, enumerable: true, get: () => msPhotoEl, set: v => { msPhotoEl = v } },
    "renderMissions": { configurable: true, enumerable: true, get: () => renderMissions, set: v => { renderMissions = v } },
    "toggleMissions": { configurable: true, enumerable: true, get: () => toggleMissions, set: v => { toggleMissions = v } },
    "updateMissionMapInfo": { configurable: true, enumerable: true, get: () => updateMissionMapInfo, set: v => { updateMissionMapInfo = v } },
  })
}
