# Phase CityGen 1.2.1 – Gebäudegrundrisse für Industrie, Logistik und Einrichtungen (01.01.2027)

## 1. Ergebnis

Building-Plan 1.2.2 (`ruhrcity-buildings-1.2.2`) ist umgesetzt, gemessen, geprüft und dokumentiert. Die Stadtversion bleibt 1.2.1 (`ruhrcity-citygen-1.2.1`, Stadtgenerierung unverändert 1.0.0), Parcel-Plan bleibt 1.2, Morphologie bleibt 1.2.1. Neu ist das reine Geometriemodul `RuhrCity/src/buildings/complex-fit.js`; `building-generator.js` nutzt es für gedrehte Gebäuderahmen, mehrteilige verbundene Komplexe, funktionale Ladezonen, Dienstbänder und feste Einrichtungs-Flächendeckel.

**Ehrlicher Stand der Planziele (Node.js v24.14.1, finales Manifest):**

- **2.5 E Reguläre Hallen ≥ 60 % Baufenster (Ziel 0,80): erfüllt.** Standard 0,931 (27/29), Gartenstadt 1,000 (8/8), Industrie- und Hafenstadt 1,000 (7/7); Metropole hat 0 reguläre Hallen (nicht vergleichbar).
- **2.5 E Einrichtungen mittlere Baufensterausnutzung (Ziel ≥ 0,55): erfüllt.** Standard 0,578, Metropole 0,637, Gartenstadt 0,566, Hub 0,569. Keine Einrichtung überschreitet ihre funktionale Obergrenze (`overCap` 0 in allen Städten). Ursache der früheren Lücke war die Zielflächenregel für Einrichtungs-Hallen: Im Hub sind die Hallenparzellen deutlich größer als die festen Funktionsdeckel, und der bisherige Zielfaktor 0,50 schöpfte die zulässige Funktionsfläche nicht aus. Der Zielfaktor 0,60 für Hub-Einrichtungs-Hallen (übrige Varianten 0,50 aus Freiraumgründen) nutzt die zulässige Fläche innerhalb der unveränderten Deckel; keine Halle überschreitet ihre Obergrenze und keine Fläche liegt außerhalb von Parzelle/Baufenster.
- **2.5 E Gewerbe ≥ 60 % Baufenster (Ziel 0,70): erfüllt.** Standard 0,727 (32/44), Metropole 0,974, Gartenstadt 0,905, Hub 0,901. Ursache der früheren Standard-Lücke waren Rückfall-Gewerbegrundstücke (`standardLot`) mit langen, flachen oder keilförmigen Baufenster ohne `commercialLot`-Profil: das Seitenverhältnis war auf `spec.maxAspect` begrenzt. Für `commercial` + `standardLot` nutzt die Suche nun das erweiterte Baufenster-Verhältnis (bis 16) und zusätzliche lange Streifenverhältnisse; die bisherigen Verhältnisse behalten ihr altes Limit.
- **2.4 A Zeilendeckung (Ziel 0,65–0,85): teilweise erreicht.** Metropole 0,740–0,742 und Hub 0,679–0,681 erreichen das Band (vorher 0,574–0,742 / 0,526–0,681), weil `placeRowBuilding` zuerst das geschlossene Rechteck (volle Baufensterbreite/-tiefe) und L nur noch als Rückfall versucht. Standard 0,625–0,627 und Gartenstadt 0,601–0,603 bleiben offen: dort begrenzen die Parzellentiefen (`lotDepth` 17,8/18,5 m) bei `buildDepth` 11,2 m die Zeilendeckung geometrisch auf rund 0,628/0,605, und das 2.4-A-Band widerspricht dem verbindlichen 2.5-B-Deckungsband. Zeilentiefe (11,17/13,37/11,17/12,27 m) und Frontabstand (0,41 m) liegen überall in den Bändern; zu flache zugeschnittene Eck-Baufenster (< 11 m) werden nicht mehr als Zeile gebaut.
- **2.5 E Funktionale Freifläche (Mittel ≥ 55 %): erfüllt.** Standard 0,691, Gartenstadt 0,678, Industrie- und Hafenstadt 0,711; Metropole ohne reguläre Industrie/Logistik nicht vergleichbar. Die 44 regulären Industrie-/Logistikgebäude (29/0/8/7) erreichen persönlich alle ≥ 55 % (`functionalShare55` 1,0; Minimum 0,597 / 0,550 / 0,624). Die 11 Einrichtungs-Hallen mit Yard sind getrennt geführt; zusammen mit den 44 regulären Hallen bilden sie die 55 Hallen mit Yard/Ladezone. Yard-Pflichtfälle 13/13, 2/2, 7/7 erfüllt (0 fehlend); Ladezone in jeder der 55 Hallen vorhanden (0 fehlend, 8 Ausnahmen mit 6–12 m Wandlänge).
- **Weiterhin offen (nicht umdefiniert):** nur noch 2.4 A Zeilendeckung in Standard (0,625) und Gartenstadt (0,601); beide stehen im Todo-Test und in `morphology.targets.knownUnmetTargets`. Die früheren Lücken 2.5 E Gewerbe Standard und Chrome-Einrichtungsmittel Hub sind geschlossen.
- **Chrome (Headless 159.0.0.0) getrennt:** Reguläre Hallenquote 0,909 (20/22) / – / 1,000 (9/9) / 1,000 (7/7); Einrichtungen 0,577 / 0,628 / 0,573 / **0,552** (alle ≥ 0,55); funktionale Freifläche 0,686 / – / 0,681 / 0,701 (`functionalShare55` 1,0); Gewerbe 0,745 / 0,896 / 0,722 / 0,893; Zeilentiefe jetzt in allen vier Städten 11,17/13,37/11,17/12,27 m. Offen bleibt in Chrome nur die Zeilendeckung in Standard (0,626–0,627) und Gartenstadt (0,601–0,603); Metropole 0,740–0,742 und Hub 0,679–0,681 erfüllen das Band. Die Node-/Chrome-Unterschiede sind Gleitkomma-Grenzfälle der V8-Builds und werden getrennt berichtet.
- **Geometrie:** 0 Gebäudeüberlappungen, 0 Teile außerhalb Parzelle/Baufenster, 0 Überlappungen von Yard/Parken/Zufahrt mit Gebäuden, `driveOverlap 0`, `frameBad 0`, 96/96 Einrichtungen gebaut, 6 Formnamen unverändert; Freiraum 640.829,70 m² zu 456.905,16 m² Baufläche (Faktor 1,4025 > 1,4).
- **Laufzeit (Node, `measure-hall-fit.mjs`, Einzelmessung):** Standard 30,2 s, Metropole 16,3 s, Gartenstadt 11,6 s, Hub 27,9 s – alle unter den Budgets (+25 % über 1.2.1: 53,0 / 24,3 / 17,5 / 29,6 s). Speicher (heapUsed) 116 / 196 / 99 / 249 MB (RSS 276 / 382 / 429 / 444 MB).
- **Tests:** 89 Node-Tests in zehn Dateien: **88 bestanden, 0 Fehler, 1 Todo, Exit 0** (279,9 s); Browser-Smoke und 17 Screenshots werden in Abschnitt 8 berichtet. Zwei unabhängige Node-Läufe (`measure-hall-fit.mjs` und Manifest) liefern dieselben Signaturen `build-9fa06884` / `build-b21b404e` / `build-61eaf422` / `build-88227072`.
- Veröffentlichung auf `main` im Repository `DerSchmongole/ruhrcity` ist beauftragt; Commit-ID und Links stehen nach dem Upload in Abschnitt 10.

