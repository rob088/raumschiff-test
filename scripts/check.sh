#!/usr/bin/env bash
# Lokale Prüfungen für den Raumschiff-Prototyp (spiegelt .github/workflows/ci.yml).
# Nur Prüfung: veröffentlicht nichts, legt kein Repo an.
set -u
cd "$(dirname "$0")/.." || exit 2
fail=0
ok()  { echo "OK    $*"; }
bad() { echo "FEHL  $*"; fail=1; }

# 1) index.html vorhanden
if [ -f index.html ]; then ok "index.html vorhanden"; else bad "index.html fehlt"; fi

# 2) noindex auf jeder .html
html_count=0
while IFS= read -r -d '' f; do
  html_count=$((html_count+1))
  if grep -qiE '<meta[^>]+name=["'"'"']robots["'"'"'][^>]*content=["'"'"'][^"'"'"']*noindex' "$f"; then
    ok "noindex in $f"
  else
    bad "kein <meta name=\"robots\" ... noindex> in $f"
  fi
done < <(find . -path ./.git -prune -o -path ./_site -prune -o -path ./tests -prune -o -type f -name '*.html' -print0)
[ "$html_count" -eq 0 ] && bad "keine .html-Datei gefunden"

# 3) robots.txt sperrt alles
if [ -f robots.txt ] && grep -qiE '^[[:space:]]*Disallow:[[:space:]]*/[[:space:]]*$' robots.txt; then
  ok "robots.txt: Disallow: /"
else
  bad "robots.txt fehlt oder enthält kein 'Disallow: /'"
fi

# 4) ages.json gültiges JSON, falls vorhanden
if [ -f ages.json ]; then
  if command -v python3 >/dev/null 2>&1; then
    python3 -c 'import json,sys; json.load(open(sys.argv[1]))' ages.json 2>/dev/null && ok "ages.json gültiges JSON" || bad "ages.json ist kein gültiges JSON"
  elif command -v node >/dev/null 2>&1; then
    node -e 'JSON.parse(require("fs").readFileSync("ages.json","utf8"))' 2>/dev/null && ok "ages.json gültiges JSON" || bad "ages.json ist kein gültiges JSON"
  else
    bad "kein python3/node zum Prüfen von ages.json"
  fi
else
  echo "INFO  ages.json nicht vorhanden (noch nicht übernommen) – übersprungen"
fi

# 5) Preis-/Zahlungs-Sperre: keine Preise, keine Zahlungsanbieter, kein Bezahlvorgang.
#    Muster werden zusammengesetzt, damit dieses Skript sich nicht selbst meldet.
E='€'
PAT_PRICE="[0-9][[:space:]]*${E}|${E}[[:space:]]*[0-9]"
PAT_WORDS='\b'"EU"'R\b|'"stri"'pe\b|'"pay"'pal\b|'"check"'out\b|js\.'"stri"'pe\.com'
# Technischer Begriff, kein Bezahlvorgang: die GitHub-Action "actions/checkout@v4" wird ausgeblendet.
ALLOW='s#actions/'"check"'out@[0-9a-zA-Z./_-]*##g'
# tests/ enthält absichtlich fehlerhafte Fixtures (Negativtests) → nicht Teil der Prüfung.
# Das Wort für einen leuchtenden Streifen (JS-Bezeichner in main.js) ist kein Zahlungsanbieter → nur Warnung.
all=$(find . -path ./.git -prune -o -path ./_site -prune -o -path ./tests -prune -o -type f -print0 \
  | while IFS= read -r -d '' f; do
      sed -E "$ALLOW" "$f" 2>/dev/null | grep -nIiE "${PAT_PRICE}|${PAT_WORDS}" | sed "s#^#${f}:#"
    done)
W="stri"'pe'
IDENT='(^|[^[:alnum:]_])(const|let|var|function)[[:space:]]+'"${W}"'[0-9]*([^[:alnum:]_]|$)|(^|[^[:alnum:]_])'"${W}"'[0-9]*[[:space:]]*[.]|(^|[^[:alnum:]_])[.]'"${W}"'[0-9]*([^[:alnum:]_]|$)'

warns=$(printf '%s\n' "$all" | grep -E "$IDENT" | grep -viE 'https?:|\.com' || true)
hits=$(printf '%s\n' "$all" | grep -v '^$' | grep -vxF -f <(printf '%s\n' "$warns" | grep -v '^$' || echo '__none__') || true)
if [ -n "$warns" ]; then
  echo "WARN  Zahlungsanbieter-Wort nur als JS-Bezeichner (nur Warnung):"
  echo "$warns" | sed 's/^/      /'
fi
if [ -n "$hits" ]; then
  bad "Preis-/Zahlungs-Muster gefunden:"
  echo "$hits" | sed 's/^/      /'
else
  ok "keine Preis-/Zahlungs-Muster"
fi

# 6) PWA: Manifest, Service Worker, Icons; keine absoluten Pfade (Seite läuft unter /raumschiff-test/)
for f in manifest.webmanifest sw.js; do
  if [ -f "$f" ]; then ok "$f vorhanden"; else bad "$f fehlt"; fi
done
if [ -f manifest.webmanifest ]; then
  python3 - <<'PY' || fail=1
import json
m = json.load(open('manifest.webmanifest'))
bad = False
for k in ('start_url', 'scope'):
    if m.get(k) == './': print(f'OK    manifest {k} = "./"')
    else: print(f'FEHL  manifest {k} = {m.get(k)!r} (erwartet "./")'); bad = True
import os
for ic in m.get('icons', []):
    if not os.path.isfile(ic['src']): print(f"FEHL  Manifest-Icon fehlt: {ic['src']}"); bad = True
raise SystemExit(1 if bad else 0)
PY
fi
if [ -f sw.js ]; then
  if grep -qE "const[[:space:]]+CACHE[[:space:]]*=[[:space:]]*['\"]raumschiff-v[0-9]+['\"]" sw.js; then ok "sw.js Cache-Name versioniert ($(grep -oE "raumschiff-v[0-9]+" sw.js | head -1))"
  else bad "sw.js: kein versionierter Cache-Name (raumschiff-vN)"; fi
  if grep -q "addEventListener('activate'" sw.js && grep -q "caches.delete" sw.js; then ok "sw.js löscht alte Caches beim Aktivieren"
  else bad "sw.js: keine Aufräumlogik für alte Caches beim Aktivieren"; fi
fi
abs=$(grep -nE "(href|src|poster)[[:space:]]*=[[:space:]]*[\"'](/[^/]|/)[\"']?|url\([[:space:]]*[\"']?/[^/]|\b(from|import)[[:space:]]*\(?[[:space:]]*[\"'](/[^/]|/)[\"']|fetch\([[:space:]]*[\"'](/[^/]|/)[\"']|register\([[:space:]]*[\"'](/[^/]|/)[\"']" index.html feedback.html main.js sw.js manifest.webmanifest 2>/dev/null || true)
if [ -n "$abs" ]; then bad "absolute Pfade gefunden (brechen unter /raumschiff-test/):"; echo "$abs" | sed 's/^/      /'
else ok "keine absoluten Pfade in index.html, feedback.html, main.js, sw.js, manifest.webmanifest"; fi

echo
if [ "$fail" -eq 0 ]; then echo "ERGEBNIS: alle Prüfungen bestanden"; else echo "ERGEBNIS: Prüfung fehlgeschlagen"; fi
exit "$fail"
