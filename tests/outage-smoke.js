// 10.12.2026 (audits Z11): ārējie serveri nestrādā vai „karājas” — lietotne tik un tā startē un strādā (Playwright, Chromium).
// Katram serverim (kartes stils, Google Fonts, Supabase, Overpass, laikapstākļi, Photon, Nominatim, OSRM, OSM API) un
// „visi vienlaikus” — divi režīmi: „err” (HTTP 503) un „hang” (neatbild). Katrā scenārijā pārbauda:
//   1) karte gatava ≤ READY_MS (ar vienkāršo karti, ja stils nav pieejams), 2) izvēlne atveras ≤ 3 s (UI nav bloķēts),
//   3) GPS mērījums tiek apstrādāts (state.me), 4) nav nevienas lapas kļūdas (pageerror).
// KNOWN — zināmās kļūmes, kuru labojums vēl nav main zarā: tās netiek skaitītas kā kļūda, bet, ja tāds scenārijs SĀK strādāt,
// tests krīt — labojuma PR tad izņem to no KNOWN (lai labojums vēlāk nevar nemanot salūzt).
// Mapillary „karājas” — tests/mly-smoke.js (A3). Lietošana: node tests/outage-smoke.js <repo mape> [izvades prefikss] [scenārijs…]
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const ROOT = path.resolve(process.argv[2] || '.'), OUT = process.argv[3] || '/tmp/outage-smoke', ONLY = process.argv.slice(4);
const READY_MS = 15000, PARALLEL = 2;
const STYLE = { version: 8, sources: {}, layers: [{ id: 'background', type: 'background', paint: { 'background-color': '#dde' } }] };
const mime = f => /\.m?js$/.test(f) ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : f.endsWith('.html') ? 'text/html' : f.endsWith('.json') ? 'application/json' : f.endsWith('.svg') ? 'image/svg+xml' : f.endsWith('.png') ? 'image/png' : f.endsWith('.woff2') ? 'font/woff2' : 'application/octet-stream';
// Serveri: nosaukums → vai pieprasījums ir šim serverim
const SERVICES = {
  style: u => u.hostname === 'tiles.openfreemap.org',
  fonts: u => u.hostname === 'fonts.googleapis.com' || u.hostname === 'fonts.gstatic.com',
  supabase: u => /supabase\.co$/.test(u.hostname),
  overpass: u => /overpass/.test(u.hostname),
  meteo: u => u.hostname === 'api.open-meteo.com',
  photon: u => u.hostname === 'photon.komoot.io',
  nominatim: u => u.hostname === 'nominatim.openstreetmap.org',
  osrm: u => /route\/v1\/driving/.test(u.pathname),
  osmapi: u => u.hostname === 'api.openstreetmap.org',
};
// Zināmās kļūmes main zarā → audita atradums / PR, kas to labo
const KNOWN = {
  'fonts hang': 'A1 (PR #14): Google Fonts <link> bloķē skriptus',
  'style err': 'A2 (PR #15): GPS apstrāde krīt bez ceļu indeksa',
  'style hang': 'A2 (PR #15): stilam nav termiņa',
  'all err': 'A2 (PR #15)',
  'all hang': 'A1 + A2 (PR #14, #15)',
};
const SCEN = [];
for (const m of ['err', 'hang']) {
  for (const s of Object.keys(SERVICES)) SCEN.push({ name: s + ' ' + m, down: { [s]: m } });
  SCEN.push({ name: 'all ' + m, down: Object.fromEntries(Object.keys(SERVICES).map(s => [s, m])) });
}

