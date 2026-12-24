# Privātuma politika un lietošanas noteikumi — lēmumi un datu saraksts

Šis fails ir avots privātuma politikai (`privacy*.html`) un lietošanas noteikumiem (`terms*.html`). Ja kods sāk vākt,
sūtīt vai glabāt citus datus, vispirms jālabo šis fails, pēc tam teksti (LV → EN / RU). Juridiskos tekstus maina tikai
īpašnieks vai ar viņa atļauju.

- Sastādīts: 17.12.2026 (izpēte: Claude Docs „Privātuma politika un noteikumi — izpēte (1. posms)”).
- Jurists netiek izmantots (īpašnieka lēmums 17.12.2026). Lēmumi pieņemti pēc dokumenta „Juristam — jautājumi par
  privātuma politikas versiju 2026-12-05” (jautājumi 1–20) un 1. posma jautājumiem.
- Funkcijas netiek mainītas tekstu dēļ. Ja teksts neatbilst kodam, maina tekstu, izņemot šeit atzīmētos gadījumus.

## 1. Lēmumi

### Jautājumi juristam (1–20) — atbildes īpašnieks devis pats

| Nr. | Tēma | Lēmums |
| --- | --- | --- |
| 1 | K5 ziņojumi par citu dalībnieku — teksts | B: pievienot, kas notiek pēc izskatīšanas (brīdinājums vai konta bloķēšana) |
| 2 | K5 — glabāšana | B: 1 gads pēc izskatīšanas (SQL migrācija — sk. 2. daļu, 1. jautājums) |
| 3 | K5 — tas, par kuru ziņots | B: pēc pieprasījuma izsniedz ziņojuma saturu bez ziņotāja identitātes |
| 4 | A4 garāmbraukšanas atzīme | A: politikas 3. punktā (ziņojumi), glabāšana 2 stundas — glabāšanas punktā |
| 5 | A4 — telefons braucot | C: arī brīdinājums lietošanas noteikumos |
| 6 | A6 monētu krāpšanas aizsardzība | A: politikā (monētas), glabāšana 7 dienas |
| 7 | A6 — noteikumos | A: minēt abus ierobežojumus (konts jaunāks par 7 dienām; ne vairāk kā 3 reizes nedēļā par viena lietotāja ziņojumiem) |
| 8 | V3 — avoti | A: sekundārie avoti pietiek; V3 paliek kā ir (policija LV, LT, SE, NL, LU, CZ, ES, GB, US, CA) |
| 9 | V3 — noteikumos | A: teikums, ka brīdinājumi atkarīgi no valsts un lietotājs pats atbild par vietējo likumu ievērošanu |
| 10 | V3 — ASV, Kanāda, Austrālija | A: pietiek ar valsts līmeni |
| 11 | V7 — paziņojums bez jaunas piekrišanas | A: jā |
| 12 | V7 — maršruts | B: tekstā skaidri — sākums un galamērķis tiek sūtīti precīzi |
| 13 | Cloudflare DPA | B: īpašnieks pieņem atsevišķi un saglabā kopiju |
| 14 | Cloudflare Access — testētāji | B: īss paziņojums Access koda lapā (Cloudflare iestata īpašnieks) |
| 15 | Access sīkdatne | A: stingri nepieciešama, piekrišana nav vajadzīga |
| 16 | V10 — aptuvenā vieta veikalam | B: minēt arī punktā „Lietošana bez konta” |
| 17 | V10 — tikai laika josla | B: skaidri pateikt — saglabā tikai laika joslu, ne vietu |
| 18 | Supabase noteikumi un DPA no 2027-01-01 | Kopijas saglabā īpašnieks pats |
| 19 | Supabase līguma puse | B: „Supabase Pte. Ltd. (Singapūra), apstrādātājs; serveri Īrijā (ES); datu nosūtīšana — ES standarta līguma klauzulas” |
| 20 | Supabase DPA 1. daļa | A: pietiek ar noteikumu pieņemšanu |

### Papildu lēmumi (17.12.2026)

- **Monētu punkts noteikumos ir būtiska izmaiņa.** Esošajiem lietotājiem vienreiz „Piekrītu” (noteikumu versijas maiņa).
- **Poga „Dzēst kontu”.** Jau ir lietotnē: „Kopā” → Konts → Dzēst kontu un iestatījumi „Konts un dati”. Politikā un
  noteikumos minēt abus ceļus un konta dzēšanu bez lietotnes (e-pasts) — Google Play prasība.
