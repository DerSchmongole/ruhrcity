// vehicle-damage: aus dem frueheren Monolith extrahiert. Spielzustand kommt ueber ctx.
import { clamp, V, scene, group, box, cyl, PI } from '../render/core.js'
import { rnd } from '../core/rng.js'

export function install(ctx) {

const DENT_MIN_SPEED=1.6
function refreshCarHitbox(c){
 if(!c||!c.bounds)return
 if(c.baseHalfW==null)c.baseHalfW=c.bounds.w
 if(c.baseHalfL==null)c.baseHalfL=c.bounds.d
 const bw=c.baseHalfW,bl=c.baseHalfL
 let sw=0,sl=0
 for(const d of c.dentList||[]){
  const gx=d[0]/Math.max(.01,bw),gz=d[2]/Math.max(.01,bl),gl=Math.hypot(gx,gz)
  if(gl<.35)continue
  const ax=Math.abs(gx)/gl,az=Math.abs(gz)/gl,dep=Math.min(d[4],.55)
  if(dep*ax>sw)sw=dep*ax
  if(dep*az>sl)sl=dep*az
 }
 sw=Math.min(sw,bw*.42);sl=Math.min(sl,bl*.30)
 c.bounds.w=bw-sw;c.bounds.d=bl-sl
 c.dentShrinkW=sw;c.dentShrinkL=sl
 if(ctx.driving===c){ctx.DRIVE.halfWidth=c.bounds.w;ctx.DRIVE.halfLength=c.bounds.d}
 if(c.npcU)syncUnitD(c.npcU,c)
 if(typeof ctx.policeUnits!=='undefined')for(const u of ctx.policeUnits)if(u.car===c)syncUnitD(u,c)
 if(typeof towTrucks!=='undefined')for(const u of towTrucks)if(u.car===c)syncUnitD(u,c)
}
function syncUnitD(u,c){
 if(!u||!u.D||u.car!==c)return
 if(u._dentBaseW==null){u._dentBaseW=u.D.halfWidth;u._dentBaseL=u.D.halfLength;u._dentCarW=c.baseHalfW;u._dentCarL=c.baseHalfL}
 const shW=Math.max(0,u._dentCarW-c.bounds.w),shL=Math.max(0,u._dentCarL-c.bounds.d)
 u.D.halfWidth=Math.max(.3,u._dentBaseW-shW);u.D.halfLength=Math.max(.3,u._dentBaseL-shL)
}
function snapDentLocal(c,lx,lz){
 const bw=c.baseHalfW??c.bounds.w,bl=c.baseHalfL??c.bounds.d
 const fx=bw-Math.abs(lx),fz=bl-Math.abs(lz)
 if(fx<=fz)lx=(lx>=0?1:-1)*bw;else lz=(lz>=0?1:-1)*bl
 if(fx<bw*.16)lx=(lx>=0?1:-1)*bw
 if(fz<bl*.16)lz=(lz>=0?1:-1)*bl
 return [lx,lz]
}
// Sichtbare Delle an der Aufprallstelle: Tiefe und Radius wachsen mit der Aufprallgeschwindigkeit.
function dentCar(c,point,speed,opts={}){
 if(!c||!point||!c.bounds)return null
 const s=Math.max(DENT_MIN_SPEED,speed||DENT_MIN_SPEED)
 const t=clamp((s-1.6)/17,0,1)
 const depth=Math.min(.4,.10+.30*Math.pow(t,.55)),radius=.48+.36*Math.pow(t,.55)
 const dx=point.x-c.x,dz=point.z-c.z,co=Math.cos(c.angle),si=Math.sin(c.angle)
 let lx=dx*co-dz*si,lz=dx*si+dz*co
 if(opts.snapBox){const sn=snapDentLocal(c,lx,lz);lx=sn[0];lz=sn[1]}
 const ly=clamp((point.y??((c.y||0)+.72))-(c.y||0),.25,(c.bounds.h||1.5)*.85)
 const L=c.dentList||(c.dentList=[])
 // Treffer fast auf derselben Stelle: vorhandene Delle vertiefen statt neue anzulegen.
 let near=null,nd=1e9
 for(const d of L){const dd=Math.hypot(d[0]-lx,d[1]-ly,d[2]-lz);if(dd<Math.min(d[3],radius)*.55&&dd<nd){nd=dd;near=d}}
 if(near){
  near[0]=(near[0]+lx)*.5;near[1]=(near[1]+ly)*.5;near[2]=(near[2]+lz)*.5
  near[3]=Math.max(near[3],radius)
  near[4]=Math.min(.55,near[4]+depth*.45)
  for(const m of c.dentMats||[]){const S=m.userData&&m.userData.dentS;if(S)S.fill(0)}
  for(const d of L)ctx.addCarDent(c,d[0],d[1],d[2],d[3],d[4])
 }else{
  L.push([lx,ly,lz,radius,depth])
  ctx.addCarDent(c,lx,ly,lz,radius,depth)
 }
 c.dents=(c.dents||0)+1;c.disturbedAt=ctx.time
 refreshCarHitbox(c)
 return {lx,ly,lz,radius,depth}
}
function damageCar(c,point,amount=1,speed=0,opts={}){
 if(c){c.disturbedAt=ctx.time}
 if(c.wreck||c.disabled||c.tow)return
 c.damage=(c.damage||0)+amount
 // Delle an der Aufprallstelle (lokal im Fahrzeug, bleibt dauerhaft).
 dentCar(c,point,speed||2.2,opts)
 for(let k=0;k<9;k++)ctx.burst(point,V((rnd()-.5)*5,rnd()*3.18,(rnd()-.5)*5),.21+rnd()*.26,.108,0xffcd67,'spark')
 ctx.burst(point,V(0,1.15,0),.63,.48,0x292633,'smoke')
 if(c.damage<3)return
 // Motor aus, aber keine Explosion: der Wagen raucht, die Besatzung steigt aus, er wird abgeschleppt.
 c.disabled=true;c.loose=false;c.vx=0;c.vz=0;c.yawRate=0
 for(let k=0;k<10;k++)ctx.burst(V(c.x+(rnd()-.5)*1.2,1.1+rnd()*.5,c.z+(rnd()-.5)*1.2),V((rnd()-.5)*.8,1.6+rnd()*1.4,(rnd()-.5)*.8),1.1+rnd()*.9,.9+rnd()*.5,0x2a2630,'smoke')
 ctx.shake=Math.max(ctx.shake,clamp(.5-ctx.p.distanceTo(V(c.x,1,c.z))*.02,.03,.4))
 ctx.markNavDirty()
 if(c===ctx.driving){leaveCar(c);c.towGarage=true;requestTow(c,0)}
 if(c.police)ctx.requestBackup('Polizeiauto beschädigt')
 else if(c!==ctx.driving&&!c.npcU&&!c.aiTraffic)requestTow(c,2)
}
function leaveCar(c){
 if(ctx.driving!==c)return
 const co=Math.cos(c.angle),si=Math.sin(c.angle),hw=c.bounds.w+.55
 for(let [u,v] of [[-hw,0],[hw,0],[-hw,.9],[hw,.9],[0,c.bounds.d+.7],[0,-c.bounds.d-.7]]){
  const x=c.x+co*u+si*v,z=c.z-si*u+co*v
  if(ctx.blocked(x,z,.36))continue
  ctx.p.set(x,ctx.ground(x,z),z);break
 }
 Object.assign(c,{speed:0,steer:0,vx:0,vz:0,yawRate:0,vRight:0,slip:0,loose:false})
 if(ctx.lights.parent)c.body.remove(ctx.lights)
 ctx.driving=null;ctx.front=false;ctx.yaw=c.angle;ctx.pitch=-.15;ctx.edgeX=ctx.edgeY=0
 ctx.player.body.visible=true;ctx.player.body.rotation.y=ctx.yaw;ctx.equip(ctx.active)
}
function repairSpots(){
 const out=[]
 if(ctx.WORKSHOP.serviceBay)out.push({x:ctx.WORKSHOP.serviceBay.x,z:ctx.WORKSHOP.serviceBay.z})
 return out
}
const garageRepair={t:0,car:null}
function inGarageInterior(x,z){return x>-18.6&&x<-7.35&&z>7.35&&z<18.65}
function viewDirXZ(){if(ctx.driving)return {x:-Math.sin(ctx.driving.angle),z:-Math.cos(ctx.driving.angle)};return {x:-Math.sin(ctx.yaw),z:-Math.cos(ctx.yaw)}}
function lookingAt(x,z,maxDist,minDot){
 minDot=minDot===undefined?.55:minDot
 const ox=ctx.driving?ctx.driving.x:ctx.p.x,oz=ctx.driving?ctx.driving.z:ctx.p.z
 const dx=x-ox,dz=z-oz,d=Math.hypot(dx,dz)
 if(d>maxDist)return false
 if(d<.4)return true
 const v=viewDirXZ()
 return (dx*v.x+dz*v.z)/d>=minDot
}
function aimCarCheck(c,px,pz,yawA){
 let x=px-c.x,z=pz-c.z
 const co=Math.cos(yawA),si=Math.sin(yawA)
 if(Math.abs(x)>5||Math.abs(z)>5)return 99
 return Math.hypot(Math.max(0,Math.abs(x*co-z*si)-(c.bw!==undefined?c.bw:c.bounds.w)),Math.max(0,Math.abs(x*si+z*co)-(c.bl!==undefined?c.bl:c.bounds.d)))
}
function garageDoorAimed(){
 if(typeof ctx.arrest!=='undefined'&&(ctx.arrest.active||ctx.jailed))return false
 return lookingAt(ctx.GARAGE.doorX,ctx.GARAGE.doorZ,10.5,.5)
}
function nearestCarAimed(){
 let best=null,bd=1e9
 for(const c of ctx.cars){
  if(c.wreck||c.disabled||c.tow||c.mpTaken||c.police)continue
  const d=aimCarCheck(c,ctx.p.x,ctx.p.z,c.angle)
  if(d>2.05)continue
  if(!lookingAt(c.x,c.z,4.8,.45))continue
  const q=Math.hypot(c.x-ctx.p.x,c.z-ctx.p.z)
  if(q<bd){bd=q;best=c}
 }
 return best
}
function ghostCarAimed(){
 if(typeof ctx.mpGhostCarAimed!=='function')return null
 return ctx.mpGhostCarAimed()
}
const LOCKPICK_TIME=2.4,lockpick={t:0,car:null,ghost:false}
function carOwnerLabel(c){return (c&&(c.ownerName||c.owner))||'Unbekannt'}
function lockpickText(c){
 if(lockpick.car===c&&lockpick.t>0)return 'Aufknacken … '+Math.max(0,LOCKPICK_TIME-lockpick.t).toFixed(1).replace('.',',')+' s'
 return 'Auto von '+carOwnerLabel(c)+' · verschlossen · F halten zum Aufknacken'
}
function playerOwnerName(){return ctx.mpMode&&ctx.mpName?ctx.mpName:'Du'}
function markCarMissing(c){
 if(!c||c.police||c.tow)return false
 if(!c.ownerName||c.ownerName===playerOwnerName())return false
 if(c.missing)return false
 c.missing=true
 ctx.msg('Fahrzeug als vermisst gemeldet · Besitzer: '+c.ownerName)
 if(ctx.mpMode)ctx.mpWorldDirty=true
 return true
}
function registerCarOwnership(c){
 if(!c)return false
 if(!inGarageInterior(ctx.p.x,ctx.p.z)||!inGarageInterior(c.x,c.z)){ctx.msg('Das Auto muss in deiner Garage stehen.');return false}
 const me=playerOwnerName()
 c.ownerName=me;c.missing=false;c.locked=false
 if(ctx.mpMode)ctx.mpWorldDirty=true
 ctx.beep(660,.08);ctx.beep(880,.14,.08)
 ctx.msg('Fahrzeug umgeschrieben · Besitzer: '+me)
 return true
}
function garageRegisterTarget(){
 if(ctx.driving||ctx.jailed||(typeof ctx.arrest!=='undefined'&&ctx.arrest.active))return null
 if(!inGarageInterior(ctx.p.x,ctx.p.z))return null
 let best=null,bd=3.8,bGhost=false
 for(const c of ctx.cars){
  if(c.tow||c.wreck||c.mpTaken||c.police||!inGarageInterior(c.x,c.z))continue
  const d=Math.hypot(ctx.p.x-c.x,ctx.p.z-c.z)
  if(d>bd||!lookingAt(c.x,c.z,8,.35))continue
  if(!c.ownerName&&!c.missing)continue
  if(c.ownerName===playerOwnerName()&&!c.missing)continue
  bd=d;best=c;bGhost=false
 }
 if(typeof ctx.mpGhostCarAimed==='function')for(const gh of ctx.mpGhostCars.values()){
  if((gh.bits||0)&(4|8|16|32)||!inGarageInterior(gh.x,gh.z))continue
  const d=Math.hypot(ctx.p.x-gh.x,ctx.p.z-gh.z)
  if(d>bd||!lookingAt(gh.x,gh.z,8,.35))continue
  const own=gh.owner||'',miss=!!(gh.missing||((gh.bits||0)&256))
  if(!own&&!miss)continue
  if(own===playerOwnerName()&&!miss)continue
  bd=d;best=gh;bGhost=true
 }
 if(!best)return null
 const label=bGhost?((best.owner||'')||'Unbekannt'):carOwnerLabel(best)
 const miss=bGhost?!!(best.missing||((best.bits||0)&256)):!!best.missing
 return {kind:'register',car:best,ghost:bGhost,hint:'F',text:'Fahrzeug umschreiben · Besitzer: '+label+' → '+playerOwnerName()+(miss?' · vermisst':'')}
}
function interactionTarget(){
 if(typeof ctx.arrest!=='undefined'&&ctx.arrest.active)return null
 if(ctx.jailed)return {kind:'jail',hint:'F',text:'Strafe absitzen · −20 $ · Neustart am KFC'}
 if(ctx.driving){
  if(garageDoorInReach())return {kind:'garage',hint:'F',text:ctx.GARAGE.target?'Garagentor schließen':'Garagentor öffnen'}
  const rep=garageRepairContext()
  if(rep)return {kind:'garageHold',hint:'E',text:'E halten zum Reparieren · '+garageRepairText(rep)}
  if(ctx.WORKSHOP.serviceBay&&nearRepairBay(ctx.driving.x,ctx.driving.z,6)&&repairCost(ctx.driving)>0&&lookingAt(ctx.WORKSHOP.serviceBay.x,ctx.WORKSHOP.serviceBay.z,10,.35))return {kind:'repair',hint:'F',text:'In der Werkstatt reparieren – '+repairCost(ctx.driving)+' $'}
  return null
 }
 if(ctx.tankDrive)return {kind:'tankExit',hint:'F',text:'Panzer verlassen · Linksklick schießen'}
 const mh=(typeof ctx.missionHint==='function')?ctx.missionHint():null
 if(mh)return {kind:'mission',hint:mh.hint,text:mh.text}
 if(ctx.atShop()&&lookingAt(ctx.counter.x,ctx.counter.z,4.4,.3))return {kind:'shop',hint:'F',text:'KFC Bucket kaufen · 5 $'}
 if(ctx.atSuperCashier()&&lookingAt(101,-103.5,4.4,.3))return {kind:'super',hint:'F',text:ctx.hp<ctx.hpMax?'Snack kaufen · 3 $ · +20 Leben':'Kasse · Leben ist voll'}
 const bs=!ctx.driving?ctx.barberStation():null
 if(bs&&lookingAt(bs.x,bs.z,4.8,.3))return {kind:'barber',hint:'F',text:'Kleidershop · Outfit & Frisur'}
 const rg=garageRegisterTarget()
 if(rg)return rg
 const gc=garageCar()
 if(gc&&repairCost(gc)>0&&nearRepairPoint(gc)&&lookingAt(gc.x,gc.z,9,.35))return {kind:'repair',hint:'F',text:'In der Werkstatt reparieren – '+repairCost(gc)+' $'}
 if(garageDoorInReach())return {kind:'garage',hint:'F',text:ctx.GARAGE.target?'Garagentor schließen':'Garagentor öffnen'}
 if(ctx.nearTank())return {kind:'tank',hint:'F',text:'Panzer besteigen'}
 const c=nearestCarAimed()
 if(c)return c.locked?{kind:'lockedcar',car:c,ghost:false,hint:'F',text:lockpickText(c)}:{kind:'car',car:c,hint:'F',text:'Einsteigen'}
 const gh=ghostCarAimed()
 if(gh)return ((gh.bits||0)&128)?{kind:'lockedcar',car:gh,ghost:true,hint:'F',text:lockpickText(gh)}:{kind:'ghostcar',car:gh,hint:'F',text:'Einsteigen'}
 return null
}
function actOnTarget(t){
 if(!t)return false
 switch(t.kind){
  case 'jail':ctx.serveSentence();return true
  case 'garage':toggleGarageDoor();return true
  case 'garageHold':ctx.msg('Halte F (oder E) gedrückt, um zu reparieren.');return true
  case 'repair':repairAtGarage();return true
  case 'shop':ctx.buy();return true
  case 'super':ctx.buySuper();return true
  case 'barber':ctx.openClothShop();return true
  case 'mission':return typeof ctx.missionInteract==='function'?ctx.missionInteract():false
  case 'lockedcar':ctx.msg(lockpickText(t.car));return true
  case 'register':
   if(t.ghost){
    const gh=t.car;gh.owner=playerOwnerName();gh.missing=false;gh.bits=(gh.bits||0)&~256
    ctx.mpSendAct({a:'registerCar',id:gh.netId})
    ctx.beep(660,.08);ctx.beep(880,.14,.08);ctx.msg('Fahrzeug umgeschrieben · Besitzer: '+playerOwnerName())
   }else registerCarOwnership(t.car)
   return true
  case 'car':if(ctx.toggleCar(t.car)){ctx.using=0;ctx.sprint=0;ctx.bite.visible=false;ctx.equip(ctx.active);ctx.engineAudio()}return true
  case 'ghostcar':ctx.mpSendAct({a:'enterCar',id:t.car.netId});return true
  case 'tank':ctx.enterTank();return true
  case 'tankExit':ctx.exitTank();return true
 }
 return false
}
function handleMainInteract(){
 if(ctx.pauseOpen||ctx.bustedState)return false
 const t=interactionTarget()
 if(ctx.driving){
  if(t&&(t.kind==='repair'||t.kind==='garage'))return actOnTarget(t)
  if(ctx.toggleCar()){ctx.using=0;ctx.sprint=0;ctx.bite.visible=false;ctx.equip(ctx.active);ctx.engineAudio();return true}
  return false
 }
 if(t)return actOnTarget(t)
 return false
}
function handleInteractPress(){
 return handleMainInteract()
}
function garageRepairContext(){
 if(ctx.jailed||(typeof ctx.arrest!=='undefined'&&ctx.arrest.active))return null
 if(ctx.driving){const c=ctx.driving;return c&&!c.tow&&!c.wreck&&inGarageInterior(c.x,c.z)&&repairCost(c)>0?c:null}
 if(!inGarageInterior(ctx.p.x,ctx.p.z))return null
 let best=null,bd=3.4
 for(const c of ctx.cars){
  if(c.tow||c.wreck||!inGarageInterior(c.x,c.z))continue
  const d=Math.hypot(ctx.p.x-c.x,ctx.p.z-c.z)
  if(d<bd&&repairCost(c)>0){bd=d;best=c}
 }
 return best
}
function garageDoorInReach(){
 if(typeof ctx.arrest!=='undefined'&&(ctx.arrest.active||ctx.jailed))return false
 if(!(ctx.p.x>-11.2&&ctx.p.x<-0.4&&Math.abs(ctx.p.z-13)<4.3))return false
 return garageDoorAimed()
}
function toggleGarageDoor(){
 if(!garageDoorInReach())return
 if(ctx.mpMode&&ctx.mpRole==='guest'){
  if(ctx.GARAGE.target===1){
   const blockedDoor=ctx.cars.some(c=>Math.abs(c.x+7.1)<2.5&&Math.abs(c.z-13)<2.9)||(!ctx.driving&&Math.abs(ctx.p.x+7.1)<1.9&&Math.abs(ctx.p.z-13)<2.8)
   if(blockedDoor){ctx.msg('Tor blockiert – Fahrzeug oder Person im Weg.');return}
  }
  ctx.mpSendAct({a:'garage',v:(ctx.GARAGE.target===1?0:1)});return
 }
 if(ctx.GARAGE.target===1){
  const blockedDoor=ctx.cars.some(c=>Math.abs(c.x+7.1)<2.5&&Math.abs(c.z-13)<2.9)||(!ctx.driving&&Math.abs(ctx.p.x+7.1)<1.9&&Math.abs(ctx.p.z-13)<2.8)
  if(blockedDoor){ctx.msg('Tor blockiert – Fahrzeug oder Person im Weg.');return}
  ctx.GARAGE.target=0;ctx.msg('Garagentor schließt …');ctx.beep(260,.2)
 }else{ctx.GARAGE.target=1;ctx.msg('Garagentor öffnet …');ctx.beep(340,.2)}
 if(ctx.mpMode)ctx.mpWorldDirty=true
}
function selfRepairCar(c){
 c.damage=0;c.disabled=false;c.dents=0;c.dentList=[]
 for(const m of c.dentMats||[]){const S=m.userData&&m.userData.dentS;if(S)S.fill(0)}
 for(const hl of c.holes||[])if(hl.parent)hl.parent.remove(hl)
 c.holes=[];refreshCarHitbox(c)
 ctx.msg('Auto repariert · privat und kostenlos');ctx.beep(660,.08);ctx.beep(880,.14,.08);ctx.beep(1100,.12,.17)
}
function garageRepairTick(dt){
 const c=garageRepairContext()
 if(c&&(ctx.keys.KeyE||ctx.keys.KeyF)&&!ctx.playerBlocking&&!ctx.jailed&&!(typeof ctx.arrest!=='undefined'&&ctx.arrest.active)){
  if(garageRepair.car!==c){garageRepair.car=c;garageRepair.t=0}
  garageRepair.t+=dt
  if(garageRepair.t>=5){selfRepairCar(c);garageRepair.t=0;garageRepair.c=null}
 }else{garageRepair.t=0;garageRepair.c=null}
}
function lockpickTick(dt){
 if(ctx.driving||ctx.tankDrive||ctx.jailed||ctx.bustedState||(typeof ctx.arrest!=='undefined'&&ctx.arrest.active)){lockpick.t=0;lockpick.car=null;return}
 const t=interactionTarget()
 const lk=t&&t.kind==='lockedcar'?t:null
 if(!lk||!ctx.keys.KeyF||ctx.playerBlocking||ctx.jump>0){lockpick.t=0;lockpick.car=null;return}
 if(lockpick.car!==lk.car||lockpick.ghost!==!!lk.ghost){lockpick.car=lk.car;lockpick.ghost=!!lk.ghost;lockpick.t=0}
 lockpick.t+=dt
 if(lockpick.t<LOCKPICK_TIME)return
 const c=lk.car,ghost=!!lk.ghost
 lockpick.t=0;lockpick.car=null
 const owner=carOwnerLabel(c)
 if(ghost){
  c.bits=(c.bits||0)&~128
  ctx.mpSendAct({a:'unlockCar',id:c.netId})
 }else{
  c.locked=false
  markCarMissing(c)
  if(ctx.mpMode)ctx.mpWorldDirty=true
 }
 ctx.beep(520,.05);ctx.beep(760,.07,.07);ctx.beep(980,.1,.15)
 ctx.msg('Auto von '+owner+' aufgeknackt')
 if(ctx.policeMode&&!ctx.bustedState)ctx.reportCrime(1,'Auto von '+owner+' aufgebrochen',c.x,c.z)
}
function garageRepairText(c){
 if(garageRepair.car===c&&garageRepair.t>0)return 'Reparieren … '+Math.max(0,5-garageRepair.t).toFixed(1).replace('.',',')+' s'
 return '5 s halten · Auto reparieren'
}
function nearRepairBay(x,z,r=6){
 for(const s of repairSpots())if(Math.hypot(x-s.x,z-s.z)<r)return true
 return false
}
function nearRepairPoint(c){
 if(!c)return false
 if(Math.hypot(ctx.p.x-c.x,ctx.p.z-c.z)>8.5)return false
 for(const s of repairSpots())if(Math.hypot(c.x-s.x,c.z-s.z)<5.6&&Math.hypot(ctx.p.x-s.x,ctx.p.z-s.z)<7.5)return true
 return false
}
function garageCar(){
 let best=null,bd=5.6
 for(const c of ctx.cars){
  if(c.tow||c.wreck)continue
  if(Math.hypot(ctx.p.x-c.x,ctx.p.z-c.z)>8.5)continue
  for(const s of repairSpots()){
   const d=Math.hypot(c.x-s.x,c.z-s.z)
   if(d<bd&&d<5.6&&Math.hypot(ctx.p.x-s.x,ctx.p.z-s.z)<7.5){bd=d;best=c}
  }
 }
 return best
}
function repairCost(c){
 if(!c)return 0
 if(c.disabled)return 120
 const d=c.damage||0
 if(d<=0)return (c.dents||0)>0||(c.holes&&c.holes.length)?15:0
 return d===1?15:d===2?35:70
}
function repairAtGarage(){
 const c=garageCar()
 if(!c){ctx.msg('Kein Auto in der Werkstatt.');return false}
 const cost=repairCost(c)
 if(cost<=0){ctx.msg('Das Auto ist nicht beschädigt.');return false}
 if(ctx.cash<cost){ctx.msg('Zu wenig Geld. Reparatur kostet '+cost+' $.');return false}
 ctx.cash-=cost;c.damage=0;c.disabled=false;c.dents=0;c.dentList=[]
 for(const m of c.dentMats||[]){const S=m.userData&&m.userData.dentS;if(S)S.fill(0)}
 for(const hl of c.holes||[])if(hl.parent)hl.parent.remove(hl)
 c.holes=[]
 refreshCarHitbox(c)
 ctx.msg('Auto repariert · −'+cost+' $');ctx.beep(660,.08);ctx.beep(880,.14,.08)
 return true
}
function hitCar(point){
 // Kugel trifft die gedrehte Hitbox des Autos, nicht ein achsenparalleles Quadrat.
 const c=ctx.cars.find(c=>{
  if(c===ctx.driving)return false
  const b=c.bounds
  if(point.y<0||point.y>b.h+.05)return false
  const dx=point.x-b.x,dz=point.z-b.z,co=Math.cos(b.angle),si=Math.sin(b.angle)
  return Math.abs(dx*co-dz*si)<=b.w+.04&&Math.abs(dx*si+dz*co)<=b.d+.04
 })
 if(!c||c.wreck||c.disabled||c.tow)return
 if(c.police)ctx.alertPolice(2,'Polizeiauto beschädigt',point.x,point.z)
 else ctx.reportCrime(1,'Auto beschädigt',point.x,point.z)
 damageCar(c,point)
}
// --- Abschleppen: Wagen mit Anhaenger und Kran holt kaputte Autos aus der Stadt ---
const towQueue=[],towTrucks=[]
// CITY_EXITS wird aus den Straßenachsen am Weltrand erzeugt (siehe buildTrafficNet).
function requestTow(c,priority=2){
 if(!c||c.towed||c.towRequested||c.tow||c._scrapped)return
 c.towRequested=true;c.towPriority=priority;towQueue.push(c)
 towQueue.sort((a,b)=>(a.towPriority??2)-(b.towPriority??2))
}
function scrapCar(c){
 if(!c||c._scrapped)return
 c._scrapped=true;c.towed=true
 if(c===ctx.driving)leaveCar(c)
 const bi=ctx.obstacles.indexOf(c.bounds);if(bi>=0)ctx.obstacles.splice(bi,1)
   const ci=ctx.cars.indexOf(c);if(ci>=0)ctx.cars.splice(ci,1)
  const qi=towQueue.indexOf(c);if(qi>=0)towQueue.splice(qi,1)
  const pu=ctx.policeUnits.find(u=>u.car===c)
  if(pu){pu.car=null;if(!pu._removed){pu._removed=true;ctx.policeUnits.splice(ctx.policeUnits.indexOf(pu),1);for(const o of [...pu.officers])ctx.removeOfficer(o);pu.officers.length=0}}
  scene.remove(c.body)
  ctx.freeSpokes(c)
  ctx.markNavDirty()
}
function makeTrailer(truckBody){
 const g=group(truckBody,0,0,7.2)
 box(g,0x3a3f47,0,.98,0,2.3,.14,5.6)
 box(g,0x6e747b,0,1.06,0,2.2,.04,5.4)
 for(const s of [-1,1]){
  box(g,0x1f2229,s*1.14,1.25,0,.08,.22,5.5)
  box(g,0xffb333,s*1.14,1.38,-2.4,.09,.1,.5)
  box(g,0xffb333,s*1.14,1.38,2.4,.09,.1,.5)
  box(g,0xe32932,s*.8,1.2,2.82,.3,.12,.05)
  box(g,0x9aa0a6,s*1.05,.5,1.55,.3,.9,.9)
  box(g,0x9aa0a6,s*1.05,.5,-1.55,.3,.9,.9)
  for(const z of [-1.55,1.55]){
   const w=cyl(g,0x101018,s*1.05,.45,z,.9,.3,.9);w.rotation.z=PI/2
   const hub=cyl(g,0xb7bfca,s*1.2,.45,z,.42,.04,.42);hub.rotation.z=PI/2
  }
 }
 for(const s of [-1,1]){const r=box(g,0x4a5058,s*.85,1.02,2.95,.7,.07,.9);r.rotation.x=.28}
 box(g,0x2b2f36,0,.62,-3.35,.16,.14,1.5)
 box(g,0x1f2229,0,.62,-4.05,.34,.22,.3)
 return g
}
const TOW_BOOM_LEN=5.2,TOW_BED_Y=1.10
function roofHookH(c){return Math.max(1.05,(c.bounds.h||1.45)*.92)}
function setCraneCableWorld(u,tipWorld,hookWorld){
 const body=u.car.body;body.updateWorldMatrix(true,false)
 const a=body.worldToLocal(tipWorld.clone()),b=body.worldToLocal(hookWorld.clone())
 const d=b.clone().sub(a),len=Math.max(.05,d.length());d.divideScalar(len)
 u.cable.position.copy(a).addScaledVector(d,len/2);u.cable.scale.set(.05,len,.05)
 u.cable.quaternion.setFromUnitVectors(V(0,1,0),d)
 u.hook.position.copy(b);u.hook.quaternion.copy(u.cable.quaternion)
}
function updateCraneCable(u,hookWorld){
 const body=u.car.body;body.updateWorldMatrix(true,false)
 const hl=body.worldToLocal(hookWorld.clone())
 const dx=hl.x,dz=hl.z-3.0,horiz=Math.hypot(dx,dz)
 const yaw=Math.atan2(dx,dz),cosA=clamp(horiz/TOW_BOOM_LEN,.02,1),alpha=Math.acos(cosA)
 u.boom.rotation.order='YXZ';u.boom.rotation.set(-alpha,yaw,0);u.boom.updateWorldMatrix(true,false)
 const tip=u.boom.localToWorld(V(0,0,TOW_BOOM_LEN))
 setCraneCableWorld(u,tip,hookWorld)
}
function craneRestHook(u){
 u.boom.rotation.order='YXZ';u.boom.rotation.set(-.12,0,0);u.boom.updateWorldMatrix(true,false)
 const tip=u.boom.localToWorld(V(0,0,TOW_BOOM_LEN));tip.y-=.9;return tip
}
function setCraneRest(u){
 if(!u||!u.boom||!u.car)return
 u.boom.rotation.order='YXZ';u.boom.rotation.set(-.12,0,0);u.boom.updateWorldMatrix(true,false)
 const tip=u.boom.localToWorld(V(0,0,TOW_BOOM_LEN)),hook=tip.clone();hook.y-=.9
 setCraneCableWorld(u,tip,hook)
}
function spawnTow(c){
 const t=ctx.car(ctx.STATION.depot.x,ctx.STATION.depot.z,1,'tow')
 if(!t)return null
 t.tow=true;t.police=false;t.loose=false
 t.angle=PI;t.body.rotation.y=PI;Object.assign(t.bounds,{x:t.x,z:t.z,angle:t.angle})
 const trailer=makeTrailer(t.body)
 box(t.body,0x2b2f36,0,2.15,3.0,.34,2.1,.34)
 const boom=group(t.body,0,3.2,3.0)
 box(boom,0xf0a020,0,0,2.6,.26,.26,5.2)
 box(boom,0x2b2f36,0,0,5.2,.34,.34,.34)
 boom.rotation.order='YXZ';boom.rotation.x=-.12
 const cable=cyl(t.body,0x1b1b23,0,0,0,.05,1,.05)
 const hook=box(t.body,0x2b2f36,0,0,0,.24,.24,.12)
 const driver=ctx.makeDriver(t.body,t.seat||{x:-.36,y:.55,z:-.15})
 const u={car:t,D:{...ctx.DRIVE,maxSpeed:7.8,accel:6.6,halfWidth:Math.max(.95,t.bounds.w-.28),halfLength:t.bounds.d+.25},target:c,state:'drive',path:null,pathI:0,pathT:0,goal:null,stuck:0,rev:0,hookT:0,waitT:0,
  trailer,boom,cable,hook,loaded:null,craneT:0,cranePhase:null,pick:null,exit:null,towT:0,driver,approach:null,approachSide:false,unloadT:0,stage:null,stageTries:0,stageTx:undefined,stageTz:undefined,stageFailT:0}
 u.boom.rotation.order='YXZ'
 setCraneRest(u)
 towTrucks.push(u)
 return u
}
function removeTow(u){
 if(!u||u._removed)return
 u._removed=true
 const i=towTrucks.indexOf(u);if(i>=0)towTrucks.splice(i,1)
 const c=u.car
 if(c){
  const bi=ctx.obstacles.indexOf(c.bounds);if(bi>=0)ctx.obstacles.splice(bi,1)
  const ci=ctx.cars.indexOf(c);if(ci>=0)ctx.cars.splice(ci,1)
  scene.remove(c.body)
  ctx.freeSpokes(c)
 }
 if(u.loaded){scene.remove(u.loaded.body);u.loaded=null}
 ctx.markNavDirty()
}
function abortTow(u){
 if(!u||u._removed)return
 const t=u.target,cc=u.loaded
 if(cc){
  const s=u.pick||{x:cc.x,z:cc.z,angle:cc.angle}
  cc.loaded=false;cc.towed=false;cc.towRequested=false;cc.towPriority=2
  cc.x=clamp(s.x,-ctx.WORLD_LIM+3,ctx.WORLD_LIM-3);cc.z=clamp(s.z,-ctx.WORLD_LIM+3,ctx.WORLD_LIM-3);cc.angle=s.angle;cc.vx=cc.vz=cc.yawRate=0;cc.speed=0
  const gy=ctx.ground(cc.x,cc.z)-.013
  cc.body.position.set(cc.x,gy,cc.z);cc.body.rotation.y=cc.angle
  const old=ctx.obstacles.indexOf(cc.bounds);if(old>=0)ctx.obstacles.splice(old,1)
  const b=ctx.addBox(cc.x,cc.z,cc.bounds.w*2,cc.bounds.d*2,cc.angle,cc.bounds.h);b.car=cc;cc.bounds=b
  if(!ctx.cars.includes(cc))ctx.cars.push(cc)
  u.loaded=null;u.target=null;u.pick=null
  ctx.markNavDirty()
 }else if(t){t.towRequested=false;t.towed=false;t.towPriority=2}
 const c=u.car;if(c){c.vx=c.vz=c.yawRate=c.speed=0}
 removeTow(u)
}
function detachForLift(c,u){
 c.towed=true;c.loaded=true;c.towRequested=false
 const bi=ctx.obstacles.indexOf(c.bounds);if(bi>=0)ctx.obstacles.splice(bi,1)
 const ci=ctx.cars.indexOf(c);if(ci>=0)ctx.cars.splice(ci,1)
 if(c.police){const pu=ctx.policeUnits.find(x=>x.car===c);if(pu){pu.car=null;pu.mode='foot';if(!pu.officers.some(o=>!o.down&&!o.dead))ctx.removePolice(pu)}}
 ctx.markNavDirty()
 u.loaded=c
}
function towOccupied(t){
 return ctx.driving===t||(t.police&&ctx.policeUnits.some(pu=>pu.car===t&&pu.officers.some(o=>o.copState==='car')))
}
function towBed(u){
 u.trailer.updateWorldMatrix(true,false)
 return u.trailer.localToWorld(V(0,TOW_BED_Y,0))
}
function followTrailer(u){
 const cc=u.loaded;if(!cc||!u.car)return
 const bed=towBed(u)
 cc.body.position.copy(bed);cc.body.rotation.y=u.car.angle
}
function towStageCheck(u,t,pose){
 const co=Math.cos(pose.angle),si=Math.sin(pose.angle)
 const px=pose.x+Math.sin(pose.angle)*3.0,pz=pose.z+Math.cos(pose.angle)*3.0
 const d=Math.hypot(t.x-px,t.z-pz)
 if(d<1.65||d>4.82)return false
 const sideGap=1.3+(t.bounds.w||.95)+.35
 for(const z of [-2.6,0,2.5,4.7,6.4,8.1,9.8])for(const x of [-1.22,0,1.22]){
  const wx=pose.x+x*co+z*si,wz=pose.z-x*si+z*co
  if(Math.abs(wx)>ctx.WORLD_LIM-1.2||Math.abs(wz)>ctx.WORLD_LIM-1.2)return false
  for(const b of ctx.obsNear(wx,wz,1.3)){
   if(b===u.car.bounds||b===t.bounds||b.car===t||b.car===u.car||b.y0>1.1)continue
   if(ctx.colliderPush(wx,wz,.44,b))return false
  }
  for(const oc of ctx.cars){
   if(oc===u.car||oc===t||oc.tow)continue
   if(Math.hypot(oc.x-wx,oc.z-wz)<Math.max(oc.bounds.w,oc.bounds.d)*.7+.55)return false
  }
 }
 if(Math.abs(pose.lx)<sideGap)return true
 return true
}
function pickTowStage(u,t){
 const base=Math.round(t.angle/(PI/2))*(PI/2)
 const sideX=Math.max(2.85,1.45+(t.bounds.w||.95)+.55)
 let best=null,bs=1e9
 for(const ang of [base,base+PI]){
  const co=Math.cos(ang),si=Math.sin(ang)
  for(const lz of [6.4,4.4,2.2,0.2])for(const side of [1,-1]){
   const lx=side*sideX
   const wx=t.x-lx*co-lz*si,wz=t.z+lx*si-lz*co
   if(Math.abs(wx)>ctx.WORLD_LIM-5||Math.abs(wz)>ctx.WORLD_LIM-5)continue
   const pose={x:wx,z:wz,angle:ang,lx,lz}
   if(!towStageCheck(u,t,pose))continue
   const apx=clamp(wx+si*14,-ctx.WORLD_LIM+4,ctx.WORLD_LIM-4),apz=clamp(wz+co*14,-ctx.WORLD_LIM+4,ctx.WORLD_LIM-4)
   let clear=true
   for(const b of ctx.obsNear(apx,apz,1.8)){
    if(b===u.car.bounds||b===t.bounds||b.car===t||b.car===u.car||b.y0>1.1)continue
    if(ctx.colliderPush(apx,apz,1.55,b)){clear=false;break}
   }
   if(!clear)continue
   const score=Math.hypot(apx-u.car.x,apz-u.car.z)
   if(score<bs){bs=score;best=pose}
  }
 }
 return best
}
function towTick(dt){
 towQueue.sort((a,b)=>(a.towPriority??2)-(b.towPriority??2))
 for(let i=0;i<towQueue.length;){
  const c=towQueue[i]
  if(!ctx.cars.includes(c)||c.towed){towQueue.splice(i,1);continue}
  if(towTrucks.length>=2)break
  if(spawnTow(c))towQueue.splice(i,1);else i++
 }
 for(const u of [...towTrucks]){
  const c=u.car,t=u.target
  if(u.state!=='crane'&&u.state!=='tow'&&u.state!=='unload'&&(!t||!ctx.cars.includes(t)||t.towed)){removeTow(u);continue}
  u.phaseT=(u.phaseT||0)+dt
  if((u.state==='drive'&&u.phaseT>60)||(u.state==='align'&&u.phaseT>20)||(u.state==='crane'&&u.phaseT>12)||(u.state==='tow'&&u.phaseT>110)||(u.state==='unload'&&u.phaseT>30)){abortTow(u);continue}
  ctx.animDriver(u.driver,dt,c.steer||0,Math.hypot(c.vx,c.vz))
  if(u.state==='drive'||u.state==='align'){
   if(towOccupied(t)){u.waitT+=dt;if(u.waitT>.25){u.path=null;u.tp=null;u.goal=null;u.waitT=0};setCraneRest(u);continue}
   if(!u.stage||Math.hypot(t.x-(u.stageTx??1e9),t.z-(u.stageTz??1e9))>.7){
    if(u.stageTx===undefined||Math.hypot(t.x-u.stageTx,t.z-u.stageTz)>.7)u.stageTries=0
    u.stage=pickTowStage(u,t)
    if(!u.stage){
     u.stageFailT+=dt
     if(u.stageFailT>1.5){u.stageFailT=0;u.stageTries=0}
     if(u.state==='align'){u.state='drive';u.phaseT=Math.min(u.phaseT,45);u.path=null;u.tp=null;u.goal=null}
     ctx.policeDriveTo(u,dt,t.x,t.z,9,2.4);setCraneRest(u);continue
    }
    u.stageFailT=0;u.stageTx=t.x;u.stageTz=t.z;u.path=null;u.tp=null;u.goal=null
   }
   const st=u.stage,si=Math.sin(st.angle),co=Math.cos(st.angle)
   const apx=clamp(st.x+si*14,-ctx.WORLD_LIM+4,ctx.WORLD_LIM-4),apz=clamp(st.z+co*14,-ctx.WORLD_LIM+4,ctx.WORLD_LIM-4)
   if(u.state==='drive'){
    const d=ctx.policeDriveTo(u,dt,apx,apz,1.1,2.4)
    setCraneRest(u)
    if((d<2.3&&Math.hypot(c.vx,c.vz)<2.2)||Math.hypot(c.x-apx,c.z-apz)<1.6){u.state='align';u.phaseT=0;u.path=null;u.tp=null;u.goal=null;u.towT=0}
   }else{
    // Langsame Ausrichtfahrt auf die Stellposition (ohne Traffic-Lane, damit der Anhaenger nicht am Zielauto haengt).
    let sp=Math.hypot(c.vx,c.vz)
    const dx=st.x-c.x,dz=st.z-c.z,d=Math.hypot(dx,dz)
    const ta=Math.atan2(-dx,-dz);let diff=ta-c.angle;diff=Math.atan2(Math.sin(diff),Math.cos(diff))
    const steer=clamp(diff*2.1,-1,1)
    let throttle=1,brake=0
    if(d<9)throttle=clamp(d*.12,.12,.6)
    if(sp>3&&d<10){brake=.3;throttle=Math.min(throttle,.2)}
    if(d<1.0){throttle=0;brake=0}
    if(Math.abs(diff)>.7)throttle=Math.min(throttle,.25)
    const pvx=c.vx,pvz=c.vz
    const impact=ctx.stepDrive(c,{throttle,brake,steer,handbrake:d<1.0},dt,ctx.obsNear(c.x,c.z,12),u.D)
    if(impact>3)u.stuck=(u.stuck||0)+dt;else u.stuck=Math.max(0,(u.stuck||0)-dt*2)
    if(impact>=DENT_MIN_SPEED)ctx.carWallImpact(c,impact,pvx,pvz,5.5,.7)
    ctx.handleCarEvents(c)
    Object.assign(c.bounds,{x:c.x,z:c.z,angle:c.angle})
    const gy=ctx.ground(c.x,c.z)-.013
    c.y+=(gy-(c.y||0))*(1-Math.exp(-dt*14))
    c.body.position.set(c.x,c.y,c.z);c.body.rotation.y=c.angle
    if(Math.abs(c.speed)>.004){c.roll+=c.speed*dt/((c.wheelD??.803)*.448);ctx.rollWheels(c)}
    c.loose=false
    setCraneRest(u)
    sp=Math.hypot(c.vx,c.vz)
    if(d<1.35&&sp<1.7){
     c.x=st.x;c.z=st.z;c.angle=st.angle;c.vx=c.vz=0;c.yawRate=0;c.speed=0;c.steer=0
     Object.assign(c.bounds,{x:c.x,z:c.z,angle:c.angle})
     c.body.position.set(c.x,c.y||ctx.ground(c.x,c.z)-.013,c.z);c.body.rotation.y=c.angle
     if(towStageCheck(u,t,st)){
      u.pick={x:t.x,y:t.body.position.y,z:t.z,angle:t.angle,hookH:roofHookH(t)}
      u.cranePhase='attach';u.craneT=0;u.state='crane';u.phaseT=0;u.stage=null;u.stuck=0
      ctx.msg('Der Kran hebt das Auto auf den Anhänger.')
     }else{u.stage=null;u.state='drive';u.phaseT=0;u.path=null;u.tp=null;u.goal=null}
    }else if(u.stuck>5){u.stage=null;u.state='drive';u.stuck=0;u.path=null;u.tp=null;u.goal=null;u.phaseT=Math.min(u.phaseT,40)}
   }
  }else if(u.state==='crane'){
   c.vx=c.vz=0;c.speed=0;c.yawRate=0;c.steer=0
   const tt=u.loaded||t,pk=u.pick
   if(!pk||!tt){abortTow(u);continue}
   u.craneT+=dt
   const hookH=pk.hookH
   let hw=null,finished=false
   if(u.cranePhase==='attach'){
    const k=ctx.smooth(clamp(u.craneT/.9,0,1)),restH=craneRestHook(u)
    hw=restH.lerp(V(pk.x,pk.y+hookH,pk.z),k)
    tt.body.position.set(pk.x,pk.y,pk.z);tt.body.rotation.y=pk.angle
    if(u.craneT>=.9){u.cranePhase='lift';u.craneT=0;detachForLift(tt,u)}
   }else if(u.cranePhase==='lift'){
    const k=ctx.smooth(clamp(u.craneT/1.05,0,1)),liftY=Math.max(pk.y+1.0,c.y+2.15),y=pk.y+(liftY-pk.y)*k
    tt.body.position.set(pk.x,y,pk.z);tt.body.rotation.y=pk.angle
    hw=V(pk.x,y+hookH,pk.z)
    if(k>=1){u.cranePhase='swing';u.craneT=0}
   }else if(u.cranePhase==='swing'){
    const k=ctx.smooth(clamp(u.craneT/1.5,0,1)),bed=towBed(u),liftY=Math.max(pk.y+1.0,c.y+2.15)
    const x=pk.x+(bed.x-pk.x)*k,z=pk.z+(bed.z-pk.z)*k
    let da=((c.angle-pk.angle+PI)%(2*PI)+2*PI)%(2*PI)-PI
    tt.body.position.set(x,liftY,z);tt.body.rotation.y=pk.angle+da*k
    hw=V(x,liftY+hookH,z)
    if(k>=1){u.cranePhase='lower';u.craneT=0}
   }else{
    const k=ctx.smooth(clamp(u.craneT/.85,0,1)),bed=towBed(u),liftY=Math.max(pk.y+1.0,c.y+2.15),y=liftY+(bed.y-liftY)*k
    tt.body.position.set(bed.x,y,bed.z);tt.body.rotation.y=c.angle
    hw=V(bed.x,y+hookH,bed.z)
    if(k>=1){
     finished=true;u.state='tow';u.path=null;u.tp=null;u.goal=null;u.towT=0;u.phaseT=0;u.cranePhase=null
     followTrailer(u);setCraneRest(u)
     if(tt.towGarage){u.exit=null;ctx.msg('Abschleppwagen bringt dein Auto zur Garage.')}
     else{
      let best=ctx.CITY_EXITS[0],bd=1e9
      const fx0=-Math.sin(c.angle),fz0=-Math.cos(c.angle)
      for(const ex of ctx.CITY_EXITS){
       const dx=ex[0]-c.x,dz=ex[1]-c.z,dd=Math.hypot(dx,dz)
       const score=dd+(((dx*fx0+dz*fz0)/(dd||1))<.25?dd*.8+130:0)
       if(score<bd){bd=score;best=ex}
      }
      u.exit=best;ctx.msg('Abschleppwagen fährt aus der Stadt.')
     }
    }
   }
   if(!finished&&hw)updateCraneCable(u,hw)
  }else if(u.state==='tow'){
   const tt=u.loaded
   if(!tt){abortTow(u);continue}
   u.towT+=dt
   if(t&&t.towGarage){
    const d=ctx.policeDriveToGrid(u,dt,ctx.GARAGE.bayX,ctx.GARAGE.bayZ,4.6,2.4)
    if(d<7||Math.hypot(c.x-ctx.GARAGE.bayX,c.z-ctx.GARAGE.bayZ)<8.5){
     followTrailer(u);setCraneRest(u)
     u.start={x:tt.body.position.x,y:tt.body.position.y,z:tt.body.position.z,angle:c.angle}
     u.state='unload';u.unloadT=0;u.phaseT=0;continue
    }
   }else{
    const ex=u.exit||ctx.CITY_EXITS[0]
    const d=ctx.policeDriveTo(u,dt,ex[0],ex[1],6.5,2.4)
    if(d<10||Math.hypot(c.x-ex[0],c.z-ex[1])<12||u.stuck>7){removeTow(u);continue}
   }
   followTrailer(u);setCraneRest(u)
  }else if(u.state==='unload'){
   u.unloadT+=dt/2.2
   const k=ctx.smooth(clamp(u.unloadT,0,1)),s=u.start
   const gy=ctx.ground(ctx.GARAGE.bayX,ctx.GARAGE.bayZ)-.013
   u.loaded.body.position.set(s.x+(ctx.GARAGE.bayX-s.x)*k,s.y+(gy-s.y)*k+Math.sin(PI*k)*.8,s.z+(ctx.GARAGE.bayZ-s.z)*k)
   let da=((PI/2-s.angle+PI)%(2*PI)+2*PI)%(2*PI)-PI
   u.loaded.body.rotation.y=s.angle+da*k
   setCraneRest(u)
   if(u.unloadT>=1){
    const cc=u.loaded;cc.towed=false;cc.loaded=false;cc.towGarage=false;cc.towRequested=false;cc.x=ctx.GARAGE.bayX;cc.z=ctx.GARAGE.bayZ;cc.angle=PI/2;cc.vx=cc.vz=0;cc.yawRate=0
    cc.body.position.set(cc.x,gy,cc.z);cc.body.rotation.y=cc.angle
    const b=ctx.addBox(cc.x,cc.z,cc.bounds.w*2,cc.bounds.d*2,cc.angle,cc.bounds.h);b.car=cc;cc.bounds=b
    ctx.cars.push(cc);u.loaded=null;removeTow(u);ctx.markNavDirty();ctx.msg('Auto steht in der Garage. F zum Reparieren.')
   }
  }
 }
}
  Object.defineProperties(ctx, {
    "DENT_MIN_SPEED": { configurable: true, enumerable: true, get: () => DENT_MIN_SPEED, set: v => { DENT_MIN_SPEED = v } },
    "LOCKPICK_TIME": { configurable: true, enumerable: true, get: () => LOCKPICK_TIME, set: v => { LOCKPICK_TIME = v } },
    "TOW_BED_Y": { configurable: true, enumerable: true, get: () => TOW_BED_Y, set: v => { TOW_BED_Y = v } },
    "TOW_BOOM_LEN": { configurable: true, enumerable: true, get: () => TOW_BOOM_LEN, set: v => { TOW_BOOM_LEN = v } },
    "abortTow": { configurable: true, enumerable: true, get: () => abortTow, set: v => { abortTow = v } },
    "actOnTarget": { configurable: true, enumerable: true, get: () => actOnTarget, set: v => { actOnTarget = v } },
    "aimCarCheck": { configurable: true, enumerable: true, get: () => aimCarCheck, set: v => { aimCarCheck = v } },
    "carOwnerLabel": { configurable: true, enumerable: true, get: () => carOwnerLabel, set: v => { carOwnerLabel = v } },
    "craneRestHook": { configurable: true, enumerable: true, get: () => craneRestHook, set: v => { craneRestHook = v } },
    "damageCar": { configurable: true, enumerable: true, get: () => damageCar, set: v => { damageCar = v } },
    "dentCar": { configurable: true, enumerable: true, get: () => dentCar, set: v => { dentCar = v } },
    "detachForLift": { configurable: true, enumerable: true, get: () => detachForLift, set: v => { detachForLift = v } },
    "followTrailer": { configurable: true, enumerable: true, get: () => followTrailer, set: v => { followTrailer = v } },
    "garageCar": { configurable: true, enumerable: true, get: () => garageCar, set: v => { garageCar = v } },
    "garageDoorAimed": { configurable: true, enumerable: true, get: () => garageDoorAimed, set: v => { garageDoorAimed = v } },
    "garageDoorInReach": { configurable: true, enumerable: true, get: () => garageDoorInReach, set: v => { garageDoorInReach = v } },
    "garageRegisterTarget": { configurable: true, enumerable: true, get: () => garageRegisterTarget, set: v => { garageRegisterTarget = v } },
    "garageRepair": { configurable: true, enumerable: true, get: () => garageRepair, set: v => { garageRepair = v } },
    "garageRepairContext": { configurable: true, enumerable: true, get: () => garageRepairContext, set: v => { garageRepairContext = v } },
    "garageRepairText": { configurable: true, enumerable: true, get: () => garageRepairText, set: v => { garageRepairText = v } },
    "garageRepairTick": { configurable: true, enumerable: true, get: () => garageRepairTick, set: v => { garageRepairTick = v } },
    "ghostCarAimed": { configurable: true, enumerable: true, get: () => ghostCarAimed, set: v => { ghostCarAimed = v } },
    "handleInteractPress": { configurable: true, enumerable: true, get: () => handleInteractPress, set: v => { handleInteractPress = v } },
    "handleMainInteract": { configurable: true, enumerable: true, get: () => handleMainInteract, set: v => { handleMainInteract = v } },
    "hitCar": { configurable: true, enumerable: true, get: () => hitCar, set: v => { hitCar = v } },
    "inGarageInterior": { configurable: true, enumerable: true, get: () => inGarageInterior, set: v => { inGarageInterior = v } },
    "interactionTarget": { configurable: true, enumerable: true, get: () => interactionTarget, set: v => { interactionTarget = v } },
    "leaveCar": { configurable: true, enumerable: true, get: () => leaveCar, set: v => { leaveCar = v } },
    "lockpick": { configurable: true, enumerable: true, get: () => lockpick, set: v => { lockpick = v } },
    "lockpickText": { configurable: true, enumerable: true, get: () => lockpickText, set: v => { lockpickText = v } },
    "lockpickTick": { configurable: true, enumerable: true, get: () => lockpickTick, set: v => { lockpickTick = v } },
    "lookingAt": { configurable: true, enumerable: true, get: () => lookingAt, set: v => { lookingAt = v } },
    "makeTrailer": { configurable: true, enumerable: true, get: () => makeTrailer, set: v => { makeTrailer = v } },
    "markCarMissing": { configurable: true, enumerable: true, get: () => markCarMissing, set: v => { markCarMissing = v } },
    "nearRepairBay": { configurable: true, enumerable: true, get: () => nearRepairBay, set: v => { nearRepairBay = v } },
    "nearRepairPoint": { configurable: true, enumerable: true, get: () => nearRepairPoint, set: v => { nearRepairPoint = v } },
    "nearestCarAimed": { configurable: true, enumerable: true, get: () => nearestCarAimed, set: v => { nearestCarAimed = v } },
    "pickTowStage": { configurable: true, enumerable: true, get: () => pickTowStage, set: v => { pickTowStage = v } },
    "playerOwnerName": { configurable: true, enumerable: true, get: () => playerOwnerName, set: v => { playerOwnerName = v } },
    "refreshCarHitbox": { configurable: true, enumerable: true, get: () => refreshCarHitbox, set: v => { refreshCarHitbox = v } },
    "registerCarOwnership": { configurable: true, enumerable: true, get: () => registerCarOwnership, set: v => { registerCarOwnership = v } },
    "removeTow": { configurable: true, enumerable: true, get: () => removeTow, set: v => { removeTow = v } },
    "repairAtGarage": { configurable: true, enumerable: true, get: () => repairAtGarage, set: v => { repairAtGarage = v } },
    "repairCost": { configurable: true, enumerable: true, get: () => repairCost, set: v => { repairCost = v } },
    "repairSpots": { configurable: true, enumerable: true, get: () => repairSpots, set: v => { repairSpots = v } },
    "requestTow": { configurable: true, enumerable: true, get: () => requestTow, set: v => { requestTow = v } },
    "roofHookH": { configurable: true, enumerable: true, get: () => roofHookH, set: v => { roofHookH = v } },
    "scrapCar": { configurable: true, enumerable: true, get: () => scrapCar, set: v => { scrapCar = v } },
    "selfRepairCar": { configurable: true, enumerable: true, get: () => selfRepairCar, set: v => { selfRepairCar = v } },
    "setCraneCableWorld": { configurable: true, enumerable: true, get: () => setCraneCableWorld, set: v => { setCraneCableWorld = v } },
    "setCraneRest": { configurable: true, enumerable: true, get: () => setCraneRest, set: v => { setCraneRest = v } },
    "snapDentLocal": { configurable: true, enumerable: true, get: () => snapDentLocal, set: v => { snapDentLocal = v } },
    "spawnTow": { configurable: true, enumerable: true, get: () => spawnTow, set: v => { spawnTow = v } },
    "syncUnitD": { configurable: true, enumerable: true, get: () => syncUnitD, set: v => { syncUnitD = v } },
    "toggleGarageDoor": { configurable: true, enumerable: true, get: () => toggleGarageDoor, set: v => { toggleGarageDoor = v } },
    "towBed": { configurable: true, enumerable: true, get: () => towBed, set: v => { towBed = v } },
    "towOccupied": { configurable: true, enumerable: true, get: () => towOccupied, set: v => { towOccupied = v } },
    "towQueue": { configurable: true, enumerable: true, get: () => towQueue, set: v => { towQueue = v } },
    "towStageCheck": { configurable: true, enumerable: true, get: () => towStageCheck, set: v => { towStageCheck = v } },
    "towTick": { configurable: true, enumerable: true, get: () => towTick, set: v => { towTick = v } },
    "towTrucks": { configurable: true, enumerable: true, get: () => towTrucks, set: v => { towTrucks = v } },
    "updateCraneCable": { configurable: true, enumerable: true, get: () => updateCraneCable, set: v => { updateCraneCable = v } },
    "viewDirXZ": { configurable: true, enumerable: true, get: () => viewDirXZ, set: v => { viewDirXZ = v } },
  })
}
