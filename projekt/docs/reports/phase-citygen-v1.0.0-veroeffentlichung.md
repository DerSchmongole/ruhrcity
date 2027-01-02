# Phase Stadtgenerierung 1.0.0 – Veröffentlichung und visuelle Integration in RuhrCity (30.12.2026)

## 1. Ergebnis

Die organisch generierte Stadt ist jetzt als nachvollziehbare, versionierte Stadtgenerierungs-Version **1.0.0** (`ruhrcity-citygen-1.0.0`, Stand 2026-12-30) im verknüpften GitHub-Repository `DerSchmongole/ruhrcity` veröffentlicht und im bestehenden Spiel **RuhrCity** visuell nutzbar:

- Das Startmenü (`RuhrCity.html`) zeigt die Stadtversion und erzeugt die 2D-Vorschau mit exakt derselben Variante wie die 3D-Ansicht.
- **ORGANISCHE STADT STARTEN** öffnet die bestehende 3D-Stadtansicht `traffic-sim.html` (Map-Manager + Stadtgenerator + TrafficSimulation + Three.js-Viewer). Die gewählte Stadt wird tatsächlich geladen, als 3D-Stadt mit Straßen, Gebäuden, Ampeln, Parkhäusern, Ebenen und Live-Verkehr dargestellt und ist mit Maus/Tastatur erkundbar.
- Neuer Button **Stadtübersicht** in der 3D-Ansicht: zeigt die ganze Stadt von schräg oben, unabhängig vom Fokusfahrzeug. **Fokus wechseln**, **Folgen**, manuelle Ebenenwahl und **Karte laden** verlassen die Übersicht wieder.
- Die **Legacy-Grid-Stadt** bleibt im Startmenü unverändert auswählbar und startet weiterhin wie zuvor.
- Geschützte Fahrzeugphysik-, Server- und Stadtkerndateien wurden nicht geändert; die Hash-Sperren in `tests/city-phase2a.test.mjs` sind grün.

## 2. Ausgangsstand (geprüft)

- Lauffähige organische Stadt: `traffic-sim.html` mit allen vier Presets des Stadtgenerators; alle vier Städte wurden mit `validation.valid: true` erzeugt (Node und Chrome, siehe Tabelle).
- Legacy-Grid läuft inline im 32-Modul-Spiel; der Startmenü-Punkt **Legacy-Grid** und der Kartenwechsel `?mapMenu=1` funktionieren.
- Festgestellter Fehler im Ausgangsstand: `map-manager.getMapPreview()` und `traffic-viewer.loadCity()` riefen `generateCity({ ...selection.params })` ohne `variant` auf. Presets wie Gartenstadt oder Industrie- und Hafenstadt wurden dadurch mit den Metropole-Parametern als „Organische Stadt“ erzeugt (z. B. Gartenstadt: 401 statt 445 Straßen, 2016 statt 2235 Spuren). Vorschau und 3D-Ansicht waren zudem nicht garantiert dieselbe Stadt.
- Der Generator ist je JavaScript-Engine deterministisch, aber nicht engine-übergreifend byteidentisch (unterschiedliche Gleitkomma-Ergebnisse der V8-Builds). Die Signaturen werden deshalb für Node.js und Chrome getrennt dokumentiert.

## 3. Versionierte Stadtgenerierungs-Version 1.0.0

| Bestandteil | Inhalt |
| --- | --- |
| Versionsmodul | `RuhrCity/src/releases/city-release.js` – `CITY_GENERATION_ID = 'ruhrcity-citygen-1.0.0'`, `CITY_GENERATION_VERSION = '1.0.0'`, `CITY_GENERATION_RELEASED_AT = '2026-12-30'`, `CITY_GENERATION_BASE = 'Phase 2C-3 WP2-2G-7H (G1 Variante A)'`, Liste der vier Städte; DOM-, Three.js- und spielunabhängig |
| Prüfmanifest | `RuhrCity/releases/citygen-v1.0.0.json` – Schema `ruhrcity.citygen.release/1`, SHA-256 und Größe aller Generator- und Integrationsdateien, Sollwerte je Stadt für Node.js und Chrome, Einstiegspunkte, Hinweis zur Engine-Abhängigkeit |
| Release-Beschreibung | `RuhrCity/releases/README.md` |
| Release-Tag | GitHub-Release `citygen-v1.0.0` mit den Release-Notizen und Verweisen auf Manifest, Bericht und Live-Website |

