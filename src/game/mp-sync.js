// mp-sync: aus dem frueheren Monolith extrahiert. Spielzustand kommt ueber ctx.
import { T, scene, group, mesh, PI, V, clamp, box } from '../render/core.js'
import { rnd } from '../core/rng.js'
import { $ } from '../ui/dom.js'
import { MSG } from '../net/protocol.js'

export function install(ctx) {

function mpLocalState(){
 const w={wanted: ctx.wanted,seen:ctx.policeSeen?1:0}
 const l={o:ctx.currentOutfit,h:ctx.currentHair,fi:ctx.fistsMode?1:0,it:ctx.fistsMode?-1:ctx.active,bk:ctx.playerBlocking?1:0,pu:ctx.playerPunch?1:0,bu:ctx.buckets}
   if(ctx.driving){
   if(ctx.mpMode&&ctx.mpRole==='guest'){l.cd=Math.max(0,Math.round(ctx.driving.damage||0));if(ctx.driving.disabled)l.cdis=1;if(ctx.isCarDrifting(ctx.driving))l.dr=1}
   return {x:+ctx.driving.x.toFixed(2),y:+(ctx.driving.y||0).toFixed(2),z:+ctx.driving.z.toFixed(2),a:+ctx.driving.angle.toFixed(2),
   v:{t:ctx.driving.type,c:ctx.driving.carPaint,id:ctx.driving.mpNetId||0,x:+ctx.driving.x.toFixed(2),z:+ctx.driving.z.toFixed(2),a:+ctx.driving.angle.toFixed(2),s:+ctx.driving.speed.toFixed(1),st:+ctx.driving.steer.toFixed(2)},w,l}
   }

 return {x:+ctx.p.x.toFixed(2),y:+ctx.p.y.toFixed(2),z:+ctx.p.z.toFixed(2),a:+ctx.player.body.rotation.y.toFixed(2),w,l}
}

function mpSyncSend(force){
 if(!ctx.mpMode||!ctx.mpConnected)return
 const now=performance.now()
 if(!force&&now-ctx.mpLastSent<100)return
 const guests=ctx.mpRole==='host'?ctx.mpHostGuests():null
 const conn=ctx.mpRole==='host'?null:ctx.mpHostConn
 if(ctx.mpRole==='host'?(!guests||!guests.length):(!conn||!conn.open))return
 ctx.mpLastSent=now
 const payload={t:MSG.STATE,id:ctx.mpId,name:ctx.mpName,me:mpLocalState(),ev:ctx.mpOutbox.splice(0,12)}
 if(ctx.mpRole==='host')ctx.mpBroadcastGuest(payload)
 else{try{conn.send(payload)}catch{}}
}

function mpPoliceCaseSync(r,me){
 if(!r||!me)return
 let cs=null
 for(const c of ctx.policeExtraCases)if(c.remote&&c.remoteId===r.id){cs=c;break}
 const w=me.w&&typeof me.w==='object'?me.w:null
 const wl=w?Math.max(0,Math.min(5,+w.wanted||0)):0
 const taken=r.drive&&r.carNet?mpTakenCars.get(r.carNet):null
 const rMissing=!!(taken&&taken.missing&&r.drive)
 if(wl<=0&&!rMissing){if(cs)ctx.policeDropCase(cs);return}
 if(!cs){cs={id:'mp:'+r.id,remote:true,remoteId:r.id,name:r.name||'Spieler',wanted:wl,missing:false,missingCar:null,lastKnown:null,lastSeen:-99,seen:false,plan:null,planDirty:true,searched:new Set(),searchedInfo:new Map(),field:null,flight:null,scanT:0,searchWave:0,inspectLk:null,lastSync:ctx.time};ctx.policeExtraCases.push(cs)}
 const prevW=cs.wanted||0,wasMissing=!!cs.missing
 cs.name=r.name||cs.name;cs.wanted=wl;cs.missing=rMissing;cs.lastSync=ctx.time
 if(rMissing){
  cs.missingCar={type:taken.type,paint:taken.carPaint,owner:taken.ownerName||'',netId:taken.netId||0}
  const spd=Math.min(40,Math.abs(+r.drive.s||0)),px2=+r.drive.x||+me.x||r.x||0,pz2=+r.drive.z||+me.z||r.z||0
  const a=+r.drive.a||0,dirV={x:-Math.sin(a),z:-Math.cos(a),speed:spd}
  cs.seen=false;cs.lastKnown={x:px2,z:pz2,t:ctx.time};cs.lastSeen=ctx.time
  cs.flight={x:dirV.x,z:dirV.z,t:ctx.time,vehicle:true,source:'missing',speed:spd}
  if(!cs.field||!wasMissing||ctx.time-(cs._missResetT||-99)>.4){
   cs.planDirty=true;cs._missResetT=ctx.time
   ctx.probReset(px2,pz2,dirV,true,{seen:false,newEpoch:!wasMissing||!cs.field,speed:spd},cs)
  }
 }
 const px=+me.x||r.x||0,pz=+me.z||r.z||0
 const seen=!!(w&&+w.seen)
 const had=prevW>0
 if(seen&&!rMissing){
  const prev=cs.lastKnown
  const dx=prev?px-prev.x:0,dz=prev?pz-prev.z:0,mv=Math.hypot(dx,dz)
  const dir=mv>.35?{x:dx/mv,z:dz/mv}:(cs.flight?{x:cs.flight.x,z:cs.flight.z}:null)
  const wasSeen=cs.seen
  const fresh=!had||!wasSeen||!cs.field||!cs.field.seen||ctx.time-(cs.field.sightAt||-99)>1.0
  const need=fresh||!prev||ctx.time-prev.t>1.5||mv>1.6
  cs.seen=true;if(!wasSeen)cs.sightT=ctx.time
  cs.lastSeen=ctx.time
  if(need){
   cs.lastKnown={x:px,z:pz,t:ctx.time}
   const rspd=r.drive?Math.min(40,Math.abs(+r.drive.s||0)):0
   cs.flight={x:dir?dir.x:0,z:dir?dir.z:-1,t:ctx.time,vehicle:!!r.drive,source:'remote',speed:rspd}
   ctx.probReset(px,pz,dir,!!r.drive,{seen:true,newEpoch:fresh,speed:rspd},cs)
   cs.planDirty=true
  }
   }else if(!rMissing){
  cs.seen=false
  if(!had||!cs.lastKnown||wl>prevW){
   cs.lastKnown={x:px,z:pz,t:ctx.time}
   cs.flight={x:0,z:-1,t:ctx.time,vehicle:false,source:'remote',speed:0}
   ctx.probReset(px,pz,null,false,{seen:false,newEpoch:true,speed:0},cs)
   cs.planDirty=true
  }
 }
}
function mpApplyRemote(id,d){
 if(!id||id===ctx.mpId)return
 let r=ctx.mpRemotes.get(id)
 if(!r){r=mpCreateRemote({id,name:d.name||ctx.mpPeerName||'Spieler',me:d.me||{}});ctx.mpRemotes.set(id,r)}
 const me=d.me||{}
 const nx=+me.x||0,ny=+me.y||0,nz=+me.z||0
 if(r.tx!==undefined)r.moving=Math.hypot(nx-r.tx,nz-r.tz)>.3
 r.tx=nx;r.ty=ny;r.tz=nz;r.tyaw=+me.a||0
 r.drive=me.v&&typeof me.v==='object'?me.v:null
 r.name=d.name||r.name
 r.wanted=Math.max(0,Math.min(5,+((me.w||{}).wanted)||0))
 const rl=me.l||{}
 r.buckets=Math.max(0,+rl.bu||0);r.drift=!!+rl.dr
 r.carNet=me.v&&+me.v.id||0;r.carDmg=Math.max(0,+rl.cd||0);r.carDis=!!+rl.cdis
 if(me.l)mpApplyRemoteLook(r,me.l)
 if(r.drive&&r.drive.t&&r.carKey!==r.drive.t+'|'+r.drive.c+'|'+(ctx.realistic?1:0))mpRemoteCar(r)
 mpPoliceCaseSync(r,me)
 for(const ev of d.ev||[])mpEvent(ev)
}

function mpTag(name){
 const c=document.createElement('canvas');c.width=256;c.height=64;const k=c.getContext('2d')
 k.font='700 32px "Segoe UI",Arial,sans-serif';k.textAlign='center';k.textBaseline='middle'
 const w=Math.min(250,k.measureText(name).width+32)
 k.fillStyle='#0d1016d9';k.beginPath();k.roundRect(128-w/2,10,w,44,10);k.fill()
 k.lineWidth=2;k.strokeStyle='#ffcb3299';k.stroke()
 k.fillStyle='#fff';k.fillText(name,128,33)
 const tex=new T.CanvasTexture(c);tex.colorSpace=T.SRGBColorSpace
 const s=new T.Sprite(new T.SpriteMaterial({map:tex,transparent:true,depthWrite:false,depthTest:false}))
 s.scale.set(1.6,.4,1);s.renderOrder=8
 return s
}
function mpCreateRemote(pl){
 const av=ctx.person();scene.add(av.body)
 const tag=mpTag(pl.name||'Spieler');scene.add(tag)
 const me=pl.me||{},x=+me.x||0,y=+me.y||0,z=+me.z||0
 av.body.position.set(x,y,z);av.body.rotation.y=+me.a||0
 const r={id:pl.id,name:pl.name||'Spieler',avatar:av,tag,x,y,z,tx:x,ty:y,tz:z,yaw:+me.a||0,tyaw:+me.a||0,drive:null,carObj:null,carKey:'',moving:false,look:null,hairEx:ctx.makeHairExtras(av.head),items:ctx.makeAvatarHandItems(av),ap:{o:-1,h:-1},hold:-1,block:false,punch:false}
 if(me.l)mpApplyRemoteLook(r,me.l)
 return r
}
function mpApplyRemoteLook(r,l){
 if(!r||!l)return
 const o=+l.o|0
 if(r.ap.o!==o){ctx.applyOutfitTo(r.avatar,o);r.ap.o=o}
 const h=+l.h|0
 if(r.ap.h!==h){ctx.applyHairTo(r.avatar,r.hairEx,h);r.ap.h=h}
 r.hold=+l.fi?-1:((+l.it>=0&&+l.it<=3)?+l.it:-1)
 r.block=!!+l.bk;r.punch=!!+l.pu
}
function mpRemoteCar(r){
 if(r.carObj){scene.remove(r.carObj);r.carObj=null}
 const raw=r.drive.t||'sedan',type=ctx.styleType(raw),paint=typeof r.drive.c==='number'?r.drive.c:0xb53439
 const body=group(scene,0,0,0)
 const model=group(body)
 const vis=ctx.makeCarVisual(model,type,paint),ext=vis.ext||{width:2,length:4}
 mesh(body,ctx.plane,ctx.carShadow,0,.034,0,ext.width*.92,ext.length*1.036,1).rotation.x=-PI/2
 r.carObj=body;r.carKey=raw+'|'+paint+'|'+(ctx.realistic?1:0)
 r.visualWheels=vis.visualWheels||[]
 r.driver=vis.seat?ctx.makeDriver(body,vis.seat,ext):null
}
function mpRemoveRemote(r){
 scene.remove(r.avatar.body);scene.remove(r.tag)
 if(r.carObj)scene.remove(r.carObj)
 if(r&&r.id){for(let i=ctx.policeExtraCases.length-1;i>=0;i--){const c=ctx.policeExtraCases[i];if(c.remote&&c.remoteId===r.id)ctx.policeDropCase(c)}}
}

function mpEvent(ev){
 if(ev.type==='shot'){
  ctx.bulletTrace(V(ev.fx||0,ev.fy||0,ev.fz||0),V(ev.tx||0,ev.ty||0,ev.tz||0),.16)
  if(ctx.sound&&ctx.audio)ctx.bang()
 }else if(ev.type==='hit'){
  if(ev.target===ctx.mpId){
   if(ctx.policeMode)ctx.damagePlayer(9);else ctx.hurt=Math.max(ctx.hurt,.7)
   ctx.shake=Math.max(ctx.shake,.16)
   ctx.bloodSpray(V(ctx.p.x,1.25,ctx.p.z),V(0,0,-1),.7)
  }else{
   const pt=V(ev.px||0,ev.py||1.1,ev.pz||0)
   ctx.bloodSpray(pt,V(0,0,-1),1);ctx.addBlood(pt.x,pt.z,.4);ctx.hit=ctx.time
  }
 }else if(ev.type==='ping'){
  ctx.addPing(+ev.px||0,+ev.pz||0,ev.color||0x67e8ff,ev.name||'Spieler',ev.from)
  ctx.msg((ev.name||'Spieler')+' hat einen Ping gesetzt')
 }
}
function poseRemoteArms(r){
 const av=r.avatar,step=Math.sin(av.phase)
 let left=V(-.42,-.10+.145*Math.abs(step),-.16+.24*step),right=V(.47,.19,-.20),tilt=0
 if(r.block){left=V(-.28,.58,-.46);right=V(.28,.60,-.46)}
 else if(r.punch){right=V(.40,.62,-.84);left=V(-.40,.44,-.30)}
 else if(r.hold===0){right=V(.46,.50,-.60)}
 else if(r.hold===1){right=V(.47,.24,-.24)}
 else if(r.hold===2){right=V(.47,.22,-.22)}
 else if(r.hold===3){right=V(.46,.18,-.22)}
 ctx.bend(av.arms[0],left)
 ctx.bend(av.arms[1],right,tilt)
}
function mpTick(dt){
 if(!ctx.mpMode)return
 mpSyncSend(false)
 if(ctx.mpRole==='host')mpWorldSend(false)
 else mpGhostTick(dt)
 const k=1-Math.exp(-dt*12)
 for(const r of ctx.mpRemotes.values()){
  const v=r.drive
  const tx=v&&typeof v.x==='number'?v.x:r.tx,tz=v&&typeof v.z==='number'?v.z:r.tz,tyaw=v&&typeof v.a==='number'?v.a:r.tyaw
  r.x+=(tx-r.x)*k;r.z+=(tz-r.z)*k
  let dy=tyaw-r.yaw;dy=Math.atan2(Math.sin(dy),Math.cos(dy));r.yaw+=dy*k
  r.y=(r.y||0)+(ctx.ground(r.x,r.z)-(r.y||0))*k
  if(v&&r.carObj){
   r.avatar.body.visible=false
   r.carObj.visible=true;r.carObj.position.set(r.x,r.y-.013,r.z);r.carObj.rotation.y=r.yaw
   if(r.visualWheels&&r.visualWheels.length)ctx.animateDetailedWheels({visualWheels:r.visualWheels,speed:+v.s||0,steer:+v.st||0},dt)
   ctx.animDriver(r.driver,dt,dy*4,Math.hypot(r.tx-r.x,r.tz-r.z))
  }else{
   if(r.carObj)r.carObj.visible=false
   r.avatar.body.visible=true
   r.avatar.body.position.set(r.x,r.y,r.z);r.avatar.body.rotation.y=r.yaw
   const mv=Math.hypot(tx-r.x,tz-r.z)>.06
   ctx.stride(r.avatar,mv?3.9:0,dt)
   poseRemoteArms(r)
  }
  if(r.items)ctx.setAvatarItems(r.items,v?-1:r.hold)
  r.tag.position.set(r.x,r.y+(v?2.15:2.08),r.z)
  r.tag.visible=true
 }
}
// --- Gemeinsame Welt: Gastgeber rechnet NPCs, Tueren und Zustaende fuer alle ---
let mpWorldOn=false,mpWorldT=0,mpInfoT=0,mpInfoCount=-1,mpWorldRx=0,mpWorldDirty=false
const mpDolls=new Map(),mpPedInfo=new Map(),mpPruned=[]
let mpAct=null
function mpSendAct(d){
 if(!ctx.mpMode||ctx.mpRole!=='guest'||!ctx.mpConnected||!ctx.mpHostConn||!ctx.mpHostConn.open)return
 d.t='act';try{ctx.mpHostConn.send(d)}catch{}
}
function mpFoeSend(foe,d){try{if(foe&&foe.conn&&foe.conn.open)foe.conn.send(d)}catch{}}
function mpFoeHurt(foe,dmg){mpFoeSend(foe,{t:MSG.ACTBACK,a:'hurt',dmg:Math.max(1,Math.round(dmg))})}
// Straftat eines Gastes: Zeugen sind die Host-Passeranten; die Fahndung laeuft beim Gast.
function mpGuestCrime(points,reason,x,z){
 const g=mpAct&&mpAct.g,r=mpAct&&mpAct.r
 if(!g||!g.conn||!g.conn.open)return
 if(!isFinite(x))x=r?r.x:ctx.p.x
 if(!isFinite(z))z=r?r.z:ctx.p.z
 let best=null,bd=29
 for(const o of ctx.people){
  if(o.isCop||o.netDoll||o.down||o.crash||o.burning||o.calling||o.crawl)continue
  const q=o.body.position,d=Math.hypot(q.x-x,q.z-z)
  if(d>28||d>=bd)continue
  if(!ctx.npcSees(o,x,z))continue
  bd=d;best=o
 }
 if(!best)return
 best.panic=Math.max(best.panic||0,5)
 try{g.conn.send({t:MSG.ACTBACK,a:'crime',points:Math.max(0,Math.min(5,points|0)),reason:String(reason||'Straftat'),x:+x.toFixed(1),z:+z.toFixed(1)})}catch{}
}
function mpGuestActBack(d){
 if(!ctx.mpMode||ctx.mpRole!=='guest'||!d)return
 if(d.a==='crime'){
  if(ctx.bustedState||!ctx.policeMode)return
  ctx.alertPolice(Math.max(0,Math.min(5,+d.points||0)),d.reason||'Straftat',isFinite(+d.x)?+d.x:ctx.p.x,isFinite(+d.z)?+d.z:ctx.p.z,false,null)
 }else if(d.a==='hurt'){
  if(ctx.bustedState)return
  if(ctx.policeMode)ctx.damagePlayer(Math.max(1,+d.dmg||5),'generic');else ctx.hurt=Math.max(ctx.hurt,.7)
  ctx.shake=Math.max(ctx.shake,.3);ctx.beep(112,.08);ctx.breath(.01,.09,true)
  ctx.burst(V(ctx.p.x,1.2,ctx.p.z),V((rnd()-.5)*1.4,.5,(rnd()-.5)*1.4),.25,.04,0xa30a12,'blood')
 }else if(d.a==='cash'){
  const n=Math.max(0,Math.min(999,Math.round(+d.n||0)));if(!n)return
  ctx.cash+=n;ctx.updateInventory();ctx.beep(988,.092);ctx.beep(1318,.14,.078);ctx.msg('+'+n+' $ eingesammelt')
 }else if(d.a==='msReward'){
  const n=Math.max(0,Math.round(+d.n||0));if(!n)return
  ctx.cash+=n;ctx.updateInventory();ctx.msg('Mission erfüllt: '+String(d.title||'Auftrag')+' · +'+n+' $');ctx.beep(660,.08);ctx.beep(880,.1,.08);ctx.beep(1180,.16,.17)
 }else if(d.a==='useBucket'){
  if(ctx.buckets>0){ctx.buckets--;ctx.updateInventory();if(!ctx.buckets&&ctx.active===3&&!ctx.fistsMode)ctx.equip(0)}
 }else if(d.a==='carTake'){mpGuestCarTake(d)}
}
function mpFindPedByNet(id){
 for(const o of ctx.people)if(o.netId===id&&!o.netDoll&&!o.isCop)return o
 return null
}
function mpHostCarHit(o,d){
 const q=o.body.position,vx=+d.vx||0,vz=+d.vz||0,strength=clamp(+d.st||.4,.14,1)
 if(o.crawl)o.crawl=null
 if(o.burning)ctx.stopBurn(o)
 o.down=.001
 const angle=o.body.rotation.y,yawDelta=Math.atan2(vx,vz)-angle
 o.crash={car:{bounds:{}},vx,vz,side:Math.sign(vx)||1,strength,vy:1.12+2.23*strength,y:.9+o.rig.position.y,angle,turn:Math.atan2(Math.sin(yawDelta),Math.cos(yawDelta)),landed:0,shadow:o.shadow.scale.clone()}
 ctx.runOverBlood(o,vx,vz,strength)
 ctx.reportCrime(2,'Person überfahren',q.x,q.z)
}
function mpHostApplyAct(g,d){
 if(!d||typeof d!=='object'||!ctx.mpMode)return
 const nm=(g&&g.name)||'Mitspieler'
 const prevAct=mpAct
 mpAct={g,r:g&&g.conn?ctx.mpRemotes.get(g.conn.peer):null}
 try{
 if(d.a==='crime'){mpGuestCrime(Math.max(0,Math.min(5,+d.points|0)),String(d.reason||'Straftat'),+d.x,+d.z);return}
 if(d.a==='msAccept'){const of=ctx.MISSIONS.offers.find(o=>o._oid===+d.id);if(of)ctx.msAccept(of);mpWorldDirty=true;return}
 if(d.a==='msAbandon'){const m=ctx.MISSIONS.active.find(x=>x.id===+d.id);if(m)ctx.msAbandon(m);mpWorldDirty=true;return}
 if(d.a==='msInteract'){mpMsInteractFor(mpAct.r);return}
 if(d.a==='loot'){mpHostLoot(g,+d.id);return}
 if(d.a==='enterCar'){mpHostCarEnter(g,+d.id);return}
 if(d.a==='unlockCar'){mpHostCarUnlock(g,+d.id);return}
 if(d.a==='registerCar'){mpHostRegisterCar(g,+d.id);return}
 if(d.a==='exitCar'){mpHostCarExit(d);return}
 if(d.a==='garage'){
  if(d.v){
   if(ctx.GARAGE.target!==1){ctx.GARAGE.target=1;ctx.msg(nm+' öffnet das Garagentor');ctx.beep(340,.2)}
  }else{
   const blockedDoor=ctx.cars.some(c=>Math.abs(c.x+7.1)<2.5&&Math.abs(c.z-13)<2.9)
   if(blockedDoor)return
   if(ctx.GARAGE.target!==0){ctx.GARAGE.target=0;ctx.msg(nm+' schließt das Garagentor');ctx.beep(260,.2)}
  }
  mpWorldDirty=true;return
 }
 const o=mpFindPedByNet(+d.id)
 if(!o||o.isCop)return
 if(d.a==='hit')ctx.hitPersonLimb(o,String(d.limb||'torso'),V(+d.px||0,+d.py||1.2,+d.pz||0),V(+d.fx||0,0,+d.fz||-1))
 else if(d.a==='punch')ctx.npcTakePunch(o,+d.dmg||15,d.arm?1:0,+d.fx||0,+d.fz||-1)
 else if(d.a==='ko')ctx.knockOutPerson(o)
 else if(d.a==='burn')ctx.igniteNpc(o)
 else if(d.a==='fight')ctx.startNpcFight(o)
 else if(d.a==='carhit'){if(!o.down&&!o.crash)mpHostCarHit(o,d)}
 mpWorldDirty=true
 }finally{mpAct=prevAct}
}
function mpBuildWorld(now){
 const peds=[]
 for(const o of ctx.people){
  if(o.netDoll)continue
  const q=o.body.position
  let bits=0
  if(o.down)bits|=1
  if(o.dead)bits|=2
  if(o.dead==='head')bits|=512
  if(o.crash)bits|=4
  if(o.burning)bits|=8
  if(o.calling)bits|=16
  if(o.fight)bits|=32
  if(o.crawl)bits|=64
  if(o.inVehicle||(o.isCop&&o.copState==='car'))bits|=128
  if(o.weaponGroup&&o.weaponGroup.visible)bits|=256
  peds.push([o.netId,Math.round(q.x*50),Math.round(q.z*50),Math.round(o.body.rotation.y*50),bits])
 }
 const w={t:MSG.WORLD,gd:ctx.GARAGE.target,peds}
 if(mpInfoT<=0||now>=mpInfoT||peds.length!==mpInfoCount){
  mpInfoT=now+1200;mpInfoCount=peds.length
  const info=[]
  for(const o of ctx.people)if(!o.netDoll)info.push([o.netId,o.name||'',o.netSeed||0,Math.round(o.body.scale.x*1000),o.weapon||'',o.isCop?1:0])
  w.info=info
 }
 // Autos, Polizeiautos, Geldbeutel und Missionen gehoeren dem Gastgeber.
 const co=[]
 for(const c of ctx.cars){if(c===ctx.driving||c.mpTaken)continue;co.push([c.netId,Math.round(c.x*100),Math.round(c.z*100),Math.round(c.angle*100),(c.parked?1:0)|(c.aiTraffic?2:0)|(c.police?4:0)|(c.disabled?8:0)|(c.wreck?16:0)|(c.tow?32:0)|(c.settled?64:0)|(c.locked?128:0)|(c.missing?256:0),(c.carPaint||0)&0xffffff,Math.min(3,Math.round(c.damage||0)),c.type,c.ownerName||''])}
 w.cars=co
 w.loot=ctx.loot.map(l=>[l.netId,Math.round(l.money.position.x*100),Math.round(l.money.position.z*100),l.amount])
 if(now>=mpMsT){mpMsT=now+400;const snap=mpMsSnapshot();const s=JSON.stringify(snap);if(s!==mpMsSig){mpMsSig=s;w.ms=snap}}
 return w
}
function mpWorldSend(force){
 if(!ctx.mpMode||ctx.mpRole!=='host'||!ctx.mpConnected)return
 const now=performance.now()
 if(!force&&!mpWorldDirty&&now-mpWorldT<130)return
 mpWorldT=now;mpWorldDirty=false
 const guests=ctx.mpHostGuests();if(!guests.length)return
 const w=mpBuildWorld(now)
 for(const g of guests){try{g.conn.send(w)}catch{}}
}
function mpDollWeapon(o,type){
 if(o.weaponGroup)return
 const g=group(o.forearms[1],0,-.35,-.055)
 if(type==='knife'){
  box(g,0x2a211d,0,-.01,0,.035,.11,.035)
  box(g,new T.MeshPhongMaterial({color:0xc7ced6,specular:0xffffff,shininess:70}),0,-.06,-.13,.034,.022,.23)
  g.rotation.x=.25
 }else{
  box(g,0x24262d,0,0,0,.05,.10,.045)
  box(g,0x1a1c22,0,.012,-.11,.035,.04,.20)
  box(g,0x343842,0,.06,.02,.012,.03,.05)
 }
 g.visible=false;o.weaponGroup=g;o.weapon=type
}
function mpCreateDoll(id,info){
 const o=ctx.pedestrian(info.seed)
 o.netDoll=true;o.netId=id;o.name=info.name||''
 o.body.scale.setScalar((info.sc||1000)/1000)
 if(info.cop){ctx.dressOfficer(o);o.netCop=true;o.isCop=true}
 if(info.weapon&&!o.weaponGroup)mpDollWeapon(o,info.weapon)
 o.netX=0;o.netZ=0;o.netYaw=0;o.netBits=0;o.netInit=false;o.tx=0;o.tz=0;o.tyaw=0
 scene.add(o.body)
 ctx.people.push(o)
 mpDolls.set(id,o)
 return o
}
function mpRemoveDoll(id,o){
 scene.remove(o.body)
 const i=ctx.people.indexOf(o);if(i>=0)ctx.people.splice(i,1)
 mpDolls.delete(id)
}
let mpPrunedCars=[],mpPrunedNpcCars=[],mpPrunedParked=[],mpWasGuest=false
function mpGuestPruneLocalPeds(){
 if(mpWorldOn)return
 mpWorldOn=true;mpWasGuest=true
 for(let i=ctx.people.length-1;i>=0;i--){
  const o=ctx.people[i]
  if(o.netDoll)continue
  scene.remove(o.body)
  ctx.people.splice(i,1);mpPruned.push(o)
 }
 // Verkehr, parkende Autos, Polizei und Geldbeutel kommen ab jetzt vom Gastgeber.
 mpPrunedCars=[...ctx.cars];mpPrunedNpcCars=[...ctx.npcCars];mpPrunedParked=[...ctx.PARKED_CARS]
 for(const c of [...ctx.cars]){
  const bi=ctx.obstacles.indexOf(c.bounds);if(bi>=0)ctx.obstacles.splice(bi,1)
  scene.remove(c.body)
 }
 ctx.cars.length=0;ctx.npcCars.length=0;ctx.PARKED_CARS.length=0
 ctx.obsDirty=true
 for(const u of [...ctx.policeUnits])ctx.removePolice(u)
 for(const o of [...ctx.cops])ctx.removeOfficer(o)
 for(const c of [...ctx.corpses])ctx.removeOfficer(c.o)
 ctx.corpses.length=0
 for(const l of ctx.loot)scene.remove(l.money)
 ctx.loot.length=0;ctx.policeExtraCases.length=0
}
function mpResetWorldSync(){
 for(const [id,o] of [...mpDolls])mpRemoveDoll(id,o)
 mpDolls.clear();mpPedInfo.clear()
 if(mpPruned.length){
  for(const o of mpPruned){ctx.people.push(o);scene.add(o.body)}
  mpPruned.length=0
 }
 if(mpPrunedCars.length){
  for(const c of mpPrunedCars){if(!ctx.cars.includes(c)){ctx.cars.push(c);scene.add(c.body);ctx.obstacles.push(c.bounds)}}
  ctx.obsDirty=true
  for(const u of mpPrunedNpcCars)if(!ctx.npcCars.includes(u))ctx.npcCars.push(u)
  for(const c of mpPrunedParked)if(!ctx.PARKED_CARS.includes(c))ctx.PARKED_CARS.push(c)
  mpPrunedCars=[];mpPrunedNpcCars=[];mpPrunedParked=[]
 }
 for(const [id,g] of [...mpGhostCars])scene.remove(g.body)
 mpGhostCars.clear()
 for(const [id,l] of [...mpGhostLoot])scene.remove(l.money)
 mpGhostLoot.clear()
 mpOwnCar=null
 for(const [id,c] of [...mpTakenCars]){
  c.mpTaken=false
  if(!ctx.cars.includes(c)){c.parked=false;scene.add(c.body);ctx.obstacles.push(c.bounds);ctx.cars.push(c)}
 }
 mpTakenCars.clear()
 if(mpWasGuest){mpMsReset();mpWasGuest=false}
 mpWorldOn=false;mpWorldRx=0;mpWorldT=0;mpInfoT=0;mpInfoCount=-1;mpWorldDirty=false;mpAct=null;mpMsT=0;mpMsSig=''
}
function mpApplyWorld(d){
 if(ctx.mpRole!=='guest'||!ctx.mpMode)return
 mpWorldRx++
 mpGuestPruneLocalPeds()
 if(d.info)for(const e of d.info)mpPedInfo.set(e[0],{name:e[1],seed:e[2],sc:e[3],weapon:e[4],cop:!!e[5]})
 if(d.cars){
  const seen=new Set()
  for(const e of d.cars){
   const id=e[0];seen.add(id)
   if(mpOwnCar&&mpOwnCar.netId===id)continue
   let gh=mpGhostCars.get(id)
   if(!gh){
    gh=mpMakeCarGhost(e[7]||'sedan',typeof e[5]==='number'?e[5]:undefined);gh.netId=id
    gh.x=e[1]/100;gh.z=e[2]/100;gh.yaw=e[3]/100;gh.tx=gh.x;gh.tz=gh.z;gh.tyaw=gh.yaw
    mpGhostCars.set(id,gh);scene.add(gh.body)
   }
   gh.tx=e[1]/100;gh.tz=e[2]/100;gh.tyaw=e[3]/100;gh.bits=e[4]|0;gh.owner=e[8]||'';gh.missing=!!((e[4]|0)&256)
  }
  for(const [id,gh] of [...mpGhostCars])if(!seen.has(id)){scene.remove(gh.body);mpGhostCars.delete(id)}
 }
 if(d.loot)mpApplyLoot(d.loot)
 if(d.ms)mpMsMirror(d.ms)
 if(d.gd!==undefined){
  const gd=d.gd?1:0
  if(ctx.GARAGE.target!==gd){ctx.GARAGE.target=gd;if(gd){ctx.msg('Garagentor öffnet …');ctx.beep(340,.2)}else{ctx.msg('Garagentor schließt …');ctx.beep(260,.2)}}
 }
 if(d.peds){
  const seen=new Set()
  for(const e of d.peds){
   const id=e[0];let o=mpDolls.get(id)
   const info=mpPedInfo.get(id)
   if(!o){if(!info)continue;o=mpCreateDoll(id,info)}
   seen.add(id)
   const tx=e[1]/50,tz=e[2]/50,ty=e[3]/50
   o.netBits=e[4]|0
   if(!o.netInit||Math.hypot(tx-o.netX,tz-o.netZ)>12){o.netX=tx;o.netZ=tz;o.netYaw=ty;o.netInit=true}
   o.tx=tx;o.tz=tz;o.tyaw=ty
   if(info){const sc=(info.sc||1000)/1000;if(Math.abs(o.body.scale.x-sc)>.002)o.body.scale.setScalar(sc)}
  }
  for(const [id,o] of [...mpDolls])if(!seen.has(id)){mpRemoveDoll(id,o);mpPedInfo.delete(id)}
 }
}
function mpDollTick(o,dt){
 const bits=o.netBits||0
 const k=1-Math.exp(-dt*14)
 const ox=o.netX,oz=o.netZ
 o.netX+=(o.tx-o.netX)*k;o.netZ+=(o.tz-o.netZ)*k
 let dy=o.tyaw-o.netYaw;dy=Math.atan2(Math.sin(dy),Math.cos(dy));o.netYaw+=dy*k
 const sp=Math.hypot(o.netX-ox,o.netZ-oz)/Math.max(dt,.001)
 const y=ctx.ground(o.netX,o.netZ)
 o.body.position.set(o.netX,y,o.netZ)
 o.body.rotation.y=o.netYaw
 o.inVehicle=!!(bits&128)
 o.down=(bits&1)?Math.max(o.down||0,.5)+dt:0
 o.dead=(bits&2)?((bits&512)?'head':'torso'):null
 o.crash=(bits&4)?(o.crash||{net:true}):null
 o.burning=!!(bits&8)
 o.calling=(bits&16)?(o.calling||{net:true}):null
 o.fight=(bits&32)?(o.fight||{net:true}):null
 o.crawl=(bits&64)?(o.crawl||{net:true}):null
 const pose=(bits&8)?'burn':(bits&4)?'crash':(bits&1)?'down':(bits&64)?'crawl':(bits&32)?'fight':(bits&16)?'call':'walk'
 const d2=ctx.p.distanceToSquared(o.body.position)
 const vis=!(bits&128)&&(o.isCop||o.netCop||d2<32*32)
 o.body.visible=vis
 if(o.weaponGroup)o.weaponGroup.visible=vis&&(o.netCop||!!(bits&256))&&(pose==='walk'||pose==='fight')
 if(!vis)return
 o.rig.rotation.z=0;o.rig.position.x=0;o.rig.position.y=0;o.rig.position.z=0
 if(pose==='walk'){
  o.rig.rotation.x=0;o.torso.rotation.set(0,0,0);o.head.rotation.set(0,0,0)
  ctx.pedestrianStride(o,sp>.35?Math.min(5.4,sp):0,dt)
 }else if(pose==='down'||pose==='crash'||pose==='crawl'){
  o.rig.rotation.x=-PI*.5;o.rig.position.y=.21
  for(const L of o.legs){L.leg.rotation.set(0,0,0);L.shin.rotation.set(0,0,0);L.foot.rotation.set(0,0,0)}
  for(let i=0;i<2;i++){o.arms[i].rotation.set(0,0,0);o.forearms[i].rotation.set(0,0,0)}
  o.torso.rotation.set(0,0,0);o.head.rotation.set(0,0,0)
 }else if(pose==='call'){
  o.rig.rotation.x=0
  for(const L of o.legs){L.leg.rotation.set(0,0,0);L.shin.rotation.set(0,0,0);L.foot.rotation.set(0,0,0)}
  o.torso.rotation.set(0,0,0);o.head.rotation.set(0,0,0)
  o.arms[1].rotation.set(1.15,0,-.85);o.forearms[1].rotation.set(2.15,0,0)
  o.arms[0].rotation.set(0,0,0);o.forearms[0].rotation.set(0,0,0)
 }else if(pose==='fight'){
  o.rig.rotation.x=0
  for(const L of o.legs){L.leg.rotation.set(0,0,0);L.shin.rotation.set(0,0,0);L.foot.rotation.set(0,0,0)}
  o.torso.rotation.set(-.08,0,0);o.head.rotation.set(.05,0,0)
  o.arms[0].rotation.set(1.2,0,-.28);o.forearms[0].rotation.set(1.5,0,0)
  o.arms[1].rotation.set(1.2,0,.28);o.forearms[1].rotation.set(1.5,0,0)
 }else if(pose==='burn'){
  o.rig.rotation.x=0
  ctx.pedestrianStride(o,5.5,dt)
  o.torso.rotation.x=-.3;o.torso.rotation.z=Math.sin(ctx.time*29)*.12
  o.head.rotation.x=-.4;o.head.rotation.z=Math.sin(ctx.time*26)*.16
  for(let i=0;i<2;i++){const sg=i?1:-1;o.arms[i].rotation.x=-2.35+Math.sin(ctx.time*17+i*2.1)*.5;o.arms[i].rotation.z=sg*.5+Math.sin(ctx.time*13+i)*.3;o.forearms[i].rotation.x=.5+Math.sin(ctx.time*15+i*1.7)*.4}
  const fx=ctx.makeFireFx(o);fx.visible=true
  fx.children.forEach((m,i)=>{m.scale.setScalar(m.userData.base*(1+.2*Math.sin(ctx.time*23+i*2.3)));m.material.rotation=ctx.time*1.5+i})
  if(d2<45*45&&rnd()<dt*14){const bx=o.netX,by=y+.55*o.body.scale.y,bz=o.netZ;ctx.burst(V(bx+(rnd()-.5)*.4,by+rnd()*.75,bz+(rnd()-.5)*.4),V((rnd()-.5)*.7,1.2+rnd()*.9,(rnd()-.5)*.7),.32+rnd()*.26,.6+rnd()*.4,rnd()<.35?0xffe69a:0xff5a08,'fire')}
 }
 if(pose!=='burn'&&o.fireFx)o.fireFx.visible=false
}
// --- Autos, Geldbeutel, Polizei und Missionen fuer alle ---
const mpGhostCars=new Map(),mpGhostLoot=new Map(),mpTakenCars=new Map()
let mpOwnCar=null,mpMsT=0,mpMsSig=''
function mpMakeCarGhost(rawType,paint){
 const type=ctx.styleType(rawType||'sedan'),pt=typeof paint==='number'?paint:0xb53439
 const body=group(scene,0,-100,0)
 const model=group(body)
 const vis=ctx.makeCarVisual(model,type,pt),ext=vis.ext||{width:2,length:4}
 mesh(body,ctx.plane,ctx.carShadow,0,.034,0,ext.width*.92,ext.length*1.036,1).rotation.x=-PI/2
 return {body,type,paint:pt,bw:ext.width/2,bl:ext.length/2,visualWheels:vis.visualWheels||[],speed:0,steer:0,owner:'',missing:false}
}
function mpGhostCarAimed(){
 let best=null,bd=1e9
 for(const c of mpGhostCars.values()){
  if((c.bits||0)&(4|8|16|32))continue
  const d=ctx.aimCarCheck(c,ctx.p.x,ctx.p.z,c.yaw)
  if(d>2.05)continue
  if(!ctx.lookingAt(c.x,c.z,4.8,.45))continue
  const q=Math.hypot(c.x-ctx.p.x,c.z-ctx.p.z)
  if(q<bd){bd=q;best=c}
 }
 return best
}
function mpGhostCarsTick(dt){
 if(!mpGhostCars.size)return
 const k=1-Math.exp(-dt*14)
 for(const gh of mpGhostCars.values()){
  const ox=gh.x,oz=gh.z
  gh.x+=(gh.tx-gh.x)*k;gh.z+=(gh.tz-gh.z)*k
  let dy=gh.tyaw-gh.yaw;dy=Math.atan2(Math.sin(dy),Math.cos(dy));gh.yaw+=dy*k
  const y=ctx.ground(gh.x,gh.z)-.013
  gh.body.position.set(gh.x,y,gh.z);gh.body.rotation.y=gh.yaw
  gh.body.visible=Math.hypot(gh.x-ctx.p.x,gh.z-ctx.p.z)<120
  gh.speed=Math.hypot(gh.x-ox,gh.z-oz)/Math.max(dt,.001)
  if(gh.visualWheels&&gh.visualWheels.length)ctx.animateDetailedWheels({visualWheels:gh.visualWheels,speed:gh.speed*8,steer:0},dt)
 }
}
function mpMakeLootGhost(){
 const money=group(scene,0,0,0)
 for(let j=-1;j<=1;j++){const bill=mesh(money,ctx.plane,ctx.billMat,j*.026,.018*Math.abs(j),j*.029,.46,.229,1);bill.rotation.z=j*.19}
 const halo=new T.Sprite(ctx.greenGlow);halo.scale.set(1.02,.86,1);money.add(halo)
 return money
}
function mpApplyLoot(list){
 const seen=new Set()
 for(const e of list){
  const id=e[0],x=e[1]/100,z=e[2]/100,amount=e[3]|0
  seen.add(id)
  let gh=mpGhostLoot.get(id)
  if(!gh){gh={money:mpMakeLootGhost(),x,z,amount,born:ctx.time,tried:-99};scene.add(gh.money);mpGhostLoot.set(id,gh)}
  gh.x=x;gh.z=z;gh.amount=amount
 }
 for(const [id,gh] of [...mpGhostLoot])if(!seen.has(id)){scene.remove(gh.money);mpGhostLoot.delete(id)}
}
function mpGhostLootTick(){
 for(const [id,gh] of mpGhostLoot){
  const pos=gh.money.position,age=ctx.time-gh.born
  pos.x=gh.x;pos.z=gh.z;pos.y=ctx.ground(gh.x,gh.z)+.49+.082*Math.sin(ctx.time*3.35)+Math.max(0,1.1-age*1.62)
  gh.money.rotation.y=ctx.yaw+Math.sin(ctx.time*2.32+id)*.48
  if(age>.34&&Math.hypot(ctx.p.x-gh.x,ctx.p.z-gh.z)<(ctx.driving?2.2:1.75)&&ctx.time-gh.tried>1.1){gh.tried=ctx.time;mpSendAct({a:'loot',id})}
 }
}
function mpGhostTick(dt){mpGhostCarsTick(dt);mpGhostLootTick()}
function mpSendRemote(r,d){if(!r)return;for(const g of ctx.mpHostGuests())if(g.conn.peer===r.id){try{g.conn.send(d)}catch{};return}}
function mpHostLoot(g,id){
 const r=g&&g.conn?ctx.mpRemotes.get(g.conn.peer):null;if(!r)return
 const i=ctx.loot.findIndex(l=>l.netId===id);if(i<0)return
 const l=ctx.loot[i],pos=l.money.position
 if(Math.hypot(r.x-pos.x,r.z-pos.z)>3.6)return
 ctx.loot.splice(i,1);scene.remove(l.money)
 try{g.conn.send({t:MSG.ACTBACK,a:'cash',n:l.amount})}catch{}
 mpWorldDirty=true
}
function mpMsInteractFor(r){
 if(!r)return
 for(const m of ctx.MISSIONS.active){
  if(m.type==='extort'&&m.mx!=null&&Math.hypot(r.x-m.mx,r.z-m.mz)<3.6){ctx.msComplete(m,'Schutzgeld kassiert');return}
  if(m.type==='findnpc'&&m.target&&Math.hypot(r.x-m.target.body.position.x,r.z-m.target.body.position.z)<3.6){ctx.msComplete(m,'Person gefunden');return}
 }
}
function mpHostRegisterCar(g,id){
 const r=g&&g.conn?ctx.mpRemotes.get(g.conn.peer):null;if(!r)return
 const c=ctx.cars.find(x=>x.netId===id&&!x.mpTaken);if(!c)return
 if(!ctx.inGarageInterior(r.x,r.z)||!ctx.inGarageInterior(c.x,c.z))return
 if(Math.hypot(r.x-c.x,r.z-c.z)>7)return
 c.ownerName=r.name||'Spieler';c.missing=false;c.locked=false;mpWorldDirty=true
}
function mpHostCarUnlock(g,id){
 const r=g&&g.conn?ctx.mpRemotes.get(g.conn.peer):null;if(!r)return
 const c=ctx.cars.find(x=>x.netId===id&&!x.mpTaken);if(!c||!c.locked)return
 const px=r.drive&&typeof r.drive.x==='number'?r.drive.x:r.x,pz=r.drive&&typeof r.drive.z==='number'?r.drive.z:r.z
 if(Math.hypot(px-c.x,pz-c.z)>5)return
 if(c.ownerName&&c.ownerName!==(r.name||'Mitspieler'))c.missing=true
 c.locked=false;mpWorldDirty=true
}
function mpHostCarEnter(g,id){
 const r=g&&g.conn?ctx.mpRemotes.get(g.conn.peer):null;if(!r)return
 const c=ctx.cars.find(x=>x.netId===id&&!x.mpTaken);if(!c)return
 if(c.wreck||c.disabled||c.tow||c.police||c.locked)return
 if(Math.hypot(r.x-c.x,r.z-c.z)>6.5&&!(r.drive&&Math.hypot(r.drive.x-c.x,r.drive.z-c.z)<6.5))return
 if(c.ownerName&&c.ownerName!==(r.name||'Mitspieler'))c.missing=true
 c.mpTaken=true;c.mpOwner=r.id
 if(c.aiTraffic){const nu=c.npcU;if(nu){if(nu.driver)nu.driver.g.visible=false;const ni=ctx.npcCars.indexOf(nu);if(ni>=0)ctx.npcCars.splice(ni,1)}c.aiTraffic=false;c.npcU=null}
 const bi=ctx.obstacles.indexOf(c.bounds);if(bi>=0){ctx.obstacles.splice(bi,1);ctx.obsDirty=true}
 const ci=ctx.cars.indexOf(c);if(ci>=0)ctx.cars.splice(ci,1)
 scene.remove(c.body)
 mpTakenCars.set(c.netId,c)
 try{g.conn.send({t:MSG.ACTBACK,a:'carTake',id:c.netId,type:c.type,paint:c.carPaint,owner:c.ownerName||'',miss:c.missing?1:0,x:+c.x.toFixed(2),z:+c.z.toFixed(2),ang:+c.angle.toFixed(2)})}catch{}
 mpWorldDirty=true
}
function mpHostCarExit(d){
 const id=+d.id,c=mpTakenCars.get(id);if(!c)return
 mpTakenCars.delete(id)
 let x=+d.x,z=+d.z,a=+d.ang
 if(!isFinite(x)||!isFinite(z)){x=c.x;z=c.z}
 if(!isFinite(a))a=c.angle
 x=clamp(x,-ctx.WORLD_LIM+2,ctx.WORLD_LIM-2);z=clamp(z,-ctx.WORLD_LIM+2,ctx.WORLD_LIM-2)
 c.mpTaken=false;c.locked=false;c.x=x;c.z=z;c.angle=a;c.y=ctx.ground(x,z)-.013
 c.body.position.set(x,c.y,z);c.body.rotation.y=a
 Object.assign(c.bounds,{x,z,angle:a});ctx.refreshCarHitbox(c)
 c.parked=false;c.settled=false;c.loose=false;c.abandoned=false;c.restT=0
 Object.assign(c,{speed:0,steer:0,vx:0,vz:0,yawRate:0,vRight:0,slip:0})
 scene.add(c.body);ctx.obstacles.push(c.bounds);ctx.obsDirty=true
 if(!ctx.cars.includes(c))ctx.cars.push(c)
 try{ctx.markNavDirty()}catch{}
 mpWorldDirty=true
}
function mpGuestCarTake(d){
 if(ctx.driving||!d)return
 const id=+d.id;if(!id)return
 if(ctx.cars.some(c=>c.mpNetId===id))return
 const gh=mpGhostCars.get(id);if(gh){scene.remove(gh.body);mpGhostCars.delete(id)}
 const c=ctx.car(+d.x||0,+d.z||0,0,d.type||'sedan',typeof d.paint==='number'?d.paint:undefined)
 c.mpNetId=id;c.netId=id;c.locked=false;c.ownerName=d.owner||'';c.missing=!!+d.miss
 c.x=+d.x||0;c.z=+d.z||0;c.angle=+d.ang||0
 ctx.refreshCarHitbox(c)
 c.y=ctx.ground(c.x,c.z)-.013;c.body.position.set(c.x,c.y,c.z);c.body.rotation.y=c.angle
 mpOwnCar=c
 ctx.driving=c;c.parked=false;Object.assign(c,{speed:0,steer:0,vx:0,vz:0,yawRate:0,vRight:0,slip:0})
 ctx.DRIVE.halfWidth=c.bounds.w;ctx.DRIVE.halfLength=c.bounds.d
 if(!ctx.detailedCarData[c.type])c.body.add(ctx.lights);ctx.stopLights.visible=ctx.reverseLights.visible=false
 const lbx=c.bodyHalfW?c.bodyHalfW*.6:.592
 ctx.lights.position.set(0,c.lightsY||0,(c.baseHalfL||c.bounds.d)-2.13);ctx.lights.scale.set(lbx/.592,1,1)
 ctx.p.copy(c.body.position);ctx.player.body.visible=false
 ctx.front=false;ctx.yaw=c.angle;ctx.pitch=-.296;ctx.edgeX=ctx.edgeY=0
 ctx.equip(ctx.active)
}
function mpMsSnapshot(){
 if(!ctx.MISSIONS.offers.length)ctx.refreshOffers()
 const active=[],offers=[]
 for(const m of ctx.MISSIONS.active){
  const mk=[]
  for(const k of m.markers||[]){const q=ctx.msMarkerPos(k);mk.push([+q[0].toFixed(1),+q[1].toFixed(1),k.label||'',k.color||0])}
  const e={id:m.id,type:m.type,title:m.title,desc:m.desc,short:m.short,reward:m.reward,place:m.place||'',markers:mk,_st:ctx.msStatusText(m)}
  if(m.failAt)e.rem=Math.max(0,m.failAt-ctx.time)
  if(m.mx!==undefined){e.mx=m.mx;e.mz=m.mz}
  if(m.type==='findnpc'&&m.target){e.tx=+m.target.body.position.x.toFixed(1);e.tz=+m.target.body.position.z.toFixed(1);e.tname=m.target.name||''}
  active.push(e)
 }
 for(const o of ctx.MISSIONS.offers)offers.push({_oid:o._oid,type:o.type,title:o.title,desc:o.desc,short:o.short,reward:o.reward,place:o.place||'',photo:o.photo||null,blocked:o.type==='ambush'&&ctx.msThugCandidates().length<2})
 return {done:ctx.MISSIONS.done,earned:ctx.MISSIONS.earned,active,offers}
}
function mpMsMirror(ms){
 if(!ms||typeof ms!=='object')return
 ctx.MISSIONS.done=ms.done|0;ctx.MISSIONS.earned=ms.earned|0
 ctx.MISSIONS.active=(ms.active||[]).map(m=>{const o=Object.assign({},m);o.state='active';return o})
 ctx.MISSIONS.offers=(ms.offers||[]).map(o=>Object.assign({},o))
 for(const b of [...ctx.missionBeacons])scene.remove(b.g)
 ctx.missionBeacons.length=0
 for(const m of ctx.MISSIONS.active)for(const k of m.markers||[])ctx.missionBeacons.push(ctx.msMakeBeacon(m.id,{get:()=>[k[0],k[1]],label:k[2],color:k[3]}))
 if(typeof ctx.missionsOpen!=='undefined'&&ctx.missionsOpen)ctx.renderMissions()
}
function mpMsReset(){
 ctx.MISSIONS.done=0;ctx.MISSIONS.earned=0;ctx.MISSIONS.active=[];ctx.MISSIONS.offers=[]
 for(const b of [...ctx.missionBeacons])scene.remove(b.g)
 ctx.missionBeacons.length=0;mpMsSig='';mpMsT=0
 if(typeof ctx.missionsOpen!=='undefined'&&ctx.missionsOpen)ctx.renderMissions()
}
function mpMsReward(m){
 if(!ctx.mpMode||ctx.mpRole!=='host')return
 for(const g of ctx.mpHostGuests()){try{g.conn.send({t:MSG.ACTBACK,a:'msReward',title:m.title,n:m.reward})}catch{}}
 mpWorldDirty=true
}
function mpEndSession(notify){
 if(!ctx.mpMode&&!ctx.mpRole&&!ctx.mpPeer)return
 if(notify){
  const leave={t:MSG.LEAVE}
  if(ctx.mpRole==='host'){for(const g of ctx.mpHostGuests()){try{g.conn.send(leave)}catch{}}}
  else if(ctx.mpHostConn&&ctx.mpHostConn.open){try{ctx.mpHostConn.send(leave)}catch{}}
 }
 ctx.mpMode=false
 ctx.mpCleanupPeer()
 if(ctx.mpSelected){$('mpPanel').hidden=false;ctx.mpUi();if(notify)ctx.mpSetStatus('Multiplayer beendet.')}
}
  Object.defineProperties(ctx, {
    "mpAct": { configurable: true, enumerable: true, get: () => mpAct, set: v => { mpAct = v } },
    "mpApplyLoot": { configurable: true, enumerable: true, get: () => mpApplyLoot, set: v => { mpApplyLoot = v } },
    "mpApplyRemote": { configurable: true, enumerable: true, get: () => mpApplyRemote, set: v => { mpApplyRemote = v } },
    "mpApplyRemoteLook": { configurable: true, enumerable: true, get: () => mpApplyRemoteLook, set: v => { mpApplyRemoteLook = v } },
    "mpApplyWorld": { configurable: true, enumerable: true, get: () => mpApplyWorld, set: v => { mpApplyWorld = v } },
    "mpBuildWorld": { configurable: true, enumerable: true, get: () => mpBuildWorld, set: v => { mpBuildWorld = v } },
    "mpCreateDoll": { configurable: true, enumerable: true, get: () => mpCreateDoll, set: v => { mpCreateDoll = v } },
    "mpCreateRemote": { configurable: true, enumerable: true, get: () => mpCreateRemote, set: v => { mpCreateRemote = v } },
    "mpDollTick": { configurable: true, enumerable: true, get: () => mpDollTick, set: v => { mpDollTick = v } },
    "mpDollWeapon": { configurable: true, enumerable: true, get: () => mpDollWeapon, set: v => { mpDollWeapon = v } },
    "mpDolls": { configurable: true, enumerable: true, get: () => mpDolls, set: v => { mpDolls = v } },
    "mpEndSession": { configurable: true, enumerable: true, get: () => mpEndSession, set: v => { mpEndSession = v } },
    "mpEvent": { configurable: true, enumerable: true, get: () => mpEvent, set: v => { mpEvent = v } },
    "mpFindPedByNet": { configurable: true, enumerable: true, get: () => mpFindPedByNet, set: v => { mpFindPedByNet = v } },
    "mpFoeHurt": { configurable: true, enumerable: true, get: () => mpFoeHurt, set: v => { mpFoeHurt = v } },
    "mpFoeSend": { configurable: true, enumerable: true, get: () => mpFoeSend, set: v => { mpFoeSend = v } },
    "mpGhostCarAimed": { configurable: true, enumerable: true, get: () => mpGhostCarAimed, set: v => { mpGhostCarAimed = v } },
    "mpGhostCars": { configurable: true, enumerable: true, get: () => mpGhostCars, set: v => { mpGhostCars = v } },
    "mpGhostCarsTick": { configurable: true, enumerable: true, get: () => mpGhostCarsTick, set: v => { mpGhostCarsTick = v } },
    "mpGhostLoot": { configurable: true, enumerable: true, get: () => mpGhostLoot, set: v => { mpGhostLoot = v } },
    "mpGhostLootTick": { configurable: true, enumerable: true, get: () => mpGhostLootTick, set: v => { mpGhostLootTick = v } },
    "mpGhostTick": { configurable: true, enumerable: true, get: () => mpGhostTick, set: v => { mpGhostTick = v } },
    "mpGuestActBack": { configurable: true, enumerable: true, get: () => mpGuestActBack, set: v => { mpGuestActBack = v } },
    "mpGuestCarTake": { configurable: true, enumerable: true, get: () => mpGuestCarTake, set: v => { mpGuestCarTake = v } },
    "mpGuestCrime": { configurable: true, enumerable: true, get: () => mpGuestCrime, set: v => { mpGuestCrime = v } },
    "mpGuestPruneLocalPeds": { configurable: true, enumerable: true, get: () => mpGuestPruneLocalPeds, set: v => { mpGuestPruneLocalPeds = v } },
    "mpHostApplyAct": { configurable: true, enumerable: true, get: () => mpHostApplyAct, set: v => { mpHostApplyAct = v } },
    "mpHostCarEnter": { configurable: true, enumerable: true, get: () => mpHostCarEnter, set: v => { mpHostCarEnter = v } },
    "mpHostCarExit": { configurable: true, enumerable: true, get: () => mpHostCarExit, set: v => { mpHostCarExit = v } },
    "mpHostCarHit": { configurable: true, enumerable: true, get: () => mpHostCarHit, set: v => { mpHostCarHit = v } },
    "mpHostCarUnlock": { configurable: true, enumerable: true, get: () => mpHostCarUnlock, set: v => { mpHostCarUnlock = v } },
    "mpHostLoot": { configurable: true, enumerable: true, get: () => mpHostLoot, set: v => { mpHostLoot = v } },
    "mpHostRegisterCar": { configurable: true, enumerable: true, get: () => mpHostRegisterCar, set: v => { mpHostRegisterCar = v } },
    "mpInfoCount": { configurable: true, enumerable: true, get: () => mpInfoCount, set: v => { mpInfoCount = v } },
    "mpInfoT": { configurable: true, enumerable: true, get: () => mpInfoT, set: v => { mpInfoT = v } },
    "mpLocalState": { configurable: true, enumerable: true, get: () => mpLocalState, set: v => { mpLocalState = v } },
    "mpMakeCarGhost": { configurable: true, enumerable: true, get: () => mpMakeCarGhost, set: v => { mpMakeCarGhost = v } },
    "mpMakeLootGhost": { configurable: true, enumerable: true, get: () => mpMakeLootGhost, set: v => { mpMakeLootGhost = v } },
    "mpMsInteractFor": { configurable: true, enumerable: true, get: () => mpMsInteractFor, set: v => { mpMsInteractFor = v } },
    "mpMsMirror": { configurable: true, enumerable: true, get: () => mpMsMirror, set: v => { mpMsMirror = v } },
    "mpMsReset": { configurable: true, enumerable: true, get: () => mpMsReset, set: v => { mpMsReset = v } },
    "mpMsReward": { configurable: true, enumerable: true, get: () => mpMsReward, set: v => { mpMsReward = v } },
    "mpMsSig": { configurable: true, enumerable: true, get: () => mpMsSig, set: v => { mpMsSig = v } },
    "mpMsSnapshot": { configurable: true, enumerable: true, get: () => mpMsSnapshot, set: v => { mpMsSnapshot = v } },
    "mpMsT": { configurable: true, enumerable: true, get: () => mpMsT, set: v => { mpMsT = v } },
    "mpOwnCar": { configurable: true, enumerable: true, get: () => mpOwnCar, set: v => { mpOwnCar = v } },
    "mpPedInfo": { configurable: true, enumerable: true, get: () => mpPedInfo, set: v => { mpPedInfo = v } },
    "mpPoliceCaseSync": { configurable: true, enumerable: true, get: () => mpPoliceCaseSync, set: v => { mpPoliceCaseSync = v } },
    "mpPruned": { configurable: true, enumerable: true, get: () => mpPruned, set: v => { mpPruned = v } },
    "mpPrunedCars": { configurable: true, enumerable: true, get: () => mpPrunedCars, set: v => { mpPrunedCars = v } },
    "mpPrunedNpcCars": { configurable: true, enumerable: true, get: () => mpPrunedNpcCars, set: v => { mpPrunedNpcCars = v } },
    "mpPrunedParked": { configurable: true, enumerable: true, get: () => mpPrunedParked, set: v => { mpPrunedParked = v } },
    "mpRemoteCar": { configurable: true, enumerable: true, get: () => mpRemoteCar, set: v => { mpRemoteCar = v } },
    "mpRemoveDoll": { configurable: true, enumerable: true, get: () => mpRemoveDoll, set: v => { mpRemoveDoll = v } },
    "mpRemoveRemote": { configurable: true, enumerable: true, get: () => mpRemoveRemote, set: v => { mpRemoveRemote = v } },
    "mpResetWorldSync": { configurable: true, enumerable: true, get: () => mpResetWorldSync, set: v => { mpResetWorldSync = v } },
    "mpSendAct": { configurable: true, enumerable: true, get: () => mpSendAct, set: v => { mpSendAct = v } },
    "mpSendRemote": { configurable: true, enumerable: true, get: () => mpSendRemote, set: v => { mpSendRemote = v } },
    "mpSyncSend": { configurable: true, enumerable: true, get: () => mpSyncSend, set: v => { mpSyncSend = v } },
    "mpTag": { configurable: true, enumerable: true, get: () => mpTag, set: v => { mpTag = v } },
    "mpTakenCars": { configurable: true, enumerable: true, get: () => mpTakenCars, set: v => { mpTakenCars = v } },
    "mpTick": { configurable: true, enumerable: true, get: () => mpTick, set: v => { mpTick = v } },
    "mpWasGuest": { configurable: true, enumerable: true, get: () => mpWasGuest, set: v => { mpWasGuest = v } },
    "mpWorldDirty": { configurable: true, enumerable: true, get: () => mpWorldDirty, set: v => { mpWorldDirty = v } },
    "mpWorldOn": { configurable: true, enumerable: true, get: () => mpWorldOn, set: v => { mpWorldOn = v } },
    "mpWorldRx": { configurable: true, enumerable: true, get: () => mpWorldRx, set: v => { mpWorldRx = v } },
    "mpWorldSend": { configurable: true, enumerable: true, get: () => mpWorldSend, set: v => { mpWorldSend = v } },
    "mpWorldT": { configurable: true, enumerable: true, get: () => mpWorldT, set: v => { mpWorldT = v } },
    "poseRemoteArms": { configurable: true, enumerable: true, get: () => poseRemoteArms, set: v => { poseRemoteArms = v } },
  })
}
