# Ceļa Zīmes

Navigācijas lietotne Latvijai: karte ar ceļa zīmēm, ātruma ierobežojumiem, radariem un brīdinājumiem uz ceļa,
maršruts ar navigāciju, stāvvietas, sastrēgumi un kopbraucieni („Kopā”) ar kartes maksājumiem.

- **Lietotne:** https://growlab.cc (GitHub Pages no šī repozitorija `main` zara; `CNAME`). Vietne tiek izvietota tikai pēc
  zaļiem testiem (B11 — `.github/workflows/tests.yml`, darbs „deploy”).
- **Android testa lietotne:** https://github.com/RicardsL7/cela-zimes/releases/download/android-test/cela-zimes.apk
- **Izmaiņu žurnāls:** [`STATUSS.md`](STATUSS.md) · kopbraucieni: [`RIDES.md`](RIDES.md) ·
  konti un e-pasts: [`AUTH-IESTATIJUMI.md`](AUTH-IESTATIJUMI.md) · datubāze: [`supabase/MIGRATIONS.md`](supabase/MIGRATIONS.md)

## Kā tas uzbūvēts

Statiska lapa (HTML + JavaScript; izvietojot — saspiešana un versijas pēc satura, `tools/build.mjs`, B15) + Supabase (datubāze, konti, servera funkcijas) + Stripe (maksājumi).

| Daļa | Kas |
|---|---|
| Karte | MapLibre GL 6 no `vendor/` (ne CDN; lapa `index.html`; `index-gl.html` — tikai pāradresācija), OpenFreeMap vektoru flīzes |
| Zīmes, ātrumi | OpenStreetMap (Overpass), Mapillary ielu foto (`mly-config.js` — publiskais klienta žetons) |
| Meklēšana, maršruts | Photon / Nominatim, OSRM |
| Konti, kopbraucieni, ziņojumi, sastrēgumi | Supabase: PostgreSQL ar RLS (`supabase/*.sql`), anonīmi konti + e-pasts / Google |
| Maksājumi | Stripe Connect; servera funkcijas `supabase/functions/ride-pay` un `stripe-webhook` |
| Android | `mobile/` — Capacitor apvalks ap growlab.cc ar fona GPS; APK būvē un emulatorā pārbauda GitHub Actions (`android.yml`); parakstīts laidiens (atslēgas pārbaude, atjaunināšanas tests emulatorā — B19), Play, telefona tests ar rezultātu tabulu — [`mobile/README.md`](mobile/README.md) |

Galvenie faili: `app-gl.js` (karte, GPS, navigācija, brīdinājumi), `signs-gl.js` / `signs.js` (zīmes), `nav.js` (maršruts),
`roads-gl.js` (ceļu indekss), `alerts.js` / `reports.js` (brīdinājumi, ziņojumi), `rides.js` / `rides-ui.js` (kopbraucieni),
`auth.js` (konts, piekrišanas), `traffic*.js` (sastrēgumi), `park*.js` / `parking.js` (stāvēšana), `garage.js` / `skins*.js`
(Garāža), `admin.html` (īpašnieka statistika), `terms.html` / `privacy.html`.
`app-gl.js` kopā ar daļām `app-osm-gl.js`, `app-alerts-gl.js`, `app-reports-gl.js`, `app-places-gl.js`, `app-start.js` — sk. „Koda uzbūve (B16)”.

## Kā palaist savā datorā

```
python -m http.server 8000
```
Pārlūkā atver **http://localhost:8000** (atrašanās vietai vajag `localhost` vai `https://`). Ja dators nezina atrašanās
vietu: iestatījumi → **Testa režīms** → noklikšķini uz ceļa kartē. Lai apturētu serveri — `Ctrl + C`.
Kopbraucieni lokāli lieto to pašu Supabase projektu (`rides-config.js`: URL + publiskā atslēga; tukšas vērtības →
demo režīms tikai šajā pārlūkā).

## Datubāze un serveris

- Shēmu maina tikai `supabase/*.sql` faili, ko īpašnieks palaiž Supabase SQL redaktorā **secībā no `supabase/ORDER.txt`**.
  Vai produkcija sakrīt ar repozitoriju — `supabase/status.sql` (tikai lasa). Viss par migrācijām, jaunu projektu un
  rezerves kopijām — [`supabase/MIGRATIONS.md`](supabase/MIGRATIONS.md).
- Vecus datus (privātuma politikas termiņi) ik 5 min dzēš datubāzes plānotājs (`supabase/cleanup-1.sql`, pg_cron);
  vai tas strādā — `admin.html` un GitHub Actions „Uzraudzība” (reizi stundā; ja nestrādā — e-pasts no GitHub).
- Konta dzēšana (`supabase/account-1-delete.sql`, A15): nav iespējama aktīva brauciena, atvērtas maksājuma lapas vai
  nepabeigtas atmaksas laikā; otram brauciena dalībniekam paliek anonīms brauciena ieraksts (datums, cena, maksājums,
  maršruts ~1 km) — sīkāk `supabase/MIGRATIONS.md` un `privacy.html` 9. punkts.
- Citi braucēji kartē (`supabase/presence-2-privacy.sql`, A16): tikai ar slēdzi „Rādīt mani citu kartē” (noklusēti
  izslēgts), ~150 m, pēc ~1 min braukšanas; redz tikai pieteikušies lietotāji, kuri paši brauc ≤ 15 km attālumā.
- Kopbrauciena maksa (`supabase/rides-19-cost-share.sql`, B03): tikai ceļa izdevumu daļa — attālums × 1,3 × 12 c/km,
  vismaz 2 € (datubāze lielāku cenu atsaka). Īsti maksājumi (`PAY_LIVE`) — tikai pēc jurista un grāmatveža apstiprinājuma.
- Servera funkcijas: `ride-pay`; `stripe-webhook` ar izslēgtu JWT pārbaudi (`--no-verify-jwt`). Pēdējā izvietošana —
  08.11.2026 (audits B01). **Zarā `global-audit` `ride-pay` mainīts (K6: maksājums tikai atļautā valstī, valūta no datiem —
  `pay-regions.ts`, ģenerē `node tools/build-pay-regions.mjs`) — NAV izvietots; izvieto īpašnieks / ar viņa atļauju:
  `supabase functions deploy ride-pay`.** Slepenās atslēgas
  (Stripe, `service_role`) — tikai Supabase Secrets, **nekad** šajā repozitorijā vai pārlūkā.

## Drošība pārlūkā (audits A10)

- Katrai lapai ir **CSP** (`<meta http-equiv="Content-Security-Policy">` `<head>` sākumā): JavaScript tikai no pašas lapas
  (bez iekļauta koda un `eval`), tīkla pieprasījumi tikai uz uzskaitītajiem serveriem (`connect-src`), bez rāmjiem un spraudņiem.
  **Jauns serveris** (`fetch`) → jāpievieno `connect-src` visās lapās; `tests/run.js` to pārbauda, kartes tests pārbauda,
  ka CSP pārkāpumu nav.
- **Trešo pušu JavaScript nav**: MapLibre ir mapē `vendor/` — versija un SHA-256 failā `vendor/vendor.lock`. Lai mainītu
  versiju: atjauno `vendor/vendor.lock` (un ceļus `index*.html`, `maplibre-load.js`) → GitHub Actions „Bibliotēkas (vendor)”
  lejupielādē, pārbauda un saglabā failus. Ar roku `vendor/` failus nelabo.
- `guard.js` — lapa svešā rāmī (iframe) netiek rādīta (pretklikšķu viltība).
- **Ko GitHub Pages neļauj:** HTTP galvenes (`Content-Security-Policy` ar `frame-ancestors`, `X-Frame-Options`, CSP
  ziņojumi `report-to`). Meta tags to nespēj. Ja vajag pilnu aizsardzību — vietne aiz Cloudflare (vai cita hostinga), kas
  pievieno galvenes; šī CSP tad pārceļama galvenē bez izmaiņām.

## Pirms izlaiduma: tikai testētājiem (02.12.2026)

- **Cloudflare Access** (Zero Trust, komanda `celazimes`): growlab.cc atveras tikai cilvēkiem grupā „Testētāji” pēc
  e-pasta vienreizējā koda; sesija 30 dienas. `growlab.cc/.well-known/` — bez Access (Android App Links, GitHub sertifikāts).
  Iestata īpašnieks Cloudflare panelī; repozitorijā nav ne atslēgu, ne e-pasta adrešu.
