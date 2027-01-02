# Phase CityGen 1.1 – Organische Grundstücks- und Bauflächengenerierung (30.–31.12.2026)

## 1. Ergebnis

CityGen 1.1 (`ruhrcity-citygen-1.1.0`, Stadtversion 1.1.0, 30.12.2026; Nachbesserung nach Audit am 31.12.2026) ergänzt die bestehende organische Stadtgenerierung um eine **organische Grundstücks- und Bauflächenplanung** (Parcel-Plan 1.1). Die Stadt selbst bleibt unverändert: Straßen, Blöcke, Gebäude, Kennzahlen und Stadtsignaturen sind dieselben wie in Version 1.0.0.

- **Additive Planungsschicht:** Das neue, reine Modul `RuhrCity/src/parcels/parcel-generator.js` hängt einen Grundstücksplan an das bestehende Stadtmodell an (`city.parcelPlan`, `city.parcels`). Es gibt keine parallele Stadtgenerierung, keine Änderung an `RuhrCity/src/city/*`, und die Legacy-Grid-Stadt bleibt unverändert auswählbar.
- **Organische Grundstücke:** Jeder bebaubare Block wird in unregelmäßige, unterschiedlich große Parzellen geteilt. Die Grenzen folgen den Block- und Straßenkanten mit Zufahrt zur Straße; es gibt kein künstliches Rechteckraster. 75,4 % bis 89,2 % der Parzellen sind keine Rechtecke (Drei- bis Dreizehnecke).
- **13 Flächenarten:** dichte Innenstadt, Wohnviertel, Einfamilienhausgebiete, Gewerbe, Industrie, Hafen/Logistik, Parks, Grünflächen, Stadtplätze, technische Infrastruktur, Gemeinbedarf, großer Einzelhandel und Verkehrsflächen (Bahnhof).
- **Gezielt reservierte Einrichtungsgrundstücke:** Universität, Krankenhäuser, Schulen, Kindergärten, Haupt- und Bezirksbahnhof, Supermärkte, Einkaufszentrum, Rathaus/Bezirksverwaltung, Logistikzentren und Industrieparks werden vor der regulären Aufteilung auf geeigneten Blöcken reserviert (ein Block = genau ein Einrichtungsgrundstück, mit Eignungsbegründung).
- **Strikte Trennung Parzelle / Gebäude:** Die Parzelle ist die Grundstücksfläche (für Gebäude, Zufahrten, Parken, Wege). Davon unabhängig ist das Baufenster (`envelope`, 1,5 m Innenabstand) mit `maxFootprintArea` und `estimatedGfa`. Die vorhandenen Gebäude der Stadtgenerierung 1.0.0 bleiben unberührt.
- **Bebaubarkeit gesichert:** Jede bebaubare Parzelle (reguläre Parzelle, Restparzelle und Einrichtungsgrundstück) hat ein nutzbares Baufenster (mindestens 100 m², Industrie 330 m², Logistik 600 m²) und eine brauchbare Straßenfront (mindestens die Hälfte der Zonen-Mindestfront, mindestens 4 m). Nicht bebaubare Restkerne werden verworfen und als Restfläche ausgewiesen.
- **Deterministisch je Seed:** Gleicher Seed ergibt dieselben Parzellen, Einrichtungen und dieselbe Signatur; verschiedene Seeds ergeben andere Aufteilungen.
- **3D-Ansicht:** Grundstücksflächen und -grenzen sind direkt sichtbar. Umschalter **Grundstücke anzeigen** (`parcels=0` blendet aus) und Button **Grundstücksübersicht** (`parcelView=1`: ganze Stadt steil von oben, Gebäude ausgeblendet, kräftige Flächen und Grenzen, Baufenster und Einrichtungen sichtbar, Legende im Panel). Die **Stadtübersicht** bleibt als normale Gesamtansicht mit Gebäuden erhalten.
- **Startmenü:** Die 2D-Vorschau zeigt zusätzlich Grundstückskennzahlen (Anzahl, Blöcke, reservierte Einrichtungen, Grundstücksplan-Version und -Signatur).

Gesamtumfang (Node.js, vier Städte): **1.325 Parzellen** auf 851 von 883 Blöcken, **96 reservierte Einrichtungsgrundstücke**, 2.122.568 m² Grundstücksfläche, 1.812.583 m² Baufensterfläche, 2.706.108 m² Geschossfläche (Potenzial ca. **12.993 Einwohner** und **59.270 Arbeitsplätze** aus der Baufenster-Kapazität). 9 nicht bebaubare Restzellen mit 2.161,83 m² wurden verworfen und ausgewiesen.

**Langfristziel 100.000–250.000 Einwohner:** Mit den heutigen Stadtgrößen (1,5–2,2 km, 8–11 Viertel) und Dichtevorgaben (2–8 Geschosse, Dichte 0,33–0,85) erreichen die vier Städte zusammen ein Flächenpotenzial von rund 13.000 Einwohnern. Das Fernziel ist damit nicht erreicht und ist nicht Teil von Version 1.1.0. Es braucht größere Städte (mehr Viertel/Fläche) und/oder höhere Dichte (mehr Geschosse, höhere Ausnutzung); der Grundstücksplan ist dafür die skalierbare Schicht (jede Stadt weist ihr Potenzial in `stats.capacity` aus). Die Einordnung steht auch in Abschnitt 10.

## 2. Ausgangsstand und Leitplanken

- Die organische Stadt (CityGen 1.0.0) war bereits über Startmenü und 3D-Ansicht (`traffic-sim.html`) spielbar; der Fahrmodus „Selbst fahren“ (`play=1`) und die Stadtübersicht waren vorhanden.
- Nicht geändert wurden: `RuhrCity/RuhrCity.html`, `RuhrCity/src/main.js`, alle 32 Spielmodule, die Fahrzeugphysik (`CAR-PHYSICS` in `vehicles.js`), `server.mjs`, `RuhrCity/src/city/*` (Stadtgenerator, Parameter, organischer Straßengenerator, Block-/Gebäudegenerator) und `RuhrCity/src/traffic/drive-model.js`.
- Die Hash-Sperren in `tests/city-phase2a.test.mjs` und die Stadtkern-Sperren der bisherigen Tests bleiben unverändert grün.

## 3. Grundstücksplan (CityGen 1.1)

### 3.1 Modul und Datenfluss

| Bestandteil | Inhalt |
| --- | --- |
| Modul | `RuhrCity/src/parcels/parcel-generator.js` – rein (kein DOM, kein Three.js, kein `Math.random`), Importe nur `core/rng.js`, `city/city-parameters.js`, `city/geometry.js` |
| Exporte | `PARCEL_PLAN_VERSION = 'parcel-plan-1.1'`, `PARCEL_PLAN_ID = 'ruhrcity-parcels-1.1'`, `PARCEL_KINDS`, `PARCEL_KIND_ORDER`, `FACILITY_TYPES`, `FACILITY_TYPE_ORDER`, `PARCEL_ZONES`, `PARCEL_SETTINGS`, `planParcels(city)`, `attachParcelPlan(city)`, `describeParcelPlan(plan)` |
| Anhängen | `attachParcelPlan(city)` ist idempotent und setzt `city.parcelPlan`, `city.parcels` sowie `city.stats.parcels`, `city.stats.parcelArea`, `city.stats.parcelFacilities` und `city.features.parcelKinds`, `city.features.facilityTypes`. Vorhandene Felder der Stadt bleiben unverändert. |
| Plan | `{ id, version, seed, variant, sourceCitySignature, blocks (Blockpläne), parcels, facilities, stats, signature }` |
| Signatur | FNV-1a über Version, Seed, Parzellen (`id, blockId, kind, zone, area, centroid, polygon`) und Einrichtungen (`type, name, blockId, parcelId`) → `parcel-XXXXXXXX` |
| Kennzahlen | `parcels`, `blocks`, `blocksWithParcels`, `blocksWithoutParcels`, `droppedResidualArea`, `droppedResidualCells`, `totalArea`, `envelopeArea`, `groundFloorCapacity`, `estimatedGfa`, `parcelsByKind`, `parcelsByZone`, `facilityCounts`, `facilityAreaByType`, `facilities`, `withStreetAccess`, `withEnvelope`, `facadeLength`, `minArea`, `medianArea`, `maxArea`, `capacity { residentialGfa, nonResidentialGfa, estimatedResidents, estimatedJobs }` |
| Blockplan | je Block `blockId`, `districtId`, `districtType`, `usage`, `zone`, `parcelIds`, `coreArea`, `parcelArea`; bei regulär geteilten Blöcken zusätzlich `droppedArea`, `droppedCells` (verworfene Restkerne) |

