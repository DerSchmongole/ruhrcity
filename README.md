# Ruhr City

Spielbar unter: https://derschmongole.github.io/ruhrcity/

- `RuhrCity.html` – das Spiel (eine einzelne HTML-Datei).
- `index.html` – leitet auf `RuhrCity.html` weiter.
- `.github/workflows/sync.yml` – aktualisiert `RuhrCity.html`.

## Spiel aktualisieren

1. Neue `RuhrCity.html` öffentlich als direkten Download bereitstellen (z. B. Datei an ein GitHub-Release anhängen).
2. GitHub → Actions → „Spiel aktualisieren“ → „Run workflow“ mit `url` (direkte Download-URL) und `message`.
   Alternativ: `RuhrCity.html` an ein neues Release anhängen – der Workflow startet dann automatisch.
3. GitHub Pages baut die Seite danach neu (Dauer etwa 1 Minute, Browser-Cache bis 10 Minuten).