- Access nav datu aizsardzība: Supabase sargā RLS kā līdz šim; GitHub Pages adresi var uzrunāt arī tieši.
- Kods tam: manifests ar `crossorigin="use-credentials"` (citādi Access bloķē manifestu un PWA nevar instalēt);
  Android lietotnē `server.allowNavigation` = `celazimes.cloudflareaccess.com` (pieteikšanās pašā lietotnē).
- **noindex**: `tools/build.mjs` — `CZ_NOINDEX = true` ieliek `<meta name="robots" content="noindex, nofollow">` katrā lapā
  un `robots.txt` bez `Disallow` (lai meklētāji noindex redz). **Izlaidumā:** `CZ_NOINDEX = false`, izvietot, izslēgt Access.
- Testētājiem: vispirms atver growlab.cc un ievadi Access kodu, tad piesakies lietotnē tajā pašā pārlūkā
  (e-pasta saite citā pārlūkā pazaudē `#access_token`).

## Mērogošana un ārējie servisi (A13)

**Ko lietotne dara pati** (`netguard.js` — visi lapas `fetch` pieprasījumi):
- skaita pieprasījumus katram serverim šajā ierīcē (šodien / 7 dienas, kļūdas, 429/503, vidējais laiks) — iestatījumos ar
  `?dev=1` („Tīkla pieprasījumi šajā ierīcē”) vai konsolē `window.czNet.stats()`;
- bezmaksas serveriem ievēro to noteikumus (rinda: Nominatim ≤ 1/s, OSRM ≤ 1/s, Overpass ≤ 2 vienlaikus) un pēc „par daudz”
  vai kļūmes ieturē pauzi (5 s → 10 s → … ≤ 5 min; Overpass pēc 429 — vismaz 30 s), pauzes laikā serveri netraucē;
- Overpass jautā vienam serverim (veselākajam), otram — tikai ja pirmais 4 s neatbild vai kļūdās (agrāk — abiem reizē);
  B05 / V6: overpass-api.de (FOSSGIS, Vācija) un rezerve overpass.private.coffee (Private.coffee, Austrija, serveri Vācijā) —
  abi ES, katram ≤ 2 vienlaicīgi, ≥ 1 s, pēc 429 ≥ 30 s; serveri ārpus ES ar nezināmu valsti netiek lietoti; savs — vēlāk;
- fona cilnē neaptaujā: ziņojumi, sastrēgumi, citi braucēji, laikapstākļi, „Kopā” (bez aktīva brauciena; braucienā vieta
  jāsūta arī fonā). Atgriežoties cilnē — dati atjaunojas uzreiz.
- Jau agrāk: kešatmiņa (OSM šūnas 3 d., meklēšana 1 d., laikapstākļi 10 min), vienādu pieprasījumu apvienošana, meklēšana
  pēc 300 ms pauzes rakstīšanā.

**Aptuvenā slodze uz vienu lietotāju, kam lietotne atvērta** (aprēķināts no koda intervāliem; īstos skaitļus rāda
`window.czNet.stats()` un Supabase → Reports):

| Serviss | Pieprasījumi stundā | No kā atkarīgs |
|---|---|---|
| Supabase (mūsu) | ~280; ar „Palīdzēt citiem” ~580; aktīvā kopbraucienā vadītājam +~1400 | citi braucēji ik 20 s, ziņojumi ik 60 s, sastrēgumi ik 90 s, mērījumi ik 30 s, kopbrauciens ik 5 s |
| Overpass (zīmes, vietas, stāvēšana) | Latvijā ~0 (A4: nakts dati `data/osm-signs`); ārzemēs 0 pazīstamā vietā, līdz ~60 braucot pa jaunām vietām | jaunas ~1 km šūnas ārpus Latvijas (kešs 3 d.; Overpass kļūmē — saglabātie līdz 14 d.) |
| Photon / Nominatim (meklēšana) | dažas | tikai meklējot; Nominatim — tikai ja Photon neatbild |
| OSRM (maršruts) | dažas | maršruts un pārrēķins, nobraucot no tā |
| Open-Meteo | ≤ 6 | ik 10 min vai pēc 15 km |
| OpenFreeMap flīzes | daudz (worker) | kartes pārvietošana; ierobežojumu nav |

**Kur ir robeža** (publisko serveru noteikumi — `STATUSS.md` A13 avoti; lietotāju skaiti — orientējoši):
- **Overpass** (overpass-api.de): lietotnei visu lietotāju kopsummā regulāri ~100 vaicājumi dienā; komerciālai lietošanai —
  savs vai maksas serveris. **Latvijā** (A4, 01.12.2026) zīmju, ātrumu un laika ierobežojumu dati ir iepriekš sagatavoti:
  `data/osm-signs` (GitHub Actions katru nakti no Geofabrik, `tools/build-osm-signs.mjs`; tas pats saturs kā lietotnes
  `buildQuery`). Ārzemēm — Overpass; plašākai lietošanai tur — savs vai maksas serveris.
- **Nominatim**: absolūti ≤ 1 pieprasījums sekundē visai lietotnei, meklēšana rakstīšanas laikā aizliegta — lietojam tikai
  kā rezervi Photon, tikai nospiežot „Meklēt”, ar rindu.
- **Photon** (komoot): „saprātīgā apjomā”, lielu lietošanu ierobežo — virs dažiem simtiem lietotāju — savs Photon.
- **OSRM demo / routing.openstreetmap.de**: bez garantijām, pārmērīgu lietošanu bloķē — virs ~100 aktīvu lietotāju — savs
  OSRM vai maksas maršrutēšana.
- **Supabase**: ~0,08–0,16 pieprasījumi sekundē uz lietotāju → 100 vienlaicīgi ≈ 8–16/s (bezmaksas plāns), 1000 ≈ 80–160/s
  (maksas datora izmērs un retāka „citi braucēji” aptauja), 10 000 — jāpārskata arhitektūra (piem. Realtime).
- **OpenFreeMap**: ierobežojumu nav (tikai bezsaistes lejupielādei); OSM rastra flīzes (izvēle „OSM”) — nav paredzētas
  lietotnēm ar daudz lietotājiem; noklusējums ir OpenFreeMap.

Mērķa lietotāju skaits vēl nav noteikts — kad tas būs, pēc šīs tabulas izvēlas, kuru servisu pirmo pārcelt uz savu/maksas.

### Ārējie servisi: pāreja uz komerciālu lietošanu (B04)

Šobrīd lietotne ir bez maksas, un maksājumi notiek tikai testa režīmā, tāpēc tā lieto bezmaksas publiskos serverus to
noteikumu robežās (`netguard.js`). **Komerciāla tā kļūst, kad ieslēdz īstus maksājumus (`PAY_LIVE`, 10 % komisija)** —
tad vismaz laikapstākļiem jāpāriet uz maksas plānu. Visas adreses ir vienā failā `services.js` (`CZ_SERVICES`); maršrutam
jau ir rezerves serveris (ja OSRM demo neatbild — FOSSGIS). Cenas — 10.11.2026, pirms pirkšanas jāpārbauda.

| Serviss | Tagad | Noteikumi komerciālai lietotnei | Variants, kad vajag | Cena |
|---|---|---|---|---|
| Laikapstākļi | Open-Meteo bezmaksas | Tikai nekomerciāli → **jāmaina pirms `PAY_LIVE`** | Open-Meteo API Standard caur funkciju `weather` | $29/mēn. (1 milj. pieprasījumu) |
| Maršruts | OSRM demo + FOSSGIS rezerve | Atļauts publiskai lietotnei bez maksas sienas, ≤ 1/s, ar atsauci; bez garantijām | GraphHopper Basic vai savs OSRM | €69/mēn. vai serveris |
| Meklēšana | Photon (komoot) + Nominatim | „Saprātīgā apjomā”; Nominatim ≤ 1/s, bez meklēšanas rakstot | Stadia Maps Starter vai savs Photon | $20/mēn. vai serveris |
| Vietas, zīmes | Overpass | Lieliem apjomiem — savs serveris | Savs Overpass (tikai Latvija) | serveris |
| Karte | OpenFreeMap | Atļauts, bez ierobežojuma | — | 0 |

Savs serveris Latvijas datiem (OSRM + Photon + Overpass): Hetzner 8 vCPU / 16 GB ~16–21 €/mēn. + uzturēšana.

