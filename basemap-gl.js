// Kartes stils: skaista vektoru karte (OpenFreeMap, bez atslēgas un limitiem)
// ar mūsu krāsām, vai klasiskā OSM karte vājiem telefoniem.

// v121: tikai divi stili — tumšā (zīmes T1) un gaišā (zīmes G1). Agrākās izvēles (auto, krāsaina, klasiskā)
// tiek pārvērstas par vienu no šiem (normBasemap). Klasiskā OSM karte paliek tikai rezervei, ja vektoru stils neielādējas.
const BASEMAP_STYLES = {
  dark:     { label: 'Tumša', url: 'https://tiles.openfreemap.org/styles/dark' },
  light:    { label: 'Vienkārša gaiša', url: 'https://tiles.openfreemap.org/styles/positron' },
  // 5. posms (25.12.2026): jaunā karte A „Naktszils” / C „saules režīms” — viena bāze abām tēmām (mapstyle-gl.js pārkrāso)
  liberty:  { label: 'Naktszils', url: 'https://tiles.openfreemap.org/styles/liberty' },
};
function normBasemap(choice, prefersDark) {
  if (choice === 'dark' || choice === 'light') return choice;
  if (prefersDark == null) prefersDark = typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  return prefersDark ? 'dark' : 'light';
}

const CLASSIC_STYLE = {
  version: 8,
  glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf', // zīmju laikiem
  sources: {
    osm: {
      type: 'raster', tileSize: 256, maxzoom: 19,
      tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
      attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    },
  },
  layers: [{ id: 'osm', type: 'raster', source: 'osm' }],
};

// F18: kartes nosaukumi latviski. OpenFreeMap stili ņem name_en („Riga”, „Old Riga”, „City Canal”);
// OSM pamatnosaukums (name) Latvijā ir latviski. name:lv — ja flīzē ir; pārējie tikai rezervei (teksts nepaliek tukšs).
// V1: lietotāja valodā — name:<valoda> → name (vietējais) → name:latin → name_en. Latviešu valodā — kā līdz šim (LABEL_LV).
function czLabelExpr(lang) {
  const l = lang || (typeof czLang === 'function' && czLang()) || 'lv';
  return ['coalesce', ['get', 'name:' + l], ['get', 'name'], ['get', 'name:latin'], ['get', 'name_en']];
}
const LABEL_LV = czLabelExpr('lv');
// Vai text-field ir nosaukums (atsauce uz name / name_en / name:en / name:latin / name_int)? Ceļu numuri (ref)
// un māju numuri (housenumber) uz šiem laukiem neatsaucas — tie paliek neskarti.
function isNameLabel(tf) {
  const s = typeof tf === 'string' ? tf : JSON.stringify(tf);
  if (/housenumber|"ref"|\{ref\}/.test(s) && !/name/.test(s)) return false;
  return /\{name(:latin|:en|_en|_int)?\}|"name(:latin|:en|_en|_int|:nonlatin)?"/.test(s);
}
function localizeLabels(style) {
  const changed = [];
  for (const l of style.layers || []) {
    if (l.type !== 'symbol' || !l.layout || l.layout['text-field'] == null) continue;
    if (!isNameLabel(l.layout['text-field'])) continue;
    l.layout['text-field'] = czLabelExpr();
    changed.push(l.id);
  }
  return changed;
}

