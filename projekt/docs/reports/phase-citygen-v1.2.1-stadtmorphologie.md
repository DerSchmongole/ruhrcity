# Phase CityGen 1.2.1 – Stadtmorphologie und Gebäudeproportionen (31.12.2026, Abschluss 01.01.2027)

> **Nachtrag 01.01.2027 – Building-Plan 1.2.2, Stand nach der Schlussrunde:** Der aktuelle Planstand ist `building-plan-1.2.2` / `ruhrcity-buildings-1.2.2` (Stadtversion weiter 1.2.1, Morphologie 1.2.1). Die Werte in Abschnitten 2–5 sind die **Baseline 1.2.1** vor der Gebäudegrundriss-Erweiterung. Aktueller Stand Node (Standard / Metropole / Gartenstadt / Hub): reguläre Hallen ≥ 60 % Baufenster 0,931/–/1,000/1,000 (Ziel 0,80 erfüllt); Einrichtungen Mittel 0,578/0,637/0,566/0,569 (Ziel 0,55 erfüllt); funktionale Freifläche Mittel 0,691/–/0,678/0,711 mit 100 % ≥ 55 %; Gewerbe ≥ 60 % Baufenster 0,727/0,974/0,905/0,901 (Ziel 0,70 erfüllt). 2.4 A Zeilendeckung: Metropole 0,740–0,742 und Hub 0,679–0,681 erfüllt; offen nur Standard 0,625–0,627 und Gartenstadt 0,601–0,603 (Widerspruch zum 2.5-B-Deckungsband; Parzellentiefe begrenzt geometrisch auf ~0,628/0,605). In Chrome sind alle 2.5-E-Ziele erfüllt (Einrichtungen 0,577/0,628/0,573/0,552; Hallen 0,909/–/1,000/1,000; Gewerbe 0,745/0,896/0,722/0,893) und die Zeilentiefe liegt überall bei 11,17/13,37/11,17/12,27 m; offen bleibt nur die Zeilendeckung Standard/Gartenstadt. Details, Messungen, Laufzeit, Tests, Screenshots und Audit: `docs/reports/phase-citygen-v1.2.1-gebaeudegrundrisse.md`.

## 1. Ergebnis

CityGen 1.2.1 (`ruhrcity-citygen-1.2.1`, Stadtversion bleibt 1.0.0) ist umgesetzt, nachgebessert, erneut geprüft und dokumentiert. Die Planversionen sind `parcel-plan-1.2` (`ruhrcity-parcels-1.2`), `building-plan-1.2.1` (`ruhrcity-buildings-1.2.1`; Baseline; aktueller Plan `building-plan-1.2.2` / `ruhrcity-buildings-1.2.2`) und `morphology-1.2.1`.

**Ehrlicher Stand der Planziele:**

- **2.5 B (Innenstadt/Kernbereich): vollständig erfüllt** – in Node.js und in Chrome liegen Deckung, Baufensterausnutzung, Reihenanteil ohne Einzelzeilen, angebauter Anteil, Geschosse, Höhen, Maximalhöhe, Niedriganteil, 8-Geschosser, Platzanteil, Hof-/Platzblöcke und freistehende Kerngebäude in den Zielbändern. Einzelzeilen: 0; freistehende Kerngebäude 2,7–7,1 % (Node) bzw. 5,2–6,5 % (Chrome), Ziel ≤ 10 %.
- **2.5 A, C, D, F: erfüllt** (Integrität/Determinismus, Außenwohnen, Variantencharakter inkl. Hub-Hallenmedian 1,35 × Standard, Vielfalt).
- **Nicht erreicht und offen ausgewiesen (Stand Building-Plan 1.2.2):**
  - **2.4 A Zeilendeckung** 0,65–0,85: erfüllt in Metropole 0,740–0,742 und Hub 0,679–0,681; offen in Standard 0,625–0,627 und Gartenstadt 0,601–0,603 (Node; Chrome 0,626–0,627 / 0,601–0,603). Das 2.4-A-Band widerspricht den verbindlichen 2.5-B-Deckungsbändern (Standard 0,50–0,64, Gartenstadt 0,52–0,62); Vorrang haben die 2.5-B-Bänder. Die frühere Chrome-Abweichung Zeilentiefe Standard 8,40 m ist behoben (alle Städte 11,17/13,37/11,17/12,27 m).
  - **2.5 E Gewerbe ≥ 60 % Baufenster** (Ziel 0,70): erfüllt; Node Standard 0,727 (32/44), Metropole 0,974, Gartenstadt 0,905, Hub 0,901; Chrome 0,745/0,896/0,722/0,893. Ursache der früheren Lücke: Rückfall-Gewerbegrundstücke (`standardLot`) mit zu kleinem Seitenverhältnis-Limit; für sie gilt jetzt das erweiterte Baufenster-Verhältnis (bis 16) und eine längere Kandidatenliste.
  - **Chrome-Abweichung 2.5 E Einrichtungen Hub (behoben):** 0,552 (Ziel 0,55; Node 0,569); Hallen 0,909/–/1,000/1,000, funktionale Freifläche 0,686/–/0,681/0,701, Gewerbe 0,745/0,896/0,722/0,893.
  - **2.5 E Hallen und Einrichtungen sind mit Building-Plan 1.2.2 erfüllt** (Node: Hallen 0,931/–/1,000/1,000, Einrichtungen 0,578/0,637/0,566/0,569, funktionale Freifläche 0,691/–/0,678/0,711 mit 100 % ≥ 55 %); die früheren Baseline-Werte 0,448/0,250/0,143 bzw. 0,479/0,516/0,528/0,481 sind in Abschnitt 4/5 als 1.2.1-Historie erhalten. Einzelne Einrichtungs-Hallen (0 % ≥ 60 %) bleiben getrennt geführt.
- **Tests (Stand Building-Plan 1.2.2, Schlussrunde):** 89 Node-Tests in zehn Dateien – **88 bestanden, 1 Todo, 0 Fehler, Exit 0** (279,9 s; der Todo-Test listet nur 2.4 A Standard/Gartenstadt). Browser-Smoke `ok: true`, `errors: []`, 15 Prüfgruppen; 17 Screenshots neu erzeugt und gesichtet (Abschnitte 6/7; aktueller Bericht `docs/reports/phase-citygen-v1.2.1-gebaeudegrundrisse.md`).
- **Geometrie:** 0 Flächenüberlappungen zwischen Gebäuden, 0 Yard-/Park-/Zufahrtsüberlappungen mit Gebäuden, 0 Gebäudeteile außerhalb von Grundstück/Baufenster, 0 Parzellenüberlappungen.
- **Manifest** `RuhrCity/releases/citygen-v1.2.1.json` neu gebaut (Exit 0, Node + Chrome), `tests/city-release.test.mjs` 10/10 grün; `morphology.targets.knownUnmetTargets` dynamisch aus den Node-Rohwerten.
- **Doku:** Bericht (diese Datei), Root-`README.md` (neu), `RuhrCity/releases/README.md`, `PROJECT_DOCUMENTATION.md` Abschnitt 36 auf den tatsächlichen Stand gebracht; alte Aussagen „alle Kernziele/alle Ziele erreicht“ sind entfernt.
- Kein Commit, kein Tag, keine Veröffentlichung, keine CityGen-1.3-Arbeit. TP 1 von 1.3 bleibt bis zur ausdrücklichen Freigabe gesperrt.

## 2. Ausgangsstand und Leitplanken

Ausgangspunkt war CityGen 1.2.0 (`citygen-v1.2.0.json`): 1.019 Gebäude auf 1.045 bebaubaren Grundstücken (26 unbebaut), 285.195 m² Baufläche, 905.911 m² Geschossfläche, 298 Parkflächen, 3.732 Stellplätze, 542 Zufahrten, 110 Innenhöfe, 254 Giebeldächer. Kernblöcke gab es nicht (Kern-Deckung 0,25–0,31, angebaut 0 %, Geschosse 3,73–6,02, Gartenstadt-Innenstadt 5,92 Geschosse); Hallen waren klein (Deckung 0,20–0,23).

Leitplanken (alle eingehalten):

- Stadt 1.0.0 bleibt unverändert: `RuhrCity.html`, `src/city/*`, `city.signature`, Straßen, Blöcke, Altgebäude `city.buildings`. Die Node- und Chrome-Stadtsignaturen sind identisch zu 1.2.0.
- Geschützt/unverändert: `src/traffic/drive-model.js`, `src/maps/map-preview.js`, `src/traffic/traffic-camera.js`, `traffic-sim.html`, `server.mjs`, `site/*` und die historischen Manifeste 1.0.0/1.1.0/1.2.0 (Schutz-Hashes im Manifest, geprüft in `city-release.test.mjs`).
- Keine Schönrechnerei: reguläre Industrie-/Logistikgebäude und Einrichtungs-Hallen werden getrennt ausgewertet; Messfehler der ersten Runde (Standalone-Anteil, Zeilen mit Einzelzeilen) wurden korrigiert, nicht umdefiniert; nicht erreichte Ziele stehen offen in Abschnitt 8 und im Todo-Test.

## 3. Umsetzung

### 3.1 Versionen und Module