**Laikapstākļu ieslēgšana ar atslēgu** (kad pienāk laiks — to dara īpašnieks; kods jau gatavs):
1. open-meteo.com → API Standard → atslēga.
2. Supabase → Edge Functions → Secrets: `OPEN_METEO_KEY` (nekad lapā, JS vai repozitorijā).
3. Izvieto `supabase/functions/weather` ar **Verify JWT izslēgtu** (laikapstākļi vajadzīgi arī bez pieteikšanās).
   Tests: `deno run --allow-env --allow-read tests/weather-fn-test.ts`.
4. `services.js`: `weather: 'https://pkqusuoicxmwcgwsrdqy.supabase.co/functions/v1/weather'` (versija — automātiski, B15).
Bez atslēgas funkcija atbild 503 un uz bezmaksas API neiet (citādi visi lietotāji nāktu no vienas IP).

## Testi

GitHub tos palaiž automātiski katrai izmaiņai (cilne **Actions** → „Testi”). Lokāli:

- **Lietotnes loģika** (Node.js ≥ 22.13, Linux / macOS / Windows): `node tests/run.js`
- **Koda pārbaude** (TypeScript 6/7, `npm install --no-save typescript@6.0.3` vai globāli): `node tools/check-js.mjs` — sk. „Koda uzbūve (B16)”.
- **Datubāze** (vajag lokālu PostgreSQL ≥ 15 un `psql`; **nekad pret Supabase**):
  `PGHOST=localhost PGUSER=postgres PGPASSWORD=… bash tests/run-sql.sh` — uzbūvē visu shēmu no `supabase/*.sql`,
  palaiž drošības scenārijus, pārbauda `supabase/status.sql` un veco failu aizsardzību.
- **Karte un lapu drošības politika** (Playwright + Chromium): `node tests/map-smoke.js . /tmp/karte` — sk. faila sākumu.
- **Bezsaistes režīms** (Playwright + Chromium): `node tests/offline-smoke.js . /tmp/bezsaiste` — sk. faila sākumu.
- **Navigācijas aizkave** (Playwright + Chromium): `node tests/nav-lag.js . /tmp/aizkave --max-mean-m=15` — sintētisks brauciens
  50 un 90 km/h ar novēlotiem GPS punktiem; mēra bultas nobīdi no patiesās vietas un kartītes attāluma kļūdu.
- **E2E — kopbrauciens caur lietotni** (Playwright + Chromium + lokāls PostgreSQL + Supabase Auth un PostgREST programmas):
  `PGHOST=localhost PGUSER=postgres PGPASSWORD=… CZ_E2E_BIN=<mape ar auth, postgrest> node tests/e2e/rides-flow.js` — sk. „Uzvedības testi (B17)”.

## B1 pilottests: AI zīmju nolasīšana (01.12.2026, tikai testa vide)

Mape `b1-pilot/` (sk. tās README): 31 atvērtais foto ar licencēm, pareizās atbildes, Edge Function
`supabase/functions/b1-pilot` (izvieto **tikai** atsevišķā testa projektā `cela-zimes-test`, nekad produkcijā) un vērtējums
`node tools/b1-score.mjs <rezultāti>`. Lēmumu „drīkst / nedrīkst” pieņem `parking.js`, nevis AI. Lietotnē nekas nemainās.

## B1: zīmes no foto (01.12.2026, tikai PREVIEW)

Stāvēšanas kartītē „Nofotografēt zīmes” (`sign-read.js`): foto ≤ 1280 px bez EXIF → `supabase/functions/b1-read` (tikai testa
projektā `cela-zimes-test`) → Gemini 3.1 Flash-Lite ES galapunktā nolasa zīmes → lēmums `b1-core.js` + `parking.js`. Redzams tikai
preview versijā (`window.CZ_B1_URL` no `tools/build-preview.mjs`). Izvietošana testa projektā: `node tools/b1-bundle.mjs` →
`b1-read/deploy.ts` Supabase panelī (Verify JWT izslēgts), SQL `b1-pilot/sql/b1-read-quota.sql`. Tests: `node tests/b1-smoke.js . <prefikss>`.

## Visa pasaule: laika joslas un valstu noteikumi (29.11.2026)

- Laiku vērtē vietējā laika joslā (`vendor/tz-lookup-11.8.0.js`, `czTzAt`, `timesSetZone` — `times.js`), nevis vienmēr Latvijā.
- Stāvēšana: zīmes un OSM — visur; valsts attālumu noteikumi stingri tikai pārbaudītām valstīm (`PK_RULES` — `parking.js`,
  pagaidām Latvija), citur tikai brīdinājums un nekad „droši drīkst”. Jaunu valsti pievieno, ierakstot tās laika joslu
  `PK_RULES` ar pārbaudītiem attālumiem un atsaucēm + testu.

## Maršruta kartīte un tulkojumi (29.11.2026)

- Maršruta kartīti var saraut (rokturis augšā — velc / pieskaries), lai kartē redzētu visus piedāvātos maršrutus.
- Tāpat stāvēšanas paneli („Kur stāvēt pie galamērķa?”) — saraujot karte parāda visas iekrāsotās ielas.
- Meklējot spidometrs un sānu pogas paslēpti; priekšskatījumā spidometra nav.
- Tulkotājs (`i18n.js`) tulko arī saliktus tekstus: „a · b” pa daļām, mainīgo gabalus pēc paraugiem, emocijzīmes / „N × ” priekšā,
  mazo sākuma burtu. Jaunam tekstam joprojām vajag ierakstu `i18n-en.js` / `i18n-ru.js` (to pārbauda `tests/run.js`).

## Navigācija: balta pagrieziena bulta (29.11.2026)

- Kā Waze: no 2. brīdinājuma uz maršruta līnijas balta bulta (35 m pirms → 30 m pēc pagrieziena, ar bultas galu).
  Kods — `turnArrowGeom` (`nav.js`), `setTurnArrow` un slāņi `turn-arrow-*` (`app-gl.js`).

## Garāža: dienas veikals (04.12.2026, zars `item-shop`)

- **Cilnes „Veikals” | „Garāža”** (`shop.js`, `garage.js`). Veikalā 1 izceltais + 5 tēli dienā, vienādi visiem; maiņa lietotāja
  **vietējā pusnaktī** (serveris: `coin_day_in(coin_tz)`; joslu vienreiz no ierīces, tālāk pēc vietas — Nr. 48), taimeris pēc servera
  laika. Pirkt var tikai veikalā; Garāžā — tavi tēli, uzvilkšana, „Šodien veikalā” / „Gaidi veikalā”.
- **Retums datos** (`shop_rarities`): Parasts 150–300, Rets 400–700, Epic 900–1500, Leģendārs 2000+; retākie parādās retāk.
- **Dienas sērija:** +5 par katru dienu pēc kārtas, līdz +50 (`streak_checkin`, lietotne izsauc pati, nekas nav jāspiež); izlaista diena —
  no jauna. Apvienojot kontus, sērijas monētas — tikai no viena (lielākā) konta.
- **Drošība:** viss serverī (RPC, RLS); pirkums ar `request_id` (atkārtojums — tas pats rezultāts), maka rindas bloķēšana (divi klikšķi /
  divas ierīces — viens pirkums); vēsture `coin_ledger`; atsaukšana `admin.html` → „Pirkumi”. Īstas naudas un tirdzniecības nav.
- **Braucot** (≥ 10 km/h) visa Garāža slēgta („Garāža pieejama stāvot”); atveras, kad < 5 km/h vismaz 3 s.
- „Jauns” uz Garāžas pogas, kamēr šīs dienas piedāvājums nav redzēts. Bez interneta — pēdējais piedāvājums, pirkt nevar.
- SQL: `supabase/shop-1-daily.sql` (Nr. 49) + `rollback/`; testi `tests/shop-test.sql`, `tests/shop-buy-parallel.sh`.
## Navigācija: logi pēc laika līdz manevram / objektam (05.12.2026)

