# Drift-Ring-Spiel – Umsetzungsplan

**Ziel:** Ein 3D-Fahrspiel im Browser. Man fährt auf einer flachen Fläche mit einem einfachen Auto durch Ringe. Das Auto lässt sich gut und kontrolliert driften.

**Ansatz:** Three.js nur für Grafik (Szene, Auto, Ringe, Kamera). Die Fahrphysik ist selbst geschrieben, ohne Physik-Engine. So sind Drift und Kontrolle direkt einstellbar. Alle Fahrwerte stehen in einer Datei (`src/config.js`).

**Technik:** HTML, CSS, JavaScript (ES-Module), Three.js r186 per CDN. Tests für die Physik mit `node --test`. Kein Build-Schritt.

**Start:** `python -m http.server 8000` im Projektordner, dann `http://localhost:8000` öffnen. (ES-Module brauchen einen Server, `file://` reicht nicht.)

---

## Spielentscheidungen (Vorgaben)

- **Fläche:** Quadrat 110 × 110 m, flach, leichte Kachel-Optik. Rand ist eine unsichtbare Wand: Das Auto wird gestoppt und rutscht nicht hinaus.
- **Auto:** Low-Poly aus Quadern: Karosserie, Kabine, 4 Räder.
- **Steuerung:**
  - `W` / `Pfeil hoch`: Gas
  - `S` / `Pfeil runter`: Bremsen, danach rückwärts
  - `A` `D` / `Pfeil links` `rechts`: Lenken
  - `Leertaste`: Handbremse (löst den Drift aus)
  - `R`: Auto an den Start zurücksetzen
  - `Enter` oder Klick: Rennen starten / neu starten
  - Handy: optional später (zwei Touch-Knöpfe)
- **Drift-Modell:** Die Geschwindigkeit zeigt in eine andere Richtung als die Nase des Autos. Das ist der Drift. Seitliche Haftung (Grip) zieht die Geschwindigkeit wieder hinter die Nase.
  - Normal: hoher Grip → kein Rutschen.
  - Handbremse: niedriger Grip → Auto bricht aus und rutscht lange.
  - Gas bei Tempo: mittlerer Grip → kontrolliertes Driften mit Gas.
  - Lenkung: stark bei mittlerem Tempo, schwach im Stand und bei Höchsttempo. So hat man Kontrolle, aber keinen Kreisel.
- **Ringe:** 10 Ringe in einer Runde. Immer nur der nächste Ring zählt. Er leuchtet orange und pulsiert, alle anderen sind blass. Treffer, wenn das Auto durch die Ringöffnung fährt (nicht seitlich vorbei).
- **Anzeige:** Runde `3 / 10`, Zeit, Tempo in km/h, Drift-Anzeige mit Drift-Punkten.
- **Ende:** Alle 10 Ringe durchfahren → Sieg-Bildschirm mit Zeit und Drift-Punkten. `Enter` startet neu.
- **Punkte:** Während des Driftens wachsen die Punkte mit Tempo × Driftwinkel × Zeit. Bonus, wenn ein Drift länger als 1 s hält.

---

## Dateistruktur

| Datei | Aufgabe |
|---|---|
| `index.html` | Seite, Canvas, HUD-Elemente, Start-/Ende-Overlay, Three.js per Import-Map |
| `style.css` | Layout, HUD, Overlays |
| `src/config.js` | **Alle** Fahr-, Ring- und Arena-Werte an einem Ort |
| `src/carPhysics.js` | Reine Fahrphysik (kein Three.js): `createCarState`, `stepCar`, `isDrifting`, `driftAngle`, `clampToArena` |
| `src/car.js` | Auto-Mesh bauen, Räder drehen/lenken, Mesh aus Physik-Zustand setzen |
| `src/arena.js` | Boden, Gitter, Licht, Himmel, Nebel, Randmauern (nur Optik) |
| `src/rings.js` | Ringe bauen, aktiven Ring markieren, Durchfahrt prüfen |
| `src/camera.js` | Verfolgerkamera hinter dem Auto |
| `src/hud.js` | HUD und Overlays aktualisieren |
| `src/main.js` | Eingabe, Spielschleife, Spielzustand (Start → Rennen → Ende) |
| `tests/carPhysics.test.mjs` | Tests für die Fahrphysik mit `node --test` |

