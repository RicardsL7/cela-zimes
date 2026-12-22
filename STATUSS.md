# Ceļa Zīmes — statuss

## v131 — iestatījumu panelis (2026-11-03)

**Kas mainīts** (tikai struktūra, izskats un piekļuve; funkcionalitāte un saglabātās vērtības `cz.*` tās pašas):
- Panelis „Iestatījumi” ir bottom sheet ar vilkšanas rokturi; aizveras ar „Gatavs”, Esc vai velkot uz leju (> 90 px).
- Grupas pēc svarīguma: **Braukšana** (brīdinājumi, ātruma brīdinājums, zīmju saraksts — paslēpts brīdinājumu režīmā kā līdz šim) → **Sastrēgumi** (rādīt; „Dalīties ar ātrumu anonīmi” ar īsu rindu + „Vairāk” ar pilno tekstu; „Šobrīd palīdz”) → **Izskats** (kartes stils un marķieru animācija — segmentu pogas, bultas krāsas 42 px ar ķeksīti) → **Konts un privātums** (Konts un dati, Lietošanas noteikumi, Privātuma politika — pilna platuma rindas ar ›) → **Par lietotni** (Datu avoti atverami) → **Izstrādātājam** (`#devBox`, nemainīts, pašā apakšā).
- Rindas ≥ 56 px, visa rinda ir pieskāriena laukums; slēdži 52 × 32; segmentu pogas ≥ 44 px, aktīvā — akcenta fons ar baltu tekstu (tumšajā tēmā tumšāks zils, kontrasts 4,8:1).
- Ikonas — inline SVG ar `currentColor`.
- **Piekļuve ar 1 pieskārienu:** `#settingsBtn` pārcelts no ⋯ izvēlnes uz meklēšanas joslu (zobrata/slīdņu ikona labajā malā). Labās puses FAB pogu skaits nemainās; ⋯ izvēlnē paliek „Zīmes” (`#toggleSigns`) ar sarkano punktu, kā līdz šim.
- Versijas: `style-gl.css?v=131`, `app-gl.js?v=131` abos index failos.

**Pārbaude:** `node tests/run.js` — 131/131. Iestatījumu panelis pārbaudīts 320, 375 un 430 px platumā, gaišajā un tumšajā tēmā, ar un bez izstrādātāja bloka: nekas neiziet ārpus ekrāna, visas rindas ≥ 56 px. Kontrasts (WCAG AA): teksts 14,5 / 15,4; paskaidrojumi 5,0 / 6,9; aktīvā segmenta poga 6,5 / 4,8.

## v132 — noņemta ⋯ poga

- Kartes labajā pusē vairs nav ⋯ un „Zīmes / Brīdin.” pogas — tā dublēja slēdzi „Rādīt brīdinājumus kartē” iestatījumos (Braukšana).
- Sarkanais punkts (brīdinājumi izslēgti) tagad ir uz iestatījumu pogas meklēšanas joslā.
- Saglabātā vērtība cz.signsOn nemainās.
- Versijas: style-gl.css v132, app-gl.js v132. Testi: 131/131.

## v133 — vietu kontakti pēc kategorijām, poga „Zvanīt 112”

- Īpašnieka lēmums (03.11.2026), places.js `PLACE_CONTACT_RULES`:
  - nekā: degviela, kafija, pārtikas veikali, iepirkšanās, parki;
  - tikai saite: stāvvieta;
  - tālrunis + saite: elektroauto uzlāde, ēdiens, auto mazgātavas, aptiekas, medicīniskā palīdzība, viesnīcas;
  - tikai tālrunis: ārkārtas palīdzība.
- Lietotņu (App Store / Google Play) pogas vairs nerāda nevienā kategorijā. Meklēšanas rezultātiem (bez kategorijas) — tālrunis un saite.
- „Ārkārtas palīdzība” sarakstā augšā liela sarkana poga „Zvanīt 112” (tel:112).
- Versijas: places.js v133, style-gl.css v133, app-gl.js v133. Testi: 131/131.

## v134 — nobrauktā maršruta daļa kļūst blāva (kā Waze)

- Nobrauktā daļa aiz bultas vairs nav spilgta: to zīmē kā blāvu, caurspīdīgu līniju (`route-done-line`, necaurredzamība 0,22) zem galvenā maršruta, tā saplūst ar ceļu.
- Griezums seko bultai arī tad, kad GPS ir vājš vai bulta nav piesaistīta maršrutam (līdz 70 m no tā) — spilgtā līnija vairs neizlien aiz bultas.
- nav.js: `routeDone(route, along)`.
- Versijas: nav.js v134, app-gl.js v134. Testi: 132/132.

## v138 — radari ir acs

- Radaru (stacionāro un mobilo) marķieris tagad ir acs: tumšajā kartē sarkana varavīksnene, gaišajā — zila. Tumšajā kartei acij ir gaiša apmale, lai neizplūst.
- Kustīgie riņķi ap marķieri (pulse slāņi) nemainīti — acs centrs tajā pašā vietā (32; 24,5), smaile (32, 61).
- alerts.js `radarEyeSvg`; versija alerts.js v138. Testi: 132/132.

## v139 — ceļa remontdarbi: strādnieks

- „Ceļa remontdarbi” marķieris kartē tagad ir strādnieks ar oranžu ķiveri un saulesbrillēm apaļajā spraudē (īpašnieka izvēle 03.11.2026). Spraudas galva un smaile tajā pašā vietā kā citiem brīdinājumiem.
- alerts.js `roadWorkerPin`; versija alerts.js v139. Testi: 132/132.

## v140 — remontdarbu spraude: lielāks aplis, mazāka adata

- Aplis r 21 → 23 (centrs 32;28), adata īsāka un šaurāka; smaile tajā pašā vietā (32, 61). alerts.js v140. Testi: 132/132.

## v141 — luksofori uz pusi mazāki (šoreiz arī brīdinājumu režīmā)

- Iemesls, kāpēc v135–v137 neko nemainīja: brīdinājumu režīmā visām zīmēm ir `pin`, un izmēra izteiksmē `['has', 'pin']` tika pārbaudīts pirms luksofora. Tagad luksofora pārbaude ir pirmā.
- `TRAFFIC_LIGHT_SCALE = 0.5` (signs-gl.js `signsIconSize`, app-gl.js `alertIconSize`). Citas zīmes un spraudas nemainītas.
- Versijas: signs-gl.js v141, app-gl.js v141. Testi: 132/132.

## v142 — punkti ↔ ikonas: agrāk un 2× ātrāk

- Attālinot ikonas pārvēršas punktos jau pie tuvinājuma 14,3 (bija 12,6), tuvinot atpakaļ — 14,7 (bija 13). Tas ir apmēram uz pusi mazāk attālināšanas no parastā braukšanas tuvinājuma.
- Pārejas animācija 2× ātrāka: „Uzlēciens” 170 ms (bija 340), „Pārveidošanās” 280 ms (bija 560).
- Radaru punkti/marķieri pāriet tajā pašā attālumā (RADAR_ICON_FROM/FULL +1,7).
- Versija: app-gl.js v142. Testi: 132/132.

## v143 — punkti vēl agrāk un mazāki

- Ikonas → punkti attālinot pie 15,2 (v142: 14,3), atpakaļ ikonās pie 15,6. Zemāk par ātras braukšanas kameras tuvinājumu (15,8), tāpēc braucot ikonas paliek redzamas.
- Brīdinājumu punkti ~1/3 mazāki (`dotRadius`); radaru punktiem savs slānis — izmērs nemainīts. Radari pāriet pie 14,6–15,6.
- Versija: app-gl.js v143. Testi: 132/132.

## v144 — dzelzceļa pārbrauktuve: Andreja krusts

- Pārbrauktuves marķieris tagad ir sarkanbaltais Andreja krusts (īpašnieka izvēle 04.11.2026), bez spraudas — kā luksofors, novietots tieši uz vietas (enkurs centrā) gan zīmju, gan brīdinājumu slānī.
- alerts.js `railCrossSvg`, `ALERT_STANDALONE` (+ 'rail'); signs-gl.js un app-gl.js — enkurs centrā luksoforam un pārbrauktuvei.
- Versijas: alerts.js v144, signs-gl.js v144, app-gl.js v144. Testi: 132/132.

## v145 — satiksmes ierobežojumi vairs nerādās kartē

- Brīdinājumu režīmā zīmes ar tipu „Satiksmes ierobežojums” (laika ierobežojumi, piem. „P–Pk 7–10, 16–20”) kartē vairs nezīmē — ne ikonas, ne punktus (īpašnieka lēmums 05.11.2026).
- Dati paliek: kartīte „Pēc N m …” braucot tos joprojām rāda ar attālumu un aprakstu.
- signs-gl.js `hideOnMap`; app-gl.js `signs.hideOnMap`. Versijas: signs-gl.js v145, app-gl.js v145. Testi: 132/132.

## v146 — Android izmēģinājuma lietotne (GPS arī ar izslēgtu ekrānu)

- `mobile/` — Capacitor 7 apvalks ap https://growlab.cc (appId `cc.growlab.celazimes`), spraudnis `@capacitor-community/background-geolocation` (priekšplāna serviss ar paziņojumu, `useLegacyBridge`, lai fonā neapstājas pēc 5 min).
- app-gl.js: `nativeGeo()` / `startNativeGps()` — Android lietotnē vieta nāk no telefona (darbojas arī ar izslēgtu ekrānu); pārlūkā viss kā līdz šim.
- `.github/workflows/android.yml` — GitHub pats uzbūvē APK pēc katras izmaiņas `mobile/` un ieliek to izlaidumā `android-test`:
  https://github.com/RicardsL7/cela-zimes/releases/download/android-test/cela-zimes.apk
- Nav pārbaudīts telefonā. Zināmi ierobežojumi: pieteikšanās ar Google lietotnē var nestrādāt (Google aizliedz iebūvētos pārlūkus), e-pasta saite atveras pārlūkā; ikona — Capacitor noklusējuma.
- Versija: app-gl.js v146. Testi: 132/132.

## A01 — tālruņa noplūde kopbraucienos (audits 07.11.2026)

- Kļūda: pasažieris ar tiešu REST pieprasījumu varēja piedāvājumā nomainīt šoferi uz jebkuru lietotāju, atzīmēt to kā pieņemtu un redzēt šī cilvēka tālruni.
- Labojums `supabase/rides-13-guard.sql` (divi slāņi):
  - trigeris `ride_guard_participants`: klients nevar mainīt `ride_offers.driver_id/request_id/id` un `ride_requests.user_id/id`; servera funkcijas (kontu apvienošana u.c.) var;
  - kolonnu tiesības: `authenticated` drīkst UPDATE tikai `status` abās tabulās, `anon` — neko (aizliedz arī pasažierim tieši mainīt `trip`, daļa no A03).
- Lietotnes kods nemainās (tā jau sūta tikai `{status}`).
- Pārbaude: `tests/rides-guard-test.sql` lokālā PostgreSQL ar pilnu shēmu — pirms labojuma uzbrukums izdodas (FAIL), pēc labojuma 30/30 PASS (uzbrukumi noraidīti; pieņemšana, tālrunis saskaņotam pārim, šofera/pasažiera RPC, atcelšana un kontu apvienošana strādā). JS: 133/133.
- Produkcijā: jāpalaiž `rides-13-guard.sql` Supabase SQL redaktorā (ar īpašnieka atļauju), pēc tam faila beigās esošais pārbaudes vaicājums.

## A02 — viens šoferis vienam pieprasījumam (audits 07.11.2026)

- Kļūda: pieņemšana bija trīs atsevišķi pieprasījumi no pārlūka (pieņemt → „matched” → noraidīt pārējos). Divās cilnēs vai pēc tīkla kļūmes vienam pieprasījumam varēja būt divi pieņemti šoferi (lokāli pierādīts: 2) vai pieņemts piedāvājums ar atvērtu pieprasījumu.
- Labojums `supabase/rides-14-accept.sql` (palaist PĒC rides-13-guard.sql):
  - `ride_offer_accept(oid)` — viss vienā transakcijā, pieprasījums bloķēts (`for update`); otrs vienlaicīgs mēģinājums saņem `request_not_open`; atkārtots klikšķis uz to pašu piedāvājumu ir drošs (`already: true`);
  - unikāls indekss `ride_offers_one_accepted` — ne vairāk kā viens pieņemts piedāvājums uz pieprasījumu (ja datubāzē jau ir pārkāpumi, indekss netiek veidots un tiek parādīts saraksts);
  - trigeris `ride_guard_status`: klients tieši drīkst tikai piedāvājumam pending→declined, pending/accepted/declined→cancelled; pieprasījumam open/matched→cancelled. Pieņemt / „matched” / atvērt no jauna — tikai servera funkcijas.
- Lietotne: rides.js izsauc `ride_offer_accept`; ja funkcijas serverī vēl nav (404 PGRST202), izmanto veco ceļu — tāpēc lietotne strādā gan pirms, gan pēc SQL palaišanas. Pogas „Pieņemt/Noraidīt” uz laiku atslēdzas, kļūda parādās saprotamā tekstā (`rideErrorText`); arī „Atcelt” kļūda vairs neiestrēgst.
- Pārbaude lokālā PostgreSQL: `tests/rides-accept-test.sql` 32/32, `tests/rides-accept-parallel.sh` (divas sesijas vienlaikus) 6/6, `tests/rides-guard-test.sql` (A01) 30/30 ar abiem labojumiem. JS: 136/136.
- Versija: rides.js v147, rides-ui.js v147.
- Produkcijā: jāpalaiž `rides-14-accept.sql` (pēc `rides-13-guard.sql`) ar īpašnieka atļauju, pēc tam faila beigās esošais pārbaudes vaicājums.

## A03 — brauciena gaita tikai uz priekšu (audits 07.11.2026)

- Kļūda (lokāli pierādīta): šoferis pabeigtu braucienu varēja pārtīt atpakaļ (done → arrived), jaunu piedāvājumu izveidot uzreiz ar trip='onboard', un iesākta brauciena vidū atcelt to (pieprasījums atvērās no jauna, pasažierim esot mašīnā). Automātiskā atmaksa paļaujas uz to, vai pasažieris bija iekāpis — tātad to varēja apiet.
- Labojums `supabase/rides-15-trip.sql` (palaist PĒC rides-13 un rides-14):
  - `onboard_at` / `done_at` — iekāpšanas un pabeigšanas laiku uzliek datubāze vienu reizi; pēc tam to nevar mainīt neviens (arī servera funkcijas); esošajiem braucieniem aizpilda;
  - trigeris `ride_guard_trip`: gaita tikai uz priekšu un tikai saskaņotam piedāvājumam, „Pabeigts” tikai pēc „Pasažieris iekāpa”; jauns piedāvājums vienmēr sākas ar tukšu gaitu; pēc iekāpšanas lietotne braucienu atcelt nevar (ne šoferis, ne pasažieris — trigeris `ride_requests_guard_started`);
  - `ride_driver_update`: gaitu maina tikai, kamēr pieprasījums saskaņots; pieprasījumu 'done' liek tikai tiešām pabeigtam;
  - `ride_refund_candidates`: „atcelts pirms iekāpšanas” = `onboard_at` nav uzlikts;
  - īpašniekam ar roku labot: `set local cz.trip_repair = 'on'` (lietotnes lietotājiem nedarbojas).
- Lietotne: tas pats noteikums demo krātuvē (`rideTripCheck`); saprotami kļūdu teksti; pasažiera „Jā, atcelt” kļūda neiestrēgst. Servera funkcija ride-pay nav jāmaina (tā skatās trip, kas vairs neiet atpakaļ).
- Pārbaude lokālā PostgreSQL: `tests/rides-trip-test.sql` 39/39; A02 32/32, paralēlais 6/6, A01 30/30 ar visiem trim labojumiem. JS: 138/138.
- Versija: rides.js v148, rides-ui.js v148 (arī admin.html).
- Produkcijā: jāpalaiž `rides-15-trip.sql` (pēc `rides-13-guard.sql` un `rides-14-accept.sql`) ar īpašnieka atļauju, pēc tam faila beigās esošais pārbaudes vaicājums.

## A04 — viena maksājuma lapa braucienam (audits 07.11.2026)

- Kļūda: divi vienlaicīgi „Maksāt ar karti” pieprasījumi (divas cilnes, atkārtots pieprasījums pēc tīkla kļūmes) izveidoja divas Stripe maksājuma sesijas vienam braucienam; datubāzē palika pēdējā, bet apmaksāt varēja abas. Imitācijā pierādīts: 2 sesijas.
- Labojums:
  - `supabase/rides-16-checkout.sql`: `ride_payments.attempt` (mēģinājuma numurs, klients to mainīt nevar), `ride_checkout_begin` un `ride_checkout_save` (rindas bloķēšana; vecāks mēģinājums nepārraksta jaunāku; samaksātu nepārraksta);
  - `supabase/functions/ride-pay/index.ts` (bloks `<checkout-flow>`): jaunu sesiju veido ar Stripe Idempotency-Key `cz-checkout-<brauciens>-<numurs>` — vienlaicīgi pieprasījumi saņem vienu sesiju; atvērtu sesiju atdod atkārtoti; jaunu veido tikai, ja vecā beigusies (citas summas gadījumā veco aizver); ja Stripe par veco sesiju neatbild — jaunu neveido. Stripe kļūdām saglabāts statuss un tips.
  - Lietotne (pārlūks) nemainās — poga jau bija atslēgta klikšķa laikā, atgriešanās adrese vienāda.
- Pārbaude: `tests/rides-checkout-test.sql` 17/17 (lokālā PostgreSQL); JS 147/147, t. sk. 2 un 10 vienlaicīgi pieprasījumi pret Stripe imitāciju → 1 sesija; TypeScript stingrā pārbaude bez kļūdām. Īstā Stripe testa vidē nav pārbaudīts.
- Produkcijā (ar īpašnieka atļauju, šādā secībā): 1) `rides-16-checkout.sql` SQL redaktorā; 2) izvietot servera funkciju `ride-pay` (viens fails index.ts). Vecā ride-pay ar jauno SQL strādā; jaunā ride-pay bez SQL maksājuma lapu neatvērs.

## A05 — daļēja vai gaidoša atmaksa vairs nav „atmaksāts” (audits 07.11.2026)

- Kļūda: abas servera funkcijas atmaksu vērtēja dažādi, un jebkura atmaksa (arī daļēja vai vēl apstrādē esoša) skaitījās pilna: ride-pay 'status' to pierakstīja datubāzē kā „refunded”, „Atmaksāt” pēc daļējas atmaksas atteica („jau atmaksāts”) — pasažieris atlikumu nesaņemtu; gaidoša atmaksa, kas vēlāk neizdodas, palika „atmaksāta”.
- Labojums — viena funkcija `refundState` (bloks `<refund-state>`, burtiski vienāds `ride-pay/index.ts` un `stripe-webhook/index.ts`; tests to pārbauda):
  - skaita atsevišķi: atdots (tikai succeeded), apstrādē (pending / requires_action), neizdevušās; atlikums; stāvoklis none / partial / pending / full;
  - datubāzē „refunded” — tikai, kad visa summa tiešām atdota; nolasa visas atmaksas (arī, ja vairāk par 10);
  - „Atmaksāt”: pilna → „jau atmaksāts”; apstrādē → otru neveido; nav vai daļēja → atmaksā atlikumu; Idempotency-Key `refund-<brauciens>-<atdots>-<neizdevušās>` (vienāds vienlaicīgiem klikšķiem, jauns pēc daļējas vai neizdevušās); kļūdas gadījumā pārbauda vēlreiz (otrs dalībnieks varēja tieši tobrīd atmaksāt);
  - webhook: arī refund.created / refund.updated / refund.failed / charge.refund.updated; samaksāts tiek pierakstīts arī, ja daļēji atmaksāts;
  - lietotne (rides v149): „↩ Atmaksāts”, „↩ Daļēji atmaksāts X no Y” (šoferim poga atmaksā atlikumu), „↩ Atmaksa apstrādē”; atsevišķas ziņas.
- Datubāze nemainās (SQL nav jāpalaiž).
- Pārbaude: JS 152/152 (refundState visi stāvokļi; abu funkciju bloki vienādi; vecās kļūdas imitācija); TypeScript stingrā pārbaude abām funkcijām bez kļūdām. Stripe testa vidē nav pārbaudīts.
- Produkcijā (ar īpašnieka atļauju): izvietot `ride-pay` un `stripe-webhook` (webhook — ar `--no-verify-jwt`, kā līdz šim). Ieteicams Stripe webhook iestatījumos pievienot notikumus refund.updated un refund.failed (bez tiem gaidošas atmaksas stāvokli atjauno lietotne, atverot braucienu).
- Ja datubāzē jau ir maksājumi, kas kļūdas dēļ atzīmēti „refunded”, bet atmaksāti daļēji, — tos jāpārbauda Stripe panelī (atpakaļ uz „paid” statuss automātiski nemainās).

## A06 — noteikumos aizpildīts pakalpojuma sniedzējs un kontakts (audits 07.11.2026)

- `terms.html` un `privacy.html`: sniedzējs / pārzinis — Ričards Liepa, privātpersona, Latvija; kontakts — support.travel24@gmail.com (saite mailto:) visās 4 vietās; noņemtas piezīmes „vēl jāpapildina”; e-pasta sūtītājs — Supabase (kā šobrīd iestatīts).
- Personīgais e-pasts publiski netiek rādīts (tests pārbauda, ka lapās ir tikai atbalsta adrese).
- Dokumentu versijas nemainītas (2026-10-23 / 2026-11-01): aizpildīta tikai identitāte, lietotājiem atkārtoti piekrist nav jāprasa.
- Pārbaude: JS 153/153. Juridiski nav pārbaudīts — pirms īstas naudas ieteicams parādīt juristam; ja Supabase iestatīs citu e-pasta sūtītāju (piem. Resend/Brevo SMTP), tas jāpieraksta privātuma politikas 7. punktā.

## A07 — MapLibre 4.7.1 → 6.15.0 (audits 07.11.2026)

- Ievainojamība GHSA-jrc7-96c5-q579 (CVE-2026-85061, kritiska): `DOM.sanitize()` izlaida katru otro bīstamo atribūtu — kartes autortiesību teksts (attribution) no ārēja stila / flīžu servera (OpenFreeMap) varēja izpildīt JavaScript lietotnē bez neviena klikšķa. Labots ≥ 6.4.1; 4.x/5.x labojuma nav. Lokāli pierādīts ar mūsu lietotni: ar 4.7.1 ļaunprātīgs attribution izpildījās (`__xss=1`), ar 6.15.0 — nē.
- Izvēlēta 6.15.0 (izlaista 18.10.2026, ≥ 2 nedēļas veca; jaunākās 6.16.0 vēl neņemu).
- Izmaiņas:
  - `index.html` / `index-gl.html`: MapLibre 6 ir tikai ES modulis — `<script type="module">` uzliek `window.maplibregl`; visi nākamie skripti `defer` (pārlūks tos izpilda pēc moduļa, tajā pašā secībā); CSS 6.15.0. Darba pavediens (worker) ielādējas no unpkg caur pašas bibliotēkas blob pārvadu.
  - `app-gl.js`: trūkstošie zīmju/brīdinājumu attēli — `setMissingStyleImageResolver` (MapLibre 6), rezervē `styleimagemissing`; `zoomLevelsToOverscale: undefined` (ceļu flīzes kā 4.x — ceļu indeksam tie paši gabali); skaidra ziņa, ja MapLibre neielādējas (nav interneta) vai pārlūkam nav WebGL2 (6.x WebGL1 vairs neatbalsta).
  - `signs-gl.js`: `loadImage` atgriež solījumu (vienu uz attēlu; izpildās arī kļūdas gadījumā).
  - Pārbaudīts, ka kods neizmanto 5.x/6.x noņemto API (map.transform, antialias opcija, `on().on()` ķēdes, setData 2. parametrs, iekļauti skripti).
- Pārbaude: `tests/map-smoke.js` (Playwright, Chromium ar programmatūras WebGL) — 4.7.1 un 6.15.0 salīdzinājums: tie paši slāņi un avoti, kamera, marķieri, popup, maršruts, GPS bulta, brīdinājuma ikonas, stila maiņa — vienādi; ekrānuzņēmumi vienādi; 6.15.0 XSS neizpildās; bez WebGL / bez unpkg — ziņa ekrānā. JS 155/155.
- Nav pārbaudīts: īstā OpenFreeMap karte ar flīzēm un fontiem (testa vidē tīkls bloķēts), īsts telefons / Android lietotne. Pēc izlaišanas vērts atvērt growlab.cc telefonā un pabraukt pa karti.
- Produkcijā nekas nav jāpalaiž — GitHub Pages jau rāda jauno versiju.

## A08 — testi atkārtojami arī Windows; automātiski testi GitHub (audits 07.11.2026)

- `.gitattributes`: visi teksta faili ar LF rindu beigām (arī Windows ar core.autocrlf); attēli/arhīvi — bināri. `tests/run.js` turklāt pats pārvērš CRLF → LF (pārbaudīts: visas repozitorija kopija ar CRLF — 157/157).
- `.github/workflows/tests.yml` („Testi”) — katrai izmaiņai main zarā un katram pull request, bez slepenām atslēgām:
  - JS testi uz ubuntu-latest **un** windows-latest (Node 22);
  - datubāze: PostgreSQL 16 → `tests/run-sql.sh` (visi 25 `supabase/*.sql` produkcijas secībā, drošības labojumi divreiz, 7 SQL scenāriji + 2 sesiju tests) — lokāli 190/190; kļūdas gadījumā kods 1 (pārbaudīts ar apzināti bojātu scenāriju);
  - karte: `tests/map-smoke.js` ar to pašu MapLibre versiju, ko lieto lietotne (no oficiālā GitHub izlaiduma), Chromium; spriedums ar kodu 1; ekrānuzņēmums kā artefakts.
- `tests/sql/supabase-stub.sql` — Supabase lomu / auth aizstājējs tikai testiem. Tests pārbauda, ka run-sql.sh sarakstā ir visi `supabase/*.sql` un visi `tests/*-test.sql` (jauns fails bez testa neaizies nepamanīts).
- README: kā palaist testus lokāli.
- Ieteicams (īpašniekam, GitHub iestatījumos): Settings → Branches → main → „Require status checks to pass” (Testi), lai izmaiņas bez zaļiem testiem nevar ielikt.

## A09 — sakārtotas migrācijas, datubāzes pārbaude, jauns README (audits 08.11.2026)

- `supabase/ORDER.txt` — vienīgais migrāciju secības saraksts (26 faili); `tests/run-sql.sh` 2. daļa uzbūvē datubāzi tieši pēc tā.
- Pārbaudīts automātiski: katru vecāku failu palaižot atkārtoti pilnā datubāzē, 11 faili atjauno vecākas funkciju versijas (piem. `rides-2` atceltu A03 — `ride_driver_update`; `rides-7`, `reports`, `rides-9`, `stats-f16` — vecākus kontu/ziņojumu/statistikas kodus; `reports` un `coins-1` atkārtoti krīt ar kļūdu). Šiem failiem sākumā aizsardzība: ja `cz_migrations` rāda jaunākus — atsakās (`set cz.allow_rerun = 'on'` — apzinātai atkārtošanai). Pārējie paliek palaižami atkārtoti.
- `supabase/rides-17-migrations.sql` — tabula `cz_migrations` (lietotnei neredzama), atzīmē 1–25, palīgfunkcijas `cz_migration_begin/done` nākamajām migrācijām; prasa, lai 1–25 jau palaisti.
- `supabase/status.sql` — ģenerēts (`tests/gen-status.sh`), tikai lasošs „shēmas eksports”: salīdzina visas funkcijas (pēc teksta — neatkarīgi no PostgreSQL versijas), kolonnas, trigerus, politikas, indeksus, RLS, lietotnes tiesības un atzīmētās migrācijas; „VISS KĀRTĪBĀ” vai problēmu saraksts. CI pārbauda, ka tas ir aktuāls, ka uz pareizas datubāzes saka „VISS KĀRTĪBĀ” un ka pamana vecu funkcijas versiju.
- `tests/sql/supabase-stub.sql`: funkciju noklusējuma tiesības kā Supabase (anon/authenticated var izsaukt jaunas funkcijas, ja fails neatsauc).
- `supabase/MIGRATIONS.md` — failu tabula (ko dara, vai drīkst atkārtot), kā palaist migrāciju produkcijā, kā rakstīt jaunu, jauns Supabase projekts no nulles, rezerves kopijas un atjaunošana (ar brīdinājumu par trigeriem).
- `README.md` pārrakstīts (pašreizējā arhitektūra, faili, datubāze, testi, ierobežojumi).
- Pārbaude: SQL 212/212 (t. sk. 11 aizsardzības, status.sql), JS 161/161.
- Pamanīts (nav labots; sk. A10 — datu noplūdes nav): Supabase noklusējuma dēļ `ride_driver_acct`, `traffic_report`, `report_type_ttl`, `coin_trust_factor` var izsaukt arī anon (faili atsauc tikai `public`).
- Produkcijā: pēc 22–25 palaist arī `rides-17-migrations.sql`, tad `status.sql` (ar īpašnieka atļauju).


## A10 — drošības politika (CSP), bez sveša JavaScript, rāmja aizsardzība (audits 08.11.2026)

- GitHub Pages neļauj iestatīt HTTP galvenes, tāpēc CSP ir `<meta http-equiv="Content-Security-Policy">` katras lapas
  (`index.html`, `index-gl.html`, `admin.html`, `privacy.html`, `terms.html`) `<head>` sākumā, uzreiz pēc `charset`:
  - `script-src 'self'` — bez `unsafe-inline` / `unsafe-eval` / CDN; vienīgais iekļautais skripts (MapLibre imports) pārcelts uz `maplibre-load.js`;
  - `connect-src` — tikai Supabase projekts un lietotnes izmantotie serveri (OpenFreeMap, OSM, Overpass, Mapillary, Photon,
    Nominatim, OSRM, Open-Meteo); `admin.html` — tikai Supabase; juridiskās lapas — neko;
  - `worker-src 'self'`, `object-src 'none'`, `frame-src 'none'`, `base-uri 'self'`, `form-action 'self'`, `upgrade-insecure-requests`;
  - `style-src` atļauj `'unsafe-inline'` (lietotne plaši lieto `style="…"`) un Google Fonts; `img-src https:` (Mapillary foto, zīmju attēli).
  - `<meta name="referrer" content="strict-origin-when-cross-origin">`.
- SRI vietā — **MapLibre no pašas lapas** (`vendor/maplibre-gl-6.15.0/`): SRI moduļa `import` un MapLibre worker (no CDN
  tas tiek palaists caur `blob:` ar vēl vienu `import`) nevar pārbaudīt. `vendor/vendor.lock` — arhīvs no github.com
  (oficiālais `dist.zip`, tas pats, ko lietoja kartes tests) un katra faila SHA-256; GitHub Actions „Bibliotēkas (vendor)”
  (`.github/workflows/vendor.yml`, `tools/vendor.sh`) lejupielādē, pārbauda un saglabā failus. Worker tagad no tās pašas adreses.
- `guard.js` (pirms visiem pārējiem): lapa rāmī (iframe) tiek paslēpta un mēģina atvērties pa visu logu — `frame-ancestors`
  / `X-Frame-Options` meta tagā nedarbojas.
- Android lietotne (Capacitor, `server.url`) ievieto savu skriptu tieši pēc `<head>` — pirms CSP meta taga, tāpēc to CSP
  neietekmē; tests pārbauda, ka `<head>` paliek bez atribūtiem un CSP ir pirmais pēc `charset`.
- Testi: `tests/run.js` +4 (CSP katrā lapā; katrs serveris, ko JS izsauc, ir `connect-src`; vendor/ SHA-256 = vendor.lock;
  kartes tests) — 165/165. `tests/map-smoke.js`: CSP spēkā — 0 pārkāpumu kartē (stils, flīzes, glyph, ikonas, maršruts,
  stila maiņa), worker ielādēts no `vendor/`, admin/privacy/terms bez pārkāpumiem, lapa svešā rāmī — `display: none`.
  Pārbaudīts arī pretēji: izņemot serveri no CSP, abi testi krīt.
- Nav iespējams bez cita hostinga (lēmums īpašniekam): HTTP galvenes (`frame-ancestors`, `X-Frame-Options`, CSP Report-Only
  ziņojumi). Iespēja — Cloudflare priekšā growlab.cc (Transform Rules / Workers pievieno galvenes; tā pati CSP).
- A09 piezīme pārbaudīta: `traffic_report` anon izsaukt NEVAR (`stats-f16` atsauc); `ride_driver_acct` bez pieslēgšanās
  atgriež tukšu (`auth.uid()`), `report_type_ttl` / `coin_trust_factor` — tikai aprēķini bez datiem. Datu noplūdes nav;
  tiesību sakārtošana (atsaukt anon palīgfunkcijām) — atsevišķs mazs darbs.
- Versijas: `guard.js?v=151`, `maplibre-load.js?v=151`, `app-gl.js?v=151`.

## A11 — regulāra vecu datu tīrīšana un brīdinājums par kļūmēm (audits 08.11.2026)

- Problēma: veci dati tika dzēsti tikai tad, kad kāds rakstīja jaunus (`report_create`, `traffic_report`, `presence_update`);
  ja neviens neraksta — dati palika ilgāk, nekā solīts `privacy.html` 9. punktā.
- `supabase/cleanup-1.sql` (ORDER.txt Nr. 27; pirmā migrācija ar `cz_migration_begin/done`):
  - `cz_cleanup()` — ziņojumi (ar atzīmēm, kaskādē) derīguma beigas + 2 d., ātruma mērījumi 28 d., mērījumu skaitītāji 1 d.,
    vieta citu kartē 5 min bez atjaunošanas, konta pārneses kodi pēc derīguma, Stripe notikumu ID 90 d., novecojuši braucieni
    (`ride_expire`), pg_cron vēsture 7 d. Katrs solis savā blokā — kļūda vienā neaptur pārējos, tiek pierakstīta.
  - pg_cron darbs `cz-cleanup` ik 5 min (tātad vieta kartē pazūd ≤ 10 min — kā solīts); fails pats ieslēdz pg_cron.
  - `cz_cleanup_runs` — katra palaišana (laiks, cik izdzēsts, kļūdas), 7 dienas; lietotnei neredzama.
  - `cz_cleanup_status()` (tikai īpašniekam) — `admin.html` augšā sarkans brīdinājums, ja darbs nav ieplānots vai pēdējā
    veiksmīgā > 20 min (ar pēdējo kļūdu); ja strādā — piezīme apakšā (cik 24 h izdzēsts). Fails vēl nav palaists → paskaidrojums.
  - `cz_health()` (anon, bez datiem) — `.github/workflows/monitor.yml` „Uzraudzība” reizi stundā; ja tīrīšana nestrādā →
    darbs neizdodas → GitHub e-pasts. Kamēr fails produkcijā nav palaists — tikai brīdinājums.
  - `status.sql` (ģenerēts) — jauna pārbaude „plānotājs … nav ieplānots”.
- Testi: `tests/cleanup-test.sql` (34: ko dzēš / ko atstāj katrā tabulā, kaskāde, braucieni, pieraksts, tiesības, kļūda vienā
  solī, brīdinājums pēc 20 min, darbs noņemts); `supabase-stub.sql` — pg_cron aizstājējs; SQL 247/247, JS 167/167.
- Privātuma politika nav mainīta (termiņi tie paši — tagad tos ievēro arī tad, ja neviens neraksta).
- Versija: `admin.js?v=152`.
- Produkcijā: pēc 22–26 palaist `cleanup-1.sql`, tad `status.sql` (ar īpašnieka atļauju).
- 08.11.2026 produkcijā palaisti 22–27 (rides-13 … cleanup-1). Pirmajā `status.sql` palaišanā produkcijā pgcrypto funkcijas
  rādījās kā „trūkst”: Supabase pgcrypto ir shēmā `extensions`, bet testu aizstājējs to lika `public`. Labots
  (`tests/sql/supabase-stub.sql` — `with schema extensions`), `status.sql` pārģenerēts; lietotnes SQL pgcrypto nelieto.

