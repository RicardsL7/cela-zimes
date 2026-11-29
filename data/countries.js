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
//   legal    speedCameraAlerts: 'allowed' | 'restricted' | 'forbidden' | 'unknown' (+ speedCameraSource) ·
//            ridePayments: vai „Braukt kopā” maksas braucieni lietotnē atļauti (tikai pārbaudītām valstīm)
//   money    currency (ISO 4217) maksājumiem
// Braukšanas puse un ātruma vienība nāk no robežu datiem (data/borders.json), te tās vajag tikai, ja jālabo.
const CZ_COUNTRY_DATA = {
  // Nezināma valsts: nekas netiek pieņemts. Ātruma noklusējumu nav (rāda tikai zīmes / OSM tiešās vērtības), stāvēšanas
  // attālumi — tikai brīdinājumi (parking.js PK_RULES_GENERIC), maksas braucienu nav, radaru brīdinājumi — kā līdz šim.
  _default: {
    status: 'unknown',
    speed: { defaults: null, osmTypes: null },
    parking: null,
    legal: { speedCameraAlerts: 'unknown', ridePayments: false },
    money: null,
    sources: [],
  },

  LV: {
    status: 'verified',
    name: 'Latvija',
    checked: '2026-11-29',
    sources: [
      { title: 'MK noteikumi Nr. 279 „Ceļu satiksmes noteikumi” (ātrumi — 101. p., grozījumi līdz 24.03.2026; apstāties / stāvēt aizliegts — 121., 122. p.)',
        url: 'https://likumi.lv/ta/id/274865' },
    ],
    speed: {
      // 101. p.: apdzīvotās vietās 50 km/h; ārpus apdzīvotām vietām 90 km/h; dzīvojamās zonās, pagalmos, DUS un stāvvietās 20 km/h
      defaults: { urban: 50, rural: 90, living: 20 },
      osmTypes: { 'LV:urban': 50, 'LV:rural': 90, 'LV:living_street': 20 },
      cite: 'CSN 101',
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
};
if (typeof module !== 'undefined') module.exports = { CZ_COUNTRY_DATA };
else if (typeof window !== 'undefined') window.CZ_COUNTRY_DATA = CZ_COUNTRY_DATA;
