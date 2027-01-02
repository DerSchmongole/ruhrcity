// npcs: aus dem frueheren Monolith extrahiert. Spielzustand kommt ueber ctx.
import { pick, rnd } from '../core/rng.js'
import { T, V, PI } from '../render/core.js'

export function install(ctx) {

const NPC_POIS=[]

const people=[]
const NPC_FIRST=['Kevin','Maik','Sven','Dennis','Marco','Tobias','Yusuf','Mehmet','Luca','Jonas','Timo','Erik','Dirk','Uwe','Bernd','Holger','Kai','Jan','Murat','Ali','Hakan','Andre','Pascal','Marek','Piotr','Oleg','Viktor','Rene','Thorsten','Emre','Leandro','Finn','Bastian','Cem','Ivan','Lars','Nico','Ralf','Jens','Milan']
const NPC_LAST=['Kowalski','Nowak','Schmidt','Müller','Yilmaz','Demir','Kaya','Schneider','Fischer','Weber','Meyer','Wagner','Becker','Hoffmann','Koch','Richter','Klein','Wolf','Neumann','Schwarz','Zimmermann','Braun','Krüger','Hartmann','Lange','Werner','Krause','Meier','Lehmann','Köhler','Öztürk','Cakir','Petrov','Novak','Schulz','König','Walter','Mayer','Huber','Kaiser']
function npcNewName(){return pick(NPC_FIRST)+' '+pick(NPC_LAST)}
function spawn(o){
 if(o.netDoll)return
 if(!o.name)o.name=npcNewName()
 o.dropped=false;o.crash=null
 o.calling=null;if(o.callPhone)o.callPhone.visible=false;if(o.callIcon)o.callIcon.visible=false
 o.down=0;o.panic=0;o.body.visible=true
 if(o.msUse&&typeof ctx.MISSIONS!=='undefined'&&!ctx.MISSIONS.offers.some(f=>f.target===o)&&!ctx.MISSIONS.active.some(m=>m.target===o))o.msUse=false
 o.rig.rotation.set(0,0,0);o.rig.position.set(0,0,0);o.torso.rotation.set(0,0,0);o.head.rotation.set(0,0,0)
 if(o.severed){
  for(const limb of ['armL','armR','legL','legR']){
   if(!o.severed[limb])continue
   const i=(limb==='armR'||limb==='legR')?1:0,isArm=limb[0]==='a'
   const obj=isArm?o.arms[i]:o.legs[i].leg,home=o.limbHome&&o.limbHome[limb]
   if(home){home.parent.add(obj);obj.position.copy(home.pos);obj.quaternion.copy(home.quat)}
   for(let gi=ctx.gibs.length-1;gi>=0;gi--)if(ctx.gibs[gi].obj===obj)ctx.gibs.splice(gi,1)
   obj.scale.set(1,1,1);obj.rotation.set(0,0,0)
   if(isArm)o.forearms[i].rotation.set(0,0,0)
   else{o.legs[i].shin.rotation.set(0,0,0);o.legs[i].foot.rotation.set(0,0,0)}
  }
 }
 if(o.stumps){for(const st of o.stumps)if(st.mesh.parent)st.mesh.parent.remove(st.mesh);o.stumps=[]}
 o.limbs=ctx.freshLimbs();o.limbHits=ctx.freshLimbHits();o.severed=ctx.freshSevered();o.limbKill=null;o.torsoKill=0;o.dead=null
 o.wounds=0;o.bleed=0;o.bloodTimer=0;o.pain=0;o.twitch=0;o.crawl=null;o.firePose=0;o.fireTimer=0;o.screamTimer=0
 ctx.stopBurn(o)
 let rcx=pick(ctx.BLOCK_CENTERS),rcz=pick(ctx.BLOCK_CENTERS),rg=0
 while(!pedBlockAllowed(rcx,rcz)&&rg++<80){rcx=pick(ctx.BLOCK_CENTERS);rcz=pick(ctx.BLOCK_CENTERS)}
 rcx=pick(ctx.BLOCK_CENTERS);rcz=pick(ctx.BLOCK_CENTERS)
 if(!pedBlockAllowed(rcx,rcz))[rcx,rcz]=safePedBlock(rcx,rcz)
 o.cx=rcx;o.cz=rcz
 o.t=rnd()*8;o.sign=rnd()>.5?1:-1;o.speed=.9+rnd()*.55;o.radius=12.57+rnd()*.35
 if(o.route){
  const [rx,rz]=o.route
  const [ax,az]=safePedBlock(rx,rz);o.cx=ax;o.cz=az;o.radius=12.57+rnd()*.32;o.route=null
 }
 o.body.scale.setScalar(.91+.115*rnd())
 o.fight=null;o.guardT=0;o.boxHp=100;o.hitByPlayerT=-99;o.walkTo=null;o.walkT=0;o.insideShop=null;o.exitPath=null;o.exitWait=0
 o.reportedCorpse=false;o._corpseCallT=-99;o.inVehicle=false
 placeNpcInside(o)
 if(!o.carTask&&!o.isCop)ctx.npcAssignWeapon(o)
}
function routePointAt(o,t){
 t=((t%8)+8)%8
 let j=Math.floor(t/2),f=t-j*2-1,r=o.radius
 let x=[f,1,-f,-1][j]*r+o.cx,z=[-1,f,1,-f][j]*r+o.cz
 if(o.cx===19&&o.cz===19&&j===3){
  let edge=ctx.smooth((4.2-Math.abs(z-11.7))/1.8)
  x=T.MathUtils.lerp(x,5.35+(o.radius-12.57)*.75,edge)
 }
 return [x,z]
}
function chooseNpcShop(o){
 let pool=ctx.shops.filter(b=>b!==ctx.playerInsideShop)
 if(!pool.length)pool=ctx.shops
 let pref=null
 if(o.prefBlock){const pp=pool.filter(b=>Math.hypot(b.X-o.prefBlock[0],b.Z-o.prefBlock[1])<24);if(pp.length)pref=pp}
 if(!pref&&o.route){const rr=pool.filter(b=>Math.hypot(b.X-o.route[0],b.Z-o.route[1])<32);if(rr.length)pref=rr}
 if(!pref&&o.nearSpawn){const near=pool.filter(b=>{const d=Math.hypot(b.X-ctx.p.x,b.Z-ctx.p.z);return d>8&&d<31});if(near.length)pref=near}
 if(!pref)pref=pool
 return pref[Math.floor(rnd()*pref.length)]
}
function placeNpcInside(o){
 const b=chooseNpcShop(o),tpl=ctx.interiorTemplates[b.type]
 const sp=tpl.spawns[Math.floor(rnd()*tpl.spawns.length)]
 const wx=b.X+sp[0]*b.sx,wz=b.Z+sp[1]*b.sz
 o.insideShop=b;o.exitWait=.3+rnd()*2.9
 o.exitDoor=b.doors[rnd()<.5?0:1]
 o.exitPath=[[b.X,b.Z],[o.exitDoor.x-o.exitDoor.nx*1.15,o.exitDoor.z-o.exitDoor.nz*1.15],[o.exitDoor.x+o.exitDoor.nx*.95,o.exitDoor.z+o.exitDoor.nz*.95]]
 o.exitI=0;o.walkTo=null;o.walkT=0
 o.body.position.set(wx,ctx.ground(wx,wz),wz)
 if(!o.route&&!o.prefBlock){
  const bx=ctx.BLOCK_CENTERS.reduce((a,c)=>Math.abs(c-b.X)<Math.abs(a-b.X)?c:a,ctx.BLOCK_CENTERS[0])
  const bz=ctx.BLOCK_CENTERS.reduce((a,c)=>Math.abs(c-b.Z)<Math.abs(a-b.Z)?c:a,ctx.BLOCK_CENTERS[0])
  o.cx=bx;o.cz=bz;o.radius=12.57+rnd()*.38;o.t=rnd()*8;o.sign=rnd()>.5?1:-1;o.speed=.9+rnd()*.55
  if(!pedBlockAllowed(bx,bz)){[o.cx,o.cz]=safePedBlock(bx,bz)}
 }
 o.nearSpawn=false;o.prefBlock=null
}
function startNpcFight(o){
 if(o.isCop||o.down||o.burning||o.crash||o.crawl)return
 if(o.netDoll){ctx.mpSendAct({a:'fight',id:o.netId});return}
 if(ctx.mpAct&&ctx.mpAct.r&&ctx.mpAct.g&&ctx.mpAct.g.conn&&ctx.mpAct.g.conn.open)o.mpFoe={id:ctx.mpAct.r.id,conn:ctx.mpAct.g.conn}
 if(o.calling)ctx.endCall(o,false)
 o.panic=0
 if(!o.fight)o.fight={t:0,cd:.28+rnd()*.35,blocking:0,blockT:.3+rnd()*.4,wind:0,side:Math.floor(rnd()*2),hit:false,stun:0,threatT:0,strafe:rnd()<.5?1:-1,moves:0,patience:7.8+rnd()*2.2}
}
function nearestRouteT(o,x,z){
 let bestT=0,bd=1e9
 const c={cx:o.cx,cz:o.cz,radius:o.radius}
 for(let k=0;k<64;k++){const t=k/64*8;const [rx,rz]=routePointAt(c,t);const dd=(rx-x)**2+(rz-z)**2;if(dd<bd){bd=dd;bestT=t}}
 return bestT
}
function endNpcFight(o){
 o.fight=null;o.mpFoe=null
 o.rig.rotation.set(0,0,0);o.rig.position.set(0,0,0);o.torso.rotation.set(0,0,0);o.head.rotation.set(0,0,0)
 if(o.insideShop&&o.exitPath)return
 const q=o.body.position
 const bx=ctx.BLOCK_CENTERS.reduce((a,c)=>Math.abs(c-q.x)<Math.abs(a-q.x)?c:a,ctx.BLOCK_CENTERS[0])
 const bz=ctx.BLOCK_CENTERS.reduce((a,c)=>Math.abs(c-q.z)<Math.abs(a-q.z)?c:a,ctx.BLOCK_CENTERS[0])
 o.cx=bx;o.cz=bz;o.radius=12.57+rnd()*.3;o.speed=.9+rnd()*.55;o.sign=rnd()>.5?1:-1
 o.t=nearestRouteT(o,q.x,q.z);o.route=null;o.prefBlock=null
 const [rx,rz]=routePointAt(o,o.t)
 o.walkTo=[rx,rz];o.walkT=0
}
function npcTakePunch(o,dmg,arm,fx,fz){
 if(o.down||o.burning||o.crash)return
 if(o.netDoll){
  let fl=Math.hypot(fx,fz);if(fl<.01){const q=o.body.position;fx=(q.x-ctx.p.x)||.01;fz=q.z-ctx.p.z;fl=Math.hypot(fx,fz)||1}
  ctx.mpSendAct({a:'punch',id:o.netId,dmg:Math.max(1,Math.round(dmg)),arm:arm?1:0,fx:+(fx/fl).toFixed(2),fz:+(fz/fl).toFixed(2)})
  ctx.hit=ctx.time;ctx.burst(V(o.body.position.x,1.25,o.body.position.z),V(0,.5,0),.25,.04,0xffffff,'spark');ctx.beep(105,.07)
  return
 }
 const q=o.body.position
 let fl=Math.hypot(fx,fz);if(fl<.01){fx=(q.x-ctx.p.x)||.01;fz=q.z-ctx.p.z;fl=Math.hypot(fx,fz)||1}
 fx/=fl;fz/=fl
 if(o.isCop){
  if(o.copState==='car')return
  ctx.hit=ctx.time;o.hitByPlayerT=ctx.time
  if(!ctx.policeCase.profile)ctx.policeCase.profile=ctx.makeProfile()
  const pr=ctx.policeCase.profile
  ctx.learnOutfit(pr,ctx.playerLook(),true);ctx.learnTraits(pr,true)
  if(ctx.driving&&!ctx.driving.police&&!ctx.driving.tow)ctx.learnCar(pr,ctx.driving)
  ctx.alertPolice(1,'Beamter angegriffen',q.x,q.z)
  ctx.requestBackup('Beamter in Not')
  o.pain=.9;o.boxHp=(o.boxHp??100)-dmg
  if(!o.copFight)o.copFight={t:0,cd:.2+rnd()*.25,wind:0,stun:.32}
  else{o.copFight.t=0;o.copFight.stun=.3;o.copFight.wind=0;o.copFight.cd=Math.max(o.copFight.cd,.24)}
  ctx.burst(V(q.x,1.25,q.z),V(fx*.8,.35,fz*.8),.3,.045,0xa30a12,'blood');ctx.addBlood(q.x,q.z,.25);ctx.beep(105,.07)
  const sep=ctx.separate(q.x+fx*.28,q.z+fz*.28,.34,1.7);q.x=sep[0];q.z=sep[1];q.y=ctx.ground(q.x,q.z)
  if(o.boxHp<=0){
   o.copFight=null;ctx.knockOutPerson(o);ctx.bloodSpray(V(q.x,1.2,q.z),V(fx*.4,.5,fz*.4),1.1)
   ctx.msg('Beamter niedergestreckt');ctx.burst(V(q.x,1.2,q.z),V(0,.6,0),.4,.06,0xffffff,'spark');ctx.beep(95,.16)
  }
  return
 }
 o.mpFoe=(ctx.mpAct&&ctx.mpAct.r&&ctx.mpAct.g&&ctx.mpAct.g.conn&&ctx.mpAct.g.conn.open)?{id:ctx.mpAct.r.id,conn:ctx.mpAct.g.conn}:null
 const wasFight=!!o.fight
 if(!o.fight)startNpcFight(o)
 if(o.calling)ctx.endCall(o,false)
 const f=o.fight
 if(!f)return
 if(f.blocking>0&&f.wind<=0){
  f.blocking=Math.max(f.blocking,.16);f.cd=Math.min(f.cd,.2);f.stun=Math.max(f.stun,.05)
  ctx.beep(245,.06);ctx.beep(180,.07,.02)
  ctx.burst(V(q.x-fx*.2,1.32,q.z-fz*.2),V(-fx*.6,.4,-fz*.6),.2,.035,0xffe0a0,'spark')
  o.pain=.2;return
 }
 o.hitByPlayerT=ctx.time;o.boxHp=(o.boxHp??100)-dmg;o.pain=.9;o.panic=0
 f.threatT=0;f.stun=.24+rnd()*.12
 ctx.burst(V(q.x,1.25,q.z),V(fx*.8,.35,fz*.8),.3,.045,0xa30a12,'blood');ctx.addBlood(q.x,q.z,.25);ctx.scream(280+rnd()*80,.18);ctx.beep(105,.07)
 const sep=ctx.separate(q.x+fx*.28,q.z+fz*.28,.34,1.7);q.x=sep[0];q.z=sep[1];q.y=ctx.ground(q.x,q.z)
 if(!wasFight)ctx.reportCrime(1,'Schlägerei',q.x,q.z)
 if(o.boxHp<=0){o.fight=null;ctx.knockOutPerson(o);ctx.bloodSpray(V(q.x,1.2,q.z),V(fx*.4,.5,fz*.4),1.1);ctx.msg('Passant K.o.!');ctx.beep(92,.14)}
}
function updateNpcFight(o,dt){
 const f=o.fight,q=o.body.position
 const foe=o.mpFoe&&o.mpFoe.conn&&o.mpFoe.conn.open&&ctx.mpRemotes.get(o.mpFoe.id)?o.mpFoe:null
 if(o.mpFoe&&!foe)o.mpFoe=null
 f.t+=dt
 let ax=ctx.p.x,az=ctx.p.z
 if(foe){const rr=ctx.mpRemotes.get(foe.id);ax=rr.x;az=rr.z}
 const dx=ax-q.x,dz=az-q.z,d=Math.hypot(dx,dz)||.001
 if(!foe&&ctx.driving){endNpcFight(o);o.panic=5;return}
 if(!foe&&!ctx.fistsMode&&ctx.active===0&&!ctx.using&&d<8.5&&ctx.time-(o.hitByPlayerT||-99)>1.2){endNpcFight(o);o.panic=6.5;ctx.reportCrime(1,'Bedrohung mit Waffe',ctx.p.x,ctx.p.z);return}
 if(((foe||ctx.fistsMode)&&d<3.2)||ctx.time-(o.hitByPlayerT||-99)<1.2)f.threatT=0;else f.threatT+=dt
 if(d>12||f.threatT>(f.patience||8.5)){endNpcFight(o);return}
 o.body.rotation.y=Math.atan2(-dx,-dz)
 f.stun=Math.max(0,f.stun-dt);f.blocking=Math.max(0,f.blocking-dt);f.blockT-=dt;f.cd-=dt
 f.gunCd=(f.gunCd??1.5)-dt
 if(o.weapon==='gun'&&f.gunCd<=0&&!(!foe&&ctx.driving)&&d>2.1&&d<12&&f.stun<=0&&f.wind<=0){
  f.gunCd=1.5+rnd()*.85
  const fwdx=-Math.sin(o.body.rotation.y),fwdz=-Math.cos(o.body.rotation.y)
  const los=ctx.losClear(q.x,1.45,q.z,ax,1.25,az,.05,null)
  if(los&&(dx*fwdx+dz*fwdz)/d>.4){
   ctx.beep(190,.08);ctx.burst(V(q.x+fwdx*.5,1.38,q.z+fwdz*.5),V(fwdx*.4,0,fwdz*.4),.12,.04,0xffd27a,'spark')
   if(rnd()<.55){
    if(foe){ctx.mpFoeHurt(foe,5+rnd()*5);ctx.burst(V(ax,1.2,az),V((rnd()-.5)*1.2,.4,(rnd()-.5)*1.2),.25,.04,0xa30a12,'blood')}
    else{ctx.damagePlayer(5+rnd()*5,'generic');ctx.burst(V(ctx.p.x,1.2,ctx.p.z),V((rnd()-.5)*1.2,.4,(rnd()-.5)*1.2),.25,.04,0xa30a12,'blood')}
   }
   if(foe)ctx.mpFoeSend(foe,{t:'actback',a:'crime',points:2,reason:'Schusswaffe',x:+q.x.toFixed(1),z:+q.z.toFixed(1)})
   else ctx.reportCrime(2,'Schusswaffe',q.x,q.z)
  }
 }
 if(!foe&&ctx.playerPunch&&!ctx.playerPunch.hit&&d<2.6&&f.blockT<=0&&f.wind<=0){
  if(rnd()<.28){f.blocking=.46;f.blockT=1.0+rnd()*.5}else f.blockT=.32
 }
 const guard=f.blocking>0
 let mx=0,mz=0
 const want=1.32,st=Math.sin(ctx.time*1.8+f.t*.9+(o.phase||0))*f.strafe
 if(f.stun<=0&&f.wind<=0){if(d>want+.12){mx+=dx/d;mz+=dz/d}else if(d<.95){mx-=dx/d;mz-=dz/d}}
 mx+=-dz/d*st*.36;mz+=dx/d*st*.36
 const ml=Math.hypot(mx,mz)
 if(ml>.05&&f.stun<=0){
  const spd=(f.wind>0?.42:1.72)*dt
  const sep=ctx.separate(q.x+mx/ml*spd,q.z+mz/ml*spd,.34,1.6)
  q.x=sep[0];q.z=sep[1];q.y=ctx.ground(q.x,q.z)
 }
 if(f.wind>0){
  f.wind-=dt
  if(f.wind<=0&&!f.hit){
   f.hit=true
   const nd=Math.hypot(ax-q.x,az-q.z),fwdx=-Math.sin(o.body.rotation.y),fwdz=-Math.cos(o.body.rotation.y)
   const tx=ax-q.x,tz=az-q.z,tl=Math.hypot(tx,tz)||1
   if(nd<1.9&&(tx*fwdx+tz*fwdz)/tl>.35){
    if(foe){
     ctx.mpFoeHurt(foe,o.weapon==='knife'?11+rnd()*6:o.weapon==='gun'?7+rnd()*4:6+rnd()*6);ctx.beep(112,.08)
     ctx.burst(V(ax,1.2,az),V((rnd()-.5)*1.4,.5,(rnd()-.5)*1.4),.25,.04,0xa30a12,'blood')
    }else if(ctx.playerBlocking&&ctx.fistsMode&&!ctx.driving){
     f.stun=.26;f.cd=Math.max(f.cd,.42);ctx.beep(235,.06);ctx.shake=Math.max(ctx.shake,.14)
     ctx.burst(V(ctx.p.x-fwdx*.15,1.32,ctx.p.z-fwdz*.15),V(-fwdx*.5,.3,-fwdz*.5),.2,.035,0xffd890,'spark')
    }else{
     ctx.damagePlayer(o.weapon==='knife'?11+rnd()*6:o.weapon==='gun'?7+rnd()*4:6+rnd()*6,'generic');ctx.shake=Math.max(ctx.shake,.3);ctx.beep(112,.08);ctx.breath(.01,.09,true)
     ctx.burst(V(ctx.p.x,1.2,ctx.p.z),V((rnd()-.5)*1.4,.5,(rnd()-.5)*1.4),.25,.04,0xa30a12,'blood')
    }
   }
   f.cd=.78+rnd()*.55;f.stun=Math.max(f.stun,.12)
  }
 }else if(f.cd<=0&&f.stun<=0&&d<1.8&&!guard){
  f.wind=(o.weapon==='knife'?.25:.34)+rnd()*.12;f.hit=false;f.side=f.side?0:1;f.moves++
 }
 ctx.pedestrianStride(o,0,dt)
 o.rig.rotation.set(0,0,0)
 o.torso.rotation.set(.07,.15*f.strafe*Math.sin(f.t*2.1),.03*Math.sin(f.t*3))
 o.head.rotation.set(-.05,0,0)
 for(let i=0;i<2;i++){
  if(o.severed&&o.severed[i?'armR':'armL'])continue
  const side=i?1:-1
  let ax=1.08+.05*Math.sin(f.t*5+i),az=side*.34,fx=1.72
  if(guard){ax=1.32;fx=1.42;az=side*.14}
  if(f.stun>0){ax=.82;fx=1.25;az=side*.52}
  if(f.wind>0){
   const k=1-f.wind/.46
   if(f.side===i){if(k<.35){ax=.55;fx=2.1;az=side*.18}else{ax=1.94;fx=.14;az=side*.04}}
   else{ax=1.16;fx=1.55;az=side*.24}
  }
  o.arms[i].rotation.set(ax,0,az);o.forearms[i].rotation.set(fx,0,0)
 }
}
function applyLimbPose(o){
 const L=o.limbs;if(!L)return
 const tw=o.twitch||0
 for(let i=0;i<2;i++){
  if(!(i?L.armR:L.armL))continue
  if(o.severed&&o.severed[i?'armR':'armL'])continue
  const s=i?1:-1,j=(Math.sin(ctx.time*31+i*2)+Math.sin(ctx.time*17.3+i)*.6)*(.35+tw)
  o.arms[i].rotation.x=.09+j*.34
  o.arms[i].rotation.z=s*(.16+j*.12)
  o.forearms[i].rotation.x=.16+j*.3
 }
 if(tw>0){
  const j=Math.sin(ctx.time*47+o.phase)*tw
  o.torso.rotation.z+=j*.1;o.head.rotation.x+=Math.sin(ctx.time*39+o.phase)*tw*.09
  o.rig.position.x=Math.sin(ctx.time*43+o.phase)*tw*.02
 }
}
function patrol(o,dt){
 if(o.inVehicle){if(o.body)o.body.visible=false;return}
 if(o.carTask){npcCarTaskTick(o,dt);return}
 if(o.isCop){
  if(o.crash){ctx.updateFallen(o,dt);return}
  if(o.down){o.down+=dt;if(o.bleed>0)ctx.bleedTick(o,dt);let f=Math.min(1,o.down*2.15);o.rig.rotation.x=-f*f*PI*.5;o.rig.rotation.z=0;o.rig.position.y=.21*f;o.rig.position.z=0;if(o.weaponGroup)o.weaponGroup.visible=false;if(o.down>ctx.CORPSE_RESET)ctx.removeOfficer(o)}
  return
 }
 if(o.crash){ctx.updateFallen(o,dt);return}
 if(o.down){
 o.down+=dt
 if(o.bleed>0)ctx.bleedTick(o,dt)
 let f=Math.min(1,o.down*2.15)
 o.rig.rotation.x=-f*f*PI*.5;o.rig.rotation.z=0;o.rig.position.y=.21*f;o.rig.position.z=0
 if(o.weaponGroup)o.weaponGroup.visible=false
 const lim=o.dead?ctx.CORPSE_RESET:7
 if(o.down>lim){o.nearSpawn=true;o.route=null;o.prefBlock=null;spawn(o);patrol(o,0)}
 return
 }
 if(o.weaponGroup)o.weaponGroup.visible=!!o.weapon&&!o.insideShop&&!o.calling
 o.pain=Math.max(0,(o.pain||0)-dt);o.twitch=Math.max(0,(o.twitch||0)-dt*1.15)
 if(o.burning){ctx.updateBurning(o,dt);return}
 if(o.crawl){ctx.updateCrawl(o,dt);return}
 ctx.bleedTick(o,dt)
 if(o.fight){updateNpcFight(o,dt);return}
 if(ctx.fistsMode&&!ctx.driving&&!o.calling&&!o.insideShop&&!ctx.playerInsideShop&&o.panic<=0){
  const q=o.body.position
  if(Math.hypot(ctx.p.x-q.x,ctx.p.z-q.z)<2.45){o.guardT=(o.guardT||0)+dt;if(o.guardT>.42){o.guardT=0;startNpcFight(o)}}
  else o.guardT=0
 }else o.guardT=0
 o.panic=Math.max(0,o.panic-dt)
 if(o.calling){
  const q=o.body.position,dx=ctx.p.x-q.x,dz=ctx.p.z-q.z
  o.body.rotation.y=Math.atan2(-dx,-dz)
  o.rig.position.y=0;o.torso.rotation.set(0,0,0);o.head.rotation.set(0,0,0)
  o.arms[1].rotation.set(1.15,0,-.85);o.forearms[1].rotation.set(2.15,0,0)
  o.arms[0].rotation.set(0,0,0);o.forearms[0].rotation.set(0,0,0)
  for(const {leg,shin,foot} of o.legs){leg.rotation.set(0,0,0);shin.rotation.set(0,0,0);foot.rotation.set(0,0,0)}
  return
 }
 if(o.insideShop&&o.exitPath){
  const q=o.body.position
  if(o.exitWait>0){
   o.exitWait-=dt;o.rig.position.y=0
   o.body.rotation.y=Math.atan2(-(o.exitPath[0][0]-q.x),-(o.exitPath[0][1]-q.z))
   ctx.pedestrianStride(o,0,dt);return
  }
  const [tx,tz]=o.exitPath[o.exitI],dx=tx-q.x,dz=tz-q.z,d=Math.hypot(dx,dz)
  if(d<.32){
   o.exitI++
   if(o.exitI>=o.exitPath.length){
    o.insideShop=null;o.exitPath=null
    o.t=nearestRouteT(o,q.x,q.z)
    const rp=routePointAt(o,o.t);o.walkTo=[rp[0],rp[1]];o.walkT=0
   }
   return
  }
  const sp=Math.min(d,(o.panic?3.3:2.15)*dt),sep=ctx.separate(q.x+dx/d*sp,q.z+dz/d*sp,.34,2.1)
  q.x=sep[0];q.z=sep[1];q.y=ctx.ground(q.x,q.z);o.body.rotation.y=Math.atan2(-dx,-dz)
  ctx.pedestrianStride(o,o.panic?3.3:2.15,dt);return
 }
 if(o.walkTo){
  const q=o.body.position,[tx,tz]=o.walkTo,dx=tx-q.x,dz=tz-q.z,d=Math.hypot(dx,dz)
  o.walkT=(o.walkT||0)+dt
  if(d<.5||o.walkT>7){o.walkTo=null;if(o.walkT>7){q.x=tx;q.z=tz;q.y=ctx.ground(q.x,q.z)}}
  else{
   const sp=Math.min(d,2.5*dt),sep=ctx.separate(q.x+dx/d*sp,q.z+dz/d*sp,.34,2.1)
   q.x=sep[0];q.z=sep[1];q.y=ctx.ground(q.x,q.z);o.body.rotation.y=Math.atan2(-dx,-dz)
   ctx.pedestrianStride(o,2.5,dt);return
  }
 }
 let speed=o.panic?4.1:o.speed
 o.t=(o.t+dt*speed/o.radius*o.sign+8)%8
 let j=Math.floor(o.t/2),f=o.t-j*2-1,r=o.radius
 let x=[f,1,-f,-1][j]*r+o.cx,z=[-1,f,1,-f][j]*r+o.cz
 if(o.cx===19&&o.cz===19&&j===3){
  let edge=ctx.smooth((4.2-Math.abs(z-11.7))/1.8)
  x=T.MathUtils.lerp(x,5.35+(o.radius-12.57)*.75,edge)
 }
 o.body.position.set(x,ctx.ground(x,z),z)
 o.body.rotation.y=[-PI/2,PI,PI/2,0][j]+(o.sign<0?PI:0)
 ctx.pedestrianStride(o,speed,dt)
 applyLimbPose(o)
}
function pedBlockAllowed(cx,cz){
 return !(cx===ctx.STATION.x&&cz===ctx.STATION.z)&&!(cx===ctx.SUPERMARKET.x&&cz===ctx.SUPERMARKET.z)&&!(cx===ctx.WORKSHOP.x&&cz===ctx.WORKSHOP.z)
}
function safePedBlock(cx,cz){
 if(pedBlockAllowed(cx,cz))return [cx,cz]
 let best=null,bd=1e9
 for(const ax of ctx.BLOCK_CENTERS)for(const az of ctx.BLOCK_CENTERS){
  if(!pedBlockAllowed(ax,az))continue
  const d=Math.hypot(ax-cx,az-cz);if(d<bd){bd=d;best=[ax,az]}
 }
 return best||[-133,-133]
}
const crossings=[]
{
 let ci=0
 for(const ix of [-114,-76,-38,0,38,76,114])for(const iz of [-114,-76,-38,0,38,76,114]){
  const opts=[[ix-19,iz-19],[ix+19,iz-19],[ix-19,iz+19],[ix+19,iz+19]].filter(([a,b])=>ctx.BLOCK_CENTERS.includes(a)&&ctx.BLOCK_CENTERS.includes(b)&&pedBlockAllowed(a,b))
  if(!opts.length)continue
  crossings.push(opts[ci%opts.length]);ci++
 }
}
const LOOP_PEDS=25
for(let i=0;i<LOOP_PEDS+crossings.length;i++){
 let o=ctx.pedestrian();o.route=crossings[i-LOOP_PEDS]
 if(i<5){if(!pedBlockAllowed(i<3?19:-19,i===2?-19:19))o.prefBlock=[57,57];else o.prefBlock=[i<3?19:-19,i===2?-19:19]}
 spawn(o)
 if(i>=LOOP_PEDS&&i<LOOP_PEDS+3){o.t=[5.55,3.54,.59][i-LOOP_PEDS];o.sign=i===LOOP_PEDS?-1:1}
 if(i<5){let px=i<3?19:-19,pz=i===2?-19:19;if(!pedBlockAllowed(px,pz)){px=57;pz=57}[o.cx,o.cz]=[px,pz];o.radius=12.57;o.t=[7.8,7.13,6.72,2.84,2.25][i];o.sign=i%2?1:-1}
 people.push(o)
}
function npcInitPois(){
 if(ctx.NPC_POIS.length)return
 for(const q of [
  {name:'Supermarkt',x:ctx.SUPERMARKET.x,z:ctx.SUPERMARKET.z,kind:'super'},
  {name:'Werkstatt',x:ctx.WORKSHOP.x,z:ctx.WORKSHOP.z,kind:'werkstatt'},
  {name:'KFC',x:13,z:13,kind:'shop'},
  {name:'Polizeiwache',x:ctx.STATION.x,z:ctx.STATION.z,kind:'station'}])ctx.NPC_POIS.push(q)
 let added=0
 for(const b of ctx.shops){if(b.type==='barber'&&added<3){ctx.NPC_POIS.push({name:b.shopName||'Kleidershop',x:b.X,z:b.Z,kind:'shop'});added++}}
 const step=Math.max(1,Math.floor(ctx.shops.length/8))
 for(let i=0;i<ctx.shops.length;i+=step){const b=ctx.shops[i];if(b.type==='barber')continue;ctx.NPC_POIS.push({name:b.shopName||'Laden',x:b.X,z:b.Z,kind:'shop'})}
}
function npcGoalCandidates(poi){
 if(!ctx.TRAFFIC)return []
 const list=[]
 for(const nd of ctx.TRAFFIC.nodes){
  const dd=Math.hypot(nd.x-poi.x,nd.z-poi.z)
  if(dd<50)list.push([dd,nd])
 }
 list.sort((a,b)=>a[0]-b[0])
 const out=[],seen=new Set()
 for(const [dd,nd] of list.slice(0,6)){
  for(const e of nd.edges){
   const hwE=Math.min(nd.hw||4,e.to.hw||4)
   if((e.to.hw||4)<3||hwE<3)continue
   const len=Math.min(12.4,hwE+8.4),off=Math.min(2.3,Math.max(.8,hwE-.75))
   const x=nd.x+e.dx*len-e.dz*off,z=nd.z+e.dz*len+e.dx*off
   const key=x.toFixed(1)+','+z.toFixed(1)
   if(seen.has(key))continue
   seen.add(key)
   out.push({x,z,node:nd,ex:e.dx,ez:e.dz,poiDist:Math.hypot(x-poi.x,z-poi.z)})
  }
 }
 out.sort((a,b)=>a.poiDist-b.poiDist)
 return out
}
function npcGoalPoint(poi){
 const cands=npcGoalCandidates(poi)
 if(cands.length){const best=cands[0];best.name=poi.name;best.kind=poi.kind;best.poi=poi;return best}
 const n=ctx.nearestTrafficNode(poi.x,poi.z)
 if(!n)return null
 return {x:n.x,z:n.z,node:n,ex:0,ez:1,name:poi.name,kind:poi.kind,poi}
}
function trafficNearJunction(x,z,pad=3.5){
 if(!ctx.TRAFFIC)return false
 for(const n of ctx.TRAFFIC.nodes){
  const r=(n.hw||4)+pad
  if(Math.abs(x-n.x)<r&&Math.abs(z-n.z)<r)return true
 }
 return false
}
function npcPickGoal(u,forcePoi){
 const c=u.car
 npcInitPois()
 const pool=ctx.NPC_POIS.filter(q=>q!==forcePoi)
 const weights=q=>{
  let w=1
  if(q.kind==='werkstatt')w=(c.damage>0&&!u.repairedThisTrip)?5:.7
  if(q.kind==='super')w=1.4
  const using=ctx.npcCars.filter(o=>o!==u&&o.target&&o.target.poi===q).length
  if(using>=2)w*=.18;else if(using===1)w*=.7
  if(u.lastPoi===q)w*=.08
  const d=Math.hypot(q.x-c.x,q.z-c.z)
  if(d<32)w*=.25;else if(d>190)w*=.4
  const tx=npcGoalPoint(q)
  if(!tx||Math.hypot(tx.x-c.x,tx.z-c.z)<26)w*=.2
  return w
 }
 let poi=forcePoi
 if(!poi){
  let tot=0,acc=[]
  for(const q of pool){const w=Math.max(.001,weights(q));tot+=w;acc.push([q,tot])}
  if(!acc.length)return false
  let r=rnd()*tot,chosen=acc[acc.length-1][0]
  for(const [q,v] of acc)if(r<=v){chosen=q;break}
  poi=chosen
 }
 let tries=0,gp=null
 while(tries++<8&&poi){
  const cands=npcGoalCandidates(poi)
  for(const g of cands){
   if(Math.hypot(g.x-c.x,g.z-c.z)<26)continue
   // Anfahrt pruefen: nicht ueber die Zielkante von hinten kommen (vermeidet Wenden am Ziel).
   const path=ctx.trafficNodePath(c.x,c.z,g.x,g.z,c.angle)
   if(!path||!path.length)continue
   if(path.length>=2){
    const pn=path[path.length-2],gn=path[path.length-1]
    if(gn===g.node){
     const dl=Math.hypot(gn.x-pn.x,gn.z-pn.z)||1
     const dot=((gn.x-pn.x)/dl)*g.ex+((gn.z-pn.z)/dl)*g.ez
     if(dot<-.25)continue
    }
   }
   gp=g;break
  }
  if(gp)break
  if(tries>=8||forcePoi)break
  const alt=pool[Math.floor(rnd()*pool.length)];if(!alt)break;poi=alt
 }
 if(!gp){const n=ctx.nearestTrafficNode(c.x,c.z,c.angle);if(!n)return false;gp={x:n.x,z:n.z,node:n,ex:0,ez:1,name:'Stadtrunde',kind:'round',poi:null}}
 gp.name=poi?poi.name:'Stadtrunde';gp.kind=poi?poi.kind:'round';gp.poi=poi||null
 u.target=gp;u.goalInfo=gp;u.poiName=gp.name;u.lastPoi=gp.poi||null;u.node=gp.node
 u.tp=null;u.goal=null;u.tpI=0;u.pathT=0;u.replan=true;u.fixedTp=null;u.fixedIdx=0;u.custom=false;u.speedCap=0
 u.startT=ctx.time;u.age=0;u.stuck=0;u.rev=0;u.arrived=false;u.dwell=0;u._arcVT=0
 return true
}
let npcIdSeq=0
const NpcTakeovers={done:0,max:5,nextT:0}
function npcSyncCar(u,dt){
 const c=u.car;ctx.handleCarEvents(c)
 Object.assign(c.bounds,{x:c.x,z:c.z,angle:c.angle})
 const gy=ctx.ground(c.x,c.z)-.013
 c.y+=((gy)-(c.y||0))*(1-Math.exp(-dt*14))
 c.body.position.set(c.x,c.y,c.z);c.body.rotation.y=c.angle
 if(Math.abs(c.speed)>.004){c.roll+=c.speed*dt/((c.wheelD??.803)*.448);ctx.rollWheels(c)}
 c.loose=false
}
function npcHoldBrake(u,dt){
 // Wartender Wagen bleibt einfach stehen: kein eigener Physikschritt, kein Aufprall, keine Dellen.
 const c=u.car
 if(Math.hypot(c.vx||0,c.vz||0)>.02||Math.abs(c.yawRate||0)>.001){
  c.vx=0;c.vz=0;c.yawRate=0;c.speed=0;c.vRight=0;c.slip=0;c.steer=0;c.contact=false;c.loose=false
  npcSyncCar(u,dt)
 }
}
function npcTrySpawn(){
 const activeNpc=ctx.npcCars.reduce((n,u)=>n+(u.car&&!u.car.disabled?1:0),0)
 if(!ctx.TRAFFIC||activeNpc>=6||ctx.npcCars.length>=10)return false
 const nodes=ctx.TRAFFIC.nodes.filter(n=>n.edges&&n.edges.length&&n.hw>=3)
 if(!nodes.length)return false
 const pfx=-Math.sin(ctx.yaw),pfz=-Math.cos(ctx.yaw)
 for(let k=0;k<70;k++){
  const a=nodes[Math.floor(rnd()*nodes.length)],e=a.edges[Math.floor(rnd()*a.edges.length)]
  if(!e||(e.to.hw||0)<3)continue
  const t=13+rnd()*9,off=Math.min(2.3,Math.max(.8,(e.to.hw||4)-.75))
  const x=a.x+e.dx*t-e.dz*off,z=a.z+e.dz*t+e.dx*off
  if(Math.abs(x)>ctx.WORLD_LIM-4||Math.abs(z)>ctx.WORLD_LIM-4)continue
  if(!ctx.trafficOnRoad(x,z))continue
  const dxp=x-ctx.p.x,dzp=z-ctx.p.z,dp=Math.hypot(dxp,dzp)
  if(dp<50)continue
  // Nur weit draussen oder ausserhalb des Blickfelds auftauchen.
  if(dp<95&&(dxp*pfx+dzp*pfz)>-.15)continue
  if(ctx.cars.some(o=>Math.hypot(o.x-x,o.z-z)<14))continue
  if(people.some(o=>!o.inVehicle&&Math.hypot(o.body.position.x-x,o.body.position.z-z)<4))continue
   const ang=Math.atan2(-e.dx,-e.dz)
   const type=ctx.randomParkedCar(),dm=ctx.detailedCarData[type]
   if(ctx.trafficPoseBlocked(x,z,ang,dm?dm.width/2+.03:1.16,dm?dm.length/2+.03:2.16,null,.3))continue
   if(ctx.clearPath(V(x,1.0,z),V(e.dx,0,e.dz),16,1.25,null)<15.5)continue
   const c=ctx.car(x,z,0,type)

  if(!c)return false
  c.angle=ang;c.body.rotation.y=ang;Object.assign(c.bounds,{x,z,angle:ang})
  c.y=ctx.ground(x,z)-.013;c.body.position.y=c.y
  c.aiTraffic=true;c.npcMode=true;c.settled=false;c.loose=false;c.abandoned=false;c.restT=0;c.vx=c.vz=0;c.speed=0;c.yawRate=0;c.parked=false;c.ownerName=npcNewName()
  const driver=ctx.makeDriver(c.body,c.seat||{x:.34,y:.55,z:-.12})
  const u={id:++npcIdSeq,car:c,driver,tp:null,goal:null,tpI:0,pathT:0,fixedTp:null,fixedIdx:0,replan:true,target:null,goalInfo:null,node:null,startT:ctx.time,age:0,D:{...ctx.DRIVE,maxSteerAngle:1.08,halfWidth:Math.max(.62,c.bounds.w),halfLength:c.bounds.d,maxSpeed:9.2}}
  c.npcU=u;ctx.npcCars.push(u)
  npcPickGoal(u)
  return true
 }
 return false
}

function npcDriverPedDoor(bay,car){
 const fx=-Math.sin(bay.a),fz=-Math.cos(bay.a),rx=Math.cos(bay.a),rz=-Math.sin(bay.a)
 const base={x:bay.x+fx*(bay.d*.5+1.15)-rx*1.05,z:bay.z+fz*(bay.d*.5+1.15)-rz*1.05}
 for(const [df,dr] of [[2.3,-.5],[3.1,0],[2.0,.4],[-2.1,0]]){
  const sx=base.x+fx*df+rx*dr,sz=base.z+fz*df+rz*dr
  if(!ctx.blocked(sx,sz,.34))return {door:base,start:{x:sx,z:sz}}
 }
 return {door:base,start:{x:base.x+fx*2.4,z:base.z+fz*2.4}}
}
// Prueft, ob ein parkender Wagen kollisionsfrei aus seiner Parkluecke und auf die
// Strasse ausfahren kann (Strecke und Drehungen entlang des Ausparkpfads).
function npcBayExitOk(bay,car){
 if(!bay||!bay.pull||!bay.pull.length||!car||!car.bounds)return false
 const hw=car.bounds.w,hl=car.bounds.d
 let x=car.x,z=car.z,ang=car.angle||0
 if(ctx.trafficPoseBlocked(x,z,ang,hw,hl,car.bounds,.08))return false
 for(let i=0;i<bay.pull.length;i++){
  const q=bay.pull[i],dx=q.x-x,dz=q.z-z,len=Math.hypot(dx,dz)
  if(len<.05)continue
  const na=Math.atan2(-dx,-dz)
  let da=na-ang;da=Math.atan2(Math.sin(da),Math.cos(da))
  const ad=Math.abs(da)
  if(ad>.25){
   const n=Math.ceil(ad/.35)
   for(let k=1;k<n;k++)if(ctx.trafficPoseBlocked(x,z,ang+da*k/n,hw,hl,car.bounds,.08))return false
  }
  const steps=Math.max(1,Math.ceil(len/.55))
  for(let k=1;k<=steps;k++){
   const t=k/steps
   if(ctx.trafficPoseBlocked(x+dx*t,z+dz*t,na,hw,hl,car.bounds,.08))return false
  }
  x=q.x;z=q.z;ang=na
 }
 return true
}
function npcCreateDriverTask(bay){
 if(ctx.mpMode&&ctx.mpRole==='guest')return false
 if(!bay||!bay.occupied||bay.reserved||bay._task||bay._noExit)return false
 const car=bay.occupied
 if(car.aiTraffic||car.parked===false||car===ctx.driving)return false
 if(!npcBayExitOk(bay,car)){bay._noExit=true;return false}
 // Nur ein Ausparkvorgang je Hof/naher Umgebung gleichzeitig, damit sich zwei Wagen nicht im Hof begegnen.
 for(const q of people)if(q.carTask&&q.carTask.bay&&Math.hypot(q.carTask.bay.x-bay.x,q.carTask.bay.z-bay.z)<36)return false
 for(const u of ctx.npcCars)if(u.fixedTp&&u.car&&Math.hypot(u.car.x-bay.x,u.car.z-bay.z)<36)return false
 const o=ctx.pedestrian()
 o.name=car.ownerName||npcNewName()
 o.carTask={car,bay,stage:'walk',t:0,door:null}
 const route=npcDriverPedDoor(bay,car)
 o.carTask.door=route.door
 o.weapon=null;o.insideShop=null;o.exitPath=null;o.route=null;o.walkTo=null;o.prefBlock=null;o.route=null;o.nearSpawn=false
 o.body.scale.setScalar(.97+rnd()*.05)
 o.body.position.set(route.start.x,ctx.ground(route.start.x,route.start.z),route.start.z)
 o.body.visible=true
 o.body.rotation.y=Math.atan2(-(route.door.x-route.start.x),-(route.door.z-route.start.z))
 bay._task=true
 people.push(o)
 return true
}
function npcStartTakeover(count){
 let made=0
 const candidates=ctx.PARK_BAYS.filter(b=>b.occupied&&!b.occupied.aiTraffic&&!b.reserved&&!b._task&&!b._noExit&&b.pull&&b.pull.length)
 candidates.sort((a,b)=>((b.kind==='supermarkt'||b.kind==='werkstatt')?1:0)-((a.kind==='supermarkt'||a.kind==='werkstatt')?1:0)+(rnd()-.5))
 for(const b of candidates){
  if(made>=count||NpcTakeovers.done+made>=NpcTakeovers.max)break
  if(npcCreateDriverTask(b))made++
 }
 return made
}
function npcCarTaskTick(o,dt){
 const t=o.carTask;if(!t)return
 const c=t.car
 if(!c||!ctx.cars.includes(c)||c.aiTraffic||c===ctx.driving||!people.includes(o)){t.bay._task=false;o.carTask=null;o.walkTo=null;o.route=null;spawn(o);return}
 if(t.stage==='walk'){
  t.t+=dt
  const q=o.body.position,dx=t.door.x-q.x,dz=t.door.z-q.z,d=Math.hypot(dx,dz)
  if(d<.42||t.t>9){
   q.set(t.door.x,ctx.ground(t.door.x,t.door.z),t.door.z)
   o.body.visible=false;t.stage='board';t.t=0
   return
  }
  const sp=Math.min(d,2.35*dt),sep=ctx.separate(q.x+dx/d*sp,q.z+dz/d*sp,.34,2.1)
  q.x=sep[0];q.z=sep[1];q.y=ctx.ground(q.x,q.z);o.body.rotation.y=Math.atan2(-dx,-dz)
  ctx.pedestrianStride(o,2.35,dt)
  return
 }
 if(t.stage==='board'){
  t.t+=dt
  if(t.t<.9)return
  o.carTask=null;o.inVehicle=true;o.body.visible=false;o.insideShop=null;o.exitPath=null;o.walkTo=null;o.route=null
  const bay=t.bay;bay._task=false;bay.occupied=null
  c.parked=false;c.parkedBay=null;c.aiTraffic=true;c.settled=false;c.loose=false;c.abandoned=false;c.vx=c.vz=0;c.speed=0;c.yawRate=0;c.steer=0;c.fromParked=true;c.locked=false
  const driver=ctx.makeDriver(c.body,c.seat||{x:.34,y:.55,z:-.12})
  const u={id:++npcIdSeq,car:c,driver,tp:null,goal:null,tpI:0,pathT:0,fixedTp:null,fixedIdx:0,replan:true,target:null,goalInfo:null,node:null,startT:ctx.time,age:0,driverPed:o,fromBay:true,D:{...ctx.DRIVE,maxSteerAngle:1.08,halfWidth:Math.max(.62,c.bounds.w),halfLength:c.bounds.d,maxSpeed:9.2}}
  c.npcU=u;ctx.npcCars.push(u)
  npcPickGoal(u)
  u.fixedTp=bay.pull.map(pt=>({x:pt.x,z:pt.z}));u.fixedIdx=0;u.tp=null;u.tpI=0;u.speedCap=3.1;u.custom=true;u.replan=false
  NpcTakeovers.done++
 }
}
function trafficUnstick(u,c){
 // Kein Versetzen/Teleportieren: ein haengender Wagen rangiert hoechstens kurz zurueck
 // oder plant neu. Er bleibt immer sichtbar an seinem Platz.
 const fx=-Math.sin(c.angle),fz=-Math.cos(c.angle)
 const backFree=ctx.clearPath(V(c.x,1.0,c.z),V(-fx,0,-fz),6.0,c.bounds.w+.12,c.bounds)
 u._unstickTries=(u._unstickTries||0)+1
 u.slowT=0;u.stuck=0;u._blockedHard=0;u.tp=null;u.goal=null;u.replan=true
 if(backFree>c.bounds.d+.55&&u._unstickTries%2===1){u.rev=1.6;return}
 u.target=null;u.goalInfo=null
 if(!u.fixedTp){u._unstickTries=0;npcPickGoal(u)}
}

function npcTrafficTick(dt){
 if(ctx.mpMode&&ctx.mpRole==='guest')return
 if(!ctx.TRAFFIC)return
 npcInitPois()
 for(let i=ctx.npcCars.length-1;i>=0;i--){
  const u=ctx.npcCars[i],c=u.car
  const drop=()=>{if(u.driver&&u.driver.g)u.driver.g.visible=false;if(c){c.npcU=null;c.aiTraffic=false;if(c.parkedBay)c.parkedBay._task=false}ctx.npcCars.splice(i,1)}
  if(!c||!ctx.cars.includes(c)||c.towed||c.loaded||c.wreck||c.tow){drop();continue}
  if(c===ctx.driving){drop();continue}
  if(!c.aiTraffic)c.aiTraffic=true
  if(!u.driver)u.driver=ctx.makeDriver(c.body,c.seat||{x:.34,y:.55,z:-.12})
  if(c.disabled){
   // Liegengebliebener Wagen bleibt sichtbar im Verkehrsraum stehen (kein Abschleppen, kein Entfernen).
   c.vx=0;c.vz=0;c.yawRate=0;c.speed=0;c.contact=false;c.loose=false
   Object.assign(c.bounds,{x:c.x,z:c.z,angle:c.angle})
   if(u.driver)ctx.animDriver(u.driver,dt,0,0)
   continue
  }
  u.age+=dt
  if(u.fixedTp){
   u.fixedT=(u.fixedT||0)+dt
   if(u.fixedT>26){
    u.fixedT=0;u.fixedTp=null;u.tp=null;u.goal=null;u.tpI=0;u.replan=true;u.custom=false;u.speedCap=0;u.fixedIdx=0
    if(!u.target||!u.goalInfo)npcPickGoal(u)
   }else{
    if(!u.target)npcPickGoal(u)
    ctx.trafficDriveTo(u,dt,u.target?u.target.x:c.x,u.target?u.target.z:c.z,4.8,1.9)
    if(!u.fixedTp){u.fixedT=0;if(u.goalInfo&&(u.goalInfo.kind==='super'||u.goalInfo.kind==='werkstatt'))u.age=0;if(!u.target||!u.goalInfo)npcPickGoal(u)}
   }
  }else if(u.arrived){
   npcHoldBrake(u,dt);u.dwell-=dt
   if(u.dwell<=0){u.age=0;u.arrived=false;npcPickGoal(u)}
  }else{
   if(!u.target||!u.goalInfo||u.age>75){if(!npcPickGoal(u))continue}
   const dT=Math.hypot(c.x-u.target.x,c.z-u.target.z)
   const d=ctx.trafficDriveTo(u,dt,u.target.x,u.target.z,1.6,1.9)
   const spdN=Math.hypot(c.vx||0,c.vz||0)
   if(!u.fixedTp&&dT<8.5&&spdN>.3&&!trafficNearJunction(c.x,c.z,3.4)){
    // Rollender Uebergang zum naechsten Ziel (nicht mitten in der Kreuzung): kein Stehenbleiben am Fahrbahnrand.
    u.age=0
    if(!npcPickGoal(u)){u.arrived=true;u.dwell=1.2+rnd()*1.4}
   }else if(!u.fixedTp&&((d<3.4&&dT<4.5&&spdN<1.8)||(dT<2.6&&spdN<1.0))){
    u.arrived=true;u.dwell=1.4+rnd()*1.8;u.tp=null;u.goal=null;u.pathT=0;u.replan=true;u.repairedThisTrip=false
   }
  }
  if(!u.anchor)u.anchor={x:c.x,z:c.z}
  if(Math.hypot(c.x-u.anchor.x,c.z-u.anchor.z)>9)u.anchor={x:c.x,z:c.z}
  if(u.fixedTp||ctx.trafficOnRoad(c.x,c.z))u.offT=0;else u.offT=(u.offT||0)+dt
  if(u.fixedTp||u.arrived)u.slowT=0
  else{
   const spdS=Math.hypot(c.vx||0,c.vz||0)
   if(spdS<.25){
    const wy=u._capWhy||''
    // Nur ein wirklich statisches Hindernis vor der Nase fuehrt zum Rangieren.
    // Ampel, Vorfahrt und Rueckstau sind kein Grund zum Zucken oder Versetzen.
    if(/^(static|staticTurn|guard)/.test(wy)){
     // Steht ein anderes Auto direkt vor uns (Stau, Liegenbleiber, Spielerfahrzeug), warten wir ruhig dahinter.
     let carAhead=false
     const cfx=-Math.sin(c.angle),cfz=-Math.cos(c.angle),crx=Math.cos(c.angle),crz=-Math.sin(c.angle)
     for(const o of ctx.cars){
      if(o===c)continue
      const ox=o.x-c.x,oz=o.z-c.z,ah=ox*cfx+oz*cfz
      if(ah<-.5||ah>15)continue
      if(Math.abs(ox*crx+oz*crz)>c.bounds.w+((o.bounds&&o.bounds.w)||1.15)+.9)continue
      if(Math.hypot(o.vx||0,o.vz||0)<.35){carAhead=true;break}
     }
     if(carAhead)u.slowT=0
     else{
      u.slowT=(u.slowT||0)+dt
      if(u.slowT>8)trafficUnstick(u,c)
     }
    }else u.slowT=Math.max(0,(u.slowT||0)-dt*2)
   }else{u.slowT=Math.max(0,(u.slowT||0)-dt*2);if(spdS>.8&&!(u.rev>0))u._unstickTries=0}
  }
  if(u.driver)ctx.animDriver(u.driver,dt,c.steer||0,Math.hypot(c.vx,c.vz))
 }
 const activeNpc=ctx.npcCars.reduce((n,u)=>n+(u.car&&!u.car.disabled?1:0),0)
 if(activeNpc<5&&ctx.npcCars.length<10&&ctx.time>ctx.npcRespawnT){ctx.npcRespawnT=ctx.time+6;npcTrySpawn()}
 const tasks=people.reduce((n,o)=>n+(o.carTask?1:0),0)
 if(NpcTakeovers.done<NpcTakeovers.max&&activeNpc<6&&ctx.npcCars.length<10&&tasks<1&&ctx.time>NpcTakeovers.nextT){
  NpcTakeovers.nextT=ctx.time+20+rnd()*14
  npcStartTakeover(1)
 }
}

function npcRepairCar(c){
 c.damage=0;c.disabled=false;c.dents=0;c.dentList=[]
 for(const m of c.dentMats||[]){if(m.userData&&m.userData.dentS)m.userData.dentS.fill(0)}
 for(const hl of c.holes||[])if(hl.parent)hl.parent.remove(hl)
 c.holes=[]
 ctx.refreshCarHitbox(c)
}
function initCarOwners(){
 for(const c of ctx.PARKED_CARS)if(!c.ownerName){c.ownerName=npcNewName();c.locked=true}
}
function initNpcTraffic(){
 if(!ctx.TRAFFIC)return
 npcInitPois()
 if(!ctx.npcCars.length)for(let i=0;i<5;i++)npcTrySpawn()
 ctx.npcRespawnT=ctx.time+7
 NpcTakeovers.nextT=ctx.time+4
 npcStartTakeover(2)
}
  Object.defineProperties(ctx, {
    "NPC_POIS": { configurable: true, enumerable: true, get: () => NPC_POIS, set: v => { NPC_POIS = v } },
    "LOOP_PEDS": { configurable: true, enumerable: true, get: () => LOOP_PEDS, set: v => { LOOP_PEDS = v } },
    "NPC_FIRST": { configurable: true, enumerable: true, get: () => NPC_FIRST, set: v => { NPC_FIRST = v } },
    "NPC_LAST": { configurable: true, enumerable: true, get: () => NPC_LAST, set: v => { NPC_LAST = v } },
    "NpcTakeovers": { configurable: true, enumerable: true, get: () => NpcTakeovers, set: v => { NpcTakeovers = v } },
    "applyLimbPose": { configurable: true, enumerable: true, get: () => applyLimbPose, set: v => { applyLimbPose = v } },
    "chooseNpcShop": { configurable: true, enumerable: true, get: () => chooseNpcShop, set: v => { chooseNpcShop = v } },
    "crossings": { configurable: true, enumerable: true, get: () => crossings, set: v => { crossings = v } },
    "endNpcFight": { configurable: true, enumerable: true, get: () => endNpcFight, set: v => { endNpcFight = v } },
    "initCarOwners": { configurable: true, enumerable: true, get: () => initCarOwners, set: v => { initCarOwners = v } },
    "initNpcTraffic": { configurable: true, enumerable: true, get: () => initNpcTraffic, set: v => { initNpcTraffic = v } },
    "nearestRouteT": { configurable: true, enumerable: true, get: () => nearestRouteT, set: v => { nearestRouteT = v } },
    "npcBayExitOk": { configurable: true, enumerable: true, get: () => npcBayExitOk, set: v => { npcBayExitOk = v } },
    "npcCarTaskTick": { configurable: true, enumerable: true, get: () => npcCarTaskTick, set: v => { npcCarTaskTick = v } },
    "npcCreateDriverTask": { configurable: true, enumerable: true, get: () => npcCreateDriverTask, set: v => { npcCreateDriverTask = v } },
    "npcDriverPedDoor": { configurable: true, enumerable: true, get: () => npcDriverPedDoor, set: v => { npcDriverPedDoor = v } },
    "npcGoalCandidates": { configurable: true, enumerable: true, get: () => npcGoalCandidates, set: v => { npcGoalCandidates = v } },
    "npcGoalPoint": { configurable: true, enumerable: true, get: () => npcGoalPoint, set: v => { npcGoalPoint = v } },
    "npcHoldBrake": { configurable: true, enumerable: true, get: () => npcHoldBrake, set: v => { npcHoldBrake = v } },
    "npcIdSeq": { configurable: true, enumerable: true, get: () => npcIdSeq, set: v => { npcIdSeq = v } },
    "npcInitPois": { configurable: true, enumerable: true, get: () => npcInitPois, set: v => { npcInitPois = v } },
    "npcNewName": { configurable: true, enumerable: true, get: () => npcNewName, set: v => { npcNewName = v } },
    "npcPickGoal": { configurable: true, enumerable: true, get: () => npcPickGoal, set: v => { npcPickGoal = v } },
    "npcRepairCar": { configurable: true, enumerable: true, get: () => npcRepairCar, set: v => { npcRepairCar = v } },
    "npcStartTakeover": { configurable: true, enumerable: true, get: () => npcStartTakeover, set: v => { npcStartTakeover = v } },
    "npcSyncCar": { configurable: true, enumerable: true, get: () => npcSyncCar, set: v => { npcSyncCar = v } },
    "npcTakePunch": { configurable: true, enumerable: true, get: () => npcTakePunch, set: v => { npcTakePunch = v } },
    "npcTrafficTick": { configurable: true, enumerable: true, get: () => npcTrafficTick, set: v => { npcTrafficTick = v } },
    "npcTrySpawn": { configurable: true, enumerable: true, get: () => npcTrySpawn, set: v => { npcTrySpawn = v } },
    "patrol": { configurable: true, enumerable: true, get: () => patrol, set: v => { patrol = v } },
    "pedBlockAllowed": { configurable: true, enumerable: true, get: () => pedBlockAllowed, set: v => { pedBlockAllowed = v } },
    "people": { configurable: true, enumerable: true, get: () => people, set: v => { people = v } },
    "placeNpcInside": { configurable: true, enumerable: true, get: () => placeNpcInside, set: v => { placeNpcInside = v } },
    "routePointAt": { configurable: true, enumerable: true, get: () => routePointAt, set: v => { routePointAt = v } },
    "safePedBlock": { configurable: true, enumerable: true, get: () => safePedBlock, set: v => { safePedBlock = v } },
    "spawn": { configurable: true, enumerable: true, get: () => spawn, set: v => { spawn = v } },
    "startNpcFight": { configurable: true, enumerable: true, get: () => startNpcFight, set: v => { startNpcFight = v } },
    "trafficNearJunction": { configurable: true, enumerable: true, get: () => trafficNearJunction, set: v => { trafficNearJunction = v } },
    "trafficUnstick": { configurable: true, enumerable: true, get: () => trafficUnstick, set: v => { trafficUnstick = v } },
    "updateNpcFight": { configurable: true, enumerable: true, get: () => updateNpcFight, set: v => { updateNpcFight = v } },
  })
}
