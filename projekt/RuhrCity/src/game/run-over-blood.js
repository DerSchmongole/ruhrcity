// run-over-blood: aus dem frueheren Monolith extrahiert. Spielzustand kommt ueber ctx.
import { V, PI } from '../render/core.js'
import { rnd } from '../core/rng.js'

export function install(ctx) {

// Ueberfahren: Blut spritzt in Fahrtrichtung, seitlich weg und verteilt sich als Lachen.
function runOverBlood(o,vx,vz,strength){
 const q=o.body.position,gy=ctx.ground(q.x,q.z)
 const sp=Math.hypot(vx,vz)||1,dx=vx/sp,dz=vz/sp,y=gy+.35+.5*strength
 ctx.bloodSpray(V(q.x,y,q.z),V(dx,0,dz),2.4+1.7*strength)
 ctx.bloodSpray(V(q.x-dz*.3,y-.1,q.z+dx*.3),V(dz,0,-dx),1.5+strength)
 ctx.bloodSpray(V(q.x+dz*.3,y-.15,q.z-dx*.3),V(-dz,0,dx),1.3+strength*.8)
 for(let k=0;k<Math.round(16+24*strength);k++){
  const a=rnd()*PI*2,sp2=1.4+rnd()*3.8
  ctx.burst(V(q.x+(rnd()-.5)*.45,gy+.25+rnd()*.85,q.z+(rnd()-.5)*.45),
   V(dx*sp2*(.5+rnd()*1.4)+Math.cos(a)*sp2*.55,.9+rnd()*2.6,dz*sp2*(.5+rnd()*1.4)+Math.sin(a)*sp2*.55),
   .45+rnd()*.55,.034+rnd()*.05,k%3?0xa30a12:0x650206,'blood')
 }
 for(let k=0;k<4;k++){
  const t=.35+k*.45,side=(k%2?1:-1)*(.32+.14*k)
  ctx.addBlood(q.x+dx*t-dz*side,q.z+dz*t+dx*side,(1.15+.55*strength)*(1-.13*k))
 }
 ctx.addBlood(q.x,q.z,1.35+.6*strength)
 o.wounds=(o.wounds||0)+3;o.bleed=Math.max(o.bleed||0,15+9*strength);o.bloodTimer=0
}
  Object.defineProperties(ctx, {
    "runOverBlood": { configurable: true, enumerable: true, get: () => runOverBlood, set: v => { runOverBlood = v } },
  })
}
