// Rauchtest fuer den Panzer hinter der Polizeiwache: Modell, Wachen, Ein-/Aussteigen, Fahren, Zielen, Schiessen, Alarm.
// Aufruf: node tests/tank-smoke.mjs [Pfad/zur/RuhrCity.html]
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const target = process.argv[2] ? path.resolve(process.argv[2]) : path.join(root, 'RuhrCity', 'RuhrCity.html')
const dir = path.dirname(target), file = path.basename(target)
const port = 8773, cdpPort = 9353
const chrome = process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const prof = path.join(process.env.TEMP || '/tmp', 'ruhr-tank-smoke-profile')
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
const ps = spawn(chrome, ['--headless=new', '--remote-debugging-port=' + cdpPort, '--user-data-dir=' + prof, '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--autoplay-policy=no-user-gesture-required', '--window-size=1280,800', '--disable-features=WebRtcHideLocalIpsWithMdns', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling', 'about:blank'], { stdio: 'ignore' })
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
 const key=(code,type='keydown')=>window.dispatchEvent(new KeyboardEvent(type,{code}))
 try{
  $('start').click();await sleep(1200)
  setPoliceMode(false);await sleep(120)
  // A) Standort, Modell, Ketten, Wachen
  out.tankPos=[+tank.x.toFixed(2),+tank.z.toFixed(2),+tank.angle.toFixed(3)]
  out.behindStation=tank.x<STATION.x-5&&Math.abs(tank.z-STATION.z)<8
  const bb=new T.Box3().setFromObject(tankGunG)
  out.gunTop=+bb.max.y.toFixed(2)
  out.gunAnchored=bb.max.y<tank.y+2.5&&bb.min.y>tank.y+1.2
  out.muzzleDy=+(tankMuzzle.getWorldPosition(V()).y-(tank.y+1.87)).toFixed(2)
  out.muzzleOk=Math.abs(out.muzzleDy)<.1
  out.trackWrap=!!tankTrackTex&&tankTrackTex.wrapS===T.RepeatWrapping&&tankTrackTex.wrapT===T.RepeatWrapping
  out.trackTex1=!!tankTrackTex
  out.guards=tankGuards.map(o=>({inPeople:people.includes(o),cop:o.isCop,st:o.copState,vis:o.body.visible,gun:!!o.weaponGroup,d:+Math.hypot(o.body.position.x-tank.x,o.body.position.z-tank.z).toFixed(1)}))
  out.guardsOk=out.guards.length===2&&out.guards.every(g=>g.inPeople&&g.cop&&g.st==='guard'&&g.vis&&g.gun&&g.d<6)
  // B) Einsteigen ueber F
  p.set(tank.x,ground(tank.x,tank.z),tank.z+4.4);await sleep(250)
  const t=interactionTarget()
  out.targetKind=t&&t.kind;out.targetText=t&&t.text
  key('KeyF');key('KeyF','keyup');await sleep(220)
  out.entered=tankDrive===true&&!$('tankAim').hidden&&$('reticle').hidden&&!player.body.visible
  out.invHidden=$('inv').hidden===true
  // C) Fahren, Kettenbewegung, Kamera
  const off0=tankTrackTex?tankTrackTex.offset.y:0
  const t0={x:tank.x,z:tank.z,a:tank.angle}
  key('KeyW');await sleep(1600)
  out.afterW={dx:+(tank.x-t0.x).toFixed(2),dz:+(tank.z-t0.z).toFixed(2),spd:+tank.speed.toFixed(2),trackDelta:tankTrackTex?+(tankTrackTex.offset.y-off0).toFixed(3):0,pFollow:Math.hypot(p.x-tank.x,p.z-tank.z)<.2,camDist:+camera.position.distanceTo(tankGroup.position).toFixed(1)}
  out.driveOk=out.afterW.dz<-.6&&out.afterW.spd>1&&Math.abs(out.afterW.trackDelta)>.05&&out.afterW.pFollow&&out.afterW.camDist>7&&out.afterW.camDist<16
  key('KeyD');await sleep(900)
  out.steer={a:+tank.angle.toFixed(3),dx:+(tank.x-t0.x).toFixed(2),steer:+tank.steer.toFixed(2)}
  out.steerOk=out.steer.a<-0.05&&out.steer.steer<-.3
  key('KeyW','keyup');key('KeyD','keyup');await sleep(150)
  // C2) Auf der Stelle wenden (Ketten) mit Kettenbewegung
  key('Space');await sleep(750)
  const pivA=tank.angle,offP=tankTrackTex?tankTrackTex.offset.y:0
  key('KeyA');await sleep(800)
  out.pivot={da:+(tank.angle-pivA).toFixed(2),trackDelta:tankTrackTex?+(tankTrackTex.offset.y-offP).toFixed(3):0,spd:+tank.speed.toFixed(2)}
  out.pivotOk=out.pivot.da>.3&&Math.abs(out.pivot.trackDelta)>.08
  key('KeyA','keyup');key('Space','keyup');await sleep(150)
  // D) Turm und Rohr zielen
  const tur0=tankTurretG.rotation.y
  yaw=-0.9;await sleep(700)
  out.aim={turDelta:+(tankTurretG.rotation.y-tur0).toFixed(2),dist:+tankAimDist.toFixed(1)}
  out.aimOk=Math.abs(out.aim.turDelta)>.2&&out.aim.dist>1
  // E) Schiessen
  window.dispatchEvent(new MouseEvent('mousedown',{button:0}));await sleep(120)
  out.fire={cd:+tank.fireCd.toFixed(2),recoil:+tank.recoil.toFixed(2)}
  out.fireOk=out.fire.cd>.5&&out.fire.recoil>0
  await sleep(2100)
  // F) Aussteigen ueber F
  key('KeyF');key('KeyF','keyup');await sleep(220)
  out.exited=tankDrive===false&&player.body.visible&&$('tankAim').hidden&&Math.hypot(p.x-tank.x,p.z-tank.z)<6
  out.invBack=$('inv').hidden===false
  const g=tankGuards[0],gp=g.body.position;const want=Math.atan2(-(p.x-gp.x),-(p.z-gp.z));let gd=want-g.body.rotation.y;gd=Math.atan2(Math.sin(gd),Math.cos(gd))
  out.guardFace=+gd.toFixed(2);out.guardFaceOk=Math.abs(out.guardFace)<.7
  // G) Alarm: Polizei wird gerufen
  setPoliceMode(true);p.set(tank.x,ground(tank.x,tank.z),tank.z+4.4);await sleep(150)
  const t2=interactionTarget();if(t2&&t2.kind==='tank')actOnTarget(t2)
  await sleep(250)
  out.alarm={entered:tankDrive,wanted,caseState:policeCase.state}
  out.alarmOk=out.alarm.entered&&out.alarm.wanted>=1&&out.alarm.caseState!=='idle'
  if(tankDrive)exitTank()
  setPoliceMode(false);clearPolice();wanted=0;heat=0;await sleep(120)
  // H) Eigene Wachen ueberleben die Panzer-Granate
  const g1=tankGuards[0],gp1=g1.body.position
  const sp={x:p.x,z:p.z};p.set(-90,ground(-90,-90),-90)
  tankExplode(gp1.x,1,gp1.z);await sleep(180)
  out.guardSafe=!g1.down&&!g1.dead
  p.set(sp.x,ground(sp.x,sp.z),sp.z);player.body.position.copy(p)
  await sleep(120)
  // I) Ausgebrannte Autos werden nach dem Feuer abgeschleppt
  const tc=cars.find(c=>c&&!c.police&&!c.tow&&!c.wreck&&!c._scrapped&&!c.towed&&c!==driving&&Math.hypot(c.x-p.x,c.z-p.z)>25&&cars.filter(o=>o!==c&&Math.hypot(o.x-c.x,o.z-c.z)<10).length===0)
  if(tc){explodeCar(tc);const w=wrecks.find(w=>w.c===tc);if(w)w.born=time-20;await sleep(350);out.burntTow=!tc.wreck&&(!!tc.towRequested||!!tc.towed||!!tc._scrapped)}else out.burntTow='no-car'
  out.burntTowOk=out.burntTow!==false
  out.ok=out.behindStation&&out.gunAnchored&&out.muzzleOk&&out.trackWrap&&out.guardsOk&&out.targetKind==='tank'&&out.targetText==='Panzer besteigen'&&out.entered&&out.invHidden&&out.driveOk&&out.steerOk&&out.pivotOk&&out.aimOk&&out.fireOk&&out.exited&&out.invBack&&out.guardFaceOk&&out.alarmOk&&out.guardSafe&&out.burntTowOk
 }catch(e){out.ok=false;out.fail=String(e&&e.stack||e)}
 out.errs=window.__errs||[]
 return out
})()` }
