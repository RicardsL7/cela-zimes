// Meklēšanas 2. slānis (24.12.2026): Overture Maps vietas kā papildu avots galamērķa meklēšanai Latvijā.
// GitHub Action reizi mēnesī (.github/workflows/overture-data.yml):
//   python3 tools/overture-extract.py LV lv.ndjson        (Overture S3 → valsts vietas, NDJSON)
//   node tools/build-overture-places.mjs lv.ndjson LV     (filtri, dublikāti, šūnas)
// Rezultāts: data/overture-places/index.json un names_<rinda>_<kolonna>.json — tāda pati forma kā OSM nosaukumu rādītājam
// (tools/build-osm-places.mjs czPlaceNames): [nosaukums, veids, lat, lon, id, adrese]. Lietotne tos izmanto TIKAI tukšumu
// aizpildīšanai (search.js searchNeedsFill) — ja Photon, Nominatim un OSM nakts dati nedod labu atbildi.
// Filtri (īpašnieka lēmums 24.12.2026): confidence ≥ 0,7; bez ierakstiem, kuru vienīgais avots ir Foursquare (tie bieži
// novecojuši, un tiem cita licence — Apache-2.0; arī kopā ar citiem avotiem); bez slēgtām vietām; bez nosaukumiem, kas ir adrese; bez dabas objektiem, pieminekļiem un ierakstiem bez
// veida; viena vieta vienreiz (tas pats nosaukums ≤ 60 m); ja tā pati vieta ir OSM (nosaukums sakrīt / ietver ≤ 120 m) — OSM.
// Licence: Overture places — CDLA-Permissive-2.0 (AllThePlaces daļa — CC0-1.0); teksts data/overture-places/LICENSE.txt.
import { createReadStream } from 'node:fs';
import { mkdir, writeFile, readFile, readdir, rm } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const S = require('../search.js');
const P = require('../places.js');
export const OVERTURE_CELL = P.PLACE_FILE_CELL;
export const OVERTURE_MIN_CONF = 0.7;
export const OVERTURE_MIN_PLACES = { LV: 10000 };   // ja ievade nepilnīga — vecos datus NEPĀRRAKSTA

// Veidi, ko neņemam: dabas objekti un vietas, ko OSM apraksta labāk; pieminekļi; organizācijas bez apmeklējamas vietas;
// pakalpojumi, kurus parasti sniedz mājās vai pie klienta (adrese bieži ir privātpersonas dzīvesvieta)
export const OVERTURE_SKIP = new Set(['lake', 'beach', 'park', 'river', 'bridge', 'mountain', 'forest', 'geographic_entities', 'national_park',
  'nature_reserve', 'canal', 'waterfall', 'land_feature', 'garden', 'public_plaza', 'public_fountain', 'historic_site', 'monument',
  'sculpture_statue', 'recreational_trail_or_path', 'sport_league', 'sport_team', 'political_organization', 'military_site', 'jail_or_prison',
  'psychic_advising', 'astrological_advising', 'event_or_party_service', 'home_service', 'playground', 'dog_park', 'hot_springs', 'pier']);
