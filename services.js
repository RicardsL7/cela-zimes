// B04: visu ārējo karšu servisu adreses vienā vietā.
// Šobrīd — bezmaksas publiskie serveri (lietotne nav komerciāla: bez maksas, maksājumi tikai testa režīmā).
// Pirms īstajiem maksājumiem (PAY_LIVE — lietotne kļūst komerciāla) šeit nomaina adreses uz maksas vai savu serveri;
// citur kodā nekas nav jāmaina. Plāns un cenas — README „Ārējie servisi: pāreja uz komerciālu lietošanu”.
// Ja maina serveri (host), tam jābūt arī index.html / index-gl.html CSP connect-src un netguard.js CZ_NET_POLICY.
const CZ_SERVICES = {
  // Maršruts automašīnai (OSRM API). Pirmais — galvenais; ja tas neatbild, saka „par daudz” vai ir pauzē pēc kļūmes
  // (netguard), lietotne jautā nākamajam. Abu noteikumi: ≤ 1 pieprasījums sekundē, bez masveida lietošanas,
  // atsauce uz OSM (iestatījumos „Par lietotni”). Maksas variants: GraphHopper / Stadia Maps vai savs OSRM.
  route: [
    'https://router.project-osrm.org/route/v1/driving/',
    'https://routing.openstreetmap.de/routed-car/route/v1/driving/',
  ],
  // Maršruts kājāmgājējam (OSRM API, FOSSGIS)
  routeFoot: 'https://routing.openstreetmap.de/routed-foot/route/v1/driving/',
  // Meklēšana: Photon (rakstot) un Nominatim (rezerve, tikai nospiežot „Meklēt” — Nominatim noteikumi)
  photon: 'https://photon.komoot.io',
  nominatim: 'https://nominatim.openstreetmap.org',
  // Ielu dati, zīmes, vietas (Overpass). B05: tikai ES serveri — atrašanās vietas vaicājumi nedrīkst iet uz valsti bez ES
  // pietiekamības lēmuma (agrākā rezerve maps.mail.ru, Krievija, izņemta).
  //   1) overpass-api.de — FOSSGIS e.V., Vācija. Noteikumi (OSM Wiki „Overpass API”): ≤ 10 000 vaicājumu / 1 GB dienā,
  //      bez paralēliem skriptiem, pēc 429 / 406 gaidīt ≥ 30 s, lietotni identificē User-Agent vai Referer.
  //   2) V6 (30.11.2026) rezerve visai pasaulei — overpass.private.coffee: Private.coffee (bezpeļņas biedrība, Austrija),
  //      serveri Vācijā (AS214139). Noteikumi: bez limitiem, bet „ierobežo vienlaicīgus pieprasījumus”, POST, iepriekš
  //      jāziņo par > 10 pieprasījumiem sekundē vai > 10 vienlaicīgiem; jēgpilns User-Agent; žurnālos saīsināts IP ≤ 48 h.
  //   Ievērošana: netguard.js — ≤ 2 vienlaicīgi un ≥ 1 s starp pieprasījumiem no ierīces katram serverim, pēc 429 / 503 pauze
  //   ≥ 30 s; vienādi vaicājumi vienlaikus — vienreiz; ~1 km šūnas kešā 3 dienas (app-osm-gl.js); rezervi jautā tikai, ja
  //   pirmais 4 s neatbild vai kļūdās (A13), ne abiem reizē. Pārlūks User-Agent mainīt neļauj — lietotni identificē Referer
  //   (index.html: strict-origin-when-cross-origin → „https://growlab.cc/”).
  //   Serveri citos kontinentos (piem. ovp.dresel.systems reģionālie punkti) NAV pievienoti: nav zināms uzturētājs un serveru
  //   valsts (B05 prasība). Savs serveris — README „Ārējie servisi”.
  overpass: ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter'],
  // Laikapstākļi. Bezmaksas Open-Meteo — tikai nekomerciālai lietošanai. Komerciāli: Supabase funkcija „weather”
  // (supabase/functions/weather — Open-Meteo atslēga tikai Supabase Secrets, nekad šeit), t.i.
  //   weather: 'https://pkqusuoicxmwcgwsrdqy.supabase.co/functions/v1/weather'
  weather: 'https://api.open-meteo.com/v1/forecast',
};

function czServiceHost(url) { const m = /^https?:\/\/([^/?#]+)/.exec(String(url)); return m ? m[1].toLowerCase() : ''; }
// Vai adrese ir mūsu Supabase funkcija (tad pieprasījumam vajag publisko anon atslēgu galvenē)
function czServiceIsOwn(url) { return /\.supabase\.co\/functions\/v1\//.test(url); }
// Serveru secība: pēc kārtas, bet tie, kam netguard pašlaik ir pauze pēc kļūmes, — beigās
function czServiceOrder(urls) {
  // czNetCooling — netguard.js funkcija (window.czNet citos skriptos aizsedz netguard.js iekšējais const czNet)
  const cooling = u => typeof czNetCooling === 'function' && czNetCooling(czServiceHost(u));
  return urls.filter(u => !cooling(u)).concat(urls.filter(u => cooling(u)));
}

// V7 (audits, īpašnieka lēmums 11.12.2026): ārējiem pakalpojumiem („Atrast tuvumā”, „Vai drīkstu stāvēt?”) — tikai aptuvena
// vieta: punkts piesaistīts 0,001° režģim (~100 m; privātuma politika, 2. punkts). Precīzā vieta paliek ierīcē (attālumi,
// kārtošana, kurā ielā / stāvlaukumā). CZ_COARSE_PAD_M — cik tālu precīzais punkts var būt no režģa punkta (pusdiagonāle
// ≤ 79 m); par tik palielina meklēšanas rādiusu, lai rezultātu kopa ietvertu visu, ko dotu precīzais vaicājums.
const CZ_COARSE_STEP = 0.001, CZ_COARSE_PAD_M = 80;
function czCoarse(lat, lng) {
  const r = v => Math.round(v / CZ_COARSE_STEP) * CZ_COARSE_STEP;
  return { lat: +r(lat).toFixed(3), lng: +r(lng).toFixed(3) };
}

if (typeof module !== 'undefined') module.exports = { CZ_SERVICES, czServiceHost, czServiceIsOwn, czServiceOrder, czCoarse, CZ_COARSE_PAD_M };
