# Auto-Besitzer und Aufknacken – Umsetzungsplan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Jedes gewöhnliche Auto in RuhrCity bekommt einen Besitzer und ein Schloss. Wer ein verschlossenes Auto fahren will, muss es zuerst aufknacken (F gedrückt halten). Im Multiplayer gelten Besitzer und Schloss für alle Spieler.

**Architecture:** Der Spielcode liegt im letzten `<script>`-Block von `RuhrCity/RuhrCity.html`. Die Arbeit läuft in einem temporären Arbeitsordner mit getrennten Teilen (`head.html`, `game.js`, `tail.html`) und einem Build-Skript. Jede Aufgabe ändert `game.js` über exakte Textersetzungen (`apply.mjs`) und endet mit Syntaxprüfung und einem kurzen Headless-Rauchtest.

**Tech Stack:** HTML, CSS, JavaScript (klassisches Script, Three.js im Spiel), Node.js 24 für Build und Tests, Google Chrome headless für den Rauchtest.

**Spec:** Nutzeranfrage (kein separates Spec-Dokument): „/writing-plans führe besitzer von autos ein. wenn ich eins klauen will, muss ich es erst aufknacken“. Die Design-Entscheidungen unten sind Teil dieses Plans.

## Global Constraints

- Geändert wird nur `RuhrCity/RuhrCity.html` (Spielcode) und neu `tests/car-owner-smoke.mjs`. Keine neuen Laufzeit-Abhängigkeiten.
- Der Fahrphysik-Block `// <<< CAR PHYSICS` … `// CAR PHYSICS >>>` bleibt unverändert. Prüfwert über die ganze Datei: `awk '/\/\/ <<< CAR PHYSICS/,/\/\/ CAR PHYSICS >>>/' RuhrCity/RuhrCity.html | md5sum` = `409e02767df491d5d4d8cfe802dff901`. `tests/ruhrcity-physics.test.mjs` bleibt bei 14/14.
- `c.owner` und `bay.owner` sind bereits belegt (Navi-/Polizeisuche). Neue Felder heißen `c.ownerName` und `c.locked`.
- `server.mjs` wird nicht geändert.
- Bestehende Systeme bleiben heil: Ziel-Interaktion mit F (nur anvisiert und nah genug), Pausenmenü, Multiplayer-Sync (Autos, Beute, Polizei, Missionen), Missionen, Garage, Abschleppen, Polizei.
- Das Projekt ist kein Git-Repository. Es gibt keine Commit-Schritte. Jede Aufgabe endet mit einer Prüfung.
- Keine umfangreichen Testläufe: Syntaxprüfung, Physiktest und der eine Rauchtest genügen.

## Spielentscheidungen

- **Besitzer:** Jedes Auto in einer Parkbucht (`parkAtBay`) und jedes Verkehrsauto (`npcTrySpawn`) bekommt einen Besitzernamen aus `npcNewName()`. Polizeiautos, Abschleppwagen und das Garagenauto bleiben ohne Besitzer.
- **Schloss:** Autos in Parkbuchten sind verschlossen (`locked=true`). Verkehrsautos mit Fahrer sind offen; Einsteigen ist wie bisher Autodiebstahl. Ein vom Spieler verlassenes Auto bleibt offen. Springt ein Auto in seine Parkbucht zurück (`parkedResetTick`), ist es wieder verschlossen.
- **Besitzer ist der Fahrer:** `npcCreateDriverTask` gibt dem Fußgänger, der das geparkte Auto abholt, den Namen des Besitzers (`o.name = car.ownerName`). So passen „Auto von X“ und der Fahrer zusammen.
- **Aufknacken:** Auf das Auto schauen, nah genug sein, F gedrückt halten (`LOCKPICK_TIME = 2,4 s`). Loslassen, Weggucken, Bewegen aus der Reichweite, Blocken oder Springen setzt den Fortschritt zurück. Danach ist das Auto offen (`locked=false`), es piept und eine Meldung erscheint. Ist die Polizei aktiv, meldet `reportCrime(1,'Auto von <Name> aufgebrochen',x,z)` die Tat an Zeugen. Erneutes F drücken steigt ein.
- **Hinweis:** verschlossen: `Auto von <Name> · verschlossen · F halten zum Aufknacken`; beim Halten: `Aufknacken … 1,4 s`; offen: `Einsteigen`.
- **Multiplayer:** Der Gastgeber rechnet Schlösser. Der Auto-Eintrag im Welt-Snapshot bekommt Bit `128` (verschlossen) und an Index 8 den Besitzernamen. Gäste knacken Geisterautos lokal mit derselben Haltezeit und schicken `{a:'unlockCar',id}`. Der Gastgeber prüft die Nähe (≤ 5 m), öffnet das Auto und sendet den neuen Zustand. `mpHostCarEnter` lehnt verschlossene Autos ab.
- **Nicht Teil dieses Plans:** Besitzer als eigene herumstehende NPCs, Schlüssel, Bußgeld für Besitzer, Aufbrechen von Polizeiautos.