### 3.2 Blockkern und Straßenabstand

1. **Kantenweiser Innen-Offset** (`buildOffsetPolygon`): Jede Blockkante wird um halbe Straßenbreite + Gehwegbreite + 0,2 m (`streetGap`, Abstand der Grundstücksgrenze zum Gehwegrand) eingezogen. Konvexe und konkave Ecken werden als Miter (Limit 4,0) bzw. Bevel gebildet; Selbstüberschneidungen werden durch Schleifenentfernung bereinigt.
2. **Kreuzungs- und Eckenbeschnitt** (`trimBlockCore`): Kreuzungskreise werden mit Radius + 0,6 m (`intersectionGap`) zurückgeschnitten, Eckenkreise (Radius = größter Abstand der Straßenendpunkte an der Blockecke, halbe Breite + Gehweg + 0,2 m) ebenfalls mit Radius + 0,6 m. Je Kreis höchstens 16 lokale Tangential-Schnitte, höchstens 3 Durchgänge. Mindestfläche des Kerns 45 m² (`minCoreArea`).
3. **Prüfung des Kerns** (`validateCore`, Abtastung der Kernkanten alle 1,4 m + Schwerpunkt): jeder Punkt liegt im Block; auf einer Blockkante im Kanteninneren (t zwischen 0,02 und 0,98) gilt Abstand ≥ Versatzlinie (`clearance` = halbe Breite + Gehweg + 0,2 m) − 0,35 m Toleranz (die Kernkante liegt auf der Versatzlinie); außerhalb der Kantenspanne (Blockecke) gilt Abstand ≥ halbe Straßenbreite + 0,25 m; zu allen nahen Straßen (auch seitlich oder an Ecken endenden) gilt Abstand ≥ halbe Breite + 0,2 m; zu Kreuzungs- und Eckenkreisen gilt Abstand ≥ (Radius + 0,6 m) − 0,45 m. Scheitert der erste Versuch, folgt ein zweiter mit schmalerem Rand (`streetGap` 0,05 m, `intersectionGap` 0,2 m, `minCoreArea` 30 m² für urbane Blöcke bzw. 20 m² für andere Blöcke).
4. **Nur erschließbare Kerne:** Ein Kern zählt nur, wenn `frontageOf` mindestens eine Polygonseite findet, die parallel zur Blockkante auf deren Versatzlinie liegt und mindestens 2 m lang ist. Schmale Restkerne (z. B. Dreiecksblöcke an Kreuzungen) werden verworfen, damit kein Grundstück ohne Zufahrt und keine Einrichtung auf einem nicht erschlossenen Block entsteht.
5. **Straßenfront und Zufahrt:** Jede Parzelle hat mindestens eine Straßenfront. Der Zufahrtspunkt (`access.x/z`) liegt exakt auf der Parzellengrenze (Mitte des überlappenden Frontabschnitts), die Bordsteinkante (`curbX/curbZ`) am Fahrbahnrand (halbe Straßenbreite). Jede Parzelle mit Straßenzugang wird übernommen; Parzellen ohne Zugang werden verworfen.

Gemessene Mindestabstände über alle vier Städte (dichte Randabtastung, Abschnitt 5.3): 0,5 m zur Fahrbahnkante und 0,6 m zu Kreuzungskreisen. Die größeren Werte entstehen durch die Toleranzen der Kernprüfung; die Prüfregeln oben sind die tatsächlich im Code geltenden Schwellen.

### 3.3 Organische Aufteilung

- **Rekursive Teilung** (`partitionBlock`): Der Blockkern wird entlang seiner Hauptachse (aus dem Blockpolygon bestimmter Rahmen, mod 90° gewichtet) quer geteilt. Jeder Schnitt variiert Neigung (±0,10 bis ±0,21 rad je Zone) und Teilungsverhältnis (0,28 bis 0,72) und wird in bis zu 12 Versuchen optimiert.
- **Bedingungen je Schnitt:** Beide Teile sind einfache Polygone, flächenerhaltend, haben mindestens die Zonen-Mindestfläche (`min(zone.splitMin, 0,3 × Zellfläche)`, mindestens `zone.minArea`), eine Straßenfront von mindestens `minFrontage`, eine Mindestkompaktheit und ein Baufenster von mindestens `max(100 m², 0,3 × zone.minArea)`; kein Teil ist größer als 80 % der Zellfläche. Zellen werden geteilt, bis sie die Zonenzielgröße erreichen; maximal 14 Ebenen.
- **Bedingungen je Parzelle:** Jede Parzelle (regulär oder Restparzelle) braucht ein Baufenster von mindestens `max(100 m², 0,3 × zone.minArea)` (also 100 m² in Innenstadt, Gewerbe, Wohnen und Einfamilienhaus, 330 m² Industrie, 600 m² Logistik) und eine Straßenfront von mindestens `max(4 m, 0,5 × zone.minFrontage)`. Zellen, die das Zonenprofil verfehlen (zu klein, zu schmale Front), werden zuerst regulär geteilt; ist das nicht möglich, bleiben sie nur dann als **Restparzelle**, wenn Baufenster und Front brauchbar sind. Nicht bebaubare Restkerne werden **verworfen** und je Block als `droppedArea`/`droppedCells` sowie in den Kennzahlen als `droppedResidualArea`/`droppedResidualCells` ausgewiesen.
- **Zonenprofile** (`PARCEL_ZONES`): `downtownCore` (110–560 m², 5–8 Geschosse, Dichte 0,85), `commercial` (180–950 m², 3–5, 0,72), `residential` (240–1.250 m², 3–4, 0,5), `singleFamily` (300–1.000 m², 2, 0,33), `industrial` (1.100–5.200 m², 1–2, 0,55), `logistics` (2.000–9.000 m², 1, 0,6). Die Profile gelten für reguläre Teilungen und Parzellen; Restparzellen können bei Fläche oder Front von den Profilwerten abweichen (Fläche unter Mindestfläche oder über Höchstfläche, kürzere Front), halten aber stets die Mindestwerte für Baufenster und Front ein.
- **Zonenzuordnung:** Innenstadtviertel → `downtownCore`; Geschäftsviertel → `commercial`; Industrieviertel → `logistics` für die größten/äußersten Blöcke (in der Industrie- und Hafenstadt 45 %, sonst 34 %), sonst `industrial`; Wohnviertel → `singleFamily` für die äußersten 36 % der Wohnblöcke (Gartenstadt 60 %), sonst `residential`. Offene Blöcke werden zu Park, Grünfläche oder Stadtplatz, Infrastrukturblöcke zu einem Infrastrukturgrundstück (mit `infrastructureKinds`).

### 3.4 Flächenarten (`PARCEL_KINDS`)

