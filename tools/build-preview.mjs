// Ceļa Zīmes — PREVIEW / TESTS versija (30.11.2026): tā pati vietne kā izvietojot (tools/build.mjs), bet ar skaidru uzrakstu
// un drošības ierobežojumiem, jo tā izmanto PRODUKCIJAS datubāzi.
// Lietošana:  git archive <zars> | tar -x -C <mape>; node tools/build.mjs <mape> [--minify]; node tools/build-preview.mjs <mape> <commit>
// Ko dara:
//   • preview.js (pirmais skripts lapā) — window.CZ_PREVIEW = true un sarkans uzraksts „PREVIEW / TESTS · <commit>” lapas augšā;
//     lietotne tad (reports.js czIsPreview, app-gl.js): ziņojumi dzīvo ≤ 2 min, atbildes uz citu ziņojumiem, radaru
//     dalīšanās, „nav radara” un sava vieta citu kartē serverim netiek sūtītas.
//   • lapas nosaukums „PREVIEW · Ceļa Zīmes”; manifestā — cits nosaukums un id, lai to nevar sajaukt ar īsto lietotni;
//   • <meta name="robots" content="noindex, nofollow"> katrā lapā + robots.txt — neindeksēt; CNAME netiek kopēts (preview nav growlab.cc).
//   • Darba laiku tests (23.12.2026): ?cz_now=2026-12-24T21:30 (Rīgas laiks; ?cz_now=off — izslēgt) — darba laiku statusi rēķināti tā,
//     it kā tagad būtu šis brīdis (laiks iet tālāk). Tikai preview: window.czPreviewNow, ko izmanto TIKAI hours.js hoursNow().
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const PREVIEW_JS = commit => `// PREVIEW / TESTS — ģenerēts ar tools/build-preview.mjs
window.CZ_PREVIEW = true;
// Darba laiku tests: ?cz_now=GGGG-MM-DDTHH:MM (Rīgas laiks) — saglabājas šai cilnei (sessionStorage); ?cz_now=off — izslēdz
(function () {
  var q = location.search, m = /[?&]cz_now=(\\d{4})-(\\d{2})-(\\d{2})T(\\d{2}):(\\d{2})/.exec(q), v = null;
  try {
    if (/[?&]cz_now=off/.test(q)) sessionStorage.removeItem('cz.now');
    else if (m) sessionStorage.setItem('cz.now', m.slice(1).join(','));
    v = sessionStorage.getItem('cz.now');
  } catch (e) { v = m ? m.slice(1).join(',') : null; }
  if (!v) return;
  var p = v.split(',').map(Number), guess = Date.UTC(p[0], p[1] - 1, p[2], p[3], p[4]);
  var f = new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Riga', hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' });
  var w = {}; f.formatToParts(new Date(guess)).forEach(function (x) { w[x.type] = +x.value; });
  var start = guess - (Date.UTC(w.year, w.month - 1, w.day, w.hour % 24, w.minute) - guess), t0 = Date.now();
  window.czPreviewNow = function () { return start + (Date.now() - t0); };
  window.CZ_PREVIEW_NOW = p[2] + '.' + p[1] + ' ' + String(p[3]).padStart(2, '0') + ':' + String(p[4]).padStart(2, '0');
})();
(function () {
  var add = function () {
    if (document.getElementById('czPreviewBadge')) return;
    var b = document.createElement('div');
    b.id = 'czPreviewBadge';
    b.textContent = 'PREVIEW / TESTS · ${commit}' + (window.CZ_PREVIEW_NOW ? ' · laiks ' + window.CZ_PREVIEW_NOW : '');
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
  // (tools/build.mjs to jau var būt ielicis — CZ_NOINDEX; tad otru neliek)
  const robots = html.includes('name="robots"') ? '' : '\n  <meta name="robots" content="noindex, nofollow">';
  let out = html.replace('<head>', '<head>\n  <script src="preview.js?v=' + commit + '"></script>' + robots);
  out = out.replace(/<title>([^<]*)<\/title>/, (m, t) => '<title>PREVIEW · ' + t + '</title>');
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

// 04.12.2026: preview ar TESTA Supabase projektu (ne produkciju) — CZ_PREVIEW_DB_URL + CZ_PREVIEW_DB_KEY (publiskā „publishable” atslēga,
// NEKAD service_role / secret). rides-config.js → testa projekts, CAPTCHA izslēgta (Turnstile atslēga ir tikai growlab.cc),
// CSP connect-src → testa projekts; rides-config.js versija mainīta, lai ierīces kešs nedod veco (produkcijas) failu.
export function czPreviewDb(dir, url, key) {
  if (!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(url || '')) throw new Error('CZ_PREVIEW_DB_URL: https://<ref>.supabase.co');
  if (!/^sb_publishable_[A-Za-z0-9_-]+$/.test(key || '')) throw new Error('CZ_PREVIEW_DB_KEY: tikai publiskā sb_publishable_… atslēga');
  const rc = path.join(dir, 'rides-config.js');
  let cfg = fs.readFileSync(rc, 'utf8');
  // arī saspiestā formā (tools/build.mjs --minify): url:"…",anonKey:"…"
  const prod = (cfg.match(/url\s*:\s*["'](https:\/\/[a-z0-9]+\.supabase\.co)["']/) || [])[1];
  if (!prod) throw new Error('rides-config.js: url nav atrasts');
  cfg = cfg.replace(/(url\s*:\s*)(["'])[^"']*\2/, `$1'${url}'`).replace(/(anonKey\s*:\s*)(["'])[^"']*\2/, `$1'${key}'`)
    .replace(/(captchaSiteKey\s*:\s*)(["'])[^"']*\2/, "$1''");
  if (!cfg.includes(key) || cfg.includes(prod)) throw new Error('rides-config.js: neizdevās nomainīt');
  fs.writeFileSync(rc, cfg);
  // A4: preview ar testa projektu — atbildes un monētas strādā kā īstajā lietotnē (reports.js czPreviewProdDb)
  const pj = path.join(dir, 'preview.js');
  if (fs.existsSync(pj) && !fs.readFileSync(pj, 'utf8').includes('CZ_PREVIEW_TESTDB')) fs.appendFileSync(pj, '\nwindow.CZ_PREVIEW_TESTDB = true;\n');
  for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.html') || f === 'sw.js')) {
    const p = path.join(dir, f);
    const h = fs.readFileSync(p, 'utf8');
    const out = h.split(prod).join(url).replace(/rides-config\.js\?v=([0-9a-z]+)/g, 'rides-config.js?v=$1t');
    if (out !== h) fs.writeFileSync(p, out);
  }
  return url;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  const [dir, commit] = process.argv.slice(2);
  if (!dir) { console.error('Lietošana: node tools/build-preview.mjs <mape> <commit>'); process.exit(2); }
  console.log('PREVIEW:', czPreview(dir, commit));
  if (process.env.CZ_PREVIEW_DB_URL) console.log('PREVIEW datubāze:', czPreviewDb(dir, process.env.CZ_PREVIEW_DB_URL, process.env.CZ_PREVIEW_DB_KEY));
}