---

## Dateistruktur

| Datei | Aufgabe |
|---|---|
| `RuhrCity/RuhrCity.html` | Spielcode (letzter `<script>`-Block): Besitzer, Schloss, Aufknacken, MP-Sync. Wird über den Arbeitsordner gepatcht. |
| `tests/car-owner-smoke.mjs` | Neuer Headless-Rauchtest (Node + Chrome): Besitzer, verschlossenes Ziel, Aufknacken, Einsteigen, Snapshot. |
| `<Benutzerprofil>/AppData/Local/Temp/ruhr-lock/` | Temporärer Arbeitsordner: `head.html`, `game.js`, `tail.html`, `apply.mjs`, `build.mjs`, `patch-taskN.mjs`. |
| `docs/plans/2026-12-18-auto-besitzer-aufknacken.md` | Dieser Plan. |

---

### Task 1: Arbeitsordner, Build-Skript und Rauchtest anlegen

**Files:**
- Create: `<Benutzerprofil>/AppData/Local/Temp/ruhr-lock/split.mjs`
- Create: `<Benutzerprofil>/AppData/Local/Temp/ruhr-lock/build.mjs`
- Create: `<Benutzerprofil>/AppData/Local/Temp/ruhr-lock/apply.mjs`
- Create: `tests/car-owner-smoke.mjs`

**Interfaces:**
- Consumes: nichts.
- Produces: Arbeitsordner mit `game.js` (veränderbarer Spielcode); `build.mjs` schreibt `new.html`; `apply.mjs` exportiert `patch(file, edits)` und bricht bei nicht eindeutigen Ankern ab; `tests/car-owner-smoke.mjs [Pfad]` gibt JSON aus und endet mit Exit 0 nur bei `ok:true` und ohne Seitenfehler.

- [ ] **Step 1: Arbeitsordner anlegen und `split.mjs` schreiben**

```bash
mkdir -p "<Benutzerprofil>/AppData/Local/Temp/ruhr-lock"
```

`split.mjs`:

```js
import fs from 'node:fs'
const src=process.argv[2]
if(!src){console.error('Aufruf: node split.mjs <Pfad/zur/RuhrCity.html>');process.exit(1)}
const s=fs.readFileSync(src,'utf8')
const open=s.lastIndexOf('<script>'),close=s.lastIndexOf('</script>')
if(open<0||close<open)throw Error('Letzter Script-Block nicht gefunden')
const i=open+8
fs.writeFileSync('head.html',s.slice(0,i))
fs.writeFileSync('game.js',s.slice(i,close))
fs.writeFileSync('tail.html',s.slice(close))
console.log('aufgeteilt:',i,'+',close-i,'+',s.length-close)
```

- [ ] **Step 2: Spielcode aufteilen**

Run: `cd "<Benutzerprofil>/AppData/Local/Temp/ruhr-lock" && node split.mjs "<Projektordner>/RuhrCity/RuhrCity.html" && ls -la`
Expected: `head.html`, `game.js` (ca. 619.000 Zeichen), `tail.html` werden angelegt.

- [ ] **Step 3: `build.mjs` schreiben**

```js
import fs from 'node:fs'
const h=fs.readFileSync('head.html','utf8'),g=fs.readFileSync('game.js','utf8'),t=fs.readFileSync('tail.html','utf8')
fs.writeFileSync('new.html',h+g+t)
console.log('new.html gebaut:',(h.length+g.length+t.length))
```

- [ ] **Step 4: `apply.mjs` schreiben**

```js
import fs from 'node:fs'
export function patch(file,edits){
 let g=fs.readFileSync(file,'utf8')
 for(const [o,n] of edits){
  const c=g.split(o).length-1
  if(c!==1){console.error('Anker nicht eindeutig ('+c+'x): '+JSON.stringify(o.slice(0,110)));process.exit(1)}
  g=g.replace(o,()=>n)
 }
 if(process.env.DRY){console.log('DRY ok: '+edits.length+' Aenderungen');return}
 fs.writeFileSync(file,g);console.log('ok: '+edits.length+' Aenderungen')
}
```

- [ ] **Step 5: `tests/car-owner-smoke.mjs` anlegen**

```js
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
```

- [ ] **Step 6: Rauchtest auf dem unveränderten Stand ausführen (muss fehlschlagen)**

Run: `cd "<Projektordner>" && node tests/car-owner-smoke.mjs; echo "exit=$?"`
Expected: JSON mit `"cars": 41`, `"lockedOwned": 0`, `"ok": false`, `"fail": "kein verschlossenes Auto mit Besitzer anvisierbar"`; `exit=1`. Der Test erkennt also korrekt, dass Besitzer und Schlösser fehlen.

