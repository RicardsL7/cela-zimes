// 10.12.2026 (audits V5): braucot nevar rakstīt meklēšanā un atvērt iestatījumus / „Braukt kopā” (Playwright, Chromium).
//   1) Stāvot — meklēšanā var rakstīt, iestatījumi atveras.
//   2) Brauc 50 km/h — iestatījumi aizveras; pieskāriens meklēšanai → fokusa nav, kartīte „Braucot rakstīt … nevar”;
//      iestatījumu poga → neatveras, kartīte.
//   3) „Esmu pasažieris” → var rakstīt un atvērt iestatījumus.
//   4) Apstājas (< 5 km/h ≥ 3 s) → kartīte pazūd; nākamajā braucienā atkal slēgts.
// Lietošana: node tests/drive-lock-smoke.js <repo mape> [izvades prefikss]
const { chromium } = require('playwright');
const { guardedLaunch } = require('./prod-guard.js');   // 17.12: produkcijas datubāze bloķēta
const fs = require('fs'), path = require('path');
const ROOT = path.resolve(process.argv[2] || '.'), OUT = process.argv[3] || '/tmp/drive-lock-smoke';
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
    return route.fulfill({ status: 503, body: '', headers: cors });
  });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', e => errs.push(String(e && e.message || e).slice(0, 200)));
  await page.goto('https://app.test/index.html');
  await page.waitForFunction(() => typeof map !== 'undefined' && map && map.isStyleLoaded && map.isStyleLoaded() && typeof czDriveLockBlock === 'function',
    null, { timeout: 30000 });
  const speed = kmh => page.evaluate(k => { onFix(56.95, 24.1 + Math.random() * 1e-4, k, 90, 900, 8); }, kmh);
  const look = () => page.evaluate(() => ({
    focus: document.activeElement && document.activeElement.id,
    card: !!document.getElementById('driveLockCard') && !document.getElementById('driveLockCard').hidden,
    settings: !document.getElementById('settings').hidden,
  }));
  const openSettings = async () => { await page.click('#menuBtn'); await page.waitForSelector('#menuDrawer:not([hidden])'); await page.click('#settingsBtn'); await page.waitForTimeout(400); };
  const res = {};
  // 1) stāvot
  await speed(0);
  await page.click('#searchInput'); await page.keyboard.type('Rīga');
  res.stopped = Object.assign(await look(), { typed: await page.inputValue('#searchInput') });
  await page.fill('#searchInput', ''); await page.evaluate(() => document.activeElement.blur());
  await openSettings();
  res.stoppedSettings = (await look()).settings;
  // 2) brauc
  // 16.12.2026: gaida, līdz aizveras (≤ 3 s), nevis fiksētas 1,5 s — lēnā CI taimeris kavējās (nestabils tests)
  await speed(50);
  res.drivingSettingsClosed = await page.waitForFunction(() => document.getElementById('settings').hidden, null, { timeout: 3000 }).then(() => true, () => false);
  await page.click('#searchInput'); await page.keyboard.type('Liepāja'); await page.waitForTimeout(200);
  res.drivingSearch = Object.assign(await look(), { typed: await page.inputValue('#searchInput') });
  await page.screenshot({ path: OUT + '-card.png' });
  await page.click('#driveLockOk'); await page.waitForTimeout(200);
  await openSettings();
  res.drivingSettings = await look();
  // 3) pasažieris
  await page.click('#driveLockPassenger'); await page.waitForTimeout(200);
  await page.click('#searchInput'); await page.keyboard.type('Cēsis');
  res.passenger = Object.assign(await look(), { typed: await page.inputValue('#searchInput') });
  await page.evaluate(() => document.activeElement.blur());
  await openSettings();
  res.passengerSettings = (await look()).settings;
  await page.evaluate(() => toggleSettings(false));
  // 4) apstājas, tad atkal brauc
  for (let i = 0; i < 5; i++) { await speed(0); await page.waitForTimeout(1000); }
  res.afterStop = await page.evaluate(() => ({ moving: driveLock.moving, passenger: driveLock.passenger }));
  await speed(40); await page.waitForFunction(() => driveLock.moving, null, { timeout: 3000 }).catch(() => {});
  const before = await page.inputValue('#searchInput');          // pasažiera ievadītais paliek, jaunu teksta nav
  await page.click('#searchInput'); await page.keyboard.type('Ogre'); await page.waitForTimeout(200);
  res.nextDrive = Object.assign(await look(), { before, typed: await page.inputValue('#searchInput') });
  res.errors = errs;
  fs.writeFileSync(OUT + '.json', JSON.stringify(res, null, 2));
  await browser.close();
  const ok = res.stopped.typed === 'Rīga' && !res.stopped.card && res.stoppedSettings
    && res.drivingSettingsClosed && res.drivingSearch.focus !== 'searchInput' && res.drivingSearch.card && res.drivingSearch.typed === ''
    && !res.drivingSettings.settings && res.drivingSettings.card
    && res.passenger.typed.includes('Cēsis') && res.passengerSettings
    && !res.afterStop.moving && !res.afterStop.passenger
    && res.nextDrive.typed === res.nextDrive.before && res.nextDrive.card && !errs.length;
  console.log(ok ? 'Braucot slēgts (V5): viss kārtībā' : 'Braucot slēgts (V5): KĻŪDA\n' + JSON.stringify(res, null, 2));
  process.exit(ok ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
