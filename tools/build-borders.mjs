// Ceļa Zīmes — valstu robežas lietotnei (globālais audits, 3. posms, 29.11.2026).
// Avots: country-coder (https://github.com/rapideditor/country-coder, ISC licence — tools/borders/LICENSE-country-coder.md),
// fails tools/borders/country-coder-borders.json (src/data/borders.json, v6.0.0, 16.11.2026).
// Izvade: data/borders.json — tikai teritorijas ar ģeometriju: kods (ISO 3166-1 alpha-2; ja teritorijai sava koda nav —
// tās valsts, piem. Anglija → GB), braukšanas puse un ātruma vienība (country-coder: tikai 'left' / 'mph' ierakstīti,
// citādi 'right' / 'km/h'), bbox un ģeometrija (koordinātas noapaļotas līdz 1e-4°, ~10 m — robežai pietiek).
// Palaišana:  node tools/build-borders.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = JSON.parse(fs.readFileSync(path.join(ROOT, 'tools/borders/country-coder-borders.json'), 'utf8'));
const r4 = v => Math.round(v * 1e4) / 1e4;
const out = [];
for (const f of src.features) {
  if (!f.geometry) continue;
  const p = f.properties, code = p.iso1A2 || p.country;
  if (!code) continue;
  const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
  let w = 180, s = 90, e = -180, n = -90;
  const g = polys.map(poly => poly.map(ring => {
    const rr = [];
    for (const [x, y] of ring) {
      const q = [r4(x), r4(y)];
      if (!rr.length || rr[rr.length - 1][0] !== q[0] || rr[rr.length - 1][1] !== q[1]) rr.push(q);
      if (x < w) w = x; if (x > e) e = x; if (y < s) s = y; if (y > n) n = y;
    }
    return rr;
  }));
  out.push({ c: code, p: p.country || null, d: p.driveSide === 'left' ? 'L' : 'R', u: p.roadSpeedUnit === 'mph' ? 'mph' : 'km/h',
    n: p.nameEn || code, b: [r4(w), r4(s), r4(e), r4(n)], g });
}
const json = JSON.stringify({ about: 'Valstu robežas: country-coder v6.0.0 (ISC), tools/build-borders.mjs', v: 1, f: out });
fs.writeFileSync(path.join(ROOT, 'data/borders.json'), json);
console.log(out.length, 'teritorijas,', Math.round(json.length / 1024), 'KB');
