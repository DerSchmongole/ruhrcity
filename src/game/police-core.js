// police-core: aus dem frueheren Monolith extrahiert. Spielzustand kommt ueber ctx.
import { markActive, $ } from '../ui/dom.js'
import { writeStore } from '../core/storage.js'
import { rnd } from '../core/rng.js'
import { clamp, V, group, box, T, scene, cube, mesh, ball, PI, camera } from '../render/core.js'

export function install(ctx) {

// --- Modus Polizei-Jagd: Fahndungsakte, Zeugen/Notruf, Pathfinding, Beamte ---
let policeMode=false,wanted=0,heat=0,wantedUnseen=0,hp=100,hurt=0,bustedState=false,policeSpawnTimer=0,lastWantedMsg=-10,policeSeen=false,weaponSeenT=0
let wantedCrimeT=-999,wantedMaxStars=0,wantedReason=''
const WANTED_UNSEEN_BASE=16,WANTED_UNSEEN_PER=6,WANTED_AUTO_BASE=90,WANTED_AUTO_PER=35
function wantedUnseenLimit(){return WANTED_UNSEEN_BASE+(wanted||1)*WANTED_UNSEEN_PER}
function wantedAutoLimit(){return WANTED_AUTO_BASE+(wantedMaxStars||wanted||1)*WANTED_AUTO_PER}
function wantedTimeInfo(){return {auto:Math.max(0,wantedAutoLimit()-(ctx.time-wantedCrimeT)),unseen:policeSeen||wanted<=1?0:Math.max(0,wantedUnseenLimit()-wantedUnseen)}}
const policeUnits=[],cops=[],corpses=[],hpMax=100
let lastHurtT=-99,playerLimp=0,playerBlocking=false,fistsMode=true,playerPunch=null,playerPunchCd=0,playerPunchArm=1,playerPunchT=-99
const playerStumps=[]
function freshPlayerLimb(){return {hits:{head:0,torso:0,armL:0,armR:0,legL:0,legR:0},kills:{head:1,torso:2+Math.floor(rnd()*2),armL:2+Math.floor(rnd()*2),armR:2+Math.floor(rnd()*2),legL:3,legR:3},severed:{armL:false,armR:false,legL:false,legR:false}}}
let playerLimb=freshPlayerLimb()
let hudHpLast=-1,hudLowLast=false,hudRegenLast=false,hurtOpShown=-1,hurtVisible=false
const policeCase={state:'idle',lastKnown:null,lastSeen:-99,rolesT:0,backup:0,backupT:-99,profile:null,plan:null,planDirty:true,searched:null,flight:null,weaponAlertT:-99,inspectLk:null,seenPX:0,seenPZ:0,seenT:-99,corpseAlert:0,corpseAlertT:0,corpseSight:null,missing:false,missingCar:null}
// Zusaetzliche Fahndungsorte: je weiterem Spieler im Multiplayer ein eigener Suchfall.
const policeExtraCases=[]
function policeActiveCases(){
 const out=[]
 if(policeMode&&(wanted>0||policeCase.missing))out.push(policeCase)
 if(policeMode)for(const c of policeExtraCases)if((c.wanted>0||c.missing)&&c.lastKnown)out.push(c)
 return out
}
function policeCaseOfUnit(u){return u&&u.focusCase?u.focusCase:policeCase}
function policeCaseWanted(cs){return cs===policeCase?wanted:(cs&&cs.wanted)||0}
function policeCaseSeen(cs){return cs===policeCase?policeSeen:!!(cs&&cs.seen)}
function policeDropCase(cs){
 if(!cs)return
 const i=policeExtraCases.indexOf(cs);if(i>=0)policeExtraCases.splice(i,1)
 for(const u of policeUnits){if(u.focusCase===cs){u.focusCase=null;u.searchPt=null;u.searchCellId=null;u.cordon=false;u.searchStep=0;u.searchLk=null;u._policeRoute=null}}
}
function policePruneRemoteCases(){
 for(let i=policeExtraCases.length-1;i>=0;i--){const c=policeExtraCases[i];if(c.remote&&(!ctx.mpMode||!ctx.mpRemotes.has(c.remoteId)))policeDropCase(c)}
}
// PATROL_ROUTE wird aus dem Karten-Straßengraph erzeugt (siehe buildTrafficNet).
const TYPE_NAMES={mini:'Kleinwagen',sport:'Sportwagen',sedan:'Limousine',sedanSport:'Limousine',sedanWagon:'Kombi',police:'Polizeiwagen',bus:'Bus',truck:'Transporter',tow:'Abschlepper',super:'Supersportwagen',gt:'Coupé',muscle:'Muscle Car',tuner:'Tuner',roadster:'Roadster',bmw:'BMW M4',spectral:'Spectral GT RS',family:'Familienwagen',suv:'SUV',van:'Van',taxi:'Taxi'}
function colorName(hex){
 if(hex==null)return ''
 const r=(hex>>16)&255,g=(hex>>8)&255,b=hex&255,mx=Math.max(r,g,b),mn=Math.min(r,g,b)
 if(mx<60)return 'schwarzes'
 if(mn>200)return 'weißes'
 if(mx-mn<35)return 'graues'
 if(r>g*1.4&&r>b*1.4)return 'rotes'
 if(b>r*1.3&&b>g*1.15)return 'blaues'
 if(g>r*1.2&&g>b*1.1)return 'grünes'
 if(r>150&&g>110&&b<90)return 'gelbes'
 if(r>170&&g>80&&b<70)return 'oranges'
 return 'dunkles'
}
function profileHasTraits(pr){return !!(pr&&pr.traits&&pr.traits.learned)}
function profileKnowsOutfit(pr,id){return !!(pr&&pr.outfits&&pr.outfits.some(o=>o.id===id))}
function learnOutfit(pr,look,silent){
 if(!pr)return false
 look=look||ctx.playerLook()
 if(!pr.outfits)pr.outfits=[]
 const hit=pr.outfits.find(o=>o.id===look.outfit)
 if(hit){hit.t=ctx.time;return false}
 pr.outfits.push({id:look.outfit,name:look.name,desc:look.desc,t:ctx.time})
 pr.updated=ctx.time
 if(!silent&&pr.outfits.length>1)ctx.msg('Polizei kennt jetzt dein Outfit: '+look.name)
 return true
}
function learnTraits(pr,silent){
 if(!pr)return false
 if(!pr.traits)pr.traits={learned:false}
 if(pr.traits.learned){pr.traits.t=ctx.time;return false}
 pr.traits={learned:true,t:ctx.time,skin:true,hair:true,beard:true,build:true,face:true}
 pr.updated=ctx.time
 if(!silent)ctx.msg('Polizei hat deine Merkmale gelernt: Gesicht, Haare, Bart, Statur.')
 return true
}
function learnCar(pr,c){
 if(!pr||!c||c.police||c.tow)return
 if(!pr.cars)pr.cars=[]
 if(!pr.cars.some(k=>k.type===c.type&&k.paint===c.carPaint))pr.cars.push({type:c.type,paint:c.carPaint,t:ctx.time})
 pr.carType=c.type;pr.carPaint=c.carPaint;pr.updated=ctx.time
}
function makeProfile(){
 const c=ctx.driving&&!ctx.driving.police&&!ctx.driving.tow?ctx.driving:null
 const look=ctx.playerLook()
 const pr={outfits:[{id:look.outfit,name:look.name,desc:look.desc,t:ctx.time}],traits:{learned:false},cars:[],carType:null,carPaint:null,updated:ctx.time,first:ctx.time}
 if(c)learnCar(pr,c)
 return pr
}
function profileDesc(){
 const pr=policeCase.profile;if(!pr)return ''
 const parts=[]
 const cs=pr.cars&&pr.cars.length?pr.cars:(pr.carType?[{type:pr.carType,paint:pr.carPaint}]:[])
 if(cs.length){const last=cs[cs.length-1];parts.push(colorName(last.paint)+' '+(TYPE_NAMES[last.type]||'Auto'))}
 if(pr.outfits&&pr.outfits.length)parts.push(pr.outfits.map(o=>o.name).join(' / '))
 if(profileHasTraits(pr))parts.push('Gesicht, Haare, Bart, Statur')
 return parts.join(', ')
}
function profileCheck(u){
 const c=u.car,pr=policeCase.profile
 if(!c||!pr)return null
 const look=ctx.playerLook(),knownOutfit=profileKnowsOutfit(pr,look.outfit),traits=profileHasTraits(pr)
 if(ctx.driving){
  const d=Math.hypot(ctx.driving.x-c.x,ctx.driving.z-c.z)
  if(d<32&&(pr.cars||[]).some(k=>k.type===ctx.driving.type&&(k.paint==null||k.paint===ctx.driving.carPaint)))return {x:ctx.driving.x,z:ctx.driving.z,kind:'car',d}
  if(traits&&d<20&&policeLOS(c,ctx.driving.x,ctx.driving.z))return {x:ctx.driving.x,z:ctx.driving.z,kind:'face',d}
  return null
 }
 const d=Math.hypot(ctx.p.x-c.x,ctx.p.z-c.z),max=knownOutfit?32:traits?20:0
 if(d>max)return null
 if(!policeLOS(c,ctx.p.x,ctx.p.z))return null
 return {x:ctx.p.x,z:ctx.p.z,kind:knownOutfit?'outfit':'face',d}
}
function onOutfitChangeSeen(){
 if(!policeMode||!policeCase.profile)return false
 let seen=false
 for(const o of cops){if(o.copState!=='foot'||o.down||o.dead)continue;const q=o.body.position;if(Math.hypot(ctx.p.x-q.x,ctx.p.z-q.z)<=24&&losClear(q.x,q.y+1.45,q.z,ctx.p.x,1.2,ctx.p.z,.05)){seen=true;break}}
 if(!seen)for(const u of policeUnits){const c=u.car;if(!c)continue;if(Math.hypot(ctx.p.x-c.x,ctx.p.z-c.z)<=28&&policeLOS(c,ctx.p.x,ctx.p.z)){seen=true;break}}
 if(!seen&&(wanted>0||policeCase.missing))for(const o of ctx.people){if(o.isCop||o.down||o.calling)continue;if(Math.hypot(ctx.p.x-o.body.position.x,ctx.p.z-o.body.position.z)<=16&&npcSees(o,ctx.p.x,ctx.p.z)){seen=true;break}}
 if(!seen)return false
 const pr=policeCase.profile
 learnOutfit(pr,ctx.playerLook(),true)
 learnTraits(pr,true)
 pr.updated=ctx.time
 if(wanted>0||policeCase.missing){
  const dir=ctx.playerMotionDir()
  policeCase.lastKnown={x:ctx.p.x,z:ctx.p.z,t:ctx.time};policeCase.lastSeen=ctx.time;policeCase.planDirty=true
  const pv=ctx.playerVelocity()
  policeCase.flight={x:dir.x,z:dir.z,t:ctx.time,vehicle:!!dir.vehicle,source:dir.source,speed:pv.s}
  ctx.probReset(ctx.p.x,ctx.p.z,dir,!!dir.vehicle,{seen:true,newEpoch:true,speed:pv.s})
 }
 ctx.msg('Verkleidung erkannt – die Polizei kennt dein neues Outfit.')
 return true
}
function updateStars(){
 const el=$('stars');if(!el)return
 el.hidden=!policeMode
 el.classList.toggle('on',wanted>0)
 el.classList.toggle('searching',wanted>0&&policeSeen)
 el.classList.toggle('hiddenSeen',wanted>0&&!policeSeen)
 ;[...el.children].forEach((s,i)=>s.classList.toggle('on',i<wanted))
}
function addWanted(points,reason,fresh=true){
 if(!policeMode||bustedState)return
 const before=wanted
 if(points>0){heat=Math.min(15,heat+points);wanted=Math.min(5,Math.max(1,Math.floor(heat/3)))}
 if(fresh)wantedCrimeT=ctx.time
 wantedMaxStars=Math.max(wantedMaxStars,wanted)
 if(reason&&(fresh||!wantedReason))wantedReason=reason
 if(wanted>before){
  wantedUnseen=0;policeSeen=true;updateStars()
  const el=$('stars');if(el){el.classList.remove('bump');void el.offsetWidth;el.classList.add('bump')}
  ctx.msg((reason||'Fahndung')+' · '+wanted+' Stern'+(wanted>1?'e':''))
  ctx.beep(520,.09);ctx.beep(660,.09,.1);ctx.beep(880,.17,.2);lastWantedMsg=ctx.time
 }else if(reason&&ctx.time-lastWantedMsg>2.6){
  lastWantedMsg=ctx.time;ctx.msg(reason)
 }
}
function alertPolice(points,reason,x,z,keepWanted=false,dirInfo=null){
 if(!policeMode||bustedState)return
 policeCase.lastKnown={x,z,t:ctx.time};policeCase.lastSeen=ctx.time
 if(!keepWanted)policeCase.planDirty=true
 if(policeCase.state==='idle'||policeCase.state==='return'||policeCase.state==='patrol')policeCase.state='dispatch'
 if(!policeCase.profile)policeCase.profile=makeProfile()
 learnOutfit(policeCase.profile,ctx.playerLook(),true)
 if(ctx.driving&&!ctx.driving.police&&!ctx.driving.tow)learnCar(policeCase.profile,ctx.driving)
 if(reason&&/Waffe|Bewaffnet|Beamter angegriffen|erschossen/i.test(reason))learnTraits(policeCase.profile,true)
 const dir=dirInfo||ctx.playerMotionDir()
 const f=policeCase.field
 const spd=clamp(+(dir.speed||ctx.playerVelocity().s||0),0,40)
 if(!keepWanted){
  policeCase.flight={x:dir.x,z:dir.z,t:ctx.time,vehicle:!!dir.vehicle,source:dir.source||'alert',speed:spd}
  ctx.probReset(x,z,dir,!!dir.vehicle,{seen:false,newEpoch:true,speed:spd})
 }else{
  const newInfo=!f||!f.seen||ctx.time-(f.sightAt||-99)>1.0
  policeCase.flight={x:dir.x,z:dir.z,t:ctx.time,vehicle:!!dir.vehicle,source:dir.source||'alert',speed:spd}
  ctx.probReset(x,z,dir,!!dir.vehicle,{seen:true,newEpoch:newInfo,speed:spd})
  if(newInfo)policeCase.planDirty=true
 }
 addWanted(points,reason,!keepWanted)
 if(reason&&/gestohlen/i.test(reason))requestBackup('Auto-Klau')
 if(policeCase.profile&&ctx.time-lastWantedMsg<1.2)ctx.msg('Fahndung: '+profileDesc())
}
// Die Polizei merkt, dass sie Hilfe braucht, und fordert Verstaerkung aus der Wache an.
function requestBackup(reason){
 if(!policeMode||bustedState)return
 if(wanted<=0&&!policeCase.missing&&!ctx.people.some(o=>o.calling))return
 if(ctx.time-policeCase.backupT<12)return
 if(policeUnits.length>=8)return
 policeCase.backupT=ctx.time
 policeCase.backup=Math.min(3,(policeCase.backup||0)+1)
 policeSpawnTimer=Math.min(policeSpawnTimer,.8)
 ctx.msg('Verstärkung angefordert!'+(reason?' · '+reason:''))
 ctx.beep(700,.08);ctx.beep(900,.1,.09)
}
// Sichtlinie zwischen zwei Punkten (fuer Zeugen, Polizei und Schuetzen).
function losClear(x0,y0,z0,x1,y1,z1,r=.05,skip=null){
 const dx=x1-x0,dz=z1-z0,d=Math.hypot(dx,dz)
 if(d<.6)return true
 const from=V(x0,y0,z0),dir=V(dx/d,(y1-y0)/d,dz/d)
 for(const b of ctx.obsNear(x0,z0,d+r+2)){
  if(b===skip||(skip&&skip.length&&skip.includes(b))||(b.prop&&b.prop.broken))continue
  if(b.y0>Math.max(y0,y1)+.7)continue
  if(ctx.rayHit(b,from,dir,d,r)<d-.35)return false
 }
 return true
}
function policeLOS(c,tx,tz){
 const skip=[]
 if(c&&c.bounds)skip.push(c.bounds)
 if(ctx.driving&&ctx.driving.bounds&&ctx.driving.bounds!==(c&&c.bounds))skip.push(ctx.driving.bounds)
 const ty=ctx.driving?1.0:1.25
 return losClear(c.x,1.55,c.z,tx,(ctx.driving?ctx.driving.y:ctx.ground(tx,tz))+ty,tz,.05,skip.length?skip:null)
}
// --- Zeugen und Notruf: erst nach dem Anruf steigen die Sterne ---
const callHud=$('callHud')
function npcSees(o,x,z){
 const q=o.body.position
 return losClear(q.x,q.y+1.45,q.z,x,1.0,z,.05,ctx.driving?ctx.driving.bounds:null)
}
function reportCrime(points,reason,x=ctx.p.x,z=ctx.p.z){
 if(!policeMode||bustedState)return
 if(ctx.mpAct){ctx.mpGuestCrime(points,reason,x,z);return}
 if(ctx.mpMode&&ctx.mpRole==='guest'){
  let seen=false
  for(const o of ctx.people){if(!o.netDoll||o.down||o.crash||o.burning||o.crawl||o.calling)continue;const q=o.body.position;if(Math.hypot(q.x-x,q.z-z)<28){seen=true;break}}
  if(!seen){ctx.msg('Niemand hat es gesehen.');return}
  ctx.mpSendAct({a:'crime',points:Math.max(0,Math.min(5,points|0)),reason:String(reason||'Straftat'),x:+x.toFixed(1),z:+z.toFixed(1)});return
 }
 let best=null,bd=29
 for(const o of ctx.people){
  if(o.netDoll||o.down||o.crash||o.burning||o.cop||o.calling||o.crawl)continue
  const q=o.body.position,d=Math.hypot(q.x-x,q.z-z)
  if(d>28||d>=bd)continue
  if(!npcSees(o,x,z))continue
  bd=d;best=o
 }
 if(!best){ctx.msg('Niemand hat es gesehen.');return}
 startCall(best,points,reason,x,z)
}
function makePhone(o){
 if(o.callPhone)return
 const g=group(o.forearms[1],0,-.37,-.03)
 box(g,0x15171c,0,0,0,.055,.11,.02)
 box(g,new T.MeshBasicMaterial({color:0x9fe8ff}),0,.01,-.012,.042,.07,.006)
 o.callPhone=g;g.visible=false
 const c=document.createElement('canvas');c.width=128;c.height=64;const k=c.getContext('2d')
 k.fillStyle='#101319d9';k.beginPath();k.roundRect(8,8,112,48,12);k.fill()
 k.strokeStyle='#ffcb32';k.lineWidth=3;k.stroke()
 k.fillStyle='#ffcb32';k.font='bold 30px Arial';k.textAlign='center';k.textBaseline='middle';k.fillText('112',64,33)
 const t=new T.CanvasTexture(c);t.colorSpace=T.SRGBColorSpace
 const s=new T.Sprite(new T.SpriteMaterial({map:t,transparent:true,depthWrite:false,depthTest:false}))
 s.scale.set(.9,.45,1);s.renderOrder=9;scene.add(s);s.visible=false;o.callIcon=s
}
function startCall(o,points,reason,x,z,fast){
 if(o.netDoll){
  if(ctx.time-(o._netCallT||-99)<2.5)return
  o._netCallT=ctx.time
  ctx.mpSendAct({a:'crime',points:Math.max(0,Math.min(5,points|0)),reason:String(reason||'Straftat'),x:+(isFinite(x)?x:ctx.p.x).toFixed(1),z:+(isFinite(z)?z:ctx.p.z).toFixed(1)})
  return
 }
 makePhone(o)
 const dir=ctx.playerMotionDir()
 o.calling={t:0,dur:fast?1.6:4,points,reason,x,z,dir:{x:dir.x,z:dir.z,t:ctx.time,vehicle:!!dir.vehicle,source:dir.source}}
 o.panic=0;o.callPhone.visible=true;o.callIcon.visible=true
 ctx.msg('Zeuge ruft die Polizei …')
 ctx.beep(760,.07);ctx.beep(760,.07,.14)
}
function endCall(o,ok){
 const c=o.calling;if(!c)return
 if(o.netDoll){o.calling=null;return}
 o.calling=null
 if(o.callPhone)o.callPhone.visible=false
 if(o.callIcon)o.callIcon.visible=false
 o.panic=6
 if(ok){if(c.reason==='Leichenfund')ctx.policeCorpseFound(c.x,c.z);else alertPolice(c.points,c.reason,c.x,c.z,false,c.dir)}
 else ctx.msg('Anruf abgebrochen.')
}
function witnessTick(dt){
 let active=null,left=0
 for(const o of ctx.people){
  if(o.netDoll)continue
  if(!o.calling)continue
  const c=o.calling,q=o.body.position
  c.t+=dt
  if(o.down||o.crash||o.burning||Math.hypot(ctx.p.x-q.x,ctx.p.z-q.z)<2.1){endCall(o,false);continue}
  if(!active||c.t>active.t){active=c;left=Math.max(0,c.dur-c.t)}
  if(o.callIcon)o.callIcon.position.set(q.x,q.y+2.05+.05*Math.sin(ctx.time*5),q.z)
  if(c.t>=c.dur)endCall(o,true)
 }
 if(callHud){
  if(active){callHud.hidden=false;callHud.textContent='Notruf läuft … noch '+left.toFixed(1)+' s'}
  else callHud.hidden=true
 }
}
// --- Beamte: echte Personen, im Auto sichtbar und abschiessbar ---
const copMat=new T.MeshLambertMaterial({color:0x1c2f5e}),copMatD=new T.MeshLambertMaterial({color:0x142246}),copGold=new T.MeshLambertMaterial({color:0xf4b637})
function dressOfficer(o){
 const add=(parent,geo,mat,x,y,z,w,h,d)=>{const m=new T.Mesh(geo,mat);m.position.set(x,y,z);m.scale.set(w,h,d);parent.add(m);return m}
 add(o.torso,new T.CylinderGeometry(.245,.215,.62,14),copMat,0,.32,0,1,1,.68)
 add(o.torso,new T.CylinderGeometry(.25,.25,.09,14),copMatD,0,.06,0,1,1,.7)
 add(o.torso,cube,copMatD,0,.46,0,.36,.05,.27)
 add(o.torso,cube,copGold,0,.44,-.135,.07,.07,.02)
 for(let i=0;i<2;i++){
  add(o.arms[i],new T.CylinderGeometry(.078,.072,.34,10),copMat,0,-.17,0,1,1,1)
  add(o.forearms[i],new T.CylinderGeometry(.07,.062,.28,10),copMat,0,-.15,0,1,1,1)
 }
 add(o.head,new T.CylinderGeometry(.108,.112,.075,14),copMatD,0,.145,.005,1,1,1)
 add(o.head,cube,copMatD,0,.118,-.115,.19,.022,.13)
 add(o.head,cube,copGold,0,.16,-.108,.05,.035,.02)
 const gun=group(o.forearms[1],0,-.37,-.05)
 box(gun,0x1b1b23,0,0,-.08,.045,.07,.2)
 o.weaponGroup=gun;o.weapon='gun'
 return o
}
function makeOfficer(unit,seat){
 const o=ctx.pedestrian()
 dressOfficer(o)
 o.isCop=true;o.copState='car';o.unit=unit;o.seat=seat;o.copPath=null;o.copPathI=0;o.copT=0;o.copFire=.8+rnd()*1.2
 o.copFight=null;o.meleeCd=0;o.boxHp=85
 o.body.scale.setScalar(1.0)
 ctx.people.push(o);cops.push(o)
 return o
}
function removeOfficer(o){
 if(!o||o._removed)return
 o._removed=true
 const i=ctx.people.indexOf(o);if(i>=0)ctx.people.splice(i,1)
 const j=cops.indexOf(o);if(j>=0)cops.splice(j,1)
 const k=corpses.findIndex(c=>c.o===o);if(k>=0)corpses.splice(k,1)
 if(o.callPhone&&o.callPhone.parent)o.callPhone.parent.remove(o.callPhone)
 if(o.callIcon)scene.remove(o.callIcon)
 scene.remove(o.body)
}
function markCopDead(o){
 if(!o||o.copState==='dead')return
 o.copState='dead';o.unit=null
 if(!corpses.some(c=>c.o===o))corpses.push({o,t:0})
}
function corpseTick(dt){
 for(let i=corpses.length-1;i>=0;i--){
  const c=corpses[i];c.t+=dt
  if(c.t>=ctx.CORPSE_RESET||!ctx.people.includes(c.o)){removeOfficer(c.o);corpses.splice(i,1)}
 }
 if(!policeMode)return
 for(const o of ctx.people){
  if(o.netDoll||!o.dead||o.reportedCorpse||o.crash||o.inVehicle)continue
  if((o.down||0)<.8||(o.down||0)>ctx.CORPSE_RESET-2)continue
  const q=o.body.position
  let seer=false
  for(const c of cops){
   if(c===o||c.down||c.dead||c.copState==='car')continue
   const cq=c.body.position
   if(Math.hypot(cq.x-q.x,cq.z-q.z)<27&&losClear(cq.x,1.5,cq.z,q.x,.45,q.z,.05,null)){seer=true;break}
  }
  if(!seer)for(const u of policeUnits){
   if(!u.car)continue
   if(Math.hypot(u.car.x-q.x,u.car.z-q.z)<15&&policeLOS(u.car,q.x,q.z)){seer=true;break}
  }
  if(seer){o.reportedCorpse=true;ctx.policeCorpseFound(q.x,q.z);continue}
  if(ctx.time-(o._corpseCallT||-99)>3.2){
   for(const w of ctx.people){
    if(w===o||w.isCop||w.down||w.crash||w.burning||w.insideShop||w.calling||w.inVehicle||w.fight||w.carTask)continue
    const d=Math.hypot(w.body.position.x-q.x,w.body.position.z-q.z)
    if(d<10&&npcSees(w,q.x,q.z)){o._corpseCallT=ctx.time;o.reportedCorpse=true;startCall(w,0,'Leichenfund',q.x,q.z,true);break}
   }
  }
 }
}
function makeDriver(parent,seat,ext){
 const g=group(parent,seat.x,seat.y-.02,seat.z)
 mesh(g,cube,0x23252d,0,.22,0,.34,.46,.24)
 const head=group(g,0,.56,0)
 mesh(head,ball,0x8a5a3c,0,0,0,.2,.24,.2)
 mesh(head,cube,0x1a1414,0,.09,.02,.21,.1,.22)
 const arms=[]
 for(const s of [-1,1]){
  const a=group(g,s*.2,.38,-.05)
  mesh(a,cube,0x23252d,0,-.13,-.12,.1,.34,.1).rotation.x=.9
  arms.push(a)
 }
 return {g,head,arms,phase:rnd()*6}
}
function animDriver(d,dt,steer=0,speed=0){
 if(!d)return
 d.phase+=dt*(2+Math.min(8,Math.abs(speed)))
 d.head.rotation.y=Math.sin(ctx.time*1.3+d.phase*.2)*.22
 d.head.rotation.x=Math.sin(ctx.time*2.1+d.phase)*.04
 d.g.rotation.z=Math.sin(ctx.time*3.1+d.phase)*.012
 d.arms[0].rotation.x=Math.sin(ctx.time*2.4+d.phase)*.06-steer*.25
 d.arms[1].rotation.x=-Math.sin(ctx.time*2.4+d.phase)*.06-steer*.25
}
function seatOfficer(o,dt){
 const u=o.unit,c=u&&u.car
 if(!c||o.copState!=='car')return
 const seat=c.seat||{x:.36,y:.55,z:-.12}
 const lx=o.seat?-seat.x:seat.x,lz=seat.z||-.12
 c.body.updateMatrixWorld(true)
 const wp=c.body.localToWorld(V(lx,(seat.y||.55)-.85,lz))
 o.body.position.copy(wp)
 o.body.rotation.y=c.angle
 o.rig.position.set(0,0,0);o.rig.rotation.set(0,0,0)
 o.torso.rotation.set(0,0,0);o.head.rotation.set(0,0,0)
 for(let i=0;i<2;i++){
  const L=o.legs[i]
  L.leg.rotation.set(1.35,0,0);L.shin.rotation.set(-1.25,0,0);L.foot.rotation.set(0,0,0)
  o.arms[i].rotation.set(1.25,0,i?-.22:.22);o.forearms[i].rotation.set(-.35,0,0)
 }
 if(o.copFire>0&&o.copFire<.18)o.forearms[1].rotation.x=.2
 // Leichte Lenk-, Kopf- und Wackelbewegung passend zur Fahrt.
 const sp=Math.hypot(c.vx||0,c.vz||0)
 o.head.rotation.y=Math.sin(ctx.time*1.6+(o.seat?1.7:0))* .24
 o.head.rotation.x=Math.sin(ctx.time*2.2+(o.seat?0:1))* .05
 o.torso.rotation.z=Math.sin(ctx.time*3.4+(o.seat?0:2))* .025
 o.arms[0].rotation.x=1.25+Math.sin(ctx.time*2.6+(o.seat?0:1))*.07
 o.arms[1].rotation.x=1.25+Math.sin(ctx.time*2.8+(o.seat?1:0))*.08
 if(sp>1)o.rig.position.y=Math.sin(ctx.time*9+(o.seat?0:2))*.012
}
function exitOfficer(o){
 if(o.copState!=='car')return
 const u=o.unit,c=u&&u.car
 o.copState='foot'
 if(!c)return
 const co=Math.cos(c.angle),si=Math.sin(c.angle),side=o.seat?1:-1
 let x=c.x+co*side*(c.bounds.w+.55)+si*.3,z=c.z-si*side*(c.bounds.w+.55)+co*.3
 const sep=ctx.separate(x,z,.34,1.6);x=sep[0];z=sep[1]
 o.body.position.set(x,ctx.ground(x,z),z)
 o.rig.position.set(0,0,0);o.rig.rotation.set(0,0,0)
 o.copPath=null;o.copPathI=0;o.copT=0
}
function officerShoot(o,from,dist){
 o.copFire=.9+rnd()*.9
 const to=V(ctx.p.x+(rnd()-.5)*.5,(ctx.driving?1.0:1.05)+rnd()*.5,ctx.p.z+(rnd()-.5)*.5)
 ctx.bulletTrace(from,to,.17)
 ctx.burst(from,V(0,.4,0),.12,.26,0xffd27a,'spark')
 ctx.bang()
 if(rnd()<clamp(.74-dist*.021,.18,.64)){
  const r=rnd(),part=r<.055?'head':r<.6?'torso':r<.76?'armR':r<.88?'armL':r<.95?'legL':'legR'
  hitPlayerPart(part,10,from)
 }
}
function copTick(o,dt){
 if(o.copState==='car'){seatOfficer(o,dt);return}
 if(o.down||o.dead){markCopDead(o);return}
 const missActive=!!(policeCase.missing&&o.unit&&o.unit.focusCase&&(o.unit.focusCase.missing||o.unit.focusCase===policeCase))
 if(!o.unit||o.unit.mode==='return'||(wanted===0&&!missActive)){
  o.copT-=dt
  if(o.copT<=0){
   o.copT=1.2
   o.copPath=ctx.findPath(ctx.navFoot,o.body.position.x,o.body.position.z,ctx.STATION.x+7,ctx.STATION.z+2,.45)
   o.copPathI=0
  }
  if(o.copPath&&o.copPathI<o.copPath.length){
   const [tx,tz]=o.copPath[o.copPathI],q=o.body.position,dx=tx-q.x,dz=tz-q.z,d=Math.hypot(dx,dz)
   if(d<.6)o.copPathI++
   else{const sp=Math.min(d,4.4*dt),sep=ctx.separate(q.x+dx/d*sp,q.z+dz/d*sp,.34,1.6);q.x=sep[0];q.z=sep[1];q.y=ctx.ground(q.x,q.z);o.body.rotation.y=Math.atan2(-dx,-dz);ctx.pedestrianStride(o,4.4,dt)}
  }else if(Math.hypot(o.body.position.x-(ctx.STATION.x+7),o.body.position.z-(ctx.STATION.z+2))<3.5){
   const u=o.unit;removeOfficer(o);if(u)u.officers=u.officers.filter(x=>x!==o)
  }
  return
 }
 const q=o.body.position
 if(o.copFight){
  const cf=o.copFight,dx=ctx.p.x-q.x,dz=ctx.p.z-q.z,d=Math.hypot(dx,dz)||.001
  if(ctx.driving||bustedState||d>12||!o.unit||o.unit.mode==='return'){o.copFight=null}
  else{
   cf.t+=dt;cf.stun=Math.max(0,(cf.stun||0)-dt);cf.cd-=dt
   o.body.rotation.y=Math.atan2(-dx,-dz)
   if(cf.stun<=0){
    if(cf.wind>0){
     cf.wind-=dt
     if(cf.wind<=0){
      const fwx=-Math.sin(o.body.rotation.y),fwz=-Math.cos(o.body.rotation.y)
      if(d<2.2&&(dx*fwx+dz*fwz)/d>.25&&!bustedState){
       if(playerBlocking&&fistsMode&&!ctx.driving){ctx.beep(235,.06);ctx.shake=Math.max(ctx.shake,.14);ctx.burst(V(ctx.p.x-fwx*.15,1.32,ctx.p.z-fwz*.15),V(-fwx*.5,.3,-fwz*.5),.2,.035,0xffd890,'spark')}
       else{damagePlayer(5+rnd()*4,'generic');ctx.shake=Math.max(ctx.shake,.28);ctx.beep(112,.08);ctx.breath(.01,.09,true);ctx.burst(V(ctx.p.x,1.2,ctx.p.z),V((rnd()-.5)*1.4,.5,(rnd()-.5)*1.4),.25,.04,0xa30a12,'blood')}
      }
      cf.cd=.62+rnd()*.32;cf.wind=0
     }
    }else if(d>1.32){
     const sp=Math.min(d-1.15,3.5*dt),sep=ctx.separate(q.x+dx/d*sp,q.z+dz/d*sp,.34,1.6)
     q.x=sep[0];q.z=sep[1];q.y=ctx.ground(q.x,q.z);ctx.pedestrianStride(o,3.5,dt)
    }else if(cf.cd<=0){cf.wind=.3}
   }
   const guard=cf.wind<=0
   for(let i=0;i<2;i++){
    let ax=guard?1.15:1.55,fx=guard?1.55:1.35
    if(cf.wind>0){const k=1-cf.wind/.3;ax=k<.4?.65:1.92;fx=k<.4?2.05:.22}
    o.arms[i].rotation.set(ax,0,i?.25:-.25);o.forearms[i].rotation.set(fx,0,0)
   }
   if(cf.stun>0){o.torso.rotation.x=.1;o.rig.position.y=0}
   o.copFire=Math.max(o.copFire,.25)
   return
  }
 }
 const ocs=(o.unit&&o.unit.focusCase&&(o.unit.focusCase===policeCase||o.unit.focusCase.wanted>0||o.unit.focusCase.missing))?o.unit.focusCase:policeCase
 const csLocal=ocs===policeCase
 o.losT=(o.losT||0)-dt
 if(o.losT<=0){o.losT=.2;o.seenCache=csLocal&&policeSeen&&losClear(q.x,q.y+1.45,q.z,ctx.p.x,(ctx.driving?ctx.driving.y:ctx.ground(ctx.p.x,ctx.p.z))+1.1,ctx.p.z,.05,ctx.driving?ctx.driving.bounds:null)}
 const seen=csLocal&&o.seenCache
 let tx,tz
 if(seen){tx=ctx.p.x;tz=ctx.p.z;o.searchPt=null;o.searchStep=0;o.searchCellId=null}
 else if(ocs.lastKnown){
  const lk=ocs.lastKnown
  const total=Math.max(1,policeUnits.length*3+cops.filter(c=>c.copState==='foot'&&!c.unit).length)
  const slot=o.unit?((o.unit.role||0)*3+1+(o.seat||0)):(policeUnits.length*3+(o.searchSlot||0))
  if(!o.searchPt||Math.hypot(q.x-o.searchPt.x,q.z-o.searchPt.z)<2.4||ctx.time>(o.searchT||0)||o.searchLk!==lk||ctx.planCellDepleted(o.searchCellId,ocs)){
   o.searchPt=ctx.pickPoliceSearchPoint(o,slot,total,o.searchStep||0,'foot',ocs)
   o.searchStep=(o.searchStep||0)+1;o.searchT=ctx.time+6+rnd()*3.5;o.searchLk=lk
  }
  tx=o.searchPt.x;tz=o.searchPt.z
 }else{tx=q.x;tz=q.z}
 const dist=Math.hypot(ctx.p.x-q.x,ctx.p.z-q.z)
 o.copT-=dt
 if(o.copT<=0||!o.copPath){
  o.copT=.9+rnd()*.4
  o.copPath=ctx.findPath(ctx.navFoot,q.x,q.z,tx,tz,.45);o.copPathI=0
 }
 let moved=false
 if(o.copPath&&o.copPathI<o.copPath.length){
  const [wx,wz]=o.copPath[o.copPathI],dx=wx-q.x,dz=wz-q.z,d=Math.hypot(dx,dz)
  if(d<.55)o.copPathI++
  else{
   const sp=Math.min(d,4.6*dt),sep=ctx.separate(q.x+dx/d*sp,q.z+dz/d*sp,.34,1.6)
   q.x=sep[0];q.z=sep[1];q.y=ctx.ground(q.x,q.z);o.body.rotation.y=Math.atan2(-dx,-dz);ctx.pedestrianStride(o,4.6,dt);moved=true
  }
 }
 if(!moved){o.rig.position.y=0;ctx.pedestrianStride(o,0,dt)}
 if(seen&&csLocal&&dist<30){
  const dx=ctx.p.x-q.x,dz=ctx.p.z-q.z,dl=Math.hypot(dx,dz)||1
  o.body.rotation.y=Math.atan2(-dx,-dz)
  o.arms[1].rotation.set(1.45,0,-.2);o.forearms[1].rotation.set(-.3,0,0)
  o.arms[0].rotation.set(1.2,0,.35);o.forearms[0].rotation.set(-.5,0,0)
  o.copFire-=dt
  if(o.copFire<=0&&wanted>=1){
   const from=o.body.localToWorld(V(.22,1.35,-.55))
   officerShoot(o,from,dist)
  }
 }
 if(csLocal&&!ctx.driving&&!bustedState&&dist<1.6&&!o.down)busted('arrest')
}
// --- Polizeiautos: Pathfinding, Kollektiv, Rueckkehr zur Wache ---
function playerArmed(){return !fistsMode&&ctx.active===0&&!ctx.driving&&!bustedState}
function policeCanIdentify(x,z,isCar){
 const pr=policeCase.profile
 if(ctx.driving&&ctx.driving.missing&&ctx.driving.ownerName&&ctx.driving.ownerName!==ctx.playerOwnerName()&&Math.hypot(ctx.driving.x-x,ctx.driving.z-z)<(isCar?46:28))return true
 if(!pr)return false
 if(ctx.driving){
  const d=Math.hypot(ctx.driving.x-x,ctx.driving.z-z)
  if(isCar&&(pr.cars||[]).some(k=>k.type===ctx.driving.type&&(k.paint==null||k.paint===ctx.driving.carPaint)))return true
  if(d<(isCar?16:14))return true
  return profileHasTraits(pr)&&d<(isCar?20:14)
 }
 const d=Math.hypot(ctx.p.x-x,ctx.p.z-z)
 if(profileKnowsOutfit(pr,ctx.currentOutfit))return true
 if(d<(isCar?16:20))return true
 return profileHasTraits(pr)&&d<(isCar?16:24)
}
function policeCanSee(){
 for(const u of policeUnits){
  const c=u.car
  if(!c||c.disabled||!u.officers.some(o=>o.copState==='car'))continue
  const co=Math.cos(c.angle),si=Math.sin(c.angle),dx=ctx.p.x-c.x,dz=ctx.p.z-c.z,d=Math.hypot(dx,dz)
  if(d<1.8&&policeCanIdentify(c.x,c.z,true))return true
  if(d>58)continue
  const fx=-si,fz=-co
  if((dx*fx+dz*fz)/d<-.25)continue
  if(!policeLOS(c,ctx.p.x,ctx.p.z))continue
  if(policeCanIdentify(c.x,c.z,true))return true
 }
 for(const o of cops){
  if(o.copState!=='foot'||o.down||o.dead)continue
  const q=o.body.position,dx=ctx.p.x-q.x,dz=ctx.p.z-q.z,d=Math.hypot(dx,dz)
  if(d>42)continue
  if(d>2){const fx=-Math.sin(o.body.rotation.y),fz=-Math.cos(o.body.rotation.y);if((dx*fx+dz*fz)/d<-.25)continue}
  if(!losClear(q.x,q.y+1.45,q.z,ctx.p.x,(ctx.driving?ctx.driving.y:ctx.ground(ctx.p.x,ctx.p.z))+1.1,ctx.p.z,.05,ctx.driving?ctx.driving.bounds:null))continue
  if(policeCanIdentify(q.x,q.z,false))return true
 }
 return false
}
function policeUpdateKnowledge(){
 const pr=policeCase.profile;if(!pr)return
 const tx=ctx.driving?ctx.driving.x:ctx.p.x,tz=ctx.driving?ctx.driving.z:ctx.p.z,ty=ctx.driving?1+ctx.driving.y:1.2
 let close=false
 for(const o of cops){if(o.copState!=='foot'||o.down||o.dead)continue;const q=o.body.position;if(Math.hypot(tx-q.x,tz-q.z)<=22&&losClear(q.x,q.y+1.45,q.z,tx,ty,tz,.05,ctx.driving?ctx.driving.bounds:null)){close=true;break}}
 if(!close)for(const u of policeUnits){const c=u.car;if(!c)continue;const d=Math.hypot(tx-c.x,tz-c.z);if(d<20&&policeLOS(c,tx,tz)){close=true;break}}
 if(!close)return
 if(!profileHasTraits(pr))learnTraits(pr)
 const look=ctx.playerLook()
 if(!profileKnowsOutfit(pr,look.outfit)){learnOutfit(pr,look,true);ctx.msg('Polizei erkennt dich trotz neuer Kleidung und merkt sich: '+look.name)}
}
function checkWeaponSeen(){
 if(!policeMode||bustedState||!playerArmed())return
 let seerCop=null,seerUnit=null,seerDist=999
 for(const o of cops){
  if(o.copState!=='foot'||o.down||o.dead)continue
  const q=o.body.position,d=Math.hypot(ctx.p.x-q.x,ctx.p.z-q.z)
  if(d>40||!losClear(q.x,q.y+1.45,q.z,ctx.p.x,1.2,ctx.p.z,.05))continue
  if(d<seerDist){seerDist=d;seerCop=o;seerUnit=null}
 }
 if(!seerCop)for(const u of policeUnits){
  const c=u.car;if(!c||c.disabled)continue
  const d=Math.hypot(ctx.p.x-c.x,ctx.p.z-c.z)
  if(d>44||!policeLOS(c,ctx.p.x,ctx.p.z))continue
  if(d<seerDist){seerDist=d;seerUnit=u;seerCop=null}
 }
 if(seerCop||seerUnit){
  if(!policeCase.profile)policeCase.profile=makeProfile()
  const pr=policeCase.profile
  learnOutfit(pr,ctx.playerLook(),true)
  learnTraits(pr,true)
  if(ctx.driving&&!ctx.driving.police&&!ctx.driving.tow)learnCar(pr,ctx.driving)
  if(ctx.time-(policeCase.weaponAlertT||-99)>2.5){
   policeCase.weaponAlertT=ctx.time
   const keep=wanted>0
   alertPolice(keep?0:1,'Bewaffneter Täter',ctx.p.x,ctx.p.z,keep)
   if(wanted<1){wanted=1;updateStars()}
   policeCase.state='engaged'
   requestBackup('Bewaffneter Täter')
  }
  if(seerUnit&&seerDist<34){
   const u=seerUnit;u.mode='foot';u.inspect=0;u.searchPt=null
   for(const o of u.officers)if(o.copState==='car'&&!o.down&&!o.dead)exitOfficer(o)
  }
  return
 }
 let witness=null,wd=27
 for(const o of ctx.people){
  if(o.isCop||o.down||o.crash||o.burning||o.crawl)continue
  const q=o.body.position,d=Math.hypot(ctx.p.x-q.x,ctx.p.z-q.z)
  if(d>26)continue
  if(!npcSees(o,ctx.p.x,ctx.p.z))continue
  if(d<24&&d<26)o.panic=Math.max(o.panic,6)
  if(!o.calling&&d<wd){wd=d;witness=o}
 }
 if(witness)startCall(witness,1,'Bewaffneter Täter',ctx.p.x,ctx.p.z,true)
}
function freeBay(){
 const bays=(ctx.MAP.spawn&&ctx.MAP.spawn.bays)||ctx.STATION.bayZ.map(z=>({x:ctx.STATION.bayX,z}))
 for(const b of bays){
  const near=ctx.cars.filter(c=>Math.hypot(c.x-b.x,c.z-b.z)<3.2)
  for(const c of near)if(c.abandoned||c.disabled)ctx.requestTow(c,1)
  if(near.length)continue
  if(policeUnits.some(u=>u.car&&Math.hypot(u.car.x-b.x,u.car.z-b.z)<3.2))continue
  return b.z
 }
 return null
}
function policeSpawnPose(){
 if(!ctx.TRAFFIC)return null
 const cands=[]
 for(const n of ctx.TRAFFIC.nodes){
  if(n.hw<3||!n.edges.length)continue
  for(const e of n.edges){
   const hw=Math.min(n.hw,e.to.hw||n.hw);if(hw<3)continue
   for(const t of [13,18,23]){
    if(t>e.len-11)continue
    const off=Math.min(2.3,Math.max(.8,hw-.75)),x=n.x+e.dx*t-e.dz*off,z=n.z+e.dz*t+e.dx*off
    const dSt=Math.hypot(x-ctx.STATION.x,z-ctx.STATION.z)
    if(dSt<15||dSt>90||!ctx.trafficOnRoad(x,z))continue
    cands.push({x,z,ang:Math.atan2(-e.dx,-e.dz),d:dSt+rnd()*6})
   }
  }
 }
 cands.sort((a,b)=>a.d-b.d)
 for(const q of cands.slice(0,48)){
  if(Math.hypot(q.x-ctx.p.x,q.z-ctx.p.z)<26)continue
  if(ctx.cars.some(c=>Math.hypot(c.x-q.x,c.z-q.z)<9.5))continue
  if(ctx.people.some(o=>!o.inVehicle&&Math.hypot(o.body.position.x-q.x,o.body.position.z-q.z)<5))continue
  return q
 }
 return null
}
function policeReservePose(zones){
 if(!ctx.TRAFFIC||!zones||!zones.length)return null
 const cands=[]
 for(const n of ctx.TRAFFIC.nodes){
  if(n.hw<3||!n.edges.length)continue
  for(const e of n.edges){
   const hw=Math.min(n.hw,e.to.hw||n.hw);if(hw<3)continue
   for(const t of [13,18,23]){
    if(t>e.len-11)continue
    const off=Math.min(2.3,Math.max(.8,hw-.75)),x=n.x+e.dx*t-e.dz*off,z=n.z+e.dz*t+e.dx*off
    if(Math.abs(x)>ctx.WORLD_LIM-6||Math.abs(z)>ctx.WORLD_LIM-6||!ctx.trafficOnRoad(x,z))continue
    let ok=true,bd=1e9
    for(const zz of zones){const dd=Math.hypot(x-zz.x,z-zz.z);if(dd<=zz.R+28){ok=false;break}bd=Math.min(bd,dd-zz.R)}
    if(!ok)continue
    const dp=Math.hypot(x-ctx.p.x,z-ctx.p.z);if(dp<26)continue
    if(ctx.cars.some(c=>Math.hypot(c.x-x,c.z-z)<9.5))continue
    if(ctx.people.some(o=>!o.inVehicle&&Math.hypot(o.body.position.x-x,o.body.position.z-z)<5))continue
    cands.push({x,z,ang:Math.atan2(-e.dx,-e.dz),score:Math.abs(bd-45)+rnd()*14+dp*.05})
   }
  }
 }
 if(!cands.length)return null
 cands.sort((a,b)=>a.score-b.score)
 return cands[0]
}

function spawnPolice(patrol,zones){
 if(policeUnits.length>=12)return false
 const pose=(zones&&zones.length?policeReservePose(zones):null)||policeSpawnPose()
 if(!pose)return false
 const c=ctx.car(pose.x,pose.z,1,'police')
 if(!c)return false
 const ang=pose.ang
 c.angle=ang;c.body.rotation.y=ang;Object.assign(c.bounds,{x:c.x,z:c.z,angle:ang})
 c.y=ctx.ground(c.x,c.z)-.013;c.body.position.set(c.x,c.y,c.z)
 c.police=true;c.loose=false;c.aiTraffic=false
 const m0=new T.MeshBasicMaterial({color:0x16337a}),m1=new T.MeshBasicMaterial({color:0xff2d3a})
   mesh(c.body,cube,m0,-.4,c.bounds.h+.07,.18,.56,.15,.28)
   mesh(c.body,cube,m1,.4,c.bounds.h+.07,.18,.56,.15,.28)
  let role=0;while(policeUnits.some(v=>v.role===role))role++
 const u={car:c,D:{...ctx.DRIVE,maxSteerAngle:1.08,maxSpeed:15.6+wanted*1.25,accel:10.6,halfWidth:c.bounds.w,halfLength:c.bounds.d},
  stuck:0,rev:0,matBlue:m0,matRed:m1,mode:'car',officers:[],path:null,pathI:0,pathT:0,goal:null,role,searchT:0,searchPt:null,searchStep:0,searchLk:null,_searchUsed:null,
  patrol:!!patrol,reserve:false,reserveSlot:null,reserveTurn:0,focusCase:null,routeI:Math.floor(rnd()*ctx.PATROL_ROUTE.length),inspect:0,inspectDone:false,profileT:0,
  barrierUsed:false,barrier:null,barrierGoal:null,barrierReadyAt:0}
 u.officers.push(makeOfficer(u,0),makeOfficer(u,1))
 policeUnits.push(u)
 return true
}
// Ein Polizeiauto, das ausfaellt oder dessen Besatzung aussteigt, wird nicht
// dauerhaft im Strassenbild abgestellt: Es wird fuer die Einsatzkraefte-Reinigung
// vorgemerkt und verschwindet spaetestens beim Ende des Einsatzes.
function dropCarFromTow(c){
 if(!c)return
 c.towRequested=false
 const q=ctx.towQueue
 if(q)for(let i=q.length-1;i>=0;i--)if(q[i]===c)q.splice(i,1)
 for(const t of [...(ctx.towTrucks||[])])if(t.target===c||t.loaded===c){try{ctx.removeTow(t)}catch{}}
}
function severUnitBarrier(u){
 if(!u)return
 u.barrierGoal=null
 const b=u.barrier
 if(b){
  if(b.unit===u)b.unit=null
  if(b.car===u.car)b.car=null
  u.barrier=null
 }
}
function retirePoliceCar(u,delay=10){
 if(!u)return null
 const c=u.car
 // Alte Insassen nie im Fahrzeugzustand zuruecklassen: sie steigen aus und
 // laufen als Fussbeamte weiter, auch wenn retirePoliceCar direkt aufgerufen wird.
 for(const o of u.officers||[])if(o.copState==='car'&&!o.down&&!o.dead)ctx.exitOfficer(o)
 u.car=null
 if(u.mode==='car')u.mode='foot'
 severUnitBarrier(u)
 if(!c)return null
 if(c===ctx.driving){c.police=false;return null}
 c.retiredPolice=true;c.abandoned=true;c.police=false;c.loose=false;c.aiTraffic=false;c.parked=false;c.settled=false
 c.vx=0;c.vz=0;c.yawRate=0;c.speed=0;c.steer=0
 c.towRequested=false
 c.policeCleanupAt=Math.max(c.policeCleanupAt||0,ctx.time+delay)
 dropCarFromTow(c)
 return c
}
function scrapPoliceCar(c){
 if(!c||c._scrapped)return
 dropCarFromTow(c)
 for(let i=(ctx.wrecks||[]).length-1;i>=0;i--)if(ctx.wrecks[i].c===c)ctx.wrecks.splice(i,1)
 try{ctx.scrapCar(c)}catch{}
}
function policeCleanupTick(hasCase){
 const active=hasCase!==undefined?!!hasCase:policeActiveCases().length>0
 for(const c of [...ctx.cars]){
  if(!c||c._scrapped||c===ctx.driving)continue
  // Nur ehemalige Polizeiautos aufraeumen, nie zivile abgestellte Autos.
  if(!c.retiredPolice||!c.abandoned)continue
  if(!Number.isFinite(c.policeCleanupAt))c.policeCleanupAt=ctx.time+8
  if(active&&ctx.time<c.policeCleanupAt)continue
  scrapPoliceCar(c)
 }
}
function abandonPoliceUnit(u){
 if(!u||u._removed)return
 u._removed=true
 const i=policeUnits.indexOf(u);if(i>=0)policeUnits.splice(i,1)
 for(const o of u.officers){o.unit=null;if(o.down||o.dead)markCopDead(o)}
 u.officers.length=0
 retirePoliceCar(u,10)
}
function removePolice(u){
 if(!u||u._removed)return
 u._removed=true
 const i=policeUnits.indexOf(u);if(i>=0)policeUnits.splice(i,1)
 for(const o of [...u.officers])removeOfficer(o)
 u.officers.length=0
 const c=u.car
 if(!c){severUnitBarrier(u);return}
 if(c.disabled||c.abandoned||c.wreck){retirePoliceCar(u,8);return}
 u.car=null
 severUnitBarrier(u)
 c.police=false
 const bi=ctx.obstacles.indexOf(c.bounds);if(bi>=0)ctx.obstacles.splice(bi,1)
   const ci=ctx.cars.indexOf(c);if(ci>=0)ctx.cars.splice(ci,1)
  scene.remove(c.body)
  ctx.freeSpokes(c)
  ctx.markNavDirty()
}
function clearPolice(){
 for(const u of [...ctx.towTrucks])if((u.target&&u.target.retiredPolice&&u.target.abandoned)||(u.loaded&&u.loaded.retiredPolice&&u.loaded.abandoned))ctx.removeTow(u)
 for(let i=ctx.towQueue.length-1;i>=0;i--)if(ctx.towQueue[i].retiredPolice&&ctx.towQueue[i].abandoned)ctx.towQueue.splice(i,1)
 for(const u of [...policeUnits])removePolice(u)
 for(const o of [...cops])removeOfficer(o)
 for(const c of [...corpses])removeOfficer(c.o)
 corpses.length=0
 policeCase.corpseAlert=0;policeCase.corpseAlertT=0;policeCase.corpseSight=null
 for(const c of [...ctx.cars])if(c.retiredPolice&&c.abandoned)scrapPoliceCar(c)
 for(const o of ctx.people)if(o.calling)endCall(o,false)
 stopSiren();ctx.clearBlockades();policeCase.state='idle';policeCase.lastKnown=null;policeCase.backup=0;policeCase.backupT=-99
 policeCase.profile=null;policeCase.plan=null;policeCase.planDirty=true;policeCase.searched=null;policeCase.searchedInfo=null;policeCase.flight=null;policeCase.weaponAlertT=-99;policeCase.inspectLk=null;policeCase.seenT=-99;policeCase.field=null;policeCase.scanT=0;policeCase.searchWave=0;policeCase.missing=false;policeCase.missingCar=null
 policeExtraCases.length=0
 for(const u of policeUnits){u.reserve=false;u.focusCase=null}
}
function hitPlayerPart(part,amount=10,from){
 if(bustedState)return
 if(ctx.driving&&part!=='torso')part='torso'
 if(part==='head'){
  hp=0;lastHurtT=ctx.time;hurt=1;ctx.shake=Math.max(ctx.shake,.45)
  ctx.bloodSpray(V(ctx.p.x,1.55,ctx.p.z),V(0,0,-1),1.7);ctx.beep(150,.18);updateVitalHud();busted('wasted');return
 }
 const L=playerLimb
 L.hits[part]=(L.hits[part]||0)+1
 let loss=amount
 if(part==='torso'){
  loss=Math.max(26,amount)*(.9+rnd()*.2);hp=Math.max(0,hp-loss)
  if(L.hits.torso>=L.kills.torso)hp=0
 }else if(part==='armL'||part==='armR'){
  loss=7+rnd()*5;hp=Math.max(0,hp-loss)
  if(L.hits[part]>=L.kills[part]&&!L.severed[part])severPlayerArm(part==='armR'?1:0)
 }else if(part==='legL'||part==='legR'){
  loss=8+rnd()*5;hp=Math.max(0,hp-loss);playerLimp=Math.min(1,playerLimp+.55)
 }else hp=Math.max(0,hp-loss)
 lastHurtT=ctx.time;hurt=1;ctx.shake=Math.max(ctx.shake,.3);ctx.beep(180,.1)
 const q=V(ctx.p.x,1.05+rnd()*.45,ctx.p.z),dv=from?V(q.x-from.x,.45,q.z-from.z).normalize():V((rnd()-.5)*2,.7,(rnd()-.5)*2)
 ctx.burst(q,dv.multiplyScalar(1.4),.34,.05,0xa30a12,'blood')
 updateVitalHud()
 if(hp<=0&&!bustedState)busted('wasted')
}
function damagePlayer(amount=10,part='torso',direct=false){
 if(bustedState)return
 if(part==='generic'||direct){
  hp=Math.max(0,hp-amount);lastHurtT=ctx.time;hurt=1;ctx.shake=Math.max(ctx.shake,.24);ctx.beep(170,.12);updateVitalHud()
  if(hp<=0)busted('wasted');return
 }
 hitPlayerPart(part,amount)
}
function severPlayerArm(i){
 const key=i?'armR':'armL'
 if(playerLimb.severed[key])return
 playerLimb.severed[key]=true
 const arm=ctx.player.arms[i],wp=arm.grip.getWorldPosition(V()),sh=ctx.player.torso.localToWorld(arm.shoulder.clone())
 const grp=new T.Group();grp.position.copy(sh);scene.add(grp);grp.updateMatrixWorld(true)
 for(const part of [arm.upper,arm.lower,arm.grip])grp.attach(part)
 const dx=(wp.x-ctx.p.x)||(i?1:-1)*.5,dz=(wp.z-ctx.p.z)||.2,dl=Math.hypot(dx,dz)||1
 ctx.gibs.push({obj:grp,vel:V(dx/dl*1.9+(rnd()-.5)*1.4,1.25+rnd()*1.3,dz/dl*1.9+(rnd()-.5)*1.4),spin:V((rnd()-.5)*6.5,(rnd()-.5)*5.5,(rnd()-.5)*6.5),age:0,settled:false,blood:0,playerArm:i})
 ctx.bloodSpray(wp,V(dx/dl,.4,dz/dl),1.9);ctx.addBlood(sh.x,sh.z,.8);ctx.scream(350,.5)
 const stump=mesh(ctx.player.torso,ball,ctx.stumpMat,arm.shoulder.x,.53,0,.16,.15,.16);playerStumps.push(stump)
 if(i===1){ctx.using=0;ctx.gun.visible=false;ctx.cig.visible=false;ctx.bottle.visible=false;ctx.bite.visible=false;if(ctx.active===0)ctx.msg('Dein Arm ist abgetrennt – Schießen nicht mehr möglich.')}
 updateVitalHud()
}
function resetPlayerLimbs(){
 for(const st of playerStumps)if(st.parent)st.parent.remove(st)
 playerStumps.length=0
 for(let gi=ctx.gibs.length-1;gi>=0;gi--){const g=ctx.gibs[gi];if(g.playerArm!==undefined){scene.remove(g.obj);ctx.gibs.splice(gi,1)}}
 for(let i=0;i<2;i++){
  const arm=ctx.player.arms[i]
  for(const part of [arm.upper,arm.lower,arm.grip]){if(part.parent!==ctx.player.torso)ctx.player.torso.add(part);part.visible=true;part.rotation.set(0,0,0)}
  arm.upper.scale.set(1,1,1);arm.lower.scale.set(1,1,1);arm.grip.scale.set(1,1,1)
 }
 playerLimb=freshPlayerLimb();playerLimp=0;playerBlocking=false;playerPunch=null;playerPunchCd=0
 ctx.equip(ctx.active)
}
// --- Handschellen, Verhaftung und Zellenfahrt ---
let jailed=false,playerCuffed=false,arrestMsgT=0
const playerCuffs=new T.Group();playerCuffs.visible=false;ctx.player.torso.add(playerCuffs)
{
 const cm=new T.MeshPhongMaterial({color:0xcfd6de,specular:0xffffff,shininess:90})
 for(const s of [-1,1]){const ring=new T.Mesh(new T.TorusGeometry(.105,.026,8,16),cm);ring.rotation.x=PI/2;ring.position.set(s*.155,.25,.385);playerCuffs.add(ring)}
 const link=new T.Mesh(cube,new T.MeshLambertMaterial({color:0x9aa3ad}));link.position.set(0,.25,.39);link.scale.set(.11,.035,.035);playerCuffs.add(link)
}
function setCuffed(on){playerCuffed=!!on;playerCuffs.visible=playerCuffed}
const arrest={active:false,phase:'',t:0,total:0,car:null,officer:null,path:null,esc:null,dist:0,speed:0,beacons:[],cellOpened:false,cellClosed:false,sx:0,sz:0,opos:{x:0,z:0},prevFists:false}
function makeWalkerPath(pts){
 const lens=[];let total=0
 for(let i=1;i<pts.length;i++){const l=Math.hypot(pts[i].x-pts[i-1].x,pts[i].z-pts[i-1].z);lens.push(l);total+=l}
 return {pts,lens,total}
}
function pathAt(P,d){
 d=clamp(d,0,P.total)
 let rem=d
 for(let i=0;i<P.lens.length;i++){
  const l=P.lens[i]
  if(rem<=l||i===P.lens.length-1){const a=P.pts[i],b=P.pts[i+1],t=l>1e-5?clamp(rem/l,0,1):0;return {x:a.x+(b.x-a.x)*t,z:a.z+(b.z-a.z)*t}}
  rem-=l
 }
 const q=P.pts[P.pts.length-1];return {x:q.x,z:q.z}
}
function buildArrestPath(sx,sz){
 const pts=[]
 const add=q=>{const l=pts[pts.length-1];if(!l||Math.hypot(l.x-q.x,l.z-q.z)>.3)pts.push(q)}
 const xv=Math.round(sx/38)*38,zh=Math.round(sz/38)*38,dv=Math.abs(sx-xv),dh=Math.abs(sz-zh)
 if(dv<=dh){
  add({x:xv,z:sz})
  if(Math.abs(xv)>.5){const zi=Math.round(sz/38)*38;add({x:xv,z:zi});add({x:0,z:zi})}
  add({x:0,z:-19})
 }else{
  add({x:sx,z:zh});add({x:0,z:zh});add({x:0,z:-19})
 }
 add({x:-8.65,z:-19})
 if(pts.length<3)return pts.map(q=>({x:q.x,z:q.z}))
 const out=[pts[0]]
 for(let i=1;i<pts.length-1;i++){
  const a=pts[i-1],b=pts[i],c=pts[i+1],d1=Math.hypot(b.x-a.x,b.z-a.z),d2=Math.hypot(c.x-b.x,c.z-b.z)
  const r=Math.min(3.2,d1*.38,d2*.38)
  if(r<.4){out.push(b);continue}
  out.push({x:b.x+(a.x-b.x)/d1*r,z:b.z+(a.z-b.z)/d1*r})
  out.push({x:b.x+(c.x-b.x)/d2*r,z:b.z+(c.z-b.z)/d2*r})
 }
 out.push(pts[pts.length-1]);return out
}
function copWalkPose(o,moving,dt){
 ctx.stride(o,moving?3.5:0,dt)
 const sw=Math.sin(o.phase)*.42*(moving?1:0)
 o.arms[0].rotation.set(sw+.15,0,.12);o.forearms[0].rotation.set(.22,0,0)
 o.arms[1].rotation.set(-sw+.15,0,-.12);o.forearms[1].rotation.set(.22,0,0)
}
function copHoldPose(o,dt){
 ctx.stride(o,0,dt)
 o.arms[0].rotation.set(1.05,0,.28);o.forearms[0].rotation.set(.55,0,0)
 o.arms[1].rotation.set(.72,0,-.22);o.forearms[1].rotation.set(.62,0,0)
}
function placeCutsceneCar(c,x,z,ang){
 c.x=x;c.z=z;c.angle=ang;c.y=ctx.ground(x,z)-.013;c.body.position.set(x,c.y,z);c.body.rotation.y=ang
 c.bounds.x=x;c.bounds.z=z;c.bounds.angle=ang;ctx.obsDirty=true
 c.vx=c.vz=0;c.speed=0
}
function startArrest(){
 if(arrest.active||jailed)return
 if(ctx.tankDrive)ctx.exitTank()
 if(ctx.clothOpen)ctx.closeClothShop()
 if(ctx.bigMapOpen)ctx.toggleBigMap(false)
 arrest.active=true;arrest.phase='cuff';arrest.t=0;arrest.total=0;arrest.cellOpened=false;arrest.cellClosed=false;arrest.speed=0;arrest.dist=0
 arrest.prevFists=fistsMode
 ctx.keys={};ctx.using=0;ctx.bite.visible=false;playerBlocking=false;playerPunch=null;fistsMode=true;ctx.sprint=0
 let sx=ctx.p.x,sz=ctx.p.z
 if(ctx.driving){
  const c=ctx.driving
  Object.assign(c,{speed:0,steer:0,vx:0,vz:0,yawRate:0,vRight:0,slip:0,loose:false})
  try{c.body.remove(ctx.lights)}catch{}
  ctx.driving=null
  const rx=Math.cos(c.angle),rz=-Math.sin(c.angle)
  const q=ctx.separate(c.x-rx*1.9,c.z-rz*1.9,.34);let ex=q[0],ez=q[1]
  if(Math.hypot(ex-c.x,ez-c.z)<1.0){const q2=ctx.separate(c.x+rx*1.9,c.z+rz*1.9,.34);ex=q2[0];ez=q2[1]}
  sx=ex;sz=ez;ctx.p.set(sx,ctx.ground(sx,sz),sz)
 }
 arrest.sx=sx;arrest.sz=sz
 ctx.updateInventory();ctx.equip(ctx.active);$('inv').hidden=true
 ctx.p.set(sx,ctx.ground(sx,sz),sz);ctx.player.body.position.copy(ctx.p);ctx.player.body.rotation.y=ctx.yaw
 ctx.player.body.visible=true;ctx.player.rig.rotation.set(0,0,0);ctx.player.rig.position.y=0
 setCuffed(true)
 const fx=-Math.sin(ctx.yaw),fz=-Math.cos(ctx.yaw)
 let ox=sx+fx*2.25,oz=sz+fz*2.25
 const q=ctx.separate(ox,oz,.34);ox=q[0];oz=q[1]
 let o=arrest.officer
 if(!o){o=makeOfficer(null,-1);arrest.officer=o}
 Object.assign(o,{copState:'cutscene',unit:null,crash:false,down:false,inVehicle:false})
 o.body.visible=true;o.body.position.set(ox,ctx.ground(ox,oz),oz);o.body.rotation.y=ctx.yaw+PI
 o.rig.rotation.set(0,0,0);o.rig.position.y=0
 copWalkPose(o,false,0)
 ctx.msg('Verhaftet! Hände auf den Rücken.')
 $('prompt').hidden=true;$('reticle').hidden=true
}
function beginArrestDrive(){
 const A=arrest
 if(A.officer)A.officer.body.visible=false
 ctx.player.body.visible=false
 const path=makeWalkerPath(buildArrestPath(A.sx,A.sz))
 A.path=path;A.dist=0;A.speed=0
 const s0=path.pts[0],s1=path.pts[Math.min(1,path.pts.length-1)]
 let dx=s1.x-s0.x,dz=s1.z-s0.z;const dl=Math.hypot(dx,dz)||1;dx/=dl;dz/=dl
 const ang=Math.atan2(-dx,-dz)
 const c=ctx.car(s0.x,s0.z,1,'police');A.car=c
 A.beacons=[]
 const yb=(c.bounds.h||1.55)+.03
 const mR=new T.MeshBasicMaterial({color:0xff2d3a}),mB=new T.MeshBasicMaterial({color:0x2f6bff})
 mesh(c.body,cube,mR,-.3,yb,0,.54,.15,.28);mesh(c.body,cube,mB,.3,yb,0,.54,.15,.28)
 A.beacons=[{m:mR,on:0xff2d3a,off:0x4a1016},{m:mB,on:0x2f6bff,off:0x121d4a}]
 placeCutsceneCar(c,s0.x,s0.z,ang)
 // Kamera hinter dem Streifenwagen
 const fx=-Math.sin(ang),fz=-Math.cos(ang)
 camera.position.set(c.x-fx*7.2,ctx.ground(c.x,c.z)+3.3,c.z-fz*7.2)
 camera.fov=56;camera.updateProjectionMatrix()
 camera.lookAt(c.x+fx*2.2,c.y+1.15,c.z+fz*2.2);camera.updateMatrixWorld()
 ctx.sky.position.copy(camera.position)
 A.phase='drive';A.t=0
 $('fade').style.opacity='1'
}
function finishJail(){
 if(typeof ctx.msOnBusted==='function')ctx.msOnBusted('arrest')
 const A=arrest
 A.active=false;A.t=0
 jailed=true;bustedState=true;ctx.keys={};ctx.using=0
 $('fade').style.opacity='0';$('prompt').hidden=false;$('reticle').hidden=true;$('inv').hidden=true
 setCuffed(true)
 ctx.player.body.visible=true
 ctx.yaw=-PI/2;ctx.pitch=-.06;ctx.front=false
 ctx.p.set(-22.42,ctx.ground(-22.42,-21.4),-21.4);ctx.player.body.position.copy(ctx.p);ctx.player.body.rotation.y=ctx.yaw
 ctx.stride(ctx.player,0,0)
 ctx.msg('Zelle · F drücken, um die Strafe abzusitzen')
}
function serveSentence(){
 if(!jailed)return
 jailed=false;setCuffed(false);fistsMode=arrest.prevFists
 const f=$('fade');if(f)f.style.opacity='0'
 ctx.POLICE.cellTarget=0;ctx.POLICE.cellOpen=0;ctx.POLICE.cellColOn=true
 if(ctx.POLICE.cellDoor)ctx.POLICE.cellDoor.position.z=ctx.POLICE.cell.doorZ
 ctx.setObstacleActive(ctx.POLICE.cellCol,true)
 if(arrest.car)arrest.car.abandoned=true
 cancelAnimationFrame(ctx.frameId);ctx.frameId=0;ctx.running=false
 $('reticle').hidden=false
 respawnBusted()
 arrest.officer=null;arrest.car=null;arrest.beacons=[]
}
function arrestTick(dt){
 const A=arrest;A.t+=dt;A.total+=dt
 const f=$('fade')
 if(A.car&&A.beacons){
  const ph=Math.floor(ctx.time*6)%2
  for(let i=0;i<A.beacons.length;i++){const b=A.beacons[i];b.m.color.setHex(A.phase==='drive'&&((ph+i)%2===0)?b.on:b.off)}
 }
 switch(A.phase){
 case 'cuff':{
  const o=A.officer
  if(o){
   const dx=ctx.p.x-o.body.position.x,dz=ctx.p.z-o.body.position.z,dl=Math.hypot(dx,dz)
   if(dl>1.05){
    const sp=2.3*dt/ Math.max(1e-4,dl),nx=dx*Math.min(1,sp),nz=dz*Math.min(1,sp)
    o.body.position.x+=nx;o.body.position.z+=nz;o.body.position.y=ctx.ground(o.body.position.x,o.body.position.z)
    o.body.rotation.y=Math.atan2(-dx/dl,-dz/dl)
    copWalkPose(o,true,dt)
   }else{
    o.body.rotation.y=Math.atan2(-dx/dl,-dz/dl)
    copHoldPose(o,dt)
   }
  }
  ctx.stride(ctx.player,0,dt);ctx.pose(dt,false);ctx.updateCamera()
  if(A.t>1.75){A.phase='fadeOut';A.t=0}
  break
 }
 case 'fadeOut':{
  f.style.opacity=clamp(A.t/.55,0,1).toFixed(3)
  ctx.stride(ctx.player,0,dt);ctx.pose(dt,false)
  if(A.officer)copHoldPose(A.officer,dt)
  ctx.updateCamera()
  if(A.t>=.55)beginArrestDrive()
  break
 }
 case 'drive':{
  const P=A.path,rem=P.total-A.dist
  let vmax=clamp(P.total/10.5,9.5,24)
  const c1=pathAt(P,Math.min(P.total,A.dist+.1)),c2=pathAt(P,Math.min(P.total,A.dist+4.5))
  let adx=c2.x-c1.x,adz=c2.z-c1.z,adl=Math.hypot(adx,adz)||1
  const fx0=-Math.sin(A.car.angle),fz0=-Math.cos(A.car.angle)
  const align=(adx/adl)*fx0+(adz/adl)*fz0
  if(align<.82)vmax*=clamp(.48+align*.5,.5,1)
  const target=Math.min(vmax,Math.sqrt(Math.max(0,2*5.2*rem)))
  A.speed+=clamp(target-A.speed,-11*dt,6.5*dt)
  A.dist=Math.min(P.total,A.dist+A.speed*dt)
  const q=pathAt(P,Math.min(A.dist,P.total-.02)),q2=pathAt(P,Math.min(P.total,A.dist+.6))
  let dx=q2.x-q.x,dz=q2.z-q.z;const dl=Math.hypot(dx,dz)||1;dx/=dl;dz/=dl
  const ang=Math.atan2(-dx,-dz)
  let da=((ang-A.car.angle+PI*3)%(PI*2))-PI
  A.car.angle+=da*(1-Math.exp(-dt*7))
  placeCutsceneCar(A.car,q.x,q.z,A.car.angle)
  const fx=-Math.sin(A.car.angle),fz=-Math.cos(A.car.angle)
  const cx=A.car.x-fx*7.3,cz=A.car.z-fz*7.3,cy=ctx.ground(cx,cz)+3.25
  camera.position.lerp(new T.Vector3(cx,cy,cz),1-Math.exp(-dt*4.2))
  camera.lookAt(A.car.x+fx*2.0,A.car.y+1.1,A.car.z+fz*2.0)
  camera.fov+=(56-camera.fov)*(1-Math.exp(-dt*5));camera.updateProjectionMatrix();camera.updateMatrixWorld()
  ctx.sky.position.copy(camera.position)
  let op=Math.max(0,1-A.t/.42)
  if(rem<5.6)op=Math.max(op,clamp(1-(rem-.6)/4.9,0,1))
  f.style.opacity=op.toFixed(3)
  if(A.officer)A.officer.body.visible=false
  ctx.player.body.visible=false
  if(A.dist>=P.total-.05&&A.speed<1.1){
   placeCutsceneCar(A.car,-8.65,-19,PI/2)
   A.beacons.forEach(b=>b.m.color.setHex(b.off))
   f.style.opacity='1'
   ctx.yaw=PI/2;ctx.pitch=-.09;ctx.front=false
   ctx.p.set(-11.95,ctx.ground(-11.95,-19.05),-19.05);ctx.player.body.position.copy(ctx.p);ctx.player.body.rotation.y=ctx.yaw;ctx.player.body.visible=true
   const o=A.officer
   if(o){o.body.visible=true;o.body.position.set(-11.25,ctx.ground(-11.25,-19.55),-19.55);o.body.rotation.y=PI/2;o.rig.rotation.set(0,0,0);o.rig.position.y=0;copHoldPose(o,dt)}
   ctx.stride(ctx.player,0,dt);ctx.pose(dt,false)
   A.phase='arrive';A.t=0
  }
  break
 }
 case 'arrive':{
  f.style.opacity='1';ctx.player.body.visible=true
  if(A.officer)copHoldPose(A.officer,dt)
  ctx.stride(ctx.player,0,dt);ctx.pose(dt,false);ctx.updateCamera()
  if(A.t>=.7){
   A.esc=makeWalkerPath([{x:-11.95,z:-19.05},{x:-13.2,z:-19.0},{x:-15.9,z:-19.05},{x:-18.6,z:-19.25},{x:-19.45,z:-21.4},{x:-21.25,z:-21.4},{x:-22.42,z:-21.4}])
   A.dist=0;A.speed=0;A.opos.x=-11.65;A.opos.z=-18.55;A.cellOpened=false;A.cellClosed=false
   A.phase='escort';A.t=0
  }
  break
 }
 case 'escort':{
  const P=A.esc
  A.speed=Math.min(2.05,A.speed+2.4*dt)
  A.dist=Math.min(P.total,A.dist+A.speed*dt)
  const q=pathAt(P,A.dist),q2=pathAt(P,Math.min(P.total,A.dist+.5))
  let dx=q2.x-q.x,dz=q2.z-q.z;const dl=Math.hypot(dx,dz)||1;dx/=dl;dz/=dl
  const ang=Math.atan2(-dx,-dz)
  let da=((ang-ctx.yaw+PI*3)%(PI*2))-PI
  ctx.yaw+=da*(1-Math.exp(-dt*9))
  ctx.p.set(q.x,ctx.ground(q.x,q.z),q.z);ctx.player.body.position.copy(ctx.p);ctx.player.body.rotation.y=ctx.yaw;ctx.player.body.visible=true
  ctx.stride(ctx.player,A.speed,dt);ctx.pose(dt,true)
  const o=A.officer
  if(o){
   if(ctx.p.x<-20.55){
    A.opos.x=-19.55;A.opos.z=-21.4;o.body.rotation.y=PI/2;copHoldPose(o,dt)
   }else{
    const tx=q.x-dx*.28+dz*.52,tz=q.z-dz*.28-dx*.52
    const k=1-Math.exp(-dt*8)
    A.opos.x+=(tx-A.opos.x)*k;A.opos.z+=(tz-A.opos.z)*k
    const odx=ctx.p.x-A.opos.x,odz=ctx.p.z-A.opos.z,odl=Math.hypot(odx,odz)||1
    o.body.rotation.y=Math.atan2(-odx/odl,-odz/odl)
    copWalkPose(o,A.speed>.2,dt)
   }
   o.body.visible=true;o.body.position.set(A.opos.x,ctx.ground(A.opos.x,A.opos.z),A.opos.z)
  }
  if(!A.cellOpened&&A.dist>P.total-5.0){A.cellOpened=true;ctx.POLICE.cellTarget=1}
  if(!A.cellClosed&&ctx.p.x<-21.05){A.cellClosed=true;ctx.POLICE.cellTarget=0}
  ctx.shopsTick(dt);ctx.venuesTick(dt)
  f.style.opacity=Math.max(0,1-A.t/.55).toFixed(3)
  ctx.updateCamera()
  if(A.dist>=P.total-.01){
   ctx.yaw=-PI/2;ctx.player.body.rotation.y=ctx.yaw
   ctx.p.set(-22.42,ctx.ground(-22.42,-21.4),-21.4);ctx.player.body.position.copy(ctx.p)
   A.phase='lockCell';A.t=0;ctx.POLICE.cellTarget=0
   A.opos.x=-19.55;A.opos.z=-21.4
  }
  break
 }
 case 'lockCell':{
  ctx.POLICE.cellTarget=0
  let da=((-PI/2-ctx.yaw+PI*3)%(PI*2))-PI;ctx.yaw+=da*(1-Math.exp(-dt*7))
  ctx.player.body.rotation.y=ctx.yaw
  ctx.stride(ctx.player,0,dt);ctx.pose(dt,false)
  const o=A.officer
  if(o){o.body.position.set(-19.55,ctx.ground(-19.55,-21.4),-21.4);o.body.rotation.y=PI/2;copHoldPose(o,dt)}
  ctx.shopsTick(dt);ctx.venuesTick(dt)
  f.style.opacity='0'
  ctx.updateCamera()
  if(A.t>1.9)finishJail()
  break
 }
 }
}
function busted(kind){
 if(bustedState||jailed||arrest.active)return
 if(ctx.tankDrive)ctx.exitTank()
 if(typeof ctx.msOnBusted==='function')ctx.msOnBusted(kind)
 if(kind==='arrest'){startArrest();return}
 bustedState=true;ctx.keys={};ctx.using=0;ctx.running=false
 if(document.pointerLockElement)document.exitPointerLock()
 ctx.stopAllAudio();cancelAnimationFrame(ctx.frameId);ctx.frameId=0
 $('bustedSub').textContent=kind==='wasted'?'Du wurdest niedergeschossen.':'Die Polizei hat dich festgenommen.'
 $('busted').hidden=false
}
function respawnBusted(){
 if(!bustedState)return
 bustedState=false;$('busted').hidden=true
 jailed=false;setCuffed(false);$('reticle').hidden=false
 if(typeof arrest!=='undefined'&&arrest.officer)arrest.officer=null
 if(ctx.driving){
  const c=ctx.driving;c.body.remove(ctx.lights);ctx.driving=null
  Object.assign(c,{speed:0,steer:0,vx:0,vz:0,yawRate:0,vRight:0,slip:0,loose:false})
 }
 clearPolice();wanted=0;heat=0;wantedUnseen=0;wantedCrimeT=-999;wantedMaxStars=0;wantedReason='';policeSeen=false;hp=hpMax;hurt=0;policeSpawnTimer=0;lastHurtT=-99
 resetPlayerLimbs();updateVitalHud()
 for(const o of ctx.people)if(o.calling)endCall(o,false)
 if($('hurt')){$('hurt').style.opacity=0;$('hurt').style.visibility='hidden'}
 hurtOpShown=-1;hurtVisible=false
 ctx.player.body.visible=true;ctx.player.body.rotation.y=ctx.yaw=-.54;ctx.pitch=-.101
 ctx.p.set(.18,ctx.ground(.18,14.8),14.8);ctx.jump=0;ctx.jumpSpeed=0;ctx.sprint=0;ctx.front=false;ctx.using=0
 ctx.cash=Math.max(0,ctx.cash-20);ctx.updateInventory();updateStars()
 ctx.equip(ctx.active);ctx.msg('Strafe: −20 $ · Neustart am KFC')
 ctx.start()
}
function setPoliceMode(on){
 policeMode=!!on
 markActive('.modeOpt','mode',policeMode?'1':'0')
 if(policeMode)hp=hpMax
 else{clearPolice();wanted=0;heat=0;wantedUnseen=0;wantedCrimeT=-999;wantedMaxStars=0;wantedReason='';policeSeen=false;hurt=0;const h=$('hurt');if(h){h.style.opacity=0;h.style.visibility='hidden'}
 hurtOpShown=-1;hurtVisible=false}
 updateStars()
 writeStore('ruhrcity-mode',policeMode?'police':'free')
}
let siren=null,policeSeenT=0
function stopSiren(){
 if(!siren)return
 try{if(ctx.audio){siren.g.gain.setTargetAtTime(0,ctx.audio.currentTime,.04);siren.osc.stop(ctx.audio.currentTime+.22)}else siren.osc.stop()}catch{}
 try{siren.osc.disconnect()}catch{}
 siren=null
}
function sirenAudio(){
 let near=1e9
 for(const u of policeUnits)if(u.car) near=Math.min(near,Math.hypot(u.car.x-ctx.p.x,u.car.z-ctx.p.z))
 if(!ctx.running||!ctx.sound||!ctx.audio||near>60){stopSiren();return}
 if(!siren){
  try{
   const osc=ctx.audio.createOscillator(),g=ctx.audio.createGain()
   osc.type='sawtooth';g.gain.value=0;osc.connect(g);g.connect(ctx.audioOut());osc.start()
   siren={osc,g}
  }catch{return}
 }
 const t=ctx.audio.currentTime,hi=Math.floor(ctx.time*1.55)%2
 siren.osc.frequency.setTargetAtTime(hi?900:640,t,.03)
 siren.g.gain.setTargetAtTime(clamp(.026*(1-near/60),.004,.026),t,.08)
}
function missingCarActive(){
 return !!(policeMode&&ctx.driving&&ctx.driving.missing&&!ctx.driving.police&&!ctx.driving.tow&&ctx.driving.ownerName&&ctx.driving.ownerName!==ctx.playerOwnerName())
}
function startMissingCarCase(c){
 if(!policeMode||bustedState||!c||!c.missing)return
 if(policeCase.missing&&policeCase.missingCar&&policeCase.missingCar.netId===(c.netId||0)&&policeCase.lastKnown&&ctx.time-policeCase.lastSeen<2)return
 if(!policeCase.profile)policeCase.profile=makeProfile()
 learnCar(policeCase.profile,c)
 policeCase.missing=true
 policeCase.missingCar={type:c.type,paint:c.carPaint,owner:c.ownerName||'',netId:c.netId||0}
 if(policeCase.state==='idle'||policeCase.state==='return'||policeCase.state==='patrol')policeCase.state='dispatch'
 policeCase.planDirty=true
 const mv=ctx.playerMotionDir(),pv=ctx.playerVelocity()
 let dx=pv.s>1?pv.x/pv.s:(mv.x||0),dz=pv.s>1?pv.z/pv.s:(mv.z||-1),l=Math.hypot(dx,dz)||1;dx/=l;dz/=l
 policeCase.lastKnown={x:c.x,z:c.z,t:ctx.time};policeCase.lastSeen=ctx.time
 policeCase.flight={x:dx,z:dz,t:ctx.time,vehicle:true,source:'missing',speed:pv.s}
 ctx.probReset(c.x,c.z,{x:dx,z:dz,speed:pv.s},true,{seen:false,newEpoch:true,speed:pv.s})
 requestBackup('Vermisstes Fahrzeug')
 ctx.msg('Vermisstes Fahrzeug gemeldet – die Polizei errichtet Blockaden!')
}
function endMissingCarCase(){
 if(!policeCase.missing&&!policeCase.missingCar)return
 policeCase.missing=false;policeCase.missingCar=null;policeCase.planDirty=true
 if(wanted<=0){
  policeCase.state='return';policeCase.lastKnown=null;policeCase.lastSeen=-99;policeCase.plan=null;policeCase.flight=null
  policeCase.field=null;policeCase.searched=null;policeCase.searchedInfo=null;policeCase.scanT=0;policeCase.searchWave=0
 }
}
function wantedTick(dt){
 policeSeenT-=dt
 if(policeSeenT<=0){
  policeSeenT=.15
  const dir=ctx.samplePlayerDir()
  policeSeen=policeCanSee()
  if(policeSeen){
   if(!policeCase._wasSeen){policeCase._wasSeen=true;policeCase.sightT=ctx.time}
   const since=ctx.time-(policeCase.seenT||-99),mv=Math.hypot(ctx.p.x-policeCase.seenPX,ctx.p.z-policeCase.seenPZ)
   let fx=dir.x,fz=dir.z
   if(dir.source==='facing'&&since<1.2&&mv>.15){fx=(ctx.p.x-policeCase.seenPX)/mv;fz=(ctx.p.z-policeCase.seenPZ)/mv}
   const l=Math.hypot(fx,fz)||1;fx/=l;fz/=l
   if(policeCase.profile)policeUpdateKnowledge()
   policeCase.seenPX=ctx.p.x;policeCase.seenPZ=ctx.p.z;policeCase.seenT=ctx.time
   if(wanted>0||policeCase.missing){
    const f=policeCase.field
    const newInfo=!f||!f.seen||ctx.time-(f.sightAt||-99)>1.0
    const need=newInfo||!f||ctx.time-(f.lastReset||-99)>.3||Math.hypot(ctx.p.x-f.origin.x,ctx.p.z-f.origin.z)>1.5
    const spd=dir.speed||0
    const dvec={x:fx,z:fz,vehicle:dir.vehicle,source:dir.source,speed:spd}
    policeCase.flight={x:fx,z:fz,t:ctx.time,vehicle:dir.vehicle,source:dir.source,speed:spd}
    if(need)ctx.probReset(ctx.p.x,ctx.p.z,dvec,dir.vehicle,{seen:true,newEpoch:newInfo,speed:spd})
   }
  }else policeCase._wasSeen=false
 }
 weaponSeenT-=dt
 if(weaponSeenT<=0){weaponSeenT=.15;checkWeaponSeen()}
 if(wanted>0){
  if(policeSeen){
   wantedUnseen=0;policeCase.lastKnown={x:ctx.p.x,z:ctx.p.z,t:ctx.time};policeCase.lastSeen=ctx.time;policeCase.planDirty=true
   if(policeCase.state!=='engaged')policeCase.state='engaged'
   for(const u of policeUnits)if(policeCaseOfUnit(u)===policeCase&&(u.searchPt||u.searchCellId)){u.searchPt=null;u.searchStep=0;u._searchUsed=null;u.searchCellId=null;u.cordon=false;u.searchLk=null}
   for(const o of cops)if(((o.unit&&o.unit.focusCase)||policeCase)===policeCase&&(o.searchPt||o.searchCellId)){o.searchPt=null;o.searchStep=0;o._searchUsed=null;o.searchCellId=null;o.searchLk=null}
   if(ctx.driving&&wanted>=2)requestBackup('Fluchtfahrzeug')
  }else{
   wantedUnseen+=dt
   if(wanted>1&&wantedUnseen>=wantedUnseenLimit()){
    wanted--;heat=wanted*3;wantedUnseen=0
    ctx.msg('Fahndung sinkt · '+wanted+' Stern'+(wanted>1?'e':''));ctx.beep(440,.09)
   }
  }
  // Auch bei langer Flucht oder Dauer-Sichtkontakt klingt die Fahndung nach einigen Minuten ab.
  if(wanted>0&&ctx.time-wantedCrimeT>wantedAutoLimit())clearWantedState('Fahndung abgeklungen – nicht mehr gesucht.')
 }
 if(policeCase.missing){
  if(policeSeen){
   policeCase.lastKnown={x:ctx.p.x,z:ctx.p.z,t:ctx.time};policeCase.lastSeen=ctx.time;policeCase.planDirty=true
   if(policeCase.state!=='engaged')policeCase.state='engaged'
  }else if(policeCase.state==='dispatch')policeCase.state='search'
  if(!missingCarActive())endMissingCarCase()
 }
 if(!policeCase.missing&&missingCarActive())startMissingCarCase(ctx.driving)
 if(wanted<=0&&!policeCase.missing&&(policeCase.state==='engaged'||policeCase.state==='dispatch'||policeCase.state==='search'))policeCase.state='return'
 if(wanted>0||policeCase.missing)ctx.probSearchTick(dt)
 updateStars()
}
function clearWantedState(text){
 wanted=0;heat=0;wantedUnseen=0;wantedMaxStars=0;wantedReason=''
 policeCase.state='return';policeCase.lastKnown=null;policeCase.backup=0;policeCase.plan=null;policeCase.planDirty=true;policeCase.flight=null
 policeCase.field=null;policeCase.searched=null;policeCase.searchedInfo=null;policeCase.scanT=0;policeCase.searchWave=0
 policeCase.missing=false;policeCase.missingCar=null
 if(missingCarActive())startMissingCarCase(ctx.driving)
 if(text){ctx.msg(text);ctx.beep(660,.1);ctx.beep(520,.09,.09);ctx.beep(392,.2,.18)}
}
function updateVitalHud(){
 const frac=clamp(hp/hpMax,0,1),fill=$('hpFill'),v=$('vital'),num=$('hpNum')
 if(fill)fill.style.width=(frac*100).toFixed(1)+'%'
 if(num)num.textContent=String(Math.max(0,Math.round(hp)))
 if(v){v.classList.toggle('low',hp<=30);v.classList.toggle('regen',ctx.time-lastHurtT>5&&hp<hpMax&&!bustedState)}
 hudHpLast=Math.round(hp);hudLowLast=hp<=30;hudRegenLast=ctx.time-lastHurtT>5&&hp<hpMax&&!bustedState
}
function playerVitalTick(dt){
 hurt=Math.max(0,hurt-dt*1.5)
 if(!bustedState&&hp<hpMax&&ctx.time-lastHurtT>5)hp=Math.min(hpMax,hp+dt*10)
 const low=Math.max(0,(1-hp/hpMax)*.5),rawOp=Math.max(hurt*.9,low)
 const op=rawOp<.02?0:Math.round(Math.min(.9,rawOp)*50)/50
 if(op!==hurtOpShown){
  hurtOpShown=op;const el=$('hurt')
  if(el){el.style.opacity=op;const vis=op>0;if(vis!==hurtVisible){hurtVisible=vis;el.style.visibility=vis?'visible':'hidden'}}
 }
 const hpN=Math.round(hp),isLow=hp<=30,isRegen=ctx.time-lastHurtT>5&&hp<hpMax&&!bustedState
 if(hpN!==hudHpLast||isLow!==hudLowLast||isRegen!==hudRegenLast)updateVitalHud()
}
function policeDriveToGrid(u,dt,tx,tz,stopDist,rad=1.9){
 const c=u.car
 u.pathT-=dt
 const dyn=ctx.navDyn(c)
 if(!u.path||!u.goal||Math.hypot(u.goal.x-tx,u.goal.z-tz)>2.5||u.pathT<=0){
  u.pathT=1.1+rnd()*.5
  const pth=ctx.findPath(ctx.navCar,c.x,c.z,tx,tz,rad,c.bounds,dyn)
  if(pth){u.path=pth;u.pathI=0;u.goal={x:tx,z:tz}}
 }
 if(u.path&&u.pathI<u.path.length){
  let [wx,wz]=u.path[u.pathI]
  let dx=wx-c.x,dz=wz-c.z,d=Math.hypot(dx,dz)
  while(d<3.2&&u.pathI<u.path.length-1){u.pathI++;[wx,wz]=u.path[u.pathI];dx=wx-c.x;dz=wz-c.z;d=Math.hypot(dx,dz)}
  tx=wx;tz=wz
 }
 const dx=tx-c.x,dz=tz-c.z,dist=Math.hypot(dx,dz)
 const ta=Math.atan2(-dx,-dz)
 let diff=ta-c.angle;diff=Math.atan2(Math.sin(diff),Math.cos(diff))
 let steer=clamp(diff*1.9,-1,1),throttle=1,brake=0,hold=false
 const sp=Math.hypot(c.vx,c.vz)
 // Blickpunkt voraus: vor Kurven und bei Hindernis voraus bremsen.
 if(Math.abs(diff)>.55&&sp>5){throttle=.35;brake=.25}
 if(dist<stopDist){throttle=0;brake=0;hold=true}
 else if(dist<stopDist+2.5){throttle=.3;if(Math.abs(diff)<1.2)brake=.6}
 else if(Math.abs(diff)>1.7)throttle=.5
 const fxP=-Math.sin(c.angle),fzP=-Math.cos(c.angle)
 const capP=ctx.trafficSafetyCap(u,c,fxP,fzP,Math.cos(c.angle),-Math.sin(c.angle),9.2,dt,null)
 if(capP<9.2){
  if(sp>capP+.2){throttle=0;brake=Math.max(brake,clamp(.15+(sp-capP)*.45,.15,.9))}
  else if(capP<=.12&&sp<.5){throttle=0;brake=0;hold=true}
 }
 if(sp>1.5&&throttle>0){
  const fx=fxP,fz=fzP
  const look=Math.min(6.5,2.6+sp*.36)
  const free=ctx.clearPath(V(c.x,1.0,c.z),V(fx,0,fz),look,rad*.85,c.bounds)
  if(free<look*.72){throttle=0;brake=Math.max(brake,.7)}
 }
 if(c.disabled){throttle=0;brake=0;hold=true}
 const vF=c.vx*ctx.fx+c.vz*fz
 if(u.rev>0){u.rev-=dt;throttle=0;steer=0;brake=vF>.15?.9:(sp<1.05?.22:0);hold=false}
 else if(!c.disabled){
  if(vF<-.12){throttle=clamp(.7-vF*.35,0,1);brake=0;hold=false}
  if((throttle>.5&&sp<1.1)||(brake>.5&&sp<.35&&dist>stopDist+1.5))u.stuck+=dt;else u.stuck=Math.max(0,u.stuck-dt*2)
  if(u.stuck>1.05){
   const fx=-Math.sin(c.angle),fz=-Math.cos(c.angle)
   const backFree=ctx.clearPath(V(c.x,1.0,c.z),V(-fx,0,-fz),4.6,c.bounds.w+.12,c.bounds)
   if(backFree>c.bounds.d+.7){u.rev=1.4;u.stuck=0;u.path=null}else u.stuck=.8
  }
 }
 if(c.disabled){throttle=0;brake=0;hold=true}
 const pvx=c.vx,pvz=c.vz
 const impact=ctx.stepDrive(c,{throttle,brake,steer,handbrake:hold},dt,ctx.obsNear(c.x,c.z,12),u.D)
 if(impact>3){u.stuck+=dt;ctx.shake=Math.max(ctx.shake,clamp(impact*.03,.03,.3))}
 if(impact>=ctx.DENT_MIN_SPEED)ctx.carWallImpact(c,impact,pvx,pvz,5,.7)
 if(impact>.35&&u.onImpact)u.onImpact(impact)
 ctx.handleCarEvents(c)
 Object.assign(c.bounds,{x:c.x,z:c.z,angle:c.angle})
 const gy=ctx.ground(c.x,c.z)-.013
 c.y+=(gy-(c.y||0))*(1-Math.exp(-dt*14))
 c.body.position.set(c.x,c.y,c.z);c.body.rotation.y=c.angle
 if(Math.abs(c.speed)>.004){c.roll+=c.speed*dt/((c.wheelD??.803)*.448);ctx.rollWheels(c)}
 c.loose=false
 return dist
}
  Object.defineProperties(ctx, {
    "TYPE_NAMES": { configurable: true, enumerable: true, get: () => TYPE_NAMES, set: v => { TYPE_NAMES = v } },
    "WANTED_AUTO_BASE": { configurable: true, enumerable: true, get: () => WANTED_AUTO_BASE, set: v => { WANTED_AUTO_BASE = v } },
    "WANTED_AUTO_PER": { configurable: true, enumerable: true, get: () => WANTED_AUTO_PER, set: v => { WANTED_AUTO_PER = v } },
    "WANTED_UNSEEN_BASE": { configurable: true, enumerable: true, get: () => WANTED_UNSEEN_BASE, set: v => { WANTED_UNSEEN_BASE = v } },
    "WANTED_UNSEEN_PER": { configurable: true, enumerable: true, get: () => WANTED_UNSEEN_PER, set: v => { WANTED_UNSEEN_PER = v } },
    "abandonPoliceUnit": { configurable: true, enumerable: true, get: () => abandonPoliceUnit, set: v => { abandonPoliceUnit = v } },
    "addWanted": { configurable: true, enumerable: true, get: () => addWanted, set: v => { addWanted = v } },
    "alertPolice": { configurable: true, enumerable: true, get: () => alertPolice, set: v => { alertPolice = v } },
    "animDriver": { configurable: true, enumerable: true, get: () => animDriver, set: v => { animDriver = v } },
    "arrest": { configurable: true, enumerable: true, get: () => arrest, set: v => { arrest = v } },
    "arrestMsgT": { configurable: true, enumerable: true, get: () => arrestMsgT, set: v => { arrestMsgT = v } },
    "arrestTick": { configurable: true, enumerable: true, get: () => arrestTick, set: v => { arrestTick = v } },
    "beginArrestDrive": { configurable: true, enumerable: true, get: () => beginArrestDrive, set: v => { beginArrestDrive = v } },
    "buildArrestPath": { configurable: true, enumerable: true, get: () => buildArrestPath, set: v => { buildArrestPath = v } },
    "busted": { configurable: true, enumerable: true, get: () => busted, set: v => { busted = v } },
    "bustedState": { configurable: true, enumerable: true, get: () => bustedState, set: v => { bustedState = v } },
    "callHud": { configurable: true, enumerable: true, get: () => callHud, set: v => { callHud = v } },
    "checkWeaponSeen": { configurable: true, enumerable: true, get: () => checkWeaponSeen, set: v => { checkWeaponSeen = v } },
    "clearPolice": { configurable: true, enumerable: true, get: () => clearPolice, set: v => { clearPolice = v } },
    "clearWantedState": { configurable: true, enumerable: true, get: () => clearWantedState, set: v => { clearWantedState = v } },
    "colorName": { configurable: true, enumerable: true, get: () => colorName, set: v => { colorName = v } },
    "copGold": { configurable: true, enumerable: true, get: () => copGold, set: v => { copGold = v } },
    "copHoldPose": { configurable: true, enumerable: true, get: () => copHoldPose, set: v => { copHoldPose = v } },
    "copMat": { configurable: true, enumerable: true, get: () => copMat, set: v => { copMat = v } },
    "copMatD": { configurable: true, enumerable: true, get: () => copMatD, set: v => { copMatD = v } },
    "copTick": { configurable: true, enumerable: true, get: () => copTick, set: v => { copTick = v } },
    "copWalkPose": { configurable: true, enumerable: true, get: () => copWalkPose, set: v => { copWalkPose = v } },
    "cops": { configurable: true, enumerable: true, get: () => cops, set: v => { cops = v } },
    "corpseTick": { configurable: true, enumerable: true, get: () => corpseTick, set: v => { corpseTick = v } },
    "corpses": { configurable: true, enumerable: true, get: () => corpses, set: v => { corpses = v } },
    "damagePlayer": { configurable: true, enumerable: true, get: () => damagePlayer, set: v => { damagePlayer = v } },
    "dressOfficer": { configurable: true, enumerable: true, get: () => dressOfficer, set: v => { dressOfficer = v } },
    "endCall": { configurable: true, enumerable: true, get: () => endCall, set: v => { endCall = v } },
    "endMissingCarCase": { configurable: true, enumerable: true, get: () => endMissingCarCase, set: v => { endMissingCarCase = v } },
    "exitOfficer": { configurable: true, enumerable: true, get: () => exitOfficer, set: v => { exitOfficer = v } },
    "finishJail": { configurable: true, enumerable: true, get: () => finishJail, set: v => { finishJail = v } },
    "fistsMode": { configurable: true, enumerable: true, get: () => fistsMode, set: v => { fistsMode = v } },
    "freeBay": { configurable: true, enumerable: true, get: () => freeBay, set: v => { freeBay = v } },
    "freshPlayerLimb": { configurable: true, enumerable: true, get: () => freshPlayerLimb, set: v => { freshPlayerLimb = v } },
    "heat": { configurable: true, enumerable: true, get: () => heat, set: v => { heat = v } },
    "hitPlayerPart": { configurable: true, enumerable: true, get: () => hitPlayerPart, set: v => { hitPlayerPart = v } },
    "hp": { configurable: true, enumerable: true, get: () => hp, set: v => { hp = v } },
    "hpMax": { configurable: true, enumerable: true, get: () => hpMax, set: v => { hpMax = v } },
    "hudHpLast": { configurable: true, enumerable: true, get: () => hudHpLast, set: v => { hudHpLast = v } },
    "hudLowLast": { configurable: true, enumerable: true, get: () => hudLowLast, set: v => { hudLowLast = v } },
    "hudRegenLast": { configurable: true, enumerable: true, get: () => hudRegenLast, set: v => { hudRegenLast = v } },
    "hurt": { configurable: true, enumerable: true, get: () => hurt, set: v => { hurt = v } },
    "hurtOpShown": { configurable: true, enumerable: true, get: () => hurtOpShown, set: v => { hurtOpShown = v } },
    "hurtVisible": { configurable: true, enumerable: true, get: () => hurtVisible, set: v => { hurtVisible = v } },
    "jailed": { configurable: true, enumerable: true, get: () => jailed, set: v => { jailed = v } },
    "lastHurtT": { configurable: true, enumerable: true, get: () => lastHurtT, set: v => { lastHurtT = v } },
    "lastWantedMsg": { configurable: true, enumerable: true, get: () => lastWantedMsg, set: v => { lastWantedMsg = v } },
    "learnCar": { configurable: true, enumerable: true, get: () => learnCar, set: v => { learnCar = v } },
    "learnOutfit": { configurable: true, enumerable: true, get: () => learnOutfit, set: v => { learnOutfit = v } },
    "learnTraits": { configurable: true, enumerable: true, get: () => learnTraits, set: v => { learnTraits = v } },
    "losClear": { configurable: true, enumerable: true, get: () => losClear, set: v => { losClear = v } },
    "makeDriver": { configurable: true, enumerable: true, get: () => makeDriver, set: v => { makeDriver = v } },
    "makeOfficer": { configurable: true, enumerable: true, get: () => makeOfficer, set: v => { makeOfficer = v } },
    "makePhone": { configurable: true, enumerable: true, get: () => makePhone, set: v => { makePhone = v } },
    "makeProfile": { configurable: true, enumerable: true, get: () => makeProfile, set: v => { makeProfile = v } },
    "makeWalkerPath": { configurable: true, enumerable: true, get: () => makeWalkerPath, set: v => { makeWalkerPath = v } },
    "markCopDead": { configurable: true, enumerable: true, get: () => markCopDead, set: v => { markCopDead = v } },
    "missingCarActive": { configurable: true, enumerable: true, get: () => missingCarActive, set: v => { missingCarActive = v } },
    "npcSees": { configurable: true, enumerable: true, get: () => npcSees, set: v => { npcSees = v } },
    "officerShoot": { configurable: true, enumerable: true, get: () => officerShoot, set: v => { officerShoot = v } },
    "onOutfitChangeSeen": { configurable: true, enumerable: true, get: () => onOutfitChangeSeen, set: v => { onOutfitChangeSeen = v } },
    "pathAt": { configurable: true, enumerable: true, get: () => pathAt, set: v => { pathAt = v } },
    "placeCutsceneCar": { configurable: true, enumerable: true, get: () => placeCutsceneCar, set: v => { placeCutsceneCar = v } },
    "playerArmed": { configurable: true, enumerable: true, get: () => playerArmed, set: v => { playerArmed = v } },
    "playerBlocking": { configurable: true, enumerable: true, get: () => playerBlocking, set: v => { playerBlocking = v } },
    "playerCuffed": { configurable: true, enumerable: true, get: () => playerCuffed, set: v => { playerCuffed = v } },
    "playerCuffs": { configurable: true, enumerable: true, get: () => playerCuffs, set: v => { playerCuffs = v } },
    "playerLimb": { configurable: true, enumerable: true, get: () => playerLimb, set: v => { playerLimb = v } },
    "playerLimp": { configurable: true, enumerable: true, get: () => playerLimp, set: v => { playerLimp = v } },
    "playerPunch": { configurable: true, enumerable: true, get: () => playerPunch, set: v => { playerPunch = v } },
    "playerPunchArm": { configurable: true, enumerable: true, get: () => playerPunchArm, set: v => { playerPunchArm = v } },
    "playerPunchCd": { configurable: true, enumerable: true, get: () => playerPunchCd, set: v => { playerPunchCd = v } },
    "playerPunchT": { configurable: true, enumerable: true, get: () => playerPunchT, set: v => { playerPunchT = v } },
    "playerStumps": { configurable: true, enumerable: true, get: () => playerStumps, set: v => { playerStumps = v } },
    "playerVitalTick": { configurable: true, enumerable: true, get: () => playerVitalTick, set: v => { playerVitalTick = v } },
    "policeActiveCases": { configurable: true, enumerable: true, get: () => policeActiveCases, set: v => { policeActiveCases = v } },
    "policeCanIdentify": { configurable: true, enumerable: true, get: () => policeCanIdentify, set: v => { policeCanIdentify = v } },
    "policeCanSee": { configurable: true, enumerable: true, get: () => policeCanSee, set: v => { policeCanSee = v } },
    "policeCase": { configurable: true, enumerable: true, get: () => policeCase, set: v => { policeCase = v } },
    "policeCleanupTick": { configurable: true, enumerable: true, get: () => policeCleanupTick, set: v => { policeCleanupTick = v } },
    "policeCaseOfUnit": { configurable: true, enumerable: true, get: () => policeCaseOfUnit, set: v => { policeCaseOfUnit = v } },
    "policeCaseSeen": { configurable: true, enumerable: true, get: () => policeCaseSeen, set: v => { policeCaseSeen = v } },
    "policeCaseWanted": { configurable: true, enumerable: true, get: () => policeCaseWanted, set: v => { policeCaseWanted = v } },
    "policeDriveToGrid": { configurable: true, enumerable: true, get: () => policeDriveToGrid, set: v => { policeDriveToGrid = v } },
    "policeDropCase": { configurable: true, enumerable: true, get: () => policeDropCase, set: v => { policeDropCase = v } },
    "policeExtraCases": { configurable: true, enumerable: true, get: () => policeExtraCases, set: v => { policeExtraCases = v } },
    "policeLOS": { configurable: true, enumerable: true, get: () => policeLOS, set: v => { policeLOS = v } },
    "policeMode": { configurable: true, enumerable: true, get: () => policeMode, set: v => { policeMode = v } },
    "policePruneRemoteCases": { configurable: true, enumerable: true, get: () => policePruneRemoteCases, set: v => { policePruneRemoteCases = v } },
    "policeReservePose": { configurable: true, enumerable: true, get: () => policeReservePose, set: v => { policeReservePose = v } },
    "policeSeen": { configurable: true, enumerable: true, get: () => policeSeen, set: v => { policeSeen = v } },
    "policeSeenT": { configurable: true, enumerable: true, get: () => policeSeenT, set: v => { policeSeenT = v } },
    "policeSpawnPose": { configurable: true, enumerable: true, get: () => policeSpawnPose, set: v => { policeSpawnPose = v } },
    "policeSpawnTimer": { configurable: true, enumerable: true, get: () => policeSpawnTimer, set: v => { policeSpawnTimer = v } },
    "policeUnits": { configurable: true, enumerable: true, get: () => policeUnits, set: v => { policeUnits = v } },
    "policeUpdateKnowledge": { configurable: true, enumerable: true, get: () => policeUpdateKnowledge, set: v => { policeUpdateKnowledge = v } },
    "profileCheck": { configurable: true, enumerable: true, get: () => profileCheck, set: v => { profileCheck = v } },
    "profileDesc": { configurable: true, enumerable: true, get: () => profileDesc, set: v => { profileDesc = v } },
    "profileHasTraits": { configurable: true, enumerable: true, get: () => profileHasTraits, set: v => { profileHasTraits = v } },
    "profileKnowsOutfit": { configurable: true, enumerable: true, get: () => profileKnowsOutfit, set: v => { profileKnowsOutfit = v } },
    "removeOfficer": { configurable: true, enumerable: true, get: () => removeOfficer, set: v => { removeOfficer = v } },
    "removePolice": { configurable: true, enumerable: true, get: () => removePolice, set: v => { removePolice = v } },
    "retirePoliceCar": { configurable: true, enumerable: true, get: () => retirePoliceCar, set: v => { retirePoliceCar = v } },
    "reportCrime": { configurable: true, enumerable: true, get: () => reportCrime, set: v => { reportCrime = v } },
    "requestBackup": { configurable: true, enumerable: true, get: () => requestBackup, set: v => { requestBackup = v } },
    "resetPlayerLimbs": { configurable: true, enumerable: true, get: () => resetPlayerLimbs, set: v => { resetPlayerLimbs = v } },
    "respawnBusted": { configurable: true, enumerable: true, get: () => respawnBusted, set: v => { respawnBusted = v } },
    "seatOfficer": { configurable: true, enumerable: true, get: () => seatOfficer, set: v => { seatOfficer = v } },
    "serveSentence": { configurable: true, enumerable: true, get: () => serveSentence, set: v => { serveSentence = v } },
    "setCuffed": { configurable: true, enumerable: true, get: () => setCuffed, set: v => { setCuffed = v } },
    "setPoliceMode": { configurable: true, enumerable: true, get: () => setPoliceMode, set: v => { setPoliceMode = v } },
    "severPlayerArm": { configurable: true, enumerable: true, get: () => severPlayerArm, set: v => { severPlayerArm = v } },
    "siren": { configurable: true, enumerable: true, get: () => siren, set: v => { siren = v } },
    "sirenAudio": { configurable: true, enumerable: true, get: () => sirenAudio, set: v => { sirenAudio = v } },
    "spawnPolice": { configurable: true, enumerable: true, get: () => spawnPolice, set: v => { spawnPolice = v } },
    "startArrest": { configurable: true, enumerable: true, get: () => startArrest, set: v => { startArrest = v } },
    "startCall": { configurable: true, enumerable: true, get: () => startCall, set: v => { startCall = v } },
    "startMissingCarCase": { configurable: true, enumerable: true, get: () => startMissingCarCase, set: v => { startMissingCarCase = v } },
    "stopSiren": { configurable: true, enumerable: true, get: () => stopSiren, set: v => { stopSiren = v } },
    "updateStars": { configurable: true, enumerable: true, get: () => updateStars, set: v => { updateStars = v } },
    "updateVitalHud": { configurable: true, enumerable: true, get: () => updateVitalHud, set: v => { updateVitalHud = v } },
    "wanted": { configurable: true, enumerable: true, get: () => wanted, set: v => { wanted = v } },
    "wantedAutoLimit": { configurable: true, enumerable: true, get: () => wantedAutoLimit, set: v => { wantedAutoLimit = v } },
    "wantedCrimeT": { configurable: true, enumerable: true, get: () => wantedCrimeT, set: v => { wantedCrimeT = v } },
    "wantedMaxStars": { configurable: true, enumerable: true, get: () => wantedMaxStars, set: v => { wantedMaxStars = v } },
    "wantedReason": { configurable: true, enumerable: true, get: () => wantedReason, set: v => { wantedReason = v } },
    "wantedTick": { configurable: true, enumerable: true, get: () => wantedTick, set: v => { wantedTick = v } },
    "wantedTimeInfo": { configurable: true, enumerable: true, get: () => wantedTimeInfo, set: v => { wantedTimeInfo = v } },
    "wantedUnseen": { configurable: true, enumerable: true, get: () => wantedUnseen, set: v => { wantedUnseen = v } },
    "wantedUnseenLimit": { configurable: true, enumerable: true, get: () => wantedUnseenLimit, set: v => { wantedUnseenLimit = v } },
    "weaponSeenT": { configurable: true, enumerable: true, get: () => weaponSeenT, set: v => { weaponSeenT = v } },
    "witnessTick": { configurable: true, enumerable: true, get: () => witnessTick, set: v => { witnessTick = v } },
  })
}
