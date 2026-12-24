// 08.12.2026: galamērķa meklēšana pārlūkā (Playwright, Chromium) — kā lielajās navigācijas lietotnēs.
//   1) Rakstot ieteikumi parādās pēc ≥ 3 burtiem, ar ~300 ms aizturi (nevis pieprasījums pie katra burta).
//   2) Viens „Meklēt” (Enter) uzreiz parāda rezultātus — arī ar kompozīciju (iPhone LV / RU tastatūra: keydown 229 +
//      compositionend), nevajag otro spiedienu.
//   3) Pieskāriens rezultātam → uzreiz maršruta kartīte.
//   4) Photon neatbild: rakstot — norāde (Nominatim netiek jautāts); viens „Meklēt” → Nominatim saraksts ~2 s laikā.
//   4b) „Meklēt” pēc ieteikumiem kirilicā — Nominatim vienreiz; Photon atbildēja, Nominatim karājas — saraksts ≤ ~3 s.
//   5) V1 (audits 09.12): VISI serveri „karājas” — uzreiz „Meklē…”, kļūdas ziņa ≤ 10 s (meklēšana) un ≤ 10 s (maršruts).
//   6) Meklēšana 3 (24.12.2026): vieta no mūsu nakts datiem (names_*.json) saraksta augšā, ja Photon to nedod.
//   8) Meklēšanas 2. slānis: Overture vieta augšā, ja Photon nedod derīgu; nerādās, ja Photon dod tieši to.
//   7) Meklēšana 5: kategorijas vaicājums („aptieka tuvumā”) → rinda „Atrast tuvumā”, pieskāriens atver aptiekas tuvumā.
// Photon un OSRM atbildes — testa (tīkls bloķēts). Lietošana: node tests/search-smoke.js <repo mape> <izvades prefikss>
const { chromium } = require('playwright');
const { guardedLaunch } = require('./prod-guard.js');   // 17.12: produkcijas datubāze bloķēta
const fs = require('fs'), path = require('path');
const ARGS = process.argv.slice(2);
const ROOT = ARGS[0], OUT = ARGS[1] || '/tmp/search-smoke';
const STYLE = { version: 8, sources: {}, layers: [{ id: 'background', type: 'background', paint: { 'background-color': '#dde' } }] };
const mime = f => f.endsWith('.js') || f.endsWith('.mjs') ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : f.endsWith('.html') ? 'text/html' : f.endsWith('.json') ? 'application/json' : f.endsWith('.svg') ? 'image/svg+xml' : f.endsWith('.png') ? 'image/png' : 'application/octet-stream';
const PHOTON = q => ({ type: 'FeatureCollection', features: [
  { type: 'Feature', geometry: { type: 'Point', coordinates: [24.1205, 56.9572] }, properties: { name: 'Brīvības iela 10', street: 'Brīvības iela', housenumber: '10', city: 'Rīga', country: 'Latvija', osm_key: 'place', osm_value: 'house', q } },
  { type: 'Feature', geometry: { type: 'Point', coordinates: [24.1305, 56.9612] }, properties: { name: 'Brīvības gatve 100', city: 'Rīga', country: 'Latvija', osm_key: 'place', osm_value: 'house' } }] });
const OSRM = () => {
  const a = [24.10, 56.95], b = [24.1205, 56.9572];
  return { code: 'Ok', routes: [{ distance: 1500, duration: 240, legs: [{ steps: [
    { geometry: { coordinates: [a, [24.11, 56.953], b] }, maneuver: { type: 'depart', location: a, bearing_after: 60 }, distance: 1500, duration: 240, name: 'Brīvības iela' },
    { geometry: { coordinates: [b, b] }, maneuver: { type: 'arrive', location: b }, distance: 0, duration: 0, name: '' }] }] }] };
};