// Overture veids → OSM veids tiem, ko meklēšana salīdzina ar vārdiem „viesnīca”, „aptieka” … (search.js SEARCH_GENERIC_KIND)
export const OVERTURE_KIND = {
  hotel: 'tourism=hotel', lodging: 'tourism=hotel', resort: 'tourism=hotel', inn: 'tourism=hotel', bed_and_breakfast: 'tourism=guest_house',
  private_lodging: 'tourism=guest_house', campground: 'tourism=camp_site',
  restaurant: 'amenity=restaurant', casual_eatery: 'amenity=restaurant', food_and_drink: 'amenity=restaurant', fast_food_restaurant: 'amenity=fast_food',
  food_truck_stand: 'amenity=fast_food', cafe: 'amenity=cafe', coffee_shop: 'amenity=cafe', smoothie_juice_bar: 'amenity=cafe',
  bar: 'amenity=bar', lounge: 'amenity=bar', brewery: 'amenity=pub', dance_club: 'amenity=nightclub', alcoholic_beverage_venue: 'amenity=bar',
  pharmacy_and_drug_store: 'amenity=pharmacy', hospital: 'amenity=hospital', emergency_department: 'amenity=hospital',
  dental_clinic: 'amenity=clinic', outpatient_care_facility: 'amenity=clinic', primary_care_or_general_clinic: 'amenity=clinic', pediatric_clinic: 'amenity=clinic',
  diagnostics_imaging_or_lab_service: 'healthcare=laboratory', health_care: 'healthcare=yes', medical_service: 'healthcare=yes',
  museum: 'tourism=museum', art_gallery: 'tourism=gallery', theatre_venue: 'amenity=theatre', performing_arts_venue: 'amenity=theatre',
  parking: 'amenity=parking', parking_lot: 'amenity=parking', parking_garage: 'amenity=parking',
  gas_station: 'amenity=fuel', ev_charging_station: 'amenity=charging_station', shopping_mall: 'shop=mall', shopping: 'shop=yes',
  food_and_beverage_store: 'shop=yes', convenience_store: 'shop=convenience', superstore: 'shop=supermarket', department_store: 'shop=department_store',
};
export function czOvertureKind(cat) { return OVERTURE_KIND[cat] || (cat && /_store$/.test(cat) ? 'shop=yes' : 'overture=' + (cat || '')); }

// Nosaukums, kas nav vietas nosaukums: tikai cipari / zīmes, „@lietotājs”, adrese („Dārza iela 24”)
export function czOvertureNameOk(n) {
  const s = String(n || '').trim();
  if (!/\p{L}/u.test(s) || s.startsWith('@')) return false;
  if (/^[\p{L} .-]+ (iela|gatve|bulvāris|prospekts|šoseja|ceļš|laukums|aleja)\s*\d+[a-z]?(\s*[-/k]\s*\d+)?$/iu.test(s)) return false;
  return true;
}
// Viens NDJSON ieraksts (tools/overture-extract.py) → vai ņemt
export function czOvertureKeep(r, country = 'LV') {
  if (!r || !r.name || r.name.length < 2 || r.name.length > 120) return false;
  if (!(r.conf >= OVERTURE_MIN_CONF)) return false;
  if (r.status === 'permanently_closed' || r.status === 'temporarily_closed') return false;
  const src = (r.src || []).filter(s => s !== 'Overture');
  // Bez Foursquare vispār: Overture sakritušām vietām atribūtus ņem no viena avota — tas var būt Foursquare (Apache-2.0)
  if (!src.length || src.includes('Foursquare')) return false;
  if (!r.cat || OVERTURE_SKIP.has(r.cat)) return false;
  if (!czOvertureNameOk(r.name)) return false;
  return Number.isFinite(r.lat) && Number.isFinite(r.lon) && country.length === 2;
}

// Režģis tuvuma meklēšanai: šūna ~139 m × ~150 m Latvijā (≥ 120 m — kaimiņšūnas aptver visu 120 m attālumu)
function grid(points) {
  const g = new Map();
  for (const p of points) { const k = Math.round(p.lat * 800) + '_' + Math.round(p.lon * 400); if (!g.has(k)) g.set(k, []); g.get(k).push(p); }
  return g;
}
function* near(g, lat, lon) {
  const a = Math.round(lat * 800), b = Math.round(lon * 400);
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) yield* (g.get((a + i) + '_' + (b + j)) || []);
}
const sameName = (a, b) => !!a && !!b && (a === b || (Math.min(a.length, b.length) >= 4 && (a.includes(b) || b.includes(a))));