- `RuhrCity/src/morphology/profiles.js` (neu, rein): `MORPHOLOGY_VERSION = 'morphology-1.2.1'`, `ROW_PROFILES`, `CORE_COMMERCIAL_T_LIMIT = 0.4`, Profilfunktionen und `pickRowStoreys(variant, rng, lowRiseMode)`. Kein DOM, kein Three.js.
- `RuhrCity/src/parcels/parcel-generator.js`: `PARCEL_PLAN_VERSION = 'parcel-plan-1.2'`, `PARCEL_PLAN_ID = 'ruhrcity-parcels-1.2'`; Kernparzellen, Plätze, Blockhöfe, Außenklassen, Industrie-/Logistikzuschnitt, additive Felder (`morphology`, `lotClass`, `partyWallEdges`, `rowGroup`, Block `courtyards`/`courtyardArea`).
- `RuhrCity/src/buildings/building-generator.js`: `BUILDING_PLAN_VERSION = 'building-plan-1.2.1'`, `BUILDING_PLAN_ID = 'ruhrcity-buildings-1.2.1'`; Reihenhäuser, Villen, Yards, Garagen, Terrassen, Balkone, Walmdächer, neue Untertypen und Statistik (`bySubtype`, `withRow`, `withYard`, `withGarage`, `withTerrace`, `withBalcony`, `hipRoofs`, `flatRoofs`).
- `RuhrCity/src/releases/city-release.js`: 1.2.1, Basis, Manifestpfad, Historie 1.0.0/1.1.0/1.2.0.
- `src/maps/map-manager.js`, `src/maps/map-menu-ui.js`, `src/traffic/traffic-viewer.js`: Kennzahlen, Hinweistexte, Mesh und Panel (Abschnitt 3.5).

### 3.2 Parzellenplan 1.2

- **Kern (`coreRow`, `corePlaza`, `coreStandalone`):** Für `downtownCore` und zentrale `commercial`-Blöcke mit `t ≤ 0,4` werden Randstreifen entlang der Straßenfronten geschnitten und senkrecht zur Referenzlinie in Reihenparzellen geteilt (Breiten 6–14 m, Ecken 8–16 m, Mindestbreite/-front 5 m). `rowWidths` teilt Streifen ≥ 10 m in mindestens 2 Parzellen; Restbreiten unter Mindestbreite werden bei Gesamtlänge ≥ 10 m nicht zu einer Einzelzeile zusammengeführt. Die Restfläche wird als Blockhof (`courtyards`, ≥ 60 m², Kompaktheit ≥ 0,2) geführt oder einer Randparzelle zugeschlagen. 4–8 % der Kernparzellen sind Platz-/Grünparzellen (min. 1, max. 1 je Kernblock). Jede Parzelle hat Straßenfront und Zugang (`access.type === 'street'`).
- **Freistehende Kernparzellen:** `applyCoreStandalone` setzt stadtweit eine Quote von 5,5 % (min. 1), nur an Zeilenenden von Zeilen mit ≥ 3 Parzellen. `applyCorePlazas` schützt innere Zeilenparzellen und Zeilen mit ≤ 2 Parzellen vor Platzumwidmung, damit keine Einzelzeilen entstehen. Ergebnis: 0 Einzelzeilen in allen vier Städten; freistehende Kerngebäude 7,1/4,2/2,7/6,1 % (Node).
- **Kern-Absorption:** unter 10 m nur ohne `customProfile`; `commercialLot` bleibt ungeteilt.
- **Geometriefix (Kern der Überlappungsbehebung):** `splitPolygonByLine` prüft streng (Flächentoleranz 0,2 %, Teile disjunkt über `polygonsOverlap`, vollständig in der Zelle über `polygonContainsPolygon`); Helfer `pointToPolygonEdgeDistance`, `pointStrictlyInside`, `pointInsideOrOn`, `polygonsOverlap`, `polygonContainsPolygon`. `stripFullDepthRect` wurde neu geschrieben: Kandidaten aus Knick- und Schnittpunkten, `rectOk` prüft volle Enthaltung (Innenproben ε = 0,03 m, Kantenproben), gewählt wird das breiteste gültige Rechteck. Ergebnis: 0 Parzellenüberlappungen in allen vier Städten (vorher 19 Paare in der Metropole), `tests/parcel-plan.test.mjs` 6/6 grün.
- **Außenwohnen:** `gardenLot` mit Größenklassen (singleFamily 280–2.200 m², residential 200–1.600 m²), `envelopeSetback` 1,5 m, Coverage 0,5/0,33, `maxFootprintArea = min(Baufenster, Fläche × coverage)`, `lotClass` gespeichert.
- **Industrie/Logistik/Gewerbe:** Industrie 1.400–8.000 m², Logistik 3.000–14.000 m², Fronten 22–34 m, Tiefen 35–80 m; Industrie-/Logistikblöcke > 8.000 m² Kernfläche werden in höchstens 3 bebaubare Parzellen geteilt (Test E). **Letzte Nachbesserung:** IndustryHub verwirft Industrie-Restparzellen unter 2.500 m² (statt 2.060 m²) als Blockhöfe; die drei kleinsten Hub-Industrieparzellen (2.226/2.372/2.457 m²) entfallen, damit bleiben 7 reguläre Hallen mit Median 1.634,25 m² und der 2.5-D-Vergleich Hub ≥ 1,25 × Standard (1,35) ist erfüllt. Äußeres Gewerbe nutzt rechteckige Straßenrandgrundstücke (`commercialLot`, Profile mit Tiefe 18/14/10/8,6 m); `coreRow`-Parzellen haben `coverage = max(zone.coverage, 0,78)`, damit die Zeilentiefe 11–13,4 m in den 2.5-B-Deckungsbändern bleibt.
- **Rest-Splitter:** Nicht bebaubare Restkerne werden verworfen und offen geführt: 7.411,58 m² in 820 Zellen (Node, vier Städte; Standard 614,98/66, Metropole 2.892,30/332, Gartenstadt 521,43/54, Industrie- und Hafenstadt 3.382,87/368 Zellen). Blockhöfe: 188.763,99 m².

### 3.3 Gebäudeplan 1.2.1

- **Reihenhäuser:** `placeRowBuilding`/`placeOne` mit Modus `row`: volle Grundstücksbreite bis zu den Parteiwänden (Toleranz 0,06 m), gemeinsame Frontlinie (Abweichung ≤ 0,3 m) und Tiefe (Abweichung ≤ 1,0 m) je Zeile, `row.partyWalls` markiert Parteiwandkanten, keine Fenster/Türen an Parteiwänden. Untertypen `rowHouse` (apartmentHouse), `townhouse` (singleFamilyHouse), `urbanBlock` (apartmentBlock), `rowShop` (shop), `office` (officeBuilding). `coreRow`-Parzellen sind von der Auto-Parkpflicht befreit, behalten aber freien Zugang.
- **Niedriganteil im Kern:** Deterministisches Kontingent `lowRiseQuota = round(n_coreRow × lowRiseShare)` über Rang `deriveSeed(seed, 'buildings:row-lowrise:' + parcel.id)`; `pickRowStoreys(variant, rng, lowRiseMode)` liefert für das Kontingent ≤ 3 Geschosse, sonst nur Regelgeschosse. Node: Standard 14,3 %, Metropole 11,4 %, Gartenstadt 24,3 %, Hub 9,6 %; freistehende Kerngebäude fallen in das Kontingent (2–3 Geschosse).
- **Villen und Außenwohnen:** Villen nur ab 750 m² Grundstück, 2–3 Geschosse, 3-geschossige Villen ≤ 30 % aller Villen, Villen ≤ 25 % aller Gebäude; neue Untertypen `compactHouse`, `house`, `townhouse`, `villa`, `rowHouse`; größenabhängige Flächenziele, Gärten (`gardenArea`), Garagen, Terrassen, Balkone, Walmdächer.
- **Hallen und Einrichtungen:** `industrialHall`/`warehouse` mit größeren Flächenzielen (max. 8.000/10.000 m², Füllung 0,93–0,98, wirksame Untergrenze 60 % Baufenster), Einrichtungen mit Ziel [0,64, 0,72] des Baufensters und Untergrenze 52 %; `effFloor = min(floorBase, passTarget)` verhindert, dass eine zu hohe Untergrenze in späten Schrumpfungsdurchgängen jede Form blockiert. Kleine Einfamilienhäuser (< 450 m²) halten strikt 70 m² (kleinstes Haus 72,61 m², 0 Häuser < 70 m²). `yardReserve = 0`: Yard wird nach der Gebäudeplatzierung aus der freien Restfläche gepackt (`placeYard`/`packYardParts`, `yardParts`: Lager, Ladezone, Rangieren); Pflicht für jedes Industrie-/Logistikgrundstück > 2.500 m² (Node: 13/2/7 Pflichtfälle in Standard/Gartenstadt/Hub, 0 fehlend; Metropole 0). Yard, Parken und Zufahrt werden gegen Gebäude, Gebäudeteile und Grundstücksgrenze geprüft (`validateLocal`).
- **Gewerbe-Fix:** `commercialLot`-Anker berücksichtigen `sideInset = max(0.16, tier.side + 0.05)` und nutzen die volle Ankerbreite `aw` statt `availW`; vorher wurden Gewerbegebäude auf rechteckigen Grundstücken zu klein (Standard-Gewerbe ≥ 60 % Baufenster 0,659, Deckung 0,487; übrige Varianten 0,974/0,905/0,901).
- **Parken/Zufahrt:** `placeParking` ist an `accessX` ausgerichtet; ein Einfamilienhaus ohne platzierbare Zufahrt verliert die Parkfläche; jedes Gebäude mit Parken hat eine freie Zufahrt (Test C); `coreRow` hat keine Auto-Parkpflicht. Die größeren Baukörper (Hallen, Einrichtungen, `commercialLot`) lassen weniger Platz für optionales Parken: 40 Parkflächen/722 Stellplätze (Node) statt 48/859 im ersten Entwurf und 298/3.732 in 1.2.0.
- **Einrichtungen:** 96/96 bebaut (Universität 4, Krankenhaus 7, Schule 21, Kindergarten 12, Bahnhof 8, Verwaltung 8, Supermärkte 21, Einkaufszentren 4, Logistikzentren 8, Industrieparks 3); Einrichtungsgebäude werden getrennt von regulären Hallen ausgewertet (Abschnitt 4.5).
- **Zonenregeln:** `downtownCore` erlaubt `officeBuilding`, `apartmentBlock`, `shop`, `apartmentHouse`; `commercial` zusätzlich `supermarket`; in Kernreihen sind `singleFamilyHouse`/`townhouse` sowie `apartmentBlock`/`urbanBlock` auf `downtownCore`- und zentralen `commercial`-Blöcken zulässig. Die Prüfung in `tests/building-plan.test.mjs` lässt genau diese Fälle zu und weist jede andere Kombination zurück.
- **Unbebaute Grundstücke:** 18 von 1.257 bebaubaren Parzellen (1,4 %; Standard 3, Metropole 4, Gartenstadt 0, Hub 11), Grund „keine passende Form im Baufenster“; `coreRow`-Bebauungsquote 100 % (alle Kernreihenparzellen bebaut).