---

## Schnittstellen (Namen und Typen)

```js
// src/carPhysics.js
createCarState(x = 0, z = 0, heading = 0)
// -> { x, z, heading, vx, vz, yawRate, steer, vForward, vRight, speed }

stepCar(state, input, dt, cfg) // verändert state direkt
// input = { throttle: 0..1, brake: 0..1, steer: -1..1 (+1 = rechts), handbrake: boolean }
// cfg   = CAR aus config.js

driftAngle(state)          // rad, 0 wenn speed < 1
isDrifting(state, cfg)     // boolean
clampToArena(state, halfSize, carRadius) // hält Auto in der Fläche, löscht Geschwindigkeit nach außen
```

```js
// src/rings.js
createRings(scene, ringDefs) // -> { rings, update(dt, carX, carZ), checkPass(state), reset(), nextIndex, total }
// ringDef = { x, z, heading }  // heading = Blickrichtung beim Durchfahren
```

---

## Aufgabe 1: Projektgerüst und Szene

**Dateien:** `index.html`, `style.css`, `src/config.js`, `src/arena.js`, `src/main.js`

- [ ] `index.html`: Canvas füllt das Fenster, HUD-Container und Overlay-Container anlegen. Import-Map:

```html
<script type="importmap">
{ "imports": { "three": "https://cdn.jsdelivr.net/npm/three@0.186.0/build/three.module.js" } }
</script>
<script type="module" src="./src/main.js"></script>
```

- [ ] `src/config.js` anlegen (Werte siehe unten, Abschnitt „Fahrwerte“), außerdem `ARENA = { halfSize: 55, carRadius: 1.4 }` und `START = { x: 0, z: -30, heading: 0 }`.
- [ ] `src/arena.js`: `createArena(scene)` baut:
  - Boden `PlaneGeometry(120, 120)` liegend, Farbe `#8d99a6`.
  - `GridHelper(120, 60, 0x6b7682, 0x7c8794)` bei y = 0.01.
  - Himmel `scene.background = new Color(0x9fd3ff)`, `scene.fog = new Fog(0x9fd3ff, 70, 140)`.
  - Licht: `HemisphereLight(0xffffff, 0x556677, 1.0)` und `DirectionalLight(0xffffff, 2.0)` bei (20, 40, 10). Schatten aus lassen (einfach).
  - Randoptik: 4 dünne dunkle Quader an den Grenzen bei ±55.
- [ ] `src/main.js`: Renderer, Szene, Perspektivkamera bei (0, 8, -38) Blick auf (0, 0, 0), Arena bauen, Render-Schleife mit `requestAnimationFrame`, Fenstergröße anpassen.
- [ ] **Test:** Server starten, Seite öffnen. Man sieht eine graue Fläche mit Gitter, blauen Himmel und Randmauern. Keine Fehler in der Konsole.

## Aufgabe 2: Fahrphysik als reines Modul (mit Tests)

**Dateien:** `src/carPhysics.js`, `tests/carPhysics.test.mjs`

- [ ] `src/carPhysics.js` schreiben:

