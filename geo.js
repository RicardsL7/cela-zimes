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
function czHaversine(lat1, lng1, lat2, lng2) {
  const R = 6371008.8, r = Math.PI / 180, dLat = (lat2 - lat1) * r, dLng = czNormLng(lng2 - lng1) * r;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}
if (typeof module !== 'undefined') module.exports = { czNormLng, czBboxSplit, czHaversine };