| Schlüssel | Bezeichnung | Gebiet | Farbe | Node-Parzellen (Standard / Metropole / Gartenstadt / Industrie) |
| --- | --- | --- | --- | --- |
| `downtown` | Innenstadtgrundstück | Dichte Innenstadt | `#f472b6` | – / 149 / 25 / 153 |
| `commercial` | Gewerbegrundstück | Gewerbe- und Mischgebiet | `#60a5fa` | 40 / 36 / 17 / 103 |
| `residential` | Wohngrundstück | Wohnviertel | `#4ade80` | 64 / 39 / 6 / 129 |
| `singleFamily` | Einfamilienhausgrundstück | Einfamilienhausgebiet | `#bef264` | 38 / 24 / 11 / 71 |
| `industrial` | Industriegrundstück | Gewerbe- und Industriegebiet | `#fb923c` | 15 / – / 6 / 9 |
| `logistics` | Hafen- und Logistikgrundstück | Hafen- und Logistikbereich | `#f59e0b` | 11 / 1 / 3 / 10 |
| `park` | Parkgrundstück | Parkanlage | `#22c55e` | 9 / 18 / 23 / 74 |
| `green` | Grünfläche | Grünfläche | `#86efac` | 29 / 23 / 11 / 16 |
| `square` | Stadtplatz | Öffentlicher Platz | `#fde68a` | 1 / 1 / 1 / – |
| `infrastructure` | Infrastrukturgrundstück | Technische Infrastruktur | `#94a3b8` | 17 / 13 / 5 / 39 |
| `civic` | Gemeinbedarfsgrundstück | Öffentliche und institutionelle Fläche | `#a78bfa` | 16 / 14 / 11 / 11 |
| `retail` | Einzelhandelsgrundstück | Großer Einzelhandel | `#e879f9` | 8 / 7 / 5 / 5 |
| `transport` | Verkehrsgrundstück | Bahnhof und Verkehrsknoten | `#22d3ee` | 2 / 2 / 2 / 2 |

Die Standardstadt hat kein Innenstadtviertel (daher keine `downtown`-Parzellen), die Industrie- und Hafenstadt keinen zentralen Platz (`square`). Über alle vier Städte sind alle 13 Flächenarten vertreten. In der Ruhr-Metropole ist das Industrieviertel mit 4 Blöcken sehr klein; dort liegt ein Logistikzentrum, reguläre Industriegrundstücke entstehen in den anderen drei Städten.

### 3.5 Einrichtungsgrundstücke (`FACILITY_TYPES`)

Die Einrichtungsplanung läuft vor der regulären Aufteilung (Seed-Ableitung `parcels:facilities`) und wählt Kandidaten nach **Lage (Zentrumsnähe), Größe, Viertelbezug und Straßenanbindung** (Haupt-/Sammelstraße, Kreisverkehrsnähe). Jeder Eintrag trägt `reason` (Eignungsbegründung), `rank`, `districtId`, `parcelId` und `blockId`. Ein Einrichtungsblock wird zu genau einer reservierten Parzelle (Zone `civic`, Flächenart nach Einrichtungstyp, `utility: 'facility'`).

| Einrichtung | Eignungskriterien | Standard | Metropole | Gartenstadt | Industrie |
| --- | --- | --- | --- | --- | --- |
| `university` (Universität) | 1×, großer Block (≥ 3.600 m², Fallback 2.600 m²) in Zentrumsnähe (0,10 ≤ t ≤ 0,70) in Innenstadt-/Geschäfts-/Wohnviertel | 1 | 1 | 1 | 1 |
| `hospital` (Krankenhaus) | ≥ 2.400 m², kein Industrieviertel, 0,14 ≤ t ≤ 0,90, verteilt auf verschiedene Viertel (Abstand ≥ 0,28 × Stadtradius); Gartenstadt 1, sonst gerundet Viertel/6 | 2 | 2 | 1 | 2 |
| `school` (Schule) | je Wohnviertel eine (≥ 1.700 m², Fallback 1.100 m²), je Geschäftsviertel eine (≥ 1.600 m², Fallback 1.000 m²), zentral im Viertel | 7 | 6 | 4 | 4 |
| `kindergarten` | je Wohnviertel einer (≥ 800 m², Fallback 520 m²), nahe der Viertelmitte | 4 | 3 | 3 | 2 |
| `station` (Bahnhof) | Hauptbahnhof: ≥ 2.200 m², Hauptstraße oder Kreisverkehr, t ≤ 0,60, kein Industrieviertel; Bezirksbahnhof: ≥ 1.800 m², Haupt-/Sammelstraße, anderes Viertel | 2 | 2 | 2 | 2 |
| `supermarket` | je Wohn- und Geschäftsviertel einer (≥ 1.000 m², Fallback 600 m²), gute Erreichbarkeit | 7 | 6 | 4 | 4 |
| `mall` (Einkaufszentrum) | 1×, Geschäftsviertel, ≥ 3.600 m² (Fallback 2.200 m²) | 1 | 1 | 1 | 1 |
| `administration` (Verwaltung) | Rathaus: ≥ 2.000 m², Innenstadt/Geschäftsviertel, zentrumsnah; Bezirksverwaltung: ≥ 1.500 m², anderes Viertel | 2 | 2 | 2 | 2 |
| `logisticsHub` (Logistikzentrum) | 1–3×, Industrieviertel, ≥ 4.200 m², Hauptstraße/Stadtrandlage; Namen je Viertel nummeriert | 3 | 1 | 1 | 3 |
| `industryPark` (Industriepark) | 1×, Industrieviertel, ≥ 2.800 m² (Fallback 1.600 m²), Haupt-/Sammelstraße | 1 | – | 1 | 1 |
| **Summe** | | **30** | **24** | **20** | **22** |

### 3.6 Trennung Parzelle / Baufenster

- `envelope` wird unabhängig von Gebäuden aus der Parzelle durch Innen-Offset (1,5 m; Fallback 0,99 m = 0,66 × 1,5 m, `setback * 0.66`) gebildet, bei sehr unregelmäßigen Parzellen durch zentrische Schrumpfung (Faktor 0,78, `scaled: 0.78`).
- `maxFootprintArea = min(envelope.area, parzellenfläche × coverage)` und `estimatedGfa = maxFootprintArea × storeys`. Das Baufenster liegt immer vollständig innerhalb der Parzelle und ist stets kleiner als die Parzelle. Jede bebaubare Parzelle hat ein Baufenster von mindestens 100 m² (bzw. 330 m² Industrie, 600 m² Logistik), siehe Abschnitt 3.3.
- Die Parzelle bleibt die volle Grundstücksfläche für Gebäude, Zufahrt, Parken und Wege; die vorhandenen Gebäude der Stadtgenerierung 1.0.0 werden weder verschoben noch neu erzeugt.

### 3.7 Kennzahlen und Kapazität

| Stadt | Parzellen | Blöcke mit Parzellen | ohne Parzellen | Einrichtungen | Grundstücksfläche | Baufensterfläche | GFA | Einwohner-Potenzial | Arbeitsplatz-Potenzial | min / median / max (m²) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Standard | 250 | 190 / 199 | 9 | 30 | 514.771 m² | 445.858 m² | 474.202 m² | 3.169 | 9.255 | 67,5 / 932,5 / 18.015 |
| Ruhr-Metropole | 327 | 197 / 205 | 8 | 24 | 370.714 m² | 305.921 m² | 713.734 m² | 2.318 | 18.208 | 51,4 / 643,5 / 8.921 |
| Gartenstadt | 126 | 103 / 107 | 4 | 20 | 242.834 m² | 209.863 m² | 248.683 m² | 412 | 6.722 | 28,4 / 927,3 / 11.794 |
| Industrie- und Hafenstadt | 622 | 361 / 372 | 11 | 22 | 994.250 m² | 850.941 m² | 1.269.489 m² | 7.094 | 25.085 | 153,3 / 770,4 / 36.506 |
| **Summe** | **1.325** | **851 / 883** | **32** | **96** | **2.122.568 m²** | **1.812.583 m²** | **2.706.108 m²** | **12.993** | **59.270** | |

Die Einwohner-/Arbeitsplatzwerte sind reine Flächenpotenziale aus dem Baufenster (Geschossfläche/38 bzw. /32) und keine Aussage über die bestehenden Gebäude der Stadt. Das Arbeitsplatz-Potenzial umfasst Geschäfts- **und Einrichtungsgrundstücke** (ohne Wohnen und ohne technische Infrastruktur). Verworfen und ausgewiesen: 9 Restzellen mit 2.161,83 m² (Standard 3 / 566,60 m², Metropole 2 / 704,85 m², Gartenstadt 2 / 578,89 m², Industrie- und Hafenstadt 2 / 311,49 m²).

