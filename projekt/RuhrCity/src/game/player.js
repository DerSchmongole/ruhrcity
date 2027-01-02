// player: aus dem frueheren Monolith extrahiert. Spielzustand kommt ueber ctx.
import { T, mesh, ball, PI, canvas, camera, V, group, box, cyl, oval, leaf, clamp } from '../render/core.js'
import { $ } from '../ui/dom.js'
import { readStore, writeStore } from '../core/storage.js'
import { rnd } from '../core/rng.js'

export function install(ctx) {

// Outfits: klar unterscheidbare Erscheinungsbilder fuer Verfolgung und Verkleidung.
const OUTFITS=[
 {name:'Schwarze Felljacke',short:'schwarze Felljacke',jacket:0x292837,sleeve:0x202027,pants:0x20212b,fur:true,chain:true,cap:null,glasses:false,hood:false},
 {name:'Blaue Jacke',short:'blaue Jacke',jacket:0x2f5f9e,sleeve:0x244b7d,pants:0x262d3a,fur:false,chain:false,cap:0x1c2a44,glasses:false,hood:false},
 {name:'Rote Kapuze',short:'rote Kapuze',jacket:0x9e2d2d,sleeve:0x7d2323,pants:0x1d1e24,fur:false,chain:false,cap:null,glasses:false,hood:true},
 {name:'Grauer Mantel',short:'grauer Mantel',jacket:0x59616c,sleeve:0x454c55,pants:0x23262c,fur:false,chain:false,cap:null,glasses:true,hood:false},
 {name:'Weißes Hemd',short:'weißes Hemd',jacket:0xe4dfd4,sleeve:0xcfc9bd,pants:0x39465c,fur:false,chain:true,cap:0x20242c,glasses:false,hood:false}
]
let currentOutfit=0
function playerLook(){
 const o=OUTFITS[currentOutfit]
 return {outfit:currentOutfit,name:o.name,desc:o.short,jacket:o.jacket,sleeve:o.sleeve,pants:o.pants,fur:!!o.fur,chain:!!o.chain,cap:o.cap??null,glasses:!!o.glasses,hood:!!o.hood}
}
function applyOutfitTo(av,i){
 const o=OUTFITS[((i%OUTFITS.length)+OUTFITS.length)%OUTFITS.length],idx=OUTFITS.indexOf(o)
 av.leather.color.setHex(ctx.realistic&&idx===0?0x7d7276:o.jacket)
 av.coatMat.color.setHex(o.sleeve)
 av.trousersMat.color.setHex(o.pants)
 for(const m of av.furMeshes)m.visible=!!o.fur
 av.furMesh.visible=!!o.fur
 for(const m of av.chainMeshes)m.visible=!!o.chain
 av.acc.cap.visible=!!o.cap
 if(o.cap!=null)av.acc.capMat.color.setHex(o.cap)
 av.acc.glasses.visible=!!o.glasses
 av.acc.hood.visible=!!o.hood
 return idx
}
function applyOutfit(i){
 currentOutfit=applyOutfitTo(ctx.player,i)
 writeStore('ruhrcity-outfit',currentOutfit)
}
const so=Number(readStore('ruhrcity-outfit'));if(Number.isInteger(so)&&so>0&&so<OUTFITS.length)applyOutfit(so)

// --- Frisuren, Kleidershop und Zielstrahl auch in der Frontansicht ---
const HAIR_STYLES=[
 {name:'Kurz',short:'Kurzhaarschnitt',color:0x1e181b,crop:[.331,.264,.355,0,.096,.022]},
 {name:'Fade',short:'Fade',color:0x151318,crop:[.320,.195,.338,0,.112,.020]},
 {name:'Dutt',short:'Dutt',color:0x2a1d1a,crop:[.322,.235,.342,0,.104,.024]},
 {name:'Lang',short:'Schulterlang',color:0x3a2a20,crop:[.338,.285,.37,0,.085,.026]},
 {name:'Locken',short:'Locken',color:0x241a17,crop:[.35,.30,.375,0,.09,.022]}
]
let currentHair=0
function makeHairExtras(head){
 const mat=new T.MeshPhongMaterial({color:0x2a1d1a,specular:0x493839,shininess:12})
 const add=(x,y,z,sx,sy,sz)=>{const m=mesh(head,ball,mat,x,y,z,sx,sy,sz);m.visible=false;return m}
 const ex={mat,bun:add(0,.215,.105,.205,.195,.21),long:add(0,-.075,.125,.365,.47,.30),side:add(.175,-.02,.02,.10,.25,.22),curls:[]}
 ex.side2=add(-.175,-.02,.02,.10,.25,.22)
 for(let i=0;i<11;i++){
  const a=i/11*PI*2
  ex.curls.push(add(Math.cos(a)*.12,.155+Math.sin(a*2)*.035,.04+Math.sin(a)*.095,.115,.10,.11))
 }
 return ex
}
function applyHairTo(av,ex,i){
 i=((i%HAIR_STYLES.length)+HAIR_STYLES.length)%HAIR_STYLES.length
 const st=HAIR_STYLES[i],c=st.crop
 av.cropMat.color.setHex(st.color)
 av.cropMat.specular.setHex(0x493839)
 av.cropMesh.scale.set(c[0],c[1],c[2]);av.cropMesh.position.set(c[3],c[4],c[5])
 ex.mat.color.setHex(st.color)
 const long=st.name==='Lang',bun=st.name==='Dutt',curls=st.name==='Locken'
 ex.bun.visible=bun;ex.long.visible=long;ex.side.visible=long;ex.side2.visible=long
 for(const m of ex.curls)m.visible=curls
 return i
}
const hairExtras=makeHairExtras(ctx.player.head)
function applyHair(i){
 currentHair=applyHairTo(ctx.player,hairExtras,i)
 writeStore('ruhrcity-hair',currentHair)
}
{const sh=Number(readStore('ruhrcity-hair'));if(Number.isInteger(sh)&&sh>=0&&sh<HAIR_STYLES.length)applyHair(sh);else applyHair(0)}
const OUTFIT_PRICE=25,HAIR_PRICE=15
let clothOpen=false,clothUnlock=false
function refreshClothPanel(){
 if(!$('cloth'))return
 $('clothMoney').textContent='Bargeld: '+cash+' $ · Outfit '+OUTFIT_PRICE+' $ · Frisur '+HAIR_PRICE+' $'
 const box=$('clothOutfits');box.innerHTML=''
 OUTFITS.forEach((o,i)=>{
  const b=document.createElement('button');b.type='button';b.className='item'+(i===currentOutfit?' sel':'')
  b.innerHTML=o.name+'<small>'+(i===currentOutfit?'getragen':OUTFIT_PRICE+' $')+'</small>'
  b.onclick=()=>buyOutfit(i);box.appendChild(b)
 })
 const hb=$('clothHairs');hb.innerHTML=''
 HAIR_STYLES.forEach((h,i)=>{
  const b=document.createElement('button');b.type='button';b.className='item'+(i===currentHair?' sel':'')
  b.innerHTML=h.short+'<small>'+(i===currentHair?'aktuell':HAIR_PRICE+' $')+'</small>'
  b.onclick=()=>buyHair(i);hb.appendChild(b)
 })
}
function openClothShop(){
 if(!atBarber()||clothOpen)return
 clothOpen=true;ctx.keys={};ctx.playerBlocking=false;ctx.playerPunch=null
 if(document.pointerLockElement){clothUnlock=true;ctx.mapUnlock=true;document.exitPointerLock()}
 refreshClothPanel();$('cloth').hidden=false
}
function closeClothShop(){
 if(!clothOpen)return
 clothOpen=false;$('cloth').hidden=true
 if(clothUnlock){clothUnlock=false;try{canvas.requestPointerLock&&canvas.requestPointerLock()}catch{}}
}
function buyOutfit(i){
 if(i===currentOutfit){ctx.msg('Dieses Outfit wird bereits getragen.');return}
 if(cash<OUTFIT_PRICE){ctx.msg('Zu wenig Geld. Ein Outfit kostet '+OUTFIT_PRICE+' $.');return}
 cash-=OUTFIT_PRICE;applyOutfit(i);updateInventory();ctx.onOutfitChangeSeen();refreshClothPanel()
 ctx.beep(520,.08);ctx.beep(760,.11,.08);ctx.msg('Outfit gewechselt: '+OUTFITS[currentOutfit].name+' · −'+OUTFIT_PRICE+' $')
}
function buyHair(i){
 if(i===currentHair){ctx.msg('Diese Frisur wird bereits getragen.');return}
 if(cash<HAIR_PRICE){ctx.msg('Zu wenig Geld. Eine Frisur kostet '+HAIR_PRICE+' $.');return}
 cash-=HAIR_PRICE;applyHair(i);updateInventory();refreshClothPanel()
 ctx.beep(560,.08);ctx.beep(820,.11,.08);ctx.msg('Frisur gewechselt: '+HAIR_STYLES[currentHair].short+' · −'+HAIR_PRICE+' $')
}
function playerAimRay(){
 if(ctx.front){
  const origin=V(ctx.p.x,1.54+jump*.74,ctx.p.z)
  const cp=Math.cos(ctx.pitch)
  const dir=V(-Math.sin(ctx.yaw)*cp,Math.sin(ctx.pitch),-Math.cos(ctx.yaw)*cp)
  return {origin,dir}
 }
 ctx.updateCamera()
 return {origin:camera.position.clone(),dir:camera.getWorldDirection(V())}
}

const hand=ctx.player.arms[1].grip
const gun=group(hand),cig=group(hand),bottle=group(hand)
box(gun,0x282733,0,.025,-.017,.087,.222,.114).rotation.x=-.18
box(gun,0x171925,0,.138,-.133,.098,.102,.414)
box(gun,0x555863,0,.167,-.133,.104,.058,.418)
box(gun,ctx.black,0,.204,.041,.071,.024,.046)
box(gun,ctx.black,0,.206,-.308,.022,.022,.021)
cyl(cig,0xe9e7dd,0,.058,-.144,.026,.216,.026).rotation.x=PI/2
cyl(cig,0xbd753a,0,.058,-.041,.027,.093,.027).rotation.x=PI/2
const tip=oval(cig,new T.MeshBasicMaterial({color:0xff590b}),0,.058,-.254,.028,.027,.024)
cyl(bottle,0x713409,0,.04,-.085,.151,.337,.151)
oval(bottle,0x8c410b,0,.195,-.085,.152,.119,.152)
cyl(bottle,0x88400b,0,.285,-.085,.068,.15,.068)
cyl(bottle,0xe4bf70,0,.038,-.085,.156,.14,.156)
cyl(bottle,ctx.black,0,.355,-.085,.077,.06,.077)
const flash=mesh(gun,leaf,new T.MeshBasicMaterial({color:0xffde70}),0,.15,-.415,.142,.135,.27);flash.visible=false
// Spielgeld und KFC am Startblock
const counter={x:14.85,z:11.0},cost=5
let cash=30,buckets=0,jump=0,jumpSpeed=0,sprint=0,useStart=-10,using=0,ate=false
const atShop=()=>!ctx.driving&&ctx.inRoomRect(ctx.KFC.bounds,ctx.p.x,ctx.p.z)&&ctx.p.x>12.7&&ctx.p.x<15.45&&ctx.p.z>7.6&&ctx.p.z<14.4
const atSuperCashier=()=>!ctx.driving&&ctx.inRoomRect(ctx.SUPER.bounds,ctx.p.x,ctx.p.z)&&ctx.p.x>98.4&&ctx.p.x<103.6&&ctx.p.z>-104.4&&ctx.p.z<-102.62
function barberStation(){
 const b=ctx.playerInsideShop
 if(!b||b.type!=='barber')return null
 for(const [lx,lz] of [[3.25,2.65],[3.25,4.3],[3.25,-3.35]]){
  const x=b.X+lx*b.sx,z=b.Z+lz*b.sz
  if(Math.hypot(ctx.p.x-x,ctx.p.z-z)<2.6&&Math.abs(ctx.p.x-b.X)<5.5&&Math.abs(ctx.p.z-b.Z)<5.5)return {b,x,z}
 }
 return null
}
const atBarber=()=>!ctx.driving&&!!barberStation()
function changeOutfit(){
 if(!barberStation())return
 applyOutfit(currentOutfit+1)
 ctx.msg('Outfit: '+OUTFITS[currentOutfit].name)
 ctx.beep(520,.08);ctx.beep(760,.11,.08)
 ctx.onOutfitChangeSeen()
}
function buy(){
 if(!atShop()){ctx.msg('Geh zum Verkäufer an die KFC-Theke.');return}
 if(cash<cost){ctx.msg('Zu wenig Geld. Ein Bucket kostet 5 $.');return}
 cash-=cost;buckets++
 ctx.fistsMode=false;using=0;ctx.equip(3);ctx.msg('Verkäufer: „Bucket für 5 $ – guten Appetit!“')
 ctx.beep(720,.08);ctx.beep(1060,.17,.087)
}
function buySuper(){
 if(!atSuperCashier()){ctx.msg('Geh zur Kasse im Supermarkt.');return}
 if(ctx.hp>=ctx.hpMax){ctx.msg('Dein Leben ist voll – kein Snack nötig.');return}
 if(cash<3){ctx.msg('Zu wenig Geld. Ein Snack kostet 3 $.');return}
 cash-=3;ctx.hp=Math.min(ctx.hpMax,ctx.hp+20);ctx.updateVitalHud();updateInventory()
 ctx.msg('Snack gekauft · −3 $ · +20 Leben');ctx.beep(640,.07);ctx.beep(920,.13,.07)
}
const bucket=group(hand,.085,.01,-.132)
mesh(bucket,ctx.bucketDesign.shell,ctx.bucketDesign.skinMaterial,0,0,0,.311,.311,.311).rotation.y=PI*.25
cyl(bucket,0xfff3da,0,.145,0,.399,.019,.399)
cyl(bucket,0xfff3da,0,-.145,0,.291,.016,.291)
for(let i=0;i<12;i++){
 const a=i*2.4,r=i<8?.117:.064
 let piece=mesh(bucket,leaf,[0xc95a11,0xe28a2e,0xe8a744,0xc86817][i%4],Math.sin(a)*r,i<8?.16:.204,Math.cos(a)*r,.121,.138,.125)
 piece.rotation.set(a,i*.48,.37)
}
const bite=group(ctx.player.arms[0].grip)
mesh(bite,leaf,0xdc8a2b,0,.089,-.081,.123,.135,.148)
cyl(bite,0xffecd4,0,.055,-.04,.031,.12,.031).rotation.x=-.62
bottle.position.z=.085
function makeAvatarHandItems(av){
 const hand=av.arms[1].grip
 const gun=group(hand),cig=group(hand),bottle=group(hand)
 box(gun,0x282733,0,.025,-.017,.087,.222,.114).rotation.x=-.18
 box(gun,0x171925,0,.138,-.133,.098,.102,.414)
 box(gun,0x555863,0,.167,-.133,.104,.058,.418)
 box(gun,ctx.black,0,.204,.041,.071,.024,.046)
 box(gun,ctx.black,0,.206,-.308,.022,.022,.021)
 cyl(cig,0xe9e7dd,0,.058,-.144,.026,.216,.026).rotation.x=PI/2
 cyl(cig,0xbd753a,0,.058,-.041,.027,.093,.027).rotation.x=PI/2
 oval(cig,new T.MeshBasicMaterial({color:0xff590b}),0,.058,-.254,.028,.027,.024)
 cyl(bottle,0x713409,0,.04,-.085,.151,.337,.151)
 oval(bottle,0x8c410b,0,.195,-.085,.152,.119,.152)
 cyl(bottle,0x88400b,0,.285,-.085,.068,.15,.068)
 cyl(bottle,0xe4bf70,0,.038,-.085,.156,.14,.156)
 cyl(bottle,ctx.black,0,.355,-.085,.077,.06,.077)
 bottle.position.z=.085
 const bucket=group(hand,.085,.01,-.132)
 mesh(bucket,ctx.bucketDesign.shell,ctx.bucketDesign.skinMaterial,0,0,0,.311,.311,.311).rotation.y=PI*.25
 cyl(bucket,0xfff3da,0,.145,0,.399,.019,.399)
 cyl(bucket,0xfff3da,0,-.145,0,.291,.016,.291)
 for(let i=0;i<12;i++){
  const a=i*2.4,r=i<8?.117:.064
  const piece=mesh(bucket,leaf,[0xc95a11,0xe28a2e,0xe8a744,0xc86817][i%4],Math.sin(a)*r,i<8?.16:.204,Math.cos(a)*r,.121,.138,.125)
  piece.rotation.set(a,i*.48,.37)
 }
 gun.visible=cig.visible=bottle.visible=bucket.visible=false
 return {gun,cig,bottle,bucket,active:-2}
}
function setAvatarItems(it,hold){
 if(it.active===hold)return
 it.active=hold
 it.gun.visible=hold===0;it.cig.visible=hold===1;it.bottle.visible=hold===2;it.bucket.visible=hold===3
}
const axisDown=V(0,-1,0)
function bend(arm,target,tilt=0,turn=0){
 const {shoulder,grip,upper,lower,side}=arm
 const dir=target.clone().sub(shoulder),l=dir.length()
 dir.normalize()
 const bendDir=V(side*.36,-1,.28)
 bendDir.addScaledVector(dir,-dir.dot(bendDir)).normalize()
 const joint=shoulder.clone().lerp(target,.5).addScaledVector(bendDir,Math.sqrt(Math.max(.001,.346**2-.25*l*l)))
 function segment(node,from,to){
  node.position.copy(from)
  node.scale.y=from.distanceTo(to)
  node.quaternion.setFromUnitVectors(axisDown,to.clone().sub(from).normalize())
 }
 segment(upper,shoulder,joint);segment(lower,joint,target)
 // Gleiche Grösse der elliptischen Gelenke bei jedem Winkel
 upper.children[0].scale.y=.22/upper.scale.y
 lower.children[0].scale.y=.19/lower.scale.y
 grip.position.copy(target);grip.rotation.set(tilt,turn,0,'YXZ')
}
function smooth(t){t=clamp(t,0,1);return t*t*(3-2*t)}
function useItem(){
 if(ctx.driving||using||ctx.active===2&&ctx.time-ctx.throwStart<1.05)return
 if(!ctx.active){ctx.shoot();return}
 using=ctx.active;useStart=ctx.time;ate=false
 if(ctx.active===1)ctx.breath(.44,.8,false)
 if(ctx.active===2){ctx.beep(157,.14,.72);ctx.beep(116,.19,.96)}
 if(ctx.active===3)ctx.breath(.79,.18,true)
}
function pose(dt,moving){
 let age=ctx.time-useStart
 let v=using?smooth(age/.49)*smooth((1.7-age)/.5):0
 let smoke=using===1,drink=using===2,eat=using===3
 const step=moving?Math.sin(ctx.player.phase):0
 let left=V(-.42,-.10+.145*Math.abs(step),-.16+.24*step)
 let right=V(.47,.19,-.20),tilt=0,turn=0
 const recoil=Math.max(0,.14-(ctx.time-ctx.last)*1.26)
 ctx.player.head.rotation.x=drink?.37*v:using?-.095*v:ctx.front?0:ctx.pitch*.39
 if(!ctx.active){
  tilt=ctx.front?.18:ctx.pitch*.74+recoil
  right.set(.46,.50+.66*Math.sin(tilt),-.60*Math.cos(tilt))
 }else if(ctx.active===1){
  turn=-.72*v
  right.lerp(V(.028,.692,-.213),v)
  tip.material.color.setHex(v>.8?0xffbd5d:0xff4508)
  if(ctx.time>=ctx.nextSmoke){
   let exhale=smoke&&age>1.45&&age<2.35
   const start=exhale?ctx.player.head.localToWorld(V(.025,-.077,-.202)):tip.getWorldPosition(V())
   ctx.particle(start,start,exhale?1.13:.72,true)
   if(exhale){
    let puff=ctx.fx[ctx.fx.length-1];puff.drift=V(.12,.13,-.64).applyAxisAngle(V(0,1,0),ctx.yaw)
    puff.obj.scale.setScalar(.075)
   }
   ctx.nextSmoke=ctx.time+(exhale?.046:.124)
  }
 }else if(ctx.active===2){
  turn=-.62*v
  tilt=v*(1.7+.065*Math.sin(age*11))
  const mouth=V(0,-.102,-.189).applyAxisAngle(V(1,0,0),ctx.player.head.rotation.x).add(ctx.player.head.position)
  right.lerp(mouth.sub(V(-.013,.381,0).applyEuler(new T.Euler(tilt,turn,0,'YXZ'))),v)
 }else{
  if(eat){
   left.lerp(V(.078,.394,-.566),smooth(age/.36)*smooth((1.65-age)/.53))
   left.lerp(V(-.07,.685,-.184),smooth((age-.35)/.42)*smooth((1.33-age)/.36))
   if(age>.88&&!ate){ate=true;buckets--;updateInventory()}
  }
 }
 if((ctx.active===1||ctx.active===2)&&ctx.time-ctx.throwStart<.79){
  const f=ctx.time-ctx.throwStart
  right.lerp(V(.52,.82,-.10),smooth(f/.125)*smooth((.235-f)/.11))
  right.lerp(V(.52,.62,-.45),smooth((f-.13)/.104)*smooth((.79-f)/.51))
  tilt=-.32
 }
 if(ctx.fistsMode){
  tilt=0;turn=0
  left.lerp(V(-.40,.46,-.33),.9);right.lerp(V(.40,.48,-.33),.9)
  if(ctx.playerBlocking){left.lerp(V(-.28,.58,-.46),.85);right.lerp(V(.28,.60,-.46),.85)}
  if(ctx.playerPunch){
   const k=clamp(ctx.playerPunch.t/ctx.playerPunch.dur,0,1)
   const ext=smooth(clamp((k-.16)/.3,0,1))*smooth(clamp((1-k)/.24,0,1))
   const wind=smooth(clamp(k/.18,0,1))*(1-ext)
   if(ctx.playerPunch.arm===0){
    left.lerp(V(-.40,.60+wind*.06,-.84),ext);left.lerp(V(-.42,.56,-.27),wind)
    right.lerp(V(.40,.44,-.30),.8)
   }else{
    right.lerp(V(.40,.61+wind*.06,-.84),ext);right.lerp(V(.42,.56,-.28),wind)
    left.lerp(V(-.40,.44,-.30),.8)
   }
  }
 }
 bite.visible=!ctx.fistsMode&&eat&&age>.33&&age<.91
 if(ctx.playerCuffed){left.set(-.155,.25,.385);right.set(.155,.25,.385);tilt=0;turn=0;ctx.player.head.rotation.x=0;bite.visible=false}
 bend(ctx.player.arms[0],left)
 bend(ctx.player.arms[1],right,tilt,turn)
 if(using&&age>(smoke?2.48:1.72)){
  using=0
  if(eat&&!buckets)ctx.equip(0)
 }
}
function updateInventory(){
 $('money').textContent=cash+' $'
 $('bucketSlot').hidden=!buckets
 $('bucketCount').textContent='×'+buckets
 $('inv').hidden=!!ctx.driving
 $('dash').hidden=!ctx.driving
 $('actionText').textContent=ctx.fistsMode?'Boxen · Linksklick schlagen, Rechtsklick blocken':['Schiessen','Rauchen · Rechtsklick werfen','Trinken · Rechtsklick werfen','Essen'][ctx.active]
}
function playerPunchStart(){
 if(ctx.playerPunchCd>0||ctx.playerPunch||ctx.bustedState||ctx.driving)return
 const sev=ctx.playerLimb.severed
 if(sev.armL&&sev.armR){ctx.msg('Keine Arme mehr zum Boxen.');return}
 let arm=ctx.playerPunchArm
 if(sev[arm?'armR':'armL'])arm=arm?0:1
 ctx.playerPunchArm=arm?0:1
 ctx.playerPunch={t:0,dur:.33,arm,hit:false}
 ctx.playerPunchCd=.4+rnd()*.07;ctx.playerPunchT=ctx.time
 ctx.breath(.015,.11,false)
}
function playerCombatTick(dt){
 ctx.playerPunchCd=Math.max(0,ctx.playerPunchCd-dt)
 if(!ctx.fistsMode)ctx.playerBlocking=false
 if(ctx.playerPunch){
  const pp=ctx.playerPunch;pp.t+=dt
  if(!pp.hit&&pp.t>=.16){pp.hit=true;playerPunchHit(pp)}
  if(pp.t>=pp.dur)ctx.playerPunch=null
 }
}
function playerPunchHit(pp){
 const fx=-Math.sin(ctx.yaw),fz=-Math.cos(ctx.yaw)
 let best=null,bd=99
 for(const o of ctx.people){
  if(!o||o.down||o.burning||o.crawl||!o.body.visible)continue
  if(o.isCop&&o.copState==='car')continue
  const q=o.body.position;if(Math.abs(q.y-ctx.p.y)>2.2)continue
  const dx=q.x-ctx.p.x,dz=q.z-ctx.p.z,d=Math.hypot(dx,dz)
  if(d>2.8)continue
  const dot=(dx*fx+dz*fz)/(d||1)
  if(d>1.15&&dot<.32)continue
  if(d<bd){bd=d;best=o}
 }
 if(!best){ctx.breath(.02,.07,false);return}
 ctx.hit=ctx.time
 ctx.npcTakePunch(best,20+rnd()*8+(pp.arm?2:0),pp.arm,fx,fz)
}
let lastHint='',lastHintText='',lastNoKey=false
function hints(){
 if(ctx.driving)$('speed').textContent=ctx.driveSpeed()
 if(typeof ctx.arrest!=='undefined'&&ctx.arrest.active){$('prompt').hidden=true;lastHint='';lastHintText='';return}
 const barber=!ctx.driving&&atBarber()
 const t=ctx.interactionTarget()
 let hint='',text='',noKey=false
 if(t&&(ctx.driving||jump<=0)){hint=t.hint;text=t.text}
 else if(!ctx.driving&&jump>0){}
 if(!hint&&!text){if(barber){hint='B';text='Kleidershop · Outfit & Frisur'}else if(!ctx.driving&&jump<=0){const nm=ctx.msNearName();if(nm){text=nm;noKey=true}}}
 if(hint===lastHint&&text===lastHintText&&noKey===lastNoKey)return
 lastHint=hint;lastHintText=text;lastNoKey=noKey
 $('prompt').hidden=!hint&&!text
 $('promptKey').hidden=!hint||noKey
 $('promptKey').textContent=hint
 $('promptText').textContent=text
}
function walk(dt){
 const x=Number(!!ctx.keys.KeyD)-Number(!!ctx.keys.KeyA),z=Number(!!ctx.keys.KeyS)-Number(!!ctx.keys.KeyW)
 const moving=!!(x||z),fast=moving&&(ctx.keys.ShiftLeft||ctx.keys.ShiftRight)&&!ctx.playerBlocking&&ctx.playerLimp<.2
 sprint+=((fast?1:0)-sprint)*(1-Math.exp(-dt*8))
 const limpMul=1-ctx.playerLimp*.42,blockMul=ctx.playerBlocking?.52:1
 const step=V(x,0,z).normalize().applyAxisAngle(V(0,1,0),ctx.yaw).multiplyScalar((fast?5.6:3.85)*dt*limpMul*blockMul)
 const parts=Math.max(1,Math.ceil(step.length()/.14))
 for(let i=0;i<parts;i++)ctx.move(ctx.player.body,step.x/parts,step.z/parts)
 ctx.player.body.rotation.y=ctx.yaw
 ctx.stride(ctx.player,moving?3.55+sprint*2.05:0,dt)
 if(jumpSpeed||jump){
  jump+=jumpSpeed*dt-10.25*dt*dt;jumpSpeed-=20.5*dt
  if(jump<=0){jump=jumpSpeed=0;ctx.beep(74,.105)}
 }
 const t=clamp(jump*2.7,0,1)
 ctx.player.rig.position.y+=jump
 ctx.player.shadow.material.opacity=.35-.19*t
 ctx.player.legs.forEach(({leg,shin},i)=>{
  leg.rotation.x=T.MathUtils.lerp(leg.rotation.x,i?.96:.18,t)
  shin.rotation.x=T.MathUtils.lerp(shin.rotation.x,i?-.94:-.84,t)
 })
 pose(dt,moving)
}
  Object.defineProperties(ctx, {
    "HAIR_PRICE": { configurable: true, enumerable: true, get: () => HAIR_PRICE, set: v => { HAIR_PRICE = v } },
    "HAIR_STYLES": { configurable: true, enumerable: true, get: () => HAIR_STYLES, set: v => { HAIR_STYLES = v } },
    "OUTFITS": { configurable: true, enumerable: true, get: () => OUTFITS, set: v => { OUTFITS = v } },
    "OUTFIT_PRICE": { configurable: true, enumerable: true, get: () => OUTFIT_PRICE, set: v => { OUTFIT_PRICE = v } },
    "applyHair": { configurable: true, enumerable: true, get: () => applyHair, set: v => { applyHair = v } },
    "applyHairTo": { configurable: true, enumerable: true, get: () => applyHairTo, set: v => { applyHairTo = v } },
    "applyOutfit": { configurable: true, enumerable: true, get: () => applyOutfit, set: v => { applyOutfit = v } },
    "applyOutfitTo": { configurable: true, enumerable: true, get: () => applyOutfitTo, set: v => { applyOutfitTo = v } },
    "atBarber": { configurable: true, enumerable: true, get: () => atBarber, set: v => { atBarber = v } },
    "atShop": { configurable: true, enumerable: true, get: () => atShop, set: v => { atShop = v } },
    "atSuperCashier": { configurable: true, enumerable: true, get: () => atSuperCashier, set: v => { atSuperCashier = v } },
    "ate": { configurable: true, enumerable: true, get: () => ate, set: v => { ate = v } },
    "axisDown": { configurable: true, enumerable: true, get: () => axisDown, set: v => { axisDown = v } },
    "barberStation": { configurable: true, enumerable: true, get: () => barberStation, set: v => { barberStation = v } },
    "bend": { configurable: true, enumerable: true, get: () => bend, set: v => { bend = v } },
    "bite": { configurable: true, enumerable: true, get: () => bite, set: v => { bite = v } },
    "bottle": { configurable: true, enumerable: true, get: () => bottle, set: v => { bottle = v } },
    "bucket": { configurable: true, enumerable: true, get: () => bucket, set: v => { bucket = v } },
    "buckets": { configurable: true, enumerable: true, get: () => buckets, set: v => { buckets = v } },
    "buy": { configurable: true, enumerable: true, get: () => buy, set: v => { buy = v } },
    "buyHair": { configurable: true, enumerable: true, get: () => buyHair, set: v => { buyHair = v } },
    "buyOutfit": { configurable: true, enumerable: true, get: () => buyOutfit, set: v => { buyOutfit = v } },
    "buySuper": { configurable: true, enumerable: true, get: () => buySuper, set: v => { buySuper = v } },
    "cash": { configurable: true, enumerable: true, get: () => cash, set: v => { cash = v } },
    "changeOutfit": { configurable: true, enumerable: true, get: () => changeOutfit, set: v => { changeOutfit = v } },
    "cig": { configurable: true, enumerable: true, get: () => cig, set: v => { cig = v } },
    "closeClothShop": { configurable: true, enumerable: true, get: () => closeClothShop, set: v => { closeClothShop = v } },
    "clothOpen": { configurable: true, enumerable: true, get: () => clothOpen, set: v => { clothOpen = v } },
    "clothUnlock": { configurable: true, enumerable: true, get: () => clothUnlock, set: v => { clothUnlock = v } },
    "cost": { configurable: true, enumerable: true, get: () => cost, set: v => { cost = v } },
    "counter": { configurable: true, enumerable: true, get: () => counter, set: v => { counter = v } },
    "currentHair": { configurable: true, enumerable: true, get: () => currentHair, set: v => { currentHair = v } },
    "currentOutfit": { configurable: true, enumerable: true, get: () => currentOutfit, set: v => { currentOutfit = v } },
    "flash": { configurable: true, enumerable: true, get: () => flash, set: v => { flash = v } },
    "gun": { configurable: true, enumerable: true, get: () => gun, set: v => { gun = v } },
    "hairExtras": { configurable: true, enumerable: true, get: () => hairExtras, set: v => { hairExtras = v } },
    "hand": { configurable: true, enumerable: true, get: () => hand, set: v => { hand = v } },
    "hints": { configurable: true, enumerable: true, get: () => hints, set: v => { hints = v } },
    "jump": { configurable: true, enumerable: true, get: () => jump, set: v => { jump = v } },
    "jumpSpeed": { configurable: true, enumerable: true, get: () => jumpSpeed, set: v => { jumpSpeed = v } },
    "lastHint": { configurable: true, enumerable: true, get: () => lastHint, set: v => { lastHint = v } },
    "lastHintText": { configurable: true, enumerable: true, get: () => lastHintText, set: v => { lastHintText = v } },
    "lastNoKey": { configurable: true, enumerable: true, get: () => lastNoKey, set: v => { lastNoKey = v } },
    "makeAvatarHandItems": { configurable: true, enumerable: true, get: () => makeAvatarHandItems, set: v => { makeAvatarHandItems = v } },
    "makeHairExtras": { configurable: true, enumerable: true, get: () => makeHairExtras, set: v => { makeHairExtras = v } },
    "openClothShop": { configurable: true, enumerable: true, get: () => openClothShop, set: v => { openClothShop = v } },
    "playerAimRay": { configurable: true, enumerable: true, get: () => playerAimRay, set: v => { playerAimRay = v } },
    "playerCombatTick": { configurable: true, enumerable: true, get: () => playerCombatTick, set: v => { playerCombatTick = v } },
    "playerLook": { configurable: true, enumerable: true, get: () => playerLook, set: v => { playerLook = v } },
    "playerPunchHit": { configurable: true, enumerable: true, get: () => playerPunchHit, set: v => { playerPunchHit = v } },
    "playerPunchStart": { configurable: true, enumerable: true, get: () => playerPunchStart, set: v => { playerPunchStart = v } },
    "pose": { configurable: true, enumerable: true, get: () => pose, set: v => { pose = v } },
    "refreshClothPanel": { configurable: true, enumerable: true, get: () => refreshClothPanel, set: v => { refreshClothPanel = v } },
    "setAvatarItems": { configurable: true, enumerable: true, get: () => setAvatarItems, set: v => { setAvatarItems = v } },
    "smooth": { configurable: true, enumerable: true, get: () => smooth, set: v => { smooth = v } },
    "sprint": { configurable: true, enumerable: true, get: () => sprint, set: v => { sprint = v } },
    "tip": { configurable: true, enumerable: true, get: () => tip, set: v => { tip = v } },
    "updateInventory": { configurable: true, enumerable: true, get: () => updateInventory, set: v => { updateInventory = v } },
    "useItem": { configurable: true, enumerable: true, get: () => useItem, set: v => { useItem = v } },
    "useStart": { configurable: true, enumerable: true, get: () => useStart, set: v => { useStart = v } },
    "using": { configurable: true, enumerable: true, get: () => using, set: v => { using = v } },
    "walk": { configurable: true, enumerable: true, get: () => walk, set: v => { walk = v } },
  })
}
