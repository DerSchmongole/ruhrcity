// vehicles: aus dem frueheren Monolith extrahiert. Spielzustand kommt ueber ctx.
import { ObjectPool } from '../core/object-pool.js'
import { T, realTex, cube, scene, PI, group, box, V, tube, mesh, renderer, clamp, camera } from '../render/core.js'
import { rnd, createRng } from '../core/rng.js'

export function install(ctx) {
const WORLD_LIM=ctx.WORLD_LIM

// Alle Autos teilen sich je Lackfarbe ein Modell mit zusammengefassten Flächen.
const cars=[],carModels=new Map()
let carExtent={width:2.32,length:4.29,height:1.6}
const carPaint=new T.MeshPhongMaterial({
 vertexColors:true,flatShading:true,side:T.DoubleSide,specular:0x2f2e36,shininess:32
})
const carShadow=new T.MeshBasicMaterial({color:0x131222,transparent:true,opacity:.45,depthWrite:false})
const carPaintReal=new T.MeshStandardMaterial({vertexColors:true,flatShading:true,side:T.DoubleSide,metalness:.55,roughness:.3,envMapIntensity:1.15})
// Realistische Auto-Texturen (Poly Haven + ambientCG, CC0): Lack, Gummi, Chrom, Kunststoff und Schmutz.
carPaintReal.onBeforeCompile=sh=>{
 sh.uniforms.carDetailMap={value:realTex.carpaint}
 sh.uniforms.carRubberMap={value:realTex.rubber}
 sh.uniforms.carChromeMap={value:realTex.chrome}
 sh.uniforms.carPlasticMap={value:realTex.plastic}
 sh.uniforms.carDirtMap={value:realTex.dirt}
 sh.uniforms.carDetailOn={value:ctx.realistic?1:0}
 sh.vertexShader='attribute float aCarClass;varying float vCarClass;varying vec3 vCarW;varying vec3 vCarN;\n'+sh.vertexShader.replace('#include <begin_vertex>',`#include <begin_vertex>
  vCarW=(modelMatrix*vec4(transformed,1.0)).xyz;
  vCarN=normalize(mat3(modelMatrix)*normal);
  vCarClass=aCarClass;`)
 sh.fragmentShader='uniform sampler2D carDetailMap;uniform sampler2D carRubberMap;uniform sampler2D carChromeMap;uniform sampler2D carPlasticMap;uniform sampler2D carDirtMap;uniform float carDetailOn;varying float vCarClass;varying vec3 vCarW;varying vec3 vCarN;\n'+sh.fragmentShader
  .replace('#include <color_fragment>',`#include <color_fragment>
  if(carDetailOn>.5){
   vec3 bw=pow(abs(vCarN),vec3(4.));bw/=max(.0001,bw.x+bw.y+bw.z);
   int cCls=int(vCarClass+.5);
   vec3 dirt=texture2D(carDirtMap,vCarW.zy*.37).rgb*bw.x+texture2D(carDirtMap,vCarW.xz*.37).rgb*bw.y+texture2D(carDirtMap,vCarW.xy*.37).rgb*bw.z;
   float dl=dot(dirt,vec3(.333));
   if(cCls==0){
    vec3 det=texture2D(carDetailMap,vCarW.zy*.62).rgb*bw.x+texture2D(carDetailMap,vCarW.xz*.62).rgb*bw.y+texture2D(carDetailMap,vCarW.xy*.62).rgb*bw.z;
    float lum=dot(det,vec3(.333));
    diffuseColor.rgb*=mix(vec3(1.),vec3(.74+lum*.62),.6);
    float low=smoothstep(1.3,.12,vCarW.y);
    diffuseColor.rgb*=mix(vec3(1.),vec3(.58+dl*.85),low*.55);
   }else if(cCls==1){
    diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.028,.042,.058),.35);
    diffuseColor.rgb*=.8+.32*dl;
   }else if(cCls==2){
    vec3 rub=texture2D(carRubberMap,vCarW.zy*1.7).rgb*bw.x+texture2D(carRubberMap,vCarW.xz*1.7).rgb*bw.y+texture2D(carRubberMap,vCarW.xy*1.7).rgb*bw.z;
    float rl=dot(rub,vec3(.333));
    diffuseColor.rgb*=.62+rl*4.4;
   }else if(cCls==3){
    vec3 chr=texture2D(carChromeMap,vCarW.zy*1.1).rgb*bw.x+texture2D(carChromeMap,vCarW.xz*1.1).rgb*bw.y+texture2D(carChromeMap,vCarW.xy*1.1).rgb*bw.z;
    float cl=dot(chr,vec3(.333));
    diffuseColor.rgb*=.82+cl*.4;
   }else if(cCls==4){
    vec3 pla=texture2D(carPlasticMap,vCarW.zy*1.3).rgb*bw.x+texture2D(carPlasticMap,vCarW.xz*1.3).rgb*bw.y+texture2D(carPlasticMap,vCarW.xy*1.3).rgb*bw.z;
    float pl=dot(pla,vec3(.333));
    diffuseColor.rgb*=.58+pl*1.2;
   }
  }`)
  .replace('#include <metalnessmap_fragment>',`#include <metalnessmap_fragment>
  if(carDetailOn>.5){
   int rCls=int(vCarClass+.5);
   if(rCls==1){roughnessFactor=.08;metalnessFactor=.35;}
   else if(rCls==2){roughnessFactor=.92;metalnessFactor=0.;}
   else if(rCls==3){roughnessFactor=.16;metalnessFactor=.95;}
   else if(rCls==4){roughnessFactor=.72;metalnessFactor=.05;}
   else if(rCls>=5){roughnessFactor=.22;metalnessFactor=.1;}
  }`)
  .replace('#include <emissivemap_fragment>',`#include <emissivemap_fragment>
  if(carDetailOn>.5){
   int eCls=int(vCarClass+.5);
   if(eCls==5)totalEmissiveRadiance+=diffuseColor.rgb*1.5;
   else if(eCls==6)totalEmissiveRadiance+=vec3(.85,.06,.04)*.9;
   else if(eCls==7)totalEmissiveRadiance+=vec3(.08,.28,1.)*1.3;
   else if(eCls==8)totalEmissiveRadiance+=vec3(.85,.92,1.)*1.2;
  }`)
 carPaintReal.userData.shader=sh
}
const carBodyMaterial=()=>ctx.realistic?carPaintReal:carPaint
// Felgenspeichen der einfachen Modelle (Abschleppwagen usw.) als eine Geometrie zeichnen.
const spokes=new T.InstancedMesh(cube,new T.MeshLambertMaterial({color:0xb7bfca}),128*12)
spokes.count=0;spokes.frustumCulled=false;scene.add(spokes)
const wheelPose=new T.Object3D(),spokePool=new ObjectPool()
function allocSpokes(c){
 const n=c.wheels.length*3
 if(!n){c.firstSpoke=null;return}
 const reused=spokePool.acquire(n)
 if(reused){c.firstSpoke=reused.i;return}
 if(spokes.count+n>spokes.instanceMatrix.count){c.firstSpoke=null;return}
 c.firstSpoke=spokes.count;spokes.count+=n
}
function freeSpokes(c){
 if(c.firstSpoke==null||!c.wheels||!c.wheels.length)return
 const n=c.wheels.length*3
 wheelPose.position.set(0,-999,0);wheelPose.rotation.set(0,0,0);wheelPose.scale.set(0,0,0);wheelPose.updateMatrix()
 for(let i=0;i<n;i++)spokes.setMatrixAt(c.firstSpoke+i,wheelPose.matrix)
 spokes.instanceMatrix.needsUpdate=true
 spokePool.release(n,{i:c.firstSpoke});c.firstSpoke=null
}
function rollWheels(c){
 if(c.firstSpoke==null||!c.wheels||!c.wheels.length)return
 let idx=c.firstSpoke
 const co=Math.cos(c.angle),si=Math.sin(c.angle)
 const wy=(c.wheelY??.36)+(c.y||0),sc=(c.wheelD??.803)/.803
 for(const [x,z] of c.wheels){
  wheelPose.position.set(c.x+x*co+z*si,wy,c.z-x*si+z*co)
  wheelPose.scale.set(.015*Math.max(.75,sc),.421*sc,.048*sc)
  for(let i=0;i<3;i++){
   wheelPose.rotation.set(i*PI/3-c.roll,c.angle+(z<-.8?(c.steer||0)*.42:0),0,'YXZ')
   wheelPose.updateMatrix();spokes.setMatrixAt(idx++,wheelPose.matrix)
  }
 }
 spokes.instanceMatrix.needsUpdate=true
}
const lights=new T.Group(),stopLights=group(lights),reverseLights=group(lights)
const brakeRed=new T.MeshBasicMaterial({color:0xff5636}),reverseWhite=new T.MeshBasicMaterial({color:0xfff6d4})
for(let s of [-1,1]){
 box(stopLights,brakeRed,s*.592,.823,2.13,.41,.084,.016)
 box(reverseLights,reverseWhite,s*.48,.764,2.13,.161,.049,.016)
}
let driving=null
// Materialklassen pro Fahrzeugflaeche: 0 Lack, 1 Glas, 2 Gummi, 3 Chrom, 4 Kunststoff, 5-8 Lichter.
const CAR_GLASS=new Set([0x40576c,0x2c3e4d,0x253849,0x223447,0x1f2c38,0x243543,0x7c93a6,0x8fa6b8,0x8095a2,0x0d1014])
const CAR_RUBBER=new Set([0x101018,0x1f1e27,0x181a24,0x1b1e26,0x2b2d35,0x30313a,0x1f2229,0x151a20])
const CAR_CHROME=new Set([0xb7bfca,0x8b93a0,0x9299a8,0x9aa3b2,0x828999,0x9aa0a5,0x7e8792,0x5c6068,0x575866,0x3d4554,0x6e747b,0x8a9096,0x8d949b,0xbfc4c8,0x9aa0a6])
const CAR_PLASTIC=new Set([0xcfd3d6,0xd4d8da,0x8a97a0])
const CAR_LIGHT_WARM=new Set([0xffe8b9,0xfff7da,0xfff7d9,0xfff3d0,0xffb333,0xffa531,0xfff6da])
const CAR_LIGHT_RED=new Set([0xe32932,0xff8974])
const CAR_LIGHT_BLUE=new Set([0x2b6bff,0x1a3d9e])
const CAR_LIGHT_WHITE=new Set([0xf2f6ff])
function carClass(c){
 if(CAR_GLASS.has(c))return 1
 if(CAR_RUBBER.has(c))return 2
 if(CAR_CHROME.has(c))return 3
 if(CAR_PLASTIC.has(c))return 4
 if(CAR_LIGHT_WARM.has(c))return 5
 if(CAR_LIGHT_RED.has(c))return 6
 if(CAR_LIGHT_BLUE.has(c))return 7
 if(CAR_LIGHT_WHITE.has(c))return 8
 return 0
}
function carModel(type,paint){
 if(detailedCarData[type]){const key=type+"-detailed-"+(detailedCarData[type].texture?0:Math.abs((paint>>>8)^paint)%4);if(!carModels.has(key))carModels.set(key,detailedCar(type,paint));return carModels.get(key)}
 const key=type+':'+paint
 if(carModels.has(key))return carModels.get(key)
 const xyz=[],colors=[],classes=[],color=new T.Color(),point=V(),part=new T.Object3D()
 function quad(c,a,b,d,e){
  color.setHex(c);const cls=carClass(c)
  for(let v of [a,b,d,a,d,e]){xyz.push(...v);colors.push(color.r,color.g,color.b);classes.push(cls)}
 }
 function fit(geo,c,x,y,z,w,h,d,rx=0,ry=0,rz=0){
  part.position.set(x,y,z);part.rotation.set(rx,ry,rz);part.scale.set(w,h,d);part.updateMatrix()
  color.setHex(c);const cls=carClass(c)
  const attr=geo.attributes.position
  for(let i=0;i<geo.index.count;i++){
   point.fromBufferAttribute(attr,geo.index.getX(i)).applyMatrix4(part.matrix)
   xyz.push(point.x,point.y,point.z);colors.push(color.r,color.g,color.b);classes.push(cls)
  }
 }
 const slab=(...a)=>fit(cube,...a),trim=0x181a24,alloy=0xb7bfca,glass=0x253849
 let wheels=[[-1.025,-1.34],[1.025,-1.34],[-1.025,1.34],[1.025,1.34]],wheelD=.803,wheelY=.36,bodyHalf=1.0,lightsY=0
 const hubAt=(col,x,y,z,r,h)=>fit(tube,col,x,y,z,r,h,r,0,0,PI/2)
 if(type==='sedan'||type==='police'){
 const sport=paint===0xb53439||paint===0x1b2737
 const wagon=paint===0x37629b||paint===0x41776e
 const roof=sport?1.38:wagon?1.56:1.49,rear=wagon?1.54:sport?.52:.79,back=wagon?1.87:1.5
 // Längsprofil von Stossfänger, Motorhaube, Türen und Kofferraum.
 const profile=[[-2.095,.78,.83],[-1.94,.86,.93],[-1.18,.96,.93],[.19,.99,.93],[back,1.015,.93],[1.95,1.014,.92],[2.075,.97,.86]]
 for(let i=1;i<profile.length;i++){
  let [z,y,w]=profile[i-1],[k,t,u]=profile[i]
  quad(paint,[-w,y,z],[w,y,z],[u,t,k],[-u,t,k])
  for(let s of [-1,1]){
   quad(paint,[s*w,y,z],[s*u,t,k],[s*u,.59,k],[s*w,.59,z])
   quad(paint,[s*w,.59,z],[s*u,.59,k],[s*(u-.04),.27,k],[s*(w-.04),.27,z])
  }
 }
 slab(trim,0,.25,0,1.76,.125,4.03)
 slab(paint,0,.51,-2.055,1.66,.53,.081)
 slab(paint,0,.61,2.034,1.72,.71,.084)
 slab(trim,0,.4,-2.103,1.51,.15,.04)
 slab(trim,0,.66,-2.105,.79,.224,.03)
 for(let y of [.60,.66,.72])slab(0x575866,0,y,-2.126,.72,.017,.018)
 slab(alloy,0,.66,-2.142,.08,.095,.025)
 slab(trim,0,.33,2.088,1.7,.13,.055)
 slab(trim,0,.795,2.084,1.52,.185,.03)
 slab(alloy,0,.79,2.104,.105,.057,.017)
 for(let s of [-1,1]){
  slab(0xe9e5d8,0,s===1?.565:.438,s*2.128,.465,.119,.021)
  slab(0x245799,s*.204,s===1?.565:.438,s*2.141,.044,.12,.008)
  for(let k=-2;k<4;k++)slab(0x3d4554,s*k*.047,s===1?.565:.438,s*2.141,.026,.061,.008)
 }
 // Windschutzscheiben, geneigte Dachholme und Seitenfenster.
 const nose=sport?-.36:-.54
 quad(0x40576c,[-.853,.947,-1.19],[.853,.947,-1.19],[.715,roof,nose],[-.715,roof,nose])
 quad(0x2c3e4d,[-.877,1.01,back],[.877,1.01,back],[.715,roof,rear],[-.715,roof,rear])
 slab(sport?trim:paint,0,roof+.008,(nose+rear)/2,1.475,.055,rear-nose+.04)
 for(let s of [-1,1]){
  const a=[s*.853,.947,-1.19],b=[s*.715,roof,nose],c=[s*.715,roof,rear],d=[s*.877,1.01,back]
  if(type==='police')quad(glass,[s*.877,1.01,.62],[s*.715,roof,.42],[s*.715,roof,rear],[s*.877,1.01,back])
  else quad(glass,a,b,c,d)
  quad(trim,a,d,[s*.93,1.015,back],[s*.93,.96,-1.18])
  quad(paint,a,b,[s*.732,roof,nose+.112],[s*.869,.968,-1.036])
  quad(paint,d,c,[s*.732,roof,rear-.129],[s*.894,1.01,back-.249])
  quad(trim,[s*.89,.979,.063],[s*.74,roof,.127],[s*.74,roof,.227],[s*.89,.986,.179])
  slab(alloy,s*.902,.992,(back-1.18)/2,.042,.035,back+1.18,-.023)
  slab(trim,s*.934,.737,.159,.013,.485,.014)
  slab(trim,s*.905,.29,0,.088,.115,1.89)
  for(let z of [-.072,.905])slab(alloy,s*.945,.844,z,.038,.044,.174)
  slab(trim,s*.997,.995,-.855,.173,.072,.10)
  slab(paint,s*1.077,1.042,-.847,.164,.122,.164)
  slab(0x8095a2,s*1.077,1.04,-.761,.135,.082,.01)
  slab(0xffe8b9,s*.616,.695,-2.106,.377,.137,.035)
  slab(0xffa531,s*.797,.669,-2.11,.051,.118,.042)
  slab(0xe32932,s*.592,.807,2.107,.425,.132,.027)
  slab(0xff8974,s*.592,.836,2.124,.351,.021,.014)
  slab(0xe5c4ae,s*.469,.765,2.124,.133,.034,.014)
  fit(tube,alloy,s*.624,.237,2.055,.128,.19,.128,PI/2)
  fit(tube,trim,s*.624,.237,2.153,.094,.012,.094,PI/2)
  for(let z of [-1.34,1.34]){
   const hub=(col,x,r,h)=>fit(tube,col,s*x,.36,z,r,h,r,0,0,PI/2)
   hub(0x101018,.926,.803,.033);hub(0x1f1e27,.895,.712,.209)
   hub(alloy,1.002,.486,.022);hub(0x30313a,1.016,.423,.011)
   hub(0x828999,1.035,.123,.022)
  }
  if(sport)slab(trim,s*.59,1.074,1.883,.047,.125,.106)
 }
 if(sport)slab(trim,0,1.142,1.883,1.775,.066,.202)
 if(type==='police'){
  // Blauer Streifen, Reflektoren und Dachleuchtbalken
  for(const s of [-1,1]){
   slab(0x1d55b4,s*.982,.64,.05,.03,.26,3.55)
   slab(0x1d55b4,s*.978,.75,-1.5,.035,.2,.55)
   slab(0x1d55b4,s*.978,.75,1.62,.035,.2,.55)
   slab(0xfff3d0,s*.3,.55,-2.112,.22,.09,.05)
  }
  slab(0x1f2229,0,1.545,.18,1.22,.085,.28)
  slab(0x2b6bff,-.4,1.615,.18,.55,.075,.2)
  slab(0x1a3d9e,.4,1.615,.18,.55,.075,.2)
  slab(0xf2f6ff,0,1.63,.18,.14,.085,.16)
  slab(0x1d55b4,0,.86,2.13,.95,.24,.025)
 }
 } else if(type==='mini'){
 wheels=[[-.79,-1.06],[.79,-1.06],[-.79,1.06],[.79,1.06]];wheelD=.70;wheelY=.315;bodyHalf=.80
 const roofC=(paint===0xf2e8d0||paint===0xf4c430||paint===0xef6c2e)?0xf4f1e8:0x1f2228
 slab(trim,0,.24,0,1.46,.12,3.24)
 const prof=[[-1.76,.64,.70],[-1.66,.80,.78],[-1.30,.88,.80],[-.42,.94,.80],[.86,.94,.80],[1.58,.92,.78],[1.73,.84,.72]]
 for(let i=1;i<prof.length;i++){
  const [z0,y0,w0]=prof[i-1],[z1,y1,w1]=prof[i]
  quad(paint,[-w0,y0,z0],[w0,y0,z0],[w1,y1,z1],[-w1,y1,z1])
  for(const s of [-1,1]){
   quad(paint,[s*w0,y0,z0],[s*w1,y1,z1],[s*w1,.5,z1],[s*w0,.5,z0])
   quad(paint,[s*w0,.5,z0],[s*w1,.5,z1],[s*(w1-.05),.24,z1],[s*(w0-.05),.24,z0])
  }
 }
 const roofY=1.5,roofF=-.34,roofR=1.12
 quad(0x40576c,[-.75,.945,-.98],[.75,.945,-.98],[.67,roofY,roofF],[-.67,roofY,roofF])
 quad(0x2c3e4d,[-.76,.94,1.6],[.76,.94,1.6],[.67,roofY,roofR],[-.67,roofY,roofR])
 slab(roofC,0,roofY+.015,(roofF+roofR)/2,1.37,.06,roofR-roofF+.06)
 for(const s of [-1,1]){
  quad(0x253849,[s*.755,.95,-.96],[s*.672,roofY,roofF],[s*.672,roofY,roofR],[s*.758,.95,1.1])
  quad(0x253849,[s*.758,.95,1.12],[s*.672,roofY,roofR],[s*.66,roofY,roofR+.02],[s*.735,.95,1.56])
  quad(paint,[s*.755,.95,-.98],[s*.672,roofY,roofF],[s*.68,roofY,roofF+.13],[s*.762,.95,-.82])
  quad(paint,[s*.758,.95,1.1],[s*.672,roofY,roofR],[s*.672,roofY,roofR-.13],[s*.758,.95,1.0])
  slab(paint,s*.756,.96,.12,.03,.5,.13)
  slab(trim,s*.80,.98,-.78,.11,.07,.10)
  slab(paint,s*.865,1.0,-.78,.14,.12,.17)
  slab(0x8095a2,s*.94,1.0,-.705,.01,.085,.115)
  fit(tube,trim,s*.5,.80,-1.70,.30,.06,.30,PI/2)
  fit(tube,0xffe8b9,s*.5,.80,-1.735,.23,.03,.23,PI/2)
  fit(tube,0xfff6da,s*.5,.80,-1.752,.11,.02,.11,PI/2)
  slab(0xffa531,s*.66,.70,-1.71,.11,.07,.04)
  slab(0xe32932,s*.6,.84,1.74,.16,.26,.035)
  slab(0xff8974,s*.6,.9,1.757,.12,.08,.015)
  slab(trim,0,.34,-1.78,1.5,.13,.08)
  slab(trim,0,.34,1.755,1.48,.13,.08)
  for(const z of [-1.06,1.06]){
   const x=s*.79
   hubAt(0x101018,x,.315,z,.70,.05)
   hubAt(0x1f1e27,x+s*.018,.315,z,.60,.17)
   hubAt(alloy,x+s*.105,.315,z,.40,.03)
   hubAt(0x30313a,x+s*.12,.315,z,.34,.015)
   hubAt(0x9299a8,x+s*.13,.315,z,.12,.025)
  }
 }
 slab(trim,0,.74,-1.755,.56,.15,.04)
 slab(0x575866,0,.74,-1.777,.48,.025,.018)
 slab(0xe9e5d8,0,.63,1.745,.46,.10,.02)
 slab(0xe9e5d8,0,.52,-1.79,.46,.10,.02)
 } else if(type==='sport'){
 wheels=[[-.93,-1.4],[.93,-1.4],[-.93,1.42],[.93,1.42]];wheelD=.80;wheelY=.355;bodyHalf=.96
 const stripe=(paint===0xd81e1e||paint===0xff6a00)?0xf4f1e8:(paint===0x15171c?0xb53439:(paint===0x1e5bd6?0xf4f1e8:0x17191e))
 slab(trim,0,.22,0,1.78,.11,4.2)
 const prof=[[-2.22,.52,.82],[-2.06,.64,.92],[-1.32,.70,.95],[-.2,.73,.96],[1.42,.75,.96],[2.02,.78,.93],[2.18,.68,.84]]
 for(let i=1;i<prof.length;i++){
  const [z0,y0,w0]=prof[i-1],[z1,y1,w1]=prof[i]
  quad(paint,[-w0,y0,z0],[w0,y0,z0],[w1,y1,z1],[-w1,y1,z1])
  for(const s of [-1,1]){
   quad(paint,[s*w0,y0,z0],[s*w1,y1,z1],[s*w1,.45,z1],[s*w0,.45,z0])
   quad(paint,[s*w0,.45,z0],[s*w1,.45,z1],[s*(w1-.05),.2,z1],[s*(w0-.05),.2,z0])
  }
 }
 const roofY=1.13,roofF=-.12,roofR=.62
 quad(0x40576c,[-.83,.745,-1.12],[.83,.745,-1.12],[.60,roofY,roofF],[-.60,roofY,roofF])
 quad(0x2c3e4d,[-.84,.75,1.66],[.84,.75,1.66],[.60,roofY,roofR],[-.60,roofY,roofR])
 slab(paint,0,roofY+.01,(roofF+roofR)/2,1.24,.055,roofR-roofF+.06)
 slab(stripe,0,roofY+.042,(roofF+roofR)/2,.26,.02,roofR-roofF+.02)
 slab(stripe,0,.709,-1.55,.26,.012,1.55)
 for(const s of [-1,1]){
  quad(0x253849,[s*.84,.75,-1.1],[s*.605,roofY,roofF],[s*.605,roofY,roofR],[s*.845,.76,.72])
  quad(0x253849,[s*.845,.76,.8],[s*.605,roofY,roofR],[s*.80,.78,1.48],[s*.85,.76,1.55])
  quad(paint,[s*.84,.75,-1.12],[s*.605,roofY,roofF],[s*.615,roofY,roofF+.12],[s*.85,.76,-.98])
  quad(paint,[s*.845,.76,.8],[s*.605,roofY,roofR],[s*.605,roofY,roofR-.12],[s*.845,.76,.68])
  slab(paint,s*.85,.77,.15,.025,.45,.1)
  slab(trim,s*.94,.3,0,.09,.12,2.3)
  slab(trim,s*.955,.62,.92,.05,.22,.5)
  slab(stripe,s*.958,.62,.92,.02,.34,.035)
  slab(trim,s*.92,.83,-.82,.12,.06,.09);slab(paint,s*.995,.86,-.82,.17,.10,.18)
  slab(0xffe8b9,s*.62,.58,-2.09,.46,.075,.16)
  slab(0xfff7d9,s*.62,.605,-2.165,.36,.03,.04)
  slab(0xffa531,s*.83,.54,-2.08,.12,.07,.08)
  slab(0xe32932,s*.58,.635,2.19,.5,.075,.035)
  slab(0xff8974,s*.58,.65,2.21,.4,.022,.014)
  slab(trim,s*.72,.36,2.13,.13,.10,.05)
  fit(tube,alloy,s*.34,.29,2.17,.10,.16,.10,0,0,PI/2)
  slab(trim,s*.47,1.08,1.92,.055,.22,.15)
  for(const z of [-1.4,1.42]){
   const x=s*.93
   hubAt(0x101018,x,.355,z,.80,.055)
   hubAt(0x1f1e27,x+s*.02,.355,z,.68,.19)
   hubAt(alloy,x+s*.11,.355,z,.46,.03)
   hubAt(0x30313a,x+s*.125,.355,z,.38,.015)
   hubAt(0x9299a8,x+s*.135,.355,z,.13,.025)
  }
 }
 slab(trim,0,1.19,1.95,1.86,.06,.34)
 slab(stripe,0,1.223,1.95,.16,.012,.35)
 slab(trim,0,.31,-2.14,1.78,.085,.16)
 slab(trim,0,.33,2.08,1.76,.16,.16)
 slab(0xe9e5d8,0,.43,2.215,.46,.09,.02)
 slab(trim,0,.52,-2.195,1.0,.13,.04)
 } else if(type==='super'||type==='gt'||type==='muscle'||type==='tuner'||type==='roadster'){
 // Coole Sportwagen nur im Stil "Realistisch": Supersportler, GT, Muscle, Tuner, Roadster.
 const C={
  super:{wb:1.42,track:.98,wd:.86,wy:.375,bh:1.02,roofY:1.06,roofF:-.28,roofR:.42,prof:[[-2.3,.44,.86],[-2.12,.58,.98],[-1.3,.66,1.0],[-.2,.7,1.02],[1.35,.72,1.02],[2.05,.76,.98],[2.24,.62,.86]],spoiler:1,stripe:1},
  gt:{wb:1.46,track:.96,wd:.84,wy:.37,bh:1.0,roofY:1.2,roofF:-.3,roofR:.72,prof:[[-2.28,.5,.84],[-2.1,.64,.95],[-1.25,.72,.97],[-.1,.76,.98],[1.4,.78,.97],[2.1,.8,.93],[2.26,.68,.84]],spoiler:1,stripe:0},
  muscle:{wb:1.5,track:.98,wd:.88,wy:.38,bh:1.02,roofY:1.26,roofF:-.05,roofR:.85,prof:[[-2.34,.52,.88],[-2.15,.68,.98],[-1.2,.76,1.0],[.1,.8,1.0],[1.45,.8,.99],[2.15,.82,.95],[2.3,.7,.86]],spoiler:0,stripe:2},
  tuner:{wb:1.32,track:.9,wd:.78,wy:.35,bh:.94,roofY:1.34,roofF:-.5,roofR:1.05,prof:[[-2.05,.5,.8],[-1.9,.66,.9],[-1.15,.74,.92],[.1,.78,.93],[1.35,.8,.92],[1.95,.8,.88],[2.08,.7,.8]],spoiler:1,stripe:0},
  roadster:{wb:1.38,track:.94,wd:.82,wy:.36,bh:.98,roofY:.98,roofF:-.35,roofR:.15,prof:[[-2.15,.46,.84],[-2.0,.6,.94],[-1.2,.68,.96],[-.1,.72,.97],[1.3,.74,.96],[1.95,.76,.92],[2.1,.64,.82]],spoiler:0,stripe:0,open:1}
 }[type]
 wheels=[[-C.track,-C.wb],[C.track,-C.wb],[-C.track,C.wb],[C.track,C.wb]];wheelD=C.wd;wheelY=C.wy;bodyHalf=C.bh
 slab(trim,0,.2,0,C.bh*1.78,.11,4.5)
 const prof=C.prof
 for(let i=1;i<prof.length;i++){
  const [z0,y0,w0]=prof[i-1],[z1,y1,w1]=prof[i]
  quad(paint,[-w0,y0,z0],[w0,y0,z0],[w1,y1,z1],[-w1,y1,z1])
  for(const s of [-1,1]){
   quad(paint,[s*w0,y0,z0],[s*w1,y1,z1],[s*w1,.42,z1],[s*w0,.42,z0])
   quad(paint,[s*w0,.42,z0],[s*w1,.42,z1],[s*(w1-.06),.19,z1],[s*(w0-.06),.19,z0])
   for(const z of [-C.wb,C.wb])slab(paint,s*(C.track+.02),C.wy+.16,z,.16,.3,C.wd*1.22)
  }
 }
 const roofY=C.roofY,roofF=C.roofF,roofR=C.roofR
 if(!C.open){
  quad(0x40576c,[-prof[2][2]*.9,prof[2][1]-.02,prof[2][0]+.05],[prof[2][2]*.9,prof[2][1]-.02,prof[2][0]+.05],[.62,roofY,roofF],[-.62,roofY,roofF])
  quad(0x2c3e4d,[-.84,prof[4][1]-.02,prof[4][0]-.1],[.84,prof[4][1]-.02,prof[4][0]-.1],[.62,roofY,roofR],[-.62,roofY,roofR])
  slab(paint,0,roofY+.012,(roofF+roofR)/2,1.28,.06,roofR-roofF+.08)
  for(const s of [-1,1]){
   quad(0x253849,[s*.9,prof[2][1]-.01,prof[2][0]+.1],[s*.625,roofY,roofF],[s*.625,roofY,roofR],[s*.9,prof[4][1]-.01,prof[4][0]-.1])
   quad(paint,[s*.9,prof[2][1]-.02,prof[2][0]+.05],[s*.625,roofY,roofF],[s*.635,roofY,roofF+.12],[s*.9,prof[2][1]-.02,prof[2][0]+.25])
   quad(paint,[s*.9,prof[4][1]-.02,prof[4][0]-.1],[s*.625,roofY,roofR],[s*.625,roofY,roofR-.14],[s*.9,prof[4][1]-.02,prof[4][0]-.28])
  }
 }else{
  quad(0x40576c,[-.78,prof[2][1]-.02,prof[2][0]+.05],[.78,prof[2][1]-.02,prof[2][0]+.05],[.62,roofY,roofF],[-.62,roofY,roofF])
  slab(trim,0,prof[3][1]-.02,.35,1.5,.08,1.1)
  slab(0x1f2229,0,prof[3][1]+.02,.35,1.2,.06,.8)
  for(const s of [-1,1]){slab(paint,s*.86,prof[3][1]+.1,.35,.1,.22,.9);slab(trim,s*.62,prof[3][1]+.16,.35,.12,.28,.5)}
 }
 for(const s of [-1,1]){
  slab(0xffe8b9,s*.62,prof[1][1]-.02,-2.16,.44,.09,.14)
  slab(0xfff7d9,s*.62,prof[1][1]+.005,-2.235,.34,.03,.04)
  slab(0xe32932,s*.58,prof[5][1]-.02,2.2,.5,.09,.035)
  slab(0xff8974,s*.58,prof[5][1]+.01,2.225,.4,.025,.014)
  fit(tube,alloy,s*.3,.27,2.22,.11,.16,.11,0,0,PI/2)
  fit(tube,trim,s*.3,.27,2.3,.075,.02,.075,0,0,PI/2)
  slab(trim,s*.96,.3,0,.08,.1,C.wb*1.7)
  slab(trim,s*.9,.9,-.95,.14,.06,.1);slab(paint,s*.99,.93,-.95,.17,.1,.19)
  for(const z of [-C.wb,C.wb]){
   const x=s*C.track
   hubAt(0x101018,x,C.wy,z,C.wd,.055)
   hubAt(0x1f1e27,x+s*.02,C.wy,z,C.wd*.85,.19)
   hubAt(alloy,x+s*.11,C.wy,z,C.wd*.58,.03)
   hubAt(0x30313a,x+s*.125,C.wy,z,C.wd*.48,.015)
   hubAt(0x9299a8,x+s*.135,C.wy,z,C.wd*.16,.025)
  }
 }
 slab(trim,0,.3,-2.2,1.8,.09,.16)
 slab(trim,0,.33,2.14,1.78,.16,.16)
 slab(0xe9e5d8,0,.42,2.26,.46,.09,.02)
 if(C.spoiler){
  slab(trim,0,1.16,2.02,1.9,.06,.32)
  slab(trim,0,1.1,2.02,.06,.14,.26)
  for(const s of [-1,1])slab(trim,s*.78,1.06,2.02,.06,.22,.18)
 }
 if(C.stripe===1){slab(0xf4f1e8,0,prof[2][1]+.008,-1.4,.24,.012,1.5);slab(0xf4f1e8,0,roofY+.045,(roofF+roofR)/2,.24,.012,roofR-roofF+.02)}
 if(C.stripe===2){for(const s of [-1,1])slab(0x17191e,s*.28,prof[2][1]+.008,-1.4,.2,.012,1.6)}
 if(type==='tuner'){slab(trim,0,roofY+.06,(roofF+roofR)/2,.5,.08,.7);slab(0x2b6bff,0,roofY+.105,(roofF+roofR)/2,.36,.012,.5)}
 } else if(type==='tow'){
 // Abschleppwagen mit Ladeflaeche und Kran
 wheels=[[-1.05,-2.9],[1.05,-2.9],[-1.05,1.9],[1.05,1.9],[-1.05,3.1],[1.05,3.1]];wheelD=.96;wheelY=.44;bodyHalf=1.12;lightsY=.1
 slab(trim,0,.5,0,1.9,.2,8.6)
 slab(paint,0,1.25,-3.0,2.15,1.1,2.1)
 slab(paint,0,2.05,-3.1,2.1,1.0,1.9)
 slab(paint,0,2.6,-3.05,1.95,.12,1.95)
 slab(trim,0,2.15,-4.08,2.0,.72,.05)
 slab(0x223447,0,2.15,-4.11,1.86,.62,.03)
 for(const s of [-1,1]){
  slab(trim,s*1.07,2.12,-3.2,.04,.68,1.0)
  slab(0x223447,s*1.09,2.12,-3.2,.025,.58,.88)
  slab(0xffe8b9,s*.8,1.1,-4.1,.4,.2,.06)
  slab(0xfff7da,s*.8,1.1,-4.14,.28,.12,.02)
  slab(0xffa531,s*.5,.98,-4.1,.2,.1,.06)
 }
 slab(0x1b1e26,0,1.25,-4.1,1.6,.7,.06)
 slab(paint,0,.62,-4.1,2.2,.32,.22)
 slab(0x3a3f47,0,1.05,1.0,2.3,.16,5.6)
 slab(0x6e747b,0,1.15,1.0,2.2,.04,5.4)
 for(const s of [-1,1])slab(trim,s*1.12,1.25,1.0,.08,.22,5.5)
 slab(trim,0,1.9,3.2,1.6,.14,.18)
 slab(paint,0,2.5,3.2,.28,1.2,.28)
 slab(trim,0,3.05,2.6,.22,.18,1.4)
 slab(0x1f2229,0,3.05,1.95,.3,.3,.3)
 for(const s of [-1,1])slab(0xffb333,s*.95,1.45,3.4,.18,.12,.1)
 for(const z of [-2.9,1.9,3.1])for(const s of [-1,1]){
  const x=s*1.05
  hubAt(0x101018,x,.44,z,.96,.06)
  hubAt(0x1f1e27,x+s*.03,.44,z,.82,.22)
  hubAt(alloy,x+s*.14,.44,z,.54,.035)
  hubAt(0x30313a,x+s*.16,.44,z,.44,.02)
  hubAt(0x9aa3b2,x+s*.18,.44,z,.16,.03)
 }
 } else if(type==='bus'){
 wheels=[[-1.07,-3.25],[1.07,-3.25],[-1.07,2.95],[1.07,2.95]];wheelD=1.0;wheelY=.45;bodyHalf=1.19;lightsY=-.05
 const roofC=0xe9ebea,acC=0xd4d8da
 slab(trim,0,.32,0,2.18,.24,9.88)
 slab(paint,0,.88,0,2.38,1.0,10.04)
 slab(paint,0,.9,-4.99,2.26,.98,.16)
 slab(paint,0,.9,4.99,2.26,.98,.16)
 slab(0x1f2c38,0,1.86,0,2.34,1.0,9.9)
 slab(0x7c93a6,0,2.17,0,2.39,.14,9.94)
 for(const z of [-4.45,-3.1,-1.7,-.25,1.2,2.65,4.1])for(const s of [-1,1])slab(paint,s*1.18,1.86,z,.035,.94,.16)
 slab(roofC,0,2.53,0,2.4,.5,10.08)
 slab(roofC,0,2.82,-4.86,2.22,.2,1.0)
 slab(roofC,0,2.82,4.86,2.22,.2,1.0)
 slab(roofC,0,2.93,0,2.18,.05,9.5)
 slab(acC,0,3.02,2.7,1.62,.22,2.35)
 slab(0x9aa0a5,0,3.13,2.7,.9,.05,1.4)
 for(const s of [-1,1])for(const z of [-2.85,.35]){
  slab(0x243543,s*1.2,1.72,z,.035,1.62,1.22)
  slab(0x8a97a0,s*1.207,2.24,z,.02,.12,.95)
  slab(0x151a20,s*1.207,1.03,z,.02,.16,.95)
 }
 slab(trim,0,1.92,-5.13,2.2,.96,.05)
 slab(0x223447,0,1.88,-5.155,2.06,.86,.035)
 slab(0x0d1014,0,2.53,-5.155,1.75,.3,.035)
 slab(0xffb333,0,2.53,-5.176,1.45,.14,.01)
 slab(trim,-.45,1.42,-5.16,.6,.04,.08);slab(trim,.45,1.42,-5.16,.6,.04,.08)
 for(const s of [-1,1]){
  slab(0xffe8b9,s*.86,.82,-5.075,.4,.2,.07)
  slab(0xfff7da,s*.86,.82,-5.115,.28,.12,.02)
  slab(0xffa531,s*.55,.72,-5.075,.22,.1,.06)
 }
 slab(trim,0,.4,-5.09,2.42,.2,.16)
 slab(0x223447,0,1.95,5.07,1.9,.72,.04)
 slab(0x0d1014,0,2.5,5.08,1.65,.28,.035)
 slab(0xffb333,0,2.5,5.1,1.3,.13,.01)
 for(const s of [-1,1]){
  slab(0xe32932,s*.94,.86,5.06,.26,.36,.06)
  slab(0xffa531,s*.94,.63,5.06,.2,.1,.05)
 }
 slab(trim,0,.4,5.06,2.42,.2,.16)
 slab(0xe9e5d8,0,.72,5.1,.62,.14,.02)
 for(const s of [-1,1]){
  slab(trim,s*1.22,2.08,-4.66,.16,.06,.07)
  slab(trim,s*1.31,1.94,-4.68,.13,.42,.24)
  slab(0x8fa6b8,s*1.38,1.94,-4.68,.015,.32,.18)
 }
 for(const z of [-3.25,2.95])for(const s of [-1,1]){
  const x=s*1.07
  hubAt(0x101018,x,.45,z,1.0,.06)
  hubAt(0x1f1e27,x+s*.03,.45,z,.86,.22)
  hubAt(alloy,x+s*.14,.45,z,.56,.035)
  hubAt(0x30313a,x+s*.16,.45,z,.46,.02)
  hubAt(0x9aa3b2,x+s*.18,.45,z,.17,.03)
 }
 } else if(type==='truck'){
 wheels=[[-1.14,-3.3],[1.14,-3.3],[-1.14,2.05],[1.14,2.05],[-1.14,3.36],[1.14,3.36]];wheelD=1.0;wheelY=.45;bodyHalf=1.1;lightsY=.18
 const boxC=0xe8eaec,boxDark=0xcfd3d6
 slab(trim,0,.58,0,1.9,.22,9.1)
 slab(0x2b2d35,0,.62,-1.6,.5,.3,2.4)
 fit(tube,alloy,.93,.66,-1.1,.42,.85,.42,PI/2)
 slab(paint,0,1.2,-3.55,2.2,1.0,2.2)
 slab(paint,0,2.05,-3.66,2.2,1.0,1.95)
 slab(paint,0,2.58,-3.6,2.05,.12,2.05)
 slab(trim,0,2.16,-4.655,2.06,.74,.05)
 slab(0x223447,0,2.16,-4.685,1.92,.64,.03)
 for(const s of [-1,1]){
  slab(trim,s*1.105,2.14,-3.74,.04,.7,1.05)
  slab(0x223447,s*1.128,2.14,-3.74,.025,.6,.92)
  slab(0x5c6068,s*1.108,1.55,-3.0,.02,.06,1.6)
  slab(trim,s*1.11,1.95,-3.38,.03,.06,.24)
  slab(trim,s*1.24,2.2,-4.35,.15,.05,.06)
  slab(trim,s*1.31,2.08,-4.36,.12,.46,.24)
  slab(0x8fa6b8,s*1.38,2.08,-4.36,.015,.34,.17)
  slab(0xffe8b9,s*.82,1.05,-4.665,.4,.2,.06)
  slab(0xfff7da,s*.82,1.05,-4.7,.28,.12,.02)
  slab(0xffa531,s*.52,.92,-4.665,.2,.1,.06)
 }
 slab(0x1b1e26,0,1.2,-4.665,1.62,.72,.06)
 for(let j=0;j<4;j++)slab(0x7e8792,0,.95+j*.16,-4.703,1.5,.05,.025)
 slab(paint,0,.62,-4.68,2.3,.32,.24)
 slab(paint,0,2.8,-3.1,2.0,.16,.7)
 slab(trim,0,1.72,-2.45,2.42,.16,6.95)
 slab(boxC,0,2.24,1.13,2.46,2.52,6.88)
 slab(boxDark,0,3.53,1.13,2.48,.08,6.9)
 slab(0xbfc4c8,0,1.0,1.13,2.46,.09,6.88)
 for(const s of [-1,1]){
  slab(paint,s*1.238,1.56,1.13,.02,.5,6.7)
  slab(0x8d949b,s*1.239,1.2,1.13,.02,.08,6.6)
  slab(trim,s*1.13,1.06,-3.3,.5,.08,2.0)
  slab(trim,s*1.15,.98,2.72,.42,.08,2.9)
 }
 slab(0xd9dde0,0,2.24,4.59,2.44,2.5,.05)
 slab(0x9aa0a6,0,2.24,4.62,2.46,.05,.025)
 slab(0x9aa0a6,0,2.24,4.62,.05,2.48,.025)
 for(const s of [-1,1]){
  for(const y of [1.4,2.1,2.9])slab(0x6e747b,s*.55,y,4.63,.34,.06,.05)
  slab(0xe32932,s*.96,.98,4.62,.26,.3,.05)
  slab(0xffa531,s*.72,.98,4.62,.16,.16,.05)
  slab(0x8a9096,s*1.05,.76,4.6,.16,.24,.4)
 }
 slab(trim,0,.46,4.35,2.36,.14,.16)
 slab(0xe9e5d8,0,.8,4.66,.62,.14,.02)
 for(const z of [-3.3,2.05,3.36])for(const s of [-1,1]){
  const x=s*1.14
  hubAt(0x101018,x,.45,z,1.0,.07)
  hubAt(0x1f1e27,x+s*.035,.45,z,.84,.24)
  hubAt(0x8b93a0,x+s*.17,.45,z,.5,.04)
  hubAt(0x30313a,x+s*.195,.45,z,.4,.02)
  hubAt(0x9aa3b2,x+s*.215,.45,z,.15,.03)
 }
 }
 const geo=new T.BufferGeometry()
 geo.setAttribute('position',new T.Float32BufferAttribute(xyz,3))
 geo.setAttribute('color',new T.Float32BufferAttribute(colors,3))
 geo.setAttribute('aCarClass',new T.Float32BufferAttribute(classes,1))
 geo.computeVertexNormals();geo.computeBoundingSphere();geo.computeBoundingBox()
 // Hitbox des Autos direkt aus der sichtbaren Geometrie (inkl. Spiegel und Raeder).
 const bb=geo.boundingBox
 const ext={width:bb.max.x-bb.min.x,length:bb.max.z-bb.min.z,height:bb.max.y}
 geo.userData.ext=ext
 geo.userData.wheels=wheels.map(([x,z])=>[x-Math.sign(x)*.012,z])
 geo.userData.wheelD=wheelD;geo.userData.wheelY=wheelY;geo.userData.bodyHalf=bodyHalf;geo.userData.lightsY=lightsY
 carExtent=ext
 carModels.set(key,geo)
 return geo
}
// --- Fahrzeugpaket: detaillierte Modelle mit einzeln animierten Raedern ---
// Daten aus dem Fahrzeugpaket (Ferrari 458, AMG/BMW ueber LibreCorsa, Spectral GT RS, Mint.gg).
const detailedCarData=window.__RUHR_PACK||{}
const detailedPaint=new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide});
const parkingPool=[...Object.keys(detailedCarData),'family','family','suv','van','mini','taxi'];
let parkingBag=[];
function randomParkedCar(){
 if(!parkingBag.length)parkingBag=parkingPool.slice();
 return parkingBag.splice(Math.floor(Math.random()*parkingBag.length),1)[0];
}
const textureMaterials=new Map();
function detailedMaterial(geo){return geo.userData.material||detailedPaint;}
function texturedPackCar(type){
 const m=detailedCarData[type],unpack=s=>Uint8Array.from(atob(s),a=>a.charCodeAt(0)).buffer;
 const p=Float32Array.from(new Int16Array(unpack(m.p)),n=>n/8192);
 const normal=Float32Array.from(new Int16Array(unpack(m.n)),n=>n/32767);
 const uv=new Float32Array(unpack(m.uv)),index=new Uint32Array(unpack(m.i)),rgb=new Float32Array(p.length);
 for(let i=0;i<rgb.length;i+=3){
  const nY=normal[i+1],light=.78+.18*Math.max(0,nY)+.10*Math.abs(normal[i]*.57+nY*.79+normal[i+2]*.23);
  rgb[i]=rgb[i+1]=rgb[i+2]=light;
 }
 let mat=textureMaterials.get(type);
 if(!mat){
  const tex=new T.TextureLoader().load('data:image/jpeg;base64,'+m.texture);
  tex.colorSpace=T.SRGBColorSpace;tex.flipY=false;tex.anisotropy=4;
  mat=new T.MeshBasicMaterial({map:tex,vertexColors:true,side:T.DoubleSide});textureMaterials.set(type,mat);
 }
 const geo=new T.BufferGeometry();
 geo.setAttribute('position',new T.BufferAttribute(p,3));geo.setAttribute('normal',new T.BufferAttribute(normal,3));
 geo.setAttribute('uv',new T.BufferAttribute(uv,2));geo.setAttribute('color',new T.BufferAttribute(rgb,3));
 const cls=new Float32Array(p.length/3);geo.setAttribute('aCarClass',new T.BufferAttribute(cls,1));
 geo.computeBoundingBox();geo.computeBoundingSphere();
 const movable=m.sections.filter(s=>s.pivot).map(s=>{
  const g=new T.BufferGeometry();
  for(const [k,v] of Object.entries(geo.attributes))g.setAttribute(k,v);
  g.setIndex(new T.BufferAttribute(index.slice(s.start,s.end),1));g.boundingSphere=geo.boundingSphere.clone();
  return {g,pivot:s.pivot};
 });
 const body=m.sections.filter(s=>!s.pivot).flatMap(s=>Array.from(index.subarray(s.start,s.end)));
 geo.setIndex(new T.BufferAttribute(Uint32Array.from(body),1));
 geo.userData={ext:{width:m.width,length:m.length,height:m.height},material:mat,movable,wheels:[],wheelY:.34,wheelD:.66,bodyHalf:m.width/2,lightsY:-.11};
 return geo;
}
function detailedCar(type,paint){
 if(detailedCarData[type].texture)return texturedPackCar(type);
 const m=detailedCarData[type],unpack=s=>Uint8Array.from(atob(s),a=>a.charCodeAt(0)).buffer;
 const geo=new T.BufferGeometry(),p=Float32Array.from(new Int16Array(unpack(m.p)),n=>n/4096),rgb=new Float32Array(p.length),cls=new Float32Array(p.length/3);
 for(const [a,b,hex] of m.ranges){
  const body=hex===0xcb1523||hex===0x91a2ac;
  const palette=[type==='sport'?0xc91524:0x9cade1,0x485b72,0xe8e0d1,0x173e36];
  const paintIndex=Math.abs((paint>>>8)^paint)%palette.length;
  const c=new T.Color(body?palette[paintIndex]:hex);
  for(let i=a;i<b;i++){c.toArray(rgb,i*3);cls[i]=carClass(hex)}
 }
 geo.setAttribute('position',new T.BufferAttribute(p,3));geo.setAttribute('color',new T.BufferAttribute(rgb,3));geo.setAttribute('aCarClass',new T.BufferAttribute(cls,1));geo.setIndex(new T.BufferAttribute(new Uint32Array(unpack(m.i)),1));
 geo.computeVertexNormals();geo.computeBoundingBox();geo.computeBoundingSphere();
 const norm=geo.attributes.normal.array;
 for(let i=0;i<rgb.length;i+=3){
  const nY=norm[i+1],sky=Math.abs(nY)*.2;
  const light=.69+sky+.31*Math.abs(norm[i]*.55+nY*.77+norm[i+2]*.31);
  rgb[i]=rgb[i]*light+sky*.09;rgb[i+1]=rgb[i+1]*light+sky*.10;rgb[i+2]=rgb[i+2]*light+sky*.14;
 }
 const completeIndex=geo.index.array;
 const movable=m.sections.filter(s=>s.pivot).map(s=>{
  const g=new T.BufferGeometry();
  for(const [key,attribute] of Object.entries(geo.attributes))g.setAttribute(key,attribute);
  g.setIndex(new T.BufferAttribute(completeIndex.slice(s.start,s.end),1));
  g.boundingSphere=geo.boundingSphere.clone();
  return {g,pivot:s.pivot};
 });
 const bodyIndex=m.sections.filter(s=>!s.pivot).flatMap(s=>Array.from(completeIndex.subarray(s.start,s.end)));
 geo.setIndex(new T.BufferAttribute(Uint32Array.from(bodyIndex),1));
 geo.userData={ext:{width:m.width,length:m.length,height:m.height},movable,wheels:[],wheelY:.34,wheelD:.66,bodyHalf:m.width/2,lightsY:-.11};
 return geo;
}
// Raeder sitzen in eigenen Drehgruppen: Vorderraeder lenken mit, alle Raeder rollen mit dem Tempo.
function attachDetailedWheels(parent,geo){
 return (geo.userData.movable||[]).map(({g,pivot})=>{
  const [x,y,z]=pivot,steering=group(parent,x,y,z),spinning=group(steering);
  mesh(spinning,g,detailedMaterial(geo),-x,-y,-z);
  return {steering,spinning,front:z<0,radius:Math.max(.2,y)};
 });
}
function animateDetailedWheels(car,dt){
 for(const wheel of car.visualWheels||[]){
  if(car.speed)wheel.spinning.rotation.x=(wheel.spinning.rotation.x-car.speed*dt/wheel.radius)%(2*Math.PI);
  wheel.steering.rotation.y=wheel.front?(car.steer||0)*.44:0;
 }
}
// Jedes Paketauto bekommt ein eigenes Material, damit Dellen pro Fahrzeug sichtbar bleiben.
function makePackMat(geo){
 const m=detailedMaterial(geo).clone()
 m.userData.dentP=Array.from({length:DENT_SLOTS},()=>new T.Vector4(0,-99,0,.3))
 m.userData.dentS=new Float32Array(DENT_SLOTS)
 m.userData.dentD=Array.from({length:DENT_SLOTS},()=>new T.Vector3(0,-1,0))
 m.onBeforeCompile=sh=>dentCompileLegacy(sh,m)
 m.customProgramCacheKey=()=>'ruhrPackDent1'
 return m
}
// --- Realistisches Automodell fuer den Abschleppwagen (CC0, Mint.gg) als Offline-Daten ---
const CAR_ASSETS=window.__RUHR_CARS||{}
const realGeoCache={}
const carGlassMat=new T.MeshPhysicalMaterial({color:0x9fb6c5,transparent:true,opacity:.3,roughness:.08,metalness:.15,side:T.DoubleSide,depthWrite:false,envMapIntensity:1.15})
function realKeyFor(type,paint){
 if(type==='sedan'){
  if(paint===0xb53439||paint===0x1b2737)return CAR_ASSETS.sedanSport?'sedanSport':null
  if(paint===0x37629b||paint===0x41776e)return CAR_ASSETS.sedanWagon?'sedanWagon':null
 }
 return CAR_ASSETS[type]?type:null
}
function dec64(s,Type){const b=atob(s),u=new Uint8Array(b.length);for(let i=0;i<b.length;i++)u[i]=b.charCodeAt(i);return new Type(u.buffer)}
function rTexLoad(url,srgb,max=1024){const img=new Image(),t=new T.Texture(img);t.colorSpace=srgb?T.SRGBColorSpace:T.NoColorSpace;t.wrapS=t.wrapT=T.ClampToEdgeWrapping;t.anisotropy=Math.min(16,(renderer.capabilities&&renderer.capabilities.getMaxAnisotropy)?renderer.capabilities.getMaxAnisotropy():8);t.generateMipmaps=true;t.minFilter=T.LinearMipmapLinearFilter;t.magFilter=T.LinearFilter;t.flipY=false;img.onload=()=>{try{const s=Math.min(1,max/Math.max(img.naturalWidth,img.naturalHeight));if(s<1){const c=document.createElement('canvas');c.width=Math.max(1,Math.round(img.naturalWidth*s));c.height=Math.max(1,Math.round(img.naturalHeight*s));const cx=c.getContext('2d');cx.imageSmoothingEnabled=true;cx.imageSmoothingQuality='high';cx.drawImage(img,0,0,c.width,c.height);t.image=c}}catch{}t.needsUpdate=true};img.src=url;return t}
function buildRealGeo(key){
 if(realGeoCache[key])return realGeoCache[key]
 const a=CAR_ASSETS[key],sc=a.sc
 const p=dec64(a.pos,Int16Array),n=dec64(a.nrm,Int8Array),u=dec64(a.uv,Uint16Array),N=p.length/3
 const pos=new Float32Array(N*3),nrm=new Float32Array(N*3),uv=new Float32Array(N*2)
 for(let i=0;i<N;i++){
  pos[i*3]=p[i*3]*sc.x;pos[i*3+1]=p[i*3+1]*sc.y+sc.y0;pos[i*3+2]=p[i*3+2]*sc.z
  nrm[i*3]=n[i*3]/127;nrm[i*3+1]=n[i*3+1]/127;nrm[i*3+2]=n[i*3+2]/127
  uv[i*2]=u[i*2]/65535;uv[i*2+1]=u[i*2+1]/65535
 }
 // Winding nach dem Z-Flip umkehren, sonst zeigen alle Flaechen nach innen.
 const rev=idx=>{const o=new Uint16Array(idx.length);for(let i=0;i<idx.length;i+=3){o[i]=idx[i];o[i+1]=idx[i+2];o[i+2]=idx[i+1]}return o}
 // Ein gemeinsamer Vertex-Puffer fuer alle drei Geometrien (weniger GPU-Speicher/Upload).
 const atPos=new T.BufferAttribute(pos,3),atNrm=new T.BufferAttribute(nrm,3),atUv=new T.BufferAttribute(uv,2)
 const mk=idx=>{const g=new T.BufferGeometry();g.setAttribute('position',atPos);g.setAttribute('normal',atNrm);g.setAttribute('uv',atUv);g.setIndex(new T.BufferAttribute(idx,1));g.computeBoundingSphere();return g}
   const gp=rev(dec64(a.ip,Uint16Array)),go=rev(dec64(a.io,Uint16Array)),gg=rev(dec64(a.ig,Uint16Array))
 const all=new Uint16Array(gp.length+go.length+gg.length);all.set(gp,0);all.set(go,gp.length);all.set(gg,gp.length+go.length)
 const R={ext:a.ext,pl:a.pl||.2,tex:{d:rTexLoad(a.tex.d,true,1024),n:rTexLoad(a.tex.n,false,1024),o:rTexLoad(a.tex.o,false,512),m:a.tex.m?rTexLoad(a.tex.m,false,512):null},geo:mk(all),glass:mk(gg)}
 realGeoCache[key]=R;return R
}
const DENT_SLOTS=10
function dentCompile(sh,mat){
 const N=DENT_SLOTS
 sh.uniforms.uDentP={value:mat.userData.dentP}
 sh.uniforms.uDentS={value:mat.userData.dentS}
 sh.uniforms.uDentD={value:mat.userData.dentD}
 sh.vertexShader='uniform vec4 uDentP['+N+'];uniform float uDentS['+N+'];uniform vec3 uDentD['+N+'];varying vec3 vDentPos;\n'+sh.vertexShader
  .replace('#include <beginnormal_vertex>',`#include <beginnormal_vertex>
   for(int i=0;i<${N};i++){
    float ds=uDentS[i];
    if(ds>0.0001){
     vec3 dr=position-uDentP[i].xyz;
     float rr=max(uDentP[i].w,0.05);
     float dd=length(dr);
     if(dd<rr&&dd>0.0001){
      float tt=1.0-dd/rr;
      float gp=-6.0*tt*(1.0-tt)/rr;
      vec3 nr=dr/dd;
      float an=dot(uDentD[i],objectNormal)*ds*gp;
      float den=1.0+dot(uDentD[i],nr)*ds*gp;
      objectNormal=normalize(objectNormal-nr*clamp(an/den,-2.0,2.0));
     }
    }
   }`)
  .replace('#include <begin_vertex>',`#include <begin_vertex>
   vDentPos=position;
   for(int i=0;i<${N};i++){float dd=length(transformed-uDentP[i].xyz);transformed+=uDentD[i]*uDentS[i]*(1.0-smoothstep(0.,uDentP[i].w,dd));}`)
 sh.fragmentShader='uniform vec4 uDentP['+N+'];uniform float uDentS['+N+'];varying vec3 vDentPos;\n'+sh.fragmentShader
  .replace('#include <color_fragment>',`#include <color_fragment>
   float dentMark=0.0,dentEdge=0.0;
   for(int i=0;i<${N};i++){
    float ds=uDentS[i];
    if(ds>0.0001){
     float dn=distance(vDentPos,uDentP[i].xyz)/max(uDentP[i].w,0.05);
     float df=clamp(ds/0.24,0.35,1.0);
     dentMark=max(dentMark,(1.0-smoothstep(0.45,1.0,dn))*df);
     dentEdge=max(dentEdge,smoothstep(0.70,0.88,dn)*(1.0-smoothstep(0.90,1.0,dn))*df);
    }
   }
   diffuseColor.rgb=mix(diffuseColor.rgb,diffuseColor.rgb*0.52+vec3(.055,.045,.04),dentMark*0.42);
   diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.6,.58,.54),dentEdge*0.26);`)
  .replace('#include <roughnessmap_fragment>',`#include <roughnessmap_fragment>
   roughnessFactor=min(1.0,roughnessFactor+dentMark*0.3);`)
}
function dentCompileLegacy(sh,mat){
 const N=DENT_SLOTS
 sh.uniforms.uDentP={value:mat.userData.dentP}
 sh.uniforms.uDentS={value:mat.userData.dentS}
 sh.uniforms.uDentD={value:mat.userData.dentD}
 sh.vertexShader='uniform vec4 uDentP['+N+'];uniform float uDentS['+N+'];uniform vec3 uDentD['+N+'];varying vec3 vDentPos;\n'+sh.vertexShader
  .replace('#include <begin_vertex>',`#include <begin_vertex>
   vDentPos=position;
   for(int i=0;i<${N};i++){
    float ds=uDentS[i];
    if(ds>0.0001){
     float dd=length(transformed-uDentP[i].xyz);
     transformed+=uDentD[i]*ds*(1.0-smoothstep(0.,uDentP[i].w,dd));
    }
   }`)
 sh.fragmentShader='uniform vec4 uDentP['+N+'];uniform float uDentS['+N+'];varying vec3 vDentPos;\n'+sh.fragmentShader
  .replace('#include <color_fragment>',`#include <color_fragment>
   float dentMark=0.0,dentEdge=0.0;
   for(int i=0;i<${N};i++){
    float ds=uDentS[i];
    if(ds>0.0001){
     float dn=distance(vDentPos,uDentP[i].xyz)/max(uDentP[i].w,0.05);
     float df=clamp(ds/0.24,0.35,1.0);
     dentMark=max(dentMark,(1.0-smoothstep(0.45,1.0,dn))*df);
     dentEdge=max(dentEdge,smoothstep(0.70,0.88,dn)*(1.0-smoothstep(0.90,1.0,dn))*df);
    }
   }
   diffuseColor.rgb=mix(diffuseColor.rgb,diffuseColor.rgb*0.52+vec3(.055,.045,.04),dentMark*0.42);
   diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.6,.58,.54),dentEdge*0.26);`)
}
function makeRealMat(R,paint,tint){
 const pc=new T.Color(paint)
 const m=new T.MeshStandardMaterial({map:R.tex.d,normalMap:R.tex.n,normalScale:new T.Vector2(.95,.95),roughnessMap:R.tex.o,metalnessMap:R.tex.o,roughness:1,metalness:1,envMapIntensity:.95,side:T.DoubleSide})
 m.userData.paintColor=pc
 m.userData.paintRef=R.pl||.2
 m.userData.dentP=Array.from({length:DENT_SLOTS},()=>new T.Vector4(0,-99,0,.3))
 m.userData.dentS=new Float32Array(DENT_SLOTS)
 m.userData.dentD=Array.from({length:DENT_SLOTS},()=>new T.Vector3(0,-1,0))
 m.onBeforeCompile=sh=>{
  dentCompile(sh,m)
  if(tint){
   sh.uniforms.uPaint={value:m.userData.paintColor}
   sh.uniforms.uPaintRef={value:m.userData.paintRef}
   sh.uniforms.uPaintMask={value:R.tex.m}
   sh.vertexShader='varying vec2 vCarUv;\n'+sh.vertexShader.replace('#include <begin_vertex>',`#include <begin_vertex>
      vCarUv=uv;`)
   sh.fragmentShader='uniform sampler2D uPaintMask;uniform vec3 uPaint;uniform float uPaintRef;varying vec2 vCarUv;\n'+sh.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
      float pm=texture2D(uPaintMask,vCarUv).r;
      vec3 srcPaint=diffuseColor.rgb;
      float srcLum=dot(srcPaint,vec3(.2126,.7152,.0722));
      // Helligkeit relativ zur typischen Lackflaeche dieses Modells: die neue Lackfarbe bleibt kraeftig,
      // Schattierungen, Fugen und Glanzlichter der Fototextur bleiben erhalten.
      float rel=srcLum/max(.03,uPaintRef);
      diffuseColor.rgb=mix(srcPaint,uPaint*clamp(rel,.06,2.4),pm);`)
  }
 }
 m.customProgramCacheKey=()=>tint?'ruhrRealPaint3':'ruhrRealOther3'
 return m
}
function makeCarVisual(parent,type,paint){
 if(detailedCarData[type]){
  const geo=carModel(type,paint),ext=geo.userData.ext,h=ext.height
  const mat=makePackMat(geo)
  mesh(parent,geo,mat,0,0,0)
  const visualWheels=attachDetailedWheels(parent,geo)
  return {ext,wheels:[],wheelD:geo.userData.wheelD,wheelY:geo.userData.wheelY,bodyHalf:geo.userData.bodyHalf,lightsY:geo.userData.lightsY,pack:true,visualWheels,seat:{x:ext.width*.19,y:h*.4,z:ext.length*.02},dentMats:[mat],interior:[]}
 }
 if(ctx.realistic){
  const key=realKeyFor(type,paint)
  if(key){
   const a=CAR_ASSETS[key],R=buildRealGeo(key),ext=R.ext,h=ext.height
   // Polizei, Bus, LKW und Abschlepper tragen eigene Lackierungen und Logos:
   // deren Fototextur bleibt unveraendert, statt sie mit einer Lackfarbe zu ueberschreiben.
   const ownLivery=type==='police'||type==='bus'||type==='truck'||type==='tow'
   const mat=makeRealMat(R,paint,!ownLivery)
   const bodyM=new T.Mesh(R.geo,mat);parent.add(bodyM)
   // Unsichtbares Scheiben-Mesh nur fuer Schusslogik: Kugeln gehen durch Fenster und hinterlassen Loecher.
   // Die Fototextur des Karosserie-Mesh enthaelt bereits realistische Scheibenreflexionen.
   if(R.glass.index.count>0){const gm=new T.Mesh(R.glass,carGlassMat);gm.visible=false;parent.add(gm)}
   const seat={x:ext.width*.19,y:h*.4,z:ext.length*.02}
   return {ext,wheels:[],wheelD:.8,wheelY:.34,bodyHalf:ext.width*.42,lightsY:h*.1,real:true,visualWheels:[],seat,dentMats:[mat],interior:[]}
  }
 }
 const geo=carModel(type,paint)
 if(!ctx.realistic){
  const lm=carPaint.clone()
  lm.userData.dentP=Array.from({length:DENT_SLOTS},()=>new T.Vector4(0,-99,0,.3))
  lm.userData.dentS=new Float32Array(DENT_SLOTS)
  lm.userData.dentD=Array.from({length:DENT_SLOTS},()=>new T.Vector3(0,-1,0))
  lm.onBeforeCompile=sh=>dentCompileLegacy(sh,lm)
  lm.customProgramCacheKey=()=>'ruhrLegacyDent1'
  mesh(parent,geo,lm,0,0,0)
  return {ext:geo.userData.ext,wheels:geo.userData.wheels,visualWheels:[],wheelD:geo.userData.wheelD,wheelY:geo.userData.wheelY,bodyHalf:geo.userData.bodyHalf,lightsY:geo.userData.lightsY,real:false,dentMats:[lm],interior:[]}
 }
 mesh(parent,geo,carBodyMaterial(),0,0,0)
 return {ext:geo.userData.ext,wheels:geo.userData.wheels,visualWheels:[],wheelD:geo.userData.wheelD,wheelY:geo.userData.wheelY,bodyHalf:geo.userData.bodyHalf,lightsY:geo.userData.lightsY,real:false,dentMats:[],interior:[]}
}
function addCarDent(c,lx,ly,lz,r,depth){
 const bw=c.baseHalfW||c.bounds.w||1,bl=c.baseHalfL||c.bounds.d||1
 let dx=-lx/bw,dz=-lz/bl
 const dl=Math.hypot(dx,dz)
 if(dl<.5){dx=0;dz=0}else{dx/=dl;dz/=dl}
 for(const m of c.dentMats||[]){
  const S=m.userData&&m.userData.dentS,P=m.userData&&m.userData.dentP,D=m.userData&&m.userData.dentD
  if(!S||!P)continue
  let slot=-1,weak=0
  for(let i=0;i<S.length;i++){if(S[i]<=0){slot=i;break}if(S[i]<S[weak])weak=i}
  if(slot<0){if(depth>=S[weak])slot=weak;else continue}
  P[slot].set(lx,ly,lz,r);S[slot]=depth
  if(D&&D[slot])D[slot].set(dx,dl<.5?-1:0,dz)
 }
}
// Fahrzeugtypen mit eigenen Lackfarben: Kleinwagen, Sportwagen, Limousine, Polizei, Bus, LKW.
const CAR_PAINTS={
 mini:[0xef6c2e,0x8fd14f,0x29b6c8,0xf2e8d0,0xd94f6e,0xf4c430,0x7a8fa6],
 sport:[0xd81e1e,0xf2c200,0x15171c,0xf4f4f4,0xff6a00,0x1e5bd6],
 sedan:[0xb53439,0x37629b,0xdde0df,0x1b2737,0xf1a52c,0x41776e,0x6f7378],
 police:[0xf1f3f5],
 bus:[0xf2c31b,0xd5322c,0xe8e8e3,0x2d6fb5],
 truck:[0xf4f4f1,0xcf2c28,0x2a5da8,0xf0b323,0x737b82,0x2f7d52],
 super:[0xd81e1e,0xf2c200,0x15171c,0xf4f4f4,0xff6a00,0x1e5bd6,0x00a86b],
 gt:[0x1b2737,0xb53439,0xdde0df,0xf1a52c,0x2f6f8f,0x6f7378,0x7a1f2b],
 muscle:[0xd81e1e,0x15171c,0xf4c430,0x1e5bd6,0xf4f4f4,0x2f7d52,0xff6a00],
 tuner:[0xf4c430,0x29b6c8,0xef6c2e,0x8fd14f,0xd94f6e,0xf2e8d0,0x7a8fa6],
 roadster:[0xd81e1e,0xf4f4f4,0x1e5bd6,0xf2c200,0x15171c,0xff6a00,0x00a86b],
 family:[0x8a3b3b,0x35506b,0xc9c5ba,0x3e5a48,0xb08a3c,0x6f7378],
 suv:[0x2f3a45,0x8a2f2f,0xd8d5cd,0x3d5a45,0x9a7b32,0x4a5560],
 van:[0xd8d5cd,0x35506b,0x8a2f2f,0x8c8f93,0x3e5a48],
 bmw:[0x1b2737,0x6f7378,0xdde0df,0xb53439,0x2f6f8f,0xf1a52c,0x41776e,0xf2c200],
 spectral:[0xdde0df,0x1b2737,0x2f6f8f,0xb53439,0xf1a52c,0x6f7378,0x2e7d32,0xff6a00],
 taxi:[0xf4c430,0xf2e8d0,0xd8d5cd,0x35506b,0x8a2f2f],
 tow:[0xf0a020]
}
const carRng=createRng(987654321)
const vrnd=()=>carRng.next(),vpick=a=>a[Math.floor(vrnd()*a.length)]
const carDecalCache={}
function textDecalMat(text,fg,font,w=512,h=128){
 const key=[text,fg,font,w,h].join('|')
 if(carDecalCache[key])return carDecalCache[key]
 const c=document.createElement('canvas');c.width=w;c.height=h;const k=c.getContext('2d')
 k.fillStyle=fg;k.font=font;k.textAlign='center';k.textBaseline='middle';k.fillText(text,w/2,h/2+Math.round(h*.03))
 const t=new T.CanvasTexture(c);t.colorSpace=T.SRGBColorSpace;t.anisotropy=4
 return carDecalCache[key]=new T.MeshBasicMaterial({map:t,transparent:true,depthWrite:false,side:T.DoubleSide})
}
function addCarDecals(body,type,ext){
 const out=[],hw=ext.width/2+.015,hl=ext.length/2+.022
 if(detailedCarData[type])return out
 const add=(mat,x,y,z,w,h,ry)=>{const m=new T.Mesh(ctx.plane,mat);m.position.set(x,y,z);m.rotation.y=ry;m.scale.set(w,h,1);body.add(m);out.push(m);return m}
 if(type==='police'){
  const side=textDecalMat('POLIZEI','#17479e','900 88px Arial',512,128)
  for(const s of [-1,1])add(side,s*hw,.95,.1,1.72,.4,s*PI/2)
  add(side,0,.97,hl,1.25,.33,0)
 }else if(type==='bus'){
  const dest=textDecalMat('380  HBF','#ffb333','900 92px Arial',512,128)
  const ln=textDecalMat('RUHRBOGEN','#f4f4f0','900 88px Arial',768,128)
  add(dest,0,2.53,-hl,1.45,.23,PI)
  add(dest,0,2.5,hl,1.25,.22,0)
  for(const s of [-1,1])add(ln,s*hw,1.12,-1.25,1.7,.34,s*PI/2)
 }else if(type==='truck'){
  const ln=textDecalMat('RUHR LOGISTIK','#1e4f9c','900 86px Arial',768,128)
  for(const s of [-1,1])add(ln,s*hw,2.68,1.1,3.0,.6,s*PI/2)
 }
 return out
}
const COOL_TYPES=['super','gt','muscle','tuner','roadster']
function styleType(type){
 return type
}
let carNetSeq=0,lootNetSeq=0,msOfferSeq=0
function car(x,z,s,forceType,forcePaint){
 const baseType=forceType||randomParkedCar()
 const type=styleType(baseType)
 const paint=forcePaint!==undefined?forcePaint:(forceType?vpick(CAR_PAINTS[type]||CAR_PAINTS.sedan):((Math.random()*0x1000000)|0))
 let angle=z<Math.floor(z/38)*38+19?0:PI
 const body=group(scene,x,0,z)
 body.rotation.y=angle
 const model=group(body)
 const vis=makeCarVisual(model,type,paint),ext=vis.ext
 const sh=mesh(body,ctx.plane,carShadow,0,.034,0,ext.width*.92,ext.length*1.036,1);sh.rotation.x=-PI/2
 const bounds=ctx.addBox(x,z,ext.width,ext.length,angle,ext.height)
 const c={x,z,y:0,angle,type,baseType,body,model,bounds,shadowMesh:sh,speed:0,vx:0,vz:0,yawRate:0,vRight:0,slip:0,steer:0,roll:0,loose:false,disabled:false,damage:0,dents:0,holes:[],firstSpoke:null,locked:false,ownerName:'',missing:false,
  wheels:vis.wheels,visualWheels:vis.visualWheels||[],wheelD:vis.wheelD,wheelY:vis.wheelY,bodyHalfW:vis.bodyHalf,lightsY:vis.lightsY,carPaint:paint,dentMats:vis.dentMats,seat:vis.seat||null,driver:null,interior:vis.interior||[],decals:[],lod:0,abandoned:false,restT:0,settled:false}
 bounds.car=c
 c.baseHalfW=ext.width/2;c.baseHalfL=ext.length/2
 c.decals=addCarDecals(body,type,ext)
 allocSpokes(c)
 rollWheels(c)
 c.netId=++carNetSeq
 cars.push(c);return c
}
// Beim Wechsel des Grafikstils die Autos neu aufbauen (cool im Realistik-Stil, sonst wie bisher).
function refreshCarModels(){
 for(const c of cars){
  if(c.police||c.tow)continue
  const base=c.baseType||c.type,nt=styleType(base)
  if(detailedCarData[nt])continue
  let paint=c.carPaint
  if(!(CAR_PAINTS[nt]||[]).includes(paint))paint=vpick(CAR_PAINTS[nt])
  if(c.driver){scene.remove(c.driver.body);c.driver=null}
  if(c.model){c.body.remove(c.model);c.model=null}
  for(let i=c.body.children.length-1;i>=0;i--){const ch=c.body.children[i];if(ch!==c.shadowMesh&&ch.geometry===ctx.plane)c.body.remove(ch)}
  const model=group(c.body);const vis=makeCarVisual(model,nt,paint),ext=vis.ext
  c.model=model
  c.shadowMesh.scale.set(ext.width*.92,ext.length*1.036,1)
  c.baseHalfW=ext.width/2;c.baseHalfL=ext.length/2
  Object.assign(c.bounds,{w:c.baseHalfW,d:c.baseHalfL,h:ext.height})
  freeSpokes(c)
  c.type=nt;c.carPaint=paint;c.wheels=vis.wheels;c.visualWheels=vis.visualWheels||[];c.wheelD=vis.wheelD;c.wheelY=vis.wheelY;c.bodyHalfW=vis.bodyHalf;c.lightsY=vis.lightsY;c.dentMats=vis.dentMats;c.seat=vis.seat||null;c.interior=vis.interior||[]
  allocSpokes(c);rollWheels(c)
  for(const d of c.dentList||[])addCarDent(c,d[0],d[1],d[2],d[3],d[4])
  ctx.refreshCarHitbox(c)
  c.decals=addCarDecals(c.body,nt,ext)
  if(c.aiTraffic&&c.npcU)c.npcU.driver=ctx.makeDriver(c.body,c.seat||{x:.34,y:.55,z:-.12})
  if(driving===c){DRIVE.halfWidth=c.bounds.w;DRIVE.halfLength=c.bounds.d;const lbx=c.bodyHalfW?c.bodyHalfW*.6:.592;lights.position.set(0,c.lightsY||0,(c.baseHalfL||c.bounds.d)-2.13);lights.scale.set(lbx/.592,1,1)}
 }
 for(const r of ctx.mpRemotes.values()){r.carKey='';if(r.drive)ctx.mpRemoteCar(r)}
}
function nearestCar(){
 let best=null,dist=1.9
 for(let c of cars){
  if(c.wreck||c.disabled||c.tow)continue
  let x=ctx.p.x-c.x,z=ctx.p.z-c.z,co=Math.cos(c.angle),si=Math.sin(c.angle)
  if(Math.abs(x)>5||Math.abs(z)>5)continue
  let d=Math.hypot(Math.max(0,Math.abs(x*co-z*si)-c.bounds.w),Math.max(0,Math.abs(x*si+z*co)-c.bounds.d))
  if(d<dist){dist=d;best=c}
 }
 return best
}
function driveSpeed(){return driving?Math.round(Math.hypot(driving.vx,driving.vz)*3.6):0}
function toggleCar(explicit){
 if(!driving){
  if(ctx.mpMode&&ctx.mpRole==='guest'&&!explicit){const g=ctx.ghostCarAimed();if(g){if((g.bits||0)&128){ctx.msg(ctx.lockpickText(g));return false}ctx.mpSendAct({a:'enterCar',id:g.netId});return false}}
  const c=explicit||ctx.nearestCarAimed()
  if(!c){ctx.msg('Schau ein Auto in deiner Nähe an, um einzusteigen.');return false}
  if(c.police){ctx.msg('Polizeiauto – verriegelt.');return false}
  if(c.locked){ctx.msg(ctx.lockpickText(c));return false}
  if(c.aiTraffic){const nu=c.npcU;if(nu){if(nu.driver)nu.driver.g.visible=false;const ni=ctx.npcCars.indexOf(nu);if(ni>=0)ctx.npcCars.splice(ni,1)}c.aiTraffic=false;c.npcU=null}
  driving=c;c.parked=false;Object.assign(c,{speed:0,steer:0,vx:0,vz:0,yawRate:0,vRight:0,slip:0})
  DRIVE.halfWidth=c.bounds.w;DRIVE.halfLength=c.bounds.d
  if(!detailedCarData[c.type])c.body.add(lights);stopLights.visible=reverseLights.visible=false
  const lbx=c.bodyHalfW?c.bodyHalfW*.6:.592
  lights.position.set(0,c.lightsY||0,(c.baseHalfL||c.bounds.d)-2.13);lights.scale.set(lbx/.592,1,1)
  ctx.p.copy(c.body.position);ctx.player.body.visible=false
  ctx.front=false;ctx.yaw=c.angle;ctx.pitch=-.296;ctx.edgeX=ctx.edgeY=0
  ctx.equip(ctx.active)
  if(!c.police&&!c.tow&&c.ownerName&&c.ownerName!==ctx.playerOwnerName())ctx.markCarMissing(c)
  if(!c.police&&!c.tow&&c.missing&&c.ownerName&&c.ownerName!==ctx.playerOwnerName()&&ctx.policeMode&&!ctx.bustedState)ctx.startMissingCarCase(c)
  if(ctx.policeMode&&!c.police&&!c.tow){
   if(ctx.policeSeen)ctx.alertPolice(1,'Auto gestohlen',c.x,c.z)
   else ctx.reportCrime(1,'Auto gestohlen',c.x,c.z)
  }
  return true
 }
 const c=driving,co=Math.cos(c.angle),si=Math.sin(c.angle)
 // Hinter der Tür aussteigen. Platz vor oder hinter dem Wagen als Reserve prüfen.
 const hw=c.bounds.w+.55,hl=c.bounds.d+.65
 for(let [u,v] of [[-hw,0],[hw,0],[-hw,.9],[hw,.9],[-hw,-.9],[hw,-.9],[0,hl],[0,-hl],[-hw*1.8,0],[hw*1.8,0]]){
  let x=c.x+co*u+si*v,z=c.z-si*u+co*v
  if(ctx.blocked(x,z,.36))continue
  if(ctx.people.some(o=>!o.down&&Math.hypot(o.body.position.x-x,o.body.position.z-z)<.56))continue
  ctx.p.set(x,ctx.ground(x,z),z);Object.assign(c,{speed:0,steer:0,vx:0,vz:0,yawRate:0,vRight:0,slip:0,loose:false})
  c.body.remove(lights)
  driving=null;ctx.front=false;ctx.yaw=c.angle;ctx.pitch=-.15;ctx.edgeX=ctx.edgeY=0
  ctx.player.body.visible=true;ctx.player.body.rotation.y=ctx.yaw;ctx.equip(ctx.active)
  if(c.mpNetId){
   ctx.mpSendAct({a:'exitCar',id:c.mpNetId,x:+c.x.toFixed(2),z:+c.z.toFixed(2),ang:+c.angle.toFixed(2)})
   const bi=ctx.obstacles.indexOf(c.bounds);if(bi>=0){ctx.obstacles.splice(bi,1);ctx.obsDirty=true}
   const ci=cars.indexOf(c);if(ci>=0)cars.splice(ci,1)
   scene.remove(c.body);if(ctx.mpOwnCar===c)ctx.mpOwnCar=null
  }
  return true
 }
 ctx.msg('Kein Platz zum Aussteigen. Fahr ein Stück weiter.')
 return false
}
// <<< CAR PHYSICS
// Reine Fahrphysik (ohne Three.js): Konstanten, ein Schritt und die Kollision.
// forward = (-sin(angle), -cos(angle)), rechts = (cos(angle), -sin(angle))
const DRIVE={
 maxSpeed:23,maxReverse:8.5,
 accel:10.5,reverseAccel:7,brakeDecel:26,
 drag:.14,rolling:1.15,engineBrake:2.1,handbrakeDecel:4.2,
 gripNormal:9,gripPowerSlide:4.6,gripHandbrake:1.35,powerSlideSpeed:7,
 steerRate:9,maxSteerAngle:.62,steerFalloffStart:8,highSpeedSteer:.42,
 wheelBase:2.68,yawResponse:9.5,maxYawRate:1.95,
 driftMinSpeed:5.5,driftMinAngle:.21,
 halfWidth:1.159,halfLength:2.157,restitution:.03
}
const driveClamp=(v,a,b)=>Math.min(b,Math.max(a,v))
function stepDrive(c,input,dt,boxes=[],D=DRIVE){
 const co=Math.cos(c.angle),si=Math.sin(c.angle)
 const fx=-si,fz=-co,rx=co,rz=-si
 let vF=c.vx*fx+c.vz*fz,vR=c.vx*rx+c.vz*rz
 const throttle=driveClamp(input.throttle||0,0,1)
 const brake=driveClamp(input.brake||0,0,1)
 const steer=driveClamp(input.steer||0,-1,1)
 const handbrake=!!input.handbrake
 const touching=!!c.contact;c.contact=false
 c.steer+=(steer-c.steer)*(1-Math.exp(-D.steerRate*dt))
 const speedAbs=Math.abs(vF)
 // Gas und Bremsen wirken längs zur Fahrzeugachse.
 if(throttle>0){
  if(vF<-.5)vF=Math.min(0,vF+D.brakeDecel*throttle*dt)
  else vF+=D.accel*throttle*(.28+.72*driveClamp(1-vF/D.maxSpeed,0,1))*dt
 }
 if(brake>0){
  if(vF>.5)vF=Math.max(0,vF-D.brakeDecel*brake*dt)
  else vF=Math.max(-D.maxReverse,vF-D.reverseAccel*brake*dt)
 }
 // Luftwiderstand, Rollwiderstand und Motorbremse.
 vF*=Math.exp(-D.drag*dt)
 if(!throttle&&!brake){
  const dec=(D.rolling+D.engineBrake)*dt
  vF=Math.abs(vF)<=dec?0:vF-Math.sign(vF)*dec
 }
 if(handbrake){
  const dec=D.handbrakeDecel*dt
  vF=Math.abs(vF)<=dec?0:vF-Math.sign(vF)*dec
 }
 // Seitlicher Grip: Vorderachse klebt, Handbremse lässt das Heck ausbrechen.
 let grip=D.gripNormal
 if(handbrake)grip=D.gripHandbrake
 else if(throttle>.1&&speedAbs>D.powerSlideSpeed&&(Math.abs(c.steer)>.45||Math.abs(vR)>.3*Math.abs(vF)+.2))grip=D.gripPowerSlide
 if(speedAbs<1.5)grip=Math.max(grip,D.gripNormal)
 if(touching)grip*=.18
 vR*=Math.exp(-grip*dt)
 // Lenkung nach Radstand; bei hohem Tempo wird der Einschlag kleiner.
 const k=driveClamp((speedAbs-D.steerFalloffStart)/(D.maxSpeed-D.steerFalloffStart),0,1)
 const lock=D.maxSteerAngle*(1-(1-D.highSpeedSteer)*k)
 const yawTarget=driveClamp(vF/D.wheelBase*Math.tan(c.steer*lock),-D.maxYawRate,D.maxYawRate)
 c.yawRate+=(yawTarget-c.yawRate)*(1-Math.exp(-D.yawResponse*dt))
 c.vx=fx*vF+rx*vR;c.vz=fz*vF+rz*vR
 c.angle+=c.yawRate*dt
 // In kleinen Schritten bewegen, damit nichts durch Hindernisse rutscht.
 let impact=0
 const steps=Math.max(1,Math.min(12,Math.ceil(Math.hypot(c.vx,c.vz)*dt/.16)))
 for(let i=0;i<steps;i++){
  c.x+=c.vx*dt/steps;c.z+=c.vz*dt/steps
  const hit=resolveCarCollision(c,boxes,D)
  if(hit>impact)impact=hit
 }
 // Werte im neuen Fahrzeug-Koordinatensystem für Anzeige und Drift.
 const co2=Math.cos(c.angle),si2=Math.sin(c.angle)
 c.speed=c.vx*(-si2)+c.vz*(-co2)
 c.vRight=c.vx*co2-c.vz*si2
 const groundSpeed=Math.hypot(c.vx,c.vz)
 c.slip=groundSpeed>1?Math.atan2(Math.abs(c.vRight),Math.abs(c.speed)):0
 return impact
}
// Genaue Kollision: gedrehter Wagen (OBB) gegen gedrehte Rechtecke (SAT)
// und Kreise. Der Wagen rutscht an der Wand entlang und wird nur so weit
// weggeschoben, wie die sichtbare Form es verlangt.
function resolveCarCollision(c,boxes,D=DRIVE){
 let impact=0
 const hw=D.halfWidth,hl=D.halfLength,lim=typeof WORLD_LIM==='number'?WORLD_LIM:74.775
 for(let pass=0;pass<2;pass++){
  let touched=false
  const co=Math.cos(c.angle),si=Math.sin(c.angle)
  const ax=co,az=-si,bx=si,bz=co
  const axes=[[1,0],[0,1],[ax,az],[bx,bz]]
  for(const b of boxes){
   if(b===c.bounds)continue
   if(b.prop&&b.prop.broken)continue
   if(b.y0>1.5)continue
   let nx,nz,minO
   if(b.type==='circle'){
    const dx=b.x-c.x,dz=b.z-c.z,reach=hl+b.r
    if(Math.abs(dx)>reach||Math.abs(dz)>reach)continue
    const lx=dx*co-dz*si,lz=dx*si+dz*co
    const px=Math.max(-hw,Math.min(hw,lx)),pz=Math.max(-hl,Math.min(hl,lz))
    let ox=lx-px,oz=lz-pz,dist=Math.hypot(ox,oz)
    if(dist>=b.r)continue
    let nlx,nlz,pen
    if(dist>1e-6){pen=b.r-dist;nlx=ox/dist;nlz=oz/dist}
    else{
     const fe=hw-Math.abs(lx),fs=hl-Math.abs(lz)
     if(fe<fs){nlx=lx>=0?1:-1;nlz=0;pen=fe+b.r}
     else{nlx=0;nlz=lz>=0?1:-1;pen=fs+b.r}
    }
    // Normal zeigt vom Hindernis zum Auto (das Auto wird weggeschoben).
    nx=-(nlx*co+nlz*si);nz=-(-nlx*si+nlz*co);minO=pen
   }else{
    const dx=c.x-b.x,dz=c.z-b.z
    if(Math.abs(dx)>b.w+hl||Math.abs(dz)>b.d+hl)continue
    minO=Infinity;nx=0;nz=0
    let hit=true
    for(const [px,pz] of axes){
     const d=dx*px+dz*pz
     const r=hw*Math.abs(ax*px+az*pz)+hl*Math.abs(bx*px+bz*pz)+b.w*Math.abs(px)+b.d*Math.abs(pz)
     const o=r-Math.abs(d)
     if(o<=0){hit=false;break}
     if(o<minO){minO=o;const s=d>=0?1:-1;nx=px*s;nz=pz*s}
    }
    if(!hit)continue
   }
   // Laternen und Baeume: ab genug Tempo umfahren statt davor zu stoppen.
   if(b.prop&&!b.prop.broken){
    const vn=c.vx*nx+c.vz*nz
    if(vn<-b.prop.breakSpeed){
     b.prop.broken=true
     ;(c.breaks||(c.breaks=[])).push({prop:b.prop,nx,nz,speed:-vn})
     c.vx*=.88;c.vz*=.88
     if(-vn*.25>impact)impact=-vn*.25
     touched=true
     continue
    }
   }
   c.contact=true
   const oc=b.car
   if(oc&&oc!==c&&!oc.wreck){
    // Anderes Auto: beide Autos teilen sich den Aufprall, das getroffene Auto wird weggeschoben.
    const relX=c.vx-oc.vx,relZ=c.vz-oc.vz,vn=relX*nx+relZ*nz
    c.x+=nx*minO*.5;c.z+=nz*minO*.5
    oc.x-=nx*minO*.5;oc.z-=nz*minO*.5
    Object.assign(oc.bounds,{x:oc.x,z:oc.z,angle:oc.angle})
    if(vn<0){
     const j=-(1+Math.max(D.restitution,.2))*vn*.5
     c.vx+=nx*j;c.vz+=nz*j
     oc.vx-=nx*j;oc.vz-=nz*j
     const rx=(c.x-oc.x)*.4,rz=(c.z-oc.z)*.4
     oc.yawRate+=(rz*(-nx*j)-rx*(-nz*j))*.55
     oc.loose=true
     if(-vn>impact)impact=-vn
     ;(c.rams||(c.rams=[])).push({car:oc,speed:-vn})
     c.yawRate*=Math.max(.4,1-.35*Math.min(1,-vn/8))
    }
    touched=true
    continue
   }
   c.x+=nx*minO;c.z+=nz*minO
   const vn=c.vx*nx+c.vz*nz
   if(vn<0){
    const j=-(1+D.restitution)*vn
    c.vx+=nx*j;c.vz+=nz*j
    const tx=-nz,tz=nx,vt=c.vx*tx+c.vz*tz
    c.vx-=tx*vt*.07;c.vz-=tz*vt*.07
    if(-vn>impact)impact=-vn
    c.yawRate*=Math.max(.35,1-.5*Math.min(1,-vn/8))
   }
   touched=true
  }
  const rx=hw*Math.abs(ax)+hl*Math.abs(bx),rz=hw*Math.abs(az)+hl*Math.abs(bz)
  if(c.x+rx>lim){c.x=lim-rx;if(c.vx>0){if(c.vx>impact)impact=c.vx;c.vx*=-D.restitution}c.contact=true;touched=true}
  if(c.x-rx<-lim){c.x=-lim+rx;if(c.vx<0){if(-c.vx>impact)impact=-c.vx;c.vx*=-D.restitution}c.contact=true;touched=true}
  if(c.z+rz>lim){c.z=lim-rz;if(c.vz>0){if(c.vz>impact)impact=c.vz;c.vz*=-D.restitution}c.contact=true;touched=true}
  if(c.z-rz<-lim){c.z=-lim+rz;if(c.vz<0){if(-c.vz>impact)impact=-c.vz;c.vz*=-D.restitution}c.contact=true;touched=true}
  if(!touched)break
 }
 return impact
}
function isCarDrifting(c,D=DRIVE){
 return Math.hypot(c.vx,c.vz)>D.driftMinSpeed&&c.slip>D.driftMinAngle
}
// CAR PHYSICS >>>
// --- Umfahrbare Laternen, Baeume und parkende Autos ---
const RESET_PROP_TIME=180,fallingProps=[],brokenProps=[],propQuat=new T.Quaternion(),propAxis=V(),propDummy=new T.Object3D()
function restoreProp(p){
 const fi=fallingProps.indexOf(p);if(fi>=0)fallingProps.splice(fi,1)
 p.broken=false;p.fall=null;p.resetAt=0
 propDummy.position.set(p.x,0,p.z);propDummy.quaternion.identity();propDummy.scale.set(1,1,1);propDummy.updateMatrix()
 if(p.mesh){p.mesh.setMatrixAt(p.index,propDummy.matrix);p.mesh.instanceMatrix.needsUpdate=true}
 else if(p.inst){const I=p.inst;propDummy.position.set(I.x,0,I.z);propDummy.quaternion.identity();propDummy.scale.setScalar(I.s);propDummy.updateMatrix();for(const im of I.meshes){im.setMatrixAt(I.index,propDummy.matrix);im.instanceMatrix.needsUpdate=true}}
 else if(p.obj){p.obj.position.set(p.x,0,p.z);p.obj.quaternion.identity()}
 if(p.haze)p.haze.visible=true
 ctx.markNavDirty()
}
function knockProp(prop,nx,nz,speed){
 if(prop.fall)return
 ctx.markNavDirty()
 const tree=prop.kind==='tree',short=prop.kind==='bollard',dx=-nx,dz=-nz,len=Math.hypot(dx,dz)||1,dirX=dx/len,dirZ=dz/len
 prop.fall={ax:dirZ,az:-dirX,dx:dirX,dz:dirZ,angle:0,vel:clamp(speed*(tree?.085:short?.24:.14)+.4,tree?.5:short?1.6:.9,tree?1.5:short?3.2:2.6),accel:tree?3.4:short?8:6.5,target:PI*(tree?.46:short?.44:.49),t0:ctx.time}
 prop.resetAt=ctx.time+RESET_PROP_TIME
 if(!brokenProps.includes(prop))brokenProps.push(prop)
 if(prop.haze)prop.haze.visible=false
 fallingProps.push(prop)
 if(tree){
  for(let k=0;k<16;k++)ctx.burst(V(prop.x+(rnd()-.5)*1.8,2.6+rnd()*2.2,prop.z+(rnd()-.5)*1.8),V((rnd()-.5)*2.6,1.2+rnd()*1.6,(rnd()-.5)*2.6),.9+rnd()*.9,.12+rnd()*.14,[0x78993f,0x93a949,0x5f7f39,0xa8b04a][k%4],'glass')
 }else{
  for(let k=0;k<12;k++)ctx.burst(V(prop.x,1.1+rnd()*.6,prop.z),V((rnd()-.5)*4.5,1.2+rnd()*2.6,(rnd()-.5)*4.5),.24+rnd()*.3,.08,0xffd27a,'spark')
  ctx.burst(V(prop.x,.9,prop.z),V(0,.8,0),.7,.7,0x6a6a72,'smoke')
 }
 ctx.crashSound(clamp(speed/22,.1,.5))
 ctx.shake=Math.max(ctx.shake,clamp(speed*.03,.04,.32))
}
function handleCarEvents(c){
 if(c.breaks&&c.breaks.length){
  for(const e of c.breaks)knockProp(e.prop,e.nx,e.nz,e.speed)
  c.breaks.length=0
 }
 if(c.rams&&c.rams.length){
  for(const e of c.rams){
   if(e.speed<1.5)continue
   const oc=e.car,cp=ctx.carContactPoint(c,oc)
   const point=V(cp.x,(c.y||0)+.72,cp.z),pointO=V(cp.x,(oc.y||0)+.72,cp.z)
   if(c===driving){if(oc.police)ctx.alertPolice(2,'Polizeiauto gerammt',oc.x,oc.z);else ctx.reportCrime(1,'Auto gerammt',oc.x,oc.z)}
   if(e.speed>2.5){
    for(let k=0;k<Math.min(9,3+Math.floor(e.speed*.5));k++)ctx.burst(point,V((rnd()-.5)*5,1+rnd()*3,(rnd()-.5)*5),.2+rnd()*.25,.09,0xffcd67,'spark')
    ctx.shake=Math.max(ctx.shake,clamp(e.speed*.035,.04,.45))
    if(c!==driving)ctx.crashSound(clamp(e.speed/18,.12,.6))
   }
   if(e.speed>=ctx.DENT_MIN_SPEED){
    ctx.impactCar(c,point,e.speed,{hardSpeed:4,hardCooldown:.6,snapBox:true})
    if(oc!==c)ctx.impactCar(oc,pointO,e.speed,{hardSpeed:4,hardCooldown:.6,snapBox:true})
   }
  }
  c.rams.length=0
 }
}
function parkedResetTick(){
 if(ctx.mpMode&&ctx.mpRole==='guest')return
 for(const c of ctx.PARKED_CARS){
  if(!cars.includes(c)||c===driving||c.aiTraffic||c.tow||c.towed)continue
  if(!c.home)continue
  const disturbed=c.loose||((c.damage||0)>0)||c.disabled||((c.dents||0)>0)||(c.holes&&c.holes.length)
  if(!disturbed){c.disturbedAt=0;continue}
  if(!c.disturbedAt)c.disturbedAt=ctx.time
  if(ctx.time-c.disturbedAt>=RESET_PROP_TIME){
   ctx.npcRepairCar(c)
   c.x=c.home.x;c.z=c.home.z;c.angle=c.home.angle;c.vx=c.vz=0;c.speed=0;c.yawRate=0;c.steer=0;c.loose=false;c.contact=false
   Object.assign(c.bounds,{x:c.x,z:c.z,angle:c.angle})
   c.y=ctx.ground(c.x,c.z)-.013;c.body.position.set(c.x,c.y,c.z);c.body.rotation.y=c.angle
   c.disturbedAt=0;c.parked=true;if(c.ownerName&&c.ownerName!==ctx.playerOwnerName())c.locked=true;ctx.markNavDirty()
  }
 }
}
function stepProps(dt){
 for(let i=fallingProps.length-1;i>=0;i--){
  const p=fallingProps[i],f=p.fall
  f.vel+=f.accel*dt;f.angle+=f.vel*dt
  if(f.angle>=f.target){
   f.angle=f.target;fallingProps.splice(i,1)
   const reach=p.kind==='tree'?2.4:p.kind==='bollard'?.8:2.8
   ctx.burst(V(p.x+f.dx*reach,.12,p.z+f.dz*reach),V(0,.55,0),.6,.7,0x8a8377,'smoke')
  }
  propAxis.set(f.ax,0,f.az);propQuat.setFromAxisAngle(propAxis,f.angle)
  if(p.mesh){
   propDummy.position.set(p.x,0,p.z);propDummy.quaternion.copy(propQuat);propDummy.scale.set(1,1,1);propDummy.updateMatrix()
   p.mesh.setMatrixAt(p.index,propDummy.matrix);p.mesh.instanceMatrix.needsUpdate=true
  }else if(p.inst){
   const I=p.inst;propDummy.position.set(I.x,0,I.z);propDummy.quaternion.copy(propQuat);propDummy.scale.setScalar(I.s);propDummy.updateMatrix()
   for(const im of I.meshes){im.setMatrixAt(I.index,propDummy.matrix);im.instanceMatrix.needsUpdate=true}
  }else if(p.obj)p.obj.quaternion.copy(propQuat)
 }
 for(let i=brokenProps.length-1;i>=0;i--){
  const p=brokenProps[i];if(!p.broken||!p.fall){brokenProps.splice(i,1);continue}
  if(p.resetAt&&ctx.time>=p.resetAt){restoreProp(p);brokenProps.splice(i,1)}
 }
}
function stepLooseCars(dt){
 for(const c of cars){
  if(!c.loose||c===driving||c.police)continue
  if(c.wreck){c.loose=false;c.vx=0;c.vz=0;c.yawRate=0;continue}
  let sp=Math.hypot(c.vx,c.vz)
  const ns=Math.max(0,sp-6.5*dt)
  if(sp>1e-6){const k=ns/sp;c.vx*=k;c.vz*=k}
  c.yawRate*=Math.exp(-dt*2.6)
  if(sp<.05&&Math.abs(c.yawRate)<.03){c.vx=0;c.vz=0;c.yawRate=0;c.loose=false;c.settled=true;c.restT=0;continue}
  c.angle+=c.yawRate*dt
  const steps=Math.max(1,Math.min(8,Math.ceil(Math.max(sp,Math.abs(c.yawRate)*2.2)*dt/.16)))
  const pvx=c.vx,pvz=c.vz
  let impact=0
  for(let i=0;i<steps;i++){
   c.x+=c.vx*dt/steps;c.z+=c.vz*dt/steps
   const hit=resolveCarCollision(c,ctx.obsNear(c.x,c.z,12),{halfWidth:c.bounds.w,halfLength:c.bounds.d,restitution:.14})
   if(hit>impact)impact=hit
  }
  handleCarEvents(c)
  if(impact>2.6&&c!==driving){ctx.crashSound(clamp(impact/20,.08,.45));ctx.shake=Math.max(ctx.shake,clamp(impact*.02,.03,.25))}
  if(impact>=ctx.DENT_MIN_SPEED)ctx.carWallImpact(c,impact,pvx,pvz,5.5,.6)
  Object.assign(c.bounds,{x:c.x,z:c.z,angle:c.angle})
  c.body.position.x=c.x;c.body.position.z=c.z;c.body.rotation.y=c.angle
  c.y+=(ctx.ground(c.x,c.z)-.013-c.y)*(1-Math.exp(-dt*14));c.body.position.y=c.y
  c.roll+=ns*dt/.36;rollWheels(c)
 }
}
let tireSmoke=0,smokeSide=0
function driveTick(dt){
 let c=driving
 const throttle=c.disabled?0:Number(!!ctx.keys.KeyW),brake=c.disabled?1:Number(!!ctx.keys.KeyS)
 const steer=Number(!!ctx.keys.KeyA)-Number(!!ctx.keys.KeyD)
 const prevAngle=c.angle,pvx=c.vx,pvz=c.vz
 const impact=stepDrive(c,{throttle,brake,steer,handbrake:!!ctx.keys.Space},dt,ctx.obsNear(c.x,c.z,12),DRIVE)
 ctx.yaw+=c.angle-prevAngle
 stopLights.visible=(throttle&&c.speed<-.3)||(brake&&c.speed>.3)
 reverseLights.visible=c.speed<-.3
 if(isCarDrifting(c)&&ctx.time>tireSmoke){
  tireSmoke=ctx.time+.055;smokeSide=-smokeSide
  const co=Math.cos(c.angle),si=Math.sin(c.angle)
  const wx=c.x+co*smokeSide*.93+si*1.44,wz=c.z-si*smokeSide*.93+co*1.44
  ctx.burst(V(wx,.1,wz),V(-c.vx*.05+rnd()*.18,.42+rnd()*.36,-c.vz*.05+rnd()*.18),.42+rnd()*.22,.32+rnd()*.14,0xcdd0d6,'smoke')
 }
 if(impact>2.2){
  ctx.shake=Math.max(ctx.shake,clamp(impact*.045,.06,.55))
  ctx.crashSound(clamp(impact/12,.12,.7))
 }
 if(impact>=ctx.DENT_MIN_SPEED)ctx.carWallImpact(c,impact,pvx,pvz,5.5,.6)
 // Hitbox des fahrenden Wagens bleibt gedreht wie das Auto selbst (Kamera, Schüsse, Fußgänger).
 Object.assign(c.bounds,{x:c.x,z:c.z,angle:c.angle})
 // Bordsteinhöhe weich ausgleichen, damit der Wagen auf dem Gehweg richtig steht.
 const gy=ctx.ground(c.x,c.z)-.013
 c.y=(c.y||0)+(gy-(c.y||0))*(1-Math.exp(-dt*14))
 c.body.position.set(c.x,c.y,c.z);c.body.rotation.y=c.angle
 if(Math.abs(c.speed)>.004){c.roll+=c.speed*dt/((c.wheelD??.803)*.448);rollWheels(c)}
 ctx.p.copy(c.body.position)
}
function driveCamera(){
 const c=driving,tilt=clamp(-ctx.pitch,.038,.97),top=c.bounds.h||1.5,length=Math.max(6.75,c.bounds.d+4.6),cy=c.y||0
 const pivot=V(c.x,Math.max(1.94,top+.42)+cy,c.z),dir=V(Math.sin(ctx.yaw)*Math.cos(tilt),Math.sin(tilt),Math.cos(ctx.yaw)*Math.cos(tilt))
 const dist=Math.max(.1,ctx.clearPath(pivot,dir,length,.24)-.085)
 camera.position.copy(pivot).addScaledVector(dir,dist)
 camera.position.y+=Math.max(0,length-dist)*.83
 camera.lookAt(c.x,Math.max(1.59,top*.6)+cy,c.z)
 camera.updateMatrixWorld()
 ctx.sky.position.copy(camera.position)
}
  Object.defineProperties(ctx, {
    "CAR_ASSETS": { configurable: true, enumerable: true, get: () => CAR_ASSETS, set: v => { CAR_ASSETS = v } },
    "CAR_CHROME": { configurable: true, enumerable: true, get: () => CAR_CHROME, set: v => { CAR_CHROME = v } },
    "CAR_GLASS": { configurable: true, enumerable: true, get: () => CAR_GLASS, set: v => { CAR_GLASS = v } },
    "CAR_LIGHT_BLUE": { configurable: true, enumerable: true, get: () => CAR_LIGHT_BLUE, set: v => { CAR_LIGHT_BLUE = v } },
    "CAR_LIGHT_RED": { configurable: true, enumerable: true, get: () => CAR_LIGHT_RED, set: v => { CAR_LIGHT_RED = v } },
    "CAR_LIGHT_WARM": { configurable: true, enumerable: true, get: () => CAR_LIGHT_WARM, set: v => { CAR_LIGHT_WARM = v } },
    "CAR_LIGHT_WHITE": { configurable: true, enumerable: true, get: () => CAR_LIGHT_WHITE, set: v => { CAR_LIGHT_WHITE = v } },
    "CAR_PAINTS": { configurable: true, enumerable: true, get: () => CAR_PAINTS, set: v => { CAR_PAINTS = v } },
    "CAR_PLASTIC": { configurable: true, enumerable: true, get: () => CAR_PLASTIC, set: v => { CAR_PLASTIC = v } },
    "CAR_RUBBER": { configurable: true, enumerable: true, get: () => CAR_RUBBER, set: v => { CAR_RUBBER = v } },
    "COOL_TYPES": { configurable: true, enumerable: true, get: () => COOL_TYPES, set: v => { COOL_TYPES = v } },
    "DENT_SLOTS": { configurable: true, enumerable: true, get: () => DENT_SLOTS, set: v => { DENT_SLOTS = v } },
    "DRIVE": { configurable: true, enumerable: true, get: () => DRIVE, set: v => { DRIVE = v } },
    "RESET_PROP_TIME": { configurable: true, enumerable: true, get: () => RESET_PROP_TIME, set: v => { RESET_PROP_TIME = v } },
    "addCarDecals": { configurable: true, enumerable: true, get: () => addCarDecals, set: v => { addCarDecals = v } },
    "addCarDent": { configurable: true, enumerable: true, get: () => addCarDent, set: v => { addCarDent = v } },
    "allocSpokes": { configurable: true, enumerable: true, get: () => allocSpokes, set: v => { allocSpokes = v } },
    "animateDetailedWheels": { configurable: true, enumerable: true, get: () => animateDetailedWheels, set: v => { animateDetailedWheels = v } },
    "attachDetailedWheels": { configurable: true, enumerable: true, get: () => attachDetailedWheels, set: v => { attachDetailedWheels = v } },
    "brakeRed": { configurable: true, enumerable: true, get: () => brakeRed, set: v => { brakeRed = v } },
    "brokenProps": { configurable: true, enumerable: true, get: () => brokenProps, set: v => { brokenProps = v } },
    "buildRealGeo": { configurable: true, enumerable: true, get: () => buildRealGeo, set: v => { buildRealGeo = v } },
    "car": { configurable: true, enumerable: true, get: () => car, set: v => { car = v } },
    "carBodyMaterial": { configurable: true, enumerable: true, get: () => carBodyMaterial, set: v => { carBodyMaterial = v } },
    "carClass": { configurable: true, enumerable: true, get: () => carClass, set: v => { carClass = v } },
    "carDecalCache": { configurable: true, enumerable: true, get: () => carDecalCache, set: v => { carDecalCache = v } },
    "carExtent": { configurable: true, enumerable: true, get: () => carExtent, set: v => { carExtent = v } },
    "carGlassMat": { configurable: true, enumerable: true, get: () => carGlassMat, set: v => { carGlassMat = v } },
    "carModel": { configurable: true, enumerable: true, get: () => carModel, set: v => { carModel = v } },
    "carModels": { configurable: true, enumerable: true, get: () => carModels, set: v => { carModels = v } },
    "carNetSeq": { configurable: true, enumerable: true, get: () => carNetSeq, set: v => { carNetSeq = v } },
    "carPaint": { configurable: true, enumerable: true, get: () => carPaint, set: v => { carPaint = v } },
    "carPaintReal": { configurable: true, enumerable: true, get: () => carPaintReal, set: v => { carPaintReal = v } },
    "carShadow": { configurable: true, enumerable: true, get: () => carShadow, set: v => { carShadow = v } },
    "cars": { configurable: true, enumerable: true, get: () => cars, set: v => { cars = v } },
    "dec64": { configurable: true, enumerable: true, get: () => dec64, set: v => { dec64 = v } },
    "dentCompile": { configurable: true, enumerable: true, get: () => dentCompile, set: v => { dentCompile = v } },
    "dentCompileLegacy": { configurable: true, enumerable: true, get: () => dentCompileLegacy, set: v => { dentCompileLegacy = v } },
    "detailedCar": { configurable: true, enumerable: true, get: () => detailedCar, set: v => { detailedCar = v } },
    "detailedCarData": { configurable: true, enumerable: true, get: () => detailedCarData, set: v => { detailedCarData = v } },
    "detailedMaterial": { configurable: true, enumerable: true, get: () => detailedMaterial, set: v => { detailedMaterial = v } },
    "detailedPaint": { configurable: true, enumerable: true, get: () => detailedPaint, set: v => { detailedPaint = v } },
    "driveCamera": { configurable: true, enumerable: true, get: () => driveCamera, set: v => { driveCamera = v } },
    "driveClamp": { configurable: true, enumerable: true, get: () => driveClamp, set: v => { driveClamp = v } },
    "driveSpeed": { configurable: true, enumerable: true, get: () => driveSpeed, set: v => { driveSpeed = v } },
    "driveTick": { configurable: true, enumerable: true, get: () => driveTick, set: v => { driveTick = v } },
    "driving": { configurable: true, enumerable: true, get: () => driving, set: v => { driving = v } },
    "fallingProps": { configurable: true, enumerable: true, get: () => fallingProps, set: v => { fallingProps = v } },
    "freeSpokes": { configurable: true, enumerable: true, get: () => freeSpokes, set: v => { freeSpokes = v } },
    "handleCarEvents": { configurable: true, enumerable: true, get: () => handleCarEvents, set: v => { handleCarEvents = v } },
    "isCarDrifting": { configurable: true, enumerable: true, get: () => isCarDrifting, set: v => { isCarDrifting = v } },
    "knockProp": { configurable: true, enumerable: true, get: () => knockProp, set: v => { knockProp = v } },
    "lights": { configurable: true, enumerable: true, get: () => lights, set: v => { lights = v } },
    "lootNetSeq": { configurable: true, enumerable: true, get: () => lootNetSeq, set: v => { lootNetSeq = v } },
    "makeCarVisual": { configurable: true, enumerable: true, get: () => makeCarVisual, set: v => { makeCarVisual = v } },
    "makePackMat": { configurable: true, enumerable: true, get: () => makePackMat, set: v => { makePackMat = v } },
    "makeRealMat": { configurable: true, enumerable: true, get: () => makeRealMat, set: v => { makeRealMat = v } },
    "msOfferSeq": { configurable: true, enumerable: true, get: () => msOfferSeq, set: v => { msOfferSeq = v } },
    "nearestCar": { configurable: true, enumerable: true, get: () => nearestCar, set: v => { nearestCar = v } },
    "parkedResetTick": { configurable: true, enumerable: true, get: () => parkedResetTick, set: v => { parkedResetTick = v } },
    "parkingBag": { configurable: true, enumerable: true, get: () => parkingBag, set: v => { parkingBag = v } },
    "parkingPool": { configurable: true, enumerable: true, get: () => parkingPool, set: v => { parkingPool = v } },
    "propAxis": { configurable: true, enumerable: true, get: () => propAxis, set: v => { propAxis = v } },
    "propDummy": { configurable: true, enumerable: true, get: () => propDummy, set: v => { propDummy = v } },
    "propQuat": { configurable: true, enumerable: true, get: () => propQuat, set: v => { propQuat = v } },
    "rTexLoad": { configurable: true, enumerable: true, get: () => rTexLoad, set: v => { rTexLoad = v } },
    "randomParkedCar": { configurable: true, enumerable: true, get: () => randomParkedCar, set: v => { randomParkedCar = v } },
    "realGeoCache": { configurable: true, enumerable: true, get: () => realGeoCache, set: v => { realGeoCache = v } },
    "realKeyFor": { configurable: true, enumerable: true, get: () => realKeyFor, set: v => { realKeyFor = v } },
    "refreshCarModels": { configurable: true, enumerable: true, get: () => refreshCarModels, set: v => { refreshCarModels = v } },
    "resolveCarCollision": { configurable: true, enumerable: true, get: () => resolveCarCollision, set: v => { resolveCarCollision = v } },
    "restoreProp": { configurable: true, enumerable: true, get: () => restoreProp, set: v => { restoreProp = v } },
    "reverseLights": { configurable: true, enumerable: true, get: () => reverseLights, set: v => { reverseLights = v } },
    "reverseWhite": { configurable: true, enumerable: true, get: () => reverseWhite, set: v => { reverseWhite = v } },
    "rollWheels": { configurable: true, enumerable: true, get: () => rollWheels, set: v => { rollWheels = v } },
    "smokeSide": { configurable: true, enumerable: true, get: () => smokeSide, set: v => { smokeSide = v } },
    "spokes": { configurable: true, enumerable: true, get: () => spokes, set: v => { spokes = v } },
    "stepDrive": { configurable: true, enumerable: true, get: () => stepDrive, set: v => { stepDrive = v } },
    "stepLooseCars": { configurable: true, enumerable: true, get: () => stepLooseCars, set: v => { stepLooseCars = v } },
    "stepProps": { configurable: true, enumerable: true, get: () => stepProps, set: v => { stepProps = v } },
    "stopLights": { configurable: true, enumerable: true, get: () => stopLights, set: v => { stopLights = v } },
    "styleType": { configurable: true, enumerable: true, get: () => styleType, set: v => { styleType = v } },
    "textDecalMat": { configurable: true, enumerable: true, get: () => textDecalMat, set: v => { textDecalMat = v } },
    "textureMaterials": { configurable: true, enumerable: true, get: () => textureMaterials, set: v => { textureMaterials = v } },
    "texturedPackCar": { configurable: true, enumerable: true, get: () => texturedPackCar, set: v => { texturedPackCar = v } },
    "tireSmoke": { configurable: true, enumerable: true, get: () => tireSmoke, set: v => { tireSmoke = v } },
    "toggleCar": { configurable: true, enumerable: true, get: () => toggleCar, set: v => { toggleCar = v } },
    "vSeed": { configurable: true, enumerable: true, get: () => carRng.seed, set: v => { carRng.seed = v } },
    "vpick": { configurable: true, enumerable: true, get: () => vpick, set: v => { vpick = v } },
    "vrnd": { configurable: true, enumerable: true, get: () => vrnd, set: v => { vrnd = v } },
    "wheelPose": { configurable: true, enumerable: true, get: () => wheelPose, set: v => { wheelPose = v } },
  })
}
