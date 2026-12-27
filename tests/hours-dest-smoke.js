// Darba laiki, 2. posms (26.12.2026): statuss meklēšanas rezultātos un ierašanās brīdinājums maršruta kartītē (Playwright, Chromium).
// Fiksēts pulkstenis: trešdiena 13.01.2027 20:40 Rīgā (nav svētku). Tīkls bloķēts — Photon, Nominatim, OSRM, Overpass, nakts dati — testa.
//   1) Latvijā: Photon rezultāts → darba laiks no nakts datiem pēc OSM ID (nosaukumu rinda → kategorijas fails); nakts datu vieta;
//      Nominatim (extratags=1, tas pats pieprasījums); bez darba laika — nekā. Overpass netiek jautāts.
//   2) Kartīte: var nepaspēt (◐, „Sākt”), ierodoties slēgts (○, „Braukt tik un tā” + kad atvērs), vēl nav atvērts, nezināms → nekā.
//   3) Ārzemēs (Berlīne): viens Overpass pieprasījums pēc ID (bez koordinātām), otrreiz — no keša; laiks vietas joslā + „vietējais laiks”.
//   4) Krieviski 320 px; angliski ainavā 844 × 390: teksti tulkoti, nekas nepārplīst; kontrasts ≥ 4,5:1 gaišajā un tumšajā.
//   7) 4. posms — „Tikai atvērtās” (+N bez darba laika, atceras ierīcē), „Atrast atvērtu tuvumā” (viens OSRM /table, atvērts ierodoties).
//   6) 3. posms — navigācijā klusa rindiņa (maiņa pēc histerēzes 5 min), RU 320 px; ierodoties „Slēdzas pēc 15 min (21:00)”.
//   Pārskata labojumi: bez GPS nekā; cita galamērķa maršruts — nekā; veci dati — bez krāsas, „Sākt”; tas pats teksts — DOM nepārbūvē.
// Lietošana: node tests/hours-dest-smoke.js <repo mape> <izvades prefikss>
const { chromium } = require('playwright');
const { guardedLaunch } = require('./prod-guard.js');   // produkcijas datubāze bloķēta
const fs = require('fs'), path = require('path');
const ARGS = process.argv.slice(2);
const ROOT = ARGS[0], OUT = ARGS[1] || '/tmp/hours-dest-smoke';
const STYLE = { version: 8, sources: {}, layers: [{ id: 'background', type: 'background', paint: { 'background-color': '#dde' } }] };
const mime = f => f.endsWith('.js') || f.endsWith('.mjs') ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : f.endsWith('.html') ? 'text/html' : f.endsWith('.json') ? 'application/json' : f.endsWith('.svg') ? 'image/svg+xml' : f.endsWith('.png') ? 'image/png' : 'application/octet-stream';
const NOW = '2027-01-13T20:40:00+02:00';
const RIGA = [56.9496, 24.1052], BERLIN = [52.52, 13.405];
const feat = (name, lat, lng, id, extra = {}) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [lng, lat] },
  properties: Object.assign({ name, osm_type: 'N', osm_id: id, city: 'Rīga', countrycode: 'LV', osm_key: 'shop', osm_value: 'supermarket' }, extra) });
const PHOTON = { type: 'FeatureCollection', features: [feat('Rimi Testa', 56.951, 24.106, 501), feat('Bez laika veikals', 56.952, 24.107, 503)] };
const PHOTON_DE = { type: 'FeatureCollection', features: [feat('Testmarkt', BERLIN[0], BERLIN[1], 900, { city: 'Berlin', countrycode: 'DE' })] };
const INDEX = { v: 1, country: 'LV', cell: 0.25, osm: 'test', files: { grocery: ['227_96'], pharmacy: ['227_96'] }, names: ['227_96'] };
const NAMES = { v: 1, rows: [['Rimi Testa', 'grocery', 56.951, 24.106, 'N501', 'Testa iela 1'], ['Testa aptieka', 'pharmacy', 56.953, 24.104, 'N502', 'Testa iela 2'],
  ['Bez laika veikals', 'grocery', 56.952, 24.107, 'N503', '']] };
