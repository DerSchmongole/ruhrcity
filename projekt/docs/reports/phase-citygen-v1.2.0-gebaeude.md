# Phase CityGen 1.2 – Organische Gebäudeplatzierung und Stadtbebauung (31.12.2026)

## 1. Ergebnis

CityGen 1.2 (`ruhrcity-citygen-1.2.0`, Stadtversion 1.2.0, 31.12.2026) baut die organischen Grundstücke aus CityGen 1.1 mit realistischen, unterschiedlich geformten und unterschiedlich großen Gebäuden zu. Die bestehende organische Stadt (CityGen 1.0.0) und der Grundstücksplan (Parcel-Plan 1.1) bleiben unverändert; die Gebäude sind eine neue, additive Planungsschicht (`city.buildingPlan`).

- **Neues, reines Modul:** `RuhrCity/src/buildings/building-generator.js` (kein DOM, kein Three.js, kein `Math.random`; Importe nur `core/rng.js`, `city/city-parameters.js`, `city/geometry.js`, `parcels/parcel-generator.js`). Exporte: `BUILDING_PLAN_VERSION = 'building-plan-1.2'`, `BUILDING_PLAN_ID = 'ruhrcity-buildings-1.2'`, `BUILDING_TYPES`, `BUILDING_TYPE_ORDER`, `PUBLIC_BUILDING_SUBTYPES`, `planBuildings(city)`, `attachBuildingPlan(city)`, `describeBuildingPlan(plan)` sowie `TYPE_SPECS`, `SUBTYPE_SPECS`.
- **Neun Gebäudetypen:** Einfamilienhaus, Mehrfamilienhaus, Wohnblock, Bürogebäude, Geschäft, Supermarkt, Industriehalle, Lagerhalle, öffentliches Gebäude (mit Untertypen Universität, Krankenhaus, Schule, Kindergarten, Bahnhof, Verwaltung). Über die vier Städte: 140 / 195 / 198 / 200 / 149 / 22 / 26 / 29 / 60 Gebäude (Summe 1.019).
- **Sechs Formarten:** Rechteck (586), L-Form (293), T-Form (32), U-Form (90), Innenhof (14), Campus (10). 439 von 1.019 Gebäuden (43 %) sind keine reinen Rechtecke.
- **Zonenpassung:** Einfamilienhäuser nur in Einfamilienhausgebieten (2 Geschosse, 5,4–7,2 m), Mehrfamilienhäuser im Wohnen/Gewerbe, Wohnblöcke und Bürogebäude in Innenstadt/Gewerbe (Innenstadt 5–8 Geschosse bis 30 m), Hallen/Lager nur in Industrie/Logistik (1–2 Geschosse), öffentliche Gebäude auf Einrichtungsgrundstücken. Geschosse und Dichte folgen der Parzellen-Zone, die bebaute Fläche bleibt unter `maxFootprintArea` und Zonenausnutzung.
- **Orientierung und Abstände:** Jedes Gebäude liegt in einem lokalen Raster (`frame`), das aus der Straßenfront bzw. der passenden Grundstückskante gebildet wird (maximale Baufenster-Ausnutzung, Bonus für Straßenfront). Baukörper sind achsenparallele Rechtecke in diesem Raster; Vor-, Seiten- und Hinterabstände, kompakte Rückfallstufe und Baufenster-Grenzen werden geprüft.
- **Freiraum:** 298 Gebäude mit Parkfläche (3.732 Stellplätze), 542 mit Zufahrt von der Straße, 110 mit Innenhof, 254 mit Giebeldach (Einfamilien- und Mehrfamilienhäuser), übrige mit Flachdach. Parkflächen, Zufahrten und Innenhöfe sind eigene, geprüfte Polygone im Grundstück.
- **Einrichtungen gezielt platziert:** Alle 96 Einrichtungsgrundstücke (Universität 4, Krankenhaus 7, Schule 21, Kindergarten 12, Bahnhof 8, Verwaltung 8, Supermärkte, Einkaufszentren, Logistikzentren, Industrieparks) erhalten ein passendes Gebäude (100 %); Universität, Krankenhaus, Schule, Kindergarten, Bahnhof und Verwaltung liegen auf großen Grundstücken mit ausreichender Baufläche.
- **3D-Ansicht:** Der Viewer zeigt die platzierten Gebäude mit Fassadenband, Fensterbändern je Geschoss, Giebeldächern (Einfamilien-/Mehrfamilienhäuser) oder Flachdächern; die Stadtübersicht zeigt sie weiter, die Grundstücksübersicht blendet sie aus. Panel und Diagnose-API zeigen Gebäudekennzahlen und Signatur.
- **Deterministisch je Seed:** Gleicher Seed und gleiche Engine ergeben bitgleiche Gebäude; verschiedene Seeds ergeben andere Gebäudepläne. Stadt, Grundstücke und Altgebäude bleiben unverändert.

Gesamtumfang (Node.js, vier Städte): **1.019 Gebäude** auf 1.019 von 1.045 bebaubaren Grundstücken (97,6 %), **285.195 m² Baufläche**, **905.911 m² Geschossfläche**. 26 bebaubare Grundstücke bleiben unbebaut (Grund „keine passende Form im Baufenster“: sehr schmale oder keilförmige Baufenster); kein Einrichtungsgrundstück ist unbebaut.

**Langfristziel 100.000–250.000 Einwohner:** Das Ziel bleibt bestehen und ist nicht erreicht. Die bisher gemessenen rund 13.000 Einwohner sind ein Ausgangswert (Flächenpotenzial aus dem Baufenster der vier Städte, siehe CityGen 1.1). Die Gebäude dieser Version nutzen die vorhandenen Grundstücke und erhöhen die reale Bebauung, nicht die Stadtgröße; für 100.000–250.000 Einwohner braucht es größere Städte und/oder höhere Dichte. Die Platzierung ist additiv und skaliert mit größeren Städten.

