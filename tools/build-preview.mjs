// Ceļa Zīmes — PREVIEW / TESTS versija (30.11.2026): tā pati vietne kā izvietojot (tools/build.mjs), bet ar skaidru uzrakstu
// un drošības ierobežojumiem, jo tā izmanto PRODUKCIJAS datubāzi.
// Lietošana:  git archive <zars> | tar -x -C <mape>; node tools/build.mjs <mape> [--minify]; node tools/build-preview.mjs <mape> <commit>
// Ko dara:
//   • preview.js (pirmais skripts lapā) — window.CZ_PREVIEW = true un sarkans uzraksts „PREVIEW / TESTS · <commit>” lapas augšā;
//     lietotne tad (reports.js czIsPreview, app-gl.js): ziņojumi dzīvo ≤ 2 min, atbildes uz citu ziņojumiem, radaru
//     dalīšanās, „nav radara” un sava vieta citu kartē serverim netiek sūtītas.
//   • lapas nosaukums „PREVIEW · Ceļa Zīmes”; manifestā — cits nosaukums un id, lai to nevar sajaukt ar īsto lietotni;
//   • B1: window.CZ_B1_URL + CSP connect-src testa projektam cela-zimes-test (zīmju nolasīšana no foto) — tikai šeit;
//   • <meta name="robots" content="noindex, nofollow"> katrā lapā + robots.txt — neindeksēt; CNAME netiek kopēts (preview nav growlab.cc).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// B1 (01.12.2026): zīmju nolasīšana no foto — tikai preview, caur atsevišķo testa projektu cela-zimes-test (ne produkciju)
export const B1_TEST_HOST = 'https://imhewfxwxkxfdxxenugz.supabase.co';
export const PREVIEW_JS = commit => `// PREVIEW / TESTS — ģenerēts ar tools/build-preview.mjs
window.CZ_PREVIEW = true;
window.CZ_B1_URL = '${B1_TEST_HOST}/functions/v1/b1-read';
(function () {
  var add = function () {
    if (document.getElementById('czPreviewBadge')) return;
    var b = document.createElement('div');
    b.id = 'czPreviewBadge';
    b.textContent = 'PREVIEW / TESTS · ${commit}';
    b.setAttribute('role', 'note');
    b.style.cssText = 'position:fixed;top:0;left:50%;transform:translateX(-50%);z-index:2147483647;pointer-events:none;' +
      'background:#c62828;color:#fff;font:700 12px/1 system-ui,sans-serif;letter-spacing:.06em;padding:5px 10px;' +
      'border-radius:0 0 8px 8px;box-shadow:0 2px 6px rgba(0,0,0,.35);padding-top:calc(5px + env(safe-area-inset-top))';
    document.body.appendChild(b);
  };
  if (document.body) add(); else document.addEventListener('DOMContentLoaded', add);
})();
`;

export function czPreviewHtml(html, commit = 'dev') {
  if (!html.includes('<head>')) throw new Error('nav <head>');
  // ?v=<commit> — citādi pārlūka / sw.js kešs rāda iepriekšējā preview uzrakstu (01.12.2026)
  // noindex — robots.txt apakšmapē meklētāji nelasa (tikai domēna saknē), tāpēc katrā lapā atzīme
  let out = html.replace('<head>', '<head>\n  <script src="preview.js?v=' + commit + '"></script>\n  <meta name="robots" content="noindex, nofollow">');
  out = out.replace(/<title>([^<]*)<\/title>/, (m, t) => '<title>PREVIEW · ' + t + '</title>');
  // B1: testa projekta funkcija atļauta tikai preview lapās (produkcijas CSP nemainās)
  out = out.replace(/(connect-src 'self')/, '$1 ' + B1_TEST_HOST);
  return out;
}

export function czPreview(dir, commit) {
  const c = String(commit || 'dev').replace(/[^0-9a-z]/gi, '').slice(0, 12) || 'dev';
  fs.writeFileSync(path.join(dir, 'preview.js'), PREVIEW_JS(c));
  for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.html'))) {
    const p = path.join(dir, f), h = fs.readFileSync(p, 'utf8');
    if (h.includes('<head>')) fs.writeFileSync(p, czPreviewHtml(h, c));
  }
  const mp = path.join(dir, 'manifest.webmanifest');
  if (fs.existsSync(mp)) {
    const m = JSON.parse(fs.readFileSync(mp, 'utf8'));
    m.name = 'PREVIEW · ' + (m.name || 'Ceļa Zīmes'); m.short_name = 'PREVIEW'; m.id = 'cz-preview';
    fs.writeFileSync(mp, JSON.stringify(m, null, 1));
  }
  // preview.js — arī bezsaistē (sw.js kešā kopā ar lapu), citādi bezsaistē ierobežojumi nedarbotos
  const sp = path.join(dir, 'sw.js');
  if (fs.existsSync(sp)) {
    const sw = fs.readFileSync(sp, 'utf8');
    if (!sw.includes("const CZ_SW_PAGES = ['./', './index.html',")) throw new Error('sw.js: CZ_SW_PAGES nav atrasts');
    fs.writeFileSync(sp, sw.replace("const CZ_SW_PAGES = ['./', './index.html',", "const CZ_SW_PAGES = ['./', './index.html', './preview.js?v=" + c + "',"));
  }
  fs.writeFileSync(path.join(dir, 'robots.txt'), 'User-agent: *\nDisallow: /\n');
  for (const f of ['CNAME']) fs.rmSync(path.join(dir, f), { force: true });
  fs.writeFileSync(path.join(dir, '.nojekyll'), '');
  return c;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  const [dir, commit] = process.argv.slice(2);
  if (!dir) { console.error('Lietošana: node tools/build-preview.mjs <mape> <commit>'); process.exit(2); }
  console.log('PREVIEW:', czPreview(dir, commit));
}
