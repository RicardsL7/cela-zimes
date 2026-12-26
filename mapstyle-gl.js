// Ceļa Zīmes — jaunā karte (vizuālā pārveide, 5. posms, 25.12.2026; īpašnieka izvēle: A „Naktszils”, C — ieslēdzams „saules
// režīms”, B atmests). Bāze — OpenFreeMap „liberty” (pilnā OpenMapTiles shēma: ceļu klases, POI, ēkas; tās pašas bezmaksas flīzes
// https://tiles.openfreemap.org/planet, avots „openmaptiles” — roads-gl.js, park-dest-gl.js u. c. strādā kā līdz šim), pārkrāsota
// pēc paletes. Iestatījumi (Kartes attēlojums): „Saules režīms” (C — lielāks kontrasts), „3D ēkas” (pēc noklusējuma ieslēgtas —
// zemas, daļēji caurspīdīgas; lēnā telefonā izslēdzas pašas), „Klasiskā karte” (iepriekšējais izskats — vienu laidienu).
// Tīrās funkcijas (czMapStyle, czMapPrefs, czB3dSlow) — tests/run.js; pārlūkā — basemap-gl.js loadBasemapStyle.

// Paletes. A — pārskata labojumi (dizaina plāns): naktī maršruts (#5ab8ff) skaidri atšķiras no galvenajiem ceļiem (galvenie —
// pelēkzili, šosejas — dzintara), dienā ceļu malas tumšākas (saulē redzamas). Diena — kā Waze (26.12.2026, zemāk).
const CZ_MAP_PALETTES = {
  a: {
    night: { bg: '#1b2638', res: '#202d42', park: '#1d4a3c', wood: '#1f4a38', water: '#0f3d6b', bld: '#27364d', bldLine: '#30425e', bld3d: '#2e3e58',
      path: '#33445e', svc: '#2f3f58', svcCase: '#1b2638', min: '#3b4e6c', minCase: '#1a2435', sec: '#4f6487', secCase: '#18212f', pri: '#5d6f92', priCase: '#151d2a', mw: '#8c7a4c', mwCase: '#121926',
      rail: '#3d4b63', label: '#d5e0f0', labelHalo: '#1b2638', road: '#c3d0e3', roadHalo: '#1b2638', poi: '#a9bddc', poiHalo: '#1b2638', waterLabel: '#6f9cc8', place: '#e7eef9' },
    // 26.12.2026 (īpašnieks, kā Waze — variants 1 „Balti pelēks”): maigi balts/pelēks fons, ceļi balti ar smalku pelēku malu,
    // BEZ dzeltenajiem ceļiem (galvenie — tikai nedaudz tumšāka mala), parki / meži ļoti gaiši zaļgani, ūdens maigi zils.
    // Galveno ceļu malas ≥ 2,5 : 1 pret fonu (saulē redzamas), nosaukumi ≥ 7 : 1.
    day: { bg: '#f2f3f5', res: '#eceef1', park: '#dcefd5', wood: '#d3eacb', water: '#a9d4f5', bld: '#e3e5e9', bldLine: '#d3d6dc', bld3d: '#e8eaee',
      path: '#dfe2e7', svc: '#ffffff', svcCase: '#d0d5dc', min: '#ffffff', minCase: '#c3c9d2', sec: '#ffffff', secCase: '#8e9aab', pri: '#ffffff', priCase: '#8592a3', mw: '#fbfcfd', mwCase: '#7c8899',
      rail: '#cfd3d9', label: '#3a4556', labelHalo: '#ffffff', road: '#3e4859', roadHalo: '#ffffff', poi: '#56627a', poiHalo: '#ffffff', waterLabel: '#3f78ab', place: '#2a3442' },
  },
  // C — „saules režīms”: maksimāla salasāmība (saule dienā, tumsa naktī), mazāk krāsu
  c: {
    night: { bg: '#0c1016', res: '#10151d', park: '#10301f', wood: '#113321', water: '#0a3157', bld: '#161c25', bldLine: '#1e2632', bld3d: '#1b222d',
      path: '#2a323e', svc: '#2c3542', svcCase: '#0c1016', min: '#465263', minCase: '#05070a', sec: '#6b7890', secCase: '#05070a', pri: '#eef2f7', priCase: '#05070a', mw: '#fff0c8', mwCase: '#05070a',
      rail: '#2c3440', label: '#ffffff', labelHalo: '#000000', road: '#ffffff', roadHalo: '#000000', poi: '#d9e2ee', poiHalo: '#000000', waterLabel: '#7fb2e0', place: '#ffffff' },
    day: { bg: '#ffffff', res: '#f6f7f8', park: '#bfe5ae', wood: '#b2dc9f', water: '#86c4f0', bld: '#e4e7eb', bldLine: '#c3c9d1', bld3d: '#eceef1',
      path: '#c9cfd7', svc: '#ffffff', svcCase: '#8c96a3', min: '#ffffff', minCase: '#7d8794', sec: '#ffffff', secCase: '#5e6874', pri: '#ffe98f', priCase: '#7a6a2a', mw: '#ffc966', mwCase: '#6b4a10',
      rail: '#9aa3ae', label: '#0d1117', labelHalo: '#ffffff', road: '#111111', roadHalo: '#ffffff', poi: '#2c3440', poiHalo: '#ffffff', waterLabel: '#1f6aa8', place: '#000000' },
  },
};
// Noderīgie POI (kā Waze: veikali, degviela, stāvvietas, slimnīcas…), ne visi — karte nav pārblīvēta
const CZ_POI_CLASSES = ['grocery', 'shop', 'fuel', 'parking', 'hospital', 'pharmacy', 'fast_food', 'restaurant', 'cafe', 'car', 'school', 'college', 'police', 'fire_station', 'town_hall', 'stadium', 'attraction', 'museum', 'theatre', 'cinema', 'lodging', 'bus', 'railway', 'charging_station'];
// 26.12.2026 (īpašnieks, kā Waze): vietu ikonas kartes fonā NErāda nekad (arī pārlūkojot) — tikai daži maigi teksta nosaukumi
// svarīgākajām vietām (lielveikali, tirdzniecības centri, degviela, slimnīcas): slānis cz_poi_nav. liberty poi_* slāņi paliek stilā
// paslēpti (visibility none). Meklēšanas / „Atrast tuvumā” rezultāti, zīmes un ziņojumi — savi slāņi, tos tas neskar.
const CZ_POI_NAV = { subclass: ['supermarket', 'mall', 'hospital'], cls: ['fuel'], minzoom: 14.5 };
const CZ_POI_SOFT = { minzoom: { poi_r1: 15, poi_r7: 16, poi_r20: 17, poi_transit: 16 }, icon: { night: 0.7, day: 0.8 }, text: { night: 0.8, day: 0.85 } };
const CZ_POI_DUP_M = 300;   // viens nosaukums vienai vietai: tas pats nosaukums tuvāk par 300 m — rāda vienu (svarīgāko)
// 3D ēkas: zemas (augstums × 0,45, ne vairāk par 28 m) un daļēji caurspīdīgas — neaizsedz bultu, zīmes un maršrutu
const CZ_B3D = { k: 0.45, maxH: 28, minzoom: 15, opacity: { night: 0.5, day: 0.55 } };