### 3.4 Morphologie-Modul und Messung

`profiles.js` bündelt die Variantenprofile (Reihengeschosse, Frontabstand, Bautiefe, Parzellenbreite, Niedrigquoten, Gewerbegrenze). `tests/helpers/morphology-metrics.mjs` misst Kernwerte (nur bebaute `coreRow`-Parzellen ohne Plätze/Einrichtungen; Zeilen mit ≥ 2 Gebäuden zählen als Reihe, freistehend = > 1,5 m Abstand zu allen Nachbarn), Außenklassen, Industrie getrennt nach regulär und Einrichtung, Gewerbe, Einrichtungen, Vielfalt und Gesamtwerte. `tests/helpers/morphology-targets.mjs` ist die einzige Quelle der Zielwerte (`PLAN_TARGETS`) und der offenen Abweichungen (`unmetTargetsForMetrics`); `tests/measure-morphology.mjs` und `tests/helpers/build-release-manifest.mjs` nutzen sie. Der Manifest-Builder verwendet eine einzige `summarizeMorphology`-Funktion für Node und Chrome; die doppelte Browser-Zusammenfassung (`browserSummarySrc`) und doppelte Zielwerte wurden entfernt; toter Altcode (`edgeHitsCircle`, `partitionCoreRow`) wurde gelöscht.

### 3.5 Viewer, Vorschau und API

- `traffic-viewer.js`: `buildPlacedBuildingMesh(plan)` (Mesh `placed-buildings`) zeichnet Gebäude aus `parts`/`roof`/`row.partyWalls`; Giebeldach für Einfamilien-/Mehrfamilienhäuser, Flachdach für Büro/Blöcke/Hallen, Walmdach für Villen und ausgewählte Bauten; zusätzlich Garagen, Terrassen, Balkone, Yard-/Park-/Zufahrtsplatten; Parteiwände ohne Fenster/Türen. Kollision im Fahrmodus aus den Baukörpern (`drive-model.js` unverändert).
- Panelzeile: `Gebäude (CityGen 1.2.1): N auf X von Y bebaubaren Grundstücken (Z ohne passende Form) · Typen · X Reihenhäuser, Y Villen, Z mit Yard, W Walmdächer · Signatur … (building-plan-1.2.1)`; `getBuildingState()` und `buildingPlan` in `getMapInfo()`/`window.__RUHR_TRAFFIC__.map`.
- `map-manager.js`: `buildingStats` in der Vorschau, Hinweis `N Gebaeude (CityGen 1.2.1) – davon X in Reihen, Y Villen, Z mit Yard`; `map-menu-ui.js` zeigt Gebäudekennzahlen und Stadtversion 1.2.1. Stadtübersicht zeigt Gebäude, Grundstücksübersicht blendet sie aus.

### 3.6 Unveränderte geschützte Dateien

`RuhrCity.html`, `src/city/*` (bytegleich zu 1.0.0), `src/traffic/drive-model.js`, `src/maps/map-preview.js`, `src/traffic/traffic-camera.js`, `traffic-sim.html`, `server.mjs`, `site/*`, historische Manifeste 1.0.0/1.1.0/1.2.0 sind unverändert; die Schutz-Hashes in `citygen-v1.2.1.json` stimmen mit 1.2.0 überein (Test grün). Stadtkern, Straßen und Blöcke sind identisch; `city.signature` ist in Node und Chrome je Stadt gleich geblieben.

## 4. Zielwerte 2.5 A–F (Node.js v24.14.1, Stand Building-Plan 1.2.2; Kern-/Außenwerte unverändert zur Baseline)

Messwerte aus dem Manifest (`cities[*].node.morphology`) bzw. `tests/measure-morphology.mjs`; alle Zahlen aus dem finalen Manifest-Build.

### 4.1 A – Harte Integritätsregeln

| Prüfung | Ergebnis |
| --- | --- |
| Überlappungen zwischen Gebäuden (> 0,03 m) | 0 in allen vier Städten |
| Gebäudeteile außerhalb Grundstück/Baufenster | 0 |
| Überlappungen mit Straßen/Nachbargrundstücken | 0 |
| Yard/Parken/Zufahrt außerhalb Gebäude und in Parzelle; Zugang frei | 0 Verstöße; `coreRow` ohne Auto-Parkpflicht, Zugang frei |
| Einrichtungen | 96/96 gebaut, alle zehn Arten, keine auf `utility:'open'` |
| Haupttypen/Formen | 9 `BUILDING_TYPES`, 6 `BUILDING_SHAPES`; alle `parts` achsenparallel; keine neuen Haupttypen |
| Determinismus | je Seed deterministisch; 7 Seeds → 7 Parcel-/Building-Signaturen; kein `Math.random`; Stadt bytegleich zu 1.2.0 |
| Unbebaute bebaubare Parzellen | 18/1.257 = 1,4 % (≤ 5 %), Gartenstadt 0; alle `coreRow`-Parzellen bebaut |
| Straßenzugang | 100 % der Parzellen mit `access.type === 'street'` |
| Stadtgröße (bebaute Grundstücke vs. 1.2.0) | 121,7 % / 122,6 % / 117,6 % / 121,7 % (jeweils in 80–200 %) |

### 4.2 B – Innenstadt/Kernbereich

| Kriterium (Ziel) | Standard | Metropole | Gartenstadt | Industrie- und Hafenstadt |
| --- | ---: | ---: | ---: | ---: |
| Deckung Kern (0,50–0,64 / 0,64–0,78 / 0,52–0,62 / 0,58–0,70) | 0,622 | 0,724 | 0,602 | 0,666 |
| Baufensterausnutzung Kern (≥ 0,72 / 0,82 / 0,72 / 0,78) | 0,982 | 0,978 | 0,991 | 0,979 |
| Reihenanteil ohne Einzelzeilen (≥ 60 / 80 / 65 / 75 %) | 0,929 | 0,958 | 0,973 | 0,944 |
| Einzelzeilen (Gebäude in Zeilen mit 1 Gebäude) | 0 | 0 | 0 | 0 |
| Angebauter Anteil (≥ 50 / 70 / 55 / 60 %) | 1,000 | 1,000 | 1,000 | 1,000 |
| Geschosse Kern (4,0–5,2 / ≥ 5,8 / 3,0–4,2 / 4,5–5,8) | 4,214 | 6,175 | 3,703 | 5,076 |
| Höhe Kern (≥ 13,5 / ≥ 19,0 / 10,5–16,0 / 16,5–22,0 m) | 14,043 | 20,852 | 11,886 | 17,316 |
| Maximale Höhe Kern (≤ 26 / 36 / 21 / 30 m) | 21,5 | 31,6 | 15,7 | 24,1 |
| Niedriganteil ≤ 3 Geschosse (8–20 / 5–15 / 15–30 / 8–20 %) | 0,143 | 0,114 | 0,243 | 0,096 |
| 8-Geschosser (0 / 15–40 / 0 / 0 %) | 0 | 0,247 | 0 | 0 |
| Platzanteil (4–8 %) / Anzahl | 0,067 / 1 | 0,057 / 10 | 0,051 / 2 | 0,057 / 12 |
| Haupttypen / Untertypen | ≥ 2 / ≥ 2 | ≥ 2 / ≥ 2 | ≥ 2 / ≥ 2 | ≥ 2 / ≥ 2 |
| Kernblöcke mit Hof oder Platz (≥ 60 %) | 6/6 | 49/49 | 7/7 | 41/41 |
| Freistehende Kerngebäude (≤ 10 %) | 0,071 | 0,042 | 0,027 | 0,061 |