## 4. Integration in Startmenü, Viewer und Kamera

- `RuhrCity/src/releases/city-release.js`: Version 1.1.0 (`CITY_GENERATION_ID = 'ruhrcity-citygen-1.1.0'`, `CITY_GENERATION_VERSION = '1.1.0'`, `CITY_GENERATION_RELEASED_AT = '2026-12-30'`, `CITY_GENERATION_BASE`, `CITY_RELEASE_MANIFEST = 'releases/citygen-v1.1.0.json'`, `CITY_GENERATION_HISTORY` mit 1.0.0).
- `RuhrCity/src/maps/map-manager.js`: `getMapPreview()` hängt den Grundstücksplan an die Vorschau-Stadt an; `buildOrganicPreviewFromCity()` liefert `parcelStats` (Version, Signatur, Parzellen, Blöcke mit Parzellen, Einrichtungen, Fläche, Flächenarten, Einrichtungszählung) und einen Hinweis. `generateCity(buildOrganicGenerationInput(resolved))` bleibt unverändert.
- `RuhrCity/src/maps/map-menu-ui.js`: Statistikzeile „N Grundstuecke auf X von Y Bloecken · K reservierte Einrichtungsgrundstuecke · Grundstuecksplan parcel-plan-1.1 (Signatur)“, Vorschauhinweis „· N Grundstuecke“.
- `RuhrCity/src/traffic/traffic-camera.js`: `cameraTargetForLayer()` kennt `parcelOverview` (Standard `false`): Zentrum, Distanz `max(mapSize × 1,08, 130)`, Polarwinkel 0,3 (unterirdisch 0,98); hat Vorrang vor `overviewCamera`. Bestehende Aufrufer ohne den Parameter erhalten dieselben Werte wie vorher.
- `RuhrCity/src/traffic/traffic-viewer.js`:
  - `attachParcelPlan(nextCity)` in `loadCity()`; `buildParcelOverlay(city)` erzeugt in der Szene ein Flächennetz (Dreieckszerlegung mit `THREE.ShapeUtils.triangulateShape`, Flächenfarben je Art, y = 0,045), dünne Grenzlinien (0,35 m, y = 0,072), dicke Grenzlinien (1,05 m, y = 0,076) und Baufenster-Umrisse (0,3 m, y = 0,08). Die dicken Grenzen und Baufenster sind nur in der Grundstücksübersicht sichtbar.
  - `applyParcelVisuals()`: normale Ansicht = Flächen mit Deckkraft 0,26, dünne Grenzen 0,78, Gebäude sichtbar; Grundstücksübersicht = Gebäude ausgeblendet, Flächen 0,62, Grenzen 0,95, dicke Grenzen und Baufenster sichtbar; im Untergeschoss gedimmt. Sind die Grundstücke ausgeblendet (`parcelsVisible` falsch), gilt die Übersicht als aus: Gruppe aus, dicke Grenzen und Baufenster aus, Deckkraft 0,26 – der Zustand meldet nie sichtbare dicke Grenzen bei ausgeblendeter Gruppe. `startSim()` ruft `applyParcelVisuals()` ausdrücklich auf (Kartenwechsel/Neustart setzt die Übersicht sichtbar zurück); ebenso bei Ebenen-, Play-, Übersichts- und Fokuswechseln.
  - Panel-Box **GRUNDSTÜCKE**: Kontrollkästchen **Grundstücke anzeigen**, Button **Grundstücksübersicht** (aktiver Zustand), Kennzahlen („Grundstücke: N auf X von Y Blöcken · Fläche · K reservierte Einrichtungen · Signatur (Version)“), Legende der vorkommenden Flächenarten mit Anzahl und Swatch sowie Liste der reservierten Einrichtungen.
  - Zustand und Handler: `parcelsVisible` (URL `parcels=0` versteckt), `parcelOverview` (URL `parcelView=1`). Die Grundstücksübersicht beendet den Fahrmodus und die Verfolgerkamera, setzt die Ebenenwahl auf Automatik und startet den Kameraübergang. **Stadtübersicht** (`overviewCamera`) bleibt erhalten und beendet die Grundstücksübersicht; **Selbst fahren**, **Folgen**, manuelle Ebenenwahl und **Fokus wechseln** beenden die Grundstücksübersicht ebenfalls. Wird **Grundstücke anzeigen** während der Übersicht ausgeschaltet, endet die Übersicht und die normale Ansicht mit Gebäuden erscheint. Ein Direktstart `?parcelView=1` öffnet die Übersicht beim Laden, `?parcels=0` blendet die Grundstücke aus (auch in Kombination mit `parcelView=1`).
  - Diagnose-API `window.__RUHR_VIEWER__`: neu `setParcelsVisible(bool)`, `areParcelsVisible()`, `toggleParcelOverview()`, `setParcelOverview(bool)`, `isParcelOverview()`, `getParcelState()` (Sichtbarkeit, Übersicht, Gebäude ausgeblendet, Flächendeckkraft, dicke Grenzen/Baufenster sichtbar, gerenderte Zahl, Version, Signatur, Anzahl, Blöcke, Fläche, Baufensterfläche, Einrichtungen, Flächenarten, Einrichtungszählung, Einrichtungsnamen); `getMapInfo()` und `window.__RUHR_TRAFFIC__.map` führen `parcelPlan`; `getCameraState()` führt `parcelOverview`; `window.__RUHR_TRAFFIC__` führt `parcelsVisible`, `parcelOverview`, `parcelPlan`.
  - Hilfe-Absatz zu „Grundstücke“ / „Grundstücksübersicht“ / „Stadtübersicht“.
- `RuhrCity/traffic-sim.html`: CSS für `.parcel-box`, `.parcel-toggle`, `.parcel-legend`, `.parcel-legend-row`, `.parcel-swatch`, `.parcel-kind`, `.parcel-facilities`; weiterhin genau eine Skriptreferenz auf `src/traffic/traffic-viewer.js`.
- Unverändert: `RuhrCity.html`, `src/city/*`, `src/main.js`, 32 Spielmodule, `drive-model.js`, `map-preview.js`, `server.mjs`, `styles/main.css`.

## 5. Messwerte (Sollwerte im Manifest)

### 5.1 Vier Städte je Engine

| Stadt | Engine | Stadtsignatur (unverändert) | Grundstückssignatur | Parzellen | Blöcke mit / ohne | Einrichtungen | Grundstücksfläche | Baufensterfläche | Einwohner / Arbeitsplätze |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Standard (Seed 20261218) | Node.js v24.14.1 | `city-eb0ea0bc` | `parcel-6aef8b2d` | 250 | 190 / 9 | 30 | 514.770,75 m² | 445.857,62 m² | 3.169 / 9.255 |
| Standard | Chrome 159.0.8154.113 | `city-864fa121` | `parcel-fe5d6171` | 258 | 192 / 7 | 30 | 515.905,21 m² | 445.879,14 m² | 3.927 / 9.334 |
| Ruhr-Metropole (71023) | Node.js | `city-117b5b9e` | `parcel-6862f180` | 327 | 197 / 8 | 24 | 370.714,11 m² | 305.920,89 m² | 2.318 / 18.208 |
| Ruhr-Metropole | Chrome | `city-b41b5f5f` | `parcel-9ceb233e` | 332 | 197 / 8 | 24 | 363.272,47 m² | 298.853,57 m² | 2.156 / 18.229 |
| Gartenstadt (42017) | Node.js | `city-aeb261f0` | `parcel-f0fdec6a` | 126 | 103 / 4 | 20 | 242.833,51 m² | 209.862,93 m² | 412 / 6.722 |
| Gartenstadt | Chrome | `city-f7d9d015` | `parcel-ce56a978` | 128 | 103 / 4 | 20 | 244.595,48 m² | 211.589,56 m² | 417 / 6.724 |
| Industrie- und Hafenstadt (90311) | Node.js | `city-ff322636` | `parcel-7f3c4c29` | 622 | 361 / 11 | 22 | 994.249,90 m² | 850.941,20 m² | 7.094 / 25.085 |
| Industrie- und Hafenstadt | Chrome | `city-92754430` | `parcel-2139f3b7` | 620 | 361 / 11 | 22 | 994.506,22 m² | 852.271,86 m² | 7.173 / 24.511 |

