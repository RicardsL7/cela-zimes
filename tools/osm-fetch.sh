#!/usr/bin/env bash
# Nakts OSM dati (osm-data.yml): Latvijas izraksts → lv.osm.pbf; avots → $GITHUB_ENV (OSM_SRC).
#   bash tools/osm-fetch.sh [auto|diff]
# 1) Geofabrik ikdienas izraksts (+ latvia.poly robeža) — kā līdz šim.
# 2) Rezerve (09.12.2026), ja Geofabrik no GitHub nav sasniedzams: iepriekšējais izraksts no Actions kešatmiņas ($CZ_OSM_CACHE)
#    + OpenStreetMap ikdienas izmaiņas (planet.openstreetmap.org/replication/day) → apgriež pēc tās pašas latvia.poly robežas.
#    (OpenStreetMap France Latvijas izrakstu vairs nepiedāvā — 09.12.2026 sarakstā europe/ tā nav, adrese atdeva 404.)
# 3) V11 (11.12.2026): ja iepriekšējā izraksta kešatmiņā nav (pirmā palaišana zarā, kešatmiņa izdzēsta) — Geofabrik mēģina vēl
#    $CZ_OSM_GEO_RETRIES reizes ik $CZ_OSM_GEO_WAIT s (10.12. Geofabrik no GitHub uz brīdi nebija sasniedzams, rezerves vēl nebija).
# „diff” — tikai rezerve (pārbaudei ar roku). Rīki: curl, osmium (osmium-tool); testā tos aizstāj (tests/osm-fetch-test.sh).
set -euo pipefail
MODE=${1:-auto}
CACHE=${CZ_OSM_CACHE:-osm-cache}
GEO=${CZ_OSM_GEOFABRIK:-https://download.geofabrik.de/europe/latvia}
REPL=${CZ_OSM_REPL:-https://planet.openstreetmap.org/replication/day}
GEO_RETRIES=${CZ_OSM_GEO_RETRIES:-3}       # V11: bez kešatmiņas — atkārtoti Geofabrik mēģinājumi
GEO_WAIT=${CZ_OSM_GEO_WAIT:-300}           #      pauze starp tiem (s); darba robeža 40 min
MAX_DAYS=${CZ_OSM_MAX_DAYS:-10}            # vecāks iepriekšējais izraksts — rezerve neder (kešatmiņa glabājas ≤ 7 d. bez lietošanas)
UA='cela-zimes-data/1 (github.com/RicardsL7/cela-zimes)'
mkdir -p "$CACHE"
get() { curl -fsSL --retry 3 --retry-delay 20 --retry-all-errors --connect-timeout 20 -A "$UA" -o "$2" "$1"; }
tsof() {   # izraksta laiks (galvene, citādi jaunākais objekts)
  local t; t=$(osmium fileinfo -g header.option.osmosis_replication_timestamp "$1" 2>/dev/null || true)
  [ -n "$t" ] || t=$(osmium fileinfo -e -g data.timestamp.last "$1")
  echo "$t"
}
statets() { sed -n 's/^timestamp=//p' "$1" | tr -d '\\'; }

src=
geofabrik() {
  if get "$GEO-latest.osm.pbf" lv.osm.pbf && osmium fileinfo lv.osm.pbf > /dev/null; then
    src=geofabrik
    if get "$GEO.poly" lv.poly.new && grep -q '^END' lv.poly.new; then mv lv.poly.new "$CACHE/latvia.poly"
    else echo "::warning::latvia.poly neielādējās — rezervei paliek iepriekšējā robeža"; fi
  else echo "Neizdevās: Geofabrik ($GEO-latest.osm.pbf)"; return 1; fi
}
if [ "$MODE" != diff ]; then
  geofabrik || true
  # V11: rezervei nav iepriekšējā izraksta — Geofabrik vēl dažas reizes ar pauzēm, pirms padoties
  if [ -z "$src" ] && { [ ! -s "$CACHE/lv.osm.pbf" ] || [ ! -s "$CACHE/latvia.poly" ]; }; then
    for i in $(seq 1 "$GEO_RETRIES"); do
      echo "Rezervei nav iepriekšējā izraksta — Geofabrik vēlreiz pēc $GEO_WAIT s ($i/$GEO_RETRIES)"
      sleep "$GEO_WAIT"
      if geofabrik; then break; fi
    done
  fi
fi

if [ -z "$src" ]; then
  if [ ! -s "$CACHE/lv.osm.pbf" ] || [ ! -s "$CACHE/latvia.poly" ]; then
    echo "::error::Geofabrik nav sasniedzams (arī pēc $GEO_RETRIES atkārtojumiem), un iepriekšējā izraksta kešatmiņā nav — rezerve nav iespējama"; exit 1
  fi
  old=$(tsof "$CACHE/lv.osm.pbf"); oldS=$(date -u -d "$old" +%s)
  echo "Rezerve: iepriekšējais izraksts $old + OpenStreetMap ikdienas izmaiņas ($REPL)"
  get "$REPL/state.txt" state.txt
  seq=$(sed -n 's/^sequenceNumber=//p' state.txt); newTs=$(statets state.txt)
  files=(); s=$seq; stTxt=state.txt
  # No jaunākās izmaiņas atpakaļ, līdz izmaiņa beidzas ne vēlāk kā iepriekšējais izraksts (tā jau ir iekšā)
  while [ "$(date -u -d "$(statets "$stTxt")" +%s)" -gt "$oldS" ]; do
    [ "${#files[@]}" -lt "$MAX_DAYS" ] || { echo "::error::Iepriekšējais izraksts vecāks par $MAX_DAYS dienām — rezerve neder"; exit 1; }
    p=$(printf '%09d' "$s"); d="$REPL/${p:0:3}/${p:3:3}/${p:6:3}"
    get "$d.osc.gz" "d_$p.osc.gz"
    files=("d_$p.osc.gz" "${files[@]}")
    s=$((s - 1)); p=$(printf '%09d' "$s"); stTxt="st_$p.txt"
    get "$REPL/${p:0:3}/${p:3:3}/${p:6:3}.state.txt" "$stTxt"
  done
  if [ "${#files[@]}" -eq 0 ]; then
    echo "::warning::Jaunu OpenStreetMap izmaiņu kopš $old nav"; cp "$CACHE/lv.osm.pbf" lv.osm.pbf
  else
    echo "Izmaiņas: ${files[*]} (līdz $newTs)"
    osmium apply-changes "$CACHE/lv.osm.pbf" "${files[@]}" -o merged.osm.pbf --overwrite
    # Izmaiņas ir visai pasaulei — apgriež pēc Latvijas robežas (tā pati, ko izmanto Geofabrik); laiks — izmaiņu beigas
    osmium extract -p "$CACHE/latvia.poly" -s smart merged.osm.pbf -o lv.osm.pbf --overwrite --output-header="osmosis_replication_timestamp=$newTs"
    rm -f merged.osm.pbf
  fi
  src=planet-diff
fi
osmium fileinfo lv.osm.pbf > /dev/null
cp lv.osm.pbf "$CACHE/lv.osm.pbf.new" && mv "$CACHE/lv.osm.pbf.new" "$CACHE/lv.osm.pbf"
echo "Avots: $src ($(tsof lv.osm.pbf))"
if [ -n "${GITHUB_ENV:-}" ]; then echo "OSM_SRC=$src" >> "$GITHUB_ENV"; fi
