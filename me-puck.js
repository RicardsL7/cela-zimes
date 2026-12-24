// Ceļa Zīmes — braucēja bultiņa kartē (vizuālā pārveide, 1. posms, 24.12.2026). Izskats (arī Garāžas krāsas) nemainās —
// mainās kustība un tas, kas ap to:
//   • pārvietošanās starp GPS punktiem — vienmērīgi visu laiku līdz nākamajam punktam (ilgums = izmērītais intervāls starp
//     punktiem, 0,3…1,5 s), nevis 0,9 s un tad stāv; navigācijā uz maršruta bultu vada nav-guide.js katrā kadrā (kā līdz šim);
//   • pagriešanās — vienmērīgi pa īsāko ceļu (0,35 s), nevis lēcienā (piem. 350° → 10° = 20°, nevis 340°);
//   • GPS precizitātes aplis kartē (metros), ja precizitāte sliktāka par 35 m (pazūd < 25 m; līdz 150 m) — maigs, ļoti caurspīdīgs;
//   • 3D slīpumā bultiņa nedaudz pagarināta (pitch 55° → ×1,3), lai tā neizskatās saplacināta.
// Tīrās funkcijas (puckAngleTo, puckTweenMs, puckCircle, puckPitchK) — tests/run.js.

function puckAngleTo(from, to) { return from + ((((to - from) % 360) + 540) % 360) - 180; }   // mērķa leņķis pa īsāko ceļu
function puckTweenMs(lastFixAt, now) {
  if (!lastFixAt) return 900;
  return Math.max(300, Math.min(1500, (now - lastFixAt) * 1.05));
}
function puckPitchK(pitch) { return 1 + 0.3 * Math.max(0, Math.min(60, pitch || 0)) / 55; }
// Aplis metros ap punktu (48 virsotnes) — GeoJSON Polygon koordinātas
function puckCircle(lng, lat, r, n = 48) {
  const kx = 111320 * Math.cos(lat * Math.PI / 180), ky = 110540, ring = [];
  for (let i = 0; i <= n; i++) { const a = 2 * Math.PI * i / n; ring.push([lng + Math.cos(a) * r / kx, lat + Math.sin(a) * r / ky]); }
  return [ring];
}
const PUCK_ACC_MIN = 30, PUCK_ACC_MAX = 150, PUCK_ACC_HYST = 5;   // tikai tiešām slikta precizitāte (īpašnieks 24.12.)
// Vai rādīt precizitātes apli (ar histerēzi — nemirgo ap robežu): parādās > 35 m, pazūd < 25 m
function puckAccShow(acc, wasOn) {
  if (acc == null || acc > PUCK_ACC_MAX) return false;
  return wasOn ? acc >= PUCK_ACC_MIN - PUCK_ACC_HYST : acc > PUCK_ACC_MIN + PUCK_ACC_HYST;
}