## A12 — paneļi ar tastatūru un ekrāna lasītāju (audits 08.11.2026)

- Problēma: atvērtā panelī (iestatījumi, „Ziņot”, „Kopā”, Garāža …) tastatūras fokuss palika fonā; Esc strādāja tikai iestatījumos.
- `sheets.js` (jauns, ielādējas pirms `auth.js`): vēro paneļu atribūtu `hidden` (MutationObserver) — atvēršanas vietas kodā nav jāmaina.
  - `role="dialog"`; modālajiem (iestatījumi, Ziņot, „Kā ieslēgt?”, Garāža, Kopā) `aria-modal="true"`.
  - Atverot fokuss — uz paneļa virsrakstu (ekrāna lasītājs nolasa nosaukumu); ja kods jau fokusēja lauku panelī — atstāj.
  - Modālajiem fons ekrāna lasītājam paslēpts (`aria-hidden`), Tab / Shift+Tab riņķo panelī. Pilnekrāna pārklājumiem
    (piekrišana, Garāžas pirkums) fons arī `inert`.
  - Esc aizver augšējo paneli (caur tā pogu „Aizvērt”); piekrišanu — ne. Ja raksta meklēšanā ārpus paneļa — Esc pieder meklēšanai.
  - Aizverot fokuss atgriežas uz pogas, ar ko atvēra (arī ja atvēra ar peli/pirkstu), citādi uz paneļa pogu rīkjoslā.
  - Rīkjoslas pogām `aria-controls` + `aria-expanded` (atvērts / aizvērts).
  - Ja panelī nomainās saturs un fokuss pazūd (piekrišanas solis „Nepiekrītu”, Garāžas dialogs) — fokuss atpakaļ panelī.
- Apzināti: stāvēšanas un vietu paneļi ir ne-modāli (tajos vietu izvēlas, pieskaroties kartei); arī modālo paneļu laikā karti
  var pavilkt — tāpēc `inert` fonam tikai pilnekrāna pārklājumiem (ne paneļiem, kas aizņem ekrāna apakšu).
- Testi: kartes testā (Chromium) ar tastatūru — iestatījumi, Ziņot, stāvēšana, Garāžas pirkuma dialogs, piekrišanas ekrāns
  jaunam lietotājam (fokuss, fons, Tab 40×, Esc, fokuss atpakaļ, aria-expanded); pretēji pārbaudīts — bez `sheets.js` tests krīt.
  `tests/run.js` +2 (169/169).
- Versijas: `sheets.js?v=153`, `style-gl.css?v=153`.

## A13 — ārējo servisu kvotas: mērīšana, rinda, pauze, fona cilnes (audits 08.11.2026)

- `netguard.js` (jauns, pirmais skripts): visi lapas `fetch` iet caur to.
  - Mēra katram serverim (šodien / 7 d., kļūdas, 429/503, aizturēti, vidējais laiks) — iestatījumos ar `?dev=1`
    („Tīkla pieprasījumi šajā ierīcē”), konsolē `czNet.stats()`; glabā tikai šajā ierīcē (localStorage, 7 dienas).
  - Bezmaksas serveriem rinda pēc noteikumiem (Nominatim ≤ 1/s un 1 vienlaikus, OSRM ≤ 1/s, Overpass ≤ 2 vienlaikus) un
    pauze pēc 429/503/502/504 vai kļūmes: 5 s → 10 s → … ≤ 5 min (Retry-After ≤ 10 min; Overpass pēc 429 ≥ 30 s).
    Pauzē pieprasījumi uzreiz atgriež kļūdu — serveris netiek dauzīts. Bez interneta pauzi neliek.
  - Supabase un pārējos tikai skaita (maksājumus/kontus neaptur).
- Overpass: agrāk katrs vaicājums gāja abiem serveriem reizē (2× slodze); tagad veselākajam, otram — tikai pēc 4 s vai kļūdas.
- **Atrasta kļūda:** ja Mapillary flīze neielādējās (serveris / internets), lietotne to mēģināja atkal ik 100 ms — kartes testā
  512 pieprasījumi minūtē. Tagad pauze 5 s … 2 min (testā — 7).
- Nominatim tikai pēc „Meklēt” (tā noteikumi aizliedz meklēšanu rakstīšanas laikā); rakstot — Photon.
- Fona cilnē nepieprasa: laikapstākļi, „Kopā” bez aktīva brauciena (aktīvā — vieta jāsūta arī fonā); atgriežoties — uzreiz.
  Ziņojumi, sastrēgumi, citi braucēji fonā neaptaujāja jau agrāk.
- `README.md` — „Mērogošana un ārējie servisi”: slodze uz lietotāju stundā katram servisam un kur kura servisa robeža.
  Galvenais: **Overpass publiskais serveris lietotnei kopā atļauj ~100 vaicājumus dienā** — jau ar dažiem desmitiem aktīvu
  lietotāju jāpāriet uz iepriekš sagatavotiem datiem (kā `data/osm/cameras.json`) vai savu serveri. Mērķa lietotāju skaits —
  īpašnieka lēmums.
- Testi: `run.js` +7 (pauze, pieaugums, Retry-After, Nominatim rinda, Supabase neaptur, atcelšana rindā, katram CSP serverim
  ierobežojums, Overpass/Mapillary/fona cilnes) — 176/176; kartes testā — netguard ieslēgts un skaita.
- Avoti: Overpass — wiki.openstreetmap.org/wiki/Overpass_API; OSRM — github.com/Project-OSRM/osrm-backend/wiki/API Usage Policy;
  Photon — github.com/komoot/photon/wiki; OpenFreeMap — openfreemap.org; Nominatim — operations.osmfoundation.org/policies/nominatim.
- Versijas: `netguard.js?v=154`, `app-gl.js?v=154`, `rides-ui.js?v=154`, `style-gl.css?v=154`.

## A14 — Android: lockfile, parakstīts laidiens, ierīces tests, saites lietotnē (audits 08.11.2026)

- **Atkarības:** `mobile/package-lock.json` (precīzas versijas + kontrolsummas) — to uztur GitHub Actions
  „Android atkarības (lockfile)” (`android-lock.yml`, bez instalēšanas skriptiem); `android.yml` būvē ar `npm ci`
  (bez lockfile — skaidra kļūda). Node 22. Jauns spraudnis `@capacitor/app` (saites lietotnē).
- **Parakstīts laidiens:** ja GitHub Secrets ir `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`,
  `ANDROID_KEY_PASSWORD` — parakstīts APK (telefonam, atjauninās virs vecā) un AAB (Google Play); versionCode = būvējuma
  numurs. Atslēgas failu darbplūsma izdzēš arī kļūdas gadījumā; atslēgu izveido tikai īpašnieks (`mobile/README.md`).
  Bez atslēgas — testa APK kā līdz šim (brīdinājums Actions).
- **Saites lietotnē (e-pasta pieslēgšanās, Google, Stripe atgriešanās):** Android App Links — `patch-android.js` pievieno
  `https://growlab.cc` filtru (autoVerify); `.well-known/assetlinks.json` darbplūsma izveido pati no parakstīšanas
  sertifikāta (`_config.yml` — GitHub Pages to publicē); `app-native.js` lietotnē ielādē atvērto adresi (tikai savu
  domēnu; to pašu otrreiz ne; žurnālā bez atslēgām), un auth.js / rides-ui.js to apstrādā kā pārlūkā.
  Darbojas pēc parakstīta laidiena (verificēts domēns); līdz tam saites atveras pārlūkā kā agrāk.
- **Ierīces tests:** `android.yml` darbs „device” — Android 14 emulatorā `mobile/scripts/device-test.sh`: instalēšana,
  atļaujas, App Links filtrs, palaišana bez avārijas, growlab.cc ielāde, spraudņi, growlab.cc saite atveras lietotnē.
  Laidienu lapā APK nonāk tikai, ja tests izdevās; ekrānuzņēmumi un logcat — artefakts `device-test`.
  Ar roku (telefonā) — saraksts `mobile/README.md` (īsts GPS, e-pasts, Google, Stripe, TalkBack, 2 telefoni).
- Testi: `run.js` +5 (181/181), t.sk. `patch-android.js` uz parauga Android projekta un `app-native.js` (vm).
- **Ierīces tests atrada kļūdu:** lietotne ielādē dzīvo lapu (`server.url`), kurā nav `@capacitor/core`, tāpēc
  `Capacitor.registerPlugin` tur neeksistē — ir tikai `Capacitor.Plugins.*`, ko ievieto Android apvalks. Gan saišu
  apstrāde (`app-native.js`), gan **fona GPS (v146, `nativeGeo` app-gl.js)** klusām nestrādāja — lietotne lietoja parasto
  pārlūka GPS. Tagad abi lieto `registerPlugin`, ja ir, citādi `Capacitor.Plugins.*`; `addWatcher` id der gan tieši,
  gan kā Promise. Ierīces tests pārbauda arī `[cz-native] gatavs` (app-native.js lietotnē redz spraudni).
- Versija: `app-native.js?v=156`, `app-gl.js?v=156`; Android `versionName` 0.2.0.

## A15 — konta dzēšana neizdzēš otra dalībnieka braucienu un maksājumu (audits 08.11.2026)

- **Problēma:** dzēšot kontu, datubāze kaskādē izdzēsa arī otra cilvēka datus — pasažiera braucienu ar šoferu
  piedāvājumiem, šofera braucienus ar pasažieru maksājuma ierakstiem (`ride_payments` — saite ar Stripe), čatu, vērtējumus.
  Kontu varēja dzēst arī brauciena vidū vai nepabeigtas atmaksas laikā.
- **Īpašnieka lēmums (08.11.2026):** „anonīms ieraksts” + jauna privātuma politikas un noteikumu versija.
- **`supabase/account-1-delete.sql` (Nr. 28):**
  - `account_delete_check()` / `delete_my_account()` — nedzēš, ja ir aktīvs brauciens, maksājuma lapa atvērta < 24 h
    vai samaksāts brauciens atcelts pirms iekāpšanas, bet atmaksa nav pabeigta (`account_busy`); viena dzēšana vienlaikus.
  - Trigeris `profiles_erase_rides` (darbojas arī, ja lietotāju dzēš Supabase panelī) + ārējās atslēgas `ON DELETE SET NULL`:
    braucieni bez vēstures — dzēsti; ar vēsturi — otram paliek bez dzēstā ID, adreses, piezīmes, precīzām koordinātām
    (~1 km) un pēdējām atrašanās vietām; maksājuma ieraksts paliek. Dzēstā čata ziņas, tālrunis, profils, Stripe piesaiste,
    vērtējumi par viņu — dzēsti; viņa doto vērtējumu zvaigznes paliek bez komentāra un autora. Ja abi dzēsuši — brauciens dzēsts.
  - Vērtēt dzēstu lietotāju nevar (`other_deleted`); ziņot par braucienu — var.
  - `status.sql` tagad pārbauda arī ārējo atslēgu darbību (CASCADE / SET NULL).
- **Edge funkcijas** (jāizvieto): `ride-pay` `close` pārbauda `account_delete_check` pirms Stripe konta slēgšanas (409);
  `stripe-webhook` un `sync` — ja pasažieris dzēsts, maksājumu pieraksta šofera vārdā.
- **Lietotne v157** (`rides.js`, `rides-ui.js`, `auth.js`): dzēšot — vispirms pārbaude (nepabeigtu atmaksu mēģina pabeigt
  uzreiz), iemesli latviski; tad Stripe konts, tad dzēšana. Ja datubāzē vēl nav Nr. 28 — nedzēš (vecā versija dzēstu otra
  datus) un iesaka rakstīt atbalstam. Vēsturē — „Dzēsts lietotājs”, bez vērtēšanas formas.
- **Politika:** `privacy.html` un `terms.html` versija 2026-11-08 (visiem vienreiz piekrišanas logs) — kas paliek otram,
  kad kontu nevar dzēst.
- Testi: `tests/account-delete-test.sql` (42), `run.js` +6 (187/187), `run-sql.sh` 290/290; vecākie migrāciju faili
  ar `cz_migration_begin` (27) tagad paši atsakās palaisties pēc 28 (pārbaudīts).

## A16 — citu braucēju punkti kartē vairs nav publiski izsekojami (audits 08.11.2026)

- **Problēma:** braucēja punkts (~20 m, ik 20 s, virziens, tēls) bija nolasāms jebkuram, arī bez konta, 55 × 60 km
  laukumā; rādīšana ieslēdzās kopā ar ātruma dalīšanu. Punktus varēja savienot ceļā un atrast mājas / darbu.
- **Īpašnieka lēmums (08.11.2026):** atsevišķs slēdzis; ~150 m + pēc 1 min; redz tikai braucot, ap sevi.
- **`supabase/presence-2-privacy.sql` (Nr. 29):** piekrišana `show_on_map` (≥ 2026-11-08) — ātruma dalīšana vairs
  neieslēdz; ~150 m; redzams pēc ≥ 60 s nepārtrauktas braukšanas; atjaunošana ≥ 25 s; līdzšinējie punkti dzēsti.
  `presence_nearby(mana vieta, ātrums)` — tikai `authenticated`, tikai ≥ 15 km/h, ≤ 15 km, ≥ 12 s; pirmās 60 s / 200 m —
  tukšs; lēciens > 250 km/h — no jauna; skatītāja vieta (~50 m) `presence_viewers`, dzēsta apstājoties / pēc 10 min
  (arī `cz_cleanup`). Vecā publiskā `presence_nearby(laukums)` dzēsta.
- **Lietotne v158** (`presence.js`, `reports.js`, `traffic-gl.js`, `garage.js`, `auth.js`, `admin.js`): iestatījumos
  „Rādīt mani citu kartē” (noklusēti izslēgts, piekrišana serverī); citus rāda tikai braucot (sava vieta, nevis kartes
  laukums), bez konta — nerāda; ātruma dalīšanas teksts vairs nesola vietu citu kartē (versija nemainās — šaurāk).
- **Politika** `privacy.html` 2026-11-08b (vēlreiz piekrišanas logs): §6 vieta citu kartē un citu redzēšana, §8 termiņi.
- **Atlikušais risks:** viltots „brauciens” ar daudziem anonīmiem kontiem joprojām var redzēt punktus ap sevi (≤ 15 km,
  ~150 m, ne biežāk kā ik 12 s) — daudz grūtāk nekā līdz šim, bet ne neiespējami.
- Testi: `tests/presence-privacy-test.sql` (27), `run.js` +4 (191/191), `run-sql.sh` 318/318.

## B01 (audits 2) — produkcija panākta (08.11.2026)

- Pēc īpašnieka lūguma produkcijā palaisti SQL **28** (`account-1-delete.sql`) un **29** (`presence-2-privacy.sql`).
  Pirms tam pārbaudīts stāvoklis (1–27, ārējās atslēgas CASCADE, vecā `presence_nearby` bija publiska); pēc tam
  `status.sql` — **VISS KĀRTĪBĀ**; ārējās atslēgas — SET NULL; vecā publiskā `presence_nearby(laukums)` dzēsta, jaunā —
  tikai pieteikušies; `cz_cleanup` un `cz_health` strādā; braucienu skaits nemainījās (28).
- Edge funkcijas izvietotas no repozitorija (sha256 sakrīt): `ride-pay` (iepriekš bija 29.10. versija — bez A04 dubultā
  maksājuma, A05 atmaksu un A15 labojumiem) un `stripe-webhook` (iepriekš 28.10. versija). Pirms izvietošanas —
  `deno check`. `stripe-webhook` JWT pārbaude izslēgta (Stripe sūta bez JWT), startē bez kļūdām; `ride-pay` bez
  pieteikšanās atbild 401.
- Nav pārbaudīts: īsts maksājums / atmaksa Stripe testa režīmā (audits B18) un konta dzēšana ar īstu kontu dzīvajā vietnē.

## B02 (audits 2) — atvērtie braucieni vairs neatklāj precīzu adresi un vārdu (08.11.2026)

- **Problēma:** jebkurš pieteicies konts (arī tikko izveidots anonīms) nolasīja visus atvērtos pieprasījumus ar precīzām
  koordinātām, adresi, piezīmi un pasažiera vārdu; arī jebkurš piedāvājums atvēra visu.
- **`supabase/rides-18-open-privacy.sql` (Nr. 30):** `requests_read` — tikai pasažieris un šoferis ar pieņemtu
  piedāvājumu (`was_accepted`). Šoferu sarakstam `ride_requests_open(laukums)` un `ride_requests_coarse(id)`: ~1 km,
  apdzīvotā vieta, laiks, vietas, statuss, pasažiera vērtējums — bez vārda, adreses, piezīmes, konta ID; ne anon.
- **Lietotne v159** (`rides.js`, `rides-ui.js`): saraksts no jaunās funkcijas (pirms SQL Nr. 30 — vecais ceļš);
  kartītē „Pasažieris”, vieta „Ap Rīga (~1 km)”, vērtējums un paskaidrojums; gaidošie piedāvājumi — aptuveni,
  pieņemtie — precīzi (navigācija pie pasažiera kā līdz šim). Pasažiera formā paskaidrots, ko šoferi redz.
- **Politika:** `privacy.html` 3. punkts papildināts (redzamība samazinājās — versija nemainās).
- **Produkcijā:** Nr. 30 palaists 08.11.2026 ar īpašnieka atļauju; `status.sql` — VISS KĀRTĪBĀ; `requests_read` =
  `(user_id = auth.uid()) OR ride_request_exact(id)`; `ride_requests_open` — ne anon; braucieni neskarti (28).
- Testi: `tests/open-privacy-test.sql` (14), `run.js` +3 (194/194), `run-sql.sh` 333/333.

## B03 (audits 2) — kopbrauciena maksa = ceļa izdevumu daļa, ne peļņa (08.11.2026)

- **Problēma:** kopš v92 šoferis drīkstēja prasīt līdz 300 € jebkuram braucienam, un lietotne ietur 10 % komisiju.
  Tas izskatās pēc komercpārvadājuma („par maksu profesionālas darbības veidā”, Autopārvadājumu likums 1. p. 26. p.),
  kam vajag licences kartītes, ATD reģistrāciju un datu sūtīšanu VID pēc katra brauciena (MK Nr. 541).
- **Īpašnieka lēmums:** modelis „izdevumu dalīšana”.
- **`supabase/rides-19-cost-share.sql` (Nr. 31):** griesti = attālums × 1,3 × 12 c/km, vismaz 2 € (Rīga → Liepāja ≈ 30,44 €);
  šoferu saraksts atdod `cap_cents`; `ride_fare_cap_cents` — ne anon.
- **Lietotne v160** (`rides.js`, `rides-ui.js`, `auth.js`): tā pati haversina formula (cents sakrīt ar datubāzi), lauks
  „Ceļa izdevumu daļa (neobligāti, līdz X)”, skaidrs paziņojums, ja summa par lielu; noteikumi lietotnē.
- **Noteikumi:** `terms.html` — „Kopbraucieni ir izdevumu dalīšana…”, versija 2026-11-08b (piekrišanas logs no jauna).
- **Juristam un grāmatvedim:** dokuments „Maksājumu juridiskā sagatavošana” (jautājumi, MK 541 prasības, kontrolsaraksts
  pirms `PAY_LIVE`). Īsti maksājumi paliek izslēgti, līdz jurists to apstiprina.
- **Produkcijā:** Nr. 31 palaists 08.11.2026 ar īpašnieka atļauju; `status.sql` — VISS KĀRTĪBĀ; Rīga → Liepāja = 3044;
  `ride_fare_cap_cents` un `ride_requests_open` — ne anon; gaidošu piedāvājumu nebija, braucieni neskarti (28).
- Testi: `tests/cost-share-test.sql` (9), `run.js` +3 (197/197), `run-sql.sh` 343/343, kartes tests — kārtībā.

## B04 (audits 2) — ārējie servisi: sagatavota pāreja uz maksas plāniem (10.11.2026)

- **Īpašnieka lēmums:** šobrīd 0 €; maksas servisus pērk kopā ar īsto maksājumu ieslēgšanu (`PAY_LIVE`), jo tieši tad
  lietotne kļūst komerciāla. Cenas un noteikumi — README „Ārējie servisi: pāreja uz komerciālu lietošanu”.
- **`services.js` (jauns, v161):** visu maršruta, meklēšanas un laikapstākļu serveru adreses vienā vietā; citur kodā tās
  vairs nav ierakstītas (`nav.js`, `park-gl.js`, `places.js`, `app-gl.js`).
- **Rezerves maršruta serveris:** ja OSRM demo neatbild, saka „par daudz” vai ir pauzē — `osrmFetch` jautā FOSSGIS
  (routing.openstreetmap.de, tas pats OSRM API). „Nav maršruta” (4xx) rezervei nejautā. Viens serveris — ≤ 12 s.
- **`supabase/functions/weather` (jauna, NAV izvietota):** laikapstākļi ar Open-Meteo maksas atslēgu no Secrets;
  vieta noapaļota ~1 km, 10 min kešs, ≤ 30/min no IP, tikai vajadzīgie lauki; bez atslēgas — 503 (bezmaksas API neizmanto).
  Lietotne to izmantos, tiklīdz `services.js` norādīs uz to (pievieno publisko anon atslēgu galvenē).
- **Atsauces „Datu avoti”:** saites uz OSM autortiesībām un Open-Meteo (CC BY 4.0), FOSSGIS maršruti, „Labot karti”.
- **Blakus atrastas un labotas kļūdas:**
  - A13 „vispirms veselākais Overpass serveris” nestrādāja: `czNet.health` citos skriptos ir netguard.js iekšējais
    objekts (bez `.health`) — tagad `czNetHealth()`. Konsolē statistika: `window.czNet.stats()`.
  - Iestatījumu panelī Tab izkrita no paneļa, ja aizvērtā „Datu avoti” bija saites — fokusa slazds tagad neskaita
    aizvērtas `<details>` saturu (`sheets.js`).
- **Versijas v161:** services, netguard, sheets, nav, places, app-gl, park-gl.
- Testi: `run.js` 203/203 (+6 B04), kartes tests kārtībā, `tests/weather-fn-test.ts` (deno) 12/12.

## B05 (audits 2) — atrašanās vietas vaicājumi vairs neiet uz Krieviju; politikā visi karšu pakalpojumi (10.11.2026)

- **Overpass:** izņemts rezerves serveris maps.mail.ru (VK, Krievija) — no lietotnes (`services.js` → `CZ_SERVICES.overpass`,
  `app-gl.js`), CSP, `netguard.js`, nakts datu skripta `tools/build-osm.mjs` un vecā `app.js`. Paliek overpass-api.de (FOSSGIS,
  Vācija). ES alternatīvu Private.coffee (Austrija) pārbaudīju — 10.11. neatbildēja, OSM forumā (03.2026) minēts kā slēgts,
  tāpēc nav pievienots. Ja overpass-api.de neatbild: Mapillary zīmes, radari (data/osm/cameras.json) un stāvēšanas dati
  (data/osm) strādā; OSM zīmes jaunās vietās ielādēsies, kad serveris atgriezīsies. Rezervei — savs Overpass (B04).
- **jsDelivr (Mapillary zīmju ikonas):** piesaistīts konkrētam commit `1465def…` (agrāk `@master` — saturs varēja mainīties).
  Pārbaudīts: ikona ielādējas. Pašu mitināšana (1543 ikonas, 11 MB) — nav vajadzīga.
- **Privātuma politika 2026-11-10:** 2. punktā visi ārējie pakalpojumi (arī FOSSGIS maršruti, jsDelivr, Overpass, OSM API);
  7. punktā — kur tie atrodas (ES / pietiekama aizsardzība / ASV) un „Lietotne neizmanto serverus Krievijā”.
  `CZ_PRIVACY_VERSION = '2026-11-10'` — lietotāji redzēs piekrišanas logu vēlreiz. Tests pārbauda, ka katrs CSP serveris ir minēts politikā.
- Versijas v162: services, netguard, mapillary, app-gl, auth (index, index-gl, admin).
- Testi: `run.js` 206/206 (+3 B05), kartes tests kārtībā.

## B07 (audits 2) — viltoti anonīmi konti: CAPTCHA un nelietotu kontu dzēšana (10.11.2026)

- **Īpašnieka lēmumi:** Cloudflare Turnstile tagad; anonīmus kontus dzēst pēc 180 dienām bez lietošanas.
- **`captcha.js` (jauns, v163):** Turnstile žetons jaunam kontam un e-pasta saitei (`auth.js` → `gotrue_meta_security`).
  Cloudflare skripts tiek ielādēts tikai tad, kad vajag žetonu. Braucot (> 10 km/h) un fonā (ātruma dalīšana) — tikai neredzamā
  pārbaude: ja vajag darbību, logs netiek rādīts (kļūda `captcha_needed`, teksts „Kad esi apstājies, mēģini vēlreiz”).
  Kamēr `rides-config.js` → `captchaSiteKey` ir tukšs, nekas nemainās. CSP: `challenges.cloudflare.com` script-src un frame-src
  (index, index-gl, admin).
- **`supabase/account-2-anon-cleanup.sql` (Nr. 32):** `cz_anon_cleanup()` katru nakti (pg_cron „cz-anon-cleanup”, 02:23 UTC) —
  anonīmi konti bez e-pasta, 180 d. bez pieslēgšanās (pēc `auth.sessions`); izlaiž aktīvu braucienu / maksājumu / šofera Stripe
  kontu; ≤ 500 reizē; pieraksts `cz_cleanup_runs`. `account_erase()` — viena dzēšana arī `delete_my_account`.
- **Privātuma politika 2026-11-10b:** Cloudflare (3. un 7. punkts), 180 dienas (8. punkts) — piekrišanas logs vēlreiz.
- Versijas v163: captcha, auth, rides-config, rides-ui, traffic-gl, style-gl, admin.css.
- Testi: `run.js` 213/213 (+7 B07), `run-sql.sh` (+ anon-cleanup-test), kartes tests kārtībā.
- **Produkcijā:** Nr. 32 palaists 10.11.2026 ar īpašnieka atļauju; `status.sql` — VISS KĀRTĪBĀ. growlab.cc (v163): CSP atļauj
  Turnstile, Cloudflare skripts netiek ielādēts, atverot lietotni; ar Cloudflare testa atslēgām žetons iegūts, bez loga — `captcha_needed`.
- **10.11.2026 (v164):** Turnstile logrīks izveidots (growlab.cc, Managed); publiskā Site Key ielikta `rides-config.js` — lietotne sūta žetonu.
- **10.11.2026 — IZDARĪTS:** īpašnieks ieslēdza Supabase CAPTCHA (Turnstile, Secret Key tikai Supabase); anonīmās pieteikšanās
  limits 30 stundā no IP (jau bija). Pārbaude growlab.cc: e-pasta saites pieprasījums ar Turnstile žetonu izdevās.

## B06 (audits 2) — personīgais e-pasts publiskajā Git vēsturē (10.11.2026)

- **Pārbaudīts:** repozitorija failos (arī visā vēsturē) personīgā adrese nav; tā ir tikai commit autora laukā (410 commit),
  jo GitHub web lapa commit veido ar konta galveno e-pastu.
- **Īpašnieks:** GitHub → Settings → Emails — „Keep my email addresses private” un „Block command line pushes that expose my email”.
- **Vecā vēsture netiek pārrakstīta** (īpašnieka lēmums): adrese jau ir publiska, pārrakstīšana prasītu force push un sabojātu kopijas.
- **Aizsardzība nākotnei:** CI darbs „Commit autori” (`tools/check-authors.sh`) — jaunajos commit (push / PR diapazonā) autoram
  un iesniedzējam jābūt `…@users.noreply.github.com` vai `noreply@github.com`; žurnālā raksta tikai domēnu. Tests `run.js`
  pārbauda visus repozitorija failus, ka tajos nav personīgu e-pastu (tikai atbalsta adrese).
- **10.11.2026:** īpašnieks ieslēdza abus GitHub iestatījumus; B06 commit jau ar noreply autoru, CI „Commit autori” zaļš.
- Testi: `run.js` 216/216 (+3 B06).

## B08 (audits 2) — radaru datus varēja sabojāt bez konta (10.11.2026)

- **Īpašnieka lēmumi:** konta nav — izveido anonīmo neredzami; balsis glabā 30 dienas.
- **`supabase/radars-2-votes.sql` (Nr. 33):** `radar_report` un `radar_bad` tikai `authenticated` (anon tiesības atņemtas);
  `radar_votes` — viena balss no konta katram radaram (g/b), 30 dienas (pg_cron „cz-radar-votes” 02:37 UTC), kontu dzēšot —
  uzreiz. Limiti no konta: ≤ 120 ziņojumi/h, ≤ 100 jauni radari/diennaktī, ≤ 100 „nav radara”/h; kopējie griesti 50 000.
  `good` / `bad` palielinās tikai par jaunu kontu (agrāk — par katru izsaukumu). `radar_list` bez izmaiņām.
- **Lietotne (app-gl.js v165):** ziņojumam un „nav radara” — konta žetons (`token({ create: true, interactive: false })`);
  ja neizdodas — 10 min pauze, ziņojumi paliek rindā.
- **Privātuma politika 2026-11-10c:** radaru ziņošanai vajag anonīmu kontu; ieraksts 30 dienas (2., 3. un 8. punkts).
- Testi: `run.js` 219/219 (+3 B08), `run-sql.sh` (+ radar-votes-test, 17 pārbaudes), kartes tests kārtībā.
- **Produkcijā:** Nr. 33 palaists 10.11.2026 ar īpašnieka atļauju; `status.sql` — VISS KĀRTĪBĀ. growlab.cc — v165 (privātums 2026-11-10c).

## B09 (audits 2) — visu lietotāju vārdus un auto varēja izlistēt (10.11.2026)

- **`supabase/rides-20-profiles-privacy.sql` (Nr. 34):** `profiles_read` vairs nav `true` — `profile_visible(id)`: savs profils;
  pasažierim — šoferi, kas piedāvāja braucienu; šoferim — pasažieris, kurš pieņēma viņa piedāvājumu (arī vēsturē).
  Indeksi `ride_offers_driver_idx`, `ride_requests_user_idx`.
- Lietotne nav jāmaina: tā lasa profilus tikai šajos gadījumos (savs, `offersFor`, `myOffers`); vēsture un administrators —
  servera funkcijas (security definer).
- **Privātuma politika:** 3. punkts precizēts (redzamība samazināta — jauna piekrišana nav vajadzīga, versija tā pati).
- Testi: `run.js` (+2 B09), `run-sql.sh` (+ profiles-privacy-test, 14 pārbaudes; open-privacy-test atkārtoti).
- **Produkcijā:** Nr. 34 palaists 10.11.2026 ar īpašnieka atļauju; `status.sql` — VISS KĀRTĪBĀ.

## B10 (audits 2) — šofera Stripe konta ID varēja ierakstīt pats (10.11.2026)

- **Problēma:** politika „driver_accounts insert own” pārbaudīja tikai `user_id` — caur REST varēja ierakstīt jebkuru `acct_…`.
  Naudu tas nenovirzīja (ride-pay pirms maksājuma pārbauda Stripe konta `cz_user`), bet ieraksts bija nepatiess.
- **`supabase/rides-21-driver-accounts.sql` (Nr. 35):** insert politika dzēsta; `anon`/`authenticated` — bez INSERT/UPDATE;
  `driver_account_link(user, acct)` — tikai `service_role`; viens Stripe konts — vienam lietotājam.
- **ride-pay:** konta piesaiste — `linkDriverAccount` → `rpc/driver_account_link` ar servisa atslēgu; ja Nr. 35 vēl nav
  palaists (404 / PGRST202) — vecais ceļš. Secība produkcijā: 1) izvietot ride-pay, 2) palaist Nr. 35.
- Testi: `run.js` (+2 B10, linkDriverAccount izpildīts ar imitācijām), `run-sql.sh` (+ driver-accounts-test, 11 pārbaudes).
- **Produkcijā (10.11.2026, ar īpašnieka atļauju):** ride-pay izvietota no repozitorija (sha256 sakrīt, bez pieteikšanās
  atbild 401 „Nav pieteicies”), tad Nr. 35; `status.sql` — VISS KĀRTĪBĀ.

## B11 (audits 2) — galvenais zars nav aizsargāts; vietnē nonāca arī sarkani starpposmi (10.11.2026)

- **Īpašnieka lēmums:** izvietot tikai pēc zaļiem testiem; main aizsargāt pret dzēšanu un force push; PR nav obligāts.
- **`tests.yml`:** jauns darbs `deploy` — `needs: [js, sql, authors, map]`, tikai main (ne PR), `actions/jekyll-build-pages`
  (tas pats Jekyll un `_config.yml`), `upload-pages-artifact`, `deploy-pages`; atļaujas `pages: write`, `id-token: write` tikai šim darbam.
- **Robotu darbplūsmas** (`osm-data`, `vendor`, `android-lock`, `android`): pēc `git push` — `gh workflow run tests.yml --ref main`
  (`actions: write`), lai arī to izmaiņas tiktu pārbaudītas un izvietotas.
- **Vajag īpašnieku (GitHub iestatījumi):** 1) Settings → Pages → Source = GitHub Actions; 2) Settings → Branches → Add rule
  `main` (bez atzīmēm: aizliedz dzēšanu un force push).
- Testi: `run.js` (+2 B11).

## B12 (audits 2) — lietotnes kļūdas produkcijā nebija redzamas (11.11.2026)

- **`errlog.js` (jauns, v166):** `error` + `unhandledrejection` → `rpc/client_error`; attīrīšana (e-pasti, JWT, atslēgas, URL
  parametri, koordinātas, garas ciparu virknes), tikai šīs vietnes faila nosaukums; ≤ 5 lapas ielādē, katra kļūda vienreiz;
  ignorē tīkla pārtraukumus, paplašinājumus, „Script error.”, ResizeObserver; lietotnē — tikai ar piekrišanu (`czConsentOk`).
  Ielādējas pirmais pēc `guard.js` (index.html, index-gl.html, admin.html). `czReportError(e, 'kur')` — ziņošanai no koda.
- **`supabase/client-errors.sql` (Nr. 36):** `client_errors` (diena + nospiedums, skaitītājs), `client_error` (anon, ≤ 300 jaunas/d),
  `admin_client_errors`, 30 d. (pg_cron „cz-client-errors”).
- **admin.html (v166):** cilne „Kļūdas” (pēdējās 7 dienas; šodienas skaits uz cilnes).
- **Privātuma politika:** 2. un 8. punkts precizēts (bez jaunas piekrišanas — nav personas datu).
- Testi: `run.js` (+3 B12), `run-sql.sh` (+ client-errors-test, 10 pārbaudes).
- **Produkcijā:** Nr. 36 palaists 11.11.2026 ar īpašnieka atļauju; `status.sql` — VISS KĀRTĪBĀ. Pārbaude: `client_error` bez konta → true;
  `admin_client_errors` bez konta → atteikts. growlab.cc ielādē `errlog.js?v=166`.

## B13 (audits 2) — nebija datubāzes rezerves kopiju (11.11.2026)

- **Lēmums (īpašnieks):** bez maksas — privāts repozitorijs `RicardsL7/cela-zimes-backup` ar GitHub Actions (Supabase Pro
  $25/mēn. atteikts). Kopija šajā publiskajā repozitorijā atmesta: artefakti publiski.
- **`cela-zimes-backup`:** `backup.yml` katru nakti 03:17 — pārbauda, ka repozitorijs privāts; `pg_dump` public + auth; pārbaude
  (≥ 30 tabulas, auth.users, izmērs); AES-256 (`BACKUP_PASSPHRASE`) + atšifrēšanas pārbaude; artefakts 14 dienas; `LAST.md`
  (lai GitHub neaptur ieplānoto darbu). Pirmā kopija 11.11.2026 02:49 — zaļa (53 s, 103 KB).
- Īpašnieks: izveidoja privāto repozitoriju, nomainīja datubāzes paroli, ielika Secrets `SUPABASE_DB_URL` (Session pooler)
  un `BACKUP_PASSPHRASE`.
