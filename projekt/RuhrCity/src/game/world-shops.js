// world-shops: aus dem frueheren Monolith extrahiert. Spielzustand kommt ueber ctx.
import { T, PI, scene, box, mesh, cube, group, cyl, oval, tube, clamp } from '../render/core.js'
import { rnd, createRng } from '../core/rng.js'

export function install(ctx) {

// Schaufenster, Ampeln, Leuchten und kleine Details
const windowPaint=[],lightPoints=[]
const shops=[],storefrontDoors=[],storefrontPanes=[]
let storeGlassMesh=null,storeDoorMesh=null,storeDisplayMeshes=[]
const SHOP_LOOKS=[
 {tone:0xffc06b,wall:0x6b4734,floor:0x7a563c,floorB:0x694632,ceil:0xcfc5b1,accent:0xb8392a,wain:0x4a3326,base:0x6f5a4c,awn:0x9c2f2b,goods:[0xd8432f,0xf2b632,0x3d7ec2,0x4c9b5f,0xe9e0cc,0xcf4a8a],glow:0xffd08a,light:0xffd4a4,style:'wood'},
 {tone:0xffbd75,wall:0x3c2428,floor:0x531c22,floorB:0x45171c,ceil:0x261d24,accent:0xd9a43b,wain:0x2a1a20,base:0x3b2c31,awn:0x7c1f2a,goods:[0xf0c263,0xc84032,0xe8dfca,0x7d3240,0x343552,0xd48a4a],glow:0xffbe6e,light:0xffc98c,style:'carpet'},
 {tone:0xffd49a,wall:0x6a4a36,floor:0x8a6242,floorB:0x795538,ceil:0xded1bb,accent:0x8f5a2e,wain:0x4b3526,base:0x6c5948,awn:0x345544,goods:[0xc98d55,0xf1dfbf,0x7f4a2c,0xe8c27a,0x4b6b55,0xbf6d42],glow:0xffd99d,light:0xffddb0,style:'wood'},
 {tone:0xe4f7ec,wall:0xaebfb8,floor:0xc9d3ce,floorB:0xb9c5bf,ceil:0xf1f4f1,accent:0x2f8b63,wain:0x6c8b81,base:0xbfc7c2,awn:0x24795b,goods:[0xeef3f1,0x3fa87a,0x8fc4e0,0xd8e4dc,0x6bb38f,0xf2f2e8],glow:0xf2fff6,light:0xf0fff7,style:'tile'},
 {tone:0xffb6cf,wall:0x392a42,floor:0x4c3a4c,floorB:0x403143,ceil:0x2a2231,accent:0xd55a91,wain:0x2a1f31,base:0x4d3c52,awn:0x7b2f58,goods:[0xe45c8f,0x49a0c7,0xf1c73c,0xeee9dd,0x9a5fc2,0xd9643e],glow:0xffb5d2,light:0xffc7dd,style:'carpet'},
 {tone:0xffd9a3,wall:0x9a7a59,floor:0xb18d66,floorB:0x9f7d5a,ceil:0xf0e6d2,accent:0xa45f2d,wain:0x6e523a,base:0x8c7961,awn:0x8a4c24,goods:[0xd69b56,0xf0d3a1,0xac6c3a,0xe9dcc0,0x9d5630,0xf6e4be],glow:0xffddb0,light:0xffe1b8,style:'tile'},
 {tone:0xe8f4c4,wall:0x50634f,floor:0x7d8376,floorB:0x6d7368,ceil:0xd6dacb,accent:0x3c8c48,wain:0x37483a,base:0x58615a,awn:0x2f6e3a,goods:[0x64a63f,0xd94b34,0xf0b62c,0x78b7d6,0xe8d9b5,0x9ac85e],glow:0xf1ffd4,light:0xf2ffe0,style:'tile'},
 {tone:0xffb36e,wall:0x5d2d2d,floor:0x6e4b35,floorB:0x5e3f2d,ceil:0x3a2625,accent:0xd8562a,wain:0x3b2222,base:0x5c4640,awn:0xa83226,goods:[0xf1b449,0xc73a2b,0xe9e0cc,0x7c9a4c,0xe58a2f,0x8e3e2b],glow:0xffbc78,light:0xffca90,style:'checker'},
 {tone:0xd8e6ff,wall:0x3d4654,floor:0x6f7883,floorB:0x5e6671,ceil:0xd8dde4,accent:0x2f5fa8,wain:0x242a34,base:0x525a66,awn:0x24467a,goods:[0xe9edf2,0x3b6eb5,0xd8dde4,0xb84242,0xe7c15c,0x8a97a5],glow:0xeaf2ff,light:0xe8f0ff,style:'checker'}
]
const cssHex=n=>'#'+n.toString(16).padStart(6,'0')
function shadeHex(n,f){const c=new T.Color(n);return '#'+c.multiplyScalar(f).getHexString()}
function paintedPanel(w,h,draw){
 const c=document.createElement('canvas');c.width=w;c.height=h
 const k=c.getContext('2d');draw(k,w,h)
 const t=new T.CanvasTexture(c);t.colorSpace=T.SRGBColorSpace;t.anisotropy=4
 return t
}
const storeGlassMat=new T.MeshStandardMaterial({color:0xa9c9da,transparent:true,opacity:.22,roughness:.05,metalness:.32,envMapIntensity:1.65,side:T.DoubleSide,depthWrite:false})
const doorMat=(()=>{
 const tex=paintedPanel(256,512,(k,w,h)=>{
  k.clearRect(0,0,w,h)
  // Glastuer mit dunklem Metallrahmen, Stossstange und Griff.
  const g=k.createLinearGradient(0,0,0,h)
  g.addColorStop(0,'rgba(172,204,224,.26)');g.addColorStop(.55,'rgba(115,145,168,.15)');g.addColorStop(1,'rgba(62,84,104,.34)')
  k.fillStyle=g;k.fillRect(24,24,w-48,h-48)
  k.fillStyle='rgba(255,255,255,.17)';k.beginPath();k.moveTo(52,24);k.lineTo(112,24);k.lineTo(42,488);k.lineTo(24,488);k.lineTo(24,300);k.closePath();k.fill()
  k.strokeStyle='#1c222a';k.lineWidth=26;k.strokeRect(13,13,w-26,h-26)
  k.strokeStyle='#3c4652';k.lineWidth=5;k.strokeRect(27,27,w-54,h-54)
  k.fillStyle='#222933';k.fillRect(28,404,w-56,78)
  k.fillStyle='#aab3bf';k.fillRect(28,404,w-56,7)
  k.fillStyle='#c9d0d8';k.fillRect(205,208,12,132)
  k.fillStyle='#6e7884';k.fillRect(199,204,6,140)
  k.fillStyle='#e8eef4';k.fillRect(60,200,42,92)
  k.fillStyle='#222933';k.font='bold 24px Arial';k.textAlign='center';k.fillText('ZIEHEN',81,254)
  k.fillStyle='#b24a3f';k.beginPath();k.arc(81,292,11,0,PI*2);k.fill()
 })
 return new T.MeshStandardMaterial({map:tex,transparent:true,roughness:.28,metalness:.32,envMapIntensity:1.1,side:T.DoubleSide,depthWrite:false})
})()
function shopInterior(variant){
 const look=SHOP_LOOKS[variant%SHOP_LOOKS.length]
 let map=paintedPanel(512,512,(k,w,h)=>{
  const rr=createRng(variant*37+87).next
  const rect=(c,x,y,ww,hh)=>{k.fillStyle=c;k.fillRect(x,y,ww,hh)}
  const tone=cssHex(look.tone),wall=cssHex(look.wall),accent=cssHex(look.accent)
  rect(shadeHex(look.wall,.42),0,0,w,h)
  rect(shadeHex(look.wall,.94),0,64,w,342)
  // Wandstruktur: Fugen, Paneele und dunkler Sockel
  for(let i=0;i<48;i++)rect('rgba(10,6,6,.11)',i*11,70,2,320)
  for(let i=0;i<3;i++)rect('rgba(255,240,210,.06)',40+i*160,72,116,220)
  // Deckenbalken und warme Pendelleuchten
  rect('#17151b',0,0,w,58)
  for(let i=0;i<3;i++){
   const x=92+i*164
   const radiance=k.createRadialGradient(x,104,4,x,104,122)
   radiance.addColorStop(0,tone);radiance.addColorStop(.34,shadeHex(look.tone,.62)+'88');radiance.addColorStop(1,shadeHex(look.tone,1)+'00')
   rect(radiance,0,0,512,330)
   rect('#14151b',x-2,28,4,64)
   k.fillStyle='#1f2027';k.beginPath();k.moveTo(x-38,96);k.lineTo(x+38,96);k.lineTo(x+24,82);k.lineTo(x-24,82);k.closePath();k.fill()
   rect('#fff4d3',x-32,96,64,6)
  }
  // Rückwandregale mit Ware
  rect('#1a1519',16,146,480,208)
  const shelfCol=shadeHex(look.wain,.8), boardCol='#7a5a40'
  for(let r=0;r<5;r++){
   const y=164+r*43
   rect(boardCol,20,y+28,472,6);rect(tone,20,y+33,472,1)
   for(let x=28;x<486;x+=15+Math.floor(rr()*5)){
    const hh=10+rr()*23,ww=9+rr()*5,gc=cssHex(look.goods[Math.floor(rr()*look.goods.length)])
    rect(gc,x,y+28-hh,ww,hh);rect('rgba(20,12,14,.32)',x+ww-2,y+28-hh,2,hh)
    rect('rgba(255,248,230,.28)',x+1,y+28-hh,ww*.42,2)
   }
  }
  for(const x of [16,170,326,482])rect(shelfCol,x,146,6,210)
  // Theke mit Kasse/Auslage
  rect('#211a20',0,342,w,18);rect(accent,0,356,w,10);rect(shadeHex(look.wain,.92),0,366,w,76)
  rect('rgba(255,235,205,.08)',0,366,w,46)
  rect('#15151c',358,296,86,60);rect(tone,366,304,58,26);rect('#e6e0d4',370,308,20,14)
  rect('#262029',46,310,150,38);rect(shadeHex(look.goods[1%look.goods.length],1),52,318,48,22);rect(shadeHex(look.goods[3%look.goods.length],1),108,322,34,18)
  // Boden mit Spiegelung
  const fl=k.createLinearGradient(0,430,0,512);fl.addColorStop(0,shadeHex(look.floor,1.18));fl.addColorStop(1,shadeHex(look.floor,.58))
  rect(fl,0,432,w,80)
  for(let i=0;i<5;i++)rect('rgba(255,214,160,.08)',40+i*98,438,48,72)
  // Glastönung und Reflexionsstreifen
  const glaze=k.createLinearGradient(0,0,0,512)
  glaze.addColorStop(0,'rgba(110,150,195,.34)');glaze.addColorStop(.44,'rgba(45,60,82,.08)');glaze.addColorStop(1,'rgba(19,29,43,.42)')
  rect(glaze,0,0,w,h)
  k.save();k.transform(1,0,-.46,1,0,0)
  rect('rgba(190,225,255,.08)',230,0,96,512);rect('rgba(255,242,205,.09)',356,0,20,512);rect('rgba(190,225,255,.045)',80,0,28,512)
  k.restore()
  // dezente Werbeplakate
  rect('rgba(20,16,22,.55)',38,78,82,52);rect(tone,44,84,70,40);rect(shadeHex(look.accent,1),48,94,42,6);rect(shadeHex(look.wall,1.4),48,104,54,4)
 })
 return new T.MeshBasicMaterial({map,fog:true})
}
function updateDoorMatrix(d){
 if(!storeDoorMesh)return
 storeDoorDummy.position.set(d.x+d.slideX*d.open,d.y,d.z+d.slideZ*d.open)
 storeDoorDummy.rotation.set(0,d.a,0);storeDoorDummy.scale.set(1.46,2.54,1);storeDoorDummy.updateMatrix()
 storeDoorMesh.setMatrixAt(d.idx,storeDoorDummy.matrix);storeDoorMesh.instanceMatrix.needsUpdate=true
}
const storeDoorDummy=new T.Object3D()
function setShopDisplays(b,show){
 for(const wp of b.windows){
  const mesh=storeDisplayMeshes[wp.v];if(!mesh)continue
  storeDoorDummy.position.set(wp.x,wp.y,wp.z);storeDoorDummy.rotation.set(0,wp.a,0);storeDoorDummy.scale.set(show?wp.w:0,show?wp.h:0,1);storeDoorDummy.updateMatrix()
  mesh.setMatrixAt(wp.idx,storeDoorDummy.matrix);mesh.instanceMatrix.needsUpdate=true
 }
 b.displaysOn=show
}
function retailGlass(){
 const g=storeDoorDummy
 if(!storefrontPanes.length)return
 storeGlassMesh=new T.InstancedMesh(ctx.plane,storeGlassMat,storefrontPanes.length)
 storefrontPanes.forEach((wp,i)=>{
  g.position.set(wp.x,wp.y,wp.z);g.rotation.set(0,wp.a,0);g.scale.set(wp.w,wp.h,1);g.updateMatrix()
  storeGlassMesh.setMatrixAt(i,g.matrix)
 })
 storeGlassMesh.instanceMatrix.needsUpdate=true;storeGlassMesh.frustumCulled=false;storeGlassMesh.renderOrder=2;scene.add(storeGlassMesh)
 storeDoorMesh=new T.InstancedMesh(ctx.plane,doorMat,Math.max(1,storefrontDoors.length))
 storeDoorMesh.count=storefrontDoors.length;storeDoorMesh.frustumCulled=false;storeDoorMesh.renderOrder=3;scene.add(storeDoorMesh)
 storefrontDoors.forEach((d,i)=>{d.idx=i;updateDoorMatrix(d)})
 const buckets=Array.from({length:9},()=>[])
 for(const wp of windowPaint)buckets[wp.v%9].push(wp)
 storeDisplayMeshes=buckets.map((arr,v)=>{
  if(!arr.length)return null
  const mat=shopInterior(v),im=new T.InstancedMesh(ctx.plane,mat,arr.length)
  arr.forEach((wp,i)=>{
   wp.idx=i;g.position.set(wp.x,wp.y,wp.z);g.rotation.set(0,wp.a,0);g.scale.set(wp.w,wp.h,1);g.updateMatrix();im.setMatrixAt(i,g.matrix)
  })
  im.instanceMatrix.needsUpdate=true;im.frustumCulled=false;im.renderOrder=1;scene.add(im);return im
 })
}
function lightDecorations(){
 let glow=new T.SpriteMaterial({map:paintedPanel(96,96,k=>{
  let grad=k.createRadialGradient(48,48,0,48,48,48)
  grad.addColorStop(0,'#fff6dfff');grad.addColorStop(.085,'#ffecbfa8')
  grad.addColorStop(.31,'#ffc9693b');grad.addColorStop(1,'#ff903100')
  k.fillStyle=grad;k.fillRect(0,0,96,96)
 }),blending:T.AdditiveBlending,depthWrite:false,transparent:true})
 for(let [x,z,lamp] of lightPoints){
  const haze=new T.Sprite(glow);haze.position.set(x,4.982,z);haze.scale.set(2.54,1.56,1);scene.add(haze)
  if(lamp)lamp.haze=haze
 }
}
// Ampeln und die drei Poller daneben: eigene bewegliche Objekte, die bei Fahrt umfallen.
const signals=[],bollards=[]
function crossingPost(X,Z,s){
 const x=X+s*5.038,z=Z-s*6.86
 const sig={kind:'signal',x,z,s,broken:false,fall:null,breakSpeed:2.1,X,Z}
 const pole=ctx.addCircle(x,z,.052,2.34),boxY=ctx.addBox(x,z,.208,.182,0,1.305,1.04),head=ctx.addBox(x,z,.37,.314,0,3.375,2.34)
 for(const c of [pole,boxY,head])c.prop=sig
 sig.lamps=[0x4a1010,0x4a3c10,0x104a20].map(c=>new T.MeshBasicMaterial({color:c}))
 for(let j=0;j<3;j++)box(scene,sig.lamps[j],x,3.52-j*.17,z-s*.17,.14,.14,.08)
 ctx.MAP.signals.push({X,Z,s,obj:sig})
 signals.push(sig)
 for(let j=0;j<3;j++){
  const u=x-s*.09,v=z-s*(.47+j*1.1)
  const b={kind:'bollard',x:u,z:v,broken:false,fall:null,breakSpeed:1.7}
  ctx.addCircle(u,v,.059,1.025).prop=b
  bollards.push(b)
 }
}
function fixtures(){
 for(let X of [-38,0,38])for(let Z of [-38,0,38]){
  for(let s of [-1,1]){
   crossingPost(X,Z,s)
   for(let k of [-1,1]){
    let x=X+s*4.63,z=Z+k*11.54
    ctx.B(0x24222a,x,.021,z,.31,.033,.69)
    for(let i=0;i<7;i++)ctx.B(0x706b65,x,.041,z-.273+.092*i,.29,.01,.032)
   }
  }
  ctx.MAP.crosswalks.push({x:X,z:Z-6.5,w:9.6,d:2.2,axis:'x'},{x:X,z:Z+6.5,w:9.6,d:2.2,axis:'x'},{x:X-6.5,z:Z,w:2.2,d:9.6,axis:'z'},{x:X+6.5,z:Z,w:2.2,d:9.6,axis:'z'})
 }
}
function carFinish(){
 ctx.carPaint.onBeforeCompile=shader=>{
  shader.vertexShader='varying vec3 carPoint;\n'+shader.vertexShader.replace('#include <project_vertex>',`
   carPoint=(modelMatrix*vec4(transformed,1.)).xyz;
   #include <project_vertex>`)
  shader.fragmentShader='varying vec3 carPoint;\n'+shader.fragmentShader.replace('#include <opaque_fragment>',`
   vec3 N=inverseTransformDirection(normal,viewMatrix);
   vec3 eye=normalize(cameraPosition-carPoint);
   vec3 R=reflect(-eye,N);
   float hor=R.y+.06*sin(17.*R.x+carPoint.z*.5)+.07*sin(8.*R.z);
   vec3 city=mix(vec3(.029,.031,.05),vec3(.225,.151,.126),smoothstep(.0,.6,hor));
   vec2 glass=fract(vec2((R.x+R.z)*17.,R.y*10.)+.029*carPoint.xy);
   city+=vec3(.155,.24,.31)*step(.3,glass.x)*step(.36,glass.y)*step(.05,R.y);
   vec3 env=mix(city,mix(vec3(1.,.61,.39),vec3(.21,.32,.54),smoothstep(.3,.94,R.y)),smoothstep(.43,.48,hor));
   float fren=pow(1.-clamp(dot(eye,N),.0,1.),3.);
   float gloss=step(.16,carPoint.y)*(.088+.36*fren);
   if(vColor.b>vColor.r*1.87 && carPoint.y>1.0)gloss+=.205;
   outgoingLight=mix(outgoingLight,env,gloss);
   outgoingLight+=vec3(.95,.12,.045)*step(.59,vColor.r)*(1.-step(.072,vColor.g))*step(.68,carPoint.y)*.41;
   #include <opaque_fragment>`)
 }
}


// Gemeinsam genutzte Oberflächen für die Häuser über den Ladenfronten.
const upperFloors=(()=>{
 const walls=[],panes=[]
 const palette=[
  ['#a95139','#c99879','#efd0a3',0xdda77f,0x403b40],
  ['#c98d69','#b58469','#ecd7ac',0xf4d2af,0x54494a],
  ['#e5c89c','#b8a283','#fff1c4',0xf2dfbd,0x715547],
  ['#869798','#65787a','#c0c4b3',0xd9d1b5,0x344450],
  ['#983f2c','#bf8864','#edc292',0xdb9f74,0x383541],
  ['#e2a969','#bc8653','#fbdba2',0xf7d5a6,0x5c4541],
  ['#95929c','#666c7d','#d8d3cb',0xd6d1c2,0x343d4b],
  ['#cf9565','#c79474','#fae6c1',0xefd6b3,0x624a42]
 ]
 const random=createRng(14103).next
 // Eine Kachel enthält ein 3 × 3 m grosses Feld. Die zufällige Körnung und
 // die feinen Streifen gehören zur Textur, sie benötigen keine Einzelobjekte.
 function atlas(cols,rows,draw){
  const cv=document.createElement('canvas')
  cv.width=256*cols;cv.height=256*rows
  let k=cv.getContext('2d')
  for(let j=0;j<rows;j++)for(let i=0;i<cols;i++){
   k.save();k.translate(i*256,j*256)
   k.beginPath();k.rect(0,0,256,256);k.clip()
   const rect=(c,x,y,w,h)=>{k.fillStyle=c;k.fillRect(x,y,w,h)}
   const fade=(x,y,w,h,from,to)=>{
    const c=k.createLinearGradient(x,y,x,y+h)
    c.addColorStop(0,from);c.addColorStop(1,to);rect(c,x,y,w,h)
   }
   draw(i,j,k,rect,fade)
   k.restore()
  }
  let map=new T.CanvasTexture(cv);map.colorSpace=T.SRGBColorSpace;map.anisotropy=4
  return map
 }
 function masonry(i,j,k,rect,fade){
  const [base,mortar,stone]=palette[j]
  const brick=j===0||j===4,slab=j===3||j===6,render=j===1||j===7
  rect(base,0,0,256,256)
  if(!render){
   let bw=brick?24:slab?128:64,bh=brick?8:slab?64:32
   for(let y=-4,n=0;y<256;y+=bh,n++){
    let shift=(slab?0:(n%2)*bw*.5)
    for(let x=-shift;x<256;x+=bw){
     rect(mortar,x,y,bw,brick?1:1.6);rect(mortar,x,y,1,bh)
     rect('#fff7d534',x+1,y+1,bw-1,1)
     rect('#29170f36',x+1,y+bh-1,bw-1,1)
     k.globalAlpha=random()*(brick?.215:.085)
     rect(random()<.51?'#391d26':'#ffdbb8',x+1,y+1,bw-1,bh-1);k.globalAlpha=1
    }
   }
  }
  for(let d=0;d<55;d++){
   const x=random()*256,y=random()*210
   fade(x,y,random()*11+1,random()*120+4,'#33191211','#36292600')
  }
  for(let d=0;d<1900;d++)rect(random()>.51?'#fff5df27':'#4326352a',random()*256,random()*256,1.1,1.6)
  const w=(slab?182:151),x=(256-w)/2
  // Fensterlaibungen, Putzkanten und Schatten unter dem Gesims.
  rect('#24132148',x-8,35,w+16,181)
  rect(stone,x-5,35,w+10,179)
  rect('#3d2729',x+1,38,w-2,175)
  if(!slab){
   if(brick){
    const size=(w+24)/17
    for(let n=0;n<17;n++){
     rect(mortar,x-12+n*size,17,size,22)
     rect(n===8?stone:base,x-11+n*size,18,size-1,20)
    }
   }else{
    rect(stone,x-14,25,w+28,12)
    rect('#fff8df8c',x-14,24,w+28,2)
    rect('#3d201b60',x-7,36,w+14,3)
   }
  }
  fade(x-8,214,w+16,32,'#24162392','#24162300')
  fade(0,0,256,20,'#2a161a3f','#2a161a00')
  rect(stone,x-13,208,w+26,7)
  rect('#ffefd994',x-13,208,w+26,2)
 }
 function glass(i,j,k,rect,fade){
  const lit=j===3,shade=j===1
  if(lit){
   fade(0,0,256,256,'#ed893c','#ffa849')
   let glow=k.createRadialGradient(112+i*10,109,0,112+i*10,109,154)
   glow.addColorStop(0,'#fff5bb');glow.addColorStop(1,'#f9b85b00')
   rect(glow,0,0,256,256)
   rect('#814732',0,0,256,20);rect('#97572e',36+i*9,0,6,256)
   rect('#522529',0,202-i*11,66,94);rect('#522529',197,214,65,51)
   rect('#502528',188,0,2,67);rect('#fff7d3',158,65,62,5)
  }else{
   fade(0,0,256,256,shade?'#293142':'#314354','#192533')
   for(let a=0;a<19;a++){
    const x=256*random(),y=random()*90+90
    rect(a%2?'#243143':'#1b2939',x,y,random()*68+12,256-y)
   }
   fade(0,0,256,144,'#6d8fa865','#88b2e600')
  }
  if(i===1||shade){
   let height=52+Math.round(random()*110)
   rect(lit?'#a87b53':'#5c6470',0,0,256,height)
   for(let y=6;y<height;y+=6)rect('#1f1a255f',0,y,256,2)
   rect('#2317237a',0,height,256,5)
  }else if(i===0||i===2){
   for(let n of [0,1]){
    let w=18+random()*59,x=n?256-w:0
    rect(lit?'#843930aa':'#9dacb047',x,0,w,256)
    for(let u=0;u<w;u+=7)rect('#190e2130',x+u,0,2,256)
   }
  }
  for(let a=0;a<3;a++){
   let x=random()*250
   k.fillStyle='#f9ebd513';k.beginPath();k.moveTo(x,0);k.lineTo(x+7,0)
   k.lineTo(x-84,256);k.lineTo(x-93,256);k.closePath();k.fill()
  }
  fade(0,0,256,53,'#171821b3','#13182600')
  for(let x of [0,121,242]){
   rect('#142031',x,0,14,256)
   rect('#72818b',x+1,0,2,256)
  }
  for(let y of [0,73,245]){
   rect('#19222b',0,y,256,11)
   rect('#9a9b8e',0,y,256,2)
  }
 }
 function add(X,Z,h,levels,wall,side,s,a){
  const j=Math.max(0,[0xbd7660,0xd39b79,0xe2cba5,0x89999a,0xbb6651,0xddae78,0x9296a5,0xdbb094].indexOf(wall))
  const dir=side?s:-s,slab=j===3||j===6,w=slab?2.06:1.68
  const [, , ,trim,steel]=palette[j]
  function detail(c,u,y,v,width,height,depth){
   if(side)ctx.B(c,X+u*dir,y,Z+s*(6+v),width,height,depth)
   else ctx.B(c,X+s*(6+v),y,Z+u*dir,depth,height,width)
  }
  const balcony=random()<.45,balconyColumn=random()<.5?0:3
  const balconySpan=random()<.32
  if(j===2||j===5||slab){
   for(let n=0;n<=4;n++)detail(trim,n*3-6,4+levels*1.5,.065,.148,levels*3,.143)
  }
  if(!slab){
   detail(steel,-5.78,4+levels*1.5,.099,.101,levels*3,.112)
   for(let n=0;n<levels;n++)detail(trim,-5.78,4.34+3*n,.107,.146,.081,.139)
  }
  detail(trim,0,h-.42,.094,12,.159,.21)
  detail(steel,0,h-.56,.05,12,.077,.109)
  for(let l=0;l<levels;l++){
   const base=4+l*3
   if(slab||j===2||j===5)detail(trim,0,base+.021,.053,12,.121,.126)
   for(let index=0;index<4;index++){
    const r=rnd(),u=-4.5+index*3
    const z=Z+(side?s*6.02:u*dir),x=X+(side?u*dir:s*6.02)
    walls.push([x,base+1.5,z,a,3,3,(l+index)%4,j])
    const tile=r<.216?3:r<.42?1:r<.78?2:0
    panes.push([x+(side?0:s*.019),base+1.56,z+(side?s*.019:0),a,w,1.955,Math.floor(random()*4),tile])
    detail(trim,u,base+.51,.119,w+.32,.115,.241)
    if(j===2||j===7)detail(trim,u,base+2.652,.106,w+.34,.103,.215)
    const porch=balcony&&(index===balconyColumn||(balconySpan&&index===3-balconyColumn))
    if(porch){
     const width=2.54
     detail(trim,u,base+.258,.512,width,.141,1.04)
     detail(steel,u,base+.233,.981,width,.087,.151)
     detail(steel,u,base+1.239,1.011,width,.073,.068)
     for(let s of [-1,1])detail(steel,u+s*1.236,base+1.239,.53,.059,.073,1.035)
     for(let n=0;n<=10;n++)detail(steel,u-1.233+n*.2466,base+.747,1.005,.035,.93,.035)
     if(r>.63){
      detail(0x944424,u+.552,base+1.128,1.07,1.03,.218,.256)
      detail(0x526438,u+.561,base+1.293,1.076,1.09,.174,.292)
     }
    }else if(r>.939){
     let xoff=u-1.048
     detail(0x504945,xoff,base+.813,.179,.64,.528,.34)
     detail(0xb9afa1,xoff,base+.84,.208,.635,.47,.334)
     for(let b=-2;b<=2;b++)detail(0x4a4a4a,xoff-.055,base+.83+.064*b,.378,.405,.03,.03)
    }
   }
  }
 }
 function batch(arr,mat,nx,ny){
  const pts=[],normals=[],uv=[],indices=[]
  for(const [x,y,z,a,w,h,u,v] of arr){
   const start=pts.length/3,dx=Math.cos(a),dz=Math.sin(a)
   for(let i of [0,1,3,2]){
    let right=i%2,top=i>1?1:0,d=w*(right-.5)
    pts.push(x+d*dx,y+h*(top-.5),z-d*dz)
    normals.push(dz,0,dx)
    uv.push((u+.018+.964*right)/nx,1-(v+.982-.964*top)/ny)
   }
   indices.push(start,start+1,start+2,start,start+2,start+3)
  }
  const geo=new T.BufferGeometry()
  geo.setAttribute('position',new T.Float32BufferAttribute(pts,3))
  geo.setAttribute('normal',new T.Float32BufferAttribute(normals,3))
  geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2));geo.setIndex(indices)
  const m=new T.Mesh(geo,mat);m.receiveShadow=true;scene.add(m)
  arr.length=0
 }
 function finish(){
  const masonryMap=atlas(4,8,masonry),glassMap=atlas(4,4,glass)
  const material=new T.MeshLambertMaterial({map:masonryMap})
  batch(walls,material,4,8)
  const windows=new T.MeshLambertMaterial({map:glassMap,color:0xbabec1,emissive:0xffffff,emissiveIntensity:.58,emissiveMap:glassMap})
  // In den Scheiben verschiebt sich die Spiegelung mit der Kameraposition.
  windows.onBeforeCompile=shader=>{
   shader.vertexShader='varying vec3 facadeRay;\n'+shader.vertexShader.replace('#include <begin_vertex>',
    '#include <begin_vertex>\nfacadeRay = (modelMatrix * vec4(position,1.)).xyz - cameraPosition;')
   shader.fragmentShader='varying vec3 facadeRay;\n'+shader.fragmentShader.replace('#include <opaque_fragment>',`
    vec3 look=normalize(facadeRay);
    vec3 nrm=inverseTransformDirection(normal,viewMatrix);
    vec3 refl=reflect(look,nrm);
    float band=dot(refl.xz,vec2(15.2,19.4));
    float top=.092+.193*fract(sin(floor(band)*4.1)*422.41);
    float skyLine=smoothstep(top-.018,top+.018,refl.y);
    vec3 glow=mix(vec3(.91,.48,.34),vec3(.2,.44,.67),smoothstep(.08,.55,refl.y));
    vec3 detail=mix(vec3(.041,.068,.095),glow,skyLine);
    float strength=(.14+.21*pow(1.-clamp(abs(dot(nrm,look)),0.,1.),2.))*(1.-smoothstep(.13,.46,diffuseColor.r));
    outgoingLight=mix(outgoingLight,detail,strength);
    #include <opaque_fragment>`)
  }
  batch(panes,windows,4,4)
 }
 return {add,finish}
})()
function facade(X,Z,h,levels,wall,side,s,a){upperFloors.add(X,Z,h,levels,wall,side,s,a)}
function finishFacades(){upperFloors.finish()}

