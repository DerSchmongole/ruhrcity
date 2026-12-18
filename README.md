# Ruhr City

Spielbar unter: https://derschmongole.github.io/ruhrcity/

## Aufbau (native ES-Module, kein Build)

- `RuhrCity.html` – Einstiegspunkt; lädt `styles/`, `assets/`, `vendor/three.module.js` und `src/main.js`.
- `src/` – Spielcode als native ES-Module (u. a. `src/game/polizei-*.js` für Polizei, Barrieren und Aufräumen).
- `styles/` – CSS.
- `assets/` – mitgelieferte Spiel-Assets (Fahrzeugpaket, Panzer, Texturen, Autos).
- `vendor/` – Three.js als lokale ES-Modul-Kopie.
- `index.html` – leitet auf `RuhrCity.html` weiter.
- `.github/workflows/sync.yml` – aktualisiert die Seite per ZIP-Archiv (Download-URL als Workflow-Eingabe `url`).

## Spiel aktualisieren

1. ZIP-Archiv mit `RuhrCity.html`, `index.html`, `src/`, `styles/`, `assets/`, `vendor/`, `README.md` und `.nojekyll` als direkten Download bereitstellen (z. B. GitHub Release oder temporärer Datei-Host).
2. GitHub → Actions → „Spiel aktualisieren“ → „Run workflow“ mit `url` (direkte Download-URL des ZIP-Archivs) und optional `message`.
3. Der Workflow prüft die Dateien, committet sie auf `main`; GitHub Pages baut die Seite danach neu (ca. 1 Minute, Browser-Cache ggf. einige Minuten).

Alternativ bei einem neuen GitHub-Release das Asset `ruhrcity.zip` anhängen; der Workflow startet dann automatisch.