Die Stadtwerte (Straßen, Spuren, Kreuzungen, Blöcke, Gebäude, Viertel, Garagen, Parkplätze) und die Stadtsignaturen sind unverändert wie in Version 1.0.0 (`tests/city-release.test.mjs` vergleicht die Stadtkern-Hashes und Sollwerte mit dem Manifest 1.0.0). Die Grundstückswerte unterscheiden sich zwischen Node.js und Chrome geringfügig (andere Gleitkomma-Ergebnisse der V8-Builds, daher teils andere Blockkerne und Einrichtungsblöcke); beide Messreihen sind getrennt im Manifest aufgeführt. Die Node-Werte sind im Manifest festgeschrieben und werden vom `city-release`-Test gegen eine Neuerzeugung geprüft; die Chrome-Werte sind dokumentiert, werden aber nicht automatisch gegen einen Browserlauf geprüft (Grenze der Node-Tests).

### 5.2 Seed-Vergleich (Node.js)

| Variante | Seed | Grundstückssignatur | Parzellen | Einrichtungen |
| --- | --- | --- | --- | --- |
| Gartenstadt | 42017 (Standard) | `parcel-f0fdec6a` | 126 | 20 |
| Gartenstadt | 11 | `parcel-6683c1b1` | 155 | 17 |
| Gartenstadt | 4242 | `parcel-b5beef58` | 262 | 20 |
| Gartenstadt | 90210 | `parcel-48233e5a` | 96 | 20 |
| Standard | 20261218 (Standard) | `parcel-6aef8b2d` | 250 | 30 |
| Standard | 555 | `parcel-07d455f5` | 306 | 25 |
| Ruhr-Metropole | 71023 (Standard) | `parcel-6862f180` | 327 | 24 |
| Ruhr-Metropole | 555 | `parcel-f0599fde` | 570 | 28 |

Chrome: Ruhr-Metropole Seed 71023 `parcel-9ceb233e` (332 Parzellen) gegenüber Seed 555 `parcel-cd19f33d` (566 Parzellen, 28 Einrichtungen) – auch im Browser ändert der Seed die Aufteilung deutlich.

### 5.3 Geometrieprüfung (alle vier Städte, Node.js)

Geprüft mit dichter Randabtastung (1,0–1,5 m): Selbstüberschneidungen 0, Flächenabweichungen 0, Überlappungen mit Straßen 0, mit Kreuzungen 0, Parzellen außerhalb des Blocks 0, Baufenster außerhalb der Parzelle 0, Baufenster größer als Parzelle 0, fehlende Baufenster 0, Zugangsfehler 0 (Bordsteinkante am Fahrbahnrand, Anker auf der Grenze, Abstand zur Straße ≥ halbe Breite + 0,2 m), Frontfehler 0, paarweise Überlappungen 0, Blockkern-Check 0 (Stadt unverändert, deterministisch, Seeds verschieden). Mindest-Baufenster und Mindestfront je Bauzone: **0 Verstöße** (jede Gebäude- und Einrichtungsparzelle hat ein Baufenster ≥ 100 m², Industrie ≥ 330 m², Logistik ≥ 600 m², und eine Front ≥ halbe Zonen-Mindestfront bzw. ≥ 4 m; Einrichtungen ≥ 2 m). Gemessene Mindestabstände: 0,5 m zur Fahrbahnkante, 0,6 m zu Kreuzungskreisen.

**Restflächenbilanz:** Für jeden Block gilt Blockkern = Parzellensumme + ausgewiesene verworfene Restfläche (`droppedArea`). Maximale unerklärte Differenz: 0,80 m² (Industrie- und Hafenstadt), 0,06 m² (Metropole), 0,01 m² (Gartenstadt, Standard); Summenfehler 0. Verworfene Restzellen: 9 Zellen, 2.161,83 m² (Standard 3 / 566,60 m², Metropole 2 / 704,85 m², Gartenstadt 2 / 578,89 m², Industrie- und Hafenstadt 2 / 311,49 m²). Jeder Block ohne Grundstück ist erklärt: kein gültiger Kern (Straßenfront < 2 m, Kern zu klein oder nicht validierbar), verworfener Restkern oder nicht platzierbare Einrichtung (0 Fälle).

## 6. Tests

### 6.1 Node-Tests (31.12.2026, Node.js v24.14.1)

| Datei | Tests | Ergebnis |
| --- | --- | --- |
| `tests/city-release.test.mjs` (aktualisiert auf 1.1.0) | 10 | 10/10 bestanden |
| `tests/parcel-plan.test.mjs` (neu, erweitert) | 6 | 6/6 bestanden (ca. 51 s) |
| `tests/drive-model.test.mjs` | 4 | bestanden |
| `tests/phase8-integration.test.mjs` | 10 | 10/10 bestanden |
| `tests/city-phase2a.test.mjs` (Hash-Sperren) | – | bestanden |
| `tests/ruhrcity-modules.test.mjs` | – | bestanden |
| `tests/traffic-routing.test.mjs` | – | bestanden |
| `tests/ruhrcity-physics.test.mjs` | – | bestanden |
| **Summe der acht Dateien** | **75** | **75/75 bestanden, 0 Fehler** |

Zusätzlich vor der Audit-Nachbesserung ausgeführt (unveränderte Stadtkern-Sperren, langsam): `tests/city-phase2c3.test.mjs`, `tests/city-phase2c3-wp1.test.mjs`, `tests/city-phase2c3-wp2-2e.test.mjs`, `tests/city-phase2c3-wp2-2g.test.mjs` → 44/44 bestanden (ca. 364 s). Stadtkern und diese Tests wurden danach nicht geändert; in diesem Lauf nicht erneut ausgeführt.

Inhalt von `tests/parcel-plan.test.mjs`:
1. **Reinheit und Exporte:** Planversion, 13 Flächenarten, 10 Einrichtungstypen, keine DOM-/Three.js-/`Math.random`-Nutzung, nur erlaubte Importe.
2. **Determinismus und Seeds:** Für alle vier Städte: erneute Planung bitgleich (Parzellen, Einrichtungen, Kennzahlen), gleicher Seed in unabhängig neu erzeugter Stadt identisch, `attachParcelPlan` idempotent, Stadtsignatur und Stadtkennzahlen unverändert; acht verschiedene Seeds ergeben acht verschiedene Signaturen und andere Parzellengeometrien.
3. **Geometrie:** siehe Abschnitt 5.3; zusätzlich **Mindest-Baufenster und Mindestfront je Bauzone** (Gebäude- und Einrichtungsgrundstücke), **Restflächenbilanz** (Blockkern = Parzellensumme + verworfene Restfläche; Zähler und Summen in `stats` stimmen mit den Blockplänen überein; verworfene Restfläche < 1 % der Gesamtfläche, höchstens 6 Zellen je Stadt), **Erklärung jedes Blocks ohne Grundstück** (kein Kern, Restkern oder unplatzierte Einrichtung), Baufenster strikt innerhalb, `maxFootprintArea ≤ min(envelope, Fläche × coverage)`, `estimatedGfa`, Zufahrt (Bordsteinkante, Ankerpunkt, Länge), Front, Blöcke mit Grundstücken > 90 %, Summen der Flächenarten und Zonen.
4. **Organische Vielfalt:** 3 bis 13 Ecken, ≥ 50 % Nicht-Rechtecke, Größenverhältnis max/min ≥ 20, Zonenprofile, Einfamilienhaus nur in Wohnvierteln am Stadtrand (2 Geschosse, Dichte 0,33), Innenstadtgrundstücke kleiner als Wohngrundstücke, Freiflächen ohne Gebäudecharakter, Infrastrukturblöcke, gemeinsame Abdeckung aller 13 Flächenarten.
5. **Einrichtungen:** Zählungen (Universität 1, Bahnhöfe 2, Einkaufszentrum 1, Schule/Supermarkt je Wohn- und Geschäftsviertel), alle 10 Typen über die Städte, Einrichtungsblock = genau eine Parzelle, Flächenart und Zone je Typ, eindeutige Namen, Viertelname im Namen, Eignungskriterien je Typ (Lage, Größe, Viertel), Haupt- und Bezirksbahnhof in verschiedenen Vierteln.
6. **Vorschau, Kamera, Viewer:** `getMapPreview` liefert `parcelStats` passend zum Plan (Stadtsignatur unverändert), Legacy ohne Grundstücksplan; `cameraTargetForLayer` mit `parcelOverview` (Zentrum, Distanz `mapSize × 1,08`, Polar 0,3, Vorrang, Mindestabstand 130, Default unverändert); Viewer- und Menümuster (`attachParcelPlan(nextCity)`, `buildParcelOverlay`, `'Grundstücksübersicht'`, `getParcelState`, URL-Parameter `parcelView`/`parcels`, `'Stadtübersicht'` erhalten, genau eine Skriptreferenz, CSS-Klassen).

