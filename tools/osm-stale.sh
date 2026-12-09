#!/usr/bin/env bash
# Brīdinājums (osm-data.yml, pēc katras nakts palaišanas — arī neizdevušās): ja OSM dati (data/osm-signs/index.json „osm”)
# vecāki par 48 h — t.i. nav atjaunojušies 2 naktis pēc kārtas —, atver (vai papildina) GitHub issue ar @pieminējumu
# (GitHub atsūta e-pastu) un darbs neizdodas (vēl viens e-pasts). Kad dati atkal svaigi — issue aizver.
#   bash tools/osm-stale.sh [--dry-run]     CZ_NOW=<unix s> — laiks testam; CZ_OSM_STALE_H — robeža stundās
set -euo pipefail
DRY=; [ "${1:-}" = --dry-run ] && DRY=1
LIMIT_H=${CZ_OSM_STALE_H:-48}
TITLE='Nakts OSM dati nav atjaunoti 2 naktis pēc kārtas'
IDX=${CZ_OSM_INDEX:-data/osm-signs/index.json}
ts=$(node -e "try { console.log(JSON.parse(require('fs').readFileSync(process.argv[1], 'utf8')).osm || '') } catch { console.log('') }" "$IDX")
now=${CZ_NOW:-$(date -u +%s)}
if [ -n "$ts" ]; then age=$(( (now - $(date -u -d "$ts" +%s)) / 3600 )); else age=99999; fi
echo "OSM dati: ${ts:-nav} (pirms $age h; robeža $LIMIT_H h)"
run() { if [ -n "$DRY" ]; then echo "[dry-run] gh $*"; else gh "$@"; fi; }
num=
if [ -z "$DRY" ]; then num=$(gh issue list --state open --search "\"$TITLE\" in:title" --json number,title --jq "[.[] | select(.title == \"$TITLE\")][0].number // empty"); fi
url="${GITHUB_SERVER_URL:-https://github.com}/${GITHUB_REPOSITORY:-RicardsL7/cela-zimes}/actions/workflows/osm-data.yml"
if [ "$age" -ge "$LIMIT_H" ]; then
  body="@RicardsL7 Latvijas OSM dati (zīmes, stāvēšana, „Atrast tuvumā”) nav atjaunoti kopš **${ts:-nezināms}** (~$age h). Lietotne turpina strādāt ar šiem datiem, bet tie noveco.
Pēdējās palaišanas: $url — atver neizdevušos un skaties soli „Lejupielādē Latvijas OSM”. Šis issue aizvērsies pats, kad dati atkal atjaunosies."
  if [ -n "$num" ]; then run issue comment "$num" --body "$body"; else run issue create --title "$TITLE" --body "$body"; fi
  echo "::error::OSM dati nav atjaunoti $age h (> $LIMIT_H h) — 2 naktis pēc kārtas"
  exit 1
fi
if [ -n "$num" ]; then run issue close "$num" --comment "Dati atkal atjaunoti (${ts}) — aizveru."; fi
echo "Dati svaigi."
