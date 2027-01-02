# Ruhr City

Spielbar unter: https://derschmongole.github.io/ruhrcity/

Weitere Seiten:

- Verkehrssimulation: https://derschmongole.github.io/ruhrcity/traffic-sim.html
- Netzwerktestkarte: https://derschmongole.github.io/ruhrcity/network-testmap.html
- Organische Stadt: https://derschmongole.github.io/ruhrcity/organic-city.html

## CityGen 1.2.1 – Stadtmorphologie und Gebäudegrundrisse (Building-Plan 1.2.2, Stand 02.01.2027)

- **Morphologie:** Kernblockrand-Reihen (`coreRow`), Blockhöfe, Platzparzellen, größere Außenwohn-, Industrie-, Logistik- und Gewerbegrundstücke sowie Gebäudeproportionen nach Variantenprofilen (Parcel-Plan 1.2, Morphologie 1.2.1). Stadtgenerierung 1.0.0, `city.signature`, `RuhrCity.html`, `src/city/*`, Fahrmodell und geschützte Fahrzeug-/Seitendateien bleiben unverändert.
- **Gebäudegrundrisse:** Reines Modul `complex-fit.js` (18 Layouts, Funktionsdecken, Ladezonen/Dienstbänder, Adaptive-Suche); `building-generator.js` nutzt es für gedrehte Rahmen, mehrteilige Komplexe, Yard/Ladezone/Rangieren/Lager und Park-Fallback. Schlussrunde: Zeilen zuerst als geschlossenes Rechteck (zu flache Eck-Baufenster werden reguläre Kerngebäude), Gewerbe-Rückfallgrundstücke (`standardLot`) mit erweitertem Baufenster-Seitenverhältnis, Einrichtungs-Hallen-Zielfaktor 0,50 (Hub 0,60) innerhalb unveränderter Funktionsdeckel.
- **Kennzahlen Node.js (Standard / Metropole / Gartenstadt / Hub):** 1.238 Gebäude, 456.905,16 m² Baufläche, 1.356.436,89 m² Geschossfläche; reguläre Hallen ≥ 60 % Baufenster 0,931 / – / 1,000 / 1,000 (Ziel 0,80); Einrichtungen 0,578 / 0,637 / 0,566 / 0,569 (Ziel 0,55); funktionale Freifläche 0,691 / – / 0,678 / 0,711 (100 % ≥ 55 %); Gewerbe ≥ 60 % Baufenster 0,727 / 0,974 / 0,905 / 0,901 (Ziel 0,70); 2.4 A Zeilendeckung 0,625–0,627 / 0,740–0,742 / 0,601–0,603 / 0,679–0,681; Zeilentiefe 11,17 / 13,37 / 11,17 / 12,27 m; 19 von 1.257 bebaubaren Grundstücken unbebaut. Signaturen `build-9fa06884`, `build-b21b404e`, `build-61eaf422`, `build-88227072`; deterministisch je Seed.
- **Chrome (Headless 159):** alle 2.5-E-Ziele erfüllt (Einrichtungen 0,577 / 0,628 / 0,573 / 0,552; Hallen 0,909 / – / 1,000 / 1,000; Gewerbe 0,745 / 0,896 / 0,722 / 0,893), Zeilentiefe in den Bändern; offen nur 2.4 A Zeilendeckung in Standard/Gartenstadt.
- **Offen:** Nur 2.4 A Zeilendeckung in Standard und Gartenstadt (Widerspruch zum 2.5-B-Deckungsband; Parzellentiefe begrenzt geometrisch auf ~0,628/0,605); steht als Todo-Test und `morphology.targets.knownUnmetTargets` im Manifest, nicht als erreicht. Dünne Reserven: Chrome-Hub-Einrichtungen 0,552 und Freiraumfaktor 1,4025.
- **Tests und Belege:** 89 Node-Tests, 88 bestanden, 0 Fehler, 1 Todo (279,9 s); Browser-Smoke `ok: true`, `errors: []`, 15 Gruppen; 17 Screenshots gesichtet; unabhängiger Audit einmalig durchgeführt und Befunde bereinigt. Manifest: https://derschmongole.github.io/ruhrcity/projekt/RuhrCity/releases/citygen-v1.2.1.json (im Projekt `RuhrCity/releases/citygen-v1.2.1.json`; historische Manifeste 1.0.0/1.1.0/1.2.0 bleiben erhalten). Bericht: `projekt/docs/reports/phase-citygen-v1.2.1-gebaeudegrundrisse.md`, Morphologie: `projekt/docs/reports/phase-citygen-v1.2.1-stadtmorphologie.md`, Screenshots: `projekt/docs/reports/phase-citygen-v1.2.1/`.
- **Prüfung (im Ordner `projekt/`):** `node --test tests/city-release.test.mjs tests/city-morphology.test.mjs tests/building-plan.test.mjs tests/parcel-plan.test.mjs tests/drive-model.test.mjs tests/phase8-integration.test.mjs tests/city-phase2a.test.mjs tests/ruhrcity-modules.test.mjs tests/traffic-routing.test.mjs tests/ruhrcity-physics.test.mjs`, Browser-Smoke `node tests/phase8-browser-smoke.mjs`.
- **Spielbar:** https://derschmongole.github.io/ruhrcity/ (GitHub Pages baut nach dem Commit neu).