`tests/city-release.test.mjs` prüft zusätzlich: Version 1.1.0 und Historie 1.0.0, Stadtkern-Hashes gleich dem historischen Manifest, Manifest-Hashes inkl. `src/parcels/parcel-generator.js`, Node- und Browser-Sollwerte je Stadt (Stadt + Grundstücke), Node-Neuerzeugung mit Grundstückssignatur und Kennzahlen, Erhalt der Legacy-Auswahl und der Stadtübersicht.

### 6.2 Browser-Smoke (`tests/phase8-browser-smoke.mjs`, erweitert)

Ergebnis (31.12.2026): **Exit 0, `ok: true`, `errors: []`**, 14 Prüfgruppen (Bericht `docs/reports/phase8-browser-smoke.json`). Neu geprüft:

- **Startmenü:** Vorschau liefert `parcelStats` (Version `parcel-plan-1.1`, Signatur, Parzellen, Blöcke, Einrichtungen); Statistikzeile, Vorschauhinweis und Variantenwechsel (Gartenstadt Seed 4242) zeigen die Grundstückskennzahlen und eine andere Signatur.
- **Viewer-Start (Ruhr-Metropole):** `getParcelState()` liefert Version, Signatur, Anzahl, gerenderte Zahl > 0, sichtbar, Übersicht aus, Gebäude sichtbar, dünne Grenzen; Panel-Box mit „Grundstücke anzeigen“, „Grundstücksübersicht“, Signatur, Legendenzeilen und Einrichtungsliste.
- **Umschalten:** Kontrollkästchen blendet die Grundstücke aus (`parcels=0`) und wieder ein.
- **Grundstücksübersicht:** Button beendet den Fahrmodus, Gebäude ausgeblendet, dicke Grenzen und Baufenster sichtbar, Flächendeckkraft > 0,55, Kamera `parcelOverview: true`, Distanz ≥ 0,92 × 1900 m = 1.748 m (gemessen 1.915 m; Ziel 2.052 m), Polar < 0,5 (gemessen 0,345), aktiver Button, Ebenenzeile „· Grundstücksübersicht“, URL `parcelView=1` ohne `play`.
- **Stadtübersicht bleibt:** `showOverview()` beendet die Grundstücksübersicht, Gebäude wieder sichtbar, `parcelView` entfernt, `overviewCamera: true`, Ebenenzeile „· Stadtübersicht“.
- **Fahrmodus:** `startDriving()` beendet die Übersicht, `play=1`, `parcelView` entfernt, Fahrzeug spielbereit ohne Kollision, Grundstückssignatur unverändert.
- **Seed-Neustart (555):** neuer Grundstücksplan mit anderer Signatur, Anzeige synchron, Übersicht aus, Gebäude sichtbar.
- **URL-Direktstart:** `?parcelView=1` öffnet die Grundstücksübersicht (Gartenstadt), `?parcelView=1&parcels=0` blendet die Grundstücke aus und lässt die Übersicht aus.
- **Kartenwechsel aus der Grundstücksübersicht:** `loadMap()` von der Metropole (Übersicht aktiv) zur Gartenstadt Seed 42017: neue Stadt und neuer Grundstücksplan (`parcel-ce56a978`), Übersicht aus, Gebäude sichtbar, dicke Grenzen und Baufenster aus, Ebenenzeile ohne „Grundstücksübersicht“, URL ohne `parcelView`/`play`.
- **„Grundstücke anzeigen“ während der Übersicht:** Ausschalten per Kontrollkästchen beendet die Übersicht (Gebäude sichtbar, dicke Grenzen aus, Deckkraft 0,26, `parcels=0`, `parcelView` entfernt); Wiedereinschalten zeigt die Grundstücke in normaler Ansicht.
- Alle bisherigen Prüfungen (Hauptmenü, Einstellungen, Legacy-Spielstart, Fahrmodus per Tastatur, Kartenwechsel, UI-Wechsel, 500 Fahrzeuge, Fahrmodus beenden/starten) bleiben grün. Messwerte im selben Lauf: 100 Fahrzeuge 3,7 fps (Software-Renderer, 41 Draw-Calls, 721.810 Dreiecke), 500 Fahrzeuge 2,1 fps.

## 7. Visuelle Prüfung (Chrome 159 Headless, SwiftShader, 1440×900)

Screenshots in `docs/reports/phase-citygen-v1.1.0/`, neu erstellt am 31.12.2026 und in diesem Lauf angesehen:

| Datei | Inhalt |
| --- | --- |
| `01-metropole-stadtuebersicht-mit-grundstuecken.jpg` | Stadtübersicht Ruhr-Metropole: Gebäude sichtbar, Grundstücksflächen dezent eingefärbt, Panel mit 332 Grundstücken auf 197 von 205 Blöcken, Signatur `parcel-9ceb233e`, Legende (12 vorkommende Flächenarten) und Einrichtungsliste |
| `02-metropole-grundstuecksuebersicht.jpg` | Grundstücksübersicht Ruhr-Metropole: ganze Stadt steil von oben, keine Gebäude, kräftige Flächen und Grenzen, Panel mit aktiver Schaltfläche, Kennzahlen, Legende, Einrichtungsliste, Hinweis „Grundstücksübersicht aktiv · Grenzen, Flächenarten und Baufenster sichtbar“ |
| `03-industriehafen-grundstuecksuebersicht.jpg` | Grundstücksübersicht Industrie- und Hafenstadt (große grüne Parkflächen, orange Industrie, graue Infrastruktur, rosa Innenstadt, violette Einrichtungen) |
| `04-gartenstadt-grundstuecksuebersicht.jpg` | Grundstücksübersicht Gartenstadt (kompakte Stadtsilhouette, viele Einfamilienhaus-, Grün- und Wasser-/Infrastrukturflächen) |
| `05-standardstadt-grundstuecksuebersicht.jpg` | Grundstücksübersicht Organische Stadt (Standard) |
| `06-metropole-seed555-grundstuecksuebersicht.jpg` | Ruhr-Metropole mit Seed 555 (`parcel-cd19f33d`, 566 Parzellen): deutlich andere, größere Aufteilung als Seed 71023 |
| `07-metropole-fahrmodus-mit-grundstuecken.jpg` | Fahrmodus „Selbst fahren“ in der Metropole (Panel 332 Grundstücke, Deckkraft 0,26), HUD, Straßenansicht mit Fahrzeug |
| `08-startmenue-vorschau-mit-grundstuecken.jpg` | Startmenü, Schritt „Singleplayer · Stadt wählen“: Vorschau mit „332 Grundstuecke auf 197 von 205 Bloecken · 24 reservierte Einrichtungsgrundstuecke · Grundstuecksplan parcel-plan-1.1 (parcel-9ceb233e)“ |
| `09-metropole-panel-grundstuecke-legende.jpg` | Panel-Abschnitt **GRUNDSTÜCKE** in der normalen Ansicht mit Gebäuden: Kontrollkästchen, Button, Kennzahlen, 12 Flächenarten mit Farbe und Anzahl, 24 reservierte Einrichtungen mit Typ und Fläche |

