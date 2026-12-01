# Globālās darbības audits — „Ceļa Zīmes” (growlab.cc)

Zars: `global-audit` · Datums: 29.11.2026 · Statuss: **1. un 2. posms pabeigti — gaida īpašnieka apstiprinājumu** (3. posms nav sākts).

Metode: izlasīti visu 51 JS failu apraksti un atbilstošās daļas, `index.html`, `i18n*.js`, `data/`, `sw.js`, `supabase/*.sql`,
`supabase/functions/*`. Katrs atradums zemāk ir **pārbaudīts kodā** (norādīts fails un rinda / funkcija). Nekas nav labots.
Kur kāds fakts par citu valsti vēl jāpārbauda oficiālā avotā, tas ir skaidri atzīmēts („jāpārbauda”).

---

## 1. posms — funkciju saraksts

| # | Funkcija | Faili | Ārējie API / dati | Atkarīga no |
|---|---|---|---|---|
| F1 | Karte, stili, gaišs/tumšs pēc saules | `basemap-gl.js`, `theme.js`, `maplibre-load.js`, `vendor/` | OpenFreeMap flīzes (planēta) | vieta (saule), valoda (nosaukumi uz kartes) |
| F2 | Ceļa zīmes kartē un braucot (zīmju vai brīdinājumu režīms) | `signs.js`, `signs-gl.js`, `mapillary.js`, `app-osm-gl.js`, `roads-gl.js`, `model.js`, `alerts.js` | Mapillary vtp + Graph API, Overpass, `data/verified-signs.geojson`, `data/plate-times.json` | vieta, **braukšanas puse**, zīmju sistēma, laiks (nosacījumi) |
| F3 | Ātruma ierobežojums un pārsniegšanas brīdinājums, spidometrs | `speedlimit.js`, `app-osm-gl.js` (`renderSpeedo`, `currentLimit`), `signs.js` (`parseMaxspeed`) | Mapillary, OSM `maxspeed*` | **valsts** (noklusējumi), **vienības**, apdzīvotas vietas noteikšana |
| F4 | Ātruma kameras / radari, kopīgie radari, balsojumi | `app-gl.js` (radari), `app-alerts-gl.js`, `alerts.js` | `data/osm/cameras.json`, Overpass, Supabase `radar_list/report/bad` | **likumība pa valstīm**, vieta (servera robežas) |
| F5 | Maršruts, alternatīvas, norādes, pagrieziena bulta, ETA | `nav.js`, `app-gl.js` | OSRM (2 serveri) | valoda, **vienības**, formāti, braukšanas puse (apļi) |
| F6 | Meklēšana (galamērķi) | `app-gl.js` (`searchPhoton`, Nominatim), `places.js` | Photon, Nominatim | valoda, valsts nosaukumi |
| F7 | Vietas tuvumā (degviela, stāvvietas, ēdiens …), darba laiki | `places.js`, `app-places-gl.js` | Photon, Overpass, kartes flīzes | laiks (darba laiki), valoda (`name:xx`), formāti |
| F8 | „Vai drīkstu šeit stāvēt?” | `parking.js`, `park-gl.js`, `times.js` | Mapillary, Overpass, `data/osm/*` (tikai LV) | **valsts noteikumi**, laiks, braukšanas puse |
| F9 | „Kur stāvēt pie galamērķa?” | `park-dest-gl.js` + F8 | tie paši | tie paši |
| F10 | Ziņojumi uz ceļa (policija, avārija …), „Vai vēl ir?” | `reports.js`, `app-reports-gl.js` | Supabase `report_*` | **servera robežas** (vieta) |
| F11 | Sastrēgumi (savākšana ar piekrišanu, slānis, kavējums maršrutā) | `traffic.js`, `traffic-gl.js` | Supabase `traffic_*` | vieta (bbox), privātums |
| F12 | Braukt kopā (pieprasījumi, piedāvājumi, čats, maksājumi, licences, vērtējumi) | `rides.js`, `rides-ui.js`, `rides-config.js` | Supabase, Stripe (ride-pay, stripe-webhook) | **valūta**, **likumi** (pārvadājumi, nodokļi), formāti |
| F13 | Garāža (monētas, tērpi), citi braucēji kartē | `garage.js`, `skins.js`, `skins-art.js`, `presence.js` | Supabase `wallet_*`, `skin_*`, `presence_*` | **servera robežas** (monētas, klātbūtne) |
| F14 | Laikapstākļi | `app-gl.js` (`loadWeather`), `supabase/functions/weather` | Open-Meteo | vienības (°C), vieta |
| F15 | Pieteikšanās, CAPTCHA, noteikumi, konta dzēšana | `auth.js`, `captcha.js` | Supabase Auth, Turnstile | valoda, privātuma likumi |
| F16 | Valodas un tulkošana | `i18n.js`, `i18n-en.js`, `i18n-ru.js`, `tools/i18n-extract.mjs` | — | valoda, RTL, daudzskaitlis |
| F17 | Izvēlne, iestatījumi, paneļi | `menu.js`, `sheets.js`, `index.html` | — | valoda, vienības (iestatījums nav) |
| F18 | Bezsaiste (service worker), kešs, ārējo servisu aizsardzība | `sw.js`, `pwa.js`, `cache.js`, `netguard.js`, `services.js` | — | servisu atrašanās vieta (ES) |
| F19 | Kļūdu žurnāls, statistika, administrēšana | `errlog.js`, `admin.js`, `supabase/stats-*.sql`, `client-errors.sql` | Supabase | laika josla (dienas robeža), servera robežas |
| F20 | Android lietotne | `app-native.js`, `mobile/` | Capacitor | — |

