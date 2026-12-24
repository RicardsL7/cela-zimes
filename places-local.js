// Ceļa Zīmes — „Atrast tuvumā” uzreiz no nakts datiem (09.12.2026).
// data/osm-places: GitHub katru nakti no valsts OSM izraksta sagatavo vietas visām kategorijām (tools/build-osm-places.mjs) —
// pašlaik Latvijai (index.json country). Tur vietas parādās uzreiz, arī ja Photon un Overpass neatbild; ārpus datu valsts —
// tīkls (app-places-gl.js placesNet). Pie robežas (aplis daļēji ārpus valsts) nakts datiem fonā pievieno arī tīkla rezultātus.
// Klasisks skripts pirms app-places-gl.js; augšējā līmenī tikai konstantes / mainīgie.
let placesIdx;                                       // undefined — vēl nav; null — nav pieejams
const placesFiles = new Map();
async function placesLocalIndex() {
  if (placesIdx !== undefined) return placesIdx;
  try {
    const r = await fetch('data/osm-places/index.json', { cache: 'no-cache' });
    placesIdx = r.ok ? await r.json() : null;
    if (placesIdx) placesIdx.sets = Object.fromEntries(Object.entries(placesIdx.files || {}).map(([k, v]) => [k, new Set(v)]));
  } catch { placesIdx = undefined; return null; }    // tīkla kļūda — mēģinās nākamreiz
  return placesIdx;
}
function placesLocalFile(cat, k, dir = 'osm-places') {
  const id = cat + '_' + k, key = dir === 'osm-places' ? id : dir + '/' + id;
  if (!placesFiles.has(key)) placesFiles.set(key, fetch('data/' + dir + '/' + id + '.json').then(r => r.ok ? r.json() : null).catch(() => null)
    .then(v => { if (!v) placesFiles.delete(key); return v; }));
  return placesFiles.get(key);
}
// → null (šeit nakts datu nav vai tie neielādējās — jāizmanto tīkls) | { places, radius, edge }
async function placesLocal(catId, c) {
  const idx = await placesLocalIndex();
  if (!idx || !idx.country || !idx.sets || !idx.sets[catId]) return null;
  const at = typeof czCountryAt === 'function' ? czCountryAt(c.lat, c.lng) : null;
  if (!at || at.code !== idx.country) return null;
  const set = idx.sets[catId];
  let places = [], radius = 0;
  for (const r of PLACES_RADII_M) {
    const keys = placeFileKeys(c.lat, c.lng, r, idx.cell).filter(k => set.has(k));
    const files = await Promise.all(keys.map(k => placesLocalFile(catId, k)));
    if (files.some(f => !f)) return null;            // fails neielādējās (bez tīkla un nav saglabāts) — tīkls
    places = placesFromLocal(files.flatMap(f => f.elements || []), catId, c.lat, c.lng, r);
    radius = r;
    if (places.length >= 5) break;
  }
  return { places, radius, edge: !placeCircleIn(c.lat, c.lng, radius, idx.country, czCountryAt) };
}
// Meklēšana 3 (24.12.2026): nosaukumu rādītājs (names_*.json) 3 × 3 šūnās ap c — galamērķa meklēšanai (search.js searchLocal).
// → rindas | null (nav datu valstī / rādītāja vēl nav / fails neielādējās). Faili paliek atmiņā (placesFiles).
// Meklēšana, 2. slānis (24.12.2026): rindām klāt (neuzskaitāms lauks .ov) Overture vietas tajās pašās šūnās; 3. slānis — lietotāju
// pievienotās vietas (user-places.js czUserPlacesRows) kā parastas rindas (arī ārpus datu valsts)
// (data/overture-places, tools/build-overture-places.mjs) — search.js searchAddLocal tās izmanto tikai tukšumu aizpildīšanai.
async function placesLocalNames(c) {
  if (!c) return null;
  const at = typeof czCountryAt === 'function' ? czCountryAt(c.lat, c.lng) : null;
  // Paralēli; OSM rindas negaida Overture ilgāk par 150 ms (Rīgas šūna ~1 MB): ja Overture vēl ielādējas — šoreiz bez tām
  // (fails paliek atmiņā nākamajai meklēšanai)
  const ovP = placesOvertureIndex().then(ov => placesNameRows(ov, at, c, 'overture-places')).catch(() => null);
  // 3. slānis: lietotāju pievienotās vietas (user-places.js) — visur, ne tikai datu valstī; tāpat ≤ 150 ms
  const upP = typeof czUserPlacesRows === 'function' ? czUserPlacesRows(c).catch(() => null) : Promise.resolve(null);
  const osm = await placesNameRows(await placesLocalIndex(), at, c, 'osm-places');
  const late = p => Promise.race([p, new Promise(r => setTimeout(() => r(null), 150))]);
  const [ov, up] = await Promise.all([late(ovP), late(upP)]);
  if (!osm && !(up && up.length)) return null;
  const rows = (osm || []).concat(up || []);
  Object.defineProperty(rows, 'ov', { value: ov || [], enumerable: false });
  return rows;
}
// 3 × 3 šūnas ap c no rādītāja idx (tikai datu valstī) → rindas | null
async function placesNameRows(idx, at, c, dir) {
  if (!idx || !idx.country || !Array.isArray(idx.names) || !at || at.code !== idx.country) return null;
  const C = idx.cell, r = Math.floor(c.lat / C), k = Math.floor(c.lng / C), have = new Set(idx.names), keys = [];
  for (let a = r - 1; a <= r + 1; a++) for (let b = k - 1; b <= k + 1; b++) if (have.has(a + '_' + b)) keys.push(a + '_' + b);
  const files = await Promise.all(keys.map(x => placesLocalFile('names', x, dir)));
  return files.flatMap(f => (f && f.rows) || []);
}
let placesOvIdx;                                     // undefined — vēl nav; null — nav pieejams
async function placesOvertureIndex() {
  if (placesOvIdx !== undefined) return placesOvIdx;
  try { const r = await fetch('data/overture-places/index.json', { cache: 'no-cache' }); placesOvIdx = r.ok ? await r.json() : null; }
  catch { placesOvIdx = undefined; return null; }
  return placesOvIdx;
}
