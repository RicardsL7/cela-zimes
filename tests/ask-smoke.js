// 10.12.2026 (audits A4): jautājums par ziņojumu tikai PĒC brauciena — pārlūkā (Playwright, Chromium).
//   1) Braucot garām ziņojumam: tikai report_pass (serverim), ekrānā nekā — arī ilgāk braucot.
//   2) Īsa apstāšanās (luksofors) — nekā. Stāv ≥ stopS → kartīte par jaunāko („Vai sastrēgums vēl bija?”) ar „Pabrauci garām pirms … min”,
//      JĀ / NĒ / Nezinu, bez skaitītāja; JĀ → report_confirm stāvot (ātrums 0) → „Paldies! +10 monētas”.
//   3) Nākamais jautājums — tikai pēc gapS; sākot braukt — kartīte pazūd (jautājums paliek rindā).
//   4) Navigācija pabeigta → jautā uzreiz (stāvot), arī ja stopS ir 2 min — par to pašu, kas palika rindā.
// Serveris aizstāts (reportsApi.pass / confirm testā); stāvēšanas laiks testā īsāks (valstu dati lapā: stopS 4 s, gapS 3 s).
// Lietošana: node tests/ask-smoke.js <repo mape> [izvades prefikss]
const { chromium } = require('playwright');
const { guardedLaunch } = require('./prod-guard.js');   // 17.12: produkcijas datubāze bloķēta
const fs = require('fs'), path = require('path');
const ROOT = path.resolve(process.argv[2] || '.'), OUT = process.argv[3] || '/tmp/ask-smoke';
const STYLE = { version: 8, sources: {}, layers: [{ id: 'background', type: 'background', paint: { 'background-color': '#dde' } }] };
const mime = f => /\.m?js$/.test(f) ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : f.endsWith('.html') ? 'text/html' : f.endsWith('.json') ? 'application/json' : f.endsWith('.svg') ? 'image/svg+xml' : f.endsWith('.png') ? 'image/png' : f.endsWith('.woff2') ? 'font/woff2' : 'application/octet-stream';

