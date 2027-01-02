# RuhrCity – Stadtgenerierung (versionierte Stadtversionen)

Hier liegen die versionierten, pruefbaren Beschreibungen der organisch generierten Staedte von RuhrCity.

| Version | Release-ID | Datum | Manifest | Basis |
| --- | --- | --- | --- | --- |
| 1.2.1 | `ruhrcity-citygen-1.2.1` | 2026-12-31 | [`citygen-v1.2.1.json`](citygen-v1.2.1.json) | CityGen 1.0.0 + Parcel-Plan 1.2 + Stadtmorphologie und Gebaeudeproportionen (Building-Plan 1.2.2, Morphologie 1.2.1) |
| 1.2.0 | `ruhrcity-citygen-1.2.0` | 2026-12-31 | [`citygen-v1.2.0.json`](citygen-v1.2.0.json) | CityGen 1.0.0 + Parcel-Plan 1.1 + organische Gebaeudeplatzierung und Stadtbebauung (Building-Plan 1.2) |
| 1.1.0 | `ruhrcity-citygen-1.1.0` | 2026-12-30 | [`citygen-v1.1.0.json`](citygen-v1.1.0.json) | CityGen 1.0.0 + organische Grundstuecks- und Bauflaechengenerierung (Parcel-Plan 1.1) |
| 1.0.0 | `ruhrcity-citygen-1.0.0` | 2026-12-30 | [`citygen-v1.0.0.json`](citygen-v1.0.0.json) | Phase 2C-3 WP2-2G-7H (G1 Variante A) |

Die jeweils aktuelle Version (1.2.1) steht in `RuhrCity/src/releases/city-release.js` (`CITY_GENERATION_ID`, `CITY_GENERATION_VERSION`,
`CITY_GENERATION_RELEASED_AT`, `CITY_GENERATION_BASE`, `CITY_RELEASE_MANIFEST`); aeltere Manifeste bleiben als Historie erhalten
(`CITY_GENERATION_HISTORY`).

## Was ist in Version 1.2.1 neu?

- **Nachtrag 01.01.2027 – Building-Plan 1.2.2 (Gebaeudegrundrisse, Schlussrunde; Stadtversion bleibt 1.2.1):** Reines Modul `RuhrCity/src/buildings/complex-fit.js` (18 Layouts, Caps, komplexe Suche, Adaptive-Suche). `building-generator.js`: gedrehte Rahmen, mehrteilige Komplexe, Ladezonen/Dienstbaender, adaptive Raster mit Eckenpruefung, Grenztoleranz 0,012 m, Park-Fallback. **Schlussrunde:** Zeilen zuerst als geschlossenes Rechteck (L nur Rueckfall), zu flache Eck-Baufenster (< 11 m) werden regelmaessige Kerngebaeude; Gewerbe-Rueckfallgrundstuecke (`standardLot`) nutzen erweitertes Seitenverhaeltnis (bis 16) mit unveraenderten alten Limits; Einrichtungs-Hallen-Faktor 0,50 (Hub 0,60) statt global 0,90; Adaptive-Suche nach `complex-fit.js` verschoben. **Endstand Node (Standard/Metropole/Gartenstadt/Hub):** 229/233, 326/330, 100/100, 583/594 bebaute/bebaubare Grundstuecke (19 unbebaut); Bauflaeche 137.280,84/95.588,47/60.215,26/163.820,59 m² (Summe 456.905,16); Geschossflaeche 308.431,43/371.233,35/151.530,30/525.241,81 m²; reguläre Hallen >= 60 % 0,931/–/1,000/1,000; Einrichtungen 0,578/0,637/0,566/0,569; funktionale Freiflaeche 0,691/–/0,678/0,711 (100 % >= 55 %); Gewerbe 0,727/0,974/0,905/0,901; 2.4 A Zeilendeckung 0,625–0,627/0,740–0,742/0,601–0,603/0,679–0,681 (Metropole und Hub erfuellt, Standard/Gartenstadt offen); Zeilentiefe 11,17/13,37/11,17/12,27 m. **Chrome:** alle 2.5-E-Ziele erfuellt (Einrichtungen 0,577/0,628/0,573/0,552; Hallen 0,909/–/1,000/1,000; Gewerbe 0,745/0,896/0,722/0,893), Zeilentiefe ueberall in den Baendern; offen nur 2.4 A Standard/Gartenstadt. **Tests:** 89 Node-Tests, 88 bestanden, 0 Fehler, 1 Todo (279,9 s); Browser-Smoke `ok: true`, `errors: []`, 15 Gruppen; 17 Screenshots neu erzeugt und gesichtet. Manifest `citygen-v1.2.1.json` final (Node + Chrome). Bericht: `docs/reports/phase-citygen-v1.2.1-gebaeudegrundrisse.md`.