- **`supabase/MIGRATIONS.md`:** „Datu rezerves kopija un atjaunošana (B13)” — atšifrēšana, pg_restore jaunā projektā, pārbaudes.
- **`tools/restore-cron.sql`**, **`tools/backup-counts.sql`** (jauni).
- **Testi:** `run-sql.sh` (+4: pg_dump → jauna datubāze → status.sql, rindu skaits, pazaudēti cron darbi → restore-cron.sql),
  `run.js` (+2 B13: cron saraksts, nekāda datubāzes eksporta šī repozitorija darbplūsmās, README).
- **Nav pārbaudīts:** īsta atjaunošana no šīs kopijas jaunā Supabase projektā (ieteicams reizi gadā).

## B14 (audits 2) — nebija bezsaistes režīma (11.11.2026)

- **`sw.js` (jauns, service worker, `CZ_SW_VERSION` 167):** lietotnes lapa un visi tās faili (no `index-gl.html` uzstādot; vecās
  `?v=` versijas dzēš), `data/` (vispirms tīkls, 6 s), pamatkartes stils (vispirms tīkls) un flīzes/burti/ikonas (≤ 4000,
  30 d.; OSM flīzes 7 d.), Mapillary zīmju ikonas (jsDelivr, piesaistīts commit). Lapa — vispirms tīkls, bez tīkla / > 8 s —
  saglabātā; nesaglabāta lapa — „Nav interneta” lapa. Nekad: Supabase, Mapillary API/flīzes, maršruti, meklēšana, admin.*, POST.
  Citu failu kešus (`cz-api-v1`, `cz-mly-tiles-v1`) neaiztiek.
- **`pwa.js` (jauns, v167):** reģistrē `sw.js` (`updateViaCache: 'none'`; ne Android lietotnē — tur noņem); paziņojums
  „Nav interneta” / „Internets atkal ir” zem meklēšanas joslas (navigācijas laikā — zem pagrieziena joslas).
- **PWA:** `manifest.webmanifest`, `icons/` (192, 512, maskable 512, apple-touch 180; avots `icons/icon.svg`).
  index.html / index-gl.html: manifests, ikonas, `pwa.js?v=167`, `style-gl.css?v=167`.
- **`tools/sw-kill.js`:** avārijas izslēgšana (sw.js vietā) — noņem sw.js un tā kešus, bez pārlādes cilpas.
- **Privātuma politika** 2. punkts: ierīcē glabājas arī lietotnes faili un apskatītās kartes daļas (bez jaunas piekrišanas).
- **Testi:** `run.js` (+6 B14), `tests/offline-smoke.js` (jauns, CI darbā „Kartes dūmu tests”): reģistrācija, kešs (nav
  Supabase/admin/Mapillary), bez tīkla lapa + skripti + kartes stils + paziņojums, admin.html netiek rādīts no keša,
  tīkls atpakaļ, Android (Capacitor) — nereģistrē, avārijas izslēgšana. `map-smoke.js` — `serviceWorkers: 'block'`.
- **Nav pārbaudīts:** īstā telefonā (Android Chrome, iPhone Safari) — instalēšana un bezsaiste; Android lietotnē bezsaistes
  palaišana paliek kā līdz šim (`mobile/www/index.html`).

## B15 (audits 2) — 33 skripti, viss ielādējas uzreiz; versijas ar roku (11.11.2026)

- **`tools/build.mjs` (jauns):** izvietojot — esbuild saspiešana (bez apvienošanas, sintakse netiek pārveidota; pārbauda
  globālos nosaukumus un sintaksi) un `?v=` → satura jaucējvērtība (sha256, 10 zīmes). Bez `--minify` — bez atkarībām.
- **CI (`tests.yml`):** darbs „Kartes dūmu tests” — `git archive` kopija → build → `map-smoke.js` un `offline-smoke.js`
  būvētajai vietnei → artefakts `vietne`; darbs „Vietne” to izvieto (Jekyll `source: ./site`, bez checkout). esbuild 0.25.5.
- **`lazy.js` (jauns, v168):** 9 faili (≈ 1/3 koda: „Kopā”, stāvēšana, Garāža, citi braucēji) — pēc `app-gl.js` init;
  `data-init` funkcijas; agrs spiediens uz pogu tiek atcerēts; rezerve — pēc lapas `load`. `app-gl.js` v168: `czLazyStart()`.
- **`sw.js` v168:** uzstādot neielādē vēlreiz nemainīgus failus (`?v=`, `vendor/`), kas jau ir kešā; ja ierīce zina, ka tīkla nav
  (`navigator.onLine === false`), lapu, datus un kartes stilu atdod no keša uzreiz (negaida tīkla kļūdu).
- **`offline-smoke.js`:** kartes stila pārbaude — vai ielādēts tieši testa stils (avots „t”), nevis `map.isStyleLoaded()`, kas gaida
  arī visus lietotnes atjauninātos avotus (lokāli ≈ 1 no 7 reizēm false — tests bija nestabils).
- **Testi:** `run.js` (+6 B15; 3 vecie pielāgoti vēlajai ielādei), `map-smoke.js` (vēlā ielāde: visi faili, init; „Kopā” uzspiests,
  kamēr `rides-ui.js` vēl ielādējas — atveras pēc ielādes), `offline-smoke.js` (vēlā ielāde bez tīkla no keša; hash versijas).
- **Nav pārbaudīts lokāli:** esbuild saspiešana (šeit nav pieejama) — to pārbauda CI ar tiem pašiem testiem būvētajai vietnei;
  ja tie neizdodas, vietne netiek izvietota.

## B16 (audits 2) — grūti uzturams kods un mantotie faili (27.11.2026)

- **Dzēsti** `app.js`, `basemap.js`, `roads.js`, `signlayer.js`, `style.css` (1 315 rindas, nekur neielādēti).
- **`index-gl.html` → pāradresācija** (`redirect.js`: `location.replace('./' + ?parametri + #)`, bez JS — `<noscript>` meta
  refresh); lietotnes lapa tikai `index.html`. `sw.js` v169: uzstādot lasa `index.html`; bez tīkla `/index-gl.html` → saglabātā lapa.
- **`app-gl.js` (3 641 → 1 982 rindas) daļās:** `app-osm-gl.js` (586), `app-alerts-gl.js` (551), `app-reports-gl.js` (266),
  `app-places-gl.js` (272), `app-start.js` (`init()`). Kods pārcelts bez izmaiņām (pārbaudīts: rindas sakrīt, izņemot galvenes).
- **`tools/check-js.mjs` + `tools/check-js.d.ts` (jauni):** TypeScript pārbaude pa lapām (index.html, admin.html, sw.js);
  CI — typescript 6.0.3. Šobrīd: 0 kļūdas, 0 brīdinājumi (Z12, 15.12.2026 — 12 neizmantoti nosaukumi
  izmesti; jauns neizmantots nosaukums → CI neizdodas). Pārbaudīts, ka tā atrod pārrakstītu nosaukumu, dubultu deklarāciju, dubultu atslēgu, switch bez break;
  ja `tsc` nav vai konfigurācija kļūdaina — neizdodas (nevis „0 kļūdas”).
- **Testi:** `run.js` (+4 B16; 45 vietas ar `index-gl.html` pārveidotas; app-gl.js teksta testi lasa visas daļas — `czAppSrc()`),
  `map-smoke.js` (atver `index.html`; pāradresācija `index-gl.html?code=abc#tok=1` → `/?code=abc#tok=1`).

## B17 (audits 2) — testi pārbauda uzvedību, ne tekstu (27.11.2026)

- **E2E ar īstiem Supabase servisiem** (`tests/e2e/`): `stack.js` (PostgreSQL + Supabase Auth v2.199.0 + PostgREST v12.2.3 +
  37 migrācijas, bez Docker), `bootstrap.sql` (lomas kā Supabase, pg_cron aizstājējs), `rides-flow.js` (26 soļi, 2 cilvēki caur
  lietotnes pogām — sk. README „Uzvedības testi (B17)”). CI darbs `e2e` (fiksētas versijas + SHA-256); `deploy` gaida arī to.
  Lokāli: viena nestabila reize (šoferis vēl nebija saņēmis GPS vietu) — tests tagad gaida GPS kā telefonā; pēc tam 7 reizes pēc kārtas zaļš (~40 s).
- **E2E atrada kļūdu:** konta izveidē piekrišanas (noteikumi, privātums) serverī tika ierakstītas divreiz (divi vienlaicīgi
  `syncConsent`). `auth.js` — vienlaicīgi izsaukumi apvienoti (+ `run.js` tests, kas bez labojuma neizdodas).
- **SQL uzvedības tests atrada kļūdu:** viens konts, divreiz izsaucot `report_vote(…, 'gone')`, varēja viens pats paslēpt jebkuru
  ziņojumu (`no_streak`). Labojums `supabase/reports-2-vote-once.sql` (Nr. 37): tā pati balss no tā paša konta netiek skaitīta otrreiz.
  Produkcijā palaists 27.11.2026 (ar īpašnieka atļauju); `status.sql` — VISS KĀRTĪBĀ.
- **Jauni SQL scenāriji:** `reports-test.sql` (14), `ratings-stats-test.sql` (36), `permissions-test.sql` (20) — aizstāj SQL
  faila teksta pārbaudes `run.js` (133 → 50). Divi vecie teksta testi pārbaudīja jau aizstātu failu (coins-2 `presence_nearby`
  anon tiesības — A16 tās noņēma; reports.sql „2 dažādi vairs nav” — coins-1 to mainīja).
- **Versijas:** 48 pārbaudes ar konkrētiem `?v=` numuriem dzēstas (versiju nosaka būvēšana, B15); viena pārbaude — katram lapas
  failam ir `?v=` un fails eksistē. B11 `deploy needs` tests — vairs ne konkrēts teksts, bet „visi darbi”.
- **Nav pārbaudīts lokāli:** E2E uz būvētās (saspiestās) vietnes (esbuild šeit nav); E2E CI vidē pārbauda pirmais CI palaidiens.

## B18 (audits 2) — kartes maksājumi Stripe testa režīmā (28.11.2026)

- **`PAYMENTS-TEST.md` (jauns):** 12 soļi ar īstu Stripe testa režīmu (Connect konts, 4242, 3-D Secure, atcelšana → automātiska
  atmaksa, šofera atmaksa, daļēja atmaksa panelī, noraidīta karte, „Resend” webhook, strīds `…0259`, divas cilnes), webhook
  notikumu saraksts, rezultātu tabula un `PAY_LIVE` priekšnosacījumi.
- **`stripe-webhook`:** strīdi `charge.dispute.created/updated/closed/funds_withdrawn/funds_reinstated` — brauciena ID no
  maksājuma, `stripe_events` (`dispute_needs_response`, `dispute_closed_lost` …) un žurnālā (termiņš); statuss nemainās.
  Agrāk strīdi tika ignorēti — īpašnieks par tiem uzzinātu tikai no Stripe e-pasta.
- **`tools/pay-check.sql`, `tools/pay-recent.sql` (jauni, tikai lasa):** problēmu pārbaude un pēdējie maksājumi ar webhook
  notikumiem; `run-sql.sh` tos palaiž tikai lasīšanas transakcijā.
- **Testi:** `run.js` — visa webhook programma ar viltotu Stripe / datubāzi (5 jauni; F19 teksta tests aizstāts; teksta
  pārbaudes 1148 → 1136); `run-sql.sh` +2. `deno check` abām funkcijām (Stripe bibliotēka — tipu aizstājējs, jo npm šeit nav).
- **Izvietots 28.11.2026:** `stripe-webhook` (Supabase panelī; kods sakrīt ar repozitoriju — SHA-256 `c41ea7e2252412f8…`;
  „Verify JWT” izslēgts kā līdz šim).
- **28.11.2026:** īpašnieks Stripe testa webhook pievienoja 5 strīdu notikumus (kopā 14).
- **Atlikts līdz lietotnes palaišanai:** `PAYMENTS-TEST.md` 12 soļi ar diviem paša testa kontiem. Bez tiem `PAY_LIVE` neieslēgt.

## B19 (audits 2) — Android parakstītais laidiens: pārbaudes, lai pirmais laidiens izdodas (28.11.2026)

- **Kas bija:** A14 cauruļvads gatavs, bet nekad nav palaists ar atslēgu; nepareizs GitHub Secrets → neskaidra Gradle kļūda;
  parakstītais APK emulatorā netika pārbaudīts (testēja tikai testa APK); neviens nepārbaudīja, vai jaunā versija
  atjauninās virs iepriekšējās; Android darbplūsmas uz `ubuntu-latest` (tagad 26.04 — tā pati problēma kā testiem).
- **`mobile/scripts/signing-check.sh` (jauns):** pirms būvēšanas pārbauda atslēgu — nav faila / nepilns base64 / nav atslēgas
  fails / nepareiza parole / nepareizs alias (parāda esošos) / PKCS12 ar atšķirīgu atslēgas paroli / JKS nepareiza
  atslēgas parole / nav privātā atslēga / derīgums beidzies → kļūda latviski; derīgums < 22.10.2033 → Play brīdinājums.
  Paroles neizdrukā; atslēgas fails 600. `ANDROID_KEY_ALIAS` (celazimes) un `ANDROID_KEY_PASSWORD` (= faila parole) vairs nav obligāti.
- **`mobile/scripts/verify-release.sh` (jauns):** pēc būvēšanas — APK paraksts derīgs (v2), parakstītājs viens un tieši mūsu
  sertifikāts (tas pats SHA-256, kas assetlinks.json), nav debuggable, pakotne, versionCode; AAB — paraksts un sertifikāts.
  assetlinks.json SHA-256 tagad nāk no pārbaudītā faila (darbplūsmā vairs nav `keytool -storepass`).
- **`mobile/scripts/release-test.sh` (jauns), darbs „device”:** parakstītais laidiens emulatorā — uzinstalē iepriekšējo
  publicēto APK, jauno virsū (cits paraksts → „PARAKSTS ATŠĶIRAS”, mazāks versionCode → kļūda), palaišana bez avārijām,
  App Links stāvoklis (informācijai). Publicē tikai pēc abiem ierīces testiem.
- **Visas darbplūsmas** — `ubuntu-24.04` (android, android-lock, monitor, osm-data, vendor; tests jau bija).
- **`mobile/README.md`:** soli pa solim (Windows keytool ceļš, `-storetype PKCS12`, viena parole, rezerves kopija,
  tabula ar 2 obligātiem + 2 neobligātiem Secrets), telefona tests 10 soļos ar rezultātu tabulu, Play prasības jauniem
  personīgajiem kontiem (12 testētāji 14 dienas).
- **Testi:** `run.js` +6 (263/263) — visi trīs skripti palaisti ar viltotiem `keytool` / `apksigner` / `aapt` / `adb` (14 +
  7 + 6 gadījumi); regulāro izteiksmju skaits nepalielinājās.
- **Nav pārbaudīts:** īsta atslēga GitHub Actions (to izveido tikai īpašnieks), īsts telefons, Play konts.
- **Jādara īpašniekam:** `mobile/README.md` 1.–6. solis (atslēga, 2 Secrets, Run workflow), telefona tests, vēlāk Play konts.

## B20 (audits 2) — valodas: latviešu, angļu, krievu (28.11.2026)

- **Lēmums (īpašnieks):** „visas valodas” → iebūvētas latviešu, angļu un krievu; citām — angļu versija + pārlūka tulkotājs;
  jaunu iebūvētu valodu var pievienot ar vienu vārdnīcas failu.
- **`i18n.js` (jauns, `<head>`):** valoda — `?lang=` → saglabātā (`cz.lang`) → pārlūka valoda (latviešu, ja tā sarakstā;
  krievu, ja pirmā; citādi angļu); vārdnīcu ielādē tikai vajadzīgo (latviešu lietotājiem nekas papildus); tulko tekstu un
  `title` / `aria-label` / `placeholder` / `alt`, arī vēlāk pievienoto (MutationObserver); `{*}` — mainīgie (iekšā arī
  tulko, piem. tēla vārdu); pārlūka logi (`confirm`); saites uz privātuma politiku / noteikumiem → tulkojums;
  `<html lang>`. Pirmā atvēršana — valodas logs virs piekrišanas loga (fokuss tajā, Tab riņķo).
- **`i18n-en.js`, `i18n-ru.js` (1380 teksti), `i18n-skip.json` (211 — kods, ne teksts):** visi lietotnes teksti — JS,
  `index.html`, servera kļūdas (SQL `raise exception`, Edge Functions). `tools/i18n-extract.mjs` — izvilkšana (bez
  komentāriem un regulārajām izteiksmēm; `${…}` un `'teksts: ' + x` → `{*}`; HTML pa gabaliem).
- **Iestatījumi → Valoda** (latviešu / English / Русский; mainot — pārlādē).
- **`privacy-en/ru.html`, `terms-en/ru.html`:** pilni tulkojumi ar piezīmi, ka noteicošā ir latviešu versija; latviešu
  lapās — saites uz tulkojumiem.
- **Testi:** `run.js` +6 (269/269) — izvēle, tulkotājs, vārdnīcu pilnība un mainīgo skaits, izvilkšana, `index.html`,
  tulkoto lapu versijas; kartes dūmu tests — jauns lietotājs ar angļu pārlūku → logs → „Русский” → krieviski (piekrišana,
  iestatījumi, „Kopā”, „Garāža” bez latviešu teksta), `?lang=en`, 4 jaunās lapas bez CSP pārkāpumiem; E2E — valodas
  izvēle pirms piekrišanas (26/26); bezsaistes tests — vārdnīcas kešā.
- **Nav pārbaudīts:** krievu tulkojumu kvalitāte (vērts, lai izlasa dzimtās valodas runātājs); garu tekstu izkārtojums
  šauros ekrānos visās panelēs; tulkoto juridisko tekstu atbilstība (jurists).
- **Netulkots:** admin lapa, Supabase e-pasta vēstules, Android bezsaistes lapa.

## B21 (audits 2) — pārāk mazi pieskāriena laukumi (28.11.2026)

- **„Kā ieslēgt?”** (statusa josla, ja atrašanās vieta liegta): 74 × 22 → 90 × 46 px; **kartes atsauču saites**
  (© OpenStreetMap, OpenFreeMap, Mapillary): 12 → 34 px augstas. Ar `padding` + negatīvu `margin` — teksts un izkārtojums
  tieši tādi paši kā agrāk (pārbaudīts ekrānuzņēmumā).
- Pārbaudīta visa lietotne (galvenais skats, iestatījumi, „Kopā”, „Garāža”, ziņošana, vietas, stāvēšana, ar un bez
  atrašanās vietas): citu laukumu < 24 × 24 nav. Divi `select` iestatījumos ir paslēpti (tos aizstāj 44 px pogas).
  Saites teikumu vidū („Par lietotni”) — WCAG izņēmums.
- **Tests:** kartes dūmu tests mēra visus redzamos laukumus (galvenais skats ar atvērtām kartes atsaucēm, iestatījumi,
  bez atrašanās vietas atļaujas — statusa josla un ziņošanas logs); ar veco CSS tas ir sarkans (pārbaudīts).

## B22 (audits 2) — ride-pay CORS tikai lietotnes adresēm (28.11.2026)

- **Kas bija:** `ride-pay` atbildēja ar `Access-Control-Allow-Origin: *` — jebkura vietne varēja sūtīt pieprasījumus
  (darbībām vajadzēja lietotāja JWT, tāpēc tiešs risks mazs).
- **Tagad:** `corsFor()` — atļautas tikai lietotnes adreses (kā `weather`: growlab.cc, www.growlab.cc, ricardsl7.github.io,
  localhost izstrādei) un Capacitor (`https://localhost`, `capacitor://localhost`); `Vary: Origin`; priekšpārbaude 204.
  Svešai adresei — 403 jau pirms pieteikšanās pārbaudes (ne Stripe, ne datubāze netiek aiztikti). Visām atbildēm (arī
  kļūdām) ir pareizais Allow-Origin, lai lietotne redz kļūdas tekstu.
- **Testi:** `run.js` +3 (272/272) — visa `ride-pay` programma Node vidē: 7 atļautas adreses (priekšpārbaude, atbilde,
  kļūda), 8 svešas (arī `growlab.cc.evil…`, `http://growlab.cc`, `null`) → 403 bez neviena pieprasījuma; bez Origin —
  kā līdz šim; nevienā funkcijā nav `*`.
- **Izvietots 28.11.2026** (Supabase panelī; kods sakrīt ar repozitoriju — SHA-256 `5c618eebd3ce0ded…`; „Verify JWT” ieslēgts
  kā līdz šim). Pārbaudīts dzīvajā vietnē: no https://growlab.cc priekšpārbaude iziet (vārti noraida tikai nederīgu JWT —
  401), no https://supabase.com pārlūks pieprasījumu bloķē.

## B23 (audits 2) — piekrišanas logs retāk un ar „kas mainījies” (28.11.2026)

- **Kas bija:** politikas versijas 2026-11-08, 08b, 10, 10b, 10c — piekrišanas logs vairākas reizes dažās dienās, bez ziņas,
  kas mainījies → pieradums spiest „Piekrītu” nelasot.
- **Kārtība (README — B23):** būtiskas izmaiņas krāj vienā laidienā (abi dokumenti kopā, ≥ 14 dienas starp laidieniem —
  tests); nebūtisks precizējums — ieraksts „(precizējums, bez jaunas piekrišanas)”, versija nemainās.
- **Piekrišanas logs:** ja agrāk piekrita vecākai versijai — zem „ir mainīti” saraksts „kas mainījies” (tikai izmaiņas kopš
  viņa versijas, līdz 6; `auth.js` `CZ_POLICY_CHANGES`, `czPolicyChangesSince`), arī angliski un krieviski.
- **Noteikumiem** pievienota sadaļa „9. Izmaiņas” (vēsture 2026-11-08, 2026-11-08b); abos dokumentos — kārtības teksts un
  ieraksts „2026-11-28 (precizējums, bez jaunas piekrišanas)”. **Versijas nemainītas** — lietotājiem logs neparādās.
- **Testi:** `run.js` +4 (276/276); vecie testi vairs nav piesieti konkrētai versijai (salīdzina ≥), tāpēc nākamā
  politikas izmaiņa tos nelauž; kartes dūmu tests — lietotājs ar veco piekrišanu redz logu ar 3 izmaiņām; E2E 26/26.

## B24 (audits 2) — tabulu tiesības tikai vajadzīgās (28.11.2026)

- **Kas bija:** Supabase noklusējums — `anon` un `authenticated` lomām VISAS tiesības gandrīz visās tabulās (arī TRUNCATE,
  kas neievēro RLS). No datu noplūdes sargāja tikai RLS; maciņa, monētu, ziņojumu, klātbūtnes, statistikas, adminu tabulas
  būtu atvērtas, ja kāds kļūdas pēc pievienotu politiku vai izslēgtu RLS. Jaunas tabulas automātiski saņēma visu.
- **Labots:** `supabase/grants-1-tables.sql` (SQL Nr. 38) — viss nost, `authenticated` atpakaļ tikai to, ko lietotne dara
  tieši (10 tabulas; `ride_offers` / `ride_requests` mainīt — tikai `status`; `ride_payments` — tikai lasīt; `user_reports` —
  tikai pievienot). `anon` tabulām tieši — nekas (bez konta viss iet caur funkcijām). Jaunām tabulām automātisku tiesību nav.
- **status.sql** pārbauda arī TRUNCATE / REFERENCES / TRIGGER, kolonnu tiesības visām tabulām un ziņo par jaunu tabulu ar
  lietotnes tiesībām.
- **Testi:** SQL 1041/1041 (jauns `tests/grants-test.sql` — 21 pārbaude: precīzs saraksts, lietotnes ceļš caur lietotnes
  lomām, atteikumi; kopbraucienu scenāriji vēlreiz gala datubāzē); `run.js` +3 (279/279) — katram lietotnes un ride-pay
  tiešajam tabulas izsaukumam ir tiesības un katrai tiesībai ir izmantotājs; E2E 26/26.
- **Produkcijā palaists 28.11.2026** (ar īpašnieka atļauju; fails sakrīt ar repozitoriju — SHA-256 `8fb3e8db51b35d48…`),
  pēc tam `status.sql` (jaunā, ar tiesību pārbaudēm) → VISS KĀRTĪBĀ.
- **Pārbaudīts dzīvajā vietnē 29.11.2026 (īpašnieks, dators + iPhone):** brauciens → piedāvājums → pieņemšana → precīza vieta
  šoferim → čats abos virzienos → iekāpa → pabeigts → vērtējumi — bez kļūdām. Tajā pašā reizē atrasta un labota iPhone
  kļūda: valodas izvēles logs nereaģēja (piekrišanas logs to padarīja „inert”; sheets.js / i18n.js, kartes dūmu tests).

## Tarifs licencētiem pārvadātājiem (29.11.2026, īpašnieka lēmums „B — īsts pārvadājums”)

- **Kas:** licencētam (īpašnieka apstiprinātam) pārvadātājam cena pēc tarifa — iekāpšana 1,00 € + 0,50 €/km + 0,15 €/min,
  mazākā 2,50 €; to aprēķina un fiksē datubāze (šoferis nemaina), pasažieris redz sadalījumu un „Licencēts pārvadātājs” pirms
  pieņemšanas. Šoferi bez licences — kopbrauciens ar izdevumu griestiem kā līdz šim (B03). Lauks „Ceļa izdevumu daļa
  (neobligāti, līdz 2,00 €)” → „Ceļa izdevumi, līdz X €” (tikai bez licences).
- **Licence:** šoferis iesniedz (pārvadātājs, ATD atļaujas Nr., auto numurs) → admin.html „Šoferi” → apstiprina / atsaka.
- **Fails:** `supabase/fares-1-tariff.sql` (SQL Nr. 39); `rides.js`, `rides-ui.js`, `admin.*`, `ride-pay` (Stripe produkta
  nosaukums „Brauciens” pārvadātājam); noteikumi un privātuma politika 2026-11-29 (lv/en/ru) — lietotājiem logs „ir mainīti”.
- **Testi:** SQL 1146/1146 (jauns `tests/fares-test.sql` — 32), `run.js` 282/282 (JS formula = SQL), E2E 31/31 (licences
  iesniegšana → apstiprināšana → tarifa cena → pasažieris redz sadalījumu), kartes un bezsaistes dūmu testi.
- **Produkcijā 29.11.2026** (ar īpašnieka atļauju): SQL Nr. 39 (SHA-256 `98587935d9383db7…`) → `status.sql` VISS KĀRTĪBĀ;
  `ride-pay` izvietots (kods = repozitorijs, `9f8fbb6f1ec05d29…`, „Verify JWT” ieslēgts).
- **Juridiski (pirms PAY_LIVE):** platformas pienākumi (ATD, VID dati par braucieniem), čeki, nodokļi — jurists (B03).
- **29.11.2026, īpašnieka lēmums:** lietotnes komisiju lietotājiem vairs nerāda („ar karti tu saņem X €”, „cenu mīnus 10 %
  komisija”, „pirms lietotnes komisijas”); šoferis redz tikai cenu. Komisija paliek noteikumos (5. punkts) — tests to pārbauda.
  „Licencēts pārvadātājs” un tarifa sadalījums paliek.

## ☰ Izvēlne, iestatījumi pa sadaļām, tumšais režīms pēc saules (29.11.2026)

- **Īpašnieka vēlme (kā Waze):** ☰ izvēlne augšā pa kreisi; iestatījumi pa sadaļām; Kartes attēlojums — tumšais režīms
  (pēc saules / gaišs / tumšs / kā telefonā), 3D / Auto / 2D, ziemeļi augšā, automātiska tālummaiņa; gaišais / tumšais —
  visai lietotnei (karte + paneļi), pēc saullēkta / saulrieta tavā vietā.
- **Faili:** `theme.js`, `menu.js` (jauni), `index.html`, `style-gl.css`, `app-gl.js`, `sheets.js`, tulkojumi (lv / en / ru).
- **Testi:** `run.js` 287/287 (saullēkts / saulriets Rīgā ±4 min pret zināmām vērtībām, izvēles, CSS, kamera, izvēlne);
  kartes dūmu tests (☰ ar tastatūru un peli, Esc, fokuss, iestatījumu apakšlapas, tumšais ↔ gaišais maina fona krāsu un
  kartes stilu, pieskāriena laukumi ≥ 44 px visās lapās un izvēlnē, krievu valodā nav latviešu teksta); bezsaistes tests;
  E2E 31/31. Pārbaudīts iPhone SE un iPhone 13 izmērā (lv / ru / en).

## Gājēju pārejas atpakaļ kartē + brīdinājums tuvojoties (29.11.2026)

- **Īpašnieka vēlme:** dizains „C” (dzeltens rombs ar gājēju un zebru) dienai un naktij; pārejas atkal redzamas kartē;
  signāls, kad šoferis tuvojas pārejai (kā Waze: kartīte „Pēc X m” + pulsējoši apļi ap ikonu).
- **Kā:** jauns brīdinājuma tips `crossing` (grupa „infra”, nav kopsavilkumā, punkti tikai no tuvinājuma 12); kartīte un
  pulss ≤ 150 m priekšā, lai pāreja neaizsedz svarīgākus brīdinājumus tālāk. Skaņa / balss — vēl nav (iespējams vēlāk).
- **Faili:** `alerts.js`, `signs-gl.js`, `app-gl.js`, `app-alerts-gl.js`.
- **Testi:** `run.js` 287/287, kartes dūmu tests (ikona + pulss parādās / pazūd), bezsaistes tests, E2E 31/31, tipu pārbaude 0 kļūdu.
- **Labojums (29.11.2026, īpašnieka vēlme):** gredzeni ap pāreju zili un kustas tāpat kā ap radariem (iepriekš dzelteni).
- **Labojums — par daudz pāreju (29.11.2026, īpašnieks):** kartē bija katra zīme atsevišķi (pie vienas pārejas 2–4 Mapillary
  zīmes + OSM mezgls), pārejas ar luksoforu un ietvju / veloceliņu pārejas, kas nav uz brauktuves. Tagad: pārejas ar luksoforu
  (OSM `crossing=traffic_signals` vai ≤ 25 m no luksofora) nerāda — brīdina luksofors; OSM pāreja tālāk par 4 m no auto ceļa
  ass — nerāda; tuvas pārejas (≤ 30 m) kartē apvieno vienā ikonā (priekšroka manam ceļam un OSM mezglam).
- **Labojums — „M” nav skolas zīme:** Mapillary „bērni” trijstūris pašā brauktuvē (tuvāk ass nekā 60 % no ceļa malas) ir
  mācību auto zīme uz jumta — to nerāda un par to nebrīdina. Ceļa malā stāvošās īstās zīmes paliek.
- **Faili:** `signs.js` (`classifyNode`), `signs-gl.js` (`isNoise`, `_mergeClose`), `roads-gl.js` (`edge`), `app-gl.js`.
  Testi `run.js` 1d–1f (290/290), kartes un bezsaistes dūmu testi.
- **Labojums — autoskolas „M” kā „Dzelzceļa pārbrauktuve” (29.11.2026, īpašnieks):** Mapillary dzelzceļa brīdinājuma zīmi rāda
  tikai, ja ≤ 320 m ir īsta OSM pārbrauktuve (`railway=level_crossing`; vietas glabā `SignStore.addAnchor` pirms dublikātu
  atmešanas). Noteikums „trijstūris pašā brauktuvē = uz mašīnas” tagad attiecas uz visām brīdinājuma zīmēm (`warning--*`),
  ne tikai „Bērni”. Tests `run.js` 1g (291/291).
- **Labojums — pāreja uz Akmens tilta virs ūdens (29.11.2026, īpašnieks):** Mapillary zīmes vietu aprēķina no foto, un tā var
  būt nobīdīta par desmitiem metru (zīme stāv krastā pie luksofora, bet kartē bija uz tilta). Brīdinājumu režīmā gājēju pārejas
  (ikona, kartīte, gredzeni) tagad ņem TIKAI no OSM `highway=crossing` mezgliem — tie ir precīzi uz ceļa. OSM pāreju vairs neizmet
  kā Mapillary zīmes dublikātu (`dupOfSign` — zīmju režīmā rāda zīmi). Luksoforu vietas glabā pirms dublikātu atmešanas
  (`addAnchor('signals')`), lai pāreja pie luksofora vienmēr tiek atpazīta. Tests `run.js` 1h (292/292).
- **Labojums — „55 radari” uz Vienības gatves (29.11.2026, īpašnieks):** dzīvajā lapā pārbaudīts — 5 „radari” 100 m garumā bija
  Mapillary zīmes `information--camera--g2` (kameras simbols; bieži videonovērošanas zīme, viena zīme atpazīta vairākās bildēs,
  vieta aprēķināta no foto). Neviena OSM radara tur nav. Brīdinājumu režīmā radari tagad tikai no OSM `highway=speed_camera`
  un lietotāju ziņojumiem; Mapillary „kamera” zīmes paliek tikai zīmju režīmā. Tests `run.js` 1h.
- **Precizējums (29.11.2026, īpašnieks: Waze rāda vienu radaru pie luksofora Vienības gatve × K. Ulmaņa gatve):** Mapillary
  „kamera” zīmes ir plāksnes ap radaru, tāpēc tās vairs neizmet, bet apvieno: ja ≤ 300 m ir OSM radars — rāda tikai to; citādi
  visas plāksnes ≤ 200 m → viens radars pie tuvākā luksofora (≤ 150 m no plākšņu vidus), citādi plākšņu vidū
  (`SignStore.camPlace`, arī attālinātā kartē). Tests `run.js` 1i (293/293).
- **Labojums (29.11.2026, īpašnieks: „radars strādā uz VISĀM pusēm” — Vienības × K. Ulmaņa gatve):** apvienotais radars vairs
  nestāv pie viena luksofora, bet krustojuma vidū (visu luksoforu ≤ 60 m vidū), un tas attiecas uz visiem virzieniem — arī braucot
  pa šķērsielu (`match` → `allWays`, maršruta meklēšana plāksnēm līdz 200 m no ceļa). Tests `run.js` 1j (4 virzieni, 294/294).

## Garāža: lapsai Mythic tērpi (29.11.2026)

- **Īpašnieka vēlme:** „Lapsas skiniem nav Mythic uztaisīti”. Citiem 7 tēliem bija 2 Mythic (1200 / 1500), lapsai — nevienas.
- **Jauni:** „Deviņastu lapsa” (`kitsune`, 1200 — balta gara lapsa ar 9 astēm, sarkanām zīmēm un ziliem gara uguntiņiem) un
  „Ziemeļblāzma” (`aurora`, 1500 — tumši zila lapsa ar ziemeļblāzmas lentēm, ledus kroni un zvaigznēm). Abām — Mythic
  mirdzums ap tēlu kā citiem tēliem (`foxAura`). Faili: `skins.js` (`SKIN_ART`), `tools/skins/build.js`, `skins/kitsune*.svg`,
  `skins/aurora*.svg`, tulkojumi EN / RU.
- **Datubāze:** `supabase/skins-2-fox-mythic.sql` (Nr. 40) — 2 rindas `public.skins`. Produkcijā palaists 29.11.2026 ar
  īpašnieka atļauju (fails pārbaudīts pēc SHA-256), pēc tam `status.sql` — VISS KĀRTĪBĀ.
- **Testi:** `run.js` (10 lapsas, 80 tērpi), `skins-test.sql` (80, 16 Mythic, katram tēlam 2), `status.sql` atjaunots.

## Garāža: otrā Mythic kārta — katram tēlam vēl 2 (29.11.2026)

- **Īpašnieka vēlme:** „katram tēlam pa 2 mythic skiniem”. Tagad katram no 8 tēliem 12 tērpi: 3 parasti, 3 reti, 2 episki, 4 Mythic
  (1200 / 1500 / 2000 / 2500). Kopā 96.
- **Jaunas tēmas** (`tools/skins/sets.js` `M2`, `X`): lava, mežs (ragi + lapu vainags), neons (vizieris + shēmas), sakura, zibens
  (negaisa mākonis), kristāls, okeāns (koraļļu kronis + trijzobis), konfektes, spoki, mehānisms (sk. labojumu zemāk).
  Lapsai — „Zibens lapsa” un „Saules lapsa” (`skins.js` `SKIN_ART.thunder`, `.solar`). Tulkojumi EN / RU.
