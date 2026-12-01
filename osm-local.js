// Ceļa Zīmes — A4 (01.12.2026): uzticamība bez ārējiem serveriem (Overpass).
//   • Latvijā OSM zīmes / ātrumi / laika ierobežojumi no nakts datiem data/osm-signs (tools/build-osm-signs.mjs), Overpass — ārpus tiem;
//   • Overpass neatbild → saglabātās šūnas līdz 14 dienām + skaidrs paziņojums;
//   • maršruta koridors — nakts datu faili gar maršrutu iepriekš (bez tīkla tie jau ir telefonā).
// Klasisks skripts pirms app-gl.js: augšējā līmenī tikai konstantes; app-gl.js / app-osm-gl.js nosaukumus (state, CELL,
// processOsmElements, splitByCells, osmApplied, setStatus) izmanto tikai funkcijās (izsauc pēc palaišanas).
const OSM_STALE_MAX_AGE = 14 * 24 * 3600 * 1000;   // A4: Overpass neatbild → rāda saglabāto līdz 14 dienām (cachePrune — 14 d.)

// ---------- A4: Latvijas zīmju dati bez Overpass (data/osm-signs — GitHub tos atjauno katru nakti, tools/build-osm-signs.mjs) ----------
// Faili pa 0,05° (5×5 lietotnes šūnas) — tas pats saturs kā buildQuery. Latvijā vispirms tie; Overpass — tikai ārpus tiem.
let osmSignIdx;                                     // undefined — vēl nav; null — nav pieejams
const osmSignFiles = new Map(), OSM_FILE_K = 5;     // 0,05 / CELL
async function osmSignIndex() {
  if (osmSignIdx !== undefined) return osmSignIdx;
  try {
    const r = await fetch('data/osm-signs/index.json', { cache: 'no-cache' });
    osmSignIdx = r.ok ? await r.json() : null;
    if (osmSignIdx) osmSignIdx.set = new Set(osmSignIdx.files || []);
  } catch { osmSignIdx = undefined; return null; }  // tīkla kļūda — mēģinās nākamreiz
  return osmSignIdx;
}
function osmSignFile(k) {
  if (!osmSignFiles.has(k)) osmSignFiles.set(k, fetch('data/osm-signs/f_' + k + '.json').then(r => r.ok ? r.json() : null).catch(() => null)
    .then(v => { if (!v) osmSignFiles.delete(k); return v; }));
  return osmSignFiles.get(k);
}
const osmFileOf = c => { const [la, lo] = c.split(':').map(Number); return Math.floor(la / OSM_FILE_K) + '_' + Math.floor(lo / OSM_FILE_K); };
// Šūna pilnībā Latvijā (visi 4 stūri) — ja tai nav faila, tur vienkārši nav datu (Overpass nav jājautā)
function osmCellInLv(c) {
  if (typeof czCountryAt !== 'function') return false;
  const [la, lo] = c.split(':').map(Number);
  return [[0, 0], [1, 0], [0, 1], [1, 1]].every(([a, b]) => { const k = czCountryAt((la + a) * CELL - a * 1e-6, (lo + b) * CELL - b * 1e-6); return !!k && k.code === 'LV'; });
}
// Trūkstošās šūnas no nakts datiem → { done: šūnas, kas nokārtotas, added }
async function osmLoadFiles(missing) {
  const done = new Set(); let added = 0;
  const idx = await osmSignIndex();
  if (!idx) return { done, added };
  const byFile = new Map();
  for (const c of missing) {
    const k = osmFileOf(c);
    if (idx.set.has(k)) { if (!byFile.has(k)) byFile.set(k, []); byFile.get(k).push(c); }
    else if (osmCellInLv(c)) { done.add(c); state.loadedCells.add(c); cachePut('osm', c, []); }
  }
  const keys = [...byFile.keys()].slice(0, 9);
  const files = await Promise.all(keys.map(osmSignFile));
  keys.forEach((k, i) => {
    const f = files[i];
    if (!f) return;                                 // neielādējās — šīm šūnām Overpass
    added += processOsmElements(f.elements);
    const parts = splitByCells(f.elements || [], byFile.get(k));
    for (const c of byFile.get(k)) { done.add(c); state.loadedCells.add(c); cachePut('osm', c, parts.get(c)); }
  });
  return { done, added };
}
// A4: Overpass neatbild → saglabātās šūnas (līdz 14 d.) un skaidrs paziņojums (ne biežāk kā reizi 10 min)
let osmNoticeAt = 0;
async function osmStaleFallback(missing) {
  const old = await Promise.all(missing.map(c => cacheGet('osm', c, OSM_STALE_MAX_AGE)));
  let added = 0, any = false;
  old.forEach(v => { if (v) { any = true; added += processOsmElements(v); } });
  if (any) osmApplied(added);
  if (Date.now() - osmNoticeAt > 600000) {
    osmNoticeAt = Date.now();
    setStatus(any ? 'OSM serveris neatbild — rādu saglabātās ceļa zīmes (līdz 14 dienām vecas).'
      : 'OSM serveris neatbild — OSM ceļa zīmes šeit pagaidām nav; mēģinās vēlreiz.');
  }
  return any;
}
// A4: maršruta koridors — nakts datu faili gar maršrutu iepriekš (pārlūks / sw.js tos saglabā; bez tīkla tie jau ir telefonā)
async function osmPrefetchRoute(route) {
  const idx = route && route.coords && await osmSignIndex();
  if (!idx) return 0;
  const want = new Set();
  for (let i = 0; i < route.coords.length && want.size < 60; i += 5) {
    const [lng, lat] = route.coords[i], c = Math.floor(lat / CELL) + ':' + Math.floor(lng / CELL), k = osmFileOf(c);
    if (idx.set.has(k) && !osmSignFiles.has(k)) want.add(k);
  }
  for (const k of want) osmSignFile(k);
  return want.size;
}