// ieraksti (jau filtrēti) + OSM nosaukumu rindas → [nosaukums, veids, lat, lon, id, adrese] pa šūnām
export function czOvertureNames(records, osmRows = [], C = OVERTURE_CELL) {
  const osm = grid(osmRows.map(r => ({ lat: r[2], lon: r[3], f: S.searchFold(r[0]) })));
  // viena vieta vienreiz: tas pats nosaukums ≤ 60 m — paliek ticamākais
  const recs = records.map(r => Object.assign({}, r, { f: S.searchFold(r.name) })).sort((a, b) => b.conf - a.conf || (a.id < b.id ? -1 : 1));
  const kept = [], kg = new Map(), stats = { osm: 0, dup: 0 };
  for (const r of recs) {
    if (!r.f) continue;
    let skip = false;
    for (const o of near(osm, r.lat, r.lon)) if (sameName(r.f, o.f) && S.searchDistKm({ lat: r.lat, lng: r.lon }, { lat: o.lat, lng: o.lon }) <= 0.12) { skip = true; stats.osm++; break; }
    if (skip) continue;
    const k = Math.round(r.lat * 800) + '_' + Math.round(r.lon * 400);
    for (const o of near(kg, r.lat, r.lon)) if (o.f === r.f && S.searchDistKm({ lat: r.lat, lng: r.lon }, { lat: o.lat, lng: o.lon }) <= 0.06) { skip = true; stats.dup++; break; }
    if (skip) continue;
    if (!kg.has(k)) kg.set(k, []);
    kg.get(k).push(r); kept.push(r);
  }
  const cells = new Map();
  for (const r of kept) {
    const key = Math.floor(r.lat / C) + '_' + Math.floor(r.lon / C);
    if (!cells.has(key)) cells.set(key, []);
    cells.get(key).push([r.name, czOvertureKind(r.cat), r.lat, r.lon, 'O' + String(r.id).slice(0, 16), r.addr || '']);
  }
  for (const rows of cells.values()) rows.sort((a, b) => a[4] < b[4] ? -1 : a[4] > b[4] ? 1 : 0);
  return { cells, stats, count: kept.length };
}

async function readNdjson(file) {
  const out = [];
  for await (const line of createInterface({ input: createReadStream(file), crlfDelay: Infinity })) if (line.trim()) out.push(JSON.parse(line));
  return out;
}
async function osmNameRows() {
  const dir = new URL('../data/osm-places/', import.meta.url), rows = [];
  for (const f of await readdir(dir)) if (/^names_\d+_\d+\.json$/.test(f)) rows.push(...JSON.parse(await readFile(new URL(f, dir), 'utf8')).rows);
  return rows;
}

async function main(file, country) {
  if (!/^[A-Z]{2}$/.test(country || '')) throw new Error('Norādi valsti (ISO 3166-1, piem. LV)');
  const all = await readNdjson(file);
  const recs = all.filter(r => czOvertureKeep(r, country));
  const osm = await osmNameRows();
  if (!osm.length) throw new Error('Nav OSM nosaukumu rādītāja (data/osm-places/names_*.json) — dublikātus nevar izmest');
  const { cells, stats, count } = czOvertureNames(recs, osm);
  console.log(`Overture: ${all.length} ierakstu, pēc filtriem ${recs.length}, OSM dublikāti ${stats.osm}, iekšējie dublikāti ${stats.dup}, paliek ${count}`);
  if (count < (OVERTURE_MIN_PLACES[country] || 1000)) throw new Error('Par maz vietu — vecos datus nepārraksta');
  let release = '';
  try { release = (await readFile(file + '.release', 'utf8')).trim(); } catch { /* nav */ }
  const out = new URL('../data/overture-places/', import.meta.url);
  for (const f of await readdir(out).catch(() => [])) if (/^names_\d+_\d+\.json$/.test(f)) await rm(new URL(f, out));
  await mkdir(out, { recursive: true });
  const index = { v: 1, country, cell: OVERTURE_CELL, release, count, names: [...cells.keys()].sort() };
  let bytes = 0;
  for (const [k, rows] of cells) { const s = JSON.stringify({ v: 1, rows }); bytes += s.length; await writeFile(new URL('names_' + k + '.json', out), s); }
  await writeFile(new URL('index.json', out), JSON.stringify(index));
  console.log(`Faili: ${cells.size}, ${(bytes / 1048576).toFixed(1)} MB`);
}

if (process.argv[1] && import.meta.url === new URL('file://' + process.argv[1]).href) {
  main(process.argv[2], process.argv[3]).catch(e => { console.error(e); process.exit(1); });
}