### Die vier Städte dieser Version

| Stadt | Variante | Seed | Größe | Knoten (Node 24.14.1 / V8 13.6.233.17) | Chrome 159.0.8154.113 / V8 15.9.128.73 |
| --- | --- | --- | --- | --- | --- |
| Organische Stadt | `standard` (Standardparameter) | 20261218 | 1700 m | `city-eb0ea0bc`: 722 Straßen, 4027 Spuren, 402 Kreuzungen, 199 Blöcke, 850 Gebäude, 10 Viertel, 2 Parkhäuser/46 Plätze | `city-864fa121`: 722 Straßen, 4031 Spuren, 402 Kreuzungen, 199 Blöcke, 850 Gebäude, 10 Viertel, 2 Parkhäuser/46 Plätze |
| Ruhr-Metropole | `metropolis` | 71023 | 1900 m | `city-117b5b9e`: 739 Straßen, 3931 Spuren, 413 Kreuzungen, 205 Blöcke, 950 Gebäude, 11 Viertel, 2 Parkhäuser/46 Plätze | `city-b41b5f5f`: 739 Straßen, 3933 Spuren, 413 Kreuzungen, 205 Blöcke, 950 Gebäude, 11 Viertel, 2 Parkhäuser/46 Plätze |
| Gartenstadt | `gardenCity` | 42017 | 1500 m | `city-aeb261f0`: 445 Straßen, 2235 Spuren, 217 Kreuzungen, 107 Blöcke, 520 Gebäude, 8 Viertel, 2 Parkhäuser/46 Plätze | `city-f7d9d015`: 445 Straßen, 2234 Spuren, 217 Kreuzungen, 107 Blöcke, 520 Gebäude, 8 Viertel, 2 Parkhäuser/46 Plätze |
| Industrie- und Hafenstadt | `industryHub` | 90311 | 2200 m | `city-ff322636`: 1240 Straßen, 6971 Spuren, 747 Kreuzungen, 372 Blöcke, 650 Gebäude, 9 Viertel, 2 Parkhäuser/46 Plätze | `city-92754430`: 1240 Straßen, 6971 Spuren, 748 Kreuzungen, 372 Blöcke, 650 Gebäude, 9 Viertel, 2 Parkhäuser/46 Plätze |

Alle acht Läufe (4 Städte × 2 Engines): `valid: true`, 0 Fehler, 0 Warnungen. Der Generator selbst (`city-generator.js`, `city-parameters.js`, `organic-road-generator.js`) und alle Dateien in `RuhrCity/src/city/` blieben unverändert.

## 4. Integration in vorhandene Systeme

Geändert bzw. ergänzt wurden nur die Karten-/Viewer-Schicht und die neue Release-Datei; keine parallele Architektur, keine Änderung an `RuhrCity/src/city/`, `RuhrCity/src/game/`, `src/main.js`, `src/game/vehicles.js`, `server.mjs`, `RuhrCity.html` oder `traffic-sim.html` (Nachtrag 30.12.2026: Startbildschirm und Fahrmodus „Selbst fahren“ erweiterten danach `map-menu-ui.js`, `traffic-viewer.js`, `traffic-sim.html` und `styles/main.css`; siehe `docs/reports/phase-start-fahrmodus.md` und Abschnitt 33 der Projektdokumentation):

