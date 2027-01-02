# Besitzer umschreiben, vermisste Autos und Polizei-Blockaden – Umsetzungsplan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** In der Garage kann der Spieler den Besitzer eines Autos auf sich umschreiben. Bis dahin gilt ein geklautes Auto als vermisst und die Polizei jagt es sofort – mit Blockaden, vorausschauender Verfolgung und einer Suche, die die aktuelle Geschwindigkeit des Spielers einrechnet.

**Architecture:** Der Spielcode liegt im letzten `<script>`-Block von `RuhrCity/RuhrCity.html`. Die Arbeit läuft in einem temporären Arbeitsordner (`<Benutzerprofil>/AppData/Local/Temp/ruhr-polizei/`) mit `head.html`, `game.js`, `tail.html` und Build-Skript. Jede Aufgabe ändert `game.js` über exakte Textersetzungen (`apply.mjs`) und endet mit Syntaxprüfung und dem Headless-Rauchtest `tests/police-owner-smoke.mjs`.

**Tech Stack:** HTML, CSS, JavaScript (klassisches Script, Three.js im Spiel), Node.js 24 für Build und Tests, Google Chrome headless für die Rauchtests.

**Spec:** Nutzeranfrage (kein separates Spec-Dokument): „/writing-plans ich soll den besitzer in meiner garage umschreiben können. aber bis dahin ist das auto vermisst gemeldet und wird von der polizei sofort blockiert. die polizei soll auch überarbeitet werden. sie soll blockaden errichten wenn sie mich sucht und mehr vorrausscauen. sie soll meine aktuelle geschwindigkeit miteinberechnen, wenn sie mich sucht (im auto bin ich ja schneller)“. Die Design-Entscheidungen unten sind Teil dieses Plans.

## Vorbedingung

Dieser Plan baut auf `docs/plans/2026-12-18-auto-besitzer-aufknacken.md` auf. **Aufgaben 1–5 jenes Plans müssen zuerst angewendet sein** (`c.ownerName`, `c.locked`, `carOwnerLabel(c)`, `lockpickTick`, `interactionTarget`/`actOnTarget`, MP-Bits 128 + Besitzerindex 8, `mpHostCarUnlock`, `c.locked`-Sperre in `mpHostCarEnter`, `mpGuestCarTake`). Alle Ankertexte unten gelten für den Stand **nach** diesen Aufgaben. Task 1 extrahiert die Skripte aus Plan 1 automatisch und baut diesen Ausgangsstand reproduzierbar.

## Global Constraints

- Geändert wird nur `RuhrCity/RuhrCity.html` (Spielcode) und neu `tests/police-owner-smoke.mjs`. Keine neuen Laufzeit-Abhängigkeiten. `server.mjs` bleibt unverändert.
- Der Fahrphysik-Block `// <<< CAR PHYSICS` … `// CAR PHYSICS >>>` bleibt unverändert. Prüfwert: `awk '/\/\/ <<< CAR PHYSICS/,/\/\/ CAR PHYSICS >>>/' RuhrCity/RuhrCity.html | md5sum` = `409e02767df491d5d4d8cfe802dff901`. `tests/ruhrcity-physics.test.mjs` bleibt bei 14/14.
- `c.owner` und `bay.owner` sind belegt (Navi-/Polizeisuche) und werden nicht verwendet. Neue Felder heißen `c.missing`, `policeCase.missing`, `policeCase.missingCar`, `f.speed`, `f.k`.
- Bestehende Systeme bleiben heil: Ziel-Interaktion mit F, Pausenmenü, Multiplayer-Sync, Missionen, Garage, Abschleppen, Polizei-Fahndung mit Sternen.
- Das Projekt ist kein Git-Repository. Es gibt keine Commit-Schritte. Jede Aufgabe endet mit einer Prüfung.
- Keine umfangreichen Testläufe: Syntaxprüfung, Physiktest und die beiden Rauchtests genügen.
- Arbeitsordner: `<Benutzerprofil>/AppData/Local/Temp/ruhr-polizei/`. Rauchtests laufen aus dem Projektordner `<Projektordner>`.

## Spielentscheidungen

- **Besitzer umschreiben:** Auf dem Fußweg, in der Garage (`inGarageInterior(p.x,p.z)`), ein fremdes oder vermisstes Auto anvisieren (≤ 3,8 m, Blickwinkel wie bei anderen Zielen). Hinweis: `Fahrzeug umschreiben · Besitzer: <Name> → <Du|Spielername> · vermisst` (bzw. ohne `· vermisst`). F setzt `ownerName=playerOwnerName()`, `missing=false`, `locked=false`. Ist das Auto schon auf den Spieler eingetragen und nicht vermisst, gibt es kein Umschreib-Ziel (dann greifen Reparatur/Einsteigen wie bisher).
- **Wer ist „Du“:** `playerOwnerName()` liefert im Multiplayer `mpName`, sonst `Du`. Autos ohne Besitzer (z. B. das Garagenauto mit `ownerName=''`) gelten nicht als fremd und werden nie vermisst.
- **Vermisst:** Ein fremdes Auto (`ownerName` gesetzt und ≠ `playerOwnerName()`) wird vermisst, sobald es aufgeknackt (`lockpickTick`) oder von einem Spieler bestiegen wird (`toggleCar`). Im Multiplayer setzt der Gastgeber `missing=true`, wenn ein Gast ein fremdes Auto aufknackt (`mpHostCarUnlock`) oder nimmt (`mpHostCarEnter`). Das Flag bleibt beim Aussteigen erhalten und verschwindet nur durch Umschreiben (oder beim Zurücksetzen in eine Parkbucht: offene Autos bleiben offen, das Flag bleibt bis zum Umschreiben).
- **Vermisst-Fahndung:** Fährt der Spieler ein vermisstes fremdes Auto und ist die Polizei aktiv (`policeMode`), startet `startMissingCarCase(c)`: Fall `policeCase.missing=true` mit `missingCar={type,paint,owner,netId}`, Profil kennt das Auto, Meldung `Vermisstes Fahrzeug gemeldet – die Polizei errichtet Blockaden!`, Verstärkung. Der Fall braucht **keine Sterne** (`wanted` bleibt 0, keine Fahndungssterne, kein Abklingen per `wantedCrimeT`). Einheiten erkennen das vermisste Auto sofort ohne Profil (Fahrzeug-Einheiten ≤ 46 m, Beamte zu Fuß ≤ 28 m, mit Sichtlinie/Kegel wie bisher). Steht das Auto still (< 1,8 m/s) und eine Einheit ist ≤ 5 m heran, folgt `busted('arrest')`. Steigt der Spieler aus (kein vermisstes Auto mehr gefahren) oder wird umgeschrieben, endet der Fall sofort (`endMissingCarCase`), sofern keine Sterne aktiv sind. Bei Sternen läuft die normale Fahndung weiter.
- **Geschwindigkeit:** `playerVelocity(force)` liefert die aktuelle Geschwindigkeit (im Auto `driving.vx/vz`, zu Fuß aus der Positionsänderung, Teleports > 42 bzw. 8,5 m/s werden verworfen). `samplePlayerDir()` und `playerMotionDir()` tragen `speed` mit; `flight`-Objekte ebenfalls. `probReset` skaliert Sigma (`(8,5|7)·(0,8+0,2k)`), Kegel (`(42|20)·k`) und Kegelgewicht (`min(0,62; 0,42+0,08k)`) mit `k=fahrzeug: clamp(spd/13; 0,65; 2,2) / fuß: clamp(spd/4,2; 0,65; 1,8)` und merkt `f.speed`, `f.k`. `psAdvance` skaliert Diffusion `D·(0,75+0,25k)` und Vorwärtsdrift `v0·k`. Ein schnelles Auto erzeugt also ein breiteres, weiter vorausliegendes Suchgebiet.
- **Vorausschauen:** `policeInterceptTarget(role,ux,uz)` rechnet mit der aktuellen Geschwindigkeit: Ankunftszeit `lead=clamp(Abstand/Einheitentempo; 0,35; 4,2 s)` (Einheitentempo 16 m/s bei > 10 m/s Spielertempo, sonst 12 m/s), Zielpunkt `Position + Geschwindigkeit·lead`. Rolle 0 fährt den direkten Abfangpunkt an; Flankenrollen (Rolle ≥ 1) zielen voraus + seitlich versetzt (`side=clamp(spd·0,9+6; 8; 24)`, Winkel ±1,15 rad zur Fahrtrichtung). Der Suchkordon in `buildSearchPlan` wird um `proj=clamp(speed·(Auto 3,2 s | Fuß 2 s); 0; 110 m)` in Fahrtrichtung verschoben und um die vorhergesagte Position gelegt; der Kordon ist auch beim Vermisst-Fall erlaubt (`cs.missing`).
- **Blockaden (aktualisiert):** `policeBlockadesTick(dt)` erzeugt keine Geister-Polizeiautos mehr. Stattdessen wird ein strategischer Sperrpunkt an eine verfügbare Polizeieinheit (Streifenwagen, `mode==='car'`, ≤ 130 m) vergeben. Die Einheit fährt per `policeDriveTo` hin, stoppt ca. 5,2 m davor und stellt die Schilder selbst auf (`unit.barrier`); jede Einheit kann eine Barriere aufstellen, danach gilt 12 s Abklingzeit. Gesperrt wird nur, wenn der Spieler im Auto sitzt oder `wanted≥2`/`missing` aktiv ist; jede verfügbare Einheit kann eine eigene Barriere aufstellen (maximal eine aktive pro Auto, insgesamt durch das Einheitenlimit von 12 begrenzt). `pickBlockadeSpot` wählt einen Straßenkanten-Mittelpunkt vor dem Spieler (Ziel `clamp(32+spd·2,6; 32; 112)` m, mind. 26 m Abstand, 30 m zu Barrieren/offenen Barrierenzielen, 6,5 m zu Autos, 5 m zu Personen, Bewertung `|along−Ziel| + 2,2·perp` plus Malus für schmale Straßen). Die Schilder stehen quer zur Fahrbahn (Straßen sind achsparallel; Kollisionsboxen passend zur Weltachse, damit die Sperre die Fahrbahn wirklich blockiert), Ziel verfällt nach 24 s oder wenn der Spieler < 7 m herankommt. Barrieren verschwinden nach 42 s, ab 300 m Entfernung, beim Ende des Falls oder bei `clearPolice()`.
- **Aufräumen von Polizeiautos:** `retirePoliceCar(u, delay)` trennt ein Auto von seiner Einheit, markiert es `retiredPolice` + `abandoned`, nimmt es aus Tow-Queue/Tow-Trucks und setzt `policeCleanupAt`. `policeCleanupTick(hasCase)` entfernt nur solche ehemaligen Polizeiautos (nie zivile `abandoned`-Autos) nach Ablauf der Schonfrist (bei laufendem Fall) oder sofort ohne Fall per `scrapPoliceCar` (inkl. Wreck-, Besen- und Tow-Bereinigung). Behinderte/ausgefallene Polizeiautos werden sofort retired, die Besatzung steigt aus und läuft zu Fuß weiter; sterben diese Fußbeamten, wird die fahrzeuglose Einheit beim nächsten Tick entfernt (Einheitenlimit wird frei). Leere Streifenwagen von Fuß-Einheiten werden spätestens nach 25 s bzw. am Einsatzende aufgeräumt. `removePolice` entfernt intakte Autos, `clearPolice` räumt Barrieren und alle Polizei-Reste.
- **Multiplayer:** Gastgeber rechnet Besitzer, Vermisst-Flag und Polizei. Welt-Snapshot: Bit `256` = vermisst (Besitzername bleibt Index 8). Geisterauto `gh.missing`. Ein Gast schickt `{a:'registerCar',id}`; der Gastgeber prüft `inGarageInterior(r.x,r.z)`, `inGarageInterior(c.x,c.z)` und Abstand ≤ 7 m und setzt Besitzer auf `r.name`, `missing=false`, `locked=false`. Beim Nehmen sendet der Gastgeber `owner` und `miss` im `carTake`-Actback mit; `mpGuestCarTake` übernimmt beide. Fährt ein Gast ein vermisstes Auto, legt `mpPoliceCaseSync` auf dem Gastgeber einen Remote-Fall mit `cs.missing=true` an und führt `lastKnown`/Feld an der tatsächlichen Position und Geschwindigkeit des Gast-Autos nach; die Gastgeber-Polizei jagt es mit denselben Mitteln (Abfangpunkte, Kordon, Suche). Blockaden werden nur für den lokalen Spieler gebaut; Barrieren-Meshes werden nicht an Gäste synchronisiert (bewusste Grenze dieses Plans).
- **Nicht Teil dieses Plans:** Besitzer als eigene NPCs, Schlüssel, Bußgeld, Strafregister-Eintrag für vermisste Autos, MP-Sync der Barrieren-Meshes, wiederkehrende Live-Ortung des vermissten Autos ohne Sichtkontakt (die Suche arbeitet mit dem Geschwindigkeitsfeld).

