// npc-injury: aus dem frueheren Monolith extrahiert. Spielzustand kommt ueber ctx.
import { T, V, PI, scene, mesh, ball, group, tube } from '../render/core.js'
import { rnd } from '../core/rng.js'

export function install(ctx) {

// Schussverletzungen: nur das getroffene Glied wird unbrauchbar. Bein-, Rumpf- oder
// Kopftreffer werfen die Person zu Boden; sie zappelt und kann nur noch wegkriechen.
const freshLimbs=()=>({armL:false,armR:false,legL:false,legR:false,torso:false,head:false})
const freshLimbHits=()=>({armL:0,armR:0,legL:0,legR:0,torso:0,head:0})
const freshSevered=()=>({armL:false,armR:false,legL:false,legR:false})
const gibs=[],stumpMat=new T.MeshLambertMaterial({color:0x6e050b})
function bloodSpray(point,dir,power=1){
 const bx=dir?dir.x:0,bz=dir?dir.z:0
 const n=Math.min(Math.round(22*power),Math.max(0,Math.floor((190-ctx.bursts.length)*.7)))
 for(let k=0;k<n;k++){
  const jet=k<n*.55
  ctx.burst(V(point.x+(rnd()-.5)*.1,point.y+(rnd()-.5)*.1,point.z+(rnd()-.5)*.1),
   V((rnd()-.5)*(jet?1.8:3.4)+bx*(jet?2.4+rnd()*2.2:.8),.7+rnd()*(jet?2.6:2.2),(rnd()-.5)*(jet?1.8:3.4)+bz*(jet?2.4+rnd()*2.2:.8)),
   .38+rnd()*.42,.032+rnd()*.05,k%3?0xa30a12:0x6e0308,'blood')
 }
 ctx.burst(point.clone(),V(bx*.7,.35,bz*.7),.2,.2*power,0x7a040b,'smoke')
}
function bleedTick(o,dt){
 if(!(o.bleed>0))return
 o.bleed-=dt;o.bloodTimer-=dt
 if(o.bloodTimer<=0){
  o.bloodTimer=o.wounds>2?.24:.38
  const q=o.body.position,gy=ctx.ground(q.x,q.z)
  ctx.addBlood(q.x+(rnd()-.5)*.2,q.z+(rnd()-.5)*.2,.14+rnd()*.09)
  const y=gy+(o.down?.22:o.crawl?.34:1.02*o.body.scale.y)
  const n=o.crawl||o.down?2:3
  for(let k=0;k<n;k++)ctx.burst(V(q.x+(rnd()-.5)*.22,y+rnd()*.18,q.z+(rnd()-.5)*.22),V((rnd()-.5)*1.1,.35+rnd()*.9,(rnd()-.5)*1.1),.34+rnd()*.22,.026+rnd()*.03,k%2?0x8f0710:0x5e0206,'blood')
 }
 for(const st of (o.stumps||[])){
  st.timer-=dt
  if(st.timer<=0){
   st.timer=.11+rnd()*.1
   const wp=st.mesh.getWorldPosition(V())
   for(let k=0;k<4;k++)ctx.burst(V(wp.x+(rnd()-.5)*.06,wp.y+(rnd()-.5)*.06,wp.z+(rnd()-.5)*.06),V((rnd()-.5)*1.6,.5+rnd()*1.9,(rnd()-.5)*1.6),.36+rnd()*.3,.03+rnd()*.04,k%2?0xa30a12:0x6e0308,'blood')
   if(rnd()<.5)ctx.addBlood(wp.x+(rnd()-.5)*.25,wp.z+(rnd()-.5)*.25,.16)
  }
 }
}
function limbFromHit(o,obj){
 let n=obj
 while(n&&n!==o.rig){
  if(n===o.head)return 'head'
  for(let i=0;i<2;i++){
   if(n===o.arms[i]||n===o.forearms[i])return i?'armR':'armL'
   const L=o.legs[i]
   if(n===L.leg||n===L.shin||n===L.foot)return i?'legR':'legL'
  }
  if(n===o.torso)return 'torso'
  n=n.parent
 }
 return 'torso'
}
function startCrawl(o){
 const q=o.body.position;let dx=q.x-ctx.p.x,dz=q.z-ctx.p.z,len=Math.hypot(dx,dz)
 if(len<.25){dx=-Math.sin(o.body.rotation.y);dz=-Math.cos(o.body.rotation.y);len=1}
 o.crawl={dx:dx/len,dz:dz/len,phase:rnd()*6,t:0,blend:0}
 o.panic=8;o.down=0;o.crash=null
}
function knockOutPerson(o){
 if(o.netDoll){ctx.mpSendAct({a:'ko',id:o.netId});return}
 const s=o.crash,wasDown=!!(s||o.down||o.crawl||o.rig.rotation.x<-.4)
 o.crawl=null;stopBurn(o);o.bleed=0;o.twitch=0;o.pain=0;o.crash=null
 o.rig.rotation.z=0;o.rig.position.x=0;o.rig.position.z=0
 if(wasDown){
  // Schon am Boden: sofort liegen bleiben und nicht erst aufstehen.
  o.down=Math.max(o.down||0,.5)
  o.rig.rotation.x=-PI*.5;o.rig.position.y=.21
  o.torso.rotation.set(0,0,0);o.head.rotation.set(0,0,0)
  for(const {leg,shin,foot} of o.legs){leg.rotation.set(0,0,0);shin.rotation.set(0,0,0);foot.rotation.set(0,0,0)}
  for(let i=0;i<2;i++)if(!(o.severed&&o.severed[i?'armR':'armL'])){o.arms[i].rotation.set(0,0,0);o.forearms[i].rotation.set(0,0,0)}
  if(s)o.shadow.scale.copy(s.shadow)
 }else o.down=.001
}
function severLimb(o,limb,point,dir){
 if(o.severed&&o.severed[limb])return
 if(!o.severed)o.severed=freshSevered()
 o.severed[limb]=true;o.limbs[limb]=true
 const i=(limb==='armR'||limb==='legR')?1:0,isArm=limb[0]==='a'
 const obj=isArm?o.arms[i]:o.legs[i].leg
 const home=o.limbHome&&o.limbHome[limb]
 const wp=obj.getWorldPosition(V())
 obj.updateWorldMatrix(true,false)
 scene.attach(obj)
 const bx=dir?dir.x:0,bz=dir?dir.z:0
 gibs.push({obj,vel:V(bx*2.4+(rnd()-.5)*2.2,1.4+rnd()*1.8,bz*2.4+(rnd()-.5)*2.2),spin:V((rnd()-.5)*9,(rnd()-.5)*7,(rnd()-.5)*9),age:0,settled:false,blood:0})
 if(gibs.length>36){const old=gibs.shift();scene.remove(old.obj)}
 const parent=isArm?o.torso:o.rig,pos=home?home.pos:V(0,0,0)
 const stump=mesh(parent,ball,stumpMat,pos.x,pos.y,pos.z,isArm?.13:.16,isArm?.13:.16,isArm?.13:.16)
 o.stumps=o.stumps||[];o.stumps.push({mesh:stump,limb,timer:0})
 bloodSpray(wp,dir,1.7);ctx.addBlood(wp.x,wp.z,.7);ctx.scream(340+rnd()*110,.5)
 o.bleed=Math.max(o.bleed||0,14);o.bloodTimer=0;o.pain=1.5;o.twitch=2;o.panic=8
 if(!isArm||((o.severed.armL&&o.severed.armR)&&!o.crawl&&!o.burning))startCrawl(o)
}
function killPerson(o,cause,point,dir){
 o.limbs=o.limbs||freshLimbs()
 if(o.isCop){ctx.alertPolice(3,'Beamter erschossen',o.body.position.x,o.body.position.z);ctx.requestBackup('Beamter in Not')}else ctx.reportCrime(2,'Person erschossen',o.body.position.x,o.body.position.z)
 if(cause==='head'){o.limbs.head=true;ctx.headshotBanner()}
 bloodSpray(point,dir,cause==='head'?2.4:1.9)
 const q=o.body.position;ctx.addBlood(q.x,q.z,cause==='head'?1.1:.9)
 ctx.scream(cause==='head'?220:260+rnd()*80,.55)
 knockOutPerson(o)
 o.bleed=6;o.bloodTimer=0;o.dead=cause
}
function gibTick(dt){
 for(let i=gibs.length-1;i>=0;i--){
  const g=gibs[i];g.age+=dt
  if(g.age>32){scene.remove(g.obj);gibs.splice(i,1);continue}
  if(g.settled)continue
  g.vel.y-=dt*9.8
  g.obj.position.addScaledVector(g.vel,dt)
  g.obj.rotation.x+=g.spin.x*dt;g.obj.rotation.y+=g.spin.y*dt;g.obj.rotation.z+=g.spin.z*dt
  g.blood-=dt
  if(g.blood<=0){g.blood=.09;ctx.burst(g.obj.position.clone(),V((rnd()-.5)*.8,.2+rnd()*.5,(rnd()-.5)*.8),.32,.028+rnd()*.03,0x8f0710,'blood')}
  const gy=ctx.ground(g.obj.position.x,g.obj.position.z)+.2
  if(g.obj.position.y<gy){
   g.obj.position.y=gy
   if(Math.abs(g.vel.y)>.7){g.vel.y*=-.28;g.vel.x*=.55;g.vel.z*=.55;g.spin.multiplyScalar(.5);ctx.addBlood(g.obj.position.x,g.obj.position.z,.3)}
   else{g.settled=true;g.vel.set(0,0,0);ctx.addBlood(g.obj.position.x,g.obj.position.z,.35)}
  }
 }
}
function hitPerson(o,point,obj,dir){
 ctx.hit=ctx.time
 if(o.netDoll){
  ctx.mpSendAct({a:'hit',id:o.netId,limb:limbFromHit(o,obj),fx:+((dir&&dir.x)||0).toFixed(2),fz:+((dir&&dir.z)||0).toFixed(2),px:+point.x.toFixed(2),py:+point.y.toFixed(2),pz:+point.z.toFixed(2)})
  bloodSpray(point,dir,1.1)
  return
 }
 hitPersonLimb(o,limbFromHit(o,obj),point,dir)
}
function hitPersonLimb(o,limb,point,dir){
 if(!o.limbs)o.limbs=freshLimbs()
 if(!o.limbHits)o.limbHits=freshLimbHits()
 if(!o.severed)o.severed=freshSevered()
 if(!o.limbKill)o.limbKill={armL:3+Math.floor(rnd()*2),armR:3+Math.floor(rnd()*2),legL:3+Math.floor(rnd()*2),legR:3+Math.floor(rnd()*2)}
 if(!o.torsoKill)o.torsoKill=2+Math.floor(rnd()*2)
 o.wounds=(o.wounds||0)+1
 o.pain=1.25;o.twitch=1.5;o.panic=8
 o.bleed=Math.max(o.bleed||0,10);o.bloodTimer=Math.min(o.bloodTimer??.4,.12)
 if(limb==='head'){o.limbHits.head++;bloodSpray(point,dir,1.2);killPerson(o,'head',point,dir);return}
 if(limb==='torso'){
  o.limbHits.torso++;o.limbs.torso=true
  bloodSpray(point,dir,1.1);ctx.addBlood(o.body.position.x,o.body.position.z,.55);ctx.scream(290+rnd()*90,.34)
  if(o.limbHits.torso>=o.torsoKill){killPerson(o,'torso',point,dir);return}
  if(o.isCop){ctx.alertPolice(2,'Beamter angeschossen',o.body.position.x,o.body.position.z);ctx.requestBackup('Beamter in Not')}else ctx.reportCrime(1,'Person angeschossen',o.body.position.x,o.body.position.z)
  if(!o.crawl&&!o.burning)startCrawl(o)
  return
 }
 o.limbHits[limb]=(o.limbHits[limb]||0)+1
 o.limbs[limb]=true
 if(o.isCop){ctx.alertPolice(2,'Beamter angeschossen',o.body.position.x,o.body.position.z);ctx.requestBackup('Beamter in Not')}else ctx.reportCrime(1,'Person angeschossen',o.body.position.x,o.body.position.z)
 bloodSpray(point,dir,1);ctx.addBlood(o.body.position.x,o.body.position.z,.5);ctx.scream(290+rnd()*90,.34)
 if(o.limbHits[limb]>=o.limbKill[limb]){severLimb(o,limb,point,dir);return}
 if((limb==='legL'||limb==='legR')&&!o.crawl&&!o.burning)startCrawl(o)
}
function updateCrawl(o,dt){
 const L=o.limbs,c=o.crawl
 c.t+=dt;o.twitch=Math.max(o.twitch-dt,0);o.pain=Math.max(0,(o.pain||0)-dt)
 bleedTick(o,dt)
 const q=o.body.position
 let ax=q.x-ctx.p.x,az=q.z-ctx.p.z,al=Math.hypot(ax,az)||1;ax/=al;az/=al
 const turn=Math.sin(ctx.time*1.35+c.phase+o.phase)*.42
 const tx=ax*Math.cos(turn)-az*Math.sin(turn),tz=ax*Math.sin(turn)+az*Math.cos(turn)
 const k=1-Math.exp(-dt*2.3)
 c.dx+=(tx-c.dx)*k;c.dz+=(tz-c.dz)*k
 const dl=Math.hypot(c.dx,c.dz)||1;c.dx/=dl;c.dz/=dl
 const arms=(L.armL?0:1)+(L.armR?0:1),legs=(L.legL?0:1)+(L.legR?0:1)
 const speed=(arms===2?.63:arms===1?.4:.12)*(legs?1:.82)
 const moving=speed>.15
 c.phase+=dt*(moving?(arms?5.4:2.2):1.4)
 const sep=ctx.separate(q.x+c.dx*speed*dt,q.z+c.dz*speed*dt,.34,1.2)
 q.x=sep[0];q.z=sep[1];q.y=ctx.ground(q.x,q.z)
 const targetYaw=Math.atan2(c.dx,c.dz)
 let dy=targetYaw-o.body.rotation.y;dy=Math.atan2(Math.sin(dy),Math.cos(dy))
 o.body.rotation.y+=dy*(1-Math.exp(-dt*5))
 c.blend=Math.min(1,c.blend+dt*5)
 const B=c.blend,bl=1-Math.exp(-dt*13)
 const pose=(part,x,y=0,z=0)=>{const r=part.rotation;r.x+=(x-r.x)*bl;r.y+=(y-r.y)*bl;r.z+=(z-r.z)*bl}
 const spasm=.5+o.twitch*.9
 const jig=Math.sin(ctx.time*41+o.phase)*spasm
 o.rig.rotation.x+=(-1.38-o.rig.rotation.x)*bl*B
 o.rig.rotation.z+=(Math.sin(c.phase)*.055+jig*.02-o.rig.rotation.z)*bl
 o.rig.position.x+=(-o.rig.position.x)*bl
 o.rig.position.y+=(.165-o.rig.position.y)*bl*B
 o.rig.position.z+=(-.03-o.rig.position.z)*bl
 pose(o.torso,-.08,Math.sin(c.phase)*.07,jig*.022)
 pose(o.head,-.34+Math.sin(ctx.time*2.1+o.phase)*.1,jig*.11,jig*.035)
 const sev=o.severed||{}
 for(let i=0;i<2;i++){
  if(!sev[i?'armR':'armL']){
   const broken=i?L.armR:L.armL
   if(broken){
    pose(o.arms[i],-.18+jig*.22,0,(i?1:-1)*(.3+.12*Math.abs(jig)))
    pose(o.forearms[i],.08+jig*.28)
   }else{
    const ph=c.phase+i*PI
    pose(o.arms[i],-2.05+Math.sin(ph)*.62,0,(i?1:-1)*.16)
    pose(o.forearms[i],.55-Math.sin(ph)*.32)
   }
  }
  if(!sev[i?'legR':'legL']){
   const {leg,shin,foot}=o.legs[i]
   const lbroken=i?L.legR:L.legL
   if(lbroken){const jerk=Math.sin(ctx.time*33+i*2.1)*.22*spasm;pose(leg,.07+jerk,0,(i?1:-1)*.14);pose(shin,-.06-jerk*.9);pose(foot,.05+jig*.2)}
   else{pose(leg,.05+Math.sin(c.phase+i*PI)*.08,0,(i?1:-1)*.07);pose(shin,-.07);pose(foot,.04)}
  }
 }
}
function makeFireFx(o){
 if(o.fireFx)return o.fireFx
 const g=group(o.body),cols=[0xff4f08,0xff8a18,0xffc23a,0xff6a10,0xffe07a],heights=[.52,.95,1.32,.72,1.12],bases=[.62,.8,.5,.66,.72]
 for(let i=0;i<5;i++){
  const m=new T.Sprite(new T.SpriteMaterial({map:ctx.flareTex,color:cols[i],blending:T.AdditiveBlending,transparent:true,depthWrite:false,opacity:.8}))
  m.userData.base=bases[i];m.position.set((i%2?1:-1)*.16,heights[i],((i%3)-1)*.1);m.scale.setScalar(bases[i]);g.add(m)
 }
 o.fireFx=g;g.visible=false;return g
}
function stopBurn(o){o.burning=false;o.burn=0;if(o.fireFx)o.fireFx.visible=false}
function igniteNpc(o){
 if(o.burning||o.down||o.crash)return
 if(o.netDoll){ctx.mpSendAct({a:'burn',id:o.netId});return}
 o.burning=true;o.burn=6.5;o.panic=8;o.screamTimer=0;o.fireTimer=0;o.firePose=0;o.twitch=1
 if(o.crawl)o.crawl=null
 o.bleed=Math.min(o.bleed||0,2)
 const fx=makeFireFx(o);fx.visible=true
 const q=o.body.position
 ctx.burst(V(q.x,q.y+.9,q.z),V(0,1.15,0),.55,1.1,0xff7a1a,'fire')
 ctx.scream(430,.5)
}
function updateBurning(o,dt){
 o.burn-=dt;o.panic=8;o.twitch=Math.max(o.twitch-dt,0)
 bleedTick(o,dt)
 o.screamTimer-=dt
 if(o.screamTimer<=0){o.screamTimer=.68+rnd()*.4;ctx.scream(400+rnd()*180,.62)}
 const q=o.body.position
 let ax=q.x-ctx.p.x,az=q.z-ctx.p.z,al=Math.hypot(ax,az)||1;ax/=al;az/=al
 const wob=Math.sin(ctx.time*7.3+o.phase)*.9,ca=Math.cos(wob),sa=Math.sin(wob)
 const dx=ax*ca-az*sa,dz=ax*sa+az*ca
 const sep=ctx.separate(q.x+dx*5.4*dt,q.z+dz*5.4*dt,.34,1.8)
 q.x=sep[0];q.z=sep[1];q.y=ctx.ground(q.x,q.z)
 o.body.rotation.y=Math.atan2(-dx,-dz)
 ctx.pedestrianStride(o,5.5,dt)
 o.firePose=Math.min(1,(o.firePose||0)+dt*7)
 const fl=o.firePose
 o.rig.position.x+=(-o.rig.position.x)*fl;o.rig.position.y+=(-o.rig.position.y)*fl;o.rig.position.z+=(-o.rig.position.z)*fl
 o.rig.rotation.x+=(-.08*Math.sin(ctx.time*12+o.phase)-o.rig.rotation.x)*fl;o.rig.rotation.z+=(Math.sin(ctx.time*24)*.07-o.rig.rotation.z)*fl
 o.torso.rotation.x+=(-.3-o.torso.rotation.x)*fl;o.torso.rotation.z+=(Math.sin(ctx.time*29)*.12-o.torso.rotation.z)*fl
 o.head.rotation.x+=(-.4-o.head.rotation.x)*fl;o.head.rotation.z+=(Math.sin(ctx.time*26)*.16-o.head.rotation.z)*fl
 for(let i=0;i<2;i++){
  if(o.severed&&o.severed[i?'armR':'armL'])continue
  const s=i?1:-1
  o.arms[i].rotation.x+=((-2.35+Math.sin(ctx.time*17+i*2.1)*.5)-o.arms[i].rotation.x)*fl
  o.arms[i].rotation.z+=((s*.5+Math.sin(ctx.time*13+i)*.3)-o.arms[i].rotation.z)*fl
  o.forearms[i].rotation.x+=((.5+Math.sin(ctx.time*15+i*1.7)*.4)-o.forearms[i].rotation.x)*fl
 }
 if(o.fireFx){
  o.fireFx.visible=true
  o.fireFx.children.forEach((m,i)=>{m.scale.setScalar(m.userData.base*(1+.2*Math.sin(ctx.time*23+i*2.3)));m.material.rotation=ctx.time*1.5+i})
 }
 o.fireTimer-=dt
 if(o.fireTimer<=0){
  o.fireTimer=.055
  const bx=q.x,by=q.y+.55*o.body.scale.y,bz=q.z
  ctx.burst(V(bx+(rnd()-.5)*.4,by+rnd()*.75,bz+(rnd()-.5)*.4),V((rnd()-.5)*.7,1.2+rnd()*.9,(rnd()-.5)*.7),.32+rnd()*.26,.6+rnd()*.4,rnd()<.35?0xffe69a:0xff5a08,'fire')
  if(rnd()<.5)ctx.burst(V(bx+(rnd()-.5)*.3,by+.7,bz+(rnd()-.5)*.3),V(.2,.95,.1),.9,.55,0x2a2024,'smoke')
 }
 if(o.burn<=0){stopBurn(o);o.crawl=null;o.bleed=0;o.down=.001;o.rig.position.z=0}
}
function fireTick(dt){
 for(let i=ctx.wrecks.length-1;i>=0;i--){
  const w=ctx.wrecks[i],{c}=w,age=ctx.time-w.born
  if(i===ctx.wrecks.length-1)ctx.blastLight.intensity=age<1.2?88*Math.exp(-age*3.5):0
  if(age>16){
   c.wreck=false;c.loose=false;c.vx=0;c.vz=0;c.yawRate=0;c.body.children[0].material=ctx.carBodyMaterial()
   if(c.disabled&&!c.towed&&!c.towRequested&&!c._scrapped)ctx.requestTow(c,2)
   ctx.wrecks.splice(i,1);continue
  }
  if(ctx.time>w.next&&age<10){
   const origin=V(c.x+(rnd()-.5)*1.27,1.21,c.z+(rnd()-.5)*1.32)
   if(age<4)ctx.burst(origin,V(0,1.76,0),.69,1.13+rnd(),0xff5708,'fire')
   ctx.burst(origin,V(.36,1.55+rnd(),.24),2+rnd(),.82,0x1e1824,'smoke')
   w.next=ctx.time+(age<4?.055:.18)
  }
 }
 for(let i=ctx.bursts.length-1;i>=0;i--){
  const f=ctx.bursts[i],obj=f.obj
  f.life-=dt
  if(f.life<=0){scene.remove(obj);obj.material.dispose();ctx.bursts.splice(i,1);continue}
  const t=1-f.life/f.max
  obj.position.addScaledVector(f.velocity,dt)
  if(f.kind==='smoke'){
   obj.scale.setScalar(f.size*(.58+t*3.64));obj.material.opacity=(1-t)*.82
  }else if(f.kind==='fire'){
   obj.scale.setScalar(f.size*(.55+.97*Math.sin(PI*t)));obj.material.opacity=(1-t)**1.6
  }else{
   f.velocity.y-=dt*10;obj.rotation.x+=dt*8.2;obj.rotation.z+=dt*4.9
   obj.material.opacity=1-t*t
   if(obj.position.y<.12){obj.position.y=.121;f.velocity.y=Math.abs(f.velocity.y)*.22;f.velocity.multiplyScalar(.56)}
  }
 }
}
function prepareThrow(){
 if(!ctx.running||ctx.driving||(ctx.active!==1&&ctx.active!==2)||ctx.time-ctx.throwStart<1.05)return
 ctx.using=0;ctx.throwStart=ctx.time;ctx.throwPending=true;ctx.throwKind=ctx.active
}
function releaseCig(){
 const model=new T.Group()
 const paper=mesh(model,tube,0xf2efe4,0,0,0,.042,.34,.042);paper.rotation.x=PI/2
 const filter=mesh(model,tube,0xc47a35,0,0,.125,.044,.14,.044);filter.rotation.x=PI/2
 mesh(model,ball,new T.MeshBasicMaterial({color:0xff8a1a}),0,0,-.185,.075,.075,.06)
 const fwd=V(-Math.sin(ctx.yaw),0,-Math.cos(ctx.yaw)),hp=ctx.hand.getWorldPosition(V()).addScaledVector(fwd,.3);hp.y+=.06
 model.position.copy(hp);scene.add(model);model.scale.setScalar(1.25)
 const pr=ctx.playerAimRay(),goal=pr.origin.clone().addScaledVector(pr.dir,12)
 let velocity=goal.sub(model.position).normalize().multiplyScalar(13.5)
 velocity.y+=2.6
 ctx.thrown.push({model,velocity,age:0,kind:'cig'})
}
function releaseBottle(){
 const model=ctx.bottle.clone();model.visible=true;model.scale.setScalar(1.3)
 const fwd=V(-Math.sin(ctx.yaw),0,-Math.cos(ctx.yaw)),hp=ctx.hand.getWorldPosition(V()).addScaledVector(fwd,.3);hp.y+=.08
 model.position.copy(hp)
 model.rotation.y=ctx.yaw;scene.add(model)
 const pr=ctx.playerAimRay(),goal=pr.origin.clone().addScaledVector(pr.dir,12)
 let velocity=goal.sub(model.position).normalize().multiplyScalar(16.5)
 velocity.y+=3.05
    ctx.thrown.push({model,velocity,age:0,kind:'bottle'})
}
function glassTick(dt){
 if(ctx.throwPending&&((ctx.active!==1&&ctx.active!==2)||ctx.active!==ctx.throwKind||ctx.driving)){ctx.throwPending=false;ctx.throwStart=-10}
 if(ctx.throwPending&&ctx.time-ctx.throwStart>.226){
  ctx.throwPending=false
  if(ctx.throwKind===1)releaseCig();else releaseBottle()
 }
 ctx.bottle.visible=ctx.active===2&&(ctx.throwPending||ctx.time-ctx.throwStart>.66)
 ctx.cig.visible=ctx.active===1&&(ctx.throwPending||ctx.time-ctx.throwStart>.66)
 for(let i=ctx.thrown.length-1;i>=0;i--){
  const t=ctx.thrown[i],pos=t.model.position,isCig=t.kind==='cig'
  t.age+=dt;t.model.rotation.x-=dt*(isCig?4.2:12.4)
  const fresh=t.age<.07
  let smashed=false,hitNpc=false
  const n=Math.ceil(dt*120)
  for(let j=0;j<n&&!smashed;j++){
   t.velocity.y-=dt*12/n
   let step=t.velocity.clone().multiplyScalar(dt/n)
   let d=ctx.clearPath(pos,step.clone().normalize(),step.length(),isCig?.03:.05)
   if(!fresh&&d<step.length()-1e-6)smashed=true
   pos.add(step.setLength(d))
   if(!fresh&&(pos.y<ctx.ground(pos.x,pos.z)+(isCig?.03:.13)||t.age>4))smashed=true
   for(let o of ctx.people){
    if(o.down)continue
    const v=o.body.position,top=o.crawl?.72*o.body.scale.y:1.89*o.body.scale.y
    if(Math.hypot(v.x-pos.x,v.z-pos.z)<(isCig?.42:.37)&&pos.y>v.y-.05&&pos.y<v.y+top){
     if(isCig){igniteNpc(o)}
     else if(o.netDoll)ctx.mpSendAct({a:'ko',id:o.netId})
     else{if(o.burning)stopBurn(o);if(o.crawl)o.crawl=null;o.bleed=0;o.down=.001}
     hitNpc=true;smashed=true;ctx.hit=ctx.time;break
    }
   }
  }
  if(!smashed&&isCig){
   t.smoke=(t.smoke||0)-dt
   if(t.smoke<=0){
    t.smoke=.045
    ctx.burst(pos.clone(),V((rnd()-.5)*.25,.35+rnd()*.2,(rnd()-.5)*.25),.62,.22,0x9a959e,'smoke')
    if(rnd()<.7)ctx.burst(pos.clone(),V((rnd()-.5)*.4,.2+rnd()*.3,(rnd()-.5)*.4),.24,.045,rnd()<.4?0xffd27a:0xff7a1a,'spark')
   }
  }
  if(smashed){
   if(isCig){
    if(hitNpc)ctx.burst(pos,V(0,.9,0),.36,.7,0xff8a1c,'fire')
    else{ctx.burst(pos,V(0,.4,0),.5,.32,0x5a5560,'smoke');ctx.beep(180,.045)}
   }else{
    for(let j=0;j<21;j++)ctx.burst(pos,V((rnd()-.5)*6,rnd()*4,(rnd()-.5)*6),.32+rnd()*.64,.05+.157*rnd(),j%2?0xfcb655:0xffe6bf,'glass')
    ctx.burstSound(false)
   }
   scene.remove(t.model);ctx.thrown.splice(i,1)
  }
 }
}
function itemTick(dt){glassTick(dt);ctx.collectMoney();fireTick(dt);ctx.bloodTick(dt);gibTick(dt)}
  Object.defineProperties(ctx, {
    "bleedTick": { configurable: true, enumerable: true, get: () => bleedTick, set: v => { bleedTick = v } },
    "bloodSpray": { configurable: true, enumerable: true, get: () => bloodSpray, set: v => { bloodSpray = v } },
    "fireTick": { configurable: true, enumerable: true, get: () => fireTick, set: v => { fireTick = v } },
    "freshLimbHits": { configurable: true, enumerable: true, get: () => freshLimbHits, set: v => { freshLimbHits = v } },
    "freshLimbs": { configurable: true, enumerable: true, get: () => freshLimbs, set: v => { freshLimbs = v } },
    "freshSevered": { configurable: true, enumerable: true, get: () => freshSevered, set: v => { freshSevered = v } },
    "gibTick": { configurable: true, enumerable: true, get: () => gibTick, set: v => { gibTick = v } },
    "gibs": { configurable: true, enumerable: true, get: () => gibs, set: v => { gibs = v } },
    "glassTick": { configurable: true, enumerable: true, get: () => glassTick, set: v => { glassTick = v } },
    "hitPerson": { configurable: true, enumerable: true, get: () => hitPerson, set: v => { hitPerson = v } },
    "hitPersonLimb": { configurable: true, enumerable: true, get: () => hitPersonLimb, set: v => { hitPersonLimb = v } },
    "igniteNpc": { configurable: true, enumerable: true, get: () => igniteNpc, set: v => { igniteNpc = v } },
    "itemTick": { configurable: true, enumerable: true, get: () => itemTick, set: v => { itemTick = v } },
    "killPerson": { configurable: true, enumerable: true, get: () => killPerson, set: v => { killPerson = v } },
    "knockOutPerson": { configurable: true, enumerable: true, get: () => knockOutPerson, set: v => { knockOutPerson = v } },
    "limbFromHit": { configurable: true, enumerable: true, get: () => limbFromHit, set: v => { limbFromHit = v } },
    "makeFireFx": { configurable: true, enumerable: true, get: () => makeFireFx, set: v => { makeFireFx = v } },
    "prepareThrow": { configurable: true, enumerable: true, get: () => prepareThrow, set: v => { prepareThrow = v } },
    "releaseBottle": { configurable: true, enumerable: true, get: () => releaseBottle, set: v => { releaseBottle = v } },
    "releaseCig": { configurable: true, enumerable: true, get: () => releaseCig, set: v => { releaseCig = v } },
    "severLimb": { configurable: true, enumerable: true, get: () => severLimb, set: v => { severLimb = v } },
    "startCrawl": { configurable: true, enumerable: true, get: () => startCrawl, set: v => { startCrawl = v } },
    "stopBurn": { configurable: true, enumerable: true, get: () => stopBurn, set: v => { stopBurn = v } },
    "stumpMat": { configurable: true, enumerable: true, get: () => stumpMat, set: v => { stumpMat = v } },
    "updateBurning": { configurable: true, enumerable: true, get: () => updateBurning, set: v => { updateBurning = v } },
    "updateCrawl": { configurable: true, enumerable: true, get: () => updateCrawl, set: v => { updateCrawl = v } },
  })
}
