// Ceļa Zīmes — laika joslu režģis serverim (globālais audits Z4, 30.11.2026): monētu dienas robeža pēc lietotāja vietas.
// Avoti: vendor/tz-lookup-11.8.0.js (CC0; IANA joslas pēc koordinātām) un data/borders.json (country-coder, ISC; Latvijas robeža).
// Izvade — SQL dati, ko supabase/global-6-coin-day-tz.sql satur starp marķieriem „-- <tz-data>” un „-- </tz-data>”:
//   cz_tz_names (id → IANA nosaukums), cz_tz_grid (0,5° režģa rindas, run-length „id:skaits,…”), cz_lv_ring (Latvijas robeža).
// Palaišana:  node tools/build-tz-grid.mjs   (ieraksta datus migrācijā; tests/run.js pārbauda, ka tie ir aktuāli)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
export const TZ_STEP = 0.5;
export function czTzGridSql(root = ROOT) {
  const tz = require(path.join(root, 'vendor/tz-lookup-11.8.0.js'));
  const B = JSON.parse(fs.readFileSync(path.join(root, 'data/borders.json'), 'utf8')).f;
  const rows = 180 / TZ_STEP, cols = 360 / TZ_STEP, names = new Map(), grid = [];
  const id = z => { if (!names.has(z)) names.set(z, names.size + 1); return names.get(z); };
  for (let r = 0; r < rows; r++) {
    const runs = []; let prev = null, n = 0;
    for (let c = 0; c < cols; c++) {
      const la = -90 + (r + 0.5) * TZ_STEP, lo = -180 + (c + 0.5) * TZ_STEP;
      let z; try { z = tz(la, lo); } catch { z = 'Etc/UTC'; }
      const i = id(z);
      if (i === prev) n++; else { if (prev !== null) runs.push(prev + ':' + n); prev = i; n = 1; }
    }
    runs.push(prev + ':' + n);
    grid.push(runs.join(','));
  }
  const lv = B.filter(f => f.c === 'LV');
  if (lv.length !== 1 || lv[0].g.length !== 1) throw new Error('LV robeža: gaidīts viens daudzstūris');
  const ring = lv[0].g[0][0].flatMap(([x, y]) => [x, y]);
  const q = s => "'" + s.replace(/'/g, "''") + "'";
  const out = [];
  out.push('truncate public.cz_tz_names, public.cz_tz_grid, public.cz_lv_ring;');
  out.push('insert into public.cz_tz_names (id, name) values');
  out.push([...names].map(([z, i]) => `(${i},${q(z)})`).join(',\n') + ';');
  out.push('insert into public.cz_tz_grid (r, runs) values');
  out.push(grid.map((g, r) => `(${r},${q(g)})`).join(',\n') + ';');
  out.push('insert into public.cz_lv_ring (id, pts) values (1, array[' + ring.join(',') + ']::float8[]);');
  return out.join('\n') + '\n';
}
export function czTzMigration(src, root = ROOT) {
  const a = src.indexOf('-- <tz-data>\n'), b = src.indexOf('-- </tz-data>');
  if (a < 0 || b < a) throw new Error('marķieri nav atrasti');
  return src.slice(0, a + '-- <tz-data>\n'.length) + czTzGridSql(root) + src.slice(b);
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const p = path.join(ROOT, 'supabase/global-6-coin-day-tz.sql');
  fs.writeFileSync(p, czTzMigration(fs.readFileSync(p, 'utf8')));
  console.log('global-6-coin-day-tz.sql:', fs.statSync(p).size, 'B');
}