- [ ] **Step 7: Baseline bauen und Syntax prüfen**

Run: `cd "<Benutzerprofil>/AppData/Local/Temp/ruhr-lock" && node build.mjs && node --check game.js && echo SYNTAX_OK`
Expected: `new.html gebaut: …` und `SYNTAX_OK`.

---

### Task 2: Besitzer und Schloss am Auto (Datenmodell)

**Files:**
- Modify: `<Benutzerprofil>/AppData/Local/Temp/ruhr-lock/game.js` (Funktionen `car`, `parkAtBay`, `parkedResetTick`, `npcTrySpawn`, `npcCreateDriverTask`, `npcCarTaskTick`, `initNpcTraffic`)
- Create: `<Benutzerprofil>/AppData/Local/Temp/ruhr-lock/patch-task2.mjs`

**Interfaces:**
- Consumes: `apply.mjs` (`patch`) aus Task 1; vorhandene Funktionen `npcNewName()`, `PARKED_CARS`, `parkedResetTick()`.
- Produces: Auto-Objekt um `c.locked` (Boolean) und `c.ownerName` (String) erweitert; `initCarOwners()` vergibt Besitzer an alle Autos in `PARKED_CARS` und sperrt sie; `npcTrySpawn` setzt `c.ownerName`; `npcCreateDriverTask` setzt `o.name`.

- [ ] **Step 1: `patch-task2.mjs` schreiben**

```js
import {patch} from './apply.mjs'
patch('game.js',[
[` const c={x,z,y:0,angle,type,baseType,body,model,bounds,shadowMesh:sh,speed:0,vx:0,vz:0,yawRate:0,vRight:0,slip:0,steer:0,roll:0,loose:false,disabled:false,damage:0,dents:0,holes:[],firstSpoke:null,`,
 ` const c={x,z,y:0,angle,type,baseType,body,model,bounds,shadowMesh:sh,speed:0,vx:0,vz:0,yawRate:0,vRight:0,slip:0,steer:0,roll:0,loose:false,disabled:false,damage:0,dents:0,holes:[],firstSpoke:null,locked:false,ownerName:'',`],
[` bay.occupied=c;PARKED_CARS.push(c)
 return c
}`,
 ` bay.occupied=c;PARKED_CARS.push(c)
 c.locked=true
 return c
}`],
[`   c.disturbedAt=0;c.parked=true;markNavDirty()`,
 `   c.disturbedAt=0;c.parked=true;if(c.ownerName)c.locked=true;markNavDirty()`],
[`  c.aiTraffic=true;c.npcMode=true;c.settled=false;c.loose=false;c.abandoned=false;c.restT=0;c.vx=c.vz=0;c.speed=0;c.yawRate=0;c.parked=false`,
 `  c.aiTraffic=true;c.npcMode=true;c.settled=false;c.loose=false;c.abandoned=false;c.restT=0;c.vx=c.vz=0;c.speed=0;c.yawRate=0;c.parked=false;c.ownerName=npcNewName()`],
[` const o=pedestrian()
 o.carTask={car,bay,stage:'walk',t:0,door:null}`,
 ` const o=pedestrian()
 o.name=car.ownerName||npcNewName()
 o.carTask={car,bay,stage:'walk',t:0,door:null}`],
[`  c.parked=false;c.parkedBay=null;c.aiTraffic=true;c.settled=false;c.loose=false;c.abandoned=false;c.vx=c.vz=0;c.speed=0;c.yawRate=0;c.steer=0;c.fromParked=true`,
 `  c.parked=false;c.parkedBay=null;c.aiTraffic=true;c.settled=false;c.loose=false;c.abandoned=false;c.vx=c.vz=0;c.speed=0;c.yawRate=0;c.steer=0;c.fromParked=true;c.locked=false`],
[`function initNpcTraffic(){`,
 `function initCarOwners(){
 for(const c of PARKED_CARS)if(!c.ownerName){c.ownerName=npcNewName();c.locked=true}
}
function initNpcTraffic(){`],
[`}
initNpcTraffic()
fistsMode=true;equip(0)`,
 `}
initCarOwners()
initNpcTraffic()
fistsMode=true;equip(0)`]
])
```

- [ ] **Step 2: Patch ausführen**

Run: `cd "<Benutzerprofil>/AppData/Local/Temp/ruhr-lock" && DRY=1 node patch-task2.mjs && node patch-task2.mjs`
Expected: `DRY ok: 8 Aenderungen` und `ok: 8 Aenderungen`.

- [ ] **Step 3: Syntax prüfen und bauen**

Run: `cd "<Benutzerprofil>/AppData/Local/Temp/ruhr-lock" && node --check game.js && node build.mjs`
Expected: keine Syntaxfehler.

