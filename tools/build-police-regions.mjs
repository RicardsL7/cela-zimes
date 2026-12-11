// Ceļa Zīmes — valstis, kur ziņojumi par policiju atļauti, serverim (audits V3, īpašnieka lēmumi 11.12.2026).
// Avots: data/countries.js (legal.policeAlerts === 'allowed', legal.policeTerritories) un data/borders.json (robežas).
// Izvade — SQL dati, ko supabase/reports-5-police-legal.sql satur starp marķieriem „-- <police-data>” un „-- </police-data>”:
//   cz_police_rings (poly — daudzstūris, ring 0 — ārējā robeža ar bbox, ring > 0 — caurumi, pts — x,y,x,y…).
// Tas pats noteikums kā country.js czPoliceOk: valsts pati vai tās teritorija no policeTerritories (bez saviem datiem).
// Palaišana:  node tools/build-police-regions.mjs   (ieraksta datus migrācijā; tests/run.js pārbauda, ka tie ir aktuāli)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
export function czPoliceRegions(root = ROOT) {
  const D = require(path.join(root, 'data/countries.js')).CZ_COUNTRY_DATA;
  const B = JSON.parse(fs.readFileSync(path.join(root, 'data/borders.json'), 'utf8')).f;
  const L = c => (D[c] && D[c].legal) || {};
  const ok = f => {
    if (D[f.c] && D[f.c].status !== 'unknown') return L(f.c).policeAlerts === 'allowed';
    const p = f.p && f.p !== f.c ? f.p : null;
    return !!p && L(p).policeAlerts === 'allowed' && Array.isArray(L(p).policeTerritories) && L(p).policeTerritories.includes(f.c);
  };
  return B.filter(ok).map(f => ({ c: f.c, g: f.g }));
}
export function czPoliceSql(root = ROOT) {
  const rows = []; let poly = 0;
  const r6 = v => Math.round(v * 1e4) / 1e4;
  for (const f of czPoliceRegions(root)) for (const p of f.g) {
    poly++;
    p.forEach((ring, k) => {
      const xs = ring.map(q => q[0]), ys = ring.map(q => q[1]);
      const bb = k ? 'null,null,null,null' : [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)].map(r6).join(',');
      rows.push(`(${poly},${k},'${f.c}',${bb},array[${ring.flatMap(q => [q[0], q[1]]).join(',')}]::float8[])`);
    });
  }
  return 'truncate public.cz_police_rings;\ninsert into public.cz_police_rings (poly, ring, code, minx, miny, maxx, maxy, pts) values\n' +
    rows.join(',\n') + ';\n';
}
export function czPoliceMigration(src, root = ROOT) {
  const a = src.indexOf('-- <police-data>\n'), b = src.indexOf('-- </police-data>');
  if (a < 0 || b < a) throw new Error('marķieri nav atrasti');
  return src.slice(0, a + '-- <police-data>\n'.length) + czPoliceSql(root) + src.slice(b);
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const p = path.join(ROOT, 'supabase/reports-5-police-legal.sql');
  fs.writeFileSync(p, czPoliceMigration(fs.readFileSync(p, 'utf8')));
  console.log('reports-5-police-legal.sql:', [...new Set(czPoliceRegions().map(f => f.c))].join(', '), fs.statSync(p).size, 'B');
}