- **Stadtmorphologie und Gebaeudeproportionen:** Neues reines Profilmodul `src/morphology/profiles.js` (`morphology-1.2.1`) mit Reihenprofilen, Kern-Gewerbegrenze und Variantenwerten. Grundstuecksplan `parcel-plan-1.2`: Kernbloecke (`downtownCore` und zentrale `commercial`-Bloecke mit `t <= 0,4`) werden in Reihenparzellen (`coreRow`) entlang der Strassenfronten geschnitten (Streifen ab 10 m in mindestens 2 Parzellen), mit Blockhoefen (`courtyards`), 4-8 % Platzparzellen (`corePlaza`) und wenigen freistehenden Kernparzellen (`coreStandalone`, <= 10 %, nur an Zeilenenden von Zeilen mit >= 3 Parzellen); Aussenwohnen wieder in Groessenklassen, Industrie/Logistik in groessere Zusammenhaenge (IndustryHub: Industrie-Restparzellen unter 2.500 m² werden Blockhoefe), Gewerbe mit eigenen `commercialLot`-Profilen. Stadt, Strassen, Bloecke und Stadtsignaturen bleiben 1.0.0.
- **Geometriefix:** `splitPolygonByLine` prueft streng (Flaechentoleranz 0,2 %, Disjunktheit, volle Enthaltenheit); `stripFullDepthRect` sucht Rechtecke aus Knick-/Schnittpunkten mit voller Enthaltenheitspruefung. Die 19 Parzellenueberlappungen in der Metropole sind behoben, 0 Ueberlappungen in allen vier Staedten; 0 Residual-Splitter-Überreste ausserhalb der offenen Liste (7.411,58 m² / 820 Zellen). Yard-, Park- und Zufahrtsflaechen werden gegen Gebaeude und Grundstuecksgrenze geprueft.
- **Gebaeudeplan 1.2.1:** Reihenhaeuser im Kern (`rowHouse`, `townhouse`, `urbanBlock`, `rowShop`, `office`) mit voller Breite bis zur Parteiwand, gemeinsamer Frontlinie und Tiefe, `row.partyWalls` ohne Fenster/Tueren; deterministisches Kontingent niedriger Kerngebaeude (<= 3 Geschosse); neue Untertypen `compactHouse`, `house`, `townhouse`, `villa`, `urbanBlock`, `rowShop`; Villen mit Garage, Terrasse, Balkonen und Walmdach; groessere Hallen (Fuellung 0,93-0,98, wirksame Untergrenze 60 % Baufenster) mit funktionalen Yard-Teilen (Lager, Ladezone, Rangieren, Pflicht ab 2.500 m²); Einrichtungen streben 64-72 % des Baufensters an und werden getrennt von regulaeren Hallen ausgewertet; Parken nur mit freier Zufahrt, keine Auto-Parkpflicht fuer `coreRow`. Einrichtungen 96/96.
- **Kennzahlen Node.js (Standard / Metropole / Gartenstadt / Industrie- und Hafenstadt), Baseline 1.2.1 vor Building-Plan 1.2.2 (aktuelle Werte im Nachtrag oben):** 230/233, 326/330, 100/100, 583/594 bebaute/bebaubare Grundstuecke (18 unbebaut, 1,4 %); Bauflaeche 132.618,82 / 87.133,89 / 59.222,26 / 162.840,57 m² (Summe 441.815,54 m²); Geschossflaeche 281.620,63 / 343.524,97 / 147.876,78 / 507.638,38 m² (Summe 1.280.660,76 m²); 395 Reihenhaeuser, 46 Villen, 55 mit Yard, 34 Garagen, 27 Terrassen, 36 Balkone, 362 Giebel-, 99 Walm-, 778 Flachdaecher; 40 Parkflaechen/722 Stellplaetze, 285 Zufahrten, 52 Innenhoefe; Signaturen `parcel-2c6b4bd6`/`parcel-cbbe0340`/`parcel-8345742b`/`parcel-e8d6d859` und `build-fcb2a53c`/`build-9f5d3a1e`/`build-c9b90c4a`/`build-a5c4571e`. Kernwerte: Deckung 0,622/0,724/0,602/0,666; Reihenanteil ohne Einzelzeilen 0,929/0,958/0,973/0,944; freistehend 0,071/0,042/0,027/0,061; Geschosse 4,214/6,175/3,703/5,076; Niedriganteil 14,3/11,4/24,3/9,6 %; 8-Geschosser nur Metropole 24,7 %; Zeilentiefe 11,17/13,37/11,17/12,27 m, Front 0,41 m. **Alle Kernziele 2.5 B sind in Node.js und Chrome erfuellt; 2.5 A, C, D und F sind erfuellt.** Offen laut Planwortlaut (Baseline 1.2.1; mit Building-Plan 1.2.2 sind Hallenquote, Einrichtungsausnutzung und Gewerbe erfüllt, offen bleibt nur 2.4 A Zeilendeckung in Standard/Gartenstadt): 2.4-A-Zeilendeckung (0,625/0,574/0,601/0,526; widerspricht dem 2.5-B-Deckungsband), 2.5-E-Hallenquote >= 60 % Baufenster (0,448/–/0,250/0,143), mittlere Einrichtungs-Baufensterausnutzung (0,479/0,516/0,528/0,481; Ziel 0,55) und in Node die Gewerbe-Baufensterquote (Standard 0,659; Ziel 0,70); in Chrome zusaetzlich Zeilentiefe Standard 8,40 m und Zeilendeckung mit Minimum unter 0,65 in allen vier Staedten (0,604–0,627/0,579–0,742/0,601–0,603/0,521–0,681) unter 2.4 A. Ursachen (geometrische Obergrenzen organischer Parzellen und achsenparalleler Baukoerper), Ist-Werte und die uebrigen offenen Punkte (u. a. funktionale Freiflaeche je Gebaeude, Klasse > 6.000 m² regulaer n = 2, Metropole 0 regulaere Hallen) stehen im Bericht `docs/reports/phase-citygen-v1.2.1-stadtmorphologie.md` und im Todo-Test.
- **3D-Ansicht:** Walmdaecher, Garagen, Terrassen, Balkone und Yard-/Park-/Zufahrtsplatten ergaenzt; Parteiwaende ohne Fenster/Tueren; Panelzeile `Gebaeude (CityGen 1.2.1): ...` mit Reihen, Villen, Yard und Walmdaechern; Startmenue-Vorschau mit Gebaeudekennzahlen. `RuhrCity.html`, `src/city/*`, `drive-model.js`, `map-preview.js`, `traffic-camera.js`, `traffic-sim.html`, `server.mjs`, `site/*` und die historischen Manifeste bleiben unveraendert.
- **Tests (Baseline 1.2.1; Schlussrunde 1.2.2: 89 Node-Tests, 88 bestanden, 1 Todo, 0 Fehler, 279,9 s):** `tests/city-morphology.test.mjs` 8 Tests (7 gruen + 1 Todo fuer 2.4 A Standard/Gartenstadt), `tests/parcel-plan.test.mjs` 6/6, `tests/building-plan.test.mjs` 6/6, `tests/city-release.test.mjs` 10/10, bestehende Suite 59/59; Browser-Smoke `ok: true`, `errors: []`, 15 Gruppen; 17 Screenshots in `docs/reports/phase-citygen-v1.2.1/`. Details: `docs/reports/phase-citygen-v1.2.1-gebaeudegrundrisse.md`.
- **Manifest:** `citygen-v1.2.1.json` mit SHA-256-Pruefsummen, Schutz-Hashes gegenueber 1.2.0, Node- und Chrome-Sollwerten (Stadt, Parzelle, Gebaeude, Morphologie), Plan-Metadaten (Building-Plan 1.2.2 inkl. Layouts, Funktionsobergrenzen, Ladezonenregel), Morphologie-Zielwerten und `morphology.targets.knownUnmetTargets` (Stand nach Gebaeuderunde 1.2.2: nur 2.4 A Zeilendeckung Standard/Gartenstadt). Veroeffentlicht am 02.01.2027 auf `main`: Workflow-Commit `0e2f91eb4f0e1aad26dc98e834cff30a6b615e63`, Root-README `ae2efed8ea0c6aad2946a5733a61fc8a52c026ec`, Basis `e259b603fe8f7254e230f1de5cfe817cc23dc55a`; Nachweise im Bericht `docs/reports/phase-citygen-v1.2.1-gebaeudegrundrisse.md` Abschnitt 10/12. Root-`README.md` fasst Stand, offene Ziele und Pruefkommandos zusammen.