- **Pagrieziena logs** (`nav-guide.js` `navBannerUpdate`): ikdienā **nav redzams** (vairs nav „Turpini taisni X km”). Parādās
  `banner.showS` (30) s pirms pagrieziena pēc pašreizējā ātruma, robežās `minM`…`maxM` (150…1000 m; pilsētā ~400 m). Parādījies —
  piesaistās manevram līdz pagriezienam (nemirgo, arī stāvot pie luksofora). Tuvāk — 2. brīdinājums un „Tagad” kā līdz šim.
  Izgaist (`nav-gone`, 0,6 s) `afterTurnM` (25) m pēc pagrieziena. Nākamais pagrieziens < `thenM` (300) m — logā uzreiz „Pēc tam”.
  Sākumā `startFlashS` (5) s un pēc pārrēķināšanas `rerouteFlashS` (4) s virziens īsi redzams. Apakšējā josla — visu laiku.
- **Brīdinājuma logs** (`nav-alerts.js`, `#nextSign`): **tikai** ātruma radari / kameras un dzelzceļa pārbrauktuves (`alerts.types`);
  luksofori, pārejas, ierobežojumi u.c. — tikai kartē. Parādās `alerts.showS` (20) s pirms objekta (250…900 m: pilsētā ~280 m,
  ārpus ~500 m, šosejā ~720 m), tikai uz mana ceļa manā virzienā (maršrutā `routeSignsAhead`, bez — `signsAheadOnRoad`).
  Paliek līdz objektam, izgaist `afterM` (30) m aiz tā; nogriežoties — pazūd uzreiz. Divi tuvāk par `groupM` — tuvākais ar „+1”.
  Radars: attālums, ierobežojums tajā vietā (kameras OSM `maxspeed` → maršruta ātruma zīme pirms tās → OSM ceļš → pašreizējais);
  ātrāk par atļauto (+`overKmh`) — sarkans un viens signāls. Pārbrauktuve: ar / bez barjeras (OSM `crossing:barrier`).
  Vidējā ātruma posmi — OSM `type=enforcement` + `enforcement=average_speed` (from / to / maxspeed), tikai navigācijā.
  K5 — radari tikai, kur atļauts (`alertLegal`). Skaņa (WebAudio): viens maigs signāls parādoties, vēl viens tikai pārsniedzot.
- OSM kameras `direction` grādos → kameras virziens (pretējās joslas radars netiek rādīts); `forward` / `backward` vēl netiek
  izmantots (vajag ceļa virzienu) — tādas kameras rāda abos virzienos.
- Visas robežas — `data/nav-cues.json` (`banner`, `alerts`; jūdzēm — `imperial.banner` / `imperial.alerts`).
- GPS diagnostikas rinda — tikai `window.CZ_PREVIEW === true` (to iestata tikai `tools/build-preview.mjs`); testi pārbauda.
- `tests/nav-lag.js` — simulēts brauciens 50 un 90 km/h: logs pēc laika, pazūd pēc pagrieziena, radara logs pirms / aiz radara.

## Navigācija: pakāpeniski brīdinājumi, bez aizkaves (02.12.2026)

- **Brīdinājumi pa posmiem** (`nav-guide.js`): tālu — „Turpini taisni X km” + „Pēc tam: …”; 1. brīdinājums (sagatavoties);
  2. brīdinājums (bulta uz maršruta, auto-zoom uz krustojumu); „Tagad” (zaļa kartīte). Attālumi — `data/nav-cues.json`
  (pilsēta / ārpus pilsētas / šoseja pēc ātruma ierobežojuma vai ātruma; katram posmam metri **un** sekundes — ņem lielāko;
  jūdžu valstīs — savas vērtības pēdās / jūdzēs). Maināms bez koda; ja failu nevar ielādēt — iebūvētās vērtības.
- **Bez aizkaves:** GPS punkts ar savu laiku (`pos.timestamp`, `maximumAge: 0`) → vieta uz maršruta → paredzēšana pēc ātruma
  (≤ 2,5 s uz priekšu) → plūstoša bulta katrā kadrā (`navGuideFrame`), nevis 0,9 s animācija no vecās vietas.
  Mērījums (`tests/nav-lag.js`): bultas vidējā nobīde 27,6 → 4,3 m (50 km/h), 49,6 → 7,3 m (90 km/h).
- **Teksts = bulta:** abi no viena manevra veida (`navManeuverKind` — `nav.js`); OSRM `continue` + `uturn` → „Apgriezies”
  un U bulta; ja OSRM modifikators neatbilst ceļa ģeometrijai, noteicošā ir ģeometrija.
- **Valodas:** pilni teikumi („Pagriezies pa kreisi: …”), nevis no gabaliem salikti; `tests/run.js` pārbauda, ka visi
  navigācijas un brīdinājumu teksti angliski / krieviski nesatur latviešu vārdus.
- Tuvu pagriezienam (< 200 m) attālums pa 10 m. Pozīcijas bulta 66 px; kamera to tur zem krustojuma.
- **Preview:** kartītes apakšā GPS aizkaves rādītājs (`GPS 0,8 s · +11 m · ±5 m · turnIn`) — produkcijā nav.

## Garāža: lapsai Mythic tērpi (29.11.2026)

- Visiem 8 tēliem tagad ir 12 tērpi: 3 parasti, 3 reti, 2 episki, 4 Mythic (1200 / 1500 / 2000 / 2500; otrā kārta —
  `sets.js` `M2`, lapsai `thunder` un `solar`, SQL Nr. 41–42). Lapsas Mythic — „Deviņastu lapsa” (1200) un
  „Ziemeļblāzma” (1500); zīmē `skins.js` (`SKIN_ART.kitsune`, `SKIN_ART.aurora`, mirdzums `foxAura`), failus ģenerē
  `node tools/skins/build.js`. Datubāzē — `supabase/skins-2-fox-mythic.sql` (Nr. 40).

## Gājēju pārejas un brīdinājums tuvojoties (29.11.2026)

- **Ikona:** dzeltens rombs ar gājēju un zebras svītrām (īpašnieka izvēle — dizains „C”), dienas un nakts krāsās
  (`crossingSvg` failā `alerts.js`). Kartē no tuvinājuma 12; maršruta kopsavilkumā netiek skaitītas.
- **Brīdinājums:** ja pāreja ir ≤ 150 m priekšā (maršrutā vai brīvi braucot pa ceļu), augšējā kartīte rāda
  „Pēc X m · Gājēju pāreja”, un ap pārejas ikonu kartē pulsē zili apļi — tāpat kā ap radariem (kā Waze). Skaņas / balss nav.
- **Vieta:** brīdinājumu režīmā pārejas ņem tikai no OSM; radari — OSM, lietotāju ziņojumi un Mapillary „kamera” plāksnes,
  apvienotas vienā radarā krustojuma vidū, kas brīdina visos virzienos (`camPlace`) (precīzi uz ceļa); Mapillary zīmju vieta no foto var būt nobīdīta.
- **Mazāk trokšņa:** pārejas ar luksoforu nerāda (brīdina luksofors); OSM pārejas, kas nav uz auto ceļa (ietves,
  veloceliņi) — nerāda; ≤ 30 m tuvas pārejas — viena ikona. Mapillary brīdinājuma trijstūris pašā brauktuvē = mācību auto „M” — nerāda;
  dzelzceļa brīdinājuma zīme bez īstas OSM pārbrauktuves ≤ 320 m (piem. autoskolas izkārtne) — nerāda.
- **Faili:** `alerts.js`, `signs-gl.js` (`isNoise`, `_mergeClose`), `signs.js`, `app-gl.js` (`CROSSING_WARN_M`, `setCrossingAhead`), `app-alerts-gl.js` (pulss).
- **Testi:** `run.js` (tips, ikona dienā / naktī), kartes dūmu tests (ikona ielādējas, pulss parādās un pazūd).

## ☰ Izvēlne, iestatījumi un tumšais režīms (29.11.2026)
- **☰ izvēlne** (meklēšanas joslā pa kreisi, `menu.js`): Braukt kopā, Atrast tuvumā, Stāvēšana, Ziņot, Garāža (spiež tās pašas
  pogas kā kartē), tumšā režīma ātrā maiņa, Iestatījumi, Par lietotni, Palīdzība (e-pasts). Aizveras ar ×, Esc, pieskārienu ārpus,
  vilkšanu pa kreisi.
- **Iestatījumi pa sadaļām:** Vispārīgi · Kartes attēlojums · Brīdinājumi un ātrums · Sastrēgumi un braucēji · Konts · Par lietotni.
  Jauns iestatījums — vienā no `<div class="set-page">` `index.html`; elementu `id` nemainās (app-gl.js tos atrod kā agrāk).
