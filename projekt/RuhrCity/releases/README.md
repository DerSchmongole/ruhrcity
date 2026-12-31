# RuhrCity – Stadtgenerierung (versionierte Stadtversionen)

Hier liegen die versionierten, pruefbaren Beschreibungen der organisch generierten Staedte von RuhrCity.

| Version | Release-ID | Datum | Manifest | Basis |
| --- | --- | --- | --- | --- |
| 1.1.0 | `ruhrcity-citygen-1.1.0` | 2026-12-30 | [`citygen-v1.1.0.json`](citygen-v1.1.0.json) | CityGen 1.0.0 + organische Grundstuecks- und Bauflaechengenerierung (Parcel-Plan 1.1) |
| 1.0.0 | `ruhrcity-citygen-1.0.0` | 2026-12-30 | [`citygen-v1.0.0.json`](citygen-v1.0.0.json) | Phase 2C-3 WP2-2G-7H (G1 Variante A) |

Die jeweils aktuelle Version steht in `RuhrCity/src/releases/city-release.js` (`CITY_GENERATION_ID`, `CITY_GENERATION_VERSION`,
`CITY_GENERATION_RELEASED_AT`, `CITY_GENERATION_BASE`, `CITY_RELEASE_MANIFEST`); aeltere Manifeste bleiben als Historie erhalten
(`CITY_GENERATION_HISTORY`).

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
- Das Manifest `citygen-v1.1.0.json` fuehrt SHA-256-Pruefsummen der Generator- und Integrationsdateien (Stadtkern
  unveraendert ggue. 1.0.0, neu `src/parcels/parcel-generator.js`), die Parameter des Grundstuecksplans (Flaechenarten,
  Einrichtungstypen, Zonen, Einstellungen) sowie Sollwerte je Stadt und Engine auf: Stadtsignatur und Stadtkennzahlen
  (unveraendert wie 1.0.0) plus Grundstueckssignatur, Parzellen, Bloecke mit Grundstuecken, reservierte Einrichtungen,
  Grundstuecks- und Baufensterflaeche, Einwohner-/Arbeitsplatzpotenzial, Flaechenarten- und Einrichtungszaehlung.
- Die Sollwerte sind je JavaScript-Engine getrennt angegeben (Node.js und Chrome), weil der Generator zwar je Engine
  deterministisch ist, verschiedene V8-Builds aber minimal abweichende Gleitkomma-Ergebnisse liefern koennen.
- `tests/city-release.test.mjs` prueft Version, Manifest-Hashes, Sollwerte (Stadt und Grundstuecke), die
  Variantendurchreichung in der Vorschau, die unveraenderte Legacy-Auswahl und die Stadtuebersicht der Kamera.
- `tests/parcel-plan.test.mjs` prueft Determinismus ueber mehrere Seeds, geometrische Gueltigkeit (keine
  Selbstueberschneidung, keine Ueberlappung mit Strassen, Kreuzungen oder anderen Parzellen, Blockgrenzen,
  Flaechenerhaltung), Strassenzugang, die strikte Trennung von Parzelle und Baufenster, Flaechenarten- und
  Einrichtungsabdeckung, die Kamera-Grundstuecksuebersicht und die Viewer-Einbindung.
- `tests/phase8-browser-smoke.mjs` prueft im Browser Startmenue-Vorschau, Grundstuecksanzeige, Umschalter,
  Grundstuecksuebersicht, Stadtuebersicht, Fahrmodus, Seed-Neustart und die URL-Parameter `parcelView=1` und `parcels=0`.

## Start

1. `RuhrCity.html` oeffnen (lokal ueber `server.mjs` oder auf der veroeffentlichten Website).
2. Im Hauptmenue **Singleplayer** waehlen; **Einstellungen** (Grafikqualitaet, Grafikstil, Ton) sind direkt daneben.
3. Im Schritt **Stadt waehlen** ist die Organische Grossstadt (Ruhr-Metropole, 1.1.0) vorgewaehlt; Variante/Seed/Groesse pruefen.
4. **ORGANISCHE STADT SPIELEN** – die 3D-Stadtansicht laedt die gewaehlte Stadt und startet im Fahrmodus
   **Selbst fahren**: W/S Gas und Bremse, A/D lenken, Leertaste Handbremse, R zuruecksetzen, Esc beendet den Fahrmodus.
5. In der Ansicht: **Stadtuebersicht** fuer die ganze Stadt mit Gebaeuden, **Grundstuecksuebersicht** fuer die
   Grundstuecks- und Baufensteruebersicht ohne Gebaeude, **Grundstuecke anzeigen** zum Ein-/Ausblenden in der normalen
   Ansicht, **Karte laden** / **Neu starten** fuer Varianten- und Seedwechsel (neuer Seed = neuer Grundstuecksplan).
