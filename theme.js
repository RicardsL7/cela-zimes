// Gaišais / tumšais režīms visai lietotnei (karte + paneļi), 29.11.2026.
// Izvēles (iestatījumi → Kartes attēlojums → Tumšais režīms):
//   'auto'   — pēc saules: tumšs no saulrieta līdz saullēktam tavā vietā (pēdējā zināmā; ja nav — Rīga). Precīzāk nekā pēc
//              pulksteņa vai laika joslas: ziemā Latvijā tumšs jau ~16:00, vasarā gaišs līdz ~22:20.
//   'light' / 'dark' — vienmēr; 'system' — kā telefonā (prefers-color-scheme).
// Ielādējas <head> pirms CSS lietošanas, lai lapa uzreiz zīmējas pareizajā krāsā (nav balta „zibsnīšana” naktī).
// Rezultāts: <html data-theme="dark|light">, <meta name="theme-color">; notikums window 'cz-theme' (detail: { theme, pref }).
(function (root) {
  const KEY = 'cz.theme', LOC = 'cz.sunLoc';
  const RIGA = { lat: 56.95, lng: 24.11 };
  // Z2: bez zināmas vietas — pēc ierīces laika joslas (Europe/Riga → Rīga, kā līdz šim; citur garums pēc UTC nobīdes,
  // platums ±40 pēc puslodes) — lai saulriets nav „Rīgas” Tokijā vai Ņujorkā. Precīzāk — geo.js czGuessHome (ar tz-lookup).
  function homeGuess(tz, offsetMin) {
    try { if (tz === undefined) tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch { tz = ''; }
    if (!tz || tz === 'Europe/Riga') return RIGA;
    if (offsetMin === undefined) offsetMin = new Date().getTimezoneOffset();
    const south = /^(Australia|Antarctica)\/|^Pacific\/(Auckland|Chatham|Fiji|Tongatapu|Apia|Noumea|Efate)|^America\/(Sao_Paulo|Argentina|Santiago|Montevideo|Asuncion|Lima|La_Paz)|^Africa\/(Johannesburg|Maputo|Harare|Windhoek|Lusaka|Luanda)|^Indian\/(Mauritius|Reunion|Antananarivo)/.exec(tz);
    let lng = -offsetMin / 4; lng = ((((lng + 180) % 360) + 360) % 360) - 180;
    return { lat: south ? -30 : 40, lng };
  }
  const PREFS = ['auto', 'light', 'dark', 'system'];
  const COLORS = { dark: '#0f1621', light: '#eef1f5' };
  const rad = Math.PI / 180;

  // Saules augstums virs horizonta (grādos) — NOAA / Astronomical Almanac saīsinātā formula (precizitāte ~1 min Latvijā)
  function sunAltitude(date, lat, lng) {
    const d = date.getTime() / 86400000 - 10957.5;                    // dienas kopš J2000.0 (2000-01-01 12:00 UTC)
    const g = (357.529 + 0.98560028 * d) * rad;                        // vidējā anomālija
    const q = 280.459 + 0.98564736 * d;                                // vidējā garuma
    const L = (q + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g)) * rad; // ekliptikas garums
    const e = (23.439 - 0.00000036 * d) * rad;                         // ekliptikas slīpums
    const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L));
    const dec = Math.asin(Math.sin(e) * Math.sin(L));
    const gmst = ((18.697374558 + 24.06570982441908 * d) % 24 + 24) % 24;
    const H = (gmst * 15 + lng) * rad - ra;                            // stundu leņķis
    return Math.asin(Math.sin(lat * rad) * Math.sin(dec) + Math.cos(lat * rad) * Math.cos(dec) * Math.cos(H)) / rad;
  }
  // Saullēkts / saulriets = augšmala pie horizonta ar refrakciju (−0,833°)
  const HORIZON = -0.833;
  function isNight(date, lat, lng) { return sunAltitude(date, lat, lng) < HORIZON; }

  // Šīs dienas (vietējā laikā) saullēkts un saulriets: { rise, set } (Date vai null — polārā diena / nakts)
  // Z5: diena — vietas (saules) diena pēc garuma, nevis ierīces pusnakts (Tokijas saulriets, skatoties no Rīgas telefona)
  function sunTimes(date, lat, lng) {
    const sh = lng / 15 * 3600000, loc = new Date(new Date(date).getTime() + sh);
    const day = new Date(Date.UTC(loc.getUTCFullYear(), loc.getUTCMonth(), loc.getUTCDate()) - sh);
    let rise = null, set = null, prev = isNight(day, lat, lng);
    for (let m = 5; m <= 1440; m += 5) {
      const t = new Date(day.getTime() + m * 60000), n = isNight(t, lat, lng);
      if (n !== prev) {
        let lo = t.getTime() - 300000, hi = t.getTime();                // precizē līdz ~1 min (bisekcija)
        while (hi - lo > 30000) { const mid = (lo + hi) / 2; if (isNight(new Date(mid), lat, lng) === prev) lo = mid; else hi = mid; }
        const at = new Date(Math.round(hi / 60000) * 60000);
        if (prev && !rise) rise = at; else if (!prev && !set) set = at;
        prev = n;
      }
    }
    return { rise, set };
  }

  const ls = {
    get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* privātais režīms */ } },
  };
  const mq = root.matchMedia ? root.matchMedia('(prefers-color-scheme: dark)') : null;

  function normPref(p) { return PREFS.includes(p) ? p : 'auto'; }
  function sunLoc() {
    const l = ls.get(LOC);
    return l && Number.isFinite(l.lat) && Number.isFinite(l.lng) ? l : homeGuess();
  }
  // Kurš režīms ir spēkā (tīra funkcija — testiem): opts { date, lat, lng, systemDark }
  function resolve(pref, opts = {}) {
    pref = normPref(pref);
    if (pref === 'light' || pref === 'dark') return pref;
    if (pref === 'system') return opts.systemDark ? 'dark' : 'light';
    const l = Number.isFinite(opts.lat) ? opts : RIGA;
    return isNight(opts.date || new Date(), l.lat, l.lng) ? 'dark' : 'light';
  }

  const api = {
    pref: normPref(ls.get(KEY)),
    current: null,
    sunAltitude, isNight, sunTimes, resolve, RIGA, homeGuess,
    // Pārrēķina un, ja mainījies, piemēro (html, meta) un paziņo
    refresh() {
      const l = sunLoc();
      const t = resolve(api.pref, { date: new Date(), lat: l.lat, lng: l.lng, systemDark: !!(mq && mq.matches) });
      const doc = root.document;
      if (doc && doc.documentElement) {
        doc.documentElement.setAttribute('data-theme', t);
        const meta = doc.querySelector('meta[name="theme-color"]');
        if (meta) meta.setAttribute('content', COLORS[t]);
      }
      if (t !== api.current) {
        const was = api.current;
        api.current = t;
        if (was && root.dispatchEvent) {
          try { root.dispatchEvent(new CustomEvent('cz-theme', { detail: { theme: t, pref: api.pref } })); } catch { /* vecs pārlūks */ }
        }
      }
      return t;
    },
    set(pref) {
      api.pref = normPref(pref);
      ls.set(KEY, api.pref);
      api.refresh();
      try { root.dispatchEvent(new CustomEvent('cz-theme-pref', { detail: { pref: api.pref, theme: api.current } })); } catch { /* */ }
    },
    // Atrašanās vieta saules aprēķinam (noapaļota ~10 km — privātumam pietiek, saulei arī)
    setLocation(lat, lng) {
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
      const l = { lat: Math.round(lat * 10) / 10, lng: Math.round(lng * 10) / 10 }, o = ls.get(LOC);
      if (!o || o.lat !== l.lat || o.lng !== l.lng) { ls.set(LOC, l); api.refresh(); }
    },
    // Teksts iestatījumiem: šodienas saullēkts un saulriets
    todaySun() { const l = sunLoc(); return sunTimes(new Date(), l.lat, l.lng); },
  };
  root.czTheme = api;
  if (typeof document !== 'undefined') {
    api.refresh();
    setInterval(() => api.refresh(), 60000);                          // saulriets / saullēkts — pārslēdzas pats
    document.addEventListener('visibilitychange', () => { if (!document.hidden) api.refresh(); });
    if (mq && mq.addEventListener) mq.addEventListener('change', () => api.refresh());
  }
  if (typeof module !== 'undefined') module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
