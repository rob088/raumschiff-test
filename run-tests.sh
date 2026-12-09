#!/usr/bin/env bash
# Lokale Prüfungen für die Raumschiff-Seite. Veröffentlicht nichts, ändert nichts im geprüften Verzeichnis.
# Aufruf: ./run-tests.sh <site-dir> [--skip ordner1,ordner2]
#   1. eigene erweiterte Config  ages.extended.json
#   2. Site-Checks im angegebenen Verzeichnis (Leak, Preis, Zahlung, Meeting-Links, Sperrnamen, fremde Spiele,
#      noindex, Größen, lokale Links, ages.json im Verzeichnis)
#   3. Negativtests (Fixtures müssen rot/grün wie erwartet sein)
# Exit 0 = keine Fehler (Warnungen erlaubt), 1 = Fehler, 2 = Aufrufproblem
set -uo pipefail
cd "$(dirname "$0")"
SITE="${1:-}"
if [ -n "$SITE" ]; then SITE="$(cd "$SITE" 2>/dev/null && pwd || echo "$SITE")"; fi
if [ -z "$SITE" ] || [ ! -d "$SITE" ]; then echo "Aufruf: ./run-tests.sh <site-dir> [--skip a,b]"; exit 2; fi
shift
fail=0
step(){ echo; echo "== $1"; shift; if "$@"; then echo "-> OK"; else echo "-> FEHLER"; fail=1; fi; }
# Eigene erweiterte Config nur prüfen, wenn sie im Repo liegt (ages.extended.json wurde bewusst nicht übernommen).
if [ -f ages.extended.json ]; then
  step "Config: ages.extended.json" node tools/validate-config.js ages.extended.json
else
  echo; echo "== Config: ages.extended.json nicht im Repo – übersprungen"
fi
step "Config: $SITE/ages.json" node tools/validate-config.js "$SITE/ages.json"
step "Site-Checks: $SITE" node tests/site-checks.js "$SITE" "$@"
step "Negativtests (Fixtures)" node tests/negative.test.js
echo
if [ $fail = 0 ]; then echo "ALLE PRÜFUNGEN GRÜN"; else echo "PRÜFUNGEN MIT FEHLERN"; fi
exit $fail
