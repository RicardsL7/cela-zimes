// Ceļa Zīmes — ģeometrija visai Zemei (globālais audits, 3. posms, 29.11.2026).
// • Garums vienmēr [-180, 180) — MapLibre, pagriežot pasauli, dod arī 181°, -190° u.tml.
// • Apgabals, kas šķērso antimeridiānu (Fidži, Čukotka): sadala divos, katrs ar w ≤ e — Overpass, flīzes un serveris to saprot.
// • Attālums: haversine (precīzs arī augstos platuma grādos un pāri antimeridiānam).
function czNormLng(lng) { return ((((lng + 180) % 360) + 360) % 360) - 180; }
// [s, w, n, e] (w un e var būt ārpus ±180 vai w > e) → [[s, w, n, e], …] ar -180 ≤ w ≤ e ≤ 180
function czBboxSplit(b) {
  const s = Math.max(-90, b[0]), n = Math.min(90, b[2]);
  let span = b[3] - b[1];
  if (span < 0) span += 360;                       // w > e — apgabals jau iet pāri antimeridiānam
  if (span >= 360) return [[s, -180, n, 180]];
  const W = czNormLng(b[1]), E = W + span;
  if (E <= 180) return [[s, W, n, E]];
  return [[s, W, n, 180], [s, -180, n, E - 360]];
}
// Audits 21.12 Nr. 1: apgabals, ko sūta MŪSU serverim (ziņojumi, sastrēgumi), — malas piesaistītas režģim UZ ĀRU (step°,
// noklusēti 0,01° ≈ 1 km). Apgabals tikai paplašinās (neviens rezultāts nepazūd), bet malas vairs neatklāj precīzu vietu:
// karte seko braucējam, tāpēc agrāk apgabala centrs bija tieši GPS punkts (4 zīmes aiz komata).
const CZ_GRID_STEP = 0.01;
function czGridBox(b, step = CZ_GRID_STEP) {
  const d = Math.max(0, Math.round(-Math.log10(step)) + 1), f = v => +v.toFixed(d);
  const lo = v => f(Math.floor(v / step + 1e-9) * step), hi = v => f(Math.ceil(v / step - 1e-9) * step);
  return [Math.max(-90, lo(b[0])), lo(b[1]), Math.min(90, hi(b[2])), hi(b[3])];
}
// Audits 21.12 Nr. 16: garumu kopas robežas pa īsāko loku (maršruts pāri antimeridiānam: 179,9 → -179,9 nav „visa pasaule”).
// → [w, e]; e var būt > 180 (tad czBboxSplit sadala divos)
function czLngBounds(lngs) {
  if (!lngs || !lngs.length) return null;
  let prev = lngs[0], w = prev, e = prev;
  for (let i = 1; i < lngs.length; i++) {
    let x = lngs[i];
    while (x - prev > 180) x -= 360;
    while (x - prev < -180) x += 360;
    if (x < w) w = x; if (x > e) e = x; prev = x;
  }
  if (w >= -180 && w < 180) return [w, e];            // jau robežās — bez czNormLng peldošā punkta trokšņa
  const W = czNormLng(w);
  return [W, W + (e - w)];
}
function czHaversine(lat1, lng1, lat2, lng2) {
  const R = 6371008.8, r = Math.PI / 180, dLat = (lat2 - lat1) * r, dLng = czNormLng(lng2 - lng1) * r;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

// Z2: aptuvenā vieta bez GPS — pēc ierīces laika joslas (nevis vienmēr Rīga). Europe/Riga → Rīgas centrs (kā līdz šim).
// Ar tz-lookup: 2° režģī atrod joslas apgabalu un ņem tā viduspunktu (garumam — apļa vidējais, pāri antimeridiānam pareizi).
// Bez tā / josla nav atrasta — garums pēc UTC nobīdes, platums ±40 (dienvidu puslodes joslām −30). → { lat, lng, zoom, guess }
const CZ_SOUTH_TZ = /^(Australia|Antarctica)\/|^Pacific\/(Auckland|Chatham|Fiji|Tongatapu|Apia|Noumea|Efate)|^America\/(Sao_Paulo|Argentina|Santiago|Montevideo|Asuncion|Lima|La_Paz)|^Africa\/(Johannesburg|Maputo|Harare|Windhoek|Lusaka|Luanda)|^Indian\/(Mauritius|Reunion|Antananarivo)/;
function czGuessHome(tz, offsetMin, lookup) {
  if (tz === undefined) { try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch { tz = ''; } }
  if (!tz || tz === 'Europe/Riga') return { lat: 56.9496, lng: 24.1052, zoom: 15, guess: false };
  if (lookup === undefined) lookup = typeof tzlookup === 'function' ? tzlookup : null;
  if (lookup) {
    let n = 0, la = 0, sx = 0, sy = 0;
    for (let y = -58; y <= 74; y += 2) for (let x = -179; x <= 179; x += 2) {
      let z = ''; try { z = lookup(y, x); } catch { /* */ }
      if (z === tz) { n++; la += y; sx += Math.cos(x * Math.PI / 180); sy += Math.sin(x * Math.PI / 180); }
    }
    if (n) return { lat: +(la / n).toFixed(3), lng: +(Math.atan2(sy, sx) * 180 / Math.PI).toFixed(3), zoom: n > 40 ? 4 : 6, guess: true };
  }
  if (offsetMin === undefined) offsetMin = new Date().getTimezoneOffset();
  return { lat: CZ_SOUTH_TZ.exec(tz) ? -30 : 40, lng: czNormLng(-offsetMin / 4), zoom: 3, guess: true };
}
if (typeof module !== 'undefined') module.exports = { czNormLng, czBboxSplit, czGridBox, CZ_GRID_STEP, czLngBounds, czHaversine, czGuessHome };
