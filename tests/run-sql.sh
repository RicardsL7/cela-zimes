#!/usr/bin/env bash
# Datubāzes testi (A08, A09): uzbūvē visu shēmu no supabase/*.sql tukšā lokālā PostgreSQL un palaiž visus SQL scenārijus.
# 2. daļa (A09): otra datubāze tieši pēc supabase/ORDER.txt — supabase/status.sql ir aktuāls un saka „VISS KĀRTĪBĀ”,
# vecie faili atsakās palaisties atkārtoti, jaunākie (22–26) palaižas atkārtoti bez izmaiņām.
# NEKAD nelaid pret Supabase / produkciju — skripts izveido un izdzēš datubāzi.
#
# Lietošana:   PGHOST=localhost PGUSER=postgres PGPASSWORD=… bash tests/run-sql.sh
# Vajag:       psql (PostgreSQL ≥ 15) ar superlietotāja tiesībām (izveido lomas authenticated / anon / service_role).
# Rezultāts:   izdrukā PASS / FAIL katram scenārijam; beigās „SQL testi: N izdevās, M neizdevās”; kods 1, ja kaut kas neizdevās.
set -u
cd "$(dirname "$0")/.."
DB="${CZ_TEST_DB:-cz_test}"
export PGDATABASE=postgres

