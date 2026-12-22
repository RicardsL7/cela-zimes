#!/usr/bin/env bash
# Audits 21.12 Nr. 25: Playwright + Chromium CI darbos bez trešo pušu apt avotiem.
# Pamatcēlonis (16.12.2026): `playwright install --with-deps` palaiž `apt-get update` VISIEM runner avotiem; trešās puses avota
# (packages.microsoft.com) paraksts bija nederīgs → update krita → krita viss darbs, lai gan mums vajag tikai Ubuntu bibliotēkas
# Chromium vajadzībām. Tagad: 1) pārlūks — no Playwright CDN (bez apt); 2) trešo pušu avoti uz šo darbu nolikti malā (runner ir
# vienreizējs); 3) tikai Chromium atkarības no Ubuntu krātuvēm, ar atkārtojumiem pārejošām tīkla kļūmēm.
# Pārbaude bez sudo/apt: CZ_APT_DIR=<mape> CZ_DRY=1 bash tools/ci-browser.sh (tests/run.js „21.12 audits Nr. 25”).
set -euo pipefail
APT_DIR="${CZ_APT_DIR:-/etc/apt/sources.list.d}"
OFF_DIR="${CZ_APT_OFF:-${RUNNER_TEMP:-/tmp}/apt-sources-off}"
run() { if [ -n "${CZ_DRY:-}" ]; then echo "DRY: $*"; else "$@"; fi; }
SUDO=""; [ -z "${CZ_DRY:-}" ] && [ "$(id -u)" != 0 ] && SUDO="sudo"
retry() { local n=1; until "$@"; do [ "$n" -ge 3 ] && return 1; echo "Atkārto ($n/3): $*" >&2; n=$((n + 1)); sleep $((n * 10)); done; }

run retry npx playwright install chromium

mkdir -p "$OFF_DIR"
shopt -s nullglob
for f in "$APT_DIR"/*.list "$APT_DIR"/*.sources; do
  case "$(basename "$f")" in
    ubuntu.sources|ubuntu*.list) ;;                                    # oficiālās Ubuntu krātuves paliek
    *) echo "apt avots nolikts malā šim darbam: $(basename "$f")"; $SUDO mv "$f" "$OFF_DIR/" ;;
  esac
done
run retry npx playwright install-deps chromium           # Playwright pats izsauc sudo apt-get (update + install)
