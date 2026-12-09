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
done < <(find . -path ./.git -prune -o -path ./_site -prune -o -type f -name '*.html' -print0)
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
hits=$(find . -path ./.git -prune -o -path ./_site -prune -o -type f -print0 \
  | while IFS= read -r -d '' f; do
      sed -E "$ALLOW" "$f" 2>/dev/null | grep -nIiE "${PAT_PRICE}|${PAT_WORDS}" | sed "s#^#${f}:#"
    done)
if [ -n "$hits" ]; then
  bad "Preis-/Zahlungs-Muster gefunden:"
  echo "$hits" | sed 's/^/      /'
else
  ok "keine Preis-/Zahlungs-Muster"
fi

echo
if [ "$fail" -eq 0 ]; then echo "ERGEBNIS: alle Prüfungen bestanden"; else echo "ERGEBNIS: Prüfung fehlgeschlagen"; fi
exit "$fail"
