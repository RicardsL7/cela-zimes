// B1: b1-read izvietošanai vienā failā (Supabase panelis → Edge Functions → Code: viens index.ts). 01.12.2026.
//   node tools/b1-bundle.mjs        → pārraksta supabase/functions/b1-read/deploy.ts
// deploy.ts = index.ts, kur prompt.json un _shared/b1-gemini.ts ielikti iekšā. Tests (tests/run.js) pārbauda, ka tas ir aktuāls.
import { readFileSync, writeFileSync } from 'node:fs';

const F = p => new URL('../supabase/functions/' + p, import.meta.url);
export function b1Bundle() {
  const idx = readFileSync(F('b1-read/index.ts'), 'utf8');
  const prompt = readFileSync(F('b1-pilot/prompt.json'), 'utf8').trim();
  const shared = readFileSync(F('_shared/b1-gemini.ts'), 'utf8').replace(/^export /gm, '');
  const impP = "import PROMPT from '../b1-pilot/prompt.json' with { type: 'json' };";
  const impS = idx.match(/^import \{[^}]+\} from '\.\.\/_shared\/b1-gemini\.ts';$/m);
  if (!idx.includes(impP) || !impS) throw new Error('b1-read/index.ts: importi mainījušies');
  return '// ĢENERĒTS (node tools/b1-bundle.mjs) — nelabo ar roku; avots: b1-read/index.ts, _shared/b1-gemini.ts, b1-pilot/prompt.json\n'
    + idx.replace(impP, () => 'const PROMPT = ' + prompt + ';').replace(impS[0], () => '// ---- _shared/b1-gemini.ts ----\n' + shared + '// ---- /_shared ----');
}
if (process.argv[1] && import.meta.url === new URL('file://' + process.argv[1]).href) {
  writeFileSync(F('b1-read/deploy.ts'), b1Bundle());
  console.log('b1-read/deploy.ts atjaunots');
}