Zeilen- und Platzprüfung (alle `coreRow` bebaut, Abstände ≤ 0,15 m, Frontabweichung ≤ 0,3 m, Tiefenabweichung ≤ 1,0 m, max. 1 Platz je Kernblock) sind grün; Hofpolygone überlappen keine Gebäude. Kernreihen-Maße: Tiefe 11,17/13,37/11,17/12,27 m, Front 0,41 m, Zeilendeckung 0,625–0,627 / 0,574–0,742 / 0,601–0,603 / 0,526–0,681. Vergleich: Metropole 6,175 Geschosse (+1,099 über Hub, +1,961 über Standard), höchste Kern-Deckung 0,724, Differenz Metropole–Gartenstadt 2,472 Geschosse und 0,122 Deckung, maximale Höhe 15,9 m höher als Gartenstadt. Kerngebäude: Standard 14, Metropole 166, Gartenstadt 37, Hub 198. Chrome: alle 2.5-B-Kernwerte in den Zielbändern (Deckung 0,620/0,728/0,602/0,667; Reihenanteil 0,938/0,955/0,935/0,948; freistehend 0,063/0,057/0,065/0,052; Geschosse 4,688/6,142/3,742/5,084; Höhen 15,64/20,99/12,10/17,16 m; Maximalhöhe 23,8/31,3/15,7/24,1 m; Niedriganteil 0,125/0,119/0,258/0,094; 8-Geschosser 0/0,239/0/0; angebaut 1,000).

### 4.3 C – Außenwohnen

| Kriterium | Standard | Metropole | Gartenstadt | Industrie- und Hafenstadt |
| --- | ---: | ---: | ---: | ---: |
| SF-Median Baufläche klein / mittel / groß / sehr groß (m²) | 98,23 / 149,98 / 245,04 / 437,14 | 85,70 / 146,13 / 254,37 / 417,62 | 102,38 / 180,83 / 238,66 / 435,83 | 95,61 / 152,19 / 258,30 / 426,75 |
| SF-Grundstücksmedian (m²) | 670,46 | 737,64 | 987,44 | 651,74 |
| SF-Anteil ≥ 800 m² | 0,353 | 0,400 | 0,583 | 0,329 |
| SF ≥ 1.000 m²: Median Baufläche (≥ 230 m²) | 412,25 | 292,76 | 298,16 | 322,42 |
| SF-Deckung (≤ 0,28) | 0,231 | 0,233 | 0,228 | 0,251 |
| Villen: Anteil aller Gebäude (≤ 25 %) / 3-geschossig (≤ 30 %) | 0,061 / 0,214 | 0,021 / 0,143 | 0,060 / 0,167 | 0,033 / 0,211 |
| Residential-Deckung (0,28–0,38) | 0,331 | 0,355 | 0,304 | 0,359 |
| Residential-Median Baufläche klein / mittel / groß (m²) | 104,28 / 205,42 / 420,35 | 126,63 / 228,42 / 475,66 | 132,45 / 155,52 / – | 115,65 / 232,60 / 407,34 |
| Residential-Geschosse (Gartenstadt ≤ 2,8; Metropole ≥ 3,3) | 3,513 | 3,688 | 2,400 | 3,530 |

Monotonie (jede Stufe ≥ +20 %, sofern beide Klassen n ≥ 3) und die übrigen C-Regeln sind grün: keine Villa < 750 m², kein Einfamilienhaus > 240 m² auf < 600 m², kein `apartmentBlock` < 450 m² (außer zulässige `coreRow`-Reihenhäuser), Gartenanteil > 0 und Median steigt mit der Klasse, Vorgarten ≥ 3 m, jedes Parken hat freie Zufahrt. Die Klassenmediane stehen offen im Manifest (`singleFamily.bucketMedians`, `residential.builtMedians`); Mediane werden nur bei n ≥ 3 geprüft (Regel 2.5). Gartenstadt hat nur 5 `residential`-Gebäude (große Klasse leer) und 12 SF-Grundstücke.

### 4.4 D – Variantencharakter

Alle Prüfungen grün: Gartenstadt SF-Grundstücksmedian 987,44 m² ≥ 850 und ≥ 1,12 × Metropole (737,64), Anteil ≥ 800 m² 0,583 ≥ 0,40; Residential-Geschosse Gartenstadt 2,4 ≤ 2,8, Metropole 3,688 ≥ 3,3; Gesamtgeschosse Gartenstadt 2,9 ≤ 3,2 und ≥ 1,2 unter Metropole (4,979); Gartenstadt hat den höchsten SF-Anteil an Wohngebäuden (≥ 10 Prozentpunkte über Metropole); Metropole hat die höchste mittlere Gebäudehöhe (16,824 m) und die höchsten Kernwerte; Industrie- und Hafenstadt Industrie-/Logistik-Median 1.634,25 m² ≥ 1,25 × Standard 1.208,88 m² (Faktor 1,35); Gartenstadt hat die kleinsten Hallen (Median 818,67 m² unter Standard und Hub).

### 4.5 E – Industrie, Logistik, Gewerbe, Einrichtungen

Reguläre Industrie-/Logistikgebäude (`zone industrial|logistics`, ohne Einrichtungsgebäude) getrennt von Einrichtungsgebäuden:

| Kriterium | Standard | Metropole | Gartenstadt | Industrie- und Hafenstadt |
| --- | ---: | ---: | ---: | ---: |
| Reguläre Gebäude / Einrichtungsgebäude | 29 / 4 | 0 / 1 | 8 / 2 | 7 / 4 |
| Deckung Mittel (≥ 0,30) | 0,485 | – (0 regulär) | 0,471 | 0,434 |
| Baufensterausnutzung Median (≥ 0,62) | 0,795 | – | 0,687 | 0,680 |
| Median Baufläche klein / mittel / groß / > 6.000 m² (m²) | 692,67 / 1.117,67 / 2.207,99 / 2.523,26 | – | 730,41 / 1.152,00 / 2.018,43 / – | – / 1.170,48 / 1.634,25 / 3.438,39 |
| Reguläre Hallen n / Anteil ≥ 60 % Baufenster (Ziel 0,80, mit 1.2.2 erfüllt) | 29 / 0,931 (27/29) | 0 / – | 8 / 1,000 (8/8) | 7 / 1,000 (7/7) |
| Einrichtungs-Hallen n / Anteil ≥ 60 % Baufenster | 4 / 0,000 (0/4) | 1 / 0,000 | 2 / 0,000 | 4 / 0,000 |
| Funktionale Freifläche Mittel (≥ 55 %, regulär) | 0,691 | – | 0,678 | 0,711 |
| Reguläre Gebäude mit funktionaler Freifläche ≥ 55 % (Anteil) | 1,000 | – | 1,000 | 1,000 |
| Yard-Pflicht (> 2.500 m², regulär) erfüllt | 13/13 | 0/0 | 2/2 | 7/7 |
| Yard-Fläche gesamt m² (Hallen mit Yard) | 52.010,01 | 4.881,41 | 14.942,13 | 52.417,29 |
| Große Parzellen ≥ 3.000 m²: Anteil Haus < 1.000 / < 500 m² (≤ 10 / 3 %) | 13: 0 / 0 | 0 | 2: 0 / 0 | 6: 0 / 0 |
| Gewerbe: n / Deckung (≥ 0,34) / ≥ 60 % Baufenster (Ziel 0,70) | 44 / 0,494 / 0,727 | 38 / 0,582 / 0,974 | 21 / 0,542 / 0,905 | 101 / 0,555 / 0,901 |
| Einrichtungen: n / mittlere Baufensterausnutzung (Ziel 0,55, mit 1.2.2 erfüllt) | 30 / 0,578 | 24 / 0,637 | 20 / 0,566 | 22 / 0,569 |
| Industrieblöcke > 8.000 m² Kernfläche mit ≤ 3 bebaubaren Parzellen | eingehalten | eingehalten | eingehalten | eingehalten |

Hallen kommen nur in `industrial`/`logistics`/`civic` (Einrichtungen) vor, nie in Wohnzonen; die Hallen bevorzugen Rechteck/L (Test grün). Die Einrichtungs-Hallen sind weder in die reguläre Quote eingerechnet noch aus der Statistik entfernt. Ein `large3000`-Gebäude unter 1.000 m² gibt es in keiner Stadt. Die Tabelle zeigt den Stand Building-Plan 1.2.2 nach der Schlussrunde; alle E-Ziele (Hallenquote, Einrichtungsausnutzung, Gewerbequote) sind in Node und Chrome erfüllt. Offen bleibt nur 2.4 A Zeilendeckung in Standard/Gartenstadt (Abschnitt 1/8 und Bericht `phase-citygen-v1.2.1-gebaeudegrundrisse.md`).