---

## 2. posms — audits (sakārtots pēc nopietnības)

Nopietnība: **K** — kritiska (nepareiza drošības/likuma informācija vai funkcija nestrādā), **A** — augsta, **V** — vidēja, **Z** — zema.

### Kritiskās

| # | Funkcija | Problēma | Kur kodā | Kur lūzt | Nop. | Labojuma ideja |
|---|---|---|---|---|---|---|
| K1 | F3 | Mapillary ātruma zīmes skaitli VIENMĒR uztver kā km/h. ASV / Lielbritānijā zīme „30” ir 30 mph (48 km/h) → lietotne rāda 30 km/h un **brīdina par pārsniegšanu jau pie ~33 km/h** | `speedlimit.js` `speedSignKind` (`maximum-speed-limit-(\d+)`), `mapillary.js:320` | ASV, Lielbritānija, citas mph valstis/teritorijas | K | Valsts → `roadSpeedUnit` (dati); zīmes skaitli pārvērš iekšēji uz km/h tikai ar valsts vienību; rāda vietējā vienībā |
| K2 | F3 | Noklusējuma ātrumi 50/90/20 km/h un `parseMaxspeed` 'urban'→50, 'rural'→90, 'motorway'→110 visām valstīm (arī „DE:rural”=100, „GB:nsl_single”=60 mph …) | `speedlimit.js` `SL_DEFAULT`, `decideSpeedLimit`; `signs.js` `parseMaxspeed`; `app-osm-gl.js:108–118` | visas valstis, izņemot LV | K | Valsts dati `speedDefaults` (tikai pārbaudītām); citur `null` (nerāda) vai tikai OSM tieša vērtība; `maxspeed:type` pēc prefiksa no valsts datiem |
| K3 | F2, F8, F9 | Zīmes piesaistei pieņemta **labās puses satiksme**: zīme braucējam pa labi → kreisās puses valstīs zīmi piesien PRETĒJAM virzienam (rāda nepareizā virzienā vai nerāda) | `roads-gl.js:179` (`travelDir = best.right ? ab : ba`), `park-gl.js:217`, `park-dest-gl.js:116` | Lielbritānija, Īrija, Japāna, Austrālija, Jaunzēlande, Indija, DĀR, Taizeme u.c. | K | Valsts → `driveSide`; `snapSign` un stāvēšanas puse ņem to vērā; testi Londonā, Tokijā, Sidnejā |
| K4 | F10, F4, F13 | Serveris **noraida visu ārpus Latvijas** (taisnstūris 55.6–58.1 / 20.9–28.3): ziņojumi, radari, monētas, citi braucēji kartē | `supabase/reports.sql:68,133`, `radars.sql:28,65`, `radars-2-votes.sql:70`, `coins-1.sql:371`, `coins-2-presence.sql:41`, `presence-2-privacy.sql:56,101`; klientā `reports.js:19` „Ziņot var tikai Latvijā” | visur ārpus Latvijas — funkcija nestrādā | K | Noņemt LV taisnstūri; atstāt tikai derīgu koordināšu pārbaudi + esošos ļaunprātības limitus; jauna SQL migrācija (ar atļauju) |
| K5 | F4 | Radaru brīdinājumi rādās visās valstīs. Dažās valstīs to rādīšana / lietošana braucot ir aizliegta vai ierobežota | `app-alerts-gl.js` (radaru slānis, pulss, kartīte), `alerts.js` | **jāpārbauda oficiālos avotos** (piem. Francija, Vācija, Šveice u.c.) | K | Valsts dati `legal.speedCameraAlerts` ('allowed' / 'restricted' / 'forbidden' / 'unknown' + avots); aizliegtās valstīs funkciju atslēgt; nezināmās — atstāt + piezīme |
| K6 | F12 | „Braukt kopā” maksājumi, licencēts pārvadātājs, tarifs, nodokļu (VID) un ATD prasības — viss pēc **Latvijas** likuma; valūta tikai EUR | `rides*.js`, `supabase/rides-*.sql`, `fares-1-tariff.sql`, `functions/ride-pay` (`currency: 'eur'`), noteikumi (`terms*.html`) | visur ārpus Latvijas — juridiski nepārbaudīts | K | Līdz juridiskai pārbaudei — maksas braucienus atļaut tikai pārbaudītās valstīs (dati `legal.ridePayments`); citur — tikai bezmaksas kopbraucieni vai funkcija izslēgta ar paskaidrojumu |

