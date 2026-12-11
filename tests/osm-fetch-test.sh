#!/usr/bin/env bash
# 09.12.2026: nakts OSM datu avoti un brīdinājums bez tīkla — curl un osmium aizstāti ar testa skriptiem.
#   bash tests/osm-fetch-test.sh   (izsauc tests/run.js; Windows — izlaiž)
# Pārbauda: Geofabrik → avots „geofabrik” un robeža saglabāta; Geofabrik nav → iepriekšējais izraksts + tieši vajadzīgās
# ikdienas izmaiņas (ne vairāk, ne mazāk) un jaunais laiks; bez iepriekšējā izraksta — kļūda; brīdinājums pēc 48 h.
set -uo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd)
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
fail=0; ok() { if eval "$1"; then echo "✓ $2"; else echo "✗ $2"; fail=1; fi; }
mkdir -p "$T/bin" "$T/web/replication/day/000/000"
# „Tīkls”: URL → fails $T/web/<ceļš>; FAIL_GEO=1 — Geofabrik nesasniedzams
cat > "$T/bin/curl" <<'EOF'
#!/usr/bin/env bash
out=; url=
while [ $# -gt 0 ]; do case "$1" in -o) out=$2; shift 2;; -A|--retry|--retry-delay|--connect-timeout) shift 2;; -*) shift;; *) url=$1; shift;; esac; done
[ -n "${FAIL_GEO:-}" ] && [[ "$url" == *geofabrik* ]] && exit 7
# V11: FAIL_GEO_N=n — pirmās n izraksta lejupielādes no Geofabrik neizdodas (skaitītājs $WEB/../geo_n)
if [ -n "${FAIL_GEO_N:-}" ] && [[ "$url" == *geofabrik*latest.osm.pbf ]]; then
  c=$(cat "$WEB/../geo_n" 2>/dev/null || echo 0); echo $((c + 1)) > "$WEB/../geo_n"; [ "$c" -lt "$FAIL_GEO_N" ] && exit 7
fi
f="$WEB/${url#*://*/}"
[ -f "$f" ] || exit 22
cp "$f" "$out"; echo "$url" >> "$WEB/../log"
EOF
# „osmium”: pbf faili ir teksts (ts=…, saturs=…)
cat > "$T/bin/osmium" <<'EOF'
#!/usr/bin/env bash
cmd=$1; shift
case "$cmd" in
  fileinfo)
    if [ "${1:-}" = -g ] || [ "${1:-}" = -e ]; then f=${@: -1}; sed -n 's/^ts=//p' "$f"; else grep -q '^ts=' "$1"; fi ;;
  apply-changes)
    in=$1; shift; out=; ch=()
    while [ $# -gt 0 ]; do case "$1" in -o) out=$2; shift 2;; --overwrite) shift;; *) ch+=("$1"); shift;; esac; done
    { cat "$in"; echo "changes=${ch[*]}"; } > "$out" ;;
  extract)
    out=; in=; hdr=; poly=
    while [ $# -gt 0 ]; do case "$1" in -o) out=$2; shift 2;; -p) poly=$2; shift 2;; -s) shift 2;; --overwrite) shift;; --output-header=*) hdr=${1#*=}; shift;; *) in=$1; shift;; esac; done
    { echo "ts=${hdr#osmosis_replication_timestamp=}"; grep -v '^ts=' "$in"; echo "poly=$(basename "$poly")"; } > "$out" ;;
esac
EOF
chmod +x "$T/bin/curl" "$T/bin/osmium"
st() { printf 'sequenceNumber=%s\ntimestamp=%s\n' "$1" "$(echo "$2" | sed 's/:/\\:/g')" > "$3"; }
R="$T/web/replication/day"
st 100 2026-12-09T00:00:00Z "$R/state.txt"
for d in 96:2026-12-05 97:2026-12-06 98:2026-12-07 99:2026-12-08 100:2026-12-09; do
  n=${d%%:*}; f=$(printf '%03d' "$n"); st "$n" "${d#*:}T00:00:00Z" "$R/000/000/$f.state.txt"; echo "diff $n" > "$R/000/000/$f.osc.gz"
done
mkdir -p "$T/web/europe"; printf 'ts=2026-12-08T21:21:32Z\nsaturs=geofabrik\n' > "$T/web/europe/latvia-latest.osm.pbf"; printf 'latvia\n1\n 1 2\nEND\nEND\n' > "$T/web/europe/latvia.poly"
export PATH="$T/bin:$PATH" WEB="$T/web" CZ_OSM_GEOFABRIK=https://x.geofabrik.test/europe/latvia CZ_OSM_REPL=https://planet.test/replication/day

cd "$T" && mkdir w1 && cd w1
GITHUB_ENV="$T/env1" CZ_OSM_CACHE=c bash "$ROOT/tools/osm-fetch.sh" auto > out.txt 2>&1; rc=$?
ok '[ $rc = 0 ] && grep -q "^OSM_SRC=geofabrik$" "$T/env1" && grep -q saturs=geofabrik lv.osm.pbf' 'Geofabrik — avots geofabrik'
ok '[ -s c/latvia.poly ] && grep -q saturs=geofabrik c/lv.osm.pbf' 'izraksts un robeža saglabāti rezervei'

cd "$T" && mkdir w2 && cd w2 && mkdir c && printf 'ts=2026-12-06T21:00:00Z\nsaturs=vecais\n' > c/lv.osm.pbf && cp "$T/web/europe/latvia.poly" c/
: > "$T/log"
FAIL_GEO=1 GITHUB_ENV="$T/env2" CZ_OSM_CACHE=c bash "$ROOT/tools/osm-fetch.sh" auto > out.txt 2>&1; rc=$?
ok '[ $rc = 0 ] && grep -q "^OSM_SRC=planet-diff$" "$T/env2"' 'Geofabrik nav — rezerve planet-diff'
ok 'grep -q "^changes=d_000000098.osc.gz d_000000099.osc.gz d_000000100.osc.gz$" lv.osm.pbf' 'tieši vajadzīgās izmaiņas, pēc kārtas (98–100; 97 jau iekšā): '"$(grep changes= lv.osm.pbf)"
ok '! grep -q "97.osc.gz\|96.osc.gz" "$T/log"' 'vecākas izmaiņas netiek lejupielādētas'
ok 'grep -q "^ts=2026-12-09T00:00:00Z$" lv.osm.pbf && grep -q "^poly=latvia.poly$" lv.osm.pbf && grep -q saturs=vecais c/lv.osm.pbf && grep -q changes= c/lv.osm.pbf' 'jaunais laiks, apgriezts pēc robežas, kešatmiņā atjaunots'

cd "$T" && mkdir w3 && cd w3
FAIL_GEO=1 CZ_OSM_CACHE=c CZ_OSM_GEO_WAIT=0 bash "$ROOT/tools/osm-fetch.sh" auto > out.txt 2>&1; rc=$?
ok '[ $rc != 0 ] && grep -q "iepriekšējā izraksta kešatmiņā nav" out.txt && [ "$(grep -c "Geofabrik vēlreiz" out.txt)" = 3 ]' 'bez iepriekšējā izraksta — 3 atkārtojumi, tad skaidra kļūda'

# V11: bez kešatmiņas Geofabrik uz brīdi nav (10.12.2026) — atkārtojums izdodas
cd "$T" && mkdir w5 && cd w5 && rm -f "$T/geo_n"
FAIL_GEO_N=2 GITHUB_ENV="$T/env5" CZ_OSM_CACHE=c CZ_OSM_GEO_WAIT=0 bash "$ROOT/tools/osm-fetch.sh" auto > out.txt 2>&1; rc=$?
ok '[ $rc = 0 ] && grep -q "^OSM_SRC=geofabrik$" "$T/env5" && [ "$(grep -c "Geofabrik vēlreiz" out.txt)" = 2 ] && [ -s c/lv.osm.pbf ]' 'V11: bez kešatmiņas — Geofabrik atkārtojums (3. mēģinājums) izdodas'
# Ar kešatmiņu — negaida, uzreiz rezerve
cd "$T" && mkdir w6 && cd w6 && mkdir c && printf 'ts=2026-12-08T00:00:00Z\n' > c/lv.osm.pbf && cp "$T/web/europe/latvia.poly" c/
FAIL_GEO=1 GITHUB_ENV="$T/env6" CZ_OSM_CACHE=c CZ_OSM_GEO_WAIT=999 timeout 20 bash "$ROOT/tools/osm-fetch.sh" auto > out.txt 2>&1; rc=$?
ok '[ $rc = 0 ] && ! grep -q "Geofabrik vēlreiz" out.txt && grep -q "^OSM_SRC=planet-diff$" "$T/env6"' 'ar kešatmiņu — negaida, uzreiz rezerve'

cd "$T" && mkdir w4 && cd w4 && mkdir c && printf 'ts=2026-11-20T00:00:00Z\n' > c/lv.osm.pbf && cp "$T/web/europe/latvia.poly" c/
FAIL_GEO=1 CZ_OSM_CACHE=c CZ_OSM_MAX_DAYS=3 bash "$ROOT/tools/osm-fetch.sh" auto > out.txt 2>&1; rc=$?
ok '[ $rc != 0 ] && grep -q "vecāks par 3 dienām" out.txt' 'pārāk vecs iepriekšējais izraksts — kļūda (nevis simtiem lejupielāžu)'

# Brīdinājums: 47 h — nekas; 49 h — issue (ar @pieminējumu) un kļūda
cd "$T" && printf '{"osm":"2026-12-07T21:21:32Z"}' > idx.json
NOW=$(date -u -d 2026-12-09T20:21:32Z +%s)
CZ_OSM_INDEX=idx.json CZ_NOW=$NOW bash "$ROOT/tools/osm-stale.sh" --dry-run > s1.txt 2>&1; rc=$?
ok '[ $rc = 0 ] && grep -q "Dati svaigi" s1.txt && ! grep -q "gh issue" s1.txt' '47 h — bez brīdinājuma'
CZ_OSM_INDEX=idx.json CZ_NOW=$((NOW + 7200)) bash "$ROOT/tools/osm-stale.sh" --dry-run > s2.txt 2>&1; rc=$?
ok '[ $rc != 0 ] && grep -q "\[dry-run\] gh issue create --title Nakts OSM dati nav atjaunoti 2 naktis pēc kārtas" s2.txt && grep -q "@RicardsL7" s2.txt' '49 h — issue ar @pieminējumu (e-pasts) un neizdevies darbs'
exit $fail