```js
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

export function createCarState(x = 0, z = 0, heading = 0) {
  return { x, z, heading, vx: 0, vz: 0, yawRate: 0, steer: 0, vForward: 0, vRight: 0, speed: 0 };
}

export function stepCar(state, input, dt, cfg) {
  // 1. Lenkeingabe glätten
  const steerTarget = clamp(input.steer, -1, 1);
  state.steer += (steerTarget - state.steer) * Math.min(1, cfg.steerResponse * dt);

  // 2. Achsen aus Blickrichtung: vorne = +Z des Autos, rechts = -X des Autos
  const fx = Math.sin(state.heading), fz = Math.cos(state.heading);
  const rx = -Math.cos(state.heading), rz = Math.sin(state.heading);

  // 3. Geschwindigkeit in Längs- und Querrichtung zerlegen
  let vF = state.vx * fx + state.vz * fz;
  let vR = state.vx * rx + state.vz * rz;

  // 4. Gas
  if (input.throttle > 0) {
    const t = clamp(input.throttle, 0, 1);
    const pull = 1 - clamp(vF / cfg.maxSpeed, 0, 1);
    vF += cfg.engineAccel * t * (0.25 + 0.75 * pull) * dt;
  }

  // 5. Bremse / Rückwärts
  if (input.brake > 0) {
    const b = clamp(input.brake, 0, 1);
    if (vF > 0.5) vF = Math.max(0, vF - cfg.brakeDecel * b * dt);
    else vF = Math.max(-cfg.maxReverse, vF - cfg.reverseAccel * b * dt);
  }

  // 6. Luftwiderstand + Rollwiderstand
  vF *= Math.exp(-cfg.drag * dt);
  const roll = cfg.rollingResistance * dt;
  vF = Math.abs(vF) <= roll ? 0 : vF - Math.sign(vF) * roll;

  // 7. Handbremse bremst längs
  if (input.handbrake) {
    const hb = cfg.handbrakeDecel * dt;
    vF = Math.abs(vF) <= hb ? 0 : vF - Math.sign(vF) * hb;
  }

  // 8. Seitlichen Grip abbauen (Drift-Kern)
  const speed = Math.hypot(vF, vR);
  let grip = cfg.gripNormal;
  if (input.handbrake) grip = cfg.gripHandbrake;
  else if (input.throttle > 0.1 && speed > cfg.powerSlideSpeed) grip = cfg.gripPowerSlide;
  if (speed < 2) grip = Math.max(grip, cfg.gripNormal);
  vR *= Math.exp(-grip * dt);

  // 9. Lenkung: Drehrate hängt von Tempo und Richtung ab
  const speedAbs = Math.abs(vF);
  let speedFactor;
  if (speedAbs < cfg.steerFullSpeed) speedFactor = speedAbs / cfg.steerFullSpeed;
  else if (speedAbs > cfg.steerFalloffStart) {
    const k = clamp((speedAbs - cfg.steerFalloffStart) / (cfg.maxSpeed - cfg.steerFalloffStart), 0, 1);
    speedFactor = 1 - (1 - cfg.highSpeedSteer) * k;
  } else speedFactor = 1;
  const yawDir = vF >= 0 ? 1 : -1;
  const yawTarget = -state.steer * cfg.maxYawRate * speedFactor * yawDir;
  state.yawRate += (yawTarget - state.yawRate) * Math.min(1, cfg.yawResponse * dt);

  // 10. Geschwindigkeit zurück in Weltkoordinaten (mit alter Blickrichtung)
  state.vx = fx * vF + rx * vR;
  state.vz = fz * vF + rz * vR;

  // 11. Blickrichtung drehen, dann bewegen
  state.heading += state.yawRate * dt;
  state.x += state.vx * dt;
  state.z += state.vz * dt;

  // 12. Werte für Anzeige und Drift-Erkennung
  state.vForward = vF;
  state.vRight = vR;
  state.speed = Math.hypot(state.vx, state.vz);
}

export function driftAngle(state) {
  if (state.speed < 1) return 0;
  return Math.abs(Math.atan2(state.vRight, Math.abs(state.vForward)));
}

export function isDrifting(state, cfg) {
  return state.speed > cfg.driftMinSpeed && driftAngle(state) > cfg.driftMinAngle;
}

export function clampToArena(state, halfSize, carRadius) {
  const limit = halfSize - carRadius;
  for (const axis of ['x', 'z']) {
    const vKey = axis === 'x' ? 'vx' : 'vz';
    if (state[axis] > limit) { state[axis] = limit; state[vKey] = Math.min(0, state[vKey]) * 0.2; }
    if (state[axis] < -limit) { state[axis] = -limit; state[vKey] = Math.max(0, state[vKey]) * 0.2; }
  }
}
```

- [ ] **Fahrwerte** in `src/config.js`:

```js
export const CAR = {
  maxSpeed: 32,            // m/s (~115 km/h)
  maxReverse: 10,
  engineAccel: 16,         // m/s² bei stehendem Auto
  reverseAccel: 10,
  brakeDecel: 28,
  drag: 0.30,              // 1/s
  rollingResistance: 1.2,  // m/s²
  handbrakeDecel: 6,
  gripNormal: 8.0,         // 1/s  hoher Grip = klebt
  gripPowerSlide: 5.5,     // 1/s  Gas bei Tempo = leichtes Driften
  gripHandbrake: 1.4,      // 1/s  Handbremse = langer Drift
  powerSlideSpeed: 6,
  steerResponse: 12,
  maxYawRate: 1.5,         // rad/s
  yawResponse: 8,
  steerFullSpeed: 4,       // unter 4 m/s wird Lenkung schwächer
  steerFalloffStart: 14,   // ab 14 m/s wird Lenkung schwächer
  highSpeedSteer: 0.55,    // Anteil bei Höchsttempo
  driftMinSpeed: 6,
  driftMinAngle: 0.21,     // 12 Grad
};
```