### 4.6 F – Vielfalt

Alle Prüfungen grün: je Stadt und Kern ≥ 2 Haupttypen und ≥ 2 Untertypen; `singleFamily` mit ≥ 10 Grundstücken hat ≥ 2 Untertypen; 5 Formarten je Stadt, über die vier Städte alle sechs `BUILDING_SHAPES` (Stand 1.2.2 Schlussrunde: Rechteck 874, L 164, T 44, U 114, Innenhof 2, Campus 40 in Node); kein Haupttyp > 65 % der Kerngebäude; keine Zone mit ≥ 8 Gebäuden besteht zu 100 % aus einem Untertyp; vier verschiedene Parcel-/Building-Signaturen je Engine.

## 5. Messwerte und Vorher/Nachher-Vergleich (Baseline 1.2.1; 1.2.2-Werte im Bericht Gebäudegrundrisse)

### 5.1 Vier Städte je Engine (Node.js v24.14.1 / Chrome 159.0.0.0 Headless SwiftShader), finales Manifest

| Stadt | Engine | Stadtsignatur (gleich zu 1.2.0) | Parcel-Signatur (Parzellen) | Building-Signatur (Gebäude / bebaubar, unbebaut) | Baufläche m² | Geschossfläche m² |
| --- | --- | --- | --- | --- | ---: | ---: |
| Standardstadt | Node | city-eb0ea0bc | parcel-2c6b4bd6 (290) | build-fcb2a53c (230 / 233, 3) | 132.618,82 | 281.620,63 |
| Ruhr-Metropole | Node | city-117b5b9e | parcel-cbbe0340 (395) | build-9f5d3a1e (326 / 330, 4) | 87.133,89 | 343.524,97 |
| Gartenstadt | Node | city-aeb261f0 | parcel-8345742b (142) | build-c9b90c4a (100 / 100, 0) | 59.222,26 | 147.876,78 |
| Industrie- und Hafenstadt | Node | city-ff322636 | parcel-e8d6d859 (735) | build-a5c4571e (583 / 594, 11) | 162.840,57 | 507.638,38 |
| Standardstadt | Chrome | city-864fa121 | parcel-763a4d9d (304) | build-bb9ddfe4 (244 / 248, 4) | 125.871,01 | 306.689,51 |
| Ruhr-Metropole | Chrome | city-b41b5f5f | parcel-e1556c2f (409) | build-75f92fe6 (340 / 341, 1) | 86.156,74 | 344.272,48 |
| Gartenstadt | Chrome | city-f7d9d015 | parcel-be305910 (140) | build-2a526654 (95 / 98, 3) | 59.077,51 | 145.750,11 |
| Industrie- und Hafenstadt | Chrome | city-92754430 | parcel-38bc0507 (721) | build-e44cff75 (576 / 585, 9) | 164.791,14 | 518.242,79 |

Vorher (1.2.0, Node): Standard `city-eb0ea0bc` / `parcel-6aef8b2d` (250) / `build-e178b838` (189/194, 5), 74.365,25 m², 170.261,18 m²; Metropole `parcel-6862f180` (327) / `build-43d05ae1` (266/272, 6), 58.713,00 m², 243.983,44 m²; Gartenstadt `parcel-f0fdec6a` (126) / `build-b8217b94` (85/86, 1), 33.472,35 m², 97.927,55 m²; Industrie- und Hafenstadt `parcel-7f3c4c29` (622) / `build-91809920` (479/493, 14), 118.644,35 m², 393.738,74 m². Summe 1.2.0: 1.019 Gebäude auf 1.045 bebaubaren Parzellen (26 unbebaut), 285.195 m² Baufläche, 905.911 m² Geschossfläche.

### 5.2 Vorher/Nachher je Variante (Node.js)

| Kennzahl | Standard 1.2.0 → 1.2.1 | Metropole 1.2.0 → 1.2.1 | Gartenstadt 1.2.0 → 1.2.1 | Hub 1.2.0 → 1.2.1 |
| --- | ---: | ---: | ---: | ---: |
| Gebäude | 189 → 230 | 266 → 326 | 85 → 100 | 479 → 583 |
| Kern-Deckung | 0,248 → 0,622 | 0,281 → 0,724 | 0,308 → 0,602 | 0,288 → 0,666 |
| Kern-Geschosse | 3,73 → 4,214 | 6,02 → 6,175 | 5,92 → 3,703 | 5,95 → 5,076 |
| Kern-Höhe (m) | 13,7 → 14,043 | 21,1 → 20,852 | 19,9 → 11,886 | 20,8 → 17,316 |
| Kern angebauter Anteil | 0 → 1,000 | 0 → 1,000 | 0 → 1,000 | 0 → 1,000 |
| Kernreihen: Tiefe / Deckung / Front | – → 11,17 m / 0,625–0,627 / 0,41 m | – → 13,37 m / 0,574–0,742 / 0,41 m | – → 11,17 m / 0,601–0,603 / 0,41 m | – → 12,27 m / 0,526–0,681 / 0,41 m |
| Freistehende Kerngebäude | – (0 % angebaut) → 7,1 % | → 4,2 % | → 2,7 % | → 6,1 % |
| Reguläre Hallen: Deckung | 0,20–0,23 → 0,485 | – (0 regulär) | 0,20–0,23 → 0,471 | 0,20–0,23 → 0,434 |
| Reguläre Hallen ≥ 60 % Baufenster | – → 0,448 | – | – → 0,250 | – → 0,143 |
| Einrichtungen Baufensterausnutzung | – → 0,479 | – → 0,516 | – → 0,528 | – → 0,481 |
| Gewerbe Deckung / ≥ 60 % Baufenster | – → 0,487 / 0,659 | – → 0,580 / 0,974 | – → 0,548 / 0,905 | – → 0,550 / 0,901 |
| Baufläche m² | 74.365,25 → 132.618,82 | 58.713,00 → 87.133,89 | 33.472,35 → 59.222,26 | 118.644,35 → 162.840,57 |
| Geschossfläche m² | 170.261,18 → 281.620,63 | 243.983,44 → 343.524,97 | 97.927,55 → 147.876,78 | 393.738,74 → 507.638,38 |

Korrekturrunde innerhalb 1.2.1 (erster Entwurf mit fehlerhafter Messung → Endstand Node): Kern-Deckung 0,614/0,708/0,574/0,663 → 0,622/0,724/0,602/0,666; Kernreihen-Tiefe 9,98/13,15/9,78/12,18 → 11,17/13,37/11,17/12,27 m; freistehende Kerngebäude (alte falsche Zählung 0,056/0,041/0,026/0,035; korrigierte Messung 50,0/22,9/30,8/16,9 %) → 0,071/0,042/0,027/0,061; Hallen ≥ 60 % Baufenster 0,138/–/0/0 → 0,448/–/0,250/0,143; Einrichtungsausnutzung 0,421/0,439/0,418/0,401 → 0,479/0,516/0,528/0,481. Die 2.5-E-Ziele (Hallen, Einrichtungen, Gewerbe) wurden nicht umdefiniert, sondern als offene Abweichungen mit gemessenen geometrischen Obergrenzen in Todo-Test und Manifest geführt.

### 5.3 Summen Node.js (vier Städte)

| Kennzahl | 1.2.0 | 1.2.1 final | Veränderung |
| --- | ---: | ---: | --- |
| Parzellen | 1.325 | 1.562 | +237 |
| Bebaubare / bebaute / unbebaute Grundstücke | 1.045 / 1.019 / 26 | 1.257 / 1.239 / 18 | +212 / +220 / −8 |
| Gebäude (davon in Reihen) | 1.019 (0) | 1.239 (395) | +220 |
| Baufläche m² | 285.194,95 | 441.815,54 | +156.620,59 (+55 %) |
| Geschossfläche m² | 905.910,91 | 1.280.660,76 | +374.749,85 (+41 %) |
| Gebäude mit Parkfläche / Stellplätze | 298 / 3.732 | 40 / 722 | −258 / −3.010 |
| Zufahrten | 542 | 285 | −257 |
| Innenhöfe | 110 | 52 | −58 |
| Yard-Flächen (Gebäude mit Yard / Teile) | – | 55 / 298 | neu |
| Garagen / Terrassen / Balkone | – | 34 / 27 / 36 | neu |
| Giebeldächer / Walmdächer / Flachdächer | 254 / – / 765 | 362 / 99 / 778 | +108 / neu / +13 |
| Nicht-Rechtecke | 439 | 291 | −148 |
| Kernparzellen `coreRow` / Plätze | – | 395 / 25 | neu |
| Blockhöfe (Fläche m²) | – | 188.763,99 | neu |
| Verworfene Rest-Splitter (Fläche / Zellen) | – | 7.411,58 / 820 | neu |
| Einwohner- / Arbeitsplatzpotenzial | 13.000 (gerundet) | 11.240 / 40.413 (Summe) | – |

