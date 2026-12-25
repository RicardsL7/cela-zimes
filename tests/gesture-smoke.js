// Vizuālā pārveide, 3. posms (25.12.2026): kartes bīdīšana un žesti braucot (Playwright, Chromium, pieskārienu emulācija CDP).
// Īpašnieks: „karti pabīdīt izdodas tikai ar 3.–4. mēģinājumu”. Pamatcēlonis — nav-guide.js katrā kadrā map.jumpTo, kas atiestata
// MapLibre žestus, pirms sākas „dragstart”. Šis tests navigācijas laikā (GPS punkti ik sekundi, 50 km/h):
//   1) 20 vilcieni ar vienu pirkstu — katrs kustina karti ar 1. mēģinājumu (sekošana izslēdzas, karte aizbīdīta no bultiņas);
//   2) pieskāriens bez kustības (kā zīmei) — sekošana paliek;
//   3) divu pirkstu tālummaiņa — sekošana izslēdzas;
//   4) pēc vilciena bez pieskārieniem — 10 s paliek, tad pati atgriežas; „Pārskats” — 20 s;
//   5) bez navigācijas (pārlūkošana) — pati neatgriežas (tikai „Centrēt”).
// Neatkarīgā pārskata gadījumi: pirksts uz marķiera, kas pieskāriena laikā izdzēsts; otrs pirksts uz apakšējās joslas (kamera
// nedrīkst sastingt); zīmes logs aiz ekrāna neaptur atgriešanos; „Pārskats” bez lēciena; beigt/sākt navigāciju stāvot — 3D atjaunojas.
// Lietošana: node tests/gesture-smoke.js <repo mape> <izvades prefikss>
const { chromium } = require('playwright');
const { guardedLaunch } = require('./prod-guard.js');   // produkcijas datubāze bloķēta
const fs = require('fs'), path = require('path');
const ROOT = process.argv[2] || '.', OUT = process.argv[3] || '/tmp/gesture-smoke';
const STYLE = { version: 8, sources: {}, layers: [{ id: 'background', type: 'background', paint: { 'background-color': '#dde' } }] };
const mime = f => f.endsWith('.js') || f.endsWith('.mjs') ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : f.endsWith('.html') ? 'text/html' : f.endsWith('.json') ? 'application/json' : f.endsWith('.svg') ? 'image/svg+xml' : f.endsWith('.png') ? 'image/png' : 'application/octet-stream';
const W = 400, H = 860, SHOTS = process.env.SHOTS || '';   // SHOTS=<mape> — ekrānuzņēmumi pirms/pēc salīdzinājumam

