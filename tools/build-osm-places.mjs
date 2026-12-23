// „Atrast tuvumā” Latvijā bez Photon un Overpass (09.12.2026) — sagatavo GitHub Action reizi diennaktī (osm-data.yml):
//   osmium tags-filter lv.osm.pbf <CZ_PLACE_FILTERS> -o places.osm   (XML; ar atsauktajiem punktiem / ceļiem)
//   node tools/build-osm-places.mjs places.osm LV   (LV — izraksta valsts, ISO 3166-1; lietotne nakts datus lieto tikai tajā)
// Rezultāts: data/osm-places/index.json un data/osm-places/<kategorija>_<rinda>_<kolonna>.json (faili pa 0,25°).
// Elementi ir tādā pašā formā kā Overpass „out center tags” (places.js buildPlacesQuery) — lietotne tos apstrādā ar to pašu
// parsePlaces. Kategorijas nosaka places.js placeCatsOf — tas pats filtrs, ko sūta Overpass (tests salīdzina).
import { mkdir, writeFile, rm } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';
import { createRequire } from 'node:module';
import { czReadOsmXml, czElBox } from './build-osm-signs.mjs';

const require = createRequire(import.meta.url);
const P = require('../places.js');
export const FILE_CELL = P.PLACE_FILE_CELL;

// osmium tags-filter izteiksmes no PLACE_CATEGORIES (pirmais katras alternatīvas nosacījums; precīzi atlasa placeCatsOf)
export function czPlaceFilters() {
  const byKey = new Map();
  for (const c of P.PLACE_CATEGORIES) for (const q of c.q) {
    const d = P.placeFilterParse(q)[0];
    if (!d || (d.op !== '=' && d.op !== '~')) throw new Error('Neatbalstīts filtrs: ' + q);
    let vals;
    if (d.op === '=') vals = [d.v];
    else { const m = /^\^\(([a-z_|]+)\)\$$/.exec(d.v); if (!m) throw new Error('Neatbalstīts filtrs: ' + q); vals = m[1].split('|'); }
    if (!byKey.has(d.k)) byKey.set(d.k, new Set());
    for (const v of vals) byKey.get(d.k).add(v);
  }
  return [...byKey].map(([k, vs]) => 'nwr/' + k + '=' + [...vs].sort().join(','));
}
// Birkas, ko lietotne izmanto (places.js: nosaukums, adrese, darba laiks un tā pārbaudes datums, kontakti, maksa, uzlāde, mazgātava, kategorija)
const KEEP_TAG = /^(name|name:(lv|en|ru)|brand|operator|network|opening_hours|check_date|check_date:opening_hours|addr:street|addr:housenumber|access|fee|capacity|phone|mobile|contact:(phone|mobile|website)|website|url|self_service|automated|hand_wash|car_wash:hand|charging_station:output|socket:[a-z0-9_]+(:output)?|amenity|shop|tourism|leisure|emergency|social_facility)$/;
// Lasot OSM XML, izmet to pašu, ko zīmēm (tools/build-osm-signs.mjs DROP_TAG), izņemot darba laika pārbaudes datumu (23.12.2026)
export const PLACE_DROP_TAG = /^(name:|old_name|alt_name|official_name|int_name|loc_name|note|fixme|FIXME|description|wikidata|wikipedia|created_by|check_date:(?!opening_hours$)|survey|mapillary|image)/;
const r5 = v => Math.round(v * 1e5) / 1e5;

// OSM elementi (czReadOsmXml forma) → { kategorija → { fails → [Overpass „out center tags” elementi] } }
export function czPlaceFiles(elements, C = FILE_CELL) {
  const out = new Map(), count = {};
  for (const el of elements) {
    const cats = P.placeCatsOf(el.tags);
    if (!cats.length) continue;
    const b = czElBox(el);
    if (!b) continue;
    const lat = r5((b[0] + b[2]) / 2), lon = r5((b[1] + b[3]) / 2);     // Overpass „center” — robežu centrs
    const tags = {};
    for (const [k, v] of Object.entries(el.tags)) if (KEEP_TAG.test(k)) tags[k] = v;
    const o = el.type === 'node' ? { type: 'node', id: el.id, lat, lon, tags } : { type: el.type, id: el.id, center: { lat, lon }, tags };
    const key = Math.floor(lat / C) + '_' + Math.floor(lon / C);
    for (const cat of cats) {
      count[cat] = (count[cat] || 0) + 1;
      if (!out.has(cat)) out.set(cat, new Map());
      const m = out.get(cat);
      if (!m.has(key)) m.set(key, []);
      m.get(key).push(o);
    }
  }
  return { files: out, count };
}
// Minimālais apjoms Latvijai — ja ievade ir nepilnīga, vecos datus NEPĀRRAKSTA
export const MIN_PLACES = { all: 5000, fuel: 200, food: 500, parking: 1000 };

async function main(file, country, osmTs) {
  if (!/^[A-Z]{2}$/.test(country || '')) throw new Error('Norādi valsti (ISO 3166-1, piem. LV)');
  const lines = createInterface({ input: createReadStream(file), crlfDelay: Infinity });
  const els = await czReadOsmXml(lines, (type, t) => P.placeCatsOf(t).length > 0, PLACE_DROP_TAG);
  const { files, count } = czPlaceFiles(els);
  const all = Object.values(count).reduce((a, b) => a + b, 0);
  console.log('Vietas:', all, JSON.stringify(count));
  for (const [k, n] of Object.entries(MIN_PLACES)) if ((k === 'all' ? all : count[k] || 0) < n) throw new Error('Par maz datu (' + k + ') — vecos failus nepārraksta');
  const out = new URL('../data/osm-places/', import.meta.url);
  await rm(out, { recursive: true, force: true });
  await mkdir(out, { recursive: true });
  const index = { v: 1, country, cell: FILE_CELL, osm: osmTs || '', files: {} };
  let bytes = 0, n = 0;
  for (const [cat, m] of [...files].sort()) {
    index.files[cat] = [...m.keys()].sort();
    for (const [k, list] of m) {
      list.sort((a, b) => a.id - b.id);
      const s = JSON.stringify({ v: 1, elements: list });
      bytes += s.length; n++;
      await writeFile(new URL(cat + '_' + k + '.json', out), s);
    }
  }
  await writeFile(new URL('index.json', out), JSON.stringify(index));
  console.log(`Faili: ${n}, ${(bytes / 1048576).toFixed(1)} MB`);
}

if (process.argv[1] && import.meta.url === new URL('file://' + process.argv[1]).href) {
  main(process.argv[2], process.argv[3], process.env.OSM_TS).catch(e => { console.error(e); process.exit(1); });
}
