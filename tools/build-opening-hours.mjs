// Darba laiki (23.12.2026): bibliotēka opening_hours.js — atkārtojama būvēšana no npm pakām ar pārbaudītām kontrolsummām.
//
// Lietošana:  node tools/build-opening-hours.mjs           — uzbūvē vendor/opening_hours-3.16.0.js un .LICENSES.txt
//             node tools/build-opening-hours.mjs --check   — uzbūvē pagaidu mapē un salīdzina ar repozitorijā esošo (CI)
// Vajag: npm (lejupielādē pakas ar `npm pack`) un esbuild 0.25.5 (npm install --no-save esbuild@0.25.5).
//
// Kas notiek: npm pakas opening_hours 3.16.0 un suncalc 2.1.4 (sha512 kā npm reģistrā) → esbuild apvieno vienā failā
// (IIFE, globālais `opening_hours`) un saspiež. Bibliotēkas kods NETIEK MAINĪTS (LGPL-3.0-only: lietojam nemainītu, kā
// atsevišķu failu; avots — https://github.com/opening-hours/opening_hours.js, šis skripts — kā to uzbūvēt atkal).
// Licences: opening_hours LICENSES/LGPL-3.0-only.txt (ar GPL-3.0 tekstu), suncalc LICENSE (BSD-2-Clause), OSM piezīme.
// Rezultāta SHA-256 zemāk (OUT_SHA) — tests/run.js pārbauda, ka repozitorijā ir tieši šis fails; CI pārbūvē un salīdzina.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const OH_VERSION = '3.16.0';
export const PKGS = [
  { name: 'opening_hours', ver: '3.16.0', integrity: 'sha512-OWe77vRpe0fOr0mpKINLiJ4TRTwznXI8avC4lxDwSvhNNRG35g5jHZ5U6B/zNzc8a7Y7zE3EOlR8znAPC1YBAQ==' },
  { name: 'suncalc', ver: '2.1.4', integrity: 'sha512-V7oSdbSezigEpbqnNWKujDlZaE/QA/0w5IbP/vXX+eIF+EtiE8e9BkSapsOFZc84jJkI3QlklYTWtMqzj9tZQg==' },
];
export const ESBUILD_VERSION = '0.25.5';
export const OUT_JS = `vendor/opening_hours-${OH_VERSION}.js`;
export const OUT_LIC = `vendor/opening_hours-${OH_VERSION}.LICENSES.txt`;
// Atjauno, mainot versijas (node tools/build-opening-hours.mjs izdrukā jaunās vērtības)
export const OUT_SHA = { js: '91212856cc985dd321dcd40a866fa2769cd63273095106d9c040ec8795fb3688', lic: 'fbc36f575c1b779e79fa7c4c44f56603a8a4cae7a7ed4ba58a4dda33459ac3cd' };

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sha256 = buf => createHash('sha256').update(buf).digest('hex');
const BANNER = `/* opening_hours.js ${OH_VERSION} (LGPL-3.0-only, https://github.com/opening-hours/opening_hours.js) + suncalc 2.1.4 ` +
  `(BSD-2-Clause, https://github.com/mourner/suncalc). Nemainīts kods, apvienots un saspiests ar esbuild ${ESBUILD_VERSION}: ` +
  `tools/build-opening-hours.mjs. Licences: ${path.basename(OUT_LIC)}. */`;

function fetchPkg(p, dir) {
  const out = execFileSync('npm', ['pack', `${p.name}@${p.ver}`, '--silent', '--pack-destination', dir], { encoding: 'utf8' }).trim().split('\n').pop();
  const tgz = path.join(dir, out);
  const got = 'sha512-' + createHash('sha512').update(fs.readFileSync(tgz)).digest('base64');
  if (got !== p.integrity) throw new Error(`${p.name}@${p.ver}: ${got}, gaidīts ${p.integrity}`);
  const dest = path.join(dir, 'node_modules', p.name);
  fs.mkdirSync(dest, { recursive: true });
  execFileSync('tar', ['-xzf', tgz, '-C', dest, '--strip-components=1']);
  return dest;
}