# Shēmas faili tādā secībā, kādā tie palaisti produkcijā (katrs balstās uz iepriekšējiem), un scenāriji tajā vietā,
# kur tie rakstīti. Jaunu shēmas failu pievieno pirms scenārijiem, kas no tā atkarīgi.
# s: — shēmas fails (supabase/), t: — scenārijs (tests/), p: — paralēlais tests (2 sesijas)
STEPS=(
  s:rides.sql s:rides-2-chat-trip.sql s:rides-3-pay.sql s:rides-4-expire.sql s:rides-5-reoffer.sql s:rides-6-price.sql s:rides-7-account.sql
  s:radars.sql s:traffic.sql s:traffic-2-helpers.sql s:reports.sql
  s:rides-8-refund.sql s:rides-9-ratings.sql s:rides-10-declined.sql s:stats-f16.sql s:rides-11-paymark.sql s:rides-12-webhook.sql
  s:stats-2-f23.sql s:coins-1.sql s:coins-2-presence.sql
  s:rides-13-guard.sql s:rides-14-accept.sql s:rides-15-trip.sql s:rides-16-checkout.sql
  # Drošības labojumi jāvar palaist atkārtoti (A01–A04) — otrreiz
  s:rides-13-guard.sql s:rides-14-accept.sql s:rides-15-trip.sql s:rides-16-checkout.sql
  # Kopbraucienu scenāriji — katrs savā transakcijā (rollback), datubāzē neko neatstāj
  t:rides-guard-test.sql t:rides-accept-test.sql t:rides-trip-test.sql t:rides-checkout-test.sql
  p:rides-accept-parallel.sh
  # Monētu scenāriji atstāj datus; coins-test rakstīts pirms coins-3 (8 tēli), skins-test balstās uz coins-test pirkumiem
  t:coins-test.sql t:presence-test.sql
  s:coins-3-skins.sql
  t:skins-test.sql
  # A09: migrāciju uzskaite (palaižama atkārtoti)
  s:rides-17-migrations.sql s:rides-17-migrations.sql
  # A11: regulāra vecu datu tīrīšana (pg_cron — testos aizstājējs no supabase-stub.sql)
  s:cleanup-1.sql s:cleanup-1.sql
  t:cleanup-test.sql
  # A15: konta dzēšana — pārbaudes un anonīms brauciena ieraksts otram (palaižama atkārtoti)
  s:account-1-delete.sql s:account-1-delete.sql
  t:account-delete-test.sql
  # A16: citu braucēju punkti — atsevišķa izvēle, ~150 m, redz tikai braucot (palaižama atkārtoti)
  s:presence-2-privacy.sql s:presence-2-privacy.sql
  t:presence-privacy-test.sql
  # B02 (audits 2): atvērtie braucieni — šoferiem aptuveni, precīzi tikai pieņemtajam šoferim (palaižama atkārtoti)
  s:rides-18-open-privacy.sql s:rides-18-open-privacy.sql
  t:open-privacy-test.sql
  # B03 (audits 2): kopbrauciena maksa — ceļa izdevumu daļa (palaižama atkārtoti)
  s:rides-19-cost-share.sql s:rides-19-cost-share.sql
  t:cost-share-test.sql
  # B07 (audits 2): nelietotu anonīmu kontu dzēšana (palaižama atkārtoti)
  s:account-2-anon-cleanup.sql s:account-2-anon-cleanup.sql
  t:anon-cleanup-test.sql
  t:account-delete-test.sql
  # B08 (audits 2): radaru ziņojumi un balsis tikai ar kontu, viena balss no konta (palaižama atkārtoti)
  s:radars-2-votes.sql s:radars-2-votes.sql
  t:radar-votes-test.sql
  # B09 (audits 2): profilus (vārds, auto) redz tikai brauciena otra puse (palaižama atkārtoti)
  s:rides-20-profiles-privacy.sql s:rides-20-profiles-privacy.sql
  t:profiles-privacy-test.sql
  t:open-privacy-test.sql
  # B10 (audits 2): šofera Stripe kontu piesaista tikai ride-pay (service_role) (palaižama atkārtoti)
  s:rides-21-driver-accounts.sql s:rides-21-driver-accounts.sql
  t:driver-accounts-test.sql
  t:account-delete-test.sql
  t:anon-cleanup-test.sql
  # B12 (audits 2): lietotnes kļūdu pieraksts (palaižama atkārtoti)
  s:client-errors.sql s:client-errors.sql
  t:client-errors-test.sql
  # B17 (audits 2): ziņojumu balss no viena konta skaitās vienreiz (palaižama atkārtoti)
  s:reports-2-vote-once.sql s:reports-2-vote-once.sql
  # B17: uzvedības scenāriji (agrāk — SQL teksta pārbaudes tests/run.js)
  t:reports-test.sql t:ratings-stats-test.sql t:permissions-test.sql
  # B24 (audits 2): tabulu tiesības — tikai vajadzīgais, anon tabulām tieši netiek klāt (palaižama atkārtoti);
  # pēc tam vēlreiz atkārtojamie scenāriji, kas lieto lietotnes lomas (vienreizējie — 2. daļā, gala datubāzē)
  s:grants-1-tables.sql s:grants-1-tables.sql
  t:grants-test.sql
  t:rides-checkout-test.sql t:presence-privacy-test.sql t:open-privacy-test.sql t:cost-share-test.sql t:radar-votes-test.sql
  t:profiles-privacy-test.sql t:driver-accounts-test.sql t:client-errors-test.sql t:account-delete-test.sql
  t:anon-cleanup-test.sql t:cleanup-test.sql
  t:reports-test.sql t:ratings-stats-test.sql t:permissions-test.sql
  # Tarifs licencētiem pārvadātājiem (29.11.2026; palaižama atkārtoti); pēc tā — cenu un tiesību scenāriji vēlreiz
  s:fares-1-tariff.sql s:fares-1-tariff.sql
  t:fares-test.sql t:cost-share-test.sql t:grants-test.sql t:account-delete-test.sql
  # Lapsai 2 Mythic tērpi (29.11.2026; palaižama atkārtoti)
  s:skins-2-fox-mythic.sql s:skins-2-fox-mythic.sql
  # Otrā Mythic kārta — katram tēlam vēl 2 (29.11.2026; palaižama atkārtoti)
  s:skins-3-mythic-2.sql s:skins-3-mythic-2.sql
  # 2 tērpi nomainīti (bez latviskām tēmām), vecie paslēpti, īpašumi pārcelti (palaižama atkārtoti)
  s:skins-4-replace-2.sql s:skins-4-replace-2.sql
  t:skins-test.sql t:skins-replace-test.sql
  # Globālais audits K4: ziņojumi, radari, braucēju punkti visā pasaulē + limiti (palaižama atkārtoti); pēc tā — vecie scenāriji
  s:global-1-anywhere.sql s:global-1-anywhere.sql
  t:global-anywhere-test.sql t:reports-test.sql t:radar-votes-test.sql t:presence-privacy-test.sql t:grants-test.sql
  # Īpašnieka K4 pārskats (palaižamas atkārtoti): 1) radaru apgabals pāri antimeridiānam, 2) tuvākie centram, 3) skaitītājs,
  # 4) kļūdu kodi; pēc tām — radaru / tiesību scenāriji vēlreiz
  s:global-2-radar-area-wrap.sql s:global-2-radar-area-wrap.sql
  s:global-3-radar-area-nearest.sql s:global-3-radar-area-nearest.sql
  s:global-4-radar-counter.sql s:global-4-radar-counter.sql
  s:global-5-radar-error-codes.sql s:global-5-radar-error-codes.sql
  t:global-radar-test.sql t:global-anywhere-test.sql t:radar-votes-test.sql t:grants-test.sql
  # Z4: monētu diena pēc lietotāja joslas (pēc vietas serverī) + vecie monētu scenāriji
  s:global-6-coin-day-tz.sql s:global-6-coin-day-tz.sql
  t:global-coin-tz-test.sql t:grants-test.sql
  # Dienas veikals (itemshop, Nr. 49; palaižama atkārtoti): līmeņi, piedāvājums, pirkšana, sērija, apvienošana, atsaukšana;
  # pēc tā — monētu joslas un tiesību scenāriji vēlreiz
  s:shop-1-daily.sql s:shop-1-daily.sql
  t:shop-test.sql p:shop-buy-parallel.sh t:global-coin-tz-test.sql t:grants-test.sql
  # Z9: anonīmo kontu dzēšanas pārbaude (tools/anon-cleanup-check.sql) atbilst tam, ko dzēš cz_anon_cleanup()
  t:anon-cleanup-check-test.sql
  # A4 (Nr. 50; palaižama atkārtoti): jautājums par ziņojumu tikai pēc brauciena — garāmbraukšanas atzīme, atbilde stāvot ≤ 60 min
  s:reports-3-ask-after-drive.sql s:reports-3-ask-after-drive.sql
  t:ask-after-drive-test.sql t:grants-test.sql
  # A6: monētu krāpšanas aizsardzība (Nr. 51; palaižama atkārtoti): jauni konti, kontu pāri, īsi GPS lēcieni
  s:reports-4-coin-guard.sql s:reports-4-coin-guard.sql
  t:coin-guard-test.sql t:grants-test.sql
  # V6: kļūdu žurnāla aizsardzība (Nr. 52; palaižama atkārtoti): Origin, retāko aizvieto, pārpilde redzama
  s:client-errors-2-guard.sql s:client-errors-2-guard.sql
  t:client-errors-guard-test.sql t:grants-test.sql
  # B3: kopienas zīmju pārbaude (tikai stāvot) — Nr. 53; palaižama atkārtoti; pēc tā — veikala sērija un atmaksa (K4)
  s:signs-1-checks.sql s:signs-1-checks.sql
  t:sign-checks-test.sql t:global-coin-tz-test.sql t:grants-test.sql
  # V3: ziņojumi par policiju tikai atļautās valstīs (Nr. 54; palaižama atkārtoti); pēc tā — A6 un tiesību scenāriji
  s:reports-5-police-legal.sql s:reports-5-police-legal.sql
  t:police-legal-test.sql t:coin-guard-test.sql t:grants-test.sql
  # V10: veikala josla tikai no vietas (Nr. 55; palaižama atkārtoti)
  s:shop-2-tz-location.sql s:shop-2-tz-location.sql
  t:shop-tz-test.sql t:grants-test.sql
  # Z10 (Nr. 56, palaižama atkārtoti): sastrēgumu karte publiski tikai ar ≥ 3 mērījumiem
  s:traffic-3-min-samples.sql s:traffic-3-min-samples.sql
  t:traffic-k-test.sql
  # Nr. 57 (K5): ziņojumi par citu dalībnieku — 1 gads pēc izskatīšanas
  s:user-reports-2-retention.sql s:user-reports-2-retention.sql
  t:user-reports-retention-test.sql t:grants-test.sql
  # Nr. 58 („Braucieni”): „Pa ceļam” / „Taksis” nesajaucas; „Taksis” tikai valstīs ar licenču pārbaudi (LV); palaižama atkārtoti
  s:rides-22-kind.sql s:rides-22-kind.sql
  t:rides-kind-test.sql t:grants-test.sql
  # Audits 21.12 Nr. 20: atcelšana (58 → 57) datus nedzēš; atkārtoti palaižot — dati paliek
  t:rollback-keep-data-test.sql t:rides-kind-test.sql t:grants-test.sql
  # Nr. 59 (audits 21.12 Nr. 8): garāmbraukšanas atzīmes ≤ 2 h (cz_cleanup); palaižama atkārtoti
  s:reports-6-passes-cleanup.sql s:reports-6-passes-cleanup.sql
  t:passes-cleanup-test.sql t:grants-test.sql
  # Nr. 60 (audits 21.12 Nr. 15): presence_viewers ≤ 10 min; palaižama atkārtoti
  s:presence-3-viewers.sql s:presence-3-viewers.sql
  t:presence-viewers-test.sql t:passes-cleanup-test.sql t:grants-test.sql
  # Nr. 61 (audits 21.12 Nr. 18): anon izpilde tikai publiskajām funkcijām; šofera Stripe konts tikai serverim; palaižama atkārtoti
  s:grants-2-anon-exec.sql s:grants-2-anon-exec.sql
  t:anon-exec-test.sql t:rides-checkout-test.sql t:grants-test.sql
  # Nr. 62 (audits 21.12 Nr. 22): veikals bez konta — UTC, koordinātām netic; palaižama atkārtoti
  s:shop-3-anon-utc.sql s:shop-3-anon-utc.sql
  t:shop-anon-utc-test.sql t:grants-test.sql
  # Nr. 63 (audits 21.12 ieteikums Nr. 29): kļūdu tīrītājs — UUID; palaižama atkārtoti
  s:client-errors-3-uuid.sql s:client-errors-3-uuid.sql
  t:client-errors-uuid-test.sql t:grants-test.sql
  # Nr. 64 (audits 21.12 ieteikums Nr. 30): braucienu aptuvenā vieta metros; palaižama atkārtoti
  s:rides-23-coarse-metres.sql s:rides-23-coarse-metres.sql
  t:coarse-metres-test.sql t:grants-test.sql
  # Nr. 65 (audits 21.12 Nr. 7, lēmums A): automātiskā atmaksa — tikai pirms izbraukšanas laika vai šoferis; palaižama atkārtoti
  s:rides-24-refund-rule.sql s:rides-24-refund-rule.sql
  t:refund-rule-test.sql t:account-delete-test.sql t:anon-exec-test.sql t:grants-test.sql
  # Nr. 66 (audits 21.12 Nr. 27, lēmums A): account_closures — ne ilgāk par 90 dienām; palaižama atkārtoti
  s:account-3-closures-retention.sql s:account-3-closures-retention.sql
  t:closures-retention-test.sql t:presence-viewers-test.sql t:passes-cleanup-test.sql t:grants-test.sql
  # Nr. 67 (audits 21.12 Nr. 7, lēmums 23.12): šoferis nevar dzēst kontu, kamēr atcelts samaksāts brauciens nav atmaksāts / izskatīts; palaižama atkārtoti
  s:account-4-refund-review.sql s:account-4-refund-review.sql
  t:refund-review-test.sql t:refund-rule-test.sql t:account-delete-test.sql t:grants-test.sql
  # Nr. 68 (meklēšanas 3. slānis, lēmumi 24.12): lietotāju pievienotas vietas; palaižama atkārtoti
  s:places-1-user.sql s:places-1-user.sql
  t:user-places-test.sql t:account-delete-test.sql t:anon-exec-test.sql t:grants-test.sql
)

