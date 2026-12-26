// A07: kartes dūmu tests (Playwright, Chromium). Atver index.html no šīs mapes (MapLibre — no vendor/, A10),
// vienkāršu pamatkartes stilu (ar ļaunprātīgu attribution — XSS pārbaudei), pārējais tīkls bloķēts. Pārbauda kartes
// izveidi, slāņus, kameru, markerus, popup, maršrutu, brīdinājumu ikonas, stila maiņu un ka attribution XSS neizpildās.
// A10: lapas drošības politika (CSP meta tags) ir spēkā — neviens CSP pārkāpums nedrīkst rasties; kartes worker no tās
// pašas adreses; admin/privacy/terms atveras bez pārkāpumiem; lapa svešā rāmī (iframe) netiek rādīta.
// B15: vēlā ielāde (lazy.js) — visi faili ielādējas, init izsaukti, „Kopā” pirms ielādes atveras, kad gatavs.
// A12: paneļi ar tastatūru — fokuss panelī, fons paslēpts (modāliem), Tab riņķo, Esc aizver, fokuss atpakaļ; piekrišanas ekrāns.
// Lietošana: node tests/map-smoke.js <repo mape> <izvades prefikss>   (vendor/ jābūt — bash tools/vendor.sh)
// Rezultāts: <prefikss>.json (res.xss jābūt 0, res.app visi „ok”/skaitļi, nav PAGEERROR, res.csp tukšs) un <prefikss>.png
const { chromium } = require('playwright');
const { guardedLaunch } = require('./prod-guard.js');   // 17.12: produkcijas datubāze bloķēta
const fs = require('fs'), path = require('path');
const ARGS = process.argv.slice(2);
const ROOT = ARGS[0], OUT = ARGS[ARGS.length - 1];   // vecais izsaukums ar 3 argumentiem (dist mape vidū) arī der
const STYLE = {
  version: 8, glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
  sources: {
    openmaptiles: { type: 'geojson', data: { type: 'FeatureCollection', features: [
      { type: 'Feature', properties: { class: 'primary', name: 'Brīvības iela' }, geometry: { type: 'LineString', coordinates: [[24.10, 56.95], [24.12, 56.96], [24.14, 56.97]] } } ] },
      attribution: '<a href="https://openfreemap.org">OpenFreeMap</a> <details open ontoggle="window.__xss=1" onload="x"></details>' },
  },
  layers: [
    { id: 'background', type: 'background', paint: { 'background-color': '#dde' } },
    { id: 'road', type: 'line', source: 'openmaptiles', paint: { 'line-color': '#999', 'line-width': 6 } },
  ],
};
const mime = f => f.endsWith('.js') || f.endsWith('.mjs') ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : f.endsWith('.html') ? 'text/html' : f.endsWith('.json') ? 'application/json' : f.endsWith('.svg') ? 'image/svg+xml' : f.endsWith('.png') ? 'image/png' : 'application/octet-stream';
(async () => {
  const browser = await guardedLaunch(chromium, { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = await browser.newContext({ timezoneId: 'Europe/Riga', serviceWorkers: 'block', viewport: { width: 420, height: 860 }, geolocation: { latitude: 56.95, longitude: 24.11 }, permissions: ['geolocation'] });
  // Piekrišana pašreizējām versijām (no auth.js — pēc versijas maiņas tests neapstājas pie piekrišanas loga)
  const authSrc = require('fs').readFileSync(require('path').join(__dirname, '..', 'auth.js'), 'utf8');
  const consentV = { terms: (authSrc.match(/CZ_TERMS_VERSION = '([^']+)'/) || [])[1], privacy: (authSrc.match(/CZ_PRIVACY_VERSION = '([^']+)'/) || [])[1] };
  await ctx.addInitScript(v => { try { localStorage.setItem('cz.consent', JSON.stringify({ terms: v.terms, privacy: v.privacy, at: 'x' })); localStorage.setItem('cz.lang', 'lv'); } catch (e) {} }, consentV);
  // A10: visi CSP pārkāpumi (arī workerā neredzamie ielādes atteikumi lapā) — jābūt 0
  await ctx.addInitScript(() => { window.__csp = []; document.addEventListener('securitypolicyviolation', e => window.__csp.push(e.effectiveDirective + ' ' + (e.blockedURI || '') + ' ' + location.pathname)); });
  const page = await ctx.newPage();
  const logs = [], net = new Set(), served = new Set();
  page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') logs.push(m.type() + ': ' + m.text().slice(0, 300)); });
  page.on('pageerror', e => logs.push('PAGEERROR: ' + String(e && e.stack || e).slice(0, 500)));
  const routeAll = async route => {   // A10: ctx — arī pārējām lapām; A12: arī kontekstam bez piekrišanas
    const u = new URL(route.request().url());
    if (u.hostname === 'app.test') {
      const f = path.join(ROOT, decodeURIComponent(u.pathname === '/' ? '/index.html' : u.pathname));
      served.add(u.pathname);
      if (fs.existsSync(f) && fs.statSync(f).isFile()) return route.fulfill({ status: 200, body: fs.readFileSync(f), headers: { 'content-type': mime(f) } });
      net.add('404 ' + u.pathname);
      return route.fulfill({ status: 404, body: 'nf' });
    }
    if (u.hostname === 'evil.test') return route.fulfill({ status: 200, body: '<!doctype html><iframe id="f" src="https://app.test/privacy.html" width="400" height="300"></iframe>', headers: { 'content-type': 'text/html' } });
    if (u.hostname === 'tiles.openfreemap.org' && u.pathname.startsWith('/styles/')) return route.fulfill({ status: 200, body: JSON.stringify(STYLE), headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*' } });
    net.add('blocked ' + u.hostname);
    return route.fulfill({ status: 503, body: '', headers: { 'access-control-allow-origin': '*' } });
  };
  await ctx.route('**/*', routeAll);
  await page.goto('https://app.test/index.html');
  const res = {};
  try {
    await page.waitForFunction(() => typeof map !== 'undefined' && map && map.isStyleLoaded && map.isStyleLoaded(), null, { timeout: 30000 });
    res.styleLoaded = true;
  } catch (e) { res.styleLoaded = false; }
  await page.waitForTimeout(3000);
  res.version = await page.evaluate(() => (window.maplibregl && maplibregl.getVersion ? maplibregl.getVersion() : null));
  res.layers = await page.evaluate(() => { try { return map.getStyle().layers.map(l => l.id); } catch (e) { return 'ERR ' + e.message; } });
  res.sources = await page.evaluate(() => { try { return Object.keys(map.getStyle().sources); } catch (e) { return 'ERR ' + e.message; } });
  // Exercise: zoom through marker thresholds, rotate/pitch, flyTo, resize, click, basemap switch
  const steps = [
    ['zoom14', () => map.jumpTo({ zoom: 14 })], ['zoom16', () => map.jumpTo({ zoom: 16 })], ['zoom15.4', () => map.jumpTo({ zoom: 15.4 })],
    ['pitch', () => map.jumpTo({ pitch: 50, bearing: 30 })], ['easeTo', () => map.easeTo({ center: [24.12, 56.96], duration: 300 })],
    ['resize', () => map.resize()],
    ['project', () => JSON.stringify(map.project([24.12, 56.96]))], ['unproject', () => JSON.stringify(map.unproject([100, 100]))],
    ['qrf', () => map.queryRenderedFeatures().length],
    ['marker', () => { const m = new maplibregl.Marker({ element: document.createElement('div') }).setLngLat([24.1, 56.95]).addTo(map); m.setRotation(10); m.remove(); return 'ok'; }],
    ['popup', () => { const p = new maplibregl.Popup({ closeButton: false }).setLngLat([24.1, 56.95]).setDOMContent(document.createElement('div')).addTo(map); p.remove(); return 'ok'; }],
    ['bounds', () => JSON.stringify(map.getBounds().toArray())],
    ['fitBounds', () => map.fitBounds([[24.0, 56.9], [24.2, 57.0]], { padding: 40, duration: 0 })],
    ['getCanvas', () => map.getCanvas().width],
  ];
  res.steps = {};
  for (const [n, fn] of steps) {
    res.steps[n] = await page.evaluate(`(() => { try { const r = (${fn.toString()})(); return (r === undefined || (r && typeof r === 'object')) ? 'ok' : r; } catch (e) { return 'ERR ' + e.message; } })()`);
    await page.waitForTimeout(400);
  }
  // app-level: basemap switch if function exists
  res.basemap = await page.evaluate(async () => {
    try { if (typeof applyBasemap === 'function') { await applyBasemap('dark'); return 'applyBasemap'; } if (typeof setBasemapChoice === 'function') { await setBasemapChoice('dark'); return 'setBasemapChoice'; } return 'none'; } catch (e) { return 'ERR ' + e.message; }
  });
  await page.waitForTimeout(3000);
  // App-level flows: GPS fixes (arrow marker), route draw + progress, alerts with icons, alert popup, sign image load
  res.app = await page.evaluate(async () => {
    const out = {}; const T = ms => new Promise(r => setTimeout(r, ms));
    const tryit = async (n, f) => { try { const r = await f(); out[n] = (r === undefined || (r && typeof r === 'object')) ? 'ok' : r; } catch (e) { out[n] = 'ERR ' + e.message; } };
    await tryit('fix1', () => onFix(56.9500, 24.1000, 30, 45, 900, 10));
    await T(500);
    await tryit('fix2', () => onFix(56.9505, 24.1010, 40, 50, 900, 10));
    await T(500);
    await tryit('route', () => {
      const r = parseOsrmRoute({ distance: 2500, duration: 300, legs: [{ steps: [
        { geometry: { coordinates: [[24.10, 56.95], [24.12, 56.96]] }, maneuver: { type: 'depart', location: [24.10, 56.95] }, distance: 1500, duration: 150, name: 'A' },
        { geometry: { coordinates: [[24.12, 56.96], [24.14, 56.97]] }, maneuver: { type: 'turn', modifier: 'left', location: [24.12, 56.96] }, distance: 1000, duration: 150, name: 'B' },
        { geometry: { coordinates: [[24.14, 56.97], [24.14, 56.97]] }, maneuver: { type: 'arrive', location: [24.14, 56.97] }, distance: 0, duration: 0, name: '' } ] }] });
      state.nav.route = r; drawRoute(r, 300); return 'drawn ' + r.coords.length;
    });
    await T(500);
    await tryit('routeData', () => JSON.stringify(map.querySourceFeatures('route').length));
    // 29.11.2026: maršruta kartīti var saraut — redzami maršruti; meklējot spidometrs paslēpts
    await tryit('tz', () => [typeof tzlookup, czTzAt(59.33, 18.07), czTzAt(40.71, -74)].join('/'));
    await tryit('k5', async () => { await czCountryReady(); const cur = czCountryState.cur; czCountryState.cur = null;   // bez GPS — punkta valsts
      const r = [alertLegal('camera-fixed', 52.52, 13.405), alertLegal('police', 48.8566, 2.3522), alertLegal('camera-fixed', 56.9496, 24.1052), !!document.getElementById('reportLegalNote')].join('/');
      czCountryState.cur = cur; return r; });
    await tryit('country', async () => { await czCountryReady(); const g = czCountryAt(51.5074, -0.1278), l = czCountryAt(56.9496, 24.1052); return [g && g.code, g && g.driveSide, g && g.speedUnit, l && l.status].join('/'); });
    await tryit('cardCollapse', async () => {
      // fitRoute kustina karti; būvētajā (saspiestajā) vietnē to nevar aizstāt no ārpuses — pēc soļa atjauno skatu
      const cam = { center: map.getCenter(), zoom: map.getZoom(), bearing: map.getBearing(), pitch: map.getPitch() };
      const card = $('routeCard'); card.hidden = false; installRouteCardGrip(); setRouteCardCollapsed(false);
      $('routeAlts').hidden = false; $('routeAlts').innerHTML = '<button class="route-alt">a</button><button class="route-alt">b</button><button class="route-alt">c</button>';
      await T(100); const h1 = card.offsetHeight;
      setRouteCardCollapsed(true); await T(100); const h2 = card.offsetHeight, altsHidden = getComputedStyle($('routeAlts')).display === 'none';
      setRouteCardCollapsed(false); await T(100); const h3 = card.offsetHeight;
      card.hidden = true;
      $('limitBadge').hidden = false; $('results').hidden = false; $('results').innerHTML = '<li>x</li>';
      const speedoHidden = getComputedStyle($('limitBadge')).display === 'none' && getComputedStyle(document.querySelector('.fab-stack')).display === 'none';
      $('results').hidden = true; $('results').innerHTML = '';
      await T(150); map.stop(); map.jumpTo(cam);
      return [h2 < h1 - 60, altsHidden, h3 === h1, speedoHidden].join('/');
    });
    await tryit('parkCollapse', async () => {
      openParkSheet(); $('parkBody').innerHTML = '<div style="height:300px">x</div>'; await T(100);
      const sh = $('parkSheet'), h1 = sh.offsetHeight; setParkSheetCollapsed(true); await T(100); const h2 = sh.offsetHeight;
      setParkSheetCollapsed(false); await T(100); const h3 = sh.offsetHeight; closeParkSheet();
      return [h2 < h1 - 200, h3 === h1].join('/');
    });
    // 29.11.2026: balta pagrieziena bulta (kā Waze) — 200 m pirms kreisā pagrieziena
    await tryit('turnArrow', async () => {
      const r = state.nav.route, at = r.cum[r.steps[1]._start];
      setTurnArrow(turnArrowGeom(r, r.steps[1], 200, at - 200));
      await T(300);
      // 24.12.2026 (1. posms): viens daudzstūris ar 3D biezumu; maršruts zem bultas izgriezts (state.nav.arrowSpan)
      return [!!map.getLayer('turn-arrow-fill'), !!map.getLayer('turn-arrow-casing'), !!(state.nav.turnArrow && state.nav.arrowSpan && state.nav.arrowSpan.a1 > state.nav.arrowSpan.a0)].join('/');
    });
    await tryit('alert', () => { alerts.add({ id: 'rep:t1', rid: 't1', type: 'police', lat: 56.951, lng: 24.101, source: 'server', createdAt: Date.now(), expiresAt: Date.now() + 3600e3, still: 0 }); refreshAlerts(); return 'added'; });
    // 17.12.2026: ikonu lietotne ielādē tikai redzamam punktam — kamera uz brīdinājuma (iepriekšējie soļi / GPS sekošana to
    // varēja atstāt citur → „ikona netika uzzīmēta”); gaida nosacījumu: avots ielādēts, rep:t1 avotā, ikona uzzīmēta (≤ 10 s)
    state.follow = false; map.stop(); map.jumpTo({ center: [24.101, 56.951], zoom: 16 });
    const alertReady = () => map.isSourceLoaded('alerts') && map.querySourceFeatures('alerts').some(f => f.properties.id === 'rep:t1') && map.hasImage('alert:police');
    for (const t0 = Date.now(); !alertReady() && Date.now() - t0 < 10000;) { map.triggerRepaint(); await T(100); }
    await tryit('alertDiag', () => { const b = map.getBounds(), c = map.getCenter(); return JSON.stringify({ ready: alertReady(), center: [+c.lng.toFixed(4), +c.lat.toFixed(4)], zoom: +map.getZoom().toFixed(2),
      inView: b.contains([24.101, 56.951]), loaded: map.isSourceLoaded('alerts'), inSource: map.querySourceFeatures('alerts').some(f => f.properties.id === 'rep:t1'),
      inList: alerts.list().some(a => a.id === 'rep:t1'), signsOn: state.signsOn, moving: map.isMoving() }); });
    await tryit('alertImg', () => String(map.listImages().filter(x => /^alert:/.test(x)).join(',')));
    await tryit('alertSrc', () => String(map.querySourceFeatures('alerts').length));
    await tryit('popup', () => { showAlertPopup('rep:t1', [24.101, 56.951]); return String(!!document.querySelector('.maplibregl-popup')); });
    await T(300);
    await tryit('zoomDots', () => { map.jumpTo({ center: [24.101, 56.951], zoom: 13 }); });
    await T(1200);
    await tryit('zoomIcons', () => { map.jumpTo({ zoom: 17 }); });
    await T(1200);
    await tryit('markers', () => String(document.querySelectorAll('.maplibregl-marker').length));
    await tryit('setStyleAgain', async () => { await applyBasemap('light'); });
    await T(3000);
    await tryit('routeAfterStyle', () => String(!!map.getSource('route')));
    await tryit('alertImgAfter', () => String(map.listImages().filter(x => /^alert:/.test(x)).length));
    // 29.11.2026: gājēju pāreja — dzeltenā romba attēls ielādējas, tuvojoties pārejai ap to pulsē gredzeni
    await tryit('crossImg', async () => { await signs.loadImage('alert:crossing'); return String(map.hasImage('alert:crossing')); });
    await tryit('crossPulse', async () => {
      map.jumpTo({ center: [24.101, 56.951], zoom: 16.5 });
      setCrossingAhead({ lat: 56.9512, lng: 24.1012, cat: 'crossing' });
      await T(400);
      const f = pulse.kinds.filter(k => k === 'crossing');
      const lay = !!map.getLayer('pulse-crossing-a') && !!map.getLayer('pulse-crossing-b');
      setCrossingAhead(null); await T(200);
      const after = pulse.kinds.filter(k => k === 'crossing').length;
      return f.length + '/' + lay + '/' + after;
    });
    return out;
  });
  res.layersAfter = await page.evaluate(() => { try { return map.getStyle().layers.length; } catch (e) { return 'ERR ' + e.message; } });
  res.xss = await page.evaluate(() => window.__xss || 0);
  res.attrib = await page.evaluate(() => { const a = document.querySelector('.maplibregl-ctrl-attrib-inner'); return a ? a.innerHTML.slice(0, 300) : null; });
  res.overscale = await page.evaluate(() => String(map._zoomLevelsToOverscale));
  res.images = await page.evaluate(() => { try { return map.listImages().length; } catch (e) { return 'ERR ' + e.message; } });
  res.csp = await page.evaluate(() => window.__csp || ['nav __csp']);
  // A13: visi lapas pieprasījumi iet caur netguard.js (mērīšana, rinda, pauze)
  res.net = await page.evaluate(() => ({ on: !!window.__czNetWrapped, hosts: window.czNet ? window.czNet.stats().map(r => r.host + ':' + r.today) : [] }));
  res.worker = [...served].filter(p => /maplibre-gl-worker\.mjs$/.test(p));
  await page.evaluate(() => { map.jumpTo({ center: [24.101, 56.951], zoom: 16, pitch: 0, bearing: 0 }); });
  await page.waitForTimeout(2500);
  await page.screenshot({ path: OUT + '.png' });
  // A10: pārējās lapas ar savu CSP — bez pārkāpumiem un lapas kļūdām; lapa svešā rāmī ir paslēpta
  // A12: paneļi ar tastatūru — fokuss panelī, fons ekrāna lasītājam paslēpts, Tab riņķo panelī, Esc aizver, fokuss atpakaļ
  res.a11y = {};
  const st = (sheet) => page.evaluate(id => {
    const a = document.activeElement, el = document.getElementById(id);
    return { open: !el.hidden, inside: el.contains(a), active: a ? (a.id || a.tagName) : null, role: el.getAttribute('role'),
      modal: el.getAttribute('aria-modal'), mapHidden: document.getElementById('map').getAttribute('aria-hidden'),
      mapInert: document.getElementById('map').inert };
  }, sheet);
  const tabLoop = async (sheet, n) => { let out = 0; for (let i = 0; i < n; i++) { await page.keyboard.press(i % 7 === 6 ? 'Shift+Tab' : 'Tab');
    if (!(await page.evaluate(id => document.getElementById(id).contains(document.activeElement), sheet))) out++; } return out; };
  for (const [sheet, btn, modal] of [['menuDrawer', 'menuBtn', true], ['reportSheet', 'reportBtn', true], ['parkSheet', 'parkBtn', false]]) {
    const r = {};
    await page.focus('#' + btn); await page.keyboard.press('Enter'); await page.waitForTimeout(400);
    r.opened = await st(sheet);
    r.expanded = await page.getAttribute('#' + btn, 'aria-expanded');
    r.tabOut = modal ? await tabLoop(sheet, 40) : null;
    await page.focus('#' + sheet + ' h2'); await page.keyboard.press('Escape'); await page.waitForTimeout(300);
    r.closed = await st(sheet);
    r.closedExpanded = await page.getAttribute('#' + btn, 'aria-expanded');
    res.a11y[sheet] = r;
  }
  // V5: augstāk „brauca” 30–40 km/h — iestatījumi braucot neatveras (drive-lock.js); mašīna apstājusies:
  await page.evaluate(() => { if (state.me) state.me.speedKmh = 0; if (typeof driveLock !== 'undefined') Object.assign(driveLock, { moving: false, slowSince: 0, passenger: false }); });
  // Iestatījumi caur ☰: atveras galvenā lapa ar fokusu panelī, apakšlapa un atpakaļ, Esc → fokuss uz ☰
  await page.click('#menuBtn'); await page.waitForTimeout(400);
  await page.click('#settingsBtn'); await page.waitForTimeout(500);
  res.a11y.settings = { opened: await st('settings'), drawer: await page.evaluate(() => document.getElementById('menuDrawer').hidden) };
  await page.click('[data-set-page="map"]'); await page.waitForTimeout(300);
  res.a11y.settings.sub = await page.evaluate(() => ({ t: document.getElementById('settingsTitle').textContent, back: !document.getElementById('setBack').hidden,
    theme: !!document.querySelector('#settings .set-page[data-page="map"]:not([hidden]) #themeSelect') }));
  await page.click('#setBack'); await page.waitForTimeout(300);
  res.a11y.settings.main = await page.evaluate(() => document.getElementById('settingsTitle').textContent);
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  res.a11y.settings.closed = await st('settings');
  // Ar peli atvērts → Esc → fokuss uz pogu, ar ko atvēra
  await page.click('#menuBtn'); await page.waitForTimeout(400); await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  res.a11y.mouse = await page.evaluate(() => document.activeElement && document.activeElement.id);
  // Tumšais režīms: izvēle iestatījumos maina visu lietotni un kartes stilu uzreiz
  res.theme = await page.evaluate(async () => {
    const out = { start: document.documentElement.dataset.theme };
    czTheme.set('dark'); await new Promise(r => setTimeout(r, 300));
    out.dark = { attr: document.documentElement.dataset.theme, bg: getComputedStyle(document.body).backgroundColor, basemap: state.basemap,
      meta: document.querySelector('meta[name="theme-color"]').content };
    czTheme.set('light'); await new Promise(r => setTimeout(r, 300));
    out.light = { attr: document.documentElement.dataset.theme, bg: getComputedStyle(document.body).backgroundColor, basemap: state.basemap };
    czTheme.set('auto'); await new Promise(r => setTimeout(r, 100));
    out.autoPref = czTheme.pref;
    return out;
  });
  // Garāžas pirkuma dialogs Garāžā: fons (arī paneļa pogas) inert, Esc aizver tikai dialogu, fokuss atpakaļ Garāžā
  await page.focus('#garageBtn'); await page.keyboard.press('Enter'); await page.waitForTimeout(400);
  await page.evaluate(() => { const b = document.createElement('button'); b.id = 'a12Buy'; b.textContent = 'Pirkt'; document.getElementById('garageSheet').appendChild(b); b.focus();
    garageConfirmBuy({ id: Object.keys(SKIN_CHARS)[0] + '-1', name: 'Tests', price: 10 }); });
  await page.waitForTimeout(300);
  res.a11y.garageDlg = await page.evaluate(() => ({ inside: document.getElementById('garageDlg').contains(document.activeElement),
    closeInert: document.getElementById('closeGarage').closest('[inert]') !== null, mapInert: document.getElementById('map').inert }));
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  res.a11y.garageDlgClosed = await page.evaluate(() => ({ dlg: document.getElementById('garageDlg').hidden, sheet: document.getElementById('garageSheet').hidden,
    active: document.activeElement && document.activeElement.id, inert: !!document.querySelector('[inert]') }));
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  res.a11y.garageClosed = await page.evaluate(() => ({ sheet: document.getElementById('garageSheet').hidden, active: document.activeElement && document.activeElement.id }));
  // Piekrišanas ekrāns (jauns lietotājs): fokuss tajā, fons inert, Esc neaizver, solis „Nepiekrītu” nepazaudē fokusu
  { const ctx2 = await browser.newContext({ timezoneId: 'Europe/Riga', serviceWorkers: 'block', viewport: { width: 420, height: 860 } });
    await ctx2.addInitScript(() => { try { localStorage.setItem('cz.lang', 'lv'); } catch (e) {} });   // valoda jau izvēlēta (B20 — zemāk)
    await ctx2.route('**/*', routeAll);
    const pg = await ctx2.newPage(); const errs = [];
    pg.on('pageerror', e => errs.push(String(e && e.message || e).slice(0, 200)));
    await pg.goto('https://app.test/index.html'); await pg.waitForTimeout(2500);
    const g = () => pg.evaluate(() => ({ open: !document.getElementById('consentGate').hidden, inside: document.getElementById('consentGate').contains(document.activeElement),
      active: document.activeElement && (document.activeElement.id || document.activeElement.tagName), mapInert: document.getElementById('map').inert }));
    const c = { start: await g() };
    await pg.keyboard.press('Escape'); await pg.waitForTimeout(200); c.esc = await g();
    await pg.focus('#consentGate [data-act="decline"]'); await pg.keyboard.press('Enter'); await pg.waitForTimeout(800); c.declined = await g();
    // jaunā lapā (arī 1. lapa pēc „Atpakaļ”) pirmās 600 ms pogas nereaģē — lēnā CI 200 + 300 ms nepietika
    await pg.click('#consentGate [data-act="back"]'); await pg.waitForTimeout(800);
    c.afterBack = await g();
    // 25.12.2026: 1. lapa (izlasīta līdz beigām) → 2. lapa (fokuss tajā) → „Nē, paldies” → „Gatavs” → pēc ~2 s karte
    await pg.evaluate(() => { const s = document.querySelector('#consentGate [data-step="ask"] .cg-scroll'); s.scrollTop = s.scrollHeight; }); await pg.waitForTimeout(300);
    await pg.click('#consentGate [data-act="accept"]'); await pg.waitForTimeout(800); c.page2 = await g();   // jaunā lapā pirmās 600 ms pogas nereaģē
    await pg.click('#consentGate [data-act="no"]'); await pg.waitForTimeout(2800); c.accepted = await g(); c.errs = errs;
    res.a11y.consent = c; await ctx2.close(); }
  // B3: zīmes pārbaude — tikai stāvot ≥ 10 s; sakustoties pazūd; atbilde → serverim (aizvietots); kopienas „nav” → kartē nezīmē
  res.b3 = await page.evaluate(async () => {
    try {
      const r = {}, at = [56.9601, 24.1302];
      for (let i = 0; i < 40 && !applySignVisibility._sc; i++) await new Promise(ok => setTimeout(ok, 100));
      r.init = !!applySignVisibility._sc;
      try { localStorage.removeItem('cz.signcheck'); } catch { /* */ }
      const s = addSign(at[0] + 0.0001, at[1], { cat: 'other', kind: 'other', title: 'Stāvēt aizliegts' }, 'regulatory--no-parking--g1', '998877665544');
      const me0 = state.me, sent = [];
      const api0 = reportsApi.signCheck;
      reportsApi.signCheck = async (k, v, ev) => { sent.push({ k, v, speed: ev.speedKmh, safety: ev.safety }); return { coins: 0, pending: true, status: 'hidden' }; };
      state.me = { lat: at[0], lng: at[1], speedKmh: 0, accuracy: 6 };
      // K3: bez konta ar apstiprinātu e-pastu — nejautā vispār
      const gw0 = garage.wallet;
      garage.wallet = { balance: 0, owned: [], equipped: null, can_spend: false };
      scState.shownAt = 0; scState.since = 0; scState.cur = null;
      const ta = Date.now() - 60000;
      scTick(ta); scTick(ta + 11000); r.anonAsked = !!scState.cur; scHide();
      garage.wallet = { balance: 0, owned: [], equipped: null, can_spend: true };
      scState.shownAt = 0; scState.since = 0; scState.cur = null;
      // 17.12.2026: bez piekrišanu moduļa (consents.js) B3 nejautā vispār; ar to — atbilde tikai pēc „Piekrītu un nosūtīt”
      r.hasC = typeof czFeatureUse === 'function';
      if (!r.hasC) {
        scState.shownAt = 0; scState.since = 0; scState.cur = null;
        const tn = Date.now(); scTick(tn); scTick(tn + 11000); r.noModuleAsked = !!scState.cur; scHide();
        garage.wallet = gw0; reportsApi.signCheck = api0; state.me = me0;
        return r;
      }
      try { localStorage.removeItem(CZ_FEATURE_PREFIX + 'sign_check'); } catch { /* */ }
      const t0 = Date.now();
      scTick(t0); scTick(t0 + 5000); r.after5s = !!scState.cur;
      scTick(t0 + 11000); r.after11s = !!scState.cur && scState.cur === s;
      r.box = !!document.querySelector('#signPrompt.show') && document.querySelectorAll('#signPrompt .rp-btn').length === 3;
      state.me.speedKmh = 12; scTick(t0 + 12000); r.movingHidden = !scState.cur && !document.querySelector('#signPrompt.show');
      state.me.speedKmh = 0; scState.since = 0; scState.shownAt = 0;
      try { localStorage.removeItem('cz.signcheck'); } catch { /* */ }
      scTick(t0 + 20000); scTick(t0 + 31000);
      document.querySelector('#signPrompt .rp-btn.no:not(.none)').click();
      await new Promise(ok => setTimeout(ok, 100));
      r.useCard = !!document.querySelector('#fcUse [data-act="accept"]') && document.querySelector('#fcUse [data-act="accept"]').textContent;
      r.sentBeforeConsent = sent.length;
      document.querySelector('#fcUse [data-act="accept"]').click();
      await new Promise(ok => setTimeout(ok, 300));
      r.consent = czFeatureConsent('sign_check');
      r.sent = sent; r.hiddenFlag = !!s.ccHidden;
      r.hideOnMap = signs.hideOnMap(s);
      // K3: drošības zīme (gājēju pāreja) ar kopienas „nav” — kartē paliek
      const sx = addSign(at[0] + 0.0003, at[1], { cat: 'crossing', kind: 'crossing', title: 'Gājēju pāreja' }, 'information--pedestrians-crossing--g1', '998877665545');
      sx.ccHidden = true; r.safetyHidden = signs.hideOnMap(sx); r.safetyFlag = scSafety(sx);
      garage.wallet = gw0;
      reportsApi.signCheck = api0; state.me = me0; scState.cur = null;
      return r;
    } catch (e) { return 'ERR ' + e.message; }
  });
  // A4: Latvijas nakts dati bez Overpass, saglabātie Overpass kļūmē (paziņojums), meklēšana / maršruts — „serveris neatbild”
  res.a4 = await page.evaluate(async () => {
    try {
      const r = {};
      const cell = '5695:2410', k = osmFileOf(cell);          // Rīga
      r.file = k;
      osmSignIdx = { v: 1, cell: 0.05, files: [k], set: new Set([k]) };
      osmSignFiles.set(k, Promise.resolve({ v: 1, elements: [{ type: 'node', id: 990000001, lat: 56.95052, lon: 24.10049, tags: { highway: 'give_way' } },
        { type: 'way', id: 990000002, tags: { highway: 'residential', maxspeed: '30' }, geometry: [{ lat: 56.9501, lon: 24.1001 }, { lat: 56.9509, lon: 24.1009 }] }] }));
      state.loadedCells.delete(cell);
      const lf = await osmLoadFiles([cell, '5695:2411']);
      r.done = [...lf.done].sort().join(); r.added = lf.added; r.loaded = state.loadedCells.has(cell); r.way = state.ways.has(990000002);
      r.cached = !!(await cacheGet('osm', cell, 60000));
      // Saglabātie: Overpass kļūme → paziņojums
      await cachePut('osm', '1:1', [{ type: 'node', id: 990000003, lat: 0.015, lon: 0.015, tags: { highway: 'stop' } }]);
      osmNoticeAt = 0; statusLock = false;
      r.stale = await osmStaleFallback(['1:1']); r.staleMsg = $('statusText').textContent;
      osmNoticeAt = 0; r.none = await osmStaleFallback(['2:2']); r.noneMsg = $('statusText').textContent;
      osmSignIdx = undefined; osmSignFiles.delete(k);
      // Meklēšana: serveris neatbild ≠ nekas netika atrasts
      showResults([], 'typing'); r.typing = $('results').textContent;
      showResults([], 'all'); r.all = $('results').textContent;
      showResults([], null); r.empty = $('results').textContent; $('results').innerHTML = '';
      return r;
    } catch (e) { return 'ERR ' + e.message; }
  });
  // B4: ātruma zīmes uzticamība — aptuvenam „≈” + svītrota mala, pārbaudītai „✓”; skaidrojums pieskaroties (tikai stāvot)
  res.b4 = await page.evaluate(() => {
    try {
      const sign = document.getElementById('limitSign'), after = () => getComputedStyle(sign, '::after').content;
      renderSpeedo(40, { limit: 50, source: 'default', approx: true, basis: 'urban' }, false);
      const a = { cls: sign.className, after: after(), border: getComputedStyle(sign).borderTopStyle };
      renderSpeedo(40, { limit: 50, source: 'sign', approx: false, basis: 'sign', verified: true }, false);
      const v = { cls: sign.className, after: after() };
      renderSpeedo(40, { limit: 50, source: 'sign', approx: false, basis: 'sign' }, false);
      const n = { cls: sign.className, after: after() };
      const me0 = state.me; state.me = Object.assign({}, me0 || { lat: 56.95, lng: 24.1 }, { speedKmh: 0 });
      lastLimitRes = { limit: 50, source: 'default', approx: true, basis: 'urban' };
      const tapStop = speedLimitTap();
      state.me.speedKmh = 60; const tapDrive = speedLimitTap();
      state.me = me0;
      return { a, v, n, tapStop, tapDrive };
    } catch (e) { return 'ERR ' + e.message; }
  });
  // V13: ierīce nedod GPS ātrumu (coords.speed = null) — spidometrs rāda aptuvenu ātrumu no punktiem („≈”), nebrīdina
  res.v13 = await page.evaluate(async () => {
    try {
      const was = state.testMode; state.testMode = false;
      const t0 = Date.now() + 100000, ms = 13, KX = 111320 * Math.cos(56.95 * Math.PI / 180);
      for (let i = 0; i <= 5; i++) onPosition({ timestamp: t0 + i * 1000, coords: { latitude: 56.95, longitude: 24.11 + i * ms / KX, speed: null, heading: null, accuracy: 5 } });
      updateLimit();
      const b = $('limitBadge'), r = { txt: $('speedValue').textContent, approx: state.me.speedApprox, cls: b.className, label: b.getAttribute('aria-label'),
        before: getComputedStyle($('speedValue'), '::before').content };
      // Ierīce dod ātrumu — tas noteicošais, „≈” pazūd
      onPosition({ timestamp: t0 + 6000, coords: { latitude: 56.95, longitude: 24.11 + 6 * ms / KX, speed: 12, heading: 90, accuracy: 5 } });
      updateLimit();
      r.dev = { txt: $('speedValue').textContent, approx: state.me.speedApprox, cls: b.className };
      state.testMode = was;
      return r;
    } catch (e) { return 'ERR ' + e.message; }
  });
  // B15: vēlā ielāde — visi faili ielādēti, init izsaukti; „Kopā” uzspiests, kamēr rides-ui.js vēl ielādējas (lēns tīkls)
  res.lazy = await page.evaluate(() => ({ done: [...CZ_LAZY.done], failed: [...CZ_LAZY.failed], queue: CZ_LAZY.queue,
    rides: !!(typeof rides !== 'undefined' && rides.store), garage: typeof garage !== 'undefined', presence: typeof presence !== 'undefined' && !!presence.pollTimer }));
  { const ctx3 = await browser.newContext({ timezoneId: 'Europe/Riga', serviceWorkers: 'block', viewport: { width: 420, height: 860 } });
    await ctx3.addInitScript(v => { try { localStorage.setItem('cz.consent', JSON.stringify({ terms: v.terms, privacy: v.privacy, at: 'x' })); localStorage.setItem('cz.lang', 'lv'); } catch (e) {} }, consentV);
    // lēns tīkls: rides-ui.js atbild tikai tad, kad tests to atlaiž (nevis pēc fiksēta laika) — lēnā CI klikšķis pats
    // var aizņemt > 2,5 s, un tad „gaida” stāvoklis vairs nebija redzams (30.11.2026 kļūda CI)
    let release; const gate = new Promise(r => { release = r; });
    await ctx3.route('**/*', async route => {
      if (/\/rides-ui\.js/.test(route.request().url())) await Promise.race([gate, new Promise(r => setTimeout(r, 30000))]);
      return routeAll(route);
    });
    const pg = await ctx3.newPage(); const errs = [];
    pg.on('pageerror', e => errs.push(String(e && e.message || e).slice(0, 200)));
    await pg.goto('https://app.test/index.html');
    await pg.waitForFunction(() => typeof CZ_LAZY !== 'undefined' && CZ_LAZY.started, null, { timeout: 20000 }).catch(() => {});
    const before = await pg.evaluate(() => ({ loaded: CZ_LAZY.done.has('rides-ui.js'), open: !document.getElementById('ridesSheet').hidden }));
    await pg.click('#ridesBtn');
    const pending = await pg.evaluate(() => ({ pending: CZ_LAZY.pending.has('rides-ui.js'), open: !document.getElementById('ridesSheet').hidden }));
    release();
    await pg.waitForFunction(() => !document.getElementById('ridesSheet').hidden, null, { timeout: 15000 }).catch(() => {});
    const after = await pg.evaluate(() => ({ loaded: CZ_LAZY.done.has('rides-ui.js'), open: !document.getElementById('ridesSheet').hidden }));
    res.lazyEarly = { before, pending, after, errs };
    await ctx3.close(); }
  // B16: index-gl.html — tikai pāradresācija uz galveno lapu, saglabājot ?parametrus un #daļu (pieteikšanās saite u.c.)
  { const pg = await ctx.newPage();
    await pg.goto('https://app.test/index-gl.html?code=abc#tok=1');
    await pg.waitForURL(u => !/index-gl/.test(String(u)), { timeout: 10000 }).catch(() => {});
    res.redirect = { url: pg.url(), app: await pg.evaluate(() => !!document.getElementById('map')).catch(() => false) };
    await pg.close(); }
  res.pages = {};
  for (const p of ['admin.html', 'privacy.html', 'terms.html', 'privacy-en.html', 'terms-en.html', 'privacy-ru.html', 'terms-ru.html']) {
    const pg = await ctx.newPage(); const errs = [];
    pg.on('pageerror', e => errs.push(String(e && e.message || e).slice(0, 200)));
    await pg.goto('https://app.test/' + p); await pg.waitForTimeout(1500);
    res.pages[p] = { csp: await pg.evaluate(() => window.__csp || ['nav __csp']), errs, title: await pg.title() };
    await pg.close();
  }
  { const pg = await ctx.newPage();
    await pg.goto('https://evil.test/'); await pg.waitForTimeout(1500);
    const fr = pg.frames().find(fr => /app\.test\/privacy\.html/.test(fr.url()));
    res.framed = fr ? await fr.evaluate(() => getComputedStyle(document.documentElement).display) : 'rāmis nav atrasts';
    await pg.close(); }
  // B21: pieskāriena laukumi ≥ 24 × 24 (WCAG 2.5.8) — redzamās pogas, saites, ievades; izņēmums — saite teikuma vidū
  // (WCAG to atļauj) un paslēptie <select> (tos aizstāj pogas). Galvenais skats, kartes atsauces (atvērtas), iestatījumi;
  // bez atrašanās vietas atļaujas — „Kā ieslēgt?” statusa joslā un ziņošanas logā.
  const smallTargets = pg => pg.evaluate(() => {
    const out = [];
    for (const e of document.querySelectorAll('a[href],button,input:not([type=hidden]),select,summary,[role=button]')) {
      const b = e.getBoundingClientRect(), cs = getComputedStyle(e);
      if (!b.width || !b.height || cs.visibility === 'hidden' || e.closest('[hidden],[inert]')) continue;
      if (e.getAttribute('aria-hidden') === 'true' && e.tabIndex < 0) continue;
      if (b.bottom < 0 || b.top > innerHeight || b.right < 0 || b.left > innerWidth) continue;
      const par = e.parentElement, own = (e.textContent || '').trim().length;
      if (cs.display === 'inline' && par && (par.textContent || '').trim().length > own + 15) continue;   // saite teikumā
      if (b.width < 24 || b.height < 24) out.push((e.id ? '#' + e.id : e.tagName.toLowerCase() + '.' + [...e.classList].join('.')) + ' „' + (e.textContent || e.getAttribute('aria-label') || '').trim().slice(0, 24) + '” ' + Math.round(b.width) + '×' + Math.round(b.height));
    }
    return out;
  });
  res.targets = {};
  await page.evaluate(() => { const d = document.querySelector('.maplibregl-ctrl-attrib'); if (d) d.open = true; });
  await page.waitForTimeout(300);
  res.targets.attribLinks = await page.evaluate(() => [...document.querySelectorAll('.maplibregl-ctrl-attrib a')].map(a => Math.round(a.getBoundingClientRect().height)));
  res.targets.main = await smallTargets(page);
  await page.evaluate(() => { const d = document.querySelector('.maplibregl-ctrl-attrib'); if (d) d.open = false; });
  await page.click('#menuBtn'); await page.waitForTimeout(400);
  res.targets.menu = await smallTargets(page);
  await page.click('#settingsBtn'); await page.waitForTimeout(500);
  res.targets.settings = [];
  for (const pgName of ['main', 'general', 'map', 'alerts', 'traffic', 'about']) {        // katra iestatījumu lapa
    await page.evaluate(n => czSetPage(n), pgName); await page.waitForTimeout(150);
    for (let i = 0; i < 6; i++) {
      res.targets.settings.push(...(await smallTargets(page)).map(t => pgName + ': ' + t));
      await page.evaluate(() => { const s = document.getElementById('settings'); s.scrollTop += 500; document.querySelectorAll('#settings details').forEach(d => { d.open = true; }); });
      await page.waitForTimeout(150);
    }
  }
  await page.evaluate(() => czSetPage('main'));
  res.targets.settings = [...new Set(res.targets.settings)];
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  { const ctx5 = await browser.newContext({ timezoneId: 'Europe/Riga', serviceWorkers: 'block', viewport: { width: 390, height: 844 } });   // bez atrašanās vietas atļaujas
    await ctx5.addInitScript(v => { try { localStorage.setItem('cz.consent', JSON.stringify({ terms: v.terms, privacy: v.privacy, at: 'x' })); localStorage.setItem('cz.lang', 'lv'); } catch (e) {} }, consentV);
    await ctx5.route('**/*', routeAll);
    const pg = await ctx5.newPage();
    await pg.goto('https://app.test/index.html');
    await pg.waitForSelector('#gpsHelpBtn:not([hidden])', { timeout: 20000 }).catch(() => {});
    const help = await pg.evaluate(() => { const b = document.getElementById('gpsHelpBtn').getBoundingClientRect(), t = document.getElementById('statusText').getBoundingClientRect();
      return { w: Math.round(b.width), h: Math.round(b.height), shown: !document.getElementById('gpsHelpBtn').hidden, gap: Math.round(b.top - t.bottom) }; });
    const main = await smallTargets(pg);
    await pg.click('#reportBtn').catch(() => {}); await pg.waitForTimeout(800);
    const report = await smallTargets(pg);
    res.targets.noGps = { help, main, report };
    await ctx5.close(); }
  // Z2: bez GPS — karte sāk pēc ierīces laika joslas (Tokija), nevis Rīgā
  { const ctxZ = await browser.newContext({ timezoneId: 'Asia/Tokyo', serviceWorkers: 'block', viewport: { width: 390, height: 844 } });
    await ctxZ.addInitScript(v => { try { localStorage.setItem('cz.consent', JSON.stringify({ terms: v.terms, privacy: v.privacy, at: 'x' })); localStorage.setItem('cz.lang', 'lv'); } catch (e) {} }, consentV);
    await ctxZ.route('**/*', routeAll);
    const pg = await ctxZ.newPage();
    await pg.goto('https://app.test/index.html');
    await pg.waitForFunction(() => typeof map !== 'undefined' && map && map.loaded && map.loaded(), null, { timeout: 20000 }).catch(() => {});
    res.z2 = await pg.evaluate(() => { try { const c = map.getCenter(); return [c.lat, c.lng].map(x => Math.round(x)).join(','); } catch (e) { return 'ERR ' + e.message; } });
    await ctxZ.close(); }
  // B23: agrāk piekritis vecākai versijai → logs „ir mainīti” + saraksts „kas mainījies” (tikai jaunākās izmaiņas)
  { const ctx6 = await browser.newContext({ timezoneId: 'Europe/Riga', serviceWorkers: 'block', viewport: { width: 390, height: 844 } });
    await ctx6.addInitScript(() => { try { localStorage.setItem('cz.consent', JSON.stringify({ terms: '2026-11-08', privacy: '2026-11-10', at: 'x' })); localStorage.setItem('cz.lang', 'lv'); } catch (e) {} });
    await ctx6.route('**/*', routeAll);
    const pg = await ctx6.newPage();
    await pg.goto('https://app.test/index.html');
    await pg.waitForSelector('#consentGate:not([hidden])', { timeout: 15000 }).catch(() => {});
    res.policyUpd = await pg.evaluate(() => ({ gate: !document.getElementById('consentGate').hidden, upd: !document.getElementById('consentUpdated').hidden,
      list: document.getElementById('consentChanges').hidden ? null : [...document.querySelectorAll('#consentChanges li')].map(li => li.textContent),
      want: typeof czPolicyChangesSince === 'function' ? Math.min(6, czPolicyChangesSince({ terms: '2026-11-08', privacy: '2026-11-10' }).length) : -1 }));
    await ctx6.close(); }
  // Piekrišanas modelis: piekrita noteikumiem 2026-12-17 un politikai 2026-11-29 → loga nav, karte strādā; josla „Atjaunināta privātuma politika”
  // (politika 2026-12-17 — paziņojums; noteikumi 2026-12-17 — consent: true, tos pārbauda run.js „Piekrišana: logs”)
  // ar „Kas mainījies”; pēc „Sapratu” josla pazūd un, atverot vēlreiz, vairs neparādās
  { const ctx7 = await browser.newContext({ timezoneId: 'Europe/Riga', serviceWorkers: 'block', viewport: { width: 390, height: 844 } });
    await ctx7.addInitScript(() => { try { if (!sessionStorage.getItem('cz.t7')) { sessionStorage.setItem('cz.t7', '1'); localStorage.setItem('cz.consent', JSON.stringify({ terms: '2026-12-17', privacy: '2026-11-29', at: 'x' })); localStorage.setItem('cz.lang', 'lv'); } } catch (e) {} });
    await ctx7.route('**/*', routeAll);
    const pg = await ctx7.newPage();
    await pg.goto('https://app.test/index.html');
    await pg.waitForSelector('#policyNotice:not([hidden])', { timeout: 15000 }).catch(() => {});
    const snap = () => pg.evaluate(() => ({ gate: !document.getElementById('consentGate').hidden, bar: !document.getElementById('policyNotice').hidden,
      items: [...document.querySelectorAll('#policyNoticeList li')].length, map: typeof map !== 'undefined' && !!map }));
    const n = {}; n.first = await snap();
    // Jurists (09.12.2026): neaizvērta josla nākamajā atvēršanā joprojām redzama („Kas mainījies” nav aizvēršana)
    await pg.click('#policyNotice [data-act="more"]').catch(() => {});
    await pg.reload(); await pg.waitForSelector('#policyNotice:not([hidden])', { timeout: 15000 }).catch(() => {});
    n.reloadOpen = await snap();
    n.title = await pg.evaluate(() => document.querySelector('#policyNotice .pn-t').textContent);
    await pg.click('#policyNotice [data-act="more"]').catch(() => {});
    n.moreOpen = await pg.evaluate(() => !document.getElementById('policyNoticeMore').hidden);
    await pg.click('#policyNotice [data-act="ok"]').catch(() => {}); await pg.waitForTimeout(200);
    n.afterOk = await snap();
    await pg.reload(); await pg.waitForTimeout(2500);
    n.reload = await snap();
    res.notice = n;
    await ctx7.close(); }
  // A2: īsā kartīte — telefonā (390×844) bez ritināšanas; pilnais teksts zem „Lasīt vairāk” (aizvērts); viens logs, nevis divi
  { const c = await browser.newContext({ timezoneId: 'Europe/Riga', serviceWorkers: 'block', viewport: { width: 390, height: 844 }, locale: 'lv-LV' });
    await c.route('**/*', routeAll);
    const pg = await c.newPage();
    await pg.goto('https://app.test/index.html');
    await pg.waitForSelector('#consentGate:not([hidden])', { timeout: 15000 }).catch(() => {});
    await pg.waitForTimeout(800);
    // 25.12.2026: piekrišanas plūsma — 1. lapa: „Īsumā” (4 rindas), saites, valoda; poga apakšā redzama; viens logs (nav atsevišķa valodas loga)
    res.a2 = await pg.evaluate(() => { const card = document.querySelector('#consentGate [data-step="ask"]'), bar = card.querySelector('.cg-bar').getBoundingClientRect();
      return { lang: !!document.getElementById('langGate'), barIn: bar.bottom <= innerHeight + 0.5 && bar.top >= 0, vh: window.innerHeight,
        short: card.querySelectorAll('.cg-tldr li').length, links: card.querySelectorAll('.consent-links a').length,
        pressed: (card.querySelector('.consent-lang-opt[aria-pressed="true"]') || {}).dataset?.lang || null }; });
    await pg.evaluate(() => { const s = document.querySelector('#consentGate [data-step="ask"] .cg-scroll'); s.scrollTop = s.scrollHeight; }); await pg.waitForTimeout(300);
    await pg.click('#consentGate [data-act="accept"]').catch(() => {}); await pg.waitForTimeout(800);
    res.a2.p2 = await pg.evaluate(() => !document.querySelector('#consentGate [data-step="features"]').hidden);
    await pg.click('#consentGate [data-act="no"]').catch(() => {}); await pg.waitForTimeout(2800);
    res.a2.after = await pg.evaluate(() => ({ lang: localStorage.getItem('cz.lang'), langGate: !!document.getElementById('langGate'), consent: !!localStorage.getItem('cz.consent'), gate: !document.getElementById('consentGate').hidden }));
    await c.close(); }
  // A1: bojāts / svešs piekrišanas ieraksts (piem. cita lietotne tajā pašā adresē) un jauns lietotājs → parasts sveiciens
  res.a1 = {};
  for (const [k, v] of [['jauns', null], ['bojāts', '{"x":1}'], ['svešs', '"ok"'], ['nav JSON', 'yes']]) {
    const c = await browser.newContext({ timezoneId: 'Europe/Riga', serviceWorkers: 'block', viewport: { width: 390, height: 844 } });
    await c.addInitScript(v => { try { if (v != null) localStorage.setItem('cz.consent', v); localStorage.setItem('cz.lang', 'lv'); } catch (e) {} }, v);
    await c.route('**/*', routeAll);
    const pg = await c.newPage();
    await pg.goto('https://app.test/index.html');
    await pg.waitForSelector('#consentGate:not([hidden])', { timeout: 15000 }).catch(() => {});
    res.a1[k] = await pg.evaluate(() => ({ gate: !document.getElementById('consentGate').hidden, upd: !document.getElementById('consentUpdated').hidden,
      list: !document.getElementById('consentChanges').hidden }));
    await c.close();
  }
  // B20: valodas — jauns lietotājs ar angļu pārlūku: izvēles logs (virs piekrišanas, iepriekš atzīmēta „English”);
  // „Русский” → lapa pārlādējas krieviski; piekrišana, iestatījumi, „Kopā”, „Garāža” — bez latviešu teksta; ?lang=en.
  { const ctx4 = await browser.newContext({ timezoneId: 'Europe/Riga', serviceWorkers: 'block', viewport: { width: 420, height: 860 }, locale: 'en-US',
      geolocation: { latitude: 56.95, longitude: 24.11 }, permissions: ['geolocation'] });
    await ctx4.route('**/*', routeAll);
    const pg = await ctx4.newPage(); const errs = [];
    pg.on('pageerror', e => errs.push(String(e && e.message || e).slice(0, 200)));
    const L = { errs };
    await pg.goto('https://app.test/index.html');
    // A2: valodas izvēle ir piekrišanas logā (atsevišķa valodas loga vairs nav)
    await pg.waitForSelector('#consentGate:not([hidden])', { timeout: 15000 }).catch(() => {});
    L.first = await pg.evaluate(() => { const c = document.getElementById('consentGate'), p = c.querySelector('.consent-lang-opt[aria-pressed="true"]');
      return { gate: !!document.getElementById('langGate'), consent: !c.hidden, pressed: p && p.dataset.lang, lang: document.documentElement.lang,
        consentTitle: document.getElementById('consentTitle').textContent }; });
    // Valodas pogas saņem pieskārienus (nekas tās neaizsedz, nav „inert”)
    L.reopen = await pg.evaluate(() => {
      const b = document.querySelector('#consentGate .consent-lang-opt[data-lang="ru"]'), r = b && b.getBoundingClientRect();
      const top = r && document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      return { inert: b ? !!b.closest('[inert]') : null, hidden: null, hit: !!(top && b.contains(top)), h: r ? Math.round(r.height) : 0 };
    });
    await Promise.all([pg.waitForEvent('load', { timeout: 15000 }).catch(() => {}), pg.click('#consentGate .consent-lang-opt[data-lang="ru"]', { timeout: 5000 }).catch(() => {})]);
    await pg.waitForFunction(() => document.documentElement.lang === 'ru' && document.documentElement.style.visibility !== 'hidden' && !document.getElementById('consentGate').hidden, null, { timeout: 15000 }).catch(() => {});
    L.ru = await pg.evaluate(() => ({ gate: !!document.getElementById('langGate'), lang: document.documentElement.lang, saved: localStorage.getItem('cz.lang'),
      consentTitle: document.getElementById('consentTitle').textContent, privacy: document.querySelector('#consentGate a[href*="privacy"]').getAttribute('href'),
      sel: document.getElementById('langSelect').value }));
    await pg.evaluate(() => { const s = document.querySelector('#consentGate [data-step="ask"] .cg-scroll'); s.scrollTop = s.scrollHeight; }); await pg.waitForTimeout(300);
    await pg.click('#consentGate [data-act="accept"]').catch(() => {}); await pg.waitForTimeout(800);
    L.p2 = await pg.evaluate(() => (document.querySelector('#consentGate [data-step="features"] h1') || {}).textContent);   // 2. lapa krieviski
    await pg.click('#consentGate [data-act="no"]').catch(() => {}); await pg.waitForTimeout(2800);
    const lvLeft = () => pg.evaluate(() => {
      const LV = /[āčēģīķļņšūžĀČĒĢĪĶĻŅŠŪŽ]/, OK = /Ceļa Zīmes|Ričards Liepa|Brīvības iela|Latviešu/;
      const out = new Set();
      const tw = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let n = tw.nextNode(); n; n = tw.nextNode()) {
        const el = n.parentElement;
        if (!el || el.closest('[data-noi18n],script,style,svg,.maplibregl-ctrl-attrib')) continue;
        if (LV.test(n.nodeValue) && !OK.test(n.nodeValue)) out.add(n.nodeValue.trim().slice(0, 90));
      }
      for (const e of document.querySelectorAll('[title],[aria-label],[placeholder],[alt]')) {
        if (e.closest('[data-noi18n]')) continue;
        for (const a of ['title', 'aria-label', 'placeholder', 'alt']) { const v = e.getAttribute(a); if (v && LV.test(v) && !OK.test(v)) out.add(a + ': ' + v.slice(0, 80)); }
      }
      return [...out];
    });
    L.left = {};
    L.left.start = await lvLeft();
    await pg.click('#menuBtn').catch(() => {}); await pg.waitForTimeout(400); L.left.menu = await lvLeft();
    await pg.click('#settingsBtn').catch(() => {}); await pg.waitForTimeout(500); L.left.settings = await lvLeft();
    await pg.keyboard.press('Escape'); await pg.waitForTimeout(300);
    await pg.waitForFunction(() => typeof CZ_LAZY !== 'undefined' && CZ_LAZY.done.has('rides-ui.js') && CZ_LAZY.done.has('garage.js'), null, { timeout: 20000 }).catch(() => {});
    await pg.click('#ridesBtn').catch(() => {}); await pg.waitForTimeout(1500); L.left.rides = await lvLeft();
    await pg.keyboard.press('Escape'); await pg.waitForTimeout(300);
    await pg.click('#garageBtn').catch(() => {}); await pg.waitForTimeout(1200); L.left.garage = await lvLeft();
    await pg.goto('https://app.test/index.html?lang=en');
    await pg.waitForFunction(() => document.documentElement.lang === 'en' && document.documentElement.style.visibility !== 'hidden', null, { timeout: 15000 }).catch(() => {});
    L.en = await pg.evaluate(() => ({ lang: document.documentElement.lang, saved: localStorage.getItem('cz.lang'), gate: !!document.getElementById('langGate'),
      title: document.getElementById('settingsTitle').textContent, ph: document.getElementById('searchInput').getAttribute('placeholder') }));
    res.i18n = L; await ctx4.close(); }
  fs.writeFileSync(OUT + '.json', JSON.stringify({ res, logs, net: [...net] }, null, 1));
  console.log(JSON.stringify({ res: { ...res, layers: Array.isArray(res.layers) ? res.layers.length : res.layers }, nlogs: logs.length }, null, 1));
  await browser.close();
  // A08: spriedums (GitHub Actions) — kods 1, ja karte neielādējās, kāds solis kļūdījās, XSS izpildījās vai lapā bija kļūda
  const bad = [];
  if (!res.styleLoaded) bad.push('karte neielādējās');
  if (res.xss) bad.push('attribution XSS izpildījās');
  const want = (fs.readFileSync(path.join(ROOT, 'maplibre-load.js'), 'utf8').match(/vendor\/maplibre-gl-(\d+\.\d+\.\d+)\/maplibre-gl\.mjs/) || [])[1];
  if (!want) bad.push('maplibre-load.js: nav atrasta MapLibre versija');
  if (want && res.version !== want) bad.push('MapLibre versija ' + res.version + ', gaidīta ' + want);
  for (const [k, v] of Object.entries({ ...res.steps, ...(res.app || {}) })) if (typeof v === 'string' && v.startsWith('ERR')) bad.push(k + ': ' + v);
  for (const k of ['popup', 'routeAfterStyle', 'crossImg']) if (res.app && res.app[k] !== 'true') bad.push(k + ': ' + (res.app && res.app[k]));
  if (res.app && res.app.crossPulse !== '1/true/0') bad.push('gājēju pārejas gredzeni: ' + (res.app && res.app.crossPulse));
  if (res.app && res.app.tz !== 'function/Europe/Stockholm/America/New_York') bad.push('laika joslas pēc vietas (tz-lookup) lapā: ' + (res.app && res.app.tz));
  { const [la, lo] = String(res.z2 || '').split(',').map(Number); if (!(la > 25 && la < 45 && lo > 125 && lo < 150)) bad.push('Z2: bez GPS Tokijas laika joslā karte nav pie Japānas: ' + res.z2); }
  if (res.app && res.app.k5 !== 'false/false/true/true') bad.push('K5: radaru / policijas brīdinājumi pēc valsts likuma lapā: ' + (res.app && res.app.k5));
  if (res.app && res.app.country !== 'GB/left/mph/verified') bad.push('valsts pēc koordinātām lapā (data/borders.json, country.js): ' + (res.app && res.app.country));
  if (res.app && res.app.cardCollapse !== 'true/true/true/true') bad.push('maršruta kartītes saraušana / spidometrs meklējot: ' + (res.app && res.app.cardCollapse));
  if (res.app && res.app.parkCollapse !== 'true/true') bad.push('stāvēšanas paneļa saraušana: ' + (res.app && res.app.parkCollapse));
  if (res.app && res.app.turnArrow !== 'true/true/true') bad.push('pagrieziena bulta: ' + (res.app && res.app.turnArrow));
  if (res.app && !/alert:police/.test(res.app.alertImg || '')) bad.push('brīdinājuma ikona netika uzzīmēta — ' + res.app.alertDiag);
  if (!Array.isArray(res.layers) || res.layers.length < 10) bad.push('par maz slāņu: ' + JSON.stringify(res.layers).slice(0, 80));
  for (const l of logs) if (l.startsWith('PAGEERROR')) bad.push(l.slice(0, 200));
  // A10
  if (res.csp.length) bad.push('CSP pārkāpumi: ' + res.csp.slice(0, 5).join(' | '));
  for (const l of logs) if (/Content Security Policy/i.test(l)) bad.push('CSP konsolē: ' + l.slice(0, 200));
  if (!res.worker.length) bad.push('kartes worker netika ielādēts no lapas adreses (vendor/)');
  if (!res.net || !res.net.on || !res.net.hosts.some(x => /^app\.test:\d+/.test(x))) bad.push('netguard.js nav ieslēgts / neskaita pieprasījumus: ' + JSON.stringify(res.net));
  for (const [p, r] of Object.entries(res.pages)) {
    if (r.csp.length) bad.push(p + ': CSP pārkāpumi: ' + r.csp.slice(0, 3).join(' | '));
    if (r.errs.length) bad.push(p + ': ' + r.errs[0]);
  }
  if (res.framed !== 'none') bad.push('lapa svešā rāmī ir redzama (display: ' + res.framed + ')');
  // A12
  const A = res.a11y || {};
  for (const [sheet, btn, modal] of [['menuDrawer', 'menuBtn', true], ['reportSheet', 'reportBtn', true], ['parkSheet', 'parkBtn', false]]) {
    const r = A[sheet] || {};
    if (!r.opened || !r.opened.open || !r.opened.inside) bad.push(sheet + ': atverot fokuss nav panelī (' + JSON.stringify(r.opened) + ')');
    if (r.opened && r.opened.role !== 'dialog') bad.push(sheet + ': nav role="dialog"');
    if (modal && r.opened && (r.opened.modal !== 'true' || r.opened.mapHidden !== 'true')) bad.push(sheet + ': modālam fons nav paslēpts / nav aria-modal');
    if (!modal && r.opened && (r.opened.modal || r.opened.mapHidden)) bad.push(sheet + ': ne-modālam panelim fons paslēpts');
    if (r.expanded !== 'true' || r.closedExpanded !== 'false') bad.push(sheet + ': aria-expanded ' + r.expanded + ' → ' + r.closedExpanded);
    if (modal && r.tabOut) bad.push(sheet + ': Tab izgāja no paneļa ' + r.tabOut + ' reizes');
    if (!r.closed || r.closed.open || r.closed.active !== btn || r.closed.mapHidden) bad.push(sheet + ': Esc → ' + JSON.stringify(r.closed));
  }
  if (A.mouse !== 'menuBtn') bad.push('ar peli atvērts panelis: fokuss pēc Esc uz ' + A.mouse);
  { const S = A.settings || {};
    if (!S.opened || !S.opened.open || !S.opened.inside || S.drawer !== true) bad.push('iestatījumi caur ☰: ' + JSON.stringify(S));
    if (!S.sub || S.sub.t !== 'Kartes attēlojums' || !S.sub.back || !S.sub.theme || S.main !== 'Iestatījumi') bad.push('iestatījumu apakšlapa: ' + JSON.stringify(S));
    if (!S.closed || S.closed.open || S.closed.active !== 'menuBtn') bad.push('iestatījumi Esc → ' + JSON.stringify(S.closed)); }
  { const T = res.theme || {};
    if (!T.dark || T.dark.attr !== 'dark' || T.dark.basemap !== 'dark' || T.dark.bg !== 'rgb(15, 22, 33)' || T.dark.meta !== '#0f1621') bad.push('tumšais režīms: ' + JSON.stringify(T.dark));
    if (!T.light || T.light.attr !== 'light' || T.light.basemap !== 'light' || T.light.bg !== 'rgb(238, 241, 245)') bad.push('gaišais režīms: ' + JSON.stringify(T.light));
    if (T.autoPref !== 'auto') bad.push('tumšā režīma izvēle: ' + T.autoPref); }
  if (!A.garageDlg || !A.garageDlg.inside || !A.garageDlg.closeInert || !A.garageDlg.mapInert) bad.push('Garāžas dialogs: ' + JSON.stringify(A.garageDlg));
  if (!A.garageDlgClosed || !A.garageDlgClosed.dlg || A.garageDlgClosed.sheet || A.garageDlgClosed.active !== 'a12Buy' || A.garageDlgClosed.inert) bad.push('Garāžas dialogs aizverot: ' + JSON.stringify(A.garageDlgClosed));
  if (!A.garageClosed || !A.garageClosed.sheet || A.garageClosed.active !== 'garageBtn') bad.push('Garāža aizverot: ' + JSON.stringify(A.garageClosed));
  const C = A.consent || {};
  if (!C.start || !C.start.open || !C.start.inside || !C.start.mapInert) bad.push('piekrišana: ' + JSON.stringify(C.start));
  if (!C.esc || !C.esc.open) bad.push('piekrišana aizvērās ar Esc');
  if (!C.declined || !C.declined.inside) bad.push('piekrišana „Nepiekrītu”: fokuss pazuda ' + JSON.stringify(C.declined));
  if (!C.afterBack || !C.afterBack.inside) bad.push('piekrišana „Pārskatīt vēlreiz”: fokuss pazuda ' + JSON.stringify(C.afterBack));
  if (!C.page2 || !C.page2.open || !C.page2.inside || !C.page2.mapInert) bad.push('piekrišana — 2. lapa: ' + JSON.stringify(C.page2));
  if (!C.accepted || C.accepted.open || C.accepted.mapInert) bad.push('piekrišana pēc „Nē, paldies” un „Gatavs”: ' + JSON.stringify(C.accepted));
  if (C.errs && C.errs.length) bad.push('piekrišanas lapā kļūda: ' + C.errs[0]);
  for (const n of net) if (/^404 /.test(n) && !/favicon/.test(n)) bad.push('trūkst faila: ' + n.slice(4));
  // B16
  if (!res.redirect || res.redirect.url !== 'https://app.test/?code=abc#tok=1' || !res.redirect.app) bad.push('index-gl.html pāradresācija: ' + JSON.stringify(res.redirect));
  // B15
  const LZ = res.lazy || {};
  if (!LZ.queue || LZ.queue.length < 9 || LZ.done.length !== LZ.queue.length || LZ.failed.length) bad.push('vēlā ielāde: ' + JSON.stringify(LZ));
  if (!LZ.rides || !LZ.garage || !LZ.presence) bad.push('vēlā ielāde: init nav izsaukts ' + JSON.stringify(LZ));
  const E = res.lazyEarly || {};
  if (!E.before || E.before.loaded || E.before.open || !E.pending || !E.pending.pending || E.pending.open || !E.after || !E.after.loaded || !E.after.open)
    bad.push('„Kopā” pirms ielādes: ' + JSON.stringify(E));
  if (E.errs && E.errs.length) bad.push('vēlā ielāde (lēns tīkls): ' + E.errs[0]);
  // B21
  const TG = res.targets || {};
  if (!TG.attribLinks || !TG.attribLinks.length || TG.attribLinks.some(h => h < 24)) bad.push('kartes atsauču saites < 24 px: ' + JSON.stringify(TG.attribLinks));
  for (const k of ['main', 'menu', 'settings']) if (!TG[k] || TG[k].length) bad.push('mazi pieskāriena laukumi (' + k + '): ' + JSON.stringify(TG[k]));
  const NG = TG.noGps || {};
  if (!NG.help || !NG.help.shown || NG.help.h < 24 || NG.help.w < 24) bad.push('„Kā ieslēgt?”: ' + JSON.stringify(NG.help));
  for (const k of ['main', 'report']) if (!NG[k] || NG[k].length) bad.push('mazi pieskāriena laukumi (bez GPS, ' + k + '): ' + JSON.stringify(NG[k]));
  // B23
  { const N = res.notice || {};
    const f = N.first || {}, a = N.afterOk || {}, r = N.reload || {};
    if (f.gate || !f.bar || f.items !== 8 || !f.map || !N.moreOpen) bad.push('Piekrišana: piekrita noteikumiem 2026-12-17, politikai 2026-11-29 → bez loga, josla ar 8 izmaiņām (noteikumi 2026-12-18, 2026-12-22, 2026-12-23; politika 2026-12-17, 2026-12-23 (audits 21.12 Nr. 7), 2026-12-24 (lietotāju vietas), 2026-12-25 (piekrišanas plūsma), 2026-12-26 (darba laiks ārzemju galamērķim)), karte strādā: ' + JSON.stringify(N));
    else if (!(N.reloadOpen || {}).bar) bad.push('Piekrišana: neaizvērta josla nākamajā atvēršanā jārāda vēlreiz: ' + JSON.stringify(N));
    else if (N.title !== 'Atjaunināti noteikumi un privātuma politika') bad.push('Piekrišana: joslas virsraksts (noteikumi un politika): ' + JSON.stringify(N));
    else if (a.bar || r.bar || r.gate) bad.push('Piekrišana: pēc „Sapratu” josla vairs nerādās: ' + JSON.stringify(N));
    else console.log('Piekrišana: josla bez loga, karte strādā; neaizvērta — rādās vēlreiz; pēc „Sapratu” — pazūd');
  }
  { const P = res.policyUpd || {};   // sarakstā tik izmaiņu, cik kopš tās versijas (līdz 6)
    if (!P.gate || !P.upd || !P.list || P.want < 3 || P.list.length !== P.want || !P.list.every(t => t.length > 10)) bad.push('piekrišanas logs pēc politikas izmaiņām (kas mainījies): ' + JSON.stringify(P)); }
  // B4
  { const B = res.b4 || {};
    if (typeof B === 'string' || !B.a || !/approx/.test(B.a.cls) || !/≈/.test(B.a.after) || B.a.border !== 'dashed'
      || !/verified/.test(B.v.cls) || !/✓/.test(B.v.after) || /approx|verified/.test(B.n.cls) || !/^(none|normal)$/.test(B.n.after)
      || typeof B.tapStop !== 'string' || !/^≈ 50 km\/h — Aptuveni: apdzīvotā vietā — likumā noteiktais \(CSN 101\); zīme nav zināma$/.test(B.tapStop) || B.tapDrive !== false)
      bad.push('B4 ātruma zīmes uzticamība: ' + JSON.stringify(B)); }
  // V13
  { const V = res.v13 || {};
    if (typeof V === 'string' || !(+V.txt >= 44 && +V.txt <= 50) || V.approx !== true || !/speed-approx/.test(V.cls) || /\bover\b/.test(V.cls)
      || !/aptuveni/.test(V.label || '') || !/≈/.test(V.before || '') || !V.dev || V.dev.txt !== '43' || V.dev.approx !== false || /speed-approx/.test(V.dev.cls))
      bad.push('V13 ātrums bez GPS ātruma: ' + JSON.stringify(V)); }
  // B3
  { const B = res.b3 || {};
    if (B.hasC === false) {   // zars bez consents.js (#7 ķēde vēl nav main): B3 nejautā vispār
      if (!B.init || B.noModuleAsked !== false || B.anonAsked !== false) bad.push('B3 bez piekrišanu moduļa — nedrīkst jautāt: ' + JSON.stringify(B));
    } else
    if (typeof B === 'string' || !B.init || B.after5s || B.useCard !== 'Piekrītu un nosūtīt' || B.sentBeforeConsent !== 0 || B.consent !== true || !B.after11s || !B.box || !B.movingHidden || !B.sent || B.sent.length !== 1
      || B.sent[0].k !== 'm:998877665544' || B.sent[0].v !== 'no' || B.sent[0].speed !== 0 || !B.hiddenFlag || B.hideOnMap !== true
      || B.anonAsked !== false || B.sent[0].safety !== false || B.safetyHidden !== false || B.safetyFlag !== true)
      bad.push('B3 zīmes pārbaude: ' + JSON.stringify(B)); }
  // A4
  { const A = res.a4 || {};
    if (typeof A === 'string' || A.done !== '5695:2410,5695:2411' || !(A.added >= 1) || !A.loaded || !A.way || !A.cached || A.stale !== true || !/rādu saglabātās/.test(A.staleMsg)
      || A.none !== false || !/pagaidām nav/.test(A.noneMsg) || !/nospied „Meklēt”/.test(A.typing) || !/pamēģini pēc brīža/.test(A.all) || !/Nekas netika atrasts/.test(A.empty))
      bad.push('A4 bez Overpass: ' + JSON.stringify(A)); }
  // A2
  { const A = res.a2 || {};
    if (A.lang || !A.barIn || A.short !== 4 || A.links !== 2 || A.pressed !== 'lv' || !A.p2
      || !A.after || A.after.lang !== 'lv' || A.after.langGate || !A.after.consent || A.after.gate) bad.push('A2 piekrišanas plūsma (1. lapa „Īsumā”, 2. lapa, „Gatavs”): ' + JSON.stringify(A)); }
  // A1
  for (const [k, v] of Object.entries(res.a1 || {})) if (!v || !v.gate || v.upd || v.list) bad.push('A1 piekrišanas logs (' + k + '): jāredz parasts sveiciens ' + JSON.stringify(v));
  if (!res.a1 || Object.keys(res.a1).length !== 4) bad.push('A1: nav pārbaudīts');
  // B20
  const I = res.i18n || {};
  if (!I.first || I.first.gate || !I.first.consent || I.first.pressed !== 'en' || I.first.lang !== 'en' || I.first.consentTitle !== 'Welcome to Ceļa Zīmes')
    bad.push('valodas izvēle (pirmā atvēršana): ' + JSON.stringify(I.first));
  if (!I.reopen || I.reopen.inert !== false || !I.reopen.hit || I.reopen.h < 44) bad.push('valodas pogas piekrišanas logā nereaģē / par mazām: ' + JSON.stringify(I.reopen));
  if (!I.ru || I.ru.gate || I.ru.lang !== 'ru' || I.ru.saved !== 'ru' || I.ru.sel !== 'ru' || I.ru.consentTitle !== 'Добро пожаловать в Ceļa Zīmes' || I.ru.privacy !== 'privacy-ru.html')
    bad.push('„Русский”: ' + JSON.stringify(I.ru));
  if (I.p2 !== 'Функции сообщества') bad.push('2. lapa krieviski: ' + JSON.stringify(I.p2));
  for (const [k, v] of Object.entries(I.left || {})) if (v.length) bad.push('krieviski, bet latviešu teksts (' + k + '): ' + v.slice(0, 6).join(' | '));
  if (!I.en || I.en.lang !== 'en' || I.en.saved !== 'en' || I.en.gate || I.en.title !== 'Settings' || I.en.ph !== 'Where to? Enter a destination') bad.push('?lang=en: ' + JSON.stringify(I.en));
  if (I.errs && I.errs.length) bad.push('valodas (B20) lapā kļūda: ' + I.errs[0]);
  for (const p of ['privacy-en.html', 'terms-en.html', 'privacy-ru.html', 'terms-ru.html']) {
    const r = res.pages && res.pages[p];
    if (!r || r.csp.length || r.errs.length || !/Ceļa Zīmes/.test(r.title)) bad.push(p + ': ' + JSON.stringify(r));
  }
  if (bad.length) { console.error('KARTES TESTS NEIZDEVĀS:\n  ' + bad.join('\n  ')); process.exit(1); }
  console.log('Kartes tests: viss kārtībā (MapLibre ' + res.version + ')');
})().catch(e => { console.error(e); process.exit(1); });