## Was ist in Version 1.2.0 neu? (Historie)

- **Organische Gebaeudeplatzierung** als additive Planungsschicht (`src/buildings/building-generator.js`, `building-plan-1.2`): Jedes bebaubare Grundstueck erhaelt hoechstens ein Gebaeude. Baukoerper (`parts`) und aeussere Huelle (`footprint`) liegen vollstaendig im Grundstueck und Baufenster und ueberlappen weder Strassen noch Nachbargrundstuecke noch andere Gebaeude. Grundstuecksflaeche, Baufenster und Gebaeudeflaeche bleiben getrennte Daten und Geometrien; Stadt (1.0.0) und Grundstuecksplan (1.1) bleiben unveraendert.
- **Neun Gebaeudetypen:** Einfamilienhaus, Mehrfamilienhaus, Wohnblock, Buerogebaeude, Geschaeft, Supermarkt, Industriehalle, Lagerhalle, oeffentliches Gebaeude (Untertypen Universitaet, Krankenhaus, Schule, Kindergarten, Bahnhof, Verwaltung). **Sechs Formarten:** Rechteck, L, T, U, Innenhof, Campus; 43 % der Gebaeude sind keine reinen Rechtecke.
- **Zonenpassung und Orientierung:** Groessen, Geschosse, Hoehen und Dichten folgen der Zone (2 Geschosse Einfamilienhaus bis 8 Geschosse Innenstadt, bis 30 m); das lokale Gebaeuderaster folgt Strasse und Grundstuecksgrenze. Vor-, Seiten- und Hinterabstaende, Vorgaerten, Parkflaechen (298 Gebaeude, 3.732 Stellplaetze), Zufahrten (542) und Innenhoefe (110) werden geprueft.
- **Einrichtungen:** Alle 96 Einrichtungsgrundstuecke sind bebaut (Universitaet 4, Krankenhaus 7, Schule 21, Kindergarten 12, Bahnhof 8, Verwaltung 8, Supermaerkte, Einkaufszentren, Logistikzentren, Industrieparks); die sechs oeffentlichen Einrichtungsarten erhalten grosse Grundstuecke und ausreichend grosse Gebaeude.
- **Kennzahlen (Node.js, vier Staedte):** 1.019 Gebaeude auf 1.019 von 1.045 bebaubaren Grundstuecken (97,6 %); 26 schmale/keilfoermige Baufenster bleiben unbebaut. 285.195 m² Bauflaeche, 905.911 m² Geschossflaeche.
- **3D-Ansicht:** Der Viewer zeigt die platzierten Gebaeude mit Sockel-, Fenster- und Dachdarstellung (Giebeldach bei Einfamilien-/Mehrfamilienhaeusern, sonst Flachdach); die Stadtuebersicht zeigt sie weiter, die Grundstuecksuebersicht blendet sie aus. Das Panel nennt Gebaeudezahl, Typen und Signatur (`Gebäude (CityGen 1.2): ...`); der Fahrmodus kollidiert mit den einzelnen Baukoerpern (`drive-model.js` unveraendert). Das Startmenue zeigt Gebaeudekennzahlen in der Vorschau.
- **Determinismus:** Gleicher Seed und gleiche Engine ergeben bitgleiche Gebaeude; sieben gepruefte Seeds liefern sieben verschiedene Signaturen.

