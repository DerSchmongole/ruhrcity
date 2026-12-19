# Ruhr City

Spielbar unter: https://derschmongole.github.io/ruhrcity/

Weitere Seiten:

- Verkehrssimulation: https://derschmongole.github.io/ruhrcity/traffic-sim.html
- Netzwerktestkarte: https://derschmongole.github.io/ruhrcity/network-testmap.html
- Organische Stadt: https://derschmongole.github.io/ruhrcity/organic-city.html

## Aufbau

- `index.html` – leitet auf `RuhrCity.html` weiter.
- `RuhrCity.html`, `src/`, `styles/`, `assets/`, `vendor/` – aktueller Spielstand als native ES-Module (kein Build).
- `traffic-sim.html`, `network-testmap.html`, `organic-city.html` – Zusatzansichten.
- `PROJECT_DOCUMENTATION.md` – zentrale Gesamtdokumentation (Kopie aus `projekt/`).
- `projekt/` – vollständiges Projekt mit `RuhrCity/`, `PROJECT_DOCUMENTATION.md`, `docs/`, `tests/`, `tools/`, `server.mjs` und `site/`. Tests werden relativ zu diesem Ordner ausgeführt.
- `.github/workflows/sync.yml` – bisheriges Website-Update per ZIP-Archiv.
- `.github/workflows/projekt-upload.yml` – vollständiger Upload per ZIP-Archiv (Website im Stamm plus `projekt/`).

## Projekt aktualisieren

1. ZIP-Archiv des Projektordners als direkten Download bereitstellen (tmpfiles.org-Seiten werden erkannt). Das Archiv enthält `RuhrCity/RuhrCity.html`, `RuhrCity/src/main.js` und `PROJECT_DOCUMENTATION.md`.
2. GitHub → Actions → „Projekt hochladen“ → „Run workflow“ mit `url` (Download-URL) und optional `message`.
3. Der Workflow prüft HTML-Referenzen und Modulgraphen, aktualisiert die Website-Dateien im Repo-Stamm und legt den vollständigen Stand unter `projekt/` ab. GitHub Pages baut die Seite danach neu.

Für reine Website-Archive gibt es weiterhin den Workflow „Spiel aktualisieren“ (`sync.yml`).

## Tests

Im Ordner `projekt/`:

- `node tests/phase8-run.mjs` – 184 Node-Tests, Browser-Smoke und Reproduzierbarkeitslauf (Bericht: `docs/reports/phase8-testreport.json`).
- `node tests/phase8-benchmark.mjs` – Benchmark mit 50–500 Fahrzeugen und 120-s-Langzeitlauf.
- `node tests/<name>.test.mjs` – einzelne Testdatei.

Voraussetzung: Node.js; der Browser-Smoke benötigt das in `tests/phase8-browser-smoke.mjs` beschriebene Chromium/Playwright-Setup.