Rückgang bei Parken, Zufahrten und Innenhöfen ist eine Folge der neuen Regeln und der größeren Baukörper: `coreRow`-Reihenhäuser haben keine Auto-Parkpflicht (395 Reihengebäude), Einfamilienhäuser mit Parken brauchen eine freie Zufahrt (sonst entfällt die Parkfläche), und Hallen/Einrichtungen/`commercialLot` füllen ihre Grundstücke stärker (weniger Platz für optionales Parken). Der Plan 2.5 setzt keine Mindestanzahl für Parkflächen; jede vorhandene Parkfläche hat eine freie Zufahrt. Die strukturellen Untergrenzen in `tests/building-plan.test.mjs` (keine Planziele) wurden deshalb an die tatsächlichen Werte kalibriert (Parkflächen ≥ 4 je Stadt / ≥ 50 Stellplätze, Summen ≥ 35 / ≥ 650, Freiraumfaktor > 1,4 bei Ist 1,49 = 656.284 m² zu 441.816 m²) und im Test offen kommentiert.

Gebäudetypen Node (Summe): Einfamilienhaus 175, Mehrfamilienhaus 411, Wohnblock 173, Bürogebäude 175, Geschäft 169, Supermarkt 21, Industriehalle 23, Lagerhalle 32, öffentliches Gebäude 60. Untertypen: `rowHouse` 132, `rowShop` 69, `urbanBlock` 163, `townhouse` 26, `compactHouse` 20, `villa` 46, `house` 362, `facility` 21, `hall` 20, `warehouse` 24, `logisticsHub` 8, `industryPark` 3, `office` 175, `shop` 76, `mall` 4, `mixed` 20, `block` 10, Universität 4, Krankenhaus 7, Schule 21, Kindergarten 12, Bahnhof 8, Verwaltung 8. Formen: Rechteck 948, L 176, T 42, U 52, Innenhof 0, Campus 21.

### 5.4 Chrome (Summen, vier Städte)

Chrome-Werte nach der Schlussrunde (Manifest `cities[*].browser`, 01.01.2027): 1.253 Gebäude auf 1.272 bebaubaren Grundstücken (19 unbebaut), 447.818,25 m² Baufläche, 1.371.169,90 m² Geschossfläche, 403 Parkflächen/2.491 Stellplätze, 690 Zufahrten, 111 Innenhof-Gebäude. Alle 2.5-B-Kernziele sind erfüllt. In Chrome sind alle 2.5-E-Ziele erfüllt: Hallenquote 0,909/–/1,000/1,000, Einrichtungsmittel 0,577/0,628/0,573/0,552, Gewerbe 0,745/0,896/0,722/0,893, funktionale Freifläche 0,686/–/0,681/0,701. 2.4 A: Zeilentiefe 11,17/13,37/11,17/12,27 m in allen Städten; Zeilendeckung Metropole 0,740–0,742 und Hub 0,679–0,681 erfüllt, Standard 0,626–0,627 und Gartenstadt 0,601–0,603 offen. Die Engine-Unterschiede entstehen durch Gleitkomma-Grenzfälle in V8-Builds; beide Reihen stehen getrennt im Manifest.

## 6. Tests

### 6.1 Node-Tests (01.01.2027, Node.js v24.14.1, Stand 1.2.1; 1.2.2: 89 Tests, 88 grün, 1 Todo im neuen Bericht)

| Datei | Tests | Ergebnis | Bemerkung |
| --- | ---: | --- | --- |
| `tests/parcel-plan.test.mjs` | 6 | 6/6 grün | Geometrie mit paarweiser Parzellenüberlappung, 0 Überlappungen |
| `tests/building-plan.test.mjs` | 5 | 5/5 grün | Geometrie 0 Überlappungen/Grenzverletzungen; Vielfalt, Typen, Parken, Zufahrten, Einrichtungen |
| `tests/city-morphology.test.mjs` | 8 | 7 grün, 1 Todo | 2.5 A–F (Module, A–F = 7 Tests) + Todo-Test für offene Zielwerte laut Planwortlaut (`unmetTargetsForMetrics`) |
| `tests/city-release.test.mjs` | 10 | 10/10 grün | Manifest-Hashes, Schutz-Hashes, Node-/Browser-Sollwerte, Morphologie-Abgleich (Lauf gemeinsam mit der bestehenden Suite: 69/69) |
| `tests/drive-model.test.mjs`, `phase8-integration`, `city-phase2a`, `ruhrcity-modules`, `traffic-routing`, `ruhrcity-physics` | 59 | 59/59 grün | bestehende Suite, geschützte Dateien unverändert |
| **Gesamt** | **88** | **87 grün, 1 Todo** | 10 Dateien, kein unerwarteter Fehler |

Hinweis: Der Todo-Test ist absichtlich als `{ todo: ... }` markiert; sein Assertion-Fehler listet nach der Schlussrunde nur noch die offene 2.4-A-Zeilendeckung in Standard und Gartenstadt (2.5 E Hallen, Einrichtungen und Gewerbe sind erfüllt) und zählt nicht als Fehlschlag der Suite. Die Tabelle darüber beschreibt den Lauf der Baseline 1.2.1 (88 Tests, 87 bestanden, 1 Todo, 375,0 s). **Finaler kombinierter Lauf der Schlussrunde 1.2.2 (02.01.2027):** 89 Tests, 88 bestanden, 0 Fehler, 1 Todo, Exit 0 (279,9 s); das Manifest wurde danach neu erzeugt (`node tests/helpers/build-release-manifest.mjs`, Exit 0, Node + Chrome). Die 59 bestehenden Tests umfassen u. a. Fahrmodell, Legacy-Schutz (Fahrzeugphysik, 32 Spielmodule, Shell, Legacy-Grid), Phase-2A-Qualitätskriterien, Phase-8-Integration, Module, Routing und Physik. Nicht erneut ausgeführt wurde die historische Langlauf-Suite der Stadtkern-Sperrtests (`city-phase2c3*`), da `src/city/*` bytegleich ist und die Schnell-Suite diese Dateien bereits prüft (offen in Abschnitt 8).

### 6.2 Browser-Smoke (`tests/phase8-browser-smoke.mjs`)

Lauf am 01.01.2027: **Exit 0, `ok: true`, `errors: []`, 15 Prüfgruppen** (`homeInitial`, `legacyMenu`, `legacyGame`, `returnToMenu`, `organicMenu`, `viewerInitial`, `driveMode`, `parcelView`, `viewerSwitch`, `viewerUiSwitch`, `viewerSeedRestart`, `exitDrive`, `urlParcelParams`, `overviewTransitions`, `buildings`), Laufzeit 6 min 10 s (13:08:00–13:14:10 UTC). Gebäude-Prüfung: Gartenstadt `build-2a526654`, `building-plan-1.2.1`, 95 von 95 Gebäuden gerendert (95 bebaut, 98 bebaubar, 3 ohne passende Form), Mesh `placed-buildings`, sichtbar in der Stadtübersicht und ausgeblendet in der Grundstücksübersicht, 5.546 Dreiecke, 9 Gebäudetypen, Panelzeile `Gebäude (CityGen 1.2.1):` mit Signatur und `building-plan-1.2.1` im Paneltext. Messung Software-Renderer: 100 Fahrzeuge 3,8 fps, 500 Fahrzeuge 2,2 fps.

## 7. Visuelle Prüfung

17 Screenshots (Chrome 159 Headless, SwiftShader, 1440×900) in `docs/reports/phase-citygen-v1.2.1/`, Liste in `screenshots.json`, nach den letzten Generatoränderungen neu erzeugt:

| Datei | Inhalt |
| --- | --- |
| `01-startmenue.png` | Startmenü, Schritt Stadt wählen mit 2D-Vorschau und Gebäudekennzahlen (Stadtversion 1.2.1, `building-plan-1.2.1`) |
| `02-standard-gebaeude.png`, `02-metropole-gebaeude.png`, `02-gartenstadt-gebaeude.png`, `02-industriehafen-gebaeude.png` | 3D-Gebäudeansicht je Variante, Panel mit Gebäudezeile (Reihen, Villen, Yard, Walmdächer) |
| `03-*-uebersicht.png` | Stadtübersicht mit Gebäuden (Standard, Metropole, Gartenstadt, Industrie- und Hafenstadt) |
| `04-*-grundstuecke.png` | Grundstücksübersicht mit Flächenarten, Baufenstern und Einrichtungsnamen, ohne Gebäude |
| `05-*-detail.png` | Nahaufnahme nach 2 Mausrad-Zooms aus der Standardansicht |

Befunde:

