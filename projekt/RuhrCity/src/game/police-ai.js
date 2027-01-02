// police-ai: aus dem frueheren Monolith extrahiert. Spielzustand kommt ueber ctx.
import { clamp, PI, group, scene, box, T, mesh, cube } from '../render/core.js'
import { rnd } from '../core/rng.js'

export function install(ctx) {

function policeDriveTo(u,dt,tx,tz,stopDist,rad=1.9){
 if(ctx.TRAFFIC&&ctx.TRAFFIC.nodes.length)return ctx.trafficDriveTo(u,dt,tx,tz,stopDist,rad)
 return ctx.policeDriveToGrid(u,dt,tx,tz,stopDist,rad)
}
// --- Wahrscheinlichkeitssuche: Bewegungsmodell, Richtungshinweise und negative Hinweise ---
// 64x64-Raster (ca. 4,7 m pro Zelle). Gesperrte Gebaeude bleiben aussen vor, damit sich
// Wahrscheinlichkeit nur ueber Strassen, Wege und Durchgaenge ausbreitet.
const PS_N=64,PS_MIN=-151,PS_CELL=302/PS_N,PS_LEN=PS_N*PS_N
const PS_HEAT=['rgba(255,45,58,.11)','rgba(255,45,58,.19)','rgba(255,45,58,.28)','rgba(255,45,58,.37)','rgba(255,45,58,.47)','rgba(255,45,58,.60)']
let psWalk=null
function psBuildWalk(){
 psWalk=new Uint8Array(PS_LEN)
 for(let j=0;j<PS_N;j++)for(let i=0;i<PS_N;i++){
  const x=PS_MIN+(i+.5)*PS_CELL,z=PS_MIN+(j+.5)*PS_CELL
  if(Math.abs(x)>ctx.WORLD_LIM-3||Math.abs(z)>ctx.WORLD_LIM-3)continue
  let free=0
  for(const [ox,oz] of [[0,0],[-1.4,0],[1.4,0],[0,-1.4],[0,1.4]]){
   const cx=clamp(Math.floor(x+ox+151),0,ctx.NAV_N-1),cz=clamp(Math.floor(z+oz+151),0,ctx.NAV_N-1)
   if(!ctx.navFoot[cx+cz*ctx.NAV_N])free++
  }
  if(free>=2)psWalk[i+j*PS_N]=1
 }
}
function psCellI(x){return clamp(Math.floor((x-PS_MIN)/PS_CELL),0,PS_N-1)}
function psCellX(i){return PS_MIN+(i+.5)*PS_CELL}
function psCreateField(){
 return {p:new Float32Array(PS_LEN),cleared:new Uint8Array(PS_LEN),_diff:null,_bins:new Float32Array(48),origin:{x:0,z:0,t:ctx.time},heading:{x:0,z:0},hasDir:false,
  vehicle:false,epoch:0,revision:0,lastT:ctx.time,lastReset:ctx.time,seen:false,sightAt:-99,
  buckets:[0,1,2,3,4,5].map(()=>[]),heatThr:0,massRadius:24,peakX:0,peakZ:0,peak:0,total:0,clearedCells:0,drawnCells:0}
}
function psNearestWalk(i,j){
 for(let r=0;r<8;r++){
  for(let dj=-r;dj<=r;dj++)for(let di=-r;di<=r;di++){
   if(Math.max(Math.abs(di),Math.abs(dj))!==r)continue
   const a=i+di,b=j+dj
   if(a>=0&&b>=0&&a<PS_N&&b<PS_N&&psWalk[a+b*PS_N])return a+b*PS_N
  }
 }
 return -1
}
function psNormalize(f){
 const p=f.p;let sum=0
 for(let k=0;k<PS_LEN;k++)sum+=p[k]
 if(sum<=1e-9)return false
 if(Math.abs(sum-1)>1e-6){const inv=1/sum;for(let k=0;k<PS_LEN;k++)if(p[k])p[k]*=inv}
 return true
}
function psUpdateStats(f){
 const p=f.p,ox=f.origin.x,oz=f.origin.z
 let sum=0,peak=0,peakK=-1
 for(let k=0;k<PS_LEN;k++){
  if(!psWalk[k])continue
  const q=p[k];if(q<=0)continue
  sum+=q
  if(q>peak){peak=q;peakK=k}
 }
 f.total=sum;f.peak=peak
 if(peakK>=0){const pi=peakK%PS_N,pj=(peakK/PS_N)|0;f.peakX=psCellX(pi);f.peakZ=psCellX(pj)}
 const bins=f._bins;bins.fill(0)
 for(let k=0;k<PS_LEN;k++){
  const q=p[k];if(q<=0)continue
  const i=k%PS_N,j=(k/PS_N)|0,x=psCellX(i)-ox,z=psCellX(j)-oz
  const bi=Math.min(47,Math.floor(Math.hypot(x,z)/5))
  bins[bi]+=q
 }
 let cum=0,rad=18
 for(let bi=0;bi<48;bi++){cum+=bins[bi];if(cum>=sum*.9){rad=(bi+.5)*5;break}}
 f.massRadius=clamp(rad,12,170)
 const cols=f.buckets
 for(let l=0;l<cols.length;l++)cols[l].length=0
 f.drawnCells=0
 if(sum>0&&peak>0){
  const thr=Math.max((1/PS_LEN)*.85,peak*.012)
  f.heatThr=thr
  const denom=Math.max(1e-9,Math.log(peak/thr+1e-9))
  for(let k=0;k<PS_LEN;k++){
   const q=p[k];if(q<thr||q<=0||!psWalk[k])continue
   const rel=Math.log(q/thr+1e-9)/denom
   const lv=Math.min(5,Math.max(0,Math.floor(rel*6)))
   cols[lv].push(k);f.drawnCells++
  }
 }else f.heatThr=0
}
function psAdvect(f,dx,dz){
 const p=f.p,N=PS_N,out=new Float32Array(PS_LEN),sx=dx/PS_CELL,sz=dz/PS_CELL
 for(let j=0;j<N;j++)for(let i=0;i<N;i++){
  const k=i+j*N;if(!psWalk[k]||(f.cleared&&f.cleared[k]))continue
  const fx=i-sx,fz=j-sz
  if(fx<-1||fz<-1||fx>N||fz>N)continue
  const i0=Math.floor(fx),j0=Math.floor(fz),tx=fx-i0,tz=fz-j0
  let s=0
  if(i0>=0&&j0>=0&&i0<N&&j0<N&&psWalk[i0+j0*N])s+=p[i0+j0*N]*(1-tx)*(1-tz)
  if(i0+1>=0&&j0>=0&&i0+1<N&&j0<N&&psWalk[i0+1+j0*N])s+=p[i0+1+j0*N]*tx*(1-tz)
  if(i0>=0&&j0+1>=0&&i0<N&&j0+1<N&&psWalk[i0+(j0+1)*N])s+=p[i0+(j0+1)*N]*(1-tx)*tz
  if(i0+1>=0&&j0+1>=0&&i0+1<N&&j0+1<N&&psWalk[i0+1+(j0+1)*N])s+=p[i0+1+(j0+1)*N]*tx*tz
  out[k]=s
 }
 f.p=out
}
function psDiffuseStep(f,alpha){
 const p=f.p,N=PS_N,out=f._diff||new Float32Array(PS_LEN),cl=f.cleared
 for(let j=0;j<N;j++)for(let i=0;i<N;i++){
  const k=i+j*N
  if(!psWalk[k]||(cl&&cl[k])){out[k]=0;continue}
  const c=p[k]
  const l=i>0&&psWalk[k-1]?(cl&&cl[k-1]?0:p[k-1]):c
  const r=i<N-1&&psWalk[k+1]?(cl&&cl[k+1]?0:p[k+1]):c
  const u=j>0&&psWalk[k-N]?(cl&&cl[k-N]?0:p[k-N]):c
  const d=j<N-1&&psWalk[k+N]?(cl&&cl[k+N]?0:p[k+N]):c
  out[k]=c+alpha*(l+r+u+d-4*c)
 }
 f._diff=p;f.p=out
}
function psAdvance(f,dt){
 dt=Math.max(.001,Math.min(dt,1.5))
 const age=Math.max(0,ctx.time-f.origin.t),age0=Math.max(0,age-dt)
 const k=f.k||1,D=(f.vehicle?14:10)*(.75+.25*k),v0=(f.vehicle?1.9:1.15)*k,tau=f.vehicle?28:34
 if(f.hasDir){
  const drift=v0*tau*(Math.exp(-age0/tau)-Math.exp(-age/tau))
  if(drift>.01)psAdvect(f,f.heading.x*drift,f.heading.z*drift)
 }
 let rem=dt
 while(rem>.0001){
  const h=Math.min(.2,rem);rem-=h
  psDiffuseStep(f,Math.min(.23,D*h/(PS_CELL*PS_CELL)))
 }
 psNormalize(f)
}
function probReset(ox,oz,dir,vehicle,opts,cs){
 cs=cs||ctx.policeCase
 if(!psWalk)psBuildWalk()
 let f=cs.field
 if(!f)f=cs.field=psCreateField()
 const p=f.p;p.fill(0)
 if(!f.cleared)f.cleared=new Uint8Array(PS_LEN)
 const newEp=!!(opts&&opts.newEpoch)
 if(newEp){f.cleared.fill(0);f.clearedCells=0}
 let hx=0,hz=0,hasDir=false
 if(dir&&isFinite(dir.x)&&isFinite(dir.z)){
  const l=Math.hypot(dir.x,dir.z)
  if(l>.01){hx=dir.x/l;hz=dir.z/l;hasDir=true}
 }
 const seen=!!(opts&&opts.seen)
 const spd=clamp(+((opts&&opts.speed)||(dir&&dir.speed)||0),0,40)
 const k=vehicle?clamp(spd/13,.65,2.2):clamp(spd/4.2,.65,1.8)
 const sigma=(vehicle?8.5:7)*(.8+.2*k),cone=(vehicle?42:20)*k,coneW=hasDir?Math.min(.62,.42+.08*k):0
 let sum=0
 for(let j=0;j<PS_N;j++)for(let i=0;i<PS_N;i++){
  const k=i+j*PS_N;if(!psWalk[k])continue
  const dx=psCellX(i)-ox,dz=psCellX(j)-oz,d2=dx*dx+dz*dz
  if(d2>92*92)continue
  let v=Math.exp(-d2/(2*sigma*sigma))
  if(hasDir){
   const along=dx*hx+dz*hz,perp=-dx*hz+dz*hx
   if(along>0){
    const cd=Math.exp(-(along*along/(2*cone*cone)+perp*perp/(2*(sigma*1.05)*(sigma*1.05))))
    v=(1-coneW)*v+coneW*1.25*cd
   }else v*=(1-coneW)
  }
  if(v>1e-5){
   if(f.cleared[k]){
    if(seen&&!newEp){f.cleared[k]=0;f.clearedCells=Math.max(0,(f.clearedCells||0)-1)}
    else continue
   }
   p[k]=v;sum+=v
  }
 }
 if(sum<=0){
  const k=psNearestWalk(psCellI(ox),psCellI(oz))
  if(k>=0)p[k]=1
 }
 psNormalize(f)
 f.origin.x=ox;f.origin.z=oz;f.origin.t=ctx.time;f.origin.dt=ctx.time
 f.heading.x=hx;f.heading.z=hz;f.hasDir=hasDir
 f.vehicle=!!vehicle;f.speed=spd;f.k=k
 if(seen){f.seen=true;f.sightAt=ctx.time}else{f.seen=false}
 f.lastT=ctx.time;f.lastReset=ctx.time
 if(newEp){
  f.epoch++
  cs.searched=new Set();cs.searchedInfo=new Map()
  cs.planDirty=true
 }
 f.revision++
 psUpdateStats(f)
 return f
}
function psGridLOS(i0,j0,i1,j1){
 let dx=Math.abs(i1-i0),dz=Math.abs(j1-j0),sx=i0<i1?1:-1,sz=j0<j1?1:-1,err=dx-dz,x=i0,z=j0
 while(true){
  if((x!==i0||z!==j0)&&!psWalk[x+z*PS_N])return false
  if(x===i1&&z===j1)return true
  const e2=err*2
  if(e2>-dz){err-=dz;x+=sx}
  if(e2<dx){err+=dx;z+=sz}
 }
}
function probClearCircle(x,z,r,requireLOS,cs){
 cs=cs||ctx.policeCase
 const f=cs.field
 if(!f||!psWalk)return 0
 const p=f.p,cl=f.cleared||(f.cleared=new Uint8Array(PS_LEN))
 const i0=Math.max(0,psCellI(x-r)),i1=Math.min(PS_N-1,psCellI(x+r)),j0=Math.max(0,psCellI(z-r)),j1=Math.min(PS_N-1,psCellI(z+r))
 const si=psCellI(x),sj=psCellI(z),r2=r*r
 let removed=0,maskNew=0
 for(let j=j0;j<=j1;j++)for(let i=i0;i<=i1;i++){
  const k=i+j*PS_N
  if(!psWalk[k])continue
  const dx=psCellX(i)-x,dz=psCellX(j)-z
  if(dx*dx+dz*dz>r2)continue
  if(requireLOS&&!psGridLOS(si,sj,i,j))continue
  if(!cl[k]){cl[k]=1;maskNew++}
  const q=p[k];if(q>0){removed+=q;p[k]=0}
 }
 if(maskNew>0)f.clearedCells=(f.clearedCells||0)+maskNew
 if(removed>0){
  f.seen=false
  if(!psNormalize(f)){
   psSeedAfterClear(f)
   psUpdateStats(f)
   return removed
  }
  f.revision++
  psUpdateStats(f)
 }else if(maskNew>0){
  f.revision++
  psUpdateStats(f)
 }
 return removed
}
function psSeedAfterClear(f){
 const p=f.p,cl=f.cleared||(f.cleared=new Uint8Array(PS_LEN))
 p.fill(0)
 const ox=f.origin.x,oz=f.origin.z
 let fk=-1,fd=1e18
 for(let k=0;k<PS_LEN;k++)if(psWalk[k]&&!cl[k]){
  const dx=psCellX(k%PS_N)-ox,dz=psCellX((k/PS_N)|0)-oz,d=dx*dx+dz*dz
  if(d<fd){fd=d;fk=k}
 }
 if(fk<0){cl.fill(0);f.clearedCells=0;fk=psNearestWalk(psCellI(ox),psCellI(oz));if(fk<0)fk=0}
 const fi=fk%PS_N,fj=(fk/PS_N)|0,fcx=psCellX(fi),fcz=psCellX(fj)
 let sum=0
 for(let j=Math.max(0,fj-4);j<=Math.min(PS_N-1,fj+4);j++)for(let i=Math.max(0,fi-4);i<=Math.min(PS_N-1,fi+4);i++){
  const k=i+j*PS_N;if(!psWalk[k]||cl[k])continue
  const dx=psCellX(i)-fcx,dz=psCellX(j)-fcz,v=Math.exp(-(dx*dx+dz*dz)/18)
  if(v>1e-4){p[k]=v;sum+=v}
 }
 if(sum<=0){cl.fill(0);f.clearedCells=0;const k0=psNearestWalk(psCellI(ox),psCellI(oz));if(k0>=0)p[k0]=1}
 psNormalize(f)
 f.seen=false;f.revision++;f.lastT=ctx.time
 psUpdateStats(f)
}
function psScoreAt(x,z,r,f){
 let sum=0
 const r2=r*r
 const i0=Math.max(0,psCellI(x-r)),i1=Math.min(PS_N-1,psCellI(x+r)),j0=Math.max(0,psCellI(z-r)),j1=Math.min(PS_N-1,psCellI(z+r))
 for(let j=j0;j<=j1;j++)for(let i=i0;i<=i1;i++){
  const k=i+j*PS_N;if(!psWalk[k])continue
  const q=f.p[k];if(q<=0)continue
  const dx=psCellX(i)-x,dz=psCellX(j)-z
  if(dx*dx+dz*dz<=r2)sum+=q
 }
 return sum
}
function probPoliceScan(cs){
 cs=cs||ctx.policeCase
 const f=cs.field
 if(!f||!cs.lastKnown||cs.seen)return false
 let removed=0
 for(const u of ctx.policeUnits){
  const c=u.car;if(!c||c.disabled||u.mode==='return'||u.patrol||u.reserve)continue
  if(ctx.policeCaseOfUnit(u)!==cs)continue
  if(u.inspect>0)continue
  removed+=probClearCircle(c.x,c.z,u.mode==='car'?12.5:10,true,cs)
 }
 for(const o of ctx.cops){
  if(o.copState!=='foot'||o.down||o.dead||o.copFight)continue
  const ocs=o.unit&&o.unit.focusCase?o.unit.focusCase:ctx.policeCase
  if(ocs!==cs)continue
  const q=o.body.position
  removed+=probClearCircle(q.x,q.z,8.5,true,cs)
 }
 return removed>1e-5
}

function probSearchTick(dt,cs){
 cs=cs||ctx.policeCase
 if(!ctx.policeMode)return
 if(cs===ctx.policeCase){if(ctx.wanted<=0&&!cs.missing)return}else if(!(cs.wanted>0||cs.missing))return
 let f=cs.field
 if(!f){
  const lk=cs.lastKnown;if(!lk)return
  const dir=cs===ctx.policeCase?playerMotionDir():(cs.flight||null)
  f=probReset(lk.x,lk.z,dir,!!(cs.flight&&cs.flight.vehicle),{seen:!!cs.seen,newEpoch:true,speed:(cs.flight&&cs.flight.speed)||0},cs)
  if(!f)return
 }
 if(cs.seen)return
 if(f.seen){f.seen=false;f.lastT=ctx.time;cs.planDirty=true}
 const el=ctx.time-f.lastT
 if(el>=.18){
  f.lastT=ctx.time
  psAdvance(f,Math.min(.8,el))
  f.revision++
  psUpdateStats(f)
 }
 cs.scanT=(cs.scanT||0)-dt
 if(cs.scanT<=0){
  cs.scanT=.42
  if(probPoliceScan(cs))cs.planDirty=true
 }
}

// --- Bewegungsrichtung des Spielers fuer sofortige Richtungshinweise ---
let playerTrack=null,playerDirCache={x:0,z:-1,t:-99,vehicle:false,source:'facing',speed:0}
const playerVel={x:0,z:0,s:0,t:-99}
let pvTrack={x:0,z:0,t:-99}
function playerVelocity(force){
 if(!force&&ctx.time-playerVel.t<.05)return playerVel
 let vx=0,vz=0,s=0
 if(ctx.driving){
  vx=ctx.driving.vx||0;vz=ctx.driving.vz||0;s=Math.hypot(vx,vz)
  if(s>42){vx=0;vz=0;s=0}
 }else{
  const dt=ctx.time-pvTrack.t
  if(dt>.05&&dt<1.2){vx=(ctx.p.x-pvTrack.x)/dt;vz=(ctx.p.z-pvTrack.z)/dt;s=Math.hypot(vx,vz);if(s>8.5){vx=0;vz=0;s=0}}
 }
 pvTrack.x=ctx.p.x;pvTrack.z=ctx.p.z;pvTrack.t=ctx.time
 playerVel.x=vx;playerVel.z=vz;playerVel.s=Math.min(40,s);playerVel.t=ctx.time
 return playerVel
}
function samplePlayerDir(){
 if(!playerTrack)playerTrack={x:ctx.p.x,z:ctx.p.z,t:ctx.time}
 const dt=ctx.time-playerTrack.t
 let dx=0,dz=0,vehicle=false,source='facing'
 if(ctx.driving){
  vehicle=!(ctx.driving.police||ctx.driving.tow)
  const sp=Math.hypot(ctx.driving.vx||0,ctx.driving.vz||0)
  if(sp>1.1){dx=ctx.driving.vx/sp;dz=ctx.driving.vz/sp;source='vehicle'}
  else{dx=-Math.sin(ctx.driving.angle);dz=-Math.cos(ctx.driving.angle)}
 }else{
  const mx=ctx.p.x-playerTrack.x,mz=ctx.p.z-playerTrack.z,md=Math.hypot(mx,mz)
  if(dt>.03&&md>.10){dx=mx/md;dz=mz/md;source='motion'}
  else{dx=-Math.sin(ctx.yaw);dz=-Math.cos(ctx.yaw)}
 }
 playerTrack.x=ctx.p.x;playerTrack.z=ctx.p.z;playerTrack.t=ctx.time
 playerDirCache={x:dx,z:dz,t:ctx.time,vehicle,source,speed:playerVelocity().s}
 return playerDirCache
}
function playerMotionDir(){
 if(!playerDirCache||ctx.time-playerDirCache.t>1.5){
  return {x:-Math.sin(ctx.yaw),z:-Math.cos(ctx.yaw),t:ctx.time,vehicle:!!(ctx.driving&&!ctx.driving.police&&!ctx.driving.tow),source:'facing',speed:playerVelocity().s}
 }
 return playerDirCache
}
function policeInterceptTarget(role,ux,uz){
 const pv=playerVelocity(),spd=pv.s
 const dU=Math.hypot((ux===undefined?ctx.p.x:ux)-ctx.p.x,(uz===undefined?ctx.p.z:uz)-ctx.p.z)
 const uSpd=spd>10?16:12
 const lead=clamp(dU/uSpd,.35,spd>10?4.2:2.4)
 const hd=spd>.5?Math.atan2(pv.z,pv.x):-Math.PI/2
 let tx=ctx.p.x+pv.x*lead,tz=ctx.p.z+pv.z*lead
 if(role){
  const side=clamp(spd*.9+6,8,24)
  const a=hd+((role%2)?1:-1)*1.15
  tx+=Math.cos(a)*side;tz+=Math.sin(a)*side
 }
 return {x:clamp(tx,-ctx.WORLD_LIM+4,ctx.WORLD_LIM-4),z:clamp(tz,-ctx.WORLD_LIM+4,ctx.WORLD_LIM-4),lead}
}
function policeSearchRadius(cs){
 cs=cs||ctx.policeCase
 const f=cs.field
 if(f&&f.total>0)return clamp(f.massRadius,18,170)
 const lk=cs.lastKnown
 const want=cs===ctx.policeCase?ctx.wanted:(cs.wanted||1)
 const since=lk?Math.max(0,ctx.time-lk.t):0
 return clamp(24+want*6+since*1.6,24,95)
}
function buildSearchPlan(oldPlan,newEpoch,cs){
 cs=cs||ctx.policeCase
 if(!psWalk)psBuildWalk()
 let f=cs.field
 if(!f){const lk=cs.lastKnown||{x:ctx.STATION.x,z:ctx.STATION.z};f=probReset(lk.x,lk.z,null,false,{seen:false,newEpoch:true,speed:0},cs)}
 const lk=f.origin?{x:f.origin.x,z:f.origin.z}:cs.lastKnown||{x:ctx.STATION.x,z:ctx.STATION.z}
 const origin={x:lk.x,z:lk.z}
 const fa=f.hasDir?Math.atan2(f.heading.z,f.heading.x):(cs.flight&&ctx.time-cs.flight.t<14?Math.atan2(cs.flight.z,cs.flight.x):0)
 const R=policeSearchRadius(cs)
 const searched=cs.searched||(cs.searched=new Set())
 if(!cs.searchedInfo)cs.searchedInfo=new Map()
 const info=cs.searchedInfo
 const activeOwners=new Set()
 for(const u of ctx.policeUnits)if(ctx.policeCaseOfUnit(u)===cs)activeOwners.add(u)
 for(const o of ctx.cops)if(o.copState==='foot'&&((o.unit&&o.unit.focusCase)||ctx.policeCase)===cs)activeOwners.add(o)
 const ownerByKey=new Map()
 if(oldPlan&&!newEpoch&&oldPlan.epoch===f.epoch)for(const c of oldPlan.cells||[]){
  if(c.owner&&!c.checked&&activeOwners.has(c.owner)&&c.owner.searchCellId===c.key)ownerByKey.set(c.key,c.owner)
 }
 const cand=[]
 const isCleared=(x,z)=>{if(!f.cleared)return false;const i=psCellI(x),j=psCellI(z);return i>=0&&i<PS_N&&j>=0&&j<PS_N&&!!f.cleared[i+j*PS_N]}
 const addCand=(key,kind,x,z,radius,extra)=>{
  if(searched.has(key)||isCleared(x,z))return
  const prob=psScoreAt(x,z,radius,f)
  if(prob<=1e-6)return
  cand.push(Object.assign({key,id:key,kind,x,z,radius,node:-1,owner:null,checked:false,prob},extra||{}))
 }
 const nodes=(ctx.TRAFFIC&&ctx.TRAFFIC.nodes)||[]
 for(const n of nodes)addCand('r'+n.i,'road',n.x,n.z,14,{node:n.i})
 for(const n of nodes)for(const e of n.edges||[]){
  const m=e.to
  if(!m||n.i>=m.i)continue
  addCand('e'+n.i+'-'+m.i,'road',(n.x+m.x)/2,(n.z+m.z)/2,13,{node:-1})
 }
 if(typeof ctx.shops!=='undefined'&&ctx.shops&&ctx.shops.length)for(const b of ctx.shops){
  let sx=b.X,sz=b.Z
  const dr=b.doors&&b.doors[0]
  if(dr){sx=clamp(dr.x+dr.nx*1.7,-ctx.WORLD_LIM+4,ctx.WORLD_LIM-4);sz=clamp(dr.z+dr.nz*1.7,-ctx.WORLD_LIM+4,ctx.WORLD_LIM-4)}
  addCand('f'+b.id,'foot',sx,sz,9,{shop:b,node:-1})
 }
 cand.sort((a,b)=>b.prob-a.prob)
 const active=[]
 let roadN=0,footN=0
 for(const c of cand){
  if(c.prob<=1e-6)continue
  if(c.kind==='road'){if(roadN>=72)continue;roadN++}
  else{if(footN>=40)continue;footN++}
  active.push(c)
  if(roadN>=72&&footN>=40)break
 }
 // Zusaetzliche Gitterzellen fuer die wahrscheinlichsten freien Bereiche (Park, Hof, Gasse).
 const gridC=[]
 for(let j=0;j<PS_N;j++)for(let i=0;i<PS_N;i++){
  const k=i+j*PS_N;if(!psWalk[k])continue
  const q=f.p[k];if(q>1e-6)gridC.push([q,i,j])
 }
 gridC.sort((a,b)=>b[0]-a[0])
 let gN=0
 for(const [,i,j] of gridC){
  if(gN>=20)break
  const key='g'+i+','+j
  if(searched.has(key))continue
  const x=psCellX(i),z=psCellX(j)
  if(active.some(c=>Math.hypot(c.x-x,c.z-z)<11))continue
  const prob=psScoreAt(x,z,9,f)
  if(prob<=1e-6)continue
  active.push({key,id:key,kind:'foot',x,z,radius:9,node:-1,owner:null,checked:false,prob,grid:true})
  gN++
 }
 for(const [key,owner] of ownerByKey){
  let c=active.find(q=>q.key===key)
  if(!c){
   const oc=(oldPlan.cells||[]).find(q=>q.key===key&&!q.checked)
   if(oc&&!searched.has(key)&&!isCleared(oc.x,oc.z)){c=Object.assign({},oc,{owner:null,checked:false});c.prob=psScoreAt(c.x,c.z,c.radius||10,f);if(c.prob>1e-6)active.push(c);else c=null}
  }
  if(c)c.owner=owner
 }
 const norm=a=>Math.atan2(Math.sin(a),Math.cos(a))
 for(const c of active){
  const dx=c.x-origin.x,dz=c.z-origin.z,dist=Math.hypot(dx,dz)
  const ang=Math.atan2(dz,dx)-fa
  c.dist=dist
  c.ring=dist<28?'in':dist<65?'mid':'out'
  c.sector=((Math.round(ang/(PI/4))%8)+8)%8
  c.ang=ang
 }
 active.sort((a,b)=>b.prob-a.prob)
 let cordon=[],cordonRole=-1,cordonTaken=false
 if(oldPlan&&!newEpoch&&oldPlan.epoch===f.epoch&&oldPlan.cordon&&oldPlan.cordon.length){
  cordon=oldPlan.cordon.map(q=>({x:q.x,z:q.z,node:q.node}))
  cordonRole=oldPlan.cordonRole
  cordonTaken=!!oldPlan.cordonTaken||ctx.policeUnits.some(u=>u.cordon&&ctx.policeCaseOfUnit(u)===cs)||ctx.cops.some(o=>o.cordon&&((o.unit&&o.unit.focusCase)||ctx.policeCase)===cs)
 }else if((ctx.wanted>=2||ctx.policeUnits.length>=2||cs.missing)&&nodes.length){
  const cands=[]
  const proj=clamp((f.speed||0)*(f.vehicle?3.2:2),0,110)
  const hx=f.hasDir?f.heading.x:Math.cos(fa),hz=f.hasDir?f.heading.z:Math.sin(fa)
  const cx=origin.x+hx*proj,cz=origin.z+hz*proj
  for(const n of nodes){
   const dx=n.x-cx,dz=n.z-cz,dc=Math.hypot(dx,dz),d0=Math.hypot(n.x-origin.x,n.z-origin.z)
   if(dc<R*.35||dc>R*1.25||d0<R*.35||d0>R*2.2+proj||Math.abs(n.x)>ctx.WORLD_LIM-6||Math.abs(n.z)>ctx.WORLD_LIM-6)continue
   const da=Math.abs(norm(Math.atan2(dz,dx)-fa))
   if(da>PI*.55)continue
   cands.push({x:n.x,z:n.z,node:n.i,dc,da})
  }
  cands.sort((a,b)=>a.da-b.da||a.dc-b.dc)
  for(const c of cands){
   if(cordon.length>=3)break
   if(cordon.some(q=>Math.hypot(q.x-c.x,q.z-c.z)<18))continue
   cordon.push({x:c.x,z:c.z,node:c.node})
  }
  let mr=-1
  for(const u of ctx.policeUnits)if(u.car&&!u.car.disabled&&u.mode==='car'&&!u.reserve&&ctx.policeCaseOfUnit(u)===cs&&u.officers.some(o=>!o.down&&!o.dead))mr=Math.max(mr,u.role||0)
  cordonRole=mr;cordonTaken=false
 }
 const list=active.slice()
 for(const [key,ci] of info){
  if(list.some(c=>c.key===key))continue
  list.push(Object.assign({owner:null,prob:0,checked:true},ci))
 }
 list.forEach((c,i)=>c.prio=i)
 const plan={lk:{x:origin.x,z:origin.z,t:ctx.time},origin,epoch:f.epoch,R,fa,wave:cs.searchWave||0,cells:list,cordon,cordonRole,cordonTaken,t:ctx.time,builtT:ctx.time,activeCount:active.length}
 return plan
}
function getSearchPlan(cs){
 cs=cs||ctx.policeCase
 if(!cs.lastKnown)return null
 let f=cs.field
 if(!f){f=probReset(cs.lastKnown.x,cs.lastKnown.z,cs===ctx.policeCase?playerMotionDir():(cs.flight||null),!!(cs.flight&&cs.flight.vehicle),{seen:!!cs.seen,newEpoch:true,speed:(cs.flight&&cs.flight.speed)||0},cs);if(!f)return null}
 let plan=cs.plan
 const csSeen=cs===ctx.policeCase?ctx.policeSeen:cs.seen
 if(csSeen&&plan&&plan.epoch===f.epoch)return plan
 const lk=cs.lastKnown
 const moved=!plan||!plan.origin||Math.hypot(lk.x-plan.origin.x,lk.z-plan.origin.z)>20
 const stale=!plan||plan.epoch!==f.epoch||moved||cs.planDirty||ctx.time-(plan.builtT||0)>2.5
 if(stale){
  const newEpoch=!plan||plan.epoch!==f.epoch||moved
  if(newEpoch){
   cs.searched=new Set();cs.searchedInfo=new Map();cs.searchWave=0
  }
  cs.planDirty=false
  plan=buildSearchPlan(plan,newEpoch,cs)
  cs.plan=plan
  if(newEpoch){
   for(const u of ctx.policeUnits)if(ctx.policeCaseOfUnit(u)===cs){u.searchPt=null;u.searchCellId=null;u.cordon=false;u.searchLk=null;u.searchStep=0;u._searchUsed=null;u.footDeployDone=false;u._policeRoute=null}
   for(const o of ctx.cops)if(o.copState==='foot'&&((o.unit&&o.unit.focusCase)||ctx.policeCase)===cs){o.searchPt=null;o.searchCellId=null;o.searchLk=null;o.searchStep=0;o._searchUsed=null}
  }
 }
 return plan
}

function planCellOf(id,cs){
 cs=cs||ctx.policeCase
 const plan=cs.plan
 if(!plan||!id||id==='cordon')return null
 for(const c of plan.cells||[])if(c.id===id||c.key===id)return c
 return null
}
function planCellDepleted(id,cs){
 const c=planCellOf(id,cs)
 return !!c&&!c.checked&&c.prob<1e-4
}
function pickPoliceSearchPoint(owner,slot,total,step,kind,cs){
 cs=cs||ctx.policeCase
 const oldPlan=cs.plan
 if(oldPlan&&owner.searchCellId&&owner.searchCellId!=='cordon'){
  const prev=oldPlan.cells.find(c=>c.id===owner.searchCellId)||oldPlan.cells.find(c=>c.key===owner.searchCellId)
  if(prev){
   if(prev.owner===owner&&!prev.checked){
    // Negative Evidenz nur, wenn die Einheit den Suchpunkt wirklich erreicht hat.
    const px=owner.car?owner.car.x:(owner.body&&owner.body.position?owner.body.position.x:prev.x)
    const pz=owner.car?owner.car.z:(owner.body&&owner.body.position?owner.body.position.z:prev.z)
    const near=Math.hypot(px-prev.x,pz-prev.z)<=Math.max(18,prev.radius+8)
    if(near){
     prev.checked=true;prev.owner=null
     const S=cs.searched||(cs.searched=new Set());S.add(prev.key)
     if(!cs.searchedInfo)cs.searchedInfo=new Map()
     cs.searchedInfo.set(prev.key,{id:prev.key,key:prev.key,kind:prev.kind,x:prev.x,z:prev.z,radius:prev.radius||12,ring:prev.ring,sector:prev.sector,node:prev.node,ang:prev.ang||0,checked:true,prob:0,owner:null})
     probClearCircle(prev.x,prev.z,prev.radius||12,true,cs)
     cs.planDirty=true
    }else prev.owner=null
   }else if(prev.owner===owner)prev.owner=null
  }
 }
 owner.searchCellId=null;owner.cordon=false
 const plan=getSearchPlan(cs)
 if(!plan){const ox=cs===ctx.policeCase?ctx.p.x:(cs.lastKnown?cs.lastKnown.x:ctx.p.x),oz=cs===ctx.policeCase?ctx.p.z:(cs.lastKnown?cs.lastKnown.z:ctx.p.z);return {x:ox,z:oz,node:-1,ring:'in',ang:0}}
 if(kind==='car'&&plan.cordon&&plan.cordon.length&&owner.role===plan.cordonRole&&!plan.cordonTaken){
  const cp=plan.cordon[(owner.role||0)%plan.cordon.length]
  plan.cordonTaken=true;owner.cordon=true;owner.searchCellId='cordon'
  return {x:cp.x,z:cp.z,node:cp.node,ring:'cordon',ang:0,cordon:true}
 }
 const ox=owner.car?owner.car.x:(owner.body?owner.body.position.x:(plan.origin?plan.origin.x:0))
 const oz=owner.car?owner.car.z:(owner.body?owner.body.position.z:(plan.origin?plan.origin.z:0))
 const isFoot=kind==='foot'
 const speed=isFoot?1.85:(owner.car&&owner.car.police&&ctx.policeCaseWanted(cs)>0?10.5:7.6)
 const others=plan.cells.filter(c=>c.owner&&c.owner!==owner&&!c.checked)
 const otherRoutes=[]
 for(const c of others){const o=c.owner,rr=o._policeRoute;if(rr&&rr.nodes)otherRoutes.push(rr)}
 const routeInfo=(c)=>{
  const dx=c.x-ox,dz=c.z-oz,straight=Math.hypot(dx,dz)
  let eta=straight*(isFoot?1.22:1.32)/speed,ids=null,dist=straight
  if(!isFoot&&owner.car&&ctx.TRAFFIC&&ctx.TRAFFIC.nodes.length){
   const nodes=ctx.trafficNodePath(ox,oz,c.x,c.z,owner.car.angle)
   if(nodes&&nodes.length){
    ids=nodes.map(n=>n.i);dist=0
    for(let i=0;i<nodes.length-1;i++)dist+=Math.hypot(nodes[i+1].x-nodes[i].x,nodes[i+1].z-nodes[i].z)
    dist+=Math.hypot(c.x-nodes[nodes.length-1].x,c.z-nodes[nodes.length-1].z)
    eta=dist/speed+1.2 // Ampel- und Abbiegezeit
   }else{eta=straight*1.45/speed}
  }else{
   // Fusswege grob entlang des Strassenrasters schaetzen.
   const nn0=ctx.nearestTrafficNode(ox,oz),nn1=ctx.nearestTrafficNode(c.x,c.z)
   ids=nn0&&nn1?[nn0.i,nn1.i]:null
   eta=(straight+Math.abs(ox-c.x)*.12+Math.abs(oz-c.z)*.12)*(isFoot?1.25:1.4)/speed
  }
  return {ids,eta:Math.max(.6,eta),dist}
 }
 const pick=(wantKind)=>{
  let all=plan.cells.filter(c=>!c.checked&&!c.owner&&c.kind===wantKind&&c.prob>0)
  if(!all.length)return null
  // Kein zweiter Suchender in unmittelbarer Naehe eines bereits vergebenen Ziels.
  if(others.length){
   const far=all.filter(c=>!others.some(o=>Math.hypot(o.x-c.x,o.z-c.z)<Math.max(9,Math.min(18,(o.radius||10)*.9))))
   if(far.length)all=far
  }
  // Vorauswahl nach Wahrscheinlichkeit und geschaetzter Fahrzeit, danach exakte Route.
  const pre=all.map(c=>{
   const dx=c.x-ox,dz=c.z-oz,st=Math.hypot(dx,dz)
   return {c,score:c.prob*Math.exp(-(st*1.3/speed)/70)}
  }).sort((a,b)=>b.score-a.score).slice(0,16)
  let best=null,bestScore=-1
  for(const {c} of pre){
   const info=routeInfo(c)
   let overlap=0,sharedStart=0
   if(info.ids&&info.ids.length){
    const set=new Set(info.ids)
    for(const rr of otherRoutes){
     if(!rr.nodes||!rr.nodes.length)continue
     let same=0
     for(const id of rr.nodes)if(set.has(id))same++
     if(same){
      overlap=Math.max(overlap,same/Math.max(1,Math.min(set.size,rr.nodes.length)))
      if(rr.nodes[0]===info.ids[0]&&same>=Math.min(3,info.ids.length))sharedStart=Math.max(sharedStart,1)
     }
    }
   }
   // Fahrzeit zaehlt: weit entfernte Ziele verlieren deutlich; gemeinsame Wege werden bestraft.
   const timeFactor=Math.exp(-info.eta/72)
   const score=c.prob*timeFactor*(1-.68*overlap)*(1-.35*sharedStart)*(wantKind==='foot'&&isFoot?1.14:1)
   if(score>bestScore){bestScore=score;best={c,info}}
  }
  if(best)owner._policePickInfo=best.info
  return best?best.c:null
 }
 let cell=null
 if(kind==='foot')cell=pick('foot')||pick('road')
 else cell=pick('road')||pick('foot')
 if(!cell)cell=plan.cells.find(c=>!c.checked&&!c.owner&&c.prob>0)||plan.cells.find(c=>!c.checked&&!c.owner)
 if(!cell){
  const f=cs.field
  let fx=(cs===ctx.policeCase?ctx.p.x:(cs.lastKnown?cs.lastKnown.x:0)),fz=(cs===ctx.policeCase?ctx.p.z:(cs.lastKnown?cs.lastKnown.z:0))
  if(f&&f.peak>0){fx=f.peakX;fz=f.peakZ}else if(plan.origin){fx=plan.origin.x;fz=plan.origin.z}
  const ang=((step||0)*2.399)+(owner.role||owner.searchSlot||0),R=policeSearchRadius(cs)
  const off=Math.min(20,Math.max(8,R*.3))
  return {x:clamp(fx+Math.cos(ang)*off,-ctx.WORLD_LIM+4,ctx.WORLD_LIM-4),z:clamp(fz+Math.sin(ang)*off,-ctx.WORLD_LIM+4,ctx.WORLD_LIM-4),node:-1,ring:'out',ang,fallback:true}
 }
 cell.owner=owner;owner.searchCellId=cell.id
 const ri=owner._policePickInfo||{ids:null,eta:Math.hypot(cell.x-ox,cell.z-oz)/(kind==='foot'?1.85:7.6),dist:Math.hypot(cell.x-ox,cell.z-oz)}
 owner._policeRoute={nodes:ri.ids||[],eta:ri.eta,dist:ri.dist,x:cell.x,z:cell.z,t:ctx.time,owner}
 return {x:cell.x,z:cell.z,node:cell.node,ring:cell.ring,ang:cell.ang||0,cell:cell.id,cellKind:cell.kind,cordon:false,prob:cell.prob,eta:ri.eta}
}
function policeZoneList(cases){
 const out=[]
 for(const cs of cases){const lk=cs.lastKnown;if(lk)out.push({x:lk.x,z:lk.z,R:policeSearchRadius(cs),cs})}
 return out
}
function policeIsOutsideZones(c,zones,margin){
 for(const z of zones)if(Math.hypot(c.x-z.x,c.z-z.z)<=z.R+margin)return false
 return true
}
function policePrepareReserves(reserveWant,zones){
 const reserveUnits=ctx.policeUnits.filter(u=>u.reserve&&u.car&&!u.car.disabled)
 for(let i=reserveUnits.length-1;i>=0&&reserveUnits.length>reserveWant;i--){
  const u=reserveUnits[i];u.reserve=false;u.patrol=false;u.reserveSlot=null;u.target=null;u.goalInfo=null;u.tp=null;u.goal=null;u.replan=true;reserveUnits.pop()
 }
 let need=reserveWant-reserveUnits.length
 if(need>0){
  const cands=ctx.policeUnits.filter(u=>!u.reserve&&u.car&&!u.car.disabled&&u.mode==='car'&&u.officers.some(o=>o.copState==='car'&&!o.down&&!o.dead)&&policeIsOutsideZones(u.car,zones,16))
  cands.sort((a,b)=>(b.patrol?1:0)-(a.patrol?1:0))
  for(const u of cands){
   if(need<=0)break
   u.reserve=true;u.patrol=true;u.reserveSlot=null;u.target=null;u.goalInfo=null;u.tp=null;u.goal=null;u.replan=true
   u.searchPt=null;u.searchCellId=null;u.cordon=false;u.searchLk=null;u.searchStep=0;u.focusCase=null;u.slowT=0;u.stuck=0;u.rev=0
   reserveUnits.push(u);need--
  }
 }
 const used=new Set()
 for(const u of reserveUnits){
  if(u.reserveSlot==null||used.has(u.reserveSlot)||u.reserveSlot<0||u.reserveSlot>=Math.max(1,reserveUnits.length)){
   let sl=0;while(used.has(sl))sl++
   u.reserveSlot=sl
  }
  used.add(u.reserveSlot)
 }
}
function pickReserveGoal(u,cases){
 const c=u.car
 const zones=policeZoneList(cases)
 if(!zones.length||!ctx.TRAFFIC)return ctx.npcPickGoal(u)
 let zc=zones[0],best=1e9
 for(const z of zones){const d=Math.hypot(c.x-z.x,c.z-z.z);if(d<best){best=d;zc=z}}
 const n=Math.max(2,ctx.policeUnits.filter(q=>q.reserve&&q.car&&!q.car.disabled).length)
 const slot=((u.reserveSlot??u.role??0)%n+n)%n
 const turn=u.reserveTurn||0
 const ang=slot*2*PI/n+(turn%2?PI/n:0)+.35
   const rad=zc.R+45
  let pick=null,bs=1e18
  const otherGoals=ctx.policeUnits.filter(q=>q!==u&&q.reserve&&q.target).map(q=>q.target)
  for(const nd of ctx.TRAFFIC.nodes){
   if(!nd.edges||!nd.edges.length||nd.hw<3)continue
   if(Math.abs(nd.x)>ctx.WORLD_LIM-8||Math.abs(nd.z)>ctx.WORLD_LIM-8)continue
   if(zones.some(z=>Math.hypot(nd.x-z.x,nd.z-z.z)<=z.R+24))continue
   const dx=nd.x-zc.x,dz=nd.z-zc.z,dc=Math.hypot(dx,dz)
   if(dc>zc.R+130||dc<zc.R+24)continue
  const da=Math.abs(Math.atan2(Math.sin(Math.atan2(dz,dx)-ang),Math.cos(Math.atan2(dz,dx)-ang)))
  let sc=Math.abs(dc-rad)*.3+da*55+Math.hypot(nd.x-c.x,nd.z-c.z)*.12
  if(Math.hypot(nd.x-c.x,nd.z-c.z)<12)sc+=50
  if(otherGoals.some(g=>Math.hypot(g.x-nd.x,g.z-nd.z)<26))sc+=90
  if(sc<bs){bs=sc;pick={x:nd.x,z:nd.z,node:nd.i}}
 }
 if(!pick){
  for(const minM of [8,2]){
   for(const nd of ctx.TRAFFIC.nodes){
    if(!nd.edges||!nd.edges.length||nd.hw<3)continue
    if(Math.abs(nd.x)>ctx.WORLD_LIM-8||Math.abs(nd.z)>ctx.WORLD_LIM-8)continue
    if(zones.some(z=>Math.hypot(nd.x-z.x,nd.z-z.z)<=z.R+minM))continue
    const dd=Math.hypot(nd.x-c.x,nd.z-c.z);if(dd<10)continue
    if(dd<bs){bs=dd;pick={x:nd.x,z:nd.z,node:nd.i}}
   }
   if(pick)break
  }
 }
 if(!pick)return ctx.npcPickGoal(u)
 u.target={x:pick.x,z:pick.z,node:pick.node,name:'Außenposten',kind:'reserve',poi:null};u.goalInfo=u.target;u.poiName='Außenposten';u.lastPoi=null;u.node=pick.node
 u.tp=null;u.goal=null;u.tpI=0;u.pathT=0;u.replan=true;u.fixedTp=null;u.fixedIdx=0;u.custom=false;u.speedCap=0;u.startT=ctx.time;u.age=0;u.stuck=0;u.rev=0;u.arrived=false;u.dwell=0
 return true
}
function policeRelocateReserve(u,zones){
 const c=u&&u.car;if(!c||!ctx.TRAFFIC||!zones.length)return false
 let zc=zones[0],best=1e9
 for(const z of zones){const d=Math.hypot(c.x-z.x,c.z-z.z);if(d<best){best=d;zc=z}}
 const n=Math.max(2,ctx.policeUnits.filter(q=>q.reserve&&q.car&&!q.car.disabled).length)
 const slot=((u.reserveSlot??u.role??0)%n+n)%n
 const ang=slot*2*PI/n+.35
 let chosen=null,bs=1e18
 for(let k=0;k<200;k++){
  const nd=ctx.TRAFFIC.nodes[Math.floor(rnd()*ctx.TRAFFIC.nodes.length)]
  if(!nd||!nd.edges||!nd.edges.length||nd.hw<3)continue
  const e=nd.edges[Math.floor(rnd()*nd.edges.length)]
  if(!e||(e.to.hw||0)<3)continue
  const off=Math.min(2.3,Math.max(.8,(e.to.hw||4)-.75)),t=10+rnd()*10
  const x=nd.x+e.dx*t-e.dz*off,z=nd.z+e.dz*t+e.dx*off
  if(Math.abs(x)>ctx.WORLD_LIM-6||Math.abs(z)>ctx.WORLD_LIM-6||!ctx.trafficOnRoad(x,z))continue
  let margin=1e9
  for(const zz of zones)margin=Math.min(margin,Math.hypot(x-zz.x,z-zz.z)-zz.R)
  if(margin<14)continue
  if(Math.hypot(x-ctx.p.x,z-ctx.p.z)<30)continue
  if(ctx.cars.some(o=>o!==c&&Math.hypot(o.x-x,o.z-z)<16))continue
  if(ctx.people.some(o=>!o.inVehicle&&!o.isCop&&Math.hypot(o.body.position.x-x,o.body.position.z-z)<3))continue
  const dx=x-zc.x,dz=z-zc.z,dc=Math.hypot(dx,dz)
  const da=Math.abs(Math.atan2(Math.sin(Math.atan2(dz,dx)-ang),Math.cos(Math.atan2(dz,dx)-ang)))
  const sc=Math.abs(dc-(zc.R+48))*.4+da*22+Math.hypot(x-c.x,z-c.z)*.02
  if(sc<bs){bs=sc;chosen={x,z,ang:Math.atan2(-e.dx,-e.dz)}}
 }
 if(!chosen)return false
 c.x=chosen.x;c.z=chosen.z;c.angle=chosen.ang;c.body.rotation.y=chosen.ang;c.vx=0;c.vz=0;c.speed=0;c.yawRate=0;c.steer=0;c.loose=false;c.contact=false
 Object.assign(c.bounds,{x:c.x,z:c.z,angle:c.angle});c.y=ctx.ground(c.x,c.z)-.013;c.body.position.set(c.x,c.y,c.z)
 u.tp=null;u.goal=null;u.target=null;u.goalInfo=null;u.tpI=0;u.pathT=0;u.replan=true;u.stuck=0;u.rev=0;u.slowT=0;u.offT=0;u._unstickTries=0;u.anchor={x:c.x,z:c.z};u.patrolWait=1.4+rnd()*2.2;u.reserveTurn=(u.reserveTurn||0)+1;u.resIn=0
 return true
}
const blockades=[]
let blockadeT=0
function pickBlockadeSpot(ox,oz,fx,fz,spd){
 if(!ctx.TRAFFIC||!ctx.TRAFFIC.nodes||!ctx.TRAFFIC.nodes.length)return null
 const fl=Math.hypot(fx,fz)||1;fx/=fl;fz/=fl
 const target=clamp(32+spd*2.6,32,112)
 let best=null,bs=1e9
 for(const n of ctx.TRAFFIC.nodes){
  if(!n.edges||!n.edges.length||n.hw<3)continue
  for(const e of n.edges){
   const m=e.to;if(!m||m.hw<3)continue
   const mx=(n.x+m.x)*.5,mz=(n.z+m.z)*.5
   if(!ctx.roadAt(mx,mz))continue
   const rx=mx-ox,rz=mz-oz,along=rx*fx+rz*fz
   if(along<14||along>Math.max(target+95,130))continue
   const perp=Math.abs(rx*fz-rz*fx)
   if(perp>10+spd*.6)continue
   if(Math.hypot(mx-ctx.p.x,mz-ctx.p.z)<26)continue
   if(blockades.some(b=>Math.hypot(b.x-mx,b.z-mz)<30))continue
   if((ctx.policeUnits||[]).some(u=>u.barrierGoal&&Math.hypot(u.barrierGoal.x-mx,u.barrierGoal.z-mz)<30))continue
   if(ctx.cars.some(c=>!c.police&&Math.hypot(c.x-mx,c.z-mz)<6.5))continue
   if(ctx.people.some(o=>!o.down&&Math.hypot(o.body.position.x-mx,o.body.position.z-mz)<5))continue
   const ang=Math.atan2(-e.dx,-e.dz)
   const span=clamp(Math.min(n.hw,m.hw)*2-.7,3.4,8.8)
   const sc=Math.abs(along-target)+perp*2.2+(n.hw>=3.6?0:6)+(m.hw>=3.6?0:6)
   if(sc<bs){bs=sc;best={x:mx,z:mz,ang,node:n.i,target,span}}
  }
 }
 return best
}
// Jede Barriere gehoert zu dem Polizeiauto, das sie aufgestellt hat.
// Es wird kein zusaetzliches Geister-Polizeiauto mehr erzeugt; die Fahrzeuge
// fahren selbst zum strategischen Sperrpunkt und bauen die Absperrung auf.
function placeBlockade(x,z,ang,node,span,opts){
 const unit=opts&&opts.unit||null
 if(unit&&(unit.barrier||unit.barrierUsed))return null
 const grp=group(scene,x,0,z);grp.rotation.y=ang
 const boxes=[];const co=Math.cos(ang),si=Math.sin(ang)
 const wood=0xd9a021,woodD=0x8a5a12,stripe=0xf2f2f2,red=0xd9382b
 const full=clamp(+span||4.2,3.4,8.8),cnt=Math.max(4,Math.ceil(full/1.05)),bw=full/cnt
 // Die Fahrphysik prueft Kollisionsboxen achsparallel. Strassen im Verkehrsnetz
 // verlaufen achsparallel; deshalb bekommt jede Schild-Box die zur Strasse
 // passende Weltausdehnung, damit die Sperre die Fahrbahn wirklich quert.
 const acrossX=Math.abs(co)>=Math.abs(si)
 for(let i=0;i<cnt;i++){
  const lx=(i-(cnt-1)/2)*bw
  box(grp,wood,lx,.62,0,bw-.05,.26,.09)
  box(grp,stripe,lx,.62,0,bw-.05,.07,.11)
  box(grp,woodD,lx,.28,0,.10,.62,.10)
  box(grp,red,lx,1.0,.05,.16,.16,.16)
  const wx=x+co*lx,wz=z-si*lx
  boxes.push(acrossX?ctx.addBox(wx,wz,bw+.04,.34,0,1.2):ctx.addBox(wx,wz,.34,bw+.04,0,1.2))
 }
 const b={x,z,ang,node,grp,boxes,unit,car:unit&&unit.car||null,builtT:ctx.time}
 if(unit){unit.barrier=b;unit.barrierUsed=true;unit.barrierGoal=null}
 try{ctx.markNavDirty()}catch{}
 blockades.push(b)
 return b
}
function removeBlockade(b){
 if(!b)return
 for(const bx of b.boxes||[]){const i=ctx.obstacles.indexOf(bx);if(i>=0){ctx.obstacles.splice(i,1);ctx.obsDirty=true}}
 if(b.unit){
  const u=b.unit
  if(u.barrier===b)u.barrier=null
  if(!u._removed&&u.car){u.barrierUsed=false;u.barrierReadyAt=ctx.time+12}
  b.unit=null
 }
 b.car=null
 try{scene.remove(b.grp)}catch{}
 ctx.obsDirty=true
 try{ctx.markNavDirty()}catch{}
}
function dropBlockade(b){
 if(!b)return
 removeBlockade(b)
 const i=blockades.indexOf(b);if(i>=0)blockades.splice(i,1)
}
function clearBlockades(){
 for(const b of [...blockades])removeBlockade(b)
 blockades.length=0;blockadeT=0
 for(const u of ctx.policeUnits||[]){if(!u.barrier)u.barrierGoal=null}
}
function policeBarrierUnitReady(u){
 if(!u||u._removed||u.barrierGoal||u.barrierUsed||u.barrier)return false
 const c=u.car
 if(!c||c.disabled||c.abandoned||c.wreck||u.mode!=='car')return false
 if(ctx.time<(u.barrierReadyAt||0))return false
 return !!(u.officers&&u.officers.some(o=>o.copState==='car'&&!o.down&&!o.dead))
}
function policeBlockadesTick(dt){
 if(ctx.mpMode&&ctx.mpRole==='guest')return
 if(!ctx.policeMode||ctx.bustedState||(!ctx.wanted&&!ctx.policeCase.missing)){
  if(blockades.length)clearBlockades()
  blockadeT=0
  for(const u of ctx.policeUnits||[]){u.barrierGoal=null;u.barrierUsed=false;u.barrierReadyAt=0}
  return
 }
 for(const b of [...blockades])if(ctx.time-b.builtT>42||Math.hypot(b.x-ctx.p.x,b.z-ctx.p.z)>300)dropBlockade(b)
 for(const u of ctx.policeUnits||[]){
  const g=u.barrierGoal
  if(!g)continue
  if(!u.car||u.car.disabled||u.car.abandoned||u.car.wreck||u.mode!=='car'||ctx.time-g.t>24){u.barrierGoal=null;u.replan=true}
 }
 blockadeT-=dt
 if(blockadeT>0)return
 blockadeT=1.1
 const pv=playerVelocity(),spd=pv.s
 const inCar=!!ctx.driving||!!(ctx.policeCase.flight&&ctx.policeCase.flight.vehicle&&ctx.time-(ctx.policeCase.flight.t||-99)<8)
 if(!inCar&&ctx.wanted<2&&!ctx.policeCase.missing)return
 const avail=(ctx.policeUnits||[]).filter(policeBarrierUnitReady)
 if(!avail.length)return
 let fx=spd>.5?pv.x/spd:0,fz=spd>.5?pv.z/spd:0
 if(!fx&&!fz){const fl=ctx.policeCase.flight;if(fl&&fl.x!==undefined&&ctx.time-fl.t<20){fx=fl.x;fz=fl.z}else{fx=-Math.sin(ctx.yaw);fz=-Math.cos(ctx.yaw)}}
 const spot=pickBlockadeSpot(ctx.p.x,ctx.p.z,fx,fz,spd)
 if(!spot)return
 let best=null,bd=1e9
 for(const u of avail){
  const d=Math.hypot(u.car.x-spot.x,u.car.z-spot.z)
  if(d<bd){bd=d;best=u}
 }
 if(!best||bd>130)return
 const ppx=ctx.driving?ctx.driving.x:ctx.p.x,ppz=ctx.driving?ctx.driving.z:ctx.p.z
 if(Math.hypot(ppx-spot.x,ppz-spot.z)<20)return
 best.barrierGoal={x:spot.x,z:spot.z,ang:spot.ang,node:spot.node,span:spot.span,t:ctx.time}
 best.replan=true;best.path=null;best.tp=null;best.goal=null
}
  Object.defineProperties(ctx, {
    "PS_CELL": { configurable: true, enumerable: true, get: () => PS_CELL, set: v => { PS_CELL = v } },
    "PS_HEAT": { configurable: true, enumerable: true, get: () => PS_HEAT, set: v => { PS_HEAT = v } },
    "PS_LEN": { configurable: true, enumerable: true, get: () => PS_LEN, set: v => { PS_LEN = v } },
    "PS_MIN": { configurable: true, enumerable: true, get: () => PS_MIN, set: v => { PS_MIN = v } },
    "PS_N": { configurable: true, enumerable: true, get: () => PS_N, set: v => { PS_N = v } },
    "blockadeT": { configurable: true, enumerable: true, get: () => blockadeT, set: v => { blockadeT = v } },
    "blockades": { configurable: true, enumerable: true, get: () => blockades, set: v => { blockades = v } },
    "buildSearchPlan": { configurable: true, enumerable: true, get: () => buildSearchPlan, set: v => { buildSearchPlan = v } },
    "clearBlockades": { configurable: true, enumerable: true, get: () => clearBlockades, set: v => { clearBlockades = v } },
    "getSearchPlan": { configurable: true, enumerable: true, get: () => getSearchPlan, set: v => { getSearchPlan = v } },
    "pickBlockadeSpot": { configurable: true, enumerable: true, get: () => pickBlockadeSpot, set: v => { pickBlockadeSpot = v } },
    "pickPoliceSearchPoint": { configurable: true, enumerable: true, get: () => pickPoliceSearchPoint, set: v => { pickPoliceSearchPoint = v } },
    "pickReserveGoal": { configurable: true, enumerable: true, get: () => pickReserveGoal, set: v => { pickReserveGoal = v } },
    "placeBlockade": { configurable: true, enumerable: true, get: () => placeBlockade, set: v => { placeBlockade = v } },
    "policeBarrierUnitReady": { configurable: true, enumerable: true, get: () => policeBarrierUnitReady, set: v => { policeBarrierUnitReady = v } },
    "planCellDepleted": { configurable: true, enumerable: true, get: () => planCellDepleted, set: v => { planCellDepleted = v } },
    "planCellOf": { configurable: true, enumerable: true, get: () => planCellOf, set: v => { planCellOf = v } },
    "playerDirCache": { configurable: true, enumerable: true, get: () => playerDirCache, set: v => { playerDirCache = v } },
    "playerMotionDir": { configurable: true, enumerable: true, get: () => playerMotionDir, set: v => { playerMotionDir = v } },
    "playerTrack": { configurable: true, enumerable: true, get: () => playerTrack, set: v => { playerTrack = v } },
    "playerVel": { configurable: true, enumerable: true, get: () => playerVel, set: v => { playerVel = v } },
    "playerVelocity": { configurable: true, enumerable: true, get: () => playerVelocity, set: v => { playerVelocity = v } },
    "policeBlockadesTick": { configurable: true, enumerable: true, get: () => policeBlockadesTick, set: v => { policeBlockadesTick = v } },
    "policeDriveTo": { configurable: true, enumerable: true, get: () => policeDriveTo, set: v => { policeDriveTo = v } },
    "policeInterceptTarget": { configurable: true, enumerable: true, get: () => policeInterceptTarget, set: v => { policeInterceptTarget = v } },
    "policeIsOutsideZones": { configurable: true, enumerable: true, get: () => policeIsOutsideZones, set: v => { policeIsOutsideZones = v } },
    "policePrepareReserves": { configurable: true, enumerable: true, get: () => policePrepareReserves, set: v => { policePrepareReserves = v } },
    "policeRelocateReserve": { configurable: true, enumerable: true, get: () => policeRelocateReserve, set: v => { policeRelocateReserve = v } },
    "policeSearchRadius": { configurable: true, enumerable: true, get: () => policeSearchRadius, set: v => { policeSearchRadius = v } },
    "policeZoneList": { configurable: true, enumerable: true, get: () => policeZoneList, set: v => { policeZoneList = v } },
    "probClearCircle": { configurable: true, enumerable: true, get: () => probClearCircle, set: v => { probClearCircle = v } },
    "probPoliceScan": { configurable: true, enumerable: true, get: () => probPoliceScan, set: v => { probPoliceScan = v } },
    "probReset": { configurable: true, enumerable: true, get: () => probReset, set: v => { probReset = v } },
    "probSearchTick": { configurable: true, enumerable: true, get: () => probSearchTick, set: v => { probSearchTick = v } },
    "psAdvance": { configurable: true, enumerable: true, get: () => psAdvance, set: v => { psAdvance = v } },
    "psAdvect": { configurable: true, enumerable: true, get: () => psAdvect, set: v => { psAdvect = v } },
    "psBuildWalk": { configurable: true, enumerable: true, get: () => psBuildWalk, set: v => { psBuildWalk = v } },
    "psCellI": { configurable: true, enumerable: true, get: () => psCellI, set: v => { psCellI = v } },
    "psCellX": { configurable: true, enumerable: true, get: () => psCellX, set: v => { psCellX = v } },
    "psCreateField": { configurable: true, enumerable: true, get: () => psCreateField, set: v => { psCreateField = v } },
    "psDiffuseStep": { configurable: true, enumerable: true, get: () => psDiffuseStep, set: v => { psDiffuseStep = v } },
    "psGridLOS": { configurable: true, enumerable: true, get: () => psGridLOS, set: v => { psGridLOS = v } },
    "psNearestWalk": { configurable: true, enumerable: true, get: () => psNearestWalk, set: v => { psNearestWalk = v } },
    "psNormalize": { configurable: true, enumerable: true, get: () => psNormalize, set: v => { psNormalize = v } },
    "psScoreAt": { configurable: true, enumerable: true, get: () => psScoreAt, set: v => { psScoreAt = v } },
    "psSeedAfterClear": { configurable: true, enumerable: true, get: () => psSeedAfterClear, set: v => { psSeedAfterClear = v } },
    "psUpdateStats": { configurable: true, enumerable: true, get: () => psUpdateStats, set: v => { psUpdateStats = v } },
    "psWalk": { configurable: true, enumerable: true, get: () => psWalk, set: v => { psWalk = v } },
    "pvTrack": { configurable: true, enumerable: true, get: () => pvTrack, set: v => { pvTrack = v } },
    "removeBlockade": { configurable: true, enumerable: true, get: () => removeBlockade, set: v => { removeBlockade = v } },
    "samplePlayerDir": { configurable: true, enumerable: true, get: () => samplePlayerDir, set: v => { samplePlayerDir = v } },
  })
}
