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
- `projekt/` – vollständiges Projekt mit `RuhrCity/`, `PROJECT_DOCUMENTATION.md`, `docs/`, `tests/`, `tools/`, `server.mjs` und `site/`. Tests werden relativ zu diesem Ordner ausgeführt. Persönliche Pfade in historischen Arbeitsplänen sind im öffentlichen Archiv durch Platzhalter (`<Projektordner>`, `<Benutzerprofil>`) ersetzt.
- Zum vollständigen Archiv gehören bewusst auch ältere Bestände: die Monolithen `RuhrCity.html_Panzer.html` und `RuhrCity-Fahrzeugpaket.html` sowie `tools/cloudflared.exe` für den Legacy-Multiplayer-Tunnel.
- `.github/workflows/sync.yml` – einziger Upload-Workflow für vollständige Projekt-ZIPs; aktualisiert Website und `projekt/` gemeinsam.

## Projekt aktualisieren

1. ZIP-Archiv des vollständigen Projektordners bereitstellen (direkter Download; tmpfiles.org-Seiten werden erkannt). Im Archiv muss `RuhrCity/RuhrCity.html` an der Wurzel liegen – also ZIP aus dem lokalen Projektordner oder aus `projekt/`; ein ZIP des gesamten Repo-Stamms wird ebenfalls erkannt.
2. GitHub → Actions → „RuhrCity hochladen“ → „Run workflow“ mit `url` (Download-URL) und optional `message`.
3. Der Workflow verlangt Pflichtdateien aus Spiel, Tests, Berichten, Tools und Server, prüft HTML-Referenzen und Modulgraphen aller vier Seiten, übernimmt die Website in den Repo-Stamm und das vollständige Projekt nach `projekt/`, prüft die Gleichheit beider Website-Kopien und committet auf `main`. GitHub Pages baut die Seite danach neu.
4. Reine Website-Archive werden abgelehnt; der Workflow nennt dann den fehlenden Projektpfad.

Alternativ ein GitHub-Release mit dem Asset `ruhrcity.zip` veröffentlichen; der Workflow startet dann automatisch.

## Tests

Im Ordner `projekt/`:

- `node tests/phase8-run.mjs` – 184 Node-Tests, Browser-Smoke und Reproduzierbarkeitslauf (Bericht: `docs/reports/phase8-testreport.json`).
- `CHROME=/pfad/zu/chrome node tests/phase8-run.mjs` – Chrome/Chromium für den Browser-Smoke explizit setzen. Der Smoke steuert Chrome direkt über das DevTools-Protokoll (kein Playwright). Ohne `CHROME` nutzt das Skript den Windows-Standardpfad bzw. einen lokalen Linux-Pfad aus der Entwicklungsumgebung.
- `node tests/phase8-benchmark.mjs` – Benchmark mit 50–500 Fahrzeugen und 120-s-Langzeitlauf.
- `node tests/<name>.test.mjs` – einzelne Testdatei.

Voraussetzung: Node.js; für den Browser-Smoke zusätzlich Chrome oder Chromium.