// Pielāgo stilu: bez 3D māju slāņa (ātrāk), nosaukumi latviski (visiem stiliem) un ar mūsu krāsām.
function tuneStyle(style, theme) {
  style.layers = style.layers.filter(l => l.type !== 'fill-extrusion');
  localizeLabels(style);
  // Plakanās mājas rāda arī pietuvinot (agrāk to darīja 3D slānis).
  for (const l of style.layers) {
    if (l['source-layer'] === 'building' && l.type === 'fill') delete l.maxzoom;
  }
  if (theme !== 'colorful') return style;

  const paint = (id, props) => {
    const l = style.layers.find(x => x.id === id);
    if (l) l.paint = Object.assign(l.paint || {}, props);
  };
  // Mājas: silti toņi, augstākas ēkas nedaudz tumšākas.
  const height = ['coalesce', ['get', 'render_height'], 6];
  paint('building', {
    'fill-color': ['interpolate', ['linear'], height, 0, '#f6e3c8', 10, '#efd2ae', 25, '#e6bf96', 60, '#d9a982'],
    'fill-outline-color': '#d9b892',
    'fill-opacity': 1,
  });
  paint('background', { 'background-color': '#f5f1ea' });
  paint('landuse_residential', { 'fill-color': 'hsla(36, 45%, 90%, 0.45)' });
  paint('park', { 'fill-color': '#bfe2a3', 'fill-opacity': 0.9, 'fill-outline-color': '#a9d48a' });
  paint('landcover_wood', { 'fill-color': '#9fd17f', 'fill-opacity': 0.55 });
  paint('landcover_grass', { 'fill-color': '#c4e6a9', 'fill-opacity': 0.6 });
  paint('landuse_pitch', { 'fill-color': '#c9e7b2' });
  paint('landuse_track', { 'fill-color': '#d9ead0' });
  paint('landuse_cemetery', { 'fill-color': '#cfe2bf' });
  paint('landuse_school', { 'fill-color': '#f1ecc4' });
  paint('landuse_hospital', { 'fill-color': '#fbdde3' });
  paint('water', { 'fill-color': '#93c9ef' });
  for (const id of ['waterway_river', 'waterway_other', 'waterway_tunnel']) paint(id, { 'line-color': '#93c9ef' });
  return style;
}

