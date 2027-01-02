// world-base: aus dem frueheren Monolith extrahiert. Spielzustand kommt ueber ctx.
import { T, cube, tube, scene, V, renderer } from '../render/core.js'
import { terrainHeight } from '../core/terrain.js'
import { createRng } from '../core/rng.js'

export function install(ctx) {
  let realistic=false,realEnv=null,realEnvBuilt=false
  ctx.ground = terrainHeight

const obstacles=[],buildings=[],batches=new Map(),dummy=new T.Object3D()
// Räumlicher Hindernis-Hash (8-m-Zellen) für schnelle Abfragen statt Vollscan.
let obsDirty=true,obsHashN=-1;const obsHash=new Map(),OBS_CELL=8,dynObs=new Set()
function obsHashAdd(b){
 const rad=b.type==='circle'?b.r:Math.hypot(b.w,b.d)
 if(!isFinite(rad)||!isFinite(b.x)||!isFinite(b.z)){b._hr=undefined;return}
 const x0=Math.floor((b.x-rad)/OBS_CELL),x1=Math.floor((b.x+rad)/OBS_CELL),z0=Math.floor((b.z-rad)/OBS_CELL),z1=Math.floor((b.z+rad)/OBS_CELL)
 for(let j=z0;j<=z1;j++)for(let i=x0;i<=x1;i++){const k=i+','+j;let a=obsHash.get(k);if(!a)obsHash.set(k,a=[]);a.push(b)}
 b._hx=b.x;b._hz=b.z;b._hr=rad
}
function obsHashRemove(b){
 const rad=b._hr;if(rad===undefined)return
 const x0=Math.floor((b._hx-rad)/OBS_CELL),x1=Math.floor((b._hx+rad)/OBS_CELL),z0=Math.floor((b._hz-rad)/OBS_CELL),z1=Math.floor((b._hz+rad)/OBS_CELL)
 for(let j=z0;j<=z1;j++)for(let i=x0;i<=x1;i++){
  const k=i+','+j,a=obsHash.get(k);if(!a)continue
  const p=a.indexOf(b);if(p>=0){const last=a.pop();if(p<a.length)a[p]=last;if(!a.length)obsHash.delete(k)}
 }
 b._hr=undefined
}
function obsNear(x,z,r){
 if(obsDirty||obsHashN!==obstacles.length){
  obsDirty=false;obsHashN=obstacles.length;obsHash.clear();dynObs.clear()
  for(const b of obstacles){obsHashAdd(b);if(b.car)dynObs.add(b)}
 }else{
  // Autos bewegen ihre Hitboxen staendig; ihre Buckets werden vor jeder Abfrage nachgefuehrt.
  for(const b of dynObs){
   const rad=b.type==='circle'?b.r:Math.hypot(b.w,b.d)
   if(b.x!==b._hx||b.z!==b._hz||rad!==b._hr){obsHashRemove(b);obsHashAdd(b)}
  }
 }
 const out=[],seen=new Set(),x0=Math.floor((x-r)/OBS_CELL),x1=Math.floor((x+r)/OBS_CELL),z0=Math.floor((z-r)/OBS_CELL),z1=Math.floor((z+r)/OBS_CELL)
 for(let j=z0;j<=z1;j++)for(let i=x0;i<=x1;i++){const a=obsHash.get(i+','+j);if(!a)continue;for(const b of a)if(!seen.has(b)){seen.add(b);out.push(b)}}
 return out
}
// Einheitliche Hitboxen: gedrehte Rechtecke (box) und Kreise (circle).
// w/d = volle Breite/Tiefe in lokalen Achsen, angle = Drehung um Y wie mesh.rotation.y,
// h = Oberkante, y0 = Unterkante (fuer Vordaecher und Schilder ueber Kopfhoehe).
function addBox(x,z,w,d,angle=0,h=50,y0=0){const b={type:'box',x,z,w:w/2,d:d/2,angle,h,y0};obstacles.push(b);obsDirty=true;return b}
function addCircle(x,z,r,h=50,y0=0){const b={type:'circle',x,z,r,h,y0};obstacles.push(b);obsDirty=true;return b}
const obstacle=(x,z,w,d,h=50)=>addBox(x,z,w,d,0,h)
function staticPart(geo,c,x,y,z,w,h,d,ry=0,rz=0,rx=0){
 dummy.position.set(x,y,z);dummy.scale.set(w,h,d);dummy.rotation.set(rx,ry,rz);dummy.updateMatrix()
 // Raeumliche Chunks: rendert nur die Umgebung statt der ganzen Stadt in jedem Pass.
 let byChunk=batches.get(geo)
 if(!byChunk)batches.set(geo,byChunk=new Map())
 const ck=Math.floor((x+151)/38)+','+Math.floor((z+151)/38)
 let arr=byChunk.get(ck)
 if(!arr)byChunk.set(ck,arr=[])
 arr.push([dummy.matrix.clone(),new T.Color(c)])
}
const B=(...v)=>staticPart(cube,...v),C=(...v)=>staticPart(tube,...v)
const plane=new T.PlaneGeometry(1,1),signs={},signGroups=new Map(),signDummy=new T.Object3D()
function sign(text,col,x,y,z,angle){
 const key=text+col
 if(!signs[key]){
 let c=document.createElement('canvas');c.width=512;c.height=96
 let k=c.getContext('2d');k.fillStyle=col;k.fillRect(0,0,512,96);k.fillStyle='#fff0cd';k.textAlign='center';k.font='bold 63px Arial';k.fillText(text,256,71,475)
 let t=new T.CanvasTexture(c);t.colorSpace=T.SRGBColorSpace; t.anisotropy=4
 signs[key]=new T.MeshBasicMaterial({map:t})
 }
 let arr=signGroups.get(key);if(!arr)signGroups.set(key,arr=[])
 arr.push([x,y,z,angle])
}
function finishSigns(){
 for(const [key,arr] of signGroups){
  const im=new T.InstancedMesh(plane,signs[key],arr.length)
  arr.forEach(([x,y,z,a],i)=>{signDummy.position.set(x,y,z);signDummy.rotation.set(0,a,0);signDummy.scale.set(5.3,.97,1);signDummy.updateMatrix();im.setMatrixAt(i,signDummy.matrix)})
  im.instanceMatrix.needsUpdate=true
  if(im.computeBoundingSphere)im.computeBoundingSphere()
  im.castShadow=false;im.receiveShadow=false
  scene.add(im)
 }
 signGroups.clear()
}
const dark=0x263040
// Doppelt so grosse Welt (8x8 Bloecke) und gemeinsame Grenzen.
const WORLD_LIM=150.775,WORLD_EDGE=151,BLOCK_CENTERS=[-133,-95,-57,-19,19,57,95,133]
// Nach dem Regen: Wolken, tiefe Sonne und eine gemeinsame, nahtlos kachelbare Rauschtextur
let quality=0,drawScale=1,dynScale=1,mirrorAuto=true
const grainMap=(()=>{
 const random=createRng(4141).next
 const n=512,data=new Uint8Array(4*n*n),octaves=[]
 for(let size=4;size<=n;size*=2){
  const grid=Float32Array.from({length:size*size},random),mask=size-1
  const get=(x,y)=>grid[(x&mask)+size*(y&mask)]
  let band=new Float32Array(n*n)
  for(let y=0;y<n;y++)for(let x=0;x<n;x++){
   let f=x*size/n,g=y*size/n,i=Math.floor(f),j=Math.floor(g)
   f-=i;g-=j;f*=f*(3-2*f);g*=g*(3-2*g)
   band[x+y*n]=(get(i,j)*(1-f)+get(i+1,j)*f)*(1-g)+(get(i,j+1)*(1-f)+get(i+1,j+1)*f)*g
  }
  octaves.push(band)
 }
 const [a,b,c,d,e,f,g,h]=octaves
 for(let i=0;i<n*n;i++){
  data[4*i]=h[i]*255;data[4*i+1]=(g[i]*.32+f[i]*.24+e[i]*.23+d[i]*.21)*255
  data[4*i+2]=(.37*a[i]+.23*b[i]+.17*c[i]+.104*d[i]+.066*e[i]+.038*f[i]+.014*g[i]+.012*h[i])*255
  data[4*i+3]=255
 }
 const tex=new T.DataTexture(data,n,n)
 tex.wrapS=tex.wrapT=T.RepeatWrapping;tex.generateMipmaps=true
 tex.minFilter=T.LinearMipmapLinearFilter;tex.magFilter=T.LinearFilter;tex.needsUpdate=true
 return tex
})()
scene.fog=new T.FogExp2(0xffc399,.0124)
const hemi=new T.HemisphereLight(0xfff5ff,0xd4adbc,1.52);scene.add(hemi)
const sun=new T.DirectionalLight(0xffd294,3.8)
const sunDir=V(-.047,.29,-1).normalize()
sun.position.copy(sunDir).multiplyScalar(84);scene.add(sun,sun.target)
sun.castShadow=true
Object.assign(sun.shadow.camera,{left:-31,right:31,top:31,bottom:-31,near:.5,far:170})
sun.shadow.camera.updateProjectionMatrix()
sun.shadow.mapSize.set(2048,2048)
sun.shadow.bias=-.00016;sun.shadow.normalBias=.018
sun.shadow.radius=2
if(renderer.shadowMap){
 renderer.shadowMap.enabled=true;renderer.shadowMap.type=T.PCFSoftShadowMap
 renderer.shadowMap.autoUpdate=false
}
const sky=new T.Mesh(new T.SphereGeometry(340,40,26),new T.ShaderMaterial({
 uniforms:{grain:{value:grainMap},sunDir:{value:sunDir}},
 side:T.BackSide,depthWrite:false,vertexShader:'varying vec3 pos;void main(){pos=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
 fragmentShader:`varying vec3 pos;
 uniform sampler2D grain;
 uniform vec3 sunDir;
 void main(){
  vec3 v=normalize(pos);
  float h=max(0.,v.y), d=length(v-sunDir);
  vec3 sky=mix(vec3(1.,.51,.255),vec3(.29,.375,.63),smoothstep(.0,.51,h));
  sky=mix(sky,vec3(.042,.143,.32),smoothstep(.42,.93,h));
  vec2 uv=v.xz/(.054+h)*vec2(.082,.135);
  float q=texture2D(grain,uv).b*.82+texture2D(grain,uv*3.4).b*.18;
  float cloud=smoothstep(.435,.615,q)*smoothstep(.005,.2,h);
  vec3 light=mix(vec3(1.,.65,.43),vec3(.55,.41,.53),smoothstep(.475,.7,q));
  sky=mix(sky,light,cloud*.86);
  sky+=vec3(1.,.52,.185)*(.7*exp(-d*3.6)+1.4*exp(-d*14.)+2.9*exp(-d*48.));
  sky+=vec3(3.)*(1.-smoothstep(.039,.042,d));
  gl_FragColor=vec4(sky,1.);
  #include <colorspace_fragment>
 }`}))
scene.add(sky)
const skyOldMat=sky.material
  Object.defineProperties(ctx, {
    "B": { configurable: true, enumerable: true, get: () => B, set: v => { B = v } },
    "BLOCK_CENTERS": { configurable: true, enumerable: true, get: () => BLOCK_CENTERS, set: v => { BLOCK_CENTERS = v } },
    "C": { configurable: true, enumerable: true, get: () => C, set: v => { C = v } },
    "OBS_CELL": { configurable: true, enumerable: true, get: () => OBS_CELL, set: v => { OBS_CELL = v } },
    "WORLD_EDGE": { configurable: true, enumerable: true, get: () => WORLD_EDGE, set: v => { WORLD_EDGE = v } },
    "WORLD_LIM": { configurable: true, enumerable: true, get: () => WORLD_LIM, set: v => { WORLD_LIM = v } },
    "addBox": { configurable: true, enumerable: true, get: () => addBox, set: v => { addBox = v } },
    "addCircle": { configurable: true, enumerable: true, get: () => addCircle, set: v => { addCircle = v } },
    "batches": { configurable: true, enumerable: true, get: () => batches, set: v => { batches = v } },
    "buildings": { configurable: true, enumerable: true, get: () => buildings, set: v => { buildings = v } },
    "dark": { configurable: true, enumerable: true, get: () => dark, set: v => { dark = v } },
    "drawScale": { configurable: true, enumerable: true, get: () => drawScale, set: v => { drawScale = v } },
    "dummy": { configurable: true, enumerable: true, get: () => dummy, set: v => { dummy = v } },
    "dynObs": { configurable: true, enumerable: true, get: () => dynObs, set: v => { dynObs = v } },
    "dynScale": { configurable: true, enumerable: true, get: () => dynScale, set: v => { dynScale = v } },
    "finishSigns": { configurable: true, enumerable: true, get: () => finishSigns, set: v => { finishSigns = v } },
    "grainMap": { configurable: true, enumerable: true, get: () => grainMap, set: v => { grainMap = v } },
    "hemi": { configurable: true, enumerable: true, get: () => hemi, set: v => { hemi = v } },
    "mirrorAuto": { configurable: true, enumerable: true, get: () => mirrorAuto, set: v => { mirrorAuto = v } },
    "obsDirty": { configurable: true, enumerable: true, get: () => obsDirty, set: v => { obsDirty = v } },
    "obsHash": { configurable: true, enumerable: true, get: () => obsHash, set: v => { obsHash = v } },
    "obsHashAdd": { configurable: true, enumerable: true, get: () => obsHashAdd, set: v => { obsHashAdd = v } },
    "obsHashN": { configurable: true, enumerable: true, get: () => obsHashN, set: v => { obsHashN = v } },
    "obsHashRemove": { configurable: true, enumerable: true, get: () => obsHashRemove, set: v => { obsHashRemove = v } },
    "obsNear": { configurable: true, enumerable: true, get: () => obsNear, set: v => { obsNear = v } },
    "obstacle": { configurable: true, enumerable: true, get: () => obstacle, set: v => { obstacle = v } },
    "obstacles": { configurable: true, enumerable: true, get: () => obstacles, set: v => { obstacles = v } },
    "plane": { configurable: true, enumerable: true, get: () => plane, set: v => { plane = v } },
    "quality": { configurable: true, enumerable: true, get: () => quality, set: v => { quality = v } },
    "realEnv": { configurable: true, enumerable: true, get: () => realEnv, set: v => { realEnv = v } },
    "realEnvBuilt": { configurable: true, enumerable: true, get: () => realEnvBuilt, set: v => { realEnvBuilt = v } },
    "realistic": { configurable: true, enumerable: true, get: () => realistic, set: v => { realistic = v } },
    "sign": { configurable: true, enumerable: true, get: () => sign, set: v => { sign = v } },
    "signDummy": { configurable: true, enumerable: true, get: () => signDummy, set: v => { signDummy = v } },
    "signGroups": { configurable: true, enumerable: true, get: () => signGroups, set: v => { signGroups = v } },
    "signs": { configurable: true, enumerable: true, get: () => signs, set: v => { signs = v } },
    "sky": { configurable: true, enumerable: true, get: () => sky, set: v => { sky = v } },
    "skyOldMat": { configurable: true, enumerable: true, get: () => skyOldMat, set: v => { skyOldMat = v } },
    "staticPart": { configurable: true, enumerable: true, get: () => staticPart, set: v => { staticPart = v } },
    "sun": { configurable: true, enumerable: true, get: () => sun, set: v => { sun = v } },
    "sunDir": { configurable: true, enumerable: true, get: () => sunDir, set: v => { sunDir = v } },
  })
}