## 2. Ausgangsstand (Baseline 1.2.1)

Die Baseline vor der ersten Codeänderung liegt in `docs/reports/phase-citygen-v1.2.1/gebaeudegrundrisse-baseline.json` (Node.js v24.14.1).

| Kennzahl (Node) | Standard | Metropole | Gartenstadt | Hub |
| --- | ---: | ---: | ---: | ---: |
| Gebäude | 230 | 326 | 100 | 583 |
| Baufläche m² | 132.618,82 | 87.133,89 | 59.222,26 | 162.840,57 |
| Geschossfläche m² | 281.620,63 | 343.524,97 | 147.876,78 | 507.638,38 |
| Parkflächen / Stellplätze | 14 / 282 | 6 / 59 | 5 / 106 | 15 / 275 |
| Zufahrten / Gebäude mit Innenhof | 86 / 11 | 47 / 12 | 18 / 1 | 134 / 28 |
| Reguläre Hallen n / Mittel Baufläche/Baufenster / Anteil ≥ 60 % | 29 / 0,566 / 0,448 | 0 / – / – | 8 / 0,556 / 0,250 | 7 / 0,491 / 0,143 |
| Einrichtungen n / Mittel Baufläche/Baufenster | 30 / 0,479 | 24 / 0,516 | 20 / 0,528 | 22 / 0,481 |
| Funktionale Freifläche Mittel / Anteil ≥ 55 % | 0,584 / 0,655 | – | 0,593 / 0,750 | 0,660 / 0,857 |
| Gewerbe ≥ 60 % Baufenster | 0,659 | 0,974 | 0,905 | 0,901 |
| Signatur | `build-fcb2a53c` | `build-9f5d3a1e` | `build-c9b90c4a` | `build-a5c4571e` |
| Planung ms | 42.401 | 19.403 | 14.041 | 23.651 |

Die Planungsgrundlage (Abschnitt 2.2 des Plans) zeigte: Ein Rechteck in heutiger Achse erreicht im Median nur 0,371/0,287/0,395 (Hallen) bzw. 0,380–0,453 (Einrichtungen) des Baufensters; frei gedreht 0,610–0,711 bzw. 0,592–0,636; bis zu drei Rechtecke gemeinsamer Drehung 0,818–0,831 bzw. 0,780–0,813 (Näherung ohne Abstände/Hof/Verbindung).

## 3. Umsetzung

### 3.1 Neues Modul `complex-fit.js`

`RuhrCity/src/buildings/complex-fit.js` (rein, ohne DOM/Three.js, deterministisch) enthält:

- `FACILITY_AREA_CAPS`: Krankenhaus 4.200, Universität 4.200, Schule 2.600, Kindergarten 900, Bahnhof 2.400, Verwaltung 2.200, Supermarkt 2.600, Einkaufszentrum 3.600, Logistikzentrum 10.000, Industriepark 8.000 m².
- `LAYOUT_DEFS` mit 18 additiven Layouts: `hallRect`, `hallL`, `hallT`, `hallU`, `hallStepped`, `hallTwin`, `hallComplex`, `rect`, `lWing`, `tWing`, `uWing`, `stepped`, `twin`, `complex`, `campusWing`, `campusBasic`, `campusTwin`, `courtyard`. Jedes Layout nennt Geometrie und einen der unveränderten sechs Formnamen (`rect`, `lShape`, `tShape`, `uShape`, `courtyard`, `campus`).
- `HALL_LAYOUT_ORDER` und `FACILITY_LAYOUT_ORDER` (Kandidatenreihenfolge), `COMPLEX_LAYOUTS`, `sharedWallLength`, `checkPartsConnectivity`, `validateComplexShape`, `complexPreferences`, `candidateFrames`.
- Hüllenbilanz: `footprint` ist die exakte Vereinigung der Teile; bei umbautem Hof gilt `footprintArea = builtArea + courtyardArea`, offene U-Ladehöfe sind Yard außerhalb der Hülle.
- Regeln: 2–4 Teile (Kindergarten höchstens 2), Hauptteil ≥ 12 × 12 m, Anbauteile ≥ 6 m breit und ≥ 80 m², gemeinsame Wand ≥ 6 m oder Verbindungsgang 4–10 m breit, ≥ 8 m tief, ≥ 80 m²; Teile achsenparallel im `frame`.

### 3.2 Gebäudegenerator

`RuhrCity/src/buildings/building-generator.js` (`BUILDING_PLAN_VERSION = 'building-plan-1.2.2'`, `BUILDING_PLAN_ID = 'ruhrcity-buildings-1.2.2'`):