- [ ] **Step 4: Rauchtest ausführen (Zwischenstand)**

Run: `cd "<Projektordner>" && node tests/car-owner-smoke.mjs "<Benutzerprofil>/AppData/Local/Temp/ruhr-lock/new.html"; echo "exit=$?"`
Expected: `"lockedOwned": 36` (mindestens größer als 0), `"ok": false`, `exit=1`. Die Autos haben jetzt Besitzer und Schlösser, aber die Interaktion fehlt noch (kommt in Task 3 und 4).

---

### Task 3: Verschlossenes Auto anvisieren, Hinweis und F-Sperre

**Files:**
- Modify: `<Benutzerprofil>/AppData/Local/Temp/ruhr-lock/game.js` (`interactionTarget`, `actOnTarget`, `handleMainInteract`, `toggleCar`, `PM_CONTROLS`)
- Create: `<Benutzerprofil>/AppData/Local/Temp/ruhr-lock/patch-task3.mjs`

**Interfaces:**
- Consumes: `c.locked`, `c.ownerName` aus Task 2.
- Produces: `LOCKPICK_TIME` (2.4), `lockpick` (`{t,car,ghost}`), `carOwnerLabel(c)`, `lockpickText(c)`; Ziel-Art `{kind:'lockedcar',car,ghost,hint:'F',text}`; `handleMainInteract()` verteilt F jetzt auf der Straße an jedes anvisierte Ziel (`actOnTarget(t)`), nicht mehr nur an Autos; `toggleCar()` verweigert verschlossene Autos und verschlossene Geisterautos. Der Zustand `lockpick.t` wird hier angelegt, aber noch nicht erhöht (das macht Task 4).

- [ ] **Step 1: `patch-task3.mjs` schreiben**

```js
import {patch} from './apply.mjs'
patch('game.js',[
[`function interactionTarget(){`,
 `const LOCKPICK_TIME=2.4,lockpick={t:0,car:null,ghost:false}
function carOwnerLabel(c){return (c&&(c.ownerName||c.owner))||'Unbekannt'}
function lockpickText(c){
 if(lockpick.car===c&&lockpick.t>0)return 'Aufknacken … '+Math.max(0,LOCKPICK_TIME-lockpick.t).toFixed(1).replace('.',',')+' s'
 return 'Auto von '+carOwnerLabel(c)+' · verschlossen · F halten zum Aufknacken'
}
function interactionTarget(){`],
[` const c=nearestCarAimed()
 if(c)return {kind:'car',car:c,hint:'F',text:'Einsteigen'}
 const gh=ghostCarAimed()
 if(gh)return {kind:'ghostcar',car:gh,hint:'F',text:'Einsteigen'}
 return null
}`,
 ` const c=nearestCarAimed()
 if(c)return c.locked?{kind:'lockedcar',car:c,ghost:false,hint:'F',text:lockpickText(c)}:{kind:'car',car:c,hint:'F',text:'Einsteigen'}
 const gh=ghostCarAimed()
 if(gh)return ((gh.bits||0)&128)?{kind:'lockedcar',car:gh,ghost:true,hint:'F',text:lockpickText(gh)}:{kind:'ghostcar',car:gh,hint:'F',text:'Einsteigen'}
 return null
}`],
[`  case 'car':if(toggleCar(t.car)){using=0;sprint=0;bite.visible=false;equip(active);engineAudio()}return true
  case 'ghostcar':mpSendAct({a:'enterCar',id:t.car.netId});return true`,
 `  case 'lockedcar':msg(lockpickText(t.car));return true
  case 'car':if(toggleCar(t.car)){using=0;sprint=0;bite.visible=false;equip(active);engineAudio()}return true
  case 'ghostcar':mpSendAct({a:'enterCar',id:t.car.netId});return true`],
[`function handleMainInteract(){
 if(pauseOpen||bustedState)return false
 if(driving){
  const t=interactionTarget()
  if(t&&(t.kind==='repair'||t.kind==='garage'))return actOnTarget(t)
 }
 if(toggleCar()){using=0;sprint=0;bite.visible=false;equip(active);engineAudio();return true}
 return false
}`,
 `function handleMainInteract(){
 if(pauseOpen||bustedState)return false
 const t=interactionTarget()
 if(driving){
  if(t&&(t.kind==='repair'||t.kind==='garage'))return actOnTarget(t)
  if(toggleCar()){using=0;sprint=0;bite.visible=false;equip(active);engineAudio();return true}
  return false
 }
 if(t)return actOnTarget(t)
 return false
}`],
[`  if(mpMode&&mpRole==='guest'&&!explicit){const g=ghostCarAimed();if(g){mpSendAct({a:'enterCar',id:g.netId});return false}}
  const c=explicit||nearestCarAimed()
  if(!c){msg('Schau ein Auto in deiner Nähe an, um einzusteigen.');return false}`,
 `  if(mpMode&&mpRole==='guest'&&!explicit){const g=ghostCarAimed();if(g){if((g.bits||0)&128){msg(lockpickText(g));return false}mpSendAct({a:'enterCar',id:g.netId});return false}}
  const c=explicit||nearestCarAimed()
  if(!c){msg('Schau ein Auto in deiner Nähe an, um einzusteigen.');return false}
  if(c.locked){msg(lockpickText(c));return false}`],
[` ['F','Interagieren mit dem Element, das du anschaust und das nah genug ist: einsteigen, aussteigen, Garagentor, reparieren, kaufen, Kleidershop'],`,
 ` ['F','Interagieren mit dem Element, das du anschaust und das nah genug ist: einsteigen, aussteigen, Garagentor, reparieren, kaufen, Kleidershop · verschlossene Autos aufknacken (F halten)'],`]
])
```

