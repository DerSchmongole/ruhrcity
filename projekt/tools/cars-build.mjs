// Baut den Datenblock der realistischen Automodelle fuer RuhrCity.html.
// Laedt freie CC0-Modelle (Mint, https://mint.gg/free-3d-models, CC0 1.0), optimiert
// Geometrie und Texturen und schreibt sie als Offline-Daten in die HTML.
// Aufruf: node tools/cars-build.mjs   (braucht sharp: npm i sharp im Projekt/tmp)
import fs from 'node:fs'
import path from 'node:path'
import {createRequire} from 'node:module'
const require=createRequire(import.meta.url)

const ROOT=path.resolve(import.meta.dirname,'..')
const CACHE=path.join(ROOT,'tmp-shots','carmodels')
fs.mkdirSync(CACHE,{recursive:true})
const sharp=require(path.join(ROOT,'tmp-shots','node_modules','sharp'))

const picks=JSON.parse(fs.readFileSync(path.join(ROOT,'tmp-shots','picks.json'),'utf8'))
const byName=Object.fromEntries(picks.map(p=>[p.name,p]))
const MODELS=[
 {key:'mini',name:'1990s Compact Hatchback',len:3.85,glass:[.58,.86,-.30,.14]},
 {key:'sport',name:'Red Sports Car',len:4.35,glass:[.56,.84,-.30,.14]},
 {key:'sedan',name:'1990s Family Sedan',len:4.55,glass:[.58,.86,-.30,.14]},
 {key:'sedanSport',name:'Four-Door Fastback Sedan',len:4.65,glass:[.57,.85,-.30,.14]},
 {key:'sedanWagon',name:'1980s Boxy Station Wagon',len:4.7,glass:[.57,.86,-.30,.14]},
 {key:'police',name:'European Police Car',len:4.6,glass:[.58,.86,-.30,.14]},
 {key:'bus',name:'City Transit Bus',len:9.4,glass:[.42,.80,-.30,.14]},
 {key:'truck',name:'White Box Truck',len:6.4,glass:[.46,.78,-.48,-.24]},
 {key:'tow',name:'Yellow Tow Truck',len:6.2,glass:[.48,.82,-.42,-.12]},
 {key:'super',name:'Widebody Supercar',len:4.45,glass:[.54,.82,-.30,.14]},
 {key:'gt',name:'Orange Coupe Car',len:4.45,glass:[.56,.84,-.30,.14]},
 {key:'muscle',name:'Modern Muscle Car',len:4.7,glass:[.57,.85,-.30,.14]},
 {key:'tuner',name:'JDM Tuner Sports Car',len:4.4,glass:[.56,.84,-.30,.14]},
 {key:'roadster',name:'1960s British Roadster',len:4.1,glass:[.56,.86,-.30,.14]}
]
function b64(buf){return Buffer.from(buf.buffer,buf.byteOffset,buf.byteLength).toString('base64')}
function readGLB(file){
 const b=fs.readFileSync(file)
 const jl=b.readUInt32LE(12),j=JSON.parse(b.slice(20,20+jl).toString())
 const binStart=20+jl+8
 const prim=j.meshes[0].primitives[0]
 const acc=i=>j.accessors[i], bv=i=>j.bufferViews[i]
 function data(ai,Type,comp){
  const a=acc(ai),v=bv(a.bufferView),off=binStart+(v.byteOffset||0)+(a.byteOffset||0)
  const n=a.count*comp*(Type.BYTES_PER_ELEMENT),arr=new Type(b.buffer.slice(off,off+n))
  return arr
 }
 const pos=data(prim.attributes.POSITION,Float32Array,3),nrm=data(prim.attributes.NORMAL,Float32Array,3),uv=data(prim.attributes.TEXCOORD_0,Float32Array,2)
 const idx=data(prim.indices,Uint32Array,1)
 // Modelle schauen nach +Z: auf Front = -Z drehen. Die Dreiecksreihenfolge
 // wird beim Laden in buildRealGeo umgekehrt (Winding-Fix der eingebetteten Assets).
 for(let i=0;i<pos.length;i+=3){pos[i+2]=-pos[i+2];nrm[i+2]=-nrm[i+2]}
 const imgs=j.images.map(im=>{const v=bv(im.bufferView);return b.slice(binStart+(v.byteOffset||0),binStart+(v.byteOffset||0)+v.byteLength)})
 return {pos,nrm,uv,idx,diffuse:imgs[0],orm:imgs[1],normal:imgs[2]}
}
async function processModel(cfg){
 const p=byName[cfg.name];if(!p||!p.url)throw Error('missing '+cfg.name)
 const cache=path.join(CACHE,cfg.key+'.glb')
 if(!fs.existsSync(cache)){
  const r=await fetch(p.url);if(!r.ok)throw Error('download '+cfg.key+' '+r.status)
  fs.writeFileSync(cache,Buffer.from(await r.arrayBuffer()))
 }
 const g=readGLB(cache)
 const n=g.pos.length/3
 let minx=1e9,maxx=-1e9,miny=1e9,maxy=-1e9,minz=1e9,maxz=-1e9
 for(let i=0;i<n;i++){
  const x=g.pos[i*3],y=g.pos[i*3+1],z=g.pos[i*3+2]
  if(x<minx)minx=x;if(x>maxx)maxx=x;if(y<miny)miny=y;if(y>maxy)maxy=y;if(z<minz)minz=z;if(z>maxz)maxz=z
 }
 const cx=(minx+maxx)/2,cz=(minz+maxz)/2,len0=maxz-minz,s=cfg.len/len0
 // Textur einlesen fuer Farbklassifikation
 const meta=await sharp(g.diffuse).metadata()
 const raw=await sharp(g.diffuse).resize(128,128,{fit:'fill'}).raw().toBuffer()
 const TW=128,TH=128
 function sample(u,v){
  let x=Math.floor(((u%1)+1)%1*(TW-1)),y=Math.floor((1-((v%1)+1)%1)*(TH-1))
  const o=(y*TW+x)*3;return [raw[o]/255,raw[o+1]/255,raw[o+2]/255]
 }
 // Dreiecke: Groesse und Farbe bestimmen
 const triCount=g.idx.length/3
 const cxA=new Float32Array(triCount),cyA=new Float32Array(triCount),czA=new Float32Array(triCount)
 const nxA=new Float32Array(triCount),nyA=new Float32Array(triCount),nzA=new Float32Array(triCount)
 const satA=new Float32Array(triCount),lumA=new Float32Array(triCount),hueA=new Float32Array(triCount),valA=new Float32Array(triCount),colA=new Float32Array(triCount*3)
 const hist=new Float32Array(36);let histSum=0,totalArea=0
 for(let t=0;t<triCount;t++){
  const i0=g.idx[t*3],i1=g.idx[t*3+1],i2=g.idx[t*3+2]
  const x0=(g.pos[i0*3]-cx)*s,y0=(g.pos[i0*3+1]-miny)*s,z0=(g.pos[i0*3+2]-cz)*s
  const x1=(g.pos[i1*3]-cx)*s,y1=(g.pos[i1*3+1]-miny)*s,z1=(g.pos[i1*3+2]-cz)*s
  const x2=(g.pos[i2*3]-cx)*s,y2=(g.pos[i2*3+1]-miny)*s,z2=(g.pos[i2*3+2]-cz)*s
  cxA[t]=(x0+x1+x2)/3;cyA[t]=(y0+y1+y2)/3;czA[t]=(z0+z1+z2)/3
  const ux=x1-x0,uy=y1-y0,uz=z1-z0,vx=x2-x0,vy=y2-y0,vz=z2-z0
  let fx=uy*vz-uz*vy,fy=uz*vx-ux*vz,fz=ux*vy-uy*vx
  const fl=Math.hypot(fx,fy,fz)||1;fx/=fl;fy/=fl;fz/=fl
  nxA[t]=fx;nyA[t]=fy;nzA[t]=fz
  const u=(g.uv[i0*2]+g.uv[i1*2]+g.uv[i2*2])/3,v=(g.uv[i0*2+1]+g.uv[i1*2+1]+g.uv[i2*2+1])/3
  const c=sample(u,v)
  const mx=Math.max(...c),mn=Math.min(...c)
  const sat=mx>0?(mx-mn)/mx:0
  let hue=0
  if(mx>mn){const d=mx-mn;hue=c[0]===mx?((c[1]-c[2])/d+6)%6:c[1]===mx?(c[2]-c[0])/d+2:(c[0]-c[1])/d+4;hue/=6}
  satA[t]=sat;hueA[t]=hue;valA[t]=mx;lumA[t]=.3*c[0]+.59*c[1]+.11*c[2]
  colA[t*3]=c[0];colA[t*3+1]=c[1];colA[t*3+2]=c[2]
  const area=fl*.5
  if(cyA[t]>.22*(maxy-miny)*s&&sat>.2&&mx>.15){hist[Math.min(35,Math.floor(hue*36))]+=area;histSum+=area}
  if(cyA[t]>.22*(maxy-miny)*s)totalArea+=area
 }
 let best=0,bv=0
 for(let i=0;i<36;i++)if(hist[i]>bv){bv=hist[i];best=i}
 const domHue=(best+.5)/36
 const colored=histSum>totalArea*.07
 const H=(maxy-miny)*s,W=(maxx-minx)*s,L=len0*s
 const [gy0,gy1,gz0,gz1]=cfg.glass
 const paint=[],other=[],glass=[]
 for(let t=0;t<triCount;t++){
  const x=cxA[t],y=cyA[t],z=czA[t],nx=Math.abs(nxA[t]),ny=nyA[t],nz=Math.abs(nzA[t])
  const zn=z/L
  let isGlass=false
  if(y>gy0*H&&y<gy1*H&&zn>gz0&&zn<gz1&&ny<.93&&ny>-.5){
   const side=nx>.5&&Math.abs(x)>.4*W
   const frontBack=nz>.28&&Math.abs(x)<.55*W
   if(side||frontBack)isGlass=true
  }
  const i0=g.idx[t*3],i1=g.idx[t*3+1],i2=g.idx[t*3+2]
  if(isGlass){glass.push(i0,i1,i2);continue}
  // Lackflaeche: gesamte Karosserie ausser Raedern, Glas und dunklem Gummi/Kunststoff
  const wheel=Math.abs(x)>.46*W&&y<.34*H&&Math.abs(z)>.29*L
  let isPaint=false
  if(y>.18*H&&y<.96*H&&ny>-.7&&!wheel)isPaint=true
  if(isPaint)paint.push(i0,i1,i2);else other.push(i0,i1,i2)
 }
 // Geometrie quantisieren
 const P=new Int16Array(n*3),N=new Int8Array(n*3),U=new Uint16Array(n*2)
 for(let i=0;i<n;i++){
  P[i*3]=Math.round(((g.pos[i*3]-cx)*s/(W/2))*32767)
  P[i*3+1]=Math.round(((g.pos[i*3+1]-miny)*s/H)*65535-32768)
  P[i*3+2]=Math.round(((g.pos[i*3+2]-cz)*s/(L/2))*32767)
  N[i*3]=Math.max(-127,Math.min(127,Math.round(g.nrm[i*3]*127)))
  N[i*3+1]=Math.max(-127,Math.min(127,Math.round(g.nrm[i*3+1]*127)))
  N[i*3+2]=Math.max(-127,Math.min(127,Math.round(g.nrm[i*3+2]*127)))
  U[i*2]=Math.round(g.uv[i*2]*65535);U[i*2+1]=Math.round(g.uv[i*2+1]*65535)
 }
 const r16=x=>Math.round(x*10)/10, r12=y=>Math.round(y*1000)/1000
 const diff=await sharp(g.diffuse).resize(512,512,{fit:'fill'}).jpeg({quality:78,mozjpeg:true}).toBuffer()
 const norm=await sharp(g.normal).resize(512,512,{fit:'fill'}).jpeg({quality:74,mozjpeg:true}).toBuffer()
 const orm=await sharp(g.orm).resize(256,256,{fit:'fill'}).jpeg({quality:68,mozjpeg:true}).toBuffer()
 const out={
  key:cfg.key,name:cfg.name,source:p.page,
  ext:{width:r12(W),length:r12(L),height:r12(H)},
  sc:{x:+(W/2/32767).toFixed(8),y:+(H/65535).toFixed(8),z:+(L/2/32767).toFixed(8),y0:+(32768*H/65535).toFixed(6)},
  pos:b64(P),nrm:b64(N),uv:b64(U),
  ip:b64(new Uint16Array(paint)),io:b64(new Uint16Array(other)),ig:b64(new Uint16Array(glass)),
  tex:{d:'data:image/jpeg;base64,'+diff.toString('base64'),n:'data:image/jpeg;base64,'+norm.toString('base64'),o:'data:image/jpeg;base64,'+orm.toString('base64')},
  tris:{paint:paint.length/3,other:other.length/3,glass:glass.length/3}
 }
 console.error(cfg.key,cfg.name,'ext',out.ext,'tris',out.tris,'bytes',JSON.stringify(out).length)
 return out
}
const result={}
for(const cfg of MODELS)result[cfg.key]=await processModel(cfg)
const js='window.__RUHR_CARS='+JSON.stringify(result)+';'
fs.writeFileSync(path.join(ROOT,'tmp-shots','carassets.js'),js)
console.error('OK',js.length,'chars')