- **Gedrehte Rahmen:** Kandidatenachsen sind Parzellenfront, längste Baufensterkante, Baufenster-Hauptrichtung und beste Achse (`frame.axisKind`). Der Frontabstand wird gegen die tatsächliche Parzellenfront gemessen; Parken, Zufahrt und Yard-Bänder folgen Straßenfront und Zugangspunkt, nicht dem lokalen Raster.
- **Komplexsuche:** `searchComplexInBounds` versucht Layouts je Kandidatenrahmen mit feiner Skalenleiter (25 Stufen von 1,0 bis 0,15), Ankerpunkten und `complex-fit.js`-Validierung.
- **Adaptives Raster (zentrale Nachbesserung):** `adaptiveGrid`/`adaptiveComplexShapes` passen zusammenhängende Rechteckverbünde in unregelmäßige Baufenster ein. Die Rasterzellen werden an ihren **echten Ecken** gegen Baufenster, Grundstück und Abstände geprüft (2 cm Sicherheitsabstand), nicht an 4 cm eingerückten Punkten. Vorher wurden viele gültige adaptive Komplexe wegen 4 cm überstehender Teilecken verworfen; nach der Korrektur erreichen Hallen und Einrichtungen die Ziele. Das Raster ist auf 1,0–1,15 m verfeinert (bei sehr großen Baufenstern auf ≤ 11.000 Zellen begrenzt). Die Adaptive-Suche (`largestGridRect`, `removeGridRect`, `adaptiveGrid`, `bestAttachedWing`, `adaptiveComplexShapes`) liegt seit der Schlussrunde als exportierte reine Geometriefunktion in `complex-fit.js`; `building-generator.js` importiert `adaptiveComplexShapes`.
- **Ladezone/Dienstband:** In Industrie- und Logistikzonen wird vor der Hallenform ein zusammenhängendes Dienstband an Rückseite/Seite reserviert; die Halle wird darin eingepasst. Jede Halle mit Yard hat mindestens ein Yard-Teil `ladezone` direkt an der Hallenwand (Abstand ≤ 1,0 m, Regellänge 12 m, Ausnahme ≥ 6 m bei kürzerer Wand, Tiefe 2,5–4 m), dazu garantierte `rangieren`- und `lager`-Teile. Ohne passendes Band greift die bisherige Platzierung mit nachträglichem Yard-Packen als Rückfall (`serviceBandFallback`).
- **Flächendeckel:** `maxBuilt = min(maxBuilt, spec.maxArea, FACILITY_AREA_CAPS[facilityType])`; reguläre Hallen-Zielfaktor 0,90, Einrichtungs-Hallen 0,50 in Standard/Metropole/Gartenstadt und 0,60 im Hub, Einrichtungsziel [0,64, 0,72] des Baufensters. Mehrteilige Komplexe passen dieselbe Zielfläche ein, ohne sie zu erhöhen.
- **Nachbesserungen der Schlussrunde:** (1) `placeRowBuilding` nutzt `shapeOrder = ['rect', 'lShape']` (geschlossenes Rechteck zuerst) und baut Baufenster unter 11 m Tiefe nicht mehr als Zeile, sondern als reguläres Kerngebäude. (2) `placeOne` erweitert für `commercial` + `standardLot` bewusst das Seitenverhältnis-Budget bis 16 und die Kandidatenliste um lange Streifenverhältnisse, während die bisherigen Verhältnisse ihr Typ-Limit behalten: Rückfall-Gewerbegrundstücke ohne `commercialLot`-Profil sind langgezogene Reststreifen, in denen ein Rechteck mit dem normalen Laden-Verhältnis (5,5) das Baufenster nicht ausfüllen kann; die Ausnahme gilt nur für diese beiden Typen auf `standardLot`, nicht für andere Zonen oder `commercialLot`. (3) Einrichtungs-Hallen: Zielfaktor 0,60 nur im Hub (dort begrenzen die festen Flächendeckel die sehr großen Parzellen), sonst 0,50 – die globale Anhebung auf 0,90 hatte die Strukturprüfung „Freiraum > 1,4 × Baufläche“ verletzt und wurde zurückgenommen.
- **Prüftiefe:** Toleranz in `validateLocal`/`quickShapeInside` für Baufenster/Grundstück auf 0,012 m verschärft (Testtoleranz 0,02 m); Typ-Obergrenze `typeMaxBuilt` verhindert Überschreitungen (z. B. Einfamilienhaus 500,17 > 490 m²); deterministischer Park-Fallback `placeParkingFallback` im lokalen Baufenster (20×7 bis 5×4 m, ohne RNG-Verbrauch), Zufahrt in `avoid` gegen Überlappung.
- **Statistik (additiv):** `byLayout`, `withLoadingZone`, `loadingZoneExceptions`, `loadingZoneMissing`, `multiPartBuildings`, `rotatedBuildings`, `withServiceBand`, `serviceBandFallback`, `complexBuildings`.
- **Unverändert:** `RuhrCity.html`, `src/city/*`, `city.signature`, `src/parcels/parcel-generator.js`, `drive-model.js`, `map-preview.js`, `traffic-camera.js`, `traffic-sim.html`, `server.mjs`, `site/*`, historische Manifeste 1.0.0/1.1.0/1.2.0, `tests/helpers/morphology-targets.mjs`. 96/96 Einrichtungen gebaut, 6 Formnamen unverändert.

### 3.3 Messung, Manifest, Tests

- `tests/measure-hall-fit.mjs` (neu) misst je Variante Laufzeit, Speicher, Gebäude/Parzellen, Yard-Pflichtfälle, funktionale Freifläche, Hallen-/Einrichtungszahlen (Mittel, Median, Anteil ≥ 60 %), Formen/Layouts, Innenhöfe und Ladezonen; Ausgabe als JSON.
- `tests/helpers/morphology-metrics.mjs` additiv um `buildingFit` und `buildingLayouts` erweitert; bestehende Kennzahlen unverändert.
- `tests/helpers/build-release-manifest.mjs`: `complex-fit.js` in den Generator-Dateien, `buildingPlan` um `complexFitModule`, `layouts`, `complexLayouts`, `hallLayoutOrder`, `facilityLayoutOrder`, `facilityAreaCaps`, `loadingZoneRule`; je Stadt/Engine neue Gebäudefelder; `verification.hallFitMeasurementScript` und `buildingFloorplansReport`; Manifest neu gebaut (Node + Chrome, Exit 0).
- `tests/building-plan.test.mjs`: neuer Test „CityGen 1.2.2 · Physische Verbindung, Huelle, Flaechendeckel, Ladezonen, Zufahrten und Ausrichtung“ (Zusammenhang, Hülle, Caps, Ladezonen/Rangieren/Lager, Zufahrt, Achsen, Statistik). `tests/city-release.test.mjs`, `tests/city-morphology.test.mjs`, `tests/phase8-browser-smoke.mjs` nur Versions-/Manifest-Anpassungen, Zielwerte unverändert.

## 4. Messwerte Building-Plan 1.2.2 (Node.js v24.14.1, finales Manifest)

Quelle: `tests/measure-hall-fit.mjs` (`/tmp/hall-fit-122.json`-Format) und `RuhrCity/releases/citygen-v1.2.1.json`, `cities[*].node`.

### 4.1 Reguläre Hallen und Einrichtungs-Hallen

| Kennzahl | Standard | Metropole | Gartenstadt | Hub |
| --- | ---: | ---: | ---: | ---: |
| Reguläre Hallen n | 29 | 0 | 8 | 7 |
| davon ≥ 60 % Baufenster | 27 (0,931) | – | 8 (1,000) | 7 (1,000) |
| Baufläche/Baufenster Mittel / Median | 0,623 / 0,626 | – | 0,642 / 0,639 | 0,627 / 0,620 |
| Baufläche Mittel / Median m² | 1.564,6 / 1.312,0 | – | 1.335,2 / 1.087,5 | 2.413,4 / 2.107,0 |
| Mehrteilig / gedreht | 24 / 5 | 0 / 0 | 5 / 1 | 6 / 1 |
| Layouts regulär | hallStepped 12, hallComplex 7, hallRect 5, hallTwin 4, hallL 1 | – | hallStepped 3, hallRect 3, hallComplex 2 | hallStepped 5, hallRect 1, hallComplex 1 |
| Unter 60 % (IDs) | block-64, 0,555; block-107, 0,306 | – | – | – |
| Einrichtungs-Hallen n / ≥ 60 % / Mittel | 4 / 0 / 0,296 | 1 / 0 / 0,328 | 2 / 0 / 0,315 | 4 / 0 / 0,290 |
| Alle Hallen n / ≥ 60 % | 33 / 0,818 | 1 / 0,000 | 10 / 0,800 | 11 / 0,636 |

Die zwei Standard-Hallen unter 60 % sind kleine Restgrundstücke (block-64: 1.101 m² in 1.984 m² Baufenster; block-107: 215 m² in 702 m² Baufenster); die Quote 0,931 liegt deutlich über dem Ziel 0,80. Einrichtungs-Hallen werden wie bisher getrennt geführt und nicht in die reguläre Quote eingerechnet; ihre absolute Baufläche bleibt durch die Funktionsziele (0,50; im Hub 0,60 des Ziels) und die Caps begrenzt.

### 4.2 Einrichtungen und funktionale Obergrenzen

| Kennzahl | Standard | Metropole | Gartenstadt | Hub |
| --- | ---: | ---: | ---: | ---: |
| Einrichtungen n | 30 | 24 | 20 | 22 |
| Baufläche/Baufenster Mittel | 0,578 | 0,637 | 0,566 | 0,569 |
| Median | 0,650 | 0,673 | 0,597 | 0,642 |
| Anteil ≥ 60 % | 0,667 | 0,833 | 0,500 | 0,591 |
| Mittlere Ausnutzung `maxFootprintArea` | 0,785 | 0,868 | 0,775 | 0,769 |
| Mehrteilig / gedreht | 26 / 7 | 19 / 5 | 15 / 3 | 17 / 4 |
| Überschreitungen funktionale Obergrenze | 0 | 0 | 0 | 0 |

