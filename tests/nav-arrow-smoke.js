// Vizuālā pārveide, 1. posms (24.12.2026): manevra bulta pārlūkā (Playwright, Chromium, WebGL — swiftshader).
// Īpašnieka prasība: „bulta pilnībā nosedz maršrutu pagriezienā — nekas neizspraucas (ne stūrī, ne gar malām)”.
// Rīgas OSRM fragmenti (tests/fixtures/nav/riga-maneuvers.json): kreisais un labais pagrieziens, U-pagriezieni, nobrauktuve,
// iekļaušanās, aplis — naktī un dienā. Katram: navigācija, braucējs ~45 m pirms manevra → bulta (daudzstūris, 3D) kartē;
// ekrānuzņēmumā ap bultu (3 px ārpus tās malas) nedrīkst būt maršruta zilo pikseļu, izņemot vietu, kur maršruts turpinās
// aiz bultas gala un pirms astes. Ekrānuzņēmumi — <izvade>-<nosaukums>.png (pārskatam).
// Lietošana: node tests/nav-arrow-smoke.js <repo mape> <izvades prefikss>
const { chromium } = require('playwright');
const { guardedLaunch } = require('./prod-guard.js');
const fs = require('fs'), path = require('path');
const ARGS = process.argv.slice(2);
const ROOT = ARGS[0], OUT = ARGS[1] || '/tmp/nav-arrow-smoke';
const FX = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests', 'fixtures', 'nav', 'riga-maneuvers.json'), 'utf8')).routes;
const BG = { dark: '#1b2638', light: '#eef2f6' };
const style = bg => ({ version: 8, sources: {}, layers: [{ id: 'background', type: 'background', paint: { 'background-color': bg } }] });
const mime = f => f.endsWith('.js') || f.endsWith('.mjs') ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : f.endsWith('.html') ? 'text/html' : f.endsWith('.json') ? 'application/json' : f.endsWith('.svg') ? 'image/svg+xml' : f.endsWith('.png') ? 'image/png' : 'application/octet-stream';

