// world-landmarks: aus dem frueheren Monolith extrahiert. Spielzustand kommt ueber ctx.
import { PI, T, scene, box, oval, mesh, cube, tube, V } from '../render/core.js'
import { rnd, pick, rng, createRng } from '../core/rng.js'

export function install(ctx) {

const GARAGE={x:-13,z:13,bayX:-4.6,bayZ:13,doorX:-7.16,doorZ:13,doorHalf:2.0,doorH:2.95,open:0,target:0,slats:null,doorCol:null,doorColOn:true,park:{x:-12.6,z:13}}
function garageBuilding(x,z){
 ctx.MAP.garage={x:GARAGE.bayX,z:GARAGE.bayZ,bx:x,bz:z}
 ctx.MAP.parking.push({x:GARAGE.bayX,z:GARAGE.bayZ,w:3.0,d:5.2,kind:'garage'})
 const X=x,Z=z,h=7.2,east=X+6,wallC=0x8a8f96,trim=0x2b3038,amber=0xd9a021
 const gap0=GARAGE.doorZ-GARAGE.doorHalf,gap1=GARAGE.doorZ+GARAGE.doorHalf,dh=GARAGE.doorH,wh=3.3,wt=.32
 // Obere Geschosse und Dach
 ctx.B(wallC,X,wh+(h-wh)/2,Z,11.99,h-wh,11.99)
 ctx.B(trim,X,h+.12,Z,12.2,.28,12.2)
 ctx.B(amber,east+.04,4.62,Z,.08,.55,5.4)
 ctx.sign('GARAGE','#d9a021',east+.09,5.35,Z,PI/2)
 // Aussenwaende des Erdgeschosses
 ctx.B(wallC,X-5.84,wh/2,Z,wt,wh,12);ctx.addBox(X-5.84,Z,wt,12,0,wh+.1)
 ctx.B(wallC,X,wh/2,Z-5.84,12,wh,wt);ctx.addBox(X,Z-5.84,12,wt,0,wh+.1)
 ctx.B(wallC,X,wh/2,Z+5.84,12,wh,wt);ctx.addBox(X,Z+5.84,12,wt,0,wh+.1)
 // Ostwand mit grosser Toroeffnung
 ctx.B(wallC,east-wt/2,(dh+wh)/2,GARAGE.doorZ,wt,wh-dh,gap1-gap0) // lintel over door
 ctx.B(wallC,east-wt/2,wh/2,(7+gap0)/2,wt,wh,gap0-7)
 ctx.B(wallC,east-wt/2,wh/2,(gap1+19)/2,wt,wh,19-gap1)
 ctx.addBox(east-wt/2,(7+gap0)/2,wt,gap0-7,0,wh+.1)
 ctx.addBox(east-wt/2,(gap1+19)/2,wt,19-gap1,0,wh+.1)
 ctx.addBox(east-wt/2,GARAGE.doorZ,wt,gap1-gap0,0,wh+.1,dh)
 // Torrahmen und Rolltor
 ctx.B(trim,east-.02,dh+.12,GARAGE.doorZ,.3,.26,gap1-gap0+.5)
 for(const zz of [gap0-.1,gap1+.1])ctx.B(trim,east-.02,dh/2,zz,.28,dh,.22)
 const slats=new T.Group();slats.position.set(east-.14,0,GARAGE.doorZ);scene.add(slats)
 for(let i=0;i<8;i++){
  box(slats,i===0?amber:(i%2?0x3d444e:0x464e59),0,.18+i*.345,0,.075,.335,gap1-gap0-.06)
  if(i)box(slats,0x59626d,0,.345+i*.345,0,.085,.025,gap1-gap0-.08)
 }
 GARAGE.slats=slats
 GARAGE.doorCol=ctx.addBox(east-.16,GARAGE.doorZ,.24,gap1-gap0,0,dh)
 GARAGE.doorColOn=true
 // Boden, Decke und Innenwaende
 ctx.B(0x4c525a,X-.2,.12,Z,10.7,.018,10.7)
 ctx.B(0xd6dade,X,3.24,Z,11.4,.12,11.4)
 ctx.B(0xc3c8ce,X-5.66,1.62,Z,.08,2.95,11.1)
 ctx.B(0xc3c8ce,X,1.62,Z-5.66,11.1,2.95,.08)
 ctx.B(0xc3c8ce,X,1.62,Z+5.66,11.1,2.95,.08)
 for(const zz of [(7+gap0)/2,(gap1+19)/2])ctx.B(0xc3c8ce,east-.36,1.62,zz,.08,2.95,zz<(7+gap0)/2+.1?gap0-7:19-gap1)
 ctx.B(amber,X-5.61,1.15,Z,.05,.14,10.9)
 ctx.B(0x4c525a,east-.45,.12,GARAGE.doorZ,1.1,.016,gap1-gap0)
 // Deckenleuchten
 for(const [lx,lz] of [[-15.4,10.6],[-10.5,10.6],[-15.4,15.4],[-10.5,15.4]])ctx.B(0xf5fbff,lx,3.17,lz,1.5,.045,.42)
 // Parkflaeche markieren
 for(const s of [-1,1])ctx.B(amber,X+.25,.132,GARAGE.doorZ+s*1.48,6.6,.008,.11)
 ctx.B(amber,X-2.9,.132,GARAGE.doorZ,.11,.008,2.96)
 // Werkbank an der Nordwand
 const bx=-15.0,bz=8.12
 ctx.B(0x51453a,bx,1.0,bz,5.6,.1,.86);ctx.B(0x2f343c,bx,.52,bz,5.5,.96,.76)
 ctx.addBox(bx,bz,5.6,.86,0,1.06)
 for(let i=0;i<4;i++){ctx.B(0x20252d,bx-2.35+i*1.35,.66,bz+.39,1.25,.7,.08);ctx.B(0x9aa3ae,bx-2.35+i*1.35,.9,bz+.44,.36,.04,.04)}
 ctx.B(0x3a414b,bx-1.7,1.55,bz-.34,2.2,1.0,.08) // Werkzeugwand
 for(let i=0;i<7;i++){const tx=bx-2.5+i*.27;ctx.B([0xb9c2cc,0xd9a021,0x8d2626,0x3e6da8][i%4],tx,1.55+(i%2)*.22,bz-.29,.08,.42-i%3*.06,.05)}
 ctx.B(0xb8342b,bx+2.0,1.22,bz+.02,1.05,.42,.52);ctx.addBox(bx+2.0,bz+.02,1.05,.52,0,1.5) // Werkzeugwagen
 for(let i=0;i<3;i++)ctx.B(0x2a2e35,bx+2.0,1.08+i*.14,bz+.28,.9,.05,.03)
 // Reifenstapel, Oelfaesser und Regal
 for(let i=0;i<3;i++){ctx.C(0x18191d,-17.8,.32+i*.27,16.6,.72,.26,.72);ctx.addCircle(-17.8,16.6,.4,1.1)}
 ctx.B(0x365e9a,-17.9,.62,18.1,.52,.95,.52);ctx.C(0x20242b,-17.9,1.12,18.1,.5,.06,.5);ctx.addBox(-17.9,18.1,.55,.55,0,1.1)
 ctx.B(0x3b4048,-11.2,1.08,18.22,4.3,2.1,.52)
 ctx.addBox(-11.2,18.22,4.3,.52,0,2.2)
 for(let r=0;r<4;r++){ctx.B(0x565d66,-11.2,.42+r*.46,18.2,4.2,.06,.56)
  for(let i=0;i<8;i++)if((i+r)%3!==0)ctx.B([0x9a6a3a,0x2d6f8e,0xb8492f,0x8e978a,0xd0b25a][(i*2+r)%5],-13.05+i*.52,.56+r*.46,18.18,.3,.22,.3)
 }
 // Schild und Zone
 ctx.labelPlane(1.9,.45,'#d9a021','#1b1d22','PRIVATGARAGE',-13.4,2.35,7.36,0)
 // Dach-Kollider ueber dem Markt (Decke bei 3,30 m): Kamera bleibt unter dem Dach.
 ctx.addBox(-13,13,11.8,11.8,0,60,3.05)
 ctx.CUSTOM_ROOMS.push({id:'garage',name:'Privatgarage',x1:-18.6,z1:7.36,x2:-7.36,z2:18.64,cx:-13,cz:13,light:0xffe9c9,power:34})
 // Hof vor dem Tor
 ctx.B(0x333842,GARAGE.bayX-.25,.108,GARAGE.bayZ,3.6,.018,4.6)
 ctx.B(0xe9e5d8,GARAGE.bayX-1.9,.112,GARAGE.bayZ,.12,.014,4.6)
 ctx.B(0xe9e5d8,GARAGE.bayX+1.9,.112,GARAGE.bayZ,.12,.014,4.6)
}
// --- Parkbuchten, grosse Parkplaetze, Supermarkt und Werkstatt ---
const PARK_BAYS=[],PARKED_CARS=[]
const SUPERMARKET={x:95,z:-95},WORKSHOP={x:-95,z:95,serviceBay:null}
const SUPER={x:95,z:-105.7,frontZ:-102.5,backZ:-108.9,x1:82.3,x2:107.7,h:7.0,doorX:95,doorHalf:1.25,doorH:2.7,serve:{x:100.3,z:-102.95},bounds:{x1:82.6,z1:-108.6,x2:107.4,z2:-102.55}}
function lotSign(x,z,kind){
 if(kind==='P'){
  ctx.B(0x1e5fa8,x,2.72,z,.62,1.15,.08);ctx.B(0xffffff,x,2.72,z-.055,.40,.40,.03)
  ctx.B(0x1e5fa8,x-.06,2.74,z-.075,.10,.27,.03);ctx.B(0x1e5fa8,x+.08,2.76,z-.075,.09,.11,.03)
  ctx.B(0x9aa1a8,x,1.25,z,.07,2.2,.07);ctx.addCircle(x,z,.07,3.3)
 }
}
function fence(x1,z1,x2,z2){
 const dx=x2-x1,dz=z2-z1,len=Math.hypot(dx,dz)||1;if(len<.2)return
 const n=Math.max(1,Math.round(len/2.35)),ux=dx/len,uz=dz/len,ry=Math.atan2(ux,uz)
 for(let i=0;i<n;i++){
  const a=((i+.5)/n),cx=x1+dx*a,cz=z1+dz*a,seg=len/n
  ctx.B(0x3d4652,cx,1.08,cz,.07,.07,seg,ry);ctx.B(0x3d4652,cx,.58,cz,.055,.055,seg,ry)
  const ob=ctx.addBox(cx,cz,.16,seg,ry,1.25,.08);ob.fence=true
 }
 for(let i=0;i<=n;i++){const cx=x1+dx*i/n,cz=z1+dz*i/n;ctx.B(0x4a5460,cx,.72,cz,.10,1.2,.10)}
}
function bayLines(x,z,a,w,d,col=0xe9e5d8){
 ctx.B(col,x+w/2,.152,z,.10,.012,d,a);ctx.B(col,x-w/2,.152,z,.10,.012,d,a)
 ctx.B(col,x+Math.sin(a)*(d/2),.152,z+Math.cos(a)*(d/2),w,.012,.10,a)
}
function makeBay(x,z,a,opt={}){
 const w=opt.w||2.7,d=opt.d||5.2
 const bay={id:PARK_BAYS.length,x,z,a,w,d,kind:opt.kind||'curb',pull:opt.pull||null,owner:opt.owner||null,reserved:!!opt.reserved,building:opt.building??null,occupied:null}
 if(!opt.noLines)bayLines(x,z,a,w,d,opt.col||0xe9e5d8)
 PARK_BAYS.push(bay);ctx.MAP.parking.push(bay)
 return bay
}
function parkAtBay(bay,type){
 const c=ctx.car(bay.x,bay.z,0,type||ctx.randomParkedCar())
 if(!c)return null
 c.angle=bay.a;c.body.rotation.y=bay.a;Object.assign(c.bounds,{x:bay.x,z:bay.z,angle:bay.a})
 c.y=ctx.ground(bay.x,bay.z)-.013;c.body.position.set(bay.x,c.y,bay.z)
 c.parked=true;c.parkedBay=bay;c.home={x:bay.x,z:bay.z,angle:bay.a};c.settled=false;c.loose=false;c.abandoned=false;c.vx=c.vz=0;c.speed=0;c.steer=0;c.yawRate=0
 bay.occupied=c;PARKED_CARS.push(c)
 c.locked=true
 return c
}
function roadLanePoint(x,z,fx,fz){
 // Naechster Punkt auf der rechten Fahrspur in Fahrtrichtung.
 const rx=-fz,rz=fx
 if(Math.abs(fx)>=Math.abs(fz)){const rcx=Math.round(x/38)*38;return {x:rcx,z:z+rz*1.85}}
 const rcz=Math.round(z/38)*38;return {x:x+rx*1.85,z:rcz}
}
function pocketSlot(x,z,dx,dz,bi,bj){
 const X=x+dx,Z=z+dz,sx=Math.sign(dx),sz=Math.sign(dz),corner=(dx>0?1:0)+(dz>0?2:0)
 if(((bi*7+bj*11+corner*5+3)%7)!==0)return false
 // Drei Parkbuchten in einer Bauluecke, Ausfahrt senkrecht zur nahen Strasse.
 ctx.B(0x343946,X,.128,Z,11.86,.022,11.86)
 for(let k=-2;k<=2;k++)ctx.B(0x46505c,X,.14,Z+k*2.2,.07,.008,11.2)
 const alongX=((bi+bj+corner)%2===0),bays=[]
 if(alongX){
  const bx=X+sx*2.85,ang=-sx*PI/2,fx=sx,fz=0
  const lane=roadLanePoint(bx+fx*14,Z,fx,fz)
  for(let i=-1;i<=1;i++){
   const bz=Z+i*2.95
   const pull=[{x:bx+fx*2.4,z:bz},{x:X+sx*5.55,z:bz},{x:x+sx*15.0,z:bz},{x:x+sx*17.4,z:lane.z},{x:lane.x,z:lane.z}]
   bays.push(makeBay(bx,bz,ang,{kind:'curb',pull,owner:{slot:[x,z,dx,dz]}}))
  }
  lotSign(X-sx*5.35,Z+sz*5.28,'P')
  fence(X-sx*5.5,Z-sz*5.82,X+sx*5.5,Z-sz*5.82)
  fence(X-sx*5.5,Z+sz*5.82,X+sx*5.5,Z+sz*5.82)
  for(const s of [-1,1]){const px=X+sx*5.25,pz=Z+s*5.25;ctx.B(0x6c7480,px,.44,pz,.16,.62,.16);ctx.addCircle(px,pz,.09,.62)}
 }else{
  const bz=Z+sz*2.85,ang=sz>0?PI:0,fx=0,fz=sz
  const lane=roadLanePoint(X,bz+fz*14,fx,fz)
  for(let i=-1;i<=1;i++){
   const bx=X+i*2.95
   const pull=[{x:bx,z:bz+fz*2.4},{x:bx,z:Z+sz*5.55},{x:bx,z:z+sz*15.0},{x:lane.x,z:z+sz*17.4},{x:lane.x,z:lane.z}]
   bays.push(makeBay(bx,bz,ang,{kind:'curb',pull,owner:{slot:[x,z,dx,dz]}}))
  }
  lotSign(X+sz*5.35*0+X-sx*5.28,Z-sz*5.35,'P')
  fence(X-sx*5.82,Z-sz*5.5,X-sx*5.82,Z+sz*5.5)
  fence(X+sx*5.82,Z-sz*5.5,X+sx*5.82,Z+sz*5.5)
  for(const s of [-1,1]){const px=X+s*5.25,pz=Z+sz*5.25;ctx.B(0x6c7480,px,.44,pz,.16,.62,.16);ctx.addCircle(px,pz,.09,.62)}
 }
 if(rnd()<.62)parkAtBay(bays[pick([0,1,2])],ctx.randomParkedCar())
 return true
}
function buildSupermarket(x,z,back){
 const W=25.4,H=7.0,D=6.4,bx=x,bz=z+back*10.7,fz=bz-back*D/2,rz=bz+back*D/2,left=bx-W/2,right=bx+W/2,lowH=3.35,wt=.3
 const wallC=0xe9e7e0,green=0x1f7a3d,trim=0x30363d,doorX=SUPER.doorX,gap0=doorX-SUPER.doorHalf,gap1=doorX+SUPER.doorHalf
 // Gebaeude-Metadaten und obere Etage
 ctx.buildings.push({x:bx,z:bz,w:W/2,d:D/2,h:H,shop:null})
 ctx.B(wallC,bx,lowH+(H-lowH)/2,bz,W,H-lowH,D)
 ctx.B(green,bx,H+.10,bz,W+.25,.26,D+.25)
 ctx.B(0xcfd4d8,bx-8.2,H+.42,bz+.8,2.4,.5,1.8);ctx.B(0xcfd4d8,bx+8.7,H+.42,bz-1.1,2.0,.5,1.6)
 // Waende West/Ost/Rueckwand
 ctx.B(wallC,left+wt/2,lowH/2,bz,wt,lowH,D);ctx.addBox(left+wt/2,bz,wt,D,0,lowH+.1)
 ctx.B(wallC,right-wt/2,lowH/2,bz,wt,lowH,D);ctx.addBox(right-wt/2,bz,wt,D,0,lowH+.1)
 ctx.B(wallC,bx,lowH/2,rz-back*wt/2,W,lowH,wt);ctx.addBox(bx,rz-back*wt/2,W,wt,0,lowH+.1)
 // Frontwand: Sockel, Sturz, Pfeiler und Schaufenster
 const zFace=fz+back*wt/2
 for(const [a,b] of [[left,gap0],[gap1,right]]){
  const len=b-a,cx=(a+b)/2
  ctx.B(0xcfd6db,cx,.38,zFace,len,.52,wt)
  ctx.addBox(cx,zFace,len,wt,0,lowH+.1)
 }
 ctx.addBox(doorX,zFace,gap1-gap0,wt,0,lowH+.1,SUPER.doorH)
 ctx.B(0xcfd6db,doorX,SUPER.doorH+.4,zFace,gap1-gap0+.5,lowH-SUPER.doorH-.1,wt)
 ctx.B(0xcfd6db,left+.24,lowH/2,zFace,.48,lowH,wt+.12);ctx.B(0xcfd6db,right-.24,lowH/2,zFace,.48,lowH,wt+.12)
 ctx.B(0xcfd6db,gap0-.26,lowH/2,zFace,.42,lowH,wt+.12);ctx.B(0xcfd6db,gap1+.26,lowH/2,zFace,.42,lowH,wt+.12)
 // Gruene Schaufensterfront und Schriftzug
 ctx.B(green,bx,3.22,fz+.055,W+.08,.95,.14)
 ctx.sign('SUPERMARKT','#1f7a3d',bx,3.23,fz+.14,0)
 const paneC=[[85.05,3.2],[88.45,3.2],[91.85,3.2],[98.15,3.2],[101.55,3.2],[104.95,3.2]]
 for(const [px,w] of paneC)ctx.storefrontPanes.push({x:px,y:1.68,z:fz+.02,a:0,w,h:2.18})
 for(const px of [83.45,86.75,90.15,93.55,96.45,99.85,103.25,106.65]){
  ctx.B(trim,px,1.72,fz+.045,.16,2.3,.12);ctx.B(trim,px,2.93,fz+.045,.2,.08,.14)
 }
 for(const [px] of paneC)ctx.B(trim,px,.57,fz+.04,3.2,.09,.12)
 // Automatische Schiebetuer
 ctx.B(trim,gap0-.06,SUPER.doorH/2,fz+.05,.16,SUPER.doorH,.2);ctx.B(trim,gap1+.06,SUPER.doorH/2,fz+.05,.16,SUPER.doorH,.2)
 ctx.B(trim,doorX,SUPER.doorH+.06,fz+.05,gap1-gap0+.28,.16,.2)
 ctx.addAutoDoorPair(doorX,fz+.07,1.27,0,0,1,1,0,1.1,.55)
 // Boden: helle Schachbrettfliesen
 const ix0=left+wt,ix1=right-wt,iz0=rz+wt,iz1=fz-wt
 for(let ix=0;ix<16;ix++)for(let iz=0;iz<4;iz++){
  const tw=(ix1-ix0)/16,td=(iz1-iz0)/4
  ctx.B((ix+iz)%2?0xe8ebee:0xd5dbe0,ix0+tw*(ix+.5),.119,iz0+td*(iz+.5),tw-.03,.014,td-.03)
 }
 ctx.B(0x46505a,doorX,.131,fz-.9,2.3,.012,1.5) // Fussmatte
 // Decke und Leuchtbaender
 ctx.B(0xeef1f3,bx,3.30,bz,(ix1-ix0),.1,(iz1-iz0))
 for(const lz of [-104.0,-107.25])for(let lx=86;lx<=104;lx+=4.5)ctx.B(0xf6fbff,lx,3.225,lz,2.0,.045,.4)
 for(const lz of [-104.0,-107.25])for(let lx=86;lx<=104;lx+=4.5)ctx.B(0x515a64,lx,3.245,lz,2.14,.025,.5)
 // Obst- und Aktionsinsel links
 const ptx=87.4,ptz=-104.05
 ctx.B(0x7d5536,ptx,.47,ptz,6.0,.7,1.0);ctx.B(0x9c7048,ptx,.85,ptz,6.14,.07,1.08)
 for(let i=0;i<5;i++){
  const gx=ptx-2.35+i*1.18
  ctx.B(0x9a7448,gx,.98,ptz,.98,.19,.72)
  for(let k=0;k<6;k++)oval(scene,[0xc73b2d,0xe7a72e,0x76a842,0x5a9c3d,0xd84a32,0xe9d5a5][(i*3+k)%6],gx-.36+(k%3)*.36,1.11+Math.floor(k/3)*.08,ptz-.15+Math.floor(k/3)*.28,.22,.2,.22)
 }
 ctx.addBox(ptx,ptz,6.0,1.0,0,.98)
 ctx.labelPlane(1.2,.36,'#fff4db','#1f7a3d','FRISCH',ptx,.72,ptz+.52,0)
 // Aktionsstapel rechts vorn
 const dtx=104.9,dtz=-104.05
 for(let r=0;r<3;r++)for(let i=0;i<4;i++)ctx.B([0xc8362d,0xe9b23a,0x2f6f9e,0x5a9c3d][(i+r)%4],dtx-.84+i*.56,.36+r*.42,dtz,.5,.4,.72)
 ctx.addBox(dtx,dtz,2.35,1.0,0,1.2)
 ctx.labelPlane(1.4,.4,'#c8362d','#fff4db','AKTION',dtx,1.34,dtz,0)
 // Gondelregale
 function gondola(cx,cz,len){
  ctx.addBox(cx,cz,len,.95,0,1.82)
  ctx.B(0x3a4048,cx,.25,cz,len,.24,.95);ctx.B(0x30353c,cx,1.0,cz,len,1.6,.1);ctx.B(0x4c545e,cx,1.82,cz,len,.07,1.0)
  const pal=[0xd94a32,0xe9b23a,0x2f7a9e,0x4e9d55,0xe7dfcc,0x8d58b8,0xc73b2d,0x2d8f7a,0xf0be3a,0x6e5a9a]
  for(const s of [-1,1]){
   for(const by of [.52,.87,1.22,1.55])ctx.B(0x9aa3ae,cx,by,cz+s*.43,len,.045,.36)
   for(let r=0;r<4;r++)for(let i=0;i<Math.floor(len/.31);i++){
    if((i*3+r*5+Math.round(cx))%7===0)continue
    const gx=cx-len/2+.24+i*.31,gy=[.70,1.05,1.40,1.69][r],c=pal[(i*2+r*3+Math.round(cz))%pal.length]
    ctx.B(c,gx,gy,cz+s*.415,.23,.25,.14);ctx.B(0xf5f2e9,gx,gy-.02,cz+s*.49,.17,.09,.02)
   }
  }
 }
 gondola(89.2,-106.25,5.5);gondola(100.8,-106.25,5.5)
 // Kuehlregale an der Rueckwand
 function fridgeRow(cx,len){
  ctx.addBox(cx,-108.3,len,.62,0,2.38)
  ctx.B(0xd6dde3,cx,1.24,-108.31,len,2.22,.58);ctx.B(0x7d8994,cx,2.4,-108.28,len,.1,.68);ctx.B(0x505a64,cx,.22,-108.27,len,.18,.64)
  const n=Math.max(2,Math.round(len/.95)),sec=len/n,pal=[0xd94a32,0xe9b23a,0x2f7a9e,0x4e9d55,0xe7dfcc,0xf0be3a,0x8d58b8]
  for(let i=0;i<n;i++){
   const dx=cx-len/2+sec*(i+.5)
   ctx.B(0x1d2a35,dx,1.32,-108.0,sec-.07,1.82,.06);ctx.B(0xe8f7ff,dx,1.32,-107.96,sec-.18,1.7,.02)
   for(let r=0;r<4;r++){
    ctx.B(0xbbc7d1,dx,.64+r*.44,-107.93,sec-.12,.04,.08)
    for(let k=0;k<4;k++)ctx.B(pal[(i+r+k*2)%pal.length],dx-(sec-.26)/2+k*(sec-.26)/3,.78+r*.43,-107.9,.13,.21,.1)
   }
   ctx.B(0xc8d0d8,dx+sec*.32,1.34,-107.9,.045,.5,.07)
  }
 }
 fridgeRow(87.0,7.4);fridgeRow(102.8,7.4)
 // Aktionspalette vor der Rueckwand
 for(let r=0;r<2;r++)for(let i=0;i<4;i++)ctx.B([0xd94a32,0x2f7a9e,0xe9b23a,0x4e9d55][(i+r)%4],93.65+i*.55,.36+r*.42,-108.16,.5,.4,.64)
 ctx.addBox(94.5,-108.16,2.3,.7,0,1.0)
 ctx.labelPlane(3.2,.9,'#1f7a3d','#ffffff','WOCHEN-ANGEBOTE',95.6,2.3,-108.57,0)
 // Kasse rechts vom Eingang
 const kx=100.9,kz=-104.05
 ctx.B(0x2f7a4c,kx,.6,kz,3.3,.92,.74);ctx.B(0x1f5635,kx,.2,kz,3.38,.16,.8);ctx.B(0xe1e5e8,kx,1.08,kz,3.5,.08,.9)
 ctx.B(0x2a2f35,kx-1.05,1.13,kz,1.55,.03,.5);ctx.B(0x8f9aa3,kx-1.05,1.16,kz,.08,.05,.56)
 ctx.B(0x262c34,kx+.95,1.42,kz,.46,.52,.42);ctx.B(0x8fd4e8,kx+.95,1.48,kz+.22,.32,.22,.03)
 ctx.B(0x2a2f35,kx-.05,1.32,kz,.06,.44,.05);ctx.B(0x293e52,kx-.05,1.14,kz,.95,.13,.08)
 ctx.labelPlane(1.35,.42,'#1f7a3d','#ffffff','KASSE',kx,2.6,kz+.25,0)
 ctx.addBox(kx,kz,3.4,.82,0,1.14)
 // Einkaufskoerbe und Poster
 ctx.B(0x2f6f9e,92.65,.42,-103.0,.66,.56,.48);ctx.B(0x1d4f78,92.65,.72,-103.0,.7,.05,.52);ctx.B(0xc8d0d8,92.65,.76,-103.0,.22,.04,.04);ctx.addBox(92.65,-103.0,.68,.5,0,.78)
 ctx.B(0x2f6f9e,97.15,.42,-102.95,.66,.56,.48);ctx.B(0x1d4f78,97.15,.72,-102.95,.7,.05,.52);ctx.B(0xc8d0d8,97.15,.76,-102.95,.22,.04,.04);ctx.addBox(97.15,-102.95,.68,.5,0,.78)
 ctx.labelPlane(2.6,.9,'#c8362d','#ffffff','WOCHEN-ANGEBOTE',left+wt+.04,2.05,-105.4,PI/2)
 ctx.labelPlane(1.8,.6,'#1f7a3d','#ffffff','SUPERMARKT',left+wt+.04,2.75,-105.4,PI/2)
 // Kassierer
 ctx.makeVendor(100.35,-104.95,PI,{shirt:0x2f7a4c,pants:0x242b33,cap:0x1f5635,brim:0x1f5635,apron:0x1f5635,accent:0xf6f1df,skin:0xc98f68,hair:0x241a15,badge:true})
 // Dach-Kollider ueber dem Supermarkt (Decke bei 3,30 m).
 ctx.addBox(bx,bz,W,D,0,60,3.12)
 ctx.CUSTOM_ROOMS.push({id:'super',name:'Supermarkt',x1:left+wt,z1:rz+wt,x2:right-wt,z2:fz-.05,cx:bx,cz:bz,light:0xf2f7ff,power:36})
}

function lotBuildingVisual(x,z,back,kind){
 if(kind==='super'){buildSupermarket(x,z,back);return}
 const superM=false,W=25.4,H=6.4,D=6.4
 const bx=x,bz=z+back*10.7,front=z+back*(10.7-D/2)
 const ob=ctx.addBox(bx,bz,W,D,0,H);ctx.buildings.push({x:bx,z:bz,w:W/2,d:D/2,h:H,shop:null})
 ctx.B(superM?0xe9e7e0:0x8f959c,bx,H/2,bz,W,H,D)
 ctx.B(superM?0x1f7a3d:0xd18a1f,bx,H+.10,bz,W+.25,.26,D+.25)
 for(let i=-4;i<=4;i++){
  if(i===0)continue
  ctx.B(superM?0x9fcfd8:0x6f818c,bx+i*2.55,2.25,front+back*.07,1.95,2.55,.12)
  ctx.B(0x2c3238,bx+i*2.55,3.62,front+back*.09,2.05,.12,.15)
  ctx.B(0x2c3238,bx+i*2.55-.98,2.2,front+back*.09,.10,2.7,.08)
  ctx.B(0x2c3238,bx+i*2.55+.98,2.2,front+back*.09,.10,2.7,.08)
 }
 ctx.B(0x151b21,bx,1.55,front+back*.05,2.4,3.0,.16)
 ctx.B(superM?0x2f8f52:0xd18a1f,bx,3.25,front+back*.10,3.0,.24,.14)
 ctx.B(0xd8dde2,bx,4.0,front+back*.12,4.2,.12,.12)
 const txt=superM?'SUPERMARKT':'WERKSTATT',col=superM?'#1f7a3d':'#b06f12'
 ctx.sign(txt,col,bx,H-.82,front+back*.20,back<0?0:PI)
 if(!superM){
  for(let k=0;k<7;k++)ctx.B(0x3a4048,bx-7.8,.35+k*.45,front-back*.03,5.6,.06,.12)
  ctx.B(0xd18a1f,bx-7.8,3.42,front-back*.08,6.2,.18,.16)
 }else{
  ctx.B(0xcfd4d8,bx+7.6,1.2,front+back*.12,5.8,2.2,.12)
  ctx.B(0x1f7a3d,bx+7.6,2.5,front+back*.18,6.0,.34,.16)
 }
}
function bigLotBlock(x,z,kind){
 const superM=kind==='super',back=superM?-1:1
 ctx.layPavement(x,z)
 for(let s of [-1,1]){
  ctx.B(0xe1d5bf,x+s*14.14,.082,z,.15,.1,28.4)
  ctx.B(0xe1d5bf,x,.082,z+s*14.14,28.4,.1,.15)
 }
 // Teerflaeche des Parkplatzes inkl. Zufahrten ueber den Gehweg.
 const lotZ=z-back*1.2,aisleZ=z-back*2.2,laneX=x+10.2,farExitZ=z-back*19
 ctx.B(0x333842,x,.126,lotZ,25.4,.022,20.6)
 ctx.B(0x333842,x+16.1,.126,aisleZ,6.6,.022,4.8)
 ctx.B(0x333842,laneX,.126,z-back*14.7,4.8,.022,7.4)
 // Fahrbahnmarkierungen, Mittelachse und Parkbuchten.
 for(let i=-5;i<=5;i++)if(i!==0)ctx.B(0xd9dde2,x+i*2.1,.143,aisleZ,.9,.012,.09)
 for(let k=-1;k<=1;k++)ctx.B(0xd9dde2,laneX-1.6,.143,aisleZ+k*3.0,.8,.012,.09)
 ctx.B(0xd9dde2,laneX,.143,aisleZ-4.0,.09,.012,6.0)
 lotBuildingVisual(x,z,back,kind)
 const nearBx=superM?-11:-9.8,farBx=superM?-8.6:-9.8
 const nearCount=superM?8:7
 for(let i=0;i<nearCount;i++){
  const bx=x+nearBx+i*2.85,bz=z+back*4.9,a=back<0?PI:0
  const bay=makeBay(bx,bz,a,{kind:superM?'supermarkt':'werkstatt',building:kind})
  bay.pull=[{x:bx,z:bz+(back<0?2.15:-2.15)},{x:bx,z:aisleZ},{x:laneX-1.5,z:aisleZ},{x:laneX,z:aisleZ-back*1.3},{x:laneX,z:farExitZ+back*2.0},{x:laneX,z:farExitZ+back*.4},{x:laneX+back*8.5,z:farExitZ+back*2.02}]
     if(superM){if(rnd()<.72)parkAtBay(bay,ctx.randomParkedCar())}
   else if(i===0){bay.reserved=true;bay.kind='werkstatt-service';WORKSHOP.serviceBay=bay;bayLines(bx,bz,a,2.9,5.4,0xe0a52a)}
   else if(rnd()<.42)parkAtBay(bay,ctx.randomParkedCar())

 }
 for(let i=0;i<6;i++){
  const bx=x+farBx+i*2.85,bz=z-back*8.85,a=back<0?0:PI
  const bay=makeBay(bx,bz,a,{kind:superM?'supermarkt':'werkstatt',building:kind})
  bay.pull=[{x:bx,z:bz+(back<0?-2.15:2.15)},{x:bx,z:aisleZ},{x:laneX-1.5,z:aisleZ},{x:laneX,z:aisleZ-back*1.3},{x:laneX,z:farExitZ+back*2.0},{x:laneX,z:farExitZ+back*.4},{x:laneX+back*8.5,z:farExitZ+back*2.02}]
     if(superM){if(rnd()<.55)parkAtBay(bay,ctx.randomParkedCar())}
   else if(rnd()<.38)parkAtBay(bay,ctx.randomParkedCar())

 }
 lotSign(x+12.55,z-back*11.9,'P');lotSign(x-12.55,z-back*11.95,'P')
 ctx.B(0xd9dde2,laneX,.143,aisleZ,.16,.008,19.4)
 ctx.B(0xd9dde2,laneX-1.4,.143,lotZ,.08,.008,19.4)
 ctx.B(0xd9dde2,x-1.2,.143,back<0?z-back*7.0:z-back*6.8,2.4,.012,4.2)
 fence(x-13.25,z+back*6.6,x-13.25,z-back*11.5)
 fence(x-13.25,z-back*12.95,laneX-2.5,z-back*12.95)
 fence(laneX+2.5,z-back*12.95,x+13.0,z-back*12.95)
 if(superM)SUPERMARKET.lot={x,z:lotZ,aisleZ,laneX,bays:PARK_BAYS.filter(b=>b.kind==='supermarkt')}
 else WORKSHOP.lot={x,z:lotZ,aisleZ,laneX,bays:PARK_BAYS.filter(b=>b.kind==='werkstatt'||b.kind==='werkstatt-service')}
}

function block(x,z){
 ctx.layPavement(x,z)
 for(let s of [-1,1]){
 ctx.B(0xe1d5bf,x+s*14.14,.082,z,.15,.1,28.4)
 ctx.B(0xe1d5bf,x,.082,z+s*14.14,28.4,.1,.15)
 for(let t=-12;t<=12;t+=2){
 ctx.B(0x938e91,x+s*13.05,.102,z+t,2.1,.006,.025)
 ctx.B(0x938e91,x+t,.102,z+s*13.05,.025,.006,2.1)
 }}
 for(let dx of [-6,6])for(let dz of [-6,6]){
 let X=x+dx,Z=z+dz, levels=2+Math.floor(rnd()*5),h=levels*3+4
 if(x===-19&&z===19&&dx===6&&dz===-6){garageBuilding(X,Z);continue}
 const bi=Math.round((x+133)/38)+1,bj=Math.round((z+133)/38)+1,isKFC=X===13&&Z===13
 if(!isKFC&&pocketSlot(x,z,dx,dz,bi,bj))continue
 let wall=pick([0xbd7660,0xd39b79,0xe2cba5,0x89999a,0xbb6651,0xddae78,0x9296a5,0xdbb094])
 const sx=Math.sign(dx),sz=Math.sign(dz)
 if(isKFC){
  // KFC: Erdgeschoss begehbar, West- und Suedfassade kommen aus buildKFC().
  ctx.buildings.push({x:X,z:Z,w:6,d:6,h,shop:null})
  ctx.B(wall,X,3.5+(h-3.5)/2,Z,11.99,h-3.5,11.99)
  ctx.B(0x665966,X,h+.12,Z,12.2,.28,12.2)
  ctx.B(0xf2d7b1,X,h-.17,Z,12.12,.18,12.12)
  ctx.B(0x827d80,X+1,h+.85,Z,3,1.5,4)
  ctx.B(ctx.dark,X-2,h+.9,Z+3,.38,2,.38)
  ctx.B(0xd9b38e,X+5.86,1.75,Z,.28,3.5,11.99)
  ctx.B(0xd9b38e,X,1.75,Z+5.86,11.99,3.5,.28)
  ctx.B(0xfff1de,X,3.42,Z,11.8,.14,11.8)
  ctx.addBox(X+5.86,Z,.28,12.02,0,3.56)
  ctx.addBox(X,Z+5.86,12.02,.28,0,3.56)
  for(let side=0;side<2;side++){
   const s=side?sz:sx,a=side?(s>0?0:PI):s*PI/2
   function face(c,u,y,v,w,b,d){if(side)ctx.B(c,X+u,y,Z+s*(6+v),w,b,d);else ctx.B(c,X+s*(6+v),y,Z+u,d,b,w)}
   face(0xe2c9aa,0,3.99,.08,12,.25,.26)
   ctx.facade(X,Z,h,levels,wall,side,s,a)
   pick(ctx.stores);rnd()
  }
  continue
 }
 // Normales Wohn-/Geschaeftshaus: oben massiv, unten begehbarer Laden mit zwei Tueren.
 ctx.B(wall,X,3.84+(h-3.84)/2,Z,11.99,h-3.84,11.99)
 ctx.B(0x665966,X,h+.12,Z,12.2,.28,12.2)
 ctx.B(0xf2d7b1,X,h-.17,Z,12.12,.18,12.12)
 ctx.B(0x827d80,X+1,h+.85,Z,3,1.5,4)
 ctx.B(ctx.dark,X-2,h+.9,Z+3,.38,2,.38)
 let storeIdx=Math.floor(rnd()*ctx.stores.length)
 if(x===19&&z===57&&dx===-6&&dz===-6)storeIdx=8
 const [text,col]=ctx.stores[storeIdx],look=ctx.SHOP_LOOKS[storeIdx]
 const bld={id:ctx.shops.length,X,Z,sx,sz,h,wall,levels,store:storeIdx,type:ctx.STORE_TYPES[storeIdx],shopName:text,color:col,doors:[],windows:[],interior:null,displaysOn:true}
 const colHex=parseInt(col.slice(1),16),trim=0x252b33,stone=0xd9cbb5
 for(const side of [0,1]){
  const s=side?sz:sx,a=side?(s>0?0:PI):s*PI/2
  const face=(c,u,y,v,w,b,d)=>side?ctx.B(c,X+u,y,Z+s*(6+v),w,b,d):ctx.B(c,X+s*(6+v),y,Z+u,d,b,w)
  face(0xe2c9aa,0,3.99,.08,12,.25,.26)
  ctx.facade(X,Z,h,levels,wall,side,s,a)
  // Untere Fassade: Sockel, Pfeiler, Rahmen und Ladenband.
  face(look.base,-3.41,.38,.06,4.90,.60,.24);face(look.base,3.41,.38,.06,4.90,.60,.24)
  face(stone,-3.41,.695,.11,4.98,.055,.30);face(stone,3.41,.695,.11,4.98,.055,.30)
  face(wall,-5.75,1.92,.06,.50,3.84,.28);face(wall,5.75,1.92,.06,.50,3.84,.28)
  face(trim,-3.175,1.66,.065,.11,2.02,.18);face(trim,3.175,1.66,.065,.11,2.02,.18)
  face(trim,0,2.655,.055,11.96,.06,.2)
  face(colHex,0,3.17,.035,11.96,1.00,.18)
  face(stone,0,3.74,.075,12,.16,.28)
  // Vier grosse Schaufenster mit schlanken Rahmen; dahinter der echte Raum.
  for(const u of [-4.35,-2.0,2.0,4.35]){
   face(trim,u-1.155,1.66,.06,.06,1.94,.17);face(trim,u+1.155,1.66,.06,.06,1.94,.17)
   face(trim,u,.69,.06,2.34,.06,.17);face(trim,u,2.635,.06,2.34,.06,.17)
   face(0x9aa1aa,u,1.66,.085,.022,1.90,.04)
   const wx=side?X+u:X+s*6.095,wz=side?Z+s*6.095:Z+u
   ctx.storefrontPanes.push({x:wx,y:1.66,z:wz,a,w:2.25,h:1.88})
   const px=side?X+u:X+s*6.035,pz=side?Z+s*6.035:Z+u
   const wp={x:px,y:1.66,z:pz,a,v:storeIdx,w:2.20,h:1.84}
   ctx.windowPaint.push(wp);bld.windows.push(wp)
  }
  // Tuerrahmen und automatische Schiebetuer.
  face(trim,-.86,1.31,.08,.20,2.60,.22);face(trim,.86,1.31,.08,.20,2.60,.22);face(trim,0,2.66,.08,1.92,.12,.22)
  face(stone,0,.045,.10,1.92,.07,.46)
  const door={x:side?X:X+s*6.105,z:side?Z+s*6.105:Z,y:1.31,a,nx:side?0:s,nz:side?s:0,ux:side?1:0,uz:side?0:1,slideX:side?s*1.34:0,slideZ:side?0:s*1.34,open:0,target:0,shop:bld}
  ctx.storefrontDoors.push(door);bld.doors.push(door)
  // Markise bei etwa jedem zweiten Laden als Farbakzent.
  const hasAwn=((Math.abs(X*7+Z*11)+side*3)%5)<2
  if(hasAwn){
   face(look.awn,0,2.82,.50,11.25,.06,.88)
   face(0x2a2424,0,2.70,.94,11.25,.20,.05)
   for(let k=-5;k<=5;k+=2)face(0xeadfc8,k*.98,2.855,.50,.92,.018,.86)
  }
  ctx.sign(text,col,X+(side?0:s*6.24),3.30,Z+(side?s*6.24:0),a)
 }
 // Waende mit Tuerluecken (2 m breit, damit auch die Navigation sicher durchkommt).
 const wt=.30,off=5.95,segU=3.5,segW=5.0,lintelW=2.0,lintelY=2.65
 const addWall=(cx,cz,w,d,y0)=>ctx.addBox(cx,cz,w,d,0,h,y0)
 let ob
 ob=addWall(X+sx*off,Z-segU,wt,segW,0);ob.shop=bld
 ob=addWall(X+sx*off,Z+segU,wt,segW,0);ob.shop=bld
 ob=addWall(X+sx*off,Z,wt,lintelW,lintelY);ob.shop=bld
 ob=addWall(X-sx*off,Z,wt,12,0);ob.shop=bld
 ob=addWall(X-segU,Z+sz*off,segW,wt,0);ob.shop=bld
 ob=addWall(X+segU,Z+sz*off,segW,wt,0);ob.shop=bld
 ob=addWall(X,Z+sz*off,lintelW,wt,lintelY);ob.shop=bld
 ob=addWall(X,Z-sz*off,12,wt,0);ob.shop=bld
 // Dach-Kollider: Die Kamera kann nicht durch Decke oder Dach des Hauses fahren.
 const roofCol=ctx.addBox(X,Z,12.04,12.04,0,h+.5,3.6);roofCol.roof=bld
 // Möbel-Hitboxen aus dem Ladenlayout (Mittelachsen bleiben frei).
 const tpl=ctx.makeShopTemplate(bld.type)
 for(const c of tpl.cs){const fb=ctx.addBox(X+c.x*sx,Z+c.z*sz,c.w,c.d,0,c.h);fb.shop=bld}
 ctx.buildings.push({x:X,z:Z,w:6,d:6,h,shop:bld})
 ctx.shops.push(bld)
 }
 for(let s of [-1,1]){
 lamp(x+s*13.75,z+s*12,-s)
 tree(x+s*13.39,z+s*4.6+(x===19&&z===19&&s===-1?6:0))
 tree(x+s*3.4,z-s*13.45)
 }
}
// Polizeiwache: begehbare Wache mit Zelle, Schild, Blaulicht und Parkbuchten.
const STATION={x:-19,z:-19,bayX:-9.6,bayZ:[-29.5,-25.5,-15.5,-11.5],depot:{x:-2,z:-30}}
const POLICE={x:-19,z:-19,doorX:-13,doorZ:-19,doorHalf:1.05,doorH:2.7,cell:{x1:-24.68,z1:-24.68,x2:-20.3,z2:-18.9,barX:-20.3,doorZ:-21.4,doorHalf:.65},cellOpen:0,cellTarget:0,cellDoor:null,cellCol:null,cellColOn:true}
function policeStation(x,z){
 ctx.layPavement(x,z)
 ctx.MAP.spawn={x:STATION.bayX,z:STATION.bayZ[0],bays:STATION.bayZ.map(bz=>({x:STATION.bayX,z:bz})),depot:{...STATION.depot}}
 for(const bz of STATION.bayZ)ctx.MAP.parking.push({x:STATION.bayX,z:bz,w:2.4,d:3.2,kind:'police'})
 ctx.MAP.parking.push({x:STATION.depot.x,z:STATION.depot.z,w:3,d:6,kind:'depot'})
 const X=x,Z=z,h=9.2,lowH=3.5,wt=.3,east=X+6,wallC=0xdfe4ea,blue=0x1d55b4,trim=0x233f4e
 ctx.buildings.push({x:X,z:Z,w:6,d:6,h,shop:null})
 // Obere Etage, Dachband und Blaulicht
 ctx.B(wallC,X,lowH+(h-lowH)/2,Z,11.99,h-lowH,11.99)
 ctx.B(blue,X,h-.35,Z,12.14,.5,12.14)
 ctx.B(0x8f98a4,X,h+.12,Z,12.3,.28,12.3)
 ctx.B(0x1f2229,X,h+1.1,Z,1.5,.16,.4)
 ctx.B(0x2b6bff,X,h+1.24,Z-.36,.62,.2,.3)
 ctx.B(0x1a3d9e,X,h+1.24,Z+.36,.62,.2,.3)
 ctx.sign('POLIZEI','#17479e',east+.11,4.9,Z,PI/2)
 // Erdgeschosswaende
 ctx.B(wallC,X-5.85,lowH/2,Z,wt,lowH,12);ctx.addBox(X-5.85,Z,wt,12,0,lowH+.1)
 ctx.B(wallC,X,lowH/2,Z-5.85,12,lowH,wt);ctx.addBox(X,Z-5.85,12,wt,0,lowH+.1)
 ctx.B(wallC,X,lowH/2,Z+5.85,12,lowH,wt);ctx.addBox(X,Z+5.85,12,wt,0,lowH+.1)
 const gap0=POLICE.doorZ-POLICE.doorHalf,gap1=POLICE.doorZ+POLICE.doorHalf
 const eastA=(-25+gap0)/2,eastB=(gap1-13)/2
 ctx.B(wallC,east-wt/2,lowH/2,eastA,wt,lowH,gap0+25)
 ctx.B(wallC,east-wt/2,lowH/2,eastB,wt,lowH,-13-gap1)
 ctx.B(wallC,east-wt/2,(POLICE.doorH+lowH)/2,POLICE.doorZ,wt,lowH-POLICE.doorH,gap1-gap0)
 ctx.addBox(east-wt/2,eastA,wt,gap0+25,0,lowH+.1)
 ctx.addBox(east-wt/2,eastB,wt,-13-gap1,0,lowH+.1)
 ctx.addBox(east-wt/2,POLICE.doorZ,wt,gap1-gap0,0,lowH+.1,POLICE.doorH)
 // Blaue Verkleidung aussen
 ctx.B(blue,east+.045,1.2,eastA,.07,2.4,gap0+25)
 ctx.B(blue,east+.045,1.2,eastB,.07,2.4,-13-gap1)
 ctx.B(blue,X-6.045,1.2,Z,.07,2.4,12.04)
 ctx.B(blue,X,1.2,Z-6.045,12.04,2.4,.07)
 ctx.B(blue,X,1.2,Z+6.045,12.04,2.4,.07)
 ctx.B(trim,east+.04,2.62,eastA,.08,.12,gap0+25);ctx.B(trim,east+.04,2.62,eastB,.08,.12,-13-gap1)
 // Dunkle Fenster neben dem Eingang
 for(const wz of [-22.6,-15.4]){
  ctx.B(0x233f4e,east+.075,1.9,wz,.06,1.45,2.3);ctx.B(0xb9c2cc,east+.085,.98,wz,.06,.09,2.5);ctx.B(0xb9c2cc,east+.085,2.72,wz,.06,.09,2.5)
  for(const s of [-1,1])ctx.B(0xb9c2cc,east+.085,1.9,wz+s*1.19,.06,1.5,.07)
 }
 // Tuerrahmen, automatische Tuer und Gehweg zum Eingang
 for(const zz of [gap0-.07,gap1+.07])ctx.B(trim,east+.055,POLICE.doorH/2,zz,.2,POLICE.doorH,.16)
 ctx.B(trim,east+.055,POLICE.doorH+.08,POLICE.doorZ,.2,.16,gap1-gap0+.3)
 ctx.addAutoDoorPair(east+.08,POLICE.doorZ,1.27,PI/2,1,0,0,1,1.08,.54)
 ctx.B(0xb9c4cf,-9.4,.115,POLICE.doorZ,7.3,.022,2.7)
 ctx.B(0xe9c84a,-9.4,.128,POLICE.doorZ-1.34,7.1,.01,.1);ctx.B(0xe9c84a,-9.4,.128,POLICE.doorZ+1.34,7.1,.01,.1)
 for(const bz of STATION.bayZ){ctx.B(0xe9e5d8,STATION.bayX,.108,bz,.12,.01,3.2);ctx.B(0xe9e5d8,STATION.bayX+2.4,.108,bz,.12,.01,3.2)}
 ctx.B(0xe9e5d8,STATION.bayX+1.2,.108,STATION.bayZ[0]-1.7,2.6,.01,.12)
 ctx.B(0xe9e5d8,STATION.bayX+1.2,.108,STATION.bayZ[STATION.bayZ.length-1]+1.7,2.6,.01,.12)
 // Boden, Decke und Innenvertafelung
 for(let ix=0;ix<8;ix++)for(let iz=0;iz<8;iz++){
  const w=11.4/8,c=(ix+iz)%2?0xd9dee3:0xb7c1cc
  ctx.B(c,X-5.7+w*(ix+.5),.119,Z-5.7+w*(iz+.5),w-.025,.014,w-.025)
 }
 ctx.B(0xe9eef3,X,3.44,Z,11.4,.1,11.4)
 ctx.B(blue,X-5.68,1.18,Z,.05,.2,11.1);ctx.B(blue,X,1.18,Z-5.68,11.1,.2,.05);ctx.B(blue,X,1.18,Z+5.68,11.1,.2,.05)
 ctx.B(blue,east-wt-.02,1.18,eastA,.05,.2,gap0+24.2);ctx.B(blue,east-wt-.02,1.18,eastB,.05,.2,-13-gap1-.8)
 for(const [lx,lz] of [[-16,-16.4],[-16,-19.4],[-16,-22.4],[-22.5,-21.5],[-18.2,-16.2]])ctx.B(0xf4f9ff,lx,3.37,lz,1.8,.045,.42)
 ctx.C(blue,-17.3,.135,-19.0,1.5,.008,1.5);ctx.C(0xe6edf5,-17.3,.139,-19.0,1.05,.008,1.05)
 // --- Zelle im Nordwesten: Gitterwand mit Schiebetuer ---
 const cz1=POLICE.cell.doorZ-POLICE.cell.doorHalf,cz2=POLICE.cell.doorZ+POLICE.cell.doorHalf
 ctx.B(0xb2b9c0,-22.5,1.56,-18.77,4.4,2.86,.26)
 for(let i=0;i<5;i++)ctx.B(0x9ea6ae,-22.5,1.0+i*.48,-18.64,4.3,.035,.02)
 ctx.addBox(-22.5,-18.77,4.4,.26,0,3.0)
 const barX=-20.3,cageGrey=0x8d97a2
 for(const [za,zb] of [[-24.68,cz1],[cz2,-18.9]]){
  for(let zz=za+.09;zz<zb-.04;zz+=.205)ctx.C(cageGrey,barX,1.45,zz,.052,2.58,.052)
  for(const yy of [.3,1.45])ctx.B(0x6f7a86,barX,yy,(za+zb)/2,.075,.085,zb-za)
  ctx.addBox(barX,(za+zb)/2,.17,zb-za,0,2.95)
 }
 ctx.B(0x56606b,barX,2.79,-21.8,.12,.14,5.8)
 for(const zz of [cz1-.04,cz2+.04])ctx.B(0x606b76,barX,1.45,zz,.13,2.66,.1)
 // Schiebetuer aus Gitterstaben
 const dg=new T.Group();dg.position.set(barX+.06,0,POLICE.cell.doorZ);scene.add(dg)
 for(let i=-2;i<=2;i++)mesh(dg,tube,0x7f8a96,0,1.45,i*.25,.058,2.58,.058)
 for(const yy of [.28,1.45,2.62])box(dg,0x6a7480,0,yy,0,.075,.085,1.31)
 for(const zz of [-.62,.62])box(dg,0x59626d,0,1.45,zz,.085,2.62,.09)
 box(dg,0x4c555f,0,1.05,.12,.07,.24,.05)
 POLICE.cellDoor=dg
 POLICE.cellCol=ctx.addBox(barX,POLICE.cell.doorZ,.19,1.3,0,2.95);POLICE.cellColOn=true
 ctx.labelPlane(1.15,.36,'#1d55b4','#ffffff','ZELLE',barX+.16,3.05,POLICE.cell.doorZ,PI/2)
 // Zellenboden, Waende und Gitterfenster
 ctx.B(0x8c9298,-22.5,.122,-21.8,4.3,.018,5.66)
 ctx.B(0xaab2ba,-24.65,1.55,-21.8,.045,2.85,5.6);ctx.B(blue,-24.62,1.15,-21.8,.04,.16,5.6)
 ctx.B(0xaab2ba,-22.5,1.55,-24.65,4.3,2.85,.045);ctx.B(blue,-22.5,1.15,-24.62,4.3,.16,.04)
 ctx.B(0x1b2530,-24.63,2.48,-21.8,.035,.56,1.3);ctx.B(0xb0b8c0,-24.61,2.14,-21.8,.07,.08,1.5)
 for(let i=0;i<5;i++)ctx.B(cageGrey,-24.6,2.48,-22.32+i*.26,.035,.58,.045)
 // Pritsche, Decke, Klo und Waschbecken
 ctx.B(0x3a4048,-24.05,.3,-22.85,.92,.14,2.0);ctx.B(0xb3bac2,-24.05,.48,-22.85,.9,.16,1.94)
 ctx.B(0xe8e6df,-24.05,.575,-23.55,.64,.1,.38);ctx.B(0x5b6f83,-24.0,.57,-22.35,.86,.09,1.1)
 ctx.addBox(-24.05,-22.85,.95,2.05,0,.68)
 ctx.C(0xd8dde2,-20.92,.55,-24.28,.52,.62,.52);ctx.B(0xd8dde2,-20.92,.92,-24.48,.52,.42,.2);ctx.addBox(-20.92,-24.3,.56,.56,0,.85)
 ctx.B(0xd8dde2,-20.95,.92,-19.08,.48,.13,.3);ctx.C(0x8d97a2,-20.95,.82,-19.08,.1,.26,.1);ctx.addBox(-20.95,-19.1,.5,.28,0,1.05)
 // --- Lobby: Empfang, Bank, Aushang ---
 const dx=-15.9,dz=-23.55
 ctx.B(0x223a66,dx,.63,dz,3.6,1.0,.75);ctx.B(0x1a2c4f,dx,.2,dz,3.68,.16,.82);ctx.B(0xd9dee3,dx,1.16,dz,3.76,.08,.9)
 ctx.B(0x8fd4e8,dx-.8,1.38,dz+.12,.62,.34,.03);ctx.B(0x232a33,dx-.8,1.36,dz+.08,.7,.42,.08)
 ctx.B(0xf0eadc,dx+.7,1.24,dz+.05,.5,.06,.36);ctx.B(0xf1d37a,dx+.2,1.25,dz+.2,.18,.12,.18)
 mesh(scene,cube,ctx.storeGlassMat,dx,1.58,dz+.31,3.3,.72,.045)
 for(const s of [-1,1])ctx.B(0xb9c2cc,dx+s*1.62,1.57,dz+.31,.07,.84,.09)
 ctx.B(0xb9c2cc,dx,1.97,dz+.31,3.3,.07,.1)
 ctx.addBox(dx,dz,3.6,.76,0,1.2)
 ctx.labelPlane(2.5,.55,'#1d55b4','#ffffff','ANMELDUNG',dx,2.45,-24.67,0)
 ctx.makeVendor(dx,-24.25,PI,{shirt:0x2a4c8f,pants:0x182238,cap:0x16306b,brim:0x16306b,apron:0x1b3a7a,accent:0xf1d37a,skin:0xd8a27a,hair:0x241a15,badge:true})
 // Sitzbank an der Suedwand
 ctx.B(0x2a4c8f,-17.0,.48,-13.86,3.6,.1,.55);ctx.B(0x203c72,-17.0,.8,-13.6,3.6,.52,.12);ctx.B(0x3a4048,-17.0,.24,-13.86,3.5,.22,.42);ctx.addBox(-17.0,-13.85,3.6,.58,0,.98)
 ctx.labelPlane(2.5,.95,'#26303b','#ffd76a','GESUCHT',-17.0,2.35,-13.32,PI)
 for(let i=0;i<4;i++){const px=-18.1+i*.72;ctx.B(0xe8e2d2,px,1.72,-13.345,.5,.56,.025);ctx.B(0x4c5560,px,1.82,-13.365,.34,.3,.02)}
 ctx.labelPlane(2.2,.55,'#26303b','#f2f5f8','HINWEISE',-24.67,2.1,-16.4,PI/2)
 // Zone und Licht
 // Dach-Kollider ueber der ganzen Wache (Decke bei 3,44 m): Kamera bleibt drinnen.
 ctx.addBox(-19,-19,11.72,11.72,0,60,3.24)
 ctx.CUSTOM_ROOMS.push({id:'zelle',name:'Zelle',x1:-24.68,z1:-24.68,x2:-20.34,z2:-18.9,cx:-22.5,cz:-21.8,light:0xdce9ff,power:30})
 ctx.CUSTOM_ROOMS.push({id:'polizei',name:'Polizeiwache',x1:-24.7,z1:-24.7,x2:-13.3,z2:-13.3,cx:-19,cz:-19,light:0xe6efff,power:36})
}

// Laternen werden als InstancedMesh gezeichnet, damit jede einzeln umfallen kann.
const lamps=[]
function lamp(x,z,s){
 const l={kind:'lamp',x,z,s,broken:false,fall:null,haze:null,breakSpeed:2.0}
 const base=ctx.addCircle(x,z,.12,.83),pole=ctx.addCircle(x,z,.055,5.2)
 const arm=ctx.addBox(x-s*.72,z,1.58,.11,0,5.24,5.14),head=ctx.addBox(x-s*1.5,z,.79,.38,0,5.25,5.03)
 for(const c of [base,pole,arm,head])c.prop=l
 lamps.push(l);ctx.lightPoints.push([x-s*1.5,z,l])
}
// Strassenbäume: verzweigte Äste und vier durchbrochene Laubtexturen.
const treeSites=[],treeMats={}
function tree(x,z){
 const t={kind:'tree',x,z,broken:false,fall:null,obj:null,breakSpeed:2.8}
 const col=ctx.addCircle(x,z,.18,5.2);col.prop=t
 treeSites.push([x,z,rng.seed,t])
 // Die nachfolgenden Häuser und Fahrzeuge behalten ihre Farbfolge.
 for(let i=0;i<42;i++)rnd()
}
function finishTrees(){
 const treeRng=createRng(85293)
 const r=()=>treeRng.next()
 const sym=()=>r()*2-1,pi=Math.PI,cycle=pi*2
 function map(size,paint){
  const canvas=document.createElement('canvas')
  canvas.width=canvas.height=size
  paint(canvas.getContext('2d'))
  let t=new T.CanvasTexture(canvas)
  t.colorSpace=T.SRGBColorSpace;t.anisotropy=2
  return t
 }
 const leafy=map(1024,k=>{
  k.lineCap='round'
  for(let i=0;i<4;i++){
   k.save();k.translate(256+512*(i%2),256+512*(i>>1))
   // Vom Schatten im Inneren bis zu den hellen, vereinzelten Blattspitzen.
   const twigs=[]
   for(let j=0;j<13;j++){
    let a=cycle*(j+r()*.68)/13,l=138+69*r()
    let x=Math.cos(a)*l,y=Math.sin(a)*l
    let dx=31*sym(),dy=31*sym()
    k.beginPath();k.moveTo(0,0);k.quadraticCurveTo(.52*x+dx,.52*y+dy,x,y)
    k.strokeStyle='#725337';k.lineWidth=2.8;k.stroke()
    twigs.push([a,x,y,dx,dy])
   }
   for(let layer=0;layer<2;layer++)for(let [a,x,y,dx,dy] of twigs){
    for(let j=0;j<11;j++){
     let t=.17+.79*(j+r())/11
     let px=x*t+2*t*(1-t)*dx,py=y*t+2*t*(1-t)*dy
     let b=a+(.31+r()*1.08)*(j%2?1:-1)+.16*sym()
     let f=(layer?.97:.82)*(.83+r()*.44)
     let d=(20+29*r())*f,w=(5+9*r())*f
     let shade=Math.floor((layer?185:119)+r()*69)
     k.save();k.translate(px,py);k.rotate(b)
     k.fillStyle='rgb('+shade+','+shade+','+Math.floor(shade*(.71+.24*r()))+')'
     k.beginPath();k.moveTo(0,0);k.bezierCurveTo(d*.28,-w*1.39,d*.59,-w,d,-w*.15)
     k.bezierCurveTo(d*.75,w*.52,d*.39,w*1.85,0,0);k.fill()
     k.fillStyle='rgba(255,255,217,.17)'
     k.beginPath();k.moveTo(0,0);k.bezierCurveTo(d*.28,-w*1.39,d*.59,-w,d,-w*.15)
     k.lineTo(0,0);k.fill();k.restore()
    }
   }
   k.restore()
  }
 })
 const grate=map(256,k=>{
  k.fillStyle='#49453f';k.fillRect(0,0,256,256)
  k.lineWidth=3;k.strokeStyle='#241f21';k.strokeRect(3,3,250,250)
  k.translate(128,128)
  for(let s of [-1,1])for(let d of [-1,1]){
   k.fillStyle='#8a8071';k.beginPath();k.arc(114*s,114*d,4,0,cycle);k.fill()
  }
  for(let n=0;n<32;n++){
   k.rotate(cycle/32)
   for(let d of [58,78,98]){
    k.fillStyle='#211f22';k.fillRect(-4,d,8,16)
    k.fillStyle='#6e6257';k.fillRect(4,d,1,16)
   }
  }
  k.fillStyle='#362a24';k.beginPath();k.arc(0,0,54,0,cycle);k.fill()
  for(let j=0;j<940;j++){
   k.fillStyle=r()<.5?'#00000029':'#def4ea27'
   k.fillRect(127*sym(),127*sym(),3,2)
  }
 })
 const grates=new T.InstancedMesh(new T.PlaneGeometry(1.13,1.13),new T.MeshLambertMaterial({map:grate}),treeSites.length)
 const matrix=new T.Matrix4().makeRotationX(-pi*.5)
 const leafMat=new T.MeshLambertMaterial({map:leafy,vertexColors:true,alphaTest:.24,
  side:T.DoubleSide,emissive:0x151a05})
 const stemMat=new T.MeshLambertMaterial({vertexColors:true,side:T.DoubleSide})
 treeMats.leaf=leafMat;treeMats.stem=stemMat;treeMats.leafy=leafy
 {
  const src=leafy.image,w=src.width,h=src.height,ac=document.createElement('canvas');ac.width=w;ac.height=h
  const k=ac.getContext('2d');k.drawImage(src,0,0);const id=k.getImageData(0,0,w,h),d=id.data
  for(let i=0;i<d.length;i+=4){const a=d[i+3];d[i]=d[i+1]=d[i+2]=a;d[i+3]=255}
  k.putImageData(id,0,0);treeMats.leafAlpha=new T.CanvasTexture(ac)
 }
 const makeData=()=>({pos:[],col:[],ix:[],uv:[]})
 let wood,leaves
 const up=V(0,1,0),east=V(1,0,0)
 function point(dest,p,c,f){
  dest.pos.push(p.x,p.y,p.z)
  dest.col.push(c.r*f,c.g*f,c.b*f)
 }
 // Unregelmässige, sich verjüngende Holzsegmente.
 function limb(a,b,base,tip,n=5){
  let dir=b.clone().sub(a).normalize(),u=V().crossVectors(dir,Math.abs(dir.x)<.93?east:up).normalize(),v=V().crossVectors(dir,u)
  let index=wood.pos.length/3,col=new T.Color(0x694b36)
  for(let i=0;i<n;i++){
   let f=cycle*i/n
   let rad=u.clone().multiplyScalar(Math.cos(f)).addScaledVector(v,Math.sin(f))
   let shade=.5+.56*r()
   point(wood,a.clone().addScaledVector(rad,base),col,shade)
   point(wood,b.clone().addScaledVector(rad,tip),col,shade*1.13)
   let j=index+2*i,k=index+2*((i+1)%n)
   wood.ix.push(j,k,k+1,j,k+1,j+1)
  }
 }
 function canopy(center,w,h,angle,tip,color,brightness){
  const u=V(Math.cos(angle),0,-Math.sin(angle)).multiplyScalar(w*.5)
  const v=V(Math.sin(angle)*Math.sin(tip),Math.cos(tip),Math.cos(angle)*Math.sin(tip)).multiplyScalar(h*.5)
  const start=leaves.pos.length/3
  let quadrant=Math.floor(r()*4),x=(quadrant%2)*.5,y=(quadrant>>1)*.5
  for(let j=0;j<4;j++){
   let l=j===0||j===3?-1:1,t=j<2?-1:1
   let q=center.clone().addScaledVector(u,l).addScaledVector(v,t)
   point(leaves,q,color,brightness*(t<0?.77:1.23))
   leaves.uv.push(x+(l===1?.497:.003),y+(t===1?.497:.003))
  }
  leaves.ix.push(start,start+1,start+2,start,start+2,start+3)
 }
 const colors=[0x75923e,0x90a640,0x789e49,0x678942,0xa9ac38,0x83a650,0xb7932e]
 // Baeume werden zu wenigen Varianten gebaut und als Instanzen gezeichnet.
 function buildTreeGeo(variantSeed,sideX,street){
  treeRng.seed=variantSeed;wood=makeData();leaves=makeData()
  const r=()=>treeRng.next()
  const sym=()=>r()*2-1
  const base=V(0,.115,0),size=.9+.23*r(),rise=.76*r(),spread=1.47*size
  const axis=V(.13*sym(),0,.13*sym()),ph=r()*cycle
  const trunk=(y)=>base.clone().addScaledVector(axis,y*.45).addScaledVector(up,y)
  const tint=new T.Color(colors[Math.floor(r()*colors.length)])
  const anchor=(a,y,d)=>{
   let dx=Math.cos(a)*d,dz=Math.sin(a)*d
   if(sideX&&dx*street>0)dx*=.5
   if(!sideX&&dz*street>0)dz*=.5
   return trunk(y).add(V(dx,0,dz))
  }
  const root=trunk(.19),waist=trunk(1.91),fork=trunk(2.74+rise*.31),tip=trunk(5.26+rise)
  limb(base,root,.204,.157,12);limb(root,waist,.16,.131,12)
  limb(waist,fork,.134,.099,10);limb(fork,tip,.102,.019,8)
  for(let i=0;i<10;i++){
   let a=i*2.4+ph,t=i/10
   let y=3.87+rise+1.75*t
   let reach=spread*(1.08-.43*t)*(.79+r()*.38)
   let start=trunk(2.63+rise*.31+t*1.95)
   let elbow=anchor(a+.1*sym(),y-.62,.54*reach)
   let end=anchor(a,y,reach)
   limb(start,elbow,.074-.026*t,.042,6)
   limb(elbow,end,.043,.014)
   for(let k=0;k<2;k++){
    const outer=k===0?end:anchor(a+(.32+.29*r())*(i%2?1:-1),y+.18+sym()*.28,reach*.91)
    if(k)limb(elbow,outer,.026,.008,4)
    let bright=(.75+.49*t)*(.83+r()*.42)
    let c=tint.clone().lerp(new T.Color(t>.59?0xc7c94f:0x47672e),.12+r()*.21)
    let radius=(1.46+.43*r())*size
    for(let layer=0;layer<(k?2:3);layer++){
     let tilt=layer===2?1.35+.32*r():sym()*.66
     let p=outer.clone().add(V(.084*sym(),.092*sym(),.084*sym()))
     canopy(p,radius,radius*.89,a+layer*1.62+.4*sym(),tilt,c,bright)
    }
   }
  }
  for(let n=0;n<5;n++)canopy(tip.clone().add(V(.32*sym(),.39+r()*.4,.32*sym())),1.82,1.88,n*1.27,n*.26,tint,1.34)
  for(let i=0;i<50;i++){
   let a=r()*cycle,drift=i>=34
   let d=drift?.36+r()*.46:.15+.076*r()
   let c=drift?new T.Color(r()>.4?0xc09039:0x867539):tint
   const qx=Math.sin(a)*d,qz=Math.cos(a)*d
   const q=V(qx,.119,qz)
   if(drift&&Math.max(Math.abs(qx),Math.abs(qz))>.565)q.y=.108
   const v=V(.014*Math.cos(a),0,-.014*Math.sin(a)),j=wood.pos.length/3
   const bend=drift?.077:.035+.07*r()
   point(wood,q.clone().sub(v),c,.52)
   point(wood,q.clone().add(v),c,.86)
   point(wood,q.clone().add(V(bend*Math.sin(a),drift?.007:.07+.131*r(),bend*Math.cos(a))),c,1.28)
   wood.ix.push(j,j+1,j+2)
  }
  const makeGeo=(data,isWood)=>{
   const g=new T.BufferGeometry()
   g.setAttribute('position',new T.Float32BufferAttribute(data.pos,3))
   g.setAttribute('color',new T.Float32BufferAttribute(data.col,3))
   if(data.uv.length)g.setAttribute('uv',new T.Float32BufferAttribute(data.uv,2))
   g.setIndex(data.ix);g.computeVertexNormals();g.computeBoundingSphere()
   if(isWood){
    const p=g.attributes.position.array,uv=new Float32Array(p.length/3*2)
    for(let i=0;i<p.length/3;i++){uv[i*2]=(p[i*3]+p[i*3+2])*.35;uv[i*2+1]=p[i*3+1]*.35}
    g.setAttribute('uv',new T.BufferAttribute(uv,2))
   }
   return g
  }
  return {wood:makeGeo(wood,true),leaves:makeGeo(leaves,false)}
 }
 const treeOrient={}
 treeSites.forEach(([x,z,s,prop],idx)=>{
  grates.setMatrixAt(idx,matrix.setPosition(x,.113,z))
  const sideX=Math.abs(x-38*Math.round(x/38))<6
  const street=Math.sign((sideX?x:z)-38*Math.round((sideX?x:z)/38))||1
  const ok=(sideX?'x':'z')+(street>0?'+':'-'),shape=idx&1
  let og=treeOrient[ok];if(!og)og=treeOrient[ok]={geos:null,lists:[{items:[]},{items:[]}]}
  og.lists[shape].items.push({x,z,scale:.88+.24*(((idx*37)%11)/10),prop})
 })
 grates.instanceMatrix.needsUpdate=true
 const treeDummy=new T.Object3D(),treeTint=new T.Color()
 for(const ok in treeOrient){
  const og=treeOrient[ok],sideX=ok[0]==='x',street=ok[1]==='+'?1:-1
  for(let shape=0;shape<2;shape++){
   const items=og.lists[shape].items;if(!items.length)continue
   if(!og.geos)og.geos=[0,1].map(sh=>buildTreeGeo(23491+ok.charCodeAt(0)*977+ok.charCodeAt(1)*53+sh*7919,sideX,street))
   const geos=og.geos[shape]
   const wIM=new T.InstancedMesh(geos.wood,stemMat,items.length)
   const lIM=new T.InstancedMesh(geos.leaves,leafMat,items.length)
   items.forEach((it,i)=>{
    treeDummy.position.set(it.x,0,it.z);treeDummy.rotation.set(0,0,0);treeDummy.scale.setScalar(it.scale);treeDummy.updateMatrix()
    wIM.setMatrixAt(i,treeDummy.matrix);lIM.setMatrixAt(i,treeDummy.matrix)
    const g=0.82+((i*5+shape)%9)/10*.32
    treeTint.setRGB(g,g*(.96+((i*3)%5)*.02),g);lIM.setColorAt(i,treeTint)
    it.prop.inst={meshes:[wIM,lIM],index:i,x:it.x,z:it.z,s:it.scale}
   })
   for(const im of [wIM,lIM]){
    im.instanceMatrix.needsUpdate=true
    if(im.instanceColor)im.instanceColor.needsUpdate=true
    if(im.computeBoundingSphere)im.computeBoundingSphere()
    im.castShadow=true;im.receiveShadow=true
    scene.add(im)
   }
  }
 }
 grates.receiveShadow=true;scene.add(grates)
}
  Object.defineProperties(ctx, {
    "GARAGE": { configurable: true, enumerable: true, get: () => GARAGE, set: v => { GARAGE = v } },
    "PARKED_CARS": { configurable: true, enumerable: true, get: () => PARKED_CARS, set: v => { PARKED_CARS = v } },
    "PARK_BAYS": { configurable: true, enumerable: true, get: () => PARK_BAYS, set: v => { PARK_BAYS = v } },
    "POLICE": { configurable: true, enumerable: true, get: () => POLICE, set: v => { POLICE = v } },
    "STATION": { configurable: true, enumerable: true, get: () => STATION, set: v => { STATION = v } },
    "SUPER": { configurable: true, enumerable: true, get: () => SUPER, set: v => { SUPER = v } },
    "SUPERMARKET": { configurable: true, enumerable: true, get: () => SUPERMARKET, set: v => { SUPERMARKET = v } },
    "WORKSHOP": { configurable: true, enumerable: true, get: () => WORKSHOP, set: v => { WORKSHOP = v } },
    "bayLines": { configurable: true, enumerable: true, get: () => bayLines, set: v => { bayLines = v } },
    "bigLotBlock": { configurable: true, enumerable: true, get: () => bigLotBlock, set: v => { bigLotBlock = v } },
    "block": { configurable: true, enumerable: true, get: () => block, set: v => { block = v } },
    "buildSupermarket": { configurable: true, enumerable: true, get: () => buildSupermarket, set: v => { buildSupermarket = v } },
    "fence": { configurable: true, enumerable: true, get: () => fence, set: v => { fence = v } },
    "finishTrees": { configurable: true, enumerable: true, get: () => finishTrees, set: v => { finishTrees = v } },
    "garageBuilding": { configurable: true, enumerable: true, get: () => garageBuilding, set: v => { garageBuilding = v } },
    "lamp": { configurable: true, enumerable: true, get: () => lamp, set: v => { lamp = v } },
    "lamps": { configurable: true, enumerable: true, get: () => lamps, set: v => { lamps = v } },
    "lotBuildingVisual": { configurable: true, enumerable: true, get: () => lotBuildingVisual, set: v => { lotBuildingVisual = v } },
    "lotSign": { configurable: true, enumerable: true, get: () => lotSign, set: v => { lotSign = v } },
    "makeBay": { configurable: true, enumerable: true, get: () => makeBay, set: v => { makeBay = v } },
    "parkAtBay": { configurable: true, enumerable: true, get: () => parkAtBay, set: v => { parkAtBay = v } },
    "pocketSlot": { configurable: true, enumerable: true, get: () => pocketSlot, set: v => { pocketSlot = v } },
    "policeStation": { configurable: true, enumerable: true, get: () => policeStation, set: v => { policeStation = v } },
    "roadLanePoint": { configurable: true, enumerable: true, get: () => roadLanePoint, set: v => { roadLanePoint = v } },
    "tree": { configurable: true, enumerable: true, get: () => tree, set: v => { tree = v } },
    "treeMats": { configurable: true, enumerable: true, get: () => treeMats, set: v => { treeMats = v } },
    "treeSites": { configurable: true, enumerable: true, get: () => treeSites, set: v => { treeSites = v } },
  })
}