## Was ist in Version 1.1.0 neu?

- **Organische Grundstuecke (Parzellen)** als additive Planungsschicht (`src/parcels/parcel-generator.js`, `parcel-plan-1.1`):
  Jeder bebaubare Block wird in unregelmaessige, unterschiedlich grosse Grundstuecke geteilt. Die Grenzen folgen den Block- und
  Strassenkanten (Innen-Offset um Gehwegrand und Strassenabstand, Kreuzigungsradien werden beschnitten); es gibt kein
  kuenstliches Rechteckraster. Jedes Grundstueck behaelt eine direkte Strassenfront mit Zufahrt (Anschlusspunkt auf der Grenze,
  Bordsteinkante am Fahrbahnrand).
- **Flaechenarten**: dichte Innenstadt, Wohnviertel, Einfamilienhausgebiete (am Stadtrand bzw. in der Gartenstadt), Gewerbe,
  Industrie, Hafen/Logistik, Parks, Gruenflaechen, Stadtplaetze, technische Infrastruktur, Gemeinbedarf, grosser Einzelhandel
  und Verkehrsflaechen (Bahnhof). Die 13 Arten sind in `PARCEL_KINDS` definiert (Label, Gebietsname, Farbe).
- **Grossstadt-Einrichtungen** werden vor der regulaeren Aufteilung gezielt auf geeigneten Bloecken reserviert (ein Block =
  genau ein reserviertes Grundstueck): Universitaet, Krankenhaeuser, Schulen und Kindergaerten je Wohnviertel (Schulen
  zusaetzlich je Geschaeftsviertel), Hauptbahnhof und Bezirksbahnhof, Supermaerkte je Wohn-/Geschaeftsviertel, Einkaufszentrum,
  Rathaus und Bezirksverwaltung, Logistikzentren und Industrieparks. Die Auswahl nutzt Lage, Groesse, Viertelbezug und
  Strassenanbindung; jeder Eintrag traegt eine Eignungsbegruendung (`facilities[].reason`).