// Atgriež { theme, style, vector } izvēlētajam variantam.
// A2 (audits 09.12): ja OpenFreeMap neatbild BASEMAP_STYLE_MS laikā, uzreiz vienkāršā karte (agrāk — gaidīja bez ierobežojuma).
const BASEMAP_STYLE_MS = 8000;
// Audits 21.12 Nr. 32: otrā tēma — tikai no ierīces (sw.js kešs cz-tiles-v1), bez tīkla: uzreiz, arī ja tīkls „karājas”
async function cachedBasemapStyle(theme, store = (typeof caches !== 'undefined' ? caches : null)) {
  if (!store) return null;
  try {
    // CI sw-kill: caches.open izveido tukšu kešu, ja tā nav — pēc avārijas izslēgšanas (tools/sw-kill.js) lapa to atjaunoja
    // Gala pārskats: stils tagad cz-mapres-v1 (bez limita); vecākās ierīcēs vēl cz-tiles-v1
    for (const name of ['cz-mapres-v1', 'cz-tiles-v1']) {
      if (typeof store.has === 'function' && !(await store.has(name))) continue;
      const c = await store.open(name);
      const r = c && await c.match(BASEMAP_STYLES[theme].url);   // theme: dark | light | liberty
      if (r && r.ok) return await r.json();
    }
    return null;
  } catch { return null; }
}
async function fetchBasemapStyle(theme, timeoutMs) {
  const ctl = typeof AbortController === 'function' ? new AbortController() : null;
  let timer = null;
  try {
    const stop = new Promise((_, rej) => { timer = setTimeout(() => { if (ctl) ctl.abort(); rej(new Error('timeout')); }, timeoutMs); });
    return await Promise.race([stop, (async () => {
      const res = await fetch(BASEMAP_STYLES[theme].url, ctl ? { signal: ctl.signal } : undefined);
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.json();
    })()]);
  } finally { clearTimeout(timer); }
}
// Audits 21.12 Nr. 32: tēma mainās pēc saules (theme.js). Bezsaistē pēc saulrieta tumšās tēmas stils nebija saglabāts (dienā
// skatīta gaišā) → klasiskā OSM karte, kuras flīzes arī nav saglabātas → tumšs ekrāns ar vienu punktu. Abu tēmu flīzes ir tās pašas
// (/planet), atšķiras tikai stils. Tāpēc: izvēlētā tēma → otra tēma (ja tā ir ierīcē) → tikai tad klasiskā karte.
async function loadBasemapStyle(choice, timeoutMs = BASEMAP_STYLE_MS, prefs = (typeof czMapPrefs === 'function' ? czMapPrefs() : { classic: true })) {
  prefs = prefs || { classic: true };
  const theme = normBasemap(choice);
  // 5. posms: viens termiņš visai ķēdei. Liberty un vecie stili ir vienā serverī — ja tas neatbild, otrreiz gaidīt pilnu
  // termiņu nozīmētu 2× ilgāk tukšu ekrānu (outage-smoke „style hang”). Atlikušais laiks → vecais stils; nekā → kešs.
  const deadline = Date.now() + timeoutMs;
  // 5. posms: jaunā karte (ja nav izvēlēta „Klasiskā karte”). Bāze — liberty (tā pati abām tēmām: tēmas maiņa un bezsaiste —
  // no ierīces). Neizdodas — vecais stils (zemāk), tad klasiskā OSM karte.
  let triedNew = false;
  if (!prefs.classic && typeof czMapStyle === 'function') {
    triedNew = true;
    const opts = { variant: prefs.sun ? 'c' : 'a', mode: theme === 'dark' ? 'night' : 'day', buildings3d: prefs.b3d && !prefs.b3dAuto };
    let base = null;
    try { base = await fetchBasemapStyle('liberty', timeoutMs); } catch (err) { console.error('Jaunās kartes stils neielādējās', err); base = await cachedBasemapStyle('liberty'); }
    let style = null;
    if (base) try { style = czMapStyle(base, opts); } catch (err) { console.error('Jaunās kartes stils neielādējās', err); }   // pārskats: liberty formāts mainījies → vecais stils
    if (style) return { theme, style, vector: true, kind: 'new', variant: opts.variant, b3d: opts.buildings3d };
  }
  const left = triedNew ? deadline - Date.now() : timeoutMs;
  try {
    if (left < 50) { const own = await cachedBasemapStyle(theme); if (own) return { theme, style: tuneStyle(own, theme), vector: true }; throw new Error('timeout'); }
    return { theme, style: tuneStyle(await fetchBasemapStyle(theme, left), theme), vector: true };
  } catch (err) {
    console.error('Kartes stils neielādējās', err);
  }
  const alt = theme === 'dark' ? 'light' : 'dark';
  const altStyle = await cachedBasemapStyle(alt);
  if (altStyle) return { theme: alt, style: tuneStyle(altStyle, alt), vector: true, alt: true };
  return { theme: 'classic', style: CLASSIC_STYLE, vector: false };
}
// Audits 21.12 Nr. 32: ar internetu otras tēmas stilu, tā ikonas (sprite) un burtus ielādē vienreiz fonā — sw.js tos saglabā
// (cz-tiles-v1), un bezsaistē pēc tēmas maiņas karte paliek. Flīzes kopīgas — tās neielādē.
const CZ_BASEMAP_WARM = { done: new Set() };
// 5. posms: jaunajai kartei (kind 'new') abas tēmas zīmē viens stils (liberty — jau saglabāts), bet abus vecos stilus
// saglabā kā rezervi: bezsaistē bez liberty (vai ar „Klasiskā karte”) karte paliek vektoru, nevis tukša rezerves karte.
async function basemapWarm(theme, net = (typeof fetch === 'function' ? fetch : null), kind = null) {
  if (kind === 'new') { const got = []; for (const t of ['dark', 'light']) got.push(...await basemapWarmOne(t, net)); return got; }
  return basemapWarmOne(theme === 'dark' ? 'light' : theme === 'light' ? 'dark' : null, net);
}
async function basemapWarmOne(alt, net) {
  if (!alt || !net || CZ_BASEMAP_WARM.done.has(alt)) return [];
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return [];
  CZ_BASEMAP_WARM.done.add(alt);
  const got = [];
  const get = async u => { try { const r = await net(u); if (r && r.ok) { got.push(u); return r; } } catch { /* nākamreiz */ } return null; };
  const r = await get(BASEMAP_STYLES[alt].url);
  if (!r) { CZ_BASEMAP_WARM.done.delete(alt); return got; }
  let style; try { style = await r.json(); } catch { return got; }
  const dpr = typeof window !== 'undefined' && window.devicePixelRatio > 1 ? '@2x' : '';
  for (const s of [].concat(style.sprite || []).map(x => (typeof x === 'string' ? x : x && x.url)).filter(Boolean)) {
    await get(s + dpr + '.json'); await get(s + dpr + '.png');
  }
  const fonts = new Set();
  for (const l of style.layers || []) { const f = l.layout && l.layout['text-font']; if (Array.isArray(f) && f.every(x => typeof x === 'string')) fonts.add(f.join(',')); }
  // Tā pati adrese, ko pieprasa MapLibre (fontstack ar komatiem, bez kodēšanas) — citādi sw.js kešā cita atslēga
  const ranges = ['0-255', '256-511'].concat(typeof czLang === 'function' && czLang() === 'ru' ? ['1024-1279'] : []);   // latīņu, ā č ē ģ…, kirilica
  if (style.glyphs) for (const f of [...fonts].slice(0, 6)) for (const range of ranges) {
    await get(style.glyphs.replace('{fontstack}', f).replace('{range}', range));
  }
  return got;
}