- `RuhrCity/src/releases/city-release.js` (neu): Versionskonstanten und Städteliste.
- `RuhrCity/src/maps/map-manager.js`: organische Auswahl trägt `cityVersion` und `cityReleaseId`; neue exportierte Funktion `buildOrganicGenerationInput(selection, extra)` setzt bei Preset-Parametersätzen den Variantenschlüssel (nicht bei `standard`/`custom` und nicht bei benutzerdefinierten Parametersätzen); `getMapPreview()` nutzt sie.
- `RuhrCity/src/maps/map-menu-ui.js`: Anzeige „Stadtversion 1.0.0“ in Kartenstatistik, Untertitel der organischen Karte und Vorschauhinweis.
- `RuhrCity/src/traffic/traffic-camera.js`: optionaler Parameter `overviewCamera` in `cameraTargetForLayer()` (Standard `false`, bestehende Aufrufer unverändert); Übersicht: Zentrum, Distanz `mapSize * 1.02`, Polarwinkel 0,6.
- `RuhrCity/src/traffic/traffic-viewer.js`:
  - `loadCity()` erzeugt die Stadt mit `buildOrganicGenerationInput(selection, { widthMode })` – Vorschau und 3D-Ansicht sind damit dieselbe Variante.
  - Kopf „Ruhr City · Stadtansicht“ mit Stadtversion; Version in Kartenzeile, Vorschauhinweis, Hilfe, Infozeile.
  - Neuer Button **Stadtübersicht** (aktiver Zustand hervorgehoben); `state.overviewCamera`; `onShowOverview()` setzt Übersicht, beendet Folgen, setzt Ebene auf Automatik, startet Kameraübergang und synchronisiert die URL (`follow=0`).
  - `onToggleFollow(true)`, manuelle Ebenenwahl und `Fokus wechseln` beenden die Übersicht; `startSim()` setzt sie zurück.
  - API `window.__RUHR_VIEWER__`: neu `showOverview()`, `isOverviewCamera()`; `getMapInfo()` und `window.__RUHR_TRAFFIC__.map` enthalten `cityVersion`, `cityReleaseId`, `cityReleaseDate`; `getCameraState()` liefert `overviewCamera`.
- Unverändert bei diesem Stand: `traffic-sim.html` (genau eine Skriptreferenz `src/traffic/traffic-viewer.js`), `RuhrCity.html`, `map-preview.js`, Startmenü-Ablauf über `session.js`/`lifecycle.js`, alle 32 Spielmodule.

**Nachtrag (30.12.2026):** Die Angaben zu `traffic-sim.html` und zum Startmenü gelten für den Stand der Stadtversion 1.0.0. Danach wurden der dreistufige Startbildschirm (Hauptmenü → Stadt wählen → Einstellungen) und der Fahrmodus „Selbst fahren“ (`play=1`) ergänzt (`map-menu-ui.js`, `traffic-viewer.js`, `traffic-sim.html`, `styles/main.css`, neues `drive-model.js`); `RuhrCity.html`, `map-preview.js`, `src/city/*`, alle 32 Spielmodule und die Fahrzeugphysik blieben unverändert. Siehe `docs/reports/phase-start-fahrmodus.md` und Abschnitt 33 der Projektdokumentation.

## 5. Tests und visuelle Prüfung

### Node-Tests (30.12.2026, Node.js v24.14.1)

`node --test --test-concurrency=4 tests/city-release.test.mjs tests/phase8-integration.test.mjs tests/city-phase2a.test.mjs tests/ruhrcity-modules.test.mjs tests/ruhrcity-physics.test.mjs`

- **49/49 Tests bestanden, 0 Fehler** (Dauer ca. 43 s).
- `tests/city-release.test.mjs` (neu, 9 Tests): Version/Metadaten, DOM-/Three.js-Freiheit des Release-Moduls, Manifest-Schema und SHA-256/Größen aller Generator- und Integrationsdateien, Node-/Browser-Sollwerte, Node-Generierung aller vier Städte gegen das Manifest, Variantendurchreichung in der Vorschau (Gartenstadt 445 Straßen/2235 Spuren, Metropole unverändert, `custom`/`standard` ohne Preset-Variante), Legacy-Auswahl unverändert, Kamera-Übersicht und Default-Verhalten, Viewer-/Menü-Verdrahtung.
- `tests/city-phase2a.test.mjs`: Hash-Sperren für Spielmodule, `RuhrCity.html`, `src/main.js`, `src/game/vehicles.js`, `src/city/*` (14 Dateien), `mapFiles` und Purity sind grün.
- `tests/phase8-integration.test.mjs`, `tests/ruhrcity-modules.test.mjs`, `tests/ruhrcity-physics.test.mjs`: grün (Map-Manager/Viewer-Integration, Modulgraph mit 32 Spielmodulen, Fahrzeugphysik).

### Browser-Smoke (`node tests/phase8-browser-smoke.mjs`, Chrome 159 Headless/SwiftShader)