### Augstās

| # | Funkcija | Problēma | Kur kodā | Kur lūzt | Nop. | Labojuma ideja |
|---|---|---|---|---|---|---|
| A1 | visas | Nav valsts noteikšanas pēc koordinātām; `PK_RULES` atslēga ir laika josla (viena josla ≠ viena valsts; nav reģionu) | `parking.js` `PK_RULES`, `pkRulesFor` | robežas, valstis ar kopīgu joslu, ASV štati | A | `country-coder` robežu dati (ISC, ISO 3166-1, driveSide, roadSpeedUnit), bezsaistē, ar kešu |
| A2 | F3, F5, F7, F12 | Ātrums un attālumi vienmēr km/h un km / m; nav iestatījuma | `app-osm-gl.js` `renderSpeedo`, `nav.js` `navDist`, `park-dest-gl.js` `pdDist`, `park-gl.js:747`, `rides-ui.js:1655` | ASV, Lielbritānija (mph, jūdzes) | A | `units.js`: iekšēji SI, rāda pēc valsts (vai lietotāja izvēles) |
| A3 | F3 | Apdzīvotas vietas noteikšana: rādiusi „pēc Latvijas ciemiem” un zīme pēc latviskā nosaukuma `/^Apdzīvotas vietas sākums/` | `app-osm-gl.js:251–270`, `speedlimit.js` `speedSignKind` | visur (nosaukums), ārpus LV (rādiusi) | A | Tikai kodi (Mapillary vērtība / OSM tags), rādiusi no datiem vai neizmanto ārpus pārbaudītām valstīm |
| A4 | F8, F9 | Stāvēšanas attālumi stingri tikai LV — ir; bet nav `partial` statusa, avotu lauka, un dati ir kodā | `parking.js` `PK_RULES` | — | A | Pārnest uz `data/countries/LV.json` (verified, ar avotu), pārējām `unknown` |
| A5 | F8, F9 | Sagatavotie OSM dati (`data/osm`) un kameras (`data/osm/cameras.json`) tikai Latvijai; citur Overpass reāllaikā (lēnāk, limiti) | `park-gl.js` `parkLoadLocal`, `app-gl.js:325` | ārpus LV — strādā lēnāk / var neizdoties | A | Skaidrs „ielādē / nav datu” stāvoklis; ilgtermiņā — savs Overpass vai flīzes |
| A6 | F2 | Antimeridiāns: bbox `[s,w,n,e]` no `map.getBounds()` netiek normalizēts (w>e vai |lng|>180) → Overpass, Mapillary flīzes, RPC saņem nederīgu apgabalu | `app-gl.js` `viewBox`, `signs-gl.js:794,811`, `traffic-gl.js:224`, `app-reports-gl.js:57`, `mapillary.js` `lngToTileX` | Fidži, Čukotka, Aleuti | A | `geo.js`: normalizēt garumu, sadalīt bbox divās daļās |

