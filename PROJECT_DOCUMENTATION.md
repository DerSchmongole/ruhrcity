# Ruhr City – Zentrale Projektdokumentation

| | |
| --- | --- |
| **Stand** | 19. Dezember 2026 |
| **Projektstatus** | Phase 8 abgeschlossen: Legacy-Grid und organische Großstadt sind integriert, getestet und dokumentiert. |
| **Dokumentversion** | 2.0 – konsolidierte Gesamtdokumentation über alle acht Entwicklungsphasen |
| **Geltungsbereich** | Gesamtes Repository: Legacy-Spiel, Straßen-/Stadt-/Verkehrssystem, Map-Auswahl, Viewer, Werkzeuge, Tests und Berichte |
| **Zielgruppe** | Entwickler und KI-Agenten, die das Projekt ohne Kenntnis der bisherigen Gespräche übernehmen, warten oder erweitern |

Dieses Dokument ist die zentrale technische Referenz des Projekts. Es beschreibt den **tatsächlich implementierten und getesteten Stand** und trennt klar zwischen *getestet*, *implementiert*, *nur teilweise geprüft* und *geplant*. Frühere phasenweise Zusammenfassungen sind in diese Fassung eingearbeitet; die Quelldateien, Tests und JSON-Berichte bleiben die maßgebliche technische Wahrheit.

## Inhalt

