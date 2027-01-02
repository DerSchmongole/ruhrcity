# RuhrCity: Modulare Aufteilung (Plan und Parity-Nachweis)

Ziel: Den Monolithen `RuhrCity/RuhrCity.html` in wartbare, wiederverwendbare native ES-Module aufteilen, ohne die Ingame-Experience zu ändern (Grafik, Controls, Kamera, Physics, Balancing, Sound, UI, Lobby, P2P, Sync, Timings). Kein Build-Prozess nötig; lauffähig auf GitHub Pages.

## Phase 1 – Bestandsaufnahme

Ausgangsstand: eine einzelne HTML-Datei (29,5 MB) mit:

- einem Inline-Spielskript (656 KB, ca. 13.300 Zeilen, ca. 600 Funktionen, 32 fachliche Bereiche),
- eingebettetem `three.js` r160 (UMD, ca. 671 KB),
- vier klassischen Daten-Assets als Inline-Skripte (Texturen, Auto- und Panzer-Geometrien, Fahrzeugpaket; zusammen ca. 19 MB),
- zwei `<style>`-Blöcken (Spiel-CSS und Pause-CSS),
- einem eingebetteten Foto (Daten-URL) im Menü.

Erfasste Domänen und ihre Abhängigkeiten:

| Bereich | Aufgaben | Abhängigkeiten |
| --- | --- | --- |
| Weltaufbau | Basis-Hindernisse/Hash, Boden und Spiegel, Läden, Landmarken, Requisiten | Rendering-Kern, RNG, Terrainhöhe, gemeinsamer Spielkontext |
| Fahrzeuge/Verkehr | Autoerzeugung, Fahrphysik, Schaden, Verkehrsnetz und -KI, Abschleppen | Welt, Rendering, RNG, Object-Pool, Audio |
| Figuren/NPC/Polizei | Spielerfigur, NPCs, Verletzungen, Polizei-Kern/-KI/-Tick, Waffen, Blut | Welt, Fahrzeuge, Rendering, RNG, Audio |
| Gameplay/UI | Session/Input, Steuerung, Missionen, Karte/Pings, Panzer, Effekte, Präsentation, Lebenszyklus | alle Domänen über den gemeinsamen Kontext |
| P2P | Lobby, Host/Gast-Rollen, Welt-/Ereignis-Sync, Transport, Protokoll | Protokoll, Transport (EventBus), Spielkontext |

Wichtige Befunde für die Migration:

- Der bisherige Code nutzt globale Variablen und Funktions-Hoisting; frühe Initialisierungen riefen Funktionen auf, die textuell später standen (`ground`, `armRig`, `NPC_POIS`, `updateInventory`).
- Physik ist als geschlossener Block `// <<< CAR PHYSICS` … `// CAR PHYSICS >>>` isoliert und per Test absicherbar.
- P2P-Teilung: Nachrichtentypen und Raum-IDs sind klar vom WebRTC-/Tracker-Transport trennbar; Sync nutzt den normalen Spielzustand.
- Offline-Download erzeugte bisher eine Kopie der aktuellen HTML-Datei; mit externen Modulen braucht er eine eigene Einbett-Logik.

## Phase 2 – System- & Modulplan

### Wiederverwendbare Kernsysteme (`RuhrCity/src/`)

| Modul | Schnittstelle | Abhängigkeiten |
| --- | --- | --- |
| `core/rng.js` | `createRng`, `rng`, `rnd`, `pick` (LCG wie bisher) | keine |
| `core/terrain.js` | `terrainHeight(x,z)` (Gehweg/Straße) | keine |
| `core/object-pool.js` | `ObjectPool` mit Schlüssel-Buckets (`acquire`, `release`, `size`, `clear`) | keine |
| `core/event-bus.js` | `EventBus` (`on`, `off`, `emit`, `clear`) | keine |
| `core/storage.js` | `readStore`, `writeStore` (fehlertolerant) | keine |
| `ui/dom.js` | `$`, `markActive` | keine |
| `ui/offline.js` | `prepareOfflineDownload()` – bettet CSS, Assets und Module in eine eigenständige HTML-Datei ein | DOM, Fetch |
| `audio/engine.js` | `AudioEngine`, Singleton `gameAudio` (`ensure`, `out`, `track`, `setEnabled`, `close`) | keine |
| `input/state.js` | `createInputState()` (`keys`, `edgeX`, `edgeY`, `clearKeys`, `resetEdges`) | keine |
| `render/core.js` | THREE r160, Szene/Kamera/Renderer, Texturen, Helfer (`mesh`, `box`, `oval`, `cyl`, `group`), Hooks `onResize`/`onSkyTextureReady` | `vendor/three.module.js` |
| `net/protocol.js` | `MSG`, `newRoomId`, `normalizeRoomId`, `randomBinaryId`, `roomInfoHash`, `encodeMessage`, `decodeMessage` | keine |
| `net/transport.js` | `MpHost`, `MpGuest`, `MpConn`, `MpTracker`, `MP_TRACKERS`, `MP_ICE`, `MP_OFFERS`, `iceGatheringDone` | `protocol.js`, `event-bus.js` |

