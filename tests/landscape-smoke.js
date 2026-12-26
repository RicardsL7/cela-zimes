// 10.12.2026 (audits V4): ainavas režīms (telefons turētājā) — paneļi un navigācijas kartītes neaizsedz karti un bultu (Playwright).
// 844×390 un 667×375: meklēšana, navigācijas kartīte, apakšējā josla, maršruta kartīte un visi paneļi — kreisajā kolonnā;
// bulta redzama katrā stāvoklī (miers, iestatījumi, ziņot, atrast tuvumā, stāvēšana, „Kopā”, Garāža, maršruts, navigācija),
// redzami ≥ 40 % kartes. 390×844 (portrets) — kā līdz šim. Lietošana: node tests/landscape-smoke.js <repo mape> [izvades prefikss]
const { chromium } = require('playwright');
const { guardedLaunch } = require('./prod-guard.js');   // 17.12: produkcijas datubāze bloķēta
const fs = require('fs'), path = require('path');
const ROOT = path.resolve(process.argv[2] || '.'), OUT = process.argv[3] || '/tmp/landscape-smoke';
const STYLE = { version: 8, sources: {}, layers: [{ id: 'background', type: 'background', paint: { 'background-color': '#dde' } }] };
const mime = f => /\.m?js$/.test(f) ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : f.endsWith('.html') ? 'text/html' : f.endsWith('.json') ? 'application/json' : f.endsWith('.svg') ? 'image/svg+xml' : f.endsWith('.png') ? 'image/png' : f.endsWith('.woff2') ? 'font/woff2' : 'application/octet-stream';
async function run(browser, W, H) {
  const ctx = await browser.newContext({ timezoneId: 'Europe/Riga', serviceWorkers: 'block', viewport: { width: W, height: H }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  const authSrc = fs.readFileSync(path.join(ROOT, 'auth.js'), 'utf8');
  const v = { terms: (authSrc.match(/CZ_TERMS_VERSION\s*=\s*['"]([^'"]+)/) || [])[1], privacy: (authSrc.match(/CZ_PRIVACY_VERSION\s*=\s*['"]([^'"]+)/) || [])[1] };
  await ctx.addInitScript(v => { try { localStorage.setItem('cz.consent', JSON.stringify({ terms: v.terms, privacy: v.privacy, at: 'x' })); localStorage.setItem('cz.lang', 'lv'); localStorage.setItem('cz.traffic.share', 'no'); } catch (e) {} }, v);
  await ctx.route('**/*', route => {
    const u = new URL(route.request().url()), cors = { 'access-control-allow-origin': '*', 'content-type': 'application/json' };
    if (u.hostname === 'app.test') {
      if (u.pathname === '/mly-config.js') return route.fulfill({ status: 200, body: '', headers: { 'content-type': 'text/javascript' } });
      const f = path.join(ROOT, decodeURIComponent(u.pathname));
      if (f.startsWith(ROOT) && fs.existsSync(f) && fs.statSync(f).isFile()) return route.fulfill({ status: 200, body: fs.readFileSync(f), headers: { 'content-type': mime(f) } });
      return route.fulfill({ status: 404, body: 'nf' });
    }
    if (u.hostname === 'tiles.openfreemap.org' && u.pathname.startsWith('/styles/')) return route.fulfill({ status: 200, body: JSON.stringify(STYLE), headers: cors });
    return route.fulfill({ status: 503, body: '', headers: cors });
  });
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', e => errs.push(String(e.message).slice(0, 150)));
  await page.goto('https://app.test/index.html');
  await page.waitForFunction(() => typeof map !== 'undefined' && map && map.isStyleLoaded && map.isStyleLoaded() && typeof startNav === 'function', null, { timeout: 30000 });
  await page.evaluate(() => onPosition({ timestamp: Date.now(), coords: { latitude: 56.95, longitude: 24.10, speed: 0, heading: 90, accuracy: 5 } }));
  await page.waitForTimeout(800);
  // Cik daudz kartes redzams (punktu režģis — elementFromPoint ir karte) un vai bulta (meMarker) redzama
  const measure = () => page.evaluate(() => {
    const W = innerWidth, H = innerHeight; let n = 0, vis = 0;
    for (let x = 10; x < W; x += 20) for (let y = 10; y < H; y += 20) { n++; const e = document.elementFromPoint(x, y); if (e && e.closest('#map') && !e.closest('.maplibregl-marker')) vis++; }
    let arrow = null;
    if (typeof meMarker !== 'undefined' && meMarker) { const r = meMarker.getElement().getBoundingClientRect(); const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      const e = document.elementFromPoint(cx, cy); arrow = { x: Math.round(cx), y: Math.round(cy), visible: cx > 0 && cy > 0 && cx < W && cy < H && !!e && !!e.closest('#map') }; }
    // 16.12.2026: spidometrs (ar ātruma zīmi) — kartes apakšā, neaizsedz bultu un nepārklājas ar paneļiem / pogām
    let speedo = null;
    const sp = document.getElementById('limitBadge');
    if (sp && !sp.hidden && getComputedStyle(sp).display !== 'none') {
      const boxes = [sp, document.getElementById('limitSign')].filter(e => e && !e.hidden).map(e => e.getBoundingClientRect());
      const R = { l: Math.min(...boxes.map(b => b.left)), t: Math.min(...boxes.map(b => b.top)), r: Math.max(...boxes.map(b => b.right)), b: Math.max(...boxes.map(b => b.bottom)) };
      const hits = [];
      for (const el of document.querySelectorAll('.topbar, .places-btn, .nav-banner, .next-sign, .bottombar, .route-card, .fab, .nav-alert, .rep-prompt, .drive-lock')) {
        if (el.hidden || el.closest('[hidden]') || getComputedStyle(el).display === 'none' || getComputedStyle(el).visibility === 'hidden') continue;
        const b = el.getBoundingClientRect(); if (!b.width || !b.height) continue;
        if (b.left < R.r - 1 && b.right > R.l + 1 && b.top < R.b - 1 && b.bottom > R.t + 1) hits.push(el.id || el.className.split(' ')[0]);
      }
      const near = arrow ? Math.hypot(Math.max(R.l - arrow.x, 0, arrow.x - R.r), Math.max(R.t - arrow.y, 0, arrow.y - R.b)) : null;
      const col = document.querySelector('.topbar').getBoundingClientRect(), cs = getComputedStyle(sp);
      speedo = { top: Math.round(R.t), bottom: Math.round(R.b), left: Math.round(R.l), lowerPart: R.t > H * 0.5, hits, arrowGap: near == null ? null : Math.round(near),
        inColumn: R.l >= col.left - 1 && R.r <= col.right + 1, rightOfColumn: R.l > col.right, bottomGap: Math.round(H - R.b), trans: cs.transitionProperty + ' ' + cs.transitionDuration,
        motion: typeof czMo !== 'undefined' && czMo.on && CZ_MOTION_SEL.includes('#limitBadge') && CZ_MOTION.enterMs === 380 };
    }
    return { mapPct: Math.round(vis / n * 100), arrow, speedo };
  });
  const res = {};
  const shot = async name => { res[name] = await measure(); await page.screenshot({ path: `${OUT}-${W}x${H}-${name}.png` }); };
  await shot('idle');
  const close = () => page.evaluate(() => { for (const id of ['settings', 'reportSheet', 'placesSheet', 'parkSheet', 'ridesSheet', 'garageSheet', 'menuDrawer']) { const e = document.getElementById(id); if (e) e.hidden = true; } });
  for (const [name, fn] of [
    ['settings', () => toggleSettings(true)], ['report', () => { document.getElementById('reportSheet').hidden = false; }],
    ['places', () => openPlaces()], ['park', () => document.getElementById('parkBtn').click()],
    ['rides', () => document.getElementById('ridesBtn').click()], ['garage', () => document.getElementById('garageBtn').click()]]) {
    await page.evaluate(fn).catch(e => errs.push(name + ': ' + e.message)); await page.waitForTimeout(1200); await shot(name); await close(); await page.waitForTimeout(300);
  }
  // Navigācija
  await page.evaluate(async () => {
    const LAT = 56.95, LNG = 24.10, KX = 111320 * Math.cos(LAT * Math.PI / 180), KY = 111320, E = 1200, N = 400, tLng = LNG + E / KX, line1 = [];
    for (let d = 0; d <= E; d += 100) line1.push([LNG + d / KX, LAT]);
    const line2 = [[tLng, LAT], [tLng, LAT + 200 / KY], [tLng, LAT + N / KY]];
    const r = parseOsrmRoute({ distance: E + N, duration: 120, legs: [{ steps: [
      { geometry: { coordinates: line1 }, maneuver: { type: 'depart', location: line1[0], bearing_after: 90 }, distance: E, duration: 60, name: 'Jūrmalas gatve' },
      { geometry: { coordinates: line2 }, maneuver: { type: 'turn', modifier: 'left', location: [tLng, LAT], bearing_before: 90, bearing_after: 0 }, distance: N, duration: 30, name: 'Anniņmuižas bulvāris' },
      { geometry: { coordinates: [line2[2], line2[2]] }, maneuver: { type: 'arrive', location: line2[2] }, distance: 0, duration: 0, name: '' } ] }] });
    state.nav.dest = { lat: line2[2][1], lng: line2[2][0], name: 'Galamērķis' }; state.nav.route = r; state.nav.routes = [r];
    signs.setRoute(r); drawRoute(r); document.getElementById('routeCard').hidden = false; document.documentElement.classList.add('previewing'); if (typeof syncBottombar === 'function') syncBottombar();
  }).catch(e => errs.push('route ' + e.message));
  await page.waitForTimeout(800); await shot('route');
  await page.evaluate(() => { startNav(); state.follow = true; });
  for (let i = 0; i < 6; i++) { await page.evaluate(i => onPosition({ timestamp: Date.now(), coords: { latitude: 56.95, longitude: 24.10 + i * 0.00025, speed: 13, heading: 90, accuracy: 5 } }), i); await page.waitForTimeout(700); }
  await page.evaluate(() => { if (typeof closeParkSheet === 'function') closeParkSheet(); parkSeq++; state.follow = true; });
  for (let i = 6; i < 10; i++) { await page.evaluate(i => onPosition({ timestamp: Date.now(), coords: { latitude: 56.95, longitude: 24.10 + i * 0.00025, speed: 13, heading: 90, accuracy: 5 } }), i); await page.waitForTimeout(700); }
  await page.waitForTimeout(1500); await shot('nav');
  res.errs = errs;
  await ctx.close();
  return res;
}

(async () => {
  const browser = await guardedLaunch(chromium, { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const out = {}, bad = [];
  for (const [W, H] of [[844, 390], [667, 375], [750, 340], [390, 844]]) {   // 750×340 — iPhone Safari guļus ar rīkjoslu
    const r = out[W + 'x' + H] = await run(browser, W, H);
    const land = W > H;
    for (const [k, v] of Object.entries(r)) {
      if (k === 'errs') { if (v.length) bad.push(`${W}x${H}: lapas kļūdas ${v.join(' | ')}`); continue; }
      // Ainavā bulta redzama VISOS stāvokļos (paneļi kolonnā); portretā — kā līdz šim (bez paneļa un navigācijā)
      const mustSee = land || ['idle', 'route', 'nav', 'park', 'rides', 'garage'].includes(k);
      if (mustSee && !(v.arrow && v.arrow.visible)) bad.push(`${W}x${H} ${k}: bulta nav redzama ${JSON.stringify(v.arrow)}`);
      if (land && v.mapPct < 40) bad.push(`${W}x${H} ${k}: redzami tikai ${v.mapPct} % kartes`);
      // 16.12.2026: ainavā spidometrs kartes apakšā (ne vidū), bez pārklāšanās; bultai ≥ 40 px brīvs
      if (land && v.speedo && ['idle', 'nav', 'route'].includes(k)) {
        if (!v.speedo.lowerPart) bad.push(`${W}x${H} ${k}: spidometrs kartes vidū / augšā ${JSON.stringify(v.speedo)}`);
        if (v.speedo.hits.length) bad.push(`${W}x${H} ${k}: spidometrs pārklājas ar ${v.speedo.hits.join(', ')}`);
        if (v.speedo.arrowGap != null && v.speedo.arrowGap < 40) bad.push(`${W}x${H} ${k}: spidometrs pie bultas (${v.speedo.arrowGap} px)`);
      }
      if (land && ['idle', 'nav'].includes(k) && !v.speedo) bad.push(`${W}x${H} ${k}: spidometrs nav redzams`);
      // 16.12.2026 (2): miera stāvoklī — pašā apakšējā kreisajā stūrī (kolonnā, zem kartītēm); navigācijā — blakus joslai; pāreja ~300 ms
      // 6. posms (26.12.2026): pāreja — motion.js (translate 380 ms, tests/motion-smoke.js ainavā), nevis left / bottom pāreja
      if (land && k === 'idle' && v.speedo && !(v.speedo.inColumn && v.speedo.bottomGap <= 24)) bad.push(`${W}x${H} idle: spidometrs nav apakšējā kreisajā stūrī ${JSON.stringify(v.speedo)}`);
      if (land && k === 'nav' && v.speedo && !v.speedo.rightOfColumn) bad.push(`${W}x${H} nav: spidometrs nav blakus joslai ${JSON.stringify(v.speedo)}`);
      if (land && v.speedo && !(v.speedo.motion && !['left', 'bottom', 'top', 'right'].some(x => v.speedo.trans.split(/[\s,]+/).includes(x)))) bad.push(`${W}x${H} ${k}: nav plūstošas pārejas (motion.js) ${v.speedo.trans}`);
    }
  }
  // „Samazināt kustību” — spidometram bez pārejas
  { const c = await browser.newContext({ viewport: { width: 844, height: 390 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
    const p = await c.newPage();
    await p.setContent(`<html><head><style>${fs.readFileSync(path.join(ROOT, 'style-gl.css'), 'utf8')}</style></head><body><div id="limitBadge" class="limit-badge speedo"></div></body></html>`);
    const t = await p.evaluate(() => getComputedStyle(document.getElementById('limitBadge')).transitionDuration);
    if (!/^0s(, 0s)*$/.test(t)) bad.push('samazināt kustību: spidometram pāreja ' + t);
    await c.close(); }
  await browser.close();
  fs.writeFileSync(OUT + '.json', JSON.stringify(out, null, 2));
  console.log(bad.length ? 'Ainavas režīms (V4): KĻŪDA\n  ' + bad.join('\n  ') : 'Ainavas režīms (V4): viss kārtībā ' + JSON.stringify(Object.fromEntries(Object.entries(out).map(([k, r]) => [k, r.nav.mapPct]))));
  process.exit(bad.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