async function run(browser, sc, v) {
  const ctx = await browser.newContext({ timezoneId: 'Europe/Riga', serviceWorkers: 'block', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true,
    geolocation: { latitude: 56.9496, longitude: 24.1052, accuracy: 8 }, permissions: ['geolocation'] });
  await ctx.addInitScript(v => { try { localStorage.setItem('cz.consent', JSON.stringify({ terms: v.terms, privacy: v.privacy, at: 'x' })); localStorage.setItem('cz.lang', 'lv'); localStorage.setItem('cz.traffic.share', 'no'); } catch (e) {} }, v);
  const cors = { 'access-control-allow-origin': '*', 'content-type': 'application/json' };
  await ctx.route('**/*', route => {
    const u = new URL(route.request().url());
    if (u.hostname === 'app.test') {
      if (u.pathname === '/mly-config.js') return route.fulfill({ status: 200, body: '', headers: { 'content-type': 'text/javascript' } });   // bez Mapillary atslēgas
      const f = path.join(ROOT, decodeURIComponent(u.pathname));
      if (f.startsWith(ROOT) && fs.existsSync(f) && fs.statSync(f).isFile()) return route.fulfill({ status: 200, body: fs.readFileSync(f), headers: { 'content-type': mime(f) } });
      return route.fulfill({ status: 404, body: 'nf' });
    }
    const svc = Object.keys(SERVICES).find(s => SERVICES[s](u)), m = svc && sc.down[svc];
    if (m === 'hang') return new Promise(r => setTimeout(r, 30000)).then(() => route.abort().catch(() => {}));
    if (m === 'err') return route.fulfill({ status: 503, body: '', headers: cors });
    if (svc === 'style' && u.pathname.startsWith('/styles/')) return route.fulfill({ status: 200, body: JSON.stringify(STYLE), headers: cors });
    if (svc === 'fonts') return route.fulfill({ status: 200, body: '', headers: { 'content-type': 'text/css', 'access-control-allow-origin': '*' } });
    if (svc === 'meteo') return route.fulfill({ status: 200, body: JSON.stringify({ current: { temperature_2m: 3, weather_code: 3, wind_speed_10m: 4, visibility: 10000, is_day: 1 } }), headers: cors });
    if (svc === 'photon') return route.fulfill({ status: 200, body: JSON.stringify({ type: 'FeatureCollection', features: [] }), headers: cors });
    if (svc === 'overpass' || svc === 'osmapi') return route.fulfill({ status: 200, body: JSON.stringify({ elements: [] }), headers: cors });
    if (svc === 'nominatim' || svc === 'supabase') return route.fulfill({ status: route.request().method() === 'OPTIONS' ? 204 : 200, body: '[]', headers: Object.assign({ 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }, cors) });
    return route.fulfill({ status: 503, body: '', headers: cors });   // pārējais tīkls testā nav pieejams
  });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', e => errs.push(String(e && e.message || e).slice(0, 200)));
  const t0 = Date.now(), r = { name: sc.name };
  await page.goto('https://app.test/index.html', { waitUntil: 'commit' }).catch(e => errs.push('goto ' + e.message));
  r.readyMs = await page.waitForFunction(() => typeof map !== 'undefined' && map && map.isStyleLoaded && map.isStyleLoaded() && typeof czMenuOpen === 'function',
    null, { timeout: READY_MS, polling: 100 }).then(() => Date.now() - t0, () => null);
  const tm = Date.now();
  await page.click('#menuBtn', { timeout: 3000 }).catch(() => {});
  r.menuMs = await page.waitForSelector('#menuDrawer:not([hidden])', { timeout: 3000 }).then(() => Date.now() - tm, () => null);
  await ctx.setGeolocation({ latitude: 56.9512, longitude: 24.1080, accuracy: 8 });
  r.gps = await page.waitForFunction(() => typeof state !== 'undefined' && state.me && Math.abs(state.me.lat - 56.9512) < 1e-4, null, { timeout: 5000, polling: 100 }).then(() => true, () => false);
  r.errors = errs.slice(0, 3);
  r.ok = r.readyMs != null && r.menuMs != null && r.gps && !errs.length;
  await ctx.close();
  return r;
}

(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const authSrc = fs.readFileSync(path.join(ROOT, 'auth.js'), 'utf8');
  const v = { terms: (authSrc.match(/CZ_TERMS_VERSION\s*=\s*['"]([^'"]+)/) || [])[1], privacy: (authSrc.match(/CZ_PRIVACY_VERSION\s*=\s*['"]([^'"]+)/) || [])[1] };
  const list = ONLY.length ? SCEN.filter(s => ONLY.includes(s.name)) : SCEN;
  const out = [];
  for (let i = 0; i < list.length; i += PARALLEL) out.push(...await Promise.all(list.slice(i, i + PARALLEL).map(sc => run(browser, sc, v))));
  await browser.close();
  fs.writeFileSync(OUT + '.json', JSON.stringify(out, null, 2));
  let bad = 0;
  for (const r of out) {
    const known = KNOWN[r.name];
    const tag = r.ok ? (known ? '✗ strādā, bet ir KNOWN — izņem no saraksta:' : '✓') : (known ? '… zināms (' + known + '):' : '✗');
    if ((r.ok && known) || (!r.ok && !known)) bad++;
    console.log(`  ${tag} ${r.name} — karte ${r.readyMs == null ? '—' : r.readyMs + ' ms'}, izvēlne ${r.menuMs == null ? '—' : r.menuMs + ' ms'}, GPS ${r.gps ? 'jā' : 'nē'}${r.errors.length ? ', kļūdas: ' + r.errors.join(' | ') : ''}`);
  }
  console.log(bad ? `Serveru kļūmju tests: ${bad} neizdevās` : `Serveru kļūmju tests: viss kārtībā (${out.length} scenāriji, ${Object.keys(KNOWN).filter(k => out.some(r => r.name === k)).length} zināmi — gaida labojumu)`);
  process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