## 2. Ausgangsstand und Leitplanken

- Grundlage: Stadtgenerierung 1.0.0 (Straßen, Blöcke, Altgebäude, Signaturen) und Grundstücksplan 1.1 (Parzellen, Baufenster, Einrichtungen). Beide bleiben unverändert; `city.signature`, `city.parcels`, `city.parcelPlan` und `city.buildings` werden nicht verändert.
- Kein Umbau des Straßennetzes, keine parallele Stadtarchitektur, Legacy-Grid bleibt unverändert auswählbar.
- Nicht geändert: `RuhrCity/src/traffic/drive-model.js` (Fahrzeugphysik), `RuhrCity/RuhrCity.html`, Serverdateien, `RuhrCity/src/city/*`, `RuhrCity/src/parcels/parcel-generator.js`. Die Hash-Sperren in `tests/city-phase2a.test.mjs` bleiben grün.
- Die mehreren Planungsschichten sind getrennte Daten und Geometrien: Grundstück (`parcel.polygon`, `area`), Baufenster (`parcel.envelope`, `maxFootprintArea`), Gebäudehülle (`building.footprint`, `footprintArea`) und Baukörper (`building.parts`, `builtArea`). Der Gebäudeplan enthält keine Parzellengeometrie.

## 3. Gebäudeplan (CityGen 1.2)

### 3.1 Modul, Datenfluss und Exporte

| Bestandteil | Inhalt |
| --- | --- |
| Modul | `RuhrCity/src/buildings/building-generator.js` – rein, deterministisch (Seed-Ableitung `buildings:plan` je Stadt) |
| Anhängen | `attachBuildingPlan(city)` ist idempotent, hängt den Grundstücksplan bei Bedarf an und setzt `city.buildingPlan`, `city.placedBuildings` sowie `city.stats.placedBuildings`, `city.stats.placedBuildingArea`, `city.stats.placedBuildingGfa` und `city.features.buildingTypes`, `city.features.buildingPlanSignature`. Vorhandene Felder bleiben unverändert. |
| Plan | `{ id, version, seed, variant, sourceCitySignature, sourceParcelSignature, frameSettings, buildings, unplaced, stats, signature }` |
| Signatur | FNV-1a über Version, Seed, Grundstückssignatur und Gebäude (`id, parcelId, type, footprint, parts, height, storeys, builtArea`) → `build-XXXXXXXX` |
| Gebäude | `id` (`bldg-<block>-parcel-<n>`), `parcelId`, `blockId`, `zone`, `type`, `category`, `subtype`, optional `facility { type, name, label }`, `name`, `frame { angle, u, v, isFrontage, setback }`, `parts` (Rechtecke mit `x, z, w, d, h`), `footprint` (Polygon), `footprintArea`, `builtArea`, `coverage`, `storeys`, `height`, `storeyHeight`, `gfa`, `roof { type, height, pitch, overhang }`, `shape` (`rect`, `lShape`, `tShape`, `uShape`, `courtyard`, `campus`), `courtyard`/`courtyardArea`, `parking { polygon, area, spaces, placement, ... }`, `driveway { polygon, area, ... }`, `setbacks { front, boundary }`, `openSpaceArea`, `openSpaceShare`, `colors`, `parcelArea`, `maxFootprintArea`, `placement { tier, shrink, ... }` |
| Unplatziert | `unplaced[]` mit `parcelId`, `blockId`, `zone`, `reason` (`keine passende Form im Baufenster`), `facility`, `maxFootprintArea`, `envelopeArea` |
| Kennzahlen | `buildings`, `builtParcels`, `buildableParcels`, `unplacedBuildable`, `facilityParcels`, `facilitiesBuilt`, `unplacedFacilities`, `builtArea`, `gfa`, `builtAreaByType`, `byType`, `byZone`, `byShape`, `byTier`, `publicBuildings`, `withParking`, `parkingSpaces`, `withDriveway`, `withCourtyard`, `courtyardArea`, `gabledRoofs`, `flatRoofs`, `nonRectangular`, `openSpaceArea`, `heightMin/Max/Avg`, `storeysMin/Max` |

### 3.2 Gebäudetypen und Formen

| Typ | Schlüssel | Kategorie | Farbe | Geschosse | Typische Baufläche (m²) |
| --- | --- | --- | --- | --- | --- |
| Einfamilienhaus | `singleFamilyHouse` | residential | `#e7c9a0` | 2 (Giebeldach) | 50–160 |
| Mehrfamilienhaus | `apartmentHouse` | residential | `#d2b08a` | 3–4 (Wohnen), Giebeldach/Flachdach | 110–520 |
| Wohnblock | `apartmentBlock` | residential | `#c2ae96` | 3–4 (Wohnen), 5–8 (Innenstadt) | 200–1.800 |
| Bürogebäude | `officeBuilding` | commercial | `#8fa6bd` | 3–5 (Gewerbe), 5–8 (Innenstadt) | 160–2.200 |
| Geschäft | `shop` | commercial | `#c9b79c` | 1–4 | 110–3.600 (Einkaufszentrum größer) |
| Supermarkt | `supermarket` | retail | `#d8d2c6` | 1 | 320–2.600 |
| Industriehalle | `industrialHall` | industrial | `#9aa7b2` | 1–2 | 380–5.200 |
| Lagerhalle | `warehouse` | logistics | `#b8bcc0` | 1–2 | 520–6.500 |
| Öffentliches Gebäude | `publicBuilding` | public | `#e0d2b8` | 1–6 | 140–4.200 (je Untertyp größer) |

