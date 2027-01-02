// police-tick: aus dem frueheren Monolith extrahiert. Spielzustand kommt ueber ctx.
import { rnd } from '../core/rng.js'
import { V } from '../render/core.js'

export function install(ctx) {

function policeTick(dt){
 if(ctx.mpMode&&ctx.mpRole==='guest')return
 if(!ctx.policeMode){if(ctx.policeUnits.length||ctx.cops.length)ctx.clearPolice();return}
 for(const o of [...ctx.cops])ctx.copTick(o,dt)
 ctx.policePruneRemoteCases()
 for(let i=ctx.policeExtraCases.length-1;i>=0;i--){
  const cs=ctx.policeExtraCases[i]
  if(ctx.time-(cs.lastSync||-99)>18){ctx.policeDropCase(cs);continue}
  if(cs.wanted>0||cs.missing)ctx.probSearchTick(dt,cs)
 }
 const cases=ctx.policeActiveCases()
 const hasCase=cases.length>0
 if(!hasCase){ctx.policeCase.state='patrol';ctx.policeCase.backup=0}
 if(ctx.policeCase.corpseAlertT&&ctx.time>=ctx.policeCase.corpseAlertT){ctx.policeCase.corpseAlert=0;ctx.policeCase.corpseAlertT=0}
 const alertLvl=ctx.time<(ctx.policeCase.corpseAlertT||0)?(ctx.policeCase.corpseAlert||0):0
 const patrolCap=4+Math.min(4,Math.ceil(alertLvl))
 const leadWanted=Math.max(ctx.wanted,...ctx.policeExtraCases.map(c=>c.wanted||0))
 const reserveWant=hasCase?Math.min(4,Math.max(3,Math.ceil(leadWanted/2)+cases.length-1)):0
 const baseWanted=Math.max(1,leadWanted)+2+(ctx.policeCase.backup||0)
 const want=hasCase?Math.min(12,baseWanted+Math.max(0,cases.length-1)*2+reserveWant):0
 ctx.policeSpawnTimer-=dt
 const zones=hasCase?ctx.policeZoneList(cases):[]
 if(hasCase)ctx.policePrepareReserves(reserveWant,zones)
 else for(const u of ctx.policeUnits)if(u.reserve){u.reserve=false;u.patrol=true;u.reserveSlot=null;u.target=null;u.goalInfo=null;u.tp=null;u.goal=null;u.replan=true}
 // Suchwagen fest auf die Fahndungsorte verteilen (2 Spieler = 2 Suchorte). Jeder Wagen behält seinen Fokus, solange es den Ort gibt; nur neue oder freie Wagen werden zugeteilt.
 const activeUnits=ctx.policeUnits.filter(u=>u.car&&!u.car.disabled&&u.mode==='car'&&!u.reserve&&u.officers.some(o=>o.copState==='car'&&!o.down&&!o.dead))
 const assignCase=(u,cs)=>{
  if(u.focusCase===cs)return
  u.focusCase=cs;u.searchPt=null;u.searchCellId=null;u.cordon=false;u.searchStep=0;u.searchLk=null;u._searchUsed=null;u._policeRoute=null;u._policePickInfo=null;u.inspectDone=false;u.inspect=0
 }
 if(hasCase&&activeUnits.length){
  activeUnits.sort((a,b)=>(a.role||0)-(b.role||0))
  const cnt=new Map(cases.map(cs=>[cs,0]))
  for(const u of activeUnits){
   if(u.focusCase&&!cases.includes(u.focusCase))u.focusCase=null
   if(u.focusCase)cnt.set(u.focusCase,(cnt.get(u.focusCase)||0)+1);else u.focusCase=null
  }
  for(const u of activeUnits){
   if(u.focusCase)continue
   let best=cases[0],bc=Infinity
   for(const cs of cases){const c=cnt.get(cs)||0;if(c<bc){bc=c;best=cs}}
   assignCase(u,best);cnt.set(best,bc+1)
  }
  // Jeder Suchort bekommt mindestens einen Wagen, solange genug Wagen da sind.
  for(let guard=0;guard<cases.length;guard++){
   let empty=null;for(const cs of cases)if((cnt.get(cs)||0)===0){empty=cs;break}
   if(!empty)break
   let donor=null,dc=0
   for(const cs of cases){const c=cnt.get(cs)||0;if(c>dc){dc=c;donor=cs}}
   if(!donor||dc<=1)break
   const u=activeUnits.find(x=>x.focusCase===donor)
   if(!u)break
   assignCase(u,empty);cnt.set(donor,dc-1);cnt.set(empty,1)
  }
  // Grobe Schieflage sanft ausgleichen, ohne bei jeder Änderung alle Kurse zu verwerfen.
  for(let guard=0;guard<2;guard++){
   let lo=null,hi=null,lv=1e9,hv=-1
   for(const cs of cases){const c=cnt.get(cs)||0;if(c<lv){lv=c;lo=cs}if(c>hv){hv=c;hi=cs}}
   if(!lo||!hi||lo===hi||hv-lv<=2)break
   const u=activeUnits.find(x=>x.focusCase===hi)
   if(!u)break
   assignCase(u,lo);cnt.set(hi,hv-1);cnt.set(lo,lv+1)
  }
  for(const u of activeUnits)u.patrol=false
 }
 if(want>0&&ctx.policeUnits.length<12&&ctx.policeSpawnTimer<=0){
  const reserveCount=ctx.policeUnits.filter(u=>u.reserve&&u.car&&!u.car.disabled).length
  const activeCount=ctx.policeUnits.filter(u=>!u.reserve&&u.car&&!u.car.disabled&&u.officers.some(o=>!o.down&&!o.dead)).length
  const activeTarget=Math.max(1,want-reserveWant)
  // Außenposten auch dann ergänzen, wenn die Gesamtzahl schon steht (z. B. nachdem ein Außenposten reagiert hat).
  const spawnReserve=reserveCount<reserveWant&&activeCount>=Math.min(activeTarget,Math.max(1,leadWanted+1))
  if(ctx.policeUnits.length<want||spawnReserve){
   const ok=ctx.spawnPolice(spawnReserve,spawnReserve?zones:null)
   if(ok&&spawnReserve){
    const nu=ctx.policeUnits[ctx.policeUnits.length-1]
    nu.reserve=true;nu.reserveSlot=reserveCount;nu.patrol=true;nu.target=null;nu.goalInfo=null;nu.tp=null;nu.goal=null;nu.replan=true
   }
   ctx.policeSpawnTimer=ok?(ctx.policeCase.backup&&ctx.policeUnits.length>=Math.min(5,want)?1.0:1.8):.4
  }
 }
 // Rund um die Uhr patrouillieren mehrere Streifenwagen; nach Leichenfunden mehr.
 if(!hasCase&&ctx.wanted===0&&ctx.policeUnits.length<patrolCap&&ctx.policeSpawnTimer<=0)ctx.policeSpawnTimer=ctx.spawnPolice(true)?(alertLvl>0?1.1:2.0):.6
 const freshCases=cases.filter(cs=>{const lk=cs.lastKnown;if(!lk)return false;const seen=ctx.policeCaseSeen(cs);return (seen&&ctx.time-(cs.sightT||-99)<2.5)||(!seen&&ctx.time-lk.t<2.4)})
 // Bei frischer Sichtung reagieren Außenposten, aber mindestens zwei bleiben rund um das Gebiet verteilt.
 let reserveAllow=freshCases.length?Math.max(0,ctx.policeUnits.filter(u=>u.reserve&&u.car&&!u.car.disabled).length-2):0
 if(freshCases.some(cs=>cs.missing)&&!ctx.policeUnits.some(u=>!u.reserve&&u.car&&!u.car.disabled&&u.officers.some(o=>!o.down&&!o.dead)))reserveAllow=Math.max(reserveAllow,1)
 const totalSectors=Math.max(1,ctx.policeUnits.length*3+ctx.cops.filter(c=>c.copState==='foot'&&!c.unit).length)
 let orphanCop=0
 for(const o of ctx.cops)if(!o.unit&&o.copState==='foot'&&o.searchSlot===undefined)o.searchSlot=orphanCop++
 const blink=Math.floor(ctx.time*7)%2
 for(const u of [...ctx.policeUnits]){
  const c=u.car
  if(!c){
   // Einheit ohne Wagen (Auto ausgefallen/aufgeraeumt): tote Fussbeamte
   // austragen und die Einheit entfernen, sobald niemand mehr uebrig ist.
   for(const o of [...u.officers]){
    if(!o.down&&!o.dead)continue
    if(o.copState==='car'){ctx.exitOfficer(o);ctx.markCopDead(o)}
    u.officers=u.officers.filter(x=>x!==o)
   }
   if(!u.officers.some(o=>!o.down&&!o.dead))ctx.removePolice(u)
   continue
  }
  u.matBlue.color.setHex(blink?0x7fb0ff:0x132a66)
  u.matRed.color.setHex(blink?0x6e121d:0xff5866)
  const dx=ctx.p.x-c.x,dz=ctx.p.z-c.z,dist=Math.hypot(dx,dz)
  for(const o of [...u.officers]){
   if(o.down||o.dead){
    if(o.copState==='car'){
     ctx.exitOfficer(o);ctx.markCopDead(o)
     o.body.position.y=ctx.ground(o.body.position.x,o.body.position.z)
    }
    u.officers=u.officers.filter(x=>x!==o)
   }
  }
  if(!u.officers.some(o=>!o.down&&!o.dead)){ctx.abandonPoliceUnit(u);continue}
  const alive=u.officers.filter(o=>o.copState==='car')
  if(c.disabled){
   if(alive.length)for(const o of alive)ctx.exitOfficer(o)
   if(u.mode==='car')u.mode='foot'
   ctx.retirePoliceCar(u,8)
   ctx.requestBackup('Wagen ausgefallen')
   continue
  }
  if(u.mode==='car'&&!alive.length)u.mode='foot'
  if(u.mode==='foot'&&ctx.wanted>0&&ctx.policeCaseOfUnit(u)===ctx.policeCase)ctx.requestBackup('Verstärkung nötig')
  // Bleibt ein Streifenwagen ohne Besatzung am Strassenrand stehen, wird er
  // spaetestens beim Ende des Einsatzes aufgeraeumt (keine Reste nach Gefechten).
  if(u.car&&u.mode==='foot'&&!alive.length){
   if(!u._footCarSince)u._footCarSince=ctx.time
   if(!hasCase||ctx.time-u._footCarSince>25){
    ctx.retirePoliceCar(u,4)
    continue
   }
  }else if(u.mode==='car')u._footCarSince=0
  if(hasCase&&u.mode==='car'&&u.barrierGoal){
   const bg=u.barrierGoal
   const bd=Math.hypot(c.x-bg.x,c.z-bg.z)
   const bspd=Math.hypot(c.vx||0,c.vz||0)
   const ppx=ctx.driving?ctx.driving.x:ctx.p.x,ppz=ctx.driving?ctx.driving.z:ctx.p.z
   if(ctx.time-bg.t>24||Math.hypot(ppx-bg.x,ppz-bg.z)<7||!ctx.trafficOnRoad(bg.x,bg.z)){
    u.barrierGoal=null;u.replan=true;u.path=null;u.tp=null;u.goal=null
   }else{
    if(bd<7.2&&bspd<3.2){
     u.barrierGoal=null
     const bb=ctx.placeBlockade(bg.x,bg.z,bg.ang,bg.node,bg.span,{unit:u})
     if(bb){u.replan=true;u.path=null;u.tp=null;u.goal=null}
     continue
    }
    ctx.policeDriveTo(u,dt,bg.x,bg.z,5.2,2.2)
    continue
   }
  }
  if(!hasCase){
   if(u.reserve){u.reserve=false;u.reserveSlot=null}
   if(u.mode!=='car')continue
   if(!u.patrol){
    if(ctx.policeUnits.length>patrolCap){
     u.mode='return'
     const rp={x:-1.9,z:-31}
     const d=ctx.policeDriveTo(u,dt,rp.x,rp.z,2.5,1.9)
     if(d<5.2&&Math.hypot(c.vx,c.vz)<2.2)ctx.removePolice(u)
     continue
    }
    u.patrol=true;u.target=null;u.goalInfo=null;u.tp=null;u.goal=null;u.patrolWait=0;u.patrolT=0;u.replan=true
   }
   if(u.patrolWait>0){
    ctx.npcHoldBrake(u,dt);u.patrolWait-=dt
    if(u.patrolWait<=0){u.patrolWait=0;u.target=null;u.tp=null;u.goal=null;u.replan=true}
    continue
   }
   if(!u.target||!u.goalInfo){
    u.patrolT=0
    if(!ctx.npcPickGoal(u))continue
   }
   u.patrolT=(u.patrolT||0)+dt
   {
    const spdS=Math.hypot(c.vx||0,c.vz||0)
    if(spdS<.25){
     u.slowT=(u.slowT||0)+dt
     let inN=false
     if(ctx.TRAFFIC)for(const n of ctx.TRAFFIC.nodes){if(Math.hypot(c.x-n.x,c.z-n.z)<7.6){inN=true;break}}
     if((inN&&u.slowT>5)||u.slowT>18){
      u.patrolT=0;u.patrolWait=0
      ctx.trafficUnstick(u,c);continue
     }
    }else{u.slowT=Math.max(0,(u.slowT||0)-dt*2);if(spdS>.8&&!(u.rev>0))u._unstickTries=0}
   }
   if(u.stuck>4||u.patrolT>60){u.target=null;u.goalInfo=null;u.tp=null;u.goal=null;u.stuck=0;u.replan=true;continue}
   const d=ctx.policeDriveTo(u,dt,u.target.x,u.target.z,1.6,1.9)
   const dT=Math.hypot(c.x-u.target.x,c.z-u.target.z),sp=Math.hypot(c.vx,c.vz)
   if((d<3.4&&dT<4.5&&sp<1.8)||(dT<2.6&&sp<1.0)){u.patrolWait=1.8+rnd()*2.4;u.tp=null;u.goal=null}
   continue
  }
  // Außenposten: verteilt außerhalb der Suchgebiete. Bei frischer Sichtung in der Nähe sofort mit vollem Fokus hinein.
  if(u.reserve&&u.mode==='car'&&!c.disabled){
   let hit=null
   for(const cs of freshCases){
    const lk=cs.lastKnown,seen=ctx.policeCaseSeen(cs)
    const lim=seen?95:60,d=Math.hypot(c.x-lk.x,c.z-lk.z)
    if(d<lim&&(!hit||d<hit.d))hit={cs,d}
   }
   if(hit&&reserveAllow>0){
    reserveAllow--
    u.reserve=false;u.patrol=false;u.focusCase=hit.cs;u.target=null;u.goalInfo=null;u.tp=null;u.goal=null;u.searchPt=null;u.searchCellId=null;u.cordon=false;u.searchStep=0;u.searchLk=null;u._policeRoute=null;u._policePickInfo=null;u.inspectDone=false;u.inspect=0;u.replan=true;u.slowT=0;u.stuck=0;u.rev=0
   }else{
    if(!ctx.policeIsOutsideZones(c,zones,4)){
     u.resIn=(u.resIn||0)+dt
     if(u.resIn>.5&&Math.hypot(c.x-ctx.p.x,c.z-ctx.p.z)>35&&ctx.policeRelocateReserve(u,zones))continue
    }else u.resIn=0
    if((u.patrolWait>0&&!ctx.policeIsOutsideZones(c,zones,8))||(u.target&&!ctx.policeIsOutsideZones({x:u.target.x,z:u.target.z},zones,4))){
     u.patrolWait=0;u.target=null;u.goalInfo=null;u.tp=null;u.goal=null;u.replan=true;u.reserveTurn=(u.reserveTurn||0)+1
    }
    if(u.patrolWait>0){
     ctx.npcHoldBrake(u,dt);u.patrolWait-=dt
     if(u.patrolWait<=0){u.patrolWait=0;u.target=null;u.goalInfo=null;u.tp=null;u.goal=null;u.replan=true}
     continue
    }
    if(!u.target||!u.goalInfo){u.slowT=0;if(!ctx.pickReserveGoal(u,cases))continue}
    const spdS=Math.hypot(c.vx||0,c.vz||0)
    if(spdS<.25){u.slowT=(u.slowT||0)+dt;if(u.slowT>14){u.slowT=0;u.target=null;u.goalInfo=null;u.tp=null;u.goal=null;u.replan=true;u.reserveTurn=(u.reserveTurn||0)+1;continue}}
    else u.slowT=0
    const d=ctx.policeDriveTo(u,dt,u.target.x,u.target.z,1.6,1.9)
    const dT=Math.hypot(c.x-u.target.x,c.z-u.target.z),sp=Math.hypot(c.vx,c.vz)
    if((d<3.4&&dT<4.5&&sp<1.8)||(dT<2.6&&sp<1.0)){u.patrolWait=2.2+rnd()*3.2;u.tp=null;u.goal=null;u.target=null;u.goalInfo=null;u.reserveTurn=(u.reserveTurn||0)+1;u.slowT=0}
    continue
   }
  }
  u.patrol=false
  const cs=(u.focusCase&&cases.includes(u.focusCase))?u.focusCase:(cases[0]||ctx.policeCase)
  u.focusCase=cs
  const csLocal=cs===ctx.policeCase
  const csWanted=ctx.policeCaseWanted(cs)
  const csSeen=ctx.policeCaseSeen(cs)
  if(csLocal&&ctx.policeCase.missing&&!ctx.bustedState&&ctx.driving&&dist<5.5&&Math.hypot(ctx.driving.vx||0,ctx.driving.vz||0)<1.8){ctx.busted('arrest');return}
  if(u.mode==='car'&&!c.disabled){
   let tx,tz
   const lk=cs.lastKnown
   // Nur eine Einheit (Rolle 0) je Suchort sichern und inspizieren; die anderen schwärmen sofort aus.
   if(lk&&!csSeen&&(u.role||0)===0&&Math.hypot(c.x-lk.x,c.z-lk.z)<6.5&&!u.inspectDone&&!(u.inspect>0)&&cs.inspectLk!==lk){
    u.inspect=6+rnd()*3;u.inspectAt={x:lk.x,z:lk.z};cs.inspectLk=lk
   }
   if(u.inspect>0){
    u.inspect-=dt
    ctx.policeDriveTo(u,dt,c.x,c.z,2,1.9)
    if(u.inspect<=0){u.inspectDone=true;u.searchPt=null;u.searchT=0;u.searchStep=0;u.searchLk=null;u.searchCellId=null;const ia=u.inspectAt;if(ia){ctx.probClearCircle(ia.x,ia.z,11,true,cs);cs.planDirty=true}}
    continue
   }
   const fresh=lk&&ctx.time-lk.t<2.2
   if(lk&&(csSeen||fresh)&&ctx.time-lk.t<9){
    tx=lk.x;tz=lk.z
    if(csSeen){
     if(csLocal){
      const it=ctx.policeInterceptTarget(u.role||0,c.x,c.z);tx=it.x;tz=it.z
     }else if(cs.remoteId){
      const r=ctx.mpRemotes.get(cs.remoteId)
      if(r){tx=r.x;tz=r.z}
     }
    }
   }else if(lk&&ctx.time-lk.t>=2.2){
    const atTarget=u.searchPt&&!u.cordon&&Math.hypot(c.x-u.searchPt.x,c.z-u.searchPt.z)<6.5
    const depleted=u.searchCellId&&u.searchCellId!=='cordon'&&ctx.planCellDepleted(u.searchCellId,cs)
    // Bei Annäherung an ein Suchziel einen Beamten zu Fuß in der Nähe wahrscheinlicher Fußzellen absetzen.
    if(!u.footDeployDone&&alive.length>1&&u.searchPt&&!u.cordon&&Math.hypot(c.x-u.searchPt.x,c.z-u.searchPt.z)<16){
     const pl=cs.plan
     if(pl&&pl.cells.some(cc=>cc.kind==='foot'&&!cc.checked&&!cc.owner&&cc.prob>1e-4&&Math.hypot(cc.x-u.searchPt.x,cc.z-u.searchPt.z)<36)){
      const drop=alive[alive.length-1]
      if(drop&&drop.copState==='car'){ctx.exitOfficer(drop);u.footDeployDone=true}
     }
    }
    if(!u.searchPt||atTarget||(!u.cordon&&ctx.time>u.searchT)||u.searchLk!==lk||depleted){
     const wave=u.searchStep||0
     const pt=ctx.pickPoliceSearchPoint(u,(u.role||0)*3,totalSectors,wave,'car',cs)
     u.searchPt=pt;u.cordon=!!pt.cordon;u.searchStep=wave+1;u.searchT=pt.cordon?ctx.time+9999:ctx.time+14+rnd()*6;u.searchLk=lk
    }
    tx=u.searchPt.x;tz=u.searchPt.z
   }else{tx=c.x;tz=c.z}
   // Patrouillen prüfen Autos und Personen in Sichtweite gegen das Täterprofil (nur lokaler Spieler).
   if(csLocal&&ctx.policeCase.profile&&!ctx.policeSeen&&ctx.time-(u.profileT||0)>.8){
    u.profileT=ctx.time
    const hit=ctx.profileCheck(u)
    if(hit){
     const pr=ctx.policeCase.profile
     if(hit.d<22||hit.kind==='face')ctx.learnTraits(pr,true)
     if(hit.kind==='face')ctx.learnOutfit(pr,ctx.playerLook(),true)
     if(ctx.driving&&!ctx.driving.police&&!ctx.driving.tow)ctx.learnCar(pr,ctx.driving)
     u.inspectDone=false
     u.searchPt=null;u.searchT=0;u.searchStep=0;u.searchLk=null;u.searchCellId=null;u.cordon=false
     const hdir=ctx.playerMotionDir()
     ctx.policeCase.lastKnown={x:hit.x,z:hit.z,t:ctx.time};ctx.policeCase.lastSeen=ctx.time;ctx.policeCase.state='engaged';ctx.policeCase.planDirty=true
     ctx.policeCase.flight={x:hdir.x,z:hdir.z,t:ctx.time,vehicle:!!hdir.vehicle,source:hdir.source,speed:hdir.speed||0}
     ctx.probReset(hit.x,hit.z,hdir,!!hdir.vehicle,{seen:false,newEpoch:true,speed:hdir.speed||0})
     ctx.requestBackup('Merkmale erkannt')
     if(ctx.wanted===0&&!ctx.policeCase.missing)ctx.addWanted(1,'Täter erkannt')
     ctx.msg(hit.kind==='outfit'?'Täter am Outfit erkannt!':hit.kind==='car'?'Fluchtfahrzeug erkannt!':'Täter am Gesicht erkannt!')
    }
   }
   const d=ctx.policeDriveTo(u,dt,tx,tz,3.2,1.9)
   const footTarget=csLocal&&!ctx.driving&&dist<24&&ctx.policeSeen
   const blockedNear=d<9&&Math.hypot(c.vx,c.vz)<1.5
   if((footTarget||(!u.cordon&&blockedNear)||u.stuck>3.5)&&alive.length){
    for(const o of alive)ctx.exitOfficer(o)
    u.mode='foot'
   }
   if(csLocal&&!ctx.driving&&!ctx.bustedState&&csWanted>=1&&dist<3.4&&Math.hypot(c.vx,c.vz)<2.6){ctx.busted('arrest');return}
   if(csLocal&&csWanted>=3&&!ctx.bustedState&&alive.length){
    const shooter=alive[0]
    shooter.copFire-=dt
    if(shooter.copFire<=0&&dist<28&&ctx.policeLOS(c,ctx.p.x,ctx.p.z)){
     const from=shooter.body.localToWorld(V(0,1.35,-.5))
     ctx.officerShoot(shooter,from,dist)
    }
   }
  }else if(u.mode==='car'&&c.disabled){
   u.mode='foot'
  }
 }
 if(ctx.policeCase.missing&&!ctx.bustedState&&ctx.driving&&ctx.driving.missing&&Math.hypot(ctx.driving.vx||0,ctx.driving.vz||0)<2){
  for(const o of ctx.cops){if(o.copState!=='foot'||o.down||o.dead)continue;const q=o.body.position;if(Math.hypot(ctx.p.x-q.x,ctx.p.z-q.z)<4){ctx.busted('arrest');break}}
 }
 ctx.policeCleanupTick(hasCase)
 ctx.policeBlockadesTick(dt)
 ctx.sirenAudio()
}
  Object.defineProperties(ctx, {
    "policeTick": { configurable: true, enumerable: true, get: () => policeTick, set: v => { policeTick = v } },
  })
}
