# Datubāze: migrācijas, pārbaude, atjaunošana (audits A09)

Datubāze ir Supabase (PostgreSQL). Shēmu maina tikai SQL faili šajā mapē, ko īpašnieks palaiž
**Supabase → SQL Editor** (ielīmē visu failu → Run). Lietotne (pārlūks) shēmu mainīt nevar.

- **`ORDER.txt`** — vienīgais pareizais secības saraksts (numurs + fails). Tukšā datubāzē palaiž visus pēc kārtas.
- **`status.sql`** — tikai lasošs vaicājums: vai datubāze sakrīt ar repozitoriju. Ģenerēts (nelabo ar roku).
- **`rides-17-migrations.sql`** — tabula `cz_migrations` (kurš fails palaists un kad) un aizsardzība pret vecu failu
  atkārtotu palaišanu.
- Automātiskā pārbaude: `tests/run-sql.sh` (arī GitHub Actions „Testi”) katrai izmaiņai uzbūvē datubāzi no nulles
  pēc `ORDER.txt`, pārbauda, ka `status.sql` ir aktuāls un saka „VISS KĀRTĪBĀ”, un ka vecie faili atsakās palaisties.

## Faili

„Atkārtot” — vai failu drīkst palaist vēlreiz, kad jau palaisti jaunāki. Pārbaudīts automātiski: katru failu palaižot
atkārtoti pilnā datubāzē un salīdzinot visas funkcijas, politikas, trigerus, tiesības un kolonnas.
**Aizsargāts** — fails pats atsakās, ja `cz_migrations` rāda, ka jau palaisti jaunāki (pēc `rides-17`).