- **Tumšais režīms** (`theme.js`, ielādējas `<head>` pirms CSS): *Pēc saules* (noklusējums — saulriets / saullēkts tavā vietā,
  ~10 km precizitāte, bez vietas — Rīga; pārslēdzas pats), *Gaišs*, *Tumšs*, *Kā telefonā*. Mainās visa lietotne
  (`<html data-theme>`; CSS — `:root[data-theme="dark"]`) un kartes stils. Jaunas tumšās krāsas CSS: `:root[data-theme="dark"] .x { … }`,
  nevis `@media (prefers-color-scheme: dark)` (tests to pārbauda).
- **Kartes skats:** 3D / Auto (braucot 3D) / 2D, „Ziemeļi vienmēr augšā”, „Automātiska tālummaiņa” — `followCamera` (`czCamPrefs()`).

## Braucienu cena: tarifs licencētiem pārvadātājiem (29.11.2026)
- **Divi režīmi.** Licencēts pārvadātājs (īpašnieks apstiprinājis) — cenu aprēķina datubāze pēc tarifa:
  **iekāpšana + km × likme + minūtes × likme**, ne mazāk par mazāko cenu (sākumā 1,00 € + 0,50 €/km + 0,15 €/min, min. 2,50 €).
  Šoferis cenu neievada un mainīt nevar; pasažieris redz cenu un sadalījumu pirms pieņemšanas; pēc tam tā nemainās.
  Šoferis bez licences — kopbrauciens, tikai ceļa izdevumu daļa (B03, ~12 c/km), kā līdz šim.
- **Attālums un laiks:** pasažiera lietotne pieprasījumam pievieno maršrutu (OSRM km un laiks); datubāze atmet neticamu.
  Bez maršruta — taisnā līnija × 1,3 un 2 min/km pirmos 10 km, tālāk 1 min/km.
- **Licence:** šoferis „Kopā” → „Es braucu” → „🪪 Pievieno licenci” (pārvadātājs, ATD atļaujas Nr., auto numurs) →
  īpašnieks **admin.html → „Šoferi”** pārbauda ATD / CSDD sarakstos un apstiprina vai atsaka (ar piezīmi). Mainīti dati →
  atkal jāpārbauda. Par pārvadātāju bez licences platformai draud sods (Autopārvadājumu likums, 57.¹ p.) — neapstiprini nepārbaudot.
- **Tarifa maiņa:** Supabase SQL — `update public.fare_tariffs set per_km_cents = 55, updated_at = now() where id = 'default';`
  (jau nosūtītie piedāvājumi saglabā savu cenu). Formula tā pati `rides.js` (`rideTariffQuote`) — tests to salīdzina.
- **Pirms īstiem maksājumiem ar pārvadātājiem** (jurists, B03): platformas pienākumi pret ATD / VID (reģistrācija, datu
  nodošana par braucieniem), čeki pasažierim, nodokļi. Līdz tam maksājumi — testa režīmā.

## Tabulu tiesības (B24)
- Lietotne (`anon` — bez konta, `authenticated` — ar kontu) tabulām tieši drīkst tikai to, ko tā tiešām dara —
  saraksts `supabase/grants-1-tables.sql`. Viss pārējais — tikai caur funkcijām. TRUNCATE nevienam.
- **Jaunai tabulai** lietotnes tiesību automātiski nav. Ja lietotne to lieto tieši (REST), migrācijā:
  `grant select, insert on public.X to authenticated;` + ieraksts `tests/grants-test.sql` (`want`). Tests `run.js` (B24)
  atrod katru tiešo izsaukumu `rides.js`, `auth.js`, `traffic-gl.js`, `ride-pay` un pārbauda, ka tiesības ir.
- Ja lietotnē parādās „permission denied for table …” — trūkst tieši vienas tiesības; NEdod „grant all”.

## Piekrišanas modelis un politikas izmaiņas (05.12.2026; jurists apstiprināja 09.12.2026 ar labojumiem)
- **Pirmajā atvēršanā — viens ekrāns:** valoda, īss teksts, „Pēc izvēles” slēdži brīvprātīgajām funkcijām (noklusēti izslēgti)
  un viena poga **„Piekrītu un turpināt”**. Atzīmētās funkcijas ieslēdzas tikai pēc pogas (`czGateFeaturesApply`).
- **Ikdienā — nekādu logu un joslu.** Ātruma dalīšanas uznirstošais jautājums (navigācijā / braucot) ir noņemts.
- **Privātuma izmaiņa, kas precizē esošo apstrādi** (`consent: false, material: true`, lapā „(paziņojums, bez jaunas piekrišanas)”):
  nebloķējoša josla „Kas mainījies” **bez jaunas piekrišanas, redzama, līdz lietotājs to aizver** („Sapratu” vai ×); tikai tad
  `cz.policy.seen` (ierīcē). Virsraksts pēc dokumentiem (politika / noteikumi / abi).
- **Redakcionāls labojums** (`material: false`, „(precizējums, bez jaunas piekrišanas)”) — nekas netiek rādīts.
- **Jauns, nesavietojams nolūks vai jauns datu saņēmējs** — informē PIRMS apstrādes (josla; funkcija sāk darboties pēc tam);
  ja funkcija balstās uz piekrišanu — piekrišana no jauna (funkcijas versija → „Piekrītu un …” / slēdzis).
- **Noteikumu izmaiņa, kas būtiski pasliktina tiesības / pienākumus** (`consent: true`) — piekrišanas ekrāns nākamajā atvēršanā:
  skaidra piekrišana vai „Nepiekrītu” (pārtraukt lietošanu; teksts par konta dzēšanu — `.declined-again`). Mehānisms paliek.
- **Brīvprātīgās funkcijas**: pirmajā ekrānā, iestatījumos „Privātums” vai kopā ar darbību `czFeatureUse(...)` („Piekrītu un …”).
  Nav „Ne tagad / 30 dienas”. Atsaukšana — „Privātums”. „Privātums” → „Kas mainījies” — jaunākās 8 izmaiņas.
- B1 un B3 politikā aprakstīti ar norādi „vēl nedarbojas — tiks aktivizēta vēlāk”. Pirms palaišanas jurists vēlreiz pārbauda
  B3 juridisko pamatu un to, ka B1 neatstāj pagaidu failus / žurnālus (arī Supabase Edge Function un Google Vertex) — B1 PR laikā.
- Noteikumu 7. punkts — monētas un Garāžas tēli (bez naudas vērtības; kļūdaini / krāpnieciski iegūtus var koriģēt vai atsaukt).
- `tests/run.js` pārbauda: izmaiņu saraksti = lapu ieraksti; josla līdz aizvēršanai; pirmā ekrāna slēdži izslēgti; punkti 1–10
  visās valodās; monētu punkts, B1 / B3 „vēl nedarbojas” LV / EN / RU.

## Maksājumu funkcijas CORS (B22)
- `ride-pay` pieņem pārlūka pieprasījumus tikai no lietotnes adresēm: `https://growlab.cc`, `https://www.growlab.cc`,
  `https://ricardsl7.github.io`, Capacitor (`https://localhost`, `capacitor://localhost`) un `http://localhost` /
  `127.0.0.1` izstrādei. Agrāk — no jebkuras vietnes (`*`). Svešai vietnei priekšpārbaude un pieprasījums → 403, funkcija
  neko nelasa. Android lietotne atver `https://growlab.cc`, tāpēc tai nekas nemainās. Pieprasījumus bez `Origin`
  (serveris) sargā lietotāja pieteikšanās kā līdz šim. `weather` jau bija tāpat; `stripe-webhook` CORS nevajag (to sauc Stripe).
- Jauna lietotnes adrese (piem. cits domēns) → jāpievieno `ORIGINS` (`supabase/functions/ride-pay/index.ts` un
  `weather/index.ts`) un jāizvieto funkcijas. Testi (`tests/run.js`, B22) palaiž visu `ride-pay` ar dažādām adresēm.

## Pieskāriena laukumi (B21)
- Katrai pogai, saitei un ievades laukam lietotnē — vismaz **24 × 24 px** (WCAG 2.2, 2.5.8); svarīgākās pogas — 44 px.
  Izņēmums (WCAG to atļauj): saite teikuma vidū. Mazam tekstam laukumu palielina ar `padding` un negatīvu `margin`
  (izskats nemainās): „Kā ieslēgt?” statusa joslā, kartes atsauču saites.
