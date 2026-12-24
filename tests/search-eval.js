// Meklēšanas kvalitāte ar saglabātām atbildēm (24.12.2026): 156 vaicājumi (134 no Latvijas, 22 ar atrašanās vietu ārzemēs)
// un Photon / Nominatim atbildes, kas saņemtas tieši tā, kā tās jautā lietotne (tests/fixtures/search, skat. README.md).
// Tīkls netiek izmantots. Salīdzina „pirms” (servera secība; „Meklēt” — Photon, ja tukšs — Nominatim) ar lietotnes pašreizējo
// loģiku (search.js). Lietošana: node tests/search-eval.js [--list]   (tests/run.js izsauc evaluate() un pārbauda minimumus)
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..'), FIX = path.join(__dirname, 'fixtures', 'search');
const read = f => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n');
const QUERIES = JSON.parse(read(path.join(FIX, 'queries.json')));
const PHOTON = JSON.parse(read(path.join(FIX, 'photon.json')));
const NOMINATIM = JSON.parse(read(path.join(FIX, 'nominatim.json')));
// Mūsu nakts dati (names_*.json) 3 × 3 šūnās ap Rīgu — tikai Latvijas vaicājumiem (ārzemēs lietotne tos neielādē)
const NAMES = JSON.parse(read(path.join(FIX, 'names-riga.json')));
const NAME_ROWS = Object.values(NAMES.cells).flat();
// Meklēšana, 2. slānis: Overture vietas (data/overture-places) tajās pašās šūnās — rindu lauks .ov, kā places-local.js
const OVERTURE = JSON.parse(read(path.join(FIX, 'overture-riga.json')));
const OV_ROWS = Object.values(OVERTURE.cells).flat();