const GROCERY = { v: 1, elements: [{ type: 'node', id: 501, lat: 56.951, lon: 24.106, tags: { shop: 'supermarket', name: 'Rimi Testa', opening_hours: 'Mo-Su 08:00-21:00' } },
  { type: 'node', id: 503, lat: 56.952, lon: 24.107, tags: { shop: 'supermarket', name: 'Bez laika veikals' } },
  { type: 'node', id: 504, lat: 56.955, lon: 24.110, tags: { shop: 'supermarket', name: 'Vēlais veikals', opening_hours: 'Mo-Su 08:00-23:00' } },
  { type: 'node', id: 505, lat: 56.948, lon: 24.100, tags: { shop: 'supermarket', name: 'Agrais veikals', opening_hours: 'Mo-Su 07:00-18:00' } }] };
const PHARMACY = { v: 1, elements: [{ type: 'node', id: 502, lat: 56.953, lon: 24.104, tags: { amenity: 'pharmacy', name: 'Testa aptieka', opening_hours: '24/7' } }] };
const NOMINATIM = [{ display_name: 'Кафе Тест, Rīga, Latvija', name: 'Кафе Тест', lat: '56.954', lon: '24.108', osm_type: 'node', osm_id: 777, category: 'amenity', type: 'cafe',
  address: { city: 'Rīga' }, extratags: { opening_hours: 'Mo-Su 10:00-22:00' } }];
const osrm = (to, sec) => ({ code: 'Ok', routes: [{ distance: 9000, duration: sec, legs: [{ steps: [
  { geometry: { coordinates: [[RIGA[1], RIGA[0]], to] }, maneuver: { type: 'depart', location: [RIGA[1], RIGA[0]], bearing_after: 60 }, distance: 9000, duration: sec, name: 'Testa iela' },
  { geometry: { coordinates: [to, to] }, maneuver: { type: 'arrive', location: to }, distance: 0, duration: 0, name: '' }] }] }] });