- **Google Fonts** noņemt no politikas: burti ir lietotnē pašā (PR #14), Google Fonts netiek izmantoti.
- **Funkcijas nemainām.** Viss strādā kā tagad, nekas netiek izslēgts vai paslēpts.
- **B3 kopienas zīmju pārbaude — brīvprātīga funkcija ar savu piekrišanu** (variants A, 17.12.2026). Pirmajā ekrānā slēdža
  nav (mazie ekrāni neizjūk); jautājuma kartīte neko nesūta; pirmo reizi atbildot — „Piekrītu un nosūtīt”; iestatījumos
  „Privātums” — dot / atsaukt. Politikas 8. punkta teksts apstiprināts 17.12.2026 (LV; EN / RU tulkoti), versija paliek
  2026-12-17. Apvienot vienā dienā: #58 → Nr. 53 → #4 (citādi politika saka, ka B3 darbojas, bet produkcijā vēl nav).

### 1. posma jautājumi

| Nr. | Jautājums | Lēmums |
| --- | --- | --- |
| 1 | K5 glabāšana 1 gadu pēc izskatīšanas | A: jauna SQL migrācija (atsevišķs PR; produkcijā palaiž īpašnieks) |
| 2 | Kopienas zīmju pārbaudes atbildes: kodā 12 mēneši, tekstā 3 | A: tekstā 12 mēneši; kods nemainās |
| 3 | Minimālais vecums | A: lietotne 13+, kopbraucieni un maksājumi 18+ |
| 4 | Pakalpojuma sniedzēja adrese | B: korespondences adrese — īpašnieks atsūtīs pirms publicēšanas Google Play; līdz tam tekstā vieta adresei un e-pasts |
| — | Pārziņa / sniedzēja vārds (17.12.2026) | Pagaidām „[tiks norādīts]”; pirms publicēšanas īpašnieks izlems — savs vārds vai SIA |
| 5 | Supabase plāns | Free: API un datubāzes žurnāli — 1 diena (Supabase dokumentācija); pieteikšanās žurnālam oficiāla termiņa nav — tekstā „īslaicīgi, saskaņā ar Supabase noteikumiem” |
| 6 | Ārējo pakalpojumu licences | Tagad neko nedarām — sk. 5. daļu |

## 2. Datu saraksts

Pamats: L — līguma izpilde (VDAR 6.1.b), LI — leģitīmās intereses (6.1.f), P — piekrišana (6.1.a), JP — juridisks
pienākums (6.1.c). Termiņi — kā kodā (migrācijas 1–49 produkcijā, 50–56 testa projektā, 17.12.2026).

### Ierīcē (netiek sūtīts uz serveri)

| Dati | Kāpēc | Cik ilgi | Pamats |
| --- | --- | --- | --- |
| Piekrišana (versijas, laiks), valoda, mērvienības, tēma, kartes un Garāžas iestatījumi | Lietotnes darbība | Līdz vietnes datu dzēšanai | Stingri nepieciešams |
| Aptuvena vieta 0,1° (~10 km) — `cz.sunLoc` | Saulrieta laiks tumšajam režīmam | Līdz dzēšanai | Stingri nepieciešams |
| Pieteikšanās sesija (`cz.auth.*`), kopbraucienu un sastrēgumu sesijas | Pieteikšanās | Līdz izrakstīšanās vai dzēšanai | L |
| Redzētie radari, savi agrākie ziņojumi, veikala kešatmiņa, pieprasījumu skaitītāji (`cz.net.v1`) | Darbība, ārējo pakalpojumu limiti | Līdz dzēšanai | Stingri nepieciešams |
| Cache Storage: lietotnes faili, kartes un Mapillary flīzes, ārējo API atbildes | Darbība bez interneta | Līdz dzēšanai / nomaiņai | Stingri nepieciešams |
| Cloudflare Access sīkdatne (testēšanas laikā); Turnstile | Piekļuve testa versijai; robotu aizsardzība | Pēc Cloudflare | LI (15-A) |

### Serverī (Supabase, Īrija)

| Dati | Tabula | Kāpēc | Cik ilgi | Kas redz | Pamats |
| --- | --- | --- | --- | --- | --- |
| Konta ID, izveides un pieteikšanās laiks | `auth.users` | Konts | Līdz dzēšanai; anonīms — 180 dienas bez lietošanas | Īpašnieks | L |
| E-pasts; Google: e-pasts, vārds, profila attēla adrese | `auth.users` | Konta saglabāšana | Līdz dzēšanai | Īpašnieks | L |
| Sesijas: IP adrese, pārlūks, laiks | Supabase Auth | Drošība | Līdz sesijas beigām | Īpašnieks | LI |
| Platformas žurnāli (API, datubāze — arī IP adrese) | Supabase | Drošība, darbība | 1 diena (Free); pieteikšanās žurnāls — īslaicīgi, saskaņā ar Supabase noteikumiem | Īpašnieks | LI |
| Piekrišanas (noteikumi, politika, brīvprātīgās funkcijas, atsaukumi) | `user_consents` | Pierādījums | Līdz dzēšanai | Īpašnieks | JP |
| Vārds, auto, tālrunis | `profiles`, `contacts` | Kopbraucieni | Līdz dzēšanai | Brauciena otra puse | L |
| Konta apvienošana: vecais → jaunais ID; pārcelšanas kods (jaucējvērtība) | `account_aliases`, `account_transfers` | Pieteikšanās esošā kontā | Līdz dzēšanai; kods — līdz derīguma beigām | Neviens | L |
| Darbību skaits („Mana statistika”) | `user_stat_counters` | Statistika lietotājam | Līdz dzēšanai | Pats | LI |
| Brauciena pieprasījums (no/uz, laiks, vietas, piezīme, maršruta garums un laiks) | `ride_requests` | Brauciens | Līdz dzēšanai; otram — minimāls ieraksts | Gaidot citi — ~1 km; pēc tam šoferis | L |
| Piedāvājumi, cenas, statusi; pēdējā vieta braucienā | `ride_offers` | Brauciens | Līdz dzēšanai | Brauciena puses | L |
| Čata ziņas | `ride_messages` | Saziņa | Līdz dzēšanai | Brauciena puses | L |
| Vērtējumi | `ride_ratings` | Uzticamība | Līdz dzēšanai (zvaigznes paliek bez identitātes) | Puses; vidējais — citi | L, LI |
| Ziņojumi par citu dalībnieku (K5) | `user_reports` | Drošība | 1 gads pēc izskatīšanas (SQL Nr. 57); neizskatīti — līdz izskatīšanai | Ziņotājs, īpašnieks | LI |
| Pārvadātāja licence | `driver_licences` | Licences pārbaude | Līdz noņemšanai / dzēšanai | Šoferis, īpašnieks | JP, L |
| Stripe konta numurs | `driver_accounts` | Izmaksas | Līdz dzēšanai | Īpašnieks | L |
| Neaizvērta Stripe konta ID pēc konta dzēšanas (slēgšanas rinda) | `account_closures` | Konta aizvēršana Stripe | Līdz aizvēršanai, ne ilgāk kā 90 dienas (`cz_cleanup`, SQL Nr. 66) | Īpašnieks | L |
| Maksājuma sesija, statuss, atmaksa | `ride_payments` | Maksājumi | Līdz dzēšanai; Stripe — pēc Stripe | Puses, īpašnieks | L, JP |
| Stripe notikumi | `stripe_events` | Sinhronizācija | 90 dienas | Īpašnieks | L |
| Ziņojums par notikumu uz ceļa (veids, vieta, virziens, laiks, konta ID) | `reports` | Brīdināt citus | Derīgums + 2 dienas | Citi — bez autora | LI |
| Atbilde „vēl ir / vairs nav” ar vietu, ātrumu, virzienu, precizitāti | `report_votes` | Pret viltotu vietu | Kopā ar ziņojumu | Neviens | L, LI |
| Garāmbraukšanas atzīme (A4): ziņojums, laiks, ātrums, virziens | `report_passes` (Nr. 50) | Jautāt pēc brauciena | 2 stundas | Neviens | LI |
| Monētu pāri (A6): atbildētājs, autors, ziņojums, laiks | `report_coin_pairs` (Nr. 51) | Pret monētu krāpšanu | 7 dienas | Neviens | LI |
| Maciņš: atlikums, uzticamība, sērija, laika josla, pēdējā vieta un laiks | `user_wallet` | Monētas, krāpšanas novēršana | Līdz dzēšanai | Pats (bez uzticamības) | L, LI |
| Monētu kustības, tēli | `coin_ledger`, `user_skins` | Monētas | Līdz dzēšanai | Pats; pirkumi — īpašnieks | L |
| Radars (Mapillary ID, vieta) | `radar_signs` | Kopīgs saraksts | Bez termiņa (nav personas datu) | Visi | LI |
| Kurš konts ziņoja par radaru | `radar_votes` | Viena balss kontam | 30 dienas | Neviens | LI |
| Kopienas zīmju pārbaude (B3): zīme, atbilde, vieta, laiks, uzticamība | `sign_checks` (Nr. 53) | Zīmju precizitāte | 12 mēneši | Neviens; kopsavilkums — visi | P, LI |
| Vietu pievienošana un apstiprināšana (brīvprātīga, sava piekrišana): vieta (nosaukums, veids, punkts, adrese), autors; atbildes | `user_places`, `user_place_votes` (Nr. 68) | Trūkstošas vietas meklēšanā; surogāta novēršana | Apstiprināta — kamēr kartē (pēc konta dzēšanas / atsaukšanas — bez autora); gaidoša 180 d., slēpta 1 g., noraidīta 90 d.; atbildes — kamēr vieta pastāv (laiks 2 d.); atsaucot — neapstiprinātās un atbildes dzēš | Vietu — visi (bez autora); autoru — neviens | P, LI |
| Ātruma mērījumi (bez konta ID) | `traffic_samples` | Sastrēgumu karte | 28 dienas | Visi — tikai ≥ 3 mērījumi | P |
| Mērījumu skaits pie konta | `traffic_quota` | Ierobežojums | 1 diena | Neviens | P |
| Tava vieta citu kartē (~150 m, virziens, tēls) | `user_presence` | „Rādīt mani citu kartē” | Citiem redzama 2 minūtes pēc pēdējā atjauninājuma; dzēš ne vēlāk kā pēc 10 minūtēm (tīrīšana ik 5 min ierakstiem > 5 min); apstājoties — uzreiz | Tuvumā braucošie | P |
| Vieta (~50 m) un brauciena sākums, redzot citus | `presence_viewers` | Pret izsekošanu | 10 minūtes | Neviens | L |
| Stāvēšanas zīmju foto (B1; vēl nedarbojas) | Edge Function → Vertex AI (ES) | Zīmju nolasīšana | Netiek glabāts; skaits — 1 diena | — | P |
| Kļūdu ziņojumi (bez personas datiem) | `client_errors` | Kļūdu labošana | 30 dienas | Īpašnieks | LI |
| Kopējā statistika (tikai skaitļi) | `stat_daily`, `cz_counters` | Pārskats | Bez termiņa | Īpašnieks | LI |
| Administratori | `app_admins`, `app_admin_pending` | Piekļuve | Līdz noņemšanai | Īpašnieks | LI |

Administrators (admin.html) redz: kļūdu ziņojumus, licences, ziņojumus par citiem dalībniekiem, monētu pirkumus (īss
konta ID), kopējo statistiku.

### Ārējie pakalpojumi

| Pakalpojums | Ko saņem (+ IP adresi) | Valsts | Loma |
| --- | --- | --- | --- |
| OpenFreeMap | Kartes flīzes (apgabals) | Neatkarīgs projekts | Neatkarīgs pārzinis |
| OpenStreetMap flīzes (`tile.openstreetmap.org`) | Flīzes, ja vektoru karte neielādējas | Apvienotā Karaliste | Neatkarīgs pārzinis |
| Photon (komoot) | Meklēšanas teksts, aptuvena vieta ~1 km; „Atrast tuvumā” — ~100 m | Vācija | Neatkarīgs pārzinis |
| Nominatim (OSMF) | Meklēšanas teksts (pēc „Meklēt”) | Apvienotā Karaliste | Neatkarīgs pārzinis |
| OSRM demo, FOSSGIS | Precīzs sākums un galamērķis | Vācija | Neatkarīgi pārziņi |
| Overpass (FOSSGIS; rezerve Private.coffee), OSM API | Kartes apgabals; ~100 m; maršruta līnija navigācijā | Vācija, Austrija, Apvienotā Karaliste | Neatkarīgi pārziņi |
| Mapillary (Meta) | Kartes apgabals | ASV | Neatkarīgs pārzinis |
| jsDelivr | Zīmju attēli | Polija | Neatkarīgs pārzinis |
| Open-Meteo | Vieta ~100 m | Šveice | Neatkarīgs pārzinis |
| Cloudflare (tīkls, Access, Turnstile) | IP, adrese, pārlūka dati; testētāja e-pasts | ASV | Apstrādātājs (DPA — 13-B) |
| GitHub Pages | IP, pieprasījums | ASV | Mitināšana |
| Supabase Pte. Ltd. | Visi servera dati; e-pasta vēstules | Singapūra; serveri Īrijā | Apstrādātājs (SCC — 19-B) |
| Stripe (Stripe Payments Europe) | Kartes dati; šofera e-pasts, vārds, konta ID; brauciena ID; atmaksas iemesls un atmaksātājs | Īrija / ASV | Neatkarīgs pārzinis |
| Google Cloud Vertex AI (B1; vēl nedarbojas) | Foto | ES galapunkts | Apstrādātājs |

### Android lietotne (`cc.growlab.celazimes`)

Capacitor apvalks, kas ielādē growlab.cc — tie paši dati un serveri. Atļaujas: ACCESS_FINE_LOCATION,
ACCESS_COARSE_LOCATION (GPS), FOREGROUND_SERVICE, FOREGROUND_SERVICE_LOCATION, WAKE_LOCK (navigācija ar izslēgtu
ekrānu, paziņojums „Navigācija fonā”), POST_NOTIFICATIONS, INTERNET. ACCESS_BACKGROUND_LOCATION netiek prasīta. Vieta
nāk no telefona atrašanās vietas pakalpojuma.

## 3. Obligātās prasības un kur tās izpildītas

| Prasība | Avots | Kur |
| --- | --- | --- |
| Termiņš, pamats, saņēmēji, nosūtīšana katram datu veidam | VDAR 13. pants | Politika — glabāšanas tabula, pakalpojumu saraksts |
| Vai datu sniegšana obligāta; automatizēti lēmumi | VDAR 13. panta 2. e, f | Politika — 1. un monētu punkts |
| Konta dzēšana lietotnē un bez lietotnes | Google Play | Politika — tiesības; publiska lapa (#33 + Cloudflare) |
| Data safety forma, priekšplāna servisa deklarācija | Google Play | Play konsole (īpašnieks) — sk. 4. daļu |
| Saziņas punkts, moderēšana, ziņošana par nelikumīgu saturu, pamatojums | DSA 11.–12., 14., 16.–17. pants | Noteikumi |
| Pakalpojuma sniedzēja adrese | E-komercijas direktīvas 5. pants | Noteikumi (adrese — pirms Play) |
| Komersants vai privātpersona; kārtošana | Patērētāju tiesību direktīvas 6.a pants | Noteikumi |
| Licencētiem pārvadātājiem: izmaiņas ≥ 15 dienas iepriekš, ierobežošanas iemesli, kārtošana, dati | P2B regula 2019/1150 | Noteikumi — atsevišķa sadaļa |

## 4. Google Play Data safety — atbildes (sagatavotas, aizpilda īpašnieks)

- Datus vāc: atrašanās vieta (precīza un aptuvena), personas informācija (e-pasts, vārds, tālrunis, lietotāja ID),
  ziņas (čats), lietotnes darbības (ziņojumi, vērtējumi, monētas), lietotnes informācija un veiktspēja (kļūdu
  ziņojumi), finanšu informācija (maksājumu vēsture — statuss, summa; kartes datus vāc Stripe), fotoattēli (B1 — kad
  darbosies; netiek glabāti).
- Datus kopīgo (trešās puses — neatkarīgi pārziņi): atrašanās vieta — karšu, meklēšanas, maršrutu un laikapstākļu
  pakalpojumi (lietotnes funkcionalitāte); maksājumu dati — Stripe.
- Šifrēti pārsūtīšanā: jā. Dzēšanas pieprasījums: jā (lietotnē un pa e-pastu).
- Nolūki: lietotnes funkcionalitāte, krāpšanas novēršana un drošība, konta pārvaldība. Reklāmas un analītikas nav.

## 5. Atgādinājumi (tagad neko nedarām)

- **Īsti maksājumi (PAY_LIVE).** Lietotne kļūst komerciāla: bezmaksas Open-Meteo ir tikai nekomerciālai lietošanai
  (risinājums sagatavots — Edge Function `weather` ar maksas atslēgu), OSRM demo serveris un Nominatim atļauj tikai
  nelielu lietošanu (to noteikumi). Pirms ieslēgšanas — pārbaudīt un, ja vajag, nomainīt.
- **Pirms publicēšanas jāaizpilda** politikā un noteikumos (LV / EN / RU) pārziņa / sniedzēja vārds („[tiks norādīts]”) un korespondences adrese („[tiks norādīta]”) — īpašnieks izlems: savs vārds vai SIA (17.12.2026). Tests run.js to atgādina.
- **Cloudflare** (īpašnieks): izņēmums politikas un noteikumu lapām (#33), paziņojums Access lapā (14-B), DPA (13-B).
- **Supabase** noteikumu un DPA kopijas (18).