### Vidējās

| # | Funkcija | Problēma | Kur kodā | Kur lūzt | Nop. | Labojuma ideja |
|---|---|---|---|---|---|---|
| V1 | F1, F7, F9 | Nosaukumi kartē un vietām — `name:lv`, tad `name` neatkarīgi no lietotāja valodas | `basemap-gl.js:31` `LABEL_LV`, `places.js:195`, `park-dest-gl.js:46`, `app-gl.js:1453` | angļu/krievu lietotāji visur | V | `name:<lietotāja valoda>` → `name` |
| V2 | F6 | Nominatim `accept-language=lv`; Photon `lang=default` | `app-gl.js:857,865` | ne-latviešu lietotāji | V | lietotāja valoda (ar `default` rezervi) |
| V3 | F2, F8 | Svētku dienas (OSM „PH”) zināmas tikai Latvijai; citur PH netiek ņemts vērā | `times.js` `ohRuleMatches`, `lvHolidays` | visas citas valstis | V | Svētku datu fails pa valstīm (tikai pārbaudītiem avotiem); nezināmām — nosacījums ar PH = „nav zināms” (brīdina) |
| V4 | F5 | ETA laiks `toLocaleTimeString('lv-LV')` — vienmēr 24 h formāts, latviešu formāts | `app-gl.js:87` `clockIn` | ASV u.c. (12 h) | V | `czLocale()` |
| V5 | F16 | Nav RTL (`dir`), nav `Intl.PluralRules`; valodas tikai lv/en/ru | `i18n.js` | arābu, ivrits (nākotnē) | V | `dir` pēc valodas, daudzskaitļa palīgs; arhitektūra jaunām valodām |
| V6 | F18 | Overpass tikai viens ES serveris; nav rezerves citos kontinentos | `services.js:22` | Āzija, Amerika, Okeānija — lēni; limiti | V | rezerves serveri / savs serveris (vajag īpašnieka lēmumu un, iespējams, maksu) |
| V7 | F14 | Temperatūra tikai °C | `app-gl.js` laikapstākļi | ASV (°F) | V | vienības pēc valsts / izvēles |
| V8 | F2 | `model.js` `MODEL_TZ = 'Europe/Riga'` zīmju nosacījumu ierakstos (tikai etiķete, ne aprēķins) | `model.js:23` | — | V | `timesZone()` |

### Zemās

| # | Funkcija | Problēma | Kur kodā | Nop. | Labojuma ideja |
|---|---|---|---|---|---|
| Z1 | F5, F13, F12, F7 | Skaitļi `toLocaleString('lv-LV')` cieti | `nav.js:6`, `garage.js:57`, `rides-ui.js:1693`, `places.js:103` | Z | `czLocale()` |
| Z2 | F1 | Sākuma vieta un saules rezerve — Rīga, ja nav GPS | `app-gl.js:12` `START`, `theme.js:10` | Z | Pēc ierīces laika joslas (tz → aptuvena vieta) vai pasaules skats |
| Z3 | F15 | Turnstile valoda cieti `'lv'`; e-pasta piemērs `@epasts.lv` | `captcha.js:65`, `rides-ui.js:1262,1267` | Z | `czLang()`; neitrāls piemērs |
| Z4 | F19 | Statistikas un kļūdu dienas robeža `Europe/Riga` serverī | `stats-*.sql`, `client-errors.sql`, `coins-1.sql:156` (`coin_today`) | Z | Īpašnieka atskaitēm pieņemami; `coin_today` (dienas limiti monētām) — UTC vai lietotāja josla |
| Z5 | F2 | Saules aprēķins pēc augstuma (polārā diena/nakts — strādā), bet `sunTimes` lieto ierīces pusnakti | `theme.js` `sunTimes` | Z | vietējā josla (`czTzAt`) |
| Z6 | F18 | `data/plate-times.json` — no foto nolasīti laiki tikai Latvijas zīmēm (latviešu plāksnītes) | `app-gl.js:334`, `model.js:122` | Z | pieņemami (dati, ne loģika); citām valstīm — nav datu |

