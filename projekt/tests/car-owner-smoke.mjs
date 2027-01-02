// Rauchtest fuer Auto-Besitzer und Aufknacken (headless Chrome ueber CDP).
// Aufruf: node tests/car-owner-smoke.mjs [Pfad/zur/RuhrCity.html]
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const target = process.argv[2] ? path.resolve(process.argv[2]) : path.join(root, 'RuhrCity', 'RuhrCity.html')
const dir = path.dirname(target), file = path.basename(target)
const port = 8771, cdpPort = 9351
const chrome = process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const prof = path.join(process.env.TEMP || '/tmp', 'ruhr-lock-smoke-profile')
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
  const r = await send('Runtime.evaluate', { expression: PAGE_CHECK(), awaitPromise: true, returnByValue: true, timeout: 40000 })
  if (r.result && r.result.exceptionDetails) throw Error('Seitenfehler: ' + JSON.stringify(r.result.exceptionDetails).slice(0, 600))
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
 $('start').click();await sleep(1000)
 out.cars=cars.length
 const owned=cars.filter(c=>c.locked&&c.ownerName&&!c.police&&!c.tow&&!c.aiTraffic&&!c.wreck&&!c.disabled)
 out.lockedOwned=owned.length
 let c=null
 for(const cand of owned.slice(0,8)){
  const sx=cand.x+3.0*Math.sin(cand.angle),sz=cand.z+3.0*Math.cos(cand.angle)
  p.set(sx,ground(sx,sz),sz);yaw=Math.atan2(-(cand.x-p.x),-(cand.z-p.z));await sleep(80)
  const t=interactionTarget()
  if(t&&t.kind==='lockedcar'&&t.car===cand){c=cand;break}
 }
 if(!c){out.ok=false;out.fail='kein verschlossenes Auto mit Besitzer anvisierbar';out.errs=window.__errs||[];return out}
 out.owner=c.ownerName
 const t1=interactionTarget();out.aimKind=t1.kind;out.aimText=t1.text
 yaw+=Math.PI;await sleep(80)
 const tAway=interactionTarget();out.aimAwayKind=tAway?tAway.kind:null
 yaw-=Math.PI;await sleep(80)
 keys.KeyF=true;await sleep(800);keys.KeyF=false
 out.shortHoldLocked=c.locked===true
 await sleep(80)
 keys.KeyF=true;await sleep(3000);keys.KeyF=false
 await sleep(100)
 out.unlocked=c.locked===false
 const t2=interactionTarget();out.afterKind=t2?t2.kind:null
 handleMainInteract();await sleep(120)
 out.driving=driving===c
 if(driving===c){toggleCar();await sleep(120)}
 out.exited=!driving
 const c2=cars.find(x=>x.locked&&x.ownerName&&!x.police&&!x.tow&&!x.aiTraffic&&!x.wreck&&!x.disabled)
 if(c2&&typeof mpBuildWorld==='function'){
  let e=null
  try{const w=mpBuildWorld(performance.now());e=(w.cars||[]).find(x=>x[0]===c2.netId)}catch(err){out.syncErr=String(err&&err.message)}
  out.syncLock=!!(e&&(e[4]&128)&&e[8]===c2.ownerName)
 }else out.syncLock=false
 out.errs=window.__errs||[]
 out.ok=!!(out.cars>0&&out.lockedOwned>0&&out.aimKind==='lockedcar'&&out.aimText&&out.aimText.includes(out.owner)&&out.aimText.includes('verschlossen')&&out.aimAwayKind!=='lockedcar'&&out.shortHoldLocked&&out.unlocked&&out.afterKind==='car'&&out.driving&&out.exited&&out.syncLock)
 return out
})()` }
