// 09.12.2026: „Atrast tuvumā” pārlūkā (Playwright, Chromium) — lietotājs nekad negaida ilgāk par dažām sekundēm.
//   1) Latvijā: vietas no nakts datiem (data/osm-places) uzreiz, arī ja Photon un Overpass neatbild (tos nejautā).
//   2) Ārzemēs: Photon atbild — rezultāti uzreiz.
//   3) Ārzemēs: Photon neatbild — pēc ~2 s Overpass; pirmais Overpass serveris neatbild — rezerves serveris pēc 1,5 s.
//   4) Ārzemēs: neviens neatbild — skaidrs paziņojums + „Mēģināt vēlreiz” ≤ ~6 s.
//   5) Darba laiki (23.12.2026, hours.js): atsevišķā kontekstā ar fiksētu pulksteni (trešdiena 21:45 Rīgā) — bibliotēka ielādējas vēlāk
//      (lazy.js), statusa rinda ar formu + tekstu, nezināms / komentārs / bez datiem — nekā, nav pelēkā punkta; kontrasts ≥ 4,5:1 gaišajā
//      un tumšajā režīmā; ekrāna lasītājam teksts (forma aria-hidden).
// Nakts dati, Photon un Overpass atbildes — testa (tīkls bloķēts). Lietošana: node tests/places-smoke.js <repo mape> <izvades prefikss>
const { chromium } = require('playwright');
const { guardedLaunch } = require('./prod-guard.js');   // 17.12: produkcijas datubāze bloķēta
const fs = require('fs'), path = require('path');
const ARGS = process.argv.slice(2);
const ROOT = ARGS[0], OUT = ARGS[1] || '/tmp/places-smoke';
const STYLE = { version: 8, sources: {}, layers: [{ id: 'background', type: 'background', paint: { 'background-color': '#dde' } }] };
const mime = f => f.endsWith('.js') || f.endsWith('.mjs') ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : f.endsWith('.html') ? 'text/html' : f.endsWith('.json') ? 'application/json' : f.endsWith('.svg') ? 'image/svg+xml' : f.endsWith('.png') ? 'image/png' : 'application/octet-stream';
// Testa nakts dati: degviela ap Rīgas centru (fails 227_96 — 56,75–57,0° / 24,0–24,25°)
const RIGA = [56.9496, 24.1052];
const LOCAL_FUEL = { v: 1, elements: Array.from({ length: 7 }, (_, i) => ({ type: 'node', id: 100 + i, lat: RIGA[0] + 0.002 * (i + 1), lon: RIGA[1] + 0.001 * i,
  tags: { amenity: 'fuel', name: ['Neste', 'Circle K', 'Virši', 'Viada', 'Gotika', 'Astarte', 'Kool'][i], opening_hours: '24/7' } })) };
const LOCAL_INDEX = { v: 1, country: 'LV', cell: 0.25, osm: 'test', files: { fuel: ['227_96'] } };
const BERLIN = [52.52, 13.405];
const OVP = { elements: Array.from({ length: 6 }, (_, i) => ({ type: 'node', id: 900 + i, lat: BERLIN[0] + 0.003 * (i + 1), lon: BERLIN[1], tags: { amenity: 'fuel', name: 'Tankstelle ' + (i + 1) } })) };
const PHOTON = { type: 'FeatureCollection', features: Array.from({ length: 6 }, (_, i) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [BERLIN[1] + 0.002, BERLIN[0] + 0.002 * (i + 1)] },
  properties: { osm_type: 'N', osm_id: 700 + i, name: 'Photon ' + (i + 1), osm_key: 'amenity', osm_value: 'fuel' } })) };
const hang = route => new Promise(r => setTimeout(r, 20000)).then(() => route.abort().catch(() => {}));