1. [Projektübersicht und Architektur](#1-projektübersicht-und-architektur)
2. [Die acht Entwicklungsphasen](#2-die-acht-entwicklungsphasen)
3. [Verzeichnis der Dateien und Ordner](#3-verzeichnis-der-dateien-und-ordner)
4. [Implementierte Systeme und Funktionen](#4-implementierte-systeme-und-funktionen)
5. [Wichtige Klassen, Module und Schnittstellen](#5-wichtige-klassen-module-und-schnittstellen)
6. [Zusammenspiel und Abhängigkeiten](#6-zusammenspiel-und-abhängigkeiten)
7. [Architekturentscheidungen und Begründungen](#7-architekturentscheidungen-und-begründungen)
8. [Tests und Ergebnisse](#8-tests-und-ergebnisse)
9. [Performancewerte und Belastungsgrenzen](#9-performancewerte-und-belastungsgrenzen)
10. [Bekannte Fehler, Einschränkungen, offene Aufgaben und Zukunft](#10-bekannte-fehler-einschränkungen-offene-aufgaben-und-zukunft)
11. [Anhang: Glossar, Befehle, APIs, Schutzprüfungen, Pflege](#11-anhang-glossar-befehle-apis-schutzprüfungen-pflege)

---

## 0. Statuslegende, Schnellstart und Dokumentpflege

### 0.1 Statuslegende

| Kennzeichnung | Bedeutung |
| --- | --- |
| **Getestet** | Automatisiert reproduzierbar geprüft (Node-Tests, Browser-Smoke oder Benchmark); Ergebnis und Datum stehen in Abschnitt 8/9 oder in `docs/reports/`. |
| **Implementiert** | Code ist vorhanden und eingebunden; die Funktion ist entweder getestet oder ihr Verhalten ist fachlich beschrieben, aber nicht in jedem denkbaren Szenario geprüft. |
| **Teilweise geprüft** | Nur ein Teil der Funktion ist automatisiert oder im Browser nachgewiesen; die Einschränkung steht ausdrücklich dabei. |
| **Geplant** | Nicht umgesetzt; reine Erweiterungsidee. |
| **Nicht geprüft** | Bewusst als Lücke benannt, z. B. Hardware-GPU-FPS oder manuelle Bedienung. |

### 0.2 Schnellstart

Voraussetzungen: moderner Browser mit nativem ES-Modul-Support und WebGL/WebGL2; für Tests **Node.js** (getestet mit v24.22.1); für den Browser-Smoke ein installiertes Chromium/Chrome. Es gibt **kein** `package.json`, keine npm-Abhängigkeiten und keinen Build-Schritt. Alle Seiten werden als statische Dateien ausgeliefert.

```bash
# Legacy-Spiel mit Map-Auswahl (Startmenü)
python3 -m http.server 8080 --directory RuhrCity
#   → http://localhost:8080/RuhrCity.html
#   → direkter organischer Verkehrs-Viewer: http://localhost:8080/traffic-sim.html?map=organic&variant=metropolis&seed=71023&vehicles=100

# Weitere eigenständige Seiten
#   http://localhost:8080/network-testmap.html   (Phase-2-Testmap)
#   http://localhost:8080/organic-city.html      (Stadtgenerator-Viewer)

# Zentrale Node-Testsuite (184 Tests, zweiter Reproduzierbarkeitslauf, Browser-Smoke)
node tests/phase8-run.mjs

# Einzelne Testgruppen
node --test tests/*.test.mjs
node --test tests/phase8-integration.test.mjs

# Browser-Smoke direkt (CHROME optional auf einen Chrome-/Chromium-Pfad setzen)
CHROME=/pfad/zu/chrome node tests/phase8-browser-smoke.mjs

# Benchmarks (Simulation ohne Renderer)
node tests/phase8-benchmark.mjs
node RuhrCity/src/tools/benchmark.js --scenario=all --loads=50,100,250,500 --seconds=10 --json=/tmp/bench.json
```

Hinweise: `tests/phase8-run.mjs` startet die Seiten für den Browser-Smoke selbst über einen lokalen HTTP-Server. Auf der Linux-Testumgebung werden Chromium und Sysroot-Bibliotheken unter `/tmp/...` genutzt; der Runner setzt `LD_LIBRARY_PATH`/`FONTCONFIG_FILE` nur, wenn diese Verzeichnisse existieren, und respektiert `CHROME`. Der Browser-Smoke ist für Headless-Chromium ausgelegt; die gemessenen FPS sind Software-Renderer-Werte (SwiftShader), keine Hardware-FPS.

### 0.3 Dokumentpflege (für jede künftige Änderung)

1. **Kopf aktualisieren:** Stand, Projektstatus und ggf. Dokumentversion anpassen.
2. **Status ehrlich halten:** Neue oder geänderte Funktionen in Abschnitt 4/5 beschreiben und in Abschnitt 10 der Kategorie *getestet*, *implementiert/teilweise geprüft* oder *geplant* zuordnen. Nichts Ungetestetes als getestet bezeichnen.
3. **Abhängigkeiten prüfen:** Importregeln (Abschnitt 6) und Purity-Tests einhalten; Legacy-Schutz (MD5, 32 Spielmodule) nicht verletzen.
4. **Tests und Zahlen erneuern:** Betroffene Tests und ggf. Benchmark/Smoke ausführen, `docs/reports/*.json` neu erzeugen und die Tabellen in Abschnitt 8/9 mit Datum und Quelle aktualisieren. Keine alten Messwerte als aktuellen Lauf ausgeben.
5. **Fehler und Grenzen nachführen:** Behobene Fehler in die Fehlerhistorie aufnehmen; neue Einschränkungen, ungetestete Bereiche und offene Aufgaben in Abschnitt 10 ergänzen.
6. **Dateiverzeichnis und APIs pflegen:** Neue/entfernte Dateien, Exporte, URL-Parameter und `window.__…`-Schnittstellen in Abschnitt 3/5/11 nachtragen.
7. **Schutzprüfungen ausführen:** `md5sum RuhrCity/src/game/vehicles.js` muss `4c868a694c9c077144320bc443c3883b` liefern; der CAR-PHYSICS-Block wird durch `tests/ruhrcity-physics.test.mjs` geprüft.

### 0.4 Kanonische Faktenquellen (bei Widersprüchen gilt die Quelle, nicht die Prosa)

| Fakt | Kanonische Quelle |
| --- | --- |
| Testanzahl, Bestanden/Fehlgeschlagen, Dauer, Reproduzierbarkeit | `docs/reports/phase8-testreport.json` (erzeugt von `node tests/phase8-run.mjs`); Testanzahl je Datei aus `tests/*.test.mjs` |
| Browser-Smoke-Checks und Messwerte | `docs/reports/phase8-browser-smoke.json` (erzeugt von `tests/phase8-browser-smoke.mjs` bzw. Runner) |
| Benchmark 50–500 Fahrzeuge, 120-s-Langzeit | `docs/reports/phase8-benchmark.json` (erzeugt von `tests/phase8-benchmark.mjs`); 24 Läufe Phase 7 in `docs/reports/phase7-benchmark.json` |
| Stadtkennzahlen, Signaturen, Parameter, Varianten | `generateCity(...)` in `RuhrCity/src/city/city-generator.js` mit `city-parameters.js`; aktuelle Werte in Abschnitt 4.3 |
| APIs, Exportnamen, Event-Typen, interne Schwellen | Quellcode unter `RuhrCity/src/**`; Exporte und Purity zusätzlich in den Modul-Tests |
| Legacy-Module und Schutzwerte | `tests/ruhrcity-modules.test.mjs`, `tests/ruhrcity-physics.test.mjs`, `md5sum` in Abschnitt 11.4 |
| Testmap- und Signalkennzahlen | `tests/map-testmap.test.mjs`, `tests/traffic-signals.test.mjs`, `tests/phase8-integration.test.mjs` |
| Historische Phase-4/5/6-Referenzläufe und Optimierungszeiten | seinerzeitige Test-/Benchmarkläufe der Phasenentwicklung; **nicht** als JSON in `docs/reports/` abgelegt und nicht neu gemessen – nur als historische Orientierung (Abschnitt 9.5/9.6) |

Bei Abweichungen zwischen Dokument und Code/Berichten gilt der Code bzw. der aktuelle Bericht; das Dokument ist dann zu korrigieren und die Abweichung in Abschnitt 11.5 zu vermerken.

---

## 1. Projektübersicht und Architektur

### 1.1 Was das Projekt ist

Ruhr City besteht aus zwei technisch getrennten, über eine gemeinsame Map-Auswahl verbundenen Welten:

1. **Legacy-Spiel (bestehendes Spiel):** Ein Third-Person-Open-World-Spiel im Browser auf einer 302 × 302 m großen Spielwelt mit 38-m-Raster. Es enthält Spielerfigur, Fahrzeuge mit eigener Arcade-Fahrphysik, Parken, Waffen, Shops, Missionen, NPCs, Polizei, Multiplayer und eine eigene Legacy-Verkehrs-KI und ein eigenes Legacy-Verkehrsnetz. Der frühere Monolith wurde in 32 native ES-Module unter `RuhrCity/src/game/` zerlegt, die über einen gemeinsamen Kontext (`ctx`) kommunizieren.
2. **Neues datenbasiertes Stadt- und Verkehrssystem (Phasen 2–8):** Eine eigenständige, deterministisch generierte organische Großstadt mit einem Straßen-/Spur-/Graphmodell, Routing, mikroskopischer Verkehrs-KI (IDM), Ampeln, mehrstöckigem Parkhaus, Tiefgarage, Ebenensystem, Debug-/Diagnosewerkzeugen und eigenen Three.js-Viewern. Es ist nicht an die Third-Person-Spielerphysik des Legacy-Spiels gekoppelt.

**Verbindung in Phase 8:** Das Startmenü von `RuhrCity.html` bietet beide Karten an. *Legacy-Grid* startet inline das bestehende Spiel. *Organische Großstadt* öffnet den eigenständigen Verkehrs-Viewer `traffic-sim.html` mit der gewählten Variante, Seed und Parametern. Der Verkehrs-Viewer enthält ebenfalls eine Kartenauswahl und kehrt über `RuhrCity.html?mapMenu=1` ins Startmenü zurück. Die organische Karte ist damit eine vollständige, bedienbare Verkehrssimulation, aber **kein drittes-Person-Spielmodus** im Legacy-Spiel. Diese Trennung ist eine bewusste Architekturentscheidung (Abschnitt 7).

### 1.2 Schichten und Hauptkomponenten

| Schicht | Komponenten | Aufgabe |
| --- | --- | --- |
| **Seiten / Oberflächen** | `RuhrCity/RuhrCity.html`, `traffic-sim.html`, `organic-city.html`, `network-testmap.html`, `styles/main.css` | Startmenü, HUD/Pause, Kartenauswahl, Viewer-Panels, Debug-UI, Fehleranzeige. |
| **Orchestrierung** | `src/maps/map-manager.js`, `src/maps/map-menu-ui.js`, `src/maps/map-preview.js`, `src/game/session.js`, `src/game/lifecycle.js`, `src/traffic/traffic-viewer.js` | Map-Auswahl, URL-Sync, Vorschau, Session-/Reset-Lebenszyklus, Viewer-Zustand, Start/Neustart/Map-Wechsel. |
| **Fachlogik Stadt** | `src/city/*` (außer `city-viewer.js`), `src/city/parking-garage-generator.js` | Deterministische Stadtgenerierung: Parameter, Straßenlayout, Blöcke, Grundstücke, Viertel, Gebäude, Freiflächen, Infrastruktur, Parkhäuser, Dekoration. |
| **Fachlogik Netz** | `src/map/*` (außer `testmap-viewer.js`) | Datenmodell `Node`/`Road`/`Lane`/`Connection`/`Intersection`, Manager, Templates, Validator, Kollisionsdaten, Rampensystem. |
| **Fachlogik Verkehr** | `src/traffic/*` (außer `traffic-viewer.js`), `src/tools/*` | Routinggraph/A*, Zielkatalog, IDM-Agenten, Spurwechsel, Kreuzungskontrolle, Ampelsystem, Parkverwaltung, Deadlock-/Diagnose-/Performance-Analyse, Debug-Snapshots, Benchmark. |
| **Legacy-Spiel** | `src/game/*` (32 Domänenmodule + `boot.js`, `context.js`), `assets/*`, `styles/*` | Spielwelt, Spieler, Fahrzeuge/Physik, Legacy-Verkehr, NPCs, Polizei, Missionen, Waffen, Shops, Audio, Multiplayer, HUD/Pause, Offline-Export. |
| **Gemeinsame Kernsysteme** | `src/core/*`, `src/ui/dom.js`, `src/ui/offline.js`, `src/input/state.js`, `src/audio/engine.js`, `src/net/*`, `src/render/core.js` | RNG, EventBus, ObjectPool, Storage, Terrainhöhe, DOM-Helfer, Eingabezustand, Audio, P2P-Protokoll/-Transport, Three.js-Kern. |
| **Werkzeuge / Tests** | `tests/**`, `src/tools/**`, `tools/cars-build.mjs` | Automatisierte Tests, Browser-Smoke, Benchmarks, Berichte, Fahrzeug-Asset-Build. |

### 1.3 Architekturdiagramm (Textform)

```text
                         ┌──────────────────────────────────────────────┐
                         │ Startmenü RuhrCity.html (#mapSelect, #pmMap) │
                         │  map-menu-ui.js · map-preview.js             │
                         └───────────────┬──────────────────────────────┘
             Legacy gewählt             │               Organic gewählt
                    │                    │                       │
                    ▼                    ▼                       ▼
        ┌──────────────────────┐  ┌──────────────────┐  ┌──────────────────────────┐
        │ Legacy-Spiel inline  │  │ map-manager.js   │  │ traffic-sim.html         │
        │ src/main.js          │◄─┤ resolve/URL/     ├─►│ traffic-viewer.js        │
        │ 32 install(ctx)-     │  │ preview/session  │  │ Karten-UI, Debug, LOD    │
        │ Module, vehicles.js  │  │ createMapSession │  │ 100/500-Fahrzeug-Modus   │
        │ traffic-network/-ai   │  └────────┬─────────┘  └────────────┬─────────────┘
        └──────────────────────┘           │                         │
                                           ▼                         ▼
                         ┌───────────────────────────────────────────────────────┐
                         │ Organische Stadt: generateCity(params)                │
                         │ city-generator → organic-road-generator               │
                         │  → parking-garage-generator → RoadNetworkManager       │
                         │  → Validator/Kollisionsdaten → RoutingGraph            │
                         │  → TrafficRouter / DestinationCatalog / SignalSystem   │
                         │  → TrafficSimulation (+ ParkingManager, DebugSystem)   │
                         └───────────────────────────────────────────────────────┘

        Eigenständige Diagnose-/Analysewerkzeuge: diagnostics · deadlock-analysis ·
        performance · benchmark.js · traffic-debug-overlay.js
        Tests/Reporter: tests/*.test.mjs → tests/phase8-run.mjs → docs/reports/*.json
```

### 1.4 Leitprinzipien

- **Ein Datenbesitzer je Zuständigkeit:** `RoadNetworkManager` besitzt Netzobjekte; `SignalSystem` besitzt Ampelphasen; `ParkingManager` besitzt Parkplatzreservierungen; `map-manager.js` besitzt Kartenauswahl und Map-Wechsel; die Legacy-Welt besitzt ihr eigenes Netz und ihre eigene Verkehrs-KI.
- **Reine Kernlogik:** Die Kernmodule unter `src/map/`, `src/city/`, `src/traffic/` und `src/maps/map-manager.js` sind frei von DOM und Three.js (Ausnahmen: explizit benannte Viewer/UI-Dateien). Dadurch laufen Generierung, Routing, Signale, Parken und Tests headless in Node.
- **Datengetrieben statt sonderfallbasiert:** Kreuzungen, Ampelbewegungen, Phasen und Parkgaragen werden aus Geometrie, Spuren, Templates und Regeln erzeugt, nicht aus fest codierten Kreuzungs-IDs.
- **Determinismus:** Feste Seeds, deterministische ID-Vergabe, stabile Nachbarschaftsreihenfolge und gerundete Stadt-Signaturen machen Node- und Browserläufe reproduzierbar.
- **Sicherheitsnetze statt Teleport:** Fahrzeuge bleiben auf Spuren; Blockaden werden erkannt und über Warten, Umrouten oder kontrolliertes Entfernen + Neustart mit neuer Fahrzeug-ID aufgelöst.
- **Legacy-Schutz:** Das Legacy-Spiel bleibt über seine 32 Module, unveränderte Spielphysik und MD5-Prüfungen geschützt; Erweiterungen sind additiv.

---

## 2. Die acht Entwicklungsphasen

| Phase | Status | Kurzbeschreibung | Wesentliche Nachweise |
| --- | --- | --- | --- |
| **1** | abgeschlossen | Bestandsaufnahme und Modularisierung des Legacy-Monolithen in native ES-Module; Kernsysteme, 32 Spielmodule, P2P-Aufteilung, Offline-Export; Architektur- und Feature-Pläne. | `tests/ruhrcity-physics.test.mjs` (14), `tests/ruhrcity-modules.test.mjs` (10), `tests/ruhrcity-p2p.test.mjs` (2) |
| **2** | implementiert und getestet | Datenbasiertes Straßen-, Spur- und Graphsystem mit Managern, Templates, Validator (18 Codes), Kollisionsdaten, Testmap und Viewer. | 44 Map-Tests; Testmap gültig; Browser-Smoke |
| **3** | implementiert und getestet | Prozeduraler organischer Stadtgenerator auf dem Netz: 10 Parameter, 10 Schritte, Varianten, Blöcke, Grundstücke, Viertel, Gebäude, Infrastruktur, Freiflächen, Dekoration, Viewer. | 15 City-Tests; Generator-Sweeps; Browser-Smoke |
| **4** | implementiert und getestet | Graphbasiertes Routing (A*, Kostenmodell, LRU-Cache), Zielkatalog, IDM-Verkehrsagenten, sichere Spurwechsel, Kreuzungskontrolle, Deadlock-Helfer, Verkehrs-Viewer. | 34 Traffic-Tests (Routing + Simulation) |
| **5** | implementiert und getestet | Datenbasiertes Ampel- und Kreuzungssteuerungssystem mit Bewegungserkennung, Konfliktmatrix, Phasen, Gelb/Räumzeit, Vorfahrt, Integration in die Verkehrs-KI und sichtbare Ampeln. | 11 Signal-Tests; 45 Traffic-Tests gesamt |
| **6** | implementiert und getestet | Mehrstöckiges Parkhaus, Tiefgarage, Rampen mit Höhenprofil, Parkplatzverwaltung, 3D-Kollisionsdaten, Ebenen-Rendering, Kamera und Beleuchtung. | 18 Parking-Tests; 63 Traffic-Tests (Routing 15 + Simulation 19 + Signale 11 + Parking 18); Browser-Smokes |
| **7** | implementiert und getestet | Zentrales Debug-System (6 Overlays), automatische Diagnose (10 Fehlercodes), Deadlock-Analyse, Performance-Profiler, Optimierungen, 6 Benchmark-Szenarien × 4 Lasten. | 16 Debug-Tests; 174 Tests gesamt (Stand Phase 7); Benchmarkbericht |
| **8** | implementiert und getestet | Gesamtintegration beider Karten: Map-Manager, Map-Auswahl im Startmenü und Viewer, sauberer Kartenwechsel, Verkehrstests A–H, Regressionstests, zentrale reproduzierbare Suite, Browser-Smoke, Benchmark, Abschlussbericht. | **184/184 Node-Tests**, Browser-Smoke `ok`, Reproduzierbarkeit identisch, Gesamtlauf 100,3 s |

### Phase 1 – Bestandsaufnahme und modulare Aufteilung des Legacy-Spiels

- Der Ausgangsstand war eine einzelne `RuhrCity.html` (ca. 29,5 MB) mit eingebettetem Spielskript, three.js, Assets, CSS und Foto.
- Das Spielskript wurde in **32 Domänenmodule** unter `src/game/` aufgeteilt. Jedes Modul exportiert `install(ctx)` und nutzt ausschließlich den gemeinsamen Spielkontext; Spielmodule importieren einander nicht.
- Kernsysteme (RNG, Terrain, ObjectPool, EventBus, Storage, DOM-Helfer, Input-State, Audio, P2P-Protokoll/-Transport, Three.js-Kern) liegen unter `src/core/`, `src/ui/`, `src/input/`, `src/audio/`, `src/net/`, `src/render/`.
- Der geschlossene Fahrphysik-Block `// <<< CAR PHYSICS` … `// CAR PHYSICS >>>` in `src/game/vehicles.js` blieb unverändert und wird per MD5 geschützt.
- Multiplayer wurde in Protokoll (`net/protocol.js`), Transport (`net/transport.js`, WebRTC/WebSocket-Tracker) und Spielmodule (`mp-lobby.js`, `mp-sync.js`) getrennt; `server.mjs` bleibt Signaling-/Relay-Server für den bestehenden Multiplayer.
- Detailplan und Parity-Nachweis: `docs/plans/2026-12-18-modulare-aufteilung.md`. Weitere Bestandspläne zu Legacy-Features (Drift Ring, Auto-Besitzer/Aufknacken, Polizei-Blockaden) liegen unter `docs/plans/`.

### Phase 2 – Straßen-, Spur- und Graphsystem

- Entitäten `Node`, `Road`, `Lane`, `Connection`, `Intersection` mit freien Weltkoordinaten und Ebenen; keine 38-m-Rasterannahmen in den neuen Kernmodulen.
- `RoadNetworkManager` als einziger Datenbesitzer, `LaneManager` für Spurerzeugung/Spurwechsel/Graphpfade, `IntersectionManager` + Templates für Kreuzungen, `network-validator.js` mit 18 Fehlercodes, `collision-data.js` als Kollisionsschnittstelle, `ramp-system.js` (in Phase 6 ergänzt) für Höhenprofile.
- Testmap mit 16 Knoten, 13 Straßen, 80 Spuren (42 intern), 111 Verbindungen, 4 Kreuzungen, allen 8 Straßentypen, Einbahnstraße, Ebenen -1/0/+1 und Ebenenverbindung; gültig mit 0 Fehlern/0 Warnungen. Eigene Seite `network-testmap.html` und `testmap-viewer.js`.

### Phase 3 – Organische Großstadtgenerierung

- Deterministischer Generator `generateCity(input)` mit 10 Parametern, 10 Generierungsschritten und den Presets `metropolis`, `gardenCity`, `industryHub` (plus Standardparameter).
- Erzeugt verzerrt radial-konzentrische Ringe/Radialachsen, Haupt-/Nebenstraßen, Zufahrtsstichstraßen, Rampen, datengetriebene Kreuzungen, Blöcke aus dem tatsächlichen Straßennetz, Grundstücke, 5 Vierteltypen, 8 Gebäudeformen/13 Gebäudetypen, reservierte Infrastruktur (inkl. Parkhäuser/Tiefgaragen), Freiflächen mit Fußwegen, Bäume/Büsche/Bänke.
- Ergebnis enthält `network`, `validation`, `layout`, `roadStyles`, `blocks`, `districts`, `plots`, `buildings`, `openSpaces`, `infrastructure`, `paths`, `decorations`, `features`, `stats`, `warnings`, `generationSteps`, `signature`. Eigener Viewer `organic-city.html`.

### Phase 4 – Verkehrs-KI und Graph-basiertes Routing

- `RoutingGraph` mit `successor`-, `laneChange`- und `layerTransition`-Kanten; A*-Router mit deterministischer Reihenfolge, erweiterbarem Kostenmodell und LRU-Cache.
- `DestinationCatalog` mit gewichteten Zieltypen (Straßenposition, Viertel, Parkhaus, Tiefgarage, Parkplatz, Infrastruktur), Erreichbarkeitsprüfung, Startspurauswahl.
- `TrafficAgent` mit Zustandsautomaten und IDM-Fahrverhalten; `TrafficSimulation` für Flottenverwaltung, Zielzuweisung, Spurwechsel, Kreuzungsreservierungen, Staus/Deadlocks, Parken, Flotten-Recycling, Sperren und Events.
- Eigene Seite `traffic-sim.html` mit `traffic-viewer.js`; Legacy-Spiel unverändert.

### Phase 5 – Ampel- und Kreuzungssteuerung

- `IntersectionSignalController` je Kreuzung: Bewegungserkennung aus internen Spuren, Konfliktmatrix, Achsen-/Phasenerzeugung, Zeitsteuerung, Schutzarten (`protected`/`permissive`), `yieldTo`.
- `SignalSystem` als Provider für die Simulation: spurgenaue Zustände, Gelb, All-Rot-Räumzeit, Offsets, Kopfzustände.
- Integration in die Verkehrs-KI: Halt an der Haltelinie bei Rot, sichere Gelb-Entscheidung, Vorfahrt geschützt/ungeschützt mit Fairness, Platzprüfung hinter der Kreuzung, Reservierungsfreigabe bei Rot.
- Sichtbare, spurgebundene Ampelköpfe im Viewer, deren Lampen exakt dem logischen Zustand entsprechen. Feste Zeitsteuerung (keine adaptive Steuerung).

### Phase 6 – Parkhaus, Tiefgarage und Ebenensystem

- Globales Ebenenmodell (-2, -1, 0, 1, 2+), Rampen mit linearem Höhenprofil `startY`/`endY`, Steigungsbegrenzung, kontinuierliche 3D-Fahrzeugposition.
- `parking-garage-generator.js`: mehrstöckiges Parkhaus (Standard `[-1, 0, 1]`, 36 Plätze) und Tiefgarage (`[-1]`, 10 Plätze) mit Aisle-Schleifen, Parkbuchten, getrennten Auf-/Abwärtsrampen, Connector-Anbindung ans Straßennetz, Struktur-/Kollisions- und Beleuchtungsdaten.
- `ParkingManager`: exklusive Reservierung/Belegung/Freigabe, Statistiken, Lebenszyklus. `traffic-camera.js`: Ebenen-Sichtbarkeit, Beleuchtung, Kameraziel und weiche Kamera. Erweiterte 3D-Kollisionsprüfung (`overlap3D`).
- Viewer mit Ebenenansicht, ausgeblendeten oberen und gedimmten unteren Ebenen, Untergeschoss-Atmosphäre, Parkplatzmarkern, Fokusfahrzeug und Layer-Buttons.

### Phase 7 – Debug, Diagnose, Deadlock-/Performance-Analyse und Belastungstests

- Sechs Debug-Overlays (`roads`, `lanes`, `intersections`, `traffic`, `signals`, `parking`), Master-Toggle, Layer-Filter, Fokus, Picking, URL-Sync, gedrosselte Snapshots und statischer Overlay-Cache.
- Automatische Diagnose mit 10 Fehlercodes, vollständiger Abbildung aller 18 Validator-Codes, Prüfung von Netz, Simulation und Parkverwaltung.
- Erweiterte Deadlock-Analyse, die echte Deadlocks (`waitCycle`, `routeLoop`, `unreachableWait`, `rampBlock`, `intersectionBacklog`, `persistentBlock`) von normalem Warten (Ampel, Schlange, Vorfahrt, downstream, Parken usw.) trennt.
- Performance-Profiler und Benchmark über 6 Szenarien (`small`, `medium`, `large`, `highDensity`, `manyIntersections`, `multiLevel`) × 4 Lasten (50/100/250/500), Optimierungen bei Netzindizes, Routing, Kollision, Rendering/LOD und Snapshots. 16 Debug-Tests; Gesamtstand Phase 7: 174 Tests.

### Phase 8 – Gesamtintegration, Map-Auswahl und Abschluss-Qualitätssicherung

- Zentraler Map-Manager (`src/maps/map-manager.js`) für Varianten, Parameter, Seed, URL, Vorschau und Session-Reset; Startmenü-UI (`map-menu-ui.js`), 2D-Vorschau (`map-preview.js`).
- Legacy-Startmenü mit zwei Karten-Buttons, Vorschau, Variante, Seed, Größe und acht Generierungsparametern; Pause-Button „KARTE WECHSELN“ und Rückkehr über `?mapMenu=1`. Organischer Start öffnet `traffic-sim.html` mit der Auswahl.
- Verkehrs-Viewer mit Kartenbereich, URL-Sync, API-Wechsel, UI-Wechsel, „Neu starten“ mit neuem Seed und Reset-Hooks für Fahrzeuge, Graph, Ampeln, Debug, Welt und Kamera.
- Verkehrstests A–H und Regressionstests; zentrale reproduzierbare Suite (`tests/phase8-run.mjs`), Browser-Smoke mit Legacy-Klick und echter `KeyW`-Eingabe, 50/100/250/500-Benchmark und 120-s-Langzeitlauf.
- In Phase 8 gefundene und behobene Fehler: Viewer-Panel-Referenzfehler, Seed-Neustart ohne Stadtneubau, gelöschter Debug-Fokus, Rampen-Merge-Kollisionswarnung, Node-/Browser-Signaturabweichung, uneinheitliche Benutzerdefiniert-Klassifizierung, zu schwache Legacy-Smoke-Prüfung/feste Runner-Pfade. Details in Abschnitt 8.6.

---

## 3. Verzeichnis der Dateien und Ordner

### 3.1 Projektwurzel

| Pfad | Bedeutung |
| --- | --- |
| `PROJECT_DOCUMENTATION.md` | Diese zentrale Projektdokumentation. |
| `RuhrCity/` | Gesamtes Spiel- und Simulationsprojekt (Seiten, Module, Assets, Styles, Vendor). |
| `tests/` | 18 Node-Testdateien (184 Tests), Test-Helfer, Browser-Smoke, Benchmark- und zentrale Runner-Skripte. |
| `docs/plans/` | Historische Arbeitspläne (modulare Aufteilung, Drift Ring, Auto-Besitzer/Aufknacken, Polizei-Blockaden). |
| `docs/reports/` | Maschinenlesbare Berichte: `phase7-benchmark.json`, `phase8-benchmark.json`, `phase8-browser-smoke.json`, `phase8-testreport.json`. |
| `server.mjs` | Eigenständiger Node-Server für den Legacy-Multiplayer (Rauminfo, Sync/Events, Shutdown, LAN-/öffentliche URL). Kein Bestandteil der neuen Verkehrssimulation; in Phase 8 unverändert. |
| `index.html`, `site/`, `tools/cloudflared.exe` | Eigenständiges Nebenprojekt **Drift Ring** (3D-Drift-Rennen) bzw. dessen statisches Hosting/Manifest. Nicht Teil des Ruhr-City-Spielpfads oder der Phase-8-Tests. |
| `tools/cars-build.mjs` | Build-Werkzeug für realistische Fahrzeugmodelle als Offline-Datenblock; benötigt optional `sharp`. Nicht Teil der Laufzeit. |
| `start-multiplayer.cmd`, `Multiplayer starten.wsf` | Windows-Startskripte für Multiplayer-Server/Tunnel. |

> **Hinweis zu Nebenständen:** `RuhrCity/RuhrCity-Fahrzeugpaket.html` und `RuhrCity/RuhrCity.html_Panzer.html` sind ältere eigenständige Fahrzeug-/Panzer-Varianten aus der Zeit vor der modularen Aufteilung. Sie sind nicht Teil des geprüften Phase-8-Spielpfads (`RuhrCity/RuhrCity.html` + `src/main.js`).

### 3.2 `RuhrCity/` – Seiten, Styles, Assets, Vendor

| Datei/Ordner | Inhalt |
| --- | --- |
| `RuhrCity/RuhrCity.html` | Legacy-Spielseite (147 Zeilen): HUD, Canvas `#game`, Minimap `#map`, große Karte, Pause-Menü inkl. `#pmMap`, Startmenü `#screen` mit `#mapSelect`/`#mapParams`/`#mapPreview`/`#mpPanel`, Styles, klassische Asset-Skripte und `<script type="module" src="src/main.js">`. Enthält kein Inline-Spielskript mehr. |
| `RuhrCity/traffic-sim.html` | Verkehrs-Viewer (Phase 8): Canvas `#view`, Panel `#panel`, ein Modul-Script `src/traffic/traffic-viewer.js`; Panel-/Debug-/Karten-CSS. |
| `RuhrCity/organic-city.html` | Eigenständiger Stadtgenerator-Viewer (Phase 3); Canvas, HUD, `src/city/city-viewer.js`. |
| `RuhrCity/network-testmap.html` | Eigenständige Testmap-Seite (Phase 2); bindet `testmap-viewer.js`, `test-map.js`, `vendor/three.module.js` ein. |
| `RuhrCity/styles/main.css`, `pause.css` | Legacy-Spiel- und Pause-Styles. |
| `RuhrCity/assets/textures.js`, `cars.js`, `tank.js`, `carpack.js` | Klassische Daten-Assets (Texturen, Fahrzeug-/Panzer-Geometrien, Fahrzeugpaket); werden über `<script>` geladen. |
| `RuhrCity/vendor/three.module.js` | Lokale three.js-Bibliothek (r160) für Legacy-Spiel und neue Viewer. |
| `RuhrCity/src/main.js` | Legacy-Einstieg: importiert Kernsysteme und Domänenmodule, erzeugt `ctx`, installiert **alle 32 Module** in fester Reihenfolge und exponiert Globals/Debug. |

### 3.3 Gemeinsame Kernsysteme (`RuhrCity/src/core`, `ui`, `input`, `audio`, `net`, `render`)

| Datei | Exporte/Aufgabe |
| --- | --- |
| `core/rng.js` | `createRng(seed)` (LCG), globale `rng`, `rnd`, `pick`. Wird vom Legacy-Spiel und für reproduzierbare Zufälle genutzt. |
| `core/terrain.js` | `terrainHeight(x,z)` – Legacy-Geländehöhe (Straße/Gehweg). |
| `core/object-pool.js` | `ObjectPool` mit Schlüssel-Buckets (`acquire`, `release`, `size`, `clear`). |
| `core/event-bus.js` | `EventBus` (`on`, `off`, `emit`, `clear`), isoliert Listener-Fehler. |
| `core/storage.js` | `readStore`, `writeStore` mit sicherem Fallback (localStorage). |
| `ui/dom.js` | `$` (getElementById), `markActive(selector, attr, expected)`. |
| `ui/offline.js` | `prepareOfflineDownload()` – bettet CSS, Assets und Module für einen Offline-Download in eine eigenständige HTML-Datei ein. |
| `input/state.js` | `createInputState()` (`keys`, `edgeX`, `edgeY`, `clearKeys`, `resetEdges`). |
| `audio/engine.js` | `AudioEngine`, Singleton `gameAudio` (`ensure`, `out`, `track`, `setEnabled`, `close`). |
| `net/protocol.js` | `MSG`, `newRoomId`, `normalizeRoomId`, `randomBinaryId`, `roomInfoHash`, `encodeMessage`, `decodeMessage`. |
| `net/transport.js` | `MpConn`, `MpTracker`, `MpHost`, `MpGuest`, `MP_TRACKERS`, `MP_ICE`, `MP_OFFERS`, `iceGatheringDone`. |
| `render/core.js` | Three.js-Szene/Kamera/Renderer, Texturen, Helfer (`mesh`, `box`, `oval`, `cyl`, `group`, `cube`, `ball`, `tube`, `leaf`, `mats`, …), Resize-Hook, Renderer-Probe. |

### 3.4 Legacy-Spielmodule (`RuhrCity/src/game/`)

Unterstützungsmodule: `boot.js` (Fehleranzeige + Offline-Aufbereitung), `context.js` (`createGameContext`, `exposeGlobals`). Die übrigen **32 Domänenmodule** exportieren jeweils `install(ctx)` und werden ausschließlich in `src/main.js` importiert:

| Gruppe | Module |
| --- | --- |
| Welt, Fahrzeuge, Verkehr | `world-base.js`, `world-ground.js`, `world-shops.js`, `world-landmarks.js`, `vehicles.js`, `world-props.js`, `navigation.js`, `traffic-network.js`, `traffic-ai.js`, `vehicle-damage.js`, `tank.js` |
| Figuren, NPCs, Polizei, Gameplay | `people.js`, `player.js`, `npcs.js`, `npc-injury.js`, `police-core.js`, `police-ai.js`, `police-tick.js`, `weapons.js`, `run-over-blood.js`, `missions.js`, `missions-ui.js`, `map-pings.js`, `world-effects.js` |
| Session, Eingabe, UI, Audio, Multiplayer | `session.js`, `input.js`, `audio-sfx.js`, `presentation.js`, `tick.js`, `lifecycle.js`, `mp-lobby.js`, `mp-sync.js` |

Pflichtregeln (durch `tests/ruhrcity-modules.test.mjs` geprüft): alle relativen Imports existieren, Modulgraph ist zyklenfrei, Kernmodule importieren keine Spielmodule, Spielmodule importieren einander nicht direkt, `main.js` installiert genau die 32 Module in fester Reihenfolge, HTML-Shell verweist auf externe Dateien.

### 3.5 Straßen-/Netzmodule (`RuhrCity/src/map/`)

| Datei | Aufgabe |
| --- | --- |
| `network-types.js` | Enums/Labels für Straßen-, Spur-, Manöver-, Verbindungs-, Kreuzungstypen; Ebenen `-2…2+` mit `isValidLayer`/`layerElevation`; Geometriehelfer (`distance2`, `normalize2`, `classifyTurn`, `projectOnPolyline`, `polylineLength`, …). |
| `node.js` | `Node`: `id`, `x`, `z`, `layer`, `kind`, `intersectionId`. |
| `road.js` | `Road`: `start`, `end`, Typ (8 Typen), `width`, `laneCount`, `speedLimit`, `oneWay`, `layer`, `laneIds`; zweibahnig nur mit gerader Spurzahl, Einbahn alle Spuren vorwärts. |
| `lane.js` | `Lane`: `id`, `roadId`, `index`, `travel` (`forward`/`reverse`/intern `null`), `type`, `speedLimit`, `maneuvers`, `predecessors`, `successors`, `intersectionId`, `stopPosition`, `layer`, `start`, `end`, `direction`, `polyline`, `length`, `isInternal`, Metadaten `fromLaneId`/`toLaneId`/`maneuver`, Höhen `startY`/`endY` (`elevationAt`, `rise`, `slope`). |
| `connection.js` | `Connection`: `fromLaneId`, `toLaneId`, `kind` (`successor`, `laneChange`, `layerTransition`), `maneuver`, `intersectionId`, Ebenen. |
| `intersection.js` | `Intersection`: `id`, `nodeId`, Position, `layer`, `type`, `radius`, `options`, `approaches`, `internalLaneIds`, `connectionIds`. |
| `lane-manager.js` | Deterministische Spurerzeugung (`<roadId>:f<i>`, `r<i>`), Offsets, Fahrtrichtung, Haltelinie, Kürzung an Kreuzungen, Spurwechselkanten (`<roadId>:lc:…`), `canTravelRoad`, `canEnterLane`, `canChangeLane`, `findPath`, Geometrie-Synchronisation. |
| `intersection-templates.js` | Template-Regeln `tJunction`, `fourWay`, `largeIntersection`, `turnIntersection` (`dualTurn`), `roundabout` (3–6 Arme, optional mehrere Ringe), `rampJunction`; Manöververteilung, Zielspurwahl. |
| `intersection-manager.js` | Erzeugt Kreuzungen aus Knoten + Straßen + Template: Arme erkennen, Zufahrten trimmen, interne Abbiegespuren (kubische Bezier-Polylinien), Ringsegmente, Portale, Verbindungen; Rollback über `removeIntersection`. |
| `road-network-manager.js` | Einziger Datenbesitzer mit Indizes; `addNode`, `addRoad`, `connectRoad`, `addIntersection`, `removeIntersection`, `removeRoad`, `addConnection`, `addLayerConnection`, `removeConnection`, `removeLane`, Getter, `getConnectedRoads`, `getOutgoingConnections`, `getIncomingConnections`, `getIntersectionAtNode`, `getStats`, `toJSON`, `validate`. Erzwingt globale ID-Eindeutigkeit; `addLayerConnection` gleicht `from.endY = to.startY` an. |
| `network-validator.js` | `validateNetwork`, `formatValidationReport`, `VALIDATION_CODES` (18 Codes); arbeitet mit Manager oder Snapshot. |
| `collision-data.js` | `NetworkCollisionData`/`buildCollisionData`: 2D-/3D-Abfragen je Ebene (`queryLanesAt`, `queryLanesAt3D`, `findIntersectionAt`, `getLayerTransitions`, `canUseLane`, `getLaneElevationAt`, `sampleLanePosition`, `getCollisionAreas`, `getAreasOnLayer`, `findAreaAt`, `overlap3D`). |
| `ramp-system.js` | `RAMP_LIMITS`, `createBezierPath`, `fitRampCurve`, `setRampElevation`, `rampMetrics`, `validateRampSystem`, `rampGeometry3D`. |
| `test-map.js` | `buildTestMap()`, `describeTestMap()`: feste Phase-2-Testmap als `RoadNetworkManager`. |
| `testmap-viewer.js` | Three.js-Viewer der Testmap (Orbit-Kamera, Spuren/Pfeile, Einbahn-Markierung, Kreuzungen, Ebenenumschaltung, HUD/Validator). |

### 3.6 Stadtgenerierungsmodule (`RuhrCity/src/city/`)

| Datei | Aufgabe |
| --- | --- |
| `geometry.js` | 2D-Helfer: Vektoren, Winkel, Punkt-in-Polygon, Abstände zu Segmenten/Polylinien/Polygonen, Polygonfläche/-zentroid/-bbox, Konvexhüll, Rechteckpolygon, lokale Transformationen, `clamp`/`lerp`/`TAU`. |
| `city-parameters.js` | `DEFAULT_CITY_PARAMETERS`, `CITY_PARAMETER_LIMITS`, `CITY_VARIANTS` (`metropolis`, `gardenCity`, `industryHub`), `normalizeCityParameters`, `resolveCityParameters`, `describeCityParameters`, `deriveSeed`. |
| `organic-road-generator.js` | `planCityLayout`, Hauptachsen, Nebenstraßen, Zufahrtsstichstraßen, Kreuzungstypwahl, Rampen, Garagenintegration (`buildCityParkingGarages`), Netzabschluss, `ROAD_STYLE_DEFS`/`ROAD_STYLE_LIST`, `summarizeLayout`, `generateOrganicRoadNetwork`. |
| `block-generator.js` | Face-Extraktion aus Layer-0-Straßen (`extractBlocks`), Formklassifikation, Straßen-/Kreuzungs-Clearances, Grundstücksvermessung (`generateBlockPlots`), `plotContainsPolygon`. |
| `district-generator.js` | `DISTRICT_TYPES`, `DISTRICT_PROFILES`, `BUILDING_TYPE_LABELS`, `assignDistricts` (Farthest-Point-Zentren, Voronoi mit Downtown-Bonus, Seed-Namen), `pickWeighted`. |
| `site-planner.js` | `planOpenSpaceBlocks`, `planInfrastructure`, `generateFootpaths`, `materializeOpenSpaces`, Labels; reserviert Freiflächen-/Infrastrukturblöcke vor der Gebäudeplatzierung. |
| `building-generator.js` | `buildBuildingGeometry` (8 Formen als Box-/Zylinderteile), `placeBuildings` (gewichtete Typen je Viertel, Höhenskalierung auf Durchschnittshöhe). |
| `decoration-generator.js` | `generateDecorations`: Bäume/Büsche und Bänke mit Abstand zu Straßen, Gebäuden, reservierten Grundstücken und Fußwegen. |
| `parking-garage-generator.js` | `GARAGE_DEFAULTS`/`PARKING_GARAGE_DEFAULTS`, `generateParkingGarage(network, options)`, `generateUndergroundGarage(network, options)`. |
| `city-generator.js` | `generateCity(input)`, `computeCitySignature` (gerundet, runtime-stabil), `describeCity`, `GENERATION_STEP_LABELS`, `GENERATION_STEP_ORDER`. |
| `city-viewer.js` | Eigenständiger Three.js-Stadtbetrachter (`startCityViewer`), Varianten-/Seed-UI, HUD, LOD, `window.__RUHR_CITY__`. Kein Kernmodul. |

### 3.7 Verkehrsmodule (`RuhrCity/src/traffic/`)

| Datei | Aufgabe |
| --- | --- |
| `traffic-types.js` | Zustände, Labels, `BLOCK_REASONS`, `DEFAULT_AGENT_PARAMS`, `DEFAULT_TRAFFIC_OPTIONS`, `LANE_CHANGE_EDGE_KINDS`, Hilfsfunktionen. |
| `lane-geometry.js` | Spurgemometrie (`buildLaneInfo`, `sampleLaneInfo`, `projectOnLaneInfo`, `computeCurveSpeedCap`, `buildLaneGeometryCache`, `smoothStep`, `lerpPoint` inkl. y, `polylinesWithin`). |
| `routing-graph.js` | Gerichteter `RoutingGraph` mit Kanten/Kostenmodell (`DEFAULT_COST_MODEL`), räumlichem Index (`lanesWithinRadius`, `findNearestLane`), Erreichbarkeit, Startspuren, `getStats`. |
| `router.js` | `MinHeap`, `computeEdgeCost`, `TrafficRouter` (A*, LRU-Cache 800, `findRoute`, `findRouteTo(startLaneId, destination, options)`), `remainingRouteSignature`, `createTrafficRouter`. |
| `destinations.js` | `DESTINATION_TYPES`, `PARKING_KINDS`, `DEFAULT_DESTINATION_WEIGHTS`, `DestinationCatalog` (`pick`, `pickStartLane`, `pickRoutable`, Filter, Erreichbarkeit). |
| `traffic-signals.js` | `SIGNAL_STATES`, `normalizeSignalState`, `TrafficSignalProvider`, `StaticSignalProvider`, `createDefaultSignalProvider`, `createStaticSignalProvider`. |
| `signal-system.js` | `DEFAULT_SIGNAL_TIMING`, `IntersectionSignalController`, `SignalSystem`, `createSignalSystem`. |
| `intersection-controller.js` | `DEFAULT_INTERSECTION_OPTIONS`, `buildIntersectionPlan`, `IntersectionController` (Reservierungen, Vorfahrt, Signalkontext, Platzprüfung, Blockademeldungen, Statistik). |
| `traffic-agent.js` | `idmAcceleration`/`idmComfortSpeed`/`idmComfortGap`, `TrafficAgent`, `createTrafficAgent`; Zustandslogik, Spurwechsel, Ebenen, Parken, Blockade-/Reroute-Zustand. |
| `traffic-sim.js` | `TrafficSimulation`, `createTrafficSimulation`: zentrale Simulationsschleife und Flottenverwaltung. |
| `parking-manager.js` | `ParkingManager`, `createParkingManager`; exklusive Platzverwaltung. |
| `traffic-camera.js` | Reine Ebenen-/Kamera-Logik: `LAYER_VIEW_MODE`, `layerLabel`, `layerRelation`, `layerVisualPolicy`, `layerSceneState`, `resolveActiveLayer`, `layerSceneLighting`, `cameraTargetForLayer`, `createCameraViewState`, `stepCameraView`, `pickFocusAgent`, `describeLayerState`. |
| `deadlock.js` | `detectWaitForCycles`, `detectRouteLoop`, `chooseCycleVictim`, `classifyBlockage`, `recentLaneSet`. |
| `deadlock-analysis.js` | `DEADLOCK_KINDS`, `analyzeTrafficDeadlocks`, `formatDeadlockReport`; trennt echte Deadlocks von normalem Warten. |
| `diagnostics.js` | `DIAGNOSTIC_CODES`, `DIAGNOSTIC_CATEGORIES`, `VALIDATOR_TO_DIAGNOSTIC`, `runNetworkDiagnostics`, `runDiagnostics`, `formatDiagnosticsReport`. |
| `debug-system.js` | `DEBUG_OVERLAYS`, `buildDebugSnapshot`, `describeOverlay`, `DebugSystem`, `createDebugSystem`. |
| `performance.js` | `PerformanceProfiler`, `ViewerPerformanceMonitor`, `formatPerformanceReport`. |
| `traffic-viewer.js` | Three.js-Viewer und UI-Orchestrierung für `traffic-sim.html` (Karte, Fahrzeuge, Ampeln, Parkhäuser, Ebenen, Debug, LOD, Kartenauswahl, API). Kein Kernmodul. |

### 3.8 Map-Auswahl (`RuhrCity/src/maps/`)

| Datei | Aufgabe |
| --- | --- |
| `map-manager.js` | Reine Kartenlogik: Registry, Auswahl auflösen/normalisieren, Formularauswertung, URL-Parameter, Launch-/Return-URLs, Vorschauaufbau + Cache (6 Einträge), `createMapSession()` mit Reset-Hooks. Kein DOM, kein Three.js, keine Spielimporte. |
| `map-preview.js` | `drawMapPreview(canvas, preview, options)`: zeichnet Straßen, Ebenen, Garagen der Vorschau in ein 2D-Canvas. |
| `map-menu-ui.js` | DOM-Steuerung des Startmenüs: Map-Buttons, Variantenauswahl, Seed/Größe/8 Parameter, Live-Vorschau, URL-Sync, Start/Return, `window.__RUHR_MAP__`. |

### 3.9 Werkzeuge (`RuhrCity/src/tools/`)

| Datei | Aufgabe |
| --- | --- |
| `benchmark.js` | 6 Benchmark-Szenarien, Lasten 50/100/250/500, CLI (`--scenario`, `--loads`, `--seconds`, `--dt`, `--json`), `runBenchmark`, `runLoadTests`, Text-/JSON-Ausgabe. |
| `traffic-debug-overlay.js` | `DebugOverlayRenderer`: Three.js-Darstellung der sechs Overlays (Linien, Punkte, Labels), statischer Cache, Label-LOD. |

### 3.10 Tests, Berichte und Pläne

| Datei | Tests | Inhalt |
| --- | ---: | --- |
| `tests/map-data.test.mjs` | 6 | Entitäten, Enums, Layer, Geometriehelfer. |
| `tests/map-network.test.mjs` | 8 | Netzwerk/Spuren, IDs, Spurwechsel, Einbahn, Ebenen, Graphpfad, Rollback/Reset. |
| `tests/map-intersections.test.mjs` | 7 | Templates, T-/4-Wege-/große/abbiege-/Kreisverkehr-/Rampenkreuzung. |
| `tests/map-validator.test.mjs` | 13 | Gültige Netze + Mutationen für alle 18 Validator-Codes. |
| `tests/map-testmap.test.mjs` | 6 | Testmap-Merkmale, Einbahnrouting, Ebenenverbindung, Purity, Seite/Viewer. |
| `tests/map-collision.test.mjs` | 4 | Kollisionsdaten, Ebenentrennung, Abfragen, Einbahnregeln, JSON/Snapshot. |
| `tests/city-generator.test.mjs` | 7 | Parameter/Grenzen/Varianten, Schrittfolge/Validierung, Reproduzierbarkeit, Purity, Seite/Legacy. |
| `tests/city-layout.test.mjs` | 8 | Straßennetz/Stile/Lanes, Rampen, Blöcke/Grundstücke, Viertel, Gebäude, Infrastruktur/Freiflächen/Deko, große Karte, Grenzfälle. |
| `tests/traffic-routing.test.mjs` | 15 | Graph, Einbahn, Abbiegen, Ebenen, Sperren, Kosten, Cache/A*, Ziele, Signale, Deadlock-Helfer, Zustände, Purity, Seite/Legacy. |
| `tests/traffic-sim.test.mjs` | 19 | Agenten, IDM/Teleportfreiheit, Car-Following, Spurwechsel/Merge, Abbiegen, Einbahn, Rampen, Ampel, Kreuzung/Vorfahrt, Stau/Reroute, Deadlock, Parken/Flottenwechsel, Determinismus, Stadtläufe, Performance. |
| `tests/traffic-signals.test.mjs` | 11 | Datenmodell, Konfliktmatrix, Synchronität/Räumzeit, große Kreuzungen, geschützte/ungeschützte Abbieger, Gelb/Rot, Phasenwechsel, Rückstau, Fairness, Stadt-Invariante, Visualisierung, Determinismus, `signals:false`. |
| `tests/traffic-parking.test.mjs` | 18 | ParkingManager, Generator, 5-Ebenen/2-UG, Ebenenzuordnung, Ziele, Testfahrten EG/UG/OG/Tiefgarage, Rampennutzung/Gegenverkehr, Kamera/Beleuchtung, 3D-Kollision, Park-Lebenszyklus, Ausfahrt. |
| `tests/traffic-debug.test.mjs` | 16 | Debug-Snapshot/Filter/Fokus/Cache, Diagnose gesund + 10 injizierte Codes, Validator-Abbildung, Rampen-Regression, Deadlock-Szenarien, Kreuzungsfortschritt, Parkhaus-Mündung bei 500 Fahrzeugen, Performance, Optimierungen, Lasten, Mehrfach-Parkhäuser. |
| `tests/physics.test.mjs` | 10 | Allgemeine Fahrphysik (Gas, Bremsen, Lenken, Drift, Steigung, Arena). |
| `tests/ruhrcity-physics.test.mjs` | 14 | Legacy-Fahrphysik, CAR-PHYSICS-Block-MD5, Kollisionen/SAT, Hindernisse, parkende Autos. |
| `tests/ruhrcity-modules.test.mjs` | 10 | Modul-Imports, Zyklenfreiheit, Schichtregeln, 32 Module, HTML-Shell, Protokoll/Transport, EventBus, ObjectPool, Storage. |
| `tests/ruhrcity-p2p.test.mjs` | 2 | WebRTC/Tracker-Verbindungsaufbau und Reconnect. |
| `tests/phase8-integration.test.mjs` | 10 | Map-Manager, Schnittstellen/Purity, Tests A–H inkl. 120-s-Langzeit. |
| **Summe** | **184** | **18 Testdateien** (Node `--test`). |
| `tests/helpers/map-fixtures.mjs`, `tests/helpers/traffic-fixtures.mjs` | – | Deterministische Testnetze/-städte und Simulationshilfen. |
| `tests/phase8-browser-smoke.mjs` | – | Headless-Chromium-Smoke per CDP (eigener lokaler HTTP-Server): Startmenü, Legacy-Spielstart inkl. `KeyW`, organischer Viewer, API-/UI-Map-Wechsel, Seed-Neustart, Messungen. |
| `tests/phase8-benchmark.mjs` | – | Erzeugt `docs/reports/phase8-benchmark.json` (4 Lasten à 10 s + 120-s-Langzeit). |
| `tests/phase8-run.mjs` | – | Zentrale Suite: alle 18 Testdateien, zweiter Integrationslauf (Reproduzierbarkeit), Browser-Smoke, Benchmark-Referenz, schreibt `docs/reports/phase8-testreport.json`. |
| `tests/car-owner-smoke.mjs`, `police-owner-smoke.mjs`, `tank-smoke.mjs`, `ruhrcity-p2p-smoke.mjs` | – | Ältere optionale Legacy-Browser-Smokes; **nicht** Teil der 18 Testdateien/184 Zählung. |
| `docs/reports/phase7-benchmark.json` | – | Rohdaten Phase 7: 24 Benchmarkläufe (6 Szenarien × 4 Lasten). |
| `docs/reports/phase8-benchmark.json` | – | Stadt-, Last- und Langzeitwerte Phase 8. |
| `docs/reports/phase8-browser-smoke.json` | – | Browser-Smoke-Ergebnis, Checks und Messwerte. |
| `docs/reports/phase8-testreport.json` | – | Gesamtbericht mit Dauer, Teststatus, Reproduzierbarkeit, Fehlern. |
| `docs/plans/2026-12-18-modulare-aufteilung.md` | – | Architektur-/Migrationsplan der Legacy-Modularisierung (Phase 1). |
| `docs/plans/2026-12-17-drift-ring-spiel.md`, `2026-12-18-auto-besitzer-aufknacken.md`, `2026-12-18-polizei-blockaden-vermisste-autos.md` | – | Pläne für Legacy-/Nebenprojekte (Drift Ring, Auto-Besitzer, Polizei-Blockaden); keine Phase-8-Verkehrssysteme. |

## 4. Implementierte Systeme und Funktionen

### 4.1 Legacy-Spiel (Phase 1 und Bestand)

- **Welt und Raster:** 302 × 302 m, 38-m-Raster, eigenes Legacy-Verkehrsnetz (`src/game/traffic-network.js`) und eigene Legacy-Verkehrs-KI (`src/game/traffic-ai.js`). Diese sind **nicht** mit dem neuen `src/map`/`src/traffic`-System verbunden.
- **Spieler und Steuerung:** Dritte-Person-Figur mit Laufen/Sprinten/Sprung, Mausblick, Panzer, Waffen, Shops, Friseur/Kleidung, Garagen, Missionen, Pings/Karten, Polizei, NPCs, Fahrzeuge. Wichtige Tastenbelegungen (aus `session.js`): `W A S D` laufen, Maus umsehen/zielen, `Shift` sprinten, `Leertaste` springen, Linksklick benutzen/schießen/schlagen, Rechtsklick blocken/werfen, `F` interagieren (ein-/aussteigen, Garagentor, reparieren, kaufen, verschlossene Autos aufknacken per Halten, Besitzer in der Garage umschreiben), `E` Item wechseln/Garagentor/Reparatur halten, `Q` Fäuste/Pistole, Mausrad Item, `B` Kleidershop, `J` Missionen, `M` Karte, `P` Ping, `V` Kamera vorn/hinten, `F3` Debug, `Esc` Pause.
- **Fahrzeugphysik:** Geschlossener Block `// <<< CAR PHYSICS` … `// CAR PHYSICS >>>` in `src/game/vehicles.js` mit Arcade-Fahrphysik (Gas, Bremse/Rückwärtsgang, Lenkung, Handbremse/Drift, Steigung, Reibung, Kollisionen inkl. SAT-Rechteck-/Kreisauflösung). Block und Datei sind per MD5 geschützt (Abschnitt 11.4).
- **Gameplay-Systeme:** Weltaufbau (Boden, Straßen, Shops, Landmarken, Requisiten, Effekte), Menschen/NPCs/Verletzungen/Blut, Polizei-Kern/-KI/-Tick inkl. Verfolgung, Blockaden, vermisster Autos, Abschleppen, Missionssystem mit UI, Panzer, Fahrzeugschaden, Waffen/Inventar, Audio-SFX, Minimap/große Karte, HUD/Pause/Einstellungen, Offline-Download.
- **Multiplayer:** `mp-lobby.js` (Lobby, Host/Gast), `mp-sync.js` (Zustands-/Ereignisabgleich über den Spielkontext), `net/protocol.js` (Nachrichtentypen, Raum-IDs, Wire-Format) und `net/transport.js` (`MpConn`, `MpTracker`, `MpHost`, `MpGuest`; WebRTC-Datenkanäle, WebSocket-Tracker, STUN, Reconnect). `server.mjs` liefert `/mp/info`, `/mp/sync`, `/mp/leave`, `/mp/shutdown` und dient als Signaling-/Sync-Server. Getestet sind Protokoll/Transport/P2P-Verbindungsaufbau und Reconnect in Node; ein echter Multiplayer-Live-Test mit mehreren Geräten ist nicht Teil der Phase-8-Suite.
- **Persistenz:** Kein Spielstand-System. `core/storage.js` speichert nur Einstellungen (z. B. Pause-on-Blur, Grafik/Modus) sicher per localStorage; Karten-/Debug-Zustand wird über URLs gespiegelt.
- **Map-Anbindung (Phase 8):** `lifecycle.js` installiert `installMapMenu(ctx)`; `session.js` startet bei organischer Auswahl `ctx.mapMenu.launch()`, pausiert/wechselt über `switchMap()` (stoppt Netz, Audio, PointerLock) und `#pmMap`; `RuhrCity.html?mapMenu=1` öffnet das Startmenü. Die 32 Spielmodule bleiben sonst unverändert; nur `session.js` und `lifecycle.js` wurden additiv erweitert.
- **Debug-Schnittstelle:** `window.__ruhrDebug` (aus `lifecycle.js`) liefert u. a. `cars`, `people`, `cops`, `traffic`, `patrolRoute`, `map`, `obstacles`, `running`, `renderer`, `frameAvg`, `signalState`, `roadAt`, `trafficNodePath`, `updateCamera`, `setView(x,z,yaw,pitch)`, `playerPos`, `yaw`, `driving`, `missions`. Der Browser-Smoke nutzt diese Schnittstelle für den Legacy-Spielstart.

### 4.2 Straßen-, Spur- und Graphsystem (Phase 2 + Phase 6)

**Datenmodell und Regeln**

- Freie Weltkoordinaten; keine 38-m-Rasterannahmen in den neuen Kernmodulen. Jede Entität gehört zu genau einer Ebene (`-2…2+`).
- **Road-Typen (8):** `main`, `side`, `residential`, `industrial`, `access`, `ramp`, `parking`, `underground`.
- **Spurtypen (8):** `straight`, `left`, `right`, `combined`, `entry`, `exit`, `ramp`, `parking` (interne Kreuzungsspuren nutzen Abbiege-/Kombinationstypen).
- **IDs:** Straßenspuren deterministisch (`<roadId>:f<i>`, `<roadId>:r<i>`), Spurwechsel (`<roadId>:lc:…`), interne Spuren/Verbindungen/Kreuzungen über `network._nextId(prefix)`; globale Eindeutigkeit über alle Entitätstypen.
- **Spurordnung:** `index 0` ist die linkeste Spur in Fahrtrichtung. Zweibahnige Straßen haben eine gerade Spurzahl (Hälften `f*`/`r*`), Einbahnstraßen nutzen alle Spuren vorwärts.
- **Manöver:** `straight`, `left`, `right`, `laneChange`, `layerTransition`. Jede Abbiegung einer Kreuzung besitzt eine eigene interne Spur mit Typ, Manöver, Vorgängern/Nachfolgern und Zielspur.
- **Ebenenwechsel:** ausschließlich `kind: 'layerTransition'` zwischen direkt benachbarten Ebenen (`|Δ| = 1`), normalerweise zwischen nahen Spurenden (Standard max. 5 m). Validator behandelt Ebenenwechsel als Fortsetzung von `straight`; `addLayerConnection` setzt `from.endY = to.startY`.
- **Spurwechsel:** `canChangeLane(laneId, targetLaneId)` nur zwischen benachbarten Spuren gleicher Richtung/Straße, ausreichend Restweg (Standard 10 m) und nicht unmittelbar vor Kreuzungen; für interne Spuren (z. B. mehrspurige Kreisverkehre) explizite Spurwechselverbindungen ohne Rekursion.
- **Konsistenz/Rollback:** `removeIntersection` setzt Manöver/Typen der Zufahrten zurück (Rampen-/Parkhausspuren behalten ihren Grundtyp); `connectRoad` stellt bei fehlgeschlagenem Kreuzungs-Neuaufbau Straßenende und alte Kreuzungen wieder her.

**Kreuzungstemplates**

| Template | Arme | Besonderheiten |
| --- | --- | --- |
| `tJunction` | genau 3 | Standard-Abbiegespuren nach Geometrie/Policy; mehrere Arme derselben Abbiegeklasse werden angebunden (nötig für gekrümmte Durchgangsstraßen). |
| `fourWay` | 4 | Standard-Abbiegezuordnung. |
| `largeIntersection` | 4 | mindestens 2 Spuren je vorhandener Richtung erforderlich. |
| `turnIntersection` | 4 | Policy `dualTurn`, mindestens 2 Spuren je Richtung; zusätzliche Links-/Rechtsabbieger. |
| `roundabout` | 3–6 | Ringsegmente aus Portalen, Einbahn-Umlauf (Standard `+1`), Einfahrt-/Ausfahrtsspuren, optional mehrere Ringe mit Spurwechseln. |
| `rampJunction` | 2–4 | Standardlogik für Hauptstraße/Rampe/Zufahrt (in generierten Städten nicht verwendet, nur Testmap). |

Alle Templates sind datengetrieben. Standardkreuzungen erzeugen pro eingehender Spur erlaubte Manöver aus Fahrtrichtung/Template; Zielspurwahl: rechts → rechteste, links → linkeste, geradeaus → proportionale Spur (bei 1→N mittlere).

**Validator (`validateNetwork`)**

Rückgabe: `{ valid, errors: [{ code, entityType, entityId, message }], warnings, stats: { nodes, roads, lanes, roadLanes, internalLanes, connections, intersections, errors, warnings } }`; `formatValidationReport(result)` erzeugt Text. `VALIDATION_CODES` umfasst 18 Codes, jeder mit gezielter Mutation getestet:

`DUPLICATE_ID`, `MISSING_FIELD`, `GEOMETRY_ERROR`, `INVALID_CONNECTION`, `INVALID_LAYER_CONNECTION`, `INVALID_LAYER`, `INVALID_LANE_CHANGE`, `INVALID_STOP_POSITION`, `WRONG_TRAVEL_DIRECTION`, `ONE_WAY_VIOLATION`, `MISSING_PREDECESSOR`, `MISSING_SUCCESSOR`, `LANE_LINK_MISMATCH`, `UNREACHABLE_LANE`, `UNREACHABLE_INTERSECTION`, `CONTRADICTORY_MANEUVER`, `LANE_COUNT_MISMATCH`, `INTERSECTION_CONFIGURATION`.

Geprüft werden u. a. Feld-/Geometrievalidität, Verbindungen und Manöver, Einbahnregeln, Vorgänger/Nachfolger-Konsistenz, Erreichbarkeit, Ebenen/Steigungen (Fehler > 25 % Steigung, Höhensprünge an Kanten ≤ 0,75 m) und Kreuzungskonfiguration. Snapshot und Manager-Objekt sind gleichermaßen gültig.

**Kollisionsdaten (`collision-data.js`)**

- Eingabe: `RoadNetworkManager` oder JSON-Snapshot `{nodes, roads, lanes, connections, intersections}`.
- Ausgabe `NetworkCollisionData` mit `layers`, `lanes` (inkl. Start-/Endpunkten, Polylinie, Breite, Richtung, Typ, `isInternal`, `intersectionId`, `startY`/`endY`/`minY`/`maxY`/`slope`/`sloped`), `intersections` (Scheibe, Radius, Ebene, Template), `layerTransitions` (inkl. `fromY`/`toY`/`heightDelta`) und `areas` (Wände, Rampen, Parkhausstrukturen).
- Abfragen: `getLayers`, `getLane`, `getLanesOnLayer`, `queryLanesAt`, `queryLanesAt3D`, `getLaneElevationAt`, `sampleLanePosition`, `getIntersectionsOnLayer`, `findIntersectionAt`, `getLayerTransitions`, `canUseLane(laneId, direction)`, `getCollisionAreas`, `getAreasOnLayer`, `findAreaAt`, `overlap3D(a,b,options)`, `toJSON`.
- Ebenentrennung ist strikt: Abfragen auf Ebene 0 finden keine Spuren der Ebenen -1/+1. `canUseLane` verbietet Rückwärtsfahrt auf Einbahnspuren und falsche Fahrtrichtung. `overlap3D` schließt vertikal getrennte Objekte (z. B. UG und EG am selben Grundriss) aus.
- Die Legacy-Spielerphysik nutzt diese Schicht nicht; im neuen Verkehr dient sie der 3D-Sicherung von Fahrzeugen (Abschnitt 4.6).

**Testmap (`buildTestMap`) und `network-testmap.html`**

16 Knoten, 13 Straßen, 80 Spuren (42 intern), 111 Verbindungen, 4 Kreuzungen; alle 8 Straßentypen, Spuranzahlen 2/4, Breiten 6–15 m; Einbahnstraße `R_ONEWAY` (2 Vorwärtsspuren); Kreuzungen `IX_JT` (T), `IX_J4` (4-Wege), `IX_JL` (große Kreuzung 4×4), `IX_JR` (Rampe); Ebenen -1/0/+1 mit Tunnelstraße `R_UG`, oberer Straße `R_UPPER` und Ebenenverbindung `R_RAMP:r0 → R_UPPER:f0` (Spurenden ~2,47 m auseinander). Validierung: gültig, 0 Fehler, 0 Warnungen. Der Viewer zeigt Straßenbänder, interne Spuren nach Manöver, Pfeile, Einbahn-Markierung, Kreuzungsscheiben, Ebenenumschaltung und HUD; 10-m-Bodenraster ist reine Orientierung.

**Rampensystem (`ramp-system.js`)**

`RAMP_LIMITS = { maxSlope: 0.16, hardMaxSlope: 0.20, minLaneWidth: 2.25, maxHeightGap: 0.75 }`; Bezier-Kurven (`createBezierPath`) und Steigungsanpassung (`fitRampCurve`) für Auf-/Abwärtsrampen, Höhenprofil auf `Lane` (`startY`/`endY`, `elevationAt(s)`), `rampMetrics`, `validateRampSystem` (meldet Steigung > 20 % als `SLOPE_TOO_STEEP`), `rampGeometry3D`. Standard-Rampen im Parkhaus werden auf `rampMaxSlope: 0.14` begrenzt.

### 4.3 Stadtgenerierung und Parameter (Phase 3 + Phase 6)

`generateCity(input)` akzeptiert direkte Parameter (`{ mapSize: 1900, seed: 71023, … }`) oder `{ variant: 'metropolis' | 'gardenCity' | 'industryHub', …overrides }` über `resolveCityParameters`. `normalizeCityParameters` begrenzt und rundet alle Werte deterministisch; `seed` wird auf 0…4294967295 normalisiert. Der Generator nutzt `deriveSeed(seed, salt)` für reproduzierbare Unter-Seeds je Schritt.

**Parameter**

| Parameter | Standard | Grenzen | Wirkung |
| --- | ---: | --- | --- |
| `mapSize` | 1700 m | 700–4000 | Außenradius `0.34 × mapSize`, Ringzahl, Block-/Straßenproportionen. |
| `seed` | 20261218 | 0–4294967295 | Winkel-Warp, Jitter, Namen, Viertelzentren, Grundstücke, Gebäude, Dekoration, Rampenpositionen. |
| `roadDensity` | 0.6 | 0.2–1.0 | Ringzahl und Spaltenreduktion. |
| `districtCount` | 10 | 5–16 | Anzahl Viertel (mind. je 1 Innenstadt, Park, Industrie, Geschäft). |
| `buildingCount` | 850 | 20–3200 | Ziel-Gebäudezahl; bei zu wenig Grundstücken mit Warnung begrenzt. |
| `averageBuildingHeight` | 20 m | 4–100 | Skaliert alle Gebäudehöhen auf diesen Durchschnitt. |
| `mainRoads` | 6 | 3–12 | Anzahl großer Radialachsen (innen 6-spurig, außen 4-spurig). |
| `sideRoads` | 22 | 4–48 | Anzahl kleiner Nebenachsen. |
| `openSpaceShare` | 0.16 | 0.04–0.45 | Zielanteil Freiflächen an der Blockfläche (über ganze Blöcke). |
| `infrastructureShare` | 0.12 | 0.02–0.35 | Zielanteil blockbasierter Infrastruktur (strukturelle Flächen kommen zusätzlich hinzu). |

**Varianten (gleicher Generator, nur Seed + Parameter)**

| Variante | Seed | Größe | Dichte | Viertel | Gebäude | Ø Höhe | Haupt/Neben | Frei | Infra |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Standard | 20261218 | 1700 | 0.60 | 10 | 850 | 20 m | 6 / 22 | 16 % | 12 % |
| `metropolis` (Ruhr-Metropole) | 71023 | 1900 | 0.68 | 11 | 950 | 24 m | 7 / 26 | 14 % | 13 % |
| `gardenCity` (Gartenstadt) | 42017 | 1500 | 0.46 | 8 | 520 | 11 m | 5 / 16 | 30 % | 7 % |
| `industryHub` (Industrie- und Hafenstadt) | 90311 | 2200 | 0.58 | 9 | 650 | 16 m | 7 / 24 | 16 % | 20 % |

**Generierungsschritte (`GENERATION_STEP_ORDER`)**

1. `structure` – `planCityLayout`: Zentrum, Außenradius, Spalten `J = clamp(mainRoads + sideRoads, 7, 60)` mit Reduktion bei Platzmangel, Ringe `R = clamp(round(3 + mapSize/450 + (roadDensity − 0.5) × 3), 4, 9)` (begrenzt durch Geometrie), Mittelring-Ebene (`R ≥ 5 ? 2 : 1`), Winkel-Warp/Jitter.
2. `mainAxes` – Ringe und Hauptachsen (`innerRing`, `beltRing`, `main6`/`main4`, `outerRing`) sowie Ausfallstraßen.
3. `sideStreets` – Nebenachsen (`sideInner`, `side`, `ring1`, `residential`, `industrial`), Zufahrtsstichstraßen, 1–2 freistehende Rampen (Ebene 0 → obere Straße Ebene 1), Garagenbau an Access-Stubs (`buildCityParkingGarages`).
4. `intersections` – Templatewahl nach Grad/Spurzahl: Grad 3 → `tJunction`; Grad 4 mit allen Armen ≥ 4 Spuren abwechselnd `largeIntersection`/`turnIntersection`; Ring-1-Nebenachse mit Portalprüfung und `rng < 0.34` → `roundabout`; sonst `fourWay`; Fallback mit Log.
5. `validation` – `validateNetwork` auf dem Manager; Fehler landen in `validation` und `warnings`.
6. `blocks` – `extractBlocks` leitet Faces aus Layer-0-Straßen ab (Garagenstraßen ausgeschlossen), klassifiziert `smallRect`/`largeRect`/`irregular`, vermisst Grundstücke zeilenweise im lokalen Frame mit Straßen-/Gehweg-/Kreuzungs-Clearances, Eckgrundstücken und `largePlot`.
7. `districts` – Farthest-Point-Zentren, Downtown = zentralster Block, äußerste Viertel Industrie, zentrumsnahe Geschäft, ein mittleres Park, Rest Wohnen; Voronoi mit 0,92-Bonus für Downtown; Seed-Namen.
8. `buildings` – reserviert zuerst Freiflächen- und Infrastrukturblöcke; platziert Gebäude auf freien Grundstücken nach Viertelprofil, Formen/Typen und skaliert Höhen auf `averageBuildingHeight`; jedes Viertel mit Grundstücken erhält mindestens ein Gebäude.
9. `sites` – materialisiert Freiflächen (Zentralplatz, Parks, Grünflächen) inkl. Fußwege; Infrastruktur-Blöcke (Parkhaus, Tiefgarage, Parkplatz, Versorgung, Betriebshof) und strukturelle Einträge (große Kreuzungen, Verkehrsknoten bis 2 Roundabouts nahe Zentrum, Rampen).
10. `decorations` – Bäume, Büsche, Bänke in Freiflächen/Restgrün mit Abstand zu Straßen, Gebäuden, reservierten Grundstücken und Fußwegen.

**Straßenstile und Kreuzungsgrößen**

18 Stile in `ROAD_STYLE_DEFS`: `main6` (6 Spuren, 21 m), `main4` (4, 14,6 m), `innerRing` (4, 15,2 m), `beltRing` (4, 14 m), `arterialOut` (4, 14,6 m), `sideInner`/`side`/`ring1` (2, 8,0/7,0/8,2 m), `residential` (2, 5,8 m), `industrial` (2, 9,2 m), `outerRing` (2, 9,0 m), `access` (2, 5,0 m), `ramp` (2, 7,0 m), `upperDeck` (2, 7,0 m) sowie die Garagenstile `garageAisle`, `garageUnderground`, `garageRamp`, `garageAccessLane`. Straßenbreite und Lane-Anzahl entsprechen exakt dem Stil; `city.roadStyles.styleByRoadId` ordnet jede Straße einem Stil zu. Kreuzungsradien: `tJunction` 7,5 m, `fourWay` 8,5 m, `roundabout` 13,0 m, `largeIntersection` 13,5 m, `turnIntersection` 11,0 m.

**Viertel (`DISTRICT_TYPES`)**

- `downtown` (Innenstadt): hohe Dichte, große Höhen, Geschäftsgebäude, mehrspurige Achsen, große Kreuzungen.
- `residential` (Wohngebiet): mittlere Dichte, kleine Grundstücke/Gebäude, schmale Straßen.
- `commercial` (Geschäftsviertel): hohe Dichte, größere Gebäude, Parkmöglichkeiten.
- `industrial` (Industriegebiet): große Grundstücke/Hallen, viel Freifläche, Zufahrten/Betriebshöfe/Versorgung.
- `park` (Parkanlagen): keine Gebäude, ganze Blöcke als Grünfläche mit Fußwegen, Bäumen, Bänken.

**Gebäude, Freiflächen, Infrastruktur, Dekoration**

- 8 Gebäudeformen (`rect`, `lshape`, `ushape`, `stepped`, `tower`, `round`, `gable`, `hall`) als `parts` aus Box/Zylinder; 13 Typen mit Labels; leichte Drehung (bis ±3,4°), Fallback auf Grundstücksausrichtung; Setback, Abstand zu Straßen/Kreuzungen, keine Überlappung, Vielfalt ≥ 95 %.
- Infrastruktur-Pflichtarten `parkingGarage`, `undergroundGarage`, `parkingLot`, `utility`, `serviceYard` als ganze reservierte Blöcke mit Footprints; zusätzlich `largeIntersection`, `trafficHub`, `ramp`. Gebäude stehen nie auf reservierten Grundstücken.
- Freiflächen: Parkviertel, Zentralplatz, Zusatzblöcke bis Zielanteil; mindestens ein bebaubarer Block je urbanem Viertel bleibt erhalten; Fußwege nur in Freiflächenblöcken mit Straßenabstand.
- Dekoration: Bäume/Büsche/Bänke als InstancedMesh-taugliche Daten, nicht auf Straßen, Wegen, Gebäuden oder reservierten Grundstücken.

**Aktuelle Generierungsergebnisse (feste Seeds, Node, 19.12.2026)**

| Variante | Signatur | Knoten | Straßen | Spuren | Kreuzungen | Blöcke | Gebäude | Parkplätze | Garagen | Warnungen |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Standard (20261218) | `city-5defeb2a` | 248 | 404 | 3274 | 196 | 169 | 850 | 46 | 2 | 0 |
| `metropolis` (71023) | `city-eaa6db6a` | 317 | 536 | 4404 | 264 | 232 | 950 | 46 | 2 | 0 |
| `gardenCity` (42017) | `city-5a1f84c6` | 176 | 269 | 2138 | 126 | 106 | 520 | 46 | 2 | 0 |
| `industryHub` (90311) | `city-0e92b6a4` | 301 | 506 | 4168 | 248 | 218 | 650 | 46 | 2 | 0 |

Alle vier Netze sind gültig (0 Fehler/0 Warnungen); jede Stadt enthält 46 Parkplätze in 2 Garagen. Weitere Generator-Sweeps (120 Seeds, 300 Parameter-Grenzkombinationen) waren valide. Details zu Generierungszeiten und Kennzahlen in Abschnitt 9. Der `organic-city-viewer` zeichnet InstancedMesh je Viertel mit grober LOD-Hülle ab Distanz `mapSize × 1.45`, gemergte Straßen/Gehwege/Markierungen/Kreuzungen, Infrastruktur, Labels und optional ein Fahrspur-Overlay (`lanes=1`).

### 4.4 Verkehrs-KI und Routing (Phase 4–6)

**Routinggraph, A* und Kostenmodell**

- `RoutingGraph` wird aus Netz/Stadt gebaut: Knoten = Spuren, Kanten = `successor`, `laneChange` und `layerTransition`. Er enthält Einbahn-/Fahrtrichtungsregeln, erlaubte Manöver, Spurtypen, Tempolimits, Straßentypen, Ebenen, räumlichen Index (`lanesWithinRadius`, `findNearestLane`), Erreichbarkeit und spawnbare Spuren. Standardstadt: Netz mit 3274 Spuren und 4986 Verbindungen (inkl. 8 Layer-Verbindungen: 2 freistehende Hochstraßen-Rampen + 6 Garagenverbindungen); der RoutingGraph hat daraus **4890 Kanten** (4538 `successor`, 344 `laneChange`, 8 `layerTransition`) und 974 spawnbare Spuren; Metropole: 4404 Spuren.
- `TrafficRouter`: A* mit Binär-Heap, deterministischer Nachbarschaftsreihenfolge, `heuristicScale = 0.85`, `maxExpansions = 40000`. Routen sind unveränderlich und enthalten `laneIds`, `edges`, `cost`, `distance`, `layers`, `layerTransitions`, `layerChanges`, `laneChanges`, `turns`, `intersections`, `startLayer`, `goalLayer`, `expansions`, `cacheable`.
- Standardkosten: `speedFactor 0.92`; Abbiegen gerade 0,25 s / links 3,2 s / rechts 1,9 s; Spurwechsel 5 s; Ebenenwechsel 8 s; Straßentypfaktoren (`main 0.86`, `side 1.0`, `residential 1.07`, `industrial 1.0`, `access 1.16`, `ramp 1.1`, `parking 1.22`, `underground 1.18`); Spurtypfaktoren (`straight 1.0`, `left/right/combined 1.03`, `entry/exit/ramp 1.06`, `parking 1.2`).
- Erweiterbar pro Anfrage: `costModel`-Overrides, `lanePenalties`, `extraCost(edge)` (nicht cachebar), `forbidLaneChangeFrom`, `allowLaneChanges`, `allowLayerTransitions`. Sperren (`blockRoad`, `blockLane`, `blockIntersection`, `blockLayer`) fließen in Suche, Zielprüfung und Cache-Signatur ein.
- LRU-Cache mit 800 Einträgen; Signatur umfasst Start/Ziel, Sperren, `avoidRoadTypes`, `forbidLaneChangeFrom`, `lanePenalties`, Modellparameter und Ebenenoptionen. Statistik: `cacheHits`, `cacheMisses`, `routesFound`, `routesFailed`, `expansionsTotal`; `clearCache()`, `getCacheSize()`.

**Zielkatalog (`DestinationCatalog`)**

Gewichte: Straßenposition 0.34, Viertel 0.26, Parkhaus 0.11, Tiefgarage 0.08, Parkplatz 0.05, Infrastruktur 0.16. Filter nach Typ, Vierteltyp, Parkart, Infrastrukturart, Garage, Ebene und Status. `pick()` wählt aus erreichbaren Zielen; `pickRoutable()` prüft die Route von der Startspur mit aktuellen Sperren; `pickStartLane()` wählt eine freie, mindestens 14 m lange Startspur mit Mindestabstand 18 m. Sackgassen dienen nur als Parkziele (`park: true`, `deadEnd: true`), nicht erreichbare Spuren (z. B. Ebene ohne Rampe) werden ausgeschlossen. Konkrete Parkplätze sind Infrastrukturziele mit `parkingSpotId`, `garageId`, `kind`, `layer`, `s`, `park: true`; belegte/reservierte Plätze werden übersprungen. Nach Zielerreichung wird geparkt (Standard 3 s), das alte Fahrzeug am Ort entfernt (`vehicleRemoved`) und ein neues Fahrzeug mit neuer ID an einer freien Startspur erzeugt (`vehicleSpawned`, `replacementFor`) – kein Teleport.

**Agenten, Zustände und IDM**

Zustände: `idle`, `driving`, `approachingIntersection`, `waitingAtTrafficLight`, `changingLane`, `turning`, `yielding`, `enteringRamp`, `leavingRamp`, `parking`, `blocked`.

Wichtige Standardparameter (`DEFAULT_AGENT_PARAMS`): Länge 4,6 m, Breite 1,9 m, `maxAccel 2.0 m/s²`, `comfortBrake 2.6 m/s²`, `maxBrake 7.5 m/s²`, `minGap 2.4 m`, `timeHeadway 1.35 s`, `idmDelta 4`, `lateralAccelMax 3.0 m/s²`, `laneChangeDistance 14 m`, `laneChangeMinRemaining 12 m`, `laneChangeCooldown 1.2 s`, `lookaheadBase 12 m`, `stopMargin 0.65 m`, `curveSpeedMargin 0.95`. Simulationsoptionen (`DEFAULT_TRAFFIC_OPTIONS`): `dt 0.05 s`, `parkingDuration 3 s`, `blockedThreshold 4 s`, `blockedRecoverSpeed 1.0 m/s`, `blockedRerouteCooldown 3 s`, `blockedMaxReroutes 3`, `blockedGiveUpTime 20 s`, `deadlockCooldown 5 s`, `routeLoopWindow 30 s`, `rampLeaveTime 1.8 s`, `spawnMinGap 18 m`, `spawnLengthMin 14 m`, `destinationTries 8`, `destinationMinDistance 120 m`, `eventLogLimit 400`.

- **Längsführung:** IDM mit Wunschgeschwindigkeit = Minimum aus Tempolimit, Kurvengrenze (laterale Beschleunigung), Vordermann-Komfortgeschwindigkeit und Haltelinien-/Zielprofil; Bremsen werden geglättet. Bewegung ausschließlich entlang der Lane-Polylinien; Übergänge an Spurwechseln/Knoten werden weich geblendet. Jeder Agent führt u. a. `position` (`x,y,z,heading`), `speed`, `acceleration`, `braking`, `laneId`, `targetLaneId`, `route`, `destination`, `routeIndex`, `state`, `gapToLead`, `leadVehicleId`, `layer`, `laneChange`, `entryPlan`, `waitingFor`, `blockedFlag`/`blockedReason`/`blockedBy`, `tripCount`, `parkingTimer`, `rerouteAttempts`.
- **Spurwechsel:** Die Route kennt die Zielspur. Rechtzeitig vor der Kreuzung wird ein nötiger Wechsel geplant; ein Wechsel startet nur, wenn die laterale Blendstrecke (8–22 m geschwindigkeitsabhängig) plus 1,5 m Reserve vor der Haltelinie verfügbar ist und Lücken auf Zielspur/eigener Spur sowie synchron startende Merges geprüft sind (`_laneChangeClaims`). Cooldown 1,2 s; Wechsel nur auf erlaubten `laneChange`-Kanten; Abschluss erst bei vollem Fortschritt. Verpasste Wechsel führen zu sicherer Umroutung.
- **Kreuzungen:** `IntersectionController` reserviert Konfliktbereiche (interne Spuren), prüft Vorfahrt (Straßenrang, Wartezeit/FIFO, Signale, Schutzart), prüft Platz auf der Ausgangsspur (`hasExitSpace`; sonst `downstreamBlocked` ohne Reservierung) und gibt Reservierungen frei. Agenten halten an der Haltelinie (`lineCenter`), durchlaufen `approachingIntersection`/`yielding`/`turning` und melden `intersectionEntered`/`intersectionExited`. Blockierte Kreuzungen werden nach `occupancyTimeout` gemeldet.
- **Stau, Blockade, Deadlock:** Stehende Fahrzeuge (`blockedThreshold 4 s`, `stuckTime`), Wartegraphen-Zyklen (`detectWaitForCycles`), blockierte Kreuzungen, blockierte Rampen (`stopReason = 'rampBlocked'`), unerreichbare Ziele und Routenschleifen (`detectRouteLoop`, 30-s-Fenster) werden erkannt und klassifiziert (`leaderStopped`, `downstreamBlocked`, `intersection`, `laneChange`/`laneChangeMissed`, `rampBlocked`, `laneEnd`/`deadEnd`, `noRoute`). Gegenmaßnahmen: neue Route mit Strafen für eigene/Blockierer-/Ausgangs-/interne/zuletzt befahrene Spuren (max. 3 Reroutes, Cooldown 3 s), alternative Spur, Warten, Meldungen (`vehicleBlocked`, `reroute`, `blockedRecovered`, `rerouteFailed`). Nach 20 s ohne Lösung wird das Fahrzeug am Ort entfernt und als neues Fahrzeug mit neuer ID neu gestartet (`reason = 'blockedTimeout'`); Deadlock-Zyklen werden nach `deadlockCooldown` mit deterministischem Opfer (`chooseCycleVictim`) per `replace` aufgelöst. Es gibt kein Querfeldein-Ausweichen und keinen Teleport.
- **Rampen und Parken:** Vor Ebenenwechseln prüft der Agent die Einfahrtzone der Zielspur (`requiredCenter`); bei Blockern wartet er rechtzeitig vor dem Spurende/Merge (`stopReason = 'rampBlocked'`, `rampApproach = max(30 m, …)`, Halteabstand 3 m in der Rampen-Einfahrt). Zustände `enteringRamp`/`leavingRamp` (Nachlauf 1,8 s). Beim Parken schwenkt das Fahrzeug visuell in die Bucht (`parkingBay`, `parkingElapsed`), steht auf Parkplatzhöhe und wird nach Abschluss ersetzt.
- **Sicherheitsnetze:** `_applyCollisionSafety` (spurgebundenes Abbremsen/Zurücksetzen bei Überlappung) und `_apply3DCollisionSafety` (Fahrzeugpaare auf Parkhaus-/Rampen-/UG-Spuren bzw. unterschiedlichen Ebenen mit `overlap3D` und realer Fahrzeughöhe) zählen `collisionWarnings`/`safetyClamps` und emittieren `collisionWarning` (`mode: '3d'`). In allen Phase-8-Tests und Benchmarks: 0 Warnungen, 0 Clamps.
- **Signal-Schnittstelle:** Standard ist das aktive `SignalSystem` (`signals: true`); `signals: false` nutzt den Phase-4-Provider (alles grün) für isolierte Tests. `setSignalProvider(provider)` akzeptiert kompatible Provider mit `getState(intersectionId, laneId, time)`, optional `prepare`, `onVehicleWaiting`, `onVehiclePassed`, `reset`.

### 4.5 Ampel- und Kreuzungssteuerung (Phase 5)

- **Controller je Kreuzung:** `SignalSystem.controllers` (Map `intersectionId → IntersectionSignalController`) enthält für jede Kreuzung (auch Kreisverkehre, T-Kreuzungen, große und abknickende Kreuzungen) `roads`, `lanes`, `movements`, `movementById`, `laneMovements`, `signalGroups`, `conflictMatrix`, `phases`, `timing`, `stopPositions` und `heads`. Es gibt keine Fallunterscheidung nach konkreter Kreuzungs-ID.
- **Bewegungserkennung:** Startspuren sind externe Vorgänger externer Zufahrten an internen Kreuzungsspuren. Von jeder internen Startspur werden alle `successor`-Pfade durch interne Spuren bis zur externen Ausfahrt verfolgt (Schleifenverhinderung, Pfadlimit 192). Bewegungen werden als `left`, `right`, `straight`, `uturn` oder `special` klassifiziert; sie tragen `fromLaneId`, `internalLaneIds`, `exitLaneId`, `direction`, `axisAngle`, Priorität, Ebene, `stopPosition`, `laneWidth`, `protectionRole`. Kreisverkehrseinfahrten sind `special`-Bewegungen.
- **Ampelgruppen/Köpfe:** Eine Gruppe je Zufahrtsspur; ein Ampelkopf gehört zu genau dieser Spur und sitzt an `lane.stopPosition` mit Fahrtrichtung, Heading und Spurbreite. Testmap: 21 Köpfe; Standardstadt: 952 Köpfe an 196 Kreuzungen (422 Phasen); Metropole: 1266 Köpfe an 264 Kreuzungen.
- **Konfliktmatrix:** Zwei Bewegungen sind Signalkonflikt, wenn sie nicht von derselben Zufahrtsspur stammen (Alternativbewegungen einer Mischspur), nicht gleichgerichtet sind (Winkel ≤ 25°) und sich ihre internen Spuren geometrisch überschneiden (Abstandsschwelle 2,6 m). Symmetrisch, reflexionsfrei. Zusammenführungen ordnet weiterhin der `IntersectionController` über Reservierungen. Standardstadt: 2270 Bewegungen, 5162 Konfliktpaare.
- **Phasenbildung:** Zufahrtsrichtungen werden modulo π mit 30°-Toleranz gruppiert und nach Straßenrang/Winkel sortiert. Phasen werden auf **Spurebene** gebildet, weil ein Ampelkopf alle Bewegungen seiner Spur gemeinsam steuert: Je Achse werden Spuren mit Nicht-Links-Bewegungen so in Gruppen gefärbt, dass keine zwei Spuren einer Gruppe kollidierende `protected`-Bewegungen haben (gierige Konfliktfrei-Färbung). Mischspur-Linksabbieger fahren in der Durchgangsphase `permissive` mit `yieldTo`-Liste; dedizierte Linksabbiegespuren erhalten eine oder mehrere geschützte Linksabbiegerphasen (`kind: 'left'`). Jede Bewegung ist mindestens einer Phase zugeordnet. Validierung: 0 `protectedConflicts`, 0 `laneStateViolations` in allen Testnetzen und Städten.
- **Stadtstruktur Standard:** 422 Phasen (170 Kreuzungen mit 2, 22 mit 3, 4 mit 4 Phasen), 18 geschützte Linksabbiegerphasen, alle 3 großen Kreuzungen mit Linksabbiegerphase, Kreisverkehre mit 4 Phasen (Umlauf 50,8 s). Testmap `IX_J4`, `IX_JL`, `IX_JT`, `IX_JR`: je 2 Phasen. Vier Stadtkreuzungen mit Mischspuren links+rechts+geradeaus benötigen 3 Durchgangsphasen.
- **Timing (`DEFAULT_SIGNAL_TIMING`):** `green 9.0 s`, `leftGreen 6.0 s`, `yellow 2.5 s`, `clearance 1.2 s`, `offset 0.0 s`. Umlauf = Summe aus Grün + Gelb + Räumzeit je Phase. Konfigurierbar global (`timing`), je Kreuzungstyp (`byType`) und je Kreuzung (`perIntersection`, inkl. Offset).
- **Zustände:** Grünphase: `protected`-Bewegungen grün/`protected`, `permissive` grün/`permissive`, alle anderen rot. Gelbphase: bisher grüne Bewegungen gelb (Schutzart bleibt), andere rot. Räumzeit (All-Rot): alles rot (`protection: null`), Dauer exakt `clearance`. `evaluate(time)` ist eine reine deterministische Zeitfunktion; alle Gruppen einer Kreuzung stammen aus derselben Auswertung (synchron, keine widersprüchlichen Freigaben). Offset verschiebt den lokalen Umlauf.
- **Abfragen:** `SignalSystem`: `getState(intersectionId, laneId, time, context)`, `getInfo(...)` (Zustand, Schutzart, Phase, Restzeit, `yieldTo`), `getMovementInfo`/`getMovementState`, `getPhaseSnapshot(intersectionId, time)`, `getHeadStates(time)`, `countHeadStates`, `getSignalHeads`, `getCycleLength`, `getStats`, `describe`; Controller (`getController(id)`): u. a. `evaluate(time)`, `getAllLaneInfo(time)`, `getLaneInfo`/`getLaneState`, `getMovementInfo`/`getMovementState`, `getPhaseSnapshot(time)`, `describe()`. Unbekannte Kreuzung/Spur liefert grün als Fallback.
- **Integration in die KI:** Der Agent fragt im Kreuzungszweig `controller.getSignalInfo(ixId, laneId, time, { internalLaneId: nextLaneId })` ab; `requestEntry` leitet den Signalkontext aus dem Einfahrplan ab. Rot → `waitingAtTrafficLight` mit Halt an der Haltelinie; Gelb hält, wenn `canStopSafely` (auch bei niedriger Geschwindigkeit), sonst Weiterfahrt; All-Rot gilt immer als Rot. Grün führt nur zur Einfahrt, wenn Ausgangsspur frei ist, keine konkurrierende Reservierung besteht und kein vorrangiger Wartender entgegensteht. Wird eine Ampel vor Überqueren der Haltelinie rot, wird die Reservierung freigegeben. Geschützte Ströme haben vor ungeschützten Abbiegern Vorrang, solange die Fairnesszeit (6 s) nicht überschritten ist; danach gilt wieder Wartezeit/FIFO. Ungeschützte Abbieger erhalten den Zustand `yielding` und `blockedBy` des Gegenverkehrs. Rotlichwartende bauen kein `stuckTime` auf (`stopReason = 'signal'`).
- **Visualisierung:** `buildSignalVisuals(signalSystem)` erzeugt je Kopf Pfosten, Gehäuse, drei Lampen (Rot/Gelb/Grün) und Leuchtmarke, alles über vier `InstancedMesh`-Instanzen (wenige Draw Calls). Jeder Frame liest die logischen Kopfzustände über `getHeadStates(time)`; aktive Lampe, Leuchtmarke und Panel-Zähler stammen aus derselben Quelle. Köpfe sind bewusst überdimensioniert (Lampe 0,4 m, Marke 1,35 m), damit sie in der Vogelperspektive sichtbar bleiben.
- **Grenzen:** Festzeitsteuerung (Hooks werden gezählt, verlängern aber keine Grünzeit); keine adaptiven Phasen/Grünwellen; keine eigenen Pfeilsignale je Bewegung (ein Kopf je Spur, Schutzart bewegungsspezifisch); gierige Färbung liefert nicht immer minimale Phasenzahl; keine Lückenakzeptanz-Prognose; unbekannte Spuren liefern grün; kein Fußgänger-/Rad-/Schienenverkehr.

### 4.6 Ebenen, Parkhaus und Tiefgarage (Phase 6)

**Globales Ebenensystem**

| Ebene | Bedeutung | Standardhöhe (`layerElevation`) |
| --- | --- | ---: |
| `-2` | optionales 2. UG | -8 m |
| `-1` | UG / Tiefgarage | -4 m |
| `0` | Erdgeschoss / Straßenniveau | 0 m |
| `1` | 1. OG / obere Straßen | +5 m |
| `2+` | weitere OG | +10 m (fortsetzbar) |

Jede Entität trägt genau eine Ebene: `road.layer`, `lane.layer`, `intersection.layer`, `building.layer = 0`, `spot.layer`, `agent.layer`; Rampen tragen die Ebene ihrer Spur plus `fromLayer`/`toLayer` in Rampen-/Kollisionsdaten, Kollisionsbereiche `area.layer` plus `minY`/`maxY`. Der Parkhausgenerator nutzt standardmäßig `floorHeight 5.0` und `undergroundHeight 4.0`, sodass UG/EG/OG zu den globalen Höhen passen; eigene `levelHeights` sind pro Aufruf möglich (die globale `layerElevation` bleibt fest). `Lane` speichert `startY`/`endY`, `elevationAt(s)`, `rise`, `slope`; `lane-geometry.js` liefert `y` in Sampling/Projektion und interpoliert y bei Spurwechseln/Übergängen.

**Parkhaus- und Tiefgaragengenerator (`parking-garage-generator.js`)**

- Exporte: `GARAGE_DEFAULTS` (`PARKING_GARAGE_DEFAULTS`), `generateParkingGarage(network, options)`, `generateUndergroundGarage(network, options)`. Reines City-Modul, Importe nur `../map/*`.
- Parameter: `id`, `name`, `kind`, `levels` (zusammenhängend, z. B. `[-2,-1,0,1,2]`), `width`, `depth`, `parkingSpaces`, `rampCount` (mindestens ein Paar je Ebenenübergang; zu wenige werden erhöht und als Warnung dokumentiert), `entranceCount`/`exitCount` (1–3), `laneWidth`, `speedLimit`, `floorHeight`, `undergroundHeight`, `levelHeights`/`elevations`, `rampMaxSlope`, `approach`, `connectorLength`, `bayLength`, `bayWidth`, `bayDepth`, `spotSpacing`, `bayMargin`, `anchor` oder `origin`/`direction`/`angle`.
- Layout: rechteckige Einbahn-Aisle-Schleife je Ebene (4 Kanten E0–E3), Parkplatzreihen außen, gleichmäßige Verteilung über die Ebenen (Kapazitätsgrenze mit Warnung). Standardstadt: Parkhaus `parking-garage-1` mit Ebenen `[-1, 0, 1]`, 36 Plätzen (12 je Ebene), 12 Schleifenspuren plus 4 Innenrampen und Ein-/Ausfahrt; Tiefgarage `underground-garage-1` mit Ebene `[-1]`, 10 Plätzen, eigener Ein- und Ausfahrtsrampe. Eine Ebenenmenge ohne Erdgeschoss mit positiven Ebenen wird abgelehnt (reine Untergeschossmengen wie `[-2,-1]` sind zulässig).
- Ebenenübergänge: je Übergang ein Paar getrennter Einbahnrampen (aufwärts auf unterer Ebene, abwärts auf oberer Ebene) mit Bezier-Bogen; seitlicher Versatz 0,45 × Spurbreite (aufwärts) bzw. 2,05 × Spurbreite (abwärts), Mittenabstand ca. 3,6 m bei 3 m Spurbreite; Steigung über `fitRampCurve` auf `rampMaxSlope 0.14` begrenzt. Tiefgaragen-Zugangsrampen verbinden Ebene 0 und oberste UG-Ebene (Steigung ca. 0,135 ≤ 0,16).
- Parkplatzfelder: `id` (`pk-<garage>-L<layer>-spot-NN`), `garageId`, `garageKind`, `level`, `levelLabel`, `layer`, `x/z/y`, `laneId`, `lanePoint`, `s`, `bayOffset`, `angle`/`heading`, `width`/`length`/`size`, `status`, `reservedBy`/`occupiedBy`.
- Anbindung: Mit `anchor: { nodeId, roadId }` wird eine Connector-Straße (`pk-<id>-connector`, Ebene 0, gleiche Spurzahl/Breite/Typ wie die Ankerstraße) vom Terminalknoten zum Vorplatz gebaut; Einfahrts-/Ausfahrtsstraßen verbinden Connector und Schleife. Ohne Anker wird freistehend an `origin`/`direction` gebaut.
- Strukturen/Kollision: Slabs je Ebene (`parkingLevel`, `floorY`/`ceilingY`/`footprint`/`lighting`), Wände (`collisionAreas`, `kind: 'wall'`), Dach (`garageRoof`) bzw. Abdeckung (`undergroundCap`), Rampenstrukturen (`kind: 'ramp'` mit 3D-Punkten), Rampen-Kollisionsbereiche und Parkplatzmetadaten (`parking`, `parkingGarages`, `parkingSpots`, `parkingRamps`, `parkingCollisionAreas`, `parkingStructures`, in `toJSON()` als `parking`).
- Beleuchtung je Ebene: Untergeschoss `underground: true`, `ambient 0.62`, kühles Licht, 4 Leuchtkörper; EG/OG `underground: false`, `ambient 0.9`, warme Leuchtkörper.
- Integration in der Standardstadt: 2 Garagen, 46 Parkplätze (36 + 10), 3 Garagenrampen, 8 Ebenenverbindungen (2 freistehende Hochstraßen-Rampen + 6 Garagenverbindungen), `features.layers = [-1, 0, 1]`, Validierung 0/0. Aktuell für die Standardstadt (Seed 20261218): 3274 Spuren, 4986 Netzverbindungen und **4890 RoutingGraph-Kanten** (4538 `successor`, 344 `laneChange`, 8 `layerTransition`).

**ParkingManager (`parking-manager.js`)**

- Verwaltet Spots aus Stadt/Netzwerk; doppelte IDs werfen einen Fehler. Status: `free`, `reserved`, `occupied`; `reservedBy`/`occupiedBy`.
- Methoden: `addSpot`, `getSpot`, `getSpots({garageId, layer, level, kind, status})`, `getFreeSpots`, `isFree`, `isReservedBy`, `getSpotForVehicle`, `reserve(spotId, vehicleId, time)` (exklusiv; gleiches Fahrzeug idempotent; andere erhalten `reason: 'reserved'|'occupied'`), `occupy`, `release`, `releaseByVehicle`, `reserveNear(vehicleId, from, filters, time)`, `getStats()` (gesamt/frei/reserviert/belegt je Garage, Ebene und Garage+Ebene), `toJSON()`.
- Ein Fahrzeug besitzt höchstens einen Platz: `reserve`/`occupy` geben einen früheren Platz desselben Fahrzeugs zuerst frei (kein verwaister `occupied`-Status beim Umzielen).
- Integration in `TrafficSimulation`: Reservierung bei Spawn/Zielwechsel, Belegung bei `_startParking` (`parkingManeuvers`), Freigabe bei Zielwechsel, Entfernen, Recycling und Abschluss. Ein laufendes Parkmanöver lehnt `assignDestination` mit `parkingInProgress` ab und behält den Platz. `tripsCompleted` zählt eine Parkfahrt erst beim Abschluss des Parkmanövers genau einmal; `parkingCompleted` wird für konkrete und generische Parkziele (`spotId: null`) emittiert. Events: `parkingSpotReserved`, `parkingSpotReleased`, `parkingStarted`, `parkingCompleted`; `parkingRejected` zählt abgelehnte Doppelreservierungen. Nicht verfügbare Ziele erzeugen `spotUnavailable`/`parkingRejected`.

**3D-Position, Kollisionen, Rendering und Kamera**

- Agenten führen `position.y` kontinuierlich mit; Rampen steigen/fallen linear mit der Bogenlänge, an `layerTransition`-Kanten stimmen End-/Start-Höhe überein (Validator). Beim Parken schwenkt das Fahrzeug seitlich in die Bucht und richtet sich an der Buchtausrichtung aus; `describe()` enthält `position.y`/`elevation`. Geschwindigkeiten: Parkhaus 20 km/h, Tiefgarage/Zugangsrampen 15 km/h plus Kurvengrenze. Engstellen/Zusammenführungen nutzen deterministische Vorfahrt (`mergeBlockers`, `_junctionBlockers` an Parkhaus-Ecken).
- 3D-Sicherung: `_apply3DCollisionSafety` prüft Fahrzeugpaare im Parkhaus-/Rampen-/UG-Bereich bzw. auf unterschiedlichen Ebenen mit `overlap3D` (Kreisradius 1,05 m, Höhe 1,5 m). Normale oberirdische Kreuzungen nutzen weiterhin Kreuzungskontroller und spurgebundene Abstandssicherung.
- `traffic-camera.js` (reine Logik): `layerRelation`, `layerVisualPolicy` (oberhalb unsichtbar/Opacity 0; aktuell sichtbar/1; darunter sichtbar/0,32 gedimmt), `layerSceneState`, `resolveActiveLayer` (Auto = Fokusfahrzeug, Manuell = gewählte Ebene), `layerSceneLighting` (UG dunkel, `cutaway: true`, kühles Licht, Fixtures; EG/OG Tageslicht), `cameraTargetForLayer`, `stepCameraView` (exponentiell gedämpft, sprungfrei, zählt Ebenenwechsel), `pickFocusAgent`, `describeLayerState`.
- Viewer: Spuren je Ebene mit `startY/endY` (geneigte Rampen); Parkhausstrukturen transparent; Parkbuchten als Marker (grün frei, gelb reserviert, rot belegt), aktualisiert aus dem ParkingManager; Leuchtkörper nur im UG. Obere Ebenen `visible = false`, aktive voll, untere gedimmt; im UG Boden nahezu transparent, Gebäude stark transparent (Schnittansicht), dunkle Clear-Color/Fog/Hemisphärenlicht. Fahrzeuge nutzen `position.y` und werden auf ausgeblendeten oberen Ebenen versteckt. UI „Ebene & Kamera“: aktive Ebene/Höhe, Buttons Auto/-2/-1/EG/1/2, Sichtbarkeitszeile, Checkbox Kamera folgt Fokusfahrzeug, Fokus wechseln, Parkplatzstatistik, Kamera-Ebenenwechsel. Query-Parameter: `layer=auto|-2..2`, `follow=0/1`, `focus=<vehicleId>`.
- **Grenzen:** Parkmanöver ist ein visueller seitlicher Schwenk in die Bucht (kein separater rückwärts befahrener Buchtpfad, kein Rangieren, keine orientierte Karosserie-Kollision gegen Wände/Buchtgrenzen); 3D-Sicherung prüft Fahrzeugvolumina, nicht Wände als orientierte Körper. Standardstadt nutzt nur Ebenen -1/0/1; -2 und 2+ sind im Generator/Tests abgedeckt. Auf-/Abspuren sind getrennte Einbahnspuren (keine Begegnung auf einer engen gemeinsamen Gegenverkehrsspur). Keine Schranken, Torsteuerung, Höhenbegrenzungen, Gebühren, Aufzüge oder Parkleitsystem. Beleuchtung ist eine Kombination aus dunklem Hintergrund/Fog, reduziertem Licht, transparenten Gebäuden und `MeshBasicMaterial`-Leuchtflächen (keine physikalischen Lichtquellen/Schatten).

### 4.7 Debug, Diagnose, Deadlock-Analyse und Performance (Phase 7)

**Debug-System und Viewer**

- `DEBUG_OVERLAYS` (6 einzeln schaltbare Ebenen): `roads` (Verlauf, Typ, Spuranzahl, Fahrtrichtung), `lanes` (Lane-ID, Richtung, Typ, Vorgänger, Nachfolger, Ebene), `intersections` (Bereiche, Abbiegebewegungen, Konfliktpunkte, Haltepositionen), `traffic` (Route, Ziel, Spur, Zustand, Geschwindigkeit, Blockierung), `signals` (Phase, Spuren, freigegebene Bewegungen, Konfliktbewegungen inkl. Schutzart/Zähler), `parking` (Ebenen, Rampenverbindungen, Parkplätze, Belegung, Fahrzeugpositionen).
- `DebugSystem`: Master-Toggle, Layer-Schalter, Ebenenfilter (`alle`, `-2…2+`), Fokus (Art + ID), Auswahl aus Snapshot, `reuseStatic`-Cache. `buildDebugSnapshot(sim, options)` liefert JSON-fähige Daten inkl. Straßen/Spuren/Kreuzungen/Fahrzeugen/Ampeln/Parkhäusern, Diagnose-/Deadlock-Zusammenfassung und Auswahldetails.
- Bedienung im Viewer: Master-Toggle, sechs Checkboxen, Ebenenfilter, Fokus-Eingabe und Klick-Picking (Fahrzeug, Kreuzung, Parkplatz, Spur). URL-Parameter: `debug=1`, `debugLayers=…`, `debugLayer=…`, `debugFocus=kind:id`, `vehicles=…`. Auswahl-/Diagnoseinfos erscheinen im Panel (`DEBUG:`, `AUSWAHL`) und über die Viewer-API.
- `src/tools/traffic-debug-overlay.js` (`DebugOverlayRenderer`) zeichnet Linien, Punkte, Labels und Markierungen für alle sechs Overlays mit statischem Cache und Label-LOD. Drosselung: Snapshots alle 400 ms (bei Änderungen sofort), statische Layer einmal, Ampeln alle 100 ms, Parkplatzfarben alle 250 ms.
- Fahrzeug-Rendering: Frustum-Culling, Distanz-LOD (nah/mittel/fern/ausgeblendet), gepackte Instanzen, Farb-Cache; `ViewerPerformanceMonitor` erfasst FPS, Frame-Zeiten, Draw Calls, sichtbare Fahrzeuge, LOD-Verteilung und CPU/Speicher.

**Automatische Diagnose (`diagnostics.js`)**

`runDiagnostics(sim, options)` prüft Netz, Simulation und Parkverwaltung. Jeder Befund enthält Code, Schweregrad, Meldung und Bezüge (Fahrzeug, Lane, Road, Node/Kreuzung, Parkhaus/Platz, Position, Ebene, Ursache, Details). Die 10 Pflichtcodes (`DIAGNOSTIC_CODES`):

`INVALID_LANE_CONNECTION` (ungültige Spurverbindungen inkl. Geometrie/Endpunkte), `UNREACHABLE_ROAD`, `INVALID_ONE_WAY`, `VEHICLE_OFF_NETWORK` (lateraler Abstand gegen die **Polylinie** der Spur), `VEHICLE_WITHOUT_ROUTE`, `VEHICLE_PERMANENTLY_BLOCKED`, `INTERSECTION_BLOCKADE` (überlange stehende Reservierung/Rückstau mit Fortschrittsprüfung), `RAMP_BLOCKADE`, `INVALID_LAYER_ASSIGNMENT`, `INVALID_PARKING_RESERVATION`. Die Netzvalidierung wird an `sim.validation` gecacht; `VALIDATOR_TO_DIAGNOSTIC` bildet alle 18 Validator-Codes explizit ab, unbekannte künftige Codes werden per Schlüsselwort/Fallback gemeldet (nie verworfen). Gesunde Simulationen liefern 0 Fehler/0 Warnungen.

**Deadlock-Analyse (`deadlock-analysis.js`)**

`analyzeTrafficDeadlocks(sim)` unterscheidet echte Deadlocks von normalem Warten:

- **Echt (`DEADLOCK_KINDS`):** `waitCycle` (gegenseitige Blockade nur bei tatsächlichem Stillstand), `routeLoop` (wiederkehrende Spur im Zeitfenster), `unreachableWait` (gesetztes, aber unerreichbares Ziel; Fahrzeuge ohne Ziel zählen nicht), `rampBlock` (Rampenblockade über Blocker-/Nachfolgerspuren), `intersectionBacklog` (Kreuzung mit Dauerstau nur bei ausbleibendem Fortschritt), `persistentBlock` (dauerhaft blockiert ohne spezifischere Ursache; `blockedFlag` nötig, außer überlange Ampelwartezeit ≥ 90 s).
- **Normales Warten (`normalWaiting`):** `signal`, `queue`, `yield`, `downstreamBlocked`, `rampQueue`, `laneChangeMissed`, `parking`, `cycleNotStalled`. Rot/Gelb-Wartende und normale Schlangen sind keine Deadlocks.
- Die Simulation aktualisiert die Expertenanalyse standardmäßig alle 2 s nach dem Recycling (`analysisInterval`, 0 = aus) und stellt sie über `getDeadlockAnalysis()`, `getDiagnostics()`, `getExpertAnalysis()` und die Viewer-API bereit.
- Hilfsfunktionen in `deadlock.js`: `detectWaitForCycles`, `detectRouteLoop`, `chooseCycleVictim` (deterministisch), `classifyBlockage`, `recentLaneSet`.

**Performance-Analyse und Benchmarks**

- `PerformanceProfiler` erfasst je Simulationsschritt Avg/p50/p95/p99/Max, Schritte/s, FPS-Äquivalent, Routing (Anfragen, Cache-Trefferquote, Expansionen, Avg/Max/Total, ms pro Simulationssekunde), Kollisionsprüfungen/s und pro Simulationssekunde, aktive/recycelte Fahrzeuge, Spielstatistiken, Heap/RSS und Prozess-CPU. `formatPerformanceReport` erstellt Textberichte.
- `RuhrCity/src/tools/benchmark.js`: Szenarien `small` (Seed 101, 900 m), `medium` (202, 1700 m), `large` (303, 2600 m), `highDensity` (404, 1900 m, 2800 Gebäude, Ø 65 m), `manyIntersections` (505, 2300 m, 10+46 Achsen), `multiLevel` (606, 1400 m, hoher Infrastrukturanteil). Lasten 50/100/250/500, Standard `dt = 0,05 s`; CLI `--scenario=all|small|…`, `--loads=…`, `--seconds=…`, `--dt=…`, `--json=…`.
- Umgesetzte Optimierungen: Sekundärindizes in `RoadNetworkManager`/`LaneManager`, schnellere Validierung (BFS-Zeiger, `lanesByRoad`, `outgoingByLane`), Kantenkosten-Cache je Kostenmodell (WeakMap), gecachte Modellsignatur, zusätzliche Graphkantenfelder, 3D-Vorprüfung mit Kreis/Höhe vor `overlap3D`, deterministische Vorfahrt an Parkhaus-Ecken, Snapshot-Drosselung, Overlay-/Label-/Ampel-/Parkplatz-Caches, Fahrzeug-LOD/Frustum-Culling, Wiederverwendung statischer Debug-Arrays, begrenzte Ereignisliste. Gemessene Generierungsbeschleunigung in Phase 7: `manyIntersections` 2735 → 414 ms, `large` 2231 → 528 ms; Validierung ~8× schneller.

### 4.8 Map-Manager, Map-Auswahl und sauberer Kartenwechsel (Phase 8)

**Karten und Auswahlmodell (`src/maps/map-manager.js`)**

- `MAP_KINDS = { LEGACY: 'legacy', ORGANIC: 'organic' }`. `LEGACY_MAP` (`legacy-grid`, Name „Legacy-Grid (Ruhr City)“, 302 × 302 m, 38-m-Raster, Seed 0) und organische Karten mit den Varianten `standard`, `metropolis`, `gardenCity`, `industryHub` sowie `custom` („Benutzerdefiniert“).
- `resolveMapSelection(input)` normalisiert und friert eine Auswahl ein (`{ kind, mapId, name, variant, mapSize, sizeLabel, seed, params }`); Legacy liefert `variant/params/seed = null`. `updateMapSelection(selection, patch)` übernimmt Overrides; `isOrganicPresetParams(variantKey, params)` vergleicht die 9 Generierungsparameter ohne Seed; `resolveOrganicFormSelection({ variant, params })` ist die gemeinsame Formularauswertung für Startmenü und Viewer: reine Seed-Änderungen behalten das Preset, jede andere Parameterabweichung oder `variant: 'custom'` ergibt `custom`.
- **URL-Sync:** `parseMapSelection(search, { defaultKind })`, `applyMapSelectionToParams`, `applyMapSelectionToUrl`, `selectionToSearch`, `buildMapLaunchUrl(selection, extras, base = 'traffic-sim.html')`, `buildMenuReturnUrl(locationHref)`. Standardparameter werden kurz serialisiert, abweichende organische Parameter vollständig; URL-Parameter: `map`, `variant`, `seed`, `mapSize`, `roadDensity`, `districtCount`, `buildingCount`, `averageBuildingHeight`, `mainRoads`, `sideRoads`, `openSpaceShare`, `infrastructureShare`. Der Verkehrs-Viewer ergänzt `vehicles`, `paused`, `speed`, `layer`, `follow`, `focus`, `debug`, `debugLayers`, `debugLayer`, `debugFocus`.
- **Vorschau:** `buildLegacyPreview()` liefert 20 Rasterlinien, 64 Knoten/Kreuzungen, Signatur `legacy-302-38`, Notiz zur Vorschau; `buildOrganicPreviewFromCity(city, selection)` erzeugt Straßen, Ebenen, Parkhäuser aus der echten generierten Stadt; `getMapPreview(selection, options)` cached bis zu 6 Vorschauen (`getMapPreviewCacheSize`, `clearMapPreviewCache`). `map-preview.js` zeichnet sie in ein 2D-Canvas.
- **Startmenü (`map-menu-ui.js`):** Standard ist Legacy (bzw. URL-Auswahl); Klick auf „Organische Großstadt“ nutzt die letzte organische Auswahl oder `metropolis`. Steuerelemente: zwei Karten-Buttons, Variantenselect inkl. „Benutzerdefiniert“, Seed (0…4294967295), Kartengröße (700…4000 m), 8 Generierungsparameter, Zusammenfassung, Statustext, Fehlerbox, Vorschau-Canvas. Start-Button: „SPIEL STARTEN“ (Legacy inline) bzw. „ORGANISCHE STADT STARTEN“ (öffnet `traffic-sim.html` mit Auswahl); Pause-Menü-Button `#pmMap` „KARTE WECHSELN“ pausiert/stoppt laufende Legacy-Ressourcen und kehrt über `?mapMenu=1` zurück. API: `window.__RUHR_MAP__` / `ctx.mapMenu` mit `getSelection`, `getPreview`, `setSelection`, `refreshPreview`, `launch`, `returnToMenu`, `handleStart`, `refreshStartLabel`, `markReady`.
- **Verkehrs-Viewer:** `parseMapSelection(location.search, { defaultKind: 'organic' })`; ohne URL-Parameter startet die Metropole (71023). Der Kartenbereich im Panel bietet Vorschau, Variantenselect, Seed, Größe, 8 Parameter und Button „Karte laden“ (nutzt `resolveOrganicFormSelection`), „Neu starten“ erzeugt die Stadt mit neuem Seed neu, Link „Zum Startmenü“; `window.__RUHR_MAP__` wird auch hier bereitgestellt. Kartenwechsel laufen über `createMapSession()` und bauen Stadt, Simulation, Graph, Ampelsystem, ParkingManager, Vorschau, URL, Debug und Zähler vollständig neu auf.
- **Sauberer Kartenwechsel (`createMapSession`):** `registerReset(name, fn)` registriert eindeutige Hooks; `switchTo(input, loader, { initial })` ruft bei nicht-initialem Wechsel **zuerst alle Reset-Hooks** in Registrierungsreihenfolge auf (`vehicles`, `graph`/`world`, `signals`, `debug`, `camera` im Viewer) und protokolliert `{ name, ok, error }`. Schlägt ein Hook fehl, wird der Wechsel mit `Map-Wechsel abgebrochen: Reset fehlgeschlagen (…)` abgebrochen und der Loader nicht ausgeführt. Erst danach läuft `loader(next, context)`, `generation` und `switchCount` werden erhöht. Session-API: `getSelection`, `getGeneration`, `getSwitchCount`, `getLastResetLog`, `getResetNames`. Invarianten nach Wechsel: keine alten Fahrzeuge, kein alter Graph, keine alten Ampelzustände/Parkreservierungen, Debug-Fokus und alter Spur-Fokus verworfen, Layer/Kamera auf neuer Karte (Layer 0/Auto), URL/Controls/Vorschau/Snapshot konsistent.
- **Einordnung:** Die organische Karte bleibt ein vollständiger Verkehrs-Viewer (Karte, Ebenen, Kamera, Debug, Parkhäuser, Tiefgarage, Verkehrs-KI) und kein Third-Person-Spielmodus; der Legacy-Pfad bleibt inline spielbar. `createMapSession` und der Map-Manager liegen außerhalb von `src/game/`, daher bleibt die Zahl von 32 Spielmodulen unverändert.

## 5. Wichtige Klassen, Module und Schnittstellen

### 5.1 Netzwerk- und Stadt-Schnittstellen

| Modul / Klasse | Wichtigste Schnittstelle | Rolle / Verbraucher |
| --- | --- | --- |
| `RoadNetworkManager` | `addNode`, `addRoad`, `connectRoad`, `addIntersection`, `removeIntersection`, `removeRoad`, `addConnection`, `addLayerConnection`, `removeConnection`, `removeLane`, Getter (`getNode`, `getRoad`, `getLane`, `getConnection`, `getIntersection`, `getAll…`), `getConnectedRoads`, `getIntersectionAtNode`, `getOutgoingConnections`, `getIncomingConnections`, `getStats`, `toJSON`, `validate` | Einziger Besitzer des Netzes; von Generator, Validator, Kollisionsdaten, Routinggraph, SignalSystem, Viewer und Tests genutzt. |
| `LaneManager` | `buildRoadLanes(road)`, `removeRoadLanes(roadId)`, `refreshRoadLaneGeometry(road)`, `syncLaneChanges(roadId)`, `getLanesForRoad(roadId)`, `getIncomingLanes`/`getOutgoingLanes`, `canTravelRoad(roadId, direction)`, `canEnterLane(laneId, direction)`, `canChangeLane(fromLaneId, toLaneId, options)`, `getLaneChangeTargets(laneId, options)`, `findPath(startLaneId, goalLaneId, options)`, `samplePoint(laneId, s)` | Wird vom `RoadNetworkManager` gehalten; erzeugt Spuren, Spurwechsel und interne Erreichbarkeitsprüfungen. |
| `IntersectionManager` + Templates | `addIntersection(nodeId, type, options)`, `removeIntersection(nodeId)`; Template-Funktionen (u. a. `chooseManeuvers`, `chooseOutgoingLaneIndex`) | Erzeugt/ändert Kreuzungen über `RoadNetworkManager`; Templates sind reine Funktionen. |
| `validateNetwork(networkOrSnapshot)` | liefert `{ valid, errors, warnings, stats }`; `formatValidationReport`, `VALIDATION_CODES` | Generator (Schritt 5), Diagnose, Tests, `RoadNetworkManager.validate`. |
| `NetworkCollisionData` / `buildCollisionData` | `getLayers`, `getLane`, `getLanesOnLayer`, `queryLanesAt`, `queryLanesAt3D`, `getLaneElevationAt`, `sampleLanePosition`, `findIntersectionAt`, `getLayerTransitions`, `canUseLane`, `getCollisionAreas`, `getAreasOnLayer`, `findAreaAt`, `overlap3D`, `toJSON` | Traffic-Sicherheitsnetz, Parkhaus-/Rampenprüfungen, Tests; unabhängig von Three.js. |
| `ramp-system.js` | `RAMP_LIMITS`, `createBezierPath`, `fitRampCurve`, `setRampElevation`, `rampMetrics`, `validateRampSystem`, `rampGeometry3D` | Parkhausgenerator, Stadtgenerator, Tests. |
| `generateCity(input)` | liefert `{ id, name, description, variant, params, layout, network, validation, roadStyles, intersections, layers, rampSites, parkingGarages, parkingSpots, parkingRamps, parkingStructures, parkingCollisionAreas, blocks, districts, plots, buildings, openSpaces, infrastructure, paths, decorations, features, stats, warnings, generationSteps, signature }` | Zentraler Einstieg für Stadt, Viewer, Map-Manager, Benchmarks, Tests. |
| `city-parameters.js` | `DEFAULT_CITY_PARAMETERS`, `CITY_PARAMETER_LIMITS`, `CITY_VARIANTS`, `CITY_VARIANT_LIST`, `normalizeCityParameters`, `resolveCityParameters`, `describeCityParameters`, `deriveSeed` | Map-Manager, Generator, UI, Tests. |
| `computeCitySignature(city)` / `describeCity(city)` | deterministische, gerundete Signatur (`city-…`) / Kurzbeschreibung | Reproduzierbarkeit Node = Browser; Browser-Smoke, Tests, Vorschau-Cache-Key. |
| `generateParkingGarage(network, options)` / `generateUndergroundGarage(network, options)` | verändert das Netz additiv (Knoten, Straßen, Spuren, Parkplätze, Strukturen/Kollisionen) und liefert eine Garagenbeschreibung | Stadtgenerator (Access-Stubs), Tests. |

### 5.2 Verkehrs-Schnittstellen

| Modul / Klasse | Wichtigste Schnittstelle | Rolle / Verbraucher |
| --- | --- | --- |
| `RoutingGraph` (`createRoutingGraph(network, options)`) | Kanten (`getEdges`, `getEdge`), `DEFAULT_COST_MODEL`, `lanesWithinRadius(point, radius, options)`, `findNearestLane(point, options)`, `getLaneInfo`, `getLaneEnd`, `isReachable`, `isSpawnable`, `getSpawnableLaneIds`, `getReachableLaneIds`, `laneLength`, `laneSpeedMps`, `roadType`, `roadPriority`, `getStats` | Router, Simulation, DestinationCatalog, SignalSystem, Diagnose. |
| `TrafficRouter` (`createTrafficRouter(graph, options)`) | `findRoute(startLaneId, goalLaneId, options)`, `findRouteTo(startLaneId, destination, options)` (erwartet `destination.laneId`), `computeEdgeCost`, `clearCache`, `getCacheSize`, `getStats`, `remainingRouteSignature` | Simulation (Zielrouting, Reroutes), Tests. |
| `DestinationCatalog` (`createDestinationCatalog(options)`) | Konstruktor `{ network, graph, city, options }` (baut Quellen intern über `_buildLanes`, `_buildDistricts`, `_buildInfrastructure`, `_buildParkingSpots` auf), `pick(rng, filters)`, `pickRoutable(rng, options)`, `pickStartLane(rng, filters)`, Filter, `getStats` | Simulation für Ziel-/Startspurwahl. |
| `TrafficAgent` (`createTrafficAgent(def)`) | IDM-Funktionen `idmAcceleration`, `idmComfortSpeed`, `idmComfortGap`; Agentenzustand und `describe()` | Wird von `TrafficSimulation` erzeugt und schrittweise aktualisiert. |
| `TrafficSimulation` (`createTrafficSimulation(input, options)`) | Konstruktor `(cityOrNetwork, { seed, initialVehicles, signals, signalTiming, signalOptions, dt, … })`; `step(dt)`, `advance(seconds, dt)`, `run(seconds, options)`; `spawnVehicle(def)`, `populate(count, def)`, `setAgentCount(count)`, `getVehicle(id)`, `getVehicles()`, `getEvents(filter)`, `clearEvents()`; `assignDestination(agent, destination, options)`; `blockRoad`, `unblockRoad`, `blockLane`, `unblockLane`, `blockIntersection`, `unblockIntersection`, `blockLayer`, `unblockLayer`, `clearBlocks`, `setLanePenalty`, `clearLanePenalties`; `setSignalProvider(provider)`; `hasExitSpace`, `analyzeDeadlocks`, `runDiagnostics`, `getDeadlockAnalysis`, `getDiagnostics`, `getExpertAnalysis`, `getSummary`, `getStats()` | Zentrale Simulation; von Viewern, Benchmarks, Debug-/Diagnose-/Deadlock-Modulen und Tests genutzt. |
| `IntersectionController` | `setSignalProvider`, `getSignalState`/`getSignalInfo`, `requestEntry`, `markInside`, `release`, `hasReservation`/`getReservation`, `getWaiter`, `getConflictingReservations`, `getBlockingVehicles`, `prune`, `drainEvents`, `reset`, `getStats`, `getIntersectionRecord`, `plansConflict` | Wird von `TrafficSimulation` je Kreuzung gehalten; Signalkontext aus Einfahrplan. |
| `TrafficSignalProvider` / `StaticSignalProvider` | Provider: `getState(intersectionId, laneId, time)`, `prepare`, `onVehicleWaiting`, `onVehiclePassed`, `reset`, `describe`; `StaticSignalProvider`: `setState(intersectionId, laneId, state)`, `clear(intersectionId)`, `getState`, `describe` | Phase-4-Schnittstelle; Standard grün, statische Overrides für Tests. |
| `SignalSystem` (`createSignalSystem(network, graph, options)`) | `controllers`, `getController(id)`/`getSignalControllers()`, `getState`, `getInfo`, `getMovementInfo`, `getMovementState`, `getPhaseSnapshot(intersectionId, time)`, `getHeadStates(time)`, `countHeadStates`, `getSignalHeads`, `getCycleLength`, `getStats`, `describe`, `prepare`/`onVehicleWaiting`/`onVehiclePassed`/`reset`; Controller bieten u. a. `evaluate(time)`, `getAllLaneInfo(time)`, `getLaneInfo`/`getLaneState`, `describe()` | Standard-Provider der Simulation; Visualisierung, Tests, Diagnose. |
| `ParkingManager` (`createParkingManager(input)`) | siehe Abschnitt 4.6: `reserve`, `occupy`, `release`, `releaseByVehicle`, `reserveNear`, `getSpot`, `getSpots`, `getFreeSpots`, `getStats`, `toJSON` | Wird von `TrafficSimulation` und Viewer-Panel (Parkplatzmarker) genutzt. |
| `DebugSystem` (`createDebugSystem(options)`) | Felder `enabled`, `layers`, `layerFilter`, `focus`; Methoden `setEnabled`/`isEnabled`/`toggle`, `enableAll`, `disableAllLayers`, `setLayer`/`toggleLayer`/`isLayerEnabled`/`getActiveLayers`, `setLayerFilter`/`getLayerFilter`, `setFocus`/`setFocusVehicle`/`setFocusLane`/`setFocusRoad`/`setFocusIntersection`/`setFocusSignal`/`setFocusGarage`/`clearFocus`, `configure`, `state`, `snapshot(sim, options)`; freie Exporte `describeOverlay(id)`, `buildDebugSnapshot` | Viewer-Debug-Panel, Overlay-Renderer, API, Tests. |
| `diagnostics.js` | `runNetworkDiagnostics`, `runDiagnostics`, `formatDiagnosticsReport`, `DIAGNOSTIC_CODES`, `DIAGNOSTIC_CATEGORIES`, `VALIDATOR_TO_DIAGNOSTIC` | Simulation (`runDiagnostics`), Viewer, Benchmarks, Tests. |
| `deadlock-analysis.js` | `analyzeTrafficDeadlocks`, `formatDeadlockReport`, `DEADLOCK_KINDS` | Simulation (`analyzeDeadlocks`), Viewer, Benchmarks, Tests. |
| `performance.js` | `PerformanceProfiler` (`recordStep(stepMs, sim)`, `summary(sim, extra)`, `reset()`), `ViewerPerformanceMonitor` (`frame(timestamp, info)`, `summary()`, `reset()`), `formatPerformanceReport` | Benchmark, Simulation-Timing, Viewer-Monitor. |
| `traffic-camera.js` | siehe Abschnitt 4.6; reine Ebenen-/Kamera-Funktionen | `traffic-viewer.js` für Ebenenwechsel, Sichtbarkeit, Beleuchtung, Kamera, Tests. |

**Tatsächlich emittierte Event-Typen der Simulation:** `vehicleSpawned`, `vehicleRemoved`, `destinationAssigned`, `destinationReached`, `destinationUnreachable`, `intersectionEntered`, `intersectionExited`, `layerTransition`, `laneChangeStarted`, `laneChangeCompleted`, `laneChangeMissed`, `vehicleBlocked`, `blockedRecovered`, `reroute`, `rerouteFailed`, `parkingStarted`, `parkingCompleted`, `parkingSpotReserved`, `parkingSpotReleased`, `deadlockDetected`, `deadlockResolved`, `routeLoopDetected`, `collisionWarning`, `signalProviderChanged`. Events tragen Fahrzeug-ID und Kontext; das Event-Log ist auf `eventLogLimit = 400` begrenzt. `tripCount`/`tripsCompleted` sind Zähler/Felder, `parkingRejected` ist ein Statistikzähler, `spotUnavailable` ein Grund in `destinationUnreachable`/`parkingRejected` – keine eigenen Events.

### 5.3 Map-Manager-Schnittstellen

| Export | Bedeutung |
| --- | --- |
| `MAP_KINDS`, `LEGACY_MAP`, `ORGANIC_STANDARD`, `ORGANIC_VARIANT_LIST`, `ORGANIC_PARAM_KEYS`, `MAP_URL_PARAMS` | Konstanten/Registry der Karten und Generierungsparameter. |
| `getOrganicVariantBaseParams(key)`, `getOrganicVariantLabel(key)` | Preset-Basiswerte und Anzeigename (unbekannt → `custom`/„Benutzerdefiniert“). |
| `resolveMapSelection(input)`, `updateMapSelection(selection, patch)` | Normalisieren/Frieren bzw. Aktualisieren einer Auswahl. |
| `isOrganicPresetParams(variantKey, params)`, `resolveOrganicFormSelection({ variant, params })` | Gemeinsame Preset-/Custom-Erkennung für Startmenü und Viewer. |
| `parseMapSelection(search, { defaultKind })` | URL-Query → normalisierte Auswahl. |
| `applyMapSelectionToParams(target, selection)`, `selectionToSearch(selection)`, `applyMapSelectionToUrl(url, selection)` | URL-Parameter setzen/serialisieren. |
| `buildMapLaunchUrl(selection, extras, base)`, `buildMenuReturnUrl(locationHref)` | Start-URL für `traffic-sim.html` bzw. Rückkehr-URL `RuhrCity.html?mapMenu=1`. |
| `describeMapSelection(selection)`, `listMapOptions()` | Zusammenfassungstext / vollständige Optionsliste (Karten, Varianten, Limits). |
| `buildLegacyPreview()`, `buildOrganicPreviewFromCity(city, selection)`, `getMapPreview(selection, options)`, `clearMapPreviewCache()`, `getMapPreviewCacheSize()`, `getSelectionCacheKey(selection)` | Vorschaudaten und LRU-artiger Vorschau-Cache (6 Einträge). |
| `createMapSession(initialSelection)` | Session mit `registerReset`, `switchTo`, `getSelection`, `getGeneration`, `getSwitchCount`, `getLastResetLog`, `getResetNames`. |

### 5.4 Browser-Schnittstellen (`window.__…`)

| Schnittstelle | Seite | Bereitgestellte Inhalte (Auszug) |
| --- | --- | --- |
| `window.__ruhrDebug` | `RuhrCity.html` | Legacy-Debug: `cars`, `people`, `cops`, `traffic`, `patrolRoute`, `map`, `obstacles`, `running`, `renderer`, `frameAvg`, `signalState`, `roadAt`, `trafficNodePath`, `updateCamera`, `setView(x,z,yaw,pitch)`, `playerPos`, `yaw`, `driving`, `missions`. |
| `window.__RUHR_MAP__` / `ctx.mapMenu` | Startmenü, Verkehrs-Viewer | `installed`, `preview`, `getSelection`, `getPreview`, `setSelection`, `refreshPreview`, `launch`, `returnToMenu`, `handleStart`, `refreshStartLabel`, `markReady`. |
| `window.__RUHR_TRAFFIC__` | `traffic-sim.html` | `ready`, `map` (`kind`, `name`, `variant`, `mapSize`, `seed`, `signature`, `generation`, `switches`), `seed`, `time`, `paused`, `speed`, `vehicles`, `states`, `stats` (u. a. Fahrten, Spurwechsel, Blockaden, Deadlocks, Reroutes, Kollisionen, Parken, `intersectionEntries`), `activeLayer`, `layerLabel`, `layerMode`, `followCamera`, u. a. Zustand für Smoke/Diagnose. |
| `window.__RUHR_VIEWER__` | `traffic-sim.html` | Viewer-API: Karten-/Ebenen-/Fokus-/Debug-Steuerung (u. a. `setLayer`, `focusNextVehicle`, `setFollow`, `getLayerState`, `getCameraState`, `getLighting`, `getMapSelection`, `getMapInfo`, `loadMap`, `returnToMenu`, `toggleDebug`, `setDebugLayer`, `setDebugLayerFilter`, `setDebugFocus`, `clearDebugFocus`, `refreshDiagnostics`, `getDiagnostics`, `getDeadlockAnalysis`, `getDebugSnapshot`, `getPerformance`). |
| `window.__RUHR_CITY__` | `organic-city.html` | `ready`, `signature`, `variant`, `params`, `valid`, `errors`, `stats`, `features`, `generationSteps`, `render` (`calls`, `triangles`); Fehlerfall `{ ready: false, error }`. |

## 6. Zusammenspiel und Abhängigkeiten

### 6.1 Initialisierung und Datenfluss der organischen Simulation

1. **Parameter:** Map-Manager/Viewer/Test normalisiert `{ variant, seed, … }` über `normalizeCityParameters`/`resolveCityParameters`.
2. **Stadtgenerierung:** `generateCity(params)` durchläuft die 10 Schritte. Der `organic-road-generator` erzeugt Straßen, Kreuzungen, Rampen und Garagen auf einem `RoadNetworkManager`; der Validator prüft das Netz; Block-, Viertel-, Site-, Gebäude- und Deko-Generatoren ergänzen die Stadt; `computeCitySignature` erzeugt die gerundete Signatur.
3. **Simulationsaufbau:** `new TrafficSimulation(cityOrNetwork, options)` baut Kollisionsdaten, Routinggraph, Router, DestinationCatalog, ParkingManager, Kreuzungskontroller, SignalSystem (bei `signals: true`), Performance-/Debug-Zustand und die Expertenanalyse auf. Startfahrzeuge werden über `populate`/`spawnVehicle` mit gültigen Routen und ggf. Parkplatzreservierung erzeugt.
4. **Takt (`step(dt)`):** Ampeln aus `evaluate(time)`/`getSignalInfo` → Agentenplanung (IDM, Spurwechsel, Kreuzungsanfragen, Signale, Rampen) → Parken/Ankünfte/Flottenrecycling → spurgebundene und 3D-Sicherheitsprüfung → Events/Statistik → periodische Deadlock-/Diagnoseanalyse.
5. **Darstellung:** `traffic-viewer.js` liest den Simulationszustand (Agenten, `getHeadStates`, ParkingManager-Marker, Layer-Policy, Debug-Snapshot) und zeichnet ihn mit Three.js; UI/URL/`__RUHR_TRAFFIC__`/`__RUHR_VIEWER__` werden daraus gespeist. Die Kernmodule kennen den Viewer nicht.

### 6.2 Ablauf eines Kartenwechsels

```text
Startmenü/Viewer-Aktion (Button, UI-Formular, API loadMap, Neu starten)
  → resolveMapSelection / resolveOrganicFormSelection
  → mapSession.switchTo(nextSelection, loader)
      1. alle Reset-Hooks in fester Reihenfolge ausführen
         (Viewer: vehicles, graph/world, signals, debug, camera)
      2. Fehler? → Wechsel abbrechen, Fehler werfen, Loader NICHT ausführen
      3. loader(next, context) → neue Stadt generieren (neuer Seed/Parameter)
      4. neue Kollisionsdaten, Graph, Router, Ziele, Signalsystem, ParkingManager,
         Simulation, Debug-Zustand, Vorschau, URL, Controls, Zähler aufbauen
      5. Layer/Kamera auf neue Karte setzen (Layer 0/Auto), Fokus verwerfen
  → UI/API/Snapshot spiegeln neue Karte und Generation
```

Der Viewer protokolliert den Reset-Vorgang (`getLastResetLog`), erhöht `generation` und `switchCount` und prüft im Browser-Smoke explizit, dass alte Simulation, alter Graph, alte Signale, alte Fahrzeuge, alte Parkplätze und alter Debug-Fokus verschwunden sind. Das Legacy-Spiel lädt beim Kartenwechsel die Seite mit `?mapMenu=1` neu; dort werden laufende Netz-/Audio-/PointerLock-Ressourcen vorher über `switchMap()` beendet.

### 6.3 Import- und Schichtregeln (Purity)

| Bereich | Erlaubte Abhängigkeiten | Verboten / geprüft durch |
| --- | --- | --- |
| `src/map/*` (Kern, ohne `testmap-viewer.js`) | nur `./*` (Map-Module), reine Datenlogik | kein Three.js, kein DOM, kein `src/game`, keine Rasterbegriffe/Zahl `38`; `tests/map-testmap.test.mjs` |
| `src/city/*` (Kern, ohne `city-viewer.js`) | `./*`, `../map/*`, `../core/rng.js` | kein Three.js, kein DOM, kein `src/game`, keine Rasterbegriffe; `tests/city-generator.test.mjs` |
| `src/traffic/*` (Kern, ohne `traffic-viewer.js`) | `./*`, `../map/*`, `../core/rng.js`; `signal-system.js` nur `./traffic-signals.js` und `./lane-geometry.js` | kein Three.js, kein DOM, kein `src/game`, kein `src/city`-Import, keine Rasterbegriffe; `tests/traffic-routing.test.mjs` |
| `src/maps/map-manager.js` | `../city/city-generator.js`, `../city/city-parameters.js` | kein DOM, kein Three.js, kein `src/game`; `tests/phase8-integration.test.mjs` |
| `src/maps/map-preview.js`, `map-menu-ui.js` | DOM/Canvas, Map-Manager | UI-Ausnahmen; keine Spiel- oder Three.js-Abhängigkeit nötig |
| `src/tools/*`, `src/traffic/traffic-viewer.js`, `src/city/city-viewer.js`, `src/map/testmap-viewer.js` | Three.js/DOM/Simulation/Stadt | bewusste Viewer-/Werkzeug-Ausnahmen; nicht Teil der Kern-Purity |
| `src/game/*` | Kernmodule (`core`, `ui`, `input`, `audio`, `net`, `render`) und `ctx`; `main.js` orchestriert | Kernmodule importieren nie Spielmodule; Spielmodule importieren einander nicht direkt; Modulgraph zyklenfrei; 32 Module; `tests/ruhrcity-modules.test.mjs` |
| `src/core/*`, `src/ui/dom.js`, `src/input/state.js`, `src/audio/engine.js`, `src/net/protocol.js` | keine Abhängigkeiten bzw. nur andere Kernmodule | Schichtregeln aus `ruhrcity-modules.test.mjs`; `server.mjs` unverändert |

### 6.4 Zuständigkeiten und Abhängigkeitsmatrix

| System | Besitzt / verantwortet | Hängt ab von | Wird genutzt von |
| --- | --- | --- | --- |
| Map-Manager | Kartenregistry, Auswahl, URL, Formular-Klassifizierung, Vorschau-Cache, Session-Reset | Stadtgenerator/-parameter | Startmenü, Viewer, Tests, Browser-Smoke |
| Stadtgenerator | Parameter → Netz, Layoute, Blöcke, Viertel, Gebäude, Infrastruktur, Garagen, Deko, Signatur | Netzmodule, RNG, Geometrie | Map-Manager, Viewer, Simulation, Benchmarks, Tests |
| `RoadNetworkManager` | alle Netzobjekte und Indizes | Lane-/Intersection-Manager | Generator, Validator, Kollisionsdaten, Routinggraph, SignalSystem, Diagnose |
| Validator | strukturelle/geometrische Netzregeln | Netz-Snapshot | Generator, Simulation (gecacht), Diagnose, Tests |
| Routinggraph/Router | gerichtete Spuren/Kanten, Kosten, Routen, Cache | Netz/Kollisionsdaten | Simulation, Zielkatalog, SignalSystem, Tests |
| `SignalSystem` | Bewegungen, Konfliktmatrix, Phasen, Kopfzustände | Netz, Routinggraph, Geometrie | Simulation, Viewer-Visualisierung, Diagnose, Tests |
| `IntersectionController` | Reservierungen, Vorfahrt, Einfahrplan, Ausgangsplatz | Agenten, Signale, Graph | Simulation |
| `ParkingManager` | Parkplatzstatus und Reservierungen | Garagen-/Spotdaten | Simulation, Viewer-Marker, Diagnose |
| `TrafficSimulation` | Agenten, Taktung, Zielzuweisung, Events, Sicherheitsnetze, Analyse-Schnittstellen | Netz, Graph, Router, Ziele, Signale, ParkingManager | Viewer, Debug, Benchmarks, Phase-8-Tests |
| Debug/Diagnose/Deadlock/Performance | Beobachtung, Prüfungen, Kennzahlen, Snapshots | Simulation/Netz (lesend) | Viewer, Benchmarks, Tests |
| Legacy-Spiel | Third-Person-Welt, Physik, eigenes Netz/Verkehr, NPCs/Polizei/Missionen/Multiplayer | Kernmodule + `ctx` | Legacy-Spieler; Map-Menü nur als Start-/Weiche |

**Bewusste Entkopplungen:** Legacy-Netz/-KI und neues Verkehrssystem teilen keine Daten; die organische Stadt nutzt kein Legacy-Fahrzeugmodell. Der `SignalSystem`-Zustand wird nicht im `IntersectionController` dupliziert (der Kontroller fragt den Provider). Parkplatzstatus liegt nur im `ParkingManager` (der Viewer liest ihn). Die Karte wird nur im Map-Manager aufgelöst (Viewer/Startmenü halten keine zweite Registry).

### 6.5 Auswirkungen typischer Erweiterungen

- **Neue Straßenbreite/Spuranzahl im Generator:** `ROAD_STYLE_DEFS` und ggf. Clearances/Template-Bedingungen prüfen; danach City-Tests, Validator-Sweeps, Signale (Kopfpositionen/Phasen), Routing und Phase-8-Suite erneuern.
- **Neue Kreuzungsform:** Template + `IntersectionManager` + Validator-Regeln + ggf. Signalbewegungsklassifikation ergänzen; Testmap/Stadt-Tests und Konfliktmatrix prüfen.
- **Neues Fahrzeug-/KI-Verhalten:** Agent/Simulation ändern, `DEFAULT_*`-Parameter dokumentieren, Determinismus-/Deadlock-/Safety-Tests und Benchmark aktualisieren.
- **Neue Parkhaus-/Ebenenfunktion:** Generator, ParkingManager, Layer-/Kamera-Policy, 3D-Kollisionsdaten, Zielkatalog und Diagnose gemeinsam anpassen.
- **Neues Subsystem im Viewer:** Reset-Hook in `createMapSession` registrieren und beim Kartenwechsel zurücksetzen; sonst bleiben alte Daten zurück.
- **Neue Kartenvariante:** In `city-parameters.js`/`ORGANIC_VARIANT_LIST` registrieren; Formular, URL, Vorschau und Tests ergänzen.

---

## 7. Architekturentscheidungen und Begründungen

| Entscheidung | Umsetzung | Warum | Bewusster Kompromiss / Folge |
| --- | --- | --- | --- |
| **Zwei getrennte Spielpfade statt Umbau des Legacy-Spiels** | Legacy-Grid inline mit eigenen 32 Modulen; organische Stadt als eigener Verkehrs-Viewer; Startmenü wechselt über URL | Legacy bleibt vollständig spielbar und unangetastet; das neue System braucht andere Datenmodelle, Kamera, Maßstab und Simulationslogik | Organische Karte ist kein Third-Person-Modus; kein gemeinsames Fahrzeug-/Park-/Signalsystem im Legacy-Spiel |
| **Zentraler Map-Manager + Session-Reset** | `src/maps/map-manager.js`; `createMapSession` mit Reset-Hooks; Formularauswertung geteilt | Eine Quelle für Auswahl/URL/Vorschau/Wechsel verhindert widersprüchliche Logik und zurückbleibende Daten | Zusätzliche Reset-Hooks müssen bei neuen Subsystemen gepflegt werden |
| **Frei koordinierte, datenbasierte Netzobjekte** | `Node/Road/Lane/Connection/Intersection`, Layer, Templates | Beliebige Winkel/Größen und Ebenen möglich; keine 38-m-Rasterannahmen; Templates sind testbar | Kein Legacy-Zufallsnetz; neue Systeme brauchen eigene Konvertierung, falls Legacy später angebunden wird |
| **Ein Datenbesitzer + unabhängiger Validator** | `RoadNetworkManager` besitzt alles; `validateNetwork` prüft Manager oder JSON-Snapshot mit 18 Codes | Inkonsistenzen werden zentral verhindert und früh (im Generator) erkannt; Snapshots sind test-/debugbar | Jede strukturelle Änderung muss über den Manager und den Validator abgestimmt werden |
| **Reine Kernlogik, getrennte Viewer** | Purity-Regeln; Three.js/DOM nur in `*-viewer.js`, `map-preview.js`, `map-menu-ui.js`, Tools | Headless-Tests in Node, deterministische Simulation, klare Verantwortlichkeiten; Browser-Smoke prüft nur die dünne UI-/Render-Schicht | Viewer-Code wird nicht von Node-Unit-Tests, sondern nur vom Browser-Smoke/API-Checks abgedeckt |
| **Datengetriebene Kreuzungen und Templates** | `intersection-templates.js`, `intersection-manager.js`; Ampelbewegungen aus internen Spuren | Neue Geometrien/Kreuzungen ohne Sonderfalltabelle; Testmap und organische Stadt nutzen denselben Mechanismus | Nicht jede Template-Kombination ist minimale Phasenzahl; Mischspurkreuzungen können mehr Phasen brauchen |
| **Deterministische Seeds + gerundete Signaturen** | `deriveSeed`, LCG, feste Seeds, `computeCitySignature` rundet Werte | Reproduzierbare Tests und Node=Browser-Signatur für Vorschau-Cache/Regression | Signatur prüft Struktur/Kennzahlen, keine Bit-Identität aller Float-Berechnungen |
| **A* mit erweiterbarem Kostenmodell und LRU-Cache** | `RoutingGraph`, `TrafficRouter`, 800er-Cache, Sperren/Strafen in Signatur | Gute Routen bei überschaubaren Netzen; Staus/Reroutes/Sperren ohne Graphneubau; schnelle wiederholte Anfragen | Keine dynamische Verkehrsflussprognose; Cache muss bei Sonderoptionen korrekt signiert bleiben |
| **Spurgebundene IDM-Agenten + Sicherheitsnetze** | `TrafficAgent`, Spurwechselblendung, `IntersectionController`, `_applyCollisionSafety`, `_apply3DCollisionSafety` | Einfaches, stabiles, deterministisches Fahrverhalten ohne Querfeldein-Bewegung; Sicherheitsnetze fangen Randfälle | Keine Volumenkollision gegen Wände, keine Fußgänger/Radfahrer; Safety-Clamps sollen 0 bleiben |
| **Flottenrecycling statt Teleport** | Altes Fahrzeug wird am Ziel/Timeout entfernt, neues mit neuer ID an freier Startspur erzeugt | Kein Agent springt; Kennzahlen bleiben ehrlich; verhindert dauerhaft blockierte Fahrzeuge | Fahrten enden per Entfernung/Ersatz; Fahrzeug-IDs sind nicht über die gesamte Sitzung persistent |
| **Ampelphasen aus Geometrie und Spuren, ein Kopf je Zufahrtsspur** | `SignalSystem`, Konfliktmatrix (2,6 m), Spurgruppen, feste Zeiten, `protected`/`permissive` | Keine widersprüchlichen Freigaben, konsistente Lampe = Logik, einfach verifizierbar, keine handgepflegten Kreuzungstabellen | Festzeit statt adaptiv; keine Pfeilsignale je Bewegung; gierige Phasenbildung nicht immer minimal |
| **Ebenen im selben Netz mit Höhenprofil** | `layer` an allen Entitäten, `startY/endY`, Rampen, Layer-Transitions, 3D-Kollision | Routing, Ampeln, Parken und Visualisierung nutzen eine gemeinsame Datenbasis; Ebenenwechsel sind echte Fahrten | Feste globale `layerElevation`, benutzerdefinierte Garagenhöhen werden nicht gespiegelt; Parkmanöver visuell |
| **Exklusive Parkplatzreservierung** | `ParkingManager` mit `free/reserved/occupied`; Reservierung bei Zielwahl | Keine Doppelbelegung, keine widersprüchlichen Status; Zielkatalog kann freie Plätze wählen | 46 Plätze sind bei 500 Fahrzeugen schnell erschöpft; übrige Fahrzeuge wählen andere Ziele |
| **Legacy-Schutz durch Tests und additive Hooks** | 32 Module, MD5 für `vehicles.js`/CAR-PHYSICS-Block, nur `session.js`/`lifecycle.js` erweitert | Phase-8-Integration ohne Regression im bestehenden Spiel; Physik bleibt nachweislich unverändert | Map-Wechsel im Legacy-Pfad erfordert Seitenreload; Legacy-Verkehr bleibt vom neuen System getrennt |
| **Feste Testsuite mit Browser-Smoke und JSON-Berichten** | `phase8-run.mjs`, `phase8-browser-smoke.mjs`, `phase8-benchmark.mjs`, `docs/reports/*.json` | Reproduzierbare Nachweise, klare Fehlerursachen, messbare Dauer; Browser prüft echte UI/Interaktion | Headless-SwiftShader liefert keine Hardware-FPS; manuelle Optik-/Bedienprüfung bleibt offen |
| **Debug/Diagnose als Beobachtungsschicht** | `DebugSystem`, `diagnostics.js`, `deadlock-analysis.js`, `performance.js`; gedrosselte Snapshots, LOD/Instancing | Verkehrslogik bleibt frei von Debug-Sonderfällen; Fehler werden mit Codes und Bezügen erklärbar | Snapshot-Erzeugung kostet Rechenzeit; Drosselung/Caches nötig |
| **Kein Build-System, keine Laufzeit-Abhängigkeiten** | Native ES-Module, lokale three.js-Datei, statische Assets | Einfaches Ausliefern (z. B. GitHub Pages/statischer Server), schnelle Tests in Node, keine Versionskonflikte | Kein Bundling/Minifying; Browser muss ES-Module und WebGL unterstützen |

## 8. Tests und Ergebnisse

### 8.1 Teststrategie und zentrale Suite

Die Tests sind in vier Ebenen organisiert: (1) reine Logik-Unit-/Integrationstests in Node ohne DOM/Three.js, (2) deterministische Verkehrs- und Langzeitsimulationen mit festen Seeds, (3) Headless-Browser-Smoke für UI, Rendering, echte Tasteneingabe und Kartenwechsel, (4) Performance-Benchmarks ohne Renderer. Alle Tests sind mit `node --test` ausführbar; es gibt keine Testabhängigkeiten außer Node selbst.

**Aktueller Gesamtlauf (19.12.2026): `node tests/phase8-run.mjs` → `ok: true`**

| Kennzahl | Ergebnis |
| --- | --- |
| Node-Tests | **184/184 bestanden, 0 fehlgeschlagen**, 18 Testdateien |
| Node-Suite-Dauer | 51,8 s (`nodeSuiteMs 51.763,7 ms`, Wand 51,8 s) |
| Reproduzierbarkeit | zweiter Lauf von `phase8-integration.test.mjs`: 10/10 bestanden in 10,4 s; alle deterministischen Langzeit-Kernwerte identisch |
| Browser-Smoke | `ok: true`, 38,1 s, keine Seitenfehler (`docs/reports/phase8-browser-smoke.json`) |
| Benchmark-Referenz | `docs/reports/phase8-benchmark.json`, `ok: true` (wird vom Runner als Referenz geprüft, nicht neu gerechnet) |
| Gesamtdauer | **100,3 s** (`totalMs 100.275,5 ms`) |
| Bericht | `docs/reports/phase8-testreport.json` mit `ok: true`, Dauer, Teststatus, Fehlerursachen, Reproduzierbarkeit, Browser-/Benchmark-Referenz |

**Feste Seeds:** Metropole 71023, Gartenstadt 42017, Simulations-Seed 20261219, Langzeit-Seed 424242, zusätzlich Testvarianten (z. B. Gartenstadt 4242, Industrie- und Hafenstadt 90311, Seed 555 für Neustart). Keine Zufallsquellen in den Tests.

**Testgruppen und Einzelergebnisse (alle grün)**

| Gruppe | Dateien | Tests |
| --- | --- | ---: |
| Karten-/Netzsystem | `map-data`, `map-network`, `map-intersections`, `map-validator`, `map-testmap`, `map-collision` | 44 |
| Stadtgenerierung | `city-generator`, `city-layout` | 15 |
| Verkehr (Routing, Simulation, Signale, Parking, Debug) | `traffic-routing` (15), `traffic-sim` (19), `traffic-signals` (11), `traffic-parking` (18), `traffic-debug` (16) | 79 |
| Legacy-Spiel | `physics` (10), `ruhrcity-physics` (14), `ruhrcity-modules` (10), `ruhrcity-p2p` (2) | 36 |
| Phase-8-Integration | `phase8-integration` (Map-Manager, Schnittstellen/Purity, Tests A–H) | 10 |
| **Summe** | **18 Dateien** | **184** |

**Reproduzierbarkeit (zweiter Lauf):** Identisch sind u. a. `seconds`, `steps`, `vehicles`, `tripsCompleted`, `layerTransitions`, `parkingStops`, `blockedEvents`, `reroutes`, `routeLoops`, `realDeadlocks`, `persistentBlocks`, `normalWaiting`, `diagnosticsErrors`, `warnings`, `collisionWarnings`, `safetyClamps`, `graphLanes`; zusätzlich prüft die Node/Browser-Signatur die Gleichheit der generierten Stadt (z. B. Metropole 71023 = `city-eaa6db6a`).

**Browser-Smoke (Headless-Chromium, eigener lokaler HTTP-Server, CDP):**

- Startmenü: zwei Karten-Buttons, Klick auf Legacy-Button, Vorschau-Canvas (20 Linien), Daten-URL, Zusammenfassung „Legacy-Grid“.
- Legacy-Spielstart: läuft, 41 Autos, 81 Verkehrsknoten, 18 Karten-Signale, 5 Autos bewegt in der Messzeit, echte `KeyW`-Eingabe bewegt Spieler **und** Kamera um ca. 2,8 m (2,794 m), Physik-API vorhanden, Pause-Menü und `#pmMap` sichtbar; Rückkehr ins Startmenü über `?mapMenu=1`.
- Organische Auswahl im Startmenü: Metropole → Gartenstadt Seed 4242, URL-Sync, 10 Eingabefelder, Vorschau.
- Start in den Verkehrs-Viewer: 100 Fahrzeuge, Metropole 71023, 1266 Signal-Heads, 264 Controller, Diagnose gesund, Karten-API und Layer 0.
- Map-Wechsel per API auf Gartenstadt Seed 4242 (50 Fahrzeuge): neue Simulation, neue Stadt, neuer Graph, neue Signale, neue Parkplätze, Debug-Fokus neu (`vehicle:veh-1`), alter Spur-Fokus verworfen, Layer 0/Auto, URL/Controls/Vorschau/Snapshot konsistent.
- UI-Formularwechsel auf Industrie- und Hafenstadt Seed 90311 (2200 m); „Neu starten“ mit Seed 555 erzeugt neue Stadt mit geänderter Signatur; 500-Fahrzeug-Messung; keine Seitenfehler.

### 8.2 Verkehrstests A–H

*Quelle/Stand: `node tests/phase8-run.mjs` bzw. `docs/reports/phase8-testreport.json`, Lauf vom 19.12.2026; Browseranteile aus `docs/reports/phase8-browser-smoke.json`.*

| Test | Art | Ergebnis | Kernnachweise |
| --- | --- | --- | --- |
| **A Legacy-Grid** | Node + Browser | bestanden | 32 Module, Legacy-Module vorhanden, Vorschau/Name/Größe korrekt (20 Linien, 64 Knoten). Browser: Startmenü-Klick, Spielstart, 41 Autos, 81 Knoten, 18 Signale, Fahrzeug- und echte Spieler-/Kamera-Bewegung (`KeyW` ~2,8 m), Pause/Map-Button, Rückkehr ins Menü. |
| **B Organische Großstadt** | Node + Browser | bestanden | Metropole Seed 71023 deterministisch (doppelte Generierung identisch), 317 Knoten / 536 Straßen / 4404 Spuren / 264 Kreuzungen, 2 Garagen / 46 Plätze, 24 Einbahnstraßen; 30 Fahrzeuge mit gültigen Routen/Zielen; Kreuzungsdurchfahrten (`intersectionEntries > 0`, `states` enthält `driving`); alle 46 Parkplätze von Zufahrt erreichbar und ausfahrbar; 12 Stichprobenrouten; zwei 8-s-Simulationsläufe (24 Fahrzeuge) identisch; Diagnose 0/0, Deadlocks 0. |
| **C Einbahnstraßen** | Node | bestanden | Testmap: Route nur vorwärts, kein Rückwärts-Spawn, Einbahn befahren. Organische Stadt: 24 Einbahnstraßen nur Vorwärtsspuren; Routen nutzen keine Rückwärtsspur; Fahrzeug befährt organische Einbahn (`organicOnOneWay > 0`); kein Geisterfahrer (`organicWrongWay = false`); 0 Kollisionswarnungen. |
| **D Große Kreuzungen** | Node | bestanden | `IX_JL` (`largeIntersection`, 16 interne Spuren) mit Links-/Rechts-/Geradeausmanövern; 2 Phasen, keine geschützten Konflikte, keine Spur-/Bewegungswidersprüche; ungeschützte Abbieger mit `yieldTo`; mehrere Fahrzeuge aus vier Zufahrten fahren ein; **jedes eingefahrene Fahrzeug hat die Kreuzung wieder verlassen** (`exited == entered`, pro ID geprüft); am Ende kein gestartetes Fahrzeug auf internen `IX_JL:`-Spuren; kein Dauerstecker; organische Stadt besitzt geschützte Linksabbiegerphasen ohne Konflikte. |
| **E Parkhaus** | Node | bestanden | EG→UG, EG→OG und UG→OG (zwei Ebenenwechsel) parken auf dem gebuchten Platz in Ebene -1/1; kontinuierliche Höhe (`max \|Δy\| < 0,25 m` pro Takt); Rampenroute und Ebenenwechsel; Parkplatz belegt; 0 Kollisionen/0 Clamps; Standard: 46 Plätze, Ebenen -1/0/1, Garagenrampen. |
| **F Tiefgarage** | Node | bestanden | Eigene Zufahrt und Verbindungsstraße, getrennte Zu-/Ausfahrtsrampe; alle 10 Plätze erreichbar und ausfahrbar; Einfahrt parkt in Ebene -1; Ausfahrt endet auf Ebene 0 auf Straßenniveau; kontinuierliche Höhe; Untergeschoss-Beleuchtung; Zielkatalog enthält alle Parkplätze; 0 Kollisionen/0 Clamps. |
| **G Stausituationen** | Node | bestanden | Synthetischer Wartezyklus wird als `waitCycle` erkannt; 120 Fahrzeuge auf der Gartenstadt, stehendes Führungsfahrzeug mit Rückstau; Blockade wird gemeldet, `Blocked` angenommen, blockiertes Fahrzeug umgeleitet oder per `blockedTimeout` ersetzt; keine dauerhaft Blockierten; Deadlock-Analyse 0 echte Deadlocks; Diagnose 0 Fehler; 0 Kollisionswarnungen/Clamps. |
| **H Langzeittest** | Node | bestanden | 60 Fahrzeuge, 120 s (2400 Schritte), Gartenstadt Seed 42017, Simulationsseed 424242: 16 abgeschlossene Fahrten, 4 Ebenenwechsel, 4 Parkvorgänge, 6 Blockadeereignisse, 10 Reroutes, max. zusammenhängend blockiert 19,9 s (< 45 s), 0 Routenschleifen, 0 echte Deadlocks, 0 Dauerblockaden, Diagnose 0 Fehler/0 Warnungen, 0 Kollisionen/Clamps, kein Fahrzeug außerhalb des Netzes, Graph unverändert (2138 Spuren). |

### 8.3 Regressionstests und kritische Erfolgskriterien

*Quelle/Stand: Phase-8-Testbericht und Browser-Smoke vom 19.12.2026 (184 Node-Tests, Smoke `ok`).*

| Bereich | Nachweis | Status |
| --- | --- | --- |
| Legacy-Grid | Browser-Smoke (Karten-Button, Start, Fahrzeugbewegung, Knoten, Signale, Pause, Rückkehr) + Modul-/HTML-Tests | bestanden |
| Spielersteuerung / Fahrzeugphysik | `physics.test.mjs` (10), `ruhrcity-physics.test.mjs` (14: Gas, Bremse, Lenkung, Drift, Steigung, Kollisionen, SAT, parkende Autos), `vehicles.js`-MD5 und CAR-PHYSICS-Block-MD5 unverändert; Browser: Autos bewegen sich, echtes `KeyW` bewegt Spieler ~2,8 m | bestanden (automatisiert inkl. Browser-KeyW); manuelles Spielgefühl/Maussteuerung nicht begutachtet |
| Kollisionen | Physik-/SAT-Tests, Kollisionsdaten-Tests (4), Traffic-Sicherheitsnetz (0 Warnungen/Clamps in A–H, Benchmark, Langzeit) | bestanden |
| Kamera | Browser: Kamera folgt `KeyW` (~2,8 m) und `cameraOk`; Viewer-Map-Wechsel setzt Layer/Kamera zurück; bestehende Ebenen-/Kamera-Tests | bestanden (automatisiert); manuelles Kamera-Gefühl nicht geprüft |
| Benutzeroberfläche | Browser: Startmenü, Kartenauswahl, Button-Zustände, Pause-Menü, `#pmMap`, Viewer-Panel; HTML-Shell-Test | bestanden (funktional); visuelle Gestaltung nicht per Screenshot bewertet |
| Spielstart | Browser: Legacy-Spielstart läuft; organischer Start öffnet Viewer mit 100 Fahrzeugen | bestanden |
| Map-Wechsel | Browser: API-Wechsel, UI-Formularwechsel, Seed-Neustart; Node: Map-Session-Reset-Reihenfolge, Fehlerabbruch; alte Fahrzeuge/Graph/Signale/Fokus/Parkplätze ersetzt | bestanden |
| Speichern und Laden | Kein Spielstand-System vorhanden; `core/storage.js` (sichere localStorage-Helfer) und URL-Zustandssynchronisierung (Map/Seed/Parameter/Debug) getestet | soweit vorhanden bestanden; kein Savegame implementiert |

**Kritische Erfolgskriterien (Stand 19.12.2026)**

| Kriterium | Status | Nachweis |
| --- | --- | --- |
| Keine ungültigen Spurverbindungen | erfüllt (getestet) | `validateNetwork` gültig für Testmap und alle vier Stadtvarianten; Diagnose 0 Fehler in A–H/Benchmark; `laneStateViolations = 0`; Routing nutzt nur existierende Spuren. |
| Keine Geisterfahrer auf Einbahnstraßen | erfüllt (getestet) | Test C: 24 organische Einbahnstraßen nur Vorwärtsspuren, kein Rückwärts-Spawn, Fahrt auf Einbahn, kein Wrong-Way; Testmap-Fahrt nur vorwärts. |
| Keine unerlaubten Abbiegebewegungen | erfüllt (getestet) | Test D: Manöver links/rechts/geradeaus, Phasen/Schutzwirkung, `yieldTo`; Routing-/Signal-/Simulationstests grün. |
| Keine widersprüchlichen Ampelfreigaben | erfüllt (getestet) | `protectedConflictViolations = 0`, `protectedConflicts = 0`, `laneStateViolations = 0` in Test B/D und Signal-Tests; 264 Controller im Browser. |
| Keine dauerhaft in Kreuzungen steckenden Fahrzeuge | erfüllt (getestet) | Test D: pro ID alle Eingefahrenen ausgefahren, keine internen Spuren am Ende, keine Dauerstecker; Test G/H: 0 echte Deadlocks, 0 Dauerblockaden; Diagnose 0 Fehler. |
| Keine dauerhaft in Rampen steckenden Fahrzeuge | erfüllt (getestet) | Test E/F: Rampen-/Ebenenreisen parken/ausfahren; Test G/H: max. Blockade 19,9 s, 0 Deadlocks/Rampenblockaden; Rampen-Merge-Fix; 79 Traffic-Tests (inkl. 16 Debug-Tests) grün. |
| Alle definierten Test-Routen erreichbar | erfüllt (getestet) | Test B: alle 46 Parkplätze von Zufahrt erreichbar und ausfahrbar, 12 Straßenrouten; Test C/D/E/F: konkrete Routen inkl. Einbahn, großer Kreuzung, Parkhaus, Tiefgarage. |
| Parkhaus und Tiefgarage vollständig angebunden | erfüllt (getestet) | Test B: 46/46 Plätze mit Hin- und Rückroute; Test E/F: 36 + 10 Plätze, Ebenen -1/0/1, eigene Zu-/Ausfahrten, Zielkatalog vollständig. |
| Ebenenwechsel funktionieren | erfüllt (getestet) | Test E/F: EG→UG, EG→OG, UG→OG, UG→EG; kontinuierliche Höhe, `maxDy < 0,25 m`; Ebenentests + Viewer-Layer-Reset. |
| Legacy-Grid bleibt spielbar | erfüllt (getestet) | Browser-Smoke: Start, laufendes Spiel, bewegte Autos, echte Spieler-/Kamera-Bewegung, Verkehrsknoten/-signale, Pause, Rückkehr; 32 Module; MD5-Schutz. |
| Keine bekannten kritischen Fehler | erfüllt im getesteten Umfang | 184/184 Node-Tests, Browser-Smoke ok, Benchmark ok; verbleibende Einschränkungen und ungetestete Bereiche siehe Abschnitt 10. |

### 8.4 Gefundene und behobene Fehler (Historie)

| Phase | Fehler/Symptom | Ursache | Behebung | Nachweis |
| --- | --- | --- | --- | --- |
| 3 | An gekrümmten T-Kreuzungen verlor eine ausfahrende Spur ihren Vorgänger | Template band nur einen Arm je Abbiegeklasse an | `_buildStandard` bindet alle Arme derselben Abbiegeklasse an | Alle Map-/City-Tests grün; Validierung gültig |
| 7.1 | Stadtgenerierung `manyIntersections` 2735 ms, `large` 2231 ms | Quadratische Suchen in Netz-/Spurmanagern und Validator | Sekundärindizes, `getRoadConnectionIds`, BFS-Zeiger, Kantenfelder; `connectRoad`-Rollback über Indizes | Generierung 2735 → 414 ms bzw. 2231 → 528 ms; Validierung ~8× schneller; Tests grün |
| 7.2 | Rampen-Fehlalarm „Fahrzeug außerhalb Netz“ bei 250 Fahrzeugen | Abstand gegen Start-End-Sehne statt gegen Polylinie gekrümmter Rampen gemessen | Abstand gegen `lane.polyline` | Regressionstest 250 Fahrzeuge: 0 Fehlalarme |
| 7.3 | Fahrzeug ohne Ziel/Route an Ampel als „unerreichbar“ gemeldet | Deadlock-Analyse prüfte fehlende Route ohne gesetztes Ziel | `unreachableWait` nur bei gesetztem Ziel; Diagnose meldet Routenfehler separat | Deadlock-Tests trennen Warten/Zyklus/Schleife/unerreichbares Ziel korrekt |
| 7.4 | Dauerstau-Fehlalarm für fahrendes Fahrzeug im großen Kreisverkehr | Reservierungsalter statt Stillstand gemessen | `lastProgressTime`/`stalledFor = time - lastProgress` in Diagnose und Deadlock-Analyse | Regressionstest „langsam fahrende Kreuzungsdurchfahrt“; 30-s-Last medium/500 danach 0 Fehler/0 Deadlocks |
| 7.5 | Kollisionswarnungen/Clamps bei hoher Last (medium/500) | Ein- und Ausfahrtsspur des Parkhauses treffen sich am Eckpunkt P0; ohne Vorfahrt kreuzten sich Fahrzeuge | `_junctionBlockers`: deterministische Vorfahrt (Nähe, dann ID), Prüfung in `_entryBlockers`, Freigabe bereits eingefahrener Fahrzeuge bis 5 m | Regressionstest 0 Warnungen/0 Clamps; 30-s-Lauf bestätigt 0/0 |
| 7.6 | Ungültige Parkplatzreservierung mit unbekanntem Fahrzeug nicht gemeldet | Mapping-Schutz unterdrückte Befund bei konsistenter Geister-ID | `unknownVehicle` mit `force` melden | Diagnose-Test mit Geister-ID und Reservierung ohne Fahrzeug |
| 7.7 | Debug-Ampelanzeige zählte gleichzeitig grüne Konfliktpaare als Konflikte | Geschützte Geradeaus-/Rechtsbewegung und ungeschützte Linksabbieger sind regulär gleichzeitig grün | Konfliktpaare um `protections`, `permissiveYield`, `protectedConflict` ergänzt; Zähler im Snapshot | Test prüft `protectedConflictCount === 0`; permissive Paare nur als Nachgeben |
| 7.8 | Benchmark-/Debug-Snapshot falsche Knotenangabe | Graph-Statistik enthielt keine Knotenzahl; Benchmark las falsches Feld | Knoten-/Spur-/Kreuzungszahlen aus Netz/Graph korrekt zusammengeführt | Tests prüfen Knoten > 100 und Spuren > 1000 |
| 7.9 | Laufzeit-/Speicherlast durch häufige Snapshots/ungescachte Overlays | Snapshots in jedem Frame, statische Geometrie neu, alle Labels gerendert | 400-ms-Drosselung, `reuseStatic`, Label-LOD, Ampel-/Parkplatz-Drosselung, Fahrzeug-LOD/Frustum-Culling | Browser-Smoke: Debug ordnungsgemäß; Snapshot 500 Fahrzeuge 51,6 ms (multiLevel) |
| 7.10 | Harte Netzwerkfehler (Geometrie, Haltelinie, Spuranzahl, Kreuzungskonfiguration) in Diagnose verschwiegen | Validator-Codes nur per Regex auf vier Kategorien abgebildet; vier Codes fielen durch | Vollständige `VALIDATOR_TO_DIAGNOSTIC`-Tabelle für alle 18 Codes + Fallback | Test injiziert jeden Validator-Code; unbekannter Code wird gemeldet |
| 7.11 | Deadlock und normales Warten überlappten; lange normale Wartende galten als Deadlock | `persistentBlock` prüfte nur Wartezeit; persistente IDs fehlten in `realVehicleIds`; Signal-Sonderfall zu weit | `persistentBlock` nur mit `blockedFlag` (außer Ampelwartezeit ≥ 90 s); IDs aufnehmen; normale Wartende ausschließen | Tests: Disjunktheit, lange `yield`/`downstreamBlocked` normal, überlange Ampelwartezeit Deadlock |
| 8.1 | Viewer-Panel brach mit `mapSelection is not defined` ab | Panel nutzte lokale Variable statt `state.mapSelection` | Zugriff auf `state.mapSelection` | Phase-8-Suite, Browser-Smoke |
| 8.2 | „Neu starten“ mit neuem Seed erzeugte nur neue Simulation, nicht die Stadt | Restart nutzte alten Stadtgraphen und setzte nur Simulationsseed | Neuladen über `loadMapSelection`/Map-Manager mit neuem Seed; URL/Stadt/Simulation synchron | Browser-Smoke Seed-Neustart: neue Signatur, neue Stadt, 50 Fahrzeuge |
| 8.3 | `startSim` löschte Debug-Fokus/Layer/Filter; Zähler vor Loader aktualisiert | Reihenfolge und Zustandsübernahme im Viewer falsch | Debug-Zustand nicht in `startSim` zurücksetzen; Zähler/UI/URL nach `switchTo` setzen | Browser-Smoke `viewerSwitch` (cleanFocus, keine alte Spur, Layer 0, konsistenter Snapshot) |
| 8.4 | 3D-Kollisionswarnung beim Zusammenführen zweier Parkhaus-Rampen (Gartenstadt, 120 Fahrzeuge) | Einfahrender Wartender rollte in den engen Merge-Bereich, während der andere von der Nachbarrampe kam; 3D-Schutz musste eingreifen | Rampen-Einfahrt hält bei Blockern rechtzeitig vor dem Merge (`rampApproach = max(30 m, …)`, Halteabstand 3 m, `stopGap`) | Debug-Szenario vorher 1 Warnung → danach 0; 79 Traffic-Tests grün; Test G/H 0 Warnungen/0 Clamps |
| 8.5 | Stadt-Signatur für denselben Seed unterschied sich zwischen Node und Browser (z. B. Metropole 71023: `city-e5373719` vs. `city-96f8e6d5`) | `computeCitySignature` speiste ungerundete Gleitkommawerte aus Trigonometrie/Dekoration ein; letzte Bits unterscheiden sich je JS-Engine | Alle Signaturwerte gerundet (Layout, Kreuzungen, Dekoration, Bänke) | Node = Browser: Metropole 71023 `city-eaa6db6a`, Gartenstadt 4242 `city-d94cb099`; City-/Layout-/Phase-8-Tests grün |
| 8.6 | Viewer zeigte bei geänderten Generierungsparametern weiter das Preset, während das Startmenü dieselben Eingaben als „Benutzerdefiniert“ klassifizierte | Preset-Erkennung war in `map-menu-ui.js` und `traffic-viewer.js` doppelt/unterschiedlich | Gemeinsame Manager-Funktionen `resolveOrganicFormSelection`/`isOrganicPresetParams` (Seed-Änderungen behalten Preset, andere Parameter → `custom`); beide Oberflächen und `updateMapSelection` nutzen sie | Phase-8-Test prüft Formularauswertung; Browser-Smoke UI-Wechsel grün |
| 8.7 | Browser-Smoke prüfte Legacy nur passiv; Zentralsuite an feste Linux-Chromium-/Sysroot-Pfade gebunden | Legacy-Regression zu oberflächlich; Runner-Annahmen maschinenspezifisch | Smoke klickt Legacy-Button, löst echtes `KeyW` aus, misst Spieler-/Kamera-Bewegung; Runner nutzt `CHROME`/Standardpfad und setzt Sysroot-Variablen nur bei vorhandenen Verzeichnissen | Browser-Smoke: Klick + ~2,8 m Bewegung; Suite 184/184 grün |

Im getesteten Umfang sind nach diesen Behebungen keine kritischen oder offenen Fehler bekannt. Die Fehlerhistorie zeigt zugleich die Hauptrisikobereiche: Geometrie-/Sonderfälle an Rampen und Parkhausmündungen, Zeit-/Stillstandsbewertung bei Deadlocks, vollständige Validator-Abbildung, deterministische Signaturen und Zustandsreset beim Kartenwechsel.

## 9. Performancewerte und Belastungsgrenzen

Alle Zahlen sind Momentaufnahmen der geteilten Cloud-VM (Node v24.22.1) und unterliegen Schwankungen. Simulations-Benchmarks laufen **ohne Renderer**; Browserwerte stammen aus Headless-Chromium mit SwiftShader-Software-Rasterizer und sind **keine Hardware-FPS**.

### 9.1 Phase-8-Simulationsbenchmark (Metropole Seed 71023, `dt = 0,05 s`, 10 s je Last)

Quelle: `docs/reports/phase8-benchmark.json` (`ok: true`, erzeugt mit `node tests/phase8-benchmark.mjs`). Stadt: 317 Knoten, 536 Straßen, 4404 Spuren, 264 Kreuzungen, 46 Parkplätze, Signatur `city-eaa6db6a`, Generierung 467,7 ms im Benchmarkprozess. **Alle vier Läufe:** 0 Diagnosefehler/-warnungen, 0 echte Deadlocks, 0 Routenschleifen, 0 Kollisionswarnungen, 0 Safety-Clamps, 2/2 Parkhäuser aktiv.

| Fahrzeuge | Schritt avg / p50 / p95 / max (ms) | Schritte/s | Routing avg (ms) | Routen-Cache | Spurwechsel (Start/Fertig) | Reroutes | Ebenenwechsel | Heap / RSS (MB) | Parkplätze reserviert | Fahrten in 10 s |
| ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- | ---: | ---: |
| 50 | 1,579 / 0,998 / 4,062 / 17,664 | 632,7 | 2,53 | 50 / 800 | 4 / 4 | 1 | 0 | 87,46 / 257,90 | 13 / 46 | 0 |
| 100 | 1,840 / 1,382 / 5,272 / 13,984 | 542,7 | 2,21 | 100 / 800 | 7 / 7 | 1 | 0 | 84,61 / 261,87 | 26 / 46 | 0 |
| 250 | 2,616 / 2,200 / 5,577 / 9,187 | 382,0 | 0,37 | 252 / 800 | 18 / 18 | 3 | 0 | 90,99 / 274,12 | 39 / 46 | 0 |
| 500 | 11,553 / 10,687 / 18,686 / 46,120 | 86,5 | 0,30 | 518 / 800 | 32 / 28 | 14 | 1 | 107,78 / 296,59 | 46 / 46 (0 frei) | 0 |

Heap-Wachstum während der 10-s-Läufe: +34,65 MB (50), −2,90 MB (100), +6,37 MB (250), +16,78 MB (500) ohne erzwungenes GC. Die 0 abgeschlossenen Fahrten in 10 s sind erwartbar: Metropole-Routen sind lang, die Ampeldichte hoch; der 10-s-Lauf misst Stabilität/Rechenlast, nicht den Trip-Durchsatz.

### 9.2 Langzeittest (60 Fahrzeuge, 120 s, Gartenstadt Seed 42017, Simulationsseed 424242)

2400 Schritte (`dt = 0,05 s`): Schritt avg **0,888 ms**, max **9,281 ms**; **16** abgeschlossene Fahrten, **4** Ebenenwechsel, **4** Parkvorgänge, **6** Blockadeereignisse, **10** Reroutes, max. zusammenhängend blockiert **19,9 s** (< 45 s); Deadlocks 0, Routenschleifen 0, Dauerblockaden 0, normale Wartende 38; Diagnose 0 Fehler/0 Warnungen; Kollisionen/Clamps 0; kein Fahrzeug außerhalb des Netzes; Graph unverändert 2138 Spuren. Speicher: Heap 156,53 → 178,20 MB (+21,67 MB), RSS 333,16 → 354,28 MB (+21,12 MB) ohne erzwungenes GC; externer Speicher konstant 2,09 MB. `ok: true`.

### 9.3 Browser-Smoke (Headless-Chromium, SwiftShader, 1280×860, `debug=1`, 6 Overlays; letzter Lauf)

| Last | FPS | Frame avg / max (ms) | Schritt avg / max (ms) | Draw Calls | Dreiecke | LOD / Heap |
| --- | ---: | --- | --- | ---: | ---: | --- |
| 100 Fahrzeuge (Metropole 71023) | 5,5 | – | 10,3 / 30,0 | 17 | 568.110 | – |
| 500 Fahrzeuge (Industrie- und Hafenstadt Seed 555) | 3,0 | 426,7 / 1218,1 | 18,0 / 84,4 | 182 | 537.012 | 20 nah / 108 mittel / 92 fern / 280 ausgeblendet; JS-Heap 242,23 MB |

Frühere Smokes derselben Suite lagen bei 3,2–4,8 FPS (100 Fahrzeuge) bzw. 2,4–3,0 FPS (500 Fahrzeuge) und 202–347 MB Heap. Der Engpass im Headless-Browser ist der Software-Rasterizer und die Debug-Overlays, nicht die Simulation. Legacy-Render-Probe im Smoke: 436 Calls / 1.033.799 Dreiecke. **Keine Aussage zu realer GPU-Performance möglich.**

### 9.4 Phase-7-Benchmarks (6 Szenarien × 50/100/250/500, 10 s je Last, `dt = 0,05 s`)

Quelle: `docs/reports/phase7-benchmark.json` (24 Läufe). **Alle 24 Läufe:** 0 Diagnosefehler, 0 Warnungen, 0 Deadlocks (erkannt/gelöst), 2/2 Parkhäuser aktiv. Szenario-Kennzahlen (Knoten / Spuren / Kreuzungen): `small` 126/1376/80, `medium` 276/3778/224, `large` 450/6560/396, `highDensity` 326/4558/272, `manyIntersections` 426/6224/369, `multiLevel` 213/2726/161.

| Szenario | 50 Fzg: Schritt avg/p95/max (ms) | 100 Fzg: avg/p95/max (ms) | 250 Fzg: avg/p95/max (ms) | 500 Fzg: avg/p95/max (ms) |
| --- | --- | --- | --- | --- |
| `small` | 0,84 / 2,23 / 11,25 | 1,31 / 2,50 / 6,46 | 3,03 / 5,38 / 11,67 | 6,53 / 11,68 / 20,46 |
| `medium` | 0,85 / 3,23 / 8,15 | 1,00 / 2,08 / 5,15 | 2,14 / 3,01 / 9,48 | 7,14 / 10,16 / 35,34 |
| `large` | 0,39 / 0,46 / 5,86 | 1,14 / 1,44 / 19,28 | 2,90 / 5,41 / 12,93 | 8,04 / 12,79 / 39,22 |
| `highDensity` | 0,42 / 0,52 / 8,10 | 0,93 / 2,83 / 8,11 | 2,93 / 5,45 / 9,34 | 6,29 / 9,49 / 24,18 |
| `manyIntersections` | 0,41 / 0,45 / 5,78 | 0,86 / 1,02 / 6,42 | 2,41 / 3,58 / 11,18 | 6,12 / 9,45 / 53,87 |
| `multiLevel` | 0,52 / 0,82 / 3,86 | 0,94 / 2,93 / 4,79 | 2,19 / 4,17 / 7,43 | 5,54 / 6,89 / 12,83 |

Ergänzend: 30-s-Dauerlauf `medium`/500 (600 Schritte): avg 8,39 ms, p95 14,55 ms, max 76,85 ms, 41.973 Kollisionsprüfungen (0 Warnungen, 0 Clamps), 0 Diagnosefehler, 0 Deadlocks, 174 normale Wartende (130 Signal, 30 Queue, 13 Yield, 1 downstreamBlocked). Debug-Snapshot (500 Fahrzeuge, `multiLevel`) 51,6 ms bei gecachtem statischem Layer. Wegen VM-Schwankungen sind die Werte Orientierung; wiederholte Läufe zeigten z. B. für `small`/`medium` bei 500 Fahrzeugen avg 7,5/7,1 ms.

### 9.5 Historische Referenzläufe (Standardstadt, Seed 42, je 90–180 s)

*Quelle/Stand: historische Referenzläufe der Phasen 4 und 5 (Standardstadt, Seed 42); nicht als JSON in `docs/reports/` gespeichert und nicht Teil des aktuellen Phase-8-Benchmarks. Nur als Vergleichsorientierung zu den aktuellen Werten in 9.1–9.3 gedacht.*

**Phase 4 ohne Pflichtsignale (`signals: false`)** – zeigt reine IDM-/Routingleistung:

| Fzg | Dauer | Ø-Geschw. | Fahrten (Ersatz/Geparkt) | Spurwechsel Start/Fertig | Einfahrten | Reroutes | Blockaden | Deadlocks | Warnungen/Clamps | Ø-Takt | Max. Takt-Sprung |
| ---: | ---: | ---: | --- | --- | ---: | ---: | ---: | --- | --- | ---: | ---: |
| 10 | 180 s | 9,93 m/s | 16 (3/3) | 11 / 11 | 218 | 0 | 0 | 0/0 | 0/0 | 0,12 ms | 1,08 m |
| 50 | 90 s | 7,31 m/s | 22 (4/4) | 30 / 29 | 556 | 5 | 0 | 0/0 | 0/0 | 0,47 ms | 1,08 m |
| 100 | 90 s | 7,58 m/s | 41 (6/7) | 51 / 51 | 1054 | 10 | 2 | 0/0 | 0/0 | 1,23 ms | 1,06 m |

Max. Takt-Sprung ist der größte Positionsunterschied eines Fahrzeugs mit gleicher ID zwischen zwei Takten inkl. Spurwechsel, Parken und Flottenwechsel → kein Teleport. Gesehene Zustände: `driving`, `approachingIntersection`, `changingLane`, `turning`, `yielding`, `parking`, bei 100 zusätzlich `blocked`; Routenschleifen 0; verpasste Spurwechsel 0/5/8 jeweils sicher umgeroutet. Stresstest 300 Fahrzeuge/30 s (nicht Teil der Suite): 0 entfernte Fahrzeuge, 1 Deadlock erkannt und per `replace` gelöst, 0 Warnungen/Clamps, Ø 4,98 ms/Takt.

**Phase 5 mit aktivem Ampelstandard** – zeigt den Effekt fester Phasen (langsamer, mehr Wartezeit, aber sicher):

| Fzg | Dauer | Ø-Geschw. | Fahrten (Ersatz/Geparkt) | Blockaden | Deadlocks | Warnungen/Clamps | Ampel-Halte | Gelb-Halte | Downstream-Blocks | Ein-/Ausfahrten | Max. Wartende (max. Wartezeit) | Ø-Takt / max |
| ---: | ---: | ---: | --- | ---: | --- | --- | ---: | ---: | ---: | ---: | --- | --- |
| 10 | 180 s | 4,55 m/s | 6 (1/1) | 0 | 0/0 | 0/0 | 65 | 16 | 0 | 129 / 122 | 1 (3,4 s) | 0,09 / 5,2 ms |
| 50 | 90 s | 4,35 m/s | 8 (1/1) | 0 | 0/0 | 0/0 | 173 | 42 | 6 | 317 / 317 | 33 (9,2 s) | 0,36 / 6,0 ms |
| 100 | 90 s | 3,49 m/s | 15 (2/2) | 2 | 0/0 | 0/0 | 304 | 85 | 11 | 595 / 593 | 66 (21,0 s) | 0,80 / 5,8 ms |

Keine verwaisten Reservierungen (`staleReleases = 0`), keine Deadlocks/Warnungen/Clamps; 100-Fahrzeug-Lauf mit 2 transienten Blockade-Events und 11 `downstreamBlocked`-Situationen ohne Deadlock aufgelöst. Determinismus: zwei Läufe Seed 12, 10 Fahrzeuge, 30 s → identische Positionen, Geschwindigkeiten, Events, Controller-Zähler und Ampelzustände.

### 9.6 Stadtgenerierung und bekannte Performancegrenzen

*Quelle/Stand: Benchmarkbericht Phase 8 (`generationMs 467,7 ms`), Phase-8-Berichte und frische Node-Einzelmessungen vom 19.12.2026; VM-abhängig.*

- Generierung dauert je nach Variante/Größe typischerweise **0,2–0,5 s** (Metropole im Benchmark 467,7 ms; in frischen Einzelmessungen lagen Standard/Metropole/Gartenstadt/Industrie bei ca. 0,2–0,5 s, abhängig von VM-Last). Phase 7 optimierte große Szenarien von 2,2–2,7 s auf 0,4–0,5 s. 4000-m-Karten mit 16 Vierteln und Anteilen 45 %/35 % wurden valide generiert.
- **Simulation:** Bei 500 Fahrzeugen ~11,6 ms/Schritt (≈86,5 Schritte/s) auf der Metropole; für Echtzeit bei `dt = 0,05 s` werden 20 Schritte/s benötigt (≈4× Reserve in Node). Der Sprung von 250 auf 500 Fahrzeuge ist überproportional (Routing/Interaktionen/Kollisionen).
- **Browser:** Die Software-Rasterizer-Werte (3–5,5 FPS) sind kein Hardware-Maßstab; sichtbare Draw Calls/Dreiecke sind durch LOD/Instancing begrenzt (17–182 Calls, ~0,54–0,57 Mio. Dreiecke). Hardware-GPU-FPS wurden nicht gemessen.
- **Kapazität:** 46 Parkplätze sind bei 500 Fahrzeugen sofort reserviert; alle übrigen Fahrzeuge fahren Straßen-/Bezirksziele. In 10-s-Metropole-Läufen wurden keine Fahrten abgeschlossen; 120 s Gartenstadt erreichten 16 Fahrten.
- **Speicher:** Werte sind Momentaufnahmen ohne erzwungenes GC; Heap/RSS schwanken (z. B. 500 Fahrzeuge Browser 202–347 MB). Ein echtes Speicherleck über > 120 s wurde nicht geprüft.
- **Vergleichbarkeit:** Phase-7- und Phase-8-Benchmarks nutzen unterschiedliche Städte/Seeds und teils unterschiedliche Szenarien; absolute Zahlen nicht direkt gleichsetzen. Debug-Snapshots (z. B. 51,6 ms bei 500 Fahrzeugen) sind teuer und im Viewer gedrosselt.
- **Grenzen des Messumfangs:** keine Läufe mit > 500 Fahrzeugen oder > 120 s, keine Messung mit Hardware-GPU, keine reale Mehrbenutzer-Messung.

## 10. Bekannte Fehler, Einschränkungen, offene Aufgaben und Zukunft

### 10.1 Bekannte Fehler und bewusst belassene Eigenheiten

- **Im getesteten Umfang keine bekannten kritischen oder offenen Fehler.** Die in Abschnitt 8.4 gelisteten Fehler sind behoben und nachgetestet. Das Fehlen kritischer Fehler gilt ausdrücklich nur für den dokumentierten Testumfang (184 Node-Tests, Browser-Smoke, Benchmarks 50–500 Fahrzeuge, 120-s-Langzeit).
- **Legacy-Multiplayer:** Protokoll, Transport, WebRTC/Tracker-Verbindungsaufbau und Reconnect sind in Node getestet; ein echter Live-Multiplayer mit mehreren Geräten/Browsern wurde in Phase 8 nicht geprüft. `server.mjs` blieb unverändert.
- **Nebenstände:** `RuhrCity-Fahrzeugpaket.html`, `RuhrCity.html_Panzer.html`, das separate Drift-Ring-Projekt (`index.html`, `site/`) und die älteren optionalen Smoke-Skripte sind nicht Teil des geprüften Phase-8-Spielpfads. Ihre Funktionsfähigkeit wird hier nicht zugesichert.
- **Legacy-Altverhalten:** Das Legacy-Spiel wurde in Phase 1 verhaltensgleich modularisiert und in Phase 8 nur um die Map-Menü-Weiche erweitert. Nicht durch Phase-8-Tests abgedeckt sind alle denkbaren Legacy-Gameplay-Pfade (z. B. Missionen, Polizei-Verfolgungen, Panzer, Multiplayer, Shops) im Detail; geprüft sind Modul-/Physik-/P2P-Tests und der Browser-Smoke (Start, Fahren, Eingabe, Pause, Rückkehr).

### 10.2 Technische Einschränkungen

- **Zwei getrennte Spielpfade:** Die organische Karte ist ein Verkehrs-Viewer, kein Third-Person-Spielmodus. Legacy-Netz/-KI und neues Netz-/Verkehrssystem sind nicht verbunden; es gibt kein gemeinsames Fahrzeug-, Park- oder Signalsystem mit dem Legacy-Spiel.
- **Kein Savegame:** Spielstände werden nicht gespeichert/geladen. Vorhanden sind nur Einstellungen via localStorage und URL-Zustandssynchronisierung für Karte/Parameter/Debug.
- **Ampeln:** Festzeitsteuerung ohne adaptive Verlängerung oder Grünwellen; Offsets sind konfigurierbar, Standard 0. Ein Ampelkopf je Zufahrtsspur, keine eigenen Pfeilsignale je Bewegung; Mischspur-Linksabbieger sind `permissive`. Unbekannte Spuren/Kreuzungen liefern grün. Keine Fußgänger-/Rad-/Schienen-/ÖPNV-Signale.
- **Kreuzungen/Phasen:** Gierige Konfliktfrei-Färbung garantiert konfliktfreie `protected`-Phasen und konsistente Spurfarben, liefert aber nicht immer die minimale Phasenzahl (z. B. 4 Phasen je Kreisverkehr, 3 bei bestimmten Mischspurkreuzungen). Konfliktschwelle 2,6 m; unbekannte/nichttestierte Sondergeometrien können mehr Reservierungsarbitrierung brauchen. `uturn` ist vorgesehen, wird von den vorhandenen Netzen aber nicht erzeugt. `rampJunction` kommt nur in der Testmap vor.
- **Fahrzeuginteraktion:** Spurwechsel und Zusammenführungen sind gegen Fahrzeuge auf Ziel-/eigener Spur und synchron startende Merges gesichert; es gibt keine Querverkehrs-/Entgegenkomm-Kollision, keine Fußgänger, keine Karosserie-Volumenkollision gegen Wände/Buchtgrenzen. Safety-Clamps sind ein Sicherheitsnetz (in allen Phase-8-Tests 0 Eingriffe).
- **Parken:** Standard-Parkdauer 3 s; danach wird das Fahrzeug entfernt und die nächste Fahrt startet mit neuer ID an einer freien Startspur. Das Parkmanöver ist ein visueller seitlicher Schwenk in die Bucht (kein rückwärts befahrener Buchtpfad, kein Rangieren). 46 Plätze in der Standardstadt begrenzen Parkziele bei hoher Last. Keine Schranken, Torsteuerung, Höhenbegrenzung, Gebühren, Aufzüge, Parkleitsysteme.
- **Ebenen:** Standardstadt nutzt Ebenen -1/0/1; -2 und 2+ sind im Generator/Tests abgedeckt, aber nicht Standard. `layerElevation` ist global fest (-8/-4/0/5/10 m); benutzerdefinierte `levelHeights` eines Garagenaufrufs werden nicht gespiegelt (Auto-Fokus nutzt echte Fahrzeughöhe, manuelle Kamerazielwahl `layerElevation`). Obere Ebenen werden ausgeblendet, untere gedimmt; keine beliebigen Schnittclipping-Ebenen. Beleuchtung nutzt keine physikalischen Lichtquellen/Schatten.
- **Stadtgenerierung:** Spaltenzahl wird bei Platzmangel reduziert (Warnung; tatsächliche Achsen in `layout.mainAxes`/`features`), Gebäudezahl wird bei zu wenig Grundstücken begrenzt (Warnung), Freiflächen-/Infrastrukturanteile sind Zielwerte über ganze Blöcke (Abweichungen > 5 Prozentpunkte zu hoch bzw. < 1 Prozentpunkt zu niedrig erzeugen Warnung), Rampen sind freistehende Verbindungen außerhalb des Außenrings (nicht an Stadtkreuzungen angeschlossen), Fußwege sind reine Datenpfade in Freiflächen (nicht ans Netz/Validator/Kollision angeschlossen), `smallRect`/`largeRect` entstehen auf sehr kleinen Karten kaum, LOD-Schwelle `mapSize × 1.45` ist fest.
- **Browser/Umgebung:** Statische Auslieferung nötig (ES-Module); Legacy-P2P nutzt WebRTC/WebSocket-Tracker und benötigt passende Netzwerkumgebung; `CHROME`/Headless-Smoke ist auf Chromium ausgelegt. Hardware-GPU-FPS, mobile Darstellung und andere Browser sind nicht geprüft.
- **Diagnose/Deadlock:** Unterscheidet echte Deadlocks von normalem Warten heuristisch über Stillstand/Fortschritt/Zeitfenster (`blockedThreshold`, `routeLoopWindow`, `analysisInterval`); überlange Ampelwartezeit ≥ 90 s gilt als `persistentBlock`. Diese Schwellen sind bewusst konservativ, aber keine formale Garantie für jedes denkbare Zufallsszenario.

### 10.3 Ungetestete Funktionen und nicht vollständig unterstützte Edge Cases

- **Hardware/Visuelles:** Reale GPU-FPS und Bildqualität; Screenshot-Review der Startmenü-/Viewer-Optik; Beleuchtung/Schatten auf echter Hardware; Interaktion mit Mausrad/Orbit/Zoom/Ebenenbuttons/Fokuswechsel.
- **Manuelle Bedienung:** Weitergehende Maus-/Tastatur-/Touch-Bedienung und Kamera-Gefühl über die automatisierte `KeyW`-Bewegung im Legacy-Browser-Smoke hinaus; Legacy-Gameplay-Pfade (Missionen, Polizei, Shops, Panzer, Multiplayer live) nicht end-to-end im Browser.
- **Last/Langzeit:** Läufe über 120 s oder mit mehr als 500 Fahrzeugen; Speicherleck-Erkennung mit GC; alle Custom-Parameterkombinationen an Randwerten im Langzeitverkehr; nur Metropole, Gartenstadt und Industrie- und Hafenstadt wurden im Browser durchgespielt (Standard und Custom-Parameter in Node-Tests).
- **Browser/Plattformen:** Andere Browser als Chromium, mobile/kleine Bildschirme, Touch, echte Mehrbenutzer-Sitzungen, Windows-/macOS-spezifische Browser-Smoke-Pfade.
- **Edge Cases:** Sehr dichte Parkhauslast mit 500 Fahrzeugen über längere Zeit; ungewöhnliche manuell erzeugte Netze außerhalb der Templates/Testmap; stark schräge Kreuzungsarme; gleichzeitige Mehrfach-Rampenströme unter Dauerlast (durch Wartelogik/Timeouts abgesichert, aber nicht erschöpfend getestet).

### 10.4 Offene Aufgaben (priorisiert)

| Priorität | Aufgabe | Status / Hinweis |
| --- | --- | --- |
| Hoch | Hardware-GPU-Benchmark und manuelle Sicht-/Bedienprüfung (Startmenü, Viewer, Kamera, Ebenen, Parkhaus) | offen; nur Headless-SwiftShader/DOM/API geprüft |
| Hoch | Langzeit-/Leak-Test > 120 s und Last > 500 Fahrzeuge | offen; aktuelle Grenzen dokumentiert |
| Mittel | Live-Multiplayer-Test mit mehreren Clients | offen; Node-Transport-/P2P-Tests grün |
| Mittel | Custom-Parameter-Matrix mit Langzeitverkehr und Browser-Smoke für alle Varianten | teilweise (Generator-Sweeps + Node-Tests vorhanden) |
| Mittel | Speichern/Laden von Karten-/Simulationszuständen | nicht implementiert (kein Savegame) |
| Mittel | Adaptive Ampeln/Grünwellen, Lückenakzeptanz, optional Pfeilsignale | nicht implementiert; feste Phasen bewusst stabil |
| Niedrig | Dritte-Person-Integration der organischen Karte ins Legacy-Spiel | bewusst nicht umgesetzt; nur als Zukunftsidee |
| Niedrig | Barrierefreiheit/Mobile/Touch, weitere Browser-Tests | offen |

### 10.5 Mögliche zukünftige Erweiterungen

- **Stadtvarianten:** Weitere Presets (z. B. Küstenstadt, Bergstadt, historische Altstadt), teilbare Map-Presets über URL/Datei, Vorschau-Galerie.
- **Verkehrs-KI:** Kooperatives Einfädeln an Rampen/Auffahrten, Fußgänger-/Radverkehr, ÖPNV-Spuren, Lückenakzeptanz, Stauprognose, adaptive Ampelphasen/Grünwellen.
- **Infrastruktur:** Brücken/Tunnel als eigene Layer-Routen, Schranken/Torsteuerung, Lade-/Parkgebühren, größere Parkhäuser für hohe Lasten, ÖPNV-Haltestellen, Aufzüge/Treppenhäuser, Parkleitsystem.
- **Produkt/Qualität:** Savegames, Hardware-GPU-Benchmark, automatisierte Screenshot-/Visuelle Regression, Mobile-/Touch-Steuerung, weitere Browser-Tests, optional eine Third-Person-Einbindung der organischen Karte in das Legacy-Spiel.

### 10.6 Klare Unterscheidung: getestet, implementiert, geplant

| Kategorie | Inhalte |
| --- | --- |
| **Getestet (automatisiert, reproduzierbar)** | Map-Manager/Varianten/URL/Vorschau/Session-Reset; gemeinsame Formularauswertung Startmenü/Viewer; Stadtgenerierung/-validierung mit festen Seeds und Node=Browser-Signatur; Startmenü-Auswahl und Legacy-Spielstart mit Klick und echtem `KeyW` im Browser; organischer Viewer-Start; Map-Wechsel per API/UI; Seed-Neustart; Verkehrstests A–H (Einbahn, große Kreuzung inkl. Räumung pro ID, Parkhaus UG/EG/OG, Tiefgarage, Stau/Deadlock, 120-s-Langzeit); 184 Node-Tests inkl. Physik/Kollision/Signale/Parking/Map/Module/P2P-Transport; Browser-Smoke; Benchmarks 50–500 Fahrzeuge; MD5-Schutz. |
| **Implementiert, teilweise oder nicht abschließend geprüft** | Visuelle Gestaltung von Startmenü/Viewern (funktional im DOM geprüft, nicht visuell begutachtet); echte Hardware-GPU-FPS; weitergehende manuelle Maus-/Fahrzeugsteuerung/Kamera (KeyW automatisiert geprüft); Legacy-Gameplay-Pfade im Browser; Live-Multiplayer; Nutzung aller Custom-Parameter im Langzeitverkehr; übrige Browser; Betrieb auf mobilen Geräten. |
| **Implementiert und getestet, aber bewusst begrenzt** | Organische Karte als Verkehrs-Viewer (kein Third-Person-Modus); feste Ampelphasen; visuelles Parkmanöver; feste globale Ebenenhöhen; 46 Parkplätze; kein Savegame; P2P-Transport in Node getestet, Live-Sitzung offen. |
| **Geplant (nicht umgesetzt)** | Weitere Stadtvarianten, Fußgänger/Rad/ÖPNV, Schranken/Gebühren, Savegames, Third-Person-Integration der organischen Karte, Hardware-/Mobile-Testreihen, adaptive Ampeln, Screenshot-Regression. |

## 11. Anhang: Glossar, Befehle, APIs, Schutzprüfungen, Pflege

### 11.1 Glossar

| Begriff | Bedeutung |
| --- | --- |
| **IDM** | Intelligent Driver Model: Längsführungsmodell für Beschleunigung/Abstand zum Vordermann. |
| **Node / Knoten** | Punkt im Netz (Kreuzungsknoten oder Straßenendpunkt) mit `x`, `z`, `layer`. |
| **Road / Straße** | Verbindung zwischen zwei Knoten mit Typ, Breite, Spurzahl, Tempolimit, Einbahn-Flag, Ebene. |
| **Lane / Spur** | Gerichtete Fahrspur mit Polylinie, Index, Typ, Manövern, Vorgängern/Nachfolgern, Haltelinie, Höhenprofil. |
| **Connection** | Gerichtete Kante zwischen Spuren (`successor`, `laneChange`, `layerTransition`). |
| **Intersection / Kreuzung** | Bereich mit Template, Zufahrten, internen Abbiegespuren und Verbindungen. |
| **Bewegung (Movement)** | Pfad von einer Zufahrtsspur durch interne Spuren zu einer Ausfahrtsspur (links/rechts/geradeaus/special). |
| **Ampelgruppe / Kopf (Head)** | Eine Zufahrtsspur mit genau einem Ampelkopf; alle Bewegungen der Spur teilen sich die Lampenfarbe. |
| **Phase** | Zeitabschnitt einer Kreuzung mit fester Grün-/Gelb-/Räumzeit und zugeordneten Bewegungen. |
| **protected / permissive** | Geschützte Bewegung (kein Konflikt mit anderer grüner Bewegung) bzw. nachgebende Bewegung (`yieldTo`). |
| **Clearance / Räumzeit** | All-Rot-Zeit zwischen Grünphasen zum Räumen der Kreuzung. |
| **Layer / Ebene** | Vertikale Ebene `-2…2+`; Höhen aus `layerElevation`, Rampen mit eigenem Höhenprofil. |
| **RoutingGraph** | Gerichteter Graph aus Spuren und Connections für Routing/Erreichbarkeit. |
| **A*** | Heuristische Kürzeste-Wege-Suche mit Kostenmodell und LRU-Cache. |
| **LRU** | Least Recently Used: Cache mit fester Kapazität (hier 800 Routen, 6 Vorschauen). |
| **Reroute** | Neuberechnung der Route bei Blockade/Stau mit Strafen für Problemspuren. |
| **Deadlock** | Echte gegenseitige/zyklische Blockade oder persistente Nichtfortbewegung; getrennt von normalem Warten. |
| **Reroute/Recycling** | Kontrolliertes Entfernen eines Fahrzeugs am Ort und Neustart eines neuen Fahrzeugs mit neuer ID an freier Startspur. |
| **Safety-Clamp** | Sicherheitsnetz, das ein Fahrzeug bei drohender Überlappung zurücksetzt; Zielwert 0. |
| **Seed / Signatur** | Startwert der deterministischen Generierung bzw. gerundeter Hash der generierten Stadt (`city-…`). |
| **Purity** | Import-/Inhaltsregeln, die Kernmodule frei von Three.js, DOM, Spielmodulen und Rasterannahmen halten. |
| **LOD** | Level of Detail: vereinfachte Darstellung je Entfernung (Stadtviertel, Fahrzeuge, Debug-Labels). |
| **InstancedMesh** | Three.js-Technik, viele gleiche Objekte in wenigen Draw Calls zu zeichnen. |
| **SwiftShader** | Software-GL-Renderer in Headless-Chromium; Messwerte sind keine Hardware-FPS. |
| **P2P / WebRTC** | Peer-to-Peer-Multiplayer des Legacy-Spiels über WebRTC-Datenkanäle und WebSocket-Tracker. |

### 11.2 Seiten, URL-Parameter und Debug-Kurzreferenz

| Seite | Zweck | Wichtige URL-Parameter |
| --- | --- | --- |
| `RuhrCity/RuhrCity.html` | Legacy-Spiel + Startmenü mit Map-Auswahl | `map=legacy\|organic`, `variant`, `seed`, organische Parameter (`mapSize`, `roadDensity`, `districtCount`, `buildingCount`, `averageBuildingHeight`, `mainRoads`, `sideRoads`, `openSpaceShare`, `infrastructureShare`), `mapMenu=1` |
| `RuhrCity/traffic-sim.html` | Organischer Verkehrs-Viewer | `map=organic`, `variant`, `seed`, organische Parameter, `vehicles`, `paused`, `speed`, `layer=auto\|-2..2`, `follow=0/1`, `focus=<vehicleId>`, `debug=1`, `debugLayers=<ids>`, `debugLayer=<n>`, `debugFocus=<kind>:<id>` |
| `RuhrCity/organic-city.html` | Stadtgenerator-Viewer | `variant`, `seed`, `zoom`, `azimuth`, `polar`, `lanes=1` |
| `RuhrCity/network-testmap.html` | Phase-2-Testmap | keine Pflichtparameter; Ebenenumschaltung im HUD |

**Debug-Overlay-IDs:** `roads`, `lanes`, `intersections`, `traffic`, `signals`, `parking`. **Viewer-Panel:** Fahrzeugzahl/Seed/Pause/Geschwindigkeit, Kartenauswahl mit Vorschau, Layer- & Kamera-Buttons, Debug-Panel, Diagnose, Statistik, Render-Info. **Legacy-Pause:** `#pmResume`, `#pmControls`, `#pmSettings`, `#pmMap`, `#pmLeave`.

### 11.3 Berichte und Reproduktion

| Bericht | Erzeugung | Inhalt |
| --- | --- | --- |
| `docs/reports/phase8-testreport.json` | `node tests/phase8-run.mjs` | Gesamtstatus, Dauer, Node-Suite (184), Reproduzierbarkeit, Browser-Smoke-Referenz, Benchmark-Referenz, Fehlerliste |
| `docs/reports/phase8-browser-smoke.json` | `node tests/phase8-browser-smoke.mjs` (bzw. im Runner) | Checks (Legacy-Menü/Spiel, Rückkehr, organische Auswahl, Viewer, Wechsel, Neustart) und Messwerte |
| `docs/reports/phase8-benchmark.json` | `node tests/phase8-benchmark.mjs` | Stadtkennzahlen, Lasten 50/100/250/500, 120-s-Langzeit, Speicher, Diagnose/Deadlocks |
| `docs/reports/phase7-benchmark.json` | `node RuhrCity/src/tools/benchmark.js --scenario=all --loads=50,100,250,500 --seconds=10 --json=…` | 24 Läufe über 6 Szenarien |

**Chrome/Smoke-Umgebung:** `CHROME` setzt den Browserpfad; sonst nutzt der Smoke den Headless-Chromium-Standardpfad bzw. unter Windows `C:/Program Files/Google/Chrome/Application/chrome.exe`. Auf der Linux-Testumgebung werden `LD_LIBRARY_PATH` (Sysroot-Bibliotheken) und `FONTCONFIG_FILE` nur gesetzt, wenn die Pfade existieren. Der Smoke nutzt CDP über einen freien lokalen Port und einen eigenen HTTP-Server; keine externen Dienste nötig.

### 11.4 Geschützte Dateien und Prüfwerte

| Prüfung | Erwartung | Test/Werkzeug |
| --- | --- | --- |
| `RuhrCity/src/game/vehicles.js` (gesamte Datei) | MD5 `4c868a694c9c077144320bc443c3883b` | `md5sum RuhrCity/src/game/vehicles.js` |
| CAR-PHYSICS-Block in `vehicles.js` | MD5 `88479408b85d6b123c67321edb7d76a6`; Test schneidet `html.slice(indexOf('// <<< CAR PHYSICS'), indexOf('// CAR PHYSICS >>>'))` | `tests/ruhrcity-physics.test.mjs` (14 Tests) |
| Legacy-Spielmodule | genau 32 Domänenmodule in `src/game/` (ohne `boot.js`/`context.js`), in `src/main.js` in fester Reihenfolge installiert | `tests/ruhrcity-modules.test.mjs` (10 Tests) |
| Purity Kernmodule | keine verbotenen Imports/DOM/Three.js/Spielmodule/Rasterbegriffe; `signal-system.js` nur `traffic-signals.js`/`lane-geometry.js` | `tests/map-testmap.test.mjs`, `tests/city-generator.test.mjs`, `tests/traffic-routing.test.mjs`, `tests/phase8-integration.test.mjs` |
| `server.mjs` | in Phase 8 unverändert; nicht Teil der neuen Verkehrssimulation | Versionskontrolle/Review |

### 11.5 Änderungsprotokoll dieses Dokuments

| Datum | Version | Änderung |
| --- | --- | --- |
| 19.12.2026 | 2.0 | Konsolidierung aller Phasen 1–8 zu einer zentralen technischen Dokumentation: Architektur, Dateiverzeichnis, Systeme, Schnittstellen, Abhängigkeiten, Architekturentscheidungen, Tests/Fehlerhistorie, Performance, Grenzen, offene Aufgaben, Zukunft, Glossar und Pflegeanleitung; Abgleich mit dem implementierten Stand und den finalen Berichten (184/184 Tests, Browser-Smoke ok, Reproduzierbarkeit identisch). |

**Abschlussstand:** Phase 8 ist implementiert, getestet und dokumentiert. Die zentrale Suite (`node tests/phase8-run.mjs`) ist grün: **184/184 Node-Tests**, Browser-Smoke `ok: true`, Reproduzierbarkeit identisch, Gesamtlauf 100,3 s; Benchmark 50–500 Fahrzeuge und 120-s-Langzeit `ok: true`. Im getesteten Umfang sind keine kritischen Fehler bekannt. Offene Punkte betreffen ausschließlich die in Abschnitt 10.3/10.4 genannten, nicht abschließend geprüften Bereiche (insbesondere Hardware-GPU-/Manuellprüfung, längere/größere Lasten, Live-Multiplayer und fehlendes Savegame).

