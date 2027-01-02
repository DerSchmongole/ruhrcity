// navigation: aus dem frueheren Monolith extrahiert. Spielzustand kommt ueber ctx.
import { clamp, V } from '../render/core.js'
import { terrainHeight as ground } from '../core/terrain.js'

export function install(ctx) {

// Kreis gegen jede Hitbox (gedrehtes Rechteck oder Kreis). Gibt den kleinsten
// Verschiebevektor zurück, der den Kreis aus dem Hindernis schiebt, sonst null.
const playerHeight=1.95
function colliderPush(x,z,r,b){
 if(b.prop&&b.prop.broken)return null
 if(b.type==='circle'){
  const dx=x-b.x,dz=z-b.z,d=Math.hypot(dx,dz),min=r+b.r
  if(d>=min)return null
  if(d<1e-6)return [min,0]
  const k=(min-d)/d;return [dx*k,dz*k]
 }
 const co=Math.cos(b.angle),si=Math.sin(b.angle),dx=x-b.x,dz=z-b.z
 const lx=dx*co-dz*si,lz=dx*si+dz*co
 const cx=Math.max(-b.w,Math.min(b.w,lx)),cz=Math.max(-b.d,Math.min(b.d,lz))
 let px=lx-cx,pz=lz-cz,d=Math.hypot(px,pz)
 if(d>=r)return null
 if(d>1e-6){const k=(r-d)/d;px*=k;pz*=k}
 else{
  const ox=b.w-Math.abs(lx),oz=b.d-Math.abs(lz)
  if(ox<oz){px=(lx>=0?1:-1)*(ox+r);pz=0}
  else{px=0;pz=(lz>=0?1:-1)*(oz+r)}
 }
 return [px*co+pz*si,-px*si+pz*co]
}
function blocked(x,z,r=.33,height=playerHeight){
 if(Math.max(Math.abs(x),Math.abs(z))>ctx.WORLD_LIM-r)return true
 for(const b of ctx.obsNear(x,z,r+2)){
  if(b.y0>=height)continue
  if(b.type==='circle'){const dx=x-b.x,dz=z-b.z,rr=r+b.r;if(dx*dx+dz*dz>=rr*rr)continue}
  else{const rad=Math.hypot(b.w,b.d)+r;if(Math.abs(x-b.x)>rad||Math.abs(z-b.z)>rad)continue}
  if(colliderPush(x,z,r,b))return true
 }
 return false
}
// Schiebt einen Kreis aus allen Hindernissen (weiches Gleiten an jeder Kante).
function separate(x,z,r,height=playerHeight){
 for(let pass=0;pass<4;pass++){
  let moved=false
  for(const b of ctx.obsNear(x,z,r+2)){
   if(b.y0>=height)continue
   if(b.type==='circle'){const dx=x-b.x,dz=z-b.z,rr=r+b.r;if(dx*dx+dz*dz>=rr*rr)continue}
   else{const rad=Math.hypot(b.w,b.d)+r;if(Math.abs(x-b.x)>rad||Math.abs(z-b.z)>rad)continue}
   const q=colliderPush(x,z,r,b)
   if(q){x+=q[0];z+=q[1];moved=true}
  }
  const lim=ctx.WORLD_LIM-r
  const nx=clamp(x,-lim,lim),nz=clamp(z,-lim,lim)
  if(nx!==x||nz!==z){x=nx;z=nz;moved=true}
  if(!moved)break
 }
 return [x,z]
}
function move(m,dx,dz){
 const q=m.position,res=separate(q.x+dx,q.z+dz,.33)
 q.x=res[0];q.z=res[1]
 q.y=ground(q.x,q.z)
}
// Strahl gegen eine Hitbox (mit Radius r aufgeweitet). Liefert den Abstand.
function rayHit(b,p,dir,max,r){
 if(b.type==='circle'){
  const ox=p.x-b.x,oz=p.z-b.z,a=dir.x*dir.x+dir.z*dir.z
  if(a<1e-9)return max
  const R=b.r+r,bb=ox*dir.x+oz*dir.z,c=ox*ox+oz*oz-R*R,disc=bb*bb-a*c
  if(disc<0)return max
  const t=(-bb-Math.sqrt(disc))/a
  if(t<1e-6||t>=max)return max
  const y=p.y+dir.y*t
  return y>=b.y0-r&&y<=b.h+r?t:max
 }
 const co=Math.cos(b.angle),si=Math.sin(b.angle)
 const ox=p.x-b.x,oz=p.z-b.z
 const lx=ox*co-oz*si,lz=ox*si+oz*co
 const dx=dir.x*co-dir.z*si,dz=dir.x*si+dir.z*co
 let tmin=0,tmax=max
 const slab=(o,d,lo,hi)=>{
  if(Math.abs(d)<1e-8)return o>=lo&&o<=hi
  let a=(lo-o)/d,e=(hi-o)/d
  if(a>e){const t=a;a=e;e=t}
  if(a>tmin)tmin=a
  if(e<tmax)tmax=e
  return tmin<=tmax
 }
 if(!slab(lx,dx,-(b.w+r),b.w+r))return max
 if(!slab(p.y,dir.y,b.y0-r,b.h+r))return max
 if(!slab(lz,dz,-(b.d+r),b.d+r))return max
 return tmin>1e-6?tmin:max
}
// Abstand zu Wänden und Fahrzeugen entlang eines Strahls
function clearPath(p,dir,max,r=0,skip=null){
 for(const b of ctx.obsNear(p.x,p.z,max+r+2)){
  if(b===skip)continue
  if(b.prop&&b.prop.broken)continue
  if(b.type==='circle'){
   const R=b.r+r,dx=p.x-b.x,dz=p.z-b.z
   if(dx*dx+dz*dz>(max+R)*(max+R))continue
  }else{
   const rad=Math.hypot(b.w,b.d)+r
   if(Math.abs(p.x-b.x)>max+rad||Math.abs(p.z-b.z)>max+rad)continue
  }
  const t=rayHit(b,p,dir,max,r)
  if(t<max)max=t
 }
 return max
}


// --- Navigation: Begehungsraster aus der aktuellen Welt + A*-Pfadsuche ---
// Die Raster werden nur aus den Hindernissen der Welt gebaut. Aendert sich die Map,
// baut rebuildNav() sie neu. So findet die Polizei auch in einer umgebauten Map Wege.
const NAV_N=303,NAV_MIN=-151
const navFoot=new Uint8Array(NAV_N*NAV_N),navCar=new Uint8Array(NAV_N*NAV_N),navDist=new Float32Array(NAV_N*NAV_N)
const navG=new Float32Array(NAV_N*NAV_N),navCame=new Int32Array(NAV_N*NAV_N),navStamp=new Int32Array(NAV_N*NAV_N),navClosed=new Int32Array(NAV_N*NAV_N)
const navHeapI=new Int32Array(NAV_N*NAV_N),navHeapF=new Float32Array(NAV_N*NAV_N)
let navRun=0,navBudget=6,navDirty=false,navRebuildT=-99
function markNavDirty(){navDirty=true;ctx.obsDirty=true}
function navFree(grid,i,j){return i>=0&&j>=0&&i<NAV_N&&j<NAV_N&&!grid[i+j*NAV_N]}
function rebuildNav(){
 navFoot.fill(0);navCar.fill(0)
 const mark=(grid,r)=>{
  for(const b of ctx.obstacles){
   if(b.prop&&b.prop.broken)continue
   if(b.car&&(b.car.loose||b.car.wreck||b.car.police||b.car.tow))continue
   if(b.y0>1.4)continue
   if(b.type==='circle'){
    const x0=Math.floor(b.x-b.r-r-NAV_MIN),x1=Math.floor(b.x+b.r+r-NAV_MIN),z0=Math.floor(b.z-b.r-r-NAV_MIN),z1=Math.floor(b.z+b.r+r-NAV_MIN)
    for(let j=Math.max(0,z0);j<=Math.min(NAV_N-1,z1);j++)for(let i=Math.max(0,x0);i<=Math.min(NAV_N-1,x1);i++){
     const cx=NAV_MIN+i+.5,cz=NAV_MIN+j+.5,dx=cx-b.x,dz=cz-b.z
     if(dx*dx+dz*dz<(b.r+r)*(b.r+r))grid[i+j*NAV_N]=1
    }
   }else{
    const rad=Math.hypot(b.w,b.d)+r
    const x0=Math.floor(b.x-rad-NAV_MIN),x1=Math.floor(b.x+rad-NAV_MIN),z0=Math.floor(b.z-rad-NAV_MIN),z1=Math.floor(b.z+rad-NAV_MIN)
    for(let j=Math.max(0,z0);j<=Math.min(NAV_N-1,z1);j++)for(let i=Math.max(0,x0);i<=Math.min(NAV_N-1,x1);i++){
     const cx=NAV_MIN+i+.5,cz=NAV_MIN+j+.5
     if(colliderPush(cx,cz,r,b))grid[i+j*NAV_N]=1
    }
   }
  }
  const lim=ctx.WORLD_LIM-r
  for(let j=0;j<NAV_N;j++)for(let i=0;i<NAV_N;i++){
   const cx=NAV_MIN+i+.5,cz=NAV_MIN+j+.5
   if(Math.abs(cx)>lim||Math.abs(cz)>lim)grid[i+j*NAV_N]=1
  }
 }
 mark(navFoot,.45);mark(navCar,1.9)
 // Klärungsraster: Abstand jeder Zelle zum nächsten Hindernis (Chamfer-Distanz).
 for(let i=0;i<navDist.length;i++)navDist[i]=navCar[i]?0:999
 const D=Math.SQRT2
 for(let j=0;j<NAV_N;j++)for(let i=0;i<NAV_N;i++){
  const k=i+j*NAV_N;let v=navDist[k]
  if(i>0)v=Math.min(v,navDist[k-1]+1)
  if(j>0)v=Math.min(v,navDist[k-NAV_N]+1)
  if(i>0&&j>0)v=Math.min(v,navDist[k-NAV_N-1]+D)
  if(i<NAV_N-1&&j>0)v=Math.min(v,navDist[k-NAV_N+1]+D)
  navDist[k]=v
 }
 for(let j=NAV_N-1;j>=0;j--)for(let i=NAV_N-1;i>=0;i--){
  const k=i+j*NAV_N;let v=navDist[k]
  if(i<NAV_N-1)v=Math.min(v,navDist[k+1]+1)
  if(j<NAV_N-1)v=Math.min(v,navDist[k+NAV_N]+1)
  if(i<NAV_N-1&&j<NAV_N-1)v=Math.min(v,navDist[k+NAV_N+1]+D)
  if(i>0&&j<NAV_N-1)v=Math.min(v,navDist[k+NAV_N-1]+D)
  navDist[k]=v
 }
}
function navNearest(grid,x,z){
 const i=Math.floor(x-NAV_MIN),j=Math.floor(z-NAV_MIN)
 if(navFree(grid,i,j))return i+j*NAV_N
 for(let r=1;r<=16;r++){
  let best=-1,bd=1e9
  for(let dj=-r;dj<=r;dj++)for(let di=-r;di<=r;di++){
   if(Math.max(Math.abs(di),Math.abs(dj))!==r)continue
   const a=i+di,b=j+dj
   if(!navFree(grid,a,b))continue
   const d=di*di+dj*dj
   if(d<bd){bd=d;best=a+b*NAV_N}
  }
  if(best>=0)return best
 }
 return -1
}
function navLineClear(x0,z0,x1,z1,r,skip){
 const dx=x1-x0,dz=z1-z0,d=Math.hypot(dx,dz)
 if(d<.01)return true
 const from=V(x0,1.0,z0),dir=V(dx/d,0,dz/d)
 return clearPath(from,dir,d,r,skip)>=d-.06
}
// Dynamische Fahrzeughindernisse (Polizei, Abschlepper + Anhänger, lose/fahrende Autos, Spielerauto).
function navDyn(exclude){
 const out=[]
 const add=(x,z,r)=>{if(!exclude||Math.hypot(x-exclude.x,z-exclude.z)>.6)out.push({x,z,r})}
 for(const c of ctx.cars){
  if(c===exclude||c.wreck)continue
  if(c.loose||c.police||c.tow||c===ctx.driving)add(c.x,c.z,Math.max(c.bounds.w,c.bounds.d*.55)+.35)
 }
 for(const u of ctx.towTrucks){
  if(u.car===exclude)continue
  add(u.car.x,u.car.z,1.55)
  const co=Math.cos(u.car.angle),si=Math.sin(u.car.angle)
  add(u.car.x+si*7.2,u.car.z+co*7.2,1.45)
 }
 return out
}
function findPath(grid,x0,z0,x1,z1,r=.45,skip=null,dyn=null){
 if(navBudget<=0)return null
 navBudget--
 const need=grid===navCar?Math.max(0,r-1.9+.75):0
 const ok=(i,j)=>{
  if(!navFree(grid,i,j))return false
  const k=i+j*NAV_N
  if(need>0&&navDist[k]<need)return false
  if(dyn){const cx=NAV_MIN+i+.5,cz=NAV_MIN+j+.5;for(const d of dyn){const dx=cx-d.x,dz=cz-d.z,rr=d.r+.8;if(dx*dx+dz*dz<rr*rr)return false}}
  return true
 }
 const nearest=(x,z)=>{
  const i=Math.floor(x-NAV_MIN),j=Math.floor(z-NAV_MIN)
  if(ok(i,j))return i+j*NAV_N
  for(let rr=1;rr<=16;rr++){
   let best=-1,bd=1e9
   for(let dj=-rr;dj<=rr;dj++)for(let di=-rr;di<=rr;di++){
    if(Math.max(Math.abs(di),Math.abs(dj))!==rr)continue
    const a=i+di,b=j+dj
    if(!ok(a,b))continue
    const d=di*di+dj*dj
    if(d<bd){bd=d;best=a+b*NAV_N}
   }
   if(best>=0)return best
  }
  return -1
 }
 const start=nearest(x0,z0),goal=nearest(x1,z1)
 if(start<0||goal<0)return null
 if(start===goal)return [[x1,z1]]
 navRun++
 const N=NAV_N,gi=goal%N,gj=(goal/N)|0
 let heapN=0
 const push=(idx,f)=>{let k=heapN++;while(k>0){const p=(k-1)>>1;if(navHeapF[p]<=f)break;navHeapI[k]=navHeapI[p];navHeapF[k]=navHeapF[p];k=p}navHeapI[k]=idx;navHeapF[k]=f}
 const pop=()=>{const top=navHeapI[0],tf=navHeapF[0];const li=navHeapI[--heapN],lf=navHeapF[heapN];let k=0;while(true){let c=k*2+1;if(c>=heapN)break;if(c+1<heapN&&navHeapF[c+1]<navHeapF[c])c++;if(navHeapF[c]>=lf)break;navHeapI[k]=navHeapI[c];navHeapF[k]=navHeapF[c];k=c}navHeapI[k]=li;navHeapF[k]=lf;return [top,tf]}
 const h=idx=>{const i=idx%N,j=(idx/N)|0,dx=Math.abs(i-gi),dz=Math.abs(j-gj);return Math.max(dx,dz)+.4142*Math.min(dx,dz)}
 navStamp[start]=navRun;navG[start]=0;navCame[start]=-1;push(start,h(start))
 let found=false,exp=0
 while(heapN>0&&exp<14000){
  const [cur]=pop()
  if(navClosed[cur]===navRun)continue
  navClosed[cur]=navRun;exp++
  if(cur===goal){found=true;break}
  const ci=cur%N,cj=(cur/N)|0,cg=navG[cur]
  for(let dj=-1;dj<=1;dj++)for(let di=-1;di<=1;di++){
   if(!di&&!dj)continue
   const ni=ci+di,nj=cj+dj
   if(!ok(ni,nj))continue
   if(di&&dj&&(!ok(ci+di,cj)||!ok(ci,cj+dj)))continue
   const nb=ni+nj*N
   if(navClosed[nb]===navRun)continue
   const ng=cg+(di&&dj?1.4142:1)
   if(navStamp[nb]!==navRun||ng<navG[nb]){navStamp[nb]=navRun;navG[nb]=ng;navCame[nb]=cur;push(nb,ng+h(nb))}
  }
 }
 if(!found)return null
 const cells=[]
 for(let c=goal;c>=0;c=navCame[c]){cells.push([NAV_MIN+(c%N)+.5,NAV_MIN+((c/N)|0)+.5]);if(c===start)break}
 cells.reverse()
 const pts=[]
 let ax=x0,az=z0,k=0
 while(k<cells.length){
  let far=k
  for(let t=Math.min(cells.length-1,k+24);t>k;t--){
   if(navLineClear(ax,az,cells[t][0],cells[t][1],r,skip)){far=t;break}
  }
  ax=cells[far][0];az=cells[far][1];pts.push([ax,az]);k=far+1
 }
 if(navLineClear(ax,az,x1,z1,r,skip))pts.push([x1,z1])
 return pts
}
rebuildNav()
  Object.defineProperties(ctx, {
    "NAV_MIN": { configurable: true, enumerable: true, get: () => NAV_MIN, set: v => { NAV_MIN = v } },
    "NAV_N": { configurable: true, enumerable: true, get: () => NAV_N, set: v => { NAV_N = v } },
    "blocked": { configurable: true, enumerable: true, get: () => blocked, set: v => { blocked = v } },
    "clearPath": { configurable: true, enumerable: true, get: () => clearPath, set: v => { clearPath = v } },
    "colliderPush": { configurable: true, enumerable: true, get: () => colliderPush, set: v => { colliderPush = v } },
    "findPath": { configurable: true, enumerable: true, get: () => findPath, set: v => { findPath = v } },
    "markNavDirty": { configurable: true, enumerable: true, get: () => markNavDirty, set: v => { markNavDirty = v } },
    "move": { configurable: true, enumerable: true, get: () => move, set: v => { move = v } },
    "navBudget": { configurable: true, enumerable: true, get: () => navBudget, set: v => { navBudget = v } },
    "navCame": { configurable: true, enumerable: true, get: () => navCame, set: v => { navCame = v } },
    "navCar": { configurable: true, enumerable: true, get: () => navCar, set: v => { navCar = v } },
    "navClosed": { configurable: true, enumerable: true, get: () => navClosed, set: v => { navClosed = v } },
    "navDirty": { configurable: true, enumerable: true, get: () => navDirty, set: v => { navDirty = v } },
    "navDist": { configurable: true, enumerable: true, get: () => navDist, set: v => { navDist = v } },
    "navDyn": { configurable: true, enumerable: true, get: () => navDyn, set: v => { navDyn = v } },
    "navFoot": { configurable: true, enumerable: true, get: () => navFoot, set: v => { navFoot = v } },
    "navFree": { configurable: true, enumerable: true, get: () => navFree, set: v => { navFree = v } },
    "navG": { configurable: true, enumerable: true, get: () => navG, set: v => { navG = v } },
    "navHeapF": { configurable: true, enumerable: true, get: () => navHeapF, set: v => { navHeapF = v } },
    "navHeapI": { configurable: true, enumerable: true, get: () => navHeapI, set: v => { navHeapI = v } },
    "navLineClear": { configurable: true, enumerable: true, get: () => navLineClear, set: v => { navLineClear = v } },
    "navNearest": { configurable: true, enumerable: true, get: () => navNearest, set: v => { navNearest = v } },
    "navRebuildT": { configurable: true, enumerable: true, get: () => navRebuildT, set: v => { navRebuildT = v } },
    "navRun": { configurable: true, enumerable: true, get: () => navRun, set: v => { navRun = v } },
    "navStamp": { configurable: true, enumerable: true, get: () => navStamp, set: v => { navStamp = v } },
    "playerHeight": { configurable: true, enumerable: true, get: () => playerHeight, set: v => { playerHeight = v } },
    "rayHit": { configurable: true, enumerable: true, get: () => rayHit, set: v => { rayHit = v } },
    "rebuildNav": { configurable: true, enumerable: true, get: () => rebuildNav, set: v => { rebuildNav = v } },
    "separate": { configurable: true, enumerable: true, get: () => separate, set: v => { separate = v } },
  })
}