// A2 (audits 09.12): OpenFreeMap nestrādā → vienkāršā karte; lietotājam to pasaka (citādi karte izskatās „salūzusi”).
// Paziņojums (parkToast) ielādējas vēlāk (lazy.js) — līdz tam gaida (≤ 15 s), citādi ziņu uzreiz pārrakstītu GPS statuss.
function basemapDownNotice(bm, n = 0) {
  if (bm.vector || typeof czToast !== 'function' || (n && typeof state !== 'undefined' && state.vector)) return;
  if (typeof parkToast !== 'function' && n < 15) { setTimeout(() => basemapDownNotice(bm, n + 1), 1000); return; }
  czToast('Pilnā karte šobrīd nav pieejama — rādu vienkāršo karti. Ceļa zīmes var būt mazāk precīzas.', true);
}

// Audits 21.12 Nr. 32: kad karte jau ielādēta, fonā (ar sw.js) saglabā arī otras tēmas stilu — tēma mainās pēc saules
function basemapWarmLater(bm) {
  if (!bm || !bm.vector || typeof basemapWarm !== 'function') return;
  if (!(navigator.serviceWorker && navigator.serviceWorker.controller)) return;   // bez sw.js (Android, pirmā atvēršana) nav kur saglabāt
  setTimeout(() => { basemapWarm(bm.theme, undefined, bm.kind).catch(() => {}); }, 15000);
}
// Audits 21.12 Nr. 32: cik pamatkartes flīžu šim stilam ielādētas. Bez interneta un bez nevienas flīzes — paziņojums saka godīgi,
// ka karte šai vietai nav saglabāta (pwa.js), nevis „rāda saglabāto karti”.
const czMapTiles = { ok: 0, base: new Set() };
function czMapTilesWatch(map) {
  const reset = () => {
    const st = map.getStyle && map.getStyle();
    czMapTiles.base = new Set(Object.entries((st && st.sources) || {}).filter(([, s]) => s && (s.type === 'vector' || s.type === 'raster')).map(([id]) => id));
    czMapTiles.ok = 0;
  };
  map.on('style.load', reset);
  map.on('data', e => {
    if (e && e.tile && e.sourceId && czMapTiles.base.has(e.sourceId) && e.tile.state === 'loaded') {
      if (!czMapTiles.ok++ && typeof czPwaMapEmpty === 'function') czPwaMapEmpty(window, false);
    }
  });
  map.on('idle', () => {
    if (typeof czPwaMapEmpty === 'function' && navigator.onLine === false) czPwaMapEmpty(window, czMapTiles.ok === 0);
  });
  if (map.isStyleLoaded && map.isStyleLoaded()) reset();
}

if (typeof module !== 'undefined') module.exports = { basemapDownNotice, basemapWarm, basemapWarmLater, czMapTilesWatch, czMapTiles, CZ_BASEMAP_WARM, cachedBasemapStyle, loadBasemapStyle, BASEMAP_STYLE_MS, CLASSIC_STYLE, tuneStyle, localizeLabels, isNameLabel, LABEL_LV, czLabelExpr, BASEMAP_STYLES, normBasemap };
