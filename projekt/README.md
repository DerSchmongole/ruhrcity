# RuhrCity – interaktive Stadt- und Verkehrssimulation

RuhrCity erzeugt vier benannte, deterministisch generierte Städte (Standardstadt, Ruhr-Metropole, Gartenstadt, Industrie- und Hafenstadt) und zeigt sie als 3D-Stadtansicht mit Live-Verkehr und spielbarem Fahrmodus. Die organische Stadtgenerierung 1.0.0 bleibt unverändert; Grundstücke, Gebäude und Stadtmorphologie sind additive Planungsschichten.

## Aktueller Stand: CityGen 1.2.1 (Stadtmorphologie 1.2.1, Building-Plan 1.2.2)

- Stadtversion `1.2.1` (`ruhrcity-citygen-1.2.1`): Parcel-Plan `1.2`, Building-Plan `1.2.2` (`ruhrcity-buildings-1.2.2`), Morphologie `1.2.1`.
- Manifest: [`RuhrCity/releases/citygen-v1.2.1.json`](RuhrCity/releases/citygen-v1.2.1.json); Release-Übersicht: [`RuhrCity/releases/README.md`](RuhrCity/releases/README.md).
- Aktueller Bericht mit Gebäudegrundrissen, Laufzeit, Vorher/Nachher und Node-/Chrome-Werten: [`docs/reports/phase-citygen-v1.2.1-gebaeudegrundrisse.md`](docs/reports/phase-citygen-v1.2.1-gebaeudegrundrisse.md). Morphologie-Bericht (Baseline 1.2.1 + Nachtrag): [`docs/reports/phase-citygen-v1.2.1-stadtmorphologie.md`](docs/reports/phase-citygen-v1.2.1-stadtmorphologie.md).
- **Erreicht (Node.js):** Reguläre Hallen ≥ 60 % Baufenster 0,931 / – / 1,000 / 1,000 (Ziel 0,80); Einrichtungen mittlere Baufensterausnutzung 0,578 / 0,637 / 0,566 / 0,569 (Ziel ≥ 0,55); Gewerbe ≥ 60 % Baufenster 0,727 / 0,974 / 0,905 / 0,901 (Ziel 0,70); funktionale Freifläche Mittel 0,691 / – / 0,678 / 0,711 mit 100 % der Gebäude ≥ 55 %; 96/96 Einrichtungen, 0 Flächendeckel-Überschreitungen, 55/55 Ladezonen mit Rangieren und Lager, 0 fehlende Yard-Pflichtfälle. 2.4 A Zeilendeckung: Metropole 0,740 / Hub 0,679 erreicht.
- **Weiterhin offen:** nur 2.4 A Zeilendeckung in Standard (0,625–0,627) und Gartenstadt (0,601–0,603) (Widerspruch zum 2.5-B-Deckungsband; Parzellentiefe begrenzt geometrisch). In Chrome sind alle 2.5-E-Ziele erfüllt (Einrichtungen Hub 0,552, Gewerbe 0,745/0,896/0,722/0,893, Hallen 0,909/–/1,000/1,000); offen bleibt dort nur die Zeilendeckung Standard/Gartenstadt. Diese Punkte stehen im Bericht und im Todo-Test, nicht als erreicht dargestellt.
- Laufzeit Node (Gebäudeplanung, Einzelmessung): 30,2 / 16,3 / 11,6 / 27,9 s – alle unter dem Budget +25 %; Tests: 89 Tests, 88 bestanden, 0 Fehler, 1 Todo (279,9 s); Details im Bericht Abschnitt 8.
- Es ist kein CityGen 1.3 umgesetzt. **Veröffentlicht** auf https://derschmongole.github.io/ruhrcity/ (Repository `DerSchmongole/ruhrcity`, Branch `main`): Inhalt-Commit `0e2f91eb4f0e1aad26dc98e834cff30a6b615e63` (Workflow „RuhrCity hochladen“, Lauf 53227359529, alle Schritte erfolgreich), davor README-Commit `ae2efed8ea0c6aad2946a5733a61fc8a52c026ec`, Basis `e259b603fe8f7254e230f1de5cfe817cc23dc55a`; ohne Force, Tags oder Releases. Details im Bericht Abschnitt 10 und 12.

## Start

1. `RuhrCity.html` öffnen (lokal über `server.mjs` oder auf der veröffentlichten Website).
2. Im Hauptmenü **Singleplayer** wählen, im Schritt **Stadt wählen** Variante und Seed prüfen und **ORGANISCHE STADT SPIELEN** starten.

Details zur Bedienung und zu den Versionen stehen in [`RuhrCity/releases/README.md`](RuhrCity/releases/README.md) und in [`PROJECT_DOCUMENTATION.md`](PROJECT_DOCUMENTATION.md) (Abschnitt 36 für CityGen 1.2.1 inkl. Building-Plan 1.2.2).

## Prüfen

- Hallen-/Einrichtungs-Messung: `node tests/measure-hall-fit.mjs > hall-fit.json`
- Morphologie messen: `node tests/measure-morphology.mjs`
- Node-Tests: `node --test tests/parcel-plan.test.mjs tests/building-plan.test.mjs tests/city-morphology.test.mjs tests/city-release.test.mjs`
- Manifest neu bauen: `node tests/helpers/build-release-manifest.mjs`
- Browser-Smoke: `node tests/phase8-browser-smoke.mjs`
- Screenshots: `node tests/helpers/capture-citygen-screenshots.mjs`

Die Node-Tests prüfen die Planziele 2.5 A–F und die Building-Plan-1.2.2-Regeln (Verbindung, Hülle, Flächendeckel, Ladezonen, Zufahrten, Ausrichtung); verbleibende Abweichungen am Planwortlaut stehen als Todo-Test (`tests/helpers/morphology-targets.mjs`, `unmetTargetsForMetrics`) und im Bericht.