## CityGen 1.2 – Organische Gebäudeplatzierung und Stadtbebauung (31.12.2026)

- **Gebäude auf Grundstücken:** Jedes bebaubare Grundstück erhält höchstens ein Gebäude (Building-Plan 1.2) mit neun Typen (Einfamilienhaus, Mehrfamilienhaus, Wohnblock, Bürogebäude, Geschäft, Supermarkt, Industriehalle, Lagerhalle, öffentliches Gebäude) und sechs Formen (Rechteck, L, T, U, Innenhof, Campus; 43 % keine reinen Rechtecke). Baukörper und Hülle liegen im Grundstück und Baufenster, ohne Überlappung mit Straßen, Nachbargrundstücken oder anderen Gebäuden; Grundstück, Baufenster und Gebäudefläche bleiben getrennte Daten und Geometrien. Stadt (1.0.0) und Grundstücksplan (1.1) bleiben unverändert.
- **Zonen, Abstände, Freiraum:** Größen, Geschosse (1–8, bis 30 m) und Dichte folgen der Zone; Gebäude orientieren sich an Straße und Grundstücksgrenze. Vor-/Seitenabstände, Vorgärten, Parkflächen (298 Gebäude, 3.732 Stellplätze), Zufahrten (542) und Innenhöfe (110) werden geprüft. Einrichtungen (Universität, Krankenhaus, Schule, Kindergarten, Bahnhof, Verwaltung, Supermärkte, Einkaufszentrum, Logistikzentrum, Industriepark) sind vollständig bebaut (96/96); 26 von 1.045 bebaubaren Grundstücken bleiben wegen schmaler Baufenster unbebaut (Grund „keine passende Form im Baufenster“).
- **Kennzahlen (Node.js, vier Städte):** 1.019 Gebäude, 285.195 m² Baufläche, 905.911 m² Geschossfläche; Signaturen `build-e178b838`, `build-43d05ae1`, `build-b8217b94`, `build-91809920`; deterministisch je Seed. Langfristziel 100.000–250.000 Einwohner bleibt bestehen und ist nicht erreicht (rund 13.000 Einwohner Flächenpotenzial unverändert).
- **3D-Ansicht:** Platzierte Gebäude mit Fassaden-/Fensterbändern und Giebeldächern (Einfamilien-/Mehrfamilienhäuser) bzw. Flachdächern; die Stadtübersicht zeigt sie, die Grundstücksübersicht blendet sie aus; Panelzeile „Gebäude (CityGen 1.2): …“, Startmenü-Vorschau mit Gebäudekennzahlen, Fahrmodus kollidiert mit den Baukörpern (`drive-model.js` unverändert).
- Version: `ruhrcity-citygen-1.2.0` (Stadtgenerierung 1.0.0 + Parcel-Plan 1.1 + Building-Plan 1.2); Manifest: https://derschmongole.github.io/ruhrcity/projekt/RuhrCity/releases/citygen-v1.2.0.json (im Projekt `RuhrCity/releases/citygen-v1.2.0.json`; ältere Manifeste bleiben als Historie).
- Release-Notiz: https://github.com/DerSchmongole/ruhrcity/releases/tag/citygen-v1.2.0
- Bericht und Screenshots: `projekt/docs/reports/phase-citygen-v1.2.0-gebaeude.md`, `projekt/docs/reports/phase-citygen-v1.2.0/`
- Eigene Prüfung: `node tests/city-release.test.mjs`, `node tests/building-plan.test.mjs` (im Ordner `projekt/`), Browser-Smoke: `node tests/phase8-browser-smoke.mjs`

## CityGen 1.1 – Organische Grundstücke und Grundstücksübersicht (30.12.2026)