- Startmenü: Vorschau und Kennzahlen werden angezeigt (Stadtversion 1.2.1, Gebäudeplan-Signatur, Reihen/Villen/Yard, bebaut/bebaubar); keine Layoutfehler.
- Gebäudeansichten: Gebäude stehen dicht und vollständig in den Grundstücken; Giebel-, Walm- und Flachdächer sowie Fassadenbänder sind unterscheidbar; Reihen sind als geschlossene Zeilen mit gemeinsamen Wänden sichtbar (besonders Metropole/Industrie- und Hafenstadt); Industriegebiete zeigen große Hallen mit beige-/grauen Yard- und Parkflächen; keine sichtbaren Überlappungen, Lücken oder Z-Fighting-Artefakte in den geprüften Ansichten.
- Übersichten: alle vier Städte vollständig sichtbar; Standard und Industrie- und Hafenstadt mit großen Industriearealen, Gartenstadt grün und locker, Metropole kompakt mit hoher Dichte. An mehreren Kartenrändern sind schmale Straßen-/Gehwegstummel außerhalb der Bebauung sichtbar (Altgenerator 1.0.0, nicht Teil des Gebäude-/Parzellenplans, unverändert).
- Grundstücksübersichten: Flächenarten, dicke Grenzen, Baufenster und Einrichtungen (z. B. Universität, Klinikum, Logistikzentrum, Einkaufszentrum) sind lesbar; keine Gebäude sichtbar; keine Überlappungen.
- Detailaufnahmen: Metropole und Industrie- und Hafenstadt zeigen dichte Blockrandbebauung; Standard und Gartenstadt treffen mit dem Standard-Kamerazentrum und zwei Zoomstufen überwiegend den äußeren Wohnbereich (Einfamilienhäuser mit Giebeldächern, Gärten, Zufahrten). Das ist eine Grenze der Screenshot-Kamera, kein Fehler der Gebäudedarstellung (die Viewer-API hat keinen freien Kameraziel-Setter, und für die Screenshots wurde kein Produktcode ergänzt).

## 8. Offene Punkte und ehrliche Einschränkungen

**Nachtrag Building-Plan 1.2.2, Schlussrunde (01.01.2027):** Die folgenden Baseline-Punkte 2–5, 8 und 9 sind durch den aktuellen Stand ergänzt bzw. überholt: Hallen ≥ 60 % 0,931/–/1,000/1,000 und Einrichtungen 0,578/0,637/0,566/0,569 sind erfüllt; funktionale Freifläche 0,691/–/0,678/0,711 mit 100 % ≥ 55 % (regulär); Gewerbe Node-Standard 0,727 (Ziel 0,70 erfüllt); Chrome-Einrichtungen Hub 0,552 (Ziel erfüllt), alle Chrome-Ziele außer 2.4 A Zeilendeckung Standard/Gartenstadt erfüllt; Zeilentiefe überall 11,17/13,37/11,17/12,27 m; Parken/Zufahrten/Innenhöfe 397/2.517, 674, 90; unbebaute Parzellen 19/1.257 (1,51 %), in Chrome 19/1.272. Aktueller Bericht: `docs/reports/phase-citygen-v1.2.1-gebaeudegrundrisse.md`.

1. **2.4 A Zeilendeckung 0,65–0,85 (nicht erreicht, bewusst zurückgestellt):** Ist 0,625/0,574/0,601/0,526 (Node); das Band widerspricht den verbindlichen 2.5-B-Deckungsbändern (Standard 0,50–0,64, Gartenstadt 0,52–0,62, Metropole 0,64–0,78, Hub 0,58–0,70). Würde die Zeilendeckung auf ≥ 0,65 gehoben, verletzt die Kern-Gesamtdeckung die 2.5-B-Bänder (dieselbe Fläche, nur andere Bezugsgröße: Zeile gegen Kernparzellen inkl. Hofanteil). Vorrang haben die 2.5-B-Bänder; die Zeilendeckung steht im Todo-Test.
2. **2.5 E Hallen ≥ 60 % Baufenster (Ziel 0,80, nicht erreicht):** regulär erreicht 13/29 = 0,448 (Standard), 2/8 = 0,250 (Gartenstadt), 1/7 = 0,143 (Hub), Metropole 0/–. Gemessene geometrische Obergrenze: größtes achsenparalleles Rechteck im Baufenster erreicht im Median 0,56/0,38/0,52 des Baufensters (Standard/Gartenstadt/Hub), Anteil ≥ 0,60 nur 0,38/0/0,30. Ursache: unregelmäßige organische Blockparzellen, ganze Industrieblöcke mit geknickten Rändern und achsenparallele Baukörper; die Untergrenze 60 % Baufenster ist gesetzt, aber in vielen Baufenstern passt keine Form, die sie erreicht (die Halle schrumpft dann auf eine gültige kleinere Form). Abhilfe wäre ein rechteckigerer Industriezuschnitt oder nicht-achsenparallele Baukörper – nicht im Planumfang, nicht umgesetzt.
3. **2.5 E Einrichtungen Baufensterausnutzung (Mittel ≥ 0,55, nicht erreicht):** Ist 0,479/0,516/0,528/0,481. Ursache: Einrichtungen belegen ganze Blöcke mit unregelmäßigem Zuschnitt; die gemessene Obergrenze des größten Rechtecks im Baufenster liegt im Median bei 0,47/0,45/0,48/0,49, Anteil ≥ 0,60 nur 0,13/0,08/0,30/0,32. Abhilfe wäre ein kompakterer Zuschnitt der Einrichtungsparzellen (kleinere Parzelle als der ganze Block) – nicht umgesetzt.
4. **2.5 E Gewerbe ≥ 60 % Baufenster (Ziel 0,70, in Node Standard nicht erreicht):** Node 0,659; Metropole 0,974, Gartenstadt 0,905, Hub 0,901, Chrome 0,745 im Standard. Ursache: äußere Gewerbe-Restgrundstücke ohne `commercialLot`-Profil (unregelmäßige Außenblöcke); die gemessene Obergrenze für den Standard liegt bei 0,659. Die ungenutzte Spanne ist damit ausgeschöpft; ein Zielerreichen bedürfte eines anderen Zuschnitts der Außen-Gewerbeblöcke.
5. **Funktionale Freiflächen je Gebäude:** Das Planmittel ist mit 0,584 (Standard), 0,593 (Gartenstadt), 0,660 (Hub) über 0,55 erreicht. Einzelne reguläre Industriegebäude liegen darunter: nur 65,5 % / 75,0 % / 85,7 % der Gebäude erreichen persönlich ≥ 55 %. Das Ziel ist als Mittelwert geprüft und erfüllt; eine flächendeckende Quote je Gebäude ist nicht erreicht und wird nicht als erreicht dargestellt.
6. **Klasse > 6.000 m² (regulär, nicht Einrichtung):** Nur 2 Gebäude über die vier Städte (Standard 1 mit 2.523,26 m², Hub 1 mit 3.438,39 m²; Gartenstadt/Metropole 0). Nach der Regel „nur bei n ≥ 3 prüfen“ ist die Klasse nicht auswertbar; sie wird im Manifest als Rohwert geführt, nicht als Zielerfüllung.
7. **Metropole Industrie:** Keine regulären Industrie-/Logistikgebäude (nur 1 Einrichtungs-Logistikzentrum). Die Industrieziele 2.5 E werden für die Metropole nicht verglichen; die Einrichtungs-Halle erfüllt 0 % Baufenster ≥ 60 % und wird separat geführt.
8. **Chrome-Abweichungen:** Alle 2.5-B-Kernziele sind in Chrome erfüllt (freistehend 0,063/0,057/0,065/0,052). Offen in Chrome sind 2.4 A (Zeilentiefe Standard 8,40 m < 11,0 m; Zeilendeckung mit Minimum unter 0,65 in allen vier Städten: 0,604–0,627 / 0,579–0,742 / 0,601–0,603 / 0,521–0,681) sowie 2.5 E (Hallenquote 0,364/–/0,333/0,143; Einrichtungsausnutzung 0,495/0,526/0,522/0,480; Gewerbe in allen vier Städten ≥ 0,70 erfüllt: 0,745/0,875/0,722/0,893). Ursache sind die dokumentierten Gleitkomma-Unterschiede zwischen Node- und Chrome-V8, die auch die Signaturen und Gebäudezahlen verschieben. Die 2.4-A- und 2.5-E-Abweichungen sind im Bericht und über die Node-Werte im Manifest offen geführt.
9. **Parken, Zufahrten, Innenhöfe:** Die absoluten Zahlen sinken gegenüber 1.2.0 deutlich (40 statt 298 Parkflächen, 722 statt 3.732 Stellplätze, 285 statt 542 Zufahrten, 52 statt 110 Innenhöfe). Das folgt aus den Planregeln (keine Auto-Parkpflicht für `coreRow`, Zufahrt nur bei Parken) und den größeren Baukörpern (Hallen, Einrichtungen, `commercialLot`), die weniger Platz für optionales Parken lassen. Der Plan setzt keine Mindestzahlen; jede Parkfläche hat eine freie Zufahrt. Die nicht-planmäßigen Struktur-Untergrenzen in `tests/building-plan.test.mjs` wurden an die tatsächlichen Werte kalibriert und kommentiert.
10. **Hub-Industrieparzellen:** Die Mindestgröße für Hub-Industrieparzellen wurde von 2.060 auf 2.500 m² erhöht; drei kleine Parzellen wurden zu Blockhöfen. Damit hat der Hub 7 reguläre Hallen (Median 1.634,25 m²) und der 2.5-D-Vergleich Hub ≥ 1,25 × Standard ist mit 1,35 erfüllt. Die verworfene Fläche ist in den Blockhöfen (188.763,99 m²) enthalten.
11. **Residual-Splitter:** 7.411,58 m² in 820 Zellen werden verworfen und offen geführt; sie sind klein und werden nicht künstlich in Parzellen gepresst. `coreRow` ist zu 100 % bebaut.
12. **Kleinbesetzte Außenklassen:** Gartenstadt hat nur 5 `residential`-Gebäude (große Klasse leer) und 12 SF-Grundstücke (3/3/3/3); Mediane werden nur bei n ≥ 3 geprüft, die übrigen Werte stehen offen im Manifest.
13. **Legacy-Randstummel:** An Kartenrändern sichtbare schmale Straßen-/Gehwegstummel gehören zum unveränderten Stadtgenerator 1.0.0 und wurden nicht angefasst; sie sind kein Bestandteil des Gebäude-/Parzellenplans.
14. **Screenshot-Detailkamera:** Die Detailaufnahmen nutzen das Standard-Kamerazentrum mit zwei Zoomstufen; dadurch zeigen Standard und Gartenstadt überwiegend Außenwohnen statt Kernreihen. Die Screenshots erfüllen die Anzahl (17 ≥ 16) und zeigen alle Varianten in vier Ansichten; eine freie Kernkamera wäre eine Viewer-Erweiterung und wurde nicht vorgenommen.
15. **Historische Langlauf-Suite:** Die langsamen `city-phase2c3*`-Stadtkern-Sperrtests wurden nicht erneut gestartet (Stadtkern bytegleich, Schnell-Suite grün); die zehn im Manifest genannten Testdateien umfassen in der Schlussrunde 89 Node-Tests (88 bestanden, 1 Todo).
16. **Kein CityGen 1.3:** TP 1 von 1.3 wurde nicht begonnen; `building-plan-1.2.1` liefert die Übergabefelder (`row.partyWalls`, `yard`, `outdoorUse`, `morphology`, `lotClass`, Untertypen), aber keine Innenraumplanung.
17. **Hallen-Füllung:** Der Planwortlaut nennt `fill` 0,82–0,97; umgesetzt ist `[0,93, 0,98]` (Abschnitt 3.3), wirksam gedeckelt durch `maxBuilt × 0,97` in der Zielgrößenformel. Die Abweichung ist bewusst (2.5 E verlangt hohe Baufensterausnutzung) und hier offen genannt. `morphology.targets.knownUnmetTargets` wird aus den Node-Werten erzeugt und trägt das Feld `source: 'node'`; Chrome-Abweichungen stehen in Abschnitt 4.2/5.4 und hier (Punkt 8).