### Kas jau strādā globāli (pārbaudīts kodā)
- Vietējā laika josla zīmju, darba laiku un stāvēšanas aprēķiniem (`times.js` `czTzAt` / `timesSetZone`, 29.11.2026).
- Stāvēšana ārpus LV — droši: attālumu noteikumi tikai kā brīdinājums, nekad „droši drīkst” (`parking.js` `PK_RULES_GENERIC`).
- Tumšais režīms pēc saules augstuma — strādā arī polārajā dienā/naktī (`theme.js` `sunAltitude`).
- Valstu nosaukumi meklēšanā lietotāja valodā (`places.js` `photonCountry`, Intl).
- Kartes flīzes, Mapillary, OSRM, Photon — pasaules pārklājums.

---

## Labošanas plāns (pēc nopietnības; katrs solis — atsevišķs mazs commit zarā `global-audit`)

**3. posms — pamati** (bez tiem kritiskās problēmas nevar salabot pareizi):
1. `country.js` + `vendor/country-coder` robežu dati (ISC) — valsts/reģions pēc koordinātām bezsaistē, kešs, notikums `cz-country` pie robežas šķērsošanas.
2. `data/countries/` — valstu dati: `status` (verified/partial/unknown), `driveSide`, `speedUnit`, `speedDefaults`, `parking`, `legal`, `sources`. Latvija = pirmā `verified`, uzvedība nemainās. Pārējās — `unknown` (tikai tas, ko dod robežu dati: braukšanas puse un vienības).
3. `units.js` (km/h↔mph, m↔ft/jūdzes, °C↔°F, Intl formāti) un `geo.js` (garuma normalizēšana, antimeridiāna bbox, haversine).

**4. posms — labošana:** K1 → K2 → K3 → K4 (SQL, ar atļauju) → K5 (pēc oficiālu avotu pārbaudes, avotus parādīšu tev) → K6 (ierobežot līdz juridiskai pārbaudei) → A2, A3, A6 → V1–V8 → Z1–Z6.

**5. posms:** automātiski testi ar ievadi (koordinātas + laiks + valoda) visām vietām no saraksta; robežas šķērsošana LV–LT un FR–CH.

### Paveiktais (zars `global-audit`)
- 3. posms — `aec9061`; K1+K2 — `7afd023`; K3 — `af2289f`.
- K4 — `supabase/global-1-anywhere.sql` (Nr. 43) + atcelšana + rezerves kopijas instrukcija; **produkcijā palaiž īpašnieks**
  (lēmums 29.11.2026). Lietotne gatava abām servera versijām.
- K5 — DE (StVO § 23 1c), FR (R413-15 V, L130-11), CH (SVG 98a, ASTRA): radari un policija izslēgti; avoti `data/countries.js`.
- K6 — maksas braucieni tikai `verified` valstīs ar `legal.ridePayments` (lietotnē); serverī (`ride-pay` + `pay-regions.ts`) — sagatavots, gaida atļauju izvietot.
- A2 — attālumi ft / mi mph valstīs (`czDistUnit`), iestatījums „Mērvienības”.
- A3 — apdzīvota vieta tikai pēc kodiem; ciemu rādiusi — tikai pārbaudītā valstī.
- A6 — antimeridiāns: flīzes, zīmes, OSM, sastrēgumi, ziņojumi, radari (`czBboxSplit`).
- V1+V2 — nosaukumi un meklēšana lietotāja valodā.
- V4 — ierašanās laiks un lokāle pēc valodas un ierīces reģiona.
- V7 — °F / mph / mi laikapstākļos.
- V8 — zīmes nosacījuma josla pēc vietas.
- V3 — svētku dienas nezināmā valstī → brīdinājums (jaunai valstij — svētku dati tikai no oficiāla avota).
- V5 — `dir` pēc valodas, `czPlural` (Intl.PluralRules).
- Z1 — skaitļi / datumi lietotāja lokālē.
- Z2 — sākuma vieta un saules rezerve pēc ierīces laika joslas.
- Z3 — Turnstile valoda, neitrāls e-pasta piemērs.
- Z5 — saules laiki vietas dienā. Z4, Z6 — atstāti (Z4: īpašnieka lēmums; Z6: dati).
- Īpašnieka K4 pārskats: Nr. 44–47 (radaru apgabals pāri antimeridiānam, tuvākie centram, skaitītājs, kļūdu kodi) — sagatavoti.
  Citām valstīm, kur ir aizliegumi (piem. dažas ES / NVS valstis tikai radaru detektoriem), — tikai pēc oficiāla teksta pārbaudes.