fail=0; pass=0
die() { echo "KĻŪDA: $*" >&2; exit 1; }
command -v psql >/dev/null || die "psql nav atrasts"

psql -X -q -v ON_ERROR_STOP=1 -c "drop database if exists \"$DB\"" -c "create database \"$DB\"" >/dev/null 2>&1 || die "neizdevās izveidot datubāzi $DB"
export PGDATABASE="$DB"
psql -X -q -v ON_ERROR_STOP=1 -f tests/sql/supabase-stub.sql >/dev/null || die "supabase-stub.sql"

run_test() {
  local t=$1 out p f e
  out=$(psql -X -v ON_ERROR_STOP=0 -f "tests/$t" 2>&1)
  p=$(grep -c 'NOTICE:  PASS' <<<"$out"); f=$(grep -c 'NOTICE:  FAIL' <<<"$out")
  e=$(grep -E '^psql:.*ERROR' <<<"$out" | wc -l)
  pass=$((pass + p)); fail=$((fail + f + e))
  if [ "$f" -eq 0 ] && [ "$e" -eq 0 ] && [ "$p" -gt 0 ]; then echo "  ✓ $t — $p"
  else
    echo "  ✗ $t — $p izdevās, $f neizdevās, $e kļūdas"
    grep -E 'NOTICE:  FAIL|ERROR' <<<"$out" | sed 's/^/      /' | head -20
    [ "$p" -eq 0 ] && fail=$((fail + 1))
  fi
}
run_parallel() {
  local out rc p f
  out=$(bash "tests/$1" "$DB" 2>&1); rc=$?
  p=$(grep -c '^PASS' <<<"$out"); f=$(grep -c '^FAIL' <<<"$out")
  pass=$((pass + p)); fail=$((fail + f))
  if [ $rc -eq 0 ] && [ "$p" -gt 0 ]; then echo "  ✓ $1 — $p"
  else echo "  ✗ $1"; sed 's/^/      /' <<<"$out"; [ "$f" -eq 0 ] && fail=$((fail + 1)); fi
}
for step in "${STEPS[@]}"; do
  kind=${step%%:*}; f=${step#*:}
  case $kind in
    s) out=$(psql -X -q -v ON_ERROR_STOP=1 -f "supabase/$f" 2>&1) || { echo "$out" | tail -5; die "shēma: $f"; }
       echo "  ✓ shēma: $f" ;;
    t) run_test "$f" ;;
    p) run_parallel "$f" ;;
  esac