- **Strikte Trennung Grundstueck / Gebaeude**: Die Parzelle ist die Grundstuecksflaeche (Gebaeude, Zufahrten, Parken, Wege).
  Davon unabhaengig ist das Baufenster (`parcel.envelope`, Innenabstand 1,5 m, Fallback bei sehr unregelmaessigen Parzellen)
  und daraus `maxFootprintArea` sowie `estimatedGfa` (Kapazitaet, z. B. `estimatedResidents`, `estimatedJobs`). Die
  Stadtgenerierung 1.0.0 (Strassen, Bloecke, Gebaeude, Kennzahlen, Stadtsignaturen) bleibt unveraendert.
- **Deterministisch je Seed**: gleicher Seed ergibt dieselben Parzellen, Einrichtungen und dieselbe Grundstueckssignatur
  (`parcel-XXXXXXXX`); verschiedene Seeds ergeben andere Aufteilungen. Die Signatur ist wie die Stadtsignatur je
  JavaScript-Engine getrennt aufgefuehrt (Node.js und Chrome).
- **3D-Ansicht** (`traffic-sim.html`): Grundstuecksflaechen und -grenzen sind direkt sichtbar; Umschalter **Grundstuecke
  anzeigen** (`parcels=0` blendet aus) und Button **Grundstuecksuebersicht** (`parcelView=1`: ganze Stadt steil von oben,
  Gebaeude ausgeblendet, kraeftige Flaechen und Grenzen, Baufenster und Einrichtungsnamen sichtbar, Legende und
  Einrichtungsliste im Panel). Die **Stadtuebersicht** bleibt als normale Gesamtansicht mit Gebaeuden erhalten.
