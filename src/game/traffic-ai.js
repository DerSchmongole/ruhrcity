// traffic-ai: aus dem frueheren Monolith extrahiert. Spielzustand kommt ueber ctx.
import { V, clamp } from '../render/core.js'
import { rnd } from '../core/rng.js'

export function install(ctx) {

// --- Fahrassistenz fuer alle KI-Fahrzeuge: sieht Autos, Fussgaenger, Spieler, Waende,
// parkende Wagen und Kreuzungen und bremst rechtzeitig und sanft ab. ---
const TRAF_A=2.9;        // sanfte Planungsverzoegerung (m/s²)
const TRAF_MARGIN=.34;   // Halteabstand vor Hindernissen (m)
function trafficStopSpeed(gap,a=TRAF_A,margin=TRAF_MARGIN){
 if(!(gap>margin))return 0
 return Math.sqrt(2*a*(gap-margin))
}
// Exakte OBB-Kollision eines Fahrzeugs mit allen Hindernissen in der Naehe
// (Boxen und Kreise, inklusive gedrehter Autos und Prop-Hitboxen).
function trafficPoseBlocked(x,z,angle,hw,hl,skip=null,pad=0){
 const ca=Math.cos(angle),sa=Math.sin(angle)
 for(const b of ctx.obsNear(x,z,hl+3.2)){
  if(b===skip)continue
  if(b.prop&&b.prop.broken)continue
  if(b.y0>1.5)continue
  if(b.type==='circle'){
   const dx=b.x-x,dz=b.z-z,R=b.r+pad
   if(dx*dx+dz*dz>(hl+R)*(hl+R))continue
   const lx=dx*ca-dz*sa,lz=dx*sa+dz*ca
   const px=Math.max(-hw,Math.min(hw,lx)),pz=Math.max(-hl,Math.min(hl,lz))
   const qx=lx-px,qz=lz-pz
   if(qx*qx+qz*qz<R*R)return b
   continue
  }
  const dx=x-b.x,dz=z-b.z,oa=Math.cos(b.angle||0),osa=Math.sin(b.angle||0)
  let sep=false
  for(const q of [[ca,-sa],[sa,ca],[oa,-osa],[osa,oa]]){
   const px=q[0],pz=q[1]
   const dist=Math.abs(dx*px+dz*pz)
   const r1=hw*Math.abs(ca*px-sa*pz)+hl*Math.abs(sa*px+ca*pz)
   const r2=b.w*Math.abs(oa*px-osa*pz)+b.d*Math.abs(osa*px+oa*pz)
   if(dist>=r1+r2+pad){sep=true;break}
  }
  if(!sep)return b
 }
 return null
}
// Ueberdeckung eines OBB (Auto 1) mit der achsenparallelen Physik-Box eines anderen Fahrzeugs.
// Die Physik prueft andere Autos als AABB mit halber Breite hw2 entlang x und halber Laenge hl2 entlang z.
function trafficObbAabbTouch(x1,z1,a1,hw1,hl1,x2,z2,hw2,hl2,pad=0){
 const dx=x2-x1,dz=z2-z1,co=Math.cos(a1),si=Math.sin(a1),ax=co,az=-si,bx=si,bz=co
 for(const q of [[1,0],[0,1],[ax,az],[bx,bz]]){
  const px=q[0],pz=q[1]
  const dist=Math.abs(dx*px+dz*pz)
  const r=hw1*Math.abs(ax*px+az*pz)+hl1*Math.abs(bx*px+bz*pz)+hw2*Math.abs(px)+hl2*Math.abs(pz)
  if(dist>=r+pad)return false
 }
 return true
}
// Abbiegerichtung am Knoten n aus der geplanten Wegpunktliste ('S','L','R','U').
function trafficTurnAt(u,n){
 if(!u||!u.tp||!u.tp.length||!n)return 'S'
 const t=u.tp,i0=Math.max(0,(u.tpI||0)-1)
 let ni=-1
 for(let i=i0;i<t.length;i++)if(t[i].node===n){ni=i;break}
 if(ni<0)return 'S'
 let d0=null
 for(let i=ni;i>=0;i--){const d=t[i].dir;if(d){d0=d;break}}
 if(!d0)return 'S'
 let d1=null
 for(let i=ni;i<t.length;i++){
  const w=t[i]
  if(w.node!==n&&i>ni)break
  const d=w.dir;if(!d)continue
  if(d.dx*d0.dx+d.dz*d0.dz<.9){d1=d;break}
 }
 if(!d1)return 'S'
 const dot=d1.dx*d0.dx+d1.dz*d0.dz
 if(dot>.9)return 'S'
 if(dot<-.5)return 'U'
 const rightDot=d1.dx*(-d0.dz)+d1.dz*d0.dx
 return rightDot>0?'R':'L'
}
// Nur aktive Fahrzeuge nehmen an der Vorfahrt teil; parkende und liegengebliebene
// Wagen sind statische Hindernisse und werden vom Korridor/Fahrzeugabstand erfasst.
function trafficIsActive(o){
 if(!o||o.wreck||o.tow||o.towed)return false
 if(o===ctx.driving)return true
 if(o.police&&!o.disabled)return true
 if(o.aiTraffic&&o.npcU&&!o.disabled)return true
 const sp=Math.hypot(o.vx||0,o.vz||0)
 return !o.parked&&!o.disabled&&sp>.45
}
function trafficSafetyCap(u,c,fx,fz,rx,rz,desired,dt,wp){
 const sp=Math.hypot(c.vx||0,c.vz||0),hw=c.bounds.w,hl=c.bounds.d
 const emergency=!!(c.police&&ctx.wanted>0)
 let cap=desired,why='speed'
 const low=(v,r)=>{if(v<cap){cap=v;why=r}}
 const decel=emergency?4.2:TRAF_A
 // 1) Fester Korridor entlang der Fahrtrichtung (Waende, Laternen, parkende und stehende Autos).
 const dir=V(fx,0,fz)
 const probeLen=Math.min(emergency?46:26,hl+4.2+sp*1.5+sp*sp/(2*decel))
 let free=ctx.clearPath(V(c.x,1.0,c.z),dir,probeLen,hw+.09,c.bounds),whyS='static'
 // Beim Abbiegen in Richtung des naechsten Wegpunkts tasten; ist es dort frei, darf der
 // Wagen schon aus dem Stand heraus eindrehen.
 if(wp&&Math.abs(wp.x-c.x)+Math.abs(wp.z-c.z)>.1){
  const wx=wp.x-c.x,wz=wp.z-c.z,wd=Math.hypot(wx,wz)
  if(wd>.2){
   const dot=clamp((wx*fx+wz*fz)/(wd||1),-1,1)
   if(dot<.97&&wd<22){
    const wlen=Math.min(wd+2.2,16)
    const freeW=ctx.clearPath(V(c.x,1.0,c.z),V(wx/wd,0,wz/wd),wlen+hw,hw+.06,c.bounds)
    if(freeW>free&&(dot<.9||sp<2.7)){free=freeW;whyS='staticTurn'}
   }
  }
 }
 low(trafficStopSpeed(free-hl,decel,.42),whyS)
 if(free-hl<=.42){cap=0;why=whyS+'0'}
 // 2) Fahrzeuge vor uns: gleiche/entgegengesetzte Richtung als Abstandstempomat,
// Querverkehr nur, wenn er langsam ist und wirklich in unserer Spur steht.
 for(const o of ctx.cars){
  if(o===c||o.tow||o.towed)continue
  const ox=o.x-c.x,oz=o.z-c.z
  if(Math.abs(ox)>28||Math.abs(oz)>28)continue
  const ahead=ox*fx+oz*fz
  if(ahead<-3.2||ahead>27)continue
  const oa=o.angle||0,ofx=-Math.sin(oa),ofz=-Math.cos(oa)
  const osp=Math.hypot(o.vx||0,o.vz||0)
  const al=ofx*fx+ofz*fz
  const lateral=Math.abs(ox*rx+oz*rz)
  const owB=(o.bounds&&o.bounds.w)||1.15,odB=(o.bounds&&o.bounds.d)||2.15
  if(Math.abs(al)<=.92){
   // Quer oder schraeg stehende Fahrzeuge: exakte OBB-Kollision auf der Geradeausfahrt voraus tasten.
   // So blockieren weder vorbeifahrende Autos noch ein Wagen, der gerade noch abdreht.
   if(ahead<1.5)continue
   const maxD=Math.min(probeLen,Math.max(0,ahead+odB+hl+.8))
   let hitD=-1
   for(let d=.2;d<=maxD;d+=.2){
    if(trafficObbAabbTouch(c.x+fx*d,c.z+fz*d,c.angle,hw,hl,o.x,o.z,owB,odB,.04)){hitD=d;break}
   }
   if(hitD<0)continue
   low(trafficStopSpeed(hitD,decel,.7),'carX:'+o.type+':'+hitD.toFixed(1))
   if(hitD<=.7){cap=0;why='carOverlap:'+o.type}
   continue
  }
  const perp=Math.sqrt(Math.max(0,1-al*al))
  const ow=owB*Math.abs(al)+odB*perp
  const od=owB*perp+odB*Math.abs(al)
  const clearSide=lateral-(hw+ow)
  if(clearSide>(o.parked?.14:.32))continue
  const gap=ahead-(hl+od)
  if(gap<.35&&al>.2){cap=0;why='car0:'+o.type+':'+gap.toFixed(1);continue}
  const lead=(o.vx||0)*fx+(o.vz||0)*fz
  let allowed
  if(al<-.3){
   // Gegenverkehr in unserer Spur: Relativgeschwindigkeit einkalkulieren.
   const base=trafficStopSpeed(gap,decel,1.35)
   allowed=Math.max(0,base+Math.min(0,lead))
   if(gap<=1.35)allowed=0
  }else{
   allowed=trafficStopSpeed(gap,decel,.58)+Math.max(0,lead)*(al>.5?.94:.4)
   if(gap<=.58&&al>.2)allowed=Math.min(allowed,Math.max(0,lead))
  }
  low(allowed,'car:'+o.type+':'+gap.toFixed(1)+':'+lead.toFixed(1))
 }
 // 3) Fussgaenger, Radfahrer, Polizisten zu Fuss und der Spieler zu Fuss.
 const checkPerson=(qx,qz,r,whyP)=>{
  const ox=qx-c.x,oz=qz-c.z
  if(Math.abs(ox)>20||Math.abs(oz)>20)return
  const ahead=ox*fx+oz*fz
  if(ahead<-1.5||ahead>19)return
  const side=ox*rx+oz*rz
  if(Math.abs(side)>hw+r+.26)return
  const gap=ahead-(hl+r+.4)
  low(trafficStopSpeed(gap,2.8,.42),whyP)
  if(gap<=.42&&ahead>hl*.4){cap=0;why=whyP+'0'}
 }
 for(const o of ctx.people){
  if(!o||o.down||o.crash||o.insideShop||o.copState==='car'||o.inVehicle)continue
  const q=o.body.position
  checkPerson(q.x,q.z,.38,'ped')
 }
 if(!ctx.driving&&!ctx.bustedState)checkPerson(ctx.p.x,ctx.p.z,.42,'ped')
 // 4) Kreuzungen und Ampeln: Vorfahrt, Gruenphase und Raumen der Kreuzung.
 // Es wird erst gebremst, wenn die Kreuzung wirklich belegt ist oder Vorfahrt besteht.
 if(ctx.TRAFFIC){
  const myId=(u&&u.id!=null)?u.id:600
  for(const n of ctx.TRAFFIC.nodes){
   const nx=n.x-c.x,nz=n.z-c.z
   const rN=n.hw||4,rng=rN+24
   if(nx*nx+nz*nz>rng*rng)continue
   const dn=Math.hypot(nx,nz)
   const ahead=nx*fx+nz*fz
   if(ahead<1.0)continue
   const side=nx*rx+nz*rz
   if(Math.abs(side)>rN+2.8)continue
   const stopD=rN+1.6+hl
   const gap=dn-stopD
   if(gap<=.14&&(sp>1.4||gap<-.6))continue // Haltelinie bereits ueberfahren: Kreuzung zuegig raeumen
   let need=false,tag=''
   if(n.sig){
    const axis=Math.abs(fx)>=Math.abs(fz)?'x':'z'
    const st=ctx.signalState(n.x,n.z,axis)
    if(st==='red'){need=true;tag='signal'}
    else if(st==='yellow'){
     const stopDist=Math.max(1.0,sp*sp/(2*3.2)+.7)
     if(gap>stopDist){need=true;tag='signal'}
    }
   }else{
    const myTurn=trafficTurnAt(u,n)
    let yieldTo=false
    for(const o of ctx.cars){
     if(o===c||!trafficIsActive(o))continue
     const ox=n.x-o.x,oz=n.z-o.z
     const odn2=ox*ox+oz*oz
     if(odn2>(rN+22)*(rN+22))continue
     const odn=Math.sqrt(odn2)
     const ofx=-Math.sin(o.angle||0),ofz=-Math.cos(o.angle||0)
     const oAhead=ox*ofx+oz*ofz
     const oInBox=Math.abs(o.x-n.x)<rN+1.3&&Math.abs(o.z-n.z)<rN+1.3
     if(oAhead<-.6&&!oInBox)continue
     const orx=Math.cos(o.angle||0),orz=-Math.sin(o.angle||0)
     const oSide=Math.abs(ox*orx+oz*orz)
     if(oSide>rN+2.9&&!oInBox)continue
     const oSp=Math.hypot(o.vx||0,o.vz||0)
     const oStopD=rN+1.6+((o.bounds&&o.bounds.d)||2.15)
     const oGap=odn-oStopD
     if(o===ctx.driving&&oSp<.35&&!oInBox&&oGap>.9)continue
     const oCommitted=oInBox||oGap<-.25||(oGap<=.22&&oSp>.55)
     let yieldO=false
     if(oCommitted)yieldO=true
     else{
      const dotDir=ofx*fx+ofz*fz
      if(dotDir>.62)continue // gleiche Richtung: kein Kreuzungskonflikt
      let oTurn='S'
      if(o.npcU&&o.aiTraffic)oTurn=trafficTurnAt(o.npcU,n)
      else if(oSp>.7){
       const axx=ox/odn,azz=oz/odn
       const dotA=ofx*axx+ofz*azz
       if(dotA<.84&&dotA>-.62){const rd=ofx*(-azz)+ofz*axx;oTurn=rd>0?'R':'L'}
       else if(dotA<=-.62)oTurn='U'
      }
      let prio=0
      if(dotDir<-.62){
       // Gegenverkehr: nur Linksabbieger kreuzen die Gegenbahn.
       const myL=(myTurn==='L'||myTurn==='U'),oL=(oTurn==='L'||oTurn==='U')
       if(!myL&&!oL)continue
       if(myL&&!oL)prio=1
       else if(!myL&&oL)prio=-1
      }
      if(prio===0){
       const myEta=Math.max(0,gap)/Math.max(sp,1.15)
       const oEta=Math.max(0,oGap)/Math.max(oSp,1.15)
       if(myEta+.85<oEta)prio=-1
       else if(oEta+.85<myEta)prio=1
       else{
        if(o===ctx.driving)prio=1
        else if(dotDir<-.62)prio=0 // beide Linksabbieger: feste Reihenfolge
        else{
         const oSideSigned=(o.x-n.x)*rx+(o.z-n.z)*rz
         if(oSideSigned>1.0)prio=1       // anderer kommt von rechts
         else if(oSideSigned<-1.0)prio=-1
        }
        if(prio===0){const oid=(o.npcU&&o.npcU.id!=null)?o.npcU.id:700;prio=oid<myId?1:-1}
       }
      }
      if(prio>0)yieldO=true
     }
     if(yieldO){yieldTo=true;break}
    }
    if(yieldTo){need=true;tag='yield'}
   }
   if(need){
    const v=trafficStopSpeed(gap,TRAF_A,.5)
    if(v<cap){cap=v;why=tag}
    if(gap<=.5){cap=0;why=tag+'0'}
   }
  }
 }
 if(cap<0)cap=0
 u._capWhy=why
 return cap
}
function trafficDriveTo(u,dt,tx,tz,stopDist,rad=1.9){
 const c=u.car,emergency=!!(c.police&&ctx.wanted>0),maxSpeed=emergency?13.5:6.4
 u.pathT=(u.pathT??0)-dt
 if(u.fixedTp){
  if(!u.tp||u.tp!==u.fixedTp){u.tp=u.fixedTp;u.tpI=u.fixedIdx||0}
  const last=u.tp[u.tp.length-1]
  if(u.tpI>=u.tp.length-1&&Math.hypot(c.x-last.x,c.z-last.z)<2.1){
   u.fixedTp=null;u.tp=null;u.goal=null;u.tpI=0;u.pathT=0;u.replan=true;u.custom=false;u.speedCap=0;u.fixedIdx=0
   return Math.hypot(tx-c.x,tz-c.z)
  }
 }else if(!u.tp||!u.goal||Math.hypot(u.goal.x-tx,u.goal.z-tz)>3||u.replan){
  const nodes=ctx.trafficNodePath(c.x,c.z,tx,tz,c.angle)
  if(nodes&&nodes.length){u.tp=ctx.trafficWaypoints(nodes,tx,tz,{x:c.x,z:c.z,ang:c.angle});u.tpI=0;u.goal={x:tx,z:tz};u.pathT=1.8+rnd()*.6;u.replan=false}
  else{u.tp=null;return ctx.policeDriveToGrid(u,dt,tx,tz,stopDist,rad)}
 }
 if(!u.tp||!u.tp.length)return ctx.policeDriveToGrid(u,dt,tx,tz,stopDist,rad)
 const fx=-Math.sin(c.angle),fz=-Math.cos(c.angle),rx=Math.cos(c.angle),rz=-Math.sin(c.angle)
 let txp,tzp,wp,dist
 if(u.custom){
  wp=u.tp[Math.min(u.tpI,u.tp.length-1)]
  const wpDist=()=>Math.hypot(wp.x-c.x,wp.z-c.z)
  const wpBehind=()=>{const dx=wp.x-c.x,dz=wp.z-c.z,dd=Math.hypot(dx,dz);return dd>1.5&&dd<32&&(dx*fx+dz*fz)<-Math.max(1.6,dd*.28)}
  const wpPassed=()=>{if(!wp.dir)return false;const px=c.x-wp.x,pz=c.z-wp.z,al=(px*wp.dir.dx+pz*wp.dir.dz),lat=Math.abs(px*(-wp.dir.dz)+pz*wp.dir.dx);return al>.35&&lat<2.2}
  while(u.tpI<u.tp.length-1&&(wpDist()<(wp.turn?1.8:1.35)||wpBehind()||wpPassed())){u.tpI++;wp=u.tp[u.tpI];u.fixedIdx=u.tpI}
  dist=wpDist();txp=wp.x;tzp=wp.z
 }else{
  // Reine Vorschauverfolgung auf der Wegpunktlinie: sanftes, fruehes Einlenken in Boegen,
  // ohne dass ein Bogensegment uebersprungen wird.
  const t=u.tp,n=t.length,sp0=Math.hypot(c.vx||0,c.vz||0)
  const L=clamp(1.5+.24*sp0,1.7,3.0)
  let i0=Math.max(0,Math.min(n-2,(u.tpI||0)-2)),i1=Math.min(n-2,(u.tpI||0)+7)
  let bestSeg=-1,bestT=0,bestD=1e18
  for(let i=i0;i<=i1;i++){
   const a=t[i],b=t[i+1],dxs=b.x-a.x,dzs=b.z-a.z,l2=dxs*dxs+dzs*dzs
   let tt=l2>1e-6?((c.x-a.x)*dxs+(c.z-a.z)*dzs)/l2:0
   tt=clamp(tt,0,1)
   const qx=a.x+dxs*tt,qz=a.z+dzs*tt,d2=(c.x-qx)*(c.x-qx)+(c.z-qz)*(c.z-qz)
   if(d2<bestD){bestD=d2;bestSeg=i;bestT=tt}
  }
  if(bestSeg<0){txp=t[n-1].x;tzp=t[n-1].z;u.tpI=n-1}
  else{
   let rem=L,found=false
   for(let i=bestSeg;i<n-1;i++){
    const a=t[i],b=t[i+1],dxs=b.x-a.x,dzs=b.z-a.z,sl=Math.hypot(dxs,dzs)||1e-6
    const st=i===bestSeg?bestT:0,avail=(1-st)*sl
    if(rem<=avail||i===n-2){
     const tt=Math.min(1,st+(rem<=avail?rem/sl:avail/sl))
     txp=a.x+dxs*tt;tzp=a.z+dzs*tt;found=true;break
    }
    rem-=avail
   }
   if(!found){txp=t[n-1].x;tzp=t[n-1].z}
   const ni=bestT>=.5?Math.min(n-1,bestSeg+1):bestSeg
   u.tpI=ni
   wp=t[Math.min(n-1,ni)]
   dist=Math.hypot(wp.x-c.x,wp.z-c.z)
  }
 }
 let dx=txp-c.x,dz=tzp-c.z
 const ta=Math.atan2(-dx,-dz)
 let diff=ta-c.angle;diff=Math.atan2(Math.sin(diff),Math.cos(diff))
 let steer=clamp(diff*2.2,-1,1)
 const sp=Math.hypot(c.vx,c.vz),vF=c.vx*fx+c.vz*fz
 const goalDist=u.fixedTp?999:Math.hypot(tx-c.x,tz-c.z)
 let desired=maxSpeed
 if(u.custom)desired=Math.min(desired,u.speedCap||3.1)
 // Lenkwinkel: Geschwindigkeit sanft an den Einschlag anpassen statt schlagartig zu senken.
 const ad=Math.abs(diff)
 if(u.custom){if(ad>.25)desired=Math.min(desired,Math.max(1.9,3.4-ad))}
 else if(ad>.16)desired=Math.min(desired,Math.max(1.6,6.0-ad*4.4))
 // Naechste Richtungsaenderung frueh erkennen und gleichmaessig vor der Kurve abbremsen.
 let curDir=null,nextDir=null,turnD=1e9
 for(let i=u.tpI;i>=0;i--)if(u.tp[i].dir){curDir=u.tp[i].dir;break}
 for(let i=u.tpI;i<Math.min(u.tp.length,u.tpI+7);i++){
  const d=u.tp[i].dir;if(!d)continue
  if(!curDir){curDir=d;continue}
  if(d.dx!==curDir.dx||d.dz!==curDir.dz){
   nextDir=d
   const nw=u.tp[i-1]||u.tp[i]
   turnD=Math.min(turnD,Math.hypot(nw.x-c.x,nw.z-c.z))
   break
  }
 }
 let cornerV=null
 if(nextDir&&curDir&&turnD<22){
  const cd=clamp(curDir.dx*nextDir.dx+curDir.dz*nextDir.dz,-1,1),ang=Math.acos(cd)
  if(ang>.3){
   const turnV=ang>.8?2.6:(ang>.5?3.1:3.7)
   cornerV=turnV;u._arcV=turnV;u._arcVT=1.5
   desired=Math.min(desired,Math.sqrt(turnV*turnV+2*2.2*Math.max(0,turnD-1.2)))
  }
 }
 if(u._arcVT>0){
  u._arcVT-=dt
  // Nur waehrend des eigentlichen Bogenstuecks halten; die Anfahrt regelt das Bremsprofil.
  if(cornerV==null)desired=Math.min(desired,(u._arcV||2.6)+.35)
 }
 if(curDir){const hd=clamp(fx*curDir.dx+fz*curDir.dz,-1,1),hang=Math.acos(hd);if(hang>.42&&dist<12)desired=Math.min(desired,Math.max(1.3,5.6-hang*3.6))}
 // Ziel: weich ausrollen.
 if(goalDist<stopDist)desired=0
 else desired=Math.min(desired,Math.sqrt(2*1.9*Math.max(0,goalDist-stopDist+.2)))
 // Zebrastreifen: Fussgaenger und Spieler durchlassen (weiches Bremsprofil).
 for(const cw of ctx.MAP.crosswalks){
  const cx=cw.x-c.x,cz=cw.z-c.z,cd=Math.hypot(cx,cz)
  if(cd>17)continue
  const ahead=cx*fx+cz*fz,side=Math.abs(cx*(-fz)+cz*fx)
  if(ahead<0||side>cw.w*.5+3)continue
  let on=false
  for(const o of ctx.people){if(o.down||(o.isCop&&o.copState==='car'))continue;if(emergency&&!o.isCop&&Math.hypot(o.body.position.x-ctx.p.x,o.body.position.z-ctx.p.z)>32)continue;const q=o.body.position;if(Math.abs(q.x-cw.x)<cw.w*.5+.8&&Math.abs(q.z-cw.z)<cw.d*.5+.8){on=true;break}}
  if(!on&&!ctx.driving&&Math.abs(ctx.p.x-cw.x)<cw.w*.5+.8&&Math.abs(ctx.p.z-cw.z)<cw.d*.5+.8)on=true
  if(on)desired=Math.min(desired,trafficStopSpeed(cd-3.1,2.8,.3))
 }
 // Einsatzfahrzeug von hinten: langsamer werden und Platz machen.
 if(!emergency)for(const pu of ctx.policeUnits){
  if(pu.car===c||!pu.car||ctx.wanted===0)continue
  const ox=pu.car.x-c.x,oz=pu.car.z-c.z,od=Math.hypot(ox,oz)
  if(od<14&&od>.5&&-(ox*fx+oz*fz)>2&&Math.abs(ox*(-fz)+oz*fx)<2.5)desired=Math.min(desired,2.2)
 }
 if(u.trailer&&Math.abs(diff)>.35)desired=Math.min(desired,2.4)
 const want=desired
 const safeCap=trafficSafetyCap(u,c,fx,fz,rx,rz,desired,dt,wp)
 if(safeCap<desired)desired=safeCap
 if(c.disabled)desired=0
 // Laengsregelung: sanftes Gasgeben und Bremsen, kein schlagartiges Blockieren.
 let throttle=0,brake=0,hold=false
 if(desired<=.055){
  if(vF<=.26&&sp<=.34){throttle=0;brake=0;hold=true}
  else{throttle=0;brake=clamp(sp*.26+.055,.07,.9)}
 }else if(vF<desired-.10){
  throttle=clamp((desired-vF)*.30+.10,0,1);brake=0
 }else if(vF>desired+.12){
  throttle=0;brake=clamp((vF-desired)*.27+.035,.04,.96)
 }else{throttle=.075;brake=0}
 const whyNow=u._capWhy||''
 // Vorausfahrendes Auto in der Naehe? Dann ist ein Stau und keine Sackgasse der Grund.
 let leadClose=false
 if(/^(static|staticTurn|guard)/.test(whyNow)){
  for(const o of ctx.cars){
   if(o===c)continue
   const ox=o.x-c.x,oz=o.z-c.z
   const ah=ox*fx+oz*fz
   if(ah>0&&ah<2.2+((o.bounds&&o.bounds.d)||2.15)+3.2&&Math.abs(ox*rx+oz*rz)<c.bounds.w+((o.bounds&&o.bounds.w)||1.15)+.35){leadClose=true;break}
  }
 }
 const blockedHard=want>.45&&safeCap<.05&&!leadClose&&/^(static|staticTurn|guard)/.test(whyNow)
 if(blockedHard)u._blockedHard=(u._blockedHard||0)+dt;else u._blockedHard=Math.max(0,(u._blockedHard||0)-dt*2.5)
 if(u.rev<=0&&vF<-.12){throttle=clamp(.7-vF*.35,0,1);brake=0;hold=false}
 if(u.rev>0){
  u.rev-=dt;throttle=0;steer=0;hold=false;u._blockedHard=0
  brake=vF>.15?.8:(sp<.9?.12:0)
 }else if(!c.disabled){
  if((throttle>.3&&vF<.7)||blockedHard)u.stuck=(u.stuck||0)+dt;else u.stuck=Math.max(0,(u.stuck||0)-dt*2.2)
  if(u._blockedHard>1.1){u.stuck=Math.max(u.stuck||0,3.6);u._blockedHard=0}
  if(u.stuck>1.8&&!u.replan){u.replan=true;u.pathT=0}
  if(u.stuck>3.6){
   const backFree=ctx.clearPath(V(c.x,1.0,c.z),V(-fx,0,-fz),6.0,c.bounds.w+.12,c.bounds)
   if(backFree>c.bounds.d+.8){u.rev=1.7;u.stuck=0;u.tp=null;u.replan=true}
   else u.stuck=2.4
  }
 }
 if(c.disabled){throttle=0;brake=0;hold=true}
 // Sicherheitsnetz: fuehrt eine Bewegung zu irgendeinem Kontakt, wird sie vollstaendig
 // zurueckgenommen. So entstehen durch KI-Fahrzeuge keine Unfaelle und kein Schaden.
 const bx0=c.x,bz0=c.z,ba0=c.angle,bst0=c.steer
 const nearSnap=[]
 for(const o of ctx.cars){
  if(o===c||Math.abs(o.x-bx0)>15||Math.abs(o.z-bz0)>15)continue
  nearSnap.push([o,o.x,o.z,o.angle,o.vx,o.vz,o.yawRate,o.loose,o.contact,o.bounds?o.bounds.x:0,o.bounds?o.bounds.z:0,o.bounds?o.bounds.angle:0])
 }
 const pvx=c.vx,pvz=c.vz
 const impact=ctx.stepDrive(c,{throttle,brake,steer,handbrake:hold},dt,ctx.obsNear(c.x,c.z,12),u.D)
 const guardBlk=trafficPoseBlocked(c.x,c.z,c.angle,c.bounds.w,c.bounds.d,c.bounds,.015)
 const hitNow=impact>0||c.contact||!!guardBlk
 if(hitNow){
  u._guardObj=guardBlk?(guardBlk.car?('car:'+(guardBlk.car.type||'?')):(guardBlk.prop?('prop:'+(guardBlk.prop.kind||'prop')):('box:'+guardBlk.type+':'+(guardBlk.w||guardBlk.r||0).toFixed(1)+'@'+guardBlk.x.toFixed(1)+','+guardBlk.z.toFixed(1)))):('impact:'+impact.toFixed(2))
  for(const s of nearSnap){
   const o=s[0];o.x=s[1];o.z=s[2];o.angle=s[3];o.vx=s[4];o.vz=s[5];o.yawRate=s[6];o.loose=s[7];o.contact=s[8]
   if(o.bounds)Object.assign(o.bounds,{x:s[9],z:s[10],angle:s[11]})
  }
  if(c.breaks&&c.breaks.length){for(const e of c.breaks)if(e.prop)e.prop.broken=false;c.breaks.length=0}
  if(c.rams)c.rams.length=0
  c.x=bx0;c.z=bz0;c.angle=ba0;c.vx=0;c.vz=0;c.yawRate=0;c.steer=bst0;c.contact=false;c.loose=false
  c.speed=0;c.vRight=0;c.slip=0
  u._guard=(u._guard||0)+1;u._capWhy='guard';u._blockedHard=(u._blockedHard||0)+dt*2;u.stuck=(u.stuck||0)+dt*2
  u._guardRun=(ctx.time-(u._guardPrev??-9)<.3)?(u._guardRun||0)+1:1;u._guardPrev=ctx.time
  if(u._guardRun>=3&&u.stuck<3.6)u.stuck=3.6
 }else{ u._guardRun=0; if(impact>=ctx.DENT_MIN_SPEED)ctx.carWallImpact(c,impact,pvx,pvz,5,.7) }
 ctx.npcSyncCar(u,dt)
 return goalDist
}
  Object.defineProperties(ctx, {
    "TRAF_A": { configurable: true, enumerable: true, get: () => TRAF_A, set: v => { TRAF_A = v } },
    "TRAF_MARGIN": { configurable: true, enumerable: true, get: () => TRAF_MARGIN, set: v => { TRAF_MARGIN = v } },
    "trafficDriveTo": { configurable: true, enumerable: true, get: () => trafficDriveTo, set: v => { trafficDriveTo = v } },
    "trafficIsActive": { configurable: true, enumerable: true, get: () => trafficIsActive, set: v => { trafficIsActive = v } },
    "trafficObbAabbTouch": { configurable: true, enumerable: true, get: () => trafficObbAabbTouch, set: v => { trafficObbAabbTouch = v } },
    "trafficPoseBlocked": { configurable: true, enumerable: true, get: () => trafficPoseBlocked, set: v => { trafficPoseBlocked = v } },
    "trafficSafetyCap": { configurable: true, enumerable: true, get: () => trafficSafetyCap, set: v => { trafficSafetyCap = v } },
    "trafficStopSpeed": { configurable: true, enumerable: true, get: () => trafficStopSpeed, set: v => { trafficStopSpeed = v } },
    "trafficTurnAt": { configurable: true, enumerable: true, get: () => trafficTurnAt, set: v => { trafficTurnAt = v } },
  })
}