- **Grundstücke:** Jede bebaubare Fläche wird organisch in Grundstücke (Parzellen) geteilt; die Grenzen folgen den Straßen und Blöcken, jedes Grundstück hat eine Zufahrt zur Straße. 13 Flächenarten: Innenstadt, Wohnen, Einfamilienhaus, Gewerbe, Industrie, Hafen/Logistik, Park, Grünfläche, Stadtplatz, Infrastruktur, Gemeinbedarf, Einzelhandel, Bahnhof/Verkehr.
- **Einrichtungen:** Universität, Krankenhäuser, Schulen, Kindergärten, Haupt- und Bezirksbahnhof, Supermärkte, Einkaufszentrum, Rathaus/Bezirksverwaltung, Logistikzentren und Industrieparks werden gezielt auf geeigneten Grundstücken reserviert. Die Gebäudefläche (Baufenster) ist strikt von der Grundstücksfläche getrennt; die bestehende Stadt (Straßen, Gebäude, Signaturen) bleibt unverändert.
- **3D-Ansicht:** Grundstücksflächen und -grenzen sind direkt sichtbar. **Grundstücke anzeigen** blendet sie ein/aus (`parcels=0`). **Grundstücksübersicht** (`parcelView=1`) zeigt die ganze Stadt steil von oben ohne Gebäude, mit kräftigen Grenzen, Baufenstern, Legende und Einrichtungsliste. Die **Stadtübersicht** bleibt als normale Gesamtansicht mit Gebäuden erhalten.
- **Startmenü:** Die Kartenvorschau zeigt zusätzlich die Grundstückskennzahlen (Anzahl, Blöcke, reservierte Einrichtungen, Signatur `parcel-XXXXXXXX`).
- Version: `ruhrcity-citygen-1.1.0` (Stadtgenerierung 1.0.0 unverändert + Parcel-Plan 1.1); Manifest: https://derschmongole.github.io/ruhrcity/projekt/RuhrCity/releases/citygen-v1.1.0.json (im Projekt `RuhrCity/releases/citygen-v1.1.0.json`; `citygen-v1.0.0.json` bleibt als Historie).
- Release-Notizen: https://github.com/DerSchmongole/ruhrcity/releases/tag/citygen-v1.1.0
- Bericht und Screenshots: `projekt/docs/reports/phase-citygen-v1.1.0-grundstuecke.md`, `projekt/docs/reports/phase-citygen-v1.1.0/`
- Eigenständige Prüfung: `node tests/city-release.test.mjs`, `node tests/parcel-plan.test.mjs` (im Ordner `projekt/`), Browser-Smoke: `node tests/phase8-browser-smoke.mjs`

## Stadtgenerierung 1.0.0 und Fahrmodus (30.12.2026)

- **Start:** Dreistufiger Startbildschirm – Hauptmenü (**Singleplayer**, **Multiplayer**, **Einstellungen**) → **Stadt wählen** → **Spiel starten**. Die organische Stadt 1.0.0 (Ruhr-Metropole) ist beim frischen Start vorgewählt.
- **Selbst fahren:** **ORGANISCHE STADT SPIELEN** öffnet die 3D-Stadtansicht (`traffic-sim.html`, `play=1`) direkt im Fahrmodus: W/S Gas und Bremse, A/D lenken, Leertaste Handbremse, R zurücksetzen, Esc beendet den Fahrmodus. Dazu HUD (km/h, Gang) und Verfolgerkamera, Kollision mit Gebäuden, Parkhäusern und KI-Fahrzeugen.
- **Stadtansicht:** Button **Stadtübersicht** (ganze Stadt von schräg oben), Variante wechseln mit **Karte laden**, **Fokus wechseln** / **Folgen**, Button **Selbst fahren / Fahren beenden**.
- **Legacy-Grid:** bleibt im Startmenü unverändert auswählbar und spielbar; Multiplayer ist nur mit dem Legacy-Grid verfügbar (Hinweis im Startmenü).
- Version: `ruhrcity-citygen-1.0.0`; Manifest: https://derschmongole.github.io/ruhrcity/projekt/RuhrCity/releases/citygen-v1.0.0.json (im Projekt `RuhrCity/releases/citygen-v1.0.0.json`).
- Release-Notizen: https://github.com/DerSchmongole/ruhrcity/releases/tag/citygen-v1.0.0
- Berichte und Screenshots: `projekt/docs/reports/phase-start-fahrmodus.md`, `projekt/docs/reports/phase-start-fahrmodus/`, `projekt/docs/reports/phase-citygen-v1.0.0-veroeffentlichung.md`, `projekt/docs/reports/phase-citygen-v1.0.0/`
- Eigenständige Prüfung: `node tests/city-release.test.mjs` und `node tests/drive-model.test.mjs` (im Ordner `projekt/`)