done

PGDATABASE=postgres psql -X -q -c "drop database if exists \"$DB\"" >/dev/null 2>&1

# ---------- 2. daļa (A09): tieši produkcijas secībā (supabase/ORDER.txt) ----------
ok_()  { pass=$((pass + 1)); echo "  ✓ $1"; }
bad_() { fail=$((fail + 1)); echo "  ✗ $1"; [ -n "${2:-}" ] && sed 's/^/      /' <<<"$2" | head -15; }
ODB="${DB}_order"
export PGDATABASE=postgres
psql -X -q -v ON_ERROR_STOP=1 -c "drop database if exists \"$ODB\"" -c "create database \"$ODB\"" >/dev/null 2>&1 || die "neizdevās izveidot $ODB"
export PGDATABASE="$ODB"
psql -X -q -v ON_ERROR_STOP=1 -f tests/sql/supabase-stub.sql >/dev/null || die "supabase-stub.sql ($ODB)"
mapfile -t ORDER < <(grep -vE '^[[:space:]]*(#|$)' supabase/ORDER.txt | awk '{print $2}')
for f in "${ORDER[@]}"; do
  out=$(psql -X -q -v ON_ERROR_STOP=1 -f "supabase/$f" 2>&1) || { echo "$out" | tail -5; die "ORDER.txt: $f"; }