// Lietotnes kods tajā pašā veidā kā lapā: places.js (photonSearchItem) un search.js; nominatimItem — no app-gl.js avota
function loadApp() {
  const ctx = vm.createContext({ console, Intl, Math, JSON, Number, String, Array, Object, Map, Set, RegExp, Error, isNaN,
    czLang: () => 'lv', encodeURIComponent });
  for (const f of ['places.js', 'search.js'])
    vm.runInContext(read(path.join(ROOT, f)).replace(/\nif \(typeof module[\s\S]*$/, '\n'), ctx, { filename: f });
  const a = read(path.join(ROOT, 'app-gl.js'));
  vm.runInContext(a.slice(a.indexOf('function nominatimItem('), a.indexOf('async function searchNominatim(')), ctx, { filename: 'app-gl.js#nominatimItem' });
  return name => vm.runInContext(name, ctx);
}

function fold(s) { return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim(); }
function km(a, b) {
  const r = Math.PI / 180, x = Math.sin((b[0] - a[0]) * r / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin((b[1] - a[1]) * r / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(x));
}
// Rezultāta lauki salīdzināšanai — no servera atbildes (nevis no lietotnes teksta), tāpēc vērtējums nav atkarīgs no attēlošanas
function rawFields(it) {
  const r = it._raw || {};
  if (r.properties) { const p = r.properties; return { name: p.name || '', street: p.street || '', hn: p.housenumber || '', cc: String(p.countrycode || '').toLowerCase(), kind: p.osm_key + '=' + p.osm_value }; }
  if (r.address) { const a = r.address; return { name: r.name || '', street: a.road || '', hn: a.house_number || '', cc: a.country_code || '', kind: r.category + '=' + r.type }; }
  return { name: it.name || '', street: '', hn: '', cc: it.cc || '', kind: it.kind || '' };   // lokālie dati (bez servera atbildes)
}
function matches(it, ex) {
  const f = rawFields(it), p = [it.lat, it.lng];
  // Vietas veids (osm_key=osm_value): „Lidl” — veikals, nevis noliktavas teritorija; „Virši” — DUS / veikals, nevis ciems
  const kindIs = k => f.kind === k || f.kind.startsWith(k + '=');
  if (ex.kinds && !ex.kinds.some(kindIs)) return false;
  if (ex.notKinds && ex.notKinds.some(kindIs)) return false;
  for (const t of ex.toks) {
    if (t.startsWith('ADDR:')) {
      if (fold(f.street + ' ' + f.hn) === t.slice(5) && (!ex.c || km(ex.c, p) <= ex.km)) return true;
      continue;
    }
    const nm = fold(f.name);
    if (t.split('+').every(x => nm.includes(x))) {
      if (!ex.c) { if (f.cc === 'lv' || f.cc === '') return true; }
      else if (km(ex.c, p) <= ex.km) return true;
    }
  }
  return false;
}
// Viena vaicājuma vērtējums: 'first' | 'lower' | 'empty' | 'wrong' (ārzemju vaicājumiem — tuvā vieta augšā vai nē)
function grade(qd, items) {
  if (qd.expect.near) {
    if (!items.length) return { st: 'empty' };
    return { st: km(qd.expect.near, [items[0].lat, items[0].lng]) < qd.expect.km ? 'first' : 'wrong' };
  }
  // Meklēšana 5: kategorijas rinda („Atrast tuvumā”) — pareiza, ja vaicājums ir kategorija (expect.cat), citādi — nepareiza
  const rank = items.findIndex(it => it.placeCat ? it.placeCat === qd.expect.cat : matches(it, qd.expect));
  return { st: rank === 0 ? 'first' : rank > 0 ? 'lower' : items.length ? 'wrong' : 'empty', rank: rank + 1 };
}

// Ievade lietotnes funkcijām: Photon un Nominatim rezultāti ar oriģinālo atbildi (_raw) vērtēšanai
function inputs(G, qd) {
  const ph = (PHOTON[qd.i] || { features: [] }).features.map(f => Object.assign(G('photonSearchItem')(f), { _raw: f }));
  const nm = (NOMINATIM[qd.i] || []).map(r => Object.assign(G('nominatimItem')(r), { _raw: r }));
  const loc = qd.expect.near ? [] : G('searchLocal')(qd.q, NAME_ROWS, { lat: qd.origin[0], lng: qd.origin[1] });
  let rows = null;
  if (!qd.expect.near) { rows = NAME_ROWS.slice(); Object.defineProperty(rows, 'ov', { value: OV_ROWS, enumerable: false }); }
  return { ph, nm, loc, rows, origin: { lat: qd.origin[0], lng: qd.origin[1] } };
}
// „Pirms” (main līdz 24.12.2026): rakstot — Photon secība; „Meklēt” — Photon, ja tukšs — Nominatim
const BEFORE = { typing: (G, x) => x.ph, enter: (G, x) => x.ph.length ? x.ph : x.nm };
// „Pēc”: lietotnes pašreizējā loģika (search.js)
// Kategorijas vaicājums → rinda „Atrast tuvumā” augšā (app-gl.js runSearch)
function withCat(G, q, items) { const c = G('searchCategory')(q); return c ? [{ placeCat: c }].concat(items) : items; }
// Kā app-gl.js runSearch: serveru rezultāti + mūsu nakts dati (searchAddLocal: OSM, Overture — tikai tukšumiem) → searchRank
const addLocal = (G, items, q, x) => x.rows ? G('searchAddLocal')(items, q, x.rows, x.origin) : items;
const AFTER = {
  typing: (G, x, q) => withCat(G, q, G('searchRank')(addLocal(G, x.ph, q, x), q, x.origin)),
  enter: (G, x, q) => {
    const need = !x.ph.length || G('searchNeedsNominatim')(q, x.ph, x.origin);
    return withCat(G, q, G('searchRank')(addLocal(G, need ? G('searchMerge')(x.ph, x.nm) : x.ph, q, x), q, x.origin));
  },
};
// Tas pats bez Overture (salīdzinājumam „pirms / pēc” 2. slānim)
const AFTER_NO_OVERTURE = {
  typing: (G, x, q) => withCat(G, q, G('searchRank')(G('searchMerge')(x.ph, x.loc), q, x.origin)),
  // „Meklēt”: Photon; ja tukšs vai searchNeedsNominatim — arī Nominatim
  enter: (G, x, q) => {
    const need = !x.ph.length || G('searchNeedsNominatim')(q, x.ph, x.origin);
    return withCat(G, q, G('searchRank')(G('searchMerge')(need ? G('searchMerge')(x.ph, x.nm) : x.ph, x.loc), q, x.origin));
  },
};

function evaluate(modes = { before: BEFORE, after: AFTER }) {
  const G = loadApp(), out = {};
  for (const [name, m] of Object.entries(modes)) {
    const rows = [];
    for (const qd of QUERIES) {
      const x = inputs(G, qd);
      rows.push({ i: qd.i, q: qd.q, abroad: !!qd.expect.near, typing: grade(qd, m.typing(G, x, qd.q)), enter: grade(qd, m.enter(G, x, qd.q)) });
    }
    const count = (k, abroad) => rows.filter(r => r.abroad === abroad).reduce((c, r) => (c[r[k].st] = (c[r[k].st] || 0) + 1, c), {});
    out[name] = { rows, lv: { typing: count('typing', false), enter: count('enter', false) }, abroad: { typing: count('typing', true), enter: count('enter', true) } };
  }
  return out;
}

if (require.main === module) {
  const r = evaluate(), f = c => `${c.first || 0} 1. vietā, ${c.lower || 0} zemāk, ${c.wrong || 0} nepareizi, ${c.empty || 0} tukši`;
  for (const k of Object.keys(r)) {
    console.log(`${k}:`);
    console.log(`  Latvija (134), rakstot:  ${f(r[k].lv.typing)}`);
    console.log(`  Latvija (134), „Meklēt”: ${f(r[k].lv.enter)}`);
    console.log(`  ārzemes (22), rakstot:   ${f(r[k].abroad.typing)}`);
    console.log(`  ārzemes (22), „Meklēt”:  ${f(r[k].abroad.enter)}`);
  }
  if (process.argv.includes('--list')) {
    const b = r.before.rows, a = r.after.rows;
    for (let i = 0; i < a.length; i++) if (a[i].enter.st !== b[i].enter.st || a[i].typing.st !== b[i].typing.st)
      console.log(`  #${a[i].i} ${a[i].q}: rakstot ${b[i].typing.st} → ${a[i].typing.st}; „Meklēt” ${b[i].enter.st} → ${a[i].enter.st}`);
  }
}
module.exports = { evaluate, BEFORE, AFTER, AFTER_NO_OVERTURE, QUERIES, grade, inputs, loadApp };