### Spielmodule (`RuhrCity/src/game/`)

Jedes Domänenmodul exportiert `install(ctx)`. Der Kontext `ctx` (aus `game/context.js`) ist die einzige Schnittstelle zwischen Domänen; Zugriffe laufen über explizit definierte Accessoren. Dadurch gibt es keine direkten Importe zwischen Spielmodulen und keine Zyklen.

- `main.js` importiert Kernsysteme und Domänen, legt `ctx` an, installiert alle 32 Module in der bisherigen Ausführungsreihenfolge und stellt die bisherigen Debug-/Testnamen über `exposeGlobals` auf `window` bereit.
- `game/boot.js` setzt die Fehleranzeige und startet die Offline-Aufbereitung.
- Klassische Assets (`assets/*.js`), Styles (`styles/*.css`) und `vendor/three.module.js` liegen als statische Dateien daneben und werden von der HTML-Shell geladen.
- Schichtregel: Kernmodule importieren nie Spielmodule; Spielmodule importieren nie andere Spielmodule, sondern nur Kernmodule und `ctx`.
- Der Physikblock bleibt unverändert in `src/game/vehicles.js`; `tests/ruhrcity-physics.test.mjs` prüft Inhalt (MD5) und Verhalten.

### P2P- und Sync-Aufteilung

- `net/protocol.js`: Wire-Format (JSON-Strings/Objekte), Nachrichtentypen, Raum-ID und Info-Hash.
- `net/transport.js`: WebSocket-Tracker, WebRTC-Angebote/Antworten, `MpConn` mit EventBus; unverändertes Verbindungs- und Reconnect-Verhalten.
- `game/mp-lobby.js`: Lobby-UI, Host/Gast-Lebenszyklus, Nachrichten-Dispatch (nutzt `MSG` und `markActive`).
- `game/mp-sync.js`: Zustandsabgleich und Remote-Darstellung über den normalen Spielkontext; nutzt die Nachrichtentypen aus `MSG`.

Nachbesserungen aus dem Abschluss-Review (verhaltensgleich):
- Die sieben lokalen LCG-Zufallsgeneratoren (Weltbasis, Läden, Landmarken, Personen, Fahrzeuge) laufen jetzt über `core/rng.js` (`createRng`) statt über kopierte Implementierungen; die Sequenzen und damit die Welt bleiben identisch.
- `mp-sync.js` verwendet `MSG`-Konstanten aus `net/protocol.js`.
- Pause/Verlassen nutzen die Methoden aus `core/input` (`clearKeys`/`resetEdges`).
- Der Offline-Download meldet einen Fehler per `console.warn`, bevor der Link auf die Seiten-URL zurückfällt.
- Bekannte Altlast aus dem Monolithen, bewusst nicht geändert: `police-core.js` enthält `const vF=c.vx*fx+c.vz*fz` mit undefiniertem `fz`; eine Korrektur würde das Verhalten ändern und ist daher nicht Teil dieser Aufteilung.

## Phase 3 – Migrationsreihenfolge

1. **Kern und Assets extrahieren:** RNG, Storage, DOM-Helfer, ObjectPool, EventBus, Input-State, Audio-Engine, Protokoll/Transport, Rendering-Kern, Terrainhöhe; CSS, Vendor-Bibliothek und Daten-Assets als Dateien auslagern.
2. **Welt und Basis:** `world-base`, `world-ground`, `world-shops`, `world-landmarks`, `world-props`, Fahrzeuge, Navigation, Verkehrsnetz. Reihenfolge so gewählt, dass Installationsaufrufe ihre Abhängigkeiten bereits vorfinden; gemeinsame Terrainhöhe als Kernmodul.
3. **Figuren und Gameplay:** `people`, `player`, `audio-sfx`, `run-over-blood`, Polizei-Module, Verkehrs-/Polizei-KI, NPCs, Missionen, Session, Input, Waffen, Karte, Panzer, Effekte, Tick, Präsentation, Lebenszyklus.
4. **P2P und Start:** Lobby und Sync einhängen, `boot.js`, `context.js`, `main.js`, HTML-Shell auf Module umstellen. Offline-Download bettet die Module per Importmap als Data-URLs ein, sodass die heruntergeladene Datei ohne Server läuft.
5. **Absicherung:** Physikblock-Test (inkl. MD5), Modul-/Zyklus-/Protokolltest, deterministischer Browser-Parity-Test gegen die Sicherung des Monolithen, Offline-Test von `file://`.