(async () => {
  const browser = await guardedLaunch(chromium, { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = await browser.newContext({ timezoneId: 'Europe/Riga', serviceWorkers: 'block', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const authSrc = fs.readFileSync(path.join(ROOT, 'auth.js'), 'utf8');
  const v = { terms: (authSrc.match(/CZ_TERMS_VERSION = '([^']+)'/) || [])[1], privacy: (authSrc.match(/CZ_PRIVACY_VERSION = '([^']+)'/) || [])[1] };
  await ctx.addInitScript(v => { try { localStorage.setItem('cz.consent', JSON.stringify({ terms: v.terms, privacy: v.privacy, at: 'x' })); localStorage.setItem('cz.lang', 'lv'); localStorage.setItem('cz.traffic.share', 'no'); } catch (e) {} }, v);
  const net = { photon: 0, ovpDe: 0, ovpCoffee: 0, local: 0 };
  const mode = { photon: 'hang', ovpDe: 'hang', ovpCoffee: 'hang' };
  await ctx.route('**/*', route => {
    const u = new URL(route.request().url());
    const cors = { 'access-control-allow-origin': '*', 'content-type': 'application/json' };
    if (u.hostname === 'app.test') {
      if (u.pathname === '/data/osm-places/index.json') { net.local++; return route.fulfill({ status: 200, body: JSON.stringify(LOCAL_INDEX), headers: cors }); }
      if (u.pathname === '/data/osm-places/fuel_227_96.json') { net.local++; return route.fulfill({ status: 200, body: JSON.stringify(LOCAL_FUEL), headers: cors }); }
      const f = path.join(path.resolve(ROOT), decodeURIComponent(u.pathname));
      if (f.startsWith(path.resolve(ROOT)) && fs.existsSync(f) && fs.statSync(f).isFile()) return route.fulfill({ status: 200, body: fs.readFileSync(f), headers: { 'content-type': mime(f) } });
      return route.fulfill({ status: 404, body: 'nf' });
    }
    if (u.hostname === 'tiles.openfreemap.org' && u.pathname.startsWith('/styles/')) return route.fulfill({ status: 200, body: JSON.stringify(STYLE), headers: cors });
    if (u.hostname === 'photon.komoot.io') { net.photon++; return mode.photon === 'ok' ? route.fulfill({ status: 200, body: JSON.stringify(PHOTON), headers: cors }) : hang(route); }
    if (u.hostname === 'overpass-api.de') { net.ovpDe++; return mode.ovpDe === 'ok' ? route.fulfill({ status: 200, body: JSON.stringify(OVP), headers: cors }) : hang(route); }
    if (u.hostname === 'overpass.private.coffee') { net.ovpCoffee++; return mode.ovpCoffee === 'ok' ? route.fulfill({ status: 200, body: JSON.stringify(OVP), headers: cors }) : hang(route); }
    return route.fulfill({ status: 503, body: '', headers: cors });
  });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', e => errs.push(String(e && e.message || e).slice(0, 300)));
  await page.goto('https://app.test/index.html');
  await page.waitForFunction(() => typeof map !== 'undefined' && map && map.isStyleLoaded && map.isStyleLoaded() && typeof showPlaces === 'function' && typeof placesLocal === 'function'
    && typeof czCountryAt === 'function' && (czCountryAt(56.95, 24.1) || {}).code === 'LV', null, { timeout: 30000 })
    .catch(async e => { throw new Error('lapa negatavojas: ' + await page.evaluate(() => [typeof map, typeof showPlaces, typeof placesLocal, typeof czCountryAt, document.readyState].join('/')).catch(x => x.message) + ' ' + errs.join(' | ')); });
  await page.waitForTimeout(500);
  const res = { steps: {} }, S = res.steps;
  // Kategorija → laiks līdz ≥ n vietām sarakstā (vai līdz paziņojumam); kartes flīžu POI izslēgti (testa stilā tādu nav)
  const run = (lat, lng, cat, until) => page.evaluate(async ([lat, lng, cat, until]) => {
    closePlaces(); map.jumpTo({ center: [lng, lat], zoom: 13 });
    openPlaces(); tilePoiSnapshot = [];
    const t0 = performance.now();
    showPlaces(cat);
    for (;;) {
      await new Promise(r => setTimeout(r, 50));
      const n = document.querySelectorAll('#placeList li').length, st = document.getElementById('placeStatus').textContent;
      if ((until === 'list' && n >= 5) || (until === 'msg' && /neatbild/.test(st)) || performance.now() - t0 > 15000)
        return { ms: Math.round(performance.now() - t0), n, st, first: (document.querySelector('#placeList li strong') || {}).textContent || '', retry: !!document.querySelector('#placeStatus button') };
    }
  }, [lat, lng, cat, until]);

  // 1) Latvija, visi serveri neatbild → nakts dati uzreiz, serveri netiek jautāti
  let n0 = { ...net };
  S.lv = await run(RIGA[0], RIGA[1], 'fuel', 'list');
  S.lvNoServers = net.photon === n0.photon && net.ovpDe === n0.ovpDe && net.ovpCoffee === n0.ovpCoffee;
  S.lvOk = S.lv.n >= 5 && S.lv.ms < 1500 && S.lv.first === 'Neste' && /OpenStreetMap/.test(S.lv.st) && S.lvNoServers && net.local >= 2;
  // 2) Ārzemes (Berlīne), Photon atbild → uzreiz
  mode.photon = 'ok';
  S.abroadPhoton = await run(BERLIN[0], BERLIN[1], 'fuel', 'list');
  S.abroadPhotonOk = S.abroadPhoton.n >= 5 && S.abroadPhoton.ms < 1500 && /^Photon/.test(S.abroadPhoton.first);
  // 3) Photon neatbild, pirmais Overpass neatbild → rezerves Overpass; ≤ ~2 + 1,5 s
  mode.photon = 'hang'; mode.ovpDe = 'hang'; mode.ovpCoffee = 'ok';
  await page.evaluate(() => { try { localStorage.clear(); } catch (e) {} });
  n0 = { ...net };
  S.abroadOverpass = await run(BERLIN[0] + 0.2, BERLIN[1], 'fuel', 'list');
  S.abroadOverpassCalls = { photon: net.photon - n0.photon, de: net.ovpDe - n0.ovpDe, coffee: net.ovpCoffee - n0.ovpCoffee };
  S.abroadOverpassOk = S.abroadOverpass.n >= 5 && S.abroadOverpass.ms >= 1900 && S.abroadOverpass.ms < 4500 && /^Tankstelle/.test(S.abroadOverpass.first) && S.abroadOverpassCalls.coffee >= 1;
  // 4) Neviens neatbild → skaidrs paziņojums ≤ ~6 s
  mode.ovpCoffee = 'hang';
  S.allDown = await run(BERLIN[0] - 0.3, BERLIN[1] + 0.3, 'coffee', 'msg');
  S.allDownOk = /Vietu meklēšanas serveri šobrīd neatbild/.test(S.allDown.st) && S.allDown.retry && S.allDown.ms < 6800 && S.allDown.n === 0;
  res.net = net; res.errors = errs;
  await page.screenshot({ path: OUT + '.png' });
  await page.close();

  // 5) Darba laiki — fiksēts laiks (tikai Date; taimeri īsti), tikai Latvijas nakts dati
  const HOURS = [['24/7', 'open', 'Atvērts visu diennakti'], ['Mo-Su 06:00-22:00', 'closing', 'Slēdzas pēc 15 min'], ['Mo-Fr 08:00-17:00', 'closed stale', 'Slēgts · atver rīt 08:00 · pārbaudīts 2022', '2022-03-01'],
    ['unknown', null, null], ['Mo-Fr 10:00-18:00 "pēc pieraksta"', null, null], ['', null, null], ['Mo-Su 22:00-23:00', 'opening', 'Atver pēc 15 min']];
  LOCAL_FUEL.elements.forEach((e, i) => { if (HOURS[i][0]) e.tags.opening_hours = HOURS[i][0]; else delete e.tags.opening_hours; if (HOURS[i][3]) e.tags.check_date = HOURS[i][3]; });
  const hp = await ctx.newPage();
  await hp.clock.setFixedTime(new Date('2026-12-16T21:45:00+02:00'));
  hp.on('pageerror', e => errs.push('hours: ' + String(e && e.message || e).slice(0, 300)));
  await hp.goto('https://app.test/index.html');
  await hp.waitForFunction(() => typeof map !== 'undefined' && map && map.isStyleLoaded && map.isStyleLoaded() && typeof showPlaces === 'function' && typeof opening_hours === 'function', null, { timeout: 30000 })
    .catch(async () => { throw new Error('darba laiki: lapa / bibliotēka negatavojas: ' + await hp.evaluate(() => [typeof map, typeof showPlaces, typeof opening_hours].join('/')).catch(x => x.message)); });
  S.hours = await hp.evaluate(async ([lat, lng]) => {
    closePlaces(); map.jumpTo({ center: [lng, lat], zoom: 13 }); openPlaces(); tilePoiSnapshot = []; showPlaces('fuel');
    for (let i = 0; i < 100 && document.querySelectorAll('#placeList li').length < 7; i++) await new Promise(r => setTimeout(r, 50));
    const rows = [...document.querySelectorAll('#placeList .place-item')].map(b => { const st = b.querySelector('.pl-st'); return {
      name: b.querySelector('strong').textContent, st: st ? st.className.replace('pl-st ', '') : null, text: st ? st.textContent : null,
      shape: st ? !!st.querySelector('svg[aria-hidden="true"] circle') : null, label: b.textContent }; });
    const lum = c => { const v = c.match(/\d+(\.\d+)?/g).slice(0, 3).map(x => +x / 255).map(x => x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
    const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
    const contrast = theme => { document.documentElement.dataset.theme = theme; const bg = getComputedStyle(document.getElementById('placesSheet')).backgroundColor;
      return Math.min(...[...document.querySelectorAll('#placeList .pl-st')].map(e => ratio(getComputedStyle(e).color, bg))); };
    const light = contrast('light'), dark = contrast('dark');
    return { rows, light: +light.toFixed(2), dark: +dark.toFixed(2), grey: document.querySelectorAll('.pl-dot, .st-unknown').length, dots: document.querySelectorAll('.pm-dot').length };
  }, RIGA);
  const byName = Object.fromEntries(S.hours.rows.map(r => [r.name, r]));
  S.hoursOk = S.hours.rows.length === 7 && HOURS.every((h, i) => { const r = byName[LOCAL_FUEL.elements[i].tags.name]; return r && r.st === (h[1] ? h[1].split(' ').map(x => 'st-' + x).join(' ') : null) && r.text === h[2] && (h[1] ? r.shape === !h[1].includes('stale') : true); })
    && S.hours.grey === 0 && S.hours.dots === 3 && S.hours.light >= 4.5 && S.hours.dark >= 4.5;
  await hp.screenshot({ path: OUT + '-hours.png' });
  await browser.close();
  fs.writeFileSync(OUT + '.json', JSON.stringify(res, null, 1));
  const ok = S.lvOk && S.abroadPhotonOk && S.abroadOverpassOk && S.allDownOk && S.hoursOk && !errs.length;
  console.log('„Atrast tuvumā” tests: ' + (ok ? 'viss kārtībā ' + JSON.stringify({ lv: S.lv.ms, photon: S.abroadPhoton.ms, overpass: S.abroadOverpass.ms, down: S.allDown.ms, hours: { light: S.hours.light, dark: S.hours.dark } }) : 'KĻŪDA ' + JSON.stringify(res)));
  process.exit(ok ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