Einrichtungs-Layouts (Node): Standard hallStepped 2, hallL 1, hallComplex 1, campusBasic 1, tWing 1, campusWing 6, complex 5, stepped 5, lWing 4, rect 4; Metropole hallL 1, campusWing 8, complex 4, stepped 3, lWing 3, rect 5; Gartenstadt hallStepped 2, campusTwin 1, campusWing 3, campusBasic 2, complex 2, stepped 1, lWing 4, rect 5; Hub hallStepped 3, campusBasic 1, campusWing 6, hallU 1, complex 3, rect 5, stepped 3. Maximale Baufläche je Einrichtungstyp (Node, alle Städte) gegen Cap: Krankenhaus 4.068,01/4.200, Universität 4.074,00/4.200, Schule 2.522,00/2.600, Kindergarten 872,00/900, Bahnhof 2.328,00/2.400, Verwaltung 2.134,00/2.200, Supermarkt 2.522,00/2.600, Einkaufszentrum 3.470,24/3.600, Logistikzentrum 5.606,93/10.000, Industriepark 2.871,59/8.000; `overCap` 0 in allen Städten.

### 4.3 Funktionale Freifläche, Ladezonen, Rangieren, Lager, Innenhöfe

| Kennzahl (Node) | Standard | Metropole | Gartenstadt | Hub |
| --- | ---: | ---: | ---: | ---: |
| Funktionale Freifläche Mittel | 0,691 | – | 0,678 | 0,711 |
| Anteil reguläre Gebäude ≥ 55 % | 1,000 | – | 1,000 | 1,000 |
| Minimum regulär | 0,597 | – | 0,550 | 0,624 |
| Yard-Pflichtfälle erfüllt / fehlend | 13/13 / 0 | 0/0 / 0 | 2/2 / 0 | 7/7 / 0 |
| Hallen mit Yard / Ladezone / fehlend (regulär + Einrichtungs-Hallen) | 33 / 33 / 0 | 1 / 1 / 0 | 10 / 10 / 0 | 11 / 11 / 0 |
| Ladezonen-Ausnahmen (< 12 m, ≥ 6 m) | 5 | 0 | 1 | 2 |
| Ladezonenfläche m² | 1.644,47 | 56,00 | 507,00 | 549,34 |
| Rangierenfläche m² | 4.043,99 | 635,34 | 922,47 | 6.363,79 |
| Lagerfläche m² | 46.321,55 | 4.190,07 | 13.512,66 | 45.504,16 |
| Yard-Fläche gesamt m² | 52.010,01 | 4.881,41 | 14.942,13 | 52.417,29 |
| Gebäude mit `courtyard`-Feld / Fläche m² | 17 / 1.646,14 | 17 / 1.264,84 | 1 / 32,98 | 55 / 4.598,66 |
| Blockhöfe (Planung) / Fläche m² | 19 / 13.448,69 | 70 / 56.496,10 | 17 / 9.563,56 | 96 / 109.255,64 |
| Serviceband primär / Fallback | 20 / 13 | 1 / 0 | 3 / 7 | 6 / 5 |

Jede Halle mit Yard besitzt eine Ladezone mit Rangier- und Lagerfläche; die 8 Ausnahmen betreffen Hallenwände unter 12 m (6–12 m). Ladezone, Rangieren und Lager liegen vollständig im Grundstück und überlappen nicht mit Gebäuden (Test grün). Die 55 Yard-Pflichtfälle sind vollständig erfüllt (0 fehlend).

### 4.4 Formen und Layouts (Node, Summen vier Städte)

- **Sechs Formnamen (Node gesamt):** `rect` 874, `lShape` 164, `tShape` 44, `uShape` 114, `courtyard` 2, `campus` 40; Summe 1.238. Vorher 1.239 Gebäude mit `rect` 948, `lShape` 176, `tShape` 42, `uShape` 52, `courtyard` 0, `campus` 21.
- **Layouts (Node gesamt):** hallStepped 27, hallL 3, hallRect 9, hallComplex 11, hallTwin 4, hallT 0, hallU 1; rect 861, lShape 111, uShape 88, tShape 43, campus 12, campusWing 23, complex 14, stepped 12, lWing 11, tWing 1, campusBasic 4, campusTwin 1, courtyard 2 (Summe 1.238, alle Werte in `LAYOUT_DEFS`). Komplexe Layouts (`complexBuildings`): 55 / 19 / 23 / 24 (Standard/Metropole/Gartenstadt/Hub).
- **Mehrteilige Gebäude:** 104 / 63 / 30 / 171; **gedrehte Gebäude** (`rotatedBuildings`, Rahmen nicht frontparallel): 33 / 11 / 8 / 30. **Dienstband:** 20 / 1 / 3 / 5 primär, 13 / 0 / 7 / 6 Fallback.

## 5. Vorher/Nachher (Node, vier Städte)

| Kennzahl | Standard 1.2.1 → final | Metropole 1.2.1 → final | Gartenstadt 1.2.1 → final | Hub 1.2.1 → final |
| --- | ---: | ---: | ---: | ---: |
| Gebäude | 230 → 229 | 326 → 326 | 100 → 100 | 583 → 583 |
| Bebaute/bebaubare Parzellen | 230/233 → 229/233 | 326/330 → 326/330 | 100/100 → 100/100 | 583/594 → 583/594 |
| Baufläche m² | 132.618,82 → 137.280,84 | 87.133,89 → 95.588,47 | 59.222,26 → 60.215,26 | 162.840,57 → 163.820,59 |
| Geschossfläche m² | 281.620,63 → 308.431,43 | 343.524,97 → 371.233,35 | 147.876,78 → 151.530,30 | 507.638,38 → 525.241,81 |
| Reguläre Hallen ≥ 60 % Baufenster | 0,448 → 0,931 | – | 0,250 → 1,000 | 0,143 → 1,000 |
| Reguläre Hallen Baufläche/Baufenster Mittel | 0,566 → 0,623 | – | 0,556 → 0,642 | 0,491 → 0,627 |
| Einrichtungen Baufläche/Baufenster Mittel | 0,479 → 0,578 | 0,516 → 0,637 | 0,528 → 0,566 | 0,481 → 0,569 |
| Funktionale Freifläche Mittel | 0,584 → 0,691 | – | 0,593 → 0,678 | 0,660 → 0,711 |
| Reguläre Gebäude funktionale Freifläche ≥ 55 % | 0,655 → 1,000 | – | 0,750 → 1,000 | 0,857 → 1,000 |
| Gewerbe ≥ 60 % Baufenster | 0,659 → 0,727 | 0,974 → 0,974 | 0,905 → 0,905 | 0,901 → 0,901 |
| Parkflächen / Stellplätze | 14/282 → 124/873 | 6/59 → 77/369 | 5/106 → 39/323 | 15/275 → 157/952 |
| Zufahrten | 86 → 180 | 47 → 134 | 18 → 51 | 134 → 309 |
| Gebäude mit Innenhof | 11 → 17 | 12 → 17 | 1 → 1 | 28 → 55 |
| Yard-Fälle / Fallback | 33 / 13 | 1 / 0 | 10 / 7 | 11 / 6 |
| Signatur | fcb2a53c → 9fa06884 | 9f5d3a1e → b21b404e | c9b90c4a → 61eaf422 | a5c4571e → 88227072 |