## Aufbau

- `index.html` – leitet auf `RuhrCity.html` weiter.
- `RuhrCity.html`, `src/`, `styles/`, `assets/`, `vendor/` – aktueller Spielstand als native ES-Module (kein Build).
- `traffic-sim.html`, `network-testmap.html`, `organic-city.html` – Zusatzansichten.
- `PROJECT_DOCUMENTATION.md` – zentrale Gesamtdokumentation (Kopie aus `projekt/`).
- `projekt/` – vollständiges Projekt mit `RuhrCity/` (inkl. `RuhrCity/releases/` mit Manifest und Kurzbeschreibung der Stadtgenerierung), `PROJECT_DOCUMENTATION.md`, `docs/`, `tests/`, `tools/`, `server.mjs` und `site/`. Tests werden relativ zu diesem Ordner ausgeführt. Persönliche Pfade in historischen Arbeitsplänen sind im öffentlichen Archiv durch Platzhalter (`<Projektordner>`, `<Benutzerprofil>`) ersetzt.
- Zum vollständigen Archiv gehören bewusst auch ältere Bestände: die Monolithen `RuhrCity.html_Panzer.html` und `RuhrCity-Fahrzeugpaket.html` sowie `tools/cloudflared.exe` für den Legacy-Multiplayer-Tunnel.
- `.github/workflows/sync.yml` – einziger Upload-Workflow für vollständige Projekt-ZIPs; aktualisiert Website und `projekt/` gemeinsam.

## Projekt aktualisieren

1. ZIP-Archiv des vollständigen Projektordners bereitstellen (direkter Download; tmpfiles.org-Seiten werden erkannt). Im Archiv muss `RuhrCity/RuhrCity.html` an der Wurzel liegen – also ZIP aus dem lokalen Projektordner oder aus `projekt/`; ein ZIP des gesamten Repo-Stamms wird ebenfalls erkannt.
2. GitHub → Actions → „RuhrCity hochladen“ → „Run workflow“ mit `url` (Download-URL) und optional `message`.
3. Der Workflow verlangt Pflichtdateien aus Spiel, Tests, Berichten, Tools und Server, prüft HTML-Referenzen und Modulgraphen aller vier Seiten, übernimmt die Website in den Repo-Stamm und das vollständige Projekt nach `projekt/`, prüft die Gleichheit beider Website-Kopien und committet auf `main`. GitHub Pages baut die Seite danach neu.
4. Reine Website-Archive werden abgelehnt; der Workflow nennt dann den fehlenden Projektpfad.

Alternativ ein GitHub-Release mit dem Asset `ruhrcity.zip` veröffentlichen; der Workflow startet dann automatisch.

## Tests

Im Ordner `projekt/`:

- `node tests/phase8-run.mjs` – 184 Node-Tests, Browser-Smoke und Reproduzierbarkeitslauf (Bericht: `docs/reports/phase8-testreport.json`).
- `node tests/city-release.test.mjs`, `node tests/parcel-plan.test.mjs` und `node tests/drive-model.test.mjs` – Prüfungen der Stadtgenerierung 1.1.0/1.0.0 (Version, Manifest-Hashes, Sollwerte, Grundstücksplan, Startbildschirm, Fahrmodus).
- `node tests/phase8-browser-smoke.mjs` – Browser-Smoke inkl. Grundstücksanzeige, Grundstücksübersicht, Startmenü und Fahrmodus (Bericht: `docs/reports/phase8-browser-smoke.json`).
- `CHROME=/pfad/zu/chrome node tests/phase8-run.mjs` – Chrome/Chromium für den Browser-Smoke explizit setzen. Der Smoke steuert Chrome direkt über das DevTools-Protokoll (kein Playwright). Ohne `CHROME` nutzt das Skript den Windows-Standardpfad bzw. einen lokalen Linux-Pfad aus der Entwicklungsumgebung.
- `node tests/phase8-benchmark.mjs` – Benchmark mit 50–500 Fahrzeugen und 120-s-Langzeitlauf.
- `node tests/<name>.test.mjs` – einzelne Testdatei.

Voraussetzung: Node.js; für den Browser-Smoke zusätzlich Chrome oder Chromium.