- [ ] **Step 2: Patch ausführen**

Run: `cd "<Benutzerprofil>/AppData/Local/Temp/ruhr-lock" && DRY=1 node patch-task3.mjs && node patch-task3.mjs`
Expected: `DRY ok: 6 Aenderungen` und `ok: 6 Aenderungen`.

- [ ] **Step 3: Syntax prüfen und bauen**

Run: `cd "<Benutzerprofil>/AppData/Local/Temp/ruhr-lock" && node --check game.js && node build.mjs`
Expected: keine Syntaxfehler.

- [ ] **Step 4: Rauchtest ausführen (Zwischenstand)**

Run: `cd "<Projektordner>" && node tests/car-owner-smoke.mjs "<Benutzerprofil>/AppData/Local/Temp/ruhr-lock/new.html"; echo "exit=$?"`
Expected: `"aimKind": "lockedcar"`, `"aimText": "Auto von … · verschlossen · F halten zum Aufknacken"`, `"aimAwayKind": null`, `"shortHoldLocked": true`, `"unlocked": false`, `"ok": false`, `exit=1`. F hält 3 s, knackt aber noch nicht auf (kommt in Task 4).

---

### Task 4: Aufknacken mit F (Halten, Fortschritt, Meldung, Straftat)

**Files:**
- Modify: `<Benutzerprofil>/AppData/Local/Temp/ruhr-lock/game.js` (`lockpickTick` neu, Aufruf in `tick`)
- Create: `<Benutzerprofil>/AppData/Local/Temp/ruhr-lock/patch-task4.mjs`

**Interfaces:**
- Consumes: `lockpick`, `LOCKPICK_TIME`, `carOwnerLabel`, `interactionTarget()` (Art `lockedcar`), `keys.KeyF`, `reportCrime(points,reason,x,z)`, `beep`, `msg`.
- Produces: `lockpickTick(dt)` erhöht `lockpick.t`, solange F gehalten wird und das Ziel ein `lockedcar` bleibt; bei `lockpick.t >= LOCKPICK_TIME` öffnet sie das lokale Auto (`c.locked=false`, bei Multiplayer `mpWorldDirty=true`) oder beim Geisterauto lokal `c.bits &= ~128` plus `mpSendAct({a:'unlockCar',id:c.netId})` (Gastgeber-Teil folgt in Task 5), setzt `lockpick.t=0`, piept, meldet `Auto von <Name> aufgeknackt` und ruft bei aktiver Polizei `reportCrime(1,'Auto von <Name> aufgebrochen',c.x,c.z)`.

- [ ] **Step 1: `patch-task4.mjs` schreiben**

