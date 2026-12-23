// Ceļa Zīmes — valstu noteikumi (globālais audits, 3. posms, 29.11.2026). Izmanto country.js → czCountryRules(code).
//
// LIKUMS: šeit raksta TIKAI to, kas pārbaudīts avotā (sources: nosaukums, saite, pārbaudes datums). Avots ir oficiāls
// (likums, ministrija, policija, parlaments) vai — tikai legal laukiem — sekundārs (autoklubs, prese; atzīmē quality:
// 'secondary'; īpašnieka lēmums V3, 11.12.2026). Ja nevar pārbaudīt — valsti neieraksta (tā paliek „unknown” → _default,
// droša uzvedība). Jaunas valsts pievienošana = jauns ieraksts šajā failā + tests (tests/run.js), bez koda izmaiņām.
//
// Lauki:
//   status   'verified' — visi lauki pārbaudīti · 'partial' — daļa (pārējie no _default) · 'unknown'
//   speed    defaults { urban, rural, living } km/h — likumā noteiktie, ja nav zīmes (rāda tikai kā aptuvenus);
//            osmTypes — OSM maxspeed / maxspeed:type vērtības šai valstij (piem. 'LV:urban') → km/h
//   parking  attālumi (m), kuros bez zīmes aizliegts apstāties / stāvēt, un atsauces uz likuma punktiem
//   legal    speedCameraAlerts — radaru / ātruma kameru brīdinājumi; policeAlerts — policijas kontroļu brīdinājumi:
//            'allowed' | 'restricted' (likums ļauj tos aizliegt vietās / laikos, ko lietotne nevar zināt) | 'forbidden' | 'unknown'.
//            'restricted' un 'forbidden' → lietotne tos nerāda, neziņo un nedalās (K5, country.js czEnforcementAllowed).
//            V3 (11.12.2026): policiju rāda TIKAI 'allowed' (nezināms / nav pārbaudīts → nerāda; serveris — migrācija Nr. 54,
//            dati: node tools/build-police-regions.mjs); radarus rāda visur, izņemot 'restricted' / 'forbidden'.
//            policeTerritories — atkarīgās teritorijas (borders.json kods), uz kurām attiecas tas pats policijas statuss;
//            citas teritorijas (piem. GB aizjūras) policiju nerāda, jo to likumi nav pārbaudīti ·
//            policeReview — datums, līdz kuram statuss jāpārbauda vēlreiz (piem. ES: DGT gatavo aizliegumu) ·
//            ridePayments: vai „Braukt kopā” maksas braucieni lietotnē atļauti (tikai pārbaudītām valstīm)
//   money    currency (ISO 4217) maksājumiem
//   reportAsk A4: kad jautāt par citu ziņojumiem (tikai pēc brauciena) — sk. _default
// Braukšanas puse un ātruma vienība nāk no robežu datiem (data/borders.json), te tās vajag tikai, ja jālabo.
const CZ_COUNTRY_DATA = {
  // Nezināma valsts: nekas netiek pieņemts. Ātruma noklusējumu nav (rāda tikai zīmes / OSM tiešās vērtības), stāvēšanas
  // attālumi — tikai brīdinājumi (parking.js PK_RULES_GENERIC), maksas braucienu nav, radaru brīdinājumi — kā līdz šim,
  // policijas ziņojumu nav (V3).
  _default: {
    status: 'unknown',
    speed: { defaults: null, osmTypes: null },
    parking: null,
    legal: { speedCameraAlerts: 'unknown', policeAlerts: 'unknown', ridePayments: false },
    money: null,
    sources: [],
    // A4 (īpašnieka lēmums 10.12.2026; lietotnes noteikums, nevis likums): par citu ziņojumiem jautā tikai pēc brauciena —
    // stāv ≥ stopS s vai navigācija pabeigta (afterNavEnd), ≤ windowMin min pēc garāmbraukšanas (serveris: ≤ 60), ≤ maxRow
    // pēc kārtas, starp jautājumiem stāvot ≥ gapS s. Valstij var ierakstīt savu (piem. stingrāku), reports.js reportAskRules.
    reportAsk: { stopS: 120, afterNavEnd: true, windowMin: 60, maxRow: 3, gapS: 120 },
  },

  LV: {
    status: 'verified',
    name: 'Latvija',
    checked: '2026-11-29',
    sources: [
      { title: 'MK noteikumi Nr. 279 „Ceļu satiksmes noteikumi” (ātrumi — 101. p., grozījumi līdz 24.03.2026; ātruma zīmes darbības zona — 269. p.; apstāties / stāvēt aizliegts — 121., 122. p.)',
        url: 'https://likumi.lv/ta/id/274865' },
      { title: 'CSN 225.2 — aizliegts lietot ierīces, kas uztver ātruma mērītāju signālus vai traucē to darbību (V3: lietotnes ar kameru datubāzi un ziņojumi par policiju nav aizliegti)',
        url: 'https://likumi.lv/ta/id/274865' },
    ],
    speed: {
      // 101. p.: apdzīvotās vietās 50 km/h; ārpus apdzīvotām vietām 90 km/h; dzīvojamās zonās, pagalmos, DUS un stāvvietās 20 km/h
      defaults: { urban: 50, rural: 90, living: 20 },
      osmTypes: { 'LV:urban': 50, 'LV:rural': 90, 'LV:living_street': 20 },
      cite: 'CSN 101',
      // 269. p.: 323. zīmes darbība — no zīmes līdz tuvākajam krustojumam aiz tās; ja krustojuma nav — līdz 520. / 556. zīmei;
      // 323. zīme pirms apdzīvotas vietas — līdz 519. / 555. zīmei. Nebeidzas pie izbrauktuvēm no blakusteritorijas (pagalms,
      // stāvvieta, DUS) un pie lauku / meža ceļiem. (Audits 09.12.2026, K1.)
      signZone: 'junction',
    },
    parking: {
      // 121.5 — gājēju pārejas ±5 m; 121.6 — krustojums 5 m; 121.7 — 25 m pirms un 10 m aiz 541./542. zīmes (pieturas);
      // 122.1 — dzelzceļa pārbrauktuve: apdzīvotās vietās 50 m (ārpus — 100 m; lietotne pagaidām lieto 50 m, kā līdz šim);
      // 121.3 — tilti, estakādes; 121.2 — tuneļi
      crossing: 5, junction: 5, stopBefore: 25, stopAfter: 10, rail: 50, bridge: true, tunnel: true,
      cite: { crossing: ' (CSN 121.5)', onCrossing: ' (CSN 121.5)', junction: ' (CSN 121.6)', stop: ' (CSN 121.7)', rail: ' (CSN 122.1)', bridge: ' (CSN 121.3)', tunnel: ' (CSN 121.2)' },
    },
    // V3: CSN 225.2 aizliedz tikai ierīces, kas uztver radara signālus vai traucē mērījumus; lietotnes un ziņojumi — nav aizliegti
    // Braucieni → „Taksis”: tikai, kur lietotnē ir licencētu pārvadātāju pārbaude (ATD speciālā atļauja; serveris — Nr. 58)
    legal: { ridePayments: true, taxiLicence: true, speedCameraAlerts: 'allowed', policeAlerts: 'allowed' },
    money: { currency: 'EUR' },
  },

  // ---- K5: valstis, kur radaru / policijas brīdinājumi pārbaudīti oficiālā avotā (status 'partial' — pārbaudīts tikai legal) ----
  DE: {
    status: 'partial',
    name: 'Deutschland',
    checked: '2026-11-29',
    sources: [
      { title: 'StVO § 23 Abs. 1c — vadītājs nedrīkst lietot ierīci (arī citas ierīces funkciju), kas rāda vai traucē satiksmes uzraudzību (Radarwarngeräte)',
        url: 'https://www.gesetze-im-internet.de/stvo_2013/__23.html' },
    ],
    legal: { speedCameraAlerts: 'forbidden', policeAlerts: 'forbidden' },
  },
  FR: {
    status: 'partial',
    name: 'France',
    checked: '2026-11-29',
    sources: [
      { title: 'Code de la route R413-15 V (Décret n° 2012-3) — aizliegtas ierīces, kas brīdina vai informē par kontroles iekārtu atrašanās vietu',
        url: 'https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000025111528/' },
      { title: 'Code de la route L130-11 — iestāde var aizliegt navigācijas lietotnēm pārraidīt lietotāju ziņas par kontrolēm (līdz 2 / 12 h, 2 / 10 km)',
        url: 'https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000044360747' },
    ],
    legal: { speedCameraAlerts: 'forbidden', policeAlerts: 'restricted' },
  },
  CH: {
    status: 'partial',
    name: 'Schweiz / Suisse / Svizzera',
    checked: '2026-11-29',
    sources: [
      { title: 'SVG Art. 98a — aizliegtas ierīces un publiski brīdinājumi par satiksmes kontrolēm (arī stacionārām ātruma kamerām)',
        url: 'https://www.fedlex.admin.ch/eli/cc/1959/679_705_685/de' },
      { title: 'ASTRA „GPS-Geräte in Fahrzeugen” — brīdinājumi par mobilām un stacionārām ātruma mērīšanas vietām aizliegti',
        url: 'https://www.astra.admin.ch/dam/astra/de/dokumente/fahrzeuge/gps-geraete_in_fahrzeugen.pdf.download.pdf/gps-geraete_in_fahrzeugen.pdf' },
    ],
    legal: { speedCameraAlerts: 'forbidden', policeAlerts: 'forbidden' },
  },
  // ---- V3 (11.12.2026, īpašnieka lēmumi): radaru un policijas statuss pa valstīm (avoti — katrā ierakstā; juristam — docs/JURISTAM.md) ----
  LI: {
    status: 'partial', name: 'Liechtenstein', checked: '2026-12-11',
    sources: [
      { title: 'Strassenverkehrsgesetz (SVG) — Lihtenšteina pārņem Šveices SVG noteikumus (arī Art. 98a par brīdinājumiem par kontrolēm)', url: 'https://www.gesetze.li/chrono/pdf/1960003000' },
    ],
    legal: { speedCameraAlerts: 'forbidden', policeAlerts: 'forbidden' },
  },
  // Neskaidrs → 'restricted' (nerāda ne radarus, ne policiju)
  NO: {
    status: 'partial', name: 'Norge', checked: '2026-12-11',
    sources: [
      { title: 'Samferdselsdepartementet 28.02.2025 — vegtrafikkloven § 13a aizliedz detektorus; ierosina aizliegt arī lietotņu brīdinājumus par kontrolēm (likums nav pieņemts)', url: 'https://www.regjeringen.no/no/aktuelt/vil-forby-varsling-av-trafikkontroller/id3090084/' },
    ],
    legal: { speedCameraAlerts: 'restricted', policeAlerts: 'restricted' },
  },
  BE: {
    status: 'partial', name: 'België / Belgique', checked: '2026-12-11',
    sources: [
      { title: 'ADAC „Radarwarner” — Beļģijā atļauti tikai vispārīgi bīstamo vietu brīdinājumi, tieši radaru brīdinājumi aizliegti', url: 'https://www.adac.de/verkehr/recht/verkehrsvorschriften-deutschland/radarwarner', quality: 'secondary' },
      { title: 'Belga 2025 — policijas kontroļu ziņošana lietotnēs ir juridiski pelēkā zonā', url: 'https://www.belganewsagency.eu/new-app-maps-drink-driving-checkpoints-in-flanders-highlighting-legal-grey-area', quality: 'secondary' },
    ],
    legal: { speedCameraAlerts: 'restricted', policeAlerts: 'restricted' },
  },
  IE: {
    status: 'partial', name: 'Ireland', checked: '2026-12-11',
    sources: [
      { title: 'S.I. No. 50/1991 Road Traffic (Speed Meter Detectors) Regulations — aizliegtas ierīces, kas norāda uz mērītāju klātbūtni; par lietotnēm avoti pretrunīgi', url: 'https://www.irishstatutebook.ie/1991/en/si/0050.html' },
    ],
    legal: { speedCameraAlerts: 'restricted', policeAlerts: 'restricted' },
  },
  PL: {
    status: 'partial', name: 'Polska', checked: '2026-12-11',
    sources: [
      { title: 'Prawo o ruchu drogowym art. 66 ust. 4 pkt 4 — aizliegta ierīce, kas informē par kontroles iekārtu darbību (interpretācija strīdīga)', url: 'https://motoryzacja.interia.pl/porady/news-czy-mozna-miec-antyradar-w-samochodzie-a-policja-moze-go-wyk,nId,6232992', quality: 'secondary' },
    ],
    legal: { speedCameraAlerts: 'restricted', policeAlerts: 'restricted' },
  },
  PT: {
    status: 'partial', name: 'Portugal', checked: '2026-12-11',
    sources: [
      { title: 'Código da Estrada art. 84.º n.º 3 — aizliegtas ierīces, kas atklāj radaru klātbūtni (vai attiecas uz lietotnēm — neskaidrs)', url: 'https://www.noticiasaominuto.com/auto/2032695/aparelho-que-contraria-radares-a-venda-na-internet-e-considerado-ilegal', quality: 'secondary' },
    ],
    legal: { speedCameraAlerts: 'restricted', policeAlerts: 'restricted' },
  },
  CY: {
    status: 'partial', name: 'Κύπρος / Kıbrıs', checked: '2026-12-11',
    sources: [
      { title: 'Cyprus Mail 08.10.2023 — ministrs: sodi par brīdinājumiem netiek plānoti; policija pret', url: 'https://cyprus-mail.com/2023/10/08/no-penalties-planned-for-drivers-who-warn-of-speed-checks', quality: 'secondary' },
      { title: 'Politis 2026 — pēc ES tiesas sprieduma C-190/24 Kipra apsver ierobežojumus', url: 'https://en.politis.com.cy/life/tech/1019403/cyprus-weighs-limits-on-real-time-police-alerts-after-eu-court-ruling', quality: 'secondary' },
    ],
    legal: { speedCameraAlerts: 'restricted', policeAlerts: 'restricted' },
  },
  // Radari atļauti, policija — nav pārbaudīts (nerāda)
  AT: {
    status: 'partial', name: 'Österreich', checked: '2026-12-11',
    sources: [
      { title: 'BMI SIAK-Journal 1/2021 — KFG § 98a aptver blokētājus, ne „bloße Warngeräte”', url: 'https://www.bmi.gv.at/104/wissenschaft_und_forschung/siak-journal/siak-journal-ausgaben/jahrgang_2021/files/denk_1_2021.pdf' },
    ],
    legal: { speedCameraAlerts: 'allowed', policeAlerts: 'unknown' },
  },
  // Audits 21.12 Nr. 6 (īpašnieka lēmums 22.12.2026): EE — radari 'allowed' (likums aizliedz tikai detektorus; policijai pirms
  // mobilajām kamerām jāliek brīdinājuma zīmes); policija — nepārbaudīta (V3 saraksts nemainās), TR / RU / BY — nav datos.
  EE: {
    status: 'partial', name: 'Eesti', checked: '2026-12-22',
    sources: [
      { title: 'Harju Maakohus 4-25 (riigiteataja.ee) — LS § 73 lg 8: sõidukis ei tohi olla kiirusmõõteseadet avastavat või häirivat seadet (aizliegti tikai detektori)', url: 'https://www.riigiteataja.ee/public-api/api/v1/kohtuteave/kohtulahendid/415727018/file' },
      { title: 'ERR 02.08.2026 — no 01.08.2026 policijai pirms mobilajām ātruma kamerām jāliek brīdinājuma zīmes', url: 'https://news.err.ee/1610100766/warning-signs-now-required-before-mobile-speed-cameras-in-estonia', quality: 'secondary' },
    ],
    legal: { speedCameraAlerts: 'allowed', policeAlerts: 'unknown' },
  },
  FI: {
    status: 'partial', name: 'Suomi', checked: '2026-12-11',
    sources: [
      { title: 'Eduskunta LiVM 3/1998 — aizliegti radaru detektori (paljastinlaitteet)', url: 'https://www.eduskunta.fi/valtiopaivaasiakirjat/LiVM+3/1998' },
      { title: 'ADAC „Radarwarner” — Somijā POI / kameru lietotnes atļautas', url: 'https://www.adac.de/verkehr/recht/verkehrsvorschriften-deutschland/radarwarner', quality: 'secondary' },
    ],
    legal: { speedCameraAlerts: 'allowed', policeAlerts: 'unknown' },
  },
  IT: {
    status: 'partial', name: 'Italia', checked: '2026-12-11',
    sources: [
      { title: 'Polizia Moderna (Polizia di Stato) — CdS art. 45 c. 9-bis neaptver GPS datubāzes', url: 'https://poliziamoderna.poliziadistato.it/articolo/pdf/56c49128228b9918137097' },
    ],
    legal: { speedCameraAlerts: 'allowed', policeAlerts: 'unknown' },
  },
  SK: {
    status: 'partial', name: 'Slovensko', checked: '2026-12-11',
    sources: [
      { title: 'noviny.sk — policijas viceprezidents: aizliegti antiradari (zákon 8/2009)', url: 'https://www.noviny.sk/krimi/154296-milovnikom-rychlej-jazdy-nepomoze-ani-antiradar', quality: 'secondary' },
      { title: 'startitup.sk — brīdinājumi par radariem lietotnēs Slovākijā legāli', url: 'https://www.startitup.sk/?p=1154611', quality: 'secondary' },
    ],
    legal: { speedCameraAlerts: 'allowed', policeAlerts: 'unknown' },
  },
  AU: {
    status: 'partial', name: 'Australia', checked: '2026-12-11',
    sources: [
      { title: 'carsales — radaru detektori aizliegti visos štatos; Kvīnslendā ierosināts aizliegt komerciālus RBT brīdinājumus', url: 'https://www.carsales.com.au/editorial/details/motorist-alerts-banned-2184/', quality: 'secondary' },
    ],
    legal: { speedCameraAlerts: 'allowed', policeAlerts: 'unknown' },
  },
  // Radari un policija atļauti (īpašnieka lēmums 1: likums pārbaudīts, aizlieguma nav)
  LT: {
    status: 'partial', name: 'Lietuva', checked: '2026-12-11',
    sources: [
      { title: 'KET 233 aizliedz tikai mērījumus traucējošas ierīces; policija tiesā: detektori nav aizliegti', url: 'https://reidasofficial.lt/?p=145508', quality: 'secondary' },
    ],
    legal: { speedCameraAlerts: 'allowed', policeAlerts: 'allowed' },
  },
  SE: {
    status: 'partial', name: 'Sverige', checked: '2026-12-11',
    sources: [
      { title: 'Lag (1988:15) om förbud mot radarvarnare — aizliegtas tikai ierīces, kas uztver radara viļņus', url: 'https://lagen.nu/1988:15', quality: 'secondary' },
    ],
    legal: { speedCameraAlerts: 'allowed', policeAlerts: 'allowed' },
  },
  NL: {
    status: 'partial', name: 'Nederland', checked: '2026-12-11',
    sources: [
      { title: 'ANWB — aizliegti tikai jammeri / detektori; Flitsmeister, Waze legāli', url: 'https://www.anwb.nl/rechtshulp/op-vakantie/met-de-auto-op-reis/verbod-navigatie', quality: 'secondary' },
    ],
    legal: { speedCameraAlerts: 'allowed', policeAlerts: 'allowed' },
  },
  LU: {
    status: 'partial', name: 'Lëtzebuerg', checked: '2026-12-11',
    sources: [
      { title: 'Chambre des Députés, question parlementaire 62508 (2026) — lietotnes un ziņojumi par kontrolēm atļauti, detektori — nē', url: 'https://wdocs-pub.chd.lu/docs/exped/2026/03/QP_62508_1773239265957.pdf' },
    ],
    legal: { speedCameraAlerts: 'allowed', policeAlerts: 'allowed' },
  },
  CZ: {
    status: 'partial', name: 'Česko', checked: '2026-12-11',
    sources: [
      { title: 'top.cz — zákon 361/2000 § 3 (6) aizliedz tikai mērījumu traucējošas ierīces; Satiksmes ministrijas runasvīrs: ierobežojumi lietotnēm netiek gatavoti', url: 'https://www.top.cz/dopravni-aplikaci-v-zahranici-omezuji-a-trestaji-v-cr-se-opatreni-nechysta-ministerstvo-odpovedelo-na-dotaz-top-cz', quality: 'secondary' },
    ],
    legal: { speedCameraAlerts: 'allowed', policeAlerts: 'allowed' },
  },
  ES: {
    status: 'partial', name: 'España', checked: '2026-12-11',
    sources: [
      { title: 'Motorpasión — lietotnes legālas, aizliegti detektori; DGT gatavo aizliegumu policijas kontroļu brīdinājumiem', url: 'https://www.motorpasion.com/seguridad/te-puede-multar-dgt-avisar-radar-control-no-estan-intentando/amp', quality: 'secondary' },
    ],
    legal: { speedCameraAlerts: 'allowed', policeAlerts: 'allowed', policeTerritories: ['IC'], policeReview: '2027-06-11' },
  },
  GB: {
    status: 'partial', name: 'United Kingdom', checked: '2026-12-11',
    sources: [
      { title: 'Halfords — GPS kameru brīdinātāji legāli, aizliegti tikai jammeri', url: 'https://www.halfords.com/advice/technology/buyers-guides/camera-detectors-buyers-guide', quality: 'secondary' },
    ],
    legal: { speedCameraAlerts: 'allowed', policeAlerts: 'allowed' },
  },
  US: {
    status: 'partial', name: 'United States', checked: '2026-12-11',
    sources: [
      { title: 'speedcamerasuk.com — ASV štatu likumi attiecas uz detektoriem, lietotnes legālas', url: 'https://www.speedcamerasuk.com/international-speed-cameras.htm', quality: 'secondary' },
    ],
    legal: { speedCameraAlerts: 'allowed', policeAlerts: 'allowed' },
  },
  CA: {
    status: 'partial', name: 'Canada', checked: '2026-12-11',
    sources: [
      { title: 'Ontario Highway Traffic Act s. 79 — aizliegti ātruma mērītāju detektori (ne lietotnes)', url: 'https://www.ontario.ca/laws/statute/90h08/v88' },
      { title: 'recordinglaw.com — detektoru likumi pa provincēm', url: 'https://www.recordinglaw.com/canada/driving-laws/radar-detector-laws-canada/', quality: 'secondary' },
    ],
    legal: { speedCameraAlerts: 'allowed', policeAlerts: 'allowed' },
  },
};
if (typeof module !== 'undefined') module.exports = { CZ_COUNTRY_DATA };
else if (typeof window !== 'undefined') window.CZ_COUNTRY_DATA = CZ_COUNTRY_DATA;