- **Esošo tērpu kārtas numuri nemainās** (jaunie — `sort` 501…), `coins-3-skins.sql` ģenerēts no jauna (tās pašas esošās rindas).
- **Datubāze:** `supabase/skins-3-mythic-2.sql` (Nr. 41) — 16 rindas. Produkcijā palaists 29.11.2026 ar īpašnieka atļauju
  (fails pārbaudīts pēc SHA-256), pēc tam `status.sql` — VISS KĀRTĪBĀ.
- **Testi:** `run.js` (96, katram 3/3/2/4), `skins-test.sql` (96, 32 Mythic, katram 4), `status.sql` atjaunots.
- **Labojums (29.11.2026, īpašnieks: „negribu vispār kaut ko latvisku — šī nav latviešu aplikācija”):** Jāņu tēma izņemta.
  „Jāņu lapsa” → „Saules lapsa” (`solar`, saules stari, zelts), „Jāņu pūce” → „Mehāniskā pūce” (`owl-mehaniska-puce`, misiņa
  brilles, zobrati). `supabase/skins-4-replace-2.sql` (Nr. 42): jaunās rindas, vecās paslēptas (`active = false`, nevis dzēstas),
  ja kāds veco nopircis / uzvilcis — pārcelts uz jauno. Tests `skins-replace-test.sql`. Produkcijā palaists 29.11.2026
  ar atļauju (SHA-256 pārbaudīts), `status.sql` — VISS KĀRTĪBĀ.
- **Turpmāk:** tēmas un saturs — starptautiski, bez Latvijas kultūras tēmām (latviešu valoda ir tikai saziņas valoda ar īpašnieku).

## Navigācija: balta pagrieziena bulta uz maršruta (29.11.2026)

- **Īpašnieka vēlme:** kā Waze — tuvojoties pagriezienam, uz maršruta līnijas balta bulta, kas parāda, kur griezties.
- **Kā:** `turnArrowGeom` (`nav.js`) — kad līdz nākamajam manevram ≤ 600 m, ņem maršruta posmu 30 m pirms un 25 m pēc
  pagrieziena (ne aiz mašīnas) + bultas gala virzienu; taisni, izbraukšana un galamērķis — bez bultas, aplis — ar bultu.
  Kartē (`app-gl.js`): avots `turn-arrow`, slāņi `turn-arrow-casing` (tumša mala), `turn-arrow-line` (balta),
  `turn-arrow-head` (trijstūris, pagriezts pa ceļu); no tuvinājuma 13; atjauno katrā navigācijas solī, pazūd pēc pagrieziena.
- **Testi:** `run.js` (attālums, sākums / beigas, virziens, taisni / aplis / galamērķis), kartes dūmu tests (slānis, ikona, dati).

## Meklēšana, maršruta izvēle un tulkojumi (29.11.2026, īpašnieka 3 piezīmes)

1. **Spidometrs meklējot:** kamēr atvērts meklēšanas rezultātu saraksts, spidometrs un sānu pogas (Kopā / Ziņot / Garāža /
   Stāvēt) paslēpti (`style-gl.css`, `html:has(#results:not([hidden]))`); maršruta priekšskatījumā spidometra nav (kā Waze).
2. **Maršruta izvēle:** kartītei augšā rokturis (`#routeGrip`). Velc uz leju vai pieskaries — kartīte saraujas līdz galamērķim,
   laikam un pogām, karte pielāgojas un redzami visi piedāvātie maršruti ar laikiem (izvēlas, pieskaroties līnijai / laikam);
   velc uz augšu / pieskaries — atkal pilna. Jauns galamērķis — vienmēr pilna. `setRouteCardCollapsed`, `installRouteCardGrip`.
3. **Jaukti teksti angliski** („Parking allowed 70 m no galamērķa”, „iela bez nosaukuma · bez laika ierobežojuma”,
   „🚗 Šobrīd neviens nepalīdz…”, „13 × skolas zona / bērni”, „Järfälla, Zviedrija”). **Pamatcēlonis:** kods saliek tekstus no
   gabaliem, bet tulkotājs (`i18n.js`) tulkoja tikai veselus tekstus vai {*} paraugus ar precīziem mainīgajiem. **Labojums:**
   tulkotājs tagad (ierobežotā dziļumā) tulko mainīgo gabalus arī pēc paraugiem, „a · b” — pa daļām, emocijzīmi / „13 × ”
   priekšā — pārējo, mazo sākuma burtu — kā ar lielo. Teksta izvilkšana (`tools/i18n-extract.mjs`) vairs neizlaiž divu vārdu
   latviešu tekstus bez garumzīmēm („tuvu krustojumam”) — atrasti un iztulkoti 12. Valstu nosaukumi meklēšanā — lietotnes valodā
   (`Intl.DisplayNames`, `photonCountry`). Tests ar īstajām vārdnīcām: angliski / krieviski nepaliek latviešu vārdu.
- **Testi:** `run.js` 297/297, kartes dūmu tests (kartīte saraujas / atveras, spidometrs meklējot paslēpts), bezsaistes, E2E.
- **Papildinājums (29.11.2026, īpašnieks):** tas pats rokturis stāvēšanas panelim („Kur stāvēt pie galamērķa?” un „Vai drīkstu
  šeit stāvēt?”): velc uz leju / pieskaries — paliek tikai virsraksts, karte parāda visu pārbaudīto apkārtni (~260 m) ar
  iekrāsotajām ielām; velc uz augšu — atkal saraksts ar „Braukt”. Pieskaroties ielai, panelis atveras ar tās skaidrojumu.
  `park-gl.js` (`setParkSheetCollapsed`, `parkFrameMap`, `installParkGrip`), `#parkGrip`.

## Stāvēšana un laiki visā pasaulē — 1. solis (29.11.2026)

- **Īpašnieks:** „tam vajadzētu strādāt visā pasaulē — šī nav tikai latviešu aplikācija”.
- **Bija:** viss laiks (zīmju laiki, darba laiki, stāvēšana) vienmēr Latvijas laikā; stāvēšanas attālumi (pāreja, krustojums,
  pietura, pārbrauktuve, tilts, tunelis) — Latvijas CSN visur, arī ārzemēs → ārzemēs varēja būt nepareizs „drīkst / nedrīkst”.
- **Tagad:**
  - Laika josla pēc vietas (bezsaistē): `vendor/tz-lookup-11.8.0.js` (photostructure/tz-lookup, CC0), `czTzAt`,
    `timesSetZone` (`times.js`). Braucot — pēc GPS (`onFix`), stāvēšanai — pēc pārbaudāmās vietas (`parkContext` → `ctx.zone`).
    Darba laiki (`places.js`) un stāvēšanas laiki (`parking.js`) — vietējā laikā. Svētku dienas (PH) zināmas tikai Latvijai.
  - Valstu noteikumu profili `PK_RULES` (atslēga — laika josla): Latvija pārbaudīta (stingri, ar CSN atsaucēm). Citur
    (`PK_RULES_GENERIC`): zīmes un OSM stāvēšanas atzīmes vērtē tāpat (tās ir starptautiskas), bet attālumu noteikumi tikai kā
    brīdinājums, un rezultāts nekad nav „droši drīkst” — „Drīksti, bet pārbaudi” + paskaidrojums; pārliecība samazināta.
- **Nākamie soļi:** pārbaudīti profili pa valstīm (LT, EE, FI, PL, DE, SE, GB, US …) pēc oficiālajiem noteikumiem; svētku dienas
  citām valstīm; zīmju papildplāksnītes citās valodās.
- **Testi:** `run.js` 299/299 (laika joslas, LV stingri / ārzemēs brīdinājums, zīme visur, vietējais laiks), kartes dūmu tests
  (tz-lookup lapā), bezsaistes tests.

## Globālais audits — zars `global-audit` (29.11.2026; apvienots ar main un izvietots 30.11.2026 — `4d63e3c`)

Uzdevums: „VISS DARBOJAS VISUR” — katra funkcija jebkurā valstī, laika joslā, valodā. Audits un plāns — `docs/GLOBAL-AUDIT.md`
(apstiprināts). Latvijā uzvedība nemainās (testi to pārbauda).
- **3. posms — pamati:** valsts pēc koordinātām bezsaistē (`country.js`, `data/borders.json` no country-coder, ISC; robežas
  šķērsošana → `cz-country`); valstu dati `data/countries.js` (LV `verified` ar avotu MK Nr. 279, likumi.lv; citas `unknown` →
  droša noklusējuma uzvedība); `units.js` (km/h↔mph, m↔ft/jūdzes), `geo.js` (antimeridiāns, haversine). Stāvēšana pēc valsts.
- **K1+K2 — ātrums:** zīmes skaitlis valsts vienībā (mph ASV / GB), noklusējuma ātrumi un OSM `XX:urban` tikai pārbaudītām valstīm;
  spidometrs un ierobežojums vietējā vienībā; kamēr valsts nezināma — aptuveni, bez pārsniegšanas brīdinājuma.
- **K3 — braukšanas puse:** zīmju piesaiste virzienam, maršruta zīmes un stāvēšanas puse pēc valsts (kreisās puses satiksme GB, JP,
  AU, IN …). Testi Rīgā, Londonā, Tokijā.
- **K4 — serveris visā pasaulē (produkcijā: 43 — 29.11., 44–47 — 30.11.2026):** `supabase/global-1-anywhere.sql` (Nr. 43)
  — ziņojumi, radari, braucēju punkti jebkur; antimeridiāns; limiti pastiprināti (≤ 40 ziņojumi diennaktī, servera aizsardzība,
  radaru griesti); `radar_list_area`; RLS pārbaude. Atcelšana `supabase/rollback/global-1-anywhere-rollback.sql`, rezerves kopijas
  instrukcija — `supabase/MIGRATIONS.md` → „Visā pasaulē — Nr. 43”. Lietotne strādā ar abām servera versijām: ziņojumu apgabals
  jebkur (≤ 3° × 8°, pāri antimeridiānam — divi), radari ap braucēju (`radar_list_area`, vecajā serverī — `radar_list`).
- **Īpašnieka K4 pārskats — Nr. 44–47 (sagatavoti, NAV palaisti; katram atcelšana):** 44 — radaru apgabals pāri antimeridiānam
  (Fidži); 45 — blīvā apgabalā atgriežas 5000 tuvākie centram; 46 — kopskaits no skaitītāja (trigeri), ne `count(*)` katrā
  ziņojumā; 47 — `radar_report` / `radar_bad` kļūdas kā kodi (`no_auth`, `bad_input`), lietotne tos tulko. Testi:
  `global-radar-test.sql` (20), visa atcelšanas ķēde 47 → 43 → 47.
- **K5 — radaru / policijas brīdinājumi pēc likuma:** pārbaudīts oficiālos avotos un ierakstīts `data/countries.js` ar saitēm:
  **Vācija** — StVO § 23 (1c) (vadītājs nedrīkst lietot ierīces funkciju, kas rāda satiksmes uzraudzību); **Francija** — Code de la
  route R413-15 V (ierīces, kas informē par kontroles iekārtu vietu) un L130-11 (iestāde var aizliegt pārraidīt ziņas par kontrolēm);
  **Šveice** — SVG Art. 98a un ASTRA skaidrojums (arī stacionārās kameras). Tur lietotne radarus un policiju nerāda, neziņo, par tiem
  nejautā un nedalās; ziņošanas logā un robežu šķērsojot — paskaidrojums visās valodās. Noteicošā ir braucēja valsts (GPS), bez GPS —
  punkta valsts. Teritorija bez saviem datiem (FX — Francijas kontinentālā daļa) ņem vecākvalsts noteikumus. Citur — kā līdz šim.
- **K6 — „Braukt kopā” ārpus pārbaudītām valstīm:** maksas braucieni lietotnē tikai valstīs ar `status: 'verified'` un
  `legal.ridePayments` (pašlaik — Latvija); valūta no `money.currency`. Noteicošā — paņemšanas vieta. Citur — tikai bezmaksas
  kopbrauciens: šoferim nav cenas lauka un tarifa, pasažierim nav „Maksāt ar karti”, Stripe pieslēgšanu neprasa, un visur paskaidrots
  kāpēc (lv / en / ru, valsts nosaukums lietotāja valodā). Valsts nezināma → bez maksas. **Serverī (sagatavots, NAV izvietots —
  vajag tavu atļauju):** `ride-pay` checkout atsaka (409), ja paņemšanas vieta nav atļautā valstī; valūta (arī Stripe kontam) no
  `pay-regions.ts`, kas ģenerēts no `data/countries.js` + robežām (`tools/build-pay-regions.mjs`, tests pārbauda, ka aktuāls).
- **A2 — attālumi vietējās vienībās:** maršruta kartīte, norādes, „nākamā zīme”, vietas, stāvēšana, kājām līdz galamērķim,
  kopbraucieni — mph valstīs (ASV, Lielbritānija …) ft / mi; iestatījumos „Mērvienības” (Automātiski / km/h, km / mph, mi),
  spidometrs mainās uzreiz. Latvijā — kā līdz šim.
- **A3 — apdzīvota vieta:** tikai pēc kodiem (Mapillary vērtība, OSM `city_limit`, OSM zona), nekad pēc tulkota nosaukuma; kartes
  vietu rādiusi („ciemi mazi”) tiek lietoti tikai pārbaudītā valstī (vajadzīgi tikai valsts noklusējuma ātrumam).
- **A6 — antimeridiāns:** Mapillary flīzes (garums normalizēts, 180° — pēdējā flīze), zīmju apgabals, OSM šūnas (Overpass
  apgabals nekad nav visa Zeme — puses pa kārtai), sastrēgumi, ziņojumi un radari — pāri antimeridiānam divās daļās.
  Sastrēgumu kavējums maršrutam, kas pats šķērso antimeridiānu, netiek rēķināts (datu tur nav).
- **V1+V2 — valoda nosaukumos un meklēšanā:** kartes un vietu / ielu nosaukumi `name:<lietotāja valoda>` → vietējais `name`
  (latviski — kā līdz šim); Nominatim `accept-language` lietotāja valodā; Photon angliski `lang=en` (krieviski Photon neatbalsta —
  vietējais), kešatmiņa pa valodām.
- **V4 — laiks pēc valodas:** ierašanās laiks `czClock` (lietotāja lokāle); `czLocale` ņem ierīces reģionu, ja valoda sakrīt
  (angliski ASV ierīcē — en-US, 12 h). Latviski — kā līdz šim.
- **V7 — laikapstākļu vienības:** °F, kur tā ir ikdienas vienība (ASV u.c.; units.js `CZ_FAHRENHEIT`), vējš mph un redzamība mi
  mph valstīs (Lielbritānijā — °C un mph); iestatījuma izvēle noteicošā. Latvijā — kā līdz šim.
- **V8 — zīmju laika nosacījumu josla:** ieraksta `timezone` ir zīmes vietas josla (`czTzAt`), ne cieti Rīga (Latvijā — tas pats).
- **V3 — svētku dienas:** zināmas tikai Latvijai (`timesHolidaysKnown`); citur, ja stāvēšanas noteikumā ir „svētku dienās”,
  lietotne brīdina, ka svētki nav zināmi (nevis klusi pieņem „nav svētki”). Latvijā — kā līdz šim.
- **V5 — valodu arhitektūra:** lapai `dir` pēc valodas (arābu / ivrits u.c. — `rtl`, kad tās pievienos), `czPlural` (daudzskaitlis
  pēc `Intl.PluralRules` — latviešu „nulles”, krievu „few / many” formas). Jaunas valodas — vārdnīca + `LANGS`.
- **Z1 — skaitļi un datumi:** norādes, monētas, kopbraucienu statistika, OSM datu datums — lietotāja lokālē (`czLocale`), ne
  cieti `lv-LV` (iekšējais HH:MM salīdzināšanai paliek). Latviski — kā līdz šim.
- **Z2 — sākuma vieta bez GPS:** pēc ierīces laika joslas (`czGuessHome`: joslas apgabala viduspunkts ar tz-lookup, ~7 ms;
  bez tā — pēc UTC nobīdes un puslodes). Tēmas „pēc saules” rezerve — tāpat. Europe/Riga → Rīgas centrs, kā līdz šim.
- **Z3:** Turnstile pārbaude lietotāja valodā (`czLang`); e-pasta piemērs `tavs@example.com` (bija `@epasts.lv`).
- **Z5 — saullēkts / saulriets:** vietas saules dienā (pēc garuma), ne ierīces pusnaktī; polārā nakts / diena — kā līdz šim.
- **Z4 — monētu diena lietotāja joslā (Nr. 48, produkcijā 30.11.2026):** josla pēc ziņojuma vietas serverī (`cz_tz_at`:
  Latvija + 10 km — vienmēr Europe/Riga, citur 0,5° režģis no tz-lookup), maiņa ≤ reizi 7 dienās, maiņa skaitītāju nenodzēš,
  jauna diena tikai, ja šodiena ir vēlāk — dubultas monētas ar joslas maiņu neiegūst. Testi `global-coin-tz-test.sql` (14).
- **Z6 — atstāts:** `data/plate-times.json` — dati par Latvijas zīmēm, citām valstīm nav datu.
- **V6 — Overpass rezerve:** `overpass.private.coffee` (Private.coffee, Austrija, serveri Vācijā; bez limitiem, bet
  „ierobežo vienlaicīgus”, POST) — automātiski, ja `overpass-api.de` 4 s neatbild, kļūdās vai ir pauzē pēc 429. Limiti
  ierīcē (netguard): ≤ 2 vienlaicīgi, ≥ 1 s, pēc 429 ≥ 30 s; šūnu kešs 3 dienas. Pārlūks User-Agent mainīt neļauj —
  identificē Referer (growlab.cc). Serveri citos kontinentos (ovp.dresel.systems) NAV pievienoti — nav zināms uzturētājs
  un serveru valsts (B05). Privātuma politikā — precizējums (bez jaunas piekrišanas; B23 14 dienu noteikums).
- **5. posms — testi visā pasaulē:** 12 vietas (valsts, puse, vienības, josla, maksājumi, radaru likums, temperatūra) un robežas
  LV → LT, FR → CH. **6. posms — gala atskaite:** `docs/GLOBAL-AUDIT.md` beigās.
- **Produkcijā 30.11.2026 (ar īpašnieka atļauju):** rezerves kopija #23 → Nr. 44, 45, 46, 47 pa vienam, pēc katra `status.sql`
  VISS KĀRTĪBĀ. Atrasts: Nr. 43 funkcijām produkcijā bija `\r` (Windows ielīmēšana) — `status.sql` tagad salīdzina bez `\r`
  (72898c6; tests run-sql.sh). `ride-pay` izvietots (APP_URLS + pay-regions.ts); Stripe — testa režīms (nav PAY_LIVE).
  Īpašnieks notestēja preview uz telefona → **apvienots ar main** (`4d63e3c`, iepriekšējais main `9c1d279`; atgriešanās —
  `git revert -m 1 4d63e3c`), izvietots, growlab.cc pārbaudīts (karte, radari 22, ziņojumi, maršruts, kļūdu žurnāls tukšs).
- **Nr. 48 produkcijā 30.11.2026:** rezerves kopija #24 (38 tabulas) → Nr. 48 → `status.sql` VISS KĀRTĪBĀ. Latvijā nemainās:
  Rīga, Liepāja, Daugavpils, Ventspils, Valka, Zilupe un 5 km aiz robežas — Europe/Riga, diena = `coin_today()`; maki 11, šodien
  nopelnījuši 3 — tāpat kā pirms. Tallina — Europe/Tallinn, Tokija — Asia/Tokyo.
- **Kartes dūmu tests (lēnā ielāde „Kopā”):** 30.11. CI vienreiz kļūdījās — `rides-ui.js` aizturēja fiksētas 2,5 s, bet lēnā CI
  klikšķis pats aizņēma ilgāk. Tagad fails atbild tikai, kad tests to atlaiž (pārbaudīts arī ar mākslīgi lēnu klikšķi).
- **PREVIEW / TESTS:** `tools/build-preview.mjs` — sk. README „PREVIEW / TESTS versija”.
  30.11.2026 (ar īpašnieka atļauju): izveidots publisks `RicardsL7/cela-zimes-preview`; Supabase Auth Redirect URLs + 
  `https://ricardsl7.github.io/cela-zimes-preview/**`. `gh-pages` (ac1c908) uzbūvēts, bet iestumt nevar — Claude GitHub lietotnei
  piekļuvi pievienoja īpašnieks; Pages — gh-pages / root; Turnstile — īpašnieks pievienoja `ricardsl7.github.io`. Preview repozitoriju
  paturam nākamajiem testiem (`https://ricardsl7.github.io/cela-zimes-preview/`, `noindex`).
- **Testi:** `run.js` 325/325, `run-sql.sh` 1368, E2E 31/31 (t.sk. `global-anywhere-test.sql` 30 un atcelšana), kartes un bezsaistes dūmu
  testi, E2E 31/31, koda pārbaude 0 kļūdu.
- **Nākamie:** K5 (radaru brīdinājumu likumība pa valstīm, ar oficiāliem avotiem), K6 (maksas braucieni tikai `verified` valstīs),
  A2/A3/A6, V1–V8, Z1–Z6, 5. posms (testi visām vietām un robežām), 6. posms (atskaite).

## features-v2 — uzlabojumi un jaunas funkcijas (A1, A2, B4, A4 apvienoti ar main 01.12.2026 — `2fb9570`; B3 — zars `signs-b3`)

Plāns (1. posms) un īpašnieka lēmumi: Claude Docs „Ceļa Zīmes — features-v2: 1. posms”. Secība: A1+A2 → B4 → A3 → A4 (1–3,
bezmaksas) → B3 (SQL Nr. 53) → B1 (SQL Nr. 54, AI pēc pilottesta) → B2. Merge ar main — tikai pēc preview testa uz telefona.

- **A1 — „noteikumi ir mainīti” tikai tiem, kas tiešām piekrita vecākai versijai:** `czConsentPrevValid` — saglabātajai
  piekrišanai abām versijām jābūt „GGGG-MM-DD[burts]” un ne jaunākām par pašreizējo; bojāts / svešs / tukšs ieraksts →
  parasts sveiciens (piekrišana joprojām obligāta). Preview glabā piekrišanu ar `cz.preview.consent` (ricardsl7.github.io
  agrāk bija vecā vietne — tās piekrišana parādīja „ir mainīti”). Testi: run.js (B23 + 6 jauni), kartes tests (4 scenāriji).
- **A2 — īsā piekrišanas kartīte + valoda tajā pašā logā:** pirmajā ekrānā 3 rindas (ko dara; atrašanās vieta un karšu
  pakalpojumi; konts tikai „Kopā” / ziņošanai / ātruma dalīšanai), saites uz noteikumiem un privātuma politiku; pilnais
  agrākais teksts vārds vārdā — zem „Lasīt vairāk” (`<details>`). Piekrišanas loģika un versijas nemainās (jauna piekrišana
  nav vajadzīga). Valodas pogas kartītes augšā (atsevišķais valodas logs vairs neatveras virs piekrišanas). Testi: kartes
  tests (telefonā bez ritināšanas, „Lasīt vairāk” aizvērts ar pilnu tekstu, valoda saglabājas; krievu valodas plūsma), E2E 31/31.
- **B4 — uzticamības atzīme:** `decideSpeedLimit` atgriež arī `basis` (zīme / OSM / OSM tips / dzīvojamā zona / apdzīvota
  vieta / ārpus / pilsētas iela) un `verified` (zīme no `data/verified-signs.geojson`; vēlāk — kopienas apstiprinātas, B3).
  Ātruma zīme: aptuvenam — svītrota pelēka mala + „≈”, pārbaudītai — zaļš „✓”, parastai — kā līdz šim. Pieskaroties ātruma
  aplim STĀVOT (vai Enter) — viena rinda „≈ 50 km/h — Aptuveni: apdzīvotā vietā — likumā noteiktais (CSN 101); zīme nav
  zināma” (braucot nekas neparādās). „Nākamā zīme” kartītē nedrošai piesaistei ceļam — „(aptuveni — piesaiste ceļam nav
  droša)”. Aptuvens ierobežojums joprojām nebrīdina par pārsniegšanu. Testi: run.js (B4), kartes tests (klases, ≈ / ✓, pieskāriens).
- **A3 — NORAIDĪTS (īpašnieks, 01.12.2026):** „zīmes ap mani” (commit `8f11bae`) atcelts ar `git revert` (`9901f68`).
  **Kartē ātruma, aizlieguma un stāvēšanas zīmes ap lietotāju NERĀDA** — paliek v145 lēmums: kartē tikai brīdinājumi
  (pārejas, luksofori, skolas, radari u.c.), pārējās zīmes — tikai kartītē „nākamā zīme”. Nepievienot no jauna; `tests/run.js`
  tests „A3 noraidīts” to sargā.
- **A4 — uzticamība bez ārējiem serveriem (bezmaksas varianti 1–3):**
  1. **Latvijas zīmju dati bez Overpass:** nakts darbplūsma (`osm-data.yml`) no Geofabrik PBF ar `osmium tags-filter` un
     `tools/build-osm-signs.mjs` sagatavo `data/osm-signs/f_<r>_<k>.json` (faili pa 0,05°; elementi Overpass formā — tas pats
     saturs kā `buildQuery`, tests salīdzina). Lietotne (`osm-local.js`) Latvijā vispirms ņem tos, Overpass — tikai ārpus tiem;
     šūna pilnībā Latvijā bez faila = tur datu nav (Overpass nejautā). Līdz pirmajai nakts palaišanai `index.json` ir tukšs
     (`files: []`) — tad kā līdz šim (Overpass). Ja ievadē par maz datu, vecos failus nepārraksta.
  2. **Ilgāks kešs:** Overpass neatbild → saglabātās šūnas līdz 14 dienām (`cachePrune` — 14 d.); maršrutam — nakts datu faili
     gar maršrutu iepriekš (`osmPrefetchRoute`, ≤ 60 faili; sw.js tos saglabā bezsaistei).
  3. **Skaidri paziņojumi:** „OSM serveris neatbild — rādu saglabātās ceļa zīmes (līdz 14 dienām vecas)” / „… šeit pagaidām
     nav; mēģinās vēlreiz”; meklēšana — „serveris neatbild” (nevis „nekas netika atrasts”), Photon kļūmē — ieteikums nospiest
     „Meklēt” (Nominatim rezerve); maršruts — „Maršruta serveri šobrīd neatbild” (nevis „neizdevās atrast”).
  **Labojums plānam:** stāvēšanas pārbaude Latvijā Overpass neizmanto (ceļi — no kartes flīzēm, pārejas / pieturas —
  `data/osm`); 1. posma plānā rakstītais „ceļu līnijas nāk tikai no Overpass” bija kļūda. Bez Overpass trūka OSM zīmju un
  `maxspeed` — to tagad sedz `data/osm-signs`. Osm-data.yml palaists citā zarā → testi tajā zarā (`--ref "$GITHUB_REF_NAME"`).
  Testi: run.js (A4: filtri = buildQuery, XML → elementi, faili), kartes tests (nakts dati, saglabātie, paziņojumi), E2E 31/31.
- **OSM nakts dati — rezerves avots (atrasts A4 laikā):** `osm-data.yml` main zarā neizdevās 29. un 30.11. (Geofabrik no
  GitHub serveriem nav sasniedzams, curl 7) — Latvijas `data/osm` nav atjaunoti kopš 28.11. Tagad: Geofabrik (ar atkārtojumiem
  arī savienojuma kļūdām), tad OpenStreetMap France ikdienas izgriezums; derīgumu pārbauda `osmium fileinfo`.
- **Ātruma apļa paskaidrojums krieviski / angliski** (atrasts ar īstiem `data/osm-signs` datiem — kartes tests): salikts teksts
  „Ātrums nav zināms · atļauts 20 km/h” vārdnīcā neatbilda un palika daļēji latviski. Tagad tulko pa daļām („Tavs ātrums {*}”,
  „atļauts {*}”, „atļauts aptuveni {*}”, „{*} km/h”). Pirmā nakts datu palaišana zarā: 76 471 elements, 2400 faili, ~30 MB.
- **Apvienots ar main (01.12.2026, `2fb9570`, iepriekšējais `d7ad937`):** A1, A2, B4, A4 (A3 noraidīts). growlab.cc pārbaudīts
  (karte, ātrums, meklēšana, maršruts, errlog tukšs); nakts datu darbplūsma uz main izdodas (Geofabrik, 2400 faili).
- **B3 — kopienas zīmju pārbaude (zars `signs-b3`, SQL Nr. 53 — NAV palaists produkcijā):** tikai ar stāvošu mašīnu.
  Lietotne (`sign-check.js`): stāv ≥ 10 s (≤ 3 km/h, GPS ≤ 50 m, nav navigācijas, nav cita jautājuma / atvērta paneļa) →
  kartīte par tuvāko zīmi ≤ 50 m „Vai šī zīme te ir un ir pareiza?” Pareiza / Nepareiza / Nav zīmes / ×; sakustoties —
  pazūd uzreiz; ≤ reizi 2 min, ≤ 20 dienā, viena zīme ≤ reizi 30 d. Serveris (`signs-1-checks.sql`) pārbauda to pašu vēlreiz
  (stāv, ≤ 80 m, GPS, GPS lēciens, limiti); monētas (2) — tikai, kad vēl ≥ 2 citi atbild tāpat; trust ±. Zīmes statuss:
  `hidden` (≥ 3 pret, ≥ 70 % svara) — kartē nezīmē (atgriezeniski); `community` (≥ 5 ✅ no trust ≥ 0,8) — ātruma zīmei B4 ✓
  (nevis „pārbaudīta”). OSM zīmēm tagad saglabā OSM id (`s.oid`). Preview — atbildes serverim nesūta. Ja Nr. 53 serverī nav —
  funkcija klusi izslēdzas (404). **Pirms Nr. 53 produkcijā — privātuma politikas papildinājums (jauns apstrādes mērķis) un
  jauna piekrišana (B23)** — teksts īpašniekam apstiprināšanai. Testi: SQL 22 scenāriji (sign-checks-test.sql) + rollback
  ķēde, run.js (B3), kartes tests (B3), E2E 31/31.

## growlab.cc tikai testētājiem (zars `access-gate`, 02.12.2026) — PR, produkcijā vēl nav

- DNS jau Cloudflare (pelēks mākonītis → GitHub Pages). Plāns: Cloudflare Access ar e-pasta kodu, komanda `celazimes`;
  Cloudflare iestata īpašnieks (soļi plānā), DNS starpniekošanu ieslēdz pēdējo.
- Kods: manifests ar sīkdatnēm (`crossorigin="use-credentials"`), Android `allowNavigation` Access domēnam,
  noindex visās lapās no `tools/build.mjs` (`CZ_NOINDEX`), `robots.txt` bez `Disallow`. Juridisko lapu teksts nav mainīts —
  atzīmi ieliek tikai būvēšana.
- Produkcijas lietotāji 02.12.2026 (tikai lasīšana): 52, aktīvi 30 dienās — 14 (50 anonīmi ierīču konti, 13 aktīvi; 2 ar e-pastu, 1 aktīvs).
- Testi: run.js 328/328, SQL 1405/1405, karte un bezsaiste (avots un būvētā vietne), E2E 31/31, koda pārbaude 0 kļūdas.

## Dienas veikals (zars `item-shop`, 04.12.2026) — preview ar testa projektu, produkcijā vēl nav

