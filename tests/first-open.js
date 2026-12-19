// V9 (audits): pirmā atvēršana — cik failu un baitu lietotne ielādē Rīgā (vai citur), līdz karte gatava un pēc 15 s.
// Playwright (Chromium), īsts HTTP serveris uz 127.0.0.1 ar gzip (kā GitHub Pages / Cloudflare), ārējie serveri aizstāti.
// Lietošana: node tests/first-open.js <būvētā vietne> <izvade.json> [lat lng]   (būvē: node tools/build.mjs <mape> --minify)
// Izvadē: faili ar izmēru (nesaspiests / gzip; 304 — no kešatmiņas), kopsummas līdz lapas „load” un pēc 15 s, JS atmiņa.
const { chromium } = require('playwright');
const { guardedLaunch } = require('./prod-guard.js');   // 17.12: produkcijas datubāze bloķēta
const http = require('http'), fs = require('fs'), path = require('path'), zlib = require('zlib');
const [ROOT, OUT, LAT = '56.9496', LNG = '24.1052'] = process.argv.slice(2);
const mime = f => /\.m?js$/.test(f) ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : f.endsWith('.html') ? 'text/html; charset=utf-8'
  : f.endsWith('.json') || f.endsWith('.geojson') ? 'application/json' : f.endsWith('.webmanifest') ? 'application/manifest+json'
  : f.endsWith('.svg') ? 'image/svg+xml' : f.endsWith('.png') ? 'image/png' : f.endsWith('.woff2') ? 'font/woff2' : 'application/octet-stream';
const files = [];
function serve() {
  const root = path.resolve(ROOT), t0 = Date.now();
  const srv = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    const f = path.join(root, decodeURIComponent(u.pathname.endsWith('/') ? u.pathname + 'index.html' : u.pathname));
    if (!f.startsWith(root) || !fs.existsSync(f) || !fs.statSync(f).isFile()) { res.writeHead(404); return res.end('nf'); }
    const raw = fs.readFileSync(f), etag = '"' + require('crypto').createHash('md5').update(raw).digest('hex') + '"';
    if (req.headers['if-none-match'] === etag) { files.push({ path: u.pathname, raw: 0, gz: 0, at: Date.now() - t0, s304: true }); res.writeHead(304, { etag }); return res.end(); }
    const gz = /\.(png|woff2)$/.test(f) ? raw : zlib.gzipSync(raw, { level: 6 });
    files.push({ path: u.pathname, raw: raw.length, gz: gz.length, at: Date.now() - t0 });
    const h = { 'content-type': mime(f), 'cache-control': 'max-age=600', etag };   // kā GitHub Pages: 10 min + ETag
    if (gz !== raw) h['content-encoding'] = 'gzip';
    res.writeHead(200, h); res.end(gz);
  });
  return new Promise(r => srv.listen(0, '127.0.0.1', () => r(srv)));
}
(async () => {
  const srv = await serve(), base = `http://127.0.0.1:${srv.address().port}/`;
  // Bez ctx.route: Playwright ar maršrutēšanu izslēdz pārlūka HTTP kešatmiņu, bet tieši to sw.js uzstādīšana izmanto (V9).
  // Ārējie serveri — nesasniedzami (host-resolver-rules); kartes stils tad neielādējas, tāpēc „gatavs” = lapas „load” + karte izveidota.
  const browser = await guardedLaunch(chromium, { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-precise-memory-info',
    '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] }, { route: 'cdp' });
  const ctx = await browser.newContext({ timezoneId: 'Europe/Riga', viewport: { width: 420, height: 860 },
    geolocation: { latitude: +LAT, longitude: +LNG, accuracy: 10 }, permissions: ['geolocation'] });
  const authSrc = fs.readFileSync(path.join(ROOT, 'auth.js'), 'utf8');
  const v = { terms: (authSrc.match(/CZ_TERMS_VERSION ?= ?'([^']+)'/) || [])[1], privacy: (authSrc.match(/CZ_PRIVACY_VERSION ?= ?'([^']+)'/) || [])[1] };
  await ctx.addInitScript(v => { try { localStorage.setItem('cz.consent', JSON.stringify({ terms: v.terms, privacy: v.privacy, at: 'x' })); localStorage.setItem('cz.lang', 'lv'); } catch (e) {} }, v);
  const ext = {};
  const page = await ctx.newPage(), errs = [];
  // V9: sw.js uzstādīšana iekļauta (pēc „load” + ≤ 3 s), tāpēc gaidām 15 s pēc kartes
  page.on('pageerror', e => errs.push(String(e).slice(0, 300)));
  const t0 = Date.now();
  await page.goto(base);
  page.on('requestfailed', r => { const h = new URL(r.url()).hostname; if (h !== '127.0.0.1') ext[h] = (ext[h] || 0) + 1; });
  await page.waitForLoadState('load');
  await page.waitForFunction(() => typeof map !== 'undefined' && !!map, null, { timeout: 30000 }).catch(() => {});
  const ready = Date.now() - t0, nReady = files.length;
  await page.waitForTimeout(15000);
  const mem = await page.evaluate(() => performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null);
  // Kad sākās robežu ielāde attiecībā pret lapas „load” (V9: pēc tā)
  const order = await page.evaluate(() => {
    const nav = performance.getEntriesByType('navigation')[0], b = performance.getEntriesByType('resource').find(e => e.name.includes('borders.json'));
    return { loadMs: nav ? Math.round(nav.loadEventStart) : null, bordersMs: b ? Math.round(b.startTime) : null };
  });
  const sum = a => ({ n: a.filter(f => !f.s304).length, n304: a.filter(f => f.s304).length, raw: a.reduce((s, f) => s + f.raw, 0), gz: a.reduce((s, f) => s + f.gz, 0) });
  const out = { at: [+LAT, +LNG], readyMs: ready, order, untilReady: sum(files.slice(0, nReady)), after15s: sum(files), heapMB: mem, external: ext, errors: errs,
    biggest: files.slice().sort((a, b) => b.gz - a.gz).slice(0, 15).map(f => `${f.path} ${(f.raw / 1024).toFixed(0)} KB / gz ${(f.gz / 1024).toFixed(0)} KB @${f.at} ms`),
    files };
  fs.writeFileSync(OUT, JSON.stringify(out, null, 1));
  console.log(JSON.stringify({ readyMs: ready, order, untilReady: out.untilReady, after15s: out.after15s, heapMB: mem, errors: errs.length }, null, 0));
  console.log(out.biggest.join('\n'));
  await browser.close(); srv.close();
})().catch(e => { console.error(e); process.exit(1); });
