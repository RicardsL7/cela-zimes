// B1 pilottests: vērtējums (01.12.2026). Bez tīkla un atslēgām.
//   node tools/b1-score.mjs <rezultāti...> [--truth b1-pilot/truth.json] [--json report.json]
// <rezultāti> — b1-pilot funkcijas atbildes (JSON ar „results”), atsevišķi rezultātu faili (results/<run>/<id>.<model>.json)
// vai mapes ar tiem. Izdrukā tabulu (Markdown) un, ja vajag, pilnu atskaiti JSON.
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { b1Score, b1Table } from './b1-pilot-lib.mjs';

export function b1LoadResults(paths) {
  const rows = [];
  const add = o => {
    if (Array.isArray(o)) { o.forEach(add); return; }
    if (o && Array.isArray(o.results)) { o.results.forEach(add); return; }
    if (o && o.id && o.model) rows.push(o);
  };
  const walk = p => {
    if (statSync(p).isDirectory()) { for (const f of readdirSync(p).sort()) walk(join(p, f)); return; }
    if (/\.json$/i.test(p)) add(JSON.parse(readFileSync(p, 'utf8')));
  };
  paths.forEach(walk);
  // Tas pats foto + modelis vairākkārt → pēdējais
  const m = new Map();
  for (const r of rows) m.set(r.id + '|' + r.model, r);
  return [...m.values()];
}

if (process.argv[1] && import.meta.url === new URL('file://' + process.argv[1]).href) {
  const a = process.argv.slice(2), opt = k => { const i = a.indexOf(k); if (i < 0) return null; const v = a[i + 1]; a.splice(i, 2); return v; };
  const truthP = opt('--truth') || new URL('../b1-pilot/truth.json', import.meta.url).pathname, out = opt('--json');
  if (!a.length) { console.error('lietošana: node tools/b1-score.mjs <rezultāti...> [--truth f] [--json f]'); process.exit(2); }
  const truth = JSON.parse(readFileSync(truthP, 'utf8'));
  const rep = b1Score(b1LoadResults(a), truth);
  console.log(b1Table(rep));
  for (const r of Object.values(rep)) {
    const bad = r.details.filter(d => Object.values(d.verdicts).some(([t, m]) => m === 'yes' && t === 'no'));
    if (bad.length) console.log(`\n${r.name}: nepareizs „JĀ” — ${bad.map(d => d.id).join(', ')}`);
  }
  if (out) writeFileSync(out, JSON.stringify(rep, null, 1));
}
