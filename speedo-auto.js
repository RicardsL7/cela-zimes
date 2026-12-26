// Spidometrs kā Waze (26.12.2026) — app-osm-gl.js updateLimit sauc czSpeedoAuto() katrā GPS punktā.
// 26.12.2026 (īpašnieks, kā Waze): stāvot / tikai skatoties karti spidometrs nav redzams — karte tīra. Parādās, kad sākas navigācija
// vai kad brauc (≥ 10 km/h divos GPS punktos pēc kārtas, ~1 s) arī bez maršruta — ātruma ierobežojums un radari ir galvenais.
// Pazūd, kad bez navigācijas stāv (< 5 km/h vai ātrums nav zināms) 30 s. Starp 5 un 10 km/h nekas nemainās — nav mirgošanas.
const CZ_SPEEDO_AUTO = { onKmh: 10, offKmh: 5, onMs: 900, offMs: 30000, staleMs: 5000, moveM: 50, moveMs: 10000 };
// Rezerve telefoniem bez ātruma (īpašnieks 26.12): ja ātrums nav zināms, bet pēdējās 10 s pārvietojies > 50 m — brauc.
// track: [{ lat, lng, t }] (vecākais pirmais). Pure — tests/run.js.
function czSpeedoMoved(track, now) {
  const C = CZ_SPEEDO_AUTO, R = 6371000, r = Math.PI / 180, pts = (track || []).filter(p => now - p.t <= C.moveMs);
  if (pts.length < 2) return false;
  const a = pts[0], b = pts[pts.length - 1];
  const h = Math.sin((b.lat - a.lat) * r / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin((b.lng - a.lng) * r / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h)) > C.moveM;
}
// instant — testa režīms (viens klikšķis kartē = viens punkts ar izvēlēto ātrumu): parādās uzreiz
function czSpeedoDecide(st, { nav, kmh, now, instant }) {
  const C = CZ_SPEEDO_AUTO, s = Object.assign({ shown: false, slowSince: null, fastSince: null, nav: false }, st);
  const known = kmh != null && !isNaN(kmh);
  s.fastSince = known && kmh >= C.onKmh ? (s.fastSince == null ? now : s.fastSince) : null;
  s.slowSince = !known || kmh < C.offKmh ? (s.slowSince == null ? now : s.slowSince) : null;
  if (s.nav && !nav && s.slowSince != null) s.slowSince = now;     // navigācija beidzās stāvot — 30 s skaita no beigām
  s.nav = !!nav;
  if (nav) s.shown = true;
  else if (!s.shown && s.fastSince != null && now - s.fastSince >= (instant ? 0 : C.onMs)) s.shown = true;
  else if (s.shown && s.slowSince != null && now - s.slowSince >= C.offMs) s.shown = false;
  return s;
}
let czSpeedoSt = null, czSpeedoT = 0, czSpeedoMe = null, czSpeedoMeAt = 0, czSpeedoTrack = [];
function czSpeedoAuto() {
  const root = document.documentElement, now = Date.now(), me = typeof state !== 'undefined' ? state.me : null;
  if (me !== czSpeedoMe) {   // katrs GPS punkts — jauns state.me
    czSpeedoMe = me; czSpeedoMeAt = now;
    if (me && isFinite(me.lat) && isFinite(me.lng)) czSpeedoTrack = czSpeedoTrack.filter(p => now - p.t <= CZ_SPEEDO_AUTO.moveMs).concat({ lat: me.lat, lng: me.lng, t: now });
  }
  // Pārskats: GPS stāvot var apstāties ar pēdējo ātrumu ≥ 5 — vecs punkts (> 5 s) = ātrums nav zināms (citādi nekad nepazustu)
  let kmh = me && now - czSpeedoMeAt <= CZ_SPEEDO_AUTO.staleMs ? me.speedKmh : null;
  if ((kmh == null || isNaN(kmh)) && me && now - czSpeedoMeAt <= CZ_SPEEDO_AUTO.staleMs && czSpeedoMoved(czSpeedoTrack, now)) kmh = CZ_SPEEDO_AUTO.onKmh;   // ātruma nav, bet pārvietojas
  czSpeedoSt = czSpeedoDecide(czSpeedoSt, { nav: root.classList.contains('navigating'), kmh, now, instant: !!(typeof state !== 'undefined' && state.testMode) });
  root.classList.toggle('speedo-off', !czSpeedoSt.shown);
  clearTimeout(czSpeedoT); czSpeedoT = 0;
  // GPS stāvot var nesūtīt jaunus punktus — pārbauda vēlreiz, kad 30 s būs pagājušas
  if (czSpeedoSt.shown && !czSpeedoSt.nav) {
    const due = czSpeedoSt.slowSince != null ? czSpeedoSt.slowSince + CZ_SPEEDO_AUTO.offMs : me ? czSpeedoMeAt + CZ_SPEEDO_AUTO.staleMs : 0;
    if (due) czSpeedoT = setTimeout(czSpeedoAuto, Math.max(50, due - now + 20));
  }
}
if (typeof document !== 'undefined' && typeof MutationObserver !== 'undefined' && document.documentElement) {
  document.documentElement.classList.add('speedo-off');
  let wasNav = false;   // navigācijas sākums / beigas — uzreiz (nav jāgaida nākamais GPS punkts)
  new MutationObserver(() => { const n = document.documentElement.classList.contains('navigating'); if (n !== wasNav) { wasNav = n; czSpeedoAuto(); } })
    .observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
}
