const { guardNode, prodGuardState, PROD_HOST } = require('./prod-guard.js'); guardNode();   // 17.12: produkcijas datubāze bloķēta
// Automātiskie testi: node tests/run.js
// Ielādē lietotnes moduļus (bez kartes un pārlūka) vienā kontekstā un pārbauda
// zīmju piesaisti ceļam, virzienus, maršruta filtrēšanu, laikus un datu modeli.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
// A08: Windows ar git core.autocrlf failus var izdot ar CRLF rindu beigām — testi (un ielādētie moduļi) vienmēr redz LF,
// tāpēc rezultāts nav atkarīgs no operētājsistēmas. (.gitattributes arī liek LF, šis — drošībai.)
const readRaw = fs.readFileSync;
fs.readFileSync = function () { const r = readRaw.apply(fs, arguments); return typeof r === 'string' ? r.replace(/\r\n/g, '\n') : r; };
// B16: app-gl.js sadalīts — lietotnes galvenais kods = app-gl.js + daļas (lapā tieši šajā secībā, viens globālais tvērums)
const CZ_APP_PARTS = ['app-gl.js', 'app-osm-gl.js', 'app-alerts-gl.js', 'app-reports-gl.js', 'app-places-gl.js', 'app-start.js'];
const czAppSrc = () => CZ_APP_PARTS.map(f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8')).join('\n');

const ctx = vm.createContext({ console, Intl, Date, Math, Map, Set, JSON, Number, String, Array, Object, isNaN, setTimeout, clearTimeout,
  signSvg: () => '<svg/>', encodeURIComponent, decodeURIComponent, escape, URLSearchParams, Buffer, Error, Promise });
// Globālais audits: valstu dati, robežas, vienības, ģeometrija — tajā pašā kontekstā (kā lapā; testu zīmes ir Rīgā → LV)
for (const f of ['data/countries.js', 'country.js', 'units.js', 'geo.js'])
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/\n(\/\/ Node testiem|if \(typeof module)[\s\S]*$/, '\n'), ctx, { filename: f });
vm.runInContext('globalThis.CZ_COUNTRY_DATA = CZ_COUNTRY_DATA;', ctx);
vm.runInContext('czCountryIndex', ctx)(JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'borders.json'), 'utf8')));
// Darba laiki (23.12.2026): bibliotēka opening_hours.js (kā lapā — globālais opening_hours) pirms hours.js
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'vendor', 'opening_hours-3.16.0.js'), 'utf8'), ctx, { filename: 'opening_hours-3.16.0.js' });
for (const f of ['signs.js', 'times.js', 'hours.js', 'model.js', 'roads-gl.js', 'signs-gl.js', 'services.js', 'nav.js', 'speedlimit.js', 'alerts.js', 'places.js', 'cache.js', 'auth.js', 'rides.js', 'reports.js']) {
  // Klases un const deklarācijas padara pieejamas testam.
  const src = fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/if \(typeof module[\s\S]*?\n}\n?$/m, '');
  vm.runInContext(src + '\n;globalThis.__exp = (globalThis.__exp || {});', ctx, { filename: f });
}
const G = name => vm.runInContext(name, ctx);
const roadIndex = G('roadIndex'), SignStore = G('SignStore');
const parseCondition = G('parseCondition'), invertCondition = G('invertCondition'), isLvHoliday = G('isLvHoliday');
const makeRestriction = G('makeRestriction'), describeRestriction = G('describeRestriction');
const parseVerifiedGeoJSON = G('parseVerifiedGeoJSON'), SignDeduper = G('SignDeduper'), gpsFixQuality = G('gpsFixQuality');
const dedupeAlong = G('dedupeAlong');

// ---------- Palīgi ----------
let pass = 0, fail = 0;
const results = [];
const pending = [];
function test(name, fn) {
  const idx = results.push('') - 1;
  const okF = () => { pass++; results[idx] = '  ✓ ' + name; };
  const bad = e => { fail++; results[idx] = '  ✗ ' + name + '\n      ' + e.message; };
  try { const r = fn(); if (r && typeof r.then === 'function') pending.push(r.then(okF, bad)); else okF(); }
  catch (e) { bad(e); }
}
// 17.12.2026: laika testi (īss termiņš, aizstāj global.fetch) — pa vienam PĒC visiem pārējiem, kad notikumu cilpa brīva.
// Vienlaikus ar citiem asinhronajiem testiem (būvēšana, git, lieli dati) 80 ms taimeris kavējās līdz 0,4 s lokāli un > 1,5 s Windows CI.
const lateTests = [];
function testLate(name, fn) { const idx = results.push('') - 1; lateTests.push({ idx, name, fn }); }
function eq(a, b, msg) { if (a !== b) throw new Error(`${msg || ''} — sagaidīts ${JSON.stringify(b)}, ir ${JSON.stringify(a)}`); }
function ok(v, msg) { if (!v) throw new Error(msg || 'nav patiess'); }

// Lokālas koordinātas metros ap Rīgu → [lng, lat]
const LAT0 = 56.95, LNG0 = 24.10, K = 111320, COS = Math.cos(LAT0 * Math.PI / 180);
const P = (x, y) => [LNG0 + x / (K * COS), LAT0 + y / K];
const LL = (x, y) => { const p = P(x, y); return { lat: p[1], lng: p[0] }; };
function seg(x1, y1, x2, y2, roadId, extra = {}) { return Object.assign({ a: P(x1, y1), b: P(x2, y2), cls: 'minor', roadId }, extra); }
// Ceļš kā vairāki posmi pa 50 m
function road(x1, y1, x2, y2, roadId, extra) {
  const out = [], n = Math.max(1, Math.round(Math.hypot(x2 - x1, y2 - y1) / 50));
  for (let i = 0; i < n; i++) out.push(seg(x1 + (x2 - x1) * i / n, y1 + (y2 - y1) * i / n, x1 + (x2 - x1) * (i + 1) / n, y1 + (y2 - y1) * (i + 1) / n, roadId, extra));
  return out;
}
const COVER = [LAT0 - 0.01, LNG0 - 0.02, LAT0 + 0.01, LNG0 + 0.02];
function makeRoute(pts) {   // pts: [[x,y], ...] metros
  const coords = pts.map(([x, y]) => P(x, y)), cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return { coords, cum };
}
function store() {
  const s = new SignStore({ getSource: () => null });
  s.setRoads(roadIndex);
  return s;
}
let uid = 0;
function sign(x, y, value, face = null, cat = 'other') { return Object.assign(LL(x, y), { value, face, cat, icon: value, title: value, uid: 't' + (++uid) }); }
const routeIds = st => st.routeList.map(it => it.s.uid);
const rigaDate = s => new Date(s);   // ISO ar nobīdi, piem. '2026-10-12T05:59:00+03:00'

// =====================================================================
console.log('Ceļa zīmju testi\n');

// 1. Divas paralēlas ielas ar atšķirīgām zīmēm
test('1. Paralēlas ielas: zīme tiek piesaistīta savai ielai, nevis tuvākajai citai', () => {
  roadIndex.setSegments([...road(-200, 0, 300, 0, 'A'), ...road(-200, 30, 300, 30, 'B')], COVER);
  const m = roadIndex.snapSign(LL(50, 9).lat, LL(50, 9).lng, 270, 'regulatory--no-parking--g1');
  eq(m.roadId, 'A', 'ceļš'); eq(m.quality, 'ok', 'kvalitāte'); eq(Math.round(m.travelDir), 90, 'virziens');
});
test('1b. Paralēlas ielas: maršrutā pa ielu B nerāda ielas A zīmi (agrāk 28 m rādiuss to rādīja)', () => {
  const st = store();
  const a = sign(50, 9, 'regulatory--no-parking--g1', 270);        // ielas A zīme (21 m no B)
  const b = sign(80, 24, 'regulatory--maximum-speed-limit-30--g1', 270, 'speed'); // ielas B zīme, B labajā pusē? (B ass y=30, zīme dienvidos = labā eastbound)
  st.add(a); st.add(b);
  st.setRoute(makeRoute([[-150, 30], [250, 30]]));
  st._rebuildRouteList();
  ok(!routeIds(st).includes(a.uid), 'ielas A zīme maršrutā'); ok(routeIds(st).includes(b.uid), 'ielas B zīme nav maršrutā');
});
test('1c. Paralēlas ielas: zīme pa vidu bez virziena → NESKAIDRA (netiek piesaistīta automātiski)', () => {
  const m = roadIndex.snapSign(LL(60, 15).lat, LL(60, 15).lng, null, 'regulatory--no-parking--g1');
  eq(m.quality, 'uncertain');
  const st = store(); const x = sign(60, 15, 'regulatory--no-parking--g1'); st.add(x);
  st.setRoute(makeRoute([[-150, 0], [250, 0]])); st._rebuildRouteList();
  ok(!routeIds(st).includes(x.uid), 'neskaidra zīme iekļauta maršrutā');
});

// 29.11.2026: gājēju pāreju troksnis un apvienošana, „M” (mācību auto) nav skolas zīme
test('1d. Pārejas: OSM mezgls ārpus brauktuves, pie luksofora — troksnis; uz ceļa — rāda', () => {
  roadIndex.setSegments(road(-300, 0, 300, 0, 'X'), COVER);
  const osm = (x, y) => Object.assign(LL(x, y), { cat: 'crossing', icon: 'own:crossing:', title: 'Gājēju pāreja', uid: 't' + (++uid) });
  const st = store();
  const onRoad = osm(0, 0.5), path = osm(80, 12), atLight = osm(-150, 0.3);
  const light = Object.assign(LL(-165, 0), { cat: 'signals', icon: 'own:signals:', title: 'Luksofors', uid: 't' + (++uid) });
  [onRoad, path, atLight, light].forEach(x => st.add(x));
  ok(!st.isNoise(onRoad), 'pāreja uz ceļa paslēpta'); ok(st.isNoise(path), 'celiņa pāreja (12 m no ass) rādās');
  ok(st.isNoise(atLight), 'pāreja pie luksofora rādās'); ok(!st.isNoise(light), 'luksofors nav troksnis');
  eq(require('../signs.js').classifyNode({ highway: 'crossing', crossing: 'traffic_signals' }), null, 'pāreja ar luksoforu (OSM tags)');
  ok(require('../signs.js').classifyNode({ highway: 'crossing', crossing: 'uncontrolled' }), 'zebra bez luksofora');
});
test('1e. „Bērni” trijstūris pašā brauktuvē (mācību auto „M” uz jumta) — troksnis; ceļa malā — īsta zīme', () => {
  roadIndex.setSegments(road(-300, 0, 300, 0, 'Y'), COVER);
  const st = store();
  const roof = sign(10, 0.5, 'warning--children--g2', null, 'other'), real = sign(60, -9, 'warning--children--g2', 270, 'other');
  st.add(roof); st.add(real);
  ok(st.isNoise(roof), 'zīme uz ceļa ass rādās'); ok(!st.isNoise(real), 'īstā zīme paslēpta');
  ok(!st.isNoise(sign(10, 0.5, 'regulatory--no-parking--g1')), 'citas zīmes šis noteikums neskar');
});
test('1h. Brīdinājumu režīmā gājēju pārejas tikai no OSM (Mapillary vieta no foto var būt uz tilta); luksofors pēc OSM vietas', () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'app-gl.js'), 'utf8');
  ok(src.includes("signs.setFilter(s => !!alertTypeForSign(s) && !mlyCrossing(s)"), 'kartē Mapillary pārejas izslēgtas');
  ok(src.includes("const test = x => alertTypeForSign(x) === 'crossing' && !mlyCrossing(x) && !signs.isNoise(x);"), 'pārejas signālā (kartē) Mapillary pārejas izslēgtas');
  ok(src.includes("const osmCrossDup = !mlyValue && sign.cat === 'crossing'"), 'OSM pāreja netiek izmesta blakus Mapillary zīmei');
  const mlyCrossing = new Function('s', src.match(/function mlyCrossing\(s\) \{([^\n]*)\}/)[1]);
  ok(!mlyCrossing({ cat: 'camera', value: 'information--camera--g2' }), 'Mapillary „kamera” plāksnes apvieno (camPlace), neizmet');
  ok(!mlyCrossing({ cat: 'camera' }), 'OSM radars paliek'); ok(!mlyCrossing({ cat: 'crossing' }), 'OSM pāreja paliek');
  ok(!mlyCrossing({ cat: 'speed', value: 'regulatory--maximum-speed-limit-50--g1' }), 'citas Mapillary zīmes paliek');
  roadIndex.setSegments(road(-300, 0, 300, 0, 'W'), COVER);
  const st = store();
  const x = Object.assign(LL(0, 0.3), { cat: 'crossing', icon: 'own:crossing:', title: 'Gājēju pāreja', uid: 't' + (++uid) });
  st.add(x); ok(!st.isNoise(x), 'pāreja bez luksofora');
  st.addAnchor('signals', LL(15, 0).lat, LL(15, 0).lng);
  ok(st.isNoise(x), 'luksofors (arī ja kartē aizstāts ar Mapillary zīmi) 15 m — pāreja ar luksoforu');
});
test('1i. Radars: 5 Mapillary „kamera” plāksnes 100 m garumā → viens radars pie luksofora; OSM radars noteicošais', () => {
  roadIndex.setSegments(road(-300, 0, 300, 0, 'V'), COVER);
  const st = store();
  const plates = [0, 25, 50, 75, 100].map(x => sign(x, x % 50 ? 8 : -8, 'information--camera--g2', null, 'camera'));
  plates.forEach(p => st.add(p));
  st.addAnchor('signals', LL(-60, 0).lat, LL(-60, 0).lng);
  const shown = plates.map(p => st.camPlace(p)).filter(Boolean);
  eq(shown.length, 1, 'viens radars');
  ok(Math.abs(shown[0].lat - LL(-60, 0).lat) < 1e-9 && Math.abs(shown[0].lng - LL(-60, 0).lng) < 1e-9, 'pie luksofora');
  const far = sign(2000, 8, 'information--camera--g2', null, 'camera'); st.add(far);
  const p2 = st.camPlace(far); ok(p2 && Math.abs(p2.lat - far.lat) < 1e-9, 'tāla plāksne bez luksofora — sava vieta');
  const osm = Object.assign(LL(30, 0), { cat: 'camera', icon: 'own:camera:', title: 'Ātruma kamera', uid: 't' + (++uid) }); st.add(osm);
  ok(plates.every(p => !st.camPlace(p)), 'blakus OSM radaram plāksnes nerāda');
});
test('1j. Krustojuma radars: krustojuma vidū un visos virzienos (arī braucot pa šķērsielu)', () => {
  roadIndex.setSegments([...road(-300, 0, 300, 0, 'EW'), ...road(0, -300, 0, 300, 'NS')], COVER);
  const st = store(); st.cameraMerge = true;
  const plates = [60, 80, 100].map(x => sign(x, -8, 'information--camera--g2', 270, 'camera'));
  plates.forEach(p => st.add(p));
  [[-12, 3], [12, -3], [3, 12], [-3, -12]].forEach(([x, y]) => st.addAnchor('signals', LL(x, y).lat, LL(x, y).lng));
  const pos = plates.map(p => st.camPlace(p)).filter(Boolean);
  eq(pos.length, 1, 'viens radars');
  const c = LL(0, 0);
  ok(Math.hypot((pos[0].lat - c.lat) * K, (pos[0].lng - c.lng) * K * COS) < 1, 'krustojuma vidū');
  for (const pts of [[[0, -250], [0, 250]], [[0, 250], [0, -250]], [[-250, 0], [250, 0]], [[250, 0], [-250, 0]]]) {
    st.setRoute(makeRoute(pts)); st._rebuildRouteList();
    const hit = st.routeList.filter(it => it.s.cat === 'camera');
    eq(hit.length, 1, 'radars maršrutā ' + JSON.stringify(pts));
    ok(Math.abs(hit[0].along - 250) < 3, 'radara vieta maršrutā = krustojums');
  }
});
test('1g. „Dzelzceļa pārbrauktuve” bez OSM pārbrauktuves tuvumā (autoskolas „M” izkārtne) — troksnis', () => {
  roadIndex.setSegments(road(-300, 0, 300, 0, 'Z'), COVER);
  const st = store();
  const fake = sign(50, -9, 'warning--railroad-crossing-without-barriers--g1', 270, 'rail');
  const real = sign(-200, -9, 'warning--railroad-crossing-with-barriers--g1', 270, 'rail');
  st.add(fake); st.add(real);
  ok(st.isNoise(fake) && st.isNoise(real), 'bez OSM pārbrauktuves abas — troksnis');
  st.addAnchor('rail', LL(-50, 0).lat, LL(-50, 0).lng);
  ok(!st.isNoise(real), 'īstā (150 m no pārbrauktuves) paslēpta');
  st.addAnchor('rail', LL(5000, 0).lat, LL(5000, 0).lng);
  const far = sign(1000, -9, 'warning--railroad-crossing-with-barriers--g1', 270, 'rail'); st.add(far);
  ok(st.isNoise(far), '1 km no pārbrauktuves — troksnis');
});
test('1f. Pārejas kartē: tuvas (≤ 30 m) — viena ikona, priekšroka OSM mezglam un manam ceļam', () => {
  const st = store(); st.mergeNear = s => s.cat === 'crossing';
  const it = (x, y, value, rel = 'unknown') => { const s = Object.assign(LL(x, y), { cat: 'crossing', value }); return { s, pos: LL(x, y), rel }; };
  const list = [it(0, 8, 'information--pedestrians-crossing--g1'), it(2, -8, 'information--pedestrians-crossing--g1'), it(1, 0, undefined),
    it(200, 0, 'information--pedestrians-crossing--g1'), it(215, 5, 'information--pedestrians-crossing--g1', 'mine'),
    { s: { cat: 'speed' }, pos: LL(1, 1), rel: 'unknown' }];
  st._mergeClose(list);
  eq(list.length, 3, 'paliek 2 pārejas + ātruma zīme');
  ok(list.some(x => x.s.cat === 'crossing' && !x.s.value), 'paliek OSM mezgls');
  ok(list.some(x => x.rel === 'mine'), 'paliek manējā');
});

// 2. Vienvirziena iela
test('2. Vienvirziena iela: zīme kreisajā pusē attiecas uz atļauto virzienu', () => {
  roadIndex.setSegments(road(-200, 0, 300, 0, 'C', { oneway: true }), COVER);  // atļauts uz austrumiem
  const m = roadIndex.snapSign(LL(40, 6).lat, LL(40, 6).lng, null, 'regulatory--no-stopping--g1');  // ziemeļos = pa kreisi
  eq(m.dirSource, 'oneway'); eq(Math.round(m.travelDir), 90); eq(m.side, -1, 'puse');
  const st = store(); const x = sign(40, 6, 'regulatory--no-stopping--g1'); st.add(x);
  st.setRoute(makeRoute([[-150, 0], [250, 0]])); st._rebuildRouteList();
  ok(routeIds(st).includes(x.uid), 'zīme nav maršrutā uz austrumiem');
});
test('2b. Vienvirziena ielas galā "iebraukt aizliegts" attiecas uz pretējo virzienu', () => {
  const m = roadIndex.snapSign(LL(290, -6).lat, LL(290, -6).lng, null, 'regulatory--no-entry--g1');
  eq(Math.round(m.travelDir), 270);
});

// 3. Pretēji braukšanas virzieni
test('3. Pretēji virzieni: uz austrumiem rāda tikai savējo, uz rietumiem — otru', () => {
  roadIndex.setSegments(road(-200, 0, 300, 0, 'D'), COVER);
  const east = sign(50, -7, 'regulatory--maximum-speed-limit-50--g1', 270, 'speed');  // labā puse, skatās uz rietumiem
  const west = sign(60, 7, 'regulatory--maximum-speed-limit-30--g1', 90, 'speed');    // pretējā puse
  const st = store(); st.add(east); st.add(west);
  st.setRoute(makeRoute([[-150, 0], [250, 0]])); st._rebuildRouteList();
  ok(routeIds(st).includes(east.uid) && !routeIds(st).includes(west.uid), 'uz austrumiem: ' + routeIds(st));
  st.setRoute(makeRoute([[250, 0], [-150, 0]])); st._rebuildRouteList();
  ok(routeIds(st).includes(west.uid) && !routeIds(st).includes(east.uid), 'uz rietumiem: ' + routeIds(st));
  // brīvā braukšanā: pēc mana ceļa posma UN kursa
  st.setRoute(null); st.heading = 90;
  const me = LL(0, -1); st.setPosition(me.lat, me.lng, 90, 5);
  eq(st.relation(east), 'mine'); eq(st.relation(west), 'opposite');
});

// 4. Krustojums ar aizliegtu pagriezienu
test('4. Krustojums: šķērsielas zīme netiek rādīta maršrutā pa galveno ielu', () => {
  roadIndex.setSegments([...road(-200, 0, 300, 0, 'MAIN'), ...road(100, -200, 100, 200, 'CROSS')], COVER);
  const cross = sign(94, 14, 'regulatory--no-left-turn--g1', 0);   // šķērsielā, skatās uz ziemeļiem
  const mine = sign(85, -6, 'regulatory--no-left-turn--g1', 270);  // galvenajā ielā pirms krustojuma
  const st = store(); st.add(cross); st.add(mine);
  eq(roadIndex.snapSign(cross.lat, cross.lng, 0, cross.value).roadId, 'CROSS', 'šķērsielas zīmes ceļš');
  st.setRoute(makeRoute([[-150, 0], [250, 0]])); st._rebuildRouteList();
  ok(!routeIds(st).includes(cross.uid), 'šķērsielas zīme maršrutā'); ok(routeIds(st).includes(mine.uid), 'savas ielas zīme nav maršrutā');
});
test('4b. Pagrieziena aizliegums ar laiku "none @ (22:00-07:00)" → spēkā 07:00–22:00', () => {
  const c = invertCondition(parseCondition('(22:00-07:00)'));
  eq(c.ui, '07:00–22:00');
  eq(c.test(rigaDate('2026-10-12T12:00:00+03:00')), true); eq(c.test(rigaDate('2026-10-12T23:00:00+03:00')), false);
});

// 5. Stāvēt aizliegts 06:00–22:00
test('5. Stāvēt aizliegts 06:00–22:00', () => {
  const c = parseCondition('06:00-22:00');
  eq(describeRestriction('Stāvēt aizliegts', makeRestriction(c, 'osm', 'medium')), 'Stāvēt aizliegts · 06:00–22:00');
  eq(c.test(rigaDate('2026-10-12T05:59:00+03:00')), false, '05:59'); eq(c.test(rigaDate('2026-10-12T06:00:00+03:00')), true, '06:00');
  eq(c.test(rigaDate('2026-10-12T21:59:00+03:00')), true, '21:59'); eq(c.test(rigaDate('2026-10-12T22:00:00+03:00')), false, '22:00');
  const c2 = parseCondition('Mo-Fr 06:00-22:00');
  eq(describeRestriction('Stāvēt aizliegts', makeRestriction(c2, 'osm', 'medium')), 'Stāvēt aizliegts · P–Pk · 06:00–22:00');
});

// 6. Tikai noteiktās nedēļas dienās
test('6. Ierobežojums tikai darbdienās; svētku dienas', () => {
  const c = parseCondition('Mo-Fr 08:00-20:00');
  eq(c.test(rigaDate('2026-10-10T09:00:00+03:00')), false, 'sestdiena');
  eq(c.test(rigaDate('2026-10-12T09:00:00+03:00')), true, 'pirmdiena');
  const r = makeRestriction(c, 'osm', 'medium');
  eq(JSON.stringify(r.days), JSON.stringify(['Mo', 'Tu', 'We', 'Th', 'Fr'])); eq(r.timezone, 'Europe/Riga');
  const ph = parseCondition('Mo-Fr 08:00-20:00; PH off');
  eq(ph.test(rigaDate('2026-11-18T09:00:00+02:00')), false, '18. novembris (svētki)');
  eq(ph.test(rigaDate('2026-11-19T09:00:00+02:00')), true, '19. novembris');
  ok(isLvHoliday(2026, 3, 3) && isLvHoliday(2026, 3, 6), 'Lieldienas 2026');
});

// 7. Pāri pusnaktij
test('7. Ierobežojums pāri pusnaktij (22:00–07:00 un Pk 22:00–06:00)', () => {
  const c = parseCondition('22:00-07:00');
  eq(c.test(rigaDate('2026-10-12T23:30:00+03:00')), true); eq(c.test(rigaDate('2026-10-13T06:59:00+03:00')), true);
  eq(c.test(rigaDate('2026-10-13T07:00:00+03:00')), false);
  const f = parseCondition('Fr 22:00-06:00');
  eq(f.test(rigaDate('2026-10-10T03:00:00+03:00')), true, 'sestdienas rīts pieder piektdienai');
  eq(f.test(rigaDate('2026-10-11T03:00:00+03:00')), false, 'svētdienas rīts');
  eq(parseCondition('Mo-Fr 07:00-09:00, 16:00-19:00').test(rigaDate('2026-10-12T17:00:00+03:00')), true, 'vairāki intervāli');
});

// 8. Zīme bez zināma laika
test('8. Zīme bez zināma darbības laika — neizdomā, raksta "laiks nav zināms"', () => {
  const r = makeRestriction(null, 'mapillary-plate', 'low');
  eq(r.known, false); eq(describeRestriction('Apstāties aizliegts', r), 'Apstāties aizliegts · darbības laiks nav zināms');
  const u = parseCondition('wet');
  eq(u.known, false); eq(u.test(new Date()), null);
});

// 9. Neprecīzs GPS
test('9. Neprecīzs GPS: kvalitāte, ceļa noteikšana un šķērsvirziens', () => {
  eq(gpsFixQuality(8), 'good'); eq(gpsFixQuality(30), 'fair'); eq(gpsFixQuality(65), 'poor');
  roadIndex.setSegments([...road(-200, 0, 300, 0, 'A'), ...road(-200, 30, 300, 30, 'B')], COVER);
  const p = LL(50, 25);   // 25 m no A, 5 m no B
  eq(roadIndex.matchPosition(p.lat, p.lng, 90, 5).roadId, 'B');
  eq(roadIndex.matchPosition(p.lat, p.lng, 0, 5), null, 'braucot šķērsām ceļam nepiesaista');
  const far = LL(50, 60);  // 30 m no B
  eq(roadIndex.matchPosition(far.lat, far.lng, 90, 5), null, 'precīzs GPS tālu no ceļa');
  ok(roadIndex.matchPosition(far.lat, far.lng, 90, 35), 'neprecīzs GPS (±35 m) — atrod tuvāko ceļu');
  const st = store();
  eq(st.signsAheadOnRoad(p.lat, p.lng, null, 5).length, 0, 'bez kursa nevar noteikt zīmes priekšā');
});
test('9b. Zīmes priekšā uz MANA ceļa (bez maršruta)', () => {
  roadIndex.setSegments([...road(-200, 0, 300, 0, 'A'), ...road(-200, 30, 300, 30, 'B')], COVER);
  const st = store();
  const ahead = sign(120, -6, 'regulatory--maximum-speed-limit-30--g1', 270, 'speed');
  const other = sign(120, 24, 'regulatory--maximum-speed-limit-50--g1', 270, 'speed');   // ielā B
  const behind = sign(-60, -6, 'regulatory--yield--g1', 270, 'priority');
  [ahead, other, behind].forEach(x => st.add(x));
  const me = LL(0, -1);
  st.heading = 90; st.setPosition(me.lat, me.lng, 90, 8);
  const list = st.signsAheadOnRoad(me.lat, me.lng, 90, 8);
  eq(list.map(i => i.s.uid).join(), ahead.uid); ok(Math.abs(list[0].along - 120) < 3, 'attālums ' + list[0].along);
});

// 10. Dublētas vai pretrunīgas zīmes
test('10. Dublikāti un pretrunas', () => {
  const d = new SignDeduper();
  const a = LL(0, 0); d.add(a.lat, a.lng, 'other', 'regulatory--no-entry--g1', null, {});
  const b = LL(3, 0); eq(d.check(b.lat, b.lng, 'other', 'regulatory--no-entry--g1', null).status, 'duplicate', '3 m');
  const c = LL(12, 0); eq(d.check(c.lat, c.lng, 'other', 'regulatory--no-entry--g1', null).status, 'ok', '12 m — otra ceļa puse');
  const s1 = LL(100, 0); d.add(s1.lat, s1.lng, 'speed', 'regulatory--maximum-speed-limit-30--g1', 30, {});
  const s2 = LL(104, 0); eq(d.check(s2.lat, s2.lng, 'speed', 'regulatory--maximum-speed-limit-50--g1', 50).status, 'conflict');
  const o = LL(212, 0); d.add(o.lat, o.lng, 'crossing', 'information--pedestrians-crossing--g1', null, {});
  const o2 = LL(200, 0); eq(d.check(o2.lat, o2.lng, 'crossing', null, null).status, 'duplicate', 'OSM pāreja pie Mapillary pārejas');
  const list = [{ s: { value: 'x' }, along: 10 }, { s: { value: 'x' }, along: 20 }, { s: { value: 'x' }, along: 60 }];
  eq(dedupeAlong(list, 25).length, 2, 'vienādas zīmes pa ceļu');
});

// Datu modelis un imports
test('Imports: derīgas zīmes importē, nederīgas noraida ar kļūdām', () => {
  const json = { type: 'FeatureCollection', features: [
    { type: 'Feature', geometry: { type: 'Point', coordinates: [24.1, 56.95] },
      properties: { id: 1, type: 'regulatory--no-parking--g1', direction: 90, opening_hours: 'Mo-Fr 06:00-22:00', verified_at: '2026-10-01' } },
    { type: 'Feature', geometry: { type: 'Point', coordinates: [24.1, 56.95] }, properties: { id: 2, type: 'x', direction: 400 } },
    { type: 'Feature', geometry: { type: 'Point', coordinates: [24.1, 56.95] }, properties: { id: 3, type: 'x', opening_hours: 'kad lietus' } },
  ] };
  const r = parseVerifiedGeoJSON(json, parseCondition);
  eq(r.records.length, 1); eq(r.errors.length, 2);
  eq(r.records[0].restriction.text, 'P–Pk · 06:00–22:00'); eq(r.records[0].quality, 'verified');
});

// 11. No foto nolasītie plāksnīšu laiki
test('11. Plāksnīte "⚒ 8.00–18.00" → darba dienās 08:00–18:00; datu fails bez kļūdām', () => {
  const parsePlateTimes = G('parsePlateTimes');
  const r = parsePlateTimes({ entries: [
    { id: 'a', type: 'regulatory--no-stopping--g1', lat: 56.9076, lng: 24.0818, opening_hours: 'Mo-Fr 08:00-18:00; PH off', plate_text: '⚒ 8.00–18.00' },
    { id: 'b', type: 'regulatory--no-stopping--g1', lat: 56.9, lng: 24.1, opening_hours: 'nesalasāms' },
    { id: 'c', lat: 56.9, lng: 24.1, opening_hours: '08:00-18:00' },
  ] }, parseCondition);
  eq(r.records.length, 1); eq(r.errors.length, 2);
  const p = r.records[0];
  eq(describeRestriction('Apstāties aizliegts', p.restriction), 'Apstāties aizliegts · P–Pk · 08:00–18:00 (izņemot svētku dienas)');
  eq(p.cond.test(rigaDate('2026-10-12T09:00:00+03:00')), true, 'pirmdiena 9:00');
  eq(p.cond.test(rigaDate('2026-10-12T18:30:00+03:00')), false, 'pirmdiena 18:30');
  eq(p.cond.test(rigaDate('2026-10-10T09:00:00+03:00')), false, 'sestdiena');
  eq(p.cond.test(rigaDate('2026-11-18T09:00:00+02:00')), false, '18. novembris');
  const file = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'plate-times.json'), 'utf8'));
  const all = parsePlateTimes(file, parseCondition);
  eq(all.errors.length, 0, 'kļūdas datu failā: ' + JSON.stringify(all.errors)); ok(all.records.length > 0, 'tukšs fails');
});

// =====================================================================
// Zīmes attiecas TIKAI uz lietotāja reālo braukšanas ceļu (A–H)
const turnRule = G('turnRule');
// Maršruts ar OSRM līdzīgiem soļiem: turns: [{ at: [x,y], modifier }] (krustojumu vietas)
function makeRouteSteps(pts, turns = [], crossings = []) {
  const r = makeRoute(pts);
  const steps = [{ maneuver: { type: 'depart' }, intersections: [{ location: P(...pts[0]), bearings: [90] }] }];
  for (const c of crossings) steps[0].intersections.push({ location: P(...c), bearings: [0, 90, 180, 270] });
  for (const t of turns) steps.push({ maneuver: { type: 'turn', modifier: t.modifier }, intersections: [{ location: P(...t.at), bearings: [0, 90, 180, 270] }] });
  r.steps = steps;
  return r;
}
const appl = (st, opts) => st.getApplicableSigns(Object.assign({ statuses: ['confirmed', 'probable', 'unconfirmed', 'lane-unknown', 'contradicts-route'] }, opts));
const statusOf = (st, x, opts) => { const it = appl(st, opts).find(i => i.s === x); return it ? it.status : 'nav'; };
const drive = (st, x, y, h, acc = 5) => { const p = LL(x, y); st.heading = h; return st.setPosition(p.lat, p.lng, h, acc); };

test('A. Vienības gatve: blakus ceļa "Braukt tikai pa labi" netiek attiecināta uz manu ceļu', () => {
  // Vienības gatve (trunk) ziemeļu–dienvidu virzienā, paralēli 18 m — vietējais ceļš, šķērsiela y=100.
  roadIndex.setSegments([...road(0, -300, 0, 300, 'VIEN', { cls: 'trunk' }), ...road(18, -300, 18, 300, 'SIDE', { cls: 'service' }),
    ...road(-200, 100, 200, 100, 'CROSS')], COVER);
  const st = store();
  const sideOnly = sign(22, 60, 'regulatory--turn-right-ahead--g1', 180, 'other');   // vietējā ceļa zīme
  const trunkOnly = sign(9, 75, 'regulatory--turn-right-ahead--g1', 180, 'other');   // uz Vienības, bet joslai
  const speed = sign(9, 20, 'regulatory--maximum-speed-limit-50--g1', 180, 'speed'); // uz Vienības manā virzienā
  [sideOnly, trunkOnly, speed].forEach(x => st.add(x));
  eq(roadIndex.snapSign(sideOnly.lat, sideOnly.lng, 180, sideOnly.value).roadId, 'SIDE', 'blakus zīmes ceļš');
  const pos = drive(st, 0, -50, 0);
  eq(pos.roadId, 'VIEN', 'mans ceļš');
  eq(statusOf(st, sideOnly), 'nav', 'blakus ceļa zīme manā trajektorijā');
  eq(st.relation(sideOnly), 'other', 'blakus ceļa zīme kartē nav "mana"');
  eq(statusOf(st, trunkOnly), 'lane-unknown', 'obligātais virziens daudzjoslu ceļā bez joslu datiem');
  ok(st.relation(trunkOnly) !== 'mine', 'joslas zīme parādīta kā saistoša');
  eq(statusOf(st, speed), 'confirmed', 'ātruma zīme uz mana ceļa');
  eq(st.relation(speed), 'mine');
  const card = st.getApplicableSigns({}).map(i => i.s.uid);
  ok(card.includes(speed.uid) && !card.includes(sideOnly.uid) && !card.includes(trunkOnly.uid), 'kartīte: ' + card);
});

test('B. Paralēlas ielas: brīvā braukšanā rāda tikai manas ielas zīmes', () => {
  roadIndex.setSegments([...road(-200, 0, 300, 0, 'A'), ...road(-200, 25, 300, 25, 'B')], COVER);
  const st = store();
  const a = sign(80, -6, 'regulatory--no-stopping--g1', 270, 'other');
  const b = sign(90, 19, 'regulatory--no-parking--g1', 270, 'other');   // ielas B labā puse (6 m no B, 19 m no A)
  st.add(a); st.add(b);
  drive(st, 0, -1, 90);
  eq(statusOf(st, a), 'confirmed'); eq(statusOf(st, b), 'nav');
  eq(st.relation(a), 'mine'); eq(st.relation(b), 'other');
});

test('C. Krustojums: pagrieziena ierobežojums attiecas tikai uz savu atzaru un manevru', () => {
  roadIndex.setSegments([...road(-200, 0, 300, 0, 'MAIN'), ...road(100, -200, 100, 200, 'CROSS')], COVER);
  const st = store();
  const noLeft = sign(85, -6, 'regulatory--no-left-turn--g1', 270, 'other');            // MAIN pieeja
  const straightOrRight = sign(80, -6, 'regulatory--go-straight-or-turn-right--g1', 270, 'other');
  const crossOnly = sign(106, -20, 'regulatory--turn-right-ahead--g1', 180, 'other');   // CROSS pieeja no dienvidiem
  [noLeft, straightOrRight, crossOnly].forEach(x => st.add(x));
  st.setRoute(makeRouteSteps([[-150, 0], [250, 0]], [], [[100, 0]]));                  // taisni
  st._rebuildRouteList();
  eq(statusOf(st, noLeft), 'confirmed', 'aizliegts pa kreisi (manā pieejā)');
  eq(statusOf(st, straightOrRight), 'confirmed', 'taisni vai pa labi, braucot taisni');
  eq(statusOf(st, crossOnly), 'nav', 'šķērsielas pieejas zīme');
  st.setRoute(makeRouteSteps([[-150, 0], [100, 0], [100, 150]], [{ at: [100, 0], modifier: 'left' }]));   // pa kreisi
  st._rebuildRouteList();
  eq(statusOf(st, straightOrRight), 'contradicts-route', 'zīme neatbilst manevram — iespējams, citai joslai');
  ok(!st.routeSignsAhead(-1, 1000).some(i => i.s === straightOrRight), 'pretrunīgā zīme maršruta zīmēs');
  eq(statusOf(st, noLeft), 'confirmed', 'aizliegums jārāda arī tad, ja maršruts to pārkāpj');
});

test('D. Atdalītas brauktuves: pretējās brauktuves zīmes nesajauc', () => {
  // Ziemeļu virziena brauktuve x=0 (a→b uz ziemeļiem), dienvidu x=9 (a→b uz dienvidiem).
  roadIndex.setSegments([...road(0, -300, 0, 300, 'NB', { oneway: true, cls: 'primary' }),
    ...road(9, 300, 9, -300, 'SB', { oneway: true, cls: 'primary' })], COVER);
  const st = store();
  const nb = sign(-5, 20, 'regulatory--maximum-speed-limit-50--g1', null, 'speed');
  const sb = sign(14, 40, 'regulatory--maximum-speed-limit-70--g1', null, 'speed');
  st.add(nb); st.add(sb);
  drive(st, 0, -40, 0);
  eq(statusOf(st, nb), 'confirmed'); eq(statusOf(st, sb), 'nav');
  st.setRoute(makeRoute([[0, -200], [0, 250]])); st._rebuildRouteList();
  ok(routeIds(st).includes(nb.uid) && !routeIds(st).includes(sb.uid), 'maršrutā: ' + routeIds(st));
});

test('E. GPS kļūda: viens punkts blakus ielā ceļu nemaina, divi pēc kārtas — maina', () => {
  roadIndex.setSegments([...road(-200, 0, 300, 0, 'A'), ...road(-200, 30, 300, 30, 'B')], COVER);
  const st = store();
  const a = sign(150, -6, 'regulatory--maximum-speed-limit-30--g1', 270, 'speed');
  const b = sign(150, 24, 'regulatory--maximum-speed-limit-50--g1', 270, 'speed');
  st.add(a); st.add(b);
  eq(drive(st, 0, 0, 90).roadId, 'A');
  eq(drive(st, 15, 0, 90).roadId, 'A');
  eq(drive(st, 30, 26, 90).roadId, 'A', 'GPS lēciens uz B');
  eq(statusOf(st, a), 'confirmed'); eq(statusOf(st, b), 'nav');
  eq(drive(st, 45, 29, 90).roadId, 'B', 'otrais mērījums uz B');
  eq(drive(st, 55, 30, 90, 65).roadId, 'B', 'vājš signāls (±65 m) ceļu nemaina');
});

test('F. Nogriežoties citā ielā zīmes pārslēdzas uz jauno ielu (arī mainot maršrutu)', () => {
  roadIndex.setSegments([...road(-200, 0, 300, 0, 'MAIN'), ...road(100, -200, 100, 300, 'CROSS')], COVER);
  const st = store();
  const mainAfter = sign(180, -6, 'regulatory--maximum-speed-limit-30--g1', 270, 'speed');
  const crossAhead = sign(106, 80, 'regulatory--maximum-speed-limit-40--g1', 180, 'speed');
  st.add(mainAfter); st.add(crossAhead);
  drive(st, 40, 0, 90);
  eq(statusOf(st, mainAfter), 'probable', 'aiz krustojuma — tikai "ja brauksi taisni"'); eq(statusOf(st, crossAhead), 'nav');
  drive(st, 100, 8, 0);                                     // nogriezos pa kreisi (uz ziemeļiem)
  eq(st.pos.roadId, 'CROSS', 'uzreiz pēc pagrieziena (savienots ceļš)');
  eq(statusOf(st, crossAhead), 'confirmed'); eq(statusOf(st, mainAfter), 'nav');
  st.setRoute(makeRouteSteps([[-150, 0], [250, 0]], [], [[100, 0]])); st._rebuildRouteList();
  ok(routeIds(st).includes(mainAfter.uid) && !routeIds(st).includes(crossAhead.uid), 'maršruts taisni');
  st.setRoute(makeRouteSteps([[-150, 0], [100, 0], [100, 250]], [{ at: [100, 0], modifier: 'left' }])); st._rebuildRouteList();
  ok(!routeIds(st).includes(mainAfter.uid) && routeIds(st).includes(crossAhead.uid), 'jauns maršruts pa kreisi: ' + routeIds(st));
});

test('G. Joslu ierobežojumi: obligātā virziena zīmi bez joslu datiem nepiemēro visām joslām', () => {
  roadIndex.setSegments([...road(-200, 0, 300, 0, 'BIG', { cls: 'primary' }), ...road(100, -200, 100, 200, 'X'),
    ...road(-200, 400, 300, 400, 'SMALL'), ...road(100, 200, 100, 600, 'Y')], COVER);
  const st = store();
  const big = sign(80, -9, 'regulatory--turn-right-ahead--g1', 270, 'other');
  st.add(big);
  drive(st, 20, 0, 90);
  eq(statusOf(st, big), 'lane-unknown', 'daudzjoslu ceļš');
  ok(!st.getApplicableSigns({}).some(i => i.s === big), 'nav kartītē');
  const right = sign(80, 394, 'regulatory--turn-right-ahead--g1', 270, 'other');
  const straight = sign(70, 394, 'regulatory--go-straight--g1', 270, 'other');
  st.add(right);
  drive(st, 20, 400, 90);
  eq(statusOf(st, right), 'confirmed', 'viena josla, viena zīme');
  st.add(straight); st._freeDirty = true;
  eq(statusOf(st, right), 'lane-unknown', 'pretrunīgas obligātā virziena zīmes vienā pieejā = joslām');
  eq(statusOf(st, straight), 'lane-unknown');
  eq(turnRule('regulatory--go-straight-or-turn-left--g1').dirs.join(), 'straight,left');
});

test('H. Nepilnīgi dati: zīme ar nezināmu virzienu netiek parādīta kā apstiprināta', () => {
  roadIndex.setSegments([...road(-200, 0, 300, 0, 'A'), ...road(100, -200, 100, 200, 'X')], COVER);
  const st = store();
  const speed = sign(60, -6, 'regulatory--maximum-speed-limit-30--g1', null, 'speed');    // virziens tikai pēc puses
  const turn = sign(85, -6, 'regulatory--no-left-turn--g1', null, 'other');                // pagrieziens bez virziena
  const virtual = sign(88, -6, 'regulatory--no-right-turn--g1', 270, 'other'); virtual.source = 'osm-turn';
  [speed, turn, virtual].forEach(x => st.add(x));
  drive(st, 0, 0, 90);
  eq(statusOf(st, speed), 'probable'); eq(st.relation(speed), 'unknown', 'nav "mana" (apstiprināta)');
  eq(statusOf(st, turn), 'unconfirmed'); ok(!st.getApplicableSigns({}).some(i => i.s === turn), 'nav kartītē');
  const v = appl(st).find(i => i.s === virtual);
  ok(v && v.mapRule, 'kartes ierobežojums atzīmēts kā "nav pārbaudīta fiziska zīme"');
  // neskaidra kartes piesaiste (divi ceļi gandrīz vienādi) → apstiprinātu nav
  roadIndex.setSegments([...road(-200, 0, 300, 0, 'P1'), ...road(-200, 12, 300, 12, 'P2')], COVER);
  const st2 = store(); const s2 = sign(60, -5, 'regulatory--maximum-speed-limit-30--g1', 270, 'speed'); st2.add(s2);
  drive(st2, 0, 6, 90);
  ok(st2.pos.uncertain, 'GPS starp diviem ceļiem — neskaidrs');
  ok(statusOf(st2, s2) !== 'confirmed', 'neskaidrā situācijā nekas nav "apstiprināts"');
});

test('I. "Iebraukt aizliegts" vidū kvartālam (iebrauktuvei/sliedēm) neattiecas uz manu ceļu; krustojumā — attiecas', () => {
  roadIndex.setSegments([...road(-200, 0, 300, 0, 'A'), ...road(150, -200, 150, 200, 'X')], COVER);
  const st = store();
  const mid = sign(40, -6, 'regulatory--no-entry--g1', 270, 'other');      // 110 m līdz krustojumam
  const atJ = sign(140, -6, 'regulatory--no-entry--g1', 270, 'other');     // 10 m pirms krustojuma
  st.add(mid); st.add(atJ);
  drive(st, 0, 0, 90);
  eq(statusOf(st, mid), 'unconfirmed'); eq(statusOf(st, atJ), 'confirmed');
});

test('J. Zīme pie veloceliņa / tramvaja sliedēm netiek piesaistīta auto ceļam', () => {
  roadIndex.setSegments([...road(-200, 0, 300, 0, 'A', { cls: 'secondary' })], COVER,
    [{ a: P(-200, -8), b: P(300, -8), cls: 'path' }]);                      // veloceliņš 8 m no ass
  const bike = sign(60, -7, 'regulatory--priority-over-oncoming-vehicles--g1', 270, 'other');   // 1 m no veloceliņa
  const m1 = roadIndex.snapSign(bike.lat, bike.lng, 270, bike.value);
  eq(m1.quality, 'uncertain', 'pie veloceliņa');
  const road2 = sign(80, -5, 'regulatory--maximum-speed-limit-40--g1', 270, 'speed');           // pie brauktuves
  eq(roadIndex.snapSign(road2.lat, road2.lng, 270, road2.value).quality, 'ok', 'pie brauktuves');
  const st = store(); st.add(bike); st.add(road2);
  drive(st, 0, 0, 90);
  eq(statusOf(st, bike), 'nav'); eq(statusOf(st, road2), 'confirmed');
});

// =====================================================================
// Navigācijas līnija: nobrauktā daļa pazūd aiz bultas
test('K. Maršruta līnija: paliek tikai nenobrauktā daļa (arī līkumos), bez lēkāšanas', () => {
  const routePointAt = G('routePointAt'), routeRemaining = G('routeRemaining'), smoothProgress = G('smoothProgress');
  const R = makeRoute([[0, 0], [100, 0], [100, 100], [0, 100]]);     // 300 m ar diviem pagriezieniem
  const p = routePointAt(R, 150);
  ok(Math.abs(LL(100, 50).lat - p.lat) < 1e-6 && Math.abs(LL(100, 50).lng - p.lng) < 1e-6, 'punkts pēc 150 m');
  const rest = routeRemaining(R, 150);
  eq(rest.length, 3, 'sākas pie bultas un turpinās pa maršruta punktiem'); eq(rest[1], R.coords[2]); eq(rest[2], R.coords[3]);
  eq(routeRemaining(R, 0), R.coords, 'pirms brauciena — viss maršruts');
  eq(routeRemaining(R, 1000).length, 2, 'galamērķī — tukša līnija');
  // GPS svārstības atpakaļ līniju neatjauno; liels solis atpakaļ (pārrēķins) — jā
  eq(smoothProgress(150, 140), 150); eq(smoothProgress(150, 160), 160); eq(smoothProgress(150, 60), 60); eq(smoothProgress(null, 20), 20);
  eq(Math.round(routePointAt(R, 250).bearing), 270, 'virziens pēdējā posmā');
  // v134: driven part — from start to the arrow, ends exactly where the remaining part starts
  const routeDone = G('routeDone');
  const done = routeDone(R, 150);
  eq(done.length, 3); eq(done[0], R.coords[0]); eq(done[1], R.coords[1]); eq(JSON.stringify(done[2]), JSON.stringify(rest[0]), 'saskaras ar atlikušo daļu');
  eq(routeDone(R, 0).length, 0, 'pirms brauciena — nekā'); eq(routeDone(R, null).length, 0);
});

test('v134 / 25.12: nobraukto daļu nerāda vispār (līnija sākas pie braucēja); griezums seko bultai arī pie vāja GPS', () => {
  const app = czAppSrc();
  // 25.12.2026 (īpašnieks): nobraukto daļu NERĀDA — kā Waze / Google Maps (agrāk: blāvi zila, 24.12 — pelēka)
  ok(!app.includes("'route-done'") && !app.includes('routeDone('), 'nav nobrauktās līnijas slāņa un zīmēšanas');
  ok(/loc\.off <= ROUTE_CUT_M/.test(app) && /const ROUTE_CUT_M = 70;/.test(app), 'griezums arī tad, kad bulta nav piesaistīta');
});

test('T. Virzienus nosaka tikai vajadzīgajām zīmēm', () => {
  const f = G('signNeedsDirection');
  eq(f({ cat: 'speed', value: 'regulatory--maximum-speed-limit-50--g1' }), true);
  eq(f({ cat: 'camera' }), true);
  eq(f({ cat: 'rail' }), true);
  eq(f({ cat: 'signals' }), true);
  eq(f({ cat: 'warning', value: 'warning--children--g2' }), true);
  eq(f({ cat: 'info', value: 'information--parking--g1' }), false);
  eq(f({ cat: 'regulatory', value: 'regulatory--keep-right--g1' }), false);
  eq(f({ cat: 'regulatory', value: 'regulatory--no-parking--g1', timeRule: { cond: {} } }), true);
});

// Brīdinājumi
test('L. Brīdinājumi: kartē tikai noteiktās kategorijas; laikapstākļi tikai no datiem; ziņojumi noveco', () => {
  const alertTypeForSign = G('alertTypeForSign'), alertTypeForOsm = G('alertTypeForOsm'), weatherAlerts = G('weatherAlerts');
  const AlertStore = G('AlertStore'), makeReport = G('makeReport'), ALERT_TYPES = G('ALERT_TYPES');
  eq(Object.keys(ALERT_TYPES).length, 26, '26 kategorijas (29.11.2026: + gājēju pāreja)');
  eq(alertTypeForSign({ cat: 'crossing' }), 'crossing', 'gājēju pāreja — brīdinājums kartē');
  { const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'app-alerts-gl.js'), 'utf8');
    ok(src.includes("const PULSE_CROSSING = { light: '#3D7BF0'"), 'pārejas gredzeni zili kā radariem (īpašnieka vēlme)');
    ok(src.includes("const PULSE_KINDS = ['police', 'camera', 'crossing']"), 'pārejai tā pati kustīgo gredzenu animācija kā radariem'); }
  eq(alertTypeForSign({ cat: 'camera' }), 'camera-fixed');
  eq(alertTypeForSign({ cat: 'rail' }), 'rail');
  eq(alertTypeForSign({ cat: 'signals' }), 'traffic-light');
  eq(alertTypeForSign({ cat: 'other', value: 'warning--children--g2' }), 'school');
  eq(alertTypeForSign({ cat: 'speed', value: 'regulatory--maximum-speed-limit-50--g1' }), null, 'parasta zīme nav brīdinājums');
  eq(alertTypeForSign({ cat: 'other', value: 'regulatory--no-parking--g1' }), null);
  const cond = parseCondition('Mo-Fr 07:00-19:00');
  eq(alertTypeForSign({ cat: 'other', value: 'regulatory--no-left-turn--g1', timeRule: { cond } }, rigaDate('2026-10-12T09:00:00+03:00')), 'restriction', 'ierobežojums spēkā');
  eq(alertTypeForSign({ cat: 'other', value: 'regulatory--no-left-turn--g1', timeRule: { cond } }, rigaDate('2026-10-12T21:00:00+03:00')), null, 'nav spēkā — nerāda');
  eq(alertTypeForOsm({ highway: 'construction' }), 'roadworks'); eq(alertTypeForOsm({ hazard: 'ice' }), 'ice'); eq(alertTypeForOsm({ highway: 'primary' }), null);
  eq(weatherAlerts({ weather_code: 3, visibility: 30000, temperature_2m: 9, precipitation: 0, rain: 0, showers: 0, snowfall: 0, wind_gusts_10m: 5 }).length, 0, 'labs laiks — nekā');
  const bad = weatherAlerts({ weather_code: 45, visibility: 300, temperature_2m: -1, precipitation: 0.3, rain: 0, showers: 0, snowfall: 0.2, wind_gusts_10m: 22 }).map(w => w.type).sort().join();
  eq(bad, 'fog,ice,snow,weather');
  const saved = []; const st = new AlertStore({ load: () => [], save: l => saved.push(l.length) });
  const t0 = Date.parse('2026-10-13T10:00:00Z');
  const r = st.add(makeReport('police', 56.95, 24.1, 90, t0));
  eq(st.list(t0 + 30 * 60000).length, 1, 'pēc 30 min vēl redzams');
  eq(st.list(t0 + 61 * 60000).length, 0, 'pēc 61 min vairs nav');
  ok(st.prune(t0 + 61 * 60000) && !st.items.has(r.id), 'novecojis izdzēsts');
  let threw = false; try { makeReport('rail', 0, 0, null); } catch { threw = true; }
  ok(threw, 'nevar "ziņot" par pastāvīgu objektu');
});

test('M. Ziņojumu grupas (satiksme / bīstamība) kopā aptver visus ziņojamos veidus, bez dublikātiem', () => {
  const ALERT_TYPES = G('ALERT_TYPES'), RG = G('REPORT_GROUPS');
  const all = [...RG.traffic, ...RG.hazard];
  eq(new Set(all).size, all.length, 'bez dublikātiem');
  for (const t of all) ok(ALERT_TYPES[t] && ALERT_TYPES[t].report, t + ' ir ziņojams');
  const reportable = Object.keys(ALERT_TYPES).filter(t => ALERT_TYPES[t].report).sort().join();
  eq([...all].sort().join(), reportable, 'visi ziņojamie veidi ir kādā pogā');
});

test('N. Vietas tuvumā: 13 kategorijas, pareizs Overpass vaicājums, tuvākās pirmās, darba laiks', () => {
  const CATS = G('PLACE_CATEGORIES'), q = G('buildPlacesQuery'), parse = G('parsePlaces'), pc = G('parseCondition');
  eq(CATS.length, 13, '13 kategorijas (ar auto mazgātavām)');
  const qq = q('fuel', 56.95, 24.1, 3000);
  ok(qq.includes('nwr["amenity"="fuel"](around:3080,56.950,24.100);') && qq.includes('out center'), 'degvielas vaicājums (V7: aptuvenā vieta, rādiuss + 80 m)');
  ok(q('crisis', 56.95, 24.1, 3000).split('around:').length === 4, 'ārkārtas palīdzība — 3 vaicājumi');
  const now = new Date('2026-10-14T10:00:00Z'); // trešdiena 13:00 Rīgā
  const els = [
    { type: 'node', id: 1, lat: 56.96, lon: 24.1, tags: { amenity: 'fuel', name: 'Tālā', opening_hours: '24/7' } },
    { type: 'way', id: 2, center: { lat: 56.951, lon: 24.1 }, tags: { amenity: 'fuel', brand: 'Circle K', 'addr:street': 'Brīvības iela', 'addr:housenumber': '1', opening_hours: 'Mo-Fr 06:00-08:00' } },
    { type: 'node', id: 3, lat: 56.9511, lon: 24.1001, tags: { amenity: 'fuel', brand: 'Circle K' } },
    { type: 'node', id: 4, tags: { amenity: 'fuel' } },
  ];
  els[1].tags['check_date:opening_hours'] = '2026-05-02'; els[1].tags.check_date = '2020-01-01';
  const r = parse(els, 'fuel', 56.95, 24.1);
  eq(r.length, 2, 'bez koordinātēm un dublikātiem');
  eq(r[0].name, 'Degviela · Circle K', 'bez name — kategorija · zīmols (F24)'); eq(r[0].addr, 'Brīvības iela 1');
  eq(r[0].oh, 'Mo-Fr 06:00-08:00'); eq(r[0].chk, '2026-05-02', 'check_date:opening_hours — precīzākais');
  eq(G('placeStatus')(r[0], now).text, 'Slēgts · atver rīt 06:00', 'slēgts 13:00 (hours.js)');
  eq(r[1].name, 'Tālā'); eq(G('placeStatus')(r[1], now).text, 'Atvērts visu diennakti', '24/7 atvērts'); eq(r[1].chk, '');
  ok(!('open' in r[0]), 'vecais lauks open (times.js parseris) vairs nav');
  ok(r[0].d < r[1].d, 'tuvākā pirmā');
});

test('O. Vietas ātri (Photon) + darba laiks fonā pēc OSM id; privātās stāvvietas izmestas', () => {
  const url = G('buildPhotonPlacesUrl'), pp = G('parsePhotonPlaces'), dq = G('buildPlaceDetailsQuery'), merge = G('mergePlaceDetails'), pc = G('parseCondition');
  const u = url('food', 56.95, 24.1, 5, 25);
  ok(u.startsWith('https://photon.komoot.io/reverse?lat=56.950&lon=24.100&radius=5.08&limit=25'), 'Photon adrese (V7: aptuvenā vieta)');
  ok(u.includes('osm_tag=amenity%3Arestaurant') && u.includes('osm_tag=amenity%3Afast_food'), 'vairākas birkas');
  const feats = [
    { geometry: { coordinates: [24.1, 56.97] }, properties: { osm_type: 'N', osm_id: 1, name: 'Tālā' } },
    { geometry: { coordinates: [24.1, 56.951] }, properties: { osm_type: 'W', osm_id: 2, street: 'Brīvības iela', housenumber: '5' } },
    { geometry: { coordinates: [24.1, 56.9512] }, properties: { osm_type: 'N', osm_id: 3, name: 'Privātā' } },
  ];
  const r = pp(feats, 'parking', 56.95, 24.1);
  eq(r.map(p => p.id).join(), 'way2,node3,node1', 'tuvākā pirmā');
  eq(r[0].name, 'Stāvvieta'); eq(r[0].addr, 'Brīvības iela 5');
  const q = dq(r);
  ok(q.includes('node(id:3,1);') && q.includes('way(id:2);') && q.includes('out tags'), 'vaicājums pēc id');
  const m = merge(r, [{ type: 'way', id: 2, tags: { name: 'Centrs', fee: 'yes', capacity: '40', opening_hours: '24/7', check_date: '2025-03-01' } }, { type: 'node', id: 3, tags: { access: 'private' } }]);
  eq(m.length, 2, 'privātā izmesta');
  eq(m[0].name, 'Centrs'); eq(m[0].oh, '24/7'); eq(m[0].chk, '2025-03-01'); eq(G('placeStatus')(m[0]).state, 'open'); eq(m[0].extra.join(), 'maksas,40 vietas');
});

test('P. Kešatmiņa: atkārtots pieprasījums netiek sūtīts; vienlaicīgi apvienoti; noveco', async () => {
  const cachedJson = G('cachedJson'), cacheGet = G('cacheGet'), onceInflight = G('onceInflight');
  let calls = 0;
  const loader = () => new Promise(r => setTimeout(() => r({ n: ++calls }), 5));
  const [a, b] = await Promise.all([cachedJson('t', 'k', 60000, loader), cachedJson('t', 'k', 60000, loader)]);
  eq(calls, 1, 'vienlaicīgie apvienoti'); eq(a.n, 1); eq(b.n, 1);
  const c = await cachedJson('t', 'k', 60000, loader);
  eq(calls, 1, 'otrreiz no kešatmiņas'); eq(c.n, 1);
  eq(await cacheGet('t', 'k', 0), null, 'novecojis netiek izmantots');
  eq(await cacheGet('t', 'cits', 60000), null);
  let x = 0; await Promise.all([onceInflight('z', async () => ++x), onceInflight('z', async () => ++x)]); eq(x, 1);
});

test('Q. Vietas uzreiz no kartes flīzēm (bez interneta): kategorija, attālums, bez dublikātiem', () => {
  const tp = G('parseTilePlaces'), rs = G('resortPlaces');
  const F = (sub, name, lng, lat) => ({ properties: { class: 'x', subclass: sub, name }, geometry: { type: 'Point', coordinates: [lng, lat] } });
  const feats = [F('fuel', 'Neste', 24.1, 56.96), F('fuel', 'Circle K', 24.1, 56.951), F('fuel', 'Circle K', 24.1001, 56.9511),
    F('restaurant', 'Lido', 24.1, 56.9505), F('charging_station', null, 24.1, 56.9502)];
  const r = tp(feats, 'fuel', 56.95, 24.1);
  eq(r.map(p => p.name).join(), 'Circle K,Neste', 'tikai degviela, tuvākā pirmā, dublikāts izmests');
  eq(tp(feats, 'ev', 56.95, 24.1)[0].name, 'Elektroauto uzlāde', 'bez nosaukuma — kategorijas nosaukums');
  eq(rs(r, 56.97, 24.1)[0].name, 'Neste', 'pārkārtots pēc jaunās vietas');
  const cw = tp([F('car_wash', null, 24.1, 56.9503)], 'carwash', 56.95, 24.1);
  eq(cw.length === 1 && cw[0].name, 'Auto mazgātava', 'auto mazgātava no kartes flīzēm (F24 — vienskaitlī)');
  eq(G('carWashInfo')({ self_service: 'yes', automated: 'yes' }).join(), 'pašapkalpošanās,automātiskā');
  eq(G('buildPlacesQuery')('carwash', 56.95, 24.1, 1500).includes('"amenity"="car_wash"'), true, 'Overpass vaicājums');
});

test('R. Darba laika statuss (hours.js): zaļš ● / oranžs ◐ / dzeltens ◔ / sarkans ○ ar laiku; nezināms — nekā (nav pelēkā punkta)', () => {
  const st = G('placeStatus');
  const wed22 = new Date('2026-10-14T19:00:00Z');   // trešdiena 22:00 Rīgā
  const S = (oh, now = wed22) => { const r = st({ oh, lat: 56.95, lng: 24.1 }, now); return r ? r.state + ' | ' + r.text : null; };
  eq(S('Mo-Su 08:00-23:00'), 'open | Atvērts līdz 23:00');
  eq(S('Mo-Su 08:00-22:30'), 'closing | Slēdzas pēc 30 min');
  eq(S('Mo-Su 22:45-23:59'), 'opening | Atver pēc 45 min');
  eq(S('Mo-Fr 08:00-18:00'), 'closed | Slēgts · atver rīt 08:00');
  eq(S('Mo-Fr 08:00-18:00', new Date('2026-10-16T19:00:00Z')), 'closed | Slēgts · atver pirmdien 08:00', 'piektdienas vakars');
  eq(S('Mo-Su 20:00-02:00'), 'open | Atvērts līdz rīt 02:00', 'pāri pusnaktij');
  eq(S('24/7'), 'open | Atvērts visu diennakti');
  eq(S(''), null, 'nav darba laika — nekā');
  eq(S('pēc vienošanās'), null, 'nesaprotams — nekā');
  // Tieši tie gadījumi, kuros vecais parseris (times.js) kļūdījās — šis tests ar veco kodu krīt
  eq(S('Mo-Fr 11:00-16:00, Sa 11:00-18:00', new Date('2026-12-21T14:05:00Z')), 'closed | Slēgts · atver rīt 11:00', 'komats = papildu noteikums (vecais: atvērts)');
  eq(S('Mo-Su 08:00-22:00; Su 10:00-18:00', new Date('2026-12-20T07:00:00Z')), 'opening | Atver pēc 60 min', 'semikols pārraksta svētdienu (vecais: atvērts)');
  ok(!czAppSrc().includes('PLACE_DOT_TITLE') && !czAppSrc().includes('st-unknown'), 'pelēkais punkts „Darba laiks nav zināms” izņemts');
});

// ---------- Darba laiki (23.12.2026, 1. posms): hours.js + opening_hours.js — vietas laika joslā, nedrošu nerāda ----------
{
  const HE = require('./hours-eval.js'), hctx = HE.hoursEvalContext();
  const CASES = JSON.parse(fs.readFileSync(path.join(__dirname, 'hours-cases.json'), 'utf8')).cases;
  const HA = (oh, iso, o = {}) => HE.hoursEvalCase(hctx, Object.assign({ oh, at: iso }, o));
  test('Darba laiki: 120+ reāli un ar roku pārbaudīti pieraksti (Latvija + 17 valstis) — stāvoklis un teksts', () => {
    ok(CASES.length >= 120, 'piemēru skaits ' + CASES.length);
    const groups = {}; for (const c of CASES) groups[c.g] = (groups[c.g] || 0) + 1;
    ok(groups.hand >= 80 && groups['lv-old-wrong'] >= 120 && groups['lv-invalid'] >= 10 && groups['lv-common'] >= 40, 'grupas ' + JSON.stringify(groups));
    ok(new Set(CASES.map(c => c.cc || 'lv')).size >= 15, 'vismaz 15 valstis');
    const bad = [];
    for (const c of CASES) { const got = HA(c.oh, c.at, c); if (got !== c.want) bad.push(c.oh + ' @ ' + c.at + ' (' + (c.cc || 'lv') + '): ' + got + ' ≠ ' + c.want); }
    ok(!bad.length, bad.length + ' nesakrīt: ' + bad.slice(0, 4).join(' || '));
  });
  test('Darba laiki: vecais parseris (times.js) šajos reālajos pierakstos kļūdās — jaunais ne (komats, semikols)', () => {
    const old = CASES.filter(c => c.g === 'lv-old-wrong' && c.want);
    ok(old.length >= 70, 'piemēri ar drošu atbildi: ' + old.length);
    G('timesSetZone')('Europe/Riga');                 // vecais parseris vērtē times.js joslā (citi testi to maina)
    let wrong = 0;
    for (const c of old) {
      const cnd = parseCondition(c.oh), oldOpen = !!(cnd && cnd.known && cnd.test(new Date(c.at)));
      const newOpen = ['open', 'closing'].includes(c.want.split(' | ')[0]);
      if (oldOpen !== newOpen) wrong++;
    }
    eq(wrong, old.length, 'vecais parseris kļūdās visos');
  });
  test('Darba laiki: rezultāts nav atkarīgs no telefona laika joslas (UTC, Ņujorka, Tokija, Sidneja, Londona)', () => {
    const { execFileSync } = require('child_process');
    const mine = CASES.map(c => HA(c.oh, c.at, c));
    for (const tz of ['UTC', 'America/New_York', 'Asia/Tokyo', 'Australia/Sydney', 'Europe/London']) {
      const out = JSON.parse(execFileSync(process.execPath, [path.join(__dirname, 'hours-eval.js')], { env: Object.assign({}, process.env, { TZ: tz }), encoding: 'utf8' }));
      eq(out.tz, tz, 'ierīces josla');
      const diff = [], nulls = [];
      out.got.forEach((g, i) => { if (g === mine[i]) return; if (g === null) nulls.push(CASES[i].oh + ' @ ' + CASES[i].at); else diff.push(CASES[i].oh + ' @ ' + CASES[i].at + ': ' + g + ' ≠ ' + mine[i]); });
      ok(!diff.length, tz + ': cits rezultāts — ' + diff.slice(0, 3).join(' || '));
      // Ierīces vasaras laika maiņas tuvumā (neeksistējošs sienas pulkstenis / maiņa pirms nākamās) → null, nekad cits teksts
      ok(nulls.length <= 4, tz + ': par daudz „nerādīt” — ' + nulls.join(' || '));
    }
  });
  test('Darba laiki: vasaras laika maiņa — vietā (Rīga, Ņujorka) un ierīcē; divdomīgs laiks → null', () => {
    eq(HA('Mo-Su 02:00-05:00', '2026-03-29T01:30:00+02:00'), 'opening | Atver pēc 30 min', 'pavasarī pirms lēciena');
    eq(HA('Mo-Su 02:00-05:00', '2026-03-29T04:30:00+03:00'), 'closing | Slēdzas pēc 30 min', 'pēc lēciena');
    eq(HA('Mo-Su 03:00-04:00', '2026-10-25T03:30:00+03:00'), 'open | Atvērts līdz 04:00', 'rudenī — īstais laiks līdz 04:00 ir 90 min');
    eq(HA('Mo-Su 03:00-03:30', '2026-10-25T03:10:00+03:00'), null, 'maiņa divdomīgajā stundā');
    eq(HA('Mo-Su 01:00-04:00', '2027-03-14T01:30:00-05:00', { cc: 'us', lat: 40.71, lng: -74 }), 'open | Atvērts līdz 04:00', 'Ņujorkas lēciens');
    const fw = vm.runInContext('hoursFromWall', hctx);
    eq(fw({ y: 2026, mo: 3, d: 29, h: 3, mi: 30 }, 'Europe/Riga'), null, 'neeksistē');
    eq(fw({ y: 2026, mo: 10, d: 25, h: 3, mi: 30 }, 'Europe/Riga'), null, 'divreiz');
    eq(fw({ y: 2026, mo: 12, d: 16, h: 12, mi: 0 }, 'America/New_York'), Date.parse('2026-12-16T17:00:00Z'));
    const { execFileSync } = require('child_process');
    const lon = JSON.parse(execFileSync(process.execPath, ['-e', `const H=require(${JSON.stringify(path.join(__dirname, 'hours-eval.js'))});const c=H.hoursEvalContext();process.stdout.write(JSON.stringify(H.hoursEvalCase(c,{oh:'Mo-Su 02:00-05:00',at:'2026-03-29T01:30:00+02:00'})))`], { env: Object.assign({}, process.env, { TZ: 'Europe/London' }), encoding: 'utf8' }));
    eq(lon, null, 'ierīce Londonā: Rīgas 01:30 tajā naktī Londonā neeksistē → nerāda (nevis kļūdains laiks)');
    // Recenzents: ierīces vasaras laika maiņa līdz nākamajai maiņai (cita josla) — bibliotēka var izlaist stundu → ierīcē Rīgā nerāda
    const devCase = tz => JSON.parse(execFileSync(process.execPath, ['-e', `const H=require(${JSON.stringify(path.join(__dirname, 'hours-eval.js'))});const c=H.hoursEvalContext();process.stdout.write(JSON.stringify(H.hoursEvalCase(c,{oh:'Su 03:00-04:00',at:'2026-03-28T16:30:00-04:00',cc:'us',lat:40.71,lng:-74})))`], { env: Object.assign({}, process.env, { TZ: tz }), encoding: 'utf8' }));
    eq(devCase('Europe/Riga'), null, 'Ņujorka, ierīce Rīgā, Rīgas pavasara pāreja pirms svētdienas 03:00');
    eq(devCase('UTC'), 'closed | Slēgts · atver rīt 03:00', 'tā pati vieta, ierīce bez vasaras laika — pareizi „rīt”');
  });
  test('Darba laiki: nedrošs → null (komentārs, unknown, 18:00+, SH, PH bez datiem / bez reģiona, nav valsts / laika joslas)', () => {
    const at = '2026-12-16T12:00:00+02:00';
    for (const oh of ['unknown', 'Mo-Fr 10:00-18:00 "by appointment"', '"pēc pieraksta"', 'Mo-Fr 08:00-16:00; SH off', 'Mo-Su 18:00+', 'Mo-Fr 10:00-12:00+', 'Mo-Fr 10:00-18:00 || "call"'])
      eq(HA(oh, at), null, oh);
    eq(HA('Mo-Su 08:00-22:00; PH off', at, { cc: 'de', lat: 52.52, lng: 13.4 }), null, 'Vācija bez federālās zemes');
    eq(HA('Mo-Su 08:00-22:00; PH off', at, { cc: 'kz', lat: 43.24, lng: 76.89 }), null, 'valsts bez svētku datiem');
    eq(HA('Mo-Su 08:00-22:00', at, { cc: 'kz', lat: 43.24, lng: 76.89 }), 'open | Atvērts līdz 22:00', 'bez PH — der');
    const hoursAt = vm.runInContext('hoursAt', hctx);
    eq(hoursAt('Mo-Su 08:00-22:00', { lat: 56.95, lng: 24.1, at: Date.parse(at) }), null, 'nav valsts');
    eq(hoursAt('Mo-Su 08:00-22:00', { lat: 56.95, lng: 24.1, cc: 'lv', at: NaN }), null, 'nav laika');
    eq(hoursAt(null, { cc: 'lv' }), null); eq(hoursAt('   ', { cc: 'lv' }), null);
    // Bez tz-lookup: czTzAt klusi dotu Rīgu — ārpus Latvijas nedrīkst
    const zone = G('hoursZone'), had = ctx.tzlookup; delete ctx.tzlookup;
    try { eq(zone(52.52, 13.4, 'de'), null, 'Vācija bez tz-lookup → null'); eq(zone(56.95, 24.1, 'lv'), 'Europe/Riga'); }
    finally { if (had) ctx.tzlookup = had; }
    // Saullēkts/saulriets: tikai, ja vietas josla = ierīces josla (suncalc rēķina ierīces laikā)
    const dev = new Intl.DateTimeFormat().resolvedOptions().timeZone;
    const sun = hoursAt('sunrise-sunset', { lat: 40.71, lng: -74, cc: 'us', at: Date.parse('2026-06-04T16:00:00Z') });
    if (dev !== 'America/New_York') eq(sun, null, 'cita josla → saulrietu nerāda');
  });
  test('Darba laiki: svētki — Latvija (18.11., Ziemassvētki, Lieldienas, Jāņi) un citas valstis; svētku valstu saraksts sakrīt ar bibliotēku', () => {
    eq(HA('Mo-Su 08:00-22:00; PH off', '2026-11-18T12:00:00+02:00'), 'closed | Slēgts · atver rīt 08:00');
    eq(HA('Mo-Su 08:00-22:00; PH off', '2026-12-24T12:00:00+02:00'), 'closed | Slēgts · atver svētdien 08:00', '24., 25., 26. decembris');
    eq(HA('Mo-Fr 08:00-17:00; PH off', '2027-03-29T10:00:00+03:00'), 'closed | Slēgts · atver rīt 08:00', 'Otrās Lieldienas 2027');
    eq(HA('Mo-Sa 08:00-20:00; Su,PH 10:00-16:00', '2026-06-23T12:00:00+03:00'), 'open | Atvērts līdz 16:00', 'Līgo diena');
    eq(HA('Mo-Sa 08:00-20:00; PH off', '2026-06-04T12:00:00+02:00', { cc: 'de', state: 'Bayern', lat: 48.14, lng: 11.58 }), 'closed | Slēgts · atver rīt 08:00', 'Bavārijā Fronleichnam');
    eq(HA('Mo-Sa 08:00-20:00; PH off', '2026-06-04T12:00:00+02:00', { cc: 'de', state: 'Berlin', lat: 52.52, lng: 13.4 }), 'open | Atvērts līdz 20:00', 'Berlīnē nav');
    // Katrai HOURS_PH_CC valstij bibliotēkā ir PH; ad, al, li (bez PH) — nav sarakstā
    const Lib = vm.runInContext('opening_hours', hctx), PH = vm.runInContext('HOURS_PH_CC', hctx), REG = vm.runInContext('HOURS_PH_REGIONAL', hctx);
    const works = cc => { const e = console.error; console.error = () => {}; try { new Lib('Mo-Su 08:00-20:00; PH off', { lat: '50', lon: '10', address: { country_code: cc, state: '' } }, { mode: 0, tag_key: 'opening_hours' }).getState(new Date(2026, 5, 4, 12)); return true; } catch { return false; } finally { console.error = e; } };
    const notOk = [...PH].filter(cc => !REG.has(cc) && !works(cc));
    ok(!notOk.length, 'sarakstā, bet bibliotēkai nav PH: ' + notOk.join());
    for (const cc of ['ad', 'al', 'li', 'kz', 'tr']) ok(!PH.has(cc) && !works(cc), cc + ' — PH nav');
    eq(PH.size, 58, 'valstu skaits ar PH (opening_hours 3.16.0)');
  });
  test('Darba laiki: check_date vecāks par 24 mēnešiem → statuss bez krāsas (stale); teksts un tulkojumi LV / EN / RU', () => {
    const cs = G('hoursCheckStale'), at = Date.parse('2026-12-16T12:00:00Z');
    eq(cs('2024-12-01', at), true); eq(cs('2025-01-10', at), false); eq(cs('2023', at), true); eq(cs('2025-06', at), false); eq(cs('', at), false); eq(cs('vakar', at), false);
    const had = ctx.tzlookup; ctx.tzlookup = require('../vendor/tz-lookup-11.8.0.js');
    try {
      const st = G('placeStatus');
      const p = { oh: 'Mo-Fr 08:00-18:00', lat: 56.95, lng: 24.1, chk: '2023-05-01' };
      eq(JSON.stringify(st(p, new Date(at))), JSON.stringify({ state: 'open', text: 'Atvērts līdz 18:00', stale: true, checked: '2023' }));
      ok(czAppSrc().includes("chk.textContent = ` · pārbaudīts ${st.checked}`"), 'veci dati — teksts „· pārbaudīts 2023” (ne tikai bez krāsas)');
      eq(st(Object.assign({}, p, { chk: '2026-01-01' }), new Date(at)).stale, false);
      eq(st({ oh: 'Mo-Su 09:00-21:00', lat: 53.9, lng: 27.56 }, new Date('2026-12-16T16:00:00Z')).text, 'Atvērts līdz 21:00', 'Minskā (UTC+3) — vietas laikā, ne telefona');
    } finally { if (had) ctx.tzlookup = had; else delete ctx.tzlookup; }
    const w = { CZ_I18N_TEST: true }; vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'i18n.js'), 'utf8'), { window: w, globalThis: w });
    const dict = l => { const x = {}; vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'i18n-' + l + '.js'), 'utf8'), { window: x }); return x.CZ_I18N[l]; };
    const en = w.CZ_I18N_API.czI18nMake(dict('en')).tr, ru = w.CZ_I18N_API.czI18nMake(dict('ru')).tr;
    const T = [['Atvērts līdz 22:00', 'Open until 22:00', 'Открыто до 22:00'], ['Atvērts līdz rīt 02:00', 'Open until tomorrow 02:00', 'Открыто до завтра 02:00'],
      ['Atvērts līdz pirmdien 09:00', 'Open until Monday 09:00', 'Открыто до понедельника 09:00'], ['Slēdzas pēc 20 min', 'Closes in 20 min', 'Закроется через 20 мин'],
      ['Atver pēc 45 min', 'Opens in 45 min', 'Откроется через 45 мин'], ['Slēgts · atver 10:00', 'Closed · opens 10:00', 'Закрыто · откроется в 10:00'],
      ['Slēgts · atver rīt 08:00', 'Closed · opens tomorrow 08:00', 'Закрыто · откроется завтра в 08:00'],
      ['Slēgts · atver otrdien 08:00', 'Closed · opens Tuesday 08:00', 'Закрыто · откроется во вторник в 08:00'],
      ['Atvērts visu diennakti', 'Open 24 hours', 'Открыто круглосуточно'], ['Slēgts', 'Closed', 'Закрыто'],
      ['Slēgts · atver 08.01. 10:00', 'Closed · opens 08.01. 10:00', 'Закрыто · откроется 08.01. в 10:00'], ['Atvērts līdz piektdien 24:00', 'Open until Friday 24:00', 'Открыто до пятницы 24:00'],
      ['· pārbaudīts 2023', '· checked 2023', '· проверено 2023']];
    for (const [lv, e, r] of T) { eq(en(lv), e, 'EN ' + lv); eq(ru(lv), r, 'RU ' + lv); }
    for (const d of ['svētdien', 'pirmdien', 'otrdien', 'trešdien', 'ceturtdien', 'piektdien', 'sestdien'])
      for (const lv of ['Atvērts līdz ' + d + ' 10:00', 'Slēgts · atver ' + d + ' 10:00']) { ok(!en(lv).includes(d), 'EN bez latviešu dienas: ' + en(lv)); ok(!ru(lv).includes(d), 'RU: ' + ru(lv)); }
  });
  test('Darba laiki: ātrums — 25 vietas kešā < 50 ms; bibliotēkas objekti kešā (≤ 500)', () => {
    const hoursAt = vm.runInContext('hoursAt', hctx), vals = CASES.filter(c => c.g === 'lv-common').slice(0, 25).map(c => c.oh);
    const run = at => { const t = process.hrtime.bigint(); for (const v of vals) hoursAt(v, { lat: 56.95, lng: 24.1, cc: 'lv', at }); return Number(process.hrtime.bigint() - t) / 1e6; };
    const first = run(Date.parse('2026-12-16T21:45:00+02:00')), again = run(Date.parse('2026-12-16T21:46:00+02:00'));
    ok(first < 1500, 'pirmā reize (ar parsēšanu) ' + first.toFixed(1) + ' ms');
    ok(again < 50, '25 vietas kešā ' + again.toFixed(1) + ' ms');
    ok(fs.readFileSync(path.join(__dirname, '..', 'hours.js'), 'utf8').includes('limit = new Date(L.getTime() + HOURS_HORIZON_MS), nd = obj.getNextChange(L, limit)'), 'nākamā maiņa ar bibliotēkas getNextChange (8 dienas), nevis 5 min cikls');
  });
  // Darba laiki, 2. posms (26.12.2026): ierašanās brīdis maršruta kartītē (hours.js hoursArrival) un galamērķa darba laika avoti (hours-dest.js)
  test('Darba laiki 2. posms: ierodoties — var nepaspēt (−15 … +5 min), slēgts, vēl nav atvērts; citādi nekā', () => {
    // Telefona josla — Rīga neatkarīgi no testa datora (CI: UTC); hoursAt pats no ierīces joslas nav atkarīgs (tests augstāk)
    const actx = HE.hoursEvalContext(); vm.runInContext("hoursDeviceZone = () => 'Europe/Riga';", actx);
    const arr = vm.runInContext('hoursArrival', actx), lab = vm.runInContext('hoursArrivalLabel', actx);
    const RG = { lat: 56.95, lng: 24.1 }, T = s => Date.parse(s);
    const A = (oh, now, eta, p = RG) => { const l = lab(arr(oh, p, T(now), T(eta))); return l ? l.kind + ' | ' + l.text + (l.sub ? ' | ' + l.sub : '') + (l.local ? ' | local' : '') : null; };
    const D = '2027-01-13T', Z = '+02:00', W = 'Mo-Su 08:00-21:00';   // trešdiena, nav svētku
    eq(A(W, D + '19:00' + Z, D + '21:40' + Z), 'closed | Ieradīsies 21:40, bet slēdzas 21:00 | Slēgts · atver rīt 08:00');
    eq(A(W, D + '20:30' + Z, D + '20:45' + Z), 'tight | Var nepaspēt: ieradīsies 20:45, slēdzas 21:00', 'tieši 15 min pirms');
    eq(A(W, D + '20:30' + Z, D + '20:44' + Z), null, '16 min pirms — viss kārtībā');
    eq(A(W, D + '20:40' + Z, D + '21:05' + Z), 'tight | Var nepaspēt: ieradīsies 21:05, slēdzas 21:00', 'tieši 5 min pēc');
    eq(A(W, D + '20:40' + Z, D + '21:06' + Z), 'closed | Ieradīsies 21:06, bet slēdzas 21:00 | Slēgts · atver rīt 08:00', '6 min pēc — slēgts');
    eq(A(W, D + '07:00' + Z, D + '07:40' + Z), 'opens | Ieradīsies 07:40, atver 08:00');
    eq(A(W, D + '21:30' + Z, D + '21:50' + Z), 'closed | Ieradīsies 21:50 — slēgts | Slēgts · atver rīt 08:00', 'jau slēgts');
    eq(A(W, D + '12:00' + Z, D + '12:40' + Z), null, 'atvērts — nekā');
    eq(A('24/7', D + '23:00' + Z, D + '23:50' + Z), null);
    eq(A('Mo-Su 08:00-24:00', D + '23:30' + Z, D + '23:50' + Z), 'tight | Var nepaspēt: ieradīsies 23:50, slēdzas 24:00', 'pusnakts — 24:00');
    eq(A('Mo-Fr 09:00-18:00', '2027-01-15T17:00' + Z, '2027-01-15T19:00' + Z), 'closed | Ieradīsies 19:00, bet slēdzas 18:00 | Slēgts · atver pirmdien 09:00', 'piektdien → pirmdien');
    for (const oh of ['unknown', 'Mo-Su 08:00-21:00 "pēc pieraksta"', 'Mo-Su 18:00+', '', 'Mo-Fr 08:00-16:00; SH off']) eq(A(oh, D + '20:40' + Z, D + '21:40' + Z), null, 'nedrošs: ' + oh);
    eq(arr(W, RG, T(D + '21:00' + Z), T(D + '20:00' + Z)), null, 'ierašanās pirms „tagad” — nekā');
    eq(A(W, '2026-12-23T19:00' + Z, '2026-12-23T21:40' + Z), 'closed | Ieradīsies 21:40, bet slēdzas 21:00', 'nākamā diena — Ziemassvētku vakars (PH, pierakstā nav) → bez atvēršanas laika');
    // Vietas laika josla, nevis telefona: Helsinkos (UTC+2 kā Rīga) — nav „vietējais laiks”; Berlīnē — ir, laiki Berlīnes
    eq(A(W, D + '19:00' + Z, D + '21:40' + Z, { lat: 60.17, lng: 24.94 }), 'closed | Ieradīsies 21:40, bet slēdzas 21:00 | Slēgts · atver rīt 08:00', 'Helsinki');
    eq(A('Mo-Sa 08:00-20:00', D + '20:40' + Z, D + '21:40' + Z, { lat: 52.52, lng: 13.405 }), 'closed | Ieradīsies 20:40, bet slēdzas 20:00 | Slēgts · atver rīt 08:00 | local', 'Berlīne');
    // Ierašanās pāri vasaras laika maiņai (Rīga 29.03.2026 03:00 → 04:00; 28.03.2027 ir Lieldienas)
    eq(A('Mo-Su 04:00-23:00', '2026-03-29T02:30' + Z, '2026-03-29T04:20+03:00'), null, 'pēc lēciena atvērts — nekā');
    eq(A('Mo-Su 05:00-23:00', '2026-03-29T02:30' + Z, '2026-03-29T04:20+03:00'), 'opens | Ieradīsies 04:20, atver 05:00', 'vietas laikā pēc lēciena');
    // Neatkarīgais pārskats: slēdz un atkal atver pirms ierašanās — nevis vakardienas / pusdienu „slēdzas”
    eq(A('Mo-Su 09:00-12:00,13:00-18:00', D + '11:50' + Z, D + '12:58' + Z), 'opens | Ieradīsies 12:58, atver 13:00', 'pusdienu pārtraukums');
    eq(A('Mo-Su 09:00-18:00', D + '10:00' + Z, '2027-01-14T08:00' + Z), 'opens | Ieradīsies 08:00, atver 09:00', 'nākamajā rītā — nevis „slēdzas 18:00”');
    eq(A('Mo-Su 09:00-18:00', D + '08:00' + Z, D + '18:02' + Z), 'tight | Var nepaspēt: ieradīsies 18:02, slēdzas 18:00', 'atver un slēdz brauciena laikā, ierašanās 2 min pēc');
    eq(A('Mo-Su 09:00-18:00', D + '08:00' + Z, D + '18:30' + Z), 'closed | Ieradīsies 18:30 — slēgts | Slēgts · atver rīt 09:00', 'atver un slēdz brauciena laikā');
    eq(A('Mo-Su 08:00-21:00', '2027-01-15T23:30' + Z, '2027-01-16T00:30' + Z), 'opens | Ieradīsies 00:30, atver 08:00', 'pāri pusnaktij — tās pašas dienas rīts');
    eq(A('Mo-Fr 08:00-21:00', '2027-01-15T23:30' + Z, '2027-01-16T00:30' + Z), 'closed | Ieradīsies 00:30 — slēgts | Slēgts · atver pirmdien 08:00', '„kad atvērs” skatīts no tagad (piektdienas vakars)');
    // Otrā pārskata kārta: „atver” tikai, ja drīz (≤ 3 h); citādi — „bet slēdzas …”; ierašanās veselā minūtē
    eq(A('Mo-Su 20:00-02:00', D + '01:30' + Z, D + '02:10' + Z), 'closed | Ieradīsies 02:10, bet slēdzas 02:00 | Slēgts · atver 20:00', 'nakts bārs — slēdz 02:00, atver tikai vakarā');
    eq(A('Mo-Su 08:00-24:00', D + '23:30' + Z, '2027-01-14T00:30' + Z), 'closed | Ieradīsies 00:30, bet slēdzas 24:00 | Slēgts · atver rīt 08:00', 'slēdz pusnaktī');
    eq(A(W, D + '20:40' + Z, D + '21:05:30' + Z), 'tight | Var nepaspēt: ieradīsies 21:05, slēdzas 21:00', '21:05:30 = 21:05 (krāsa sakrīt ar rādīto laiku)');
    const st = lab(arr(W, Object.assign({ chk: '2022-01-10' }, RG), T(D + '19:00' + Z), T(D + '21:40' + Z)));
    ok(st.stale === true && st.checked === '2022', 'veci dati — kartītei „darba laiks pārbaudīts 2022”');
    // Tulkojumi: katram tekstam EN / RU (ar {*})
    const dict = f => new Function(fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/^[\s\S]*?=\s*\{/, 'return {').replace(/;\s*$/, ''))();
    for (const f of ['i18n-en.js', 'i18n-ru.js']) { const d = dict(f);
      for (const k of ['Var nepaspēt: ieradīsies {*}, slēdzas {*}', 'Ieradīsies {*}, bet slēdzas {*}', 'Ieradīsies {*} — slēgts', 'Ieradīsies {*}, atver {*}', 'vietējais laiks', 'darba laiks pārbaudīts {*}', 'Braukt tik un tā'])
        ok(d[k] && (k.split('{*}').length === d[k].split('{*}').length || d[k].includes('{1}')), f + ': ' + k); }
  });
  test('Darba laiki 3. posms: navigācijā — klusa rindiņa (bez ierašanās minūtes), histerēze 2 min / 5 min / pēc pārrēķina; ierodoties „Slēdzas pēc …”', () => {
    const actx = HE.hoursEvalContext(); vm.runInContext("hoursDeviceZone = () => 'Europe/Riga';", actx);
    const G3 = n => vm.runInContext(n, actx), arr = G3('hoursArrival'), nl = G3('hoursNavLabel'), step = G3('hoursNavStep'), note = G3('hoursArriveNote');
    const RG = { lat: 56.95, lng: 24.1 }, T = s => Date.parse(s), D = '2027-01-13T', Z = '+02:00', W = 'Mo-Su 08:00-21:00', M = 60000;
    const L = (oh, now, eta, p = RG) => { const l = nl(arr(oh, p, T(now), T(eta))); return l ? l.kind + ' | ' + l.text + (l.local ? ' | local' : '') : null; };
    eq(L(W, D + '20:40' + Z, D + '20:55' + Z), 'tight | Var nepaspēt — slēdzas 21:00');
    eq(L(W, D + '19:00' + Z, D + '21:40' + Z), 'closed | Slēgts no 21:00');
    eq(L(W, D + '21:30' + Z, D + '21:50' + Z), 'closed | Ierodoties būs slēgts');
    eq(L(W, D + '07:00' + Z, D + '07:40' + Z), 'opens | Vēl slēgts — atver 08:00');
    eq(L(W, D + '12:00' + Z, D + '12:40' + Z), null);
    eq(L('Mo-Sa 08:00-20:00', D + '20:40' + Z, D + '21:40' + Z, { lat: 52.52, lng: 13.405 }), 'closed | Slēgts no 20:00 | local', 'Berlīne — vietējais laiks');
    eq(nl(arr(W, RG, T(D + '20:40' + Z), T(D + '20:52' + Z))).key, nl(arr(W, RG, T(D + '20:41' + Z), T(D + '20:56' + Z))).key, 'atslēgā nav ierašanās minūtes');
    // Histerēze: navigācijas sākumā — uzreiz; ETA ±2 min — nepārrēķina; maiņa < 5 min pēc iepriekšējās — gaida; pēc pārrēķina 1 min — nekā
    const t0 = T(D + '20:30' + Z), ev = eta => nl(arr(W, RG, t0, eta));
    let r = step(null, ev, t0, T(D + '20:40' + Z), Infinity);
    ok(r.changed && r.mem.shown === null, 'sākums: atvērts ierodoties — nekā (bet stāvoklis zināms)');
    let calls = 0; const evc = eta => { calls++; return ev(eta); };
    r = step(r.mem, evc, t0 + M, T(D + '20:41:30' + Z), Infinity);
    ok(!r.changed && calls === 0, 'ETA pārbīdījās ≤ 2 min — nevērtē vispār');
    r = step(r.mem, evc, t0 + 2 * M, T(D + '20:50' + Z), Infinity);
    ok(!r.changed && r.mem.pending && calls === 1, 'kategorija mainītos (var nepaspēt), bet iepriekšējā turas < 5 min — gaida');
    r = step(r.mem, evc, t0 + 3 * M, T(D + '20:50' + Z), Infinity);
    ok(!r.changed && calls === 1, 'tas pats ETA, gaidīšana vēl nav beigusies — nevērtē');
    r = step(r.mem, evc, t0 + 5 * M, T(D + '20:50' + Z), Infinity);
    ok(r.changed && r.mem.shown.kind === 'tight' && calls === 2, 'pēc 5 min — maiņa uz „var nepaspēt”');
    const before = r.mem;
    r = step(r.mem, evc, t0 + 11 * M, T(D + '21:20' + Z), 0.5 * M);
    ok(!r.changed && r.mem.key === before.key, 'tūlīt pēc pārrēķina (30 s) — nemaina');
    r = step(r.mem, evc, t0 + 12 * M, T(D + '21:20' + Z), 1.5 * M);
    ok(r.changed && r.mem.shown.kind === 'closed', 'pēc minūtes — slēgts');
    r = step(r.mem, evc, t0 + 13 * M, T(D + '20:52' + Z), Infinity);
    ok(!r.changed && r.mem.pending, 'svārstība atpakaļ < 5 min — rindiņa nelēkā');
    r = step(r.mem, evc, t0 + 14 * M, T(D + '21:20' + Z), Infinity);
    ok(!r.changed && !r.mem.pending, 'atpakaļ tajā pašā kategorijā — gaidīšana atcelta');
    // Svārstības ar troksni: ETA ±3 min ap slēgšanu 60 min laikā — ne vairāk kā 60 / 5 = 12 maiņas, īstenībā daudz mazāk
    let m = null, changes = 0; for (let i = 0; i <= 60; i++) { const now = t0 + i * M, rr = step(m, eta => nl(arr(W, RG, now, eta)), now, T(D + '20:58' + Z) + (i % 2 ? 3 : -3) * M, Infinity); m = rr.mem; if (rr.changed) changes++; }
    ok(changes <= 13, 'trokšņains ETA — rindiņa nemirgo: ' + changes);
    // Otrā pārskata kārta: „slēgts” paliek „slēgts” (pēc slēgšanas teksts mainītos — rindiņa ne), pārrēķina vecums ar to pašu pulksteni
    let mc = step(null, eta => nl(arr(W, RG, T(D + '20:30' + Z), eta)), T(D + '20:30' + Z), T(D + '21:40' + Z), Infinity).mem;
    eq(mc.shown.text, 'Slēgts no 21:00');
    const rc = step(mc, eta => nl(arr(W, RG, T(D + '21:10' + Z), eta)), T(D + '21:10' + Z), T(D + '21:45' + Z), Infinity);
    ok(!rc.changed && rc.mem.shown.text === 'Slēgts no 21:00', 'pēc 21:00 — „Ierodoties būs slēgts” tā pati kategorija, nemaina');
    ok(step(mc, eta => nl(arr(W, RG, T(D + '20:40' + Z), eta)), T(D + '20:40' + Z), T(D + '20:55' + Z), -5).changed, 'negatīvs vecums (cits pulkstenis) netiek uzskatīts par „tikko pārrēķināts” — maiņa notiek');
    // Ierodoties
    const N = (oh, at, p = RG) => { const x = note(oh, p, T(at)); return x ? x.kind + ' | ' + x.text : null; };
    eq(N(W, D + '20:45' + Z), 'closing | Slēdzas pēc 15 min (21:00)');
    eq(N(W, D + '20:20' + Z), null, '40 min — nekā');
    eq(N(W, D + '21:10' + Z), 'closed | Slēgts no 21:00', 'slēdza pirms 10 min (ceļā bija „var nepaspēt”)');
    eq(N(W, D + '21:20' + Z), null, 'slēdza pirms 20 min — nekā (to rādīja ceļā)');
    eq(N('Mo-Su 09:00-12:00,13:00-18:00', D + '12:10' + Z), 'opening | Atver pēc 50 min', 'pusdienu pārtraukums — nevis „Slēgts no 12:00”');
    eq(N('Mo-Su 08:00-24:00', D + '23:50' + Z), 'closing | Slēdzas pēc 10 min (24:00)');
    eq(N('unknown', D + '20:45' + Z), null);
    eq(N(W, D + '20:45' + Z, Object.assign({ chk: '2020-01-01' }, RG)), null, 'veci dati — nekā');
    const dict = f => new Function(fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/^[\s\S]*?=\s*\{/, 'return {').replace(/;\s*$/, ''))();
    for (const f of ['i18n-en.js', 'i18n-ru.js']) { const d = dict(f);
      for (const k of ['Var nepaspēt — slēdzas {*}', 'Slēgts no {*}', 'Ierodoties būs slēgts', 'Vēl slēgts — atver {*}', 'Slēdzas pēc {*} min ({*})', 'vietējais laiks', 'darba laiks pārbaudīts {*}']) ok(d[k] && k.split('{*}').length === d[k].split('{*}').length, f + ': ' + k); }
    const app = fs.readFileSync(path.join(__dirname, '..', 'app-gl.js'), 'utf8'), html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
    ok(app.includes("if (typeof czNavHours === 'function') czNavHours(p.timeLeft);") && app.includes("typeof czArriveHours === 'function' ? czArriveHours() : null") && app.includes("if (typeof czEtaHoursSync === 'function') czEtaHoursSync();"), 'navigācija, ierašanās un „Centrēt” saslēgti');
    ok(html.indexOf('<div class="eta-hours" id="etaHours" hidden></div>') > html.indexOf('id="endNav"') && html.indexOf('<div class="eta-hours" id="etaHours" hidden></div>') < html.indexOf('</footer>') && html.includes('<div id="etaHoursSr" class="sr-only" aria-live="polite" aria-atomic="true"></div>'), 'rindiņa joslā (visā platumā); ekrāna lasītājam atsevišķi');
  });
  test('„Beigt?” vieta — pārrēķina arī pēc spidometra / brīdinājuma pārejas beigām (CI 27.12: mērīts pārejas vidū)', () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'end-confirm.js'), 'utf8');
    ok(src.includes("for (const id of ['limitBadge', 'nextSign'])") && src.includes("el.addEventListener('transitionend', () => { if (!box.hidden) czEndPlaceBox(box); })"), 'transitionend → czEndPlaceBox');
  });
  test('Darba laiki: EN 12 h lokālē — tas pats formāts kā ierašanās laikam (czClock), visos posmos; LV / RU / en-GB — 24 h', () => {
    const mk = loc => { const c = HE.hoursEvalContext(); vm.runInContext(`hoursDeviceZone = () => 'Europe/Riga'; czLoc = () => ${JSON.stringify(loc)};`, c); return c; };
    const clock = (loc, h, m) => new Date(Date.UTC(2000, 0, 1, h, m)).toLocaleTimeString(loc, { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' });   // = units.js czClock
    const RG = { lat: 56.95, lng: 24.1 }, T = s => Date.parse(s), D = '2027-01-13T', Z = '+02:00', W = 'Mo-Su 08:00-21:00';
    const us = mk('en-US'), G = n => vm.runInContext(n, us);
    const p9 = clock('en-US', 21, 0), p940 = clock('en-US', 21, 40), a8 = clock('en-US', 8, 0);
    ok(/PM/.test(p9), 'en-US — 12 h: ' + p9);
    eq(G('hoursLabel')(G('hoursAt')(W, { lat: 56.95, lng: 24.1, cc: 'LV', at: T(D + '12:00' + Z) }), T(D + '12:00' + Z)).text, `Atvērts līdz ${p9}`, '1. posms — saraksts');
    eq(G('hoursArrivalLabel')(G('hoursArrival')(W, RG, T(D + '19:00' + Z), T(D + '21:40' + Z))).text, `Ieradīsies ${p940}, bet slēdzas ${p9}`, '2. posms — kartīte');
    eq(G('hoursNavLabel')(G('hoursArrival')(W, RG, T(D + '20:40' + Z), T(D + '20:55' + Z))).text, `Var nepaspēt — slēdzas ${p9}`, '3. posms — navigācija');
    eq(G('hoursArriveNote')(W, RG, T(D + '20:45' + Z)).text, `Slēdzas pēc 15 min (${p9})`, '3. posms — ierodoties');
    eq(G('hoursOpenAt')('Mo-Su 08:00-23:00', RG, T(D + '20:50' + Z)).text, `Atvērts līdz ${clock('en-US', 23, 0)}`, '4. posms — alternatīvas');
    eq(G('hoursArrivalLabel')(G('hoursArrival')(W, RG, T(D + '07:00' + Z), T(D + '07:40' + Z))).text, `Ieradīsies ${clock('en-US', 7, 40)}, atver ${a8}`);
    eq(G('hoursClockFmt')('24:00'), clock('en-US', 0, 0), 'pusnakts 12 h formātā');
    for (const loc of ['lv-LV', 'ru-RU', 'en-GB']) eq(vm.runInContext('hoursClockFmt', mk(loc))('21:00'), '21:00', loc + ' — 24 h');
    eq(vm.runInContext('hoursClockFmt', mk('en-GB'))('24:00'), '24:00', '24 h lokālē „līdz 24:00” paliek');
  });
  test('Darba laiki 4. posms: „Tikai atvērtās” filtrs un „Atrast atvērtu tuvumā” — atvērts ierodoties (≥ 15 min), līdz 5, tuvākās pēc laika', () => {
    const actx = HE.hoursEvalContext(); vm.runInContext("hoursDeviceZone = () => 'Europe/Riga';", actx);
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'hours-alt.js'), 'utf8').replace(/\nif \(typeof module[\s\S]*$/, '\n'), actx);
    const G4 = n => vm.runInContext(n, actx), oa = G4('hoursOpenAt'), pick = G4('czAltPick'), filt = G4('czOpenFilter');
    const RG = { lat: 56.95, lng: 24.1 }, T = s => Date.parse(s), D = '2027-01-13T', Z = '+02:00';
    const O = (oh, at, p = RG) => { const r = oa(oh, p, T(at)); return r ? r.eta + ' | ' + r.text : null; };
    eq(O('Mo-Su 08:00-23:00', D + '20:50' + Z), '20:50 | Atvērts līdz 23:00');
    eq(O('Mo-Su 08:00-21:00', D + '20:50' + Z), null, '10 min līdz slēgšanai — nav „droši atvērts”');
    eq(O('Mo-Su 08:00-21:00', D + '20:44' + Z), '20:44 | Atvērts līdz 21:00', 'tieši 16 min');
    eq(O('24/7', D + '20:50:40' + Z), '20:50 | Atvērts visu diennakti');
    eq(O('Mo-Su 08:00-23:00', D + '20:50' + Z, Object.assign({ chk: '2020-01-01' }, RG)), null, 'veci dati — nē');
    for (const oh of ['unknown', 'Mo-Su 08:00-23:00 "x"', '']) eq(O(oh, D + '20:50' + Z), null, oh);
    const now = T(D + '20:40' + Z), P = (name, oh) => ({ name, oh, lat: 56.95, lng: 24.1 });
    const cands = [P('A', 'Mo-Su 08:00-23:00'), P('B', 'Mo-Su 08:00-21:00'), P('C', '24/7'), P('D', ''), P('E', 'Mo-Su 08:00-23:00'), P('F', '24/7'), P('G', '24/7'), P('H', '24/7')];
    const got = pick(cands, [900, 300, 1200, 60, 120, null, 400, 500], now);
    eq(got.map(p => p.name + ' ' + p.arrSt.eta).join(), 'E 20:42,G 20:46,H 20:48,A 20:55,C 21:00', 'B (var nepaspēt) un D (nezināms) prom, F bez ceļa prom, līdz 5, pēc laika');
    eq(JSON.stringify(filt([{ state: 'open' }, null, { state: 'closed' }, { state: 'closing' }, { state: 'opening' }, null], false)), JSON.stringify({ show: [0, 3], unknown: 2 }));
    eq(JSON.stringify(filt([{ state: 'open' }, null, { state: 'closed' }], true)), JSON.stringify({ show: [0, 1], unknown: 0 }), '„rādīt” — nezināmās beigās, slēgtās nekad');
    eq(JSON.stringify(filt([{ state: 'open', stale: true }, { state: 'closed', stale: true }], false)), JSON.stringify({ show: [], unknown: 2 }), 'veci dati — kā nezināmi');
    ok(['crisis', 'medical', 'parking', 'park'].every(k => G4('CZ_OPEN_NOFILTER').has(k)) && !G4('CZ_OPEN_NOFILTER').has('fuel'), 'palīdzībai, medicīnai, stāvvietām, parkiem — filtra nav');
    const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8'), pl = fs.readFileSync(path.join(__dirname, '..', 'app-places-gl.js'), 'utf8');
    ok(html.includes('<button id="placesOpenOnly" class="chip open-only" type="button" aria-pressed="false">Tikai atvērtās</button>') && html.indexOf('src="hours-alt.js') > html.indexOf('src="hours-dest.js'), 'filtra poga un ielāde');
    ok(pl.includes('czOpenFilter(sts, czOpenShowUnknown)') && pl.includes('typeof hoursLib === \'function\' && hoursLib()'), 'filtrs tikai, kad bibliotēka ielādēta (citādi rāda visas)');
    ok(fs.readFileSync(path.join(__dirname, '..', 'hours-dest.js'), 'utf8').includes("if (!a.stale && typeof czAltButton === 'function') czAltButton(card);"), 'poga kartītes brīdinājumā');
  });
  test('Darba laiki 2. posms: galamērķa darba laiks — Nominatim extratags (tas pats pieprasījums), Overpass tikai pēc ID, kartīte un saraksts saslēgti', () => {
    const H = require(path.join(__dirname, '..', 'hours-dest.js'));
    const J = x => JSON.stringify(x);
    eq(J(H.czOhId('N123')), J({ type: 'node', id: '123' })); eq(J(H.czOhId('W5')), J({ type: 'way', id: '5' })); eq(J(H.czOhId('R7')), J({ type: 'relation', id: '7' }));
    for (const bad of ['', 'n123', 'X1', 'N', 'N1;out', 'N12.5', null]) eq(H.czOhId(bad), null, 'nederīgs: ' + bad);
    const q = H.czOhOverpassQuery('W42');
    eq(q, '[out:json][timeout:10];\nway(42);\nout tags;', 'tikai ID — bez koordinātām, bez apgabala');
    eq(H.czOhOverpassQuery('N1);node(around:1,56.9,24.1'), null, 'ievietots vaicājums netiek pieņemts');
    eq(J(H.czOhFromTags({ opening_hours: 'Mo 09-17', check_date: '2024-01-01', 'check_date:opening_hours': '2025-02-02' })), J({ oh: 'Mo 09-17', chk: '2025-02-02' }));
    eq(J(H.czOhFromTags(null)), J({ oh: '', chk: '' }));
    ok(H.czOhKnown({ oh: '' }) && !H.czOhKnown({}) && !H.czOhKnown(null), 'tukšs oh — „meklēts, nav” (Overpass vairs nejautā)');
    const app = fs.readFileSync(path.join(__dirname, '..', 'app-gl.js'), 'utf8');
    ok(app.includes('namedetails=1&extratags=1&limit=6') && app.includes("cachedJson('nominatim4',"), 'Nominatim — extratags tajā pašā pieprasījumā, jauna keša atslēga (vecie ieraksti bez darba laika netiek ņemti)');
    const ni = new Function(app.slice(app.indexOf('function nominatimItem('), app.indexOf('\n}\n', app.indexOf('function nominatimItem(')) + 3) + '; return nominatimItem;')();
    const it = ni({ name: 'X', lat: '56.9', lon: '24.1', display_name: 'X, Rīga', osm_type: 'node', osm_id: 9, address: {}, extratags: { opening_hours: 'Mo-Su 10:00-22:00', check_date: '2023-05-01' } });
    eq(J([it.oh, it.chk, it.osm]), J(['Mo-Su 10:00-22:00', '2023-05-01', 'N9']));
    eq(ni({ name: 'Y', lat: '1', lon: '2', display_name: 'Y', address: {} }).oh, '', 'bez extratags — tukšs');
    ok(app.includes("if (typeof czRouteHours === 'function') czRouteHours(route);") && app.includes('czOhDest(place, searchRows)') && app.includes('czResultHours(btn, it)'), 'kartīte, galamērķis un saraksts saslēgti');
    ok(app.includes('state.nav.routeFor = dest;') && app.includes('state.nav.routeFromMe = from === state.me;'), 'kartīte — tikai šī galamērķa maršruts no tavas vietas');
    const places = fs.readFileSync(path.join(__dirname, '..', 'app-places-gl.js'), 'utf8');
    ok(places.includes("oh: p.oh ? p.oh : p.det ? '' : undefined, chk: p.chk || ''"), '„Atrast tuvumā” → galamērķim darba laiks līdzi');
    const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
    ok(html.includes('<div class="route-hours" id="routeHours" role="status"></div>') && html.includes('<span class="sn-go">Sākt</span><span class="sn-any" hidden>Braukt tik un tā</span>'), 'kartītē statusa rinda un „Braukt tik un tā”');
    ok(html.indexOf('src="hours-dest.js') > html.indexOf('src="app-places-gl.js') && html.indexOf('src="hours-dest.js') > html.indexOf('src="hours.js'), 'ielādes secība');
    const wf = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'tests.yml'), 'utf8');
    ok(wf.includes('node tests/hours-dest-smoke.js'), 'pārlūka tests CI');
  });
  test('Darba laiki: bibliotēka — atkārtojama būvēšana (SHA), licences, vēlā ielāde (lazy.js), bezsaiste (sw.js), līdz ielādei tikai 24/7', async () => {
    const R = f => fs.readFileSync(path.join(__dirname, '..', f));
    const b = await import(require('url').pathToFileURL(path.join(__dirname, '..', 'tools', 'build-opening-hours.mjs')).href);
    const sha = buf => require('crypto').createHash('sha256').update(buf).digest('hex');
    eq(sha(R(b.OUT_JS)), b.OUT_SHA.js, b.OUT_JS + ' — tieši tas, ko uzbūvē tools/build-opening-hours.mjs');
    eq(sha(R(b.OUT_LIC)), b.OUT_SHA.lic, 'licences fails');
    const lic = R(b.OUT_LIC).toString('utf8'), js = R(b.OUT_JS).toString('utf8');
    ok(lic.includes('GNU LESSER GENERAL PUBLIC LICENSE') && lic.includes('GNU GENERAL PUBLIC LICENSE') && lic.includes('Volodymyr Agafonkin') && lic.includes('ODbL'), 'LGPL + GPL teksts, suncalc BSD, OSM');
    ok(js.startsWith('/* opening_hours.js 3.16.0 (LGPL-3.0-only, https://github.com/opening-hours/opening_hours.js)'), 'avota saite faila sākumā');
    eq(b.PKGS.map(p => p.name + '@' + p.ver).join(), 'opening_hours@3.16.0,suncalc@2.1.4');
    const ck = await import(require('url').pathToFileURL(path.join(__dirname, '..', 'tools', 'check-js.mjs')).href);
    ok(ck.CZ_CHECK_EXTERNAL.has(b.OUT_JS) && R('tools/check-js.d.ts').toString('utf8').includes('declare var opening_hours: any;'), 'koda pārbaude: nemainīta trešās puses bibliotēka izslēgta, globālais deklarēts');
    const wf = R('.github/workflows/tests.yml').toString('utf8');
    ok(wf.includes('node tools/build-opening-hours.mjs --check'), 'CI pārbūvē bibliotēku un salīdzina (atkārtojama būvēšana)');
    const html = R('index.html').toString('utf8');
    ok(html.includes('<script type="text/x-cz-lazy" src="vendor/opening_hours-3.16.0.js" data-init="czHoursLibReady"></script>'), 'vēlā ielāde ar czHoursLibReady');
    const lazyAll = [...html.matchAll(new RegExp('type="text/x-cz-lazy" src="([^"]+)"', 'g'))].map(m => m[1]);
    eq(lazyAll[lazyAll.length - 1], 'vendor/opening_hours-3.16.0.js', 'bibliotēka (690 KB) — vēlās ielādes beigās, neaizkavē pārējo');
    ok(html.includes('<a href="vendor/opening_hours-3.16.0.LICENSES.txt" target="_blank" rel="noopener">opening_hours.js</a> (LGPL-3.0, nemainīta)'), 'licences saite lietotnē (Par lietotni → Datu avoti)');
    ok(html.indexOf('src="hours.js?v=') > 0 && html.indexOf('src="hours.js?v=') < html.indexOf('src="places.js?v='), 'hours.js pirms places.js');
    const sw = R('sw.js').toString('utf8'), swCtx = vm.createContext({ self: { addEventListener() {} }, URL, caches: {}, fetch() {} });
    vm.runInContext(sw, swCtx);
    ok(vm.runInContext('czSwAssets', swCtx)(html).includes('./vendor/opening_hours-3.16.0.js'), 'sw.js saglabā bibliotēku bezsaistei (pirmā atvēršana)');
    // Bez bibliotēkas: tikai 24/7, citādi null; czHoursLibReady izsauc gaidītājus vienreiz
    const c2 = vm.createContext({ console, Intl, Date, Math, Map, Set, JSON, Number, String, Array, Object });
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'hours.js'), 'utf8').replace(/\nif \(typeof module[\s\S]*$/, '\n'), c2);
    const at2 = Date.parse('2026-12-16T12:00:00+02:00'), h2 = vm.runInContext('hoursAt', c2);
    eq(h2('Mo-Su 08:00-22:00', { lat: 56.95, lng: 24.1, cc: 'lv', at: at2 }), null, 'bez bibliotēkas — nekā (ne vecais parseris)');
    eq(h2('24/7', { cc: 'lv', at: at2 }).state, 'open');
    let n = 0; vm.runInContext('hoursOnReady', c2)(() => n++); vm.runInContext('czHoursLibReady', c2)(); vm.runInContext('czHoursLibReady', c2)();
    eq(n, 1, 'gaidītājs vienreiz');
  });
}

test('X. Kopbraucieni: saskaņošana ar maršrutu, pārbaudes, demo krātuve', async () => {
  const match = G('rideMatchRoute'), list = G('rideListForDriver'), val = G('rideValidate'), pv = G('rideProfileValid'), tt = G('rideTimeText');
  // Taisns maršruts uz austrumiem: 0..~6,1 km (24.10 → 24.20, 56.95)
  const coords = []; for (let i = 0; i <= 10; i++) coords.push([24.10 + i * 0.01, 56.95]);
  const cum = [0]; for (let i = 1; i < coords.length; i++) cum.push(cum[i - 1] + G('rideDist')(coords[i - 1][1], coords[i - 1][0], coords[i][1], coords[i][0]));
  const route = { coords, cum };
  const now = Date.parse('2026-10-16T12:00:00Z');
  const req = (o = {}) => ({ id: 'r', user_id: 'p', status: 'open', depart_at: new Date(now + 600000).toISOString(),
    from_lat: 56.951, from_lng: 24.12, to_lat: 56.949, to_lng: 24.17, seats: 1, ...o });
  const m = match(req(), route, 0);
  ok(m && m.pick < m.drop, 'pa ceļam'); ok(m.detourMin >= 1 && m.detourMin <= 3, 'neliels apkārtceļš ' + m.detourMin);
  eq(match(req({ from_lng: 24.17, to_lng: 24.12 }), route, 0), null, 'pretējā virzienā — neder');
  eq(match(req({ from_lat: 56.97 }), route, 0), null, 'sākums par tālu no maršruta (~2 km)');
  eq(match(req(), route, 2500), null, 'jau pabraukts garām');
  const L = list([req({ id: 'a', from_lng: 24.15, to_lng: 24.19 }), req({ id: 'b' }), req({ id: 'c', status: 'matched' }),
    req({ id: 'd', depart_at: new Date(now - 3600000).toISOString() }), req({ id: 'e', user_id: 'me' })], { route, along: 0, myId: 'me', now });
  eq(L.map(x => x.req.id).join(','), 'b,a', 'pēc kārtas pa ceļam; bez saskaņotiem, novecojušiem un saviem');
  const N = list([req({ id: 'near' }), req({ id: 'far', from_lat: 57.2 })], { me: { lat: 56.95, lng: 24.11 }, now });
  eq(N.map(x => x.req.id).join(','), 'near', 'bez maršruta — tuvumā');
  eq(val(req(), now), null);
  ok(/pārāk tuvu/.test(val(req({ to_lat: 56.951, to_lng: 24.1205 }), now)));
  ok(/pagājis/.test(val(req({ depart_at: new Date(now - 3600000).toISOString() }), now)));
  ok(/1 līdz 4/.test(val(req({ seats: 7 }), now)));
  ok(/uz kurieni/.test(val(req({ to_lat: undefined }), now)));
  eq(pv({ name: 'Ilze', phone: '+371 2612 3456' }), null); ok(/vārdu/.test(pv({ name: ' ' }))); ok(/nepareizs/.test(pv({ name: 'Ilze', phone: '12ab' })));
  eq(tt(new Date(now + 60000).toISOString(), now), 'tagad'); eq(tt(new Date(now + 20 * 60000).toISOString(), now), 'pēc 20 min');
  // Demo krātuve: pasažieris → šoferis piedāvā → pasažieris pieņem → abi redz tālruni
  const mem = { d: {}, getItem(k) { return this.d[k] ?? null; }, setItem(k, v) { this.d[k] = v; } };
  const S = G('LocalRideStore');
  const pas = new S(mem, 'k');
  await pas.saveProfile({ name: 'Anna', phone: '+37120000001' });
  const r = await pas.createRequest({ from_lat: 56.95, from_lng: 24.1, from_name: 'A', to_lat: 56.96, to_lng: 24.2, to_name: 'B', depart_at: new Date().toISOString(), seats: 1, note: '' });
  const drvMem = { d: { k: mem.d.k }, getItem(k) { return mem.d[k] ?? null; }, setItem(k, v) { mem.d[k] = v; } };
  const drv = new S(drvMem, 'k'); drv.id = 'driver-1';
  await drv.saveProfile({ name: 'Jānis', phone: '+37120000002', car: 'Zils VW Golf' });
  eq((await drv.openRequests()).length, 1);
  await drv.offer(r.id, { eta_min: 5 }); await drv.offer(r.id, { eta_min: 5 });
  const offs = await pas.offersFor(r.id);
  eq(offs.length, 1, 'viens piedāvājums (dublikāts nav)'); eq(offs[0].phone, '', 'tālrunis vēl slēpts'); eq(offs[0].driver.car, 'Zils VW Golf');
  await pas.respond(offs[0].id, 'accepted');
  eq((await pas.offersFor(r.id))[0].phone, '+37120000002', 'pēc pieņemšanas pasažieris redz šofera tālruni');
  const mine = await drv.myOffers();
  eq(mine[0].status, 'accepted'); eq(mine[0].phone, '+37120000001', 'šoferis redz pasažiera tālruni');
  eq((await drv.openRequests()).length, 0, 'saskaņots vairs nav atvērto sarakstā');
  await drv.cancelOffer(mine[0].id);
  eq((await drv.openRequests()).length, 1, 'šoferis atcēla — pieprasījums atkal atvērts');
});

test('Y. Kopbraucieni: brauciena gaita, statusi, čats', async () => {
  const stage = G('rideStage'), ps = G('ridePassengerStatus'), ds = G('rideDriverStatus'), un = G('rideUnread');
  const now = Date.parse('2026-10-16T12:00:00Z'), fresh = new Date(now - 10000).toISOString(), old = new Date(now - 600000).toISOString();
  const req = { from_lat: 56.95, from_lng: 24.10, to_lat: 56.96, to_lng: 24.20, from_name: 'A', to_name: 'B' };
  eq(stage({ status: 'pending' }), 'pending'); eq(stage({ status: 'accepted', trip: '' }), 'matched'); eq(stage({ status: 'accepted', trip: 'onboard' }), 'onboard');
  ok(/drīz/.test(ps({ status: 'accepted', trip: '' }, req, now)));
  const s = ps({ status: 'accepted', trip: 'coming', drv_lat: 56.95, drv_lng: 24.12, drv_at: fresh }, req, now);
  ok(/brauc pie tevis · 1,2 km · ~\d+ min/.test(s), s);
  eq(ps({ status: 'accepted', trip: 'coming', drv_lat: 56.95, drv_lng: 24.12, drv_at: old }, req, now), 'Šoferis brauc pie tevis.', 'veca vieta — bez attāluma');
  ok(/klāt/.test(ps({ status: 'accepted', trip: 'arrived' }, req, now)));
  ok(/Līdz pasažierim/.test(ds({ status: 'accepted', trip: 'coming', request: req }, { lat: 56.95, lng: 24.11 }, now)));
  ok(/pēc adreses/.test(ds({ status: 'accepted', trip: 'coming', request: req, pas_lat: 1, pas_lng: 1, pas_at: old }, { lat: 56.95, lng: 24.11 }, now)));
  eq(un([{ id: 1, sender: 'me' }, { id: 2, sender: 'x' }, { id: 3, sender: 'x' }], 'me', 2), 1);
  // Demo krātuve: čats un gaita
  const mem = { d: {}, getItem(k) { return this.d[k] ?? null; }, setItem(k, v) { this.d[k] = v; } };
  const S = G('LocalRideStore');
  const pas = new S(mem, 'k'); await pas.saveProfile({ name: 'Anna' });
  const r = await pas.createRequest({ ...req, depart_at: new Date().toISOString(), seats: 1, note: '' });
  const drv = new S(mem, 'k'); drv.id = 'drv'; await drv.saveProfile({ name: 'Jānis' });
  await drv.offer(r.id, { eta_min: 3 });
  const o = (await pas.offersFor(r.id))[0];
  await pas.send(o.id, 'Sveiki!'); await drv.send(o.id, 'Būšu pēc 5 min');
  eq((await drv.messages(o.id)).map(m => m.body).join('|'), 'Sveiki!|Būšu pēc 5 min');
  eq((await drv.messages(o.id, 1)).length, 1, 'tikai jaunākās');
  await drv.driverUpdate(o.id, { trip: 'coming', lat: 1, lng: 2 });
  ok(!(await pas.offersFor(r.id))[0].trip, 'kamēr nav pieņemts — gaita nemainās');
  await pas.respond(o.id, 'accepted');
  await drv.driverUpdate(o.id, { trip: 'coming', lat: 56.951, lng: 24.11 });
  const o2 = (await pas.offersFor(r.id))[0];
  eq(o2.trip, 'coming'); ok(o2.drv_at);
  await drv.driverUpdate(o.id, { trip: 'onboard' }); await drv.driverUpdate(o.id, { trip: 'done' });   // A03: pabeigt tikai pēc iekāpšanas
  eq((await pas.myRequests()).length, 0, 'pabeigts brauciens vairs nav aktīvo sarakstā');
});

test('R. Vietu kontakti: droši tālruņi, tikai https mājaslapas, pārbaudītas lietotnes', () => {
  const P = require('../places.js');
  eq(P.placePhone('26 123 456').tel, 'tel:+37126123456');
  eq(P.placePhone('+371 6700-0000; 29999999').label, '+371 6700 0000');
  eq(P.placePhone('0037120000000').tel, 'tel:+37120000000');
  ok(!P.placePhone('zvaniet*123#'));
  eq(P.placeWebsite('http://www.Neste.lv/lv').url, 'https://www.neste.lv/lv', 'http → https');
  eq(P.placeWebsite('circlek.lv').host, 'circlek.lv');
  for (const bad of ['javascript:alert(1)', 'data:text/html,x', 'file:///etc', 'ftp://x.lv', 'https://u:p@x.lv', 'https://1.2.3.4/', 'https://x.lv:8080/', 'https://x.lv/"><b>', 'nav'])
    ok(!P.placeWebsite(bad), 'bloķē ' + bad);
  const els = [{ type: 'node', id: 1, lat: 56.95, lon: 24.1, tags: { amenity: 'fuel', brand: 'Neste', name: 'Neste Brīvības', phone: '+371 67 000 000', website: 'https://www.neste.lv/' } },
               { type: 'node', id: 2, lat: 56.951, lon: 24.1, tags: { amenity: 'fuel', name: 'Mazā DUS' } }];
  const ps = P.parsePlaces(els, 'fuel', 56.95, 24.1);
  eq(ps[0].ct, null, 'v133: degvielai ne tālruņa, ne saites');
  eq(ps[1].ct, null, 'nav kontaktu → nav pogu');
  const lidl = P.placeContacts({}, 'Lidl');
  ok(lidl.brandWeb && lidl.web.host === 'lidl.lv' && lidl.app === null, 'meklēšanā: zīmola vietne, bez lietotnes');
  // v133: owner's per-category table
  const tags = { phone: '+371 67 000 000', website: 'https://x.lv/' };
  const want = { fuel: '--', parking: '-w', ev: 'pw', food: 'pw', coffee: '--', grocery: '--', carwash: 'pw', pharmacy: 'pw',
    medical: 'pw', crisis: 'p-', hotel: 'pw', shopping: '--', park: '--' };
  for (const [cat, w] of Object.entries(want)) {
    const ct = P.placeContacts(tags, 'Vieta', cat);
    const got = (ct && ct.phone ? 'p' : '-') + (ct && ct.web ? 'w' : '-');
    eq(got, w, cat + ' kontakti');
    ok(!ct || ct.app === null, cat + ': bez lietotnes');
  }
  eq(Object.keys(P.PLACE_CONTACT_RULES).length, 13, 'visām 13 kategorijām ir noteikums');
  ok(P.placeContacts({ phone: '20000000' }, 'Elektrum', 'ev').app === null, 'EV — bez lietotnes');
  for (const b of P.PLACE_BRANDS) { ok(P.placeWebsite(b[2]), b[1] + ' vietne'); for (const v of Object.values(b[3])) ok(/^[\w.]+$/.test(v), b[1] + ' id'); }
  const m = P.mergePlaceDetails([{ id: 'node5', cat: 'coffee', name: 'Kafija', extra: [] }], [{ type: 'node', id: 5, tags: { 'contact:website': 'kafija.lv', 'contact:phone': '20000000' } }]);
  eq(m[0].ct, null, 'v133: kafijai kontaktus nerāda');
  const m2 = P.mergePlaceDetails([{ id: 'node6', cat: 'food', name: 'Ēstuve', extra: [] }], [{ type: 'node', id: 6, tags: { 'contact:website': 'estuve.lv', 'contact:phone': '20000000' } }]);
  eq(m2[0].ct.web.url, 'https://estuve.lv/'); eq(m2[0].ct.phone.label, '+371 2000 0000');
});

test('29.11.2026: stāvēšana visā pasaulē — vietas laika josla, Latvijas noteikumi stingri, citur tikai brīdinājums (nekad „droši drīkst”)', () => {
  global.tzlookup = require('../vendor/tz-lookup-11.8.0.js');
  const P = require('../parking.js'), T = require('../times.js');
  eq(T.czTzAt(56.95, 24.1), 'Europe/Riga'); eq(T.czTzAt(59.33, 18.07), 'Europe/Stockholm'); eq(T.czTzAt(40.71, -74.0), 'America/New_York');
  eq(T.czTzAt(-33.87, 151.21), 'Australia/Sydney'); eq(T.czTzAt(NaN, 1), 'Europe/Riga', 'nederīgas koordinātas — Latvija');
  const base = { roadKnown: true, dirKnown: true, mly: true, osmOk: true, acc: 6 };
  const at = new Date('2026-10-19T09:00:00Z');
  // Pāreja ~2 m no mašīnas priekšas: Latvijā — nedrīkst (CSN 121.5); Zviedrijā — tikai brīdinājums
  let v = P.parkVerdict(Object.assign({ near: { crossingAt: 4 }, country: 'LV', zone: 'Europe/Riga' }, base), at);
  eq(v.state, 'no', 'Latvijā 5 m noteikums — stingri'); ok(v.reasons.some(r => /CSN 121\.5/.test(r.text)), 'ar atsauci uz CSN');
  v = P.parkVerdict(Object.assign({ near: { crossingAt: 4 }, country: 'SE', zone: 'Europe/Stockholm' }, base), at);
  eq(v.state, 'warn', 'nepārbaudīta valsts — brīdinājums, ne aizliegums'); ok(!v.reasons.some(r => /CSN/.test(r.text)), 'bez Latvijas atsaucēm');
  // Nekas nav atrasts: Latvijā — zaļš; ārzemēs — „pārbaudi zīmes”, zema / vidēja pārliecība
  eq(P.parkVerdict(Object.assign({ country: 'LV', zone: 'Europe/Riga' }, base), at).state, 'ok');
  v = P.parkVerdict(Object.assign({ country: 'US', zone: 'America/New_York' }, base), at);
  eq(v.state, 'warn', 'ASV — nekad droši zaļš'); ok(/nav pārbaudīti/.test(v.sub), 'paskaidro, kāpēc');
  ok(/valsts noteikumi nav pārbaudīti/.test(v.confidenceText), 'pārliecības tekstā');
  // Zīme ārzemēs joprojām ir zīme: „Stāvēt aizliegts” → sarkans
  eq(P.parkVerdict(Object.assign({ country: 'DE', zone: 'Europe/Berlin', signs: [{ kind: 'no-parking', at: -20, sure: true }] }, base), at).state, 'no', 'zīme — visur');
  // Zīmes laiks — vietējā laikā: „Mo-Fr 07:00-19:00” 09:00 UTC = 05:00 Ņujorkā (nav spēkā), 12:00 Rīgā (spēkā)
  const c = T.parseCondition('Mo-Fr 07:00-19:00'), sg = [{ kind: 'no-parking', at: -20, cond: c, sure: true }];
  eq(P.parkVerdict(Object.assign({ country: 'LV', zone: 'Europe/Riga', signs: sg }, base), at).state, 'no', 'Rīgā 12:00 — aizliegums spēkā');
  ok(P.parkVerdict(Object.assign({ country: 'US', zone: 'America/New_York', signs: sg }, base), at).state !== 'no', 'Ņujorkā 05:00 — vēl nav spēkā');
  eq(P.pkWhen(new Date('2026-10-19T23:00:00Z'), at), '19:00', 'laiks rādīts vietējā laikā (Ņujorka)');
  eq(P.parkVerdict(Object.assign({ near: { crossingAt: 4 }, zone: 'Europe/Riga' }, base), at).state, 'warn', 'valsts nav zināma (robežas nav ielādētas / jūra) — tikai brīdinājums, arī Rīgas laika joslā');
  T.timesSetZone('Europe/Riga');
  delete global.tzlookup;
});
test('K5: radaru un policijas brīdinājumi pēc valsts likuma — DE, FR, CH izslēgti (ar oficiāliem avotiem), citur kā līdz šim', () => {
  const C = require('../country.js'), D = require('../data/countries.js').CZ_COUNTRY_DATA;
  global.CZ_COUNTRY_DATA = D;
  C.czCountryIndex(JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'borders.json'), 'utf8')));
  C.czCountryState.cur = null;
  const OFFICIAL = /^https:\/\/(www\.)?(likumi\.lv|riigiteataja\.ee|gesetze-im-internet\.de|legifrance\.gouv\.fr|fedlex\.admin\.ch|astra\.admin\.ch|gesetze\.li|regjeringen\.no|irishstatutebook\.ie|bmi\.gv\.at|eduskunta\.fi|poliziamoderna\.poliziadistato\.it|wdocs-pub\.chd\.lu|ontario\.ca)\//;
  for (const [code, c] of Object.entries(D)) {
    if (code === '_default') continue;
    ok(c.checked && c.sources && c.sources.length, code + ': pārbaudes datums un avots');
    // V3 (īpašnieka lēmums 4): sekundārs avots (quality: 'secondary') der tikai legal laukiem — ātrumiem / stāvēšanai nē
    for (const src of c.sources) ok(OFFICIAL.test(src.url) || (src.quality === 'secondary' && src.url.startsWith('https://') && !c.speed && !c.parking), code + ': avots oficiāls vai sekundārs (legal) — ' + src.url);
    const L = c.legal || {};
    for (const k of ['speedCameraAlerts', 'policeAlerts']) if (L[k]) ok(['allowed', 'restricted', 'forbidden', 'unknown'].includes(L[k]), code + '.' + k);
  }
  const A = C.czEnforcementAllowed;
  const where = { Rīga: [56.9496, 24.1052], Londona: [51.5074, -0.1278], Ņujorka: [40.7128, -74.006], Tokija: [35.6762, 139.6503] };
  for (const [n, [la, lo]] of Object.entries(where)) ok(A('camera', la, lo), n + ' — radari kā līdz šim');
  ok(A('police', 56.9496, 24.1052) && A('police', 51.5074, -0.1278) && A('police', 40.7128, -74.006), 'V3: policija LV, GB, US — atļauta');
  ok(!A('police', 35.6762, 139.6503), 'V3: Tokija — policija nav pārbaudīta → nerāda');
  ok(!A('camera', 52.52, 13.405) && !A('police', 52.52, 13.405), 'Berlīne — StVO § 23 (1c)');
  ok(!A('camera', 48.8566, 2.3522) && !A('police', 48.8566, 2.3522), 'Parīze — R413-15 (radari), L130-11 (policija — restricted)');
  ok(!A('camera', 47.3769, 8.5417) && !A('police', 47.3769, 8.5417), 'Cīrihe — SVG 98a');
  ok(A('camera', 40, -40) && !A('police', 40, -40), 'okeāns / nezināms — radari kā līdz šim, policija nē (V3)');
  // Noteicošā — braucēja valsts: Bāzelē (CH) Vācijas puses kamera nav jārāda; Vācijā stāvot — arī Francijas puses
  C.czCountryState.cur = C.czCountryAt(47.5596, 7.5886);
  eq(C.czCountryState.cur.code, 'CH');
  ok(!A('camera', 47.60, 7.60), 'braucējs Šveicē — nekur nerāda');
  C.czCountryState.cur = C.czCountryAt(56.9496, 24.1052);
  ok(A('camera', 52.52, 13.405), 'braucējs Latvijā skatās Berlīnes karti — rāda (likums attiecas uz braucēju tur)');
  C.czCountryState.cur = null;
  // Lietotnē: alerts.js (zīmes, ziņojumi), signs režīms, ziņošanas pogas, radaru dalīšanās, robežas paziņojums
  const al = G('alertLegal');
  ok(al('police', 52.52, 13.405) === false && al('camera-mobile', 47.37, 8.54) === false && al('accident', 52.52, 13.405) === true, 'alertLegal: tikai radari un policija');
  eq(G('alertTypeForSign')({ cat: 'camera', lat: 52.52, lng: 13.405 }), null, 'Berlīnes kameras zīme — nav brīdinājums');
  eq(G('alertTypeForSign')({ cat: 'camera', lat: 56.95, lng: 24.1 }), 'camera-fixed', 'Rīgā — kā līdz šim');
  const st = new (G('AlertStore'))();
  st.add({ id: 'a', type: 'police', lat: 48.85, lng: 2.35 }); st.add({ id: 'b', type: 'jam', lat: 48.85, lng: 2.35 }); st.add({ id: 'c', type: 'police', lat: 56.95, lng: 24.1 });
  eq(st.list().map(x => x.id).join(','), 'b,c', 'AlertStore.list: Parīzes policija nav, sastrēgums un Rīgas policija ir');
  const app = czAppSrc();
  ok(app.includes("(s.cat !== 'camera' || alertLegal('camera-fixed', s.lat, s.lng))"), 'zīmju režīmā kameras pēc likuma');
  ok(app.includes("if (x.cat === 'camera') return alertLegal('camera-fixed', x.lat, x.lng);"), 'nākamā zīme — pēc likuma');
  ok(/function radarShare[\s\S]{0,400}alertLegal\('camera-fixed', lat, lng\)\) return;/.test(app), 'radarus nedalās, kur aizliegts');
  ok(app.includes("if (!alertLegal(type, p.lat, p.lng)) { reportLegalRefresh(); return; }") && app.includes('if (!alertLegal(it.type, it.lat, it.lng)) continue;'), 'ziņot nevar un citu ziņojumi nerādās');
  ok(app.includes("window.addEventListener('cz-country', czEnforcementCountryChanged)") && app.includes('to nosaka vietējais likums'), 'robežu šķērsojot — paziņojums');
  ok(fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8').includes('id="reportLegalNote"'), 'logā paskaidrojums');
});
test('V3: radaru un policijas statuss pa valstīm — īpašnieka lēmumi 11.12.2026 (policija tikai atļautās, radari citur kā līdz šim)', () => {
  const C = require('../country.js'), D = require('../data/countries.js').CZ_COUNTRY_DATA;
  global.CZ_COUNTRY_DATA = D;
  C.czCountryIndex(JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'borders.json'), 'utf8')));
  C.czCountryState.cur = null;
  const L = c => (D[c] && D[c].legal) || {};
  // 1) Lēmums 1: policija atļauta tieši šajās valstīs; ES — atkārtota pārbaude ik pusgadu
  const POLICE = ['CA', 'CZ', 'ES', 'GB', 'LT', 'LU', 'LV', 'NL', 'SE', 'US'];
  eq(Object.keys(D).filter(c => L(c).policeAlerts === 'allowed').sort().join(','), POLICE.join(','), 'policija atļauta: ' + POLICE.join(', '));
  ok((L('ES').policeReview || '').length === 10 && L('ES').policeReview <= '2027-06-11', 'ES — policeReview ≤ 6 mēn.');
  // 3) Neskaidrās — ne radari, ne policija; LI — aizliegts
  for (const c of ['NO', 'BE', 'IE', 'PL', 'PT', 'CY']) ok(L(c).speedCameraAlerts === 'restricted' && L(c).policeAlerts === 'restricted', c + ' — neskaidrs');
  ok(L('LI').speedCameraAlerts === 'forbidden' && L('LI').policeAlerts === 'forbidden', 'LI — aizliegts (Šveices SVG)');
  // 2) Nepārbaudītās — nav datos (radari kā līdz šim, policija nē)
  for (const c of ['DK', 'IS', 'HU', 'SI', 'HR', 'BG', 'RO', 'GR', 'MT']) ok(!D[c], c + ' — nav datos (_default)');
  // Audits 21.12 Nr. 6 (22.12.2026): EE — radari 'allowed' ar avotiem, policija nepārbaudīta; TR, RU, BY — nav datos
  ok(L('EE').speedCameraAlerts === 'allowed' && L('EE').policeAlerts === 'unknown' && D.EE.sources.length >= 2, 'EE — radari atļauti (LS § 73 lg 8 — tikai detektori), policija nē');
  ok(C.czEnforcementAllowed('camera', 59.437, 24.754) && !C.czEnforcementAllowed('police', 59.437, 24.754), 'Tallina — radari jā, policija nē');
  for (const c of ['TR', 'RU', 'BY']) ok(!D[c], c + ' — nav datos (radari kā līdz šim, policija nē)');
  ok(D._default.legal.speedCameraAlerts === 'unknown' && D._default.legal.policeAlerts === 'unknown', '_default — unknown');
  const A = C.czEnforcementAllowed;
  const P = [   // vieta, lat, lng, radari, policija
    ['Rīga', 56.9496, 24.1052, true, true], ['Viļņa', 54.687, 25.279, true, true], ['Stokholma', 59.329, 18.069, true, true],
    ['Amsterdama', 52.37, 4.895, true, true], ['Luksemburga', 49.611, 6.13, true, true], ['Prāga', 50.075, 14.437, true, true],
    ['Madride', 40.417, -3.704, true, true], ['Tenerife', 28.29, -16.63, true, true], ['Londona', 51.507, -0.128, true, true],
    ['Ņujorka', 40.713, -74.006, true, true], ['Toronto', 43.65, -79.38, true, true],
    ['Berlīne', 52.52, 13.405, false, false], ['Parīze', 48.857, 2.352, false, false], ['Cīrihe', 47.377, 8.542, false, false],
    ['Vaduca', 47.14, 9.52, false, false], ['Oslo', 59.91, 10.75, false, false], ['Brisele', 50.85, 4.35, false, false],
    ['Dublina', 53.35, -6.26, false, false], ['Varšava', 52.23, 21.01, false, false], ['Lisabona', 38.72, -9.14, false, false],
    ['Nikosija', 35.17, 33.36, false, false],
    ['Tallina', 59.437, 24.754, true, false], ['Kopenhāgena', 55.676, 12.568, true, false], ['Budapešta', 47.5, 19.04, true, false],
    ['Vīne', 48.208, 16.373, true, false], ['Roma', 41.9, 12.5, true, false], ['Sidneja', -33.87, 151.21, true, false],
    ['Tokija', 35.68, 139.65, true, false], ['Gibraltārs', 36.14, -5.35, true, false], ['Puertoriko', 18.4, -66.1, true, false],
  ];
  for (const [n, la, lo, cam, pol] of P) { eq(A('camera', la, lo), cam, n + ' radari'); eq(A('police', la, lo), pol, n + ' policija'); }
  // Braucēja valsts noteicošā: Dānijā stāvot, Malmes (SE) policiju nerāda
  C.czCountryState.cur = C.czCountryAt(55.676, 12.568);
  ok(!A('police', 55.605, 13.0) && A('camera', 55.605, 13.0), 'braucējs Dānijā — Zviedrijas policija nerādās, radari jā');
  C.czCountryState.cur = null;
  // Servera pārbaude (report_create, migrācija Nr. 54) — atsevišķs tests „V3 serverī” zemāk
  eq(G('reportErrorText')('police_not_allowed'), 'Šajā valstī ziņojumi par policiju netiek pieņemti.', 'kļūdas teksts');
  // Lietotnē: paziņojums — tikai policija vai radari + policija; vienreiz sesijā
  const app = czAppSrc();
  ok(app.includes('ziņojumi par policiju lietotnē netiek rādīti') && app.includes('czEnforcementTold.has(c.code)'), 'logā un robežu šķērsojot — paziņojums vienreiz');
});
test('V3 serverī: report_create pieņem policiju tikai atļautās valstīs (SQL Nr. 54) — tie paši dati, kas lietotnē', async () => {
  const D = require('../data/countries.js').CZ_COUNTRY_DATA;
  const POLICE = Object.keys(D).filter(c => ((D[c] && D[c].legal) || {}).policeAlerts === 'allowed');
  const B = await import(require('url').pathToFileURL(path.join(__dirname, '..', 'tools', 'build-police-regions.mjs')).href);
  const sql = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'reports-5-police-legal.sql'), 'utf8');
  eq(B.czPoliceMigration(sql), sql, 'reports-5-police-legal.sql dati aktuāli (node tools/build-police-regions.mjs)');
  eq([...new Set(B.czPoliceRegions().map(f => f.c))].sort().join(','), [...POLICE, 'IC'].sort().join(','), 'serverī — tās pašas valstis + IC');
  ok(sql.includes("if p_type in ('police', 'police-hidden') and not cz_police_ok(p_lat, p_lng) then raise exception 'police_not_allowed'"), 'report_create pārbauda');
  ok(fs.readFileSync(path.join(__dirname, '..', 'supabase', 'ORDER.txt'), 'utf8').includes('54 reports-5-police-legal.sql'), 'ORDER.txt — Nr. 54');
});
test('18.12 Braucieni: politikā, noteikumos un piekrišanas logā „Kopā” → „Braucieni”; noteikumu 5. punktā divi veidi (apstiprināts 18.12)', () => {
  const rd = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  const body = h => h.slice(0, h.indexOf('id="izmainas"'));                    // vēsture var minēt veco nosaukumu
  for (const [f, old] of [['privacy.html', '„Kopā”'], ['terms.html', '„Kopā”'], ['privacy-en.html', '“Together”'], ['terms-en.html', '“Together”'], ['privacy-ru.html', '«Вместе»'], ['terms-ru.html', '«Вместе»']])
    ok(!body(rd(f)).includes(old), f + ': vairs nav ' + old);
  const P = rd('privacy.html'), T = rd('terms.html');
  ok(P.includes('Konts tiek izveidots tikai tad, kad atver „Braucieni”,') && P.includes('<h2>5. Braucieni („Pa ceļam” un „Taksis”)</h2>')
     && P.includes('tos labot (profils „Braucieni”)') && P.includes('lietotnē: „Braucieni” → Konts → „Dzēst kontu”'), 'privātuma politika — apstiprinātie teksti');
  ok(T.includes('Tas tiek izveidots, kad atver „Braucieni”,') && T.includes('(„Braucieni” → Konts → „Dzēst kontu”')
     && T.includes('<li>Lietotnē ir divi braucienu veidi: „Pa ceļam” — kopbrauciens ar jebkuru šoferi, kurš var lūgt tikai ceļa izdevumu daļu, un „Taksis” — tikai licencēti pārvadātāji, cena pēc tarifa. „Taksis” pieejams tikai valstīs, kur lietotnē ir licencētu pārvadātāju pārbaude (pašlaik Latvijā). Pieprasījumi un piedāvājumi starp abiem veidiem nesajaucas.</li>'), 'noteikumi — apstiprinātie teksti');
  ok(T.indexOf('Lietotnē ir divi braucienu veidi') > T.indexOf('Lietotne tikai savieno pasažierus un šoferus.') && T.indexOf('Lietotnē ir divi braucienu veidi') < T.indexOf('<h2>6.'), 'jaunais teikums — 5. punktā aiz pirmā');
  for (const f of ['terms-en.html', 'terms-ru.html']) ok(/<h2>5\.[\s\S]*?(two kinds of rides|два вида поездок)[\s\S]*?<h2>6\./.test(rd(f)), f + ': tulkojums 5. punktā');
  const H = rd('index.html');
  // 25.12.2026: piekrišanas plūsma (2 lapas) — „Īsumā” teksts (īpašnieks apstiprināja 25.12)
  // 26.12.2026: īpašnieks apstiprināja precizējumu — arī „ierīce ziņo par atrastu radaru”
  ok(H.includes('Konts ir anonīms (bez e-pasta) un rodas tikai, ja izmanto „Braucieni”, ziņo, ierīce ziņo par atrastu radaru vai ieslēdz kopienas funkciju.') && !/consent[\s\S]{0,4000}„Kopā”/.test(H.slice(H.indexOf('id="consentGate"'), H.indexOf('id="consentGate"') + 8000)), 'piekrišanas logs — „Braucieni”');
  const A = require(path.join(__dirname, '..', 'auth.js'));
  const c = A.CZ_POLICY_CHANGES.find(x => x.doc === 'terms' && x.v === '2026-12-18');   // 22.12: jaunāks ieraksts (Nr. 7) virs tā
  ok(c && c.consent === false && c.material === true && A.CZ_TERMS_VERSION >= '2026-12-18' && A.CZ_PRIVACY_VERSION >= '2026-12-17', 'noteikumi — paziņojums joslā bez jaunas piekrišanas; politika — precizējums (versija nemainās)');
});
test('18.12 Braucieni lietotnē: „Pa ceļam” / „Taksis” nesajaucas — veids pieprasījumam, sarakstam, cenai; kļūdas; TAXI ikona', async () => {
  const km = G('rideKindMatches');
  ok(km({ kind: 'taxi' }, 'taxi') && !km({ kind: 'taxi' }, 'share') && km({ kind: 'share' }, 'share') && !km({ kind: 'share' }, 'taxi'), 'veidi nesajaucas');
  ok(km({}, 'taxi') && km({ kind: null }, 'share'), 'bez veida (serveris pirms Nr. 58) — der abiem');
  const c = G('rideCoarseToReq');
  eq(c({ id: 'a', kind: 'taxi', from_lat: 1, from_lng: 2, to_lat: 3, to_lng: 4 }).kind, 'taxi', 'saraksts: veids no servera');
  eq(c({ id: 'a', from_lat: 1, from_lng: 2, to_lat: 3, to_lng: 4 }).kind, null, 'vecais serveris — bez veida');
  const ret = G('rideRequestErrorText'), et = G('rideErrorText');
  ok(/nav pieejams/.test(ret({ body: '{"message":"taxi_not_available"}' })) && /vēl nav pieejams/.test(ret({ body: '{"code":"PGRST204","message":"Could not find the \'kind\' column"}' }))
     && /Neizdevās publicēt/.test(ret(new Error('x'))), 'pieprasījuma kļūdas');
  ok(/licenci/.test(et({ body: 'taxi_needs_licence' })) && /nav pieejams/.test(et({ body: 'taxi_not_available' })), 'piedāvājuma kļūdas');
  // Demo (vietējā) krātuve: saraksts pēc veida
  const S = G('LocalRideStore'); const mem = {};
  const st = new S({ getItem: k => mem[k] ?? null, setItem: (k, v) => { mem[k] = v; } });
  await st.init();
  await st.createRequest({ from_lat: 56.95, from_lng: 24.1, to_lat: 56.9, to_lng: 24.2, depart_at: new Date().toISOString(), seats: 1 });
  await st.createRequest({ kind: 'taxi', from_lat: 56.95, from_lng: 24.1, to_lat: 56.9, to_lng: 24.2, depart_at: new Date().toISOString(), seats: 1 });
  eq((await st.openRequests(null, 'share')).map(r => r.kind).join(), 'share', 'demo: „Pa ceļam” saraksts');
  eq((await st.openRequests(null, 'taxi')).map(r => r.kind).join(), 'taxi', 'demo: „Taksis” saraksts');
  eq((await st.openRequests()).length, 2, 'demo: bez veida — visi');
  // Serveris: p_kind; ja serverī vecā funkcija (PGRST202) — atkārto bez p_kind
  const R = G('SupabaseRideStore'); const calls = [];
  const fake = Object.create(R.prototype); Object.defineProperty(fake, 'id', { value: 'me' });
  fake._rest = async (pth, o) => { const b = JSON.parse(o.body); calls.push(b);
    if ('p_kind' in b && calls.length === 1) throw Object.assign(new Error('404'), { status: 404, body: '{"code":"PGRST202","message":"Could not find the function public.ride_requests_open"}' });
    return [{ id: 'x', from_lat: 1, from_lng: 2, to_lat: 3, to_lng: 4 }]; };
  const rows = await fake.openRequests({ s: 1, w: 2, n: 3, e: 4 }, 'taxi');
  ok(rows.length === 1 && calls[0].p_kind === 'taxi' && !('p_kind' in calls[1]) && calls[1].p_s === 1, 'p_kind, pēc tam vecais izsaukums: ' + JSON.stringify(calls));
  calls.length = 0; fake._rest = async (pth, o) => { calls.push(JSON.parse(o.body)); return []; };
  await fake.openRequests({ s: 1, w: 2, n: 3, e: 4 }, 'share');
  ok(calls.length === 1 && calls[0].p_kind === 'share', 'jaunais serveris — viens izsaukums');
  // Saskarne
  const ui = fs.readFileSync(path.join(__dirname, '..', 'rides-ui.js'), 'utf8');
  ok(ui.includes("if (ridesMode('need') === 'taxi') req.kind = 'taxi';") && ui.includes("openRequests(ridesBox(), ridesMode('drive'))")
     && ui.includes('rideKindMatches(x.req, mode)') && ui.includes("const taxi = (r.kind || ridesMode('drive')) === 'taxi';"), 'pieprasījums ar veidu, saraksts pēc režīma, tarifs tikai „Taksis”');
  ok(/if \(mode === 'taxi'\) \{[\s\S]{0,200}if \(!ridesLicensed\(\)\) \{[\s\S]{0,400}return wrap;/.test(ui), 'taksista režīms bez licences — saraksta nav, tikai licences forma');
  ok(ui.includes("return k === 'taxi' && !ridesTaxiHere().ok ? 'share' : k;") && ui.includes("'Nav pieejams šajā valstī'"), '„Taksis” tikai valstīs ar licenču pārbaudi');
  ok(/RIDE_ICON_TAXI = [\s\S]{0,300}fill="#ffd21f"[\s\S]{0,300}>TAXI<\/text>/.test(ui), 'taksometra ikona — dzeltena „TAXI” cepurīte');
  ok(ui.includes("'1 cilvēks'") && !ui.includes("' cilvēks'"), 'sēdvietas — pilni teksti (tulkojami)');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  ok(html.includes('<span class="fab-label">Braucieni</span>') && html.includes('<h2 id="ridesTitle">Braucieni</h2>') && !html.includes('>Braukt kopā<'), 'poga un logs — „Braucieni”');
  for (const L of ['en', 'ru']) {
    const d = vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'i18n-' + L + '.js'), 'utf8') + ';window.CZ_I18N.' + L, { window: {} });
    ok(d['Braucieni'] && d['Taksis'] && d['1 cilvēks'] && d['4 cilvēki'], L + ': tulkojumi');
  }
  ok(!/tavs@example\.com/.test(ui + html + fs.readFileSync(path.join(__dirname, '..', 'admin.html'), 'utf8')), 'e-pasta paraugs bez latviešu vārda (name@example.com) — der visās valodās');
});
test('18.12 Braucieni serverī: „Taksis” tikai valstīs ar licenču pārbaudi (SQL Nr. 58) — tie paši dati, kas lietotnē', async () => {
  const D = require('../data/countries.js').CZ_COUNTRY_DATA;
  const TAXI = Object.keys(D).filter(c => D[c].status === 'verified' && ((D[c] && D[c].legal) || {}).taxiLicence === true);
  eq(TAXI.join(','), 'LV', 'pašlaik tikai LV');
  const B = await import(require('url').pathToFileURL(path.join(__dirname, '..', 'tools', 'build-taxi-regions.mjs')).href);
  const sql = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'rides-22-kind.sql'), 'utf8');
  eq(B.czTaxiMigration(sql), sql, 'rides-22-kind.sql dati aktuāli (node tools/build-taxi-regions.mjs)');
  eq([...new Set(B.czTaxiRegions().map(f => f.c))].sort().join(','), TAXI.sort().join(','), 'serverī — tās pašas valstis');
  ok(sql.includes("if new.kind = 'taxi' and not cz_taxi_ok(new.from_lat, new.from_lng) then") && sql.includes("raise exception 'taxi_needs_licence'")
    && sql.includes('and (p_kind is null or r.kind = p_kind)'), 'pieprasījums, piedāvājums un saraksts pārbauda veidu');
  ok(fs.readFileSync(path.join(__dirname, '..', 'supabase', 'ORDER.txt'), 'utf8').includes('58 rides-22-kind.sql'), 'ORDER.txt — Nr. 58');
});
test('K6 serverī: ride-pay — maksājums ar karti tikai atļautā valstī (paņemšanas vieta), valūta no datiem', async () => {
  const strip = require('module').stripTypeScriptTypes;
  const RP = path.join(__dirname, '..', 'supabase', 'functions', 'ride-pay');
  const ts = fs.readFileSync(path.join(RP, 'index.ts'), 'utf8');
  const { czPayRegionsTs } = await import(require('url').pathToFileURL(path.join(__dirname, '..', 'tools', 'build-pay-regions.mjs')).href);   // Windows: file:// URL
  eq(fs.readFileSync(path.join(RP, 'pay-regions.ts'), 'utf8'), czPayRegionsTs(), 'pay-regions.ts aktuāls (node tools/build-pay-regions.mjs)');
  const blk = ts.slice(ts.indexOf('// <pay-region>'), ts.indexOf('// </pay-region>'));
  const regs = new Function(strip(fs.readFileSync(path.join(RP, 'pay-regions.ts'), 'utf8'), { mode: 'transform' }).replace('export const', 'const') + '; return PAY_REGIONS;')();
  const { payRegionAt, payDefaultCurrency } = new Function(strip(blk, { mode: 'transform' }) + '; return { payRegionAt, payDefaultCurrency };')();
  eq(JSON.stringify(payRegionAt(regs, 56.9496, 24.1052)), JSON.stringify({ code: 'LV', currency: 'EUR' }), 'Rīga — LV, EUR');
  eq(JSON.stringify(payRegionAt(regs, 57.39, 21.56)), JSON.stringify({ code: 'LV', currency: 'EUR' }), 'Ventspils — LV');
  for (const [n, la, lo] of [['Londona', 51.5074, -0.1278], ['Berlīne', 52.52, 13.405], ['Viļņa', 54.6872, 25.2797], ['Tallina', 59.437, 24.7536], ['Ņujorka', 40.7128, -74.006], ['Fidži', -17.8, -179.99]])
    eq(payRegionAt(regs, la, lo), null, n + ' — nav atļauts');
  eq(payRegionAt(regs, NaN, 24), null); eq(payRegionAt(regs, '56.95', '24.1').code, 'LV', 'skaitļi kā teksts (PostgREST) — der');
  eq(payDefaultCurrency(regs), 'eur', 'Stripe konta valūta no datiem');
  ok(!ts.includes("'eur'"), 'valūta kodā vairs nav ierakstīta');
  const ck = ts.slice(ts.indexOf("case 'checkout': {"), ts.indexOf("case 'status': {"));
  ok(ck.includes('from_lat,from_lng') && ck.indexOf('payRegionAt(PAY_REGIONS, o.request.from_lat, o.request.from_lng)') < ck.indexOf('needAcct') &&
     ck.includes("throw new Fail('Šajā valstī maksājumi lietotnē nav pieejami — šis brauciens ir bezmaksas kopbrauciens.', 409)") &&
     ck.includes('currency: region.currency.toLowerCase()'), 'checkout: valsts pārbaude pirms Stripe, 409, valūta no reģiona');
});
test('A2: attālumi vietējās vienībās (mph valstīs — ft / mi), iestatījumos izvēle; Latvijā — kā līdz šim', () => {
  const C = G('czCountryState');
  C.cur = null;
  eq(G('navDist')(1234), '1,2 km', 'bez valsts / LV — kā līdz šim'); eq(G('navDist')(320), '300 m'); eq(G('rideDistText')(320), '300 m');
  C.cur = G('czCountryAt')(51.5074, -0.1278);
  eq(C.cur.code, 'GB');
  ok(/mi$/.exec(G('navDist')(3200)) && /ft$/.exec(G('navDist')(100)), 'Londonā — mi / ft: ' + G('navDist')(3200) + ', ' + G('navDist')(100));
  ok(/mi$/.exec(G('rideDistText')(5000)), 'kopbraucieni — mi');
  C.cur = G('czCountryAt')(56.9496, 24.1052);
  eq(G('navDist')(1234), '1,2 km', 'Rīgā — km');
  C.cur = null;
  eq(G('czDistUnit')(40.7128, -74.006), 'mph', 'bez GPS — punkta valsts (Ņujorka)');
  const h = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  ok(h.includes('<select id="unitsSelect"') && ['auto', 'metric', 'imperial'].every(v => h.includes('<option value="' + v + '"')), 'iestatījumos — mērvienības');
  const src = ['park-dest-gl.js', 'park-gl.js', 'app-osm-gl.js', 'units.js'].map(f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8')).join('\n');
  ok(src.includes("if (czDistUnit() === 'mph') return czDist(m, 'mph');") && src.includes("const dTxt = czDistUnit() === 'mph'") && src.includes("addEventListener('cz-units'"), 'stāvēšana, kājām, spidometrs pēc izvēles');
});
test('A3: apdzīvota vieta — tikai kodi (ne tulkots nosaukums), un to meklē tikai pārbaudītas valsts noklusējumam', () => {
  const sl = fs.readFileSync(path.join(__dirname, '..', 'speedlimit.js'), 'utf8');
  ok(!sl.includes('Apdzīvotas vietas'), 'speedlimit.js nelieto latvisku nosaukumu');
  const K = G('speedSignKind');
  eq(K({ cat: 'other', value: 'information--built-up-area--g1' }).kind, 'urban', 'Mapillary kods'); eq(K({ cat: 'other', value: 'information--end-of-built-up-area--g1' }).kind, 'rural');
  eq(K({ cat: 'other', kind: 'city', title: 'Built-up area begins' }).kind, 'urban', 'OSM city_limit pēc koda (kind), ne pēc teksta');
  const D = G('decideSpeedLimit');
  eq(D({ urban: true, defaults: null }), null, 'nezināmā valstī apdzīvota vieta neko nenosaka');
  const app = czAppSrc();
  ok(/if \(defaults\) \{[\s\S]{0,400}placeUrban\(state\.me\.lat, state\.me\.lng\)/.exec(app), 'placeUrban (ciemu rādiusi) — tikai ar valsts noklusējumiem');
});
test('A6: antimeridiāns — Mapillary flīzes, zīmju apgabals, OSM šūnas, sastrēgumi (Fidži, Čukotka)', () => {
  const M = require('../mapillary.js'); globalThis.czBboxSplit = require('../geo.js').czBboxSplit;
  const X = M.lngToTileX;
  eq(X(180, 14), 2 ** 14 - 1, 'garums 180 — pēdējā flīze'); eq(X(-180, 14), 0); eq(X(181, 14), X(-179, 14), 'garums > 180 — normalizēts');
  eq(X(24.1052, 14), Math.floor((24.1052 + 180) / 360 * 2 ** 14), 'Rīgā — kā līdz šim');
  const T = M.tilesForBounds(-17.9, 179.95, -17.85, 180.05, 14).map(t => t[0]);
  ok(T.includes(2 ** 14 - 1) && T.includes(0) && T.every(x => x >= 0 && x < 2 ** 14), 'Fidži — flīzes abās pusēs: ' + [...new Set(T)].join(','));
  eq(M.tilesForBounds(-17.9, 179.95, -17.85, -179.95, 14).length, M.tilesForBounds(-17.9, 179.95, -17.85, 180.05, 14).length, 'w > e — tas pats');
  const st = store();
  st.add({ lat: -17.88, lng: 179.99, cat: 'speed', value: 'a', icon: 'a', uid: 'fa' });
  st.add({ lat: -17.88, lng: -179.99, cat: 'speed', value: 'b', icon: 'b', uid: 'fb' });
  const got = []; st.eachInBox(-17.9, 179.9, -17.85, 180.1, x => got.push(x.uid));
  eq(got.sort().join(','), 'fa,fb', 'zīmes abās pusēs (MapLibre robežas līdz 180,1)');
  const got2 = []; st.eachInBox(-17.9, 179.9, -17.85, -179.9, x => got2.push(x.uid));
  eq(got2.sort().join(','), 'fa,fb', 'w > e — tas pats');
  const app = czAppSrc();
  ok(app.includes('function viewBoxes(pad = 0) { return czBboxSplit(viewBox(pad)); }') && app.includes('for (const [s, w, n, e] of viewBoxes(0.2)) for (const t of tilesForBounds(s, w, n, e))')
     && app.includes('for (const [vs, vw, vn, ve] of viewBoxes(0.2))') && app.includes('* CELL > 180) missing = missing.filter('), 'Mapillary un OSM — pa daļām, Overpass apgabals nekad nav visa Zeme');
  ok(fs.readFileSync(path.join(__dirname, '..', 'traffic-gl.js'), 'utf8').includes('const parts = typeof czBboxSplit === \'function\' ? czBboxSplit(fbox) : [fbox];'), 'sastrēgumi — divi pieprasījumi');
  delete globalThis.czBboxSplit;
});
test('V1 / V2: nosaukumi kartē un vietām lietotāja valodā; meklēšana lietotāja valodā; latviski — kā līdz šim', () => {
  const B = require('../basemap-gl.js'), P = require('../places.js');
  eq(JSON.stringify(B.LABEL_LV), JSON.stringify(['coalesce', ['get', 'name:lv'], ['get', 'name'], ['get', 'name:latin'], ['get', 'name_en']]), 'latviski — nemainīts');
  eq(B.czLabelExpr('en')[1][1], 'name:en'); eq(B.czLabelExpr('ru')[1][1], 'name:ru');
  globalThis.czLang = () => 'en';
  try {
    eq(P.photonLang(), 'en', 'Photon angliski');
    eq(require('../units.js').czPlaceName({ name: 'Rīga', 'name:en': 'Riga' }), 'Riga');
    eq(require('../units.js').czPlaceName({ name: 'Tōkyō' }), 'Tōkyō', 'nav tulkojuma — vietējais');
    globalThis.czNameKey = require('../units.js').czNameKey;
    eq(P.placeDisplayName({ name: 'Brīvības piemineklis', 'name:en': 'Freedom Monument' }, 'attraction'), 'Freedom Monument');
    globalThis.czLang = () => 'ru';
    eq(P.photonLang(), 'default', 'krieviski Photon neatbalsta — vietējais');
  } finally { delete globalThis.czLang; delete globalThis.czNameKey; }
  eq(P.photonLang(), 'default', 'latviski — kā līdz šim');
  const app = czAppSrc();
  ok(app.includes("accept-language=' + encodeURIComponent((typeof czLang === 'function' && czLang()) || 'lv')"), 'Nominatim lietotāja valodā');
  ok(!app.includes("['name:lv']") && !fs.readFileSync(path.join(__dirname, '..', 'park-dest-gl.js'), 'utf8').includes("'name:lv'"), 'ielu nosaukumi — czPlaceName');
});
test('V4: ierašanās laiks pēc valodas (12 h / 24 h), latviski — kā līdz šim', () => {
  const U = require('../units.js'), d = new Date(2026, 10, 29, 15, 7);
  eq(U.czClock(d), d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }), 'bez czLocale — ierīces');
  globalThis.czLocale = () => 'lv-LV'; eq(U.czClock(d), '15:07', 'latviski 24 h');
  globalThis.czLocale = () => 'en-US'; ok(/03:07\s?PM/.exec(U.czClock(d)), 'angliski (ASV) 12 h: ' + U.czClock(d));
  delete globalThis.czLocale;
  ok(czAppSrc().includes('function clockIn(sec) { return czClock(Date.now() + sec * 1000); }'), 'clockIn — czClock');
});
test('V7: laikapstākļi — °F / mph / mi ASV, Lielbritānijā °C un mph; Latvijā — kā līdz šim', () => {
  const W = G('weatherAlerts'), C = G('czCountryState');
  const cur = { temperature_2m: -1.4, precipitation: 0.3, weather_code: 0, visibility: 800, wind_gusts_10m: 22 };
  const txt = () => W(cur).map(x => x.text).join(' | ');
  C.cur = null; const lv = txt();
  ok(lv.includes('Slidens ceļš · -1 °C') && lv.includes('redzamība 800 m') && lv.includes('brāzmas 22 m/s'), 'LV / nezināms: ' + lv);
  C.cur = G('czCountryAt')(40.7128, -74.006);
  const us = txt();
  ok(us.includes('29 °F') && us.includes('mph') && /redzamība [\d.,]+ mi/.exec(us), 'Ņujorka: ' + us);
  C.cur = G('czCountryAt')(51.5074, -0.1278);
  const gb = txt();
  ok(gb.includes('-1 °C') && gb.includes('mph'), 'Londona — °C, bet mph: ' + gb);
  C.cur = null;
});
test('V8: zīmes laika nosacījuma josla — zīmes vietā (Tokija, Ņujorka), Rīgā — kā līdz šim', () => {
  const R = G('makeRestriction');
  ctx.tzlookup = require('../vendor/tz-lookup-11.8.0.js');
  eq(R(null, 'osm', 'low', 56.95, 24.1).timezone, 'Europe/Riga');
  eq(R(null, 'osm', 'low', 35.6762, 139.6503).timezone, 'Asia/Tokyo');
  eq(R(null, 'osm', 'low', 40.7128, -74.006).timezone, 'America/New_York');
  eq(R(null, 'osm', 'low').timezone, 'Europe/Riga', 'bez koordinātām — rezerve');
  ok(G('parsePlateTimes')({ entries: [{ type: 'p', lat: 51.5, lng: -0.12, opening_hours: 'Mo-Fr 08:00-18:00' }] }, G('parseCondition')).records[0].restriction.timezone === 'Europe/London', 'plāksnīšu laiki — vietas josla');
  delete ctx.tzlookup;
});
test('V3: svētku dienas — zināmas tikai Latvijai; citur noteikums „svētku dienās” → brīdinājums, Latvijā — kā līdz šim', () => {
  const P = require('../parking.js'), T = require('../times.js');
  global.tzlookup = global.tzlookup || require('../vendor/tz-lookup-11.8.0.js');
  const c = T.parseCondition('Su,PH 08:00-18:00');
  const hol = v => v.reasons.some(r => /svētku dienas lietotnē nav zināmas/.test(r.text));
  const ny = P.parkVerdict({ roadKnown: true, dirKnown: true, mly: true, osmOk: true, acc: 6, country: 'US', zone: 'America/New_York',
    signs: [{ kind: 'no-parking', at: -30, cond: c, sure: true }] }, new Date('2026-11-30T12:00:00-05:00'));
  ok(ny.state !== 'ok' && hol(ny), 'Ņujorka: brīdina, ka svētki nav zināmi');
  const lv = P.parkVerdict({ roadKnown: true, dirKnown: true, mly: true, osmOk: true, acc: 6, country: 'LV', zone: 'Europe/Riga',
    signs: [{ kind: 'no-parking', at: -30, cond: c, sure: true }] }, new Date('2026-11-30T12:00:00+02:00'));
  ok(!hol(lv), 'Rīga: svētki zināmi — bez brīdinājuma');
  const lv2 = P.parkVerdict({ roadKnown: true, dirKnown: true, mly: true, osmOk: true, acc: 6, country: 'LV', zone: 'Europe/Riga',
    signs: [{ kind: 'no-parking', at: -30, cond: c, sure: true }] }, new Date('2026-11-18T12:00:00+02:00'));
  eq(lv2.state, 'no', 'Rīga 18. novembrī (svētki) — aizliegums spēkā, kā līdz šim');
  T.timesSetZone('Europe/Riga');
});
test('Z1: skaitļi / datumi lietotāja lokālē (nav cieti lv-LV), latviski — kā līdz šim', () => {
  const nd = G('navDist');
  eq(nd(1234), '1,2 km', 'bez czLocale — latviski (kā līdz šim)');
  ctx.czLocale = () => 'en-GB'; eq(nd(1234), '1.2 km', 'angliski — punkts'); delete ctx.czLocale;
  const files = ['nav.js', 'garage.js', 'rides-ui.js', 'park-gl.js'].map(f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8'));
  ok(files.every(t => !/toLocale\w*String\('lv-LV'/.exec(t)), 'nav cietu lv-LV');
});
test('Z2: sākuma vieta un saules rezerve bez GPS — pēc ierīces laika joslas; Europe/Riga → Rīga (kā līdz šim)', () => {
  const H = require('../geo.js').czGuessHome, tz = require('../vendor/tz-lookup-11.8.0.js');
  eq(JSON.stringify(H('Europe/Riga', -120, tz)), JSON.stringify({ lat: 56.9496, lng: 24.1052, zoom: 15, guess: false }), 'Rīga — kā līdz šim');
  const near = (g, la, lo, km) => require('../geo.js').czHaversine(g.lat, g.lng, la, lo) < km * 1000;
  const ny = H('America/New_York', 300, tz); ok(near(ny, 40.7, -74, 1500), 'Ņujorkas josla → ASV austrumi: ' + JSON.stringify(ny));
  const tk = H('Asia/Tokyo', -540, tz); ok(near(tk, 35.7, 139.7, 1200), 'Tokija: ' + JSON.stringify(tk));
  const sy = H('Australia/Sydney', -660, tz); ok(near(sy, -33.9, 151.2, 1200), 'Sidneja: ' + JSON.stringify(sy));
  const fj = H('Pacific/Fiji', -720, tz); ok(near(fj, -17.8, 178, 800), 'Fidži (pāri antimeridiānam): ' + JSON.stringify(fj));
  const off = H('America/Sao_Paulo', 180, null); ok(off.lat < 0 && Math.abs(off.lng + 45) < 0.01 && off.zoom === 3, 'bez tz-lookup — pēc nobīdes, dienvidu puslode');
  const T = require('../theme.js');
  eq(JSON.stringify(T.homeGuess('Europe/Riga', -120)), JSON.stringify(T.RIGA), 'tēma: Rīga — kā līdz šim');
  const tt = T.homeGuess('Asia/Tokyo', -540); ok(tt.lat > 0 && Math.abs(tt.lng - 135) < 0.01, 'tēma: Tokija pēc nobīdes');
  ok(czAppSrc().includes("const home0 = typeof czGuessHome === 'function' ? czGuessHome()"), 'karte sāk pēc joslas');
});
test('Z3: Turnstile lietotāja valodā; e-pasta piemērs neitrāls (example.com)', () => {
  const r = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  ok(r('captcha.js').includes("language: (typeof czLang === 'function' && czLang()) || 'auto'") && !r('captcha.js').includes("language: 'lv'"), 'Turnstile valoda');
  ok(['rides-ui.js', 'admin.html', 'index.html'].every(f => !r(f).includes('epasts.lv')), 'nav @epasts.lv');
});
test('Z5: saullēkts / saulriets — vietas dienā, ne ierīces (Tokija, Ņujorka, Tromsø polārā nakts)', () => {
  const T = require('../theme.js');
  const tk = T.sunTimes(new Date('2026-06-21T12:00:00+09:00'), 35.68, 139.69);
  ok(tk.rise && tk.set && tk.rise < tk.set, 'Tokija: lēkts pirms rieta tajā pašā vietas dienā');
  const h = d => (d.getUTCHours() + 9) % 24;
  ok(h(tk.rise) === 4 && h(tk.set) === 19, 'Tokija ~04:25 / ~19:00 vietējā: ' + tk.rise.toISOString() + ' ' + tk.set.toISOString());
  const ny = T.sunTimes(new Date('2026-12-21T12:00:00-05:00'), 40.71, -74.0);
  ok(ny.rise < ny.set && (ny.rise.getUTCHours() + 19) % 24 === 7 && (ny.set.getUTCHours() + 19) % 24 === 16, 'Ņujorka ~07:17 / ~16:32');
  const tr = T.sunTimes(new Date('2026-12-21T12:00:00+01:00'), 69.65, 18.96);
  ok(!tr.rise && !tr.set, 'Tromsø decembrī — polārā nakts (nav lēkta / rieta)');
});
test('5. posms: visas testa vietas — valsts, braukšanas puse, vienības, laika josla, maksājumi, radaru likums', () => {
  ctx.tzlookup = require('../vendor/tz-lookup-11.8.0.js');
  const C = G('czCountryState'); C.cur = null;
  const at = G('czCountryAt'), tz = G('czTzAt'), pay = G('ridePaymentsAt'), enf = G('czEnforcementAllowed'), du = G('czDistUnit'), tu = G('czTempUnit');
  const P = [
    // vieta,           lat,      lng,      valsts, puse,   vienība, josla,                 maksa, radari, °
    ['Rīga',           56.9496,  24.1052,  'LV', 'right', 'km/h', 'Europe/Riga',          true,  true,  'C'],
    ['Londona',        51.5074,  -0.1278,  'GB', 'left',  'mph',  'Europe/London',        false, true,  'C'],
    ['Ņujorka',        40.7128,  -74.006,  'US', 'right', 'mph',  'America/New_York',     false, true,  'F'],
    ['Berlīne',        52.52,    13.405,   'DE', 'right', 'km/h', 'Europe/Berlin',        false, false, 'C'],
    ['Tokija',         35.6762,  139.6503, 'JP', 'left',  'km/h', 'Asia/Tokyo',           false, true,  'C'],
    ['Sidneja',        -33.8688, 151.2093, 'AU', 'left',  'km/h', 'Australia/Sydney',     false, true,  'C'],
    ['Dubaija',        25.2048,  55.2708,  'AE', 'right', 'km/h', 'Asia/Dubai',           false, true,  'C'],
    ['Sanpaulu',       -23.5505, -46.6333, 'BR', 'right', 'km/h', 'America/Sao_Paulo',    false, true,  'C'],
    ['Mumbaja',        19.076,   72.8777,  'IN', 'left',  'km/h', 'Asia/Kolkata',         false, true,  'C'],
    ['Tromsø',         69.6492,  18.9553,  'NO', 'right', 'km/h', 'Europe/Oslo',          false, false, 'C'],   // V3: NO neskaidrs
    ['Fidži (Lau)',    -17.2,    -178.83,  'FJ', 'left',  'km/h', 'Pacific/Fiji',         false, true,  'C'],
    ['Sahāra (maz datu)', 23.0,  13.0,     null, null,    null,   null,                   false, true,  'C'],
  ];
  for (const [n, la, lo, code, side, unit, zone, money, cams, temp] of P) {
    const c = at(la, lo);
    if (code) { ok(c && c.code === code && c.driveSide === side && c.speedUnit === unit, n + ': ' + (c && [c.code, c.driveSide, c.speedUnit].join('/'))); eq(tz(la, lo), zone, n + ' josla'); }
    else ok(c && c.status === 'unknown', n + ': valsts nezināma datos (' + (c && c.code) + ') — droša uzvedība');
    eq(pay(la, lo).ok, money, n + ' maksas braucieni'); eq(enf('camera', la, lo), cams, n + ' radaru brīdinājumi');
    if (code) { eq(du(la, lo), unit, n + ' attālumu vienība'); eq(tu(c), temp, n + ' temperatūra'); }
  }
  delete ctx.tzlookup;
});
test('5. posms: robežu šķērsošana LV → LT un FR → CH — valsts nomainās pēc 2 mērījumiem, noteikumi līdzi', () => {
  const C = G('czCountryState'), on = G('czCountryOnFix');
  C.cur = null; C.cand = null;
  on(56.42, 24.15); eq(C.cur.code, 'LV', 'Latvijā (Bauskas puse)');
  ok(G('ridePaymentsAt')(56.42, 24.15).ok, 'LV — maksas braucieni');
  on(56.24, 24.17); eq(C.cur.code, 'LV', 'pirmais punkts Lietuvā — vēl LV (GPS lēciens)');
  on(56.23, 24.17); eq(C.cur.code, 'LT', 'otrais — LT');
  ok(!G('ridePaymentsAt')(56.23, 24.17).ok && G('czEnforcementAllowed')('camera', 56.23, 24.17), 'LT — bez maksas, radari kā līdz šim');
  on(56.42, 24.15); on(56.42, 24.151); eq(C.cur.code, 'LV', 'atpakaļ Latvijā');
  C.cur = null; C.cand = null;
  on(46.2560, 6.1080); eq(C.cur.code, 'FX', 'Fernē-Voltēra — Francija (kontinentālā, FX)'); eq(C.cur.rules.code, 'FR', 'noteikumi — FR');
  ok(!G('czEnforcementAllowed')('camera', 46.256, 6.108), 'FR — radari izslēgti');
  on(46.2044, 6.1432); on(46.2045, 6.1433); eq(C.cur.code, 'CH', 'Ženēva — Šveice');
  ok(!G('czEnforcementAllowed')('police', 46.2044, 6.1432), 'CH — arī policija izslēgta');
  C.cur = null; C.cand = null;
});
test('Z4: monētu dienas joslu dati migrācijā Nr. 48 — aktuāli (tz-lookup + robežas), Latvija — Europe/Riga', async () => {
  const G6 = await import(require('url').pathToFileURL(path.join(__dirname, '..', 'tools', 'build-tz-grid.mjs')).href);
  const src = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'global-6-coin-day-tz.sql'), 'utf8');
  eq(G6.czTzMigration(src), src, 'dati aktuāli (node tools/build-tz-grid.mjs)');
  ok(src.includes("(cz_pt_in_ring(x, lat, ring) or cz_ring_dist_m(lat, x, ring) <= 10000) then return 'Europe/Riga'"), 'Latvija + 10 km — Rīga');
  ok(src.includes("if w.coin_tz is not null and w.coin_tz_at > now() - interval '7 days' then return; end if;") &&
     src.includes('greatest(earned_day, coin_day_in(z))') && src.includes('if w.earned_day is null or w.earned_day < d then'), 'aizsardzība pret dubultām monētām');
});
test('A4: Latvijas zīmju dati bez Overpass — tools/build-osm-signs.mjs (tas pats saturs kā buildQuery, OSM XML → Overpass elementi)', async () => {
  const T = await import(require('url').pathToFileURL(path.join(__dirname, '..', 'tools', 'build-osm-signs.mjs')).href);
  const osm = fs.readFileSync(path.join(__dirname, '..', 'app-osm-gl.js'), 'utf8');
  const q = osm.slice(osm.indexOf('function buildQuery'), osm.indexOf('out body geom;'));
  // Katrs buildQuery atslēgas vārds ir arī osmium filtrā un czSignMatch (ja maina vienu — jāmaina otrs)
  for (const m of q.matchAll(/(node|way|relation)\["([^"\]]+)"/g)) {
    const pre = m[1][0];
    ok(T.CZ_SIGN_FILTERS.some(f => f.startsWith(pre + '/') && f.slice(2).split('=')[0] === m[2]) || (m[2] === 'highway' && pre === 'w') || (m[2] === 'type' && pre === 'r'), 'filtrs: ' + m[1] + ' ' + m[2]);
  }
  ok(T.czSignMatch('node', { traffic_sign: 'LV:323' }) && T.czSignMatch('node', { highway: 'give_way' }) && !T.czSignMatch('node', { highway: 'bus_stop' }), 'punkti kā buildQuery');
  ok(T.czSignMatch('way', { highway: 'residential', maxspeed: '30' }) && !T.czSignMatch('way', { maxspeed: '30' }) && !T.czSignMatch('way', { highway: 'residential' }) && T.czSignMatch('way', { highway: 'living_street' }), 'ceļi kā buildQuery (tikai ar highway)');
  ok(T.czSignMatch('relation', { type: 'restriction', hour_on: '7:00' }) && !T.czSignMatch('relation', { type: 'restriction', restriction: 'no_left_turn' }), 'relācijas kā buildQuery');
  const xml = `<?xml version='1.0' encoding='UTF-8'?>
<osm version="0.6" generator="osmium/1.16.0">
  <node id="1" version="1" lat="56.9500012" lon="24.1000049"/>
  <node id="2" version="1" lat="56.9510000" lon="24.1010000"/>
  <node id="3" version="2" lat="56.9520000" lon="24.1020000">
    <tag k="traffic_sign" v="LV:327"/>
    <tag k="name:ru" v="x"/>
    <tag k="direction" v="90"/>
  </node>
  <node id="4" version="1" lat="56.9530000" lon="24.1030000">
    <tag k="amenity" v="bench"/>
  </node>
  <way id="10" version="1">
    <nd ref="1"/>
    <nd ref="2"/>
    <tag k="highway" v="residential"/>
    <tag k="maxspeed" v="30"/>
    <tag k="name" v="Brīvības &amp; Co"/>
  </way>
  <way id="11" version="1">
    <nd ref="2"/>
    <nd ref="1"/>
    <tag k="highway" v="service"/>
  </way>
  <relation id="20" version="1">
    <member type="way" ref="10" role="from"/>
    <member type="node" ref="2" role="via"/>
    <member type="way" ref="11" role="to"/>
    <tag k="type" v="restriction"/>
    <tag k="restriction:conditional" v="no_left_turn @ (Mo-Fr 07:00-09:00)"/>
  </relation>
</osm>`.split('\n');
  const els = await T.czReadOsmXml(xml);
  eq(els.map(e => e.type + e.id).join(), 'node3,way10,relation20', 'tikai atbilstošie (bez soliņa, bez ceļa bez ātruma)');
  const n3 = els[0], w10 = els[1], r20 = els[2];
  eq(JSON.stringify(n3.tags), JSON.stringify({ traffic_sign: 'LV:327', direction: '90' }), 'nevajadzīgie tagi (name:ru) izmesti');
  eq(w10.geometry.length, 2); eq(w10.geometry[0].lat, 56.95, 'koordinātas — 5 zīmes aiz komata'); eq(w10.tags.name, 'Brīvības & Co', 'XML atšifrēts');
  ok(r20.members[0].geometry && r20.members[0].geometry.length === 2 && r20.members[1].lat === 56.951, 'relācijas dalībniekiem ģeometrija (kā Overpass out body geom)');
  const files = T.czSplitFiles(els);
  eq([...files.keys()].join(), Math.floor(56.95 / 0.05) + '_' + Math.floor(24.1 / 0.05), 'faili pa 0,05°');
  ok(T.MIN_SIGNS.nodes >= 1000 && T.MIN_SIGNS.ways >= 1000, 'nepilnīgi dati vecos nepārraksta');
  const wf = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'osm-data.yml'), 'utf8');
  ok(wf.includes('node tools/build-osm-signs.mjs signs.osm') && wf.includes('git add data/osm data/osm-signs'), 'nakts darbplūsma būvē un saglabā data/osm-signs');
  // Lietotne: vispirms nakts dati (Latvijā), Overpass — ārpus tiem; Overpass kļūda → saglabātie (14 d.) + paziņojums
  const loc = fs.readFileSync(path.join(__dirname, '..', 'osm-local.js'), 'utf8');
  ok(osm.indexOf('const lf = await osmLoadFiles(missing);') > 0 && osm.indexOf('const lf = await osmLoadFiles(missing);') < osm.indexOf('const data = await fetchOverpass(buildQuery('), 'nakts dati pirms Overpass');
  ok(osm.includes('try { await osmStaleFallback(missing); } catch'), 'Overpass kļūda → saglabātie');
  ok(loc.includes('OSM_STALE_MAX_AGE = 14 * 24 * 3600 * 1000') && czAppSrc().includes('cachePrune(14 * 24 * 3600 * 1000)'), 'saglabātie — 14 dienas (arī tīrīšana)');
  ok(czAppSrc().includes('osmPrefetchRoute(route);'), 'maršruta koridors iepriekš');
});
test('10.12 V12: ārējā uzraudzība (UptimeRobot) — adrese ar publisko atslēgu no rides-config.js, GitHub — rezerve', () => {
  const rd = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  const doc = rd('docs/UZRAUDZIBA.md'), cfg = rd('rides-config.js');
  const url = (/url: '(https:\/\/[a-z0-9]+\.supabase\.co)'/.exec(cfg) || [])[1], key = (/anonKey: '([^']+)'/.exec(cfg) || [])[1];
  ok(url && key && doc.includes(url + '/rest/v1/rpc/cz_health?apikey=' + key + '`'), 'uzrauga adrese sakrīt ar rides-config.js (mainot atslēgu — atjaunot)');
  ok(doc.includes('`"cleanup_ok": true`') && doc.includes('**Keyword does not exist**') && doc.includes('**5 minutes**'), 'atslēgvārds un intervāls');
  ok(!doc.includes('service_role') && !doc.includes('sb_secret_'), 'tikai publiskā atslēga');
  ok(rd('.github/workflows/monitor.yml').includes('docs/UZRAUDZIBA.md') && rd('supabase/MIGRATIONS.md').includes('docs/UZRAUDZIBA.md'), 'GitHub darbs — rezerve, dokumentēts');
});
test('11.12 V2: Mapillary kļūmes laikā — „Ielādē zīmes…” tikai pirmajā mēģinājumā, viena ziņa (≤ 1 reizi 30 min)', async () => {
  const a = fs.readFileSync(path.join(__dirname, '..', 'app-gl.js'), 'utf8');
  const fn = a.slice(a.indexOf('async function loadMapillaryForView('), a.indexOf('// Ielādē virzienus zīmēm apgabalā'));
  const busy = [], toasts = [], timers = [];
  let fail = true, now = 1e12;
  const ctx = vm.createContext({ Math, Set, console, Date: { now: () => now },
    state: { mlyToken: 't', mlyTiles: new Map(), mlyRetryMs: 0 }, mlyLoading: false, MIN_SIGN_ZOOM: 0, dirCenter: null,
    map: { getZoom: () => 16 }, viewBoxes: () => [[0, 0, 1, 1]], tilesForBounds: () => [[1, 2]],
    setBusy: (k, t) => busy.push(t), czToast: t => toasts.push(t), loadDirectionsNearMe: () => {},
    setTimeout: (f, ms) => timers.push(ms) });
  ctx.loadMlyTiles = async () => { ctx.state.mlyFailed = fail; return fail ? 0 : 1; };
  const ml = fs.readFileSync(path.join(__dirname, '..', 'mapillary.js'), 'utf8');
  vm.runInContext('var mlyLoading = false;' + fn + ml.slice(ml.indexOf('const MLY_DOWN_TOAST_MS')) + ';globalThis.L = loadMapillaryForView;', ctx);
  for (let i = 0; i < 4; i++) { await ctx.L(); now += 10000; }
  eq(busy.filter(Boolean).length, 1, '„Ielādē zīmes…” tikai pirmajā mēģinājumā (atkārtojumos — klusi)');
  eq(toasts.length, 1, 'viena skaidra ziņa');
  ok(toasts[0].includes('Mapillary') && timers.slice(1).every((ms, i) => ms > timers[i]), 'ziņa par Mapillary; pauze pieaug');
  now += 31 * 60000; await ctx.L();
  eq(toasts.length, 2, 'pēc 30 min — atkal viena ziņa');
  fail = false; await ctx.L(); ctx.state.mlyRetryMs = 0; await ctx.L();
  eq(busy.filter(Boolean).length, 2, 'pēc atjaunošanās — parastais indikators atkal');
});

test('10.12 V6: kļūdu žurnālu nevar piepildīt — Origin, retāko aizvieto, pārpilde redzama (SQL Nr. 52)', () => {
  const rd = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  const sql = rd('supabase/client-errors-2-guard.sql'), adm = rd('admin.js');
  ok(rd('supabase/ORDER.txt').includes('52 client-errors-2-guard.sql') && sql.includes("select public.cz_migration_begin(52, 'client-errors-2-guard.sql');"), 'Nr. 52 pēc A6');
  ok(sql.includes("if not client_error_origin_ok() then return false; end if;") && sql.includes("'https://growlab.cc', 'https://www.growlab.cc', 'https://ricardsl7.github.io'"), 'tikai no lietotnes lapas');
  ok(sql.includes('order by n, last_at limit 1 for update') && sql.includes('n_base = victim.n') && !sql.includes('>= 300 then return false'), 'pilns — aizvieto retāko, nevis atsaka');
  ok(adm.includes("admNum(e.n - (e.n_base || 0))"), 'administrēšanā — īstais skaits');
});
test('10.12 A6: monētu krāpšana — monētas tikai veciem kontiem, kontu pāru limits, jauna konta JĀ neskaitās (SQL Nr. 51)', () => {
  const rd = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  const sql = rd('supabase/reports-4-coin-guard.sql'), ord = rd('supabase/ORDER.txt'), app = rd('app-reports-gl.js');
  ok(ord.includes('51 reports-4-coin-guard.sql') && sql.includes("select public.cz_migration_begin(51, 'reports-4-coin-guard.sql');"), 'Nr. 51 pēc A4');
  ok(sql.includes('$$ select 7 $$') && sql.includes('$$ select 3 $$') && sql.includes('$$ select 300 $$'), 'robežas: 7 dienas, 3 reizes, 300 m');
  ok(sql.includes("pay := false; why := 'account_too_new';") && sql.includes("pay := false; why := 'pair_limit';")
    && sql.includes("if v = 'still' and r.user_id is not null and pay and report_account_old(r.user_id) then"), 'monētas un autora bonuss — tikai veciem kontiem, ar pāru limitu');
  ok(sql.includes("cnt := p_vote <> 'still' or report_account_old(p_user);") && sql.includes("filter (where vote = 'still' and counted)"), 'jauna konta JĀ neskaitās');
  ok(app.includes("r.no_coins === 'account_too_new'") && app.includes("r.no_coins === 'pair_limit'"), 'lietotne paskaidro, kāpēc monētu nav');
  ok(rd('tools/restore-cron.sql').includes("'cz-report-pairs'") && rd('docs/JURISTAM.md').includes('## A6'), 'nakts tīrīšana atjaunojama; juristam');
});

test('B3: kopienas zīmju pārbaude — tikai stāvot (klients: kad jautāt, atslēga; serveris: Nr. 49 pārbauda vēlreiz)', () => {
});

test('Z10: sastrēgumu karte publiski — tikai šūnas ar ≥ 3 mērījumiem (Nr. 56), atcelšana, scenāriji', () => {
  const rdz = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  const sql = rdz('supabase/traffic-3-min-samples.sql'), rb = rdz('supabase/rollback/traffic-3-min-samples-rollback.sql');
  ok(rdz('supabase/ORDER.txt').includes('\n56 traffic-3-min-samples.sql\n'), 'ORDER.txt Nr. 56');
  ok(sql.includes('having count(*) >= 3') && !sql.includes('having count(*) >= 2'), 'migrācija: ≥ 3');
  ok(rb.includes('having count(*) >= 2') && rb.includes('delete from public.cz_migrations where seq = 56;'), 'atcelšana: atkal ≥ 2');
  const fnOld = rdz('supabase/traffic.sql'), a = fnOld.indexOf('create or replace function public.traffic_now'), b = fnOld.indexOf('revoke all on function public.traffic_now');
  ok(rb.includes(fnOld.slice(a, b)), 'atcelšana — Nr. 9 vārdu pa vārdam');
  ok(sql.includes('grant execute on function public.traffic_now(float8, float8, float8, float8) to anon, authenticated;'), 'tiesības kā agrāk');
  ok(rdz('tests/run-sql.sh').includes('t:traffic-k-test.sql'), 'SQL scenāriji CI');
});

test('B3: kopienas zīmju pārbaude — tikai stāvot (klients: kad jautāt, atslēga; serveris: Nr. 53 pārbauda vēlreiz)', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'sign-check.js'), 'utf8');
  const c2 = vm.createContext({ Math, Date, JSON, Object, isNaN, console });
  vm.runInContext(src.replace(/\nif \(typeof window[\s\S]*$/, '\n') + ';globalThis.X = { scCanAsk, scKey, SC_STOP_MS, SC_DAY_MAX };', c2);
  const X = vm.runInContext('X', c2), now = 1e12;
  const o = (p = {}) => Object.assign({ consent: true, off: false, feature: null, account: true, me: { speedKmh: 0, accuracy: 8 }, nav: false, busy: false, since: now - 11000, now, shownAt: 0, today: 0 }, p);
  ok(X.scCanAsk(o()), 'stāv ≥ 10 s — jautā');
  ok(!X.scCanAsk(o({ me: { speedKmh: 4, accuracy: 8 } })), 'brauc (> 3 km/h) — nejautā');
  ok(!X.scCanAsk(o({ me: { speedKmh: null, accuracy: 8 } })), 'ātrums nezināms — nejautā');
  ok(!X.scCanAsk(o({ me: { speedKmh: 0, accuracy: 80 } })), 'slikts GPS — nejautā');
  ok(!X.scCanAsk(o({ since: now - 5000 })), 'stāv < 10 s — vēl nejautā');
  ok(!X.scCanAsk(o({ nav: true })), 'navigācijā (piem. pie luksofora) — nejautā');
  ok(!X.scCanAsk(o({ busy: true })) && !X.scCanAsk(o({ consent: false })) && !X.scCanAsk(o({ off: true })), 'cits jautājums / bez piekrišanas / serverī nav Nr. 53 — nejautā');
  ok(!X.scCanAsk(o({ shownAt: now - 60000 })) && !X.scCanAsk(o({ today: X.SC_DAY_MAX })), '≤ reizi 2 min, ≤ 20 dienā');
  ok(X.scCanAsk(o({ feature: null })) && X.scCanAsk(o({ feature: true })) && !X.scCanAsk(o({ feature: false })) && !X.scCanAsk(o({ feature: 'none' })),
    '17.12: B3 piekrišana — vēl nav jautāts / piekrita → jautā; atsauca / nav piekrišanu moduļa → nejautā');
  eq(X.scKey({ mid: '123456' }), 'm:123456'); eq(X.scKey({ oid: 987 }), 'o:987'); eq(X.scKey({ mid: 'abc' }), null); eq(X.scKey({}), null);
  ok(/if \(!stopped\) \{ scState\.since = 0; if \(scState\.cur\) scHide\(\); return; \}/.test(src), 'sakustoties — kartīte pazūd uzreiz');
  // Serveris pārbauda to pašu; preview — nesūta
  const sql = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'signs-1-checks.sql'), 'utf8'), rep = fs.readFileSync(path.join(__dirname, '..', 'reports.js'), 'utf8');
  ok(sql.includes("if p_speed_kmh is null or p_speed_kmh > 3 then raise exception 'not_stopped'; end if;") && sql.includes("if same >= 3 then"), 'serveris: tikai stāvot; monētas pēc 2 citiem');
  ok(/async signCheck\(key, verdict, ev = \{\}\) \{\n    if \(czIsPreview\(\)\) return \{ coins: 0, preview: true \};/.test(rep), 'PREVIEW — atbildes serverim nesūta');
  ok(/<script defer src="sign-check\.js\?v=\d+"><\/script>/.test(fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8')), 'sign-check.js lapā');
  // 17.12.2026: atbilde tikai ar B3 piekrišanu (czFeatureUse „Piekrītu un nosūtīt”); pirmajā ekrānā nav (gate: false); iestatījumos — ir
  ok(src.includes("b.addEventListener('click', () => { scHide(); scAnswerWithConsent(s, v); });") && src.includes("if (scFeature() === 'none') return;")
    && src.includes("if (typeof C.czFeatureNeedsConsent === 'function' && !C.czFeatureNeedsConsent(SC_FEATURE, SC_CONSENT_V)) return scAnswer(s, v);")
    && src.includes('C.czFeatureUse({ id: SC_FEATURE, version: SC_CONSENT_V,'), 'atbilde serverim tikai pēc piekrišanas');
  ok(src.includes("C.czFeatureRegister({ id: SC_FEATURE, gate: false,") && src.includes("cancel: () => { scMarkAsked(scKey(s)); scState.declined = true; }"), 'pirmajā ekrānā nav; „Atcelt” — šajā sesijā vairs nejautā');
});
test('10.12 K3: B3 — viltus anonīmie konti nevar paslēpt zīmes (tikai īsti konti ≥ 7 d.; drošības zīmes nekad; ātruma ✓ tikai ar OSM)', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'sign-check.js'), 'utf8');
  const c2 = vm.createContext({ Math, Date, JSON, Object, isNaN, console, String });
  vm.runInContext(src.replace(/\nif \(typeof window[\s\S]*$/, '\n') + ';globalThis.X = { scCanAsk, scSafety, scAccountOk };', c2);
  const X = vm.runInContext('X', c2), now = 1e12;
  const o = (p = {}) => Object.assign({ consent: true, off: false, feature: null, account: true, me: { speedKmh: 0, accuracy: 8 }, nav: false, busy: false, since: now - 11000, now, shownAt: 0, today: 0 }, p);
  ok(X.scCanAsk(o()) && !X.scCanAsk(o({ account: false })), 'bez konta ar apstiprinātu e-pastu — nejautā');
  ok(!X.scAccountOk(), 'nav maka (Garāža nav ielādēta) — nav konta');
  for (const s of [{ cat: 'crossing' }, { cat: 'rail' }, { cat: 'signals' }, { cat: 'priority' }, { cat: 'calming' },
    { cat: 'other', value: 'warning--children--g1' }, { cat: 'other', value: 'regulatory--stop--g1' }, { cat: 'other', value: 'regulatory--yield--g1' }])
    ok(X.scSafety(s), 'drošības zīme: ' + JSON.stringify(s));
  ok(!X.scSafety({ cat: 'other', value: 'regulatory--no-parking--g1' }) && !X.scSafety({ cat: 'speed', value: 'regulatory--maximum-speed-limit-50--g1' }) && !X.scSafety(null), 'pārējās — nav drošības');
  ok(src.includes("signs.hideOnMap = s => (!!s.ccHidden && !scSafety(s)) || (base ? base(s) : false);"), 'kartē drošības zīmi kopiena nepaslēpj');
  ok(src.includes("safety: scSafety(s) });") && src.includes("if (code === 'need_account' || code === 'account_too_new') scState.off = true;"), 'serverim — safety; bez konta — šajā sesijā vairs nejautā');
  const rep = fs.readFileSync(path.join(__dirname, '..', 'reports.js'), 'utf8'), osm = fs.readFileSync(path.join(__dirname, '..', 'app-osm-gl.js'), 'utf8');
  ok(rep.includes("p_safety: !!ev.safety }"), 'reports.js sūta p_safety');
  ok(osm.includes("(mem.s.ccOk && explicitOsm && explicitOsm.limit === mem.limit)") && !osm.includes("mem.s.source === 'verified' || mem.s.ccOk)"), 'ātruma zīmes ✓ no kopienas — tikai, ja OSM saka to pašu');
  const sql = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'signs-1-checks.sql'), 'utf8');
  ok(sql.includes("when not wallet_can_spend(u) then 'need_account'") && sql.includes("then 'account_too_new'") && sql.includes("$$ select 7 $$")
    && sql.includes("when not s.safety and s.n_no >= 3"), 'serveris: īsts konts ≥ 7 d.; drošības zīme nekad hidden');
});
test('A3 noraidīts (īpašnieks, 01.12.2026): kartē zīmes ap lietotāju nerāda — tikai brīdinājumi (v145)', () => {
  const sg = fs.readFileSync(path.join(__dirname, '..', 'signs-gl.js'), 'utf8'), app = czAppSrc();
  ok(!/nearbyFor|_addNearby|SIGNS_NEAR_|signsNearRef/.test(sg + app), '„zīmes ap mani” kods nav atgriezts');
  ok(/mapMode: 'alerts', \/\/ kartē vienmēr tikai brīdinājumi/.test(app) && app.includes("signs.hideOnMap = s => alertTypeForSign(s) === 'restriction';"), 'kartē tikai brīdinājumi; ierobežojumi kartē netiek zīmēti');
});
test('PREVIEW / TESTS: uzraksts, un ar produkcijas datubāzi — ziņojumi ≤ 2 min, atbildes / radari / sava vieta netiek sūtīti', async () => {
  const P = await import(require('url').pathToFileURL(path.join(__dirname, '..', 'tools', 'build-preview.mjs')).href);
  const h = P.czPreviewHtml('<html><head>\n<title>Ceļa Zīmes</title></head><body></body></html>', 'abc1234');
  eq(P.czPreviewHtml('<html><head>\n<meta name="robots" content="noindex, nofollow"><title>x</title></head></html>', 'abc1234').split('name="robots"').length, 2, 'noindex no tools/build.mjs — preview to nedublē');
  {   // 04.12.2026: preview ar testa Supabase projektu — tikai publiskā atslēga, CAPTCHA izslēgta, CSP un kešs
    const os2 = require('os'), d = fs.mkdtempSync(path.join(os2.tmpdir(), 'czpdb-'));
    fs.writeFileSync(path.join(d, 'rides-config.js'), fs.readFileSync(path.join(__dirname, '..', 'rides-config.js'), 'utf8'));
    fs.writeFileSync(path.join(d, 'index.html'), '<head><meta http-equiv="Content-Security-Policy" content="connect-src \'self\' https://pkqusuoicxmwcgwsrdqy.supabase.co"><script src="rides-config.js?v=abc123"></script></head>');
    let thrown = 0;
    try { P.czPreviewDb(d, 'https://imhewfxwxkxfdxxenugz.supabase.co', 'sb_secret_xyz'); } catch { thrown++; }
    try { P.czPreviewDb(d, 'http://evil.example', 'sb_publishable_x'); } catch { thrown++; }
    eq(thrown, 2, 'secret atslēgu un ne-Supabase adresi atsaka');
    fs.writeFileSync(path.join(d, 'preview.js'), 'window.CZ_PREVIEW = true;\n');
    P.czPreviewDb(d, 'https://imhewfxwxkxfdxxenugz.supabase.co', 'sb_publishable_TEST');
    const rc = fs.readFileSync(path.join(d, 'rides-config.js'), 'utf8'), ih = fs.readFileSync(path.join(d, 'index.html'), 'utf8');
    ok(rc.includes("url: 'https://imhewfxwxkxfdxxenugz.supabase.co'") && rc.includes("anonKey: 'sb_publishable_TEST'") && rc.includes("captchaSiteKey: ''"), 'rides-config.js → testa projekts');
    ok(!ih.includes('pkqusuoicxmwcgwsrdqy') && ih.includes('https://imhewfxwxkxfdxxenugz.supabase.co') && ih.includes('rides-config.js?v=abc123t'), 'CSP un rides-config.js versija');
    fs.writeFileSync(path.join(d, 'rides-config.js'), 'const RIDES_CONFIG={url:"https://pkqusuoicxmwcgwsrdqy.supabase.co",anonKey:"sb_publishable_PROD",captchaSiteKey:"0x4AAA"};');
    P.czPreviewDb(d, 'https://imhewfxwxkxfdxxenugz.supabase.co', 'sb_publishable_TEST');
    const rm = fs.readFileSync(path.join(d, 'rides-config.js'), 'utf8');
    ok(rm.includes("url:'https://imhewfxwxkxfdxxenugz.supabase.co'") && rm.includes("anonKey:'sb_publishable_TEST'") && rm.includes("captchaSiteKey:''") && !rm.includes('PROD'), 'saspiestā rides-config.js (--minify) — arī nomaina');
    eq(fs.readFileSync(path.join(d, 'preview.js'), 'utf8').split('window.CZ_PREVIEW_TESTDB = true;').length, 2, 'A4: testa projekts → CZ_PREVIEW_TESTDB (vienreiz) — atbildes un monētas strādā');
  }
  ok(h.indexOf('<script src="preview.js?v=abc1234"></script>') < h.indexOf('<title>') && h.includes('<title>PREVIEW · Ceļa Zīmes</title>'), 'preview.js pirmais, nosaukums');
  ok(h.includes('<meta name="robots" content="noindex, nofollow">'), 'noindex');
  const js = P.PREVIEW_JS('abc1234');
  ok(js.includes('window.CZ_PREVIEW = true;') && js.includes('PREVIEW / TESTS · abc1234'), 'uzraksts ar commit');
  // Darba laiku tests: ?cz_now= (Rīgas laiks) → window.czPreviewNow; sessionStorage; ?cz_now=off; hoursNow izmanto tikai preview
  const runPv = (search, store = {}) => { const w = { location: { search }, sessionStorage: { getItem: k => store[k] || null, setItem: (k, v) => { store[k] = v; }, removeItem: k => { delete store[k]; } }, document: { getElementById: () => true, body: null, addEventListener() {} } };
    w.window = w; vm.runInNewContext(js, Object.assign(w, { Intl, Date, Number, String })); return w; };
  const w1 = runPv('?lang=lv&cz_now=2026-12-24T21:30'), d1 = w1.czPreviewNow() - Date.parse('2026-12-24T21:30:00+02:00');
  ok(d1 >= 0 && d1 < 2000, 'cz_now — Rīgas laiks ziemā'); eq(w1.CZ_PREVIEW_NOW, '24.12 21:30');
  const st1 = {}; runPv('?cz_now=2026-07-01T09:05', st1); const w2 = runPv('', st1);
  ok(Math.abs(w2.czPreviewNow() - Date.parse('2026-07-01T09:05:00+03:00')) < 2000, 'saglabājas cilnei (vasaras laiks)');
  eq(typeof runPv('?cz_now=off', st1).czPreviewNow, 'undefined', 'off — izslēdz'); eq(typeof runPv('').czPreviewNow, 'undefined', 'bez parametra — īstais laiks');
  const hNow = G('hoursNow'), hw = 'window' in ctx, hwWas = ctx.window;
  try {
    ctx.window = { czPreviewNow: () => 123 }; ok(hNow() > 1e12, 'bez CZ_PREVIEW (growlab.cc) — pārbīde netiek ņemta vērā');
    ctx.window = { CZ_PREVIEW: true, czPreviewNow: () => 123 }; eq(hNow(), 123, 'preview — pārbīdītais laiks');
  } finally { if (hw) ctx.window = hwWas; else delete ctx.window; }
  const calls = [];
  const api = new (G('ReportsApi'))({ url: 'https://x.supabase.co', anonKey: 'k' }, null);
  api._rpc = async (fn, args) => { calls.push([fn, args]); return {}; };
  // testi iet paralēli — CZ_PREVIEW uzliek un noņem vienā sinhronā blokā (pārbaude notiek pirms pirmā await)
  const hadWin = 'window' in ctx, winWas = ctx.window; let pr1, pr2, pc, pv, pp;
  ctx.window = Object.assign(Object.create(winWas || null), { CZ_PREVIEW: true });
  try {
    pr1 = api.create('police', 56.95, 24.1, 90, null); pr2 = api.create('jam', 56.95, 24.1, 90, 30);
    pc = api.confirm('r1', 'yes', {}); pv = api.vote('r1', 'still'); pp = api.presenceUpdate(56.95, 24.1, 90, 50);
  } finally { if (hadWin) ctx.window = winWas; else delete ctx.window; }
  await pr1; await pr2;
  eq(calls.map(c => c[1].p_minutes).join(), '2,2', 'ziņojumi ≤ 2 min');
  const c = await pc, v = await pv, pr = await pp;
  ok(c.preview && v.preview && pr.stored === false && calls.length === 2, 'atbildes, balsis, sava vieta — serverim nesūta');
  calls.length = 0; await api.create('police', 56.95, 24.1, 90, null);
  eq(calls[0][1].p_minutes, null, 'parastā versijā — kā līdz šim');
  const app = czAppSrc();
  ok(app.includes("if (typeof window !== 'undefined' && window.CZ_PREVIEW === true) return;   // PREVIEW / TESTS: kopīgajam sarakstam nesūta") &&
     app.includes("czConsentOk() && window.CZ_PREVIEW !== true) radarRpc('radar_bad'"), 'radari — nesūta');
});
test('Z9: anonīmo kontu dzēšana — pārbaude produkcijai (tikai lasa), datums, kad pirmā dzēšana iespējama; scenārijs CI', () => {
  const rd9 = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  const q = rd9('tools/anon-cleanup-check.sql');
  ok(q.includes('TIKAI LASA') && !['insert ', 'update ', 'delete ', 'drop ', 'alter ', 'truncate ', 'perform '].some(w => q.toLowerCase().includes(w)), 'tikai lasa');
  ok(q.includes("'pirmā iespējamā dzēšana (neaktīvs '") && q.includes('select 180 as days'), 'datums pēc 180 d.');
  ok(rd9('supabase/account-2-anon-cleanup.sql').includes('cz_anon_cleanup(p_days int default 180'), 'tie paši 180 d. kā dzēšanā');
  ok(rd9('tests/run-sql.sh').includes('t:anon-cleanup-check-test.sql') && rd9('tests/run-sql.sh').includes('-f tools/anon-cleanup-check.sql'), 'CI: scenārijs + tikai lasīšanas palaišana');
  ok(rd9('supabase/MIGRATIONS.md').includes('`tools/anon-cleanup-check.sql`'), 'MIGRATIONS.md');
});
test('Z12: nelietots kods izmests; koda pārbaude neizdodas arī ar brīdinājumu (neizmantots nosaukums)', () => {
  const rdz = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  const all = ['app-gl.js', 'places.js', 'traffic-gl.js', 'mapillary.js', 'alerts.js'].map(rdz).join('\n');
  for (const n of ['function gpsErrorText', 'wasOff', 'async function cachedRoute(', 'function placeIconUrl', 'function trafficOnRoute', 'const VEHICLE_PROFILES', 'const ALERT_GROUP_COLORS', 'const ALERT_SPECIAL_WAVE'])
    ok(!all.includes(n), 'izmests: ' + n);
  ok(rdz('app-gl.js').includes('async function cachedRoutes('), 'cachedRoutes paliek');
  ok(rdz('tools/check-js.mjs').includes('process.exit(r.fails.length || r.warns.length ? 1 : 0)'), 'check-js: brīdinājums → neizdodas');
});

test('16.12: ?v= versijas — mainītam failam lapās jābūt kāpinātai versijai (tools/check-versions.mjs, CI)', async () => {
  const V = await import(require('url').pathToFileURL(path.join(__dirname, '..', 'tools', 'check-versions.mjs')).href);
  const base = '<script src="a.js?v=3"></script><link rel="stylesheet" href="s.css?v=7"><script src="b.js?v=1"></script>';
  eq(V.czVersionCheck(['a.js'], [{ name: 'index.html', base, head: base.replace('a.js?v=3', 'a.js?v=4') }]).length, 0, 'kāpināts — kārtībā');
  eq(V.czVersionCheck(['a.js', 's.css'], [{ name: 'index.html', base, head: base }]).length, 2, 'nav kāpināts — 2 kļūdas');
  eq(V.czVersionCheck(['b.js'], [{ name: 'index.html', base, head: base }])[0].split(':')[0], 'b.js', 'tieši tas fails');
  eq(V.czVersionCheck(['c.js'], [{ name: 'index.html', base, head: base + '<script src="c.js?v=1"></script>' }]).length, 0, 'jauna atsauce — kārtībā');
  eq(V.czVersionCheck(['a.js'], [{ name: 'new.html', base: null, head: base }]).length, 0, 'jauna lapa — kārtībā');
  eq(V.czVersionCheck(['a.js'], [{ name: 'index.html', base, head: base.replace('a.js?v=3', 'a.js?v=2') }]).length, 1, 'samazināts — kļūda');
  const wf = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'tests.yml'), 'utf8');
  ok(wf.includes('run: node tools/check-versions.mjs') && wf.includes('fetch-depth: 100'), 'CI solis (ar vēsturi)');
});

test('16.12: braucot slēgts uzreiz katrā GPS punktā (onFix → driveLockTick), ne tikai taimerī; tests gaida ≤ 3 s', () => {
  const a = czAppSrc(), fx = a.slice(a.indexOf('function onFix('), a.indexOf('\n}\n', a.indexOf('function onFix(')));
  const i = fx.indexOf('state.me = { lat, lng, speedKmh'), j = fx.indexOf("if (typeof driveLockTick === 'function') driveLockTick();");
  ok(i > 0 && j > i, 'onFix: pēc state.me — driveLockTick()');
  const t = fs.readFileSync(path.join(__dirname, 'drive-lock-smoke.js'), 'utf8');
  ok(t.includes("waitForFunction(() => document.getElementById('settings').hidden, null, { timeout: 3000 })") && !t.includes('await speed(50); await page.waitForTimeout(1500);'), 'tests gaida, līdz aizveras (≤ 3 s)');
});
test('Z8: atcelšana — skripti no Nr. 43 (obligāti), Nr. 1–42 bez skripta — dokumentēts, ko darīt', () => {
  const SUP = path.join(__dirname, '..', 'supabase');
  const md = fs.readFileSync(path.join(SUP, 'MIGRATIONS.md'), 'utf8'), rd = fs.readFileSync(path.join(SUP, 'rollback', 'README.md'), 'utf8');
  ok(md.includes('## Atcelšana — kuriem failiem ir skripts (audits Z8') && md.includes('**Nr. 1–42**') && md.includes('**labo uz priekšu**'), 'MIGRATIONS.md: politika');
  ok(md.includes('6. **Atcelšanas skripts ir obligāts** (no Nr. 43)'), 'MIGRATIONS.md: jaunas migrācijas solis');
  ok(rd.includes('**Nr. 1–42 skriptu nav**') && rd.includes('Atcelšana — kuriem failiem ir skripts'), 'rollback/README.md');
  const order = fs.readFileSync(path.join(SUP, 'ORDER.txt'), 'utf8').split('\n').map(l => l.trim().split(' ')).filter(x => x[0] && x[0] !== '#' && +x[0] > 0);
  const old = order.filter(x => +x[0] <= 42).map(x => x[1].replace('.sql', '-rollback.sql'));
  ok(old.length === 42 && !old.some(f => fs.existsSync(path.join(SUP, 'rollback', f))), 'Nr. 1–42: skriptu tiešām nav (dokuments atbilst)');
  const rbs = fs.readdirSync(path.join(SUP, 'rollback')).filter(f => f.endsWith('.sql'));
  const known = new Set(order.map(x => x[1].replace('.sql', '-rollback.sql')));
  ok(rbs.every(f => known.has(f)), 'rollback/: katram skriptam ir migrācija ORDER.txt: ' + rbs.filter(f => !known.has(f)).join(', '));
});
test('Globālais audits: katrai migrācijai no Nr. 43 — atcelšanas skripts ar aizsardzību; radaru kļūdu kodi lietotnē', () => {
  const SUP = path.join(__dirname, '..', 'supabase');
  const order = fs.readFileSync(path.join(SUP, 'ORDER.txt'), 'utf8').split('\n').map(l => l.trim().split(/\s+/)).filter(x => /^\d+$/.exec(x[0] || '')).map(([n, f]) => ({ n: +n, f }));
  for (const { n, f } of order.filter(x => x.n >= 43)) {
    const rb = path.join(SUP, 'rollback', f.replace(/\.sql$/, '-rollback.sql'));
    ok(fs.existsSync(rb), 'atcelšana: ' + f);
    if (!fs.existsSync(rb)) continue;
    const t = fs.readFileSync(rb, 'utf8');
    ok(t.includes(`where seq = ${n})`) && t.includes(`where seq >= ${n + 1})`) && t.includes(`delete from public.cz_migrations where seq = ${n};`), f + ': aizsardzība un sava numura izņemšana');
    ok(fs.readFileSync(path.join(SUP, f), 'utf8').includes('rollback/' + path.basename(rb)), f + ': norāde uz atcelšanu');
  }
  const app = czAppSrc();
  ok(app.includes("{ code: code || 'http_' + r.status, status: r.status }"), 'radarRpc: servera kods → e.code');
  const t = G('reportErrorText');
  ok(t('bad_input') && t('no_auth') && t('bad_input') !== t('xx'), 'bad_input / no_auth — saprotams teksts (tulkojas)');
});
test('K6: maksas braucieni tikai pārbaudītās valstīs (dati), citur — bezmaksas kopbrauciens ar paskaidrojumu', () => {
  const P = G('ridePaymentsAt');
  const lv = P(56.9496, 24.1052);
  ok(lv.ok && lv.code === 'LV' && lv.currency === 'EUR', 'Rīga — maksas braucieni kā līdz šim (EUR no datiem)');
  for (const [n, la, lo] of [['Londona', 51.5074, -0.1278], ['Ņujorka', 40.7128, -74.006], ['Berlīne', 52.52, 13.405], ['Tokija', 35.6762, 139.6503],
    ['Sidneja', -33.8688, 151.2093], ['Dubaija', 25.2048, 55.2708], ['Sanpaulu', -23.5505, -46.6333], ['Mumbaja', 19.076, 72.8777], ['Tromsø', 69.6492, 18.9553],
    ['Fidži', -18.1416, 178.4419], ['Viļņa', 54.6872, 25.2797]])
    ok(!P(la, lo).ok, n + ' — tikai bezmaksas');
  ok(!P(40, -40).ok && P(40, -40).code === null, 'okeāns / nezināms — bez maksas (droši)');
  eq(G('ridePayCountries')().join(','), 'LV', 'saraksts no datiem: status verified + legal.ridePayments');
  const t = G('rideFreeOnlyText')('DE');
  ok(t.includes('Vācija') && t.includes('Latvija') && t.includes('bezmaksas'), 'paskaidrojums ar valsts nosaukumu un pieejamajām valstīm: ' + t);
  eq(G('rideMoney')(450), '4,50 €', 'EUR formāts — nemainīts');
  ok(/45/.test(G('rideMoney')(4500, 'GBP')) && /£|GBP/.test(G('rideMoney')(4500, 'GBP')), 'cita valūta — Intl');
  const ui = fs.readFileSync(path.join(__dirname, '..', 'rides-ui.js'), 'utf8');
  ok(ui.includes('const pay = ridePaymentsAt(r.from_lat, r.from_lng);') && ui.includes("!pay.ok ? rEl('p', { class: 'fine r-free-only', text: rideFreeOnlyText(pay.code) })")
     && ui.includes('const cents = fare || !pay.ok ? null'), 'šoferim: cenas lauka nav, piedāvājums bez cenas, paskaidrojums');
  ok(ui.includes('const lic = taxi && ridesLicensed() && pay.ok;'), 'tarifs (licence) — arī tikai pārbaudītā valstī (un tikai „Taksis”, Nr. 58)');
  ok(ui.includes('function ridesPassengerPay(o, r)') && ui.includes('ridesPassengerPay(accepted, r)') && ui.includes('if (where && !where.ok && !(p && p.paid))'), 'pasažierim: nav pogas „Maksāt ar karti”');
  ok(ui.includes('if (here && !here.ok && !(rides.payDrv && rides.payDrv.connected)) return null;'), 'neprasa pieslēgt Stripe ārpus pārbaudītām valstīm');
  ok(/await czCountryReady\(\);[^\n]*\n\s*if \(rides\.open && rides\.tab === 'drive'\)/.test(ui), 'robežas ielādētas pirms saraksta (Latvijā nemirgo uz „bez maksas”)');
});
test('Globāli (3. posms): valsts pēc koordinātām — kods, braukšanas puse, vienības, robežas šķērsošana, valstu dati', () => {
  const C = require('../country.js'), D = require('../data/countries.js').CZ_COUNTRY_DATA;
  global.CZ_COUNTRY_DATA = D;
  ok(C.czCountryIndex(JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'borders.json'), 'utf8'))), 'robežas ielādētas');
  const at = (la, lo) => { const c = C.czCountryAt(la, lo); return c ? [c.code, c.driveSide, c.speedUnit, c.status].join(' ') : 'null'; };
  // Testa vietas no darba norādēm
  eq(at(56.9496, 24.1052), 'LV right km/h verified', 'Rīga');
  eq(at(51.5074, -0.1278), 'GB left mph partial', 'Londona — kreisā puse, mph (V3: pārbaudīts tikai radaru / policijas likums)');
  eq(at(40.7128, -74.006), 'US right mph partial', 'Ņujorka — mph (V3: partial)');
  eq(at(52.52, 13.405), 'DE right km/h partial', 'Berlīne (K5: pārbaudīts tikai likums par radaru brīdinājumiem)');
  eq(at(35.6762, 139.6503), 'JP left km/h unknown', 'Tokija — kreisā puse');
  eq(at(-33.8688, 151.2093), 'AU left km/h partial', 'Sidneja — dienvidu puslode, kreisā puse');
  eq(at(25.2048, 55.2708), 'AE right km/h unknown', 'Dubaija');
  eq(at(-23.5505, -46.6333), 'BR right km/h unknown', 'Sanpaulu');
  eq(at(19.076, 72.8777), 'IN left km/h unknown', 'Mumbaja — kreisā puse');
  eq(at(69.6492, 18.9553), 'NO right km/h partial', 'Tromsø');
  eq(at(-18.1416, 178.4419), 'FJ left km/h unknown', 'Fidži (Suva, austrumu garums)');
  eq(at(-17.7, -178.83), 'FJ left km/h unknown', 'Fidži (Lau salas, rietumu garums — otrpus antimeridiāna)');
  eq(at(-17.7, 181.17), 'FJ left km/h unknown', 'garums > 180 (MapLibre) — normalizēts');
  eq(at(40, -40), 'null', 'okeāns — nav valsts (droša noklusējuma uzvedība)');
  eq(C.czCountryAt(NaN, 1), null, 'nederīgas koordinātas');
  // Robežas šķērsošana braucot: Bauska (LV) → Pasvalys (LT); jaunu valsti pieņem pēc 2 mērījumiem pēc kārtas
  const ev = [];
  global.dispatchEvent = e => ev.push(e.detail && e.detail.code); global.CustomEvent = function (t, o) { this.type = t; this.detail = o.detail; };
  eq(C.czCountryOnFix(56.408, 24.19).code, 'LV', 'sākums Latvijā');
  eq(C.czCountryOnFix(56.06, 24.40).code, 'LV', '1. mērījums Lietuvā — vēl LV (GPS lēciens pie robežas nemirgo)');
  eq(C.czCountryOnFix(56.061, 24.401).code, 'LT', '2. mērījums — LT');
  eq(ev.join(','), 'LV,LT', 'notikums cz-country: LV, tad LT');
  delete global.dispatchEvent; delete global.CustomEvent;
  // Valstu dati: LV pārbaudīta ar avotu; nezināmai — droša noklusējuma uzvedība
  const lv = C.czCountryRules('LV'), xx = C.czCountryRules('XX');
  eq(lv.status, 'verified'); ok(lv.sources.length && /likumi\.lv/.test(lv.sources[0].url), 'LV avots — likumi.lv');
  eq(JSON.stringify(lv.speed.defaults), JSON.stringify({ urban: 50, rural: 90, living: 20 }), 'LV ātrumi (CSN 101) — nemainīti');
  eq(lv.parking.crossing, 5); eq(lv.parking.stopBefore, 25); eq(lv.legal.ridePayments, true); eq(lv.money.currency, 'EUR');
  eq(xx.status, 'unknown'); eq(xx.speed.defaults, null, 'nezināmai valstij ātrumu nav'); eq(xx.legal.ridePayments, false, 'maksas braucienu nav');
  for (const [k, v] of Object.entries(D)) if (k !== '_default' && v.status !== 'unknown') ok(Array.isArray(v.sources) && v.sources.length && v.checked, k + ': avoti un pārbaudes datums');
});
test('Globāli (3. posms): vienības (km/h ↔ mph, km ↔ mi), formāti pēc valodas, ģeometrija pāri antimeridiānam', () => {
  const U = require('../units.js'), G = require('../geo.js');
  const gb = { speedUnit: 'mph' }, lv = { speedUnit: 'km/h' };
  eq(U.czSpeedUnit(gb, 'auto'), 'mph', 'Londona — mph'); eq(U.czSpeedUnit(lv, 'auto'), 'km/h'); eq(U.czSpeedUnit(null, 'auto'), 'km/h', 'nezināms — km/h');
  eq(U.czSpeedUnit(gb, 'metric'), 'km/h', 'lietotāja izvēle'); eq(U.czSpeedUnit(lv, 'imperial'), 'mph');
  eq(Math.round(U.czKmhTo(48.28, 'mph')), 30); eq(Math.round(U.czToKmh(30, 'mph') * 10) / 10, 48.3); eq(U.czKmhTo(50, 'km/h'), 50);
  const saved = global.czLocale;
  global.czLocale = () => 'en-US';
  eq(U.czDist(30, 'mph'), '100 ft'); eq(U.czDist(16093, 'mph'), '10 mi'); eq(U.czDist(1500, 'km/h'), '1.5 km', 'angliski punkts');
  global.czLocale = () => 'lv-LV';
  eq(U.czDist(1500, 'km/h'), '1,5 km', 'latviski komats — kā līdz šim'); eq(U.czDist(240, 'km/h'), '250 m');
  global.czLocale = saved;
  eq(JSON.stringify(G.czBboxSplit([56, 24, 57, 25])), '[[56,24,57,25]]', 'Rīga — nemainīts');
  eq(JSON.stringify(G.czBboxSplit([-19, 177, -16, 181])), '[[-19,177,-16,180],[-19,-180,-16,-179]]', 'Fidži — divi apgabali');
  eq(JSON.stringify(G.czBboxSplit([-19, 179, -16, -179])), '[[-19,179,-16,180],[-19,-180,-16,-179]]', 'w > e');
  eq(JSON.stringify(G.czBboxSplit([0, -200, 1, 200])), '[[0,-180,1,180]]', 'visa pasaule');
  eq(G.czNormLng(181), -179); eq(G.czNormLng(-190), 170);
  ok(Math.abs(G.czHaversine(-17, 179.9, -17, -179.9) - 21270) < 50, 'attālums pāri antimeridiānam ~21 km (nevis 38 000 km)');
  ok(Math.abs(G.czHaversine(69.6, 18.9, 69.6, 19.9) - 38700) < 400, 'Tromsø: 1° garuma ≈ 38,7 km');
});
test('K3: braukšanas puse — zīme bez virziena divvirzienu ielā: Rīgā braucējam pa labi, Londonā / Tokijā — pa kreisi', () => {
  // Ceļš rietumi → austrumi (a→b uz austrumiem); zīme 6 m uz ZIEMEĻIEM no ass = pa kreisi braucot uz austrumiem
  const mk = (lat0, lng0) => {
    const k = 111320, c = Math.cos(lat0 * Math.PI / 180), Pt = (x, y) => [lng0 + x / (k * c), lat0 + y / k];
    roadIndex.setSegments([{ a: Pt(-200, 0), b: Pt(200, 0), cls: 'minor', roadId: 'T' }], [lat0 - 0.01, lng0 - 0.02, lat0 + 0.01, lng0 + 0.02]);
    const q = Pt(0, 6);
    return roadIndex.snapSign(q[1], q[0], null, 'regulatory--no-parking--g1');
  };
  const riga = mk(56.95, 24.10), london = mk(51.5074, -0.1278), tokyo = mk(35.6762, 139.6503);
  ok(Math.abs(riga.travelDir - 270) < 2, 'Rīga: zīme ziemeļu pusē → attiecas uz braucējiem uz RIETUMIEM (tiem tā ir pa labi) — kā līdz šim');
  ok(Math.abs(london.travelDir - 90) < 2, 'Londona: tā pati zīme → braucējiem uz AUSTRUMIEM (kreisās puses satiksme)');
  ok(Math.abs(tokyo.travelDir - 90) < 2, 'Tokija: tāpat kā Londonā');
  ok(riga.near && london.near && tokyo.near, 'visos — zīme ir braucēja pusē');
  eq(G('czNearSide')(-33.87, 151.21), -1, 'Sidneja — kreisā'); eq(G('czNearSide')(19.08, 72.88), -1, 'Mumbaja — kreisā');
  eq(G('czNearSide')(40.71, -74.0), 1, 'Ņujorka — labā'); eq(G('czNearSide')(40, -40), 1, 'okeāns / nezināms — labā (kā līdz šim)');
});
test('S. Vai drīkstu stāvēt: zīmes, laiki, noteikumi, OSM, atgādinājums', () => {
  const P = require('../parking.js'), T = require('../times.js');
  const base = { roadKnown: true, dirKnown: true, mly: true, osmOk: true, acc: 6, country: 'LV', zone: 'Europe/Riga' };   // Latvija (verified)
  const mon = h => new Date(`2026-10-19T${h}:00+03:00`);            // pirmdiena
  const c = T.parseCondition('Mo-Fr 07:00-19:00');
  // Zīmju veidi (Mapillary kodi, kas Rīgā tiešām sastopami)
  eq(P.parkSignKind('regulatory--no-stopping--g1'), 'no-stopping');
  eq(P.parkSignKind('regulatory--no-parking--g1'), 'no-parking');
  eq(P.parkSignKind('regulatory--no-parking-or-no-stopping--g1'), 'no-parking');
  eq(P.parkSignKind('regulatory--no-parking-bicycles-or-motorcycles--g1'), null, 'mopēdu zīme neattiecas uz auto');
  eq(P.parkSignKind('regulatory--end-of-prohibition--g1'), 'end');
  eq(P.parkSignKind('information--parking--g5'), 'parking');
  eq(P.parkSignKind('complementary--tow-away-zone--g1'), 'tow');
  // Laika aizliegums spēkā → sarkans, "drīkstēs no 19:00"
  let v = P.parkVerdict(Object.assign({ signs: [{ kind: 'no-parking', at: -30, cond: c, sure: true }] }, base), mon('12:00'));
  eq(v.state, 'no'); eq(v.headline, 'Nedrīksti stāvēt'); ok(/no 19:00/.test(v.sub), v.sub);
  // Pēc 19:00 → zaļš līdz rītdienas 07:00 + atgādinājums 15 min pirms
  v = P.parkVerdict(Object.assign({ signs: [{ kind: 'no-parking', at: -30, cond: c, sure: true }] }, base), mon('20:00'));
  eq(v.state, 'ok'); ok(/līdz rīt 07:00/.test(v.sub), v.sub);
  eq(v.remindAt.toISOString(), '2026-10-20T03:45:00.000Z');
  // Piektdienas vakarā — līdz pirmdienai
  v = P.parkVerdict(Object.assign({ signs: [{ kind: 'no-parking', at: -30, cond: c, sure: true }] }, base), new Date('2026-10-23T20:00:00+03:00'));
  ok(/pirmdien 07:00/.test(v.sub), v.sub);
  // Pastāvīgs "Apstāties aizliegts" → bez "drīkstēs no"
  v = P.parkVerdict(Object.assign({ signs: [{ kind: 'no-stopping', at: -12, sure: true }] }, base), mon('12:00'));
  eq(v.headline, 'Apstāties aizliegts'); ok(!v.from);
  // Beigu zīme starp aizliegumu un mašīnu atceļ aizliegumu
  v = P.parkVerdict(Object.assign({ signs: [{ kind: 'no-stopping', at: -60, sure: true }, { kind: 'end', at: -8 }] }, base), mon('12:00'));
  eq(v.state, 'ok');
  // Zīme priekšā (zona sākas pie zīmes) — tikai brīdinājums, ja tuvu
  v = P.parkVerdict(Object.assign({ signs: [{ kind: 'no-stopping', at: 5, sure: true }] }, base), mon('12:00'));
  eq(v.state, 'warn'); ok(v.reasons.some(r => /PIRMS/.test(r.text)));
  v = P.parkVerdict(Object.assign({ signs: [{ kind: 'no-stopping', at: 80, sure: true }] }, base), mon('12:00'));
  eq(v.state, 'ok', 'tāla zīme priekšā neietekmē');
  // Plāksnīte ir, laiks nav nolasīts — neizdomā, brīdina
  v = P.parkVerdict(Object.assign({ signs: [{ kind: 'no-parking', at: -20, timeUnknown: true, sure: true }] }, base), mon('12:00'));
  eq(v.state, 'warn'); eq(v.confidence, 'medium');
  // Nedroša piederība ielas pusei → brīdinājums, ne sarkans
  v = P.parkVerdict(Object.assign({ signs: [{ kind: 'no-parking', at: -20, sure: false }] }, base), mon('12:00'));
  eq(v.state, 'warn');
  // CSN attālumi: pāreja 4 m priekšā, pietura 10 m priekšā, krustojums
  v = P.parkVerdict(Object.assign({ signs: [], near: { crossingAt: 4 } }, base, { acc: 4 }), mon('12:00'));
  eq(v.state, 'no'); ok(v.reasons.some(r => /121\.5/.test(r.text)));
  v = P.parkVerdict(Object.assign({ signs: [], near: { stopAhead: 12 } }, base, { acc: 4 }), mon('12:00'));
  eq(v.state, 'no'); ok(/25 m/.test(v.reasons[0].text));
  v = P.parkVerdict(Object.assign({ signs: [], near: { junctionAhead: 14 } }, base, { acc: 10 }), mon('12:00'));
  eq(v.state, 'warn', 'krustojums tuvu, bet GPS ±10 m — brīdina');
  v = P.parkVerdict(Object.assign({ signs: [], near: { junctionAhead: 60, stopBehind: 40 } }, base), mon('12:00'));
  eq(v.state, 'ok');
  // Nav ceļa datu → "nevar pārbaudīt", nevis "drīkst"
  v = P.parkVerdict({ roadKnown: false, signs: [] }, mon('12:00'));
  eq(v.state, 'unknown');
  // OSM: ielas puses atzīmes (jaunā un vecā shēma), maksa, maksimālais laiks
  const o = P.parkOsmSide({ 'parking:right:restriction:conditional': 'no_stopping @ (Mo-Fr 07:00-10:00)', 'parking:both:fee': 'yes', 'parking:both:maxstay': '2 hours' }, 'right');
  ok(o.restrict.test(mon('08:00')) && !o.restrict.test(mon('12:00'))); eq(o.maxstay, 7200000);
  eq(P.parkOsmSide({ 'parking:right:restriction:conditional': 'no_stopping @ (Mo-Fr 07:00-10:00)' }, 'left'), null, 'otrā pusē nav');
  eq(P.parkOsmSide({ 'parking:condition:both': 'no_parking' }, 'left').restrict.kind, 'no-parking');
  v = P.parkVerdict(Object.assign({ signs: [], osm: o }, base), mon('12:00'));
  eq(v.headline, 'Drīkst, bet par maksu'); ok(/vēl 2 h/.test(v.sub), v.sub);
  v = P.parkVerdict(Object.assign({ signs: [], osm: o }, base), mon('08:00'));
  eq(v.headline, 'Apstāties aizliegts'); ok(/10:00/.test(v.sub), v.sub);
  // Stāvlaukums: privāts / ar darba laiku
  eq(P.parkVerdict({ roadKnown: false, area: { access: 'private' }, signs: [], osmOk: true, mly: true, dirKnown: true }, mon('12:00')).state, 'no');
  v = P.parkVerdict({ roadKnown: true, area: { name: 'Origo', fee: 'yes', oh: 'Mo-Su 06:00-23:00' }, signs: [{ kind: 'no-stopping', at: -5, sure: true }], osmOk: true, mly: true }, mon('12:00'));
  eq(v.state, 'warn', 'stāvlaukumā ielas zīmes neattiecas'); ok(/23:00/.test(v.sub), v.sub);
  // Kalendāra fails
  const ics = P.parkIcs({ start: new Date('2026-10-20T03:45:00Z'), end: new Date('2026-10-20T04:00:00Z'), title: 'Pārliec mašīnu', text: 'a, b; c', lat: 56.95, lng: 24.1 });
  ok(/DTSTART:20261020T034500Z/.test(ics) && /BEGIN:VALARM/.test(ics) && ics.includes('a\\, b\\; c') && /\r\n$/.test(ics));
  eq(P.pkMaxstay('90 min'), 5400000); eq(P.pkMaxstay('1:30'), 5400000); eq(P.pkMaxstay('kaut kas'), null);
});

test('T. Stāvēšana kartē: ielas puse, virziens, krustojums', () => {
  for (const f of ['parking.js', 'park-gl.js']) {
    const src = fs.readFileSync(path.join(__dirname, '..', f), 'utf8')
      .replace(/if \(typeof module[\s\S]*?\n}\n?$/m, '').replace(/\(function parkWait\(\)[\s\S]*$/, '');
    vm.runInContext(src, ctx, { filename: f });
  }
  vm.runInContext('var distM = (a, b, c, d) => Math.hypot((c - a) * 111320, (d - b) * 111320 * Math.cos(a * Math.PI / 180)); var state = {}; var signs = null;', ctx);
  // Valsts noteikumi: robežas un valstu dati jau ielādēti kontekstā (faila sākumā)
  // Divvirzienu iela austrumi–rietumi (y=0), šķērsielas pie x=0 un x=200
  roadIndex.setSegments([...road(-300, 0, 300, 0, 'A'), ...road(0, -100, 0, 100, 'B'), ...road(200, -100, 200, 100, 'C')], COVER);
  const st = store();
  st.add(sign(60, -6, 'regulatory--no-stopping--g1', 270));    // dienvidu pusē, austrumu virzienam
  st.add(sign(60, 6, 'regulatory--no-parking--g1', 90));       // ziemeļu pusē, rietumu virzienam
  st.add(sign(-20, -6, 'regulatory--no-stopping--g1', 270));   // aiz krustojuma — neattiecas
  ctx.signs = st;
  const ctxAt = (x, y, dir) => { const q = LL(x, y); return G('parkContext')(q.lat, q.lng, dir, { elements: [] }, 6, true); };
  const V = c => G('parkVerdict')(c, new Date('2026-10-19T12:00:00+03:00'));
  let c = ctxAt(100, -4, 90);
  eq(c.side, 1); eq(Math.round(c.dir), 90);
  eq(c.signs.filter(x => x.kind === 'no-stopping').map(x => Math.round(x.at)).join(), '-40', 'tikai savā pusē un līdz krustojumam');
  eq(V(c).state, 'no');
  c = ctxAt(100, -4, null);                       // bez kursa — pēc ielas puses
  eq(Math.round(c.dir), 90); eq(V(c).state, 'no');
  c = ctxAt(100, 4, null);                        // ziemeļu pusē → brauc uz rietumiem; zīme x=60 ir priekšā
  eq(Math.round(c.dir), 270); eq(V(c).state, 'ok');
  c = ctxAt(40, -4, 90);                          // pirms zīmes
  eq(V(c).state, 'ok');
  eq(V(ctxAt(190, -4, 90)).state, 'no', 'zona no zīmes līdz krustojumam (130 m)');
  c = ctxAt(190, 4, null);                        // ziemeļu pusē, 10 m aiz krustojuma
  ok(Math.round(c.near.junctionBehind) === 10, String(c.near.junctionBehind));
  eq(V(c).state, 'warn');
  roadIndex.setSegments([], COVER);
});

test('U. Sagatavotie OSM dati: šūnas, stāvlaukums, pārejas', async () => {
  const { buildCells } = await import('../tools/build-osm.mjs');
  const json = { elements: [
    { type: 'node', lat: 56.95601, lon: 24.10001, tags: { highway: 'crossing' } },
    { type: 'node', lat: 56.97, lon: 24.30, tags: { highway: 'bus_stop' } },
    { type: 'way', tags: { highway: 'residential', name: 'Iela', 'parking:right:restriction': 'no_parking', surface: 'x' },
      geometry: [{ lat: 56.9499, lon: 24.0999 }, { lat: 56.9501, lon: 24.1001 }] },
    { type: 'way', tags: { amenity: 'parking', fee: 'yes', name: 'P1', surface: 'x' },
      geometry: [{ lat: 56.9550, lon: 24.0990 }, { lat: 56.9550, lon: 24.1010 }, { lat: 56.9570, lon: 24.1010 }, { lat: 56.9570, lon: 24.0990 }, { lat: 56.9550, lon: 24.0990 }] },
  ] };
  const { cells, count } = buildCells(json);
  eq(count.x, 1); eq(count.p, 1); eq(count.w, 1);
  eq(cells.size, 5, 'iela šķērso 4 šūnas + pietura citur');
  ok(!('surface' in cells.get('1138_481').w[0][0]), 'liekie tagi izmesti');
  // Lietotnes puse: šūnas no "servera" (bez Overpass)
  const files = { 'data/osm/index.json': { v: 1, cell: 0.05, osm: '2026-10-19T18:00:00Z', cells: [...cells.keys()] } };
  for (const [k, v] of cells) files['data/osm/c_' + k + '.json'] = v;
  ctx.fetch = async u => { const f = files[String(u).split('?')[0]]; return { ok: !!f, json: async () => JSON.parse(JSON.stringify(f)) }; };
  vm.runInContext('parkDataIndex = undefined; parkCellCache.clear(); parkOsmCache.clear();', ctx);
  const v = await G('parkLoadOsm')(56.956, 24.100);
  ok(v.local); eq(v.osm, '2026-10-19T18:00:00Z');
  ok(v.elements.some(e => e.type === 'node' && e.tags.highway === 'crossing'));
  ok(v.elements.some(e => e.type === 'way' && e.tags.amenity === 'parking' && !e.geometry && e.tags.fee === 'yes'), 'punkts stāvlaukumā');
  ok(!v.elements.some(e => e.tags.highway === 'bus_stop'), 'tālā pietura nav ielādēta');
  const v2 = await G('parkLoadOsm')(56.9500, 24.1000);
  ok(v2.elements.some(e => e.type === 'way' && e.tags['parking:right:restriction'] === 'no_parking'));
  eq(v2.elements.filter(e => e.type === 'way' && e.tags.highway).length, 1, 'iela no vairākām šūnām — vienreiz');
});

test('11.12 V9: pirmā atvēršana — sw.js neielādē failus otrreiz, robežas pēc „load” ar zemu prioritāti', async () => {
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  ok(sw.includes("{ cache: fixed ? 'default' : 'no-cache' }") && !sw.includes("cache: 'reload'"), 'sw.js: versijas faili no pārlūka kešatmiņas, pārējie — pārbaude serverī (304)');
  // country.js: kamēr lapa ielādējas, robežas nejautā; pēc „load” — fetch ar priority: 'low'
  const vm = require('vm'), calls = [], ev = {};
  const win = { document: { readyState: 'loading' }, addEventListener: (n, f) => { ev[n] = f; }, CustomEvent: function () {}, dispatchEvent() {} };
  const ctx = vm.createContext({ window: win, fetch: (u, o) => { calls.push([u, o]); return Promise.resolve({ ok: true, json: async () => ({ f: [] }) }); }, Promise, console });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'country.js'), 'utf8').replace(/^const czCountryWin = .*$/m, 'const czCountryWin = window;'), ctx);
  await new Promise(r => setTimeout(r, 5));
  eq(calls.length, 0, 'pirms „load” — robežas nejautā');
  ok(typeof ev.load === 'function', 'gaida „load”');
  ev.load(); await new Promise(r => setTimeout(r, 5));
  eq(JSON.stringify(calls), JSON.stringify([['data/borders.json', { priority: 'low' }]]), 'pēc „load” — viens pieprasījums, zema prioritāte');
});

test('15.12 V13: ierīce nedod GPS ātrumu — aptuvens ātrums no punktiem (spidometrs „≈”, brīdinājums neskan)', () => {
  const { GpsSpeedEstimate } = require('../speedlimit.js');
  const KX = lat => 111320 * Math.cos(lat * Math.PI / 180);
  const drive = (lat, lng, ms, n, acc = 5, dtMs = 1000, est = new GpsSpeedEstimate()) => {
    const out = [];
    for (let i = 0; i < n; i++) out.push(est.push({ lat, lng: lng + i * ms * dtMs / 1000 / KX(lat), t: 1e12 + i * dtMs, acc }));
    return out;
  };
  // 13 m/s (46,8 km/h) — Rīga, Tromsø, Sidneja, pie antimeridiāna (Fidži)
  for (const [n, la, lo] of [['Rīga', 56.95, 24.11], ['Tromsø', 69.65, 18.96], ['Sidneja', -33.87, 151.21], ['Fidži', -17.7, 179.99]]) {
    const r = drive(la, lo, 13, 6);
    ok(r[0] === null && r[1] === null, n + ': < 2 s — vēl nezināms');
    ok(Math.abs(r[5] - 46.8) < 1, n + ': 13 m/s → ' + (r[5] && r[5].toFixed(1)) + ' km/h');
  }
  const slow = drive(56.95, 24.11, 1, 6);
  eq(slow[5], 0, 'stāvot / 1 m/s ar ±5 m — 0 (GPS „peldēšana” nav braukšana)');
  ok(Math.abs(drive(56.95, 24.11, 33.3, 6, 10)[5] - 120) < 2, '120 km/h ar ±10 m');
  // Vājš punkts — logs no jauna
  const e = new GpsSpeedEstimate(); drive(56.95, 24.11, 13, 4, 5, 1000, e);
  eq(e.push({ lat: 56.95, lng: 24.2, t: 1e12 + 4000, acc: 80 }), null, '±80 m — null, logs no jauna');
  eq(e.push({ lat: 56.95, lng: 24.2, t: 1e12 + 5000, acc: 5 }), null, 'pēc vāja punkta — atkal gaida 2 s');
  // Lēciens 1 km 3 s — null; vecs / tas pats punkts — ignorē
  const j = new GpsSpeedEstimate(); j.push({ lat: 56.95, lng: 24.11, t: 0, acc: 5 }); j.push({ lat: 56.95, lng: 24.11, t: 1000, acc: 5 });
  eq(j.push({ lat: 56.959, lng: 24.11, t: 3000, acc: 5 }), null, '1 km 3 s (1200 km/h) — null');
  eq(j.push({ lat: 56.95, lng: 24.11, t: 2000, acc: 5 }), null, 'vecāks punkts — ignorē');
  // 5 s logs: tikai pēdējo 5 s punkti (pēc apstāšanās ātrums krīt)
  const w = new GpsSpeedEstimate(); drive(56.95, 24.11, 20, 6, 5, 1000, w);
  let last; for (let i = 6; i < 13; i++) last = w.push({ lat: 56.95, lng: 24.11 + 5 * 20 / KX(56.95), t: 1e12 + i * 1000, acc: 5 });
  eq(last, 0, 'apstājies > 5 s — 0');
  // Lietotne: ierīces ātrums noteicošais; aptuvenais — tikai spidometrā, bez pārsniegšanas brīdinājuma
  const app = czAppSrc();
  ok(app.includes('onFix(c.latitude, c.longitude, dev ? sp * 3.6 : est,') && app.includes('!dev && est != null);'), 'onPosition: ierīces ātrums, citādi aptuvens');
  const osm = fs.readFileSync(path.join(__dirname, '..', 'app-osm-gl.js'), 'utf8');
  ok(osm.includes('const over = !state.me.speedApprox && isOverspeed(') && osm.includes("badge.classList.toggle('speed-approx'"), 'aptuvenam — nebrīdina, „≈”');
});

test('15.12 Z2: krieviski mazos ekrānos — km/h → км/ч, „{*} h {*} min” tulkots, ierašanās rinda lūst tikai pie „·”; ui-fit CI', () => {
  const ru = fs.readFileSync(path.join(__dirname, '..', 'i18n-ru.js'), 'utf8'), en = fs.readFileSync(path.join(__dirname, '..', 'i18n-en.js'), 'utf8');
  ok(ru.includes('"{*} h {*} min": "{*} ч {*} мин"') && en.includes('"{*} h {*} min": "{*} h {*} min"'), 'stundas un minūtes — tulkojums');
  ok(ru.includes('"Kur brauksi? Ievadi galamērķi": "Куда едем? Введите адрес"'), 'RU vietturis — īsāks (ietilpst 360 px)');
  const osm = fs.readFileSync(path.join(__dirname, '..', 'app-osm-gl.js'), 'utf8');
  ok(osm.includes("czT('1 km/h').replace(/^1\\s*/, '')"), 'spidometra vienība pēc valodas (км/ч)');
  ok(czAppSrc().includes("$('etaMeta').textContent = `${nbT(navTime(p.timeLeft))}\\u00a0· ${nbT(navDist(p.remaining))}`;"), 'ierašanās: daļas tulkotas, nedalāmas atstarpes');
  const css = fs.readFileSync(path.join(__dirname, '..', 'style-gl.css'), 'utf8');
  ok(css.includes('.bottombar #endNav.btn { flex: none; white-space: nowrap; }') && css.includes('html:lang(ru) .fab { width: 56px; }') && css.includes('  width: 48px; min-height: 48px;'), 'CSS: „Beigt” nesaspiežas; RU pogas platākas (6. posms: 48 → 56 px)');
  const wf = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'tests.yml'), 'utf8');
  ok(wf.includes('node tests/ui-fit.js . "$RUNNER_TEMP/ui-fit"') && fs.existsSync(path.join(__dirname, 'ui-fit.js')), 'CI: tests/ui-fit.js');
  const i18 = fs.readFileSync(path.join(__dirname, '..', 'i18n.js'), 'utf8');
  ok(i18.includes('try { if (Intl.getCanonicalLocales(nav).length) return nav; } catch (e) {}'), 'czLocale: nederīgs pārlūka valodas kods („en-US@posix”) — nekļūdās');
  let bad = false; try { Intl.getCanonicalLocales('en-US@posix'); } catch (e) { bad = true; }
  ok(bad, 'Intl tiešām nepieņem „en-US@posix”');
  // navTime ar stundām → „3 ч 59 мин” (i18n.js tulkotājs ar RU vārdnīcu)
  const vm = require('vm'), ctx = vm.createContext({ console });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'nav.js'), 'utf8').split('\n').filter((l, i, a) => true).join('\n').replace(/^(?!function navTime)[\s\S]*?(function navTime\([\s\S]*?\n\})[\s\S]*$/, '$1'), ctx);
  eq(vm.runInContext('navTime(3 * 3600 + 59 * 60)', ctx), '3 h 59 min', 'navTime');
});

test('11.12 V7: ārējiem pakalpojumiem tikai aptuvena vieta (~100 m); stāvēšanas atbilde tā pati kā ar precīzu vietu (Rīgas OSM dati)', async () => {
  const S = require('../services.js');
  eq(JSON.stringify(S.czCoarse(56.94965, 24.10519)), '{"lat":56.95,"lng":24.105}', 'czCoarse — 0,001° režģis');
  eq(JSON.stringify(S.czCoarse(-33.86882, 151.20929)), '{"lat":-33.869,"lng":151.209}', 'dienvidu / austrumu puslode');
  eq(JSON.stringify(S.czCoarse(-17.71234, -179.99971)), '{"lat":-17.712,"lng":-180}', 'pie antimeridiāna');
  // Neviena koordināta ārējā vaicājumā nav precīzāka par 3 zīmēm aiz komata
  const decs = str => Math.max(0, ...(str.match(/-?\d+\.\d+/g) || []).map(x => x.split('.')[1].length));
  const P = [[56.94965, 24.10519], [51.50741, -0.12781], [40.71283, -74.00601], [52.52001, 13.40495], [35.67624, 139.65031],
    [-33.86882, 151.20929], [-17.71234, -179.99971]];
  for (const [la, lo] of P) {
    ok(decs(G('buildPlacesQuery')('fuel', la, lo, 3000)) <= 3, 'Overpass vietas ' + la);
    ok(decs(G('buildPhotonPlacesUrl')('food', la, lo, 5, 25).split('&osm_tag')[0]) <= 3, 'Photon ' + la);
    ok(decs(G('parkOsmQuery')(la, lo)) <= 3, 'Overpass stāvēšana ' + la);
  }
  // Mapillary stāvēšanai: plašāka kaste ap aptuveno vietu, zīmes — tikai precīzajā kastē
  const pk = fs.readFileSync(path.join(__dirname, '..', 'park-gl.js'), 'utf8');
  ok(pk.includes('loadDirectionsBox(s2, w2, n2, e2, parkBox(q.lat, q.lng, 320 + CZ_COARSE_PAD_M))'), 'Mapillary — aptuvenā kaste');
  ok(czAppSrc().includes('.filter(f => f.lat >= s && f.lat <= n && f.lng >= w && f.lng <= e)'), 'virzieni tikai precīzajā kastē');
  // ---- Stāvēšana: īsti Rīgas OSM dati (data/osm) → „Overpass” simulators ----
  // Precīzais (vecais) vaicājums: ielas ≤ 35 m, objekti ≤ 70 m, stāvlaukums, kurā punkts ir (is_in).
  // Jaunais: ap režģa punktu ar + 80 m, stāvlaukumi is_in(režģis) ∪ mala ≤ 80 m; tad ierīce atlasa (parkOsmPick).
  // Attālumu simulatoram rēķina NEATKARĪGI no lietotnes (haversine pa sīkiem soļiem), lai tests nepārbaudītu pats sevi.
  const hav = (a, b, c, d) => { const r = Math.PI / 180, x = Math.sin((c - a) * r / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin((d - b) * r / 2) ** 2; return 12742000 * Math.asin(Math.sqrt(x)); };
  const lineD = (la, lo, pts) => {
    let best = Infinity;
    for (let i = 0; i < pts.length; i++) {
      if (pts.length === 1 || i === pts.length - 1) { best = Math.min(best, hav(la, lo, pts[i][0], pts[i][1])); continue; }
      const [a, b] = pts[i], [c, d] = pts[i + 1], n = Math.max(1, Math.ceil(hav(a, b, c, d) / 0.25));
      for (let k = 0; k <= n; k++) best = Math.min(best, hav(la, lo, a + (c - a) * k / n, b + (d - b) * k / n));
    }
    return best;
  };
  const inPoly = (la, lo, pts) => { let r = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const [a, b] = pts[i], [c, d] = pts[j]; if ((a > la) !== (c > la) && lo < (d - b) * (la - a) / (c - a) + b) r = !r; } return r; };
  const ways = [], nodes = [], lots = [], seen = new Set();
  const NODE = { x: { highway: 'crossing' }, b: { highway: 'bus_stop' }, t: { railway: 'tram_stop' }, r: { railway: 'level_crossing' } };
  let id = 1;
  for (const k of ['1139_482', '1139_483', '1138_482']) {
    const c = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'osm', 'c_' + k + '.json'), 'utf8'));
    for (const [la, lo, code] of c.n) nodes.push({ type: 'node', id: id++, lat: la, lon: lo, tags: NODE[code] });
    for (const [tags, pts] of c.w) { const key = pts[0].join() + pts[pts.length - 1].join(); if (seen.has(key)) continue; seen.add(key); ways.push({ type: 'way', id: id++, tags, pts }); }
    for (const [tags, pts] of c.p) { const key = 'p' + pts[0].join() + pts.length; if (seen.has(key)) continue; seen.add(key); lots.push({ type: 'way', id: id++, tags: Object.assign({ amenity: 'parking' }, tags), pts }); }
  }
  ok(ways.length > 100 && nodes.length > 200 && lots.length > 20, 'Rīgas dati: ' + ways.length + ' ielas, ' + nodes.length + ' objekti, ' + lots.length + ' stāvlaukumi');
  const W = w => ({ type: 'way', id: w.id, tags: w.tags, geometry: w.pts.map(q => ({ lat: q[0], lon: q[1] })) });
  const N = n => ({ type: 'node', id: n.id, lat: n.lat, lon: n.lon, tags: n.tags });
  const near = (la, lo, wm, nm) => [...nodes.filter(n => hav(la, lo, n.lat, n.lon) <= nm).map(N), ...ways.filter(w => lineD(la, lo, w.pts) <= wm).map(W)]
    .sort((a, b) => (a.type === b.type ? a.id - b.id : a.type === 'node' ? -1 : 1));
  const oldAnswer = (la, lo) => [...near(la, lo, 35, 70), ...lots.filter(l => inPoly(la, lo, l.pts)).map(l => ({ type: 'way', id: l.id, tags: l.tags }))];
  const newServer = (la, lo) => {
    const q = S.czCoarse(la, lo);
    const L = lots.filter(l => inPoly(q.lat, q.lng, l.pts) || lineD(q.lat, q.lng, l.pts) <= 80).map(W);
    return [...near(q.lat, q.lng, 115, 150), { type: 'count', id: 0, tags: {} }, ...L];
  };
  // Punkti: nejauši Rīgas centrā + stāvlaukumu iekšpusē (pie malām) + uz ielām un pie pārejām
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const pts = [];
  for (let i = 0; i < 160; i++) pts.push([56.93 + rnd() * 0.06, 24.10 + rnd() * 0.09]);
  for (const l of lots.slice(0, 40)) { const [a, b] = l.pts[0], [c, d] = l.pts[Math.floor(l.pts.length / 2)]; pts.push([a + (c - a) * 0.1, b + (d - b) * 0.1], [(a + c) / 2, (b + d) / 2]); }
  for (const n of nodes.slice(0, 40)) pts.push([n.lat + 0.0003, n.lon - 0.0004]);
  for (const w of ways.slice(0, 40)) pts.push([w.pts[0][0] + 0.0002, w.pts[0][1] + 0.0003]);
  const pick = G('parkOsmPick');
  let same = 0, withLot = 0, nonEmpty = 0;
  for (const [la, lo] of pts) {
    const a = JSON.stringify(oldAnswer(la, lo)), b = JSON.stringify(pick(la, lo, JSON.parse(JSON.stringify(newServer(la, lo)))));
    if (a === b) same++; else ok(false, 'atšķiras ' + la.toFixed(5) + ',' + lo.toFixed(5));
    const o = JSON.parse(a); if (o.some(e => e.tags.amenity === 'parking')) withLot++; if (o.length) nonEmpty++;
  }
  eq(same, pts.length, 'visos ' + pts.length + ' punktos tie paši elementi (' + withLot + ' — stāvlaukumā, ' + nonEmpty + ' — ar ielām / objektiem)');
  ok(withLot >= 30 && nonEmpty >= 200, 'tests aptver stāvlaukumus un ielas');
  // Politika (LV apstiprināts 11.12.2026; EN / RU) — tas pats, ko dara kods
  for (const [f, must] of Object.entries({
    'privacy.html': ['„Atrast tuvumā” — Photon saņem izvēlēto kategoriju un tavu aptuveno vietu (noapaļotu līdz ~100 m)', 'kad karte seko tev, — apgabalu ap tavu atrašanās vietu', 'maršruta līniju tā pirmajos un pēdējos 3 km', 'tikai aptuvena vieta'],
    'privacy-en.html': ['“Find nearby” — Photon receives the chosen category and your approximate location (rounded to ~100 m)', 'when the map follows you — the area around your location', 'the route line in its first and last 3 km', 'only an approximate location'],
    'privacy-ru.html': ['«Найти рядом» — Photon получает выбранную категорию и ваше приблизительное местоположение (с округлением до ~100 м)', 'когда карта следует за вами, — область вокруг вашего местоположения', 'линию маршрута в его первых и последних 3 км', 'только приблизительное место'] })) {
    const t = fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
    for (const m of must) ok(t.includes(m), f + ': ' + m.slice(0, 40));
  }
  for (const [f, name] of [['privacy.html', '„Vai drīkstu šeit stāvēt?”'], ['privacy-en.html', '“Can I park here?”'], ['privacy-ru.html', '«Можно ли здесь стоять?»']]) {
    const t = fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
    eq(t.split(name).length - 1, 3, f + ': pogas nosaukums kā lietotnē (3×)');
  }
  for (const [d, k] of [['en', 'Can I park here?'], ['ru', 'Можно ли здесь стоять?']]) ok(fs.readFileSync(path.join(__dirname, '..', 'i18n-' + d + '.js'), 'utf8').includes('"Vai drīkstu šeit stāvēt?": "' + k + '"'), 'i18n ' + d + ' — tas pats nosaukums');
  ok(G('BARRIER_FULL_M') === 12000 && G('BARRIER_END_M') === 3000, 'politikas 12 km / 3 km = nav.js');
  // Multipolygon stāvlaukums (relācija ar caurumu)
  const rel = { type: 'relation', id: 9, tags: { amenity: 'parking', fee: 'yes' }, members: [
    { type: 'way', role: 'outer', geometry: [{ lat: 0, lon: 0 }, { lat: 0, lon: 0.002 }, { lat: 0.002, lon: 0.002 }] },
    { type: 'way', role: 'outer', geometry: [{ lat: 0, lon: 0 }, { lat: 0.002, lon: 0 }, { lat: 0.002, lon: 0.002 }] },
    { type: 'way', role: 'inner', geometry: [{ lat: 0.0008, lon: 0.0008 }, { lat: 0.0008, lon: 0.0012 }, { lat: 0.0012, lon: 0.0012 }, { lat: 0.0012, lon: 0.0008 }, { lat: 0.0008, lon: 0.0008 }] }] };
  eq(pick(0.0003, 0.0005, [{ type: 'count' }, rel]).length, 1, 'relācija: punkts stāvlaukumā (ārējie ceļi savienoti)');
  eq(pick(0.001, 0.001, [{ type: 'count' }, rel]).length, 0, 'relācija: punkts caurumā — nav');
  eq(JSON.stringify(pick(0.0003, 0.0005, [{ type: 'count' }, rel, rel])), '[{"type":"relation","id":9,"tags":{"amenity":"parking","fee":"yes"}}]', 'dublikāts (is_in + around) — vienreiz');
});

test('V8: juridiskās lapas publiskas — ielādē tikai data/public-paths.json failus; Cloudflare politikā (LV / EN / RU)', () => {
  const root = path.join(__dirname, '..'), pub = JSON.parse(fs.readFileSync(path.join(root, 'data', 'public-paths.json'), 'utf8')).paths;
  const pages = fs.readdirSync(root).filter(f => f.startsWith('privacy') || f.startsWith('terms')).filter(f => f.endsWith('.html')).sort();
  eq(pages.join(','), pub.filter(f => f.endsWith('.html')).sort().join(','), 'visas juridiskās lapas sarakstā');
  for (const f of pages) {
    const html = fs.readFileSync(path.join(root, f), 'utf8');
    // ielādējamie resursi: src=, <link href=> (stils), CSS url() — bez ?v=
    const res = [...html.matchAll(/\ssrc="([^"]+)"/g), ...html.matchAll(/<link\b[^>]*\shref="([^"]+)"/g)].map(m => m[1].split('?')[0]);
    for (const r of res) ok(pub.includes(r), f + ': ' + r + ' — pievieno data/public-paths.json UN Cloudflare Bypass (docs/PUBLISKAS-LAPAS.md)');
    // saites: lietotne (./), citas juridiskās lapas, e-pasts
    for (const m of html.matchAll(/<a\b[^>]*\shref="([^"#]*)/g)) {
      const h = m[1];
      ok(h === './' || h.startsWith('mailto:') || h.startsWith('https://') || pub.includes(h.split('?')[0]), f + ': saite ' + h);
    }
  }
  const css = fs.readFileSync(path.join(root, 'legal.css'), 'utf8');
  ok(!css.includes('url(') && !css.includes('@import'), 'legal.css — bez ārējiem failiem');
  ok(fs.readFileSync(path.join(root, 'docs', 'PUBLISKAS-LAPAS.md'), 'utf8').includes(pub.map(p => '`' + p + '`').join(', ')), 'Cloudflare soļos — tas pats saraksts');
  for (const [f, must] of [['privacy.html', ['visa growlab.cc satiksme iet caur Cloudflare tīklu', 'testētājs ievada e-pastu un saņem vienreizēju kodu', 'pieejami visiem bez pieteikšanās', 'Cloudflare tīkls un testētāju piekļuve']],
    ['privacy-en.html', ['all growlab.cc traffic passes through the Cloudflare network', 'a tester enters an email address and receives a one-time code', 'available to everyone without signing in', 'Cloudflare network and tester access']],
    ['privacy-ru.html', ['весь трафик growlab.cc проходит через сеть Cloudflare', 'тестировщик вводит e-mail и получает одноразовый код', 'доступны всем без входа', 'сеть Cloudflare и доступ тестировщиков']]]) {
    const t = fs.readFileSync(path.join(root, f), 'utf8');
    for (const m of must) ok(t.includes(m), f + ': ' + m.slice(0, 40));
  }
  ok(fs.readFileSync(path.join(root, 'docs', 'JURISTAM.md'), 'utf8').includes('Cloudflare Data Processing Addendum'), 'JURISTAM — DPA piezīme');
});

test('14.12 V10: politikā veikala josla pēc aptuvenās vietas — saglabā tikai laika joslu (LV / EN / RU, 2. punkts; 17-B)', () => {
  for (const [f, must] of [['privacy.html', ['serveris saņem tavu aptuveno vietu (~1 km) un nosaka laika joslu', 'Tiek saglabāta tikai laika josla, ne pati vieta.', 'Bez konta šī vieta netiek sūtīta']],
    ['privacy-en.html', ['the server receives your approximate location (~1 km) and determines the time zone', 'Only the time zone is stored, not the location itself.', 'Without an account this location is not sent']],
    ['privacy-ru.html', ['сервер получает ваше приблизительное местоположение (~1 км) и определяет часовой пояс', 'Сохраняется только часовой пояс, а не само место.', 'Без аккаунта это место не отправляется']]]) {
    const t = fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
    for (const m of must) ok(t.includes(m), f + ': ' + m.slice(0, 40));
  }
  ok(fs.readFileSync(path.join(__dirname, '..', 'docs', 'JURISTAM.md'), 'utf8').includes('## V10 — veikala laika josla'), 'JURISTAM — V10');
});

test('14.12 V10: veikala josla no vietas — lietotne sūta aptuvenu GPS vietu (~1 km), ne kartes centru', async () => {
  const sh = fs.readFileSync(path.join(__dirname, '..', 'shop.js'), 'utf8');
  ok(sh.includes('await api.shopGet(shopTz(), loc).catch(e => { if (loc && e && e.status === 404) return api.shopGet(shopTz()); throw e; })') && sh.includes('Math.round(me.lat * 100) / 100') && !sh.slice(sh.indexOf('function shopLoc'), sh.indexOf('function shopNow')).includes('getCenter'), 'shop.js: aptuvenā GPS vieta; serverī nav Nr. 55 (404) — vēlreiz bez vietas');
  // reports.js: bez vietas — tikai p_tz (vecais serveris Nr. 49 strādā); ar vietu — p_lat, p_lng
  const vm = require('vm'), calls = [];
  const src = fs.readFileSync(path.join(__dirname, '..', 'reports.js'), 'utf8');
  const m = src.match(/  shopGet\(tz, loc\) \{[\s\S]*?\n  \}/);
  const obj = vm.runInNewContext('({ _rpc(n, a) { calls.push([n, a]); },' + m[0] + '})', { calls, isFinite });
  obj.shopGet('Asia/Tokyo'); obj.shopGet('Asia/Tokyo', { lat: 35.68, lng: 139.69 });
  eq(JSON.stringify(calls), JSON.stringify([['shop_get', { p_tz: 'Asia/Tokyo' }], ['shop_get', { p_tz: 'Asia/Tokyo', p_lat: 35.68, p_lng: 139.69 }]]), 'RPC parametri');
  const sql = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'shop-2-tz-location.sql'), 'utf8');
  ok(sql.includes('z := cz_tz_at(p_lat, p_lng);') && sql.includes("tz := coalesce(z, 'UTC');") && sql.includes('drop function if exists public.shop_tz_init(uuid, text);'), 'serveris: josla no vietas, ierīces joslai netic');
});

test('21.12 audits Nr. 25: CI — Chromium bez trešo pušu apt avotiem; darbības uz Node 24', () => {
  const root = path.join(__dirname, '..'), wfDir = path.join(root, '.github', 'workflows');
  const wfs = fs.readdirSync(wfDir).filter(f => f.endsWith('.yml')).map(f => [f, fs.readFileSync(path.join(wfDir, f), 'utf8')]);
  for (const [f, w] of wfs) ok(!w.includes('--with-deps'), f + ': nav `playwright install --with-deps` (apt update visiem avotiem)');
  const t = wfs.find(([f]) => f === 'tests.yml')[1];
  eq(t.split('bash tools/ci-browser.sh').length - 1, t.split('npm install --no-save --no-package-lock playwright@').length - 1, 'tests.yml: katrs pārlūka darbs — tools/ci-browser.sh');
  ok(t.split('bash tools/ci-browser.sh').length - 1 >= 2, 'vismaz map un e2e');
  // Pirmās major versijas ar runs.using: node24 (Node 20 darbības GitHub atzīmē kā novecojušas)
  const MIN = { 'actions/checkout': 5, 'actions/setup-node': 5, 'actions/setup-java': 5, 'actions/upload-artifact': 6, 'actions/download-artifact': 7,
    'actions/cache/restore': 5, 'actions/cache/save': 5, 'actions/configure-pages': 6, 'actions/deploy-pages': 5, 'actions/upload-pages-artifact': 5 };
  let n = 0;
  for (const [f, w] of wfs) for (const m of w.matchAll(/uses: ([\w./-]+)@v(\d+)/g)) {
    if (m[1] in MIN) { n++; ok(Number(m[2]) >= MIN[m[1]], f + ': ' + m[1] + '@v' + m[2] + ' — Node 20'); }
  }
  ok(n >= 25, 'pārbaudītas darbības: ' + n);
  for (const [f, w] of wfs) for (const m of w.matchAll(/node-version: (\d+)/g)) ok(Number(m[1]) >= 22, f + ': node-version ' + m[1] + ' (Node 20 — EOL)');
  // Skripts: trešo pušu avoti malā, Ubuntu paliek; tikai Chromium atkarības (bez sudo / apt — CZ_DRY)
  const os = require('os'), cp = require('child_process');
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'apt-')), off = path.join(d, 'off'), src = path.join(d, 'src'); fs.mkdirSync(src);
  for (const x of ['ubuntu.sources', 'microsoft-prod.list', 'azure-cli.sources']) fs.writeFileSync(path.join(src, x), '');
  const out = cp.execFileSync('bash', [path.join(root, 'tools', 'ci-browser.sh')], { env: { ...process.env, CZ_APT_DIR: src, CZ_APT_OFF: off, CZ_DRY: '1' }, encoding: 'utf8' });
  eq(fs.readdirSync(src).join(), 'ubuntu.sources', 'Ubuntu avots paliek');
  eq(fs.readdirSync(off).sort().join(), 'azure-cli.sources,microsoft-prod.list', 'trešo pušu avoti nolikti malā');
  ok(out.includes('DRY: retry npx playwright install chromium') && out.includes('DRY: retry npx playwright install-deps chromium'), 'pārlūks un tikai Chromium atkarības, ar atkārtojumiem');
  ok(out.indexOf('microsoft-prod.list') < out.indexOf('install-deps'), 'avoti malā pirms apt');
  fs.rmSync(d, { recursive: true, force: true });
});

test('21.12 audits Nr. 28: CI — pārlūka testi divos paralēlos darbos; neviens tests nepazūd; deploy gaida visus', () => {
  const root = path.join(__dirname, '..'), t = fs.readFileSync(path.join(root, '.github', 'workflows', 'tests.yml'), 'utf8');
  // Darbi: teksts starp „\n  <id>:\n” virsrakstiem
  const jt = t.slice(t.indexOf('\njobs:\n')), jobs = {}, re = /\n  ([a-z0-9_-]+):\n/g; let m;
  const idx = []; while ((m = re.exec(jt))) idx.push([m[1], m.index]);
  idx.forEach(([id, i], k) => { jobs[id] = jt.slice(i, k + 1 < idx.length ? idx[k + 1][1] : jt.length); });
  ok(jobs.map && jobs.ui, 'darbi map un ui');
  // Katrs pārlūka tests (guardedLaunch) tiek palaists kādā darbā — sadalot neviens nepazūd
  const browserTests = fs.readdirSync(__dirname).filter(f => f.endsWith('.js') && f !== 'prod-guard.js' && f !== 'run.js' && fs.readFileSync(path.join(__dirname, f), 'utf8').includes('guardedLaunch(chromium, '));
  for (const f of browserTests) {
    if (['first-open.js', 'prod-guard.js'].includes(f)) continue;
    ok(t.includes('node tests/' + f + ' '), f + ': palaists CI');
  }
  // Smagākie testi sadalīti: map — karte/bezsaiste/būvētā vietne; ui — navigācija un saskarne
  for (const f of ['map-smoke.js', 'offline-smoke.js']) ok(jobs.map.includes('node tests/' + f), 'map: ' + f);
  for (const f of ['nav-lag.js', 'landscape-smoke.js', 'outage-smoke.js', 'ui-fit.js', 'drive-lock-smoke.js', 'ask-smoke.js', 'mly-smoke.js']) {
    ok(jobs.ui.includes('node tests/' + f) && !jobs.map.includes('node tests/' + f), 'ui (ne map): ' + f);
  }
  // 25.12.2026: piekrišanas plūsmas tests (gate-fit.js, ~6 min) — savā darbā „consent” (ui sasniedza 20 min robežu)
  ok(jobs.consent && jobs.consent.includes('node tests/gate-fit.js') && jobs.consent.includes('bash tools/ci-browser.sh') && !jobs.ui.includes('node tests/gate-fit.js'), 'consent: gate-fit.js');
  ok(jobs.ui.includes('timeout-minutes: 20') && jobs.ui.includes('bash tools/ci-browser.sh'), 'ui: tas pats budžets un pārlūka uzstādīšana');
  const needs = (jobs.deploy.match(/needs: \[([^\]]+)\]/) || [])[1].split(',').map(x => x.trim());
  for (const id of Object.keys(jobs).filter(j => j !== 'deploy')) ok(needs.includes(id), 'deploy gaida ' + id);
});

test('21.12 audits Nr. 31: Android (Capacitor tilts → fona GPS) — script-src nekad neatslābināt; katra lapa pārbaudīta', () => {
  const root = path.join(__dirname, '..'), cp = require('child_process');
  const html = cp.execFileSync('git', ['ls-files', '*.html'], { cwd: root, encoding: 'utf8' }).split('\n').filter(Boolean);
  // Katra vietnes HTML lapa ir A10 CSP pārbaudē (jauna lapa bez CSP nevar parādīties nepamanīti)
  const a10 = fs.readFileSync(__filename, 'utf8'), list = (a10.match(/const HTML = \[([^\]]+)\]/) || [])[1] || '';
  for (const f of html.filter(f => !f.startsWith('mobile/'))) ok(list.includes("'" + f + "'"), f + ': A10 CSP pārbaudē');
  // Android bezsaistes lapa — bez skriptiem vispār
  const off = fs.readFileSync(path.join(root, 'mobile', 'www', 'index.html'), 'utf8');
  ok(!off.toLowerCase().includes('<script') && !off.toLowerCase().includes(' onload=') && !off.toLowerCase().includes(' onclick='), 'mobile/www/index.html: bez skriptiem');
  // script-src katrā lapā: tikai 'self' un (pieteikšanās lapām) Turnstile — bez atslābinājumiem
  const BAD = ["'unsafe-inline'", "'unsafe-eval'", "'unsafe-hashes'", "'wasm-unsafe-eval'", "'strict-dynamic'", '*', 'https:', 'http:', 'data:', 'blob:'];
  for (const f of html.filter(f => !f.startsWith('mobile/'))) {
    const h = fs.readFileSync(path.join(root, f), 'utf8');
    const m = h.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)">/);
    ok(m, f + ': CSP'); if (!m) continue;
    const dir = Object.fromEntries(m[1].split(';').map(x => x.trim().split(/\s+/)).filter(x => x[0]).map(([k, ...v]) => [k, v]));
    const ss = dir['script-src'] || dir['default-src'] || [];
    for (const b of BAD) ok(!ss.includes(b), f + ': script-src bez ' + b);
    ok(ss.every(x => x === "'self'" || x === 'https://challenges.cloudflare.com'), f + ': script-src tikai self (+ Turnstile): ' + ss.join(' '));
    ok(!dir['script-src-elem'] && !dir['script-src-attr'], f + ': nav script-src-elem/attr apiešanas');
  }
  // Capacitor: dzīvā vietne caur https, navigācija — tikai pieteikšanās adrese, bez cleartext
  const cap = JSON.parse(fs.readFileSync(path.join(root, 'mobile', 'capacitor.config.json'), 'utf8'));
  eq(cap.server && cap.server.url, 'https://growlab.cc', 'server.url — https://growlab.cc');
  ok(!cap.server.cleartext && cap.server.androidScheme === 'https', 'bez cleartext, https shēma');
  eq((cap.server.allowNavigation || []).join(), 'celazimes.cloudflareaccess.com', 'allowNavigation — tikai Cloudflare Access');
  const patch = fs.readFileSync(path.join(root, 'mobile', 'scripts', 'patch-android.js'), 'utf8');
  ok(!['usesCleartextTraffic="true"', 'setWebContentsDebuggingEnabled(true)', 'MixedContentMode', 'MIXED_CONTENT_ALWAYS_ALLOW'].some(x => patch.includes(x)), 'patch-android.js: bez cleartext / jaukta satura / atkļūdošanas');
  const rd = fs.readFileSync(path.join(root, 'mobile', 'README.md'), 'utf8');
  ok(rd.includes('script-src` nekad neatslābināt') && rd.includes('fona atrašanās vietu'), 'mobile/README.md: kāpēc');
});

test('21.12 audits Nr. 5: radari nerādās, kamēr valsts nav zināma (robežas nav ielādētas); pēdējā zināmā valsts tuvumā — tās noteikumi', () => {
  const mk = () => {
    const store = {};
    const c = vm.createContext({ Math, JSON, Number, Object, Array, Promise, console,
      CZ_COUNTRY_DATA: require('../data/countries.js').CZ_COUNTRY_DATA, CZ_COUNTRY_NO_AUTOLOAD: true,
      localStorage: { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); } } });
    c.window = c; c.document = {};
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'country.js'), 'utf8').replace(/\nif \(typeof module[\s\S]*$/, '\n'), c);
    return { c, store, R: n => vm.runInContext(n, c) };
  };
  const borders = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'borders.json'), 'utf8'));
  const { R, store } = mk(), A = R('czEnforcementAllowed');
  // Pirms robežām (pirmā atvēršana, nav saglabātas valsts): Berlīnē un Rīgā — radari nerādās (agrāk Berlīnē — true)
  ok(!A('camera', 52.52, 13.40), 'Berlīne pirms robežām — radari nerādās');
  ok(!A('camera', 56.95, 24.11), 'Rīga pirms robežām, bez saglabātās valsts — vēl nerādās (dažas sekundes)');
  ok(!A('police', 56.95, 24.11), 'policija pirms robežām — kā līdz šim nerādās');
  // Robežas ielādētas → GPS punkts Rīgā nosaka valsti un to atceras ierīcē (tikai kods un vesels grāds)
  R('czCountryIndex')(borders);
  R('czCountryOnFix')(56.9512, 24.1133);
  ok(A('camera', 56.95, 24.11), 'Rīga ar robežām — radari');
  eq(store['cz.country.last'], JSON.stringify({ c: 'LV', lat: 57, lng: 24 }), 'ierīcē: valsts kods un vieta veselos grādos');
  // Nākamā atvēršana: robežas vēl nav, bet pēdējā valsts LV un esi tuvumā → radari uzreiz
  const n = mk(); n.store['cz.country.last'] = store['cz.country.last'];
  ok(n.R('czEnforcementAllowed')('camera', 56.95, 24.11), 'nākamā atvēršana Rīgā — radari uzreiz (pēdējā valsts LV)');
  ok(!n.R('czEnforcementAllowed')('camera', 52.52, 13.40), 'atvērts Berlīnē ar saglabātu LV (> 2° tālu) — nerādās, līdz robežas ielādētas');
  const d = mk(); d.store['cz.country.last'] = JSON.stringify({ c: 'DE', lat: 53, lng: 13 });
  ok(!d.R('czEnforcementAllowed')('camera', 52.52, 13.40), 'pēdējā valsts DE — nerādās');
  // Robežas ielādētas, punkts jūrā — kā līdz šim (radari, policija nē)
  d.R('czCountryIndex')(borders);
  ok(d.R('czEnforcementAllowed')('camera', 40, -40) && !d.R('czEnforcementAllowed')('police', 40, -40), 'okeāns ar robežām — kā līdz šim');
  ok(!d.R('czEnforcementAllowed')('camera', 52.52, 13.40), 'Berlīne ar robežām — nerādās');
});

test('21.12 audits Nr. 9: Nominatim — meklēšanas apgabals 0,1° režģī (~10 km), nevis tava vieta', async () => {
  const app = fs.readFileSync(path.join(__dirname, '..', 'app-gl.js'), 'utf8');
  const fn = app.match(/async function searchNominatim\([\s\S]*?\n}\n/)[0];
  const urls = [], keys = [];
  const c = vm.createContext({ Math, encodeURIComponent, state: { me: { lat: 56.95123, lng: 24.11456 } }, map: null, CZ_SERVICES: { nominatim: 'https://n.test' },
    czLang: () => 'lv', nominatimItem: x => x, fetchJson: async u => { urls.push(u); return []; },
    cachedJson: async (b, k, t, f) => { keys.push(k); return f(); } });
  vm.runInContext(fn, c);
  const S = vm.runInContext('searchNominatim', c);
  await S('Brīvības iela 1');
  const vb = new URL(urls[0]).searchParams.get('viewbox').split(',').map(Number);
  eq(JSON.stringify(vb), JSON.stringify([23.7, 57.25, 24.5, 56.75]), 'viewbox ap 57,0 / 24,1 (0,1° režģis): ' + vb.join(','));
  ok(new URL(urls[0]).searchParams.get('bounded') === '0', 'bounded=0 — rezultātus neierobežo (tikai priekšroka)');
  c.state.me = { lat: 56.98, lng: 24.13 }; await S('Brīvības iela 1');
  eq(urls[1], urls[0], '3 km tālāk — tas pats pieprasījums (vieta nav nolasāma)');
  c.state.me = null; c.map = { getCenter: () => ({ lat: -33.8678, lng: 151.2073 }) }; await S('George St');
  eq(new URL(urls[2]).searchParams.get('viewbox'), '150.80,-33.65,151.60,-34.15', 'bez GPS — kartes centrs, arī 0,1° režģī (Sidneja)');
});

test('21.12 audits Nr. 1: mūsu serverim — apgabals režģī (~1 km / radariem ~10 km), nevis precīzs GPS punkts', async () => {
  const grid = G('czGridBox'), B = G('reportBBox');
  const onGrid = (v, st) => Math.abs(v / st - Math.round(v / st)) < 1e-6;
  // Režģis uz āru: aptver sākotnējo, malas — 0,01° daudzkārtņi
  const g = grid([56.95123, 24.11456, 56.95623, 24.12156]);
  ok(g[0] <= 56.95123 && g[1] <= 24.11456 && g[2] >= 56.95623 && g[3] >= 24.12156 && g.every(v => onGrid(v, 0.01)), 'czGridBox — uz āru, 0,01°: ' + g.join(','));
  eq(JSON.stringify(grid([-33.861, -74.009, -33.85, -73.99])), JSON.stringify([-33.87, -74.01, -33.85, -73.99]), 'negatīvas koordinātas; jau režģī — nemaina');
  eq(grid([89.999, 0, 90, 1])[2], 90, 'pie pola ≤ 90');
  // Ziņojumi: karte seko braucējam (centrs = GPS) → serveris saņem tikai režģa malas; tas pats rezultāts ±0,5 km kustībā
  const me = [56.95123, 24.11456], view = (la, lo) => ({ s: la - 0.004, w: lo - 0.007, n: la + 0.004, e: lo + 0.007 });
  const [a] = B(view(...me)), [b] = B(view(me[0] + 0.0003, me[1] + 0.0004));
  ok([a.min_lat, a.min_lng, a.max_lat, a.max_lng].every(v => onGrid(v, 0.01)), 'report_list malas — režģī: ' + JSON.stringify(a));
  ok(Math.abs((a.min_lat + a.max_lat) / 2 - me[0]) > 0.0005 || Math.abs((a.min_lng + a.max_lng) / 2 - me[1]) > 0.0005, 'centrs nav precīzais GPS punkts');
  eq(JSON.stringify(a), JSON.stringify(b), '30 m tālāk — tas pats pieprasījums (vieta nav nolasāma)');
  const [far] = B({ s: 50, w: 10, n: 65, e: 40 });
  ok(far.max_lat - far.min_lat < 3 && far.max_lng - far.min_lng < 8, 'tālu attālinot — joprojām < 3° × 8° (report_list robeža)');
  const fj = B({ s: -18, w: 179.8, n: -17.6, e: 180.3 });
  ok(fj.length === 2 && fj[0].max_lng === 180 && fj[1].min_lng === -180, 'Fidži — joprojām divi apgabali');
  // Radari: centrs 0,1° režģī
  const app = fs.readFileSync(path.join(__dirname, '..', 'app-gl.js'), 'utf8');
  const fn = app.match(/async function radarListAround\([\s\S]*?\n}\n/)[0];
  const calls = [], rctx = vm.createContext({ Math, Promise, String, czBboxSplit: G('czBboxSplit'), radarShared: {}, radarRpc: async (n, a) => { calls.push(a); return []; } });
  vm.runInContext(fn, rctx);
  await vm.runInContext('radarListAround', rctx)(56.95123, 24.11456);
  const r = calls[0];
  ok(Math.abs((r.min_lat + r.max_lat) / 2 - 57.0) < 1e-6 && Math.abs((r.min_lng + r.max_lng) / 2 - 24.1) < 1e-6 && r.max_lat - r.min_lat < 3, 'radar_list_area — centrs 57,0 / 24,1 (0,1°): ' + JSON.stringify(r));
  // Sastrēgumi: kartes apgabals un maršruta apgabals — režģī, < 0,6° (traffic_now robeža)
  const tr = fs.readFileSync(path.join(__dirname, '..', 'traffic-gl.js'), 'utf8');
  ok(tr.includes("if (typeof czGridBox === 'function') fbox = czGridBox(fbox);") && tr.includes('box[0] - pad + 0.57)'), 'sastrēgumu karte — režģī, ≤ 0,57° + režģis');
  const tf = tr.match(/async function trafficForRoutes\([\s\S]*?\n}\n/)[0], boxes = [];
  const tctx = vm.createContext({ Math, czGridBox: grid, trafficCfg: {}, trFetch: async bx => { boxes.push(bx); return new Map(); } });
  vm.runInContext(tf, tctx);
  await vm.runInContext('trafficForRoutes', tctx)([{ coords: [[24.11456, 56.95123], [24.5123, 57.3456]] }]);
  ok(boxes[0].every(v => onGrid(v, 0.01)) && boxes[0][0] <= 56.95123 - 0.002 && boxes[0][2] - boxes[0][0] < 0.6, 'maršruta apgabals — režģī (sākums = tava vieta): ' + boxes[0].join(','));
  await vm.runInContext('trafficForRoutes', tctx)([{ coords: [[24.0, 56.0], [24.0, 56.57]] }]);
  eq(boxes.length, 1, 'maršruts > 0,56° — nepieprasa (citādi serveris atteiktu)');
});

test('21.12 audits Nr. 16: antimeridiāns — Braucieni (ride_requests_open) un B3 (sign_check_list) divos apgabalos', async () => {
  const L = G('czLngBounds');
  const lb = L([179.9, -179.95, 179.95]);
  ok(Math.abs(lb[0] - 179.9) < 1e-9 && Math.abs(lb[1] - 180.05) < 1e-9, 'maršruts pāri 180° — īsais loks (ne visa pasaule): ' + lb.join(','));
  eq(JSON.stringify(L([24.1, 24.5, 23.9])), JSON.stringify([23.9, 24.5]), 'parasts — min / max');
  ok(Math.abs(L([-179.9, 179.9])[1] - L([-179.9, 179.9])[0] - 0.2) < 1e-9, 'otrā virzienā arī 0,2°');
  // Braucieni: SupabaseRideStore.openRequests sadala apgabalu un apvieno (bez dublikātiem)
  const calls = [], fake = { _openRequests: async (box) => { calls.push(box); return box.w < 0 ? [{ id: 'b' }, { id: 'a' }] : [{ id: 'a' }]; } };
  const open = G('SupabaseRideStore').prototype.openRequests;
  const rows = await open.call(fake, { s: -18.1, n: -17.9, w: 179.9, e: 180.07 }, 'share');
  eq(calls.length, 2, 'Fidži — divi pieprasījumi');
  ok(calls.every(b => b.w <= b.e && b.w >= -180 && b.e <= 180), 'katrs w ≤ e, ±180: ' + JSON.stringify(calls));
  eq(rows.map(r => r.id).sort().join(), 'a,b', 'rezultāti kopā bez dublikātiem');
  calls.length = 0; await open.call(fake, { s: 56.9, n: 57, w: 24, e: 24.2 }, 'share');
  eq(JSON.stringify(calls), JSON.stringify([{ s: 56.9, w: 24, n: 57, e: 24.2 }]), 'Rīga — viens pieprasījums kā agrāk');
  // B3: scLoadList — kartes apgabals 179,9…180,1 (MapLibre) → divi sign_check_list pieprasījumi
  const sc = fs.readFileSync(path.join(__dirname, '..', 'sign-check.js'), 'utf8');
  const fn = sc.match(/async function scLoadList\(\) \{[\s\S]*?\n\}\n/)[0];
  const got = [];
  const c = vm.createContext({ Math, JSON, Promise, czBboxSplit: G('czBboxSplit'), scState: { off: false, status: new Map(), listKey: '' }, scApply() {},
    map: { getZoom: () => 15, getBounds: () => ({ getSouth: () => -18.05, getNorth: () => -17.95, getWest: () => 179.95, getEast: () => 180.05 }) },
    reportsApi: { signCheckList: async b => { got.push(b); return [{ sign_key: 'k' + got.length, status: 'hidden' }]; } }, czIsPreview: () => false });
  vm.runInContext(fn, c);
  await vm.runInContext('scLoadList', c)();
  eq(got.length, 2, 'B3: divi apgabali');
  ok(got.every(b => b.min_lng <= b.max_lng && b.max_lng - b.min_lng <= 2 && b.max_lng <= 180 && b.min_lng >= -180), 'B3: katrs derīgs servera robežām: ' + JSON.stringify(got));
  eq(c.scState.status.size, 2, 'B3: abu apgabalu statusi kopā');
});

test('21.12 audits Nr. 17: atgādinājuma paziņojums un kalendārs lietotāja valodā (ārpus lapas — czT)', () => {
  const pg = fs.readFileSync(path.join(__dirname, '..', 'park-gl.js'), 'utf8');
  const pick = re => pg.match(re)[0];
  const src = [pick(/const parkTr = [^\n]*\n/), pick(/function parkReminderText\(car\) \{[\s\S]*?\n\}\n/), pick(/function parkFire\(car\) \{[\s\S]*?\n\}\n/), pick(/function parkCalendar\(p\) \{[\s\S]*?\n\}\n/)].join('');
  const notes = [], ics = [];
  const c = vm.createContext({ Date, Math, setTimeout() {}, URL: { createObjectURL: () => 'blob:x', revokeObjectURL() {} }, Blob: function () {},
    document: { createElement: () => ({ click() {}, remove() {} }), body: { appendChild() {} } }, navigator: {},
    window: { Notification: true }, Notification: Object.assign(function (t, o) { notes.push([t, o.body]); }, { permission: 'granted' }),
    parkStore() {}, parkToast() {}, parkUpdateCarChip() {}, parkShowCar() {}, parkRender() {}, pkWhen: () => '07:15', parkIcs: o => { ics.push([o.title, o.text]); return ''; },
    czT: s => ({ 'Ceļa Zīmes — mašīna': 'Ceļa Zīmes — car', 'No 07:15 mašīnu te atstāt nedrīkst. Pārliec to!': "From 07:15 the car can't be left here. Move it!",
      'Pārliec mašīnu': 'Move the car', 'No 07:15 te stāvēt aizliegts.': 'Parking here is prohibited from 07:15.' })[s] || s });
  vm.runInContext(src, c);
  vm.runInContext('parkFire', c)({ until: Date.now() + 3600e3 });
  eq(JSON.stringify(notes), JSON.stringify([['Ceļa Zīmes — car', "From 07:15 the car can't be left here. Move it!"]]), 'paziņojums angliski');
  vm.runInContext('parkCalendar', c)({ lat: 56.95, lng: 24.1, verdict: { remindAt: new Date(Date.now() + 3600e3), until: new Date(Date.now() + 7200e3) } });
  eq(JSON.stringify(ics), JSON.stringify([['Move the car', 'Parking here is prohibited from 07:15. Ceļa Zīmes']]), 'kalendārs angliski');
  // Vārdnīcās ir šie teksti (EN / RU)
  for (const f of ['i18n-en.js', 'i18n-ru.js']) { const d = fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
    for (const k of ['"Ceļa Zīmes — mašīna"', '"No {*} mašīnu te atstāt nedrīkst. Pārliec to!"', '"Laiks pārlikt mašīnu."', '"Pārliec mašīnu"', '"No {*} te stāvēt aizliegts."']) ok(d.includes(k + ':'), f + ': ' + k); }
});

testLate('21.12 audits Nr. 32: bezsaistē — otras tēmas stils no ierīces, fona saglabāšana, godīgs paziņojums', async () => {
  const B = require('../basemap-gl.js'), f0 = global.fetch, c0 = global.caches, e0 = console.error, n0 = Object.getOwnPropertyDescriptor(global, 'navigator');
  const setNav = v => Object.defineProperty(global, 'navigator', { value: v, configurable: true, writable: true });
  console.error = () => {};
  const style = name => ({ version: 8, name, sprite: 'https://tiles.openfreemap.org/sprites/ofm_f384/ofm', glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
    sources: { openmaptiles: { type: 'vector', url: 'https://tiles.openfreemap.org/planet' } },
    layers: [{ id: 'l1', type: 'symbol', source: 'openmaptiles', layout: { 'text-font': ['Noto Sans Regular'], 'text-field': '{name}' } },
      { id: 'l2', type: 'symbol', source: 'openmaptiles', layout: { 'text-font': ['Noto Sans Bold', 'Noto Sans Regular'] } }] });
  const store = new Map();
  const cacheApi = { open: async n => ({ match: async u => (n === 'cz-tiles-v1' && store.has(u) ? { ok: true, json: async () => store.get(u) } : undefined) }) };
  try {
    // 1) Izvēlētā (tumšā) nav pieejama, gaišā ir ierīcē → gaišā vektoru karte, nevis klasiskā (tumšs ekrāns)
    global.fetch = async () => { throw new TypeError('Failed to fetch'); };
    global.caches = cacheApi;
    store.set(B.BASEMAP_STYLES.light.url, style('positron'));
    let r = await B.loadBasemapStyle('dark');
    ok(r.vector === true && r.theme === 'light' && r.alt === true && r.style.name === 'positron', 'tumšās nav → saglabātā gaišā: ' + JSON.stringify([r.theme, r.vector]));
    // 2) Otras tēmas arī nav → klasiskā (kā līdz šim); bez tīkla gaidīšanas (tikai ierīces kešs)
    store.clear();
    r = await B.loadBasemapStyle('dark');
    ok(r.vector === false && r.style === B.CLASSIC_STYLE, 'nav nevienas → klasiskā');
    // Tīkls „karājas”: otrā tēma netiek gaidīta no tīkla (tikai Cache API)
    let calls = 0; global.fetch = (u, o) => { calls++; return new Promise((_, rej) => { if (o && o.signal) o.signal.addEventListener('abort', () => rej(new Error('abort'))); }); };
    const t0 = Date.now(); r = await B.loadBasemapStyle('light', 60);
    ok(r.vector === false && calls === 1 && Date.now() - t0 < 1000, 'karājas → 1 tīkla pieprasījums, tad uzreiz klasiskā');
    delete global.caches;
    r = await B.loadBasemapStyle('light', 60);
    ok(r.vector === false, 'bez Cache API (Android) → klasiskā, bez kļūdas');
    // 3) Fona saglabāšana: otras tēmas stils, ikonas (@2x pēc ekrāna), burti — tās pašas adreses, ko pieprasa MapLibre
    const got = [];
    global.fetch = async u => { got.push(u); return { ok: true, json: async () => style('positron') }; };
    setNav({ onLine: true });
    B.CZ_BASEMAP_WARM.done.clear();
    const w = await B.basemapWarm('dark');
    ok(got[0] === B.BASEMAP_STYLES.light.url, 'vispirms gaišais stils');
    ok(got.includes('https://tiles.openfreemap.org/sprites/ofm_f384/ofm.json') && got.includes('https://tiles.openfreemap.org/sprites/ofm_f384/ofm.png'), 'ikonas');
    ok(got.includes('https://tiles.openfreemap.org/fonts/Noto Sans Regular/0-255.pbf') && got.includes('https://tiles.openfreemap.org/fonts/Noto Sans Bold,Noto Sans Regular/256-511.pbf'), 'burti (ar komatu, kā MapLibre; ā č ē…)');
    ok(!got.some(u => u.includes('/planet')), 'flīzes neielādē (kopīgas abām tēmām)');
    eq(w.length, got.length, 'visas veiksmīgās');
    got.length = 0; await B.basemapWarm('dark'); eq(got.length, 0, 'vienreiz sesijā');
    B.CZ_BASEMAP_WARM.done.clear(); setNav({ onLine: false }); await B.basemapWarm('light'); eq(got.length, 0, 'bez interneta — neko');
    setNav({ onLine: true }); global.fetch = async () => { throw new Error('x'); };
    B.CZ_BASEMAP_WARM.done.clear(); await B.basemapWarm('light'); ok(!B.CZ_BASEMAP_WARM.done.has('dark'), 'neizdevās → nākamreiz mēģinās vēlreiz');
    eq((await B.basemapWarm('classic')).length, 0, 'klasiskajai — nav otras tēmas');
  } finally { global.fetch = f0; if (c0) global.caches = c0; else delete global.caches; console.error = e0; Object.defineProperty(global, 'navigator', n0 || { value: undefined, configurable: true, writable: true }); }
  // 4) Paziņojums: flīžu nav → godīgi; flīze ielādējās vai internets atpakaļ → kā līdz šim
  const P = require('../pwa.js');
  const el = { hidden: true, textContent: '', style: {}, classList: { add() {}, remove() {} }, setAttribute() {}, getBoundingClientRect: () => ({ bottom: 0, height: 0 }) };
  const w = { navigator: { onLine: false }, document: { createElement: () => el, body: { appendChild() {} }, getElementById: () => null } };
  P.CZ_PWA.el = null; P.CZ_PWA.mapEmpty = false;
  P.czPwaBanner(w, 'offline'); ok(el.textContent.includes('saglabāto karti'), 'sākumā — saglabātā karte');
  P.czPwaMapEmpty(w, true); ok(el.textContent.includes('karte šai vietai nav saglabāta') && !el.hidden, 'nav nevienas flīzes → godīgi');
  P.czPwaMapEmpty(w, false); ok(el.textContent.includes('saglabāto karti'), 'flīze ielādējās → saglabātā karte');
  P.czPwaMapEmpty(w, true); w.navigator.onLine = true; P.czPwaBanner(w, 'online'); eq(P.CZ_PWA.mapEmpty, false, 'internets atpakaļ → atiestatīts');
  ok(el.textContent.includes('Internets atkal ir'), 'internets atkal ir');
  clearTimeout(P.CZ_PWA.hideTimer);
  const app = czAppSrc();
  ok(app.includes('czMapTilesWatch(map);') && app.split('basemapWarmLater(bm);').length === 3, 'app-gl.js: flīžu skaitītājs; fona saglabāšana startā un mainot stilu');
  // Flīžu skaitītājs (basemap-gl.js) ar viltus karti: notikumi → paziņojums tikai bezsaistē un tikai, ja nav nevienas flīzes
  const hs = {}, fake = { on: (ev, f) => { (hs[ev] = hs[ev] || []).push(f); }, getStyle: () => ({ sources: { openmaptiles: { type: 'vector' }, signs: { type: 'geojson' } } }), isStyleLoaded: () => false };
  const calls = []; global.czPwaMapEmpty = (w, e) => calls.push(e); global.window = {}; setNav({ onLine: false });
  try {
    B.czMapTilesWatch(fake); hs['style.load'][0]();
    hs.data[0]({ sourceId: 'signs', tile: { state: 'loaded' } }); hs.idle[0]();
    eq(calls.join(), 'true', 'tikai mūsu slāņa flīze (ne pamatkarte) → „nav saglabāta”');
    hs.data[0]({ sourceId: 'openmaptiles', tile: { state: 'errored' } }); hs.data[0]({ sourceId: 'openmaptiles', tile: { state: 'loaded' } }); hs.idle[0]();
    eq(calls.join(), 'true,false,false', 'pamatkartes flīze ielādējās → saglabātā karte');
    setNav({ onLine: true }); hs['style.load'][0](); hs.idle[0]();
    eq(calls.length, 3, 'ar internetu — nekas');
  } finally { delete global.czPwaMapEmpty; delete global.window; Object.defineProperty(global, 'navigator', n0 || { value: undefined, configurable: true, writable: true }); }
  const en = fs.readFileSync(path.join(__dirname, '..', 'i18n-en.js'), 'utf8'), ru = fs.readFileSync(path.join(__dirname, '..', 'i18n-ru.js'), 'utf8');
  ok(en.includes('"Nav interneta — karte šai vietai nav saglabāta. Redzama tikai tava atrašanās vieta."') && ru.includes('"Nav interneta — karte šai vietai nav saglabāta. Redzama tikai tava atrašanās vieta."'), 'EN/RU');
});

test('21.12 audits Nr. 2: veikals sūta vietu tikai ar kontu un tikai atverot veikalu (politika — „Bez konta šī vieta netiek sūtīta”)', async () => {
  const vm = require('vm');
  const src = fs.readFileSync(path.join(__dirname, '..', 'shop.js'), 'utf8').replace(/if \(typeof module[\s\S]*$/m, '');
  const run = async (session, fn) => {
    const calls = [], store = {};
    const ctx = {
      calls, console: { warn() {} }, Date, Math, JSON, Promise, isFinite, Intl, setTimeout() { return 0; }, clearTimeout() {}, setInterval() { return 0; }, clearInterval() {},
      localStorage: { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } },
      state: { me: { lat: 56.95123, lng: 24.11456 } },
      czAuthGet: () => ({ hasSession: () => session, userId: session ? 'u1' : null }),
      reportsApi: { shopGet: async (tz, loc) => { calls.push(loc || null); return { day: '2026-12-21', now: new Date().toISOString(), next_at: new Date(Date.now() + 3600e3).toISOString(), items: [] }; } },
      document: { getElementById: () => null, addEventListener() {} }, $: () => null,
    };
    vm.createContext(ctx);
    vm.runInContext(src, ctx);
    await vm.runInContext('(' + fn + ')()', ctx);
    return calls;
  };
  // Bez konta — nekad vietas (arī atverot veikalu)
  eq(JSON.stringify(await run(false, 'async () => { await shopLoad(); await shopLoad({ open: true }); }')), '[null,null]', 'bez konta: shop_get bez vietas');
  // Ar kontu: startā / pusnaktī / atgriežoties — bez vietas; atverot veikalu — aptuvena vieta (~1 km)
  eq(JSON.stringify(await run(true, 'async () => { await shopLoad(); await shopLoad({ open: true }); }')), '[null,{"lat":56.95,"lng":24.11}]', 'ar kontu: vieta tikai atverot veikalu');
  // Ar kontu: fonā ielāde bez vietas vēl notiek, lietotājs atver veikalu — pēc tam vēlreiz ar vietu
  eq(JSON.stringify(await run(true, 'async () => { const a = shopLoad(); const b = shopLoad({ open: true }); await a; await b; }')), '[null,{"lat":56.95,"lng":24.11}]', 'ar kontu: atvēršana fona ielādes laikā — vēlreiz ar vietu');
  // Bez konta tas pats gadījums — otrs pieprasījums netiek sūtīts
  eq(JSON.stringify(await run(false, 'async () => { const a = shopLoad(); const b = shopLoad({ open: true }); await a; await b; }')), '[null]', 'bez konta: atvēršana fona ielādes laikā — bez otra pieprasījuma');
  // Automātiskās ielādes (starts, pusnakts, visibilitychange, konta maiņa) — bez { open }
  const sh = fs.readFileSync(path.join(__dirname, '..', 'shop.js'), 'utf8');
  ok(sh.includes('const start = () => { shopLoad().then(() => shopStreak()); };') && sh.includes("shop.dayTimer = setTimeout(() => { shopLoad().then(") && sh.includes("if (Date.parse(shop.data.next_at) <= shopNow()) shopLoad().then("), 'starts, pusnakts, atgriešanās — bez vietas');
  ok(sh.includes("shopLoad({ open: true }).then(() => { if (!$('garageSheet').hidden) shopApplyView(); });"), 'Garāžas atvēršana — ar vietu (ja ir konts)');
  // Īpašnieka lēmums A (22.12): bez konta maiņa pēc UTC — taimeris rāda maiņas brīdi telefona laikā
  const tz0 = process.env.TZ; process.env.TZ = 'Europe/Riga';
  try {
    const L = vm.runInNewContext(sh.replace(/if \(typeof module[\s\S]*$/m, '') + ';shopLocalTime', { Intl, Date, Number, localStorage: { getItem: () => null } });
    eq(L(Date.parse('2026-12-22T00:00:00Z')), '02:00', 'UTC pusnakts Rīgā ziemā — 02:00');
    eq(L(Date.parse('2026-12-21T22:00:00Z')), '00:00', 'Rīgas pusnakts — 00:00 (tad teksts kā agrāk)');
  } finally { if (tz0 === undefined) delete process.env.TZ; else process.env.TZ = tz0; }
  ok(sh.includes("at && at !== '00:00' ? `Jauns piedāvājums ${at} (pēc ${shopClock(ms)})` : `Jauns piedāvājums pēc ${shopClock(ms)}`"), 'taimeris: „Jauns piedāvājums 02:00 (pēc …)”, telefona pusnaktī — kā agrāk');
  ok(fs.readFileSync(path.join(__dirname, '..', 'i18n-en.js'), 'utf8').includes('"Jauns piedāvājums {*} (pēc {*})": "New offer at {*} (in {*})"'), 'EN tulkojums');
});

test('21.12 audits Nr. 24: Braucieni — 18+ apstiprinājums pirms konta un datiem', async () => {
  const ui = fs.readFileSync(path.join(__dirname, '..', 'rides-ui.js'), 'utf8');
  const fn = name => { const i = ui.indexOf((name.startsWith('async ') ? '' : 'function ') + name + '('); ok(i >= 0, name); return ui.slice(i, ui.indexOf('\n}\n', i) + 2); };
  const mem = {}, ls = { getItem: k => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); } };
  let made = 0;
  const rides = { ready: true, store: { hasAccount: () => made > 0, ensureAccount: async () => { made++; } } };
  const env = new Function('rides', 'localStorage', 'ridesRender', 'ridesRefresh', 'ridesSignedOut',
    "const RIDES_ADULT_KEY = 'cz.rides.adult';\n" + fn('ridesAdultOk') + fn('ridesAdultSave') + fn('async function ridesEnsureAccount').replace(/^async function /, 'async function ')
    + '\nreturn { ridesAdultOk, ridesAdultSave, ridesEnsureAccount };');
  const E = env(rides, ls, () => {}, async () => {}, () => false);
  eq(E.ridesAdultOk(), false, 'sākumā — nav apstiprināts');
  await E.ridesEnsureAccount();
  eq(made, 0, 'bez 18+ konts netiek veidots');
  E.ridesAdultSave();
  eq(mem['cz.rides.adult'], '1', 'apstiprinājums saglabāts ierīcē');
  await E.ridesEnsureAccount();
  eq(made, 1, 'pēc 18+ — konts kā parasti');
  const E2 = env({ store: rides.store }, ls, () => {}, async () => {}, () => false);
  eq(E2.ridesAdultOk(), true, 'nākamreiz (jauna sesija) vairs nejautā');
  const broken = { getItem: () => { throw new Error('private'); }, setItem: () => { throw new Error('private'); } }, r3 = { store: rides.store };
  const E3 = env(r3, broken, () => {}, async () => {}, () => false);
  eq(E3.ridesAdultOk(), false, 'privātais režīms: nav apstiprināts'); E3.ridesAdultSave(); eq(E3.ridesAdultOk(), true, 'privātais režīms: šai sesijai derīgs');
  const open = fn('ridesOpen'), render = fn('ridesRender');
  ok(open.indexOf('if (!ridesAdultOk()) return;') > 0 && open.indexOf('if (!ridesAdultOk()) return;') < open.indexOf('ridesEnsureAccount()'), 'ridesOpen: pirms konta/datiem — 18+');
  ok(render.indexOf('ridesAdultView()') > 0 && render.indexOf('ridesAdultView()') < render.indexOf('ridesAccountView()') && render.indexOf('ridesAdultView()') < render.indexOf('ridesProfileForm()'), 'ridesRender: rūtiņa pirms konta un profila');
  const view = fn('ridesAdultView');
  ok(view.includes("type: 'checkbox'") && view.includes('disabled: true') && view.includes('go.disabled = !box.checked') && view.includes("href: 'terms.html'"), 'rūtiņa; „Turpināt” tikai ar atzīmi; saite uz noteikumiem');
  const en = fs.readFileSync(path.join(__dirname, '..', 'i18n-en.js'), 'utf8'), ru = fs.readFileSync(path.join(__dirname, '..', 'i18n-ru.js'), 'utf8');
  for (const k of ['Kopbraucieni un maksājumi — no 18 gadiem', 'Man ir vismaz 18 gadu', 'Turpināt']) ok(en.includes('"' + k + '"') && ru.includes('"' + k + '"'), 'EN/RU: ' + k);
  const e2e = fs.readFileSync(path.join(__dirname, 'e2e', 'rides-flow.js'), 'utf8');
  ok(e2e.includes("'#rAdult'") && e2e.includes('konts izveidots pirms 18+ apstiprinājuma'), 'e2e: 18+ solis abiem cilvēkiem');
});

test('22.12: licences forma — ierakstītais saglabājas, kad saraksts pārzīmējas (fona atjaunošana)', () => {
  const ui = fs.readFileSync(path.join(__dirname, '..', 'rides-ui.js'), 'utf8');
  const i = ui.indexOf('function ridesLicenceCard('), fn = ui.slice(i, ui.indexOf('\n}\n', i));
  ok(fn.includes('rides.licDraft || (rides.licDraft = {') && fn.includes("i.addEventListener('input', () => { d[key] = i.value; })") && fn.includes("i.value = d[key] || ''"), 'lauki no rides.licDraft, ievade to atjauno');
  eq(fn.split('rides.licDraft = null').length - 1, 2, 'melnraksts notīrīts pēc iesniegšanas un „Atcelt”');
  const e2e = fs.readFileSync(path.join(__dirname, 'e2e', 'rides-flow.js'), 'utf8');
  ok(e2e.includes('pārzīmējot licences forma zaudēja ierakstīto'), 'e2e: pārzīmē formu starp laukiem');
});

test('21.12 audits Nr. 19: ride-pay atgriešanās adrese — pēc URL daļām (nevis startsWith)', () => {
  const ts = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'functions', 'ride-pay', 'index.ts'), 'utf8');
  const apps = ts.match(/const APP_URLS = [^\n]*/)[0].replace(/;\s*\/\/.*$/, ';');
  const m = ts.match(/\/\/ <return-url>[^\n]*\n([\s\S]*?)\/\/ <\/return-url>/);
  const strip = require('module').stripTypeScriptTypes;
  const warn = process.emitWarning; process.emitWarning = () => {};
  let js; try { js = strip(apps + '\n' + m[1].replace(/^\/\/[^\n]*\n/gm, '')); } finally { process.emitWarning = warn; }
  const ok2 = new Function(js + '\nreturn returnUrlOk;')();
  for (const u of ['https://growlab.cc/?ride=1', 'https://www.growlab.cc/', 'https://ricardsl7.github.io/cela-zimes-preview/index.html#x', 'http://localhost:8080/', 'http://127.0.0.1:5500/a'])
    ok(ok2(u), 'atļauts: ' + u);
  for (const u of ['http://localhost:@evil.example/x', 'https://growlab.cc@evil.example/', 'https://growlab.cc.evil.example/', 'https://evil.example/https://growlab.cc/',
    'https://ricardsl7.github.io/other/', 'http://growlab.cc/', 'javascript:alert(1)', 'https://user:pw@growlab.cc/', '//growlab.cc/', ''])
    ok(!ok2(u), 'aizliegts: ' + u);
  ok(ts.includes('const retOk = returnUrlOk(ret);') && !ts.includes('ret.startsWith('), 'ride-pay lieto returnUrlOk');
});

test('21.12 audits Nr. 29: kļūdu žurnāla tīrītājs aizvieto UUID (lietotnē un serverī — vienādi)', () => {
  const E = require('../errlog.js');
  eq(E.czErrScrub('ride 5b620000-0000-4000-8000-0000000000a1 nav; offer 5B62ABCD-1234-4ABC-9DEF-ABCDEF012345 atcelts', 300), 'ride … nav; offer … atcelts', 'UUID mazie/lielie burti');
  eq(E.czErrScrub('id=x 12345678-1234-1234-1234-123456789012 beigas', 300), 'id=x … beigas', 'UUID ar cipariem — pilnībā, ne pa daļām');
  eq(E.czErrScrub('a@b.lv 56.95123 rinda 42', 300), '… … rinda 42', 'pārējais kā līdz šim');
  const sql = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'client-errors-3-uuid.sql'), 'utf8');
  ok(sql.includes("'[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}', '…', 'g')") && fs.readFileSync(path.join(__dirname, '..', 'errlog.js'), 'utf8').includes('/[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}/g'), 'tā pati izteiksme serverī (Nr. 63) un lietotnē');
});

test('21.12 audits Nr. 7 (lēmums A): automātiskā atmaksa — tikai pirms izbraukšanas laika vai šoferis; noteikumu 6. punkts LV/EN/RU', () => {
  const root = path.join(__dirname, '..'), rd = f => fs.readFileSync(path.join(root, f), 'utf8');
  const fn = rd('supabase/functions/ride-pay/index.ts');
  const i = fn.indexOf("if (!cancelledBefore) throw new Fail('Automātiski atmaksā tikai braucienu, kas atcelts pirms iekāpšanas.', 403);");
  const j = fn.indexOf('const okAuto = await autoRefundOk(oid);', i);
  ok(i > 0 && j > i && j < fn.indexOf("reason = 'cancelled_before_pickup';", i + 10)
    && fn.includes("if (okAuto === null) throw new Fail('Neizdevās pārbaudīt atmaksu — mēģini vēlreiz.', 502);") && fn.includes('if (!okAuto) throw new Fail(\'Brauciens atcelts pēc norunātā izbraukšanas laika'), 'ride-pay auto: pēc atcelšanas pārbaudes — ride_auto_refund_ok; nevar pārbaudīt → 502 (mēģinās vēlreiz), nepienākas → 403');
  const ar = fn.slice(fn.indexOf('async function autoRefundOk('), fn.indexOf('// Statusa pieraksts (rpc/ride_payment_mark'));
  ok(ar.includes("sdb('rpc/ride_auto_refund_ok'") && ar.includes('=== true') && ar.includes('return null;'), 'servera funkcija (service_role); kļūda vai nav funkcijas → neatmaksā automātiski');
  const ui = rd('rides-ui.js');
  ok(ui.includes("if (e.status === 403) return ridesToast(String(e.message || '').includes('izbraukšanas laika') ? RIDES_NO_AUTO_REFUND : 'Šim braucienam automātiskas atmaksas nav.', true);"), 'lietotne: 403 → paziņojums „automātiskas atmaksas nav” (nevis „mēģinās vēlreiz”); 502 → mēģinās vēlreiz');
  const lf = ui.slice(ui.indexOf('function ridesLateCancelNoRefund('), ui.indexOf('const RIDES_NO_AUTO_REFUND'));
  const late = new Function('rides', lf + '\nreturn ridesLateCancelNoRefund;')({ pay: { o1: { paid: true }, o2: { paid: true, refunded: true } } });
  const dep = '2026-12-22T10:00:00Z', T = Date.parse(dep);
  ok(late({ depart_at: dep }, { id: 'o1', price_cents: 500 }, T + 60e3), 'pēc izbraukšanas laika, samaksāts → brīdinājums');
  ok(!late({ depart_at: dep }, { id: 'o1', price_cents: 500 }, T - 60e3), 'pirms izbraukšanas → nav');
  ok(!late({ depart_at: dep }, { id: 'o3', price_cents: 500 }, T + 60e3) && !late({ depart_at: dep }, { id: 'o2', price_cents: 500 }, T + 60e3) && !late({ depart_at: dep }, null, T + 60e3), 'nesamaksāts / atmaksāts / nav šofera → nav');
  // Noteikumi: apstiprinātais teksts vārdu pa vārdam (LV), tulkojumi, vecais teikums nekur
  // Šoferim „Mani braucieni” — „Atmaksāt” atceltam, samaksātam, neatmaksātam (agrāk poga bija tikai aktīvajā sarakstā)
  const R = require(path.join(root, 'rides.js')), now = Date.parse('2026-12-22T12:00:00Z');
  const h = { role: 'driver', status: 'cancelled', offer_id: 'o1', price_cents: 800, trip: 'arrived', depart_at: '2026-12-22T10:00:00Z', pay_status: 'paid' };
  ok(R.rideCanDriverRefund(h, null, now), 'šoferis, atcelts, samaksāts → „Atmaksāt”');
  ok(!R.rideCanDriverRefund({ ...h, role: 'passenger' }, null, now) && !R.rideCanDriverRefund({ ...h, status: 'done' }, null, now) && !R.rideCanDriverRefund({ ...h, pay_status: 'refunded' }, null, now)
    && !R.rideCanDriverRefund({ ...h, pay_status: null }, null, now) && !R.rideCanDriverRefund({ ...h, trip: 'onboard' }, null, now)
    && !R.rideCanDriverRefund({ ...h, depart_at: '2026-10-01T10:00:00Z' }, null, now) && !R.rideCanDriverRefund(h, { paid: true, refunded: true, refund_state: 'full' }, now), 'pasažieris / pabeigts / atmaksāts / nesamaksāts / iekāpis / > 60 d. → nav');
  ok(ui.includes('if (inHistory && ridesPayOn() && rideCanDriverRefund(h, live)) {') && ui.includes('ridesRefundBtn({ id, price_cents: h.price_cents }, live || { paid: true, amount: h.price_cents, refund_cents: h.refund_cents || 0 })'), 'kopsavilkumā vēsturē — tā pati poga ridesRefundBtn');
  // Veci faili, kuru funkcijas pārraksta Nr. 65, atkārtoti pēc tā atsakās (citādi atceltu noteikumu)
  for (const f of ['rides-4-expire.sql', 'rides-15-trip.sql']) ok(rd('supabase/' + f).includes('cz_migrations where seq > 64)'), f + ': atsakās pēc Nr. 65');
  const LV = 'Ja ar karti samaksāts brauciens tiek atcelts pirms norunātā izbraukšanas laika vai to atceļ šoferis, nauda pasažierim tiek atmaksāta automātiski pilnā apmērā. Ja brauciens atcelts pēc norunātā izbraukšanas laika vai šoferis lietotnē neapstiprināja iekāpšanu, automātiskas atmaksas nav: atmaksu var veikt šoferis (poga „Atmaksāt”) vai lietotnes sniedzējs pēc pasažiera ziņojuma, izvērtējot abu pušu sniegto informāciju.';
  const t6 = h => h.slice(h.indexOf('<h2>6.'), h.indexOf('<h2>7.'));
  ok(t6(rd('terms.html')).includes(LV) && !rd('terms.html').includes('(to atceļ jebkura puse vai lietotne)'), 'terms.html 6. punkts — apstiprinātais teksts');
  ok(t6(rd('terms-en.html')).includes('cancelled before the agreed departure time, or is cancelled by the driver') && t6(rd('terms-en.html')).includes('there is no automatic refund') && !rd('terms-en.html').includes('(by either party or by the app)'), 'terms-en.html 6. punkts');
  ok(t6(rd('terms-ru.html')).includes('до согласованного времени отправления или её отменяет водитель') && t6(rd('terms-ru.html')).includes('автоматического возврата нет') && !rd('terms-ru.html').includes('(её отменяет любая сторона или приложение)'), 'terms-ru.html 6. punkts');
  const A = require(path.join(root, 'auth.js'));
  const c = A.CZ_POLICY_CHANGES.find(x => x.doc === 'terms' && x.v === '2026-12-22');
  ok(c && c.consent === false && c.material === true && A.CZ_TERMS_VERSION >= '2026-12-22', 'versija 2026-12-22 — paziņojums joslā (maksājumi testa režīmā)');
  for (const f of ['terms.html', 'terms-en.html', 'terms-ru.html']) ok(rd(f).includes('<p>2026-12-22 ('), f + ': ieraksts „Izmaiņas”');
  // Īpašnieka lēmums (23.12): atkārtotais teikums par pogu „Atmaksāt” aiz apstiprinātā teksta dzēsts (LV/EN/RU)
  ok(!t6(rd('terms.html')).includes('Šoferis var atmaksāt arī pats') && (t6(rd('terms.html')).match(/poga „Atmaksāt”/g) || []).length === 1, 'terms.html 6. punkts: poga „Atmaksāt” minēta vienreiz');
  ok(!t6(rd('terms-en.html')).includes('can also refund it themselves') && (t6(rd('terms-en.html')).match(/“Refund” button/g) || []).length === 1, 'terms-en.html 6. punkts: “Refund” vienreiz');
  ok(!t6(rd('terms-ru.html')).includes('вернуть деньги и сам') && (t6(rd('terms-ru.html')).match(/кнопка «Вернуть деньги»/g) || []).length === 1, 'terms-ru.html 6. punkts: кнопка vienreiz');
});

test('21.12 audits Nr. 27 (lēmums A): account_closures — ne ilgāk par 90 dienām; politikas 10. punkts LV/EN/RU', () => {
  const root = path.join(__dirname, '..'), rd = f => fs.readFileSync(path.join(root, f), 'utf8');
  const sql = rd('supabase/account-3-closures-retention.sql');
  ok(sql.includes("delete from account_closures where requested_at < now() - interval '90 days'") && rd('supabase/ORDER.txt').includes('66 account-3-closures-retention.sql'), 'cz_cleanup (Nr. 66) dzēš vecākus par 90 dienām');
  const t10 = h => h.slice(h.indexOf('<h2>10.'), h.indexOf('<h2>11.'));
  ok(t10(rd('privacy.html')).includes('<tr><td>Šofera kartes maksājumu (Stripe) konta ID, ja dzēšot kontu to neizdevās aizvērt automātiski</td><td>Līdz lietotnes sniedzējs kontu aizver Stripe sistēmā, ne ilgāk kā 90 dienas</td></tr>'), 'privacy.html — apstiprinātā rinda vārdu pa vārdam');
  ok(t10(rd('privacy-en.html')).includes('if it could not be closed automatically when the account was deleted</td><td>Until the app provider closes the account in Stripe, no longer than 90 days'), 'privacy-en.html');
  ok(t10(rd('privacy-ru.html')).includes('если при удалении аккаунта его не удалось закрыть автоматически</td><td>Пока поставщик приложения не закроет аккаунт в Stripe, но не дольше 90 дней'), 'privacy-ru.html');
  for (const f of ['privacy.html', 'privacy-en.html', 'privacy-ru.html']) ok(rd(f).includes('<p>2026-12-22 ('), f + ': „Izmaiņas” — precizējums');
  ok(rd('docs/PRIVATUMS.md').includes('`account_closures` | Konta aizvēršana Stripe | Līdz aizvēršanai, ne ilgāk kā 90 dienas'), 'docs/PRIVATUMS.md');
});

test('21.12 audits Nr. 7 (lēmums 23.12): šoferis nevar dzēst kontu, kamēr atcelts samaksāts brauciens nav atmaksāts / izskatīts (SQL Nr. 67)', () => {
  const root = path.join(__dirname, '..'), rd = f => fs.readFileSync(path.join(root, f), 'utf8');
  const sql = rd('supabase/account-4-refund-review.sql');
  ok(rd('supabase/ORDER.txt').includes('67 account-4-refund-review.sql') && fs.existsSync(path.join(root, 'supabase/rollback/account-4-refund-review-rollback.sql')), 'ORDER Nr. 67 + atcelšana');
  const fn = sql.slice(sql.indexOf('create or replace function public.account_delete_blockers'), sql.indexOf('revoke all on function public.account_delete_blockers'));
  const rv = fn.slice(fn.indexOf("select 'refund_review'"));
  ok(rv.includes("m.role = 'driver'") && rv.includes("p.status = 'paid'") && rv.includes('not ride_auto_refund_ok(m.id)'), 'tikai šoferim, samaksāts, bez automātiskas atmaksas');
  ok(rv.includes('m.onboard_at is null') && rv.includes('m.passenger_id is not null'), 'pirms iekāpšanas; pasažieris nav dzēsis kontu');
  ok(rv.includes("u.reporter_id = m.passenger_id") && rv.includes("u.status = 'new'") && rv.includes("u.status in ('reviewed', 'closed')"), 'pasažiera ziņojums: gaida / izskatīts');
  ok(rv.includes("m.cancel_at + interval '30 days'") && rv.includes("m.cancel_at > now() - interval '30 days'"), 'bez ziņojuma — 30 dienas pēc atcelšanas');
  // Pārējie iemesli — vārdu pa vārdam kā Nr. 65 (atcelšanas skripts tos atjauno)
  const old = rd('supabase/rides-24-refund-rule.sql');
  const oldFn = old.slice(old.indexOf('create or replace function public.account_delete_blockers'), old.indexOf('revoke all on function public.account_delete_blockers'));
  const rb = rd('supabase/rollback/account-4-refund-review-rollback.sql');
  ok(rb.includes(oldFn) && rb.includes('delete from public.cz_migrations where seq = 67;'), 'atcelšana atjauno Nr. 65 versiju vārdu pa vārdam');
  for (const k of ['active_ride', 'payment_open', 'refund_due']) {
    const blk = oldFn.slice(oldFn.indexOf("select '" + k + "'"));
    const one = blk.slice(0, blk.search(/\n\s+(union all|\))\n/));
    ok(one.length > 40 && fn.includes(one), 'nemainīts iemesls ' + k);
  }
  const steps = rd('tests/run-sql.sh');
  ok(steps.includes('s:account-4-refund-review.sql s:account-4-refund-review.sql') && steps.includes('t:refund-review-test.sql'), 'run-sql.sh: 2× + scenāriji');
  // Lietotne: paskaidrojums ar datumu vai „tiek izskatīts”
  const ui = rd('rides-ui.js');
  const box = vm.createContext({ rideDateText: iso => 'D(' + iso + ')', Date, String, Set, isNaN });
  vm.runInContext(ui.slice(ui.indexOf('function rideDeleteBlockText'), ui.indexOf('async function ridesDeleteAccount')), box);
  const txt = vm.runInContext('rideDeleteBlockText', box);
  const a = txt([{ kind: 'refund_review', offer_id: 'r', depart_at: 'x', until: 'U' }]);
  ok(a.includes('atcelts bez automātiskas atmaksas un nav atmaksāts — kontu varēs dzēst pēc D(U)') && a.includes('„Mani braucieni” → „Atmaksāt”') && !a.includes('Ir nepabeigts brauciens'), 'ar datumu: ' + a);
  const b = txt([{ kind: 'refund_review', offer_id: 'r', depart_at: 'x', until: null }]);
  ok(b.includes('vēl tiek izskatīts — kontu varēs dzēst pēc izskatīšanas'), 'ziņojums gaida: ' + b);
  // Vairāki iemesli — katrs tulkots atsevišķi (agrāk salīmētais teksts EN/RU palika latviski)
  const box2 = vm.createContext({ rideDateText: () => 'D', czT: x => '[' + x + ']', Date, String, Set, isNaN });
  vm.runInContext(ui.slice(ui.indexOf('function rideDeleteBlockText'), ui.indexOf('async function ridesDeleteAccount')), box2);
  const m2 = vm.runInContext('rideDeleteBlockText', box2)([{ kind: 'refund_review', offer_id: 'r1', depart_at: 'x', until: 'U' }, { kind: 'active_ride', offer_id: 'r2', depart_at: 'x' }]);
  const parts = m2.split('] [');
  ok(parts.length === 3 && parts[0] === '[Kontu vēl nevar dzēst.' && parts[1].startsWith('Brauciens (D) samaksāts ar karti') && parts[2].startsWith('Brauciens (D) vēl nav beidzies') && m2.endsWith(']'), 'katrs iemesls tulkots atsevišķi: ' + m2);
  // Apstiprinātie teksti (23.12): noteikumu 4. punkts un politikas 11. punkts LV vārdu pa vārdam, EN/RU; versijas un josla
  const sec = (h, a, b) => h.slice(h.indexOf('<h2>' + a + '.'), h.indexOf('<h2' + (b === 'izm' ? ' id="izmainas">12.' : '>' + b + '.')));
  ok(sec(rd('terms.html'), 4, 5).includes('Šoferis kontu nevar dzēst arī tad, ja ar karti samaksāts brauciens atcelts bez automātiskas atmaksas (6. punkts) un nauda pasažierim nav atmaksāta — kamēr lietotnes sniedzējs nav izskatījis pasažiera ziņojumu par šo braucienu vai, ja ziņojuma nav, 30 dienas pēc atcelšanas. Šoferis var arī atmaksāt pats (poga „Atmaksāt”), tad kontu var dzēst uzreiz.'), 'terms.html 4. punkts — apstiprinātais teksts');
  ok(sec(rd('terms-en.html'), 4, 5).includes('for 30 days after the cancellation') && sec(rd('terms-ru.html'), 4, 5).includes('в течение 30 дней после отмены'), 'terms-en/ru 4. punkts');
  ok(sec(rd('privacy.html'), 11, 'izm').includes('Šoferis kontu nevar dzēst arī tad, ja ar karti samaksāts brauciens atcelts bez automātiskas atmaksas un nauda pasažierim nav atmaksāta — kamēr nav izskatīts pasažiera ziņojums par šo braucienu vai, ja ziņojuma nav, 30 dienas pēc atcelšanas (vai līdz šoferis atmaksā pats). Tas pasargā otru cilvēku un tavu naudu.'), 'privacy.html 11. punkts — apstiprinātais teksts');
  ok(sec(rd('privacy-en.html'), 11, 'izm').includes('for 30 days after the cancellation (or until the driver refunds it themselves)') && sec(rd('privacy-ru.html'), 11, 'izm').includes('в течение 30 дней после отмены (или пока водитель сам не вернёт деньги)'), 'privacy-en/ru 11. punkts');
  const A = require(path.join(root, 'auth.js'));
  for (const d of ['terms', 'privacy']) {
    const c = A.CZ_POLICY_CHANGES.find(x => x.doc === d && x.v === '2026-12-23');
    ok(c && c.consent === false && c.material === true, d + ' 2026-12-23 — paziņojums joslā, bez jaunas piekrišanas');
    // politikas versija vēlāk — 2026-12-24 (lietotāju vietas); ieraksts „Izmaiņās” paliek
    for (const f of [d + '.html', d + '-en.html', d + '-ru.html']) ok(rd(f).includes('<p>2026-12-23 (') && rd(f).includes((d === 'terms' ? A.CZ_TERMS_VERSION : A.CZ_PRIVACY_VERSION) + ' · Ceļa Zīmes'), f + ': versija un „Izmaiņas”');   // versija tālāk var mainīties (25.12 — piekrišanas plūsma)
  }
  ok(A.CZ_TERMS_VERSION === '2026-12-23' && A.CZ_PRIVACY_VERSION >= '2026-12-23', 'versijas 2026-12-23');
  for (const l of ['en', 'ru']) {
    const d = rd('i18n-' + l + '.js');
    ok(d.includes('"Brauciens{*} samaksāts ar karti, atcelts bez automātiskas atmaksas') && d.includes('"Pasažiera ziņojums par samaksāto atcelto braucienu{*}'), 'i18n-' + l);
  }
});

test('V. Sastrēgumi: anonīmi mērījumi, privātuma zonas, līmeņi, maršruta kavējums', () => {
  const T = require('../traffic.js');
  const lat0 = 56.95, lng0 = 24.10, cos = Math.cos(lat0 * Math.PI / 180);
  const at = x => ({ lat: lat0, lng: lng0 + x / (111320 * cos) });
  const C = new T.TrafficCollector();
  let t = 0;
  for (let i = 0; i <= 300; i++) C.add(Object.assign(at(i * 10), { t: t += 1000, kmh: 36, bearing: 90, acc: 5, cls: 3 }));
  const sent = C.ready(Object.assign({}, C.last, { t }));
  ok(sent.length > 40, 'mērījumi tiek atdoti: ' + sent.length);
  ok(sent.every(it => Object.keys(it).sort().join() === 'c,d,k,v'), 'tikai šūna, virziens, ātrums, klase — nekā cita');
  ok(sent.every(it => it.d === 2 && Math.abs(it.v - 36) < 2), 'virziens uz austrumiem, ~36 km/h');
  const xOf = c => (Number(c.split('_')[1]) + 0.5) / T.TR_CELL;
  const xs = sent.map(it => (xOf(it.c) - lng0) * 111320 * cos);
  ok(Math.min(...xs) > 380, 'pirmie 400 m netiek sūtīti (min ' + Math.round(Math.min(...xs)) + ' m)');
  // Apstāšanās > 10 min: pēdējie 400 m netiek sūtīti nekad
  for (let i = 0; i < 70; i++) C.add(Object.assign(at(3000), { t: t += 10000, kmh: 0, bearing: 90, acc: 5, cls: 3 }));
  const rest = C.ready(Object.assign(at(3000), { t }));
  const xr = rest.map(it => (xOf(it.c) - lng0) * 111320 * cos);
  ok(xr.every(x => x < 2600), 'pēdējie 400 m netiek sūtīti (max ' + Math.round(Math.max(...xr)) + ' m)');
  eq(C.queue.length, 0);
  // Līmeņi
  eq(T.trLevel(8, 50, 3), 3); eq(T.trLevel(30, 50, 3), 1); eq(T.trLevel(48, 50, 3), 0);
  eq(T.trLevel(5, null, 6), 0, 'maza iela bez vēstures — nevērtē');
  // Maršruta kavējums: 200 m sastrēgums 6 km/h uz galvenās ielas
  const jams = new Map();
  for (let x = 400; x < 600; x += 20) { const p = at(x); jams.set(T.trCell(p.lat, p.lng) + '|2', { kmh: 6, typical: 50, cls: 3 }); }
  const coords = [0, 1000].map(x => { const p = at(x); return [p.lng, p.lat]; });
  const d = T.trRouteDelay(coords, jams);
  ok(d.sec > 80 && d.sec < 150, 'kavējums ~1,5 min: ' + d.sec);
  eq(T.trRouteDelay(coords.slice().reverse(), jams).sec, 0, 'pretējā virzienā sastrēguma nav');
});

test('W. Kopbraucienu cena: griesti — ceļa izdevumu daļa (B03), ievade, komisija', async () => {
  const cap = G('rideFareCapCents'), parse = G('rideParsePrice'), money = G('rideMoney'), split = G('rideSplit');
  eq(cap({ from_lat: 56.95, from_lng: 24.1, to_lat: 56.951, to_lng: 24.1 }), 200, 'īsam braucienam — vismaz 2 €');
  const rl = cap({ from_lat: 56.9496, from_lng: 24.1052, to_lat: 56.5047, to_lng: 21.0108 });
  ok(rl > 2850 && rl < 3050, 'Rīga → Liepāja ≈ 29–30 € (attālums × 1,3 × 12 c/km): ' + rl);
  eq(cap({ cap_cents: 1234, from_lat: 1, from_lng: 1, to_lat: 2, to_lng: 2 }), 1234, 'servera precīzais maksimums (noapaļotai vietai)');
  eq(cap(null), 200, 'nav datu — minimums');
  eq(parse('300'), 30000); eq(parse('50'), 5000);
  eq(parse('4,50'), 450); eq(parse(' 4 € '), 400); eq(parse('4.5'), 450); eq(parse(''), null);
  ok(Number.isNaN(parse('abc')) && Number.isNaN(parse('4,555')) && Number.isNaN(parse('-3')), 'nederīgas cenas');
  eq(money(450), '4,50 €'); eq(money(1000), '10,00 €');
  eq(JSON.stringify(split(1000)), '{"fee":100,"driver":900}', '10 € → šoferim 9 €, lietotnei 1 €');
  eq(JSON.stringify(split(455, 10)), '{"fee":46,"driver":409}');
  // Demo krātuve saglabā cenu piedāvājumā
  const S = G('LocalRideStore'); const mem = {};
  const st = new S({ getItem: k => mem[k] ?? null, setItem: (k, v) => { mem[k] = v; } });
  await st.init(); await st.saveProfile({ name: 'Šoferis', car: '' });
  await st.offer('req-1', { eta_min: 5, price_cents: 350 });
  eq(JSON.parse(mem[Object.keys(mem)[0]]).offers[0].price_cents, 350, 'cena saglabāta');
});

// ---------- Alternatīvie maršruti ----------
{
  const parseOsrmRoute = G('parseOsrmRoute'), pickAlternatives = G('pickAlternatives'), labelRoutes = G('labelRoutes');
  const routeLabelPoint = G('routeLabelPoint'), detourPoints = G('detourPoints');
  // Vienkāršs OSRM maršruts caur punktiem (metros); legs — punktu grupas (starppunkts = jauna grupa)
  const osrm = (legs, duration) => ({ distance: 0, duration, legs: legs.map((pts, li) => ({ steps: [
    { maneuver: { type: li === 0 ? 'depart' : 'depart' }, geometry: { coordinates: pts.map(([x, y]) => P(x, y)) } },
    { maneuver: { type: 'arrive' }, geometry: { coordinates: [P(...pts[pts.length - 1]), P(...pts[pts.length - 1])] } }] })) });
  const mk = (legs, dur) => { const r = parseOsrmRoute(osrm(legs, dur)); r.distance = r.cum[r.cum.length - 1]; return r; };
  const A = mk([[[0, 0], [3000, 0]]], 300);                       // taisni
  const B = mk([[[0, 0], [0, 800], [3000, 800], [3000, 0]]], 380); // apkārt ziemeļos
  const C = mk([[[0, 0], [10, 3], [3000, 5]]], 310);              // gandrīz tas pats, kas A
  const D = mk([[[0, 0], [0, 6000], [3000, 6000], [3000, 0]]], 1500); // pārāk garš
  test('alternatīvas: atšķirīgos atstāj, līdzīgos un pārāk garos izmet', () => {
    const out = pickAlternatives([B, C, A, D], 3);
    eq(out.length, 2); ok(out[0] === A && out[1] === B, 'A ātrākais, tad B');
  });
  test('alternatīva ar starppunktu: starp-"ieradies" soļa nav', () => {
    const r = mk([[[0, 0], [1500, 800]], [[1500, 800], [3000, 0]]], 400);
    eq(r.steps.filter(s => s.maneuver.type === 'arrive').length, 1);
    eq(r.steps.filter(s => s.maneuver.type === 'depart').length, 1);
    eq(r.steps[r.steps.length - 1].maneuver.type, 'arrive');
  });
  test('alternatīva, kas brauc turp un atpakaļ, netiek piedāvāta', () => {
    const E = mk([[[0, 0], [1500, 0], [1500, 900], [1500, 0], [3000, 0]]], 420);
    const F = mk([[[0, 0], [0, 400], [1500, 400], [1500, 1400], [1500, 400], [3000, 400], [3000, 0]]], 450);
    const out = pickAlternatives([A, F], 3);
    eq(out.length, 1); void E;
  });
  test('nosaukumi: ātrākais, īsākais, mazāk sastrēgumu', () => {
    const a = { duration: 600, distance: 9000, jamSec: 300 }, b = { duration: 700, distance: 7000, jamSec: 0 }, c = { duration: 650, distance: 9500, jamSec: 0 };
    const l = labelRoutes([a, b, c]);
    eq(l[2], 'Ātrākais'); eq(l[1], 'Īsākais'); eq(l[0], 'Alternatīva');
    const l2 = labelRoutes([{ duration: 600, distance: 9000, jamSec: 400 }, { duration: 650, distance: 9800, jamSec: 100 }, { duration: 1500, distance: 9900, jamSec: 0 }]);
    eq(l2[1], 'Ātrākais'); eq(l2[2], 'Mazāk sastrēgumu');
  });
  test('uzraksts alternatīvai — tās atšķirīgajā daļā', () => {
    const p = routeLabelPoint(B, [A]);
    ok(p[1] > P(0, 600)[1], 'uzraksts ziemeļu daļā');
  });
  test('apkārtceļu starppunkti abās pusēs', () => {
    const v = detourPoints(LL(0, 0), LL(5000, 0));
    eq(v.length, 4); ok(v[0].lat > LAT0 && v[1].lat < LAT0, 'viens ziemeļos, otrs dienvidos');
  });
}

// ---------- F1: konts un piekrišana ----------
{
  const CzAuth = G('CzAuth'), parse = G('czParseAuthReturn'), errText = G('czAuthErrorText');
  const mem = (init = {}) => { const m = { ...init }; return { m, getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, removeItem: k => { delete m[k]; } }; };
  const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
  const jwt = claims => 'h.' + b64(claims) + '.s';
  const consent = JSON.stringify({ terms: G('CZ_TERMS_VERSION'), privacy: G('CZ_PRIVACY_VERSION'), at: 'x' });
  const fakeFetch = (handler) => { const calls = []; const f = async (url, opts = {}) => { calls.push({ url, method: opts.method || 'GET', body: opts.body }); const [st, body] = handler(url, opts) || [200, {}]; return { ok: st < 400, status: st, text: async () => JSON.stringify(body), json: async () => body }; }; f.calls = calls; return f; };
  const cfg = { url: 'https://x.supabase.co', anonKey: 'sb_publishable_test' };
  const anonTok = jwt({ sub: 'anon-1', is_anonymous: true, exp: 9e9 });

  test('F1: atverot bez sesijas konts netiek veidots (nav neviena pieprasījuma)', async () => {
    const f = fakeFetch(() => [500, {}]); const st = mem({ 'cz.consent': consent });
    const a = new CzAuth(cfg, { storage: st, fetch: f });
    eq(await a.token(), null); eq(a.hasSession(), false); eq(f.calls.length, 0);
    const S = G('SupabaseRideStore'); const store = new S(cfg, st, a); await store.init();
    eq(f.calls.length, 0, 'store.init neko nesūta'); eq(store.hasAccount(), false);
  });
  test('F1: bez piekrišanas noteikumiem anonīmu kontu neveido', async () => {
    const f = fakeFetch(() => [200, {}]); const a = new CzAuth(cfg, { storage: mem(), fetch: f });
    let code = null; try { await a.token({ create: true }); } catch (e) { code = e.code; }
    eq(code, 'consent'); eq(f.calls.length, 0);
  });
  test('F1: ar piekrišanu, atverot „Kopā”, izveido vienu anonīmu kontu', async () => {
    const f = fakeFetch(u => /signup/.test(u) ? [200, { access_token: anonTok, refresh_token: 'r1', expires_in: 3600, user: { id: 'anon-1' } }] : [201, {}]);
    const st = mem({ 'cz.consent': consent }); const a = new CzAuth(cfg, { storage: st, fetch: f });
    const S = G('SupabaseRideStore'); const store = new S(cfg, st, a);
    await store.ensureAccount();
    eq(f.calls.filter(c => /signup/.test(c.url)).length, 1); eq(store.id, 'anon-1'); eq(a.isAnon, true);
    ok(JSON.parse(st.m['cz.auth.session']).refresh_token === 'r1', 'sesija saglabāta');
    ok(f.calls.some(c => /user_consents/.test(c.url) && /"kind":"terms"/.test(c.body)), 'piekrišana nosūtīta serverim');
    await a.token({ create: true });
    eq(f.calls.filter(c => /signup/.test(c.url)).length, 1, 'otru kontu neveido');
  });
  test('B17: vienlaicīga piekrišanu sūtīšana (konta izveide + piekrišanas ekrāns) → katra piekrišana serverī vienreiz', async () => {
    const f = fakeFetch(() => [201, {}]);
    const st = mem({ 'cz.consent': consent, 'cz.auth.session': JSON.stringify({ access_token: anonTok, refresh_token: 'r', expires_at: Date.now() + 3600e3, user_id: 'anon-1' }) });
    const a = new CzAuth(cfg, { storage: st, fetch: f });
    await Promise.all([a.syncTermsConsent(), a.syncTermsConsent(), a.syncConsent('terms', G('CZ_TERMS_VERSION'))]);
    const sent = f.calls.filter(c => /user_consents/.test(c.url)).map(c => JSON.parse(c.body).kind).sort();
    eq(sent.join(','), 'privacy,terms', 'terms un privacy pa vienam');
    await a.syncTermsConsent();
    eq(f.calls.filter(c => /user_consents/.test(c.url)).length, 2, 'atkārtoti nesūta (atzīme saglabāta)');
    const f2 = fakeFetch(() => [500, {}]); const a2 = new CzAuth(cfg, { storage: mem({ 'cz.consent': consent, 'cz.auth.session': st.m['cz.auth.session'] }), fetch: f2 });
    await a2.syncTermsConsent(); await a2.syncTermsConsent();
    eq(f2.calls.filter(c => /user_consents/.test(c.url)).length, 4, 'servera kļūda — nākamreiz mēģina vēlreiz');
  });
  test('F1: vecās sesijas (kopbraucienu un sastrēgumu) tiek pārņemtas, nevis izmestas', () => {
    const st = mem({ 'cz.rides.session': JSON.stringify({ access_token: anonTok, refresh_token: 'old-r', expires_at: 1, user_id: 'anon-1' }), 'cz.traffic.session': JSON.stringify({ token: jwt({ sub: 'tr-9' }), refresh: 'tr-r', exp: 1 }) });
    const a = new CzAuth(cfg, { storage: st, fetch: fakeFetch(() => [500, {}]) });
    eq(a.userId, 'anon-1', 'kopbraucienu identitāte saglabāta'); ok(st.m['cz.rides.session'], 'vecā atslēga neaiztikta');
    const st2 = mem({ 'cz.traffic.session': JSON.stringify({ token: jwt({ sub: 'tr-9' }), refresh: 'tr-r', exp: 1 }) });
    eq(new CzAuth(cfg, { storage: st2, fetch: fakeFetch(() => [500, {}]) }).userId, 'tr-9', 'ja ir tikai sastrēgumu sesija — pārņem to');
  });
  test('F1: Magic Link — anonīmam kontam piesaista e-pastu (ID nemainās), citādi pieslēgšanās saite', async () => {
    const f = fakeFetch(() => [200, {}]);
    const st = mem({ 'cz.auth.session': JSON.stringify({ access_token: anonTok, refresh_token: 'r', expires_at: Date.now() + 3600e3, user_id: 'anon-1' }) });
    const a = new CzAuth(cfg, { storage: st, fetch: f });
    eq((await a.sendLink('Ilze@Piemers.lv', 'https://app/')).mode, 'link');
    const c = f.calls[0]; ok(/\/auth\/v1\/user\?redirect_to=https%3A%2F%2Fapp%2F/.test(c.url) && c.method === 'PUT' && /ilze@piemers\.lv/.test(c.body), 'PUT /user ar e-pastu');
    const f2 = fakeFetch(() => [200, {}]); const a2 = new CzAuth(cfg, { storage: mem(), fetch: f2 });
    eq((await a2.sendLink('a@b.lv', 'https://app/')).mode, 'signin'); ok(/\/otp\?redirect_to=/.test(f2.calls[0].url), 'POST /otp');
    let code = null; try { await a2.sendLink('nav-epasts', 'x'); } catch (e) { code = e.code; } eq(code, 'invalid_email');
  });
  test('F1: e-pasts jau pieder citam kontam — kļūda tiek atpazīta', async () => {
    const f = fakeFetch(() => [422, { code: 422, error_code: 'email_exists', msg: 'A user with this email address has already been registered' }]);
    const a = new CzAuth(cfg, { storage: mem({ 'cz.auth.session': JSON.stringify({ access_token: anonTok, refresh_token: 'r', expires_at: Date.now() + 3600e3 }) }), fetch: f });
    let e1 = null; try { await a.sendLink('x@y.lv', 'u'); } catch (e) { e1 = e; }
    eq(e1.code, 'email_exists'); eq(errText(e1.code), 'Šis e-pasts jau pieder citam kontam.');
  });
  test('F1: atgriešanās no saites — sesija, kļūdas un nederīga saite', async () => {
    const ok1 = parse('#access_token=' + jwt({ sub: 'u-2', email: 'a@b.lv', is_anonymous: false }) + '&refresh_token=rr&expires_in=3600&type=magiclink');
    eq(ok1.type, 'magiclink'); eq(ok1.session.refresh_token, 'rr');
    const bad = parse('#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired');
    eq(bad.error, 'otp_expired'); ok(/vairs nav derīga/.test(errText(bad.error)), 'saprotams teksts latviski');
    eq(parse('#foo=1'), null);
  });
  test('F1: pieslēdzoties esošam kontam, anonīmā konta dati tiek pārcelti ar kodu', async () => {
    const f = fakeFetch(u => /account_transfer_start/.test(u) ? [200, 'kods123'] : /account_transfer_claim/.test(u) ? [200, { ok: true, requests: 2, offers: 1, messages: 3 }] : [200, {}]);
    const st = mem({ 'cz.consent': consent, 'cz.auth.session': JSON.stringify({ access_token: anonTok, refresh_token: 'r', expires_at: Date.now() + 3600e3, user_id: 'anon-1' }) });
    const a = new CzAuth(cfg, { storage: st, fetch: f });
    await a.signInOther('ilze@piemers.lv', 'https://app/');
    ok(JSON.parse(st.m['cz.auth.transfer']).code === 'kods123' && st.m['cz.auth.prev'], 'kods un iepriekšējā sesija saglabāti');
    const res = await a.handleReturn('#access_token=' + jwt({ sub: 'perm-7', email: 'ilze@piemers.lv', is_anonymous: false }) + '&refresh_token=pr&expires_in=3600&type=magiclink', '');
    eq(a.userId, 'perm-7'); eq(a.isAnon, false); eq(res.switched, true); eq(res.transfer.requests, 2);
    ok(f.calls.some(c => /account_transfer_claim/.test(c.url) && /kods123/.test(c.body)), 'kods nosūtīts');
    ok(!st.m['cz.auth.transfer'] && !st.m['cz.auth.prev'], 'pēc veiksmīgas pārcelšanas notīrīts');
  });
  test('F1: ja pārcelšana neizdodas — iepriekšējo kontu var atjaunot', async () => {
    const f = fakeFetch(u => /account_transfer_start/.test(u) ? [200, 'k'] : /account_transfer_claim/.test(u) ? [200, { ok: false, reason: 'expired' }] : [200, {}]);
    const st = mem({ 'cz.auth.session': JSON.stringify({ access_token: anonTok, refresh_token: 'r', expires_at: Date.now() + 3600e3, user_id: 'anon-1' }) });
    const a = new CzAuth(cfg, { storage: st, fetch: f });
    await a.signInOther('x@y.lv', 'u');
    await a.handleReturn('#access_token=' + jwt({ sub: 'perm-7', email: 'x@y.lv', is_anonymous: false }) + '&refresh_token=pr&expires_in=3600', '');
    eq(a.hasPrevious(), true); eq(a.restorePrevious(), true); eq(a.userId, 'anon-1');
  });
  test('F1: izrakstīšanās un konta dzēšana notīra lokālo sesiju', async () => {
    const f = fakeFetch(() => [204, {}]);
    const st = mem({ 'cz.auth.session': JSON.stringify({ access_token: jwt({ sub: 'p', email: 'a@b.lv', is_anonymous: false }), refresh_token: 'r', expires_at: Date.now() + 3600e3 }), 'cz.rides.session': '{}', 'cz.traffic.session': '{}' });
    const a = new CzAuth(cfg, { storage: st, fetch: f });
    await a.signOut();
    ok(!st.m['cz.auth.session'] && !st.m['cz.rides.session'] && !st.m['cz.traffic.session'], 'visas sesijas dzēstas'); eq(a.hasSession(), false);
  });
  test('F1: servera slepenā atslēga nav nevienā pārlūka failā', () => {
    for (const f of fs.readdirSync(path.join(__dirname, '..')).filter(n => /\.(js|html)$/.test(n))) {
      const t = fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
      ok(!/sb_secret_[A-Za-z0-9]|SUPABASE_SERVICE_ROLE_KEY|sk_(test|live)_[A-Za-z0-9]{8}/.test(t), 'slepena atslēga failā ' + f);
      for (const tok of t.match(/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]+/g) || []) {
        const role = (JSON.parse(Buffer.from(tok.split('.')[1], 'base64').toString()) || {}).role;
        ok(role !== 'service_role', 'service_role JWT failā ' + f);
      }
    }
  });
}

// ---------- F10: kopīgi ziņojumi uz ceļa ----------
{
  const CzAuth = G('CzAuth'), ReportsApi = G('ReportsApi');
  const mem = (init = {}) => { const m = { ...init }; return { m, getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, removeItem: k => { delete m[k]; } }; };
  const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
  const tok = 'h.' + b64({ sub: 'anon-7', is_anonymous: true, exp: 9e9 }) + '.s';
  const consent = JSON.stringify({ terms: G('CZ_TERMS_VERSION'), privacy: G('CZ_PRIVACY_VERSION'), at: 'x' });
  const cfg = { url: 'https://x.supabase.co', anonKey: 'sb_publishable_test' };
  const ff = handler => { const calls = []; const f = async (url, opts = {}) => {
    calls.push({ url, headers: opts.headers || {}, body: opts.body });
    const res = handler(url, opts); if (res === 'net') throw new TypeError('Failed to fetch');
    const [st, body] = res || [200, {}];
    return { ok: st < 400, status: st, text: async () => JSON.stringify(body), json: async () => body }; }; f.calls = calls; return f; };
  const signup = u => /signup/.test(u) ? [200, { access_token: tok, refresh_token: 'r', expires_in: 3600, user: { id: 'anon-7' } }] : null;
  const sql = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'reports.sql'), 'utf8');

  test('F10: servera derīgums (report_ttl) sakrīt ar ziņošanas pogām; katrai pogai ir derīgums', () => {
    const T = G('ALERT_TYPES');
    const srv = Object.fromEntries([...sql.matchAll(/when '([a-z-]+)'\s+then (\d+)/g)].map(m => [m[1], +m[2]]));
    const rep = Object.keys(T).filter(k => T[k].report);
    eq(rep.length, 20, 'ziņošanas pogu skaits');
    // v124: the 5 community types take their lifetime from report_types (coins-1.sql), the rest from report_ttl
    const coins = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'coins-1.sql'), 'utf8');
    const rt = Object.fromEntries([...coins.matchAll(/\('([a-z-]+)',\s+'[^']+',\s+'[a-z-]+',\s+(\d+),/g)].map(m => [m[1], +m[2]]));
    eq(Object.keys(rt).sort().join(), 'accident,camera-mobile,jam,obstacle,police', 'report_types');
    for (const k of rep) eq(rt[k] != null ? rt[k] : srv[k], T[k].ttl, 'derīgums ' + k);
    eq(Object.keys(srv).length, rep.length, 'serverī nav lieku veidu');
    eq(T.police.ttl, 45); eq(T['camera-mobile'].ttl, 60); eq(T.accident.ttl, 60); eq(T.jam.ttl, 20); eq(T.obstacle.ttl, 30); eq(T.roadworks.ttl, 1440);
  });
  test('F10: ziņojot bez konta — izveido anonīmu kontu un sūta ar sesiju; kļūdas — saprotamā valodā', async () => {
    const f = ff(u => signup(u) || (/report_create/.test(u) ? [200, { id: 'r1', merged: false }] : [201, {}]));
    const a = new CzAuth(cfg, { storage: mem({ 'cz.consent': consent }), fetch: f });
    const api = new ReportsApi(a);
    const res = await api.create('police', 56.95, 24.1, 91.6);
    eq(res.id, 'r1');
    const c = f.calls.find(x => /report_create/.test(x.url));
    ok(c && c.headers.Authorization === 'Bearer ' + tok, 'ar sesiju');
    const b = JSON.parse(c.body); eq(b.p_type, 'police'); eq(b.p_heading, 92); eq(b.p_minutes, null);
    const f2 = ff(u => signup(u) || (/report_create/.test(u) ? [400, { code: 'P0001', message: 'rate_limit' }] : [201, {}]));
    const api2 = new ReportsApi(new CzAuth(cfg, { storage: mem({ 'cz.consent': consent }), fetch: f2 }));
    let code = null; try { await api2.create('police', 56.95, 24.1, null); } catch (e) { code = e.code; }
    eq(code, 'rate_limit'); ok(/Pārāk daudz ziņojumu/.test(G('reportErrorText')(code)));
    const f3 = ff(u => signup(u) || (/rpc/.test(u) ? 'net' : [201, {}]));
    const api3 = new ReportsApi(new CzAuth(cfg, { storage: mem({ 'cz.consent': consent }), fetch: f3 }));
    code = null; try { await api3.create('police', 56.95, 24.1, null); } catch (e) { code = e.code; }
    eq(code, 'network'); ok(/Nav savienojuma/.test(G('reportErrorText')(code)));
    const api4 = new ReportsApi(new CzAuth(cfg, { storage: mem(), fetch: ff(() => [200, {}]) }));
    code = null; try { await api4.create('police', 56.95, 24.1, null); } catch (e) { code = e.code; }
    eq(code, 'consent', 'bez piekrišanas neko nesūta');
    for (const k of ['own_report', 'outside_latvia', 'not_found', 'no_location', 'vote_limit']) ok(/[ā-ž]/i.test(G('reportErrorText')(k)), k);
  });
  test('3. slānis (review L1): _rpc({ anon: true }) — bez konta pieteikšanās arī ar sesiju; bez anon — ar sesiju', async () => {
    const f = ff(u => signup(u) || (u.includes('/rpc/') ? [200, []] : [201, {}]));
    const api = new ReportsApi(new CzAuth(cfg, { storage: mem({ 'cz.consent': consent }), fetch: f }));
    await api.create('police', 56.95, 24.1, null);                                   // sesija izveidota
    await api._rpc('user_places_near', { p_lat: 56.9, p_lng: 24.1 }, { anon: true });
    await api._rpc('user_places_near', { p_lat: 56.9, p_lng: 24.1 });
    const near = f.calls.filter(x => x.url.includes('user_places_near'));
    eq(near.length, 2); ok(!near[0].headers.Authorization, 'anon — bez Authorization'); eq(near[1].headers.Authorization, 'Bearer ' + tok, 'citādi — ar sesiju');
  });
  test('F10: saraksts — bez konta konts netiek veidots, ziņotāja ID neatdod', async () => {
    const rows = [{ id: 'u1', type: 'police', lat: 56.95, lng: 24.1, heading: 90, created_at: '2026-10-23T10:00:00Z', expires_at: '2026-10-23T11:00:00Z', still_count: 2, mine: false, my_vote: null }];
    const f = ff(u => /report_list/.test(u) ? [200, rows] : [500, {}]);
    const a = new CzAuth(cfg, { storage: mem({ 'cz.consent': consent }), fetch: f });
    const list = await new ReportsApi(a).list({ min_lat: 56.9, min_lng: 24, max_lat: 57, max_lng: 24.2 });
    eq(f.calls.length, 1, 'tikai saraksta pieprasījums'); ok(!f.calls[0].headers.Authorization, 'bez sesijas — bez Authorization');
    eq(a.hasSession(), false, 'konts netika izveidots');
    eq(list[0].id, 'rep:u1'); eq(list[0].source, 'shared'); eq(list[0].still, 2); eq(list[0].mine, false); eq(list[0].title, 'Policija');
    ok(!('user_id' in list[0]), 'nav user_id');
    ok(/apstiprināja 2/.test(G('reportInfo')(list[0], Date.parse('2026-10-23T10:12:00Z'))) && /pirms 12 min/.test(G('reportInfo')(list[0], Date.parse('2026-10-23T10:12:00Z'))));
  });
  test('F10 / K4: apgabals — nedaudz plašāks par ekrānu, jebkur pasaulē, ne lielāks par servera robežu', () => {
    const B = G('reportBBox'), cover = G('reportBoxesCover');
    const [bb] = B({ s: 56.9, w: 24.0, n: 57.0, e: 24.2 });
    ok(bb.min_lat < 56.9 && bb.max_lat > 57 && bb.min_lng < 24 && bb.max_lng > 24.2, 'Rīga — kā līdz šim');
    const [all] = B({ s: 50, w: 10, n: 65, e: 40 });
    ok(all.max_lat - all.min_lat <= 3 && all.max_lng - all.min_lng <= 8, 'tālu attālinot — ≤ 3° × 8° (report_list robeža)');
    ok(Math.abs((all.min_lat + all.max_lat) / 2 - 57.5) < 0.01 && Math.abs((all.min_lng + all.max_lng) / 2 - 25) < 0.01, 'ap ekrāna centru');
    const [ny] = B({ s: 40.7, w: -74.05, n: 40.75, e: -73.95 });
    ok(ny.min_lng < -74.05 && ny.max_lng > -73.95 && ny.min_lat < 40.7, 'Ņujorka (negatīvs garums)');
    const [syd] = B({ s: -33.9, w: 151.1, n: -33.8, e: 151.3 });
    ok(syd.min_lat < -33.9 && syd.max_lat > -33.8, 'Sidneja (dienvidu puslode)');
    const fj = B({ s: -18, w: 179.8, n: -17.6, e: 180.3 });
    eq(fj.length, 2, 'Fidži — pāri antimeridiānam divi apgabali');
    ok(fj[0].max_lng === 180 && fj[1].min_lng === -180 && fj.every(x => x.min_lng < x.max_lng));
    eq(B({ s: -18, w: 179.8, n: -17.6, e: -179.7 }).length, 2, 'w > e (MapLibre pēc normalizēšanas) — arī divi');
    ok(B({ s: 84, w: 0, n: 89.9, e: 10 })[0].max_lat <= 90, 'pie pola — ne tālāk par 90°');
    eq(B({ s: NaN, w: 0, n: 1, e: 1 }), null);
    ok(cover(B({ s: 56.9, w: 24.0, n: 57.0, e: 24.2 }), { s: 56.92, w: 24.05, n: 56.98, e: 24.15 }), 'ielādētajā — nepārprasa');
    ok(!cover(B({ s: 56.9, w: 24.0, n: 57.0, e: 24.2 }), { s: 51.5, w: -0.2, n: 51.6, e: 0 }), 'citur — prasa');
    ok(cover(fj, { s: -17.9, w: 179.9, n: -17.7, e: 180.1 }), 'Fidži — abi gabali ielādēti');
    const t = G('reportErrorText');
    ok(!t('outside_latvia').includes('Latvij') && t('bad_location') && t('rate_limit_day').includes('40') && t('busy'), 'kļūdas bez „tikai Latvijā”');
    const d = G('reportDur'); eq(d(30), '30 min'); eq(d(60), '1 h'); eq(d(90), '1,5 h'); eq(d(1440), '24 h'); eq(d(43200), '30 dienas');
  });
  test('F10: vecie ierīces ziņojumi — augšupielādē tikai aktīvos (≥ 5 min), līdz 10, ar atlikušo laiku', () => {
    const now = Date.parse('2026-10-23T12:00:00Z');
    const mk = (i, left) => ({ id: 'user:' + i, source: 'user', type: 'police', lat: 56.9, lng: 24.1, heading: 10.4, createdAt: now - i * 1000, expiresAt: now + left * 60000 });
    const list = [mk(1, 30), mk(2, 2), mk(3, -5), ...Array.from({ length: 12 }, (_, i) => mk(10 + i, 40)), { source: 'osm', type: 'roadworks' }];
    const t = G('reportsToMigrate')(list, now);
    eq(t.length, 10); eq(t[0].minutes, 30); eq(t[0].heading, 10);
    ok(t.every(x => x.minutes >= 5), 'tikai aktīvie');
    eq(G('reportsToMigrate')(null, now).length, 0);
  });
  test('F10: lietotnē ziņojumi vairs netiek glabāti ierīcē un kļūdas nerāda statusa joslā aiz loga', () => {
    const app = czAppSrc();
    const fnSrc = name => { const i = app.indexOf('function ' + name + '('); return app.slice(i, app.indexOf('\n}\n', i)); };
    ok(/alerts = new AlertStore\(null\)/.test(app), 'AlertStore bez lokālās krātuves');
    ok(!/setStatus/.test(fnSrc('reportAlert')), 'reportAlert neizmanto setStatus');
    ok(/reportSheetMsg\(reportErrorText/.test(fnSrc('reportAlert')), 'kļūda logā');
    ok(/reportsApi\.create/.test(fnSrc('reportAlert')) && !/alerts\.add\(makeReport/.test(app), 'sūta uz serveri, nesaglabā lokāli');
    const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
    ok(/id="reportMsg"/.test(html) && /reports\.js\?v=/.test(html) && !/ziņojumi redzami tikai šajā ierīcē/.test(html));
  });
}

// ---------- F14: maksājumu atmaksa ----------
{
  const fn = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'functions', 'ride-pay', 'index.ts'), 'utf8');
  const sql = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'rides-8-refund.sql'), 'utf8');
  const ui = fs.readFileSync(path.join(__dirname, '..', 'rides-ui.js'), 'utf8');
  test('F14: atmaksa — Stripe Refund ar reverse_transfer, refund_application_fee un idempotences atslēgu', () => {
    ok(/stripe\('refunds', \{[\s\S]*?reverse_transfer: 'true', refund_application_fee: 'true'/.test(fn), 'refund parametri');
    ok(/refundKey\(oid, st\)/.test(fn) && /`refund-\$\{oid\}-\$\{st\.refunded\}-\$\{st\.failed\}`/.test(fn) && /'Idempotency-Key': idem/.test(fn), 'Idempotency-Key refund-<id>-<atmaksāts>-<neizdevušās> (A05)');
    ok(/if \(st\.full\) \{/.test(fn) && /Šis brauciens jau ir atmaksāts/.test(fn) && /if \(st\.pending > 0\) return result\(st, true\);/.test(fn), 'dubulta atmaksa atteikta (arī, kamēr atmaksa apstrādē — A05)');
  });
  test('F14: tiesības — šoferis pēc pieslēgtā lietotāja; automātiski tikai atceltam pirms iekāpšanas', () => {
    ok(/const isDriver = o\.driver_id === uid/.test(fn) && /Atmaksāt var tikai šī brauciena šoferis/.test(fn), 'šoferis pēc uid');
    ok(/\['', 'coming', 'arrived'\]\.includes\(o\.trip\)/.test(fn) && /o\.status === 'cancelled' \|\| o\.request\.status === 'cancelled'/.test(fn), 'atcelts pirms iekāpšanas');
    ok(!/body\.(driver_id|user_id|uid)/.test(fn), 'lietotāja ID neņem no klienta datiem');
    ok(/o\.trip in \('', 'coming', 'arrived'\)/.test(sql), 'kandidāti — pirms iekāpšanas');
  });
  test('F14: saskarne — „Atmaksāt” tikai samaksātam un neatmaksātam, ar apstiprinājumu; ziņas kartītē / uznirstošas', () => {
    ok(/if \(!\(ok && p && p\.paid && \(ri\.state === 'none' \|\| ri\.state === 'partial'\)\)\) return line;/.test(ui), 'poga tikai samaksātam (un neatmaksātam / daļēji atmaksātam — A05)');
    ok(/Atmaksāt pasažierim \$\{rideMoney\(amount\)\}\? Šo nevar atsaukt\./.test(ui), 'apstiprinājums');
    ok(/Nauda \$\{sum\} atmaksāta uz tavu karti\. Bankā tā parādīsies 5–10 darba dienu laikā\./.test(ui), 'pasažiera ziņa');
    const i = ui.indexOf('function ridesRefundBtn'), j = ui.indexOf('function ridesRefundSeenList');
    ok(i > 0 && !/setStatus/.test(ui.slice(i, j)), 'atmaksas kodā nav setStatus');
    ok(/ridesRefundAfterCancel\(acc\)/.test(ui) && /ridesRefundAfterCancel\(o\)/.test(ui), 'atcelšana izsauc atmaksu');
    ok(/pay\('refund', \{ offer_id: o\.id, auto: true \}\)/.test(ui), 'tā pati servera darbība');
  });
}

// ---------- F15: dalīšanās ar ātrumu ----------
{
  const tg = fs.readFileSync(path.join(__dirname, '..', 'traffic-gl.js'), 'utf8');
  const app = czAppSrc();
  const sql = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'traffic-2-helpers.sql'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  test('F15 (05.12.2026): ikdienā nejautā — ne navigācijā, ne braucot; tikai pārņem citā ierīcē doto atbildi', () => {
    const off = tg.slice(tg.indexOf('async function trafficOffer'), tg.indexOf('// ---------- „Šobrīd palīdz'));
    ok(off.includes("trPref('cz.traffic.share', '') !== '') return") && off.includes('czConsentOk()) return') && off.includes('trServerChoice()'), 'atceras arī no konta');
    ok(!tg.includes('function trAskConsent') && !tg.includes('trConsent'), 'uznirstošā jautājuma vairs nav');
    ok(tg.includes('if (yes) await a.token({ create: true })'), 'ieslēdzot → anonīmā sesija (F1)');
    ok(!tg.includes('setStatus'), 'ziņas nav statusa joslā');
  });
  test('F15: iestatījumu slēdzis iestatījumu augšā, ar paskaidrojumu un skaitītāju', () => {
    const i = html.indexOf('id="settings"'), j = html.indexOf('id="trafficRows"'), k = html.indexOf('id="masterSwitch"');
    ok(i > 0 && k > i && j > k, 'v131: sastrēgumi — otrā grupa pēc „Braukšana” (svarīgākais pirmais)');
    ok(/id="trafficShare"/.test(html) && /id="trHelpersSet"/.test(html) && /id="routeHelpers"/.test(html));
  });
  test('F15: „Šobrīd palīdz” — RPC atdod tikai skaitli, lasīt var bez konta', () => {
    ok(/last_at = now\(\)/.test(sql), 'traffic_report pieraksta laiku');
    const f = new Function(tg.slice(tg.indexOf('function trHelpersText'), tg.indexOf('async function trHelpersLoad')) + '; return trHelpersText;')();
    eq(f(0), 'Šobrīd neviens nepalīdz — esi pirmais, kas palīdz!'); eq(f(1), 'Šobrīd palīdz: 1 braucējs');
    eq(f(12), 'Šobrīd palīdz: 12 braucēji'); eq(f(11), 'Šobrīd palīdz: 11 braucēji'); eq(f(21), 'Šobrīd palīdz: 21 braucējs');
  });
  test('F15: stāvot uz vietas mērījumi netiek veidoti', () => {
    const T = require('../traffic.js'); const C = new T.TrafficCollector();
    const lat0 = 56.95, lng0 = 24.10, cos = Math.cos(lat0 * Math.PI / 180); let t = 0;
    for (let i = 0; i <= 120; i++) C.add({ lat: lat0, lng: lng0 + i * 10 / (111320 * cos), t: t += 1000, kmh: 36, bearing: 90, acc: 5, cls: 3 });
    const before = C.queue.length;
    for (let i = 0; i < 300; i++) C.add({ lat: lat0, lng: lng0 + 1200 / (111320 * cos), t: t += 1000, kmh: 0, bearing: 90, acc: 5, cls: 3 });
    ok(C.queue.length <= before + 1, 'stāvot nav jaunu mērījumu: ' + before + ' → ' + C.queue.length);
  });
}

// ---------- F4: barjeras un privāti ceļi maršrutā ----------
{
  const routeBarriers = G('routeBarriers'), barrierQuery = G('barrierQuery'), barrierAtDestination = G('barrierAtDestination');
  const barrierDetourPoints = G('barrierDetourPoints'), barrierEntryPoint = G('barrierEntryPoint'), nearestOnRoute = G('nearestOnRoute');
  const R = makeRoute([[0, 0], [400, 0], [400, 300]]);           // 700 m: 400 m uz austrumiem, tad 300 m uz ziemeļiem
  const node = (x, y, tags, id = 1) => { const q = LL(x, y); return { type: 'node', id, lat: q.lat, lon: q.lng, tags }; };
  const way = (pts, tags, id = 9) => ({ type: 'way', id, tags, geometry: pts.map(([x, y]) => { const q = LL(x, y); return { lat: q.lat, lon: q.lng }; }) });
  test('F4: barjera uz maršruta līnijas tiek atrasta, 30 m sānis — netiek', () => {
    const b = routeBarriers(R, [node(200, 0, { barrier: 'lift_gate' })]);
    eq(b.length, 1); eq(b[0].kind, 'barrier'); eq(b[0].type, 'lift_gate'); ok(Math.abs(b[0].along - 200) < 1, 'along ' + b[0].along);
    eq(routeBarriers(R, [node(200, 30, { barrier: 'lift_gate' })]).length, 0, '30 m sānis');
    eq(routeBarriers(R, [node(200, 6, { barrier: 'bollard' })]).length, 0, 'stabiņš gar ietvi 6 m sānis');
    eq(routeBarriers(R, [node(200, 0, { barrier: 'kerb' }), node(250, 0, { barrier: 'cycle_barrier' }, 2)]).length, 0, 'apmale u.c. — nav barjera automašīnai');
    for (const t of ['gate', 'swing_gate', 'sliding_gate', 'bollard']) eq(routeBarriers(R, [node(100, 0, { barrier: t })]).length, 1, t);
  });
  test('F4: lift_gate ar access=yes/permissive/destination — netiek', () => {
    for (const v of ['yes', 'permissive', 'destination']) {
      eq(routeBarriers(R, [node(200, 0, { barrier: 'lift_gate', access: v })]).length, 0, 'access=' + v);
      eq(routeBarriers(R, [node(200, 0, { barrier: 'lift_gate', motor_vehicle: v })]).length, 0, 'motor_vehicle=' + v);
      eq(routeBarriers(R, [node(200, 0, { barrier: 'lift_gate', motorcar: v })]).length, 0, 'motorcar=' + v);
    }
    eq(routeBarriers(R, [node(200, 0, { barrier: 'gate', access: 'private' })]).length, 1, 'access=private — barjera');
    eq(routeBarriers(R, [node(200, 0, { barrier: 'gate', access: 'no', motorcar: 'yes' })]).length, 0, 'konkrētākā atzīme svarīgāka');
    eq(routeBarriers(R, [node(200, 0, { barrier: 'entrance' })]).length, 0, 'entrance bez vārtu atzīmes');
    eq(routeBarriers(R, [node(200, 0, { barrier: 'entrance', access: 'private' })]).length, 1, 'entrance ar access=private');
  });
  test('F4: way ar access=private, pa kuru maršruts iet — tiek; šķērsots vai gājēju celiņš — netiek', () => {
    const b = routeBarriers(R, [way([[100, 0], [400, 0]], { highway: 'service', access: 'private' })]);
    eq(b.length, 1); eq(b[0].kind, 'private'); ok(Math.abs(b[0].along - 100) < 6, 'along ' + b[0].along);
    eq(routeBarriers(R, [way([[200, -50], [200, 50]], { highway: 'service', access: 'private' })]).length, 0, 'tikai šķērso');
    eq(routeBarriers(R, [way([[100, 0], [400, 0]], { highway: 'footway', access: 'private' })]).length, 0, 'gājēju celiņš');
    eq(routeBarriers(R, [way([[100, 0], [400, 0]], { highway: 'residential', motor_vehicle: 'no' })]).length, 1, 'motor_vehicle=no');
    eq(routeBarriers(R, [way([[100, 0], [400, 0]], { highway: 'service', access: 'private', motor_vehicle: 'destination' })]).length, 0, 'destination');
    eq(routeBarriers(R, [way([[400, 250], [400, 300], [420, 320]], { highway: 'service', service: 'driveway', access: 'private' })]).length, 0, 'piebrauktuve galamērķī');
  });
  test('F4: barjera pēdējos 30 m pirms galamērķa — netiek', () => {
    eq(routeBarriers(R, [node(400, 280, { barrier: 'lift_gate' })]).length, 0, '20 m līdz galam');
    eq(routeBarriers(R, [node(400, 250, { barrier: 'lift_gate' })]).length, 1, '50 m līdz galam — tiek');
  });
  test('F4: vairāki stabiņi vienā vietā — viens brīdinājums; secība pēc attāluma', () => {
    const b = routeBarriers(R, [node(300, 0, { barrier: 'bollard' }, 3), node(302, 0, { barrier: 'bollard' }, 4), node(100, 0, { barrier: 'gate' }, 5)]);
    eq(b.length, 2); eq(b[0].id, 5); eq(b[1].type, 'bollard');
  });
  test('F4: galamērķis aiz barjeras, ieeja un apbraukšanas punkti', () => {
    const near = routeBarriers(R, [node(400, 200, { barrier: 'lift_gate' })])[0], far = routeBarriers(R, [node(100, 0, { barrier: 'lift_gate' })])[0];
    ok(barrierAtDestination(R, near) && !barrierAtDestination(R, far), 'pie galamērķa ≤ 400 m');
    const e = barrierEntryPoint(R, near), on = nearestOnRoute(R, e.lat, e.lng);
    ok(on.off < 1 && Math.abs(on.along - (near.along - 15)) < 1, 'ieeja 15 m pirms barjeras uz maršruta');
    const v = barrierDetourPoints(R, far);
    eq(v.length, 4);
    for (const p of v) { const d = nearestOnRoute(R, p.lat, p.lng).off; ok(d > 150 && d < 320, 'sānis ' + d); }
  });
  test('F4: „līdz ieejai” — tas pats maršruts, nogriezts pirms barjeras (apbraukšana saglabājas)', () => {
    const routeTruncate = G('routeTruncate');
    const RR = Object.assign(makeRoute([[0, 0], [400, 0], [400, 300]]), { distance: 700, duration: 70,
      steps: [{ maneuver: { type: 'depart' }, _start: 0 }, { maneuver: { type: 'turn', modifier: 'left' }, _start: 1 }, { maneuver: { type: 'arrive' }, _start: 2 }] });
    const t = routeTruncate(RR, 585);
    ok(Math.abs(t.cum[t.cum.length - 1] - 585) < 0.01 && Math.abs(t.distance - 585) < 0.01 && Math.abs(t.duration - 58.5) < 0.01);
    const end = t.coords[t.coords.length - 1], q = P(400, 185);
    ok(Math.abs(end[0] - q[0]) < 1e-7 && Math.abs(end[1] - q[1]) < 1e-7, 'beidzas 585 m');
    eq(t.steps.length, 3); eq(t.steps[2].maneuver.type, 'arrive'); eq(t.steps[2]._start, t.coords.length - 1);
    const app = czAppSrc();
    const i = app.indexOf('function barrierToEntry'), f = app.slice(i, app.indexOf('\n}\n', i));
    ok(/routeTruncate\(r, Math\.max\(0, bar\.along - 15\)\)/.test(f) && !/osrmFetch/.test(f), 'nogriež pašreizējo maršrutu');
  });
  test('F4: Overpass vaicājums — viens visiem maršrutiem, gar līniju', () => {
    const q = barrierQuery([R, makeRoute([[0, 0], [0, 500]])]);
    ok(/^\[out:json\]\[timeout:25\]/.test(q) && /out body geom;$/.test(q));
    eq((q.match(/node\(around:/g) || []).length, 2, 'abi maršruti');
    ok(/way\.w\["access"~"\^\(private\|no\)\$"\]/.test(q) && /lift_gate/.test(q));
    // Taisns 2 km posms ar punktu ik 10 m → vaicājumā tikai gala punkti; līkums saglabājas
    const pts = []; for (let x = 0; x <= 2000; x += 10) pts.push([x, 0]); pts.push([2000, 300]);
    eq(G('routeAroundLine')(makeRoute(pts)).split(',').length, 6, 'vienkāršota līnija: 3 punkti');
    const long = makeRoute([[0, 0], [20000, 0]]), parts = G('routeCheckParts')(long);
    eq(parts.length, 2, 'garš maršruts — sākums un gals');
    ok(Math.abs(parts[0].coords[1][0] - P(3000, 0)[0]) < 1e-6 && Math.abs(parts[1].coords[0][0] - P(17000, 0)[0]) < 1e-6, 'pa 3 km');
    eq(G('routeCheckParts')(R).length, 1, 'īss — viss');
  });
  test('F4: brīdinājums kartītē, nevis setStatus; rezultāts pārbaudīts pret aktuālo maršrutu', () => {
    const app = czAppSrc();
    const i = app.indexOf('// ---------- F4:'), j = app.indexOf('async function selectDestination');
    ok(i > 0 && j > i, 'F4 kods atrasts');
    const f4 = app.slice(i, j);
    ok(!/setStatus/.test(f4), 'F4 kodā nav setStatus');
    ok(/state\.nav\.routes !== routes \|\| state\.nav\.dest !== dest/.test(f4), 'vecs rezultāts nepārraksta jaunu');
    ok(/fetchOverpass\(q, BARRIER_WAIT_MS\)/.test(f4) && /BARRIER_WAIT_MS = 45000/.test(f4) && /timed out/.test(f4), 'Overpass caur fetchOverpass ar taimautu');
    ok(/catch \{ return; \}/.test(f4), 'Overpass neatbild — klusi');
    ok(/barriersForPreview\(routes, dest\)/.test(app) && !/barriersForPreview/.test(app.slice(app.indexOf('async function reroute'), app.indexOf('// Testa režīmā'))), 'tikai priekšskatījumā, ne reroute');
    for (const fn of ['function cancelPreview', 'function endNav']) { const k = app.indexOf(fn); ok(/clearBarriers\(\)/.test(app.slice(k, app.indexOf('\n}\n', k))), fn + ' aizvāc marķierus'); }
    const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
    ok(/id="routeTraffic"[^\n]*\n\s*<div class="route-barrier" id="routeBarrier" hidden><\/div>/.test(html), '#routeBarrier pie #routeTraffic');
    ok(/redirect\.js/.test(fs.readFileSync(path.join(__dirname, '..', 'index-gl.html'), 'utf8')), 'index-gl.html — pāradresācija (B16)');
  });
}

// ---------- F7: ātruma ierobežojums bez maršruta ----------
{
  const decideSpeedLimit = G('decideSpeedLimit'), isOverspeed = G('isOverspeed'), SpeedLimitHold = G('SpeedLimitHold'), speedSignKind = G('speedSignKind');
  const sp = (x, y, n, face) => sign(x, y, `regulatory--maximum-speed-limit-${n}--g1`, face, 'speed');
  const run = (st, from, to, y = 0, h = 90, step = 20) => { for (let x = from; h === 90 ? x <= to : x >= to; x += h === 90 ? step : -step) drive(st, x, y, h); };
  test('F7: pēc zīmes 30 garām pabraukšanas ierobežojums paliek 30 arī 300 m tālāk', () => {
    roadIndex.setSegments(road(-200, 0, 900, 0, 'A'), COVER);
    const st = store(); st.add(sp(100, -7, 30, 270));
    run(st, 0, 60);
    eq(st.speedMemory(), null, 'pirms zīmes — vēl nav');
    run(st, 80, 420);
    ok(st.speedMemory() && st.speedMemory().limit === 30, 'pēc 300 m: ' + JSON.stringify(st.speedMemory() && st.speedMemory().limit));
    const r = decideSpeedLimit({ sign: st.speedMemory().limit, osm: { limit: 50 }, urban: true });
    eq(r.limit, 30); eq(r.source, 'sign'); eq(r.approx, false);
  });
  test('F7: nogriežoties uz citu ceļu, iepriekšējā zīme vairs nav spēkā; taisni (cits kartes fragments) — paliek', () => {
    roadIndex.setSegments([...road(-200, 0, 500, 0, 'A'), ...road(500, 0, 900, 0, 'A2'), ...road(500, 0, 500, 400, 'B')], COVER);
    const st = store(); st.signZoneAt = () => null;           // valsts bez zīmes darbības zonas datiem (K1 — sk. 10.12 testus)
    st.add(sp(100, -7, 30, 270));
    run(st, 0, 480);
    ok(st.speedMemory() && st.speedMemory().limit === 30, 'uz A');
    run(st, 520, 700);
    ok(st.speedMemory() && st.speedMemory().limit === 30, 'taisni uz A2 — paliek');
    const st2 = store(); st2.signZoneAt = () => null; st2.add(sp(100, -7, 30, 270));
    run(st2, 0, 480);
    ok(st2.speedMemory() && st2.speedMemory().limit === 30, 'pirms nogriešanās');
    drive(st2, 500, 30, 0);
    ok(st2.speedMemory(), 'viens mērījums citā ceļā (iespējams GPS lēciens) — vēl paliek');
    for (let y = 50; y <= 200; y += 20) drive(st2, 500, y, 0);
    eq(st2.speedMemory(), null, 'nogriezies uz B');
  });
  test('F7: pretējā virziena zīme neietekmē; ierobežojuma beigas un jauna zīme', () => {
    roadIndex.setSegments(road(-200, 0, 900, 0, 'A'), COVER);
    const st = store(); st.add(sp(100, 7, 30, 90));          // otrā pusē, skatās uz austrumiem (braucējiem uz rietumiem)
    run(st, 0, 400);
    eq(st.speedMemory(), null, 'pretējā virziena zīme');
    const st2 = store(); st2.add(sp(100, -7, 30, 270)); st2.add(sign(300, -7, 'regulatory--end-of-maximum-speed-limit-30--g1', 270, 'other'));
    run(st2, 0, 200); ok(st2.speedMemory() && st2.speedMemory().limit === 30);
    run(st2, 220, 420); eq(st2.speedMemory(), null, 'pēc beigu zīmes');
    const st3 = store(); st3.add(sp(100, -7, 30, 270)); st3.add(sp(300, -7, 70, 270));
    run(st3, 0, 420); eq(st3.speedMemory().limit, 70, 'jaunā zīme');
    const gen = sp(100, -7, 30, 270); gen.wayStart = true;  // lietotnes uzlikta OSM ceļa sākuma zīme — nav fiziska zīme
    const st4 = store(); st4.add(gen); run(st4, 0, 300); eq(st4.speedMemory(), null, 'wayStart neņem');
  });
  test('F7: apdzīvotas vietas zīme nosaka noklusējumu un atceļ iepriekšējo zīmi', () => {
    roadIndex.setSegments(road(-200, 0, 900, 0, 'A'), COVER);
    const st = store(); st.add(sp(100, -7, 70, 270)); st.add(sign(300, -7, 'information--end-of-built-up-area--g1', 270, 'other'));
    run(st, 0, 420);
    eq(st.speedMemory(), null); ok(st.settlement && st.settlement.urban === false, 'ārpus apdzīvotas vietas');
    eq(speedSignKind({ value: 'information--built-up-area--g1', cat: 'other' }).kind, 'urban');
    eq(speedSignKind({ cat: 'other', kind: 'city', title: 'Apdzīvotas vietas sākums' }).kind, 'urban');
    eq(speedSignKind({ value: 'information--built-up-area--g2', cat: 'other' }).kind, 'urban', 'Mapillary g2');
    eq(speedSignKind({ value: 'regulatory--end-of-speed-limit-zone--g1', cat: 'other' }).kind, 'end');
    eq(speedSignKind(Object.assign({ value: 'information--living-street--g1', cat: 'other' }, LL(0, 0))).limit, 20, 'dzīvojamā zona (Rīga — LV noklusējums)');
    eq(speedSignKind({ value: 'information--living-street--g1', cat: 'other', lat: 52.52, lng: 13.405 }), null, 'Berlīnē (nepārbaudīta valsts) — skaitli neminē');
    eq(speedSignKind({ value: 'information--end-of-living-street--g1', cat: 'other' }).kind, 'end');
    eq(speedSignKind({ value: 'regulatory--no-entry--g1', cat: 'other' }), null);
  });
  test('F7: nav zīmes un OSM maxspeed → 50 ~ (pilsēta) / 90 ~ (ārpus) — Latvijā; nepārbaudītā valstī — neminē (K2)', () => {
    const LVD = G('slDefaultsAt')(56.95, 24.1);
    eq(JSON.stringify(LVD), JSON.stringify({ urban: 50, rural: 90, living: 20 }), 'LV noklusējumi no valstu datiem');
    const u = decideSpeedLimit({ urban: true, cls: 'primary', defaults: LVD }); eq(u.limit, 50); eq(u.approx, true); eq(u.source, 'default');
    const r = decideSpeedLimit({ urban: false, cls: 'primary', defaults: LVD }); eq(r.limit, 90); eq(r.approx, true);
    eq(decideSpeedLimit({ cls: 'minor', defaults: LVD }).limit, 50, 'nezināms, maza iela → 50');
    eq(decideSpeedLimit({ cls: 'primary', defaults: LVD }), null, 'nezināms, liels ceļš → nerāda');
    const o = decideSpeedLimit({ osm: { limit: 70 }, urban: true, defaults: LVD }); eq(o.limit, 70); eq(o.source, 'osm'); eq(o.approx, false);
    const i = decideSpeedLimit({ osm: { limit: 50, implicit: true } }); eq(i.limit, 50); eq(i.approx, true, 'LV:urban — aptuveni');
    eq(decideSpeedLimit({ living: true, defaults: LVD }).limit, 20);
    // K2: nepārbaudīta valsts (Berlīne, Ņujorka, okeāns) — noklusējuma nav
    eq(G('slDefaultsAt')(52.52, 13.405), null, 'Berlīne — nav pārbaudīta'); eq(G('slDefaultsAt')(40, -40), null, 'okeāns');
    eq(decideSpeedLimit({ urban: true, cls: 'minor', defaults: null }), null, 'nezināma valsts — 50 neminē');
    eq(decideSpeedLimit({ osm: { limit: 100 }, defaults: null }).limit, 100, 'OSM tiešā vērtība — visur');
  });
  test('B4: uzticamības atzīme — uz kā balstīts ātruma ierobežojums (basis, verified, skaidrojums)', () => {
    const LVD = G('slDefaultsAt')(56.95, 24.1), X = G('speedLimitExplain'), K = G('speedLimitKey');
    const b = o => { const r = decideSpeedLimit(o); return r && r.basis; };
    eq(b({ sign: 50 }), 'sign'); eq(b({ osm: { limit: 70 } }), 'osm'); eq(b({ osm: { limit: 50, implicit: true } }), 'osm-type');
    eq(b({ living: true, defaults: LVD }), 'living'); eq(b({ urban: true, defaults: LVD }), 'urban'); eq(b({ urban: false, defaults: LVD }), 'rural');
    eq(b({ cls: 'minor', defaults: LVD }), 'class');
    eq(decideSpeedLimit({ sign: 50, signVerified: true }).verified, true, 'pārbaudīta zīme');
    eq(decideSpeedLimit({ sign: 50, signVerified: true, signApprox: true }).verified, undefined, 'aptuvena nekad nav „pārbaudīta”');
    eq(decideSpeedLimit({ sign: 50 }).verified, undefined, 'parasta zīme — bez ķekša');
    eq(X(decideSpeedLimit({ urban: true, defaults: LVD }), 'CSN 101'), 'Aptuveni: apdzīvotā vietā — likumā noteiktais (CSN 101); zīme nav zināma');
    eq(X(decideSpeedLimit({ sign: 50, signVerified: true })), 'Pārbaudīta zīme');
    eq(X(decideSpeedLimit({ osm: { limit: 70 } })), 'Pēc ceļa datiem (OpenStreetMap)');
    ok(X(decideSpeedLimit({ sign: 50, signApprox: true })).includes('aptuveni'), 'nedroša vienība — aptuveni');
    eq(X(null), '');
    ok(K(decideSpeedLimit({ urban: true, defaults: LVD })) !== K(decideSpeedLimit({ urban: false, defaults: { urban: 50, rural: 50 } })), 'atslēga mainās ar pamatu');
    // Skaidrojums parādās tikai stāvot; aptuvenam — „≈” un svītrota mala; pārbaudītai — ķeksis
    const app = czAppSrc(), css = fs.readFileSync(path.join(__dirname, '..', 'style-gl.css'), 'utf8');
    ok(/function speedLimitTap\(\) \{[\s\S]{0,200}kmh >= 3\) return false;/.exec(app), 'skaidrojums tikai stāvot');
    ok(css.includes(".speedo-limit.approx::after { content: '≈'") && css.includes(".speedo-limit.verified::after { content: '✓'") && /\.speedo-limit\.approx \{[^}]*dashed/.exec(css), 'CSS: ≈, ✓, svītrota mala');
    ok(/id="limitBadge"[^>]*role="button" tabindex="0"/.exec(fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8')), 'ātruma aplis — pieejams ar tastatūru / ekrāna lasītāju');
    // K2: OSM valstu tipi tikai no pārbaudītas valsts datiem
    const pm = G('parseMaxspeed');
    eq(pm('LV:urban'), 50); eq(pm('LV:rural'), 90); eq(pm('LV:living_street'), 20);
    eq(pm('DE:rural'), null, 'DE:rural — nav pārbaudīts, neminē (agrāk 90 — nepareizi, DE ir 100)'); eq(pm('urban'), null); eq(pm('motorway'), null);
    eq(pm('30 mph'), 48, 'mph → km/h'); eq(pm('none'), null, 'bez ierobežojuma (autobāns) — nav skaitļa'); eq(pm('50'), 50);
  });
  test('K1: ātruma zīmes skaitlis valsts vienībā — Ņujorka / Londona mph, Rīga km/h; nezināma vienība — tikai aptuveni', () => {
    const k = G('slSignKmh');
    eq(JSON.stringify(k(30, 40.7128, -74.006)), JSON.stringify({ kmh: 48, unitKnown: true }), 'Ņujorka: 30 mph = 48 km/h');
    eq(JSON.stringify(k(30, 51.5074, -0.1278)), JSON.stringify({ kmh: 48, unitKnown: true }), 'Londona: 30 mph');
    eq(JSON.stringify(k(50, 56.95, 24.1)), JSON.stringify({ kmh: 50, unitKnown: true }), 'Rīga: 50 km/h — nemainīts');
    eq(JSON.stringify(k(80, 52.52, 13.405)), JSON.stringify({ kmh: 80, unitKnown: true }), 'Berlīne km/h');
    eq(k(30, 40, -40).unitKnown, false, 'okeāns / robežas nav — vienība nezināma');
    // Zīme ar nezināmu vienību → ierobežojums aptuvens → par pārsniegšanu nebrīdina
    const sk = speedSignKind({ cat: 'speed', value: 'regulatory--maximum-speed-limit-30--g1', limit: 30, unitKnown: false, lat: 40, lng: -40 });
    eq(sk.approx, true); eq(isOverspeed(40, decideSpeedLimit({ sign: sk.limit, signApprox: sk.approx })), false, 'nebrīdina');
    // Ņujorka: zīme 30 (mph) = 48 km/h; braucot 40 km/h (25 mph) — NEbrīdina (agrāk — brīdināja)
    const ny = speedSignKind({ cat: 'speed', value: 'regulatory--maximum-speed-limit-30--g1', lat: 40.7128, lng: -74.006 });
    eq(ny.limit, 48); eq(isOverspeed(40, decideSpeedLimit({ sign: ny.limit, signApprox: ny.approx })), false, '40 km/h pie 30 mph — atļauts');
    eq(isOverspeed(60, decideSpeedLimit({ sign: ny.limit, signApprox: ny.approx })), true, '60 km/h (37 mph) pie 30 mph — pārsniegts');
    eq(G('czSpeedUnit')(G('czCountryAt')(40.7128, -74.006), 'auto'), 'mph', 'spidometrs Ņujorkā — mph');
  });
  test('F7: pārsniegšana — 75 pie 50 → brīdina; ātrums nav zināms → nē', () => {
    eq(isOverspeed(75, { limit: 50 }), true); eq(isOverspeed(75, { limit: 50, approx: true }), false, 'v128: aptuvens (noklusējums) — nebrīdina');
    eq(isOverspeed(null, { limit: 50 }), false); eq(isOverspeed(53, { limit: 50 }), false, '+3 pielaide');
    eq(isOverspeed(75, { limit: 50 }, false), false, 'brīdinājums izslēgts'); eq(isOverspeed(75, null), false);
  });
  test('F7: aizture pret mirgošanu — ~5 s vai ~100 m', () => {
    const h = new SpeedLimitHold(), a = LL(0, 0), b = LL(50, 0), c = LL(160, 0);
    eq(h.update({ limit: 50 }, 0, a.lat, a.lng).limit, 50);
    eq(h.update(null, 3000, b.lat, b.lng).limit, 50, '3 s, 50 m — vēl rāda');
    eq(h.update(null, 6000, b.lat, b.lng), null, 'pēc 5 s');
    h.update({ limit: 30 }, 7000, a.lat, a.lng);
    eq(h.update(null, 8000, c.lat, c.lng), null, 'pēc 100 m');
  });
  test('F7: updateLimit strādā bez navigācijas, testa ātrums no iestatījumiem, notikumi', () => {
    const app = czAppSrc();
    const fn = name => { const i = app.indexOf('function ' + name + '('); return app.slice(i, app.indexOf('\n}\n', i)); };
    const ul = fn('updateLimit'), rs = fn('resolveSpeedLimit');
    ok(/resolveSpeedLimit\(\)/.test(ul) && !/state\.nav\.active/.test(ul), 'updateLimit nav atkarīgs no navigācijas');
    ok(/isOverspeed\(state\.me\.speedKmh, res, state\.warn\)/.test(ul) && /speedHold\.update/.test(ul));
    ok(/'speedlimitchange'/.test(ul) && /'overspeed'/.test(ul) && !/setStatus/.test(ul + rs), 'notikumi, nav setStatus');
    ok(/signs\.speedMemory/.test(rs) && /signs\.routeSpeedSign\(state\.nav\.along\)/.test(rs) && /decideSpeedLimit/.test(rs));
    ok(/onFix\(la, lo, state\.testSpeed, hd, 300\)/.test(app), 'klikšķis — testa ātrums un kurss');
    ok(/LIMIT_MATCH_M = 20/.test(app) && /\["maxspeed:type"\]/.test(app) && /"living_street"/.test(app));
    ok(/classList\.toggle\('has-limit'/.test(ul), 'nākamās zīmes kartīte neaizsedz plāksnīti');
    const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
    ok(/id="testSpeed"/.test(html) && /class="speedo-unit"/.test(html) && /speedlimit\.js\?v=/.test(html));
  });
}

// ---------- F9: ziņas nav paslēptas aiz atvērta loga ----------
{
  const ui = fs.readFileSync(path.join(__dirname, '..', 'rides-ui.js'), 'utf8');
  const app = czAppSrc();
  const fnOf = (src, name) => { const i = src.indexOf('function ' + name + '('); return i < 0 ? '' : src.slice(i, src.indexOf('\n}\n', i)); };
  test('F9: maksājumu kartītēs (connect / checkout) kļūdas kartītē, nevis setStatus', () => {
    const drv = fnOf(ui, 'ridesPayDriverCard'), pas = fnOf(ui, 'ridesPassengerPay');
    ok(drv && !/setStatus/.test(drv), 'ridesPayDriverCard bez setStatus');
    ok(/ridesSay\('connect', msg, 'Ieraksti savu e-pastu\.'/.test(drv) && /aria-invalid/.test(drv) && /email\.focus\(\)/.test(drv), 'e-pasta kļūda pie lauka, fokuss');
    ok(/removeAttribute\('aria-invalid'\); ridesSay\('connect', msg, ''\)/.test(drv), 'sāk rakstīt — ziņa pazūd');
    ok(/Neizdevās atvērt pieslēgšanu/.test(drv) && /email, msg\);/.test(drv) && /if \(!email\) box\.append\(msg\)/.test(drv), 'ziņa zem e-pasta lauka (vai pie pogas)');
    ok(pas && !/setStatus/.test(pas) && /ridesSay\('pay:' \+ o\.id, msg, err\.message \|\| 'Neizdevās atvērt maksājumu\.'\)/.test(pas), 'maksājuma kļūda kartītē (F11)');
  });
  test('F9: ziņa kartītē saglabājas pēc loga pārzīmēšanas', () => {
    const c = {};
    const R = { cardMsg: null };
    const fakeEl = () => ({ textContent: '', className: '', hidden: true, scrollIntoView() {} });
    const say = new Function('rides', fnOf(ui, 'ridesSay') + '\n}; return ridesSay;')(R);
    const el = fakeEl();
    say('connect', el, 'Ieraksti savu e-pastu.', true, true);
    eq(el.hidden, false); eq(el.className, 'r-msg bad'); eq(R.cardMsg.connect.text, 'Ieraksti savu e-pastu.');
    say('connect', el, ''); eq(el.hidden, true); eq(R.cardMsg.connect, undefined);
  });
  test('F9: step() pogas, „Brauciens pabeigts”, publicēts, saskaņots, Stripe atgriešanās — uznirstošā ziņa', () => {
    const card = fnOf(ui, 'ridesMyOfferCard');
    ok(card && !/setStatus/.test(card), 'ridesMyOfferCard (step) bez setStatus');
    ok(/ridesToast\(rideErrorText\(err\), true\)/.test(card) && /ridesToast\('Brauciens pabeigts\. Paldies!'\)/.test(card));
    ok(/ridesToast\('Pieprasījums publicēts — šoferi to redz\.'\)/.test(ui) && /ridesToast\('Brauciens saskaņots!'\)/.test(ui));
    const ret = fnOf(ui, 'ridesPayReturn');
    ok(ret && !/setStatus/.test(ret) && ret.indexOf('ridesOpen(true)') < ret.indexOf('ridesToast(msg'), 'ridesPayReturn: logs atveras, ziņa virs tā');
    ok(/if \(rides\.open\) ridesToast\(msg\)/.test(ui), 'jaunumi atvērtā logā — uznirstoši');
    eq((ui.match(/setStatus\(/g) || []).length, 1, 'rides-ui.js: palicis tikai v91 „Paņemšu” (ziņa jau kartītē); jaunumi aizvērtam logam — czToast (v123)');
  });
  test('F9: testa slēdzis, Mapillary atslēga (vienreiz), maršruts neatrasts — czToast', () => {
    ok(/czToast\(state\.testMode \?/.test(app) && !/setStatus\(state\.testMode/.test(app), 'testa slēdzis');
    ok(/if \(!state\.mlyBadShown\) \{ state\.mlyBadShown = true; czToast\('Mapillary atslēga nav derīga/.test(app) && !/setStatus\('Mapillary atslēga/.test(app), 'Mapillary — vienreiz');
    ok(/czToast\(down \? 'Maršruta serveri šobrīd neatbild — pamēģini pēc brīža\.' : 'Maršrutu neizdevās atrast\. Pamēģini vēlreiz\.', true\)/.test(app) && !/setStatus\('Maršrutu neizdevās/.test(app), 'maršruts — czToast; A4: serveris neatbild ≠ maršruta nav');
    // F2: onGpsError un startGps ziņas tagad iet caur vienu gpsShow() izsaukumu (5 → 4)
    const left = (app.match(/setStatus\([^)]*\)/g) || []).filter(x => !/^setStatus\(text(, force = false)?\)$/.test(x));
    // A07: +2 — kartes ielādes kļūdas (MapLibre modulis neielādējās / nav WebGL2) arī ir kartes statuss
    eq(left.length, 5, 'app-gl.js: tikai kartes statuss (zīmju skaits, GPS problēma, centrēšana, karte neielādējās ×2; „GPS darbojas” vairs nerāda — v123): ' + left.join(' | '));
  });
}

// ---------- F11: „Maksāt ar karti” tikai, ja šoferis pieslēdzis maksājumus ----------
{
  const ui = fs.readFileSync(path.join(__dirname, '..', 'rides-ui.js'), 'utf8');
  const fn = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'functions', 'ride-pay', 'index.ts'), 'utf8');
  const fnOf = (src, name) => { const i = src.indexOf('function ' + name + '('); return i < 0 ? '' : src.slice(i, src.indexOf('\n}\n', i)); };
  test('F11: poga paslēpta, ja šoferis nav gatavs', () => {
    const pas = fnOf(ui, 'ridesPassengerPay');
    const i = pas.indexOf('if (drvOk === false)'), j = pas.indexOf('\n', i);
    ok(i > 0, 'skaidras naudas zars');
    const branch = pas.slice(i, j);
    ok(/Šoferis pieņem tikai skaidru naudu/.test(branch) && !/ridesTestNote|r-pay-btn/.test(branch), 'skaidrā nauda — bez pogas un testa kartes teksta');
    ok(/return rEl\('div', \{ class: 'r-pay-wrap' \}, box, msg\)/.test(branch), 'ziņa (409) paliek kartītē');
    ok(pas.indexOf('if (drvOk === false)') < pas.indexOf("text: 'Maksāt ar karti'") && /Pārbaudu kartes maksājumus…/.test(pas), 'kamēr nav zināms — poga nav redzama');
    ok(/err\.status === 409 && \/Šoferis\/\.test\(err\.message \|\| ''\)\) \{ rides\.payDrvOk\[o\.id\] = false; ridesRender\(true\)/.test(pas), '409 → pārslēdzas uz skaidru naudu');
    ok(/rides\.payDrvOk = Object\.assign\(\{\}, rides\.payDrvOk, j\.drv \|\| \{\}\)/.test(fnOf(ui, 'ridesPayRefresh')), 'klients saglabā drv');
    ok(/rides\.payDrvOk = \{\}; rides\.payDrvTries = \{\}/.test(ui), 'iziešanā no konta notīra');
    const st = fn.slice(fn.indexOf("case 'status'"), fn.indexOf("case 'refund'"));
    ok(st.includes('await driverAcctFor(uid, o.id, db).catch(() => undefined)') && /driverAccount\(acct\)/.test(st) && /ownerOk\(acct, a\.owner, o\.driver_id\)/.test(st), 'serveris: šofera konts (driverAcctFor) + Stripe gatavība + īpašnieks');
    // Audits 21.12 Nr. 18: šofera konta ID — tikai ar servisa atslēgu (ride_driver_acct_srv), ar pasažiera pieteikšanos — tikai, ja Nr. 61 vēl nav
    const da = fn.slice(fn.indexOf('async function driverAcctFor'), fn.indexOf('// Statusa pieraksts (rpc/ride_payment_mark'));
    ok(da.includes("sdb('rpc/ride_driver_acct_srv', { method: 'POST', body: JSON.stringify({ oid, p_user_id: uid }) })") && da.includes('ride_driver_acct_srv\\(/.test(')
      && (fn.match(/rpc\/ride_driver_acct'/g) || []).length === 1 && fn.includes('const id = await driverAcctFor(uid, oid, db);'), 'serveris: šofera konts caur ride_driver_acct_srv (servisa atslēga), vecais — tikai rezerve');
    const na = new Function(require('module').stripTypeScriptTypes(fn.match(/const noAcct = [^\n]*/)[0]) + '\nreturn noAcct;')();
    ok(na('No such destination: acct_1AbC23dEfG') === 'No such destination: acct_…' && (fn.match(/'Stripe: ' \+ noAcct\(/g) || []).length === 2, 'Stripe kļūdā klientam nav šofera acct_… (pārskats)');
    ok(/o\.request\.user_id !== uid/.test(st) && /json\(\{ pay: out, drv,/.test(st) && !/drv\[o\.id\] = acct/.test(st), 'tikai pasažierim, tikai true/false');
  });
}

// ---------- F13: brauciena kopsavilkums, vērtējumi, ziņošana, vēsture ----------
test('F13: pēc „pabeigts” abi redz kopsavilkumu; otrreiz vērtēt nevar; vidējais; vēsture abām lomām', async () => {
  const S = G('LocalRideStore'), pending = G('rideSummaryPending'), rt = G('rideRatingText'), pt = G('ridePayText');
  const mem = { d: {}, getItem(k) { return this.d[k] ?? null; }, setItem(k, v) { this.d[k] = v; } };
  const pas = new S(mem, 'k'); await pas.saveProfile({ name: 'Anna' });
  const drv = new S(mem, 'k'); drv.id = 'drv'; await drv.saveProfile({ name: 'Jānis', car: 'Zils VW' });
  const req = { from_lat: 56.95, from_lng: 24.10, to_lat: 56.96, to_lng: 24.20, from_name: 'Centrs', to_name: 'Āgenskalns', seats: 1, note: '' };
  const r = await pas.createRequest({ ...req, depart_at: new Date().toISOString() });
  await drv.offer(r.id, { eta_min: 3, price_cents: 450 });
  const o = (await pas.offersFor(r.id))[0];
  await pas.respond(o.id, 'accepted');
  let err = null; try { await pas.rate(o.id, 5); } catch (e) { err = e; }
  ok(err && /pabeigtu/.test(err.message), 'pirms pabeigšanas vērtēt nevar');
  await drv.driverUpdate(o.id, { trip: 'onboard' }); await drv.driverUpdate(o.id, { trip: 'done' });
  eq((await pas.myRequests()).length, 0); eq((await drv.myOffers()).length, 0, 'aktīvajos vairs nav');
  // kopsavilkums abiem
  const hp = await pas.myHistory(), hd = await drv.myHistory();
  eq(hp.length, 1); eq(hp[0].role, 'passenger'); eq(hp[0].status, 'done'); eq(hp[0].other_name, 'Jānis'); eq(hp[0].other_car, 'Zils VW'); eq(hp[0].price_cents, 450);
  eq(hd.length, 1); eq(hd[0].role, 'driver'); eq(hd[0].other_name, 'Anna'); eq(hd[0].other_id, pas.id);
  eq(pending(hp, []).length, 1, 'pasažierim kopsavilkums'); eq(pending(hd, [], 'driver').length, 1, 'šoferim kopsavilkums');
  eq(pending(hp, [o.id]).length, 0, 'aizvērts — vairs nerāda'); eq(pending(hd, [], 'passenger').length, 0, 'lomas filtrs');
  eq(pending(hp, [], null, Date.now() + 4 * 86400000).length, 0, 'pēc 3 dienām pats vairs nerāda');
  eq(pt(hp[0]), 'Skaidrā naudā vai nav samaksāts'); eq(pt(hp[0], { paid: true }), 'Samaksāts ar karti');
  ok(/^↩ Atmaksāts 4,50/.test(pt({ ...hp[0], pay_status: 'refunded', refund_cents: 450 })), pt({ ...hp[0], pay_status: 'refunded', refund_cents: 450 }));
  // vērtējumi
  await pas.rate(o.id, 5, '  Lielisks šoferis ');
  err = null; try { await pas.rate(o.id, 1); } catch (e) { err = e; }
  ok(err && err.code === 'duplicate', 'atkārtots vērtējums noraidīts');
  err = null; try { await drv.rate(o.id, 9); } catch (e) { err = e; }
  ok(err && /1 līdz 5/.test(err.message), 'zvaigznes 1–5');
  await drv.rate(o.id, 4);
  const stranger = new S(mem, 'k'); stranger.id = 'x';
  err = null; try { await stranger.rate(o.id, 1); } catch (e) { err = e; }
  ok(err && /dalībnieks/.test(err.message), 'svešais vērtēt nevar');
  eq((await pas.myRating(o.id)).comment, 'Lielisks šoferis');
  const hp2 = await pas.myHistory();
  eq(hp2[0].my_stars, 5); eq(pending(hp2, []).length, 0, 'novērtēts — kopsavilkums vairs nav jārāda');
  // otrs brauciens ar to pašu šoferi → vidējais
  const r2 = await pas.createRequest({ ...req, depart_at: new Date(Date.now() + 60000).toISOString() });
  await drv.offer(r2.id, { eta_min: 2 }); const o2 = (await pas.offersFor(r2.id))[0];
  await pas.respond(o2.id, 'accepted'); await drv.driverUpdate(o2.id, { trip: 'onboard' }); await drv.driverUpdate(o2.id, { trip: 'done' });
  await pas.rate(o2.id, 4);
  const sum = await pas.ratingSummary(['drv', pas.id, 'nav']);
  eq(sum.drv.avg, 4.5); eq(sum.drv.count, 2); eq(sum.drv.rides, 2); eq(sum[pas.id].avg, 4); eq(sum.nav.count, 0);
  eq(rt(sum.drv), '★ 4,5 · 2 braucieni'); eq(rt({ avg: 4.66, count: 12, rides: 21 }), '★ 4,7 · 21 brauciens'); eq(rt(null), 'Vēl nav vērtējumu'); eq(rt(sum.nav), 'Vēl nav vērtējumu');
  // atcelts brauciens: vēsturē abām lomām kā „atcelts”, vērtēt nevar, ziņot var
  const r3 = await pas.createRequest({ ...req, depart_at: new Date(Date.now() + 120000).toISOString() });
  await drv.offer(r3.id, { eta_min: 2 }); const o3 = (await pas.offersFor(r3.id))[0];
  await pas.respond(o3.id, 'accepted'); await drv.cancelOffer(o3.id);
  await pas.setRequestStatus(r3.id, 'cancelled');
  const r4 = await pas.createRequest({ ...req, depart_at: new Date(Date.now() + 180000).toISOString() });
  await pas.setRequestStatus(r4.id, 'cancelled');
  const hp3 = await pas.myHistory(), hd3 = await drv.myHistory();
  eq(hp3.map(h => h.status).join(), 'cancelled,cancelled,done,done', 'jaunākie augšā'); eq(hp3[0].offer_id, null, 'neviens nepieņēma');
  eq(hd3.map(h => h.role + ':' + h.status).join(), 'driver:cancelled,driver:done,driver:done');
  err = null; try { await pas.rate(o3.id, 1); } catch (e) { err = e; }
  ok(err && /pabeigtu/.test(err.message), 'atceltu nevērtē');
  await pas.reportUser(o3.id, 'no_show', 'Neatbrauca');
  ok((await pas.myHistory()).find(h => h.offer_id === o3.id).reported, 'ziņojums saglabājies');
  err = null; try { await pas.reportUser(o3.id, 'nezinams'); } catch (e) { err = e; }
  ok(err && /iemeslu/.test(err.message));
  err = null; try { await stranger.reportUser(o3.id, 'other'); } catch (e) { err = e; }
  ok(err && /dalībnieks/.test(err.message), 'svešais ziņot nevar');
});

test('F13: UI — kopsavilkums, vēsture, ziņas kartītē (nevis statusa joslā), SQL drošība', () => {
  const ui = fs.readFileSync(path.join(__dirname, '..', 'rides-ui.js'), 'utf8');
  const sql = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'rides-9-ratings.sql'), 'utf8');
  const fnOf = (src, name) => { const i = src.indexOf('function ' + name + '('); return i < 0 ? '' : src.slice(i, src.indexOf('\n}\n', i)); };
  for (const f of ['ridesSummaryCard', 'ridesRateForm', 'ridesReportForm', 'ridesHistoryView', 'ridesHistoryLoad']) {
    ok(fnOf(ui, f), f); ok(!/setStatus\(/.test(fnOf(ui, f)), f + ' — bez setStatus');
  }
  ok(/rideSummaryPending\(rides\.history, rides\.summarySeen, 'passenger'\)/.test(fnOf(ui, 'ridesNeedView')), 'pasažierim kopsavilkums augšā');
  ok(/rideSummaryPending\(rides\.history, rides\.summarySeen, 'driver'\)/.test(fnOf(ui, 'ridesDriveView')), 'šoferim kopsavilkums augšā');
  ok(/ridesHistoryAddLocal\(rideHistoryFromOffer\(o, r, 'driver'/.test(fnOf(ui, 'ridesMyOfferCard')), 'šoferim uzreiz pēc „pabeigts”');
  ok(/'aria-label': n \+ \(n === 1 \? ' zvaigzne' : ' zvaigznes'\) \+ ' no 5'/.test(fnOf(ui, 'ridesStars')), 'zvaigznes ar aria-label');
  ok(/ridesCardMsg\('rate:'/.test(fnOf(ui, 'ridesRateForm')) && /ridesCardMsg\('report:'/.test(fnOf(ui, 'ridesReportForm')), 'ziņas kartītē');
  ok(/'cz\.rides\.summarySeen'/.test(ui) && /slice\(-50\)/.test(fnOf(ui, 'ridesSummarySeen')), 'aizvērtie localStorage');
  ok(/rides\.historyView, rides\.historyOpen/.test(fnOf(ui, 'ridesViewSig')), 'ridesViewSig ietver jauno stāvokli');
  ok(/Mani braucieni/.test(fnOf(ui, 'ridesAccountBar')), '„Mani braucieni” joslā');
  ok(/rideRatingText\(sum\)/.test(fnOf(ui, 'ridesPerson')) && /o\.driver_id\),/.test(fnOf(ui, 'ridesRequestCard')), 'vērtējums piedāvājuma kartītē');
  ok(!/create table if not exists public\.reports\b/.test(sql) && /public\.user_reports/.test(sql), 'tabula user_reports');
  const claim = sql.slice(sql.indexOf('function public.account_transfer_claim'), sql.indexOf('function public.delete_my_account'));
  ok(/update ride_ratings set rater_id = me where rater_id = src/.test(claim) && /update ride_ratings set rated_id = me/.test(claim)
     && /update user_reports set reporter_id = me/.test(claim) && /update user_reports set reported_id = me/.test(claim), 'pārcelšana pārceļ vērtējumus un ziņojumus');
  ok(claim.indexOf('update ride_ratings') < claim.indexOf('delete from auth.users'), 'pirms anonīmā konta dzēšanas');
  const del = sql.slice(sql.indexOf('function public.delete_my_account'));
  ok(/delete from ride_ratings where rater_id = me or rated_id = me/.test(del) && /delete from user_reports where reporter_id = me/.test(del), 'konta dzēšana');
  ok(!/service_role/.test(sql));
});

// ---------- F2: atrašanās vieta liegta — saprotama ziņa, instrukcijas, bez tehniskā teksta ----------
{
  const app = czAppSrc();
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const fnOf = (src, name) => { const i = src.indexOf('function ' + name + '('); return i < 0 ? '' : src.slice(i, src.indexOf('\n}\n', i)); };
  test('F2: liegta atrašanās vieta → latviska ziņa, „Kā ieslēgt?”, ziņu nepārraksta; zīmju skaits tikai ar ?dev=1', () => {
    // ziņu teksti un kļūdu kodi (izpilda gpsKind + GPS_TEXT atsevišķā kontekstā, kā onGpsError)
    const c = vm.createContext({});
    vm.runInContext(app.slice(app.indexOf('const GPS_TEXT'), app.indexOf('// Ziņa statusa joslā')), c);
    const txt = code => vm.runInContext(`GPS_TEXT[gpsKind({ code: ${code} })]`, c);
    eq(txt(1), 'Atrašanās vieta nav atļauta. Ieslēdz to pārlūka iestatījumos.');
    eq(txt(2), 'Neizdevās noteikt atrašanās vietu. Pārbaudi, vai ierīcē ir ieslēgta atrašanās vieta (GPS).');
    eq(txt(3), 'Atrašanās vietu neizdevās noteikt laikā. Mēģinām vēlreiz…');
    eq(vm.runInContext('GPS_TEXT.unsupported', c), 'Šis pārlūks neatbalsta atrašanās vietas noteikšanu.');
    // bloķēšana: setStatus bez force neko nemaina
    const el = { textContent: 'x' }, c2 = vm.createContext({ $: () => el });
    vm.runInContext(app.slice(app.indexOf('let statusLock'), app.indexOf('// F2/F6: izstrādātāja režīms')), c2);
    vm.runInContext("statusLock = true; setStatus('Zīmes: 5'); ", c2); eq(el.textContent, 'x', 'bloķēts');
    vm.runInContext("setStatus('GPS', true)", c2); eq(el.textContent, 'GPS', 'force');
    vm.runInContext("statusLock = false; setStatus('Zīmes: 5')", c2); eq(el.textContent, 'Zīmes: 5');
    const show = fnOf(app, 'gpsShow');
    ok(/statusLock = kind === 'denied' \|\| kind === 'unsupported'/.test(show) && /\$\('gpsHelpBtn'\)\.hidden = kind !== 'denied'/.test(show), 'liegts → bloķē un rāda pogu');
    ok(/if \(state\.nav\.active \|\| !CZ_DEV\) return;/.test(fnOf(app, 'showCounts')), 'zīmju skaits tikai ?dev=1');
    ok(/gpsClear\(\)/.test(fnOf(app, 'onPosition')) && /syncBottombar\(\)/.test(fnOf(app, 'onPosition')) && !/GPS darbojas/.test(fnOf(app, 'onPosition')), 'vieta → ziņa un josla pazūd (v123: bez „GPS darbojas”)');
    ok(/kind === 'timeout' && !gpsRetryTimer/.test(fnOf(app, 'onGpsError')) && /startGps\(\)/.test(fnOf(app, 'onGpsError')), 'TIMEOUT → mēģina vēlreiz');
    const perm = fnOf(app, 'gpsWatchPermission');
    ok(/!navigator\.permissions/.test(perm) && /st\.onchange/.test(perm) && /gpsClear\(\); startGps\(\);/.test(perm) && /\.catch\(/.test(perm), 'permissions onchange (ja ir)');
    ok(/if \(gpsState === 'denied'\) \{ openGpsHelp\(\); return; \}/.test(app), 'poga „Es” liegtā stāvoklī atver instrukcijas');
    ok(/czToast\('Atrašanās vieta joprojām nav atļauta/.test(fnOf(app, 'gpsRetry')), '„Mēģināt vēlreiz” — ja joprojām liegts, czToast');
    ok(/id="gpsHelpBtn"[^>]*hidden>Kā ieslēgt\?/.test(html) && /id="gpsSheet" class="sheet/.test(html) && /id="gpsRetry"[^>]*>Mēģināt vēlreiz/.test(html), 'HTML: poga, logs');
    for (const d of ['android', 'ios', 'desktop']) ok(html.includes(`data-dev="${d}"`), 'instrukcija ' + d);
    ok(/redirect\.js/.test(fs.readFileSync(path.join(__dirname, '..', 'index-gl.html'), 'utf8')), 'index-gl.html — pāradresācija (B16)');
  });
}

// ---------- F3: meklēšanas rezultāti latviski ----------
test('F3: Photon ar lang=default; Latvijā valsti nerāda, ārzemēs — latviski; drošības tabula', () => {
  const P = require('../places.js');
  const app = czAppSrc();
  eq(P.PHOTON_LANG, 'default', 'lang=lv serveris neatbalsta (400)');
  ok(app.includes('&lang=${photonLang()}') && app.includes("cachedJson(photonLang() === 'en' ? 'photon-en' : 'photon-lv'"), 'meklēšanas pieprasījums ar lang + kešatmiņa pa valodām (V2)');
  ok(P.buildPhotonPlacesUrl('fuel', 56.95, 24.1, 5).includes('&lang=default'), 'vietas tuvumā arī latviski');
  const F = (props, c = [24.1, 56.95]) => P.photonSearchItem({ properties: props, geometry: { coordinates: c } });
  const tur = F({ name: 'Turība', street: 'Elijas iela', city: 'Rīga', country: 'Latvija', countrycode: 'LV' });
  eq(tur.name, 'Turība'); eq(tur.sub, 'Elijas iela, Rīga');
  const riga = F({ name: 'Rīga', country: 'Latvija', countrycode: 'LV' });
  eq(riga.name, 'Rīga'); eq(riga.sub, '', 'bez „Latvija”');
  const ogreEn = F({ name: 'Ogre', country: 'Latvia', countrycode: 'LV' });
  eq(ogreEn.sub, '', 'arī angliskā „Latvia” nerādās');
  const rigaEn = F({ name: 'Brīvības iela 1', city: 'Riga', country: 'Latvia', countrycode: 'LV' });
  eq(rigaEn.sub, 'Rīga', 'drošības tabula: Riga → Rīga');
  const tal = F({ name: 'Tallinn', country: 'Eesti', countrycode: 'EE' });
  eq(tal.sub, 'Igaunija', 'ārzemēs valsts latviski');
  eq(F({ name: 'X', country: 'Ísland', countrycode: 'IS' }).sub, 'Islande', 'nezināma valsts — nosaukums lietotnes valodā (Intl), ne vietējā');
  eq(F({ name: 'X', country: 'Ísland' }).sub, 'Ísland', 'bez valsts koda — kā atnāk');
  eq(F({ street: 'Elijas iela', housenumber: '17', city: 'Rīga', countrycode: 'LV' }).name, 'Elijas iela 17');
});

// ---------- Meklēšana 1 (24.12.2026): kārtība pēc nosaukuma atbilstības un tuvuma lietotājam (search.js) ----------
test('Meklēšana 1: atbilstošs nosaukums un tuvākā vieta augšā; nevis „Latvija vienmēr augšā”', () => {
  const S = require('../search.js');
  const R = { lat: 56.95, lng: 24.11 }, LON = { lat: 51.51, lng: -0.13 };
  const it = (name, lat, lng, sub = '') => ({ name, sub, lat, lng });
  const names = (items, q, o) => S.searchRank(items, q, o).map(x => x.name + (x.sub ? ' / ' + x.sub : ''));
  eq(S.searchFold('Ērgļi, Pāvilosta-Ž'), 'ergli pavilosta z');
  eq(S.searchTokMatch('22', '22a'), 0, 'mājas numurs 22 ≠ 22A');
  eq(S.searchTokMatch('pavari', 'pavaru'), 2, 'celms: pavāri / pavāru');
  eq(S.searchTokMatch('doms', 'doma'), 0, 'īsiem vārdiem celmu neņem');
  // Reālie gadījumi no meklēšanas testa (Photon secība → lietotnes secība)
  eq(names([it('Inchcape', 56.3, -2.38), it('Inchcape Lane', 36.4, -94.2), it('Inchcape Motors', 56.96, 24.12, 'Skanstes iela 4A')], 'Inchcape', R)[0],
    'Inchcape Motors / Skanstes iela 4A', 'Rīgā tuvais autosalons, nevis klints Skotijā');
  eq(names([it('Hilton', 52.33, -0.18), it('Hilton', 52.87, -1.6), it('Hilton London Paddington', 51.516, -0.175)], 'Hilton', LON)[0],
    'Hilton London Paddington', 'Londonā — viesnīca Londonā, nevis ciems 90 km attālumā');
  eq(names([it('Pāvilostas iela', 56.98, 23.95), it('Pāvilosta', 56.89, 21.19)], 'Pāvilosta', R)[0], 'Pāvilosta', 'tieša sakritība pirms tuvas ielas ar līdzīgu nosaukumu');
  eq(names([it('MIITA', 56.65, 23.7), it('MiiT Coffee', 56.95, 24.12)], 'Miit', R)[0], 'MiiT Coffee', 'vesels vārds pirms vārda sākuma');
  eq(names([it('Daugavpils teātris', 55.87, 26.52, 'Rīgas iela 22A'), it('Rīgas iela 22', 55.87, 26.52, 'Daugavpils')], 'Rīgas iela 22 Daugavpils', R)[0],
    'Rīgas iela 22 / Daugavpils', 'adrese: 22, nevis 22A');
  // Tā pati „Lidl” atbilde: no Rīgas augšā Rīga, no Londonas — Londona (atrašanās vieta, ne valsts)
  const lidl = [it('Lidl', 51.5, -0.1, 'London'), it('Lidl', 56.96, 24.13, 'Rīga'), it('Lidl', 52.52, 13.4, 'Berlin')];
  eq(names(lidl, 'Lidl', R)[0], 'Lidl / Rīga'); eq(names(lidl, 'Lidl', LON)[0], 'Lidl / London');
  eq(names(lidl, 'Lidl', { lat: 52.5, lng: 13.4 })[0], 'Lidl / Berlin', 'Vācijā — Vācija');
  // Bez centra un vienlīdzīgām vietām — servera secība; ievade netiek mainīta
  eq(names(lidl, 'Lidl', null).join('|'), 'Lidl / London|Lidl / Rīga|Lidl / Berlin');
  const before = lidl.map(x => x.sub).join('|'); S.searchRank(lidl, 'Lidl', R); eq(lidl.map(x => x.sub).join('|'), before, 'ievades masīvs netiek mainīts');
  eq(S.searchRank([], 'x', R).length, 0); eq(S.searchRank(null, 'x', R).length, 0);
  // Lietotnē: abos ceļos (rakstot un „Meklēt”) pirms attēlošanas; centrs — atrašanās vieta vai kartes centrs
  const app = czAppSrc();
  const rs = app.slice(app.indexOf('async function runSearch('), app.indexOf('function showResults('));
  ok(rs.indexOf('items = searchRank(items, q, searchOrigin());') > rs.indexOf('if (seq !== searchSeq) return;') && rs.indexOf('items = searchRank(') < rs.indexOf('lastResults = items'),
    'kārtība pēc abiem ceļiem, pirms saraksta');
  ok(/function searchOrigin\(\) \{ return state\.me \|\| \(typeof map !== 'undefined' && map \? \{ lat: map\.getCenter\(\)\.lat, lng: map\.getCenter\(\)\.lng \} : null\); \}/.test(app), 'centrs: es / kartes centrs');
  const h = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  ok(h.indexOf('src="search.js?v=') > 0 && h.indexOf('src="search.js?v=') < h.indexOf('src="app-gl.js?v='), 'search.js pirms app-gl.js');
});
test('Meklēšana 1: 156 saglabāti vaicājumi — vairāk pareizo 1. vietā, neviens nepasliktinās; ārzemēs tuvās vietas augšā', () => {
  const r = require('./search-eval.js').evaluate();
  const a = r.after, b = r.before;
  ok((a.lv.typing.first || 0) >= 101, 'Latvijā rakstot ≥ 101 / 134 pirmajā vietā (pirms: ' + (b.lv.typing.first || 0) + '), ir ' + (a.lv.typing.first || 0));
  eq(a.abroad.typing.first || 0, 22, 'ārzemēs (Londona, Berlīne, Tallina, Varšava) — tuvā vieta augšā 22 / 22');
  const rank = { first: 3, lower: 2, wrong: 1, empty: 0 };
  const worse = a.rows.filter((x, i) => rank[x.typing.st] < rank[b.rows[i].typing.st] || rank[x.enter.st] < rank[b.rows[i].enter.st]).map(x => x.q);
  eq(worse.join(', '), '', 'neviens vaicājums nav sliktāks kā pirms');
});

// ---------- Meklēšana 2 (24.12.2026): Nominatim pēc „Meklēt” arī tad, ja Photon nedod labu tuvu atbildi ----------
test('Meklēšana 2: vietas veida vārdi nav obligāti; Nominatim, ja Photon nav laba tuva; kirilica; apvienošana bez dublikātiem', () => {
  const S = require('../search.js'), P = require('../places.js');
  const R = { lat: 56.95, lng: 24.11 };
  const it = (name, lat, lng, extra = {}) => Object.assign({ name, sub: '', lat, lng }, extra);
  // Hotel Bergs: Photon — „Bergs Hotel” Azerbaidžānā; Nominatim — „Bergs” Rīgā (OSM nosaukumā nav vārda „Hotel”)
  const ph = [it('Bergs Hotel', 41.1, 47.0), it('Hotel Bergschlößchen', 51.6, 10.6)];
  ok(S.searchNeedsNominatim('Hotel Bergs', ph, R), 'Photon nav labas tuvas atbildes → jautā Nominatim');
  const nm = [it('Bergs', 56.958, 24.122, { sub: 'Elizabetes iela 83/85, Rīga', kind: 'tourism=hotel' })];
  eq(S.searchRank(S.searchMerge(ph, nm), 'Hotel Bergs', R)[0].name, 'Bergs', 'Rīgas „Bergs” augšā, nevis Azerbaidžāna');
  eq(S.searchMatchScore('Benu aptieka', it('Benu', 56.97, 24.15, { kind: 'amenity=pharmacy' })), 5, '„aptieka” nav obligāta nosaukumā (vietas veids — aptieka)');
  eq(S.searchMatchScore('Benu aptieka', it('Farma Balt aptieka', 56.95, 24.1, { sub: 'Emīlijas Benjamiņas iela 3' })), 0, 'tikai „aptieka” — neatbilst (Benu nav ne nosaukumā, ne adresē)');
  ok(S.searchNeedsNominatim('Benu aptieka', [it('Benu', 57.42, 27.05)], R), 'Benu tikai Alūksnē (180 km) → jautā arī Nominatim');
  ok(!S.searchNeedsNominatim('Lidl', [it('Lidl', 56.96, 24.13)], R), 'labs tuvs rezultāts → Nominatim nejautā');
  ok(!S.searchNeedsNominatim('Lidl', [it('Lidl', 51.5, -0.1)], { lat: 51.51, lng: -0.13 }), 'Londonā tas pats');
  eq(S.searchMatchScore('aptieka', it('Aptieka', 56.9, 24.1)), 5, 'ja vaicājums ir tikai veida vārds — vērtē pēc tā');
  // Kirilica: vienmēr Nominatim; nosaukums citās valodās (namedetails) → latviskā vieta augšā
  ok(S.searchHasCyrillic('Юрмала') && !S.searchHasCyrillic('Jūrmala'));
  ok(S.searchNeedsNominatim('Юрмала', [it('Юрмала', 55.5, 38.2)], R), 'kirilica — Nominatim arī ar Photon rezultātiem');
  const jur = it('Jūrmala', 56.968, 23.77, { alt: ['Юрмала', 'Jurmala'] });
  eq(S.searchRank(S.searchMerge([it('Юрмала', 55.5, 38.2)], [jur]), 'Юрмала', R)[0].name, 'Jūrmala', 'Jūrmala, nevis ciems Krievijā');
  // Apvienošana: tas pats OSM objekts vai tas pats nosaukums ≤ 150 m — vienreiz (Photon versija paliek)
  const a = it('Rīgas Doms', 56.9491, 24.1045, { osm: 'W123', sub: 'Herdera laukums 6' }), b = it('Rīgas Doms', 56.9492, 24.1046, { osm: 'W123' });
  const c = it('Rīgas Doms', 56.9496, 24.1050, { osm: 'N9' }), d = it('Rīgas Doms', 56.96, 24.13, { osm: 'N10' });
  const m = S.searchMerge([a], [b, c, d]);
  eq(m.length, 2, 'tas pats id un tas pats nosaukums 50 m attālumā — dublikāti; 2 km — cita vieta'); ok(m[0] === a && m[1] === d);
  eq(S.searchMerge(null, null).length, 0);
  // Pārskats 24.12: dublikātam saglabā otras versijas nosaukumus citās valodās (Photon „Jūrmala” + Nominatim „Юрмала” → atrod)
  const pj = it('Jūrmala', 56.968, 23.77, { osm: 'R13048' }), mj = S.searchMerge([pj], [it('Jūrmala', 56.968, 23.77, { osm: 'R13048', alt: ['Юрмала'] })]);
  eq(mj.length, 1); eq((mj[0].alt || []).join('|'), 'Юрмала'); ok(!pj.alt, 'ievade netiek mainīta'); eq(S.searchMatchScore('Юрмала', mj[0]), 5);
  // „Meklēt” pēc ieteikumiem: saraksts no atmiņas tikai, ja tas jau no „Meklēt” vai tam nevajag Nominatim; Photon atbildēja — Nominatim ≤ 3 s
  ok(czAppSrc().includes("if (q === lastQuery && lastResults.length && (lastEnter || !searchNeedsNominatim(q, lastResults, searchOrigin()))) showResults(lastResults); else runSearch(q, true);")
    && czAppSrc().includes('lastResults = items; lastQuery = q; lastEnter = enter;') && czAppSrc().includes('NOMINATIM_WITH_PHOTON_MS = 3000'), 'rakstot iegūtie ieteikumi ≠ „Meklēt” rezultāts');
  // OSM id abos avotos vienā pierakstā
  eq(P.photonSearchItem({ properties: { name: 'X', osm_type: 'W', osm_id: 123 }, geometry: { coordinates: [24, 56] } }).osm, 'W123');
  const app = czAppSrc();
  const ni = vm.runInNewContext('(' + app.slice(app.indexOf('function nominatimItem('), app.indexOf('async function searchNominatim(')) + ')');
  const r = ni({ lat: '56.97', lon: '23.77', name: 'Jūrmala', osm_type: 'relation', osm_id: 13048, display_name: 'Jūrmala, Latvija', address: { city: 'Jūrmala' },
    namedetails: { name: 'Jūrmala', 'name:ru': 'Юрмала', 'name:en': 'Jurmala' } });
  eq(r.osm, 'R13048'); eq(r.alt.join('|'), 'Юрмала|Jurmala', 'citu valodu nosaukumi (bez paša nosaukuma)');
  eq(ni({ lat: '1', lon: '2', display_name: 'X, Y' }).alt.length, 0, 'bez namedetails — tukšs');
  ok(app.includes('&addressdetails=1&namedetails=1&extratags=1&limit=6') && app.includes("cachedJson('nominatim4', "), 'pieprasījums ar namedetails (+ extratags — darba laiki 2. posms); jauns kešatmiņas nosaukums');
  // runSearch: tikai pēc „Meklēt”; Photon kļūda / tukšs — kā agrāk; Nominatim kļūda — paliek Photon rezultāti
  const rs = app.slice(app.indexOf('async function runSearch('), app.indexOf('function showResults('));
  ok(rs.includes('if (ph && ph.length && !searchNeedsNominatim(q, ph, searchOrigin())) items = ph;')
    && rs.includes("catch { items = ph || []; if (!ph) down = 'all'; }") && rs.includes('if (ph && ph.length && items !== ph) items = searchMerge(ph, items);')
    && rs.indexOf('searchNeedsNominatim') < rs.indexOf('} else {'), 'Nominatim lēmums tikai „Meklēt” zarā; apvienošana; kļūdas gadījumā — Photon');
});
test('Meklēšana 2: 156 saglabāti vaicājumi — „Meklēt” ≥ 110 / 134 pirmajā vietā; krievu vaicājumi atrod Latvijas vietas', () => {
  const r = require('./search-eval.js').evaluate();
  const a = r.after, b = r.before;
  ok((a.lv.enter.first || 0) >= 110, '„Meklēt” Latvijā ≥ 110 / 134 (pirms: ' + (b.lv.enter.first || 0) + '), ir ' + (a.lv.enter.first || 0));
  eq(a.abroad.enter.first || 0, 22, 'ārzemēs 22 / 22');
  for (const q of ['Юрмала', 'Даугавпилс', 'Домский собор', 'Hotel Bergs', 'Avalon Hotel', 'ARS poliklīnika', 'Benu aptieka'])
    eq(a.rows.find(x => x.q === q).enter.st, 'first', q);
});

// ---------- Meklēšana 3 (24.12.2026): mūsu nakts OSM dati galamērķa meklēšanā (names_*.json) ----------
test('Meklēšana 3: nosaukumu rādītājs, stingra atbilstība, drukas kļūda, vietas veids; nekad virs tiešas sakritības', async () => {
  const S = require('../search.js');
  const R = { lat: 56.95, lng: 24.11 };
  const row = (name, cat, lat, lng, id, addr = '') => [name, cat, lat, lng, id, addr];
  const rows = [row('3 Pavāru restorāns', 'food', 56.947, 24.106, 'N1', 'Torņa iela 4'), row('Akropole Rīga', 'shopping', 56.93, 24.18, 'W2', 'Latgales iela 257'),
    row('Promenāde', 'coffee', 56.97, 23.8, 'N3', 'Pludmales iela 21A'), row('Bergs', 'hotel', 56.958, 24.122, 'W4', 'Elizabetes iela 83/85'),
    row('Bergs', 'shopping', 56.955, 24.12, 'W5', 'Elizabetes iela 20'), row('Kafejnīca Ogrē', 'coffee', 56.82, 24.6, 'N6')];
  eq(S.searchLocal('3 pavāri', rows, R).map(x => x.name).join('|'), '3 Pavāru restorāns', 'celms: pavāri / pavāru');
  eq(S.searchLocal('Akropolle', rows, R).map(x => x.name).join('|'), 'Akropole Rīga', 'viena burta kļūda');
  eq(S.searchLocal('Kult Kafe', rows, R).length, 0, 'tikai „kafe” — nekas (agrākā prototipa kļūda: kafejnīca Ogrē)');
  eq(S.searchLocal('alfa', rows, R).length, 0); eq(S.searchLocal('', rows, R).length, 0); eq(S.searchLocal('x', null, R).length, 0);
  const b = S.searchLocal('Hotel Bergs', rows, R);
  eq(b[0].osm + ' ' + b[0].sub, 'W4 Elizabetes iela 83/85', 'viesnīca „Bergs” pirms veikala „Bergs”');
  ok(b[0].local === true && b[0].cat === 'hotel');
  eq(S.searchLocal('aptieka', Array.from({ length: 20 }, (_, i) => row('Aptieka ' + i, 'pharmacy', 56.95 + i / 100, 24.1, 'N' + i)), R).length, S.SEARCH_LOCAL_LIMIT, 'ne vairāk kā 5');
  // Vietas veida vārds: jāatbilst veidam (Photon kind / mūsu kategorija), citādi ne augstāk par 3
  eq(S.searchMatchScore('Promenade Hotel', { name: 'Promenāde', sub: '', cat: 'coffee' }), 3, 'kafejnīca „Promenāde” ≠ „Promenade Hotel”');
  eq(S.searchMatchScore('Promenade Hotel', { name: 'Promenāde', sub: '', cat: 'hotel' }), 5);
  eq(S.searchMatchScore('Hotel Bergs', { name: 'Bergs Hotel', sub: '' }), 5, 'vārdu secība nav svarīga');
  const ph = [{ name: 'Promenade Hotel', sub: 'Vecā ostmala 40, Liepāja', lat: 56.51, lng: 21.01, kind: 'tourism=hotel', osm: 'W9' }];
  eq(S.searchRank(S.searchMerge(ph, S.searchLocal('Promenade Hotel', rows, R)), 'Promenade Hotel', R)[0].name, 'Promenade Hotel', 'tieša Photon sakritība virs vietējās daļējas');
  eq(S.searchMerge([{ name: 'Bergs', lat: 56.958, lng: 24.122, osm: 'W4' }], b).map(x => x.osm).join('|'), 'W4|W5', 'tas pats OSM objekts no Photon un nakts datiem — vienreiz');
  eq(S.searchTokMatch('akropolle', 'akropole'), 1); eq(S.searchTokMatch('alfa', 'alfas'), 2); eq(S.searchTokMatch('rimi', 'rimo'), 0, 'īsiem vārdiem drukas kļūdu nepieļauj');
  eq(S.searchTokMatch('hypermarket', 'hyper'), 2); eq(S.searchTokMatch('22', '22a'), 0);
  // Pārskats 24.12: „Rīgas” / „Rīga” (galotne ≤ 2 burti); 2 burti nakts datos nemeklē; garš vaicājums — ātri, ≤ 8 vārdi; lauks ≤ 200 zīmes
  eq(S.searchTokMatch('rigas', 'riga'), 2); eq(S.searchTokMatch('doms', 'dom'), 0); eq(S.searchTokMatch('rigaspils', 'riga'), 0);
  eq(S.searchLocal('ak', rows, R).length, 0); eq(S.searchLocal('a k', rows, R).length, 0);
  const many = Array.from({ length: 5000 }, (_, i) => row('Vieta ' + i + ' abc', 'food', 56.9 + i / 1e5, 24.1, 'N' + i));
  const tl = Date.now(); S.searchLocal('abc '.repeat(300), many, R); S.searchLocal('Akropolle', many, R); ok(Date.now() - tl < 400, 'garš vaicājums / 5000 vietu — ātri: ' + (Date.now() - tl) + ' ms');
  eq(S.searchQuery('a b c d e f g h i j k').all.length, S.SEARCH_MAX_TOKENS);
  ok(fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8').includes('placeholder="Kur brauksi? Ievadi galamērķi" maxlength="200" enterkeyhint="search"'), 'lauks ≤ 200 zīmes');
  ok(S.searchEdit1('abcd', 'abdc') && S.searchEdit1('abc', 'abxc') && !S.searchEdit1('abcd', 'axcy'));
  // Nakts datu rīks: katra vieta vienreiz, šūnās, ar adresi; --names-only
  const B = await import('../tools/build-osm-places.mjs');
  const el = (id, tags, lat = 56.95, lon = 24.1) => ({ type: 'node', id, lat, lon, tags });
  const files = new Map([['coffee', new Map([['227_96', [el(1, { name: 'MiiT Coffee', 'addr:street': 'Lāčplēša iela', 'addr:housenumber': '10' }), el(2, { amenity: 'cafe' })]]])],
    ['food', new Map([['227_96', [el(1, { name: 'MiiT Coffee' })]], ['226_96', [{ type: 'way', id: 7, center: { lat: 56.7, lon: 24.1 }, tags: { brand: 'Lidl' } }]]])]]);
  const cells = B.czPlaceNames(files);
  eq(JSON.stringify(cells.get('227_96')), JSON.stringify([['MiiT Coffee', 'coffee', 56.95, 24.1, 'N1', 'Lāčplēša iela 10']]), 'bez nosaukuma — nav; dublikāts no citas kategorijas — nav');
  eq(JSON.stringify(cells.get('226_96')), JSON.stringify([['Lidl', 'food', 56.7, 24.1, 'W7', '']]), 'zīmols, ja nav nosaukuma; ceļam — centrs');
  const bsrc = fs.readFileSync(path.join(__dirname, '..', 'tools', 'build-osm-places.mjs'), 'utf8');
  ok(bsrc.includes("index.names = [...cells.keys()].sort();") && bsrc.includes("'names_' + k + '.json'") && bsrc.includes("process.argv[2] === '--names-only'"), 'names_*.json + index.names; --names-only');
  // Lietotne: 3 × 3 šūnas ap centru, tikai datu valstī; runSearch — paralēli serveriem, ne ilgāk par 400 ms, ne tad, ja serveri neatbild
  const pl = fs.readFileSync(path.join(__dirname, '..', 'places-local.js'), 'utf8');
  const fn = pl.slice(pl.indexOf('async function placesLocalNames('));
  const loaded = [];
  const c = vm.createContext({ Math, Set, Promise, Array, setTimeout,
    placesLocalIndex: async () => ({ country: 'LV', cell: 0.25, names: ['227_96', '227_97', '228_96', '226_95', '230_96'] }),
    czCountryAt: (lat) => (lat > 55.6 && lat < 58.1 ? { code: 'LV' } : { code: 'EE' }),
    placesLocalFile: async (cat, k) => { loaded.push(cat + '_' + k); return { rows: [[k]] }; } });
  vm.runInContext(fn, c);
  const rowsGot = await vm.runInContext('placesLocalNames', c)({ lat: 56.95, lng: 24.11 });
  eq(loaded.join(','), 'names_226_95,names_227_96,names_227_97,names_228_96', 'tikai esošās šūnas 3 × 3 ap 227_96');
  eq(rowsGot.length, 4);
  eq(await vm.runInContext('placesLocalNames', c)({ lat: 59.44, lng: 24.75 }), null, 'Tallinā — nav (dati tikai Latvijai)');
  eq(await vm.runInContext('placesLocalNames', c)(null), null);
  const app = czAppSrc(), rs = app.slice(app.indexOf('async function runSearch('), app.indexOf('function showResults('));
  ok(rs.indexOf("const localP = typeof placesLocalNames === 'function' ? placesLocalNames(searchOrigin()).catch(() => null) : Promise.resolve(null);") < rs.indexOf('if (enter) {'), 'ielāde sākas pirms serveru pieprasījumiem');
  ok(rs.includes('if (!down) {') && rs.includes('rows = await searchLocalWait(localP);') && rs.includes('let rows = null;') && rs.includes('if (rows) items = searchAddLocal(items, q, rows, searchOrigin());')
    && rs.indexOf('searchAddLocal(items') < rs.indexOf('items = searchRank('), 'pievieno pirms kārtības; serveriem neatbildot — kā agrāk (norāde)');
  eq(S.SEARCH_LOCAL_WAIT_MS, 400);
  const t0 = Date.now(); eq(await S.searchLocalWait(new Promise(() => {})), null); ok(Date.now() - t0 < 1000, 'negaida ilgāk');
  eq(await S.searchLocalWait(Promise.resolve([1])).then(x => x.length), 1);
});
test('Meklēšana 3: 156 saglabāti vaicājumi ar nakts datiem — rakstot ≥ 107, „Meklēt” ≥ 112 / 134; neviens nepasliktinās', () => {
  const r = require('./search-eval.js').evaluate();
  const a = r.after;
  ok((a.lv.typing.first || 0) >= 107, 'rakstot ' + (a.lv.typing.first || 0)); ok((a.lv.enter.first || 0) >= 112, '„Meklēt” ' + (a.lv.enter.first || 0));
  for (const q of ['3 pavāri', 'Origo stāvvieta', 'Promenade Hotel', 'Hotel Bergs']) eq(a.rows.find(x => x.q === q).typing.st, 'first', q + ' (rakstot)');
});

// ---------- Meklēšana 4 (24.12.2026): slēgtas vietas nerāda; teritorijas, būvlaukumi, pieturas — zem īstajām vietām ----------
test('Meklēšana 4: shop=vacant / disused nerāda; landuse / construction / pieturas zem vietām ar to pašu nosaukumu tajā pašā joslā', () => {
  const S = require('../search.js');
  const R = { lat: 56.95, lng: 24.11 }, TLN = { lat: 59.44, lng: 24.75 };
  const it = (name, kind, lat, lng, sub = '') => ({ name, kind, lat, lng, sub });
  const names = (items, q, o) => S.searchRank(items, q, o).map(x => x.name + ' ' + x.kind);
  // Coffee Inn Tērbatas ielā — OSM shop=vacant (kafejnīcas vairs nav)
  eq(names([it('Coffee Inn', 'shop=vacant', 56.9537, 24.1209), it('Coffee inn', 'amenity=cafe', 54.9, 23.9)], 'Coffee Inn', R).join('|'), 'Coffee inn amenity=cafe', 'slēgtā telpa nerādās');
  for (const k of ['shop=vacant', 'amenity=vacant', 'disused:shop=supermarket', 'disused=yes', 'abandoned:amenity=fuel', 'was:shop=convenience'])
    ok(S.searchHidden({ kind: k }), k + ' — nerāda');
  for (const k of ['shop=supermarket', 'amenity=cafe', 'railway=station', 'railway=halt', 'place=village', 'water=lake', '', undefined])
    ok(!S.searchHidden({ kind: k }) && !S.searchKindWeight({ kind: k }), String(k) + ' — parasta vieta');
  // Lidl: noliktavas teritorija (landuse=industrial) Photon augšā → zem veikaliem; Elvi — būvlaukums
  eq(names([it('Lidl', 'landuse=industrial', 56.97, 24.2), it('Lidl', 'shop=supermarket', 56.98, 24.18)], 'Lidl', R)[0], 'Lidl shop=supermarket');
  eq(names([it('Elvi', 'landuse=construction', 56.91, 24.05), it('Elvi', 'shop=convenience', 56.947, 24.12)], 'Elvi', R)[0], 'Elvi shop=convenience');
  eq(names([it('Alfa', 'highway=bus_stop', 56.98, 24.2), it('Alfa', 'railway=tram_stop', 56.98, 24.2), it('Alfa', 'place=locality', 56.98, 24.2)], 'Alfa', R)[0], 'Alfa place=locality');
  // Tikai tajā pašā tuvuma joslā: Tallinā „Viru Keskus” ir tikai teritorija — tā paliek virs tirdzniecības centra Sillamäe (180 km)
  eq(names([it('Viru keskus', 'shop=mall', 59.4, 27.76), it('Viru Keskus', 'landuse=commercial', 59.436, 24.756)], 'Viru Keskus', TLN)[0], 'Viru Keskus landuse=commercial');
  // Atbilstība joprojām svarīgāka: tieša sakritība — pietura — virs daļējas
  eq(names([it('Pāvilostas iela', 'highway=residential', 56.98, 23.95), it('Pāvilosta', 'highway=bus_stop', 56.89, 21.19)], 'Pāvilosta', R)[0], 'Pāvilosta highway=bus_stop');
  eq(S.searchRank([it('X', 'shop=vacant', 1, 1)], 'X', R).length, 0);
});
test('Meklēšana 4: 156 saglabāti vaicājumi — rakstot ≥ 108, „Meklēt” ≥ 113 / 134; Lidl un Elvi — veikals augšā', () => {
  const r = require('./search-eval.js').evaluate();
  ok((r.after.lv.typing.first || 0) >= 108, 'rakstot ' + (r.after.lv.typing.first || 0)); ok((r.after.lv.enter.first || 0) >= 113, '„Meklēt” ' + (r.after.lv.enter.first || 0));
  for (const q of ['Lidl', 'Elvi']) eq(r.after.rows.find(x => x.q === q && !x.abroad).typing.st, 'first', q);
  eq(r.after.rows.find(x => x.q === 'Viru Keskus').typing.st, 'first', 'Viru Keskus (Tallinā tikai teritorija) — joprojām augšā');
  eq(r.after.abroad.typing.first, 22, 'ārzemēs 22 / 22');
});

// ---------- Meklēšana 5 (24.12.2026): kategorijas vārdi → rinda „Atrast tuvumā” ----------
test('Meklēšana 5: tikai kategorijas vārdi (LV / EN / RU, + „tuvumā”) → kategorija; vietas nosaukums — nē', () => {
  const S = require('../search.js'), P = require('../places.js');
  const cases = { 'aptieka': 'pharmacy', 'aptieka tuvumā': 'pharmacy', 'Aptiekas': 'pharmacy', 'аптека': 'pharmacy', 'pharmacy near me': 'pharmacy',
    'degviela': 'fuel', 'degvielas uzpildes stacija': 'fuel', 'DUS': 'fuel', 'ближайшая заправка': 'fuel', 'kafejnīca': 'coffee', 'coffee': 'coffee',
    'restorāns': 'food', 'stāvvieta': 'parking', 'elektroauto uzlāde': 'ev', 'car wash': 'carwash', 'viesnīca': 'hotel', 'hotel': 'hotel',
    'slimnīca': 'medical', 'traumpunkts': 'medical', 'veikals': 'grocery', 'parks': 'park' };
  for (const [q, c] of Object.entries(cases)) eq(S.searchCategory(q), c, q);
  ok(!S.searchNeedsNominatim('аптека', [], { lat: 56.95, lng: 24.11 }) && S.searchNeedsNominatim('Юрмала', [], { lat: 56.95, lng: 24.11 }), 'kategorija (arī kirilicā) — Nominatim nejautā');
  for (const q of ['Benu aptieka', 'Hotel Bergs', 'Kult Kafe', 'Circle K', 'Lidl', 'Рига аптека', 'aptieka degviela', 'tuvumā', '', 'aptieka Brīvības iela 1', 'Virši', 'est'])
    eq(S.searchCategory(q), null, 'nav kategorija: ' + q);
  const ids = P.PLACE_CATEGORIES.map(c => c.id);
  for (const c of Object.keys(S.SEARCH_CATEGORY_WORDS)) ok(ids.includes(c), c + ' — ir „Atrast tuvumā” kategorija');
  for (const words of Object.values(S.SEARCH_CATEGORY_WORDS)) for (const w of words) eq(S.searchTokens(w).length, 1, 'viens vārds: ' + w);
  // Lietotnē: rinda augšā (arī tad, ja serveri neatbild), pieskāriens atver „Atrast tuvumā” šajā kategorijā; teksti tulkojas
  const app = czAppSrc(), rs = app.slice(app.indexOf('async function runSearch('), app.indexOf('function showResults('));
  // 3. slānis (24.12.2026): kategorijas rinda — search.js searchExtras (kopā ar „Pievienot vietu”); uzvedība — testā „Pievienot vietu”
  ok(rs.includes("({ items, down } = searchExtras(items, q, down, typeof czUserPlaceStart === 'function'));") && rs.indexOf('searchExtras(') > rs.indexOf('items = searchRank(')
    && rs.indexOf('searchExtras(') < rs.indexOf('lastResults = items'), 'rinda pēc kārtības, pirms saraksta');
  ok(app.includes("if (it.placeCat || it.addPlace) { (it.addPlace ? czUserPlaceRow : placeCatResult)(btn, it.addPlace ? it : it.placeCat); li.appendChild(btn); ul.appendChild(li); continue; }"), 'showResults — kategorijas rinda');
  const ex = S.searchExtras([{ name: 'x' }], 'aptieka', 'typing', false);
  ok(ex.items[0].placeCat === 'pharmacy' && ex.items.length === 2 && ex.down === null, 'kategorijas rinda augšā, arī serveriem neatbildot (down = null)');
  const pc = app.slice(app.indexOf('function placeCatResult('), app.indexOf('// ---------- Maršruta kartīte: saraušana'));
  ok(pc.includes("openPlaces(); showPlaces(catId);") && pc.includes('<span class="r-sub">Atrast tuvumā</span>') && pc.includes("PLACE_CATEGORIES.find(c => c.id === catId).label"), 'atver kategoriju; teksts no vārdnīcas');
  ok(fs.readFileSync(path.join(__dirname, '..', 'i18n-en.js'), 'utf8').includes('"Atrast tuvumā": "Find nearby"') && fs.readFileSync(path.join(__dirname, '..', 'i18n-ru.js'), 'utf8').includes('"Atrast tuvumā": "Найти рядом"'));
});
test('Meklēšana 5: 156 saglabāti vaicājumi — rakstot ≥ 112, „Meklēt” ≥ 117 / 134; aptieka / degviela → „Atrast tuvumā”', () => {
  const r = require('./search-eval.js').evaluate();
  ok((r.after.lv.typing.first || 0) >= 112, 'rakstot ' + (r.after.lv.typing.first || 0)); ok((r.after.lv.enter.first || 0) >= 117, '„Meklēt” ' + (r.after.lv.enter.first || 0));
  for (const q of ['aptieka', 'aptieka tuvumā', 'аптека', 'degviela', 'degvielas uzpildes stacija']) eq(r.after.rows.find(x => x.q === q).typing.st, 'first', q);
  eq(r.after.abroad.typing.first, 22);
});

// ---------- Privātuma politika 2026-12-24: lietotāju vietas (īpašnieks apstiprināja 24.12 ar 2 izmaiņām) ----------
test('Privātums 2026-12-24: vietu pievienošana — 8., 10., 11. punkts LV/EN/RU, atsaukšana, versija, paziņojums bez jaunas piekrišanas', () => {
  const rd = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8'), A = require(path.join(__dirname, '..', 'auth.js'));
  ok(A.CZ_PRIVACY_VERSION >= '2026-12-24', 'versija ≥ 2026-12-24 (25.12 — piekrišanas plūsma)');
  const c = A.CZ_POLICY_CHANGES.find(x => x.doc === 'privacy' && x.v === '2026-12-24');
  ok(c && c.consent === false && c.material === true, 'paziņojums joslā, bez jaunas piekrišanas (funkcijai — sava piekrišana)');
  const L = { 'privacy.html': ['<li><b>Vietu pievienošana un apstiprināšana.</b>', 'Ja piekrišanu atsauc, tavas neapstiprinātās vietas un tavas atbildes tiek dzēstas, bet apstiprinātās vietas paliek kartē bez saites uz tavu kontu.', '<td>Atbildes par pievienotām vietām</td>', 'tavas pievienotās vietas, kuras jau apstiprinātas, paliek kartē bez saites uz tavu kontu; neapstiprinātās tiek dzēstas;', 'Atbildes laiku glabājam tikai 2 dienas'],
    'privacy-en.html': ['<li><b>Adding and confirming places.</b>', 'If you withdraw consent, your unapproved places and your answers are deleted, while approved places stay on the map without a link to your account.', '<td>Answers about added places</td>', 'places you added that have already been approved stay on the map without a link to your account; unapproved ones are deleted;'],
    'privacy-ru.html': ['<li><b>Добавление и подтверждение мест.</b>', 'Если вы отзовёте согласие, ваши неодобренные места и ваши ответы удаляются, а одобренные места остаются на карте без связи с вашим аккаунтом.', '<td>Ответы о добавленных местах</td>', 'добавленные вами места, которые уже одобрены, остаются на карте без связи с вашим аккаунтом; неодобренные удаляются;'] };
  for (const [f, parts] of Object.entries(L)) {
    const t = rd(f);
    for (const x of parts) ok(t.includes(x), f + ': ' + x.slice(0, 40));
    ok(t.includes(A.CZ_PRIVACY_VERSION + ' · Ceļa Zīmes') && t.includes('<p>2026-12-24 ('), f + ': versija un „Izmaiņas”');
  }
  // Atsaukšana kodā: iestatījumu slēdzis → user_places_forget (SQL tests — user-places-test.sql; pārlūkā — user-places-smoke.js)
  const up = rd('user-places.js');
  ok(up.includes("if (!on) upForgetServer();") && up.includes("reportsApi._rpc('user_places_forget', {})") && up.includes('upForgetServer(true);'), 'atsaucot — serverī dzēš; neizdevies — atkārto');
  ok(rd('supabase/places-1-user.sql').includes('create or replace function public.user_places_forget()'), 'SQL funkcija');
  // RU dialogā — „аккаунт” (kā politikā)
  const ru = rd('i18n-ru.js'), k = '"Vieta, ko pievieno (nosaukums, veids, punkts kartē, adrese)';
  const line = ru.split('\n').find(l => l.startsWith('  ' + k));
  ok(line && line.includes('вместе с вашим аккаунтом') && !line.includes('учётн'), 'RU piekrišanas dialogs — „аккаунт”');
});

// ---------- Meklēšana, 3. slānis (24.12.2026): lietotāju vietas — jautājums uz vietas (neatkarīgā pārskata labojumi) ----------
test('Lietotāju vietas: jautā tikai stāvot ar labu GPS, ne biežāk kā 2 min, ≤ 20 dienā; arī gaidošās citu vietas; nekad divi jautājumi', () => {
  const U = require('../user-places.js');
  const base = { consent: true, off: false, account: true, feature: true, nav: false, busy: false, me: { lat: 56.95, lng: 24.1, speedKmh: 0, accuracy: 12 },
    since: 100000, now: 200000, shownAt: 0, today: 0 };
  ok(U.upCanAsk(base), 'pamata gadījums');
  ok(!U.upCanAsk({ ...base, me: { ...base.me, accuracy: 80 } }), 'GPS > 50 m — nejautā (review M2)');
  ok(!U.upCanAsk({ ...base, me: { ...base.me, accuracy: null } }), 'nav precizitātes — nejautā');
  ok(!U.upCanAsk({ ...base, me: { ...base.me, speedKmh: 12 } }), 'braucot — nejautā');
  ok(!U.upCanAsk({ ...base, now: base.since + 5000 }), 'stāv < 10 s');
  ok(!U.upCanAsk({ ...base, shownAt: base.now - 60000 }) && U.upCanAsk({ ...base, shownAt: base.now - U.UP_GAP_MS }), '< 2 min kopš iepriekšējā');
  ok(!U.upCanAsk({ ...base, today: U.UP_DAY_MAX }), 'dienas maksimums');
  ok(!U.upCanAsk({ ...base, consent: false }) && !U.upCanAsk({ ...base, feature: false }) && !U.upCanAsk({ ...base, account: false }) && !U.upCanAsk({ ...base, busy: true }), 'piekrišana / konts / cits jautājums');
  // Gaidošā citu vieta (no user_places_to_confirm — bez mine) tiek piedāvāta; sava — nē
  const me = { lat: 56.95, lng: 24.1 };
  eq(U.upPick1(me, [{ id: 'p1', lat: 56.9503, lng: 24.1 }], {}, 0).id, 'p1', 'gaidošā citu vieta ≤ 100 m');
  eq(U.upPick1(me, [{ id: 'p2', lat: 56.9503, lng: 24.1, mine: true }], {}, 0), null, 'sava — nē');
  eq(U.upConfCellKey({ lat: 56.95349, lng: 24.10651 }), '56.95,24.11', 'apstiprināšanas šūna 0,01° — ne precīza vieta');
  const src = fs.readFileSync(path.join(__dirname, '..', 'user-places.js'), 'utf8'), sc = fs.readFileSync(path.join(__dirname, '..', 'sign-check.js'), 'utf8');
  ok(src.includes("reportsApi._rpc('user_places_to_confirm'") && src.includes("upFeature() !== true"), 'gaidošās — tikai ar piekrišanu (review H1)');
  ok(src.includes('p_speed_kmh:') && src.includes('p_accuracy:') && src.includes('p_mock:'), 'serverim — ātrums, precizitāte (review M2)');
  ok(sc.includes("document.querySelector('#upPrompt.show')"), 'zīmju pārbaude negaida virs kopienas vietas jautājuma');
  const ar = fs.readFileSync(path.join(__dirname, '..', 'app-reports-gl.js'), 'utf8');
  ok(ar.includes("busy: !!reportsState.prompt || !!document.querySelector('#upPrompt.show')"), 'ziņojuma jautājums — ne virs kopienas vietas jautājuma (re-review 4)');
  ok(src.includes('CZ_STOP_ASK.lastAt = upState.shownAt') && src.includes("CZ_STOP_ASK.lastAt : 0)"), 'kopīga 2 min starpa ar ziņojumu jautājumiem');
  ok(src.includes("{ anon: upFeature() !== true }"), 'meklēšanā bez piekrišanas — bez konta (review L1)');
});

// ---------- Meklēšana, 2. slānis (24.12.2026): Overture Maps vietas — tikai tukšumu aizpildīšanai ----------
test('Overture: filtri (confidence, Foursquare-only, slēgtas, veidi), dublikāti ar OSM un iekšējie, šūnas', async () => {
  const B = await import('../tools/build-overture-places.mjs');
  const r = (o = {}) => Object.assign({ id: '08f1234567890abcdef', name: 'Milda', cat: 'restaurant', conf: 0.9, lat: 56.9468, lon: 24.1105, addr: 'Grēcinieku iela 26', src: ['meta'], status: null }, o);
  ok(B.czOvertureKeep(r()), 'restorāns no Meta ar confidence 0,9');
  for (const [o, why] of [[{ conf: 0.69 }, 'confidence < 0,7'], [{ src: ['Foursquare'] }, 'tikai Foursquare'], [{ src: [] }, 'bez avota'],
    [{ status: 'permanently_closed' }, 'slēgta'], [{ cat: 'lake' }, 'ezers'], [{ cat: 'historic_site' }, 'vēsturiska vieta'], [{ cat: null }, 'bez veida'],
    [{ cat: 'home_service' }, 'pakalpojums mājās'], [{ name: '' }, 'bez nosaukuma'], [{ lat: NaN }, 'bez punkta']])
    ok(!B.czOvertureKeep(r(o)), why);
  ok(!B.czOvertureKeep(r({ src: ['Foursquare', 'meta'] })), 'Foursquare arī kopā ar citu avotu — nē (atribūti var būt no Foursquare, Apache-2.0)');
  for (const n of ['Dārza iela 24', 'Brīvības gatve 372', 'Rīgas iela 22A', '4210101042345', '@kutovski', '***']) ok(!B.czOvertureKeep(r({ name: n })), 'nav vietas nosaukums: ' + n);
  for (const n of ['Kult Kafe', 'Jānis Roze', 'Akropole Alfa', '3 Pavāru restorāns']) ok(B.czOvertureKeep(r({ name: n })), 'vietas nosaukums: ' + n);
  eq(B.czOvertureKind('shopping'), 'shop=yes', 'parasts veikals, ne tirdzniecības centrs');
  eq(B.czOvertureKind('hotel'), 'tourism=hotel'); eq(B.czOvertureKind('pharmacy_and_drug_store'), 'amenity=pharmacy'); eq(B.czOvertureKind('bar'), 'amenity=bar');
  eq(B.czOvertureKind('electronics_store'), 'shop=yes'); eq(B.czOvertureKind('b2b_service'), 'overture=b2b_service');
  // OSM: tas pats / ietverts nosaukums ≤ 120 m → paliek OSM; tālāk vai cits nosaukums → Overture
  const osm = [['Milda', 'food', 56.9469, 24.1106, 'N1', ''], ['3 Pavāru restorāns', 'food', 56.9480, 24.1060, 'N2', '']];
  const recs = [r(), r({ id: 'a1', name: 'Milda', lat: 56.96, lon: 24.13 }), r({ id: 'a2', name: '3 Pavāru', lat: 56.9481, lon: 24.1061 }),
    r({ id: 'b1', name: 'TAKA', cat: 'bar', lat: 56.9590, lon: 24.1430, conf: 0.8 }), r({ id: 'b2', name: 'Taka', cat: 'bar', lat: 56.9592, lon: 24.1432, conf: 0.75 })];
  const { cells, stats, count } = B.czOvertureNames(recs, osm);
  eq(stats.osm, 2, 'Milda un 3 Pavāru — jau OSM'); eq(stats.dup, 1, 'TAKA / Taka 25 m — viena vieta (ticamākā)'); eq(count, 2);
  const rows = [...cells.values()].flat().sort((a, b) => a[0] < b[0] ? -1 : 1);
  eq(JSON.stringify(rows), JSON.stringify([['Milda', 'amenity=restaurant', 56.96, 24.13, 'Oa1', 'Grēcinieku iela 26'], ['TAKA', 'amenity=bar', 56.959, 24.143, 'Ob1', 'Grēcinieku iela 26']]));
  ok(cells.has('227_96'), 'šūna 0,25° kā OSM nosaukumiem');
  eq(B.OVERTURE_MIN_PLACES.LV, 10000, 'ja vietu par maz — vecos datus nepārraksta');
  // Dati repozitorijā: rādītājs, licence, ne Foursquare
  const idx = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'overture-places', 'index.json'), 'utf8'));
  ok(idx.country === 'LV' && idx.cell === 0.25 && idx.release.split('-').length === 3 && idx.count >= 10000 && idx.names.length > 50, 'index.json');
  for (const k of idx.names.slice(0, 5)) ok(fs.existsSync(path.join(__dirname, '..', 'data', 'overture-places', 'names_' + k + '.json')), 'fails ' + k);
  const lic = fs.readFileSync(path.join(__dirname, '..', 'data', 'overture-places', 'LICENSE.txt'), 'utf8');
  ok(lic.includes('Community Data License Agreement - Permissive - Version 2.0') && lic.includes('© Overture Maps Foundation') && lic.includes('Foursquare ieraksti (Apache-2.0) netiek izmantoti'), 'licences teksts');
  const h = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  ok(h.includes('Meklēšanā arī: <a href="data/overture-places/LICENSE.txt" target="_blank" rel="noopener">Overture Maps Foundation</a> (CDLA-Permissive-2.0).'), '„Datu avoti” — Overture un licence');
  // Mēneša darbs: S3 → filtri → saglabā tikai data/overture-places; pēc tam testi
  const wf = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'overture-data.yml'), 'utf8');
  ok(wf.includes("cron: '41 2 22 * *'") && wf.includes(".venv/bin/pip install --quiet 'pyarrow==27.0.0'") && wf.includes('.venv/bin/python tools/overture-extract.py LV lv.ndjson')
    && wf.includes('node tools/build-overture-places.mjs lv.ndjson LV') && wf.includes('git add data/overture-places\n') && wf.includes('gh workflow run tests.yml')
    && wf.includes('group: osm-data'), 'overture-data.yml');
  const py = fs.readFileSync(path.join(__dirname, '..', 'tools', 'overture-extract.py'), 'utf8');
  ok(py.includes("BASE = 'https://overturemaps-us-west-2.s3.us-west-2.amazonaws.com/'") && py.includes("'LV': (20.9, 55.6, 28.3, 58.1)") && py.includes("get('country') == country"), 'tikai publiskā S3 krātuve, Latvijas taisnstūris un adreses valsts');
});
test('Overture meklēšanā: tikai, ja nav labas atbildes ≤ 300 km; nekad virs pilsētas ar tādu pašu nosaukumu', async () => {
  const S = require('../search.js');
  const R = { lat: 56.95, lng: 24.11 };
  const it = (name, lat, lng, kind = '') => ({ name, sub: '', lat, lng, kind });
  const rows = [['OSM kafejnīca', 'coffee', 56.95, 24.11, 'N1', '']];
  Object.defineProperty(rows, 'ov', { value: [['Kult Kafe', 'amenity=cafe', 56.933, 24.074, 'O1', 'Liepājas iela 3B'], ['Liepaja', 'amenity=restaurant', 56.95, 24.12, 'O2', ''],
    ['Vincents', 'amenity=restaurant', 56.955, 24.11, 'O3', 'Elizabetes iela 19']], enumerable: false });
  // Kult Kafe: Photon — tikai kafejnīcas „Kult” Polijā → Overture Rīgā augšā
  let out = S.searchRank(S.searchAddLocal([it('Kult', 52.2, 21.0, 'amenity=cafe'), it('Kult', 50.06, 19.94, 'amenity=cafe')], 'Kult Kafe', rows, R), 'Kult Kafe', R);
  eq(out[0].name + ' ' + out[0].src, 'Kult Kafe overture');
  // Liepāja: Photon dod pilsētu (200 km) → Overture restorānu „Liepaja” Rīgā NEPIEVIENO
  out = S.searchAddLocal([it('Liepāja', 56.51, 21.01, 'place=city')], 'Liepaja', rows, R);
  ok(!out.some(x => x.src === 'overture'), 'pilsēta ir — Overture nevajag');
  // Teritorija / pietura ar to pašu nosaukumu nav „laba atbilde” (Vincents Polyline — rūpniecības teritorija)
  out = S.searchRank(S.searchAddLocal([it('Vincents', 57.07, 24.21, 'landuse=industrial')], 'Vincents', rows, R), 'Vincents', R);
  eq(out[0].src, 'overture', 'teritorija neskaitās');
  ok(S.searchNeedsFill('x', [], R) && !S.searchNeedsFill('Lidl', [it('Lidl', 56.96, 24.13, 'shop=supermarket')], R) && S.searchNeedsFill('Lidl', [it('Lidl', 52.5, 13.4, 'shop=supermarket')], R));
  ok(S.searchNeedsFill('aptieka', [{ placeCat: 'pharmacy' }], R), 'kategorijas rinda nav atbilde');
  eq(S.searchAddLocal([], 'Kult', null, R).length, 0, 'bez nakts datiem — kā agrāk');
  const plain = [['Cits', 'food', 56.95, 24.11, 'N9', '']]; eq(S.searchAddLocal([], 'Milda', plain, R).length, 0, 'bez .ov — tikai OSM');
  // places-local.js: Overture rādītājs no data/overture-places, tās pašas 3 × 3 šūnas, tikai datu valstī
  const pl = fs.readFileSync(path.join(__dirname, '..', 'places-local.js'), 'utf8');
  const loaded = [];
  const c = vm.createContext({ Math, Set, Promise, Array, Object, setTimeout,
    fetch: async u => ({ ok: true, json: async () => (u.startsWith('data/overture-places/index.json') ? { country: 'LV', cell: 0.25, names: ['227_96', '228_97'] } : null) }) });
  vm.runInContext(pl.slice(pl.indexOf('async function placesLocalNames(')).replace(/^let placesOvIdx;.*$/m, 'var placesOvIdx;'), c);
  c.placesLocalIndex = async () => ({ country: 'LV', cell: 0.25, names: ['227_96'] });
  c.czCountryAt = lat => (lat > 55.6 && lat < 58.1 ? { code: 'LV' } : { code: 'EE' });
  c.placesLocalFile = async (cat, k, dir) => { loaded.push(dir + '/' + cat + '_' + k); return { rows: [[dir + k]] }; };
  const got = await vm.runInContext('placesLocalNames', c)({ lat: 56.95, lng: 24.11 });
  eq(loaded.sort().join(','), 'osm-places/names_227_96,overture-places/names_227_96,overture-places/names_228_97');
  eq(got.length, 1, 'OSM rindas'); eq(got.ov.length, 2, 'Overture — .ov'); ok(!Object.keys(got).includes('ov'), '.ov nav uzskaitāms (nemaina rindu skaitu)');
  eq(await vm.runInContext('placesLocalNames', c)({ lat: 59.44, lng: 24.75 }), null, 'Tallinā — nav');
  // Pārskats: OSM rindas negaida Overture ilgāk par 150 ms (Rīgas šūna ~1 MB) — ja Overture vēl nav ielādējies, šoreiz bez tām
  c.placesLocalFile = async (cat, k, dir) => (dir === 'overture-places' ? new Promise(() => {}) : { rows: [[k]] });
  const t0 = Date.now(), slow = await vm.runInContext('placesLocalNames', c)({ lat: 56.95, lng: 24.11 });
  ok(slow && slow.length === 1 && slow.ov.length === 0 && Date.now() - t0 < 500, 'OSM rindas uzreiz, .ov tukšs');
  const app = czAppSrc(), rs = app.slice(app.indexOf('async function runSearch('), app.indexOf('function showResults('));
  ok(rs.includes('if (rows) items = searchAddLocal(items, q, rows, searchOrigin());') && rs.indexOf('searchAddLocal(') < rs.indexOf('items = searchRank('), 'runSearch: pirms kārtības');
});
test('Overture: 156 saglabāti vaicājumi — rakstot ≥ 117, „Meklēt” ≥ 120 / 134; neviens nepasliktinās; Milda, Taka augšā', () => {
  const E = require('./search-eval.js'), r = E.evaluate({ osm: E.AFTER_NO_OVERTURE, ov: E.AFTER });
  ok((r.ov.lv.typing.first || 0) >= 117, 'rakstot ' + r.ov.lv.typing.first + ' (bez Overture ' + r.osm.lv.typing.first + ')');
  ok((r.ov.lv.enter.first || 0) >= 120, '„Meklēt” ' + r.ov.lv.enter.first + ' (bez Overture ' + r.osm.lv.enter.first + ')');
  const rank = { first: 3, lower: 2, wrong: 1, empty: 0 };
  const worse = r.ov.rows.filter((x, i) => rank[x.typing.st] < rank[r.osm.rows[i].typing.st] || rank[x.enter.st] < rank[r.osm.rows[i].enter.st]).map(x => x.q);
  eq(worse.join(', '), '', 'neviens nepasliktinās');
  for (const q of ['Milda restorāns', 'Taka bārs']) eq(r.ov.rows.find(x => x.q === q).enter.st, 'first', q);
  eq(r.ov.abroad.typing.first, 22, 'ārzemēs — kā agrāk (Overture tikai Latvijā)');
});

// ---------- F5: pēc „Atcelt” meklēšanas lauks tukšs ----------
test('F5: cancelPreview notīra lauku, paslēpj ×, aizver ieteikumus, nesāk jaunu meklēšanu', () => {
  const app = czAppSrc();
  const i = app.indexOf('function cancelPreview('), fn = app.slice(i, app.indexOf('\n}\n', i));
  ok(/\$\('searchInput'\)\.value = ''; \$\('clearSearch'\)\.hidden = true; \$\('results'\)\.hidden = true;/.test(fn), 'lauks, ×, saraksts');
  ok(/clearTimeout\(searchTimer\); searchSeq\+\+; lastResults = \[\];/.test(fn), 'gaidošā / nepabeigtā meklēšana atcelta');
  ok(/state\.nav\.dest = null/.test(fn), 'galamērķis notīrīts');
  ok(!/runSearch|searchPhoton|dispatchEvent/.test(fn), 'jauns pieprasījums netiek sūtīts');
  eq((app.match(/cancelPreview\(\)/g) || []).length, 2, 'izsauc tikai × un „Atcelt” (navigācijas sākšana to neizsauc)');
  ok(/\$\('cancelRoute'\)\.addEventListener\('click', cancelPreview\)/.test(app));
});

// ---------- F6: izstrādātāja iestatījumi paslēpti ----------
test('F6: testa režīms un Mapillary atslēga tikai izstrādātājam (?dev=1 / 7 pieskārieni), saglabājas, izslēdzot testa režīms izslēgts', () => {
  const app = czAppSrc();
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const box = html.slice(html.indexOf('<div id="devBox"'), html.indexOf('Izslēgt izstrādātāja režīmu'));
  ok(/<div id="devBox" class="dev-box" hidden>/.test(html), 'bloks pēc noklusējuma paslēpts');
  ok(box.includes('id="testSwitch"') && box.includes('id="testSpeedRow"') && box.includes('id="mlyToken"'), 'abi iestatījumi blokā');
  eq((html.match(/id="testSwitch"/g) || []).length, 1); eq((html.match(/id="mlyToken"/g) || []).length, 1);
  // czDevInit: ?dev=1 saglabā, ?dev=0 dzēš, bez parametra — no localStorage
  const fnOf = n => { const i = app.indexOf('function ' + n + '('); return app.slice(i, app.indexOf('\n}\n', i) + 2); };
  const run = (search, stored, throws) => {
    const mem = { devMode: stored };
    const ls = { getItem: k => { if (throws) throw new Error('x'); return mem[k] ?? null; }, setItem: (k, v) => { if (throws) throw new Error('x'); mem[k] = v; }, removeItem: k => { delete mem[k]; } };
    const c = vm.createContext({ location: { search }, localStorage: ls });
    vm.runInContext(fnOf('czDevInit'), c);
    return [vm.runInContext('czDevInit()', c), mem.devMode ?? null];
  };
  eq(JSON.stringify(run('', undefined)), '[false,null]', 'parasti — izslēgts');
  eq(JSON.stringify(run('?dev=1', undefined)), '[true,"1"]', '?dev=1 ieslēdz un saglabā');
  eq(JSON.stringify(run('', '1')), '[true,"1"]', 'pēc pārlādes bez parametra — joprojām ieslēgts');
  eq(JSON.stringify(run('?x=1&dev=0', '1')), '[false,null]', '?dev=0 izslēdz');
  eq(JSON.stringify(run('?dev=1', undefined, true)), '[true,null]', 'localStorage kļūda — nesalūzt');
  // 7 pieskārieni 3 s laikā; 6 — nekas
  const tapsSrc = fnOf('wireDevTaps');
  const tap = (n, gap) => { let handler, on = 0, t = 0; const c = vm.createContext({ $: () => ({ addEventListener: (e, h) => { handler = h; } }), Date: { now: () => t }, setDevMode: () => { on++; }, get CZ_DEV() { return false; } });
    vm.runInContext(tapsSrc, c); vm.runInContext('wireDevTaps()', c); for (let i = 0; i < n; i++) { t += gap; handler(); } return on; };
  eq(tap(7, 300), 1, '7 ātri pieskārieni → ieslēdz'); eq(tap(6, 300), 0, '6 → nekas'); eq(tap(7, 600), 0, 'pārāk lēni (>3 s) → nekas');
  const apply = fnOf('applyDevMode');
  ok(/\$\('devBox'\)\.hidden = !CZ_DEV/.test(apply) && /state\.testMode = false; \$\('testSwitch'\)\.checked = false; stopSimulation\(\)/.test(apply), 'izslēdzot — testa režīms izslēgts');
  ok(/czToast\(on \? 'Izstrādātāja režīms ieslēgts'/.test(fnOf('setDevMode')) && /localStorage\.removeItem\('devMode'\)/.test(fnOf('setDevMode')), 'paziņojums, saglabāšana');
  ok(/\$\('testSwitch'\)\.checked = state\.testMode;/.test(app), 'testa režīms nesākas ieslēgts');
  ok(/mlyToken: store\.get\('mlyToken', ''\) \|\| mlyPublicToken\(\)/.test(app), 'Mapillary atslēga — kā līdz šim (paslēpta, bet lietota)');
});

// ---------- F12: šoferis redz, ka piedāvājums noraidīts ----------
test('F12: noraidīts / cits šoferis izvēlēts → kartīte 10 min ar „Labi”; SQL responded_at', async () => {
  const S = G('LocalRideStore'), recent = G('rideDeclinedRecent'), txt = G('rideDeclinedText');
  const mem = { d: {}, getItem(k) { return this.d[k] ?? null; }, setItem(k, v) { this.d[k] = v; } };
  const pas = new S(mem, 'k'); await pas.saveProfile({ name: 'Anna' });
  const d1 = new S(mem, 'k'); d1.id = 'd1'; await d1.saveProfile({ name: 'Jānis' });
  const d2 = new S(mem, 'k'); d2.id = 'd2'; await d2.saveProfile({ name: 'Pēteris' });
  const d3 = new S(mem, 'k'); d3.id = 'd3'; await d3.saveProfile({ name: 'Ilze' });
  const req = { from_lat: 56.95, from_lng: 24.1, to_lat: 56.96, to_lng: 24.2, from_name: 'A', to_name: 'B', seats: 1, note: '', depart_at: new Date().toISOString() };
  const r = await pas.createRequest(req);
  await d1.offer(r.id, { eta_min: 3 }); await d2.offer(r.id, { eta_min: 4 }); await d3.offer(r.id, { eta_min: 5 });
  const offs = await pas.offersFor(r.id);
  await pas.respond(offs.find(o => o.driver_id === 'd3').id, 'declined');               // tieši noraidīts
  await pas.respond(offs.find(o => o.driver_id === 'd2').id, 'accepted');               // izvēlas citu → d1 noraidīts automātiski
  const m1 = await d1.myOffers(), m3 = await d3.myOffers();
  eq(m1.length, 1, 'noraidītais vēl šofera sarakstā'); eq(m1[0].status, 'declined'); ok(m1[0].responded_at, 'laiks');
  eq(m3[0].status, 'declined');
  const now = Date.parse(m1[0].responded_at);
  eq(recent(m1, [], {}, now + 60000).length, 1, 'redzams'); eq(recent(m1, [], {}, now + 11 * 60000).length, 0, 'pēc 10 min pazūd');
  eq(recent(m1, [m1[0].id], {}, now + 60000).length, 0, '„Labi” → pazūd');
  eq(recent([{ id: 'x', status: 'declined' }], [], {}, now).length, 0, 'bez laika (veci) — nerāda');
  eq(recent([{ id: 'x', status: 'declined' }], [], { x: now - 5000 }, now).length, 1, 'lietotne pamanīja pāreju — rāda');
  eq(recent([{ id: 'p', status: 'pending', responded_at: m1[0].responded_at }], [], {}, now).length, 0);
  eq(txt(m1[0]), 'Pasažieris izvēlējās citu šoferi'); eq(txt({ request: { status: 'cancelled' } }), 'Pasažieris atsauca braucienu');
  eq((await d2.myOffers())[0].status, 'accepted', 'izvēlētais šoferis — kā līdz šim');
  const ui = fs.readFileSync(path.join(__dirname, '..', 'rides-ui.js'), 'utf8');
  const fnOf = n => { const i = ui.indexOf('function ' + n + '('); return ui.slice(i, ui.indexOf('\n}\n', i)); };
  const card = fnOf('ridesDeclinedCard');
  ok(/r-card r-declined/.test(card) && /text: 'Labi'/.test(card) && /rideDeclinedText\(o\)/.test(card) && !/setStatus|ridesChatBtn|cancelOffer/.test(card), 'kartīte: teksts + tikai „Labi”');
  ok(/'cz\.rides\.declOk'/.test(fnOf('ridesDeclinedOk')) && /try \{ localStorage\.setItem/.test(fnOf('ridesDeclinedOk')), '„Labi” — localStorage');
  ok(/for \(const o of declined\) wrap\.append\(ridesDeclinedCard\(o\)\)/.test(fnOf('ridesDriveView')), 'šofera sarakstā');
  ok(/ridesDeclinedList\(\)\.map\(o => o\.id\)/.test(fnOf('ridesViewSig')), 'pārzīmē, kad pazūd');
});

// ---------- F16: statistika ----------
test('F16: LocalRideStore.myStats — lomas, atceltie, tukšs konts', async () => {
  const S = G('LocalRideStore'), empty = G('rideStatsEmpty');
  const mem = { d: {}, getItem(k) { return this.d[k] ?? null; }, setItem(k, v) { this.d[k] = v; } };
  const pas = new S(mem, 'k'); await pas.saveProfile({ name: 'Anna' });
  const drv = new S(mem, 'k'); drv.id = 'drv'; await drv.saveProfile({ name: 'Jānis' });
  const st0 = await pas.myStats();
  ok(empty(st0), 'tukšs konts'); eq(st0.driver_done + st0.passenger_done + st0.km_approx + st0.carried, 0, 'nulles');
  const req = { from_lat: 56.95, from_lng: 24.10, to_lat: 56.95, to_lng: 24.20, from_name: 'A', to_name: 'B', seats: 2, note: '', depart_at: new Date().toISOString() };
  const r = await pas.createRequest(req); await drv.offer(r.id, { eta_min: 3 });
  const o = (await pas.offersFor(r.id))[0]; await pas.respond(o.id, 'accepted'); await drv.driverUpdate(o.id, { trip: 'onboard' }); await drv.driverUpdate(o.id, { trip: 'done' });
  const r2 = await pas.createRequest({ ...req, seats: 1 }); await drv.offer(r2.id, { eta_min: 3 });
  const o2 = (await pas.offersFor(r2.id))[0]; await pas.respond(o2.id, 'accepted'); await drv.cancelOffer(o2.id);
  const sp = await pas.myStats(), sd = await drv.myStats();
  eq(sp.passenger_done, 1, 'pasažierim pabeigts'); eq(sp.driver_done, 0); eq(sp.passenger_cancelled, 1, 'atcelts atsevišķi');
  eq(sd.driver_done, 1, 'šoferim pabeigts'); eq(sd.passenger_done, 0); eq(sd.driver_cancelled, 1); eq(sd.carried, 2, 'pārvesti 2 cilvēki');
  ok(sd.km_approx >= 7 && sd.km_approx <= 10, 'aptuveni km ' + sd.km_approx); ok(!empty(sd));
  eq(await pas.isAdmin(), false, 'demo — admin nav');
});
test('F16: UI, SQL un ride-pay — īpašnieks tikai pēc servera pārbaudes', () => {
  const ui = fs.readFileSync(path.join(__dirname, '..', 'rides-ui.js'), 'utf8');
  const fnOf = n => { const i = ui.indexOf('function ' + n + '('); return ui.slice(i, ui.indexOf('\n}\n', i)); };
  ok(/rides\.isAdmin \? rEl\('button'[^)]*'Statistika \(īpašniekam\)'/.test(ui), 'admin poga tikai ar rides.isAdmin');
  ok(/rides\.isAdmin = rides\.store\.isAdmin \? await rides\.store\.isAdmin\(\) : false/.test(ui), 'isAdmin no servera');
  ok(/text: 'Mana statistika', onclick: ridesOpenStats/.test(fnOf('ridesAccountBar')), '„Mana statistika” konta joslā');
  for (const f of ['ridesMyStatsView', 'ridesAdminView', 'ridesOpenStats', 'ridesOpenAdmin']) ok(fnOf(f) && !/setStatus/.test(fnOf(f)), f + ' bez setStatus');
  ok(/r-msg bad/.test(fnOf('ridesMyStatsView')) && /r-msg bad/.test(fnOf('ridesAdminView')), 'kļūda logā');
  ok(/Vēl nav braucienu\./.test(fnOf('ridesMyStatsView')) && /aptuveni/.test(fnOf('ridesMyStatsView')), 'tukšs / aptuveni');
  ok(/Komisija \(aptuveni/.test(fnOf('ridesAdminView')), 'aptuvenā komisija, ja Stripe nav');
  ok(/rides\.statsView, rides\.myStats/.test(fnOf('ridesViewSig')), 'ridesViewSig');
  const sql = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'stats-f16.sql'), 'utf8');
  const fn = name => { const i = sql.indexOf('function public.' + name + '('); return sql.slice(i, sql.indexOf('$$;', sql.indexOf('$$', i) + 2)); };
  ok(!/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[a-z]{2,}/.test(sql.replace("'[TAVS E-PASTS]'", '')), 'repozitorijā nav e-pasta');
  ok(/delete from user_stat_counters where user_id = me;/.test(fn('delete_my_account')) && /insert into user_stat_counters \(user_id, kind, n\) select me, kind, n from user_stat_counters where user_id = src/.test(fn('account_transfer_claim')), 'dzēšana / pārcelšana');
  ok(/if n >= 10 then raise exception 'rate_limit'/.test(fn('report_create')) && /if n >= 60 then raise exception 'vote_limit'/.test(fn('report_vote')) && /q\.n \+ cnt > 1500/.test(fn('traffic_report')), 'limiti nemainīti');
  ok(/prev is distinct from 'still'/.test(fn('report_vote')), 'atkārtots „vēl ir” neskaitās');
  const rp = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'functions', 'ride-pay', 'index.ts'), 'utf8');
  const c = rp.slice(rp.indexOf("case 'admin_stats'"), rp.indexOf("case 'refund_sync'"));
  ok(c.indexOf("rpc/is_app_admin") > 0 && c.indexOf("rpc/is_app_admin") < c.indexOf("stripe('application_fees"), 'ride-pay: is_app_admin pirms Stripe');
  ok(/if \(isAdmin !== true\) throw new Fail\('Nav piekļuves', 403\)/.test(c), '403');
});

// ---------- F17: maksājuma statusu raksta tikai ride-pay ----------
test('F17: ride_payment_mark — tikai service_role, lietotājs no JWT, pārlūks nesauc', () => {
  const fn = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'functions', 'ride-pay', 'index.ts'), 'utf8');
  const m = fn.slice(fn.indexOf('const mark = '), fn.indexOf('// ---------- Atmaksa (F14)'));
  const mp = fn.slice(fn.indexOf('async function markPay'), fn.indexOf('const SYNC_MAX'));
  ok(/markPay\(uid, oid,/.test(m) && /sdb\('rpc\/ride_payment_mark'/.test(mp) && /p_user_id: userId/.test(mp) && /apikey: SRK/.test(fn.slice(fn.indexOf('async function sdb'))), 'mark — servisa atslēga + uid no JWT');
  ok(/const uid: string = \(await ur\.json\(\)\)\.id;/.test(fn) && /'\/auth\/v1\/user'/.test(fn), 'uid no /auth/v1/user');
  ok(!/[^s]db\('rpc\/ride_payment_mark'/.test(fn), 'ar lietotāja JWT nesauc');
  ok(!/json\([^)]*SRK/.test(fn) && (fn.match(/SRK/g) || []).length <= 8, 'atslēga atbildē nenonāk');   // +1 B10 (linkDriverAccount), +1 audits 21.12 Nr. 18 (driverAcctFor)
  ok(/if \(i\.paid && r\.status === 'created'\) await mark\(r\.offer_id, 'paid'\)/.test(fn), 'paid tikai pēc Stripe');
  ok(/if \(r\.status === 'failed' \|\| r\.status === 'canceled'\)[\s\S]{0,700}if \(st2\.full\) await mark\(oid, 'refunded', r\.id/.test(fn), 'refunded tikai pēc veiksmīgas un pilnas atmaksas (A05)');
  for (const f of fs.readdirSync(path.join(__dirname, '..')).filter(f => /\.(js|html)$/.test(f))) {
    const code = fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/^\s*\/\/.*$/gm, '');   // komentāri (piem. brīdinājums rides-config.js) neskaitās
    ok(!/ride_payment_mark|service_role|SERVICE_ROLE/i.test(code), f + ': nesauc / nav atslēgas');
  }
});

// ---------- F18: kartes nosaukumi latviski ----------
test('F18: kartes stila nosaukumi — name:lv / name, ceļu un māju numuri neskarti', () => {
  const b = require(path.join(__dirname, '..', 'basemap-gl.js'));
  const omt = ['case', ['has', 'name:nonlatin'], ['concat', ['get', 'name:latin'], '\n', ['get', 'name:nonlatin']], ['coalesce', ['get', 'name_en'], ['get', 'name']]];
  const mk = () => ({ layers: [
    { id: 'label_city', type: 'symbol', layout: { 'text-field': JSON.parse(JSON.stringify(omt)) } },
    { id: 'water', type: 'symbol', layout: { 'text-field': '{name_en}' } },
    { id: 'shield', type: 'symbol', layout: { 'text-field': ['to-string', ['get', 'ref']] } },
    { id: 'housenum', type: 'symbol', layout: { 'text-field': '{housenumber}' } },
    { id: 'house3d', type: 'fill-extrusion', layout: {} },
    { id: 'bg', type: 'background' },
  ] });
  for (const theme of ['colorful', 'dark', 'light']) {
    const st = b.tuneStyle(mk(), theme), L = id => st.layers.find(l => l.id === id);
    eq(JSON.stringify(L('label_city').layout['text-field']), JSON.stringify(b.LABEL_LV), theme + ': pilsēta latviski');
    eq(JSON.stringify(L('water').layout['text-field']), JSON.stringify(b.LABEL_LV), theme + ': ūdens latviski');
    eq(JSON.stringify(L('shield').layout['text-field']), JSON.stringify(['to-string', ['get', 'ref']]), theme + ': ceļa numurs neskarts');
    eq(L('housenum').layout['text-field'], '{housenumber}', theme + ': mājas numurs neskarts');
    ok(!L('house3d'), theme + ': bez 3D');
  }
  ok(JSON.stringify(b.LABEL_LV) === JSON.stringify(['coalesce', ['get', 'name:lv'], ['get', 'name'], ['get', 'name:latin'], ['get', 'name_en']]), 'secība name:lv → name → latin → en');
  const app = czAppSrc();
  ok((app.match(/await loadBasemapStyle\(/g) || []).length >= 2 && /map\.setStyle\(bm\.style/.test(app), 'katra stila maiņa iet caur loadBasemapStyle → tuneStyle');
});

// ---------- v121: kartes stili — tikai tumšā (T1) un gaišā (G1); spraudas zīmes ----------
test('v121: divi kartes stili, zīmes pēc stila, spraudas smaile notikuma vietā', () => {
  const b = require(path.join(__dirname, '..', 'basemap-gl.js'));
  eq(Object.keys(b.BASEMAP_STYLES).join(), 'dark,light,liberty', 'Tumša un Vienkārša gaiša (klasiskā karte) + liberty — jaunās kartes bāze (5. posms)');
  eq(b.BASEMAP_STYLES.dark.label, 'Tumša'); eq(b.BASEMAP_STYLES.light.label, 'Vienkārša gaiša');
  for (const old of ['auto', 'colorful', 'classic', undefined, 'xyz']) {
    eq(b.normBasemap(old, true), 'dark', String(old) + ' → tumšā (tumšs sistēmas režīms)');
    eq(b.normBasemap(old, false), 'light', String(old) + ' → gaišā');
  }
  eq(b.normBasemap('dark', false), 'dark'); eq(b.normBasemap('light', true), 'light');
  const A = require(path.join(__dirname, '..', 'alerts.js'));
  for (const type of Object.keys(A.ALERT_TYPES)) {
    const d = A.alertSvg(type, 144, 'dark'), l = A.alertSvg(type, 144, 'light');
    ok(d !== l, type + ': tumšais un gaišais atšķiras');
    if (type === 'rail') {   // v144: St Andrew's cross, standalone (no pin), centred at (32, 26)
      ok(/viewBox="-4 -10 72 72"/.test(d) && /translate\(32 26\)/.test(d) && !/32 61/.test(d), 'rail: Andreja krusts bez spraudas, centrā');
      ok(A.ALERT_STANDALONE.has('rail') && A.ALERT_STANDALONE_ICONS.includes('alert:rail'), 'rail: enkurs centrā (standalone)');
      const sgr = fs.readFileSync(path.join(__dirname, '..', 'signs-gl.js'), 'utf8');
      ok(sgr.includes("'icon-anchor': ['case', ['in', ['get', 'icon'], ['literal', SIGN_STANDALONE_ICONS()]], 'center'") && A.ALERT_STANDALONE_ICONS.includes('alert:rail') && A.ALERT_STANDALONE_ICONS.includes('alert:crossing'), 'rail (un gājēju pāreja): zīmju slānī enkurs centrā');
    } else if (type === 'crossing') {   // 29.11.2026: dzeltens rombs bez spraudas, centrā (32, 26)
      ok(/viewBox="-4 -10 72 72"/.test(d) && d.includes('translate(32 26)') && !d.includes('32 61') && d.includes('#e8b931') && l.includes('#ffc928'), 'crossing: rombs centrā, naktī pieklusināts');
    } else if (type !== 'traffic-light') {
      ok(/viewBox="-4 -10 72 72"/.test(d) && /viewBox="-4 -10 72 72"/.test(l), type + ': vienāds laukums');
      ok(/32 61/.test(d) && /32 61/.test(l), type + ': smaile līdz (32, 61)');
    }
  }
  for (const t of ['police', 'police-hidden']) ok(A.alertSvg(t, 64, 'light').includes('M32 2.5l20 6.8'), t + ': vairogs');
  // v138: radars are an eye — red iris on the dark map, blue on the light map; tip still at (32, 61)
  for (const t of ['camera-fixed', 'camera-mobile']) {
    const d = A.alertSvg(t, 64, 'dark'), l = A.alertSvg(t, 64, 'light');
    ok(d.includes('M8 52Q50 10 92 52Q50 94 8 52Z') && !d.includes('M18 3h28'), t + ': acs, ne ceļazīme');
    ok(d.includes('fill="#e2303a"') && !d.includes('fill="#2f7be0"'), t + ': tumšajā — sarkanā acs');
    ok(l.includes('fill="#2f7be0"') && !l.includes('fill="#e2303a"'), t + ': gaišajā — zilā acs');
    ok(/translate\(32 24\.5\)/.test(d) && /32 61/.test(d), t + ': centrs (32; 24,5) — riņķi ap aci; smaile (32, 61)');
  }
  // v139: road works = worker with orange hard hat + sunglasses inside the round pin
  for (const th of ['dark', 'light']) {
    const r = A.alertSvg('roadworks', 64, th);
    ok(/clip-path="url\(#rwc\)"/.test(r) && r.includes('M24 40C24 20 36 10 50 10') && r.includes('#ffa53a') && r.includes('M31 48h38'), th + ': ceļa darbi — strādnieks ar oranžu ķiveri un brillēm');
    ok(/32 61/.test(r) && r.includes('cx="32" cy="28" r="23"') && r.includes('M29.8 48L32 61'), th + ': v140 — lielāks aplis, īsāka adata; smaile vietā');
  }
  // v141: traffic lights half size — the traffic-light check must come BEFORE ['has', 'pin'] (alerts mode: all signs have pin)
  const sg141 = fs.readFileSync(path.join(__dirname, '..', 'signs-gl.js'), 'utf8');
  const sfn = new Function(sg141.slice(sg141.indexOf('const TRAFFIC_LIGHT_SCALE'), sg141.indexOf('\n}', sg141.indexOf('function signsIconSize')) + 2) + '; return signsIconSize;')();
  const ev = (e, props) => {           // tiny evaluator for case / == / get / has / match
    if (!Array.isArray(e)) return e;
    const [op, ...a] = e;
    if (op === 'get') return props[a[0]];
    if (op === 'has') return a[0] in props;
    if (op === '==') return ev(a[0], props) === ev(a[1], props);
    if (op === 'case') { for (let i = 0; i + 1 < a.length; i += 2) if (ev(a[i], props)) return ev(a[i + 1], props); return ev(a[a.length - 1], props); }
    if (op === 'match') { const v = ev(a[0], props); for (let i = 1; i + 1 < a.length; i += 2) if (a[i] === v) return ev(a[i + 1], props); return ev(a[a.length - 1], props); }
    throw new Error(op);
  };
  const e16 = sfn(1)[6];              // stop at zoom 16
  eq(ev(e16, { icon: 'alert:traffic-light', pin: 1 }), 0.5, 'brīdinājumu režīmā luksofors — puse no spraudas izmēra');
  eq(ev(e16, { icon: 'alert:police', pin: 1 }), 1, 'citas spraudas — nemainītas');
  eq(ev(e16, { icon: 'alert:traffic-light', rel: 'mine' }), 0.475, 'zīmju režīmā luksofors — uz pusi mazāks');
  eq(ev(e16, { icon: 'x', rel: 'mine' }), 0.95, 'citas zīmes — nemainītas');
  const ap141 = czAppSrc();
  const afn = new Function('const TRAFFIC_LIGHT_SCALE = 0.5;' + ap141.slice(ap141.indexOf('function alertIconSize'), ap141.indexOf('\n}', ap141.indexOf('function alertIconSize')) + 2) + '; return alertIconSize;')();
  eq(ev(afn(1)[6], { icon: 'alert:traffic-light' }), 0.5, 'alerts slānī luksofors arī uz pusi mazāks');
  for (const f of ['index.html']) {
    const h = fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  }
  {
    // v145: traffic restrictions hidden from the map (alerts mode), still in the data for the "next ahead" card
    const sg145 = fs.readFileSync(path.join(__dirname, '..', 'signs-gl.js'), 'utf8');
    ok(/if \(this\.hideOnMap\) for \(let i = list\.length - 1; i >= 0; i--\) if \(this\.hideOnMap\(list\[i\]\.s\)\) list\.splice\(i, 1\);/.test(sg145) &&
       sg145.indexOf('this.hideOnMap(list[i].s)') < sg145.indexOf('src.setData({\n      type: \'FeatureCollection\',\n      features: list.map'), 'v145: paslēptās zīmes nenonāk kartes slānī (arī punktos)');
    const ap145 = czAppSrc();
    ok(/signs\.hideOnMap = s => alertTypeForSign\(s\) === 'restriction';/.test(ap145) && /signs\.hideOnMap = null;/.test(ap145), 'v145: brīdinājumu režīmā ierobežojumi kartē nerādās');
    ok(fs.readFileSync(path.join(__dirname, '..', 'nav-alerts.js'), 'utf8').includes("(a.types.includes('rail') && x.cat === 'rail')"), '05.12.2026: brīdinājuma logā tikai radari un pārbrauktuves (ierobežojumi — tikai kartē)');
  }
  {
    // v146: Android app (Capacitor) — native background GPS; in the browser nothing changes
    const ap146 = czAppSrc();
    const grab = name => ap146.slice(ap146.indexOf('function ' + name), ap146.indexOf('\n}', ap146.indexOf('function ' + name)) + 2);
    const nativeGeo = new Function('window', grab('nativeGeo') + '; return nativeGeo;');
    eq(nativeGeo(undefined)(), null, 'pārlūkā (nav Capacitor) — parastais GPS');
    eq(nativeGeo({ Capacitor: { isNativePlatform: () => false, registerPlugin: () => ({}) } })(), null, 'Capacitor tīmeklī — parastais GPS');
    const plug = {}; let asked = null;
    eq(nativeGeo({ Capacitor: { isNativePlatform: () => true, registerPlugin: n => { asked = n; return plug; } } })(), plug, 'Android lietotnē — telefona GPS');
    eq(asked, 'BackgroundGeolocation');
    // A14: dzīvajā lapā lietotnē nav registerPlugin — tikai Capacitor.Plugins.* (to atklāja ierīces tests)
    const plug2 = { addWatcher: () => 'w1' };
    eq(nativeGeo({ Capacitor: { isNativePlatform: () => true, Plugins: { BackgroundGeolocation: plug2 } } })(), plug2, 'A14: bez registerPlugin — Capacitor.Plugins.BackgroundGeolocation');
    eq(nativeGeo({ Capacitor: { isNativePlatform: () => true, Plugins: {} } })(), null, 'A14: nav spraudņa — parastais GPS');
    ok(/Promise\.resolve\(\)\.then\(\(\) => BG\.addWatcher\(/.test(ap146) && /Promise\.resolve\(\)\.then\(\(\) => BG\.removeWatcher\(/.test(ap146), 'A14: addWatcher id — gan tieši, gan Promise');
    const toPos = new Function(grab('nativeLocToPos') + '; return nativeLocToPos;')();
    const p = toPos({ latitude: 56.95, longitude: 24.1, accuracy: 6, speed: 13.9, bearing: 270, altitude: 10, time: 123 });
    ok(p.coords.latitude === 56.95 && p.coords.longitude === 24.1 && p.coords.speed === 13.9 && p.coords.heading === 270 && p.coords.accuracy === 6 && p.timestamp === 123, 'telefona vieta → tas pats formāts kā pārlūkā');
    ok(/const BG = nativeGeo\(\);\n  if \(BG\) return startNativeGps\(BG, onDenied\);/.test(ap146), 'startGps lieto telefona GPS, ja ir');
    ok(/backgroundMessage: 'Navigācija un brīdinājumi darbojas arī ar izslēgtu ekrānu\.'/.test(ap146), 'GPS arī ar izslēgtu ekrānu (paziņojums latviski)');
    const cfg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'mobile', 'capacitor.config.json'), 'utf8'));
    ok(cfg.server.url === 'https://growlab.cc' && cfg.android.useLegacyBridge === true && cfg.appId === 'cc.growlab.celazimes', 'Android lietotne atver growlab.cc; fonā neapstājas pēc 5 min');
    eq(JSON.stringify(cfg.server.allowNavigation), '["celazimes.cloudflareaccess.com"]', 'Cloudflare Access pieteikšanās (e-pasta kods) — pašā lietotnē, ne ārējā pārlūkā; citas ārējās lapas — kā līdz šim');
    const wf = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'android.yml'), 'utf8');
    ok(/tag_name: android-test/.test(wf) && /files: out\/cela-zimes\.apk/.test(wf) && /assembleDebug/.test(wf), 'GitHub pats uzbūvē APK un ieliek to lapā android-test');
    const ps = fs.readFileSync(path.join(__dirname, '..', 'mobile', 'scripts', 'patch-android.js'), 'utf8');
    ok(/FOREGROUND_SERVICE_LOCATION/.test(ps) && /POST_NOTIFICATIONS/.test(ps) && !/ACCESS_BACKGROUND_LOCATION/.test(ps), 'atļaujas: priekšplāna serviss ar atrašanās vietu, bez „vienmēr” atļaujas');
  }
  // v142: icons ↔ dots — happens after about half the zoom-out, and the animation is twice as fast
  ok(/const MARKER_IN_ZOOM = 15\.6;/.test(ap141) && /const MARKER_OUT_ZOOM = 15\.2;/.test(ap141), 'v143: punkti parādās vēl agrāk (15,2 / 15,6)');
  ok(ap141.includes('zoom: driving && cam.autoZoom ? (v > 80 ? 15.8'), 'v143: braucot ātri (15,8) — ikonas joprojām redzamas (slieksnis zemāk); ar automātisko tālummaiņu');
  ok(/2, 3 \* r, 12, 3\.8 \* r, 60, 4\.8 \* r/.test(ap141) && /9, \['case', \['has', 'point_count'\], cl, 2\.1 \* r\]/.test(ap141), 'v143: punkti mazāki');
  ok(/'circle-radius': RZ\(9, \['case', cluster, \['interpolate', \['linear'\], \['get', 'point_count'\], 2, 7\.5, 10, 9, 40, 11\], aheadCase\(4\.6, 4\.2, 3\.6\)\]/.test(ap141), 'v143: radaru punkti — tāda paša izmēra');
  ok(/pop: \{ ms: 170,/.test(ap141) && /morph: \{ ms: 280,/.test(ap141), 'v142: pāreja 2× ātrāka (170 / 280 ms)');
  ok(/const RADAR_ICON_FROM = 14\.6, RADAR_ICON_FULL = 15\.6;/.test(ap141) && /coreFade = v => RZ\(RADAR_ICON_FROM \+ 0\.7, v, RADAR_ICON_FULL \+ 0\.3, 0\)/.test(ap141), 'v142: radari pāriet tajā pašā attālumā');
  for (const t of Object.keys(A.ALERT_SPECIAL)) ok(!/r="33"/.test(A.alertSvg(t, 64, 'dark')), t + ': attēlā nekustīgu gredzenu nav (tie kustas atsevišķā slānī)');
  ok(A.alertSvg('accident', 64, 'dark').includes('fill="#0a0f17"') && A.alertSvg('accident', 64, 'light').includes('<circle cx="32" cy="25" r="21" fill="#fff"'), 'T1 tumša mala, G1 balta mala');
  A.setAlertTheme('dark'); const ud = A.alertDataUrl('jam'); A.setAlertTheme('light'); const ul = A.alertDataUrl('jam');
  ok(ud !== ul, 'kešatmiņa atsevišķi katram stilam');
  eq(A.ALERT_ICON_ANCHOR, 'bottom'); eq(JSON.stringify(A.ALERT_ICON_OFFSET), '[0,0.5]');
  const app = czAppSrc(), sg = fs.readFileSync(path.join(__dirname, '..', 'signs-gl.js'), 'utf8');
  ok(!/bottom-left|-5\.5, 4\.75/.test(app + sg), 'vecais burbuļa enkurs vairs netiek lietots');
  ok((app.match(/setAlertTheme\(bm\.theme === 'dark'/g) || []).length === 2, 'zīmju stils mainās kopā ar kartes stilu (starts un maiņa)');
  ok(app.includes("basemap: (typeof czTheme !== 'undefined' && czTheme.current) || normBasemap('auto'),"), 'kartes stils = tumšais režīms (theme.js); bez tā — kā telefonā');
  // v121b: kustīgi gredzeni ap policiju un radariem
  ok(/installPulseLayer\(\);/.test(app) && /function pulseAnimate\(/.test(app), 'gredzenu slānis un animācija');
  ok(/prefers-reduced-motion: reduce/.test(app) && /if \(pulse\.raf \|\| pulseStill\(\)/.test(app), 'samazināta kustība — gredzeni stāv');
  ok(/it\.type === 'police' \|\| it\.type === 'police-hidden'/.test(app) && /kind: 'camera'/.test(app), 'gredzeni policijai un radariem, citām zīmēm nav');
  ok(/PULSE_HEAD_PX = 18\.25/.test(app) && /'circle-translate': tr/.test(app), 'gredzenu centrs — zīmes galvā, nevis smailē');
  ok(/document\.hidden/.test(app.slice(app.indexOf('function pulseAnimate'), app.indexOf('function pulseAnimate') + 600)), 'fonā animācija apstājas');
});

// ---------- v122: viens apaļš ātruma rādītājs, iela apakšējā joslā, „Centrēt” ----------
test('v122: apaļajā aplī mans ātrums (pārsniedzot — sarkans, pulsē), iela un „Centrēt” navigācijas joslā', () => {
  const app = czAppSrc();
  const css = fs.readFileSync(path.join(__dirname, '..', 'style-gl.css'), 'utf8');
  const fn = name => { const i = app.indexOf('function ' + name + '('); return app.slice(i, app.indexOf('\n}\n', i)); };
  for (const f of ['index.html']) {
    const html = fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
    const bar = html.slice(html.indexOf('id="bottombar"'), html.indexOf('</footer>'));
    ok(!/speedBox|km\/h/.test(bar), f + ': apakšējā joslā ātruma vairs nav');
    ok(/id="limitBadge"[^>]*>\s*<span id="speedValue"/.test(html), f + ': ātrums apaļajā aplī');
    ok((html.match(/id="speedValue"/g) || []).length === 1, f + ': tikai viens ātruma rādītājs');
    ok(/id="streetBox"/.test(bar) && /id="streetName"/.test(bar), f + ': iela joslā');
    ok(/id="recenterBtn"/.test(bar) && /Centrēt/.test(bar) && /id="recenterMeta"/.test(bar), f + ': „Centrēt” + laiks/attālums');
  }
  const ul = fn('updateLimit');
  ok(/classList\.toggle\('over', over\)/.test(ul) && /renderSpeedo\(state\.me\.speedKmh, res, over\)/.test(ul), 'pārsniedzot — klase over + spidometrs');
  ok(/\.limit-badge\.over \.speedo-limit \{ animation: speedo-warn/.test(css) && /@keyframes speedo-warn/.test(css), 'v129: zīme pulsē');
  ok(/prefers-reduced-motion: reduce\) \{ \.limit-badge\.over \.speedo-limit \{ animation: none/.test(css), 'samazināta kustība — bez animācijas');
  // iela: pašreizējais maršruta posms
  ok(/let cur = route\.steps\[0\]/.test(fs.readFileSync(path.join(__dirname, '..', 'nav.js'), 'utf8')), 'routeProgress atdod pašreizējo posmu (cur)');
  ok(app.includes("const street = navStreetName(p.cur);\n  state.nav.street = street;") && app.includes("$('streetName').textContent = street; $('streetBox').classList.toggle('street-empty', !street);"), 'iela atjaunojas braucot (arī tabletei); bez nosaukuma — lauks tukšs (vieta paliek)');
  const nsn = new Function('const roadNameAt = () => "";\n' + fn('navStreetName') + '\n}\nreturn navStreetName;')();
  eq(nsn({ name: 'Kaplavas iela' }), 'Kaplavas iela'); eq(nsn({ name: '', ref: 'A2' }), 'A2'); eq(nsn({}), '', '2. posms: nekad „Ceļš bez nosaukuma” / „Unnamed road”'); eq(nsn({ name: 'Brīvības iela;Brīvības gatve' }), 'Brīvības iela');
  ok(/function roadNameAt\(/.test(app) && /transportation_name/.test(fn('roadNameAt')), 'bez nosaukuma — iela no kartes');
  // „Centrēt”: redzams tikai navigācijā, kad karte pabīdīta
  const sr = fn('syncRecenter');
  ok(/moved = nav && !state\.follow/.test(sr) && /btn\.hidden = !moved/.test(sr) && /\$\('etaBox'\)\.hidden = !nav \|\| moved/.test(sr), 'pabīdot — Centrēt; citādi iela + ierašanās laiks');
  ok(/Object\.defineProperty\(state, 'follow'/.test(app) && /if \(ch\) syncRecenter\(\)/.test(app), 'reaģē uz katru „sekot man” maiņu');
  ok(app.includes("$('recenterBtn').addEventListener('click', () => czRecenter(800));") && fs.readFileSync(path.join(__dirname, '..', 'nav-gesture.js'), 'utf8').includes('  state.follow = true;\n  if (state.me && typeof followCamera === \'function\') followCamera(dur);'), 'Centrēt atgriež kameru pie manis (3. posms: czRecenter — maiga pāreja)');
  ok(/\$\('recenterMeta'\)\.textContent = \$\('etaMeta'\)\.textContent/.test(app), 'zem Centrēt — min · km');
});

// ---------- v123: bez „GPS darbojas” joslas; „Es” → „Centrēt”, kad karte aizvilkta ----------
test('v123: statusa josla tikai GPS problēmai; poga „Es” paslēpta, „Centrēt” parādās aizvelkot karti', () => {
  const app = czAppSrc();
  const css = fs.readFileSync(path.join(__dirname, '..', 'style-gl.css'), 'utf8');
  const fn = name => { const i = app.indexOf('function ' + name + '('); return app.slice(i, app.indexOf('\n}\n', i)); };
  for (const f of ['index.html']) {
    const html = fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
    ok(/id="centerBtn"[^>]*hidden/.test(html), f + ': poga „Es” paslēpta');
    ok(/id="recenterPill"[^>]*hidden[\s\S]{0,600}Centrēt/.test(html), f + ': „Centrēt” poga (sākumā paslēpta)');
  }
  ok(/\.fab\[hidden\] \{ display: none/.test(css) && /\.recenter-pill\[hidden\] \{ display: none/.test(css), 'paslēptās pogas tiešām nav redzamas');
  const sb = fn('syncBottombar');
  ok(/bar\.hidden = previewing \|\| !\(state\.nav && state\.nav\.active\) && !gpsProblem/.test(sb), 'josla: navigācijā vai ar GPS problēmu');
  ok(!/GPS darbojas/.test(app), '„GPS darbojas” vairs netiek rādīts');
  ok(/syncBottombar\(\)/.test(fn('gpsShow')) && /syncBottombar\(\)/.test(fn('endNav')) && /syncBottombar\(\)/.test(fn('cancelPreview')), 'josla atjaunojas pie GPS maiņas, navigācijas beigās un atceļot maršrutu');
  const sr = fn('syncRecenter');
  ok(/pill\.hidden = nav \|\| state\.follow \|\| !state\.me \|\| document\.documentElement\.classList\.contains\('previewing'\)/.test(sr), '„Centrēt” tikai bez navigācijas, kad karte nesekot un vieta zināma');
  ok(app.includes("$('recenterPill').addEventListener('click', () => czRecenter(800));"), '„Centrēt” atgriež kameru');
  { const g = fs.readFileSync(path.join(__dirname, '..', 'nav-gesture.js'), 'utf8');
    const h = g.slice(g.indexOf("for (const ev of ['dragstart', 'zoomstart', 'rotatestart', 'pitchstart'])"));
    ok(app.includes('czGestureWire(map);') && h.length > 100 && /^[^]{0,200}if \(!e\.originalEvent\) return;[^]{0,250}state\.follow = false;/.test(h.slice(0, 600)), 'aizvelkot ar pirkstu — sekot izslēdzas (3. posms: arī tālummaiņa)'); }
});

// ---------- v124: Ziņot (5 veidi), jautājums JĀ/NĒ, Garāža, citi braucēji ----------
test('v124 → A4: ziņošanas veidi = report_types; garāmbraukšanas atzīme (300 m, sastrēgums 150 m, tikai braucot)', () => {
  const C = G('REPORT_TYPE_CONFIG'), PK = G('REPORT_PICKER'), T = G('ALERT_TYPES'), block = G('reportPassBlock');
  const sql = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'coins-1.sql'), 'utf8');
  eq(PK.join(), 'police,camera-mobile,jam,accident,obstacle', 'izvēlē tikai 5 veidi');
  for (const m of sql.matchAll(/\('([a-z-]+)',\s+'([^']+)',\s+'[a-z-]+',\s+(\d+),\s+'([^']+)',\s+\d+,\s+(\d+)\)/g)) {
    const [, id, label, min, q, dist] = m, c = C[id];
    ok(c, id + ' ir klientā');
    eq(c.label, label, id + ' nosaukums'); eq(c.ttl, +min, id + ' derīgums'); eq(c.question, q, id + ' jautājums'); eq(c.askDistance, +dist, id + ' attālums');
    eq(T[id].label, label, id + ' nosaukums kartē'); eq(T[id].ttl, +min, id + ' ttl kartē');
    ok(c.ask && c.reward === 10 && c.askOnce, id + ': jautā, 10 monētas, vienreiz');
  }
  const it = { id: 'rep:1', rid: '1', type: 'police', source: 'shared', mine: false, myVote: null };
  const ctx = (o = {}) => Object.assign({ passed: new Set(), speedKmh: 50 }, o);
  eq(block({ it, dist: 280 }, ctx()), '', '280 m priekšā — atzīmē garāmbraukšanu');
  eq(block({ it, dist: 450 }, ctx()), 'distance', 'par tālu');
  eq(block({ it, dist: 20 }, ctx()), 'distance', 'jau garām');
  eq(block({ it: { ...it, type: 'jam' }, dist: 200 }, ctx()), 'distance', 'sastrēgums — tikai iebraucot (150 m)');
  eq(block({ it: { ...it, type: 'jam' }, dist: 120 }, ctx()), '', 'sastrēgums 120 m');
  eq(block({ it: { ...it, mine: true }, dist: 200 }, ctx()), 'mine', 'savu ne');
  eq(block({ it: { ...it, myVote: 'still' }, dist: 200 }, ctx()), 'voted', 'jau atbildēts');
  eq(block({ it, dist: 200 }, ctx({ passed: new Set(['rep:1']) })), 'passed', 'vienreiz par ziņojumu');
  eq(block({ it, dist: 200 }, ctx({ speedKmh: 2 })), 'speed', 'tikai braucot');
  eq(block({ it: { ...it, type: 'pothole' }, dist: 200 }, ctx()), 'type', 'veidam bez jautājuma — nejautā');
  eq(block({ it: { ...it, source: 'osm' }, dist: 200 }, ctx()), 'none', 'tikai lietotāju ziņojumi');
  const r = G('reportFromRow')({ id: 'x', type: 'police', lat: 1, lng: 2, created_at: '2026-11-01T10:00:00Z', expires_at: '2026-11-01T10:45:00Z', confidence: 0.8, pending: true });
  ok(r.confidence === 0.8 && r.pending === true, 'confidence un pending no servera');
});

test('v124: ReportsApi.confirm — sūta pierādījumus; gps_suspect = kļūda; bez coins SQL — vecā atzīme bez monētām', async () => {
  const CzAuth = G('CzAuth'), ReportsApi = G('ReportsApi'), errText = G('reportErrorText');
  const mem = (init = {}) => { const m = new Map(Object.entries(init)); return { getItem: k => m.has(k) ? m.get(k) : null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) }; };
  const consent = JSON.stringify({ terms: G('CZ_TERMS_VERSION'), privacy: G('CZ_PRIVACY_VERSION'), at: 'x' });
  const sess = JSON.stringify({ access_token: 'eyJ0.eyJzdWIiOiJ1MSJ9.x', refresh_token: 'r', expires_at: Date.now() + 3600e3, user_id: 'u1' });
  const mk = handler => { const calls = []; const f = async (url, o = {}) => { calls.push({ url, body: o.body }); const [st, b] = handler(url) || [200, {}];
    return { ok: st < 400, status: st, text: async () => JSON.stringify(b), json: async () => b }; }; f.calls = calls; return f; };
  const cfg = { url: 'https://x.supabase.co', anonKey: 'anon' };
  let f = mk(u => /report_confirm/.test(u) ? [200, { coins: 10, balance: 130, hidden: false }] : [201, {}]);
  let api = new ReportsApi(new CzAuth(cfg, { storage: mem({ 'cz.consent': consent, 'cz.auth.session': sess }), fetch: f }));
  const res = await api.confirm('r1', 'yes', { lat: 56.9, lng: 24.1, heading: 91.6, speedKmh: 54, accuracy: 8, mock: false });
  eq(res.coins, 10);
  const b = JSON.parse(f.calls.find(c => /report_confirm/.test(c.url)).body);
  eq(b.p_answer, 'yes'); eq(b.p_heading, 92); eq(b.p_speed_kmh, 54); eq(b.p_accuracy, 8); eq(b.p_mock, false); eq(b.p_lat, 56.9);
  f = mk(u => /report_confirm/.test(u) ? [200, { error: 'gps_suspect' }] : [201, {}]);
  api = new ReportsApi(new CzAuth(cfg, { storage: mem({ 'cz.consent': consent, 'cz.auth.session': sess }), fetch: f }));
  let code = null; try { await api.confirm('r1', 'no', {}); } catch (e) { code = e.code; }
  eq(code, 'gps_suspect', 'atgrieztā kļūda');
  f = mk(u => /report_confirm/.test(u) ? [404, { message: 'Could not find the function' }] : /report_vote/.test(u) ? [200, { still: 2, hidden: false }] : [201, {}]);
  api = new ReportsApi(new CzAuth(cfg, { storage: mem({ 'cz.consent': consent, 'cz.auth.session': sess }), fetch: f }));
  const old = await api.confirm('r1', 'no', {});
  ok(old.legacy && old.coins === 0, 'vecā atzīme');
  eq(JSON.parse(f.calls.find(c => /report_vote/.test(c.url)).body).p_vote, 'gone', 'NĒ = vairs nav');
  for (const c of ['already_answered', 'not_nearby', 'not_driving', 'wrong_direction', 'poor_gps', 'gps_suspect', 'need_account', 'not_enough', 'already_owned', 'not_owned'])
    ok(errText(c) !== errText('???'), c + ' — saprotams teksts');
  f = mk(() => [200, {}]);
  api = new ReportsApi(new CzAuth(cfg, { storage: mem({ 'cz.consent': consent }), fetch: f }));
  eq(await api.wallet(), null, 'bez konta maciņu neprasa un kontu neveido');
  eq(f.calls.length, 0);
});

test('v124: Garāža — 8 tēli kā serverī, retums pēc cenas, kartīšu stāvokļi; lapsa kartē taisni, bultiņa griežas', () => {
  const c2 = vm.createContext({ console, Math, Map, Set, JSON, Number, String, Array, Object, encodeURIComponent });
  for (const f of ['skins.js', 'garage.js']) vm.runInContext(fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/if \(typeof module[\s\S]*$/m, ''), c2);
  const g = n => vm.runInContext(n, c2);
  const sql = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'coins-1.sql'), 'utf8');
  const srv = [...sql.matchAll(/\('([a-z]+)',\s+'([^']+)',\s+(\d+),\s+'skins\/\1\.svg',\s+'skins\/\1-map\.svg'/g)].map(m => [m[1], m[2], +m[3]]);
  eq(srv.length, 8, 'serverī 8 tēli');
  // 29.11.2026: lapsas Mythic (kitsune, aurora) — skins-2-fox-mythic.sql (Nr. 40), nevis coins-1.sql
  const m40 = ['skins-2-fox-mythic.sql', 'skins-3-mythic-2.sql', 'skins-4-replace-2.sql'].map(f => fs.readFileSync(path.join(__dirname, '..', 'supabase', f), 'utf8')).join('\n');
  for (const m of m40.matchAll(/\('([a-z]+)',\s+'([^']+)',\s+(\d+),\s+'fox',\s+'skins\/\1\.svg',\s+'skins\/\1-map\.svg'/g)) srv.push([m[1], m[2], +m[3]]);
  // Nr. 42: „Jāņu lapsa” (ligo) paslēpta (active = false), tās vietā „Saules lapsa” (solar) — bez latviskām tēmām
  ok(m40.includes("update public.skins set active = false where id in ('ligo', 'owl-janu-puce')"), 'Nr. 42 paslēpj vecos');
  for (let i = srv.length - 1; i >= 0; i--) if (srv[i][0] === 'ligo') srv.splice(i, 1);
  eq(srv.length, 12, 'serverī 12 aktīvas lapsas (Nr. 40–42 — 4 Mythic)');
  // 04.12.2026 (Nr. 49, dienas veikals): cenas bez pieauguma tavos 4 līmeņos — 350 → 300, 750 / 800 → 700
  const shopSql = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'shop-1-daily.sql'), 'utf8');
  ok(shopSql.includes('update public.skins set price = case when price = 350 then 300 else 700 end where price in (350, 750, 800);'), 'Nr. 49 maina cenas');
  for (const r of srv) r[2] = r[2] === 350 ? 300 : r[2] === 750 || r[2] === 800 ? 700 : r[2];
  const def = g('SKINS_DEFAULT').filter(s => s.character === 'fox');
  eq(def.map(s => s.id + ':' + s.name + ':' + s.price).join(), srv.map(s => s.join(':')).join(), 'klienta saraksts = serveris');
  eq(def.map(s => s.price).join(), '200,300,300,400,450,500,600,700,1200,1500,2000,2500', 'lētākie pirmie');
  eq(def.map(s => s.rarity).join(), 'common,common,common,rare,rare,rare,rare,rare,epic,epic,legendary,legendary', 'retums (Parasts / Rets / Epic / Leģendārs)');
  for (const [id] of srv) {
    ok(g('skinShopSvg')(id).startsWith('<svg'), id + ' attēls');
    eq(fs.readFileSync(path.join(__dirname, '..', 'skins', id + '.svg'), 'utf8'), g('skinShopSvg')(id), id + '.svg sakrīt ar skins.js');
    eq(fs.readFileSync(path.join(__dirname, '..', 'skins', id + '-map.svg'), 'utf8'), g('skinMapSvg')(id), id + '-map.svg sakrīt');
  }
  const st = g('garageCardState'), vik = def.find(s => s.id === 'viking');
  eq(st(vik, null), 'locked', 'bez konta — slēgts');
  eq(st(vik, { balance: 120, owned: [] }), 'locked');
  eq(st(vik, { balance: 400, owned: [] }), 'buy');
  eq(st(vik, { balance: 0, owned: ['viking'], equipped: null }), 'owned');
  eq(st(vik, { balance: 0, owned: ['viking'], equipped: 'viking' }), 'equipped');
  const gj = fs.readFileSync(path.join(__dirname, '..', 'garage.js'), 'utf8');
  ok(/`\$\{garageCoins\(bal\)\} \/ \$\{garageCoins\(s\.price\)\}`/.test(gj) && /'Slēgts'|>Slēgts</.test(gj), '„Slēgts” ar „120 / 300”');
  ok(/'Pirkt'/.test(gj) && /'Izmantot'/.test(gj) && /gr-check/.test(gj), 'Pirkt / Izmantot / ✓');
  ok(/Pirkt „\$\{s\.name\}”\?/.test(gj) && /ridesOpenAccount/.test(gj), 'apstiprinājums; bez konta — konta izveide');
  ok(!/balance\s*[-+]?=/.test(gj.replace(/garage\.wallet\.balance = n/, '')), 'klients pats atlikumu nemaina (tikai rāda servera vērtību)');
  const pj = fs.readFileSync(path.join(__dirname, '..', 'presence.js'), 'utf8');
  ok(/rotate\(\$\{\(h \|\| 0\) - /.test(pj) && /map\.on\('rotate', presenceRotateAll\)/.test(pj), 'bultiņa griežas pēc virziena un kartes');
  ok(!/pr-fox[^\n]*rotate/.test(pj) && /PRESENCE_ICON_PX = 48/.test(pj), 'lapsa ~48 px netiek griezta');
  const app = czAppSrc();
  ok(!/skin/i.test(app.slice(app.indexOf('function createMeMarker('), app.indexOf('\n}\n', app.indexOf('function createMeMarker(')))), 'pats redzi savu zaļo bultiņu');
});

test('v124: citi braucēji — tikai ar „Palīdzēt citiem” (jaunā versija), braucot, noapaļoti, bez ID; privātums atjaunots', () => {
  const tr = fs.readFileSync(path.join(__dirname, '..', 'traffic-gl.js'), 'utf8');
  ok(/TR_SHARE_VERSION = '2026-11-01'/.test(tr) && /const trShareCurrent = /.test(tr) && fs.readFileSync(path.join(__dirname, '..', 'consents.js'), 'utf8').includes('Tava vieta citiem netiek rādīta.'), 'piekrišanas teksts (slēdzis, consents.js) un versija (A16: bez vietas citu kartē)');
  const pj = fs.readFileSync(path.join(__dirname, '..', 'presence.js'), 'utf8');
  ok(/if \(!yes\) presenceStop\(\);/.test(pj), 'izslēdzot — noņem no kartes uzreiz (A16: savs slēdzis)');
  ok(/presenceShowOn\(\) &&/.test(pj) && /!state\.testMode/.test(pj) && /PRESENCE_MIN_KMH = 15/.test(pj), 'sūta tikai ar piekrišanu, braucot, ne testa režīmā');
  ok(G('CZ_PRIVACY_VERSION') >= '2026-11-01', 'privātuma versija (v124 vai jaunāka)');
  const pr = fs.readFileSync(path.join(__dirname, '..', 'privacy.html'), 'utf8');
  ok(/Versija 2026-1[12]-\d\db?/.test(pr) && /monētu atlikums/.test(pr) && /uzticamības rādītājs/.test(pr) && /Tava vieta citu kartē/.test(pr), 'privātuma politika');
  for (const f of ['index.html']) {
    const html = fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
    ok(/id="garageBtn"[\s\S]{0,700}Garāža[\s\S]{0,200}id="garageBal"/.test(html), f + ': poga „Garāža” ar atlikumu');
    ok(/id="garageSheet"/.test(html) && /id="garageGrid"/.test(html), f + ': Garāžas logs');
    // B15: Garāža un citi braucēji — vēlā ielāde (lazy.js), secībā tēli → tēlu zīmējumi → Garāža → citi braucēji
    const lz = s => html.indexOf('<script type="text/x-cz-lazy" src="' + s);
    for (const s of ['skins-art.js', 'skins.js', 'garage.js', 'presence.js']) ok(lz(s) > html.indexOf('app-gl.js'), f + ': ' + s);
    ok(lz('skins-art.js') < lz('skins.js') && lz('skins.js') < lz('garage.js') && lz('garage.js') < lz('presence.js'), f + ': secība');
  }
  const app = czAppSrc();
  ok(/for \(const type of REPORT_PICKER\)/.test(app), 'izvēlē REPORT_PICKER');
  ok(app.includes("mk('JĀ', 'yes', 'yes'); mk('NĒ', 'no', 'no'); mk('Nezinu', 'skip', null);") && !app.includes('REPORT_PROMPT_MS'), 'A4: JĀ / NĒ / Nezinu, bez 7 s skaitītāja');
  ok(/mock: !!state\.testMode/.test(app), 'testa režīmā — bez monētām');
  ok(/it\.pending && !it\.mine\) reportsState\.pending\.set/.test(app), 'neapstiprinātos nezīmē, bet par tiem jautā');
  ok(!/reportAskStill|reportPassed/.test(app), 'vecais „Vēl ir?” pēc garāmbraukšanas noņemts');
});


test('v125: Garāža — 8 tēli × 10 dizaini (lapsām 8), „Mythic”, filtrs; katalogs = SQL = faili; bez valstu karogiem', () => {
  const c2 = vm.createContext({ console, Math, Map, Set, JSON, Number, String, Array, Object, encodeURIComponent, localStorage: { getItem: () => null, setItem() {} } });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'skins-art.js'), 'utf8'), c2);
  for (const f of ['skins.js', 'garage.js']) vm.runInContext(fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/if \(typeof module[\s\S]*$/m, ''), c2);
  const g = n => vm.runInContext(n, c2);
  const all = g('SKINS_DEFAULT'), CH = g('SKIN_CHARS'), rar = g('skinRarity');
  eq(all.length, 96, '8 tēli × 12 (katram 4 Mythic)');
  eq(new Set(all.map(s => s.id)).size, 96, 'unikāli id');
  for (const ch of ['bear', 'cat', 'panda', 'penguin', 'owl', 'bunny', 'raccoon']) {
    const set = all.filter(s => s.character === ch);
    ok(CH[ch], ch + ' nosaukums');
    eq(set.map(s => s.rarity).join(), 'common,common,common,rare,rare,rare,rare,rare,epic,epic,legendary,legendary', ch + ': 3 / 5 / 2 / 2 (Nr. 49)');
    eq(set.map(s => s.price).join(), '200,250,300,400,450,500,650,700,1200,1500,2000,2500', ch + ' cenas (Nr. 49: 750 → 700)');
  }
  eq(rar(300), 'common'); eq(rar(700), 'rare'); eq(rar(900), 'epic'); eq(rar(1500), 'epic'); eq(rar(2000), 'legendary');
  eq(g('SKIN_RARITY_LABEL').legendary, 'Leģendārs'); eq(g('SKIN_RARITY_LABEL').epic, 'Episks');
  const sql = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'coins-3-skins.sql'), 'utf8');
  const rows = [...sql.matchAll(/\('([a-z-]+)', '([^']+)', (\d+), '([a-z]+)', '(?:skins\/\1\.svg|skins-art\.js#\1)', '(?:skins\/\1-map\.svg|skins-art\.js#\1)', \d+\)/g)].map(m => m.slice(1, 5).join(':'));
  const p49 = p => (p === 350 ? 300 : p === 750 || p === 800 ? 700 : p);     // Nr. 49 cenas (coins-3-skins.sql paliek, kā palaists)
  eq(rows.map(r => { const a = r.split(':'); a[2] = p49(+a[2]); return a.join(':'); }).join(), all.map(s => [s.id, s.name, s.price, s.character].join(':')).join(), 'SQL rindas (pēc Nr. 49 cenām) = klienta katalogs');
  ok(/price >= 1000 then 'mythic'/.test(sql) && /drop function if exists public\.skins_list\(\)/.test(sql) && /grant execute on function public\.skins_list\(\) to anon, authenticated/.test(sql), 'SQL: mythic, skins_list ar tēlu');
  for (const s of all.filter(x => x.character === 'fox')) for (const f of [s.id + '.svg', s.id + '-map.svg'])
    ok(fs.existsSync(path.join(__dirname, '..', 'skins', f)), 'fails skins/' + f);
  for (const s of all.filter(x => x.character !== 'fox')) ok(/^<svg[\s\S]*<\/svg>$/.test(g('skinArtSvg')(s.id)), s.id + ' — zīmējums');
  ok(g('skinDataUrl')('bear-karalis').startsWith('data:image/svg+xml'), 'citi tēli — zīmēti pārlūkā (skins-art.js)');
  ok(g('skinDataUrl')('chef').startsWith('data:image/svg+xml'), 'lapsas — zīmētas');
  eq(g('skinDataUrl')('nav-tada'), '', 'nezināms tēls — nekas');
  const costumes = fs.readFileSync(path.join(__dirname, '..', 'tools', 'skins', 'costumes.js'), 'utf8') + fs.readFileSync(path.join(__dirname, '..', 'tools', 'skins', 'sets.js'), 'utf8');
  const art = fs.readFileSync(path.join(__dirname, '..', 'skins-art.js'), 'utf8');
  ok(art.includes(fs.readFileSync(path.join(__dirname, '..', 'tools', 'skins', 'sets.js'), 'utf8').split('\n').slice(2, 6).join('\n')), 'skins-art.js uzģenerēts no tools/skins (node tools/skins/build.js)');
  ok(!/flag|#9e1b32|Latvij/.test(art), 'arī pārlūka failā nav karogu');
  ok(!/flag|#9e1b32|Latvij/.test(costumes), 'nav valstu karogu (lietotne visai pasaulei)');
  ok(!/Astronauts/.test(costumes) && /Dziļjūras nirējs/.test(costumes), 'pandas astronauts nomainīts');
  const vis = g('garageVisible');
  eq(vis(all, 'panda', null).length, 12); eq(vis(all, 'fox', null).length, 12); eq(vis(all, 'all', null).length, 96);
  eq(vis(all, 'mine', { owned: ['chef', 'owl-fenikss'] }).map(s => s.id).join(), 'chef,owl-fenikss', '„Mani”');
  const css = fs.readFileSync(path.join(__dirname, '..', 'style-gl.css'), 'utf8');
  ok(/\.gr-card\.rar-mythic/.test(css) && /\.gr-chip\.on/.test(css), 'CSS');
  for (const f of ['index.html']) ok(/id="garageChars"/.test(fs.readFileSync(path.join(__dirname, '..', f), 'utf8')), f + ': filtrs');
});


test('v131 → 29.11.2026: ☰ izvēlne un iestatījumi pa sadaļām (galvenā lapa → apakšlapas), bottom sheet', () => {
  for (const f of ['index.html']) {
    const h = fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
    const set = h.slice(h.indexOf('id="settings"'), h.indexOf('</section>', h.indexOf('id="settings"')));
    const pages = ['main', 'general', 'map', 'alerts', 'traffic', 'about'];
    let at = 0;
    for (const pg of pages) { const x = set.indexOf('<div class="set-page" data-page="' + pg + '"'); ok(x > at, f + ': lapa ' + pg + ' pareizā secībā'); at = x; }
    for (const pg of pages.slice(1)) ok(set.includes('data-set-page="' + pg + '"'), f + ': galvenajā lapā saite uz ' + pg);
    for (const id of ['settingsTitle', 'closeSettings', 'setBack', 'trafficRows', 'trafficShare', 'trafficShow', 'trHelpersSet', 'masterSwitch', 'catList', 'warnSwitch',
      'arrowColors', 'markerAnim', 'markerAnimTest', 'themeSelect', 'viewSelect', 'northUp', 'autoZoom', 'accountBtn', 'devBox', 'testSwitch', 'testSpeedRow', 'testSpeed', 'testSpeedVal', 'mlyToken', 'mlySave', 'mlyNote', 'devOff', 'langSelect'])
      ok(h.includes('id="' + id + '"'), f + ': ' + id + ' saglabāts');
    const page = pg => {
      const k = set.indexOf('<div class="set-page" data-page="' + pg + '"'), e = set.indexOf('<div class="set-page"', k + 10);
      return set.slice(k, e > 0 ? e : set.length);
    };
    ok(page('map').includes('id="themeSelect"') && page('map').includes('id="viewSelect"') && page('map').includes('id="arrowColors"'), f + ': Kartes attēlojums — tumšais režīms, 3D/2D, bulta');
    ok(page('alerts').includes('id="masterSwitch"') && page('traffic').includes('id="trafficShare"') && page('general').includes('id="langSelect"'), f + ': slēdži savās lapās');
    ok(page('main').includes('id="devBox"'), f + ': izstrādātājam — galvenās lapas apakšā');
    ok(/Dalīties ar ātrumu anonīmi<\/b><small>Tikai ātrums un aptuvenā vieta, bez vārda\. Glabājas 28 dienas\.<\/small>/.test(set) && /<summary>Vairāk<\/summary>/.test(set), f + ': īsa rinda + „Vairāk”');
    ok(/href="terms\.html" target="_blank"/.test(page('about')) && /href="privacy\.html" target="_blank"/.test(page('about')), f + ': noteikumi un privātums — Par lietotni');
    ok(/<summary>.*Datu avoti/.test(set), f + ': datu avoti atverami');
    ok((set.match(/class="set-ic"/g) || []).length >= 14, f + ': ikonas');
    ok(/class="set-grab"/.test(set), f + ': vilkšanas rokturis');
    const form = h.slice(h.indexOf('id="searchForm"'), h.indexOf('</form>'));
    ok(form.includes('id="menuBtn"') && !form.includes('id="settingsBtn"'), f + ': ☰ meklēšanas joslā pa kreisi');
    const dr = h.slice(h.indexOf('id="menuDrawer"'), h.indexOf('<!-- Nākamais pagrieziens'));
    for (const go of ['ridesBtn', 'placesBtn', 'parkBtn', 'reportBtn', 'garageBtn']) ok(dr.includes('data-go="' + go + '"') && h.includes('id="' + go + '"'), f + ': izvēlnē ' + go);
    ok(dr.includes('id="settingsBtn"') && dr.includes('id="menuThemeBtn"') && dr.includes('mailto:support.travel24@gmail.com'), f + ': izvēlnē iestatījumi, tumšais režīms, palīdzība');
    ok(!/id="fabMore"|id="toggleSigns"/.test(h), f + ': v132 — ⋯ un „Zīmes/Brīdin.” poga noņemta (dublēja galveno slēdzi)');
    ok(/<a id="call112" class="call-112" href="tel:112" hidden>/.test(h) && /Zvanīt 112/.test(h), f + ': v133 — poga „Zvanīt 112”');
    ok(!/[A-Za-z]{4,} (settings|Settings)/.test(set.replace(/<[^>]+>/g, '')), f + ': bez angļu teksta');
    ok(h.indexOf('<script src="theme.js') > 0 && h.indexOf('<script src="theme.js') < h.indexOf('<link rel="stylesheet" href="style-gl.css'), f + ': theme.js pirms CSS (bez zibsnīšanas naktī)');
  }
  const app = czAppSrc();
  ok(/\$\('call112'\)\.hidden = catId !== 'crisis'/.test(app), 'v133: 112 rāda tikai ārkārtas kategorijā');
  ok(!/toggleSigns|fabMore/.test(app) && app.includes("for (const b of [$('settingsBtn'), $('menuBtn')]) if (b) b.classList.toggle('dot', !state.signsOn);"), 'v132: sarkanais punkts uz ☰ (un iestatījumu punkta), kad brīdinājumi izslēgti');
  ok(app.includes("segmentize($('themeSelect')); segmentize($('viewSelect')); segmentize($('markerAnim'));"), 'tumšais režīms, kartes skats, animācija — segmentu pogas');
  const seg = app.slice(app.indexOf('function segmentize('), app.indexOf('function toggleSettings('));
  ok(/select\.dispatchEvent\(new Event\('change'/.test(seg) && /select\.addEventListener\('change', sync\)/.test(seg), 'sinhronizē abos virzienos');
  const ws = app.slice(app.indexOf('function wireSettingsSheet('), app.indexOf('\n}\n', app.indexOf('function wireSettingsSheet(')));
  ok(/e\.key === 'Escape'/.test(ws) && /dy > 90\) toggleSettings\(false\)/.test(ws), 'aizveras ar Esc un velkot uz leju');
  ok(/\$\('catList'\)\.hidden = alertsMode;/.test(app), 'zīmju saraksts brīdinājumu režīmā paslēpts (loģika nemainīta)');
  const css = fs.readFileSync(path.join(__dirname, '..', 'style-gl.css'), 'utf8');
  ok(/\.set-sheet \.switch \{ width: 52px; height: 32px;/.test(css), 'slēdži 52 × 32');
  ok(/\.set-seg button \{ min-height: 44px;/.test(css) && /\.set-seg button\.on \{ background: var\(--accent\); color: #fff;/.test(css), 'segmenti ≥ 44 px, aktīvais akcenta krāsā');
  ok(/\.set-sheet \.color-swatch \{ position: relative; width: 42px; height: 42px; \}/.test(css) && /color-swatch\[aria-pressed="true"\]::after/.test(css), 'krāsas ≥ 40 px ar ķeksīti');
  ok(/\.set-row \{ min-height: 56px;/.test(css), 'rindas ≥ 56 px');
});

test('v127: nobraucot no maršruta — pārrēķina no manas vietas uz priekšu (ar virzienu), arī ar vāju GPS', async () => {
  const off = G('isOffRoute'), rb = G('routeBearingAt'), req = G('requestRoute');
  ok(off(60, 10, 0, 50), '60 m prom ar labu GPS — nobraucis');
  ok(!off(30, 10, 5, 50), '30 m, tas pats virziens — vēl uz maršruta (GPS kļūda)');
  ok(off(30, 10, 90, 40), 'blakus ielā citā virzienā — nobraucis');
  ok(!off(30, 10, 90, 5), 'stāvot virziens neskaitās');
  ok(off(80, 50, null, 30), 'vājš GPS (50 m) — 80 m prom skaitās (agrāk neskaitījās nemaz)');
  ok(!off(60, 50, null, 30), 'vājš GPS — 60 m vēl var būt kļūda');
  ok(!off(300, 150, null, 30), 'ļoti neprecīzs GPS — nevērtē');
  const route = { coords: [[24.1, 56.95], [24.1, 56.96]], cum: [0, 1113] };
  ok(Math.abs(rb(route, { idx: 0 }) - 0) < 1, 'maršruta virziens uz ziemeļiem');
  const urls = [];
  const old = vm.runInContext('typeof fetch', ctx);
  ctx.fetch = async u => { urls.push(u); return { ok: true, json: async () => ({ code: 'Ok', routes: [{ distance: 100, duration: 10, legs: [{ steps: [
    { geometry: { coordinates: [[24.1, 56.95], [24.1, 56.951]] }, maneuver: { type: 'depart' } },
    { geometry: { coordinates: [[24.1, 56.951], [24.1, 56.951]] }, maneuver: { type: 'arrive' } }] }] }] }) }; };
  await req({ lat: 56.95, lng: 24.1 }, { lat: 56.96, lng: 24.1 }, { bearing: 371.4 });
  ok(/&bearings=11,60;/.test(urls[0]), 'pieprasījumā braukšanas virziens (normalizēts)');
  await req({ lat: 56.95, lng: 24.1 }, { lat: 56.96, lng: 24.1 });
  ok(!/bearings/.test(urls[1]), 'bez virziena — parasts maršruts');
  delete ctx.fetch;
  const app = czAppSrc();
  const rr = app.slice(app.indexOf('async function reroute('), app.indexOf('// Testa režīmā: simulēts brauciens'));
  ok(/requestRoute\(state\.me, state\.nav\.dest, \{ bearing:/.test(rr) && !/cachedRoute/.test(rr), 'pārrēķins ar virzienu, bez kešatmiņas');
  ok(/isOffRoute\(p\.loc\.off, state\.me\.accuracy, hd, state\.me\.speedKmh\)/.test(app) && /REROUTE_GAP_MS = 8000/.test(app), 'nobraukšanas pārbaude, ik 8 s');
});


test('v128: 50 → 70 bez 70 zīmes datos — OSM maxspeed uzvar atmiņu; aptuvens ierobežojums nekrāso sarkanu', () => {
  const app = czAppSrc();
  const fn = app.slice(app.indexOf('function resolveSpeedLimit('), app.indexOf('const speedHold'));
  ok(/speedMemoOsm\.limit = explicitOsm \? explicitOsm\.limit : null/.test(fn), 'atceras OSM vērtību zīmes vietā');
  ok(fn.includes('if (!(explicitOsm && explicitOsm.limit !== speedMemoOsm.limit)) { sign = mem.limit;'), 'OSM mainījies → zīmes atmiņu neizmanto');
  // simulate: memory 50 from a sign; OSM on that stretch 50; later OSM says 70
  const memo = { s: null, limit: null };
  const pick = (mem, osm) => { if (memo.s !== mem.s) { memo.s = mem.s; memo.limit = osm; } return osm != null && osm !== memo.limit ? osm : mem.limit; };
  const sign50 = { id: 'z' };
  eq(pick({ s: sign50, limit: 50 }, 50), 50, 'pie zīmes — 50');
  eq(pick({ s: sign50, limit: 50 }, 70), 70, 'OSM kļūst 70 → 70 (agrāk palika 50 un rādīja sarkanu pie 68)');
  eq(pick({ s: sign50, limit: 50 }, null), 50, 'OSM nav zināms → paliek zīme');
  const isOver = G('isOverspeed');
  eq(isOver(68, { limit: 70 }), false); eq(isOver(68, { limit: 50 }), true, 'zināms 50 → brīdina');
  eq(isOver(68, { limit: 50, approx: true }), false, 'minēts 50 → nebrīdina');
});


test('v129: spidometrs — aplis līdz atļautajam, sarkanā svītra pārsniedzot, zīme blakus, stāvot 0', () => {
  const app = czAppSrc();
  const src = app.slice(app.indexOf('function renderSpeedo('), app.indexOf('// ---------- Laika ierobežojumi'));
  const els = {}; const mk = id => els[id] || (els[id] = { id, textContent: '', hidden: false, title: '', attrs: {}, cls: new Set(),
    setAttribute(k, v) { this.attrs[k] = v; }, classList: { toggle: (c, on) => { const e = els[id]; on ? e.cls.add(c) : e.cls.delete(c); },
      add: c => els[id].cls.add(c), remove: c => els[id].cls.delete(c), contains: c => els[id].cls.has(c) } });
  const render = new Function('$', 'czSpeedUnit', 'czCountryCurrent', 'czKmhTo', 'const SPEEDO_PARK_MS = 3000;\n' + src + '\nreturn renderSpeedo;')(mk, () => 'km/h', () => null, v => v);
  render(38, { limit: 50 }, false);
  eq(els.speedValue.textContent, '38'); eq(els.speedoArc.attrs['stroke-dasharray'], '76.0 100', '38/50 = 76 %');
  eq(els.speedoOver.attrs['stroke-dasharray'], '0.0 100'); eq(els.limitSign.hidden, false); eq(els.limitSignValue.textContent, '50');
  render(83, { limit: 70 }, true);
  eq(els.speedoOver.attrs['stroke-dasharray'], '43.3 100', '+13 no 30 → 43 % sarkanā'); eq(els.limitSignValue.textContent, '70');
  render(130, { limit: 90 }, true); eq(els.speedoOver.attrs['stroke-dasharray'], '100.0 100', 'vairāk par +30 — pilna');
  render(1.2, { limit: 50 }, false); eq(els.speedValue.textContent, '0', 'stāvot — 0'); ok(els.limitBadge.cls.has('stopped'));
  ok(/SPEEDO_PARK_MS = 3000/.test(app) && /badge\.classList\.add\('parked'\)/.test(src) && /badge\.classList\.remove\('parked'\)/.test(src), 'v130: stāvot 3 s — zīme izgaist, braucot atgriežas');
  const css = fs.readFileSync(path.join(__dirname, '..', 'style-gl.css'), 'utf8');
  ok(/\.limit-badge\.parked \.speedo-limit \{ opacity: 0/.test(css) && /\.speedo-limit, \.speedo-ring \{ transition: opacity/.test(css), 'v130: maiga pāreja');
  render(null, null, false); eq(els.speedValue.textContent, '–'); eq(els.limitSign.hidden, true, 'nezināms ierobežojums — zīmes nav');
  render(45, { limit: 50, approx: true }, false); ok(els.limitSign.cls.has('approx'), 'minēts — pelēka zīme');
  for (const f of ['index.html']) {
    const h = fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
    ok(/id="limitSign"/.test(h) && /id="speedoArc"/.test(h) && /id="speedoOver"/.test(h), f + ': aplis un zīme');
  }
});

// ---------- Coins: community reports, confirmations, Garāža (supabase/coins-1.sql) ----------
test('Coins: SQL — report types config, validated confirmations, daily cap, atomic purchases, permissions', () => {
  const sql = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'coins-1.sql'), 'utf8');
  const fnOf = name => { const i = sql.indexOf('function public.' + name + '('); return sql.slice(i, sql.indexOf('$$;', sql.indexOf('$$', i) + 2)); };
  // config: 5 types with Latvian labels/questions and lifetimes
  for (const [id, label, min, q] of [['police', 'Policija', 45, 'Vai policija vēl ir šeit?'], ['camera-mobile', 'Radars', 60, 'Vai radars vēl ir šeit?'],
    ['jam', 'Sastrēgums', 20, 'Vai sastrēgums vēl ir?'], ['accident', 'Avārija', 60, 'Vai avārija vēl ir šeit?'], ['obstacle', 'Šķērslis', 30, 'Vai šķērslis vēl ir uz ceļa?']]) {
    ok(new RegExp(`\\('${id}',\\s*'${label}',\\s*'[a-z-]+',\\s*${min},\\s*'${q.replace('?', '\\?')}'`).test(sql), id + ': config row');
  }
  const rc = fnOf('report_confirm');
  for (const code of ['own_report', 'already_answered', 'not_nearby', 'not_driving', 'wrong_direction', 'poor_gps', 'gps_suspect']) ok(rc.includes(code), 'report_confirm checks ' + code);
  ok(/wallet_award\(me, t\.coin_reward, 'answer'/.test(rc) && /wallet_award\(r\.user_id, t\.author_bonus, 'author_bonus'/.test(rc), 'coins: answer + author bonus, decided on the server');
  ok(/streak >= 2/.test(fnOf('report_vote_apply')), 'two NO in a row hide the report');
  const buy = fnOf('skin_buy');
  ok(/wallet_can_spend\(me\)/.test(buy) && /wallet_lock\(me\)/.test(buy) && /balance < s\.price/.test(buy) && /balance = balance - s\.price/.test(buy) && /insert into user_skins/.test(buy), 'purchase: account check, row lock, balance, deduct, grant');
  ok(/email_confirmed_at is not null/.test(fnOf('wallet_can_spend')), 'spending needs a confirmed e-mail account');
  ok(fs.existsSync(path.join(__dirname, 'coins-test.sql')), 'database scenario test present');
});

// ---------- F19: Stripe webhook + „Sinhronizēt ar Stripe” ----------
test('F19: stripe-webhook — apstrādā maksājuma, atmaksas un (B18) strīdu notikumus (uzvedība — B18 testi)', () => {
  const wh = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'functions', 'stripe-webhook', 'index.ts'), 'utf8');
  for (const e of ['checkout.session.completed', 'checkout.session.async_payment_succeeded', 'checkout.session.async_payment_failed', 'checkout.session.expired',
    'charge.refunded', 'refund.updated', 'refund.failed', 'charge.dispute.created', 'charge.dispute.closed'])
    ok(wh.includes(`'${e}'`), e);
});
test('F19: ride-pay „sync” — tikai īpašniekam, pa daļām; admin.html poga ar ziņu pie pogas', () => {
  const rp = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'functions', 'ride-pay', 'index.ts'), 'utf8');
  const c = rp.slice(rp.indexOf("case 'sync'"), rp.indexOf("case 'refund_sync'"));
  ok(c.indexOf("rpc/is_app_admin") > 0 && c.indexOf("rpc/is_app_admin") < c.indexOf('sdb('), 'īpašnieka pārbaude pirms datiem');
  ok(/status=in\.\(created,paid\)/.test(c) && /offset=\$\{offset\}/.test(c), 'negalīgie, pa daļām');
  ok(/client_reference_id: oid/.test(rp) && /metadata: \{ offer_id: oid \}/.test(rp) && /transfer_data: \{ destination(: acct)? \}/.test(rp), 'sesijā brauciena ID; destination charges');
  const js = fs.readFileSync(path.join(__dirname, '..', 'admin.js'), 'utf8');
  ok(/action: 'sync', offset/.test(js) && /Pārbaudīti \$\{checked\}, atjaunoti \$\{updated\}/.test(js) && /await admLoad\(\)/.test(js), 'poga, rezultāts, pārlāde');
  const f = js.slice(js.indexOf('async function admSync'), js.indexOf('async function admFees'));
  ok(!/admSay\(/.test(f) && /msg\.textContent = adm\.syncMsg\.text/.test(f), 'kļūda pie pogas, ne kopējā ziņā');
});

// ---------- F20: „Ziņot” — pareizs iemesls, kāpēc nav atrašanās vietas ----------
test('F20: getLocationState un „Ziņot” logs — liegts / meklē / nav pieejams, pogas pelēkas', () => {
  const app = czAppSrc();
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const rep = fs.readFileSync(path.join(__dirname, '..', 'reports.js'), 'utf8');
  ok(/function getLocationState\(\)/.test(app) && /return 'denied'/.test(app) && /return 'unavailable'/.test(app) && /return 'searching'/.test(app), 'viens stāvoklis visai lietotnei');
  ok(/state\.me && \(state\.testMode \|\| gpsState !== 'denied'\)\) return 'ok'/.test(app), 'testa režīmā ar klikšķi — var ziņot');
  ok(/gpsTimeouts >= 2/.test(app) && /gpsTimeouts = kind === 'timeout' \? gpsTimeouts \+ 1 : 0/.test(app), 'atkārtots TIMEOUT → nav pieejams');
  ok(app.includes("'Atrašanās vieta nav atļauta — ieslēdz to, lai varētu ziņot.', 'Kā ieslēgt?'") && app.includes("'Meklē tavu atrašanās vietu…'") &&
     app.includes("'Mēģināt vēlreiz'"), 'teksti un pogas');
  ok(/b\.disabled = !ok/.test(app), 'tipu pogas pelēkas, kamēr vietas nav');
  ok(/reportSheet'\)\.hidden\) reportGpsRefresh\(\)/.test(app.slice(app.indexOf('function onFix'), app.indexOf('function onFix') + 3500)), 'vieta pienāk — logs atjaunojas');
  ok(/id="reportGps"/.test(html) && /id="reportGpsBtn"/.test(html), 'ziņa logā, ne statusa joslā');
  ok(!/pagaidi, kamēr GPS/.test(app + rep + html), 'maldinošais teksts izņemts');
  const fn = app.slice(app.indexOf('function reportGpsRefresh'), app.indexOf('function reportPlace'));
  ok(!/setStatus/.test(fn), 'bez setStatus');
});

// ---------- F21: iestatījumi latviski ----------
test('F21: „Marķieru animācija” — nosaukumi latviski, vērtības nemainītas', () => {
  for (const f of ['index.html']) {
    const h = fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
    ok(h.includes('<option value="pop">Uzlēciens</option>') && h.includes('<option value="morph">Pārveidošanās</option>'), f + ': latviski, vērtības pop / morph');
    const set = h.slice(h.indexOf('id="settings"'), h.indexOf('id="devBox"'));
    ok(!/Elegant|Morph</.test(set), f + ': nav angļu nosaukumu');
  }
  const app = czAppSrc();
  ok(/store\.get\('markerAnim', 'pop'\)/.test(app) && /\bpop: \{ ms:/.test(app) && /\bmorph: \{ ms:/.test(app), 'saglabātās vērtības der kā līdz šim');
});

// ---------- F22: vietu kategorija latviski ----------
test('F22: „Elektroauto uzlāde” — nav „EV”, id un OSM vaicājums nemainīti', () => {
  const pl = fs.readFileSync(path.join(__dirname, '..', 'places.js'), 'utf8');
  ok(/\{ id: 'ev', +label: 'Elektroauto uzlāde', +color: '#0c8599', q: \['nwr\["amenity"="charging_station"\]'\]/.test(pl), 'teksts mainīts, id ev un vaicājums tie paši');
  ok(/"ev": \["amenity:charging_station"\]/.test(pl), 'Photon birkas nemainītas');
  for (const f of ['places.js', 'app-gl.js', 'app-places-gl.js', 'index.html'])
    ok(!/(label|title|textContent|aria-label)[^\n]*\bEV\b/.test(fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/\/\/.*$/gm, '')), f + ': nav „EV” redzamos tekstos');
});

// ---------- F23: atceltie statistikā = atceltie „Mani braucieni” ----------
test('F23: atcelti braucieni + atsaukti pieprasījumi = atceltie vēsturē (demo, SQL, UI)', async () => {
  const S = G('LocalRideStore'), wd = G('rideHistWithdrawn');
  const mem = { d: {}, getItem(k) { return this.d[k] ?? null; }, setItem(k, v) { this.d[k] = v; } };
  const pas = new S(mem, 'k'); await pas.saveProfile({ name: 'Anna' });
  const drv = new S(mem, 'k'); drv.id = 'drv'; await drv.saveProfile({ name: 'Jānis' });
  const st0 = await pas.myStats(); eq(st0.passenger_withdrawn, 0, 'jauns konts — 0');
  const req = { from_lat: 56.95, from_lng: 24.10, to_lat: 56.95, to_lng: 24.20, from_name: 'A', to_name: 'B', seats: 1, note: '', depart_at: new Date().toISOString() };
  const r1 = await pas.createRequest(req); await drv.offer(r1.id, { eta_min: 3 });
  const o1 = (await pas.offersFor(r1.id))[0]; await pas.respond(o1.id, 'accepted'); await drv.cancelOffer(o1.id);   // atcelts brauciens
  for (let i = 0; i < 3; i++) { const r = await pas.createRequest(req); await pas.setRequestStatus(r.id, 'cancelled'); }           // 3 atsaukti
  const st = await pas.myStats(), h = await pas.myHistory();
  const canc = h.filter(x => x.status !== 'done');
  eq(st.passenger_cancelled, 1, 'atcelti braucieni'); eq(st.passenger_withdrawn, 3, 'atsaukti pieprasījumi');
  eq(st.passenger_cancelled + st.passenger_withdrawn, canc.length, 'kopā = atceltie vēsturē');
  eq(canc.filter(wd).length, 3, 'vēsturē atšķirami');
  const ui = fs.readFileSync(path.join(__dirname, '..', 'rides-ui.js'), 'utf8');
  ok(/'Kā pasažieris — atsaukti pieprasījumi'/.test(ui) && /RIDE_CANCELLED_NOTE = 'Braucieni, kuriem jau bija saskaņots šoferis'/.test(ui), 'statistikas rindas un paskaidrojums');
  ok(/'atsaukts pieprasījums' : 'atcelts brauciens'/.test(ui) && /'Pieprasījums atsaukts' : 'Brauciens atcelts'/.test(ui), 'vēsturē „atsaukts” / „atcelts”');
  const adm = fs.readFileSync(path.join(__dirname, '..', 'admin.js'), 'utf8');
  ok(/admRow\('Atcelti braucieni', a\.cancelled_rides/.test(adm) && /admRow\('Atsaukti pieprasījumi', a\.withdrawn/.test(adm), 'admin lapa');
  const sql = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'stats-2-f23.sql'), 'utf8');
  ok(/'passenger_withdrawn'/.test(sql) && /'cancelled_rides'/.test(sql) && /'withdrawn'/.test(sql), 'SQL lauki');
});

// ---------- F24: vietu nosaukumi — apraksti no OSM netiek rādīti kā nosaukums ----------
test('F24: placeDisplayName / isGenericName — name:lv, īsti nosaukumi, kategorija · zīmols', () => {
  const d = G('placeDisplayName'), gen = G('isGenericName'), ev = G('evInfo');
  eq(d({ name: 'EV charging type 2', operator: 'Elektrum' }, 'ev'), 'Elektroauto uzlāde · Elektrum');
  eq(d({ name: 'EV charging type 2' }, 'ev'), 'Elektroauto uzlāde');
  eq(d({ name: 'Ignitis' }, 'ev'), 'Ignitis', 'zīmolu netulko');
  eq(d({ name: 'EV charger', 'name:lv': 'Uzlāde pie Akropoles' }, 'ev'), 'Uzlāde pie Akropoles', 'name:lv');
  eq(d({ name: 'Parking' }, 'parking'), 'Stāvvieta');
  eq(d({ name: 'Car wash' }, 'carwash'), 'Auto mazgātava', 'vienskaitlī'); eq(d({ name: 'Automazgātava' }, 'carwash'), 'Auto mazgātava');
  eq(d({ name: 'Pharmacy', brand: 'Benu' }, 'pharmacy'), 'Aptieka · Benu');
  eq(d({}, 'ev'), 'Elektroauto uzlāde', 'bez name'); eq(d(undefined, 'fuel'), 'Degviela');
  eq(d({ name: 'Uzlādes stacija', network: 'Elektrum' }, 'ev'), 'Elektroauto uzlāde · Elektrum', 'nerāda „· Uzlādes stacija”');
  eq(d({ name: 'Charging point', operator: 'Charging point' }, 'ev'), 'Elektroauto uzlāde', 'arī operators vispārīgs');
  ok(!gen('Elektrum EV charging', 'ev') && !gen('Tesla Supercharger', 'ev') && !gen('Station Cafe', 'coffee'), 'ar īstu vārdu — nav vispārīgs');
  ok(gen('  EV-Charging  (Type 2, 22kW) ', 'ev') && gen('CHAdeMO / CCS 50 kW', 'ev') && gen('Car Park', 'parking') && gen('WC', 'parking'), 'apraksti, pieturzīmes, kW');
  eq(ev({ 'socket:type2': '2', 'socket:type2_combo': '1', 'socket:type2_combo:output': '50 kW', capacity: '3' }).join(' · '), 'Type 2, CCS · līdz 50 kW · 3 vietas');
  eq(ev({}).length, 0, 'bez datiem — otrās rindas nav');
  const P = G('parsePlaces');
  const r = P([{ type: 'node', id: 1, lat: 56.95, lon: 24.1, tags: { amenity: 'charging_station', name: 'EV charging type 2', operator: 'Elektrum', 'socket:type2': '2', 'socket:type2:output': '22 kW' } },
    { type: 'node', id: 2, lat: 56.9501, lon: 24.1001, tags: { amenity: 'charging_station', name: 'EV charging' } },
    { type: 'node', id: 3, lat: 56.9502, lon: 24.1002, tags: { amenity: 'charging_station', name: 'EV charger' } }], 'ev', 56.95, 24.1);
  eq(r.map(x => x.name).join(' | '), 'Elektroauto uzlāde · Elektrum | Elektroauto uzlāde | Elektroauto uzlāde', 'divas dažādas stacijas ar vienādu rādāmo nosaukumu paliek');
  eq(r[0].osmName, 'EV charging type 2', 'oriģinālais nosaukums saglabāts'); eq(r[0].extra.join(' · '), 'Type 2 · līdz 22 kW');
  const ph = G('parsePhotonPlaces')([{ properties: { osm_type: 'N', osm_id: 5, name: 'Parking' }, geometry: { coordinates: [24.1, 56.95] } }], 'parking', 56.95, 24.1);
  eq(ph[0].name, 'Stāvvieta', 'Photon'); eq(G('parseTilePlaces')([{ properties: { subclass: 'charging_station', name: 'EV charging' }, geometry: { type: 'Point', coordinates: [24.1, 56.95] } }], 'ev', 56.95, 24.1)[0]?.name ?? 'Elektroauto uzlāde', 'Elektroauto uzlāde', 'kartes flīzes');
  const m = G('mergePlaceDetails')([{ id: 'node5', cat: 'parking', name: 'Stāvvieta', osmName: 'Parking', extra: [] }], [{ type: 'node', id: 5, tags: { name: 'Parking', operator: 'Rīgas satiksme' } }]);
  eq(m[0].name, 'Stāvvieta · Rīgas satiksme', 'papildinājums fonā — tā pati funkcija');
  const pl = fs.readFileSync(path.join(__dirname, '..', 'places.js'), 'utf8');
  ok(!/t\.name \|\| t\.brand|p\.name \|\| c\.label/.test(pl), 'vecā nosaukumu izvēle izņemta');
  const app = czAppSrc();
  ok(/isGenericName\(p\.name, p\.cat\) \? \{ name: placeLabelOne\(p\.cat\) \}/.test(app), 'vecā kešatmiņa — rādot, ne mainot');
});

// ---------- Domēns growlab.cc ----------
test('Domēns: CNAME = growlab.cc, ride-pay atļauj atgriešanos uz growlab.cc', () => {
  eq(fs.readFileSync(path.join(__dirname, '..', 'CNAME'), 'utf8').trim(), 'growlab.cc');
  const rp = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'functions', 'ride-pay', 'index.ts'), 'utf8');
  ok(/APP_URLS = \['https:\/\/growlab\.cc\/', 'https:\/\/www\.growlab\.cc\/'/.test(rp), 'ride-pay atgriešanās adreses');
  ok(!/APP_URLS[^\n]*'https?:\/\/[^']*\*/.test(rp), 'bez aizstājējzīmēm');
});

// ---------- F16: administrēšanas lapa ----------
test('F16: admin.html — atsevišķa sesija, servera pārbaude, nav e-pasta', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'admin.html'), 'utf8');
  const js = fs.readFileSync(path.join(__dirname, '..', 'admin.js'), 'utf8');
  const sql = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'stats-f16.sql'), 'utf8');
  ok(/name="robots" content="noindex, nofollow"/.test(html), 'noindex');
  ok(/localStorage\.getItem\('cz\.admin\.' \+ k\)/.test(js) && /new CzAuth\(RIDES_CONFIG, \{ storage: admStorage \}\)/.test(js), 'atsevišķa sesija — lietotnes konts nemainās');
  ok(js.indexOf("admRpc('is_app_admin')") < js.indexOf("admRpc('admin_stats')"), 'vispirms is_app_admin');
  ok(!/service_role|sk_(test|live)_/.test(js + html), 'nav slepenu atslēgu');
  ok(!/[A-Za-z0-9._%+-]+@(?!example\.|epasts\.lv)[A-Za-z0-9.-]+\.[a-z]{2,}/.test(js + html + sql), 'nav īsta e-pasta');
  const fn = name => { const i = sql.indexOf('function public.' + name + '('); return sql.slice(i, sql.indexOf('$$;', sql.indexOf('$$', i) + 2)); };
  ok(/if not is_app_admin\(\) then raise exception 'forbidden'/.test(fn('admin_user_reports')) && /if not is_app_admin\(\) then raise exception 'forbidden'/.test(fn('admin_user_report_set')), 'ziņojumi — tikai īpašniekam');
  ok(/new\.email_confirmed_at is not null/.test(fn('app_admin_from_pending')), 'īpašnieks tikai ar apstiprinātu e-pastu');
});

// ---------- A01 (audits 07.11.2026): piedāvājuma dalībnieki nemaināmi ----------
// Uzvedību pārbauda tests/rides-guard-test.sql (lokālā PostgreSQL); šeit — ka lietotne joprojām sūta tikai {status}
// (citādi kolonnu tiesības produkcijā to noraidītu) un ka labojuma fails nav pazudis.
test('A01: dalībnieku aizsardzība un lietotne maina tikai statusu', () => {
  const sql = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'rides-13-guard.sql'), 'utf8');
  const js = fs.readFileSync(path.join(__dirname, '..', 'rides.js'), 'utf8');
  const patches = [...js.matchAll(/_rest\(`(ride_offers|ride_requests)\?[^`]*`, \{ method: 'PATCH'[^\n]*?body: JSON\.stringify\((\{[^)]*\})\)/g)];
  ok(patches.length >= 4, 'atrasti lietotnes PATCH pieprasījumi (' + patches.length + ')');
  for (const m of patches) ok(/^\{ status(: '[a-z]+')? \}$/.test(m[2]), m[1] + ' PATCH sūta tikai status: ' + m[2]);
  ok(!/(ride_offers|ride_requests)[^\n]*resolution=merge-duplicates/.test(js), 'nav upsert uz šīm tabulām (tam vajadzētu UPDATE tiesības)');
  ok(fs.existsSync(path.join(__dirname, 'rides-guard-test.sql')), 'SQL scenārija tests ir repozitorijā');
});

// ---------- A02 (audits 07.11.2026): pieņemšana vienā servera transakcijā ----------
// Uzvedību (arī divas sesijas vienlaikus) pārbauda tests/rides-accept-test.sql un tests/rides-accept-parallel.sh.
test('A02: pieņemšana caur ride_offer_accept, vecais ceļš tikai ja funkcijas vēl nav', async () => {
  const S = G('SupabaseRideStore'), missing = G('rideRpcMissing'), errText = G('rideErrorText');
  const mk = handler => { const st = Object.create(S.prototype); st.auth = { userId: 'me' }; st.calls = [];
    st._rest = async (p, o = {}) => { st.calls.push({ p, method: o.method || 'GET', body: o.body }); return handler(p, o); }; return st; };
  const err = (status, body) => Object.assign(new Error('Datubāze: ' + status), { status, body });
  // 1) Funkcija ir — tikai viens izsaukums, bez tiešiem PATCH
  let st = mk(() => ({ ok: true, already: false }));
  await st.respond('o1', 'accepted');
  eq(st.calls.length, 1); eq(st.calls[0].p, 'rpc/ride_offer_accept'); eq(st.calls[0].method, 'POST'); eq(st.calls[0].body, JSON.stringify({ oid: 'o1' }));
  // 2) Funkcijas vēl nav serverī (404 PGRST202) — vecais trīs soļu ceļš
  st = mk(p => { if (p.startsWith('rpc/')) throw err(404, '{"code":"PGRST202","message":"Could not find the function public.ride_offer_accept(oid)"}'); return [{ id: 'o1', request_id: 'r1' }]; });
  await st.respond('o1', 'accepted');
  eq(st.calls.map(c => c.method).join(','), 'POST,PATCH,PATCH,PATCH', 'rpc → pieņemt → matched → noraidīt pārējos');
  // 3) Servera atteikums (piem. otrā cilne) — NEkrīt atpakaļ uz veco ceļu, kļūda tiek parādīta
  st = mk(p => { if (p.startsWith('rpc/')) throw err(400, '{"code":"P0001","message":"request_not_open"}'); return []; });
  let caught = null; try { await st.respond('o1', 'accepted'); } catch (e) { caught = e; }
  ok(caught, 'kļūda nodota tālāk'); eq(st.calls.length, 1, 'nav tiešu PATCH pēc atteikuma');
  eq(errText(caught), 'Šis pieprasījums jau ir saskaņots vai atcelts.');
  // 4) Noraidīšana — joprojām tiešs PATCH {status}
  st = mk(() => [{ id: 'o1', request_id: 'r1' }]);
  await st.respond('o1', 'declined');
  eq(st.calls.length, 1); eq(st.calls[0].method, 'PATCH'); eq(st.calls[0].body, JSON.stringify({ status: 'declined' }));
  // rideRpcMissing atpazīst tikai īsto „funkcijas nav”
  ok(missing(err(404, 'PGRST202 ride_offer_accept'), 'ride_offer_accept'), '404 PGRST202');
  ok(!missing(err(404, 'PGRST202 cita_funkcija'), 'ride_offer_accept'), 'cita funkcija');
  ok(!missing(err(400, 'request_not_open'), 'ride_offer_accept'), '400 nav „funkcijas nav”');
  ok(!missing(new Error('Failed to fetch'), 'ride_offer_accept'), 'tīkla kļūda nav „funkcijas nav”');
  eq(errText(err(400, 'offer_not_pending')), 'Šoferis piedāvājumu atsauca vai tas vairs nav spēkā.');
  eq(errText(err(400, 'offer_not_found')), 'Piedāvājums vairs nav atrodams.');
  ok(/pārlādē lapu/.test(errText(err(403, 'Piedāvājumu pieņem tikai caur ride_offer_accept'))), 'vecā lietotne → pārlādēt');
  eq(errText(new Error('Failed to fetch')), 'Neizdevās. Pārbaudi internetu un mēģini vēlreiz.');
});
test('A02: demo krātuve — otru piedāvājumu pieņemt nevar', async () => {
  const L = G('LocalRideStore');
  const m = {}; const st = { getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, removeItem: k => { delete m[k]; } };
  const store = new L(st);
  store._save({ requests: [{ id: 'r1', user_id: store.id, status: 'open' }],
    offers: [{ id: 'o1', request_id: 'r1', driver_id: 'd1', status: 'pending' }, { id: 'o2', request_id: 'r1', driver_id: 'd2', status: 'pending' }] });
  await store.respond('o1', 'accepted');
  let d = store._load(); eq(d.requests[0].status, 'matched'); eq(d.offers[1].status, 'declined');
  let caught = null; try { await store.respond('o2', 'accepted'); } catch (e) { caught = e; }
  ok(caught && /request_not_open/.test(caught.message), 'otrais pieņemšanas mēģinājums atteikts');
  d = store._load(); eq(d.offers.filter(o => o.status === 'accepted').length, 1, 'viens pieņemts');
});
test('A02: SQL labojums un lietotnes pogas', () => {
  const sql = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'rides-14-accept.sql'), 'utf8');
  const fn = sql.slice(sql.indexOf('function public.ride_offer_accept'), sql.indexOf('$$;'));
  ok(/security definer/.test(fn) && /for update/.test(fn), 'funkcija ir security definer un bloķē pieprasījumu');
  ok(fn.indexOf('from ride_requests where id = rid for update') < fn.indexOf("update ride_offers set status = 'accepted'"), 'bloķē PIRMS maina');
  ok(/r\.user_id is distinct from me/.test(fn), 'pieņemt drīkst tikai pieprasījuma autors');
  const guard = sql.slice(sql.indexOf('function public.ride_guard_status'));
  ok(!/security definer/.test(guard.slice(0, guard.indexOf('$$;'))), 'statusa trigeris NAV security definer');
  ok(/old\.status in \('pending', 'accepted', 'declined'\)/.test(guard), 'šoferis var atcelt arī tikko noraidītu piedāvājumu');
  ok(sql.indexOf('rides-13-guard.sql') > 0, 'norādīta palaišanas secība');
  const ui = fs.readFileSync(path.join(__dirname, '..', 'rides-ui.js'), 'utf8');
  const rr = ui.slice(ui.indexOf('async function ridesRespond'), ui.indexOf('function ridesConfirmCancel'));
  ok(/b\.disabled = true/.test(rr) && /catch \(e\)/.test(rr) && /rideErrorText\(e\)/.test(rr) && /finally/.test(rr), 'pogas atslēdz, kļūdu parāda, sarakstu atjauno');
  ok(/ridesRespond\(e\.currentTarget, o\.id, 'accepted'\)|ridesRespond\([^)]*'accepted'\)/.test(ui) && /ridesRespond\([^)]*'declined'\)/.test(ui), 'abas pogas izmanto ridesRespond');
  ok(/cancelOffer\(o\.id\);[\s\S]{0,200}catch \(err\)[\s\S]{0,80}rideErrorText\(err\)/.test(ui), '„Atcelt” kļūda neiestrēgst');
  ok(fs.existsSync(path.join(__dirname, 'rides-accept-test.sql')) && fs.existsSync(path.join(__dirname, 'rides-accept-parallel.sh')), 'SQL testi repozitorijā');
});

// ---------- A03 (audits 07.11.2026): brauciena gaita tikai uz priekšu ----------
// Uzvedību datubāzē pārbauda tests/rides-trip-test.sql; šeit — demo krātuve, kļūdu teksti, pogas un SQL faila saturs.
test('A03: gaita tikai uz priekšu (demo krātuve kā serveris)', async () => {
  const check = G('rideTripCheck'), errText = G('rideErrorText');
  const thr = (a, b) => { try { check(a, b); return null; } catch (e) { return e.message; } };
  eq(thr('', 'coming'), null); eq(thr('coming', 'arrived'), null); eq(thr('arrived', 'onboard'), null); eq(thr('onboard', 'done'), null);
  eq(thr('', 'onboard'), null, 'uz priekšu var izlaist soli');
  eq(thr('arrived', 'coming'), 'trip_backwards'); eq(thr('done', 'arrived'), 'trip_backwards'); eq(thr('onboard', ''), 'trip_backwards');
  eq(thr('arrived', 'done'), 'trip_not_onboard', 'pabeigt tikai pēc iekāpšanas');
  eq(thr('', 'kaut kas'), 'bad trip');
  const L = G('LocalRideStore');
  const m = {}; const st = { getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, removeItem: k => { delete m[k]; } };
  const drv = new L(st); const me = drv.id;
  drv._save({ requests: [{ id: 'r1', user_id: 'pas', status: 'matched' }], offers: [{ id: 'o1', request_id: 'r1', driver_id: me, status: 'accepted', trip: '' }] });
  await drv.driverUpdate('o1', { trip: 'arrived' });
  let e1 = null; try { await drv.driverUpdate('o1', { trip: 'done' }); } catch (e) { e1 = e.message; }
  eq(e1, 'trip_not_onboard');
  await drv.driverUpdate('o1', { trip: 'onboard' });
  let e2 = null; try { await drv.cancelOffer('o1'); } catch (e) { e2 = e.message; }
  eq(e2, 'trip_started'); eq(drv._load().offers[0].status, 'accepted', 'pēc iekāpšanas neatceļ');
  await drv.driverUpdate('o1', { trip: 'done' }); eq(drv._load().requests[0].status, 'done');
  let e3 = null; try { await drv.driverUpdate('o1', { trip: 'coming' }); } catch (e) { e3 = e.message; }
  eq(e3, 'trip_backwards');
  ok(/iekāpis/.test(errText(Object.assign(new Error('x'), { status: 403, body: '{"message":"trip_started: …"}' }))), 'trip_started teksts');
  ok(/mainījusies/.test(errText(Object.assign(new Error('x'), { status: 403, body: 'trip_backwards: brauciena gaitu onboard → arrived atpakaļ mainīt nevar' }))), 'trip_backwards teksts (nevis vispārīgais „mainīt nevar”)');
  ok(/atcēla/.test(errText(Object.assign(new Error('x'), { status: 403, body: 'trip_not_active' }))), 'trip_not_active teksts');
});
test('A03: SQL labojums un lietotnes pogas', () => {
  const sql = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'rides-15-trip.sql'), 'utf8');
  const guard = sql.slice(sql.indexOf('function public.ride_guard_trip'), sql.indexOf('create trigger ride_offers_guard_trip'));
  ok(guard && !/security definer/.test(guard), 'gaitas trigeris NAV security definer');
  ok(/tg_op = 'INSERT'[\s\S]{0,120}new\.trip := ''; new\.onboard_at := null; new\.done_at := null;/.test(guard), 'jauns piedāvājums sākas no nulles');
  ok(/ride_trip_rank\(new\.trip\) < public\.ride_trip_rank\(old\.trip\)/.test(guard) && /trip_backwards/.test(guard), 'atpakaļ nevar (arī servera funkcijas — pārbaude nav ierobežota ar lomu)');
  ok(/new\.trip = 'done' and old\.trip <> 'onboard'/.test(guard), 'pabeigt tikai pēc iekāpšanas');
  ok(/when old\.onboard_at is not null then old\.onboard_at/.test(guard) && /when old\.done_at is not null then old\.done_at/.test(guard), 'notikumu laiki nemaināmi');
  ok(/if client and new\.status is distinct from old\.status and old\.onboard_at is not null/.test(guard), 'pēc iekāpšanas lietotne neatceļ');
  ok(/not client and current_setting\('cz\.trip_repair', true\) = 'on'/.test(guard), 'labošanas slēdzis tikai īpašniekam');
  const du = sql.slice(sql.indexOf('function public.ride_driver_update'));
  ok(/for update/.test(du) && /rst is distinct from 'matched'/.test(du) && /where id = o\.request_id and status = 'matched'/.test(du), 'ride_driver_update — tikai saskaņotam braucienam');
  ok(/o\.onboard_at is null and o\.trip in \('', 'coming', 'arrived'\)/.test(sql), 'atmaksas kandidāti — tikai pirms iekāpšanas');
  ok(sql.indexOf('update public.ride_offers set onboard_at') < sql.indexOf('create trigger ride_offers_guard_trip'), 'esošie dati aizpildīti PIRMS trigera');
  const ui = fs.readFileSync(path.join(__dirname, '..', 'rides-ui.js'), 'utf8');
  const cc = ui.slice(ui.indexOf('function ridesConfirmCancel'), ui.indexOf('function ridesDriveView'));
  ok(/catch \(err\)[\s\S]{0,60}rideErrorText\(err\)/.test(cc) && /finally \{ ridesRefresh\(true\); \}/.test(cc), 'pasažiera „Jā, atcelt” kļūda neiestrēgst');
  ok(/if \(st !== 'onboard'\) acts\.append/.test(ui), '„Atcelt” paslēpts ceļā (abām lomām)');
  ok(fs.existsSync(path.join(__dirname, 'rides-trip-test.sql')), 'SQL scenārija tests repozitorijā');
});

// ---------- A04 (audits 07.11.2026): viena maksājuma lapa braucienam ----------
// ride-pay/index.ts bloks <checkout-flow> pret Stripe un datubāzes imitāciju. Imitācija dara to pašu, ko Stripe ar
// Idempotency-Key (tā pati atslēga → tā pati sesija; kamēr pirmais pieprasījums vēl iet — 409) un ride_checkout_save (SQL).
{
  const mkWorld = (opts = {}) => {
    const w = { sessions: new Map(), keys: new Map(), inflight: new Set(), created: 0, expired: [], row: null, n: 0, stripeDown: false };
    const tick = () => new Promise(r => setTimeout(r, opts.lag ?? 5));
    w.deps = {
      begin: async () => { await tick(); return w.row ? { session_id: w.row.session_id, attempt: w.row.attempt } : { session_id: null, attempt: 0 }; },
      retrieve: async id => { await tick(); return w.stripeDown ? null : (w.sessions.get(id) || null); },
      create: async (params, key) => {
        if (key && w.keys.has(key)) { const k = w.keys.get(key); if (k.params !== JSON.stringify(params)) throw Object.assign(new Error('idem'), { stripeStatus: 400, stripeType: 'idempotency_error' }); return w.sessions.get(k.id); }
        if (key && w.inflight.has(key)) throw Object.assign(new Error('in flight'), { stripeStatus: 409, stripeType: 'idempotency_error' });
        if (key) w.inflight.add(key);
        await tick(); await tick();
        const id = 'cs_test_' + (++w.n).toString().padStart(12, '0');
        const s = { id, url: 'https://checkout.stripe.test/' + id, status: 'open', payment_status: 'unpaid', amount_total: params ? params.amount : 500, metadata: { offer_id: 'o1' } };
        w.sessions.set(id, s); w.created++;
        if (key) { w.keys.set(key, { id, params: JSON.stringify(params) }); w.inflight.delete(key); }
        return s;
      },
      expire: async id => { await tick(); const s = w.sessions.get(id); if (s && s.status === 'open') { s.status = 'expired'; w.expired.push(id); } },
      save: async (id, attempt) => {                       // tas pats, ko ride_checkout_save
        await tick();
        if (!w.row) { w.row = { session_id: id, attempt, status: 'created' }; return true; }
        if (w.row.session_id === id) { w.row.attempt = Math.max(w.row.attempt, attempt); return true; }
        if (w.row.status !== 'created' || attempt <= w.row.attempt) return false;
        w.row = { ...w.row, session_id: id, attempt }; return true;
      },
      sleep: ms => new Promise(r => setTimeout(r, Math.min(ms, 20))),
    };
    w.open = () => [...w.sessions.values()].filter(s => s.status === 'open').length;
    return w;
  };
  const P = { amount: 500 };
  const O = { oid: 'o1', price_cents: 500 };
  // Kods tiek ņemts tieši no ride-pay/index.ts (bloks <checkout-flow>), lai tests pārbauda to pašu, kas tiek izvietots
  const load = async () => {
    const ts = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'functions', 'ride-pay', 'index.ts'), 'utf8');
    const m = ts.match(/\/\/ <checkout-flow>[^\n]*\n([\s\S]*?)\/\/ <\/checkout-flow>/);
    if (!m) throw new Error('nav <checkout-flow> bloka');
    const strip = require('module').stripTypeScriptTypes;
    if (typeof strip !== 'function') throw new Error('vajag Node 22.13+ (module.stripTypeScriptTypes)');
    const warn = process.emitWarning; process.emitWarning = () => {};
    let js; try { js = strip(m[1]); } finally { process.emitWarning = warn; }
    return new Function(js + '\nreturn { checkoutFlow, checkoutKey, CheckoutError, CHECKOUT_KEY_PREFIX };')();
  };

  test('A04: imitācija atklāj veco kļūdu (bez atslēgas divi klikšķi → divas sesijas)', async () => {
    const w = mkWorld();
    // vecā ride-pay loģika: nolasa rindu, ja nav — veido jaunu sesiju bez atslēgas un raksta virsū
    const old = async () => { const r = await w.deps.begin(); if (!r.session_id) { const s = await w.deps.create(P, null); w.row = { session_id: s.id, attempt: 1, status: 'created' }; return s.url; } return w.sessions.get(r.session_id).url; };
    const [a, b] = await Promise.all([old(), old()]);
    eq(w.created, 2, 'divas sesijas'); ok(a !== b, 'divas dažādas maksājuma lapas');
  });
  test('A04: divi vienlaicīgi klikšķi → viena sesija, viena lapa', async () => {
    const { checkoutFlow } = await load();
    const w = mkWorld();
    const [a, b] = await Promise.all([checkoutFlow(w.deps, O, P), checkoutFlow(w.deps, O, P)]);
    eq(w.created, 1, 'Stripe izveidoja vienu sesiju'); eq(a.url, b.url, 'abiem tā pati lapa'); eq(w.row.attempt, 1); eq(w.open(), 1);
  });
  test('A04: desmit vienlaicīgi pieprasījumi → viena sesija', async () => {
    const { checkoutFlow } = await load();
    const w = mkWorld({ lag: 3 });
    const all = await Promise.all(Array.from({ length: 10 }, () => checkoutFlow(w.deps, O, P)));
    eq(w.created, 1); eq(new Set(all.map(r => r.url)).size, 1); eq(w.open(), 1);
  });
  test('A04: atvērtu sesiju atdod atkārtoti; beigušās vietā — jauna ar nākamo numuru', async () => {
    const { checkoutFlow, checkoutKey } = await load();
    const w = mkWorld();
    const a = await checkoutFlow(w.deps, O, P);
    const b = await checkoutFlow(w.deps, O, P);
    eq(b.url, a.url); eq(b.reused, true); eq(w.created, 1);
    w.sessions.get(a.session_id).status = 'expired';
    const c = await checkoutFlow(w.deps, O, P);
    ok(c.url !== a.url, 'jauna lapa'); eq(w.row.attempt, 2); eq(w.created, 2); eq(w.open(), 1);
    ok(w.keys.has(checkoutKey('o1', 2)), 'atslēga ar numuru 2');
    const [d, e] = await Promise.all([checkoutFlow(w.deps, O, P), checkoutFlow(w.deps, O, P)]);
    eq(d.url, c.url); eq(e.url, c.url); eq(w.created, 2);
  });
  test('A04: samaksāts / apstrādē / Stripe neatbild — jaunu sesiju neveido', async () => {
    const { checkoutFlow } = await load();
    const code = async (w) => { try { await checkoutFlow(w.deps, O, P); return 'ok'; } catch (e) { return e.code + ':' + e.status; } };
    let w = mkWorld(); const a = await checkoutFlow(w.deps, O, P);
    w.sessions.get(a.session_id).payment_status = 'paid'; w.sessions.get(a.session_id).status = 'complete';
    eq(await code(w), 'already_paid:409'); eq(w.created, 1);
    w = mkWorld(); const b = await checkoutFlow(w.deps, O, P);
    w.sessions.get(b.session_id).status = 'complete';
    eq(await code(w), 'processing:409'); eq(w.created, 1);
    w = mkWorld(); await checkoutFlow(w.deps, O, P); w.stripeDown = true;
    eq(await code(w), 'stripe_unreachable:502'); eq(w.created, 1, 'vecā vēl varētu būt apmaksājama — jaunu neveido');
  });
  test('A04: cita summa — veco aizver, tad jauna (vienlaikus apmaksājama tikai viena)', async () => {
    const { checkoutFlow } = await load();
    const w = mkWorld(); const a = await checkoutFlow(w.deps, O, P);
    const r = await checkoutFlow(w.deps, { oid: 'o1', price_cents: 700 }, { amount: 700 });
    ok(r.url !== a.url); eq(w.expired[0], a.session_id, 'vecā aizvērta'); eq(w.open(), 1);
  });
  test('A04: atslēga ar citiem datiem (cits logs) → saprotama kļūda, nevis otra sesija', async () => {
    const { checkoutFlow, checkoutKey } = await load();
    const w = mkWorld();
    w.keys.set(checkoutKey('o1', 1), { id: 'x', params: '{"amount":1}' });
    let err = null; try { await checkoutFlow(w.deps, O, P); } catch (e) { err = e; }
    eq(err && err.code, 'in_other_tab'); eq(w.created, 0);
  });
  test('A04: atslēga atdod vecu beigušos sesiju (saglabāšana bija neizdevusies) → nākamais numurs', async () => {
    const { checkoutFlow, checkoutKey } = await load();
    const w = mkWorld();
    const old = await w.deps.create(P, checkoutKey('o1', 1)); old.status = 'expired';    // izveidota, bet datubāzē nav
    const r = await checkoutFlow(w.deps, O, P);
    ok(r.url !== old.url, 'jauna lapa'); eq(w.row.attempt, 2); eq(w.open(), 1);
  });
  test('A04: ride-pay izmanto checkoutFlow un idempotences atslēgu; SQL fails', () => {
    const ts = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'functions', 'ride-pay', 'index.ts'), 'utf8');
    ok(/\/\/ <checkout-flow>/.test(ts) && /\/\/ <\/checkout-flow>/.test(ts) && ts.indexOf('// <checkout-flow>') < ts.indexOf("case 'checkout':"), 'checkoutFlow tajā pašā failā (viens fails izvietošanai)');
    const ck = ts.slice(ts.indexOf("case 'checkout':"), ts.indexOf("case 'status':"));
    ok(/checkoutFlow\(/.test(ck) && /rpc\/ride_checkout_begin/.test(ck) && /rpc\/ride_checkout_save/.test(ck), 'checkout iet caur checkoutFlow');
    ok(/stripe\('checkout\/sessions', params\(await needAcct\(\)\), key\)/.test(ck), 'sesiju veido ar atslēgu');
    ok(!/resolution=merge-duplicates/.test(ck) && !/db\('ride_payments', \{ method: 'POST'/.test(ck), 'vairs nav aklas pārrakstīšanas');
    ok(!/Date\.now\(\)|expires_at|Math\.random/.test(ck), 'parametros nav mainīgu vērtību (citādi atslēga nestrādātu)');
    ok(/f\.stripeStatus = r\.status; f\.stripeType = j\?\.error\?\.type;/.test(ts), 'Stripe kļūdas statuss un tips saglabāts');
    const sql = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'rides-16-checkout.sql'), 'utf8');
    ok(/function public\.ride_checkout_save[\s\S]*for update of o[\s\S]*for update;/.test(sql), 'saglabāšana bloķē rindas');
    ok(fs.existsSync(path.join(__dirname, 'rides-checkout-test.sql')), 'SQL scenārija tests');
  });
}

// ---------- A05 (audits 07.11.2026): viena atmaksas stāvokļa loģika ----------
{
  const RP = path.join(__dirname, '..', 'supabase', 'functions', 'ride-pay', 'index.ts');
  const WH = path.join(__dirname, '..', 'supabase', 'functions', 'stripe-webhook', 'index.ts');
  const blockOf = f => { const m = fs.readFileSync(f, 'utf8').match(/\/\/ <refund-state>[\s\S]*?\/\/ <\/refund-state>/); return m ? m[0] : null; };
  const loadRS = () => {
    const strip = require('module').stripTypeScriptTypes;
    const warn = process.emitWarning; process.emitWarning = () => {};
    let js; try { js = strip(blockOf(RP)); } finally { process.emitWarning = warn; }
    return new Function(js + '\nreturn { refundState, refundKey };')();
  };
  const R = (amount, status, created = 1, id = 're_' + status + created) => ({ id, amount, status, created, metadata: { cz_reason: 'driver_refund' } });

  test('A05: abas servera funkcijas lieto VIENU UN TO PAŠU atmaksas loģiku', () => {
    const a = blockOf(RP), b = blockOf(WH);
    ok(a && b, 'bloks <refund-state> abos failos'); eq(a, b, 'bloki burtiski vienādi');
    for (const f of [RP, WH]) {
      const t = fs.readFileSync(f, 'utf8');
      ok(!/refundedCents|okRefunds|amount_refunded/.test(t.replace(/\/\/[^\n]*/g, '').replace(/application_fees[\s\S]*?f\.amount_refunded/, '')), path.basename(path.dirname(f)) + ': vecā atmaksas loģika izņemta');
    }
  });
  test('A05: imitācija atklāj veco kļūdu (daļēja / gaidoša atmaksa = „atmaksāts”)', () => {
    // agrākā loģika: refundedCents = charge.amount_refunded vai succeeded+pending summa; > 0 → „atmaksāts”
    const old = refunds => refunds.filter(r => r.status === 'succeeded' || r.status === 'pending').reduce((a, r) => a + r.amount, 0) > 0;
    const { refundState } = loadRS();
    eq(old([R(200, 'succeeded')]), true, 'vecā: 2 € no 5 € = atmaksāts'); eq(refundState(500, [R(200, 'succeeded')]).full, false, 'jaunā: nav pilna');
    eq(old([R(500, 'pending')]), true, 'vecā: gaidoša = atmaksāts'); eq(refundState(500, [R(500, 'pending')]).full, false, 'jaunā: nav pilna');
  });
  test('A05: refundState — nav, daļēja, apstrādē, pilna, neizdevusies', () => {
    const { refundState: rs, refundKey } = loadRS();
    let x = rs(500, []);
    eq(x.state, 'none'); eq(x.refunded, 0); eq(x.remaining, 500); eq(x.full, false);
    x = rs(500, [R(200, 'succeeded')]);
    eq(x.state, 'partial'); eq(x.refunded, 200); eq(x.remaining, 300); eq(x.full, false); eq(x.refundId, 're_succeeded1');
    x = rs(500, [R(500, 'pending')]);
    eq(x.state, 'pending'); eq(x.pending, 500); eq(x.refunded, 0); eq(x.remaining, 0); eq(x.full, false);
    eq(rs(500, [R(500, 'requires_action')]).state, 'pending', 'requires_action = apstrādē');
    x = rs(500, [R(200, 'succeeded', 1), R(300, 'pending', 2)]);
    eq(x.state, 'pending'); eq(x.refunded, 200); eq(x.pending, 300); eq(x.remaining, 0);
    x = rs(500, [R(200, 'succeeded', 1), R(300, 'succeeded', 5, 're_last')]);
    eq(x.state, 'full'); eq(x.full, true); eq(x.refunded, 500); eq(x.refundId, 're_last', 'jaunākā atmaksa'); eq(x.reason, 'driver_refund');
    x = rs(500, [R(500, 'failed'), R(500, 'canceled', 2)]);
    eq(x.state, 'none', 'neizdevusies netiek skaitīta'); eq(x.failed, 2); eq(x.remaining, 500);
    eq(rs(500, [R(600, 'succeeded')]).full, true, 'vairāk par summu — pilna');
    eq(rs(0, [R(100, 'succeeded')]).full, false, 'nesamaksātam nav „pilnas atmaksas”');
    eq(rs(500, [null, { amount: 'x', status: 'succeeded' }]).refunded, 0, 'bojāti dati netiek skaitīti');
    // atslēga: vienāda vienlaicīgiem klikšķiem, jauna pēc daļējas vai neizdevušās atmaksas
    eq(refundKey('o1', rs(500, [])), refundKey('o1', rs(500, [])));
    ok(refundKey('o1', rs(500, [])) !== refundKey('o1', rs(500, [R(200, 'succeeded')])), 'pēc daļējas — jauna atslēga');
    ok(refundKey('o1', rs(500, [])) !== refundKey('o1', rs(500, [R(500, 'failed')])), 'pēc neizdevušās — jauna atslēga');
  });
  test('A05: ride-pay un webhook — „refunded” tikai pilnai atmaksai; gaidošai otru neveido', () => {
    const rp = fs.readFileSync(RP, 'utf8'), wh = fs.readFileSync(WH, 'utf8');
    const fn = rp.slice(rp.indexOf('const refund = async'), rp.indexOf('const body = await req.json()'));
    ok(/if \(st\.full\) \{/.test(fn) && /if \(st\.pending > 0\) return result\(st, true\);/.test(fn), 'pilna → jau; apstrādē → otru neveido');
    ok(!/amount:/.test(fn.slice(fn.indexOf("stripe('refunds'"), fn.indexOf('refundKey(oid, st)'))), 'atmaksā atlikumu (bez summas)');
    ok(/const again = await payInfo\(p\.session_id, oid\);/.test(fn), 'kļūdas gadījumā pārbauda vēlreiz (otrs dalībnieks tieši tagad atmaksāja)');
    ok(/if \(st2\.full\) await mark\(oid, 'refunded'/.test(fn), 'refunded — tikai pēc pilnas');
    ok(/refunded: i\.rs\.full, refund_cents: i\.rs\.refunded,\s*refund_pending_cents: i\.rs\.pending, refund_state: i\.rs\.state/.test(rp), "'status' atdod pilnu / atmaksāto / gaidošo atsevišķi");
    ok(/if \(i\.rs\.full\) \{/.test(rp) && /if \(i && i\.rs\.full\) recent\.push/.test(rp), "'sync' un 'refund_sync' — tikai pilna");
    ok(/if \(ch && ch\.refunds\?\.has_more\)/.test(rp) && /if \(ch && ch\.refunds\?\.has_more\)/.test(wh), 'vairāk par 10 atmaksām — nolasa visas');
    for (const ev of ['charge.refunded', 'charge.refund.updated', 'refund.created', 'refund.updated', 'refund.failed']) ok(wh.includes(`case '${ev}':`), 'webhook: ' + ev);
    ok(!/amount_refunded\) < Number\(obj\.amount\)/.test(wh), 'webhook vairs neizlemj pēc notikuma laukiem');
    ok(/if \(info\.paid && row\.status === 'created' && await mark\('paid'\)\) res = 'paid';/.test(wh), 'samaksāts tiek pierakstīts arī, ja daļēji atmaksāts');
  });
  test('A05: lietotne — pilna, daļēja un gaidoša atmaksa atšķirīgi', () => {
    const ri = G('rideRefundInfo'), pt = G('ridePayText');
    eq(ri(null, 500).state, 'none');
    eq(ri({ paid: true, amount: 500, refunded: true, refund_cents: 500 }, 500).text, '↩ Atmaksāts 5,00 €');
    const part = ri({ paid: true, amount: 500, refunded: false, refund_cents: 200, refund_state: 'partial' }, 500);
    eq(part.state, 'partial'); eq(part.remaining, 300); ok(/Daļēji atmaksāts 2,00 € no 5,00 €/.test(part.text), part.text);
    const pend = ri({ paid: true, amount: 500, refunded: false, refund_cents: 0, refund_pending_cents: 500, refund_state: 'pending' }, 500);
    eq(pend.state, 'pending'); ok(/apstrādē 5,00 €/.test(pend.text), pend.text);
    eq(ri({ paid: true, amount: 500, refunded: true, refund_cents: 500 }, 500).state, 'full', 'vecāka servera atbilde (bez refund_state)');
    ok(/Daļēji/.test(pt({ price_cents: 500 }, { paid: true, amount: 500, refund_cents: 200, refund_state: 'partial' })), 'vēsturē daļēja');
    eq(pt({ price_cents: 500, pay_status: 'paid' }, null), 'Samaksāts ar karti');
    const ui = fs.readFileSync(path.join(__dirname, '..', 'rides-ui.js'), 'utf8');
    ok(/const amount = rideRefundInfo\(p, o\.price_cents\)\.remaining/.test(ui), 'pēc daļējas — poga atmaksā atlikumu');
    ok(/else if \(r && r\.pending && !r\.already\)/.test(ui), 'automātiskā atmaksa apstrādē — atsevišķa ziņa');
  });
}

// ---------- A06 (audits 07.11.2026): noteikumos un privātuma politikā aizpildīts sniedzējs un kontakts ----------
test('A06: noteikumi un privātuma politika — sniedzējs, kontakts, nekas nav palicis neaizpildīts', () => {
  const SUPPORT = 'support.travel24@gmail.com';
  for (const f of ['terms.html', 'privacy.html']) {
    const h = fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
    ok(!/AIZPILD/i.test(h), f + ': nav [AIZPILDĪT]');
    ok(!/class="todo"/.test(h), f + ': nav piezīmes „vēl jāpapildina”');
    // 17.12.2026: pārzinis / sniedzējs un adrese — pirms publicēšanas aizpilda īpašnieks (docs/PRIVATUMS.md); līdz tam vieta tekstā
    ok(/(Pārzinis|Sniedzējs): \[tiks norādīts\], Latvija\. Korespondences adrese: \[tiks norādīta\]\./.test(h), f + ': vieta pārzinim / sniedzējam un adresei (aizpildīt pirms publicēšanas)');
    ok(h.includes(`<a href="mailto:${SUPPORT}">${SUPPORT}</a>`), f + ': atbalsta e-pasts kā saite');
    // Publiskajās lapās drīkst būt TIKAI atbalsta adrese (ne īpašnieka personīgā)
    const mails = [...new Set((h.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) || []))];
    eq(mails.join(','), SUPPORT, f + ': vienīgā e-pasta adrese');
  }
  const t = fs.readFileSync(path.join(__dirname, '..', 'terms.html'), 'utf8');
  eq((t.match(/support\.travel24@gmail\.com<\/a>/g) || []).length, 5, 'terms.html: kontakts 1., 4., 6., 7. un 9. punktā');
  const pr = fs.readFileSync(path.join(__dirname, '..', 'privacy.html'), 'utf8');
  eq((pr.match(/support\.travel24@gmail\.com<\/a>/g) || []).length, 3, 'privacy.html: pārzinis un tiesību punkts (2×)');
  // Versijas nemainītas: tikai identitātes aizpildīšana, lietotājiem atkārtoti piekrist nav jāprasa
  { const tv = (fs.readFileSync(path.join(__dirname, '..', 'auth.js'), 'utf8').match(/CZ_TERMS_VERSION = '([\w-]+)'/) || [])[1];
    ok(tv && tv >= '2026-10-23' && t.includes('Versija ' + tv), 'noteikumu versija sakrīt ar auth.js'); }
  { const pv = (fs.readFileSync(path.join(__dirname, '..', 'auth.js'), 'utf8').match(/CZ_PRIVACY_VERSION = '([\w-]+)'/) || [])[1];
    ok(pv && pv >= '2026-11-01' && pr.includes('Versija ' + pv), 'politikas versija sakrīt ar auth.js'); }
});

// ---------- A07 (audits 07.11.2026): MapLibre 6.15.0 (XSS labojums GHSA-jrc7-96c5-q579, ≥ 6.4.1) ----------
test('A07: MapLibre 6.15.0 — ES modulis pirms visiem skriptiem, pārējie defer', () => {
  for (const f of ['index.html']) {
    const h = fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
    // A10: MapLibre no vendor/ (nevis unpkg) — modulis maplibre-load.js
    ok(!/maplibre-gl@\d/.test(h) && !/maplibre-gl-[45]\./.test(h), f + ': vecā MapLibre / CDN izņemta');
    const ld = fs.readFileSync(path.join(__dirname, '..', 'maplibre-load.js'), 'utf8');
    const vers = [...(h + ld).matchAll(/vendor\/maplibre-gl-(\d+)\.(\d+)\.(\d+)\//g)].map(m => m.slice(1).map(Number));
    eq(vers.length, 2, f + ': css + modulis');
    for (const [a, b, c] of vers) ok(a > 6 || (a === 6 && (b > 4 || (b === 4 && c >= 1))), f + ': versija ≥ 6.4.1 (' + [a, b, c].join('.') + ')');
    ok(h.includes('href="vendor/maplibre-gl-6.15.0/maplibre-gl.css"'), f + ': css 6.15.0');
    ok(/^import \* as maplibregl from '\.\/vendor\/maplibre-gl-6\.15\.0\/maplibre-gl\.mjs';\nwindow\.maplibregl = maplibregl;$/m.test(ld), 'maplibre-load.js uzliek window.maplibregl');
    const mod = (/<script type="module" src="maplibre-load\.js\?v=\d+"><\/script>/.exec(h) || [''])[0];
    ok(mod, f + ': modulis uzliek window.maplibregl');
    const after = h.slice(h.indexOf(mod) + mod.length);
    const tags = after.match(/<script\b[^>]*>/g) || [];
    ok(tags.length >= 25, f + ': skripti pēc moduļa');
    ok(tags.every(t => (/\sdefer\s/.test(t) || /\stype="text\/x-cz-lazy"/.test(t)) && /\ssrc="/.test(t)), f + ': visi nākamie skripti ir defer vai vēlā ielāde (B15) (izpildās pēc moduļa, tajā pašā secībā)');
    ok(!/<script>/.test(h), f + ': nav iekļautu (inline) klasisko skriptu, kas izpildītos ārpus secības');
  }
});
test('A07: trūkstošie attēli (MapLibre 6) un skaidra ziņa, ja karte neielādējas', () => {
  const app = czAppSrc();
  ok(/if \(typeof map\.setMissingStyleImageResolver === 'function'\) map\.setMissingStyleImageResolver\(resolveImage\);\s*else map\.on\('styleimagemissing', e => \{ resolveImage\(e\.id\); \}\);/.test(app), 'resolver (6) ar rezervi (4/5)');
  ok(/if \(typeof maplibregl === 'undefined' \|\| !maplibregl\.Map\)/.test(app), 'modulis neielādējās → ziņa');
  ok(/zoomLevelsToOverscale: undefined,/.test(app), 'ceļu flīzes kā MapLibre 4 (bez sadalīšanas virs maxzoom)');
  ok(/try \{\s*map = new maplibregl\.Map\(\{[\s\S]{0,700}\}\);\s*\} catch \(e\) \{[\s\S]{0,200}vajag WebGL2/.test(app), 'nav WebGL2 → ziņa');
  ok(!/antialias|preserveDrawingBuffer|map\.transform\b|\.on\([^)]*\)\.on\(/.test(app), 'nav MapLibre 5/6 noņemto API');
  const sg = fs.readFileSync(path.join(__dirname, '..', 'signs-gl.js'), 'utf8');
  const li = sg.slice(sg.indexOf('  loadImage(id) {'), sg.indexOf('  // Atjauno kartē redzamās zīmes'));
  ok(/if \(this\.map\.hasImage\(id\)\) return Promise\.resolve\(\);/.test(li) && /if \(this\._pend\.has\(id\)\) return this\._pend\.get\(id\);/.test(li) && /return p;\s*\}\s*$/.test(li), 'loadImage atgriež solījumu (vienu uz attēlu)');
  ok((li.match(/end\(\)/g) || []).length >= 3 && /f\.onerror = end;/.test(li), 'solījums izpildās arī kļūdas gadījumā (karte negaida mūžīgi)');
  ok(fs.existsSync(path.join(__dirname, 'map-smoke.js')), 'kartes dūmu tests repozitorijā');
});

// ---------- A08 (audits 07.11.2026): atkārtojami testi visur + automātiski GitHub ----------
test('29.11.2026: balta pagrieziena bulta uz maršruta (kā Waze) — tikai tuvu pagriezienam, ne taisni', () => {
  const geo = G('turnArrowGeom');
  // uz ziemeļiem 500 m, tad pa labi (uz austrumiem) 300 m
  const dLat = 500 / 111320, dLng = 300 / (111320 * Math.cos(56.95 * Math.PI / 180));
  const coords = [[24.1, 56.95], [24.1, 56.95 + dLat / 2], [24.1, 56.95 + dLat], [24.1 + dLng / 2, 56.95 + dLat], [24.1 + dLng, 56.95 + dLat]];
  const route = { coords, cum: [0, 250, 500, 650, 800] };
  const turn = { maneuver: { type: 'turn', modifier: 'right' }, _start: 2 };
  eq(geo(route, turn, 700, 0), null, '700 m līdz pagriezienam — vēl nerāda');
  const g = geo(route, turn, 200, 300);
  ok(g && g.line.length >= 3, 'tuvu — posms ar pagrieziena punktu');
  ok(Math.abs(g.line[0][1] - (56.95 + (465 / 111320))) < 1e-6, 'sākas 35 m pirms pagrieziena (02.12: skaidrāka bulta)');
  ok(Math.abs(g.tip.bearing - 90) < 2, 'bultas gals rāda uz austrumiem (jaunā iela)');
  ok(Math.abs((g.tip.lng - 24.1) * 111320 * Math.cos(56.95 * Math.PI / 180) - 30) < 1, 'beidzas 30 m pēc pagrieziena');
  const g2 = geo(route, turn, 10, 490);
  ok(g2 && Math.abs(g2.line[0][1] - (56.95 + 490 / 111320)) < 1e-6, 'neiet atpakaļ aiz mašīnas');
  eq(geo(route, { maneuver: { type: 'new name', modifier: 'straight' }, _start: 2 }, 100, 300), null, 'taisni — nerāda');
  eq(geo(route, { maneuver: { type: 'arrive' }, _start: 4 }, 100, 700), null, 'galamērķis — nerāda');
  ok(geo(route, { maneuver: { type: 'roundabout', modifier: 'straight' }, _start: 2 }, 100, 300), 'aplis taisni — rāda');
  const app = fs.readFileSync(path.join(__dirname, '..', 'app-gl.js'), 'utf8');
  ok(fs.readFileSync(path.join(__dirname, '..', 'nav-guide.js'), 'utf8').includes("setTurnArrow(c.level === 'act' && !c.passed ? turnArrowGeom(route, n.step,") && app.includes('if (!navG.raf) navRenderCard(p.loc.along);'), 'navigācijā atjauno (25.12: tikai darbības līmenī — kopā ar pilno kartīti, nav-guide.js)');
  // 24.12.2026 (1. posms): agrāk balta līnija + atsevišķa gala ikona („lauzta” bulta); tagad viens daudzstūris (nav-arrow.js)
  const na = fs.readFileSync(path.join(__dirname, '..', 'nav-arrow.js'), 'utf8');
  ok(app.includes('czTurnArrowLayers(map, EMPTY_FC);') && na.includes("for (const id of ['turn-arrow-ghost', 'turn-arrow'])") && na.includes("id: id + '-fill', type: 'fill-extrusion'") && na.includes("id: id + '-casing'") && na.includes('CZ_ARROW_H = 1.1, CZ_ARROW_SHADOW = 0.32;') && na.includes("'fill-translate': [0, 5]") && na.includes("'fill-extrusion-vertical-gradient': true"), 'bulta kartē — tieši kā /design/ paraugā „3D”: 1,1 m biezums ar gradientu, ēna 5 px 0,32, apmale (īpašnieks 25.12)');
});
// ---------- Vizuālā pārveide, 2. posms (25.12.2026): manevra kartīte C, „Tagad”, ielas nosaukums, joslas ----------
test('2. posms: kartīte — skaitlis līdz 10 m (nekad „Tagad”), iela / ceļa numurs / darbība (nekad „bez nosaukuma”), „Pēc tam”, ikona = manevrs', () => {
  const B = require('../nav-banner.js'), NV = require('../nav.js');
  eq(B.nbStreet({ name: 'Jūrmalas gatve' }), 'Jūrmalas gatve'); eq(B.nbStreet({ name: '', ref: 'A10;E22' }), 'A10'); eq(B.nbStreet({ name: 'Brīvības iela;Brīvības gatve' }), 'Brīvības iela');
  eq(B.nbStreet({}), '', 'bez nosaukuma un numura — tukšs');
  const TYPES = ['turn', 'continue', 'new name', 'fork', 'merge', 'on ramp', 'off ramp', 'end of road', 'roundabout', 'rotary', 'notification', 'arrive'];
  const MODS = ['', 'straight', 'slight left', 'left', 'sharp left', 'uturn', 'sharp right', 'right', 'slight right'];
  let n = 0;
  for (const type of TYPES) for (const modifier of MODS) for (const name of ['', 'Anniņmuižas bulvāris']) for (const toNext of [800, 210, 95, 34, 12, 3]) {
    const st = { maneuver: { type, modifier, exit: type === 'roundabout' || type === 'rotary' ? 3 : undefined }, name, intersections: [{}] };
    const m = B.nbModel({ step: st, toNext, then: null }, toNext <= 40 ? 'now' : 'turnIn'), kind = NV.navManeuverKind(st);
    n++;
    ok(m.dist && m.dist !== 'Tagad' && m.dist.endsWith(' m') && !isNaN(parseFloat(m.dist)), type + '/' + modifier + ' ' + toNext + ' m — skaitlis (' + m.dist + ')');
    if (toNext < 10) eq(m.dist, '10 m', 'tuvāk par 10 m — „10 m”');
    ok(m.main && !m.main.includes('bez nosaukuma') && !m.main.includes('Unnamed'), 'galvenā rinda nav tukša un nav „bez nosaukuma” (' + m.main + ')');
    if (name && kind !== 'arrive') { eq(m.main, name, 'ar nosaukumu — iela'); ok(m.mainIsStreet); }
    if (!name && kind !== 'arrive') eq(m.main, B.nbAction(st), 'bez nosaukuma — darbība');
    ok(B.nbIcon(m.kind, m.exit).includes('data-kind="' + kind + '"'), 'ikona = manevrs (' + kind + ')');
    eq(m.pulse, toNext <= 40 && kind !== 'arrive', '„Tagad” fāzē — ikona pulsē (nevis vārds)');
    ok(m.sr.join(' ').includes(NV.maneuverText(st)), 'ekrāna lasītājam — pilns teikums');
  }
  ok(n > 1000, n + ' kombinācijas');
  // Pēc pagrieziena (logs vēl ~25 m): attāluma nav, iela paliek
  const st = { maneuver: { type: 'turn', modifier: 'right' }, name: 'Jūrmalas gatve' };
  const p = B.nbModel({ step: st, toNext: 0, then: null, passed: true }, 'now');
  ok(p.dist === '' && p.main === 'Jūrmalas gatve' && !p.pulse, 'izbraukts — bez skaitļa, iela paliek');
  // „Pēc tam”: nākamā manevra darbība (bez ielas) un ikona
  const th = { maneuver: { type: 'turn', modifier: 'left' }, name: 'Kurzemes prospekts' };
  const t = B.nbModel({ step: st, toNext: 150, then: th }, 'turnIn');
  ok(t.then && t.then.kind === 'left' && t.then.text === NV.maneuverText({ maneuver: th.maneuver }), '„Pēc tam ↰ Pagriezies pa kreisi”');
  ok(t.sr.includes('Pēc tam') && t.sr.includes('Pēc 150 m'), 'ekrāna lasītājs: „Pēc 150 m. Pagriezies pa labi: Jūrmalas gatve. Pēc tam. …”');
  // Aplis — izbrauktuves numurs ikonā
  ok(B.nbIcon('roundabout', 3).includes('>3</text>') && !B.nbIcon('roundabout', 12).includes('</text>') && !B.nbIcon('roundabout').includes('</text>'), 'aplim — izbrauktuves numurs (1–9)');
  ok(B.nbIcon('left').includes('scale(-1 1)') && !B.nbIcon('right').includes('scale(-1 1)'), 'pa kreisi — spoguļattēls');
});
test('2. posms: joslas no OSRM (intersections[].lanes) — tikai, ja ir ko teikt; derīgajām — manevra virziens', () => {
  const B = require('../nav-banner.js');
  const L = (mod, lanes, type = 'turn') => B.nbLanes({ maneuver: { type, modifier: mod }, intersections: [{ lanes }] });
  // Slokas iela pirms krustojuma (OSRM formāts): kreisā — tikai pa kreisi, vidējā — taisni, labā — taisni vai pa labi; braucu taisni
  let r = L('straight', [{ valid: false, indications: ['left'] }, { valid: true, indications: ['straight'] }, { valid: true, indications: ['straight', 'right'] }], 'new name');
  eq(JSON.stringify(r), JSON.stringify([{ ok: false, ind: 'left' }, { ok: true, ind: 'straight' }, { ok: true, ind: 'straight' }]), 'taisni: 2 labās joslas, bultas taisni');
  r = L('right', [{ valid: false, indications: ['left'] }, { valid: false, indications: ['straight'] }, { valid: true, indications: ['straight', 'right'] }]);
  eq(JSON.stringify(r.map(x => x.ok + x.ind)), JSON.stringify(['falseleft', 'falsestraight', 'trueright']), 'pa labi: labā josla ar bultu pa labi');
  r = L('slight left', [{ valid: true, indications: ['slight left'] }, { valid: false, indications: ['straight'] }]);
  eq(r[0].ind, 'slight-left', 'nogriešanās pa kreisi');
  r = L('left', [{ valid: true, indications: ['left', 'uturn'], valid_indication: 'left' }, { valid: false, indications: ['none'] }]);
  eq(r[0].ind, 'left', 'valid_indication, ja OSRM to dod'); eq(r[1].ind, 'straight', '„none” — taisni');
  eq(L('right', [{ valid: true, indications: ['right'] }, { valid: true, indications: ['straight', 'right'] }]), null, 'visas derīgas — nerāda');
  eq(L('right', [{ valid: true, indications: ['right'] }]), null, 'viena josla — nerāda');
  eq(L('right', [{ valid: false, indications: ['left'] }, { valid: false, indications: ['straight'] }]), null, 'neviena derīga (datu kļūda) — nerāda');
  eq(B.nbLanes({ maneuver: { type: 'turn', modifier: 'right' } }), null, 'nav datu — nerāda');
  eq(B.nbModel({ step: { maneuver: { type: 'turn', modifier: 'right' }, intersections: [{ lanes: [{ valid: false, indications: ['left'] }, { valid: true, indications: ['right'] }] }] }, toNext: 0, passed: true }, 'now').lanes, null, 'izbraukts — joslas prom');
  for (const v of Object.values(B.NB_IND)) ok(B.nbIcon(v).includes('data-kind="' + v + '"'), 'joslas ikona: ' + v);
});
test('2. posms: kartīte — kontrasts (saulē un naktī), burtu izmēri, ekrāna lasītājs, DOM tikai pie izmaiņām, kartīte nepārklāj pogas', () => {
  const css = fs.readFileSync(path.join(__dirname, '..', 'style-gl.css'), 'utf8'), html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const blk = sel => { const i = css.indexOf(sel + ' { --nb-bg'); return css.slice(css.indexOf('{', i) + 1, css.indexOf('}', i)); };
  const v = (b, k) => { const m = b.split(';').map(x => x.trim()).find(x => x.startsWith(k + ':')); return m.slice(k.length + 1).trim(); };
  const rgb = c => { c = c.trim(); if (c[0] === '#') return [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16)).concat(1); const m = c.match(/[\d.]+/g).map(Number); return [m[0], m[1], m[2], m[3] == null ? 1 : m[3]]; };
  const over = (f, b) => [0, 1, 2].map(i => f[i] * f[3] + b[i] * (1 - f[3])).concat(1);
  const lum = c => { const a = c.slice(0, 3).map(x => { x /= 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); }); return 0.2126 * a[0] + 0.7152 * a[1] + 0.0722 * a[2]; };
  const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  for (const [name, b] of [['diena', blk(':root')], ['nakts', blk(':root[data-theme="dark"]')]]) {
    for (const mapBg of ['#ffffff', '#eef2f6', '#000000', '#1b2638']) {   // puscaurspīdīgs fons — virs jebkuras kartes
      const bg = over(rgb(v(b, '--nb-bg')), rgb(mapBg));
      const fg = over(rgb(v(b, '--nb-fg')), bg), fg2 = over(rgb(v(b, '--nb-fg2')), bg);
      ok(ratio(fg, bg) >= 7, name + ': galvenais teksts ≥ 7 : 1 (' + ratio(fg, bg).toFixed(1) + ', karte ' + mapBg + ')');
      ok(ratio(fg2, bg) >= 4.5, name + ': „Pēc tam” ≥ 4,5 : 1 (' + ratio(fg2, bg).toFixed(1) + ')');
    }
    ok(ratio([255, 255, 255, 1], rgb(v(b, '--nb-ico'))) >= 4.5, name + ': balta bulta uz zaļā ≥ 4,5 : 1 (' + ratio([255, 255, 255, 1], rgb(v(b, '--nb-ico'))).toFixed(1) + ')');
    const lb = rgb(v(b, '--nb-lane-bg'));
    ok(ratio(over(rgb(v(b, '--nb-lane-on')), lb), lb) >= 7, name + ': derīgā josla ≥ 7 : 1');
    ok(ratio(over(rgb(v(b, '--nb-lane-on')), lb), lb) / ratio(over(rgb(v(b, '--nb-lane-off')), lb), lb) >= 3, name + ': derīgā skaidri atšķiras no pārējām');
  }
  const px = (sel, prop) => { const i = css.indexOf(sel + ' {'); const r = css.slice(i, css.indexOf('}', i)); const m = r.match(new RegExp(prop + ':[^;]*?(\\d+)px')); return m ? +m[1] : 0; };
  ok(px('.nav-dist', 'font') >= 32 && px('.nav-instr', 'font') >= 24 && px('.nav-then', 'font') >= 17, 'attālums ≥ 32 px, iela ≥ 24 px, „Pēc tam” ≥ 17 px');
  ok(css.includes('-webkit-line-clamp: 2') && css.includes('.nav-then-t { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }'), 'garš nosaukums — 2 rindas, tad …');
  ok(css.includes('.nav-banner.nav-pulse .nav-icon { animation: nb-pulse') && css.includes('.nav-banner.nav-pulse .nav-icon { animation: none; }'), '„Tagad” — pulsē; samazināta kustība — nē');
  ok(!css.includes('.nav-banner.nav-now { background'), 'vairs nav zaļā „Tagad” loga');
  ok(html.includes('<section id="navBanner" class="nav-banner" hidden>') && html.includes('id="navLanes"') && html.includes('class="nav-then-i"'), 'kartītes daļas; pati kartīte nav aria-live (skaitļi netiek lasīti ik 10 m)');
  // 4. posms (īpašnieks — A „Josla”): brīdinājums vairs nav augšā zem kartītes, bet apakšā (nekad nepārklāj kartīti)
  ok(css.includes('html.navigating:not(.nav-ban-off) .fab-stack { top: max(') && css.includes('position: fixed; z-index: 11; left: 50%; top: auto; bottom: var(--ns-b,') && !css.includes('.next-sign { top: max('), 'sānu pogas zem kartītes (augstums mainās); brīdinājums — apakšā, ne pāri kartītei');
  // DOM: tikai, ja teksts mainās; ekrāna lasītājs — tikai, kad mainās manevrs / fāze
  const vm = require('vm'), src = fs.readFileSync(path.join(__dirname, '..', 'nav-banner.js'), 'utf8');
  const writes = {}, mk = id => { const el = { id, hidden: false, children: [], classList: { toggle() {}, add() {}, remove() {} }, setAttribute() {}, removeAttribute() {}, querySelector: q => els[q] || null, appendChild(c) { this.children.push(c); }, getBoundingClientRect: () => ({ bottom: 120 }) };
    let t = '', h = ''; Object.defineProperty(el, 'textContent', { get: () => t, set: x => { t = x; writes[id] = (writes[id] || 0) + 1; if (x === '') el.children = []; } });
    Object.defineProperty(el, 'innerHTML', { get: () => h, set: x => { h = x; writes[id + '.html'] = (writes[id + '.html'] || 0) + 1; } }); return el; };
  const els = { navIcon: mk('navIcon'), navDist: mk('navDist'), navInstr: mk('navInstr'), navThen: mk('navThen'), navLanes: mk('navLanes'), '.nav-then-i': mk('thenI'), '.nav-then-t': mk('thenT') };
  let sr = null;
  const ctx = { require: m => require(m.startsWith('./') ? path.join(__dirname, '..', m) : m), module: {}, console,
    document: { getElementById: id => (id === 'navSr' ? sr : els[id] || null), createElement: () => { if (!sr) return (sr = mk('navSr')); return mk('span'); }, createTextNode: x => ({ x }), body: { appendChild() {} },
      documentElement: { style: { setProperty() {} } } } };
  vm.createContext(ctx); vm.runInContext(src.slice(0, src.lastIndexOf("if (typeof module !== 'undefined')")), ctx);
  const banner = mk('navBanner');
  const step = { _start: 7, maneuver: { type: 'turn', modifier: 'right' }, name: 'Jūrmalas gatve', intersections: [{ lanes: [{ valid: false, indications: ['left'] }, { valid: true, indications: ['right'] }] }] };
  ctx.nbRender(banner, { step, toNext: 150, then: null }, 'turnIn');
  const w1 = JSON.stringify(writes);
  ctx.nbRender(banner, { step, toNext: 150, then: null }, 'turnIn');
  eq(JSON.stringify(writes), w1, 'tas pats saturs — DOM netiek aiztikts');
  ctx.nbRender(banner, { step, toNext: 140, then: null }, 'turnIn');
  ok(writes.navDist === 2 && writes.navInstr === 1 && writes['navIcon.html'] === 1 && writes['navLanes.html'] === 1, 'mainās tikai attālums');
  const srW = writes.navSr || 0;
  ctx.nbRender(banner, { step, toNext: 130, then: null }, 'turnIn');
  eq(writes.navSr || 0, srW, 'ekrāna lasītājs — netiek pārlasīts ik 10 m');
  ctx.nbRender(banner, { step, toNext: 30, then: null }, 'now');
  ok((writes.navSr || 0) > srW, 'fāze mainās („Tagad”) — pilns teikums vēlreiz');
});
test('2. posms (pārskats): ierašanās vienreiz, joslas notīrās jaunā braucienā, pēc pagrieziena nelasa vēlreiz, EN/RU DOM tikai pie izmaiņām', () => {
  const vm = require('vm'), src = fs.readFileSync(path.join(__dirname, '..', 'nav-banner.js'), 'utf8');
  const make = czT => {
    const writes = {}, els = {}, mk = id => { const el = { id, hidden: false, children: [], attrs: {}, classList: { toggle() {}, add() {}, remove() {} }, setAttribute(k, v) { this.attrs[k] = v; }, removeAttribute() {}, querySelector: q => els[q] || null, appendChild(c) { this.children.push(c); }, getBoundingClientRect: () => ({ bottom: 120, top: 700, height: 200 }) };
      let t = '', h = ''; Object.defineProperty(el, 'textContent', { get: () => t, set: x => { t = x; writes[id] = (writes[id] || 0) + 1; if (x === '') el.children = []; } });
      Object.defineProperty(el, 'innerHTML', { get: () => h, set: x => { h = x; writes[id + '.html'] = (writes[id + '.html'] || 0) + 1; } }); return el; };
    for (const id of ['navIcon', 'navDist', 'navInstr', 'navThen', 'navLanes', 'bottombar']) els[id] = mk(id);
    els['.nav-then-i'] = mk('thenI'); els['.nav-then-t'] = mk('thenT'); els['.fab-stack'] = mk('fab');
    let sr = null;
    const ctx = { require: m => require(m.startsWith('./') ? path.join(__dirname, '..', m) : m), module: {}, console, czT,
      document: { getElementById: id => (id === 'navSr' ? sr : els[id] || null), querySelector: q => els[q] || null, createElement: () => (sr ? mk('span') : (sr = mk('navSr'))), createTextNode: x => ({ x }), body: { appendChild() {} },
        documentElement: { style: { setProperty() {} } } } };
    vm.createContext(ctx); vm.runInContext(src.slice(0, src.lastIndexOf("if (typeof module !== 'undefined')")), ctx);
    return { ctx, els, writes, banner: mk('navBanner') };
  };
  const lanes = [{ valid: false, indications: ['left'] }, { valid: true, indications: ['right'] }];
  const right = { _start: 7, maneuver: { type: 'turn', modifier: 'right' }, name: 'Jūrmalas gatve', intersections: [{ lanes }] };
  const left = { _start: 9, maneuver: { type: 'turn', modifier: 'left' }, name: '', intersections: [{}] };
  // Ierašanās: vienreiz; atkārtots izsaukums (katrs GPS punkts) neko nepārraksta
  let t = make(undefined);
  t.ctx.nbArrive(t.banner, 'Esi klāt!', 'Jūrmalas gatve 96');
  const wa = JSON.stringify(t.writes);
  t.ctx.nbArrive(t.banner, 'Esi klāt!', 'Jūrmalas gatve 96');
  eq(JSON.stringify(t.writes), wa, 'ierašanās — vienreiz (kartīte nemirgo, ekrāna lasītājs nelasa atkārtoti)');
  const app = czAppSrc(), ng = fs.readFileSync(path.join(__dirname, '..', 'nav-guide.js'), 'utf8');
  ok(app.includes('if (state.nav.arrived) return;') && ng.includes('if (!route || state.nav.arrived) { navG.cardAt = null; return; }'), 'pēc ierašanās kadri kartīti nepārraksta; „Beigt” taimeris — vienreiz');
  // Joslas: jauns brauciens (nbReset) → nākamajam manevram bez joslām tās nepaliek
  t = make(undefined);
  t.ctx.nbRender(t.banner, { step: right, toNext: 90, then: null }, 'turnIn');
  ok(!t.els.navLanes.hidden, 'joslas redzamas');
  t.ctx.nbReset();
  t.ctx.nbRender(t.banner, { step: left, toNext: 300, then: null }, 'prepare');
  ok(t.els.navLanes.hidden, 'jaunā braucienā / pārrēķinā vecās joslas nepaliek');
  // Pēc pagrieziena ekrāna lasītājs neatkārto norādi
  t = make(undefined);
  t.ctx.nbRender(t.banner, { step: right, toNext: 30, then: left }, 'now');
  const srW = t.writes.navSr || 0;
  t.ctx.nbRender(t.banner, { step: right, toNext: 0, then: null, passed: true }, 'now');
  eq(t.writes.navSr || 0, srW, 'pagrieziens izbraukts — nelasa „Pagriezies pa labi” vēlreiz');
  // EN: salīdzina ar tulkoto tekstu — atkārtoti DOM netiek pārrakstīts; tekstā angliski
  const EN = { 'Pagriezies pa kreisi': 'Turn left', 'Pagriezies pa labi': 'Turn right', 'Pēc tam': 'Then' };
  t = make(x => EN[x] || x);
  t.ctx.nbRender(t.banner, { step: left, toNext: 150, then: right }, 'turnIn');
  const we = JSON.stringify(t.writes);
  t.ctx.nbRender(t.banner, { step: left, toNext: 150, then: right }, 'turnIn');
  eq(JSON.stringify(t.writes), we, 'EN: tas pats saturs — DOM netiek aiztikts');
  ok(t.els.navInstr.textContent === 'Turn left' && t.els['.nav-then-t'].textContent === 'Turn right', 'EN teksts kartītē');
  // Tikai attālums (ik 100 ms)
  const wd = t.writes.navDist;
  t.ctx.nbDist('140 m'); t.ctx.nbDist('140 m');
  ok(t.writes.navDist === wd + 1 && t.els.navDist.textContent === '140 m', 'nbDist — tikai attālums, tikai ja mainās');
  ok(ng.includes("nbDist(navDist(Math.max(0, navG.cardAt - s)))") && ng.includes('if (ts - navG.lastCard > 250) { navG.lastCard = ts; navRenderCard(s); }'), 'bulta un pārējais — ik 250 ms; attālums tuvu pagriezienam — ik 100 ms');
});
test('2. posms (īpašnieks 25.12): maršruta līnija — gaiši zila ar smalku, nedaudz tumšāku maliņu; 3 toņi izvēlei tikai preview', () => {
  const A = require('../nav-arrow.js');
  const lum = h => { const c = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(x => (x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4))); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
  for (const [id, t] of Object.entries(A.CZ_ROUTE_THEMES)) for (const mode of ['night', 'day']) {
    const { line, casing } = t[mode];
    ok(lum(line) > lum(casing) * 1.25, id + ' ' + mode + ': maliņa tumšāka par līniju');
    ok(lum(line) >= (mode === 'night' ? 0.35 : 0.25), id + ' ' + mode + ': līnija gaiša (' + lum(line).toFixed(2) + '), nevis tumši zila');
    const [r, g, b] = [1, 3, 5].map(i => parseInt(line.slice(i, i + 2), 16));
    ok(b > r + 60 && b >= g, id + ' ' + mode + ': zila');
  }
  const W = A.CZ_ROUTE_WIDTHS;
  ok(W.casing.every((w, i) => w > W.line[i] && w - W.line[i] <= 4), 'maliņa 1–2 px katrā pusē');
  // tikai preview var pārslēgt toni (?line=2); īstajā lietotnē — noklusējums
  global.location = { search: '?line=2' }; global.localStorage = { setItem() {}, getItem: () => null };
  eq(A.czRouteColors().line, A.CZ_ROUTE_THEMES[1].night.line, 'bez preview — noklusējuma tonis, ?line neietekmē');
  global.czIsPreview = () => true;
  eq(A.czRouteColors().line, A.CZ_ROUTE_THEMES[2].night.line, 'preview: ?line=2');
  delete global.czIsPreview; delete global.location; delete global.localStorage;
  const na = fs.readFileSync(path.join(__dirname, '..', 'nav-arrow.js'), 'utf8');
  ok(!na.includes("halo: 'rgba(255,255,255,0.16)'") && !czAppSrc().includes("id: 'route-halo'"), 'bez gaišās ārmalas (smagnējums)');
});
test('25.12: tablete klusumā (tikai iela, bez skaitļiem), sagatavošanās kartīte bez skaitļa, pārejas maigas; demo — kartīšu sistēmas A/B/C un sastrēgums', () => {
  const vm = require('vm'), src = fs.readFileSync(path.join(__dirname, '..', 'nav-banner.js'), 'utf8');
  const cls = new Set(), html = new Set();
  const pill = { textContent: '', classList: { contains: c => cls.has(c), toggle: (c, on) => (on ? cls.add(c) : cls.delete(c)) } };
  const ctx = { require: m => require(m.startsWith('./') ? path.join(__dirname, '..', m) : m), module: {}, console,
    document: { getElementById: id => (id === 'navPill' ? pill : null), documentElement: { classList: { toggle: (c, on) => (on ? html.add(c) : html.delete(c)) }, style: { setProperty() {} } } } };
  vm.createContext(ctx); vm.runInContext(src.slice(0, src.lastIndexOf("if (typeof module !== 'undefined')")), ctx);
  ctx.nbPill('Anniņmuižas bulvāris');
  ok(pill.textContent === 'Anniņmuižas bulvāris' && cls.has('on') && html.has('nav-pill-on'), 'tablete: ielas nosaukums');
  ctx.nbPill('');
  ok(!cls.has('on') && !html.has('nav-pill-on'), 'bez ielas / kartīte redzama — tablete prom');
  const B = require('../nav-banner.js');
  const st = { maneuver: { type: 'turn', modifier: 'right' }, name: 'Jūrmalas gatve', intersections: [{ lanes: [{ valid: false, indications: ['left'] }, { valid: true, indications: ['right'] }] }] };
  const m = B.nbModel({ step: st, toNext: 420, then: null, prep: true }, 'prepare');
  ok(m.dist === '' && m.main === 'Jūrmalas gatve' && m.lanes && m.lanes.length === 2, 'sagatavošanās: ikona + iela, BEZ skaitļa; joslas jau šeit');
  const css = fs.readFileSync(path.join(__dirname, '..', 'style-gl.css'), 'utf8'), html2 = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  ok(html2.includes('<div id="navPill" class="nav-pill" aria-hidden="true"></div>') && css.includes('.nav-pill.on { opacity: .96;') && css.includes('white-space: nowrap; overflow: hidden; text-overflow: ellipsis;'), 'tablete: maza, viena rinda, garš nosaukums — …');
  ok(css.includes('.nav-banner.nav-gone { opacity: 0; transform: translateY(-4px) scale(.55, .45);') && css.includes('.nav-banner.nb-nodist .nav-dist { max-height: 0; opacity: 0; }') && css.includes('.nav-banner.nb-prep .nav-icon { width: 48px;'), 'kartīte izplešas no tabletes; skaitļa rinda un ikona mainās maigi (nevis lēcienā)');
  ok(css.includes('.nav-pill, .nav-icon, .nav-icon svg, .nav-dist { transition: opacity var(--m-fast) linear; }') && css.includes('  --m-fast: 120ms;'), 'samazināta kustība — tikai caurspīdīgums (6. posms: --m-fast = 120 ms)');
  ok(!/\.next-sign \{ top: calc\(env\(safe-area-inset-top/.test(css.split('@media (orientation: landscape)')[0]) && css.includes('bottom: var(--ns-b,'), 'brīdinājums — apakšā (4. posms), tableti augšā nepārklāj');
  const dd = fs.readFileSync(path.join(__dirname, '..', 'demo-drive.js'), 'utf8'), ng = fs.readFileSync(path.join(__dirname, '..', 'nav-guide.js'), 'utf8');
  ok(dd.includes("localStorage.setItem('cz.cardSys', next)") && dd.includes('if (czDemo.jam) target = Math.min(target, (4 + Math.random() * 4) / 3.6);'), 'demo: kartīšu sistēmu pārslēdzējs un sastrēgums');
  ok(ng.includes("if (typeof czIsPreview === 'function' && czIsPreview()) {\n      if (!navCardSys.urlRead) {"), 'variantus var mainīt tikai preview (lietotnē — default); ?cards= nolasa vienreiz (demo pārslēdzējs strādā)');
});
// ---------- Vizuālā pārveide, 5. posms (25.12.2026): karte A „Naktszils”, saules režīms, 3D ēkas, klasiskā karte ----------
test('5. posms: jaunā karte — A naktī / dienā, C saules režīms, POI, nosaukumi lietotāja valodā, 3D ēkas zemas un caurspīdīgas', () => {
  const M = require('../mapstyle-gl.js');
  // Mazs liberty fragments (tie paši slāņu nosaukumi un avots „openmaptiles”)
  const base = { version: 8, sources: { openmaptiles: { type: 'vector', url: 'https://tiles.openfreemap.org/planet' }, ne2_shaded: { type: 'raster', tiles: ['x'] } }, layers: [
    { id: 'background', type: 'background', paint: { 'background-color': '#f8f4f0' } },
    { id: 'ne2-shaded', type: 'raster', source: 'ne2_shaded' },
    { id: 'park', type: 'fill', source: 'openmaptiles', 'source-layer': 'park', paint: {} },
    { id: 'water', type: 'fill', source: 'openmaptiles', 'source-layer': 'water', paint: {} },
    { id: 'building', type: 'fill', source: 'openmaptiles', 'source-layer': 'building', maxzoom: 14, paint: {} },
    { id: 'building-3d', type: 'fill-extrusion', source: 'openmaptiles', 'source-layer': 'building', minzoom: 14, paint: { 'fill-extrusion-height': ['get', 'render_height'], 'fill-extrusion-opacity': 0.8 } },
    { id: 'road_trunk_primary', type: 'line', source: 'openmaptiles', 'source-layer': 'transportation', paint: { 'line-width': ['interpolate', ['exponential', 1.2], ['zoom'], 5, 0.4, 20, 18] } },
    { id: 'road_trunk_primary_casing', type: 'line', source: 'openmaptiles', 'source-layer': 'transportation', paint: { 'line-width': 2 } },
    { id: 'road_motorway', type: 'line', source: 'openmaptiles', 'source-layer': 'transportation', paint: { 'line-width': 4 } },
    { id: 'highway-name-major', type: 'symbol', source: 'openmaptiles', 'source-layer': 'transportation_name', layout: { 'text-field': '{name:latin}' }, paint: {} },
    { id: 'poi_r1', type: 'symbol', source: 'openmaptiles', 'source-layer': 'poi', layout: { 'text-field': ['get', 'name_en'] }, filter: ['==', ['get', 'rank'], 1], paint: {} },
    { id: 'label_city', type: 'symbol', source: 'openmaptiles', 'source-layer': 'place', layout: { 'text-field': '{name_en}' }, paint: {} },
    { id: 'road_area_pattern', type: 'fill', source: 'openmaptiles', 'source-layer': 'transportation', paint: { 'fill-pattern': 'pedestrian_polygon' } },
    { id: 'landcover_wetland', type: 'fill', source: 'openmaptiles', 'source-layer': 'landcover', paint: { 'fill-pattern': 'wetland_bg_11' } },
  ] };
  const lbl = ['coalesce', ['get', 'name:lv'], ['get', 'name']];
  const n = M.czMapStyle(base, { variant: 'a', mode: 'night', buildings3d: true, label: lbl }), d = M.czMapStyle(base, { variant: 'a', mode: 'day', buildings3d: false, label: lbl });
  const L = (st, id) => st.layers.find(l => l.id === id);
  eq(L(n, 'background').paint['background-color'], M.CZ_MAP_PALETTES.a.night.bg, 'A naktī — tumši zils');
  eq(L(d, 'background').paint['background-color'], M.CZ_MAP_PALETTES.a.day.bg, 'A dienā — vēss, tīrs');
  ok(!n.layers.some(l => l.type === 'raster') && !n.sources.ne2_shaded && n.sources.openmaptiles, 'bez reljefa ēnojuma; avots openmaptiles (roads-gl.js u. c. kā līdz šim)');
  ok(!L(n, 'building').maxzoom, 'plakanās mājas — arī pietuvinot');
  const b3 = L(n, 'building-3d');
  ok(b3 && b3.minzoom >= 15 && b3.paint['fill-extrusion-opacity'] <= 0.6 && JSON.stringify(b3.paint['fill-extrusion-height']).includes('"min",28'), '3D ēkas: zemas (≤ 28 m, × 0,45), daļēji caurspīdīgas, tikai tuvu');
  ok(!L(d, 'building-3d'), 'izslēgtas — slāņa nav (ātrāk)');
  ok(JSON.stringify(L(n, 'highway-name-major').layout['text-field']) === JSON.stringify(lbl) && JSON.stringify(L(n, 'label_city').layout['text-field']) === JSON.stringify(lbl), 'nosaukumi lietotāja valodā (nevis angliski)');
  ok(JSON.stringify(L(n, 'poi_r1').filter).includes('"fuel"') && L(n, 'poi_r1').minzoom >= 15, 'POI — tikai noderīgie (degviela, stāvvietas, veikali…), pietuvinot');
  ok(L(n, 'road_trunk_primary').paint['line-width'][4] > 0.4 && L(n, 'road_trunk_primary').paint['line-width'][6] > 18, 'ceļi platāki (karte nav „tukša”)');
  ok(!L(n, 'road_area_pattern').paint['fill-pattern'] && !L(n, 'landcover_wetland').paint['fill-pattern'], 'gājēju laukumi un purvi — bez gaišās svītrotās faktūras (naktī žilbina)');
  const c = M.czMapStyle(base, { variant: 'c', mode: 'day', label: lbl });
  eq(L(c, 'background').paint['background-color'], '#ffffff', 'C saules režīms — balts, maksimāls kontrasts');
  // Kontrasti: nosaukumi pret fonu; maršruta līnija (tonis 1) pret galvenajiem ceļiem naktī (pārskats: agrāk 1,2 : 1)
  const lum = h => { const q = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(x => (x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4))); return 0.2126 * q[0] + 0.7152 * q[1] + 0.0722 * q[2]; };
  const R = (a, b) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
  for (const v of ['a', 'c']) for (const mode of ['night', 'day']) {
    const P = M.CZ_MAP_PALETTES[v][mode];
    ok(R(P.label, P.bg) >= 7 && R(P.road, P.bg) >= 7, v + ' ' + mode + ': nosaukumi ≥ 7 : 1');
    ok(R(P.poi, P.bg) >= 4.5, v + ' ' + mode + ': POI ≥ 4,5 : 1');
  }
  const A = require('../nav-arrow.js'), line = A.CZ_ROUTE_THEMES[1].night.line, PN = M.CZ_MAP_PALETTES.a.night;
  ok(R(line, PN.pri) >= 1.8 && R(line, PN.sec) >= 1.8 && R(line, PN.bg) >= 4.5, 'naktī maršruts skaidri atšķiras no galvenajiem ceļiem (' + R(line, PN.pri).toFixed(2) + ' : 1)');
  ok(R(M.CZ_MAP_PALETTES.c.day.minCase, '#ffffff') >= 3 && R(M.CZ_MAP_PALETTES.a.day.secCase, M.CZ_MAP_PALETTES.a.day.bg) >= 2.5, 'dienā ceļu malas redzamas saulē');
  // Neatkarīgais pārskats: saules režīmā naktī maršruts saplūda ar galvenajiem ceļiem (1,40 : 1)
  const PC = M.CZ_MAP_PALETTES.c.night;
  ok(['pri', 'sec', 'mw'].every(k => R(line, PC[k]) >= 1.8), 'saules režīms naktī: maršruts atšķiras no galvenajiem ceļiem (' + ['pri', 'sec', 'mw'].map(k => R(line, PC[k]).toFixed(2)).join(' / ') + ')');
  ok(R(M.CZ_MAP_PALETTES.a.night.water, M.CZ_MAP_PALETTES.a.night.res) >= 1.25, 'naktī Daugava redzama (' + R(M.CZ_MAP_PALETTES.a.night.water, M.CZ_MAP_PALETTES.a.night.res).toFixed(2) + ')');
  // Īstais liberty stils (tests/fixtures/map/liberty-layers.json): katrs slānis pārkrāsots (izņ. ceļu numuru vairogi) —
  // pārskats atrada spilgti dzeltenas smiltis (Jūrmala), gaišu ledu un baltu pieturu oreolu nakts kartē
  const FX = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'map', 'liberty-layers.json'), 'utf8')).layers;
  const lib = { version: 8, sources: { openmaptiles: { type: 'vector' }, ne2_shaded: { type: 'raster' } }, layers: FX.map(([id, type, sl, paint, tf]) => Object.assign({ id, type, paint: JSON.parse(JSON.stringify(paint)) }, sl ? { 'source-layer': sl } : {}, tf ? { layout: { 'text-field': ['get', 'name'] } } : {})) };
  for (const [v, mode] of [['a', 'night'], ['a', 'day'], ['c', 'night'], ['c', 'day']]) {
    const st = M.czMapStyle(lib, { variant: v, mode, buildings3d: true, label: lbl }), byId = Object.fromEntries(FX.map(x => [x[0], x[3]]));
    const same = st.layers.filter(l => byId[l.id] && Object.keys(byId[l.id]).length &&   // byId — liberty slāņi (cz_poi_nav — mūsu, 26.12.2026)
 Object.keys(byId[l.id]).every(k => JSON.stringify(l.paint[k]) === JSON.stringify(byId[l.id][k])) && !/pattern/.test(Object.keys(byId[l.id]).join()) && l.paint['line-opacity'] !== 0).map(l => l.id);
    eq(same.join(','), '', v + ' ' + mode + ': visi liberty slāņi pārkrāsoti');
    ok(!st.layers.some(l => l.paint && l.paint['fill-pattern']) && !st.layers.some(l => l.type === 'raster'), v + ' ' + mode + ': bez faktūrām un reljefa');
    const P = M.CZ_MAP_PALETTES[v][mode];
    eq(L(st, 'landcover_sand').paint['fill-color'], P.res, v + ' ' + mode + ': smiltis kā apbūve');
    eq(L(st, 'poi_transit').paint['text-halo-color'], P.poiHalo, v + ' ' + mode + ': pieturu oreols pēc paletes');
  }
});
testLate('5. posms: iestatījumi — saules režīms, 3D ēkas (noklusējums: ieslēgtas; lēnā telefonā izslēdzas pašas), klasiskā karte; ielāde', async () => {
  const M = require('../mapstyle-gl.js');
  const ls = o => ({ getItem: k => (k in o ? o[k] : null) });
  eq(JSON.stringify(M.czMapPrefs(ls({}))), JSON.stringify({ classic: false, sun: false, b3d: true, b3dAuto: false }), 'noklusējums: jaunā karte A, 3D ēkas ieslēgtas');
  eq(M.czMapPrefs(ls({ 'cz.mapSun': 'true', 'cz.map3d': 'false', 'cz.mapClassic': 'true' })).classic, true, 'klasiskā karte');
  // Lēns telefons: mediāna > 40 ms (< 25 kadri/s); iPhone taupīšanas režīms (33 ms) — nav lēns
  ok(M.czB3dSlow(Array(100).fill(55)) && !M.czB3dSlow(Array(100).fill(33.4)) && !M.czB3dSlow(Array(30).fill(80)), 'lēns tikai ilgstoši < 25 kadri/s');
  // loadBasemapStyle: jaunā karte no liberty; klasiskā — vecais stils; liberty nav — vecais stils (nevis tukšs ekrāns)
  const B = require('../basemap-gl.js'), f0 = global.fetch, e0 = console.error;
  global.czMapStyle = M.czMapStyle; console.error = () => {};
  const asked = [];
  global.fetch = async u => { asked.push(u); return { ok: true, json: async () => ({ version: 8, sources: {}, layers: [{ id: 'background', type: 'background', paint: {} }, { id: 'building-3d', type: 'fill-extrusion', paint: {} }] }) }; };
  try {
    let bm = await B.loadBasemapStyle('dark', 1000, { classic: false, sun: false, b3d: true, b3dAuto: false });
    ok(bm.kind === 'new' && bm.variant === 'a' && asked.pop().endsWith('/styles/liberty') && bm.style.layers.some(l => l.id === 'building-3d'), 'naktī — A no liberty, ar 3D ēkām');
    eq(bm.style.layers[0].paint['background-color'], M.CZ_MAP_PALETTES.a.night.bg);
    bm = await B.loadBasemapStyle('light', 1000, { classic: false, sun: true, b3d: true, b3dAuto: true });
    ok(bm.variant === 'c' && !bm.style.layers.some(l => l.id === 'building-3d') && bm.style.layers[0].paint['background-color'] === '#ffffff', 'saules režīms dienā; automātiski izslēgtas 3D ēkas nav');
    bm = await B.loadBasemapStyle('dark', 1000, { classic: true });
    ok(bm.kind !== 'new' && asked.pop().endsWith('/styles/dark'), 'klasiskā karte — vecais tumšais stils');
    global.fetch = async u => { asked.push(u); if (u.endsWith('/liberty')) throw new Error('x'); return { ok: true, json: async () => ({ version: 8, sources: {}, layers: [] }) }; };
    bm = await B.loadBasemapStyle('dark', 1000, { classic: false, sun: false, b3d: true });
    ok(bm.vector && bm.kind !== 'new', 'liberty neielādējas — vecais stils (karte nav tukša)');
    // CI outage-smoke „style hang”: serveris neatbild → viens termiņš visai ķēdei (nevis liberty 8 s + vecais 8 s)
    global.fetch = (u, o) => new Promise((_, rej) => { asked.push(u); if (o && o.signal) o.signal.addEventListener('abort', () => rej(new Error('abort'))); });
    const t0 = Date.now();
    bm = await B.loadBasemapStyle('dark', 300, { classic: false, sun: false, b3d: true });
    const took = Date.now() - t0;
    ok(took < 500 && bm.theme === 'classic', 'serveris neatbild — rezerves karte pēc viena termiņa (' + took + ' ms)');
    // Offline-smoke Nr. 32: jaunajai kartei fonā saglabā abus vecos stilus (rezerve bezsaistē un „Klasiskā karte”)
    asked.length = 0; B.CZ_BASEMAP_WARM.done.clear();
    const nav0 = global.navigator;
    global.fetch = async u => { asked.push(u); return { ok: true, json: async () => ({ version: 8, sources: {}, layers: [] }) }; };
    try { Object.defineProperty(global, 'navigator', { value: { onLine: true }, configurable: true, writable: true }); } catch (e) {}
    await B.basemapWarm('dark', global.fetch, 'new');
    ok(asked.includes(B.BASEMAP_STYLES.dark.url) && asked.includes(B.BASEMAP_STYLES.light.url), 'jaunā karte: abi vecie stili saglabāti fonā');
    try { Object.defineProperty(global, 'navigator', { value: nav0, configurable: true, writable: true }); } catch (e) {}
    B.CZ_BASEMAP_WARM.done.clear();
    // Pārskats: liberty formāts mainījies (czMapStyle met kļūdu) → vecais stils, nevis tukša karte
    global.fetch = async u => { asked.push(u); return { ok: true, json: async () => (u.endsWith('/liberty') ? { version: 8, layers: null } : { version: 8, sources: {}, layers: [] }) }; };
    bm = await B.loadBasemapStyle('dark', 1000, { classic: false, sun: false, b3d: true });
    ok(bm.vector && bm.kind !== 'new', 'liberty bojāts — vecais stils');
  } finally { global.fetch = f0; console.error = e0; delete global.czMapStyle; }
  // Pārskats: bloķēta krātuve — jau `localStorage` nolasīšana met SecurityError; karte tomēr ielādējas (noklusējumi)
  const lsDesc = Object.getOwnPropertyDescriptor(global, 'localStorage');
  Object.defineProperty(global, 'localStorage', { configurable: true, get() { throw new Error('SecurityError'); } });
  try {
    eq(JSON.stringify(M.czMapPrefs()), JSON.stringify({ classic: false, sun: false, b3d: true, b3dAuto: false }), 'bloķēta krātuve — noklusējumi, nevis kļūda');
  } finally { if (lsDesc) Object.defineProperty(global, 'localStorage', lsDesc); else delete global.localStorage; }
  // Pārskats: automātiski izslēdzot, slēdzis „3D ēkas” rāda „izslēgts”; mērīšana nenotiek bez navigācijas (akumulators)
  const g0 = { map: global.map, state: global.state, document: global.document, raf: global.requestAnimationFrame, si: global.setInterval, toast: global.czToast };
  const sw = { checked: true }, store = {}, vis = {};
  let rafN = 0, tickFn = null;
  try {
    global.document = { getElementById: id => (id === 'map3d' ? sw : null), hidden: false };
    global.map = { getLayer: () => true, getLayoutProperty: () => vis.v || 'visible', setLayoutProperty: (l, k, v) => { vis.v = v; }, getZoom: () => 16.5 };
    global.state = { nav: { active: false } };
    global.requestAnimationFrame = () => { rafN++; return 1; };
    global.setInterval = f => { tickFn = f; return 7; };
    global.czToast = () => {};
    const ls0 = Object.getOwnPropertyDescriptor(global, 'localStorage');
    Object.defineProperty(global, 'localStorage', { configurable: true, value: { setItem: (k, v) => { store[k] = v; }, getItem: k => store[k] ?? null } });
    try {
      M.czB3d.tick = 0; M.czB3d.raf = 0;
      M.czB3dWatch(); tickFn(); tickFn();
      eq(rafN, 0, 'bez navigācijas — kadri netiek skaitīti');
      global.state.nav.active = true; global.map.getZoom = () => 12; tickFn();
      eq(rafN, 0, 'tālu (ēku nav) — netiek skaitīti');
      global.map.getZoom = () => 16.5; tickFn();
      eq(rafN, 1, 'navigācijā ar redzamām 3D ēkām — mēra');
      M.czB3dOff();
      ok(sw.checked === false && vis.v === 'none' && store['cz.map3dAuto'] === 'true', 'automātiski izslēgts: ēkas paslēptas, slēdzis rāda „izslēgts”');
    } finally { if (ls0) Object.defineProperty(global, 'localStorage', ls0); else delete global.localStorage; M.czB3d.tick = 0; M.czB3d.raf = 0; }
  } finally { global.map = g0.map; global.state = g0.state; global.document = g0.document; global.requestAnimationFrame = g0.raf; global.setInterval = g0.si; global.czToast = g0.toast; }
  // Pārskats: 3D ēkas (kopējs dziļuma buferis) izgrieza 3D bultas balto ķermeni → plakana kopija ZEM ēku slāņa (spīd cauri)
  const NA = require('../nav-arrow.js'), added = [];
  const fakeMap = b3 => ({ _czZoomWatch: true, addSource() {}, addLayer(l, before) { added.push([l.id, before]); }, getLayer: id => (id === 'building-3d' ? b3 : false), getSource: () => null });
  NA.czTurnArrowLayers(fakeMap(true), { type: 'FeatureCollection', features: [] });
  ok(added.some(([id, b]) => id === 'turn-arrow-xray' && b === 'building-3d') && added.some(([id, b]) => id === 'turn-arrow-ghost-xray' && b === 'building-3d'), 'ar 3D ēkām — bultas plakanā kopija zem ēkām');
  added.length = 0; NA.czTurnArrowLayers(fakeMap(false), { type: 'FeatureCollection', features: [] });
  ok(!added.some(([id]) => /xray/.test(id)), 'bez 3D ēkām (klasiskā karte) — nekā jauna');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  ok(html.includes('id="mapSun" class="switch">') && html.includes('id="map3d" class="switch" checked>') && html.includes('id="mapClassic" class="switch">'), 'iestatījumos — trīs slēdži (3D ēkas pēc noklusējuma ieslēgtas)');
  ok(html.indexOf('mapstyle-gl.js') < html.indexOf('basemap-gl.js'), 'mapstyle-gl.js pirms basemap-gl.js');
});
test('sw-kill (CI 25.12): pamatkartes stila meklēšana ierīcē neizveido kešu cz-tiles-v1, ja tā nav (avārijas izslēgšana to izdzēsa)', async () => {
  const B = require('../basemap-gl.js');
  let opened = 0;
  const store = { has: async () => false, open: async () => { opened++; return { match: async () => null }; } };
  eq(await B.cachedBasemapStyle('liberty', store), null);
  eq(opened, 0, 'keša nav — neatver (caches.open to izveidotu)');
  const st2 = { has: async () => true, open: async () => ({ match: async () => ({ ok: true, json: async () => ({ v: 1 }) }) }) };
  eq(JSON.stringify(await B.cachedBasemapStyle('liberty', st2)), '{"v":1}', 'kešs ir — nolasa');
});
// ---------- Vizuālā pārveide, 4. posms (25.12.2026): brīdinājuma josla A „Josla” ----------
test('4. posms: brīdinājums — melna josla apakšā virs apakšējās joslas / „Centrēt”; spidometrs un „Pārskats” virs tās; ainavā augšā; DOM tikai pie izmaiņām', () => {
  const vm = require('vm'), cls = new Set(), vars = {};
  const el = (o) => Object.assign({ hidden: false, getClientRects: () => [1], getBoundingClientRect: () => ({ top: 0 }) }, o);
  const els = { nextSign: el({ offsetHeight: 56 }), bottombar: el({ getBoundingClientRect: () => ({ top: 730, height: 90 }) }), recenterPill: el({ hidden: true }),
    reportSheet: el({ hidden: true, getBoundingClientRect: () => ({ top: 423, height: 421 }) }), settings: el({ hidden: true, getBoundingClientRect: () => ({ top: 40, height: 804 }) }) };
  const sb = { innerHeight: 844, land: false, console,
    document: { querySelectorAll: () => [els.bottombar, els.recenterPill, els.reportSheet, els.settings], documentElement: { classList: { toggle: (c, on) => (on ? cls.add(c) : cls.delete(c)) }, style: { setProperty: (k, v) => { vars[k] = v; }, removeProperty: k => { delete vars[k]; } } } } };
  sb.$ = id => els[id]; sb.czLandscape = () => sb.land; sb.window = { addEventListener() {} };
  vm.createContext(sb);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'nav-alerts.js'), 'utf8') + ';this.place = navAlertsPlace; this.navA = navA;', sb);
  sb.place();
  ok(cls.has('ns-on') && vars['--ns-b'] === '126px' && vars['--ns-h'] === '56px', 'navigācijā — 12 px virs apakšējās joslas, augstums spidometram: ' + JSON.stringify(vars));
  // Pārskats: atvērts „Ziņot” panelis — josla virs tā (redzama); gandrīz pilnekrāna panelis netiek ņemts vērā
  els.reportSheet.hidden = false; sb.place(); eq(vars['--ns-b'], '433px', 'atvērts „Ziņot” — josla virs paneļa');
  els.settings.hidden = false; sb.place(); eq(vars['--ns-b'], '433px', 'pilnekrāna panelis — neņem vērā');
  els.reportSheet.hidden = true; els.settings.hidden = true;
  ok(sb.navA.place.on && sb.navA.place.b === 126 || (sb.place(), sb.navA.place.b === 126), 'skaitļi kamerai (bultiņa virs joslas)');
  els.bottombar.hidden = true; els.recenterPill.hidden = false; els.recenterPill.getBoundingClientRect = () => ({ top: 780, height: 50 }); sb.place();
  eq(vars['--ns-b'], '76px', 'bez navigācijas — virs „Centrēt” tabletes');
  els.recenterPill.hidden = true; sb.place();
  ok(!('--ns-b' in vars) && cls.has('ns-on'), 'apakšā nekā — noklusējuma vieta (CSS)');
  sb.land = true; sb.place(); ok(!cls.has('ns-on'), 'ainavā — augšā (CSS), spidometrs nepaceļas');
  sb.land = false; els.nextSign.hidden = true; sb.place(); ok(!cls.has('ns-on'), 'paslēpts — spidometrs atpakaļ');
  const css = fs.readFileSync(path.join(__dirname, '..', 'style-gl.css'), 'utf8'), na = fs.readFileSync(path.join(__dirname, '..', 'nav-alerts.js'), 'utf8');
  ok(css.includes('background: #0b0d10; color: #fff;') && css.includes('@keyframes ns-in { from { opacity: 0; transform: translate(-50%, 140%); }') && css.includes('animation: ns-in var(--m-enter) var(--m-ease);') && css.includes('  --m-enter: 380ms;') && css.includes('  --m-ease: cubic-bezier(.2, .8, .2, 1);'), 'melna josla, iebrauc no apakšas 380 ms (6. posms: dizaina sistēmas laiki)');
  ok(css.includes('html.ns-on.navigating .limit-badge { bottom: calc(var(--ns-b, 120px) + var(--ns-h, 56px) + 10px); }') && css.includes('html.ns-on .overview-btn {'), 'spidometrs un „Pārskats” paceļas — nekas nepārklājas');
  ok(css.includes('.next-sign { animation: ns-fade var(--m-fast) linear;') && css.includes('pointer-events: none;'), 'samazināta kustība — tikai caurspīdīgums; nekādu pieskārienu');
  ok(na.includes("const put = (id, t) => { const el = $(id); if (el.dataset.raw !== t) { el.dataset.raw = t; el.textContent = t; } };"), 'DOM tikai, ja LV teksts mainās (EN/RU — arī pēc tulkojuma)');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8'), ng = fs.readFileSync(path.join(__dirname, '..', 'nav-guide.js'), 'utf8');
  ok(html.includes('<div class="ns-dist" id="nextSignDist" aria-live="off">'), 'ekrāna lasītājs: attālumu nelasa katrās 10 m (nosaukums — jā)');
  ok(ng.includes('const needB = pl && pl.on ? Math.max(0,') && ng.includes("opts.padding = Object.assign({}, opts.padding, { bottom: navG.padB });"), 'kamera: bultiņa virs brīdinājuma joslas');
});
// ---------- Vizuālā pārveide, 3. posms (25.12.2026): kartes bīdīšana un žesti ----------
test('3. posms: žesti — atgriešanās 10 s / „Pārskats” 20 s, pārlūkošanā nekad; pirksts uz kartes — kameru neaiztiek; maiga pāreja; stāvot bez jumpTo', () => {
  const G = require('../nav-gesture.js');
  const base = { nav: true, follow: false, mode: 'pan', busy: false, popup: false, lastTouch: 0 };
  ok(!G.czGestureDue(Object.assign({}, base, { now: 9900 })) && G.czGestureDue(Object.assign({}, base, { now: 10000 })), 'navigācijā — 10 s pēc pēdējā pieskāriena');
  ok(!G.czGestureDue(Object.assign({}, base, { mode: 'overview', now: 19900 })) && G.czGestureDue(Object.assign({}, base, { mode: 'overview', now: 20000 })), '„Pārskats” — 20 s');
  ok(!G.czGestureDue(Object.assign({}, base, { nav: false, now: 1e9 })), 'pārlūkošanā — nekad pati (tikai „Centrēt”)');
  ok(!G.czGestureDue(Object.assign({}, base, { busy: true, now: 1e9 })) && !G.czGestureDue(Object.assign({}, base, { popup: true, now: 1e9 })), 'pirksts uz ekrāna vai atvērts zīmes logs — negaida');
  const a = { center: [24, 56], zoom: 15, bearing: 350, pitch: 0, padding: { top: 0, bottom: 0, left: 0, right: 0 } }, b = { center: [24.01, 56.01], zoom: 17, bearing: 10, pitch: 55, padding: { top: 350, bottom: 0, left: 0, right: 0 } };
  const m1 = G.czGestureMix(a, b, 1), mh = G.czGestureMix(a, b, 0.5);
  ok(m1.center[0] === b.center[0] && m1.zoom === 17 && Math.abs(m1.bearing - 10) < 1e-9 && m1.padding.top === 350, 'pāreja beidzas tieši sekošanas kamerā');
  ok(mh.bearing > 350 || mh.bearing < 10, 'virziens — pa īsāko loku (350° → 10° caur 0°): ' + mh.bearing.toFixed(1));
  ok(mh.zoom > 15 && mh.zoom < 17 && mh.pitch > 0 && mh.pitch < 55, 'pa vidu — starp abām');
  ok(G.czCamSame(b, JSON.parse(JSON.stringify(b))) && !G.czCamSame(b, Object.assign({}, b, { bearing: 10.2 })) && !G.czCamSame(b, Object.assign({}, b, { center: [24.01001, 56.01] })), 'niecīga izmaiņa — bez jumpTo; jebkura redzama — ar');
  // Pārlūkā: pirksts uz kartes → null (kameru neaiztiek); atlaižot — maiga pāreja; tā pati kamera otrreiz — null
  const vm = require('vm'), sb = { performance: { now: () => sb.t }, t: 0, setTimeout, clearTimeout, console, document: { querySelector: () => null },
    cur: { center: [24, 56], zoom: 15, bearing: 0, pitch: 0, padding: { top: 0, bottom: 0, left: 0, right: 0 } }, state: { follow: true, nav: {} } };
  sb.map = { getCenter: () => ({ lng: sb.cur.center[0], lat: sb.cur.center[1] }), getZoom: () => sb.cur.zoom, getBearing: () => sb.cur.bearing, getPitch: () => sb.cur.pitch, getPadding: () => Object.assign({}, sb.cur.padding) };
  vm.createContext(sb);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'nav-gesture.js'), 'utf8') + ';this.G = { czGest, czGestureCam, czRecenter };', sb);
  const cam = { center: [24.001, 56.001], zoom: 17, bearing: 90, pitch: 55, padding: { top: 350, bottom: 0, left: 0, right: 0 } };
  ok(sb.G.czGestureCam(JSON.parse(JSON.stringify(cam))) !== null, 'parasti — kamera seko');
  sb.G.czGest.ptrs.add(1); sb.G.czGest.lastPtr = Date.now();
  eq(sb.G.czGestureCam(JSON.parse(JSON.stringify(cam))), null, 'pirksts uz kartes — kameru neaiztiek (jumpTo atiestatītu vilkšanu)');
  sb.G.czGest.ptrs.delete(1); sb.t = 0;
  sb.G.czGestureCam(JSON.parse(JSON.stringify(cam)));   // pārejas sākums (k = 0 — kamera vēl tur pat)
  sb.t = 100; const r1 = sb.G.czGestureCam(JSON.parse(JSON.stringify(cam)));
  ok(r1 && r1.zoom < 17 && r1.zoom >= 15, 'atlaižot — maiga pāreja, nevis lēciens');
  sb.t = 1000; const r2 = sb.G.czGestureCam(JSON.parse(JSON.stringify(cam)));
  ok(r2 && Math.abs(r2.zoom - 17) < 1e-9, 'pāreja beidzas');
  sb.cur = JSON.parse(JSON.stringify(r2));   // kā pēc map.jumpTo(r2)
  eq(sb.G.czGestureCam(JSON.parse(JSON.stringify(cam))), null, 'kamera nemainās — jumpTo nesauc');
  // Neatkarīgais pārskats: salīdzina ar kartes īsto kameru — ja kamera mainīta citur (beigt/sākt navigāciju stāvot), seko atkal
  sb.cur = { center: [24.001, 56.001], zoom: 17, bearing: 0, pitch: 0, padding: { top: 0, bottom: 0, left: 0, right: 0 } };
  ok(sb.G.czGestureCam(JSON.parse(JSON.stringify(cam))) !== null, 'kamera mainīta citur (plakana, ziemeļi augšā) — sekošana to atjauno');
  // Pazaudēts „up” (marķieris izdzēsts pieskāriena laikā u. tml.): ≥ 8 s bez rādītāja notikumiem — pirksta vairs nav
  sb.G.czGest.ptrs.add(7); sb.G.czGest.lastPtr = Date.now() - 9000;
  ok(sb.G.czGestureCam(JSON.parse(JSON.stringify(cam))) !== null && sb.G.czGest.ptrs.size === 0, 'iestrēdzis pirksts atbrīvojas pats');
  // „Centrēt”: pirksts nav uz kartes; pāreja 700 ms (nevis 350 ms)
  sb.G.czGest.ptrs.add(8); sb.G.czGest.lastPtr = Date.now(); sb.G.czGest.skipped = true; sb.followCamera = () => {};
  sb.G.czRecenter(0);
  ok(sb.G.czGest.ptrs.size === 0 && sb.G.czGest.blend && sb.G.czGest.blend.ms === 700 && !sb.G.czGest.skipped, '„Centrēt” — 700 ms pāreja, pirksts atbrīvots');
  // Kods: navigācijas kamera un followCamera ievēro pirkstu; ielāde braucot — ne retāk kā ik 2 s
  const ng = fs.readFileSync(path.join(__dirname, '..', 'nav-guide.js'), 'utf8'), app = fs.readFileSync(path.join(__dirname, '..', 'app-gl.js'), 'utf8');
  ok(ng.includes("const o = typeof czGestureCam === 'function' ? czGestureCam(opts) : opts;\n  if (o) map.jumpTo(o);"), 'nav-guide.js: jumpTo tikai caur czGestureCam');
  ok(app.includes('navGuideOwnsCamera() || czGestureBusy()) return;'), 'followCamera: pirksts uz kartes — easeTo nesauc');
  ok(app.includes('now - init._t0 >= 2000 ? 0 : 150'), 'zīmju ielāde braucot ne retāk kā ik 2 s');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  ok(html.indexOf('nav-gesture.js') > 0 && html.indexOf('nav-gesture.js') < html.indexOf('nav-guide.js') && html.includes('id="overviewBtn" class="overview-btn" type="button" aria-label="Pārskats" hidden>'), 'nav-gesture.js ielādēts; poga „Pārskats”');
});
// ---------- Vizuālā pārveide, 1. posms (24.12.2026): manevra bulta, maršruta līnija, braucēja bultiņa ----------
test('1. posms: manevra bulta — viens daudzstūris; nekrusto sevi; nosedz maršrutu; nekad pāri nākamajam manevram (Rīgas OSRM fragmenti)', () => {
  const A = require('../nav-arrow.js'), N = Object.assign({ metersBetween: (la1, lo1, la2, lo2) => Math.hypot((lo2 - lo1) * 111320 * Math.cos(la1 * Math.PI / 180), (la2 - la1) * 110540) }, require('../nav.js'));
  const fx = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'nav', 'riga-maneuvers.json'), 'utf8')).routes;
  const R = k => N.parseOsrmRoute({ legs: [{ steps: JSON.parse(JSON.stringify(fx[k])) }], distance: 0, duration: 0 });
  let n = 0;
  for (const k of Object.keys(fx)) {
    const r = R(k);
    for (const st of r.steps) {
      const kind = N.navManeuverKind(st);
      if (['depart', 'arrive', 'straight'].includes(kind) || /^exit /.test(st.maneuver.type)) { eq(A.arrowShape(r, st, { zoom: 17 }), null, k + ': ' + st.maneuver.type + ' — bez bultas'); continue; }
      for (const zoom of [15.8, 16.4, 17, 17.6, 18.5]) for (const v of [3, 14, 28]) for (const pitch of [0, 55]) {
        const sh = A.arrowShape(r, st, { zoom, speedMs: v, pitch });
        ok(sh && sh.ring.length > 20, k + ' ' + st.maneuver.type + ' z' + zoom + ' — ir bulta');
        if (!sh) continue;
        n++;
        const P = A.arrowProj(sh.ring[0][0], sh.ring[0][1]);
        ok(!A.arrowSelfIntersects(sh.ring.map(P.to)), k + ' ' + st.maneuver.type + ' z' + zoom + ' — nekrusto pati sevi');
        // nosedz maršrutu: kāts platāks par maršruta apmali (tajā pašā tālummaiņā); šaurāks tikai, ja pilnā platumā krustotu sevi
        ok(sh.shaftW / A.arrowMpp(r.coords[st._start][1], zoom) >= A.routeCasingPx(zoom) * 0.55, k + ' ' + st.maneuver.type + ' z' + zoom + ' — platums ' + (sh.shaftW / A.arrowMpp(r.coords[st._start][1], zoom)).toFixed(1) + ' px');
        ok(sh.a0 < sh.at && sh.a1 > sh.at, 'posms ap manevru');
        // Nekad nepazūd ceļš bez bultas: katrs nosegtais (nezīmētais) maršruta punkts ir bultas iekšpusē ar rezervi
        const ringM = sh.ring.map(P.to), half = A.routeCasingPx(Math.round(zoom * 2) / 2) * A.arrowMpp(sh.ring[0][1], Math.round(zoom * 2) / 2) / 2;
        let miss = 0, cov = 0;
        if (sh.stylized) {   // stilizēts U-pusloks: līnija pēc bultas sākas zem bultas gala (join), nav spraugas
          const rest = A.routeRestMinusSpan(r, sh.a0 - 30, sh);
          ok(A.arrowInside(P.to(rest[rest.length - 1][0]), ringM), k + ' z' + zoom + ' — U-puslokam līnija turpinās no bultas gala'); continue;
        }
        // Asā stūrī izgrieztā spraudziņa drīkst būt ārpus bultas, bet tikai tās tuvumā (≤ 4 kāti + 4 m) — bulta rāda pagriezienu
        const edge = m => Math.min(...ringM.slice(1).map((b, i) => { const a = ringM[i], dx = b[0] - a[0], dy = b[1] - a[1], t = Math.max(0, Math.min(1, ((m[0] - a[0]) * dx + (m[1] - a[1]) * dy) / (dx * dx + dy * dy || 1e-12))); return Math.hypot(m[0] - a[0] - t * dx, m[1] - a[1] - t * dy); }));
        for (const [c0, c1] of sh.cover) for (let d = c0; d <= c1; d += 1) { const q = N.routePointAt(r, d), m = P.to([q.lng, q.lat]); cov++; if (!A.arrowInside(m, ringM) && (N.navManeuverKind(st) === 'uturn' || edge(m) > 4 * sh.shaftW + 4)) miss++; }
        ok(miss === 0, k + ' ' + st.maneuver.type + ' z' + zoom + ' — nosegtais posms ir zem bultas (' + miss + '/' + cov + ')');
        if (kind !== 'uturn') ok(cov >= (sh.a1 - sh.a0) * 0.6, k + ' ' + st.maneuver.type + ' z' + zoom + ' — bulta nosedz lielāko daļu posma (' + cov + ' no ' + Math.round(sh.a1 - sh.a0) + ' m)');
      }
    }
  }
  ok(n >= 150, 'pārbaudītas ' + n + ' bultas');
  // Platums (īpašnieka pārbaude 24.12.: „par lielu, jābūt kā Waze”): kāts = maršruta platums (apmale), gals proporcionāls
  const r = R('imanta'), st = r.steps.find(x => x.maneuver.type === 'turn' && x.maneuver.modifier === 'right');
  const sh = A.arrowShape(r, st, { zoom: 17, speedMs: 10 }), mpp = A.arrowMpp(r.coords[st._start][1], 17);
  ok(Math.abs(sh.shaftW / mpp - A.routeCasingPx(17)) < 0.01, 'kāts = maršruta platums (' + (sh.shaftW / mpp).toFixed(1) + ' px)');
  ok(sh.headW <= sh.shaftW * 1.85 * 1.1 + 1e-9 && sh.headW >= sh.shaftW * 1.6 - 1e-9 && sh.headL <= sh.shaftW * 1.4 * 1.1 + 1e-9, 'gals proporcionāls (platums ≤ 2×, garums ≤ 1,5× kāta)');
  for (const z of [15, 16, 17, 18, 18.5]) { const q = A.arrowShape(r, st, { zoom: z, speedMs: 10, pitch: 55 }); ok(q && q.shaftW / A.arrowMpp(r.coords[st._start][1], z) <= A.routeCasingPx(z) + 0.01 && q.headW / q.shaftW <= 2.04, 'z' + z + ' — ne platāka par ceļu, gals ≤ 2×'); }
  // Divi manevri 166 m attālumā: pirmā bulta beidzas pirms otrā manevra
  const left = r.steps.find(x => x.maneuver.modifier === 'left'), s1 = A.arrowShape(r, left, { zoom: 17 });
  ok(s1.a1 <= r.cum[st._start] - 6, 'kreisā bulta nebeidzas aiz nākamā (labā) manevra');
  ok(A.arrowShape(r, st, { zoom: 17 }).a0 >= r.cum[left._start] + 4, 'labā bulta nesākas pirms iepriekšējā manevra');
  // Divi manevri < 40 m: 26.12.2026 īpašnieks — skaidra bulta pirmajam (agrāk viena bulta caur abiem izskatījās kā „S”), otrais — „Pēc tam"
  const close = { coords: [[24, 56.95], [24, 56.9509], [24.0006, 56.9509], [24.0006, 56.9512], [24.0006, 56.952]], steps: [] };
  close.cum = [0]; for (let i = 1; i < close.coords.length; i++) close.cum.push(close.cum[i - 1] + N.metersBetween(close.coords[i - 1][1], close.coords[i - 1][0], close.coords[i][1], close.coords[i][0]));
  close.steps = [{ maneuver: { type: 'depart' }, _start: 0 }, { maneuver: { type: 'turn', modifier: 'right' }, _start: 1 }, { maneuver: { type: 'turn', modifier: 'left' }, _start: 2 }, { maneuver: { type: 'arrive' }, _start: 4 }];
  const sc = A.arrowShape(close, close.steps[1], { zoom: 17 });
  ok(sc && sc.a1 <= close.cum[2] - 5 && sc.a1 >= close.cum[1] + 12, 'pagriezieni ' + Math.round(close.cum[2] - close.cum[1]) + ' m attālumā — bulta tikai pirmajam, beidzas pirms otrā');
  const sc2 = A.arrowShape(close, close.steps[2], { zoom: 17 });
  ok(sc2 && sc2.a0 >= close.cum[1] + 4 && sc2.a1 > close.cum[2] + 12, 'otrajam pagriezienam — sava bulta (pēc pirmā)');
  // Pārbaude ar dažādiem attālumiem (12…60 m): pirmā bulta nekad nepārsniedz otro manevru, nav paškrustošanās (S)
  for (const dLat of [0.00002, 0.00005, 0.00008, 0.0001, 0.0002, 0.0003, 0.0005]) {
    const c = { coords: [[24, 56.95], [24, 56.9509], [24 - dLat * 1.8, 56.9509], [24 - dLat * 1.8, 56.9512], [24 - dLat * 1.8, 56.952]], steps: [] };
    c.cum = [0]; for (let i = 1; i < c.coords.length; i++) c.cum.push(c.cum[i - 1] + N.metersBetween(c.coords[i - 1][1], c.coords[i - 1][0], c.coords[i][1], c.coords[i][0]));
    c.steps = [{ maneuver: { type: 'depart' }, _start: 0 }, { maneuver: { type: 'turn', modifier: 'left' }, _start: 1 }, { maneuver: { type: 'turn', modifier: 'right' }, _start: 2 }, { maneuver: { type: 'arrive' }, _start: 4 }];
    const q = A.arrowShape(c, c.steps[1], { zoom: 17 });
    const gap = c.cum[2] - c.cum[1], sp = A.arrowSpan(c, c.steps[1], { zoom: 17, headL: 4 });
    ok(q && q.ring && q.ring.length > 6 && q.a1 >= c.cum[1] + 6, Math.round(gap) + ' m starp pagriezieniem — bulta ir, gals aiz pirmā pagrieziena');
    if (gap >= 12) ok(q.a1 <= c.cum[2] - 2.5, Math.round(gap) + ' m — pirmā bulta beidzas pirms otrā');
    else ok(q.a1 > c.cum[2] + 10 && sp.doneAt > c.cum[2], Math.round(gap) + ' m (ļoti tuvi) — viena bulta caur abiem, nav „strupuļa”');
  }
  // Aplis — līdz izbrauktuvei + 15 m
  const ro = R('rotary'), rs = ro.steps.find(x => x.maneuver.type === 'rotary'), ex = ro.steps.find(x => x.maneuver.type === 'exit rotary');
  ok(Math.abs(A.arrowShape(ro, rs, { zoom: 17 }).a1 - (ro.cum[ex._start] + 15)) < 0.5, 'aplī — līdz izbrauktuvei + 15 m');
  // U-pagrieziens — aptver visu cilpu (līdz vietai, kur virziens apgriezies)
  for (const k of ['uturn', 'uturn2']) {
    const ru = R(k), su = ru.steps.find(x => x.maneuver.modifier === 'uturn'), u = A.arrowShape(ru, su, { zoom: 17, speedMs: 8 });
    ok(u && u.uturn && u.a1 - u.at > 25, k + ': pusloks, aptver cilpu (' + Math.round(u.a1 - u.at) + ' m)');
  }
  // Aplis ar 4. izbrauktuvi (apgriešanās aplī ~180°) — seko aplim, nevis stilizētam U-puslokam
  const ring = [], cx = 24.2, cy = 56.93, kx = 111320 * Math.cos(cy * Math.PI / 180), ky = 110540, R0 = 18;
  ring.push([cx, cy - 80 / ky], [cx, cy - R0 / ky]);
  for (let a = -90; a <= 180; a += 15) ring.push([cx + Math.cos(a * Math.PI / 180) * R0 / kx * -1, cy + Math.sin(a * Math.PI / 180) * R0 / ky]);
  ring.push([cx + R0 / kx, cy - 80 / ky]);
  const rr = { coords: ring, steps: [] }; rr.cum = [0]; for (let i = 1; i < ring.length; i++) rr.cum.push(rr.cum[i - 1] + N.metersBetween(ring[i - 1][1], ring[i - 1][0], ring[i][1], ring[i][0]));
  rr.steps = [{ maneuver: { type: 'depart' }, _start: 0 }, { maneuver: { type: 'roundabout', modifier: 'straight', exit: 4 }, _start: 1 }, { maneuver: { type: 'exit roundabout', modifier: 'straight' }, _start: ring.length - 2 }, { maneuver: { type: 'arrive' }, _start: ring.length - 1 }];
  const r4 = A.arrowShape(rr, rr.steps[1], { zoom: 17 });
  ok(r4 && !r4.uturn, 'aplis ar 4. izbrauktuvi — nav U-pagrieziena pusloks');
  // Bultu rāda līdz tās galam (aplī — līdz izbrauktuvei), arī ja nav-guide jau pārslēdzies uz nākamo manevru
  const cur = { shape: { a0: 100, a1: 200 }, step: rs, route: ro };
  eq(A.arrowKeep(cur, null, ro, 150).step, rs, 'garām manevram, bet pirms bultas gala — tā pati bulta');
  eq(A.arrowKeep(cur, null, ro, 199), null, 'aiz gala — nav'); eq(A.arrowKeep(cur, { step: ex }, ro, 150).step, rs, 'nākamais manevrs gaida');
  eq(A.arrowKeep(cur, null, R('ramp'), 150), null, 'cits maršruts (pārrēķins) — vecā nepaliek');
  // Gals pēc īsa taisna posma — saīsināts (trijstūris nenogriež stūri)
  ok(A.arrowStraightTail([[0, 0], [0, 10], [5, 10]]) < 5.5 && A.arrowStraightTail([[0, 0], [0, 10], [30, 10]]) > 29, 'taisnā daļa beigās');
  // Stūris noapaļots: ass ap 90° stūri — neviena virsotne tuvāk stūrim par 1 m (nav „Z” / asa leņķa)
  const ax = A.arrowFillet([[0, -30], [0, 0], [30, 0]], 7);
  ok(ax.every(p => Math.hypot(p[0], p[1]) > 1.5) && ax.length > 8, 'stūris noapaļots ar loku');
});
test('1. posms (2. pārskats): asi pagriezieni un matadatas — bulta ir un nekas neizspraucas; tuvs nākamais pagrieziens; U-pusloks savienots ar līniju', () => {
  const A = require('../nav-arrow.js'), N = require('../nav.js');
  const md = (la1, lo1, la2, lo2) => Math.hypot((lo2 - lo1) * 111320 * Math.cos(la1 * Math.PI / 180), (la2 - la1) * 110540);
  const kx = 111320 * Math.cos(56.95 * Math.PI / 180), ky = 110540;
  const mk = (P, mods) => {
    const coords = P.map(([x, y]) => [24 + x / kx, 56.95 + y / ky]), r = { coords, cum: [0] };
    for (let i = 1; i < coords.length; i++) r.cum.push(r.cum[i - 1] + md(coords[i - 1][1], coords[i - 1][0], coords[i][1], coords[i][0]));
    r.steps = [{ maneuver: { type: 'depart' }, _start: 0 }, ...mods.map((m, i) => ({ maneuver: { type: 'turn', modifier: m }, _start: i + 1 })), { maneuver: { type: 'arrive' }, _start: P.length - 1 }];
    return r;
  };
  // Asi pagriezieni: katrs maršruta punkts bultas posmā ir vai nu bultas iekšpusē, vai izgriezts (cover); stilizētam — līnija sākas zem bultas
  for (const ang of [90, 120, 135, 150, 160, 170]) {
    const a = ang * Math.PI / 180, r = mk([[0, -150], [0, 0], [150 * Math.sin(a), 150 * Math.cos(a)]], [ang > 120 ? 'sharp right' : 'right']);
    for (const zoom of [14.5, 15.8, 17, 18.5]) for (const pitch of [0, 55]) {
      const sh = A.arrowShape(r, r.steps[1], { zoom, speedMs: 10, pitch }), tag = ang + '° z' + zoom + ' p' + pitch;
      ok(!!sh, tag + ' — ir bulta');
      if (!sh) continue;
      const P = A.arrowProj(sh.ring[0][0], sh.ring[0][1]), ring = sh.ring.map(P.to);
      ok(!A.arrowSelfIntersects(ring), tag + ' — nekrusto sevi');
      let out = 0;
      for (let d = sh.a0 + 0.5; d <= sh.a1 - 1; d += 0.5) {   // bez pašiem galiem (astes / smailes punkts ir uz malas)
        if (sh.cover.some(([c0, c1]) => d >= c0 - 0.5 && d <= c1 + 0.5)) continue;
        const q = N.routePointAt(r, d); if (!A.arrowInside(P.to([q.lng, q.lat]), ring)) out++;
      }
      eq(out, 0, tag + ' — maršruts neizspraucas no bultas stūra');
      if (sh.stylized) {
        const rest = A.routeRestMinusSpan(r, sh.a0 - 30, sh), after = rest[rest.length - 1];
        ok(A.arrowInside(P.to(after[0]), ring), tag + ' — matadatas pusloks: līnija turpinās no bultas gala');
      }
    }
  }
  // Fikstūru U-pagriezieni (stilizēts pusloks): līnija pēc bultas sākas bultas iekšpusē — nav spraugas
  const fx = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'nav', 'riga-maneuvers.json'), 'utf8')).routes;
  let styl = 0;
  for (const k of ['uturn', 'uturn2']) {
    const r = N.parseOsrmRoute({ legs: [{ steps: JSON.parse(JSON.stringify(fx[k])) }], distance: 0, duration: 0 });
    const st = r.steps.find(x => x.maneuver.modifier === 'uturn');
    for (const zoom of [15, 15.8, 16.5, 17, 18.5]) {
      const sh = A.arrowShape(r, st, { zoom, speedMs: 8, pitch: 55 });
      if (!sh || !sh.stylized) continue;
      styl++;
      const P = A.arrowProj(sh.ring[0][0], sh.ring[0][1]), ring = sh.ring.map(P.to), rest = A.routeRestMinusSpan(r, sh.a0 - 30, sh);
      ok(A.arrowInside(P.to(rest[rest.length - 1][0]), ring), k + ' z' + zoom + ' — U-pusloks: līnija sākas zem bultas gala');
      ok(A.arrowInside(P.to(rest[0][rest[0].length - 1]), ring), k + ' z' + zoom + ' — līnija pirms bultas beidzas zem tās astes');
    }
  }
  ok(styl >= 1, 'stilizētais pusloks pārbaudīts (' + styl + ')');
  // Tuvs nākamais pagrieziens (45 / 60 / 80 m): tiklīdz pirmais izbraukts, rāda nākamo — ne tikai ~9 m pirms tā
  for (const gap of [45, 60, 80]) {
    const r = mk([[0, -200], [0, 0], [gap, 0], [gap, 200]], ['right', 'left']);
    for (const zoom of [15.8, 17]) {
      const sh = A.arrowShape(r, r.steps[1], { zoom, speedMs: 14 }), cur = { shape: sh, step: r.steps[1], route: r };
      const firstShown = [...Array(Math.ceil(gap))].map((_, i) => i).find(x => A.arrowKeep(cur, { step: r.steps[2] }, r, r.cum[1] + x).step === r.steps[2]);
      ok(firstShown != null && gap - firstShown >= gap - 6, gap + ' m z' + zoom + ' — nākamā bulta no ' + (gap - firstShown) + ' m pirms pagrieziena');
      eq(A.arrowKeep(cur, { step: r.steps[2] }, r, r.cum[1] - 5).step, r.steps[1], gap + ' m — pirms pirmā pagrieziena paliek pirmā');
    }
  }
  // Aplī nākamais solis — izbraukšana (bultu nerāda): apļa bulta paliek līdz izbrauktuvei
  const ro = { a: 1 }, rs = { maneuver: { type: 'roundabout' } }, ex = { maneuver: { type: 'exit roundabout', modifier: 'right' } };
  eq(A.arrowKeep({ shape: { a0: 80, a1: 200, at: 100 }, step: rs, route: ro }, { step: ex }, ro, 150).step, rs, 'aplī — paliek līdz izbrauktuvei');
  // Pārrēķins: vecā bulta uzreiz prom; tālummaiņas robeža 13 — maršruts pārzīmēts uzreiz
  const app = czAppSrc(), na = fs.readFileSync(path.join(__dirname, '..', 'nav-arrow.js'), 'utf8');
  ok(app.includes("state.nav.arrowSpan = null;   // jauns maršruts — vecā bultas posma vairs nav\n  if (typeof czTurnArrowClear === 'function') czTurnArrowClear(map);"), 'resetNavProgress notīra bultu');
  const vm = require('vm'), ctx = { require, module: {}, console, drawn: 0 };
  vm.createContext(ctx); vm.runInContext(na.replace(/if \(typeof module !== 'undefined'\)[\s\S]*$/, ''), ctx);
  let data = 'x', z = 15; const h = {};
  const map = { getZoom: () => z, on: (e, f) => { h[e] = f; }, getSource: () => ({ setData: d => { data = d; } }) };
  ctx.state = { nav: { route: { r: 1 }, arrowSpan: { a0: 1 }, shown: 5 } }; ctx.drawRoute = () => { ctx.drawn++; };
  ctx.czTurnArrowClear(map); eq(data.features.length, 0, 'czTurnArrowClear — tukšs avots');
  ctx.czRouteZoomWatch(map); ctx.czRouteZoomWatch(map);
  z = 14; h.zoom(); eq(ctx.drawn, 0, 'robeža nav pārkāpta — nepārzīmē');
  z = 12.5; h.zoom(); eq(ctx.drawn, 1, 'zem 13 — pārzīmē uzreiz (līnija pilna)');
  z = 13.5; h.zoom(); eq(ctx.drawn, 2, 'virs 13 — pārzīmē uzreiz (izgriež zem bultas)');
  // Demo galā testa režīms paliek, līdz navigācija beigusies (īstais GPS nepārrēķina ceļu uz demo mērķi)
  const dd = fs.readFileSync(path.join(__dirname, '..', 'demo-drive.js'), 'utf8');
  ok(dd.includes('if (along >= total) v = 0;') && !dd.includes('if (along >= total) demoStop();'), 'demo galā — gaida „Beigt”');
});
test('1. posms (īpašnieka pārbaude): bulta „apēdas” līdz ar braucēju, izbraukta — maigi izgaist un vairs nerādās; nekādas astes aiz braucēja', () => {
  const A = require('../nav-arrow.js'), N = require('../nav.js');
  const fx = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'nav', 'riga-maneuvers.json'), 'utf8')).routes;
  const R = k => N.parseOsrmRoute({ legs: [{ steps: JSON.parse(JSON.stringify(fx[k])) }], distance: 0, duration: 0 });
  const r = R('imanta'), st = r.steps.find(x => x.maneuver.type === 'turn' && x.maneuver.modifier === 'left');
  const sh = A.arrowShape(r, st, { zoom: 17, speedMs: 10 }), P = A.arrowProj(sh.origin[0], sh.origin[1]);
  const area = ring => Math.abs(ring.map(P.to).reduce((a, p, i, q) => i ? a + (q[i - 1][0] * p[1] - p[0] * q[i - 1][1]) : 0, 0) / 2);
  eq(sh.doneAt, sh.at + 10, 'pagrieziens izbraukts 10 m aiz manevra punkta');
  eq(A.arrowTrim(sh, sh.a0 - 20), sh.ring, 'pirms bultas — vesela');
  let prev = area(sh.ring), tailOk = true;
  for (let d = sh.a0 + 2; d < sh.doneAt; d += 4) {
    const ring = A.arrowTrim(sh, d);
    ok(!!ring, 'bulta ir līdz manevra izbraukšanai (' + (d - sh.at).toFixed(0) + ' m)');
    if (!ring) continue;
    const a = area(ring); ok(a < prev, 'nobrauktā daļa nodzēšas (' + (d - sh.at).toFixed(0) + ' m)'); prev = a;
    const q = N.routePointAt(r, d), me = P.to([q.lng, q.lat]), ringM = ring.map(P.to);
    // neviens bultas punkts nav aiz braucēja (pa maršruta virzienu) tālāk par pusi kāta + 1 m
    const qb = N.routePointAt(r, d + 2), mb = P.to([qb.lng, qb.lat]), dx = mb[0] - me[0], dy = mb[1] - me[1], l = Math.hypot(dx, dy);
    if (d < sh.at - 8 && ringM.some(p => ((p[0] - me[0]) * dx + (p[1] - me[1]) * dy) / l < -(sh.shaftW / 2 + 1.5))) tailOk = false;
  }
  ok(tailOk, 'nekādas astes aiz braucēja');
  // Braucēja vieta ↔ apgrieztās bultas aste visā [a0, doneAt]: aste pie braucēja (ne aiz, ne priekšā), bulta nepazūd pirms izbraukšanas
  const mk = (ang, mod) => { const kx = 111320 * Math.cos(56.95 * Math.PI / 180), ky = 110540, a = ang * Math.PI / 180;
    const coords = [[0, -150], [0, 0], [150 * Math.sin(a), 150 * Math.cos(a)]].map(([x, y]) => [24 + x / kx, 56.95 + y / ky]), q = { coords, cum: [0] };
    for (let i = 1; i < 3; i++) q.cum.push(q.cum[i - 1] + Math.hypot((coords[i][0] - coords[i - 1][0]) * kx, (coords[i][1] - coords[i - 1][1]) * ky));
    q.steps = [{ maneuver: { type: 'depart' }, _start: 0 }, { maneuver: { type: 'turn', modifier: mod }, _start: 1 }, { maneuver: { type: 'arrive' }, _start: 2 }]; return q; };
  const cases = [['imanta', R('imanta'), st]];
  for (const a of [90, 135, 160]) { const q = mk(a, a > 120 ? 'sharp right' : 'right'); cases.push([a + '°', q, q.steps[1]]); }
  for (const k of ['hairpin165', 'uturn2', 'uturn']) { const q = R(k); cases.push([k, q, k === 'hairpin165' ? q.steps[1] : q.steps.find(x => x.maneuver.modifier === 'uturn')]); }
  const rot = R('rotary'); cases.push(['rotary', rot, rot.steps.find(x => ['rotary', 'roundabout'].includes(x.maneuver.type))]);
  for (const [k, q, s0] of cases) for (const zoom of [15, 16, 17, 18]) {
    const h = A.arrowShape(q, s0, { zoom, speedMs: 10, pitch: 55 }); if (!h) { ok(false, k + ' z' + zoom + ' — ir bulta'); continue; }
    // Aste — bultas ass punktā, kas tuvākais braucējam (± 2 m), līdz paliek tikai gals; bulta nepazūd līdz doneAt
    const Pq = A.arrowProj(h.origin[0], h.origin[1]);
    let worst = 0, lost = null;
    for (let d = h.a0 + 1; d <= h.doneAt; d += 1) {
      if (!A.arrowTrim(h, d)) { lost = d - h.at; break; }
      const tr = A.arrowTrimS(h, d); if (tr.s >= Math.min(tr.L - h.headL - 5.01, h.holdS != null ? h.holdS - 0.01 : Infinity) || tr.s <= 0.05) continue;   // gals / „U” paliek
      const me = N.routePointAt(q, d + 1), m = Pq.to([me.lng, me.lat]);
      let j = 0; while (j < tr.cum.length - 1 && tr.cum[j + 1] <= tr.s) j++;
      const tail = h.axis[j], near = Math.min(...h.axis.map(p => Math.hypot(p[0] - m[0], p[1] - m[1])));
      worst = Math.max(worst, Math.hypot(tail[0] - m[0], tail[1] - m[1]) - near);
    }
    eq(lost, null, k + ' z' + zoom + ' — bulta nepazūd pirms manevra izbraukšanas');
    ok(worst <= Math.max(3.5, h.shaftW * 0.3), k + ' z' + zoom + ' — aste braucēja tuvākajā bultas vietā (novirze ' + worst.toFixed(1) + ' m)');
  }
  // Spans: aplī — līdz izbrauktuvei, U-pagriezienā — līdz apgriešanās vietai
  const ro = R('rotary'), rst = ro.steps.find(x => ['rotary', 'roundabout'].includes(x.maneuver.type)), rsh = A.arrowShape(ro, rst, { zoom: 17 });
  const exitAt = ro.cum[ro.steps[ro.steps.indexOf(rst) + 1]._start];
  ok(Math.abs(rsh.doneAt - Math.min(exitAt + 5, rsh.a1)) < 0.01, 'aplis — izgaist pēc izbrauktuves');
  const ru = R('uturn'), ust = ru.steps.find(x => x.maneuver.modifier === 'uturn'), ush = A.arrowShape(ru, ust, { zoom: 17 });
  ok(ush.doneAt > ush.at + 5 && ush.doneAt < ush.a1, 'U-pagrieziens — izgaist, kad apgriezies');
  // Pārlūka loģika: stub karte — galvenais avots, izgaišana caur ghost, izbraukts manevrs vairs nerādās
  const vm = require('vm'), na = fs.readFileSync(path.join(__dirname, '..', 'nav-arrow.js'), 'utf8');
  const raf = []; const ctx = { require: m => require(m.startsWith('./') ? path.join(__dirname, '..', m) : m), module: {}, console, performance: { now: () => ctx.t }, t: 0, requestAnimationFrame: f => { raf.push(f); return raf.length; }, cancelAnimationFrame: () => {} };
  vm.createContext(ctx); vm.runInContext(na.slice(0, na.lastIndexOf("if (typeof module !== 'undefined')")), ctx);
  const data = {}, paint = {};
  const map = { getSource: id => ({ setData: d => { data[id] = d; } }), getLayer: () => true, setPaintProperty: (l, k, v) => { paint[l + ':' + k] = v; }, getZoom: () => 17, on: () => {} };
  ctx.state = { nav: {} };
  const geo = { step: st }, o = a => ({ zoom: 17, speedMs: 10, along: a });
  ok(ctx.czTurnArrowSet(map, geo, r, o(sh.a0 - 10)) && data['turn-arrow'].geometry, 'tuvojoties — bulta kartē');
  const n0 = data['turn-arrow'].geometry.coordinates[0].length;
  ctx.czTurnArrowSet(map, geo, r, o(sh.at - 5));
  ok(data['turn-arrow'].geometry && data['turn-arrow'].geometry.coordinates[0] !== undefined, 'pagriezienā — apgriezta bulta');
  const before = JSON.stringify(data['turn-arrow']);
  ctx.czTurnArrowSet(map, geo, r, o(sh.at - 4.8));
  eq(JSON.stringify(data['turn-arrow']), before, '< 0,4 m — nepārzīmē (veiktspēja)');
  eq(ctx.czTurnArrowSet(map, geo, r, o(sh.doneAt + 3)), null, 'izbraukts — nav');
  eq(data['turn-arrow'].features.length, 0, 'galvenais avots tukšs');
  ok(data['turn-arrow-ghost'] && data['turn-arrow-ghost'].geometry, 'izgaistošā bulta — ghost avotā');
  ctx.t = 200; raf.shift()(); ok(paint['turn-arrow-ghost-fill:fill-extrusion-opacity'] > 0 && paint['turn-arrow-ghost-fill:fill-extrusion-opacity'] < 1, 'pusceļā — daļēji caurspīdīga');
  ctx.t = 450; raf.shift()(); eq(data['turn-arrow-ghost'].features.length, 0, 'pēc 0,4 s — prom'); eq(paint['turn-arrow-ghost-fill:fill-extrusion-opacity'], 1, 'necaurspīdība atjaunota nākamajai');
  eq(ctx.czTurnArrowSet(map, geo, r, o(sh.doneAt + 4)), null, 'nav-guide vēl norāda uz to pašu manevru — vairs nerāda');
  ok(n0 > 20, 'daudzstūris');
  // Matadata (165°) — vienkāršs „U”: abi zari paralēli (atpakaļceļš taisni pretī), nevis „R” (atpakaļceļš slīpi uz izbraukšanu)
  const rh = R('hairpin165'), hp = A.arrowShape(rh, rh.steps[1], { zoom: 17, speedMs: 8, pitch: 55 });
  ok(hp && hp.stylized, 'matadata — pusloks');
  if (hp) {
    const ax = hp.axis, dir = (a, b) => Math.atan2(b[1] - a[1], b[0] - a[0]), d0 = dir(ax[0], ax[3]), d1 = dir(ax[ax.length - 4], ax[ax.length - 1]);
    let df = Math.abs(d1 - d0); if (df > Math.PI) df = 2 * Math.PI - df;
    ok(Math.abs(df - Math.PI) < 0.1, 'matadata — „U” (zari paralēli, ' + (df * 180 / Math.PI).toFixed(0) + '°)');
  }
});
test('1. posms: maršruta līnija zem bultas netiek zīmēta (nekas neizspraucas); nobrauktā daļa netiek zīmēta (25.12); platumi vienoti', () => {
  const A = require('../nav-arrow.js'), N = Object.assign({ metersBetween: (la1, lo1, la2, lo2) => Math.hypot((lo2 - lo1) * 111320 * Math.cos(la1 * Math.PI / 180), (la2 - la1) * 110540) }, require('../nav.js'));
  const fx = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'nav', 'riga-maneuvers.json'), 'utf8')).routes;
  const r = N.parseOsrmRoute({ legs: [{ steps: JSON.parse(JSON.stringify(fx.imanta)) }], distance: 0, duration: 0 });
  const total = r.cum[r.cum.length - 1], span = { a0: 200, a1: 288, cover: [[201, 287]] };
  const parts = A.routeRestMinusSpan(r, 150, span);
  eq(parts.length, 2, 'divas daļas: līdz bultai un pēc tās');
  const len = l => l.reduce((s, p, i) => i ? s + N.metersBetween(l[i - 1][1], l[i - 1][0], p[1], p[0]) : 0, 0);
  ok(Math.abs(len(parts[0]) - 51.5) < 1 && Math.abs(len(parts[1]) - (total - 286.5)) < 1, 'izgriezts tieši nosegtais posms zem bultas');
  eq(A.routeRestMinusSpan(r, 150, { cover: [[201, 220], [230, 287]] }).length, 3, 'vairāki nosegti posmi — līnija starp tiem paliek');
  eq(A.routeRestMinusSpan(r, 250, span).length, 1, 'bultā iebraucis — tikai daļa pēc bultas');
  // 25.12: maršruta līnija sākas tieši pie braucēja (nobrauktā daļa netiek zīmēta)
  const rest = A.routeRestMinusSpan(r, 100, span), p100 = N.routePointAt(r, 100);
  ok(Math.abs(rest[0][0][0] - p100.lng) < 1e-6 && Math.abs(rest[0][0][1] - p100.lat) < 1e-6, 'līnija sākas pie braucēja (nekā aiz tā)');
  const inArrow = A.routeRestMinusSpan(r, 250, span), p287 = N.routePointAt(r, 286.5);
  ok(inArrow.length === 1 && Math.abs(inArrow[0][0][0] - p287.lng) < 1e-5, 'bultā — līnija sākas aiz bultas (bulta pati sākas pie braucēja)');
  eq(A.routeRestMinusSpan(r, 0, null)[0].length, r.coords.length, 'bez bultas — viss maršruts');
  const app = czAppSrc();
  ok(app.includes("span ? { type: 'MultiLineString', coordinates: routeRestMinusSpan(route, along, span) }") && app.includes('state.nav.arrowSpan = span;'), 'drawRoute izgriež posmu zem bultas');
  ok(app.includes("const span = route && map.getZoom() >= 13 && state.nav.arrowSpan;") && app.includes('if (changed && state.nav.route && state.nav.active) drawRoute(state.nav.route, state.nav.shown);'), 'izgriež tikai, kad bulta redzama (≥ 13); bultai pazūdot — līnija uzreiz pilna');
  ok(app.includes("id: 'route-casing', type: 'line', source: 'route', layout: L, paint: { 'line-color': c.casing, 'line-width': W(...RW.casing) }") && !app.includes("id: 'route-halo'"), 'maršruta apmale (smalka, bez gaišās ārmalas)');
  eq(JSON.stringify(A.ROUTE_CASING_STOPS.map(x => x[1])), JSON.stringify(A.CZ_ROUTE_WIDTHS.casing), 'bultas platums rēķināts no tās pašas apmales');
  ok(A.CZ_ROUTE_WIDTHS.casing.every((w, i) => w - A.CZ_ROUTE_WIDTHS.line[i] <= 4), 'apmale smalka — ≤ 2 px katrā pusē ap līniju');
  ok(app.indexOf("id: 'route-casing'") < app.indexOf("id: 'route-line'"), 'secība: nobrauktā, apmale, līnija');
  ok(app.indexOf("czTurnArrowLayers(map, EMPTY_FC)") > app.indexOf("id: 'route-line'"), 'bulta virs maršruta līnijas');
  const cd = A.czRouteColors();
  ok(cd.done === '#4a5363' && cd.line !== cd.done, 'nobrauktā — pelēka (nakts)');
});
test('1. posms: braucēja bultiņa — gluda pagriešanās pa īsāko ceļu, kustība līdz nākamajam punktam, precizitātes aplis, 3D izmērs', () => {
  const M = require('../me-puck.js');
  eq(M.puckAngleTo(350, 10), 370, '350° → 10°: +20°, nevis −340°'); eq(M.puckAngleTo(10, 350), -10); eq(Math.abs(M.puckAngleTo(90, 270) - 90), 180, 'pretējs virziens — pusapgrieziens');
  eq(M.puckTweenMs(0, 5000), 900, 'pirmais punkts — 0,9 s'); eq(M.puckTweenMs(1000, 2000), 1050, '1 s intervāls → 1,05 s (bez pauzes)');
  eq(M.puckTweenMs(1000, 1100), 300); eq(M.puckTweenMs(1000, 9000), 1500, 'robežās 0,3…1,5 s');
  ok(M.puckPitchK(0) === 1 && Math.abs(M.puckPitchK(55) - 1.3) < 1e-9, '3D slīpumā ×1,3');
  const c = M.puckCircle(24.1, 56.95, 30)[0], md = (la1, lo1, la2, lo2) => Math.hypot((lo2 - lo1) * 111320 * Math.cos(la1 * Math.PI / 180), (la2 - la1) * 110540);
  ok(c.length === 49 && c.every(p => Math.abs(md(56.95, 24.1, p[1], p[0]) - 30) < 0.5), 'aplis 30 m rādiusā');
  ok(!M.puckAccShow(22, false) && !M.puckAccShow(34, false) && M.puckAccShow(36, false) && M.puckAccShow(26, true) && !M.puckAccShow(24, true) && !M.puckAccShow(200, true), 'aplis tikai tiešām sliktā precizitātē (parādās > 35 m, pazūd < 25 m), > 150 m — nē');
  const mp = fs.readFileSync(path.join(__dirname, '..', 'me-puck.js'), 'utf8');
  ok(mp.includes("'fill-opacity': 0.06") && mp.includes("'line-opacity': 0.25, 'line-width': 1"), 'aplis maigs (caurspīdīgs, plāna mala)');
  const app = czAppSrc();
  ok(app.includes('czPuckRotate(meMarker, state.heading)') && app.includes('czPuckAccuracy(map, lng, lat, accuracy);') && app.includes('czPuckPitch(map, el);'), 'lietotnē pieslēgts');
  const ng = fs.readFileSync(path.join(__dirname, '..', 'nav-guide.js'), 'utf8');
  ok(ng.includes('czPuckRotationNow(navG.bearing)') && ng.includes('czPuckStop(); czPuckAccFollow(p.lng, p.lat);'), 'navigācijā — bez lēciena, bez „vilkšanas” atpakaļ, aplis seko bultai');
  ok(fs.readFileSync(path.join(__dirname, '..', 'style-gl.css'), 'utf8').includes('transform: rotate(var(--me-rot, 0deg)) scaleY(var(--me-pitch-k, 1)) rotate(calc(-1 * var(--me-rot, 0deg)));'), 'CSS: pagarina ekrāna vertikālē');
});
test('1. posms: demo brauciens — tikai preview / izstrādātājam; palēnina pirms manevra; aplī un U-pagriezienā lēnāk', () => {
  const D = require('../demo-drive.js');
  ok(Math.abs(D.demoSpeedTarget(1000, 'right', 'Jūrmalas gatve') - 50 / 3.6) < 1e-9, 'pilsētā 50 km/h');
  ok(Math.abs(D.demoSpeedTarget(1000, 'left', 'Krasta iela') - 70 / 3.6) < 1e-9, 'Krasta ielā 70 km/h');
  ok(Math.abs(D.demoSpeedTarget(10, 'right', 'x') - 20 / 3.6) < 1e-9 && Math.abs(D.demoSpeedTarget(10, 'roundabout', 'x') - 25 / 3.6) < 1e-9 && D.demoSpeedTarget(10, 'uturn', 'x') < 20 / 3.6, 'pie manevra lēni');
  ok(D.demoSpeedTarget(90, 'right', 'x') > D.demoSpeedTarget(30, 'right', 'x'), 'palēnina pakāpeniski');
  eq(D.DEMO_POINTS.length, 3, 'Imanta → centrs → Pļavnieki');
  const src = fs.readFileSync(path.join(__dirname, '..', 'demo-drive.js'), 'utf8');
  ok(src.includes("function demoAllowed() { return (typeof czIsPreview === 'function' && czIsPreview()) || (typeof CZ_DEV !== 'undefined' && CZ_DEV); }") && src.includes('if (!demoAllowed()) return;'), 'īstajā lietotnē nerādās');
  ok(src.includes('state.testMode = true;') && src.includes('state.testMode = czDemo.prevTest;') && src.includes("|| !state.testMode) return demoStop();"), 'īstais GPS demo laikā netiek ņemts vērā; pēc demo — kā bija');
});
test('29.11.2026: meklējot spidometrs un sānu pogas paslēpti; maršruta kartīti var saraut (rokturis)', () => {
  const css = fs.readFileSync(path.join(__dirname, '..', 'style-gl.css'), 'utf8'), html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  ok(css.includes('html:has(#results:not([hidden])) #limitBadge') && css.includes('html:has(#results:not([hidden])) .fab-stack'), 'meklēšanas saraksts — bez spidometra / pogām');
  ok(css.includes('html.previewing #limitBadge'), 'maršruta priekšskatījumā spidometra nav');
  ok(/id="routeCard"[\s\S]{0,300}id="routeGrip"/.test(html), 'rokturis kartītes augšā');
  ok(css.includes('.route-card.collapsed :is(') && css.includes('#routeAlts'), 'saruktā kartītē alternatīvu saraksts paslēpts (maršruti redzami kartē)');
  const app = fs.readFileSync(path.join(__dirname, '..', 'app-gl.js'), 'utf8');
  ok(app.includes('setRouteCardCollapsed(false);                  // jauns galamērķis'), 'jauns galamērķis — kartīte pilna');
});
test('29.11.2026: „Kur stāvēt pie galamērķa?” — paneli var saraut (rokturis), karte parāda iekrāsotās ielas', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8'), css = fs.readFileSync(path.join(__dirname, '..', 'style-gl.css'), 'utf8');
  const pk = fs.readFileSync(path.join(__dirname, '..', 'park-gl.js'), 'utf8');
  ok(/id="parkSheet"[\s\S]{0,300}id="parkGrip"/.test(html), 'rokturis paneļa augšā');
  ok(css.includes('.park-sheet.collapsed #parkBody { display: none; }'), 'saraukts — tikai virsraksts');
  ok(pk.includes("$('parkSheet').classList.remove('collapsed');   // katru reizi atveras pilns"), 'atverot (arī pieskaroties ielai) — pilns');
  ok(/function parkFrameMap\(collapsed\)[\s\S]*fitBounds/.test(pk), 'saraukts — karte parāda visu pārbaudīto apkārtni');
});
test('A08: LF rindu beigas, GitHub Actions (Linux + Windows, datubāze, karte)', () => {
  const ga = fs.readFileSync(path.join(__dirname, '..', '.gitattributes'), 'utf8');
  ok(/^\* text=auto eol=lf$/m.test(ga) && /^\*\.png binary$/m.test(ga), '.gitattributes: LF, attēli bināri');
  // CRLF fails dod tieši to pašu saturu (Windows ar core.autocrlf)
  const tmp = path.join(require('os').tmpdir(), 'cz-crlf-' + process.pid + '.txt');
  readRaw.call(fs, __filename);                     // oriģinālā funkcija joprojām pieejama
  require('fs').writeFileSync(tmp, 'a\r\nb\r\n');
  eq(fs.readFileSync(tmp, 'utf8'), 'a\nb\n', 'CRLF → LF'); require('fs').unlinkSync(tmp);
  const wf = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'tests.yml'), 'utf8');
  ok(/pull_request:/.test(wf) && /branches: \[main\]/.test(wf), 'katrai izmaiņai main un pull request');
  ok(/os: \[ubuntu-24\.04, windows-latest\]/.test(wf) && /- run: node tests\/run\.js/.test(wf), 'JS testi Linux un Windows');
  ok(/image: postgres:16/.test(wf) && /- run: bash tests\/run-sql\.sh/.test(wf), 'datubāzes testi');
  ok(/node tests\/map-smoke\.js \. /.test(wf) && /bash tools\/vendor\.sh --check/.test(wf), 'kartes tests ar lietotnes MapLibre (vendor/, A10)');
  ok(/permissions:\s*\n\s*contents: read/.test(wf) && !/secrets\./.test(wf), 'tikai lasīšanas tiesības, bez slepenajām atslēgām');
});
test('A08: datubāzes testos ir VISI supabase/*.sql faili un visi SQL scenāriji', () => {
  const sh = fs.readFileSync(path.join(__dirname, 'run-sql.sh'), 'utf8');
  const steps = (sh.match(/STEPS=\(([\s\S]*?)\n\)/) || [])[1] || '';
  const listed = new Set([...steps.matchAll(/\bs:([\w.-]+\.sql)/g)].map(m => m[1]));
  // A09: migrācijas — visi supabase/*.sql, izņemot ģenerēto pārbaudi status.sql
  for (const f of fs.readdirSync(path.join(__dirname, '..', 'supabase')).filter(f => f.endsWith('.sql') && f !== 'status.sql')) ok(listed.has(f), 'run-sql.sh: trūkst supabase/' + f);
  const tests = new Set([...steps.matchAll(/\bt:([\w.-]+\.sql)/g)].map(m => m[1]));
  for (const f of fs.readdirSync(__dirname).filter(f => /-test\.sql$/.test(f))) ok(tests.has(f), 'run-sql.sh: netiek palaists tests/' + f);
  ok(/\bp:rides-accept-parallel\.sh\b/.test(steps), 'paralēlais tests');
  for (const f of ['rides-13-guard.sql', 'rides-14-accept.sql', 'rides-15-trip.sql', 'rides-16-checkout.sql'])
    eq((steps.match(new RegExp('s:' + f.replace(/[.-]/g, '\\$&'), 'g')) || []).length, 2, f + ' palaists divreiz (atkārtojams)');
  ok(steps.indexOf('s:rides-16-checkout.sql') < steps.indexOf('t:rides-guard-test.sql'), 'drošības scenāriji pēc labojumiem');
  ok(/\[ "\$fail" -eq 0 \]\s*$/.test(sh), 'kods 1, ja kaut kas neizdevās');
  ok(fs.existsSync(path.join(__dirname, 'sql', 'supabase-stub.sql')), 'Supabase aizstājējs testiem');
});

// ---------- A09 (audits 08.11.2026): sakārtotas migrācijas, pārbaude, aizsardzība, jauns README ----------
{
  const SUP = path.join(__dirname, '..', 'supabase');
  const order = fs.readFileSync(path.join(SUP, 'ORDER.txt'), 'utf8').split('\n').filter(l => l.trim() && !l.trim().startsWith('#'))
    .map(l => { const [n, f] = l.trim().split(/\s+/); return { n: +n, f }; });
  test('A09: ORDER.txt — visi migrāciju faili, pēc kārtas, bez dublikātiem', () => {
    order.forEach((x, i) => eq(x.n, i + 1, 'numuri pēc kārtas: ' + x.f));
    const files = fs.readdirSync(SUP).filter(f => f.endsWith('.sql') && f !== 'status.sql').sort();
    eq(order.map(x => x.f).slice().sort().join(','), files.join(','), 'ORDER.txt = visi supabase/*.sql (izņemot status.sql)');
    eq(new Set(order.map(x => x.f)).size, order.length, 'bez dublikātiem');
    eq((order.find(x => x.f === 'rides-17-migrations.sql') || {}).n, 26, 'migrāciju uzskaite — Nr. 26');
    for (const x of order.filter(x => x.n > 26)) {   // A11+: katra jaunā migrācija pati pierakstās cz_migrations
      const t = fs.readFileSync(path.join(SUP, x.f), 'utf8');
      ok(t.includes(`select public.cz_migration_begin(${x.n}, '${x.f}');`) && t.includes(`select public.cz_migration_done(${x.n}, '${x.f}');`), x.f + ': cz_migration_begin / done ar savu numuru');
    }
    // run-sql.sh 1. daļā shēmas faili tajā pašā secībā (izņemot coins-3: testu dēļ pēc kopbraucienu scenārijiem — neatkarīgi)
    const sh = fs.readFileSync(path.join(__dirname, 'run-sql.sh'), 'utf8');
    const steps = [...((sh.match(/STEPS=\(([\s\S]*?)\n\)/) || [])[1] || '').matchAll(/\bs:([\w.-]+\.sql)/g)].map(m => m[1]);
    const firstSeen = steps.filter((f, i) => steps.indexOf(f) === i && f !== 'coins-3-skins.sql');
    eq(firstSeen.join(','), order.map(x => x.f).filter(f => f !== 'coins-3-skins.sql').join(','), 'run-sql.sh secība = ORDER.txt');
    ok(/mapfile -t ORDER < <\(grep -vE '\^\[\[:space:\]\]\*\(#\|\$\)' supabase\/ORDER\.txt/.test(sh), '2. daļa būvē tieši pēc ORDER.txt');
  });
  test('A09: veco failu aizsardzība — tieši tiem, kuru atkārtošana maina datubāzi', () => {
    const guarded = ['rides-2-chat-trip.sql', 'rides-3-pay.sql', 'rides-7-account.sql', 'radars.sql', 'traffic.sql', 'traffic-2-helpers.sql',
      'reports.sql', 'rides-8-refund.sql', 'rides-9-ratings.sql', 'stats-f16.sql', 'coins-1.sql'];
    const SUPERSEDED = { 'rides-4-expire.sql': 64, 'rides-15-trip.sql': 64 };   // ride_expire / ride_refund_candidates — Nr. 65
    for (const { n, f } of order) {
      const s = fs.readFileSync(path.join(SUP, f), 'utf8');
      const g = s.match(/if exists \(select 1 from public\.cz_migrations where seq > (\d+)\)/);
      if (guarded.includes(f)) {
        ok(g && +g[1] === n, f + ': aizsardzība ar savu numuru ' + n);
        ok(s.indexOf("if to_regclass('public.cz_migrations') is not null then") < s.indexOf('if exists (select 1 from public.cz_migrations'), f + ': ārējais if (tabulas var vēl nebūt)');
        const firstStmt = s.split('\n').findIndex(l => l.trim() && !l.startsWith('--'));
        ok(s.split('\n')[firstStmt] === 'do $$ begin', f + ': aizsardzība ir pirmā darbība failā');
        ok(s.includes(`raise exception '${f} (Nr. ${n}) ir vecs migrācijas fails`), f + ': skaidrs teksts');
      } else if (SUPERSEDED[f]) {                                   // 22.12 (Nr. 65): funkcijas pārraksta jaunāks fails
        ok(g && +g[1] === SUPERSEDED[f], f + ': aizsardzība pēc Nr. ' + (SUPERSEDED[f] + 1));
        const firstStmt = s.split('\n').findIndex(l => l.trim() && !l.startsWith('--'));
        ok(s.split('\n')[firstStmt] === 'do $$ begin' && s.includes(`raise exception '${f} (Nr. ${n}) ir vecs migrācijas fails`), f + ': pirmā darbība, skaidrs teksts');
      } else ok(!g, f + ': bez veco failu aizsardzības (to drīkst palaist atkārtoti)');
    }
    const m = fs.readFileSync(path.join(SUP, 'rides-17-migrations.sql'), 'utf8');
    ok(/create table if not exists public\.cz_migrations/.test(m) && /enable row level security/.test(m) && /revoke all on public\.cz_migrations from public, anon, authenticated;/.test(m), 'uzskaites tabula lietotnei neredzama');
    for (const { n, f } of order.slice(0, 25)) ok(m.includes(`(${n}, '${f}', 'pirms uzskaites')`), 'rides-17 atzīmē ' + f);
    ok(/revoke all on function public\.cz_migration_begin\(int, text\) from public, anon, authenticated;/.test(m), 'palīgfunkcijas lietotnei nav pieejamas');
    ok(/to_regprocedure\('public\.ride_checkout_save\(uuid, text, integer\)'\) is null/.test(m), 'prasa, lai iepriekšējie faili jau palaisti');
  });
  test('A09: status.sql — ģenerēts, tikai lasa, aptver funkcijas, tiesības un migrācijas', () => {
    const st = fs.readFileSync(path.join(SUP, 'status.sql'), 'utf8');
    ok(/ŠIS FAILS IR ĢENERĒTS/.test(st) && /bash tests\/gen-status\.sh/.test(st), 'ģenerēts');
    const code = st.replace(/--[^\n]*/g, '');
    ok(!/\b(insert|update|delete|drop|create|alter|grant|revoke|truncate)\b/i.test(code.replace(/'[^']*'/g, "''")), 'tikai lasa (nav rakstīšanas komandu)');
    for (const fn of ['ride_driver_update(', 'ride_offer_accept(', 'ride_checkout_save(', 'ride_guard_trip(', 'cz_migration_begin('])
      ok(st.includes("('" + fn), 'pārbauda funkciju ' + fn);
    for (const { n, f } of order) ok(st.includes(`(${n}, '${f}')`), 'pārbauda migrāciju ' + f);
    ok(/'ride_offers', 'driver_id', 'authenticated', false/.test(st), 'A01: driver_id UPDATE lietotnei aizliegts');
    ok(/VISS KĀRTĪBĀ/.test(st), 'skaidrs rezultāts');
    const sup = fs.readFileSync(path.join(__dirname, 'sql', 'supabase-stub.sql'), 'utf8');
    ok(/alter default privileges in schema public grant all on functions to anon, authenticated, service_role;/.test(sup), 'testu datubāzē funkciju tiesības kā Supabase');
  });
  test('CI: testu darbi uz fiksēta Ubuntu (ne ubuntu-latest) — Playwright un pg_dump atbilst', () => {
    const y = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'tests.yml'), 'utf8');
    ok(!/ubuntu-latest/.test(y), 'tests.yml: nav ubuntu-latest');
    ok((y.match(/runs-on: ubuntu-24\.04/g) || []).length >= 4 && /os: \[ubuntu-24\.04, windows-latest\]/.test(y), 'tests.yml: ubuntu-24.04');
  });
  test('A09: dokumentācija — MIGRATIONS.md un jauns README', () => {
    const md = fs.readFileSync(path.join(SUP, 'MIGRATIONS.md'), 'utf8');
    for (const { n, f } of order) ok(new RegExp('\\| ' + n + ' \\| ' + f.replace(/[.-]/g, '\\$&') + ' \\|').test(md), 'MIGRATIONS.md tabulā: ' + f);
    // Audits 21.12 Nr. 21: katrai rindai visas 4 kolonnas (Nr. | Fails | Ko dara | Atkārtot) — 57 un 58 trūka „Atkārtot”
    const head = md.indexOf('| Nr. | Fails | Ko dara | Atkārtot |'), tbl = md.slice(head, md.indexOf('\n\n', head)).split('\n').slice(2);
    for (const row of tbl) { const cells = row.replace(/`[^`]*`/g, 'x').split('|').length - 2; ok(cells === 4, 'MIGRATIONS.md rindai 4 kolonnas: ' + row.slice(0, 40)); }
    ok(tbl.length === order.length, 'MIGRATIONS.md tabulā tik rindu, cik ORDER.txt: ' + tbl.length + ' / ' + order.length);
    for (const h of ['## Kā palaist migrāciju produkcijā', '## Kā uzrakstīt jaunu migrāciju', '## Jauns Supabase projekts', '## Datu rezerves kopija'])
      ok(md.includes(h), 'MIGRATIONS.md: ' + h);
    ok(/Neizmanto `--data-only`/.test(md), 'brīdinājums par trigeriem atjaunošanā');
    const rd = fs.readFileSync(path.join(__dirname, '..', 'README.md'), 'utf8');
    ok(/MapLibre GL 6/.test(rd) && /supabase\/MIGRATIONS\.md/.test(rd) && /supabase\/ORDER\.txt/.test(rd) && /node tests\/run\.js/.test(rd), 'README: karte, datubāze, testi');
    ok(!/`app\.js` — karte/.test(rd) && /Mantotie faili dzēsti/.test(rd), 'README vairs neapraksta veco Leaflet versiju kā galveno (B16: dzēsta)');
    ok(!/[A-Za-z0-9._%+-]+@gmail\.com/.test(rd + md), 'nav personīgu e-pastu');
  });
}

// ---------- A10 (audits 07.11.2026): drošības politika (CSP), bez sveša JavaScript, rāmja aizsardzība ----------
{
  const ROOT = path.join(__dirname, '..');
  const HTML = ['index.html', 'index-gl.html', 'admin.html', 'privacy.html', 'terms.html', 'privacy-en.html', 'terms-en.html', 'privacy-ru.html', 'terms-ru.html'];
  const cspOf = h => { const m = h.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)">/); if (!m) return null;
    const d = {}; for (const p of m[1].split(';').map(x => x.trim()).filter(Boolean)) { const [k, ...v] = p.split(/\s+/); d[k] = v; } return d; };
  test('A10: katrā lapā CSP meta tags pirmais pēc charset, stingrs script-src, referrer, rāmja aizsardzība', () => {
    for (const f of HTML) {
      const h = fs.readFileSync(path.join(ROOT, f), 'utf8');
      const head = h.slice(0, h.indexOf('</head>'));
      ok(/^<!doctype html>\n<html lang="(?:lv|en|ru)">\n<head>\n  <meta charset="utf-8">\n  <!-- A10[^]*?-->\n  <meta http-equiv="Content-Security-Policy" content="[^"]+">\n  <meta name="referrer" content="strict-origin-when-cross-origin">\n  <script src="guard\.js\?v=\d+"><\/script>\n/.test(h),
        f + ': <head> bez atribūtiem (Android lietotnes skripts nonāk pirms CSP), CSP, referrer, guard.js — pašā sākumā');
      const c = cspOf(h); ok(c, f + ': CSP');
      if (!c) continue;
      // B07: lapām ar pieteikšanos — tikai Cloudflare Turnstile (CAPTCHA) skripts un rāmis, nekas cits
      const CAP = ['index.html', 'admin.html'].includes(f) ? ' https://challenges.cloudflare.com' : '';
      eq((c['script-src'] || []).join(' '), "'self'" + CAP, f + ": script-src tikai 'self' (+ Turnstile) (bez unsafe-inline / unsafe-eval / CDN)");
      eq((c['default-src'] || []).join(' '), "'self'", f + ': default-src');
      for (const [k, v] of [['object-src', "'none'"], ['base-uri', "'self'"], ['form-action', "'self'"], ['frame-src', CAP ? CAP.trim() : "'none'"]]) eq((c[k] || []).join(' '), v, f + ': ' + k);
      ok('upgrade-insecure-requests' in c, f + ': upgrade-insecure-requests');
      ok(!/frame-ancestors|report-uri|sandbox/.test(Object.keys(c).join(' ')), f + ': nav direktīvu, kas meta tagā nedarbojas');
      for (const [k, v] of Object.entries(c)) for (const src of v) ok(!/^http:|^\*$|unsafe-eval|^'unsafe-inline'$/.test(src) || (k === 'style-src' && src === "'unsafe-inline'"), f + ': ' + k + ' bez ' + src);
      // Skripti: tikai no savas lapas, bez iekļauta koda un on…= atribūtiem
      for (const t of h.match(/<script\b[^>]*>/g) || []) ok(/\ssrc="(?!https?:|\/\/)[^"]+"/.test(t), f + ': skripts no savas lapas: ' + t);
      ok(!/<script\b[^>]*>[^<]+<\/script>/.test(h), f + ': nav iekļautu (inline) skriptu');
      ok(!/<[a-z][^>]*\son[a-z]+=/i.test(h), f + ': nav on…= atribūtu');
      ok(!/<link[^>]+rel="stylesheet"[^>]+href="https?:\/\/(?!fonts\.googleapis\.com\/)/.test(head), f + ': stili tikai no savas lapas vai Google Fonts');
    }
    const g = fs.readFileSync(path.join(ROOT, 'guard.js'), 'utf8');
    ok(/window\.top !== window\.self/.test(g) && /document\.documentElement\.style\.display = 'none'/.test(g) && /catch \(e\) \{ framed = true; \}/.test(g), 'guard.js: rāmī — paslēpj (arī ja top nav pieejams)');
  });
  test('A10: connect-src ietver visus serverus, kurus lietotne izsauc (fetch), un Supabase no rides-config.js', () => {
    const h = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    const c = cspOf(h);
    const allowed = new Set((c['connect-src'] || []).filter(x => /^https:\/\//.test(x)).map(x => x.slice(8)));
    const scripts = [...h.matchAll(/<script defer src="([\w.-]+\.js)\?v=/g)].map(m => m[1]);
    ok(scripts.length >= 25, 'lietotnes skripti');
    // Saites (href), attēli (<img>/Image — img-src https:) un kešatmiņas atslēgas — nav fetch
    const NOT_FETCH = /^(challenges\.cloudflare\.com|www\.openstreetmap\.org|openfreemap\.org|www\.openmaptiles\.org|cdn\.jsdelivr\.net|cela-zimes\.cache|dom|operations\.osmfoundation\.org|growlab\.cc)$/;
    const brands = new Set();
    const pl = fs.readFileSync(path.join(ROOT, 'places.js'), 'utf8');
    for (const m of pl.matchAll(/\[\/[^\n]*?, (?:'[^']+'|"[^"]+"), 'https:\/\/([a-z0-9.-]+)\//g)) brands.add(m[1]);
    ok(brands.size >= 15, 'places.js zīmolu saites (tikai href)');
    const missing = new Set();
    for (const f of [...scripts, 'admin.js']) {
      const js = fs.readFileSync(path.join(ROOT, f), 'utf8');
      for (const m of js.matchAll(/https:\/\/([a-z0-9.-]+[a-z])/g)) if (!allowed.has(m[1]) && !NOT_FETCH.test(m[1]) && !brands.has(m[1])) missing.add(f + ': ' + m[1]);
    }
    eq([...missing].join(', '), '', 'serveris nav connect-src (pievieno CSP visās lapās vai NOT_FETCH, ja tā nav fetch adrese)');
    const rc = fs.readFileSync(path.join(ROOT, 'rides-config.js'), 'utf8');
    const sb = (rc.match(/https:\/\/([a-z0-9]+\.supabase\.co)/) || [])[1];
    ok(sb && allowed.has(sb), 'Supabase projekts (rides-config.js) ir connect-src');
    const adm = cspOf(fs.readFileSync(path.join(ROOT, 'admin.html'), 'utf8'));
    ok((adm['connect-src'] || []).includes('https://' + sb), 'admin.html: Supabase');
    ok(/redirect\.js/.test(fs.readFileSync(path.join(ROOT, 'index-gl.html'), 'utf8')), 'index-gl.html — pāradresācija (B16)');
    eq((c['worker-src'] || []).join(' '), "'self'", "kartes worker tikai no savas lapas (worker-src 'self')");
  });
  test('A10: MapLibre vendor/ faili sakrīt ar vendor/vendor.lock (SHA-256), versija tā pati, kas lapā', () => {
    const lock = fs.readFileSync(path.join(ROOT, 'vendor', 'vendor.lock'), 'utf8').split('\n').filter(l => /^(zip|file)\s/.test(l)).map(l => l.trim().split(/\s+/));
    const zips = lock.filter(l => l[0] === 'zip'), files = lock.filter(l => l[0] === 'file');
    ok(zips.length >= 1 && files.length >= 3, 'vendor.lock rindas');
    for (const z of zips) ok(/^https:\/\/github\.com\//.test(z[3]) && /^[0-9a-f]{64}$/.test(z[4]), 'arhīvs no github.com ar SHA-256: ' + z[1]);
    for (const [, n, v, src, want] of files) {
      const p = path.join(ROOT, 'vendor', n + '-' + v, path.basename(src));
      const got = fs.existsSync(p) ? require('crypto').createHash('sha256').update(fs.readFileSync(p)).digest('hex') : 'trūkst';
      eq(got, want, 'vendor/' + n + '-' + v + '/' + path.basename(src));
    }
    ok(files.some(f => f[3] === 'dist/maplibre-gl-worker.mjs'), 'worker ir vendor/ (MapLibre to ielādē blakus galvenajam failam)');
    const ga = fs.readFileSync(path.join(ROOT, '.gitattributes'), 'utf8');
    ok(/^vendor\/\*\/\*\* -text -diff$/m.test(ga), '.gitattributes: vendor/ baits baitā');
    const wf = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'vendor.yml'), 'utf8');
    ok(/- run: bash tools\/vendor\.sh|run: bash tools\/vendor\.sh/.test(wf) && /contents: write/.test(wf) && /git add -A vendor/.test(wf) && !/secrets\./.test(wf), 'vendor.yml: pārbauda un saglabā tikai vendor/');
    const sh = fs.readFileSync(path.join(ROOT, 'tools', 'vendor.sh'), 'utf8');
    ok(/arhīvs tikai no github\.com/.test(sh) && /SHA-256 \$got, gaidīts \$want/.test(sh), 'vendor.sh: tikai github.com, SHA-256 pārbaude');
    for (const f of [...fs.readdirSync(ROOT).filter(n => /\.(html|js)$/.test(n))].filter(n => !/^(app|basemap|roads|signlayer)\.js$/.test(n)))
      ok(!/unpkg\.com|cdnjs|cdn\.skypack|esm\.sh/.test(fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\/\/[^\n]*|<!--[\s\S]*?-->/g, '')), f + ': nav JavaScript no CDN');
  });
  test('A10: kartes dūmu tests pārbauda CSP, worker un rāmi', () => {
    const ms = fs.readFileSync(path.join(__dirname, 'map-smoke.js'), 'utf8');
    ok(/securitypolicyviolation/.test(ms) && /CSP pārkāpumi/.test(ms) && /Content Security Policy/.test(ms), 'CSP pārkāpumi → kļūda');
    ok(/maplibre-gl-worker/.test(ms) && /evil\.test/.test(ms) && /res\.framed !== 'none'/.test(ms), 'worker no lapas adreses, rāmī paslēpts');
    ok(ms.includes("for (const p of ['admin.html', 'privacy.html', 'terms.html', 'privacy-en.html', 'terms-en.html', 'privacy-ru.html', 'terms-ru.html'])"), 'arī pārējās lapas (B20 — arī tulkojumi)');
    ok(!/unpkg/.test(ms), 'tests neizmanto CDN');
  });
}

// ---------- A11 (audits 08.11.2026): regulāra vecu datu tīrīšana (pg_cron) un brīdinājums par kļūmēm ----------
{
  const ROOT = path.join(__dirname, '..');
  const cl = fs.readFileSync(path.join(ROOT, 'supabase', 'cleanup-1.sql'), 'utf8');
  const fn = cl.slice(cl.indexOf('create or replace function public.cz_cleanup()'), cl.indexOf('revoke all on function public.cz_cleanup()'));
  test('A11: cz_cleanup dzēš tieši pēc privātuma politikas termiņiem, katrs solis atsevišķi', () => {
    const pv = fs.readFileSync(path.join(ROOT, 'privacy.html'), 'utf8');
    ok(/un vēl 2 dienas; dzēšot kontu — uzreiz/.test(pv) && /delete from reports where expires_at < now\(\) - interval '2 days';/.test(fn), 'ziņojumi: derīguma beigas + 2 dienas');
    ok(/Ātruma mērījumi \/ mērījumu skaits pie konta<\/td><td>28 dienas \/ 1 diena/.test(pv) && /delete from traffic_samples where at < now\(\) - interval '28 days';/.test(fn)
      && /delete from traffic_quota where window_start < now\(\) - interval '1 day';/.test(fn), 'mērījumi 28 d., skaitītāji 1 d.');
    ok(/tiek dzēsts ne vēlāk kā pēc 10 minūtēm/.test(pv) && /delete from user_presence where updated_at < now\(\) - interval '5 minutes';/.test(fn)
      && /select cron\.schedule\('cz-cleanup', '\*\/5 \* \* \* \*', 'select public\.cz_cleanup\(\)'\);/.test(cl), 'vieta kartē: 5 min + ik 5 min palaišana ≤ 10 min');
    ok(/delete from account_transfers where expires_at < now\(\);/.test(fn) && /delete from stripe_events where created_at < now\(\) - interval '90 days';/.test(fn), 'pārneses kodi, Stripe notikumi');
    ok(/k := ride_expire\(\);/.test(fn) && /cron\.job_run_details where end_time < now\(\) - interval ''7 days''/.test(fn), 'braucieni, plānotāja vēsture');
    const steps = fn.match(/\n  begin\b/g) || [], handlers = fn.match(/exception when others then errs := errs \|\| \('[a-z_]+: ' \|\| sqlerrm\); end;/g) || [];
    ok(steps.length >= 8 && handlers.length === steps.length, 'katrs solis savā blokā ar kļūdas pierakstu (' + steps.length + ')');
    ok(!/delete from (profiles|ride_requests|ride_offers|ride_messages|coin_ledger|user_wallet|user_consents)\b/.test(fn), 'līdz konta dzēšanai glabājamos datus neaiztiek');
    ok(/ok = cardinality\(errs\) = 0/.test(fn) && /delete from cz_cleanup_runs where started_at < now\(\) - interval '7 days';/.test(fn), 'pieraksts: ok/kļūdas, 7 dienas');
  });
  test('A11: tiesības, plānotājs, uzraudzība un brīdinājums paneļā', () => {
    ok(/revoke all on function public\.cz_cleanup\(\) from public, anon, authenticated;/.test(cl), 'cz_cleanup — tikai plānotājs / īpašnieks SQL');
    ok(/revoke all on public\.cz_cleanup_runs from public, anon, authenticated;/.test(cl) && /alter table public\.cz_cleanup_runs enable row level security;/.test(cl), 'pieraksts lietotnei neredzams');
    ok(/if not is_app_admin\(\) then raise exception 'forbidden'; end if;/.test(cl.slice(cl.indexOf('function public.cz_cleanup_status()'))), 'cz_cleanup_status — tikai īpašniekam');
    const h = cl.slice(cl.indexOf('function public.cz_health()'), cl.indexOf('grant execute on function public.cz_health()'));
    ok(/jsonb_build_object\(\s*'cleanup_ok'[\s\S]*'cleanup_minutes'/.test(h) && !/user_id|lat|lng|email/.test(h), 'cz_health — tikai strādā/nestrādā');
    ok(/create extension if not exists pg_cron with schema pg_catalog;/.test(cl) && /Integrations → Cron/.test(cl), 'pg_cron ieslēdz pats vai skaidri pasaka, ko darīt');
    const stub = fs.readFileSync(path.join(__dirname, 'sql', 'supabase-stub.sql'), 'utf8');
    ok(/create function cron\.schedule\(job_name text, schedule text, command text\)/.test(stub) && /on conflict \(jobname\) do update/.test(stub), 'testos pg_cron aizstājējs (tas pats nosaukums aizstāj darbu)');
    ok(/create extension if not exists pgcrypto with schema extensions;/.test(stub), 'testos pgcrypto shēmā extensions — kā Supabase (status.sql negaida to public shēmā)');
    const sh = fs.readFileSync(path.join(__dirname, 'run-sql.sh'), 'utf8');
    ok(/s:cleanup-1\.sql s:cleanup-1\.sql\s*\n\s*t:cleanup-test\.sql/.test(sh), 'run-sql.sh: divreiz + scenārijs');
    const gs = fs.readFileSync(path.join(__dirname, 'gen-status.sh'), 'utf8'), st = fs.readFileSync(path.join(ROOT, 'supabase', 'status.sql'), 'utf8');
    ok(/'plānotājs'/.test(gs) && /\('cz-cleanup', '\*\/5 \* \* \* \*'\)/.test(st), 'status.sql pārbauda, ka darbs ieplānots');
    ok(!/pgp_sym_encrypt|gen_salt\(/.test(st), 'status.sql negaida paplašinājumu (pgcrypto) funkcijas public shēmā');
    const wf = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'monitor.yml'), 'utf8');
    ok(/schedule:\s*\n\s*- cron: '23 \* \* \* \*'/.test(wf) && /rpc\/cz_health/.test(wf) && /permissions:\s*\n\s*contents: read/.test(wf) && !/secrets\./.test(wf), 'monitor.yml: reizi stundā, tikai cz_health, bez slepenām atslēgām');
    ok(/PGRST202/.test(wf) && /"cleanup_ok" \*: \*true/.test(wf) && /exit 1/.test(wf), 'monitor.yml: neizdodas, ja tīrīšana nestrādā; tikai brīdina, ja fails vēl nav palaists');
    ok(!/sb_publishable_|eyJ[A-Za-z0-9_-]{20,}/.test(wf), 'atslēga netiek ierakstīta darbplūsmā (ņem no rides-config.js)');
    const aj = fs.readFileSync(path.join(ROOT, 'admin.js'), 'utf8');
    ok(/admRpc\('cz_cleanup_status'\)/.test(aj) && /e\.status === 404 \? \{ missing: true \}/.test(aj), 'admin.js: stāvoklis, fails vēl nav palaists → paskaidrojums');
    ok(/'Vecu datu tīrīšana nestrādā: '/.test(aj) && /if \(clean && !\(adm\.cleanup && adm\.cleanup\.healthy\)\) box\.append\(clean\);/.test(aj), 'admin.js: brīdinājums paneļa augšā');
    const md = fs.readFileSync(path.join(ROOT, 'supabase', 'MIGRATIONS.md'), 'utf8');
    ok(/## Vecu datu tīrīšana un uzraudzība \(A11\)/.test(md) && /palaisti (visi )?1–(2[7-9]|[3-9]\d)/.test(md), 'MIGRATIONS.md');
  });
}

// ---------- A12 (audits 08.11.2026): paneļi — dialoga semantika, fokuss, fons, Esc, fokuss atpakaļ ----------
{
  const ROOT = path.join(__dirname, '..');
  test('A12: visi paneļi zināmi sheets.js, ar aizvēršanas pogu; sheets.js ielādējas pirms piekrišanas ekrāna', () => {
    const sj = fs.readFileSync(path.join(ROOT, 'sheets.js'), 'utf8');
    const h = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    const known = {};
    for (const m of sj.matchAll(/^  (\w+): +\['(modal|panel|overlay)', +(?:'(\w+)'|null), +(?:'(\w+)'|null)\],/gm)) known[m[1]] = { type: m[2], close: m[3], btn: m[4] };
    const sheets = [...h.matchAll(/<section id="(\w+)" class="sheet\b/g)].map(m => m[1]);
    ok(sheets.length >= 7, 'paneļi index.html');
    for (const id of sheets) {
      ok(known[id], id + ': ir sheets.js sarakstā');
      if (!known[id]) continue;
      ok(known[id].close && h.includes(`id="${known[id].close}"`), id + ': aizvēršanas poga ' + known[id].close);
      ok(new RegExp(`<section id="${id}"[^>]*aria-labelledby="\\w+"`).test(h), id + ': aria-labelledby (virsraksts fokusam un nosaukumam)');
      const b = known[id].btn;
      if (b) ok(new RegExp(`id="${b}"[^>]*aria-controls="${id}"[^>]*aria-expanded="false"|aria-controls="${id}"[^>]*aria-expanded="false"[^>]*id="${b}"|id="${b}"[^>]*aria-expanded="false"[^>]*aria-controls="${id}"`).test(h), id + ': poga ' + b + ' ar aria-controls un aria-expanded');
    }
    eq(known.parkSheet && known.parkSheet.type, 'panel', 'stāvēšana — ne-modāla (vietu izvēlas kartē)');
    eq(known.placesSheet && known.placesSheet.type, 'panel', 'vietas — ne-modālas (saraksts seko kartei)');
    eq(known.consentGate && known.consentGate.type, 'overlay', 'piekrišana — pārklājums');
    eq(known.garageDlg && known.garageDlg.type, 'overlay', 'Garāžas pirkums — pārklājums');
    const scripts = [...h.matchAll(/<script defer src="([\w.-]+\.js)\?v=/g)].map(m => m[1]);
    ok(scripts.indexOf('sheets.js') >= 0 && scripts.indexOf('sheets.js') < scripts.indexOf('auth.js'), 'sheets.js pirms auth.js (piekrišana atveras tūlīt)');
    ok(/if \(!el\.hidden\) czShOpened\(id\);/.test(sj), 'jau atvērts panelis tiek apstrādāts');
  });
  test('A12: uzvedība — fokuss, fons, Tab, Esc, atpakaļ', () => {
    const sj = fs.readFileSync(path.join(ROOT, 'sheets.js'), 'utf8');
    ok(/attributeFilter: \['hidden'\]/.test(sj) && /new MutationObserver/.test(sj), 'vēro hidden — nav jāmaina katra atvēršanas vieta');
    ok(/if \(type !== 'panel'\) el\.setAttribute\('aria-modal', 'true'\)/.test(sj) && /el\.setAttribute\('role', 'dialog'\)/.test(sj), 'dialoga semantika');
    ok(/sib\.setAttribute\('aria-hidden', 'true'\);/.test(sj) && /if \(type === 'overlay'\) sib\.inert = true;/.test(sj), 'fons: aria-hidden; pārklājumiem arī inert');
    ok(/if \(id === 'consentGate'\) return;/.test(sj), 'piekrišanu ar Esc neaizver');
    ok(/e\.key !== 'Tab' \|\| type === 'panel'/.test(sj), 'Tab riņķo tikai modālos');
    ok(/czSh\.openers\.get\(id\)/.test(sj) && /target\.focus\(\{ preventScroll: true \}\)/.test(sj), 'fokuss atpakaļ uz atvērēju');
    ok(!/\binert = true/.test(sj.replace("if (type === 'overlay') sib.inert = true;", '')), 'paneļiem fons nav inert (karte jāvar pavilkt)');
    const css = fs.readFileSync(path.join(ROOT, 'style-gl.css'), 'utf8');
    ok(/h2\[tabindex="-1"\]:focus/.test(css), 'virsrakstam fokusa rāmis nav jārāda');
    const ms = fs.readFileSync(path.join(__dirname, 'map-smoke.js'), 'utf8');
    ok(/res\.a11y = \{\}/.test(ms) && /Tab izgāja no paneļa/.test(ms) && /piekrišana aizvērās ar Esc/.test(ms) && /Garāžas dialogs aizverot/.test(ms), 'kartes tests pārbauda ar tastatūru');
  });
}

// ---------- A13 (audits 08.11.2026): ārējo servisu kvotas — mērīšana, rinda, pauze (backoff), fona cilnes ----------
{
  const ROOT = path.join(__dirname, '..');
  const ng = require(path.join(ROOT, 'netguard.js'));
  const calls = [];
  let reply = () => ({ status: 200, ok: true, headers: { get: () => null } });
  ng.czNet.native = async (u) => { calls.push({ u: String(u), t: Date.now() }); return reply(String(u)); };
  // Asinhronie testi šeit kopīgo calls/reply — izpilda pēc kārtas
  let chain = Promise.resolve();
  const tseq = (name, fn) => test(name, () => { const p = chain.then(fn); chain = p.catch(() => {}); return p; });
  tseq('A13: „par daudz” (429) → pauze, pauzes laikā serveri netraucē; veiksme pauzi noņem', async () => {
    calls.length = 0;
    reply = () => ({ status: 429, ok: false, headers: { get: () => null } });
    const r = await ng.czNetFetch('https://overpass-api.de/api/interpreter', {});
    eq(r.status, 429, 'atbilde tiek atdota izsaucējam');
    ok(ng.czNetCooling('overpass-api.de'), 'serveris pauzē');
    let err = null; try { await ng.czNetFetch('https://overpass-api.de/api/interpreter', {}); } catch (e) { err = e; }
    ok(err && err.netguard && err.status === 429, 'pauzē — uzreiz kļūda');
    eq(calls.length, 1, 'otrs pieprasījums serverī nenonāca');
    const h = ng.czNetHost('overpass-api.de'); h.until = 0;
    reply = () => ({ status: 200, ok: true, headers: { get: () => null } });
    await ng.czNetFetch('https://overpass-api.de/api/interpreter', {});
    eq(h.fail, 0, 'pēc veiksmes kļūmju skaits nulle');
    ok(!ng.czNetCooling('overpass-api.de'), 'pauzes nav');
  });
  test('A13: pauze pieaug 5 s → 10 s → 20 s, līdz 5 min; Retry-After ievēro (līdz 10 min)', () => {
    const h = { fail: 0, until: 0 };
    const d = () => Math.round((h.until - Date.now()) / 1000);
    ng.czNetBackoff(h, null); eq(d(), 5, '1.'); ng.czNetBackoff(h, null); eq(d(), 10, '2.'); ng.czNetBackoff(h, null); eq(d(), 20, '3.');
    for (let i = 0; i < 10; i++) ng.czNetBackoff(h, null);
    eq(d(), 300, 'griesti 5 min');
    ng.czNetBackoff(h, '30'); eq(d(), 30, 'Retry-After 30 s');
    ng.czNetBackoff(h, '99999'); eq(d(), 600, 'Retry-After griesti 10 min');
    const o = { fail: 0, until: 0 }; ng.czNetBackoff(o, null, 30000); eq(Math.round((o.until - Date.now()) / 1000), 30, 'Overpass pēc 429 — vismaz 30 s');
    eq(ng.CZ_NET_POLICY['overpass-api.de'].minPause, 30000, 'Overpass minPause');
  });
  tseq('A13: Nominatim — ne biežāk kā reizi 1,1 s (lietošanas noteikumi: 1/s)', async () => {
    calls.length = 0;
    await Promise.all([ng.czNetFetch('https://nominatim.openstreetmap.org/search?q=a'), ng.czNetFetch('https://nominatim.openstreetmap.org/search?q=b')]);
    eq(calls.length, 2, 'abi aizgāja');
    ok(calls[1].t - calls[0].t >= 1050, 'starpība ' + (calls[1].t - calls[0].t) + ' ms');
  });
  tseq('A13: Supabase un citus tikai skaita — 503 neaptur nākamos pieprasījumus', async () => {
    calls.length = 0;
    reply = () => ({ status: 503, ok: false, headers: { get: () => null } });
    await ng.czNetFetch('https://pkqusuoicxmwcgwsrdqy.supabase.co/rest/v1/rpc/x');
    await ng.czNetFetch('https://pkqusuoicxmwcgwsrdqy.supabase.co/rest/v1/rpc/x');
    eq(calls.length, 2, 'abi pieprasījumi aizgāja');
    ok(!ng.czNetCooling('pkqusuoicxmwcgwsrdqy.supabase.co'), 'pauzes nav');
    reply = () => ({ status: 200, ok: true, headers: { get: () => null } });
    const st = ng.czNetStats().find(r => r.host === 'pkqusuoicxmwcgwsrdqy.supabase.co');
    ok(st && st.today >= 2 && st.r429 >= 2, 'saskaitīts');
  });
  tseq('A13: atcelts pieprasījums rindā — AbortError, rinda turpinās', async () => {
    const c = new AbortController();
    const p1 = ng.czNetFetch('https://api.openstreetmap.org/api/0.6/a');
    const p2 = ng.czNetFetch('https://api.openstreetmap.org/api/0.6/b', { signal: c.signal });
    c.abort();
    await p1;
    let e2 = null; try { await p2; } catch (e) { e2 = e; }
    ok(e2 && e2.name === 'AbortError', 'AbortError');
    await ng.czNetFetch('https://api.openstreetmap.org/api/0.6/c');
  });
  test('A13: katram bezmaksas serverim CSP sarakstā ir ierobežojums; netguard.js ielādējas pirmais', () => {
    const h = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    const csp = (h.match(/connect-src ([^;]+);/) || [])[1].split(/\s+/).filter(x => /^https:\/\//.test(x)).map(x => x.slice(8));
    const COUNT_ONLY = /\.supabase\.co$|^tiles\.openfreemap\.org$|^tile\.openstreetmap\.org$/;
    for (const host of csp) if (!COUNT_ONLY.test(host)) ok(ng.CZ_NET_POLICY[host], host + ': ierobežojums netguard.js');
    eq(ng.CZ_NET_POLICY['nominatim.openstreetmap.org'].conc, 1, 'Nominatim — viens vienlaikus');
    const scripts = [...h.matchAll(/<script (?:defer |type="module" )src="([\w.-]+\.js)\?v=/g)].map(m => m[1]);
    eq(scripts[0], 'netguard.js', 'pirmais pēc guard.js (pirms MapLibre un cache.js)');
    ok(/redirect\.js/.test(fs.readFileSync(path.join(ROOT, 'index-gl.html'), 'utf8')), 'index-gl.html — pāradresācija (B16)');
    ok(/id="netStats"/.test(h), 'tabula iestatījumos (?dev=1)');
  });
  test('A13: Overpass vairs nejautā abiem serveriem reizē; fona cilnē laikapstākļus un „Kopā” nepieprasa', () => {
    const a = czAppSrc();
    const fo = a.slice(a.indexOf('function fetchOverpass('), a.indexOf('// ---------- OSM dati pa šūnām'));
    ok(/const OVERPASS_HEDGE_MS = 4000;/.test(a) && /function fetchOverpass\(query, timeoutMs = 35000, hedgeMs = OVERPASS_HEDGE_MS\)/.test(a) && /hedge = setTimeout\(start, hedgeMs\)/.test(fo) && !/OVERPASS_URLS\.map\(async/.test(fo), 'rezerves serveris tikai pēc 4 s vai kļūdas');
    ok(/overpassOrder\(OVERPASS_URLS\)/.test(fo) && /czNetHealth\(new URL\(u\)\.hostname\)/.test(a) && !/czNet\.health/.test(a), 'vispirms veselākais serveris (B04: czNetHealth, ne aizsegtais czNet.health)');
    ok(a.includes('state.mlyRetryMs = state.mlyFailed ? (mlyDownNotice(), Math.min(120000') && /setTimeout\(loadMapillaryForView, state\.mlyRetryMs \|\| 100\)/.test(a), 'Mapillary flīzes: kļūmes gadījumā pauze, nevis ik 100 ms');
    ok(/setInterval\(\(\) => \{ if \(!document\.hidden\) loadWeather\(false\); \}, 60000\)/.test(a), 'laikapstākļi tikai redzamā cilnē');
    const rs = a.slice(a.indexOf('async function runSearch('), a.indexOf('function showResults('));
    ok(rs.indexOf('if (enter) {') < rs.indexOf('items = await searchNominatim(q, ') && rs.indexOf('} else {') > rs.indexOf('items = await searchNominatim(q, ')
      && rs.split('searchNominatim(').length === 2, 'Nominatim tikai pēc „Meklēt” (noteikumi aizliedz autocomplete)');
    const r = fs.readFileSync(path.join(ROOT, 'rides-ui.js'), 'utf8');
    ok(/const idleHidden = document\.hidden && !trip;/.test(r) && /idleHidden \? 60000/.test(r) && /ridesSchedule\(300\)/.test(r), '„Kopā”: fonā bez brauciena — nepieprasa, atgriežoties uzreiz; aktīvā braucienā — turpina');
    for (const [f, re] of [['presence.js', /document\.hidden( \|\| presence\.polling)?\) return/], ['traffic-gl.js', /if \(!document\.hidden\) trRefresh\(true\)/], ['app-reports-gl.js', /if \(!document\.hidden\) loadReports\(true\)/]])
      ok(re.test(fs.readFileSync(path.join(ROOT, f), 'utf8')), f + ': fona cilnē neaptaujā');
    const ms = fs.readFileSync(path.join(__dirname, 'map-smoke.js'), 'utf8');
    ok(/__czNetWrapped/.test(ms), 'kartes tests pārbauda, ka netguard ir ieslēgts');
    const rd = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
    ok(/## Mērogošana un ārējie servisi \(A13\)/.test(rd), 'README: aprēķins un robežas');
  });
}

// ---------- A14 (audits 08.11.2026): Android — lockfile + npm ci, parakstīts laidiens, ierīces tests, saites lietotnē ----------
{
  const ROOT = path.join(__dirname, '..'), MOB = path.join(ROOT, 'mobile');
  test('A14: atkarības — lockfile un npm ci; App spraudnis; Node 22', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(MOB, 'package.json'), 'utf8'));
    for (const d of ['@capacitor/android', '@capacitor/core', '@capacitor/app', '@capacitor-community/background-geolocation']) ok(pkg.dependencies[d], 'atkarība ' + d);
    const wf = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'android.yml'), 'utf8');
    ok(/npm ci --no-audit --no-fund --legacy-peer-deps/.test(wf) && !/npm install/.test(wf), 'android.yml: tikai npm ci');
    ok(/if \[ ! -f package-lock\.json \]/.test(wf), 'bez lockfile — skaidra kļūda');
    ok(/node-version: 22/.test(wf), 'Node 22');
    const lk = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'android-lock.yml'), 'utf8');
    ok(/npm install --package-lock-only --ignore-scripts/.test(lk) && /git add package-lock\.json/.test(lk) && /npm ci --ignore-scripts/.test(lk) && !/secrets\./.test(lk), 'android-lock.yml: tikai lockfile, bez instalēšanas skriptiem un atslēgām');
    if (fs.existsSync(path.join(MOB, 'package-lock.json'))) {
      const lock = JSON.parse(fs.readFileSync(path.join(MOB, 'package-lock.json'), 'utf8'));
      for (const d of Object.keys(pkg.dependencies)) ok(lock.packages && lock.packages['node_modules/' + d] && lock.packages['node_modules/' + d].integrity, 'lockfile: ' + d + ' ar kontrolsummu');
    }
  });
  test('A14: android.yml — paraksts tikai no Secrets, ierīces tests pirms publicēšanas, assetlinks', () => {
    const wf = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'android.yml'), 'utf8');
    const secrets = [...wf.matchAll(/secrets\.([A-Z0-9_]+)/g)].map(m => m[1]);
    ok(secrets.length >= 4 && secrets.every(x => /^ANDROID_(KEYSTORE_BASE64|KEYSTORE_PASSWORD|KEY_ALIAS|KEY_PASSWORD)$/.test(x)), 'tikai ANDROID_* atslēgas: ' + [...new Set(secrets)].join(', '));
    ok(!/echo "\$\{\{ secrets/.test(wf) && !/::add-mask::|set -x/.test(wf), 'atslēgas neizdrukā');
    ok(/rm -f "\$RUNNER_TEMP\/release\.jks"/.test(wf) && /if: always\(\)\n\s*run: rm -f/.test(wf), 'atslēgas fails izdzēsts arī kļūdas gadījumā');
    ok(/assembleRelease bundleRelease/.test(wf) && /cela-zimes\.aab/.test(wf), 'parakstīts APK + AAB (Play)');
    ok(/CZ_VERSION_CODE: \$\{\{ github\.run_number \}\}/.test(wf), 'versionCode aug ar katru būvējumu');
    ok(/needs: \[build, device\]/.test(wf) && /bash mobile\/scripts\/device-test\.sh out\/cela-zimes-debug\.apk/.test(wf) && /android-emulator-runner@v2/.test(wf), 'publicē tikai pēc ierīces testa');
    ok(/sha256_cert_fingerprints/.test(wf) && /\(\[0-9A-F\]\{2\}:\)\{31\}\[0-9A-F\]\{2\}/.test(wf) && /git add \.well-known\/assetlinks\.json/.test(wf), 'assetlinks.json no sertifikāta (pārbaudīts formāts)');
    ok(/^include:\n  - \.well-known/m.test(fs.readFileSync(path.join(ROOT, '_config.yml'), 'utf8')), '_config.yml: GitHub Pages publicē .well-known');
  });
  test('A14: patch-android.js — atļaujas, App Links, versija, paraksts (uz parauga projekta), atkārtoti bez dublikātiem', () => {
    const os = require('os'), cp = require('child_process');
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cz-a14-'));
    const w = (p, t) => { fs.mkdirSync(path.dirname(path.join(tmp, p)), { recursive: true }); fs.writeFileSync(path.join(tmp, p), t); };
    w('scripts/patch-android.js', fs.readFileSync(path.join(MOB, 'scripts', 'patch-android.js'), 'utf8'));
    w('package.json', fs.readFileSync(path.join(MOB, 'package.json'), 'utf8'));
    w('android/app/src/main/AndroidManifest.xml', '<?xml version="1.0" encoding="utf-8"?>\n<manifest xmlns:android="http://schemas.android.com/apk/res/android">\n    <application android:label="@string/app_name">\n        <activity android:name=".MainActivity" android:launchMode="singleTask" android:exported="true">\n            <intent-filter>\n                <action android:name="android.intent.action.MAIN" />\n                <category android:name="android.intent.category.LAUNCHER" />\n            </intent-filter>\n        </activity>\n    </application>\n    <uses-permission android:name="android.permission.INTERNET" />\n</manifest>\n');
    w('android/app/build.gradle', "android {\n    namespace \"cc.growlab.celazimes\"\n    defaultConfig {\n        versionCode 1\n        versionName \"1.0\"\n    }\n    buildTypes {\n        release {\n            minifyEnabled false\n        }\n    }\n}\n");
    w('android/app/src/main/res/values/strings.xml', '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <string name="app_name">X</string>\n</resources>\n');
    const run = env => cp.execFileSync(process.execPath, [path.join(tmp, 'scripts', 'patch-android.js')], { env: Object.assign({}, process.env, env), stdio: 'pipe' });
    run({ CZ_VERSION_CODE: '42', CZ_KEYSTORE_FILE: '/x/release.jks' });
    run({ CZ_VERSION_CODE: '42', CZ_KEYSTORE_FILE: '/x/release.jks' });
    const man = fs.readFileSync(path.join(tmp, 'android/app/src/main/AndroidManifest.xml'), 'utf8');
    const gr = fs.readFileSync(path.join(tmp, 'android/app/build.gradle'), 'utf8');
    for (const p of ['ACCESS_FINE_LOCATION', 'FOREGROUND_SERVICE_LOCATION', 'POST_NOTIFICATIONS']) eq((man.match(new RegExp('android.permission.' + p + '"', 'g')) || []).length, 1, 'atļauja ' + p + ' vienreiz');
    eq((man.match(/android:autoVerify="true"/g) || []).length, 1, 'App Links filtrs vienreiz');
    ok(/<data android:scheme="https" android:host="growlab\.cc" \/>/.test(man) && man.indexOf('autoVerify') < man.indexOf('</activity>'), 'App Links — MainActivity');
    ok(/versionCode 42\b/.test(gr) && new RegExp('versionName "' + JSON.parse(fs.readFileSync(path.join(MOB, 'package.json'), 'utf8')).version.replace(/\./g, '\\.') + '"').test(gr), 'versija');
    eq((gr.match(/signingConfigs \{/g) || []).length, 1, 'paraksta konfigurācija vienreiz');
    ok(/storeFile file\(System\.getenv\("CZ_KEYSTORE_FILE"\)\)/.test(gr) && /signingConfig signingConfigs\.release/.test(gr) && !/storePassword "/.test(gr), 'paraksts no vides mainīgajiem (bez parolēm failā)');
    let bad = null; try { run({ CZ_VERSION_CODE: 'abc' }); } catch (e) { bad = e; }
    ok(bad, 'nederīgs versionCode — kļūda');
    fs.rmSync(tmp, { recursive: true, force: true });
  });
  test('A14: app-native.js — growlab.cc saite atveras lietotnē; svešas adreses nē; atslēgas žurnālā nerāda', () => {
    const vm = require('vm');
    const src = fs.readFileSync(path.join(ROOT, 'app-native.js'), 'utf8');
    const mk = (launch, plugins) => {
      const log = [], store = {}, listeners = {};
      const loc = { origin: 'https://growlab.cc', pathname: '/', search: '', href: 'https://growlab.cc/', reloads: 0, reload() { this.reloads++; } };
      const ctx = { URL, Promise, console: { log: m => log.push(m) }, location: loc,
        sessionStorage: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } },
        window: { Capacitor: null } };
      const plug = { addListener: (n, f) => { listeners[n] = f; return 'cb1'; }, getLaunchUrl: () => Promise.resolve(launch ? { url: launch } : null) };
      // Dzīvajā lapā lietotnē nav @capacitor/core: ir tikai Capacitor.Plugins.App (ierīces tests to atklāja)
      ctx.window.Capacitor = plugins ? { isNativePlatform: () => true, Plugins: { App: plug } } : { isNativePlatform: () => true, registerPlugin: () => plug };
      Object.defineProperty(loc, 'href', { get() { return this._h || 'https://growlab.cc/'; }, set(v) { this._h = v; } });
      vm.runInNewContext(src, ctx);
      return { log, loc, listeners, store };
    };
    const a = mk(null);
    a.listeners.appUrlOpen({ url: 'https://evil.example/#access_token=x' });
    eq(a.loc._h, undefined, 'svešu adresi neatver');
    a.listeners.appUrlOpen({ url: 'https://growlab.cc/#access_token=SECRET&refresh_token=R' });
    eq(a.loc._h, 'https://growlab.cc/#access_token=SECRET&refresh_token=R', 'atver savu adresi');
    eq(a.loc.reloads, 1, 'tikai #… mainās — pārlādē, lai auth.js to apstrādā');
    eq(a.log[0], '[cz-native] gatavs', 'žurnālā — ielādēts (ierīces tests to meklē)');
    ok(a.log.length === 2 && /^\[cz-native\] appUrlOpen https:\/\/growlab\.cc\/ #…$/.test(a.log[1]) && !/SECRET/.test(a.log.join()), 'žurnālā bez atslēgām: ' + a.log[1]);
    a.listeners.appUrlOpen({ url: 'https://growlab.cc/#access_token=SECRET&refresh_token=R' });
    eq(a.loc.reloads, 1, 'to pašu adresi otrreiz neatver (nav pārlādes cilpas)');
    const b = mk(null, true);
    ok(typeof b.listeners.appUrlOpen === 'function', 'bez registerPlugin — lieto Capacitor.Plugins.App');
    b.listeners.appUrlOpen({ url: 'https://growlab.cc/?pay=ok' });
    eq(b.loc._h, 'https://growlab.cc/?pay=ok', 'Capacitor.Plugins.App saite atveras');
    const c = mk('https://growlab.cc/#access_token=Z');
    return Promise.resolve().then(() => new Promise(r => setTimeout(r, 0))).then(() => {
      eq(c.loc._h, 'https://growlab.cc/#access_token=Z', 'palaišanas adrese (getLaunchUrl) atveras');
      eq(c.log[1], '[cz-native] launchUrl https://growlab.cc/ #…');
    const n = mk(null); delete n.loc._h;
    const plain = { URL, console, location: {}, window: {} }; vm.runInNewContext(src, plain);
    ok(true, 'pārlūkā (bez Capacitor) nedara neko');
    const tpl = fs.readFileSync(path.join(MOB, 'scripts', 'device-test.sh'), 'utf8');
    ok(tpl.includes('"\\[cz-native\\] (appUrlOpen|launchUrl) https://growlab.cc/ \\?…"') && /czapptest=1/.test(tpl), 'ierīces tests meklē tieši šo žurnāla rindu');
    ok(tpl.includes('"\\[cz-native\\] gatavs"'), 'ierīces tests pārbauda, ka app-native.js lietotnē strādā');
    const h = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    const sc = [...h.matchAll(/<script defer src="([\w.-]+\.js)\?v=/g)].map(m => m[1]);
    ok(sc.indexOf('app-native.js') >= 0 && sc.indexOf('app-native.js') < sc.indexOf('auth.js'), 'app-native.js pirms auth.js');
    });
  });
  test('A14: dokumentācija — paraksts, Play, ierīces tests ar roku; atslēgas nav repozitorijā', () => {
    const md = fs.readFileSync(path.join(MOB, 'README.md'), 'utf8');
    ok(/keytool -genkeypair/.test(md) && /ANDROID_KEYSTORE_BASE64/.test(md) && /App signing key SHA-256/.test(md) && /Ierīces tests ar roku/.test(md), 'mobile/README.md');
    const walk = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.name === '.git' || e.name === 'node_modules' ? [] : e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
    ok(!walk(ROOT).some(f => /\.(jks|keystore|p12|pem)$/i.test(f)), 'nav atslēgu failu repozitorijā');
  });
}

// ---------- A15 (audits): konta dzēšana neizdzēš otra dalībnieka braucienu un maksājumu ----------
// Uzvedību datubāzē pārbauda tests/account-delete-test.sql (tests/run-sql.sh); šeit — faili, lietotnes plūsma un Edge funkcijas.
{
  const ROOT = path.join(__dirname, '..'), SUP = path.join(ROOT, 'supabase');
  test('A15: SQL — pārbaudes pirms dzēšanas, SET NULL, trigeris, secība un testi', () => {
    const sql = fs.readFileSync(path.join(SUP, 'account-1-delete.sql'), 'utf8');
    ok(/^28 account-1-delete\.sql$/m.test(fs.readFileSync(path.join(SUP, 'ORDER.txt'), 'utf8')), 'ORDER.txt: 28');
    ok(/cz_migration_begin\(28, 'account-1-delete\.sql'\)/.test(sql) && /cz_migration_done\(28, 'account-1-delete\.sql'\)/.test(sql), 'migrāciju uzskaite');
    for (const fk of ['ride_requests_user_id_fkey', 'ride_offers_driver_id_fkey', 'ride_ratings_rater_id_fkey'])
      ok(new RegExp('add constraint ' + fk + ' foreign key \\([a-z_]+\\) references public\\.profiles\\(id\\) on delete set null').test(sql), fk + ' → SET NULL');
    ok(/execute format\('alter table %s drop constraint %I'/.test(sql), 'vecās atslēgas nomet arī ar citu nosaukumu');
    const del = sql.slice(sql.indexOf('create or replace function public.delete_my_account'), sql.indexOf('revoke all on function public.delete_my_account'));
    ok(del.indexOf('account_delete_blockers(me)') > 0 && del.indexOf('account_delete_blockers(me)') < del.indexOf('delete from auth.users'), 'delete_my_account: pārbaude pirms dzēšanas');
    ok(/raise exception 'account_busy:/.test(del) && /pg_advisory_xact_lock/.test(del), 'account_busy; viena dzēšana vienlaikus');
    ok(!/delete from ride_ratings where rater_id = me/.test(del), 'viņa dotie vērtējumi netiek dzēsti (otram nemainās vērtējums)');
    for (const k of ['active_ride', 'payment_open', 'refund_due']) ok(sql.includes(`'${k}'`), 'pārbaude ' + k);
    ok(/create trigger profiles_erase_rides before delete on public\.profiles/.test(sql), 'trigeris uz profila dzēšanu (arī Supabase panelī)');
    ok(/revoke all on function public\.account_delete_blockers\(uuid\) from public, anon, authenticated/.test(sql)
       && /grant execute on function public\.account_delete_check\(\) to authenticated/.test(sql), 'citam lietotājam pārbaudi palaist nevar');
    ok(/round\(from_lat::numeric, 2\)/.test(sql) && /from_name = '', to_name = ''/.test(sql), 'adrese dzēsta, koordinātas ~1 km');
    const steps = fs.readFileSync(path.join(__dirname, 'run-sql.sh'), 'utf8');
    ok(/s:account-1-delete\.sql s:account-1-delete\.sql/.test(steps) && /t:account-delete-test\.sql/.test(steps), 'run-sql.sh: shēma 2× un scenāriji');
    ok(fs.existsSync(path.join(__dirname, 'account-delete-test.sql')), 'tests/account-delete-test.sql');
    ok(/exp_fk\(t, k, def\)/.test(fs.readFileSync(path.join(__dirname, 'gen-status.sh'), 'utf8'))
       && /'ride_offers_driver_id_fkey', 'FOREIGN KEY \(driver_id\) REFERENCES profiles\(id\) ON DELETE SET NULL'/.test(fs.readFileSync(path.join(SUP, 'status.sql'), 'utf8')),
       'status.sql pārbauda ārējo atslēgu darbību');
  });

  test('A15: lietotne — vēsture ar dzēstu lietotāju, iemeslu teksti', () => {
    const del = G('rideOtherDeleted');
    ok(del({ offer_id: 'o', other_id: null }) && !del({ offer_id: 'o', other_id: 'u' }) && !del({ offer_id: null, other_id: null }), 'rideOtherDeleted');
    const ui = fs.readFileSync(path.join(ROOT, 'rides-ui.js'), 'utf8');
    const sum = ui.slice(ui.indexOf('function ridesSummaryCard'), ui.indexOf('function ridesRateForm'));
    ok(/'Dzēsts lietotājs'/.test(sum) && /else if \(done && !gone\) card\.append\(ridesRateForm/.test(sum), 'kopsavilkums: „Dzēsts lietotājs”, novērtēt nevar');
    ok(/rideOtherDeleted\(h\) \? 'Dzēsts lietotājs'/.test(ui), 'vēstures sarakstā arī');
    const box = vm.createContext({ rideDateText: () => '9. nov. 10:00', Date, String, Set, isNaN });
    vm.runInContext(ui.slice(ui.indexOf('function rideDeleteBlockText'), ui.indexOf('async function ridesDeleteAccount')), box);
    const t = vm.runInContext('rideDeleteBlockText', box);
    const s1 = t([{ kind: 'active_ride', offer_id: 'a', depart_at: 'x' }, { kind: 'active_ride', offer_id: 'a', depart_at: 'x' }]);
    ok(/^Kontu vēl nevar dzēst\./.test(s1) && (s1.match(/vēl nav beidzies/g) || []).length === 1, 'aktīvs brauciens (bez dublikātiem): ' + s1);
    ok(/maksājuma lapa vēl ir atvērta — mēģini pēc \d\d:\d\d/.test(t([{ kind: 'payment_open', offer_id: 'b', until: new Date(Date.now() + 3600000).toISOString() }])), 'atvērta maksājuma lapa ar laiku');
    ok(/Atmaksa par atcelto braucienu/.test(t([{ kind: 'refund_due', offer_id: 'c' }])), 'nepabeigta atmaksa');
  });

  test('A15: dzēšanas plūsma — vispirms pārbaude, tad Stripe konts, tad dzēšana', async () => {
    const ui = fs.readFileSync(path.join(ROOT, 'rides-ui.js'), 'utf8');
    const src = ui.slice(ui.indexOf('function rideDeleteBlockText'), ui.indexOf('// ---------- F13:'));
    const run = async (store, payOn = true) => {
      const calls = [], said = [];
      const box = vm.createContext({ console: { warn() {} }, Date, String, Set, isNaN, rideDateText: () => 'd',
        ridesPayOn: () => payOn, ridesSetSignedOut() {}, ridesHistoryReset() {}, ridesRender() {},
        rides: { store: Object.assign(store(calls), { auth: { forgetLocal() { calls.push('forget'); } } }) } });
      vm.runInContext(src, box);
      await vm.runInContext('ridesDeleteAccount', box)((t) => said.push(t));
      return { calls, said, msg: box.rides.accountMsg };
    };
    const base = (calls, checks, extra = {}) => Object.assign({
      deleteCheck: async () => { calls.push('check'); return checks.shift(); },
      hasDriverAccount: async () => 'acct_X1234567',
      pay: async (a) => { calls.push('pay:' + a); return { closed: true }; },
      deleteAccount: async (u) => { calls.push('delete:' + u); },
    }, extra);
    let r = await run(c => base(c, [{ ok: false, blockers: [{ kind: 'active_ride', offer_id: 'o' }] }]));
    ok(r.calls.join() === 'check' && /nav beidzies/.test(r.said[0]), 'aktīvs brauciens: Stripe konts netiek slēgts, nekas netiek dzēsts — ' + r.calls.join());
    r = await run(c => base(c, [{ ok: false, missing: true, blockers: [] }]));
    ok(r.calls.join() === 'check' && /nav pieejama/.test(r.said[0]), 'datubāzē nav A15 — nedzēš (vecā versija dzēstu otra datus)');
    r = await run(c => base(c, [{ ok: false, blockers: [{ kind: 'refund_due', offer_id: 'o' }] }, { ok: true, blockers: [] }]));
    ok(r.calls.join() === 'check,pay:refund_sync,check,pay:close,delete:null,forget', 'nepabeigta atmaksa: pabeidz, pārbauda vēlreiz, tad dzēš — ' + r.calls.join());
    r = await run(c => base(c, [{ ok: true, blockers: [] }], { pay: async (a) => { c.push('pay:' + a); return { closed: false }; } }));
    ok(r.calls.join() === 'check,pay:close,delete:acct_X1234567,forget' && /īpašnieks slēgs/.test(r.msg.text), 'Stripe neslēdzās → pieraksta īpašniekam');
    r = await run(c => base(c, [{ ok: true, blockers: [] }, { ok: false, blockers: [{ kind: 'payment_open', offer_id: 'o' }] }],
      { pay: async (a) => { c.push('pay:' + a); throw Object.assign(new Error('busy'), { status: 409 }); } }));
    ok(r.calls.join() === 'check,pay:close,check' && /maksājuma lapa/.test(r.said[0]), 'ride-pay atteica (409): nedzēš, parāda iemeslu — ' + r.calls.join());
    r = await run(c => base(c, [{ ok: true, blockers: [] }, { ok: false, blockers: [{ kind: 'active_ride', offer_id: 'o' }] }],
      { deleteAccount: async () => { c.push('delete'); throw Object.assign(new Error('x'), { code: 'busy' }); } }));
    ok(r.calls.join() === 'check,pay:close,delete,check' && /nav beidzies/.test(r.said[0]), 'datubāze atteica (account_busy): parāda iemeslu');
  });

  test('A15: krātuve — account_busy un vecā datubāze', async () => {
    const S = G('SupabaseRideStore');
    // _rest kļūdas forma: { status, body } (rides.js); globālo fetch neaiztiek (citi testi iet paralēli)
    const mk = (status, body) => { const st = Object.create(S.prototype);
      st._rest = async () => { if (status >= 300) throw Object.assign(new Error('Datubāze: ' + status), { status, body }); return JSON.parse(body); }; return st; };
    const c = await mk(404, '{"code":"PGRST202","message":"Could not find the function public.account_delete_check"}').deleteCheck();
    ok(c.missing === true && c.ok === false, 'nav funkcijas → missing (nedzēst)');
    let e = null; try { await mk(400, '{"code":"P0001","message":"account_busy: kontu dzēst vēl nevar"}').deleteAccount(); } catch (x) { e = x; }
    ok(e && e.code === 'busy', 'account_busy → code busy');
    e = null; try { await mk(500, 'x').deleteCheck(); } catch (x) { e = x; }
    ok(e && e.status === 500, 'cita kļūda netiek noslēpta');
    ok((await mk(200, '{"ok":true,"blockers":[]}').deleteCheck()).ok === true, 'atļauts');
  });

  test('A15: Edge funkcijas — close pārbauda pirms Stripe; Stripe paziņojumi ar dzēstu pasažieri', () => {
    const rp = fs.readFileSync(path.join(SUP, 'functions', 'ride-pay', 'index.ts'), 'utf8');
    const close = rp.slice(rp.indexOf("case 'close':"), rp.indexOf("case 'driver_status':"));
    ok(close.indexOf("rpc/account_delete_check") > 0 && close.indexOf("rpc/account_delete_check") < close.indexOf('/close`'), 'close: pārbaude pirms Stripe konta slēgšanas');
    ok(/busy: true/.test(close) && /409\)/.test(close), 'aizņemts → 409, kontu neslēdz');
    ok(/r\.offer\?\.request\?\.user_id \?\? r\.offer\?\.driver_id/.test(rp) && /offer:ride_offers\(driver_id,request:ride_requests\(user_id\)\)/.test(rp), 'sync: pasažieris dzēsts → šofera vārdā');
    const wh = fs.readFileSync(path.join(SUP, 'functions', 'stripe-webhook', 'index.ts'), 'utf8');
    ok(/row\.offer\?\.request\?\.user_id \?\? row\.offer\?\.driver_id/.test(wh) && /offer:ride_offers\(driver_id,request:ride_requests\(user_id\)\)/.test(wh), 'webhook: pasažieris dzēsts → šofera vārdā');
  });

  test('A15: politika un noteikumi — kas paliek, kad nevar dzēst; jauna versija', () => {
    const pr = fs.readFileSync(path.join(ROOT, 'privacy.html'), 'utf8'), te = fs.readFileSync(path.join(ROOT, 'terms.html'), 'utf8');
    const au = fs.readFileSync(path.join(ROOT, 'auth.js'), 'utf8');
    ok((au.match(/CZ_PRIVACY_VERSION = '([\w-]+)'/) || [])[1] >= '2026-11-08' && (au.match(/CZ_TERMS_VERSION = '([\w-]+)'/) || [])[1] >= '2026-11-08', 'jaunas versijas → piekrišanas logs (B23: ≥, ne konkrēta)');
    ok(/Kas paliek otram brauciena dalībniekam/.test(pr) && /~1 km/.test(pr) && /kontu dzēst nevar/.test(pr), 'privacy.html');
    ok(/Izņēmums — kamēr ir aktīvs brauciens/.test(te), 'terms.html');
    const ui = fs.readFileSync(path.join(ROOT, 'rides-ui.js'), 'utf8');
    ok(/Otram brauciena dalībniekam paliek notikušā brauciena ieraksts bez tava vārda/.test(ui), 'dzēšanas apstiprinājuma teksts');
  });
}

// ---------- A16 (audits): citu braucēju punkti — atsevišķa izvēle, ~150 m, redz tikai braucot ap sevi ----------
// Uzvedību datubāzē pārbauda tests/presence-privacy-test.sql (tests/run-sql.sh); šeit — faili un lietotnes loģika.
{
  const ROOT = path.join(__dirname, '..'), SUP = path.join(ROOT, 'supabase');
  test('A16: SQL — piekrišana show_on_map, ~150 m, 60 s, tikai braucot ≤ 15 km, bez anon', () => {
    const sql = fs.readFileSync(path.join(SUP, 'presence-2-privacy.sql'), 'utf8');
    ok(/^29 presence-2-privacy\.sql$/m.test(fs.readFileSync(path.join(SUP, 'ORDER.txt'), 'utf8')), 'ORDER.txt: 29');
    ok(/cz_migration_begin\(29, 'presence-2-privacy\.sql'\)/.test(sql) && /cz_migration_done\(29, 'presence-2-privacy\.sql'\)/.test(sql), 'uzskaite');
    ok(/check \(kind in \('terms', 'privacy', 'speed_share', 'show_on_map'\)\)/.test(sql), 'jauns piekrišanas veids');
    const al = sql.slice(sql.indexOf('function public.presence_allowed'), sql.indexOf('$$;', sql.indexOf('function public.presence_allowed')));
    ok(/kind = 'show_on_map'/.test(al) && !/speed_share/.test(al) && /version >= '2026-11-08'/.test(al), 'rāda tikai ar savu izvēli (ne ar ātruma dalīšanu)');
    ok(/round\(p_lat::numeric \* 700\) \/ 700/.test(sql) && /round\(p_lng::numeric \* 400\) \/ 400/.test(sql), '~150 m');
    ok(/interval '25 seconds'/.test(sql) && /started_at <= now\(\) - interval '60 seconds'/.test(sql), 'ne biežāk kā 25 s; redzams pēc 60 s');
    ok(/drop function if exists public\.presence_nearby\(float8, float8, float8, float8\)/.test(sql), 'vecā publiskā funkcija dzēsta');
    ok(/revoke all on function public\.presence_nearby\(float8, float8, float8\) from public, anon/.test(sql)
       && /grant execute on function public\.presence_nearby\(float8, float8, float8\) to authenticated;/.test(sql), 'tikai pieteicies');
    const nb = sql.slice(sql.indexOf('function public.presence_nearby(p_lat'), sql.indexOf('revoke all on function public.presence_nearby(float8, float8, float8)'));
    ok(/p_speed_kmh < 15/.test(nb) && /interval '12 seconds'/.test(nb) && /<= 15000/.test(nb) && /< 200/.test(nb) && /> 250/.test(nb), 'braucot, ≥ 12 s, ≤ 15 km, iesildīšanās, lēciens');
    ok(!/'user_id'/.test(nb) && /p\.user_id <> me/.test(nb), 'neatdod ID, neatdod mani');
    ok(/create table if not exists public\.presence_viewers/.test(sql) && /revoke all on public\.presence_viewers from public, anon, authenticated/.test(sql), 'skatītāju vietas — tikai serverim');
    ok(/delete from presence_viewers where last_at < now\(\) - interval '10 minutes'/.test(sql.slice(sql.indexOf('function public.cz_cleanup'))), 'tīrīšana 10 min');
    ok(/delete from public\.user_presence p where not public\.presence_allowed\(p\.user_id\)/.test(sql), 'līdzšinējie punkti bez jaunās izvēles — dzēsti');
    const steps = fs.readFileSync(path.join(__dirname, 'run-sql.sh'), 'utf8');
    ok(/s:presence-2-privacy\.sql s:presence-2-privacy\.sql/.test(steps) && /t:presence-privacy-test\.sql/.test(steps), 'run-sql.sh');
  });

  const loadPresence = (over = {}) => {
    const store = {}, calls = [], drawn = [], toasts = [];
    const box = vm.createContext(Object.assign({
      console: { warn() {} }, Date, Math, Promise, setInterval: () => 1, clearInterval() {}, setTimeout,
      localStorage: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } },
      document: { hidden: false, getElementById: () => null, addEventListener() {}, createElement: () => ({ appendChild() {}, querySelector: () => null, dataset: {}, style: {} }) },
      state: { testMode: false }, map: { getZoom: () => 14, getBearing: () => 0, on() {} },
      maplibregl: { Marker: class { constructor() {} setLngLat(p) { drawn.push(p); return this; } addTo() { return this; } remove() {} getElement() { return { querySelector: () => null, dataset: {} }; } } },
      czConsentOk: () => true, czToast: t => toasts.push(t), trShareCurrent: () => true,
      czAuthGet: () => ({ token: async () => { calls.push('token'); return 't'; }, syncTermsConsent: async () => {}, syncConsent: async (k, v, a) => { calls.push(`consent:${k}:${v}:${a}`); } }),
    }, over));
    vm.runInContext(fs.readFileSync(path.join(ROOT, 'presence.js'), 'utf8').replace(/if \(typeof module[\s\S]*$/, ''), box);
    return { box, store, calls, drawn, toasts };
  };
  test('A16: lietotne — savs slēdzis (noklusēti izslēgts), ātruma dalīšana neieslēdz', async () => {
    const P = loadPresence();
    ok(!vm.runInContext('presenceShowOn()', P.box) && !vm.runInContext('presenceSharing()', P.box), 'noklusēti izslēgts, arī ja ātruma dalīšana ieslēgta');
    await vm.runInContext('presenceShowChoice(true, false)', P.box);
    ok(vm.runInContext('presenceSharing()', P.box) && P.calls.includes('consent:show_on_map:2026-11-08:true') && P.calls.includes('token'), 'ieslēdzot — piekrišana serverī (show_on_map)');
    let cleared = 0;
    P.box.reportsApi = { presenceClear: async () => { cleared++; } };
    vm.runInContext('presence.shown = true', P.box);
    await vm.runInContext('presenceShowChoice(false, false)', P.box);
    ok(!vm.runInContext('presenceShowOn()', P.box) && cleared === 1 && P.calls.includes('consent:show_on_map:2026-11-08:false'), 'izslēdzot — noņem uzreiz un pieraksta „nē”');
    P.store['cz.presence.show'] = 'yes'; P.store['cz.presence.showVer'] = '2026-11-01';
    ok(!vm.runInContext('presenceShowOn()', P.box), 'vecāka teksta „jā” neder');
    P.store['cz.presence.showVer'] = '2026-11-08'; P.box.state.testMode = true;
    ok(!vm.runInContext('presenceSharing()', P.box), 'testa režīmā nerāda');
  });
  test('A16: lietotne — citus redz tikai braucot, ar savu vietu; „throttled” saglabā punktus', async () => {
    const P = loadPresence();
    const asked = [];
    let reply = { ok: true, points: [{ lat: 56.95, lng: 24.1, heading: 90, skin: null, age_s: 10 }] };
    P.box.reportsApi = { presenceNearby: async p => { asked.push(p); return reply; } };
    await vm.runInContext('presencePoll()', P.box);
    ok(asked.length === 0, 'bez GPS — nejautā serverim');
    vm.runInContext('presence.me = { lat: 56.9512345, lng: 24.1056789, kmh: 8, acc: 10, t: Date.now() }', P.box);
    await vm.runInContext('presencePoll()', P.box);
    ok(asked.length === 0, 'stāvot / lēni — nejautā');
    vm.runInContext('presence.me.kmh = 52.4', P.box);
    await vm.runInContext('presencePoll()', P.box);
    ok(asked.length === 1 && asked[0].p_lat === 56.95123 && asked[0].p_speed_kmh === 52 && !('min_lat' in asked[0]), 'braucot — sava vieta un ātrums (nevis kartes laukums)');
    ok(P.drawn.length === 1, 'punkts uzzīmēts');
    reply = { ok: false, reason: 'throttled', points: [] };
    await vm.runInContext('presencePoll()', P.box);
    ok(vm.runInContext('presence.markers.length', P.box) === 1, 'throttled — punkti paliek');
    reply = { ok: false, reason: 'warming_up', points: [] };
    await vm.runInContext('presencePoll()', P.box);
    ok(vm.runInContext('presence.markers.length', P.box) === 0, 'iesildās — nekas nav redzams');
    vm.runInContext('presence.me.t = Date.now() - 60000', P.box);
    await vm.runInContext('presencePoll()', P.box);
    ok(asked.length === 3, 'novecojis GPS — nejautā');
    const R = G('ReportsApi');
    const api = Object.create(R.prototype); api.auth = { hasSession: () => false };
    api._rpc = async () => { throw new Error('nedrīkst'); };
    const r = await api.presenceNearby({ p_lat: 1, p_lng: 2, p_speed_kmh: 50 });
    ok(r.ok === false && r.reason === 'no_account', 'bez konta — pieprasījums netiek sūtīts');
  });
  test('A16: teksti — iestatījumi, Garāža, ātruma dalīšana, privātuma politika', () => {
    for (const f of ['index.html']) {
      const h = fs.readFileSync(path.join(ROOT, f), 'utf8');
      ok(/<b>Rādīt mani citu kartē<\/b>/.test(h) && /<input type="checkbox" id="presenceShow" class="switch">/.test(h), f + ': slēdzis (bez checked)');
      ok(!/kad brauc un ir ieslēgts „Palīdzēt citiem”/.test(h) && /ieslēgts „Rādīt mani citu kartē”/.test(h), f + ': Garāžas teksts');
    }
    const tr = fs.readFileSync(path.join(ROOT, 'traffic-gl.js'), 'utf8');
    ok(!/citi braucēji kartē redz/.test(tr) && !/presenceStop/.test(tr), 'ātruma dalīšana vairs nerāda tevi citiem');
    const pr = fs.readFileSync(path.join(ROOT, 'privacy.html'), 'utf8');
    ok(/~150 m/.test(pr) && /Citu braucēju redzēšana/.test(pr) && /līdz 15 km/.test(pr) && /noklusēti izslēgta/.test(pr), 'privacy.html §6');
    ok((fs.readFileSync(path.join(ROOT, 'auth.js'), 'utf8').match(/CZ_PRIVACY_VERSION = '([\w-]+)'/) || [])[1] >= '2026-11-08b' && (pr.match(/<p class="ver">Versija ([^ ·<]+)/) || [])[1] >= '2026-11-08b', 'jauna politikas versija (B23: ≥)');
  });
}

// ---------- B02 (audits 2): atvērtie braucieni šoferiem aptuveni — bez vārda, adreses, piezīmes ----------
// Uzvedību datubāzē pārbauda tests/open-privacy-test.sql (run-sql.sh); šeit — fails, krātuve un kartītes.
{
  const ROOT = path.join(__dirname, '..'), SUP = path.join(ROOT, 'supabase');
  test('B02: SQL — tabulu redz tikai pasažieris un pieņemtais šoferis; aptuvenais saraksts bez identitātes', () => {
    const sql = fs.readFileSync(path.join(SUP, 'rides-18-open-privacy.sql'), 'utf8');
    ok(/^30 rides-18-open-privacy\.sql$/m.test(fs.readFileSync(path.join(SUP, 'ORDER.txt'), 'utf8')), 'ORDER.txt: 30');
    ok(/cz_migration_begin\(30, 'rides-18-open-privacy\.sql'\)/.test(sql) && /cz_migration_done\(30,/.test(sql), 'uzskaite');
    const pol = sql.slice(sql.indexOf('create policy requests_read'), sql.indexOf(';', sql.indexOf('create policy requests_read')));
    ok(!/status = 'open'/.test(pol) && !/has_offer_on/.test(pol) && /user_id = auth\.uid\(\) or public\.ride_request_exact\(id\)/.test(pol), 'politika bez „open” un bez jebkura piedāvājuma');
    ok(/driver_id = auth\.uid\(\) and was_accepted/.test(sql), 'precīzi — tikai pieņemtajam šoferim');
    for (const fn of ['ride_requests_open', 'ride_requests_coarse']) {
      const body = sql.slice(sql.indexOf('function public.' + fn + '('), sql.indexOf('revoke all on function public.' + fn));
      ok(/round\(r\.from_lat::numeric \* 100\) \/ 100/.test(body) && /round\(r\.from_lng::numeric \* 60\) \/ 60/.test(body), fn + ': ~1 km');
      ok(!/r\.note|r\.from_name,|r\.user_id,|profiles/.test(body.replace(/ride_area\(r\.(from|to)_name\)/g, '')), fn + ': bez piezīmes, adreses, ID, vārda');
      ok(new RegExp('revoke all on function public\\.' + fn + '\\([^)]*\\) from public, anon;').test(sql), fn + ': ne anon');
    }
    const steps = fs.readFileSync(path.join(__dirname, 'run-sql.sh'), 'utf8');
    ok(/s:rides-18-open-privacy\.sql s:rides-18-open-privacy\.sql/.test(steps) && /t:open-privacy-test\.sql/.test(steps), 'run-sql.sh');
  });
  test('B02: krātuve — aptuvenais saraksts, vecā datubāze, gaidošie piedāvājumi', async () => {
    const conv = G('rideCoarseToReq');
    const r = conv({ id: 'q1', from_lat: '56.95', from_lng: '24.1', from_area: 'Rīga', to_lat: 56.97, to_lng: 24.15, to_area: '', depart_at: 'x', seats: 2, status: 'open', mine: false, pas_avg: '4.5', pas_count: 3, pas_rides: 7 }, 'me');
    ok(r.coarse && r.from_lat === 56.95 && r.from_name === 'Ap Rīga (~1 km)' && r.to_name === 'Galamērķis (~1 km)' && r.note === '' && r.user_id === null && r.passenger === null, 'pārveidošana');
    ok(r.rating.avg === 4.5 && r.rating.count === 3, 'vērtējums līdzi');
    ok(conv({ id: 'q2', mine: true }, 'me').user_id === 'me', 'savējo atpazīst (lai neredzētu pats sevi)');
    const S = G('SupabaseRideStore');
    const mk = (handler) => { const st = Object.create(S.prototype); Object.defineProperty(st, 'auth', { value: { userId: 'me' } }); const calls = []; st._rest = async (p, o) => { calls.push(p); return handler(p, o); }; return { st, calls }; };
    let { st, calls } = mk(p => p === 'rpc/ride_requests_open' ? [{ id: 'a', from_lat: 1, from_lng: 2, to_lat: 3, to_lng: 4, mine: false }] : []);
    const list = await st.openRequests({ s: 1, w: 2, n: 3, e: 4 });
    ok(calls.join() === 'rpc/ride_requests_open' && list[0].coarse, 'jaunais ceļš — tikai servera funkcija');
    ({ st, calls } = mk(p => { if (p.startsWith('rpc/')) throw Object.assign(new Error('x'), { status: 404, body: '{"code":"PGRST202","message":"Could not find the function public.ride_requests_open"}' }); return [{ id: 'old' }]; }));
    const old = await st.openRequests(null);
    ok(old[0].id === 'old' && calls[1].startsWith('ride_requests?status=eq.open'), 'pirms SQL Nr. 30 — vecais ceļš');
    ({ st, calls } = mk(p => p.startsWith('ride_offers') ? [{ id: 'o1', request_id: 'q1', status: 'pending', request: null }, { id: 'o2', request_id: 'q2', status: 'accepted', request: { id: 'q2', user_id: 'p2', status: 'matched', passenger: { name: 'Anna' } } }]
      : p === 'rpc/ride_requests_coarse' ? [{ id: 'q1', from_lat: 1, from_lng: 2, to_lat: 3, to_lng: 4, status: 'open', mine: false }] : []));
    const offers = await st.myOffers();
    ok(offers.length === 2 && offers.find(o => o.id === 'o1').request.coarse && offers.find(o => o.id === 'o2').passenger.name === 'Anna', 'gaidošajam — aptuveni, pieņemtajam — precīzi');
  });
  test('B02: kartītes — „Pasažieris” bez vārda, paskaidrojums, vērtējums', () => {
    const ui = fs.readFileSync(path.join(ROOT, 'rides-ui.js'), 'utf8');
    const open = ui.slice(ui.indexOf('function ridesOpenCard'), ui.indexOf('function ridesMyOfferCard'));
    ok(/ridesReqPerson\(r, r\.passenger, '', meta\)/.test(open) && /r\.coarse \? rEl\('p', \{ class: 'fine r-coarse', text: RIDES_COARSE_HINT \}\)/.test(open), 'atvērtā kartīte');
    ok(/r\.coarse \? ridesPerson\(\{ name: 'Pasažieris' \}, '', extra, 'req:' \+ r\.id\)/.test(ui), 'bez vārda; vērtējums pēc pieprasījuma');
    ok(/ridesCoarseRatings\(\[\.\.\.rides\.openList/.test(ui), 'vērtējumi no servera');
    ok(/Precīzu vietu, vārdu un piezīmi redz tikai šoferis, kura piedāvājumu pieņemsi/.test(ui), 'pasažierim paskaidrots formā');
    ok(/Kamēr brauciens gaida šoferi, citi pieteikušies lietotāji redz tikai aptuvenu vietu/.test(fs.readFileSync(path.join(ROOT, 'privacy.html'), 'utf8')), 'privātuma politika');
  });
}

// ---------- B03 (audits 2): kopbrauciena maksa — ceļa izdevumu daļa, ne peļņa ----------
// Uzvedību datubāzē pārbauda tests/cost-share-test.sql (run-sql.sh); šeit — fails, formula, teksti, noteikumi.
{
  const ROOT = path.join(__dirname, '..'), SUP = path.join(ROOT, 'supabase');
  test('B03: SQL — griesti attālums × 1,3 × 12 c/km (≥ 2 €), cap_cents šoferu sarakstā', () => {
    const sql = fs.readFileSync(path.join(SUP, 'rides-19-cost-share.sql'), 'utf8');
    ok(/^31 rides-19-cost-share\.sql$/m.test(fs.readFileSync(path.join(SUP, 'ORDER.txt'), 'utf8')), 'ORDER.txt: 31');
    ok(/cz_migration_begin\(31, 'rides-19-cost-share\.sql'\)/.test(sql) && /cz_migration_done\(31,/.test(sql), 'uzskaite');
    ok(/greatest\(200,/.test(sql) && /\* 1\.3 \* 12\)\)::int/.test(sql) && /6371/.test(sql), 'formula');
    ok(/function public\.ride_fare_cap_cents\(rid uuid\)[\s\S]*?ride_cost_cap\(from_lat, from_lng, to_lat, to_lng\)/.test(sql), 'trigeris izmanto jauno formulu');
    ok(!/select 30000/.test(sql), 'vairs ne 300 €');
    for (const fn of ['ride_requests_open', 'ride_requests_coarse']) {
      const body = sql.slice(sql.indexOf('create function public.' + fn + '('), sql.indexOf('revoke all on function public.' + fn));
      ok(/pas_rides int, cap_cents int\)/.test(body) && /ride_cost_cap\(r\.from_lat, r\.from_lng, r\.to_lat, r\.to_lng\)/.test(body), fn + ': cap_cents no precīzās vietas');
      ok(!/r\.note|r\.user_id,|profiles/.test(body), fn + ': B02 privātums saglabāts');
      ok(new RegExp('revoke all on function public\\.' + fn + '\\([^)]*\\) from public, anon;').test(sql), fn + ': ne anon');
    }
    const steps = fs.readFileSync(path.join(__dirname, 'run-sql.sh'), 'utf8');
    ok(/s:rides-19-cost-share\.sql s:rides-19-cost-share\.sql/.test(steps) && /t:cost-share-test\.sql/.test(steps), 'run-sql.sh');
    ok(/\| 31 \| rides-19-cost-share\.sql/.test(fs.readFileSync(path.join(SUP, 'MIGRATIONS.md'), 'utf8')), 'MIGRATIONS.md');
  });
  test('B03: lietotne — tā pati formula, servera cap_cents priekšroka', () => {
    const cap = G('rideFareCapCents'), conv = G('rideCoarseToReq');
    eq(G('RIDE_CENTS_PER_KM'), 12, '12 c/km');
    const c = conv({ id: 'q', from_lat: 56.95, from_lng: 24.1, to_lat: 56.5, to_lng: 21.0, cap_cents: '3044', mine: false }, 'me');
    eq(c.cap_cents, 3044, 'cap_cents pārnests');
    eq(cap(c), 3044, 'noapaļotai vietai — servera precīzais skaitlis');
    eq(conv({ id: 'q', mine: false }, 'me').cap_cents, undefined, 'vecā datubāze — bez cap_cents');
    eq(cap({ from_lat: 56.9496, from_lng: 24.1052, to_lat: 56.5047, to_lng: 21.0108 }), 3044, 'sakrīt ar SQL (Rīga → Liepāja 3044)');
  });
  test('B03: teksti — „ceļa izdevumu daļa”, noteikumi, versijas', () => {
    const ui = fs.readFileSync(path.join(ROOT, 'rides-ui.js'), 'utf8');
    ok(ui.includes("text: `Ceļa izdevumi, līdz ${rideMoney(cap, pay.currency)}`"), 'cenas lauks (bez licences — izdevumu griesti; valūta no valstu datiem — K6)');
    ok(/kopbrauciens nav peļņas pārvadājums/.test(ui) && /Summa pārsniedz ceļa izmaksas/.test(ui), 'paziņojumi');
    ok(!/līdz 300 €/.test(ui), 'vairs nav 300 €');
    for (const f of ['index.html']) {
      const h = fs.readFileSync(path.join(ROOT, f), 'utf8');
      ok(/ne vairāk kā aptuvenās ceļa izmaksas \(~12 c\/km\)/.test(h), f + ': noteikumi lietotnē');
    }
    const t = fs.readFileSync(path.join(ROOT, 'terms.html'), 'utf8');
    ok(t.includes('<b>Kopbrauciens</b> (šoferis bez licences) ir izdevumu dalīšana, ne peļņas pārvadājums') && /attālums × 1,3 × 12 c\/km, vismaz 2 €/.test(t), 'terms.html: kopbrauciens bez licences');
    ok(t.includes('<b>Brauciens ar licencētu pārvadātāju:</b> cenu aprēķina lietotne pēc tarifa'), 'terms.html: licencēts pārvadātājs — tarifs');
    ok((fs.readFileSync(path.join(ROOT, 'auth.js'), 'utf8').match(/CZ_TERMS_VERSION = '([\w-]+)'/) || [])[1] >= '2026-11-29', 'jauna noteikumu versija (≥ 2026-11-29 — tā prasīja piekrišanu)');
  });
}

// ---------- B04 (audits 2): ārējie servisi — adreses vienā vietā, rezerves maršruta serveris, laikapstākļu starpnieks ----------
{
  const ROOT = path.join(__dirname, '..');
  const rd = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
  test('B04: services.js — visi serveri CSP un netguard sarakstā; lapā tūlīt pēc netguard.js', () => {
    const S = require('../services.js'), ng = require('../netguard.js');
    const h = rd('index.html');
    const csp = (h.match(/connect-src ([^;]+);/) || [])[1];
    const urls = [...S.CZ_SERVICES.route, S.CZ_SERVICES.routeFoot, S.CZ_SERVICES.photon, S.CZ_SERVICES.nominatim, S.CZ_SERVICES.weather];
    for (const u of urls) {
      const host = S.czServiceHost(u);
      ok(host && csp.split(/\s+/).includes('https://' + host), host + ': CSP connect-src');
      ok(ng.CZ_NET_POLICY[host] || /\.supabase\.co$/.test(host), host + ': netguard ierobežojums');
    }
    eq(S.CZ_SERVICES.route.length, 2, 'galvenais + rezerves maršruta serveris');
    ok(/routing\.openstreetmap\.de\/routed-car\//.test(S.CZ_SERVICES.route[1]), 'rezerve — FOSSGIS auto profils');
    const scripts = [...h.matchAll(/<script (?:defer |type="module" )src="([\w.-]+\.js)\?v=/g)].map(m => m[1]);
    eq(scripts[1], 'services.js', 'services.js tūlīt pēc netguard.js (pirms nav.js, places.js, app-gl.js)');
    ok(/redirect\.js/.test(rd('index-gl.html')), 'index-gl.html — pāradresācija (B16)');
    ok(!/apikey|OPEN_METEO_KEY|sk_/.test(rd('services.js').replace(/\/\/.*$/gm, '')), 'services.js kodā nav atslēgu');
  });
  test('B04: kodā vairs nav ierakstītu maršruta / meklēšanas / laikapstākļu adrešu (ielādētajos failos)', () => {
    const hard = /https:\/\/(router\.project-osrm\.org|routing\.openstreetmap\.de|photon\.komoot\.io|nominatim\.openstreetmap\.org|api\.open-meteo\.com)/;
    for (const f of ['nav.js', 'park-gl.js', 'places.js', 'app-gl.js', 'rides-ui.js']) ok(!hard.test(rd(f).replace(/^\s*\/\/.*$/gm, '')), f + ': adrese tikai services.js');
    const a = czAppSrc();
    ok(/CZ_SERVICES\.weather \+ '\?latitude='/.test(a) && /czServiceIsOwn\(url\) \? \{ headers: \{ apikey: RIDES_CONFIG\.anonKey/.test(a), 'laikapstākļi: adrese no services.js; mūsu funkcijai — publiskā atslēga');
    eq((a.match(/const WEATHER_FIELDS = '([^']+)'/) || [])[1], (rd('supabase/functions/weather/index.ts').match(/const WEATHER_FIELDS = '([^']+)'/) || [])[1], 'tie paši lauki lietotnē un funkcijā');
  });
  // ctx.fetch ir kopīgs ar citiem asinhronajiem testiem (v127 u.c.) — sāk tikai pēc tiem
  const afterOthers = fn => () => Promise.all(pending.slice()).then(fn);
  test('B04: osrmFetch — rezerves serveris pēc kļūmes, bet ne pēc „nav maršruta”', afterOthers(async () => {
    const osrm = G('osrmFetch'), S = G('CZ_SERVICES');
    const run = async (beh, cooling) => {
      const seen = [];
      ctx.fetch = async u => { const i = S.route.findIndex(b => u.startsWith(b)); seen.push(i); const r = beh[i];
        if (r === 'net') throw new TypeError('Failed to fetch');
        return { ok: r === 200, status: r, json: async () => ({ code: 'Ok', from: i }) }; };
      ctx.czNetCooling = cooling ? h => h === 'router.project-osrm.org' : undefined;
      let out, e = null; try { out = await osrm([{ lat: 56.95, lng: 24.1 }, { lat: 56.96, lng: 24.2 }]); } catch (x) { e = x; }
      return { seen, out, e };
    };
    let r = await run([200, 200]); eq(r.seen.join(), '0', 'galvenais atbild — rezerves nejautā'); eq(r.out.from, 0);
    r = await run(['net', 200]); eq(r.seen.join(), '0,1', 'tīkla kļūda → rezerve'); eq(r.out.from, 1);
    r = await run([503, 200]); eq(r.out.from, 1, '503 → rezerve');
    r = await run([429, 200]); eq(r.out.from, 1, '429 → rezerve');
    r = await run([400, 200]); eq(r.seen.join(), '0', '400 (nav maršruta) — rezerves nejautā'); ok(r.e && r.e.status === 400, '400 kļūda tālāk');
    r = await run(['net', 'net']); ok(r.e && r.seen.join() === '0,1', 'abi neatbild → kļūda');
    r = await run([200, 200], true); eq(r.seen.join(), '1', 'galvenais pauzē (netguard) → vispirms rezerve');
    ok(/steps=true/.test(String(G('osrmFetch'))), 'parametri nemainīti');
    delete ctx.fetch; delete ctx.czNetCooling;
  }));
  test('08.12: osrmFetch — lēns galvenais → rezerves serveris paralēli (≤ ~4 s), atbilde no ātrākā; žurnālā bez koordinātām', afterOthers(async () => {
    const osrm = G('osrmFetch'), S = G('CZ_SERVICES'), seen = [], diag = [];
    ctx.czReportError = (e, w) => diag.push(w + ' ' + e.message);
    ctx.fetch = (u, o) => { const i = S.route.findIndex(b => u.startsWith(b)); seen.push(i);
      if (i === 0) return new Promise((_, no) => o.signal.addEventListener('abort', () => no(Object.assign(new Error('aborted'), { name: 'AbortError' }))));   // „karājas”
      return Promise.resolve({ ok: true, status: 200, json: async () => ({ code: 'Ok', from: i }) }); };
    const t0 = Date.now();
    const out = await osrm([{ lat: 56.95, lng: 24.1 }, { lat: 56.96, lng: 24.2 }]);
    const ms = Date.now() - t0;
    ok(out.from === 1 && seen.join() === '0,1' && ms < 6000, 'galvenais karājas → atbilde no rezerves (' + ms + ' ms)');
    const nv = rd('nav.js');
    ok(nv.includes('const OSRM_TRY_MS = 7000, OSRM_HEDGE_MS = 3000') && nv.includes('hedge = setTimeout(start, OSRM_HEDGE_MS);'), 'V1: rezerve paralēli pēc 3 s; galvenajam ≤ 7 s → kopā ≤ 10 s');
    eq(diag.length, 0, 'ātrāk par 8 s — žurnālā nekas');
    const nav = rd('nav.js');
    ok(nav.includes("czReportError({ message: kind + ' ' + ms + 'ms; ' + tries.map(t => t.host + '=' + t.r + '/' + t.ms + 'ms')") && !/osrmDiag[^\n]*(lat|lng|path)/.test(nav), 'diagnostika: serveris, statuss, ms, tīkls — bez koordinātām');
    ok(nav.includes('first.more = viaSearch().catch(() => null)') && czAppSrc().includes("requestRoutes(from, to, 3, { later: true })"), 'kartīte parādās ar pirmo atbildi; alternatīvas — pēc tam');
    const tg = rd('traffic-gl.js'), au = rd('auth.js');
    ok(tg.includes("czReportError(e, 'auth speed_share')") && au.includes("anonymous_provider_disabled/.test(c)) return 'Serverī šobrīd nevar izveidot anonīmu kontu"), 'anonīmie konti izslēgti — patiess paziņojums + žurnāls (nevis „nav savienojuma”)');
    delete ctx.fetch; delete ctx.czReportError;
  }));
  test('V6: Overpass — automātiska pārslēgšanās uz ES rezervi (Private.coffee), ne abiem reizē', afterOthers(async () => {
    const S = G('CZ_SERVICES'), a = rd('app-osm-gl.js');
    const src = a.slice(a.indexOf('const OVERPASS_HEDGE_MS'), a.indexOf('// ---------- OSM dati pa šūnām'));
    const env = {};
    const fo = new Function('env', 'OVERPASS_URLS', 'onceInflight', 'AbortController',
      `const fetch = (...a) => env.fetch(...a); const czNetHealth = h => env.czNetHealth ? env.czNetHealth(h) : { cooling: false, fail: 0, avgMs: 0 };\n${src}\nreturn fetchOverpass;`)(
      env, S.overpass, (k, fn) => fn(), AbortController);
    eq(S.overpass.length, 2);
    const run = async (beh, cooling, q) => {
      const seen = [];
      env.fetch = async (u, o) => { const i = S.overpass.indexOf(u); seen.push(i); ok(o && o.method === 'POST', 'POST (Private.coffee noteikumi)');
        const r = beh[i]; if (r === 'net') throw new TypeError('Failed to fetch');
        return { ok: r === 200, status: r, json: async () => ({ elements: [], from: i }) }; };
      env.czNetHealth = cooling ? h => ({ cooling: h === 'overpass-api.de', fail: 0, avgMs: 0 }) : undefined;
      let out, e = null; try { out = await fo(q, 3000); } catch (x) { e = x; }
      return { seen, out, e };
    };
    let r = await run([200, 200], false, '[out:json];node(1);out;'); eq(r.seen.join(), '0', 'galvenais atbild — rezervi nejautā'); eq(r.out.from, 0);
    r = await run([503, 200], false, '[out:json];node(2);out;'); eq(r.seen.join(), '0,1', '503 → uzreiz rezerve'); eq(r.out.from, 1);
    r = await run(['net', 200], false, '[out:json];node(3);out;'); eq(r.out.from, 1, 'tīkla kļūda → rezerve');
    r = await run([200, 200], true, '[out:json];node(4);out;'); eq(r.seen.join(), '1', 'galvenais pauzē pēc 429 → vispirms rezerve');
    r = await run(['net', 'net'], false, '[out:json];node(5);out;'); ok(r.e && r.seen.join() === '0,1', 'abi neatbild → kļūda (lietotne rāda kešu)');
    const ng = rd('netguard.js');
    ok(ng.includes("'overpass.private.coffee':     { gap: 1000, conc: 2, minPause: 30000 }"), 'limiti: ≤ 2 vienlaicīgi, ≥ 1 s, pēc 429 ≥ 30 s');
    ok(rd('index.html').includes('<meta name="referrer" content="strict-origin-when-cross-origin">'), 'Referer identificē lietotni (User-Agent pārlūks mainīt neļauj)');
    ok(['privacy.html', 'privacy-en.html', 'privacy-ru.html'].every(f => rd(f).includes('Private.coffee')), 'privātuma politikā (precizējums)');
  }));
  test('B04: atsauces „Datu avoti” (OSM, Open-Meteo CC BY 4.0, maršruti, „Labot karti”)', () => {
    const h = rd('index.html');
    ok(/href="https:\/\/www\.openstreetmap\.org\/copyright"/.test(h) && /href="https:\/\/open-meteo\.com\/"[^>]*>Open-Meteo\.com<\/a> \(CC BY 4\.0\)/.test(h), 'OSM un Open-Meteo saites');
    ok(/FOSSGIS routing\.openstreetmap\.de/.test(h) && /href="https:\/\/www\.openstreetmap\.org\/fixthemap"/.test(h), 'maršruti + „Labot karti” (FOSSGIS noteikumi)');
  });
  test('B04: fokusa slazds neskaita aizvērtas <details> saturu (saites „Datu avotos”)', () => {
    const sh = rd('sheets.js');
    ok(/function czShInClosedDetails\(el\)/.test(sh) && /&& !czShInClosedDetails\(el\)\);/.test(sh), 'filtrs');
  });
  test('B04: weather funkcija — atslēga tikai no Secrets, nekur neatdota; ierobežojumi', () => {
    const w = rd('supabase/functions/weather/index.ts');
    ok(/Deno\.env\.get\('OPEN_METEO_KEY'\)/.test(w) && !/apikey: '[^']/.test(w), 'atslēga no Secrets');
    ok(/customer-api\.open-meteo\.com/.test(w), 'maksas adrese');
    ok(/if \(!KEY\) return err\(/.test(w) && !/\/\/api\.open-meteo\.com/.test(w), 'bez atslēgas — kļūda, nevis bezmaksas API (citādi visi lietotāji no vienas IP)');
    ok(/Math\.round\(n \* 100\) \/ 100/.test(w) && /TTL_MS = 10 \* 60 \* 1000/.test(w) && /PER_MIN = 30/.test(w), 'noapaļošana, kešs, limits');
    ok(/console\.warn\('Open-Meteo atbilde', r\.status\)/.test(w) && !/console\.\w+\([^)]*(UPSTREAM|q\b|KEY)/.test(w), 'žurnālā nav adreses ar atslēgu');
    ok(/if \(Deno\.env\.get\('CZ_TEST'\) !== '1'\) Deno\.serve\(handle\)/.test(w), 'serveris ieslēdzas (tikai testos — ne)');
    ok(fs.existsSync(path.join(__dirname, 'weather-fn-test.ts')), 'deno tests');
  });
}

// ---------- B05 (audits 2): bez Krievijas servera; jsDelivr konkrētai versijai; politikā visi karšu pakalpojumi ----------
{
  const ROOT = path.join(__dirname, '..');
  const rd = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
  test('B05: maps.mail.ru nekur kodā, CSP un netguard; Overpass — tikai ES serveris no services.js', () => {
    const code = f => rd(f).replace(/^\s*\/\/.*$/gm, '').replace(/\/\/ B05.*$/gm, '');
    for (const f of ['app-gl.js', 'app-osm-gl.js', 'netguard.js', 'index.html', 'admin.html', 'tools/build-osm.mjs', 'services.js'])
      ok(!/mail\.ru/.test(code(f)), f + ': bez mail.ru');
    const S = require('../services.js');
    eq(JSON.stringify(S.CZ_SERVICES.overpass), JSON.stringify(['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter']), 'ES serveri: FOSSGIS + rezerve Private.coffee (V6)');
    const NG = rd('netguard.js');
    for (const u of S.CZ_SERVICES.overpass) ok(NG.includes("'" + S.czServiceHost(u) + "': { gap: 1000, conc: 2, minPause: 30000 }") || NG.includes("'" + S.czServiceHost(u) + "':"), 'netguard limiti: ' + u);
    ok(/^const OVERPASS_URLS = CZ_SERVICES\.overpass;$/m.test(czAppSrc()), 'app-gl.js ņem no services.js');
    const csp = (rd('index.html').match(/connect-src ([^;]+);/) || [])[1];
    for (const u of S.CZ_SERVICES.overpass) ok(csp.includes('https://' + S.czServiceHost(u)), 'CSP: ' + u);
    ok(!/mail\.ru/.test(rd('tools/build-osm.mjs').split('\n').find(l => /^const URLS/.test(l)).replace(/;\s+\/\/.*$/, '')), 'nakts dati bez mail.ru');
  });
  test('B05: Mapillary ikonas — jsDelivr konkrētam commit, nevis @master', () => {
    const m = rd('mapillary.js');
    const line = m.split('\n').find(l => /^const MLY_ICON_URL/.test(l));
    ok(/mapillary_sprite_source@[0-9a-f]{40}\/package_signs\/';$/.test(line) && !/@master/.test(line), 'piesaistīts commit');
  });
  test('B05: privātuma politika — visi ārējie karšu pakalpojumi, valstis; jauna versija', () => {
    const pr = rd('privacy.html');
    for (const w of ['routing.openstreetmap.de', 'overpass-api.de', 'jsDelivr', 'OpenStreetMap API', 'Open-Meteo (Šveice)', 'Mapillary (Meta Platforms)', 'Google Fonts', 'Lietotne neizmanto serverus Krievijā'])
      ok(pr.includes(w), 'politikā: ' + w);
    ok((pr.match(/<p class="ver">Versija ([^ ·<]+)/) || [])[1] >= '2026-11-10' && pr.includes('<p>2026-11-10: '), 'versija + izmaiņu ieraksts (B23: ≥)');
    ok((rd('auth.js').match(/CZ_PRIVACY_VERSION = '([\w-]+)'/) || [])[1] >= '2026-11-10', 'auth.js → piekrišanas logs');
    // katrs CSP connect-src ārējais serveris ir minēts politikā (pēc nosaukuma vai adreses)
    const NAMES = { 'pkqusuoicxmwcgwsrdqy.supabase.co': 'Supabase', 'tiles.openfreemap.org': 'OpenFreeMap', 'tile.openstreetmap.org': 'OpenStreetMap',
      'overpass-api.de': 'overpass-api.de', 'overpass.private.coffee': 'Private.coffee', 'graph.mapillary.com': 'Mapillary', 'tiles.mapillary.com': 'Mapillary', 'api.openstreetmap.org': 'OpenStreetMap API',
      'api.open-meteo.com': 'Open-Meteo', 'router.project-osrm.org': 'project-osrm.org', 'routing.openstreetmap.de': 'routing.openstreetmap.de',
      'photon.komoot.io': 'Photon', 'nominatim.openstreetmap.org': 'Nominatim' };
    const csp = (rd('index.html').match(/connect-src ([^;]+);/) || [])[1].split(/\s+/).filter(x => /^https:\/\//.test(x)).map(x => x.slice(8));
    for (const h of csp) ok(NAMES[h] && pr.includes(NAMES[h]), h + ': minēts politikā');
  });
}

// ---------- B06 (audits 2): personīgais e-pasts — ne failos, ne jaunos commit ----------
{
  const ROOT = path.join(__dirname, '..');
  test('B06: neviens fails nesatur personīgu e-pastu (tikai atbalsta adrese)', () => {
    const skip = /(^|\/)(\.git|node_modules|vendor|data)(\/|$)|\.(png|jpe?g|gif|webp|ico|pdf|mov|mp4|jar|keystore|woff2?|ttf|zip|gz)$/i;
    const walk = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => {
      const p = path.join(d, e.name), rel = path.relative(ROOT, p).split(path.sep).join('/');
      if (skip.test(rel)) return [];
      return e.isDirectory() ? walk(p) : [rel];
    });
    const files = walk(ROOT);
    ok(files.length > 50, 'pārbaudīti faili: ' + files.length);
    const bad = [];
    for (const f of files) {
      const t = fs.readFileSync(path.join(ROOT, f), 'utf8');
      for (const m of t.matchAll(/[A-Za-z0-9._%+-]+@(gmail|inbox|yahoo|outlook|hotmail|icloud)\.[a-z]{2,}/gi))
        if (m[0].toLowerCase() !== 'support.travel24@gmail.com') bad.push(f);
    }
    eq(bad.join(', '), '', 'personīgas adreses failos');
  });
  test('B06: CI pārbauda jauno commit autorus (tikai GitHub noreply)', () => {
    const y = fs.readFileSync(path.join(ROOT, '.github/workflows/tests.yml'), 'utf8');
    ok(/authors:\n\s+name: Commit autori bez personīga e-pasta \(B06\)/.test(y) && /run: bash tools\/check-authors\.sh/.test(y), 'darbs tests.yml');
    ok(/BEFORE: \$\{\{ github\.event\.before \}\}/.test(y) && /BASE: \$\{\{ github\.event\.pull_request\.base\.sha \}\}/.test(y), 'tikai jaunie commit (vēsturi nepārraksta)');
    const sh = fs.readFileSync(path.join(ROOT, 'tools/check-authors.sh'), 'utf8');
    ok(sh.includes("ok_re='(@users\\.noreply\\.github\\.com|^noreply@github\\.com)$'"), 'atļautās adreses');
    ok(/domēns: \$\{e#\*@\}/.test(sh) && !/echo[^\n]*\$e\b/.test(sh.replace(/\$\{e#\*@\}/g, '')), 'žurnālā tikai domēns, ne adrese');
  });
  if (process.platform !== 'win32') test('B06: check-authors.sh — atsaka personīgu, pieņem noreply', () => {
    const cp = require('child_process'), os = require('os');
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'b06-'));
    const git = (args, env = {}) => cp.execFileSync('git', args, { cwd: d, env: { ...process.env, ...env }, stdio: 'pipe' }).toString();
    git(['init', '-q']);
    const mk = (mail, msg) => git(['-c', 'user.name=T', '-c', 'user.email=' + mail, 'commit', '-q', '--allow-empty', '-m', msg]);
    const run = range => { try { return { code: 0, out: cp.execFileSync('bash', [path.join(ROOT, 'tools/check-authors.sh'), ...(range ? [range] : [])], { cwd: d, stdio: 'pipe' }).toString() }; }
      catch (e) { return { code: e.status, out: String(e.stdout) }; } };
    mk('someone@example.org', 'vecs');
    mk('1+t@users.noreply.github.com', 'jauns');
    eq(run().code, 0, 'pēdējais commit noreply → kārtībā');
    eq(run('HEAD~1..HEAD').code, 0, 'diapazons tikai ar jauno');
    const old = run(git(['rev-list', '--max-parents=0', 'HEAD']).trim() + '^!');
    eq(old.code, 1, 'personīgs (ne noreply) e-pasts → kļūda');
    ok(/domēns: example\.org/.test(old.out) && !/someone@/.test(old.out), 'žurnālā tikai domēns');
    fs.rmSync(d, { recursive: true, force: true });
  });
}

// ---------- B07 (audits 2): CAPTCHA (Turnstile) jaunam kontam un e-pasta saitei; nelietotu anonīmu kontu dzēšana ----------
{
  const ROOT = path.join(__dirname, '..');
  const rd = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
  const A = require('../auth.js');
  const mem = () => { const m = new Map(); return { getItem: k => m.has(k) ? m.get(k) : null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) }; };
  const jwt = o => 'x.' + Buffer.from(JSON.stringify(o)).toString('base64').replace(/=+$/, '') + '.y';
  const mkAuth = (opts = {}) => {
    const storage = mem(); A.czConsentSave(storage);
    const calls = [];
    const fetch = async (url, init) => { calls.push({ url, body: init.body ? JSON.parse(init.body) : null });
      return { ok: true, status: 200, text: async () => JSON.stringify({ access_token: jwt({ sub: 'u1', is_anonymous: true }), refresh_token: 'r', expires_in: 3600, user: { id: 'u1' } }) }; };
    return { a: new A.CzAuth({ url: 'https://x.supabase.co', anonKey: 'k', ...(opts.cfg || {}) }, { storage, fetch, ...opts }), calls };
  };
  test('B07: bez captchaSiteKey — pieprasījumi kā līdz šim (bez žetona)', async () => {
    const { a, calls } = mkAuth();
    eq(a.captcha, null, 'nav CAPTCHA');
    await a.token({ create: true });
    ok(/\/auth\/v1\/signup$/.test(calls[0].url) && !('gotrue_meta_security' in calls[0].body), 'signup bez žetona');
    const sk = /captchaSiteKey: '([^']*)'/.exec(rd('rides-config.js'));
    ok(sk && (sk[1] === '' || /^[01]x[0-9A-Za-z_-]{20,}$/.test(sk[1])), 'rides-config.js: tukša vai Turnstile Site Key formā (ne noslēpums)');
  });
  test('B07: ar CAPTCHA — signup un otp sūta gotrue_meta_security.captcha_token', async () => {
    const seen = [];
    const { a, calls } = mkAuth({ captcha: async o => { seen.push(o); return 'tok-' + seen.length; }, isMoving: () => false });
    await a.token({ create: true });
    eq(calls[0].body.gotrue_meta_security.captcha_token, 'tok-1', 'signup žetons');
    eq(seen[0].interactive, true, 'stāvot — var parādīt pārbaudes logu');
    a._clear();
    await a.sendLink('test@example.org', 'https://growlab.cc/');
    const otp = calls.find(c => /\/otp\?/.test(c.url));
    ok(otp && otp.body.gotrue_meta_security.captcha_token === 'tok-2', 'otp žetons');
  });
  test('B07: braucot vai fonā — tikai neredzamā pārbaude (logs netiek rādīts)', async () => {
    const seen = [];
    let m = mkAuth({ captcha: async o => { seen.push(o.interactive); return 't'; }, isMoving: () => true });
    await m.a.token({ create: true });
    m = mkAuth({ captcha: async o => { seen.push(o.interactive); return 't'; }, isMoving: () => false });
    await m.a.token({ create: true, interactive: false });
    eq(seen.join(), 'false,false', 'braucot / interactive:false');
    ok(/return a\.token\(\{ create: true, interactive: false \}\);/.test(rd('traffic-gl.js')), 'ātruma dalīšana fonā — bez loga');
  });
  test('B07: CAPTCHA kļūdas — saprotami teksti', () => {
    ok(/apstājies/.test(A.czAuthErrorText('captcha_needed')) && /atcelta/.test(A.czAuthErrorText('captcha_cancel')) && /robots/.test(A.czAuthErrorText('captcha_failed')), 'teksti');
    ok(/\/captcha\/\.test\(e\.code \|\| ''\) \? czAuthErrorText\(e\.code\)/.test(rd('rides-ui.js')), '„Kopā” rāda CAPTCHA kļūdu');
  });
  test('B07: captcha.js — ielādē Cloudflare tikai pēc vajadzības; neinteraktīvi → captcha_needed', async () => {
    const C = require('../captcha.js');
    eq(C.CZ_TURNSTILE_SRC, 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit', 'skripts');
    eq(await C.czCaptchaToken(''), null, 'bez atslēgas — nekas');
    // viltots turnstile + DOM
    const els = {};
    const mkEl = () => ({ hidden: false, children: [], textContent: '', setAttribute() {}, append(...c) { this.children.push(...c); }, appendChild(c) { this.children.push(c); },
      querySelector(sel) { const f = x => x.className === sel.slice(1) ? x : (x.children || []).map(f).find(Boolean); return f(this); }, focus() {} });
    const doc = { getElementById: id => els[id] || null, createElement: () => mkEl(), body: mkEl(), head: mkEl() };
    let mode = 'ok', removed = 0;
    global.window = { turnstile: { render: (el, o) => { setTimeout(() => {
      if (mode === 'ok') o.callback('T1'); else { o['before-interactive-callback'](); }
    }, 0); return 7; }, remove: id => { if (id === 7) removed++; } } };
    const orig = doc.createElement; doc.createElement = () => { const e = orig(); return e; };
    const box = doc.createElement(); box.id = 'czCaptcha';
    try {
      eq(await C.czCaptchaToken('site', doc), 'T1', 'žetons');
      mode = 'interactive';
      let err = null; try { await C.czCaptchaToken('site', doc, { interactive: false }); } catch (e) { err = e.code; }
      eq(err, 'captcha_needed', 'braucot — uzreiz kļūda, logs netiek rādīts');
      eq(removed, 2, 'logrīks noņemts pēc lietošanas');
    } finally { delete global.window; }
  });
  test('B07: CSP — tikai Turnstile; privātuma politika 2026-11-10b', () => {
    for (const f of ['index.html', 'admin.html']) {
      const h = rd(f);
      ok(/script-src 'self' https:\/\/challenges\.cloudflare\.com;/.test(h) && /frame-src https:\/\/challenges\.cloudflare\.com;/.test(h), f + ': CSP');
      ok(/captcha\.js\?v=/.test(h) && h.indexOf('captcha.js') < h.indexOf('auth.js?v='), f + ': captcha.js pirms auth.js');
    }
    const pr = rd('privacy.html');
    ok(/Cloudflare Turnstile/.test(pr) && /<b>Cloudflare<\/b> \(ASV\)/.test(pr) && /kas 180 dienas nav pieteicies/.test(pr), 'politika: Cloudflare un 180 dienas');
    ok((pr.match(/<p class="ver">Versija ([^ ·<]+)/) || [])[1] >= '2026-11-10b' && (rd('auth.js').match(/CZ_PRIVACY_VERSION = '([\w-]+)'/) || [])[1] >= '2026-11-10b', 'jauna versija (B23: ≥)');
  });
  test('B07: SQL 32 — dzēšana pēc 180 d., ne mazāk par 90, katru nakti; delete_my_account tā pati dzēšana', () => {
    const q = rd('supabase/account-2-anon-cleanup.sql');
    ok(/^32 account-2-anon-cleanup\.sql$/m.test(rd('supabase/ORDER.txt')), 'ORDER.txt');
    ok(/cz_anon_cleanup\(p_days int default 180, p_limit int default 500\)/.test(q) && /if p_days < 90 then raise exception/.test(q), '180 d., aizsardzība');
    ok(/a\.is_anonymous and a\.email is null/.test(q) && /from auth\.sessions s/.test(q) && /refreshed_at at time zone 'UTC'/.test(q), 'tikai anonīmi, pēc sesijām');
    ok(/from driver_accounts where user_id = u\.id/.test(q) && /account_delete_blockers\(u\.id\)/.test(q), 'izlaiž Stripe kontu un aktīvu braucienu');
    ok(/perform account_erase\(me\);/.test(q) && /cron\.schedule\('cz-anon-cleanup', '23 2 \* \* \*'/.test(q), 'kopīga dzēšana, plānotājs');
    ok(/revoke all on function public\.cz_anon_cleanup\(int, int\) from public, anon, authenticated;/.test(q), 'nav lietotnei');
    ok(/t:anon-cleanup-test\.sql/.test(rd('tests/run-sql.sh')), 'SQL tests');
  });
}

// ---------- B08 (audits 2): radaru ziņojumi un „nav radara” tikai ar kontu, viena balss no konta ----------
{
  const ROOT = path.join(__dirname, '..');
  const rd = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
  test('B08: SQL 33 — tikai authenticated, viena balss no konta, limiti, balsis 30 d.', () => {
    const q = rd('supabase/radars-2-votes.sql');
    ok(/^33 radars-2-votes\.sql$/m.test(rd('supabase/ORDER.txt')) && /\| 33 \| radars-2-votes\.sql \|/.test(rd('supabase/MIGRATIONS.md')), 'ORDER.txt, MIGRATIONS.md');
    ok(/primary key \(mly_id, user_id, kind\)/.test(q) && /references auth\.users \(id\) on delete cascade/.test(q), 'viena balss; dzēšot kontu — dzēš');
    ok(/revoke all on public\.radar_votes from public, anon, authenticated;/.test(q) && /alter table public\.radar_votes enable row level security;/.test(q), 'tabula nav lietotnei');
    ok(/revoke all on function public\.radar_report\(jsonb\) from public, anon;/.test(q) && /revoke all on function public\.radar_bad\(text\[\]\) from public, anon;/.test(q)
      && /grant execute on function public\.radar_report\(jsonb\) to authenticated;/.test(q) && /grant execute on function public\.radar_bad\(text\[\]\) to authenticated;/.test(q), 'anon tiesības atņemtas');
    ok((q.match(/if me is null then raise exception 'nepieciešama pieteikšanās'/g) || []).length === 2, 'abas funkcijas prasa kontu');
    ok(/hour_n \+ jsonb_array_length\(items\) > 120/.test(q) && /day_new < 100 and total < 50000/.test(q) && /exit when hour_n >= 100;/.test(q), 'limiti: 120/h, 100 jauni/d, 100 „nav”/h');
    ok(/delete from radar_votes where at < now\(\) - interval '30 days'/.test(q) && /cron\.schedule\('cz-radar-votes', '37 2 \* \* \*'/.test(q), '30 dienas, katru nakti');
    ok(!/grant[^;]*radar_list[^;]*;/.test(q.replace(/--.*$/gm, '')), 'radar_list netiek mainīts (lasīt var bez konta)');
    ok(/t:radar-votes-test\.sql/.test(rd('tests/run-sql.sh')), 'SQL tests');
  });
  test('B08: lietotne — saraksts bez konta, ziņojums un „nav radara” ar kontu (neredzami, bez CAPTCHA loga)', async () => {
    const app = czAppSrc();
    const a = app.indexOf('const radarShared'), b = app.indexOf('// Mapillary pārbauda līdz 50');
    ok(a > 0 && b > a, 'radaru bloks atrasts');
    ok(/radarRpc\('radar_list'\)/.test(app) && /radarRpc\('radar_report', \{ items \}, \{ account: true \}\)/.test(app)
      && /radarRpc\('radar_bad', \{ ids: bad\.slice\(0, 50\) \}, \{ account: true \}\)/.test(app), 'kurš izsaukums ar kontu');
    const calls = []; let tokenOpts = null, fail = null;
    const ctx = { Date, Object, Error, JSON, RIDES_CONFIG: { url: 'https://x.supabase.co/', anonKey: 'pk' },
      czAuthGet: () => ({ token: async o => { tokenOpts = o; if (fail) { const e = new Error(fail); e.code = fail; throw e; } return 'JWT1'; } }),
      fetch: async (url, init) => { calls.push({ url, h: init.headers }); return { ok: true, json: async () => 3 }; } };
    vm.createContext(ctx);
    vm.runInContext(app.slice(a, b) + '\nthis.radarRpc = radarRpc; this.radarShared = radarShared;', ctx);
    await ctx.radarRpc('radar_list');
    ok(calls[0].url === 'https://x.supabase.co/rest/v1/rpc/radar_list' && !calls[0].h.Authorization && calls[0].h.apikey === 'pk', 'saraksts bez konta');
    eq(await ctx.radarRpc('radar_report', { items: [] }, { account: true }), 3, 'atbilde');
    eq(calls[1].h.Authorization, 'Bearer JWT1', 'ziņojums ar konta žetonu');
    eq(JSON.stringify(tokenOpts), JSON.stringify({ create: true, interactive: false }), 'konts tiek izveidots neredzami, bez CAPTCHA loga');
    fail = 'captcha_needed';
    let e1 = null; try { await ctx.radarRpc('radar_bad', { ids: ['1'] }, { account: true }); } catch (e) { e1 = e.code; }
    eq(e1, 'captcha_needed', 'bez konta — nesūta');
    fail = null; let e2 = null; try { await ctx.radarRpc('radar_bad', { ids: ['1'] }, { account: true }); } catch (e) { e2 = e.code; }
    eq(e2, 'radar_auth_wait', 'pēc kļūmes — 10 min pauze (nemēģina katru reizi)');
    eq(calls.length, 2, 'bez konta pieprasījumi netika sūtīti');
    ok(/if \(e && e\.code === 'radar_auth_wait'\) \{ items\.forEach\(it => radarShared\.queue\.set\(it\.id, it\)\)/.test(app), 'pauzes laikā ziņojumi paliek rindā');
  });
  test('B08: privātuma politika 2026-11-10c — 30 dienas; versijas v165', () => {
    const pr = rd('privacy.html');
    ok((pr.match(/<p class="ver">Versija ([^ ·<]+)/) || [])[1] >= '2026-11-10c' && pr.includes('<p>2026-11-10c: ') && (rd('auth.js').match(/CZ_PRIVACY_VERSION = '([\w-]+)'/) || [])[1] >= '2026-11-10c', 'jauna versija → piekrišanas logs (B23: ≥)');
    ok(/serveris glabā, kurš konts par kuru radaru ziņoja/.test(pr) && /kurš konts ziņoja par radaru<\/td><td>30 dienas pēc pēdējā ziņojuma/.test(pr), '2. un 10. punkts');
  });
}

// ---------- B09 (audits 2): kopbraucienu profilus redz tikai brauciena otra puse ----------
{
  const ROOT = path.join(__dirname, '..');
  const rd = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
  test('B09: SQL 34 — profiles_read nav true; profile_visible: savs, piedāvājušais šoferis, pieņēmušais pasažieris', () => {
    const q = rd('supabase/rides-20-profiles-privacy.sql');
    ok(/^34 rides-20-profiles-privacy\.sql$/m.test(rd('supabase/ORDER.txt')) && /\| 34 \| rides-20-profiles-privacy\.sql \|/.test(rd('supabase/MIGRATIONS.md')), 'ORDER.txt, MIGRATIONS.md');
    ok(/create policy profiles_read on public\.profiles for select to authenticated using \(public\.profile_visible\(id\)\);/.test(q), 'jaunā politika');
    ok(/select other = auth\.uid\(\)/.test(q) && /where r\.user_id = auth\.uid\(\) and o\.driver_id = other/.test(q)
      && /where o\.driver_id = auth\.uid\(\) and o\.was_accepted and r\.user_id = other/.test(q), 'trīs gadījumi');
    ok(/revoke all on function public\.profile_visible\(uuid\) from public, anon;/.test(q), 'anon — nē');
    ok(/t:profiles-privacy-test\.sql/.test(rd('tests/run-sql.sh')), 'SQL tests');
    // agrākā politika (rides.sql) paliek vēsturē, bet jaunākais fails to aizstāj
    ok(/using \(true\)/.test(rd('supabase/rides.sql')) && rd('supabase/ORDER.txt').indexOf('rides-20') > rd('supabase/ORDER.txt').indexOf('rides.sql'), 'secība');
  });
  test('B09: lietotne lasa profilus tikai atļautajos gadījumos; politika precizēta', () => {
    const js = rd('rides.js');
    const uses = (js.match(/profiles[(?]/g) || []).length;
    eq(uses, 4, 'profiles izmantojumi rides.js (savs, vecais atvērto ceļš, offersFor, myOffers)');
    ok(/profiles\?id=eq\.\$\{this\.id\}/.test(js), 'savs profils');
    ok(/select=\*,driver:profiles\(name,car\)/.test(js) && /passenger:profiles\(name,car\)\)&order=created_at\.desc/.test(js), 'offersFor / myOffers');
    const pr = rd('privacy.html');
    ok(/Vārdu un auto redz tikai brauciena otra puse/.test(pr) && !/Vārdu un auto redz citi kopbraucienu lietotāji/.test(pr), 'privātuma politika 3. punkts');
  });
}

// ---------- B10 (audits 2): šofera Stripe kontu piesaista tikai ride-pay (service_role) ----------
{
  const ROOT = path.join(__dirname, '..');
  const rd = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
  test('B10: SQL 35 — insert politika dzēsta, INSERT/UPDATE atņemts, driver_account_link tikai service_role', () => {
    const q = rd('supabase/rides-21-driver-accounts.sql');
    ok(/^35 rides-21-driver-accounts\.sql$/m.test(rd('supabase/ORDER.txt')) && /\| 35 \| rides-21-driver-accounts\.sql \|/.test(rd('supabase/MIGRATIONS.md')), 'ORDER.txt, MIGRATIONS.md');
    ok(/drop policy if exists "driver_accounts insert own" on public\.driver_accounts;/.test(q) && /revoke insert, update on public\.driver_accounts from anon, authenticated;/.test(q), 'klients vairs neraksta');
    ok(/revoke all on function public\.driver_account_link\(uuid, text\) from public, anon, authenticated;/.test(q)
      && /grant execute on function public\.driver_account_link\(uuid, text\) to service_role;/.test(q), 'tikai service_role');
    ok(/Stripe konts jau piesaistīts citam lietotājam/.test(q) && /'\^acct_\[A-Za-z0-9\]\{6,40\}\$'/.test(q), 'viens konts — viens lietotājs, formāts');
    ok(/t:driver-accounts-test\.sql/.test(rd('tests/run-sql.sh')), 'SQL tests');
  });
  test('B10: ride-pay — piesaiste caur rpc/driver_account_link; vecais ceļš tikai, ja SQL 35 vēl nav', async () => {
    const ts = rd('supabase/functions/ride-pay/index.ts');
    ok(/await linkDriverAccount\(uid, a\.id, db\);/.test(ts), 'connect izmanto linkDriverAccount');
    eq((ts.match(/'driver_accounts', \{ method: 'POST'/g) || []).length, 1, 'tiešs POST tikai rezerves ceļā');
    ok(ts.indexOf("metadata: { cz_user: uid }") < ts.indexOf('await linkDriverAccount(uid, a.id, db);'), 'piesaista tikai pēc Stripe konta ar cz_user izveides');
    // funkcija izpildīta ar imitācijām (TS tipi noņemti)
    const m = /async function linkDriverAccount\([\s\S]*?\n\}\n/.exec(ts);
    ok(m, 'funkcija atrasta');
    const js = m[0].replace(/\(uid: string, acct: string, userDb: \(path: string, init\?: RequestInit\) => Promise<any>\)/, '(uid, acct, userDb)')
      .replace(/\(e as Error\)/g, 'e');
    const run = async ({ srk = 'sb_secret_x', sdbImpl }) => {
      const calls = [];
      const ctx = { SRK: srk, console: { error() {} }, String, JSON,
        Fail: class extends Error { constructor(m, s) { super(m); this.status = s; } },
        sdb: async (p, i) => { calls.push(['sdb', p, JSON.parse(i.body)]); return sdbImpl(); } };
      vm.createContext(ctx);
      vm.runInContext(js + '\nthis.f = linkDriverAccount;', ctx);
      let err = null;
      try { await ctx.f('U1', 'acct_A1b2C3d4', async (p, i) => { calls.push(['user', p, JSON.parse(i.body)]); }); } catch (e) { err = e; }
      return { calls, err };
    };
    let r = await run({ sdbImpl: async () => true });
    eq(JSON.stringify(r.calls), JSON.stringify([['sdb', 'rpc/driver_account_link', { p_user_id: 'U1', p_acct: 'acct_A1b2C3d4' }]]), 'SQL 35 ir — tikai servera funkcija');
    ok(!r.err, 'bez kļūdas');
    r = await run({ sdbImpl: async () => { throw new Error('DB rpc/driver_account_link 404 {"code":"PGRST202"}'); } });
    eq(r.calls.map(c => c[0]).join(','), 'sdb,user', 'SQL 35 vēl nav — vecais ceļš');
    r = await run({ sdbImpl: async () => { throw new Error('DB rpc/driver_account_link 400 Stripe konts jau piesaistīts citam lietotājam'); } });
    ok(r.err && r.err.status === 500 && r.calls.length === 1, 'cita kļūda — neraksta vecajā veidā');
    r = await run({ srk: '', sdbImpl: async () => true });
    eq(r.calls.map(c => c[0]).join(','), 'user', 'bez servisa atslēgas — vecais ceļš (tad SQL 35 to atteiks)');
  });
}

// ---------- B11 (audits 2): vietne tikai pēc zaļiem testiem; robotu commit palaiž testus ----------
{
  const ROOT = path.join(__dirname, '..');
  const rd = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
  test('B11: tests.yml — deploy darbs pēc visiem testiem, tikai main, Pages atļaujas tikai tam', () => {
    const y = rd('.github/workflows/tests.yml');
    const i = y.indexOf('\n  deploy:\n');
    ok(i > 0, 'deploy darbs');
    const d = y.slice(i);
    const jobs = [...y.slice(y.indexOf('\njobs:\n')).matchAll(/^  ([\w-]+):$/gm)].map(m => m[1]).filter(j => j !== 'deploy');
    const needs = ((/needs: \[([^\]]*)\]/.exec(d) || [])[1] || '').split(',').map(s => s.trim()).filter(Boolean);
    eq(needs.slice().sort().join(','), jobs.slice().sort().join(','), 'gaida visus testus (arī jaunus darbus, piem. e2e — B17)');
    ok(/if: github\.ref == 'refs\/heads\/main' && github\.event_name != 'pull_request'/.test(d), 'tikai main');
    ok(/permissions:\n      contents: read\n      pages: write\n      id-token: write/.test(d) && /^permissions:\n  contents: read\n/m.test(y), 'atļaujas tikai deploy darbam');
    ok(/actions\/jekyll-build-pages@v1/.test(d) && /actions\/upload-pages-artifact@v5\n\s+with:\n\s+include-hidden-files: true/.test(d) && /uses: actions\/deploy-pages@v5/.test(d), 'Jekyll + Pages (v5: ar .well-known — include-hidden-files)');
    ok(/name: github-pages/.test(d) && /group: pages\n      cancel-in-progress: false/.test(d), 'vide un secība');
    // Audits 21.12 Nr. 12: artefaktu saraksts API dažreiz vēl neredz „github-pages” → otrs mēģinājums pēc 30 s
    const d2 = d.slice(d.indexOf('- id: deployment2'));
    ok(d.includes("- id: deployment\n        continue-on-error: true\n        uses: actions/deploy-pages@v5") && d.includes("if: steps.deployment.outcome == 'failure'\n        run: sleep 30")
      && d.includes("- id: deployment2\n        if: steps.deployment.outcome == 'failure'\n        uses: actions/deploy-pages@v5") && !d2.includes('continue-on-error')
      && d.includes('url: ${{ steps.deployment.outputs.page_url || steps.deployment2.outputs.page_url }}'), 'izvietošana: atkārtots mēģinājums, ja artefakts vēl nav redzams (otrs neizdodas → sarkans)');
    ok(/workflow_dispatch:/.test(y.slice(0, y.indexOf('jobs:'))), 'var palaist ar roku / no robotiem');
    ok(/include:\n  - \.well-known/.test(rd('_config.yml')), '_config.yml (Jekyll) — .well-known paliek');
  });
  test('B11: robotu darbplūsmas pēc push palaiž testus (gh workflow run, actions: write)', () => {
    for (const f of ['osm-data.yml', 'vendor.yml', 'android-lock.yml', 'android.yml']) {
      const y = rd('.github/workflows/' + f);
      // A4: osm-data.yml var palaist arī citā zarā (dati preview testam) — tad testē TO zaru; pēc grafika (main) — main
      const ref = f === 'osm-data.yml' ? '--ref "\\$GITHUB_REF_NAME"[^\\n]*' : '--ref main';
      ok(new RegExp('          git push\\n          # B11:[^\\n]*\\n          gh workflow run tests\\.yml ' + ref + '\\n').test(y), f + ': gh workflow run pēc push');
      ok(/permissions:\n  contents: write\n  actions: write/.test(y), f + ': actions: write');
      const step = y.slice(0, y.lastIndexOf('gh workflow run tests.yml'));
      ok(/GH_TOKEN: \$\{\{ github\.token \}\}/.test(step.slice(step.lastIndexOf('- name:'))), f + ': GH_TOKEN tajā pašā solī');
    }
  });
}

// ---------- B12 (audits 2): lietotnes kļūdu pieraksts ----------
{
  const ROOT = path.join(__dirname, '..');
  const rd = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
  const load = () => { delete require.cache[require.resolve('../errlog.js')]; return require('../errlog.js'); };
  test('B12: errlog.js — attīrīšana, faila nosaukums, pārlūks, troksnis', () => {
    const E = load();
    const t = E.czErrScrub('x anna@ex.lv eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.sig sk_live_ABC123456 56.951234,24.105678 id 1234567 /p?lat=56&k=1#h', 300);
    ok(!/@|eyJ|sk_live|56\.95|24\.10|1234567|lat=|#h/.test(t), 'attīrīts: ' + t);
    eq(E.czErrScrub('a'.repeat(500), 300).length, 300, 'garums');
    eq(E.czErrSrc('https://growlab.cc/app-gl.js?v=165', 'https://growlab.cc'), 'app-gl.js', 'tikai faila nosaukums');
    eq(E.czErrSrc('https://evil.example/x.js', 'https://growlab.cc'), 'ārējs', 'citas vietnes fails');
    eq(E.czErrSrc('chrome-extension://abc/x.js', 'https://growlab.cc'), null, 'paplašinājums — ignorē');
    eq(E.czErrBrowser('Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/131.0.0.0 Mobile Safari/537.36'), 'Chrome 131', 'Chrome');
    eq(E.czErrBrowser('Mozilla/5.0 (iPhone) AppleWebKit/605.1.15 Version/18.1 Mobile/15E148 Safari/604.1'), 'Safari 18', 'Safari');
    for (const m of ['Script error.', 'TypeError: Failed to fetch', 'AbortError: The operation was aborted.', 'ResizeObserver loop limit exceeded', 'Load failed'])
      ok(E.czErrNoise(m), 'troksnis: ' + m);
    ok(!E.czErrNoise('TypeError: Cannot read properties of undefined'), 'īsta kļūda nav troksnis');
  });
  test('B12: errlog.js — sūta uz rpc/client_error tikai ar piekrišanu, ≤ 5, katru vienreiz; nekad nemet kļūdu', () => {
    const src = rd('errlog.js');
    const calls = [], listeners = {};
    let consent = false;
    const ctx = { console, String, Number, JSON, Set, Object, Error, Intl,
      RIDES_CONFIG: { url: 'https://x.supabase.co/', anonKey: 'pk' }, czConsentOk: () => consent,
      fetch: (u, i) => { calls.push({ u, i, body: JSON.parse(i.body) }); return Promise.resolve({}); } };
    ctx.window = { location: { origin: 'https://growlab.cc', pathname: '/' }, navigator: { userAgent: 'Chrome/131.0' },
      document: { querySelector: () => ({ getAttribute: () => 'app-gl.js?v=166' }) },
      addEventListener: (k, f) => { listeners[k] = f; }, fetch: (...a) => ctx.fetch(...a) };
    vm.createContext(ctx);
    vm.runInContext(src, ctx);
    ok(listeners.error && listeners.unhandledrejection, 'klausītāji uzstādīti');
    const err = (m, l = 10) => listeners.error({ message: m, filename: 'https://growlab.cc/app-gl.js?v=166', lineno: l, colno: 3 });
    err('TypeError: a is undefined');
    eq(calls.length, 0, 'bez piekrišanas — nesūta');
    consent = true;
    err('TypeError: a is undefined'); err('TypeError: a is undefined');
    eq(calls.length, 1, 'tā pati kļūda — vienreiz');
    eq(calls[0].u, 'https://x.supabase.co/rest/v1/rpc/client_error', 'adrese');
    eq(calls[0].i.headers.apikey, 'pk', 'publiskā atslēga'); ok(!calls[0].i.headers.Authorization, 'bez lietotāja žetona');
    eq(JSON.stringify(calls[0].body.p), JSON.stringify({ kind: 'error', msg: 'TypeError: a is undefined', src: 'app-gl.js', line: 10, col: 3,
      ver: '166', page: 'app', browser: 'Chrome 131' }), 'saturs');
    listeners.error({ message: 'Script error.', filename: '', lineno: 0 });
    listeners.error({});                                                       // attēla ielādes kļūda — nav message
    eq(calls.length, 1, 'troksnis un resursu kļūdas — nesūta');
    listeners.unhandledrejection({ reason: Object.assign(new Error('boom at 56.951234,24.1'), { stack: 'Error: boom\n at f (https://growlab.cc/rides.js?v=1:44:9)' }) });
    eq(calls[1].body.p.kind, 'rejection'); eq(calls[1].body.p.src, 'rides.js'); eq(calls[1].body.p.line, 44);
    ok(!/56\.95/.test(calls[1].body.p.msg), 'koordinātas izņemtas');
    for (let i = 0; i < 10; i++) err('Kļūda ' + i, 100 + i);
    eq(calls.length, 5, 'ne vairāk kā 5 lapas ielādē');
    ctx.fetch = () => { throw new Error('x'); };
    vm.runInContext('czErr.count = 0; czErr.sent.clear();', ctx);
    listeners.error({ message: 'TypeError: z', filename: 'https://growlab.cc/a.js', lineno: 1 });  // nemet kļūdu
    ok(true, 'fetch kļūda netiek izmesta');
  });
  test('B12: errlog.js ielādējas pirmais pēc guard.js; SQL 36; admin cilne', () => {
    for (const f of ['index.html', 'admin.html']) {
      const h = rd(f);
      ok(/<script src="guard\.js\?v=\d+"><\/script>\n  <script src="errlog\.js\?v=\d+"><\/script>/.test(h), f + ': errlog.js tūlīt pēc guard.js (bez defer)');
    }
    const q = rd('supabase/client-errors.sql');
    ok(/^36 client-errors\.sql$/m.test(rd('supabase/ORDER.txt')) && /t:client-errors-test\.sql/.test(rd('tests/run-sql.sh')), 'ORDER.txt, SQL tests');
    ok(/grant execute on function public\.client_error\(jsonb\) to anon, authenticated;/.test(q)
      && /revoke all on public\.client_errors from public, anon, authenticated;/.test(q), 'tikai caur funkciju');
    ok(/if not is_app_admin\(\) then raise exception 'forbidden'/.test(q) && /cz-client-errors/.test(q), 'admin un 30 d.');
    ok(!/user_id|auth\.uid\(\)|lat|lng|ip\b/i.test(q.slice(q.indexOf('create table'), q.indexOf('create index'))), 'tabulā nav personas datu kolonnu');
    const a = rd('admin.js');
    ok(/admRpc\('admin_client_errors', \{ p_days: 7 \}\)/.test(a) && /data-tab="errors"/.test(rd('admin.html')) && /id="admErrors"/.test(rd('admin.html')), 'admin cilne');
    ok(/Kļūdu ziņojumi:/.test(rd('privacy.html')) && /<td>Kļūdu ziņojumi<\/td><td>30 dienas<\/td>/.test(rd('privacy.html')), 'privātuma politika');
  });
}

// ---------- B13 (audits 2): rezerves kopijas un atjaunošana ----------
{
  const fs13 = require('fs'), path13 = require('path');
  const rd = f => fs13.readFileSync(path13.join(__dirname, '..', f), 'utf8');
  test('B13: tools/restore-cron.sql = visi pg_cron darbi no supabase/*.sql; backup-counts tikai lasa', () => {
    const dir = path13.join(__dirname, '..', 'supabase');
    const jobs = fs13.readdirSync(dir).filter(f => f.endsWith('.sql') && f !== 'status.sql').sort()
      .flatMap(f => rd('supabase/' + f).split('\n').filter(l => l.startsWith('select cron.schedule(')));
    const r = rd('tools/restore-cron.sql').split('\n').filter(l => l.startsWith('select cron.schedule('));
    ok(jobs.length >= 4, 'atrasti pg_cron darbi: ' + jobs.length);
    eq([...r].sort().join('\n'), [...new Set(jobs)].sort().join('\n'), 'restore-cron.sql sakrīt ar supabase/*.sql');
    const c = rd('tools/backup-counts.sql').replace(/--.*$/gm, '');
    ok(/^\s*select /.test(c) && !/\b(insert|update|delete|drop|alter|create|truncate|grant)\b/i.test(c.replace(/query_to_xml\(format\('select count\(\*\)/, '')), 'backup-counts.sql — tikai select');
  });
  test('B13: datubāzes kopija nekad netiek likta publiskajā repozitorijā; instrukcija README', () => {
    const wf = path13.join(__dirname, '..', '.github', 'workflows');
    for (const f of fs13.readdirSync(wf)) {
      const y = rd('.github/workflows/' + f);
      ok(!/pg_dump|db dump|pg_dumpall|SUPABASE_DB_URL|postgres(ql)?:\/\//.test(y), f + ': nav datubāzes eksporta');
    }
    const m = rd('README.md');
    ok(/## Rezerves kopijas un atjaunošana \(B13\)/.test(m) && /cela-zimes-backup/.test(m) && /tools\/restore-cron\.sql/.test(m)
      && /tools\/backup-counts\.sql/.test(m) && /status\.sql/.test(m), 'README: atjaunošanas instrukcija');
    ok(/B13: atjaunots no kopijas/.test(rd('tests/run-sql.sh')), 'run-sql.sh: atjaunošanas mēģinājums');
  });
}

// ---------- B14 (audits 2): bezsaistes režīms (sw.js, pwa.js, manifests) ----------
{
  const fs14 = require('fs'), path14 = require('path');
  const rd = f => fs14.readFileSync(path14.join(__dirname, '..', f), 'utf8');
  const loadSw = () => { delete require.cache[require.resolve('../sw.js')]; return require('../sw.js'); };
  const O = 'https://growlab.cc';
  // Viltota Cache API (ievietošanas secībā, kā pārlūkā)
  const fakeCaches = () => {
    const store = new Map();
    const open = async n => { if (!store.has(n)) store.set(n, new Map()); const m = store.get(n); const key = k => (typeof k === 'string' ? k : k.url);
      return { put: async (k, r) => { m.delete(key(k)); m.set(key(k), r); }, match: async k => m.get(key(k)) || undefined,
        keys: async () => [...m.keys()].map(url => ({ url })), delete: async k => m.delete(key(k)) }; };
    return { store, open, keys: async () => [...store.keys()], delete: async n => store.delete(n) };
  };
  const resp = (body, st = 200, date) => new Response(body, { status: st, headers: date ? { date } : {} });
  test('B14: sw.js — kas tiek kešots un kas nekad', () => {
    const { czSwRoute } = loadSw();
    const r = (u, mode = 'cors', m = 'GET') => czSwRoute(new URL(u), mode, m, O);
    eq(r(O + '/', 'navigate'), 'page', 'lapa');
    eq(r(O + '/?code=abc#x', 'navigate'), 'page', 'lapa ar parametriem');
    eq(r(O + '/app-gl.js?v=165', 'no-cors'), 'static', 'skripts ar versiju');
    eq(r(O + '/vendor/maplibre-gl-6.15.0/maplibre-gl-worker.mjs'), 'static', 'MapLibre');
    eq(r(O + '/data/osm/c_1113_529.json'), 'data', 'dati');
    eq(r(O + '/skins/ninja.svg'), 'fresh', 'tēls');
    eq(r(O + '/admin.html', 'navigate'), null, 'admin.html — nekad');
    eq(r(O + '/admin.js?v=166'), null, 'admin.js — nekad');
    eq(r(O + '/sw.js'), null, 'sw.js — nekad');
    eq(r(O + '/.well-known/assetlinks.json'), null, 'assetlinks — nekad');
    eq(r(O + '/rpc', 'cors', 'POST'), null, 'POST — nekad');
    eq(r('https://pkqusuoicxmwcgwsrdqy.supabase.co/rest/v1/rides'), null, 'Supabase — nekad');
    eq(r('https://graph.mapillary.com/images?access_token=MLY|x'), null, 'Mapillary API (atslēga adresē) — nekad');
    eq(r('https://tiles.mapillary.com/maps/vtp/mly1/2/14/1/2?access_token=MLY|x'), null, 'Mapillary flīzes — nekad');
    eq(r('https://router.project-osrm.org/route/v1/driving/1,2;3,4'), null, 'maršruts — nekad');
    eq(r('https://nominatim.openstreetmap.org/search?q=x'), null, 'meklēšana — nekad');
    eq(r('https://tiles.openfreemap.org/styles/liberty'), 'style', 'stils — vispirms tīkls');
    eq(r('https://tiles.openfreemap.org/planet'), 'style', 'TileJSON — vispirms tīkls');
    eq(r('https://tiles.openfreemap.org/planet/20251105_001001_pt/14/9300/5000.pbf'), 'tile', 'flīze');
    eq(r('https://tiles.openfreemap.org/fonts/Noto%20Sans%20Regular/0-255.pbf'), 'mapres', 'burti (gala pārskats: kešs bez limita)');
    eq(r('https://tiles.openfreemap.org/sprites/ofm_f384/ofm.png'), 'mapres', 'ikonas (bez limita)');
    eq(r('https://tile.openstreetmap.org/14/9300/5000.png'), 'osm', 'OSM flīze (7 d.)');
    eq(r('https://cdn.jsdelivr.net/gh/mapillary/mapillary_sprite_source@1465defa53e47e24b4cfb49e03288cc38652407b/package_signs/x.svg'), 'mapres', 'zīmju ikonas (bez limita)');
    eq(r('https://cdn.jsdelivr.net/npm/evil@1/x.js'), null, 'cits jsDelivr — ne');
    eq(r('https://challenges.cloudflare.com/turnstile/v0/api.js'), null, 'Turnstile — ne');
  });
  test('B14: sw.js — lapas resursi no HTML; lapas atslēga bez parametriem', () => {
    const { czSwAssets, czSwPageKey } = loadSw();
    const a = czSwAssets(rd('index.html'));
    ok(a.includes('./app-gl.js?v=' + /app-gl\.js\?v=(\d+)/.exec(rd('index.html'))[1]), 'app-gl.js');
    ok(a.includes('./manifest.webmanifest') && a.some(x => /^\.\/style-gl\.css\?v=/.test(x)) && a.some(x => /maplibre-gl\.css$/.test(x)), 'manifests, stili');
    ok(!a.some(x => /^\.\/(https?:|\/\/)|fonts\.googleapis|\.html/.test(x)), 'nav ārējo / html');
    ok(a.length >= 40, 'faili: ' + a.length);
    eq(czSwPageKey(new URL(O + '/?code=1#t')), O + '/index.html', '/ → /index.html');
    eq(czSwPageKey(new URL(O + '/privacy.html?x')), O + '/privacy.html', 'bez parametriem');
  });
  test('B14: sw.js — stratēģijas ar tīklu un bez tā', async () => {
    const sw = loadSw();
    const c = fakeCaches(); sw.czSw.caches = c;
    let online = true, calls = 0;
    sw.czSw.fetch = async req => { calls++; if (!online) throw new TypeError('Failed to fetch'); const u = typeof req === 'string' ? req : req.url;
      return u.includes('missing') ? resp('nf', 404) : resp('net:' + u, 200, new Date().toUTCString()); };
    const H = (u, mode = 'cors') => sw.czSwHandle({ url: u, mode, method: 'GET' }, O);
    // lapa: tīkls → kešs; bez tīkla — kešs (arī ar citiem parametriem)
    eq(await (await H(O + '/', 'navigate')).text(), 'net:' + O + '/', 'lapa no tīkla');
    await new Promise(r => setTimeout(r, 5));
    online = false;
    eq(await (await H(O + '/?code=x', 'navigate')).text(), 'net:' + O + '/', 'bez tīkla — saglabātā lapa');
    const off = await H(O + '/terms.html', 'navigate');
    ok(off.status === 503 && /Nav interneta/.test(await off.text()), 'nesaglabāta lapa — paziņojums');
    // skripts ar versiju: pēc saglabāšanas — bez tīkla
    online = true;
    await H(O + '/a.js?v=1');
    await new Promise(r => setTimeout(r, 5));
    online = false; calls = 0;
    eq(await (await H(O + '/a.js?v=1')).text(), 'net:' + O + '/a.js?v=1', 'versija — no keša');
    eq(calls, 0, 'versija — tīklu neprasa');
    let threw = false; try { await H(O + '/b.js?v=1'); } catch { threw = true; }
    ok(threw, 'nesaglabāts bez tīkla — kļūda (kā bez sw)');
    // dati: tīkls pirmais; bez tīkla — saglabātie
    online = true;
    eq(await (await H(O + '/data/osm/index.json')).text(), 'net:' + O + '/data/osm/index.json', 'dati no tīkla');
    await new Promise(r => setTimeout(r, 5));
    online = false;
    eq(await (await H(O + '/data/osm/index.json')).text(), 'net:' + O + '/data/osm/index.json', 'dati bez tīkla');
    // 404 netiek kešots
    online = true;
    eq((await H(O + '/data/missing.json')).status, 404, '404 atdod');
    await new Promise(r => setTimeout(r, 5));
    ok(!c.store.get('cz-data-v1').has(O + '/data/missing.json'), '404 nekešo');
    // flīze: veca (> 30 d.) — jāprasa tīklam; bez tīkla — vecā der
    const T = 'https://tiles.openfreemap.org/planet/x/1/1/1.pbf';
    await (await c.open('cz-tiles-v1')).put(T, resp('old', 200, new Date(Date.now() - 40 * 864e5).toUTCString()));
    online = false;
    eq(await (await H(T)).text(), 'old', 'bez tīkla — vecā flīze');
    online = true;
    eq(await (await H(T)).text(), 'net:' + T, 'ar tīklu — atjauno vecu');
  });
  test('B14: sw.js — uzstādīšana kešo lapu un failus, vecās versijas un svešos kešus dzēš; cz-api-v1 paliek', async () => {
    const sw = loadSw();
    const c = fakeCaches(); sw.czSw.caches = c;
    const html = '<link href="style-gl.css?v=2"><script src="app-gl.js?v=9"></script><script src="https://x.test/a.js"></script><a href="privacy.html">';
    sw.czSw.fetch = async req => { const u = req.url || req; return u.endsWith('/index.html') ? resp(html) : u.includes('icon-192') ? resp('x', 404) : resp('f:' + u); };
    const shell = await c.open('cz-shell-v1');
    await shell.put(O + '/app-gl.js?v=8', resp('old'));
    await shell.put(O + '/skins/x.svg', resp('keep'));
    await (await c.open('cz-shell-v0')).put(O + '/x', resp('x'));
    await (await c.open('cz-mly-tiles-v1')).put(O + '/m', resp('m'));
    await (await c.open('cz-api-v1')).put('https://cela-zimes.cache/api/x', resp('api'));
    await (await c.open('cits')).put(O + '/y', resp('y'));
    await sw.czSwInstall(O + '/');
    const keys = [...c.store.get('cz-shell-v1').keys()];
    ok(keys.includes(O + '/app-gl.js?v=9') && keys.includes(O + '/style-gl.css?v=2') && keys.includes(O + '/index.html') && !keys.includes(O + '/index-gl.html'), 'jaunie faili un lapa (B16: index-gl.html — tikai pāradresācija)');
    ok(!keys.includes(O + '/app-gl.js?v=8'), 'vecā versija dzēsta');
    ok(keys.includes(O + '/skins/x.svg'), 'bezversijas fails paliek');
    ok(!keys.some(k => k.includes('x.test') || k.includes('privacy')), 'nav ārēju / citu lapu');
    ok(c.store.get('cz-data-v1').has(O + '/data/osm/cameras.json'), 'kameras — datos');
    await sw.czSwActivate();
    ok(!c.store.has('cz-shell-v0') && c.store.has('cz-api-v1') && c.store.has('cz-mly-tiles-v1') && c.store.has('cits'), 'dzēš tikai savas vecās versijas (cz-api-v1, cz-mly-tiles-v1, citi paliek)');
    // ierobežojums
    const t = await c.open('cz-tiles-v1');
    for (let i = 0; i < 12; i++) await t.put('https://t/' + i, resp('x'));
    await sw.czSwTrim('cz-tiles-v1', 5);
    eq([...c.store.get('cz-tiles-v1').keys()].join(','), [7, 8, 9, 10, 11].map(i => 'https://t/' + i).join(','), 'vecākās flīzes ārā');
  });
  test('Gala pārskats: tools/check-versions.mjs — mainītas ?v= versijas → jākāpina arī sw.js CZ_SW_VERSION', async () => {
    const { czSwBumpCheck } = await import('../tools/check-versions.mjs');
    const pg = (b, h) => [{ name: 'index.html', base: b, head: h }];
    const sw = v => "const CZ_SW_VERSION = '" + v + "';";
    ok(czSwBumpCheck(pg('<script src="a.js?v=1"></script>', '<script src="a.js?v=2"></script>'), { base: sw('171'), head: sw('171') }).length === 1, 'nav kāpināts — kļūda');
    ok(czSwBumpCheck(pg('<script src="a.js?v=1"></script>', '<script src="a.js?v=2"></script>'), { base: sw('171'), head: sw('172') }).length === 0, 'kāpināts — kārtībā');
    ok(czSwBumpCheck(pg('<script src="a.js?v=1"></script>', '<script src="a.js?v=1"></script>'), { base: sw('171'), head: sw('171') }).length === 0, 'nekas nemainīts — nav jākāpina');
  });
  test('Gala pārskats (26.12.2026): daudz braucienu bezsaistē — burti, ikonas un stils paliek (cz-mapres-v1 bez limita); vecais kešs pārnests', async () => {
    const sw = loadSw(), c = fakeCaches(); sw.czSw.caches = c;
    let online = true;
    sw.czSw.offline = () => !online;
    sw.czSw.fetch = async req => { if (!online) throw new Error('offline'); return resp('ok:' + (req.url || req)); };
    const H = u => sw.czSwHandle(new Request(u), O);
    const FONT = 'https://tiles.openfreemap.org/fonts/Noto%20Sans%20Regular/0-255.pbf', SPR = 'https://tiles.openfreemap.org/sprites/ofm_f384/ofm@2x.png', STY = 'https://tiles.openfreemap.org/styles/liberty';
    await H(STY); await H(FONT); await H(SPR);
    await new Promise(r => setTimeout(r, 0));
    // „daudz braucienu”: 5000 flīzes (> 4000 limits), periodiskā tīrīšana un aktivizācijas tīrīšana
    for (let i = 0; i < 5000; i++) await H('https://tiles.openfreemap.org/planet/20251105_001001_pt/14/' + i + '/1.pbf');
    await sw.czSwActivate();
    ok(c.store.get('cz-tiles-v1').size <= sw.CZ_SW_MAX['cz-tiles-v1'], 'flīzes — ne vairāk par limitu (' + c.store.get('cz-tiles-v1').size + ')');
    ok(!(sw.CZ_SW_MAPRES in sw.CZ_SW_MAX), 'cz-mapres-v1 — bez limita');
    online = false;
    for (const u of [STY, FONT, SPR]) { const r = await H(u); ok(r && r.ok && (await r.text()) === 'ok:' + u, 'bezsaistē pēc 5000 flīzēm — ir: ' + u.split('/').slice(-2).join('/')); }
    // Vecā ierīce: burti vēl cz-tiles-v1 (pirms šī laidiena) — bezsaistē atrod un pārnes uz cz-mapres-v1
    const c2 = fakeCaches(); sw.czSw.caches = c2;
    await (await c2.open('cz-tiles-v1')).put('https://tiles.openfreemap.org/fonts/Noto%20Sans%20Bold/0-255.pbf', resp('vecs'));
    const old = await H('https://tiles.openfreemap.org/fonts/Noto%20Sans%20Bold/0-255.pbf');
    ok(old && (await old.text()) === 'vecs', 'vecais kešs — bezsaistē atrod');
    await new Promise(r => setTimeout(r, 0));
    ok(c2.store.get('cz-mapres-v1') && c2.store.get('cz-mapres-v1').has('https://tiles.openfreemap.org/fonts/Noto%20Sans%20Bold/0-255.pbf'), '…un pārnes uz cz-mapres-v1 (tur to neizspiež)');
    ok(sw.czSwActivate.toString().includes('mapres') && rd('basemap-gl.js').includes("for (const name of ['cz-mapres-v1', 'cz-tiles-v1'])"), 'aktivizācija pazīst cz-mapres; otrās tēmas stils — no abiem kešiem');
  });
  test('B14: pwa.js — reģistrē sw.js (ne Android lietotnē), paziņojums bez tīkla', async () => {
    const vm = require('vm');
    const mk = (native, proto = 'https:') => {
      const ls = {}, regs = [{ unregister: async () => { regs.unreg = (regs.unreg || 0) + 1; return true; } }];
      const body = { kids: [], appendChild(e) { this.kids.push(e); } };
      const el = () => ({ hidden: false, style: {}, attrs: {}, classList: { s: new Set(), add(c) { this.s.add(c); }, remove(c) { this.s.delete(c); } },
        setAttribute(k, v) { this.attrs[k] = v; }, getBoundingClientRect: () => ({ bottom: 120, height: 40 }) });
      const topbar = el(); const nav = el(); nav.hidden = true;
      const w = { location: { protocol: proto, hostname: 'growlab.cc' }, ls,
        navigator: { onLine: true, serviceWorker: { register: async (u, o) => { w.reg = [u, o]; return {}; }, getRegistrations: async () => regs } },
        document: { readyState: 'complete', body, createElement: el, getElementById: id => ({ topbar, navBanner: nav }[id] || null), addEventListener() {} },
        addEventListener(ev, f) { (w.ev = w.ev || {})[ev] = f; }, Capacitor: native ? { isNativePlatform: () => true } : undefined, regs,
        requestIdleCallback(f, o) { w.idle = o; f(); } };
      return w;
    };
    const load = () => { delete require.cache[require.resolve('../pwa.js')]; return require('../pwa.js'); };
    let P = load(), w = mk(false);
    P.czPwaInit(w); await new Promise(r => setTimeout(r, 5));
    eq(JSON.stringify(w.reg), JSON.stringify(['sw.js', { scope: './', updateViaCache: 'none' }]), 'reģistrē sw.js');
    w.ev.offline();
    const b = P.CZ_PWA.el;
    ok(b && !b.hidden && /Nav interneta/.test(b.textContent) && b.attrs.role === 'status' && b.style.top === '128px', 'paziņojums zem joslas');
    w.ev.online();
    ok(/atkal ir/.test(b.textContent) && b.classList.s.has('back'), 'internets atkal ir');
    P = load(); w = mk(true);
    P.czPwaInit(w); await new Promise(r => setTimeout(r, 5));
    ok(!w.reg && w.regs.unreg === 1, 'Android lietotnē — nereģistrē, veco noņem');
    P = load(); w = mk(false, 'http:');
    P.czPwaInit(w); await new Promise(r => setTimeout(r, 5));
    ok(!w.reg, 'http (nedrošs) — nereģistrē');
    // V9: pirmajā atvēršanā reģistrē tikai pēc „load” un brīža miera (nekonkurē ar karti)
    P = load(); w = mk(false); w.document.readyState = 'interactive';
    P.czPwaInit(w); await new Promise(r => setTimeout(r, 5));
    ok(!w.reg && typeof w.ev.load === 'function', 'V9: pirms „load” — vēl nereģistrē');
    w.ev.load(); await new Promise(r => setTimeout(r, 5));
    ok(w.reg && w.idle && w.idle.timeout === 3000, 'V9: pēc „load” + miera (≤ 3 s) — reģistrē');
  });
  test('B14: manifests, ikonas, lapas, CSP, privātums, CI', () => {
    const m = JSON.parse(rd('manifest.webmanifest'));
    ok(m.name === 'Ceļa Zīmes' && m.start_url === './' && m.scope === './' && m.display === 'standalone' && m.lang === 'lv', 'manifests');
    for (const i of m.icons) {
      const b = fs14.readFileSync(path14.join(__dirname, '..', i.src));
      const wdt = b.readUInt32BE(16), hgt = b.readUInt32BE(20);
      ok(b.slice(1, 4).toString() === 'PNG' && i.sizes === wdt + 'x' + hgt, i.src + ' ' + wdt + 'x' + hgt);
    }
    ok(m.icons.some(i => i.purpose === 'maskable'), 'maskable ikona');
    for (const f of ['index.html']) {
      const h = rd(f);
      ok(h.includes('<link rel="manifest" href="manifest.webmanifest" crossorigin="use-credentials">') && /<script defer src="pwa\.js\?v=\d+"><\/script>/.test(h)
        && /apple-touch-icon\.png/.test(h), f + ': manifests un pwa.js');
      ok(/worker-src 'self'/.test(h), f + ': CSP ļauj sw.js');
    }
    ok(!/manifest|pwa\.js/.test(rd('admin.html')), 'admin.html bez sw');
    const sw = rd('sw.js');
    ok(!/supabase\.co|access_token/.test(sw.replace(/^\/\/.*$/gm, '')), 'sw.js kodā nav Supabase / atslēgu');
    ok(/cz-api-v1/.test(sw) && /CZ_SW_KEEP/.test(sw), 'cache.js kešs saglabājas');
    ok(/apskatītās kartes daļas un ārējo pakalpojumu atbildes \(kešatmiņa\)<\/td><td>Lai lietotne atvērtos un strādātu bez interneta/.test(rd('privacy.html')), 'privātuma politika');
    const y = rd('.github/workflows/tests.yml');
    ok(/node tests\/offline-smoke\.js/.test(y), 'CI: bezsaistes tests');
    ok(/serviceWorkers: 'block'/.test(rd('tests/map-smoke.js')), 'kartes testā sw.js netraucē');
    const k = rd('tools/sw-kill.js').replace(/^\/\/.*$/gm, '');
    ok(/registration\.unregister\(\)/.test(k) && !/'fetch'|navigate\(|reload/.test(k) && k.includes('^cz-(shell|data|tiles|mapres)-v'), 'avārijas sw-kill.js: noņem sevi, bez fetch, bez pārlādes cilpas (arī cz-mapres-v1)');
    ok(/## Bezsaistes režīms \(B14\)/.test(rd('README.md')) && /tools\/sw-kill\.js/.test(rd('README.md')), 'README: bezsaistes režīms un izslēgšana');
  });
}

// ---------- B15 (audits 2): būvēšana (versijas pēc satura, saspiešana) un vēlā ielāde ----------
{
  const fs15 = require('fs'), path15 = require('path'), os15 = require('os');
  const ROOT15 = path15.join(__dirname, '..');
  const rd = f => fs15.readFileSync(path15.join(ROOT15, f), 'utf8');
  const B = () => import(require('url').pathToFileURL(path15.join(ROOT15, 'tools', 'build.mjs')).href);
  test('B15: tools/build.mjs — atsauces, jaucējvērtības, pārrakstīšana', async () => {
    const b = await B();
    const html = '<link href="style-gl.css?v=163"><script src="./a.js?v=1"></script><script type="text/x-cz-lazy" src="rides.js?v=2"></script>' +
      '<script src="vendor/x.js"></script><a href="privacy.html">p</a><script src="https://x.test/e.js?v=1"></script>';
    eq(b.czBuildRefs(html).sort().join(','), 'a.js,rides.js,style-gl.css', 'tikai savi faili ar ?v= (arī vēlās ielādes)');
    const h = new Map([['a.js', 'aaaaaaaaaa'], ['rides.js', 'bbbbbbbbbb'], ['style-gl.css', 'cccccccccc']]);
    const out = b.czBuildRewrite(html, h);
    ok(/href="style-gl\.css\?v=cccccccccc"/.test(out) && /src="\.\/a\.js\?v=aaaaaaaaaa"/.test(out) && /src="rides\.js\?v=bbbbbbbbbb"/.test(out), 'versijas pēc satura');
    ok(/e\.js\?v=1"/.test(out) && /vendor\/x\.js"/.test(out), 'ārējie un bez versijas — neskarti');
    let thr = false; try { b.czBuildRewrite('<script src="z.js?v=1">', h); } catch { thr = true; }
    ok(thr, 'nezināms fails — kļūda');
    eq(b.czBuildHash(Buffer.from('x')), require('crypto').createHash('sha256').update('x').digest('hex').slice(0, 10), 'sha256 10 zīmes');
    ok(/^[0-9a-z]{10}$/.test(b.czBuildHash(Buffer.from('y'))) && /v=\[0-9a-z\.\]\+/.test(rd('sw.js')), 'hash der sw.js ?v= kārtulai');
  });
  test('B15: tools/build.mjs — globālo nosaukumu pārbaude (saspiešanai)', async () => {
    const b = await B();
    eq(b.czBuildTopNames('function a() {}\nasync function b() {}\nconst c = 1, d = 2;\nlet e;\nclass F {}\n  function nested() {}\n').join(','), 'a,b,c,e,F', 'augšējais līmenis');
    eq(b.czBuildTopNames('// x\n(function () {\nconst inside = 1;\nfunction f() {}\n})();\n').length, 0, 'viss failā IIFE — nav globālo');
    eq(b.czBuildCheckNames('function longName() {}\nconst other = 1;', 'function longName(){}const o=1;').join(','), 'other', 'pazudis nosaukums atrasts');
    eq(b.czBuildCheckNames('function f$x() {}', 'function f$x(){}').length, 0, '$ nosaukumos');
    eq(b.czBuildTopNames(rd('skins-art.js')).length, 0, 'skins-art.js (ģenerēts IIFE)');
    ok(b.czBuildTopNames(czAppSrc()).includes('czToast') && b.czBuildTopNames(rd('lazy.js')).includes('czLazyStart'), 'app-gl.js, lazy.js');
  });
  test('B15: tools/build.mjs — būvē kopiju bez saspiešanas (lokāli); repozitorija faili netiek mainīti', async () => {
    const b = await B();
    const dir = fs15.mkdtempSync(path15.join(os15.tmpdir(), 'czb-'));
    for (const f of fs15.readdirSync(ROOT15)) if (/\.(html|js|mjs|css)$/.test(f)) fs15.copyFileSync(path15.join(ROOT15, f), path15.join(dir, f));
    fs15.mkdirSync(path15.join(dir, 'data')); fs15.copyFileSync(path15.join(ROOT15, 'data', 'countries.js'), path15.join(dir, 'data', 'countries.js'));   // valstu dati (globālais audits)
    const before = rd('index.html');
    const r = await b.czBuild(dir, { log: () => {} });
    const h = fs15.readFileSync(path15.join(dir, 'index.html'), 'utf8');
    ok(!/\?v=\d{2,3}"/.test(h) && /app-gl\.js\?v=[0-9a-f]{10}"/.test(h) && /type="text\/x-cz-lazy" src="rides-ui\.js\?v=[0-9a-f]{10}"/.test(h), 'visas versijas pēc satura');
    ok(/redirect\.js\?v=[0-9a-f]{10}"/.test(fs15.readFileSync(path15.join(dir, 'index-gl.html'), 'utf8')), 'index-gl.html (pāradresācija) — arī versija pēc satura');
    ok(r.files.includes('admin.js') && r.files.includes('legal.css') && r.pages.length >= 5, 'arī admin, privātuma lapas');
    eq(rd('index.html'), before, 'repozitorijā nekas nav mainīts');
    // 02.12.2026: līdz oficiālajam izlaidumam — noindex katrā lapā, robots.txt bez Disallow (citādi noindex neredz)
    eq(b.CZ_NOINDEX, true, 'pirms izlaiduma — noindex ieslēgts');
    for (const p of r.pages) ok(fs15.readFileSync(path15.join(dir, p), 'utf8').split('name="robots"').length === 2, p + ': tieši viena noindex atzīme');
    const rb = fs15.readFileSync(path15.join(dir, 'robots.txt'), 'utf8');
    ok(rb.includes('Allow: /') && !rb.includes('Disallow'), 'robots.txt neliedz lasīt (meklētājs redz noindex)');
    eq(b.czNoindexHtml('<head><meta name="robots" content="noindex, nofollow"></head>'), '<head><meta name="robots" content="noindex, nofollow"></head>', 'neliek divreiz');
    fs15.rmSync(dir, { recursive: true, force: true });
  });
  test('B15: tools/build.mjs --minify (aizstājējs esbuild vietā) — ES modulis, sintakse, pazudis nosaukums', async () => {
    const b = await B();
    const mk = files => { const dir = fs15.mkdtempSync(path15.join(os15.tmpdir(), 'czm-'));
      for (const [f, c] of Object.entries(files)) { fs15.mkdirSync(path15.dirname(path15.join(dir, f)), { recursive: true }); fs15.writeFileSync(path15.join(dir, f), c); } return dir; };
    // „saspiež” kā esbuild: atstarpes ārā, „import * as” → „import*as”
    const fake = { transform: async (code, o) => ({ code: o.loader === 'css' ? code.replace(/\s+/g, ' ') : code.replace(/import \* as /g, 'import*as ').replace(/\n\s+/g, '\n') }) };
    const page = '<link href="s.css?v=1"><script type="module" src="m.js?v=1"></script><script defer src="a.js?v=1"></script><script src="vendor/v.mjs"></script>';
    let dir = mk({ 'index.html': page, 's.css': 'a {  color: red; }', 'm.js': "import * as x from './vendor/v.mjs';\nwindow.x = x;\n", 'a.js': 'function keep() {\n  return 1;\n}\n', 'vendor/v.mjs': 'export const v = 1;\n' });
    const r = await b.czBuild(dir, { minify: true, esbuild: fake, log: () => {} });
    ok(/import\*as x/.test(fs15.readFileSync(path15.join(dir, 'm.js'), 'utf8')) && r.files.length === 3, 'ES modulis — bez klasiskā skripta sintakses pārbaudes');
    eq(fs15.readFileSync(path15.join(dir, 'vendor/v.mjs'), 'utf8'), 'export const v = 1;\n', 'vendor/ netiek aiztikts');
    fs15.rmSync(dir, { recursive: true, force: true });
    dir = mk({ 'index.html': '<script src="a.js?v=1"></script>', 'a.js': 'function keep() {}\n' });
    let err = '';
    try { await b.czBuild(dir, { minify: true, esbuild: { transform: async () => ({ code: 'function k(){}' }) }, log: () => {} }); } catch (e) { err = e.message; }
    ok(/pazuda augšējā līmeņa nosaukumi: keep/.test(err), 'pārdēvēts globālais nosaukums — būvēšana neizdodas');
    try { await b.czBuild(dir, { minify: true, esbuild: { transform: async () => ({ code: 'function keep( {' }) }, log: () => {} }); err = ''; } catch (e) { err = e.message; }
    ok(err && !/pazuda/.test(err), 'sintakses kļūda — būvēšana neizdodas');
    fs15.rmSync(dir, { recursive: true, force: true });
  });
  test('B15: lazy.js — ielādē secībā, izsauc init, atceras spiedienu līdz ielādei', async () => {
    delete require.cache[require.resolve('../lazy.js')];
    const L = require('../lazy.js');
    const added = [], listeners = {}, clicks = [];
    const tags = [['parking.js?v=1', ''], ['rides-ui.js?v=2', 'ridesInit'], ['garage.js?v=3', 'garageInit']].map(([src, init]) => ({ getAttribute: k => k === 'src' ? src : k === 'data-init' ? init : null }));
    const btn = { id: 'ridesBtn', closest: () => btn, click: () => clicks.push('ridesBtn') };
    const w = { setTimeout: (f) => f(), ridesInit: () => { w.ri = (w.ri || 0) + 1; }, garageInit: () => { throw new Error('x'); }, czReportError: (e, wh) => { w.rep = wh; },
      czToast: t => { w.toast = t; },
      document: { querySelectorAll: () => tags, getElementById: id => (id === 'ridesBtn' ? btn : null), body: { appendChild: s => added.push(s) },
        createElement: () => { const s = { ev: {}, addEventListener(k, f) { this.ev[k] = f; } }; return s; },
        addEventListener: (k, f) => { listeners[k] = f; } } };
    L.czLazyGuard(w);
    let prevented = 0;
    listeners.click({ target: btn, preventDefault() { prevented++; }, stopImmediatePropagation() {} });
    ok(prevented === 1 && L.CZ_LAZY.pending.has('rides-ui.js') && w.toast === 'Ielādē…', 'spiediens pirms ielādes — atcerēts');
    ok(L.CZ_LAZY.started && added.length === 3, 'spiediens sāk ielādi');
    eq(added.map(s => s.src).join(','), 'parking.js?v=1,rides-ui.js?v=2,garage.js?v=3', 'secība');
    ok(added.every(s => s.async === false), 'async=false — izpilde secībā');
    ok(!L.czLazyStart(w), 'otrreiz nesāk');
    added[1].ev.load();
    ok(w.ri === 1 && clicks.join() === 'ridesBtn' && !L.CZ_LAZY.pending.has('rides-ui.js'), 'pēc ielādes — init un atcerētais spiediens');
    added[2].ev.load();
    ok(w.rep === 'lazy garageInit' && L.CZ_LAZY.done.has('garage.js'), 'init kļūda — ziņo, pārējais turpinās');
    prevented = 0;
    listeners.click({ target: btn, preventDefault() { prevented++; }, stopImmediatePropagation() {} });
    eq(prevented, 0, 'pēc ielādes spiediens netiek aizturēts');
    added[0].ev.error();
    ok(L.CZ_LAZY.failed.has('parking.js'), 'neielādējies fails atzīmēts');
  });
  test('B15: lapas — vēlās ielādes faili, lazy.js pirms app-gl.js, app-gl.js sāk ielādi; CI būvē un testē būvēto', () => {
    for (const f of ['index.html']) {
      const h = rd(f);
      for (const s of ['parking.js', 'park-gl.js', 'park-dest-gl.js', 'rides.js', 'rides-ui.js', 'skins-art.js', 'skins.js', 'garage.js', 'presence.js']) {
        ok(new RegExp('<script type="text/x-cz-lazy" src="' + s.replace('.', '\\.') + '\\?v=\\d+"').test(h) && !new RegExp('<script defer src="' + s.replace('.', '\\.')).test(h), f + ': ' + s + ' — vēlāk');
      }
      ok(/data-init="ridesInit"/.test(h) && /data-init="garageInit"/.test(h) && /data-init="presenceInit"/.test(h), f + ': init funkcijas');
      ok(h.indexOf('lazy.js?v=') > 0 && h.indexOf('lazy.js?v=') < h.indexOf('app-gl.js?v='), f + ': lazy.js pirms app-gl.js');
    }
    ok(/if \(typeof czLazyStart === 'function'\) czLazyStart\(\);/.test(czAppSrc()), 'app-gl.js init() beigās');
    const y = rd('.github/workflows/tests.yml');
    ok(/esbuild@\d+\.\d+\.\d+/.test(y) && /git archive HEAD \| tar -x -C "\$RUNNER_TEMP\/site"/.test(y) && /node tools\/build\.mjs "\$RUNNER_TEMP\/site" --minify/.test(y), 'CI: būvē');
    ok(/node tests\/map-smoke\.js "\$RUNNER_TEMP\/site"/.test(y) && /node tests\/offline-smoke\.js "\$RUNNER_TEMP\/site"/.test(y), 'CI: testē būvēto');
    const d = y.slice(y.indexOf('\n  deploy:\n'));
    ok(/actions\/download-artifact@v7/.test(d) && /source: \.\/site/.test(d) && !/actions\/checkout/.test(d), 'deploy — tieši pārbaudītā būvētā vietne');
    ok(/include-hidden-files: true/.test(y), '.well-known nonāk vietnē');
  });
  test('B15: sw.js — uzstādot neielādē vēlreiz to, kas jau ir (nemainīgs pēc adreses)', async () => {
    delete require.cache[require.resolve('../sw.js')];
    const sw = require('../sw.js');
    const store = new Map(); const fetched = [];
    const open = async n => { if (!store.has(n)) store.set(n, new Map()); const m = store.get(n); const key = k => (typeof k === 'string' ? k : k.url);
      return { put: async (k, r) => m.set(key(k), r), match: async k => m.get(key(k)), keys: async () => [...m.keys()].map(url => ({ url })), delete: async k => m.delete(key(k)) }; };
    sw.czSw.caches = { open, keys: async () => [...store.keys()], delete: async n => store.delete(n) };
    sw.czSw.fetch = async req => { const u = req.url || req; fetched.push(u); return new Response(u.endsWith('/index.html') ? '<script src="a.js?v=1"></script>' : 'x'); };
    await (await open('cz-shell-v1')).put('https://o.test/a.js?v=1', new Response('old'));
    await (await open('cz-shell-v1')).put('https://o.test/vendor/maplibre-gl-6.15.0/maplibre-gl-worker.mjs', new Response('old'));
    await sw.czSwInstall('https://o.test/');
    ok(!fetched.includes('https://o.test/a.js?v=1') && !fetched.some(u => u.includes('maplibre-gl-worker')), 'esošie netiek ielādēti');
    ok(fetched.includes('https://o.test/index.html') && fetched.includes('https://o.test/data/osm/cameras.json'), 'lapa un dati — vienmēr');
    // ierīce bez tīkla (navigator.onLine === false) — saglabātais uzreiz, tīklam neprasa
    fetched.length = 0; sw.czSw.offline = () => true;
    await (await open('cz-data-v1')).put('https://o.test/data/osm/index.json', new Response('cached'));
    eq(await (await sw.czSwHandle({ url: 'https://o.test/data/osm/index.json', mode: 'cors', method: 'GET' }, 'https://o.test')).text(), 'cached', 'dati bez tīkla');
    eq(await (await sw.czSwHandle({ url: 'https://o.test/', mode: 'navigate', method: 'GET' }, 'https://o.test')).text(), '<script src="a.js?v=1"></script>', 'lapa bez tīkla');
    eq(fetched.length, 0, 'tīklam neprasa');
    sw.czSw.offline = () => false;
  });
}

// ---------- B16 (audits 2): mantotie faili, viena lapa, app-gl.js daļās, koda pārbaude ----------
{
  const fs16 = require('fs'), path16 = require('path');
  const ROOT16 = path16.join(__dirname, '..');
  const rd = f => fs16.readFileSync(path16.join(ROOT16, f), 'utf8');
  const C = () => import(require('url').pathToFileURL(path16.join(ROOT16, 'tools', 'check-js.mjs')).href);
  test('B16: mantotie faili dzēsti un nekur nav minēti', () => {
    for (const f of ['app.js', 'basemap.js', 'roads.js', 'signlayer.js', 'style.css']) ok(!fs16.existsSync(path16.join(ROOT16, f)), f + ' dzēsts');
    for (const f of fs16.readdirSync(ROOT16).filter(n => /\.html$/.test(n)))
      ok(!/["'\/](app|basemap|roads|signlayer)\.js|style\.css/.test(rd(f)), f + ': nav atsauču uz mantotajiem failiem');
  });
  test('B16: viena lietotnes lapa — index-gl.html tikai pāradresē (saglabā ?parametrus un #)', () => {
    const h = rd('index-gl.html');
    ok(/<script src="redirect\.js\?v=\d+"><\/script>/.test(h) && /<link rel="canonical" href="\.\/">/.test(h) && !/app-gl\.js|maplibre/.test(h), 'pāradresācijas lapa');
    ok(/<noscript><meta http-equiv="refresh" content="0; url=\.\/"><\/noscript>/.test(h), 'bez JavaScript — arī');
    delete require.cache[require.resolve('../redirect.js')];
    const { czRedirectTarget: t } = require('../redirect.js');
    eq(t({ pathname: '/index-gl.html', search: '?code=abc', hash: '#access_token=x' }), '/?code=abc#access_token=x', 'parametri un # saglabāti');
    eq(t({ pathname: '/index-gl.html', search: '', hash: '' }), '/', 'bez parametriem');
    ok(/location\.replace\(/.test(rd('redirect.js')), 'aizstāj vēsturē');
    const sw = rd('sw.js');
    ok(!/'\.\/index-gl\.html'/.test(sw) && /new URL\('\.\/index\.html', base\)/.test(sw), 'sw.js — galvenā lapa ir index.html');
    ok(/index-gl\.html\?code=abc#tok=1/.test(rd('tests/map-smoke.js')), 'kartes tests pārbauda pāradresāciju pārlūkā');
  });
  test('B16: app-gl.js daļās — lapā secībā, app-start.js pēdējais (init), kods nav mainīts', () => {
    const h = rd('index.html');
    const order = [...h.matchAll(/<script defer src="(app-[\w-]+\.js)\?v=\d+"><\/script>/g)].map(m => m[1]).filter(f => f !== 'app-native.js');
    eq(order.join(','), CZ_APP_PARTS.join(','), 'secība lapā = CZ_APP_PARTS');
    ok(h.indexOf('app-start.js') < h.indexOf('traffic-gl.js'), 'init() pirms traffic-gl.js — kā agrāk');
    eq(rd('app-start.js').replace(/^\/\/.*\n/gm, '').trim(), 'init();', 'app-start.js tikai izsauc init()');
    ok(!/^init\(\);$/m.test(rd('app-gl.js')) && /^async function init\(\)/m.test(rd('app-gl.js')), 'app-gl.js definē init, bet neizsauc');
    for (const f of CZ_APP_PARTS.slice(1, -1)) {
      const src = rd(f);
      ok(/B16 \(audits 2\): pārcelts no app-gl\.js bez izmaiņām/.test(src), f + ': galvene');
      ok(rd('app-gl.js').split('\n').length < 2100 && src.split('\n').length < 700, f + ': izmērs');
    }
  });
  test('B16: tools/check-js.mjs — skripti no lapas, sasaiste, rindu karte, typeof aizsardzība', async () => {
    const c = await C();
    eq(c.czCheckScripts('<script src="guard.js?v=1"></script><script type="module" src="m.js?v=1"></script><script defer src="a.js?v=2"></script>' +
      '<script type="text/x-cz-lazy" src="./l.js?v=3"></script><script src="https://x.test/e.js"></script>').join(','), 'guard.js,a.js,l.js', 'klasiskie skripti secībā');
    const files = { 'a.js': 'const x = 1;\nfunction f() {}\nif (typeof module !== "undefined") module.exports = { f };\n', 'b.js': 'f();\n' };
    const b = c.czCheckBundle(['a.js', 'b.js'], f => files[f]);
    ok(!/module\.exports/.test(b.text) && /globalThis\.__czExports/.test(b.text), 'module.exports — lai TypeScript neuzskata par moduli');
    const lines = b.text.split('\n');
    const at = c.czCheckLocate(b.map, lines.indexOf('f();') + 1);
    eq(at.file + ':' + at.line, 'b.js:1', 'rindu karte');
    const parsed = c.czCheckParse(`index.bundle.js(${lines.indexOf('f();') + 1},1): error TS2304: Cannot find name 'f'.\nother.js(1,1): error TS1: x\n`, b.map, 'index.bundle.js');
    ok(parsed.length === 1 && parsed[0].file === 'b.js' && parsed[0].code === 'TS2304', 'izvades parsēšana');
    ok(c.czCheckGuarded("a = typeof state !== 'undefined' && state.me", 'state') && !c.czCheckGuarded('state.me', 'state'), 'typeof aizsardzība');
    for (const k of ['TS2304', 'TS2552', 'TS2451', 'TS2448', 'TS1117', 'TS7027', 'TS7029']) ok(c.CZ_CHECK_FAIL.has(k), k + ' — kļūda');
    ok(/declare var maplibregl/.test(rd('tools/check-js.d.ts')) && /declare function skinArtSvg/.test(rd('tools/check-js.d.ts')), 'globālie no ES moduļa / IIFE');
    const y = rd('.github/workflows/tests.yml');
    ok(/typescript@\d+\.\d+\.\d+/.test(y) && /node tools\/check-js\.mjs/.test(y), 'CI: koda pārbaude');
  });
}

// ---------- B17 (audits 2): E2E ar īstiem Supabase servisiem; uzvedība, nevis teksts; versijas vienā vietā ----------
{
  const fs17 = require('fs'), path17 = require('path'), crypto17 = require('crypto');
  const ROOT17 = path17.join(__dirname, '..');
  const rd = f => fs17.readFileSync(path17.join(ROOT17, f), 'utf8');
  const E = require('./e2e/stack.js');
  test('B17: E2E steks — tikai lokāla datubāze, migrācijas pēc ORDER.txt, pareizi parakstīti JWT', () => {
    for (const h of ['localhost', '127.0.0.1', '::1', '/tmp', '/var/run/postgresql', undefined]) ok(E.czE2eLocalHost(h), 'lokāls: ' + h);
    for (const h of ['db.pkqusuoicxmwcgwsrdqy.supabase.co', 'aws-0-eu-west-1.pooler.supabase.com', '10.0.0.5', 'example.com']) ok(!E.czE2eLocalHost(h), 'atteikts: ' + h);
    const order = E.czE2eOrder(rd('supabase/ORDER.txt'));
    eq(order.length, rd('supabase/ORDER.txt').split('\n').filter(l => /^\d+ /.test(l)).length, 'visi ORDER.txt faili');
    ok(order.every(f => fs17.existsSync(path17.join(ROOT17, 'supabase', f))), 'faili eksistē');
    const tok = E.czE2eJwt({ role: 'anon' }, 'x'.repeat(40)), [h, p, s] = tok.split('.');
    eq(JSON.parse(Buffer.from(p, 'base64url')).role, 'anon');
    eq(s, crypto17.createHmac('sha256', 'x'.repeat(40)).update(h + '.' + p).digest('base64url'), 'HS256 paraksts');
  });
  test('B17: E2E — pārlūkā tikai publiskā (anon) atslēga; servisa atslēga un paroles tikai lokālai testa datubāzei', () => {
    const flow = rd('tests/e2e/rides-flow.js'), stack = rd('tests/e2e/stack.js');
    ok(flow.includes("anonKey: '${st.anonKey}'") && !/serviceKey/.test(flow), 'lietotnes konfigurācijā tikai anon atslēga');
    ok(!/sb_secret_|sb_publishable_|supabase\.co/.test(flow + stack + rd('tests/e2e/bootstrap.sql')), 'nav īstu atslēgu un produkcijas adreses');
    ok(/czE2eLocalHost\(pg\.host\)/.test(stack) && /drop database if exists \$\{DB\}/.test(stack), 'pārbauda adresi pirms datubāzes dzēšanas');
  });
  test('B17: CI darbs e2e — Auth un PostgREST fiksētas versijas ar SHA-256, vietne gaida E2E', () => {
    const y = rd('.github/workflows/tests.yml');
    const e = y.slice(y.indexOf('\n  e2e:\n'), y.indexOf('\n  deploy:\n'));
    ok(/supabase\/auth\/releases\/download\/v\d+\.\d+\.\d+\//.test(e) && /PostgREST\/postgrest\/releases\/download\/v\d+\.\d+\.\d+\//.test(e), 'fiksētas versijas');
    eq((e.match(/[0-9a-f]{64} {2}\S+" \| sha256sum -c -/g) || []).length, 2, 'abām programmām SHA-256 pārbaude');
    ok(/node tests\/e2e\/rides-flow\.js/.test(e) && /image: postgres:16/.test(e), 'palaiž plūsmu pret PostgreSQL 16');
  });
  test('B17: versijas vienā vietā — katram lapas failam ir ?v= un fails eksistē; testi nepārbauda versiju numurus', () => {
    for (const page of ['index.html', 'admin.html', 'privacy.html', 'terms.html', 'index-gl.html', 'privacy-en.html', 'terms-en.html', 'privacy-ru.html', 'terms-ru.html']) {
      const h = rd(page);
      const refs = [...h.matchAll(/(?:src|href)="(\.?\/?[\w./-]+\.(?:js|css))(\?v=[^"]*)?"/g)].filter(m => !/^(https?:)?\/\//.test(m[1]) && !m[1].startsWith('vendor/'));
      ok(refs.length > 0, page + ': ir faili');
      for (const m of refs) {
        ok(m[2] && /^\?v=\w+$/.test(m[2]), page + ': ' + m[1] + ' ar ?v=');
        ok(fs17.existsSync(path17.join(ROOT17, m[1].replace(/^\.\//, ''))), page + ': ' + m[1] + ' eksistē');
      }
      const seen = refs.map(m => m[1]);
      eq(seen.length, new Set(seen).size, page + ': neviens fails divreiz');
    }
    // ?v= vērtību izvietojot nosaka tools/build.mjs (pēc satura) — testiem tā nav jāzina
    const self = rd('tests/run.js');
    ok(!new RegExp('\\\\\\?v=\\(?1[0-9\\[]').test(self), 'tests/run.js: nav pārbaužu, kas prasa konkrētu ?v= numuru');
  });
  test('B17: teksta pārbaudes nepalielinās (uzvedības testi: tests/e2e/, tests/*-test.sql)', () => {
    const self = rd('tests/run.js');
    const sqlText = self.split('.test(' + 'sql').length - 1;
    const rx = (self.match(new RegExp('/[gimsuy]*\\.test\\(', 'g')) || []).length;
    // Robežas — B17 (27.11.2026) stāvoklis: SQL faila teksta pārbaudes 133 → 50, visas regulārās izteiksmes 1268 → 1148 (B18: 1136, B20: 1135), versiju numuri 48 → 0.
    // Ja pārbaudi aizstāj ar uzvedības testu — samazini skaitli. Palielināt nedrīkst: jaunai SQL loģikai — scenārijs tests/*-test.sql.
    ok(sqlText <= 50, 'SQL faila teksta pārbaudes: ' + sqlText + ' (≤ 50)');
    ok(rx <= 1135, 'regulārās izteiksmes pret tekstu: ' + rx + ' (≤ 1135)');
    for (const f of ['reports-test.sql', 'ratings-stats-test.sql', 'permissions-test.sql']) ok(rd('tests/run-sql.sh').includes('t:' + f), f + ' — CI');
  });
}

// ---------- B18 (audits 2): stripe-webhook kā vesela programma — viltots Stripe un datubāze, īstā loģika ----------
{
  const fs18 = require('fs'), path18 = require('path');
  const WH18 = path18.join(__dirname, '..', 'supabase', 'functions', 'stripe-webhook', 'index.ts');
  const OID = '11111111-2222-4333-8444-555555555555', PAS = 'aaaaaaaa-0000-4000-8000-00000000000a', DRV = 'dddddddd-0000-4000-8000-00000000000d';
  // Ielādē stripe-webhook/index.ts (bez izmaiņām, izņemot Stripe bibliotēkas importu) ar viltotu Deno, fetch un Stripe
  function loadWebhook(state) {
    const strip = require('module').stripTypeScriptTypes;
    if (typeof strip !== 'function') throw new Error('vajag Node 22.13+ (module.stripTypeScriptTypes)');
    let src = fs18.readFileSync(WH18, 'utf8');
    const imp = "import Stripe from 'npm:stripe@17.7.0';";
    if (!src.includes(imp)) throw new Error('nav Stripe importa');
    src = strip(src.replace(imp, ''), { mode: 'strip' });
    const env = { STRIPE_SECRET_KEY: 'sk_test_x', STRIPE_WEBHOOK_SECRET: 'whsec_x', SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'sb_secret_x', ...(state.env || {}) };
    let handler = null;
    const Deno = { env: { get: k => env[k] }, serve: h => { handler = h; } };
    // Stripe bibliotēka: paraksts „derīgs” tikai, ja galvenē „ok” (īstā pārbaude — Stripe SDK; šeit pārbauda, ka bez tās nekas nenotiek)
    const Stripe = function () { this.webhooks = { constructEventAsync: async (body, sig, secret) => {
      if (sig !== 'ok' || secret !== 'whsec_x') throw new Error('bad sig'); return JSON.parse(body); } }; };
    Stripe.createFetchHttpClient = () => null; Stripe.createSubtleCryptoProvider = () => null;
    const calls = state.calls = [];
    const fetch = async (url, init = {}) => {
      const u = String(url), body = init.body ? JSON.parse(init.body) : null;
      calls.push({ url: u, method: init.method || 'GET', body, headers: init.headers || {} });
      const reply = (code, j) => new Response(j === undefined ? '' : JSON.stringify(j), { status: code });
      if (u.startsWith('https://api.stripe.com/v1/')) {
        const k = u.slice(26).split('?')[0];
        return k in state.stripe ? reply(200, state.stripe[k]) : reply(404, { error: { message: 'nav' } });
      }
      if (u.startsWith('https://db.test/rest/v1/stripe_events?id=eq.')) return reply(200, state.seen ? [{ id: 'x' }] : []);
      if (u.startsWith('https://db.test/rest/v1/stripe_events')) { state.events.push(body); return reply(201); }
      if (u.startsWith('https://db.test/rest/v1/ride_payments?')) return reply(200, state.row ? [state.row] : []);
      if (u.startsWith('https://db.test/rest/v1/rpc/ride_payment_mark')) { state.marks.push(body); return reply(200, true); }
      return reply(500, { error: 'neparedzēts ' + u });
    };
    new Function('Deno', 'Stripe', 'fetch', src)(Deno, Stripe, fetch);
    return async (event, sig = 'ok') => {
      const res = await handler(new Request('https://fn.test/', { method: 'POST', headers: { 'stripe-signature': sig }, body: JSON.stringify(event) }));
      return { status: res.status, body: await res.json() };
    };
  }
  const base = (o = {}) => ({ events: [], marks: [], seen: false, stripe: {},
    row: { session_id: 'cs_1', status: 'created', offer: { driver_id: DRV, request: { user_id: PAS } } }, ...o });
  const session = (paid, refunds = []) => ({ id: 'cs_1', metadata: { offer_id: OID }, payment_status: paid ? 'paid' : 'unpaid', amount_total: 500,
    payment_intent: { id: 'pi_1', latest_charge: { id: 'ch_1', amount: 500, refunds: { data: refunds, has_more: false } } } });

  test('B18: webhook — nederīgs paraksts → 400, nekas netiek lasīts vai rakstīts', async () => {
    const st = base(); const send = loadWebhook(st);
    const r = await send({ id: 'evt_1', type: 'checkout.session.completed', data: { object: {} } }, 'bad');
    eq(r.status, 400); eq(st.calls.length, 0, 'ne Stripe, ne datubāze');
    const r2 = await (loadWebhook(base({ env: { STRIPE_WEBHOOK_SECRET: '' } })))({ id: 'e', type: 'x', data: { object: {} } });
    eq(r2.status, 500, 'bez iestatījumiem — 500 (Stripe atkārtos)');
    ok(!JSON.stringify(r2.body).includes('whsec') && !JSON.stringify(r2.body).includes('sk_test'), 'atslēgas atbildē nenonāk');
  });
  test('B18: webhook — samaksāts → „paid” (stāvoklis no Stripe, ne no notikuma); nesamaksāts — nē; atkārtots notikums — nekas', async () => {
    let st = base({ stripe: { 'checkout/sessions/cs_1': session(true) } }); let send = loadWebhook(st);
    let r = await send({ id: 'evt_2', type: 'checkout.session.completed', data: { object: { id: 'cs_1', payment_status: 'paid', metadata: { offer_id: OID } } } });
    eq(r.body.result, 'paid'); eq(st.marks.length, 1); eq(st.marks[0].p_status, 'paid'); eq(st.marks[0].p_user_id, PAS, 'pasažiera vārdā');
    eq(st.events[0].id, 'evt_2'); eq(st.events[0].offer_id, OID, 'notikums pierakstīts');
    st = base({ stripe: { 'checkout/sessions/cs_1': session(false) } }); send = loadWebhook(st);
    r = await send({ id: 'evt_3', type: 'checkout.session.completed', data: { object: { id: 'cs_1', payment_status: 'paid', metadata: { offer_id: OID } } } });
    eq(st.marks.length, 0, 'notikums saka „paid”, Stripe — nē → neraksta');
    st = base({ seen: true, stripe: { 'checkout/sessions/cs_1': session(true) } }); send = loadWebhook(st);
    r = await send({ id: 'evt_2', type: 'checkout.session.completed', data: { object: { id: 'cs_1', payment_status: 'paid', metadata: { offer_id: OID } } } });
    ok(r.body.duplicate === true && st.marks.length === 0 && st.events.length === 0, 'atkārtots (Stripe „Resend”) — nekas');
  });
  test('B18: webhook — atmaksa: pilna → „refunded”, daļēja vai gaidoša — paliek „paid”', async () => {
    const ev = { id: 'evt_4', type: 'charge.refunded', data: { object: { id: 'ch_1', metadata: { offer_id: OID }, payment_intent: 'pi_1' } } };
    let st = base({ row: { ...base().row, status: 'paid' }, stripe: { 'checkout/sessions/cs_1': session(true, [{ id: 're_1', amount: 200, status: 'succeeded', created: 1 }]) } });
    let r = await loadWebhook(st)(ev);
    eq(r.body.result, 'partial'); eq(st.marks.length, 0, 'daļēja — neraksta');
    st = base({ row: { ...base().row, status: 'paid' }, stripe: { 'checkout/sessions/cs_1': session(true, [{ id: 're_2', amount: 500, status: 'pending', created: 1 }]) } });
    r = await loadWebhook(st)(ev); eq(r.body.result, 'pending'); eq(st.marks.length, 0, 'gaidoša — neraksta');
    st = base({ row: { ...base().row, status: 'paid' }, stripe: { 'checkout/sessions/cs_1': session(true, [{ id: 're_3', amount: 500, status: 'succeeded', created: 2, metadata: { cz_reason: 'cancelled_before_pickup' } }]) } });
    r = await loadWebhook(st)(ev);
    eq(r.body.result, 'refunded'); eq(st.marks[0].p_status, 'refunded'); eq(st.marks[0].p_refund_id, 're_3'); eq(st.marks[0].p_reason, 'cancelled_before_pickup'); eq(st.marks[0].p_cents, 500);
  });
  test('B18: PAYMENTS-TEST.md — Stripe webhook notikumu saraksts sakrīt ar kodu; pārbaudes vaicājumi eksistē', () => {
    const src = fs18.readFileSync(WH18, 'utf8');
    const sw = src.slice(src.indexOf('switch (event.type)'));
    const evs = [...sw.matchAll(/case '([a-z_.]+)':/g)].map(m => m[1]);
    const doc = fs18.readFileSync(path18.join(__dirname, '..', 'PAYMENTS-TEST.md'), 'utf8');
    const listed = [...doc.slice(doc.indexOf('Developers → Webhooks'), doc.indexOf('3. Izvietota')).matchAll(/`([a-z_.]+\.[a-z_.]+)`/g)].map(m => m[1]);
    ok(evs.length >= 14, 'notikumi kodā: ' + evs.length);
    eq(listed.slice().sort().join(','), evs.slice().sort().join(','), 'dokumentā tieši tie notikumi, ko apstrādā webhook');
    for (const f of ['tools/pay-check.sql', 'tools/pay-recent.sql']) ok(fs18.existsSync(path18.join(__dirname, '..', f)) && doc.includes(f), f);
  });
  test('B18: webhook — strīds (chargeback): brauciena ID no maksājuma, pierakstīts; maksājuma statuss nemainās', async () => {
    const pi = { 'payment_intents/pi_1': { id: 'pi_1', metadata: { offer_id: OID } }, 'payment_intents/pi_9': { id: 'pi_9', metadata: {} } };
    const cases = [['charge.dispute.created', 'needs_response', 'dispute_needs_response'], ['charge.dispute.updated', 'under_review', 'dispute_under_review'],
      ['charge.dispute.closed', 'lost', 'dispute_closed_lost'], ['charge.dispute.closed', 'won', 'dispute_closed_won'],
      ['charge.dispute.funds_withdrawn', 'needs_response', 'dispute_funds_withdrawn'], ['charge.dispute.funds_reinstated', 'won', 'dispute_funds_reinstated']];
    for (const [type, status, want] of cases) {
      const st = base({ stripe: pi });
      const r = await loadWebhook(st)({ id: 'evt_d', type, data: { object: { id: 'dp_1', payment_intent: 'pi_1', status, reason: 'fraudulent', amount: 500 } } });
      eq(r.status, 200, type); eq(r.body.result, want, type + ' ' + status);
      eq(st.events[0].offer_id, OID, 'brauciens atrasts'); eq(st.marks.length, 0, 'statuss netiek mainīts');
    }
    const st = base({ stripe: pi });
    const r = await loadWebhook(st)({ id: 'evt_e', type: 'charge.dispute.created', data: { object: { id: 'dp_2', payment_intent: 'pi_9', status: 'needs_response' } } });
    eq(r.body.result, 'not_ride', 'cits Stripe maksājums (nav brauciens)');
  });
}

// ---------- B19 (audits 2): Android parakstītais laidiens — atslēgas pārbaude, laidiena pārbaude, atjaunināšanas tests ----------
{
  const fs19 = require('fs'), path19 = require('path'), os19 = require('os'), cp19 = require('child_process');
  const ROOT19 = path19.join(__dirname, '..'), rd19 = f => fs19.readFileSync(path19.join(ROOT19, f), 'utf8');
  test('B19: neviena darbplūsma nav uz ubuntu-latest (26.04 salauza Playwright / pg_dump; Android emulators — tas pats risks)', () => {
    for (const f of fs19.readdirSync(path19.join(ROOT19, '.github', 'workflows'))) {
      const y = rd19('.github/workflows/' + f);
      ok(!y.includes('ubuntu-latest'), f + ': nav ubuntu-latest');
      ok(y.split('runs-on: ').slice(1).every(r => r.startsWith('ubuntu-24.04') || r.startsWith('${{ matrix.os }}')), f + ': runs-on ubuntu-24.04');
    }
  });
  test('B19: android.yml — atslēgu pārbauda pirms būvēšanas, laidienu pēc; ierīcē — atjaunināšana virs iepriekšējās versijas', () => {
    const wf = rd19('.github/workflows/android.yml');
    const at = s => { const i = wf.indexOf(s); ok(i >= 0, 'android.yml: ' + s); return i; };
    ok(at('bash scripts/signing-check.sh') < at('npx cap add android'), 'atslēgas pārbaude pirms būvēšanas');
    ok(at('./gradlew assembleRelease bundleRelease') < at('bash scripts/verify-release.sh out/cela-zimes.apk out/cela-zimes.aab out/release-cert-sha256.txt') && wf.indexOf('bash scripts/verify-release.sh') < at('FP=$(cat mobile/out/release-cert-sha256.txt)'), 'laidiena pārbaude pēc būvēšanas, pirms assetlinks.json');
    at("CZ_KEY_ALIAS: ${{ secrets.ANDROID_KEY_ALIAS || 'celazimes' }}"); at('CZ_KEY_PASSWORD: ${{ secrets.ANDROID_KEY_PASSWORD || secrets.ANDROID_KEYSTORE_PASSWORD }}');
    ok(!wf.includes('-storepass'), 'paroles komandrindā darbplūsmā nav (tikai skriptā no vides)');
    ok(at('gh release download android-test -p cela-zimes.apk -D prev') < at('bash mobile/scripts/release-test.sh out/cela-zimes.apk prev/cela-zimes.apk device-test/release'), 'iepriekšējā versija lejupielādēta pirms ierīces testa');
    ok(wf.indexOf('bash mobile/scripts/device-test.sh out/cela-zimes-debug.apk device-test\n') < wf.indexOf('bash mobile/scripts/release-test.sh') && wf.indexOf('release-test.sh') < at('needs: [build, device]'), 'publicē tikai pēc abiem ierīces testiem');
  });
  if (process.platform !== 'win32') {
    const tmp = () => fs19.mkdtempSync(path19.join(os19.tmpdir(), 'cz-b19-'));
    const stub = (dir, name, body) => { const f = path19.join(dir, name); fs19.writeFileSync(f, '#!/usr/bin/env bash\n' + body); fs19.chmodSync(f, 0o755); return f; };
    const sh = (script, args, env) => { const r = cp19.spawnSync('bash', [path19.join(ROOT19, 'mobile', 'scripts', script)].concat(args), { env: Object.assign({ PATH: process.env.PATH }, env), encoding: 'utf8' }); return { code: r.status, out: r.stdout + r.stderr }; };
    const FP = Array.from({ length: 32 }, (_, i) => (i * 7 + 16).toString(16).toUpperCase().padStart(2, '0').slice(-2)).join(':');
    // Viltots keytool: atslēgas fails = "KS:" + aizpildījums; pareizā parole PW; alias celazimes
    const KT = `a="$*"; get(){ while [ $# -gt 0 ]; do [ "$1" = "$K" ] && { echo "$2"; return; }; shift; done; }
f=$(K=-keystore get "$@"); sp=$(K=-storepass get "$@"); al=$(K=-alias get "$@"); kp=$(K=-keypass get "$@")
[ -n "$KT_LOG" ] && echo "alias=$al" >> "$KT_LOG"
head -c 3 "$f" | grep -q "KS:" || { echo "keytool error: java.io.IOException: Invalid keystore format"; exit 1; }
[ "$sp" = "\${KT_PASS:-PW}" ] || { echo "keytool error: java.io.IOException: keystore password was incorrect"; exit 1; }
case "$a" in
*-certreq*) [ "\${KT_TYPE:-PKCS12}" = PKCS12 ] || [ "$kp" = "\${KT_KEYPASS:-PW}" ] || { echo "keytool error: java.security.UnrecoverableKeyException: Cannot recover key"; exit 1; }; exit 0;;
*-alias*) [ "$al" = "\${KT_ALIAS:-celazimes}" ] || { echo "keytool error: java.lang.Exception: Alias <$al> does not exist"; exit 1; }
  printf 'Keystore type: %s\\nAlias name: %s\\nEntry type: %s\\nValid from: Sat Nov 28 12:00:00 UTC 2026 until: %s\\nCertificate fingerprints:\\n\\t SHA1: AA\\n\\t SHA256: ${FP}\\n' "\${KT_TYPE:-PKCS12}" "$al" "\${KT_ENTRY:-PrivateKeyEntry}" "\${KT_UNTIL:-Wed Apr 15 12:00:00 UTC 2054}";;
*) printf 'Keystore type: PKCS12\\n\\nYour keystore contains 1 entry\\n\\n%s, Nov 28, 2026, PrivateKeyEntry, \\nCertificate fingerprint (SHA-256): ${FP}\\n' "\${KT_ALIAS:-celazimes}";;
esac
`;
    test('B19: signing-check.sh — katrai nepareizai GitHub Secrets vērtībai skaidra kļūda; paroles neizdrukā; derīga atslēga → SHA-256', () => {
      const d = tmp(), kt = stub(d, 'keytool', KT), ks = path19.join(d, 'r.jks'), cert = path19.join(d, 'cert.txt'), log = path19.join(d, 'log');
      const good = Buffer.from('KS:' + 'x'.repeat(700)).toString('base64');
      const run = (env) => sh('signing-check.sh', [], Object.assign({ KEYTOOL: kt, KS_FILE: ks, CERT_OUT: cert, KT_LOG: log }, env));
      let r = run({}); eq(r.code, 2, 'nav atslēgas → tikai testa APK'); ok(r.out.includes('::warning::'), 'brīdinājums');
      r = run({ KS_PASS: 'PW' }); eq(r.code, 1, 'parole bez atslēgas faila'); ok(r.out.includes('nav ANDROID_KEYSTORE_BASE64'), r.out);
      r = run({ KS_B64: good }); eq(r.code, 1); ok(r.out.includes('Nav ANDROID_KEYSTORE_PASSWORD'), r.out);
      r = run({ KS_B64: '###', KS_PASS: 'PW' }); eq(r.code, 1); ok(r.out.includes('nav derīgs base64'), r.out);
      r = run({ KS_B64: Buffer.from('KS:short').toString('base64'), KS_PASS: 'PW' }); eq(r.code, 1); ok(r.out.includes('pārāk īss'), r.out);
      r = run({ KS_B64: Buffer.from('PK' + 'x'.repeat(700)).toString('base64'), KS_PASS: 'PW' }); eq(r.code, 1); ok(r.out.includes('nav atslēgas fails'), r.out);
      r = run({ KS_B64: good, KS_PASS: 'Nepareiza-Parole-77' }); eq(r.code, 1); ok(r.out.includes('ANDROID_KEYSTORE_PASSWORD nav pareiza') && !r.out.includes('Nepareiza-Parole-77'), 'nepareiza parole (bez paroles izvadē): ' + r.out);
      r = run({ KS_B64: good, KS_PASS: 'PW', KEY_ALIAS: 'mykey' }); eq(r.code, 1); ok(r.out.includes('Failā ir: celazimes'), 'nepareizs alias — parāda esošos: ' + r.out);
      r = run({ KS_B64: good, KS_PASS: 'PW', KEY_PASS: 'cita' }); eq(r.code, 1); ok(r.out.includes('ANDROID_KEY_PASSWORD jābūt tādai pašai'), 'PKCS12 ar citu atslēgas paroli: ' + r.out);
      r = run({ KS_B64: good, KS_PASS: 'PW', KEY_PASS: 'cita', KT_TYPE: 'JKS' }); eq(r.code, 1); ok(r.out.includes('ANDROID_KEY_PASSWORD nav pareiza'), 'JKS nepareiza atslēgas parole: ' + r.out);
      r = run({ KS_B64: good, KS_PASS: 'PW', KT_ENTRY: 'trustedCertEntry' }); eq(r.code, 1); ok(r.out.includes('nav privātā atslēga'), r.out);
      r = run({ KS_B64: good, KS_PASS: 'PW', KT_UNTIL: 'Mon Jan 01 00:00:00 UTC 2024' }); eq(r.code, 1); ok(r.out.includes('derīgums beidzies'), r.out);
      fs19.writeFileSync(log, '');
      r = run({ KS_B64: good.replace(/(.{40})/g, '$1\r\n '), KS_PASS: 'PW' });
      eq(r.code, 0, 'derīga atslēga (base64 ar rindiņām un atstarpēm — kā ielīmēts): ' + r.out);
      eq(fs19.readFileSync(cert, 'utf8').trim(), FP, 'sertifikāta SHA-256 failā');
      ok(fs19.readFileSync(log, 'utf8').split('\n').filter(Boolean).every(l => l === 'alias=celazimes'), 'bez ANDROID_KEY_ALIAS — celazimes');
      eq(fs19.statSync(ks).mode & 0o077, 0, 'atslēgas fails tikai īpašniekam (600)');
      ok(!r.out.includes('::warning::'), 'derīgums līdz 2054 — bez brīdinājuma');
      r = run({ KS_B64: good, KS_PASS: 'PW', KEY_PASS: 'PW', KEY_ALIAS: 'celazimes', KT_TYPE: 'JKS', KT_UNTIL: 'Fri Jan 01 00:00:00 UTC 2032' });
      eq(r.code, 0, 'JKS ar pareizu atslēgas paroli'); ok(r.out.includes('Google Play prasa vismaz līdz 22.10.2033'), 'īss derīgums — Play brīdinājums');
      fs19.rmSync(d, { recursive: true, force: true });
    });
    test('B19: verify-release.sh — atrod citu atslēgu, testa būvējumu, v1 parakstu, nepareizu versiju un AAB', () => {
      const d = tmp(), cert = path19.join(d, 'cert.txt'); fs19.writeFileSync(cert, FP + '\n');
      const low = FP.replace(/:/g, '').toLowerCase();
      const tools = {
        APKSIGNER: stub(d, 'apksigner', `echo "Verifies"; echo "Verified using v1 scheme (JAR signing): true"; echo "Verified using v2 scheme (APK Signature Scheme v2): \${AS_V2:-true}"; echo "Number of signers: 1"; echo "Signer #1 certificate DN: CN=Celazimes"; echo "Signer #1 certificate SHA-256 digest: \${AS_FP}"; exit \${AS_RC:-0}\n`),
        AAPT: stub(d, 'aapt', `echo "package: name='cc.growlab.celazimes' versionCode='\${AA_VC:-42}' versionName='0.2.0' platformBuildVersionName='15'"; [ -z "$AA_DBG" ] || echo "application-debuggable"\n`),
        JARSIGNER: stub(d, 'jarsigner', `echo "jar verified."\n`),
        KEYTOOL: stub(d, 'keytool', `echo "Signer #1:"; echo "	 SHA256: \${KT_AAB:-${FP}}"\n`),
      };
      const run = env => sh('verify-release.sh', ['a.apk', 'a.aab', cert], Object.assign({ CZ_VERSION_CODE: '42', AS_FP: low }, tools, env));
      let r = run({}); eq(r.code, 0, 'pareizs laidiens: ' + r.out); ok(r.out.includes('parakstīts ar mūsu atslēgu') && r.out.includes('AAB parakstīts ar mūsu atslēgu'), r.out);
      r = run({ AS_FP: 'ab'.repeat(32) }); eq(r.code, 1); ok(r.out.includes('parakstīts ar citu atslēgu'), 'cita atslēga');
      r = run({ AS_V2: 'false' }); eq(r.code, 1); ok(r.out.includes('v2 shēmu'), 'tikai v1');
      r = run({ AA_DBG: '1' }); eq(r.code, 1); ok(r.out.includes('testa (debuggable)'), 'debuggable');
      r = run({ AA_VC: '41' }); eq(r.code, 1); ok(r.out.includes('versionCode 41, gaidīts 42'), 'versionCode');
      r = run({ AS_RC: '1' }); eq(r.code, 1); ok(r.out.includes('APK paraksts nav derīgs'), 'nederīgs paraksts');
      r = run({ KT_AAB: '00:'.repeat(31) + '00' }); eq(r.code, 1); ok(r.out.includes('AAB parakstīts ar citu atslēgu'), 'AAB cita atslēga');
      fs19.rmSync(d, { recursive: true, force: true });
    });
    test('B19: release-test.sh — atjaunināšana virs iepriekšējās versijas; cits paraksts / mazāks versionCode / avārija → neizdodas', () => {
      const d = tmp(), st = path19.join(d, 'state');
      const adb = `S="${st}"; inst=$(cat "$S" 2>/dev/null)
case "$1" in
install) r=0; [ "$2" = -r ] && { r=1; shift; }; f="$2"
  case "$f" in *prev*) [ -z "$inst" ] || { echo "Failure [INSTALL_FAILED_ALREADY_EXISTS]"; exit 1; }; echo "prev-$ADB_PREV" > "$S"; echo Success;;
  *) if [ -n "$inst" ]; then [ $r = 1 ] || { echo "Failure [INSTALL_FAILED_ALREADY_EXISTS]"; exit 1; }
       case "$inst" in prev-debug|prev-other) echo "Failure [INSTALL_FAILED_UPDATE_INCOMPATIBLE: signatures do not match]"; exit 1;; prev-newer) echo "Failure [INSTALL_FAILED_VERSION_DOWNGRADE]"; exit 1;; esac
     fi; echo new > "$S"; echo Success;; esac;;
uninstall) : > "$S";;
logcat) [ "$2" = -d ] && [ -n "$ADB_CRASH" ] && echo "E AndroidRuntime: FATAL EXCEPTION: main"; exit 0;;
shell) case "$2 $3" in
  "dumpsys package") [ -n "$inst" ] && { echo "versionCode=42 minSdk=23"; echo "versionName=0.2.0"; [ "$inst" = prev-debug ] && echo "pkgFlags=[ DEBUGGABLE HAS_CODE ]" || echo "pkgFlags=[ HAS_CODE ]"; };;
  "pm list") [ -n "$inst" ] && echo "package:cc.growlab.celazimes";;
  "pidof cc.growlab.celazimes") [ -n "$inst" ] && [ -z "$ADB_CRASH" ] && echo 1234 || exit 1;;
  "pm get-app-links") echo "  Domain verification state:"; echo "    growlab.cc: \${ADB_LINKS:-legacy_failure}";;
  esac;;
esac
exit 0
`;
      stub(d, 'adb', adb);
      fs19.writeFileSync(path19.join(d, 'prev.apk'), 'x'); fs19.writeFileSync(path19.join(d, 'new.apk'), 'x');
      const run = (env, prev) => { fs19.writeFileSync(st, 'debug-test\n'); return sh('release-test.sh', [path19.join(d, 'new.apk'), prev === false ? '' : path19.join(d, 'prev.apk'), path19.join(d, 'out')], Object.assign({ PATH: d + ':' + process.env.PATH, CZ_WAIT: '0', CZ_WAIT_LINKS: '0' }, env)); };
      let r = run({ ADB_PREV: 'same', ADB_LINKS: 'verified' }); eq(r.code, 0, 'tas pats paraksts: ' + r.out);
      ok(r.out.includes('atjauninās virs iepriekšējās') && r.out.includes('App Links verificēts'), r.out);
      r = run({ ADB_PREV: 'other' }); eq(r.code, 1, 'cits paraksts'); ok(r.out.includes('PARAKSTS ATŠĶIRAS'), r.out);
      r = run({ ADB_PREV: 'newer' }); eq(r.code, 1, 'mazāks versionCode'); ok(r.out.includes('versionCode nav lielāks'), r.out);
      r = run({ ADB_PREV: 'debug' }); eq(r.code, 0, 'iepriekšējā — testa versija (pirmais parakstītais laidiens): ' + r.out);
      ok(r.out.includes('bija testa (nav parakstīta)') && r.out.includes('instalēts') && r.out.includes('App Links vēl nav verificēts'), r.out);
      r = run({}, false); eq(r.code, 0, 'bez iepriekšējās versijas'); ok(r.out.includes('atjaunināšanas tests izlaists'), r.out);
      r = run({ ADB_PREV: 'same', ADB_CRASH: '1' }); eq(r.code, 1, 'avārija'); ok(r.out.includes('FATAL EXCEPTION'), r.out);
      fs19.rmSync(d, { recursive: true, force: true });
    });
  }
  test('B19: mobile/README.md — 2 obligāti Secrets, keytool Windows, viena parole, telefona tests ar rezultātiem, Play noteikumi', () => {
    const md = rd19('mobile/README.md');
    for (const s of ['ANDROID_KEYSTORE_BASE64', 'ANDROID_KEYSTORE_PASSWORD', 'nav obligāti', 'Android Studio\\jbr\\bin\\keytool.exe', '-storetype PKCS12', '-validity 10000',
      'Atjaunināšanas tests', '## Rezultāti', '12 testētāji', 'signing-check.sh', 'release-test.sh']) ok(md.includes(s), 'mobile/README.md: ' + s);
    ok(!md.includes('@gmail.com'), 'bez personīga e-pasta');
  });
}

// ---------- B20 (audits 2): valodas — latviešu, angļu, krievu (i18n.js + vārdnīcas), pārējās — pārlūka tulkotājs ----------
{
  const fs20 = require('fs'), path20 = require('path'), vm20 = require('vm');
  const ROOT20 = path20.join(__dirname, '..'), rd20 = f => fs20.readFileSync(path20.join(ROOT20, f), 'utf8');
  const api20 = () => { const w = { CZ_I18N_TEST: true }; vm20.runInNewContext(rd20('i18n.js'), { window: w, globalThis: w }); return w; };
  const dict20 = lang => { const w = {}; vm20.runInNewContext(rd20('i18n-' + lang + '.js'), { window: w }); return w.CZ_I18N[lang]; };
  test('V5: rakstības virziens un daudzskaitlis pēc valodas (Intl.PluralRules)', () => {
    const { czPluralFor, czDirFor } = api20().CZ_I18N_API;
    eq(czDirFor('lv'), 'ltr'); eq(czDirFor('ar'), 'rtl'); eq(czDirFor('he'), 'rtl');
    const F = { zero: 'radaru', one: 'radars', other: 'radari' };
    eq(czPluralFor('lv-LV', 1, F), 'radars'); eq(czPluralFor('lv-LV', 21, F), 'radars'); eq(czPluralFor('lv-LV', 10, F), 'radaru'); eq(czPluralFor('lv-LV', 3, F), 'radari');
    const R = { one: 'радар', few: 'радара', many: 'радаров', other: 'радара' };
    eq(czPluralFor('ru-RU', 2, R), 'радара'); eq(czPluralFor('ru-RU', 5, R), 'радаров'); eq(czPluralFor('ru-RU', 21, R), 'радар');
    eq(czPluralFor('en-GB', 1, { one: 'camera', other: 'cameras' }), 'camera'); eq(czPluralFor('en-GB', 2, { one: 'camera', other: 'cameras' }), 'cameras');
    ok(rd20('i18n.js').includes('d.documentElement.dir = czDirFor(p.lang);'), 'lapai dir pēc valodas');
  });
  test('B20: valodas izvēle — pārlūka valoda, ?lang=, saglabātā izvēle', () => {
    const { czLangGuess, czLangPick } = api20().CZ_I18N_API;
    eq(czLangGuess(['lv-LV']), 'lv'); eq(czLangGuess(['en-US', 'lv']), 'lv', 'latviešu kaut kur sarakstā → latviešu');
    eq(czLangGuess(['ru-RU', 'en']), 'ru'); eq(czLangGuess(['en-GB']), 'en'); eq(czLangGuess(['de-DE', 'ru']), 'en', 'cita valoda → angļu (pārlūks pārtulko)');
    eq(czLangGuess([]), 'lv', 'nezināms → latviešu');
    eq(JSON.stringify(czLangPick('?lang=ru', 'en', ['lv'])), JSON.stringify({ lang: 'ru', chosen: true, fromUrl: true }), '?lang= ir pirmais');
    eq(JSON.stringify(czLangPick('', 'en', ['lv'])), JSON.stringify({ lang: 'en', chosen: true }), 'saglabātā izvēle');
    eq(JSON.stringify(czLangPick('?lang=xx', 'de', ['ru'])), JSON.stringify({ lang: 'ru', chosen: false }), 'nederīgas vērtības ignorē; nav izvēlēts → logs');
  });
  test('29.11.2026: tulkotājs — salikti teksti (stāvvieta galamērķī, „·” saraksti, emocijzīmes, mazais burts) angliski bez latviešu', () => {
    const vmN = require('vm'), rdN = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
    const wN = { CZ_I18N_TEST: true }; vmN.runInNewContext(rdN('i18n.js'), { window: wN, globalThis: wN });
    const { czI18nMake } = wN.CZ_I18N_API;
    const dict20 = lang => { const w = {}; vmN.runInNewContext(rdN('i18n-' + lang + '.js'), { window: w }); return w.CZ_I18N[lang]; };
    const en = czI18nMake(dict20('en')).tr, ru = czI18nMake(dict20('ru')).tr;
    const LV = /[āčēģīķļņšūž]|\b(bez|tuvu|iela|līdz|galamērķa|pārbaudi|luksofors)\b/i;
    const cases = ['Drīkst stāvēt 70 m no galamērķa', 'Iela bez nosaukuma · bez laika ierobežojuma', '70 m līdz galamērķim · bez laika ierobežojuma',
      '60 m līdz galamērķim · iespējams aizliegts — pārbaudi zīmi', '70 m līdz galamērķim · tuvu krustojumam', '🚗 Šobrīd neviens nepalīdz — esi pirmais, kas palīdz!',
      'Pa ceļam: 13 × skolas zona / bērni · 1 × luksofors'];
    for (const c of cases) { const t = en(c); ok(t !== c && !LV.test(t), 'EN: „' + c + '” → „' + t + '”'); }
    for (const c of cases) ok(ru(c) !== c && !/[āčēģīķļņšūž]/.test(ru(c)), 'RU: „' + c + '” → „' + ru(c) + '”');
    eq(en('Origo'), 'Origo', 'nezināmais (nosaukums) paliek');
    eq(en('Satekles iela · Origo'), 'Satekles iela · Origo', '„·” bez nevienas zināmas daļas — nemaina');
    const P = require('../places.js');
    const saved = global.czLang; global.czLang = () => 'en';
    ok(/Sweden/.test(P.photonSearchItem({ properties: { name: 'Origo', city: 'Järfälla', countrycode: 'SE' }, geometry: { coordinates: [17, 59] } }).sub), 'valsts angliski (Sweden)');
    global.czLang = () => 'lv';
    ok(/Zviedrija/.test(P.photonSearchItem({ properties: { name: 'Origo', city: 'Järfälla', countrycode: 'SE' }, geometry: { coordinates: [17, 59] } }).sub), 'latviski — Zviedrija');
    global.czLang = saved;
  });
  test('B20: tulkotājs — precīzi, ar mainīgajiem, atstarpes saglabātas, nezināmais paliek', () => {
    const { czI18nMake, legalHref } = api20().CZ_I18N_API;
    const t = czI18nMake({ 'Atcelt': 'Cancel', 'Kaķis': 'Cat', 'Tēls „{*}” izvēlēts.': 'Avatar “{*}” chosen.', 'Atmaksāts {*}': 'Refunded {*}',
      '{*} no {*}': '{*} of {*}', 'Aplī {*}. izbrauktuvē {*}': 'At exit {2} after {1}', '{*} {*}': 'X', 'Bultas krāsa: {*}': 'Arrow colour: {*}' }).tr;
    eq(t('Atcelt'), 'Cancel'); eq(t('  Atcelt \n'), '  Cancel \n', 'atstarpes ap tekstu paliek');
    eq(t('Tēls „Kaķis” izvēlēts.'), 'Avatar “Cat” chosen.', 'mainīgais tulkots, ja tas pats ir vārdnīcā');
    eq(t('Atmaksāts 5,00 €'), 'Refunded 5,00 €'); eq(t('3 no 5'), '3 of 5');
    eq(t('Aplī 2. izbrauktuvē X'), 'At exit X after 2', '{1}, {2} — cita secība');
    eq(t('Bultas krāsa: Kaķis'), 'Arrow colour: Cat');
    eq(t('Ilze'), 'Ilze', 'nav vārdnīcā — nemainās'); eq(t('54'), '54', 'cipari nemainās'); eq(t(''), '');
    eq(t('a b'), 'a b', '„{*} {*}” (bez teksta) netiek lietots');
    eq(legalHref('privacy.html', 'en'), 'privacy-en.html'); eq(legalHref('./terms.html#x', 'ru'), './terms-ru.html#x'); eq(legalHref('privacy.html', 'lv'), 'privacy.html');
    eq(legalHref('https://x/privacy.html', 'en'), 'https://x/privacy.html', 'svešas adreses netiek mainītas');
  });
  test('Z6: tulkotājs — „a — b”, „a, b” pa daļām; „— …” daļa; blakus „ · ” daļas, kas kopā ir vārdnīcā', () => {
    const { czI18nMake } = api20().CZ_I18N_API;
    const t = czI18nMake({ 'Pārliecība: zema': 'Confidence: low', 'Mašīnas virziens nav zināms': 'Car direction unknown', 'OpenStreetMap dati nav ielādēti': 'OpenStreetMap data not loaded',
      '— tagad ir spēkā': '— in force now', 'Stāvēt aizliegts': 'No parking', 'nepāra datumos': 'on odd dates', 'izņemot {*}': 'except {*}', 'invalīdiem': 'disabled drivers',
      'Iedzīvotājiem': 'Residents', 'tavs foto · AI nolasīja': 'your photo · read by AI', 'tavs foto': 'your photo' }).tr;
    eq(t('Pārliecība: zema — mašīnas virziens nav zināms, OpenStreetMap dati nav ielādēti'), 'Confidence: low — car direction unknown, OpenStreetMap data not loaded');
    eq(t('Stāvēt aizliegts · nepāra datumos — tagad ir spēkā'), 'No parking · on odd dates — in force now');
    eq(t('izņemot invalīdiem, iedzīvotājiem'), 'except disabled drivers, residents');
    eq(t('„7.00-18.00” · tavs foto · AI nolasīja'), '„7.00-18.00” · your photo · read by AI', 'blakus daļas kopā');
    eq(t('Ilze, Jānis — Rīga'), 'Ilze, Jānis — Rīga', 'nezināmais paliek');
  });
  test('Z6: „Vai drīkstu šeit stāvēt?” angliski un krieviski — 11 situācijas, neviena latviešu vārda (izņemot zīmju uzrakstus pēdiņās)', () => {
    global.tzlookup = require('../vendor/tz-lookup-11.8.0.js');
    const P = require('../parking.js'), T = require('../times.js');
    const base = { roadKnown: true, dirKnown: true, mly: true, osmOk: true, acc: 6, country: 'LV', zone: 'Europe/Riga' };
    const at = new Date('2026-12-07T10:00:00+02:00');
    const odd = T.parseCondition('odd'), work = T.parseCondition('Mo-Fr 07:00-19:00'), night = T.parseCondition('Mo-Fr 20:00-23:00');
    const S = [
      { signs: [{ kind: 'no-stopping', at: -5, sure: true }] },
      { signs: [{ kind: 'no-parking', at: -12, sure: true }], dirKnown: false, osmOk: false, mly: false, acc: 40 },
      { signs: [{ kind: 'no-parking', at: -20, cond: work, sure: true }] },
      { signs: [{ kind: 'no-parking', at: -20, cond: night, sure: true }] },
      { signs: [{ kind: 'no-parking', at: -20, sure: false }] },
      { signs: [{ kind: 'no-parking', at: -20, cond: night, sure: false }] },
      { signs: [{ kind: 'no-parking', at: -20, cond: odd, sure: true }] },
      { signs: [{ kind: 'no-parking', at: -20, sure: true, tow: true }, { kind: 'parking', at: -8, sure: true }] },
      { signs: [{ kind: 'parking', at: -8, sure: true, cond: work }] },
      { signs: [], country: 'SE', zone: 'Europe/Stockholm' },
      { roadKnown: false, signs: [] },
    ];
    const v0 = P.parkVerdict(Object.assign({}, base, S[0]), at), v2 = P.parkVerdict(Object.assign({}, base, S[2]), at);
    ok(v0.state === 'no' && v0.stop === true && v2.state === 'no' && v2.stop === false, 'parkVerdict: stop — apstāties aizliegts (bez teksta salīdzināšanas)');
    const LV = [...'āčēģīķļņšūž'];
    for (const L of ['en', 'ru']) {
      const tr = api20().CZ_I18N_API.czI18nMake(dict20(L)).tr;
      S.forEach((s, i) => {
        const v = P.parkVerdict(Object.assign({}, base, s), at);
        const texts = [v.headline, v.sub, v.confidenceText, ...v.reasons.flatMap(r => [r.text, [r.detail, r.src].filter(Boolean).join(' · ')])].filter(Boolean);
        for (const x of texts) {
          const o = tr(x), c = o.replace(/„[^”]*”|“[^”]*”|«[^»]*»/g, '').split('Ceļa Zīmes').join('').toLowerCase();
          ok(!LV.some(ch => c.includes(ch)), L + ' #' + i + ': ' + x + ' → ' + o);
        }
      });
    }
  });
  test('B20: vārdnīcas pilnas — katram lietotnes tekstam angļu un krievu tulkojums (vai i18n-skip.json)', async () => {
    const ex = await import(require('url').pathToFileURL(path20.join(ROOT20, 'tools', 'i18n-extract.mjs')).href);
    const all = ex.czI18nExtract(ROOT20);
    const en = dict20('en'), ru = dict20('ru');
    const miss = all.filter(s => !(s in en) || !(s in ru));
    ok(all.length > 1200, 'teksti atrasti: ' + all.length);
    ok(!miss.length, 'bez tulkojuma (node tools/i18n-extract.mjs --missing): ' + miss.slice(0, 5).join(' | '));
    const extra = Object.keys(en).filter(k => !all.includes(k));
    ok(!extra.length, 'vārdnīcā lieki (kodā vairs nav): ' + extra.slice(0, 5).join(' | '));
    eq(Object.keys(en).join('\n'), Object.keys(ru).join('\n'), 'abām valodām tie paši teksti');
    const cnt = (x, re) => (x.match(re) || []).length;
    for (const [lang, d] of [['en', en], ['ru', ru]]) for (const [k, v] of Object.entries(d)) {
      ok(typeof v === 'string' && v.trim(), lang + ': tukšs tulkojums ' + k);
      const n = cnt(k, /\{\*\}/g), m = cnt(v, /\{\*\}/g) + cnt(v, /\{\d\}/g);
      ok(n === m, lang + ': mainīgo skaits ' + k + ' → ' + v);
      const rest = v.split('Ceļa Zīmes').join('').split('Škoda').join('').toLowerCase();
      ok(![...'āčēģīķļņšūž'].some(c => rest.includes(c)), lang + ': latviešu burti tulkojumā: ' + v);
    }
    // Izlaistie (i18n-skip.json) — tikai tie, kas kodā joprojām ir (citādi saraksts aug bez jēgas)
    const skip = JSON.parse(rd20('i18n-skip.json'));
    const raw = new Set(ex.czI18nExtract(ROOT20, { skip: false }));
    const stale = skip.filter(x => !raw.has(x));
    ok(!stale.length, 'i18n-skip.json — kodā vairs nav: ' + stale.slice(0, 5).join(' | '));
    ok(new Set(skip).size === skip.length && skip.length < 300, 'i18n-skip.json bez dublikātiem');
  });
  test('B20: teksta izvilkšana — komentāri un regulārās izteiksmes izlaistas, ${…} un + → {*}, HTML pa gabaliem', async () => {
    const { czI18nJsStrings, czI18nHtmlParts, czI18nLooksLv } = await import(require('url').pathToFileURL(path20.join(ROOT20, 'tools', 'i18n-extract.mjs')).href);
    const s = czI18nJsStrings("// 'Komentārs'\nconst a = /'nav'/g; /* 'Arī ne' */ el.textContent = `Atmaksāts ${eur(x, 'Iekšā')}`; b = 'Bultas krāsa: ' + c; d = x / 2 + 'Ātri';");
    ok(!s.includes('Komentārs') && !s.includes('nav') && !s.includes('Arī ne'), 'komentāri un regex: ' + JSON.stringify(s));
    ok(s.includes('Atmaksāts {*}') && s.includes('Iekšā'), '${…} un virknes tajā: ' + JSON.stringify(s));
    ok(s.includes('Bultas krāsa: {*}') && s.includes('{*}Ātri'), "'…' + x: " + JSON.stringify(s));
    const h = czI18nHtmlParts('<b>Labi</b> braucieni <button title="Aizvērt &amp; iet">x</button>');
    ok(h.map(x => x.trim()).filter(Boolean).join('|') === 'Aizvērt & iet|Labi|braucieni|x', 'HTML: ' + JSON.stringify(h));
    ok(czI18nLooksLv('Atcelt') && czI18nLooksLv('Es braucu') && czI18nLooksLv('braucieni āā') && !czI18nLooksLv('btn-primary') && !czI18nLooksLv('ridesInit') && !czI18nLooksLv('https://growlab.cc'), 'kas ir teksts');
  });
  test('B20: index.html — vārdnīcas pirms i18n.js (nav defer), valodas izvēle iestatījumos; lietotāju teksts netiek tulkots', () => {
    const h = rd20('index.html');
    const i = h.indexOf('<script src="i18n.js?v='), e = h.indexOf('data-lang="en" src="i18n-en.js?v='), r = h.indexOf('data-lang="ru" src="i18n-ru.js?v=');
    ok(i > 0 && e > 0 && r > 0 && e < i && r < i && i < h.indexOf('</head>'), 'i18n.js <head> pēc vārdnīcu norādēm');
    ok(h.includes('<script type="text/x-cz-i18n" data-lang="en"') && h.includes('<script type="text/x-cz-i18n" data-lang="ru"'), 'vārdnīcas netiek izpildītas (tikai i18n.js tās ielādē)');
    ok(h.indexOf('i18n.js') < h.indexOf('<script defer'), 'pirms lietotnes skriptiem');
    const sel = h.slice(h.indexOf('<select id="langSelect"'), h.indexOf('</select>', h.indexOf('<select id="langSelect"')));
    ok(sel.includes('data-noi18n') && ['lv', 'en', 'ru'].every(l => sel.includes('<option value="' + l + '"')), 'iestatījumos 3 valodas (nosaukumi netiek tulkoti)');
    const css = rd20('style-gl.css');
    const z = sel2 => { const i = css.indexOf(sel2 + ' {'); return i < 0 ? -1 : +((css.slice(i, css.indexOf('}', i)).split('z-index:')[1] || '').split(';')[0]); };
    ok(z('.lang-gate') > z('.consent-gate') && z('.consent-gate') > 0, 'valodas logs virs piekrišanas loga');
  });
  test('B20: privātuma politika un noteikumi — angliski un krieviski, tā pati versija, noteicošā — latviešu', () => {
    for (const base of ['privacy', 'terms']) {
      const lv = rd20(base + '.html');
      const ver = (lv.match(/<p class="ver">Versija ([^ ·<]+)/) || [])[1];
      ok(ver, base + ': versija');
      ok(lv.includes('href="' + base + '-en.html"') && lv.includes('href="' + base + '-ru.html"'), base + '.html: saites uz tulkojumiem');
      for (const [l, word] of [['en', 'Version'], ['ru', 'Версия']]) {
        const t = rd20(base + '-' + l + '.html');
        ok(t.includes('<html lang="' + l + '">'), base + '-' + l + ': lang');
        eq((t.match(new RegExp('<p class="ver">' + word + ' ([^ ·<]+)')) || [])[1], ver, base + '-' + l + ': tā pati versija kā latviešu (mainot latviešu tekstu — jāatjauno tulkojums)');
        ok(t.includes('class="tr-note"') && t.includes('href="' + base + '.html"'), base + '-' + l + ': piezīme — noteicošā ir latviešu versija');
        ok(t.includes('http-equiv="Content-Security-Policy"') && t.includes('src="guard.js?v='), base + '-' + l + ': CSP un guard.js');
        ok(t.split('<h2>').length === lv.split('<h2>').length, base + '-' + l + ': tikpat sadaļu kā latviešu');
        ok(t.includes('support.travel24@gmail.com') && !t.includes('ricardsliepa'), base + '-' + l + ': kontakts');
      }
    }
  });
}

// ---------- B22 (audits 2): ride-pay pieņem pārlūka pieprasījumus tikai no lietotnes adresēm (nevis „*”) ----------
{
  const fs22 = require('fs'), path22 = require('path');
  const RP22 = path22.join(__dirname, '..', 'supabase', 'functions', 'ride-pay', 'index.ts');
  // Visa ride-pay programma Node vidē (tipi izmesti), ar viltotu Deno un fetch — tā pati, kas tiek izvietota
  function loadRidePay(st) {
    const strip = require('module').stripTypeScriptTypes;
    if (typeof strip !== 'function') throw new Error('vajag Node 22.13+ (module.stripTypeScriptTypes)');
    const pay = strip(fs22.readFileSync(path22.join(path22.dirname(RP22), 'pay-regions.ts'), 'utf8'), { mode: 'transform' }).replace('export const', 'const');
    const src = strip(fs22.readFileSync(RP22, 'utf8'), { mode: 'transform' })   // Fail(…, public status) — vajag „transform”
      .replace(/^import \{ PAY_REGIONS \} from '\.\/pay-regions\.ts';$/m, pay);   // K6: tas pats fails, kas tiek izvietots
    const env = { STRIPE_SECRET_KEY: 'sk_test_x', SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'sb_secret_x' };
    let handler = null;
    const Deno = { env: { get: k => env[k] }, serve: h => { handler = h; } };
    st.calls = [];
    const fetch = async (url, init = {}) => {
      const u = String(url); st.calls.push(u);
      const auth = (init.headers && (init.headers.Authorization || init.headers.authorization)) || '';
      if (u === 'https://db.test/auth/v1/user') return new Response(auth === 'Bearer ok' ? '{"id":"u1"}' : '{}', { status: auth === 'Bearer ok' ? 200 : 401 });
      return new Response('{"error":"neparedzēts"}', { status: 500 });
    };
    new Function('Deno', 'fetch', src)(Deno, fetch);
    return async (method, origin, auth, body) => {
      const h = {}; if (origin !== null) h.origin = origin; if (auth) h.authorization = auth;
      if (body) h['content-type'] = 'application/json';
      const res = await handler(new Request('https://fn.test/', { method, headers: h, body: body ? JSON.stringify(body) : undefined }));
      return { status: res.status, acao: res.headers.get('access-control-allow-origin'), vary: res.headers.get('vary'), body: await res.text() };
    };
  }
  test('B22: lietotnes adreses — priekšpārbaude 204 un atbilde ar to pašu Allow-Origin', async () => {
    for (const o of ['https://growlab.cc', 'https://www.growlab.cc', 'https://ricardsl7.github.io', 'https://localhost', 'capacitor://localhost', 'http://localhost:8080', 'http://127.0.0.1:5500']) {
      const st = {}; const call = loadRidePay(st);
      const pre = await call('OPTIONS', o);
      eq(pre.status, 204, o + ' priekšpārbaude'); eq(pre.acao, o, o + ' Allow-Origin'); eq(pre.vary, 'Origin', 'Vary: Origin (kešs pa adresēm)');
      const r = await call('POST', o, 'Bearer ok', { action: 'config' });
      eq(r.status, 200, o + ' config: ' + r.body); eq(r.acao, o, o + ' atbildes Allow-Origin');
      ok(JSON.parse(r.body).test === true, 'atbilde no funkcijas');
      const e = await call('POST', o, 'Bearer nav', { action: 'config' });
      eq(e.status, 401, 'bez pieteikšanās — 401'); eq(e.acao, o, 'arī kļūdas atbildei ir Allow-Origin (lietotne redz kļūdas tekstu)');
    }
  });
  test('B22: sveša vietne — 403, nekas netiek lasīts, Allow-Origin nav tās adrese', async () => {
    for (const o of ['https://evil.example', 'https://growlab.cc.evil.example', 'http://growlab.cc', 'https://growlab.cc:8443', 'null', 'https://localhost.evil.example', 'http://localhost.evil.example', 'capacitor://evil']) {
      const st = {}; const call = loadRidePay(st);
      const pre = await call('OPTIONS', o);
      eq(pre.status, 403, o + ' priekšpārbaude'); ok(pre.acao !== o && pre.acao !== '*', o + ' Allow-Origin: ' + pre.acao);
      const r = await call('POST', o, 'Bearer ok', { action: 'config' });
      eq(r.status, 403, o + ' pieprasījums'); ok(r.acao !== o && r.acao !== '*', o + ' Allow-Origin');
      eq(st.calls.length, 0, o + ': ne pieteikšanās, ne Stripe, ne datubāze');
    }
  });
  test('B22: bez Origin (serveris, curl) — kā līdz šim, sargā pieteikšanās; nekur funkcijās nav „*”', async () => {
    const st = {}; const call = loadRidePay(st);
    eq((await call('POST', null, 'Bearer ok', { action: 'config' })).status, 200, 'ar pieteikšanos');
    eq((await call('POST', null, '', { action: 'config' })).status, 401, 'bez pieteikšanās');
    eq((await call('GET', 'https://growlab.cc')).status, 405, 'tikai POST');
    const dir = path22.join(__dirname, '..', 'supabase', 'functions');
    for (const d of fs22.readdirSync(dir)) {
      const f = path22.join(dir, d, 'index.ts'); if (!fs22.existsSync(f)) continue;
      const t = fs22.readFileSync(f, 'utf8');
      ok(!t.includes("'Access-Control-Allow-Origin': '*'"), d + ': nav Allow-Origin *');
    }
  });
}

// ---------- Piekrišanas modelis (05.12.2026, aizstāj B23 14 dienu noteikumu): logs tikai consent: true, citādi josla ----------
{
  const fs23 = require('fs'), path23 = require('path');
  const R23 = path23.join(__dirname, '..'), rd23 = f => fs23.readFileSync(path23.join(R23, f), 'utf8');
  const A23 = require(path23.join(R23, 'auth.js'));
  // Izmaiņu ieraksti no lapas sadaļas id="izmainas": <p>VERSIJA[ (piezīme)]: teksts</p>
  // piezīme „precizējums …” — versiju nemaina; „paziņojums …” — jauna versija bez jaunas piekrišanas (josla); bez piezīmes — logs
  const changes23 = html => {
    const sec = html.slice(html.indexOf('id="izmainas"'), html.indexOf('</main>'));
    const out = [];
    for (const part of sec.split('<p>').slice(1)) {
      const head = part.slice(0, part.indexOf(':'));
      if (!head.startsWith('20')) continue;                      // ievada teksts
      const v = head.split(' ')[0], note = head.slice(v.length).trim();
      out.push({ v, date: v.slice(0, 10), clar: note.includes('precizējums'), notice: note.includes('paziņojums'), note });
    }
    return out;
  };
  const DOCS23 = { privacy: 'privacy.html', terms: 'terms.html' };
  const CONST23 = { privacy: A23.CZ_PRIVACY_VERSION, terms: A23.CZ_TERMS_VERSION };
  const mem = init => { const m = new Map(Object.entries(init || {})); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) }; };
  const st = (terms, privacy) => mem({ 'cz.consent': JSON.stringify({ terms, privacy, at: 'x' }) });
  test('Piekrišana: izmaiņu saraksti — CZ_POLICY_CHANGES = lapu ieraksti; consent: false ↔ „paziņojums”; jaunākā = versija', () => {
    const fromPages = [];
    for (const [doc, f] of Object.entries(DOCS23)) {
      const html = rd23(f), list = changes23(html);
      ok(list.length >= 2, f + ': izmaiņu saraksts (id="izmainas")');
      for (const c of list) {
        ok(/^\d{4}-\d{2}-\d{2}[a-z]?$/.test(c.v), f + ': versija ' + c.v);
        if (c.note) ok((c.clar || c.notice) && c.note.includes('bez jaunas piekrišanas'), f + ': piezīme — ' + c.note);
      }
      const versioned = list.filter(c => !c.clar);
      eq(versioned.map(c => c.v).sort().pop(), CONST23[doc], f + ': jaunākā versija = auth.js');
      eq((html.match(/<p class="ver">Versija ([^ ·<]+)/) || [])[1], CONST23[doc], f + ': lapas versija = auth.js');
      for (const c of versioned) fromPages.push(doc + ' ' + c.v + ' ' + (c.notice ? 'josla' : 'logs'));
    }
    eq(A23.CZ_POLICY_CHANGES.map(c => c.doc + ' ' + c.v + ' ' + (c.consent ? 'logs' : 'josla')).sort().join(' | '), fromPages.sort().join(' | '), 'auth.js CZ_POLICY_CHANGES = lapu ieraksti (ar to pašu veidu)');
    ok(A23.CZ_POLICY_CHANGES.every(c => c.text && c.text.length <= 140 && typeof c.consent === 'boolean'), 'īsi teksti; katrai izmaiņai consent: true / false');
    const vs = A23.CZ_POLICY_CHANGES.map(c => c.v);
    eq(vs.join(), vs.slice().sort().reverse().join(), 'jaunākā augšā');
    ok(!rd23('privacy.html').includes('14 dienās') || rd23('privacy.html').indexOf('14 dienās') > rd23('privacy.html').indexOf('<p>2026-11-28'), 'privacy.html: 14 dienu noteikums tikai vēsturē');
    for (const f of ['privacy.html', 'terms.html', 'privacy-en.html', 'terms-en.html', 'privacy-ru.html', 'terms-ru.html']) {
      const h = rd23(f), intro = h.slice(h.indexOf('id="izmainas"'), h.indexOf('<p>2026-'));
      ok(!intro.includes('14'), f + ': „Izmaiņas” ievadā vairs nav 14 dienu noteikuma');
    }
  });
  test('Piekrišana: logs tikai jaunam lietotājam vai pēc consent: true izmaiņas; consent: false → josla, karte strādā', () => {
    eq(A23.czConsentNeed('terms'), '2026-12-17'); eq(A23.czConsentNeed('privacy'), '2026-11-29');
    ok(!A23.czConsentOk(mem({})), 'jauns lietotājs — logs');
    ok(!A23.czConsentOk(st('2026-11-29', '2026-11-29')), 'piekrita 2026-11-29 — logs (noteikumi 2026-12-17: būtiska izmaiņa, vajag piekrišanu)');
    ok(A23.czConsentOk(st('2026-12-17', '2026-11-29')), 'piekrita noteikumiem 2026-12-17 — loga nav (politika 2026-12-17 ir paziņojums)');
    ok(!A23.czConsentOk(st('2026-11-08b', '2026-11-10c')), 'vecāka par piekrišanu prasošo — logs');
    ok(!A23.czConsentOk(st('2099-01-01', '2099-01-01')) && !A23.czConsentOk(st('x', 'y')), 'svešas / nākotnes vērtības — logs');
    const s1 = st('2026-12-17', '2026-11-29');
    eq(A23.czPolicyNoticeItems(s1).map(c => c.doc + ' ' + c.v).join(), 'privacy 2026-12-26,privacy 2026-12-25,privacy 2026-12-24,terms 2026-12-23,privacy 2026-12-23,terms 2026-12-22,terms 2026-12-18,privacy 2026-12-17', 'josla — tikai paziņojumi kopš piekrišanas (2026-12-26 — darba laiks ārzemju galamērķim, 2026-12-25 — piekrišanas plūsma, 2026-12-24 — lietotāju vietas, 2026-12-23 — šofera konta dzēšana, 2026-12-22 — atmaksa, 2026-12-18 — „Braucieni”, paziņojumi)');
    A23.czPolicySeenSave(s1);
    eq(A23.czPolicyNoticeItems(s1).length, 0, 'pēc „Sapratu” / × — josla vairs nerādās');
    eq(A23.czPolicyNoticeItems(st(A23.CZ_TERMS_VERSION, A23.CZ_PRIVACY_VERSION)).length, 0, 'piekrita jaunākajai — joslas nav');
    eq(A23.czPolicyNoticeItems(st('2026-11-08b', '2026-11-10c')).length, 0, 'kamēr vajag logu — joslas nav (logs parāda visu)');
    const since = A23.czPolicyChangesSince;
    eq(since({ terms: '2026-11-08', privacy: '2026-11-10' }).map(c => c.doc + ' ' + c.v).join(), 'privacy 2026-12-26,privacy 2026-12-25,privacy 2026-12-24,terms 2026-12-23,privacy 2026-12-23,terms 2026-12-22,terms 2026-12-18,terms 2026-12-17,privacy 2026-12-17,terms 2026-11-29,privacy 2026-11-29,privacy 2026-11-10c,privacy 2026-11-10b,terms 2026-11-08b', 'logā — viss kopš 08 / 10');
    eq(since(null).length, 0, 'jauns lietotājs — saraksta nav');
    eq(since({}).length + since({ terms: 'x', privacy: 'y' }).length + since('2026-11-08').length, 0, 'bojāts ieraksts — kā jauns');
    ok(A23.czConsentPrevValid({ terms: '2026-11-08b', privacy: '2026-11-10c' }) && !A23.czConsentPrevValid(null), 'czConsentPrevValid');
    const au = rd23('auth.js');
    ok(au.includes("CZ_PREVIEW === true) ? 'cz.preview.consent' : 'cz.consent'") && au.includes("CZ_PREVIEW === true) ? 'cz.preview.policy.seen' : 'cz.policy.seen'"), 'preview glabā savu piekrišanu un redzēto');
    ok(au.includes("await this.syncConsent('terms', c.terms);") && au.includes("await this.syncConsent('privacy', c.privacy);"), 'serverim — tā versija, kurai piekrita (josla nav piekrišana)');
    const h = rd23('index.html');
    ok(h.includes('<div id="policyNotice" class="policy-notice" role="status" hidden>') && h.includes('<ul id="policyNoticeList"></ul>') && h.includes('data-act="close" aria-label="Aizvērt"'), 'josla nebloķējoša (role=status), ar „Kas mainījies” un aizvēršanu');
    ok(h.includes('<ul id="consentChanges" class="consent-changes"') && h.indexOf('id="consentUpdated"') < h.indexOf('id="consentChanges"'), 'logā — saraksts zem paziņojuma');
  });
  test('Piekrišana: tulkotajās lapās — tie paši izmaiņu ieraksti (versijas)', () => {
    for (const base of ['privacy', 'terms']) {
      const lv = changes23(rd23(base + '.html')).map(c => c.v).join();
      for (const l of ['en', 'ru']) eq(changes23(rd23(base + '-' + l + '.html')).map(c => c.v).join(), lv, base + '-' + l + ': izmaiņu ieraksti');
    }
  });
  test('Piekrišana (05.12.2026): brīvprātīgās funkcijas — kopā ar darbību, bez „Ne tagad”, atsaukšana iestatījumos „Privātums”', () => {
    const C = require(path23.join(R23, 'consents.js'));
    const m = mem({});
    eq(C.czFeatureConsent('sign_check', m), null, 'vēl nav jautāts');
    ok(C.czFeatureNeedsConsent('sign_check', '1', m), 'pirmajā izmantošanā — vajag');
    C.czFeatureConsentSave('sign_check', true, { version: '2026-12-05', via: 'action' }, m);
    ok(C.czFeatureConsent('sign_check', m) === true && !C.czFeatureNeedsConsent('sign_check', '2026-12-05', m), 'piekrita — vairs neprasa');
    ok(C.czFeatureNeedsConsent('sign_check', '2027-01-01', m), 'jauns teksts (versija) — prasa no jauna, kad izmanto');
    C.czFeatureConsentSave('sign_check', false, {}, m);
    ok(C.czFeatureConsent('sign_check', m) === false && C.czFeatureNeedsConsent('sign_check', '1', m), 'atsauca — funkcija apstājas; nākamreiz izmantojot atkal „Piekrītu un …”');
    const js = rd23('consents.js'), h = rd23('index.html');
    ok(!js.includes('Ne tagad') && !js.includes('laterDays') && !js.includes('until'), 'nav „Ne tagad” un 30 dienu atkārtojuma');
    ok(js.includes("yes.textContent = action;") && js.includes("no.textContent = 'Atcelt';") && js.includes("czFeatureConsentSave(id, true, { version, via: 'action' });\n    close();\n    czPrivacyRender();\n    if (typeof run === 'function') run();"), 'viena poga „Piekrītu un <darbība>” — saglabā un uzreiz izpilda');
    ok(js.includes("no.addEventListener('click', dismiss);") && js.includes('Atsaukt vari iestatījumos „Privātums”.') && js.includes("a.href = 'privacy.html'"), '„Atcelt” neko nesaglabā; norāde par atsaukšanu un politika pie pogas');
    ok(js.includes("if (!czFeatureNeedsConsent(id, version)) { if (typeof run === 'function') run(); return null; }"), 'jau piekrita — bez kartītes');
    ok(js.includes("czFeatureSwitch('speed_share',") && js.includes("czFeatureSwitch('show_on_map',"), 'jau esošās brīvprātīgās funkcijas — iestatījumos „Privātums” un pirmajā ekrānā');
    ok(js.includes('if (a && a.hasSession && a.hasSession() && a.syncConsent) a.syncConsent(id, rec.version'), 'serverim tikai ar esošu kontu (kontu piekrišanas dēļ neveido)');
    ok(h.includes('data-set-page="privacy"') && h.includes('<div class="set-page" data-page="privacy" data-title="Privātums" hidden>') && h.includes('<div id="featConsents"></div>'), 'iestatījumos sadaļa „Privātums”');
    ok(h.includes('<ul id="policyChanges" class="pc-list"></ul>') && h.includes('href="terms.html" target="_blank" rel="noopener">') && js.includes('CZ_POLICY_CHANGES.slice(0, 8)'), '„Privātums”: „Kas mainījies”, politika un noteikumi vienuviet');
    ok(h.indexOf('src="consents.js?v=') > h.indexOf('src="auth.js?v='), 'consents.js pēc auth.js');
  });
  test('17.12.2026: B3 — brīvprātīga ar gate: false — pirmajā ekrānā nav (mazie ekrāni), „Privātums” un „Piekrītu un …” — ir; „Atcelt” → cancel()', () => {
    const file = path23.join(R23, 'consents.js');
    delete require.cache[require.resolve(file)];
    const C = require(file);
    const mk = tag => ({ tag, children: [], dataset: {}, hidden: false, set textContent(v) { this.children = []; },
      append(...c) { this.children.push(...c); }, appendChild(c) { this.children.push(c); }, addEventListener() {}, setAttribute() {}, querySelectorAll: () => [] });
    const els = { gateFeatures: mk('div'), gateOptional: mk('div') };
    const prev = global.document;
    global.document = { getElementById: id => els[id] || null, createElement: mk };
    try {
      C.CZ_FEATURES.push({ id: 'g_on', name: 'A', desc: 'a', get: () => false, set: () => {} }, { id: 'sign_check', gate: false, name: 'B3', desc: 'b', get: () => false, set: () => {} });
      C.czGateFeaturesRender();
      eq(els.gateFeatures.children.length, 1, 'pirmajā ekrānā — tikai funkcijas bez gate: false');
      ok(!els.gateOptional.hidden, '„Pēc izvēles” redzams, ja ir kaut viena');
      C.CZ_FEATURES.splice(0, 1);
      C.czGateFeaturesRender();
      ok(els.gateFeatures.children.length === 0 && els.gateOptional.hidden, 'tikai gate: false funkcijas — „Pēc izvēles” bloks paslēpts');
    } finally { global.document = prev; delete require.cache[require.resolve(file)]; }
    const js = rd23('consents.js');
    ok(js.includes("function czFeatureUse({ id, version = '1', title, text, action, run, cancel, host }) {") && js.includes("no.addEventListener('click', dismiss);")
      && js.includes("if (ev.target === wrap) dismiss();") && js.includes("const dismiss = () => { close(); if (typeof cancel === 'function') cancel(); };"), '„Atcelt” / ārpus kartītes — nekas netiek saglabāts, izsauc cancel()');
    ok(/yes\.addEventListener\('click', \(\) => \{\n    czFeatureConsentSave\(id, true/.test(js) && !js.includes("dismiss = () => { czFeatureConsentSave"), 'saglabā tikai „Piekrītu un …”');
  });
  // 25.12.2026 (īpašnieks): viens ekrāns ar slēdžiem → divas lapas. Tās pašas prasības: valoda, īss teksts, nekas nav ieslēgts pirms
  // izvēles, funkcijas ieslēdz tikai pēc piekrišanas noteikumiem; plus „Nē, paldies” tikpat redzams, „Pielāgot”, „Gatavs”.
  test('26.12.2026: spidometrs kā Waze — stāvot bez navigācijas paslēpts; parādās navigācijā vai braucot ≥ 10 km/h; pazūd pēc 30 s stāvēšanas; bez mirgošanas', () => {
  const appOsm = fs.readFileSync(path.join(__dirname, '..', 'app-osm-gl.js'), 'utf8'), osm = fs.readFileSync(path.join(__dirname, '..', 'speedo-auto.js'), 'utf8'), css = fs.readFileSync(path.join(__dirname, '..', 'style-gl.css'), 'utf8');
  const i = osm.indexOf('const CZ_SPEEDO_AUTO'), j = osm.indexOf('let czSpeedoSt');
  ok(i > 0 && j > i, 'czSpeedoDecide atrasts');
  const c2 = vm.createContext({ Object, isNaN, Math });
  vm.runInContext(osm.slice(i, j) + '\n;globalThis.D = czSpeedoDecide; globalThis.C = CZ_SPEEDO_AUTO; globalThis.MV = czSpeedoMoved;', c2);
  const D = c2.D, C = c2.C, MV = c2.MV;
  // Rezerve bez ātruma: > 50 m pēdējās 10 s = brauc (1° platuma ≈ 111 km → 50 m ≈ 0,00045°)
  const trk = (dLat, dt, n) => Array.from({ length: n }, (_, k) => ({ lat: 56.95 + dLat * k, lng: 24.1, t: k * dt }));
  ok(MV(trk(0.0001, 1000, 6), 5000), '6 s, ~55 m — brauc');
  ok(!MV(trk(0.00004, 1000, 11), 10000), '10 s, ~44 m (iet kājām / GPS klīst) — nebrauc');
  ok(!MV(trk(0.0001, 1000, 6), 20000), 'punkti vecāki par 10 s — neskaita');
  ok(!MV([{ lat: 56.95, lng: 24.1, t: 0 }], 0) && !MV([], 0), 'viens punkts / nekā — nebrauc');
  ok(osm.includes('czSpeedoMoved(czSpeedoTrack, now)) kmh = CZ_SPEEDO_AUTO.onKmh;') && C.moveM === 50 && C.moveMs === 10000, 'lapā: ātruma nav, bet pārvietojas → kā 10 km/h');
  ok(C.onKmh === 10 && C.offMs === 30000 && C.offKmh < C.onKmh, 'robežas: 10 km/h, 30 s, histerēze');
  const run = (fixes, st = null) => { for (const f of fixes) st = D(st, f); return st; };
  ok(!run([{ nav: false, kmh: 0, now: 0 }]).shown, 'stāvot bez navigācijas — paslēpts');
  ok(!run([{ nav: false, kmh: null, now: 0 }, { nav: false, kmh: null, now: 60000 }]).shown, 'ātrums nav zināms — paslēpts');
  ok(!run([{ nav: false, kmh: 12, now: 0 }]).shown, 'viens GPS punkts ≥ 10 — vēl ne (troksnis)');
  ok(run([{ nav: false, kmh: 55, now: 0, instant: true }]).shown, 'testa režīms (viens klikšķis) — uzreiz');
  let st = run([{ nav: false, kmh: 12, now: 0 }, { nav: false, kmh: 14, now: 1000 }]);
  ok(st.shown, 'brauc ≥ 10 km/h ~1 s — parādās (arī bez maršruta)');
  ok(!run([0, 11, 0, 11, 0, 11, 0, 11].map((k, n) => ({ nav: false, kmh: k, now: n * 1000 }))).shown, 'GPS troksnis stāvot (0 / 11 / 0 / 11) — neparādās');
  st = run([7, 6, 9, 5.5, 8, 6].map((k, n) => ({ nav: false, kmh: k, now: 2000 + n * 1000 })), st);
  ok(st.shown, '5–10 km/h (sastrēgums) — paliek, nemirgo');
  st = run([{ nav: false, kmh: 2, now: 10000 }, { nav: false, kmh: 0, now: 39000 }], st);
  ok(st.shown, 'stāv 29 s — vēl redzams');
  ok(!D(st, { nav: false, kmh: 0, now: 40000 }).shown, 'stāv 30 s bez navigācijas — pazūd');
  ok(D(st, { nav: false, kmh: 6, now: 39500 }).slowSince === null, 'pakustas (≥ 5) — 30 s skaita no jauna');
  st = run([{ nav: true, kmh: 0, now: 0 }]);
  ok(st.shown, 'navigācija sākas stāvot — redzams uzreiz');
  st = run([{ nav: true, kmh: 0, now: 100000 }], st);
  ok(st.shown, 'navigācijā stāvot (luksofors) — paliek');
  st = D(st, { nav: false, kmh: 0, now: 120000 });
  ok(st.shown && st.slowSince === 120000, 'navigācija beidzas stāvot — 30 s skaita no beigām');
  ok(D(st, { nav: false, kmh: 0, now: 149000 }).shown && !D(st, { nav: false, kmh: 0, now: 150000 }).shown, '…un pēc 30 s pazūd');
  // Lapā: sākumā paslēpts; maigi (dizaina sistēmas laiki); paslēpts — nav pieskarams un ekrāna lasītājam nav
  ok(osm.includes("document.documentElement.classList.add('speedo-off');") && appOsm.includes("  if (typeof czSpeedoAuto === 'function') czSpeedoAuto();   // 26.12.2026: redzams tikai navigācijā vai braucot (speedo-auto.js)\n  renderSpeedo(state.me.speedKmh, res, over);") && fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8').includes('<script defer src="speedo-auto.js?v='), 'sākumā paslēpts; katrs GPS punkts pārbauda');
  ok(osm.includes("attributeFilter: ['class']") && osm.includes('czSpeedoT = setTimeout(czSpeedoAuto') && osm.includes('now - czSpeedoMeAt <= CZ_SPEEDO_AUTO.staleMs ? me.speedKmh : null') && C.staleMs === 5000, 'navigācijas sākums uzreiz; 30 s — arī bez jauniem GPS punktiem; vecs punkts (> 5 s) = ātrums nav zināms');
  ok(css.includes('html.speedo-off .limit-badge { opacity: 0; transform: scale(.85); visibility: hidden; pointer-events: none;') && css.includes('visibility 0s var(--m-in); }'), 'CSS: izgaist (opacity/transform), tad visibility hidden');
});
  test('26.12.2026: gaišā karte kā Waze (variants 1 „Balti pelēks”) — bez dzeltenajiem ceļiem, maigs fons, maršruts kontrastains; nakts un saules režīms nemainās', () => {
  const M = require('../mapstyle-gl.js'), A = require('../nav-arrow.js'), D = M.CZ_MAP_PALETTES.a.day;
  const lum = h => { const q = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(x => (x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4))); return 0.2126 * q[0] + 0.7152 * q[1] + 0.0722 * q[2]; };
  const R = (a, b) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
  const sat = h => { const q = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)); return Math.max(...q) - Math.min(...q); };   // 0 = pelēks
  for (const k of ['svc', 'min', 'sec', 'pri', 'mw']) ok(sat(D[k]) <= 6 && lum(D[k]) > 0.9, 'ceļš ' + k + ' — balts (nav dzeltens): ' + D[k]);
  for (const k of ['svcCase', 'minCase', 'secCase', 'priCase', 'mwCase']) ok(sat(D[k]) <= 40, 'mala ' + k + ' — pelēka: ' + D[k]);
  ok(lum(D.priCase) < lum(D.secCase) && lum(D.mwCase) < lum(D.priCase) && lum(D.secCase) < lum(D.minCase), 'galvenie ceļi tikai nedaudz izceltāki (tumšāka mala)');
  ok(sat(D.bg) <= 6 && lum(D.bg) > 0.85, 'fons maigi balts/pelēks');
  ok(lum(D.park) > 0.75 && lum(D.wood) > 0.7 && D.park.slice(3, 5) > D.park.slice(1, 3), 'parki / meži ļoti gaiši zaļgani');
  ok(lum(D.water) > 0.55 && parseInt(D.water.slice(5, 7), 16) > parseInt(D.water.slice(1, 3), 16), 'ūdens maigi zils');
  const T = A.CZ_ROUTE_THEMES[1].day;
  ok(R(T.line, D.pri) >= 2.8 && R(T.casing, D.bg) >= 4.5, 'gaišzilā maršruta līnija kontrastaina pret baltajiem ceļiem (' + R(T.line, D.pri).toFixed(2) + ' : 1) un fonu');
  // Nakts un saules režīms — nemainās
  ok(M.CZ_MAP_PALETTES.a.night.bg === '#1b2638' && M.CZ_MAP_PALETTES.a.night.mw === '#8c7a4c' && M.CZ_MAP_PALETTES.c.day.pri === '#ffe98f' && M.CZ_MAP_PALETTES.c.night.pri === '#eef2f7', 'nakts karte un saules režīms — kā bija');
});
test('26.12.2026: vietas kartē kā Waze — ikonas nekad (arī pārlūkojot), tikai daži maigi teksta nosaukumi; viens nosaukums vienai vietai', () => {
  const M = require('../mapstyle-gl.js'), src = fs.readFileSync(path.join(__dirname, '..', 'mapstyle-gl.js'), 'utf8');
  const FX = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'map', 'liberty-layers.json'), 'utf8')).layers;
  const lib = { version: 8, sources: { openmaptiles: { type: 'vector' } }, layers: FX.map(([id, type, sl, paint, tf]) => Object.assign({ id, type, source: 'openmaptiles', paint: JSON.parse(JSON.stringify(paint)) }, sl ? { 'source-layer': sl } : {}, tf ? { layout: { 'text-field': tf } } : {})) };
  for (const mode of ['night', 'day']) {
    const st = M.czMapStyle(lib, { variant: 'a', mode, label: ['get', 'name'] }), L = id => st.layers.find(l => l.id === id);
    const nav = L('cz_poi_nav');
    ok(nav && nav.type === 'symbol' && nav['source-layer'] === 'poi' && !nav.layout['icon-image'] && nav.layout.visibility === 'visible', mode + ': vietu slānis — tikai teksts, vienmēr redzams');
    const f = JSON.stringify(nav.filter);
    ok(['supermarket', 'mall', 'hospital', 'fuel'].every(x => f.includes('"' + x + '"')) && !['pharmacy', 'bus', 'lodging', 'school', 'cafe'].some(x => f.includes('"' + x + '"')), mode + ': navigācijā — lielveikali, degviela, slimnīcas (ne aptiekas, pieturas, viesnīcas, skolas)');
    ok(JSON.stringify(nav.paint['text-opacity']).includes('0.75') && nav.layout['text-size'] <= 12, mode + ': maigs, neuzkrītošs');
    for (const id of ['poi_r1', 'poi_r7', 'poi_r20', 'poi_transit']) {
      const l = L(id); if (!l) continue;
      ok(l.layout && l.layout.visibility === 'none', mode + ' ' + id + ': ikonas kartes fonā — nekad (arī pārlūkojot)');
      ok(l.minzoom >= M.CZ_POI_SOFT.minzoom[id] && JSON.stringify(l.paint['icon-opacity']).includes('"dup"') && JSON.stringify(l.paint['icon-opacity']).includes(String(M.CZ_POI_SOFT.icon[mode])), mode + ' ' + id + ': retāk (z' + l.minzoom + '), maigāk, dublikāti paslēpti');
    }
    ok(L('poi_r20').minzoom >= 17 && L('poi_r1').minzoom >= 15, mode + ': mazāk svarīgās — tikai ļoti pietuvinot');
  }
  // Viens nosaukums vienai vietai (Rīgas Mākslas un mediju tehnikums — 4 OSM objekti ~60 m rādiusā)
  const T = 'Rīgas Mākslas un mediju tehnikums', it = (id, rank, lng, lat, name = T) => ({ id, rank, lng, lat, name });
  const hide = M.czPoiDupIds([it(7726967192, 2, 24.00211, 56.95264), it(12659466402, 3, 24.00231, 56.95207), it(12659466432, 4, 24.00182, 56.95206), it(33340283951, 5, 24.00213, 56.95239), it(1, 1, 24.0, 56.95, 'Rimi')]);
  ok(hide.size === 3 && !hide.has(7726967192) && !hide.has(1), 'tehnikums — rāda vienu (svarīgāko), citi nosaukumi neskarti');
  ok(M.czPoiDupIds([it(1, 1, 24.0, 56.95, 'Circle K'), it(2, 1, 24.04, 56.95, 'Circle K')]).size === 0, 'tas pats nosaukums 2 km tālāk — abi (dažādas vietas)');
  ok(M.czPoiDupIds([it(5, 2, 24, 56.95), it(5, 2, 24, 56.95)]).size === 0, 'tas pats objekts divās flīzēs — nav dublikāts');
  // Lapā: navigācijā poi_ slāņi paslēpti, cz_poi_nav redzams; dublikāti — feature-state pēc kartes „idle”
  ok(src.includes("const want = id === 'cz_poi_nav' ? 'visible' : 'none';") && !src.includes("classList.contains('navigating')") && src.includes("map.on('idle'") && src.includes("{ dup: true }"), 'ikonas nekad (neatkarīgi no navigācijas), dublikātu slēpšana pieslēgta');
});
test('Gala pārskats (26.12.2026), PR 2: 3D ēkas vājā telefonā (ne iPhone), mazāk darba braucot, pēdējā kartes izvēle uzvar, apakšējā josla, teksti', () => {
  const rd = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8'), M = require('../mapstyle-gl.js');
  const IPH = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1';
  const AND = 'Mozilla/5.0 (Linux; Android 12; SM-A125F) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36';
  ok(!M.czWeakDevice({ userAgent: IPH, hardwareConcurrency: 4 }) && !M.czWeakDevice({ userAgent: IPH, hardwareConcurrency: 2 }), 'jauns iPhone (Safari rāda ≤ 4 kodolus, atmiņu nerāda) — nav „vājš”');
  ok(!M.czWeakDevice({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1.15', platform: 'MacIntel', maxTouchPoints: 5, hardwareConcurrency: 4 }), 'iPad (uzdodas par Mac) — nav „vājš”');
  ok(M.czWeakDevice({ userAgent: AND, deviceMemory: 2, hardwareConcurrency: 8 }) && M.czWeakDevice({ userAgent: AND, deviceMemory: 4, hardwareConcurrency: 4 }), 'Android ar ≤ 2 GB vai ≤ 4 kodoliem — vājš');
  ok(!M.czWeakDevice({ userAgent: AND, deviceMemory: 8, hardwareConcurrency: 8 }) && !M.czWeakDevice({ userAgent: AND }), 'jaudīgs Android / nezināms — nav „vājš”');
  const ls = o => ({ getItem: k => (k in o ? o[k] : null) });
  ok(M.czMapPrefs(ls({}), { userAgent: AND, deviceMemory: 2 }).b3d === false && M.czMapPrefs(ls({}), { userAgent: IPH, hardwareConcurrency: 4 }).b3d === true, 'noklusējums: vājā telefonā 3D izslēgtas, iPhone — ieslēgtas');
  ok(M.czMapPrefs(ls({ 'cz.map3d': 'true' }), { userAgent: AND, deviceMemory: 2 }).b3d === true, 'lietotājs ieslēdzis iestatījumos — paliek ieslēgtas');
  ok(rd('motion.js').includes("if (!document.hidden && document.documentElement.classList.contains('navigating')) czMotionSnap();"), 'kustības pārbaude ik 0,5 s — tikai navigācijā');
  ok(rd('menu.js').includes('if (czCamCache && now - czCamCacheT < 1000) return czCamCache;') && rd('menu.js').includes('czCamCache = null;'), 'kameras iestatījumi — ne katrā kadrā no localStorage');
  const na = rd('nav-alerts.js'), fn = na.slice(na.indexOf('function navAlertsPlace()'), na.indexOf('\n}\n', na.indexOf('function navAlertsPlace()')));
  ok(!fn.includes("root.classList.toggle('ns-on', on);") && fn.includes("root.classList.toggle('ns-on', !covered);"), 'ns-on — viena maiņa (ne iesl. → izsl. ik sekundi)');
  ok(rd('app-gl.js').includes('const gen = applyBasemap.gen = (applyBasemap.gen || 0) + 1;') && rd('app-gl.js').includes('if (gen !== applyBasemap.gen) return;'), 'ātri pārslēdzot karti — pēdējā izvēle uzvar');
  ok(rd('style-gl.css').includes('html.navigating.nav-pill-sys .street-box { display: none; }') && rd('style-gl.css').includes('-webkit-box-orient: vertical; overflow-wrap: break-word; }'), 'apakšējā josla — bez tukšas vietas, iela nelauzta vārda vidū');
  ok(rd('i18n-en.js').includes('"Dark mode, 3D / 2D, sunlight mode, arrow"') && !rd('i18n-en.js').includes('sun mode'), 'EN — vienmēr „Sunlight mode”');
  ok(rd('nav-banner.js').includes("e.main.setAttribute('data-noi18n', '');") && rd('nav-banner.js').includes("e.main.removeAttribute('data-noi18n');"), 'galamērķa nosaukums „Esi klāt!” kartītē netiek tulkots');
  ok(rd('index.html').includes('<p id="setCount" class="cg-sr" role="status" aria-live="polite"></p>') && rd('settings-search.js').includes('`Atrasti: ${found.length}`'), 'ekrāna lasītājs dzird, cik iestatījumu atrasts');
});
test('Gala pārskats (26.12.2026), PR 1: ainavas josla, „Esi klāt!”, paziņojumi zem kartītes, „Beigt?” vieta, bez blur, RU „м/км”, spidometrs neslīd', () => {
  const rd = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8'), css = rd('style-gl.css');
  ok(css.includes('@media (max-width: 380px), (max-height: 620px) and (orientation: portrait), (orientation: landscape) and (max-height: 500px) {\n  .ns-text { grid-template-columns: minmax(0, 1fr); }'), 'ainavā uz zema ekrāna — attālums zem nosaukuma');
  const nb = css.slice(css.indexOf('.nav-banner {'), css.indexOf('}', css.indexOf('.nav-banner {')));
  ok(!nb.includes('backdrop-filter') && !css.includes('blur(8px)'), 'manevra kartītei nav backdrop-filter (pārrēķins katrā kadrā)');
  ok(css.includes('html.navigating .pk-toast { top: calc(var(--nav-ban-real, var(--nav-ban-b, 74px)) + 8px); }') && fs.readFileSync(path.join(__dirname, '..', 'nav-banner.js'), 'utf8').includes("setProperty('--nav-ban-real', b + 'px')"), 'navigācijā paziņojums zem kartītes (īstā apakšmala, ne sānu pogu ierobežotā)');
  ok(rd('nav-banner.js').includes("  if (nbMem.key === 'arrive') return;   // gala pārskats"), '„Esi klāt!” nepārraksta ar attālumu');
  ok(rd('motion.js').includes("getComputedStyle(el).visibility === 'hidden') return null;"), 'paslēpts spidometrs neslīd');
  // RU attālumi
  const navSrc = rd('nav.js'), i = navSrc.indexOf('function navDist('), j = navSrc.indexOf('function navTime(');
  const mk = lang => { const c = vm.createContext({ document: { documentElement: { lang } }, Math }); vm.runInContext(navSrc.slice(i, j) + ';globalThis.D = navDist;', c); return c.D; };
  ok(mk('ru')(300) === '300 м' && mk('ru')(2500).endsWith(' км') && mk('lv')(300) === '300 m' && mk('en')(40) === '40 m', 'RU — „м / км”, LV / EN — „m / km”');
  // „Beigt navigāciju?” — nekad virs manevra kartītes, ne pāri sānu pogām
  const E = require('../end-confirm.js'), bar = { l: 12, r: 308, t: 454, b: 544 };
  const p1 = E.czEndPlace(bar, [{ l: 14, r: 94, t: 275, b: 355 }, { l: 12, r: 236, t: 365, b: 442 }], 568, { banB: 205, boxH: 124, boxHc: 88, fab: { l: 260, r: 308, t: 112, b: 330 } });
  ok(568 - p1.bottom - (p1.compact ? 88 : 124) >= 213 || p1.bottom <= 568 - 454, '320×568: kartīte nav virs manevra kartītes (' + JSON.stringify(p1) + ')');
  const top1 = 568 - p1.bottom - (p1.compact ? 88 : 124);
  ok(!(p1.left + p1.width > 260 && top1 < 330), 'nepārklāj sānu pogas');
  const p2 = E.czEndPlace({ l: 12, r: 378, t: 730, b: 820 }, [], 844, { banB: 200, boxH: 124 });
  ok(!p2.compact && p2.bottom === 124, 'vietas pietiek — parastā kartīte, kā līdz šim');
  ok(rd('end-confirm.js').includes("attributeFilter: ['class', 'style'] });"), 'atvērtai kartītei — jaunā vieta, kad parādās brīdinājums');
});
test('8. posms: „Beigt” ar apstiprinājumu — nejaušs pieskāriens braucot navigāciju neizbeidz; pēc ierašanās — bez jautājuma', () => {
  const E = require('../end-confirm.js'), H = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8'), app = fs.readFileSync(path.join(__dirname, '..', 'app-gl.js'), 'utf8');
  ok(E.czEndNeedsAsk({ active: true }) && !E.czEndNeedsAsk({ active: true, arrived: true }) && !E.czEndNeedsAsk({ active: false }) && !E.czEndNeedsAsk(null), 'jautā tikai braucot (ne pēc ierašanās, ne bez navigācijas)');
  ok(E.CZ_END_ASK.ms === 8000, 'pati aizveras pēc 8 s');
  // Pārskats: kartīte neaizsedz spidometru un brīdinājuma joslu (virs tiem, joslas kolonnā)
  const bar = { l: 12, r: 378, t: 730, b: 820 }, spd = { l: 14, r: 94, t: 572, b: 652 }, ns = { l: 29, r: 361, t: 662, b: 718 };
  const pl = E.czEndPlace(bar, [spd, ns], 844);
  ok(pl.left === 12 && pl.width === 366 && 844 - pl.bottom <= 572 - 10, 'virs spidometra un brīdinājuma (' + (844 - pl.bottom) + ' px)');
  ok(E.czEndPlace(bar, [{ l: 500, r: 600, t: 100, b: 200 }], 844).bottom === 124, 'cits elements citā kolonnā — neietekmē');
  ok(E.czEndPlace(null, [], 844) === null, 'nav joslas — CSS vieta');
  ok(H.includes('<div id="endConfirm" class="end-confirm" role="alertdialog"') && H.includes('<button id="endKeep" class="btn end-keep" type="button">Turpināt</button>') && H.includes('<button id="endYes" class="btn danger end-yes" type="button">Beigt</button>') && H.includes('<script defer src="end-confirm.js?v='), 'kartīte: „Beigt navigāciju?” — Turpināt / Beigt');
  ok(app.includes("$('endNav').addEventListener('click', () => (typeof czEndAsk === 'function' ? czEndAsk() : endNav()));") && app.includes('updateNav._end = setTimeout(endNav, 6000);'), '„Beigt” poga — caur jautājumu; automātiskā beigšana pēc ierašanās — kā līdz šim');
});
test('7. posms: iestatījumi — meklēšana (LV/EN/RU), grupas pēc tā, ko meklē, īsi paskaidrojumi; neviens iestatījums un id nepazūd', () => {
  const H = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8'), i = H.indexOf('<section id="settings"'), set = H.slice(i, H.indexOf('</section>', i));
  // Visi iestatījumu id (stāvoklis pirms 7. posma, a844440) — savās vietās
  const IDS = 'settings,setBack,settingsTitle,closeSettings,accountBtn,devBox,testSwitch,testSpeedRow,testSpeed,testSpeedVal,mlyToken,mlySave,mlyNote,netStats,devOff,langSelect,unitsSelect,themeNote,themeSelect,viewSelect,northUp,autoZoom,mapSun,map3d,mapClassic,arrowColors,markerAnimTest,markerAnim,masterSwitch,warnSwitch,catList,trafficRows,trafficShow,trafficShare,trHelpersSet,presenceShow,featConsents,featConsentsNone,policyChanges'.split(',');
  for (const id of IDS) ok(set.includes(' id="' + id + '"'), 'id paliek: ' + id);
  const pageOf = id => { const k = set.indexOf(' id="' + id + '"'), p = set.lastIndexOf('<div class="set-page" data-page="', k); return set.slice(p + 33, set.indexOf('"', p + 33)); };
  ok(pageOf('langSelect') === 'general' && pageOf('map3d') === 'map' && pageOf('warnSwitch') === 'alerts' && pageOf('trafficShare') === 'traffic' && pageOf('featConsents') === 'privacy', 'iestatījumi savās lapās (nekas nepārvietots)');
  for (const p of ['general', 'map', 'alerts', 'traffic', 'privacy', 'about']) ok(set.includes('data-set-page="' + p + '"'), 'saite uz lapu: ' + p);
  // Grupas un virsraksti
  const caps = [...set.matchAll(/<h3 class="set-cap">([^<]+)<\/h3>/g)].map(m => m[1]);
  ok(JSON.stringify(caps) === JSON.stringify(['Braucot', 'Karte un valoda', 'Konts, privātums un palīdzība']), 'grupas: ' + caps.join(' / '));
  ok(set.indexOf('data-set-page="alerts"') < set.indexOf('data-set-page="map"') && set.indexOf('data-set-page="map"') < set.indexOf('id="accountBtn"'), 'braucot — pirmā grupa');
  // Īsi paskaidrojumi: katrai rindai ar nosaukumu ir paskaidrojums (izņemot lapu „Par lietotni” saites)
  for (const x of ['<b>Rādīt brīdinājumus kartē</b><small>', '<b>Rādīt sastrēgumus kartē</b><small>', '<b>Bultas krāsa</b><small>', '<b>Marķieru animācija</b><small>']) ok(set.includes(x), 'paskaidrojums: ' + x);
  // Meklēšana — tīrās funkcijas
  const S = require('../settings-search.js');
  ok(S.czSetNorm('Ātrums  ĻOTI') === 'atrums loti' && S.czSetNorm('Ещё') === 'еще', 'bez garumzīmēm, mazie burti (LV / RU)');
  ok(S.czSetMatch('Mērvienības km/h mph', 'MPH') && S.czSetMatch('Tumšais režīms', 'rezims tums') && !S.czSetMatch('Valoda', 'karte'), 'visi vārdi, jebkurā secībā');
  ok(!S.czSetMatch('Valoda', '   '), 'tukšs vaicājums — nekas');
  const items = [{ title: 'Kartes skats', sub: 'Auto — braucot 3D', extra: '', pageTitle: 'Kartes attēlojums' }, { title: '3D ēkas', sub: '', extra: '', pageTitle: 'Kartes attēlojums' }, { title: 'Valoda', sub: '', extra: '', pageTitle: 'Vispārīgi' }];
  ok(S.czSetRank(items, '3d').map(x => x.title).join('|') === '3D ēkas|Kartes skats', 'nosaukumā atrastais — pirmais');
  // Pārskats: fokuss — redzamajai vadīklai (ne paslēptajam <select>), slēdzis pirms pogas „Parādīt”
  const el = (tag, o = {}) => ({ tagName: tag, cls: new Set((o.cls || '').split(' ').filter(Boolean)), attrs: o.attrs || {}, kids: o.kids || [], sel: o.sel || [],
    closest(q) { return q === '[aria-hidden="true"]' && this.attrs['aria-hidden'] === 'true' ? this : null; }, getAttribute(k) { return this.attrs[k] == null ? null : this.attrs[k]; },
    classList: { contains(c) { return this.o.cls.has(c); } }, matches(q) { return false; }, querySelectorAll(q) { return this.kids.filter(k => k.sel.includes(q)); } });
  const fix = e => { e.classList.o = e; e.kids.forEach(fix); return e; };
  const hidSel = el('SELECT', { cls: 'seg-hidden', attrs: { 'aria-hidden': 'true', tabindex: '-1' }, sel: ['select, input, textarea'] }), on = el('BUTTON', { sel: ['.set-seg button.on, [role="radiogroup"] [aria-checked="true"]', 'button, a'] });
  ok(S.czSetFocusTarget(fix(el('DIV', { kids: [hidSel, on] }))) === on, 'segmentētā vadīkla — redzamā poga, ne paslēptais <select>');
  const test = el('BUTTON', { sel: ['button, a'] }), sw = el('INPUT', { sel: ['input.switch, input[type="checkbox"]', 'select, input, textarea'] });
  ok(S.czSetFocusTarget(fix(el('DIV', { kids: [test, sw] }))) === sw, 'slēdzis pirms pogas');
  const ss = fs.readFileSync(path.join(__dirname, '..', 'settings-search.js'), 'utf8');
  ok(ss.includes("page.querySelectorAll('.row.cat')") && ss.includes("'.set-groups .set-row'") && ss.includes("li.setAttribute('role', 'listitem')") && !ss.includes("btn.setAttribute('role'"), 'atrod kategorijas un „Konts un dati”; rezultāti — pogas saraksta vienumos');
  ok(set.includes('<input id="setSearch" type="search"') && set.includes('aria-label="Meklēt iestatījumos"') && set.includes('id="setNoResults"') && H.includes('<script defer src="settings-search.js?v='), 'meklēšanas lauks, „nekas neatrasts”, skripts');
});
test('6. posms: kustība un dizaina sistēma — tikai transform/opacity, viens ritms (laiki no :root), sānu pogas 48 px, motion.js (FLIP)', () => {
  const rd = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  const css = rd('style-gl.css'), html = rd('index.html'), mo = rd('motion.js');
  // Dizaina sistēma — viena vieta
  for (const x of ['--m-fast: 120ms;', '--m-in: 260ms;', '--m-enter: 380ms;', '--m-ease: cubic-bezier(.2, .8, .2, 1);', '--press: .96;', '--r-s: 10px; --r-m: 16px; --r-l: 22px;', '--shadow-map: 0 6px 22px rgba(0, 0, 0, .28);'])
    ok(css.includes(x), 'tokens: ' + x);
  ok(css.includes('@media (prefers-reduced-motion: reduce) { :root { --m-in: 120ms; --m-enter: 120ms; } }'), 'samazināt kustību — visas pārejas 120 ms');
  // Pārejas: nevienas pārejas uz izkārtojuma īpašībām (top / bottom / width / height / margin …) — tikai transform / opacity / krāsa
  const decl = [...css.matchAll(/(?<![\w-])transition:\s*([^;{}]+)/g)].map(m => m[1]);
  const layout = /(?<![\w-])(top|bottom|left|right|inset|width|height|min-height|max-height|min-width|max-width|margin(-\w+)?|padding(-\w+)?|flex-basis|gap|font-size|line-height|all)\b(?=\s+(?!0s\b)[\d.v])/;   // „0s” — tikai lēciens pēc aiztures
  const badT = decl.filter(v => layout.test(v));
  ok(!badT.length, 'pārejas bez izkārtojuma īpašībām: ' + badT.join(' | '));
  const kf = [...css.matchAll(/@keyframes\s+([\w-]+)\s*\{((?:[^{}]*\{[^{}]*\})*)\s*\}/g)];
  ok(kf.length > 20, 'keyframes atrasti');
  const okProps = new Set(['opacity', 'transform', 'scale', 'translate', 'rotate', 'color', 'background', 'background-color', 'box-shadow', 'stroke-dasharray', 'filter']);
  for (const [, name, body] of kf) for (const [, p] of body.matchAll(/([\w-]+)\s*:/g)) ok(okProps.has(p), '@keyframes ' + name + ': ' + p);
  // Viens ritms: īsās pārejas un animācijas (< 0,5 s) — tikai ar laikiem no :root, līkne — --m-ease (bezgalīgas pulsācijas — savs ritms)
  const timed = [...css.matchAll(/(?<![\w-])(transition|animation|animation-duration):\s*([^;{}]+)/g)].map(m => m[2]).filter(v => !v.includes('infinite'));
  const raw = timed.filter(v => [...v.matchAll(/(?<![\w.-])(\d*\.\d+|\d+)(m?s)\b/g)].some(([, n, u]) => { const ms = u === 's' ? +n * 1000 : +n; return ms > 0 && ms < 500; }));   // 0s — lēciens bez kustības
  ok(!raw.length, 'īsie laiki tikai no :root (--m-fast / --m-in / --m-enter): ' + raw.join(' | '));
  ok(!timed.some(v => v.includes('cubic-bezier(')), 'viena līkne (--m-ease)');
  ok(!timed.some(v => v.split(/[\s,]+/).some(w => ['ease', 'ease-in', 'ease-out'].includes(w))), 'bez „ease” — tikai --m-ease');
  // Sānu pogas: kompaktākas, bet ≥ 48 × 48 px; viens stils
  ok(css.includes('  width: 48px; min-height: 48px; padding: 6px 0 4px; border: 0; border-radius: var(--r-m); box-sizing: border-box;') && css.includes('.fab:active { transform: scale(var(--press)); }') && css.includes('.btn:active { transform: scale(var(--press)); }'), 'sānu pogas 48 px, nospiežot — viens mērogs');
  ok(css.includes('.limit-badge {') && css.includes('box-shadow: var(--shadow-map), inset 0 0 0 1px rgba(255, 255, 255, .06);') && css.includes('background: #0b0d10; color: #fff; box-shadow: var(--shadow-map),'), 'spidometrs un brīdinājuma josla — viena ēna');
  ok(css.includes('background: var(--panel); border-radius: var(--r-l); box-shadow: var(--shadow);\n  padding: 10px 14px 10px 10px;'), 'apakšējā josla — tas pats noapaļojums kā kartītēm');
  // Progresa josla — transform, nevis width
  ok(rd('park-dest-gl.js').includes("b.style.transform = 'scaleX('") && !rd('park-dest-gl.js').includes("b.style.width ="), 'stāvēšanas progress — scaleX');
  // motion.js: ielādēts; FLIP ar translate; samazināt kustību — nekustas; izmēra maiņa — bez kustības
  ok(html.includes('<script defer src="motion.js?v=') && html.indexOf('motion.js') > html.indexOf('nav-alerts.js'), 'motion.js ielādēts');
  const M = require('../motion.js');
  ok(M.CZ_MOTION.enterMs === 380 && M.CZ_MOTION.inMs === 260 && M.CZ_MOTION.fastMs === 120 && M.CZ_MOTION.ease === 'cubic-bezier(.2, .8, .2, 1)', 'motion.js laiki = CSS laiki');
  ok(['#limitBadge', '.fab-stack', '#nextSign', '#overviewBtn'].every(x => M.CZ_MOTION_SEL.includes(x)), 'kustas: spidometrs, sānu pogas, josla, „Pārskats”');
  ok(JSON.stringify(M.czMotionDelta({ x: 10, y: 300 }, { x: 10, y: 200 }, 600)) === '{"dx":0,"dy":100}', 'delta — no vecās vietas');
  ok(M.czMotionDelta({ x: 10, y: 200 }, { x: 10.2, y: 200.3 }, 600) === null, 'niecīga — bez kustības');
  ok(M.czMotionDelta(null, { x: 0, y: 0 }, 600) === null && M.czMotionDelta({ x: 0, y: 0 }, null, 600) === null, 'parādās / pazūd — bez kustības (savas animācijas)');
  ok(M.czMotionDelta({ x: 0, y: 0 }, { x: 0, y: 900 }, 600) === null, 'liels lēciens (pagriešana) — bez kustības');
  // Neatkarīgā pārskata labojumi (26.12): josla, kurai mainās tikai izmērs (garāks teksts), nekustas; kamēr iet sava CSS animācija — vietu nemēra
  const fake = (l, t, w, h, anims) => ({ hidden: false, getClientRects: () => [1], getAnimations: () => anims || [], getBoundingClientRect: () => ({ left: l, top: t, width: w, height: h, right: l + w, bottom: t + h }) });
  ok(M.czMotionDelta(M.czMotionRect(fake(27, 662, 335, 56)), M.czMotionRect(fake(11.5, 594, 366, 124)), 600) === null, 'josla kļūst augstāka un platāka (centrēta, piesieta apakšai) — bez kustības');
  ok(M.czMotionRect(fake(0, 0, 10, 10, [{ animationName: 'ns-in', playState: 'running' }])) === null && M.czMotionRect(fake(0, 0, 10, 10, [{ playState: 'running' }])) !== null, 'sava CSS animācija — vieta netiek pierakstīta; motion.js kustība — tiek');
  ok(css.includes('.nav-banner.nav-pulse .nav-icon { animation: nb-pulse .9s var(--m-ease) 2, nb-big var(--m-in) var(--m-ease); }'), 'manevra ikona: pulsam beidzoties mēroga animācija neatkārtojas');
  ok(css.includes('  .nav-icon, .nav-banner.nb-prep .nav-icon { animation: none; }'), 'samazināt kustību — arī ikonas mērogs izslēgts');
  ok(css.includes('.cg-read .cg-hint { opacity: 0; min-height: 0; height: 0; margin: 0; transition: opacity var(--m-in), min-height 0s var(--m-in)') && css.includes('max-height 0s var(--m-in); }'), 'mājiens / attālums — vispirms izgaist, tad sakļaujas');
  ok(mo.includes("const d = reduced ? null : czMotionDelta(") && mo.includes("{ translate: 'none' }") && mo.includes("attributeFilter: ['class', 'style']") && mo.includes("addEventListener('resize'"), 'reduced → nekustas; translate (ne transform); html klases/stils; resize');
});
test('26.12.2026: piekrišanas teksti — 4 precizējumi un 3 labojumi (īpašnieks apstiprināja)', () => {
  const rd = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  const H = rd('index.html'), EN = rd('i18n-en.js'), RU = rd('i18n-ru.js'), PR = rd('privacy-ru.html');
  for (const x of ['Laipni lūdzam Ceļa Zīmēs', 'serverim to sūta tikai politikā aprakstītajos gadījumos', 'ierīce ziņo par atrastu radaru', 'bez konta ID, vārda vai maršruta', 'Visu vari mainīt iestatījumos „Privātums”']) ok(H.includes(x), 'LV: ' + x);
  for (const x of ['Sveiks Ceļa Zīmēs', 'Tava atrašanās vieta paliek ierīcē', 'bez konta, vārda', 'Visu vari mainīt „Privātums”']) ok(!H.includes(x) && !EN.includes(x) && !RU.includes(x), 'vecais teksts prom: ' + x);
  for (const x of ['Welcome to Ceļa Zīmes', 'only in the cases described in the policy', 'your device reports a found speed camera', 'without your account ID', 'in “Privacy” settings', 'Optional features are now chosen on the second start page “Community features”; processing does not change.']) ok(EN.includes(x), 'EN: ' + x);
  for (const x of ['Добро пожаловать в Ceļa Zīmes', 'только в случаях, описанных в политике', 'устройство сообщает о найденном радаре', 'без ID аккаунта', 'в настройках «Приватность»', '"Piekrītu": "Принимаю"']) ok(RU.includes(x), 'RU: ' + x);
  // citu funkciju pogas („Согласен и отправить” u.c.) nav šīs izmaiņas daļa
  ok(!RU.includes('"Piekrītu": "Согласен"') && PR.includes('(выбор «Принимаю», «Нет, спасибо» или «Настроить»') && !PR.includes('(выбор «Согласен»'), 'RU: „Принимаю” (neitrāli) — poga un politikas 8. punkts');
});
test('Piekrišanas plūsma (25.12.2026): 1. lapa — valoda, „Īsumā”, saites, „Piekrītu”; 2. lapa — „Nē, paldies” / „Piekrītu” / „Pielāgot” (izslēgti); „Gatavs”', () => {
    const h = rd23('index.html'), au = rd23('auth.js'), css = rd23('style-gl.css');
    const g = h.slice(h.indexOf('<div id="consentGate"'), h.indexOf('data-step="declined"'));
    const p1 = g.slice(g.indexOf('data-step="ask"'), g.indexOf('data-step="features"')), p2 = g.slice(g.indexOf('data-step="features"'), g.indexOf('data-step="done"'));
    ok(p1.includes('class="consent-lang"') && p1.includes('class="cg-tldr"') && p1.includes('href="terms.html"') && p1.includes('href="privacy.html"'), '1. lapa: valoda, „Īsumā”, saites uz pilnajiem tekstiem');
    ok(p1.includes('data-act="accept">Piekrītu</button>') && p1.includes('data-act="decline">Nepiekrītu</button>'), '1. lapa: „Piekrītu” un (jurists 09.12) „Nepiekrītu”');
    ok(p2.includes('class="consent-lang"') && p2.includes('data-act="no">Nē, paldies</button>') && p2.includes('data-act="yes">Piekrītu</button>') && p2.includes('data-act="custom"'), '2. lapa: valoda, „Nē, paldies”, „Piekrītu”, „Pielāgot”');
    ok(!p2.slice(p2.indexOf('id="cgCustom"')).includes('checked') && p2.split('type="checkbox" role="switch"').length === 3, '„Pielāgot”: divi slēdži, neviens nav ieslēgts');
    ok(css.includes('.cg-two { display: grid; grid-template-columns: 1fr 1fr;') && css.includes('.cg-go, .cg-no { width: 100%; min-height: 56px;'), '„Nē, paldies” tikpat liela kā „Piekrītu”');
    ok(!/<button[^>]*data-act="(accept|yes)"[^>]*(disabled|aria-disabled)/.test(g), 'poga nekad nav atslēgta (ekrāna lasītājs)');
    ok(au.indexOf("czConsentSave(localStorage); savedNow = true;") < au.indexOf("if (needP2()) { if (!czGateP2Pending(localStorage)) czGateStore(localStorage, true, prevRaw); show('features'); }") && au.includes('const needP2 = () => isNew || czGateP2Pending(localStorage);'), '2. lapa tikai pēc noteikumu piekrišanas un tikai jaunam lietotājam (vai ja tā vēl gaida)');
    ok(au.includes("if (Date.now() - shownAt < 600 && act !== 'prev') return;") && au.includes('const viaAT = ev.detail === 0;'), 'dubultskāriens neieslēdz funkcijas; ekrāna lasītājam ritināšana pogu nebloķē');
    ok(au.includes("if (czConsentOk() && !czGateBusy) { fn(); return; }"), 'lietotne (GPS atļauja u. c.) sākas tikai pēc plūsmas beigām');
    ok(css.includes('html[data-theme="light"] .consent-gate {'), 'gaišajā tēmā — B, tumšajā — A');
    const A = require(path23.join(R23, 'auth.js'));
    eq(JSON.stringify(A.czGateChoice('yes')), '{"speed_share":true,"show_on_map":true}', '„Piekrītu” — abas');
    eq(JSON.stringify(A.czGateChoice('no')), '{"speed_share":false,"show_on_map":false}', '„Nē, paldies” — neviena');
    eq(JSON.stringify(A.czGateChoice('custom', { show_on_map: true })), '{"speed_share":false,"show_on_map":true}', '„Pielāgot” — kā slēdžos');
    eq(A.czGateDoneText({ speed_share: false, show_on_map: false }), 'Vari sākt braukt.', '„Nē, paldies” — bez teikuma par funkcijām');
    ok(A.czGateDoneText({ speed_share: true, show_on_map: true }).startsWith('Ātrums sastrēgumu kartei un tavs tēls kartē ieslēgti.') && A.czGateDoneText({ speed_share: true }).startsWith('Ātrums sastrēgumu kartei ieslēgts.') && A.czGateDoneText({ show_on_map: true }).startsWith('Tavs tēls kartē ieslēgts.'), '„Gatavs” teksts pēc izvēles');
    const m = {}; const st = { getItem: k => m[k] ?? null, setItem: (k, v) => { m[k] = v; }, removeItem: k => { delete m[k]; } };
    ok(!A.czGateP2Pending(st), 'sākumā — nav'); A.czGateStore(st, true); ok(A.czGateP2Pending(st), 'pēc 1. lapas — 2. lapa gaida (arī pēc valodas maiņas pārlādes)'); A.czGateStore(st, false); ok(!A.czGateP2Pending(st), 'pēc izvēles — vairs ne');
    const cs = rd23('consents.js');
    ok(cs.includes("v => czWhenFn('trShareChoice', fn => fn(!!v, false))") && cs.includes("v => czWhenFn('presenceShowChoice', fn => fn(!!v, false))"), '2. lapas izvēli saglabā pati funkcija (pēc „Nē” vēlāk nejautā)');
  });
  test('Jurists 09.12.2026: monētas un tēli (2 teikumi), B1 / B3 „vēl nedarbojas”, noteikumu izmaiņām — piekrišana vai pārtraukt lietošanu (LV / EN / RU)', () => {
    const T = { lv: rd23('terms.html'), en: rd23('terms-en.html'), ru: rd23('terms-ru.html') };
    const P = { lv: rd23('privacy.html'), en: rd23('privacy-en.html'), ru: rd23('privacy-ru.html') };
    ok(T.lv.includes('<h2>8. Monētas un Garāžas tēli</h2>') && T.en.includes('<h2>8. Coins and Garage avatars</h2>') && T.ru.includes('<h2>8. Монеты и образы Гаража</h2>'), 'noteikumos 8. punkts visās valodās');
    ok(T.lv.includes('bez naudas vērtības; tos nevar apmainīt pret naudu, nodot vai pārdot citām personām.') && T.lv.includes('lietotnes sniedzējs var koriģēt vai atsaukt.'), 'a) bez naudas vērtības, nevar apmainīt / nodot / pārdot; b) var koriģēt vai atsaukt');
    ok(T.en.includes('no monetary value; they cannot be exchanged for money, transferred or sold to other persons.') && T.ru.includes('без денежной стоимости; их нельзя обменять на деньги, передать или продать другим лицам.'), 'tas pats EN / RU');
    for (const l of ['lv', 'en', 'ru']) {
      const h = [...T[l].matchAll(/<h2[^>]*>(\d+)\./g)].map(m => +m[1]);
      ok(h.join() === '1,2,3,4,5,6,7,8,9,10,11,12', l + ': noteikumu punkti 1–12 pēc kārtas');
      ok((P[l].match(/<h2[^>]*>\d+\./g) || []).length === 12, l + ': politikā 12 punkti');
    }
    // 17.12.2026: B3 — ar savu piekrišanu („Piekrītu un nosūtīt”, pirmajā ekrānā nav); B1 — joprojām „vēl nedarbojas”
    ok(P.lv.includes('<b>Kopienas zīmju pārbaude.</b> Kad mašīna stāv,') && P.lv.includes('pirmo reizi atbildot, lietotne lūdz piekrišanu ar pogu „Piekrītu un nosūtīt”. Pirmajā ekrānā šīs funkcijas slēdža nav')
      && (P.lv.match(/vēl nedarbojas — tiks aktivizēta vēlāk/g) || []).length === 1, 'B3 — ar savu piekrišanu; B1 — nepārprotami „vēl nedarbojas”');
    ok(P.en.includes('the app asks for your consent with the button “Agree and send”') && P.ru.includes('приложение просит согласие кнопкой «Согласен и отправить»')
      && (P.en.match(/not yet active — it will be activated later/g) || []).length === 1 && (P.ru.match(/пока не работает — будет включен[ао] позже/g) || []).length === 1, 'tas pats EN / RU');
    ok(P.lv.includes('šādi dati tiek apstrādāti tikai nolasīšanas brīdī') && P.lv.includes('Pēc nolasīšanas foto netiek glabāts ne serverī, ne lietotnē.'), 'B1: citas personas / numurzīmes — tikai fotografēšanas un nolasīšanas brīdī; foto netiek glabāts');
    ok(T.lv.includes('lūdz tai skaidri piekrist; ja nepiekrīti, vari pārtraukt lietošanu') && P.lv.includes('tas ir redzams, līdz to aizver („Sapratu” vai ×)'), 'noteikumi: skaidra piekrišana vai pārtraukt; politika: paziņojums līdz aizvēršanai');
    const h = rd23('index.html'), au = rd23('auth.js');
    ok(h.includes('<p class="declined-again" hidden>') && au.includes('const again = czConsentPrevValid(now);'), '„Nepiekrītu” pēc izmaiņām — konts paliek, kā dzēst (25.12: pēc šīs plūsmas piekrišanas atsaukšanas — iepriekšējais ieraksts)');
    ok(au.includes("filter(c => c.doc === doc && c.consent)") && au.includes('consent: true — noteikumu izmaiņa, kas būtiski pasliktina'), 'piekrišanas ekrāna mehānisms (consent: true) paliek kodā');
  });
  test('Piekrišana (05.12.2026): ikdienā bez logiem — josla tikai būtiskām izmaiņām, vienu reizi', () => {
    const au = rd23('auth.js');
    ok(au.includes("(!onlyNotice || (!c.consent && c.material === true))"), 'josla tikai material: true');
    const i = au.indexOf('function czPolicyNotice()'), seg = au.slice(i, au.indexOf('\n}\n', i));
    // Jurists (09.12.2026): josla redzama, līdz lietotājs to aktīvi aizver; redzēts — tikai pēc „Sapratu” / ×
    const pre = seg.slice(0, seg.indexOf('if (bar.dataset.ready) return;')), post = seg.slice(seg.indexOf('if (bar.dataset.ready) return;'));
    ok(!pre.includes('czPolicySeenSave(') && post.includes("if (b.dataset.act === 'more')") && post.indexOf('czPolicySeenSave(localStorage);') > post.indexOf("if (b.dataset.act === 'more')"),
      'parādoties NEatzīmē kā redzētu; atzīmē tikai pēc „Sapratu” / × (ne „Kas mainījies”)');
    const h = rd23('index.html');
    ok(h.includes('data-act="close" aria-label="Aizvērt">×</button>') && h.includes('data-act="ok">Sapratu</button>') && h.includes('data-act="more"'), 'joslā ir × un „Sapratu”');
    ok(A23.CZ_POLICY_CHANGES.filter(c => !c.consent).every(c => typeof c.material === 'boolean'), 'katrai jaunai izmaiņai material: true / false');
    const rows = A23.CZ_POLICY_CHANGES.slice();
    A23.CZ_POLICY_CHANGES.unshift({ doc: 'privacy', v: '2026-12-31', consent: false, material: false, text: 'x' });
    ok(!A23.czPolicyChangesSince({ terms: A23.CZ_TERMS_VERSION, privacy: A23.CZ_PRIVACY_VERSION }, true).length, 'nebūtiska izmaiņa — josla netiek rādīta');
    A23.CZ_POLICY_CHANGES.splice(0, A23.CZ_POLICY_CHANGES.length, ...rows);
  });
}

// ---------- B24 (audits 2): tabulu tiesības — lietotnei tikai tas, ko tā tiešām dara (supabase/grants-1-tables.sql) ----------
{
  const fs24 = require('fs'), path24 = require('path');
  const R24 = path24.join(__dirname, '..'), rd24 = f => fs24.readFileSync(path24.join(R24, f), 'utf8');
  // Piešķirtās tiesības no migrācijas: { tabula: Set('SELECT', 'INSERT', 'UPDATE', 'UPDATE(status)', …) }
  const grants24 = () => {
    const out = {};
    for (const m of rd24('supabase/grants-1-tables.sql').matchAll(new RegExp('^grant ([a-z, ()]+?) +on public\\.([a-z_]+) +to authenticated;', 'gm'))) {
      const set = out[m[2]] || (out[m[2]] = new Set());
      for (const a of m[1].split(',')) set.add(a.trim().toUpperCase().split(' ').join(''));
    }
    return out;
  };
  // Lietotnes tiešie REST izsaukumi: rides.js (_rest), auth.js / traffic-gl.js (rest/v1/…), ride-pay ar lietotāja JWT (db)
  const uses24 = () => {
    const out = [];
    const add = (t, act, where) => out.push({ t, act, where });
    const scan = (file, call) => {
      let upVar = null;   // const up = { headers: { Prefer: 'resolution=merge-duplicates…' } } → … { ...up, body } ir upsert
      for (const line of rd24(file).split('\n')) {
        if (line.includes('merge-duplicates')) upVar = (line.match(new RegExp('const ([a-zA-Z_]+) =')) || [])[1] || upVar;
        for (const m of line.matchAll(new RegExp(call + '([a-z_]+)[?`\'"]', 'g'))) {
          if (m[1] === 'rpc') continue;
          const meth = (line.match(new RegExp("method: '([A-Z]+)'")) || [])[1] || (line.includes('body:') ? 'POST' : 'GET');
          const act = { GET: 'SELECT', POST: 'INSERT', PATCH: 'UPDATE', DELETE: 'DELETE' }[meth];
          add(m[1], act, file);
          if (meth === 'POST' && (line.includes('merge-duplicates') || (upVar && line.includes('...' + upVar)))) add(m[1], 'UPDATE', file);
          if (meth === 'PATCH') add(m[1], 'PATCH:' + line.slice(line.indexOf('body:')), file);
          for (const e of line.matchAll(new RegExp('[a-z_]+:([a-z_]+)\\(', 'g'))) add(e[1], 'SELECT', file + ' (embed)');
        }
      }
    };
    scan('rides.js', '_rest\\(\\s*[`\'"]');
    scan('auth.js', 'rest/v1/');
    scan('traffic-gl.js', 'rest/v1/');
    scan('supabase/functions/ride-pay/index.ts', '\\bdb\\(\\s*[`\'"]');
    return out;
  };
  test('B24: katram lietotnes tiešajam tabulas izsaukumam ir tiesības (citādi — „permission denied” produkcijā)', () => {
    const g = grants24(), u = uses24();
    ok(u.length >= 25, 'atrasti izsaukumi: ' + u.length);
    for (const x of u) {
      if (x.act.startsWith('PATCH:')) {
        const fields = [...x.act.matchAll(new RegExp('([a-z_]+):', 'g'))].map(m => m[1]).filter(f => f !== 'body' && f !== 'JSON');
        const set = g[x.t] || new Set();
        ok(set.has('UPDATE') || fields.every(f => set.has('UPDATE(' + f.toUpperCase() + ')') || set.has('UPDATE(' + f + ')')),
          x.where + ': ' + x.t + ' PATCH laukiem ' + fields.join(',') + ' nav UPDATE tiesību');
        continue;
      }
      if (x.act === 'UPDATE') {
        const set = g[x.t] || new Set();
        ok(set.has('UPDATE') || [...set].some(a => a.startsWith('UPDATE(')), x.where + ': ' + x.t + ' UPDATE');
        continue;
      }
      ok((g[x.t] || new Set()).has(x.act), x.where + ': ' + x.t + ' ' + x.act + ' — nav grants-1-tables.sql');
    }
  });
  test('B24: tiesības nav plašākas par lietoto (katrai piešķirtajai darbībai ir izmantotājs)', () => {
    const g = grants24(), u = uses24();
    // ride_payments SELECT un driver_accounts DELETE lieto ride-pay; ride_offers UPDATE(status) — rides.js PATCH
    for (const [t, set] of Object.entries(g)) for (const a of set) {
      const base = a.startsWith('UPDATE') ? 'UPDATE' : a;
      ok(u.some(x => x.t === t && (x.act === base || (base === 'UPDATE' && x.act.startsWith('PATCH:')))), t + ' ' + a + ' — neviens neizmanto (noņem)');
    }
    eq(Object.keys(g).sort().join(','), 'contacts,driver_accounts,profiles,ride_messages,ride_offers,ride_payments,ride_ratings,ride_requests,user_consents,user_reports', 'tabulas');
  });
  test('B24: migrācija — viss nost, anon nekas, jaunām tabulām automātiski nekas; ORDER, testi, dokumentācija', () => {
    const q = rd24('supabase/grants-1-tables.sql');
    ok(q.includes('revoke all on all tables in schema public from anon, authenticated;'), 'viss nost');
    ok(q.includes('alter default privileges in schema public revoke all on tables from anon, authenticated;'), 'jaunām tabulām');
    ok(!q.split('\n').some(l => l.startsWith('grant ') && (l.includes(' anon') || l.includes('truncate') || l.includes('references') || l.includes('trigger'))), 'anon / TRUNCATE / REFERENCES / TRIGGER netiek doti');
    ok(q.indexOf('cz_migration_begin(38') > 0 && q.indexOf('cz_migration_done(38') > q.indexOf('revoke all on all tables'), 'migrāciju uzskaite');
    ok(rd24('supabase/ORDER.txt').split('\n').includes('38 grants-1-tables.sql'), 'ORDER.txt: 38');
    ok(rd24('supabase/MIGRATIONS.md').includes('| 38 | grants-1-tables.sql |'), 'MIGRATIONS.md');
    const sh = rd24('tests/run-sql.sh');
    ok(sh.includes('s:grants-1-tables.sql s:grants-1-tables.sql') && sh.includes('t:grants-test.sql') && sh.includes('rides-trip-test.sql rides-checkout-test.sql grants-test.sql; do run_test'), 'SQL testi (arī gala datubāzē)');
    const gen = rd24('tests/gen-status.sh');
    ok(gen.includes("'TRUNCATE', 'REFERENCES', 'TRIGGER'") && gen.includes('exp_cacl') && gen.includes('jauna tabula ar lietotnes tiesībām'), 'status.sql pārbauda arī TRUNCATE, kolonnas un jaunas tabulas');
    ok(rd24('supabase/status.sql').includes("('reports', 'authenticated', 'TRUNCATE', false)"), 'status.sql ģenerēts ar jaunajām pārbaudēm');
  });
}
// ---------- Valodas logs iPhone (29.11.2026): pārklājuma fons to nedrīkst padarīt „inert” ----------
{
  const fsL = require('fs'), pathL = require('path'), rdL = f => fsL.readFileSync(pathL.join(__dirname, '..', f), 'utf8');
  test('B20 labojums: valodas logs vienmēr virs pārklājumiem un nekad „inert” (sheets.js izlaiž data-cz-top)', () => {
    const sh = rdL('sheets.js'), i = rdL('i18n.js');
    ok(sh.includes("if (sib.hasAttribute('data-cz-top')) continue;") && sh.indexOf("data-cz-top") < sh.indexOf("sib.inert = true"), 'sheets.js izlaiž slāni virs pārklājumiem');
    ok(i.includes("box.setAttribute('data-cz-top', '')") && i.includes("attributeFilter: ['inert', 'aria-hidden']"), 'i18n.js: logs atzīmēts un atjauno sevi');
    ok(rdL('tests/map-smoke.js').includes('L.reopen'), 'kartes dūmu tests atkārto iPhone secību');
  });
}
// ---------- Tarifs licencētiem pārvadātājiem (supabase/fares-1-tariff.sql, 29.11.2026) ----------
{
  const fsT = require('fs'), pathT = require('path'), rdT = f => fsT.readFileSync(pathT.join(__dirname, '..', f), 'utf8');
  const RT = require(pathT.join(__dirname, '..', 'rides.js'));
  test('Tarifs: JS formula = SQL formula (tests/fares-test.sql skaitļi)', () => {
    eq(RT.rideTariffQuote(10, 20).total, 900, '10 km / 20 min = 9,00 €');
    eq(RT.rideTariffQuote(0.5, 1).total, 250, 'mazākā cena 2,50 €');
    eq(RT.rideTariffQuote(900, 700).total, 30000, 'ne vairāk par 300 €');
    eq(RT.rideTariffQuote(44, 45).total, 2975, 'Rīga → Jelgava pa maršrutu 44 km / 45 min = 29,75 €');
    const e = RT.rideTripEstimate({ from_lat: 56.9496, from_lng: 24.1052, to_lat: 56.6511, to_lng: 23.7214 });
    ok(e.km >= 48 && e.km <= 55 && e.min >= 55 && e.min <= 66, 'bez maršruta — kā SQL ride_trip_estimate: ' + JSON.stringify(e));
    eq(JSON.stringify(RT.rideTripEstimate({ from_lat: 56.9, from_lng: 24.1, to_lat: 56.9, to_lng: 24.2, route_m: 12345, route_s: 1260 })), '{"km":12.3,"min":21}', 'ar maršrutu');
    const q = rdT('supabase/fares-1-tariff.sql');
    ok(q.includes("values ('default', 100, 50, 15, 250)") && JSON.stringify(RT.RIDE_TARIFF_DEFAULT) === '{"base":100,"per_km":50,"per_min":15,"min":250}', 'noklusējuma tarifs sakrīt');
    ok(q.includes('least(k, 10) * 2 + greatest(k - 10, 0)') && rdT('rides.js').includes('Math.min(km, 10) * 2 + Math.max(km - 10, 0)'), 'aptuvenā laika formula abās vietās');
    eq(RT.rideFareText(RT.rideTariffQuote(10, 20)), '1,00 € + 10 km × 0,50 € + 20 min × 0,15 €', 'sadalījums');
    ok(RT.rideFareText(RT.rideTariffQuote(0.5, 1)).includes('(mazākā cena 2,50 €)'), 'mazākā cena sadalījumā');
  });
  test('Tarifs: lietotne — licencētam cena pēc tarifa (bez ievades), citiem izdevumu griesti; licences kartīte; admin cilne', () => {
    const ui = rdT('rides-ui.js');
    ok(ui.includes("const cents = fare || !pay.ok ? null : rideParsePrice(price.value);"), 'licencētam summu neievada (cenu nosaka datubāze); K6 — bez maksas ārpus pārbaudītām valstīm');
    ok(ui.includes('function ridesLicenceCard()') && ui.includes("rides.store.licenceSubmit(c.value, pn.value, pl.value)"), 'licences forma');
    ok(ui.includes('Object.assign(req, await ridesRouteFor(f, t));'), 'pieprasījumam pievieno maršruta km un laiku');
    ok(ui.includes('ridesFareNote(o)'), 'pasažieris redz sadalījumu un „Licencēts pārvadātājs”');
    const a = rdT('admin.js'), ah = rdT('admin.html');
    ok(a.includes("admRpc('admin_driver_licence_review'") && ah.includes('id="admDrivers"') && ah.includes('data-tab="drivers"'), 'admin.html — Šoferi');
    ok(rdT('supabase/functions/ride-pay/index.ts').includes("o.fare?.kind === 'tariff' ? 'Brauciens' : 'Kopbrauciens'"), 'Stripe produkta nosaukums');
    // Īpašnieka lēmums 29.11.2026: lietotājiem (šoferiem, pasažieriem) lietotnes komisiju nerāda — tā ir tikai noteikumos (5. p.)
    ok(!ui.includes('tu saņem cenu mīnus') && !ui.includes('ar karti tu saņem') && !ui.includes('lietotnes komisija atgriezta')
      && !ui.includes('pirms lietotnes komisijas'), 'komisija lietotāju skatos netiek rādīta');
    ok(rdT('terms.html').includes('lietotne ietur 10 % komisiju'), 'noteikumos komisija paliek (atklātība)');
  });
}
// ---------- ☰ izvēlne, iestatījumi pa sadaļām, tumšais režīms pēc saules (29.11.2026) ----------
{
  const fsM = require('fs'), pathM = require('path'), rdM = f => fsM.readFileSync(pathM.join(__dirname, '..', f), 'utf8');
  const TH = require(pathM.join(__dirname, '..', 'theme.js'));
  const hm = d => d ? d.toLocaleTimeString('lv-LV', { timeZone: 'Europe/Riga', hour: '2-digit', minute: '2-digit' }) : '—';
  const mins = s => { const [h, m] = s.split(':').map(Number); return h * 60 + m; };
  test('Tumšais režīms: saullēkts / saulriets Rīgā ±4 min (zināmās vērtības)', () => {
    for (const [d, rise, set] of [['2026-12-21T10:00:00Z', '09:00', '15:44'], ['2026-06-21T10:00:00Z', '04:28', '22:22'], ['2026-03-20T10:00:00Z', '06:26', '18:37']]) {
      const s = TH.sunTimes(new Date(d), 56.95, 24.11);
      ok(Math.abs(mins(hm(s.rise)) - mins(rise)) <= 4 && Math.abs(mins(hm(s.set)) - mins(set)) <= 4, d.slice(0, 10) + ': ' + hm(s.rise) + '–' + hm(s.set) + ' (gaidīts ' + rise + '–' + set + ')');
    }
  });
  test('Tumšais režīms: pēc saules / gaišs / tumšs / kā telefonā', () => {
    const at = (iso, lat = 56.95, lng = 24.11) => ({ date: new Date(iso), lat, lng });
    eq(TH.resolve('auto', at('2026-11-29T13:00:00Z')), 'light', '29.11. 15:00 Rīgā — vēl gaišs (saulriets ~15:51)');
    eq(TH.resolve('auto', at('2026-11-29T14:30:00Z')), 'dark', '29.11. 16:30 — jau tumšs');
    eq(TH.resolve('auto', at('2026-06-21T18:30:00Z')), 'light', 'vasarā 21:30 vēl gaišs (saulriets 22:22)');
    eq(TH.resolve('auto', at('2026-06-21T20:40:00Z')), 'dark', 'vasarā 23:40 tumšs');
    eq(TH.resolve('auto', at('2026-11-29T13:00:00Z', 34.05, -118.24)), 'dark', 'citā pasaules malā — pēc tās vietas saules (Losandželosā 05:00 tumšs)');
    eq(TH.resolve('auto', { date: new Date('2026-11-29T14:30:00Z') }), 'dark', 'bez vietas — Rīga');
    eq(TH.resolve('dark', at('2026-06-21T10:00:00Z')), 'dark'); eq(TH.resolve('light', at('2026-12-21T22:00:00Z')), 'light');
    eq(TH.resolve('system', { systemDark: true }), 'dark'); eq(TH.resolve('system', { systemDark: false }), 'light');
    eq(TH.resolve('nezināms', at('2026-11-29T14:30:00Z')), 'dark', 'nezināma izvēle → pēc saules');
  });
  test('Tumšais režīms: visai lietotnei (CSS pēc data-theme, nevis tikai telefona), karte seko, bez zibsnīšanas', () => {
    const css = rdM('style-gl.css'), h = rdM('index.html'), app = czAppSrc();
    ok(!css.includes('prefers-color-scheme: dark') && css.includes(':root[data-theme="dark"] {'), 'style-gl.css — tumšie mainīgie pēc data-theme');
    ok(h.indexOf('<script src="theme.js') < h.indexOf('style-gl.css') && !h.slice(h.indexOf('<script src="theme.js'), h.indexOf('</script>', h.indexOf('<script src="theme.js'))).includes('defer'), 'theme.js — sinhroni <head>, pirms CSS');
    ok(app.includes("window.addEventListener('cz-theme', e => {") && app.includes('if (map) applyBasemap(t);'), 'kartes stils mainās līdzi');
    ok(app.includes('czTheme.setLocation(lat, lng)') && rdM('theme.js').includes('Math.round(lat * 10) / 10'), 'saules vieta no GPS, noapaļota ~10 km');
    ok(rdM('theme.js').includes('setInterval(() => api.refresh(), 60000)'), 'saulrietā pārslēdzas pats (reizi minūtē)');
  });
  test('Kartes skats: 3D / Auto / 2D, ziemeļi augšā, automātiska tālummaiņa (followCamera)', () => {
    const app = czAppSrc(), fc = app.slice(app.indexOf('function camOpts('), app.indexOf('\n}\n', app.indexOf('function followCamera(')));   // 02.12: kameras iestatījumi — camOpts (arī navigācijas kadriem)
    ok(fc.includes("const tilt = cam.view === '3d' || (cam.view === 'auto' && driving);") && fc.includes('pitch: tilt ? 55 : 0'), '3D vienmēr, Auto — braucot, 2D — nekad');
    ok(fc.includes('bearing: cam.northUp ? 0 :'), 'ziemeļi augšā');
    ok(fc.includes('zoom: driving && cam.autoZoom ?'), 'automātiska tālummaiņa izslēdzama');
    let clock = 1e6;   // gala pārskats: czCamPrefs nolasa ≤ 1 reizi sekundē — pulkstenis testā
    const ctx = { localStorage: { s: {}, getItem(k) { return this.s[k] ?? null; }, setItem(k, v) { this.s[k] = v; } }, window: { dispatchEvent() {} }, CustomEvent: class {}, Date: { now: () => clock } };
    const vm = require('vm'); vm.runInNewContext(rdM('menu.js') + '\n;this.out = czCamPrefs();', ctx);
    eq(JSON.stringify(ctx.out), '{"view":"auto","northUp":false,"autoZoom":true}', 'noklusējums kā līdz šim');
    ctx.localStorage.s['cz.mapView'] = '"2d"'; ctx.localStorage.s['cz.northUp'] = 'true'; ctx.localStorage.s['cz.autoZoom'] = 'false';
    clock += 1001;
    vm.runInNewContext('this.out = czCamPrefs();', ctx);
    eq(JSON.stringify(ctx.out), '{"view":"2d","northUp":true,"autoZoom":false}', 'saglabātās izvēles');
    ctx.localStorage.s['cz.mapView'] = '"xyz"'; clock += 1001; vm.runInNewContext('this.out = czCamPrefs();', ctx); eq(ctx.out.view, 'auto', 'nederīgs → Auto');
  });
  test('☰ izvēlne: tās pašas pogas kā kartē, aizveras pirms atvēršanas, sheets.js zina, punkts kad brīdinājumi izslēgti', () => {
    const m = rdM('menu.js'), sh = rdM('sheets.js');
    ok(m.includes("for (const b of d.querySelectorAll('[data-go]')) b.addEventListener('click', () => czMenuGo(b.dataset.go));") && m.includes('setTimeout(() => t.click(), 0)'), 'nospiež īsto pogu (slinkā ielāde strādā)');
    ok(sh.includes("menuDrawer:  ['modal',   'menuClose',     'menuBtn']"), 'sheets.js: modāls, Esc aizver, fokuss atpakaļ uz ☰');
    ok(sh.includes("[opener, fallback, document.getElementById('menuBtn')]"), 'aizverot iestatījumus fokuss uz ☰ (poga izvēlnē ir paslēpta)');
    ok(m.includes("new MutationObserver(() => { if (sh.hidden) czSetPage('main'); })"), 'iestatījumi vienmēr atveras galvenajā lapā');
    ok(m.includes('new MutationObserver(copy).observe(bal'), 'monētas izvēlnē = Garāžas pogā');
  });
}
// ---------- 04.12.2026: Garāža — dienas veikals (shop.js, supabase/shop-1-daily.sql Nr. 49) ----------
{
  const rdS = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  const cS = vm.createContext({ console, Math, Map, Set, JSON, Number, String, Array, Object, Date, Intl, encodeURIComponent, Uint8Array,
    crypto: require('crypto').webcrypto, localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, setTimeout, clearTimeout });
  for (const f of ['skins.js', 'garage.js', 'shop.js']) vm.runInContext(rdS(f).replace(/if \(typeof module[\s\S]*$/m, ''), cS);
  const gS = n => vm.runInContext(n, cS);
  test('Veikals: taimeris HH:MM:SS, kartes stāvokļi (Pirkt / Trūkst / Pieder / Vajag kontu), Garāžā „Šodien veikalā” / „Gaidi”', () => {
    const clock = gS('shopClock');
    eq(clock(0), '00:00:00'); eq(clock(3725000), '01:02:05'); eq(clock(-5000), '00:00:00'); eq(clock(86399999), '23:59:59');
    const st = gS('shopCardState'), sk = { id: 'bear-karalis', price: 400 };
    eq(st(sk, { can_spend: true, balance: 500, owned: [] }), 'buy');
    eq(st(sk, { can_spend: true, balance: 100, owned: [] }), 'short');
    eq(st(sk, { can_spend: true, balance: 0, owned: ['bear-karalis'] }), 'owned');
    eq(st(sk, { can_spend: false, balance: 9999, owned: [] }), 'account', 'anonīms — vajag kontu');
    const gc = gS('garageCardState'), sh = { featured: { id: 'aurora' }, items: [{ id: 'bear-karalis' }] };
    eq(gc(sk, { balance: 9999, owned: [] }, sh), 'inshop', 'šodien veikalā');
    eq(gc({ id: 'chef', price: 200 }, { balance: 9999, owned: [] }, sh), 'wait', 'nav šodien — gaidi (pirkt Garāžā nevar)');
    eq(gc({ id: 'chef', price: 200 }, { balance: 9999, owned: ['chef'], equipped: 'chef' }, sh), 'equipped', 'savējais — kā līdz šim');
    eq(gc({ id: 'chef', price: 200 }, { balance: 9999, owned: [] }, null), 'buy', 'serveris bez Nr. 49 — pirkšana Garāžā kā līdz šim');
    ok(gS('shopInOffer')(sh, 'aurora') && !gS('shopInOffer')(sh, 'chef'));
  });
  test('Veikals: braucot visa Garāža slēgta (≥ 10 km/h), atveras < 5 km/h pēc 3 s; pirkums — viens request_id arī atkārtojumos', () => {
    const mv = gS('shopMovingUpdate'), S = gS('shop');
    S.moving = false; S.slowSince = 0;
    mv(12, 0); ok(S.moving, '12 km/h — slēgts');
    mv(7, 1000); ok(S.moving, '7 km/h — vēl slēgts (histerēze)');
    mv(3, 2000); mv(3, 4500); ok(S.moving, '< 5 km/h tikai 2,5 s — vēl slēgts');
    mv(3, 5000); ok(!S.moving, '< 5 km/h 3 s — atvērts');
    mv(9, 6000); ok(!S.moving, '9 km/h no stāvēšanas — atvērts (slēdz no 10)');
    ok(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(gS('shopUuid')()), 'request_id — UUID v4');
    const js = rdS('shop.js'), html = rdS('index.html');
    const buy = js.slice(js.indexOf('async function shopBuy('), js.indexOf('// ---------- Cilnes'));
    ok(buy.indexOf('const rid = shopUuid();') < buy.indexOf('for (let i = 0; i < 3; i++)') && buy.includes('await api.shopBuy(s.id, rid)')
      && buy.includes("if (e.code !== 'network') break;"), 'atkārtojumi tikai tīkla kļūdai un ar to pašu id');
    ok(js.includes('b.disabled = shop.busy || shop.offline || shop.moving;'), 'kamēr sūta / bez interneta / braucot — pogas izslēgtas');
    ok(html.includes('<div id="garageMoving" class="gr-moving" role="status" hidden>') && html.includes('id="grTabShop"') && html.includes('id="garagePane"')
      && html.includes('<span id="garageNew" class="garage-new" hidden>Jauns</span>'), 'cilnes, slēgšana braucot, „Jauns” uz pogas');
    ok(js.includes('sp.hidden = locked || shop.tab !== \'shop\';') && js.includes('gp.hidden = locked || shop.tab !== \'garage\';'), 'braucot — abas cilnes paslēptas');
    ok(html.indexOf('src="shop.js?v=') > 0 && html.indexOf('src="shop.js?v=') < html.indexOf('src="garage.js?v='), 'shop.js ielādējas pirms garage.js');
  });
  test('Veikals: visā pasaulē — josla no ierīces (Intl), taimeris pēc servera next_at, bez Rīgas laika; teksti EN / RU', () => {
    const js = rdS('shop.js'), api = rdS('reports.js');
    ok(js.includes('Intl.DateTimeFormat().resolvedOptions().timeZone') && js.includes('Date.parse(shop.data.next_at) - shopNow()'), 'josla — ierīces, laiks — servera');
    ok(!js.includes('Europe/Riga') && !js.includes('getTimezoneOffset'), 'klientā nav fiksētas joslas vai nobīdes');
    ok(api.includes("shopGet(tz, loc) {") && api.includes("a.p_lat = loc.lat; a.p_lng = loc.lng;") && api.includes("this._rpc('shop_buy', { p_skin: skin, p_request: requestId }, { account: true })")
      && api.includes("streakCheckin() { return this._rpc('streak_checkin', {}, { account: true }); }"), 'API: shop_get / shop_buy / streak_checkin');
    ok(js.includes('if (!api || !api.streakCheckin || shop.ok === false || !a || !a.hasSession || !a.hasSession()) return;'), 'kontu tikai sērijas dēļ neveido');
    const LV = /[āčēģīķļņšūžĀČĒĢĪĶĻŅŠŪŽ]/;
    const keys = ['Veikals', 'Jauns', 'Jauns piedāvājums pēc {*}', 'Dienas pēc kārtas: {*}', 'Šodien +{*}', 'Šodien +{*} ✓', 'Trūkst {*}', '✓ Tev jau pieder',
      'Gaidi veikalā', 'Šodien veikalā', 'Garāža pieejama stāvot', 'Leģendārs', 'Dienas izceltais', 'Šis tēls šodien vairs nav veikalā.',
      'Bez savienojuma — pirkt nevar.', 'Dienas pēc kārtas: {*} · +{*} monētas'];
    for (const lang of ['en', 'ru']) {
      const w = {}; vm.runInNewContext(rdS('i18n-' + lang + '.js'), { window: w });
      const d = w.CZ_I18N[lang];
      eq(keys.filter(k => !d[k] || LV.test(d[k])).join(' | '), '', lang + ': veikala teksti tulkoti');
    }
  });
}
// ---------- Navigācija 02.12.2026: manevru veids (teksts = bulta), valodas, pakāpeniski brīdinājumi, paredzēšana ----------
{
  const NV = require('../nav.js'), NG = require('../nav-guide.js');
  const TYPES = ['turn', 'continue', 'new name', 'fork', 'merge', 'on ramp', 'off ramp', 'end of road', 'roundabout', 'rotary', 'exit roundabout', 'notification', 'depart', 'arrive'];
  const MODS = ['', 'straight', 'slight left', 'left', 'sharp left', 'uturn', 'sharp right', 'right', 'slight right'];
  const steps = [];
  for (const type of TYPES) for (const modifier of MODS) for (const name of ['', 'Anniņmuižas bulvāris']) steps.push({ maneuver: { type, modifier, exit: type.includes('round') || type.includes('rotary') ? 2 : undefined }, name });
  test('Navigācija 02.12: teksts un bulta no viena manevra veida — visas OSRM kombinācijas (arī continue + uturn)', () => {
    const want = { uturn: /^Apgriezies/, straight: /^(Turpini|Turies) taisni/, arrive: /^Galamērķis$/, depart: /^(Sāc braucienu|Dodies ceļā)/, roundabout: /^(Aplī|Brauc pa apli)/ };
    for (const st of steps) {
      const k = NV.navManeuverKind(st), t = NV.maneuverText(st), ic = NV.maneuverIcon(st);
      if (want[k]) ok(want[k].test(t), `${st.maneuver.type}/${st.maneuver.modifier}: ${k} → ${t}`);
      else ok(t.includes(k.endsWith('left') ? ' pa kreisi' : ' pa labi'), `${st.maneuver.type}/${st.maneuver.modifier}: puse ${k} → ${t}`);
      const dk = (ic.match(/data-kind="([^"]+)"/) || [])[1];
      if (dk) eq(dk, k, 'bulta = teksts: ' + st.maneuver.type + '/' + st.maneuver.modifier);
      else ok(['uturn', 'roundabout', 'arrive'].includes(k), 'īpašā bulta tikai U / aplis / galamērķis: ' + k);
    }
    // Īsts OSRM gadījums (Rīga, Kurzemes prospekts, 02.12.2026): continue + uturn
    const ku = { maneuver: { type: 'continue', modifier: 'uturn', bearing_before: 85, bearing_after: 268 }, name: 'Kurzemes prospekts' };
    eq(NV.maneuverText(ku), 'Apgriezies: Kurzemes prospekts'); ok(!NV.maneuverIcon(ku).includes('data-kind') && NV.maneuverIcon(ku).includes('M30 44V20a10'), 'U bulta');
    // Modifikators pret ģeometriju: „taisni”, bet ceļš griežas 110° pa kreisi → pa kreisi
    eq(NV.navManeuverKind({ maneuver: { type: 'new name', modifier: 'straight', bearing_before: 270, bearing_after: 160 } }), 'left');
    eq(NV.navManeuverKind({ maneuver: { type: 'turn', modifier: 'right', bearing_before: 0, bearing_after: 85 } }), 'right', 'saskan — nemaina');
    eq(NV.navManeuverKind({ maneuver: { type: 'fork', modifier: 'slight left', bearing_before: 0, bearing_after: 5 } }), 'slight-left', 'atzarojumam ģeometrija nemaina');
  });
  test('Navigācija 02.12: visi navigācijas teksti angliski un krieviski — bez latviešu vārdiem (izņemot ielu)', () => {
    const vmN = require('vm'), rdN = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
    const wN = { CZ_I18N_TEST: true }; vmN.runInNewContext(rdN('i18n.js'), { window: wN, globalThis: wN });
    const { czI18nMake } = wN.CZ_I18N_API;
    const dict20 = lang => { const w = {}; vmN.runInNewContext(rdN('i18n-' + lang + '.js'), { window: w }); return w.CZ_I18N[lang]; };
    const LV = /[āčēģīķļņšūžĀČĒĢĪĶĻŅŠŪŽ]|\b(pa kreisi|pa labi|taisni|Pagriezies|Turpini|Apgriezies|Tagad|Pēc)\b/;
    const texts = new Set(['Turpini taisni', 'Pēc tam', 'Tagad', 'Esi klāt!', 'Galamērķis sasniegts', 'Galamērķis']);
    for (const st of steps) texts.add(NV.maneuverText(st));
    const al = fs.readFileSync(path.join(__dirname, '..', 'alerts.js'), 'utf8');
    for (const m of al.matchAll(/label: '([^']+)'/g)) texts.add(m[1]);
    for (const lang of ['en', 'ru']) {
      const tr = czI18nMake(dict20(lang)).tr, bad = [];
      for (const t of texts) {
        const out = tr(t), core = out.replace(/: Anniņmuižas bulvāris$/, '');
        if (LV.test(core)) bad.push(t + ' → ' + out);
      }
      eq(bad.join(' | '), '', lang + ': netulkoti navigācijas teksti');
      ok(tr('Pēc 80 m') !== 'Pēc 80 m', lang + ': „Pēc {*}” (brīdinājumu kartīte)');
    }
  });
  test('Navigācija 02.12: brīdinājumu robežas no data/nav-cues.json — pilsēta / ārpus / šoseja, laiks × ātrums, jūdzes, histerēze', () => {
    const raw = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'nav-cues.json'), 'utf8'));
    const cfg = NG.navCuesPrepare(raw, false), imp = NG.navCuesPrepare(raw, true);
    for (const [n, p] of Object.entries(cfg.profiles)) {
      ok(p.prepare.m > p.turnIn.m && p.turnIn.m > p.now.m && p.now.m >= raw.minNowM && p.prepare.s > p.turnIn.s && p.turnIn.s > p.now.s, n + ': robežas dilst');
      ok(p.zoomTurn >= 16 && p.zoomTurn <= 18.5, n + ': auto-zoom');
      ok(imp.profiles[n].prepare.m > imp.profiles[n].turnIn.m && imp.profiles[n].turnIn.m > imp.profiles[n].now.m, n + ': jūdzēs arī dilst');
    }
    ok(cfg.profiles.urban.prepare.m < cfg.profiles.rural.prepare.m && cfg.profiles.rural.prepare.m < cfg.profiles.highway.prepare.m, 'ātrākā ceļā — agrāk');
    eq(Math.round(imp.profiles.urban.turnIn.m), 183, '600 ft'); eq(Math.round(imp.profiles.highway.prepare.m), 2012, '1,25 mi');
    eq(NG.navCueProfile(cfg, { limitKmh: 50, speedKmh: 45 }), 'urban'); eq(NG.navCueProfile(cfg, { limitKmh: 90, speedKmh: 80 }), 'rural');
    eq(NG.navCueProfile(cfg, { limitKmh: 110 }), 'highway'); eq(NG.navCueProfile(cfg, { classes: ['motorway'] }), 'highway'); eq(NG.navCueProfile(cfg, { speedKmh: 100 }), 'highway', 'ātrums bez zīmes');
    let th = NG.navCueThresholds(cfg, 'urban', 50 / 3.6);
    eq(th.prepare, 600); eq(th.turnIn, 180); ok(Math.abs(th.now - 4 * 50 / 3.6) < 1e-9, 'tagad: 4 s pie 50 km/h (56 m) > 40 m');
    th = NG.navCueThresholds(cfg, 'urban', 70 / 3.6);
    ok(Math.abs(th.prepare - 35 * 70 / 3.6) < 1e-9, 'ātrāk par tipisko — pēc laika (35 s)');
    th = NG.navCueThresholds(cfg, 'urban', 50 / 3.6);
    const seq = [1600, 900, 600, 400, 180, 100, 40, 10].map(d => NG.navCuePhase(d, th, 'far'));
    eq(seq.join(), 'far,far,prepare,prepare,turnIn,turnIn,now,now', 'tālu → 1. → 2. → tagad');
    eq(NG.navCuePhase(195, th, 'turnIn', 0.1), 'turnIn', 'histerēze: GPS svārstība +15 m neatgriež');
    eq(NG.navCuePhase(260, th, 'turnIn', 0.1), 'prepare', 'pēc pārrēķina — atgriežas');
  });
  test('Navigācija 02.12: nākamais nozīmīgais manevrs (taisni izlaiž) un paredzētā vieta pēc ātruma un laika', () => {
    const mk = (at, type, modifier) => ({ maneuver: { type, modifier }, _start: at, name: '' });
    const route = { cum: Array.from({ length: 3001 }, (_, i) => i), steps: [mk(0, 'depart'), mk(500, 'new name', 'straight'), mk(1600, 'turn', 'left'), mk(2200, 'continue', 'uturn'), mk(3000, 'arrive')] };
    let n = NG.navNextSignificant(route, 100);
    eq(NV.navDist(180), '180 m'); eq(NV.navDist(130), '130 m'); eq(NV.navDist(260), '250 m');
    eq(n.toNext, 1500, 'ielas nosaukuma maiņa (taisni) izlaista'); eq(n.step.maneuver.modifier, 'left'); eq(n.then.maneuver.modifier, 'uturn');
    n = NG.navNextSignificant(route, 2500); eq(n.step.maneuver.type, 'arrive');
    const cfg = { predict: { maxAheadS: 2.5, minSpeedMs: 0.8 } };
    eq(NG.navPredictAlong({ along: 100, t: 1000, v: 14 }, 2000, cfg), 114, '1 s pēc punkta — +14 m');
    eq(NG.navPredictAlong({ along: 100, t: 1000, v: 14 }, 9000, cfg), 135, 'ne vairāk par 2,5 s');
    eq(NG.navPredictAlong({ along: 100, t: 1000, v: 0.3 }, 3000, cfg), 100, 'stāvot — neparedz');
    const ng = fs.readFileSync(path.join(__dirname, '..', 'nav-guide.js'), 'utf8'), app = czAppSrc();
    ok(app.includes('maximumAge: 0') && !app.includes('maximumAge: 1000'), 'GPS: nekad vecs punkts');
    ok(app.includes('c.accuracy, pos.timestamp, !dev && est != null);') && app.includes('navGuideFix(loc.along, fixTime, speedKmh, accuracy);'), 'punkta laiks → paredzēšana');
    ok(!app.includes('function navShow('), 'vecā 0,9 s animācija no vecās vietas — noņemta');
    ok(ng.includes("nbRender(banner, Object.assign({}, c, { prep: c.level === 'prep' && !c.passed }), phase);") && !ng.includes("'Tagad'") && !ng.includes("'Turpini taisni'"), 'kartīte: nav „Turpini taisni” loga; 2. posms — skaitlis līdz 10 m, nekad „Tagad” (nav-banner.js)');
    ok(ng.includes("window.CZ_PREVIEW !== true"), 'aizkaves rādītājs — tikai preview');
  });
}
// ---------- 08.12.2026: galamērķa „Meklēt” ar vienu spiedienu (iPhone LV / RU tastatūra — kompozīcija) ----------
{
  const { czSearchKeys, CZ_SEARCH_COMPOSE_WAIT_MS } = require('../search-keys.js');
  const mk = () => {
    let t = 0; const timers = [];
    const input = new EventTarget(); input.value = 'Brīvības iela 1';
    const form = new EventTarget(), got = [];
    czSearchKeys(input, form, q => got.push(q), { now: () => t, setTimeout: (f, ms) => { const o = { at: t + ms, f }; timers.push(o); return o; }, clearTimeout: o => { o.f = null; } });
    const ev = (type, props = {}) => { const e = new Event(type, { cancelable: true }); Object.assign(e, props); return e; };
    const tick = ms => { t += ms; for (const o of timers.splice(0)) { if (o.at <= t) { if (o.f) o.f(); } else timers.push(o); } };
    return { input, form, got, ev, tick, setT: v => { t = v; } };
  };
  test('08.12: „Meklēt” — viens spiediens (keydown Enter), submit tam pašam spiedienam netiek skaitīts otrreiz', () => {
    const m = mk();
    const k = m.ev('keydown', { key: 'Enter', keyCode: 13 });
    m.input.dispatchEvent(k);
    ok(k.defaultPrevented, 'Enter neiet tālāk');
    m.form.dispatchEvent(m.ev('submit'));
    eq(m.got.join('|'), 'Brīvības iela 1', 'vienreiz');
    m.tick(300); m.input.dispatchEvent(m.ev('keydown', { key: 'Enter', keyCode: 13 }));
    eq(m.got.length, 2, 'nākamais spiediens — atkal');
  });
  test('08.12: iPhone kompozīcija — pirmais „Search” apstiprina tekstu UN meklē (pēc compositionend vai īsas gaidīšanas)', () => {
    let m = mk();
    m.input.dispatchEvent(m.ev('compositionstart'));
    m.input.dispatchEvent(m.ev('keydown', { key: 'Enter', keyCode: 229, isComposing: true }));
    eq(m.got.length, 0, 'vēl kompozīcija');
    m.input.value = 'Brīvības iela 10';
    m.input.dispatchEvent(m.ev('compositionend'));
    m.tick(1);
    eq(m.got.join('|'), 'Brīvības iela 10', 'pēc apstiprināšanas — meklē ar apstiprināto tekstu');
    m.tick(CZ_SEARCH_COMPOSE_WAIT_MS + 10);
    eq(m.got.length, 1, 'gaidīšanas taimeris neizsauc otrreiz');
    m = mk();
    m.input.dispatchEvent(m.ev('keydown', { key: 'Enter', keyCode: 229 }));      // compositionend nepienāk
    m.tick(CZ_SEARCH_COMPOSE_WAIT_MS + 1);
    eq(m.got.length, 1, 'bez compositionend — pēc īsas gaidīšanas');
    m = mk();
    m.input.dispatchEvent(m.ev('compositionstart'));
    m.form.dispatchEvent(m.ev('submit'));
    m.input.dispatchEvent(m.ev('compositionend')); m.tick(1);
    eq(m.got.length, 1, 'submit kompozīcijas laikā — pēc tās');
  });
  test('08.12: laukā bez automātiskā labojuma; ieteikumi no 3 burtiem ar 300 ms aizturi; „Meklēt” rāda sarakstu; pieskāriens → maršruts', () => {
    const h = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8'), a = czAppSrc();
    ok(h.includes('enterkeyhint="search" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false"'), 'autocorrect / autocapitalize / spellcheck — izslēgti');
    ok(h.indexOf('src="search-keys.js?v=') > 0 && h.indexOf('src="search-keys.js?v=') < h.indexOf('src="app-gl.js?v='), 'search-keys.js pirms app-gl.js');
    ok(a.includes("if (q.length < 3) { $('results').hidden = true; return; }") && a.includes('searchTimer = setTimeout(() => runSearch(q, false), 300);'), 'ieteikumi rakstot: ≥ 3 burti, 300 ms');
    ok(a.includes("czSearchKeys(input, $('searchForm'), q => {") && !a.includes('if (enter && items.length) return selectDestination(items[0]);') && a.includes('showResults(lastResults); else runSearch(q, true);'), '„Meklēt” — saraksts (tie paši ieteikumi uzreiz)');
    ok(a.includes("btn.addEventListener('click', () => selectDestination(it));") && a.includes("$('results').addEventListener('pointerdown', e => { if (e.target.closest('button')) e.preventDefault(); });"), 'pieskāriens rezultātam — uzreiz maršruts (fokuss nepazūd pirms click)');
    ok(a.includes('const PHOTON_ENTER_WAIT_MS = 2000, PHOTON_TYPE_WAIT_MS = 3000, PHOTON_DOWN_MS = 60000;') && a.includes('try { ph = await photonTry(q, PHOTON_ENTER_WAIT_MS); } catch { ph = null; }')
      && a.includes("else { try { items = await searchNominatim(q, ph && ph.length ? Math.min(NOMINATIM_WITH_PHOTON_MS, searchLeft(t0)) : searchLeft(t0)); }"), 'Photon neatbild 2 s → „Meklēt” uzreiz Nominatim (saraksts); Photon atbildēja — Nominatim ≤ 3 s');
    ok(a.includes('const SEARCH_TOTAL_MS = 10000') && a.includes("'<li class=\"empty searching\" aria-live=\"polite\">Meklē…</li>'") && a.includes('() => fetchJson(url, {}, ms));'), 'V1: uzreiz „Meklē…”, „Meklēt” kopā ≤ 10 s');
    ok(fs.readFileSync(path.join(__dirname, '..', 'netguard.js'), 'utf8').includes("'nominatim.openstreetmap.org': { gap: 1100, conc: 1 }"), 'Nominatim ≤ 1 pieprasījums sekundē');
    const ni = vm.runInNewContext('(' + a.slice(a.indexOf('function nominatimItem('), a.indexOf('async function searchNominatim(')) + ')');
    const r1 = ni({ lat: '56.95', lon: '24.12', name: '', display_name: '11, Brīvības iela, Centrs, Rīga, Latvija', address: { house_number: '11', road: 'Brīvības iela', suburb: 'Centrs', city: 'Rīga' } });
    ok(r1.name === 'Brīvības iela 11' && r1.sub === 'Centrs, Rīga', 'Nominatim: „iela nr.”, rajons, pilsēta (nevis tikai „11”) — ' + JSON.stringify(r1));
    eq(ni({ lat: '1', lon: '2', display_name: 'Rimi, Brīvības iela, Rīga, Latvija' }).sub, 'Brīvības iela, Rīga', 'bez adreses detaļām — kā agrāk, bez valsts');
    ok(a.includes("'&bounded=0'") && a.includes('&addressdetails=1'), 'tuvākās vietas priekšā (viewbox, bounded=0)');
    ok(a.includes("'Ieteikumi šobrīd nav pieejami — nospied „Meklēt”, lai meklētu.'") && !a.includes('Meklēšanas serveris šobrīd neatbild — nospied'), 'rakstot — mierīga norāde, nevis „serveris neatbild”');
  });
}
// ---------- 09.12.2026: „Atrast tuvumā” vienmēr ātri ----------
test('09.12: vietas — nakts datu filtrs = Overpass vaicājums (placeCatsOf); osmium filtri aptver visas kategorijas', async () => {
  const P = require('../places.js');
  const T = await import(require('url').pathToFileURL(path.join(__dirname, '..', 'tools', 'build-osm-places.mjs')).href);
  const C = t => P.placeCatsOf(t).join();
  eq(C({ amenity: 'fuel' }), 'fuel');
  eq(C({ amenity: 'parking' }), 'parking'); eq(C({ amenity: 'parking', access: 'yes' }), 'parking');
  for (const a of ['private', 'no', 'customers']) eq(C({ amenity: 'parking', access: a }), '', 'stāvvieta access=' + a + ' — kā Overpass ["access"!~…]');
  eq(C({ amenity: 'fast_food' }), 'food'); eq(C({ amenity: 'cafe' }), 'coffee'); eq(C({ shop: 'convenience' }), 'grocery');
  eq(C({ amenity: 'hospital' }), 'medical'); eq(C({ amenity: 'hospital', emergency: 'yes' }), 'medical,crisis', 'slimnīca ar uzņemšanu — arī ārkārtas');
  eq(C({ social_facility: 'shelter' }), 'crisis'); eq(C({ amenity: 'police' }), 'crisis');
  eq(C({ leisure: 'park' }), '', 'parks bez nosaukuma — kā ["name"]'); eq(C({ leisure: 'park', name: 'Vērmanes dārzs' }), 'park');
  eq(C({ tourism: 'motel' }), 'hotel'); eq(C({ shop: 'hardware' }), 'shopping'); eq(C({ amenity: 'bench' }), '');
  // Katrs kategorijas vaicājums → filtrs; katra osmium izteiksme ir no vaicājuma (nekas netiek pazaudēts)
  const F = T.czPlaceFilters(), has = (k, v) => F.some(f => f.startsWith('nwr/' + k + '=') && f.split('=')[1].split(',').includes(v));
  for (const c of P.PLACE_CATEGORIES) for (const q of c.q) {
    const d = P.placeFilterParse(q)[0];
    for (const v of d.op === '=' ? [d.v] : /^\^\(([a-z_|]+)\)\$$/.exec(d.v)[1].split('|')) ok(has(d.k, v), c.id + ': osmium filtrā ' + d.k + '=' + v);
  }
  eq(Object.keys(P.PLACE_PHOTON_TAGS).sort().join(), P.PLACE_CATEGORIES.map(c => c.id).sort().join(), 'nakts datos visas PLACE_PHOTON_TAGS kategorijas');
});

test('09.12: vietas — nakts datu būvētājs (OSM XML → Overpass „out center tags”, faili pa 0,25° katrai kategorijai)', async () => {
  const S = await import(require('url').pathToFileURL(path.join(__dirname, '..', 'tools', 'build-osm-signs.mjs')).href);
  const T = await import(require('url').pathToFileURL(path.join(__dirname, '..', 'tools', 'build-osm-places.mjs')).href);
  const xml = `<?xml version='1.0' encoding='UTF-8'?>
<osm version="0.6">
  <node id="1" lat="56.95" lon="24.1">
    <tag k="amenity" v="fuel"/>
    <tag k="brand" v="Circle K"/>
    <tag k="opening_hours" v="24/7"/>
    <tag k="check_date:opening_hours" v="2026-05-02"/>
    <tag k="check_date:fee" v="2020-01-01"/>
    <tag k="note" v="iekšēja piezīme"/>
    <tag k="name:de" v="Tankstelle"/>
  </node>
  <node id="2" lat="56.96" lon="24.2"/>
  <node id="3" lat="56.97" lon="24.2"/>
  <node id="4" lat="56.97" lon="24.22"/>
  <node id="5" lat="56.96" lon="24.22"/>
  <node id="6" lat="57.1" lon="24.3"><tag k="amenity" v="parking"/><tag k="access" v="private"/></node>
  <node id="7" lat="56.9" lon="24.0"><tag k="amenity" v="bench"/></node>
  <way id="10">
    <nd ref="2"/>
    <nd ref="3"/>
    <nd ref="4"/>
    <nd ref="5"/>
    <nd ref="2"/>
    <tag k="amenity" v="parking"/>
    <tag k="fee" v="yes"/>
    <tag k="capacity" v="40"/>
  </way>
  <way id="11">
    <nd ref="2"/>
    <nd ref="3"/>
    <nd ref="4"/>
    <nd ref="2"/>
  </way>
  <relation id="20">
    <member type="way" ref="11" role="outer"/>
    <tag k="type" v="multipolygon"/>
    <tag k="leisure" v="park"/>
    <tag k="name" v="Parks"/>
  </relation>
</osm>`;
  const els = await S.czReadOsmXml(xml.split('\n'), (type, t) => require('../places.js').placeCatsOf(t).length > 0, T.PLACE_DROP_TAG);
  eq(els.map(e => e.type + e.id).sort().join(), 'node1,relation20,way10', 'tikai vietas (privātā stāvvieta un sols — nē)');
  const { files, count } = T.czPlaceFiles(els);
  eq(JSON.stringify(count), JSON.stringify({ fuel: 1, parking: 1, park: 1 }));
  const fuel = files.get('fuel').get('227_96')[0];
  eq(JSON.stringify(fuel), JSON.stringify({ type: 'node', id: 1, lat: 56.95, lon: 24.1, tags: { amenity: 'fuel', brand: 'Circle K', opening_hours: '24/7', 'check_date:opening_hours': '2026-05-02' } }), 'punkts ar vajadzīgajām birkām (darba laika pārbaudes datums — jā; note, name:de, check_date:fee — nē)');
  const pk = [...files.get('parking').values()][0][0];
  eq(JSON.stringify(pk.center), JSON.stringify({ lat: 56.965, lon: 24.21 }), 'laukums → centrs (kā Overpass „out center”)');
  const park = [...files.get('park').values()][0][0];
  ok(park.type === 'relation' && park.center && park.center.lat === 56.965, 'multipoligons → centrs no locekļiem');
  // Lietotne tos lasa ar to pašu parsePlaces
  const P = require('../places.js');
  const r = P.placesFromLocal([pk], 'parking', 56.95, 24.1, 15000);
  ok(r.length === 1 && r[0].extra.join() === 'maksas,40 vietas' && r[0].det === true, 'parsePlaces (maksa, vietas; darba laiki jau ir)');
  eq(P.placesFromLocal([pk], 'parking', 56.95, 24.1, 3000).length, 0, 'ārpus rādiusa — nē');
  const wf = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'osm-data.yml'), 'utf8');
  ok(wf.includes("import('./tools/build-osm-places.mjs').then(m => console.log(m.czPlaceFilters().join(' ')))") && wf.includes('node tools/build-osm-places.mjs places.osm LV')
    && wf.includes('git add data/osm data/osm-signs data/osm-places'), 'nakts darbplūsma būvē un saglabā data/osm-places');
  const idxPath = path.join(__dirname, '..', 'data', 'osm-places', 'index.json');
  if (fs.existsSync(idxPath)) {
    const idx = JSON.parse(fs.readFileSync(idxPath, 'utf8'));
    eq(idx.country, 'LV'); eq(idx.cell, P.PLACE_FILE_CELL);
    for (const c of P.PLACE_CATEGORIES) ok((idx.files[c.id] || []).length > 0, 'nakts datos ir ' + c.id);
    const k = idx.files.fuel[0];
    ok(fs.existsSync(path.join(__dirname, '..', 'data', 'osm-places', 'fuel_' + k + '.json')), 'faili atbilst index.json');
  }
});

test('09.12: vietas — faili ap apli, aplis valstī (pie robežas + tīkls), apvienošana bez atkārtojumiem', () => {
  const P = require('../places.js');
  const k3 = P.placeFileKeys(56.95, 24.1, 3000), k15 = P.placeFileKeys(56.95, 24.1, 15000);
  ok(k3.includes('227_96') && k3.length <= 4, '3 km — ≤ 4 faili: ' + k3);
  ok(k15.length <= 12 && k3.every(k => k15.includes(k)), '15 km — ≤ 12 faili, ietver 3 km');
  ok(P.placeFileKeys(-33.87, 151.21, 3000).every(k => /^-\d+_\d+$/.test(k)), 'dienvidu puslode (negatīvi platumi)');
  const lv = (la, lo) => (lo < 24.5 ? { code: 'LV' } : { code: 'EE' });
  eq(P.placeCircleIn(56.95, 24.1, 3000, 'LV', lv), true, 'viss aplis Latvijā');
  eq(P.placeCircleIn(56.95, 24.45, 15000, 'LV', lv), false, 'pie robežas — arī tīkls');
  eq(P.placeCircleIn(56.95, 24.1, 3000, 'LV', null), false, 'robežas nav ielādētas — arī tīkls');
  const A = [{ id: 'node1', name: 'A', osmName: 'A', lat: 56.95, lng: 24.1, d: 300 }], B = [{ id: 'node1', name: 'A', osmName: 'A', lat: 56.95, lng: 24.1, d: 300 }, { id: 'node2', name: 'B', osmName: 'B', lat: 57, lng: 24.2, d: 100 }];
  eq(P.placesMerge(A, B).map(p => p.id).join(), 'node2,node1', 'bez atkārtojumiem, tuvākā pirmā');
});

test('09.12: vietas — tīkls: Photon 2 s → uzreiz Overpass; kļūda → uzreiz; kopā ≤ 6 s; tad skaidrs paziņojums (tests/places-race.js)', () => {
  const r = require('child_process').spawnSync(process.execPath, [path.join(__dirname, 'places-race.js')], { encoding: 'utf8', timeout: 60000 });
  ok(r.status === 0, 'placesRace laiki:\n' + (r.stdout || '') + (r.stderr || ''));
  ok((r.stdout.match(/✓/g) || []).length >= 8 && !/✗/.test(r.stdout), 'visas 8 pārbaudes izpildītas');
});

test('09.12: vietas — lietotne: vispirms nakts dati, tad kešatmiņa / karte / tīkls; Overpass ar īsu rezervi', () => {
  const a = czAppSrc(), h = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const loc = fs.readFileSync(path.join(__dirname, '..', 'places-local.js'), 'utf8');
  const sp = a.slice(a.indexOf('async function showPlaces('), a.indexOf('function goToPlace('));
  ok(sp.indexOf('placesLocal(catId, c)') > 0 && sp.indexOf('placesLocal(catId, c)') < sp.indexOf("cacheGet('places'"), 'nakts dati pirms kešatmiņas un tīkla');
  ok(sp.includes('if (!local.edge) return;') && sp.includes('placesMerge(local.places, net.p)'), 'pie robežas — fonā arī tīkls, apvieno');
  ok(sp.includes('result = await placesNet(catId, c)') && !sp.includes('setTimeout(') && !sp.includes('Promise.any'), 'tīkls — tikai placesRace (laika limiti vienā vietā)');
  ok(sp.includes("'Vietu meklēšanas serveri šobrīd neatbild. '") && sp.includes("'Mēģināt vēlreiz'") && sp.includes("'Rādītas vietas no kartes (meklēšanas serveri šobrīd neatbild).'"), 'skaidrs paziņojums + „Mēģināt vēlreiz”');
  ok(a.includes('fetchOverpass(buildPlacesQuery(catId, c.lat, c.lng, r), Math.max(300, Math.min(PLACES_OVERPASS_MS, placesLeft(deadlineAt))), PLACES_OVERPASS_HEDGE_MS)'), 'Overpass: ≤ 4 s, rezerves serveris pēc 1,5 s');
  ok(a.includes("fetchJson(buildPhotonPlacesUrl(catId, c.lat, c.lng, km, 25), { signal }, Math.max(300, placesLeft(deadlineAt)))"), 'Photon atceļams, ar termiņu');
  ok(loc.includes("fetch('data/osm-places/index.json', { cache: 'no-cache' })") && loc.includes('at.code !== idx.country') && !/'LV'/.test(loc), 'nakts dati tikai to valstij (no index.json, ne kodā)');
  ok(h.indexOf('src="places-local.js?v=') > h.indexOf('src="places.js?v=') && h.indexOf('src="places-local.js?v=') < h.indexOf('src="app-places-gl.js?v='), 'places-local.js starp places.js un app-places-gl.js');
  ok(fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8').includes("'./data/osm-places/index.json'"), 'index.json — arī bez interneta');
});

test('09.12: nakts OSM dati — rezerve bez Geofabrik (iepriekšējais + OSM ikdienas izmaiņas) un brīdinājums pēc 2 naktīm (tests/osm-fetch-test.sh)', () => {
  const wf = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'osm-data.yml'), 'utf8');
  ok(!wf.includes('openstreetmap.fr') && wf.includes('bash tools/osm-fetch.sh "${{ inputs.source || \'auto\' }}"'), 'avoti — tools/osm-fetch.sh (openstreetmap.fr Latvijas izraksta vairs nav)');
  ok(wf.includes('uses: actions/cache/restore@v5') && wf.includes('uses: actions/cache/save@v5') && wf.includes('restore-keys: lv-osm-'), 'iepriekšējais izraksts — Actions kešatmiņā');
  ok(/- name: Vai dati nav novecojuši\n\s+if: always\(\)/.test(wf) && wf.includes('run: bash tools/osm-stale.sh') && wf.includes('issues: write'), 'brīdinājums pēc katras palaišanas (arī neizdevušās)');
  if (process.platform === 'win32') return;
  const r = require('child_process').spawnSync('bash', [path.join(__dirname, 'osm-fetch-test.sh')], { encoding: 'utf8', timeout: 120000 });
  ok(r.status === 0 && (r.stdout.match(/✓/g) || []).length >= 10, 'avotu un brīdinājuma pārbaude:\n' + r.stdout + r.stderr);
});

test('10.12 Z11: CI — scenāriji, kad ārējie serveri nestrādā / „karājas” (tests/outage-smoke.js); zināmās kļūmes tikai ar PR atsauci', () => {
  const src = fs.readFileSync(path.join(__dirname, 'outage-smoke.js'), 'utf8'), wf = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'tests.yml'), 'utf8');
  ok(wf.includes('run: node tests/outage-smoke.js . "$RUNNER_TEMP/outage"'), 'CI solis');
  for (const s of ['style', 'fonts', 'supabase', 'overpass', 'meteo', 'photon', 'nominatim', 'osrm', 'osmapi']) ok(src.includes('\n  ' + s + ': u =>'), 'serveris ' + s);
  ok(src.includes("for (const m of ['err', 'hang'])") && src.includes("SCEN.push({ name: 'all ' + m"), 'katram — 503 un „karājas”, arī visi vienlaikus');
  ok(src.includes('if ((r.ok && known) || (!r.ok && !known)) bad++;'), 'zināmā kļūme, kas sāk strādāt, arī ir kļūda (jāizņem no KNOWN)');
  const known = src.slice(src.indexOf('const KNOWN = {'), src.indexOf('};', src.indexOf('const KNOWN = {')));
  for (const line of known.split('\n').slice(1).filter(l => l.trim())) ok(line.includes('PR #'), 'KNOWN ieraksts bez PR atsauces: ' + line.trim());
});

test('10.12 A1: burti no lietotnes pašas lapas — nekādu Google Fonts (HTML, CSP, CSS); faili un licence ir', () => {
  const rd = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  for (const f of ['index.html', 'admin.html', 'style-gl.css', 'admin.css']) {
    const h = rd(f);
    ok(!h.includes('fonts.googleapis.com') && !h.includes('fonts.gstatic.com'), f + ': bez Google Fonts');
  }
  for (const f of ['index.html', 'admin.html']) ok(rd(f).includes("style-src 'self' 'unsafe-inline'; font-src 'self';"), f + ': CSP — burti tikai no savas lapas');
  for (const f of ['style-gl.css', 'admin.css']) {
    const urls = [...rd(f).matchAll(/url\('(fonts\/[a-z-]+\.woff2)\?v=\d+'\)/g)].map(m => m[1]);
    eq(urls.length, 12, f + ': 6 svari × (latin + ext)');
    for (const u of urls) ok(fs.existsSync(path.join(__dirname, '..', u)) && fs.statSync(path.join(__dirname, '..', u)).size > 5000, u);
    ok(rd(f).includes("font-family: 'Barlow Condensed'; font-style: normal; font-weight: 700; font-display: swap;"), f + ': font-display swap');
  }
  ok(rd('fonts/OFL.txt').includes('SIL Open Font License') && rd('fonts/README.md').includes('dc2940e2e04ef4ec96c07e23e0f02aefbddd343b'), 'licence un avots');
});

test('15.12 Z3: kirilica — Fira Sans / Fira Sans Compressed tajā pašā Barlow saimē (unicode-range), licence, ~10 KB', () => {
  const rd = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  for (const f of ['style-gl.css', 'admin.css']) {
    const css = rd(f), faces = [...css.matchAll(/@font-face \{ font-family: '(Barlow(?: Condensed)?)'; font-style: normal; font-weight: (\d+); font-display: swap; size-adjust: (\d+)%;\s+src: url\('(fonts\/[a-z-]+-cyrillic\.woff)\?v=\d+'\) format\('woff'\); unicode-range: ([^;]+);/g)];
    eq(faces.map(m => m[1] + ' ' + m[2]).join(', '), 'Barlow 400, Barlow 500, Barlow 600, Barlow 700, Barlow Condensed 600, Barlow Condensed 700', f + ': visi svari');
    for (const m of faces) {
      ok(m[5].includes('U+0400-045F') && !m[5].includes('U+0000'), m[4] + ': tikai kirilica');
      const b = fs.readFileSync(path.join(__dirname, '..', m[4]));
      ok(b.slice(0, 4).toString('latin1') === 'wOFF' && b.length > 5000 && b.length < 20000, m[4] + ' — WOFF, ' + b.length + ' B');
      ok(m[1] === 'Barlow' ? m[4].includes('firasans-') && m[3] === '96' : m[4].includes('firasanscompressed-') && m[3] === '97', m[4] + ': pareizais fonts un size-adjust');
    }
  }
  ok(rd('fonts/OFL-FiraSans.txt').includes('SIL Open Font License') && rd('fonts/README.md').includes('f54eeb3124c63fe9b5bcd36d09d1cd46788cd15e'), 'Fira licence un avots');
});

test('17.12: laika testi (A2, A3) — pa vienam pēc pārējiem (nestabils Windows CI); kartes testā ikona — kamera uz punkta, gaida nosacījumu', () => {
  const me = fs.readFileSync(__filename, 'utf8'), ms = fs.readFileSync(path.join(__dirname, 'map-smoke.js'), 'utf8');
  ok(me.includes("testLate('10.12 A2:") && me.includes("testLate('10.12 A3:") && me.includes('for (const t of lateTests)'), 'A2, A3 — testLate');
  ok(ms.includes("map.jumpTo({ center: [24.101, 56.951], zoom: 16 })") && ms.includes("alertDiag") && !ms.includes('i < 40 && !map.listImages()'), 'map-smoke: kamera uz brīdinājuma, diagnostika');
});

test('17.12: neviens tests nesasniedz produkcijas datubāzi — pārlūka testi caur guardedLaunch, Node — guardNode', async () => {
  const dir = __dirname, files = [...fs.readdirSync(dir).map(f => path.join(dir, f)), ...fs.readdirSync(path.join(dir, 'e2e')).map(f => path.join(dir, 'e2e', f))].filter(f => f.endsWith('.js') || f.endsWith('.mjs'));
  for (const f of files) {
    const src = fs.readFileSync(f, 'utf8'), n = path.relative(dir, f);
    if (n === 'prod-guard.js' || n === 'run.js') continue;   // sargs pats; run.js — Node (guardNode augšā)
    ok(!['chromium.launch(', 'firefox.launch(', 'webkit.launch(', '.launchPersistentContext('].some(x => src.includes(x)), n + ': pārlūks jāpalaiž ar guardedLaunch (tests/prod-guard.js)');
    if (src.includes("require('playwright')")) ok(src.includes('guardedLaunch(chromium, '), n + ': guardedLaunch');
  }
  const G = require('./prod-guard.js'), before = G.prodGuardState.escaped.length;
  const err = await fetch('https://' + PROD_HOST + '/rest/v1/x').then(() => null, e => e);
  ok(err && err.message.includes('bloķēta'), 'Node fetch uz produkciju — kļūda');
  let thrown = null; try { require('https').request({ hostname: PROD_HOST, path: '/' }); } catch (e) { thrown = e; }
  ok(thrown && thrown.message.includes('bloķēta'), 'https.request uz produkciju — kļūda');
  G.prodGuardState.escaped.length = before;   // paša pārbaudes mēģinājumi neskaitās
  const lg = fs.readFileSync(path.join(dir, 'prod-guard.js'), 'utf8');
  ok(lg.includes("'--host-resolver-rules=' + rule") && lg.includes('route.continue() / fallback()') && lg.includes('if (!code) process.exitCode = 1'), 'prod-guard: bloķē, aizstāj, krīt');
  // 23.12 bezsaistes testa nestabilitāte — diagnostika: sargs pieraksta, kā „izbēgušais” pieprasījums beidzās
  ok(lg.includes("f ? f.errorText : res ? 'atbilde ' + res.status() : 'bez atbildes'") && lg.includes('req.resourceType()'), 'prod-guard: izbēgušajam pieprasījumam — kā beidzās un veids');
  // 23.12 kritums A: pieprasījums, ko pārtrauca lapas pārlāde (net::ERR_ABORTED, bez atbildes), nav mēģinājums sasniegt
  // produkciju (agrāk — kļūdaini „TESTS MĒĢINĀJA SASNIEGT…”); pārējais — joprojām mēģinājums
  const fr = (failure, res, sw) => ({ url: () => 'https://' + PROD_HOST + '/rest/v1/rpc/traffic_now?x=1', method: () => 'POST', resourceType: () => 'fetch',
    failure: () => failure ? { errorText: failure } : null, serviceWorker: () => sw ? {} : null, _res: res });
  const fres = (status, fake) => ({ status: () => status, headers: () => fake ? { 'x-cz-test-fake': '1' } : {} });
  ok(typeof G.prodEscape === 'function', 'prod-guard: prodEscape eksportēts');
  if (typeof G.prodEscape === 'function') {
    eq(G.prodEscape(fr('net::ERR_ABORTED'), null), null, 'pārlādes pārtraukts (net::ERR_ABORTED, bez atbildes) — nav mēģinājums');
    eq(G.prodEscape(fr(null), fres(503, true)), null, 'viltota atbilde (CDP) — nav mēģinājums');
    eq(G.prodEscape(fr('net::ERR_NAME_NOT_RESOLVED'), null), 'POST https://' + PROD_HOST + '/rest/v1/rpc/traffic_now [net::ERR_NAME_NOT_RESOLVED, fetch]', 'adrese neatrisinājās — mēģinājums');
    eq(G.prodEscape(fr('net::ERR_FAILED', null, true), null), 'POST https://' + PROD_HOST + '/rest/v1/rpc/traffic_now [net::ERR_FAILED, fetch, service worker]', 'cita kļūda (service worker) — mēģinājums');
    eq(G.prodEscape(fr(null), fres(200, false)), 'POST https://' + PROD_HOST + '/rest/v1/rpc/traffic_now [atbilde 200, fetch]', 'īsta atbilde — mēģinājums');
  }
  ok(lg.includes("if (!res && f && f.errorText === 'net::ERR_ABORTED') return null;") && lg.includes('netlogEscapes(f)'), 'prod-guard: tīkla žurnāla pārbaude paliek (īsts savienojums tiktu noķerts)');
  // 23.12 kritums B: avārijas izslēgšanas pārbaude — atsevišķā procesā (svaigs pārlūks, bez eksperimentālās service worker
  // pārtveršanas un bez ctx.setOffline); pārbaudes tās pašas (0 reģistrāciju, cz-shell/data/tiles dzēsti, cz-api-v1 paliek,
  // viena navigācija), abās CI vietās (avots un būvētā vietne)
  const os_ = fs.readFileSync(path.join(dir, 'offline-smoke.js'), 'utf8'), sk = fs.readFileSync(path.join(dir, 'sw-kill-smoke.js'), 'utf8');
  const wf = fs.readFileSync(path.join(dir, '..', '.github', 'workflows', 'tests.yml'), 'utf8');
  ok(!os_.includes("tools', 'sw-kill.js'") && os_.includes('tests/sw-kill-smoke.js'), 'offline-smoke: izslēgšana pārcelta');
  ok(sk.includes("delete process.env.PW_EXPERIMENTAL_SERVICE_WORKER_NETWORK_EVENTS;") && !sk.includes('.setOffline(') && sk.includes("tools', 'sw-kill.js'"), 'sw-kill-smoke: bez pārtveršanas un tīkla emulācijas, īstais tools/sw-kill.js');
  ok(sk.includes("res.kill.regs === 0 && !res.kill.caches.some(n => /^cz-(shell|data|tiles)-/.test(n)) && res.kill.caches.includes('cz-api-v1')") && sk.includes("res.killNavs === 1") && sk.includes("await page.waitForTimeout(4000)"), 'sw-kill-smoke: tās pašas pārbaudes un laiki');
  ok(wf.includes('node tests/sw-kill-smoke.js . ') && wf.includes('node tests/sw-kill-smoke.js "$RUNNER_TEMP/site"'), 'CI: izslēgšana — avots un būvētā vietne');
});

testLate('10.12 A2: kartes stils neielādējas (OpenFreeMap kļūda / neatbild) → vienkāršā karte, GPS apstrāde nekrīt, ziņa lietotājam', async () => {
  // 1) Bez ceļu indeksa (vienkāršā karte) GPS mērījums neizraisa kļūdu
  const RT = G('RoadTracker');
  const t = new RT(null);
  eq(t.update(56.95, 24.1, 90, 5), null, 'RoadTracker(null).update — bez kļūdas, null');
  const s = new SignStore({ getSource: () => null });
  s.setRoads(null);
  eq(s.tracker, null, 'bez ceļiem — bez piesaistes');
  eq(s.setPosition(56.95, 24.1, 90, 5), null, 'setPosition bez ceļiem — bez kļūdas');
  // 2) Stils: kļūda → vienkāršā karte; neatbild → vienkāršā karte pēc termiņa (nevis gaida mūžīgi)
  const B = require('../basemap-gl.js'), f0 = global.fetch, e0 = console.error;
  console.error = () => {};
  try {
    global.fetch = async () => ({ ok: false, status: 503 });
    let r = await B.loadBasemapStyle('light');
    ok(r.vector === false && r.style === B.CLASSIC_STYLE, '503 → vienkāršā karte');
    let aborted = false;
    global.fetch = (u, o) => new Promise(() => { if (o && o.signal) o.signal.addEventListener('abort', () => { aborted = true; }); });
    const t0 = Date.now();
    r = await B.loadBasemapStyle('dark', 80);
    ok(r.vector === false && Date.now() - t0 < 1500 && aborted, 'neatbild → vienkāršā karte pēc termiņa, pieprasījums atcelts');
    global.fetch = async () => ({ ok: true, json: async () => ({ version: 8, sources: {}, layers: [] }) });
    r = await B.loadBasemapStyle('dark');
    ok(r.vector === true && r.theme === 'dark', 'strādā → vektoru karte');
    ok(B.BASEMAP_STYLE_MS > 0 && B.BASEMAP_STYLE_MS <= 10000, 'termiņš ≤ 10 s');
    const shown = []; global.czToast = (m, loud) => shown.push([m, loud]); global.parkToast = () => {};
    B.basemapDownNotice({ vector: true }); B.basemapDownNotice({ vector: false });
    ok(shown.length === 1 && shown[0][1] === true, 'ziņa tikai vienkāršajai kartei, skaļa');
  } finally { global.fetch = f0; console.error = e0; delete global.czToast; delete global.parkToast; }
  // 3) Lietotne: ziņa gan startā, gan mainot stilu
  const a = czAppSrc(), bs = fs.readFileSync(path.join(__dirname, '..', 'basemap-gl.js'), 'utf8');
  ok(bs.includes("czToast('Pilnā karte šobrīd nav pieejama — rādu vienkāršo karti. Ceļa zīmes var būt mazāk precīzas.', true)"), 'ziņa lietotājam');
  ok((a.match(/basemapDownNotice\(bm\);/g) || []).length === 2, 'ziņa startā un mainot stilu');
});

testLate('10.12 A3: Mapillary neatbild → flīzei un foto termiņš (kļūda, nevis mūžīga gaidīšana); stāvēšanas pārbaude zīmes gaida ≤ 8 s', async () => {
  const M = require('../mapillary.js'), f0 = global.fetch, s0 = global.self;
  global.self = {};                                                   // bez Cache API (kā vecos pārlūkos)
  try {
    let aborted = 0;
    global.fetch = (u, o) => new Promise((_, rej) => { if (o && o.signal) o.signal.addEventListener('abort', () => { aborted++; rej(new Error('abort')); }); });
    const t0 = Date.now();
    const err = await M.fetchMapillaryTile(1, 2, 'x', 80).then(() => null, e => e);
    ok(err && Date.now() - t0 < 1500 && aborted === 1, 'flīze: neatbild → kļūda pēc termiņa, pieprasījums atcelts');
    ok(M.MLY_TILE_MS > 0 && M.MLY_TILE_MS <= 10000 && M.MLY_PHOTO_MS > 0 && M.MLY_PHOTO_MS <= 15000, 'termiņi ≤ 10 s / 15 s');
    global.fetch = async () => ({ ok: false, status: 403 });
    const bad = await M.fetchMapillaryTile(1, 2, 'x').then(() => null, e => e);
    ok(bad && bad.badToken, '403 → nederīga atslēga, kā līdz šim');
    let n = 0;
    global.fetch = async () => { n++; throw new Error('down'); };
    eq(await M.fetchSignPhoto('f1', 'x'), null, 'foto: kļūda → null');
    await M.fetchSignPhoto('f1', 'x');
    eq(n, 2, 'neizdevies foto netiek paturēts kešatmiņā — nākamreiz mēģina vēlreiz');
  } finally { global.fetch = f0; if (s0 === undefined) delete global.self; else global.self = s0; }
  const src = fs.readFileSync(path.join(__dirname, '..', 'mapillary.js'), 'utf8'), pk = fs.readFileSync(path.join(__dirname, '..', 'park-gl.js'), 'utf8');
  ok(src.split('await fetch(').length === 3 && src.includes('await fetch(url, Object.assign({}, opt, { signal: ctl.signal }))') && src.includes('signal: ctrl.signal })'), 'mapillary.js: katram fetch ir termiņš');
  const pl = pk.slice(pk.indexOf('async function parkLoadSigns('), pk.indexOf('function parkOsmQuery('));
  ok(pk.includes('const PARK_MLY_MS = 8000;') && pl.includes('Promise.race([loadMlyTiles(tiles), parkSleep(PARK_MLY_MS)])') && pl.includes('Date.now() < until'), 'stāvēšana: zīmes gaida ≤ 8 s');
});

// ---------- Navigācija 05.12.2026: pagrieziena logs pēc laika, brīdinājuma logs tikai radariem un pārbrauktuvēm ----------
{
  const NG = require('../nav-guide.js'), NA = require('../nav-alerts.js');
  const rdN = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  const CUES = JSON.parse(rdN('data/nav-cues.json'));
  test('Navigācija 25.12: manevra kartīte pēc LAIKA — klusums (tablete) → sagatavošanās (~35 s, bez skaitļa) → darbība (~12 s, skaitlis, bulta); šoseja agrāk, sastrēgums, divi tuvu, aplis, nemirgo', () => {
    const K = CUES.cards, A = K.variants.A;
    ok(K.default === 'A' && A.prepS >= 30 && A.prepS <= 40 && A.actS >= 10 && A.actS <= 12 && A.hwPrepS >= 55 && A.hwPrepS <= 65 && A.pill === true, 'A: 35 / 12 s, šosejā ~60 s, ar tableti (nav-cues.json)');
    ok(Object.keys(K.variants).length >= 2 && Object.keys(K.variants).length <= 3 && K.variants.C && K.variants.C.pill === false, '2–3 varianti izvēlei, viens bez tabletes');
    const S = { maneuver: { type: 'turn', modifier: 'right' }, intersections: [{}] }, S2 = { maneuver: { type: 'turn', modifier: 'left' }, intersections: [{}] };
    const RAMP = { maneuver: { type: 'off ramp', modifier: 'slight right' }, intersections: [{ classes: ['motorway'] }] };
    const RB = { maneuver: { type: 'roundabout', exit: 2 }, intersections: [{}] };
    const kmh = x => x / 3.6;
    // Pilsēta 50 km/h: sagatavošanās ~486 m (35 s), darbība ~167 m (12 s); 900 m / 2 km — klusums
    let th = NG.navCardThresholds(K, 'A', 'urban', S, kmh(50));
    ok(Math.abs(th.prep - 486) < 2 && Math.abs(th.act - 167) < 2, 'pilsētā 50 km/h: ' + Math.round(th.prep) + ' / ' + Math.round(th.act) + ' m');
    const run = (step, at, speedOf, opts = {}) => {   // brauciens līdz manevram un 40 m aiz tā; līmeņu maiņas
      const mem = { step: null, at: 0, level: 'quiet', flashUntil: 0 }, seq = [];
      for (let a = 0; a <= at + 40; a += 2) {
        const v = speedOf(a), n = { step: a < at - 5 ? step : opts.next || S2, toNext: a < at - 5 ? at - a : 5000, at: a < at - 5 ? at : at + 5000, then: opts.then || null, thenAt: opts.thenAt || null };
        const t = NG.navCardThresholds(K, opts.sys || 'A', opts.prof || 'urban', n.step, v), c = NG.navCardLevel(K, mem, n, t, a, v, 0);
        const lv = c.passed ? 'passed' : c.level;
        if (!seq.length || seq[seq.length - 1].lv !== lv) seq.push({ lv, toNext: Math.round(at - a), then: c.then, dist: c.level === 'act' });
      }
      return seq;
    };
    let seq = run(S, 2000, () => kmh(50));
    eq(seq.map(x => x.lv).join(','), 'quiet,prep,act,passed,quiet', 'pilsēta: klusums → sagatavošanās → darbība → (pēc pagrieziena) → klusums');
    ok(Math.abs(seq[1].toNext - 486) <= 4 && Math.abs(seq[2].toNext - 167) <= 4, 'pilsēta: sagatavošanās ' + seq[1].toNext + ' m (~35 s), darbība ' + seq[2].toNext + ' m (~12 s)');
    ok(seq[4].toNext <= -14 && seq[4].toNext >= -20, 'pēc pagrieziena ~15 m — atpakaļ tabletē (' + seq[4].toNext + ' m)');
    // Šoseja 110 km/h, nobrauktuve: sagatavošanās ~1 min (~1830 m), darbība ~15 s (~460 m)
    seq = run(RAMP, 4000, () => kmh(110), { prof: 'highway' });
    ok(Math.abs(seq[1].toNext - 110 / 3.6 * 60) <= 6 && Math.abs(seq[2].toNext - 110 / 3.6 * 15) <= 6, 'šoseja: sagatavošanās ' + seq[1].toNext + ' m (~60 s), darbība ' + seq[2].toNext + ' m (~15 s)');
    th = NG.navCardThresholds(K, 'A', 'urban', RAMP, kmh(80));
    ok(Math.abs(th.prep - 80 / 3.6 * 60) < 2, 'nobrauktuve uz šosejas — agrāk arī bez šosejas profila');
    // Sastrēgums 6 km/h: laiks pēc īstā ātruma (sagatavošanās ~60 m robeža, darbība ~25 m); stāvot pie luksofora 20 m pirms — darbība
    seq = run(S, 600, () => kmh(6));
    ok(seq[1].lv === 'prep' && seq[1].toNext <= 62 && seq[2].lv === 'act' && seq[2].toNext <= 26, 'sastrēgums: sagatavošanās ' + seq[1].toNext + ' m, darbība ' + seq[2].toNext + ' m (nevis 486 / 167)');
    // Ātrums svārstās (sastrēgums ↔ 50 km/h) — līmenis vienam manevram tikai pieaug (nemirgo)
    seq = run(S, 2000, a => kmh(a % 60 < 30 ? 50 : 3));
    eq(seq.filter(x => x.lv === 'prep').length, 1, 'svārstīgs ātrums — sagatavošanās vienreiz (bez mirgošanas)');
    eq(seq.map(x => x.lv).join(','), 'quiet,prep,act,passed,quiet', 'katrs līmenis vienreiz, secībā');
    // Divi manevri tuvu (80 m): otrs jau pirmajā kartītē kā „Pēc tam”; tālu (400 m) — nē
    seq = run(S, 2000, () => kmh(50), { then: S2, thenAt: 2080 });
    ok(seq[1].then === S2 && seq[2].then === S2, 'divi tuvu — „Pēc tam” jau sagatavošanās un darbības kartītē');
    seq = run(S, 2000, () => kmh(50), { then: S2, thenAt: 2400 });
    ok(!seq[1].then && !seq[2].then, '400 m — bez „Pēc tam”');
    // Aplis — tāpat kā pagrieziens (sagatavošanās + darbība), ikonā izbrauktuve
    seq = run(RB, 1500, () => kmh(40));
    eq(seq.map(x => x.lv).join(','), 'quiet,prep,act,passed,quiet', 'aplis');
    // B — agrāk, C — bez tabletes
    ok(NG.navCardThresholds(K, 'B', 'urban', S, kmh(50)).prep > NG.navCardThresholds(K, 'A', 'urban', S, kmh(50)).prep && NG.navCardThresholds(K, 'C', 'urban', S, kmh(50)).pill === false, 'B agrāk, C bez tabletes');
    // Sākumā / pēc pārrēķināšanas — virziens īsi redzams (sagatavošanās kartīte, bez skaitļa), tad klusums
    const m2 = { step: null, at: 0, level: 'quiet', flashUntil: 5000 }, n0 = { step: S, toNext: 3000, at: 3000, then: null, thenAt: null };
    const t0 = NG.navCardThresholds(K, 'A', 'urban', S, 10);
    ok(NG.navCardLevel(K, m2, n0, t0, 0, 10, 1000).level === 'prep' && NG.navCardLevel(K, m2, Object.assign({}, n0, { toNext: 2990 }), t0, 10, 10, 6000).level === 'quiet', 'sākumā — īsi, tad tablete');
    eq(NG.navLevelPhase({ level: 'act', now: true }), 'now', 'pēdējie metri — „now” (ikona pulsē)');
    // Pārskats: bremzējot „Pēc tam” nepazūd (100 m starp manevriem, 50 → 20 km/h)
    {
      const mem = { step: null, at: 0, level: 'quiet', flashUntil: 0 }; let v = null, lost = false, shown = false;
      for (let a = 0; a < 2000 - 6; a += 2) {
        const sp = kmh(a < 1700 ? 50 : 20); v = NG.navSmoothSpeed(v, sp, 0.15, K.speedTauS);
        const n = { step: S, toNext: 2000 - a, at: 2000, then: S2, thenAt: 2100 }, c = NG.navCardLevel(K, mem, n, NG.navCardThresholds(K, 'A', 'urban', S, v), a, v, 0);
        if (c.then) shown = true; else if (shown && c.level !== 'quiet') lost = true;
      }
      ok(shown && !lost, 'bremzējot „Pēc tam” paliek līdz manevram');
    }
    // Pārskats: pēc luksofora (stāvēja 100 m pirms, tad 50 km/h) brīdinājumi nenokavējas — ātrums pieaug uzreiz
    {
      eq(NG.navSmoothSpeed(kmh(8), kmh(50), 0.25, 3), kmh(50), 'paātrinoties — uzreiz');
      ok(NG.navSmoothSpeed(kmh(50), 0, 0.25, 3) > kmh(45), 'bremzējot — lēni (sastrēgums bez lēcieniem)');
      const mem = { step: null, at: 0, level: 'quiet', flashUntil: 0 }; let v = null, actLeft = null;
      for (let a = 1500, sp = 0; a < 1800; ) {
        sp = Math.min(kmh(50), sp + 2.5 * 0.25); v = NG.navSmoothSpeed(v, sp, 0.25, K.speedTauS); a += sp * 0.25;
        const n = { step: S, toNext: 1800 - a, at: 1800, then: null, thenAt: null }, c = NG.navCardLevel(K, mem, n, NG.navCardThresholds(K, 'A', 'urban', S, v), a, v, 0);
        if (c.level === 'act' && actLeft == null) actLeft = (1800 - a) / Math.max(0.1, sp);
      }
      ok(actLeft >= 10, 'no stāvēšanas — darbība ≥ 10 s pirms (' + (actLeft || 0).toFixed(1) + ' s)');
    }
    eq(NG.navIsHighwayStep({ maneuver: { type: 'on ramp', modifier: 'right' }, intersections: [{ classes: ['motorway'] }] }), false, 'uzbrauktuve uz šosejas no pilsētas — pilsētas laiki');
    ok(rdN('nav-banner.js').includes("if (typeof navBannerVisible === 'function') navBannerVisible(banner, true);   // kartīte var būt bijusi paslēpta (tablete)"), 'ierašanās: kartīte redzama, tablete prom');
    ok(rdN('style-gl.css').includes('html.navigating.nav-pill-sys .street-box { display: none; }') && !rdN('style-gl.css').includes('html.nav-pill-on .street-box'), 'apakšējā iela — nemirgo ar katru manevru');
    const ngC = rdN('nav-guide.js');
    ok(ngC.includes("nbPill(!show && th.pill ? state.nav.street || '' : '')") && ngC.includes("setTurnArrow(c.level === 'act' && !c.passed ?"), 'klusumā — tablete ar ielu; baltā bulta — tikai darbības līmenī');
    // Jūdzēs — robežas pēdās / jūdzēs
    const imp = NG.navCuesPrepare(CUES, true);
    eq(Math.round(imp.alerts.maxM), Math.round(0.55 * 1609.344), 'jūdzēs: 0,55 mi');
    const ng = rdN('nav-guide.js'), css = rdN('style-gl.css'), app = czAppSrc();
    ok(ng.includes("el.classList.toggle('nav-gone', !on);") && css.includes('.nav-banner.nav-gone { opacity: 0;'), 'izgaist maigi (CSS pāreja)');
    ok(app.includes("navBannerFlash('start');") && app.includes("navBannerFlash('reroute');"), 'sākumā un pēc pārrēķināšanas');
    ok(rdN('index.html').includes('id="etaBox"') && !ng.includes("'etaBox'"), 'apakšējā josla (ierašanās, attālums, End) — netiek slēpta');
  });
  test('Navigācija 05.12: brīdinājuma logs — radari un pārbrauktuves, ~20 s pēc ātruma, paliek līdz objektam, „+1”, sarkans pārsniedzot', () => {
    const a = Object.assign({}, CUES.alerts);
    ok(a.types.join() === 'camera,rail,report', 'radari / kameras, dzelzceļa pārbrauktuves un (4. posms) lietotāju ziņojumi — luksofori, pārejas u. c. joslā ne');
    ok(Math.abs(NA.navAlertsShowM(a, 50 / 3.6) - 278) < 5 && NA.navAlertsShowM(a, 90 / 3.6) === 500 && NA.navAlertsShowM(a, 130 / 3.6) > 700, 'pilsētā ~280 m, ārpus 500 m, šosejā ~720 m');
    const mem = { key: null, lastDist: null, beeped: false };
    const cam = (dist, limit = 50) => ({ key: 'c1', kind: 'camera', dist, limit });
    ok(!NA.navAlertsDecide(a, mem, [cam(400)], 50).show, '400 m pilsētā — vēl ne');
    let d = NA.navAlertsDecide(a, mem, [cam(270)], 50);
    ok(d.show && d.sound === 'appear' && !d.over, 'parādās ar vienu maigu signālu; pareizs ātrums — mierīgs');
    d = NA.navAlertsDecide(a, mem, [cam(260)], 0);
    ok(d.show && !d.sound, 'stāvot — paliek, bez skaņas');
    d = NA.navAlertsDecide(a, mem, [cam(200)], 62);
    ok(d.show && d.over && d.sound === 'over', 'ātrāk par atļauto — sarkans + viens signāls');
    d = NA.navAlertsDecide(a, mem, [cam(150)], 65);
    ok(d.over && !d.sound, 'otrs signāls par to pašu objektu — nē');
    ok(NA.navAlertsDecide(a, mem, [cam(-20)], 50).show, 'tikko garām — vēl redzams');
    d = NA.navAlertsDecide(a, mem, [cam(-35)], 50);
    ok(!d.show && d.fade, '~30 m aiz objekta — izgaist');
    const m2 = { key: null, lastDist: null, beeped: false };
    NA.navAlertsDecide(a, m2, [cam(250)], 50);
    d = NA.navAlertsDecide(a, m2, [], 50);
    ok(!d.show && !d.fade, 'nogriezos prom — pazūd uzreiz (bez izgaišanas)');
    const m3 = { key: null, lastDist: null, beeped: false };
    d = NA.navAlertsDecide(a, m3, [cam(250), { key: 'r1', kind: 'rail', dist: 420 }, { key: 'r2', kind: 'rail', dist: 900 }], 50);
    ok(d.item.key === 'c1' && d.more === 1, 'divi tuvu — tuvākais ar „+1”');
    // Vidējā ātruma posms
    const sm = {};
    let c = NA.navSectionState({ key: 's', a0: 1000, a1: 5000, limit: 90 }, 700, 0, sm);
    ok(c && !c.inside && c.dist === 300 && c.len === 4000, 'pirms posma — sākums un garums');
    c = NA.navSectionState({ key: 's', a0: 1000, a1: 5000, limit: 90 }, 1000, 0, sm);
    c = NA.navSectionState({ key: 's', a0: 1000, a1: 5000, limit: 90 }, 1250, 10000, sm);
    ok(c.inside && Math.round(c.avgKmh) === 90 && c.left === 3750, 'posmā — mans vidējais ātrums un līdz beigām');
    ok(NA.navSectionState({ key: 's', a0: 1000, a1: 5000, limit: 90 }, 5100, 200000, sm) === null, 'pēc posma — nav');
    const rel = NA.navSectionFromRelation({ id: 7, tags: { type: 'enforcement', enforcement: 'average_speed', maxspeed: '90' },
      members: [{ role: 'from', type: 'node', lat: 56.6, lon: 25.6 }, { role: 'to', type: 'node', lat: 56.63, lon: 25.45 }] });
    ok(rel && rel.key === 'sec:7' && rel.from[0] === 56.6 && rel.to[1] === 25.45, 'OSM relācija → posms');
    // Dati: kameras ierobežojums, virziens, pārbrauktuves barjera; K5
    const S = require('../signs.js');
    const k = S.classifyNode({ highway: 'speed_camera', maxspeed: '70', direction: '300' });
    ok(k.camLimit === 70 && k.dir === 300, 'kameras maxspeed un virziens (grādos)');
    ok(S.classifyNode({ highway: 'speed_camera', direction: 'forward' }).dir === undefined, 'forward / backward — virziens nezināms (abos)');
    ok(S.classifyNode({ railway: 'level_crossing', 'crossing:barrier': 'half' }).barrier === true && S.classifyNode({ railway: 'level_crossing', 'crossing:barrier': 'no' }).barrier === false &&
       S.classifyNode({ railway: 'level_crossing' }).barrier === undefined, 'pārbrauktuve ar / bez barjeras / nezināms');
    const na = rdN('nav-alerts.js'), app = czAppSrc();
    ok(na.includes("x.cat === 'camera' && alertLegal('camera-fixed', x.lat, x.lng)") && na.includes('RADAR_TYPES.includes(it.type) && alertLegal(it.type, it.lat, it.lng)'), 'K5: radari tikai, kur atļauts; dzelzceļi — vienmēr');
    ok(na.includes("if (state.nav.onRoute === false) return out;") && na.includes('signs.routeSignsAhead(') && na.includes('signs.signsAheadOnRoad('), 'tikai uz mana ceļa un manā virzienā');
    ok(app.includes('navAlertsUpdate();') && !app.includes("isNoticeSign(x) && !signs.isNoise(x));\n  let next"), 'luksofori, pārejas u.c. — logā vairs ne');
    ok(app.includes('navAlertsUnlock();'), 'skaņa atbloķēta, sākot navigāciju');
    ok(rdN('app-osm-gl.js').includes('relation["type"="enforcement"]["enforcement"="average_speed"]'), 'vidējā ātruma posmi no OSM');
  });
  test('Navigācija 05.12: GPS diagnostikas rinda — tikai preview, produkcijas būvējumā nav', () => {
    const ng = rdN('nav-guide.js');
    ok(ng.includes("if (typeof window === 'undefined' || window.CZ_PREVIEW !== true || !navG.lag) return;"), 'rinda tikai ar CZ_PREVIEW === true');
    const prod = ['index.html', 'app-start.js', 'app-gl.js'].map(rdN).join('\n');
    ok(!/CZ_PREVIEW\s*=\s*(true|!0)/.test(prod) && !rdN('index.html').includes('preview.js'), 'produkcijas kodā CZ_PREVIEW netiek iestatīts');
    ok(rdN('tools/build-preview.mjs').includes('CZ_PREVIEW'), 'iestata tikai preview būvētājs');
  });
}
test('10.12 K2: radara logs — aptuvens ierobežojums ar „≈”, bez sarkanā loga un pīkstiena (B4); drošs — kā līdz šim', () => {
  const NA = require('../nav-alerts.js');
  const a = { showS: 20, minM: 250, maxM: 900, afterM: 30, passedM: 40, groupM: 300, overKmh: 3 };
  const cam = (dist, limit, limitApprox) => ({ key: 'c1', kind: 'camera', dist, limit, limitApprox });
  // Audita scenārijs: kamerai nav OSM ātruma, maršrutā nav zīmes → valsts noklusējums 50 (≈), brauc 62
  let d = NA.navAlertsDecide(a, { key: null, lastDist: null, beeped: false }, [cam(200, 50, true)], 62);
  ok(d.show && d.item.limit === 50 && d.item.limitApprox === true, 'logs redzams ar 50 (≈)');
  ok(!d.over && d.sound !== 'over', 'aptuvenam — nav „pārsniegts” un nav pīkstiena: ' + JSON.stringify({ over: d.over, sound: d.sound }));
  d = NA.navAlertsDecide(a, { key: null, lastDist: null, beeped: false }, [cam(200, 50, false)], 62);
  ok(d.over && d.sound === 'over', 'drošs ierobežojums (kameras / OSM / zīme) — sarkans un pīkstiens kā līdz šim');
  const sec = { key: 's1', kind: 'section', dist: 0, limit: 70, inside: true, avgKmh: 90 };
  ok(NA.navAlertsDecide(a, { key: null, lastDist: null, beeped: false }, [sec], 90).over, 'vidējā ātruma posms (OSM relācija) — drošs');
  // Avoti → approx
  const g = global, keep = { state: g.state, nearestLimit: g.nearestLimit, signs: g.signs };
  try {
    g.signs = { route: null };
    g.state = { heading: 90, limitKmh: 50, limitApprox: true };
    g.nearestLimit = () => null;
    eq(JSON.stringify(NA.navAlertLimitAt({ lat: 56.95, lng: 24.1 }, null)), '{"limit":50,"approx":true}', 'rezerve state.limitKmh — aptuvena, ja tāda ir');
    g.state.limitApprox = false;
    eq(NA.navAlertLimitAt({ lat: 56.95, lng: 24.1 }, null).approx, false, 'state.limitKmh no zīmes / OSM — droša');
    g.state.limitApprox = null;
    eq(NA.navAlertLimitAt({ lat: 56.95, lng: 24.1 }, null).approx, true, 'nezināms — aptuvena (drošāk nebrīdināt)');
    g.nearestLimit = () => ({ limit: 50, implicit: true });
    eq(NA.navAlertLimitAt({ lat: 56.95, lng: 24.1 }, null).approx, true, 'OSM maxspeed:type (LV:urban) — aptuvena');
    g.nearestLimit = () => ({ limit: 70, implicit: false });
    eq(JSON.stringify(NA.navAlertLimitAt({ lat: 56.95, lng: 24.1 }, null)), '{"limit":70,"approx":false}', 'OSM maxspeed — droša');
    eq(JSON.stringify(NA.navAlertLimitAt({ lat: 56.95, lng: 24.1, camLimit: 90 }, null)), '{"limit":90,"approx":false}', 'kameras maxspeed — droša');
    g.signs = { route: [], lastRouteSignBefore: () => ({ s: { limit: 30, unitKnown: false } }) };
    eq(NA.navAlertLimitAt({ lat: 56.95, lng: 24.1 }, 100).approx, true, 'zīme ar nedrošu vienību — aptuvena');
    g.state.limitKmh = null; g.nearestLimit = () => null; g.signs = { route: null };
    eq(NA.navAlertLimitAt({ lat: 56.95, lng: 24.1 }, null), null, 'nekā — bez skaitļa');
    eq(JSON.stringify(NA.navAlertLimitFields(null)), '{"limit":null,"limitApprox":false}');
  } finally { Object.assign(g, keep); }
  const src = fs.readFileSync(path.join(__dirname, '..', 'nav-alerts.js'), 'utf8'), css = fs.readFileSync(path.join(__dirname, '..', 'style-gl.css'), 'utf8');
  ok(src.includes("lim.classList.toggle('approx', !lim.hidden && !!it.limitApprox)") && css.includes(".ns-limit.approx::after { content: '≈'"), 'logā aptuvenais skaitlis pelēks ar „≈” (kā spidometrā)');
  ok(fs.readFileSync(path.join(__dirname, '..', 'app-osm-gl.js'), 'utf8').includes('state.limitApprox = res ? !!res.approx : null;'), 'state.limitApprox no decideSpeedLimit');
});

test('10.12 Z1: maršruta alternatīvas — „· bez barjerām”, „· ⚠ barjera”, sastrēgumi tulkoti EN / RU (katra daļa savā mezglā)', () => {
  const vmN = require('vm'), rdN = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  const wN = { CZ_I18N_TEST: true }; vmN.runInNewContext(rdN('i18n.js'), { window: wN, globalThis: wN });
  const dict = lang => { const w = {}; vmN.runInNewContext(rdN('i18n-' + lang + '.js'), { window: w }); return w.CZ_I18N[lang]; };
  const LV = /[āčēģīķļņšūž]|\bbez\b|barjer/i;
  for (const lang of ['en', 'ru']) {
    const tr = wN.CZ_I18N_API.czI18nMake(dict(lang)).tr;
    for (const p of [' · bez barjerām', ' · ⚠ barjera', ' · bez sastrēgumiem', ' · 🚦 +7 min']) {
      const out = tr(p);
      ok(!LV.test(out) && out.startsWith(' · '), lang + ': „' + p + '” → „' + out + '”');
    }
  }
  const a = czAppSrc(), ra = a.slice(a.indexOf("b.className = 'route-alt'"), a.indexOf('function chooseRoute('));
  ok(ra.includes("[navDist(r.distance), jam, bar].filter(Boolean).map(t =>") && ra.includes("document.createElement('span')") && !ra.includes('navDist(r.distance) + jam + bar'), 'attālums, sastrēgumi un barjeras — atsevišķos <span>');
});

test('10.12 Z5: aizvēršanas pogas un „Beigt” — pieskāriena laukums ≥ 44 px, loga galva nemainās', () => {
  const css = fs.readFileSync(path.join(__dirname, '..', 'style-gl.css'), 'utf8'), h = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const ids = [...h.matchAll(/<button id="(close[A-Za-z]+)"/g)].map(m => m[1]);
  eq(ids.length, 7, 'visas aizvēršanas pogas index.html');
  const rule = sel => { const i = css.indexOf(sel + ' {'); return i < 0 ? '' : css.slice(i, css.indexOf('}', i)); };
  const close = rule('#closeGpsHelp, #closeReport, #closeGarage, #closePark, #closePlaces, #closeRides');
  for (const id of ids.filter(x => x !== 'closeSettings')) ok(close && ('#closeGpsHelp, #closeReport, #closeGarage, #closePark, #closePlaces, #closeRides').includes('#' + id), id + ' — noteikumā');
  ok(close.includes('min-height: 44px') && close.includes('margin-block: -7px') && close.includes('flex-shrink: 0'), 'aizvērt: 44 px, galva tā pati (30 px + 2 × 7)');
  const set = rule('#closeSettings'), end = rule('#endNav');
  ok(set.includes('min-height: 44px') && set.includes('margin-block: -5px'), 'iestatījumi „Gatavs”: 44 px (bija 34)');
  ok(end.includes('min-height: 44px'), 'navigācija „Beigt”: 44 px (bija 39)');
});

test('10.12 V5: braucot (≥ 10 km/h) nevar rakstīt meklēšanā, atvērt iestatījumus un „Braukt kopā”; „Esmu pasažieris” — līdz apstājas', () => {
  const D = require('../drive-lock.js'), L = D.driveLock;
  Object.assign(L, { moving: false, slowSince: 0, passenger: false });
  const T = 1e12;
  ok(!D.driveLockUpdate(8, T) && !L.moving, '8 km/h — brīvs');
  ok(D.driveLockUpdate(10, T) && L.moving && D.driveLocked(), '10 km/h — slēgts');
  ok(!D.driveLockUpdate(4, T + 1000) && L.moving, 'lēni 1 s — vēl slēgts (luksofors)');
  ok(!D.driveLockUpdate(6, T + 2000) && L.moving && !L.slowSince, '6 km/h — skaitīšana no jauna');
  D.driveLockUpdate(2, T + 3000); ok(L.moving, '…');
  ok(D.driveLockUpdate(0, T + 6100) && !L.moving, '< 5 km/h 3 s — brīvs');
  D.driveLockUpdate(50, T + 7000); L.passenger = true;
  ok(L.moving && !D.driveLocked(), 'pasažieris — atbloķēts');
  D.driveLockUpdate(0, T + 8000); D.driveLockUpdate(0, T + 11100);
  ok(!L.moving && !L.passenger, 'apstājas — „pasažieris” beidzas');
  D.driveLockUpdate(30, T + 12000);
  ok(D.driveLocked(), 'nākamais brauciens — atkal slēgts');
  ok(D.driveLockUpdate(NaN, T + 13000) === false, 'nav ātruma — nemaina uzreiz');
  Object.assign(L, { moving: false, slowSince: 0, passenger: false });
  ok(D.czDriveLockBlock('settings') === false, 'stāvot — atļauts');
  const a = czAppSrc(), r = fs.readFileSync(path.join(__dirname, '..', 'rides-ui.js'), 'utf8'), h = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  ok(a.includes("if (open && typeof czDriveLockBlock === 'function' && czDriveLockBlock('settings')) return;"), 'iestatījumi');
  ok(r.includes("if (open && typeof czDriveLockBlock === 'function' && czDriveLockBlock('rides')) return;"), '„Braukt kopā”');
  ok(h.indexOf('src="drive-lock.js?v=') > h.indexOf('src="menu.js?v=') && h.indexOf('src="drive-lock.js?v=') < h.indexOf('src="app-gl.js?v='), 'drive-lock.js lapā');
  const dl = fs.readFileSync(path.join(__dirname, '..', 'drive-lock.js'), 'utf8');
  ok(dl.includes("el.id === 'searchInput' || !!el.closest('#settings, #ridesSheet')") && dl.includes("document.addEventListener('focusin'"), 'meklēšanas lauks un formas');
});

test('10.12 V4: ainavas režīms — paneļi un kartītes kreisajā kolonnā, kamera ņem to vērā; portretā kā līdz šim', () => {
  const L = require('../layout.js'), css = fs.readFileSync(path.join(__dirname, '..', 'style-gl.css'), 'utf8');
  eq(L.CZ_LAND_MQ, '(orientation: landscape) and (max-height: 500px)');
  ok(css.includes('@media (orientation: landscape) and (max-height: 500px) {') && css.includes('.sheet, .rides-sheet, .park-sheet, .garage-sheet {'), 'CSS ainavai');
  for (const sel of ['.topbar {', '.nav-banner {', '.bottombar {', '.route-card {', '.limit-badge {']) ok(css.slice(css.indexOf('/* ---- V4')).includes(sel), sel);
  const g = { window: { matchMedia: () => ({ matches: false }), innerHeight: 800 } };
  const port = new Function('window', 'map', fs.readFileSync(path.join(__dirname, '..', 'layout.js'), 'utf8').replace(/if \(typeof window !== 'undefined' && window\.matchMedia\) \{[\s\S]*?\n\}\n/, '') + '\nreturn { czSheetPad, czSheetOffset, czSideInset };')(g.window, { getContainer: () => ({ clientHeight: 800 }) });
  eq(port.czSideInset(), 0, 'portretā kolonnas nav');
  eq(JSON.stringify(port.czSheetPad({ offsetHeight: 300 }, { top: 90, left: 40, right: 90 })), JSON.stringify({ top: 90, bottom: 330, left: 40, right: 90 }), 'portretā — no apakšas, kā līdz šim');
  eq(JSON.stringify(port.czSheetOffset({ offsetHeight: 400 })), JSON.stringify([0, Math.max(90, (800 - 400) / 2 + 20) - 400]), 'portretā nobīde uz augšu, kā līdz šim');
  const a = czAppSrc(), pk = fs.readFileSync(path.join(__dirname, '..', 'park-gl.js'), 'utf8'), h = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  ok(a.includes("left: typeof czSideInset === 'function' ? czSideInset() : 0, right: 0 } };"), 'kamera: atkāpe no kolonnas');
  ok(pk.split('czSheetPad(').length === 3 && pk.split('czSheetOffset(').length === 4, 'stāvēšana: atkāpes / nobīdes caur layout.js');
  ok(h.indexOf('src="layout.js?v=') > 0 && h.indexOf('src="layout.js?v=') < h.indexOf('src="app-gl.js?v='), 'layout.js lapā pirms app-gl.js');
});

// ---------- 10.12.2026 K1: ātruma zīmes darbība līdz tuvākajam krustojumam aiz zīmes (LV, CSN 269) ----------
{
  const speedSignKind = G('speedSignKind');
  const sp = (x, y, n, face) => sign(x, y, `regulatory--maximum-speed-limit-${n}--g1`, face, 'speed');
  const run = (st, from, to, y = 0, step = 20) => { for (let x = from; x <= to; x += step) drive(st, x, y, 90); };
  const lim = st => st.speedMemory() && st.speedMemory().limit;
  test('10.12 K1: valsts dati — Latvijā zīmes darbība līdz krustojumam (speed.signZone), citur nav zināms', () => {
    eq(G('slSignZoneAt')(56.95, 24.10), 'junction', 'Rīga');
    eq(G('slSignZoneAt')(52.52, 13.405), null, 'Berlīne — nav datu (kā līdz šim)');
    eq(G('slSignZoneAt')(51.5, -0.12), null, 'Londona');
    const src = fs.readFileSync(path.join(__dirname, '..', 'data', 'countries.js'), 'utf8');
    ok(src.includes("signZone: 'junction',") && src.includes('ātruma zīmes darbības zona — 269. p.'), 'LV: avots CSN 269');
  });
  test('10.12 K1: brīvā braukšana — 30 zīme beidzas krustojumā (taisni cauri); bez valsts datiem — kā līdz šim', () => {
    roadIndex.setSegments([...road(-200, 0, 500, 0, 'A'), ...road(500, 0, 900, 0, 'A2'), ...road(500, 0, 500, 400, 'B')], COVER);
    const st = store(); st.add(sp(100, -7, 30, 270));
    run(st, 0, 480); eq(lim(st), 30, 'pirms krustojuma');
    run(st, 500, 700); eq(st.speedMemory(), null, 'aiz krustojuma — zīme vairs nav spēkā');
    const st0 = store(); st0.signZoneAt = () => null; st0.add(sp(100, -7, 30, 270));
    run(st0, 0, 700); eq(lim(st0), 30, 'valsts bez datiem — paliek līdz beigu zīmei / nogriešanās (kā līdz šim)');
  });
  test('10.12 K1: izbrauktuve no pagalma / stāvvietas (service) un krustojums PIRMS zīmes zīmes darbību nebeidz', () => {
    roadIndex.setSegments([...road(-200, 0, 900, 0, 'A'), ...road(300, 0, 300, 120, 'S', { cls: 'service' })], COVER);
    const st = store(); st.add(sp(100, -7, 30, 270));
    run(st, 0, 700); eq(lim(st), 30, 'izbrauktuve nav krustojums (CSN 269 izņēmums)');
    roadIndex.setSegments([...road(-200, 0, 900, 0, 'A'), ...road(100, 0, 100, 300, 'C')], COVER);
    const st2 = store(); st2.add(sp(130, -7, 30, 270));
    run(st2, 0, 700); eq(lim(st2), 30, 'zīme uzreiz aiz krustojuma — darbojas līdz nākamajam');
  });
  test('10.12 K1: zīme pirms apdzīvotas vietas — darbojas līdz apdzīvotas vietas beigām (krustojumi to nebeidz)', () => {
    roadIndex.setSegments([...road(-200, 0, 500, 0, 'A'), ...road(500, 0, 1200, 0, 'A2'), ...road(500, 0, 500, 400, 'B')], COVER);
    const st = store(); st.add(sp(100, -7, 70, 270)); st.add(sign(200, -7, 'information--built-up-area--g1', 270, 'other'));
    st.add(sign(900, -7, 'information--end-of-built-up-area--g1', 270, 'other'));
    run(st, 0, 700); eq(lim(st), 70, 'apdzīvotā vietā aiz krustojuma — 70');
    run(st, 720, 1100); eq(st.speedMemory(), null, 'pēc apdzīvotas vietas beigām');
  });
  test('10.12 K1: navigācijā — maršruta zīme beidzas krustojumā; beigu / apdzīvotas vietas zīme; bez datiem — kā līdz šim', () => {
    roadIndex.setSegments([...road(-200, 0, 500, 0, 'A'), ...road(500, 0, 1200, 0, 'A2'), ...road(500, 0, 500, 400, 'B')], COVER);
    const mk = zone => { const st = store(); if (zone === null) st.signZoneAt = () => null; st.add(sp(100, -7, 30, 270)); st.setRoute(makeRoute([[-150, 0], [1100, 0]])); st._rebuildRouteList(); return st; };
    const go = (st, from, to) => { for (let x = from; x <= to; x += 20) { drive(st, x, 0, 90); st.setRouteProgress(x + 150); } };
    let st = mk();
    go(st, -100, 400); eq(st.routeSpeedSign(550) && st.routeSpeedSign(550).limit, 30, 'pirms krustojuma');
    go(st, 420, 700); eq(st.routeSpeedSign(850), null, 'aiz krustojuma — nav');
    st = mk(null); go(st, -100, 700); eq(st.routeSpeedSign(850).limit, 30, 'valsts bez datiem — paliek');
    // Beigu zīme navigācijā tagad arī beidz (agrāk lastRouteSignBefore to neņēma vērā)
    st = mk(null); st.add(sign(300, -7, 'regulatory--end-of-maximum-speed-limit-30--g1', 270, 'other')); st._rebuildRouteList();
    go(st, -100, 450); eq(st.routeSpeedSign(600), null, 'pēc beigu zīmes');
    // Apdzīvotas vietas sākums: bez datiem — iepriekšējā zīme beidzas; LV — zīme pirms apdzīvotas vietas paliek
    st = mk(null); st.add(sign(200, -7, 'information--built-up-area--g1', 270, 'other')); st._rebuildRouteList();
    go(st, -100, 700); eq(st.routeSpeedSign(850), null, 'bez datiem — apdzīvotas vietas zīme beidz');
    st = mk(); st.add(sign(200, -7, 'information--built-up-area--g1', 270, 'other')); st._rebuildRouteList();
    go(st, -100, 700); const r = st.routeSpeedSign(850); ok(r && r.limit === 30 && r.settlement, 'LV — līdz apdzīvotas vietas beigām: ' + JSON.stringify(r && { l: r.limit, s: r.settlement }));
    eq(typeof speedSignKind, 'function');
  });
}

test('17.12: kopbraucieni — atjaunošana nekad neiet paralēli (pēc „Pieņemt” + taimeris); pieprasījumiem noildze ~15 s', async () => {
  const ui = fs.readFileSync(path.join(__dirname, '..', 'rides-ui.js'), 'utf8'), rj = fs.readFileSync(path.join(__dirname, '..', 'rides.js'), 'utf8');
  const fnSrc = ui.slice(ui.indexOf('async function ridesRefresh(first) {'), ui.indexOf('\nasync function ridesRefreshOnce(first) {'));
  ok(fnSrc.length > 100 && ui.includes('refreshing: null, refreshAgain: false, refreshFirst: false,'), 'ridesRefresh + stāvoklis rides objektā');
  const log = [];
  let active = 0, maxActive = 0;
  const c = vm.createContext({ rides: { refreshing: null, refreshAgain: false, refreshFirst: false }, log, Promise,
    ridesRefreshOnce: async f => { active++; maxActive = Math.max(maxActive, active); log.push(f); await new Promise(r => setTimeout(r, 20)); active--; } });
  c.setTimeout = setTimeout;
  vm.runInContext(fnSrc + ';globalThis.R = ridesRefresh;', c);
  const R = vm.runInContext('R', c);
  const p1 = R(false), p2 = R(true), p3 = R(false);
  await Promise.all([p1, p2, p3]);
  eq(maxActive, 1, 'nekad divas vienlaicīgi');
  eq(JSON.stringify(log), '[false,true]', 'pirmā + viena atkārtota palaišana (ar first, ja kāds to prasīja), nevis trīs');
  ok(vm.runInContext('rides.refreshing', c) === null && !vm.runInContext('rides.refreshAgain', c), 'visi pabeidzas pēc atkārtotās palaišanas; pēc tam brīvs');
  await R(false); eq(log.length, 3, 'nākamā atjaunošana pēc tam — parasti');
  // Noildze: viens „iestrēdzis” pieprasījums neaptur taimera ciklu
  ok(rj.includes('const RIDE_FETCH_TIMEOUT_MS = 15000;') && rj.includes("signal: opts.signal || rideTimeoutSignal() });") && rj.includes('signal: rideTimeoutSignal(30000) });'), 'REST ~15 s, maksājumi ~30 s');
  const c2 = vm.createContext({ AbortSignal });
  vm.runInContext(rj.slice(rj.indexOf('const RIDE_FETCH_TIMEOUT_MS'), rj.indexOf('function rideRpcMissing')) + ';globalThis.S = rideTimeoutSignal;', c2);
  const sig = vm.runInContext('S', c2)(30);
  await new Promise(r => setTimeout(r, 80));
  ok(sig && sig.aborted && sig.reason && sig.reason.name === 'TimeoutError', 'pēc noildzes pieprasījums tiek pārtraukts (TimeoutError)');
});

test('10.12 A4: jautājums par ziņojumu tikai pēc brauciena — stāv ≥ 2 min vai navigācija pabeigta, ≤ 60 min, ≤ 3 pēc kārtas, ≥ 2 min starpa', () => {
  const pick = G('reportAskPick'), prune = G('reportAskPrune'), rulesAt = G('reportAskRules'), D = G('REPORT_ASK_DEFAULT');
  eq(JSON.stringify(D), JSON.stringify({ stopS: 120, afterNavEnd: true, windowMin: 60, maxRow: 3, gapS: 120 }), 'noklusējums');
  const R = rulesAt(56.95, 24.1);
  ok(R.stopS === 120 && R.windowMin === 60 && R.maxRow === 3 && R.gapS === 120 && R.afterNavEnd === true, 'Latvijā — no valstu datiem (_default.reportAsk)');
  const cd = require('../data/countries.js').CZ_COUNTRY_DATA;
  ok(cd._default.reportAsk && cd._default.reportAsk.stopS === 120, 'robežas valstu datos');
  ok(fs.readFileSync(path.join(__dirname, '..', 'country.js'), 'utf8').includes("for (const k of ['speed', 'parking', 'legal', 'money', 'reportAsk'])"), 'valsts var mainīt atsevišķus laukus');
  const T0 = 1e12, min = 60000, it = (id, o = {}) => Object.assign({ id, rid: id, type: 'police', expiresAt: T0 + 60 * min }, o);
  const q = [{ it: it('a'), at: T0 - 30 * min }, { it: it('b'), at: T0 - 5 * min }];
  const c = (o = {}) => Object.assign({ now: T0, speedKmh: 0, stoppedSince: T0 - 3 * min, navEndedAt: 0, lastAskAt: 0, askedInRow: 0, busy: false }, o);
  eq(pick(q, c()).item.it.id, 'b', 'stāv 3 min → jautā par jaunāko');
  eq(pick(q, c({ speedKmh: 40 })).reason, 'moving', 'braucot — nekad');
  eq(pick(q, c({ speedKmh: 4 })).reason, 'moving', '4 km/h — brauc');
  eq(pick(q, c({ stoppedSince: T0 - 90000 })).reason, 'not_stopped', 'luksofors / sastrēgums (1,5 min) — nejautā');
  eq(pick(q, c({ stoppedSince: 0 })).reason, 'not_stopped', 'nestāv');
  eq(pick(q, c({ stoppedSince: 0, navEndedAt: T0 - 10000 })).item.it.id, 'b', 'navigācija pabeigta — uzreiz (stāvot)');
  eq(pick(q, c({ stoppedSince: 0, navEndedAt: T0 - 10000, speedKmh: 12 })).reason, 'moving', 'pabeigta, bet vēl brauc — nē');
  eq(pick(q, c({ stoppedSince: 0, navEndedAt: T0 - 10000, rules: { afterNavEnd: false } })).reason, 'not_stopped', 'valsts var izslēgt „pēc navigācijas”');
  eq(pick(q, c({ speedKmh: null })).item.it.id, 'b', 'ātrums nav zināms — stāvēšanu nosaka vieta (app)');
  eq(pick(q, c({ lastAskAt: T0 - 60000 })).reason, 'gap', 'starp jautājumiem ≥ 2 min (arī B3)');
  eq(pick(q, c({ lastAskAt: T0 - 121000 })).item.it.id, 'b', 'pēc 2 min — atkal');
  eq(pick(q, c({ askedInRow: 3 })).reason, 'row', '≤ 3 pēc kārtas');
  eq(pick(q, c({ busy: true })).reason, 'busy', 'viens reizē');
  eq(pick([{ it: it('a'), at: T0 - 61 * min }], c()).reason, 'none', '> 60 min — vairs nejautā');
  eq(pick([{ it: it('a', { expiresAt: T0 - 1 }), at: T0 - 5 * min }], c()).reason, 'none', 'ziņojums beidzies — nejautā (serveris atteiktu)');
  eq(pick([{ it: it('a', { myVote: 'gone' }), at: T0 - 5 * min }], c()).reason, 'none', 'jau atbildēts — nē');
  eq(pick(q, c({ stoppedSince: T0 - 70000, rules: { stopS: 60 } })).item.it.id, 'b', 'valsts dati: cits stāvēšanas laiks');
  eq(prune([{ it: it('a'), at: T0 - 61 * min }, { it: it('b'), at: T0 - 1 * min }, { it: it('c', { myVote: 'still' }), at: T0 }], T0).map(x => x.it.id).join(), 'b', 'rinda: vecie un atbildētie izmesti');
  // Lietotne: braucot tikai atzīme (nekāda kartīte), kartīte tikai no reportAskTick; bez skaitītāja; sākot braukt — pazūd
  const app = czAppSrc();
  const pass = app.slice(app.indexOf('function reportPassTick('), app.indexOf('function reportStopTrack('));
  ok(pass.includes('reportsApi.pass(it.rid,') && !pass.includes('reportPromptShow') && !pass.includes('czToast'), 'braucot — tikai report_pass, ne kartīte, ne ziņa');
  const tick = app.slice(app.indexOf('function reportAskTick('), app.indexOf('function reportNavArrived('));
  ok(tick.includes('reportAskPick(reportsState.queue,') && tick.includes('reportPromptShow(p.item)') && tick.includes('CZ_STOP_ASK.lastAt = now'), 'kartīte — tikai pēc reportAskPick');
  ok(app.split('reportPromptShow(').length === 3, 'kartīti rāda tikai viena vieta');
  const st = app.slice(app.indexOf('function reportStopTrack('), app.indexOf('function reportAskTick('));
  ok(st.includes('distM(a.lat, a.lng, me.lat, me.lng) > 40') && st.includes('reportPromptHide()') && st.includes('reportsState.askedInRow = 0'), 'brauc (ātrums vai > 40 m) → kartīte pazūd, skaitītājs no jauna');
  ok(app.includes('setInterval(reportAskTick, REPORT_ASK_TICK_MS)') && app.includes("if (typeof reportNavArrived === 'function') reportNavArrived();"), 'pārbauda regulāri; navigācijas beigas');
  ok(app.includes("if (r && r.old) { reportsState.serverOld = true; return; }"), 'serveris bez Nr. 50 — nejautā vispār');
  const C = G('REPORT_TYPE_CONFIG');
  for (const k of ['police', 'camera-mobile', 'jam', 'accident', 'obstacle']) ok(C[k].questionAfter.includes('bija'), k + ': jautājums pagātnē');
});

test('10.12 A4: ReportsApi.pass — pierādījumi serverim; 404 → vecs serveris; preview ar testa projektu sūta, ar produkcijas — nē', async () => {
  const CzAuth = G('CzAuth'), ReportsApi = G('ReportsApi');
  const mem = (init = {}) => { const m = new Map(Object.entries(init)); return { getItem: k => m.has(k) ? m.get(k) : null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) }; };
  const consent = JSON.stringify({ terms: G('CZ_TERMS_VERSION'), privacy: G('CZ_PRIVACY_VERSION'), at: 'x' });
  const sess = JSON.stringify({ access_token: 'eyJ0.eyJzdWIiOiJ1MSJ9.x', refresh_token: 'r', expires_at: Date.now() + 3600e3, user_id: 'u1' });
  const mk = handler => { const calls = []; const f = async (url, o = {}) => { calls.push({ url, body: o.body }); const [st, b] = handler(url) || [200, {}];
    return { ok: st < 400, status: st, text: async () => JSON.stringify(b), json: async () => b }; }; f.calls = calls; return f; };
  const cfg = { url: 'https://x.supabase.co', anonKey: 'anon' };
  const api = f => new ReportsApi(new CzAuth(cfg, { storage: mem({ 'cz.consent': consent, 'cz.auth.session': sess }), fetch: f }));
  let f = mk(u => u.includes('report_pass') ? [200, { ok: true }] : [201, {}]);
  eq((await api(f).pass('r1', { lat: 56.9, lng: 24.1, heading: 91.6, speedKmh: 54, accuracy: 8, mock: true })).ok, true);
  const b = JSON.parse(f.calls.find(c => c.url.includes('rpc/report_pass')).body);
  ok(b.p_id === 'r1' && b.p_heading === 92 && b.p_speed_kmh === 54 && b.p_lat === 56.9 && b.p_mock === true, 'pierādījumi');
  f = mk(u => u.includes('report_pass') ? [404, { message: 'Could not find the function' }] : [201, {}]);
  ok((await api(f).pass('r1', {})).old, 'serveris bez Nr. 50 → old');
  f = mk(u => u.includes('report_pass') ? [200, { error: 'gps_suspect' }] : [201, {}]);
  let code = null; try { await api(f).pass('r1', {}); } catch (e) { code = e.code; } eq(code, 'gps_suspect');
  const errText = G('reportErrorText');
  for (const k of ['not_stopped', 'not_passed', 'too_late']) ok(errText(k) && errText(k) !== errText('xyz'), k + ' — saprotams teksts');
  // preview: ar produkcijas datubāzi — nesūta; ar testa projektu — sūta
  vm.runInContext('globalThis.window = globalThis.window || {}; window.CZ_PREVIEW = true; window.CZ_PREVIEW_TESTDB = undefined;', ctx);
  f = mk(() => [200, { ok: true }]);
  const r1 = await api(f).pass('r1', {}), r2 = await api(f).confirm('r1', 'yes', {});
  ok(r1.preview && r2.preview && !f.calls.length, 'preview ar produkcijas datubāzi — nekas netiek sūtīts');
  vm.runInContext('window.CZ_PREVIEW_TESTDB = true;', ctx);
  f = mk(u => u.includes('report_confirm') ? [200, { coins: 10 }] : [200, { ok: true }]);
  await api(f).pass('r1', {}); const r3 = await api(f).confirm('r1', 'yes', {});
  ok(r3.coins === 10 && f.calls.some(c => c.url.includes('report_pass')) && f.calls.some(c => c.url.includes('report_confirm')), 'preview ar testa projektu — sūta kā īstā lietotne');
  vm.runInContext('window.CZ_PREVIEW = undefined; window.CZ_PREVIEW_TESTDB = undefined;', ctx);
});

test('10.12 K5: privātuma politikā aprakstīti ziņojumi par problēmu ar citu dalībnieku (user_reports) — LV / EN / RU, kā kodā', () => {
  const rd = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  const sql = rd('supabase/rides-9-ratings.sql'), del = rd('supabase/account-1-delete.sql'), rides = rd('rides.js');
  // Kods: 5 iemesli, ≤ 500 zīmes, redz tikai ziņotājs (RLS), ≤ 10 dienā, ziņotāja konta dzēšana — dzēš, ziņotā — set null
  ok(sql.includes("reason in ('dangerous_driving', 'behaviour', 'no_show', 'payment', 'other')") && sql.includes('char_length(details) <= 500'), 'kods: iemesli un garums');
  ok(sql.includes('using (reporter_id = auth.uid())') && sql.includes(">= 10 then"), 'kods: redz tikai ziņotājs; 10 dienā');
  ok(del.includes('delete from user_reports where reporter_id = me;') && del.includes('update user_reports set reported_id = null where reported_id = me;'), 'kods: dzēšana');
  ok(rides.includes("['behaviour', 'Neatbilstoša uzvedība']") && rides.includes("['payment', 'Problēma ar maksājumu']"), 'lietotnes iemeslu nosaukumi');
  const T = {
    'privacy.html': ['Ziņojumi par problēmu ar citu dalībnieku</b>', 'līdz 500 zīmēm', 'Tas, par kuru ziņots, ziņojumu lietotnē neredz', 'Ne vairāk kā 10 ziņojumi dienā', 'leģitīmās intereses', '1 gads pēc izskatīšanas; dzēšot ziņotāja kontu — uzreiz', 'vērtējumi un ziņojumi par citu dalībnieku (5. punkts)'],
    'privacy-en.html': ['Reports of a problem with another participant</b>', 'up to 500 characters', 'The person reported does not see the report in the app', 'No more than 10 reports a day', 'legitimate interests', '1 year after review; when the reporter’s account is deleted — at once', 'without the reporter’s identity'],
    'privacy-ru.html': ['Жалобы на проблему с другим участником</b>', 'до 500 знаков', 'Тот, на кого жалуются, жалобу в приложении не видит', 'Не более 10 жалоб в день', 'законные интересы', '1 год после рассмотрения; при удалении аккаунта заявителя — сразу', 'без личности заявителя'],
  };
  for (const [f, need] of Object.entries(T)) { const h = rd(f); for (const n of need) ok(h.includes(n), f + ': ' + n); }
});
test('15.12 Z4 → 25.12: piekrišanas lapas mazā ekrānā — ritina iekšā, pogas apakšā vienmēr redzamas, „Izlasi līdz beigām”, mērījums tests/gate-fit.js', () => {
  const rd = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  const css = rd('style-gl.css'), html = rd('index.html'), auth = rd('auth.js');
  ok(css.includes('.cg-scroll { flex: 1; min-height: 0; overflow-y: auto;') && css.includes('.cg-bar { flex: none;'), 'teksts ritinās, pogu josla apakšā (neritinās prom)');
  ok(css.includes('@media (max-height: 640px) {') && css.includes('@media (max-width: 340px) {') && css.includes('@media (orientation: landscape) and (max-height: 500px) {'), 'kompaktāk zemos / šauros ekrānos un ainavā');
  ok(html.includes('<p class="cg-hint" aria-hidden="true">') && css.includes('.cg-read .cg-hint { opacity: 0;'), '„Izlasi līdz beigām” — pazūd, kad izlasīts');
  ok(auth.includes('sc.scrollHeight - sc.clientHeight - sc.scrollTop <= 24') && auth.includes('new ResizeObserver(() => check(p))') && auth.includes('document.fonts.ready.then('), 'izlasīts — pēc ritināšanas; pārrēķina, mainoties saturam (fonti, valoda)');
  ok(rd('.github/workflows/tests.yml').includes('node tests/gate-fit.js'), 'CI mēra lapas LV / EN / RU dažādos ekrānos');
});

Promise.all(pending).then(async () => {
  for (const t of lateTests) {
    try { await t.fn(); pass++; results[t.idx] = '  ✓ ' + t.name; }
    catch (e) { fail++; results[t.idx] = '  ✗ ' + t.name + '\n      ' + e.message; }
  }
  if (prodGuardState.escaped.length) { fail++; results.push('  ✗ 17.12: testi mēģināja sasniegt produkcijas datubāzi\n      ' + [...new Set(prodGuardState.escaped)].join(', ')); prodGuardState.escaped.length = 0; }
  console.log(results.join('\n'));
  console.log(`\n${pass} izdevās, ${fail} neizdevās`);
  process.exit(fail ? 1 : 0);
});