- [ ] Tests in `tests/carPhysics.test.mjs` (Hilfsfunktion `sim(state, input, seconds)` mit `dt = 1/120`):

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { createCarState, stepCar, isDrifting, driftAngle, clampToArena } from '../src/carPhysics.js';
import { CAR } from '../src/config.js';

const IDLE = { throttle: 0, brake: 0, steer: 0, handbrake: false };
function sim(state, input, seconds) {
  const dt = 1 / 120;
  for (let t = 0; t < seconds; t += dt) stepCar(state, { ...IDLE, ...input }, dt, CAR);
  return state;
}

test('Gas beschleunigt geradeaus', () => {
  const s = sim(createCarState(), { throttle: 1 }, 1);
  assert.ok(s.speed > 5 && s.speed < 20);
  assert.ok(Math.abs(s.x) < 0.01);
  assert.ok(s.z > 3);
});

test('Höchsttempo wird begrenzt', () => {
  const s = sim(createCarState(), { throttle: 1 }, 15);
  assert.ok(s.speed <= CAR.maxSpeed + 0.2);
  assert.ok(s.speed > CAR.maxSpeed * 0.85);
});

test('Bremsen führt zum Rückwärtsfahren', () => {
  const s = sim(createCarState(), { throttle: 1 }, 2);
  sim(s, { brake: 1 }, 4);
  assert.ok(s.vForward < -1);
  assert.ok(s.vForward >= -CAR.maxReverse - 0.1);
});

test('Lenken dreht nach rechts (heading sinkt) und links (heading steigt)', () => {
  const r = sim(sim(createCarState(), { throttle: 1 }, 1.2), { throttle: 1, steer: 1 }, 0.5);
  const l = sim(sim(createCarState(), { throttle: 1 }, 1.2), { throttle: 1, steer: -1 }, 0.5);
  assert.ok(r.heading < -0.1);
  assert.ok(l.heading > 0.1);
});

test('Im Stand dreht das Auto nicht', () => {
  const s = sim(createCarState(), { steer: 1 }, 1);
  assert.equal(s.heading, 0);
});

test('Handbremse erzeugt deutlich mehr Drift als normal', () => {
  const a = sim(sim(createCarState(), { throttle: 1 }, 1.5), { throttle: 1, steer: 1, handbrake: true }, 0.7);
  const b = sim(sim(createCarState(), { throttle: 1 }, 1.5), { throttle: 1, steer: 1 }, 0.7);
  assert.ok(isDrifting(a, CAR));
  assert.ok(driftAngle(a) > driftAngle(b) + 0.15);
});

test('Nach dem Loslassen der Handbremse fängt sich das Auto wieder', () => {
  const s = sim(sim(createCarState(), { throttle: 1 }, 1.5), { throttle: 1, steer: 1, handbrake: true }, 0.7);
  assert.ok(isDrifting(s, CAR));
  sim(s, { throttle: 1 }, 1.5);
  assert.ok(driftAngle(s) < 0.1);
});