async function session(browser, lang, width, net, height = 760) {
  const ctx = await browser.newContext({ timezoneId: 'Europe/Riga', serviceWorkers: 'block', viewport: { width, height }, hasTouch: true, isMobile: true });
  const authSrc = fs.readFileSync(path.join(ROOT, 'auth.js'), 'utf8');
  const v = { terms: (authSrc.match(/CZ_TERMS_VERSION = '([^']+)'/) || [])[1], privacy: (authSrc.match(/CZ_PRIVACY_VERSION = '([^']+)'/) || [])[1], lang };
  await ctx.addInitScript(v => { try { localStorage.setItem('cz.consent', JSON.stringify({ terms: v.terms, privacy: v.privacy, at: 'x' })); localStorage.setItem('cz.lang', v.lang); localStorage.setItem('cz.traffic.share', 'no'); } catch (e) {} }, v);
  await ctx.route('**/*', route => {
    const req = route.request(), u = new URL(req.url());
    const cors = { 'access-control-allow-origin': '*', 'content-type': 'application/json' }, json = (b, s = 200) => route.fulfill({ status: s, body: JSON.stringify(b), headers: cors });
    if (u.hostname === 'app.test') {
      if (u.pathname === '/data/osm-places/index.json') return json(INDEX);
      if (u.pathname === '/data/osm-places/names_227_96.json') return json(NAMES);
      if (u.pathname === '/data/osm-places/grocery_227_96.json') { net.local++; return json(GROCERY); }
      if (u.pathname === '/data/osm-places/pharmacy_227_96.json') { net.local++; return json(PHARMACY); }
      if (u.pathname.startsWith('/data/osm-places/') || u.pathname.startsWith('/data/overture-places/')) return route.fulfill({ status: 404, body: 'nf' });
      const f = path.join(path.resolve(ROOT), decodeURIComponent(u.pathname));
      if (f.startsWith(path.resolve(ROOT)) && fs.existsSync(f) && fs.statSync(f).isFile()) return route.fulfill({ status: 200, body: fs.readFileSync(f), headers: { 'content-type': mime(f) } });
      return route.fulfill({ status: 404, body: 'nf' });
    }
    if (u.hostname === 'tiles.openfreemap.org' && u.pathname.startsWith('/styles/')) return json(STYLE);
    if (u.hostname === 'photon.komoot.io') return json(/test/i.test(u.searchParams.get('q')) ? PHOTON_DE : PHOTON);
    if (u.hostname === 'nominatim.openstreetmap.org') { net.nomUrls.push(u.search); return json(/кафе/i.test(u.searchParams.get('q')) ? NOMINATIM : []); }
    if (/overpass/.test(u.hostname)) {
      const body = decodeURIComponent(String(req.postData() || '').replace(/^data=/, '').replace(/\+/g, ' '));
      if (/^\[out:json\]\[timeout:10\];\n(node|way|relation)\(\d+\);/.test(body)) net.overpass.push(body);
      return json({ elements: /node\(900\)/.test(body) ? [{ type: 'node', id: 900, tags: { opening_hours: 'Mo-Sa 08:00-20:00', check_date: '2021-05-01' } }] : [] });
    }
    if (/\/table\/v1\/driving\//.test(u.pathname)) { const n = u.pathname.split(';').length; net.table = (net.table || 0) + 1;
      return json({ code: 'Ok', durations: [Array.from({ length: n }, (_, i) => i ? 540 + i * 60 : 0)] }); }
    if (/\/route\/v1\/driving\//.test(u.pathname)) { const to = u.pathname.split(';').pop().split(',').map(Number); return json(osrm(to, net.sec)); }
    return route.fulfill({ status: 503, body: '', headers: cors });
  });
  const page = await ctx.newPage();
  await page.clock.setFixedTime(new Date(NOW));
  page.on('pageerror', e => net.errs.push(String(e && e.message || e).slice(0, 300)));
  await page.goto('https://app.test/index.html');
  await page.waitForFunction(() => typeof map !== 'undefined' && map && map.isStyleLoaded && map.isStyleLoaded() && typeof runSearch === 'function' && typeof czRouteHours === 'function'
    && typeof opening_hours === 'function' && typeof czCountryAt === 'function' && (czCountryAt(56.95, 24.1) || {}).code === 'LV', null, { timeout: 40000 })
    .catch(async () => { throw new Error('lapa negatavojas: ' + await page.evaluate(() => [typeof map, typeof runSearch, typeof czRouteHours, typeof opening_hours].join('/')).catch(x => x.message) + ' ' + net.errs.join(' | ')); });
  await page.evaluate(([lat, lng]) => map.jumpTo({ center: [lng, lat], zoom: 14 }), RIGA);
  return { ctx, page };
}
// Meklē un nolasa saraksta rindas (nosaukums, statusa klase, teksts)
async function search(page, q, n) {
  return page.evaluate(async ([q, n]) => {
    await runSearch(q, true);
    const read = () => [...document.querySelectorAll('#results li button[data-ri]')].map(b => { const st = b.querySelector('.pl-st');
      return { name: b.querySelector('strong').textContent, st: st ? st.className.replace('pl-st ', '') : null, text: st ? st.textContent : null, shape: st ? !!st.querySelector('svg circle') : null }; });
    for (let i = 0; i < 60 && read().filter(r => r.st).length < n; i++) await new Promise(r => setTimeout(r, 50));
    return read();
  }, [q, n]);
}
// Izvēlas rezultātu un nolasa kartīti
async function pick(page, name, net, sec, waitFor = 'shown', me = true) {
  net.sec = sec;
  return page.evaluate(async ([name, waitFor, me]) => {
    // Tava vieta (GPS) — kartes centrā; bez tās maršruts ir no kartes centra un kartīte neko par darba laiku nesaka
    state.me = me ? { lat: map.getCenter().lat, lng: map.getCenter().lng, accuracy: 8, speedKmh: 0 } : null;
    const b = [...document.querySelectorAll('#results li button[data-ri]')].find(x => x.querySelector('strong').textContent === name);
    b.click();
    const box = document.getElementById('routeHours');
    for (let i = 0; i < 80 && (document.getElementById('routeCard').hidden || (waitFor === 'shown' && !box.firstChild)); i++) await new Promise(r => setTimeout(r, 50));
    await new Promise(r => setTimeout(r, 150));
    const go = document.getElementById('startNav'), inner = box.querySelector('.rh-box');
    return { hidden: !inner, cls: inner ? inner.className : '', main: box.querySelector('.rh-main') ? box.querySelector('.rh-main').textContent : '',
      sub: box.querySelector('.rh-sub') ? box.querySelector('.rh-sub').textContent : '', role: box.getAttribute('role'),
      shape: box.querySelector('.rh-main svg path') ? 'half' : box.querySelector('.rh-main svg circle') ? 'ring' : '',
      go: [...go.querySelectorAll('span')].filter(s => !s.hidden).map(s => s.textContent).join('|'), overflow: box.scrollWidth > box.clientWidth + 1 || go.scrollWidth > go.clientWidth + 1 };
  }, [name, waitFor, me]);
}
// Kontrasts: teksta krāsa pret kartītes fonu ar kastītes tonējumu virsū
async function contrast(page, theme) {
  return page.evaluate(theme => {
    document.documentElement.dataset.theme = theme;
    const nums = c => { const m = String(c).match(/[\d.]+/g).map(Number); return /^color\(/.test(c) ? { r: m[0] * 255, g: m[1] * 255, b: m[2] * 255, a: m[3] == null ? 1 : m[3] } : { r: m[0], g: m[1], b: m[2], a: m[3] == null ? 1 : m[3] }; };
    const over = (f, b) => ({ r: f.r * f.a + b.r * (1 - f.a), g: f.g * f.a + b.g * (1 - f.a), b: f.b * f.a + b.b * (1 - f.a), a: 1 });
    const lum = c => [c.r, c.g, c.b].map(x => x / 255).map(x => x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4).reduce((s, x, i) => s + x * [0.2126, 0.7152, 0.0722][i], 0);
    const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
    const card = nums(getComputedStyle(document.getElementById('routeCard')).backgroundColor), box = document.getElementById('routeHours').querySelector('.rh-box');
    const bg = over(nums(getComputedStyle(box).backgroundColor), card);
    const r = Math.min(ratio(nums(getComputedStyle(box.querySelector('.rh-main')).color), bg), ...(box.querySelector('.rh-sub') ? [ratio(nums(getComputedStyle(box.querySelector('.rh-sub')).color), bg)] : []));
    document.documentElement.dataset.theme = 'light';
    return +r.toFixed(2);
  }, theme);
}

(async () => {
  const browser = await guardedLaunch(chromium, { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const res = { steps: {} }, S = res.steps;
  const net = { local: 0, nomUrls: [], overpass: [], errs: [], sec: 1500 };
  const { ctx, page } = await session(browser, 'lv', 390, net);

  // 1) Saraksts Latvijā
  S.list = await search(page, 'Rimi', 1);
  const by = n => S.list.find(r => r.name === n) || {};
  S.listOk = by('Rimi Testa').st === 'st-closing' && by('Rimi Testa').text === 'Slēdzas pēc 20 min' && by('Rimi Testa').shape === true
    && by('Bez laika veikals').name && by('Bez laika veikals').st === null && net.overpass.length === 0;
  S.nom = await search(page, 'кафе тест', 1);
  S.nomOk = (S.nom.find(r => r.name === 'Кафе Тест') || {}).text === 'Atvērts līdz 22:00' && net.nomUrls.some(q => /extratags=1/.test(q));
  S.local = await search(page, 'Testa aptieka', 1);
  S.localOk = (S.local.find(r => r.name === 'Testa aptieka') || {}).text === 'Atvērts visu diennakti';

  // 2) Kartīte — var nepaspēt (20:40 + 25 min = 21:05, slēdzas 21:00), slēgts (+60 min = 21:40)
  await search(page, 'Rimi', 1);
  S.tight = await pick(page, 'Rimi Testa', net, 1500);
  S.tightOk = !S.tight.hidden && /st-closing/.test(S.tight.cls) && S.tight.main === 'Var nepaspēt: ieradīsies 21:05, slēdzas 21:00' && S.tight.shape === 'half' && S.tight.go === 'Sākt' && S.tight.role === 'status';
  S.lightContrast = await contrast(page, 'light'); S.darkContrast = await contrast(page, 'dark');
  await page.screenshot({ path: OUT + '-tight.png' });
  await page.evaluate(() => endNav());
  await search(page, 'Rimi', 1);
  S.closed = await pick(page, 'Rimi Testa', net, 3600 + 7);
  S.closedOk = /st-closed/.test(S.closed.cls) && S.closed.main === 'Ieradīsies 21:40, bet slēdzas 21:00' && S.closed.sub === 'Slēgts · atver rīt 08:00' && S.closed.shape === 'ring' && S.closed.go === 'Braukt tik un tā';
  await page.screenshot({ path: OUT + '-closed.png' });
  // Vēl nav atvērts / nezināms / viss kārtībā — tā pati kartīte, citi darba laiki (fillRouteCard kā pēc sastrēgumiem)
  S.variants = await page.evaluate(() => {
    const out = {}, r = state.nav.route, wrap = document.getElementById('routeHours'), go = () => [...document.querySelectorAll('#startNav span')].filter(s => !s.hidden).map(s => s.textContent).join('|');
    for (const [k, oh] of [['opens', 'Mo-Su 21:50-23:00'], ['unknown', 'unknown'], ['fine', 'Mo-Su 08:00-23:00'], ['comment', 'Mo-Su 08:00-23:00 "pēc pieraksta"']]) {
      state.nav.dest.oh = oh; fillRouteCard(r);
      const box = wrap.querySelector('.rh-box');
      out[k] = { hidden: !box, main: box ? box.querySelector('.rh-main').textContent : '', go: go() };
    }
    // Neatkarīgais pārskats: cits galamērķis izvēlēts, bet maršruts vēl iepriekšējā — kartīte neko nesaka (nevis B darba laiks ar A laiku)
    state.nav.dest.oh = 'Mo-Su 08:00-21:00'; fillRouteCard(r);
    const was = !!wrap.querySelector('.rh-box');
    state.nav.dest = { name: 'Cits', lat: 56.96, lng: 24.12, oh: 'Mo-Su 08:00-21:00' }; czRouteHours(r);
    out.race = { was, now: !!wrap.querySelector('.rh-box'), go: go() };
    // Tas pats teksts vēlreiz (sastrēgumi, alternatīvas) — DOM netiek pārbūvēts (ekrāna lasītājs paziņo vienreiz)
    state.nav.dest = state.nav.routeFor; fillRouteCard(r); const n1 = wrap.firstChild; fillRouteCard(r); fillRouteCard(r);
    out.same = n1 && wrap.firstChild === n1;
    // Minūtes pārbaude (quiet): tā pati nozīme, cita ierašanās minūte — nekas nemainās (ekrāna lasītājs neatkārto katru minūti)
    const t0 = wrap.querySelector('.rh-main span').textContent; r.duration += 60; czRouteHours(r, true);
    out.quiet = wrap.firstChild === n1 && wrap.querySelector('.rh-main span').textContent === t0;
    czRouteHours(r); out.update = wrap.firstChild === n1 && wrap.querySelector('.rh-main span').textContent !== t0;   // pēc sastrēgumiem — teksts tajā pašā mezglā
    r.duration -= 60; czRouteHours(r);
    out.live = wrap.getAttribute('role') === 'status' && getComputedStyle(wrap).display !== 'none';
    return out;
  });
  S.variantsOk = S.variants.opens.main === 'Ieradīsies 21:40, atver 21:50' && S.variants.opens.go === 'Braukt tik un tā'
    && ['unknown', 'fine', 'comment'].every(k => S.variants[k].hidden && S.variants[k].go === 'Sākt')
    && S.variants.race.was && !S.variants.race.now && S.variants.race.go === 'Sākt' && S.variants.same && S.variants.live && S.variants.quiet && S.variants.update;
  await page.evaluate(() => endNav());
  // Bez GPS (maršruts no kartes centra) — nekā
  await search(page, 'Rimi', 1);
  S.noGps = await pick(page, 'Rimi Testa', net, 3600 + 7, 'card', false);
  S.noGpsOk = S.noGps.hidden && S.noGps.go === 'Sākt';
  await page.evaluate(() => endNav());

  // 6) 3. posms — navigācijā: klusa rindiņa pie ierašanās laika, maiņa tikai pēc histerēzes; ierodoties „Slēdzas pēc …”
  await search(page, 'Rimi', 1);
  await page.clock.setFixedTime(new Date('2027-01-13T20:30:00+02:00'));
  await pick(page, 'Rimi Testa', net, 3600 + 7);
  const navLine = () => page.evaluate(() => { const e = document.getElementById('etaHours');
    return { hidden: e.hidden, text: e.textContent, cls: e.className, shape: e.querySelector('svg path') ? 'half' : e.querySelector('svg circle') ? 'ring' : '', overflow: e.scrollWidth > e.clientWidth + 1 }; });
  await page.evaluate(() => { startNav(); if (typeof stopSimulation === 'function') stopSimulation(); });
  S.nav0 = await navLine();                                                    // ierašanās ~21:30 — „Slēgts no 21:00”
  await page.evaluate(() => czNavHours(1500));                                 // ETA 20:55 → „var nepaspēt”, bet < 5 min — vēl nemaina
  S.nav1 = await navLine();
  await page.clock.setFixedTime(new Date('2027-01-13T20:36:00+02:00'));
  await page.evaluate(() => czNavHours(1140));                                 // tas pats 20:55, pagājušas 6 min — maina
  S.nav2 = await navLine();
  await page.screenshot({ path: OUT + '-nav.png' });
  await page.clock.setFixedTime(new Date('2027-01-13T20:45:00+02:00'));
  S.arrive = await page.evaluate(async () => {
    state.me = { lat: state.me.lat, lng: state.me.lng, accuracy: 5, speedKmh: 0 };
    const d = state.nav.dest; state.me = { lat: d.lat, lng: d.lng, accuracy: 5, speedKmh: 0 }; updateNav();
    await new Promise(r => setTimeout(r, 300));
    const n = document.getElementById('navNote'), e = document.getElementById('etaHours');
    return { note: n && !n.hidden ? n.textContent : null, sr: document.getElementById('navSr').textContent, line: e.hidden };
  });
  await page.screenshot({ path: OUT + '-arrive.png' });
  await page.evaluate(() => endNav());
  // Ierodoties tūlīt pēc slēgšanas (ceļā bija „var nepaspēt”) — „Slēgts no 21:00”
  await search(page, 'Rimi', 1);
  await page.clock.setFixedTime(new Date('2027-01-13T20:50:00+02:00'));
  await pick(page, 'Rimi Testa', net, 1200);
  await page.evaluate(() => { startNav(); if (typeof stopSimulation === 'function') stopSimulation(); });
  await page.clock.setFixedTime(new Date('2027-01-13T21:06:00+02:00'));
  S.arriveLate = await page.evaluate(async () => { const d = state.nav.dest; state.me = { lat: d.lat, lng: d.lng, accuracy: 5, speedKmh: 0 }; updateNav();
    await new Promise(r => setTimeout(r, 200)); const n = document.getElementById('navNote'); return { note: n && !n.hidden ? n.textContent : null, cls: n ? n.className : '' }; });
  await page.evaluate(() => endNav());
  S.noteGone = await page.evaluate(() => { const n = document.getElementById('navNote'); return !n || n.hidden; });
  S.navOk = !S.nav0.hidden && S.nav0.text === 'Slēgts no 21:00' && S.nav0.shape === 'ring' && S.nav1.text === S.nav0.text
    && S.nav2.text === 'Var nepaspēt — slēdzas 21:00' && S.nav2.shape === 'half' && /st-closing/.test(S.nav2.cls) && !S.nav2.overflow
    && S.arrive.note === 'Slēdzas pēc 15 min (21:00)' && /Slēdzas pēc 15 min/.test(S.arrive.sr) && S.arrive.line === true
    && S.arriveLate.note === 'Slēgts no 21:00' && /st-closed/.test(S.arriveLate.cls) && S.noteGone;
  await page.clock.setFixedTime(new Date(NOW));

  // 7) 4. posms — „Tikai atvērtās” (Atrast tuvumā) un „Atrast atvērtu tuvumā” (kartītē)
  S.open = await page.evaluate(async ([lat, lng]) => {
    map.jumpTo({ center: [lng, lat], zoom: 14 }); state.me = { lat, lng, accuracy: 8, speedKmh: 0 };
    openPlaces(); tilePoiSnapshot = []; showPlaces('grocery');
    const names = () => [...document.querySelectorAll('#placeList .place-item strong')].map(x => x.textContent);
    for (let i = 0; i < 60 && names().length < 4; i++) await new Promise(r => setTimeout(r, 50));
    const all = names(), btn = document.getElementById('placesOpenOnly');
    btn.click(); await new Promise(r => setTimeout(r, 100));
    const only = names(), more = document.querySelector('#placeList .pl-more'), moreText = more ? more.textContent : null, pressed = btn.getAttribute('aria-pressed'), saved = localStorage.getItem('cz.places.openOnly');
    if (more) more.click(); await new Promise(r => setTimeout(r, 100));
    const withUnknown = names();
    btn.click(); await new Promise(r => setTimeout(r, 100));
    const back = names();
    // Filtrs ieslēgts, bet palīdzībā (112) — poga nav, saraksts nefiltrēts
    btn.click(); renderPlaces(lastPlacesRender.places, 'crisis', lastPlacesRender.c, false);   // tā pati saraksta zīmēšana, kategorija „palīdzība”
    const crisisBtn = btn.hidden, crisisAll = names().length === 4; btn.click(); closePlaces();
    return { all, only, moreText, pressed, saved, withUnknown, back, savedOff: localStorage.getItem('cz.places.openOnly'), crisisBtn, crisisAll };
  }, RIGA);
  S.openOk = S.open.all.length === 4 && S.open.only.join() === 'Rimi Testa,Vēlais veikals' && S.open.moreText === '+1 bez darba laika — rādīt' && S.open.pressed === 'true'
    && S.open.saved === '1' && S.open.withUnknown.includes('Bez laika veikals') && !S.open.withUnknown.includes('Agrais veikals') && S.open.back.length === 4 && S.open.savedOff === '0' && S.open.crisisBtn === true && S.open.crisisAll;
  await search(page, 'Rimi', 1);
  S.altCard = await pick(page, 'Rimi Testa', net, 3600 + 7);
  S.alt = await page.evaluate(async () => {
    const b = document.querySelector('#routeHours .rh-alt'); if (!b) return { button: false };
    window.__altDest = state.nav.dest;
    b.click();
    const t0 = performance.now(); for (let i = 0; i < 400 && !document.querySelector('#placeList .place-item') && /Meklē/.test(document.getElementById('placeStatus').textContent); i++) await new Promise(r => setTimeout(r, 50));
    const rows = [...document.querySelectorAll('#placeList .place-item')].map(x => ({ name: x.querySelector('strong').textContent, eta: (x.querySelector('.pl-eta') || {}).textContent, st: (x.querySelector('.pl-st') || {}).textContent }));
    return { button: true, ms: Math.round(performance.now() - t0), title: document.getElementById('placesTitle').textContent, status: document.getElementById('placeStatus').textContent, rows,
      filterHidden: document.getElementById('placesOpenOnly').hidden };
  });
  await page.screenshot({ path: OUT + '-alt.png' });
  // Pārskats: pieskaras, tad uzreiz aizver — vēlais rezultāts nerāda sarakstu un nekustina karti
  S.altRace = await page.evaluate(async () => {
    closePlaces(); state.nav.active = false; state.nav.dest = window.__altDest;
    czAltOpen(); const cleared = document.querySelectorAll('#placeList .place-item').length === 0; closePlaces(); await new Promise(r => setTimeout(r, 9000));
    return { cleared, list: document.querySelectorAll('#placeList .place-item').length, sheet: !document.getElementById('placesSheet').hidden };
  });
  await page.evaluate(() => { closePlaces(); endNav(); });
  S.altOk = S.alt.button && S.alt.rows.length === 1 && S.alt.rows[0].name === 'Vēlais veikals' && S.alt.rows[0].eta === 'Ieradīsies 20:51' && S.alt.rows[0].st === 'Atvērts līdz 23:00'
    && /Atvērts ierodoties/.test(S.alt.status) && S.alt.filterHidden && net.table >= 1 && S.altRace.cleared && S.altRace.list === 0 && !S.altRace.sheet;

  // 3) Ārzemēs: viens Overpass pieprasījums pēc ID, otrreiz no keša
  await page.evaluate(([lat, lng]) => map.jumpTo({ center: [lng, lat], zoom: 14 }), BERLIN);
  await search(page, 'Testmarkt', 0);
  S.abroad = await pick(page, 'Testmarkt', net, 3600);
  const q0 = net.overpass.slice();
  // check_date 2021 (> 24 mēn.) — bez krāsas un formas, „Sākt” paliek, piezīme „darba laiks pārbaudīts 2021” (kā sarakstā)
  S.abroadOk = S.abroad.main === 'Ieradīsies 20:40, bet slēdzas 20:00' && /vietējais laiks/.test(S.abroad.sub) && /darba laiks pārbaudīts 2021/.test(S.abroad.sub)
    && /st-stale/.test(S.abroad.cls) && S.abroad.shape === '' && S.abroad.go === 'Sākt'
    && q0.length === 1 && /node\(900\)/.test(q0[0]) && !/\d+\.\d{3}/.test(q0[0]);
  await page.evaluate(() => endNav());
  await search(page, 'Testmarkt', 0);
  S.again = await pick(page, 'Testmarkt', net, 3600);
  S.cachedOk = net.overpass.length === 1 && S.again.main === S.abroad.main;
  await ctx.close();

  // 4) Krieviski, 320 px
  const net2 = { local: 0, nomUrls: [], overpass: [], errs: [], sec: 3600 + 7 };
  const s2 = await session(browser, 'ru', 320, net2);
  await search(s2.page, 'Rimi', 1);
  S.ru = await pick(s2.page, 'Rimi Testa', net2, 3600 + 7);
  S.ruOk = S.ru.main === 'Прибудете в 21:40, а закрытие в 21:00' && S.ru.go === 'Всё равно ехать' && /Закрыто · откроется завтра в 08:00/.test(S.ru.sub) && !S.ru.overflow;
  await s2.page.screenshot({ path: OUT + '-ru-320.png' });
  S.ruNav = await s2.page.evaluate(async () => { startNav(); if (typeof stopSimulation === 'function') stopSimulation();
    // Pārskats: ar ielas nosaukumu (šaura laika kolonna) — rindiņa vienā rindā visā joslas platumā; spidometrs nepārklāj joslu
    const sb = document.getElementById('streetBox'); sb.hidden = false; document.getElementById('streetName').textContent = 'Улица Кришьяня Барона';
    state.me.speedKmh = 0; czNavHours(3607);
    await new Promise(r => setTimeout(r, 500));
    const e = document.getElementById('etaHours'), bar = document.getElementById('bottombar'), sp = document.getElementById('limitBadge');
    const rb = bar.getBoundingClientRect(), rs = sp.getBoundingClientRect(), re = e.getBoundingClientRect();
    return { text: e.textContent, hidden: e.hidden || getComputedStyle(e).display === 'none', oneLine: re.height < 22, barH: Math.round(rb.height),
      overlap: getComputedStyle(sp).visibility !== 'hidden' && rs.height > 0 && rs.bottom > rb.top + 1, overflow: bar.scrollWidth > bar.clientWidth + 1,
      sr: document.getElementById('etaHoursSr').textContent }; });
  S.ruNavOk = !S.ruNav.hidden && S.ruNav.text === 'Закрыто с 21:00' && S.ruNav.oneLine && !S.ruNav.overlap && !S.ruNav.overflow && S.ruNav.barH < 140
    && S.ruNav.sr === 'Закрыто с 21:00';
  await s2.page.screenshot({ path: OUT + '-ru-320-nav.png' });
  await s2.ctx.close();
  // 5) Ainava 844 × 390 — kartīte kolonnā, brīdinājums redzams, nekas nepārplīst
  const net3 = { local: 0, nomUrls: [], overpass: [], errs: [], sec: 3600 + 7 };
  const s3 = await session(browser, 'en', 844, net3, 390);
  await search(s3.page, 'Rimi', 1);
  S.land = await pick(s3.page, 'Rimi Testa', net3, 3600 + 7);
  S.landBox = await s3.page.evaluate(() => { const c = document.getElementById('routeCard'), b = document.querySelector('#routeHours .rh-box'), r = b && b.getBoundingClientRect();
    return { w: Math.round(c.getBoundingClientRect().width), inCard: !!r && r.left >= c.getBoundingClientRect().left - 1 && r.right <= c.getBoundingClientRect().right + 1 }; });
  // EN: laiki tajā pašā formātā kā ierašanās laiks (czClock; en-US ierīcē — 12 h)
  S.landClock = await s3.page.evaluate(() => [czClock(Date.UTC(2000, 0, 1, 21, 40), 'UTC'), czClock(Date.UTC(2000, 0, 1, 21, 0), 'UTC'), czLocale()]);
  S.landOk = S.land.main === `Arriving at ${S.landClock[0]}, but it closes at ${S.landClock[1]}` && S.land.go === 'Go anyway' && !S.land.overflow && S.landBox.inCard && S.landBox.w < 600;
  await s3.page.screenshot({ path: OUT + '-landscape.png' });
  await s3.ctx.close();
  net2.errs.push(...net3.errs);
  await browser.close();

  res.net = { overpass: net.overpass, nom: net.nomUrls.length }; res.errors = net.errs.concat(net2.errs);
  fs.writeFileSync(OUT + '.json', JSON.stringify(res, null, 1));
  const ok = S.listOk && S.nomOk && S.localOk && S.tightOk && S.closedOk && S.variantsOk && S.noGpsOk && S.abroadOk && S.cachedOk && S.ruOk && S.landOk && S.navOk && S.ruNavOk && S.openOk && S.altOk
    && S.lightContrast >= 4.5 && S.darkContrast >= 4.5 && !res.errors.length;
  console.log('Darba laiki 2.–4. posms: ' + (ok ? 'viss kārtībā ' + JSON.stringify({ light: S.lightContrast, dark: S.darkContrast }) : 'KĻŪDA ' + JSON.stringify(res)));
  process.exit(ok ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
