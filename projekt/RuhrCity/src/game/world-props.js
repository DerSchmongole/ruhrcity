// world-props: aus dem frueheren Monolith extrahiert. Spielzustand kommt ueber ctx.
import { T, PI, mesh, scene, leaf, box, tube, cube, realTex } from '../render/core.js'
import { rnd } from '../core/rng.js'

export function install(ctx) {

// Der Verkaufsschalter liegt direkt am Gehweg, neben der Kreuzung.
function buildKFC(){
 const red=0xd3172c,cream=0xfff4db,iron=0x29242b,steel=0xcac3b8
 const paper='#fff5df',ink='#251922',cherry='#c8172b'
 function print(w,h,paint){
  const c=document.createElement('canvas');c.width=w;c.height=h
  const k=c.getContext('2d')
  k.textAlign='center';k.textBaseline='middle'
  paint(k)
  const t=new T.CanvasTexture(c);t.colorSpace=T.SRGBColorSpace;t.anisotropy=4
  return t
 }
 function rect(k,c,x,y,w,h){k.fillStyle=c;k.fillRect(x,y,w,h)}
 function label(k,text,x,y,size,c,font='Impact, Arial Black, sans-serif'){
  k.fillStyle=c;k.font='bold '+size+'px '+font;k.fillText(text,x,y)
 }
 function circle(k,x,y,r,c){
  k.beginPath();k.arc(x,y,r,0,2*PI);k.fillStyle=c;k.fill()
 }
 const fascia=new T.MeshBasicMaterial({map:print(1536,160,k=>{
  rect(k,cherry,0,0,1536,160)
  for(let x of [46,84,122,1414,1452,1490])rect(k,paper,x-9,0,18,160)
  for(let x of [185,1140])for(let y of [71,87])rect(k,paper,x,y,210,3)
  k.save();k.transform(1,-.025,-.16,1,0,0)
  label(k,'KFC',600,111,161,paper,'Georgia, serif')
  k.restore()
  label(k,'FRIED CHICKEN',927,86,57,paper)
 })})
 const menu=new T.MeshBasicMaterial({map:print(960,320,k=>{
  rect(k,paper,0,0,960,320)
  for(let i=0;i<5;i++)rect(k,cherry,16+48*i,0,24,320)
  circle(k,172,160,139,ink);circle(k,172,160,130,'#ffcd59')
  for(let i=0;i<14;i++){
   const x=107+(i*23)%135,y=85+(i*39)%60
   circle(k,x,y,25,'#a7410d');circle(k,x-4,y-7,20,'#e98717')
   circle(k,x-6,y-12,8,'#ffc442')
  }
  k.fillStyle=paper;k.beginPath();k.moveTo(88,133);k.lineTo(256,133)
  k.lineTo(233,244);k.lineTo(111,244);k.closePath();k.fill()
  rect(k,cherry,107,141,14,83);rect(k,cherry,223,141,14,83)
  label(k,'KFC',172,191,48,ink,'Georgia, serif')
  label(k,'BUCKET',494,157,99,ink)
  rect(k,cherry,339,232,309,8)
  circle(k,797,160,125,cherry)
  label(k,'5 $',797,166,103,paper)
 })})
 const glazing=new T.MeshBasicMaterial({map:print(512,448,k=>{
  rect(k,'#282432',0,0,512,448)
  for(let x=0;x<512;x+=16)rect(k,'#473135',x,20,11,255)
  rect(k,'#cb7b49',0,106,512,14)
  rect(k,'#5a3233',0,120,512,102)
  for(let x=0;x<512;x+=83)rect(k,'#804438',x,121,4,101)
  for(let x of [115,397]){
   rect(k,ink,x-4,0,8,75)
   circle(k,x,88,17,'#ffeabd')
   k.fillStyle=ink;k.beginPath();k.arc(x,87,46,PI,2*PI);k.fill()
   rect(k,'#ffbd65',x-46,86,92,6)
  }
  rect(k,'#9f292e',0,254,512,100)
  for(let x=0;x<512;x+=52)rect(k,'#771d29',x,254,3,100)
  rect(k,'#211c27',206,309,23,140);rect(k,'#bc8250',52,293,332,17)
  rect(k,'#241e29',0,375,512,75)
  rect(k,'rgba(65,104,132,.26)',0,0,512,448)
  k.transform(1,0,-.58,1,0,0)
  for(let x of [165,219,537])rect(k,'rgba(255,254,232,.10)',x,0,x===219?151:30,448)
 })})
 const wrap=print(2048,384,k=>{
  for(let i=0;i<4;i++){
   let x=i*512
   rect(k,paper,x,0,512,384)
   for(let u of [0,83,385,468])rect(k,cherry,x+u,0,44,384)
   label(k,'KFC',x+256,191,133,ink,'Georgia, serif')
  }
 })
 const skinMaterial=new T.MeshLambertMaterial({map:wrap})
 const shell=new T.CylinderGeometry(.61,.45,.93,48,1,true)
 // Ein dreidimensionales Aushaengeschild und ein kleiner Bucket am Tresen.
 function bucket(x,y,z,s){
  mesh(scene,shell,skinMaterial,x,y+.465*s,z,s,s,s)
  ctx.C(cream,x,y+.025*s,z,.937*s,.05*s,.937*s)
  ctx.C(cream,x,y+.925*s,z,1.26*s,.069*s,1.26*s)
  const colors=[0xbf5919,0xe58921,0xe89b37,0xc96c1b]
  for(let i=0;i<=7;i++){
   const a=i*2*PI/7,r=i===7?0:.35
   const px=x+Math.sin(a)*r*s,pz=z+Math.cos(a)*r*s,py=y+(i===7?1.23:.99+.085*(i%3))*s
   ctx.staticPart(leaf,colors[i%4],px,py,pz,.48*s,.44*s,.4*s,a,a)
   for(let j=0;j<5;j++){
    const b=j*2*PI/5+i
    ctx.staticPart(leaf,colors[(i+j+1)%4],px+.16*s*Math.sin(b),py+(.03+.082*(j%2))*s,pz+.16*s*Math.cos(b),.175*s,.181*s,.194*s,a,b)
   }
  }
 }
 // Hauptfassade und die zweite Seite an der Querstrasse. Eingang an der Westseite.
 const D_U=15.1,D_HW=1.05,D_H=2.45,gapU0=D_U-D_HW,gapU1=D_U+D_HW
 for(let side=0;side<2;side++){
  const wall=(c,u,y,v,w,h,d)=>{
   const draw=(cu,cy,cw,ch)=>{if(cw<=.004||ch<=.004)return;if(side)ctx.B(c,cu,cy,7-v,cw,ch,d);else ctx.B(c,7-v,cy,cu,ch,d,cw)}
   const u0=u-w/2,u1=u+w/2,y0=y-h/2,y1=y+h/2
   if(side===0&&y0<D_H-.002&&u1>gapU0+.002&&u0<gapU1-.002){
    if(u0<gapU0-.002){const e=Math.min(u1,gapU0);draw((u0+e)/2,y,e-u0,h)}
    if(u1>gapU1+.002){const st=Math.max(u0,gapU1);draw((st+u1)/2,y,u1-st,h)}
    if(y1>D_H+.002){const a=Math.max(u0,gapU0),e=Math.min(u1,gapU1),b=Math.max(y0,D_H);draw((a+e)/2,(b+y1)/2,e-a,y1-b)}
   }else draw(u,y,w,h)
  }
  function panel(m,u,y,v,w,h){
   if(side===0&&u-w/2<gapU1-.02&&u+w/2>gapU0+.02)return
   const pic=mesh(scene,ctx.plane,m,side?u:7-v,y,side?7-v:u,w,h,1)
   pic.rotation.y=side?PI:-PI/2
  }
  wall(iron,13,1.49,.05,12,2.8,.1)
  wall(red,13,.295,.113,12,.35,.065)
  wall(iron,13,.155,.151,12,.085,.05)
  wall(cream,13,.49,.158,12,.063,.062)
  wall(red,13,3.39,.19,12,1.09,.38)
  panel(fascia,13,3.39,.397,11.96,1.065)
  wall(iron,13,3.96,.218,12.05,.08,.46)
  wall(cream,13,2.874,.244,12.05,.055,.492)
  const windows=side?[[8.55,2.84],[11.5,2.84],[14.45,2.84],[17.4,2.84]]:[[8.51,2.60],[15.115,2.31],[17.611,2.39]]
  for(const [u,w] of windows){
   if(side===0&&Math.abs(u-D_U)<1.2)continue
   panel(glazing,u,1.613,.125,w,2.18)
   wall(iron,u,1.61,.154,.053,2.24,.05)
   wall(cream,u,.986,.149,w,.04,.041)
  }
  if(side===0){
   for(const zz of [gapU0-.06,gapU1+.06])ctx.B(iron,6.89,D_H/2+.12,zz,.17,D_H+.12,.14)
   ctx.B(iron,6.89,D_H+.07,D_U,.17,.16,gapU1-gapU0+.28)
   ctx.B(cream,6.82,D_H+.12,D_U,.08,.035,gapU1-gapU0-.3)
   ctx.addAutoDoorPair(6.86,D_U,1.26,-PI/2,-1,0,0,1,1.05,.52)
  }
  for(let u of [7.09,18.91])wall(red,u,1.54,.144,.18,2.81,.155)
  // Gestreiftes Vordach mit kurzer senkrechter Blende.
  for(let j=0;j<29;j++){
   let u=7.4+j*.4,c=j%2?cream:red
   if(side)ctx.B(c,u,2.723,6.455,.401,.084,1.07,0,0,-.24)
   else ctx.B(c,6.455,2.723,u,1.07,.084,.401,0,.24)
   wall(c,u,2.518,1.055,.401,.184,.069)
  }
  if(!side){
   const u=11.7
   wall(cream,u,1.5,.146,4.06,2.72,.091)
   wall(iron,u,1.897,.205,3.88,1.629,.09)
   wall(0x885336,u,1.252,.255,3.72,.339,.049)
   wall(0xffc261,u,1.412,.295,3.72,.035,.034)
   panel(menu,u,1.986,.262,3.36,1.12)
   wall(red,u,.626,.322,4.04,.901,.575)
   for(let j=-10;j<=10;j++)wall(0xa50d22,u+j*.188,.621,.616,.018,.811,.019)
   wall(iron,u,.192,.35,4.09,.138,.65)
   wall(steel,u,1.087,.429,4.18,.088,.822)
   wall(cream,u,1.002,.392,4.06,.059,.629)
   // Kleines Kartenterminal und Musterbestellung.
   wall(iron,13.006,1.167,.51,.39,.075,.286)
   wall(iron,13.006,1.308,.49,.324,.267,.092)
   wall(0x7ecfbc,13.006,1.338,.541,.257,.127,.02)
   bucket(6.53,1.131,10.407,.372)
  }
 }
 ctx.B(iron,6.68,3.83,6.68,1.5,.158,.247,-PI/4)
 ctx.C(iron,6.255,3.92,6.255,1.572,.144,1.572)
 ctx.C(cream,6.255,4.012,6.255,1.478,.05,1.478)
 bucket(6.255,4.035,6.255,1.455)
 // Hitboxen der sichtbaren KFC-Teile: Fassaden mit Tuerluecke, Vordaecher, Theke und Rundschild.
 ctx.addBox(6.95,(7+gapU0)/2,.22,gapU0-7,0,4.0)
 ctx.addBox(6.95,(gapU1+19)/2,.22,19-gapU1,0,4.0)
 ctx.addBox(6.95,D_U,.22,gapU1-gapU0,0,4.0,D_H)
 ctx.addBox(12.905,6.905,12.19,.19,0,4.0)
 ctx.addBox(6.45,13,1.1,12.1,0,2.78,2.40)
 ctx.addBox(13,6.45,12.1,1.1,0,2.78,2.40)
 ctx.addBox(6.571,11.7,.822,4.18,0,1.131)
 ctx.addCircle(6.255,6.255,.9,5.6,3.4)
 return {shell,skinMaterial,menu}
}

const KFC={x:13,z:13,doorX:6.9,doorZ:15.1,doorHalf:1.05,serve:{x:14.85,z:11.0},bounds:{x1:7.05,z1:7.05,x2:18.95,z2:18.95}}
function buildKfcInterior(design){
 const red=0xc8172b,red2=0xa30f1f,cream=0xfff1d8,wood=0x74462a,dark=0x241c20,steel=0xc8c2b8
 // Schachbrettboden
 for(let ix=0;ix<8;ix++)for(let iz=0;iz<8;iz++){
  ctx.B((ix+iz)%2?0xf3e6cf:0xc9b08e,7.79+ix*1.48,.119,7.79+iz*1.48,1.46,.016,1.46)
 }
 ctx.B(red,8.45,.131,15.1,2.3,.012,1.5)
 // Innenwaende: gedaemmte Felder und rote Borte
 ctx.B(cream,18.70,1.0,13,.08,1.78,11.4);ctx.B(red,18.67,1.94,13,.06,.18,11.4)
 ctx.B(cream,7.15,1.0,10.62,.07,1.78,6.84);ctx.B(cream,7.15,1.0,17.48,.07,1.78,2.64)
 ctx.B(red,7.18,1.94,10.62,.05,.18,6.84);ctx.B(red,7.18,1.94,17.48,.05,.18,2.64)
 ctx.B(cream,7.15,2.9,15.1,.07,.86,2.1);ctx.B(red,7.18,2.42,15.1,.05,.14,2.1)
 ctx.B(cream,13,1.0,18.70,11.4,1.78,.08);ctx.B(red,13,1.94,18.67,11.4,.18,.06)
 ctx.B(cream,13,1.0,7.15,11.4,1.78,.07);ctx.B(red,13,1.94,7.18,11.4,.18,.05)
 // Deckenbalken und Leuchten
 for(const lx of [9.8,13,16.2])for(const lz of [9.6,13,16.4])ctx.B(0xfff8ea,lx,3.30,lz,1.5,.045,.42)
 for(const lz of [8.4,11.2,14,16.8])ctx.B(dark,11.7,3.30,lz,.12,.06,10.8)
 ctx.labelPlane(1.5,.46,'#c8172b','#fff4db','KFC',13,2.42,18.66,PI)
 // Theke mit Glasaufsatz und Kassenbereich
 const cx=15.95,cz=11.0
 ctx.B(red,cx,.66,cz,1.08,1.04,5.5);ctx.B(dark,cx,.22,cz,1.14,.16,5.56);ctx.B(cream,cx,1.2,cz,1.26,.08,5.68)
 ctx.B(red2,cx-.55,1.13,cz,.03,.1,5.5)
 for(let i=0;i<10;i++)ctx.B(cream,cx-.555,.66,8.5+i*.55,.025,.74,.07)
 ctx.addBox(cx,cz,1.1,5.5,0,1.25)
 ctx.B(0x262c34,cx-.38,1.48,9.15,.42,.48,.44);ctx.B(0x8fd4e8,cx-.6,1.55,9.15,.03,.22,.32)
 ctx.B(0xd9d3c6,cx-.2,1.3,12.55,.34,.12,.42) // Tablett
 mesh(scene,design.shell,design.skinMaterial,cx-.15,1.24,12.45,.34,.34,.34)
 mesh(scene,design.shell,design.skinMaterial,cx-.2,1.24,12.02,.3,.3,.3)
 ctx.B(red,17.3,1.6,cz,.035,.62,5.1); // Sneeze-Glass-Ersatz als rote Linie
 for(const zz of [8.35,13.65])ctx.B(steel,16.95,1.93,zz,.05,1.42,.05)
 for(const zz of [8.1,13.9]){
  box(scene,ctx.storeGlassMat,17.55,1.62,zz,2.8,.72,.05)
  ctx.B(steel,17.55,1.98,zz,2.9,.06,.08);ctx.B(0x2a2f36,17.55,1.55,zz,2.8,.52,.1)
  ctx.addBox(17.55,zz,2.9,.14,0,1.45)
 }
 // Kueche hinter der Theke
 const bx=18.28
 ctx.B(steel,bx,.64,cz,.72,1.04,5.5);ctx.B(0xdde3e8,bx,1.2,cz,.78,.06,5.58);ctx.addBox(bx,cz,.72,5.5,0,1.32)
 ctx.B(0x2a2f36,bx-.05,.3,cz,.06,.3,5.3)
 for(const zz of [8.9,10.1,11.4,12.7]){
  ctx.B(0x30363f,bx-.02,1.48,zz,.55,.5,.72);ctx.B(0xffb347,bx-.3,1.53,zz,.035,.1,.48)
  ctx.B(steel,bx-.02,1.78,zz,.75,.07,.86)
 }
 ctx.B(0x8f98a2,17.95,2.62,cz,1.15,.55,5.4);ctx.B(0x6d7680,17.95,2.9,cz,.75,.16,5.5)
 for(let i=0;i<5;i++)mesh(scene,design.shell,design.skinMaterial,18.48,1.26+(i%2)*0,8.0+i*.0+.1+i*1.1,.25,.25,.25)
 ctx.B(0x3a414b,18.67,2.08,13.2,.08,.16,2.0)
 // Menueboards an der Ostwand
 for(const zz of [9.45,12.45]){
  const b=mesh(scene,ctx.plane,design.menu,18.66,2.62,zz,2.65,.88,1);b.rotation.y=-PI/2
 }
 // Sitzgruppen
 function kTable(tx,tz){
  ctx.addBox(tx,tz,1.55,1.55,0,.95)
  ctx.B(dark,tx,.48,tz,.34,.68,.34);ctx.B(wood,tx,.84,tz,1.24,.07,.68);ctx.B(cream,tx,.885,tz,.5,.022,.38)
  for(const s of [-1,1]){
   ctx.B(red,tx,.56,tz+s*.62,1.32,.42,.32);ctx.B(0x7c1622,tx,.82,tz+s*.8,1.32,.66,.1);ctx.B(dark,tx,.3,tz+s*.6,1.15,.32,.24)
  }
  ctx.B(cream,tx,.8,tz,.12,.08,.12)
 }
 kTable(9.2,8.8);kTable(12.1,8.8);kTable(9.2,12.0);kTable(12.1,12.0)
 // Muelltonne und Wandbilder
 ctx.addCircle(7.65,13.45,.22,1.05);ctx.C(0x3a4048,7.65,.62,13.45,.46,.96,.46);ctx.C(0x1d2025,7.65,1.13,13.45,.5,.08,.5)
 ctx.labelPlane(1.5,.62,'#ffcd59','#3a1f1a','BUCKET 5 $',12.9,2.3,7.2,0)
 ctx.labelPlane(1.3,.55,'#2a2228','#fff1d8','FRIED CHICKEN',8.3,2.45,18.64,PI)
 // Verkaeufer
 ctx.makeVendor(17.35,10.95,PI/2,{shirt:0xf4efe2,pants:0x262b34,cap:red,brim:red,apron:red,accent:cream,skin:0xd8a27a,hair:0x2a1d18,badge:true,scale:.95})
 // Dach-Kollider ueber dem KFC (Decke bei 3,42 m): Kamera bleibt unter der Decke.
 ctx.addBox(13,13,12.04,12.04,0,60,3.16)
 ctx.CUSTOM_ROOMS.push({id:'kfc',name:'KFC',x1:7.05,z1:7.05,x2:18.95,z2:18.95,cx:13,cz:13,light:0xffd9a8,power:36})
}

for(const x of ctx.BLOCK_CENTERS)for(const z of ctx.BLOCK_CENTERS){if(x===ctx.STATION.x&&z===ctx.STATION.z)ctx.policeStation(x,z);else if(x===ctx.SUPERMARKET.x&&z===ctx.SUPERMARKET.z)ctx.bigLotBlock(x,z,'super');else if(x===ctx.WORKSHOP.x&&z===ctx.WORKSHOP.z)ctx.bigLotBlock(x,z,'werkstatt');else ctx.block(x,z)}
const bucketDesign=buildKFC();buildKfcInterior(bucketDesign)
ctx.finishTrees();ctx.finishFacades();ctx.retailGlass();ctx.finishSigns();ctx.lightDecorations();ctx.fixtures();ctx.carFinish()
// Laternen als zwei InstancedMeshes (Arm nach links/rechts), einzeln neigbar.
const lampMaterial=new T.MeshLambertMaterial({vertexColors:true,flatShading:true})
function lampGeometry(s){
 const parts=[],add=(geo,color,x,y,z,w,h,d)=>{
  const g=geo.clone().toNonIndexed()
  g.applyMatrix4(new T.Matrix4().compose(new T.Vector3(x,y,z),new T.Quaternion(),new T.Vector3(w,h,d)))
  const c=new T.Color(color),count=g.attributes.position.count,arr=new Float32Array(count*3)
  for(let i=0;i<count;i++){arr[3*i]=c.r;arr[3*i+1]=c.g;arr[3*i+2]=c.b}
  g.setAttribute('color',new T.BufferAttribute(arr,3))
  parts.push(g)
 }
 add(tube,ctx.dark,0,2.6,0,.11,5.2,.11)
 add(tube,ctx.dark,0,.43,0,.24,.8,.24)
 add(cube,ctx.dark,-s*.72,5.19,0,1.58,.1,.11)
 add(cube,0x363647,-s*1.5,5.15,0,.79,.19,.38)
 add(cube,0xfff1ad,-s*1.5,5.035,0,.7,.05,.33)
 const pos=[],nor=[],col=[]
 for(const g of parts){
  pos.push(...g.attributes.position.array);nor.push(...g.attributes.normal.array);col.push(...g.attributes.color.array)
 }
 const geo=new T.BufferGeometry()
 geo.setAttribute('position',new T.Float32BufferAttribute(pos,3))
 geo.setAttribute('normal',new T.Float32BufferAttribute(nor,3))
 geo.setAttribute('color',new T.Float32BufferAttribute(col,3))
 geo.computeBoundingSphere()
 return geo
}
for(const s of [-1,1]){
 const list=ctx.lamps.filter(l=>l.s===s)
 if(!list.length)continue
 const im=new T.InstancedMesh(lampGeometry(s),lampMaterial,list.length)
 list.forEach((l,i)=>{l.mesh=im;l.index=i;ctx.propDummy.position.set(l.x,0,l.z);ctx.propDummy.quaternion.identity();ctx.propDummy.updateMatrix();im.setMatrixAt(i,ctx.propDummy.matrix)})
 im.instanceMatrix.needsUpdate=true;im.castShadow=true;im.receiveShadow=true;scene.add(im)
}
// Gebackene Geometrie fuer Ampeln und Poller (ein Mesh pro Variante, einzeln neigbar).
function bakedProps(defs){
 const pos=[],nor=[],col=[]
 for(const [geo,color,x,y,z,w,h,d,ry=0,rz=0,rx=0] of defs){
  const g=geo.clone().toNonIndexed()
  g.applyMatrix4(new T.Matrix4().compose(new T.Vector3(x,y,z),new T.Quaternion().setFromEuler(new T.Euler(rx,ry,rz)),new T.Vector3(w,h,d)))
  const c=new T.Color(color),count=g.attributes.position.count
  pos.push(...g.attributes.position.array);nor.push(...g.attributes.normal.array)
  for(let i=0;i<count;i++)col.push(c.r,c.g,c.b)
 }
 const geo=new T.BufferGeometry()
 geo.setAttribute('position',new T.Float32BufferAttribute(pos,3))
 geo.setAttribute('normal',new T.Float32BufferAttribute(nor,3))
 geo.setAttribute('color',new T.Float32BufferAttribute(col,3))
 geo.computeBoundingSphere()
 return geo
}
function addPropInstances(list,defs){
 if(!list.length)return
 const im=new T.InstancedMesh(bakedProps(defs),lampMaterial,list.length)
 list.forEach((p,i)=>{p.mesh=im;p.index=i;ctx.propDummy.position.set(p.x,0,p.z);ctx.propDummy.quaternion.identity();ctx.propDummy.updateMatrix();im.setMatrixAt(i,ctx.propDummy.matrix)})
 im.instanceMatrix.needsUpdate=true;im.castShadow=true;im.receiveShadow=true;scene.add(im)
}
for(const s of [-1,1]){
 const defs=[[tube,0x272738,0,1.73,0,.102,3.3,.102],[cube,0x1e1e25,0,2.86,0,.37,1.03,.314],[cube,0xffcd39,0,1.17,0,.208,.265,.182]]
 for(let k=0;k<3;k++){
  defs.push([tube,k===2?0x5fffb0:k===0?0x78232b:0x805124,0,3.18-k*.323,s*.164,.212,.048,.212,0,0,PI/2])
  defs.push([cube,0x222127,0,3.33-k*.323,s*.19,.28,.039,.194])
 }
 addPropInstances(ctx.signals.filter(p=>p.s===s),defs)
}
addPropInstances(ctx.bollards,[[tube,0x292733,0,.55,0,.116,.95,.116],[tube,0xcfd4d9,0,.888,0,.118,.077,.118]])
// Bordsteine sind keine Wand mehr: Der Wagen fährt bis an Häuser, Bäume, Laternen
// und Autos heran und stößt erst an deren sichtbarer Form an.

for(let k=0;k<4;k++)for(let i=-18;i<=18;i++){
 const x=k%2?((k===1)?167:-167):i*10,z=k%2?i*10:((k===2)?167:-167)
 let h=9+rnd()*(Math.abs(i)<2?10:29)
 ctx.B(0x695e67,x,h*.5,z,9,h,9)
 const skylineTint=k%2?0x443e56:0x464559
 for(let j=2;j<h-.5;j+=2.42){
   const f=(k===0||k===3)?1:-1
   if(k%2)ctx.B(skylineTint,x+4.51*f,j,z,.04,1.19,8.52)
   else ctx.B(skylineTint,x,j,z+4.51*f,8.52,1.19,.04)
   if(Math.sin(i*199+j*39)>.28){
    let off=Math.sin(i+j)*3
    if(k%2)ctx.B(0xffcd8e,x+4.55*f,j,z+off,.06,1.02,1.39)
    else ctx.B(0xffcd8e,x+off,j,z+4.55*f,1.39,1.02,.06)
   }
 }
 ctx.B(0x584f58,x,h+.49,z,4.91,1.02,5.1)
 if(i%2===0){ctx.C(0x554758,x+1,h+2.2,z,.15,4.5,.15);ctx.B(0xe65e30,x+1,h+4.48,z,.21,.23,.21)}
 if(i%3===0&&i!==0){
 for(let j=0;j<7;j++)ctx.C(j%2?0xf0d4be:0xa4372a,x,h+j*2.1,z,1.1,2.14,1.1)
 }
}
for(let s of [-1,1]){
 ctx.B(0x4f4b50,s*151,.55,0,.45,1.1,302);ctx.B(0x4f4b50,0,.55,s*151,302,1.1,.45)
}
const batchGroups=[]
const batchOldMat=new T.MeshLambertMaterial({flatShading:true})
for(let [geo,byChunk] of ctx.batches){
 for(const [ck,arr] of byChunk){
  let obj=new T.InstancedMesh(geo,batchOldMat,arr.length)
  obj.userData.oldMat=batchOldMat
  let minX=1e9,maxX=-1e9,minZ=1e9,maxZ=-1e9
  arr.forEach(([m,c],i)=>{
   obj.setMatrixAt(i,m);obj.setColorAt(i,c)
   const mx=m.elements[12],mz=m.elements[14]
   if(mx<minX)minX=mx;if(mx>maxX)maxX=mx;if(mz<minZ)minZ=mz;if(mz>maxZ)maxZ=mz
  })
  obj.instanceMatrix.needsUpdate=true;if(obj.instanceColor)obj.instanceColor.needsUpdate=true
  obj.userData.cx=(minX+maxX)/2;obj.userData.cz=(minZ+maxZ)/2;obj.userData.hx=(maxX-minX)/2;obj.userData.hz=(maxZ-minZ)/2
  if(obj.computeBoundingSphere)obj.computeBoundingSphere()
  obj.frustumCulled=true
  scene.add(obj);batchGroups.push(obj)
 }
}
ctx.batches.clear()
// Realistisches Material fuer alle Gebaeude und Requisiten (Weltraum-Dreikanal-Textur).
const batchRealMat=new T.MeshStandardMaterial({roughness:.86,metalness:.04})
batchRealMat.onBeforeCompile=sh=>{
 sh.uniforms.realWallMap={value:realTex.wall}
 sh.uniforms.realWallOn={value:ctx.realistic?1:0}
 sh.vertexShader='varying vec3 vRealW;varying vec3 vRealN;\n'+sh.vertexShader.replace('#include <begin_vertex>',`#include <begin_vertex>
  vec4 rw=vec4(transformed,1.0);
  vec3 rn=objectNormal;
  #ifdef USE_INSTANCING
   rw=instanceMatrix*rw;rn=mat3(instanceMatrix)*rn;
  #endif
  vRealW=(modelMatrix*rw).xyz;
  vRealN=normalize(mat3(modelMatrix)*rn);`)
 sh.fragmentShader='uniform sampler2D realWallMap;uniform float realWallOn;varying vec3 vRealW;varying vec3 vRealN;\n'+sh.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
  if(realWallOn>.5){
   vec3 bw=pow(abs(vRealN),vec3(4.));bw/=max(.0001,bw.x+bw.y+bw.z);
   vec3 wall=texture2D(realWallMap,vRealW.zy*.24).rgb*bw.x
    +texture2D(realWallMap,vRealW.xz*.24).rgb*bw.y
    +texture2D(realWallMap,vRealW.xy*.24).rgb*bw.z;
   float lum=dot(wall,vec3(.3,.59,.11));
   // Helligkeit der Textur auf die Wandfarbe normieren, damit Fassaden nicht abdunkeln.
   vec3 detail=mix(wall*(.86/max(lum,.04)),vec3(1.),.36);
   diffuseColor.rgb*=mix(vec3(1.),detail,realWallOn);
   // Strassenlicht hellt die Fassade unten leicht auf.
   diffuseColor.rgb+=vec3(.035,.03,.024)*smoothstep(8.,0.,vRealW.y)*realWallOn;
  }`)
 batchRealMat.userData.shader=sh
}
  Object.defineProperties(ctx, {
    "KFC": { configurable: true, enumerable: true, get: () => KFC, set: v => { KFC = v } },
    "addPropInstances": { configurable: true, enumerable: true, get: () => addPropInstances, set: v => { addPropInstances = v } },
    "bakedProps": { configurable: true, enumerable: true, get: () => bakedProps, set: v => { bakedProps = v } },
    "batchGroups": { configurable: true, enumerable: true, get: () => batchGroups, set: v => { batchGroups = v } },
    "batchOldMat": { configurable: true, enumerable: true, get: () => batchOldMat, set: v => { batchOldMat = v } },
    "batchRealMat": { configurable: true, enumerable: true, get: () => batchRealMat, set: v => { batchRealMat = v } },
    "bucketDesign": { configurable: true, enumerable: true, get: () => bucketDesign, set: v => { bucketDesign = v } },
    "buildKFC": { configurable: true, enumerable: true, get: () => buildKFC, set: v => { buildKFC = v } },
    "buildKfcInterior": { configurable: true, enumerable: true, get: () => buildKfcInterior, set: v => { buildKfcInterior = v } },
    "lampGeometry": { configurable: true, enumerable: true, get: () => lampGeometry, set: v => { lampGeometry = v } },
    "lampMaterial": { configurable: true, enumerable: true, get: () => lampMaterial, set: v => { lampMaterial = v } },
  })
}
