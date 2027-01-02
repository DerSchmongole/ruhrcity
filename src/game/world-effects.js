// world-effects: aus dem frueheren Monolith extrahiert. Spielzustand kommt ueber ctx.
import { clamp, PI, group, box, T, scene, mesh, leaf, ball, cube, V } from '../render/core.js'
import { rnd } from '../core/rng.js'

export function install(ctx) {

let lastCarPose=null
function trafficImpact(dt){
 const c=ctx.driving
 if(!c||dt<=0){lastCarPose=null;return 0}
 const si=Math.sin(c.angle),co=Math.cos(c.angle)
 lastCarPose={car:c,x:c.x,z:c.z,si,co,t:ctx.time}
 const speed=Math.hypot(c.vx,c.vz),forward=c.speed<-.2?-1:1
 if(speed<.65)return 0
 // Sichtbare Fahrzeugmaße und runder Fußgänger-Querschnitt (mit Körpergröße).
 const halfW=c.bounds.w,halfL=c.bounds.d,reachV=halfL+.27,reachU=halfW+.27
 let force=0
 for(const o of ctx.people){
  const q=o.body.position,x=q.x-c.x,z=q.z-c.z
  if(o.down||o.crash||Math.abs(x)>9||Math.abs(z)>9)continue
  const u=x*co-z*si,v=(x*si+z*co)*forward
  // Die alte Position in Fahrzeugkoordinaten; so zählt auch die Driftbewegung.
  const u0=u-(c.vx*co-c.vz*si)*dt
  const v0=v-((c.vx*si+c.vz*co)*forward)*dt
  if(v0>reachV||v< -reachV){
   // Ausweichen, wenn die Person die Fahrspur noch verlassen kann.
   if(speed>2.7&&v< -reachV&&v> -reachV-speed*.33&&Math.abs(u)<halfW+.9)o.panic=Math.max(o.panic,1.45)
   continue
  }
  if(Math.min(u,u0)>reachU||Math.max(u,u0)<-reachU)continue
  const count=Math.max(1,Math.ceil(Math.hypot(u-u0,v-v0)/.105))
  const radius=.25*o.body.scale.y
  for(let j=0;j<=count;j++){
   const a=u0+(u-u0)*j/count,b=v0+(v-v0)*j/count
   if(Math.hypot(Math.max(0,Math.abs(a)-halfW),Math.max(0,Math.abs(b)-halfL))>radius)continue
   if(b>0&&Math.abs(a)>halfW-.08&&a*(u-u0)>0)continue
   const side=Math.sign(a)||Math.sign(Math.cos(o.gaze))||1
   const glancing=clamp(Math.abs(a)/(halfW+.17),0,1)
   const strength=clamp(.13+speed*.049,.14,1)*(1-.28*glancing)
   const along=forward*(.93-.49*glancing)*speed
   const across=side*(.92+.244*speed+.67*glancing)
   const vx=co*across-si*along,vz=-si*across-co*along
   if(o.netDoll){
    ctx.mpSendAct({a:'carhit',id:o.netId,vx:+vx.toFixed(2),vz:+vz.toFixed(2),st:+strength.toFixed(2)})
    ctx.runOverBlood(o,vx,vz,strength);force=Math.max(force,strength);break
   }
   const angle=o.body.rotation.y
   const yawDelta=Math.atan2(vx,vz)-angle
   if(o.crawl)o.crawl=null
   if(o.burning)ctx.stopBurn(o)
   o.down=.001
   o.crash={car:c,vx,vz,side,strength,vy:1.12+2.23*strength,y:.9+o.rig.position.y,
    angle,turn:Math.atan2(Math.sin(yawDelta),Math.cos(yawDelta)),landed:0,
    shadow:o.shadow.scale.clone()}
   ctx.runOverBlood(o,vx,vz,strength)
   if(o.isCop){ctx.alertPolice(3,'Beamter überfahren',q.x,q.z);ctx.requestBackup('Beamter in Not')}else ctx.reportCrime(2,'Person überfahren',q.x,q.z)
   force=Math.max(force,strength)
   break
  }
 }
 if(force){
  c.speed*=1-.13*force;c.vx*=1-.13*force;c.vz*=1-.13*force
  for(const o of ctx.people)if(!o.down&&o.body.position.distanceToSquared(c.body.position)<105)o.panic=Math.max(o.panic,3)
  if(ctx.sound&&ctx.audio){
   const t=ctx.audio.currentTime,g=ctx.audio.createGain(),thud=ctx.audio.createOscillator()
   thud.type='triangle'
   thud.frequency.setValueAtTime(146,t);thud.frequency.exponentialRampToValueAtTime(38,t+.139)
   g.gain.setValueAtTime(.001,t);g.gain.linearRampToValueAtTime(.24*force,t+.009)
   g.gain.exponentialRampToValueAtTime(.0001,t+.245)
   thud.connect(g);g.connect(ctx.audio.destination);thud.start(t);thud.stop(t+.25)
  }
 }
 return force
}

// Wände und Fahrzeuge begrenzen die Bewegung. Die liegende Figur wird als
// runder Körper an der richtigen Kante der Hitbox entlanggeschoben.
function impactSlide(o,s,dt){
 const q=o.body.position,r=.42
 const steps=Math.max(1,Math.min(24,Math.ceil(Math.max(Math.abs(s.vx),Math.abs(s.vz))*dt/.13)||1))
 for(let j=0;j<steps;j++){
  let x=q.x+s.vx*dt/steps,z=q.z+s.vz*dt/steps
  const near=ctx.obsNear(x,z,r+4)
  for(let pass=0;pass<2;pass++)for(const b of near){
   if(b===s.car.bounds||b.y0>1.2)continue
   const push=ctx.colliderPush(x,z,r,b)
   if(!push)continue
   x+=push[0];z+=push[1]
   const d=Math.hypot(push[0],push[1])
   if(d>1e-6){
    const nx=push[0]/d,nz=push[1]/d,vn=s.vx*nx+s.vz*nz
    if(vn<0){s.vx-=nx*vn;s.vz-=nz*vn}
   }
  }
  const lim=ctx.WORLD_LIM-r
  q.x=clamp(x,-lim,lim);q.z=clamp(z,-lim,lim)
 }
 q.y=ctx.ground(q.x,q.z)
}

function updateFallen(o,dt){
 const s=o.crash
 o.down+=dt
 if(o.bleed>0)ctx.bleedTick(o,dt)
 if(o.down>=7){
  if(o.isCop){o.down=7;return}
  o.rig.rotation.set(0,0,0);o.rig.position.set(0,0,0)
  o.shadow.scale.copy(s.shadow)
  for(const {leg} of o.legs)leg.rotation.z=0
  o.crash=null
  o.nearSpawn=true;o.route=null;o.prefBlock=null
  ctx.spawn(o);ctx.patrol(o,0)
  return
 }
 if(s.landed>1.4)return
 const age=o.down,rest=.151
 if(!s.landed){
  s.y+=dt*(s.vy-5.7*dt)
  s.vy-=11.4*dt
  if(s.y<=rest){s.landed=.001;s.y=rest}
 }else{
  s.landed+=dt
  s.y=rest+.064*Math.sin(20*Math.min(.157,s.landed))*s.strength
 }
 const spin=ctx.smooth(age/(.53-.145*s.strength))
 const flail=Math.sin(PI*spin),settle=Math.exp(-s.landed*9)
 const lean=PI*.5*spin+flail*.23*s.strength-.082*Math.sin(19*s.landed)*settle
 // Die Hüfte ist der Drehpunkt, der Kontaktschatten bleibt am Boden.
 o.body.rotation.y=s.angle+s.turn*ctx.smooth(age/.36)+s.side*.18*spin
 o.rig.rotation.x=lean
 o.rig.position.set(0,s.y-.9*Math.cos(lean),-.9*Math.sin(lean))
 o.shadow.scale.z=s.shadow.z+spin*1.18
 o.shadow.scale.x=s.shadow.x*(1-.3*flail)
 const blend=1-Math.exp(-dt*17)
 const pose=(part,x,y=0,z=0)=>{
  const r=part.rotation
  r.x+=(x-r.x)*blend;r.y+=(y-r.y)*blend;r.z+=(z-r.z)*blend
 }
 pose(o.torso,.14*flail,s.side*(.075+.175*flail),-.04*s.side)
 pose(o.head,.16*flail,.29*s.side)
 for(let i=0;i<2;i++){
  const sign=i?1:-1,near=sign===s.side
  const knee=(near?.31:.106)+flail*(near?.38:.57)
  const {leg,shin,foot}=o.legs[i]
  pose(leg,knee,0,sign*(.116+.2*flail))
  pose(shin,-knee*1.91)
  pose(foot,.09,sign*.13)
  pose(o.arms[i],.065+.55*flail,0,sign*((near?.66:.33)+flail*.74))
  pose(o.forearms[i],.11+flail*(near?.94:.56))
 }
 impactSlide(o,s,dt)
 const drag=Math.exp(-dt*(s.landed?6.9:.88))
 s.vx*=drag;s.vz*=drag
 if(s.landed>1.4){s.y=rest;o.rig.position.y=rest;o.rig.position.z=-.9;o.rig.rotation.x=PI*.5}
}


const CORPSE_RESET=180
function npcAssignWeapon(o){
 if(!o||o.isCop||o.weaponAssigned)return
 o.weaponAssigned=true
 const r=rnd()
 if(r>=.24){o.weapon=null;return}
 const type=r<.13?'knife':'gun'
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
function policeCorpseFound(x,z){
 ctx.policeCase.corpseAlert=Math.min(4,(ctx.policeCase.corpseAlert||0)+1)
 ctx.policeCase.corpseAlertT=ctx.time+CORPSE_RESET
 ctx.policeSpawnTimer=Math.min(ctx.policeSpawnTimer??0,.2)
 ctx.policeCase.corpseSight={x,z,t:ctx.time}
 ctx.msg('Leichenfund gemeldet · mehr Patrouillen, erhöhte Alarmbereitschaft')
 ctx.beep(760,.08);ctx.beep(980,.12,.09)
}

// Interaktive Gegenstände und zeitlich begrenzte Effekte
const loot=[],thrown=[],bursts=[],wrecks=[]
const blastLight=new T.PointLight(0xff9e34,0,12,1.7)
scene.add(blastLight)
let throwStart=-5,throwPending=false,throwKind=2
const wreckPaint=new T.MeshLambertMaterial({color:0x24212a,flatShading:true,side:T.DoubleSide})
const moneyMap=ctx.paintedPanel(256,128,k=>{
 k.fillStyle='#73b973';k.fillRect(0,0,256,128)
 k.fillStyle='#155239';k.fillRect(6,6,244,116)
 k.fillStyle='#a9ec88';k.fillRect(12,12,232,104)
 k.fillStyle='#236a43';k.beginPath();k.arc(128,64,48,0,2*PI);k.fill()
 k.fillStyle='#eaffb0';k.textAlign='center';k.font='bold 90px Arial';k.fillText('$',128,94)
 for(let x of [42,214]){k.fillStyle='#236a43';k.beginPath();k.arc(x,64,16,0,2*PI);k.fill()}
})
const billMat=new T.MeshBasicMaterial({map:moneyMap,side:T.DoubleSide})
const flareTex=ctx.paintedPanel(128,128,k=>{
 let g=k.createRadialGradient(64,64,0,64,64,64)
 g.addColorStop(0,'#fff');g.addColorStop(.21,'#fffffff6');g.addColorStop(.47,'#ffffffb0');g.addColorStop(1,'#ffffff00')
 k.fillStyle=g;k.fillRect(0,0,128,128)
})
const greenGlow=new T.SpriteMaterial({color:0x5cff96,map:flareTex,blending:T.AdditiveBlending,opacity:.48,transparent:true,depthWrite:false})
function dropCash(o){
 o.dropped=true
 let money=group(),start=o.body.position
 money.position.copy(start)
 const amount=2+Math.floor(Math.random()*8)
 for(let j=-1;j<=1;j++){
  let bill=mesh(money,ctx.plane,billMat,j*.026,.018*Math.abs(j),j*.029,.46,.229,1)
  bill.rotation.z=j*.19
 }
 let halo=new T.Sprite(greenGlow);halo.scale.set(1.02,.86,1);money.add(halo)
 loot.push({money,amount,born:ctx.time,netId:++ctx.lootNetSeq})
}
function collectMoney(){
 for(let i=loot.length-1;i>=0;i--){
  const {money,amount,born}=loot[i],pos=money.position,age=ctx.time-born
  pos.y=ctx.ground(pos.x,pos.z)+.49+.082*Math.sin(ctx.time*3.35)+Math.max(0,1.1-age*1.62)
  money.rotation.y=ctx.yaw+Math.sin(ctx.time*2.32+i)*.48
  let picked=age>.34&&Math.hypot(ctx.p.x-pos.x,ctx.p.z-pos.z)<(ctx.driving?1.95:1.55)
  if(picked||age>90){
   if(picked){ctx.cash+=amount;ctx.updateInventory();ctx.beep(988,.092);ctx.beep(1318,.14,.078);ctx.msg('+'+amount+' $ eingesammelt')}
   scene.remove(money);loot.splice(i,1)
  }
 }
}
// Blut: Spritzer und Lachen auf dem Boden
const bloodTex=(()=>{const c=document.createElement('canvas');c.width=c.height=128;const k=c.getContext('2d')
 const g=k.createRadialGradient(64,64,4,64,64,62);g.addColorStop(0,'rgba(92,0,5,.97)');g.addColorStop(.5,'rgba(126,4,9,.94)');g.addColorStop(.82,'rgba(104,2,8,.74)');g.addColorStop(1,'rgba(88,0,5,0)')
 k.fillStyle=g;k.fillRect(0,0,128,128)
 for(let i=0;i<22;i++){const a=i*2.399,d=44+18*Math.abs(Math.sin(i*7.7)),r=2.6+7.5*Math.abs(Math.sin(i*3.1));k.fillStyle='rgba(110,3,8,.8)';k.beginPath();k.arc(64+Math.cos(a)*d,64+Math.sin(a)*d,r,0,PI*2);k.fill()}
 const t=new T.CanvasTexture(c);t.colorSpace=T.SRGBColorSpace;return t})()
const puddles=[],bloodGeo=new T.CircleGeometry(1,20)
function addBlood(x,z,radius){
 let best=null,bd=.9
 for(const b of puddles){if(b.dead)continue;const d=Math.hypot(b.x-x,b.z-z);if(d<bd){bd=d;best=b}}
 if(best){best.target=Math.min(1.8,best.target+radius*.45);if(best.life>40)best.life=40;return best}
 const mat=new T.MeshBasicMaterial({map:bloodTex,transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-2,opacity:0})
 const meshObj=new T.Mesh(bloodGeo,mat)
 meshObj.rotation.x=-PI/2;meshObj.rotation.z=(x*1.7+z*2.3)%(PI*2);meshObj.position.set(x,ctx.ground(x,z)+.014,z);meshObj.scale.setScalar(.05)
 scene.add(meshObj)
 const p={mesh:meshObj,x,z,target:Math.max(.18,radius),r:.03,life:0,dead:0}
 puddles.push(p)
 if(puddles.length>70){const old=puddles.find(q=>!q.dead)||puddles[0];old.life=Math.max(old.life,46)}
 return p
}
function bloodTick(dt){
 for(let i=puddles.length-1;i>=0;i--){
  const b=puddles[i]
  if(b.dead){b.dead+=dt;b.mesh.material.opacity=Math.max(0,.92-b.dead*.14);if(b.dead>7){scene.remove(b.mesh);b.mesh.material.dispose();puddles.splice(i,1)}continue}
  b.life+=dt
  if(b.r<b.target){b.r+=(b.target-b.r)*(1-Math.exp(-dt*2.4))+.012*dt;b.mesh.scale.set(b.r,b.r*.8,1)}
  b.mesh.material.opacity=Math.min(.92,b.life*2.5)*(b.life>42?Math.max(0,1-(b.life-42)/8):1)
  if(b.life>50)b.dead=.0001
 }
}
function burst(origin,velocity,life,size,color,kind){
 if(bursts.length>=260)return
 if(kind!=='smoke'&&kind!=='fire'&&bursts.length>=190)return
 const soft=kind==='smoke'||kind==='fire'
 const mat=soft?new T.SpriteMaterial({color,map:flareTex,transparent:true,depthWrite:false,blending:kind==='fire'?T.AdditiveBlending:T.NormalBlending}):new T.MeshBasicMaterial({color,transparent:true})
 const obj=soft?new T.Sprite(mat):new T.Mesh(kind==='glass'?leaf:kind==='blood'?ball:cube,mat)
 obj.position.copy(origin);scene.add(obj)
 if(soft)obj.scale.setScalar(size)
 else if(kind==='blood'){obj.scale.setScalar(size);obj.rotation.set(0,0,0)}
 else {obj.scale.set(size*.43,size,size*.28);obj.rotation.set(rnd()*6,rnd()*6,rnd()*3)}
 bursts.push({obj,velocity,life,max:life,size,kind,soft})
}
function burstSound(power){
 if(!ctx.running||!ctx.sound||!ctx.audio)return
 const dur=power?1.55:.48
 const buffer=ctx.audio.createBuffer(1,Math.ceil(ctx.audio.sampleRate*dur),ctx.audio.sampleRate),data=buffer.getChannelData(0)
 let filtered=0
 for(let i=0;i<data.length;i++){
  let t=i/ctx.audio.sampleRate,noise=Math.random()*2-1
  filtered=.89*filtered+.11*noise
  data[i]=power?(.2*noise*Math.exp(-t*14)+1.55*filtered*Math.exp(-t*3.1)+.47*Math.sin(t*473/(1+t*1.97))*Math.exp(-t*5)):(.22*noise+.06*Math.sin(17435*t)+.07*Math.sin(12673*t))*Math.exp(-t*7)*(.55+.45*Math.cos(t*129))
 }
 const s=ctx.audio.createBufferSource();s.buffer=buffer;s.connect(ctx.audioOut());s.start();ctx.trackAudio(s)
}
function projectObsPoint(b,x,z){
 if(b.type==='circle'){
  const dx=x-b.x,dz=z-b.z,l=Math.hypot(dx,dz)
  if(l<=b.r||l<1e-6)return {x,z}
  return {x:b.x+dx/l*b.r,z:b.z+dz/l*b.r}
 }
 const dx=x-b.x,dz=z-b.z,ba=b.angle||0,co=Math.cos(ba),si=Math.sin(ba)
 let lx=dx*co-dz*si,lz=dx*si+dz*co
 lx=clamp(lx,-b.w,b.w);lz=clamp(lz,-b.d,b.d)
 return {x:b.x+lx*co+lz*si,z:b.z-lx*si+lz*co}
}
function projectCarPoint(c,x,z,hw,hl){
 const dx=x-c.x,dz=z-c.z,co=Math.cos(c.angle),si=Math.sin(c.angle)
 let lx=dx*co-dz*si,lz=dx*si+dz*co
 lx=clamp(lx,-hw,hw);lz=clamp(lz,-hl,hl)
 return {x:c.x+lx*co+lz*si,z:c.z-lx*si+lz*co}
}
// Kontaktpunkt an der Karosserie fuer eine Wand, Laterne, Mauer usw.
function findStaticImpactPoint(c,pvx=0,pvz=0){
 if(!c||!c.bounds)return null
 const hw=c.bounds.w,hl=c.bounds.d,co=Math.cos(c.angle),si=Math.sin(c.angle)
 const psp=Math.hypot(pvx,pvz);if(psp>.2){pvx/=psp;pvz/=psp}else{pvx=0;pvz=0}
 let best=null,bestScore=1e9
 for(const b of ctx.obsNear(c.x,c.z,8)){
  if(b===c.bounds||(b.car&&!b.car.wreck)||b.y0>1.5||(b.prop&&b.prop.broken))continue
  let q=projectObsPoint(b,c.x,c.z),pc=null
  for(let it=0;it<5;it++){pc=projectCarPoint(c,q.x,q.z,hw,hl);q=projectObsPoint(b,pc.x,pc.z)}
  pc=projectCarPoint(c,q.x,q.z,hw,hl)
  const gap=Math.hypot(pc.x-q.x,pc.z-q.z)
  if(gap>.32)continue
  let align=0
  if(psp>.2){const rx=pc.x-c.x,rz=pc.z-c.z,rl=Math.hypot(rx,rz)||1;align=(rx*pvx+rz*pvz)/rl}
  const score=gap*2.2-align*.14
  if(score<bestScore){bestScore=score;best={x:pc.x,z:pc.z}}
 }
 if(!best){
  const lim=typeof ctx.WORLD_LIM==='number'?ctx.WORLD_LIM:74.775
  const rx=hw*Math.abs(co)+hl*Math.abs(si),rz=hw*Math.abs(si)+hl*Math.abs(co)
  let tx=null,tz=null
  if(c.x+rx>lim-.3)tx=lim;else if(c.x-rx<-lim+.3)tx=-lim
  if(c.z+rz>lim-.3)tz=lim;else if(c.z-rz<-lim+.3)tz=-lim
  if(tx===null&&tz===null)return null
  const q=projectCarPoint(c,tx??c.x,tz??c.z,hw,hl)
  best={x:q.x,z:q.z}
 }
 return V(best.x,(c.y||0)+.72,best.z)
}
// Kontaktstelle zwischen zwei Autos (abwechselnde Projektion der beiden Hitboxen).
function carContactPoint(a,b){
 const hwA=a.bounds.w,hlA=a.bounds.d,hwB=b.bounds.w,hlB=b.bounds.d
 let qx=(a.x+b.x)*.5,qz=(a.z+b.z)*.5,pa={x:a.x,z:a.z},pb={x:b.x,z:b.z}
 for(let i=0;i<6;i++){
  pa=projectCarPoint(a,qx,qz,hwA,hlA)
  pb=projectCarPoint(b,pa.x,pa.z,hwB,hlB)
  qx=(pa.x+pb.x)*.5;qz=(pa.z+pb.z)*.5
 }
 pa=projectCarPoint(a,qx,qz,hwA,hlA);pb=projectCarPoint(b,pa.x,pa.z,hwB,hlB)
 if(Math.hypot(pa.x-pb.x,pa.z-pb.z)>.9)return {x:(a.x+b.x)*.5,z:(a.z+b.z)*.5}
 return {x:(pa.x+pb.x)*.5,z:(pa.z+pb.z)*.5}
}
function impactCar(c,point,speed,opts={}){
 if(!c||!point||c.wreck||c.disabled||c.tow)return false
 speed=speed||0
 if(speed<ctx.DENT_MIN_SPEED)return false
 const mn=opts.dentCooldown??.22,hs=opts.hardSpeed??5.5,hc=opts.hardCooldown??.6
 const hard=speed>=hs&&ctx.time-(c.lastCrash||0)>=hc
 if(!hard&&ctx.time-(c.lastDent||0)<mn)return false
 c.lastDent=ctx.time
 if(hard){c.lastCrash=ctx.time;ctx.damageCar(c,point,1,speed,opts)}
 else ctx.dentCar(c,point,speed,opts)
 return true
}
function carWallImpact(c,impact,pvx,pvz,hardSpeed=5.5,hardCooldown=.6){
 if(!c||!c.bounds||impact<ctx.DENT_MIN_SPEED||c.wreck||c.disabled||c.tow)return false
 const hard=impact>=hardSpeed&&ctx.time-(c.lastCrash||0)>=hardCooldown
 if(!hard&&ctx.time-(c.lastDent||0)<.22)return false
 const pt=findStaticImpactPoint(c,pvx,pvz)
 if(!pt)return false
 return impactCar(c,pt,impact,{hardSpeed,hardCooldown,snapBox:true})
}
  Object.defineProperties(ctx, {
    "CORPSE_RESET": { configurable: true, enumerable: true, get: () => CORPSE_RESET, set: v => { CORPSE_RESET = v } },
    "addBlood": { configurable: true, enumerable: true, get: () => addBlood, set: v => { addBlood = v } },
    "billMat": { configurable: true, enumerable: true, get: () => billMat, set: v => { billMat = v } },
    "blastLight": { configurable: true, enumerable: true, get: () => blastLight, set: v => { blastLight = v } },
    "bloodGeo": { configurable: true, enumerable: true, get: () => bloodGeo, set: v => { bloodGeo = v } },
    "bloodTex": { configurable: true, enumerable: true, get: () => bloodTex, set: v => { bloodTex = v } },
    "bloodTick": { configurable: true, enumerable: true, get: () => bloodTick, set: v => { bloodTick = v } },
    "burst": { configurable: true, enumerable: true, get: () => burst, set: v => { burst = v } },
    "burstSound": { configurable: true, enumerable: true, get: () => burstSound, set: v => { burstSound = v } },
    "bursts": { configurable: true, enumerable: true, get: () => bursts, set: v => { bursts = v } },
    "carContactPoint": { configurable: true, enumerable: true, get: () => carContactPoint, set: v => { carContactPoint = v } },
    "carWallImpact": { configurable: true, enumerable: true, get: () => carWallImpact, set: v => { carWallImpact = v } },
    "collectMoney": { configurable: true, enumerable: true, get: () => collectMoney, set: v => { collectMoney = v } },
    "dropCash": { configurable: true, enumerable: true, get: () => dropCash, set: v => { dropCash = v } },
    "findStaticImpactPoint": { configurable: true, enumerable: true, get: () => findStaticImpactPoint, set: v => { findStaticImpactPoint = v } },
    "flareTex": { configurable: true, enumerable: true, get: () => flareTex, set: v => { flareTex = v } },
    "greenGlow": { configurable: true, enumerable: true, get: () => greenGlow, set: v => { greenGlow = v } },
    "impactCar": { configurable: true, enumerable: true, get: () => impactCar, set: v => { impactCar = v } },
    "impactSlide": { configurable: true, enumerable: true, get: () => impactSlide, set: v => { impactSlide = v } },
    "lastCarPose": { configurable: true, enumerable: true, get: () => lastCarPose, set: v => { lastCarPose = v } },
    "loot": { configurable: true, enumerable: true, get: () => loot, set: v => { loot = v } },
    "moneyMap": { configurable: true, enumerable: true, get: () => moneyMap, set: v => { moneyMap = v } },
    "npcAssignWeapon": { configurable: true, enumerable: true, get: () => npcAssignWeapon, set: v => { npcAssignWeapon = v } },
    "policeCorpseFound": { configurable: true, enumerable: true, get: () => policeCorpseFound, set: v => { policeCorpseFound = v } },
    "projectCarPoint": { configurable: true, enumerable: true, get: () => projectCarPoint, set: v => { projectCarPoint = v } },
    "projectObsPoint": { configurable: true, enumerable: true, get: () => projectObsPoint, set: v => { projectObsPoint = v } },
    "puddles": { configurable: true, enumerable: true, get: () => puddles, set: v => { puddles = v } },
    "throwKind": { configurable: true, enumerable: true, get: () => throwKind, set: v => { throwKind = v } },
    "throwPending": { configurable: true, enumerable: true, get: () => throwPending, set: v => { throwPending = v } },
    "throwStart": { configurable: true, enumerable: true, get: () => throwStart, set: v => { throwStart = v } },
    "thrown": { configurable: true, enumerable: true, get: () => thrown, set: v => { thrown = v } },
    "trafficImpact": { configurable: true, enumerable: true, get: () => trafficImpact, set: v => { trafficImpact = v } },
    "updateFallen": { configurable: true, enumerable: true, get: () => updateFallen, set: v => { updateFallen = v } },
    "wreckPaint": { configurable: true, enumerable: true, get: () => wreckPaint, set: v => { wreckPaint = v } },
    "wrecks": { configurable: true, enumerable: true, get: () => wrecks, set: v => { wrecks = v } },
  })
}