| Nr. | Fails | Ko dara | Atkārtot |
|---:|---|---|---|
| 1 | rides.sql | kopbraucieni: profili, kontakti, pieprasījumi, piedāvājumi, RLS | jā (nemaina) |
| 2 | rides-2-chat-trip.sql | čats, brauciena gaita | **nē — aizsargāts** (vecs `ride_driver_update`, atceltu A03) |
| 3 | rides-3-pay.sql | kartes maksājumi (Stripe Connect) | **nē — aizsargāts** (vecas cenu funkcijas) |
| 4 | rides-4-expire.sql | novecojušu braucienu tīrīšana | jā (nemaina) |
| 5 | rides-5-reoffer.sql | atkārtots piedāvājums | jā (nemaina) |
| 6 | rides-6-price.sql | cena | jā (nemaina) |
| 7 | rides-7-account.sql | piekrišanas, kontu apvienošana un dzēšana | **nē — aizsargāts** |
| 8 | radars.sql | kopīgie radari | **nē — aizsargāts** |
| 9 | traffic.sql | sastrēgumu karte | **nē — aizsargāts** |
| 10 | traffic-2-helpers.sql | „Šobrīd palīdz: N” | **nē — aizsargāts** |
| 11 | reports.sql | ziņojumi uz ceļa | **nē — aizsargāts** (atkārtoti arī krīt ar kļūdu) |
| 12 | rides-8-refund.sql | atmaksas | **nē — aizsargāts** |
| 13 | rides-9-ratings.sql | vērtējumi, vēsture | **nē — aizsargāts** |
| 14 | rides-10-declined.sql | noraidītie piedāvājumi | jā (nemaina) |
| 15 | stats-f16.sql | statistika | **nē — aizsargāts** |
| 16 | rides-11-paymark.sql | maksājuma statusa pieraksts | jā (nemaina) |
| 17 | rides-12-webhook.sql | Stripe notikumu uzskaite | jā (nemaina) |
| 18 | stats-2-f23.sql | statistika 2 | jā (nemaina) |
| 19 | coins-1.sql | ziņojumu apstiprinājumi, monētas, Garāža | **nē — aizsargāts** (atkārtoti krīt ar kļūdu) |
| 20 | coins-2-presence.sql | citi braucēji kartē | jā (nemaina) |
| 21 | coins-3-skins.sql | tēli | jā (nemaina) |
| 22 | rides-13-guard.sql | A01: dalībniekus nevar nomainīt | jā |
| 23 | rides-14-accept.sql | A02: pieņemšana vienā transakcijā | jā |
| 24 | rides-15-trip.sql | A03: gaita tikai uz priekšu | jā |
| 25 | rides-16-checkout.sql | A04: viena maksājuma lapa | jā |
| 26 | rides-17-migrations.sql | A09: migrāciju uzskaite | jā |
| 27 | cleanup-1.sql | A11: vecu datu tīrīšana ik 5 min (pg_cron), uzraudzība | **nē — aizsargāts** (pēc 28) |
| 28 | account-1-delete.sql | A15: konta dzēšana — pārbaudes; otram dalībniekam paliek anonīms brauciena ieraksts | **nē — aizsargāts** (pēc 29) |
| 29 | presence-2-privacy.sql | A16: citu braucēju punkti — atsevišķa izvēle, ~150 m, redz tikai braucot ≤ 15 km | **nē — aizsargāts** (pēc 30) |
| 30 | rides-18-open-privacy.sql | B02: atvērtie braucieni šoferiem aptuveni (~1 km, bez vārda/adreses/piezīmes) | **nē — aizsargāts** (pēc 31) |
| 31 | rides-19-cost-share.sql | B03: kopbrauciena maksa ≤ ceļa izmaksas (attālums × 1,3 × 12 c/km, ≥ 2 €) | **nē — aizsargāts** (pēc 32) |
| 32 | account-2-anon-cleanup.sql | B07: anonīmi konti, kas 180 d. nav pieslēgušies, tiek dzēsti katru nakti | **nē — aizsargāts** (pēc 33) |
| 33 | radars-2-votes.sql | B08: radaru ziņojumi un „nav radara” tikai ar kontu, viena balss no konta, limiti; balsis 30 d. | **nē — aizsargāts** (pēc 34) |
| 34 | rides-20-profiles-privacy.sql | B09: profilu (vārds, auto) redz tikai brauciena otra puse, ne visi lietotāji | **nē — aizsargāts** (pēc 35) |
| 35 | rides-21-driver-accounts.sql | B10: šofera Stripe kontu piesaista tikai ride-pay (service_role); klients neraksta | **nē — aizsargāts** (pēc 36) |
| 36 | client-errors.sql | B12: lietotnes kļūdu pieraksts (client_error), saraksts admin.html, 30 d. | **nē — aizsargāts** (pēc 37) |
| 37 | reports-2-vote-once.sql | B17: ziņojuma balss no viena konta skaitās vienreiz (viens konts vairs nevar paslēpt ziņojumu) | **nē — aizsargāts** (pēc 38) |
| 38 | grants-1-tables.sql | B24: tabulu tiesības — lietotnei tikai vajadzīgais (anon tabulām tieši — nekas, nekur TRUNCATE); jaunām tabulām automātisku tiesību nav | **nē — aizsargāts** (pēc 39) |
| 39 | fares-1-tariff.sql | Tarifs licencētiem pārvadātājiem (iekāpšana + km + min); licences iesniegšana / apstiprināšana; bez licences — izdevumu griesti kā līdz šim | jā (kamēr nav jaunāku) |
| 40 | skins-2-fox-mythic.sql | Garāža: lapsai 2 Mythic tērpi — „Deviņastu lapsa” (1200) un „Ziemeļblāzma” (1500); tagad katram tēlam 10 dizaini | jā |
| 41 | skins-3-mythic-2.sql | Garāža: otrā Mythic kārta — katram no 8 tēliem vēl 2 tērpi (2000 / 2500): lava, mežs, neons, sakura, zibens, kristāls, okeāns, konfektes, spoki, Jāņi (Jāņu tēmas — nomainītas ar Nr. 42) | jā |
| 42 | skins-4-replace-2.sql | Garāža: „Jāņu lapsa” → „Saules lapsa”, „Jāņu pūce” → „Mehāniskā pūce” (bez latviskām tēmām); vecie paslēpti (`active = false`, nedzēš), īpašumi un uzvilktie pārcelti | jā |
| 43 | global-1-anywhere.sql | **Globālais audits K4:** ziņojumi, radari un citu braucēju punkti visā pasaulē (bija tikai Latvijas taisnstūris); `cz_valid_point`, `cz_lng_delta`, `report_dist_m` pāri antimeridiānam; `radar_list_area` (apgabals ≤ 3° × 8°); limiti: ≤ 40 ziņojumi diennaktī no konta, servera aizsardzība (> 600/min → `busy`), radari ≤ 300 000 kopā, ≤ 3000 jauni stundā; RLS pārbaude. Atcelšana — `rollback/global-1-anywhere-rollback.sql` | jā |
| 44 | global-2-radar-area-wrap.sql | `radar_list_area` pāri antimeridiānam (rietumu mala > austrumu, garums > 180 — normalizē, `cz_lng_norm`); Fidži vairs nav tukšs. Atcelšana — `rollback/global-2-radar-area-wrap-rollback.sql` | jā |
| 45 | global-3-radar-area-nearest.sql | `radar_list_area` kārto pēc attāluma no apgabala centra (blīvā apgabalā > 5000 — atgriežas tuvākie braucējam). Atcelšana — `rollback/global-3-radar-area-nearest-rollback.sql` | jā |
| 46 | global-4-radar-counter.sql | `cz_counters` + `radar_signs` trigeri (INSERT / DELETE / TRUNCATE) — `radar_report` vairs neskaita visu tabulu; daļējais indekss `radar_votes_created_at`. Atcelšana — `rollback/global-4-radar-counter-rollback.sql` | jā |
| 47 | global-5-radar-error-codes.sql | `radar_report` / `radar_bad` kļūdas kā kodi (`no_auth`, `bad_input`) — lietotne tulko. Atcelšana — `rollback/global-5-radar-error-codes-rollback.sql` | jā |
| 48 | global-6-coin-day-tz.sql | **Z4:** monētu diena pēc lietotāja joslas, ko nosaka serveris pēc ziņojuma vietas (`cz_tz_at`: Latvija + 10 km — vienmēr Europe/Riga; citur 0,5° režģis no tz-lookup); joslas maiņa ≤ reizi 7 dienās, maiņa skaitītāju nenodzēš. Atcelšana — `rollback/global-6-coin-day-tz-rollback.sql` | jā |
| 49 | shop-1-daily.sql | **Dienas veikals (itemshop, 1. posms):** retuma līmeņi datos (`shop_rarities`: Parasts 150–300, Rets 400–700, Epic 900–1500, Leģendārs 2000+), `skins.tier` + trigeris (cena līmeņa diapazonā); cenas bez pieauguma (350 → 300, 750 / 800 → 700), starpība agrākajiem pircējiem (`coin_ledger` `refund`); dienas piedāvājums 1 + 5, vienāds visiem, maiņa lietotāja vietējā pusnaktī (`shop_get`, `shop_days`, slepena sēkla); pirkt tikai šodienas piedāvājumā (`shop_buy` ar `request_id`; vecais `skin_buy` — tas pats); dienas sērija +5…+50 (`streak_checkin`); `wallet_merge` — sērijas monētas tikai no viena (lielākā) konta; atsaukšana `admin_purchase_refund`. Atcelšana — `rollback/shop-1-daily-rollback.sql` | jā |
| 50 | reports-3-ask-after-drive.sql | **A4 (audits 09.12):** par citu ziņojumiem jautā tikai PĒC brauciena. Braucot — `report_pass` (garāmbraukšanas atzīme `report_passes`: ziņojums, lietotājs, laiks, ātrums, virziens — bez koordinātām; pārbaudes kā agrāk atbildei: tuvumā, 5–220 km/h, virziens, GPS); `report_confirm` (tas pats paraksts) — tikai stāvot (≤ 3 km/h vai nav zināms) un ≤ 60 min pēc garāmbraukšanas (`not_stopped`, `not_passed`, `too_late`); „JĀ” pagarina no garāmbraukšanas brīža; atzīmes > 2 h dzēš. Monētas kā līdz šim. Atcelšana — `rollback/reports-3-ask-after-drive-rollback.sql` | jā |
| 51 | reports-4-coin-guard.sql | **A6 (audits 09.12):** monētu krāpšana — monētas par atbildi un autora bonuss tikai kontiem ≥ 7 dienas; kontu pāris (atbildētājs → autors) ≤ 3 reizes 7 dienās (`report_coin_pairs`, 7 d., nakts tīrīšana `cz-report-pairs`); jauna konta „JĀ” neskaitās (`report_votes.counted`), „NĒ” — skaitās; `report_pass` — arī GPS lēcieni > 300 m ar > 250 km/h. Atcelšana — `rollback/reports-4-coin-guard-rollback.sql` | jā |
| 52 | client-errors-2-guard.sql | **V6 (audits 09.12):** kļūdu žurnālu nevar piepildīt — `client_error` caur API tikai ar lietotnes Origin (growlab.cc, preview, localhost); kad dienā 300 kļūdu, jauna aizvieto retāko (Space-Saving, `n_base` — mantotais skaits; īstais = n − n_base); kopsavilkuma rinda (`pinned`) rāda pārpildi; `admin_client_errors` + `n_base`. Personas dati netiek glabāti. Atcelšana — `rollback/client-errors-2-guard-rollback.sql` | jā |
| 53 | signs-1-checks.sql | **B3:** kopienas zīmju pārbaude — tikai konti ar apstiprinātu e-pastu, ≥ 7 dienas veci (K3); drošības zīmes nekad `hidden` (K3); tikai stāvot (≤ 3 km/h), ≤ 80 m no zīmes, ≤ 20 dienā, viena zīme ≤ reizi 30 d., GPS lēciena pārbaude; monētas (2) tikai pēc ≥ 2 citu tādas pašas atbildes; statuss `hidden` (≥ 3 pret, ≥ 70 %) / `community` (≥ 5 ✅ no trust ≥ 0,8); `sign_check_list` kartei (anon); atbildes glabā 12 mēn. Atcelšana — `rollback/signs-1-checks-rollback.sql` | jā |
| 54 | reports-5-police-legal.sql | **V3 (audits 11.12):** ziņojumi par policiju (`police`, `police-hidden`) tikai valstīs, kur tie atļauti — LV, LT, SE, NL, LU, CZ, ES (+ Kanāriju salas), GB, US, CA (`data/countries.js` → `cz_police_rings`, ģenerē `node tools/build-police-regions.mjs`; `cz_police_ok`); citur `report_create` → `police_not_allowed`. Saraksts mainās → dati jāģenerē un jāpalaiž jauna migrācija. Atcelšana — `rollback/reports-5-police-legal-rollback.sql` | jā |
| 55 | shop-2-tz-location.sql | **V10 (audits 14.12):** veikala josla tikai no atrašanās vietas — `shop_get(p_tz, p_lat, p_lng)`: `cz_tz_at` (Nr. 48); konts — `wallet_tz_note` (pirmā reize uzreiz, maiņa reizi 7 dienās), bez vietas — saglabātā josla; bez konta — vietas josla vai UTC. Ierīces `p_tz` netiek lietots; `shop_tz_init` izdzēsts. Atcelšana — `rollback/shop-2-tz-location-rollback.sql` | jā |
| 56 | traffic-3-min-samples.sql | **Z10 (audits 15.12):** sastrēgumu karte — `traffic_now` (publiska, arī bez konta) rāda tikai šūnas ar **≥ 3** mērījumiem pēdējās 20 min (bija ≥ 2 — var būt viena mašīna, jo mērījumos nav lietotāja ID). Pārējais vārdu pa vārdam kā Nr. 9; jauni dati netiek vākti. Atcelšana — `rollback/traffic-3-min-samples-rollback.sql` | jā |
| 57 | user-reports-2-retention.sql | **K5 (īpašnieka lēmums 17.12.2026, docs/PRIVATUMS.md):** ziņojumi par citu kopbrauciena dalībnieku (`user_reports`) glabājas **1 gadu pēc izskatīšanas** — jauna kolonna `reviewed_at` (`admin_user_report_set` to ieraksta; atpakaļ uz „new” — notīra; jau izskatītiem — palaišanas brīdis), nakts darbs `cz-user-reports` 02:41 UTC (`cz_user_reports_cleanup`). Neizskatīti netiek dzēsti. Lietotne nav jāmaina. Testi: `tests/user-reports-retention-test.sql`. Atcelšana — `rollback/user-reports-2-retention-rollback.sql`. | jā |
| 58 | rides-22-kind.sql | **„Braucieni” (īpašnieka lēmumi 18.12.2026):** `ride_requests.kind` — `share` („Pa ceļam”, kopbrauciens) vai `taxi` („Taksis”, licencēts pārvadātājs); esošie — `share`, pēc izveides nemaināms. „Taksis” pieprasījums tikai valstīs ar licencētu pārvadātāju pārbaudi (`cz_taxi_rings` / `cz_taxi_ok`, dati no `data/countries.js` `legal.taxiLicence`, pašlaik LV; `node tools/build-taxi-regions.mjs`), citur `taxi_not_available`. Piedāvājums uz „Taksis” — tikai licencētam (tarifs), citam `taxi_needs_licence`; uz „Pa ceļam” — jebkuram, vienmēr izdevumu griesti (licencētais te ir kopbraucējs). `ride_requests_open(…, p_kind)` — tikai sava režīma pieprasījumi (bez `p_kind` — visi, vecajai lietotnei); abiem sarakstiem kolonna `kind`, tarifs tikai „Taksis”. Jau nosūtītie piedāvājumi saglabā cenu. Testi: `tests/rides-kind-test.sql`. Atcelšana — `rollback/rides-22-kind-rollback.sql`. | jā |
| 59 | reports-6-passes-cleanup.sql | **Audits 21.12 Nr. 8:** garāmbraukšanas atzīmes (`report_passes`) ne ilgāk par **2 stundām**, kā sola politika (7. un 10. punkts) — `cz_cleanup()` (ik 5 min) tās dzēš; agrāk tikai nākamais `report_pass` vai kaskāde ar ziņojumu (līdz ~5 d.). Palaižot — uzreiz notīra vecās. Lietotne nav jāmaina. Testi: `tests/passes-cleanup-test.sql`. Atcelšana — `rollback/reports-6-passes-cleanup-rollback.sql`. | jā |
| 60 | presence-3-viewers.sql | **Audits 21.12 Nr. 15:** „vieta, ar kuru braucot redzi citus” (`presence_viewers`) ne ilgāk par **10 minūtēm**, kā sola politika — dzēšanas slieksnis 5 min (`cz_cleanup` ik 5 min un `presence_nearby`), agrāk 10 min + 5 min plānotājs ≈ 15 min. Funkcija nemainās (rinda > 2 min tāpat netiek lietota). Testi: `tests/presence-viewers-test.sql`. Atcelšana — `rollback/presence-3-viewers-rollback.sql`. | jā |
| 61 | grants-2-anon-exec.sql | **Audits 21.12 Nr. 18:** bez konta (anon) vairs nevar izpildīt kontiem paredzētās funkcijas — RLS palīgi (tikai authenticated), trigeru funkcijas (neviens; trigeri darbojas kā līdz šim); šofera Stripe konta ID — tikai serverim (`ride_driver_acct_srv`, service_role), `ride_driver_acct` vairs ne anon, ne authenticated (pasažieris to vairs nevar nolasīt). **Izvietošana: VISPIRMS jaunā ride-pay (bez Nr. 61 strādā kā agrāk), TAD šis fails.** Publiskās funkcijas — kā līdz šim. Testi: `tests/anon-exec-test.sql`. Atcelšana — `rollback/grants-2-anon-exec-rollback.sql`. | jā |
| 62 | shop-3-anon-utc.sql | **Audits 21.12 Nr. 22:** veikals bez konta — `shop_get` koordinātas ņem vērā tikai kontam; bez konta UTC diena (agrāk ar svešām koordinātām, piem. Kiribati, varēja redzēt rītdienas piedāvājumu). Lietotne bez konta vietu nesūta (PR #65), maiņas laiku rāda telefona laikā. Testi: `tests/shop-anon-utc-test.sql`. Atcelšana — `rollback/shop-3-anon-utc-rollback.sql`. | jā |
| 63 | client-errors-3-uuid.sql | **Audits 21.12 ieteikums Nr. 29:** kļūdu žurnāla tīrītājs `cz_scrub` aizvieto arī UUID (lietotāja, brauciena u. c. ID), pirms pārējiem aizvietojumiem; tas pats `errlog.js`. Jau saglabātās kļūdas netiek pārrakstītas (30 dienas). Testi: `tests/client-errors-uuid-test.sql`. Atcelšana — `rollback/client-errors-3-uuid-rollback.sql`. | jā |
| 64 | rides-23-coarse-metres.sql | **Audits 21.12 ieteikums Nr. 30:** braucienu aptuvenā vieta — garums noapaļots metros (`cz_coarse_lng`: solis = 0,01° platuma ≈ 1,1 km pie noapaļotā platuma), nevis grādos (1/60° Tromsē bija ~0,6 km, 1/100° dzēsta konta ierakstā ~0,4 km). Šoferu saraksts (`ride_requests_open/coarse`) un dzēsta konta brauciena ieraksts (`ride_profile_erase`). Jau saglabātie ieraksti netiek mainīti. Testi: `tests/coarse-metres-test.sql`. Atcelšana — `rollback/rides-23-coarse-metres-rollback.sql`. | jā |
| 65 | rides-24-refund-rule.sql | **Audits 21.12 Nr. 7 (lēmums A, 22.12):** automātiskā atmaksa tikai, ja brauciens atcelts pirms norunātā izbraukšanas laika vai to atcēla šoferis (noteikumu 6. punkts). `cancelled_at` / `cancelled_by` (raksta tikai trigeris `ride_cancel_stamp`), `ride_expire` atceļ kā „system”, `ride_auto_refund_ok` (tikai service_role: pirmā atcelšana pirms izbraukšanas laika vai šoferis; atceltie pirms Nr. 65 — kā agrāk); `ride_refund_candidates` un `account_delete_blockers` pēc tā; `rides-4-expire.sql` un `rides-15-trip.sql` pēc Nr. 65 atkārtoti atsakās. **Secība: vispirms šis SQL, tad ride-pay.** Testi: `tests/refund-rule-test.sql`. Atcelšana — `rollback/rides-24-refund-rule-rollback.sql` (kolonnas paliek). | jā |
| 66 | account-3-closures-retention.sql | **Audits 21.12 Nr. 27 (lēmums A, 22.12):** `cz_cleanup` dzēš `account_closures` (neaizvērto šoferu Stripe kontu ID), kas vecāki par 90 dienām — privātuma politikas 10. punkts. Pirmā tīrīšana dzēš arī jau esošos vecos. Testi: `tests/closures-retention-test.sql`. Atcelšana — `rollback/account-3-closures-retention-rollback.sql`. | jā |
| 67 | account-4-refund-review.sql | **Audits 21.12 Nr. 7 (īpašnieka lēmums 23.12; noteikumu 4. p., politikas 11. p.):** `account_delete_blockers` — jauns iemesls `refund_review`: šoferis nevar dzēst kontu (un ride-pay neslēdz viņa Stripe kontu), kamēr ar karti samaksāts brauciens atcelts bez automātiskas atmaksas un nav atmaksāts — līdz pasažiera ziņojums izskatīts vai, ja ziņojuma nav, 30 dienas pēc atcelšanas. Pasažieri nebloķē. Testi: `tests/refund-review-test.sql`. Atcelšana — `rollback/account-4-refund-review-rollback.sql`. | jā |
| 68 | places-1-user.sql | **Meklēšanas 3. slānis (īpašnieka lēmumi 24.12.2026):** lietotāji paši pievieno trūkstošu vietu. `user_places` (nosaukums, veids, punkts, adrese, statuss, autors — konta dzēšanā null) un `user_place_votes` (30 d.) — lietotnei tieši nav pieejamas. `user_place_add` (konts ar apstiprinātu e-pastu ≥ 7 d., ≤ 5 / d., ≤ 20 / 30 d., nosaukuma pārbaude, dublikāts ≤ 150 m → esošā), `user_place_vote` (uz vietas ≤ 200 m, ne autors; 2 apstiprinājumi → redzama; ≥ 3 „nav” > „ir” → paslēpta), `user_places_near` (redzamās + paša gaidošās; arī anon), `admin_user_places` / `admin_user_place_review`, nakts tīrīšana `cz-user-places`. Testi: `tests/user-places-test.sql`. Atcelšana — `rollback/places-1-user-rollback.sql` (tabulas paliek). | jā |

**Produkcijā:** palaisti visi 1–68 (68 — 24.12.2026 ar īpašnieka atļauju pēc rezerves kopijas #67, pirms — `status.sql` tikai Nr. 68 rindas (44), pēc — VISS KĀRTĪBĀ; 59–67 — 23.12.2026 ar īpašnieka atļauju, katrs pēc savas rezerves kopijas (#57 → 59, #58 → 60, #59 → 61, #60 → 62, #61 → 63, #62 → 64, #63 → 65, #64 → 66, #65 → 67), pirms katra `status.sql` — tikai šī faila rindas, pēc katra — VISS KĀRTĪBĀ; ride-pay izvietots pirms 61 (#79 + #80, sha256 07eb6f35…) un pēc 65 (#94, sha256 a5df850a…), kods = main, „Verify JWT” ieslēgts; 58 — 18.12.2026 19:02 UTC pēc rezerves kopijas #51, kopā ar lietotni (#61), pirms un pēc — `status.sql` VISS KĀRTĪBĀ; 50–57 — 18.12.2026, katrs pēc savas rezerves kopijas #43–#50, pirms un pēc — `status.sql` VISS KĀRTĪBĀ; 49 — 04.12.2026 18:59 pēc produkcijas `cz_migrations`; pārbaudīts 09.12.2026 audita laikā, tikai lasot — Z7; 48 — 30.11.2026 pēc rezerves kopijas #24, `status.sql` — VISS KĀRTĪBĀ; 43 — 29.11.2026, palaida īpašnieks pēc rezerves kopijas #21; 44–47 — 30.11.2026 pēc rezerves kopijas #23, pa vienam, pēc katra `status.sql` — VISS KĀRTĪBĀ; 22–31 — 08.11.2026, 32–35 — 10.11.2026, 36 — 11.11.2026, 37 — 27.11.2026, 38 — 28.11.2026, 39–42 — 29.11.2026, ar īpašnieka atļauju; pēc tam `status.sql` — VISS KĀRTĪBĀ). Jaunus failus — tikai pēc kārtas no `ORDER.txt`.
Faili ar `cz_migration_begin` (27–…) atkārtoti palaižami tikai, kamēr nav palaists jaunāks (tad tie paši atsakās).

## Jautājums pēc brauciena — Nr. 50 (audits A4, sagatavots 10.12.2026)

Palaiž **pēc īpašnieka atļaujas**, pēc rezerves kopijas; pēc tam `status.sql` → „VISS KĀRTĪBĀ”. **Secība izvietojot: VISPIRMS SQL,
tad lietotne.** Jaunā lietotne ar serveri bez Nr. 50 par ziņojumiem nejautā vispār (`report_pass` → 404). Vecā lietotne (no kešatmiņas)
pēc Nr. 50: atbilde braucot → `not_stopped` (īpašnieka lēmums — bez pārejas perioda), monētas netiek dotas.
B3 (kopienas zīmju pārbaude, PR #4) — pēc A6 (Nr. 51) un V6 (Nr. 52) kā Nr. 53; jautājumi stāvot kopīgi ievēro ≥ 2 min starpu (`CZ_STOP_ASK`, reports.js).

**Pārbaude pēc palaišanas:** `select to_regprocedure('public.report_pass(uuid, float8, float8, int, float8, float8, boolean)');` — nav null;
`select count(*) from report_passes;` — skaitlis (tabula ir).

## Dienas veikals — Nr. 49 (itemshop, sagatavots 04.12.2026; produkcijā palaists 04.12.2026 18:59)

Palaiž **pēc īpašnieka atļaujas**, pēc rezerves kopijas; pēc tam `status.sql` → „VISS KĀRTĪBĀ”. Lietotnes jaunā versija strādā gan
pirms, gan pēc Nr. 49: pirms — cilne „Veikals” saka „drīz būs pieejams”, pirkšana Garāžā kā līdz šim; pēc — pirkt tikai veikalā.
Vecā lietotnes versija (no kešatmiņas) pēc Nr. 49: pirkums tikai šodienas piedāvājumā (`skin_buy` → `shop_buy`), citādi `not_in_shop`.

**Kas mainās datos:** 9 skinu cenas samazinās (1 × 350 → 300, 7 × 750 → 700, 1 × 800 → 700); kas tos nopirka pa veco cenu un tie joprojām
pieder — starpība monētās (`coin_ledger` `refund`, vienreiz). Retums vairs nav no cenas: `skins.tier`; „Mythic” → Epic (1200, 1500) /
Leģendārs (2000, 2500). Varbūtības līmenim vietā: 45 / 37 / 13 / 5 % (izceltajā — Epic 75 %, Leģendārs 25 %), ≤ 2 viena tēla.
Mainīt bez koda: `update shop_rarities …`, `update shop_config …`; savu dienu iepriekš — `insert into shop_days (day, featured, items, source) values (…, 'manual')`.

**Pārbaude pēc palaišanas:** `select shop_get('Europe/Riga');` — `featured` + 5 `items`, `next_at` — nākamā pusnakts;
`select count(*), tier from skins where active group by tier;` — 24 / 40 / 16 / 16.

**Atcelšana:** `rollback/shop-1-daily-rollback.sql` — vecās `skins_list` / `skin_buy` / `wallet_merge`, veikala funkcijas izdzēstas. Dati
(tabulas, kolonnas, cenas, izmaksātās monētas) paliek.

## Visā pasaulē — Nr. 43 (globālais audits K4, sagatavots 29.11.2026)

Palaiž **īpašnieks pats** (lēmums 29.11.2026). Lietotnes jaunā versija strādā gan pirms, gan pēc Nr. 43: pirms — ārpus Latvijas
ziņot nevar („Šajā vietā ziņot pagaidām nevar.”), radari — vecais `radar_list()`; pēc — viss visā pasaulē.

**Kas mainās** (Latvijā — nekas):
- `report_create`: jebkurš derīgs punkts (kļūda `bad_location` — „0, 0”, NaN, ārpus −90…90 / −180…180). Dublikāti (150 m) pareizi arī
  augstos platumos (Tromsø) un pāri antimeridiānam (Fidži). Limiti: ≤ 10 stundā (kā līdz šim), **≤ 40 diennaktī** (`rate_limit_day`),
  **servera aizsardzība** — ja pēdējā minūtē visā pasaulē > 600 jaunu ziņojumu, jaunus uz brīdi neņem (`busy`). Viltus ziņojumi —
  kā līdz šim: mazas uzticības autoram vajag 1–2 apstiprinājumus (`min_yes`), „vairs nav” balsis, viena balss no konta (B17).
- `radar_report`: negatīvas koordinātas (rietumu / dienvidu puslode). Uz kontu kā līdz šim (≤ 120 stundā, ≤ 100 jauni diennaktī);
  kopā ≤ 300 000 (bija 50 000), ≤ 3000 jaunu stundā visā pasaulē.
- `radar_list_area(min_lat, min_lng, max_lat, max_lng)` — radari apgabalā ≤ 3° × 8°, ≤ 5000 (lietotne prasa ap sevi, pārbraucot
  100 km — vēlreiz). `radar_list()` vecajām versijām — tikai agrākajā Latvijas taisnstūrī (neielādē visu pasauli).
- `presence_update / presence_nearby`: jebkur; privātums nemainās — punkts ~150 m arī uz ziemeļiem no 58° (garuma solis aug ar
  platumu), meklēšana 15 km arī pāri antimeridiānam.
- Tabulas `reports`, `radar_signs`: Latvijas pārbaudes → `cz_valid_point`. Jauni indeksi `reports_created`, `radar_signs_area`.
- RLS: fails pārbauda, ka ieslēgts visām 6 skartajām tabulām (citādi apstājas, neko nemainot). Tabulas lietotnei tieši nav
  rakstāmas (B24) — tikai caur funkcijām.

**Pirms palaišanas — rezerves kopija** (2 min):
1. GitHub → `RicardsL7/cela-zimes-backup` → **Actions** → „Rezerves kopija” → **Run workflow** (main) → pagaidi zaļo ✓
   (~2 min). `LAST.md` rāda šodienas datumu. (Ja sarkans — **neturpini**; GitHub atsūta e-pastu ar iemeslu.)
2. Vēl drošāk (nav obligāti): savā datorā `pg_dump --no-owner -Fc -f cela-zimes-pirms-43.dump "<Session pooler URI>"`
   (URI — Supabase → Connect → Session pooler; parole ir tava). Failu **neliec** publiskajā repozitorijā.

**Palaišana:** `status.sql` → jābūt tikai Nr. 43 rindām (migrācija 43, `radar_list_area`, `cz_valid_point`, `cz_lng_delta` trūkst; 6 funkcijas „cita versija”) → SQL Editor: viss `global-1-anywhere.sql` → Run →
faila beigu „PĀRBAUDE PĒC PALAIŠANAS” → `status.sql` → **VISS KĀRTĪBĀ**.

**Ja kaut kas nestrādā — atcelšana:** (ja palaisti arī Nr. 44–47 — vispirms tos, no jaunākā) viss `rollback/global-1-anywhere-rollback.sql` → Run. Atjauno iepriekšējās funkcijas vārdu
pa vārdam (atkal tikai Latvija), izdzēš `radar_list_area`, `cz_lng_delta`, jaunos indeksus un Nr. 43 ierakstu. **Datus nedzēš**
(ārpus Latvijas ienākušie ziņojumi paši beidzas; radarus vecais `radar_list()` nerāda). Tabulu pārbaudes paliek `cz_valid_point`
(Latvijas pārbaudes atpakaļ neliek — ar ārpus Latvijas rindām tad balsis uz tām beigtos ar kļūdu). Pēc atcelšanas pārbaudei —
`status.sql` no commit pirms K4 (`git show af2289f:supabase/status.sql`). Ja pēc Nr. 43 jau palaisti jaunāki faili, atcelšana
pati atsakās. Datubāzi no kopijas atjauno tikai, ja dati sabojāti (sadaļa „Datu rezerves kopija un atjaunošana”).

**Pārbaudīts lokāli** (`tests/run-sql.sh`): `tests/global-anywhere-test.sql` (30 — Rīga, Londona, Ņujorka, Tokija, Sidneja,
Sanpaulu, Tromsø, Fidži; limiti; RLS; tiesības) + vecie ziņojumu / radaru / braucēju / tiesību scenāriji pēc Nr. 43; atcelšana →
vecās funkcijas (Londona → `outside_latvia`), otrreiz atsakās, Nr. 43 atkal palaižams → VISS KĀRTĪBĀ.

## Radari visā pasaulē — Nr. 44–47 (īpašnieka K4 pārskats, sagatavots 29.11.2026)

Palaiž **īpašnieks pats**, pēc Nr. 43, katru atsevišķi pēc kārtas (katram faila beigās „PĀRBAUDE PĒC PALAIŠANAS”). Rezerves
kopija — kā Nr. 43 (pietiek ar vienu kopiju pirms visas sērijas). Lietotne strādā ar jebkuru no tiem (arī bez tiem).
- **Nr. 44** — `radar_list_area` saprot apgabalu pāri antimeridiānam (`min_lng > max_lng` vai garums ārpus ±180). Lietotne turpina
  to sadalīt divos (geo.js `czBboxSplit`) — strādā arī ar Nr. 43.
- **Nr. 45** — ≤ 5000 radaru atgriež **tuvākos apgabala centram** (lietotne prasa apgabalu ap braucēju), ne „pirmos pēc numura”.
- **Nr. 46** — radaru kopskaits no skaitītāja `cz_counters` (uztur trigeri; sākuma vērtību saskaita vienreiz, tabulu uz brīdi
  bloķējot rakstīšanai), nevis `count(*)` katrā `radar_report`. Tabula lietotnei nav pieejama (RLS, tiesības atņemtas).
- **Nr. 47** — `radar_report` / `radar_bad` kļūdas: `no_auth`, `bad_input` (bija latviski) — lietotne nolasa kodu un tulko.
- **Atcelšana:** `rollback/<fails>-rollback.sql` — **no jaunākā uz vecāko** (47 → 46 → 45 → 44 → 43); vecāka atcelšana
  atsakās, kamēr jaunākais nav atcelts. Katra atjauno iepriekšējo versiju vārdu pa vārdam, datus nedzēš.
- **Pārbaudīts lokāli** (`tests/run-sql.sh`): `tests/global-radar-test.sql` (20 — Fidži pāri antimeridiānam 3 veidos, > 5000
  radaru — tieši 5000 tuvākie, secība pēc attāluma, skaitītājs pēc 6000 ievietošanas / dzēšanas / `radar_report`, griesti pēc
  skaitītāja, kļūdu kodi); visa atcelšanas ķēde 47 → 43 un atkal 43 → 47 → VISS KĀRTĪBĀ.

## Tarifs licencētiem pārvadātājiem (29.11.2026)

- `fares-1-tariff.sql` (Nr. 39): tabula `fare_tariffs` (viena rinda `default`: iekāpšana 100 c, 50 c/km, 15 c/min, mazākā cena
  250 c) — lasa `fare_tariff()` (publiska). Mainīt tarifu: `update public.fare_tariffs set per_km_cents = 55, updated_at = now() where id = 'default';`
  (jau nosūtītie piedāvājumi saglabā savu cenu).
- `driver_licences` (pārvadātājs, ATD atļaujas Nr., auto numurs, statuss) — tikai caur funkcijām: šoferis `driver_licence_submit /
  _my / _withdraw`, īpašnieks `admin_driver_licences / admin_driver_licence_review` (admin.html → „Šoferi”). Mainīti dati → atkal
  „gaida pārbaudi”. Dzēšot kontu — dzēšas.
- `ride_offer_price_check`: apstiprinātam pārvadātājam cenu nosaka datubāze (`ride_fare_quote` → `price_cents` un `fare` ar
  sadalījumu), šofera ievadītā summa netiek ņemta; citiem — B03 izdevumu griesti kā līdz šim (`fare.kind = 'share'`).
- `ride_requests.route_m / route_s` — maršruta garums un laiks no pasažiera lietotnes; trigeris atmet neticamus (< taisnā līnija,
  > 3× garāks, > 130 km/h vai < 5 km/h). Bez maršruta: taisnā līnija × 1,3, laiks 2 min/km pirmos 10 km, tālāk 1 min/km.
- Šoferu saraksts (`ride_requests_open / _coarse`) atdod arī `fare` (tarifa cena) — atgriežamā tabula mainās, tāpēc funkcijas
  dzēš un izveido no jauna (kā rides-19).
- Pārbaude: `tests/fares-test.sql` (32), `tests/run.js` (JS formula = SQL formula).

## Tabulu tiesības — tikai vajadzīgais (B24)

- `grants-1-tables.sql` (Nr. 38): visām `public` tabulām noņem visas `anon` / `authenticated` tiesības (arī kolonnu) un
  `authenticated` atpakaļ iedod tikai to, ko lietotne dara tieši (REST): `profiles`, `contacts` — lasīt / pievienot / mainīt;
  `ride_requests`, `ride_offers` — lasīt / pievienot, mainīt tikai `status` (A01); `ride_messages`, `ride_ratings`,
  `user_consents` — lasīt / pievienot; `user_reports` — tikai pievienot; `driver_accounts` — lasīt / dzēst; `ride_payments` — tikai lasīt.
  Viss pārējais (maciņš, monētas, ziņojumi, radari, klātbūtne, satiksme, statistika, admini…) — tikai caur funkcijām.
  `anon` (bez konta) tabulām tieši netiek klāt vispār. `TRUNCATE` (neievēro RLS), `REFERENCES`, `TRIGGER` — nevienam.
- **Jaunām tabulām** `anon` / `authenticated` tiesības vairs netiek dotas automātiski (`alter default privileges`).
  Ja jauna tabula lietotnei vajadzīga tieši, migrācijā to piešķir ar roku (`grant select, insert on public.X to authenticated;`)
  un pievieno `tests/grants-test.sql` sarakstam `want`. `status.sql` ziņo „jauna tabula ar lietotnes tiesībām”, ja tabulai,
  kuras nav repozitorijā, lietotnes lomām ir kaut kādas tiesības, un pārbauda arī kolonnu tiesības visām tabulām.
- Pārbaude: `tests/grants-test.sql` (precīzs tiesību saraksts + lietotnes ceļš caur lietotnes lomām + atteikumi);
  kopbraucienu scenāriji atkārtoti gala datubāzē (`tests/run-sql.sh` 2. daļa); E2E (`tests/e2e/rides-flow.js`) — caur īsto REST.

## Ziņojumu balsis — viens konts vienreiz (B17)

- `reports-2-vote-once.sql` (Nr. 37): `report_vote` — tā pati balss no tā paša konta vēlreiz netiek skaitīta (atgriež stāvokli ar
  `repeat: true`). Agrāk divas „vairs nav” no VIENA konta paslēpa ziņojumu (`no_streak` ≥ 2) un atkārtots „vēl ir” pagarināja
  derīgumu. Atrada uzvedības tests `tests/reports-test.sql`. Lietotnē nekas nemainās.

## Lietotnes kļūdu pieraksts (B12)

- `client-errors.sql` (Nr. 36): tabula `client_errors` (viena rinda dienā katrai atšķirīgai kļūdai + skaitītājs `n`), bez
  lietotāja ID, IP un vietas. `client_error(p)` — `anon` un `authenticated` (lietotne `errlog.js`); teksts attīrīts arī serverī
  (`cz_scrub`: e-pasti, JWT, atslēgas/ID, URL parametri, koordinātas, garas ciparu virknes); ≤ 300 jaunas kļūdas dienā.
- `admin_client_errors(dienas)` — tikai `is_app_admin()` (admin.html → „Kļūdas”). Glabā 30 dienas (pg_cron „cz-client-errors” 02:51 UTC).

## Šofera Stripe konta piesaiste (B10)

- `rides-21-driver-accounts.sql` (Nr. 35): politika „driver_accounts insert own” dzēsta, `anon`/`authenticated` nav INSERT
  un UPDATE. Ierakstu veido `driver_account_link(user, acct)` — izpildīt var tikai `service_role` (ride-pay ar iebūvēto
  servisa atslēgu), tikai pēc tam, kad Stripe izveidojis kontu ar metadatiem `cz_user` = lietotājs. Viens Stripe konts —
  vienam lietotājam. Lasīt un dzēst savu ierakstu — kā līdz šim.
- ride-pay (B10 versija) strādā arī pirms šī faila (ja funkcijas nav — vecais ceļš). Ieteicamā secība: izvietot ride-pay,
  tad palaist Nr. 35. Vecā ride-pay pēc Nr. 35 jaunu šofera kontu saglabāt nevarētu.

## Kopbraucienu profilu redzamība (B09)

- `rides-20-profiles-privacy.sql` (Nr. 34): politika `profiles_read` = `profile_visible(id)` (agrāk `true` — jebkurš konts
  varēja izlistēt visus vārdus un auto). Redz: savu profilu; pasažieris — šoferus, kas piedāvāja braucienu viņa
  pieprasījumam; šoferis — pasažieri, kurš pieņēma viņa piedāvājumu (`was_accepted`, arī pēc atcelšanas).
- Indeksi `ride_offers (driver_id)`, `ride_requests (user_id)` — politiku pārbauda katrai rindai.
- Servera funkcijas (vēsture, administrators, kontu apvienošana) ir security definer — tās neietekmē. Lietotne nav jāmaina.
- Pārbaude: `select pg_get_expr(polqual, polrelid) from pg_policy where polname = 'profiles_read';` → `profile_visible(id)`.

## Radaru ziņojumi un balsis (B08)

- `radars-2-votes.sql` (Nr. 33): `radar_report` un `radar_bad` — tikai `authenticated` (anon tiesības atņemtas);
  `radar_list` — kā līdz šim arī bez konta. Tabula `radar_votes` (mly_id, user_id, g/b) — viena balss no konta katram
  radaram; glabā 30 dienas (pg_cron „cz-radar-votes” 02:37 UTC), kontu dzēšot — uzreiz (on delete cascade).
- Limiti no konta: ≤ 120 ziņojumi stundā (citādi pieprasījums atgriež 0), ≤ 100 jauni radari diennaktī, ≤ 100 „nav radara”
  stundā; kopējie griesti 50 000 radaru paliek.
- Lietotne (app-gl.js v165) konta nav — izveido anonīmo neredzami (CAPTCHA bez loga); vecas lietotnes versijas bez
  konta saņem 401/403 un vienkārši neziņo (radaru saraksts strādā).

## Nelietoti anonīmi konti un CAPTCHA (B07)

- `account-2-anon-cleanup.sql` (Nr. 32): `cz_anon_cleanup()` katru nakti 02:23 UTC (pg_cron „cz-anon-cleanup”) dzēš anonīmus
  kontus bez e-pasta, kas 180 dienas nav pieslēgušies (jaunākais no izveides, pieslēgšanās un `auth.sessions` atjaunošanas).
  Nedzēš, ja ir aktīvs brauciens / nepabeigts maksājums / šofera Stripe konts. Dzēšana — `account_erase()` (tā pati, ko
  izmanto `delete_my_account`). Palaišanas — `cz_cleanup_runs` (admin.html).
- Pirms palaišanas var paskatīties, cik kontu tiktu dzēsti — vaicājums faila beigās (neko nedzēš).
- **Vai dzēšana tiešām strādā produkcijā (audits Z9):** `tools/anon-cleanup-check.sql` (tikai lasa; SQL Editor → Run).
  Rāda: anonīmo kontu skaitu, vecāko kontu, **pirmās iespējamās dzēšanas datumu** (līdz tam „dzēsti 0” ir pareizi —
  neviens konts vēl nav 180 dienas neaktīvs), cik dzēšami tagad, plānotāju, pēdējo palaišanu un 7 dienu kopsummu (palaišanu žurnāls `cz_cleanup_runs` glabājas 7 dienas);
  rindām „problēma: …” jābūt 0. Palaiž **dienu pēc pirmās iespējamās dzēšanas** un tad reizi mēnesī. Pārbaude atbilst
  tieši tam, ko dzēš `cz_anon_cleanup()` (`tests/anon-cleanup-check-test.sql`).
- CAPTCHA (Cloudflare Turnstile) — nav SQL: `rides-config.js` → `captchaSiteKey`, tad Supabase → Authentication →
  Attack Protection → CAPTCHA. Secība svarīga: vispirms lietotne, tad Supabase (citādi jauni konti neizdodas).

## Kopbrauciena maksa — ceļa izdevumu daļa (B03)

- `rides-19-cost-share.sql` (Nr. 31): `ride_fare_cap_cents` = attālums taisnā līnijā × 1,3 × 12 c/km, vismaz 2 €
  (funkcija `ride_cost_cap`; agrāk — 300 € jebkuram braucienam). Trigeris `ride_offer_price_check` atsaka lielāku cenu.
- `ride_requests_open` / `ride_requests_coarse` atdod arī `cap_cents` (precīzs maksimums, lai gan vieta noapaļota).
- Jau nosūtītie piedāvājumi netiek mainīti. Pārbaude: `select ride_cost_cap(56.9496, 24.1052, 56.5047, 21.0108);` → 3044.
- Kāpēc: maksa par pārvadājumu „profesionālas darbības veidā” ir komercpārvadājums (Autopārvadājumu likums, 1. p. 26. p.)
  ar licencēm un ATD/VID prasībām (MK Nr. 541). Galīgo vērtējumu sniedz jurists — sk. dokumentu
  „Maksājumu juridiskā sagatavošana”. Pirms `PAY_LIVE` — tā kontrolsaraksts.

## Atvērtie braucieni (B02)

- `rides-18-open-privacy.sql`: tabulu `ride_requests` redz tikai pasažieris un šoferis, kura piedāvājums pieņemts
  (`ride_request_exact` — `was_accepted`). Šoferu sarakstam — `ride_requests_open(laukums)` un `ride_requests_coarse(id)`:
  ~1 km (1/100°, 1/60°), apdzīvotā vieta (`ride_area`), laiks, vietas, statuss, pasažiera vērtējums; bez vārda,
  adreses, piezīmes un konta ID; tikai `authenticated`.

## Citi braucēji kartē (A16)

- `presence-2-privacy.sql`: rāda tikai ar piekrišanu `user_consents.kind = 'show_on_map'` (versija ≥ 2026-11-08; slēdzis
  „Rādīt mani citu kartē”, noklusēti izslēgts) — ātruma dalīšana to vairs neieslēdz. Vieta ~150 m, punkts pēc ≥ 60 s
  braukšanas, atjaunošana ≥ 25 s, apstājoties dzēsts.
- `presence_nearby(p_lat, p_lng, p_speed_kmh)` — tikai `authenticated`, tikai braucot (≥ 15 km/h), ≤ 15 km ap sevi,
  ≥ 12 s starp pieprasījumiem; pirmās 60 s / 200 m — tukšs; lēciens > 250 km/h — no jauna. Skatītāja vieta (~50 m) —
  `presence_viewers`, dzēsta apstājoties vai pēc 10 min (`cz_cleanup`). Vecā `presence_nearby(laukums)` dzēsta.

## Konta dzēšana (A15)

- `account_delete_check()` — vai pieteikušos lietotāju drīkst dzēst; `delete_my_account()` bez tās nedzēš (kļūda `account_busy`):
  aktīvs brauciens; maksājuma lapa atvērta < 24 h; samaksāts brauciens atcelts pirms iekāpšanas, bet atmaksa nav pabeigta.
  `ride-pay` darbība `close` (šofera Stripe konta slēgšana) to pārbauda pirms slēgšanas.
- Profila dzēšana jebkurā veidā (arī Supabase panelī) — trigeris `profiles_erase_rides`: braucieni bez vēstures dzēsti,
  ar vēsturi — otram paliek bez dzēstā ID, adreses, piezīmes, precīzām koordinātām (~1 km) un pēdējām atrašanās vietām;
  dzēstā čata ziņas un vērtējumi par viņu — dzēsti. Ja abi dalībnieki dzēsuši kontu — brauciens dzēsts pilnībā.
  Ārējās atslēgas `ride_requests.user_id`, `ride_offers.driver_id`, `ride_ratings.rater_id` — `ON DELETE SET NULL`
  (`status.sql` pārbauda arī ārējo atslēgu darbību).

## Kā palaist migrāciju produkcijā

1. Palaid `status.sql` — redzi, kas trūkst. (Pirms `rides-17` būs rindas „migrācija … nav atzīmēts” — tas ir normāli.)
2. Palaid trūkstošos failus **pēc kārtas no `ORDER.txt`**, katru atsevišķi (New query → ielīmē visu → Run).
   Ja kāds atgriež kļūdu — apstājies; nākamo nepalaid.
3. Katra faila beigās ir „PĀRBAUDE PĒC PALAIŠANAS” — palaid to.
4. Beigās vēlreiz `status.sql` → jābūt vienai rindai **VISS KĀRTĪBĀ**.

Nekad nepalaid vecu failu „lai salabotu” — tas atgriezīs vecākas funkciju versijas. Ja `status.sql` rāda „cita versija”,
palaid **visus failus no tā, kas definē šo funkciju jaunāko versiju, līdz beigām** (vai pajautā).

## Kā uzrakstīt jaunu migrāciju

1. Jauns fails `supabase/<nosaukums>.sql`; `ORDER.txt` beigās jauna rinda ar nākamo numuru.
2. Faila sākumā `select public.cz_migration_begin(<nr>, '<fails>.sql');`, beigās `select public.cz_migration_done(<nr>, '<fails>.sql');`.
3. Rakstīt tā, lai to var palaist atkārtoti (`create … if not exists`, `create or replace`, `drop … if exists`).
4. Pievienot failu `tests/run-sql.sh` sarakstam `STEPS` (un testu, ja maina drošību). `tests/run.js` pārbauda, ka nekas nav aizmirsts.
5. Atjaunot `status.sql`: uzbūvē lokālu datubāzi pēc `ORDER.txt` un palaid
   `PGDATABASE=<datubāze> bash tests/gen-status.sh > supabase/status.sql` (vai skaties CI kļūdas tekstu).
6. **Atcelšanas skripts ir obligāts** (no Nr. 43): `rollback/<fails>-rollback.sql` — atsakās, ja fails nav palaists vai ir
   palaisti jaunāki; atjauno iepriekšējās funkciju versijas vārdu pa vārdam; datus nedzēš; beigās izņem savu numuru no
   `cz_migrations`. Migrācijas failā — norāde uz to. `tests/run.js` un `tests/run-sql.sh` (visa ķēde turp un atpakaļ) pārbauda.

## Atcelšana — kuriem failiem ir skripts (audits Z8, 15.12.2026)

| Faili | Atcelšana | Kāpēc |
|---|---|---|
| **Nr. 43 un jaunāki** | skripts `rollback/<fails>-rollback.sql`, **no jaunākā uz vecāko** | obligāts katrai jaunai migrācijai (iepriekšējā sadaļa, 6. solis); CI pārbauda visu ķēdi |
| **Nr. 1–42** | **skripta nav un netiks rakstīts** — ja vajag, labo ar jaunu migrāciju vai atjauno no rezerves kopijas | sk. zemāk |

Kāpēc 1–42 bez atcelšanas skripta:
- Tie produkcijā palaisti līdz 29.11.2026 un pārbaudīti (`status.sql` — VISS KĀRTĪBĀ); uz tiem balstās visi jaunākie faili (43–…).
- Daudzi veido pamata tabulas (braucieni, maksājumi, monētas, konti). To „atcelšana” nozīmētu dzēst tabulas ar lietotāju
  datiem vai atgriezt vecas funkcijas, kas neatbilst jaunākajām (piem. A03 / B24 drošības labojumi) — tas ir bīstamāk par kļūdu.

Ko darīt, ja problēma ir kādā no 1–42:
1. **Kļūda funkcijā vai noteikumā** (dati kārtībā) — **labo uz priekšu**: jauna migrācija ar nākamo numuru, kas ar
   `create or replace` / `drop … if exists` ieliek pareizo versiju (ar savu atcelšanas skriptu). Vecas versijas teksts —
   `git log -p supabase/<fails>.sql` vai `git show <commit>:supabase/<fails>.sql`; nekad nepalaid vecu failu visu.
2. **Dati izdzēsti vai sabojāti** — atjauno no rezerves kopijas (sadaļa „Datu rezerves kopija un atjaunošana”), vispirms
   jaunā Supabase projektā; pēc tam `status.sql`.
3. **Shēmu vajag atgriezt vecākā stāvoklī** (ļoti reti) — tikai no rezerves kopijas, kas taisīta pirms attiecīgā faila
   palaišanas (kopijas glabājas 14 dienas), pēc tam trūkstošie `ORDER.txt` faili pēc kārtas.

Visos gadījumos — tikai pēc īpašnieka atļaujas un pēc jaunas rezerves kopijas (sadaļa „Kā palaist migrāciju produkcijā”).

## Jauns Supabase projekts (atjaunošana no nulles)

1. Supabase → New project (reģions ES).
2. SQL Editor: visi faili no `ORDER.txt` pēc kārtas (1 → pēdējais); beigās `status.sql` → „VISS KĀRTĪBĀ”. (`cleanup-1.sql` pats
   ieslēdz plānotāju pg_cron; ja Supabase to neļauj — Integrations → Cron → ieslēgt, un palaist failu vēlreiz.)
3. Authentication: kā aprakstīts `AUTH-IESTATIJUMI.md` (Site URL, Redirect URLs, anonīmie konti, Google, SMTP).
4. Servera funkcijas (Edge Functions): `ride-pay` un `stripe-webhook` (pēdējo — ar `--no-verify-jwt`).
   Secrets (vērtības ievada tikai īpašnieks; nekad repozitorijā): `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`,
   `PAY_FEE_PERCENT`, `PAY_LIVE`. `SUPABASE_URL` un `SUPABASE_SERVICE_ROLE_KEY` Supabase iedod pats.
5. Stripe: webhook uz `https://<projekts>.supabase.co/functions/v1/stripe-webhook` (notikumi — `stripe-webhook/index.ts` sākumā).
6. `rides-config.js`: jaunā projekta URL un **publishable** (anon) atslēga. Nekad `service_role`.
7. Īpašnieka tiesības statistikai — `stats-f16.sql` sākumā (ar savu e-pastu, SQL redaktorā; repozitorijā neraksta).

## Vecu datu tīrīšana un uzraudzība (A11)

- `cleanup-1.sql`: funkcija `cz_cleanup()` ik 5 minūtes (pg_cron darbs `cz-cleanup`) dzēš datus, kuru glabāšanas laiks
  beidzies (tieši kā `privacy.html` 9. punktā): ziņojumi (ar atzīmēm) — derīguma beigas + 2 dienas, ātruma mērījumi —
  28 dienas, mērījumu skaitītāji — 1 diena, vieta citu kartē — pēc 5 min bez atjaunošanas (tātad ≤ 10 min), konta pārneses
  kodi — pēc derīguma, Stripe notikumu ID — 90 dienas; arī novecojušos braucienus (`ride_expire`) un plānotāja vēsturi (7 dienas).
  Katrs solis atsevišķi — viena kļūda neaptur pārējos.
- Katra palaišana — `cz_cleanup_runs` (7 dienas). Pēdējās: `select started_at, ok, deleted, errors from cz_cleanup_runs order by id desc limit 10;`
- **Brīdinājumi:** `admin.html` augšā sarkans paziņojums, ja tīrīšana nav ieplānota vai pēdējā veiksmīgā > 20 min;
  **galvenā — UptimeRobot ik 5 min** (`docs/UZRAUDZIBA.md`, audits V12: GitHub ieplānotos darbus aizkavē līdz ~10–26 h);
  rezerve — GitHub Actions „Uzraudzība” (`cz_health()`, ja tīrīšana nestrādā — darbs neizdodas → GitHub e-pasts).
  `status.sql` rāda „plānotājs … nav ieplānots”, ja darbs pazudis.
- GitHub ieplānotos darbus aptur pēc 60 dienām bez izmaiņām repozitorijā — tad Actions → „Uzraudzība” → Enable workflow.

## Datu rezerves kopija un atjaunošana (B13)

- **Kopijas taisa privāts repozitorijs `RicardsL7/cela-zimes-backup`** (īpašnieka lēmums 11.11.2026 — bez maksas, Supabase
  bezmaksas plānā kopiju nav). Katru nakti 03:17: `pg_dump` (public + auth) → pārbaude (≥ 30 tabulas, auth.users, izmērs) →
  šifrēšana AES-256 → Actions artefakts **14 dienas**. Ja neizdodas — GitHub e-pasts. Pirms kopijas pārbauda, ka repozitorijs
  ir privāts. Pēdējā kopija — tā `LAST.md`.
- Secrets (tikai tur): `SUPABASE_DB_URL` (Supabase → Connect → Direct → **Session pooler** → URI ar paroli),
  `BACKUP_PASSPHRASE` (frāze, īpašniekam pierakstīta). **Mainot datubāzes paroli — atjauno `SUPABASE_DB_URL`.**
- Kopiju **nekad** neglabā šajā publiskajā repozitorijā (arī Actions artefakti šeit ir publiski) — `tests/run.js` to pārbauda.
- Kopijā nav: pg_cron darbu (`tools/restore-cron.sql`), Edge Functions koda un Secrets, Authentication iestatījumu.
- **Kad atjaunot:** dati izdzēsti vai sabojāti. Ja problēma ir tikai kodā — atjauno kodu (git), ne datubāzi.
- **Atjaunošana** (vispirms **jaunā** Supabase projektā, ne virs dzīvās datubāzes):
  1. `cela-zimes-backup` → Actions → „Rezerves kopija” → vajadzīgā diena → Artifacts → lejupielādē zip un atver.
  2. Atšifrē: `gpg -d cela-zimes-GGGG-MM-DD.tar.gz.gpg | tar -xzf -` (prasa frāzi) → `cela-zimes.dump`, `counts.txt`.
  3. `pg_restore --no-owner --no-privileges --clean --if-exists -d "<jaunā projekta Session pooler URI>" cela-zimes.dump`
     (kļūdas par Supabase jau izveidotiem `auth` objektiem var ignorēt). pg_restore trigerus izveido pēc datiem, tāpēc tie
     datus nemaina. **Neizmanto `--data-only`** — tad trigeri (piem. A03 gaitas aizsardzība) mainītu atjaunotos datus.
  4. SQL Editor: `tools/restore-cron.sql` → `supabase/status.sql` („VISS KĀRTĪBĀ”; ja „trūkst / cita versija” — kopija vecāka
     par migrāciju: palaid trūkstošos `ORDER.txt` failus); `tools/backup-counts.sql` salīdzini ar `counts.txt`.
  5. Jaunajam projektam — sadaļa „Jauns Supabase projekts” 3.–7. solis (Auth iestatījumi, funkcijas, Secrets, Stripe webhook,
     `rides-config.js` ar jaunā projekta URL un publishable atslēgu, Turnstile Secret Key CAPTCHA iestatījumos).
  6. Lietotnē pārbaude (pieteikšanās, „Kopā”, admin.html bez sarkaniem brīdinājumiem); Stripe Dashboard ir patiesība par maksājumiem.
- **Pārbaudīts lokāli:** `tests/run-sql.sh` katrā CI palaišanā — kopija (pg_dump) → jauna datubāze → `status.sql` VISS KĀRTĪBĀ,
  rindu skaits sakrīt; izdzēsti pg_cron darbi → `tools/restore-cron.sql` → atkal VISS KĀRTĪBĀ.
- Ja nākotnē Supabase Pro — tam ir arī savas ikdienas kopijas (Database → Backups → Restore); šī kopija paliek kā otrā.
