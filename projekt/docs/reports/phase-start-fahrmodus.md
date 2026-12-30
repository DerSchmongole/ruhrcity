# Startbildschirm und spielbare organische Stadt („Selbst fahren“) – 30.12.2026

## 1. Auftrag und Ergebnis

Der Start von RuhrCity ist jetzt dreistufig, und die aktuelle organische Stadt (Stadtgenerierung 1.0.0) ist direkt spielbar:

1. **Hauptmenü:** Singleplayer, Multiplayer, Einstellungen.
2. **Stadt wählen:** Karte (Standard: Organische Großstadt 1.0.0 = Ruhr-Metropole), Vorschau, Variante/Seed/Größe/Parameter, Modus, Spieleranzahl, „Organische Stadt spielen“ bzw. „Spiel starten“.
3. **Einstellungen:** Grafikqualität (Schnell/Hoch/Ultra), Grafikstil (Aktuell/Realistisch), Ton (An/Aus).

„Organische Stadt spielen“ öffnet `traffic-sim.html` mit `play=1` und startet den Fahrmodus **Selbst fahren**: eigenes goldenes Fahrzeug, Verfolgerkamera, HUD mit km/h und Gang, Kollision mit Gebäuden, Parkhäusern und KI-Fahrzeugen. Das **Legacy-Grid** bleibt unverändert auswählbar und startet wie bisher; **Multiplayer** bleibt dem Legacy-Grid vorbehalten und wird bei organischer Karte mit einem Hinweis erklärt.

## 2. Geänderte Dateien

| Datei | Änderung |
| --- | --- |
| `RuhrCity/src/maps/map-menu-ui.js` | Baut den dreistufigen Startbildschirm aus den vorhandenen Menü-Elementen auf (`#startHome`, `#startSetup`, `#startSettings`). Standardkarte beim frischen Start: `metropolis` (Ruhr-Metropole, Seed 71023); `?mapMenu=1`/`?map=legacy` → Legacy vorgewählt. Start-URL mit `vehicles=100&play=1`; Multiplayer-Hinweis bei organischer Karte; Einstellungen binden `ctx.chooseGraphics`, `.lookOpt[data-look]` und `#sound`; API um `showStep`, `getStep`, `refreshSettings`, `isMultiplayer`, `setMultiplayer` erweitert. |
| `RuhrCity/styles/main.css` | Stile für Hauptmenü-Karten, Einrichtungs-Grid (Karte links, Start/Optionen rechts), Einstellungs-Card, kompaktere Überschrift in den Schritten 2/3, Vorschauhöhe 190 px. |
| `RuhrCity/src/traffic/drive-model.js` (neu) | Reines Fahrmodell: `DRIVE_TUNING`, `createDriveState`, `stepDriveState`, `createDriveColliderIndex`, `testDriveCollision`, `resolveDriveMove`, `findDriveSpawn`, `driveCameraPose`. Keine Three.js-/DOM-/Spielmodul-Importe. |
| `RuhrCity/src/traffic/traffic-viewer.js` | Fahrmodus „Selbst fahren“: Spielerfahrzeug, Tastatur (WASD/Pfeile, Leertaste, R, Esc), Verfolgerkamera, HUD, Kollisionen (Gebäude/Parkhäuser über `drive-model`, KI-Fahrzeuge sanft), Panel-Knopf „Selbst fahren“/„Fahren beenden“, URL `play=1`, Kartenwechsel setzt das Fahrzeug zurück, `Stadtübersicht`/`Fokus wechseln`/Ebenenwahl beenden den Fahrmodus, API `startDriving`/`stopDriving`/`toggleDriving`/`isDriving`/`resetPlayerCar`/`getPlayerState`, Link „Zum Startmenü“ mit aktueller Auswahl, Seitentitel. |
| `RuhrCity/traffic-sim.html` | Titel „Ruhr City · Stadtansicht & Selbst fahren“; CSS für `.drive-hud`; weiterhin genau eine Skriptreferenz. |
| `RuhrCity/releases/citygen-v1.0.0.json` | `drive-model.js` als Integrationsdatei, aktuelle SHA-256/Größen, Beschreibung/Startablauf/Funktionsliste, `tests/drive-model.test.mjs` in den Node-Tests. Version bleibt 1.0.0. |
| `tests/drive-model.test.mjs` (neu) | 4 Tests für Fahrphysik, Kollision/Gleiten/Weltgrenze, Startpunkt/Index in Gartenstadt und Ruhr-Metropole, Verfolgerkamera. |
| `tests/city-release.test.mjs` | Manifest-Hashes automatisch geprüft; neuer Test „Spielbarer Start …“ (Menü-Aufbau, Standardkarte, `play=1`, Fahrmodus-API, Fahrmodell-Exporte, HUD-CSS). |
| `tests/phase8-browser-smoke.mjs` | Erweitert um Hauptmenü, Einstellungen, Einrichtung, Fahrmodus-Prüfung (Fahren, Lenken, Handbremse, R-Reset), Fahrmodus über Kartenwechsel und Beenden/Starten über die API. |
| `PROJECT_DOCUMENTATION.md` | Abschnitt 33 (dieser Vorgang), Aktualisierung der Startmenü-/Einordnungsbeschreibungen (Abschnitt 1, Phase 8, 4.8). |
| `docs/reports/phase-start-fahrmodus/*.jpg` | Screenshots der eigenen visuellen Prüfung (1400×900). |