- **Startmenue**: Die 2D-Vorschau zeigt zusaetzlich Grundstueckskennzahlen (Anzahl, Bloecke mit Grundstuecken, reservierte
  Einrichtungsgrundstuecke, Grundstuecksplan-Version und -Signatur).

## Was ist in Version 1.0.0 enthalten? (Historie)

- Vier benannte, deterministisch erzeugte Staedte aus demselben Generator:
  `standard` (Organische Stadt, Seed 20261218), `metropolis` (Ruhr-Metropole, Seed 71023),
  `gardenCity` (Gartenstadt, Seed 42017) und `industryHub` (Industrie- und Hafenstadt, Seed 90311).
- Anzeige und Auswahl im Startmenue (`RuhrCity.html`) mit 2D-Vorschau aus demselben Generator wie die 3D-Ansicht.
- 3D-Stadtansicht (`traffic-sim.html`) mit Strassen, Gebaeuden, Ampeln, Parkhaeusern, Ebenen, Live-Verkehr,
  dem Button **Stadtuebersicht** (ganze Stadt von schraeg oben) und dem spielbaren Fahrmodus **Selbst fahren**
  (eigenes Fahrzeug, W/A/S/D, Leertaste Handbremse, R zuruecksetzen, Esc beenden; `play=1`).
- Startbildschirm in drei Schritten: Hauptmenue (Singleplayer / Multiplayer / Einstellungen) -> Stadt waehlen ->
  Spiel starten. Die organische Stadt ist beim frischen Start vorgewaehlt und startet direkt im Fahrmodus.
- Die bisherige **Legacy-Grid-Stadt** bleibt im Startmenue auswaehlbar und unveraendert; Multiplayer bleibt dem
  Legacy-Grid vorbehalten.

## Nachvollziehbarkeit

- `RuhrCity/src/releases/city-release.js` enthaelt die Versionskonstanten
  (`CITY_GENERATION_ID`, `CITY_GENERATION_VERSION`, `CITY_GENERATION_RELEASED_AT`,
  `CITY_GENERATION_BASE`, `CITY_RELEASE_MANIFEST`, `CITY_GENERATION_HISTORY`) und die Liste der vier Staedte.
- Das Manifest `citygen-v1.2.1.json` fuehrt zusaetzlich `src/morphology/profiles.js`, den Abschnitt `morphology` (Variantenprofile, Kern-Gewerbegrenze, Zielwerte 2.5 A-F), erweiterte `parcelPlan`-/`buildingPlan`-Metadaten (u. a. `subtypeSpecs.rowShop`, Untertypen, Formen, Zonenregeln) sowie je Stadt und Engine die Sollwerte fuer Stadt, Grundstuecke, Gebaeude und Morphologie; Schutz-Hashes gegenueber 1.2.0 belegen die unveraenderten geschuetzten Dateien (`drive-model.js`, `map-preview.js`, `traffic-camera.js`, `traffic-sim.html`, `server.mjs`, `site/*`, historische Manifeste); die Manifeste 1.2.0, 1.1.0 und 1.0.0 bleiben erhalten.
- Das Manifest `citygen-v1.2.0.json` (Historie) fuehrt `src/buildings/building-generator.js`, den Abschnitt `buildingPlan` (Typen, Formen, Einrichtungszuordnung, Zonenregeln, Spezifikationen) und je Stadt und Engine die Gebaeude-Sollwerte (Signatur, Gebaeude, bebaute/bebaubare/unbebaute Grundstuecke, Bau-/Geschossflaeche, Parken, Zufahrten, Innenhoefe, Typen, Formen, Einrichtungen).
- Das Manifest `citygen-v1.1.0.json` fuehrt SHA-256-Pruefsummen der Generator- und Integrationsdateien (Stadtkern
  unveraendert ggue. 1.0.0, neu `src/parcels/parcel-generator.js`), die Parameter des Grundstuecksplans (Flaechenarten,
  Einrichtungstypen, Zonen, Einstellungen) sowie Sollwerte je Stadt und Engine auf: Stadtsignatur und Stadtkennzahlen
  (unveraendert wie 1.0.0) plus Grundstueckssignatur, Parzellen, Bloecke mit Grundstuecken, reservierte Einrichtungen,
  Grundstuecks- und Baufensterflaeche, Einwohner-/Arbeitsplatzpotenzial, Flaechenarten- und Einrichtungszaehlung.