test('clampToArena hält das Auto in der Fläche', () => {
  const s = createCarState(60, -60, 0);
  s.vx = 10; s.vz = -10;
  clampToArena(s, 55, 1.4);
  assert.equal(s.x, 53.6);
  assert.equal(s.z, -53.6);
  assert.ok(s.vx <= 0 && s.vz >= 0);
});
```

- [ ] **Test:** `node --test tests/` ausführen. Alle Tests müssen grün sein. Falls „Handbremse erzeugt mehr Drift“ rot ist: zuerst `gripHandbrake` senken (z. B. 1.2), dann `maxYawRate` leicht erhöhen.

## Aufgabe 3: Auto, Eingabe, Kamera, Physik verbinden

**Dateien:** `src/car.js`, `src/camera.js`, `src/main.js`

- [ ] `src/car.js`: `createCarMesh()` baut eine Gruppe, Nase zeigt +Z:
  - Karosserie `BoxGeometry(1.9, 0.55, 4.0)` bei y = 0.65, Farbe `#e63946`.
  - Kabine `BoxGeometry(1.5, 0.5, 1.9)` bei y = 1.17, z = -0.15, Farbe `#1d3557`.
  - 4 Räder `CylinderGeometry(0.38, 0.38, 0.28, 12)` um 90° um Z gedreht, an x = ±1.0, z = ±1.25, y = 0.38. Vorne als eigene Untergruppe, damit sie lenken können.
  - `updateCarMesh(mesh, state, dt)`: Position `(x, 0, z)`, `rotation.y = state.heading`; Vorderräder `rotation.y = -state.steer * 0.45`; alle Räder drehen um die Radachse passend zur Geschwindigkeit (`state.vForward / 0.38 * dt`).
- [ ] `src/camera.js`: `createFollowCamera(camera)` mit `update(dt, carState)`:
  - Zielposition: hinter dem Auto `pos - forward * 8.5`, Höhe 4.2.
  - Kamera weich nachziehen: `lerp` mit Faktor `1 - Math.exp(-4 * dt)`.
  - Blickpunkt: `pos + forward * 4`, Höhe 1.2.
- [ ] `src/main.js`: Tastatur-Zustand in `input` abbilden (W/Pfeil hoch → `throttle: 1`, S/Pfeil runter → `brake: 1`, A/D → `steer: -1/+1`, Leertaste → `handbrake`). `R` setzt `state = createCarState(START.x, START.z, START.heading)`.
- [ ] Spielschleife mit fester Zeitschrittweite: `dt = 1/120`, Akkumulator, maximal 0,05 s pro Bild. Pro Schritt `stepCar`, danach `clampToArena`, danach Auto-Mesh und Kamera setzen.
- [ ] **Test:** Seite öffnen. Mit W nach vorne fahren, mit A/D lenken, mit S bremsen und rückwärts fahren. Kamera folgt ruhig. Auto bleibt in der Fläche.

## Aufgabe 4: Drift-Gefühl abstimmen

**Dateien:** `src/config.js`, `src/hud.js`, `src/main.js`

- [ ] `src/hud.js`: `setDrift(active, score)` zeigt unten mittig „DRIFT“ + Punkte. In `main.js`: Wenn `isDrifting(state, CAR)`, Punkte addieren: `score += state.speed * driftAngle(state) * 20 * dt`. Drift endet → Punkte bleiben, „DRIFT“ ausblenden.
- [ ] **Testfahrt** (mindestens 2 Runden um die Fläche) und Werte in `config.js` nach Gefühl anpassen. Zielwerte:
  - Geradeaus Vollgas: Auto fährt stabil gerade, keine Eigenbewegung.
  - Lenken bei ~15–20 m/s ohne Handbremse: Auto folgt, kaum Rutschen (Driftwinkel unter 12°).
  - Handbremse + Lenken bei ~20 m/s: Auto bricht aus, Driftwinkel 25–45°, man kann mit Gegenlenken den Winkel halten.
  - Gasgeben im Drift hält den Drift länger; Gas wegnehmen fängt das Auto wieder.
  - Vollgas + starkes Lenken bei hohem Tempo: leichtes Rutschen, aber kein unkontrolliertes Drehen.
  - Feintuning-Reihenfolge: 1. `gripHandbrake`, 2. `gripPowerSlide`, 3. `maxYawRate`, 4. `highSpeedSteer`, 5. `gripNormal`.
- [ ] **Test:** Die 8 Physik-Tests nach jeder Wertänderung erneut ausführen und grün halten.

## Aufgabe 5: Ringe und Durchfahrt

**Dateien:** `src/config.js`, `src/rings.js`, `src/main.js`

- [ ] `RINGE` in `src/config.js` (x, z, heading in Grad; Ausgangslage, leicht verschiebbar):

```js
export const RINGS = [
  { x: 0,   z: -12, heading: 0 },
  { x: 0,   z: 10,  heading: 0 },
  { x: 16,  z: 24,  heading: 40 },
  { x: 36,  z: 26,  heading: 85 },
  { x: 42,  z: 8,   heading: 140 },
  { x: 30,  z: -12, heading: 200 },
  { x: 10,  z: -20, heading: 250 },
  { x: -14, z: -16, heading: 280 },
  { x: -34, z: 0,   heading: 310 },
  { x: -28, z: 22,  heading: 15 },
];
export const RING = { radius: 3.5, tube: 0.28, centerY: 2.4, passAlong: 1.3, passPlane: 3.1 };
```

