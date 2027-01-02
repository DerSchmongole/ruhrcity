// tank: aus dem frueheren Monolith extrahiert. Spielzustand kommt ueber ctx.
import { T, renderer, scene, mesh, PI, V, clamp, camera } from '../render/core.js'
import { $ } from '../ui/dom.js'
import { rnd } from '../core/rng.js'

export function install(ctx) {

// --- Panzer hinter der Polizeiwache (Modell: "Leopard 2A4M Main Battle Tank") ---
const TANK_SPOT={x:ctx.STATION.x-10,z:ctx.STATION.z,angle:0}
const TANK_DATA=window.__RUHR_TANK
const TANK_RANGE=240,TANK_SHELL_SPEED=110
function tankTex(src,track){const t=new T.TextureLoader().load(src);t.colorSpace=T.SRGBColorSpace;if(track)t.wrapS=t.wrapT=T.RepeatWrapping;try{t.anisotropy=Math.min(4,renderer.capabilities.getMaxAnisotropy())}catch{}return t}
const tankTexs=TANK_DATA.tex.map((src,i)=>tankTex(src,i===1))
const tankMats=TANK_DATA.mats.map(m=>new T.MeshLambertMaterial({map:tankTexs[m.tex]}))
const tankTrackTex=tankTexs[1]||null
function tankPartGeo(part){
 const pos=ctx.dec64(part.p,Float32Array),nrm=ctx.dec64(part.n,Float32Array),uv=ctx.dec64(part.u,Float32Array),idx=ctx.dec64(part.i,Uint16Array)
 const g=new T.BufferGeometry()
 g.setAttribute('position',new T.BufferAttribute(pos,3));g.setAttribute('normal',new T.BufferAttribute(nrm,3));g.setAttribute('uv',new T.BufferAttribute(uv,2))
 g.setIndex(new T.BufferAttribute(idx,1));g.computeBoundingSphere()
 return g
}
const tankGroup=new T.Group();scene.add(tankGroup)
const tankBodyG=new T.Group();tankGroup.add(tankBodyG)
const tankTurretG=new T.Group();tankBodyG.add(tankTurretG);tankTurretG.position.set(TANK_DATA.pivot.x,TANK_DATA.pivot.y,TANK_DATA.pivot.z)
const tankGunG=new T.Group();tankTurretG.add(tankGunG);tankGunG.position.set(TANK_DATA.gunPivot.x-TANK_DATA.pivot.x,TANK_DATA.gunPivot.y-TANK_DATA.pivot.y,TANK_DATA.gunPivot.z-TANK_DATA.pivot.z)
for(const part of TANK_DATA.hull)tankBodyG.add(new T.Mesh(tankPartGeo(part),tankMats[part.m]))
for(const part of TANK_DATA.turret)tankTurretG.add(new T.Mesh(tankPartGeo(part),tankMats[part.m]))
for(const part of TANK_DATA.gun)tankGunG.add(new T.Mesh(tankPartGeo(part),tankMats[part.m]))
const tankMuzzle=new T.Object3D()
tankMuzzle.position.set(TANK_DATA.muzzle.x-TANK_DATA.gunPivot.x,TANK_DATA.muzzle.y-TANK_DATA.gunPivot.y,TANK_DATA.muzzle.z-TANK_DATA.gunPivot.z);tankGunG.add(tankMuzzle)
const tankShadow=mesh(tankBodyG,ctx.plane,ctx.carShadow,0,.055,0,4.0,8.0,1);tankShadow.rotation.x=-PI/2
const TANK_DRIVE={...ctx.DRIVE,maxSpeed:9.5,maxReverse:4.2,accel:4.4,reverseAccel:2.6,brakeDecel:11,drag:.1,rolling:.8,engineBrake:1.2,gripNormal:11,gripPowerSlide:11,gripHandbrake:6,powerSlideSpeed:99,steerRate:2.6,maxSteerAngle:.85,steerFalloffStart:4,highSpeedSteer:.55,wheelBase:4.2,yawResponse:3.2,maxYawRate:.85,driftMinSpeed:99,driftMinAngle:9,halfWidth:1.62,halfLength:3.2,restitution:.04}
const tank={x:TANK_SPOT.x,z:TANK_SPOT.z,y:ctx.ground(TANK_SPOT.x,TANK_SPOT.z)-.013,angle:TANK_SPOT.angle,vx:0,vz:0,yawRate:0,steer:0,speed:0,vRight:0,slip:0,contact:false,fireCd:0,recoil:0,roll:0,smokeT:0}
tank.bounds=ctx.addBox(tank.x,tank.z,3.4,6.8,tank.angle,2.5);tank.bounds.car=tank
tank._navX=tank.x;tank._navZ=tank.z
tankGroup.position.set(tank.x,tank.y,tank.z);tankGroup.rotation.y=tank.angle
let tankDrive=false
const tankShells=[],tankGuards=[]
const tankBlastLight=new T.PointLight(0xff9e34,0,28,1.6);tankBlastLight.position.set(tank.x,4,tank.z);scene.add(tankBlastLight)
const tankAimDir=V(),tankAimV=V(),tankAimP=V(tank.x,tank.y+2,tank.z-20),tankGunTarget=V()
let tankGunElev=0,tankAimDist=30
function makeTankGuard(x,z,angle){
 const o=ctx.pedestrian();ctx.dressOfficer(o)
 o.isCop=true;o.copState='guard';o.unit=null;o.copPath=null;o.copPathI=0;o.copT=0;o.copFire=99
 o.copFight=null;o.meleeCd=0;o.boxHp=85
 o.body.scale.setScalar(1.0)
 o.crash=null;o.down=0;o.dead=null;o.panic=0;o.wounds=0;o.bleed=0
 o.route=null;o.prefBlock=null;o.inVehicle=false;o.speed=0;o.radius=12
 o.body.position.set(x,ctx.ground(x,z),z);o.body.rotation.y=angle
 o.guardPost={x,z,angle}
 ctx.people.push(o);tankGuards.push(o)
 return o
}
makeTankGuard(tank.x-1.2,tank.z-4.3,0)
makeTankGuard(tank.x+1.2,tank.z+4.3,PI)
function tankGuardsAlive(){return tankGuards.some(o=>o&&!o.down&&!o.dead)}
function tankAlert(reason,line){
 if(!tankGuardsAlive())return
 if(line)ctx.msg(line)
 ctx.alertPolice(3,reason,tank.x,tank.z)
 try{ctx.requestBackup('Panzer')}catch{}
}
function tankGuardsTick(dt){
 for(const o of tankGuards){
  if(!o||o.down||o.dead)continue
  const q=o.body.position
  const dx=ctx.p.x-q.x,dz=ctx.p.z-q.z,d=Math.hypot(dx,dz)
  if(d<18||(tankDrive&&d<32)){
   const want=Math.atan2(-dx,-dz)
   let dy=want-o.body.rotation.y;dy=Math.atan2(Math.sin(dy),Math.cos(dy))
   o.body.rotation.y+=dy*(1-Math.exp(-dt*5))
  }else{
   let dy=o.guardPost.angle-o.body.rotation.y;dy=Math.atan2(Math.sin(dy),Math.cos(dy))
   o.body.rotation.y+=dy*(1-Math.exp(-dt*2))
  }
  o.body.position.y=ctx.ground(q.x,q.z)
  ctx.copHoldPose(o,dt)
 }
}
function nearTank(){return !tankDrive&&!ctx.driving&&Math.hypot(ctx.p.x-tank.x,ctx.p.z-tank.z)<5.6}
function enterTank(){
 if(tankDrive||ctx.driving)return
 tankDrive=true;ctx.keys={};ctx.playerBlocking=false;ctx.playerPunch=null;ctx.sprint=0;ctx.using=0;ctx.edgeX=ctx.edgeY=0
 ctx.player.body.visible=false
 $('reticle').hidden=true;$('tankAim').hidden=false;$('inv').hidden=true
 ctx.yaw=tank.angle;ctx.pitch=-.18;ctx.front=false
 ctx.msg('Panzer gestartet · W/S fahren · A/D lenken · Maus zielt · Linksklick schießen · F aussteigen')
 tankAlert('Panzer gestohlen','Die Beamten: „Hey! Sofort aus dem Panzer aussteigen!"')
}
function exitTank(){
 if(!tankDrive)return
 tank.vx=tank.vz=0;tank.yawRate=0;tank.speed=0;tank.steer=0
 let px=tank.x,pz=tank.z
 const co=Math.cos(tank.angle),si=Math.sin(tank.angle)
 for(const [u,v] of [[2.6,0],[-2.6,0],[0,4.4],[0,-4.4],[2.9,2.6],[-2.9,2.6],[2.9,-2.6],[-2.9,-2.6]]){
  const x=tank.x+co*u-si*v,z=tank.z-si*u-co*v
  if(!ctx.blocked(x,z,.36)){px=x;pz=z;break}
 }
 ctx.p.set(px,ctx.ground(px,pz),pz);ctx.player.body.position.copy(ctx.p);ctx.player.body.rotation.y=ctx.yaw
 ctx.player.body.visible=true;tankDrive=false;ctx.front=false;ctx.yaw=tank.angle;ctx.pitch=-.15;ctx.edgeX=ctx.edgeY=0;$('tankAim').hidden=true;$('inv').hidden=false;ctx.equip(ctx.active)
}
function tankTick(dt){
 const throttle=Number(!!ctx.keys.KeyW),brake=Number(!!ctx.keys.KeyS)
 const steer=Number(!!ctx.keys.KeyA)-Number(!!ctx.keys.KeyD)
 const prevAngle=tank.angle
 const impact=ctx.stepDrive(tank,{throttle,brake,steer,handbrake:!!ctx.keys.Space},dt,ctx.obsNear(tank.x,tank.z,16),TANK_DRIVE)
 if(!throttle&&!brake&&Math.abs(steer)>.1&&Math.hypot(tank.vx,tank.vz)<.9){tank.angle+=steer*1.05*dt;tank.yawRate=steer*1.05;tank.speed=0}
 Object.assign(tank.bounds,{x:tank.x,z:tank.z,angle:tank.angle})
 if(Math.hypot(tank.x-tank._navX,tank.z-tank._navZ)>2){tank._navX=tank.x;tank._navZ=tank.z;ctx.markNavDirty()}
 if(typeof ctx.yaw==='number'&&tank.angle!==prevAngle)ctx.yaw+=tank.angle-prevAngle
 const gy=ctx.ground(tank.x,tank.z)-.013
 tank.y+=(gy-tank.y)*(1-Math.exp(-dt*10))
 tank.body=tankGroup
 tankGroup.position.set(tank.x,tank.y,tank.z);tankGroup.rotation.y=tank.angle
 const trackSpd=tank.speed+(Math.abs(tank.steer)>.05?Math.abs(tank.yawRate)*1.6:0)
 if(tankTrackTex)tankTrackTex.offset.y=(tankTrackTex.offset.y-trackSpd*dt*3.9)%1
 tank.recoil=Math.max(0,tank.recoil-dt*3.2)
 tankBodyG.position.z=tank.recoil*.38
 if(impact>2.5){ctx.shake=Math.max(ctx.shake,clamp(impact*.05,.08,.4));ctx.crashSound(clamp(impact/14,.1,.6))}
 const sp=Math.hypot(tank.vx,tank.vz)
 tank.smokeT-=dt
 if(tank.smokeT<=0){
  tank.smokeT=sp>1?.07:.16
  const co=Math.cos(tank.angle),si=Math.sin(tank.angle)
  const bx=tank.x+si*2.4+tankBodyG.position.x*0,by=tank.y+1.25,bz=tank.z+co*2.4
  ctx.burst(V(bx,by,bz),V((rnd()-.5)*.35,.9+rnd()*.5,(rnd()-.5)*.35),.7+rnd()*.5,.3+rnd()*.2,sp>1?.3:.55,0x2a2630,'smoke')
  if(sp>3&&rnd()<.6)ctx.burst(V(tank.x-si*2.3,.12,tank.z-co*2.3),V(-tank.vx*.08+(rnd()-.5)*.4,.35+rnd()*.4,-tank.vz*.08+(rnd()-.5)*.4),.5,.55,0xa79a86,'smoke')
 }
 ctx.p.set(tank.x,tank.y,tank.z)
}
function tankCamera(dt=0){
 // Kamera hinter dem Panzer, Fadenkreuz zeigt in Zielrichtung.
 const aimPivot=V(tank.x,tank.y+2.0,tank.z)
 const dir=V(-Math.sin(ctx.yaw)*Math.cos(ctx.pitch),Math.sin(ctx.pitch),-Math.cos(ctx.yaw)*Math.cos(ctx.pitch))
 const len=10.5,back=tankAimV.copy(dir).negate()
 const dist=Math.max(1.4,ctx.clearPath(aimPivot,back,len+.8,.3,tank.bounds)-.2)
 camera.position.copy(aimPivot).addScaledVector(back,dist);camera.position.y+=1.4
 camera.position.y=Math.max(ctx.ground(camera.position.x,camera.position.z)+.5,camera.position.y)
 camera.lookAt(tankGunTarget.copy(camera.position).addScaledVector(dir,40))
 camera.updateMatrixWorld()
 ctx.sky.position.copy(camera.position)
 // Zielpunkt: erster Treffer von Fadenkreuzstrahl mit Wand, Auto oder Boden.
 camera.getWorldDirection(tankAimDir)
 let maxD=ctx.clearPath(camera.position,tankAimDir,TANK_RANGE,.05,tank.bounds)
 for(let t=2;t<maxD;t+=1.5){
  const gx=camera.position.x+tankAimDir.x*t,gy=camera.position.y+tankAimDir.y*t,gz=camera.position.z+tankAimDir.z*t
  if(gy<=ctx.ground(gx,gz)+.12){maxD=t;break}
 }
 tankAimDist=maxD
 tankAimP.copy(camera.position).addScaledVector(tankAimDir,maxD)
 // Turm dreht zum Zielpunkt (begrenzte Drehgeschwindigkeit), Rohr hebt/senkt sich.
 const px=tank.x,pz=tank.z
 let want=Math.atan2(-(tankAimP.x-px),-(tankAimP.z-pz))-tank.angle
 want=Math.atan2(Math.sin(want),Math.cos(want))
 let diff=want-tankTurretG.rotation.y;diff=Math.atan2(Math.sin(diff),Math.cos(diff))
 const maxStep=2.4*dt
 tankTurretG.rotation.y+=clamp(diff,-maxStep,maxStep)
 tankTurretG.rotation.y=Math.atan2(Math.sin(tankTurretG.rotation.y),Math.cos(tankTurretG.rotation.y))
 const ta=tank.angle+tankTurretG.rotation.y,co=Math.cos(ta),si=Math.sin(ta)
 const gpx=tank.x+TANK_DATA.gunPivot.x*co+TANK_DATA.gunPivot.z*si
 const gpy=tank.y+TANK_DATA.gunPivot.y
 const gpz=tank.z-TANK_DATA.gunPivot.x*si+TANK_DATA.gunPivot.z*co
 const hd=Math.hypot(tankAimP.x-gpx,tankAimP.z-gpz)
 const elev=clamp(Math.atan2(tankAimP.y-gpy,Math.max(.1,hd)),-.16,.34)
 tankGunElev+=(elev-tankGunElev)*(1-Math.exp(-dt*10))
 tankGunG.rotation.x=tankGunElev
}
function tankFire(){
 if(!tankDrive||tank.fireCd>0||!ctx.running||ctx.bustedState||ctx.jailed||(typeof ctx.arrest!=='undefined'&&ctx.arrest.active))return
 tank.fireCd=1.8;tank.recoil=1
 ctx.shake=Math.max(ctx.shake,.34)
 ctx.burstSound(true)
 camera.updateMatrixWorld(true)
 tankGroup.updateMatrixWorld(true)
 const muzzle=tankMuzzle.getWorldPosition(V())
 // Granate fliegt genau zum Zielpunkt des Fadenkreuzes (mit Fallkompensation).
 const toAim=tankAimP.clone().sub(muzzle)
 const dist=Math.max(.5,toAim.length()),t=dist/TANK_SHELL_SPEED
 const vel=toAim.multiplyScalar(1/t);vel.y+=4.9*t
 const aim=vel.clone().normalize()
 const m=new T.Mesh(new T.SphereGeometry(.2,8,6),new T.MeshBasicMaterial({color:0xffe08a}))
 m.position.copy(muzzle);scene.add(m)
 tankShells.push({pos:muzzle.clone(),vel,age:0,trailT:0,mesh:m})
 for(let i=0;i<9;i++)ctx.burst(muzzle.clone(),V(-aim.x*6+(rnd()-.5)*4,.6+rnd()*2.4,-aim.z*6+(rnd()-.5)*4),.35,.55+rnd()*.35,0x9a9a96,'smoke')
 ctx.burst(muzzle.clone(),V(0,.5,0),.12,1.1,0xffd27a,'spark')
 tankAlert('Panzer beschossen','Die Beamten: „Der schießt auf die Stadt!"')
}
function tankExplode(x,y,z){
 const P=V(x,y,z)
 for(let i=0;i<28;i++){const a=rnd()*PI*2,r=rnd()*7;ctx.burst(P.clone(),V(Math.cos(a)*r,.9+rnd()*6.5,Math.sin(a)*r),.5+rnd()*.65,1.3+rnd()*1.3,i%2?0xff7a16:0xffc24a,'fire')}
 for(let i=0;i<18;i++){const a=rnd()*PI*2;ctx.burst(V(x+(rnd()-.5)*2,Math.max(.35,y),z+(rnd()-.5)*2),V(Math.cos(a)*1.6,1.5+rnd()*3.2,Math.sin(a)*1.6),1.4+rnd()*1.3,1.1+rnd()*.9,0x2a2630,'smoke')}
 for(let i=0;i<24;i++)ctx.burst(P.clone(),V((rnd()-.5)*12,1+rnd()*8,(rnd()-.5)*12),.35+rnd()*.4,.15+rnd()*.1,0xffcd67,'spark')
 tankBlastLight.position.set(x,y+1.2,z);tankBlastLight.intensity=240
 ctx.burstSound(true);ctx.shake=Math.max(ctx.shake,clamp(1.15-ctx.p.distanceTo(P)*.028,.12,.95))
 const R=7
 for(const c of ctx.cars){
  if(c.wreck||c.tow)continue
  const d=Math.hypot(c.x-x,c.z-z)
  if(d<R)ctx.damageCar(c,V(c.x+(x-c.x)*.25,1.05,c.z+(z-c.z)*.25),Math.max(1,4.8-d*.55),6,{})
 }
 for(const o of ctx.people){
  if(o.down||o.dead||o===ctx.player||o.guardPost||!o.body.visible||(o.isCop&&o.copState==='car'))continue
  const q=o.body.position,d=Math.hypot(q.x-x,q.z-z)
  if(d>=R||Math.abs(q.y-y)>4.5)continue
  const dir=V(q.x-x,0,q.z-z);if(dir.lengthSq()<1e-4)dir.set(1,0,0);dir.normalize()
  if(d<3.6||rnd()<.55)ctx.killPerson(o,'torso',V(q.x,1.1,q.z),dir)
  else ctx.hitPerson(o,V(q.x,1.1,q.z),o.torso,dir)
 }
 const pd=Math.hypot(ctx.p.x-x,ctx.p.z-z)
 if(pd<R)ctx.damagePlayer(Math.max(4,Math.round(16-pd*1.7)),'torso')
 ctx.alertPolice(4,'Explosion',x,z)
}
function explodeCar(c,opts={}){
 if(!c||c.wreck||c.tow||c._scrapped)return
 const x=c.x,z=c.z,y=(c.y||0)+.9,P=V(x,y,z)
 if(c===ctx.driving)ctx.leaveCar(c)
 c.wreck=true;c.disabled=true;c.loose=false;c.vx=0;c.vz=0;c.yawRate=0;c.speed=0;c.steer=0
 try{if(c.body&&c.body.children[0])c.body.children[0].material=ctx.wreckPaint}catch{}
 ctx.wrecks.push({c,born:ctx.time,next:0})
 for(let i=0;i<30;i++){const a=rnd()*PI*2,r=1+rnd()*7;ctx.burst(P.clone(),V(Math.cos(a)*r*.6,1.2+rnd()*6.5,Math.sin(a)*r*.6),.5+rnd()*.65,1.2+rnd()*1.4,i%2?0xff7a16:0xffc24a,'fire')}
 for(let i=0;i<18;i++){const a=rnd()*PI*2;ctx.burst(V(x+(rnd()-.5)*1.6,Math.max(.4,y-.4),z+(rnd()-.5)*1.6),V(Math.cos(a)*2,1.6+rnd()*3.4,Math.sin(a)*2),1.5+rnd()*1.4,1.1+rnd()*.9,0x231f28,'smoke')}
 for(let i=0;i<26;i++)ctx.burst(P.clone(),V((rnd()-.5)*13,1.2+rnd()*9,(rnd()-.5)*13),.4+rnd()*.45,.16+rnd()*.12,0xffcd67,'spark')
 for(let i=0;i<12;i++)ctx.burst(P.clone(),V((rnd()-.5)*11,2+rnd()*7,(rnd()-.5)*11),1.1+rnd()*.9,.3+rnd()*.22,i%2?0x1d1c22:0x4a4038)
 tankBlastLight.position.set(x,y+1.2,z);tankBlastLight.intensity=260
 ctx.burstSound(true);ctx.shake=Math.max(ctx.shake,clamp(1.3-ctx.p.distanceTo(P)*.03,.1,.9))
 const R=6.4,chain=opts.chain||0
 for(const o of ctx.cars){
  if(o===c||o.wreck||o.tow||o._scrapped)continue
  const d=Math.hypot(o.x-x,o.z-z)
  if(d>=R)continue
  if(d<R*.7&&chain<5)explodeCar(o,{chain:chain+1})
  else ctx.damageCar(o,V(o.x+(x-o.x)*.25,1.05,o.z+(z-o.z)*.25),Math.max(1,2.6-d*.25),5,{})
 }
 for(const o of ctx.people){
  if(o.down||o.dead||o===ctx.player||o.guardPost||!o.body.visible||(o.isCop&&o.copState==='car'))continue
  const q=o.body.position,d=Math.hypot(q.x-x,q.z-z)
  if(d>=R||Math.abs(q.y-y)>4.5)continue
  const dir=V(q.x-x,0,q.z-z);if(dir.lengthSq()<1e-4)dir.set(1,0,0);dir.normalize()
  if(d<3.4||rnd()<.55)ctx.killPerson(o,'torso',V(q.x,1.1,q.z),dir)
  else ctx.hitPerson(o,V(q.x,1.1,q.z),o.torso,dir)
 }
 const pd=Math.hypot(ctx.p.x-x,ctx.p.z-z)
 if(pd<R)ctx.damagePlayer(Math.max(5,Math.round(22-pd*2.2)),'torso')
 if(c.police)ctx.requestBackup('Polizeiauto explodiert')
 ctx.alertPolice(4,'Fahrzeug explodiert',x,z)
}
function tankShellTick(dt){
 tankBlastLight.intensity=Math.max(0,tankBlastLight.intensity-dt*160)
 if(tank.fireCd>0)tank.fireCd=Math.max(0,tank.fireCd-dt)
 for(let i=tankShells.length-1;i>=0;i--){
  const s=tankShells[i];s.age+=dt
  if(s.age>6){scene.remove(s.mesh);s.mesh.material.dispose();tankShells.splice(i,1);continue}
  s.vel.y-=9.8*dt
  const steps=Math.max(1,Math.min(6,Math.ceil(s.vel.length()*dt/.3)))
  let hit=null
  for(let k=0;k<steps&&!hit;k++){
   s.pos.addScaledVector(s.vel,dt/steps)
   const gy=ctx.ground(s.pos.x,s.pos.z)+.12
   if(s.pos.y<=gy){hit={x:s.pos.x,y:gy,z:s.pos.z};break}
   for(const o of ctx.people){
    if(o.down||o.dead||o===ctx.player||o.guardPost||!o.body.visible||(o.isCop&&o.copState==='car'))continue
    const q=o.body.position
    if(Math.abs(q.x-s.pos.x)<1.05&&Math.abs(q.z-s.pos.z)<1.05&&s.pos.y>q.y&&s.pos.y<q.y+2.2){hit={x:s.pos.x,y:Math.max(q.y+.9,s.pos.y),z:s.pos.z};break}
   }
   if(hit)break
   for(const c of ctx.cars){
    if(c.wreck||c.tow||c._scrapped||!c.bounds)continue
    const b=c.bounds,dx=s.pos.x-b.x,dz=s.pos.z-b.z,co=Math.cos(b.angle||0),si=Math.sin(b.angle||0)
    if(s.pos.y>=(b.y0||0)-.1&&s.pos.y<=b.h+.25&&Math.abs(dx*co-dz*si)<=b.w+.18&&Math.abs(dx*si+dz*co)<=b.d+.18){hit={x:s.pos.x,y:s.pos.y,z:s.pos.z,car:c};break}
   }
   if(hit)break
   for(const b of ctx.obsNear(s.pos.x,s.pos.z,1.2)){
    if(b===tank.bounds&&s.age<1.5)continue
    if(b.car===tank&&s.age<1.5)continue
    if(b.prop&&b.prop.broken)continue
    const y0=b.y0||0,top=(b.h??50)
    if(s.pos.y<y0||s.pos.y>top+.2)continue
    if(b.type==='circle'){const dx=s.pos.x-b.x,dz=s.pos.z-b.z;if(dx*dx+dz*dz<=(b.r+.12)*(b.r+.12)){hit={x:s.pos.x,y:s.pos.y,z:s.pos.z};break}}
    else{const co=Math.cos(b.angle||0),si=Math.sin(b.angle||0),dx=s.pos.x-b.x,dz=s.pos.z-b.z;const lx=dx*co-dz*si,lz=dx*si+dz*co;if(Math.abs(lx)<=b.w+.12&&Math.abs(lz)<=b.d+.12){hit={x:s.pos.x,y:s.pos.y,z:s.pos.z};break}}
   }
   if(hit){hit.x=s.pos.x;hit.y=s.pos.y;hit.z=s.pos.z;break}
  }
  s.mesh.position.copy(s.pos)
  s.trailT-=dt
  if(s.trailT<=0){s.trailT=.025;ctx.burst(s.pos.clone(),V((rnd()-.5)*.5,.15+rnd()*.3,(rnd()-.5)*.5),.45+rnd()*.35,.32+rnd()*.25,0xb8b8b2,'smoke')}
  if(hit){
   scene.remove(s.mesh);s.mesh.material.dispose();tankShells.splice(i,1)
   if(hit.car)explodeCar(hit.car)
   tankExplode(hit.x,Math.max(.2,hit.y),hit.z)
  }
 }
}
  Object.defineProperties(ctx, {
    "TANK_DATA": { configurable: true, enumerable: true, get: () => TANK_DATA, set: v => { TANK_DATA = v } },
    "TANK_DRIVE": { configurable: true, enumerable: true, get: () => TANK_DRIVE, set: v => { TANK_DRIVE = v } },
    "TANK_RANGE": { configurable: true, enumerable: true, get: () => TANK_RANGE, set: v => { TANK_RANGE = v } },
    "TANK_SHELL_SPEED": { configurable: true, enumerable: true, get: () => TANK_SHELL_SPEED, set: v => { TANK_SHELL_SPEED = v } },
    "TANK_SPOT": { configurable: true, enumerable: true, get: () => TANK_SPOT, set: v => { TANK_SPOT = v } },
    "enterTank": { configurable: true, enumerable: true, get: () => enterTank, set: v => { enterTank = v } },
    "exitTank": { configurable: true, enumerable: true, get: () => exitTank, set: v => { exitTank = v } },
    "explodeCar": { configurable: true, enumerable: true, get: () => explodeCar, set: v => { explodeCar = v } },
    "makeTankGuard": { configurable: true, enumerable: true, get: () => makeTankGuard, set: v => { makeTankGuard = v } },
    "nearTank": { configurable: true, enumerable: true, get: () => nearTank, set: v => { nearTank = v } },
    "tank": { configurable: true, enumerable: true, get: () => tank, set: v => { tank = v } },
    "tankAimDir": { configurable: true, enumerable: true, get: () => tankAimDir, set: v => { tankAimDir = v } },
    "tankAimDist": { configurable: true, enumerable: true, get: () => tankAimDist, set: v => { tankAimDist = v } },
    "tankAimP": { configurable: true, enumerable: true, get: () => tankAimP, set: v => { tankAimP = v } },
    "tankAimV": { configurable: true, enumerable: true, get: () => tankAimV, set: v => { tankAimV = v } },
    "tankAlert": { configurable: true, enumerable: true, get: () => tankAlert, set: v => { tankAlert = v } },
    "tankBlastLight": { configurable: true, enumerable: true, get: () => tankBlastLight, set: v => { tankBlastLight = v } },
    "tankBodyG": { configurable: true, enumerable: true, get: () => tankBodyG, set: v => { tankBodyG = v } },
    "tankCamera": { configurable: true, enumerable: true, get: () => tankCamera, set: v => { tankCamera = v } },
    "tankDrive": { configurable: true, enumerable: true, get: () => tankDrive, set: v => { tankDrive = v } },
    "tankExplode": { configurable: true, enumerable: true, get: () => tankExplode, set: v => { tankExplode = v } },
    "tankFire": { configurable: true, enumerable: true, get: () => tankFire, set: v => { tankFire = v } },
    "tankGroup": { configurable: true, enumerable: true, get: () => tankGroup, set: v => { tankGroup = v } },
    "tankGuards": { configurable: true, enumerable: true, get: () => tankGuards, set: v => { tankGuards = v } },
    "tankGuardsAlive": { configurable: true, enumerable: true, get: () => tankGuardsAlive, set: v => { tankGuardsAlive = v } },
    "tankGuardsTick": { configurable: true, enumerable: true, get: () => tankGuardsTick, set: v => { tankGuardsTick = v } },
    "tankGunElev": { configurable: true, enumerable: true, get: () => tankGunElev, set: v => { tankGunElev = v } },
    "tankGunG": { configurable: true, enumerable: true, get: () => tankGunG, set: v => { tankGunG = v } },
    "tankGunTarget": { configurable: true, enumerable: true, get: () => tankGunTarget, set: v => { tankGunTarget = v } },
    "tankMats": { configurable: true, enumerable: true, get: () => tankMats, set: v => { tankMats = v } },
    "tankMuzzle": { configurable: true, enumerable: true, get: () => tankMuzzle, set: v => { tankMuzzle = v } },
    "tankPartGeo": { configurable: true, enumerable: true, get: () => tankPartGeo, set: v => { tankPartGeo = v } },
    "tankShadow": { configurable: true, enumerable: true, get: () => tankShadow, set: v => { tankShadow = v } },
    "tankShellTick": { configurable: true, enumerable: true, get: () => tankShellTick, set: v => { tankShellTick = v } },
    "tankShells": { configurable: true, enumerable: true, get: () => tankShells, set: v => { tankShells = v } },
    "tankTex": { configurable: true, enumerable: true, get: () => tankTex, set: v => { tankTex = v } },
    "tankTexs": { configurable: true, enumerable: true, get: () => tankTexs, set: v => { tankTexs = v } },
    "tankTick": { configurable: true, enumerable: true, get: () => tankTick, set: v => { tankTick = v } },
    "tankTrackTex": { configurable: true, enumerable: true, get: () => tankTrackTex, set: v => { tankTrackTex = v } },
    "tankTurretG": { configurable: true, enumerable: true, get: () => tankTurretG, set: v => { tankTurretG = v } },
  })
}
