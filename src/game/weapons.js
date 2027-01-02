// weapons: aus dem frueheren Monolith extrahiert. Spielzustand kommt ueber ctx.
import { T, mesh, scene, leaf, cube, V, canvas } from '../render/core.js'
import { rnd } from '../core/rng.js'
import { $ } from '../ui/dom.js'
import { gameAudio } from '../audio/engine.js'

export function install(ctx) {

function enableAudio(){
 if(!ctx.running)return
 try{gameAudio.ensure(ctx.sound)}catch{}
}
function bang(){
 if(!ctx.running||!ctx.sound||!ctx.audio)return
 const len=Math.floor(ctx.audio.sampleRate*.31),buf=ctx.audio.createBuffer(1,len,ctx.audio.sampleRate),data=buf.getChannelData(0)
 for(let i=0;i<len;i++){let t=i/ctx.audio.sampleRate;data[i]=(.49*(Math.random()*2-1)*Math.exp(-t*27)+.29*Math.sin(t*560/(1+3*t))*Math.exp(-t*16))}
 let s=ctx.audio.createBufferSource();s.buffer=buf;s.connect(ctx.audioOut());s.start();ctx.trackAudio(s)
}
function particle(from,to,life,smoke=false){
 const mat=new T.MeshBasicMaterial({color:smoke?0xd3d2cc:0xffeaa1,transparent:true,opacity:.8,depthWrite:false})
 let obj=mesh(scene,smoke?leaf:cube,mat,0,0,0)
 obj.position.lerpVectors(from,to,.5)
 if(!smoke){obj.scale.set(.014,.014,from.distanceTo(to));obj.lookAt(to)}else obj.scale.setScalar(.034)
 ctx.fx.push({obj,life,max:life,smoke})
}
const shotHoles=[]
function bulletTrace(from,to,life=.16){
 const len=from.distanceTo(to)
 if(len<.08)return
 const obj=mesh(scene,cube,new T.MeshBasicMaterial({color:0xfff0a8,transparent:true,opacity:1,depthWrite:false}),0,0,0)
 obj.position.lerpVectors(from,to,.5)
 obj.scale.set(.03,.03,len)
 obj.lookAt(to)
 ctx.fx.push({obj,life,max:life,tracer:true})
}
function addBulletHole(point,dir,parent){
 const g=new T.Group()
 const dark=new T.MeshBasicMaterial({color:0x090a0c,transparent:true,opacity:1,side:T.DoubleSide,depthWrite:false})
 const rim=new T.MeshBasicMaterial({color:0xcac2b0,transparent:true,opacity:.6,side:T.DoubleSide,depthWrite:false})
 g.add(new T.Mesh(new T.CircleGeometry(.06,10),dark))
 const ring=new T.Mesh(new T.RingGeometry(.06,.1,10),rim);ring.position.z=.001;g.add(ring)
 const p=point.clone().addScaledVector(dir,-.015)
 g.position.copy(p);g.lookAt(p.clone().sub(dir))
 scene.add(g);g.updateMatrixWorld(true)
 if(parent){parent.updateWorldMatrix(true,false);parent.attach(g)}
 shotHoles.push({obj:g,mats:[dark,rim],base:[1,.6],age:0,life:9})
 if(shotHoles.length>48)removeShotHole(shotHoles.shift())
}
function removeShotHole(h){
 if(h.obj.parent)h.obj.parent.remove(h.obj)
 h.obj.traverse(o=>{if(o.geometry)o.geometry.dispose()})
 h.mats.forEach(m=>m.dispose())
}
function addGlassHole(c,point){
 const lp=c.body.worldToLocal(point.clone())
 const g=new T.Group();g.position.copy(lp)
 const dark=new T.MeshBasicMaterial({color:0x0a0c10,side:T.DoubleSide})
 const ring=new T.MeshBasicMaterial({color:0xcfe0ea,transparent:true,opacity:.55,side:T.DoubleSide})
 g.add(new T.Mesh(new T.CircleGeometry(.075,10),dark))
 const r=new T.Mesh(new T.RingGeometry(.075,.115,10),ring);r.position.z=.001;g.add(r)
 const out=c.body.localToWorld(V(lp.x*2||.01,lp.y,lp.z*2||.01))
 g.lookAt(out)
 c.body.add(g);(c.holes||(c.holes=[])).push(g)
 if(c.holes.length>16){const old=c.holes.shift();if(old.parent)old.parent.remove(old)}
}
function shoot(){
 if(ctx.time-ctx.last<.19)return
 if(ctx.playerLimb.severed.armR){ctx.msg('Dein Schussarm ist abgetrennt.');return}
 if(ctx.active){ctx.msg('Mit E zur Pistole wechseln');return}
 ctx.last=ctx.time;bang()
 const aimRay=ctx.playerAimRay()
 let origin=aimRay.origin,dir=aimRay.dir,dist=ctx.clearPath(origin,dir,90),target=null,targetObj=null,targetPoint=null
 const caster=new T.Raycaster(origin,dir,0,dist)
 // Scheiben: Schüsse gehen durch Glas, treffen Insassen und hinterlassen Löcher.
 let glassBlocked=false,nearestGlassD=1e9
 for(const c of ctx.cars){
  if(c.wreck||c.tow||!c.model)continue
  if(Math.hypot(c.x-origin.x,c.z-origin.z)>dist+6)continue
  const gmeshes=c.model.children.filter(m=>m.isMesh&&m.material===ctx.carGlassMat)
  if(!gmeshes.length)continue
  const gi=new T.Raycaster(origin,dir,0,90).intersectObjects(gmeshes,false)[0]
  if(!gi)continue
  if(gi.distance<nearestGlassD)nearestGlassD=gi.distance
  addGlassHole(c,gi.point)
  if(c===ctx.driving){ctx.damagePlayer(8);glassBlocked=true;break}
  const u=ctx.policeUnits.find(pu=>pu.car===c)
  if(u){const occ=u.officers.find(o=>o.copState==='car'&&!o.down);if(occ){ctx.hitPerson(occ,gi.point.clone().addScaledVector(dir,.4),occ.torso,dir);glassBlocked=true;break}}
 }
 // Karosserie stoppt Kugeln und nimmt Schaden.
 let bodyHit=null
 for(const c of ctx.cars){
  if(c.wreck||c.tow||!c.model)continue
  if(Math.hypot(c.x-origin.x,c.z-origin.z)>dist+6)continue
  const bmeshes=c.model.children.filter(m=>m.isMesh&&m.material!==ctx.carGlassMat)
  if(!bmeshes.length)continue
  const bi=new T.Raycaster(origin,dir,0,90).intersectObjects(bmeshes,false)[0]
  if(bi&&(!bodyHit||bi.distance<bodyHit.d))bodyHit={c,point:bi.point,d:bi.distance}
 }
 for(const o of ctx.people){
 let d=o.body.position.distanceTo(ctx.p)
 if(d<24&&!o.down&&!o.burning&&!o.cop)o.panic=4+3*rnd()
 if(o.down||!o.body.visible||d>dist+4)continue
 o.rig.updateWorldMatrix(true,true)
 const inter=caster.intersectObject(o.rig,true)[0]
 if(inter&&inter.distance<dist){target=o;dist=inter.distance;targetObj=inter.object;targetPoint=inter.point.clone()}
 }
 let mpTarget=null
 if(ctx.mpMode)for(const r of ctx.mpRemotes.values()){
  if(r.drive||!r.avatar.body.visible)continue
  if(r.avatar.body.position.distanceTo(ctx.p)>dist+4)continue
  r.avatar.rig.updateWorldMatrix(true,true)
  const inter=caster.intersectObject(r.avatar.rig,true)[0]
  if(inter&&inter.distance<dist){mpTarget=r;target=null;dist=inter.distance;targetPoint=inter.point.clone()}
 }
 const from=ctx.flash.getWorldPosition(V()),to=origin.clone().addScaledVector(dir,dist),delta=to.clone().sub(from)
 let clear=ctx.clearPath(from,delta.clone().normalize(),delta.length())
 if(clear<delta.length()-.035){target=null;mpTarget=null;to.copy(from).addScaledVector(delta.normalize(),clear)}
 let carHit=null
 if(glassBlocked&&nearestGlassD<dist){dist=nearestGlassD;to.copy(origin).addScaledVector(dir,dist)}
 if(bodyHit&&bodyHit.d<dist+.8&&!target&&!mpTarget&&!glassBlocked&&!(nearestGlassD<bodyHit.d+.18)){
  dist=bodyHit.d;to.copy(bodyHit.point);carHit=bodyHit.c;ctx.damageCar(bodyHit.c,bodyHit.point,1)
  if(bodyHit.c===ctx.driving)ctx.damagePlayer(6)
 }
 if(!target&&!mpTarget&&!glassBlocked&&!carHit&&dist>=89.5&&clear>=delta.length()-.035&&dir.y<-.01){
  for(let t=1;t<=120;t++){
   const gx=origin.x+dir.x*t,gz=origin.z+dir.z*t
   if(origin.y+dir.y*t<=ctx.ground(gx,gz)+.01){dist=t;to.copy(origin).addScaledVector(dir,t);break}
  }
 }
 if(target)ctx.hitPerson(target,targetPoint,targetObj,dir)
 else if(mpTarget){ctx.bloodSpray(targetPoint,dir,1.2);ctx.hit=ctx.time;if(ctx.mpOutbox.length<40)ctx.mpOutbox.push({type:'hit',target:mpTarget.id,px:+targetPoint.x.toFixed(2),py:+targetPoint.y.toFixed(2),pz:+targetPoint.z.toFixed(2)})}
 else{
  ctx.hitCar(to)
  if(carHit)addBulletHole(to,dir,carHit.body)
  else if(!glassBlocked&&dist<89.5)addBulletHole(to,dir,null)
  if(!glassBlocked||carHit){
   ctx.burst(to.clone().addScaledVector(dir,-.05),dir.clone().multiplyScalar(-1.1).add(V(0,.32,0)),.3,.3,0xbdb5a6,'smoke')
   for(let k=0;k<4;k++)ctx.burst(to.clone(),V(-dir.x*(1.2+rnd())+(rnd()-.5)*1.6,.5+rnd()*1.3,-dir.z*(1.2+rnd())+(rnd()-.5)*1.6),.13,.045+rnd()*.04,0xffd27a,'spark')
  }
 }
 bulletTrace(from,to,.16)
 if(ctx.mpMode&&ctx.mpOutbox.length<40)ctx.mpOutbox.push({type:'shot',fx:+from.x.toFixed(2),fy:+from.y.toFixed(2),fz:+from.z.toFixed(2),tx:+to.x.toFixed(2),ty:+to.y.toFixed(2),tz:+to.z.toFixed(2)})
}
canvas.oncontextmenu=e=>e.preventDefault()
window.addEventListener('contextmenu',e=>{if(e.target===canvas||document.pointerLockElement===canvas)e.preventDefault()})
window.addEventListener('mousedown',e=>{
 if(!ctx.running||ctx.pauseOpen||ctx.bigMapOpen||ctx.bustedState||ctx.clothOpen||(typeof ctx.missionsOpen!=='undefined'&&ctx.missionsOpen))return
 const t=e.target
 if(t&&t.closest&&t.closest('button,input,a,#screen,#busted,#bigmap,#mpPanel,#cloth,#missions,#pauseMenu'))return
 if(ctx.everLocked&&!ctx.locked&&!ctx.bustedState&&canvas.requestPointerLock){try{canvas.requestPointerLock()?.catch(()=>{})}catch{}}
 if(e.button===0){if(ctx.tankDrive){ctx.tankFire();return}if(ctx.fistsMode&&!ctx.driving)ctx.playerPunchStart();else ctx.useItem()}
 else if(e.button===2&&!ctx.tankDrive){if(ctx.fistsMode&&!ctx.driving)ctx.playerBlocking=true;else ctx.prepareThrow()}
})
$('clothClose').onclick=ctx.closeClothShop
window.addEventListener('mouseup',e=>{if(e.button===2)ctx.playerBlocking=false})
  Object.defineProperties(ctx, {
    "addBulletHole": { configurable: true, enumerable: true, get: () => addBulletHole, set: v => { addBulletHole = v } },
    "addGlassHole": { configurable: true, enumerable: true, get: () => addGlassHole, set: v => { addGlassHole = v } },
    "bang": { configurable: true, enumerable: true, get: () => bang, set: v => { bang = v } },
    "bulletTrace": { configurable: true, enumerable: true, get: () => bulletTrace, set: v => { bulletTrace = v } },
    "enableAudio": { configurable: true, enumerable: true, get: () => enableAudio, set: v => { enableAudio = v } },
    "particle": { configurable: true, enumerable: true, get: () => particle, set: v => { particle = v } },
    "removeShotHole": { configurable: true, enumerable: true, get: () => removeShotHole, set: v => { removeShotHole = v } },
    "shoot": { configurable: true, enumerable: true, get: () => shoot, set: v => { shoot = v } },
    "shotHoles": { configurable: true, enumerable: true, get: () => shotHoles, set: v => { shotHoles = v } },
  })
}