- [ ] `src/rings.js`: `createRings(scene, RINGS)`:
  - Jeder Ring: `TorusGeometry(RING.radius, RING.tube, 10, 32)` (Lochachse ist +Z), Position `(x, centerY, z)`, `rotation.y = heading * Math.PI / 180`. Kein Kollisionskörper – man fährt einfach durch.
  - Farben: aktiver Ring `#ffb703` (leuchtet, pulsiert leicht in der Größe und dreht sich langsam um die Hochachse), später `#7f8c9b` blass, durchfahren `#2ecc71` grün.
  - Durchfahrt in `update(dt, state)`: Vektor `d = (state.x - ring.x, 1.0 - ring.centerY, state.z - ring.z)`. Achse `n = (sin h, 0, cos h)`.
    `along = d · n`; `inPlane = sqrt(|d|² - along²)`.
    Treffer, wenn `|along| < RING.passAlong && inPlane < RING.passPlane`. Nur der aktive Ring wird geprüft. Treffer → `nextIndex++`, Farben neu setzen.
  - `reset()` setzt `nextIndex = 0` und Farben zurück. `update` gibt `true` zurück, wenn der letzte Ring getroffen wurde (Rennen vorbei).
- [ ] **Test:** Sequenziell durch alle Ringe fahren. Nur der orange Ring zählt, er wird danach grün, der nächste wird orange. Seitlich am Ring vorbeifahren zählt nicht. Nach Ring 10 kommt das Ende.

## Aufgabe 6: HUD, Zeit, Start- und Endebildschirm

**Dateien:** `index.html`, `style.css`, `src/hud.js`, `src/main.js`

- [ ] HUD oben: links `Ring 0 / 10`, Mitte Zeit `0.00 s`, rechts Tempo `0 km/h`. Unten mittig Drift-Anzeige.
- [ ] Overlay in der Mitte: vor dem Start „Drücke Enter oder klicke zum Starten“ mit kurzer Steuerungsliste. Nach dem letzten Ring: „Geschafft!“ mit Zeit und Drift-Punkten, „Enter = nochmal“.
- [ ] `main.js`: Spielzustände `menu`, `racing`, `finished`. Zeit läuft nur bei `racing`. Während `menu`/`finished` kein Gas (Auto steht), Physik läuft weiter (Timer nur im Zustand `racing`).
- [ ] `style.css`: schlichte, gut lesbare Anzeigen (dunkle halbtransparente Kästen, weiße Schrift, `font-family: system-ui`). Overlay mittig, blockiert keine Eingaben außer Klick zum Start.
- [ ] **Test:** Enter startet, Zeit läuft, alle Ringe → Endbildschirm mit Zeit und Punkten, Enter startet ein neues Rennen mit Zeit 0, Ring 0/10 und Auto am Start.

## Aufgabe 7: Feinschliff (nur wenn der Rest läuft)

- [ ] Kamera: Blickfeld leicht mit Tempo wachsen lassen (60° → 70°).
- [ ] Aktiver Ring: dünner Lichtstrahl nach oben (`CylinderGeometry` transparent), damit man ihn auf der Fläche sofort findet.
- [ ] Kollisionsgefühl am Rand: kleiner Rückstoß statt hartem Stopp.
- [ ] Optional: Bestzeit in `localStorage` speichern.

---

## Abnahmekriterien

1. `node --test tests/` läuft ohne Fehler.
2. Seite startet über einen lokalen Server ohne Konsolenfehler.
3. Auto fährt, bremst, fährt rückwärts, lenkt; Kamera folgt.
4. Handbremse bei Tempo + Lenken erzeugt einen langen, mit Gas und Gegenlenken kontrollierbaren Drift. Ohne Handbremse rutscht das Auto kaum.
5. Alle 10 Ringe sind in Reihenfolge durchfahrbar; nur der aktive Ring zählt.
6. Nach dem letzten Ring erscheint die Endzeit; Neustart funktioniert.