(async () => {
  const browser = await guardedLaunch(chromium, { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = await browser.newContext({ timezoneId: 'Europe/Riga', serviceWorkers: 'block', viewport: { width: W, height: H }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  const authSrc = fs.readFileSync(path.join(ROOT, 'auth.js'), 'utf8');
  const v = { terms: (authSrc.match(/CZ_TERMS_VERSION = '([^']+)'/) || [])[1], privacy: (authSrc.match(/CZ_PRIVACY_VERSION = '([^']+)'/) || [])[1] };
  await ctx.addInitScript(v => {
    try { localStorage.setItem('cz.consent', JSON.stringify({ terms: v.terms, privacy: v.privacy, at: 'x' })); localStorage.setItem('cz.lang', 'lv'); localStorage.setItem('cz.traffic.share', 'no'); } catch (e) {}
    const g = { watchPosition: () => 1, clearWatch: () => {}, getCurrentPosition: () => {} };
    try { Object.defineProperty(navigator, 'geolocation', { value: g, configurable: true }); } catch (e) {}
  }, v);
  await ctx.route('**/*', route => {
    const u = new URL(route.request().url());
    if (u.hostname === 'app.test') {
      const f = path.join(path.resolve(ROOT), decodeURIComponent(u.pathname));
      if (f.startsWith(path.resolve(ROOT)) && fs.existsSync(f) && fs.statSync(f).isFile()) return route.fulfill({ status: 200, body: fs.readFileSync(f), headers: { 'content-type': mime(f) } });
      return route.fulfill({ status: 404, body: 'nf' });
    }
    if (u.hostname === 'tiles.openfreemap.org' && u.pathname.startsWith('/styles/')) return route.fulfill({ status: 200, body: JSON.stringify(STYLE), headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*' } });
    return route.fulfill({ status: 503, body: '', headers: { 'access-control-allow-origin': '*' } });
  });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', e => errs.push(String(e && e.message || e).slice(0, 200)));
  await page.goto('https://app.test/index.html');
  await page.waitForFunction(() => typeof map !== 'undefined' && map && map.isStyleLoaded && map.isStyleLoaded() && typeof onPosition === 'function', null, { timeout: 30000 })
    .catch(async e => { throw new Error('karte negatavojas: ' + await page.evaluate(() => [typeof map, typeof onPosition, document.readyState].join('/')).catch(x => x.message) + ' ' + errs.join(' | ')); });
  await page.waitForTimeout(1500);
  const cdp = await ctx.newCDPSession(page);
  const touch = async (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })) });
  // Viens pirksts: uzliek, ~16 ms soļi (kā īsts pirksts), noņem
  const swipe = async (x0, y0, dx, dy, steps = 12) => {
    await touch('touchStart', [[x0, y0]]);
    for (let i = 1; i <= steps; i++) { await page.waitForTimeout(16); await touch('touchMove', [[x0 + dx * i / steps, y0 + dy * i / steps]]); }
    await touch('touchEnd', []);
  };
  const st = () => page.evaluate(() => {
    const p = meMarker ? map.project(meMarker.getLngLat()) : null, c = map.project(map.getCenter());
    return { follow: state.follow, nav: !!state.nav.active, off: p ? Math.round(Math.hypot(p.x - c.x, p.y - c.y)) : null,
      me: p ? [Math.round(p.x), Math.round(p.y)] : null, zoom: +map.getZoom().toFixed(2), ov: !!document.getElementById('overviewBtn') && !document.getElementById('overviewBtn').hidden,
      rc: !document.getElementById('recenterBtn').hidden };
  });

  // Brauciens: 10 km taisni uz austrumiem, GPS punkts ik sekundi (50 km/h)
  await page.evaluate(() => {
    const LAT = 56.95, LNG = 24.10, KX = 111320 * Math.cos(LAT * Math.PI / 180), E = 10000, line = [];
    for (let d = 0; d <= E; d += 200) line.push([LNG + d / KX, LAT]);
    const r = parseOsrmRoute({ distance: E, duration: E / 14, legs: [{ steps: [
      { geometry: { coordinates: line }, maneuver: { type: 'depart', location: line[0], bearing_after: 90 }, distance: E, duration: E / 14, name: 'Jūrmalas gatve' },
      { geometry: { coordinates: [line[line.length - 1], line[line.length - 1]] }, maneuver: { type: 'arrive', location: line[line.length - 1] }, distance: 0, duration: 0, name: '' } ] }] });
    const ms = 50 / 3.6, t0 = Date.now();
    const fix = () => { const a = Math.min(E - 100, (Date.now() - t0) / 1000 * ms), p = routePointAt(r, a);
      onPosition({ timestamp: Date.now(), coords: { latitude: p.lat, longitude: p.lng, speed: ms, heading: 90, accuracy: 5 } }); };
    fix();
    state.nav.dest = { lat: LAT, lng: line[line.length - 1][0], name: 'x' }; state.nav.route = r; signs.setRoute(r); startNav();
    window.__fixT = setInterval(fix, 1000);
    window.__r = r;
  });
  await page.waitForTimeout(3000);
  const res = { swipes: [], tap: null, pinch: null, ret10: null, overview: null, browse: null };
  const fails = [];
  const s0 = await st();
  if (!s0.nav || !s0.follow) fails.push('navigācija nesākās / nesekoja: ' + JSON.stringify(s0));

  // 1) 20 vilcieni — katrs ar 1. mēģinājumu
  const dirs = [[0, 180], [0, -180], [160, 0], [-160, 0], [120, 120]];
  for (let i = 0; i < 20; i++) {
    await page.evaluate(() => (typeof czRecenter === 'function' ? czRecenter(0) : (state.follow = true)));
    await page.waitForTimeout(700 + (i % 5) * 37);   // dažādos brīžos attiecībā pret GPS punktu un kadru
    const [dx, dy] = dirs[i % dirs.length];
    await swipe(W / 2 - dx / 2, 470 - dy / 2, dx, dy);
    await page.waitForTimeout(350);
    const s = await st();
    res.swipes.push(s);
    if (SHOTS && i === 0) await page.screenshot({ path: SHOTS + '/swipe.png' });
    if (s.follow || !(s.off > 60)) fails.push(`vilciens ${i + 1}: karte nepakustējās (follow=${s.follow}, nobīde ${s.off} px)`);
  }
  // 2) pieskāriens bez kustības — sekošana paliek
  await page.evaluate(() => (typeof czRecenter === 'function' ? czRecenter(0) : (state.follow = true)));
  await page.waitForTimeout(1200);
  await touch('touchStart', [[W / 2, 600]]); await page.waitForTimeout(90); await touch('touchEnd', []);
  await page.waitForTimeout(500);
  res.tap = await st();
  if (!res.tap.follow) fails.push('pieskāriens bez kustības izslēdza sekošanu');
  // 2b) pirksts uz marķiera (HTML kartes konteinerā), kas pieskāriena laikā izdzēsts — kamera nedrīkst sastingt
  await page.evaluate(() => { const d = document.createElement('div'); d.id = 'tmpm'; d.style.cssText = 'position:absolute;left:150px;top:520px;width:100px;height:100px;z-index:5'; map.getCanvasContainer().appendChild(d); });
  await touch('touchStart', [[200, 570]]); await page.waitForTimeout(50);
  await page.evaluate(() => document.getElementById('tmpm').remove());
  await touch('touchEnd', []);
  await page.waitForTimeout(1500);
  res.stuckA = await page.evaluate(() => ({ busy: czGestureBusy(), follow: state.follow }));
  const offA = (await st()).off;
  if (res.stuckA.busy || !res.stuckA.follow || !(offA < 40)) fails.push('pirksts uz izdzēsta marķiera — kamera sastinga: ' + JSON.stringify(res.stuckA) + ' nobīde ' + offA);
  // 2c) pirmais pirksts uz kartes, otrs uz apakšējās joslas; kartes pirkstu paceļ pirmo
  const barPt = await page.evaluate(() => { const r = document.getElementById('bottombar').getBoundingClientRect(); return [Math.round(r.left + 20), Math.round(r.top + r.height / 2)]; });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 200, y: 400, id: 1 }] }); await page.waitForTimeout(30);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 200, y: 400, id: 1 }, { x: barPt[0], y: barPt[1], id: 2 }] }); await page.waitForTimeout(50);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [{ x: barPt[0], y: barPt[1], id: 2 }] }); await page.waitForTimeout(50);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForTimeout(1500);
  res.stuckB = await page.evaluate(() => ({ busy: czGestureBusy(), follow: state.follow }));
  if (res.stuckB.busy) fails.push('otrs pirksts uz apakšējās joslas — kamera sastinga');
  await page.evaluate(() => (typeof czRecenter === 'function' ? czRecenter(0) : (state.follow = true)));
  await page.waitForTimeout(800);
  // 3) divu pirkstu tālummaiņa
  await page.waitForTimeout(800);
  const z0 = (await st()).zoom;
  await touch('touchStart', [[W / 2 - 40, 450], [W / 2 + 40, 520]]);
  for (let i = 1; i <= 12; i++) { await page.waitForTimeout(16); await touch('touchMove', [[W / 2 - 40 - i * 7, 450 - i * 7], [W / 2 + 40 + i * 7, 520 + i * 7]]); }
  await touch('touchEnd', []);
  await page.waitForTimeout(400);
  res.pinch = Object.assign(await st(), { z0 });
  if (res.pinch.follow || !(res.pinch.zoom > z0 + 0.2)) fails.push('divu pirkstu tālummaiņa: ' + JSON.stringify(res.pinch));
  // 4) atgriešanās: 10 s pēc pēdējā pieskāriena; „Pārskats” — 20 s
  await page.evaluate(() => (typeof czRecenter === 'function' ? czRecenter(0) : (state.follow = true)));
  await page.waitForTimeout(1000);
  await page.evaluate(() => { const c = map.getCenter(); window.__pp = new maplibregl.Popup({ closeButton: false }).setLngLat([c.lng - 0.2, c.lat]).setText('zīme').addTo(map); });   // logs aiz ekrāna
  await swipe(W / 2, 400, 0, 200);
  const tSw = Date.now();
  await page.waitForTimeout(500);
  const sMoved = await st();
  if (!sMoved.rc || !sMoved.ov) fails.push('pēc vilciena nav „Centrēt” un „Pārskats”: ' + JSON.stringify(sMoved));
  await page.waitForTimeout(8500 - (Date.now() - tSw));
  const at85 = await st();
  await page.waitForTimeout(12000 - (Date.now() - tSw));
  const at12 = await st();
  if (SHOTS) { await page.waitForTimeout(800); await page.screenshot({ path: SHOTS + '/back.png' }); }
  res.ret10 = { at85: at85.follow, at12: at12.follow, off12: at12.off };
  if (at85.follow) fails.push('atgriezās par agru (< 8,5 s)');
  if (!at12.follow) fails.push('neatgriezās 12 s laikā');
  await page.waitForTimeout(1500);
  if (!((await st()).off < 40)) fails.push('pēc atgriešanās kamera nav pie bultiņas');
  await page.evaluate(() => window.__pp && window.__pp.remove());
  await swipe(W / 2, 400, 0, 200);
  await page.waitForTimeout(400);
  // „Pārskats” bez lēciena: atkāpe (augšā ~0,42 ekrāna) animējas kopā ar kameru — pirmajā kustības kadrā tā vēl nav nomesta uz 0
  await page.evaluate(() => { window.__pad0 = map.getPadding().top; window.__pads = []; window.__ph = () => __pads.push(map.getPadding().top); map.on('move', __ph); });
  if (await page.$('#overviewBtn')) await page.tap('#overviewBtn'); else fails.push('nav pogas „Pārskats”');
  await page.waitForTimeout(1000);
  const padOv = await page.evaluate(() => { map.off('move', __ph); return { pad0: Math.round(__pad0), first: Math.round(__pads[0] ?? -1), frames: __pads.length }; });
  res.overviewPad = padOv;
  // Vecais kods atkāpi nometa uz 0 PIRMS animācijas (lēciens). Lēnā CI pirmais kadrs var būt vēlu (lineāra 800 ms animācija jau
  // pusceļā) — tāpēc nevis „≥ 60 %”, bet „nav nomesta uz 0” (CI 25.12: 361 → 207 bija normāla animācija, ne lēciens)
  const jumpOv = padOv.pad0 > 100 && !(padOv.first > 20) ? padOv.pad0 - padOv.first : 0;
  if (jumpOv) fails.push('„Pārskats” — atkāpe vienā kadrā ' + padOv.pad0 + ' → ' + padOv.first + ' px (karte lec)');
  const tOv = Date.now();
  if (SHOTS) { await page.waitForTimeout(1500); await page.screenshot({ path: SHOTS + '/overview.png' }); }
  await page.waitForTimeout(12000);
  const ov12 = await st();
  await page.waitForTimeout(22000 - (Date.now() - tOv));
  const ov22 = await st();
  res.overview = { at12: ov12.follow, at22: ov22.follow, zoom12: ov12.zoom };
  if (ov12.follow) fails.push('„Pārskats” atgriezās pirms 20 s');
  if (!ov22.follow) fails.push('„Pārskats” neatgriezās 22 s laikā');
  // 5) pārlūkošana (bez navigācijas) — pati neatgriežas
  await page.evaluate(() => { clearInterval(window.__fixT); endNav(); });
  await page.waitForTimeout(1500);
  await page.evaluate(() => (typeof czRecenter === 'function' ? czRecenter(0) : (state.follow = true)));
  await page.waitForTimeout(800);
  await swipe(W / 2, 400, 0, 200);
  await page.waitForTimeout(12000);
  res.browse = await st();
  if (res.browse.follow) fails.push('pārlūkošanā karte atgriezās pati');
  // 6) stāvot: sākt navigāciju, beigt, sākt vēlreiz — kamera atkal 3D (nevis plakana, ziemeļi augšā)
  await page.evaluate(() => { const m = meMarker.getLngLat(); onPosition({ timestamp: Date.now(), coords: { latitude: m.lat, longitude: m.lng, speed: 0, heading: 90, accuracy: 5 } });
    window.__fixT = setInterval(() => onPosition({ timestamp: Date.now(), coords: { latitude: m.lat, longitude: m.lng, speed: 0, heading: 90, accuracy: 5 } }), 1000);
    state.nav.route = __r; state.nav.dest = { lat: m.lat, lng: __r.coords[__r.coords.length - 1][0], name: 'x' }; signs.setRoute(__r); startNav(); });
  await page.waitForTimeout(2500);
  await page.evaluate(() => endNav());
  await page.waitForTimeout(1500);
  await page.evaluate(() => { state.nav.route = __r; signs.setRoute(__r); startNav(); });
  await page.waitForTimeout(3000);
  res.restart = await page.evaluate(() => ({ pitch: Math.round(map.getPitch()), bearing: Math.round(map.getBearing()), follow: state.follow }));
  if (!(res.restart.pitch > 30)) fails.push('stāvot no jauna sākta navigācija — kamera plakana: ' + JSON.stringify(res.restart));
  await page.evaluate(() => clearInterval(window.__fixT));
  await page.screenshot({ path: OUT + '.png' });
  await browser.close();
  res.pageErrors = errs;
  if (errs.length) fails.push('lapas kļūdas: ' + errs.join(' | '));
  res.fails = fails;
  fs.writeFileSync(OUT + '.json', JSON.stringify(res, null, 1));
  const ok = res.swipes.filter(s => !s.follow && s.off > 60).length;
  console.log(`Vilcieni: ${ok}/20 kustina karti ar 1. mēģinājumu; pieskāriens: sekošana ${res.tap.follow ? 'paliek' : 'IZSLĒDZĀS'}; tālummaiņa ${res.pinch.z0}→${res.pinch.zoom}; atgriešanās 8,5 s: ${res.ret10.at85 ? 'jā' : 'nē'}, 12 s: ${res.ret10.at12 ? 'jā' : 'nē'}; pārskats 12 s: ${res.overview.at12 ? 'jā' : 'nē'}, 22 s: ${res.overview.at22 ? 'jā' : 'nē'}; pārlūkošanā pati: ${res.browse.follow ? 'JĀ' : 'nē'}`);
  if (fails.length) { console.log('NEIZDEVĀS:\n  ' + fails.join('\n  ')); process.exit(1); }
  console.log('Žestu tests: viss kārtībā');
})().catch(e => { console.error(e); process.exit(1); });