export async function buildOpeningHours(outDir) {
  const esbuild = await import('esbuild');
  if (esbuild.version !== ESBUILD_VERSION) throw new Error(`esbuild ${esbuild.version}, vajag ${ESBUILD_VERSION}`);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cz-oh-'));
  try {
    const [oh, sc] = PKGS.map(p => fetchPkg(p, tmp));
    fs.writeFileSync(path.join(tmp, 'entry.mjs'), "import oh from 'opening_hours';\nglobalThis.opening_hours = oh;\n");
    const r = await esbuild.build({
      entryPoints: [path.join(tmp, 'entry.mjs')], bundle: true, format: 'iife', minify: true, charset: 'utf8',
      legalComments: 'none', target: 'es2020', write: false, absWorkingDir: tmp, banner: { js: BANNER }, logLevel: 'silent',
    });
    const js = Buffer.from(r.outputFiles[0].contents);
    const lic = Buffer.from([
      `Trešo pušu licences failam ${path.basename(OUT_JS)} (Ceļa Zīmes, growlab.cc).`,
      `Avots: https://github.com/opening-hours/opening_hours.js (v${OH_VERSION}) un https://github.com/mourner/suncalc (v2.1.4).`,
      `Būvēšana: tools/build-opening-hours.mjs (npm pakas ar pārbaudītām sha512 kontrolsummām, esbuild ${ESBUILD_VERSION}). Kods nav mainīts.`,
      'Bibliotēkas svētku un reģionu datos var būt OpenStreetMap dati (© OpenStreetMap contributors, ODbL 1.0, https://www.openstreetmap.org/copyright).',
      '', '==== opening_hours.js — LGPL-3.0-only (ar GNU GPL 3.0 tekstu) ====', '',
      fs.readFileSync(path.join(oh, 'LICENSES', 'LGPL-3.0-only.txt'), 'utf8').trim(),
      '', '==== suncalc — BSD-2-Clause ====', '',
      fs.readFileSync(path.join(sc, 'LICENSE'), 'utf8').trim(), '',
    ].join('\n'));
    fs.mkdirSync(path.join(outDir, 'vendor'), { recursive: true });
    fs.writeFileSync(path.join(outDir, OUT_JS), js);
    fs.writeFileSync(path.join(outDir, OUT_LIC), lic);
    return { js: sha256(js), lic: sha256(lic), bytes: js.length };
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const check = process.argv.includes('--check');
  const outDir = check ? fs.mkdtempSync(path.join(os.tmpdir(), 'cz-oh-out-')) : ROOT;
  const got = await buildOpeningHours(outDir);
  console.log(`${OUT_JS}: ${got.bytes} B, sha256 ${got.js}\n${OUT_LIC}: sha256 ${got.lic}`);
  if (check) {
    const have = { js: sha256(fs.readFileSync(path.join(ROOT, OUT_JS))), lic: sha256(fs.readFileSync(path.join(ROOT, OUT_LIC))) };
    const bad = ['js', 'lic'].filter(k => got[k] !== have[k] || got[k] !== OUT_SHA[k]);
    fs.rmSync(outDir, { recursive: true, force: true });
    if (bad.length) { console.error('KĻŪDA: pārbūvētais nesakrīt ar repozitoriju / OUT_SHA: ' + bad.join(', ')); process.exit(1); }
    console.log('✓ pārbūvētais sakrīt ar repozitorijā esošo (atkārtojama būvēšana)');
  } else if (got.js !== OUT_SHA.js || got.lic !== OUT_SHA.lic) {
    console.log(`Atjauno OUT_SHA šajā failā: { js: '${got.js}', lic: '${got.lic}' }`);
  }
}