(async () => {
  const browser = await guardedLaunch(chromium, { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = await browser.newContext({ timezoneId: 'Europe/Riga', serviceWorkers: 'block', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const authSrc = fs.readFileSync(path.join(ROOT, 'auth.js'), 'utf8');
  const v = { terms: (authSrc.match(/CZ_TERMS_VERSION\s*=\s*['"]([^'"]+)/) || [])[1], privacy: (authSrc.match(/CZ_PRIVACY_VERSION\s*=\s*['"]([^'"]+)/) || [])[1] };
  await ctx.addInitScript(v => { try { localStorage.setItem('cz.consent', JSON.stringify({ terms: v.terms, privacy: v.privacy, at: 'x' })); localStorage.setItem('cz.lang', 'lv'); localStorage.setItem('cz.traffic.share', 'no'); } catch (e) {} }, v);
  await ctx.route('**/*', route => {
    const u = new URL(route.request().url());
    const cors = { 'access-control-allow-origin': '*', 'content-type': 'application/json' };
    if (u.hostname === 'app.test') {
      if (u.pathname === '/mly-config.js') return route.fulfill({ status: 200, body: '', headers: { 'content-type': 'text/javascript' } });
      const f = path.join(ROOT, decodeURIComponent(u.pathname));
      if (f.startsWith(ROOT) && fs.existsSync(f) && fs.statSync(f).isFile()) return route.fulfill({ status: 200, body: fs.readFileSync(f), headers: { 'content-type': mime(f) } });
      return route.fulfill({ status: 404, body: 'nf' });
    }
    if (u.hostname === 'tiles.openfreemap.org' && u.pathname.startsWith('/styles/')) return route.fulfill({ status: 200, body: JSON.stringify(STYLE), headers: cors });
    if (/supabase\.co$/.test(u.hostname)) return route.fulfill({ status: route.request().method() === 'OPTIONS' ? 204 : 200, body: '[]', headers: Object.assign({ 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }, cors) });
    return route.fulfill({ status: 503, body: '', headers: cors });
  });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', e => errs.push(String(e && e.message || e).slice(0, 200)));
  await page.goto('https://app.test/index.html');
  await page.waitForFunction(() => typeof map !== 'undefined' && map && map.isStyleLoaded && map.isStyleLoaded() && typeof reportAskTick === 'function' && reportsApi,
    null, { timeout: 30000 });
  await page.evaluate(() => {
    window.__calls = [];
    reportsApi.pass = async (rid, ev) => { __calls.push(['pass', rid, ev.speedKmh]); return { ok: true }; };
    reportsApi.confirm = async (rid, a, ev) => { __calls.push(['confirm', rid, a, ev.speedKmh]); return { coins: 10, balance: 60 }; };
    Object.assign(CZ_COUNTRY_DATA._default.reportAsk, { stopS: 4, gapS: 3 });
    const mk = (n, type) => ({ id: 'rep:' + n, rid: 'r' + n, type, source: 'shared', mine: false, lat: 56.95, lng: 24.11, heading: 90, expiresAt: Date.now() + 3600e3 });
    window.__items = [mk(1, 'police'), mk(2, 'jam')];
    for (const it of __items) reportsState.pending.set(it.id, it);                         // kandidāti (citu ziņojumi)
    let i = 0;
    nextAlertAhead = () => (i < __items.length ? { it: __items[i], dist: 120 } : null);   // „priekšā uz mana ceļa” (bez ceļu datiem)
    window.__drivePast = () => { reportPassTick(); i++; };
    window.__fix = (lat, lng, sp) => onFix(lat, lng, sp, 90, 900, 8);
  });
  const shown = () => page.evaluate(() => { const b = document.getElementById('repPrompt'); return b && b.classList.contains('show') ? b.textContent : ''; });
  const res = {};
  // 1) Brauc garām diviem ziņojumiem (50 km/h), tad brauc vēl 8 s
  let lng = 24.10;
  for (let k = 0; k < 2; k++) { await page.evaluate(([l]) => { __fix(56.95, l, 50); __drivePast(); }, [lng]); lng += 0.0005; await page.waitForTimeout(300); }
  for (let k = 0; k < 8; k++) { await page.evaluate(([l]) => __fix(56.95, l, 50), [lng]); lng += 0.0002; await page.waitForTimeout(1000); }
  res.passCalls = await page.evaluate(() => __calls.filter(c => c[0] === 'pass').length);
  res.whileDriving = await shown();
  // 2) Luksofors 2 s → nekā; stāv ≥ 4 s → kartīte
  for (let k = 0; k < 2; k++) { await page.evaluate(([l]) => __fix(56.95, l, 0), [lng]); await page.waitForTimeout(1000); }
  res.atLight = await shown();
  await page.evaluate(([l]) => __fix(56.95, l, 20), [lng + 0.001]); lng += 0.0015;        // atkal brauc
  const tStop = Date.now();
  let txt = '';
  for (let k = 0; k < 15 && !txt; k++) { await page.evaluate(([l]) => __fix(56.95, l, 0), [lng]); await page.waitForTimeout(1000); txt = await shown(); }
  res.firstMs = Date.now() - tStop; res.first = txt;
  res.noCountdown = await page.evaluate(() => !document.querySelector('#repPrompt .rp-bar'));
  await page.screenshot({ path: OUT + '-card.png' });
  await page.click('#repPrompt .rp-btn.yes');
  await page.waitForTimeout(500);
  res.confirm = await page.evaluate(() => __calls.find(c => c[0] === 'confirm'));
  res.toast = await page.evaluate(() => (document.getElementById('parkToast') || document.getElementById('statusText') || {}).textContent || '');
  // 3) Otrais — tikai pēc gapS (3 s), tad sāk braukt → pazūd
  res.rightAfter = await shown();
  txt = '';
  for (let k = 0; k < 10 && !txt; k++) { await page.evaluate(([l]) => __fix(56.95, l, 0), [lng]); await page.waitForTimeout(1000); txt = await shown(); }
  res.second = txt;
  await page.evaluate(([l]) => __fix(56.95, l, 30), [lng + 0.002]);
  await page.waitForTimeout(3500);
  res.afterMoving = await shown();
  // 4) Navigācija pabeigta → uzreiz (stāvot), arī ar garu stāvēšanas laiku
  await page.evaluate(() => {
    Object.assign(CZ_COUNTRY_DATA._default.reportAsk, { stopS: 120, gapS: 0 });
  });
  await page.evaluate(([l]) => { __fix(56.95, l, 0); reportNavArrived(); }, [lng + 0.003]);
  txt = '';
  for (let k = 0; k < 6 && !txt; k++) { await page.waitForTimeout(1000); txt = await shown(); }
  res.navEnd = txt;
  res.errors = errs;
  fs.writeFileSync(OUT + '.json', JSON.stringify(res, null, 2));
  await browser.close();
  const ok = res.passCalls === 2 && !res.whileDriving && !res.atLight && res.first.includes('Vai sastrēgums vēl bija?') && /Pabrauci garām pirms \d+ min/.test(res.first)
    && res.first.includes('Nezinu') && res.firstMs >= 3500 && res.noCountdown && res.confirm && res.confirm[2] === 'yes' && res.confirm[3] === 0
    && /\+10 monētas/.test(res.toast) && !res.rightAfter && res.second.includes('Vai policija vēl bija tur?') && !res.afterMoving
    && res.navEnd.includes('Vai policija vēl bija tur?') && !errs.length;
  console.log(ok ? `Jautājums pēc brauciena (A4): viss kārtībā {"first":${res.firstMs}}` : 'Jautājums pēc brauciena (A4): KĻŪDA\n' + JSON.stringify(res, null, 2));
  process.exit(ok ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
