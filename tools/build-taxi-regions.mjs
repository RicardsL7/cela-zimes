// Ceļa Zīmes — valstis, kur lietotnē ir licencētu pārvadātāju pārbaude („Braucieni” → „Taksis”), serverim (18.12.2026).
// Avots: data/countries.js (legal.taxiLicence === true) un data/borders.json (robežas). Metode — kā tools/build-police-regions.mjs.
// Izvade — SQL dati, ko supabase/rides-22-kind.sql satur starp marķieriem „-- <taxi-data>” un „-- </taxi-data>”:
//   cz_taxi_rings (poly — daudzstūris, ring 0 — ārējā robeža ar bbox, ring > 0 — caurumi, pts — x,y,x,y…).
// Tas pats noteikums kā rides-ui.js ridesTaxiAt: tikai pašas valsts robeža (bez teritorijām).
// Palaišana:  node tools/build-taxi-regions.mjs   (ieraksta datus migrācijā; tests/run.js pārbauda, ka tie ir aktuāli)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
export function czTaxiRegions(root = ROOT) {
  const D = require(path.join(root, 'data/countries.js')).CZ_COUNTRY_DATA;
  const B = JSON.parse(fs.readFileSync(path.join(root, 'data/borders.json'), 'utf8')).f;
  const ok = f => !!(D[f.c] && D[f.c].status === 'verified' && D[f.c].legal && D[f.c].legal.taxiLicence === true);
  return B.filter(ok).map(f => ({ c: f.c, g: f.g }));
}
export function czTaxiSql(root = ROOT) {
  const rows = []; let poly = 0;
  const r6 = v => Math.round(v * 1e4) / 1e4;
  for (const f of czTaxiRegions(root)) for (const p of f.g) {
    poly++;
    p.forEach((ring, k) => {
      const xs = ring.map(q => q[0]), ys = ring.map(q => q[1]);
      const bb = k ? 'null,null,null,null' : [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)].map(r6).join(',');
      rows.push(`(${poly},${k},'${f.c}',${bb},array[${ring.flatMap(q => [q[0], q[1]]).join(',')}]::float8[])`);
    });
  }
  return 'truncate public.cz_taxi_rings;\ninsert into public.cz_taxi_rings (poly, ring, code, minx, miny, maxx, maxy, pts) values\n' +
    rows.join(',\n') + ';\n';
}
export function czTaxiMigration(src, root = ROOT) {
  const a = src.indexOf('-- <taxi-data>\n'), b = src.indexOf('-- </taxi-data>');
  if (a < 0 || b < a) throw new Error('marķieri nav atrasti');
  return src.slice(0, a + '-- <taxi-data>\n'.length) + czTaxiSql(root) + src.slice(b);
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const p = path.join(ROOT, 'supabase/rides-22-kind.sql');
  fs.writeFileSync(p, czTaxiMigration(fs.readFileSync(p, 'utf8')));
  console.log('rides-22-kind.sql:', [...new Set(czTaxiRegions().map(f => f.c))].join(', '), fs.statSync(p).size, 'B');
}
