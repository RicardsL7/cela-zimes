// Ceļa Zīmes — kartes bīdīšana un žesti (vizuālā pārveide, 3. posms, 25.12.2026).
//
// Pamatcēlonis („karti pabīdīt izdodas tikai ar 3.–4. mēģinājumu”): navigācijā nav-guide.js katrā kadrā sauc map.jumpTo,
// pārlūkošanā followCamera — map.easeTo ik GPS punktu. MapLibre 6.15 jumpTo/easeTo → stop() → _stopHandlers() atiestata žestu
// apstrādātājus. Sekošana apstājās tikai pie „dragstart” (pēc dažiem px kustības), tāpēc nākamais kadrs vilkšanu atcēla;
// tālummaiņa (zoomstart) sekošanu neapturēja vispār.
// Labojums: kamēr pirksts (pele) ir uz kartes, kameru NEAIZTIEK neviens (czGestureBusy); sekošanu izslēdz tikai, kad karte
// tiešām kustas lietotāja dēļ (drag/zoom/rotate/pitch start ar originalEvent) — pieskāriens zīmei sekošanu neizslēdz.
// Navigācijā pēc pēdējā pieskāriena karte pati atgriežas: 10 s, „Pārskatā” 20 s (īpašnieks 25.12.2026); pārlūkošanā —
// nekad pati (tikai „Centrēt”). Atgriešanās — maiga pāreja (czGestureBlend), nevis lēciens.
// Tīrās funkcijas (czGestureDue, czGestureMix, czCamSame) — tests/run.js; pārējais — pārlūkā (app-gl.js globālie).

const CZ_GEST = { returnNavMs: 10000, returnOverviewMs: 20000, blendMs: 700, resumeMs: 350, stuckMs: 8000 };
// Pārskats: tikai rādītāji (pointer events — arī iOS 13+ un Android pieskārieni). Pieskārienu skaitītājs (touches) iestrēga,
// ja pēdējais touchend aizgāja citur (marķieris izdzēsts pieskāriena laikā, otrs pirksts uz apakšējās joslas) — kamera sastinga.
const czGest = { ptrs: new Set(), lastPtr: 0, lastTouch: 0, mode: null, timer: 0, blend: null, skipped: false };

// Vai laiks atgriezties? mode: 'pan' | 'overview' | null; busy — pirksts uz ekrāna; popup — atvērts zīmes logs
function czGestureDue(s) {
  if (!s.nav || s.follow || !s.mode || s.busy || s.popup) return false;
  return s.now - s.lastTouch >= (s.mode === 'overview' ? CZ_GEST.returnOverviewMs : CZ_GEST.returnNavMs);
}
// Pāreja no kameras a uz b, k 0…1 (ease-out). Virziens — pa īsāko loku.
function czGestureMix(a, b, k) {
  const e = 1 - Math.pow(1 - Math.max(0, Math.min(1, k)), 3), L = (x, y) => x + (y - x) * e;
  const out = Object.assign({}, b);
  out.center = [L(a.center[0], b.center[0]), L(a.center[1], b.center[1])];
  if (a.zoom != null && b.zoom != null) out.zoom = L(a.zoom, b.zoom);
  if (a.pitch != null && b.pitch != null) out.pitch = L(a.pitch, b.pitch);
  if (a.bearing != null && b.bearing != null) out.bearing = (a.bearing + (((b.bearing - a.bearing + 540) % 360) - 180) * e + 360) % 360;
  if (a.padding && b.padding) out.padding = Object.fromEntries(['top', 'bottom', 'left', 'right'].map(k2 => [k2, L(a.padding[k2] || 0, b.padding[k2] || 0)]));
  return out;
}
// Kamera praktiski nemainās (stāvot pie luksofora) — jumpTo nesauc: nav moveend katrā kadrā, akumulators
function czCamSame(a, b) {
  if (!a || !b) return false;
  const pad = ['top', 'bottom', 'left', 'right'].every(k => Math.abs(((a.padding || {})[k] || 0) - ((b.padding || {})[k] || 0)) < 0.5);
  return pad && Math.abs(a.center[0] - b.center[0]) < 2e-7 && Math.abs(a.center[1] - b.center[1]) < 2e-7 &&
    Math.abs((a.zoom || 0) - (b.zoom || 0)) < 0.002 && Math.abs((((a.bearing || 0) - (b.bearing || 0) + 540) % 360) - 180) < 0.05 &&
    Math.abs((a.pitch || 0) - (b.pitch || 0)) < 0.05;
}

