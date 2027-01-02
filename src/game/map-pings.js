// map-pings: aus dem frueheren Monolith extrahiert. Spielzustand kommt ueber ctx.
import { T, scene, canvas, PI, clamp } from '../render/core.js'
import { $ } from '../ui/dom.js'

export function install(ctx) {

const pings=[];let bigMapOpen=false
function pingColorHex(c){return '#'+(c||0xffcb32).toString(16).padStart(6,'0')}
function addPing(x,z,color,name,id){
 color=color||0xffcb32
 const pg={x,z,t:ctx.time,color,name:name||'',id:id||ctx.mpId||'me',lastD:-1}
 const g=new T.Group();g.position.set(x,0,z)
 const beam=new T.Mesh(new T.CylinderGeometry(.06,.06,9,8),new T.MeshBasicMaterial({color,transparent:true,opacity:.35,depthWrite:false}))
 beam.position.y=4.5;g.add(beam)
 const orb=new T.Mesh(new T.SphereGeometry(.22,10,8),new T.MeshBasicMaterial({color}))
 orb.position.y=1.3;g.add(orb)
 const cv=document.createElement('canvas');cv.width=256;cv.height=64
 const tex=new T.CanvasTexture(cv);tex.colorSpace=T.SRGBColorSpace
 const sp=new T.Sprite(new T.SpriteMaterial({map:tex,transparent:true,depthWrite:false,depthTest:false}))
 sp.scale.set(2.6,.65,1);sp.position.y=2.5;sp.renderOrder=9;g.add(sp)
 scene.add(g);pg.g=g;pg.cv=cv;pg.ctx=cv.getContext('2d');pg.tex=tex;pg.sp=sp
 pings.push(pg)
 if(pings.length>24){const old=pings.shift();scene.remove(old.g)}
 return pg
}
function drawPingLabel(pg){
 const d=Math.round(Math.hypot(pg.x-ctx.p.x,pg.z-ctx.p.z))
 if(d===pg.lastD)return
 pg.lastD=d
 const k=pg.ctx,c=pingColorHex(pg.color)
 k.clearRect(0,0,256,64)
 k.fillStyle='#0d1016d9';k.beginPath();k.roundRect(4,8,248,48,12);k.fill()
 k.strokeStyle=c;k.lineWidth=3;k.stroke()
 k.fillStyle=c;k.font='bold 26px Arial';k.textAlign='center';k.textBaseline='middle'
 k.fillText((pg.name?pg.name+' · ':'')+d+' m',128,33)
 pg.tex.needsUpdate=true
}
function updatePings(dt){
 for(let i=pings.length-1;i>=0;i--){
  const pg=pings[i]
  if(ctx.time-pg.t>30){scene.remove(pg.g);pings.splice(i,1);continue}
  pg.g.position.y=Math.sin(ctx.time*3+pg.x)*.08
  pg.sp.position.y=2.5+Math.sin(ctx.time*2.4+pg.z)*.12
  drawPingLabel(pg)
 }
}
function localPing(x=ctx.p.x,z=ctx.p.z){
 const col=0xffcb32
 addPing(x,z,col,ctx.mpMode?ctx.mpName:'',ctx.mpId||'me')
 ctx.msg('Ping gesetzt · '+Math.round(Math.hypot(x-ctx.p.x,z-ctx.p.z))+' m')
 ctx.beep(880,.07);ctx.beep(1180,.1,.07)
 if(ctx.mpMode&&ctx.mpOutbox.length<40)ctx.mpOutbox.push({type:'ping',px:+x.toFixed(2),pz:+z.toFixed(2),color:col,name:ctx.mpName,from:ctx.mpId})
}
function toggleBigMap(force){
 const was=bigMapOpen
 bigMapOpen=force===undefined?!bigMapOpen:!!force
 $('bigmap').hidden=!bigMapOpen
 if(bigMapOpen){
  ctx.keys={};ctx.edgeX=ctx.edgeY=0;ctx.playerBlocking=false;ctx.playerPunch=null
  drawBigMap()
  if(document.pointerLockElement){ctx.mapUnlock=true;document.exitPointerLock()}
 }else if(was&&ctx.running){
  try{canvas.requestPointerLock?.()?.catch(ctx.fallback)}catch{ctx.fallback()}
 }
}
function drawBigMap(){
 const cv=$('bigmapCanvas'),k=cv.getContext('2d'),S=900/302,W=900
 const X=x=>(x+151)*S,Z=z=>(z+151)*S
 k.fillStyle='#1a1d24';k.fillRect(0,0,W,W)
 k.fillStyle='#252a33';k.fillRect(X(-151),Z(-151),302*S,302*S)
 for(const b of ctx.buildings){k.fillStyle='#6f737b';k.fillRect(X(b.x-6.95),Z(b.z-6.95),13.9*S,13.9*S);k.fillStyle='#4e5159';k.fillRect(X(b.x-5.9),Z(b.z-5.9),11.8*S,11.8*S)}
 k.fillStyle='#2d6bff';k.fillRect(X(ctx.STATION.x-7),Z(ctx.STATION.z-7),14*S,14*S)
 k.fillStyle='#fff';k.font='bold 20px Arial';k.textAlign='center';k.fillText('P',X(ctx.STATION.x),Z(ctx.STATION.z)+7)
 k.fillStyle='#d9a021';k.fillRect(X(ctx.GARAGE.x-7),Z(ctx.GARAGE.z-7),14*S,14*S)
 k.fillStyle='#141519';k.font='bold 14px Arial';k.fillText('GARAGE',X(ctx.GARAGE.x),Z(ctx.GARAGE.z)+5)
 // Suchgebiet, Sektoren und Suchziele der Polizei
 let pr=null
 if(ctx.policeMode&&(ctx.wanted>0||ctx.policeCase.missing)&&ctx.policeCase.lastKnown){
  if(!ctx.policeCase.field){try{ctx.probReset(ctx.policeCase.lastKnown.x,ctx.policeCase.lastKnown.z,ctx.playerMotionDir(),!!(ctx.policeCase.flight&&ctx.policeCase.flight.vehicle),{seen:!!ctx.policeSeen,newEpoch:true})}catch(e){}}
  if(!ctx.policeCase.plan){try{ctx.getSearchPlan()}catch(e){}}
  const lk=ctx.policeCase.lastKnown,R=ctx.policeSearchRadius(),cx=X(lk.x),cz=Z(lk.z);pr=ctx.policeCase.plan
  k.save();k.beginPath();k.arc(cx,cz,R*S,0,2*PI);k.fillStyle='rgba(255,45,58,.10)';k.fill();k.setLineDash([8,6]);k.strokeStyle='#ff2d3a99';k.lineWidth=2;k.stroke();k.setLineDash([])
  const fa=Math.atan2(ctx.policeCase.flight?ctx.policeCase.flight.z:0,ctx.policeCase.flight?ctx.policeCase.flight.x:1)
  for(let i=0;i<8;i++){const a=fa+i*PI/4;k.strokeStyle='#ff2d3a44';k.lineWidth=1;k.beginPath();k.moveTo(cx,cz);k.lineTo(cx+Math.cos(a)*R*S,cz+Math.sin(a)*R*S);k.stroke()}
  k.strokeStyle='#ff2d3a55';k.beginPath();k.arc(cx,cz,R*.45*S,0,2*PI);k.stroke();k.beginPath();k.arc(cx,cz,R*.8*S,0,2*PI);k.stroke()
  const hf=ctx.policeCase.field
  if(hf&&hf.buckets){
   const hc=ctx.PS_CELL*.5,hw=ctx.PS_CELL*S
   for(let l=0;l<hf.buckets.length;l++){
    const arr=hf.buckets[l];if(!arr.length)continue
    k.fillStyle=ctx.PS_HEAT[l]
    for(const kk of arr){
     const hx=ctx.PS_MIN+(kk%ctx.PS_N+.5)*ctx.PS_CELL,hz=ctx.PS_MIN+(((kk/ctx.PS_N)|0)+.5)*ctx.PS_CELL
     k.fillRect(X(hx-hc),Z(hz-hc),hw,hw)
    }
   }
  }
  const mapTag=(txt,tx,ty)=>{k.font='bold 11px Arial';k.lineJoin='round';k.strokeStyle='rgba(10,12,18,.9)';k.lineWidth=3;k.strokeText(txt,tx,ty);k.fillStyle='#fff';k.fillText(txt,tx,ty)}
  k.fillStyle='#ff2d3a';k.beginPath();k.arc(cx,cz,6,0,2*PI);k.fill();k.textAlign='left';mapTag('LETZTE SICHT',cx+10,cz-8)
  if(hf&&hf.peak>0){
   const px=X(hf.peakX),pz=Z(hf.peakZ)
   k.strokeStyle='#fff';k.lineWidth=2;k.beginPath();k.arc(px,pz,9,0,2*PI);k.stroke()
   k.beginPath();k.moveTo(px-15,pz);k.lineTo(px+15,pz);k.moveTo(px,pz-15);k.lineTo(px,pz+15);k.stroke()
   k.textAlign='center';mapTag('PRIORITÄT '+Math.max(1,Math.round(hf.peak*100))+' %',px,pz+27)
  }
  k.textAlign='center'
  if(pr)for(const c of pr.cells||[]){
   const px=X(c.x),pz=Z(c.z)
   if(c.checked){k.strokeStyle='#6fe08a88';k.lineWidth=2;k.beginPath();k.moveTo(px-4,pz-4);k.lineTo(px+4,pz+4);k.moveTo(px+4,pz-4);k.lineTo(px-4,pz+4);k.stroke();continue}
   k.fillStyle=c.kind==='foot'?'#67e8ff':'#ffb347';k.globalAlpha=c.owner?1:.62
   if(c.kind==='foot')k.fillRect(px-3,pz-3,6,6)
   else{k.beginPath();k.arc(px,pz,3.2,0,2*PI);k.fill()}
   if(c.owner){k.strokeStyle='#fff';k.lineWidth=1.2;k.beginPath();k.arc(px,pz,5.5,0,2*PI);k.stroke()}
  }
  k.globalAlpha=1
  for(const u of ctx.policeUnits){const c=u.car;if(!c||!u.searchPt||(u.focusCase&&u.focusCase!==ctx.policeCase))continue;k.strokeStyle=u.cordon?'#ffffffaa':'#ffcb32aa';k.lineWidth=u.cordon?2:1.5;k.setLineDash(u.cordon?[4,4]:[]);k.beginPath();k.moveTo(X(c.x),Z(c.z));k.lineTo(X(u.searchPt.x),Z(u.searchPt.z));k.stroke();k.setLineDash([]);k.fillStyle=u.cordon?'#fff':'#ffcb32';k.beginPath();k.arc(X(u.searchPt.x),Z(u.searchPt.z),u.cordon?6:4,0,2*PI);k.fill();if(u.cordon){k.fillStyle='#fff';k.font='bold 10px Arial';k.fillText('SPERRE',X(u.searchPt.x),Z(u.searchPt.z)-9)}}
  for(const o of ctx.cops){if(o.copState!=='foot'||o.down||!o.searchPt)continue;const q=o.body.position;k.strokeStyle='#ffcb3288';k.lineWidth=1;k.beginPath();k.moveTo(X(q.x),Z(q.z));k.lineTo(X(o.searchPt.x),Z(o.searchPt.z));k.stroke();k.fillStyle='#ffcb32';k.fillRect(X(o.searchPt.x)-3,Z(o.searchPt.z)-3,6,6)}
  k.restore()
 }
 if(ctx.policeMode)for(const cs of ctx.policeExtraCases){
  if(!((cs.wanted>0||cs.missing)&&cs.lastKnown))continue
  if(!cs.field){try{ctx.probReset(cs.lastKnown.x,cs.lastKnown.z,cs.flight,!!(cs.flight&&cs.flight.vehicle),{seen:!!cs.seen,newEpoch:true},cs)}catch(e){}}
  if(!cs.plan){try{ctx.getSearchPlan(cs)}catch(e){}}
  const lk=cs.lastKnown,R=ctx.policeSearchRadius(cs),cx=X(lk.x),cz=Z(lk.z),pr2=cs.plan
  k.save();k.beginPath();k.arc(cx,cz,R*S,0,2*PI);k.fillStyle='rgba(255,174,55,.10)';k.fill();k.setLineDash([7,5]);k.strokeStyle='#ffb347cc';k.lineWidth=2;k.stroke();k.setLineDash([])
  if(cs.field&&cs.field.buckets){
   const hc=ctx.PS_CELL*.5,hw=ctx.PS_CELL*S
   for(let l=0;l<cs.field.buckets.length;l++){
    const arr=cs.field.buckets[l];if(!arr.length)continue
    k.fillStyle=ctx.PS_HEAT[l];k.globalAlpha=.62
    for(const kk of arr){
     const hx=ctx.PS_MIN+(kk%ctx.PS_N+.5)*ctx.PS_CELL,hz=ctx.PS_MIN+(((kk/ctx.PS_N)|0)+.5)*ctx.PS_CELL
     k.fillRect(X(hx-hc),Z(hz-hc),hw,hw)
    }
   }
   k.globalAlpha=1
  }
  if(pr2)for(const c of pr2.cells||[]){
   if(c.checked)continue
   const px=X(c.x),pz=Z(c.z);k.fillStyle=c.kind==='foot'?'#67e8ff':'#ffb347';k.globalAlpha=c.owner?1:.6
   if(c.kind==='foot')k.fillRect(px-2.6,pz-2.6,5.2,5.2)
   else{k.beginPath();k.arc(px,pz,2.8,0,2*PI);k.fill()}
  }
  k.globalAlpha=1
  for(const u of ctx.policeUnits){const c=u.car;if(!c||!u.searchPt||u.focusCase!==cs)continue;k.strokeStyle=u.reserve?'#7fe08aff':'#ffb347aa';k.lineWidth=1.5;k.beginPath();k.moveTo(X(c.x),Z(c.z));k.lineTo(X(u.searchPt.x),Z(u.searchPt.z));k.stroke();k.fillStyle='#ffb347';k.beginPath();k.arc(X(u.searchPt.x),Z(u.searchPt.z),3.6,0,2*PI);k.fill()}
  k.fillStyle='#ffb347';k.beginPath();k.arc(cx,cz,5.5,0,2*PI);k.fill()
  const lbl=((cs.name||'Spieler')+' · FOKUS').toUpperCase()
  k.textAlign='center';k.font='bold 11px Arial';k.lineJoin='round';k.strokeStyle='rgba(10,12,18,.92)';k.lineWidth=3;k.strokeText(lbl,cx,cz-11);k.fillStyle='#fff';k.fillText(lbl,cx,cz-11)
  k.restore()
 }
 k.fillStyle='#a7cfdf'
 for(const c of ctx.cars){if(c===ctx.driving||c.tow)continue;k.save();k.translate(X(c.x),Z(c.z));k.rotate(-c.angle);k.fillRect(-2*S,-4*S,4*S,8*S);k.restore()}
 for(const u of ctx.policeUnits){const c=u.car;if(!c)continue;k.save();k.translate(X(c.x),Z(c.z));k.rotate(-c.angle);k.fillStyle='#ff2d3a';k.fillRect(-2.6*S,-4.5*S,5.2*S,9*S);k.fillStyle='#2d6bff';k.fillRect(-2.6*S,-4.5*S,5.2*S,4*S);k.restore()}
 for(const pg of pings){
  const px=X(pg.x),pz=Z(pg.z),c=pingColorHex(pg.color)
  k.strokeStyle=c;k.lineWidth=3;k.beginPath();k.arc(px,pz,12+Math.sin(ctx.time*4)*3,0,2*PI);k.stroke()
  k.fillStyle=c;k.beginPath();k.arc(px,pz,6,0,2*PI);k.fill()
  if(pg.name){k.fillStyle='#fff';k.font='bold 13px Arial';k.fillText(pg.name,px,pz-18)}
 }
 if(typeof ctx.drawMissionsBig==='function')ctx.drawMissionsBig(k,X,Z,S)
 // Spieler
 k.save();k.translate(X(ctx.p.x),Z(ctx.p.z));k.rotate(-(ctx.driving?ctx.driving.angle:ctx.yaw))
 k.fillStyle='#ffcb32';k.strokeStyle='#181a20';k.lineWidth=3
 k.beginPath();k.moveTo(0,-13);k.lineTo(9,10);k.lineTo(0,5);k.lineTo(-9,10);k.closePath();k.fill();k.stroke();k.restore()
 k.fillStyle='#fff';k.font='bold 22px Arial';k.fillText('N',W-28,32)
 k.beginPath();k.moveTo(W-28,44);k.lineTo(W-36,62);k.lineTo(W-28,57);k.lineTo(W-20,62);k.closePath();k.fill()
 updateBigMapInfo(pr)
 if(typeof ctx.updateMissionMapInfo==='function')ctx.updateMissionMapInfo()
}
function updateBigMapInfo(pr=ctx.policeCase.plan){
 const box=$('bmSearch');if(!box)return
 box.textContent=''
 const row=(label,text,cls)=>{
  const d=document.createElement('div');d.className='row'+(cls?' '+cls:'')
  if(label){const sp=document.createElement('span');sp.className='lbl';sp.textContent=label+': ';d.appendChild(sp)}
  d.appendChild(document.createTextNode(text));box.appendChild(d)
 }
 const extraCases=ctx.policeExtraCases.filter(c=>c.wanted>0&&c.lastKnown)
 const title=document.createElement('h3');title.textContent=ctx.wanted>0?'Fahndung '+'★'.repeat(ctx.wanted)+'☆'.repeat(5-ctx.wanted):(extraCases.length?'Fahndung · '+extraCases.length+' weitere Suchorte':'Fahndung');box.appendChild(title)
 if(!ctx.policeMode){row('', 'Polizeimodus ist ausgeschaltet.');return}
 if(ctx.wanted<=0&&!extraCases.length){row('','Momentan wirst du nicht gesucht.','ok');row('','Neue Straftaten lösen wieder eine Fahndung aus.','dim');return}
 const reserveUnits=ctx.policeUnits.filter(u=>u.reserve&&u.car&&!u.car.disabled)
 const extraLines=[]
 if(extraCases.length||reserveUnits.length){
  if(extraCases.length){
   const eh=document.createElement('h3');eh.textContent='Weitere Fahndungsorte ('+extraCases.length+')';box.appendChild(eh)
   for(const cs of extraCases){
    const lk=cs.lastKnown,nUnits=ctx.policeUnits.filter(u=>u.car&&!u.reserve&&u.focusCase===cs).length
    row(cs.name||'Spieler',(cs.seen?'Sichtkontakt':'Suche läuft')+' · Radius ca. '+Math.round(ctx.policeSearchRadius(cs))+' m · '+nUnits+' Wagen'+(lk?' · letzte Sicht vor '+Math.max(0,Math.round(ctx.time-lk.t))+' s':''),cs.seen?'warn':'')
   }
  }
  if(reserveUnits.length)row('Außenposten',reserveUnits.length+' Wagen außerhalb der Suchgebiete verteilt')
 }
 let cells=[]
 const cellDesc=id=>{
  let c=null;for(const q of cells)if(q.id===id){c=q;break}
  if(!c)return id==='cordon'?'Absperrung':'Suchgebiet'
  const ringName=r=>r==='in'?'Innenring':r==='mid'?'Mittelring':'Außenring'
  const kindTxt=c.kind==='foot'?(c.grid?'Fußstreife / freie Fläche':'Fußstreife / Geschäft'):'Straßenkreuzung'
  return ringName(c.ring)+' · Sektor '+(((c.sector||0)+8)%8+1)+' · '+kindTxt+(c.prob>0?' · ca. '+Math.max(1,Math.round(c.prob*100))+' %':'')
 }
 if(ctx.wanted>0){
  row('Gesucht wegen',ctx.wantedReason||'Straftat')
  row('Gesucht nach',ctx.profileDesc()||'unbekannt')
  const lk=ctx.policeCase.lastKnown
  if(ctx.policeSeen)row('Status','Sichtkontakt – die Polizei sieht dich gerade','warn')
  else if(lk)row('Status','Suche läuft · letzte Sicht vor '+Math.max(0,Math.round(ctx.time-lk.t))+' s')
  else row('Status','Fahndung läuft · keine aktuelle Sichtung')
  row('Suchradius','ca. '+Math.round(ctx.policeSearchRadius())+' m')
  const pf=ctx.policeCase.field
  if(pf&&pf.total>0){
   const sinceSight=Math.max(0,Math.round(ctx.time-(pf.origin?pf.origin.t:ctx.time)))
   row('Wahrscheinlichkeitsgebiet','ca. '+Math.round(pf.massRadius)+' m · '+pf.drawnCells+' Rasterzellen · Ausbreitung seit '+sinceSight+' s')
   row('Bewegung',pf.vehicle?'Auto erkannt – schnelle Ausbreitung':'Fußgänger / Auto möglich – Ausbreitung einkalkuliert')
   if(pf.peak>0)row('Wahrscheinlichster Ort','ca. '+Math.max(1,Math.round(pf.peak*100))+' % auf einer Rasterzelle')
   if(pf.clearedCells>0)row('Ausgeschlossen','ca. '+(pf.clearedCells*ctx.PS_CELL*ctx.PS_CELL).toFixed(0)+' m² ('+pf.clearedCells+' Zellen) durch erfolglose Suche')
  }
  const flight=ctx.policeCase.flight
  if(flight&&ctx.time-flight.t<12){
   const ang=Math.atan2(flight.x,-flight.z),dirs=['Norden','Nordosten','Osten','Südosten','Süden','Südwesten','Westen','Nordwesten']
   row('Fluchtrichtung',dirs[(Math.round(ang/(PI/4))+8)%8])
  }
  cells=(pr&&pr.cells)||[]
  const checked=cells.filter(c=>c.checked).length,openCells=cells.filter(c=>!c.checked)
  if(pr&&cells.length)row('Suchgebiet',openCells.length+' offene Ziele ('+openCells.filter(c=>c.kind==='foot').length+' Fußstreife) · '+checked+' geprüft')
  else if(lk)row('Suchgebiet','wird aufgebaut')
  else row('Suchgebiet','noch nicht eingegrenzt')
  if(pr&&pr.cordon&&pr.cordon.length)row('Absperrung',pr.cordon.length+' Punkte'+(pr.cordonTaken?' · 1 besetzt':' · noch offen'))
 }
 const hab=document.createElement('div');hab.className='row lbl';hab.textContent='Was gerade gesucht wird:';box.appendChild(hab)
 const items=[]
 for(const u of ctx.policeUnits){
  const c=u.car;if(!c&&!u.officers.length)continue
  const num=(u.role||0)+1;let txt='fährt zum Suchgebiet'
  const ucs=u.focusCase
  if(c&&c.disabled)txt='Wagen ausgefallen – Insassen zu Fuß'
  else if(u.reserve)txt='Außenposten außerhalb des Suchgebiets · bereit zum Eingreifen'
  else if(ucs&&ucs!==ctx.policeCase&&ucs.wanted>0){
   const oldCells=cells;cells=(ucs.plan&&ucs.plan.cells)||[]
   const label='Fokus '+(ucs.name||'Spieler')+': '
   if(u.inspect>0)txt=label+'Tatort absichern (noch '+Math.ceil(u.inspect)+' s)'
   else if(u.searchPt&&u.searchCellId)txt=label+cellDesc(u.searchCellId)
   else if(u.searchPt)txt=label+'Suchfahrt · '+Math.round(u.searchPt.x)+', '+Math.round(u.searchPt.z)
   else if(ucs.seen)txt=label+'Sichtkontakt – verfolgt '+(ucs.name||'Spieler')
   else txt=label+'fährt zum Suchgebiet'
   cells=oldCells
  }
  else if(u.inspect>0)txt='Tatort absichern (noch '+Math.ceil(u.inspect)+' s)'
  else if(u.cordon&&u.searchPt)txt='Absperrung · '+Math.round(u.searchPt.x)+', '+Math.round(u.searchPt.z)
  else if(u.searchPt&&u.searchCellId)txt=cellDesc(u.searchCellId)
  else if(u.searchPt)txt='Suchfahrt · '+Math.round(u.searchPt.x)+', '+Math.round(u.searchPt.z)
  else if(ctx.policeSeen)txt='Sichtkontakt – verfolgt dich'
  else if(u.mode==='foot')txt='Beamte zu Fuß auf Suche'
  items.push('Einheit '+num+': '+txt)
 }
 for(const o of ctx.cops){
  if(o.copState!=='foot'||o.down||o.dead||!o.searchPt)continue
  items.push('Fußbeamter: '+(o.searchCellId?cellDesc(o.searchCellId):'Suchgebiet'))
 }
 if(!items.length)items.push(ctx.policeSeen?'Sichtkontakt – alle Einheiten folgen dir.':'Noch keine Einheit am Suchziel.')
 const ul=document.createElement('ul')
 const shown=items.length>12?items.slice(0,12):items
 for(const it of shown){const li=document.createElement('li');li.textContent=it;ul.appendChild(li)}
 if(items.length>12){const li=document.createElement('li');li.textContent='… und '+(items.length-12)+' weitere';li.className='dim';ul.appendChild(li)}
 box.appendChild(ul)
 if(ctx.wanted>0){
  const ti=ctx.wantedTimeInfo()
  const fmtT=s=>{s=Math.max(0,Math.ceil(s));return s>=60?Math.floor(s/60)+' min '+String(s%60).padStart(2,'0')+' s':s+' s'}
  if(ctx.policeSeen)row('Nächster Sternabfall','pausiert bei Sichtkontakt')
  else if(ctx.wanted<=1)row('Nächster Sternabfall','bleibt bei 1 Stern bis zum Ende')
  else row('Nächster Sternabfall','in ca. '+fmtT(ti.unseen))
  row('Automatisch aufgehört','in ca. '+fmtT(ti.auto),'warn')
 }
}

function minimap(){
 const g=$('map').getContext('2d')
 g.fillStyle='#6b6862';g.fillRect(0,0,320,320)
 g.save();g.translate(160,160);g.rotate(ctx.yaw);g.scale(4,4);g.translate(-ctx.p.x,-ctx.p.z)
 g.fillStyle='#252831';g.fillRect(-151,-151,302,302)
 for(let b of ctx.buildings){g.fillStyle='#77777a';g.fillRect(b.x-6.95,b.z-6.95,13.9,13.9);g.fillStyle='#4e5159';g.fillRect(b.x-5.9,b.z-5.9,11.8,11.8)}
 g.fillStyle='#2d6bff';g.fillRect(ctx.STATION.x-7,ctx.STATION.z-7,14,14)
 g.fillStyle='#fff';g.font='bold 5px Arial';g.textAlign='center';g.fillText('P',ctx.STATION.x,ctx.STATION.z+2)
 if(ctx.policeMode&&ctx.wanted>0&&ctx.policeCase.field){
  const hf=ctx.policeCase.field,hc=ctx.PS_CELL*.5
  for(let l=0;l<hf.buckets.length;l++){
   const arr=hf.buckets[l];if(!arr.length)continue
   g.fillStyle=ctx.PS_HEAT[l]
   for(const kk of arr){
    const hx=ctx.PS_MIN+(kk%ctx.PS_N+.5)*ctx.PS_CELL,hz=ctx.PS_MIN+(((kk/ctx.PS_N)|0)+.5)*ctx.PS_CELL
    g.fillRect(hx-hc,hz-hc,ctx.PS_CELL,ctx.PS_CELL)
   }
  }
  if(hf.peak>0){g.strokeStyle='rgba(255,235,235,.85)';g.lineWidth=.9;g.beginPath();g.arc(hf.peakX,hf.peakZ,4.2,0,2*PI);g.stroke()}
 }
 if(ctx.policeMode)for(const cs of ctx.policeExtraCases){
  if(!((cs.wanted>0||cs.missing)&&cs.lastKnown))continue
  const lk=cs.lastKnown,R=Math.min(38,ctx.policeSearchRadius(cs))
  g.fillStyle=cs.seen?'rgba(255,214,102,.20)':'rgba(255,159,64,.14)'
  g.strokeStyle=cs.seen?'rgba(255,214,102,.95)':'rgba(255,159,64,.85)';g.lineWidth=.8
  g.beginPath();g.arc(lk.x,lk.z,R,0,2*PI);g.fill();g.stroke()
  g.fillStyle='#ffb347';g.beginPath();g.arc(lk.x,lk.z,1.5,0,2*PI);g.fill()
  g.strokeStyle='#181a20';g.lineWidth=.4;g.beginPath();g.arc(lk.x,lk.z,1.5,0,2*PI);g.stroke()
 }
 g.fillStyle='#a7cfdf'
 for(let c of ctx.cars){
  if(c===ctx.driving||Math.abs(c.x-ctx.p.x)>41||Math.abs(c.z-ctx.p.z)>41)continue
  g.save();g.translate(c.x,c.z);g.rotate(-c.angle);g.fillRect(-1,-1.86,2,3.72);g.restore()
 }
 for(const u of ctx.policeUnits){
  const c=u.car
  if(!c||Math.abs(c.x-ctx.p.x)>41||Math.abs(c.z-ctx.p.z)>41)continue
  g.save();g.translate(c.x,c.z);g.rotate(-c.angle)
  g.fillStyle='#ff2d3a';g.fillRect(-1.3,-2.25,2.6,4.5)
  g.fillStyle='#2d6bff';g.fillRect(-1.3,-2.25,2.6,2)
  g.fillStyle='#ffffff';g.fillRect(-1.3,-.25,2.6,.8)
  g.restore()
 }
 g.fillStyle='#fff'
 for(let {money} of ctx.loot){
  g.fillStyle='#67fc86';g.beginPath();g.arc(money.position.x,money.position.z,1.39,0,2*PI);g.fill()
 }
 g.fillStyle='#fff'
 for(let o of ctx.people){if(o.down)continue;g.beginPath();g.arc(o.body.position.x,o.body.position.z,.92,0,2*PI);g.fill()}
 g.fillStyle='#67e8ff'
 for(const r of ctx.mpRemotes.values()){if(Math.abs(r.x-ctx.p.x)>41||Math.abs(r.z-ctx.p.z)>41)continue;g.beginPath();g.arc(r.x,r.z,1.15,0,2*PI);g.fill()}
 if(typeof ctx.drawMissionsMini==='function')ctx.drawMissionsMini(g)
 for(const pg of pings){
  g.fillStyle=pingColorHex(pg.color);g.beginPath();g.arc(pg.x,pg.z,1.7,0,2*PI);g.fill()
  g.strokeStyle='#fff';g.lineWidth=.5;g.beginPath();g.arc(pg.x,pg.z,2.8+Math.sin(ctx.time*4)*.6,0,2*PI);g.stroke()
 }
 g.restore()
 g.save();g.translate(160,160);g.rotate(ctx.yaw);g.translate(0,-129);g.rotate(-ctx.yaw);g.font='bold 25px Arial';g.textAlign='center';g.fillText('N',0,8);g.restore()
 if(ctx.policeMode&&ctx.wanted>0&&ctx.policeCase.field){
  const hf=ctx.policeCase.field,ix=238,iy=238,isz=60,sc=isz/302,hm=isz/2,cw=ctx.PS_CELL*sc
  g.save();g.beginPath();g.rect(ix-hm,iy-hm,isz,isz);g.clip();g.fillStyle='rgba(10,14,22,.82)';g.fillRect(ix-hm,iy-hm,isz,isz)
  for(let l=0;l<hf.buckets.length;l++){
   const arr=hf.buckets[l];if(!arr.length)continue
   g.fillStyle=ctx.PS_HEAT[l]
   for(const kk of arr)g.fillRect(ix-hm+(kk%ctx.PS_N)*cw,iy-hm+((kk/ctx.PS_N)|0)*cw,cw+.35,cw+.35)
  }
  if(hf.peak>0){const qx=ix-hm+clamp((hf.peakX+151)/302,0,1)*isz,qz=iy-hm+clamp((hf.peakZ+151)/302,0,1)*isz;g.strokeStyle='#fff';g.lineWidth=1.2;g.beginPath();g.arc(qx,qz,2.3,0,2*PI);g.stroke()}
  for(const cs of ctx.policeExtraCases){
   if(!((cs.wanted>0||cs.missing)&&cs.lastKnown))continue
   const lk=cs.lastKnown,ex=ix-hm+clamp((lk.x+151)/302,0,1)*isz,ez=iy-hm+clamp((lk.z+151)/302,0,1)*isz
   g.fillStyle=cs.seen?'#ffd666':'#ff9f40';g.strokeStyle='#181a20';g.lineWidth=.7;g.beginPath();g.arc(ex,ez,2,0,2*PI);g.fill();g.stroke()
  }
  const qx=ix-hm+clamp((ctx.p.x+151)/302,0,1)*isz,qz=iy-hm+clamp((ctx.p.z+151)/302,0,1)*isz
  g.fillStyle='#ffcb32';g.strokeStyle='#181a20';g.lineWidth=.8;g.beginPath();g.arc(qx,qz,2.4,0,2*PI);g.fill();g.stroke()
  g.restore();g.strokeStyle='rgba(255,255,255,.38)';g.lineWidth=1;g.strokeRect(ix-hm,iy-hm,isz,isz)
 }
 if(ctx.policeMode&&ctx.wanted>0&&ctx.policeCase.field&&ctx.policeCase.field.peak>0){
  const hf=ctx.policeCase.field,hx=hf.peakX-ctx.p.x,hz=hf.peakZ-ctx.p.z
  if(Math.hypot(hx,hz)>36){
   const sx=hx*Math.cos(ctx.yaw)-hz*Math.sin(ctx.yaw),sy=hx*Math.sin(ctx.yaw)+hz*Math.cos(ctx.yaw),a=Math.atan2(sy,sx)
   g.save();g.translate(160+Math.cos(a)*146,160+Math.sin(a)*146);g.rotate(a)
   g.fillStyle='rgba(255,45,58,.92)';g.beginPath();g.moveTo(13,0);g.lineTo(-8,-7);g.lineTo(-8,7);g.closePath();g.fill();g.restore()
  }
 }
 let dx=ctx.counter.x-ctx.p.x,dz=ctx.counter.z-ctx.p.z
 const dir=Math.atan2(dz,dx)+ctx.yaw,range=clamp(Math.hypot(dx,dz)*4,38,120)
 g.save();g.translate(160+range*Math.cos(dir),160+range*Math.sin(dir))
 g.fillStyle='#fff';g.fillRect(-30,-17,60,34);g.fillStyle='#ce1835';g.fillRect(-28,-15,56,30)
 g.textAlign='center';g.font='bold italic 24px Arial';g.fillStyle='white';g.fillText('KFC',0,9);g.restore()
 g.save();g.translate(160,160);g.rotate(ctx.driving?ctx.yaw-ctx.driving.angle:0);g.translate(-160,-160)
 g.fillStyle='#ffcb32';g.strokeStyle='#181a20';g.lineWidth=3
 g.beginPath();g.moveTo(160,137);g.lineTo(174,176);g.lineTo(160,170);g.lineTo(146,176);g.closePath();g.fill();g.stroke();g.restore()
 const si=((Math.round(ctx.p.x/38)%5)+5)%5,sj=((Math.round(ctx.p.z/38)%5)+5)%5
 $('street').textContent=ctx.playerInsideRoom?ctx.playerInsideRoom.name+' · drinnen':ctx.playerInsideShop?ctx.playerInsideShop.shopName+' · drinnen':Math.abs(ctx.p.x-38*Math.round(ctx.p.x/38))<Math.abs(ctx.p.z-38*Math.round(ctx.p.z/38))?['Hafenstrasse','Ringstrasse','Zechenstrasse','Bahnhofstrasse','Stahlstrasse'][si]:['Hafenweg','Nordring','Marktstrasse','Südwall','Parkweg'][sj]
}
let minimapT=0,bigMapT=0,lodT=0,npcSpawnT=2.5
  Object.defineProperties(ctx, {
    "addPing": { configurable: true, enumerable: true, get: () => addPing, set: v => { addPing = v } },
    "bigMapOpen": { configurable: true, enumerable: true, get: () => bigMapOpen, set: v => { bigMapOpen = v } },
    "bigMapT": { configurable: true, enumerable: true, get: () => bigMapT, set: v => { bigMapT = v } },
    "drawBigMap": { configurable: true, enumerable: true, get: () => drawBigMap, set: v => { drawBigMap = v } },
    "drawPingLabel": { configurable: true, enumerable: true, get: () => drawPingLabel, set: v => { drawPingLabel = v } },
    "localPing": { configurable: true, enumerable: true, get: () => localPing, set: v => { localPing = v } },
    "lodT": { configurable: true, enumerable: true, get: () => lodT, set: v => { lodT = v } },
    "minimap": { configurable: true, enumerable: true, get: () => minimap, set: v => { minimap = v } },
    "minimapT": { configurable: true, enumerable: true, get: () => minimapT, set: v => { minimapT = v } },
    "npcSpawnT": { configurable: true, enumerable: true, get: () => npcSpawnT, set: v => { npcSpawnT = v } },
    "pingColorHex": { configurable: true, enumerable: true, get: () => pingColorHex, set: v => { pingColorHex = v } },
    "pings": { configurable: true, enumerable: true, get: () => pings, set: v => { pings = v } },
    "toggleBigMap": { configurable: true, enumerable: true, get: () => toggleBigMap, set: v => { toggleBigMap = v } },
    "updateBigMapInfo": { configurable: true, enumerable: true, get: () => updateBigMapInfo, set: v => { updateBigMapInfo = v } },
    "updatePings": { configurable: true, enumerable: true, get: () => updatePings, set: v => { updatePings = v } },
  })
}
