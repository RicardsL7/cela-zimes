// Vizuālā pārveide, 6. posms (26.12.2026): kustība un dizaina sistēma — pārlūkā (Playwright, Chromium).
// Navigācija sākas, parādās brīdinājuma josla: sānu pogas un spidometrs maina vietu ar motion.js (translate, 380 ms, --m-ease),
// nevis ar top / bottom pārejām (izkārtojums katrā kadrā). Nav ilgu uzdevumu; „samazināt kustību” — nekas neslīd.
// Lietošana: node tests/motion-smoke.js <repo mape> <izvades prefikss>
const { chromium } = require('playwright');
const { guardedLaunch } = require('./prod-guard.js');   // produkcijas datubāze bloķēta
const fs = require('fs'), path = require('path');
const ROOT = process.argv[2] || '.', OUT = process.argv[3] || '/tmp/motion-smoke';
const STYLE = { version: 8, sources: {}, layers: [{ id: 'background', type: 'background', paint: { 'background-color': '#1b2638' } }] };
const mime = f => /\.m?js$/.test(f) ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : f.endsWith('.html') ? 'text/html' : f.endsWith('.json') ? 'application/json' : f.endsWith('.svg') ? 'image/svg+xml' : f.endsWith('.png') ? 'image/png' : 'application/octet-stream';