done
ok_ "ORDER.txt — visi ${#ORDER[@]} faili tukšā datubāzē pēc kārtas"
status_check() {   # $1 — gaidītais: ok | <teksts, kam jābūt rezultātā>
  local out; out=$(psql -X -q -At -F ' | ' -v ON_ERROR_STOP=1 -f supabase/status.sql 2>&1)
  if [ "$1" = ok ]; then [ "$out" = "VISS KĀRTĪBĀ | datubāze atbilst supabase/ORDER.txt | " ] && return 0
  else grep -qF "$1" <<<"$out" && return 0; fi
  echo "$out"; return 1
}
gen=$(bash tests/gen-status.sh 2>&1) && [ "$gen" = "$(cat supabase/status.sql)" ] && ok_ "supabase/status.sql ir aktuāls" \
  || bad_ "supabase/status.sql nav aktuāls — palaid: PGDATABASE=<uzbūvēta datubāze> bash tests/gen-status.sh > supabase/status.sql" "$(diff <(echo "$gen") supabase/status.sql | head -10)"
out=$(status_check ok) && ok_ "status.sql: VISS KĀRTĪBĀ" || bad_ "status.sql atrada problēmas" "$out"
# Ielīmējot SQL Editor no Windows, funkciju tekstā nonāk \r (CRLF) — tā pati funkcija, status.sql to neuzskata par citu versiju
vp=$(sed -n '/^create or replace function public.cz_valid_point/,/false) \$\$;$/p' supabase/global-1-anywhere.sql)
psql -X -q -v ON_ERROR_STOP=1 -c "$(sed 's/$/\r/' <<<"$vp")" >/dev/null 2>&1
crs=$(psql -X -q -At -c "select position(E'\\r' in prosrc) > 0 from pg_proc where proname = 'cz_valid_point'")
out=$(status_check ok) && [ "$crs" = t ] && ok_ "status.sql: funkcija ar Windows rindu beigām (CRLF) — VISS KĀRTĪBĀ" || bad_ "status.sql: CRLF funkcijā" "crs=$crs $out"
psql -X -q -v ON_ERROR_STOP=1 -c "$vp" >/dev/null 2>&1
last="${ORDER[${#ORDER[@]}-1]}"
for f in "${ORDER[@]:21}"; do   # 22–…: drošības labojumi, uzskaite, tīrīšana — drīkst palaist atkārtoti
  # Faili ar cz_migration_begin (27–…) — atkārtoti tikai pēdējais; vecākie atsakās (MIGRATIONS.md: „kamēr nav jaunāku”)
  if grep -q "^select public.cz_migration_begin(" "supabase/$f" && [ "$f" != "$last" ]; then
    out=$(psql -X -q -v ON_ERROR_STOP=1 -f "supabase/$f" 2>&1)
    if [ $? -ne 0 ] && grep -q "atkārtoti to palaist nedrīkst" <<<"$out"; then ok_ "atkārtoti: $f atsakās (ir jaunāks)"
    else bad_ "atkārtoti: $f NEatteicās, lai gan ir jaunāks fails" "$out"; fi
    continue
  fi
  # 22.12 (Nr. 65): vecs fails ar aizsardzību (cz_migrations where seq > N) — atsakās, ja jaunāks to pārraksta
  if grep -qE "cz_migrations where seq > [0-9]+\)" "supabase/$f"; then
    out=$(psql -X -q -v ON_ERROR_STOP=1 -f "supabase/$f" 2>&1)
    if [ $? -eq 0 ] || grep -q "atkārtoti to palaist nedrīkst" <<<"$out"; then ok_ "atkārtoti: $f (vai atsakās — ir jaunāks)"
    else bad_ "atkārtoti: $f" "$out"; fi
    continue
  fi
  out=$(psql -X -q -v ON_ERROR_STOP=1 -f "supabase/$f" 2>&1) && ok_ "atkārtoti: $f" || bad_ "atkārtoti: $f" "$out"