**Summen Node:** 1.239 → 1.238 Gebäude (1.257 bebaubare Parzellen, 1.238 bebaut, 19 unbebaut = 4+4+0+11); Baufläche 441.815,54 → **456.905,16 m²** (+15.089,62, +3,42 %); Geschossfläche 1.280.660,76 → **1.356.436,89 m²** (+75.776,13, +5,92 %); Parkflächen 40 → 397, Stellplätze 722 → 2.517, Zufahrten 285 → 674, Innenhof-Gebäude 52 → 90, Yard-Gebäude 55 (unverändert). Der Freiraum beträgt 640.829,70 m² (Faktor 1,4025 > 1,4; Strukturprüfung grün). Die Erhöhung der Baufläche kommt aus der besseren Baufensterausnutzung von Hallen/Einrichtungen und Gewerbe innerhalb der bestehenden Zielflächen und Caps, nicht aus einer Zielwerterhöhung.

## 6. Laufzeit und Speicher (Node, `tests/measure-hall-fit.mjs`)

| Variante | Stadt ms | Parzelle ms | Gebäude ms | Gesamt ms | Budget ms (+25 %) | Heap MB | RSS MB |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Standard | 4.289,3 | 427,4 | 25.451,5 | 30.168,2 | 53.000 | 116,1 | 276,2 |
| Metropole | 4.423,5 | 361,3 | 11.484,1 | 16.268,9 | 24.300 | 196,4 | 382,4 |
| Gartenstadt | 1.735,3 | 153,2 | 9.736,5 | 11.625,1 | 17.500 | 98,8 | 429,2 |
| Hub | 5.535,2 | 736,2 | 21.588,5 | 27.859,9 | 29.600 | 248,7 | 443,9 |

Alle vier Läufe liegen unter dem Laufzeitbudget. Gemessen wurde `generateCity + attachParcelPlan + attachBuildingPlan`; die Werte sind eine Einzelmessung (Node v24.14.1, V8 13.6), keine Mehrfachmittelung.

## 7. Node.js- und Chrome-Vergleich (Manifest, final)

| Stadt | Engine | Gebäude (bebaut/bebaubar) | Baufläche m² | Geschossfläche m² | Parken/Stellplätze | Zufahrten | Hallen n / ≥ 60 % | Einrichtungen Mittel | Funktionale Freifläche Mittel |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Standard | Node | 229/233 | 137.280,84 | 308.431,43 | 124/873 | 180 | 29 / 0,931 | 0,578 | 0,691 |
| Standard | Chrome | 243/248 | 131.011,46 | 326.782,98 | 119/705 | 185 | 22 / 0,909 | 0,577 | 0,686 |
| Metropole | Node | 326/330 | 95.588,47 | 371.233,35 | 77/369 | 134 | 0 / – | 0,637 | – |
| Metropole | Chrome | 339/341 | 92.127,04 | 362.377,78 | 79/400 | 137 | 0 / – | 0,628 | – |
| Gartenstadt | Node | 100/100 | 60.215,26 | 151.530,30 | 39/323 | 51 | 8 / 1,000 | 0,566 | 0,678 |
| Gartenstadt | Chrome | 95/98 | 61.406,78 | 153.408,48 | 41/350 | 60 | 9 / 1,000 | 0,573 | 0,681 |
| Hub | Node | 583/594 | 163.820,59 | 525.241,81 | 157/952 | 309 | 7 / 1,000 | 0,569 | 0,711 |
| Hub | Chrome | 576/585 | 163.272,97 | 528.600,66 | 164/1.036 | 308 | 7 / 1,000 | 0,552 | 0,701 |

Signaturen Node: `parcel-2c6b4bd6` / `parcel-cbbe0340` / `parcel-8345742b` / `parcel-e8d6d859`; `build-9fa06884` / `build-b21b404e` / `build-61eaf422` / `build-88227072` (Stadt unverändert `city-eb0ea0bc` / `city-117b5b9e` / `city-aeb261f0` / `city-ff322636`). Chrome: `parcel-763a4d9d` / `parcel-e1556c2f` / `parcel-be305910` / `parcel-38bc0507`; `build-deb2e158` / `build-f656d641` / `build-5ed17852` / `build-a083b9a4` (Stadt `city-864fa121` / `city-b41b5f5f` / `city-f7d9d015` / `city-92754430`). Die Engine-Unterschiede sind die bekannten Gleitkomma-Grenzfälle der V8-Builds; Node- und Chrome-Werte stehen getrennt im Manifest. Chrome-Summen: 1.253 Gebäude, 1.272 bebaubare Grundstücke, 447.818,25 m² Baufläche, 1.371.169,90 m² Geschossfläche, 403 Parkflächen/2.491 Stellplätze, 690 Zufahrten, 111 Innenhof-Gebäude. **Chrome-Abweichung:** Nur die 2.4-A-Zeilendeckung in Standard (0,626–0,627) und Gartenstadt (0,601–0,603) liegt unter 0,65; Zeilentiefe (11,17/13,37/11,17/12,27 m), Hallenquote (0,909/–/1,000/1,000), Einrichtungsmittel (0,577/0,628/0,573/0,552), Gewerbe (0,745/0,896/0,722/0,893) und funktionale Freiflächen (0,686/–/0,681/0,701) sind in Chrome erfüllt. Die Node-Werte für 2.4 A Standard/Gartenstadt bleiben offen.

## 8. Tests und Prüfung

### 8.1 Node-Suite

- Neue/geänderte Tests: `tests/building-plan.test.mjs` enthält jetzt 6 Tests (5 bestehende + neuer 1.2.2-Testblock „Physische Verbindung, Huelle, Flaechendeckel, Ladezonen, Zufahrten und Ausrichtung“); `tests/city-morphology.test.mjs` 8 Tests (7 regulär + 1 Todo); `tests/city-release.test.mjs` 10 Tests; `tests/parcel-plan.test.mjs` 6 Tests; bestehende Suite (drive-model, phase8-integration, city-phase2a, ruhrcity-modules, traffic-routing, ruhrcity-physics) 59 Tests.
- **Ergebnisse:** `tests/building-plan.test.mjs` 6/6 grün (u. a. Gehäuse, Caps, Ladezone, Verbindung, Zufahrt, Achsen, Freiraum-Faktor 1,4025); `tests/city-morphology.test.mjs` 7 grün + 1 Todo (Todo listet nur noch 2.4 A Standard/Gartenstadt); `tests/city-release.test.mjs` 10/10 grün; `city-release` Node-Sollwerte, Manifest-Hashes und Schutz-Hashes grün.
- **Vollständiger kombinierter Lauf über alle zehn Dateien:** `node --test` mit den zehn Manifest-Testdateien (02.01.2027, Node.js v24.14.1, finaler Code nach Kommentar-/Label-Bereinigung und finales Manifest): **89 Tests, 88 bestanden, 0 Fehler, 1 Todo, Exit 0, Laufzeit 279,9 s** (vorheriger Lauf derselben Logik: 281,6 s). Der Todo-Test ist der erwartete Test „Offener Zielwert laut Planwortlaut (2.4 A Zeilendeckung)“ und listet nur noch 2.4 A Zeilendeckung in Standard (0,625) und Gartenstadt (0,601); kein unerwarteter Fehler. `tests/city-release.test.mjs` prüft Manifest-Hashes und Signaturen (10/10 grün; 146,3 s); `measure-hall-fit.mjs` und der Manifest-Lauf liefern getrennt dieselben Node-Signaturen (Determinismus).