// ---------- Pārlūkā (app-gl.js createMeMarker / moveMeMarker / updateHeading) ----------
const czPuck = { tween: 0, rot: 0, rotRaf: 0, rotNow: null, lastFixAt: 0, acc: null, accAt: 0, accOn: false, el: null, map: null };
// Navigācijā bultu vada nav-guide.js katrā kadrā — pārtrauc iesākto slīdēšanu, lai tā „nevelk” atpakaļ uz GPS vietu
function czPuckStop() { cancelAnimationFrame(czPuck.tween); }
function czPuckMove(marker, lng, lat, dur, far) {
  cancelAnimationFrame(czPuck.tween);
  const now = performance.now(), d = dur == null ? puckTweenMs(czPuck.lastFixAt, now) : dur;
  czPuck.lastFixAt = now;
  const from = marker.getLngLat();
  if (far || !d) { marker.setLngLat([lng, lat]); czPuckAccFollow(lng, lat); return; }
  const t0 = now;
  const step = () => {
    const k = Math.min(1, (performance.now() - t0) / d);
    const p = [from.lng + (lng - from.lng) * k, from.lat + (lat - from.lat) * k];
    marker.setLngLat(p); czPuckAccFollow(p[0], p[1]);
    if (k < 1) czPuck.tween = requestAnimationFrame(step);
  };
  step();
}
function czPuckRotate(marker, deg, ms = 350) {
  if (deg == null || isNaN(deg)) return;
  cancelAnimationFrame(czPuck.rotRaf);
  const from = czPuck.rotNow == null ? deg : czPuck.rotNow, to = puckAngleTo(from, deg), t0 = performance.now();
  const step = () => {
    const k = Math.min(1, (performance.now() - t0) / ms), e = 1 - Math.pow(1 - k, 3);
    czPuck.rotNow = from + (to - from) * e;
    marker.setRotation(((czPuck.rotNow % 360) + 360) % 360); czPuckStretch();
    if (k < 1) czPuck.rotRaf = requestAnimationFrame(step);
  };
  step();
}
// Navigācijā (nav-guide.js katrā kadrā jau izlīdzina) — tikai atceras leņķi, lai pēc navigācijas nebūtu lēciena
function czPuckRotationNow(deg) { cancelAnimationFrame(czPuck.rotRaf); czPuck.rotNow = deg; czPuckStretch(); }
function czPuckLayers(map, emptyFc) {
  if (map.getSource('me-accuracy')) return;
  map.addSource('me-accuracy', { type: 'geojson', data: emptyFc });
  map.addLayer({ id: 'me-accuracy-fill', type: 'fill', source: 'me-accuracy', paint: { 'fill-color': '#2f8bff', 'fill-opacity': 0.06 } });
  map.addLayer({ id: 'me-accuracy-line', type: 'line', source: 'me-accuracy', paint: { 'line-color': '#2f8bff', 'line-opacity': 0.25, 'line-width': 1 } });
}
function czPuckAccuracy(map, lng, lat, acc) {
  czPuck.accOn = puckAccShow(acc, czPuck.accOn);
  czPuck.acc = czPuck.accOn ? acc : null;
  czPuck.map = map;
  if (typeof state !== 'undefined' && state.nav && state.nav.onRoute && czPuck.acc) return;   // navigācijā aplis seko bultai (nav-guide.js)
  czPuckAccFollow(lng, lat, true);
}
function czPuckAccFollow(lng, lat, force) {
  const map = czPuck.map, src = map && map.getSource('me-accuracy');
  if (!src) return;
  const now = performance.now();
  if (!force && now - czPuck.accAt < 100) return;   // ≤ 10 reizes sekundē
  czPuck.accAt = now;
  src.setData(czPuck.acc ? { type: 'Feature', geometry: { type: 'Polygon', coordinates: puckCircle(lng, lat, czPuck.acc) }, properties: {} } : { type: 'FeatureCollection', features: [] });
}
// 3D slīpumā bultiņu pagarina ekrāna vertikālē (nevis tās pašas asī — citādi „ziemeļi augšā” skatā tā izstieptos sāniski):
// rotate(θ) scaleY(k) rotate(−θ), θ = kartes virziens − bultiņas virziens
function czPuckPitch(map, el) {
  czPuck.map = map; czPuck.el = el;
  map.on('pitch', czPuckStretch); map.on('rotate', czPuckStretch); czPuckStretch();
}
function czPuckStretch() {
  const map = czPuck.map, el = czPuck.el;
  if (!map || !el) return;
  const rot = czPuck.rotNow == null ? 0 : czPuck.rotNow, th = ((map.getBearing() - rot) % 360 + 360) % 360;
  el.style.setProperty('--me-pitch-k', puckPitchK(map.getPitch()).toFixed(3));
  el.style.setProperty('--me-rot', th.toFixed(1) + 'deg');
}

if (typeof module !== 'undefined') module.exports = { puckAngleTo, puckTweenMs, puckPitchK, puckCircle, puckAccShow, PUCK_ACC_MIN, PUCK_ACC_MAX };
