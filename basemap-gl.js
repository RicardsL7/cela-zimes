// Kartes stils: skaista vektoru karte (OpenFreeMap, bez atslēgas un limitiem)
// ar mūsu krāsām, vai klasiskā OSM karte vājiem telefoniem.

// v121: tikai divi stili — tumšā (zīmes T1) un gaišā (zīmes G1). Agrākās izvēles (auto, krāsaina, klasiskā)
// tiek pārvērstas par vienu no šiem (normBasemap). Klasiskā OSM karte paliek tikai rezervei, ja vektoru stils neielādējas.
const BASEMAP_STYLES = {
  dark:     { label: 'Tumša', url: 'https://tiles.openfreemap.org/styles/dark' },
  light:    { label: 'Vienkārša gaiša', url: 'https://tiles.openfreemap.org/styles/positron' },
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
async function loadBasemapStyle(choice, timeoutMs = BASEMAP_STYLE_MS) {
  const theme = normBasemap(choice);
  const ctl = typeof AbortController === 'function' ? new AbortController() : null;
  let timer = null;
  try {
    const stop = new Promise((_, rej) => { timer = setTimeout(() => { if (ctl) ctl.abort(); rej(new Error('timeout')); }, timeoutMs); });
    const style = await Promise.race([stop, (async () => {
      const res = await fetch(BASEMAP_STYLES[theme].url, ctl ? { signal: ctl.signal } : undefined);
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.json();
    })()]);
    return { theme, style: tuneStyle(style, theme), vector: true };
  } catch (err) {
    console.error('Kartes stils neielādējās', err);
    return { theme: 'classic', style: CLASSIC_STYLE, vector: false };
  } finally { clearTimeout(timer); }
}

// A2 (audits 09.12): OpenFreeMap nestrādā → vienkāršā karte; lietotājam to pasaka (citādi karte izskatās „salūzusi”).
// Paziņojums (parkToast) ielādējas vēlāk (lazy.js) — līdz tam gaida (≤ 15 s), citādi ziņu uzreiz pārrakstītu GPS statuss.
function basemapDownNotice(bm, n = 0) {
  if (bm.vector || typeof czToast !== 'function' || (n && typeof state !== 'undefined' && state.vector)) return;
  if (typeof parkToast !== 'function' && n < 15) { setTimeout(() => basemapDownNotice(bm, n + 1), 1000); return; }
  czToast('Pilnā karte šobrīd nav pieejama — rādu vienkāršo karti. Ceļa zīmes var būt mazāk precīzas.', true);
}

if (typeof module !== 'undefined') module.exports = { basemapDownNotice, loadBasemapStyle, BASEMAP_STYLE_MS, CLASSIC_STYLE, tuneStyle, localizeLabels, isNameLabel, LABEL_LV, czLabelExpr, BASEMAP_STYLES, normBasemap };
