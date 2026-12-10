// Ceļa Zīmes — valstu noteikumi (globālais audits, 3. posms, 29.11.2026). Izmanto country.js → czCountryRules(code).
//
// LIKUMS: šeit raksta TIKAI to, kas pārbaudīts oficiālā avotā (sources: nosaukums, saite, pārbaudes datums).
// Ja nevar pārbaudīt — valsti neieraksta (tā paliek „unknown” → _default, droša uzvedība). Jaunas valsts pievienošana =
// jauns ieraksts šajā failā + tests (tests/run.js), bez koda izmaiņām.
//
// Lauki:
//   status   'verified' — visi lauki pārbaudīti · 'partial' — daļa (pārējie no _default) · 'unknown'
//   speed    defaults { urban, rural, living } km/h — likumā noteiktie, ja nav zīmes (rāda tikai kā aptuvenus);
//            osmTypes — OSM maxspeed / maxspeed:type vērtības šai valstij (piem. 'LV:urban') → km/h
//   parking  attālumi (m), kuros bez zīmes aizliegts apstāties / stāvēt, un atsauces uz likuma punktiem
//   legal    speedCameraAlerts — radaru / ātruma kameru brīdinājumi; policeAlerts — policijas kontroļu brīdinājumi:
//            'allowed' | 'restricted' (likums ļauj tos aizliegt vietās / laikos, ko lietotne nevar zināt) | 'forbidden' | 'unknown'.
//            'restricted' un 'forbidden' → lietotne tos nerāda, neziņo un nedalās (K5, country.js czEnforcementAllowed) ·
//            ridePayments: vai „Braukt kopā” maksas braucieni lietotnē atļauti (tikai pārbaudītām valstīm)
//   money    currency (ISO 4217) maksājumiem
//   reportAsk A4: kad jautāt par citu ziņojumiem (tikai pēc brauciena) — sk. _default
// Braukšanas puse un ātruma vienība nāk no robežu datiem (data/borders.json), te tās vajag tikai, ja jālabo.
const CZ_COUNTRY_DATA = {
  // Nezināma valsts: nekas netiek pieņemts. Ātruma noklusējumu nav (rāda tikai zīmes / OSM tiešās vērtības), stāvēšanas
  // attālumi — tikai brīdinājumi (parking.js PK_RULES_GENERIC), maksas braucienu nav, radaru brīdinājumi — kā līdz šim.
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
    legal: { ridePayments: true },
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
};
if (typeof module !== 'undefined') module.exports = { CZ_COUNTRY_DATA };
else if (typeof window !== 'undefined') window.CZ_COUNTRY_DATA = CZ_COUNTRY_DATA;