(async () => {
  const browser = await guardedLaunch(chromium, { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = await browser.newContext({ timezoneId: 'Europe/Riga', serviceWorkers: 'block', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true,
  });
  const authSrc = fs.readFileSync(path.join(ROOT, 'auth.js'), 'utf8');
  const v = { terms: (authSrc.match(/CZ_TERMS_VERSION = '([^']+)'/) || [])[1], privacy: (authSrc.match(/CZ_PRIVACY_VERSION = '([^']+)'/) || [])[1] };
  await ctx.addInitScript(v => { try { localStorage.setItem('cz.consent', JSON.stringify({ terms: v.terms, privacy: v.privacy, at: 'x' })); localStorage.setItem('cz.lang', 'lv'); localStorage.setItem('cz.traffic.share', 'no'); } catch (e) {} }, v);
  const photonQs = [], nomQs = [];
  let osrmN = 0;
  await ctx.route('**/*', route => {
    const u = new URL(route.request().url());
    const cors = { 'access-control-allow-origin': '*', 'content-type': 'application/json' };
    if (u.hostname === 'app.test') {
      const f = path.join(path.resolve(ROOT), decodeURIComponent(u.pathname));
      if (f.startsWith(path.resolve(ROOT)) && fs.existsSync(f) && fs.statSync(f).isFile()) return route.fulfill({ status: 200, body: fs.readFileSync(f), headers: { 'content-type': mime(f) } });
      return route.fulfill({ status: 404, body: 'nf' });
    }
    if (u.hostname === 'tiles.openfreemap.org' && u.pathname.startsWith('/styles/')) return route.fulfill({ status: 200, body: JSON.stringify(STYLE), headers: cors });
    if (u.hostname === 'photon.komoot.io') {
      const q = u.searchParams.get('q'); photonQs.push(q);
      if (global.PHOTON_DOWN) return new Promise(r => setTimeout(r, 12000)).then(() => route.abort().catch(() => {}));   // neatbild vispār
      return route.fulfill({ status: 200, body: JSON.stringify(PHOTON(q)), headers: cors });
    }
    if (u.hostname === 'nominatim.openstreetmap.org' && global.NOM_DOWN) { nomQs.push({ q: u.searchParams.get('q'), t: Date.now() });
      return new Promise(r => setTimeout(r, 25000)).then(() => route.abort().catch(() => {})); }
    if (/\/route\/v1\/driving\//.test(u.pathname) && global.OSRM_DOWN) return new Promise(r => setTimeout(r, 25000)).then(() => route.abort().catch(() => {}));
    if (u.hostname === 'nominatim.openstreetmap.org') { nomQs.push({ q: u.searchParams.get('q'), t: Date.now() });
      return route.fulfill({ status: 200, body: JSON.stringify([
        { display_name: 'Brīvības iela 10, Centrs, Rīga, Latvija', lat: '56.9572', lon: '24.1205' },
        { display_name: 'Brīvības gatve 10, Rīga, Latvija', lat: '56.9612', lon: '24.1305' },
        { display_name: 'Brīvības iela 10, Ogre, Latvija', lat: '56.8162', lon: '24.6040' }]), headers: cors }); }
    if (/\/route\/v1\/driving\//.test(u.pathname)) { osrmN++; return route.fulfill({ status: 200, body: JSON.stringify(OSRM()), headers: cors }); }
    return route.fulfill({ status: 503, body: '', headers: cors });
  });
  const page = await ctx.newPage();
  // 6) Meklēšana 3 (24.12.2026): mūsu nakts dati — nosaukumu rādītājs (data/osm-places/names_*.json) ar vienu vietu Rīgā
  await page.route('**/data/osm-places/index.json*', route => {
    const idx = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'osm-places', 'index.json'), 'utf8'));
    idx.names = ['227_96'];
    return route.fulfill({ status: 200, body: JSON.stringify(idx), headers: { 'content-type': 'application/json' } });
  });
  // 8) Meklēšanas 2. slānis: Overture vietas (data/overture-places) — tikai tukšumiem
  await page.route('**/data/overture-places/index.json*', route => route.fulfill({ status: 200, headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ v: 1, country: 'LV', cell: 0.25, release: '2026-12-16.0', count: 2, names: ['227_96'] }) }));
  await page.route('**/data/overture-places/names_227_96.json', route => route.fulfill({ status: 200, headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ v: 1, rows: [['Milda', 'amenity=restaurant', 56.9468, 24.1105, 'O1', 'Grēcinieku iela 26'], ['Brīvības gatve 100 Bistro', 'amenity=restaurant', 56.9613, 24.1306, 'O2', '']] }) }));
  await page.route('**/data/osm-places/names_227_96.json', route => route.fulfill({ status: 200, headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ v: 1, rows: [['3 Pavāru restorāns', 'food', 56.9473, 24.1065, 'N1', 'Torņa iela 4']] }) }));
  const errs = [];
  page.on('pageerror', e => errs.push(String(e && e.message || e).slice(0, 300)));
  await page.goto('https://app.test/index.html');
  await page.waitForFunction(() => typeof map !== 'undefined' && map && map.isStyleLoaded && map.isStyleLoaded() && typeof czSearchKeys === 'function', null, { timeout: 30000 })
    .catch(async e => { throw new Error('lapa negatavojas: ' + await page.evaluate(() => [typeof map, typeof czSearchKeys, document.readyState].join('/')).catch(x => x.message) + ' ' + errs.join(' | ')); });
  await page.waitForTimeout(800);
  const res = { steps: {} }, S = res.steps;
  const shown = () => page.evaluate(() => !document.getElementById('results').hidden && document.querySelectorAll('#results li button').length);

  // 1) Ieteikumi rakstot: 2 burti — nekas; tālāk ātri — viens pieprasījums pēc aiztures
  await page.click('#searchInput');
  await page.keyboard.type('Br', { delay: 40 });
  await page.waitForTimeout(500);
  S.twoCharsNothing = photonQs.length === 0 && !(await shown());
  await page.keyboard.type('īvības 10', { delay: 40 });
  await page.waitForFunction(() => document.querySelectorAll('#results li button').length > 0, null, { timeout: 5000 }).catch(() => {});
  S.suggestWhileTyping = (await shown()) > 0;
  S.typingRequests = photonQs.length;
  S.debounced = photonQs.length >= 1 && photonQs.length <= 2;

  // 2a) Viens Enter → saraksts (nevis maršruts un nevis otrs spiediens)
  await page.evaluate(() => { document.getElementById('results').hidden = true; });
  const before = photonQs.length;
  await page.keyboard.press('Enter');
  await page.waitForTimeout(400);
  S.oneEnterShows = (await shown()) > 0;
  S.enterNoRoute = await page.evaluate(() => document.getElementById('routeCard').hidden);
  S.enterReusesSuggest = photonQs.length === before;           // tie paši ieteikumi uzreiz, bez jauna pieprasījuma

  // 2b) Kompozīcija (iPhone LV / RU): keydown 229 kompozīcijas laikā, tad compositionend → viens spiediens pietiek
  await page.evaluate(() => { const i = document.getElementById('searchInput'); i.focus(); i.value = 'Brīvības gatve'; document.getElementById('results').hidden = true; });
  const b2 = photonQs.length;
  await page.evaluate(() => {
    const i = document.getElementById('searchInput');
    i.dispatchEvent(new CompositionEvent('compositionstart', { data: '' }));
    i.value = 'Brīvības gatve 100';
    i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', keyCode: 229, isComposing: true, bubbles: true, cancelable: true }));
    i.dispatchEvent(new CompositionEvent('compositionend', { data: 'gatve 100' }));
  });
  await page.waitForFunction(() => document.querySelectorAll('#results li button').length > 0 && !document.getElementById('results').hidden, null, { timeout: 5000 }).catch(() => {});
  S.composeOnePress = (await shown()) > 0 && photonQs.length === b2 + 1 && photonQs[photonQs.length - 1] === 'Brīvības gatve 100';

  // 3) Pieskāriens rezultātam → maršruta kartīte uzreiz
  const t0 = Date.now();
  await page.tap('#results li button', { timeout: 5000 }).catch(() => {});   // pele / pieskāriens (pointerdown + click)
  await page.waitForFunction(() => !document.getElementById('routeCard').hidden, null, { timeout: 8000 }).catch(() => {});
  S.tapRoute = await page.evaluate(() => !document.getElementById('routeCard').hidden);
  S.tapRouteMs = Date.now() - t0;
  S.osrmCalls = osrmN;
  // 4) Photon neatbild vispār (08.12.2026): rakstot — norāde bez Nominatim; viens „Meklēt” → Nominatim saraksts ≤ ~3 s
  global.PHOTON_DOWN = true;
  await page.evaluate(() => { if (typeof cancelPreview === 'function') cancelPreview(); const i = document.getElementById('searchInput'); i.value = ''; i.focus(); });
  await page.keyboard.type('brivibas 10', { delay: 40 });
  await page.waitForTimeout(3800);
  S.downTypingNoNominatim = nomQs.length === 0;
  S.downTypingHint = await page.evaluate(() => { const r = document.getElementById('results'); return r.hidden ? '' : r.textContent; });
  const tE = Date.now();
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.querySelectorAll('#results li button').length >= 2 && !document.getElementById('results').hidden, null, { timeout: 6000 }).catch(() => {});
  S.downEnterMs = Date.now() - tE;
  S.downEnterList = await page.evaluate(() => document.querySelectorAll('#results li button').length);
  S.downNoErrorText = await page.evaluate(() => !/neatbild|not responding/i.test(document.getElementById('results').textContent));
  S.nominatimCalls = nomQs.length;
  // 4b) Meklēšana 2 (24.12.2026): ieteikumi rakstot (Photon) → „Meklēt” kirilicā jautā Nominatim TIEŠI vienreiz (nevis rāda
  //     tos pašus ieteikumus); otrs „Meklēt” — saraksts no atmiņas. Nominatim karājas, Photon atbildēja → Photon saraksts ≤ ~3 s.
  global.PHOTON_DOWN = false;
  await page.evaluate(() => { if (typeof cancelPreview === 'function') cancelPreview(); photonDownUntil = 0; const i = document.getElementById('searchInput'); i.value = ''; i.focus(); });
  await page.keyboard.type('Юрмала', { delay: 20 });
  await page.waitForFunction(() => document.querySelectorAll('#results li button').length > 0 && !document.getElementById('results').hidden, null, { timeout: 5000 }).catch(() => {});
  await page.waitForTimeout(400);
  const nomCyr = nomQs.length;
  await page.keyboard.press('Enter');
  await page.waitForTimeout(2500);
  S.cyrEnterNominatim = nomQs.length - nomCyr;
  await page.evaluate(() => { const i = document.getElementById('searchInput'); i.focus(); });
  await page.keyboard.press('Enter');
  await page.waitForTimeout(1500);
  S.cyrSecondEnter = nomQs.length - nomCyr;
  global.NOM_DOWN = true;
  await page.evaluate(() => { if (typeof cancelPreview === 'function') cancelPreview(); photonDownUntil = 0; const i = document.getElementById('searchInput'); i.value = ''; i.focus(); });
  await page.keyboard.type('Pāvilosta', { delay: 20 });
  await page.waitForFunction(() => document.querySelectorAll('#results li button').length > 0 && !document.getElementById('results').hidden, null, { timeout: 5000 }).catch(() => {});
  await page.waitForTimeout(400);
  const tF = Date.now();
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.querySelectorAll('#results li button').length > 0 && !/Meklē…/.test(document.getElementById('results').textContent), null, { timeout: 9000 }).catch(() => {});
  S.farNomHangMs = Date.now() - tF;
  global.NOM_DOWN = false; global.PHOTON_DOWN = true;   // 5. solis — kā agrāk (Photon neatbild)
  // 5) V1: visi serveri karājas — „Meklēt”: uzreiz „Meklē…”, tad kļūdas ziņa ≤ ~10 s; maršruts — kļūda ≤ ~10 s
  global.NOM_DOWN = true; global.OSRM_DOWN = true;
  await page.evaluate(() => { if (typeof cancelPreview === 'function') cancelPreview(); const i = document.getElementById('searchInput'); i.value = ''; i.focus(); });
  await page.keyboard.type('Elizabetes 3', { delay: 20 });
  await page.evaluate(() => { clearTimeout(searchTimer); searchSeq++; photonDownUntil = 0; document.getElementById('results').hidden = true; });
  const tH = Date.now();
  await page.keyboard.press('Enter');
  await page.waitForTimeout(400);
  S.hangSearching = await page.evaluate(() => { const r = document.getElementById('results'); return !r.hidden && /Meklē…/.test(r.textContent); });
  await page.waitForFunction(() => /neatbild/.test(document.getElementById('results').textContent), null, { timeout: 14000 }).catch(() => {});
  S.hangSearchMs = Date.now() - tH;
  S.hangSearchMsg = await page.evaluate(() => /Meklēšanas serveri šobrīd neatbild/.test(document.getElementById('results').textContent));
  const tR = Date.now();
  await page.evaluate(() => { cancelPreview && cancelPreview(); selectDestination({ name: 'Tests', sub: '', lat: 56.96, lng: 24.13 }); });
  await page.waitForTimeout(600);
  S.hangRouteBusy = await page.evaluate(() => document.getElementById('loader').classList.contains('show') && /maršrutu/.test(document.getElementById('loaderText').textContent));
  await page.waitForFunction(() => !document.getElementById('loader').classList.contains('show'), null, { timeout: 14000 }).catch(() => {});
  S.hangRouteMs = Date.now() - tR;
  S.inputAttrs = await page.evaluate(() => { const i = document.getElementById('searchInput'); return [i.getAttribute('autocorrect'), i.getAttribute('autocapitalize'), i.getAttribute('spellcheck')].join(','); });
  // 6) Nakts dati: Photon atdod ko citu, „3 Pavāru restorāns” no names_*.json — saraksta augšā (rakstot, bez Nominatim)
  global.PHOTON_DOWN = false; global.NOM_DOWN = false; global.OSRM_DOWN = false;
  await page.evaluate(() => { if (typeof cancelPreview === 'function') cancelPreview(); photonDownUntil = 0; const i = document.getElementById('searchInput'); i.value = ''; i.focus(); });
  await page.waitForTimeout(300);
  const nomBefore = nomQs.length;
  await page.keyboard.type('3 pavāri', { delay: 20 });
  await page.waitForFunction(() => /Pavāru/.test(document.getElementById('results').textContent), null, { timeout: 6000 }).catch(() => {});
  S.localFirst = await page.evaluate(() => { const b = document.querySelector('#results li button'); return b ? b.textContent : ''; });
  S.localNoNominatim = nomQs.length === nomBefore;
  // 7) Meklēšana 5: „aptieka tuvumā” — augšā rinda „Aptiekas · Atrast tuvumā”; pieskāriens → „Atrast tuvumā” ar aptiekām
  await page.evaluate(() => { if (typeof cancelPreview === 'function') cancelPreview(); const i = document.getElementById('searchInput'); i.value = ''; i.focus(); });
  await page.waitForTimeout(300);
  await page.keyboard.type('aptieka tuvumā', { delay: 20 });
  await page.waitForFunction(() => document.querySelector('#results li button.r-cat'), null, { timeout: 6000 }).catch(() => {});
  S.catRow = await page.evaluate(() => { const b = document.querySelector('#results li button'); return b ? b.className + ':' + b.textContent : ''; });
  await page.screenshot({ path: OUT + '-cat.png' });
  // (5. soļa maršruta kļūdas paziņojums vēl var būt virs saraksta — pieskāriena mehānika pārbaudīta 3. solī)
  await page.evaluate(() => { const b = document.querySelector('#results li button.r-cat'); if (b) b.click(); });
  await page.waitForTimeout(500);
  S.catOpens = await page.evaluate(() => !document.getElementById('placesSheet').hidden && document.getElementById('placesTitle').textContent === 'Aptiekas'
    && !document.getElementById('placeResults').hidden && document.getElementById('results').hidden);
  await page.evaluate(() => { if (typeof closePlaces === 'function') closePlaces(); });
  // 8) Overture: „Milda restorāns” — Photon nedod neko derīgu → Overture „Milda” augšā; „Brīvības gatve 100” — Photon dod
  //    tieši to → Overture „… Bistro” NEPARĀDĀS
  for (const [q, key] of [['Milda restorāns', 'ovFirst'], ['Brīvības gatve 100', 'ovNoFill']]) {
    await page.evaluate(() => { if (typeof cancelPreview === 'function') cancelPreview(); photonDownUntil = 0; const i = document.getElementById('searchInput'); i.value = ''; i.focus(); });
    await page.waitForTimeout(300);
    await page.keyboard.type(q, { delay: 20 });
    await page.waitForFunction(() => document.querySelectorAll('#results li button').length > 0 && !document.getElementById('results').hidden, null, { timeout: 6000 }).catch(() => {});
    await page.waitForTimeout(600);
    S[key] = await page.evaluate(() => [...document.querySelectorAll('#results li button')].map(b => b.textContent));
  }
  res.errors = errs;
  await page.screenshot({ path: OUT + '.png' });
  await browser.close();
  fs.writeFileSync(OUT + '.json', JSON.stringify(res, null, 1));
  const ok = S.twoCharsNothing && S.suggestWhileTyping && S.debounced && S.oneEnterShows && S.enterNoRoute && S.enterReusesSuggest && S.composeOnePress
    && S.tapRoute && S.tapRouteMs < 3000 && S.inputAttrs === 'off,off,false'
    && S.downTypingNoNominatim && /Meklēt/.test(S.downTypingHint) && !/neatbild/.test(S.downTypingHint) && S.downEnterList >= 3 && S.downEnterMs < 4000 && S.downNoErrorText && S.nominatimCalls === 1
    && S.hangSearching && S.hangSearchMsg && S.hangSearchMs <= 10800 && S.hangRouteBusy && S.hangRouteMs <= 10800
    && S.cyrEnterNominatim === 1 && S.cyrSecondEnter === 1 && S.farNomHangMs < 4000
    && /^3 Pavāru restorānsTorņa iela 4/.test(S.localFirst) && S.localNoNominatim && S.catRow === 'r-cat:AptiekasAtrast tuvumā' && S.catOpens
    && S.ovFirst && /^MildaGrēcinieku iela 26/.test(S.ovFirst[0]) && S.ovNoFill && S.ovNoFill.length > 0 && !S.ovNoFill.some(t => /Bistro/.test(t))
    && !errs.length;
  console.log('Meklēšanas tests: ' + (ok ? 'viss kārtībā' : 'KĻŪDA ' + JSON.stringify(res)));
  process.exit(ok ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