Formarten: `rect` (ein Rechteck), `lShape`, `tShape`, `uShape` (zwei bis drei verbundene Baukörper), `courtyard` (umlaufender Baukörper mit Innenhof ≥ 16 m²), `campus` (mehrere verbundene Baukörper). Die äußere Hülle (`footprint`) ist das einfache Außenpolygon; die Baukörper (`parts`) liegen vollständig darin, überlappen sich nicht und sind im lokalen Raster achsenparallel.

### 3.3 Platzierungsregeln

1. **Zielfläche:** Je Grundstück wird eine bebaute Fläche als zufälliger Anteil (`fill`) von `maxFootprintArea` angestrebt, begrenzt durch Typ-Mindest-/Höchstfläche und Zonenausnutzung. Die Fläche wird über die Hüllformbreite/-tiefe und eine Schrumpfschleife (Faktor 0,86, bis zu 12 Schritte) eingestellt.
2. **Lokales Raster:** Die Straßenfront der Parzelle und die passenden Grundstückskanten liefern Kandidatenrahmen. Gewählt wird der Rahmen mit maximaler Ausnutzung der Baufenster-Bounding-Box (plus 0,14 Bonus für Straßenfront). Das flag `frame.isFrontage` hält fest, ob die Straßenfront gewählt wurde.
3. **Stufen:** `desired` (mit Vorflächenreserve für Parkflächen), `street` (Abstände zu Straße/Grenze, ohne Reservierung), `compact` (Baufenster-Rückfall, seitlich 0,3 m, Fläche mindestens `minBuilt × 0,75`, Mindestmaß ≤ 3,8 m, Mindestbox 3,4 m). Je Stufe: Ankerraster 7×7 im Baufenster, Aspektliste `[0,62, 0,85, 1,2, 1,75, 2,4, 3,4, 4,8, 6,8]`, gültige Form mit bester Flächenfüllung.
4. **Prüfung:** Jede Hülle und jeder Baukörper liegt im Grundstück und im Baufenster; Baukörper liegen in der Hülle; keine inneren Überlappungen der Baukörper; Fläche ≤ `maxFootprintArea` und ≤ Parzellenfläche × Zonenausnutzung; Innenhof ≥ 16 m²; Abstände: Vorgarten ≥ 1,2 m (gewünscht 2,4–5,8 m), seitlich ≥ 0,24 m (gewünscht 1,8–3,8 m) in der kompakten Stufe. Zusätzlich werden Straßen und Kreuzungskreise gegen die Hülle geprüft.
5. **Parkflächen, Zufahrten, Innenhöfe:** Parkflächen (Vorfläche, seitlich oder hinten; Pflicht bei Supermarkt, Hallen, Lager, bevorzugt bei Büro, Geschäft, öffentlich) mit 1 Stellplatz je 12,5 m²; Zufahrt von der Straßenkante (Bordstein) bis zur Parkfläche bzw. zum Gebäude; beides sind eigene Polygone im Grundstück und überlappen weder Gebäude noch einander. Innenhöfe entstehen bei der Form `courtyard` (umlaufender Baukörper).
6. **Typwahl:** Nach Zone und Zufall: Einfamilienhaus (Wohnen am Stadtrand), Mehrfamilienhaus/Wohnblock (Wohnen), Wohnblock/Büro/Geschäft (Innenstadt), Büro/Geschäft/Mehrfamilienhaus/Supermarkt (Gewerbe), Industriehalle/Lager (Industrie), Lager/Industriehalle (Logistik). Einrichtungen erhalten feste Typen (siehe 3.4).

### 3.4 Einrichtungen

| Einrichtung | Gebäudetyp | Untertyp | Mindest-Baufläche (Test) |
| --- | --- | --- | --- |
| Universität | öffentlich | `university` | ≥ 350 m² |
| Krankenhaus | öffentlich | `hospital` | ≥ 350 m² |
| Schule | öffentlich | `school` | ≥ 180 m² |
| Kindergarten | öffentlich | `kindergarten` | ≥ 70 m² |
| Bahnhof | öffentlich | `station` | ≥ 200 m² |
| Verwaltung | öffentlich | `administration` | ≥ 150 m² |
| Supermarkt | Supermarkt | – | ≥ 240 m² |
| Einkaufszentrum (`mall`) | Geschäft | `mall` | ≥ 500 m² |
| Logistikzentrum (`logisticsHub`) | Lagerhalle | – | ≥ 600 m² |
| Industriepark (`industryPark`) | Industriehalle | – | ≥ 250 m² |

Jede Einrichtung übernimmt Name, Typ und Grundstücks-ID aus dem Grundstücksplan (`building.facility`, `building.name`). Alle 96 Einrichtungsgrundstücke sind bebaut (30 / 24 / 20 / 22); die Mindest-Bauflächen werden in allen vier Städten eingehalten.

### 3.5 Trennung Grundstück / Baufenster / Gebäude

- Grundstück: `parcel.polygon`, `parcel.area` (unverändert aus Parcel-Plan 1.1).
- Baufenster: `parcel.envelope`, `parcel.maxFootprintArea` (unverändert).
- Gebäude: `building.footprint` (Hülle) und `building.parts` (Baukörper), `builtArea` = Summe der Baukörperflächen, `footprintArea` = Hüllfläche; es gilt stets `builtArea ≤ footprintArea ≤ envelope.area` und `builtArea ≤ maxFootprintArea`.
- `building.parcelArea` ist ein kopierter Kennwert zur Prüfung, keine Parzellengeometrie; der Plan enthält keine Parzellpolygone.

## 4. Integration in Viewer, Vorschau und API

