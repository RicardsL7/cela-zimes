// Navigācija 02.12.2026: pozīcijas aizkaves mērījums (Playwright, Chromium).
// Sintētisks brauciens pa maršrutu (1200 m taisni, pa kreisi, 400 m) ar 50 un 90 km/h. GPS punkti — reizi sekundē,
// pienāk ar 0,5–1,5 s novēlošanos (pos.timestamp = mērījuma brīdis) un ±3 m troksni, caur īsto onPosition().
// Ik 50 ms salīdzina bultas vietu kartē ar patieso auto vietu un kartītes attālumu līdz pagriezienam ar patieso.
// Lietošana: node tests/nav-lag.js <repo mape> <izvades prefikss> [--max-mean-m=N]
// Rezultāts: <prefikss>.json; ar --max-mean-m — kļūda (exit 1), ja vidējā bultas nobīde kādā ātrumā > N m.
const { chromium } = require('playwright');
const { guardedLaunch } = require('./prod-guard.js');   // 17.12: produkcijas datubāze bloķēta
const fs = require('fs'), path = require('path');
const ARGS = process.argv.slice(2).filter(a => !a.startsWith('--'));
const ROOT = ARGS[0], OUT = ARGS[1] || '/tmp/nav-lag';
const MAXM = Number((process.argv.find(a => a.startsWith('--max-mean-m=')) || '').split('=')[1]) || null;
const STYLE = { version: 8, sources: {}, layers: [{ id: 'background', type: 'background', paint: { 'background-color': '#dde' } }] };
const mime = f => f.endsWith('.js') || f.endsWith('.mjs') ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : f.endsWith('.html') ? 'text/html' : f.endsWith('.json') ? 'application/json' : f.endsWith('.svg') ? 'image/svg+xml' : f.endsWith('.png') ? 'image/png' : 'application/octet-stream';