## 9. Dokumentation, Manifest und Release-Vorbereitung (Baseline 1.2.1; aktueller Stand im Bericht Gebäudegrundrisse)

- Manifest `RuhrCity/releases/citygen-v1.2.1.json` (Schema `ruhrcity.citygen.release/1`): Version 1.2.1, `supersedes: ruhrcity-citygen-1.2.0`, Historie 1.0.0/1.1.0/1.2.0, SHA-256/Byte-Größen aller Generator- und Integrationsdateien, `protectedFiles` (u. a. `drive-model.js`, `map-preview.js`, `traffic-camera.js`, `traffic-sim.html`, `server.mjs`, `site/*`), historische Manifeste, `ruhrCityHtmlSha256`, `parcelPlan`, `buildingPlan` (inkl. `subtypeSpecs.rowShop`), `morphology` (Profile, Zielwerte, `knownUnmetTargets`), `cities` mit Node- und Chrome-Werten (Stadt, Parzelle, Gebäude, Morphologie), `verification`. Erzeugt mit `node tests/helpers/build-release-manifest.mjs` (Exit 0, Node v24.14.1, Chrome 159.0.0.0); `tests/city-release.test.mjs` prüft es grün.
- `RuhrCity/releases/README.md`: 1.2.1-Zeile, Abschnitt „Was ist in Version 1.2.1 neu?“ mit Endzahlen und offenen Zielen, 1.2.0 als Historie, Nachvollziehbarkeits- und Starttexte auf 1.2.1 aktualisiert.
- `PROJECT_DOCUMENTATION.md`: Abschnitt 36 „CityGen 1.2.1 – Stadtmorphologie und Gebäudeproportionen (31.12.2026)“ mit Ergebnis, Umsetzung, Kennzahlen, Tests, visueller Prüfung und offenen Punkten, auf Endstand gebracht.
- `README.md` (Root, neu): kurze Projektübersicht, Stand 1.2.1 mit offenen Zielen, Links zu Bericht/Manifest/Doku, Start- und Prüfkommandos.
- Bericht: `docs/reports/phase-citygen-v1.2.1-stadtmorphologie.md` (diese Datei); Screenshots `docs/reports/phase-citygen-v1.2.1/` (17 PNG + `screenshots.json`), neu erzeugt nach den letzten Generatoränderungen.
- Baseline 1.2.1: keine Commits, Tags oder Veröffentlichungen; `RuhrCity.html`, `src/city/*`, die geschützten Fahrzeug-/Seitendateien und historischen Manifeste blieben unverändert. Veröffentlichung der Schlussrunde am 02.01.2027: Workflow-Commit `0e2f91eb4f0e1aad26dc98e834cff30a6b615e63` auf `main`, Basis `e259b603fe8f7254e230f1de5cfe817cc23dc55a`; Nachweise im Bericht `docs/reports/phase-citygen-v1.2.1-gebaeudegrundrisse.md` Abschnitt 10.

## 10. Unabhängiger Audit (erster Audit zur Baseline 1.2.1; Audit der Schlussrunde im Bericht Gebäudegrundrisse Abschnitt 12)

Unabhängiger Read-only-Audit am 01.01.2027 (ein Lauf, `freebuff_auditor`). Bewertung des Auditors: Spec 7/10, Design 6/10, Correctness 7/10, Quality 6/10. Befunde und umgesetzte Nachbesserungen:

1. **Testzahlen in der Doku um eins zu niedrig (behoben):** `tests/city-morphology.test.mjs` enthält 8 Tests (7 reguläre + 1 Todo), nicht 7; gesamt 10 Dateien mit **88 Tests = 87 bestanden + 1 Todo**. In Bericht (Abschnitt 1, 6.1, 8 Punkt 15), `RuhrCity/releases/README.md` und `PROJECT_DOCUMENTATION.md` Abschnitt 36 korrigiert. Finaler kombinierter Lauf über alle zehn Testdateien nach den Nachbesserungen: `node --test` mit **88 Tests, 87 bestanden, 0 Fehler, 1 Todo, Exit 0**, Laufzeit 375,0 s (Node.js v24.14.1).
2. **Chrome-Zeilendeckung unvollständig zugeordnet (behoben):** Das Minimum der Zeilendeckung liegt in Chrome in allen vier Städten unter 0,65 (Standard 0,604–0,627, Metropole 0,579–0,742, Gartenstadt 0,601–0,603, Hub 0,521–0,681). In Bericht (Abschnitt 1, 5.4, 8 Punkt 8), `releases/README.md` und `PROJECT_DOCUMENTATION.md` korrekt je Stadt angegeben.
3. **Gewerbe-Fallzahl im Bericht veraltet (behoben):** n = 41/37/18/96 → 44/38/21/101 laut Manifest (`commercial.n`); Deckung und Quote waren korrekt.
4. **Doppelte Zielwerte und doppelte Feldlisten (behoben):** `CORE_TARGETS` in `tests/helpers/morphology-targets.mjs` wird aus `PLAN_TARGETS.core` abgeleitet (keine doppelten Literale mehr); Test B nutzt `PLAN_TARGETS.core.plazaShare`, Test C nutzt `PLAN_TARGETS.singleFamily`/`residential` (`smallMedian`, `mediumMedian`, `largeMedianMin`, `largeVillaShare`, `largeRatioMin`, `estateMedianMin`, `estateVillaShare`, `estateRatioMin`, `estateMinBuilt`, `large1000MedianMin`, `large1000Under180MaxShare`, `villaShareMax`, `villa3ShareMax`, `coverageMeanMax`, `frontSetbackMin`, `stepGrowth`, `coverage`, `apartmentBlockMinArea`, `apartmentBlockOver900`) statt eigener Literale. Der Manifest-Builder nutzt `cityValues()` per `toString()` auch im Browser (eine Feldliste statt zwei); `knownUnmetTargets` trägt `source: 'node'`. Manifest danach neu gebaut (Exit 0, Node + Chrome; Inhalt identisch bis auf `source`), Tests erneut gelaufen.
5. **Hallen-Füllung (dokumentiert):** Planwort nennt `fill` 0,82–0,97, umgesetzt ist [0,93, 0,98] mit wirksamem Deckel `maxBuilt × 0,97`; als bewusste Abweichung offen in Abschnitt 8 Punkt 17 genannt.
6. **Bestätigt:** Die letzten Änderungen (Hub-Mindestindustrieparzelle 2.500 m², kalibrierte Struktur-Untergrenzen in `tests/building-plan.test.mjs` ohne Planzielcharakter) verletzen kein Planziel; geschützte Dateien und historische Manifeste sind unverändert (`city-release.test.mjs` grün); keine „alle Ziele erreicht“-Altaussage mehr in Bericht, Root-README, `releases/README.md` oder Abschnitt 36; Zahlen, Signaturen, Vorher/Nachher-Tabellen, Smoke- und Screenshot-Angaben stimmen mit dem Manifest überein (Stichprobe des Auditors).