- `RuhrCity/src/releases/city-release.js`: Version 1.2.0 (`ruhrcity-citygen-1.2.0`, 2026-12-31, Basis 1.0.0 + Parcel-Plan 1.1 + Building-Plan 1.2, Historie 1.0.0 und 1.1.0, Manifest `releases/citygen-v1.2.0.json`).
- `RuhrCity/src/maps/map-manager.js`: `getMapPreview()` und `buildOrganicPreviewFromCity()` hängen `attachBuildingPlan` an; die Vorschau liefert `buildingStats` (Version, Signatur, Gebäude, bebaute/bebaubare Grundstücke, unbebaute, öffentliche Gebäude, Typen, Formen, Baufläche, Geschossfläche, Parken/Zufahrt/Innenhof) und den Hinweis „N Gebäude (CityGen 1.2)“.
- `RuhrCity/src/maps/map-menu-ui.js`: Statistikzeile der Vorschau zeigt zusätzlich Gebäudezahl, bebaute Grundstücke, Wohn-/Nichtwohnanteil und Gebäudeplan-Version/-Signatur; der Vorschauhinweis nennt „N Gebaeude“.
- `RuhrCity/src/traffic/traffic-viewer.js`:
  - `attachBuildingPlan(nextCity)` in `loadCity()`.
  - `buildPlacedBuildingMesh(plan)`: erzeugt ein Mesh `placed-buildings` aus Wänden (Sockelband + Fensterbändern je Geschoss bzw. Lichtband bei Hallen), Giebeldächern für Einfamilien-/Mehrfamilienhäuser und Flachdächern; es ersetzt die sichtbare Gebäudehülle (`world.buildingsMesh`), ohne `city.buildings` zu ändern. Legacy-Stadt ohne Gebäudeplan nutzt weiter das alte Gebäude-Mesh.
  - Sichtbarkeit: `applyParcelVisuals()` blendet `world.buildingsMesh` in der Grundstücksübersicht aus und sonst ein (Stadtübersicht und normale Ansicht zeigen die platzierten Gebäude).
  - Kollision im Fahrmodus: Der Kollisionsindex nutzt die einzelnen Baukörper (`parts`) des Gebäudeplans (Innenhöfe und Durchfahrten bleiben frei); `drive-model.js` bleibt unverändert.
  - Panel: Kartenabschnitt zeigt eine eigene Zeile „Gebäude (CityGen 1.2): N auf X von Y bebaubaren Grundstücken (Z ohne passende Form) · Typen mit Anzahl · Signatur (building-plan-1.2)“; die Grundstücksinfo ergänzt Gebäudezahl und Baufläche.
  - Diagnose-API: neu `getBuildingState()` (Version, Signatur, Anzahl/gerendert, bebaute/bebaubare/unbebaute Grundstücke, Typen, Formen, öffentliche Gebäude, Baufläche, Geschossfläche, Parken/Zufahrt/Innenhof, Stellplätze, Giebeldächer, Nicht-Rechtecke, Mesh-Name, Sichtbarkeit, Gebäude ausgeblendet, Dreiecke); `getMapInfo()` und `window.__RUHR_TRAFFIC__.map` führen `buildingPlan`.
- Unverändert: `RuhrCity.html`, `src/city/*`, `src/parcels/parcel-generator.js`, `drive-model.js`, `map-preview.js`, `traffic-camera.js`, `traffic-sim.html` (genau eine Skriptreferenz), Serverdateien.

## 5. Messwerte (Sollwerte im Manifest)

### 5.1 Vier Städte je Engine (Node.js v24.14.1 / Chrome 159.0.8154.113 Headless SwiftShader)

| Stadt | Engine | Stadtsignatur (unverändert) | Gebäudesignatur | Gebäude / bebaubar | unbebaut | Baufläche | Geschossfläche | Parken / Stellplätze | Zufahrten | Innenhöfe | Giebeldächer | Nicht-Rechtecke |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Standard (20261218) | Node.js | `city-eb0ea0bc` | `build-e178b838` | 189 / 194 | 5 | 74.365,25 m² | 170.261,18 m² | 54 / 1.072 | 100 | 23 | 64 | 85 |
| Standard | Chrome | `city-864fa121` | `build-a9524066` | 201 / 203 | 2 | 76.292,14 m² | 194.141,22 m² | 66 / 1.166 | 108 | 30 | 66 | 102 |
| Ruhr-Metropole (71023) | Node.js | `city-117b5b9e` | `build-43d05ae1` | 266 / 272 | 6 | 58.713,00 m² | 243.983,44 m² | 87 / 772 | 141 | 31 | 37 | 106 |
| Ruhr-Metropole | Chrome | `city-b41b5f5f` | `build-c44ea260` | 270 / 274 | 4 | 58.671,34 m² | 245.824,53 m² | 100 / 811 | 149 | 31 | 44 | 107 |
| Gartenstadt (42017) | Node.js | `city-aeb261f0` | `build-b8217b94` | 85 / 86 | 1 | 33.472,35 m² | 97.927,55 m² | 26 / 427 | 47 | 6 | 20 | 29 |
| Gartenstadt | Chrome | `city-f7d9d015` | `build-29684c3e` | 85 / 88 | 3 | 33.676,91 m² | 99.659,69 m² | 31 / 473 | 48 | 7 | 15 | 30 |
| Industrie- und Hafenstadt (90311) | Node.js | `city-ff322636` | `build-91809920` | 479 / 493 | 14 | 118.644,35 m² | 393.738,74 m² | 131 / 1.461 | 254 | 50 | 133 | 219 |
| Industrie- und Hafenstadt | Chrome | `city-92754430` | `build-1cefcaf2` | 482 / 495 | 13 | 119.158,36 m² | 399.134,27 m² | 125 / 1.380 | 260 | 54 | 146 | 219 |