- Īpašnieka lēmumi: variants A (pirkt tikai dienas veikalā); cenas bez pieauguma, starpība agrākajiem pircējiem (`refund`);
  veikals Nr. 49 (B3 / PR #4 vēlāk → Nr. 50); sērija visiem, apvienojot — tikai viena (lielākā) konta sērijas monētas; braucot slēgta visa Garāža.
- SQL `supabase/shop-1-daily.sql` (Nr. 49) + `rollback/` — produkcijā NAV palaists (tikai ar atļauju, pēc rezerves kopijas).
- Lietotne: `shop.js` (cilne „Veikals”, taimeris, sērija, pirkšana, slēgšana braucot, „Jauns”), `garage.js` (cilnes, „Šodien veikalā” /
  „Gaidi veikalā”), `skins.js` (4 līmeņi), `admin.js` („Pirkumi” → „Atsaukt”), EN / RU teksti.
- Testi: SQL 1492/1492 (t. sk. `shop-test.sql` 47, `shop-buy-parallel.sh` 4), run.js 331/331, karte, bezsaiste, E2E 31/31, koda pārbaude 0 kļūdas.
## Navigācijas labojumi (zars `nav-fixes`, 02.12.2026) — preview, produkcijā vēl nav

Pēc īpašnieka brauciena (Jūrmalas gatve → Anniņmuižas bulvāris) atrastās 4 problēmas + papildinājumi:
1. **Pakāpeniski brīdinājumi** — tālu „Turpini taisni X km” / „Pēc tam”; 1. un 2. brīdinājums; „Tagad”. Robežas `data/nav-cues.json`
   (pilsēta / ārpus / šoseja, metri un sekundes, jūdzes). Pirms tam kartīte vienmēr rādīja nākamo manevru, attālums pa 50 m.
2. **Aizkave** — cēlonis: 0,9 s animācija no vecās vietas + GPS punkta vecums + `maximumAge: 1000`. Tagad paredzēšana pēc
   punkta laika un ātruma, bulta katrā kadrā. `tests/nav-lag.js`: 27,6 → 4,3 m (50 km/h), 49,6 → 7,3 m (90 km/h).
3. **Valodas** — saliktie teksti („Pagriezies pa kreisi” + „: iela”) netika tulkoti; tagad pilni teikumi + tests visiem tekstiem.
4. **Bulta pret tekstu** — OSRM `continue` + `uturn` (Kurzemes prospekts): teksts „taisni”, ikona U. Tagad viens manevra veids.
- Papildus: auto-zoom no 2. brīdinājuma (atpakaļ 30 m pēc pagrieziena), lielāka bulta uz maršruta pie krustojuma,
  pozīcijas bulta 58 → 66 px (zem krustojuma), preview — GPS aizkaves rādītājs.
- SQL nav. B1 šajā zarā nav (atsevišķs PR); preview būvēts no abiem zariem kopā.
- Testi: run.js 332/332, SQL 1405/1405, karte, bezsaiste (arī būvētā vietne), E2E 31/31, `nav-lag.js`, koda pārbaude 0 kļūdas.


## Maršruta ielāde un anonīmie konti (zars `route-robust`, 08.12.2026)

Preview tests telefonā (Imanta, 4G): „Meklē maršrutu…” palika, sarkana kļūda „Pašlaik neizdevās pieslēgties serverim”.
- Kļūdas paziņojums: testa projektā izslēgts „Allow anonymous sign-ins” → `422 anonymous_provider_disabled` (auth žurnālā
  16:52:32); produkcijā ieslēgts. Tagad šādai kļūdai — patiess teksts un ieraksts kļūdu žurnālā (nevis „nav savienojuma”).
- Maršruts: datorā neatkārtojas (abi OSRM serveri < 1 s). Sliktākajā gadījumā lietotne gaidīja līdz ~2 min (katram pieprasījumam
  12 s galvenajam + 12 s rezervei, starppunktu alternatīvas pēc kārtas). Tagad: rezerves serveris paralēli pēc 4 s, ≤ 10 s
  vienam serverim, kartīte ar pirmo atbildi (alternatīvas pēc tam), kļūme / > 8 s — tehniskais ieraksts žurnālā („route-diag”).
- **Galamērķa meklēšana (08.12.2026 vakarā):** iPhone Safari ar LV / RU tastatūru pirmais „Search” tikai apstiprināja teksta
  ievadi (kompozīcija) — formas submit nenotika. Tagad `search-keys.js`: Enter tver jau keydown (arī kompozīcijas laikā — meklē pēc
  `compositionend` vai pēc 350 ms), laukā autocorrect / autocapitalize / spellcheck izslēgti; „Meklēt” rāda rezultātu sarakstu
  (tie paši ieteikumi uzreiz), pieskāriens → maršruts (lauks nezaudē fokusu pirms click). Tests `tests/search-smoke.js` (CI).
- **Photon neatbild (08.12.2026 21:13):** „Meklēt” gaida Photon ≤ 2 s, tad uzreiz Nominatim — rezultātu saraksts, bez „serveris
  neatbild”. Pēc Photon kļūmes / lēnuma minūti to nejautā. Rakstot Photon ≤ 3 s, tad mierīga norāde „nospied Meklēt”.
  Nominatim — tikai pēc „Meklēt”, ≤ 1 / s (netguard), kešs 1 diena. Tests `search-smoke.js` (Photon „karājas”).


## „Atrast tuvumā” vienmēr ātri (zars `places-fast`, 09.12.2026)

Cēlonis (mērīts 09.12. pārlūkā): photon.komoot.io neatbild (15 s taimauts), overpass-api.de neatbild / 502, overpass.private.coffee
brīžiem atbild 0,1–0,3 s, brīžiem atdod „200” ar kļūdas lapu. Lietotne gaidīja Photon līdz 8 s (×2 rādiusiem), Overpass sāka pēc
2,5 s, rezerves Overpass serveri — tikai pēc 4 s; kopā ~8–22 s un bieži „Neizdevās ielādēt vietas”.
- **Latvijā — nakts dati** `data/osm-places` (osm-data.yml, `tools/build-osm-places.mjs`): visas 13 kategorijas no Latvijas
  OSM izraksta, faili pa 0,25° katrai kategorijai, Overpass „out center tags” formā (tas pats `parsePlaces`). Filtrs — tas pats
  vaicājums, ko sūta Overpass (`placeCatsOf` no `PLACE_CATEGORIES`, tests salīdzina). Lietotne (`places-local.js`) tos lieto,
  ja vieta ir `index.json` valstī; Photon / Overpass netiek jautāti. Pie robežas (aplis daļēji ārpus valsts) — fonā arī tīkls.
- **Ārpus Latvijas** (`placesRace`): Photon; ja 2 s neatbild vai kļūdās — uzreiz Overpass (≤ 4 s, rezerves serveris pēc 1,5 s);
  plašākais rādiuss tikai, ja vēl ir laiks; kopā ≤ 6 s, tad „Vietu meklēšanas serveri šobrīd neatbild. Mēģināt vēlreiz”
  (ja kartē ir vietas — tās paliek ar norādi).
- Testi: run.js (filtrs, būvētājs, faili / robeža, lietotnes secība), `tests/places-race.js` (laiki atsevišķā procesā),
  `tests/places-smoke.js` pārlūkā (CI).


## Nakts OSM datu rezerve un brīdinājums (zars `osm-fallback`, 09.12.2026)

- Geofabrik no GitHub serveriem brīžiem nav sasniedzams (curl 7; 09.12. nakts darbs neizdevās), bet rezerves adrese
  openstreetmap.fr atdeva 404 — Latvijas izraksta tur vairs nav (09.12. `extracts/europe/` sarakstā tā nav).
- Jaunā rezerve (`tools/osm-fetch.sh`): iepriekšējais izraksts un Geofabrik `latvia.poly` robeža glabājas Actions kešatmiņā
  (`lv-osm-*`, paliek tikai jaunākā); ja Geofabrik nav — tam pieliek OpenStreetMap ikdienas izmaiņas
  (planet.openstreetmap.org/replication/day, tikai tās, kas nāk pēc izraksta laika) un apgriež pēc tās pašas robežas.
  Ar roku: Actions → „OSM dati (Latvija)” → Run workflow → avots `diff`.
- Brīdinājums (`tools/osm-stale.sh`, pēc katras palaišanas): ja dati vecāki par 48 h (2 naktis pēc kārtas) — GitHub issue
  ar @pieminējumu (e-pasts) un neizdevies darbs; kad dati atkal svaigi — issue aizveras pats.
- Tests: `tests/osm-fetch-test.sh` (curl / osmium aizstāti; izsauc run.js).

## V12 no audita 09.12 — monitorings (zars `monitor-reliable`, 11.12.2026)

- **Problēma:** GitHub „Uzraudzība” (`23 * * * *`) reāli palaiž ik ~10 h (min 5,2 h, max 26 h; 10.12. 09:49 → nākamā > 14 h).
- **Īpašnieka lēmums (11.12):** ārējais uzraugs — UptimeRobot (bezmaksas, ik 5 min, e-pasts); kontu reģistrē īpašnieks pats.
- **Kas izdarīts:** `docs/UZRAUDZIBA.md` — precīzi iestatījumi (Keyword monitors uz `cz_health` ar GET `?apikey=` publisko atslēgu,
  „Keyword does not exist”, 5 min; otrs — growlab.cc). Pārbaudīts: GET ar `?apikey=` strādā (testa projekts → `cleanup_ok: true`).
  GitHub darbs paliek kā rezerve (komentārs), MIGRATIONS.md atjaunots. Tests „10.12 V12”: adrese dokumentā sakrīt ar `rides-config.js`.
- **11.12.2026 — salabots:** īpašnieks izveidoja UptimeRobot monitorus, abi „Up”: 1) „Ceļa Zīmes serveris” — Keyword uz
  `cz_health`, ik 5 min, e-pasts; 2) growlab.cc — HTTP (bez atslēgvārda: vietne aiz Cloudflare Access, redzama tikai PIN lapa).

## V11 no audita 09.12 — nakts OSM dati, 10.–11.12. pārbaude (zars `osm-mirror`, 11.12.2026)