### Kas vajadzīgs no īpašnieka
- K4: palaist `supabase/global-1-anywhere.sql` pašam (pēc rezerves kopijas) — instrukcija `supabase/MIGRATIONS.md`.
- Lēmums par K6 („Braukt kopā” ārpus Latvijas): izslēgt maksas braucienus ārpus pārbaudītām valstīm (ieteicams) vai juridiska konsultācija katrai valstij.
- V6: vai drīkst izmantot citus / maksas Overpass serverus.

### Riski
- Valstu noteikumi (ātrumi, stāvēšana, radaru likumība) mainās — katram datu ierakstam jābūt avotam un datumam; neko neizdomāt.
- Robežu dati (~600 KB neapstrādāti) — jāsaspiež / jāielādē vēlāk, lai neietekmē palaišanu.

## 6. posms — gala atskaite (30.11.2026, zars `global-audit`)

**Pārbaudīts automātiski** (`tests/run.js` 322, `tests/run-sql.sh` 1368, E2E 31, kartes un bezsaistes dūmu testi, koda pārbaude 0 kļūdu,
tulkojumi 0 trūkst): Rīga, Londona, Ņujorka, Berlīne, Tokija, Sidneja, Dubaija, Sanpaulu, Mumbaja, Tromsø, Fidži (pāri antimeridiānam),
Sahāra (maz datu); robežas LV → LT un FR → CH (valsts maiņa pēc 2 mērījumiem, noteikumi līdzi); valodas lv / en / ru.

| Kas | Statuss |
|---|---|
| K1–K3 ātrums, vienības, braukšanas puse | izdarīts |
| K4 serveris visur (Nr. 43) + Nr. 44–47 (antimeridiāns, tuvākie, skaitītājs, kļūdu kodi) | **produkcijā** (43 — 29.11., 44–47 — 30.11.2026, kopija #23, VISS KĀRTĪBĀ) |
| K5 radaru / policijas likums (DE, FR, CH) | izdarīts, avoti datos |
| K6 maksas braucieni tikai `verified` (lietotnē) | izdarīts; `ride-pay` serverī — **izvietots 30.11.2026** (Stripe testa režīmā) |
| A2, A3, A6 | izdarīts |
| V1–V5, V7, V8 | izdarīts |
| V6 Overpass rezerve | izdarīts: Private.coffee (ES); citos kontinentos — nav pārbaudāma bezmaksas servera (B05) |
| Z1–Z3, Z5 | izdarīts |
| Z4 monētu diena lietotāja joslā | **produkcijā** (Nr. 48, 30.11.2026; josla serverī pēc vietas; Latvijā nemainās; aizsardzība pret dubultām monētām) |
| PREVIEW / TESTS versija | `tools/build-preview.mjs` — uzraksts; ar produkcijas datubāzi ziņojumi ≤ 2 min, atbildes / radaru dalīšanās / sava vieta netiek sūtītas |
| Z6 plāksnīšu laiki tikai LV | atstāts — dati, ne loģika |

**Zināmie ierobežojumi:** valstu noteikumi (ātrumi, stāvēšana, svētki, maksājumi) pārbaudīti tikai Latvijai; citur lietotne
apzināti piesardzīga (aptuveni, brīdina). Jaunu valsti pievieno ar datu ierakstu un oficiālu avotu. Sastrēgumu kavējums maršrutam,
kas pats šķērso antimeridiānu, netiek rēķināts.