Beobachtungen: Die Grundstücksgrenzen sind in der Übersicht klar als unregelmäßige Vielecke entlang der Straßen erkennbar; zwischen Straßen und Parzellen bleibt ein sichtbarer Rand (Gehweg/Straßenabstand). Die Farben unterscheiden die Flächenarten deutlich (rosa Innenstadt, grün Wohnen, gelbgrün Einfamilienhaus, blau Gewerbe, orange/gelb Industrie/Logistik, grau Infrastruktur, violett Gemeinbedarf, türkis Bahnhof). In der normalen Stadtansicht (01, 09) sind die Grundstücksflächen dezent unter und zwischen den Gebäuden sichtbar, ohne die Gebäude zu verdecken; die neuen dünnen Grenzen sind sichtbar, dicke Grenzen und Baufenster bleiben der Übersicht vorbehalten. Die Aufnahme 07 zeigt die Straßenperspektive im Fahrmodus (Software-Renderer, niedrige Bildrate im Headless-Betrieb); die Bedienung erfolgte über die UI-Elemente und die Diagnose-API im Headless-Browser, nicht von Hand.

## 8. Versionierung, Manifest und Release

- **Stadtversion 1.1.0:** `ruhrcity-citygen-1.1.0`, Datum 2026-12-30, Basis „CityGen 1.0.0 (Phase 2C-3 WP2-2G-7H, G1 Variante A) + organische Grundstuecks- und Bauflaechengenerierung (Parcel-Plan 1.1)“. Die Vorgängerversion 1.0.0 bleibt als `citygen-v1.0.0.json` und in `CITY_GENERATION_HISTORY` erhalten.
- **Manifest `RuhrCity/releases/citygen-v1.1.0.json`:** Schema `ruhrcity.citygen.release/1`; Dateigruppen `generator` (Stadtkern unverändert + neu `src/parcels/parcel-generator.js`) und `integration` (Release-Modul, Map-Manager, Map-Menü, Map-Preview, Drive-Modell, Viewer, Kamera, `traffic-sim.html`) mit SHA-256 und Größe; `cityVersion.parcelPlan`; `parcelPlan` mit Einstellungen (inkl. `residualMinEnvelope: 100`), Zonen, 13 Flächenarten und 10 Einrichtungstypen; Beschreibung mit Baufenster-Mindestgrößen, Restflächen-Regel und Langfristziel 100.000–250.000 Einwohner; vier Städte mit Node- und Browser-Sollwerten (Stadt 1.0.0 + Grundstücksplan 1.1); Prüfhinweise.
- **Release-Beschreibung:** `RuhrCity/releases/README.md` um Version 1.1.0 ergänzt (1.0.0 als Historie).
- **GitHub-Release:** `citygen-v1.1.0` mit Verweis auf Manifest, Bericht und Live-Website.

## 9. Veröffentlichung und Nachweise

- **Workflow-Lauf:** `.github/workflows/sync.yml` („RuhrCity hochladen“), manuell per `workflow_dispatch` mit dem vollständigen Projektarchiv (73.285.210 Bytes, SHA-256 `41d807d83852779d5e91af701dc810e480e3a9734a12dfee5222f61836b0e47e`, 231 Einträge) ausgeliefert über einen temporären Tunnel. Lauf **#28** (Run-ID `52946128288`, 31.12.2026 10:14:08Z–10:14:44Z, **success**). Der Workflow prüfte Pflichtdateien, HTML-Referenzen und Modulgraphen, übernahm Website und `projekt/` und committete auf `main`.
- **Commit der Veröffentlichung:** **`b9d1185428878da4633d7082c518b3d85116e64d`** (31.12.2026 10:14:40Z, Nachricht „CityGen 1.1: Organische Grundstuecke und Bauflaechen (Parcel-Plan 1.1)“).
- **Root-README:** per GitHub-Inhaltsschnittstelle aktualisiert, Commit **`314ef11890076c83e7c4759aa9998901305133a0`** (31.12.2026 10:16:56Z); Blob-SHA `9fe6ea6c2488dfb0cb307aad403f3aaacc22593e`, 7.307 Bytes (stimmt mit der lokalen README überein).
- **GitHub Pages:** Build **#34** für Commit `b9d11854` (10:14:43Z–10:15:41Z, **success**), Build **#35** für Commit `314ef11` (README-Nachtrag); dieser Berichtsnachtrag wird mit einem weiteren Pages-Build veröffentlicht. Live-Abruf `https://derschmongole.github.io/ruhrcity/` nach Build #34: 10 Dateien per SHA-256 gegen die lokalen Dateien geprüft, alle identisch (`projekt/RuhrCity/releases/citygen-v1.1.0.json` `62238a6f…`, 28.335 Bytes; `projekt/RuhrCity/src/parcels/parcel-generator.js` `569e96e2…`, 63.437 Bytes; `projekt/RuhrCity/src/traffic/traffic-viewer.js` `72f3004b…`, 137.763 Bytes; `projekt/RuhrCity/src/city/city-generator.js` `2cd739cf…`; `projekt/RuhrCity/traffic-sim.html` und `traffic-sim.html` `bcdbaeb0…`; Bericht; Screenshot 02; `projekt/tests/parcel-plan.test.mjs`); `raw.githubusercontent.com` bestätigte dieselben Hashes für `projekt/` und die Website-Kopie, Stamm-`PROJECT_DOCUMENTATION.md` und Page-`README.md` stimmen mit den lokalen Dateien überein. Der Pages-Build-Status ist über die öffentliche API nicht abfragbar (404 ohne Anmeldung); die Live-Dateien und die Actions-Läufe belegen den Stand.
- **GitHub-Release:** `citygen-v1.1.0` – https://github.com/DerSchmongole/ruhrcity/releases/tag/citygen-v1.1.0 (Release-ID `505205538`, veröffentlicht 31.12.2026 10:17:19Z, Beschreibung mit korrigiertem Berichtslink 10:18:12Z aktualisiert). Der durch das Release ausgelöste Workflow-Lauf **#29** (`release`, 10:17:20Z–10:17:37Z) scheitert wie bei 1.0.0 erwartungsgemäß am fehlenden Asset `ruhrcity.zip`; die Veröffentlichung selbst ist Lauf #28 mit dem vollständigen Projektarchiv.
- **Aufräumen:** lokaler Server (127.0.0.1:8790), Tunnel und temporäre Arbeitsordner (`rc11`, `rc-pub`, Chrome-Smoke-Profil) werden nach Abschluss beendet bzw. gelöscht.

## 10. Hinweise und Einschränkungen