async function run(browser, W, H, mode, lang, reduced) {
  const ctx = await browser.newContext({ reducedMotion: reduced ? 'reduce' : 'no-preference', timezoneId: 'Europe/Riga', serviceWorkers: 'block', viewport: { width: W, height: H }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: { lv: 'lv-LV', en: 'en-US', ru: 'ru-RU' }[lang] });
  const authSrc = fs.readFileSync(path.join(ROOT, 'auth.js'), 'utf8');
  const v = { terms: (authSrc.match(/CZ_TERMS_VERSION = '([^']+)'/) || [])[1], privacy: (authSrc.match(/CZ_PRIVACY_VERSION = '([^']+)'/) || [])[1], lang };
  await ctx.addInitScript(v => {
    try { localStorage.setItem('cz.consent', JSON.stringify({ terms: v.terms, privacy: v.privacy, at: 'x' })); localStorage.setItem('cz.lang', v.lang); localStorage.setItem('cz.traffic.share', 'no'); } catch (e) {}
    const g = { watchPosition: () => 1, clearWatch: () => {}, getCurrentPosition: () => {} };
    try { Object.defineProperty(navigator, 'geolocation', { value: g, configurable: true }); } catch (e) {}
  }, v);
  await ctx.route('**/*', route => {
    const u = new URL(route.request().url());
    if (u.hostname === 'app.test') { const f = path.join(path.resolve(ROOT), decodeURIComponent(u.pathname));
      if (f.startsWith(path.resolve(ROOT)) && fs.existsSync(f) && fs.statSync(f).isFile()) return route.fulfill({ status: 200, body: fs.readFileSync(f), headers: { 'content-type': mime(f) } });
      return route.fulfill({ status: 404, body: 'nf' }); }
    if (u.hostname === 'tiles.openfreemap.org' && u.pathname.startsWith('/styles/')) return route.fulfill({ status: 200, body: JSON.stringify(STYLE), headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*' } });
    return route.fulfill({ status: 503, body: '', headers: { 'access-control-allow-origin': '*' } });
  });
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', e => errs.push(String(e.message).slice(0, 200)));
  await page.goto('https://app.test/index.html');
  await page.waitForFunction(() => typeof map !== 'undefined' && map && map.isStyleLoaded && map.isStyleLoaded() && typeof onPosition === 'function' && typeof czMotionFlip === 'function', null, { timeout: 30000 });
  await page.waitForTimeout(1200);
  const r = await page.evaluate(async () => {
    const T = ms => new Promise(r => setTimeout(r, ms));
    const LAT = 56.95, LNG = 24.10, KX = 111320 * Math.cos(LAT * Math.PI / 180), E = 3000, line = [];
    for (let d = 0; d <= E; d += 100) line.push([LNG + d / KX, LAT]);
    const rt = parseOsrmRoute({ distance: E, duration: E / 14, legs: [{ steps: [
      { geometry: { coordinates: line }, maneuver: { type: 'depart', location: line[0], bearing_after: 90 }, distance: E, duration: E / 14, name: 'Jūrmalas gatve' },
      { geometry: { coordinates: [line[line.length - 1], line[line.length - 1]] }, maneuver: { type: 'arrive', location: line[line.length - 1] }, distance: 0, duration: 0, name: '' } ] }] });
    const ms = 50 / 3.6; let a = 0;
    const fix = () => { const p = routePointAt(rt, a); onPosition({ timestamp: Date.now(), coords: { latitude: p.lat, longitude: p.lng, speed: ms, heading: 90, accuracy: 5 } }); };
    fix(); await T(400);
    // Izkārtojuma pārejas (top / bottom / left …) — nedrīkst būt nevienas; kustība — tikai motion.js translate / transform / opacity
    const layoutTr = [];
    const watch = () => { for (const an of document.getAnimations()) { const p = an.transitionProperty; if (p && an.effect.getTiming().duration > 0 && /^(top|bottom|left|right|width|height|max-height|min-height|margin|padding)/.test(p)) layoutTr.push(p + ' @' + (an.effect && an.effect.target && (an.effect.target.id || an.effect.target.className))); } };
    // Ilgie uzdevumi tikai pašas kustības laikā (> 50 ms): karte mierā, maina tikai html klasi (navigācijas sākums/beigas — vietas maiņa).
    // Navigācijas sākums pats (maršruts, zīmes, karte) CI ilgst > 1 s — tas nav kustības darbs, tāpēc mēra atsevišķi.
    const longs = []; let po = null;
    try { po = new PerformanceObserver(l => { for (const e of l.getEntries()) longs.push(Math.round(e.duration)); }); po.observe({ type: 'longtask', buffered: false }); } catch (e) {}
    await T(300); longs.length = 0;
    document.documentElement.classList.add('navigating'); await T(700);
    document.documentElement.classList.remove('navigating'); await T(700);
    if (po) po.disconnect();
    const longsMotion = longs.slice();
    const fab = document.querySelector('.fab-stack'), spd = document.getElementById('limitBadge');
    const flipOf = el => el.getAnimations().filter(an => !an.transitionProperty && !an.animationName).map(an => { const k = an.effect.getKeyframes(); return { from: k[0] && k[0].translate, to: k[k.length - 1] && k[k.length - 1].translate, dur: an.effect.getTiming().duration }; });
    const y0 = fab.getBoundingClientRect().top;
    // Navigācija sākas → sānu pogas un spidometrs maina vietu
    state.nav.dest = { lat: LAT, lng: line[line.length - 1][0], name: 'x' }; state.nav.route = rt; signs.setRoute(rt); startNav();
    await new Promise(r => requestAnimationFrame(() => r()));
    watch();
    const f1 = flipOf(fab), s1 = flipOf(spd), yMid = fab.getBoundingClientRect().top;
    for (let i = 0; i < 4; i++) { a += ms * 0.5; fix(); await T(250); watch(); }
    await T(600);
    const y1 = fab.getBoundingClientRect().top;
    // Brīdinājums parādās → spidometrs paceļas virs joslas (arī ar translate)
    addSign(LAT, LNG + 300 / KX, { cat: 'camera', kind: 'camera', title: 'Ātruma kamera', camLimit: 50 });
    let s2 = [];
    for (let i = 0; i < 8 && !s2.length; i++) { a += ms * 0.3; fix(); await new Promise(r => requestAnimationFrame(() => r())); s2 = flipOf(spd); watch(); await T(150); }
    await T(800); watch();
    const nsOn = document.documentElement.classList.contains('ns-on');
    // Pēc kustības — nekas nav pabīdīts (translate atpakaļ 0)
    const rest = [fab, spd].map(el => el.getAnimations().filter(an => !an.transitionProperty && !an.animationName && an.playState === 'running').length);
    return { y0, yMid, y1, f1, s1, s2, nsOn, rest, layoutTr: [...new Set(layoutTr)], longs: longsMotion };
  });
  await page.screenshot({ path: `${OUT}-${W}x${H}-${reduced ? 'reduced' : 'motion'}.png` });
  r.errs = errs;
  await ctx.close();
  return r;
}
(async () => {
  const browser = await guardedLaunch(chromium, { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const fails = [], all = {};
  for (const [W, H, reduced] of [[390, 844, false], [360, 640, false], [844, 390, false], [390, 844, true]]) {
    const r = await run(browser, W, H, 'nav', 'lv', reduced), tag = `${W}×${H} ${reduced ? 'samazināta kustība' : 'kustība'}`;
    all[tag] = r;
    if (r.layoutTr.length) fails.push(`${tag}: izkārtojuma pārejas ${r.layoutTr.join(', ')}`);
    const land = W > H;   // ainavā sānu pogas paliek vietā, spidometrs pārbīdās blakus joslai
    if (!land && Math.abs(r.y1 - r.y0) < 10) fails.push(`${tag}: sānu pogas navigācijā nemainīja vietu (${r.y0} → ${r.y1})`);
    if (!reduced) {
      const f = r.f1[0];
      if (land) { /* sānu pogas nekustas */ } else if (!f || f.dur !== 380 || !f.from || f.to !== 'none') fails.push(`${tag}: sānu pogas — nav translate kustības 380 ms ${JSON.stringify(r.f1)}`);
      else if (Math.abs(r.yMid - r.y0) > Math.abs(r.y1 - r.y0) * 0.5) fails.push(`${tag}: sānu pogas aizlēca (pirmajā kadrā ${r.y0} → ${r.yMid} → ${r.y1})`);
      if (!r.s1.length && !r.s2.length) fails.push(`${tag}: spidometrs — nav translate kustības`);
      if (!r.nsOn && !land) fails.push(`${tag}: brīdinājuma josla neparādījās`);   // ainavā josla augšā (ns-on netiek likts)
    } else if (r.f1.length || r.s1.length || r.s2.length) fails.push(`${tag}: samazinātā kustībā nekas nedrīkst slīdēt ${JSON.stringify([r.f1, r.s1, r.s2])}`);
    if (r.rest.some(n => n)) fails.push(`${tag}: kustība nebeidzās`);
    const big = r.longs.filter(d => d > 50);
    if (big.length) fails.push(`${tag}: ilgi uzdevumi ${big.join(', ')} ms`);
    if (r.errs.length) fails.push(`${tag}: lapas kļūdas ${r.errs.join(' | ')}`);
  }
  await browser.close();
  fs.writeFileSync(OUT + '.json', JSON.stringify(all, null, 1));
  if (fails.length) { console.log('NEIZDEVĀS:\n  ' + fails.join('\n  ')); process.exit(1); }
  console.log('Kustība: viss kārtībā (tikai translate / transform / opacity; 380 ms; samazinātā kustībā — bez slīdēšanas)');
})().catch(e => { console.error(e); process.exit(1); });
