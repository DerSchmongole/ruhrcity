// tick: aus dem frueheren Monolith extrahiert. Spielzustand kommt ueber ctx.
import { camera, scene, clamp, V } from '../render/core.js'
import { $ } from '../ui/dom.js'
import { rnd } from '../core/rng.js'

export function install(ctx) {

function tick(dt){
 if(ctx.bigMapOpen||(typeof ctx.missionsOpen!=='undefined'&&ctx.missionsOpen))return
 ctx.time+=dt
 if(typeof ctx.arrest!=='undefined'&&ctx.arrest.active){ctx.arrestTick(dt);ctx.hints();ctx.drawScene(dt);return}
 if(ctx.jailed){
  ctx.stride(ctx.player,0,dt);ctx.pose(dt,false)
  ctx.shopsTick(dt);ctx.venuesTick(dt)
  ctx.updateCamera();ctx.hints()
  ctx.minimapT-=dt;if(ctx.minimapT<=0){ctx.minimapT=.12;ctx.minimap()}
  ctx.drawScene(dt);return
 }
 ctx.navBudget=6;if(ctx.navDirty&&ctx.time-ctx.navRebuildT>1.5){ctx.navDirty=false;ctx.navRebuildT=ctx.time;ctx.rebuildNav()}
 if(!ctx.locked)ctx.look(ctx.edgeX*825*dt,ctx.edgeY*480*dt)
 ctx.playerVitalTick(dt);ctx.playerCombatTick(dt)
 if(ctx.driving){ctx.driveTick(dt);ctx.handleCarEvents(ctx.driving);ctx.shake=Math.max(ctx.shake,ctx.trafficImpact(dt)||0)}
 else if(ctx.tankDrive)ctx.tankTick(dt)
 else ctx.walk(dt)
 ctx.tankGuardsTick(dt);ctx.tankShellTick(dt)
 ctx.stepLooseCars(dt);ctx.stepProps(dt);ctx.parkedResetTick()
 ctx.shopsTick(dt);ctx.venuesTick(dt);ctx.garageRepairTick(dt);ctx.lockpickTick(dt)
 ctx.trafficTick(dt)
 ctx.npcTrafficTick(dt)
 if(ctx.policeMode){ctx.policeTick(dt);ctx.wantedTick(dt)}
 ctx.corpseTick(dt)
 ctx.witnessTick(dt);ctx.towTick(dt)
 if(typeof ctx.missionTick==='function')ctx.missionTick(dt)
 if(ctx.mpMode)ctx.mpTick(dt)
 ctx.itemTick(dt)
 const wide=62+(ctx.driving?ctx.driveSpeed()*.095:ctx.sprint*4)
 camera.fov+= (wide-camera.fov)*(1-Math.exp(-dt*7))
 camera.updateProjectionMatrix()
 ctx.flash.visible=ctx.time-ctx.last<.065
 $('reticle').classList.toggle('hit',ctx.time-ctx.hit<.16)
 $('tankAim').hidden=!ctx.tankDrive
 for(let i=ctx.fx.length-1;i>=0;i--){
 let f=ctx.fx[i];f.life-=dt
 if(f.life<=0){scene.remove(f.obj);f.obj.material.dispose();ctx.fx.splice(i,1);continue}
 f.obj.material.opacity=f.life/f.max*(f.smoke?.42:.85)
 if(f.smoke){if(f.drift)f.obj.position.addScaledVector(f.drift,dt);f.obj.position.y+=dt*.44;f.obj.position.x+=dt*.06;f.obj.scale.addScalar(dt*.145)}
 }
 for(let i=ctx.shotHoles.length-1;i>=0;i--){
  const h=ctx.shotHoles[i];h.age+=dt
  if(h.age>=h.life||!h.obj.parent){ctx.removeShotHole(h);ctx.shotHoles.splice(i,1);continue}
  const a=clamp((h.life-h.age)/1.2,0,1)
  h.mats[0].opacity=h.base[0]*a;h.mats[1].opacity=h.base[1]*a
 }
 for(const c of ctx.cars){
  if(c.model&&c.model.visible){
   if(c.visualWheels&&c.visualWheels.length)ctx.animateDetailedWheels(c,dt)
   else if(c.wheels&&c.wheels.length&&Math.abs(c.steer||0)>.001&&Math.abs(c.speed||0)<=.004)ctx.rollWheels(c)
  }
  if(c.settled&&!c.loose&&!c.police&&!c.tow&&!c.wreck&&!c.aiTraffic&&c!==ctx.driving){
   if(ctx.trafficOnRoad(c.x,c.z)){c.restT=(c.restT||0)+dt;if(c.restT>8){c.settled=false;c.restT=0;ctx.requestTow(c,2)}}else{c.settled=false;c.restT=0}
  }
  if(c.damage>=2&&!c.wreck&&!c.tow&&rnd()<dt*5)ctx.burst(V(c.x+(rnd()-.5)*.6,(c.y||0)+1.0,c.z+(rnd()-.5)*.6),V((rnd()-.5)*.4,1.1+rnd()*.6,(rnd()-.5)*.4),.9+rnd()*.5,.5+rnd()*.3,0x2a2630,'smoke')
 }
 for(let i=ctx.people.length-1;i>=0;i--){
  const o=ctx.people[i];if(!o)continue
  if(o.netDoll){ctx.mpDollTick(o,dt);continue}
  if(o.down&&!o.dropped)ctx.dropCash(o)
  const d2=ctx.p.distanceToSquared(o.body.position)
  if(!o.inVehicle)o.body.visible=o.isCop||d2<32*32
  else o.body.visible=false
  ctx.patrol(o,dt)
 }
 ctx.npcSpawnT-=dt
 if(ctx.npcSpawnT<=0){
  ctx.npcSpawnT=2.2+rnd()*3
  for(const o of ctx.people){
   if(o.isCop||o.netDoll||o.down||o.crash||o.burning||o.calling||o.fight||o.insideShop)continue
   const d=Math.hypot(o.body.position.x-ctx.p.x,o.body.position.z-ctx.p.z)
   if(d>36||!o.body.visible){o.nearSpawn=true;o.route=null;o.prefBlock=null;ctx.spawn(o);break}
  }
 }
 if(ctx.driving)ctx.driveCamera()
 else if(ctx.tankDrive)ctx.tankCamera(dt)
 else ctx.updateCamera()
 ctx.engineAudio();ctx.updatePings(dt);ctx.hints()
 ctx.minimapT-=dt;if(ctx.minimapT<=0){ctx.minimapT=.12;ctx.minimap()}
 ctx.bigMapT-=dt;if(ctx.bigMapOpen&&ctx.bigMapT<=0){ctx.bigMapT=.1;ctx.drawBigMap()}
 ctx.lodT-=dt;if(ctx.lodT<=0){ctx.lodT=.25;ctx.updateCarLOD()}
 ctx.drawScene(dt)
}
  Object.defineProperties(ctx, {
    "tick": { configurable: true, enumerable: true, get: () => tick, set: v => { tick = v } },
  })
}