done
out=$(status_check ok) && ok_ "status.sql pēc atkārtošanas: VISS KĀRTĪBĀ" || bad_ "status.sql pēc atkārtošanas" "$out"
for f in $(grep -lE "cz_migrations where seq > [0-9]+\)" supabase/*.sql); do   # vecie faili ar aizsardzību
  out=$(psql -X -q -v ON_ERROR_STOP=1 -f "$f" 2>&1)
  if [ $? -ne 0 ] && grep -q "atkārtoti to palaist nedrīkst" <<<"$out"; then ok_ "aizsardzība: $(basename "$f") atsakās"
  else bad_ "aizsardzība: $(basename "$f") NEatteicās" "$out"; fi
done
out=$(status_check ok) && ok_ "status.sql pēc atteikumiem: nekas nav mainījies" || bad_ "status.sql pēc atteikumiem" "$out"
# B24 (audits 2): vienreizējie kopbraucienu scenāriji (atstāj datus, tāpēc 1. daļā atkārtot nevar) — vēlreiz gala datubāzē,
# kur lietotnes lomām ir tikai grants-1-tables.sql tiesības: lietotnes ceļi strādā, nekas neatsakās ar „permission denied”
for t in rides-guard-test.sql rides-accept-test.sql rides-trip-test.sql rides-checkout-test.sql grants-test.sql; do run_test "$t"; done
DB="$ODB" run_parallel rides-accept-parallel.sh
out=$(status_check ok) && ok_ "status.sql pēc scenārijiem: VISS KĀRTĪBĀ" || bad_ "status.sql pēc scenārijiem" "$out"
# B18 (audits 2): maksājumu pārbaudes vaicājumi — darbojas uz gala shēmas un TIKAI LASA (tikai lasīšanas transakcijā)
if out=$(PGOPTIONS='-c default_transaction_read_only=on' psql -X -q -At -v ON_ERROR_STOP=1 -f tools/anon-cleanup-check.sql 2>&1) \
   && [ "$(grep -c '|' <<<"$out")" -eq 11 ]; then ok_ "Z9: tools/anon-cleanup-check.sql — 11 rindas, tikai lasa"
else bad_ "Z9: tools/anon-cleanup-check.sql" "$out"; fi
for f in tools/pay-check.sql tools/pay-recent.sql; do
  if out=$(PGOPTIONS='-c default_transaction_read_only=on' psql -X -q -At -v ON_ERROR_STOP=1 -f "$f" 2>&1); then
    if [ "$f" = tools/pay-check.sql ] && [ "$(grep -c '|' <<<"$out")" -ne 8 ]; then bad_ "B18: $f — nav 8 pārbaudes rindu" "$out"
    else ok_ "B18: $f — darbojas, tikai lasa"; fi
  else bad_ "B18: $f" "$out"; fi
done
# B13 (audits 2): atjaunošanas mēģinājums — kopija (pg_dump) → jauna datubāze → status.sql un rindu skaits sakrīt;
# pazaudēti pg_cron darbi → tools/restore-cron.sql tos atjauno (lokāli pg_cron aizstājējs — bez „create extension”)
psql -X -q -v ON_ERROR_STOP=1 -c "insert into auth.users (id) values ('00000000-0000-0000-0000-0000000b1301')" \
  -c "insert into public.profiles (id, name) values ('00000000-0000-0000-0000-0000000b1301', 'B13')" >/dev/null 2>&1 || true
cnt_before=$(psql -X -q -At -v ON_ERROR_STOP=1 -f tools/backup-counts.sql 2>&1)
RDB="${DB}_restore"
PGDATABASE=postgres psql -X -q -v ON_ERROR_STOP=1 -c "drop database if exists \"$RDB\"" -c "create database \"$RDB\"" >/dev/null 2>&1 || die "neizdevās izveidot $RDB"
if out=$(pg_dump --no-owner "$ODB" 2>&1 | psql -X -q -v ON_ERROR_STOP=1 -d "$RDB" 2>&1); then
  out=$(PGDATABASE="$RDB" status_check ok) && ok_ "B13: atjaunots no kopijas — status.sql: VISS KĀRTĪBĀ" || bad_ "B13: atjaunotā datubāze" "$out"
  cnt_after=$(PGDATABASE="$RDB" psql -X -q -At -v ON_ERROR_STOP=1 -f tools/backup-counts.sql 2>&1)
  if [ "$cnt_before" = "$cnt_after" ] && grep -q '^public\.profiles|[1-9]' <<<"$cnt_after" && grep -q '^auth\.users|[1-9]' <<<"$cnt_after"; then
    ok_ "B13: backup-counts.sql — rindu skaits sakrīt ($(wc -l <<<"$cnt_after") tabulas)"
  else bad_ "B13: rindu skaits atšķiras" "$(diff <(echo "$cnt_before") <(echo "$cnt_after"))"; fi
  PGDATABASE="$RDB" psql -X -q -c "delete from cron.job" >/dev/null
  out=$(PGDATABASE="$RDB" status_check "nav ieplānots (pg_cron)") && ok_ "B13: status.sql pamana pazaudētus pg_cron darbus" || bad_ "B13: status.sql nepamanīja cron" "$out"
  out=$(grep -v '^create extension' tools/restore-cron.sql | PGDATABASE="$RDB" psql -X -q -v ON_ERROR_STOP=1 2>&1 >/dev/null) \
    && out=$(grep -v '^create extension' tools/restore-cron.sql | PGDATABASE="$RDB" psql -X -q -v ON_ERROR_STOP=1 2>&1 >/dev/null) \
    && out=$(PGDATABASE="$RDB" status_check ok) && ok_ "B13: tools/restore-cron.sql (2×) → VISS KĀRTĪBĀ" || bad_ "B13: restore-cron.sql" "$out"
else bad_ "B13: pg_dump → atjaunošana neizdevās" "$out"; fi
PGDATABASE=postgres psql -X -q -c "drop database if exists \"$RDB\"" >/dev/null 2>&1
psql -X -q -c "delete from public.profiles where id = '00000000-0000-0000-0000-0000000b1301'" -c "delete from auth.users where id = '00000000-0000-0000-0000-0000000b1301'" >/dev/null 2>&1 || true
# Globālais audits (Nr. 43–…): katrai migrācijai ir atcelšana supabase/rollback/<fails>-rollback.sql. Pārbaude visai ķēdei:
# vecāka atcelšana atsakās, kamēr ir jaunāki; no jaunākā uz Nr. 43 — katra atceļ savu numuru un otrreiz atsakās; pēc visām —
# vecās funkcijas (Londona → outside_latvia); tad visas atkal pēc kārtas → VISS KĀRTĪBĀ, Londonā var ziņot.
psql -X -q -c "insert into auth.users (id) values ('00000000-0000-0000-0000-0000000c4301') on conflict do nothing" >/dev/null 2>&1
k4() { psql -X -q -At -v ON_ERROR_STOP=0 -c "select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000c4301', false)" \
         -c "set role authenticated" -c "$1" 2>&1; }
mapfile -t RBS < <(grep -vE '^[[:space:]]*(#|$)' supabase/ORDER.txt | awk '$1 >= 43 {print $1 " " $2}' | sort -rn)
if [ "${#RBS[@]}" -gt 1 ]; then
  oldest="${RBS[${#RBS[@]}-1]#* }"
  out=$(psql -X -q -v ON_ERROR_STOP=1 -f "supabase/rollback/${oldest%.sql}-rollback.sql" 2>&1)
  [ $? -ne 0 ] && grep -q "jaunāki faili" <<<"$out" && ok_ "atcelšana: ${oldest} atsakās (ir jaunāki)" || bad_ "atcelšana: ${oldest} NEatteicās" "$out"
fi
chain_ok=1
for x in "${RBS[@]}"; do
  n=${x%% *}; f=${x#* }; rbf="supabase/rollback/${f%.sql}-rollback.sql"
  [ -f "$rbf" ] || { bad_ "atcelšana: trūkst $rbf"; chain_ok=0; continue; }
  if ! out=$(psql -X -q -v ON_ERROR_STOP=1 -f "$rbf" 2>&1); then bad_ "atcelšana: $f" "$out"; chain_ok=0; continue; fi
  [ "$(psql -X -q -At -c 'select max(seq) from cz_migrations')" = "$((n - 1))" ] || { bad_ "atcelšana: $f — Nr. $n nav izņemts"; chain_ok=0; }
  out=$(psql -X -q -v ON_ERROR_STOP=1 -f "$rbf" 2>&1); [ $? -ne 0 ] && grep -q "nav palaists" <<<"$out" || { bad_ "atcelšana: $f otrreiz NEatteicās" "$out"; chain_ok=0; }
  if [ "$f" = global-5-radar-error-codes.sql ]; then
    grep -q "pieteikšanās" <<<"$(psql -X -q -At -v ON_ERROR_STOP=0 -c "select set_config('request.jwt.claim.sub', '', false)" -c "set role authenticated" -c "select radar_report('[]')" 2>&1)" \
      || { bad_ "atcelšana Nr. 47: radar_report kļūda nav atjaunota"; chain_ok=0; }
  fi
done
[ "$chain_ok" = 1 ] && ok_ "atcelšana: visa ķēde ${#RBS[@]} faili (no jaunākā uz Nr. 43) — katra atceļ savu numuru, otrreiz atsakās"
o2=$(k4 "select report_create('police', 51.5072, -0.1276)")
grep -q outside_latvia <<<"$o2" && [ "$(psql -X -q -At -c 'select max(seq) from cz_migrations')" = 42 ] \
  && ok_ "atcelšana: pēc visām — vecās funkcijas (Londona → outside_latvia), pēdējais Nr. 42" || bad_ "atcelšana: vecās funkcijas nav atjaunotas" "$o2"
for ((i=${#RBS[@]}-1; i>=0; i--)); do f=${RBS[$i]#* }; out=$(psql -X -q -v ON_ERROR_STOP=1 -f "supabase/$f" 2>&1) || bad_ "atkal: $f" "$out"; done
out=$(status_check ok) && grep -q '"merged"' <<<"$(k4 "select report_create('police', 51.5072, -0.1276)")" \
  && ok_ "atcelšana: visas atkal pēc kārtas → VISS KĀRTĪBĀ, Londonā var ziņot" || bad_ "atkārtota palaišana pēc atcelšanas" "$out"
psql -X -q -c "delete from reports where user_id = '00000000-0000-0000-0000-0000000c4301'" -c "delete from auth.users where id = '00000000-0000-0000-0000-0000000c4301'" >/dev/null 2>&1
out=$(PGOPTIONS='-c cz.allow_rerun=on' psql -X -q -v ON_ERROR_STOP=1 -f supabase/rides-2-chat-trip.sql 2>&1) || bad_ "piespiedu atkārtošana (cz.allow_rerun)" "$out"
out=$(status_check "ride_driver_update(oid uuid, p_trip text, p_lat double precision, p_lng double precision, p_heading real) | cita versija") \
  && ok_ "status.sql pamana vecu funkcijas versiju (rides-2 pēc rides-15)" || bad_ "status.sql nepamanīja vecu versiju" "$out"
PGDATABASE=postgres psql -X -q -c "drop database if exists \"$ODB\"" >/dev/null 2>&1
echo
echo "SQL testi: $pass izdevās, $fail neizdevās"
[ "$fail" -eq 0 ]