---

## Dateistruktur

| Datei | Aufgabe |
|---|---|
| `RuhrCity/RuhrCity.html` | Spielcode (letzter `<script>`-Block), gepatcht über den Arbeitsordner. |
| `tests/police-owner-smoke.mjs` | Neuer Headless-Rauchtest: Garagen-Umschreiben, Vermisst-Meldung, Geschwindigkeitsfeld, Abfangpunkt, Blockaden, MP-Bit 256. |
| `<Benutzerprofil>/AppData/Local/Temp/ruhr-polizei/` | Temporärer Arbeitsordner: `head.html`, `game.js`, `tail.html`, `apply.mjs`, `build.mjs`, `split.mjs`, `patch-task2…6.mjs`. |
| `docs/plans/2026-12-18-polizei-blockaden-vermisste-autos.md` | Dieser Plan. |

---

### Task 1: Arbeitsordner mit Plan-1-Stand, Build und Rauchtest

**Files:**
- Create: `<Benutzerprofil>/AppData/Local/Temp/ruhr-polizei/extract.mjs`
- Create: `<Benutzerprofil>/AppData/Local/Temp/ruhr-polizei/{split.mjs,build.mjs,apply.mjs,p1-patch-task2…5.mjs,head.html,game.js,tail.html}`
- Create: `tests/police-owner-smoke.mjs`
- Test: `tests/police-owner-smoke.mjs`

**Interfaces:**
- Consumes: Aufgaben 1–5 aus `docs/plans/2026-12-18-auto-besitzer-aufknacken.md` (Codeblöcke).
- Produces: Arbeitsordner mit `game.js` im Stand nach Plan 1; `build.mjs` schreibt `new.html`; `apply.mjs` exportiert `patch(file, edits)` und bricht bei nicht eindeutigen Ankern ab; `tests/police-owner-smoke.mjs [Pfad]` gibt JSON aus und endet nur bei `ok:true` und ohne Seitenfehler mit Exit 0.

- [ ] **Step 1: Arbeitsordner anlegen**

```bash
mkdir -p "<Benutzerprofil>/AppData/Local/Temp/ruhr-polizei"
```

- [ ] **Step 2: `extract.mjs` schreiben**

`extract.mjs`:

```js
import fs from 'node:fs'
const MD='<Projektordner>/docs/plans/2026-12-18-auto-besitzer-aufknacken.md'
const md=fs.readFileSync(MD,'utf8')
const ticks=String.fromCharCode(96).repeat(3)
const blocks=[...md.matchAll(new RegExp(ticks+'js\\n([\\s\\S]*?)'+ticks,'g'))].map(m=>m[1])
const names=['split.mjs','build.mjs','apply.mjs','smoke-plan1.mjs','p1-patch-task2.mjs','p1-patch-task3.mjs','p1-patch-task4.mjs','p1-patch-task5.mjs']
if(blocks.length!==8)throw Error('Plan 1: 8 Codebloecke erwartet, gefunden '+blocks.length)
names.forEach((n,i)=>fs.writeFileSync(n,blocks[i]))
console.log('Plan-1-Skripte extrahiert: '+names.join(', '))
```

- [ ] **Step 3: Plan-1-Skripte extrahieren, Ausgangsstand bauen und prüfen**

Run:
```bash
cd "<Benutzerprofil>/AppData/Local/Temp/ruhr-polizei" && node extract.mjs && node split.mjs "<Projektordner>/RuhrCity/RuhrCity.html" && node p1-patch-task2.mjs && node p1-patch-task3.mjs && node p1-patch-task4.mjs && node p1-patch-task5.mjs && node --check game.js && node build.mjs && md5sum new.html
```
Expected: `Plan-1-Skripte extrahiert: split.mjs, build.mjs, apply.mjs, smoke-plan1.mjs, p1-patch-task2.mjs, …`, `aufgeteilt: 25788992 + 619280 + 914`, `ok: 8 Aenderungen`, `ok: 6 Aenderungen`, `ok: 2 Aenderungen`, `ok: 8 Aenderungen`, `new.html gebaut: 26411665`, `39f63d6aa64ec9275c385a909c10cbff *new.html`.

- [ ] **Step 4: `tests/police-owner-smoke.mjs` anlegen**