- Kartes dūmu tests mēra visus redzamos laukumus galvenajā skatā, kartes atsaucēs, iestatījumos un bez atrašanās vietas
  atļaujas (statusa josla, ziņošanas logs) — mazāks par 24 × 24 → CI sarkans.

## Visā pasaulē (globālais audits, zars `global-audit`)

- **Valsts pēc vietas, bezsaistē:** `country.js` (`czCountryAt`, `czCountryRules`, `czNearSide`, notikums `cz-country`) ar
  `data/borders.json` (country-coder, ISC; `tools/build-borders.mjs`). Valstu noteikumi — **dati**, ne kods: `data/countries.js`
  (`status` verified / partial / unknown, avoti ar saitēm un pārbaudes datumu). Jauna valsts = ieraksts + tests, bez koda izmaiņām.
- **Mērvienības un ģeometrija:** `units.js` (iekšēji SI / km/h, rāda vietējā vienībā), `geo.js` (`czBboxSplit` antimeridiānam,
  `czHaversine`). Laika josla — `times.js` (`czTzAt`, tz-lookup CC0).
- **Serveris (Nr. 43, `supabase/global-1-anywhere.sql`):** ziņojumi, radari, braucēju punkti jebkur; `radar_list_area` (≤ 3° × 8°);
  limiti — sk. `supabase/MIGRATIONS.md` → „Visā pasaulē — Nr. 43” (tur arī rezerves kopija pirms palaišanas un atcelšana).
- **Radaru / policijas brīdinājumu likumība (K5):** `legal.speedCameraAlerts` / `legal.policeAlerts` valstu datos (`restricted` /
  `forbidden` → izslēgts); `czEnforcementAllowed` (country.js), `alertLegal` (alerts.js) — zīmes, ziņojumi, ziņošana, dalīšanās.
- **Maksas braucieni (K6):** tikai valstīs ar `status: 'verified'` un `legal.ridePayments` (`ridePaymentsAt`, `rideFreeOnlyText` —
  rides.js); citur „Braukt kopā” ir bezmaksas kopbrauciens. Jauna valsts ar maksājumiem = datu ieraksts pēc juridiskas pārbaudes.
- **Audits, plāns un statuss:** `docs/GLOBAL-AUDIT.md`.

### Kopienas zīmju pārbaude (B3, 01.12.2026 — SQL Nr. 53, vēl nav produkcijā)

Tikai ar stāvošu mašīnu: stāvot ≥ 10 s lietotne var vienreiz pajautāt par tuvāko zīmi (≤ 50 m) — „Pareiza / Nepareiza /
Nav zīmes”. Serveris (`supabase/signs-1-checks.sql`) pārbauda to pašu (stāv, attālums, GPS, limiti); monētas — tikai, kad vēl
vismaz 2 cilvēki atbild tāpat. Zīmes, kuras kopiena atzīmējusi kā „nav / nepareiza”, kartē netiek zīmētas (nekas netiek
dzēsts); kopienas apstiprinātai ātruma zīmei — ✓ (B4), ja arī OSM ātrums tajā vietā ir tāds pats. Atsevišķas atbildes glabā 12 mēnešus.
K3 (audits 09.12): jautā un atbildes pieņem tikai no kontiem ar apstiprinātu e-pastu, kas vecāki par 7 dienām (anonīmiem —
nejautā); drošības zīmes (pārejas, pārbrauktuves, luksofori, „Stop” / „Dodiet ceļu”, bīstamības, bērni, ātrumvaļņi) kopiena
nevar paslēpt.

### PREVIEW / TESTS versija (30.11.2026)

Preview ir tā pati lietotne citā adresē (`https://ricardsl7.github.io/cela-zimes-preview/`, repozitorija `gh-pages` zars), kas
izmanto **produkcijas datubāzi**. Būvē: `git archive <commit> | tar -x -C <mape>`, `node tools/build.mjs <mape> --minify`,
`node tools/build-preview.mjs <mape> <commit>`. Preview:
- lapas augšā sarkans uzraksts „PREVIEW / TESTS · <commit>”, nosaukums „PREVIEW · Ceļa Zīmes”, manifestā cits nosaukums un id;
- ziņojumi dzīvo ≤ 2 min; atbildes uz citu ziņojumiem, radaru dalīšanās, „nav radara” un sava vieta citu kartē serverim
  **netiek sūtītas** (`czIsPreview` — reports.js, `window.CZ_PREVIEW` — app-gl.js);
- katrā lapā `<meta name="robots" content="noindex, nofollow">` (robots.txt apakšmapē meklētāji nelasa); CNAME nav (preview nav growlab.cc).
- **Kopbraucienu pieprasījumi un konti ir īsti** (tā pati datubāze) — tos testē apzināti un pēc tam atceļ.
- `ride-pay` atļauj atgriešanos uz preview adresi (`APP_URLS`). Turnstile — preview domēnam jābūt atļauto sarakstā.

## Valodas (B20)
- **Latviešu (pamata), angļu, krievu.** Pirmajā atvēršanā — valodas pogas pašā noteikumu piekrišanas logā (A2, viens logs;
  iepriekš atzīmēta pārlūka valoda; cita valoda → lapa pārlādējas tajā valodā; „Piekrītu” saglabā arī atzīmēto valodu).
  Atsevišķais valodas logs atveras tikai, ja piekrišana jau ir, bet valoda nav izvēlēta; vēlāk — Iestatījumi → Valoda; saite ar `?lang=en` / `?lang=ru`. Citām valodām — „Cita valoda”:
  lietotne angliski, un pārlūka tulkotājs (Chrome, Safari) to pārtulko no angļu valodas.
- **Kā strādā:** kods raksta latviski kā līdz šim. `i18n.js` (pirmais `<head>`) ielādē vārdnīcu `i18n-en.js` / `i18n-ru.js`
  („latviešu teksts” → tulkojums; `{*}` — mainīgais) un tulko lapā redzamo tekstu un atribūtus, arī visu, ko kods pievieno
  vēlāk. Netulko elementus ar `data-noi18n`. Nav tulkojuma → paliek latviski (nekas nesalūst). Valodu kods var uzzināt ar
  `czLang()`, skaitļu formātam `czLocale()`, tekstam ārpus lapas `czT('…')`.
- **Jauns teksts kodā** → `node tools/i18n-extract.mjs --missing` parāda, kam vajag tulkojumu; pievieno to abās vārdnīcās
  (vai `i18n-skip.json`, ja lietotājs to neredz — CSS klases, kodi). `tests/run.js` to pārbauda (CI sarkans, ja aizmirsts);
  kartes dūmu tests atver lietotni krieviski un pārbauda, ka iestatījumos, „Kopā” un „Garāžā” nav latviešu teksta.
- **Privātuma politika un noteikumi:** `privacy-en.html`, `privacy-ru.html`, `terms-en.html`, `terms-ru.html` — tulkojumi
  informācijai, **noteicošā ir latviešu versija**. Mainot latviešu tekstu (un versiju) — jāatjauno arī tulkojumi (tests
  pārbauda, ka versija sakrīt). Pirms īstas lietošanas tulkojumus vērts parādīt juristam.
- Netulkots: admin lapa (tikai īpašniekam), Supabase e-pasta vēstules (pieslēgšanās saite — Supabase panelī), Android
  lietotnes bezsaistes lapa. Burts Barlow nesatur kirilicu — krievu tekstam pārlūks lieto sistēmas burtu.

## Kartes maksājumu pārbaude (B18)
- **Stripe testa režīmā no sākuma līdz beigām** — soļi, gaidāmais rezultāts un rezultātu tabula: [`PAYMENTS-TEST.md`](PAYMENTS-TEST.md)
  (šofera Connect konts, samaksa, atcelšana ar automātisko atmaksu, šofera atmaksa, daļēja atmaksa, noraidīta karte, webhook
  atkārtojums, strīds, divas cilnes). Kartes datus ievada tikai īpašnieks. Pirms `PAY_LIVE` — visi soļi izdevušies.
- **Pārbaude datubāzē (tikai lasa):** `tools/pay-check.sql` (problēmas — jābūt 0; strīdi; gaidošas atmaksas) un
  `tools/pay-recent.sql` (pēdējie 20 maksājumi ar webhook notikumiem). `tests/run-sql.sh` tos palaiž tikai lasīšanas režīmā.