## Phase 4 – Parity-Checkliste

Automatisiert:

- [x] `node --test tests/ruhrcity-physics.test.mjs`: 14 Tests grün; Physik-Slice-MD5 `88479408b85d6b123c67321edb7d76a6` (ohne `>>>`-Marker, wie im Test).
- [x] `node --test tests/ruhrcity-modules.test.mjs`: Imports existieren, Graph zyklenfrei, Schichtregeln, 32 Module in fester Reihenfolge, HTML-Shell ohne Inline-Spielcode, Protokolltreue, Kernhelfer.
- [x] Deterministischer Browser-Parity-Test (Chromium/Playwright, `Math.random` beidseitig gleich geseedet): Menü- und Weltzustand (41 Autos, 78 Personen, 4576 Hindernisse, Karte, Verkehrsnetz, Patrouille, 36 Ausgänge, Szenenobjekte, Debug-Keys) exakt identisch zur Monolith-Sicherung.
- [x] Deterministischer Gameplay-Vergleich mit manuellen Ticks: Start, Laufen, Waffe umschalten, Schießen, Item wechseln, Pause/Fortsetzen, Auto betreten/fahren/verlassen, Polizeimodus, Grafikstil, Qualitätsstufe, Netzwerkmodus – keine Zustandsdifferenz.
- [x] `node --test tests/ruhrcity-p2p.test.mjs`: 2 Tests grün; `MpHost`/`MpGuest` bauen über den Tracker (WebSocket-/WebRTC-Attrappe) eine Verbindung auf, tauschen Daten aus, schließen sauber; `MpTracker` verbindet sich nach Socket-Verlust neu.
- [x] `node tests/ruhrcity-p2p-smoke.mjs`: Browser-Smoke mit zwei Iframes (Host/Gast) und lokaler Transport-Attrappe; Host legt Raum an, Gast tritt bei, Lobby-Status stimmt, Start-Countdown startet beide, Positionen werden in beide Richtungen synchronisiert, Gast verlässt den Raum, keine Seitenfehler.
- [x] Offline-Download: erzeugte Datei (ca. 29 MB) startet unter `file://` ohne Netzwerkzugriffe, gleiche Objektzahlen, Offline-Link ausgeblendet.
- [ ] Manuell auf Browser mit WebGL und echten Geräten (nicht in der Headless-Umgebung prüfbar): visuelle Optik, Maus-Gefühl, Audio-Wiedergabe, Framerate.
- [ ] Echte P2P-Verbindung über die beiden Tracker mit realem WebRTC (in der Headless-Umgebung nicht möglich); die Transport- und Lobby-/Sync-Logik ist über die oben genannten Tests mit Attrappe abgedeckt.

Manuelle Checkliste Singleplayer:

- [ ] Start, Laufen/Sprinten/Springen, Kamera (Schulter/Frontansicht V), Kollisionen mit Wänden/Autos.
- [ ] Fahren: Beschleunigung, Bremsen, Lenkung, Handbremse/Drift, Kollisionen, Abschleppen, Panzer.
- [ ] Waffen: Fäuste, Pistole inkl. Einschusslöcher/Tracer, Zigarette/Schnaps/Bucket werfen, Munition/Nachladen.
- [ ] NPCs, Polizei (Fahndung, Verhaftung, Ausbruch), Missionen, Karte/Pings, Läden, Outfits/Frisuren.
- [ ] Pause-Menü (Optionen, Steuerung, Ton, Verlassen), Grafikqualität und Stil „Aktuell“/„Realistisch“.
- [ ] Sound: Schuss, Schmerzensschrei, Motor, Sirene, UI-Beeps, Ton-Schalter.

Manuelle Checkliste P2P-Multiplayer:

- [x] Lobby: Raum erstellen (Host) und per Raum-ID beitreten (Gast), Name, Statusanzeige (per Browser-Smoke mit Transport-Attrappe; Kopieren-Button nur manuell).
- [x] Start-Countdown und gleichzeitiger Spielstart bei Host und Gast (per Browser-Smoke mit Transport-Attrappe).
- [ ] Synchronisation: Spielerposition/-blick, Autos, Schüsse, Treffer, NPCs/Polizei, Missionen, Pings; Host- und Gast-Perspektive vergleichen.
- [ ] Verbindungsaufbau über beide Tracker, Reconnect nach kurzer Trennung, sauberes Verlassen (`leave`/`gone`), Rückkehr in den Einzelspieler.
- [ ] Offline-/Dateibetrieb: Multiplayer-Optionen bleiben funktional, wo WebRTC verfügbar ist.