- **Exit 0, `ok: true`, `errors: []`** (ca. 93 s); Bericht: `docs/reports/phase8-browser-smoke.json`.
- Geprüft: Legacy-Grid im Startmenü wählbar und gestartet (`running: true`, 41 Fahrzeuge, 81 Verkehrsknoten), Rückweg ins Startmenü (`?mapMenu=1`), organische Auswahl (Ruhr-Metropole, Seed 71023, Vorschau), Start in die 3D-Ansicht (100 Fahrzeuge, organische Karte, `roads >= 100`, `lanes >= 1000`, Parkhäuser/Parkplätze, Ampeln), Wechsel im Viewer auf Industrie- und Hafenstadt (UI „Karte laden“ → Seed 90311, Größe 2200, Vorschau/3D konsistent), „Neu starten“ mit Seed 555, 500-Fahrzeuge-Lauf ohne Fehler.

### Eigene visuelle Prüfung (Chrome 159 Headless, SwiftShader, 1400×900)

Ablauf: Startmenü → **Organische Großstadt** wählen → **ORGANISCHE STADT STARTEN** → 3D-Ansicht (Folgen) → **Stadtübersicht** → Variante **Gartenstadt** über „Karte laden“. Screenshots in `docs/reports/phase-citygen-v1.0.0/` (in diesem Lauf angesehen):

1. `01-startmenue-organisch.jpg` – Startmenü mit Auswahl „Organische Großstadt“ (Ruhr-Metropole, 1900 × 1900 m, Seed 71023, Stadtversion 1.0.0), 2D-Vorschau (739 Straßen, 413 Kreuzungen, 2 Parkhäuser), Hinweis „Stadtversion 1.0.0 · 3D-Stadtansicht mit Live-Verkehr …“; Legacy-Grid-Karte weiterhin sichtbar.
2. `02-3d-ansicht-folgen.png` – 3D-Stadtansicht „Ruhr City · Stadtansicht“ mit Ruhr-Metropole: Straßen, Gebäudeblöcke, Ampeln, Fahrzeuge, Panel mit Version, Karte, Vorschau, Varianten-/Seed-Auswahl und Simulationssteuerung; 19 Draw Calls, ca. 712.000 Dreiecke, 100 Fahrzeuge, `valid: true`, keine Seitenfehler.
3. `03-3d-ansicht-stadtuebersicht.png` – nach Klick auf **Stadtübersicht**: die gesamte Ruhr-Metropole (alle Viertel, Straßennetz, Parkhaus im Süden) von schräg oben im Blick; Panel zeigt „Aktive Ebene: EG · Höhe 0.0 m · Stadtübersicht“ und „Stadtübersicht aktiv · Fokus: veh-1“; `overview: true`, `follow: false`, Kamera Distanz ca. 1901 m, Polarwinkel 0,605.
4. `04-3d-ansicht-gartenstadt.png` – nach Variantenwechsel auf **Gartenstadt** (Seed 42017, 1500 m): 3D-Ansicht der Gartenstadt (445 Straßen, 2234 Spuren, 217 Kreuzungen, 520 Gebäude, `valid: true`, Signatur `city-f7d9d015`), URL `?vehicles=100&layer=auto&follow=0&map=organic&variant=gardenCity&seed=42017`, keine Seitenfehler.

Zusätzlich geprüft: Nach dem Wechsel von der Übersicht in eine neue Karte ist `overviewCamera` zurückgesetzt (`false`) und die Folgen-Kamera wieder aktiv.

## 6. Veröffentlichung auf GitHub

- Repository: `DerSchmongole/ruhrcity`, Branch `main`; Website: https://derschmongole.github.io/ruhrcity/
- Veröffentlichung über den vorhandenen Projekt-Workflow „RuhrCity hochladen“ (`.github/workflows/sync.yml`): Archiv mit dem vollständigen bisherigen Projektbestand plus den Änderungen dieser Version; der Workflow prüft Pflichtdateien, HTML-Referenzen und Modulgraphen aller vier Seiten, übernimmt die Website in den Repo-Stamm und das Projekt nach `projekt/`.
- Release: `citygen-v1.0.0` (GitHub-Release mit Release-Notizen; Tag auf `main`).
- Nachweise (Commit, Workflow-Lauf, Live-Prüfung): Abschnitt 7.

## 7. Nachweise der Veröffentlichung (Stand 30.12.2026, UTC)