### 8.2 Browser-Smoke

`node tests/phase8-browser-smoke.mjs`: **Exit 0, `ok: true`, `errors: []`, 15 Prüfgruppen** (`homeInitial`, `legacyMenu`, `legacyGame`, `returnToMenu`, `organicMenu`, `viewerInitial`, `driveMode`, `parcelView`, `viewerSwitch`, `viewerUiSwitch`, `viewerSeedRestart`, `exitDrive`, `urlParcelParams`, `overviewTransitions`, `buildings`). Gebäude-Prüfung: `building-plan-1.2.2`, gerendertes Mesh `placed-buildings`, sichtbar in der Stadtübersicht, ausgeblendet in der Grundstücksübersicht, Panelzeile `Gebäude (CityGen 1.2.1):` mit Signatur und `building-plan-1.2.2`; Beleg `docs/reports/phase8-browser-smoke.json` (Lauf 02.01.2027, 00:28:48–00:33:59 UTC, `ok: true`, `errors: []`, 0 Fehler).

### 8.3 Screenshots und Sichtprüfung

17 Screenshots (Chrome 159 Headless, SwiftShader, 1440×900) in `docs/reports/phase-citygen-v1.2.1/`, Liste in `screenshots.json` (`generatedAt` 2027-01-02T00:41:11.388Z), neu erzeugt mit `node tests/helpers/capture-citygen-screenshots.mjs` (Exit 0, 0 Seiten-/Konsolenfehler, Lauf 02.01.2027 00:34–00:41 UTC): `01-startmenue.png`; je Variante `02-*-gebaeude.png` (243 / 339 / 95 / 576 Gebäude), `03-*-uebersicht.png`, `04-*-grundstuecke.png`, `05-*-detail.png`. **Sichtprüfung (alle 17 nach dem finalen Lauf gesichtet):** Das Startmenü zeigt die 2D-Vorschau mit Kennzahlen zu Stadtversion 1.2.1, `ruhrcity-citygen-1.2.1`, `building-plan-1.2.2` und Signatur `build-f656d641`, ohne Layoutbrüche; die Metropole ist vorgewählt. Die 3D-Gebäudeansichten zeigen geschlossene Reihen, Giebel-/Walm-/Flachdächer, Fassadenbänder und Einrichtungskomplexe; in der Industrie- und Hafenstadt sind große Hallen mit grauen Dächern sowie Yard-/Ladezonenflächen neben den Baukörpern sichtbar, in Gartenstadt ein großer mehrteiliger Hallenkomplex. Die vier Stadtübersichten sind vollständig und ohne sichtbare Gebäudeüberlappungen; an den Kartenrändern liegen die bekannten Straßenstummel des unveränderten Stadtgenerators 1.0.0. Die Grundstücksübersichten zeigen Flächenarten, Baufenster und Einrichtungen ohne Gebäude; Einrichtungsnamen sind in der Übersichtszoomstufe nur klein lesbar. Detailaufnahmen: Metropole mit dichter Blockrandbebauung, Hub mit Reihen, Blockrändern und Hallen, Standard überwiegend Außenwohnen, Gartenstadt ein großer Einrichtungskomplex. Keine sichtbaren Lücken, Überlappungen oder Z-Fighting-Artefakte in den geprüften Ansichten. Gezielte Zusatzaufnahmen einzelner Industrie-/Einrichtungsareale waren mit der vorhandenen Kamera ohne Produktcode nicht möglich und werden daher nicht als geprüft bezeichnet; die geometrische Prüfung dieser Flächen erfolgt über Messwerte und Manifest.

## 9. Offene Punkte und ehrliche Einschränkungen

1. **2.4 A Zeilendeckung (weiterhin offen, nur Standard/Gartenstadt):** Standard 0,625–0,627 und Gartenstadt 0,601–0,603 (Node; Chrome 0,626–0,627 bzw. 0,601–0,603). Metropole 0,740–0,742 und Hub 0,679–0,681 sind erfüllt. Ursache der Restlücke: Bei `lotDepth` 17,8/18,5 m und `buildDepth` 11,2 m erreicht eine Zeile geometrisch höchstens rund 0,628/0,605; das 2.4-A-Band widerspricht dem verbindlichen 2.5-B-Deckungsband. `parcel-generator.js` ist nicht im Umfang von Plan 1.2.2; der Todo-Test bleibt.
2. **Einrichtungs-Hallen unter 60 % Baufenster:** 0/4 (Standard), 0/1 (Metropole), 0/2 (Gartenstadt), 0/4 (Hub); sie bleiben getrennt von der regulären Hallenquote (Ziel erreicht) geführt. Ursache: große Blockbaufenster und Funktionszielfläche 0,50 (Hub 0,60) des Ziels und der Caps; keine künstliche Vergrößerung.
3. **Zwei Standard-Hallen unter 60 %:** block-64 (0,555) und block-107 (0,306) auf kleinen Restgrundstücken; die Quote 0,931 übertrifft das Ziel 0,80 deutlich.
4. **Ladezonen-Ausnahmen:** 8 Hallen mit Wandlänge < 12 m nutzen die geplante 6–12-m-Ausnahme; sie sind gezählt (`loadingZoneExceptions`), nicht verschwiegen.
5. **Unbebaute Parzellen:** 19/1.257 = 1,51 % (Node: Standard 4, Metropole 4, Gartenstadt 0, Hub 11), alle „keine passende Form im Baufenster“; unter der 5-%-Grenze. In Chrome sind es 19/1.272 (Standard 5, Metropole 2, Gartenstadt 3, Hub 9); der zuvor zusätzliche Standard-Fall (block-90, commercial) ist durch die Rückbeibehaltung des alten Seitenverhältnis-Limits für alte Kandidaten wieder bebaut.
6. **Schmale Reserve bei der Strukturprüfung:** Freiraum 640.829,70 m² zu 456.905,16 m² Baufläche (Faktor 1,4025 > 1,4). Die Prüfung ist deterministisch; die Reserve ist klein, weil mehrere Kennzahlen gleichzeitig verbessert wurden. Weitere Flächenerhöhungen würden diese Strukturgrenze verletzen und wurden nicht vorgenommen.
7. **Laufzeitmessung:** Einzelmessung auf dieser Maschine; keine mehrfache Mittelung, keine Messung unter Chrome für die Baulaufzeit (Chrome liefert Manifest-Sollwerte/Ergebnisvergleich).
8. **Screenshots:** 05-Detail zeigt bei Standard/Gartenstadt überwiegend Außenwohnen (Standard-Kamerazentrum, zwei Zoomstufen); gezielte Industrie-/Einrichtungsaufnahmen waren mit der vorhandenen Kamera ohne Produktcode nicht möglich und werden nicht als geprüft bezeichnet. Einzelne Gewerbe-/Hallenflächen wurden ergänzend über Messwerte und Manifest geprüft.
9. **Historische Langlauf-Suite:** `city-phase2c3*` wurde nicht erneut gestartet (Stadtkern bytegleich, Schnell-Suite grün); die zehn Manifest-Testdateien liefen vollständig.
10. **Chrome-Abweichungen:** Außer der 2.4-A-Zeilendeckung in Standard/Gartenstadt sind alle übrigen geprüften Ziele in Chrome erfüllt (Hallen, Einrichtungen inkl. Hub 0,552, Gewerbe, funktionale Freifläche, Zeilentiefe 11,17/13,37/11,17/12,27 m). Die Node-/Chrome-Zahlen bleiben getrennt im Manifest.