- **Strīdi (chargeback):** `stripe-webhook` pieraksta `charge.dispute.*` (`stripe_events.result` = `dispute_…`); maksājuma
  statuss nemainās. „Destination charge” strīdu sedz lietotnes Stripe konts — atbildēt Stripe panelī līdz termiņam.
- **Testi:** `tests/run.js` palaiž visu `stripe-webhook/index.ts` ar viltotu Stripe un datubāzi (paraksts, samaksa, atkārtojums,
  pilna / daļēja / gaidoša atmaksa, strīdi).

## Uzvedības testi (B17)
- **E2E ar īstiem Supabase servisiem, bez Docker** (`tests/e2e/stack.js`): lokāls PostgreSQL + Supabase Auth (GoTrue — tā pati
  programma, ko lieto Supabase) + PostgREST + visas `supabase/*.sql` migrācijas pēc `ORDER.txt`. Datubāze `cz_e2e` tiek izveidota
  un izdzēsta; tikai localhost (citu adresi atsaka). Atslēgas — tikai šim testam (nav īstu). CI darbs „E2E” lejupielādē fiksētas
  versijas (Auth v2.199.0, PostgREST v12.2.3) un pārbauda SHA-256; vietne izvietojas tikai, ja arī E2E zaļš.
- **`tests/e2e/rides-flow.js`** — divi cilvēki divos pārlūka logos, viss ar lietotnes pogām: piekrišana → anonīms konts → profils →
  pieprasījums (galamērķis no meklēšanas) → šoferis redz tikai aptuveni → piedāvājums → pieņemšana → abi redz vārdu un tālruni →
  čats abos virzienos → svešs konts neredz un nevar mainīt (RLS caur īsto REST API) → atcelšana → konta dzēšana (serverī dzēsts).
  Arī: piekrišanas ierakstītas serverī vienreiz, nav lapas kļūdu un CSP pārkāpumu. **Nav:** kartes maksājumi (vajag Stripe atslēgas).
- **SQL uzvedība, nevis faila teksts:** `tests/reports-test.sql` (ziņojumi), `tests/ratings-stats-test.sql` (vērtējumi, ziņošana par
  braucienu, statistika, „Šobrīd palīdz”, maksājuma statuss), `tests/permissions-test.sql` (ko `anon` / `authenticated` /
  `service_role` drīkst — nolasīts no pašas datubāzes; RLS visām tabulām; `search_path` visām SECURITY DEFINER funkcijām).
  Tie pārbauda gala datubāzi — vēlāks fails var mainīt to, ko teica agrāks (tā tika atrasti 2 novecojuši teksta testi).
- **Versijas vienā vietā:** `?v=` nosaka būvēšana (B15); `tests/run.js` pārbauda tikai, ka katram lapas failam ir `?v=` un fails
  eksistē. Teksta pārbaudes `tests/run.js`: SQL faila teksts 133 → 50, versiju numuri 48 → 0; tests neļauj tām pieaugt —
  jaunai SQL loģikai raksta scenāriju `tests/*-test.sql`, jaunai plūsmai — E2E.

## Koda uzbūve (B16)

- **Viena lapa:** lietotne ir `index.html`. `index-gl.html` — tikai pāradresācija (`redirect.js`) uz `./` ar tiem pašiem
  `?parametriem` un `#daļu` (vecām saitēm, grāmatzīmēm, pieteikšanās saitēm). Jaunas izmaiņas — tikai `index.html`.
- **Mantotie faili dzēsti** (Leaflet laika `app.js`, `basemap.js`, `roads.js`, `signlayer.js`, `style.css`).
- **`app-gl.js` daļās** (klasiski skripti, viens globālais tvērums — kods pārcelts bez izmaiņām), lapā šajā secībā:
  `app-gl.js` (iestatījumi, zīmes, GPS, maršruts, saskarne, `init`) → `app-osm-gl.js` (Overpass, OSM šūnas, laika
  ierobežojumi) → `app-alerts-gl.js` (brīdinājumu un radaru slānis) → `app-reports-gl.js` (ziņošana) →
  `app-places-gl.js` (vietas tuvumā) → `app-start.js` (`init()`). Daļu augšējā līmeņa kods drīkst izmantot `app-gl.js`
  nosaukumus; `app-gl.js` augšējā līmenī (ārpus funkcijām) daļu nosaukumus — ne. Testi lasa visu kopā (`CZ_APP_PARTS`).
- **Koda pārbaude `tools/check-js.mjs`** (CI darbā „JS testi”, Linux): katras lapas skriptus tieši lapas secībā saliek
  vienā failā un pārbauda ar TypeScript (`checkJs`) — **kļūda**: nedefinēts nosaukums, divreiz deklarēts globālais
  nosaukums, lietots pirms deklarācijas, vienādas atslēgas objektā, nesasniedzams kods, `switch` bez `break`, sintakse;
  **brīdinājums**: neizmantots nosaukums. ESLint vietā — tas neredz, ka 40 failiem ir kopīgs globālais tvērums.
  Globālie no ES moduļa / IIFE — `tools/check-js.d.ts`. `typeof x !== 'undefined'` pārbaudīti nosaukumi — nav kļūda.

## Būvēšana un vēlā ielāde (B15)

- **Repozitorijā un lokāli** — bez būvēšanas: `python -m http.server` rāda tos pašus failus kā līdz šim.
- **Izvietojot** (GitHub Actions, darbs „Kartes dūmu tests”): `git archive` → `node tools/build.mjs <mape> --minify` —
  katru lapās ar `?v=` norādīto pašu `.js` / `.css` saspiež ar esbuild (katrs fails paliek atsevišķs; globālie nosaukumi
  netiek pārdēvēti — būvēšana to pārbauda un citādi neizdodas), un `?v=` aizstāj ar faila satura jaucējvērtību.
  Tad **tie paši kartes un bezsaistes testi** būvētajai vietnei; darbs „Vietne” izvieto tieši to (artefakts `vietne`).
  `vendor/` un `sw.js` netiek aiztikti.
- **`?v=` ar roku mainīt vairs nav vajadzīgs** — versija rodas no satura. Jaunam failam lapā tomēr jāraksta `?v=1`
  (tikai faili ar `?v=` tiek saspiesti un versēti).
- **Vēlā ielāde (`lazy.js`):** „Kopā” (`rides.js`, `rides-ui.js`), stāvēšana (`parking.js`, `park-gl.js`, `park-dest-gl.js`)
  un Garāža ar citiem braucējiem (`skins-art.js`, `skins.js`, `garage.js`, `presence.js`) lapā ir kā
  `<script type="text/x-cz-lazy">` — tos ielādē pēc kartes palaišanas (`app-gl.js` init beigās), tajā pašā secībā, un izsauc
  `data-init` (`ridesInit`, `garageInit`, `presenceInit`). Pogas „Kopā” / „Garāža” / „Stāvēt”, uzspiestas pirms ielādes,
  atveras, kad kods ielādēts. Jaunu „vēlu” failu pievieno šajā sarakstā; ja citi faili to izsauc — tikai ar `typeof … === 'function'`.

## Bezsaistes režīms (B14)

- **`sw.js`** (service worker, reģistrē `pwa.js`): lietotnes lapa, skripti, stili un MapLibre paliek ierīcē; apskatītā pamatkarte
  (OpenFreeMap stils, flīzes, burti; OSM flīzes — 7 dienas), zīmju ikonas un `data/` (kameras, stāvvietas) — arī.
  Bez interneta lietotne atveras un rāda saglabāto. Kešs: `cz-shell-v1` (pēc `?v=` — nemainīgi; vecās versijas dzēš),
  `cz-data-v1` (vispirms tīkls), `cz-tiles-v1` (≤ 4000). **Nekad nekešo:** Supabase, Mapillary (atslēga adresē), maršrutus,
  meklēšanu, `admin.*`, POST. Lapa — vispirms tīkls (jaunā versija nonāk uzreiz), bez tīkla / > 8 s — saglabātā.
- **„Nav interneta”** paziņojums (`pwa.js`, online/offline notikumi) zem meklēšanas joslas; „Internets atkal ir” — 3 s.
- **Instalējama lietotne (PWA):** `manifest.webmanifest`, `icons/` (192, 512, maskable, Apple). Telefonā: pārlūka izvēlne →
  „Pievienot sākuma ekrānam”.
