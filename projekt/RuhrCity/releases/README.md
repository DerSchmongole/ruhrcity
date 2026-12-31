# RuhrCity – Stadtgenerierung (versionierte Stadtversionen)

Hier liegen die versionierten, pruefbaren Beschreibungen der organisch generierten Staedte von RuhrCity.

| Version | Release-ID | Datum | Manifest | Basis |
| --- | --- | --- | --- | --- |
| 1.2.0 | `ruhrcity-citygen-1.2.0` | 2026-12-31 | [`citygen-v1.2.0.json`](citygen-v1.2.0.json) | CityGen 1.0.0 + Parcel-Plan 1.1 + organische Gebaeudeplatzierung und Stadtbebauung (Building-Plan 1.2) |
| 1.1.0 | `ruhrcity-citygen-1.1.0` | 2026-12-30 | [`citygen-v1.1.0.json`](citygen-v1.1.0.json) | CityGen 1.0.0 + organische Grundstuecks- und Bauflaechengenerierung (Parcel-Plan 1.1) |
| 1.0.0 | `ruhrcity-citygen-1.0.0` | 2026-12-30 | [`citygen-v1.0.0.json`](citygen-v1.0.0.json) | Phase 2C-3 WP2-2G-7H (G1 Variante A) |

Die jeweils aktuelle Version (1.2.0) steht in `RuhrCity/src/releases/city-release.js` (`CITY_GENERATION_ID`, `CITY_GENERATION_VERSION`,
`CITY_GENERATION_RELEASED_AT`, `CITY_GENERATION_BASE`, `CITY_RELEASE_MANIFEST`); aeltere Manifeste bleiben als Historie erhalten
(`CITY_GENERATION_HISTORY`).

## Was ist in Version 1.2.0 neu?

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
- Das Manifest `citygen-v1.2.0.json` fuehrt zusaetzlich `src/buildings/building-generator.js`, den Abschnitt `buildingPlan` (Typen, Formen, Einrichtungszuordnung, Zonenregeln, Spezifikationen) und je Stadt und Engine die Gebaeude-Sollwerte (Signatur, Gebaeude, bebaute/bebaubare/unbebaute Grundstuecke, Bau-/Geschossflaeche, Parken, Zufahrten, Innenhoefe, Typen, Formen, Einrichtungen); die Manifeste 1.1.0 und 1.0.0 bleiben erhalten.
- Das Manifest `citygen-v1.1.0.json` fuehrt SHA-256-Pruefsummen der Generator- und Integrationsdateien (Stadtkern
  unveraendert ggue. 1.0.0, neu `src/parcels/parcel-generator.js`), die Parameter des Grundstuecksplans (Flaechenarten,
  Einrichtungstypen, Zonen, Einstellungen) sowie Sollwerte je Stadt und Engine auf: Stadtsignatur und Stadtkennzahlen
  (unveraendert wie 1.0.0) plus Grundstueckssignatur, Parzellen, Bloecke mit Grundstuecken, reservierte Einrichtungen,
  Grundstuecks- und Baufensterflaeche, Einwohner-/Arbeitsplatzpotenzial, Flaechenarten- und Einrichtungszaehlung.
- Die Sollwerte sind je JavaScript-Engine getrennt angegeben (Node.js und Chrome), weil der Generator zwar je Engine
  deterministisch ist, verschiedene V8-Builds aber minimal abweichende Gleitkomma-Ergebnisse liefern koennen.
- `tests/city-release.test.mjs` prueft Version, Manifest-Hashes, Sollwerte (Stadt und Grundstuecke), die
  Variantendurchreichung in der Vorschau, die unveraenderte Legacy-Auswahl und die Stadtuebersicht der Kamera.
- `tests/building-plan.test.mjs` prueft Determinismus ueber mehrere Seeds, Geometrie (keine Ueberlappung mit Strassen, Grundstuecken oder Gebaeuden, Baukoerper in Huelle, Huelle im Grundstueck/Baufenster, Flaechenbudget, Parken/Zufahrt/Innenhof), Typen-/Zonenvielfalt, Einrichtungen, Vorschau und Viewer-Einbindung.
- `tests/parcel-plan.test.mjs` prueft Determinismus ueber mehrere Seeds, geometrische Gueltigkeit (keine
  Selbstueberschneidung, keine Ueberlappung mit Strassen, Kreuzungen oder anderen Parzellen, Blockgrenzen,
  Flaechenerhaltung), Strassenzugang, die strikte Trennung von Parzelle und Baufenster, Flaechenarten- und
  Einrichtungsabdeckung, die Kamera-Grundstuecksuebersicht und die Viewer-Einbindung.
- `tests/phase8-browser-smoke.mjs` prueft im Browser Startmenue-Vorschau, Grundstuecksanzeige, Umschalter,
  Grundstuecksuebersicht, Stadtuebersicht, Fahrmodus, Seed-Neustart und die URL-Parameter `parcelView=1` und `parcels=0`.

## Start

1. `RuhrCity.html` oeffnen (lokal ueber `server.mjs` oder auf der veroeffentlichten Website).
2. Im Hauptmenue **Singleplayer** waehlen; **Einstellungen** (Grafikqualitaet, Grafikstil, Ton) sind direkt daneben.
3. Im Schritt **Stadt waehlen** ist die Organische Grossstadt (Ruhr-Metropole, 1.2.0) vorgewaehlt; Variante/Seed/Groesse pruefen.
4. **ORGANISCHE STADT SPIELEN** – die 3D-Stadtansicht laedt die gewaehlte Stadt und startet im Fahrmodus
   **Selbst fahren**: W/S Gas und Bremse, A/D lenken, Leertaste Handbremse, R zuruecksetzen, Esc beendet den Fahrmodus.
5. In der Ansicht: **Stadtuebersicht** fuer die ganze Stadt mit Gebaeuden, **Grundstuecksuebersicht** fuer die
   Grundstuecks- und Baufensteruebersicht ohne Gebaeude, **Grundstuecke anzeigen** zum Ein-/Ausblenden in der normalen
   Ansicht, **Karte laden** / **Neu starten** fuer Varianten- und Seedwechsel (neuer Seed = neuer Grundstuecksplan).
