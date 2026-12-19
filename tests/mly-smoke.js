// 10.12.2026 (audits A3): Mapillary neatbild — lietotne neiestrēgst (Playwright, Chromium).
//   1) Zīmju ielāde kartē: „Ielādē zīmes…” pazūd ≤ ~10 s (flīzes termiņš 8 s), mlyLoading = false, vēlāk mēģina vēlreiz.
//   2) „Vai drīkstu šeit stāvēt?”: zīmes gaida ≤ 8 s, atbilde ≤ ~11 s (+ OSM ≤ 2,5 s), nevis „Pārbaudu vietu…” uz visu sesiju.
// Mapillary atslēga — testa vērtība (īstā netiek lietota); tīkls bloķēts. Lietošana: node tests/mly-smoke.js <repo mape> [izvades prefikss]
const { chromium } = require('playwright');
const { guardedLaunch } = require('./prod-guard.js');   // 17.12: produkcijas datubāze bloķēta
const fs = require('fs'), path = require('path');
const ROOT = process.argv[2] || '.', OUT = process.argv[3] || '/tmp/mly-smoke';
const STYLE = { version: 8, sources: {}, layers: [{ id: 'background', type: 'background', paint: { 'background-color': '#dde' } }] };
const mime = f => f.endsWith('.js') || f.endsWith('.mjs') ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : f.endsWith('.html') ? 'text/html' : f.endsWith('.json') ? 'application/json' : f.endsWith('.svg') ? 'image/svg+xml' : f.endsWith('.png') ? 'image/png' : 'application/octet-stream';
const hang = route => new Promise(r => setTimeout(r, 60000)).then(() => route.abort().catch(() => {}));

(async () => {
  const browser = await guardedLaunch(chromium, { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = await browser.newContext({ timezoneId: 'Europe/Riga', serviceWorkers: 'block', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const authSrc = fs.readFileSync(path.join(ROOT, 'auth.js'), 'utf8');
  const v = { terms: (authSrc.match(/CZ_TERMS_VERSION = '([^']+)'/) || [])[1], privacy: (authSrc.match(/CZ_PRIVACY_VERSION = '([^']+)'/) || [])[1] };
  await ctx.addInitScript(v => { try { localStorage.setItem('cz.consent', JSON.stringify({ terms: v.terms, privacy: v.privacy, at: 'x' })); localStorage.setItem('cz.lang', 'lv'); localStorage.setItem('cz.traffic.share', 'no'); } catch (e) {} }, v);
  const net = { mly: 0 };
  await ctx.route('**/*', route => {
    const u = new URL(route.request().url());
    const cors = { 'access-control-allow-origin': '*', 'content-type': 'application/json' };
    if (u.hostname === 'app.test') {
      if (u.pathname === '/mly-config.js') return route.fulfill({ status: 200, body: '', headers: { 'content-type': 'text/javascript' } });   // īstā atslēga testā netiek lietota
      const f = path.join(path.resolve(ROOT), decodeURIComponent(u.pathname));
      if (f.startsWith(path.resolve(ROOT)) && fs.existsSync(f) && fs.statSync(f).isFile()) return route.fulfill({ status: 200, body: fs.readFileSync(f), headers: { 'content-type': mime(f) } });
      return route.fulfill({ status: 404, body: 'nf' });
    }
    if (u.hostname === 'tiles.openfreemap.org' && u.pathname.startsWith('/styles/')) return route.fulfill({ status: 200, body: JSON.stringify(STYLE), headers: cors });
    if (/(^|\.)mapillary\.com$/.test(u.hostname)) { net.mly++; return hang(route); }
    return route.fulfill({ status: 503, body: '', headers: cors });
  });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', e => errs.push(String(e && e.message || e).slice(0, 300)));
  await page.goto('https://app.test/index.html');
  await page.waitForFunction(() => typeof map !== 'undefined' && map && map.isStyleLoaded && map.isStyleLoaded() && typeof parkCheck === 'function' && typeof loadMapillaryForView === 'function',
    null, { timeout: 30000 }).catch(async () => { throw new Error('lapa negatavojas: ' + errs.join(' | ')); });
  const res = {};
  // 1) Zīmju ielāde kartē
  res.tiles = await page.evaluate(async () => {
    state.mlyToken = 'test-token'; state.mlyTiles.clear();
    map.jumpTo({ center: [24.1052, 56.9496], zoom: 16 });
    const t0 = performance.now();
    loadMapillaryForView();
    let started = false;
    for (;;) {
      await new Promise(r => setTimeout(r, 100));
      if (mlyLoading) started = true;
      if ((started && !mlyLoading) || performance.now() - t0 > 20000)
        return { ms: Math.round(performance.now() - t0), started, loading: mlyLoading, loader: document.getElementById('loader').classList.contains('show') ? document.getElementById('loaderText').textContent : '', failed: !!state.mlyFailed };
    }
  });
  res.tilesOk = res.tiles.started && !res.tiles.loading && res.tiles.ms < 11000 && res.tiles.failed;
  // 2) Stāvēšanas pārbaude
  res.park = await page.evaluate(async () => {
    state.mlyTiles.clear();
    let t0 = performance.now();
    const signsOk = await Promise.race([parkLoadSigns(56.9496, 24.25), new Promise(r => setTimeout(() => r('iestrēga'), 20000))]);   // citas flīzes nekā 1. daļā
    const signsMs = Math.round(performance.now() - t0);
    // Testa kartē ceļu nav (stils bez flīzēm) — ceļu gaidīšanu izlaiž, lai mērītu tikai Mapillary daļu
    parkEnsureView = async () => true;
    state.mlyTiles.clear();
    t0 = performance.now();
    parkCheck(56.9496, 24.4, {});
    for (;;) {
      await new Promise(r => setTimeout(r, 100));
      if ((parkCur && Math.abs(parkCur.lng - 24.4) < 1e-6) || performance.now() - t0 > 25000)
        return { signsMs, signsOk, ms: Math.round(performance.now() - t0), done: !!parkCur, head: parkCur && parkCur.verdict ? String(parkCur.verdict.headline || '') : '', body: document.getElementById('parkBody').textContent.slice(0, 80) };
    }
  });
  res.parkOk = res.park.signsOk === false && res.park.signsMs < 9500 && res.park.done && res.park.ms < 12000;
  res.mlyRequests = net.mly;
  res.errors = errs;
  fs.writeFileSync(OUT + '.json', JSON.stringify(res, null, 2));
  await browser.close();
  const ok = res.tilesOk && res.parkOk && net.mly > 0 && !errs.length;
  console.log(ok ? 'Mapillary „karājas” tests: viss kārtībā ' + JSON.stringify({ tiles: res.tiles.ms, signs: res.park.signsMs, park: res.park.ms }) : 'Mapillary „karājas” tests: KĻŪDA\n' + JSON.stringify(res, null, 2));
  process.exit(ok ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
