# Raumschiff-Prototyp – kostenloser Test

Stand 09.12.2026. Kostenloser, statischer Test auf GitHub Pages: https://rob088.github.io/raumschiff-test/
Die Seite ist mit `noindex, nofollow` und `robots.txt: Disallow: /` für Suchmaschinen gesperrt.

## Zweck

Schlanker, kostenloser statischer Prototyp für die Raumschiff-Webseite.
Erstes und einziges Ziel vor allem anderen: **Die eigene Figur kann auf den Planeten der einzelnen Zeitalter herumlaufen**
(Three.js, Steuerung per Tastatur und Touch).

Reihenfolge der Zeitalter laut Robin: Steinzeit, Indianer/Indigene Kulturen, Römer, Moderne, Zukunft 1, Zukunft 2.
Ob Mittelalter, Spätmittelalter und Renaissance gestrichen sind oder später kommen, klärt Prime mit Robin.
Metaverse mit Raumschiffen (Zukunft 1) und Zukunft 2 kommen später.

Die bezahlte Storyline erscheint im Prototyp höchstens als Karte „bald verfügbar“: ohne Button, ohne Preise, ohne Bezahlung.

## Veröffentlichen

Robin hat die Veröffentlichung dieses kostenlosen Tests freigegeben (09.12.2026). Der Deploy-Job in `.github/workflows/ci.yml` läuft bei jedem Push auf `main`.
Nur der kostenlose, schlanke Weg, keine bezahlte Infrastruktur.

## Inhalt

| Datei | Inhalt |
|---|---|
| `index.html` | Three.js-Prototyp mit `noindex, nofollow` und Link „Feedback“ |
| `main.js` | Szene, Steuerung (Tastatur, Touch-Joystick), HUD, Schiff-Ansicht |
| `ages.json` | 9 Zeitalter; derzeit ist nur Steinzeit spielbar |
| `vendor/three.module.js` | Three.js 0.160.0 (MIT-Lizenz, Lizenzkopf erhalten) |
| `feedback.html` | Feedback-Formular von RBS · Tom · CEO. Speichert und sendet nichts, erzeugt nur einen Text zum Kopieren. |
| `robots.txt` | `Disallow: /` (Suchmaschinen ausgesperrt) |
| `.nojekyll` | GitHub Pages soll die Dateien unverändert ausliefern |
| `.github/workflows/ci.yml` | Job `checks` (ruft `scripts/check.sh`), Job `deploy` auf GitHub Pages (bei Push auf `main`) |
| `manifest.webmanifest` | App-Manifest für die installierbare Web-App (`start_url` und `scope` = `./`, funktioniert im Unterordner) |
| `sw.js` | Service Worker, Cache `raumschiff-v2`; löscht alte Caches beim Aktivieren |
| `icons/` | App-Icons (selbst erzeugt) |
| `scripts/check.sh` | Lokale Prüfungen, identisch mit dem CI-Job `checks` |
| `ages.schema.json`, `tools/`, `tests/`, `run-tests.sh` | Prüfpaket: Config-Validator und Site-Checks. Nicht Teil des öffentlichen Pakets `_site`. |

## App-Steuerung / Web-App

- Bei Dateiänderungen die Versionsnummer in `sw.js` (`CACHE`) erhöhen.
- Rechte Bildschirmhälfte ziehen = Kamera drehen (Maus: überall ziehen). Vollbild-Knopf oben rechts, wo der Browser es erlaubt (iPhone-Safari: „Zum Home-Bildschirm“ nutzen).
- `?lite=1` – leichter Modus (Pixelratio 1, weniger Dekor, keine Schatten). Greift automatisch bei höchstens 2 CPU-Kernen.
- `?joy=1` – Joystick auch am Desktop zeigen.

## Prüfungen lokal ausführen

```bash
./scripts/check.sh
```

Geprüft wird:
1. `index.html` ist vorhanden.
2. Jede `.html`-Datei hat `<meta name="robots" content="...noindex...">`.
3. `robots.txt` enthält `Disallow: /`.
4. `ages.json` ist gültiges JSON, falls vorhanden.
5. Preis-/Zahlungs-Sperre: Die Prüfung schlägt fehl, wenn eine Datei einen Euro-Betrag (Zahl direkt vor oder nach dem €-Zeichen), das dreibuchstabige Währungskürzel,
   Namen von Zahlungsanbietern oder einen Bezahlvorgang enthält.

## QA-Checkliste vor jedem Testlink

- [ ] Die Figur läuft per **Tastatur** (WASD bzw. Pfeiltasten).
- [ ] Die Figur läuft per **Touch** (Joystick), auch auf **iPhone Safari**.
- [ ] **Ersatzansicht** für schwache Handys vorhanden (falls WebGL fehlt oder zu langsam ist).
- [ ] **Keine Preise, keine Zahlungslinks, keine echten Namen** (Helden nur als stilisierte Figuren, bis die Einwilligung geklärt ist).
- [ ] **Keine fremden Assets** aus Age of Empires oder Empire Earth (Modelle, Texturen, Sounds, Musik).
- [ ] `./scripts/check.sh` läuft ohne Fehler durch.
- [ ] Feedback-Link funktioniert, `feedback.html` speichert und sendet nichts.
- [x] Robins OK für diesen kostenlosen Testlink liegt vor (09.12.2026).