Die Stadt- und Grundstückswerte sind unverändert wie in 1.0.0 bzw. 1.1.0. Die Gebäudewerte unterscheiden sich zwischen Node.js und Chrome geringfügig (andere Gleitkomma-Ergebnisse der V8-Builds, daher teils andere Grundstücksgrenzen und Gebäudeplatzierungen); beide Messreihen sind getrennt im Manifest geführt. Node-Werte sind per Test gegen Neuerzeugung abgesichert, Chrome-Werte dokumentiert und im Browser-Smoke geprüft.

### 5.2 Gebäudetypen, Formen und Einrichtungen (Node.js, Summe vier Städte)

| Merkmal | Werte |
| --- | --- |
| Typen | Einfamilienhaus 140, Mehrfamilienhaus 195, Wohnblock 198, Bürogebäude 200, Geschäft 149, Supermarkt 22, Industriehalle 26, Lagerhalle 29, Öffentliches Gebäude 60 |
| Formen | Rechteck 586, L 293, T 32, U 90, Innenhof 14, Campus 10 |
| Öffentliche Untertypen | Universität 4, Krankenhaus 7, Schule 21, Kindergarten 12, Bahnhof 8, Verwaltung 8 |
| Höhen / Geschosse | 3,2 m (Gartenstadt/Industrie) bis 30,0 m (Metropole); 1 bis 8 Geschosse |
| Summen | 298 Parkflächen mit 3.732 Stellplätzen, 542 Zufahrten, 110 Innenhöfe, 254 Giebeldächer, 439 Nicht-Rechtecke (43 %) |
| Einrichtungen | 96 von 96 bebaut (100 %), 0 unplatzierte Einrichtungen; 26 von 1.045 bebaubaren Grundstücken unbebaut (2,5 %) |

### 5.3 Seed-Vergleich (Node.js)

| Variante | Seed | Gebäudesignatur | Gebäude / bebaubar | Baufläche |
| --- | --- | --- | --- | --- |
| Gartenstadt | 42017 (Standard) | `build-b8217b94` | 85 / 86 | 33.472 m² |
| Gartenstadt | 11 | `build-d4d80195` | 97 / 103 | 20.156 m² |
| Gartenstadt | 90210 | `build-5714c243` | 55 / 56 | 41.076 m² |
| Standard | 20261218 (Standard) | `build-e178b838` | 189 / 194 | 74.365 m² |
| Standard | 555 | `build-4ec8ff70` | 226 / 229 | 88.071 m² |
| Ruhr-Metropole | 71023 (Standard) | `build-43d05ae1` | 266 / 272 | 58.713 m² |

Der Test erzeugt zusätzlich Gartenstadt mit Seed 11 und 90210 sowie Standard mit Seed 555 und prüft, dass alle sieben Gebäudesignaturen verschieden sind und die Hüllengeometrien sich unterscheiden. Die Tabelle nennt die gemessenen Node-Werte; Standard unterscheidet sich in Seed und Gebäudezahl, Gartenstadt 11/90210 in Fläche und Dichte deutlich. Gleicher Seed, neu erzeugte Stadt ergibt identische Gebäude; erneute Planung auf derselben Stadt ist bitgleich (Hüllen, Baukörper, Kennzahlen).

### 5.4 Geometrieprüfung (alle vier Städte, Node.js)

Geprüft in `tests/building-plan.test.mjs` mit Randabtastung (1,0–2,0 m): Selbstüberschneidungen 0, Baukörper außerhalb Hülle 0, Hülle/Baukörper außerhalb Grundstück 0, außerhalb Baufenster 0, Überlappungen mit Straßen 0, mit Kreuzungskreisen 0, innere Überlappungen der Baukörper eines Gebäudes 0, paarweise Überlappungen aller Gebäude stadtweit 0 (Hüllen und Baukörper), Flächenüberschreitungen `maxFootprintArea`/Zonenausnutzung 0, Flächenabweichungen 0 (Baufläche, Hüllfläche, Innenhof, Parken, Zufahrt, Abstand/Koeffizient), Parkfläche/Zufahrt/Innenhof außerhalb Grundstück 0, Überlappungen von Parken/Zufahrt/Innenhof mit Gebäuden oder untereinander 0, Rahmenabweichungen (Baukörper nicht achsenparallel) 0, Abstandsverletzungen 0, Zonen-/Typfehler 0, fehlende oder falsch typisierte Einrichtungen 0, Gebäude auf nicht bebaubaren Grundstücken 0.

## 6. Tests

### 6.1 Node-Tests (31.12.2026, Node.js v24.14.1)

| Datei | Tests | Ergebnis |
| --- | --- | --- |
| `tests/city-release.test.mjs` (aktualisiert auf 1.2.0) | 10 | 10/10 bestanden |
| `tests/building-plan.test.mjs` (neu) | 5 | 5/5 bestanden |
| `tests/parcel-plan.test.mjs` (unverändert) | 6 | 6/6 bestanden |
| `tests/drive-model.test.mjs` | 4 | bestanden |
| `tests/phase8-integration.test.mjs` | 10 | 10/10 bestanden |
| `tests/city-phase2a.test.mjs` (Hash-Sperren) | – | bestanden |
| `tests/ruhrcity-modules.test.mjs` | – | bestanden |
| `tests/traffic-routing.test.mjs` | – | bestanden |
| `tests/ruhrcity-physics.test.mjs` | – | bestanden |
| **Summe der neun Dateien** | **80** | **80/80 bestanden, 0 Fehler (86,5 s)** |