```js
import {patch} from './apply.mjs'
patch('game.js',[
[` }else{garageRepair.t=0;garageRepair.c=null}
}
function garageRepairText(c){`,
 ` }else{garageRepair.t=0;garageRepair.c=null}
}
function lockpickTick(dt){
 if(driving||jailed||bustedState||(typeof arrest!=='undefined'&&arrest.active)){lockpick.t=0;lockpick.car=null;return}
 const t=interactionTarget()
 const lk=t&&t.kind==='lockedcar'?t:null
 if(!lk||!keys.KeyF||playerBlocking||jump>0){lockpick.t=0;lockpick.car=null;return}
 if(lockpick.car!==lk.car||lockpick.ghost!==!!lk.ghost){lockpick.car=lk.car;lockpick.ghost=!!lk.ghost;lockpick.t=0}
 lockpick.t+=dt
 if(lockpick.t<LOCKPICK_TIME)return
 const c=lk.car,ghost=!!lk.ghost
 lockpick.t=0;lockpick.car=null
 const owner=carOwnerLabel(c)
 if(ghost){
  c.bits=(c.bits||0)&~128
  mpSendAct({a:'unlockCar',id:c.netId})
 }else{
  c.locked=false
  if(mpMode)mpWorldDirty=true
 }
 beep(520,.05);beep(760,.07,.07);beep(980,.1,.15)
 msg('Auto von '+owner+' aufgeknackt')
 if(policeMode&&!bustedState)reportCrime(1,'Auto von '+owner+' aufgebrochen',c.x,c.z)
}
function garageRepairText(c){`],
[` shopsTick(dt);venuesTick(dt);garageRepairTick(dt)`,
 ` shopsTick(dt);venuesTick(dt);garageRepairTick(dt);lockpickTick(dt)`]
])
```

- [ ] **Step 2: Patch ausführen**

Run: `cd "<Benutzerprofil>/AppData/Local/Temp/ruhr-lock" && DRY=1 node patch-task4.mjs && node patch-task4.mjs`
Expected: `DRY ok: 2 Aenderungen` und `ok: 2 Aenderungen`.

- [ ] **Step 3: Syntax prüfen und bauen**

Run: `cd "<Benutzerprofil>/AppData/Local/Temp/ruhr-lock" && node --check game.js && node build.mjs`
Expected: keine Syntaxfehler.

- [ ] **Step 4: Rauchtest ausführen (Zwischenstand)**

Run: `cd "<Projektordner>" && node tests/car-owner-smoke.mjs "<Benutzerprofil>/AppData/Local/Temp/ruhr-lock/new.html"; echo "exit=$?"`
Expected: `"shortHoldLocked": true`, `"unlocked": true`, `"afterKind": "car"`, `"driving": true`, `"exited": true`, `"syncLock": false`, `"ok": false`, `exit=1`. Einzelspieler funktioniert; nur der Multiplayer-Snapshot fehlt noch (Task 5).

---

### Task 5: Mehrspieler – Schloss und Besitzer für alle

**Files:**
- Modify: `<Benutzerprofil>/AppData/Local/Temp/ruhr-lock/game.js` (`mpBuildWorld`, `mpApplyWorld`, `mpMakeCarGhost`, `mpHostApplyAct`, `mpHostCarEnter`, `mpHostCarExit`, `mpGuestCarTake`, `mpHostCarUnlock` neu)
- Create: `<Benutzerprofil>/AppData/Local/Temp/ruhr-lock/patch-task5.mjs`

**Interfaces:**
- Consumes: `c.locked`, `c.ownerName`, `lockpickTick` (Gast-Zweig sendet `{a:'unlockCar',id}`), `mpSendAct`, `mpRemotes`, `mpWorldDirty`, `mpGhostCars`.
- Produces: Welt-Snapshot `w.cars` je Eintrag `[netId,x,z,angle,bits,paint,damage,type,ownerName]` mit Bit 128 = verschlossen; Geisterauto `gh.owner`; Host-Aktion `unlockCar` → `mpHostCarUnlock(g,id)` (öffnet nur bei ≤ 5 m Abstand); `mpHostCarEnter` lehnt `c.locked` ab; `mpHostCarExit` gibt Autos offen zurück; `mpGuestCarTake` erzeugt das lokale Gastauto offen und ohne Besitzer.

- [ ] **Step 1: `patch-task5.mjs` schreiben**

```js
import {patch} from './apply.mjs'
patch('game.js',[
// 1) Welt-Snapshot: Bit 128 = verschlossen, Index 8 = Besitzername
[` for(const c of cars){if(c===driving||c.mpTaken)continue;co.push([c.netId,Math.round(c.x*100),Math.round(c.z*100),Math.round(c.angle*100),(c.parked?1:0)|(c.aiTraffic?2:0)|(c.police?4:0)|(c.disabled?8:0)|(c.wreck?16:0)|(c.tow?32:0)|(c.settled?64:0),(c.carPaint||0)&0xffffff,Math.min(3,Math.round(c.damage||0)),c.type])}`,
 ` for(const c of cars){if(c===driving||c.mpTaken)continue;co.push([c.netId,Math.round(c.x*100),Math.round(c.z*100),Math.round(c.angle*100),(c.parked?1:0)|(c.aiTraffic?2:0)|(c.police?4:0)|(c.disabled?8:0)|(c.wreck?16:0)|(c.tow?32:0)|(c.settled?64:0)|(c.locked?128:0),(c.carPaint||0)&0xffffff,Math.min(3,Math.round(c.damage||0)),c.type,c.ownerName||''])}`],
// 2) Geisterauto: Besitzer uebernehmen
[`   gh.tx=e[1]/100;gh.tz=e[2]/100;gh.tyaw=e[3]/100;gh.bits=e[4]|0`,
 `   gh.tx=e[1]/100;gh.tz=e[2]/100;gh.tyaw=e[3]/100;gh.bits=e[4]|0;gh.owner=e[8]||''`],
[` return {body,type,paint:pt,bw:ext.width/2,bl:ext.length/2,visualWheels:vis.visualWheels||[],speed:0,steer:0}`,
 ` return {body,type,paint:pt,bw:ext.width/2,bl:ext.length/2,visualWheels:vis.visualWheels||[],speed:0,steer:0,owner:''}`],
// 3) Gast-Aktion unlockCar
[` if(d.a==='enterCar'){mpHostCarEnter(g,+d.id);return}
 if(d.a==='exitCar'){mpHostCarExit(d);return}`,
 ` if(d.a==='enterCar'){mpHostCarEnter(g,+d.id);return}
 if(d.a==='unlockCar'){mpHostCarUnlock(g,+d.id);return}
 if(d.a==='exitCar'){mpHostCarExit(d);return}`],
[`function mpHostCarEnter(g,id){`,
 `function mpHostCarUnlock(g,id){
 const r=g&&g.conn?mpRemotes.get(g.conn.peer):null;if(!r)return
 const c=cars.find(x=>x.netId===id&&!x.mpTaken);if(!c||!c.locked)return
 const px=r.drive&&typeof r.drive.x==='number'?r.drive.x:r.x,pz=r.drive&&typeof r.drive.z==='number'?r.drive.z:r.z
 if(Math.hypot(px-c.x,pz-c.z)>5)return
 c.locked=false;mpWorldDirty=true
}
function mpHostCarEnter(g,id){`],
// 4) Host darf verschlossene Autos nicht herausgeben
[` const c=cars.find(x=>x.netId===id&&!x.mpTaken);if(!c)return
 if(c.wreck||c.disabled||c.tow||c.police)return`,
 ` const c=cars.find(x=>x.netId===id&&!x.mpTaken);if(!c)return
 if(c.wreck||c.disabled||c.tow||c.police||c.locked)return`],
// 5) Zurueckgegebenes Auto ist offen
[` c.mpTaken=false;c.x=x;c.z=z;c.angle=a;c.y=ground(x,z)-.013`,
 ` c.mpTaken=false;c.locked=false;c.x=x;c.z=z;c.angle=a;c.y=ground(x,z)-.013`],
// 6) Gast faehrt ein offenes Auto
[` c.mpNetId=id;c.netId=id
 c.x=+d.x||0;c.z=+d.z||0;c.angle=+d.ang||0`,
 ` c.mpNetId=id;c.netId=id;c.locked=false;c.ownerName=''
 c.x=+d.x||0;c.z=+d.z||0;c.angle=+d.ang||0`]
])
```

- [ ] **Step 2: Patch ausführen**

Run: `cd "<Benutzerprofil>/AppData/Local/Temp/ruhr-lock" && DRY=1 node patch-task5.mjs && node patch-task5.mjs`
Expected: `DRY ok: 8 Aenderungen` und `ok: 8 Aenderungen`.

- [ ] **Step 3: Syntax prüfen und bauen**

Run: `cd "<Benutzerprofil>/AppData/Local/Temp/ruhr-lock" && node --check game.js && node build.mjs`
Expected: keine Syntaxfehler.

- [ ] **Step 4: Rauchtest ausführen (muss jetzt bestehen)**

Run: `cd "<Projektordner>" && node tests/car-owner-smoke.mjs "<Benutzerprofil>/AppData/Local/Temp/ruhr-lock/new.html"; echo "exit=$?"`
Expected: `"unlocked": true`, `"driving": true`, `"exited": true`, `"syncLock": true`, `"errs": []`, `"ok": true`, `exit=0`.

- [ ] **Step 5: Theorie-Check Mehrspieler (Code lesen, keine weiteren Tests)**

Prüfe diese Punkte in `game.js`:
1. `mpBuildWorld` setzt `(c.locked?128:0)` in den Bits und hängt `c.ownerName||''` als Index 8 an; `mpWorldSend` sendet spätestens alle 130 ms, `mpWorldDirty` beschleunigt.
2. `mpApplyWorld` schreibt `gh.bits=e[4]|0` und `gh.owner=e[8]||''`; `mpGhostCarAimed` überspringt nur Bits `4|8|16|32` (Polizei, kaputt, Wrack, Abschleppen), nicht Bit 128. Verschlossene Geisterautos bleiben also anvisierbar und liefern `kind:'lockedcar'` mit `ghost:true`.
3. Gast: `lockpickTick` löscht lokal Bit 128, sendet `unlockCar`; `mpHostCarUnlock` prüft `!c.mpTaken`, `c.locked` und Abstand ≤ 5 m über `r.drive.x/z` (falls im Auto) sonst `r.x/z`, setzt `c.locked=false; mpWorldDirty=true`. Kommt ein älterer Snapshot mit Bit 128 dazwischen, stellt der nächste Snapshot (≤ 130 ms) den offenen Zustand wieder her.
4. `mpHostCarEnter` bricht bei `c.locked` ab; ein Gast kann ein verschlossenes Auto also nicht per gefälschtem `enterCar` nehmen.
5. `mpHostCarUnlock` hat keinen `actback`; der Gast sieht das Ergebnis im nächsten Welt-Snapshot. Das ist gewollt (kein doppelter Zustand).
6. Besitzer lokal: `lockpickTick` setzt bei `mpMode` `mpWorldDirty=true`, damit der Host das Öffnen sofort an alle sendet.

---

### Task 6: Einbau, Abnahme und Hochladen

**Files:**
- Modify: `RuhrCity/RuhrCity.html` (ersetzt durch gebautes `new.html`)
- Test: `tests/car-owner-smoke.mjs`, `tests/ruhrcity-physics.test.mjs`

**Interfaces:**
- Consumes: alle vorherigen Aufgaben.
- Produces: spielbare, geprüfte `RuhrCity/RuhrCity.html`.

- [ ] **Step 1: Gebaute Datei einspielen**

```bash
cp "<Benutzerprofil>/AppData/Local/Temp/ruhr-lock/new.html" "<Projektordner>/RuhrCity/RuhrCity.html"
```

- [ ] **Step 2: Fahrphysik-Block prüfen**

Run: `cd "<Projektordner>" && awk '/\/\/ <<< CAR PHYSICS/,/\/\/ CAR PHYSICS >>>/' RuhrCity/RuhrCity.html | md5sum`
Expected: `409e02767df491d5d4d8cfe802dff901`.

- [ ] **Step 3: Physiktest ausführen**

Run: `cd "<Projektordner>" && node tests/ruhrcity-physics.test.mjs 2>&1 | grep -E "^ℹ (pass|fail)"`
Expected: `pass 14`, `fail 0`.

- [ ] **Step 4: Rauchtest auf der Projektdatei ausführen**

Run: `cd "<Projektordner>" && node tests/car-owner-smoke.mjs; echo "exit=$?"`
Expected: `"cars": 41`, `"lockedOwned"` > 0, `"syncLock": true`, `"errs": []`, `"ok": true`, `exit=0`.

- [ ] **Step 5: Hochladen (Projektweg: Litterbox + GitHub-Workflow `sync.yml`)**

```bash
cd "<Projektordner>"
md5sum RuhrCity/RuhrCity.html
git hash-object RuhrCity/RuhrCity.html
wc -c < RuhrCity/RuhrCity.html
curl -s -F "reqtype=fileupload" -F "time=1h" -F "fileToUpload=@RuhrCity/RuhrCity.html" https://litterbox.catbox.moe/resources/internals/api.php
```

Dann den Workflow `sync.yml` im Repo `DerSchmongole/ruhrcity` (Branch `main`) mit den Eingaben `{"url":"<Litterbox-URL>","message":"RuhrCity: Auto-Besitzer und Aufknacken"}` auslösen. Danach warten, bis der SHA von `contents/RuhrCity.html` (Branch `main`) gleich dem Wert von `git hash-object` ist und die MD5 von `https://derschmongole.github.io/ruhrcity/RuhrCity.html` gleich der lokalen MD5 ist.

- [ ] **Step 6: Aufräumen**

Run: `rm -rf "<Benutzerprofil>/AppData/Local/Temp/ruhr-lock" "<Benutzerprofil>/AppData/Local/Temp/ruhr-lock-smoke-profile"`
Expected: temporärer Arbeitsordner und Chrome-Profil sind gelöscht.

---

## Abnahme-Checkliste

- [ ] Jedes Auto in einer Parkbucht hat `ownerName` und `locked=true` (36 Stück beim Start).
- [ ] Hinweis auf ein verschlossenes Auto zeigt Besitzer und „verschlossen“; Weggucken entfernt den Hinweis.
- [ ] Kurzes F-Halten (< 2,4 s) öffnet nicht; langes F-Halten öffnet (Meldung, Piepton, Polizeimeldung an Zeugen).
- [ ] Danach zeigt der Hinweis „Einsteigen“, F steigt ein und aus.
- [ ] Verkehrsautos, Polizei, Garage, Missionen und Abschleppen funktionieren wie vorher.
- [ ] Mehrspieler-Snapshot trägt Bit 128 und den Besitzernamen; Host öffnet nur bei Nähe; verschlossene Autos können nicht per `enterCar` genommen werden.
- [ ] Physik-Block unverändert (`409e02767df491d5d4d8cfe802dff901`), Physiktest 14/14, Rauchtest `ok:true`.
- [ ] Falls hochgeladen: GitHub-SHA und Pages-MD5 stimmen mit der lokalen Datei überein.