// Ceļi platāki (karte nav „tukša”, ielas lasāmas): reizina platuma izteiksmes izvades vērtības
function czScaleWidth(w, k) {
  if (typeof w === 'number') return w * k;
  if (Array.isArray(w) && w[0] === 'interpolate') return w.map((v, i) => (i > 3 && i % 2 === 0 && typeof v === 'number' ? v * k : v));
  if (w && Array.isArray(w.stops)) return Object.assign({}, w, { stops: w.stops.map(([z, v]) => [z, typeof v === 'number' ? v * k : v]) });
  return w;
}
// Kurai ceļu klasei pieder slānis (liberty slāņu nosaukumi)
function czRoadClass(id) {
  if (/rail/.test(id)) return 'rail';
  if (/motorway/.test(id)) return 'mw';
  if (/trunk_primary/.test(id)) return 'pri';
  if (/secondary_tertiary/.test(id)) return 'sec';
  if (/service_track/.test(id)) return 'svc';
  if (/path_pedestrian/.test(id)) return 'path';
  if (/minor|street|link/.test(id)) return 'min';
  return null;
}
// Stils no liberty bāzes. o: { variant: 'a' | 'c', mode: 'night' | 'day', buildings3d, label } (label — nosaukumu izteiksme)
function czMapStyle(base, o = {}) {
  const s = JSON.parse(JSON.stringify(base)), mode = o.mode === 'day' ? 'day' : 'night', P = (CZ_MAP_PALETTES[o.variant] || CZ_MAP_PALETTES.a)[mode];
  const label = o.label || (typeof czLabelExpr === 'function' ? czLabelExpr() : ['coalesce', ['get', 'name:lv'], ['get', 'name'], ['get', 'name_en']]);
  s.layers = s.layers.filter(l => l.type !== 'raster' && (o.buildings3d || l.type !== 'fill-extrusion'));
  if (s.sources) for (const [k, v] of Object.entries(s.sources)) if (v && v.type === 'raster') delete s.sources[k];   // reljefa ēnojums — nevajag
  const set = (l, k, v) => { l.paint = l.paint || {}; l.paint[k] = v; };
  let navLayer = null;
  for (const l of s.layers) {
    const id = l.id, sl = l['source-layer'];
    if (l.type === 'symbol' && l.layout && l.layout['text-field'] && /name/.test(JSON.stringify(l.layout['text-field']))) l.layout['text-field'] = label;
    if (id === 'background') set(l, 'background-color', P.bg);
    else if (id === 'landuse_residential') { set(l, 'fill-color', P.res); set(l, 'fill-opacity', 1); }
    else if (id === 'park') { set(l, 'fill-color', P.park); set(l, 'fill-opacity', 1); }
    else if (id === 'park_outline') set(l, 'line-opacity', 0);
    else if (/landcover_(wood|grass|wetland)|landuse_(pitch|track|cemetery)/.test(id)) { set(l, 'fill-color', P.wood); set(l, 'fill-opacity', 0.8); delete l.paint['fill-pattern']; }
    else if (/^aeroway/.test(id)) set(l, l.type === 'fill' ? 'fill-color' : 'line-color', l.type === 'fill' ? P.res : P.path);
    else if (/landuse_(school|hospital)|landcover_(sand|ice)/.test(id)) { set(l, 'fill-color', P.res); if (/landcover/.test(id)) set(l, 'fill-opacity', 1); }   // pārskats: smiltis (Jūrmala) naktī — nevis spilgti dzeltenas
    else if (id === 'water') set(l, 'fill-color', P.water);
    else if (/^waterway/.test(id) && l.type === 'line') set(l, 'line-color', P.water);
    else if (id === 'building') { set(l, 'fill-color', P.bld); set(l, 'fill-outline-color', P.bldLine); set(l, 'fill-opacity', 1); delete l.maxzoom; }
    else if (l.type === 'fill-extrusion') {
      set(l, 'fill-extrusion-color', P.bld3d); set(l, 'fill-extrusion-opacity', CZ_B3D.opacity[mode]);
      set(l, 'fill-extrusion-height', ['min', CZ_B3D.maxH, ['*', CZ_B3D.k, ['coalesce', ['get', 'render_height'], 6]]]);
      set(l, 'fill-extrusion-base', ['min', CZ_B3D.maxH, ['*', CZ_B3D.k, ['coalesce', ['get', 'render_min_height'], 0]]]);
      l.minzoom = Math.max(l.minzoom || 0, CZ_B3D.minzoom);
    } else if (l.type === 'line' && sl === 'transportation') {
      const c = czRoadClass(id);
      if (!c) continue;
      if (c === 'rail') { set(l, 'line-color', P.rail); continue; }
      set(l, 'line-color', /casing/.test(id) ? P[c + 'Case'] || P.minCase : P[c]);
      if (c !== 'path' && l.paint['line-width'] != null) l.paint['line-width'] = czScaleWidth(l.paint['line-width'], c === 'mw' ? 1.2 : 1.4);
      if (/tunnel/.test(id)) set(l, 'line-opacity', 0.5);
    } else if (l.type === 'fill' && sl === 'transportation') {   // gājēju laukumi: bez gaišās svītrotās faktūras (naktī žilbina)
      set(l, 'fill-color', /pattern|pedestrian/.test(id) ? P.path : P.svc); delete l.paint['fill-pattern'];
      if (/pattern|pedestrian/.test(id)) set(l, 'fill-opacity', 0.6);
    }
    else if (/^highway-name/.test(id)) { set(l, 'text-color', P.road); set(l, 'text-halo-color', P.roadHalo); set(l, 'text-halo-width', 1.6); }
    else if (/^highway-shield|road_shield/.test(id)) { /* ceļu numuri — kā liberty */ }
    else if (/^label_/.test(id)) { set(l, 'text-color', P.place); set(l, 'text-halo-color', P.labelHalo); set(l, 'text-halo-width', 1.8); }
    else if (/^water(way_line|_name)/.test(id)) { set(l, 'text-color', P.waterLabel); set(l, 'text-halo-color', P.bg); }
    else if (id === 'poi_transit') {   // pārskats: naktī — ne balts oreols
      set(l, 'text-color', P.poi); set(l, 'text-halo-color', P.poiHalo); set(l, 'text-halo-width', 1.4); czPoiSoft(l, mode);
      l.minzoom = Math.max(l.minzoom || 0, CZ_POI_SOFT.minzoom.poi_transit);
      l.layout = Object.assign({}, l.layout, { visibility: 'none' });   // pieturas — nekad
    } else if (/^poi_/.test(id)) {
      set(l, 'text-color', P.poi); set(l, 'text-halo-color', P.poiHalo); set(l, 'text-halo-width', 1.4);
      l.layout = Object.assign({}, l.layout, { 'text-font': ['Noto Sans Regular'], 'text-size': 12 });
      l.filter = ['all', l.filter || true, ['in', ['get', 'class'], ['literal', CZ_POI_CLASSES]]];
      l.minzoom = Math.max(l.minzoom || 0, CZ_POI_SOFT.minzoom[id] || 16);
      czPoiSoft(l, mode);
      l.layout.visibility = 'none';
      if (id === 'poi_r1' && !navLayer) navLayer = czPoiNavLayer(l, P, label);
    } else if (id === 'airport') { set(l, 'text-color', P.poi); set(l, 'text-halo-color', P.poiHalo); }
    else if (/^boundary/.test(id) && l.type === 'line') set(l, 'line-color', P.rail);
    else if (/oneway|one_way/.test(id)) set(l, 'icon-opacity', mode === 'night' ? 0.35 : 0.5);
  }
  if (navLayer) { const k = s.layers.findIndex(l => l.id === 'poi_transit'); s.layers.splice(k >= 0 ? k + 1 : s.layers.length, 0, navLayer); }
  return s;
}
// Maigāk: ikonas un teksts daļēji caurspīdīgi; dublikāts (feature-state dup — czPoiDedupe) — nerāda
function czPoiSoft(l, mode) {
  const dup = v => ['case', ['boolean', ['feature-state', 'dup'], false], 0, v];
  l.paint = l.paint || {};
  l.paint['icon-opacity'] = dup(CZ_POI_SOFT.icon[mode]); l.paint['text-opacity'] = dup(CZ_POI_SOFT.text[mode]);
}
// Vietu slānis: tikai teksts (bez ikonām), maigs, tikai svarīgākās vietas — vienmēr (navigācijā un pārlūkojot)
function czPoiNavLayer(src, P, label) {
  return { id: 'cz_poi_nav', type: 'symbol', source: src.source, 'source-layer': 'poi', minzoom: CZ_POI_NAV.minzoom,
    filter: ['any', ['in', ['get', 'subclass'], ['literal', CZ_POI_NAV.subclass]], ['in', ['get', 'class'], ['literal', CZ_POI_NAV.cls]]],
    layout: { visibility: 'visible', 'text-field': label, 'text-font': ['Noto Sans Regular'], 'text-size': 12, 'text-max-width': 8, 'text-padding': 12, 'symbol-sort-key': ['get', 'rank'] },
    paint: { 'text-color': P.poi, 'text-halo-color': P.poiHalo, 'text-halo-width': 1.4, 'text-opacity': ['case', ['boolean', ['feature-state', 'dup'], false], 0, 0.75] } };
}
// Pure: kuri id jāpaslēpj — tas pats nosaukums tuvāk par CZ_POI_DUP_M; paliek svarīgākais (mazākais rank, tad mazākais id)
function czPoiDupIds(items, maxM = CZ_POI_DUP_M) {
  const hide = new Set(), byName = new Map();
  for (const it of items) { if (!it.name || it.id == null) continue; const k = it.name.trim().toLowerCase(); if (!byName.has(k)) byName.set(k, []); byName.get(k).push(it); }
  const dist = (a, b) => { const r = Math.PI / 180, x = (b.lng - a.lng) * Math.cos((a.lat + b.lat) / 2 * r), y = b.lat - a.lat; return Math.sqrt(x * x + y * y) * 111320; };
  for (const list of byName.values()) {
    if (list.length < 2) continue;
    const uniq = [...new Map(list.map(it => [it.id, it])).values()].sort((a, b) => (a.rank || 99) - (b.rank || 99) || a.id - b.id);
    const kept = [];
    for (const it of uniq) { if (kept.some(k => dist(k, it) < maxM)) hide.add(it.id); else kept.push(it); }
  }
  return hide;
}