- Die Sollwerte sind je JavaScript-Engine getrennt angegeben (Node.js und Chrome), weil der Generator zwar je Engine
  deterministisch ist, verschiedene V8-Builds aber minimal abweichende Gleitkomma-Ergebnisse liefern koennen.
- `tests/city-release.test.mjs` prueft Version, Manifest-Hashes, Sollwerte (Stadt und Grundstuecke), die
  Variantendurchreichung in der Vorschau, die unveraenderte Legacy-Auswahl und die Stadtuebersicht der Kamera.
- `tests/city-morphology.test.mjs` prueft die verbindlichen Morphologie-Zielwerte 2.5 A-F (Integritaet, Kernbereich, Aussenwohnen, Variantencharakter, Industrie/Logistik/Gewerbe/Einrichtungen mit getrennter regulaerer und Einrichtungs-Hallenquote, Vielfalt) fuer alle vier Staedte.
- `tests/building-plan.test.mjs` prueft Determinismus ueber mehrere Seeds, Geometrie (keine Ueberlappung mit Strassen, Grundstuecken oder Gebaeuden, Baukoerper in Huelle, Huelle im Grundstueck/Baufenster, Flaechenbudget, Parken/Zufahrt/Innenhof), Typen-/Zonenvielfalt, zulaessige Kernreihen-Untertypen, Einrichtungen, Vorschau und Viewer-Einbindung.
- `tests/parcel-plan.test.mjs` prueft Determinismus ueber mehrere Seeds, geometrische Gueltigkeit (keine
  Selbstueberschneidung, keine Ueberlappung mit Strassen, Kreuzungen oder anderen Parzellen, Blockgrenzen,
  Flaechenerhaltung), Strassenzugang, die strikte Trennung von Parzelle und Baufenster, Flaechenarten- und
  Einrichtungsabdeckung, die Kamera-Grundstuecksuebersicht und die Viewer-Einbindung.
- `tests/phase8-browser-smoke.mjs` prueft im Browser Startmenue-Vorschau, Grundstuecksanzeige, Umschalter,
  Grundstuecksuebersicht, Stadtuebersicht, Gebaeude-Mesh (`placed-buildings`), Gebaeude-Panelzeile, Fahrmodus, Seed-Neustart
  und die URL-Parameter `parcelView=1` und `parcels=0`.

## Start

1. `RuhrCity.html` oeffnen (lokal ueber `server.mjs` oder auf der veroeffentlichten Website).
2. Im Hauptmenue **Singleplayer** waehlen; **Einstellungen** (Grafikqualitaet, Grafikstil, Ton) sind direkt daneben.
3. Im Schritt **Stadt waehlen** ist die Organische Grossstadt (Ruhr-Metropole, 1.2.1) vorgewaehlt; Variante/Seed/Groesse pruefen.
4. **ORGANISCHE STADT SPIELEN** – die 3D-Stadtansicht laedt die gewaehlte Stadt und startet im Fahrmodus
   **Selbst fahren**: W/S Gas und Bremse, A/D lenken, Leertaste Handbremse, R zuruecksetzen, Esc beendet den Fahrmodus.
5. In der Ansicht: **Stadtuebersicht** fuer die ganze Stadt mit Gebaeuden, **Grundstuecksuebersicht** fuer die
   Grundstuecks- und Baufensteruebersicht ohne Gebaeude, **Grundstuecke anzeigen** zum Ein-/Ausblenden in der normalen
   Ansicht, **Karte laden** / **Neu starten** fuer Varianten- und Seedwechsel (neuer Seed = neuer Grundstuecksplan).