**Nicht geändert:** `RuhrCity/RuhrCity.html` (Hash `34b7a49f712f5bd9dd2f5e76181f042a7e9bc502795c7d5b6194ef34ba5d6000`), `RuhrCity/src/main.js`, alle 32 Spielmodule in `RuhrCity/src/game/` (inkl. `vehicles.js` und Fahrzeugphysik-Block), `RuhrCity/src/city/*`, `map-manager.js`, `map-preview.js`, `traffic-camera.js`, `traffic-sim.js` und die übrigen Verkehrskernmodule, `server.mjs`. Die Hash-Sperren in `tests/fixtures/phase2a-legacy-protection.json` sind unverändert gültig.

## 3. Bedienung

| Eingabe | Wirkung im Fahrmodus |
| --- | --- |
| `W` / `↑` | Gas |
| `S` / `↓` | Bremse, ab Stillstand Rückwärtsgang |
| `A` / `←`, `D` / `→` | Lenken (langsamer bei hohem Tempo) |
| `Leertaste` | Handbremse |
| `R` | An den Startpunkt der Karte zurücksetzen |
| `Esc` oder Panel-Knopf „Fahren beenden“ | Fahrmodus beenden, Orbit-Kamera hinter dem Fahrzeug |
| `Stadtübersicht`, `Fokus wechseln`, Ebenen-/Folgen-Wechsel | beenden den Fahrmodus |
| „Karte laden“ / „Neu starten“ | Fahrmodus bleibt aktiv, Fahrzeug startet auf der neuen Stadt |
| „Zum Startmenü / Karte wechseln“ | Startmenü mit derselben Kartenauswahl (`?mapMenu=1&map=…&variant=…&seed=…`) |

## 4. Tests und Prüfung (30.12.2026, Node.js v24.14.1, Chrome 159.0.8154.113 Headless/SwiftShader)