- **Baufenster sind Planungsflächen:** Die Baufenster (`envelope`) zeigen mögliche Gebäudeflächen. Die tatsächlichen 3D-Gebäude stammen weiterhin aus der Stadtgenerierung 1.0.0 und wurden nicht neu erzeugt oder verschoben.
- **Blöcke ohne Grundstücke:** 9 (Standard), 8 (Metropole), 4 (Gartenstadt) und 11 (Industrie- und Hafenstadt) Blöcke haben kein Grundstück. Davon entfallen 3 / 2 / 2 / 2 auf verworfene, nicht bebaubare Restkerne; die übrigen haben keinen gültigen Kern mit Straßenfront (kleine oder spitze Blöcke, offene Restflächen). Alle sind in `stats.blocksWithoutParcels` ausgewiesen und im Test erklärt.
- **Restparzellen:** Einige wenige ungeteilte Parzellen weichen vom Zonenprofil ab (Fläche unter Mindestfläche oder über Höchstfläche, kürzere Front), weil der Block nicht regelkonform teilbar ist. Sie haben stets ein nutzbares Baufenster (≥ 100 m², Industrie ≥ 330 m², Logistik ≥ 600 m²) und eine brauchbare Front (≥ halbe Zonen-Mindestfront, ≥ 4 m). In den vier Städten sind das vor allem kleine Einzelblöcke (z. B. Einfamilienhaus 214–278 m² statt 300 m² Minimum, Industrie 1.052 m² statt 1.100 m²) und große ungeteilte Blöcke (Fläche über Zonenhöchstwert); die envelopebasierten Kapazitäten berücksichtigen das.
- **Langfristziel 100.000–250.000 Einwohner:** Das aktuelle Flächenpotenzial der vier Städte beträgt zusammen 12.993 Einwohner (Standard 3.169, Metropole 2.318, Gartenstadt 412, Industrie- und Hafenstadt 7.094) bei 2–8 Geschossen und Dichten 0,33–0,85 auf 1,5–2,2 km Stadtgröße. Das Fernziel ist damit klar nicht erreicht und wird in Version 1.1.0 nicht behauptet. Für 100.000–250.000 Einwohner braucht es größere Städte (mehr Viertel/Fläche, z. B. mehrere km statt 1,5–2,2 km) und/oder deutlich höhere Dichte (mehr Geschosse in Innenstadt und Wohnvierteln, höhere Ausnutzung); der Grundstücksplan liefert dafür die Kennzahlen (`capacity`) je Stadt und ist additiv erweiterbar, ohne die Stadtgenerierung zu ändern.
- **Flächenarten je Variante:** Die Ruhr-Metropole hat kein reguläres Industriegrundstück (kleines Industrieviertel mit einem Logistikzentrum), die Industrie- und Hafenstadt keinen Stadtplatz, die Standardstadt keine Innenstadt. Über alle vier Städte sind alle 13 Arten vertreten.
- **Engine-Unterschiede:** Grundstückssignaturen und Parzellenzahlen sind wie die Stadtsignaturen je JavaScript-Engine deterministisch, aber nicht zwischen Node.js und Chrome identisch. Das Manifest führt beide Messreihen getrennt; die Node-Werte sind per Test gegen Neuerzeugung abgesichert, die Chrome-Werte nur dokumentiert.
- **Legacy-Grid:** Die Legacy-Grid-Stadt bleibt vollständig unverändert und hat keinen Grundstücksplan (`getMapPreview({ kind: 'legacy' })` liefert kein `parcelStats`).

## 11. Unabhängige Prüfung (Audit) und Nachbesserungen (31.12.2026)

Ein unabhängiger Read-only-Audit (`freebuff-auditor`, allein ausgeführt) prüfte Code, Viewer, Tests, Manifest, Bericht und Screenshots und führte eigene Prüfskripte aus (Geometrie, Zugang, Baufenster, Kartenwechsel, Checkbox aus in der Übersicht). Bewertung: **SPEC 7/10, DESIGN 6/10, CORRECTNESS 8/10, QUALITY 6/10**.

Bestätigt: additive reine Schicht, Stadt unverändert (Signaturen, Kennzahlen, Hashes), 13 Flächenarten, 10 Einrichtungstypen, keine Überlappungen, Zugang korrekt, Baufenster strikt innerhalb, 75/75 Node-Tests, Browser-Smoke grün.

Befunde und Nachbesserungen:

1. **Ungültige kleine Bauflächen (Korrektheit):** `partitionBlock` übernahm ungeteilte Zellen ohne Prüfung; einzelne Gebäudeparzellen hatten Baufenster unter 40 m² (z. B. 124 m² Gewerbeparzelle mit 40 m² Baufenster) und Fronten unter der Zonen-Mindestfront. **Behoben:** Jede bebaubare Parzelle braucht jetzt ein Baufenster von mindestens `max(100 m², 0,3 × zone.minArea)` und eine Front von mindestens `max(4 m, 0,5 × zone.minFrontage)`; Schnitt-Teile brauchen zusätzlich die vollen Zonenwerte. Nicht bebaubare Restkerne werden verworfen und als `droppedArea`/`droppedCells` sowie `droppedResidualArea`/`droppedResidualCells` ausgewiesen. Ergebnis: 0 Verstöße gegen Mindest-Baufenster/-Front in allen vier Städten, 9 verworfene Restzellen mit 2.161,83 m².
2. **Zahlen im Bericht (Korrektheit):** §3.2 beschrieb Schwellwerte, die der Code nicht anwendet; §3.6 nannte als Baufenster-Fallback 1,0 m statt 0,99 m; §6.2 nannte als Kamera-Prüfung „Distanz ≥ 1900 m“ statt 0,92 × 1900 m. **Behoben:** §3.2 beschreibt jetzt Offset, Beschnitt und `validateCore` mit den tatsächlichen Werten und Toleranzen; §3.6 nennt 0,99 m; §6.2 nennt die Schwelle 1.748 m und den gemessenen Wert 1.915 m.
3. **Arbeitsplatz-Kennzahl (Korrektheit):** `estimatedJobs` zählte nur reguläre Geschäftsgrundstücke, nicht die Einrichtungsgrundstücke. **Behoben:** Einrichtungsgrundstücke zählen mit (`nonResidentialGfa` summiert `utility: 'building'` und `'facility'` ohne Wohnen); Arbeitsplatz-Potenzial 59.270 statt zuvor 42.478, im Bericht und Manifest beschrieben.
4. **Langfristziel 100.000–250.000 Einwohner (Spec):** Das Ziel war nicht eingeordnet. **Behoben:** §1 und §10 ordnen das aktuelle Potenzial (12.993 Einwohner) ehrlich ein und beschreiben den Wachstumsbedarf (größere Stadt und/oder höhere Dichte); das Manifest nennt das Fernziel in der Beschreibung.
5. **Zustandswechsel im Viewer (Design/Korrektheit):** Der Übersichts-Reset beim Kartenwechsel beruhte auf der Frame-Reihenfolge; `applyParcelVisuals()` setzte bei ausgeblendeten Grundstücken die Unter-Meshes nicht zurück (Zustand meldete „dicke Grenzen sichtbar“ bei ausgeblendeter Gruppe). **Behoben:** `startSim()` ruft `applyParcelVisuals()` ausdrücklich auf; `applyParcelVisuals()` behandelt „ausgeblendet“ als Übersicht aus und setzt Deckkraft und Unter-Meshes entsprechend. Der Browser-Smoke prüft jetzt Kartenwechsel aus der Übersicht und „Grundstücke anzeigen“ während der Übersicht.
6. **Toter Code (Qualität):** `__parcelInternals` (nicht genutzt), ungenutzte Parameter (`storeysFor(zone, block, rng)`, `makeParcel(..., rng)`, `validateCore(..., ctx)`) und eine ungenutzte Variable entfernt. Die Exportliste in §3.1 führt nur die tatsächlichen Exporte.
7. **Nicht geändert (bewusst):** Die Viewer-Monolithstruktur (`traffic-viewer.js`, ~3.000 Zeilen) und die lange Funktion `planFacilities` wurden nicht refaktoriert (Risiko > Nutzen in dieser Version); die wiederholten Zustands-Snippets in den Handlern bleiben. Die Regex-Muster im letzten Test prüfen die Viewer-Verdrahtung weiterhin statisch; die neuen Zustandswechsel werden zusätzlich im Browser-Smoke verhalten geprüft. Chrome-Sollwerte bleiben dokumentiert und werden nicht automatisch gegen einen Browserlauf geprüft.

Nach den Nachbesserungen erneut ausgeführt: `tests/parcel-plan.test.mjs` (6/6), die vollständige Node-Suite (75/75), `tests/phase8-browser-smoke.mjs` (Exit 0, `ok: true`, `errors: []`), Chrome-Messung und alle 9 Screenshots (neu erstellt und angesehen); Manifest neu erzeugt (`tests/city-release.test.mjs` 10/10). Kein zweiter Audit.
