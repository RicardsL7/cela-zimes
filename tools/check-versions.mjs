// Mainītiem failiem jābūt mainītam ?v= versijas numuram lapās (index.html, admin.html, privacy*.html …). Īpašnieka prasība 16.12.2026.
// Kāpēc: sw.js versiju failus (?v=) glabā pēc adreses („nemainīgi”); ja fails mainīts, bet ?v= nē, ierīce var paturēt veco failu.
// Kļūda notika 16.12.2026: divi zari abi kāpināja to pašu versiju (127 → 128), git tos apvienoja bez konflikta.
// Lieto: node tools/check-versions.mjs [bāzes commit]   — bez argumenta: CI vide (BASE = PR bāze, BEFORE = commit pirms push).
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';

const REF = /\b(?:src|href)="([^"?#]+)\?v=(\d+)"/g;
// Lapas → { fails: versija } (pirmā atsauce katrā lapā)
export function czVersionRefs(html) {
  const m = {};
  for (const [, f, v] of html.matchAll(REF)) if (!(f in m)) m[f] = +v;
  return m;
}
// changed: mainīto failu saraksts; pages: [{ name, base: html|null, head: html }]. Atgriež kļūdu sarakstu.
export function czVersionCheck(changed, pages) {
  const bad = [];
  for (const p of pages) {
    const b = p.base == null ? {} : czVersionRefs(p.base), h = czVersionRefs(p.head);
    for (const [f, v] of Object.entries(h)) {
      if (!changed.includes(f) || !(f in b)) continue;      // nav mainīts vai jauna atsauce
      if (!(v > b[f])) bad.push(`${f}: mainīts, bet ${p.name} ?v=${v} (bāzē ${b[f]}) — kāpini`);
    }
  }
  return bad;
}

// Gala pārskats (26.12.2026): ja kāda lapa mainījusi ?v= (jauns laidiens), jākāpina arī sw.js CZ_SW_VERSION — citādi ierīce
// neuzstāda jauno service worker un vecās failu versijas krājas atmiņā. pages — kā czVersionCheck; sw — { base, head } teksts.
export function czSwBumpCheck(pages, sw) {
  const v = t => ((t || '').match(/CZ_SW_VERSION = '([^']+)'/) || [])[1] || null;
  const changed = pages.some(p => p.base != null && JSON.stringify(czVersionRefs(p.base)) !== JSON.stringify(czVersionRefs(p.head)));
  if (!changed || sw.base == null) return [];
  return v(sw.base) === v(sw.head) ? [`sw.js: lapās mainītas ?v= versijas, bet CZ_SW_VERSION = '${v(sw.head)}' (bāzē tas pats) — kāpini`] : [];
}

const git = (...a) => execFileSync('git', a, { encoding: 'utf8' });
function czBase() {
  const arg = process.argv[2], ok = s => { try { git('cat-file', '-e', s + '^{commit}'); return true; } catch { return false; } };
  if (arg) return arg;
  if (process.env.BASE && ok(process.env.BASE)) return process.env.BASE;
  const b = process.env.BEFORE;
  if (b && !/^0+$/.test(b) && ok(b)) return b;
  return null;
}

if ((process.argv[1] || '').endsWith('check-versions.mjs')) {   // palaists tieši (ne importēts testos)
  const base = czBase();
  if (!base) { console.log('?v= versijas: nav bāzes commit (pirmais commit) — izlaists.'); process.exit(0); }
  const changed = git('diff', '--name-only', base, 'HEAD').split('\n').filter(Boolean);
  const pages = fs.readdirSync('.').filter(f => f.endsWith('.html')).map(name => {
    let b = null; try { b = git('show', `${base}:${name}`); } catch { /* jauna lapa */ }
    return { name, base: b, head: fs.readFileSync(name, 'utf8') };
  });
  let swBase = null; try { swBase = git('show', `${base}:sw.js`); } catch { /* */ }
  const bad = czVersionCheck(changed, pages).concat(czSwBumpCheck(pages, { base: swBase, head: fs.readFileSync('sw.js', 'utf8') }));
  if (bad.length) { console.log('KĻŪDA — ?v= versijas:\n  ' + bad.join('\n  ')); process.exit(1); }
  console.log(`?v= versijas kārtībā (${changed.length} mainīti faili, bāze ${git('rev-parse', '--short', base).trim()}).`);
}