Inhalt von `tests/building-plan.test.mjs`:
1. **Reinheit/Exporte:** Version, ID, neun Typen mit deutschen Bezeichnungen, sechs öffentliche Untertypen, verbotene Muster (DOM, Three.js, `Math.random`, Netzwerk), nur erlaubte Importe.
2. **Determinismus/Trennung:** Für alle vier Städte: Gebäudesignatur, Quellen-Signaturen, Altgebäude und Grundstücke bytegleich (SHA-256 vor/nach `attachBuildingPlan`), `attachBuildingPlan` idempotent, zweite Planung bitgleich, `city.stats`/`city.features` synchron, Einrichtungen vollständig; gleicher Seed in neu erzeugter Stadt identisch; sieben verschiedene Seeds (vier Standard + drei Zusatz) mit sieben verschiedenen Signaturen; Gebäudeplan ohne Parzellengeometrie.
3. **Geometrie:** alle Prüfungen aus 5.4 für Hülle, Baukörper, Parkflächen, Zufahrten, Innenhöfe, Abstände, Flächen und Einrichtungen.
4. **Vielfalt:** alle neun Typen, alle sechs öffentlichen Untertypen, alle sechs Formarten über die Städte; je Stadt ≥ 6 Typen, ≥ 3 Formen, ≥ 25 % Nicht-Rechtecke; Zonen-/Typ-/Höhenregeln (Einfamilienhaus 2 Geschosse 5,4–7,2 m und 40–165 m², Innenstadt 5–8 Geschosse ≥ 15 m, Hallen 1–2 Geschosse ≥ 6,4 m, Supermarkt 1 Geschoss ≥ 4,5 m); Einrichtungen mit Mindest-Bauflächen; Summen der Kennzahlen; Mindestmengen Parken/Zufahrt/Innenhof/Giebeldächer.
5. **Vorschau/Viewer:** `getMapPreview` mit `buildingStats` passend zum Plan und Hinweis „Gebaeude (CityGen 1.2)“, Legacy ohne `buildingStats`; Viewer-Muster (`attachBuildingPlan`, `buildPlacedBuildingMesh`, `placed-buildings`, `getBuildingState`, Gebäude in Grundstücksübersicht ausgeblendet, Kollision aus Baukörpern, genau eine Skriptreferenz), Menümuster (`preview.buildingStats`).

`tests/city-release.test.mjs` prüft zusätzlich: Version 1.2.0 und Historie 1.0.0/1.1.0, Manifest-Hashes inkl. `src/buildings/building-generator.js`, unveränderte Hashes von Stadtkern, Grundstücksmodul, `drive-model.js`, `RuhrCity.html`, Gebäudeplan-Metadaten (Typen, Formen, Untertypen), Node-/Browser-Sollwerte je Stadt (Stadt + Grundstück + Gebäude), Node-Neuerzeugung mit Gebäudesignatur und Kennzahlen, unveränderte Stadt-/Grundstücks-/Altgebäudedaten, Vorschau-mit-Gebäudekennzahlen, Viewer-Verdrahtung.

### 6.2 Browser-Smoke (`tests/phase8-browser-smoke.mjs`, erweitert)

Ergebnis (31.12.2026, 11:30:07–11:33:07 UTC): **Exit 0, `ok: true`, `errors: []`, 15 Prüfgruppen** (Bericht `docs/reports/phase8-browser-smoke.json`). Neu für CityGen 1.2 geprüft:

- **Startmenü:** Vorschau zeigt Gebäudekennzahlen (Version, Signatur, Gebäudezahl, bebaute/bebaubare Grundstücke, Typen, Parken/Zufahrt/Innenhof); Gebäudehinweis „N Gebaeude“.
- **Viewer:** `getBuildingState()` liefert Version `building-plan-1.2`, Signatur, Anzahl = gerenderte Zahl, Mesh `placed-buildings`, sichtbar, Gebäude nicht ausgeblendet, Dreiecke > 0, ≥ 6 Typen, Universität vorhanden, Parken/Zufahrt vorhanden; `getMapInfo().buildingPlan` passt zur Signatur; `cityVersion` 1.2.0; Panelzeile „Gebäude (CityGen 1.2): …“ mit Signatur und Typen; Grundstücksinfo mit Gebäudezahl und `building-plan-1.2`.
- **Stadtübersicht:** Gebäude bleiben sichtbar; **Grundstücksübersicht:** `getBuildingState().visible === false`, `buildingsHidden === true`, Mesh bleibt `placed-buildings` (Gebäude werden ausgeblendet, nicht gelöscht).
- **Kartenwechsel/Seed-Neustart:** neuer Grundstücks- und Gebäudeplan mit neuer Signatur; Gebäude sichtbar; alle bisherigen Prüfungen (Hauptmenü, Einstellungen, Legacy-Spielstart, Fahrmodus, 500 Fahrzeuge, URL-Parameter `parcelView=1`/`parcels=0`, Übersichtswechsel) bleiben grün.
- **Gemessene Werte im Lauf:** Gartenstadt am Ende `build-29684c3e`, 85 Gebäude, 5.382 Dreiecke, Mesh `placed-buildings` sichtbar; in der Grundstücksübersicht `visible: false`, `buildingsHidden: true`, Mesh weiter `placed-buildings`; 100 Fahrzeuge 3,8 fps (Software-Renderer, 41 Draw-Calls, 730.740 Dreiecke), 500 Fahrzeuge 2,1 fps.

## 7. Visuelle Prüfung (Chrome 159 Headless, SwiftShader, 1400×900)

Screenshots in `docs/reports/phase-citygen-v1.2.0/`, erstellt am 31.12.2026 und in diesem Lauf angesehen:

| Datei | Inhalt |
| --- | --- |
| `01-metropole-gebaeude-ansicht.png` | Ruhr-Metropole, normale 3D-Ansicht mit platzierten Gebäuden, dichtes Stadtbild mit Wohnblöcken, Bürogebäuden, Läden und öffentlichen Gebäuden |
| `01b-metropole-stadtuebersicht-gebaeude.png` | Stadtübersicht Ruhr-Metropole: ganze Stadt von schräg oben, Gebäude sichtbar, Panelzeile „Gebäude (CityGen 1.2): 270 auf 270 von 274 bebaubaren Grundstücken (4 ohne passende Form) …“ |
| `01c-metropole-zoom-gebaeude.png` | Nahansicht: Fassaden mit Fensterbändern, Flachdächer und Hauptgebäude, Grundstücksflächen darunter sichtbar |
| `01d-metropole-grundstuecksuebersicht-ohne-gebaeude.png` | Grundstücksübersicht: Gebäude ausgeblendet, Grundstücksflächen und -grenzen sichtbar |
| `02-gartenstadt-gebaeude-ansicht.png` | Gartenstadt: Einfamilienhäuser mit Giebeldächern, Mehrfamilienhäuser, kleine Blöcke, Flachdach-Gebäude, Panelzeile mit 85 Gebäuden, Signatur `build-29684c3e` |
| `02b-gartenstadt-stadtuebersicht-gebaeude.png` | Gartenstadt-Stadtübersicht mit sichtbaren Gebäuden |
| `02c-gartenstadt-zoom-gebaeude.png` | Gartenstadt-Nahansicht |
| `03-industriehafen-gebaeude-ansicht.png` | Industrie- und Hafenstadt: viele Hallen und Lager, dichte Wohnblöcke, Panelzeile mit 482 Gebäuden |
| `03b-industriehafen-stadtuebersicht-gebaeude.png` | Industrie- und Hafenstadt-Stadtübersicht |
| `03c-industriehafen-zoom-gebaeude.png` | Industrie- und Hafenstadt-Nahansicht |
| `04-standardstadt-gebaeude-ansicht.png` | Organische Stadt (Standard), normale Ansicht |
| `04b-standardstadt-stadtuebersicht-gebaeude.png` | Organische Stadt (Standard), Stadtübersicht mit Gebäuden und Panelzeile (201 Gebäude, `build-a9524066`) |
| `04c-standardstadt-zoom-gebaeude.png` | Organische Stadt (Standard), Nahansicht |
| `10-startmenue-vorschau-gebaeude.png` | Startmenü „Singleplayer · Stadt wählen“ mit Vorschau „Stadtversion 1.2.0 … 332 Grundstuecke · 270 Gebaeude“ |

Beobachtungen: Die platzierten Gebäude erscheinen in allen vier Varianten mit klarer Typ- und Höhenvielfalt (Giebeldachhäuser, Wohnblöcke, Bürotürme, Flachdachhallen, große öffentliche Gebäude). Fensterbänder, Sockelzone und Dachformen sind in der Normalansicht und in der Stadtübersicht sichtbar; die Grundstücksübersicht blendet die Gebäude vollständig aus. Die Panelzeile nennt Anzahl, Typen und Signatur. Die Bedienung erfolgte über die Diagnose-API und die UI im Headless-Browser; die Bildrate im Software-Renderer ist niedrig (kein Maßstab für echte Hardware).

## 8. Versionierung, Manifest und Release

- **Stadtversion 1.2.0:** `ruhrcity-citygen-1.2.0`, Datum 2026-12-31, Basis „CityGen 1.0.0 (Phase 2C-3 WP2-2G-7H, G1 Variante A) + organische Grundstuecks- und Bauflaechengenerierung (Parcel-Plan 1.1) + organische Gebaeudeplatzierung und Stadtbebauung (Building-Plan 1.2)“. Die Vorgängerversionen 1.0.0 und 1.1.0 bleiben als Manifeste und in `CITY_GENERATION_HISTORY` erhalten.
- **Manifest `RuhrCity/releases/citygen-v1.2.0.json`:** Schema `ruhrcity.citygen.release/1`; Dateigruppen `generator` (Stadtkern und Grundstücksmodul unverändert + neu `src/buildings/building-generator.js`) und `integration` (Release-Modul, Map-Manager, Map-Menü, Map-Preview, Drive-Modell, Viewer, Kamera, `traffic-sim.html`) mit SHA-256 und Größe; `cityVersion.buildingPlan`; neuer Abschnitt `buildingPlan` mit Typen, öffentlichen Untertypen, Formen, Einrichtungszuordnung, Zonenregeln, Spezifikationen und Grenzen; vier Städte mit Node- und Browser-Sollwerten (Stadt 1.0.0 + Grundstücksplan 1.1 + Gebäudeplan 1.2); Prüfhinweise.
- **Release-Beschreibung:** `RuhrCity/releases/README.md` um Version 1.2.0 ergänzt (1.1.0 und 1.0.0 als Historie).

## 9. Veröffentlichung und Nachweise

Veröffentlicht am 31.12.2026 über den bestehenden GitHub-Workflow „RuhrCity hochladen“ (`.github/workflows/sync.yml`, `workflow_dispatch`) im Repository `DerSchmongole/ruhrcity`.

