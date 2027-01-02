// Rauchtest fuer Garagen-Besitzerwechsel, vermisste Autos, Geschwindigkeitsfeld, Vorhersage und Blockaden.
// Aufruf: node tests/police-owner-smoke.mjs [Pfad/zur/RuhrCity.html]
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const target = process.argv[2] ? path.resolve(process.argv[2]) : path.join(root, 'RuhrCity', 'RuhrCity.html')
const dir = path.dirname(target), file = path.basename(target)
const port = 8772, cdpPort = 9352
const chrome = process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const prof = path.join(process.env.TEMP || '/tmp', 'ruhr-police-smoke-profile')
fs.rmSync(prof, { recursive: true, force: true })
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp' }
const srv = http.createServer((req, res) => {
  let u = decodeURIComponent((req.url || '/').split('?')[0]); if (u === '/') u = '/' + file
  const f = path.join(dir, u)
  if (!f.startsWith(dir)) { res.writeHead(403); res.end(); return }
  fs.readFile(f, (e, d) => {
    if (e) { res.writeHead(404); res.end('nf'); return }
    res.writeHead(200, { 'Content-Type': types[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-store' }); res.end(d)
  })
}).listen(port, '127.0.0.1')
const sleep = ms => new Promise(r => setTimeout(r, ms))
const glArgs = process.env.RUHR_SOFT_GL ? ['--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader', '--disable-dev-shm-usage'] : ['--disable-gpu']
const ps = spawn(chrome, ['--headless=new', '--remote-debugging-port=' + cdpPort, '--user-data-dir=' + prof, ...glArgs, '--no-first-run', '--no-default-browser-check', '--autoplay-policy=no-user-gesture-required', '--window-size=1280,800', '--disable-features=WebRtcHideLocalIpsWithMdns', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling', 'about:blank'], { stdio: 'ignore' })
let code = 1
try {
  let wsUrl = null
  for (let i = 0; i < 40 && !wsUrl; i++) {
    try { const l = await (await fetch('http://127.0.0.1:' + cdpPort + '/json/list')).json(); const t = l.find(x => x.type === 'page'); if (t) wsUrl = t.webSocketDebuggerUrl } catch {}
    if (!wsUrl) await sleep(250)
  }
  if (!wsUrl) throw Error('Chrome-CDP nicht erreichbar')
  const ws = new WebSocket(wsUrl)
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej })
  let id = 0; const pend = new Map()
  ws.onmessage = ev => { const m = JSON.parse(ev.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id) } }
  const send = (method, params = {}) => new Promise(res => { const i = ++id; pend.set(i, res); ws.send(JSON.stringify({ id: i, method, params })) })
  await send('Page.enable'); await send('Runtime.enable')
  await send('Page.addScriptToEvaluateOnNewDocument', { source: "window.__errs=[];window.addEventListener('error',e=>window.__errs.push(String(e.message)+' @'+(e.filename||'').split('/').pop()+':'+e.lineno+':'+e.colno));window.addEventListener('unhandledrejection',e=>window.__errs.push('rej:'+String(e.reason&&e.reason.message||e.reason)));" })
  await send('Page.navigate', { url: 'http://127.0.0.1:' + port + '/' + file })
  await sleep(9000)
  const r = await send('Runtime.evaluate', { expression: PAGE_CHECK(), awaitPromise: true, returnByValue: true, timeout: 55000 })
  if (r.result && r.result.exceptionDetails) throw Error('Seitenfehler: ' + JSON.stringify(r.result.exceptionDetails).slice(0, 800))
  const out = r.result && r.result.result ? r.result.result.value : null
  console.log(JSON.stringify(out, null, 1))
  const ok = out && out.ok === true && out.errs && out.errs.length === 0
  code = ok ? 0 : 1
  try { ws.close() } catch {}
} catch (e) { console.log('SMOKE FEHLER: ' + e.message) }
try { ps.kill() } catch {}
try { srv.close() } catch {}
await sleep(400)
try { fs.rmSync(prof, { recursive: true, force: true }) } catch {}
process.exit(code)

function PAGE_CHECK() { return `(async()=>{
 const sleep=ms=>new Promise(r=>setTimeout(r,ms))
 const out={errs:[]}
 try{
 $('start').click();await sleep(900)
 setPoliceMode(true);await sleep(120)
 // A) Besitzer in der Garage umschreiben
 const c=cars.find(x=>x.ownerName&&!x.police&&!x.tow&&!x.wreck&&x.locked)||cars.find(x=>!x.police&&!x.tow&&!x.wreck)
 if(!c){out.ok=false;out.fail='kein Testauto';out.errs=window.__errs||[];return out}
 c.ownerName='Altbesitzer';c.locked=true;c.missing=false
 c.x=-12.5;c.z=13;c.angle=0;c.body.position.set(c.x,ground(c.x,c.z)-.013,c.z);c.body.rotation.y=0
 Object.assign(c.bounds,{x:c.x,z:c.z,angle:0});refreshCarHitbox(c)
 p.set(-15.6,ground(-15.6,13),13);yaw=Math.atan2(-(c.x-p.x),-(c.z-p.z));await sleep(90)
 const t1=interactionTarget()
 out.regKind=t1?t1.kind:null;out.regText=t1?t1.text:''
 if(t1&&t1.kind==='register')handleMainInteract()
 await sleep(90)
 out.regOwner=c.ownerName;out.regUnlocked=c.locked===false
 c.ownerName='Zweitbesitzer';c.missing=true;c.locked=true;await sleep(60)
 const t2=interactionTarget()
 out.regMissingText=t2?t2.text:''
 if(t2&&t2.kind==='register')actOnTarget(t2)
 await sleep(60)
 out.regCleared=c.missing===false&&c.ownerName==='Du'
 // nicht in der Garage: kein Umschreiben
 p.set(0,ground(0,0),0);await sleep(60)
 out.regOutside=(interactionTarget()||{}).kind!=='register'
 // B) Fremdes Auto stehlen: vermisst + Vermisst-Fall
 let node=null,edge=null
 for(const n of TRAFFIC.nodes){if(n.edges.length&&n.hw>=3){node=n;edge=n.edges[0];break}}
 if(!node){out.ok=false;out.fail='kein Strassenknoten';out.errs=window.__errs||[];return out}
 c.ownerName='Drittbesitzer';c.locked=false;c.missing=false;c.wreck=false;c.disabled=false
 c.x=node.x;c.z=node.z;c.angle=Math.atan2(-edge.dx,-edge.dz)
 c.body.position.set(c.x,ground(c.x,c.z)-.013,c.z);c.body.rotation.y=c.angle
 Object.assign(c.bounds,{x:c.x,z:c.z,angle:c.angle});refreshCarHitbox(c)
 p.set(node.x,ground(node.x,node.z),node.z);await sleep(50)
 const entered=toggleCar(c);await sleep(500)
 out.stoleEntered=!!entered&&driving===c
 out.missingFlag=c.missing===true
 out.caseMissing=policeCase.missing===true
 out.caseField=!!(policeCase.field&&policeCase.field.total>0)
 out.caseState=policeCase.state
 // MP-Snapshot: Bit 256 = vermisst (Auto ist gerade nicht im Snapshot, daher kurz pruefen)
 if(driving===c){toggleCar();out.caseExit=driving!==c;await sleep(120)}
 for(let k=0;k<40&&policeCase.missing!==false;k++)await sleep(100)
 out.caseEnded=policeCase.missing===false
 // Auto wieder abstellen, Vermisst-Flag fuer Snapshot-Test
 c.missing=true;c.ownerName='Snapshotbesitzer'
 let snap=null;try{const w=mpBuildWorld(performance.now());snap=(w.cars||[]).find(e=>e[0]===c.netId)}catch(err){out.syncErr=String(err&&err.message)}
 out.syncMissing=!!(snap&&(snap[4]&256)&&snap[8]==='Snapshotbesitzer')
 c.missing=false;c.ownerName='Du';c.locked=true
 // C) Geschwindigkeit im Wahrscheinlichkeitsfeld
 const csA={field:null},csB={field:null}
 probReset(0,0,{x:0,z:-1},true,{seen:false,newEpoch:true,speed:0},csA)
 probReset(0,0,{x:0,z:-1},true,{seen:false,newEpoch:true,speed:26},csB)
 out.spdA=csA.field.speed;out.spdB=csB.field.speed;out.kA=csA.field.k===undefined?null:+csA.field.k.toFixed(3);out.kB=csB.field.k===undefined?null:+csB.field.k.toFixed(3)
 const cz=f=>{let s=0,zs=0;for(let j=0;j<PS_N;j++)for(let i=0;i<PS_N;i++){const k=i+j*PS_N;if(!f.p[k])continue;s+=f.p[k];zs+=f.p[k]*psCellX(j)}return s?zs/s:0}
 csA.field.origin.t=time-3;csB.field.origin.t=time-3
 psAdvance(csA.field,3);psAdvance(csB.field,3)
 out.aheadSlow=+(-cz(csA.field)).toFixed(2);out.aheadFast=+(-cz(csB.field)).toFixed(2)
 // D) Vorhersagepunkt beim Verfolgen
 c.ownerName='Du';c.locked=false;c.missing=false
 c.x=10;c.z=10;c.angle=0;c.body.position.set(c.x,ground(c.x,c.z)-.013,c.z);Object.assign(c.bounds,{x:c.x,z:c.z,angle:0});refreshCarHitbox(c)
 p.set(c.x,ground(c.x,c.z),c.z)
 out.dEntered=!!toggleCar(c);await sleep(80)
 if(driving){driving.vx=0;driving.vz=-20;driving.speed=20}
 const pv=playerVelocity(true);out.pvS=+pv.s.toFixed(1)
 const it0=policeInterceptTarget(0,p.x+8,p.z),it1=policeInterceptTarget(1,p.x+8,p.z)
 out.lead=+it0.lead.toFixed(2);out.predAhead=+(p.z-it0.z).toFixed(2);out.flankDx=+Math.abs(it1.x-it0.x).toFixed(2)
 driving.vx=0;driving.vz=0;driving.speed=0;playerVelocity(true)
 const itS=policeInterceptTarget(0,p.x+8,p.z);out.leadStop=+itS.lead.toFixed(2);out.predAheadStop=+(p.z-itS.z).toFixed(2)
 if(driving===c)toggleCar();await sleep(150)
 setPoliceMode(false);await sleep(120);setPoliceMode(true);await sleep(120)
 // E) Blockaden: jedes echte Polizeiauto faehrt zum Sperrpunkt und stellt selbst auf
 wanted=2;heat=6;clearPolice();clearBlockades()
 let placed=false,bn=null,be=null,bUnit=null,blockadeCarNet=0,tried=0
 outer: for(const n of TRAFFIC.nodes){
  if(!n.edges.length||n.hw<3)continue
  for(const e of n.edges){
   if(e.to.hw<3)continue
   tried++
   clearPolice();clearBlockades();blockadeT=0
   p.set(n.x,ground(n.x,n.z),n.z);yaw=Math.atan2(-e.dx,-e.dz)
   policeCase.flight={x:e.dx,z:e.dz,t:time,vehicle:true,source:'test',speed:0}
   const sp=pickBlockadeSpot(n.x,n.z,e.dx,e.dz,0)
   if(!sp||!spawnPolice(false)){if(tried>40)break outer;continue}
   const u=policeUnits[policeUnits.length-1]
   if(!u.car){if(tried>40)break outer;continue}
   const fx=Math.sin(sp.ang),fz=Math.cos(sp.ang)
   const sx=sp.x-fx*15,sz=sp.z-fz*15
   u.car.x=sx;u.car.z=sz;u.car.angle=sp.ang+Math.PI;u.car.vx=0;u.car.vz=0
   Object.assign(u.car.bounds,{x:sx,z:sz,angle:u.car.angle});refreshCarHitbox(u.car)
   blockadeT=0;policeBlockadesTick(.016)
   if(!u.barrierGoal){if(tried>40)break outer;continue}
   for(let k=0;k<360&&!u.barrier;k++){time+=1/60;policeTick(1/60)}
   if(u.barrier){
    placed=true;bn=n;be=e;bUnit=u;blockadeCarNet=u.car?u.car.netId:0
    out.blockadeExtraCars=cars.filter(c=>c.police&&!policeUnits.some(x=>x.car===c)&&!c.abandoned).length
    break outer
   }
   if(tried>40)break outer
  }
 }
 out.blockadePlaced=placed;out.blockadeCount=blockades.length;out.blockadeTried=tried
 if(placed){
  const b=blockades[0],unitCar=b.car
  out.blockadeAhead=+((b.x-bn.x)*be.dx+(b.z-bn.z)*be.dz).toFixed(1)
  out.blockadeOnRoad=roadAt(b.x,b.z)
  out.blockadeBoxes=(b.boxes||[]).length;out.blockadeBoxInObs=!!(b.boxes&&b.boxes.every(x=>obstacles.includes(x)))
  out.blockadeCar=!!(unitCar&&unitCar===bUnit.car&&unitCar.police&&cars.includes(unitCar)&&obstacles.includes(unitCar.bounds))
  out.blockadeOwner=!!(b.unit===bUnit)
  out.blockadeNoGhost=(out.blockadeExtraCars===0)
  // Barriere muss quer zur Fahrbahn stehen und ein Auto frontal stoppen
  let minX=1e9,maxX=-1e9,minZ=1e9,maxZ=-1e9
  for(const bx of b.boxes){minX=Math.min(minX,bx.x-bx.w);maxX=Math.max(maxX,bx.x+bx.w);minZ=Math.min(minZ,bx.z-bx.d);maxZ=Math.max(maxZ,bx.z+bx.d)}
  const roadAlongX=Math.abs(be.dx)>=Math.abs(be.dz),fullW=2*Math.min(bn.hw,be.to.hw)
  const acrossSpan=roadAlongX?(maxZ-minZ):(maxX-minX),thinSpan=roadAlongX?(maxX-minX):(maxZ-minZ)
  out.blockadeAcross=acrossSpan>=fullW-2
  out.blockadeThin=thinSpan<=1.2
  let bAlongMax=-1e9,bHit=0
  const fx=Math.sin(b.ang),fz=Math.cos(b.ang)
  const tc={x:b.x-fx*16,z:b.z-fz*16,angle:b.ang+Math.PI,vx:0,vz:0,yawRate:0,steer:0,speed:0}
  for(let i=0;i<300;i++){
   const hit=stepDrive(tc,{throttle:1,brake:0,steer:0,handbrake:false},1/60,b.boxes,{...DRIVE,halfWidth:.95,halfLength:2.0})
   if(hit>bHit)bHit=hit
   const along=(tc.x-b.x)*fx+(tc.z-b.z)*fz
   if(along>bAlongMax)bAlongMax=along
  }
  out.blockadeBlocked=bAlongMax<-.5&&bHit>0
  const box0=b.boxes[0]
  clearBlockades();out.clearEmpty=blockades.length===0&&!obstacles.includes(box0)&&cars.includes(unitCar)
  wanted=0;heat=0;clearPolice();await sleep(60)
  out.clearedByPolice=blockades.length===0&&!cars.some(x=>x.netId===blockadeCarNet)
  let spotOk=false,spotSlow=null,spotFast=null
  for(const n of TRAFFIC.nodes){
   if(spotOk)break
   if(!n.edges.length||n.hw<3)continue
   for(const e of n.edges){
    if(e.to.hw<3)continue
    clearBlockades();p.set(n.x,ground(n.x,n.z),n.z)
    const s0=pickBlockadeSpot(n.x,n.z,e.dx,e.dz,0)
    if(!s0)continue
    const s1=pickBlockadeSpot(n.x,n.z,e.dx,e.dz,30)
    if(!s1)continue
    spotOk=true;spotSlow=s0.target;spotFast=s1.target;break
   }
  }
  clearBlockades()
  out.spotOk=spotOk;out.spotTargetSlow=spotSlow;out.spotTargetFast=spotFast
 }
 // F) Aufraeumen: tote/ausgefallene Polizeiautos verschwinden, keine Tow-Reste
 clearPolice();clearBlockades();wanted=2;heat=6;policeCase.state='dispatch'
 spawnPolice(false);spawnPolice(false);spawnPolice(false)
 const us=policeUnits.slice(-3)
 out.cleanupSetup=us.length===3&&us.every(u=>u.car)
 if(out.cleanupSetup){
  const carIds=us.map(u=>u.car.netId)
  const cs=us.map(u=>u.car)
  us.forEach(u=>abandonPoliceUnit(u))
  out.cleanupAbandoned=us.every(u=>!u.car)&&cs.every(c=>c.abandoned===true&&!c.towRequested&&!towQueue.includes(c))
  policeCleanupTick(true)
  out.cleanupActiveKeeps=cs.every(c=>cars.includes(c))
  policeCleanupTick(false)
  out.cleanupEnded=carIds.every(id=>!cars.some(c=>c.netId===id))&&!obstacles.some(o=>o.car&&carIds.includes(o.car.netId))
 }else{out.cleanupAbandoned=false;out.cleanupActiveKeeps=false;out.cleanupEnded=false}
 // G) Fremde abgestellte Autos bleiben; ausgefallenes Polizeiauto -> Fussbeamte -> tot -> Einheit weg
 c.abandoned=true;c.retiredPolice=false;c.policeCleanupAt=undefined
 policeCleanupTick(false)
 out.foreignAbandonedKept=cars.includes(c)&&!c.retiredPolice
 c.abandoned=false
 clearPolice();clearBlockades();wanted=2;heat=6;policeCase.state='dispatch'
 spawnPolice(false)
 const du=policeUnits[policeUnits.length-1],dc=du&&du.car
 if(dc){
  dc.disabled=true
  policeTick(1/60)
  out.disabledExit=du.car===null&&dc.abandoned===true&&dc.retiredPolice===true&&du.mode==='foot'&&du.officers.length===2&&du.officers.every(o=>o.copState==='foot'&&!o.down&&!o.dead)
  du.officers.forEach(o=>{o.down=true;o.dead=true})
  policeTick(1/60)
  out.disabledUnitGone=!policeUnits.includes(du)
  policeCleanupTick(false)
  out.disabledCarGone=!cars.includes(dc)&&!obstacles.includes(dc.bounds)
 }else{out.disabledExit=false;out.disabledUnitGone=false;out.disabledCarGone=false}
 try{setPoliceMode(false)}catch{}
 out.errs=window.__errs||[]
 out.ok=!!(out.regKind==='register'&&out.regText.includes('Altbesitzer')&&out.regText.includes('→ Du')&&out.regOwner==='Du'&&out.regUnlocked&&out.regMissingText.includes('vermisst')&&out.regCleared&&out.regOutside&&out.stoleEntered&&out.missingFlag&&out.caseMissing&&out.caseField&&out.caseEnded&&out.syncMissing&&out.spdB===26&&out.kB>out.kA&&out.aheadFast>out.aheadSlow+2&&out.pvS>19&&out.lead>=.45&&out.predAhead>8&&out.flankDx>4&&out.predAheadStop<1&&out.blockadePlaced&&out.blockadeCount>=1&&out.blockadeAhead>10&&out.blockadeOnRoad&&out.blockadeBoxes>=4&&out.blockadeBoxInObs&&out.blockadeCar&&out.blockadeOwner&&out.blockadeNoGhost&&out.blockadeAcross&&out.blockadeThin&&out.blockadeBlocked&&out.spotOk&&out.spotTargetFast>out.spotTargetSlow&&out.clearEmpty&&out.clearedByPolice&&out.cleanupSetup&&out.cleanupAbandoned&&out.cleanupActiveKeeps&&out.cleanupEnded&&out.foreignAbandonedKept&&out.disabledExit&&out.disabledUnitGone&&out.disabledCarGone)
 }catch(err){out.fail=String(err&&err.message||err);out.ok=false}
 out.errs=window.__errs||[]
 return out
})()` }