- **Node-Tests:** `node --test --test-concurrency=4 tests/city-release.test.mjs tests/drive-model.test.mjs tests/phase8-integration.test.mjs tests/city-phase2a.test.mjs tests/ruhrcity-modules.test.mjs tests/traffic-routing.test.mjs tests/ruhrcity-physics.test.mjs` → **69/69 bestanden, 0 Fehler**. Darunter: Manifest-SHA-256 aller Generator- und Integrationsdateien, `RuhrCity.html`-Hash, Purity der Verkehrsmodule (neues `drive-model.js` frei von Three.js, DOM, Spiel-/Stadtimporten, Rasterbegriffen und der Zahl 38), Purity der Startmenü-Dateien, 32 Spielmodule.
- **Browser-Smoke:** `node tests/phase8-browser-smoke.mjs` → **Exit 0, `ok: true`, `errors: []`**; Bericht `docs/reports/phase8-browser-smoke.json`. Neu geprüft: Hauptmenü sichtbar (Schritte home/setup/settings, Buttons Singleplayer/Multiplayer/Einstellungen, Organische Stadt 1.0.0 vorgewählt, Start-Label „ORGANISCHE STADT SPIELEN“), Einstellungen (Qualität Schnell→Hoch→Schnell, Ton An→Aus→An, Labels), Schrittwechsel, Legacy-Grid unverändert spielbar, `?mapMenu=1` → Hauptmenü mit Legacy vorgewählt, organische Auswahl mit Vorschau, Viewer mit `play=1`, aktivem Fahrmodus, HUD und Panel-Knopf „Fahren beenden“, Fahren per `KeyW` (≥ 4 m, 33,5 km/h), Rechtskurve per `KeyD` (Kursänderung 0,199 rad, Lenkwinkel 0,53 rad), Handbremse (0 km/h), `R`-Reset (Abstand 0 m zum Startpunkt, 0 Kollisionen), Fahrmodus nach Kartenwechsel (Gartenstadt) aktiv, `stopDriving`/`startDriving` (Kamera-`playMode`, HUD, Button-Text, `play`-Parameter), danach UI-Wechsel Industrie- und Hafenstadt, Seed-Neustart 555, 500-Fahrzeuge-Lauf.
- **Eigene visuelle Prüfung (angesehen, 1400×900):**
  1. `01-hauptmenue.jpg` – RUHR CITY mit „STADTGENERIERUNG 1.0.0 · RUHRCITY“ und den drei Karten Singleplayer (golden), Multiplayer, Einstellungen.
  2. `02-einstellungen.jpg` – Einstellungs-Card mit Grafikqualität (Schnell/Hoch/Ultra), Grafikstil (Aktuell/Realistisch), Ton: An und Hinweis.
  3. `03-einrichtung-organisch.jpg` – „SINGLEPLAYER · STADT WÄHLEN“, links Karte mit Auswahl „Organische Großstadt“ (Ruhr-Metropole, 1900 × 1900 m, Seed 71023, Stadtversion 1.0.0), Vorschau, Parametern und Statistik (739 Straßen, 3933 Spuren, 413 Kreuzungen, 950 Gebäude, 2 Parkhäuser/46 Plätze, Signatur `city-b41b5f5f`); rechts „ORGANISCHE STADT SPIELEN“, Modus, Spieler, Hinweis „Du fährst selbst mit W/A/S/D …“; alles ohne Scrollen sichtbar, Start-Button nicht angeschnitten.
  4. `04-einrichtung-multiplayer-hinweis.jpg` – „MULTIPLAYER · STADT WÄHLEN“ mit Multiplayer-Bereich (Raum erstellen/beitreten) und rotem Hinweis „Multiplayer ist derzeit nur mit dem Legacy-Grid verfügbar …“.
  5. `05-einrichtung-singleplayer.jpg` – Einrichtung wieder im Singleplayer-Modus.
  6. `06-fahrmodus-start.jpg` – 3D-Ansicht „Ruhr City · Stadtansicht“ mit goldenem Spielerfahrzeug und Pfeilmarkierung auf der Hauptstraße 90, Verfolgerkamera, Panel „Aktive Ebene: EG · Höhe 0.0 m · Selbst fahren“, HUD „SELBST FAHREN · HAUPTSTRASSE 90 · RUHR-METROPOLE · 0 km/h · D“ mit Steuerungshinweis.
  7. `07-fahrmodus-fahrt.jpg` – Fahrt mit 80 km/h nach Gas und Rechtskurve, Kamera zurückgezogen, Fahrzeug in der Kreuzung, HUD 80 km/h.
  8. `08-stadtuebersicht.jpg` – nach „Stadtübersicht“ aus dem Fahrmodus: ganze Ruhr-Metropole von schräg oben, Panel „Stadtübersicht“, URL ohne `play`.
  9. `09-fahrmodus-per-knopf.jpg` – nach Klick auf „Selbst fahren“ im Panel wieder im Fahrmodus (Startpunkt Hauptstraße 90, URL mit `play=1`, keine Seitenfehler).

## 5. Grenzen und Hinweise

- Der Fahrmodus ist bewusst ein eigenständiger Arcade-Modus der 3D-Stadtansicht (eigenes Fahrzeug, eigene Kamera, eigene Kollision), keine Integration in die Third-Person-Physik des Legacy-Spiels; Legacy-Grid, Missionen, Waffen, Shops und Multiplayer bleiben unverändert im Legacy-Spiel.
- Kollisionen mit KI-Fahrzeugen sind weich (Wegschieben, starker Geschwindigkeitsverlust), nicht elastisch; Ampeln und KI-Fahrzeuge werden vom Spielerfahrzeug nicht beeinflusst.
- Die gemessene Bildrate im Headless-Software-Renderer (SwiftShader) ist niedrig (3,8 FPS bei 100 Fahrzeugen, 2,1 FPS bei 500); das ist keine Aussage über echte GPUs. Die Fahrphysik rechnet auch bei niedriger Bildrate in Echtzeit (Teilschritte).
- Veröffentlichung im GitHub-Repository: siehe Abschnitt 6 (wird nach dem Upload ergänzt).

## 6. Veröffentlichung

_(wird nach Workflow-Lauf, Commit und Live-Prüfung ergänzt)_