- **Upload Stadtversion 1.0.0:** Workflow „RuhrCity hochladen“ per `workflow_dispatch`, Lauf **#25** (22:15:38Z–22:16:17Z, **success**), Commit **`a22a6341019d1a98613611e517e3668053f7ca2b`** (22:16:13Z, 122 Dateien). Dieser Commit enthält die Stadtgenerierung 1.0.0 (Generator, Fassade/Viewer, Manifest, `city-release.js`, Bericht, Screenshots) und zugleich den inzwischen ergänzten dreistufigen Startbildschirm sowie den Fahrmodus „Selbst fahren“ (siehe `docs/reports/phase-start-fahrmodus.md`, Abschnitt 33 der Projektdokumentation). Frühere Läufe #22–#24 waren an abgelaufenen Download-Tunneln gescheitert.
- **GitHub Pages:** Build **#31** für `a22a6341`, abgeschlossen 22:17:10Z, **success** (früherer Build #30: 21:23:09Z, success für `c817f4b1`).
- **README (Repo-Stamm):** Commit `afece6379e0e655807fbfc328f658f1579ad454b` (22:22:18Z) ergänzt den Abschnitt „Stadtgenerierung 1.0.0 und Fahrmodus“; der Abschnitt „Stadtgenerierung 1.0.0“ stammt aus Commit `c817f4b12078d0040bb4cd2fdbae0cc71e954c89` (18:28:07Z).
- **Release:** `citygen-v1.0.0`, angelegt 30.12.2026 22:22:18Z (ID 504588693, Tag auf `a22a6341`) mit Release-Notizen (Start, Fahrmodus, Legacy-Grid, Manifest-Link). Der Release-Trigger startete Lauf #26, der das Release-Asset `ruhrcity.zip` erwartet und ohne Asset fehlschlägt; das Projekt wurde über Lauf #25 hochgeladen.
- **Live-Prüfung (HTTPS-Abruf nach Pages-Build #31):** https://derschmongole.github.io/ruhrcity/ liefert `traffic-sim.html` (SHA-256 `05f48f36…`), `src/maps/map-menu-ui.js` (`2e3b1ea4…`), `src/traffic/drive-model.js` (`3e18f59f…`), `src/traffic/traffic-viewer.js` (`48bbb1e0…`), `styles/main.css` (`e24251cc…`) und `projekt/RuhrCity/releases/citygen-v1.0.0.json` (`ff806d8d…`) mit HTTP 200 und bytegleich zum lokalen Stand; `RuhrCity.html` blieb unverändert (`34b7a49f…`). Headless Chrome auf der Live-Startseite zeigt den neuen Startbildschirm (`data-step="home"`, Singleplayer/Multiplayer/Einstellungen, „ORGANISCHE STADT SPIELEN“). Die visuelle Prüfung der 3D-Ansicht und der Stadtübersicht erfolgte vor der Veröffentlichung lokal (Abschnitt 5) auf demselben Dateistand.
- **Doku-Nachtrag:** Diese Nachweise wurden nach Upload 1 ergänzt und in einem zweiten `workflow_dispatch`-Lauf desselben Workflows veröffentlicht (die Angaben zu Lauf #25, Commit `a22a6341` und Pages #31 bleiben gültig).
- Manifest-Link auf der Website: https://derschmongole.github.io/ruhrcity/projekt/RuhrCity/releases/citygen-v1.0.0.json (im Repo `projekt/RuhrCity/releases/citygen-v1.0.0.json`; ein Root-Ordner `releases/` wird vom Workflow nicht angelegt).

## 8. Grenzen und Hinweise

- Der Generator ist nicht engine-übergreifend byteidentisch; Signaturen/Lane-Zahlen können zwischen Node.js und Chrome minimal abweichen (dokumentiert im Manifest). Innerhalb derselben Engine ist die Erzeugung deterministisch.
- `RuhrCity/src/houses/` (ca. 1,6 GB) ist nicht Teil des GitHub-Repositorys und wurde nicht hochgeladen; die Website ist ohne diesen Ordner lauffähig.
- Keine Änderung an Fahrzeugphysik, Serverdateien, Legacy-Spielmodulen, `RuhrCity.html`, `traffic-sim.html` oder `src/city/*` (Nachtrag 30.12.2026: `traffic-sim.html` und `map-menu-ui.js` wurden später für den Fahrmodus und den dreistufigen Start erweitert; unverändert blieben Fahrzeugphysik, Serverdateien, Legacy-Spielmodule, `RuhrCity.html` und `src/city/*`).
- Die bestehende Vorgabe „keine Commits/Pushes außerhalb dieses Auftrags“ bleibt eingehalten: Veröffentlicht wurde ausschließlich diese Stadtversion im verknüpften Repository.