- **10.12. (ieplānotā, sākās 15:22 UTC, nevis 01:17 — GitHub aizkavē):** neizdevās. Geofabrik no GitHub nebija sasniedzams
  (`curl: (7) Failed to connect … port 443`), un rezerve nebija iespējama — `main` zarā vēl nebija iepriekšējā izraksta
  kešatmiņas (rezerve PR #12 apvienota 09.12.; kešatmiņa no `osm-fallback` zara `main` nav redzama). Dati palika 09.12.
  (39 h — brīdinājuma robeža 48 h nav sasniegta, issue pareizi netika atvērts).
- **11.12. (sākās 16:24 UTC):** izdevās no Geofabrik (izraksts 10.12. 21:21 UTC), dati `main` iesūtīti (`e0db652`), un **izraksts
  saglabāts kešatmiņā `lv-osm-48824536587`** — no šī brīža, ja Geofabrik nav sasniedzams, darbojas rezerve (iepriekšējais +
  OSM ikdienas izmaiņas).
- **Labojums (`tools/osm-fetch.sh`):** ja kešatmiņas nav, Geofabrik mēģina vēl 3 reizes ik 5 min (10.12. gadījums), tikai tad
  kļūda; ar kešatmiņu — negaida, uzreiz rezerve. Testi `tests/osm-fetch-test.sh` +3.
- **Paliek:** GitHub ieplānotie darbi kavējas (tāpat kā V12) — dati atjaunojas 1× dienā, bet ne 04:17; brīdinājums pēc 48 h strādā.

## Z8 no audita 09.12 — atcelšanas skripti vecākām migrācijām (15.12.2026)

- Lēmums: Nr. 1–42 atcelšanas skriptus **neraksta** (pamata tabulas ar lietotāju datiem, uz tiem balstās 43–…; atcelšana būtu
  bīstamāka par kļūdu). Ko darīt — supabase/MIGRATIONS.md „Atcelšana — kuriem failiem ir skripts”: kļūda funkcijā → labo uz priekšu
  ar jaunu migrāciju; dati sabojāti / vajag vecāku shēmu → rezerves kopija. Nr. 43–… — skripts obligāts (6. solis „Kā uzrakstīt”).
- supabase/rollback/README.md; tests run.js „Z8” (dokuments atbilst failiem, katram skriptam ir migrācija). SQL nav mainīts.

## Z9 no audita 09.12 — anonīmo kontu dzēšana pēc 180 d. (15.12.2026)

- Problēma: dzēšana (`cz_anon_cleanup`, Nr. 32, katru nakti) produkcijā vēl neko nav dzēsusi — vecākais konts jaunāks par 180 d.;
  tāpēc nav redzams, vai tā tiešām strādā.
- tools/anon-cleanup-check.sql (tikai lasa): anonīmo kontu skaits, vecākais konts, **pirmās iespējamās dzēšanas datums**,
  dzēšami tagad, plānotājs, pēdējā palaišana, 7 dienu kopsumma (žurnāls glabājas 7 d.); 4 „problēma” rindas (jābūt 0).
- tests/anon-cleanup-check-test.sql (CI): pārbaude atbilst tam, ko dzēš `cz_anon_cleanup()` (pirms / pēc palaišanas,
  šofera konts izlaists, plānotājs izslēgts → problēma). SQL migrācijas nav mainītas.
- Produkcijā: īpašnieks palaiž pārbaudi → datums → atgādinājums dienu pēc tā (tad atkal pārbaude; „dzēsti” jābūt > 0 vai
  „dzēšami tagad” 0).
- Produkcijā 15.12.2026 (īpašnieks): 55 konti / 53 anonīmi; vecākais 2026-10-16; **pirmā iespējamā dzēšana 2027-04-14**; dzēšami 0;
  plānotājs ieslēgts; pēdējā palaišana 15.12 02:23 UTC ok (0 / 0); 7 dienās 7 palaišanas; problēmas 0. Atgādinājums — 2027-04-15.

## Z7 no audita 09.12 — MIGRATIONS.md atbilst produkcijai (zars `migrations-doc`, 10.12.2026)

- `supabase/MIGRATIONS.md` teica „49 — sagatavots, nav palaists”, bet produkcijas `cz_migrations` ir ieraksts
  `49 shop-1-daily.sql 2026-12-04 18:59` (pārbaudīts 09.12.2026, tikai SELECT). Tagad: „palaisti visi 1–49”, ar datumu.
- Augstāk (sadaļā „Dienas veikals”, 04.12.2026) rinda „produkcijā NAV palaists” bija patiesa tajā brīdī — 18:59 tas palaists.
- Tikai dokumentācija; produkcijā nekas nav mainīts.

## Z11 no audita 09.12 — CI scenāriji, kad serveri nestrādā vai „karājas” (zars `ci-outages`, 10.12.2026)

- Jauns CI tests `tests/outage-smoke.js` (Playwright): 9 ārējie serveri (kartes stils, Google Fonts, Supabase, Overpass,
  laikapstākļi, Photon, Nominatim, OSRM, OSM API) × „503” un „neatbild” + visi vienlaikus = 20 scenāriji, ~1 min. Katrā:
  karte gatava ≤ 15 s, izvēlne atveras ≤ 3 s, GPS mērījums apstrādāts, nav lapas kļūdu.
- `KNOWN` — 5 scenāriji, kas main zarā vēl neiziet, jo labojumi gaida apvienošanu: fonts hang (A1, PR #14), style err /
  style hang (A2, PR #15), all err / all hang (A1 + A2). Ja zināmais scenārijs sāk strādāt, tests krīt — labojuma PR to izņem
  no saraksta. Pārbaudīts: main + PR #14 + #15 — visi 5 iziet.
- Pārējie Z11 punkti jau ir savos PR: Mapillary „karājas” — `tests/mly-smoke.js` (PR #16), „zīme beidzas krustojumā” —
  run.js „10.12 K1” (PR #13).
- Tests run.js „10.12 Z11”.

## A1 no audita 09.12 — burti no lietotnes pašas lapas (zars `fonts-local`, 10.12.2026)

- Google Fonts `<link>` (index.html, admin.html) bloķēja visu skriptu izpildi, ja fonts.googleapis.com neatbildēja (Playwright:
  DOMContentLoaded > 30 s, tukšs ekrāns), un nosūtīja IP adresi Google jau pirms piekrišanas.
- Tagad `fonts/` — Barlow 400/500/600/700 un Barlow Condensed 600/700 (jpt/barlow, SIL OFL 1.1), apgriezti latin + latin-ext
  (196 KB kopā; pārlūks ielādē tikai vajadzīgo); `@font-face` ar `font-display: swap` — `style-gl.css`, `admin.css`; CSP
  `font-src 'self'`, bez Google. Pārbaudīts: Google „karājas” → karte gatava 0,6 s, burti ielādēti, 0 pieprasījumu Google.
- Privātuma politikā (2. un 7. punkts) Google Fonts vēl minēts — juridisks teksts, mainīt tikai ar īpašnieka atļauju.
- Tests run.js „10.12 A1”.

## Z3 no audita — Barlow fontam nav kirilicas (zars `cyr-font`, bāze PR #14 A1, 15.12.2026)

- Krievu burti — **Fira Sans** (Barlow 400 / 500 / 600 / 700) un **Fira Sans Compressed** (Barlow Condensed 600 / 700), OFL,
  tikai kirilica (~10 KB WOFF katrs), `@font-face` tajā pašā saimē ar `unicode-range` — latīņu burti Barlow, krievu Fira;
  ielādējas tikai, ja lapā ir kirilica. `size-adjust` 96 / 97 % — tāds pats x-augstums kā Barlow. Platums: Fira ≈ Barlow (+2 %),
  Compressed ≈ Barlow Condensed (+1 %). Avots un apgriešana — `fonts/README.md`.
- WOFF (nevis WOFF2) — īpašnieka lēmums 15.12.2026: WOFF pietiek (atbalsta visi pārlūki, ~10 KB), WOFF2 nevajag.
- Testi: run.js „15.12 Z3”; vizuāli — ui-fit krieviski (Z2) ekrānuzņēmumi: virsraksti vienā stilā.

## A2 no audita 09.12 — kartes stils neielādējas (zars `map-style-down`, 10.12.2026)

- Ja OpenFreeMap stils atbildēja ar kļūdu (piem. 503), lietotne pārgāja uz vienkāršo (rastra) karti, bet `RoadTracker`
  saņēma `null` ceļu indeksu → katrā GPS mērījumā TypeError (`roads-gl.js`), `onFix` pārtrūka (ātrums, navigācija, satiksme).
  Ja stils neatbildēja vispār, karte gaidīja bez ierobežojuma (Playwright: > 30 s).
- Tagad: `RoadTracker.update` un `SignStore.setRoads` bez ceļu indeksa strādā bez piesaistes; stilam 8 s termiņš
  (`BASEMAP_STYLE_MS`, pieprasījums tiek atcelts), tad vienkāršā karte; lietotājam paziņojums „Pilnā karte šobrīd nav
  pieejama — rādu vienkāršo karti…” (LV/EN/RU) — startā un mainot stilu.
- Pārbaudīts Playwright: 503 → karte 2,3 s, 0 kļūdu, GPS apstrāde turpinās, ziņa redzama; neatbild → vienkāršā karte ~9 s.
- Tests run.js „10.12 A2”.

## A3 no audita 09.12 — Mapillary neatbild (zars `mapillary-timeout`, 10.12.2026)

- `fetchMapillaryTile` gaidīja bez ierobežojuma: ja Mapillary neatbildēja, „Ielādē zīmes…” un `mlyLoading` palika uz visu
  sesiju (zīmes vairs nekad neielādējās), un „Vai drīkstu šeit stāvēt?” palika „Pārbaudu vietu…”.
- Tagad: flīzēm 8 s termiņš (`MLY_TILE_MS`, ar atbildes saturu, pieprasījums tiek atcelts) → kļūda, un esošā atkārtošana
  ar pieaugošu pauzi (A13) mēģina vēlreiz; zīmes foto — 10 s (`MLY_PHOTO_MS`), neizdevies foto netiek paturēts kešatmiņā;
  stāvēšanas pārbaude zīmes gaida ≤ 8 s (`PARK_MLY_MS`), un, ja neielādējās neviena flīze, virzienus negaida — atbilde no OSM.
- Testi: run.js „10.12 A3”; jauns CI tests `tests/mly-smoke.js` (Mapillary „karājas”): zīmju ielāde 8,0 s, stāvēšanas
  atbilde 8,0 s (main: zīmes > 20 s un stāvēšana bez atbildes).
## Navigācijas logi pēc laika (zars `nav-smart`, 05.12.2026) — preview, produkcijā vēl nav

Īpašnieka uzdevums pēc brauciena: (1) pagrieziena logs ikdienā nav redzams, parādās ~30 s pirms pagrieziena (150…1000 m), paliek
līdz pagriezienam, izgaist 25 m pēc tā, „Pēc tam” tuviem pagriezieniem, īsi sākumā / pēc pārrēķināšanas; (2) brīdinājuma logs —
tikai radari un pārbrauktuves, ~20 s pirms, uz mana ceļa manā virzienā, ierobežojums, sarkans + signāls pārsniedzot, „+1”,
barjera, vidējā ātruma posmi (OSM), K5; (3) GPS rinda — tikai preview. Robežas `data/nav-cues.json`. SQL nav.
**Merge — tikai pēc īpašnieka testa braucot.**



## K2 no audita 09.12 — radara logs ar aptuvenu ierobežojumu (PR #9, 10.12.2026)

- `nav-alerts.js` `navAlertLimitAt` atgriež `{ limit, approx }`: kameras maxspeed, OSM maxspeed — drošs; zīme ar nedrošu
  vienību, OSM maxspeed:type (LV:urban), valsts noklusējums (`state.limitKmh` + jaunais `state.limitApprox`) — aptuvens.
- `navAlertsDecide`: aptuvenam nav „pārsniegts” (sarkanais logs) un nav pīkstiena — kā B4 spidometrā; skaitlis logā pelēks
  ar „≈” (`.ns-limit.approx`). Drošam — kā līdz šim.
- Zars pārbāzēts uz main (A8). Tests run.js „10.12 K2”.
## V1 no audita 09.12 — meklēšana, kad serveri „karājas” (zars `search-wait`, 11.12.2026)

- **Problēma:** ja Photon / Nominatim / OSRM „karājas”, kļūdas ziņa parādās tikai pēc 10–20 s, līdz tam saraksts tukšs bez norādes.
- **Meklēšana (`app-gl.js`):** sarakstā uzreiz „Meklē…” (LV / EN / RU); „Meklēt” kopā ≤ 10 s — Photon ≤ 2 s, Nominatim ar
  atlikušo laiku (`SEARCH_TOTAL_MS`, `searchLeft`), tad „Meklēšanas serveri šobrīd neatbild — pamēģini pēc brīža.”
- **Maršruts (`nav.js`):** galvenais serveris ≤ 7 s, rezerve paralēli no 3. s → kopā ≤ 10 s (agrāk ≤ 14 s); „Meklē maršrutu…” jau bija.
- **Tests (`tests/search-smoke.js` 5. solis):** visi serveri karājas → „Meklē…” pēc 0,4 s, kļūdas ziņa pēc 10,0 s; maršruts — 10,0 s.
## V2 no audita 09.12 — Mapillary kļūmes laikā (zars `mly-quiet`, 11.12.2026)

- **Problēma:** kamēr Mapillary nestrādā, „Ielādē zīmes…” mirgo ik 5 s – 2 min (atkārtojumi) bez paskaidrojuma.
- **Labojums:** `app-gl.js` — atkārtojumos kļūmes laikā indikators netiek rādīts (tikai pirmajā mēģinājumā);
  `mapillary.js` `mlyDownNotice()` — vienreiz ziņa „Zīmju serveris (Mapillary) šobrīd neatbild — kartē var trūkt dažu zīmju.
  Mēģināšu vēlreiz fonā.” (LV / EN / RU), ne biežāk kā reizi 30 min. Pēc atjaunošanās — parastais indikators.
- **Tests:** run.js „11.12 V2” (4 kļūmes pēc kārtas → 1 indikators, 1 ziņa; pēc 30 min — vēl 1; pēc atjaunošanās — indikators).
## V9 no audita — pirmā atvēršana (zars `perf-first-open`, 14.12.2026)

- **Mērījums** (`tests/first-open.js`: būvētā vietne, gzip + ETag kā GitHub Pages, Chromium, Rīga; pirms → pēc):
  līdz lapas „load” 82 → 76 faili, **1377 → 1202 KB gzip**; pirmajās 15 s **143 → 81 pieprasījums, 2040 → 1530 KB gzip (−25 %)**;
  JS atmiņa 23–24 MB.
- **Galvenais cēlonis:** sw.js uzstādīšana pirmajā atvēršanā ar `cache: 'reload'` lejupielādēja visus ~63 lietotnes failus
  otrreiz (arī MapLibre, robežas, i18n) — tieši tad, kad lādējas karte. Tagad: versijas faili (`?v=`, `vendor/`) — no pārlūka
  kešatmiņas (`default`), pārējie — `no-cache` (ETag → 304, tātad vienmēr svaigi); sw.js reģistrē pēc „load” + miera (≤ 3 s).
  Paliek 1 dublikāts — `maplibre-gl-worker.mjs` (Chromium moduļu darbinieka skriptu kešatmiņā neliek).
- **Robežas (borders.json, 178 KB gzip):** pēc lapas „load” un `priority: 'low'` (līdz tam valsts nezināma — droši).
- **Iespējams uzlabojums nākotnē (īpašnieka lēmums 14.12.2026 — pagaidām NEDARĪT, ieguvums par mazu pret risku pazaudēt zīmes):**
  zīmju šūnās (`data/osm-signs`, Rīgā 5 faili, 328 KB gzip / 2,6 MB) atmest tagus, ko lietotne nelasa (piem. `surface`, `lit`,
  `sidewalk*`, `cycleway*`, `lanes*`) — ~20 % mazāk gzip. Tagus lasa vairākas funkcijas (`classifyNode`, `readTimeRules`,
  `readOsmAlert` ar `name`, `parseMaxspeed`, `speedCondition`). Darīt TIKAI ar testu, kas visām Latvijas šūnām pierāda, ka
  `processOsmElements` rezultāts nemainās: tās pašas zīmes (vieta, veids, vērtība), tie paši ceļu ātrumi un nosacījumi,
  laika noteikumi un brīdinājumi.
- **V9 pabeigts** (īpašnieka lēmums 14.12.2026).
- Testi: run.js „11.12 V9” (sw.js kešatmiņas režīmi, robežas pēc „load”), B14 pwa.js (reģistrē pēc „load”); bezsaistes tests ✓.

## Z1 no audita 09.12 — maršruta alternatīvu teksts EN / RU (zars `route-alt-i18n`, 10.12.2026)

- Maršruta alternatīvu kartītē attālums, sastrēgumi un barjeras bija salīmēti vienā tekstā („1.2 km · bez sastrēgumiem ·
  bez barjerām”), tāpēc tulkotājs neatrada „· bez sastrēgumiem” un „· bez barjerām” — angliski un krieviski palika latviski.
- Tagad katra daļa savā `<span>` (`drawAltRoutes`, app-gl.js) — tulkojas: „1.2 km · no traffic jams · no barriers”,
  „1,2 км · без пробок · без шлагбаумов”. Tulkojumi jau bija vārdnīcās.
- Tests run.js „10.12 Z1”; Playwright LV / EN / RU pārbaudīts.

## Z5 no audita 09.12 — pieskāriena laukums ≥ 44 px (zars `touch-targets`, 10.12.2026)

- Aizvēršanas pogas („Aizvērt” 6 logos) bija 30 px augstas, iestatījumu „Gatavs” — 34 px, navigācijas „Beigt” — 39 px.
- Tagad visas ≥ 44 px augstas (style-gl.css). Negatīvā atkāpe kompensē papildu augstumu — logu galvas augstums nemainās
  (30 / 48 / 52 px kā līdz šim); `flex-shrink: 0`, lai garā virsrakstā poga nesaraujas. „Beigt” pati kļuvusi 5 px augstāka,
  navigācijas josla — tā pati (58–59 px).
- Pārbaudīts Playwright: LV / RU 375 px, EN 412 px — visas 8 pogas 44 px. Tests run.js „10.12 Z5”.

## Nestabils tests: run.js A2 / A3 termiņu testi Windows CI (16.12.2026)

- Kurš: CI darbs „JS testi (windows-latest)”, `node tests/run.js`; testi „10.12 A2: kartes stils neielādējas …” un
  „10.12 A3: Mapillary neatbild …”.
- Kurā solī: A2 — `loadBasemapStyle('dark', 80)` ar „neatbildošu” fetch; A3 — `fetchMapillaryTile(1, 2, 'x', 80)`.
  Abi prasa, lai kļūda pēc 80 ms termiņa atnāk ātrāk par 1500 ms un pieprasījums būtu atcelts.
- Kāda kļūda: „neatbild → vienkāršā karte pēc termiņa, pieprasījums atcelts” un „flīze: neatbild → kļūda pēc termiņa,
  pieprasījums atcelts” — neizpildījās (PR #17 zarā, commit 22e8849). Ubuntu tajā pašā palaišanā — izdevās; Windows
  atkārtoti palaižot — izdevās.
- Vēl NAV noskaidrots: lēns Windows CI (laika robeža 1500 ms) vai īsta kļūda termiņa / atcelšanas loģikā. Pagaidām neko nemaina.

## V5 no audita 09.12 — braucot nevar rakstīt un mainīt iestatījumus (zars `drive-lock`, 10.12.2026)

- Agrāk braucot varēja rakstīt meklēšanā, mainīt iestatījumus un aizpildīt „Braukt kopā” formas / čatu (slēgta bija tikai Garāža).
- Tagad `drive-lock.js`: kad brauc (≥ 10 km/h; brīvs, kad < 5 km/h ≥ 3 s — kā Garāžai), meklēšanā rakstīt nevar, iestatījumi
  un „Braukt kopā” neatveras (atvērti — aizveras); kartīte „Braucot rakstīt un mainīt iestatījumus nevar” ar „Esmu pasažieris”
  (atbloķē līdz apstāšanās brīdim) un „Labi”. Braucot ievadīts teksts (ārēja tastatūra, IME) tiek atcelts.
- Neskarts: karte, navigācija, „Ziņot” (atlikts līdz A5), „Atrast tuvumā”, „Vai drīkstu šeit stāvēt?”, Garāžas slēgšana.
- Testi: run.js „10.12 V5”, CI `tests/drive-lock-smoke.js`.

## V4 no audita 09.12 — ainavas režīms (zars `landscape`, 10.12.2026)

- Ainavā (telefons turētājā, 844×390) paneļi aizsedza gandrīz visu karti un bultu; navigācijā bulta bija zem apakšējās joslas.
- Tagad (`@media (orientation: landscape) and (max-height: 500px)`, style-gl.css „V4”): meklēšana, navigācijas kartīte,
  apakšējā josla, maršruta kartīte, jautājumu kartītes un visi paneļi — kreisajā kolonnā (min(380 px, 46 %)); spidometrs —
  kartes daļas apakšā pa kreisi. `layout.js`: kartes atkāpe no kreisās = kolonna (kamera, maršruta un stāvēšanas skati,
  „Atrast tuvumā”), mainot orientāciju — atjauno. Portretā nekas nemainās (pārbaudīts ar to pašu testu).
- Pārbaudīts Playwright 844×390 un 667×375: bulta redzama visos 9 stāvokļos, redzami 40–80 % kartes (agrāk 31–36 % ar paneli,
  navigācijā bulta paslēpta). Testi: run.js „10.12 V4”, CI `tests/landscape-smoke.js`.

## Nestabils tests: drive-lock-smoke — „iestatījumi neaizvērās, sākot braukt” (16.12.2026)

- Kurš: CI darbs „Kartes dūmu tests (MapLibre)”, solis `node tests/drive-lock-smoke.js`.
- Kurā solī: 2) „brauc” — iestatījumi atvērti stāvot, tad `onFix(…, 50 km/h)` un 1500 ms gaidīšana; jābūt aizvērtiem.
- Kāda kļūda: `drivingSettingsClosed: false` (pārējie soļi pareizi) — PR #22 zarā, commit 2c30bf9. Atkārtoti palaižot — izdevās;
  lokāli 6 / 6 reizes izdevās.
- Vēl NAV noskaidrots: lēns CI (1500 ms nepietiek, braukšanas noteikšanai vajag vairākus punktus) vai īsta kļūda
  (`driveLockApply` / `toggleSettings`). Pagaidām neko nemaina.

## K1 no audita 09.12 — ātruma zīmes darbība līdz tuvākajam krustojumam (zars `speed-junction`, 10.12.2026)

- Likums (LV, CSN 269. p.): 323. zīme darbojas no zīmes līdz tuvākajam krustojumam aiz tās; ja krustojuma nav — līdz 520. / 556.
  zīmei; zīme pirms apdzīvotas vietas — līdz 519. / 555. zīmei; nebeidzas pie izbrauktuvēm no pagalma / stāvvietas / DUS un
  lauku / meža ceļiem. Agrāk lietotne zīmi turēja līdz nogriešanās (brīvi) vai 2 km (navigācijā) — arī aiz krustojumiem.
- **Valsts dati:** `data/countries.js` LV `speed.signZone: 'junction'` (avots — CSN 269); `slSignZoneAt()`. Citām valstīm datu
  nav — tur kā līdz šim (jauna valsts = jauns datu ieraksts).
- **Krustojumi:** `signs-gl.js` `_trackJunctions()` — ceļu indeksa `walk()` (vairāk par vienu turpinājumu, bez `service` un
  lauku ceļiem) → garām pabraukto krustojumu žurnāls; `_junctionAfter()` — krustojums aiz zīmes braukšanas virzienā.
- **Brīvā braukšana:** atmiņa beidzas krustojumā aiz zīmes; apdzīvotas vietas sākuma zīme to tur līdz beigām.
- **Navigācija:** `signs.routeSpeedSign(along)` aizstāj `lastRouteSignBefore(…, 2000)`: ņem vērā arī beigu un apdzīvotas vietas
  zīmes (agrāk navigācijā ignorētas) un krustojumu aiz zīmes. Kad zīme beidzas — OSM vai valsts noklusējums (≈, nebrīdina).
- Testi: run.js „10.12 K1” (5), F7 testi — valstij bez datiem.
## V13 no audita — ja ierīce nedod GPS ātrumu (zars `gps-speed`, 15.12.2026)

- **Problēma:** `coords.speed = null` (daži pārlūki / ierīces) → spidometrs „–”, nav ātruma arī navigācijai, „jautāt pēc brauciena”, stāvēšanai.
- **Labojums (`speedlimit.js` `GpsSpeedEstimate`, `app-gl.js` `onPosition`):** ja ierīce ātrumu nedod — aptuvens ātrums no pēdējo ≤ 5 s
  GPS punktiem (pēc GPS laikspiedoliem, ≥ 2 s): precizitāte > 30 m → logs no jauna; pārvietojums ≤ trokšņa → 0; > 300 km/h → null.
  Ierīces ātrums vienmēr noteicošais.
- **Drošībai:** aptuvenais ātrums spidometrā ar „≈” (aria: „Tavs ātrums aptuveni …”), bet **ātruma pārsniegšanas brīdinājums no tā
  neskan** (kļūdains GPS punkts nedrīkst dot viltus trauksmi). Ja vajag brīdinājumu arī tad — atsevišķs lēmums (piem. tikai ar ±10 m).
- **Testi:** run.js „15.12 V13” (13 m/s Rīgā, Tromsø, Sidnejā, pie antimeridiāna; stāvot; 120 km/h; vājš punkts; lēciens; 5 s logs),
  map-smoke „V13” (Playwright: 13 m/s bez ātruma → „≈47”, nav „over” pie 20 km/h ierobežojuma; ierīces ātrums → bez „≈”).
## Z6 (1. daļa) — „Vai drīkstu šeit stāvēt?” angliski / krieviski bez latviešu teksta (15.12.2026)

- Atrasts ar B1 testu (Z6, PR #41), bet attiecas uz parasto stāvēšanas kartīti — tāpēc atsevišķi no main, bez B1.
- i18n.js tulkotājs: „a — b” un „a, b” pa daļām (daļa pēc „ — ” vispirms kā „— …”); simbols priekšā — pirms „ · ” dalīšanas;
  blakus „ · ” daļas, kas kopā ir vārdnīcā, tulko kopā. Precīzie un {*} tulkojumi joprojām pirmie.
  Piem. „Pārliecība: zema — mašīnas virziens nav zināms, OpenStreetMap dati nav ielādēti”, „… · nepāra datumos — tagad ir spēkā”.
- parking.js: „{*} visu diennakti” un „zīme {*} m aiz tevis” — viens teksts ar mainīgo; parkVerdict atdod `stop` / `paid`
  (B1 tos izmanto JĀ / NĒ virsrakstam, nevis latviešu teksta salīdzināšanu).
- Tests run.js „Z6”: 11 stāvēšanas situācijas (parkVerdict) angliski un krieviski — neviena latviešu burta; tulkotāja vienības tests.
- Latviešu teksti ekrānā nav mainīti.
## Z2 no audita — krievu teksts mazos ekrānos (zars `ru-small`, 15.12.2026)

- **Jauns tests `tests/ui-fit.js` (CI):** LV / EN / RU × 360 / 375 / 390 px — navigācijas josla (sliktākais gadījums: „11:58 PM”,
  „3 h 59 min · 123 km”), ziņošanas poga, meklēšanas vietturis, spidometra vienība, apakšējās pogas. Pirms labojuma krieviski:
  vietturis nogriezts (327 > 238–268 px), „Сообщить” neietilpst (53 / 52 px), „km/h”; ar garu ceļu — laiks pieskaras „Завершить”.
- **Labojumi:** spidometrā vienība pēc valodas (км/ч); „{*} h {*} min” tulkots („3 ч 59 мин”, agrāk „3 h 59 мин”); ierašanās
  rinda lūst tikai pie „·” (daļas tulkotas, nedalāmas atstarpes); `#endNav` nesaspiežas, ≤ 400 px — mazāka atstarpe un burts;
  RU pogas 56 px; meklēšanas lauks ≤ 380 px — mazāka iekšējā atstarpe + daudzpunkte; RU vietturis „Куда едем? Введите адрес”.
- Ekrānuzņēmumi: CI artefakts nav; lokāli `node tests/ui-fit.js . /tmp/fit` → /tmp/fit-<valoda>-<platums>.png.
- **Atklājums (CI, 15.12):** fontam Barlow nav kirilicas — krievu teksts tālrunī vienmēr ir rezerves fontā (Android Roboto, iOS SF),
  kas ir platāks. `tests/ui-fit.js` tāpēc mēra ar platāko izplatīto (DejaVu Sans) — vienāds rezultāts lokāli un CI. RU pogas labajā
  pusē 60 px, uzraksts 9,5 px; ≤ 370 px — ielas lauks 35 %, ierašanās 13 px. czLocale: nederīgs pārlūka kods („en-US@posix”) vairs nekļūdās.
## Z12 no audita 09.12 — nelietots kods (15.12.2026)

- Izmesti 12 neizmantoti nosaukumi (tsc TS6133): `gpsErrorText`, `wasOff`, `cachedRoute` (app-gl.js; `cachedRoutes` paliek),
  `placeIconUrl` + 3 neizmantoti `c` (places.js), `trafficOnRoute` (traffic-gl.js), `VEHICLE_PROFILES` (mapillary.js; 4 vārdnīcas
  ieraksti), `ALERT_GROUP_COLORS`, `w` → arī `ALERT_SPECIAL_WAVE` (alerts.js), `relCase` (signs-gl.js, `install`; otrs `relCase` paliek).
- tools/check-js.mjs: brīdinājumi tagad arī neizdodas (0 → jauns neizmantots nosaukums CI apstādina). Uzvedība nav mainīta.
## V3 (lietotnes daļa) — radaru un policijas brīdinājumi pa valstīm, atsevišķi no main (16.12.2026)

- Īpašnieka lēmums 16.12: V3 lietotnes daļu iznest no PR #31 atsevišķi, lai tā nonāk lietotājiem pirms SQL ķēdes (Nr. 50–56).
- Tas pats kā #31 lietotnē: data/countries.js (22 valstis, avoti, `quality: 'secondary'`, `policeTerritories`, `policeReview`),
  country.js `czPoliceOk` — policija tikai `allowed` valstīs (LV, LT, SE, NL, LU, CZ, ES, GB, US, CA); radari nerāda DE, FR, CH, LI
  un NO, BE, IE, PL, PT, CY; paziņojumi `czEnforcementText` (vienreiz sesijā); kļūdas teksts `police_not_allowed`.
- Servera pārbaude (report_create noraida policiju neatļautās valstīs, Nr. 54) — paliek PR #31. Līdz tam ziņot par policiju
  neatļautā valstī var tikai, apejot lietotni (tieši API).


## CI: mainītiem failiem jābūt kāpinātam ?v= (16.12.2026)

- Atradums 16.12 (apvienojot #37): 6 faili main zarā mainīti, bet lapā ?v= palicis tas pats (divi zari abi kāpināja to pašu
  versiju, git apvienoja bez konflikta). sw.js versiju failus glabā pēc adreses — ierīce varēja paturēt veco failu. Labots #37.
- tools/check-versions.mjs: salīdzina ar bāzi (PR — bāzes commit, main — commit pirms push); katram mainītam failam, uz kuru
  kāda lapa (*.html) atsaucas ar ?v=, versijai jābūt lielākai nekā bāzē. CI — darbā „Commit autori … ?v= versijas”.
- Tests run.js „16.12: ?v= versijas” (kāpināts / nav / jauna atsauce / jauna lapa / samazināts).

## drive-lock-smoke nestabilitāte — cēlonis un labojums (16.12.2026)

- Cēlonis: braukšanu pārbaudīja tikai taimeris reizi sekundē (`setInterval(driveLockTick, 1000)`); tests pēc 50 km/h
  gaidīja fiksētas 1500 ms. Izmērīts, palēninot procesoru: parasti 0,1–1 s, 16× — līdz 1,1 s, 24× — 1,6 s un 3,5 s
  (taimeri aizkavē cits darbs). Aizslēgšana vienmēr nostrādāja, bet lēnā ierīcē — ar 1–3 s aizkavi.
- Labojums (īpašnieka atļauja 16.12): app-gl.js `onFix` — `driveLockTick()` uzreiz katrā GPS punktā (taimeris paliek
  apstāšanās noteikšanai); tests gaida, līdz iestatījumi aizveras (≤ 3 s). Pēc labojuma 24× palēninot — aizveras jau
  tajā pašā GPS punktā; parastā ātrumā — ~1 ms. Tests run.js „16.12: braucot slēgts uzreiz katrā GPS punktā”.


## Ainavā spidometrs kartes apakšējā kreisajā stūrī (16.12.2026, īpašnieka atradums iPhone Safari)

- Problēma: ainavā (V4) spidometrs ar ātruma zīmi stāvēja kartes vidū — portreta noteikumi (`top: 140px`, navigācijā
  `bottom: 120px`) bija specifiskāki par ainavas noteikumu un to pārrakstīja.
- style-gl.css: ainavā spidometrs vienmēr kreisajā pusē (drošā zona — `--side-l` ietver iPhone izgriezumu, abos pagriezienos).
  Miera stāvoklī — pašā apakšējā kreisajā stūrī (zem kolonnas kartītēm); navigācijā, kad apakšā josla ar „Beigt”, — blakus
  joslai; pāreja plūstoša 300 ms (`left`, `bottom`), ar „samazināt kustību” — bez pārejas (īpašnieka norāde 16.12).
- tests/landscape-smoke.js: jauns izmērs 750×340 (iPhone Safari ar rīkjoslu); pārbauda, ka spidometrs (ar zīmi) ir kartes
  apakšējā pusē, nepārklājas ar meklēšanu, navigācijas kartīti, apakšējo joslu, maršruta kartīti, pogām, brīdinājumiem
  un ir ≥ 40 px no bultas; miera stāvoklī — kolonnas apakšā (≤ 24 px no malas), navigācijā — pa labi no kolonnas;
  pāreja `left` 0,3 s; „samazināt kustību” — 0 s. Ar veco CSS tests atrod 6 kļūdas.

## Nestabilie testi A2/A3 (Windows) un kartes testa policijas ikona — cēlonis un labojums (17.12.2026)

- **A2/A3 cēlonis:** run.js visus asinhronos testus palaiž vienlaikus vienā notikumu cilpā. A2/A3 ar 80 ms termiņu
  mēra, vai kļūda atnāk ātrāk par 1500 ms, bet tajā laikā citi testi (tools/build.mjs, Nr. 48 dati, git diff) aizņem
  cilpu — lokāli termiņš nostrādāja pēc 350–460 ms, lēnajā Windows CI > 1500 ms. Lietotnē kļūdas nav (pieprasījums
  vienmēr atcelts, kļūda vienmēr atnāk). Turklāt A2/A3 nomaina kopīgo `global.fetch` / `global.self`, kamēr citi strādā.
- **Labojums:** `testLate()` — A2 un A3 palaižas pa vienam pēc visiem pārējiem testiem; robežas nemainītas (80 ms /
  1500 ms). Pēc labojuma termiņš nostrādā pēc 79–81 ms.
- **Kartes tests:** lietotne brīdinājuma ikonu ielādē tikai redzamam punktam, bet tests kameru uz punkta nenovietoja
  (to atstāja iepriekšējie soļi / GPS sekošana). Atkārtots lokāli: kamera aiz cita GPS punkta → „ikona netika uzzīmēta”.
  Precīzu CI gadījumu pierādīt nevar (žurnāls pārrakstīts). Labojums: kamera uz brīdinājuma, gaida nosacījumu (avots
  ielādēts, rep:t1 avotā, ikona) ≤ 10 s; kļūmes gadījumā izdrukā `alertDiag` (centrs, tālummaiņa, vai skatā, vai ielādēts).
  Pārbaudīts arī ar to pašu kameras nobīdi un 6× palēninātu procesoru — izdodas.
- Tests run.js „17.12: laika testi (A2, A3) — pa vienam pēc pārējiem”.
- Lokāli (šajā vidē) kartes testā ir CSP „script-src-attr inline” pārkāpums arī uz tīra main — CI tā nav; nav saistīts.
## Testi nesasniedz produkcijas datubāzi (17.12.2026)

- **Atrasts:** pārlūka testi ielādē īsto lietotni ar produkcijas adresi (`RIDES_CONFIG`). Lielāko daļu pieprasījumu
  testu maršruti atbildēja ar 503, bet ne visus: `errlog.js` kļūdu pieraksts (`rpc/client_error`, `keepalive`) lapas
  aizvēršanas brīdī Playwright maršrutus apiet — lokāli tīkla starpniekserveris redzēja 2–8 savienojumus uz
  `pkqusuoicxmwcgwsrdqy.supabase.co` vienā kartes testa palaišanā. Produkcijā testu ierakstu nav (pārbaudīts 17.12 —
  sk. „Kļūdu žurnāls produkcijā strādā” zemāk); sargs vajadzīgs, lai tā paliktu.
- **Labojums:** `tests/prod-guard.js` — `guardedLaunch(chromium, …)` visiem pārlūka testiem (arī E2E):
  - produkcijas adrese pārlūkā neatrisinās (`--host-resolver-rules`, esošos noteikumus papildina);
  - viltotas atbildes (503, CORS priekšpārbaude — 204): katram kontekstam; testa maršruts drīkst atbildēt / atcelt pats
    (outage-smoke „neatbild”), bet `continue()` uz tīklu aizstāj ar viltotu; pārlūka līmenī (CDP Fetch) — arī tam,
    ko konteksta maršruti nepārtver (keepalive pēc lapas aizvēršanas); first-open.js — caur CDP (bez Playwright
    maršrutēšanas, kas izslēgtu kešatmiņu);
  - **pārbaude:** produkcijas pieprasījums, kas nav atbildēts testā, vai pārlūka tīkla žurnālā (`--log-net-log`) īsts
    mēģinājums (`URL_REQUEST_START_JOB`) → izdruka „TESTS MĒĢINĀJA SASNIEGT PRODUKCIJAS DATUBĀZI” un exit code 1.
  - Node (`run.js`): `guardNode()` — īstais `fetch`, `http(s).request` uz produkciju → kļūda + tests krīt.
- Pārbaudīts: ar sargu visos 11 pārlūka testos 0 mēģinājumu (starpniekserveris neredz nevienu); bez viltotām
  atbildēm (`PROD_GUARD_OFF=1`) un keepalive gadījumā — pārbaude mēģinājumu noķer un tests krīt.
- Tests run.js „17.12: neviens tests nesasniedz produkcijas datubāzi” (visi pārlūka testi caur `guardedLaunch`).
- CI darbam „Kartes dūmu tests” kopējais laiks 15 → 20 min: visi testi izdevās, bet darbs pārsniedza 15 min artefakta
  augšupielādes brīdī (jau agrāk 11,5–14 min). Testu gaidīšanas laiki nav mainīti.

## Kļūdu žurnāls produkcijā strādā; testu ierakstu nav (17.12.2026)

- Produkcijas `client_errors` (īpašnieka tikai lasošs vaicājums, 17.12): tabula tukša — nevienas testu rindas.
- Pārbaude ar īpašnieka atļauju: viens ieraksts no growlab.cc caur lietotnes pašas `czReportError` (tieši kā
  `errlog.js`: `POST rpc/client_error` ar publisko atslēgu) — serveris HTTP 200, `true`; tabulā: id 2,
  2026-12-17 13:32:20 UTC, kind `report`, msg „cz pārbaude 17.12”, page `app`, Chrome 156. Kļūdu žurnāls strādā.
- id = 2 → secībā pirms tam bijis tikai viens ieraksts kopš tabulas izveides — testi produkcijā nekad nav rakstījuši.
  Tukšā tabula = pēdējās 30 dienās lietotnē nebija neapstrādātu kļūdu (lapa aiz Cloudflare Access, lieto gandrīz tikai
  īpašnieks).
- Testa ieraksts netiek dzēsts — izzudīs pats pēc 30 dienām (`cz-client-errors`, katru nakti).
- Piezīme par 17.12 vaicājumu „client-errors-testi-parbaude.sql”: pazīme „versija nav main” bija kļūdaina — būvētā vietne
  `ver` laukā sūta faila kontrolsummu (piem., `89f21b1830`), nevis numuru.

## Z14: Supabase SQL redaktora uzmetumi (īpašnieka lēmums)

- „Uzmetumus nedzēs nevienā projektā, es pats tos sakopšu” — Supabase „Untitled query” uzmetumus (produkcijā un testa
  projektā) nedzēš neviens, izņemot īpašnieku.

## Nestabils E2E „pēc pieņemšanas pasažieris redz šofera tālruni” (17.12.2026, zars `rides-refresh-guard`)

- **Kas notika:** 1 reizi ~200 CI palaidienos (b1-i18n, 17.12): „Šoferis atrasts” parādījās, tālrunis 40 s ne; atkārtojot — zaļš.
  Lokāli ar īstu Auth / PostgREST 13 / 13 zaļi (arī 4–6× palēnināts CPU + noslodze) — neatkārtojās.
- **Privātums — noplūdes nav:** kļūme bija „neparāda, kad drīkst”. Tālruni atdod tikai serveris (RLS `contacts_read` →
  `matched_with`: saskaņots pāris); SQL testi A01 un E2E „svešs konts neredz … tālruņus” zaļi arī tajā palaidienā; pieņemšana
  vienā transakcijā (`ride_offer_accept`).
- **Cēlonis (visticamāk) — lietotnes saraksta atjaunošana:** 1) `ridesRefresh` varēja iet paralēli (pēc „Pieņemt” + taimeris),
  vecāki dati varēja pārrakstīt jaunākus; 2) kopbraucienu pieprasījumiem nebija noildzes — „iestrēdzis” pieprasījums apturēja
  taimera ciklu līdz lapas pārlādei.
- **Labots:** atjaunošana nekad neiet paralēli (vēlreiz pēc tekošās, gaidītāji gaida to pašu); REST noildze ~15 s, maksājumi ~30 s.
  E2E kļūmes gadījumā izdrukā katra lietotāja kopbraucienu stāvokli un pēdējos 25 pieprasījumus (DIAG). Gaidīšanas laiki nemainīti.
- Tests run.js „17.12: kopbraucieni — atjaunošana nekad neiet paralēli…”.
## A4 no audita 09.12 — jautājums par ziņojumu tikai pēc brauciena (zars `ask-after-drive`, 10.12.2026)

- Īpašnieka lēmumi (10.12.2026): jautāt TIKAI pēc brauciena — mašīna stāv > 2 min vai navigācija pabeigta; pie luksofora /
  sastrēgumā nekā; robežas valstu datos (`data/countries.js` `_default.reportAsk`); logs 60 min, ≤ 3 pēc kārtas, viens reizē,
  starp jautājumiem (arī ar B3) ≥ 2 min; garāmbraukšanas atzīme serverī; vecās versijas atbildes braucot — noraidīt uzreiz;
  sastrēgums — tāpat kā pārējie; „Ziņot” braucot — vēlāk ar A5; monētas +10 kā līdz šim.
- SQL Nr. 50 `supabase/reports-3-ask-after-drive.sql` (+ atcelšana): `report_pass` (braucot, bez lietotāja darbības; pārbaudes kā
  agrāk atbildei), `report_passes` (bez koordinātām, ≤ 2 h), `report_confirm` — tikai stāvot un ≤ 60 min pēc garāmbraukšanas
  (`not_stopped`, `not_passed`, `too_late`); „JĀ” pagarina no garāmbraukšanas brīža. B3 → Nr. 51.
- Lietotne: `reports.js` (`reportPassBlock`, `reportAskPick`, `reportAskRules`, `ReportsApi.pass`, kopīgs `CZ_STOP_ASK`),
  `app-reports-gl.js` (garāmbraukšana fonā; stāvēšana pēc ātruma un vietas ≤ 40 m; kartīte JĀ / NĒ / Nezinu bez skaitītāja;
  sākot braukt — pazūd), `alerts.js` (`questionAfter`), `app-gl.js` (navigācija pabeigta → `reportNavArrived`).
  Serveris bez Nr. 50 → jaunā lietotne nejautā vispār. Izvietošana: vispirms SQL, tad lietotne.
- Preview ar testa projektu (`CZ_PREVIEW_TESTDB`, tools/build-preview.mjs) — ziņojumi un atbildes strādā kā īstajā lietotnē.
- Privātuma politikas teikums — `docs/JURISTAM.md` (juridiskais teksts nav mainīts).
- Testi: run.js „10.12 A4” (2), SQL `tests/ask-after-drive-test.sql` (27), CI `tests/ask-smoke.js`.

## A6 no audita 09.12 — monētu krāpšana (zars `coin-guard`, SQL Nr. 51, 10.12.2026)

- **Problēma:** anonīms konts izveido 10 ziņojumus ik 333 m, otrs konts tos „apstiprina” ar viltotu GPS → 100 monētas dažās
  sekundēs; ziņojumi citiem izskatās apstiprināti.
- **Īpašnieka lēmumi (10.12):** A6 = Nr. 51, B3 → Nr. 52; monētas no 7 dienām veciem kontiem; kontu pāris ≤ 3 reizes 7 dienās;
  jauna konta „JĀ” neskaitās.
- **SQL (`reports-4-coin-guard.sql`, Nr. 51, pēc A4):** „servera žetons” — A4 garāmbraukšanas atzīme (bez tās atbildi nepieņem);
  `report_pass` — arī īsi GPS lēcieni (> 300 m ar > 250 km/h; agrāk tikai > 1 km); monētas par atbildi un autora bonuss — tikai
  kontiem ≥ 7 dienas (`report_account_old`); kontu pāris atbildētājs → autors ≤ 3 reizes 7 dienās (`report_coin_pairs`, 7 d.,
  `cz-report-pairs`); jauna konta „JĀ” saglabājas ar `counted = false` — neskaitās `still_count` / `yes_w`, nepagarina; „NĒ” skaitās.
  `report_confirm` atbildē `no_coins`: `account_too_new` / `pair_limit`. Atcelšana — `rollback/reports-4-coin-guard-rollback.sql`.
- **Lietotne:** paziņojums, kāpēc monētu nav (LV / EN / RU).
- **Juristam (`docs/JURISTAM.md`):** teikums par pāru ierakstu (7 dienas) un monētu nosacījumiem.
- **Testi:** `tests/coin-guard-test.sql` (13: jauns konts, jauns autors, 3 + 1 pāris, tīrīšana, lēciens 340 m, tiesības, konta
  dzēšana), run.js „10.12 A6”. SQL 1576 / 0, JS 348 / 0. Nr. 51 nav palaists nekur.

## V6 no audita 09.12 — kļūdu žurnāls (zars `client-errors-guard`, SQL Nr. 52, 10.12.2026)

- **Problēma:** `client_error` (bez konta) ieraksta ≤ 300 jaunas kļūdas dienā, pēc tam jaunas neieraksta — ar 300 izdomātām
  kļūdām var panākt, ka īstās vairs netiek ierakstītas.
- **SQL (`client-errors-2-guard.sql`, Nr. 52, pēc A6):** 1) caur API tikai ar lietotnes Origin (growlab.cc, www, preview
  ricardsl7.github.io, localhost); 2) kad dienā jau 300, jauna kļūda aizvieto retāko šodienas kļūdu un manto tās skaitu
  (Space-Saving; `n_base`) — bieža īsta kļūda paliek (pārbaudīts: ×50 kļūda paliek pēc 600 viltotām); 3) kopsavilkuma rinda
  „Žurnāls pārpildīts …” (`pinned`) rāda aizvietojumu skaitu. Personas dati netiek glabāti (nav ID, IP, vietas).
- **Administrēšana (`admin.js`):** rāda īsto skaitu (n − n_base), aizvietotajām — „~”.
- **Numurs:** Nr. 52 aiz A6 (tāpat kā A6 — drošības labojums pirms B3); B3 → Nr. 53. Secība: #21 → #25 → V6 → #4.
- **Testi:** `client-errors-guard-test.sql` 9, run.js „10.12 V6”. Nr. 52 nav palaists nekur.
- **Testa projektā palaists 11.12.2026 ~00:05 (ar īpašnieka atļauju):** Nr. 51 (A6) un Nr. 52 (V6), pēc tam `status.sql` —
  VISS KĀRTĪBĀ. Pārbaude: `client_error` no svešas lapas (supabase.com) → `false`, no preview lapas → `true`.
## Jaunais piekrišanas modelis (zars `consent-model`, 05.12.2026) — PR, produkcijā vēl nav

- Jurists apstiprināja dokumentu „jaunais piekrišanas modelis” kopumā (bez atsevišķām atbildēm uz 10 jautājumiem); īpašnieka
  lēmumi: redzētais paziņojums — tikai ierīcē; citu braucēju redzēšana — līgums (b), kā līdz šim; B3 atbildes — **3 mēneši**
  (arī pēc atsaukšanas ne ilgāk); B1 — „Beta: palīgs, nevis juridiska garantija”.
- `auth.js`: `consent: true / false` katrai izmaiņai; logs tikai jaunam lietotājam un pēc `consent: true`; citādi josla. B23 14 dienu
  noteikums noņemts. `consents.js` + iestatījumi „Privātums” (ātruma dalīšana, „Rādīt mani citu kartē”; vēlāk B3, B1).
- Privātuma politika un noteikumi 2026-12-05 (paziņojums, bez jaunas piekrišanas) LV / EN / RU: juridiskie pamati, brīvprātīgās
  funkcijas, B3 un B1 apraksts, jauna izmaiņu kārtība. **Teksti jāapstiprina juristam pirms merge** (saraksts vecais → jaunais).
- **Vienkāršotā UX (05.12.2026 vakarā, īpašnieka uzdevums):** pirmais ekrāns ar „Pēc izvēles” slēdžiem (izslēgti) un vienu pogu
  „Piekrītu un turpināt”; ikdienā bez logiem (ātruma dalīšanas uznirstošais jautājums noņemts); brīvprātīgās funkcijas — kopā ar
  darbību („Piekrītu un …”, `czFeatureUse`), bez „Ne tagad / 30 dienas”; josla tikai būtiskām izmaiņām (`material: true`) un vienu
  reizi; nebūtiskās — tikai dokumentā un „Privātums” → „Kas mainījies”. Politikas §6 un §10, noteikumu §8 un §9 pielāgoti (LV / EN / RU).
  **Merge — tikai pēc jurista apstiprinājuma un īpašnieka preview testa.**
- SQL nav. Testi: run.js 337/337, SQL 1492/1492, karte (pirmais ekrāns ietilpst ekrānā, josla), bezsaiste, E2E 31/31, koda pārbaude 0 kļūdas.

## PR #7 — jurista labojumi (09.12.2026)
Jurists apstiprināja ar labojumiem: (1) precizējumi — paziņojums bez piekrišanas; jauns nolūks / saņēmējs — informēt pirms,
piekrišana, ja funkcija uz tās balstās; noteikumu pasliktinājums — piekrišana vai pārtraukt lietošanu (ekrāns paliek kodā);
(2) B1 / B3 politikā „vēl nedarbojas”; pirms palaišanas — B3 pamats un B1 žurnālu pārbaude (B1 PR laikā); (3) noteikumu
7. punkts par monētām un tēliem; (4) josla — līdz aizvēršanai (tests); (5) redakcionāli labojumi. Pārbaudot tekstu pret kodu,
precizēts: meklēšanā Photon / Nominatim saņem aptuvenu vietu (~1 km), kļūdu ziņojumos — maršruta servera kavējums un tīkla veids,
konts arī ieslēdzot „Rādīt mani citu kartē”, monētām — laika josla un dienu sērija; noteikumu 3. punkts par konta izveidi.
Atklāts jautājums juristam: vai monētu punkts ir būtisks pasliktinājums (tagad — josla). **Merge — pēc īpašnieka testa.**



## K5 no audita 09.12 — sūdzības par lietotājiem privātuma politikā (PR #7, 10.12.2026)

- Privātuma politikas 3. punktā (LV / EN / RU) jauns apakšpunkts „Ziņojumi par problēmu ar citu dalībnieku” (`user_reports`):
  kas tiek glabāts (ziņotājs, par ko, brauciens, 5 iemesli, teksts ≤ 500 zīmes, laiks, statuss), kas redz (ziņotājs un
  nodrošinātājs; tas, par kuru ziņots, neredz), ≤ 10 dienā, pamats — leģitīmās intereses. 8. punktā termiņš: līdz ziņotāja
  konta dzēšanai; dzēšot ziņoto kontu — paliek bez saites. Versija 2026-12-05 (vēl nav publicēta) — ieraksts papildināts.
- Teksts nav jurista apstiprināts — jāiesniedz juristam. Atsevišķs glabāšanas termiņš kodā nav (ieteikums auditā).
- Zars pārbāzēts uz main (A8). Tests run.js „10.12 K5”.

## V7 no audita — atrašanās vieta ārējiem pakalpojumiem (zars `coarse-location`, bāze PR #7, 11.12.2026)

- **Īpašnieka lēmumi (11.12.2026):** noapaļot kodā + precizēt tekstu; ~100 m; teksts — PR #7 versijā 2026-12-05;
  LV teksts apstiprināts (EN / RU tulkoti, `docs/JURISTAM.md`); paziņojums bez jaunas piekrišanas.
- **Kods:** `services.js` `czCoarse` (0,001° režģis) + `CZ_COARSE_PAD_M` = 80 m. „Atrast tuvumā”: Photon un Overpass
  saņem režģa punktu, rādiuss + 80 m; attālumi / kārtošana ierīcē no precīzās vietas. „Vai drīkstu šeit stāvēt?”: Overpass —
  režģa punkts, rādiusi 35 → 115 m un 70 → 150 m, stāvlaukumi `is_in(režģis)` ∪ mala ≤ 80 m; ierīce (`parkOsmPick`)
  atlasa tieši to, ko agrāk deva precīzais vaicājums (lielā riņķa attālums kā Overpass; multipolygon gredzeni).
  Mapillary virzieni — kaste ap režģa punktu (+ 80 m), zīmes tikai no precīzās kastes. Latvijā ielu dati — no lietotnes pašas.
- **Politika (LV / EN / RU, 2. un 10. punkts):** „Atrast tuvumā”, „Vai drīkstu šeit stāvēt?” — ~100 m; kartes apgabals, kad
  karte seko — ap tevi; navigācija — maršruta līnija (pirmie / pēdējie 3 km vai līdz 12 km) barjerām.
- **Testi:** run.js „11.12 V7” — neviena koordināta Photon / Overpass vaicājumos nav precīzāka par 3 zīmēm (7 pilsētas,
  arī antimeridiāns); stāvēšana — 360 punkti Rīgā ar īstiem OSM datiem: tie paši elementi kā precīzajam vaicājumam
  (simulators rēķina attālumus neatkarīgi); multipolygon ar caurumu; politikas teksti = kods.

## V8 no audita — publiska privātuma politika un Cloudflare politikā (zars `public-legal`, bāze PR #32, 11.12.2026)

- **Īpašnieka lēmumi (11.12.2026):** Cloudflare Access „Bypass” tikai juridiskajām lapām tajā pašā adresē; Cloudflare
  soļus dara īpašnieks un TIKAI pēc PR #7 apvienošanas; LV teksts apstiprināts (EN / RU tulkoti); versija 2026-12-05;
  3. UptimeRobot uzraugu izveido īpašnieks pēc Cloudflare soļiem.
- `data/public-paths.json` (8 faili) = Cloudflare Bypass saraksts; `docs/PUBLISKAS-LAPAS.md` — soļi un 3. uzraugs.
- Politika LV / EN / RU 7. punkts (Cloudflare tīkls, Access: e-pasts, vienreizējs kods, IP, laiks, sīkdatne; apstrādātājs;
  leģitīmās intereses) + 10. punkta 2026-12-05 ieraksts. `docs/JURISTAM.md` — V8 (Cloudflare DPA, Access paziņojums, sīkdatne).
- Tests run.js „V8”: juridiskās lapas ielādē tikai sarakstā esošos failus, saites tikai uz lietotni / juridiskajām lapām / e-pastu,
  `legal.css` bez ārējiem failiem, saraksts = Cloudflare soļi, teksti LV / EN / RU.
- Cloudflare nav aiztikts.

## V10 — politikas teksts (zars `shop-tz-text`, bāze PR #33, 14.12.2026)

- Īpašnieks LV tekstu apstiprināja 14.12.2026; EN / RU tulkoti. Versija 2026-12-05: 5. punkts (laika josla — pēc aptuvenās
  vietas ~1 km, maiņa reizi 7 dienās, bez konta vieta netiek saglabāta) + 10. punkta ieraksts. `docs/JURISTAM.md` — V10.
- Kods — PR #35 (Nr. 55). Nr. 55 palaists testa projektā 14.12.2026 (status.sql „VISS KĀRTĪBĀ”); produkcijā — nav.
## Z4 no audita 09.12 — piekrišanas logs mazā ekrānā (PR #7, 15.12.2026)

- Problēma: 375×667 „Pēc izvēles” slēdži nebija redzami bez ritināšanas (krieviski 1 no 3).
- style-gl.css: zemiem ekrāniem (≤ 440 px plats un ≤ 720 px augsts) kompaktāks virsraksts, saraksts, saites un izvēļu rindas;
  izlabota kļūda — `.set-txt b` 16 px pārrakstīja izvēļu nosaukumu mazo izmēru.
- Bultiņa „Ritināt uz leju — vēl izvēles” virs pogām, ja zemāk vēl kas ir (auth.js `cue()`); pieskāriens ritina.
- Teksti nav mainīti — tikai izkārtojums.
- tests/gate-fit.js (CI): LV / EN / RU × 360×640, 375×667, 390×844 ar 3 izvēlēm. Ar lietotnes fontiem (Barlow + Fira, #14 / #39)
  visas izvēles un pogas redzamas bez ritināšanas visos izmēros; bez tiem (šis zars) krieviski 360 / 375 — redzama bultiņa.


## Nestabils tests: kartes dūmu tests — „brīdinājuma ikona netika uzzīmēta” (15.12.2026)

- Kurš: CI darbs „Kartes dūmu tests (MapLibre)”, solis `node tests/map-smoke.js`; pārbaude tests/map-smoke.js ~541. rinda
  (`res.app.alertImg` jāsatur `alert:police`).
- Kad: PR #40 (consent-compact, commit 6557d80), 15.12.2026; darbs 152697308192
  (https://github.com/RicardsL7/cela-zimes/actions/runs/49586745707/job/152697308192). Atkārtoti palaižot to pašu commit — izdevās.
- Kurā solī: lietotnes pārbaudē `alert` → `alerts.add(... type: 'police' ...)` + `refreshAlerts()`, tad līdz 8 s gaida `alert:police`
  attēlu (40 × 200 ms ar `triggerRepaint`), tad `alertImg`.
- Kāda kļūda: `alertImg` = „alert:crossing,alert:traffic-light,alert:rail,alert:roadworks” — `alert:police` nav ielādēts arī pēc 8 s.
  Tajā pašā palaišanā `alertSrc` = „0” (avotā `alerts` nav redzamu punktu), `popup` = true, `markers` = 1, `alertImgAfter` = 2.
- Iepriekš jau vienreiz „labots” ar gaidīšanu līdz 8 s (5d2eb9c) — tātad atkārtojas.
- Vēl NAV noskaidrots: testa problēma (lēna CI mašīna / laiks / skata vieta) vai īsta kļūda lietotnē (policijas ikona dažreiz netiek
  ielādēta). Pagaidām neko nemainām; noskaidrot, kad būs brīdis.

## Privātuma politika un lietošanas noteikumi pārrakstīti — versija 2026-12-17 (zars `legal-2026-12-17`, bāze PR #56, 17.12.2026)

- **Īpašnieka lēmumi:** juristu neizmanto; funkcijas nemainās (V3 kā tagad); lēmumi 1–20 un 2. posma atbildes — `docs/PRIVATUMS.md`.
  LV melnrakstus īpašnieks apstiprināja 17.12.2026 ar labojumiem (drukas kļūdas, atsauces, Supabase pieteikšanās žurnāls
  „īslaicīgi, saskaņā ar Supabase noteikumiem”, vārda vietā „[tiks norādīts]”). EN / RU tulkoti.
- **Pirms publicēšanas jāaizpilda:** pārzinis / sniedzējs („[tiks norādīts]”) un korespondences adrese („[tiks norādīta]”)
  visās 6 lapās — īpašnieks izlems: savs vārds vai SIA. Tests A06 pārbauda, ka vietas ir.
- **Politika (12 punkti):** kopsavilkums, datu saraksts pa funkcijām, Android lietotne, ārējie pakalpojumi (ko katrs saņem),
  glabāšanas termiņu tabula, tiesības (arī konta dzēšana bez lietotnes), izmaiņu vēsture. Neapstiprinātā versija 2026-12-05
  apvienota ar 2026-12-17 (tās vēstures ieraksts noņemts — produkcijā tā nekad nav bijusi).
- **Noteikumi (12 punkti):** vecums (13+, kopbraucieni un maksājumi 18+), telefons braucot, brīdinājumi atkarīgi no valsts,
  monētas un tēli bez naudas vērtības (8. punkts), satura moderēšana, licencēti pārvadātāji.
- **Piekrišana:** noteikumi 2026-12-17 — `consent: true` (esošajiem vienreiz „Piekrītu”); politika 2026-12-17 — paziņojums
  joslā (`material: true`). `CZ_POLICY_CHANGES` 2026-12-05 ieraksti aizstāti ar 2026-12-17; EN / RU tulkojumi.
- Precizēts kodā: vieta citu kartē citiem redzama 2 min, dzēsta ne vēlāk kā pēc 10 min (`presence_nearby` 2 min,
  `cz_cleanup` ik 5 min ierakstiem > 5 min) — teksts atbilst kodam, kods nav mainīts.
- `legal.css` — tabulas (`.legal-table`, horizontāla ritināšana šauros ekrānos). Versijas: legal.css 94, auth.js 168
  (admin 166), i18n-en / i18n-ru 2.
- Testi run.js — teksti pārbauda to pašu saturu jaunajā formulējumā (V7, V8, V10, A06, A11, A15, B07, B08, B12, B14, K5,
  piekrišana). 352/352.

## B3 — brīvprātīga funkcija ar savu piekrišanu (PR #58 + #4, 17.12.2026)

- Īpašnieka lēmums (variants A): B3 pirmajā piekrišanas ekrānā slēdža **nav** (`gate: false`); iestatījumos „Privātums” — ir;
  pirmo reizi atbildot — `czFeatureUse` „Piekrītu un nosūtīt” (kā B1). „Atcelt” — nekas netiek saglabāts, šajā sesijā vairs nejautā.
- `consents.js` (#58): `gate: false`, `czFeatureUse(… cancel)`. `sign-check.js` (#4): atbilde tikai ar piekrišanu; bez consents.js — nejautā.
- Politika LV / EN / RU 8. punkts, termiņu tabula un 2026-12-17 izmaiņu ieraksts — B3 „ar savu piekrišanu” (teksts apstiprināts 17.12.2026);
  B1 — joprojām „vēl nedarbojas”. Versija paliek 2026-12-17 (produkcijā vēl nav bijusi).
- Apvienot vienā dienā: #58 → Nr. 53 → #4.
## K4 no audita 09.12 — B3 migrācija pārlikta uz Nr. 51 (zars `signs-b3`, PR #4, 10.12.2026)

- **Problēma:** B3 (`signs-1-checks.sql`) bija Nr. 49 — tas pats numurs, kas veikalam (`shop-1-daily.sql`, produkcijā kopš 04.12).
  Jaunais `coin_ledger_reason_check` neietvēra `streak` un `refund` — produkcijā migrācija neizdotos (esoši ieraksti) vai,
  ja izdotos, salauztu dienas sēriju un atmaksas.
- **Labojums:** zars pārbāzēts uz `ask-after-drive` (A4, Nr. 50); B3 tagad **Nr. 51** (kā nolemts A4 plānā: „A4 Nr. 50, B3 vēlāk Nr. 51”).
  Priekšnoteikums — Nr. 50 ir palaists. Ierobežojumā visi iemesli: `answer, author_bonus, purchase, merge, admin, streak, refund, sign_check`.
  Atcelšana atjauno veikala sarakstu (ar `streak`, `refund`). `ORDER.txt`, `status.sql` (ģenerēts no jauna), `MIGRATIONS.md`, `run-sql.sh` atjaunoti.
- **Testi:** `sign-checks-test.sql` + K4: pēc Nr. 51 `streak_checkin()` dod bonusu un `streak` ierakstu, `refund` ieraksts tiek pieņemts.
  SQL testi: 1602 / 0.
- **Secība:** PR #4 jāapvieno PĒC PR #21 (A4, Nr. 50). Nr. 51 nav palaists ne testa projektā, ne produkcijā.

## K3 no audita 09.12 — B3: viltus anonīmie konti nevar paslēpt zīmes (zars `signs-b3`, PR #4, 10.12.2026)

- **Problēma:** 3 jauni anonīmi konti ar viltotu GPS varēja paslēpt jebkuru zīmi (arī pāreju, pārbrauktuvi, luksoforu) un
  dabūt monētas; 5 — „✓ kopienas apstiprināta” ātruma zīmei.
- **Serveris (`signs-1-checks.sql`, Nr. 53):** atbildēt drīkst tikai konts ar apstiprinātu e-pastu (`wallet_can_spend`), kas
  izveidots ≥ 7 dienas atpakaļ (`sign_check_min_account_days()`); citādi `need_account` / `account_too_new` un nekas netiek
  ierakstīts. Jauns `p_safety`: drošības zīmei `sign_check_sum.safety` (reiz — uz visiem laikiem); tāda nekad nekļūst `hidden`.
- **Lietotne (`sign-check.js`):** anonīmiem nejautā (Garāžas `can_spend`); `scSafety` — pārejas, pārbrauktuves, luksofori,
  prioritāte (Stop / Dodiet ceļu), bīstamības `warning--*`, bērni / skola, ātrumvaļņi — kartē nepaslēpj pat ar `hidden`.
  Pēc `need_account` / `account_too_new` šajā sesijā vairs nejautā (viens paziņojums).
- **Ātruma zīmes ✓ (`app-osm-gl.js`):** no kopienas — tikai, ja arī OSM ātrums tajā vietā ir tieši tāds pats (avots).
- **Testi:** sign-checks-test.sql 31 (anonīms / neapstiprināts / 2 d. vecs konts; drošības zīme pēc 3 „nav” — `ok`; atzīme
  paliek), run.js „10.12 K3”, map-smoke B3 (anonīmam nejautā, pāreja kartē paliek). SQL 1608 / 0, JS 349 / 0.
- Nr. 51 nav palaists nekur.

## B3 → Nr. 52 (10.12.2026, īpašnieka lēmums pie A6)

- A6 (monētu krāpšana, `reports-4-coin-guard.sql`) ir Nr. 51, lai drošības labojums var iet produkcijā, negaidot B3. B3
  (`signs-1-checks.sql`) tagad **Nr. 52**, priekšnoteikums — Nr. 51; zars `signs-b3` pārbāzēts uz `coin-guard` (PR #25).
  Apvienošanas secība: #21 (A4) → #25 (A6) → #4 (B3).

## B3 → Nr. 53 (10.12.2026, pēc V6)

- V6 (kļūdu žurnāla aizsardzība, `client-errors-2-guard.sql`) ir Nr. 52 — drošības labojums pirms B3 (tāpat kā A6). B3 tagad
  **Nr. 53**, priekšnoteikums Nr. 52; zars `signs-b3` pārbāzēts uz `client-errors-guard` (PR #26). Secība: #21 → #25 → #26 → #4.

## V3 no audita — radaru un policijas brīdinājumi pa valstīm (zars `police-legal`, 11.12.2026)

- **Īpašnieka lēmumi (11.12.2026):** 1) policija tikai LV, LT, SE, NL, LU, CZ, ES, GB, US, CA (ES — pārbaude ik pusgadu);
  2) radari nepārbaudītās valstīs (DK, IS, HU, SI, HR, BG, RO, GR, MT, EE) — kā līdz šim; 3) neskaidrās (NO, BE, IE, PL, PT,
  CY) — ne radari, ne policija; 4) sekundārie avoti radariem pietiek; 5) tabula — juristam (`docs/JURISTAM.md`), ieviešana
  netiek apturēta; 6) migrācija — nākamais brīvais numurs **Nr. 54** (51 — A6, 52 — V6, 53 — B3).