## 10. Dokumentation, Manifest, Audit und GitHub

- Manifest `RuhrCity/releases/citygen-v1.2.1.json` neu gebaut (`node tests/helpers/build-release-manifest.mjs`, Exit 0, Node v24.14.1 + Chrome 159.0.0.0): Version 1.2.1 (unverändert), `buildingPlan` = `building-plan-1.2.2` / `ruhrcity-buildings-1.2.2`, `complexFitModule`, `layouts`, `facilityAreaCaps`, `loadingZoneRule`, neue Gebäudefelder (`byLayout`, `withLoadingZone`, `loadingZoneExceptions`, `loadingZoneMissing`, `multiPartBuildings`, `rotatedBuildings`, `withServiceBand`, `serviceBandFallback`, `complexBuildings`), `buildingFit`/`buildingLayouts` je Stadt/Engine, aktualisierte Node-/Chrome-Werte; Schutz-Hashes unverändert. `tests/city-release.test.mjs` 10/10 grün.
- Doku aktualisiert: diese Datei, `README.md`, `RuhrCity/releases/README.md`, `PROJECT_DOCUMENTATION.md` Abschnitt 36, Nachtrag in `docs/reports/phase-citygen-v1.2.1-stadtmorphologie.md`, Statusnotizen in den beiden Plänen.
- **Audit:** Ein unabhängiger Read-only-Audit (`freebuff_auditor`) wurde am 02.01.2027 genau einmal ausgeführt; Bewertung, Befunde und Nachbesserungen stehen in Abschnitt 12. Kein zweiter Audit.
- **GitHub:** Veröffentlicht auf `DerSchmongole/ruhrcity`, Branch `main`, über den vorhandenen Workflow `RuhrCity hochladen` (`.github/workflows/sync.yml`, Lauf [53227359529](https://github.com/DerSchmongole/ruhrcity/actions/runs/53227359529), alle Schritte erfolgreich). Basis/Elterncommit: `e259b603fe8f7254e230f1de5cfe817cc23dc55a` (unveränderte Historie). README-Commit: `ae2efed8ea0c6aad2946a5733a61fc8a52c026ec` („README: CityGen 1.2.1 … ergaenzen“; ergänzt den neuen 1.2.1-Abschnitt im Root-README, alte Abschnitte und Links bleiben erhalten). Inhalt-Commit des Workflows: `0e2f91eb4f0e1aad26dc98e834cff30a6b615e63` („CityGen 1.2.1: Stadtmorphologie, Building-Plan 1.2.2, Berichte, Tests und Screenshots“). Der Workflow prüfte Pflichtdateien, HTML-Referenzen und Modulgraphen aller vier Seiten (RuhrCity.html 86 Module, traffic-sim.html 60, organic-city.html 33, network-testmap.html 19), übernahm die Website in den Repo-Stamm und das Projekt nach `projekt/`, prüfte die Gleichheit beider Website-Kopien und committete auf `main` (kein Force, keine Tags/Releases, keine Löschung von Remote-Historie). Nicht hochgeladen wurden `RuhrCity/src/houses/**`, `RuhrCity-teilen.zip`, `.freebuff`, der CityGen-1.3-Plan und sonstige nicht zu 1.2.1/1.2.2 gehörende lokale Dateien; zwei historische Arbeitspläne mit lokalen Benutzerpfaden blieben in der Remote-Fassung mit Platzhaltern erhalten.
- **Nachweise nach der Veröffentlichung:** `https://derschmongole.github.io/ruhrcity/` → HTTP 200; `https://derschmongole.github.io/ruhrcity/projekt/RuhrCity/releases/citygen-v1.2.1.json` → HTTP 200 (185.679 Bytes, Node-Signaturen `build-9fa06884` / `build-b21b404e` / `build-61eaf422` / `build-88227072`, `building-plan-1.2.2`); `https://derschmongole.github.io/ruhrcity/src/buildings/complex-fit.js` → HTTP 200 (48.718 Bytes); Bericht unter `.../projekt/docs/reports/phase-citygen-v1.2.1-gebaeudegrundrisse.md` → HTTP 200. Ein kleiner Dokumentations-Nachlauf auf `main` trägt nur diese Commit-Nachweise in Report und Projekt-README nach; Inhalt, Manifest und Tests bleiben unverändert.

## 11. Unabhängiger Audit

Ein unabhängiger Read-only-Audit (`freebuff_auditor`, ein Lauf) wurde nach den finalen Messungen und Tests durchgeführt. Bewertung des Auditors: Spec 8/10, Design 5/10, Correctness 7/10, Quality 5/10. Der Auditor bestätigte den neuen 1.2.2-Test (1/1 grün), die Manifest-Hash-Prüfung, Smoke (`ok: true`, `errors: []`, 15 Gruppen), 17 frische Screenshots, die Layout-/Cap-/Ladezonen-/Verbindungsregeln und die sechs Formnamen. Befunde und umgesetzte Nachbesserungen:

1. **Falsche Einrichtungszahlen im Bericht (behoben):** In Abschnitt 4.2 standen für `Mehrteilig / gedreht` versehentlich die Gesamtwerte aller Gebäude (70/11, 19/6, 18/11); korrigiert auf die Manifest-Werte der Einrichtungen 26/7 / 19/5 / 15/3 / 17/4.
2. **45 vs. 55 Hallen vermischt (behoben):** Die funktionale Freifläche wird nur über die 44 regulären Industrie-/Logistikgebäude (29/0/8/7) gemessen; die 11 Einrichtungs-Hallen mit Yard sind nicht in `functionalShareMean`/`functionalShare55` enthalten, bilden aber zusammen mit den 44 die 55 Hallen mit Yard/Ladezone (Ladezonenstatistik, 8 Ausnahmen, 0 fehlend). Abschnitt 1 und 4.3 trennen das jetzt korrekt.
3. **Veraltete Statusaussagen in verlinkten Dokumenten (behoben):** Der alte Morphologie-Bericht wurde in Abschnitt 1 (Planversion, Tests, offene Ziele), 4.5 (Hallen-/Einrichtungs-/Freiflächen-/Gewerbezeilen), 4.6 (Formenzahlen), 5 (Überschrift Baseline), 6.1 (Überschrift) und 8 (Nachtrag mit aktuellen Werten) aktualisiert; die Baseline-Werte sind als solche gekennzeichnet. In `RuhrCity/releases/README.md` sind die alten Kennzahlen- und Testabschnitte als Baseline 1.2.1 markiert und der 1.2.2-Nachtrag nennt die erfüllten Ziele und die verbleibenden Abweichungen.
4. **Manifest-Verweise auf alten Bericht (behoben):** `verification.visualReview` und `verification.browserMeasurements` zeigen jetzt auf `docs/reports/phase-citygen-v1.2.1-gebaeudegrundrisse.md`; Manifest Node + Chrome neu gebaut.
5. **Tote Importe/Exporte und irreführender Kommentar (behoben):** In `building-generator.js` ungenutzte Importe `COMPLEX_LAYOUTS` und `rectLocal as complexRectLocal` entfernt; in `complex-fit.js` ungenutztes `frameAngleOf` und die No-op-Aliasfunktion `addVariant` entfernt (Aufrufe direkt über `add`); der Kommentar zu `complexPreferences` beschreibt jetzt die tatsächliche Reihenfolge (flexible/gestufte und angebaute Formen zuerst, Rechteck als Rückfall). Die exportierten `HALL_LAYOUT_ORDER`/`FACILITY_LAYOUT_ORDER` sind als Deklarationsreihenfolge für Metadaten/Tests dokumentiert; die Suchreihenfolge von `complexPreferences` blieb unverändert, damit Determinismus, Signaturen und Messwerte gleich bleiben.
6. **Strukturelle Empfehlungen (Adaptive-Suche inzwischen erledigt):** `adaptiveGrid`/`adaptiveComplexShapes` (und `largestGridRect`, `removeGridRect`, `bestAttachedWing`) wurden in der Schlussrunde nach `complex-fit.js` verschoben und exportiert; `building-generator.js` importiert `adaptiveComplexShapes`. Teile der Band-Geometrie und einige Rechteck-Helfer liegen weiterhin in `building-generator.js` bzw. sind teilweise doppelt; ein weiterer Umbau nach der finalen Messung hätte Determinismus und Manifestwerte erneut verändern können und wurde deshalb nicht vorgenommen.

**Prüfung der Nachbesserungen:** `node --test --test-name-pattern "CityGen 1.2.2" tests/building-plan.test.mjs` → 1/1 grün (83,8 s); `node --test tests/city-release.test.mjs` → 10/10 grün (113,0 s); Manifest Node + Chrome neu gebaut (Exit 0) mit unveränderten Signaturen `build-d72df689` / `build-9966e2da` / `build-24cd3784` / `build-360494b4`. Der vollständige 89-Test-Lauf (88 bestanden, 1 Todo, 0 Fehler, Exit 0, 266,6 s) fand vor der reinen Doku- und Dead-Code-Nachbesserung statt; die Generatorlogik blieb unverändert (tote Importe/Exporte/Alias entfernt, Kommentar korrigiert), und Manifest sowie fokussierte Tests bestätigen identische Sollwerte und Signaturen. Smoke- und Screenshot-Belege bleiben gültig, weil sich am gerenderten Verhalten nichts änderte.

## 12. Audit der Schlussrunde

Ein unabhängiger Read-only-Audit (`freebuff_auditor`) wurde am 02.01.2027 genau einmal nach Abschluss von Code, Manifest, vollständiger Suite, Smoke, Screenshots und Doku durchgeführt; kein zweiter Audit. Bewertung: SPEC 7/10, DESIGN 5/10, CORRECTNESS 7/10, QUALITY 5/10. Der Auditor bestätigte: Schutzdateien normalisiert unverändert, Manifest-Hashes 15/15 korrekt, eigener Node-Messlauf mit allen vier Signaturen und Kernwerten identisch, `tests/city-morphology.test.mjs` Exit 0 mit nur erwartetem Todo, Smoke `ok: true`/`errors: []`/15 Gruppen, 17 neue Screenshots; keinen Fehler in der Laufzeitlogik gefunden. Die vollständige 281-s-Suite und den Chrome-Manifest-Builder führte der Auditor nicht erneut aus.

**Umgesetzte Befunde (ohne Logik- oder Zieländerung):**

1. **Veraltete Doku-/Testbeschriftungen bereinigt:** `tests/city-morphology.test.mjs` benennt den Todo-Test jetzt nur noch „Offener Zielwert laut Planwortlaut (2.4 A Zeilendeckung)“ (Assertion unverändert); `PROJECT_DOCUMENTATION.md` Abschnitt 36 nennt Planversion `building-plan-1.2.2` und den Endstand 89/88/1 Todo/279,9 s; `docs/reports/phase-citygen-v1.2.1-stadtmorphologie.md` Abschnitte 6.1, 8 Punkt 15, 9 und 10 sind als Baseline gekennzeichnet und auf den Endstand verwiesen; Abschnitt 11 Punkt 6 dieses Berichts ist als „Adaptive-Suche inzwischen erledigt“ aktualisiert.
2. **Einrichtungs-Hallen-Zielfaktor ehrlich beschrieben:** Der Code-Kommentar in `building-generator.js` und Abschnitt 1/3.2 dieses Berichts behaupten nicht mehr, der Faktor hebe das Mittel „über 0,55“; beschrieben ist die Zielflächenregel (0,50 in Standard/Metropole/Gartenstadt aus Freiraumgründen, 0,60 im Hub wegen großer Parzellen und fester Funktionsdeckel) innerhalb der unveränderten harten Deckel. Die 0,552 in Chrome bleibt eine dünne Reserve (Abschnitt 9); keine Halle überschreitet ihre Obergrenze, keine Fläche liegt außerhalb von Parzelle/Baufenster.
3. **Gewerbe-Ausnahme dokumentiert:** Die Regel `commercial` + `standardLot` mit erweitertem Seitenverhältnis bis 16 ist in Abschnitt 3.2 und in der Statusnotiz des Plans als bewusste, auf langgezogene Rückfallstreifen begrenzte Ausnahme dokumentiert; andere Typen und `commercialLot` behalten ihre bisherigen Limits.
4. **Wartbarkeitspunkt bleibt offen:** `building-generator.js` bleibt ein großes Modul; nur die Adaptive-Suche wurde nach `complex-fit.js` verschoben. Ein weiterer Umbau wurde nach der finalen Messung nicht vorgenommen, um Determinismus und Manifestwerte nicht erneut zu ändern.
5. **Nicht umgesetzt bzw. bewusst offen:** 2.4 A Zeilendeckung in Standard/Gartenstadt (geometrischer Widerspruch zum 2.5-B-Band), dünne Chrome-Hub-Reserve 0,552 und Freiraumfaktor 1,4025, historische Langlauf-Suite `city-phase2c3*` nicht erneut gestartet, Chrome-Baulaufzeit nicht gemessen.

**Prüfung nach den Nachbesserungen:** Manifest `RuhrCity/releases/citygen-v1.2.1.json` neu gebaut (`node tests/helpers/build-release-manifest.mjs`, Exit 0, Node v24.14.1 + Chrome 159.0.0.0) mit unveränderten Signaturen `build-9fa06884` / `build-b21b404e` / `build-61eaf422` / `build-88227072` (Node) und `build-deb2e158` / `build-f656d641` / `build-5ed17852` / `build-a083b9a4` (Chrome) sowie aktualisiertem Quell-Hash; `tests/city-release.test.mjs` 10/10 grün; vollständige Suite 89 Tests, 88 bestanden, 0 Fehler, 1 Todo, Exit 0 (279,9 s). Die Änderung war ein Kommentar in `building-generator.js` und eine Testbeschriftung; keine Generatorlogik, kein Zielwert, keine Testbedingung geändert. Smoke- und Screenshot-Belege bleiben gültig, weil sich das gerenderte Verhalten nicht änderte. Die Veröffentlichung erfolgte danach wie in Abschnitt 10 dokumentiert (Workflow-Commit `0e2f91eb…`, Basis `e259b603…`, Root-README-Commit `ae2efed8…`); der Dokumentations-Nachlauf ändert nur Doku.
