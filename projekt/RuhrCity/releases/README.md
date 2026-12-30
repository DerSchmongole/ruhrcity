# RuhrCity – Stadtgenerierung (versionierte Stadtversionen)

Hier liegen die versionierten, pruefbaren Beschreibungen der organisch generierten Staedte von RuhrCity.

| Version | Release-ID | Datum | Manifest | Basis |
| --- | --- | --- | --- | --- |
| 1.0.0 | `ruhrcity-citygen-1.0.0` | 2026-12-30 | [`citygen-v1.0.0.json`](citygen-v1.0.0.json) | Phase 2C-3 WP2-2G-7H (G1 Variante A) |

## Was ist in Version 1.0.0 enthalten?

- Vier benannte, deterministisch erzeugte Staedte aus demselben Generator:
  `standard` (Organische Stadt, Seed 20261218), `metropolis` (Ruhr-Metropole, Seed 71023),
  `gardenCity` (Gartenstadt, Seed 42017) und `industryHub` (Industrie- und Hafenstadt, Seed 90311).
- Anzeige und Auswahl im Startmenue (`RuhrCity.html`) mit 2D-Vorschau aus demselben Generator wie die 3D-Ansicht.
- 3D-Stadtansicht (`traffic-sim.html`) mit Strassen, Gebaeuden, Ampeln, Parkhaeusern, Ebenen, Live-Verkehr,
  dem Button **Stadtuebersicht** (ganze Stadt von schraeg oben) und dem spielbaren Fahrmodus **Selbst fahren**
  (eigenes Fahrzeug, W/A/S/D, Leertaste Handbremse, R zuruecksetzen, Esc beenden; `play=1`).
- Startbildschirm in drei Schritten: Hauptmenue (Singleplayer / Multiplayer / Einstellungen) -> Stadt waehlen ->
  Spiel starten. Die organische Stadt 1.0.0 ist beim frischen Start vorgewaehlt und startet direkt im Fahrmodus.
- Die bisherige **Legacy-Grid-Stadt** bleibt im Startmenue auswaehlbar und unveraendert; Multiplayer bleibt dem
  Legacy-Grid vorbehalten.

## Nachvollziehbarkeit

- `RuhrCity/src/releases/city-release.js` enthaelt die Versionskonstanten
  (`CITY_GENERATION_ID`, `CITY_GENERATION_VERSION`, `CITY_GENERATION_RELEASED_AT`,
  `CITY_GENERATION_BASE`) und die Liste der vier Staedte.
- Das Manifest fuehrt SHA-256-Pruefsummen der Generator- und Integrationsdateien sowie
  Sollwerte (Signatur, Strassen, Spuren, Kreuzungen, Gebaeude, Viertel, Parkhaeuser) je Stadt auf.
- Die Sollwerte sind je JavaScript-Engine getrennt angegeben (Node.js und Chrome), weil der
  Generator zwar je Engine deterministisch ist, verschiedene V8-Builds aber minimal abweichende
  Gleitkomma-Ergebnisse liefern koennen.
- `tests/city-release.test.mjs` prueft Version, Manifest-Hashes, Sollwerte, die Variantendurchreichung
  in der Vorschau, die unveraenderte Legacy-Auswahl und die Stadtuebersicht der Kamera.

## Start

1. `RuhrCity.html` oeffnen (lokal ueber `server.mjs` oder auf der veroeffentlichten Website).
2. Im Hauptmenue **Singleplayer** waehlen; **Einstellungen** (Grafikqualitaet, Grafikstil, Ton) sind direkt daneben.
3. Im Schritt **Stadt waehlen** ist die Organische Grossstadt (Ruhr-Metropole, 1.0.0) vorgewaehlt; Variante/Seed/Groesse pruefen.
4. **ORGANISCHE STADT SPIELEN** – die 3D-Stadtansicht laedt die gewaehlte Stadt und startet im Fahrmodus
   **Selbst fahren**: W/S Gas und Bremse, A/D lenken, Leertaste Handbremse, R zuruecksetzen, Esc beendet den Fahrmodus.
5. In der Ansicht: **Stadtuebersicht** fuer die ganze Stadt, Variante wechseln mit **Karte laden**,
   **Fokus wechseln** / **Folgen** fuer die Fahrzeugkamera, **Selbst fahren** startet den Fahrmodus erneut.