// ---------- Pārlūkā ----------
// Drošība: ja „up” tomēr pazuda (nav neviena rādītāja notikuma ≥ 8 s) — pirksta vairs nav
function czGestureBusy() {
  if (czGest.ptrs.size && Date.now() - czGest.lastPtr > CZ_GEST.stuckMs) czGest.ptrs.clear();
  return czGest.ptrs.size > 0;
}
function czGestureMark() { czGest.lastTouch = Date.now(); }
// Vai uz ekrāna ir atvērts zīmes logs (tikai redzams — logs pie zīmes, kas aizbraukusi aiz ekrāna, atgriešanos neaptur)
function czPopupOnScreen() {
  for (const el of document.querySelectorAll('.maplibregl-popup')) {
    const r = el.getBoundingClientRect();
    if (r.width && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth) return true;
  }
  return false;
}
function czCamNow() {
  const c = map.getCenter(), p = map.getPadding ? map.getPadding() : null;
  return { center: [c.lng, c.lat], zoom: map.getZoom(), bearing: map.getBearing(), pitch: map.getPitch(), padding: p };
}
// nav-guide.js navGuideCamera / followCamera: vai drīkst kustināt kameru, un ar kādiem parametriem (pāreja pēc atgriešanās)
function czGestureCam(opts) {
  if (czGestureBusy()) { czGest.skipped = true; return null; }
  if (czGest.skipped) { czGest.skipped = false; czGest.blend = { t0: null, ms: CZ_GEST.resumeMs }; }
  if (czGest.blend) {
    // Pārskats: sākumpunkts — kamera brīdī, kad nav-guide.js to pārņem (arī ja pa vidu bija followCamera easeTo)
    if (czGest.blend.t0 == null) { czGest.blend.t0 = performance.now(); czGest.blend.from = czCamNow(); }
    const k = (performance.now() - czGest.blend.t0) / czGest.blend.ms;
    if (k >= 1) czGest.blend = null;
    else opts = czGestureMix(czGest.blend.from, opts, k);
  }
  // Pārskats: salīdzina ar kartes ĪSTO kameru (nevis pēdējo mūsu iestatīto) — cits kameras gājiens (beigt/sākt navigāciju
  // stāvot, brīdinājuma tuvinājums) vairs „neiesprūst”
  if (czCamSame(czCamNow(), opts)) return null;
  return opts;
}
// Atpakaļ pie sevis (poga „Centrēt” vai pēc 10 / 20 s)
function czRecenter(dur = 800) {
  czGest.mode = null;
  czGest.ptrs.clear();      // poga nospiesta — pirksts nav uz kartes
  czGest.skipped = false;   // pārskats: citādi 700 ms pāreju aizstāja 350 ms
  czGest.blend = { t0: null, ms: CZ_GEST.blendMs };
  clearTimeout(czGest.timer);
  state.follow = true;
  if (state.me && typeof followCamera === 'function') followCamera(dur);
}
// „Pārskats”: visa atlikusī maršruta daļa; atgriežas pēc 20 s
function czOverview() {
  const route = state.nav && state.nav.route;
  if (!route || !map) return;
  const from = Math.max(0, state.nav.shown || state.nav.along || 0);
  const pts = (typeof routeSliceM === 'function' ? routeSliceM(route, from, route.cum[route.cum.length - 1]) : route.coords);
  if (state.me) pts.push([state.me.lng, state.me.lat]);
  if (pts.length < 2) return;
  state.follow = false;
  czGest.mode = 'overview';
  czGestureMark();
  czGestureSchedule();
  const lngs = pts.map(c => c[0]), lats = pts.map(c => c[1]);
  const side = typeof czSideInset === 'function' ? czSideInset() : 0;
  const banner = document.getElementById('navBanner'), bar = document.getElementById('bottombar'), H = map.getContainer().clientHeight;
  // Atkāpes: zem manevra kartītes, virs apakšējās joslas un „Pārskats” pogas; ainavā tās ir kreisajā kolonnā (side)
  const top = side ? 30 : (banner && !banner.hidden ? banner.getBoundingClientRect().bottom : 0) + 24;
  const bottom = side ? 30 : (bar && !bar.hidden ? H - bar.getBoundingClientRect().top : 0) + 70;
  // Pārskats: absolutePadding — atkāpe animējas kopā ar kameru (agrāk jumpTo atkāpei → bultiņa vienā kadrā lēca ~180 px)
  map.fitBounds([[Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]],
    { padding: { top, bottom, left: side + 40, right: 40 }, absolutePadding: true, linear: true, pitch: 0, bearing: 0, duration: 800, maxZoom: 17 });
}
function czGestureSchedule() {
  clearTimeout(czGest.timer);
  if (!(state.nav && state.nav.active) || state.follow || !czGest.mode) return;
  czGest.timer = setTimeout(czGestureCheck, 1000);
}
function czGestureCheck() {
  const s = { nav: !!(state.nav && state.nav.active), follow: state.follow, mode: czGest.mode, busy: czGestureBusy(),
    popup: czPopupOnScreen(), now: Date.now(), lastTouch: czGest.lastTouch };
  if (czGestureDue(s)) { czRecenter(); return; }
  if (s.busy || s.popup) czGestureMark();   // pirksts vai logs — skaita no jauna, kad atlaidīs / aizvērs
  czGestureSchedule();
}
function czGestureWire(m) {
  const el = m.getCanvasContainer();
  const opt = { capture: true, passive: true };
  el.addEventListener('pointerdown', e => { czGest.ptrs.add(e.pointerId); czGest.lastPtr = Date.now(); czGestureMark(); }, opt);
  const up = e => { czGest.ptrs.delete(e.pointerId); czGest.lastPtr = Date.now(); czGestureMark(); };
  for (const ev of ['pointerup', 'pointercancel']) window.addEventListener(ev, up, opt);
  window.addEventListener('pointermove', e => { if (czGest.ptrs.has(e.pointerId)) czGest.lastPtr = Date.now(); }, opt);
  el.addEventListener('wheel', czGestureMark, opt);
  const reset = () => { czGest.ptrs.clear(); };   // pazaudēts „up” (lietotne fonā) — pirksts vairs nav
  window.addEventListener('blur', reset);
  document.addEventListener('visibilitychange', () => { if (document.hidden) reset(); });
  // Sekošanu izslēdz tikai lietotāja kustība (originalEvent) — ne mūsu kamera, ne pieskāriens zīmei
  for (const ev of ['dragstart', 'zoomstart', 'rotatestart', 'pitchstart']) {
    m.on(ev, e => {
      if (!e.originalEvent) return;
      czGest.blend = null;
      czGest.skipped = false;
      if (state.follow || czGest.mode !== 'overview') czGest.mode = 'pan';
      state.follow = false;
      czGestureMark();
      czGestureSchedule();
    });
  }
  m.on('moveend', e => { if (e.originalEvent) { czGestureMark(); czGestureSchedule(); } });   // inerce beidzās
}

if (typeof module !== 'undefined') module.exports = { CZ_GEST, czGestureDue, czGestureMix, czCamSame };