(async () => {
  const browser = await guardedLaunch(chromium, { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = await browser.newContext({ timezoneId: 'Europe/Riga', serviceWorkers: 'block', viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
  const authSrc = fs.readFileSync(path.join(ROOT, 'auth.js'), 'utf8');
  const v = { terms: (authSrc.match(/CZ_TERMS_VERSION = '([^']+)'/) || [])[1], privacy: (authSrc.match(/CZ_PRIVACY_VERSION = '([^']+)'/) || [])[1] };
  await ctx.addInitScript(v => {
    try {
      localStorage.setItem('cz.consent', JSON.stringify({ terms: v.terms, privacy: v.privacy, at: 'x' }));
      localStorage.setItem('cz.lang', 'lv'); localStorage.setItem('cz.traffic.share', 'no'); localStorage.setItem('basemap', JSON.stringify('dark'));
    } catch (e) {}
  }, v);
  let theme = 'dark';
  await ctx.route('**/*', route => {
    const u = new URL(route.request().url());
    const cors = { 'access-control-allow-origin': '*', 'content-type': 'application/json' };
    if (u.hostname === 'app.test') {
      const f = path.join(path.resolve(ROOT), decodeURIComponent(u.pathname));
      if (f.startsWith(path.resolve(ROOT)) && fs.existsSync(f) && fs.statSync(f).isFile()) return route.fulfill({ status: 200, body: fs.readFileSync(f), headers: { 'content-type': mime(f) } });
      return route.fulfill({ status: 404, body: 'nf' });
    }
    if (u.hostname === 'tiles.openfreemap.org' && u.pathname.startsWith('/styles/')) return route.fulfill({ status: 200, body: JSON.stringify(style(BG[theme])), headers: cors });
    return route.fulfill({ status: 503, body: '', headers: cors });
  });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', e => errs.push(String(e && e.message || e).slice(0, 300)));
  await page.goto('https://app.test/index.html');
  await page.waitForFunction(() => typeof map !== 'undefined' && map && map.isStyleLoaded && map.isStyleLoaded() && map.getSource('turn-arrow') && typeof startNav === 'function', null, { timeout: 40000 });
  const res = {}, bad = [];
  const cases = [['imanta', 1], ['imanta', 2], ['uturn', 1], ['uturn2', 1], ['ramp', 1], ['ramp', 2], ['rotary', 1], ['sharp135', 1], ['hairpin165', 1]];
  for (const th of ['dark', 'light']) {
    theme = th;
    await page.evaluate(async ({ th, bg }) => {
      setAlertTheme(th);
      map.setStyle({ version: 8, sources: {}, layers: [{ id: 'background', type: 'background', paint: { 'background-color': bg } }] }, { diff: false });
      await new Promise(r => map.once('idle', r));
    }, { th, bg: BG[th] });
    for (const [name, si] of cases) {
      const r = await page.evaluate(async ({ steps, si }) => {
        if (state.nav.active) endNav();
        const route = parseOsrmRoute({ legs: [{ steps }], distance: 1000, duration: 100 });
        const st = route.steps[si], at = route.cum[st._start], along = Math.max(0, at - 45);
        state.testMode = true;
        const p = routePointAt(route, along);
        state.me = { lat: p.lat, lng: p.lng, speedKmh: 30, accuracy: 6 };
        state.nav.dest = { name: 'x', lat: route.coords[route.coords.length - 1][1], lng: route.coords[route.coords.length - 1][0] };
        state.nav.routes = [route]; state.nav.route = route;
        drawRoute(route); signs.setRoute(route); prepareRoute(route);
        startNav(); stopSimulation();
        for (let k = 0; k < 4; k++) { onFix(p.lat, p.lng, 30, p.bearing, 1000, 6, Date.now()); await new Promise(r => setTimeout(r, 300)); }
        // Skaita tikai maršrutu un bultu: pārējie slāņi (zīmes, precizitātes aplis) un HTML marķieri — paslēpti; nobrauktā daļa arī
        for (const l of map.getStyle().layers) if (!/^(route-(line|casing|halo)|turn-arrow|background)/.test(l.id)) map.setLayoutProperty(l.id, 'visibility', 'none');
        let css = document.getElementById('arrowTestCss'); if (!css) { css = document.createElement('style'); css.id = 'arrowTestCss'; css.textContent = '.maplibregl-marker{visibility:hidden!important}'; document.head.appendChild(css); }
        await new Promise(r => setTimeout(r, 900));
        await new Promise(r => map.once('idle', r));
        const sh = czArrow.shape;
        if (!sh || !state.nav.arrowSpan) return { ok: false, why: 'nav bultas', kind: navManeuverKind(st) };
        // Uzzīmētā (līdz braucējam apgrieztā) bulta; aste — pie braucēja vai bultas sākumā
        const ring = (czArrow.ring || sh.ring).map(c => { const q = map.project(c); return [q.x, q.y]; });
        const tail = map.project(routePointAt(route, Math.max(sh.a0, (state.nav.shown || 0) + 1))), tip = map.project(routePointAt(route, sh.a1));
        return { ok: true, ring, tail: [tail.x, tail.y], tip: [tip.x, tip.y], casingPx: routeCasingPx(map.getZoom()), kind: navManeuverKind(st), zoom: map.getZoom() };
      }, { steps: JSON.parse(JSON.stringify(FX[name])), si });
      const key = th + '-' + name + '-' + si;
      if (!r.ok) { bad.push(key + ': ' + r.why); res[key] = r; continue; }
      const png = await page.screenshot({ path: OUT + '-' + key + '.png' });
      // Zilie maršruta pikseļi 3 px joslā ap bultu (ārpus tās), izņemot ap galu un asti (tur maršruts turpinās)
      const leak = await page.evaluate(async ({ b64, ring, tail, tip, casingPx }) => {
        const img = await new Promise((ok, no) => { const im = new Image(); im.onload = () => ok(im); im.onerror = no; im.src = 'data:image/png;base64,' + b64; });
        const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
        const g = c.getContext('2d'); g.drawImage(img, 0, 0);
        const data = g.getImageData(0, 0, c.width, c.height).data;
        const mask = document.createElement('canvas'); mask.width = c.width; mask.height = c.height;
        const m = mask.getContext('2d');
        const path2 = () => { m.beginPath(); ring.forEach((p, i) => (i ? m.lineTo(p[0], p[1]) : m.moveTo(p[0], p[1]))); m.closePath(); };
        m.lineJoin = 'round'; m.strokeStyle = '#f00'; m.lineWidth = 6 + 2 * 3; path2(); m.stroke();        // josla līdz ~6 px ārpus malas
        m.fillStyle = '#000'; path2(); m.fill();                                                          // pati bulta — neskaita
        m.globalCompositeOperation = 'destination-out';
        for (const q of [tail, tip]) { m.beginPath(); m.arc(q[0], q[1], casingPx * 0.9 + 6, 0, 2 * Math.PI); m.fill(); }
        const md = m.getImageData(0, 0, c.width, c.height).data;
        let n = 0, band = 0;
        for (let i = 0; i < data.length; i += 4) {
          if (md[i] < 200 || md[i + 3] < 200) continue;
          band++;
          const r = data[i], gg = data[i + 1], b = data[i + 2];
          if (b > 140 && b - r > 70 && b - gg > 15) n++;
        }
        return { n, band };
      }, { b64: png.toString('base64'), ring: r.ring, tail: r.tail, tip: r.tip, casingPx: r.casingPx });
      res[key] = { kind: r.kind, leak: leak.n, band: leak.band, zoom: +r.zoom.toFixed(2) };
      if (leak.band < 200) bad.push(key + ': josla ap bultu nav redzama (' + leak.band + ')');
      if (leak.n > 4) bad.push(key + ': maršruts izspraucas ap bultu — ' + leak.n + ' zili pikseļi');
    }
  }
  await browser.close();
  fs.writeFileSync(OUT + '.json', JSON.stringify({ res, errs }, null, 1));
  if (errs.length) bad.push('kļūdas lapā: ' + errs.join(' | '));
  console.log(bad.length ? 'BULTAS TESTS NEIZDEVĀS:\n  ' + bad.join('\n  ') + '\n' + JSON.stringify(res) : 'Manevra bultas tests: viss kārtībā ' + JSON.stringify(res));
  process.exit(bad.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