- **Archiv:** 217 Dateien, 78.985.682 Bytes (ZIP), SHA-256 `fce3ff99e0d50924da31672fcaa3e171a738e109f7bcea4d6224380766ade433`; kurzzeitig über einen Cloudflare-Quick-Tunnel bereitgestellt (Tunnel-URL nicht dauerhaft). Enthalten: Projektdateien gemäß Repository-Bestand `projekt/` plus neue Dateien dieser Version (`RuhrCity/src/buildings/building-generator.js`, `RuhrCity/releases/citygen-v1.2.0.json`, `tests/building-plan.test.mjs`, Bericht und 14 Screenshots); ausgeschlossen: `RuhrCity/src/houses`, `tests/fixtures`, `.github`. `README.md` im Archiv war der um CityGen 1.2 ergänzte Stand.
- **Workflow-Lauf:** Lauf **#31** (ID `52957396420`), gestartet 11:35:28 UTC, Download 11:35:43–11:37:35 UTC, Schritt „Projektvollstaendigkeit und Website pruefen“ 11:37:35–11:37:36 UTC, Schritt „Projekt und Website uebernehmen“ 11:37:36–11:37:39 UTC, Job `163961645498` Erfolg 11:37:40 UTC, Lauf Erfolg 11:37:41 UTC; alle Schritte `success`.
- **Inhalts-Commit:** `3a02a41ef26e33333e1ae58fc4c6d4326c737714` (31.12.2026 11:37:37 UTC), Nachricht „CityGen 1.2: Organische Gebaeudeplatzierung und Stadtbebauung (Building-Plan 1.2)“.
- **GitHub Pages:** Build-Lauf **#37** (`pages build and deployment`) für `3a02a41ef26e`, Erfolg 11:38:34 UTC.
- **Live-Prüfung (GitHub Pages, 11:38–11:39 UTC):** HTTP 200 und identische SHA-256 gegenüber der lokalen Fassung für: Manifest (`projekt/RuhrCity/releases/citygen-v1.2.0.json`, `fb8a8612f976…`), Generator (`projekt/RuhrCity/src/buildings/building-generator.js`, `596c5ac93214…`), Viewer (`projekt/RuhrCity/src/traffic/traffic-viewer.js`, `6110b23899b5…`), `projekt/RuhrCity/src/city/city-generator.js` (`2cd739cfb0ad…`, unverändert), `traffic-sim.html` in beiden Kopien (`bcdbaeb05328…`), Bericht (`930a7a8f8771…`), Screenshot `01-metropole-gebaeude-ansicht.png` (`43819c1a3c8c…`), `PROJECT_DOCUMENTATION.md` in beiden Kopien (`d956cba311aa…`).
- **Website:** https://derschmongole.github.io/ruhrcity/ · **Manifest:** https://derschmongole.github.io/ruhrcity/projekt/RuhrCity/releases/citygen-v1.2.0.json
- **README:** Root-`README.md` um Abschnitt „CityGen 1.2 – Organische Gebäudeplatzierung und Stadtbebauung (31.12.2026)“ ergänzt; Commit `779f726668bbe5eafea3262c4dc4b57667796c90` (11:39:48 UTC).
- **Release:** Tag `citygen-v1.2.0`, Name „CityGen 1.2.0 – Organische Gebäudeplatzierung und Stadtbebauung“, ID `505287602`, veröffentlicht 31.12.2026 11:40:01 UTC: https://github.com/DerSchmongole/ruhrcity/releases/tag/citygen-v1.2.0. Das Release enthält kein Asset `ruhrcity.zip` (Größenlimit); der Release-Trigger des Upload-Workflows kann daher keinen Upload ausführen. Die Veröffentlichung erfolgte über Lauf #31 und GitHub Pages.
- **Nachträgliche Dokumentation:** Die endgültige Fassung von Bericht, `PROJECT_DOCUMENTATION.md` und README wird über denselben Workflow („RuhrCity hochladen“) in `main` und `projekt/` veröffentlicht; der abschließende Commit-SHA wird im Abschlussbericht genannt.

## 10. Hinweise und Einschränkungen

- **Unbebaute bebaubare Grundstücke:** 26 von 1.045 bebaubaren Grundstücken (2,5 %) erhalten kein Gebäude (Standard 5, Metropole 6, Gartenstadt 1, Industrie- und Hafenstadt 14); in Chrome 22 (Standard 2, Metropole 4, Gartenstadt 3, Industrie 13). Ursache sind sehr schmale oder keilförmige Baufenster, in denen keine der sechs Formen mit Mindestgröße und Abständen gültig passt (`unplaced` mit Grund). Sie bleiben als Freiraum erhalten; kein Einrichtungsgrundstück ist betroffen.
- **Lange, schmale Restparzellen:** In seltenen Fällen sehr großer Grundstücke (z. B. Einfamilienhausgebiet mit mehreren tausend m²) steht ein Gebäude mit typischer Größe (bis 160 m²) auf einem großen Grundstück; der Freiraumanteil ist dort hoch (> 95 %). Das entspricht der Zonen-/Typvorgabe, wirkt aber auf großen Parzellen dünn bebaut.
- **Flachdächer und Fassaden:** Die 3D-Darstellung ist eine vereinfachte Massing-Darstellung mit Farbbändern und Fensterstreifen, keine fotorealistische Architektur; L-/T-/U-/Innenhof-/Campus-Formen sind aus rechteckigen Baukörpern zusammengesetzt.
- **Kollision:** Im Fahrmodus kollidieren Fahrzeuge mit den Baukörpern (`parts`), nicht mit der gesamten Hülle; Innenhöfe und Durchfahrten sind befahrbar. Die Fahrzeugphysik (`drive-model.js`) ist unverändert.
- **Langfristziel 100.000–250.000 Einwohner:** Nicht erreicht; die vier Städte bleiben bei rund 13.000 Einwohnern Flächenpotenzial. Die Gebäude dieser Version bebauen die vorhandenen Grundstücke und ändern die Stadtgröße nicht.
- **Engine-Unterschiede:** Gebäude- und Grundstückssignaturen sind je JavaScript-Engine deterministisch, aber nicht zwischen Node.js und Chrome identisch. Das Manifest führt beide Messreihen getrennt; die Node-Werte sind per Test abgesichert, die Chrome-Werte dokumentiert und im Browser-Smoke geprüft.
- **Legacy-Grid:** Unverändert auswählbar und ohne Grundstücks-/Gebäudeplan (`getMapPreview({ kind: 'legacy' })` liefert weder `parcelStats` noch `buildingStats`).
- **Kein Audit:** In diesem Schritt wurde kein unabhängiger Audit durchgeführt; die Prüfung erfolgte über Node-Tests, Browser-Smoke, Geometrieprüfung und visuelle Kontrolle.