const stores=[['KIOSK 24','#cb4028'],['RUHR KINO','#343256'],['KAFFEE','#18665c'],['APOTHEKE','#228053'],['VINYL','#b43a5e'],['BÄCKEREI','#9e5025'],['MARKT','#264579'],['IMBISS','#c85418'],['KLEIDER','#212332']]
const STORE_TYPES=['kiosk','kino','kaffee','apotheke','vinyl','baeckerei','markt','imbiss','barber']
// --- Begehbare Sonderorte: KFC, Supermarkt, Polizeiwache, Privatgarage ---
const CUSTOM_ROOMS=[],vendors=[]
let playerInsideRoom=null
const roomLight=new T.PointLight(0xffe0b0,0,18,1.7);scene.add(roomLight)
function setObstacleActive(b,on){
 if(!b)return
 const i=ctx.obstacles.indexOf(b)
 if(on&&i<0){ctx.obstacles.push(b);ctx.obsDirty=true}
 else if(!on&&i>=0){ctx.obstacles.splice(i,1);ctx.obsDirty=true}
}
function addAutoDoorPair(cx,cz,y,a,nx,nz,ux,uz,slide,off=.52){
 for(const s of [1,-1])storefrontDoors.push({x:cx+ux*off*s,y,z:cz+uz*off*s,a,nx,nz,ux,uz,slideX:ux*slide*s,slideZ:uz*slide*s,open:0,target:0})
}
function makeVendor(x,z,yaw,opt={}){
 const g=new T.Group();g.position.set(x,ctx.ground(x,z),z);g.rotation.y=yaw;g.scale.setScalar(opt.scale??.94);scene.add(g)
 const shirt=opt.shirt??0xe8e2d6,pants=opt.pants??0x262a33,skin=opt.skin??0xe3b08a,hair=opt.hair??0x2a1d18,cap=opt.cap??null,apron=opt.apron??0xc8172b,accent=opt.accent??0xfff4db
 for(const s of [-1,1]){
  box(g,pants,s*.125,.46,0,.17,.82,.19);box(g,0x1b1d22,s*.125,.065,-.045,.19,.11,.3)
 }
 mesh(g,cube,shirt,0,1.2,0,.56,.62,.34)
 box(g,apron,0,1.07,-.18,.44,.78,.045);box(g,accent,0,1.24,-.21,.2,.08,.02)
 const armL=group(g,-.34,1.44,0),armR=group(g,.34,1.44,0)
 for(const [a,s] of [[armL,-1],[armR,1]]){
  mesh(a,tube,shirt,0,-.25,0,.135,.52,.16);oval(a,skin,0,-.53,-.01,.13,.14,.14)
  a.rotation.z=-s*.08
 }
 cyl(g,skin,0,1.55,0,.14,.14,.14)
 const head=group(g,0,1.7,0)
 oval(head,skin,0,0,0,.32,.38,.33);oval(head,hair,0,.105,.025,.335,.22,.35)
 box(head,0x241b18,-.06,.025,-.158,.045,.03,.02);box(head,0x241b18,.06,.025,-.158,.045,.03,.02)
 box(head,0x8d4a3e,0,-.06,-.158,.075,.016,.018)
 if(cap!=null){
  const cg=group(head,0,.14,0)
  mesh(cg,tube,cap,0,.06,0,.335,.12,.345);box(cg,opt.brim??0x1c222c,0,.035,-.2,.26,.035,.22);box(cg,accent,0,.125,-.17,.12,.07,.03)
 }
 if(opt.badge)box(g,0xf1d37a,-.16,1.34,-.205,.09,.11,.025)
 if(opt.static!==false)vendors.push({g,head,armL,armR,x,z,ph:(x*1.7+z*.9)%6.28,baseY:ctx.ground(x,z)})
 return g
}
function inRoomRect(r,x,z){return x>r.x1&&x<r.x2&&z>r.z1&&z<r.z2}
function labelPlane(w,h,bg,fg,text,x,y,z,ry){
 const c=document.createElement('canvas');c.width=256;c.height=Math.max(64,Math.round(256*h/w))
 const k=c.getContext('2d');k.fillStyle=bg;k.fillRect(0,0,c.width,c.height)
 k.strokeStyle='rgba(255,255,255,.55)';k.lineWidth=6;k.strokeRect(6,6,c.width-12,c.height-12)
 k.fillStyle=fg;let fs=Math.round(c.height*.5);k.font='bold '+fs+'px Arial';k.textAlign='center';k.textBaseline='middle'
 while(k.measureText(text).width>c.width-28&&fs>8){fs--;k.font='bold '+fs+'px Arial'}
 k.fillText(text,c.width/2,c.height/2+2)
 const t=new T.CanvasTexture(c);t.colorSpace=T.SRGBColorSpace;t.anisotropy=4
 const m=new T.Mesh(new T.PlaneGeometry(w,h),new T.MeshBasicMaterial({map:t}))
 m.position.set(x,y,z);m.rotation.y=ry;scene.add(m);return m
}
// --- Innenraeume: 9 Ladenlayouts aus Instanz-Boxen (ein Zeichenaufruf pro Material) ---
const interiorTemplates={},interiorLambertMat=new T.MeshLambertMaterial({color:0xffffff}),interiorGlowMat=new T.MeshBasicMaterial({color:0xffffff})
const shopLight=new T.PointLight(0xffd6a8,0,15,1.8);scene.add(shopLight)
let playerInsideShop=null,shopScanT=0
function makeShopTemplate(type){
 if(interiorTemplates[type])return interiorTemplates[type]
 const parts=[],cs=[],spawns=[[2.6,0],[-2.6,0],[0,2.6],[0,-2.6],[4.35,0],[-4.35,0],[0,4.35],[0,-4.35]]
 const P=(x,y0,z,w,h,d,c,em=false)=>{if(w>0&&h>0&&d>0)parts.push({x,y0,z,w,h,d,c,em:!!em})}
 const C=(x,z,w,d,h=1.15)=>cs.push({x,z,w,d,h})
 const shade=(n,f)=>{const c=new T.Color(n).multiplyScalar(f);return c.getHex()}
 const idx=STORE_TYPES.indexOf(type),look=SHOP_LOOKS[Math.max(0,idx)],pal=look.goods
 function shelf(long,front,x,z,len,dep,h,palette,frame=0x493227,rows){
  const alongX=long==='x',w=alongX?len:dep,d=alongX?dep:len
  C(x,z,w,d,h)
  P(x,.12,z,w,.14,d,frame)
  P(x,.12+h-.05,z,w+.04,.05,d+.04,shade(frame,1.28))
  if(alongX){P(x,.12+h/2,z-front*(dep/2-.03),w,h,.06,frame);P(x-w/2+.035,.12+h/2,z,.07,h,d,frame);P(x+w/2-.035,.12+h/2,z,.07,h,d,frame)}
  else{P(x-front*(dep/2-.03),.12+h/2,z,.06,h,d,frame);P(x,.12+h/2,z-d/2+.035,d,h,.07,frame);P(x,.12+h/2,z+d/2-.035,d,h,.07,frame)}
  const rn=rows||Math.max(3,Math.floor(h/.42)),innerLen=len-.28,rowH=(h-.24)/rn
  for(let r=1;r<rn;r++)P(x,.12+.14+rowH*r,z,w*.93,.035,d*.82,shade(frame,1.3))
  for(let r=0;r<rn-1;r++){
   const y0=.12+.14+rowH*r+.04,n=Math.max(3,Math.floor(innerLen/.19))
   for(let i=0;i<n;i++){
    const t=innerLen*(i/(n-1||1))-innerLen/2,hh=Math.min(rowH-.07,.13+((i*7+r*3)%4)*.045),ww=.11+((i+r)%3)*.032
    const gc=palette[(i*2+r*5)%palette.length]
    if(alongX)P(x+t,y0,z+front*(dep/2-.14),ww,hh,.12,gc)
    else P(x+front*(dep/2-.14),y0,z+t,.12,hh,ww,gc)
   }
  }
 }
 function counter(x,z,w,d,h,base,top,accent){
  C(x,z,w,d,h);P(x,.12,z,w,h,d,base);P(x,.12+h,z,w+.08,.07,d+.08,top);P(x,.12+h*.52,z+d/2+.012,w*.92,.1,.03,accent)
  P(x,.12+h*.2,z-d/2+.01,w*.92,.07,.03,shade(accent,.6))
 }
 function tableSet(x,z,top,leg,chair){
  C(x,z,1.9,1.9,.95);P(x,.12+.72,z,.92,.06,.92,top);P(x,.12+.36,z,.12,.72,.12,leg)
  for(const [dx,dz] of [[-1,-1],[1,-1],[-1,1],[1,1]]){
   const cx=x+dx*.72,cz=z+dz*.72
   P(cx,.12+.42,cz,.42,.06,.42,chair);P(cx,.12+.21,cz,.07,.42,.07,leg)
   P(cx+(dx<0?.18:-.18),.12+.54,cz+(dz<0?.18:-.18),.06,.56,.44,chair)
  }
 }
 function crate(x,z,w,d,h,base,cols,rows=2){
  C(x,z,w,d,h);P(x,.12,z,w,h,d,shade(base,.78));P(x,.12+h,z,w+.05,.05,d+.05,base)
  const n=Math.max(3,Math.floor(w/.22))
  for(let r=0;r<rows;r++)for(let i=0;i<n;i++){
   const gx=x-w/2+.14+i*(w-.28)/(n-1||1)
   P(gx,.12+h-r*.09,z-d/2+.15,.16,.13,.26,cols[(i*3+r*2)%cols.length])
   P(gx,.12+h-r*.09,z+d*.08,.16,.13,.26,cols[(i*3+r*2+2)%cols.length])
  }
 }
 function poster(axis,along,y,w,h,color,em=false){
  if(axis==='z')P(along,y+.12,-5.61,w,h,.045,color,em)
  else P(-5.61,y+.12,along,.045,h,w,color,em)
 }
 function pendant(x,z,color,drop=2.95){
  P(x,.12+drop,z,.035,3.62-drop,.035,0x17181d);P(x,.12+drop-.16,z,.42,.06,.42,color,true);P(x,.12+drop-.21,z,.14,.06,.14,0xf6ecd2,true)
 }
 const wood=0x4d3527,woodTop=0xb08a5c,dark=0x24262c,steel=0xb9c2cc
 // Gemeinsame Rueckwandregale in der linken hinteren Ecke.
 shelf('x',1,-3.25,-5.20,4.0,.55,2.05,pal,wood)
 shelf('z',1,-5.20,-3.25,4.0,.55,2.05,pal,wood)
 if(type==='kiosk'){
  shelf('x',1,-3.3,3.25,3.9,.5,1.15,pal,0x554041,2)
  counter(3.3,-3.35,3.4,.7,1.0,0x49352b,woodTop,look.accent)
  P(3.9,1.13,-3.35,.46,.34,.36,0x22252b);P(3.86,1.22,-3.52,.34,.2,.03,0x9fdcff,true)
  P(2.3,1.13,-3.35,.36,.22,.28,0xd6cbb7);P(2.65,1.13,-3.35,.3,.3,.25,0xc94b37)
  shelf('x',1,3.25,-5.15,3.4,.58,2.08,look.goods,0x34373f,4)
  for(let r=0;r<4;r++)for(let i=0;i<7;i++)P(1.85+i*.46,1.03+r*.43,-4.84,.26,.26,.04,[0xe8f4ff,0xd9432f,0x3e87c9,0xf0be3a][(i+r)%4],true)
  crate(3.3,3.35,2.0,1.0,.92,0x5a4a40,[0xc74436,0xe5b63d,0x3b70a8,0xe7dfcc],1)
  pendant(0,0,look.glow,3.0)
 }else if(type==='kino'){
  counter(3.3,-3.35,3.5,.72,1.02,0x2a1d25,0x5c3a2f,0xd9a43b)
  P(4.15,1.14,-3.35,.62,.42,.45,0xb63a2d);P(4.02,1.5,-3.35,.5,.07,.38,0xf1d18a,true);P(2.4,1.14,-3.35,.5,.3,.34,0xdfd2b9)
  shelf('x',1,3.25,-5.15,3.4,.58,2.05,look.goods,0x32262d,4)
  for(let i=0;i<5;i++)poster('z',-4.35+i*1.72,1.45+.25*(i%2),1.32,1.85,[0x8e2a36,0x244f7a,0x7a5a28,0x4c315f,0x2f6356][i],true)
  poster('x',1.3,1.45,1.55,1.9,0x9c3340);poster('x',3.3,1.7,1.45,1.75,0x2f5c86)
  P(3.15,.12,3.25,2.5,.45,.85,0x4b2435);P(3.15,.55,2.86,2.5,.62,.18,0x652c40);P(3.15,.55,3.64,2.5,.62,.18,0x652c40);C(3.15,3.25,2.6,1.0,.85)
  pendant(-2.4,2.2,0xffb86a,2.8);pendant(2.4,2.2,0xffb86a,2.8)
 }else if(type==='kaffee'){
  counter(3.25,-3.35,3.5,.78,1.06,0x523828,0xc7a173,look.accent)
  P(4.15,1.2,-3.35,.72,.42,.42,steel);P(4.1,1.63,-3.35,.62,.07,.34,0x2a2b31);P(3.5,1.66,-3.35,.92,.34,.42,0x9fc6d8,true);P(3.5,1.2,-3.35,.92,.42,.38,0x3a2a22)
  for(let i=0;i<4;i++)P(3.16+i*.23,1.3,-3.33,.18,.14,.28,[0xd9a05e,0xb56c3e,0xf0d6ac,0x8d4a2e][i])
  tableSet(-3.25,3.25,0xdcc3a1,0x3b2a20,0x5d3b2c);tableSet(3.25,3.25,0xdcc3a1,0x3b2a20,0x5d3b2c)
  for(let i=0;i<3;i++)poster('z',-1.0+i*1.0,2.1,.55,.75,0x23282a);P(-4.6,1.35,-5.61,1.2,.65,.06,0x25272a)
  pendant(-3.25,3.25,0xffd49a,2.65);pendant(3.25,3.25,0xffd49a,2.65)
 }else if(type==='apotheke'){
  shelf('z',1,-5.20,3.25,4.0,.52,2.0,look.goods,0xc5cdc7,4)
  counter(3.25,-3.35,3.3,.72,1.05,0xd5ded9,0xf0f3f0,look.accent)
  P(3.95,1.17,-3.35,.42,.3,.3,0x8fa3a0);P(2.45,1.17,-3.35,.42,.2,.3,0xbfd8cf)
  poster('z',0,2.3,.16,.72,0x2fa36e,true);P(0,2.56,-5.58,.62,.16,.05,0x2fd68f,true)
  P(3.3,.12,3.45,2.0,.95,.85,0xe2e7e3);P(3.3,1.07,3.45,2.05,.06,.9,0xb9c5bf);C(3.3,3.45,2.0,.85,.95)
  for(let i=0;i<4;i++)P(2.55+i*.48,1.2,3.15,.3,.32,.22,[0x2f8b63,0x9ed7bd,0xeef5f0,0x3b8d71][i])
  pendant(-2.6,0,0xf0fff7,3.05);pendant(2.6,0,0xf0fff7,3.05)
 }else if(type==='vinyl'){
  shelf('x',1,-3.25,-5.20,4.0,.58,2.0,look.goods,0x2c2733,4)
  shelf('z',1,-5.20,-3.25,4.0,.58,2.0,look.goods,0x2c2733,4)
  crate(-3.25,3.15,2.5,1.05,.98,0x322b38,[0xe45c8f,0x49a0c7,0xf1c73c,0xeee9dd,0x9a5fc2,0x2f8f77],2)
  crate(3.25,3.25,2.4,1.05,.98,0x322b38,[0xf1c73c,0xe45c8f,0x2f6f9e,0xd9643e,0xf3eee0],2)
  counter(3.25,-3.35,3.4,.72,1.02,0x2a2530,0x5a4655,look.accent)
  P(2.3,1.17,-3.35,.72,.08,.55,0x1d1e25);P(2.3,1.26,-3.35,.42,.03,.42,0x15161b);P(2.3,1.3,-3.35,.1,.12,.1,0xe05a7f,true);P(3.95,1.17,-3.35,.36,.35,.3,0x22252b)
  for(let i=0;i<4;i++)poster('z',-1.9+i*1.22,1.65+i%2*.3,1.05,1.05,[0xe05685,0x3e8ec4,0xf0bf37,0x8d58b8][i],true)
  poster('x',1.1,1.9,1.0,1.0,0xf05a8d,true);poster('x',3.1,2.2,1.0,1.0,0x3b9dd0,true)
  pendant(0,-2.4,0xffb5d2,2.9)
 }else if(type==='baeckerei'){
  counter(3.25,-3.35,3.5,.78,1.05,0x6a4a31,0xd4b181,look.accent)
  P(3.55,1.2,-3.33,1.75,.42,.42,0xe9f2f5,true);P(3.55,1.1,-3.33,1.85,.14,.48,0x3d2b20)
  for(let r=0;r<2;r++)for(let i=0;i<5;i++)P(2.83+i*.33,1.27+r*.18,-3.18,.24,.14,.24,[0xc78a43,0xe2b06a,0x9c5b2c,0xf0d39e,0xb57238][(i+r)%5])
  P(4.35,1.18,-3.35,.35,.32,.34,0xcdd3d8)
  shelf('x',1,-3.25,-5.20,4.0,.58,2.05,look.goods,0x5a3d2a,4)
  tableSet(-3.25,3.25,0xe0c8a6,0x3c2b20,0x704b33)
  P(3.2,.12,3.3,2.2,.17,.72,0x5a3d2a);P(3.2,1.92,3.3,2.2,.07,.72,0x6e4a31);P(3.2,.12,3.3,.07,1.85,.07,0x5a3d2a);P(2.5,.12,3.3,.07,1.85,.07,0x5a3d2a);P(3.9,.12,3.3,.07,1.85,.07,0x5a3d2a)
  for(let r=0;r<3;r++)for(let i=0;i<6;i++)P(2.3+i*.34,.38+r*.5,3.5,.26,.2,.28,[0xd3914a,0xebc07c,0xb26b35,0xf2d8a5][(i+r)%4]);C(3.2,3.3,2.2,.72,1.85)
  pendant(-3.25,3.25,0xffddb0,2.7)
 }else if(type==='markt'){
  crate(-3.25,3.15,2.4,1.2,.95,0x6f5032,[0x5a9c3d,0x7fb64b,0x3f7f37,0xc73b2d,0xe7a72e,0xe9d5a5],2)
  crate(3.25,3.25,2.4,1.2,.95,0x6f5032,[0xd84a32,0xe9b23a,0x76a842,0x5a9c3d,0xe4d2aa,0x9a5b2e],2)
  counter(3.25,-3.35,3.35,.72,1.02,0x4a5a4c,0xc8c2a8,look.accent)
  P(3.95,1.17,-3.35,.4,.32,.34,0x2f3339);P(3.9,1.4,-3.5,.3,.16,.03,0x9fe0ff,true);P(2.35,1.17,-3.35,.55,.22,.32,0xdbcfb8)
  shelf('x',1,3.25,-5.15,3.4,.58,2.08,look.goods,0x3b4a3d,4)
  for(let r=0;r<4;r++)for(let i=0;i<7;i++)P(1.85+i*.46,1.03+r*.43,-4.84,.3,.27,.04,[0xd9eef5,0xe7b33c,0xb83a34,0x4e9d55][(i+r)%4],true)
  pendant(0,-2.3,0xf1ffd4,2.9)
 }else if(type==='imbiss'){
  counter(3.25,-3.35,3.4,.75,1.05,0x4c3028,0xbc9a78,look.accent)
  P(3.75,1.2,-3.35,.72,.42,.44,0x3b3e45);P(3.75,1.64,-3.35,.82,.12,.54,0x24262b);P(3.45,1.45,-3.1,.45,.05,.28,0xff8a2a,true);P(4.12,1.45,-3.1,.32,.05,.28,0xffb347,true)
  P(2.35,1.2,-3.35,.5,.38,.4,0x8e939a);P(2.35,1.6,-3.35,.56,.06,.46,0x272a30)
  poster('z',-2.6,2.15,1.5,.75,0x191b20,true);poster('z',1.3,2.15,1.5,.75,0x23242a,true)
  for(let i=0;i<5;i++){P(-3.3+i*.3,2.25,-5.55,.24,.05,.04,[0xf0a43a,0xd84b32,0xf0d58f,0x7fae4a,0xe6c37a][i],true)}
  P(-3.0,.12,3.35,3.2,.95,.58,0x4f3830);P(-3.0,1.07,3.35,3.3,.07,.7,0xc4a37e);C(-3.0,3.35,3.3,.7,.95)
  for(let i=0;i<4;i++){const sx=-4.2+i*.8;P(sx,.12,2.45,.34,.07,.34,0x2b2d33);P(sx,.12+.2,2.45,.06,.55,.06,0x777d85);P(sx,.72,2.45,.36,.05,.34,0xa4533a);C(sx,2.45,.36,.34,.75)}
  shelf('x',1,-3.25,-5.20,4.0,.55,2.05,look.goods,0x3d2a24,4)
  pendant(0,0,0xffbc78,2.95)
 }else{
  counter(3.25,-3.35,3.4,.68,1.0,0x2d3038,0xc9ced6,look.accent)
  P(3.9,1.17,-3.35,.32,.34,.26,0x1e2126);P(2.35,1.17,-3.35,.52,.28,.3,0xd6d0c4);P(4.35,1.17,-3.35,.24,.2,.22,0x4d82c6)
  for(let j=0;j<2;j++){
   const bz=2.65+j*1.65
   P(3.25,.12,bz,1.3,.12,1.25,0x25272d);P(3.25,.24,bz,.18,.34,.18,steel);P(3.25,.58,bz,.86,.2,.82,0x7d2633);P(3.25,1.04,bz-.34,.84,.74,.2,0x922d3c);P(3.25,.85,bz+.36,.68,.82,.16,0x3a3d45)
   P(3.25,1.02,bz+.46,.72,.08,.46,0x1e2026);P(3.25,1.3,bz-.48,.62,.1,.5,0xdad4c8);C(3.25,bz,1.35,1.25,1.3)
  }
  for(const vx of [-5.61,-5.2]){}
  poster('x',-3.25,1.75,.12,1.25,0xbfd7eb,true);poster('x',-1.6,1.75,.12,1.25,0xbfd7eb,true)
  poster('z',-4.1,1.75,1.25,.12,0xbfd7eb,true);poster('z',-2.35,1.75,1.25,.12,0xbfd7eb,true)
  poster('z',-3.25,1.75,1.25,1.1,0xbfd7eb,true)
  P(-5.56,1.35,-3.25,.05,.5,2.9,0xd7dfe6);P(-5.5,.3,-3.25,.06,1.0,.72,0x22262c)
  P(-4.95,.12,-4.6,.72,1.55,.72,0xd5dbe2);P(-4.95,1.72,-4.6,.8,.07,.8,0x2c3038);C(-4.95,-4.6,.8,.8,1.7)
  for(let i=0;i<4;i++)P(-3.8+i*.24,.12,5.25,.18,1.6,.18,i%2?0x2f6eb5:0xd9dee6,false)
  for(let i=0;i<6;i++)P(-3.86,.3+i*.24,5.25,.3,.11,.3,i%3===0?0xd94a45:i%3===1?0x3d78c4:0xf1f1ee,true)
  pendant(-2.5,0,0xeaf2ff,3.0);pendant(-2.5,-2.3,0xeaf2ff,3.0)
 }
 interiorTemplates[type]={parts,cs,spawns}
 return interiorTemplates[type]
}
function ensureShopInterior(b){
 if(b.interior)return b.interior
 const tpl=makeShopTemplate(b.type),look=SHOP_LOOKS[b.store],sx=b.sx,sz=b.sz
 const parts=[],glow=[]
 const A=(x,y0,z,w,h,d,c,em=false)=>{if(w>0&&h>0&&d>0)(em?glow:parts).push({x,y0,z,w,h,d,c})}
 const shade=(n,f)=>{const c=new T.Color(n).multiplyScalar(f);return c.getHex()}
 // Boden, Decke und Innenwaende der beiden Rueckseiten
 A(0,.10,0,11.36,.03,11.36,look.floor)
 if(look.style==='wood'){for(let i=-5;i<=5;i++)A(0,.128,i+.55,11.25,.012,.035,shade(look.floor,.78))
  for(let i=0;i<8;i++)A(-4.9+i*1.4,.128,-2.2,.14,.013,1.2,look.floorB)
 }else if(look.style==='tile'||look.style==='checker'){
  const step=look.style==='checker'?1.9:2.85
  let k=0
  for(let ix=0;ix<4;ix++)for(let iz=0;iz<4;iz++){const w=11.36/4,d=11.36/4;A(-5.68+w*(ix+.5),.128,-5.68+d*(iz+.5),w-.025,.012,d-.025,(ix+iz+k)%2?look.floor:look.floorB)}
 }else{A(0,.128,0,11.0,.012,.12,look.accent);A(0,.128,0,11.0,.012,.12,look.accent)}
 A(0,3.72,0,11.38,.08,11.38,look.ceil)
 for(let ix=-1;ix<=1;ix+=2)for(let iz=-1;iz<=1;iz+=2)A(ix*2.75,3.69,iz*2.75,.7,.035,.7,shade(look.ceil,.84))
 // Rueckwand x=-sx*5.68 und z=-sz*5.68
 for(const back of [0,1]){
  const wallC=look.wall,pos=-5.68*sx,posZ=-5.68*sz
  if(back===0){A(pos, .13,0,.12,3.58,11.3,wallC);A(pos+sx*.065,.13,0,.035,.86,11.0,look.wain);A(pos+sx*.07,.99,0,.04,.08,11.05,shade(look.wain,1.35));A(pos+sx*.07,3.5,0,.06,.14,11.1,shade(look.ceil,.9))}
  else{A(0,.13,posZ,11.3,3.58,.12,wallC);A(0,.13,posZ+sz*.065,11.0,.86,.035,look.wain);A(0,.99,posZ+sz*.07,11.05,.08,.04,shade(look.wain,1.35));A(0,3.5,posZ+sz*.07,11.1,.14,.06,shade(look.ceil,.9))}
 }
 // Schaufenster-Innenseite: schmale Fensterbank und Sturz, damit die Glaskanten sauber wirken.
 A(sx*5.64,.62,0,.16,.07,10.9,shade(look.wain,1.25));A(0,.62,sz*5.64,10.9,.07,.16,shade(look.wain,1.25))
 // Deckenleuchten entlang des Kreuzgangs
 A(0,3.66,-2.3,1.25,.035,.42,look.glow,true);A(0,3.66,2.3,1.25,.035,.42,look.glow,true);A(-2.3,3.66,0,.42,.035,1.25,look.glow,true);A(2.3,3.66,0,.42,.035,1.25,look.glow,true)
 for(const p of tpl.parts)A(p.x*sx,p.y0,p.z*sz,p.w,p.h,p.d,p.c,p.em)
 const group=new T.Group();group.position.set(b.X,0,b.Z);group.visible=false
 const dummy=new T.Object3D()
 function build(list,mat){if(!list.length)return;const im=new T.InstancedMesh(cube,mat,list.length)
  list.forEach((p,i)=>{dummy.position.set(p.x,p.y0+p.h/2,p.z);dummy.rotation.set(0,0,0);dummy.scale.set(p.w,p.h,p.d);dummy.updateMatrix();im.setMatrixAt(i,dummy.matrix);im.setColorAt(i,new T.Color(p.c))})
  im.instanceMatrix.needsUpdate=true;if(im.instanceColor)im.instanceColor.needsUpdate=true;im.frustumCulled=false;group.add(im)
 }
 build(parts,interiorLambertMat);build(glow,interiorGlowMat)
 scene.add(group);b.interior={group,spawns:tpl.spawns.map(([x,z])=>[x*sx,z*sz])}
 return b.interior
}
function shopsTick(dt){
 let inside=null
 if(!ctx.driving)for(const b of shops){if(Math.abs(ctx.p.x-b.X)<5.62&&Math.abs(ctx.p.z-b.Z)<5.62&&ctx.p.y<3.7){inside=b;break}}
 playerInsideShop=inside
 shopScanT-=dt
 if(shopScanT<=0){
  shopScanT=.16
  for(const b of shops){
   const d=Math.hypot(ctx.p.x-b.X,ctx.p.z-b.Z),near=d<30||inside===b
   if(near&&!b.interior){ensureShopInterior(b);setShopDisplays(b,false)}
   if(b.interior){b.interior.group.visible=near;if(near&&b.displaysOn!==false)setShopDisplays(b,false);else if(!near&&b.displaysOn!==true)setShopDisplays(b,true)}
  }
 }
 if(inside){shopLight.position.set(inside.X,2.9,inside.Z);shopLight.color.setHex(SHOP_LOOKS[inside.store].light);shopLight.intensity=42}else shopLight.intensity=0
 // Automatische Schiebetueren: oeffnen fuer Spieler und Fussgaenger in der Naehe.
 const agents=[];if(!ctx.driving)agents.push(ctx.p)
 for(const o of ctx.people)if(!o.down&&!o.crash&&o.body.visible)agents.push(o.body.position)
 if(ctx.mpMode)for(const r of ctx.mpRemotes.values())if(!r.drive)agents.push(r)
 for(const d of storefrontDoors){
  const pd=Math.abs(ctx.p.x-d.x)+Math.abs(ctx.p.z-d.z)
  if(d.open<.005&&!d.target&&pd>30)continue
  let want=0
  for(const a of agents){
   const dx=a.x-d.x,dz=a.z-d.z
   if(Math.abs(dx)>3.8||Math.abs(dz)>3.8)continue
   const along=dx*d.ux+dz*d.uz,across=dx*d.nx+dz*d.nz
   if(Math.abs(along)<1.3&&Math.abs(across)<2.6){want=1;break}
  }
  if(want!==d.target)d.target=want
  if(d.open!==d.target){d.open+=(d.target-d.open)*(1-Math.exp(-dt*11));if(Math.abs(d.open-d.target)<.003)d.open=d.target;updateDoorMatrix(d)}
 }
}
function venuesTick(dt){
 let best=null,bs=1e9
 for(const r of CUSTOM_ROOMS){
  if(ctx.p.x>r.x1&&ctx.p.x<r.x2&&ctx.p.z>r.z1&&ctx.p.z<r.z2){const a=(r.x2-r.x1)*(r.z2-r.z1);if(a<bs){bs=a;best=r}}
 }
 playerInsideRoom=best
 roomLight.intensity=best?(best.power||34):0
 if(best){roomLight.position.set(best.cx,2.75,best.cz);roomLight.color.setHex(best.light||0xffe2b8)}
 const g=ctx.GARAGE
 if(g.open!==g.target){
  const dir=Math.sign(g.target-g.open);g.open=clamp(g.open+dir*dt/1.35,0,1)
  if(Math.abs(g.open-g.target)<.004)g.open=g.target
  if(g.slats)g.slats.position.y=g.open*2.55
 }
 const gOn=g.open<.55
 if(g.doorCol&&g.doorColOn!==gOn){g.doorColOn=gOn;setObstacleActive(g.doorCol,gOn)}
 const q=ctx.POLICE
 if(q.cellOpen!==q.cellTarget){
  const dir=Math.sign(q.cellTarget-q.cellOpen);q.cellOpen=clamp(q.cellOpen+dir*dt/.8,0,1)
  if(Math.abs(q.cellOpen-q.cellTarget)<.004)q.cellOpen=q.cellTarget
  if(q.cellDoor)q.cellDoor.position.z=q.cell.doorZ+1.28*q.cellOpen
 }
 const qOn=q.cellOpen<.7
 if(q.cellCol&&q.cellColOn!==qOn){q.cellColOn=qOn;setObstacleActive(q.cellCol,qOn)}
 for(const v of vendors)if(v.g)v.g.position.y=v.baseY+Math.sin(ctx.time*1.6+v.ph)*.006
}
  Object.defineProperties(ctx, {
    "CUSTOM_ROOMS": { configurable: true, enumerable: true, get: () => CUSTOM_ROOMS, set: v => { CUSTOM_ROOMS = v } },
    "SHOP_LOOKS": { configurable: true, enumerable: true, get: () => SHOP_LOOKS, set: v => { SHOP_LOOKS = v } },
    "STORE_TYPES": { configurable: true, enumerable: true, get: () => STORE_TYPES, set: v => { STORE_TYPES = v } },
    "addAutoDoorPair": { configurable: true, enumerable: true, get: () => addAutoDoorPair, set: v => { addAutoDoorPair = v } },
    "bollards": { configurable: true, enumerable: true, get: () => bollards, set: v => { bollards = v } },
    "carFinish": { configurable: true, enumerable: true, get: () => carFinish, set: v => { carFinish = v } },
    "crossingPost": { configurable: true, enumerable: true, get: () => crossingPost, set: v => { crossingPost = v } },
    "cssHex": { configurable: true, enumerable: true, get: () => cssHex, set: v => { cssHex = v } },
    "doorMat": { configurable: true, enumerable: true, get: () => doorMat, set: v => { doorMat = v } },
    "ensureShopInterior": { configurable: true, enumerable: true, get: () => ensureShopInterior, set: v => { ensureShopInterior = v } },
    "facade": { configurable: true, enumerable: true, get: () => facade, set: v => { facade = v } },
    "finishFacades": { configurable: true, enumerable: true, get: () => finishFacades, set: v => { finishFacades = v } },
    "fixtures": { configurable: true, enumerable: true, get: () => fixtures, set: v => { fixtures = v } },
    "inRoomRect": { configurable: true, enumerable: true, get: () => inRoomRect, set: v => { inRoomRect = v } },
    "interiorGlowMat": { configurable: true, enumerable: true, get: () => interiorGlowMat, set: v => { interiorGlowMat = v } },
    "interiorLambertMat": { configurable: true, enumerable: true, get: () => interiorLambertMat, set: v => { interiorLambertMat = v } },
    "interiorTemplates": { configurable: true, enumerable: true, get: () => interiorTemplates, set: v => { interiorTemplates = v } },
    "labelPlane": { configurable: true, enumerable: true, get: () => labelPlane, set: v => { labelPlane = v } },
    "lightDecorations": { configurable: true, enumerable: true, get: () => lightDecorations, set: v => { lightDecorations = v } },
    "lightPoints": { configurable: true, enumerable: true, get: () => lightPoints, set: v => { lightPoints = v } },
    "makeShopTemplate": { configurable: true, enumerable: true, get: () => makeShopTemplate, set: v => { makeShopTemplate = v } },
    "makeVendor": { configurable: true, enumerable: true, get: () => makeVendor, set: v => { makeVendor = v } },
    "paintedPanel": { configurable: true, enumerable: true, get: () => paintedPanel, set: v => { paintedPanel = v } },
    "playerInsideRoom": { configurable: true, enumerable: true, get: () => playerInsideRoom, set: v => { playerInsideRoom = v } },
    "playerInsideShop": { configurable: true, enumerable: true, get: () => playerInsideShop, set: v => { playerInsideShop = v } },
    "retailGlass": { configurable: true, enumerable: true, get: () => retailGlass, set: v => { retailGlass = v } },
    "roomLight": { configurable: true, enumerable: true, get: () => roomLight, set: v => { roomLight = v } },
    "setObstacleActive": { configurable: true, enumerable: true, get: () => setObstacleActive, set: v => { setObstacleActive = v } },
    "setShopDisplays": { configurable: true, enumerable: true, get: () => setShopDisplays, set: v => { setShopDisplays = v } },
    "shadeHex": { configurable: true, enumerable: true, get: () => shadeHex, set: v => { shadeHex = v } },
    "shopInterior": { configurable: true, enumerable: true, get: () => shopInterior, set: v => { shopInterior = v } },
    "shopLight": { configurable: true, enumerable: true, get: () => shopLight, set: v => { shopLight = v } },
    "shopScanT": { configurable: true, enumerable: true, get: () => shopScanT, set: v => { shopScanT = v } },
    "shops": { configurable: true, enumerable: true, get: () => shops, set: v => { shops = v } },
    "shopsTick": { configurable: true, enumerable: true, get: () => shopsTick, set: v => { shopsTick = v } },
    "signals": { configurable: true, enumerable: true, get: () => signals, set: v => { signals = v } },
    "storeDisplayMeshes": { configurable: true, enumerable: true, get: () => storeDisplayMeshes, set: v => { storeDisplayMeshes = v } },
    "storeDoorDummy": { configurable: true, enumerable: true, get: () => storeDoorDummy, set: v => { storeDoorDummy = v } },
    "storeDoorMesh": { configurable: true, enumerable: true, get: () => storeDoorMesh, set: v => { storeDoorMesh = v } },
    "storeGlassMat": { configurable: true, enumerable: true, get: () => storeGlassMat, set: v => { storeGlassMat = v } },
    "storeGlassMesh": { configurable: true, enumerable: true, get: () => storeGlassMesh, set: v => { storeGlassMesh = v } },
    "storefrontDoors": { configurable: true, enumerable: true, get: () => storefrontDoors, set: v => { storefrontDoors = v } },
    "storefrontPanes": { configurable: true, enumerable: true, get: () => storefrontPanes, set: v => { storefrontPanes = v } },
    "stores": { configurable: true, enumerable: true, get: () => stores, set: v => { stores = v } },
    "updateDoorMatrix": { configurable: true, enumerable: true, get: () => updateDoorMatrix, set: v => { updateDoorMatrix = v } },
    "upperFloors": { configurable: true, enumerable: true, get: () => upperFloors, set: v => { upperFloors = v } },
    "vendors": { configurable: true, enumerable: true, get: () => vendors, set: v => { vendors = v } },
    "venuesTick": { configurable: true, enumerable: true, get: () => venuesTick, set: v => { venuesTick = v } },
    "windowPaint": { configurable: true, enumerable: true, get: () => windowPaint, set: v => { windowPaint = v } },
  })
}
