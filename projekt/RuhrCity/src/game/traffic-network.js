// traffic-network: aus dem frueheren Monolith extrahiert. Spielzustand kommt ueber ctx.

export function install(ctx) {

// --- Mapunabhängiges Verkehrsnetz: Straßen aus Kartenmarken ableiten ---
let TRAFFIC=null,PATROL_ROUTE=[],CITY_EXITS=[]
const npcCars=[];let npcRespawnT=0
function roadAtRaw(road,N,MIN,x,z){const i=Math.floor(x-MIN),j=Math.floor(z-MIN);return i>=0&&j>=0&&i<N&&j<N&&!!road[i+j*N]}
function roadAt(x,z){
 if(!TRAFFIC)return false
 const i=Math.floor(x-TRAFFIC.MIN),j=Math.floor(z-TRAFFIC.MIN)
 return i>=0&&j>=0&&i<TRAFFIC.N&&j<TRAFFIC.N&&!!TRAFFIC.road[i+j*TRAFFIC.N]
}
function trafficOnRoad(x,z){return roadAt(x,z)}
function buildTrafficNet(){
 const N=302,MIN=-151,road=new Uint8Array(N*N);road.fill(1)
 const clearRect=(x,z,hw,hd)=>{
  const x0=Math.max(0,Math.floor(x-hw-MIN)),x1=Math.min(N,Math.ceil(x+hw-MIN)),z0=Math.max(0,Math.floor(z-hd-MIN)),z1=Math.min(N,Math.ceil(z+hd-MIN))
  for(let j=z0;j<z1;j++)for(let i=x0;i<x1;i++)road[i+j*N]=0
 }
 for(const s of ctx.MAP.sidewalks)clearRect(s.x,s.z,s.hw,s.hw)
 for(const b of ctx.obstacles){
  if(b.car||b.prop||b.y0>1.4)continue
  if(b.type==='circle'){if(b.r>1.2)clearRect(b.x,b.z,b.r,b.r)}
  else if(b.w>1.5&&b.d>1.5)clearRect(b.x,b.z,b.w,b.d)
 }
 const col=new Float32Array(N),row=new Float32Array(N)
 for(let j=0;j<N;j++)for(let i=0;i<N;i++)if(road[i+j*N]){col[i]++;row[j]++}
 const bands=arr=>{
  let max=0;for(const v of arr)if(v>max)max=v
  const th=Math.max(30,max*.35),out=[];let s=-1
  for(let i=0;i<=N;i++){
   const on=i<N&&arr[i]>=th
   if(on&&s<0)s=i
   if(!on&&s>=0){let sum=0,w=0;for(let k=s;k<i;k++){sum+=arr[k]*(k+.5);w+=arr[k]}out.push({c:MIN+sum/w,hw:Math.max(1.4,(i-s)/2)});s=-1}
  }
  return out
 }
 const xs=bands(col),zs=bands(row)
 const nodes=[],grid=new Map()
 for(let iz=0;iz<zs.length;iz++)for(let ix=0;ix<xs.length;ix++){
  const x=xs[ix].c,z=zs[iz].c
  if(!roadAtRaw(road,N,MIN,x,z))continue
  const n={x,z,ix,iz,hw:Math.min(xs[ix].hw,zs[iz].hw),edges:[],sig:ctx.MAP.signals.some(s=>Math.hypot(s.X-x,s.Z-z)<8),i:nodes.length}
  nodes.push(n);grid.set(ix+','+iz,n)
 }
 for(const n of nodes)for(const [dx,dz] of [[1,0],[-1,0],[0,1],[0,-1]]){
  const m=grid.get((n.ix+dx)+','+(n.iz+dz));if(!m)continue
  const len=Math.hypot(m.x-n.x,m.z-n.z);if(len<4)continue
  n.edges.push({to:m,len,dx:Math.sign(m.x-n.x),dz:Math.sign(m.z-n.z)})
 }
 TRAFFIC={nodes,grid,xs,zs,road,N,MIN}
 const exits=[]
 for(const a of xs)for(const s of [-1,1]){const x=a.c,z=s*(ctx.WORLD_LIM-1);if(roadAt(x,z))exits.push([x,z])}
 for(const a of zs)for(const s of [-1,1]){const x=s*(ctx.WORLD_LIM-1),z=a.c;if(roadAt(x,z))exits.push([x,z])}
 CITY_EXITS=exits.length?exits:[[0,149],[0,-149],[149,0],[-149,0]]
 let best=null,bestLen=0
 const connected=(a,b)=>{
  if(a.ix===b.ix){for(let k=Math.min(a.iz,b.iz);k<=Math.max(a.iz,b.iz);k++)if(!grid.get(a.ix+','+k))return false;return true}
  if(a.iz===b.iz){for(let k=Math.min(a.ix,b.ix);k<=Math.max(a.ix,b.ix);k++)if(!grid.get(k+','+a.iz))return false;return true}
  return false
 }
 for(let i1=0;i1<xs.length;i1++)for(let i2=i1+1;i2<xs.length;i2++)for(let j1=0;j1<zs.length;j1++)for(let j2=j1+1;j2<zs.length;j2++){
  const a=grid.get(i1+','+j1),b=grid.get(i2+','+j1),c=grid.get(i2+','+j2),d=grid.get(i1+','+j2)
  if(!a||!b||!c||!d)continue
  if(Math.abs(a.x)>ctx.WORLD_LIM-10||Math.abs(b.x)>ctx.WORLD_LIM-10||Math.abs(a.z)>ctx.WORLD_LIM-10||Math.abs(c.z)>ctx.WORLD_LIM-10)continue
  if(!connected(a,b)||!connected(b,c)||!connected(c,d)||!connected(d,a))continue
  const len=2*((b.x-a.x)+(c.z-b.z));if(len>bestLen){bestLen=len;best=[a,b,c,d]}
 }
 PATROL_ROUTE=[]
 if(best){
  for(let i=0;i<4;i++){
   const a=best[i]
   PATROL_ROUTE.push([a.x,a.z])
  }
 }else if(nodes.length)PATROL_ROUTE=nodes.slice(0,12).map(n=>[n.x,n.z])
 else PATROL_ROUTE=[[0,-76],[0,0],[0,76]]
}
function signalState(x,z,axis){
 const ph=(ctx.time+((Math.round(x/38)+Math.round(z/38))&1)*16)%32
 if(axis==='x')return ph<12?'green':ph<15?'yellow':'red'
 return ph>=16&&ph<28?'green':ph>=28&&ph<31?'yellow':'red'
}
function trafficTick(dt){
 if(!TRAFFIC)return
 for(const s of ctx.MAP.signals){
  const o=s.obj;if(!o||!o.lamps||o.broken)continue
  const st=signalState(s.X,s.Z,s.s>0?'x':'z')
  o.lamps[0].color.setHex(st==='red'?0xff2a2a:0x3a0c0c)
  o.lamps[1].color.setHex(st==='yellow'?0xffc02a:0x3a300c)
  o.lamps[2].color.setHex(st==='green'?0x2aff6a:0x0c3a18)
 }
}
function nearestTrafficNode(x,z,heading){
 if(!TRAFFIC||!TRAFFIC.nodes.length)return null
 if(heading!==undefined){
  const fx=-Math.sin(heading),fz=-Math.cos(heading)
  let ba=null,bc=1e9
  for(const n of TRAFFIC.nodes){
   if(n.hw<2.2)continue
   const dx=n.x-x,dz=n.z-z,d=Math.hypot(dx,dz)
   if(d<1.5||d>70)continue
   const dot=(dx*fx+dz*fz)/d
   if(dot<.2)continue
   if(!trafficOnRoad(x+dx*.5,z+dz*.5)||!trafficOnRoad(x+dx*.85,z+dz*.85))continue
   const c=d-dot*5
   if(c<bc){bc=c;ba=n}
  }
  if(ba)return ba
 }
 let best=null,bd=1e9
 for(const n of TRAFFIC.nodes){
  if(n.hw<2.2)continue
  let d=Math.hypot(n.x-x,n.z-z)
  if(heading!==undefined&&d>20){const fx=-Math.sin(heading),fz=-Math.cos(heading);const dot=((n.x-x)*fx+(n.z-z)*fz)/d;if(dot<-.05)d+=30+22*(-dot)}
  if(d<bd){bd=d;best=n}
 }
 return best
}
function trafficNodePath(x0,z0,x1,z1,heading){
 const start=nearestTrafficNode(x0,z0,heading),goal=nearestTrafficNode(x1,z1)
 if(!start||!goal)return null
 if(start===goal)return [start]
 const fxH=-Math.sin(heading||0),fzH=-Math.cos(heading||0)
 const sdx=start.x-x0,sdz=start.z-z0,sd=Math.hypot(sdx,sdz)
 let fin=null
 if(sd>.6){const ax=sdx/sd,az=sdz/sd;if(ax*fxH+az*fzH>.2)fin={dx:ax,dz:az}}
 const key=(n,dir)=>n.i+'|'+(dir?(typeof dir==='string'?dir:dir.dx+','+dir.dz):'')
 const solve=blockBack=>{
  const dist=new Map(),prev=new Map(),pq=[{n:start,d:0,dir:null}]
  dist.set(key(start,null),0)
  let endKey=null
  while(pq.length){
   let bi=0;for(let i=1;i<pq.length;i++)if(pq[i].d<pq[bi].d)bi=i
   const cur=pq.splice(bi,1)[0],ck=key(cur.n,cur.dir)
   if(cur.d>(dist.get(ck)??1e9))continue
   if(cur.n===goal){endKey=ck;break}
   for(const e of cur.n.edges){
    if(e.to.hw<2.2)continue
    // Am Start keine Wende (zurueck auf die gerade verlassene Kante) planen.
    if(blockBack&&cur.dir===null&&fin&&(fin.dx*e.dx+fin.dz*e.dz)<-.45)continue
    const nd=cur.d+e.len+(cur.dir&&(cur.dir.dx!==e.dx||cur.dir.dz!==e.dz)?7:0)+(e.to.sig?1.5:0)
    const nk=key(e.to,e.dx+','+e.dz)
    if(nd<(dist.get(nk)??1e9)){dist.set(nk,nd);prev.set(nk,{k:ck,n:cur.n});pq.push({n:e.to,d:nd,dir:{dx:e.dx,dz:e.dz}})}
   }
  }
  if(!endKey)return null
  const out=[];let k=endKey
  while(k){const p=prev.get(k);if(!p)break;out.push(p.n);k=p.k}
  out.reverse();out.push(goal)
  return out
 }
 let out=fin?solve(true):null
 if(!out)out=solve(false)
 return out
}
function laneOff(hw){return Math.min(2.3,Math.max(.8,hw-.75))}
function laneBack(hw,len){return Math.min(hw+7.0,Math.max(4.5,(len||38)*.36))}
function pushArc(pts,b,fin,fout,hw,from){
 const off=laneOff(hw),dot=fin.dx*fout.dx+fin.dz*fout.dz
 if(dot>.92)return
 const rIx=-fin.dz,rIz=fin.dx,rOx=-fout.dz,rOz=fout.dx
 const v0x=rIx*off,v0z=rIz*off
 const cross=rIx*rOz-rIz*rOx
 let delta=Math.atan2(cross,dot)
 if(Math.abs(delta)<.25)delta=Math.PI
 const ffx=from?-Math.sin(from.ang):0,ffz=from?-Math.cos(from.ang):0
 for(const t of [.14,.3,.46,.62,.78,.9]){
  const ang=delta*t,ca=Math.cos(ang),sa=Math.sin(ang)
  const w={x:b.x+v0x*ca-v0z*sa,z:b.z+v0x*sa+v0z*ca,node:b,dir:t<=.5?fin:fout,arc:true}
  if(from&&(w.x-from.x)*ffx+(w.z-from.z)*ffz<.5)continue
  pts.push(w)
 }
}
function incomingLane(n,from){
 if(!from)return null
 const fx=-Math.sin(from.ang),fz=-Math.cos(from.ang),cx=from.x-n.x,cz=from.z-n.z
 let best=null
 for(const e of n.edges){
  const hw=Math.min(n.hw||4,e.to.hw||4)
  if(hw<3||(e.to.hw||4)<3)continue
  const ex=e.dx,ez=e.dz,along=cx*ex+cz*ez,cross=Math.abs(cx*(-ez)+cz*ex)
  if(along<.15||cross>hw-.5||fx*(-ex)+fz*(-ez)<.45)continue
  const len=e.len||Math.hypot(e.to.x-n.x,e.to.z-n.z)
  if(!best||along>best.along)best={fin:{dx:-ex,dz:-ez},hw,len,off:laneOff(hw),back:laneBack(hw,len),along}
 }
 return best
}
function axisDir(dx,dz){return Math.abs(dx)>Math.abs(dz)?{dx:Math.sign(dx)||1,dz:0}:{dx:0,dz:Math.sign(dz)||1}}
function trafficWaypoints(nodes,toX,toZ,from){
 const pts=[]
 if(nodes.length===1){
  const n0=nodes[0],tm=Math.hypot(toX-n0.x,toZ-n0.z)
  if(tm>2.2){
   const inc=incomingLane(n0,from)
   if(inc&&from){
    const fout=axisDir(toX-n0.x,toZ-n0.z)
    const dot=inc.fin.dx*fout.dx+inc.fin.dz*fout.dz
    const fx=-Math.sin(from.ang),fz=-Math.cos(from.ang)
    const rIx=-inc.fin.dz,rIz=inc.fin.dx
    const lx0=n0.x+rIx*inc.off,lz0=n0.z+rIz*inc.off
    const k=-(from.x-n0.x)*inc.fin.dx-(from.z-n0.z)*inc.fin.dz
    if(dot<.92){
     if(k>inc.back+8){const px=lx0-inc.fin.dx*(k-7),pz=lz0-inc.fin.dz*(k-7);if((px-from.x)*fx+(pz-from.z)*fz>.8)pts.push({x:px,z:pz,node:n0,dir:inc.fin})}
     const stop={x:lx0-inc.fin.dx*inc.back,z:lz0-inc.fin.dz*inc.back,node:n0,dir:inc.fin,stop:true}
     if((stop.x-from.x)*fx+(stop.z-from.z)*fz>.8)pts.push(stop)
     pushArc(pts,n0,inc.fin,fout,inc.hw,from)
    }else{
     const kk=Math.max(1.5,k-7)
     const gx=lx0-inc.fin.dx*kk,gz=lz0-inc.fin.dz*kk
     if((gx-from.x)*fx+(gz-from.z)*fz>.8&&Math.hypot(gx-toX,gz-toZ)>1.5)pts.push({x:gx,z:gz,node:n0,dir:inc.fin})
    }
   }
  }
  pts.push({x:toX,z:toZ,goal:true})
  return pts
 }
 const n0=nodes[0],n1=nodes[1],dx0=n1.x-n0.x,dz0=n1.z-n0.z,len0=Math.hypot(dx0,dz0)||1,f0={dx:dx0/len0,dz:dz0/len0}
 let handled=false
 const inc0=incomingLane(n0,from)
 if(inc0&&from){
  const fx=-Math.sin(from.ang),fz=-Math.cos(from.ang),rIx=-inc0.fin.dz,rIz=inc0.fin.dx
  const lx0=n0.x+rIx*inc0.off,lz0=n0.z+rIz*inc0.off
  const k=-(from.x-n0.x)*inc0.fin.dx-(from.z-n0.z)*inc0.fin.dz
  if(k>inc0.back+8){const px=lx0-inc0.fin.dx*(k-7),pz=lz0-inc0.fin.dz*(k-7);if((px-from.x)*fx+(pz-from.z)*fz>.8)pts.push({x:px,z:pz,node:n0,dir:inc0.fin})}
  const stop={x:lx0-inc0.fin.dx*inc0.back,z:lz0-inc0.fin.dz*inc0.back,node:n0,dir:inc0.fin,stop:true}
  if((stop.x-from.x)*fx+(stop.z-from.z)*fz>.8)pts.push(stop)
  const hw0=Math.min(n0.hw||4,n1.hw||4)
  pushArc(pts,n0,inc0.fin,f0,Math.min(hw0,inc0.hw),from)
  handled=true
 }
 if(!handled)pts.push({x:n0.x,z:n0.z,node:n0,turn:true})
 for(let i=0;i<nodes.length-1;i++){
  const a=nodes[i],b=nodes[i+1],dx=b.x-a.x,dz=b.z-a.z,len=Math.hypot(dx,dz)||1,fx=dx/len,fz=dz/len,rx=-fz,rz=fx
  const hw=Math.min(a.hw||4,b.hw||4),off=laneOff(hw),back=laneBack(hw,len),dir={dx:fx,dz:fz}
  pts.push({x:a.x+rx*off+fx*back,z:a.z+rz*off+fz*back,node:a,dir,stop:false})
  pts.push({x:b.x+rx*off-fx*back,z:b.z+rz*off-fz*back,node:b,dir,stop:true})
  if(i+1<nodes.length-1){
   const c=nodes[i+2],dx2=c.x-b.x,dz2=c.z-b.z,len2=Math.hypot(dx2,dz2)||1,fout={dx:dx2/len2,dz:dz2/len2}
   pushArc(pts,b,dir,fout,Math.min(hw,Math.min(b.hw||4,c.hw||4)),null)
  }
 }
 const bn=nodes[nodes.length-1],an=nodes[nodes.length-2],dx=bn.x-an.x,dz=bn.z-an.z,len=Math.hypot(dx,dz)||1,fin={dx:dx/len,dz:dz/len}
 const tm=Math.hypot(toX-bn.x,toZ-bn.z)
 if(tm>3){
  const fout=axisDir(toX-bn.x,toZ-bn.z),dot=fin.dx*fout.dx+fin.dz*fout.dz
  if(dot<.92)pushArc(pts,bn,fin,fout,Math.min(an.hw||4,bn.hw||4),null)
 }
 pts.push({x:toX,z:toZ,goal:true})
 return pts
}
buildTrafficNet()
  Object.defineProperties(ctx, {
    "CITY_EXITS": { configurable: true, enumerable: true, get: () => CITY_EXITS, set: v => { CITY_EXITS = v } },
    "PATROL_ROUTE": { configurable: true, enumerable: true, get: () => PATROL_ROUTE, set: v => { PATROL_ROUTE = v } },
    "TRAFFIC": { configurable: true, enumerable: true, get: () => TRAFFIC, set: v => { TRAFFIC = v } },
    "axisDir": { configurable: true, enumerable: true, get: () => axisDir, set: v => { axisDir = v } },
    "buildTrafficNet": { configurable: true, enumerable: true, get: () => buildTrafficNet, set: v => { buildTrafficNet = v } },
    "incomingLane": { configurable: true, enumerable: true, get: () => incomingLane, set: v => { incomingLane = v } },
    "laneBack": { configurable: true, enumerable: true, get: () => laneBack, set: v => { laneBack = v } },
    "laneOff": { configurable: true, enumerable: true, get: () => laneOff, set: v => { laneOff = v } },
    "nearestTrafficNode": { configurable: true, enumerable: true, get: () => nearestTrafficNode, set: v => { nearestTrafficNode = v } },
    "npcCars": { configurable: true, enumerable: true, get: () => npcCars, set: v => { npcCars = v } },
    "npcRespawnT": { configurable: true, enumerable: true, get: () => npcRespawnT, set: v => { npcRespawnT = v } },
    "pushArc": { configurable: true, enumerable: true, get: () => pushArc, set: v => { pushArc = v } },
    "roadAt": { configurable: true, enumerable: true, get: () => roadAt, set: v => { roadAt = v } },
    "roadAtRaw": { configurable: true, enumerable: true, get: () => roadAtRaw, set: v => { roadAtRaw = v } },
    "signalState": { configurable: true, enumerable: true, get: () => signalState, set: v => { signalState = v } },
    "trafficNodePath": { configurable: true, enumerable: true, get: () => trafficNodePath, set: v => { trafficNodePath = v } },
    "trafficOnRoad": { configurable: true, enumerable: true, get: () => trafficOnRoad, set: v => { trafficOnRoad = v } },
    "trafficTick": { configurable: true, enumerable: true, get: () => trafficTick, set: v => { trafficTick = v } },
    "trafficWaypoints": { configurable: true, enumerable: true, get: () => trafficWaypoints, set: v => { trafficWaypoints = v } },
  })
}