- **Pēc pārbāzēšanas (17.12.2026):** šajā PR tikai servera daļa (Nr. 54, `tools/build-police-regions.mjs`, testi). Dati un
  lietotne jau ir main (PR #48, 16.12.2026).
- **Dati (`data/countries.js`):** (jau main, #48) 22 jaunas valstis ar avotiem; LV — radari un policija `allowed` (CSN 225.2).
  `policeTerritories` (ES: IC), `policeReview` (ES: 2027-06-11).
- **Lietotne (`country.js`, jau main, #48):** policija tikai `allowed` (nezināma valsts / jūra / nepārbaudīta teritorija → nē); radari kā K5.
  Ziņošanas logā un robežu šķērsojot — „ziņojumi par policiju šajā valstī netiek rādīti” (vienreiz sesijā katrai valstij).
- **Serveris (`reports-5-police-legal.sql`, Nr. 54):** `cz_police_rings` (ģenerē `node tools/build-police-regions.mjs`),
  `cz_police_ok`, `report_create` → `police_not_allowed` (arī vecām lietotnes versijām). Atcelšana — rollback fails.
- **Testi:** police-legal-test.sql 19, run.js „V3” (30 vietas), K5 / 5. posms / 3. posms atjaunoti.
- Nr. 54 nav palaists nekur. Apvienošanas secība: #21 → #25 → #26 → #4 → V3.

## V10 no audita — veikala josla tikai no vietas (zars `shop-tz`, bāze PR #31, Nr. 55, 14.12.2026)

- **Īpašnieka lēmums (14.12.2026):** josla no GPS (variants „Josla no GPS”).
- **Problēma:** `shop_get(p_tz)` ticēja ierīces joslai — bez konta katrā pieprasījumā (var redzēt rītdienas piedāvājumu),
  ar kontu pirmajā reizē (`shop_tz_init`: piem. +14 h uz visiem laikiem → pērk agrāk par citiem).
- **Serveris `supabase/shop-2-tz-location.sql` (Nr. 55):** `shop_get(p_tz, p_lat, p_lng)` — josla `cz_tz_at(vieta)`;
  konts — `wallet_tz_note` (pirmā reize uzreiz, maiņa reizi 7 dienās); bez vietas — saglabātā josla (nav → Europe/Riga);
  bez konta — vietas josla vai UTC. `p_tz` netiek lietots, `shop_tz_init` izdzēsts. Rollback fails. Nav palaists nekur.
- **Lietotne:** `shop.js` sūta aptuvenu GPS vietu (~1 km, tikai `state.me`, ne kartes centru); ja serverī vēl nav Nr. 55 (404) —
  vēlreiz bez vietas (kā agrāk). `reports.js` `shopGet(tz, loc)`.
- **Politika:** teksta melnraksts gaida īpašnieka apstiprinājumu (5. punkts — josla pēc aptuvenās vietas).
- **Testi:** `shop-tz-test.sql` 11 (SQL 1761 / 0), run.js „14.12 V10”.

## Z10 no audita 09.12 — traffic_now publiskie dati (15.12.2026)

- Problēma: `traffic_now` (ikviens, arī bez konta) rādīja šūnu (~55 × 30 m, virziens) ar ≥ 2 mērījumiem pēdējās 20 min;
  mērījumos nav lietotāja ID, tāpēc tie var būt no vienas mašīnas → publiski redzams viena cilvēka ātrums vietā un laikā.
- supabase/traffic-3-min-samples.sql (**Nr. 56**, pēc Nr. 55): tikai šūnas ar **≥ 3** mērījumiem; pārējais kā Nr. 9.
  Audita otrs variants („≥ 2 dažādi konti”) prasītu pie mērījuma glabāt konta pazīmi — tas būtu jauns personas datu
  apstrādes veids un politikas maiņa, tāpēc nav izvēlēts. Jauni dati netiek vākti; lietotne un politika nav jāmaina.
- Atcelšana rollback/traffic-3-min-samples-rollback.sql; tests/traffic-k-test.sql (2 / 3 mērījumi, veci neskaitās, virzieni
  atsevišķi, apgabals, tiesības); status.sql atjaunots. Testa projektā (cela-zimes-test) palaists 15.12.2026 ar īpašnieka atļauju (SHA-256 pārbaudīts; pēc tam
  status.sql — VISS KĀRTĪBĀ, max seq 56, traffic_now ≥ 3). Produkcijā — NAV palaists.
- Īpašnieks 15.12: lēmums „≥ 3 mērījumi” apstiprināts, konta pazīmi pie mērījumiem neglabājam.

## K5: ziņojumi par citu dalībnieku — 1 gads pēc izskatīšanas (SQL Nr. 57, 17.12.2026)

- Īpašnieka lēmums (privātuma politikas pārskats, docs/PRIVATUMS.md; „Juristam” 2-B, 1. posma jautājums 1-A): `user_reports`
  glabājas 1 gadu pēc izskatīšanas, nevis līdz ziņotāja konta dzēšanai.
- `supabase/user-reports-2-retention.sql` (Nr. 57): `reviewed_at` (izskatīšanas laiks; jau izskatītiem — palaišanas brīdis),
  `admin_user_report_set` to ieraksta, nakts darbs `cz-user-reports` dzēš izskatītos pirms > 1 gada; neizskatītos nedzēš.
- Testi: `tests/user-reports-retention-test.sql` (7 scenāriji), atcelšana — `supabase/rollback/user-reports-2-retention-rollback.sql`,
  `tools/restore-cron.sql`, `supabase/status.sql` atjaunināti. Produkcijā palaiž īpašnieks (pēc Nr. 50–56).


## Braucieni, 1. daļa: „Pa ceļam” / „Taksis” serverī (SQL Nr. 58, 18.12.2026)

- Īpašnieka lēmumi 18.12.2026 (plāns „Braucieni”): divi veidi, kas nesajaucas; „Taksis” tikai valstīs ar licencētu pārvadātāju
  pārbaudi (pašlaik LV, `data/countries.js` `legal.taxiLicence`); licencēts šoferis „Pa ceļam” režīmā = kopbraucējs (griesti).
- `supabase/rides-22-kind.sql` (Nr. 58): `ride_requests.kind` (`share`/`taxi`, nemaināms), `cz_taxi_rings` / `cz_taxi_ok`
  (dati — `node tools/build-taxi-regions.mjs`), cenas noteikums pēc pieprasījuma veida, `ride_requests_open(…, p_kind)`.
  Vecā lietotne strādā tāpat (bez `p_kind` — visi, jauni pieprasījumi — `share`).
- Testi: `tests/rides-kind-test.sql` (18), `run.js` datu atbilstība; atcelšana — `supabase/rollback/rides-22-kind-rollback.sql`;
  `supabase/status.sql` atjaunināts. Produkcijā — palaists 18.12.2026 19:02 UTC ar īpašnieka atļauju (rezerves kopija #51, pirms un pēc `status.sql` — VISS KĀRTĪBĀ),
  ~1 min pēc lietotnes (#61) publicēšanas; pārbaude: max seq 58, `cz_taxi_ok` Rīga true / Berlīne false, visi pieprasījumi `share`.
- Testa projektā (cela-zimes-test) 18.12.2026 ar īpašnieka atļauju: status (main) — tikai trūkstošais Nr. 57 → Nr. 57 → status — VISS KĀRTĪBĀ
  → Nr. 58 → status (rides-kind) — VISS KĀRTĪBĀ; max seq 58, `cz_taxi_ok` Rīga true / Berlīne false, visi pieprasījumi `share`.

## Braucieni, 2. daļa: lietotne (18.12.2026)

- Poga „Kopā” → „Braucieni” (auto ikona; EN „Rides”, RU „Поездки”), logs un sānu izvēlne — „Braucieni”.
- Katrā cilnē veids: pasažierim „Pa ceļam” / „Taksis”, šoferim „Braucu pa ceļam” / „Strādāju kā taksists”; atceras ierīcē
  (`cz.rides.mode`). „Taksis” — tikai valstīs ar licenču pārbaudi (citur „Nav pieejams šajā valstī”); ikona — dzeltena „TAXI” cepurīte.
- Pieprasījums „Taksis” sūta `kind: 'taxi'`; šofera saraksts — `ride_requests_open(…, p_kind)` (vecam serverim — bez tā, filtrē lietotne).
  Taksista režīms bez apstiprinātas licences — saraksta nav, tikai licences forma. „Pa ceļam” — griesti arī licencētam.
- Kļūdas `taxi_not_available` / `taxi_needs_licence` — saprotami teksti. Pasažiera formā veida maiņa formu nenotīra.
- Labojumi: RU „1 cilvēks” (sēdvietas — pilni teksti), e-pasta paraugs `name@example.com`, admin „Kopā” EN/RU — „Total” / „Итого”.
- Testi: `run.js` (veidi, krātuves, kļūdas, ikona, tulkojumi), E2E — „Taksis” izvēlēts lietotnē; „Pa ceļam” šoferis to neredz.
- Juridiskie teksti un piekrišanas loga „Kopā” — atsevišķi (3. daļa).

## Braucieni, 3. daļa: politika, noteikumi, piekrišanas logs (18.12.2026)

- Īpašnieka apstiprinātie teksti (18.12.2026): privātuma politikā un noteikumos „Kopā” → „Braucieni”, politikas 5. punkta virsraksts
  „Braucieni („Pa ceļam” un „Taksis”)”, noteikumu 5. punktā — divi braucienu veidi; piekrišanas logā „Kopā” → „Braucieni”,
  „(kopbraucienus)” → „(kopbraucienus vai taksi)”. EN/RU tulkoti.
- Noteikumi 2026-12-18 — paziņojums joslā bez jaunas piekrišanas (`consent: false, material: true`) + ieraksts „Izmaiņas”.
  Politika — precizējums (tikai nosaukums, apstrāde nemainās): versija paliek 2026-12-17, ieraksts „Izmaiņas” 2026-12-18.
- Testi: `run.js` (apstiprinātie teksti, versijas, josla), gate-fit / ui-fit — ietilpst.

## Braucieni produkcijā (18.12.2026)

- Apvienots ar main pa vienam pēc zaļa CI: #60 (serveris), #61 (lietotne), #62 (teksti). Nr. 58 produkcijā 19:02 UTC
  (rezerves kopija #51; `status.sql` pirms un pēc — VISS KĀRTĪBĀ). Īpašnieks growlab.cc pārbaudīja — strādā.

## Audits 21.12 Nr. 25 — CI infrastruktūra (zars `ci-infra`, bāze `main`, 22.12.2026)

- Pamatcēlonis: `playwright install --with-deps` palaida `apt-get update` visiem runner avotiem; 16.12 trešās puses avota
  (packages.microsoft.com) paraksts bija nederīgs → krita viss darbs. `tools/ci-browser.sh`: pārlūks no Playwright CDN, trešo pušu apt
  avoti šim darbam nolikti malā, tikai Chromium atkarības no Ubuntu krātuvēm, 3 mēģinājumi.
- Node 20 darbības → pirmās Node 24 versijas (checkout/setup-node/setup-java v5, upload-artifact v6, download-artifact v7, cache v5,
  configure-pages v6, upload-pages-artifact v5 ar `include-hidden-files: true` — `.well-known/assetlinks.json`, deploy-pages v5);
  osm-data `node-version` 20 → 22. Trešo pušu (android-emulator-runner, action-gh-release) — nemainītas.
- Tests: run.js „21.12 audits Nr. 25” (darbplūsmas + skripts ar CZ_DRY; ar veco kodu krīt).

## Audits 21.12 Nr. 28 (ieteikums) — CI kartes darbs sadalīts divos (zars `ci-split`, bāze `ci-infra`, 22.12.2026)

- „Kartes dūmu tests” aizņēma ~16 no 20 min. Tagad paralēli: `map` (karte, bezsaiste, meklēšana, „Atrast tuvumā”, būvētā vietne,
  ~6 min) un `ui` (navigācijas aizkave, serveru kļūmes, Mapillary, braucot slēgts, ainava, teksti/piekrišana mazos ekrānos,
  jautājums pēc brauciena, ~8 min). Testi un gaidīšanas laiki nemainīti; `deploy` gaida arī `ui`.
- Tests: run.js „21.12 audits Nr. 28” (katrs pārlūka tests ir CI, sadalījums, deploy gaida visus darbus).
## Audits 21.12 Nr. 12 — GitHub Pages izvietošana ar atkārtotu mēģinājumu (zars `ci-pages`, 22.12.2026)

- Atradums (1. kārta): `deploy-pages` 16., 17., 18.12 krita „No artifacts named "github-pages"” — vietne netika atjaunināta.
- Pamatcēlonis (žurnāls 18.12): artefakts augšupielādēts veiksmīgi, bet `deploy-pages` uzreiz pēc tam vaicā artefaktu sarakstu, un
  GitHub API vēl rāda tikai 2 (vecos) — saraksts atjaunojas ar nokavēšanos. Labojums tikai `.github/workflows/tests.yml`: pirmais
  mēģinājums `continue-on-error`, ja neizdodas — 30 s gaidīšana un otrs mēģinājums ar to pašu artefaktu (otrs neizdodas →
  darbs sarkans); vides URL no tā, kurš izdevās. GitHub iestatījumi nav mainīti.
- Tests: run.js B11 (ar veco darbplūsmu krīt).
## Audits 21.12 Nr. 31 (ieteikums) — Android: CSP script-src nekad neatslābināt (zars `csp-guard`, bāze `main`, 22.12.2026)

- Android lietotne ielādē dzīvo growlab.cc ar Capacitor tiltu — XSS iegūtu fona GPS. `mobile/README.md` sadaļa „Drošība”, piezīme
  index.html / admin.html CSP komentārā.
- Tests run.js „21.12 audits Nr. 31”: katra vietnes HTML lapa ir A10 CSP pārbaudē; script-src katrā lapā tikai 'self' (+ Turnstile),
  bez unsafe-*/strict-dynamic/*/https:/data:/blob:, bez script-src-elem/attr; Android bezsaistes lapa bez skriptiem; Capacitor —
  https, bez cleartext, allowNavigation tikai Cloudflare Access; patch-android.js bez cleartext/jaukta satura/atkļūdošanas.
## Audits 21.12 Nr. 6 — Igaunija valstu datos (zars `countries-legal`, 22.12.2026)

- Īpašnieka lēmums (22.12.2026): EE radari „allowed”, pārējās nemainīt. `data/countries.js` EE — `speedCameraAlerts: 'allowed'`
  (LS § 73 lg 8 aizliedz tikai detektorus — riigiteataja.ee tiesas nolēmums; ERR 02.08.2026 — brīdinājuma zīmes pirms mobilajām
  kamerām), `policeAlerts: 'unknown'` (V3 policijas saraksts nemainās; serveris un Nr. 54 dati nav jāmaina). TR, RU, BY — nav datos.
- Uzvedība nemainās (EE radari jau rādījās kā nepārbaudītā valstī); tagad ar avotiem. `docs/JURISTAM.md` V3 — rinda par EE.
- Tests: run.js V3 — EE ar avotiem, Tallina radari jā / policija nē; TR, RU, BY nav datos.
## Audits 21.12 Nr. 5 — radari nerādās, kamēr valsts nav zināma (zars `radar-failclosed`, 22.12.2026)

- Atradums (2. kārta, R2-06): `czEnforcementAllowed('camera')` — kamēr robežas (`data/borders.json`, zema prioritāte) nav
  ielādētas vai ielāde neizdevās, valsts nezināma → radari rādījās arī DE, FR, CH u.c.
- `country.js`: pirms robežām radari nerādās; izņēmums — pēdējā zināmā valsts (ierīcē `cz.country.last`: kods + vieta veselos
  grādos, ieraksta `czCountryOnFix`), ja punkts ≤ 2° no tās — tās noteikumi (Latvijā atverot — radari uzreiz). Robežas
  ielādētas, punkts jūrā — kā līdz šim. Policija — kā līdz šim (fail-closed).
- `app-reports-gl.js`: robežas ielādētas → pogas / ikonas pārrēķina; ziņošanas logā, kamēr valsts nav noteikta —
  „Valsts vēl nav noteikta — … pēc mirkļa” (nevis „to nosaka vietējais likums”); EN / RU.
- Tests: run.js „21.12 audits Nr. 5” (ar veco kodu krīt). Politika nav jāmaina: ierīces atmiņa (2. punkts, „uz serveri netiek
  sūtīta”) to jau aptver.
## Audits 21.12 Nr. 9 — Nominatim saņem tikai reģionu (0,1°), ne vietu (zars `nominatim-coarse`, 22.12.2026)

- Atradums (2. kārta, R2-04): `searchNominatim` viewbox centrs bija GPS / kartes centrs ar 0,01° (~1 km) precizitāti; politika
  saka, ka Nominatim saņem tikai ierakstīto tekstu. Labots kodā (politika nav mainīta): centrs 0,1° (~10 km) režģī, viewbox
  ±0,4° × ±0,25°, `bounded=0` — tikai priekšroka tuvākajām vietām, rezultāti nemainās.
- Tests: run.js „21.12 audits Nr. 9” (ar veco kodu krīt).
## Audits 21.12 Nr. 1 — mūsu serverim apgabals režģī, ne precīzs GPS punkts (zars `coarse-bbox`, 22.12.2026)

- Atradums (2. kārta, R2-02): karte seko braucējam, tāpēc `report_list`, `traffic_now` un `radar_list_area` apgabala centrs bija
  tieši GPS punkts (4 zīmes, ~10 m) — arī bez konta. Labots kodā (politika nav mainīta).
- `geo.js` `czGridBox` — malas režģī UZ ĀRU (0,01° ≈ 1 km; apgabals tikai paplašinās, neviens rezultāts nepazūd).
  `reports.js` `reportBBox` (≤ 2,97° × 7,97° + režģis < 3° × 8°), `traffic-gl.js` kartes un maršruta apgabals (≤ 0,57° / 0,56° +
  režģis < 0,6°), `app-gl.js` `radarListAround` — centrs 0,1° (~10 km) režģī. Serveris un SQL nav mainīti.
- Testi: run.js „21.12 audits Nr. 1” (ar veco kodu krīt); pārlūka zonde: `report_list {56.94, 24.09, 56.96, 24.12}`,
  `radar_list_area` centrs 57,0 / 24,1.
## Audits 21.12 Nr. 16 — antimeridiāns: Braucieni un B3 (zars `antimeridian`, 22.12.2026)

- Atradums (abas kārtas, R2-14): `ride_requests_open` (Braucieni) un `sign_check_list` (B3) saņēma apgabalu ar w > e vai ārpus ±180
  → Fidži / Čukotkā pieprasījumi un zīmju statusi otrpus 180° pazuda; maršruta apgabals pāri 180° bija „visa pasaule”.
- `rides.js` `SupabaseRideStore.openRequests` — sadala ar `czBboxSplit`, apvieno bez dublikātiem; `rides-ui.js` `ridesBox` —
  maršrutam `czLngBounds` (īsākais loks, `geo.js`); `sign-check.js` `scLoadList` — divi `sign_check_list` (katrs ≤ servera robežām).
  Serveris nav mainīts.
- Tests: run.js „21.12 audits Nr. 16” (ar veco kodu krīt).
## Audits 21.12 Nr. 17 — atgādinājums lietotāja valodā (zars `notif-i18n`, 22.12.2026)

- Atradums (1. kārta): atgādinājuma paziņojums (Notification) un kalendāra notikums (.ics) bija tikai latviski — EN / RU lietotājam.
- Pamatcēlonis: i18n.js tulko tikai DOM; paziņojums un kalendārs ir ārpus lapas. `park-gl.js` `parkTr` (= `czT`) — `parkFire`
  virsraksts un teksts, `parkCalendar` virsraksts un apraksts. Vārdnīcās teksti jau bija. (B1 zarā papildu atgādinājumu teksti
  iet caur to pašu `parkFire` — apvienojot B1 ar main, tie arī būs tulkoti.)
- Tests: run.js „21.12 audits Nr. 17” (ar veco kodu krīt).
## Audits 21.12 Nr. 14 — 320 px ekrāni (zars `small-320`, 22.12.2026)

- Atradums (abas kārtas, R2-09): 320 px platumā meklēšanas vietturis nogriezts (LV / EN); piekrišanas logā 320×568 neviens no
  3 „Pēc izvēles” slēdžiem nebija redzams bez ritināšanas (bija bultiņa). Testi 320 px vispār nepārbaudīja.
- `layout.js` `czSearchPlaceholder`: ≤ 340 px — īsais vietturis „Kur brauksi?” (EN „Where to?”, RU „Куда едем?”), mainot platumu —
  atjauno. `style-gl.css` (≤ 340 × ≤ 600 px): valodas vienā rindā, blīvāks teksts un atstarpes; teksts un pieskāriena laukumi
  (≥ 40–44 px) nemainās. Lielākos ekrānos nekas nemainās.
- Testi: ui-fit un gate-fit matricā pievienots 320 / 320×568 (LV / EN / RU) — ar veco kodu abi krīt, ar jauno — 3/3 slēdži redzami.
## Audits 21.12 Nr. 32 — bezsaistē tumša karte, paziņojums „rāda saglabāto karti” (zars `offline-map`, bāze `main`, 22.12.2026)

- Pamatcēlonis (atrasts kodā, iPhone nav pārbaudīts): tēma mainās pēc saules (theme.js). Dienā skatīta gaišā karte → sw.js saglabā
  `styles/positron` un flīzes; vakarā bezsaistē lietotne prasa `styles/dark`, tā nav → klasiskā OSM karte, kuras flīzes arī nav
  saglabātas → tumšs ekrāns ar vienu punktu. Paziņojums (pwa.js) to nepārbaudīja.
- `basemap-gl.js`: izvēlētās tēmas stila nav → otras tēmas stils no ierīces (Cache API `cz-tiles-v1`, bez tīkla gaidīšanas) → tikai
  tad klasiskā. `basemapWarm`: ar internetu (un sw.js) ~15 s pēc kartes vienreiz fonā ielādē otras tēmas stilu, ikonas un burtus
  (tās pašas adreses, ko MapLibre). Flīzes abām tēmām kopīgas. `czMapTilesWatch`: bez interneta un bez nevienas pamatkartes flīzes →
  „Nav interneta — karte šai vietai nav saglabāta. Redzama tikai tava atrašanās vieta.” (EN/RU).
- Testi: offline-smoke 6) — īsta MVT flīze; bez tīkla flīzes tikai no sw.js keša (HTTP kešs izslēgts) un karte uzzīmēta; abi stili
  saglabāti; izvēlētā stila nav → otrs vektoru stils; flīžu nav → godīgs paziņojums (ar veco kodu 3 krīt). run.js „21.12 audits Nr. 32”.
- iPhone: pārbaudīt preview — dienā (gaišā) atvērt ar internetu, pagaidīt ~20 s, tad lidmašīnas režīmā vakarā / iestatījumos tumšā.
## Audits 21.12 Nr. 2 — veikals vietu sūta tikai ar kontu un atverot veikalu (zars `shop-loc-account`, 21.12.2026)

- Atradums (2. kārta, R2-01): `shop_get` sūtīja aptuveno vietu (~1 km) arī bez konta un katrā startā, lai gan politikā rakstīts
  „Veikala laika josla (ja ir konts). Atverot veikalu … Bez konta šī vieta netiek sūtīta”. Labots kodā, politika nav mainīta.
- `shop.js`: `shopLoc(open)` — vieta tikai, ja ir konts (`hasSession`) UN `shopLoad({ open: true })` (Garāžas atvēršana, veikala
  taimeris / atkārtojums, kamēr Garāža atvērta). Starts, pusnakts, `visibilitychange`, konta maiņa — bez vietas (serveris: konta
  saglabātā josla, bez konta — UTC). Ja fonā ielāde bez vietas vēl notiek un lietotājs atver veikalu — pēc tam vēlreiz ar vietu.
- Serveris un SQL nav mainīti. Tests: run.js „21.12 audits Nr. 2” (4 gadījumi; ar veco kodu krīt).
- Īpašnieka lēmums A (22.12.2026): bez konta piedāvājums mainās servera dienā (UTC) — taimeris rāda maiņas brīdi telefona laikā,
  „Jauns piedāvājums 02:00 (pēc 1:23:45)” (`shopLocalTime`); telefona pusnaktī — kā agrāk. Serverim netiek sūtīta ne vieta, ne josla.
## Audits 21.12 Nr. 24 — Braucieni: 18+ apstiprinājums (zars `rides-18`, bāze `main`, 22.12.2026)

- Pamatcēlonis: noteikumi (3. p.) prasa 18+ kopbraucieniem un maksājumiem, bet lietotne, pirmo reizi atverot „Braucieni”, uzreiz
  izveidoja (anonīmu) kontu un ielādēja datus — vecums netika apstiprināts nekur.
- `rides-ui.js`: `ridesAdultOk/ridesAdultSave/ridesAdultView` — rūtiņa „Man ir vismaz 18 gadu”, „Turpināt” aktīvs tikai ar atzīmi;
  pirms tam `ridesOpen` neveido kontu un neielādē datus, `ridesEnsureAccount` atsakās, `ridesRender` rāda tikai rūtiņu. Atceras ierīcē
  (`cz.rides.adult`); privātajā režīmā — šai sesijai. EN/RU tulkojumi; 320 px pārbaudīts. Noteikumu teksts nav mainīts.
- Testi: run.js „21.12 audits Nr. 24” (ar veco kodu krīt); e2e `rides-flow.js` — abi cilvēki iziet 18+ soli, konts netiek izveidots pirms tā.
## 22.12.2026 — licences forma zaudēja ierakstīto (zars `rides-lic-draft`, bāze `main`)

- Atrasts, kad CI e2e #86 divreiz krita: „Pievieno licenci” formas lauki tika inicializēti no servera vērtības; fona atjaunošana
  (ridesRender) formu pārzīmēja → ierakstītais pazuda, „Iesniegt” sūtīja tukšu pārvadātāju („Ieraksti pārvadātāja nosaukumu”).
- `rides-ui.js`: melnraksts `rides.licDraft` (kā profila `rides.draft`), notīrīts pēc iesniegšanas un „Atcelt”.
- Testi: e2e — pārzīmē formu starp laukiem un pārbauda vērtības; run.js „22.12: licences forma”.
## Audits 21.12 Nr. 19 — ride-pay atgriešanās adreses pārbaude (zars `pay-return`, 22.12.2026)

- Atradums (2. kārta, R2-13): `APP_URLS.some(a => ret.startsWith(a))` atļāva `http://localhost:@svešs.lv/` (URL host = svešs.lv) —
  Stripe pēc maksājuma / konta pieslēgšanas aizvestu uz svešu lapu.
- `supabase/functions/ride-pay/index.ts` `returnUrlOk`: URL parsēšana; bez lietotājvārda / paroles; https — tieši tā izcelsme un ceļa
  sākums; http — tikai localhost / 127.0.0.1 (izstrāde). Izvietošana — jāizvieto ride-pay (īpašnieks).
- Tests: run.js „21.12 audits Nr. 19” (5 atļautas, 10 aizliegtas adreses).
## Audits 21.12 Nr. 8 — garāmbraukšanas atzīmes ≤ 2 h (SQL Nr. 59, zars `passes-cleanup`, 22.12.2026)

- Atradums (abas kārtas, R2-07): `report_passes` dzēsa tikai nākamais `report_pass` izsaukums vai kaskāde ar ziņojumu
  (derīgums + 2 d.) — mazā lietotāju skaitā atzīme palika līdz ~5 d.; politika (7., 10. punkts) sola 2 stundas.
- `supabase/reports-6-passes-cleanup.sql` (Nr. 59): `cz_cleanup()` (pg_cron ik 5 min) dzēš atzīmes > 2 h; pārējās tīrīšanas
  vārdu pa vārdam kā Nr. 29; palaižot uzreiz notīra vecās. Atcelšana — `rollback/reports-6-passes-cleanup-rollback.sql`.
- Testi: `tests/passes-cleanup-test.sql` (4), `status.sql` pārģenerēts, atcelšanas ķēde. Lietotne nav mainīta.
- Testa projektā — palaists (sk. PR); produkcijā — tikai pēc īpašnieka testa.

## Audits 21.12 Nr. 15 — presence_viewers ≤ 10 min (SQL Nr. 60, zars `viewers-cleanup`, bāze `passes-cleanup`, 22.12.2026)

- Atradums (1. kārta, Zems): slieksnis 10 min + plānotājs ik 5 min → rinda līdz ~15 min; politika (10. punkts) — „Līdz apstājies vai
  10 minūtes”.
- `supabase/presence-3-viewers.sql` (Nr. 60, pēc Nr. 59, jo abi maina `cz_cleanup`): slieksnis 5 min `cz_cleanup` un
  `presence_nearby` → ≤ 10 min; funkcija nemainās (rinda > 2 min tāpat sāk no jauna). Atcelšana — rollback fails.
- Testi: `tests/presence-viewers-test.sql` (2), status.sql pārģenerēts, atcelšanas ķēde 18 faili. Testa projektā — sk. PR.

## Audits 21.12 Nr. 18 — anon izpilde un šofera Stripe konts (SQL Nr. 61, zars `anon-exec`, bāze `viewers-cleanup`, 22.12.2026)

- Atradums (1. un 2. kārta, R2-12): 10 kontiem paredzētām `security definer` funkcijām (RLS palīgi, trigeru funkcijas) bija anon
  izpilde (Supabase noklusējums, drošas, bet pretēji iecerei); `ride_driver_acct` pasažierim tieši caur REST atdeva šofera
  `acct_…`, lai gan ride-pay sola, ka konta ID netiek atdots.
- `supabase/grants-2-anon-exec.sql` (Nr. 61): RLS palīgi — tikai authenticated; trigeru funkcijas — neviens; `ride_driver_acct_srv
  (oid, p_user_id)` — tikai service_role; `ride_driver_acct` — vairs ne anon, ne authenticated. Publiskās funkcijas — kā līdz šim.
- `ride-pay` `driverAcctFor`: šofera konts ar servisa atslēgu caur `ride_driver_acct_srv` (lietotājs — pārbaudītais uid); kamēr
  Nr. 61 nav (404 / PGRST202) — vecajā veidā. Izvietošana: VISPIRMS ride-pay, TAD Nr. 61.
- Testi: `tests/anon-exec-test.sql` (6), run.js F11 / F17 (SRK skaits ≤ 8: +1 šim), status.sql, atcelšanas ķēde 19 faili.
- Neatkarīgs pārskats (aģents): „var apvienot pēc 1. punkta” — izlaboti visi: atcelšana atjauno arī anon izpildi `ride_driver_acct`
  (pārbaudīts: pēc atcelšanas Nr. 60 `status.sql` — VISS KĀRTĪBĀ); aizvērtas VISAS 17 trigeru funkcijas (atcelšana atjauno tieši
  iepriekšējās 17); Stripe kļūdas tekstā klientam `acct_…` aizstāts (`noAcct`). Tests +1 (trigeru funkcijas), run.js (noAcct).

## Audits 21.12 Nr. 22 — veikals bez konta: UTC, koordinātām netic (SQL Nr. 62, zars `shop-anon-utc`, bāze `anon-exec`, 22.12.2026)

- Atradums (2. kārta, R2-15): `shop_get` bez konta noteica joslu pēc atsūtītām koordinātām — ar Kiribati (+14 h) koordinātām bija
  redzams rītdienas piedāvājums (pirkt bez konta nevar).
- `supabase/shop-3-anon-utc.sql` (Nr. 62): koordinātas tikai kontam; bez konta — UTC diena. Saskan ar #65 (bez konta vietu nesūta,
  īpašnieka lēmums A — maiņas laiks telefona laikā). Kontam — kā Nr. 55.
- Tests: `tests/shop-anon-utc-test.sql` (2; ar Nr. 55 krīt). `shop-tz-test.sql` (Nr. 55 uzvedība) — tā vietā, pirms Nr. 62.

## Audits 21.12 Nr. 29 (ieteikums) — kļūdu tīrītājs aizvieto UUID (SQL Nr. 63, zars `errlog-uuid`, bāze `shop-anon-utc`, 22.12.2026)

- `cz_scrub` (serverī, Nr. 63) un `errlog.js` (lietotnē): UUID → „…”, pirms pārējiem aizvietojumiem (citādi garā ciparu virkne
  UUID iekšā tika aizvietota tikai daļēji). Jau saglabātās kļūdas netiek pārrakstītas (30 dienas).
- Testi: `tests/client-errors-uuid-test.sql` (5), run.js „21.12 audits Nr. 29” (ar veco kodu krīt).

## Audits 21.12 Nr. 30 (ieteikums) — braucienu aptuvenā vieta metros (SQL Nr. 64, zars `rides-round`, bāze `errlog-uuid`, 22.12.2026)

- Garums tika noapaļots grādos: šoferu sarakstā 1/60° (Rīgā ≈ 1,0 km, Tromsē ≈ 0,6 km), dzēsta konta brauciena ierakstā 1/100°
  (Tromsē ≈ 0,4 km). `cz_coarse_lng`: solis = 0,01° platuma (~1,1 km) metros pie noapaļotā platuma → visur ~1,1 × 1,1 km.
  `ride_requests_open/coarse`, `ride_profile_erase`. Jau saglabātie ieraksti nemainās. Politikas teksts (~1 km) der bez izmaiņām.
- Tests: `tests/coarse-metres-test.sql` (8; ar Nr. 63 krīt).

## Audits 21.12 Nr. 7 — automātiskā atmaksa (lēmums A, 22.12.2026; SQL Nr. 65, zars `refund-rule`, bāze `rides-round`)

- Agrāk: ride_expire pēc 2 h atcēla braucienu, kurā šoferis nenospieda „Pasažieris iekāpa” → pilna automātiska atmaksa; pasažieris
  pēc brauciena varēja pats atcelt → atmaksa.
- `supabase/rides-24-refund-rule.sql` (Nr. 65): `cancelled_at` / `cancelled_by` (tikai trigeris `ride_cancel_stamp`), ride_expire —
  „system”, `ride_auto_refund_ok` (šoferis jebkurā laikā pirms iekāpšanas vai pasažieris pirms izbraukšanas laika); kandidāti un
  konta dzēšanas `refund_due` pēc tā. ride-pay `autoRefundOk` (service_role; nav funkcijas → neatmaksā automātiski). Secība: SQL, tad ride-pay.
- Lietotne: pasažierim atceļot pēc izbraukšanas laika — brīdinājums; 403 → „automātiskas atmaksas nav” (EN/RU).
- Noteikumu 6. punkts — īpašnieka apstiprinātais teksts (LV), EN/RU tulkojumi; versija 2026-12-22, „Izmaiņas”; paziņojums joslā bez
  jaunas piekrišanas (maksājumi testa režīmā).
- Testi: `tests/refund-rule-test.sql` (20), run.js „21.12 audits Nr. 7”; account-delete-test der arī pēc Nr. 64 (garums metros).
- Neatkarīgā pārbaude (22.12) — izlabots: šoferim „Atmaksāt” arī „Mani braucieni” atceltam, samaksātam braucienam (agrāk poga bija
  tikai aktīvajā sarakstā, kur atcelta brauciena vairs nav); noteikums — pirmā atcelšana pirms izbraukšanas laika (jebkurš, arī konta
  dzēšana panelī) vai šoferis; atceltie pirms Nr. 65 — pēc agrākajiem noteikumiem; laiks clock_timestamp (secība); rides-4-expire /
  rides-15-trip pēc Nr. 65 atkārtoti atsakās (citādi atceltu noteikumu); ride-pay — nevar pārbaudīt → 502 (mēģinās vēlreiz).

## Audits 21.12 Nr. 27 — account_closures ne ilgāk par 90 dienām (lēmums A, 22.12.2026; SQL Nr. 66, zars `closures-retention`, bāze `refund-rule`)

- `account_closures` (šofera Stripe konta ID, ja dzēšot kontu to neizdevās aizvērt) glabājās bez termiņa. `supabase/account-3-closures-retention.sql`
  (Nr. 66): `cz_cleanup` (no presence-3-viewers.sql) dzēš ierakstus, kas vecāki par 90 dienām.
- Privātuma politikas 10. punkts — apstiprinātā rinda (LV), EN/RU; „Izmaiņas” 2026-12-22 (precizējums, bez jaunas piekrišanas; versija
  nemainās); docs/PRIVATUMS.md, AUTH-IESTATIJUMI.md.
- Testi: `tests/closures-retention-test.sql` (5; ar Nr. 65 krīt), run.js „21.12 audits Nr. 27”.

## Audits 21.12 Nr. 7 — šofera konta dzēšana pēc atcelta samaksāta brauciena (īpašnieka lēmums 23.12.2026; SQL Nr. 67, zars `refund-review-block`, bāze `closures-retention`)

- Neatkarīgās pārbaudes 3. punkts: pēc Nr. 65 brauciens, kas atcelts pēc izbraukšanas laika (arī termiņa atcelšana), netiek atmaksāts
  automātiski, bet šoferis varēja uzreiz dzēst kontu (un slēgt Stripe kontu). `supabase/account-4-refund-review.sql` (Nr. 67):
  `account_delete_blockers` — jauns iemesls `refund_review` (tikai šoferim): samaksāts, atcelts, `ride_auto_refund_ok` = false, nav
  atmaksāts — bloķē, kamēr pasažiera ziņojums par braucienu ir „new”, vai (ja neviens nav izskatīts) 30 dienas pēc atcelšanas.
  To pašu pārbaudi izmanto `delete_my_account`, ride-pay `close` un anonīmo kontu tīrīšana. Lietotnē — paskaidrojums ar datumu
  vai „ziņojums tiek izskatīts” un „Mani braucieni” → „Atmaksāt” (LV/EN/RU).
- Testi: `tests/refund-review-test.sql` (30), run.js. Neatkarīgā pārbaude („var apvienot”): iemesli tulkoti katrs atsevišķi; nebloķē, ja pasažieris bija iekāpis vai dzēsis kontu; RU „tu” forma. Testa projektā palaists (status.sql pirms un pēc).
- Noteikumu 4. punkts un politikas 11. punkts — īpašnieks apstiprināja 23.12; ievietots LV, EN/RU tulkojumi; versijas 2026-12-23 (abi),
  „Izmaiņas” ieraksti un josla bez jaunas piekrišanas (CZ_POLICY_CHANGES consent: false, material: true).
- **Noteikumu 4. punkta un politikas 11. punkta teksts — gaida īpašnieka apstiprinājumu** (nav ievietots); PR neapvienot pirms tam.
## Audits 21.12 Nr. 21 — MIGRATIONS.md Nr. 57 un 58 kolonna „Atkārtot” (zars `migrations-doc-2`, 22.12.2026)

- Atradums (2. kārta, R2-11): tabulas rindām 57 un 58 bija 3 šūnas, nevis 4 (trūka „Atkārtot”). Tagad „jā” (abi faili palaižami
  atkārtoti). Tests run.js A09: katrai rindai 4 kolonnas un tik rindu, cik ORDER.txt (ar veco tabulu krīt). Tā pati kļūda bija arī
  jaunajās rindās 59–61 (PR #66, #76, #79) — izlabota tajos zaros.
## Audits 21.12 Nr. 20 — atcelšanas skripti datus nedzēš (zars `rollback-keep-data`, 22.12.2026)

- Atradums (2. kārta, R2-10): `rollback/rides-22-kind-rollback.sql` izmeta `ride_requests.kind` (pazūd, kuri ir „Taksis”; atvērtus
  „Taksis” varētu pieņemt šoferis bez licences), `rollback/user-reports-2-retention-rollback.sql` — `user_reports.reviewed_at`
  (atkārtoti palaižot Nr. 57, termiņš sāktos no jauna) — pretēji MIGRATIONS.md („datus nedzēš”).
- Tagad kolonnas paliek (vecās funkcijas tās neredz); atvērtie „Taksis” pieprasījumi atcelšanā tiek atcelti (statuss, ne dzēšana).
  Pārējās atcelšanās izmestās tabulas ir tehniskas īslaicīgas (report_passes ≤ 2 h, report_coin_pairs, cz_*_rings, cz_counters,
  client_errors pārpildes marķieri) — lietotāju dati tur nav.
- Tests: `tests/rollback-keep-data-test.sql` (3: dati paliek, atvērtais „Taksis” atcelts, atkārtoti palaižot dati nemainās) —
  ar vecajiem skriptiem krīt.

## Audits 21.12 produkcijā (23.12.2026)

- Apvienots ar main pa vienam pēc zaļa CI (plāns „Apvienošanas plāns — audits 21.12 (bez B1)”, īpašnieka atļauja 23.12):
  A — #86, #89, #74; B — #92, #70, #69, #68, #67, #98 (aizstāj #77, kas kļūdaini aizvērts bez izmaiņām), #78, #75, #87, #65,
  #85, #93, #80; C — #66, #76, #79, #83, #90, #91, #94, #95, #97; D — #82, #81.
- SQL 59–67 produkcijā 23.12.2026 (14:43–16:58 UTC), katrs pēc savas rezerves kopijas (#57–#65); `status.sql` pirms un pēc —
  VISS KĀRTĪBĀ; max seq 67; `cz_cleanup` bez kļūdām (report_passes, account_closures). ride-pay izvietots pirms Nr. 61 un pēc Nr. 65
  (kods = main, „Verify JWT” ieslēgts). Īpašnieks growlab.cc pārbaudīja — strādā.
- B1 ķēde (#24 … #96) nav apvienota — gaida īpašnieka B1 testu.
- Zināms: kopš #87 bezsaistes tests (offline-smoke, „page.reload” 30 s) CI reizēm krīt un atkārtoti iziet — jāizpēta.
- Zināms: Android ierīces testā growlab.cc saite novirzās uz Cloudflare Access pieteikšanos — tests krīt, kamēr vietne aiz Access.

## B1 pilottests — AI zīmju nolasīšana, tikai testa vide (01.12.2026, zars `b1-pilot`, NAV apvienots)

- **Īpašnieka lēmumi:** sākam tikai ar Google Cloud — Gemini 3.1 Flash-Lite un Claude Haiku 5.5, abi Vertex AI ES galapunktā
  `eu` (`aiplatform.eu.rep.googleapis.com`); Mistral izlaižam, pievienosim tikai, ja abi neatbildīs prasībām. Testa funkcija
  un skripts — tikai testa vidē; produkcijā nekas netiek izvietots un SQL nav.
- **Testa vide:** atsevišķs bezmaksas Supabase projekts `cela-zimes-test` (izveido īpašnieks; preview izmanto produkcijas
  projektu, abi GitHub repozitoriji ir publiski — tur testa rezultātiem un īpašnieka foto nav vietas).
- **Kas izdarīts:** `supabase/functions/b1-pilot/` (Edge Function: tikai `service_role`, ≤ 8 foto izsaukumā, EXIF noņemts,
  `{"dry": true}` bez AI, rezultāti privātā krātuvē; `prompt.json` — viena instrukcija un JSON shēma abiem modeļiem;
  Claude — `tool_use` ar to pašu shēmu, Gemini — `responseSchema`); `tools/b1-pilot-lib.mjs` + `tools/b1-score.mjs` (lēmums
  ar `parking.js` — tas pats kods, kas lietotnē — un mērījumi); `tools/b1-prepare.js` (foto izgriešana pārlūkā);
  `b1-pilot/` — 31 Wikimedia Commons foto ar licencēm (`SOURCES.md`), pareizās atbildes un 3 laiki (`truth.json`), README.
- **Panoramax:** Rīgā ~1000 publisku bilžu, bet pie 157 pārbaudītajām OSM stāvvietu zīmēm (≤ 25 m) — neviena; pilotā 0.
- **Izmaksas:** pilottests ≈ 0,10–0,15 USD (Google), Supabase testa projekts — 0.
- **Nākamie soļi:** īpašnieks — testa projekts, Google atslēga (Secrets `B1_GOOGLE_SA_JSON`), ~10 foto čatā; Claude — krātuve,
  funkcijas izvietošana testa projektā, foto augšupielāde, palaišana, vērtējums (`b1-pilot/README.md`).
- Testi: `run.js` +5 (B1: foto un licences, lēmums, vērtējums, funkcija, izgriešana). `i18n-extract` izlaiž `b1-pilot`
  (lietotāji tās tekstus neredz).
- **01.12.2026, testa projekts `cela-zimes-test` (imhewfxwxkxfdxxenugz; īpašnieks izveidoja):** krātuve `b1-pilot` (privāta),
  funkcija `b1-pilot` izvietota (Verify JWT izslēgts — piekļuvi pārbauda kods ar servera atslēgu; bez atslēgas → 403, pārbaudīts),
  31 Commons foto augšupielādēti `in/` (caur pagaidu `b1-img` — paneļa CSP neļauj upload.wikimedia.org; pēc tam izdzēsta).
  Pārbaudes režīms: 31 foto, atslēga ir. **Haiku nav** (Google izmēģinājuma konts neatļauj Marketplace modeļus) — tests tikai ar Gemini.
  **Gemini `eu` galapunktā izmēģinājuma kontā lielākoties atbild 403 „Access requires an eligible paid billing account”** (arī ar
  pauzēm un atkārtojumiem); 5 foto izdevās (c00, c04, c05, c07, c10 — visi pareizi). Palaišana apturēta; lēmums par pilnu kontu —
  īpašniekam.
- **01.12.2026, pilottests ar Gemini 3.1 Flash-Lite (`eu`, pilns Google konts, 31 Commons foto):** r1 (instrukcija p1) — 0 nepareizu
  „JĀ”, zīmes 96,6 %, papildzīmes 100 %, „nevar noteikt” 6,5 %, **2 foto ar kļūdainām zīmēm** (c60: tāla „braukt aizliegts” nolasīta
  kā „stāvēt aizliegts”; c81: P ar maksu nosaukta „paid_zone”) → neatbilst. Instrukcija p2 (balts aplis ≠ aizliegums; P ar maksu =
  parking; zīmes aizmugure nav papildzīme) → r2: **0 nepareizu „JĀ”, zīmes 100 %, papildzīmes 100 %, „nevar noteikt” 3,2 % (c11),
  izdomātas 0, p90 1,4 s → atbilst prasībām.** Izmaksas: abas palaišanas ≈ 0,065 USD (149 tūkst. ievades + 15 tūkst. izvades tokenu);
  ~1,1 USD uz 1000 foto. Rezultāti: `b1-pilot/results/r1-gemini.json`, `r2-gemini.json`. **Piesardzība:** p2 uzlabota pēc tiem pašiem
  foto — jāpārbauda ar neredzētiem foto (īpašnieka ~10; Commons maz laika papildzīmju).

## B1 funkcija — zīmes no foto (01.12.2026, zars `b1-feature`, NAV apvienots; tikai PREVIEW + testa projekts)

- **Kas:** stāvēšanas kartītē poga „Nofotografēt zīmes” → telefona kamera → foto pagriež pēc EXIF orientācijas, samazina līdz
  ≤ 1280 px, pārkodē JPEG (EXIF, arī GPS, nepaliek) → `b1-read` (testa projektā) → Gemini 3.1 Flash-Lite (`eu`, instrukcija p2)
  nolasa zīmes → lēmumu pieņem `b1-core.js` ar `parking.js parkVerdict` (foto zīmes = ctx.signs; „tikai ar atļauju / invalīdiem /
  elektroauto” stāvvieta mums = stāvēt aizliegts tajā laikā; maksa un ilgums kā OSM; vietas noteikumi — pārejas, krustojumi — paliek).
  Kartīte: „JĀ līdz … / JĀ, par maksu / NĒ — apstāties aizliegts / NĒ — stāvēt nedrīkst / NEVAR DROŠI NOTEIKT”; nolasītās zīmes
  sarakstā („tavs foto · AI nolasīja”); atgādinājums 15 min pirms, kalendārs un „Te noliku mašīnu” — esošie (park-gl.js); laika
  gaitā atbilde pārrēķinās no tā paša foto nolasījuma. Foto netiek saglabāts ne telefonā, ne serverī.
- **Tikai preview:** poga redzama tikai, ja `window.CZ_PREVIEW` un `window.CZ_B1_URL` (tools/build-preview.mjs; arī CSP
  connect-src testa projektam tikai preview lapās). Produkcijas lietotnē un CSP nekas nemainās; testa projekta adrese nav lietotnes kodā.
- **Pirmajā reizē** — īss paziņojums (Google Gemini ES, foto netiek saglabāts) ar atzīmi „Melnraksts — galīgo tekstu apstiprinās
  jurists”. Juridiskie teksti nav mainīti.
- **Serveris:** `supabase/functions/b1-read` (+ `_shared/b1-gemini.ts`; izvietošanai `deploy.ts` — `node tools/b1-bundle.mjs`):
  tikai Origin `ricardsl7.github.io` (un localhost), JPEG ≤ 1,2 MB bez EXIF; kvotas un aizsardzība — skat. „A7” zemāk
  (`b1-pilot/sql/b1-read-quota.sql`, tikai testa projektam; tests `tests/b1-quota-test.sql`).
- **Testi:** run.js +3 (lēmums = pilottesta lēmums visiem 31 foto × 3 laiki un r2 atbildēm; tikai preview; serveris), SQL +6
  (kvotas), jauns pārlūka tests `tests/b1-smoke.js` (avots un būvētā vietne; CI): kamera → uz serveri aiziet JPEG 1280×960 bez EXIF/GPS,
  kartītes, atgādinājums, „Te noliku mašīnu”, limits, nav CSP pārkāpumu; produkcijā pogas nav.
- **Tulkojumi:** 48 jauni teksti (EN, RU). Piezīme: B3 zara (`signs-b3`) tulkojumi nav šajā zarā — apvienojot jābūvē no abiem.
- **02.12.2026, pogas dizains (variants B, tikai preview):** pilna platuma spilgti dzeltena poga (#ffc61a, teksts #2a1f00 — kontrasts
  ≈ 12:1, 20 px, treknraksts, ≥ 64 px augsta) stāvēšanas loga augšā kā pirmais elements; „Nofotografē zīmi” / pēc foto „Nofotografē
  vēlreiz”; „Jauns” stūrī līdz pirmajai izmantošanai (`cz.b1.used`). LV/EN/RU; šauriem ekrāniem (≤ 360 px) 18 px. b1-smoke pārbauda
  krāsas, izmēru, vietu un „Jauns” pazušanu.

## A7 no audita 09.12 — B1 aizsardzība servera pusē (zars `b1-feature`, 10.12.2026)

- **Problēma:** `b1-read` sargāja tikai Origin (viltojams — svešinieks varēja iztērēt dienas 300) un kvota pie IP
  (`x-forwarded-for[0]`, SHA-256(datums+IP) — IPv4 atgūstama ar pārlasi); privātuma politika (PR #7) saka „pie konta, 1 diena”.
- **Serveris (`b1-read/index.ts`, `deploy.ts`):** 1) tikai pieteicies konts — lietotāja JWT pārbauda Supabase Auth (`/auth/v1/user`),
  citādi 401 `need_account` (anonīms konts der — tā veidošanai ir CAPTCHA); 2) piekrišana serverī — pēdējais `user_consents`
  `parking_photo` ar `accepted = true`, citādi 403 `no_consent`; 3) kvota pie konta: HMAC-SHA256(slepena sāls, Rīgas datums + konta id),
  sāls — `B1_QUOTA_SALT` vai atvasināta no servera atslēgas (jauna atslēga nav vajadzīga); glabā tikai šodienu (vakardienu dzēš).
  IP vairs netiek lietota. Origin paliek kā papildu pārbaude. Pārbaudes — pirms foto lasīšanas / pirms Gemini.
- **SQL (`b1-pilot/sql/b1-read-quota.sql`, tikai testa projektam):** `user_consents` veids `parking_photo`; `b1_consent_ok`;
  `b1_take(p_user, p_key, …)` → `ok` / `no_consent` / `daily_limit`; vecā `b1_take(text, int, int)` dzēsta.
- **Lietotne (`sign-read.js`):** pirms sūtīšanas konta atslēga (vajadzības gadījumā — anonīms konts) un piekrišanas ieraksts serverī
  (`parking_photo`, versija 1 — tas pats id kā consents.js PR #7); `no_consent` → atkal piekrišanas teksts.
- **Politika un kods tagad sakrīt** („pie konta 1 dienu”) — juridiskie teksti NAV mainīti.
- **Vertex AI „zero data retention”** — kodā to nevar ieslēgt: Google Cloud projektā jāpārbauda/jāizslēdz datu kešošana un jāpieprasa
  izņēmums no ļaunprātības uzraudzības žurnāliem; jurista sarakstā (pirms B1 produkcijā).
- **Testa projektā izvietots 10.12.2026 21:2x (ar īpašnieka atļauju):** `b1-read-quota.sql` palaists (jaunā `b1_take` ir, vecā dzēsta,
  `parking_photo` piekrišanas veids ir, `authenticated` nevar izsaukt); jaunais `b1-read` izvietots. Pārbaude no preview lapas:
  bez konta atslēgas → 401 `need_account`, ar viltotu atslēgu → 401 `need_account`.
- **Testi:** b1-quota-test.sql 8 (bez piekrišanas, atsaukta, kvota pie konta, nav konta id, tikai šodiena), run.js B1 serveris
  (JWT, Rīgas diena, HMAC ar sāli, nav IP, secība), b1-smoke (JWT + apikey, piekrišana `parking_photo`, `no_consent` → piekrišana).
  Zars pārbāzēts uz main; i18n lieki atslēgas un B17 skaits salaboti.

## Z13 no audita 09.12 — b1-img (Wikimedia starpnieks) testa projektā (15.12.2026)

- Pārbaudīts testa projektā (cela-zimes-test → Edge Functions, tikai skatīts): izvietotas 2 funkcijas — `b1-pilot` (pirms 14 d.)
  un `b1-read` (pirms 5 d.). **`b1-img` nav** — nekas nav jādzēš. Produkcijā nekas nav skatīts / mainīts.
- Kods `supabase/functions/b1-img` paliek (tikai pilottesta sagatavošanas atkārtošanai); b1-pilot/README.md — pārbaudes norāde.
- `b1-pilot` (pilottesta funkcija) testa projektā **izdzēsta 16.12.2026 (īpašnieks)**. Testa projektā paliek tikai `b1-read`.
  Kods `supabase/functions/b1-pilot` paliek repozitorijā (vajadzības gadījumā izvieto no jauna).
- Ieraksts pārnests no PR #47 (tikai dokumenti) uz B1 zaru (#24) 23.12.2026; #47 aizvērts.

## Z6 (2. daļa) — B1 un piekrišanas kartītes teksti EN / RU (15.12.2026)

- Jauns tests tests/b1-i18n.js (CI): B1 „Nofotografē zīmi” angliski un krieviski — poga, piekrišanas kartīte (b1-notice),
  12 kartītes (JĀ / NĒ / NEVAR DROŠI NOTEIKT, „tikai …”, „izņemot …”, maks. laiks, maksa, evakuācija, nepāra datumi) un 11 kļūdas;
  pārbauda, ka ekrānā nav latviešu teksta (zīmju uzraksti no foto pēdiņās — drīkst).
- Pirms labojuma tests atrada 16 vietas, piem. „Pārliecība: zema — mašīnas virziens nav zināms, …”, „except invalīdiem, iedzīvotājiem”,
  „zīme 5 m aiz tevis”, „Apstāties aizliegts visu diennakti”, „nepāra datumos — tagad ir spēkā”, „· your photo · AI nolasīja”.
  Parastās stāvēšanas kartītes daļa (i18n.js tulkotājs, parking.js) — atsevišķi no main: PR #42 (Z6 1. daļa); šis zars uz tā.
- b1-core.js: JĀ / NĒ virsraksts pēc `v.stop` / `v.paid`, nevis pēc latviešu virsraksta teksta (`/apstāties/`, `/maks/`).
- sign-read.js: servera kļūdām `unavailable`, `ai_failed`, `ai_bad` savs teksts (agrāk „pārbaudi internetu”).
- Latviešu teksti ekrānā nav mainīti (izņemot 2 jaunos kļūdu tekstus). Piekrišanas kartītes (b1-notice) teksts nav mainīts.

## B1: labojumi pēc 21.12 nakts foto testa (7 zīmes Rīgā)

- Īpašnieka tests: nepareizu „JĀ” nav. Labots (īpašnieka saraksts 21.12):
  1) LIDL „P 6–24, apmeklētājiem 1,5 h bez maksas” + „Stāvēt aizliegts ZONA 00–06” pl. 17:36 rādīja „NĒ, atļauts no 24:00”. Cēlonis —
     „tikai klientiem” bija sarakstā „uz mums neattiecas” → stāvvieta 6–24 kļuva par aizliegumu 6–24. Tagad: „JĀ, 90 min bez maksas”,
     brīdinājums „Tikai klientiem”, 00–06 aizliegts. Laika logi — Rīgas laikā neatkarīgi no ierīces laika joslas (tests ar TZ=America/New_York).
  2) Pirms sūtīšanas — gaišuma un asuma pārbaude (`b1Quality`; robežas no 7 foto): „Par tumšu — ieslēdz zibspuldzi vai pieej tuvāk.”
     / „Foto ir izplūdis …”, galvenā poga „Nofotografē vēlreiz”, var arī „Sūtīt tik un tā”.
  3) Ne-ceļa plāksnes (videonovērošana, datu pārzinis, kontakti) netiek rādītas un lietotas.
  4) „ZONA” zīmes: „visā zonā līdz zonas beigu zīmei”, nevis „līdz krustojumam”; foto zīmei vairs nav izdomāta attāluma („5 m aiz tevis”).
  5) „45 min bez maksas, norādot stāvēšanas laiku”: „JĀ, 45 min bez maksas” — „Norādi ierašanās laiku (stāvēšanas disks) · bez maksas
     līdz …, pēc tam par maksu” (bezmaksas laiks nav maksimālais laiks); atgādinājums 15 min pirms.
  6) „Iebraukt aizliegts” blakus — rinda „Iebraukt aizliegts · izņemot …”.
  7) „Iezīmē zīmi” — pēc foto var velkot iezīmēt zīmi (sūta tikai iezīmēto) vai sūtīt visu foto.
  Papildus: LIDL/EuroPark teksts „Periodā 00:00 - 6:00 … aizliegts” → aizliegums 00–06.
- AI instrukcija p3 (`b1-pilot/prompt.json`, `b1-read/deploy.ts`): lauki `zone`, `free_min`, `disc`, veids `no_entry`, ne-ceļa plāksnes
  ignorēt. Lietotne strādā ar p2 un p3. **Testa projektā vēl p2 — p3 izvietošana tikai ar īpašnieka atļauju.**
- Regresija: `tests/fixtures/b1-regression.json` (AI nolasījumi no ekrānšāviņiem + pareizās atbildes; foto repozitorijā NAV — privāti),
  `run.js` (+2), `b1-smoke` (iezīmēšana, tumšs foto, pārfotografēšana), `b1-i18n` (jaunie teksti EN/RU).

## B1: atļaujas, divi atgādinājumi, „Kāpēc tā?” (21.12.2026, īpašnieka plāns un politikas teksti (a)(b) apstiprināti)

- „Man ir atļauja”: Iestatījumi → „Manas atļaujas” (tikai, kur B1 ieslēgts) un poga „Man ir šī atļauja” rezultātā (veids + nosaukums
  no zīmes teksta). Glabājas TIKAI ierīcē (`localStorage` `cz.b1.permits`), netiek sūtītas. Droši sakrīt (`b1PermitMatch`): veids
  (invalīdi, elektroauto, klienti) vai visi nozīmīgie nosaukuma vārdi zīmes tekstā (bez garumzīmēm, ar locījumiem) → „JĀ — tev ir
  atļauja” (oranžs, „pārliecinies, ka atļauja ir derīga un redzama”); nedroši → kā agrāk („NĒ” + „Ja tev ir šīs vietas atļauja …”).
- Atgādinājumi: `reminders` — bezmaksas laika beigas UN aizlieguma / maks. laika sākums (15 min pirms; tuvāk — 5 min); poga
  „Atgādināt 18:51 un 23:45”, kalendārā abi (`parkIcs({ events })`), atgādina pēc kārtas; vecais saglabātās mašīnas formāts der.
- „Kāpēc tā?”: AI instrukcija p4 — `box` katrai zīmei; rezultātā nosūtītais foto ar dzelteno rāmi ap noteicošo zīmi. Foto tikai
  atmiņā (`blob:`), izdzēsts, aizverot kartīti vai uzņemot jaunu; mašīnas ierakstā un ierīces atmiņā nav.
- Privātuma politika (apstiprināts 21.12): ierīces atmiņas tabulā — saglabātās atļaujas; 8. punktā — foto ierīces atmiņā līdz rezultāta
  aizvēršanai (LV/EN/RU; precizējums, versija nemainās).
- Testi: `run.js` (+1, regresijas faila +3 gadījumi ar atļaujām), `b1-smoke` (atgādinājumi, „Kāpēc tā?”, atļauja, foto izdzēsts),
  `b1-i18n` (atļaujas forma EN/RU).

## Audits 21.12 Nr. 3 — B1 atļauju sakritība bez nepareiza „JĀ” (zars `b1-permit-match`, bāze `b1-fixes`, 22.12.2026)

- Atradums (1. kārta, Augsts): `b1PermitMatch` deva drošu „JĀ — tev ir atļauja”, ja VISI atļaujas vārdi bija zīmē (vienā virzienā),
  arī vispārīgi vārdi („Rīga”, „nami”), arī zīmēm „other” („Tikai Rīgas domes transportam”), un klienta atļauja derēja jebkuram
  „tikai klientiem”.
- Pamatcēlonis — nebija identificējoša vārda, abpusējas sakritības un precīzo daļu (skaitļi, zonas burti) salīdzināšanas.
  Tagad (`b1-core.js`): izņēmuma plāksnes (ar izņēmuma vārdu vai nosaukumu pēdiņās) VISI nozīmīgie vārdi ir atļaujā UN visi
  atļaujas vārdi ir zīmē; skaitļi, viena burta zonas, kodi („R1”) — tieši abos virzienos; abās pusēs identificējošs vārds
  (ne Rīga / centrs / nami / klienti / viesi …); juridiskā forma (DzĪB, SIA) nav obligāta; ≤ 5 burtu vārdi — tieši (bez
  locījuma); „other” nekad; klientam — tikai ar veikala nosaukumu, kas tieši ir plāksnē par klientiem. Citādi — „varbūt”.
  `b1PermitSuggest` nepiedāvā atļauju, kas nekad nesakristu. Vecās klienta atļaujas bez veikala — izmestas.
- `sign-read.js`: atļaujas formā klientam jānorāda veikals („Veikals kā uz zīmes”, „piem. LIDL”); LV / EN / RU.
- Neatkarīgs pārskats (aģents): atrada 8 papildu gadījumus (mājas / korpusa numuri, zonas A/B, „Klienta”, „Depo”, pēdiņas,
  ieteikumu poga) — visi izlaboti; 2. pārskats — vēl 5 (divu burtu kodi „RA”, „II”; zona / māja citā plāksnē; tikai kods
  „R1” → „varbūt”; laiks „19-8” izņēmuma plāksnē; ieteikuma nosaukums) — izlaboti, testos.
- Testi: run.js B1 21.12 (+27 gadījumi; „Tikai Rīgas iedzīvotājiem” + „Rīgas iedzīvotāja atļauja” un īsais „Rīdzene” tagad
  „varbūt” — tieši tas, ko audits / pārskats atzina par nedrošu), b1-smoke (klienta forma). Ar veco kodu krīt.

## Audits 21.12 Nr. 4 — B1 piekrišanu dod un atsauc tikai lietotājs (zars `b1-consent`, bāze `b1-permit-match`, 22.12.2026)

- Atradums (2. kārta, R2-03, Augsts): `b1Auth` pirms KATRAS sūtīšanas pats ierakstīja serverī `user_consents parking_photo = true`;
  B1 nebija iestatījumos „Privātums” — atsaukt nevarēja, un servera piekrišanas pārbaude (09.12 A7) neko nesargāja.
- `sign-read.js`: pirmajā reizē — `czFeatureUse` kartīte (mērķis, „Piekrītu un fotografēt”, „Atcelt” — nekas netiek saglabāts /
  sūtīts); `czFeatureRegister({ id: 'parking_photo', gate: false })` — iestatījumos „Privātums” (atsaucot serverī accepted=false);
  `b1Auth` bez ierīces piekrišanas → `need_consent` (nekas netiek sūtīts); serverim nosūta tikai jau dotu lietotāja izvēli (ja
  konts izveidots tikai tagad). Serveris atbild `no_consent` → ierīces piekrišana notīrīta, jautā vēlreiz. Vecais paziņojums
  („Melnraksts”, „Turpināt”, `cz.b1.notice`) — izņemts. Teksts kartītē — pēc apstiprinātā politikas teikuma (b); LV / EN / RU.
- Testi: b1-smoke (nekas netiek ierakstīts pirms „Piekrītu”; slēdzis „Privātums”; atsaukšana → serverī false, nākamais foto —
  kartīte, nekas netiek sūtīts; „Atcelt” → nekas; `b1Auth` → need_consent), b1-i18n (kartīte EN/RU), run.js (statiski).
- Neatkarīgs pārskats (aģents): „var apvienot” + ieteikumi — izlaboti: piekrišana piesaistīta kontam (citam kontam neder — jautā
  vēlreiz, nevis ieraksta „true”); atsaukums, kas nenonāca serverī (bez tīkla / sesijas), tiek nosūtīts, tiklīdz ir sesija
  (`b1ConsentReconcile`, arī pie konta maiņas); `need_consent` nedzēš atsaukumu; piekrišanu pārbauda vēlreiz tieši pirms sūtīšanas;
  versijas salīdzina skaitliski (`consents.js`) un serveris prasa versiju ≥ `b1_consent_min()` (b1-read-quota.sql, testa projektā
  palaists); kartīte mazos ekrānos ritinās; nelietotie `.b1-notice` stili izņemti. Testi: b1-smoke (cits konts, atsaukuma
  sinhronizācija), run.js (versijas 9 < 10), b1-quota-test.sql (+2).

## Audits 21.12 Nr. 10 — B1 foto netiek atstāts atmiņā (zars `b1-forget`, bāze `b1-consent`, 22.12.2026)

- Atradums (1. kārta, Vidējs): `parkCheck` aizstāja `parkCur` bez `b1Forget` — iepriekšējā foto `blob:` palika atmiņā līdz lapas
  aizvēršanai; politika (apstiprinātais teksts (b)): „tiek izdzēsts, aizverot rezultātu”.
- Pamatcēlonis: `parkCur` mainīja vairākās vietās bez kopīga noteikuma. Tagad (`park-gl.js`) to maina TIKAI `parkSetCur`, kas
  atsauc iepriekšējā rezultāta foto: jauna pārbaude (citas vietas) un kartītes aizvēršana (`parkCur = null`). Atrasti un
  izlaboti vēl divi tā paša cēloņa gadījumi: (1) kartīti aizver, kamēr foto vēl tiek nolasīts — agrāk atbilde pēc tam izveidoja
  foto atmiņā slēgtai kartītei; (2) OSM ielādējas vēlāk (otrs `finish`) — agrāk jauns objekts pazaudēja foto atbildi un tās
  nolasīšanu; tagad tā pati pārbaude atjauno to pašu objektu.
- Testi: b1-smoke g) — citas vietas pārbaude atsauc iepriekšējo foto; aizverot nolasīšanas laikā foto netiek izveidots; run.js
  (statiski: `parkCur =` tikai `parkSetCur`). Ar veco kodu krīt.

## Audits 21.12 Nr. 23 — b1-read izmēra robeža arī bez content-length (zars `b1-body-limit`, bāze `b1-forget`, 22.12.2026)

- Pamatcēlonis: robeža balstījās uz `content-length` galveni; bez tās (chunked) `req.json()` nolasīja visu ķermeni atmiņā, garums
  pārbaudīts tikai pēc tam. Tagad `readLimited` (`_shared/b1-gemini.ts`) lasa straumi un pārtrauc pie robežas → 413 `too_large`.
- Tests: run.js „21.12 audits Nr. 23” (6,5 MB straume bez content-length → null, pārtrauc < 20 gabalos; ar veco kodu krīt).

## Audits 21.12 Nr. 26 (ieteikums) — B1 kamera braucot slēgta (zars `b1-drive-lock`, bāze `b1-body-limit`, 22.12.2026)

- `sign-read.js` b1Shoot: pirms katras kameras atvēršanas (arī „Nofotografē vēlreiz” un pēc piekrišanas) `czDriveLockBlock('camera')` —
  braucot ≥ 10 km/h kartīte „Braucot fotografēt nevar.” ar „Esmu pasažieris” (drive-lock.js — virsraksts pēc darbības). EN/RU.
- „Ziņot” braucot — nemainīts, kā V5 lēmumā (pieskārieni strādā).
- Tests: b1-smoke h) drivingNoCamera (kamera neatveras, nekas netiek sūtīts; pasažieris — atveras). Ar veco kodu krīt.

## Audits 21.12 Nr. 11 — B1 kvota ar anonīmiem kontiem (lēmums A, 22.12.2026; zars `b1-quota-anon`, bāze `b1-drive-lock`)

- Problēma: daudzi tikko izveidoti anonīmi konti (katrs ≤ 30) varēja iztērēt kopējo dienas kvotu (300) visiem.
- `b1-pilot/sql/b1-read-quota.sql` `b1_take`: anonīmi konti, jaunāki par 7 dienām, — kopīgs apakšlimits (rinda 'new', trešdaļa no
  kopējā: 300 → 100) → 'new_limit'; konti ar e-pastu / Google vai vecāki — neskaitās. b1-read 429 'new_limit'; lietotnē teksts (LV/EN/RU).
  Politika nemainās. Testa projektā — SQL palaists, b1-read atjaunots.
- Testi: b1-quota-test.sql (+5; ar veco kodu krīt), run.js „21.12 audits Nr. 11”.
