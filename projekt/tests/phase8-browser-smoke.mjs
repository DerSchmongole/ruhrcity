// Phase-8-Browser-Smoke: Startmenue-Map-Auswahl, Legacy-Grid-Spielstart,
// Map-Wechsel ins Startmenue, organische Verkehrsansicht, sauberer Karten-
// wechsel im Viewer (Fahrzeuge/Graph/Ampeln/Debug/Kamera) und Ruckweg.
// Aufruf: node tests/phase8-browser-smoke.mjs
// Chrome ueber CHROME setzen; sonst wird der lokale Headless-Chromium-Pfad genutzt.
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const port = 8788
const cdpPort = 9368
const linuxChrome = '/tmp/pw-browsers/chromium_headless_shell-1260/chrome-headless-shell-linux64/chrome-headless-shell'
const chrome = process.env.CHROME || (fs.existsSync(linuxChrome) ? linuxChrome : 'C:/Program Files/Google/Chrome/Application/chrome.exe')
const prof = path.join(process.env.TEMP || '/tmp', 'ruhr-phase8-smoke-profile')
fs.rmSync(prof, { recursive: true, force: true })
const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.json': 'application/json',
}

const srv = http.createServer((req, res) => {
  const u = decodeURIComponent((req.url || '/').split('?')[0])
  const f = path.join(root, u)
  if (!f.startsWith(root)) { res.writeHead(403); res.end(); return }
  fs.readFile(f, (e, d) => {
    if (e) { res.writeHead(404); res.end('nf'); return }
    res.writeHead(200, { 'Content-Type': types[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-store' })
    res.end(d)
  })
}).listen(port, '127.0.0.1')

const sleep = ms => new Promise(r => setTimeout(r, ms))
const ps = spawn(chrome, [
  '--headless=new', '--remote-debugging-port=' + cdpPort, '--user-data-dir=' + prof,
  '--no-sandbox', '--disable-dev-shm-usage', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader',
  '--ignore-gpu-blocklist', '--no-first-run', '--no-default-browser-check', '--window-size=1280,860', 'about:blank',
], { stdio: 'ignore' })

let code = 1
const report = { ok: false, checks: {}, measurements: {}, errors: [], startedAt: new Date().toISOString() }
try {
  let wsUrl = null
  for (let i = 0; i < 80 && !wsUrl; i++) {
    try {
      const l = await (await fetch('http://127.0.0.1:' + cdpPort + '/json/list')).json()
      const t = l.find(x => x.type === 'page')
      if (t) wsUrl = t.webSocketDebuggerUrl
    } catch {}
    if (!wsUrl) await sleep(250)
  }
  if (!wsUrl) throw Error('Chrome-CDP nicht erreichbar')
  const ws = new WebSocket(wsUrl)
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
  const collectErrors = async label => {
    try {
      const errs = await evaluate('Array.isArray(window.__phase8Errors) ? window.__phase8Errors.slice() : []', 10000)
      if (Array.isArray(errs) && errs.length) report.errors.push({ page: label, errors: errs })
      return errs || []
    } catch { return [] }
  }

  await send('Page.enable')
  await send('Runtime.enable')
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source: `window.__phase8Errors=[];(function(){window.addEventListener('error',function(e){window.__phase8Errors.push(String(e.message||'error')+' @'+String(e.filename||'').split('/').pop()+':'+e.lineno);});window.addEventListener('unhandledrejection',function(e){window.__phase8Errors.push('unhandled: '+String(e.reason));});})();`,
  })

  const base = 'http://127.0.0.1:' + port + '/RuhrCity/'
  // -------------------------------------------------------------------------
  // 1) Startmenue + Legacy-Grid
  // -------------------------------------------------------------------------
  await navigate(base + 'RuhrCity.html')
  await waitFor('!!(window.__ruhrDebug && window.__RUHR_MAP__ && window.__RUHR_MAP__.installed && document.getElementById("start") && !document.getElementById("start").disabled)', 90000, 'Startmenue geladen')
  // Neuer Startbildschirm: Hauptmenue (Singleplayer / Multiplayer / Einstellungen),
  // organische Stadt 1.0.0 ist beim frischen Start vorgewaehlt.
  const homeInitial = await evaluate(`(()=>{
    const m=window.__RUHR_MAP__;
    const home=document.getElementById('startHome'), setup=document.getElementById('startSetup'), settings=document.getElementById('startSettings');
    const sel=m.getSelection();
    const out={
      step:m.getStep(), homeVisible:!!home&&!home.hidden, setupHidden:!!setup&&setup.hidden, settingsHidden:!!settings&&settings.hidden,
      homeButtons:[...document.querySelectorAll('#startHome .homeBtn b')].map(b=>b.textContent),
      selection:{kind:sel.kind,name:sel.name,variant:sel.variant,seed:sel.seed,mapSize:sel.mapSize},
      startText:document.getElementById('start').textContent,
      startDisabled:document.getElementById('start').disabled,
      search:location.search
    };
    document.getElementById('homeSettings').click();
    const qBtns=[...document.querySelectorAll('#startSettings .setOpt[data-q]')];
    const qBefore=qBtns.find(b=>b.classList.contains('active'))?.dataset.q||null;
    const qTarget=qBefore==='0'?'1':'0';
    const qualityBefore=document.getElementById('qualityText').textContent;
    qBtns.find(b=>b.dataset.q===qTarget)?.click();
    const qAfter=qBtns.find(b=>b.classList.contains('active'))?.dataset.q||null;
    const qualityAfter=document.getElementById('qualityText').textContent;
    qBtns.find(b=>b.dataset.q===qBefore)?.click();
    const qualityRestored=document.getElementById('qualityText').textContent;
    const soundBtn=document.getElementById('startSoundBtn'), sound=document.getElementById('sound');
    const offBefore=sound.classList.contains('off');
    const soundLabelBefore=soundBtn.textContent;
    soundBtn.click();
    const offAfter=sound.classList.contains('off');
    const soundLabelAfter=soundBtn.textContent;
    soundBtn.click();
    const offRestored=sound.classList.contains('off');
    out.settings={settingsOpen:!settings.hidden, homeHidden:home.hidden, qCount:qBtns.length, qBefore, qTarget, qAfter, qualityBefore, qualityAfter, qualityRestored, offBefore, offAfter, offRestored, soundLabelBefore, soundLabelAfter};
    document.getElementById('settingsBack').click();
    out.afterBack={step:m.getStep(), homeVisible:!home.hidden, settingsHidden:settings.hidden};
    document.getElementById('homeSolo').click();
    out.afterSolo={step:m.getStep(), homeHidden:home.hidden, setupVisible:!setup.hidden, title:document.getElementById('setupTitle').textContent, note:document.getElementById('setupNote').textContent};
    return out;
  })()`)
  report.checks.homeInitial = homeInitial
  const hs = homeInitial.settings
  if (homeInitial.step !== 'home' || !homeInitial.homeVisible || !homeInitial.setupHidden || !homeInitial.settingsHidden || homeInitial.homeButtons.join('|') !== 'Singleplayer|Multiplayer|Einstellungen' || homeInitial.selection.kind !== 'organic' || homeInitial.selection.variant !== 'metropolis' || homeInitial.selection.seed !== 71023 || homeInitial.selection.name !== 'Ruhr-Metropole' || !homeInitial.startText.includes('ORGANISCHE STADT') || homeInitial.startDisabled || homeInitial.search !== '') {
    throw new Error('Hauptmenue ungueltig: ' + JSON.stringify(homeInitial))
  }
  if (!hs.settingsOpen || !hs.homeHidden || hs.qCount !== 3 || hs.qAfter !== hs.qTarget || hs.qualityAfter === hs.qualityBefore || hs.qualityRestored !== hs.qualityBefore || hs.offAfter === hs.offBefore || hs.offRestored !== hs.offBefore || hs.soundLabelAfter === hs.soundLabelBefore) {
    throw new Error('Einstellungen im Startmenue ungueltig: ' + JSON.stringify(hs))
  }
  if (homeInitial.afterBack.step !== 'home' || !homeInitial.afterBack.homeVisible || !homeInitial.afterBack.settingsHidden || homeInitial.afterSolo.step !== 'setup' || !homeInitial.afterSolo.homeHidden || !homeInitial.afterSolo.setupVisible || !homeInitial.afterSolo.title.includes('Singleplayer') || !homeInitial.afterSolo.note.includes('Organische Stadt')) {
    throw new Error('Schrittwechsel im Startmenue ungueltig: ' + JSON.stringify(homeInitial))
  }

  const menuInitial = await evaluate(`(()=>{
    const m=window.__RUHR_MAP__; const p=m.getPreview(); const c=document.getElementById('mapPreview');
    const legacyBtn=document.querySelector('.mapOpt[data-map="legacy"]');
    if(legacyBtn) legacyBtn.click();
    return {
      clickedLegacy:!!legacyBtn,
      selection:{kind:m.getSelection().kind,name:m.getSelection().name,mapSize:m.getSelection().mapSize},
      previewKind:p&&p.kind, previewRoads:p&&p.roads.length,
      previewData:c?c.toDataURL('image/png').length:0,
      buttons:document.querySelectorAll('.mapOpt').length,
      summary:document.getElementById('mapSummary').textContent,
      startText:document.getElementById('start').textContent,
      startDisabled:document.getElementById('start').disabled,
      mapParamsHidden:document.getElementById('mapParams').hidden,
      step:document.getElementById('startSetup').hidden?'hidden':'setup',
      renderProbe:(()=>{try{renderer.render(scene,camera);const i=renderer.info.render;return {calls:i.calls,tris:Math.round(i.triangles)}}catch(e){return {error:String(e)}}})()
    };
  })()`)
  report.checks.legacyMenu = menuInitial
  if (!menuInitial.clickedLegacy || menuInitial.selection.kind !== 'legacy' || menuInitial.buttons !== 2 || menuInitial.previewRoads < 10 || menuInitial.previewData < 2000 || !menuInitial.summary.includes('Legacy-Grid')) {
    throw new Error('Startmenue Legacy-Zustand ungueltig: ' + JSON.stringify(menuInitial))
  }
  await evaluate('window.renderer.render = () => {}; true')
  const legacy = await evaluate(`(async()=>{
    const sleep=ms=>new Promise(r=>setTimeout(r,ms));
    const d=window.__ruhrDebug;
    d.setView(12, -18, 1.0, -0.1);
    const pos0={x:d.playerPos.x,z:d.playerPos.z};
    const start=document.getElementById('start'); start.click();
    const end=performance.now()+25000;
    while(performance.now()<end && !(d.running && d.frameCount>1 && d.cars.length>0)) await sleep(50);
    const initialCars=d.cars.filter(c=>c&&typeof c.x==='number').map(c=>({x:c.x,z:c.z}));
    await sleep(1400);
    const moved=d.cars.filter(c=>c&&typeof c.x==='number').map(c=>({x:c.x,z:c.z}));
    const movedCount=Math.min(initialCars.length,moved.length) ? initialCars.slice(0,Math.min(initialCars.length,moved.length)).filter((c,i)=>moved[i]&&(Math.abs(c.x-moved[i].x)>0.01||Math.abs(c.z-moved[i].z)>0.01)).length : 0;
    // Echte Steuerung/Kamera: KeyW ueber window.onkeydown ausloesen und Bewegung messen.
    const key=(type,code)=>window.dispatchEvent(new KeyboardEvent(type,{code,key:code==='KeyW'?'w':'',bubbles:true}));
    const camBefore={x:camera.position.x,y:camera.position.y,z:camera.position.z};
    const pBefore={x:d.playerPos.x,z:d.playerPos.z};
    key('keydown','KeyW');
    await sleep(900);
    key('keyup','KeyW');
    await sleep(120);
    const pAfter={x:d.playerPos.x,z:d.playerPos.z};
    const playerMoved=Math.hypot(pAfter.x-pBefore.x,pAfter.z-pBefore.z);
    const cameraMoved=Math.hypot(camera.position.x-camBefore.x,camera.position.y-camBefore.y,camera.position.z-camBefore.z);
    const out={
      running:d.running, cars:d.cars.length, people:d.people.length,
      trafficNodes:d.traffic?d.traffic.nodes.length:0,
      patrolRoute:d.patrolRoute?d.patrolRoute.length:0,
      mapSignals:d.map&&d.map.signals?d.map.signals.length:0,
      pos:d.playerPos, pos0, movedCount,
      playerMoved:+playerMoved.toFixed(3), cameraMoved:+cameraMoved.toFixed(3),
      posAfterInput:pAfter, camBefore, camAfter:{x:camera.position.x,y:camera.position.y,z:camera.position.z},
      cameraOk:typeof d.updateCamera==='function' && Math.abs(camera.position.x)>0.001,
      physicsApi:typeof d.damageCar==='function' && typeof d.buildRealGeo==='function',
      frameCount:d.frameCount,
      startHidden:document.getElementById('screen').hidden,
      hudVisible:!document.getElementById('hud').hidden
    };
    if(!out.running){out.fail='Spiel nicht gestartet';return out}
    d.pause();
    out.pauseMenuVisible=!document.getElementById('pauseMenu').hidden;
    out.pmMapExists=!!document.getElementById('pmMap');
    return out;
  })()`)
  report.checks.legacyGame = legacy
  if (!legacy.running || legacy.cars < 1 || legacy.trafficNodes < 4 || legacy.movedCount < 1 || legacy.playerMoved < 0.1 || legacy.cameraMoved < 0.05 || !legacy.cameraOk || !legacy.physicsApi || !legacy.pauseMenuVisible || !legacy.pmMapExists) {
    throw new Error('Legacy-Spielpruefung fehlgeschlagen: ' + JSON.stringify(legacy))
  }
  await collectErrors('legacy')

  // Karte wechseln aus der Pause -> Neuladen des Startmenues
  const reloaded = waitEvent('Page.loadEventFired', 90000)
  await evaluate('document.getElementById("pmMap").click(); true')
  await reloaded
  await waitFor('!!(window.__RUHR_MAP__ && window.__ruhrDebug && document.getElementById("start") && !document.getElementById("start").disabled)', 90000, 'Startmenue nach Map-Wechsel')
  const afterSwitchToMenu = await evaluate(`({kind:window.__RUHR_MAP__.getSelection().kind, running:window.__ruhrDebug.running, search:location.search, startHidden:document.getElementById('screen').hidden, step:window.__RUHR_MAP__.getStep(), homeVisible:!document.getElementById('startHome').hidden, setupHidden:document.getElementById('startSetup').hidden})`)
  report.checks.returnToMenu = afterSwitchToMenu
  if (afterSwitchToMenu.kind !== 'legacy' || afterSwitchToMenu.running !== false || !afterSwitchToMenu.search.includes('mapMenu=1') || afterSwitchToMenu.step !== 'home' || !afterSwitchToMenu.homeVisible || !afterSwitchToMenu.setupHidden) {
    throw new Error('Rueckkehr ins Startmenue fehlgeschlagen: ' + JSON.stringify(afterSwitchToMenu))
  }
  await collectErrors('menu-return')

  // Organische Karte im Startmenue waehlen, Parameter/Seed/Vorschau pruefen
  const organicMenu = await evaluate(`(async()=>{
    const sleep=ms=>new Promise(r=>setTimeout(r,ms));
    const home=document.getElementById('startHome'), setup=document.getElementById('startSetup');
    const homeVisibleBefore=!home.hidden;
    const stepBefore=window.__RUHR_MAP__.getStep();
    document.getElementById('homeSolo').click();
    const setupVisible=!setup.hidden && home.hidden;
    document.querySelector('.mapOpt[data-map="organic"]').click();
    const m=window.__RUHR_MAP__;
    let end=performance.now()+12000;
    while(performance.now()<end && !(m.getPreview() && m.getPreview().kind==='organic')) await sleep(50);
    const sel=m.getSelection(); const p=m.getPreview();
    const c=document.getElementById('mapPreview');
    const out={
      selection:{kind:sel.kind,name:sel.name,variant:sel.variant,mapSize:sel.mapSize,seed:sel.seed,params:sel.params},
      preview:{roads:p&&p.roads.length,garages:p&&p.garages.length,stats:p&&p.stats,signature:p&&p.signature},
      parcelStats:p&&p.parcelStats?{version:p.parcelStats.version,signature:p.parcelStats.signature,parcels:p.parcelStats.parcels,blocksWithParcels:p.parcelStats.blocksWithParcels,blocks:p.parcelStats.blocks,facilities:p.parcelStats.facilities,totalArea:p.parcelStats.totalArea}:null,
      buildingStats:p&&p.buildingStats?{version:p.buildingStats.version,signature:p.buildingStats.signature,buildings:p.buildingStats.buildings,builtParcels:p.buildingStats.builtParcels,buildableParcels:p.buildingStats.buildableParcels,unplaced:p.buildingStats.unplaced,publicBuildings:p.buildingStats.publicBuildings}:null,
      previewData:c.toDataURL('image/png').length,
      summary:document.getElementById('mapSummary').textContent,
      statsText:document.getElementById('mapStats').textContent,
      seedValue:document.getElementById('mapSeed').value,
      sizeValue:document.getElementById('mapSize').value,
      variantValue:document.getElementById('mapVariant').value,
      mapParamsHidden:document.getElementById('mapParams').hidden,
      inputCount:document.querySelectorAll('#mapParams input').length,
      search:location.search,
      startText:document.getElementById('start').textContent,
      homeVisibleBefore, setupVisible, stepBefore, stepAfter:window.__RUHR_MAP__.getStep(),
      setupTitle:document.getElementById('setupTitle').textContent,
      setupNote:document.getElementById('setupNote').textContent,
      previewNote:document.getElementById('mapPreviewNote').textContent
    };
    // Varianten-/Seed-Wechsel ueber die UI-API
    m.setSelection({kind:'organic',variant:'gardenCity',seed:4242});
    end=performance.now()+12000;
    while(performance.now()<end && !(m.getPreview() && m.getPreview().variant==='gardenCity' && m.getPreview().seed===4242)) await sleep(50);
    const sel2=m.getSelection();
    out.afterVariant={variant:sel2.variant,seed:sel2.seed,mapSize:sel2.mapSize,seedValue:document.getElementById('mapSeed').value,sizeValue:document.getElementById('mapSize').value,search:location.search,previewKey:m.getPreview()&&m.getPreview().key,parcelSig:(()=>{const t=document.getElementById('mapStats').textContent;const i=t.indexOf('Grundstuecksplan ');if(i<0)return null;const r=t.slice(i+16);const lp=r.indexOf('(');const rp=r.indexOf(')',lp);return lp>=0&&rp>lp?r.slice(lp+1,rp):null})(),buildingSig:(()=>{const t=document.getElementById('mapStats').textContent;const i=t.indexOf('Gebaeudeplan ');if(i<0)return null;const r=t.slice(i+13);const lp=r.indexOf('(');const rp=r.indexOf(')',lp);return lp>=0&&rp>lp?r.slice(lp+1,rp):null})()};
    // Fuer den Start wieder die Metropole waehlen
    m.setSelection({kind:'organic',variant:'metropolis',seed:71023});
    end=performance.now()+12000;
    while(performance.now()<end && !(m.getPreview() && m.getPreview().variant==='metropolis' && m.getPreview().seed===71023)) await sleep(50);
    out.finalSelection={kind:m.getSelection().kind,variant:m.getSelection().variant,seed:m.getSelection().seed,mapSize:m.getSelection().mapSize};
    out.startTextFinal=document.getElementById('start').textContent;
    return out;
  })()`)
  report.checks.organicMenu = organicMenu
  if (!organicMenu.homeVisibleBefore || organicMenu.stepBefore !== 'home' || !organicMenu.setupVisible || organicMenu.stepAfter !== 'setup' || !organicMenu.setupTitle.includes('Singleplayer') || !organicMenu.setupNote.includes('Organische Stadt') || organicMenu.selection.kind !== 'organic' || organicMenu.selection.variant !== 'metropolis' || organicMenu.preview.roads < 100 || organicMenu.preview.garages < 2 || organicMenu.mapParamsHidden || organicMenu.inputCount < 10 || organicMenu.afterVariant.variant !== 'gardenCity' || organicMenu.afterVariant.seed !== 4242 || !organicMenu.afterVariant.search.includes('variant=gardenCity') || organicMenu.finalSelection.variant !== 'metropolis' || !organicMenu.startTextFinal.includes('ORGANISCHE STADT')) {
    throw new Error('Organische Map-Auswahl im Startmenue ungueltig: ' + JSON.stringify(organicMenu))
  }
  // CityGen 1.1: Grundstueckskennzahlen in der 2D-Vorschau des Startmenues.
  const mps = organicMenu.parcelStats
  if (!mps || mps.version !== 'parcel-plan-1.2' || !/^parcel-[0-9a-f]{8}$/.test(mps.signature) || !(mps.parcels > 0) || !(mps.facilities > 0) || mps.blocksWithParcels > mps.blocks || !organicMenu.statsText.includes('Grundstuecke auf') || !organicMenu.statsText.includes('reservierte Einrichtungsgrundstuecke') || !organicMenu.statsText.includes(mps.signature) || !organicMenu.previewNote.includes('Stadtversion 1.2.1') || !organicMenu.previewNote.includes(mps.parcels + ' Grundstuecke') || !organicMenu.setupNote.includes('1.2.1') || !organicMenu.afterVariant.parcelSig || organicMenu.afterVariant.parcelSig === mps.signature) {
    throw new Error('Grundstueckskennzahlen im Startmenue ungueltig: ' + JSON.stringify({ parcelStats: mps, statsText: organicMenu.statsText, previewNote: organicMenu.previewNote, afterVariant: organicMenu.afterVariant }))
  }
  // CityGen 1.2: Gebaeudekennzahlen in der 2D-Vorschau des Startmenues.
  const mbs = organicMenu.buildingStats
  if (!mbs || mbs.version !== 'building-plan-1.2.2' || !/^build-[0-9a-f]{8}$/.test(mbs.signature) || !(mbs.buildings > 0) || mbs.builtParcels !== mbs.buildings || mbs.builtParcels + mbs.unplaced > mbs.buildableParcels || !(mbs.publicBuildings && mbs.publicBuildings.university >= 1) || !organicMenu.statsText.includes('Gebaeude auf') || !organicMenu.statsText.includes('bebaubaren Grundstuecken') || !organicMenu.statsText.includes('building-plan-1.2.2') || !organicMenu.statsText.includes(mbs.signature) || !organicMenu.previewNote.includes(mbs.buildings + ' Gebaeude') || !organicMenu.afterVariant.buildingSig || organicMenu.afterVariant.buildingSig === mbs.signature) {
    throw new Error('Gebaeudekennzahlen im Startmenue ungueltig: ' + JSON.stringify({ buildingStats: mbs, statsText: organicMenu.statsText, previewNote: organicMenu.previewNote, afterVariant: organicMenu.afterVariant }))
  }

  // Start -> organische Verkehrsansicht
  const viewerLoaded = waitEvent('Page.loadEventFired', 90000)
  await evaluate('document.getElementById("start").click(); true')
  await viewerLoaded
  await waitFor('!!(window.__RUHR_VIEWER__ && window.__RUHR_TRAFFIC__ && window.__RUHR_TRAFFIC__.ready && window.__RUHR_VIEWER__.getSimulation())', 90000, 'Organische Verkehrsansicht geladen')
  await waitFor('window.__RUHR_TRAFFIC__.time > 0 && window.__RUHR_TRAFFIC__.render.calls > 0', 60000, 'Verkehrsansicht rendert und simuliert')
  await sleep(1200)
  const viewerInitial = await evaluate(`(()=>{
    const v=window.__RUHR_VIEWER__, t=window.__RUHR_TRAFFIC__, sim=v.getSimulation(), city=v.getCity();
    const perf=v.getPerformance(); const dbg=v.getDebugSystem(); const link=document.querySelector('.map-link');
    const c=document.querySelector('.map-preview');
    return {
      ready:t.ready, map:t.map, vehicles:t.vehicles, targetVehicles:t.targetVehicles,
      cityValid:city.validation.valid, roads:city.stats.roads, lanes:city.stats.lanes, intersections:city.stats.intersections,
      parkingSpots:city.parkingSpots.length, garages:city.parkingGarages.length,
      simAgents:sim.agents.length, graphLanes:sim.graph.laneById.size,
      signals:{heads:sim.signalSystem.getSignalHeads().length, controllers:sim.signalSystem.getSignalControllers().length, lampStates:t.signals.lampStates, graph:t.signals.graph},
      parking:t.parking,
      layer:v.getLayerState()&&v.getLayerState().activeLayer,
      linkHref:link?link.getAttribute('href'):null,
      previewData:c?c.toDataURL('image/png').length:0,
      panelTitle:document.querySelector('#panel h1')?.textContent,
      panelText:document.getElementById('panel').textContent.includes('Karte laden'),
      fps:perf.viewer.fps, stepMsAvg:perf.sim.stepMsAvg, stepMsMax:perf.sim.stepMsMax,
      render:t.render, diagnostics:v.getDiagnostics(true)?{healthy:v.getDiagnostics().healthy, summary:v.getDiagnostics().summary}:null,
      deadlocks:v.getDeadlockAnalysis(true)?v.getDeadlockAnalysis().summary:null,
      debugEnabled:dbg.enabled,
      playMode:t.playMode, driving:v.isDriving(), player:t.player, playerState:v.getPlayerState(),
      driveButton:[...document.querySelectorAll('#panel button')].find(b=>b.textContent==='Fahren beenden'||b.textContent==='Selbst fahren')?.textContent||null,
      driveHudHidden:document.querySelector('.drive-hud')?document.querySelector('.drive-hud').hidden:null,
      parcel:v.getParcelState(),
      parcelPlan:t.parcelPlan,
      parcelBoxText:document.querySelector('.parcel-box')?.textContent||'',
      parcelLegendRows:document.querySelectorAll('.parcel-legend-row').length,
      parcelFacilitiesText:document.querySelector('.parcel-facilities')?.textContent||'',
      search:location.search,
      errors:window.__phase8Errors.slice()
    };
  })()`)
  report.checks.viewerInitial = viewerInitial
  report.measurements.browser100 = {
    vehicles: viewerInitial.vehicles, fps: viewerInitial.fps, stepMsAvg: viewerInitial.stepMsAvg, stepMsMax: viewerInitial.stepMsMax,
    renderCalls: viewerInitial.render.calls, triangles: viewerInitial.render.triangles,
  }
  if (!viewerInitial.ready || viewerInitial.map.kind !== 'organic' || viewerInitial.map.variant !== 'metropolis' || viewerInitial.vehicles !== 100 || !viewerInitial.cityValid || viewerInitial.roads < 100 || viewerInitial.lanes < 1000 || viewerInitial.garages < 2 || viewerInitial.parkingSpots < 20 || viewerInitial.signals.heads < 1 || !viewerInitial.linkHref?.includes('RuhrCity.html?mapMenu=1') || !viewerInitial.linkHref?.includes('variant=metropolis') || !viewerInitial.linkHref?.includes('seed=71023') || viewerInitial.linkHref?.includes('play=') || viewerInitial.previewData < 2000 || !viewerInitial.search.includes('vehicles=100') || !viewerInitial.search.includes('play=1') || viewerInitial.diagnostics?.healthy !== true) {
    throw new Error('Organische Verkehrsansicht ungueltig: ' + JSON.stringify(viewerInitial))
  }
  if (viewerInitial.playMode !== true || viewerInitial.driving !== true || viewerInitial.driveButton !== 'Fahren beenden' || viewerInitial.driveHudHidden !== false || !viewerInitial.player || !viewerInitial.player.spawn || !viewerInitial.player.spawn.laneId || !viewerInitial.playerState || !Number.isFinite(viewerInitial.playerState.x) || Math.abs(viewerInitial.playerState.speedKmh) > 0.01) {
    throw new Error('Fahrmodus im Viewer nicht aktiv: ' + JSON.stringify({ playMode: viewerInitial.playMode, driving: viewerInitial.driving, driveButton: viewerInitial.driveButton, driveHudHidden: viewerInitial.driveHudHidden, player: viewerInitial.player }))
  }
  // CityGen 1.1: Grundstuecke sind in der normalen 3D-Ansicht sichtbar und dokumentiert.
  const pv0 = viewerInitial.parcel
  if (!pv0 || pv0.version !== 'parcel-plan-1.2' || !/^parcel-[0-9a-f]{8}$/.test(pv0.signature) || !(pv0.count > 0) || !(pv0.rendered > 0) || pv0.visible !== true || pv0.overview !== false || pv0.buildingsHidden !== false || pv0.thickEdgesVisible !== false || pv0.envelopesVisible !== false || !(pv0.fillOpacity > 0.15 && pv0.fillOpacity < 0.35) || !(pv0.facilities >= 15) || !(pv0.blocksWithParcels > 0) || pv0.blocksWithParcels > pv0.blocks || !viewerInitial.parcelPlan || viewerInitial.parcelPlan.signature !== pv0.signature || viewerInitial.parcelPlan.parcels !== pv0.count || !viewerInitial.parcelBoxText.includes('Grundstücke anzeigen') || !viewerInitial.parcelBoxText.includes('Grundstücksübersicht') || !viewerInitial.parcelBoxText.includes(pv0.signature) || viewerInitial.parcelBoxText.includes('wird geladen') || !(viewerInitial.parcelLegendRows >= 1) || !viewerInitial.parcelFacilitiesText.includes('Universität') || viewerInitial.errors.length) {
    throw new Error('Grundstuecksanzeige im Viewer ungueltig: ' + JSON.stringify({ parcel: pv0, parcelPlan: viewerInitial.parcelPlan, box: viewerInitial.parcelBoxText.slice(0, 300), legendRows: viewerInitial.parcelLegendRows, facilities: viewerInitial.parcelFacilitiesText.slice(0, 200), errors: viewerInitial.errors }))
  }

  // -------------------------------------------------------------------------
  // 1b) Fahrmodus "Selbst fahren": Gas, Lenkung, HUD, Reset und Beenden
  // -------------------------------------------------------------------------
  const driveResult = await evaluate(`(async()=>{
    const sleep=ms=>new Promise(r=>setTimeout(r,ms));
    const v=window.__RUHR_VIEWER__, t=()=>window.__RUHR_TRAFFIC__;
    const key=(type,code)=>window.dispatchEvent(new KeyboardEvent(type,{code,bubbles:true}));
    const waitUntil=(fn,ms)=>new Promise(res=>{const end=performance.now()+ms;const tick=()=>{if(fn()||performance.now()>=end)res(fn());else setTimeout(tick,60)};tick()});
    const p0=v.getPlayerState();
    const cam0={x:p0.camera.x,y:p0.camera.y,z:p0.camera.z};
    // Gas bis mindestens 4 m Fahrstrecke (unabhaengig von der Bildrate)
    key('keydown','KeyW');
    await waitUntil(()=>v.getPlayerState().odometer>=4,15000);
    const p1=v.getPlayerState();
    // Rechts lenken bis der Kurs um mindestens 0,18 rad gedreht ist
    key('keydown','KeyD');
    await waitUntil(()=>v.getPlayerState().heading-p1.heading>=0.18,8000);
    const p2=v.getPlayerState();
    key('keyup','KeyD');
    key('keyup','KeyW');
    await sleep(500);
    const p3=v.getPlayerState();
    const hud=document.querySelector('.drive-hud');
    const speedEl=document.querySelector('.drive-speed');
    // Handbremse (Leertaste) stoppt das Fahrzeug
    key('keydown','Space');
    await waitUntil(()=>Math.abs(v.getPlayerState().speedKmh)<1,8000);
    const p4=v.getPlayerState();
    key('keyup','Space');
    // R setzt an den Startpunkt zurueck
    key('keydown','KeyR'); key('keyup','KeyR');
    await sleep(250);
    const p5=v.getPlayerState();
    return {
      p0:{x:p0.x,z:p0.z,spawn:p0.spawn,cam:cam0},
      p1:{x:p1.x,z:p1.z,speedKmh:p1.speedKmh,odometer:p1.odometer,collisions:p1.collisions,cam:p1.camera,
          moved:Math.hypot(p1.x-p0.x,p1.z-p0.z),camMoved:Math.hypot(p1.camera.x-cam0.x,p1.camera.y-cam0.y,p1.camera.z-cam0.z)},
      headingDelta:p2.heading-p1.heading, steer:p2.steer, turnMoved:Math.hypot(p2.x-p1.x,p2.z-p1.z),
      p3Speed:p3.speedKmh, p4Speed:p4.speedKmh, p4Gear:document.querySelector('.drive-gear')?.textContent,
      resetDist:Math.hypot(p5.x-p0.spawn.x,p5.z-p0.spawn.z), resetCollisions:p5.collisions,
      hudHidden:hud?hud.hidden:null, hudSpeed:speedEl?speedEl.textContent:null,
      layer:v.getLayerState().activeLayer, mapKind:t().map.kind, search:location.search,
      tPlayer:t().player?{x:t().player.x,z:t().player.z}:null,
      errors:window.__phase8Errors.slice()
    };
  })()`)
  report.checks.driveMode = driveResult
  if (!(driveResult.p1.speedKmh > 15) || !(driveResult.p1.moved > 3) || !(driveResult.p1.camMoved > 0.3) || !(driveResult.headingDelta > 0.1) || !(driveResult.steer > 0.05) || !(driveResult.turnMoved > 0.2) || !(driveResult.p3Speed > 3) || !(driveResult.p4Speed < 1) || !(driveResult.resetDist < 0.05) || driveResult.resetCollisions !== 0 || driveResult.hudHidden !== false || !(Number(driveResult.hudSpeed) >= 0) || driveResult.layer !== 0 || driveResult.mapKind !== 'organic' || !driveResult.search.includes('play=1') || driveResult.errors.length) {
    throw new Error('Fahrmodus-Pruefung fehlgeschlagen: ' + JSON.stringify(driveResult))
  }
  await collectErrors('drive-mode')

  // -------------------------------------------------------------------------
  // 1c) Grundstuecksansicht: Sichtbarkeit, Uebersicht, Stadtuebersicht, Fahrmodus
  // -------------------------------------------------------------------------
  const parcelResult = await evaluate(`(async()=>{
    const sleep=ms=>new Promise(r=>setTimeout(r,ms));
    const v=window.__RUHR_VIEWER__, tr=()=>window.__RUHR_TRAFFIC__;
    const out={};
    out.initial=v.getParcelState();
    const sigBefore=v.getCity().parcelPlan.signature;
    const cb=document.querySelector('.parcel-box input[type=checkbox]');
    out.checkboxChecked=cb?cb.checked:null;
    cb.click(); await sleep(400);
    out.off=v.getParcelState();
    out.offSearch=location.search;
    cb.click(); await sleep(400);
    out.on=v.getParcelState();
    out.onSearch=location.search;
    const ovBtn=[...document.querySelectorAll('#panel button')].find(b=>b.textContent==='Grundstücksübersicht');
    out.ovBtnFound=!!ovBtn;
    ovBtn.click();
    // Kamera faehrt weich in die Uebersicht; im Software-Renderer pro Frame begrenzt, daher auf das Einpendeln warten.
    let end=performance.now()+14000;
    while(performance.now()<end && !(v.getParcelState().overview && v.getParcelState().thickEdgesVisible && !v.isDriving() && ((v.getCameraState()&&v.getCameraState().distance)||0)>1900*0.95 && ((v.getCameraState()&&v.getCameraState().polar)||1)<0.45)) await sleep(150);
    await sleep(350);
    out.overview={p:v.getParcelState(), cam:v.getCameraState(), driving:v.isDriving(), search:location.search, layerText:document.querySelector('.layer-now')?.textContent||'', ovActive:ovBtn.classList.contains('active'), bodyText:document.querySelector('.parcel-box')?.textContent||'', thick:!!tr() && !!window.__RUHR_TRAFFIC__};
    v.showOverview(); await sleep(1000);
    out.stadt={p:v.getParcelState(), cam:v.getCameraState(), search:location.search, isOverview:v.isOverviewCamera(), layerText:document.querySelector('.layer-now')?.textContent||''};
    v.setParcelOverview(true); await sleep(800);
    out.again=v.getParcelState();
    v.startDriving(); await sleep(1100);
    out.driving={p:v.getParcelState(), cam:v.getCameraState(), driving:v.isDriving(), search:location.search, player:v.getPlayerState()};
    out.sameSignature=v.getCity().parcelPlan.signature===sigBefore;
    out.errors=window.__phase8Errors.slice();
    return out;
  })()`)
  report.checks.parcelView = parcelResult
  const pvOff = parcelResult.off, pvOv = parcelResult.overview.p, pvSt = parcelResult.stadt.p, pvDr = parcelResult.driving.p
  if (parcelResult.checkboxChecked !== true || parcelResult.initial.visible !== true || parcelResult.initial.overview !== false || pvOff.visible !== false || pvOff.overview !== false || pvOff.buildingsHidden !== false || !parcelResult.offSearch.includes('parcels=0') || parcelResult.on.visible !== true || parcelResult.onSearch.includes('parcels=0') || !parcelResult.ovBtnFound) {
    throw new Error('Grundstuecke ein-/ausblenden fehlgeschlagen: ' + JSON.stringify({ checkboxChecked: parcelResult.checkboxChecked, initial: parcelResult.initial, off: pvOff, on: parcelResult.on, offSearch: parcelResult.offSearch, onSearch: parcelResult.onSearch, ovBtnFound: parcelResult.ovBtnFound }))
  }
  if (pvOv.overview !== true || pvOv.visible !== true || pvOv.buildingsHidden !== true || pvOv.thickEdgesVisible !== true || pvOv.envelopesVisible !== true || !(pvOv.fillOpacity > 0.55) || parcelResult.overview.driving !== false || parcelResult.overview.search.includes('play=1') || parcelResult.overview.search.includes('parcelView=1') === false || parcelResult.overview.ovActive !== true || !parcelResult.overview.layerText.includes('Grundstücksübersicht') || parcelResult.overview.cam.parcelOverview !== true || parcelResult.overview.cam.overviewCamera !== false || !(parcelResult.overview.cam.distance >= 1900 * 0.92) || !(parcelResult.overview.cam.polar < 0.5) || !parcelResult.overview.bodyText.includes('Grundstück') || !parcelResult.overview.thick) {
    throw new Error('Grundstuecksuebersicht fehlgeschlagen: ' + JSON.stringify({ state: pvOv, overview: { ...parcelResult.overview, bodyText: parcelResult.overview.bodyText.slice(0, 160) } }))
  }
  if (pvSt.overview !== false || pvSt.buildingsHidden !== false || pvSt.thickEdgesVisible !== false || pvSt.envelopesVisible !== false || parcelResult.stadt.isOverview !== true || parcelResult.stadt.search.includes('parcelView=1') || parcelResult.stadt.search.includes('play=1') || parcelResult.stadt.cam.parcelOverview !== false || parcelResult.stadt.cam.overviewCamera !== true || !parcelResult.stadt.layerText.includes('Stadtübersicht')) {
    throw new Error('Stadtuebersicht nach Grundstuecksuebersicht fehlgeschlagen: ' + JSON.stringify({ state: pvSt, stadt: parcelResult.stadt }))
  }
  if (parcelResult.again.overview !== true || pvDr.overview !== false || pvDr.visible !== true || pvDr.buildingsHidden !== false || pvDr.overview === true || parcelResult.driving.driving !== true || !parcelResult.driving.search.includes('play=1') || parcelResult.driving.search.includes('parcelView=1') || !parcelResult.driving.player || !parcelResult.driving.player.playing || parcelResult.driving.player.collisions !== 0 || parcelResult.driving.cam.parcelOverview !== false || parcelResult.driving.cam.playMode !== true || parcelResult.sameSignature !== true || parcelResult.errors.length) {
    throw new Error('Fahrmodus nach Grundstuecksuebersicht fehlgeschlagen: ' + JSON.stringify({ again: parcelResult.again, driving: parcelResult.driving, sameSignature: parcelResult.sameSignature, errors: parcelResult.errors }))
  }
  await collectErrors('parcel-view')

  // -------------------------------------------------------------------------
  // 2) Sauberer Map-Wechsel im Viewer (organisch -> organisch)
  // -------------------------------------------------------------------------
  const switchResult = await evaluate(`(async()=>{
    const sleep=ms=>new Promise(r=>setTimeout(r,ms));
    const v=window.__RUHR_VIEWER__, tr=()=>window.__RUHR_TRAFFIC__;
    const old={sim:v.getSimulation(),city:v.getCity(),graph:v.getSimulation().graph,signals:v.getSimulation().signalSystem,parking:v.getSimulation().parkingManager,signature:v.getCity().signature,firstAgent:v.getSimulation().agents[0]&&v.getSimulation().agents[0].id,oldLane:[...v.getSimulation().graph.laneById.keys()][0],preview:document.querySelector('.map-preview').toDataURL('image/png').length};
    v.setDebugEnabled(true);
    v.setDebugFocus('lane', old.oldLane);
    v.setVehicleCount(50);
    const beforeFocus=v.getDebugSystem().focus;
    const ok=v.loadMap({kind:'organic',variant:'gardenCity',seed:4242});
    let end=performance.now()+15000;
    while(performance.now()<end && !(tr().map && tr().map.switches===1 && tr().vehicles===50 && tr().map.seed===4242 && tr().seed===4242)) await sleep(50);
    const sim=v.getSimulation(), city=v.getCity();
    const info=v.getMapInfo();
    const focus=v.getDebugSystem().focus;
    const snap=v.getDebugSnapshot();
    const dbg=document.querySelector('.map-preview').toDataURL('image/png').length;
    const out={
      ok, info, beforeFocus, afterFocus:focus, oldLane:old.oldLane,
      oldSignature:old.signature, newSignature:city.signature,
      simReplaced:sim!==old.sim, cityReplaced:city!==old.city, graphReplaced:sim.graph!==old.graph,
      signalsReplaced:sim.signalSystem!==old.signals, parkingReplaced:sim.parkingManager!==old.parking,
      vehicles:tr().vehicles, targetVehicles:tr().targetVehicles, agents:sim.agents.length,
      graphLanes:sim.graph.laneById.size, cityRoads:city.stats.roads, cityLanes:city.stats.lanes,
      parkingTotal:tr().parking.total, cityParkingSpots:city.parkingSpots.length,
      signalHeads:sim.signalSystem.getSignalHeads().length, lampStates:tr().signals.lampStates,
      activeLayer:tr().activeLayer, layerMode:tr().layerMode,
      mapName:v.getMapInfo().name, mapSize:city.params.mapSize, citySeed:city.params.seed,
      previewChanged:dbg!==old.preview, previewData:dbg,
      snapshot:snap?{roads:snap.counts.roads,lanes:snap.counts.lanes,intersections:snap.counts.intersections,traffic:snap.counts.traffic,signals:snap.counts.signals,parkingGarages:snap.counts.parkingGarages,parkingSpots:snap.counts.parkingSpots}:null,
      seedInput:document.querySelector('input[aria-label="Seed"]')?.value,
      mapSeedInput:document.querySelector('input[aria-label="Karten-Seed"]')?.value,
      mapVariantSelect:document.querySelector('.map-variant')?.value,
      mapStatus:document.querySelector('.map-box .params')?.textContent,
      driving:v.isDriving(), player:v.getPlayerState(),
      search:location.search,
      errors:window.__phase8Errors.slice()
    };
    out.cleanFocus=!focus || (focus.kind==='vehicle' && sim.agentById.has(focus.id));
    out.noOldLaneFocus=!focus || focus.id!==old.oldLane;
    out.runtimeOk=out.simReplaced && out.cityReplaced && out.graphReplaced && out.signalsReplaced && out.parkingReplaced && out.oldSignature!==out.newSignature;
    return out;
  })()`)
  report.checks.viewerSwitch = switchResult
  if (switchResult.driving !== true || !switchResult.player || !switchResult.player.playing || !switchResult.player.spawn || !switchResult.player.spawn.laneId || switchResult.player.collisions !== 0 || Math.abs(switchResult.player.x) > 2500 || Math.abs(switchResult.player.z) > 2500 || !switchResult.search.includes('play=1')) {
    throw new Error('Fahrmodus nach Map-Wechsel nicht sauber: ' + JSON.stringify({ driving: switchResult.driving, player: switchResult.player, search: switchResult.search }))
  }
  if (!switchResult.ok || !switchResult.runtimeOk || !switchResult.cleanFocus || !switchResult.noOldLaneFocus || switchResult.vehicles !== 50 || switchResult.citySeed !== 4242 || switchResult.mapSize !== 1500 || switchResult.mapName !== 'Gartenstadt' || switchResult.targetVehicles !== 50 || switchResult.parkingTotal !== switchResult.cityParkingSpots || switchResult.signalHeads < 1 || switchResult.activeLayer !== 0 || switchResult.layerMode !== 'auto' || !switchResult.snapshot || switchResult.snapshot.roads !== switchResult.cityRoads || switchResult.snapshot.lanes < 1000 || switchResult.snapshot.traffic !== 50 || switchResult.snapshot.parkingGarages < 2 || !switchResult.search.includes('variant=gardenCity') || !switchResult.search.includes('seed=4242') || !switchResult.search.includes('vehicles=50') || switchResult.mapVariantSelect !== 'gardenCity' || switchResult.mapSeedInput !== '4242' || switchResult.seedInput !== '4242') {
    throw new Error('Map-Wechsel im Viewer nicht sauber: ' + JSON.stringify(switchResult))
  }
  await collectErrors('viewer-switch')

  // UI-Formular: Variante waehlen und "Karte laden"
  const uiSwitch = await evaluate(`(async()=>{
    const sleep=ms=>new Promise(r=>setTimeout(r,ms));
    const v=window.__RUHR_VIEWER__, tr=()=>window.__RUHR_TRAFFIC__;
    const select=document.querySelector('.map-variant');
    select.value='industryHub';
    select.dispatchEvent(new Event('change',{bubbles:true}));
    const filled={seed:document.querySelector('input[aria-label="Karten-Seed"]').value,size:document.querySelector('input[aria-label="Kartengroesse"]').value};
    const previewBefore=document.querySelector('.map-preview').toDataURL('image/png').length;
    const btn=[...document.querySelectorAll('.map-box button')].find(b=>b.textContent==='Karte laden');
    btn.click();
    let end=performance.now()+15000;
    while(performance.now()<end && !(tr().map && tr().map.switches===2 && tr().vehicles===50 && tr().map.seed===90311 && tr().map.variant==='industryHub')) await sleep(50);
    const sim=v.getSimulation(), city=v.getCity();
    return {
      filled, previewBefore, previewAfter:document.querySelector('.map-preview').toDataURL('image/png').length,
      map:tr().map, citySeed:city.params.seed, mapSize:city.params.mapSize, name:v.getMapInfo().name, vehicles:tr().vehicles,
      simAgents:sim.agents.length, cityRoads:city.stats.roads, parkingTotal:tr().parking.total,
      graphLanes:sim.graph.laneById.size,
      mapStatus:document.querySelector('.map-box .params')?.textContent,
      errors:window.__phase8Errors.slice()
    };
  })()`)
  report.checks.viewerUiSwitch = uiSwitch
  if (uiSwitch.filled.seed !== '90311' || uiSwitch.map.switches !== 2 || uiSwitch.map.seed !== 90311 || uiSwitch.map.variant !== 'industryHub' || uiSwitch.citySeed !== 90311 || uiSwitch.mapSize !== 2200 || uiSwitch.simAgents !== 50 || uiSwitch.cityRoads < 100 || uiSwitch.parkingTotal < 20 || uiSwitch.previewAfter === uiSwitch.previewBefore || !uiSwitch.mapStatus.includes('Industrie')) {
    throw new Error('Kartenwechsel ueber UI-Formular fehlgeschlagen: ' + JSON.stringify(uiSwitch))
  }

  // "Neu starten" mit neuem Seed muss die Stadt neu erzeugen (nicht nur die Simulation)
  const restartSeed = await evaluate(`(async()=>{
    const sleep=ms=>new Promise(r=>setTimeout(r,ms));
    const v=window.__RUHR_VIEWER__, tr=()=>window.__RUHR_TRAFFIC__;
    const oldSig=v.getCity().signature, oldCity=v.getCity(), oldParcelSig=v.getCity().parcelPlan?v.getCity().parcelPlan.signature:null;
    const seedInput=document.querySelector('input[aria-label="Seed"]');
    seedInput.value='555';
    const btn=[...document.querySelectorAll('#panel button')].find(b=>b.textContent==='Neu starten');
    btn.click();
    let end=performance.now()+15000;
    while(performance.now()<end && !(tr().map && tr().map.switches===3 && tr().vehicles===50 && tr().map.seed===555 && tr().seed===555)) await sleep(50);
    const city=v.getCity(), sim=v.getSimulation();
    return {map:tr().map, oldSig, newSig:city.signature, oldParcelSig, newParcelSig:city.parcelPlan?city.parcelPlan.signature:null, parcelCount:city.parcelPlan?city.parcelPlan.stats.parcels:0, parcelState:v.getParcelState(), parcelPlan:tr().parcelPlan, cityReplaced:city!==oldCity, citySeed:city.params.seed, simSeed:sim.seed, agents:sim.agents.length, vehicles:tr().vehicles, valid:city.validation.valid, search:location.search, errors:window.__phase8Errors.slice()};
  })()`)
  report.checks.viewerSeedRestart = restartSeed
  if (restartSeed.map.switches !== 3 || restartSeed.map.seed !== 555 || restartSeed.citySeed !== 555 || restartSeed.simSeed !== 555 || !restartSeed.cityReplaced || restartSeed.oldSig === restartSeed.newSig || restartSeed.agents !== 50 || !restartSeed.valid || !restartSeed.search.includes('seed=555')) {
    throw new Error('Seed-Neustart im Viewer fehlgeschlagen: ' + JSON.stringify(restartSeed))
  }
  // CityGen 1.1: Neuer Seed erzeugt einen neuen Grundstuecksplan; Anzeige bleibt synchron.
  if (!restartSeed.oldParcelSig || !/^parcel-[0-9a-f]{8}$/.test(restartSeed.newParcelSig || '') || restartSeed.oldParcelSig === restartSeed.newParcelSig || !(restartSeed.parcelCount > 0) || !restartSeed.parcelState || restartSeed.parcelState.signature !== restartSeed.newParcelSig || restartSeed.parcelState.count !== restartSeed.parcelCount || restartSeed.parcelState.rendered <= 0 || restartSeed.parcelState.overview !== false || restartSeed.parcelState.buildingsHidden !== false || !restartSeed.parcelPlan || restartSeed.parcelPlan.signature !== restartSeed.newParcelSig) {
    throw new Error('Grundstuecksplan nach Seed-Neustart falsch: ' + JSON.stringify({ oldParcelSig: restartSeed.oldParcelSig, newParcelSig: restartSeed.newParcelSig, parcelCount: restartSeed.parcelCount, parcelState: restartSeed.parcelState, parcelPlan: restartSeed.parcelPlan }))
  }

  // Performance-Messung im Browser bei 500 Fahrzeugen (Headless-Software-Renderer)
  const perf500 = await evaluate(`(async()=>{
    const sleep=ms=>new Promise(r=>setTimeout(r,ms));
    const v=window.__RUHR_VIEWER__, tr=()=>window.__RUHR_TRAFFIC__;
    v.setVehicleCount(500);
    await sleep(3000);
    const p=v.getPerformance(); const t=tr();
    return {
      vehicles:t.vehicles, target:t.targetVehicles,
      fps:p.viewer.fps, frameMsAvg:p.viewer.frameMsAvg, frameMsMax:p.viewer.frameMsMax,
      stepMsAvg:p.sim.stepMsAvg, stepMsMax:p.sim.stepMsMax,
      render:t.render, lodCounts:p.lodCounts,
      heapMb: performance.memory ? +(performance.memory.usedJSHeapSize/1048576).toFixed(2) : null,
      search:location.search, errors:window.__phase8Errors.slice()
    };
  })()`)
  report.measurements.browser500 = perf500
  if (perf500.vehicles !== 500 || perf500.errors.length) throw new Error('Performance-Messung 500 Fahrzeuge fehlgeschlagen: ' + JSON.stringify(perf500))

  // Fahrmodus beenden und wieder starten (Panel-API), danach Endzustand pruefen.
  const exitDrive = await evaluate(`(async()=>{
    const sleep=ms=>new Promise(r=>setTimeout(r,ms));
    const v=window.__RUHR_VIEWER__;
    const before=v.isDriving();
    const camDuring=v.getCameraState();
    const stopped=v.stopDriving();
    await sleep(900);
    const after=v.isDriving();
    const t1=window.__RUHR_TRAFFIC__;
    const camAfter=v.getCameraState();
    const started=v.startDriving();
    await sleep(500);
    const again=v.isDriving();
    const p=v.getPlayerState();
    const finalStop=v.stopDriving();
    await sleep(300);
    return {before, stopped, after, started, again, finalStop, final:v.isDriving(),
      layerMode:t1.layerMode, activeFocus:window.__RUHR_VIEWER__.getLayerState().activeLayer,
      camDuringPlay:!!(camDuring&&camDuring.playMode===true), camAfterPlay:!!(camAfter&&camAfter.playMode===true), playerSet:!!(p&&p.spawn&&p.spawn.laneId),
      hudHidden:document.querySelector('.drive-hud').hidden,
      driveButton:[...document.querySelectorAll('#panel button')].find(b=>b.textContent==='Fahren beenden'||b.textContent==='Selbst fahren')?.textContent||null,
      playParam:new URLSearchParams(location.search).get('play'), parcelViewParam:new URLSearchParams(location.search).get('parcelView'),
      parcelState:v.getParcelState(), errors:window.__phase8Errors.slice()};
  })()`)
  report.checks.exitDrive = exitDrive
  if (!exitDrive.parcelState || exitDrive.parcelState.overview !== false || exitDrive.parcelState.visible !== true || exitDrive.parcelState.buildingsHidden !== false || exitDrive.parcelViewParam !== null) {
    throw new Error('Grundstuecksanzeige nach Fahrmodus-Ende falsch: ' + JSON.stringify(exitDrive.parcelState))
  }
  if (exitDrive.before !== true || exitDrive.stopped !== true || exitDrive.after !== false || exitDrive.started !== true || exitDrive.again !== true || exitDrive.finalStop !== true || exitDrive.final !== false || exitDrive.camDuringPlay !== true || exitDrive.camAfterPlay !== false || !exitDrive.playerSet || exitDrive.hudHidden !== true || exitDrive.driveButton !== 'Selbst fahren' || exitDrive.playParam !== null || exitDrive.errors.length) {
    throw new Error('Fahrmodus beenden/starten fehlgeschlagen: ' + JSON.stringify(exitDrive))
  }

  await collectErrors('viewer-final')

  // Direktstart ueber URL: parcelView=1 oeffnet die Grundstuecksuebersicht, parcels=0 blendet Grundstuecke aus.
  const urlParcelOverview = await (async () => {
    await navigate(base + 'traffic-sim.html?vehicles=40&map=organic&variant=gardenCity&seed=42017&parcelView=1')
    await waitFor('!!(window.__RUHR_VIEWER__ && window.__RUHR_TRAFFIC__ && window.__RUHR_TRAFFIC__.ready && window.__RUHR_VIEWER__.getParcelState && window.__RUHR_VIEWER__.getParcelState().overview)', 90000, 'Grundstuecksuebersicht ueber URL')
    await sleep(1800)
    const ov = await evaluate(`({p:window.__RUHR_VIEWER__.getParcelState(), b:window.__RUHR_VIEWER__.getBuildingState ? window.__RUHR_VIEWER__.getBuildingState() : null, cam:window.__RUHR_VIEWER__.getCameraState(), driving:window.__RUHR_VIEWER__.isDriving(), search:location.search, layerText:document.querySelector('.layer-now')?.textContent||'', ovActive:document.querySelector('.parcel-overview-btn')?.classList.contains('active')||false, legendRows:document.querySelectorAll('.parcel-legend-row').length, errors:window.__phase8Errors.slice()})`)
    await navigate(base + 'traffic-sim.html?vehicles=40&map=organic&variant=gardenCity&seed=42017&parcelView=1&parcels=0')
    await waitFor('!!(window.__RUHR_VIEWER__ && window.__RUHR_TRAFFIC__ && window.__RUHR_TRAFFIC__.ready && window.__RUHR_VIEWER__.getParcelState && window.__RUHR_VIEWER__.getParcelState().rendered > 0)', 90000, 'Viewer mit parcels=0')
    await sleep(700)
    const off = await evaluate(`({p:window.__RUHR_VIEWER__.getParcelState(), cam:window.__RUHR_VIEWER__.getCameraState(), checkbox:document.querySelector('.parcel-box input[type=checkbox]')?.checked, search:location.search, errors:window.__phase8Errors.slice()})`)
    return { ov, off }
  })()
  report.checks.urlParcelParams = urlParcelOverview
  if (!urlParcelOverview.ov.b || urlParcelOverview.ov.b.visible !== false || urlParcelOverview.ov.b.buildingsHidden !== true || urlParcelOverview.ov.b.meshName !== 'placed-buildings' || !(urlParcelOverview.ov.b.triangles > 1000) || urlParcelOverview.ov.b.rendered < 1) {
    throw new Error('Gebaeude in der Grundstuecksuebersicht nicht korrekt ausgeblendet: ' + JSON.stringify(urlParcelOverview.ov.b))
  }
  if (urlParcelOverview.ov.p.overview !== true || urlParcelOverview.ov.p.buildingsHidden !== true || urlParcelOverview.ov.p.thickEdgesVisible !== true || urlParcelOverview.ov.driving !== false || !urlParcelOverview.ov.search.includes('parcelView=1') || urlParcelOverview.ov.search.includes('play=1') || !urlParcelOverview.ov.layerText.includes('Grundstücksübersicht') || urlParcelOverview.ov.ovActive !== true || !urlParcelOverview.ov.cam.parcelOverview || urlParcelOverview.ov.legendRows < 1 || urlParcelOverview.ov.errors.length) {
    throw new Error('Grundstuecksuebersicht ueber URL-Parameter fehlgeschlagen: ' + JSON.stringify(urlParcelOverview.ov))
  }
  if (urlParcelOverview.off.p.visible !== false || urlParcelOverview.off.p.overview !== false || urlParcelOverview.off.p.buildingsHidden !== false || urlParcelOverview.off.cam.parcelOverview !== false || urlParcelOverview.off.checkbox !== false || urlParcelOverview.off.errors.length) {
    throw new Error('parcels=0 ueber URL-Parameter fehlgeschlagen: ' + JSON.stringify({ p: urlParcelOverview.off.p, cam: urlParcelOverview.off.cam, checkbox: urlParcelOverview.off.checkbox, errors: urlParcelOverview.off.errors }))
  }

  // Kartenwechsel aus der Grundstuecksuebersicht und "Grundstuecke anzeigen" waehrend der Uebersicht.
  const overviewTransitions = await (async () => {
    await navigate(base + 'traffic-sim.html?vehicles=40&map=organic&variant=metropolis&seed=71023&parcelView=1')
    await waitFor('!!(window.__RUHR_VIEWER__ && window.__RUHR_TRAFFIC__ && window.__RUHR_TRAFFIC__.ready && window.__RUHR_VIEWER__.getParcelState && window.__RUHR_VIEWER__.getParcelState().overview && window.__RUHR_VIEWER__.getParcelState().rendered > 0)', 90000, 'Grundstuecksuebersicht Metropole vor Kartenwechsel')
    await sleep(600)
    return await evaluate(`(async()=>{
      const sleep=ms=>new Promise(r=>setTimeout(r,ms));
      const v=window.__RUHR_VIEWER__, tr=()=>window.__RUHR_TRAFFIC__;
      const snap=()=>({p:v.getParcelState(), search:location.search, layerText:document.querySelector('.layer-now')?.textContent||'', ovActive:document.querySelector('.parcel-overview-btn')?.classList.contains('active')||false, cb:document.querySelector('.parcel-box input[type=checkbox]')?.checked, legendRows:document.querySelectorAll('.parcel-legend-row').length});
      const before=snap();
      const oldCity=v.getCity(), oldSig=oldCity.signature, oldParcelSig=oldCity.parcelPlan?oldCity.parcelPlan.signature:null;
      const ok=v.loadMap({kind:'organic',variant:'gardenCity',seed:42017});
      const t0=performance.now();
      while(performance.now()-t0<25000 && !(tr().map && tr().map.switches===1 && v.getCity().params.seed===42017 && v.getCity().params.variant==='gardenCity' && tr().vehicles>0)) await sleep(100);
      await sleep(600);
      const afterSwitch=snap();
      const city=v.getCity();
      const sw={ok, switches:tr().map.switches, vehicles:tr().vehicles, cityReplaced:city!==oldCity, oldSig, newSig:city.signature, oldParcelSig, newParcelSig:city.parcelPlan?city.parcelPlan.signature:null, citySeed:city.params.seed, cityVariant:city.params.variant, mapName:v.getMapInfo().name, ...afterSwitch};
      document.querySelector('.parcel-overview-btn')?.click();
      await sleep(600);
      const ovAgain=snap();
      const cb=document.querySelector('.parcel-box input[type=checkbox]');
      if (cb && cb.checked) cb.click();
      await sleep(600);
      const offInOv=snap();
      if (cb && !cb.checked) cb.click();
      await sleep(500);
      const onAgain=snap();
      return {before, sw, ovAgain, offInOv, onAgain, errors:window.__phase8Errors.slice()};
    })()`)
  })()
  report.checks.overviewTransitions = overviewTransitions
  const ot = overviewTransitions
  if (ot.before.p.overview !== true || ot.before.p.buildingsHidden !== true || ot.before.legendRows < 1 || ot.sw.ok !== true || ot.sw.switches !== 1 || ot.sw.cityReplaced !== true || ot.sw.citySeed !== 42017 || ot.sw.mapName !== 'Gartenstadt' || !(ot.sw.vehicles > 0) || !(ot.sw.newParcelSig && ot.sw.newParcelSig !== ot.sw.oldParcelSig) || ot.sw.p.overview !== false || ot.sw.p.visible !== true || ot.sw.p.buildingsHidden !== false || ot.sw.p.thickEdgesVisible !== false || ot.sw.ovActive !== false || ot.sw.search.includes('parcelView=1') || ot.sw.search.includes('play=1') || ot.sw.layerText.includes('Grundstücksübersicht') || ot.sw.p.rendered < 1) {
    throw new Error('Kartenwechsel aus der Grundstuecksuebersicht fehlgeschlagen: ' + JSON.stringify(ot.sw))
  }
  if (ot.ovAgain.p.overview !== true || ot.ovAgain.p.buildingsHidden !== true || ot.ovAgain.ovActive !== true || !ot.ovAgain.search.includes('parcelView=1') || !ot.ovAgain.layerText.includes('Grundstücksübersicht')) {
    throw new Error('Grundstuecksuebersicht nach Kartenwechsel nicht wieder einschaltbar: ' + JSON.stringify(ot.ovAgain))
  }
  if (ot.offInOv.p.overview !== false || ot.offInOv.p.visible !== false || ot.offInOv.p.buildingsHidden !== false || ot.offInOv.p.thickEdgesVisible !== false || ot.offInOv.cb !== false || ot.offInOv.ovActive !== false || !ot.offInOv.search.includes('parcels=0') || ot.offInOv.search.includes('parcelView=1') || ot.offInOv.search.includes('play=1') || ot.offInOv.layerText.includes('Grundstücksübersicht')) {
    throw new Error('"Grundstuecke anzeigen" aus waehrend der Uebersicht fehlgeschlagen: ' + JSON.stringify(ot.offInOv))
  }
  if (ot.onAgain.p.visible !== true || ot.onAgain.p.overview !== false || ot.onAgain.p.buildingsHidden !== false || ot.onAgain.cb !== true || ot.onAgain.search.includes('parcels=0') || ot.onAgain.search.includes('parcelView=1')) {
    throw new Error('"Grundstuecke anzeigen" wieder einschalten fehlgeschlagen: ' + JSON.stringify(ot.onAgain))
  }
  if (ot.errors.length) throw new Error('Seitenfehler bei Uebersichtswechseln: ' + JSON.stringify(ot.errors))

  // CityGen 1.2: Gebaeude-Mesh, Kennzahlen und Paneltext in der normalen Ansicht.
  const buildingsCheck = await evaluate(`({b:window.__RUHR_VIEWER__.getBuildingState ? window.__RUHR_VIEWER__.getBuildingState() : null, info:window.__RUHR_VIEWER__.getMapInfo(), mapText:[...document.querySelectorAll('#panel .params')].map(e=>e.textContent).join(' '), errors:window.__phase8Errors.slice()})`)
  report.checks.buildings = buildingsCheck
  if (!buildingsCheck.b || buildingsCheck.b.version !== 'building-plan-1.2.2' || !/^build-[0-9a-f]{8}$/.test(buildingsCheck.b.signature) || buildingsCheck.b.rendered < 60 || buildingsCheck.b.rendered !== buildingsCheck.b.count || buildingsCheck.b.meshName !== 'placed-buildings' || buildingsCheck.b.visible !== true || buildingsCheck.b.buildingsHidden !== false || !(buildingsCheck.b.triangles > 2000) || !buildingsCheck.b.byType || Object.keys(buildingsCheck.b.byType).filter(k => buildingsCheck.b.byType[k] > 0).length < 6 || !(buildingsCheck.b.publicBuildings && buildingsCheck.b.publicBuildings.university >= 1) || buildingsCheck.b.withParking < 1 || buildingsCheck.b.withDriveway < 1 || !buildingsCheck.info.buildingPlan || buildingsCheck.info.buildingPlan.signature !== buildingsCheck.b.signature || buildingsCheck.info.cityVersion !== '1.2.1' || !buildingsCheck.mapText.includes('Gebäude (CityGen 1.2.1):') || !buildingsCheck.mapText.includes(buildingsCheck.b.signature) || !buildingsCheck.mapText.includes('Einfamilienhaus') || !buildingsCheck.mapText.includes('Gebäude: ' + buildingsCheck.b.rendered + ' auf') || !buildingsCheck.mapText.includes('building-plan-1.2.2') || buildingsCheck.errors.length) {
    throw new Error('Gebaeudeansicht (CityGen 1.2) im Viewer fehlerhaft: ' + JSON.stringify(buildingsCheck))
  }

  await collectErrors('url-parcel-params')
  const finalErrors = await evaluate('window.__phase8Errors.slice()')
  if (finalErrors.length) throw new Error('Seitenfehler im Viewer: ' + JSON.stringify(finalErrors))
  if (report.errors.length) throw new Error('Seitenfehler gesammelt: ' + JSON.stringify(report.errors))
  report.ok = true
  code = 0
  try { ws.close() } catch {}
} catch (e) {
  report.fail = e.message
  console.log('PHASE8 BROWSER SMOKE FEHLER: ' + e.message)
}
report.finishedAt = new Date().toISOString()
try { fs.mkdirSync(path.join(root, 'docs', 'reports'), { recursive: true }); fs.writeFileSync(path.join(root, 'docs', 'reports', 'phase8-browser-smoke.json'), JSON.stringify(report, null, 2)) } catch {}
console.log(JSON.stringify(report, null, 1))
try { ps.kill() } catch {}
try { srv.close() } catch {}
await sleep(300)
try { fs.rmSync(prof, { recursive: true, force: true }) } catch {}
process.exit(code)
