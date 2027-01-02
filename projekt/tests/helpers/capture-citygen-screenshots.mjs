// Erzeugt die Screenshots fuer den Bericht CityGen 1.2.1:
// Startmenue, je Variante Gebaeudeansicht, Stadtuebersicht, Grundstuecks-
// uebersicht und eine Detailaufnahme (Nahansicht der Innenstadt).
// Aufruf: node tests/helpers/capture-citygen-screenshots.mjs
import fs from 'node:fs'
import path from 'node:path'
import http from 'node:http'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '../..')
const outDir = path.join(root, 'docs/reports/phase-citygen-v1.2.1')
fs.mkdirSync(outDir, { recursive: true })
const chromePath = process.env.CHROME || (fs.existsSync('/tmp/pw-browsers/chromium_headless_shell-1260/chrome-headless-shell-linux64/chrome-headless-shell')
  ? '/tmp/pw-browsers/chromium_headless_shell-1260/chrome-headless-shell-linux64/chrome-headless-shell'
  : 'C:/Program Files/Google/Chrome/Application/chrome.exe')
const port = 8791
const cdpPort = 9371
const prof = path.join(process.env.TEMP || '/tmp', 'ruhr-citygen121-shots-profile')
fs.rmSync(prof, { recursive: true, force: true })
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.json': 'application/json' }
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent((req.url || '/').split('?')[0])
  const f = path.join(root, u)
  if (!f.startsWith(root)) { res.writeHead(403); res.end(); return }
  fs.readFile(f, (e, d) => {
    if (e) { res.writeHead(404); res.end('nf'); return }
    res.writeHead(200, { 'Content-Type': types[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-store' })
    res.end(d)
  })
})
await new Promise((resolve, reject) => { srv.once('error', reject); srv.listen(port, '127.0.0.1', resolve) })
const sleep = ms => new Promise(r => setTimeout(r, ms))
const chrome = spawn(chromePath, [
  '--headless=new', '--remote-debugging-port=' + cdpPort, '--user-data-dir=' + prof,
  '--no-sandbox', '--disable-dev-shm-usage', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader',
  '--ignore-gpu-blocklist', '--no-first-run', '--no-default-browser-check', '--hide-scrollbars',
  '--force-device-scale-factor=1', '--window-size=1440,900', 'about:blank',
], { stdio: 'ignore' })

const variants = [
  { key: 'standard', file: 'standard', seed: 20261218, label: 'Organische Grossstadt (Standard)' },
  { key: 'metropolis', file: 'metropole', seed: 71023, label: 'Ruhr-Metropole' },
  { key: 'gardenCity', file: 'gartenstadt', seed: 42017, label: 'Gartenstadt' },
  { key: 'industryHub', file: 'industriehafen', seed: 90311, label: 'Industrie- und Hafenstadt' },
]
const shots = []
let ws = null
try {
  let wsUrl = null
  for (let i = 0; i < 100 && !wsUrl; i++) {
    try {
      const l = await (await fetch('http://127.0.0.1:' + cdpPort + '/json/list')).json()
      const t = l.find(x => x.type === 'page')
      if (t) wsUrl = t.webSocketDebuggerUrl
    } catch {}
    if (!wsUrl) await sleep(250)
  }
  if (!wsUrl) throw new Error('Chrome-CDP nicht erreichbar')
  ws = new WebSocket(wsUrl)
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej })
  let id = 0
  const pend = new Map()
  const waiters = []
  ws.onmessage = ev => {
    const m = JSON.parse(ev.data)
    if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); return }
    if (m.method) {
      for (let i = waiters.length - 1; i >= 0; i--) {
        if (waiters[i].method === m.method) { waiters[i].resolve(m.params); waiters.splice(i, 1) }
      }
    }
  }
  const send = (method, params = {}) => new Promise(res => { const i = ++id; pend.set(i, res); ws.send(JSON.stringify({ id: i, method, params })) })
  const waitEvent = (method, timeoutMs = 90000) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      const idx = waiters.findIndex(w => w.resolve === done)
      if (idx >= 0) waiters.splice(idx, 1)
      reject(new Error('Timeout Ereignis: ' + method))
    }, timeoutMs)
    const done = params => { clearTimeout(timer); resolve(params) }
    waiters.push({ method, resolve: done })
  })
  const evaluate = async (expression, timeout = 90000) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, timeout })
    if (r.error) throw new Error('CDP Fehler: ' + JSON.stringify(r.error))
    if (r.result && r.result.exceptionDetails) {
      const ex = r.result.exceptionDetails
      throw new Error('Seitenfehler: ' + (ex.exception?.description || ex.text || JSON.stringify(ex)).slice(0, 700))
    }
    return r.result && r.result.result ? r.result.result.value : undefined
  }
  const waitFor = async (expression, timeoutMs, label) => {
    const end = Date.now() + timeoutMs
    let lastErr = null
    while (Date.now() < end) {
      try { if (await evaluate(expression, 15000)) return true } catch (e) { lastErr = e }
      await sleep(250)
    }
    throw new Error('Timeout: ' + label + (lastErr ? ' (' + lastErr.message + ')' : ''))
  }
  const navigate = async url => {
    const loaded = waitEvent('Page.loadEventFired', 90000)
    await send('Page.navigate', { url })
    await loaded
  }
  const shot = async (name, note) => {
    const r = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false })
    const buf = Buffer.from(r.result.data, 'base64')
    fs.writeFileSync(path.join(outDir, name), buf)
    shots.push({ name, bytes: buf.length, note })
    console.error('shot', name, buf.length, note)
  }
  await send('Page.enable')
  await send('Runtime.enable')
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source: `window.__shotErrors=[];(function(){window.addEventListener('error',function(e){window.__shotErrors.push(String(e.message||'error'));});window.addEventListener('unhandledrejection',function(e){window.__shotErrors.push('unhandled: '+String(e.reason));});})();`,
  })
  const base = 'http://127.0.0.1:' + port + '/RuhrCity/'
  const viewerReady = `!!(window.__RUHR_VIEWER__ && window.__RUHR_TRAFFIC__ && window.__RUHR_TRAFFIC__.ready && window.__RUHR_VIEWER__.getCity() && window.__RUHR_VIEWER__.getCity().buildingPlan && window.__RUHR_VIEWER__.getBuildingState().rendered > 0 && window.__RUHR_TRAFFIC__.render.calls > 5)`

  // 1) Startmenue: Schritt "Stadt waehlen" mit Vorschau der organischen Stadt.
  await navigate(base + 'RuhrCity.html')
  await waitFor(`!!(window.__RUHR_MAP__ && window.__RUHR_MAP__.installed && document.getElementById('start') && !document.getElementById('start').disabled)`, 90000, 'Startmenue geladen')
  await evaluate(`(()=>{ const b=[...document.querySelectorAll('#startHome .homeBtn')].find(x=>x.textContent.includes('Singleplayer')); if(b) b.click(); return true })()`)
  await waitFor(`window.__RUHR_MAP__.getStep()==='setup' && !!window.__RUHR_MAP__.getPreview()`, 60000, 'Startmenue Schritt Stadt waehlen')
  await sleep(1600)
  await shot('01-startmenue.png', 'Startmenue, Schritt Stadt waehlen mit 2D-Vorschau und Kennzahlen (CityGen 1.2.1)')

  for (const v of variants) {
    const q = 'vehicles=100&map=organic&variant=' + v.key + '&seed=' + v.seed + '&layer=auto'
    // 2) Gebaeudeansicht (normale 3D-Ansicht)
    await navigate(base + 'traffic-sim.html?' + q)
    await waitFor(viewerReady, 120000, 'Gebaeudeansicht ' + v.key)
    await sleep(1800)
    const info = await evaluate(`(()=>{const v=window.__RUHR_VIEWER__, c=v.getCity(); return {name:c.name, buildings:c.buildingPlan.stats.buildings, sig:c.buildingPlan.signature, version:c.buildingPlan.version, cam:v.getCameraState(), errors:window.__shotErrors.slice()}})()`)
    console.error(' ', v.key, JSON.stringify(info))
    await shot('02-' + v.file + '-gebaeude.png', v.label + ': 3D-Gebaeudeansicht (Building-Plan ' + info.version + ', ' + info.buildings + ' Gebaeude)')
    // 3) Stadtuebersicht
    await evaluate(`(()=>{ const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='Stadtübersicht'); if(!b) return 'kein Button'; b.click(); return 'ok' })()`)
    await waitFor(`window.__RUHR_VIEWER__.isOverviewCamera()===true`, 30000, 'Stadtuebersicht ' + v.key)
    await sleep(1800)
    await shot('03-' + v.file + '-uebersicht.png', v.label + ': Stadtuebersicht mit Gebaeuden')
    // 4) Grundstuecksuebersicht
    await navigate(base + 'traffic-sim.html?' + q + '&parcelView=1')
    await waitFor(viewerReady + ` && window.__RUHR_VIEWER__.isParcelOverview()===true && window.__RUHR_VIEWER__.getParcelState().envelopesVisible===true`, 120000, 'Grundstuecksuebersicht ' + v.key)
    await sleep(1800)
    await shot('04-' + v.file + '-grundstuecke.png', v.label + ': Grundstuecksuebersicht mit Baufenstern und Einrichtungen')
    // 5) Detailaufnahme: normale Ansicht, per Mausrad auf die Innenstadt zoomen
    await navigate(base + 'traffic-sim.html?' + q)
    await waitFor(viewerReady, 120000, 'Detailansicht ' + v.key)
    await sleep(1200)
    await evaluate(`(()=>{ const c=document.querySelector('canvas'); if(!c) return 'kein Canvas'; for (let i=0;i<2;i++) c.dispatchEvent(new WheelEvent('wheel',{deltaY:-560, bubbles:true, cancelable:true})); return 'ok' })()`)
    await sleep(1400)
    const cam = await evaluate('window.__RUHR_VIEWER__.getCameraState()')
    console.error('  detail cam', v.key, JSON.stringify(cam))
    await shot('05-' + v.file + '-detail.png', v.label + ': Nahaufnahme Innenstadt (Reihen, Parteiwand, Dächer)')
  }
  const errs = await evaluate('window.__shotErrors ? window.__shotErrors.slice() : []')
  fs.writeFileSync(path.join(outDir, 'screenshots.json'), JSON.stringify({ generatedAt: new Date().toISOString(), browser: 'Chrome Headless (SwiftShader), 1440x900', shots, pageErrors: errs }, null, 2) + '\n')
  console.error('fertig:', shots.length, 'Screenshots, Fehler:', errs.length)
  try { ws.close() } catch {}
  if (errs.length) process.exitCode = 1
} finally {
  try { chrome.kill() } catch {}
  try { srv.close() } catch {}
  await sleep(300)
  try { fs.rmSync(prof, { recursive: true, force: true }) } catch {}
}
