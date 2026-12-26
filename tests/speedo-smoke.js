// 26.12.2026: spidometrs kā Waze — pārlūkā (Playwright, Chromium). Stāvot bez navigācijas paslēpts; parādās, kad brauc ≥ 10 km/h
// (2 GPS punkti) vai sākas navigācija; 5–10 km/h nemirgo; pazūd pēc stāvēšanas (testā 1,5 s, lietotnē 30 s) arī bez jauniem GPS punktiem.
// Lietošana: node tests/speedo-smoke.js <repo mape> <izvades prefikss>
const { chromium } = require('playwright');
const { guardedLaunch } = require('./prod-guard.js');   // produkcijas datubāze bloķēta
const fs = require('fs'), path = require('path');
const ROOT = process.argv[2] || '.', OUT = process.argv[3] || '/tmp/speedo-smoke';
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
  await page.waitForFunction(() => typeof map !== 'undefined' && map && map.isStyleLoaded && map.isStyleLoaded() && typeof onPosition === 'function' && typeof czSpeedoAuto === 'function', null, { timeout: 30000 });
  await page.waitForTimeout(1200);
  const r = await page.evaluate(async () => {
    const T = ms => new Promise(r => setTimeout(r, ms));
    const B = document.getElementById('limitBadge'), root = document.documentElement;
    const vis = () => { const cs = getComputedStyle(B); return { kmh: state.me && state.me.speedKmh, off: root.classList.contains('speedo-off'), vis: cs.visibility, op: +(+cs.opacity).toFixed(2) }; };
    // Lēnā CI pāreja var vēl iet — gaida, līdz spidometra pāreja beigusies (izskats), lēmums — html.speedo-off
    const settle = async () => { for (let i = 0; i < 30 && B.getAnimations().some(a => a.playState === 'running'); i++) await T(100); };
    CZ_SPEEDO_AUTO.offMs = 1500;   // 30 s → 1,5 s testam (robežas — tests/run.js)
    let lng = 24.10;
    const fix = kmh => { lng += kmh / 3.6 / 60000; onPosition({ timestamp: Date.now(), coords: { latitude: 56.95, longitude: lng, speed: kmh / 3.6, heading: 90, accuracy: 5 } }); };
    const out = {};
    fix(0); await T(500); out.stopped = vis();
    fix(30); await T(300); out.oneFix = vis();
    fix(32); await T(1100); fix(33); await T(500); out.driving = vis(); await settle(); out.drivingLook = vis();
    for (let i = 0; i < 4; i++) { fix(7); await T(400); } out.slow = vis();          // 5–10 km/h — paliek
    fix(0); await T(700); out.stop07 = vis();                                          // vēl ne
    await T(1600); out.stop23 = vis();                                                  // bez jauniem GPS punktiem — pazūd (taimeris)
    root.classList.add('navigating'); await T(500); out.navStart = vis();             // navigācija — uzreiz, arī stāvot
    root.classList.remove('navigating'); await T(500); out.navEnd = vis();            // beigas stāvot — vēl redzams
    await T(1700); out.navEnd2 = vis(); await settle(); out.hiddenLook = vis();
    // Pārskats: GPS apstājas ar pēdējo ātrumu 30 km/h (daži Android stāvot nesūta punktus) — pēc 5 s + 1,5 s tomēr pazūd
    CZ_SPEEDO_AUTO.staleMs = 1000;
    fix(30); await T(1100); fix(31); await T(300); out.gpsStopA = vis();
    await T(3200); out.gpsStopB = vis();
    // Telefons bez ātruma (speed: null): pārvietojas > 50 m 10 s laikā — parādās; stāv — pazūd
    CZ_SPEEDO_AUTO.staleMs = 5000; CZ_SPEEDO_AUTO.moveMs = 3000; await T(1700);   // 10 s → 3 s testam
    const fixN = dm => { lng += dm / 61000; onPosition({ timestamp: Date.now(), coords: { latitude: 56.95, longitude: lng, speed: null, heading: null, accuracy: 40 } }); };   // 40 m: lietotnes ātruma aprēķins no punktiem (≤ 30 m) nestrādā — tikai rezerve
    out.noSpeed0 = vis();
    for (let k = 0; k < 6; k++) { fixN(45); await T(700); } out.noSpeedMove = vis();   // 45 m / 0,7 s, bez ātruma (lietotne nobīdi mazāku par precizitāti uzskata par klīšanu)
    for (let k = 0; k < 13; k++) { fixN(0); await T(500); } out.noSpeedStop = vis();
    // Testa režīms: viens klikšķis ar ātrumu — uzreiz
    await T(200); state.testMode = true; lng += 0.0005; onFix(56.95, lng, 55, 90, 300); await T(400); out.testOne = vis(); state.testMode = false;   // kā klikšķis kartē (app-gl.js)
    return out;
  });
  await page.screenshot({ path: `${OUT}-${W}x${H}.png` });
  r.errs = errs;
  await ctx.close();
  return r;
}
(async () => {
  const browser = await guardedLaunch(chromium, { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const fails = [], all = {};
  for (const [W, H, reduced] of [[390, 844, false], [844, 390, false], [390, 844, true]]) {
    const r = await run(browser, W, H, 'nav', 'lv', reduced), tag = `${W}×${H}${reduced ? ' samazināta kustība' : ''}`;
    all[tag] = r;
    // lēmums (klase) katrā solī; izskats (opacity / visibility) — pēc pārejas beigām
    const hidden = v => v.off, shown = v => !v.off && v.vis === 'visible', looksHidden = v => v.off && v.vis === 'hidden' && v.op === 0, looksShown = v => !v.off && v.vis === 'visible' && v.op === 1;
    const want = { stopped: hidden, oneFix: hidden, driving: shown, slow: shown, stop07: shown, stop23: hidden, navStart: shown, navEnd: shown, navEnd2: hidden, gpsStopA: shown, gpsStopB: hidden, noSpeed0: hidden, noSpeedMove: shown, noSpeedStop: hidden, testOne: shown, drivingLook: looksShown, hiddenLook: looksHidden };
    for (const [k, f] of Object.entries(want)) if (!f(r[k])) fails.push(`${tag} ${k}: ${JSON.stringify(r[k])}`);
    if (r.errs.length) fails.push(`${tag}: lapas kļūdas ${r.errs.join(' | ')}`);
  }
  await browser.close();
  fs.writeFileSync(OUT + '.json', JSON.stringify(all, null, 1));
  if (fails.length) { console.log('NEIZDEVĀS:\n  ' + fails.join('\n  ')); process.exit(1); }
  console.log('Spidometrs: viss kārtībā (stāvot paslēpts; braucot / navigācijā parādās; pazūd pēc stāvēšanas; bez mirgošanas)');
})().catch(e => { console.error(e); process.exit(1); });