```js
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
 if(driving===c){toggleCar();await sleep(120)}
 await sleep(600)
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
 // E) Blockaden
 wanted=2;heat=6
 let placed=false,bn=null,be=null,tried=0
 outer: for(const n of TRAFFIC.nodes){
  if(!n.edges.length||n.hw<3)continue
  for(const e of n.edges){
   if(e.to.hw<3)continue
   tried++
   clearBlockades()
   p.set(n.x,ground(n.x,n.z),n.z);yaw=Math.atan2(-e.dx,-e.dz)
   policeCase.flight={x:e.dx,z:e.dz,t:time,vehicle:true,source:'test',speed:0}
   for(let k=0;k<8&&blockades.length<2;k++)policeBlockadesTick(4)
   if(blockades.length>=2){placed=true;bn=n;be=e;break outer}
   if(tried>80)break outer
  }
 }
 out.blockadePlaced=placed;out.blockadeCount=blockades.length;out.blockadeTried=tried
 if(placed){
  const b=blockades[0]
  out.blockadeAhead=+((b.x-bn.x)*be.dx+(b.z-bn.z)*be.dz).toFixed(1)
  out.blockadeOnRoad=roadAt(b.x,b.z)
  out.blockadeBoxes=(b.boxes||[]).length;out.blockadeBoxInObs=!!(b.boxes&&b.boxes.every(x=>obstacles.includes(x)))
  out.blockadeCar=!!(b.car&&b.car.police&&cars.includes(b.car)&&obstacles.includes(b.car.bounds))
  const carId=b.car?b.car.netId:0,box0=b.boxes[0]
  clearBlockades();out.clearEmpty=blockades.length===0&&!obstacles.includes(box0)&&!cars.some(x=>x.netId===carId)
  for(let k=0;k<4&&blockades.length<1;k++)policeBlockadesTick(4)
  clearPolice();await sleep(60)
  out.clearedByPolice=blockades.length===0&&!cars.some(x=>x.netId===carId)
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
 try{setPoliceMode(false)}catch{}
 out.errs=window.__errs||[]
 out.ok=!!(out.regKind==='register'&&out.regText.includes('Altbesitzer')&&out.regText.includes('→ Du')&&out.regOwner==='Du'&&out.regUnlocked&&out.regMissingText.includes('vermisst')&&out.regCleared&&out.regOutside&&out.stoleEntered&&out.missingFlag&&out.caseMissing&&out.caseField&&out.caseEnded&&out.syncMissing&&out.spdB===26&&out.kB>out.kA&&out.aheadFast>out.aheadSlow+2&&out.pvS>19&&out.lead>=.45&&out.predAhead>8&&out.flankDx>4&&out.predAheadStop<1&&out.blockadePlaced&&out.blockadeCount>=2&&out.blockadeAhead>10&&out.blockadeOnRoad&&out.blockadeBoxes===4&&out.blockadeBoxInObs&&out.blockadeCar&&out.spotOk&&out.spotTargetFast>out.spotTargetSlow&&out.clearEmpty&&out.clearedByPolice)
 }catch(err){out.fail=String(err&&err.message||err);out.ok=false}
 out.errs=window.__errs||[]
 return out
})()` }
```

- [ ] **Step 5: Rauchtest auf dem Ausgangsstand ausführen (muss fehlschlagen)**

Run: `cd "<Projektordner>" && node tests/police-owner-smoke.mjs "<Benutzerprofil>/AppData/Local/Temp/ruhr-polizei/new.html"; echo "exit=$?"`

Expected: JSON mit `"regKind": "lockedcar"` (im Garagen-Auto gibt es noch kein `register`-Ziel), `"regOwner": "Altbesitzer"`, `"missingFlag": false`, `"caseMissing": false`, `"syncMissing": false`, `"fail": "playerVelocity is not defined"`, `"ok": false`, `exit=1`. Der Test erkennt, dass Umschreiben, Vermisst-Fall, Geschwindigkeitsfeld, Vorhersage und Blockaden fehlen.

- [ ] **Step 6: Syntax prüfen**

Run: `cd "<Benutzerprofil>/AppData/Local/Temp/ruhr-polizei" && node --check game.js && echo SYNTAX_OK`

Expected: `SYNTAX_OK`.

---

### Task 2: Besitzer in der Garage umschreiben und Vermisst-Flag

**Files:**
- Modify: `<Benutzerprofil>/AppData/Local/Temp/ruhr-polizei/game.js` (`car`, `interactionTarget`, `actOnTarget`, `toggleCar`, `lockpickTick`, `PM_CONTROLS`)
- Create: `<Benutzerprofil>/AppData/Local/Temp/ruhr-polizei/patch-task2.mjs`

**Interfaces:**
- Consumes: `c.ownerName`, `c.locked`, `carOwnerLabel(c)` aus Plan 1; `inGarageInterior`, `lookingAt`, `msg`, `beep`, `mpSendAct`.
- Produces: Auto-Feld `c.missing` (Boolean, Start `false`); `playerOwnerName()`; `markCarMissing(c)` (Boolean, setzt `c.missing=true` bei fremdem Besitzer, Meldung, im MP `mpWorldDirty=true`); `registerCarOwnership(c)` (Boolean, nur in der Garage, setzt Besitzer auf `playerOwnerName()`, `missing=false`, `locked=false`); `garageRegisterTarget()`; Ziel-Art `{kind:'register',car,ghost,hint:'F',text}` in `interactionTarget()` (vor `garageCar()`); `actOnTarget`-Zweig `register` (lokal `registerCarOwnership`, Geisterauto: `gh.owner`, `gh.missing=false`, Bit 256 löschen, `{a:'registerCar',id}`); `lockpickTick` setzt bei lokal fremdem Auto `missing=true` (über `markCarMissing`) und bei fremdem Geisterauto lokal `c.missing=true`.

- [ ] **Step 1: `patch-task2.mjs` schreiben**

```js
import {patch} from './apply.mjs'
patch('game.js',[
[`firstSpoke:null,locked:false,ownerName:'',`,
 `firstSpoke:null,locked:false,ownerName:'',missing:false,`],
[`function interactionTarget(){`,
 `function playerOwnerName(){return mpMode&&mpName?mpName:'Du'}
function markCarMissing(c){
 if(!c||c.police||c.tow)return false
 if(!c.ownerName||c.ownerName===playerOwnerName())return false
 if(c.missing)return false
 c.missing=true
 msg('Fahrzeug als vermisst gemeldet · Besitzer: '+c.ownerName)
 if(mpMode)mpWorldDirty=true
 return true
}
function registerCarOwnership(c){
 if(!c)return false
 if(!inGarageInterior(p.x,p.z)||!inGarageInterior(c.x,c.z)){msg('Das Auto muss in deiner Garage stehen.');return false}
 const me=playerOwnerName()
 c.ownerName=me;c.missing=false;c.locked=false
 if(mpMode)mpWorldDirty=true
 beep(660,.08);beep(880,.14,.08)
 msg('Fahrzeug umgeschrieben · Besitzer: '+me)
 return true
}
function garageRegisterTarget(){
 if(driving||jailed||(typeof arrest!=='undefined'&&arrest.active))return null
 if(!inGarageInterior(p.x,p.z))return null
 let best=null,bd=3.8,bGhost=false
 for(const c of cars){
  if(c.tow||c.wreck||c.mpTaken||!inGarageInterior(c.x,c.z))continue
  const d=Math.hypot(p.x-c.x,p.z-c.z)
  if(d>bd||!lookingAt(c.x,c.z,8,.35))continue
  if(c.ownerName===playerOwnerName()&&!c.missing)continue
  bd=d;best=c;bGhost=false
 }
 if(typeof mpGhostCarAimed==='function')for(const gh of mpGhostCars.values()){
  if((gh.bits||0)&(4|8|16|32)||!inGarageInterior(gh.x,gh.z))continue
  const d=Math.hypot(p.x-gh.x,p.z-gh.z)
  if(d>bd||!lookingAt(gh.x,gh.z,8,.35))continue
  const own=gh.owner||'',miss=!!(gh.missing||((gh.bits||0)&256))
  if(own===playerOwnerName()&&!miss)continue
  bd=d;best=gh;bGhost=true
 }
 if(!best)return null
 const label=bGhost?((best.owner||'')||'Unbekannt'):carOwnerLabel(best)
 const miss=bGhost?!!(best.missing||((best.bits||0)&256)):!!best.missing
 return {kind:'register',car:best,ghost:bGhost,hint:'F',text:'Fahrzeug umschreiben · Besitzer: '+label+' → '+playerOwnerName()+(miss?' · vermisst':'')}
}
function interactionTarget(){`],
[` if(bs&&lookingAt(bs.x,bs.z,4.8,.3))return {kind:'barber',hint:'F',text:'Kleidershop · Outfit & Frisur'}
 const gc=garageCar()`,
 ` if(bs&&lookingAt(bs.x,bs.z,4.8,.3))return {kind:'barber',hint:'F',text:'Kleidershop · Outfit & Frisur'}
 const rg=garageRegisterTarget()
 if(rg)return rg
 const gc=garageCar()`],
[`  case 'lockedcar':msg(lockpickText(t.car));return true
  case 'car':if(toggleCar(t.car)){using=0;sprint=0;bite.visible=false;equip(active);engineAudio()}return true`,
 `  case 'lockedcar':msg(lockpickText(t.car));return true
  case 'register':
   if(t.ghost){
    const gh=t.car;gh.owner=playerOwnerName();gh.missing=false;gh.bits=(gh.bits||0)&~256
    mpSendAct({a:'registerCar',id:gh.netId})
    beep(660,.08);beep(880,.14,.08);msg('Fahrzeug umgeschrieben · Besitzer: '+playerOwnerName())
   }else registerCarOwnership(t.car)
   return true
  case 'car':if(toggleCar(t.car)){using=0;sprint=0;bite.visible=false;equip(active);engineAudio()}return true`],
[`  if(policeMode&&!c.police&&!c.tow){
   if(policeSeen)alertPolice(1,'Auto gestohlen',c.x,c.z)
   else reportCrime(1,'Auto gestohlen',c.x,c.z)
  }`,
 `  if(!c.police&&!c.tow&&c.ownerName&&c.ownerName!==playerOwnerName())markCarMissing(c)
  if(policeMode&&!c.police&&!c.tow){
   if(policeSeen)alertPolice(1,'Auto gestohlen',c.x,c.z)
   else reportCrime(1,'Auto gestohlen',c.x,c.z)
  }`],
[` }else{
  c.locked=false
  if(mpMode)mpWorldDirty=true
 }
 beep(520,.05);beep(760,.07,.07);beep(980,.1,.15)`,
 ` }else{
  c.locked=false
  markCarMissing(c)
  if(mpMode)mpWorldDirty=true
 }
 beep(520,.05);beep(760,.07,.07);beep(980,.1,.15)`],
[`Kleidershop · verschlossene Autos aufknacken (F halten)'],`,
 `Kleidershop · verschlossene Autos aufknacken (F halten) · in der Garage den Besitzer umschreiben'],`]
])
```

- [ ] **Step 2: Patch ausführen**

Run: `cd "<Benutzerprofil>/AppData/Local/Temp/ruhr-polizei" && DRY=1 node patch-task2.mjs && node patch-task2.mjs`

Expected: `DRY ok: 7 Aenderungen` und `ok: 7 Aenderungen`.

- [ ] **Step 3: Syntax prüfen und bauen**

Run: `cd "<Benutzerprofil>/AppData/Local/Temp/ruhr-polizei" && node --check game.js && node build.mjs`

Expected: `new.html gebaut: …`, keine Syntaxfehler.

- [ ] **Step 4: Rauchtest ausführen (Zwischenstand)**

Run: `cd "<Projektordner>" && node tests/police-owner-smoke.mjs "<Benutzerprofil>/AppData/Local/Temp/ruhr-polizei/new.html"; echo "exit=$?"`

Expected: `"regKind": "register"`, `"regText": "Fahrzeug umschreiben · Besitzer: Altbesitzer → Du"`, `"regOwner": "Du"`, `"regUnlocked": true`, `"regMissingText": "Fahrzeug umschreiben · Besitzer: Zweitbesitzer → Du · vermisst"`, `"regCleared": true`, `"regOutside": true`, `"missingFlag": true`, `"caseMissing": false`, `"kA": null`, `"fail": "playerVelocity is not defined"`, `"ok": false`, `exit=1`. Umschreiben und Vermisst-Flag funktionieren; Polizei-Fall, Geschwindigkeit, Vorhersage und Blockaden fehlen noch.

---

### Task 3: Vermisstes Fahrzeug als Polizeifall und geschwindigkeitsabhängiges Suchfeld

**Files:**
- Modify: `<Benutzerprofil>/AppData/Local/Temp/ruhr-polizei/game.js` (`policeCase`, `policeActiveCases`, `requestBackup`, `wantedTick`, `clearWantedState`, `clearPolice`, `policeCanIdentify`, `psAdvance`, `probReset`, `alertPolice`, `onOutfitChangeSeen`, `playerVelocity`/`samplePlayerDir`/`playerMotionDir`, `probSearchTick`, `buildSearchPlan`, `getSearchPlan`, `toggleCar`, `policeTick`, `drawBigMap`, HUD-Minikarte, `mpPoliceCaseSync`)
- Create: `<Benutzerprofil>/AppData/Local/Temp/ruhr-polizei/patch-task3.mjs`

**Interfaces:**
- Consumes: `c.missing` aus Task 2, `c.netId`, `learnCar`, `makeProfile`, `probReset`/`psAdvance`, `reportCrime`/`requestBackup`, `driving`, `wanted`.
- Produces: `policeCase.missing`/`policeCase.missingCar`; `playerVelocity(force)` (Objekt `{x,z,s,t}`, gecacht 0,05 s, `force=true` misst neu); `playerDirCache.speed`; `flight.speed`; `probReset`-Option `opts.speed` und Feld `f.speed`/`f.k`; `psAdvance` skaliert mit `f.k`; `missingCarActive()`; `startMissingCarCase(c)`; `endMissingCarCase()`; Vermisst-Fall in `policeActiveCases()`, `wantedTick` (auch ohne Sterne), `policeTick` (extra Fall, Festnahme am stehenden Auto), `probSearchTick` (auch ohne Sterne), `policeCanIdentify` (sofortige Erkennung des vermissten Fahrzeugs); Karte/Radar zeigen den Fall.

- [ ] **Step 1: `patch-task3.mjs` schreiben**

```js
import {patch} from './apply.mjs'
patch('game.js',[
// 1) policeCase: Vermisst-Fall
[`corpseAlert:0,corpseAlertT:0,corpseSight:null}`,
 `corpseAlert:0,corpseAlertT:0,corpseSight:null,missing:false,missingCar:null}`],
[` if(policeMode&&wanted>0)out.push(policeCase)
 if(policeMode)for(const c of policeExtraCases)if(c.wanted>0&&c.lastKnown)out.push(c)`,
 ` if(policeMode&&(wanted>0||policeCase.missing))out.push(policeCase)
 if(policeMode)for(const c of policeExtraCases)if((c.wanted>0||c.missing)&&c.lastKnown)out.push(c)`],
[` if(wanted<=0&&!people.some(o=>o.calling))return
 if(time-policeCase.backupT<12)return`,
 ` if(wanted<=0&&!policeCase.missing&&!people.some(o=>o.calling))return
 if(time-policeCase.backupT<12)return`],
// 2) Vermisstenfall: Start/Ende
[`function wantedTick(dt){`,
 `function missingCarActive(){
 return !!(policeMode&&driving&&driving.missing&&!driving.police&&!driving.tow&&driving.ownerName&&driving.ownerName!==playerOwnerName())
}
function startMissingCarCase(c){
 if(!policeMode||bustedState||!c||!c.missing)return
 if(policeCase.missing&&policeCase.missingCar&&policeCase.missingCar.netId===(c.netId||0)&&policeCase.lastKnown&&time-policeCase.lastSeen<2)return
 if(!policeCase.profile)policeCase.profile=makeProfile()
 learnCar(policeCase.profile,c)
 policeCase.missing=true
 policeCase.missingCar={type:c.type,paint:c.carPaint,owner:c.ownerName||'',netId:c.netId||0}
 if(policeCase.state==='idle'||policeCase.state==='return'||policeCase.state==='patrol')policeCase.state='dispatch'
 policeCase.planDirty=true
 const mv=playerMotionDir(),pv=playerVelocity()
 let dx=pv.s>1?pv.x/pv.s:(mv.x||0),dz=pv.s>1?pv.z/pv.s:(mv.z||-1),l=Math.hypot(dx,dz)||1;dx/=l;dz/=l
 policeCase.lastKnown={x:c.x,z:c.z,t:time};policeCase.lastSeen=time
 policeCase.flight={x:dx,z:dz,t:time,vehicle:true,source:'missing',speed:pv.s}
 probReset(c.x,c.z,{x:dx,z:dz,speed:pv.s},true,{seen:false,newEpoch:true,speed:pv.s})
 requestBackup('Vermisstes Fahrzeug')
 msg('Vermisstes Fahrzeug gemeldet – die Polizei errichtet Blockaden!')
}
function endMissingCarCase(){
 if(!policeCase.missing&&!policeCase.missingCar)return
 policeCase.missing=false;policeCase.missingCar=null;policeCase.planDirty=true
 if(wanted<=0){
  policeCase.state='return';policeCase.lastKnown=null;policeCase.lastSeen=-99;policeCase.plan=null;policeCase.flight=null
  policeCase.field=null;policeCase.searched=null;policeCase.searchedInfo=null;policeCase.scanT=0;policeCase.searchWave=0
 }
}
function wantedTick(dt){`],
// 3) wantedTick: Geschwindigkeit im Feld, Vermisst-Fall pflegen
[`   if(wanted>0){
    const f=policeCase.field
    const newInfo=!f||!f.seen||time-(f.sightAt||-99)>1.0
    const need=newInfo||!f||time-(f.lastReset||-99)>.3||Math.hypot(p.x-f.origin.x,p.z-f.origin.z)>1.5
    const dvec={x:fx,z:fz,vehicle:dir.vehicle,source:dir.source}
    policeCase.flight={x:fx,z:fz,t:time,vehicle:dir.vehicle,source:dir.source}
    if(need)probReset(p.x,p.z,dvec,dir.vehicle,{seen:true,newEpoch:newInfo})
   }`,
 `   if(wanted>0||policeCase.missing){
    const f=policeCase.field
    const newInfo=!f||!f.seen||time-(f.sightAt||-99)>1.0
    const need=newInfo||!f||time-(f.lastReset||-99)>.3||Math.hypot(p.x-f.origin.x,p.z-f.origin.z)>1.5
    const spd=dir.speed||0
    const dvec={x:fx,z:fz,vehicle:dir.vehicle,source:dir.source,speed:spd}
    policeCase.flight={x:fx,z:fz,t:time,vehicle:dir.vehicle,source:dir.source,speed:spd}
    if(need)probReset(p.x,p.z,dvec,dir.vehicle,{seen:true,newEpoch:newInfo,speed:spd})
   }`],
[`  if(wanted>0&&time-wantedCrimeT>wantedAutoLimit())clearWantedState('Fahndung abgeklungen – nicht mehr gesucht.')
  if(wanted>0)probSearchTick(dt)
 }else if(policeCase.state==='engaged'||policeCase.state==='dispatch'||policeCase.state==='search')policeCase.state='return'
 updateStars()`,
 `  if(wanted>0&&time-wantedCrimeT>wantedAutoLimit())clearWantedState('Fahndung abgeklungen – nicht mehr gesucht.')
  if(wanted>0)probSearchTick(dt)
 }
 if(policeCase.missing){
  if(policeSeen){
   policeCase.lastKnown={x:p.x,z:p.z,t:time};policeCase.lastSeen=time;policeCase.planDirty=true
   if(policeCase.state!=='engaged')policeCase.state='engaged'
  }
  if(!missingCarActive())endMissingCarCase()
 }
 if(wanted<=0&&!policeCase.missing&&(policeCase.state==='engaged'||policeCase.state==='dispatch'||policeCase.state==='search'))policeCase.state='return'
 if(wanted>0||policeCase.missing)probSearchTick(dt)
 updateStars()`],
[` policeCase.state='return';policeCase.lastKnown=null;policeCase.backup=0;policeCase.plan=null;policeCase.planDirty=true;policeCase.flight=null
 policeCase.field=null;policeCase.searched=null;policeCase.searchedInfo=null;policeCase.scanT=0;policeCase.searchWave=0
 if(text){msg(text);beep(660,.1);beep(520,.09,.09);beep(392,.2,.18)}`,
 ` policeCase.state='return';policeCase.lastKnown=null;policeCase.backup=0;policeCase.plan=null;policeCase.planDirty=true;policeCase.flight=null
 policeCase.field=null;policeCase.searched=null;policeCase.searchedInfo=null;policeCase.scanT=0;policeCase.searchWave=0
 policeCase.missing=false;policeCase.missingCar=null
 if(missingCarActive())startMissingCarCase(driving)
 if(text){msg(text);beep(660,.1);beep(520,.09,.09);beep(392,.2,.18)}`],
[` policeCase.profile=null;policeCase.plan=null;policeCase.planDirty=true;policeCase.searched=null;policeCase.searchedInfo=null;policeCase.flight=null;policeCase.weaponAlertT=-99;policeCase.inspectLk=null;policeCase.seenT=-99;policeCase.field=null;policeCase.scanT=0;policeCase.searchWave=0
 policeExtraCases.length=0`,
 ` policeCase.profile=null;policeCase.plan=null;policeCase.planDirty=true;policeCase.searched=null;policeCase.searchedInfo=null;policeCase.flight=null;policeCase.weaponAlertT=-99;policeCase.inspectLk=null;policeCase.seenT=-99;policeCase.field=null;policeCase.scanT=0;policeCase.searchWave=0;policeCase.missing=false;policeCase.missingCar=null
 policeExtraCases.length=0`],
// 4) Polizei erkennt das vermisste Fahrzeug sofort
[`function policeCanIdentify(x,z,isCar){
 const pr=policeCase.profile;if(!pr)return false
 if(driving){`,
 `function policeCanIdentify(x,z,isCar){
 const pr=policeCase.profile
 if(driving&&driving.missing&&driving.ownerName&&driving.ownerName!==playerOwnerName()&&Math.hypot(driving.x-x,driving.z-z)<(isCar?46:28))return true
 if(!pr)return false
 if(driving){`],
// 5) Feld: Geschwindigkeit skaliert Streuung, Kegel und Vorwaertsdrift
[`function psAdvance(f,dt){
 dt=Math.max(.001,Math.min(dt,1.5))
 const age=Math.max(0,time-f.origin.t),age0=Math.max(0,age-dt)
 const D=f.vehicle?14:10,v0=f.vehicle?1.9:1.15,tau=f.vehicle?28:34`,
 `function psAdvance(f,dt){
 dt=Math.max(.001,Math.min(dt,1.5))
 const age=Math.max(0,time-f.origin.t),age0=Math.max(0,age-dt)
 const k=f.k||1,D=(f.vehicle?14:10)*(.75+.25*k),v0=(f.vehicle?1.9:1.15)*k,tau=f.vehicle?28:34`],
[` const seen=!!(opts&&opts.seen)
 const sigma=vehicle?8.5:7,cone=vehicle?42:20,coneW=hasDir?.42:0`,
 ` const seen=!!(opts&&opts.seen)
 const spd=clamp(+((opts&&opts.speed)||(dir&&dir.speed)||0),0,40)
 const k=vehicle?clamp(spd/13,.65,2.2):clamp(spd/4.2,.65,1.8)
 const sigma=(vehicle?8.5:7)*(.8+.2*k),cone=(vehicle?42:20)*k,coneW=hasDir?Math.min(.62,.42+.08*k):0`],
[` f.heading.x=hx;f.heading.z=hz;f.hasDir=hasDir
 f.vehicle=!!vehicle`,
 ` f.heading.x=hx;f.heading.z=hz;f.hasDir=hasDir
 f.vehicle=!!vehicle;f.speed=spd;f.k=k`],
// 6) Aufrufer: Geschwindigkeit mitgeben
[`  policeCase.flight={x:dir.x,z:dir.z,t:time,vehicle:!!dir.vehicle,source:dir.source}
  probReset(p.x,p.z,dir,!!dir.vehicle,{seen:true,newEpoch:true})
 }
 msg('Verkleidung erkannt – die Polizei kennt dein neues Outfit.')`,
 `  const pv=playerVelocity()
  policeCase.flight={x:dir.x,z:dir.z,t:time,vehicle:!!dir.vehicle,source:dir.source,speed:pv.s}
  probReset(p.x,p.z,dir,!!dir.vehicle,{seen:true,newEpoch:true,speed:pv.s})
 }
 msg('Verkleidung erkannt – die Polizei kennt dein neues Outfit.')`],
[` if(!seen&&wanted>0)for(const o of people){if(o.isCop||o.down||o.calling)continue;`,
 ` if(!seen&&(wanted>0||policeCase.missing))for(const o of people){if(o.isCop||o.down||o.calling)continue;`],
[` if(wanted>0){
  const dir=playerMotionDir()
  policeCase.lastKnown={x:p.x,z:p.z,t:time};policeCase.lastSeen=time;policeCase.planDirty=true`,
 ` if(wanted>0||policeCase.missing){
  const dir=playerMotionDir()
  policeCase.lastKnown={x:p.x,z:p.z,t:time};policeCase.lastSeen=time;policeCase.planDirty=true`],
[` const dir=dirInfo||playerMotionDir()
 const f=policeCase.field
 if(!keepWanted){
  policeCase.flight={x:dir.x,z:dir.z,t:time,vehicle:!!dir.vehicle,source:dir.source||'alert'}
  probReset(x,z,dir,!!dir.vehicle,{seen:false,newEpoch:true})
 }else{
  const newInfo=!f||!f.seen||time-(f.sightAt||-99)>1.0
  policeCase.flight={x:dir.x,z:dir.z,t:time,vehicle:!!dir.vehicle,source:dir.source||'alert'}
  probReset(x,z,dir,!!dir.vehicle,{seen:true,newEpoch:newInfo})`,
 ` const dir=dirInfo||playerMotionDir()
 const f=policeCase.field
 const spd=clamp(+(dir.speed||playerVelocity().s||0),0,40)
 if(!keepWanted){
  policeCase.flight={x:dir.x,z:dir.z,t:time,vehicle:!!dir.vehicle,source:dir.source||'alert',speed:spd}
  probReset(x,z,dir,!!dir.vehicle,{seen:false,newEpoch:true,speed:spd})
 }else{
  const newInfo=!f||!f.seen||time-(f.sightAt||-99)>1.0
  policeCase.flight={x:dir.x,z:dir.z,t:time,vehicle:!!dir.vehicle,source:dir.source||'alert',speed:spd}
  probReset(x,z,dir,!!dir.vehicle,{seen:true,newEpoch:newInfo,speed:spd})`],
[`let playerTrack=null,playerDirCache={x:0,z:-1,t:-99,vehicle:false,source:'facing'}
function samplePlayerDir(){`,
 `let playerTrack=null,playerDirCache={x:0,z:-1,t:-99,vehicle:false,source:'facing',speed:0}
const playerVel={x:0,z:0,s:0,t:-99}
let pvTrack={x:0,z:0,t:-99}
function playerVelocity(force){
 if(!force&&time-playerVel.t<.05)return playerVel
 let vx=0,vz=0,s=0
 if(driving){
  vx=driving.vx||0;vz=driving.vz||0;s=Math.hypot(vx,vz)
  if(s>42){vx=0;vz=0;s=0}
 }else{
  const dt=time-pvTrack.t
  if(dt>.05&&dt<1.2){vx=(p.x-pvTrack.x)/dt;vz=(p.z-pvTrack.z)/dt;s=Math.hypot(vx,vz);if(s>8.5){vx=0;vz=0;s=0}}
 }
 pvTrack.x=p.x;pvTrack.z=p.z;pvTrack.t=time
 playerVel.x=vx;playerVel.z=vz;playerVel.s=Math.min(40,s);playerVel.t=time
 return playerVel
}
function samplePlayerDir(){`],
[` playerTrack.x=p.x;playerTrack.z=p.z;playerTrack.t=time
 playerDirCache={x:dx,z:dz,t:time,vehicle,source}
 return playerDirCache`,
 ` playerTrack.x=p.x;playerTrack.z=p.z;playerTrack.t=time
 playerDirCache={x:dx,z:dz,t:time,vehicle,source,speed:playerVelocity().s}
 return playerDirCache`],
[`  return {x:-Math.sin(yaw),z:-Math.cos(yaw),t:time,vehicle:!!(driving&&!driving.police&&!driving.tow),source:'facing'}`,
 `  return {x:-Math.sin(yaw),z:-Math.cos(yaw),t:time,vehicle:!!(driving&&!driving.police&&!driving.tow),source:'facing',speed:playerVelocity().s}`],
[` if(cs===policeCase){if(wanted<=0)return}else if(!(cs.wanted>0))return
 let f=cs.field
 if(!f){
  const lk=cs.lastKnown;if(!lk)return
  const dir=cs===policeCase?playerMotionDir():(cs.flight||null)
  f=probReset(lk.x,lk.z,dir,!!(cs.flight&&cs.flight.vehicle),{seen:!!cs.seen,newEpoch:true},cs)`,
 ` if(cs===policeCase){if(wanted<=0&&!cs.missing)return}else if(!(cs.wanted>0||cs.missing))return
 let f=cs.field
 if(!f){
  const lk=cs.lastKnown;if(!lk)return
  const dir=cs===policeCase?playerMotionDir():(cs.flight||null)
  f=probReset(lk.x,lk.z,dir,!!(cs.flight&&cs.flight.vehicle),{seen:!!cs.seen,newEpoch:true,speed:(cs.flight&&cs.flight.speed)||0},cs)`],
[` if(!f){const lk=cs.lastKnown||{x:STATION.x,z:STATION.z};f=probReset(lk.x,lk.z,null,false,{seen:false,newEpoch:true},cs)}`,
 ` if(!f){const lk=cs.lastKnown||{x:STATION.x,z:STATION.z};f=probReset(lk.x,lk.z,null,false,{seen:false,newEpoch:true,speed:0},cs)}`],
[` if(!f){f=probReset(cs.lastKnown.x,cs.lastKnown.z,cs===policeCase?playerMotionDir():(cs.flight||null),!!(cs.flight&&cs.flight.vehicle),{seen:!!cs.seen,newEpoch:true},cs);if(!f)return null}`,
 ` if(!f){f=probReset(cs.lastKnown.x,cs.lastKnown.z,cs===policeCase?playerMotionDir():(cs.flight||null),!!(cs.flight&&cs.flight.vehicle),{seen:!!cs.seen,newEpoch:true,speed:(cs.flight&&cs.flight.speed)||0},cs);if(!f)return null}`],
// 7) Vermisstes Auto: Fahndung starten, kein "Taeter erkannt"-Stern, Festnahme am stehenden Auto
[`  if(!c.police&&!c.tow&&c.ownerName&&c.ownerName!==playerOwnerName())markCarMissing(c)
  if(policeMode&&!c.police&&!c.tow){`,
 `  if(!c.police&&!c.tow&&c.ownerName&&c.ownerName!==playerOwnerName())markCarMissing(c)
  if(!c.police&&!c.tow&&c.missing&&c.ownerName&&c.ownerName!==playerOwnerName()&&policeMode&&!bustedState)startMissingCarCase(c)
  if(policeMode&&!c.police&&!c.tow){`],
[`  if(cs.wanted>0)probSearchTick(dt,cs)
 }`,
 `  if(cs.wanted>0||cs.missing)probSearchTick(dt,cs)
 }`],
[`     policeCase.flight={x:hdir.x,z:hdir.z,t:time,vehicle:!!hdir.vehicle,source:hdir.source}
     probReset(hit.x,hit.z,hdir,!!hdir.vehicle,{seen:false,newEpoch:true})
     requestBackup('Merkmale erkannt')
     if(wanted===0)addWanted(1,'Täter erkannt')`,
 `     policeCase.flight={x:hdir.x,z:hdir.z,t:time,vehicle:!!hdir.vehicle,source:hdir.source,speed:hdir.speed||0}
     probReset(hit.x,hit.z,hdir,!!hdir.vehicle,{seen:false,newEpoch:true,speed:hdir.speed||0})
     requestBackup('Merkmale erkannt')
     if(wanted===0&&!policeCase.missing)addWanted(1,'Täter erkannt')`],
[`   if(csLocal&&!driving&&!bustedState&&dist<3.4&&Math.hypot(c.vx,c.vz)<2.6){busted('arrest');return}
   if(csLocal&&csWanted>=3&&!bustedState&&alive.length){`,
 `   if(csLocal&&!driving&&!bustedState&&csWanted>=1&&dist<3.4&&Math.hypot(c.vx,c.vz)<2.6){busted('arrest');return}
   if(csLocal&&policeCase.missing&&!bustedState&&driving&&(policeCase.seen||policeSeen)&&dist<5&&Math.hypot(driving.vx||0,driving.vz||0)<1.8&&(alive.length||dist<3.4)){busted('arrest');return}
   if(csLocal&&csWanted>=3&&!bustedState&&alive.length){`],
// 8) Karte: Suchgebiet auch beim vermissten Auto

[` if(policeMode&&wanted>0&&policeCase.lastKnown){`,
 ` if(policeMode&&(wanted>0||policeCase.missing)&&policeCase.lastKnown){`],
[` if(policeMode)for(const cs of policeExtraCases){\n  if(!(cs.wanted>0&&cs.lastKnown))continue\n  if(!cs.field)`,
 ` if(policeMode)for(const cs of policeExtraCases){\n  if(!((cs.wanted>0||cs.missing)&&cs.lastKnown))continue\n  if(!cs.field)`],
[` if(policeMode)for(const cs of policeExtraCases){\n  if(!(cs.wanted>0&&cs.lastKnown))continue\n  const lk=cs.lastKnown,R=Math.min(38,`,
 ` if(policeMode)for(const cs of policeExtraCases){\n  if(!((cs.wanted>0||cs.missing)&&cs.lastKnown))continue\n  const lk=cs.lastKnown,R=Math.min(38,`],
[`  for(const cs of policeExtraCases){\n   if(!(cs.wanted>0&&cs.lastKnown))continue\n   const lk=cs.lastKnown,ex=`,
 `  for(const cs of policeExtraCases){\n   if(!((cs.wanted>0||cs.missing)&&cs.lastKnown))continue\n   const lk=cs.lastKnown,ex=`],
// 9) MP: Geschwindigkeit im Remote-Feld
[`  cs.flight={x:dir?dir.x:0,z:dir?dir.z:-1,t:time,vehicle:!!r.drive,source:'remote'}
   probReset(px,pz,dir,!!r.drive,{seen:true,newEpoch:fresh},cs)`,
 `  const rspd=r.drive?Math.min(40,Math.abs(+r.drive.s||0)):0
   cs.flight={x:dir?dir.x:0,z:dir?dir.z:-1,t:time,vehicle:!!r.drive,source:'remote',speed:rspd}
   probReset(px,pz,dir,!!r.drive,{seen:true,newEpoch:fresh,speed:rspd},cs)`],
[`   cs.flight={x:0,z:-1,t:time,vehicle:false,source:'remote'}
   probReset(px,pz,null,false,{seen:false,newEpoch:true},cs)`,
 `   cs.flight={x:0,z:-1,t:time,vehicle:false,source:'remote',speed:0}
   probReset(px,pz,null,false,{seen:false,newEpoch:true,speed:0},cs)`]
])
```

- [ ] **Step 2: Patch ausführen**

Run: `cd "<Benutzerprofil>/AppData/Local/Temp/ruhr-polizei" && DRY=1 node patch-task3.mjs && node patch-task3.mjs`

Expected: `DRY ok: 32 Aenderungen` und `ok: 32 Aenderungen`.

- [ ] **Step 3: Syntax prüfen und bauen**

Run: `cd "<Benutzerprofil>/AppData/Local/Temp/ruhr-polizei" && node --check game.js && node build.mjs`

Expected: `new.html gebaut: …`, keine Syntaxfehler.

- [ ] **Step 4: Rauchtest ausführen (Zwischenstand)**

Run: `cd "<Projektordner>" && node tests/police-owner-smoke.mjs "<Benutzerprofil>/AppData/Local/Temp/ruhr-polizei/new.html"; echo "exit=$?"`

Expected: `"stoleEntered": true`, `"missingFlag": true`, `"caseMissing": true`, `"caseField": true`, `"caseEnded": true`, `"syncMissing": false`, `"spdB": 26`, `"kA": 0.65`, `"kB": 2`, `"aheadFast"` > `"aheadSlow"` + 2, `"fail": "policeInterceptTarget is not defined"`, `"ok": false`, `exit=1`. Vermisst-Fall und Geschwindigkeitsfeld funktionieren; Vorhersage, Blockaden und MP-Bit 256 fehlen noch.

---

### Task 4: Vorausschauende Verfolgung und vorgezogener Suchkordon

**Files:**
- Modify: `<Benutzerprofil>/AppData/Local/Temp/ruhr-polizei/game.js` (`policeInterceptTarget` neu, `policeTick`-Sichtverfolgung, `buildSearchPlan`-Kordon)
- Create: `<Benutzerprofil>/AppData/Local/Temp/ruhr-polizei/patch-task4.mjs`

**Interfaces:**
- Consumes: `playerVelocity()`, `driving`, `policeCase`/`cs`-Feld `f.speed`, `f.vehicle`, `f.hasDir`, `f.heading`, `TRAFFIC.nodes`, `WORLD_LIM`.
- Produces: `policeInterceptTarget(role,ux,uz)` → `{x,z,lead}` (Rolle 0 direkter Abfangpunkt voraus, Rolle ≥ 1 Flanke voraus + seitlich versetzt, geklemmt auf `±(WORLD_LIM−4)`); `policeTick` nutzt es bei Sichtkontakt in `csLocal` statt fester 0,7/1,6 s; `buildSearchPlan` verschiebt den Kordon um `proj=clamp(f.speed·(f.vehicle?3,2:2); 0; 110)` Meter in Fahrtrichtung, prüft Kandidaten relativ zur projizierten Position (`R·0,35 … R·1,25`) und relativ zum Ursprung (`R·0,35 … R·2,2+proj`) und erlaubt den Kordon auch bei `cs.missing`.

- [ ] **Step 1: `patch-task4.mjs` schreiben**

```js
import {patch} from './apply.mjs'
patch('game.js',[
// 1) Vorhersagepunkt: Geschwindigkeit, Flankenversatz, Ankunftszeit
[`function policeSearchRadius(cs){`,
 `function policeInterceptTarget(role,ux,uz){
 const pv=playerVelocity(),spd=pv.s
 const dU=Math.hypot((ux===undefined?p.x:ux)-p.x,(uz===undefined?p.z:uz)-p.z)
 const uSpd=spd>10?16:12
 const lead=clamp(dU/uSpd,.35,spd>10?4.2:2.4)
 const hd=spd>.5?Math.atan2(pv.z,pv.x):-Math.PI/2
 let tx=p.x+pv.x*lead,tz=p.z+pv.z*lead
 if(role){
  const side=clamp(spd*.9+6,8,24)
  const a=hd+((role%2)?1:-1)*1.15
  tx+=Math.cos(a)*side;tz+=Math.sin(a)*side
 }
 return {x:clamp(tx,-WORLD_LIM+4,WORLD_LIM-4),z:clamp(tz,-WORLD_LIM+4,WORLD_LIM-4),lead}
}
function policeSearchRadius(cs){`],
[`    if(csSeen){
     if(csLocal){
      const vx=driving?driving.vx:0,vz=driving?driving.vz:0
      if(u.role===0){tx=p.x+vx*.7;tz=p.z+vz*.7}
      else{const a=u.role*2.1;tx=p.x+vx*1.6+Math.cos(a)*10;tz=p.z+vz*1.6+Math.sin(a)*10}
     }else if(cs.remoteId){`,
 `    if(csSeen){
     if(csLocal){
      const it=policeInterceptTarget(u.role||0,c.x,c.z);tx=it.x;tz=it.z
     }else if(cs.remoteId){`],
// 2) Kordon weiter vorn: um die vorhergesagte Position in ~3 s
[` }else if((wanted>=2||policeUnits.length>=2)&&nodes.length){
  const cands=[]
  for(const n of nodes){
   const dx=n.x-origin.x,dz=n.z-origin.z,dc=Math.hypot(dx,dz)
   if(dc<R*.7||dc>R*1.75||Math.abs(n.x)>WORLD_LIM-6||Math.abs(n.z)>WORLD_LIM-6)continue
   const da=Math.abs(norm(Math.atan2(dz,dx)-fa))
   if(da>PI*.55)continue
   cands.push({x:n.x,z:n.z,node:n.i,dc,da})`,
 ` }else if((wanted>=2||policeUnits.length>=2||cs.missing)&&nodes.length){
  const cands=[]
  const proj=clamp((f.speed||0)*(f.vehicle?3.2:2),0,110)
  const hx=f.hasDir?f.heading.x:Math.cos(fa),hz=f.hasDir?f.heading.z:Math.sin(fa)
  const cx=origin.x+hx*proj,cz=origin.z+hz*proj
  for(const n of nodes){
   const dx=n.x-cx,dz=n.z-cz,dc=Math.hypot(dx,dz),d0=Math.hypot(n.x-origin.x,n.z-origin.z)
   if(dc<R*.35||dc>R*1.25||d0<R*.35||d0>R*2.2+proj||Math.abs(n.x)>WORLD_LIM-6||Math.abs(n.z)>WORLD_LIM-6)continue
   const da=Math.abs(norm(Math.atan2(dz,dx)-fa))
   if(da>PI*.55)continue
   cands.push({x:n.x,z:n.z,node:n.i,dc,da})`]
])
```

- [ ] **Step 2: Patch ausführen**

Run: `cd "<Benutzerprofil>/AppData/Local/Temp/ruhr-polizei" && DRY=1 node patch-task4.mjs && node patch-task4.mjs`

Expected: `DRY ok: 3 Aenderungen` und `ok: 3 Aenderungen`.

- [ ] **Step 3: Syntax prüfen und bauen**

Run: `cd "<Benutzerprofil>/AppData/Local/Temp/ruhr-polizei" && node --check game.js && node build.mjs`

Expected: `new.html gebaut: …`, keine Syntaxfehler.

- [ ] **Step 4: Rauchtest ausführen (Zwischenstand)**

Run: `cd "<Projektordner>" && node tests/police-owner-smoke.mjs "<Benutzerprofil>/AppData/Local/Temp/ruhr-polizei/new.html"; echo "exit=$?"`

Expected: `"pvS": 20`, `"lead": 0.5`, `"predAhead": 10`, `"flankDx"` > 4, `"predAheadStop": 0`, `"syncMissing": false`, `"fail": "clearBlockades is not defined"`, `"ok": false`, `exit=1`. Vorhersage funktioniert; Blockaden und MP-Bit 256 fehlen noch.

---

### Task 5: Polizei-Blockaden

**Files:**
- Modify: `<Benutzerprofil>/AppData/Local/Temp/ruhr-polizei/game.js` (`blockades`, `pickBlockadeSpot`, `placeBlockade`, `removeBlockade`, `clearBlockades`, `policeBlockadesTick` neu; Aufruf in `policeTick`; `clearPolice`)
- Create: `<Benutzerprofil>/AppData/Local/Temp/ruhr-polizei/patch-task5.mjs`

**Interfaces:**
- Consumes: `TRAFFIC.nodes` (`edges[].to/dx/dz/len`, `n.hw`), `roadAt`, `addBox`, `box`, `group`, `mesh`, `cube`, `car(x,z,0,'police')`, `refreshCarHitbox`, `freeSpokes`, `obstacles`, `cars`, `people`, `playerVelocity()`, `policeCase.flight`, `yaw`, `wanted`.
- Produces: `blockades` (Array `{x,z,ang,node,grp,boxes,car,builtT}`); `pickBlockadeSpot(ox,oz,fx,fz,spd)` → `{x,z,ang,node,target}` oder `null` (Straßenkanten-Mittelpunkt voraus, Zielentfernung `clamp(32+spd·2,6; 32; 112)`, Fenster bis `max(target+95,130)`); `placeBlockade(x,z,ang,node)` (4 Schilder `box` + 4 Kollisionsboxen `addBox(x+cos·lx, z−sin·lx, 1.0, 0.22, ang, 1.2)` + quer stehendes Polizeiauto `angle=ang+π/2` an `(x+sin·2,4, z+cos·2,4)` mit `police=true`, Blaulicht-Meshes); `removeBlockade(b)` (Boxen, Auto inkl. Bounds/Spokes/Body, Gruppe entfernen); `clearBlockades()`; `policeBlockadesTick(dt)` (max. 4, alle 2,2 s ergänzen, älter 42 s oder > 280 m entfernen, bei `!policeMode`/`bustedState`/weder `wanted` noch `missing` sofort alle entfernen, Gast tut nichts); Aufruf am Ende von `policeTick` vor `sirenAudio()`; `clearPolice()` ruft `clearBlockades()`.

- [ ] **Step 1: `patch-task5.mjs` schreiben**

```js
import {patch} from './apply.mjs'
patch('game.js',[
[`function policeTick(dt){`,
 `const blockades=[]
let blockadeT=0
function pickBlockadeSpot(ox,oz,fx,fz,spd){
 if(!TRAFFIC||!TRAFFIC.nodes||!TRAFFIC.nodes.length)return null
 const fl=Math.hypot(fx,fz)||1;fx/=fl;fz/=fl
 const target=clamp(32+spd*2.6,32,112)
 let best=null,bs=1e9
 for(const n of TRAFFIC.nodes){
  if(!n.edges||!n.edges.length||n.hw<3)continue
  for(const e of n.edges){
   const m=e.to;if(!m||m.hw<3)continue
   const mx=(n.x+m.x)*.5,mz=(n.z+m.z)*.5
   if(!roadAt(mx,mz))continue
   const rx=mx-ox,rz=mz-oz,along=rx*fx+rz*fz
   if(along<14||along>Math.max(target+95,130))continue
   const perp=Math.abs(rx*fz-rz*fx)
   if(perp>18+spd*1.1)continue
   if(Math.hypot(mx-p.x,mz-p.z)<26)continue
   if(blockades.some(b=>Math.hypot(b.x-mx,b.z-mz)<30))continue
   if(cars.some(c=>Math.hypot(c.x-mx,c.z-mz)<6.5))continue
   if(people.some(o=>!o.down&&Math.hypot(o.body.position.x-mx,o.body.position.z-mz)<5))continue
   const ang=Math.atan2(-e.dx,-e.dz)+Math.PI/2
   const sc=Math.abs(along-target)+perp*2.2+(n.hw>=3.6?0:6)+(m.hw>=3.6?0:6)
   if(sc<bs){bs=sc;best={x:mx,z:mz,ang,node:n.i,target}}
  }
 }
 return best
}
function placeBlockade(x,z,ang,node){
 const grp=group(scene,x,0,z);grp.rotation.y=ang
 const boxes=[];const co=Math.cos(ang),si=Math.sin(ang)
 const wood=0xd9a021,woodD=0x8a5a12,stripe=0xf2f2f2,red=0xd9382b
 for(let i=-1.5;i<=1.5;i+=1){
  const lx=i*1.05
  box(grp,wood,lx,.62,0,1.02,.26,.09)
  box(grp,stripe,lx,.62,0,1.02,.07,.11)
  box(grp,woodD,lx,.28,0,.10,.62,.10)
  box(grp,red,lx,1.0,.05,.16,.16,.16)
  boxes.push(addBox(x+co*lx,z-si*lx,1.0,.22,ang,1.2))
 }
 const cx=x+si*2.4,cz=z+co*2.4,carAng=ang+Math.PI/2
 let pcar=null
 try{pcar=car(cx,cz,0,'police')}catch{}
 if(pcar){
  pcar.police=true;pcar.loose=false;pcar.aiTraffic=false;pcar.locked=false;pcar.ownerName='';pcar.abandoned=false;pcar.settled=false
  pcar.angle=carAng;pcar.body.rotation.y=carAng;Object.assign(pcar.bounds,{x:cx,z:cz,angle:carAng});refreshCarHitbox(pcar)
  pcar.y=ground(cx,cz)-.013;pcar.body.position.set(cx,pcar.y,cz)
  const m0=new T.MeshBasicMaterial({color:0x16337a}),m1=new T.MeshBasicMaterial({color:0xff2d3a})
  mesh(pcar.body,cube,m0,-.4,pcar.bounds.h+.07,.18,.56,.15,.28)
  mesh(pcar.body,cube,m1,.4,pcar.bounds.h+.07,.18,.56,.15,.28)
 }
 const b={x,z,ang,node,grp,boxes,car:pcar,builtT:time}
 blockades.push(b)
 return b
}
function removeBlockade(b){
 if(!b)return
 for(const bx of b.boxes||[]){const i=obstacles.indexOf(bx);if(i>=0){obstacles.splice(i,1);obsDirty=true}}
 if(b.car){
  const c=b.car
  const bi=obstacles.indexOf(c.bounds);if(bi>=0){obstacles.splice(bi,1);obsDirty=true}
  const ci=cars.indexOf(c);if(ci>=0)cars.splice(ci,1)
  try{scene.remove(c.body)}catch{}
  try{freeSpokes(c)}catch{}
  b.car=null
 }
 try{scene.remove(b.grp)}catch{}
 obsDirty=true
}
function clearBlockades(){
 for(const b of [...blockades])removeBlockade(b)
 blockades.length=0;blockadeT=0
}
function policeBlockadesTick(dt){
 if(mpMode&&mpRole==='guest')return
 if(!policeMode||bustedState||(!wanted&&!policeCase.missing)){if(blockades.length)clearBlockades();blockadeT=0;return}
 for(const b of [...blockades])if(time-b.builtT>42||Math.hypot(b.x-p.x,b.z-p.z)>280){removeBlockade(b);const i=blockades.indexOf(b);if(i>=0)blockades.splice(i,1)}
 const want=Math.min(4,1+(wanted>=2?1:0)+(wanted>=3?1:0)+(wanted>=4?1:0)+(policeCase.missing?1:0))
 while(blockades.length>want)removeBlockade(blockades.pop())
 blockadeT-=dt
 if(blockadeT>0||blockades.length>=want)return
 blockadeT=2.2
 const pv=playerVelocity(),spd=pv.s
 let fx=pv.s>.5?pv.x/pv.s:0,fz=pv.s>.5?pv.z/pv.s:0
 if(!fx&&!fz){const fl=policeCase.flight;if(fl&&fl.x!==undefined&&time-fl.t<20){fx=fl.x;fz=fl.z}else{fx=-Math.sin(yaw);fz=-Math.cos(yaw)}}
 const spot=pickBlockadeSpot(p.x,p.z,fx,fz,spd)
 if(spot)placeBlockade(spot.x,spot.z,spot.ang,spot.node)
}
function policeTick(dt){`],
[` sirenAudio()
}

// --- Multiplayer: Peer-to-Peer`,
 ` policeBlockadesTick(dt)
 sirenAudio()
}

// --- Multiplayer: Peer-to-Peer`],
[` stopSiren();policeCase.state='idle';`,
 ` stopSiren();clearBlockades();policeCase.state='idle';`]
])
```

- [ ] **Step 2: Patch ausführen**

Run: `cd "<Benutzerprofil>/AppData/Local/Temp/ruhr-polizei" && DRY=1 node patch-task5.mjs && node patch-task5.mjs`

Expected: `DRY ok: 3 Aenderungen` und `ok: 3 Aenderungen`.

- [ ] **Step 3: Syntax prüfen und bauen**

Run: `cd "<Benutzerprofil>/AppData/Local/Temp/ruhr-polizei" && node --check game.js && node build.mjs`

Expected: `new.html gebaut: …`, keine Syntaxfehler.

- [ ] **Step 4: Rauchtest ausführen (Zwischenstand)**

Run: `cd "<Projektordner>" && node tests/police-owner-smoke.mjs "<Benutzerprofil>/AppData/Local/Temp/ruhr-polizei/new.html"; echo "exit=$?"`

Expected: `"blockadePlaced": true`, `"blockadeCount": 2`, `"blockadeOnRoad": true`, `"blockadeBoxes": 4`, `"blockadeBoxInObs": true`, `"blockadeCar": true`, `"clearEmpty": true`, `"clearedByPolice": true`, `"spotOk": true`, `"spotTargetSlow": 32`, `"spotTargetFast": 110`, `"syncMissing": false`, `"ok": false`, `exit=1`. Einzelspieler ist vollständig; nur MP-Bit 256 fehlt noch.

---

### Task 6: Mehrspieler – Besitzer umschreiben, Vermisst-Bit und Remote-Vermisstfall

**Files:**
- Modify: `<Benutzerprofil>/AppData/Local/Temp/ruhr-polizei/game.js` (`mpBuildWorld`, `mpApplyWorld`, `mpMakeCarGhost`, `mpHostApplyAct`, `mpHostRegisterCar` neu, `mpHostCarUnlock`, `mpHostCarEnter`, `mpGuestCarTake`, `mpPoliceCaseSync`)
- Create: `<Benutzerprofil>/AppData/Local/Temp/ruhr-polizei/patch-task6.mjs`

**Interfaces:**
- Consumes: `c.missing`, `c.ownerName`, `garageRegisterTarget`/`actOnTarget`-Geisterzweig aus Task 2 (`{a:'registerCar',id}`), `mpSendAct`, `mpTakenCars`, `r.drive` (`{t,c,id,x,z,a,s}`), `policeExtraCases`, `probReset`, `policeDropCase`.
- Produces: Welt-Snapshot `w.cars`-Eintrag `[netId,x,z,angle,bits,paint,damage,type,ownerName]` mit Bit `256` = vermisst; Geisterfeld `gh.missing`; Host-Aktion `registerCar` → `mpHostRegisterCar(g,id)` (prüft `inGarageInterior(r.x,r.z)`, `inGarageInterior(c.x,c.z)`, Abstand ≤ 7 m; setzt `ownerName=r.name||'Spieler'`, `missing=false`, `locked=false`, `mpWorldDirty=true`); `mpHostCarUnlock`/`mpHostCarEnter` setzen `c.missing=true`, wenn der Gast nicht der Besitzer ist; `carTake`-Actback enthält `owner` und `miss`; `mpGuestCarTake` übernimmt `ownerName`/`missing`; `mpPoliceCaseSync` legt bei `rMissing` (Gast fährt Auto aus `mpTakenCars` mit `missing=true`) einen Fall mit `cs.missing=true` an bzw. hält ihn, führt `lastKnown`, `flight` und Wahrscheinlichkeitsfeld an Position/Richtung/Geschwindigkeit des Gastwagens nach und löscht den Fall nicht bei `wanted=0`, solange `rMissing` gilt.

- [ ] **Step 1: `patch-task6.mjs` schreiben**

```js
import {patch} from './apply.mjs'
patch('game.js',[
// 1) Welt-Snapshot: Bit 256 = vermisst
[`(c.settled?64:0)|(c.locked?128:0),(c.carPaint||0)&0xffffff,Math.min(3,Math.round(c.damage||0)),c.type,c.ownerName||'']`,
 `(c.settled?64:0)|(c.locked?128:0)|(c.missing?256:0),(c.carPaint||0)&0xffffff,Math.min(3,Math.round(c.damage||0)),c.type,c.ownerName||'']`],
[`gh.bits=e[4]|0;gh.owner=e[8]||''`,
 `gh.bits=e[4]|0;gh.owner=e[8]||'';gh.missing=!!((e[4]|0)&256)`],
[`visualWheels:vis.visualWheels||[],speed:0,steer:0,owner:''}`,
 `visualWheels:vis.visualWheels||[],speed:0,steer:0,owner:'',missing:false}`],
// 2) Gast-Aktionen
[` if(d.a==='unlockCar'){mpHostCarUnlock(g,+d.id);return}
 if(d.a==='exitCar'){mpHostCarExit(d);return}`,
 ` if(d.a==='unlockCar'){mpHostCarUnlock(g,+d.id);return}
 if(d.a==='registerCar'){mpHostRegisterCar(g,+d.id);return}
 if(d.a==='exitCar'){mpHostCarExit(d);return}`],
[`function mpHostCarUnlock(g,id){
 const r=g&&g.conn?mpRemotes.get(g.conn.peer):null;if(!r)return
 const c=cars.find(x=>x.netId===id&&!x.mpTaken);if(!c||!c.locked)return
 const px=r.drive&&typeof r.drive.x==='number'?r.drive.x:r.x,pz=r.drive&&typeof r.drive.z==='number'?r.drive.z:r.z
 if(Math.hypot(px-c.x,pz-c.z)>5)return
 c.locked=false;mpWorldDirty=true
}`,
 `function mpHostRegisterCar(g,id){
 const r=g&&g.conn?mpRemotes.get(g.conn.peer):null;if(!r)return
 const c=cars.find(x=>x.netId===id&&!x.mpTaken);if(!c)return
 if(!inGarageInterior(r.x,r.z)||!inGarageInterior(c.x,c.z))return
 if(Math.hypot(r.x-c.x,r.z-c.z)>7)return
 c.ownerName=r.name||'Spieler';c.missing=false;c.locked=false;mpWorldDirty=true
}
function mpHostCarUnlock(g,id){
 const r=g&&g.conn?mpRemotes.get(g.conn.peer):null;if(!r)return
 const c=cars.find(x=>x.netId===id&&!x.mpTaken);if(!c||!c.locked)return
 const px=r.drive&&typeof r.drive.x==='number'?r.drive.x:r.x,pz=r.drive&&typeof r.drive.z==='number'?r.drive.z:r.z
 if(Math.hypot(px-c.x,pz-c.z)>5)return
 if(c.ownerName&&c.ownerName!==(r.name||'Mitspieler'))c.missing=true
 c.locked=false;mpWorldDirty=true
}`],
[` const c=cars.find(x=>x.netId===id&&!x.mpTaken);if(!c)return
 if(c.wreck||c.disabled||c.tow||c.police||c.locked)return
 if(Math.hypot(r.x-c.x,r.z-c.z)>6.5&&!(r.drive&&Math.hypot(r.drive.x-c.x,r.drive.z-c.z)<6.5))return
 c.mpTaken=true;c.mpOwner=r.id`,
 ` const c=cars.find(x=>x.netId===id&&!x.mpTaken);if(!c)return
 if(c.wreck||c.disabled||c.tow||c.police||c.locked)return
 if(Math.hypot(r.x-c.x,r.z-c.z)>6.5&&!(r.drive&&Math.hypot(r.drive.x-c.x,r.drive.z-c.z)<6.5))return
 if(c.ownerName&&c.ownerName!==(r.name||'Mitspieler'))c.missing=true
 c.mpTaken=true;c.mpOwner=r.id`],
[`try{g.conn.send({t:'actback',a:'carTake',id:c.netId,type:c.type,paint:c.carPaint,x:+c.x.toFixed(2),z:+c.z.toFixed(2),ang:+c.angle.toFixed(2)})}catch{}`,
 `try{g.conn.send({t:'actback',a:'carTake',id:c.netId,type:c.type,paint:c.carPaint,owner:c.ownerName||'',miss:c.missing?1:0,x:+c.x.toFixed(2),z:+c.z.toFixed(2),ang:+c.angle.toFixed(2)})}catch{}`],
[` c.mpNetId=id;c.netId=id;c.locked=false;c.ownerName=''`,
 ` c.mpNetId=id;c.netId=id;c.locked=false;c.ownerName=d.owner||'';c.missing=!!+d.miss`],
// 3) Remote-Fall: vermisstes Gast-Fahrzeug wird verfolgt
[`function mpPoliceCaseSync(r,me){
 if(!r||!me)return
 let cs=null
 for(const c of policeExtraCases)if(c.remote&&c.remoteId===r.id){cs=c;break}
 const w=me.w&&typeof me.w==='object'?me.w:null
 const wl=w?Math.max(0,Math.min(5,+w.wanted||0)):0
 if(wl<=0){if(cs)policeDropCase(cs);return}
 if(!cs){cs={id:'mp:'+r.id,remote:true,remoteId:r.id,name:r.name||'Spieler',wanted:wl,lastKnown:null,lastSeen:-99,seen:false,plan:null,planDirty:true,searched:new Set(),searchedInfo:new Map(),field:null,flight:null,scanT:0,searchWave:0,inspectLk:null,lastSync:time};policeExtraCases.push(cs)}
 const prevW=cs.wanted||0
 cs.name=r.name||cs.name;cs.wanted=wl;cs.lastSync=time
 const px=+me.x||r.x||0,pz=+me.z||r.z||0
 const seen=!!+w.seen
 const had=prevW>0
 if(seen){
  const prev=cs.lastKnown
  const dx=prev?px-prev.x:0,dz=prev?pz-prev.z:0,mv=Math.hypot(dx,dz)
  const dir=mv>.35?{x:dx/mv,z:dz/mv}:(cs.flight?{x:cs.flight.x,z:cs.flight.z}:null)
  const wasSeen=cs.seen
  const fresh=!had||!wasSeen||!cs.field||!cs.field.seen||time-(cs.field.sightAt||-99)>1.0
  const need=fresh||!prev||time-prev.t>1.5||mv>1.6
  cs.seen=true;if(!wasSeen)cs.sightT=time
  cs.lastSeen=time
  if(need){
   cs.lastKnown={x:px,z:pz,t:time}
   const rspd=r.drive?Math.min(40,Math.abs(+r.drive.s||0)):0
   cs.flight={x:dir?dir.x:0,z:dir?dir.z:-1,t:time,vehicle:!!r.drive,source:'remote',speed:rspd}
   probReset(px,pz,dir,!!r.drive,{seen:true,newEpoch:fresh,speed:rspd},cs)
   cs.planDirty=true
  }
   }else{
  cs.seen=false
  if(!had||!cs.lastKnown||wl>prevW){
   cs.lastKnown={x:px,z:pz,t:time}
   cs.flight={x:0,z:-1,t:time,vehicle:false,source:'remote',speed:0}
   probReset(px,pz,null,false,{seen:false,newEpoch:true,speed:0},cs)
   cs.planDirty=true
  }
 }
}`,
 `function mpPoliceCaseSync(r,me){
 if(!r||!me)return
 let cs=null
 for(const c of policeExtraCases)if(c.remote&&c.remoteId===r.id){cs=c;break}
 const w=me.w&&typeof me.w==='object'?me.w:null
 const wl=w?Math.max(0,Math.min(5,+w.wanted||0)):0
 const taken=r.drive&&r.carNet?mpTakenCars.get(r.carNet):null
 const rMissing=!!(taken&&taken.missing&&r.drive)
 if(wl<=0&&!rMissing){if(cs)policeDropCase(cs);return}
 if(!cs){cs={id:'mp:'+r.id,remote:true,remoteId:r.id,name:r.name||'Spieler',wanted:wl,missing:false,missingCar:null,lastKnown:null,lastSeen:-99,seen:false,plan:null,planDirty:true,searched:new Set(),searchedInfo:new Map(),field:null,flight:null,scanT:0,searchWave:0,inspectLk:null,lastSync:time};policeExtraCases.push(cs)}
 const prevW=cs.wanted||0,wasMissing=!!cs.missing
 cs.name=r.name||cs.name;cs.wanted=wl;cs.missing=rMissing;cs.lastSync=time
 if(rMissing){
  cs.missingCar={type:taken.type,paint:taken.carPaint,owner:taken.ownerName||'',netId:taken.netId||0}
  const spd=Math.min(40,Math.abs(+r.drive.s||0)),px2=+r.drive.x||+me.x||r.x||0,pz2=+r.drive.z||+me.z||r.z||0
  const a=+r.drive.a||0,dirV={x:-Math.sin(a),z:-Math.cos(a),speed:spd}
  cs.seen=false;cs.lastKnown={x:px2,z:pz2,t:time};cs.lastSeen=time;cs.planDirty=true
  cs.flight={x:dirV.x,z:dirV.z,t:time,vehicle:true,source:'missing',speed:spd}
  probReset(px2,pz2,dirV,true,{seen:false,newEpoch:!wasMissing||!cs.field,speed:spd},cs)
 }
 const px=+me.x||r.x||0,pz=+me.z||r.z||0
 const seen=!!(w&&+w.seen)
 const had=prevW>0
 if(seen&&!rMissing){
  const prev=cs.lastKnown
  const dx=prev?px-prev.x:0,dz=prev?pz-prev.z:0,mv=Math.hypot(dx,dz)
  const dir=mv>.35?{x:dx/mv,z:dz/mv}:(cs.flight?{x:cs.flight.x,z:cs.flight.z}:null)
  const wasSeen=cs.seen
  const fresh=!had||!wasSeen||!cs.field||!cs.field.seen||time-(cs.field.sightAt||-99)>1.0
  const need=fresh||!prev||time-prev.t>1.5||mv>1.6
  cs.seen=true;if(!wasSeen)cs.sightT=time
  cs.lastSeen=time
  if(need){
   cs.lastKnown={x:px,z:pz,t:time}
   const rspd=r.drive?Math.min(40,Math.abs(+r.drive.s||0)):0
   cs.flight={x:dir?dir.x:0,z:dir?dir.z:-1,t:time,vehicle:!!r.drive,source:'remote',speed:rspd}
   probReset(px,pz,dir,!!r.drive,{seen:true,newEpoch:fresh,speed:rspd},cs)
   cs.planDirty=true
  }
   }else if(!rMissing){
  cs.seen=false
  if(!had||!cs.lastKnown||wl>prevW){
   cs.lastKnown={x:px,z:pz,t:time}
   cs.flight={x:0,z:-1,t:time,vehicle:false,source:'remote',speed:0}
   probReset(px,pz,null,false,{seen:false,newEpoch:true,speed:0},cs)
   cs.planDirty=true
  }
 }
}`]
])
```

- [ ] **Step 2: Patch ausführen**

Run: `cd "<Benutzerprofil>/AppData/Local/Temp/ruhr-polizei" && DRY=1 node patch-task6.mjs && node patch-task6.mjs`

Expected: `DRY ok: 9 Aenderungen` und `ok: 9 Aenderungen`.

- [ ] **Step 3: Syntax prüfen und bauen**

Run: `cd "<Benutzerprofil>/AppData/Local/Temp/ruhr-polizei" && node --check game.js && node build.mjs`

Expected: `new.html gebaut: …`, keine Syntaxfehler.

- [ ] **Step 4: Rauchtest ausführen (muss jetzt bestehen)**

Run: `cd "<Projektordner>" && node tests/police-owner-smoke.mjs "<Benutzerprofil>/AppData/Local/Temp/ruhr-polizei/new.html"; echo "exit=$?"`

Expected: `"regKind": "register"`, `"regCleared": true`, `"missingFlag": true`, `"caseMissing": true`, `"caseEnded": true`, `"syncMissing": true`, `"spdB": 26`, `"aheadFast": 37.11`, `"predAhead": 10`, `"blockadeCount": 2`, `"clearEmpty": true`, `"clearedByPolice": true`, `"spotOk": true`, `"errs": []`, `"ok": true`, `exit=0`.

- [ ] **Step 5: Theorie-Check Mehrspieler (Code lesen, keine weiteren Tests)**

Prüfe diese Punkte in `game.js`:
1. `mpBuildWorld` setzt `|(c.missing?256:0)` in den Bits, Besitzer bleibt Index 8; `mpApplyWorld` schreibt `gh.missing=!!((e[4]|0)&256)`; `gh.owner=e[8]||''` bleibt. `garageRegisterTarget` erkennt ein fremdes/vermisstes Geisterauto in der Garage über `gh.owner` und `gh.missing` (oder Bit 256) und liefert `kind:'register',ghost:true`; `actOnTarget` setzt lokal `gh.owner`, `gh.missing=false`, löscht Bit 256 und sendet `registerCar`.
2. `mpHostApplyAct` leitet `registerCar` an `mpHostRegisterCar` weiter; der Host prüft, dass der Gast (`r.x/z` auf dem Fußweg) und das Auto in der Garage stehen und ≤ 7 m auseinander sind, und setzt Besitzer, `missing=false`, `locked=false`, `mpWorldDirty=true`. Der nächste Snapshot (≤ 130 ms) verteilt den neuen Besitzer an alle.
3. `mpHostCarUnlock` und `mpHostCarEnter` setzen `c.missing=true`, wenn `c.ownerName` gesetzt und ≠ `r.name||'Mitspieler'`; `mpHostCarEnter` sendet `owner` und `miss` im `carTake`-Actback; `mpGuestCarTake` schreibt `c.ownerName=d.owner||''; c.missing=!!+d.miss`. `mpHostCarExit` gibt das Auto mit bestehendem `missing`-Flag zurück; der nächste Snapshot trägt Bit 256.
4. `mpPoliceCaseSync`: `taken=r.drive&&r.carNet?mpTakenCars.get(r.carNet):null`, `rMissing=!!(taken&&taken.missing&&r.drive)`. Bei `wl<=0&&!rMissing` wird der Fall gelöscht, sonst bei `rMissing` angelegt/aktualisiert: `lastKnown`/`flight` aus `r.drive.x/z/a/s`, `probReset` mit `speed:spd` und `newEpoch:!wasMissing||!cs.field`. `cs.missing` bleibt true, solange `rMissing`; `policeActiveCases` nimmt `c.missing` mit auf, der Extra-Fall-Schleife in `policeTick` ruft `probSearchTick` auch bei `cs.missing`, und `lastSync` wird bei jedem Gast-Statuspaket erneuert.
5. Keine Endlosschleife: Sobald der Gast aussteigt (`r.drive=null`), ist `rMissing=false`; bei `wl<=0` löscht der nächste Sync den Fall. Blockaden werden für Remote-Fälle nicht gebaut (`policeBlockadesTick` nutzt nur lokale `wanted`/`policeCase.missing`).
6. `clearPolice` entfernt alle Blockaden (Boxen, Polizeiautos, Gruppen) und setzt `policeCase.missing=false;policeCase.missingCar=null`; `setPoliceMode(false)` ruft `clearPolice`.

---

### Task 7: Einbau, Abnahme und Hochladen

**Files:**
- Modify: `RuhrCity/RuhrCity.html` (ersetzt durch gebautes `new.html`)
- Test: `tests/police-owner-smoke.mjs`, `tests/car-owner-smoke.mjs`, `tests/ruhrcity-physics.test.mjs`

**Interfaces:**
- Consumes: alle vorherigen Aufgaben.
- Produces: spielbare, geprüfte `RuhrCity/RuhrCity.html`.

- [ ] **Step 1: Gebaute Datei einspielen und Physik-Block prüfen**

```bash
cp "<Benutzerprofil>/AppData/Local/Temp/ruhr-polizei/new.html" "<Projektordner>/RuhrCity/RuhrCity.html"
cd "<Projektordner>" && md5sum RuhrCity/RuhrCity.html && awk '/\/\/ <<< CAR PHYSICS/,/\/\/ CAR PHYSICS >>>/' RuhrCity/RuhrCity.html | md5sum
```
Expected: Datei-MD5 `3a517ca606c938035d1cee4deb359141` (bzw. neuer MD5 nach Task 6-Build), Physik-Block `409e02767df491d5d4d8cfe802dff901`.

- [ ] **Step 2: Physiktest ausführen**

Run: `cd "<Projektordner>" && node tests/ruhrcity-physics.test.mjs 2>&1 | grep -E "^ℹ (pass|fail)"`

Expected: `pass 14`, `fail 0`.

- [ ] **Step 3: Beide Rauchtests auf der Projektdatei ausführen**

Run: `cd "<Projektordner>" && node tests/police-owner-smoke.mjs | grep -E '"ok"|"errs"|"blockadeCount"|"regKind"'; echo "exit=$?"; node tests/car-owner-smoke.mjs | grep -E '"ok"|"errs"|"syncLock"|"driving"'; echo "exit=$?"`

Expected: Polizei/Besitzer-Smoke `"regKind": "register"`, `"blockadeCount": 2`, `"errs": []`, `"ok": true`, `exit=0`; Besitzer/Aufknacken-Smoke `"driving": true`, `"syncLock": true`, `"errs": []`, `"ok": true`, `exit=0`.

- [ ] **Step 4: Hochladen (Projektweg: Litterbox + GitHub-Workflow `sync.yml`)**

```bash
cd "<Projektordner>"
md5sum RuhrCity/RuhrCity.html
git hash-object RuhrCity/RuhrCity.html
wc -c < RuhrCity/RuhrCity.html
curl -s -F "reqtype=fileupload" -F "time=1h" -F "fileToUpload=@RuhrCity/RuhrCity.html" https://litterbox.catbox.moe/resources/internals/api.php
```

Dann den Workflow `sync.yml` im Repo `DerSchmongole/ruhrcity` (Branch `main`) mit den Eingaben `{"url":"<Litterbox-URL>","message":"RuhrCity: Besitzer umschreiben, vermisste Autos, Polizei-Blockaden"}` auslösen. Danach warten, bis der SHA von `contents/RuhrCity.html` (Branch `main`) gleich dem Wert von `git hash-object` ist und die MD5 von `https://derschmongole.github.io/ruhrcity/RuhrCity.html` gleich der lokalen MD5 ist.

