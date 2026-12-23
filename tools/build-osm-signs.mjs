// A4 (01.12.2026): Latvijas OSM zīmes, ātrumi un laika ierobežojumi bez Overpass — sagatavo GitHub Action reizi diennaktī.
//   osmium tags-filter lv.osm.pbf <CZ_SIGN_FILTERS> -o signs.osm   (XML; ar atsauktajiem punktiem / ceļiem)
//   node tools/build-osm-signs.mjs signs.osm
// Rezultāts: data/osm-signs/index.json un data/osm-signs/f_<rinda>_<kolonna>.json (faili pa 0,05°; lietotnes šūna — 0,01°).
// Faila elementi ir tādā pašā formā kā Overpass „out body geom” (app-osm-gl.js buildQuery) — lietotne tos apstrādā ar to pašu
// kodu (processOsmElements). Lietotne vispirms ņem šos failus (Latvijā), Overpass — tikai tur, kur failu nav (ārzemēs).
// Saturs = TIEŠI tas pats vaicājums kā buildQuery (tests salīdzina): ja maina vienu, jāmaina otrs.
import { mkdir, writeFile, rm } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';

export const FILE_CELL = 0.05;
// osmium tags-filter izteiksmes (plašāk par vajadzīgo — precīzi atlasa czSignMatch)
export const CZ_SIGN_FILTERS = [
  'n/traffic_sign', 'n/highway=stop,give_way,traffic_signals,crossing,speed_camera', 'n/traffic_calming', 'n/railway=level_crossing', 'n/hazard',
  'w/hazard', 'w/highway=construction,living_street', 'w/maxspeed', 'w/maxspeed:type', 'w/source:maxspeed', 'w/maxspeed:conditional',
  'w/access:conditional', 'w/motor_vehicle:conditional', 'w/parking:both:restriction:conditional', 'w/parking:left:restriction:conditional',
  'w/parking:right:restriction:conditional', 'r/restriction:conditional', 'r/hour_on',
];
// Vai elements atbilst buildQuery (app-osm-gl.js) — tieši tie paši nosacījumi
export function czSignMatch(type, t) {
  if (!t) return false;
  if (type === 'node') return t.traffic_sign != null || /^(stop|give_way|traffic_signals|crossing|speed_camera)$/.test(t.highway || '')
    || t.traffic_calming != null || t.railway === 'level_crossing' || t.hazard != null;
  if (type === 'way') {
    if (t.highway == null) return false;
    return t.hazard != null || t.highway === 'construction' || t.maxspeed != null || t['maxspeed:type'] != null || t['source:maxspeed'] != null
      || t.highway === 'living_street' || t['maxspeed:conditional'] != null || t['access:conditional'] != null || t['motor_vehicle:conditional'] != null
      || t['parking:both:restriction:conditional'] != null || t['parking:left:restriction:conditional'] != null || t['parking:right:restriction:conditional'] != null;
  }
  if (type === 'relation') return t.type === 'restriction' && (t['restriction:conditional'] != null || t.hour_on != null);
  return false;
}
// Tagi, kurus lietotne nelieto (tikai apjoms) — pārējie paliek, lai uzvedība = Overpass
const DROP_TAG = /^(name:|old_name|alt_name|official_name|int_name|loc_name|note|fixme|FIXME|description|wikidata|wikipedia|created_by|check_date|survey|mapillary|image)/;
const r5 = v => Math.round(v * 1e5) / 1e5;
const unesc = s => s.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const attrs = s => { const o = {}; for (const m of s.matchAll(/(\w+)="([^"]*)"/g)) o[m[1]] = unesc(m[2]); return o; };

// OSM XML (osmium) → Overpass elementi. Lasa pa rindām (osmium raksta katru elementu / tagu savā rindā).
// match — kuri elementi vajadzīgi (noklusēti zīmes; „Atrast tuvumā” nakts dati — tools/build-osm-places.mjs)
export async function czReadOsmXml(lines, match = czSignMatch, drop = DROP_TAG) {
  const nodes = new Map(), ways = [], rels = [], tagged = [];
  let cur = null;
  const end = () => {
    if (!cur) return;
    if (cur.type === 'node') { if (cur.tags) tagged.push(cur); }
    else if (cur.type === 'way') ways.push(cur); else rels.push(cur);
    cur = null;
  };
  for await (const raw of lines) {
    const l = raw.trim();
    let m;
    if ((m = /^<node\b([^>]*?)(\/?)>$/.exec(l))) {
      end();
      const a = attrs(m[1]), n = { type: 'node', id: +a.id, lat: r5(+a.lat), lon: r5(+a.lon) };
      nodes.set(n.id, n);
      if (!m[2]) cur = n;
    } else if ((m = /^<(way|relation)\b([^>]*?)(\/?)>$/.exec(l))) {
      end();
      const a = attrs(m[2]); cur = { type: m[1], id: +a.id, nd: [], members: [] };
      if (m[3]) end();
    } else if (cur && (m = /^<tag\b([^>]*)\/>$/.exec(l))) {
      const a = attrs(m[1]);
      if (!drop.test(a.k)) (cur.tags = cur.tags || {})[a.k] = a.v;
    } else if (cur && (m = /^<nd\b([^>]*)\/>$/.exec(l))) cur.nd.push(+attrs(m[1]).ref);
    else if (cur && (m = /^<member\b([^>]*)\/>$/.exec(l))) { const a = attrs(m[1]); cur.members.push({ type: a.type, ref: +a.ref, role: a.role || '' }); }
    else if (/^<\/(node|way|relation)>$/.test(l)) end();
  }
  end();
  const geom = ids => ids.map(id => nodes.get(id)).filter(Boolean).map(n => ({ lat: n.lat, lon: n.lon }));
  const wayGeom = new Map(ways.map(w => [w.id, geom(w.nd)]));
  const out = [];
  for (const n of tagged) if (match('node', n.tags)) out.push({ type: 'node', id: n.id, lat: n.lat, lon: n.lon, tags: n.tags });
  for (const w of ways) if (match('way', w.tags)) { const g = wayGeom.get(w.id); if (g.length >= 2) out.push({ type: 'way', id: w.id, tags: w.tags, geometry: g }); }
  for (const r of rels) {
    if (!match('relation', r.tags)) continue;
    const members = r.members.map(mb => {
      if (mb.type === 'node') { const n = nodes.get(mb.ref); return n ? { type: 'node', ref: mb.ref, role: mb.role, lat: n.lat, lon: n.lon } : { type: 'node', ref: mb.ref, role: mb.role }; }
      if (mb.type === 'way') { const g = wayGeom.get(mb.ref); return g && g.length ? { type: 'way', ref: mb.ref, role: mb.role, geometry: g } : { type: 'way', ref: mb.ref, role: mb.role }; }
      return { type: mb.type, ref: mb.ref, role: mb.role };
    });
    out.push({ type: 'relation', id: r.id, tags: r.tags, members });
  }
  return out;
}

// Elementa robežas (kā app-osm-gl.js osmElementBox)
export function czElBox(el) {
  let s = 90, w = 180, n = -90, e = -180, any = false;
  const add = (la, lo) => { if (la == null || lo == null) return; any = true; s = Math.min(s, la); n = Math.max(n, la); w = Math.min(w, lo); e = Math.max(e, lo); };
  add(el.lat, el.lon);
  for (const g of el.geometry || []) add(g.lat, g.lon);
  for (const m of el.members || []) { add(m.lat, m.lon); for (const g of m.geometry || []) add(g.lat, g.lon); }
  return any ? [s, w, n, e] : null;
}
// Elementi → faili pa 0,05° (elements, kas šķērso vairākus failus, ir katrā no tiem; lietotne dublikātus atmet pēc id)
export function czSplitFiles(elements, C = FILE_CELL) {
  const files = new Map();
  for (const el of elements) {
    const b = czElBox(el);
    if (!b) continue;
    for (let la = Math.floor(b[0] / C); la <= Math.floor(b[2] / C); la++)
      for (let lo = Math.floor(b[1] / C); lo <= Math.floor(b[3] / C); lo++) {
        const k = la + '_' + lo;
        if (!files.has(k)) files.set(k, []);
        files.get(k).push(el);
      }
  }
  return files;
}

// Minimālais apjoms Latvijai — ja ievade ir nepilnīga, vecos datus NEPĀRRAKSTA
export const MIN_SIGNS = { nodes: 5000, ways: 5000 };

async function main(file, osmTs) {
  const lines = createInterface({ input: createReadStream(file), crlfDelay: Infinity });
  const els = await czReadOsmXml(lines);
  const nN = els.filter(e => e.type === 'node').length, nW = els.filter(e => e.type === 'way').length;
  console.log(`Elementi: ${els.length} (punkti ${nN}, ceļi ${nW}, relācijas ${els.length - nN - nW})`);
  if (nN < MIN_SIGNS.nodes || nW < MIN_SIGNS.ways) throw new Error('Par maz datu — vecos failus nepārraksta');
  const files = czSplitFiles(els);
  const out = new URL('../data/osm-signs/', import.meta.url);
  await rm(out, { recursive: true, force: true });
  await mkdir(out, { recursive: true });
  let bytes = 0;
  for (const [k, list] of files) {
    const s = JSON.stringify({ v: 1, elements: list });
    bytes += s.length;
    await writeFile(new URL('f_' + k + '.json', out), s);
  }
  await writeFile(new URL('index.json', out), JSON.stringify({ v: 1, cell: FILE_CELL, osm: osmTs || '', files: [...files.keys()].sort() }));
  console.log(`Faili: ${files.size}, ${(bytes / 1048576).toFixed(1)} MB`);
}

if (process.argv[1] && import.meta.url === new URL('file://' + process.argv[1]).href) {
  main(process.argv[2], process.env.OSM_TS).catch(e => { console.error(e); process.exit(1); });
}