async function drive(browser, kmh) {
  const ctx = await browser.newContext({ timezoneId: 'Europe/Riga', serviceWorkers: 'block', viewport: { width: 420, height: 860 } });
  const authSrc = fs.readFileSync(path.join(ROOT, 'auth.js'), 'utf8');
  const v = { terms: (authSrc.match(/CZ_TERMS_VERSION = '([^']+)'/) || [])[1], privacy: (authSrc.match(/CZ_PRIVACY_VERSION = '([^']+)'/) || [])[1] };
  await ctx.addInitScript(v => {
    try { localStorage.setItem('cz.consent', JSON.stringify({ terms: v.terms, privacy: v.privacy, at: 'x' })); localStorage.setItem('cz.lang', 'lv'); localStorage.setItem('cz.traffic.share', 'no'); } catch (e) {}
    // Īsto GPS izslēdz — punktus dod tests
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
  const diag = [];
  page.on('console', m => { if (m.type() === 'error' && !/status of 503/.test(m.text())) diag.push('console: ' + m.text().slice(0, 200)); });
  try {
    await page.waitForFunction(() => typeof map !== 'undefined' && map && map.isStyleLoaded && map.isStyleLoaded() && typeof onPosition === 'function', null, { timeout: 30000 });
  } catch (e) {
    const d = await page.evaluate(() => [typeof map, typeof map !== 'undefined' && !!map && map.isStyleLoaded && map.isStyleLoaded(), typeof onPosition, document.readyState].join('/')).catch(x => x.message);
    throw new Error('karte negatavojas: ' + d + ' ' + errs.concat(diag).join(' | '));
  }
  await page.waitForTimeout(1500);
  const out = await page.evaluate(async kmh => {
    const T = ms => new Promise(r => setTimeout(r, ms));
    const LAT = 56.95, LNG = 24.10, KX = 111320 * Math.cos(LAT * Math.PI / 180), KY = 111320;
    const E = 1200, N = 1100, tLng = LNG + E / KX, line1 = [];
    for (let d = 0; d <= E; d += 100) line1.push([LNG + d / KX, LAT]);
    const line2 = [[tLng, LAT], [tLng, LAT + 200 / KY], [tLng, LAT + N / KY]];
    const r = parseOsrmRoute({ distance: E + N, duration: (E + N) / (kmh / 3.6), legs: [{ steps: [
      { geometry: { coordinates: line1 }, maneuver: { type: 'depart', location: line1[0], bearing_after: 90 }, distance: E, duration: 60, name: 'Jūrmalas gatve' },
      { geometry: { coordinates: line2 }, maneuver: { type: 'turn', modifier: 'left', location: [tLng, LAT], bearing_before: 90, bearing_after: 0 }, distance: N, duration: 30, name: 'Anniņmuižas bulvāris' },
      { geometry: { coordinates: [line2[2], line2[2]] }, maneuver: { type: 'arrive', location: line2[2] }, distance: 0, duration: 0, name: '' } ] }] });
    const ms = kmh / 3.6;
    const truth = along => { const p = routePointAt(r, along); return { lat: p.lat, lng: p.lng, bearing: p.bearing }; };
    const fix = (along, tMeas, noise) => {
      const p = truth(along), g = () => (Math.random() + Math.random() + Math.random() - 1.5) * 2 * noise;
      onPosition({ timestamp: tMeas, coords: { latitude: p.lat + g() / KY, longitude: p.lng + g() / KX, speed: ms, heading: p.bearing, accuracy: 5 } });
    };
    // Starts: pirmais punkts (stāvot), maršruts, navigācija
    onPosition({ timestamp: Date.now(), coords: { latitude: LAT, longitude: LNG, speed: 0, heading: 90, accuracy: 5 } });
    await T(300);
    // 05.12.2026: radars uz maršruta 600 m no sākuma (brīdinājuma logam)
    const CAM = 600;
    addSign(LAT, LNG + CAM / KX, { cat: 'camera', kind: 'camera', title: 'Ātruma kamera', camLimit: 50 });
    state.nav.dest = { lat: line2[2][1], lng: line2[2][0], name: 'x' }; state.nav.route = r; signs.setRoute(r); startNav();
    const banVis = () => { const b = document.getElementById('navBanner'); return !!b && !b.hidden && !b.classList.contains('nav-gone'); };
    const cardVis = () => { const c = document.getElementById('nextSign'); return !!c && !c.hidden && !c.classList.contains('ns-gone'); };
    const flashSeen = (await T(300), banVis());
    await T(1200);
    const t0 = Date.now(), aTrue = () => (Date.now() - t0) / 1000 * ms;
    const endAt = E + 250, errs = [], cards = [], ban = [], cam = [];
    let nextFix = t0, seed = 1;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const parseCard = () => {
      const t = (document.getElementById('navDist') || {}).textContent || '';
      const m = t.match(/([\d.,]+)\s*(km|m)\b/); if (!m) return t.trim() || null;
      return parseFloat(m[1].replace(',', '.')) * (m[2] === 'km' ? 1000 : 1);
    };
    while (aTrue() < endAt) {
      const now = Date.now();
      if (now >= nextFix) {
        const delay = 500 + rnd() * 1000, tMeas = now - delay;
        fix(Math.max(0, (tMeas - t0) / 1000 * ms), tMeas, 3);
        nextFix += 1000;
      }
      const a = aTrue();
      if (a > 6 * ms && typeof meMarker !== 'undefined' && meMarker) {   // pēc 6 s (iesildīšanās)
        const p = meMarker.getLngLat(), q = truth(a);
        const dx = (p.lng - q.lng) * KX, dy = (p.lat - q.lat) * KY;
        errs.push(Math.hypot(dx, dy));
      }
      const toTurn = E - a;
      const bs = navG.ban.step;   // kuru manevru kartīte rāda (pēc pagrieziena var jau rādīt nākamo — ierašanos)
      ban.push({ t: (Date.now() - t0) / 1000, toTurn: Math.round(toTurn), vis: banVis(), turn: !!bs && Math.abs(r.cum[bs._start] - E) < 5 });
      cam.push({ toCam: Math.round(CAM - a), vis: cardVis(), text: (document.getElementById('nextSignDist') || {}).textContent || '' });
      if (toTurn > 15 && toTurn < 260) cards.push({ truth: Math.round(toTurn), card: parseCard(), phase: (state.nav && state.nav.phase) || null });
      await T(50);
    }
    errs.sort((x, y) => x - y);
    const q = k => errs.length ? +errs[Math.min(errs.length - 1, Math.floor(k * errs.length))].toFixed(1) : null;
    const num = cards.filter(c => typeof c.card === 'number');
    const cardErr = num.map(c => Math.abs(c.card - c.truth)).sort((x, y) => x - y);
    const at = d => cards.reduce((b, c) => (Math.abs(c.truth - d) < Math.abs(b.truth - d) ? c : b), cards[0] || { truth: 1e9 });
    // Manevra kartīte (25.12.2026): sagatavošanās ~35 s pirms (60…2500 m), paliek līdz pagriezienam, ~15 m pēc — atpakaļ tabletē;
    // brīdinājuma logs: ~20 s pirms radara
    const showM = Math.min(2500, Math.max(60, ms * 35)), showA = Math.min(900, Math.max(250, ms * 20)), bad = [];
    if (!flashSeen) bad.push('sākumā virziens nav redzams');
    if (ban.some(b => b.t > 7 && b.toTurn > showM + 2 * ms + 20 && b.vis)) bad.push('pagrieziena logs redzams par agru (> ' + Math.round(showM) + ' m)');
    if (ban.some(b => b.toTurn < showM - 2 * ms - 20 && b.toTurn > 0 && !b.vis)) bad.push('pagrieziena logs nav redzams pirms pagrieziena');
    if (ban.some(b => b.toTurn < -(25 + 3 * ms) && b.vis && b.turn)) bad.push('pagrieziena logs nepazūd pēc pagrieziena');
    if (cam.some(c => c.toCam > showA + 2 * ms + 20 && c.vis)) bad.push('radara logs par agru');
    if (cam.some(c => c.toCam < showA - 2 * ms - 20 && c.toCam > 0 && !c.vis)) bad.push('radara logs nav redzams pirms radara');
    if (cam.some(c => c.toCam < -(30 + 3 * ms) && c.vis)) bad.push('radara logs nepazūd aiz radara');
    return {
      kmh, samples: errs.length, bad, showM: Math.round(showM), showA: Math.round(showA),
      arrowErrM: { mean: +(errs.reduce((s, x) => s + x, 0) / Math.max(1, errs.length)).toFixed(1), p50: q(0.5), p90: q(0.9), max: q(1) },
      cardErrM: { mean: cardErr.length ? +(cardErr.reduce((s, x) => s + x, 0) / cardErr.length).toFixed(1) : null, max: cardErr.length ? cardErr[cardErr.length - 1] : null },
      cardAt: [200, 100, 50, 20].map(d => { const c = at(d); return { truth: c.truth, card: c.card, phase: c.phase }; }),
    };
  }, kmh);
  out.pageErrors = errs;
  await ctx.close();
  return out;
}

(async () => {
  const browser = await guardedLaunch(chromium, { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const res = [];
  for (const kmh of [50, 90]) res.push(await drive(browser, kmh));
  await browser.close();
  fs.writeFileSync(OUT + '.json', JSON.stringify(res, null, 1));
  for (const r of res) console.log(`${r.kmh} km/h: bulta vid. ${r.arrowErrM.mean} m, p90 ${r.arrowErrM.p90} m, max ${r.arrowErrM.max} m; kartīte vid. ${r.cardErrM.mean} m, max ${r.cardErrM.max} m; ${JSON.stringify(r.cardAt)}; logs no ${r.showM} m, radars no ${r.showA} m${r.bad.length ? ' NEIZDEVĀS: ' + r.bad.join(' | ') : ''}${r.pageErrors.length ? ' KĻŪDAS: ' + r.pageErrors.join(' | ') : ''}`);
  const bad = res.some(r => r.pageErrors.length || r.bad.length) || (MAXM && res.some(r => !(r.arrowErrM.mean <= MAXM)));
  process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