// Iestatījumi (localStorage cz.map*): classic — iepriekšējais izskats; sun — saules režīms (C); b3d — 3D ēkas (noklusējums: jā);
// b3dAuto — lēnā telefonā izslēgts automātiski (iestatījums paliek „ieslēgts”, bet ēkas nerāda, līdz lietotājs ieslēdz no jauna)
// Pārskats: bloķētās krātuves režīmā jau `localStorage` nolasīšana met SecurityError — tikai try iekšā (citādi karte neielādējas)
// Gala pārskats (īpašnieks 26.12.2026): vājā telefonā 3D ēkas pēc noklusējuma izslēgtas (iestatījumos var ieslēgt).
// Vājš: atmiņa ≤ 2 GB vai ≤ 4 kodoli. Apple ierīces (iPhone, iPad, Mac) — nekad: Safari nedod atmiņu un kodolu skaitu rāda
// samazinātu (privātums), tāpēc jauns iPhone citādi izskatītos „vājš”. Pure — tests/run.js.
function czWeakDevice(d) {
  if (!d && typeof window === 'undefined') return false;   // ne pārlūks (testi, Node)
  const nav = d || (typeof navigator !== 'undefined' ? navigator : {});
  const ua = String(nav.userAgent || ''), mem = nav.deviceMemory, cores = nav.hardwareConcurrency;
  if (/iPhone|iPad|iPod|Macintosh|Mac OS X/.test(ua) || (nav.platform === 'MacIntel' && nav.maxTouchPoints > 1)) return false;
  return (typeof mem === 'number' && mem > 0 && mem <= 2) || (typeof cores === 'number' && cores > 0 && cores <= 4);
}
function czMapPrefs(ls, dev) {
  const g = (k, d) => { try { const st = ls !== undefined ? ls : (typeof localStorage !== 'undefined' ? localStorage : null); const v = st && st.getItem('cz.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } };
  return { classic: g('mapClassic', false) === true, sun: g('mapSun', false) === true, b3d: g('map3d', !czWeakDevice(dev)) !== false, b3dAuto: g('map3dAuto', false) === true };
}
function czMapPrefSet(k, v) { try { localStorage.setItem('cz.' + k, JSON.stringify(v)); } catch { /* privātais režīms */ } }

// Lēns telefons: kadru laiki (ms) logā. Lēns, ja mediāna > 40 ms (< 25 kadri/s; iPhone taupīšanas režīms 30 kadri/s = 33 ms — tas nav lēns)
function czB3dSlow(frames) {
  if (!frames || frames.length < 60) return false;
  const s = frames.slice().sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)] > 40;
}

// ---------- Pārlūkā ----------
// Navigācijā mēra kadrus (8 s logi); divi lēni logi pēc kārtas, kamēr 3D ēkas redzamas → izslēdz tās (un paziņo vienreiz)
// Pārskats: kadrus skaita TIKAI, kad ir ko mērīt (navigācija, 3D ēkas redzamas, tuvinājums ≥ 15, lapa redzama) — citādi
// nekāds darbs katrā kadrā (akumulators; „Klasiskā karte” — kā agrāk). Pārbaude reizi sekundē; mērīšana — rAF, apstājas pati.
const czB3d = { raf: 0, frames: [], slow: 0, last: 0, t0: 0, tick: 0 };
function czB3dMeasurable() {
  const on = typeof map !== 'undefined' && map && map.getLayer && map.getLayer('building-3d') && map.getLayoutProperty('building-3d', 'visibility') !== 'none';
  const nav = typeof state !== 'undefined' && state.nav && state.nav.active;
  return !!(on && nav && map.getZoom() >= CZ_B3D.minzoom && !(typeof document !== 'undefined' && document.hidden));
}
function czB3dOff() {
  czMapPrefSet('map3dAuto', true);
  try { map.setLayoutProperty('building-3d', 'visibility', 'none'); } catch { /* stils mainās */ }
  const el = typeof document !== 'undefined' && document.getElementById('map3d');
  if (el) el.checked = false;   // pārskats: slēdzis rāda patieso stāvokli — ieslēgt var ar vienu pieskārienu
  if (typeof czToast === 'function') czToast(typeof czT === 'function' ? czT('3D ēkas izslēgtas — telefons tās nevelk. Ieslēgt var Iestatījumos.') : '3D ēkas izslēgtas — telefons tās nevelk. Ieslēgt var Iestatījumos.');
}
function czB3dWatch() {
  if (czB3d.tick || typeof requestAnimationFrame !== 'function' || typeof setInterval !== 'function') return;
  czB3d.tick = setInterval(() => { if (!czB3d.raf && czB3dMeasurable()) czB3d.raf = requestAnimationFrame(step); }, 1000);
  const step = ts => {
    czB3d.raf = 0;
    if (!czB3dMeasurable()) { czB3d.frames = []; czB3d.last = 0; czB3d.t0 = 0; return; }
    if (czB3d.last) czB3d.frames.push(ts - czB3d.last);
    czB3d.last = ts;
    if (!czB3d.t0) czB3d.t0 = ts;
    if (ts - czB3d.t0 > 8000) {
      czB3d.slow = czB3dSlow(czB3d.frames) ? czB3d.slow + 1 : 0;
      czB3d.frames = []; czB3d.t0 = ts;
      if (czB3d.slow >= 2) { czB3dOff(); czB3d.slow = 0; return; }
    }
    czB3d.raf = requestAnimationFrame(step);
  };
}
// Iestatījumu slēdži (Kartes attēlojums) → stils no jauna (applyBasemap app-gl.js)
function czMapPrefsWire() {
  const p = czMapPrefs(), $$ = id => document.getElementById(id);
  const sw = [['mapSun', 'mapSun', p.sun], ['map3d', 'map3d', p.b3d && !p.b3dAuto], ['mapClassic', 'mapClassic', p.classic]];
  for (const [id, key, val] of sw) {
    const el = $$(id);
    if (!el || el._czWired) continue;
    el._czWired = true;
    el.checked = !!val;
    el.addEventListener('change', () => {
      czMapPrefSet(key, el.checked);
      if (key === 'map3d') czMapPrefSet('map3dAuto', false);   // lietotāja izvēle ir noteicošā
      czMapPrefsSync();
      if (typeof map !== 'undefined' && map && typeof applyBasemap === 'function' && typeof state !== 'undefined') applyBasemap(state.basemap);
    });
  }
  czMapPrefsSync();
  czB3dWatch();
}
// Klasiskajā kartē saules režīms un 3D ēkas nav pieejami (vecais stils) — slēdži blāvi
function czMapPrefsSync() {
  const p = czMapPrefs();
  for (const id of ['mapSun', 'map3d']) { const el = document.getElementById(id); if (el) { el.disabled = p.classic; const row = el.closest && el.closest('.set-row'); if (row) row.classList.toggle('set-off', p.classic); } }
}
// Vietas: tikai teksta slānis, ikonas nekad (pēc stila maiņas — no jauna).
// Slāņu saraksts — vienreiz pēc stila ielādes (map.getStyle() serializē visu stilu — ne katrā html klases maiņā)
const czPoiSt = { layers: null, nav: null };
function czPoiLayers() {
  if (czPoiSt.layers) return czPoiSt.layers;
  let st = null; try { st = map.getStyle(); } catch { /* */ } if (!st || !st.layers) return [];
  czPoiSt.layers = st.layers.filter(l => /^poi_/.test(l.id) || l.id === 'cz_poi_nav').map(l => l.id);
  return czPoiSt.layers;
}
function czPoiMode(force) {
  // Pārskats: ne isStyleLoaded() (false, kamēr ielādējas flīzes) — slāņu īpašības var mainīt, tiklīdz stils apstrādāts
  if (typeof map === 'undefined' || !map || !map.getLayer) return;
  if (!force && czPoiSt.nav === true) return;                       // jau sakārtots šim stilam
  let has = false; try { has = !!map.getLayer('cz_poi_nav'); } catch { /* stils vēl nav */ }
  if (!has) { czPoiSt.nav = null; return; }                         // klasiskā karte / stils vēl nav — kā agrāk
  czPoiSt.nav = true;
  for (const id of czPoiLayers()) {   // ikonas — nekad; teksta nosaukumi — vienmēr (arī ja kāds stils tos atstājis citādi)
    const want = id === 'cz_poi_nav' ? 'visible' : 'none';
    if (map.getLayoutProperty(id, 'visibility') !== want) try { map.setLayoutProperty(id, 'visibility', want); } catch { /* */ }
  }
}
const czPoiDup = { ids: new Set(), t: 0 };
function czPoiDedupe() {
  if (typeof map === 'undefined' || !map || !map.queryRenderedFeatures || !map.isStyleLoaded()) return;
  const layers = czPoiLayers().filter(id => map.getLayer(id) && map.getLayoutProperty(id, 'visibility') !== 'none');
  if (!layers.length) return;
  let feats = [];
  try { feats = map.queryRenderedFeatures({ layers }); } catch { return; }
  const items = feats.filter(f => f.id != null).map(f => ({ id: f.id, name: f.properties && (f.properties['name:lv'] || f.properties.name), rank: f.properties && f.properties.rank, lng: f.geometry.coordinates[0], lat: f.geometry.coordinates[1], src: f.source, sl: f.sourceLayer }));
  const hide = czPoiDupIds(items), src = feats[0] ? { source: feats[0].source, sourceLayer: feats[0].sourceLayer } : null;
  if (!src) return;
  for (const id of czPoiDup.ids) if (!hide.has(id)) try { map.setFeatureState(Object.assign({ id }, src), { dup: false }); } catch { /* */ }
  for (const id of hide) if (!czPoiDup.ids.has(id)) try { map.setFeatureState(Object.assign({ id }, src), { dup: true }); } catch { /* */ }
  czPoiDup.ids = hide;
}
function czPoiWire() {
  if (typeof map === 'undefined' || !map || !map.on) { setTimeout(czPoiWire, 500); return; }
  if (map._czPoi) return;
  map._czPoi = true;
  // jauns stils (tēma, saules režīms, 3D) — 'style.load' (ne 'styledata': tas nāk arī pie katras slāņa īpašības maiņas)
  map.on('style.load', () => { czPoiDup.ids = new Set(); czPoiSt.layers = null; czPoiSt.nav = null; setTimeout(() => czPoiMode(true), 0); });
  map.on('idle', () => { czPoiMode(); clearTimeout(czPoiDup.t); czPoiDup.t = setTimeout(czPoiDedupe, 300); });   // drošības tīkls
  czPoiMode(true);
}
if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  setTimeout(czPoiWire, 0);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => { try { czMapPrefsWire(); } catch (e) { console.warn('mapstyle', e); } });
  else setTimeout(() => { try { czMapPrefsWire(); } catch (e) { console.warn('mapstyle', e); } }, 0);
}

if (typeof module !== 'undefined') module.exports = { czWeakDevice, CZ_POI_NAV, CZ_POI_SOFT, czPoiDupIds, czPoiSoft, CZ_MAP_PALETTES, CZ_POI_CLASSES, CZ_B3D, czMapStyle, czMapPrefs, czB3dSlow, czRoadClass, czScaleWidth, czB3dWatch, czB3dOff, czB3d };