- [ ] **Step 5: Aufräumen**

Run: `rm -rf "<Benutzerprofil>/AppData/Local/Temp/ruhr-polizei" "<Benutzerprofil>/AppData/Local/Temp/ruhr-police-smoke-profile"`

Expected: temporärer Arbeitsordner und Chrome-Profil sind gelöscht.

---

## Abnahme-Checkliste

- [ ] In der Garage kann ein fremdes Auto anvisiert und mit F auf den Spieler umgeschrieben werden; der Hinweis zeigt alten Besitzer, `→ Du` (bzw. Spielername) und bei Vermisst-Status `· vermisst`.
- [ ] Nach dem Umschreiben: `ownerName` = Spielername, `missing=false`, `locked=false`; außerhalb der Garage gibt es kein Umschreib-Ziel.
- [ ] Ein aufgeknacktes oder bestiegenes fremdes Auto trägt `missing=true`; Aussteigen löscht das Flag nicht; erneutes Einsteigen startet den Vermisst-Fall erneut.
- [ ] Bei aktiver Polizei startet das Fahren eines vermissten Autos den Fall ohne Pflicht-Sterne; Polizei erkennt das Fahrzeug sofort, jagt mit Abfangpunkten und Blockaden; Aussteigen beendet den Fall; Stehenbleiben neben einer Einheit führt zur Festnahme.
- [ ] Schnelles Fahren verschiebt das Suchgebiet weiter nach vorn (Test: `aheadFast` > `aheadSlow` + 2) und verbreitert es (`k` 2 statt 0,65).
- [ ] Sichtverfolgung nutzt `policeInterceptTarget` (Rolle 0 direkter Abfangpunkt, Flankenrollen seitlich versetzt); Suchkordon wird um die vorhergesagte Position in ~3 s verschoben.
- [ ] Blockaden: bis zu 4, auf Straßenkanten vor dem Spieler, schneller = weiter vorn, 4 Kollisionsboxen + quer stehendes Polizeiauto, Aufräumen bei Fallende/`clearPolice`.
- [ ] MP: Snapshot Bit 256 = vermisst, Besitzer Index 8; Gast kann in der Garage umschreiben (`registerCar`, Host prüft Garage + ≤ 7 m); `unlockCar`/`enterCar` markieren fremde Autos als vermisst; `carTake` überträgt `owner`/`miss`; Remote-Vermisstfall wird auf dem Host verfolgt und endet beim Aussteigen.
- [ ] Physik-Block unverändert (`409e02767df491d5d4d8cfe802dff901`), Physiktest 14/14, beide Rauchtests `ok:true`, `errs: []`.
- [ ] Falls hochgeladen: GitHub-SHA und Pages-MD5 stimmen mit der lokalen Datei überein.