- **Android lietotnē (Capacitor)** `sw.js` netiek reģistrēts (lapu ielādē lietotne pati un pievieno savu tiltu); paziņojums
  „Nav interneta” tur strādā; bez interneta palaižot — `mobile/www/index.html`.
- **Jauna versija:** kā līdz šim — `?v=` jāmaina mainītajiem failiem; `sw.js` pats tos ielādē. Mainot `sw.js` — `CZ_SW_VERSION`.
- **Avārijas izslēgšana:** `tools/sw-kill.js` saturu ieliec `sw.js` vietā un izvieto — pie nākamās atvēršanas sw.js un tā
  keši tiek noņemti, lietotne strādā kā pirms B14 (bez pārlādēm). Atjaunot — īstais `sw.js` no git.
- Testi: `run.js` (stratēģijas ar viltotu Cache API), `tests/offline-smoke.js` (Chromium: ar tīklu → bez tīkla → atpakaļ,
  Android, avārijas izslēgšana) — CI darbā „Kartes dūmu tests”.

## Rezerves kopijas un atjaunošana (B13)

- **Katru nakti šifrēta datubāzes kopija** privātajā repozitorijā `cela-zimes-backup` (GitHub Actions, glabā 14 dienas;
  ja neizdodas — e-pasts). Šajā publiskajā repozitorijā kopijas nekad neglabā — `tests/run.js` to pārbauda.
- **Atjaunošana:** atšifrē → `pg_restore` jaunā projektā → `tools/restore-cron.sql` → `supabase/status.sql` „VISS KĀRTĪBĀ”,
  `tools/backup-counts.sql` salīdzināšanai. Pilna instrukcija — `supabase/MIGRATIONS.md` → „Datu rezerves kopija un atjaunošana”.
- `tests/run-sql.sh` katrā CI palaišanā izmēģina atjaunošanu: kopija → jauna datubāze → status.sql un rindu skaits sakrīt.

## Lietotnes kļūdas (B12)

- `errlog.js` (ielādējas pirmais pēc `guard.js` visās lapās) pieraksta `window.onerror` un nepārtvertās Promise kļūdas un sūta
  tās uz `rpc/client_error` (`supabase/client-errors.sql`, Nr. 36): attīrīts teksts, fails, rinda, versija, pārlūks — bez
  personas datiem. Lietotnē — tikai pēc piekrišanas noteikumiem; ≤ 5 ziņojumi lapas ielādē, katra kļūda vienreiz; tīkla
  pārtraukumus, pārlūka paplašinājumus un „Script error.” ignorē. Kodā var ziņot arī pats: `czReportError(e, 'kur')`.
- Skatīt: admin.html → „Kļūdas” (pēdējās 7 dienas; glabā 30 dienas).

## Izvietošana un main zara aizsardzība (B11)

- **Vietne atjaunojas tikai pēc zaļiem testiem.** GitHub → Settings → Pages → Source = **GitHub Actions**. Darbplūsmā „Testi”
  darbs `deploy` (`needs: js, sql, authors, map`, tikai `main`) uzbūvē lapu ar to pašu Jekyll (`_config.yml`) un izvieto to.
  Ja kāds tests sarkans vai commit ir starpposms (vairāku failu labojums pa daļām) — vietne paliek iepriekšējā versijā.
- **Robotu commit** (nakts OSM dati, `vendor/`, Android lockfile un assetlinks) pēc `git push` palaiž testus ar
  `gh workflow run tests.yml` — GITHUB_TOKEN push citas darbplūsmas pats nepalaiž.
- **main aizsardzība:** Settings → Branches → noteikums `main` (bez atzīmēm) — main nevar izdzēst un pārrakstīt (force push).
  Pull request nav obligāts (īpašnieka lēmums 10.11.2026): izmaiņas iet tieši uz main, bet vietnē nonāk tikai pārbaudītas.
- Ja izvietošana jāatkārto: Actions → „Testi” → Run workflow (main).

## Šofera Stripe konts: piesaista tikai serveris (B10)

- Tabulā `driver_accounts` ierakstu veido tikai `ride-pay` (servisa atslēga, `rpc/driver_account_link`) pēc tam, kad Stripe
  izveidojis kontu ar `cz_user` metadatiem; lietotne pati to nevar ierakstīt vai mainīt. Pirms maksājuma ride-pay vēl
  pārbauda Stripe konta īpašnieku (kā līdz šim). SQL — `supabase/rides-21-driver-accounts.sql` (Nr. 35).

## Kopbraucienu profili: redz tikai brauciena otra puse (B09)

- Vārdu un auto (`profiles`) redz tikai: pats; pasažieris — šoferi, kas viņam piedāvāja braucienu; šoferis — pasažieris,
  kurš pieņēma viņa piedāvājumu. Tālrunis (`contacts`) — tikai pēc saskaņošanas (kā līdz šim). SQL — `supabase/rides-20-profiles-privacy.sql` (Nr. 34).

## Radaru saraksts: ziņot un balsot tikai ar kontu (B08)

- Kopīgo radaru sarakstu (`radar_list`) lasa jebkurš, arī bez konta. Ziņot par atrastu radaru (`radar_report`) un atzīmēt
  „nav radara” (`radar_bad`) var tikai ar kontu — ja tā nav, lietotne izveido anonīmo neredzami (CAPTCHA bez loga).
- Serveris skaita vienu balsi no konta katram radaram (`radar_votes`, glabā 30 dienas) un limitē: ≤ 120 ziņojumi stundā,
  ≤ 100 jauni radari diennaktī, ≤ 100 „nav radara” stundā no konta. SQL — `supabase/radars-2-votes.sql` (Nr. 33).

## Viltoti konti: CAPTCHA un nelietotu kontu dzēšana (B07)

- **CAPTCHA (Cloudflare Turnstile)** — `captcha.js`. Supabase Auth ar ieslēgtu CAPTCHA pieņem jauna konta izveidi (`/signup`)
  un e-pasta saites pieprasīšanu (`/otp`) tikai ar žetonu. Cloudflare skripts ielādējas tikai šajos brīžos. Braucot (> 10 km/h)
  vai fonā pārbaude ir tikai neredzamā — ja Cloudflare prasa darbību, lietotne logu nerāda un lūdz mēģināt, kad apstājies.
  **Ieslēgšana (secība svarīga):**
  1. dash.cloudflare.com → Turnstile → Add widget: domēns `growlab.cc`, režīms „Managed” → Site Key un Secret Key.
  2. `rides-config.js` → `captchaSiteKey: '<Site Key>'` (publiska), jauna `?v=` versija trijās lapās; izvieto.
  3. Tikai tad: Supabase → Authentication → Attack Protection → Enable CAPTCHA → Turnstile + **Secret Key**
     (Secret Key — tikai Supabase, nekad lapā vai repozitorijā).
  Ja 3. solis izdarīts pirms 2., jauni konti un e-pasta saites neizdosies.
- **Nelietoti anonīmi konti** — `supabase/account-2-anon-cleanup.sql` (Nr. 32): katru nakti dzēš anonīmus kontus, kas
  180 dienas nav pieslēgušies serverim (sk. MIGRATIONS.md). Kontus ar e-pastu / Google nedzēš.
- **IP limits** — Supabase → Authentication → Rate Limits → „anonymous sign-ins” (ieteicams ≤ 30 stundā no vienas IP).

## Privātums repozitorijā (B06)

- Repozitorijs ir publisks: failos drīkst būt tikai lietotnes atbalsta e-pasts (kā terms.html), ne personīgs (tests to pārbauda visos failos).
- Commit autoram jābūt GitHub noreply adresei: GitHub → Settings → Emails — „Keep my email addresses private” un
  „Block command line pushes that expose my email”. CI darbs „Commit autori” (`tools/check-authors.sh`) atsaka jaunus
  commit ar citu adresi. Vecā vēsture apzināti netiek pārrakstīta (īpašnieka lēmums 10.11.2026).

## Ierobežojumi

- Zīmes ir tikai tās, kas ievadītas OpenStreetMap vai atrastas Mapillary; laukos to ir mazāk.
- Bezmaksas serveri (OpenFreeMap, Overpass, OSRM, Nominatim, Photon) domāti nelielai lietošanai — pie liela lietotāju
  skaita vajadzēs savus vai maksas.
- Maksājumi pašlaik darbojas Stripe testa režīmā.
