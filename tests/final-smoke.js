// Gala pārskats (26.12.2026), PR 1 — pārlūkā: brīdinājuma josla ainavā uz zema ekrāna, RU „м/км”, paziņojums navigācijā zem
// manevra kartītes, „Beigt navigāciju?” nepārklāj kartīti / sānu pogas / spidometru / brīdinājumu, „Esi klāt!” pēc ierašanās paliek.
// Lietošana: node tests/final-smoke.js <repo mape> <izvades prefikss>
const { chromium } = require('playwright');
const { guardedLaunch } = require('./prod-guard.js');   // produkcijas datubāze bloķēta
const fs = require('fs'), path = require('path');
const ROOT = process.argv[2] || '.', OUT = process.argv[3] || '/tmp/final-smoke';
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
  await page.waitForFunction(() => typeof map !== 'undefined' && map && map.isStyleLoaded && map.isStyleLoaded() && typeof onPosition === 'function' && typeof czEndAsk === 'function' && typeof nbArrive === 'function', null, { timeout: 30000 });
  await page.waitForTimeout(1200);
  const r = await page.evaluate(async () => {
    const T = ms => new Promise(r => setTimeout(r, ms));
    const LAT = 56.95, LNG = 24.10, KX = 111320 * Math.cos(LAT * Math.PI / 180), E = 900, line = [];
    for (let d = 0; d <= E; d += 50) line.push([LNG + d / KX, LAT]);
    const turn = [line[line.length - 1], [line[line.length - 1][0], LAT + 300 / 111320]];
    const rt = parseOsrmRoute({ distance: E + 300, duration: 90, legs: [{ steps: [
      { geometry: { coordinates: line }, maneuver: { type: 'depart', location: line[0], bearing_after: 90 }, distance: E, duration: 60, name: 'Jūrmalas gatve' },
      { geometry: { coordinates: turn }, maneuver: { type: 'turn', modifier: 'left', location: turn[0], bearing_before: 90, bearing_after: 0 }, distance: 300, duration: 30, name: 'Dubultu iela' },
      { geometry: { coordinates: [turn[1], turn[1]] }, maneuver: { type: 'arrive', location: turn[1] }, distance: 0, duration: 0, name: '' } ] }] });
    let a = 0; const ms = 13;
    const fix = () => { const p = routePointAt(rt, Math.min(a, rt.cum[rt.cum.length - 1])); onPosition({ timestamp: Date.now(), coords: { latitude: p.lat, longitude: p.lng, speed: ms, heading: 90, accuracy: 5 } }); };
    const R = el => { if (!el || el.hidden || !el.getClientRects().length) return null; const b = el.getBoundingClientRect(); return { l: Math.round(b.left), r: Math.round(b.right), t: Math.round(b.top), b: Math.round(b.bottom), h: Math.round(b.height) }; };
    const out = {};
    fix(); await T(200);
    addSign(LAT, LNG + 220 / KX, { cat: 'camera', kind: 'camera', title: 'Ātruma kamera', camLimit: 50 });
    state.nav.dest = { lat: turn[1][1], lng: turn[1][0], name: 'Centrs' }; state.nav.route = rt; signs.setRoute(rt); startNav();
    for (let i = 0; i < 6; i++) { a += 15; fix(); await T(250); }
    await T(800);
    const ns = document.getElementById('nextSign'), title = ns.querySelector('.ns-title');
    out.ns = R(ns); out.titleH = title ? Math.round(title.getBoundingClientRect().height) : null; out.titleLH = title ? parseFloat(getComputedStyle(title).lineHeight) || 21.6 : null;
    out.dist = (ns.querySelector('.ns-dist') || {}).textContent || '';   // „Pēc 200 m” / „Через 200 м”
    // Paziņojums navigācijā — zem manevra kartītes
    czToast('Pārbaude'); await T(500);
    out.toast = R(document.querySelector('.pk-toast.show')); out.ban = R(document.getElementById('navBanner'));
    // „Beigt navigāciju?” — nepārklāj manevra kartīti, sānu pogas, spidometru, brīdinājumu
    document.getElementById('endNav').click(); await T(500);
    out.endBox = R(document.getElementById('endConfirm')); out.fab = R(document.querySelector('.fab-stack')); out.spd = R(document.getElementById('limitBadge')); out.ns2 = R(ns); out.ban2 = R(document.getElementById('navBanner')); out.bar = R(document.querySelector('.bottombar'));
    document.getElementById('endKeep').click(); await T(200);
    // Ierašanās: „Esi klāt!” paliek, kamēr GPS turpina ziņot
    a = rt.cum[rt.cum.length - 1] - 5; fix(); await T(300);
    const seen = [];
    for (let i = 0; i < 10; i++) { fix(); await T(200); seen.push(document.getElementById('navDist').textContent); }
    out.arrive = seen;
    return out;
  });
  await page.screenshot({ path: `${OUT}-${W}x${H}-${lang}.png` });
  r.errs = errs;
  await ctx.close();
  return r;
}
(async () => {
  const browser = await guardedLaunch(chromium, { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const fails = [], all = {};
  const ARR = { lv: 'Esi klāt!', en: "You've arrived!", ru: 'Вы на месте!' };
  for (const [W, H, lang] of [[667, 375, 'ru'], [568, 320, 'lv'], [844, 390, 'en'], [320, 568, 'ru'], [390, 844, 'lv']]) {
    const r = await run(browser, W, H, 'nav', lang, false), tag = `${W}×${H} ${lang}`, land = W > H;
    all[tag] = r;
    const ov = (x, y) => x && y && x.l < y.r && y.l < x.r && x.t < y.b && y.t < x.b;
    if (r.ns && r.titleH > r.titleLH * 2.2) fails.push(`${tag}: brīdinājuma nosaukums > 2 rindas (${r.titleH} px)`);
    if (r.ns && r.ns.h > 110) fails.push(`${tag}: brīdinājuma josla ${r.ns.h} px augsta`);
    if (lang === 'ru' && !/\d\s?(м|км)\s*$/.test(r.dist)) fails.push(`${tag}: RU attālums „${r.dist}”`);
    if (lang !== 'ru' && /м|км/.test(r.dist)) fails.push(`${tag}: attālums „${r.dist}”`);
    if (!r.toast || (r.ban && r.toast.t < r.ban.b)) fails.push(`${tag}: paziņojums aizsedz kartīti ${JSON.stringify([r.toast, r.ban])}`);
    for (const [k, v] of [['manevra kartīti', r.ban2], ['sānu pogas', r.fab], ['spidometru', r.spd], ['brīdinājumu', r.ns2]]) if (ov(r.endBox, v)) fails.push(`${tag}: „Beigt?” pārklāj ${k} ${JSON.stringify([r.endBox, v])}`);
    if (!r.endBox || r.endBox.t < 0 || r.endBox.b > H) fails.push(`${tag}: „Beigt?” ārpus ekrāna ${JSON.stringify(r.endBox)}`);
    const bad = r.arrive.filter(t => t !== ARR[lang]);
    if (bad.length) fails.push(`${tag}: pēc ierašanās kartītē ${JSON.stringify(r.arrive)}`);
    if (r.errs.length) fails.push(`${tag}: lapas kļūdas ${r.errs.join(' | ')}`);
  }
  await browser.close();
  fs.writeFileSync(OUT + '.json', JSON.stringify(all, null, 1));
  if (fails.length) { console.log('NEIZDEVĀS:\n  ' + fails.join('\n  ')); process.exit(1); }
  console.log('Gala labojumi: viss kārtībā (ainavas josla, RU м/км, paziņojums zem kartītes, „Beigt?” vieta, „Esi klāt!” paliek)');
})().catch(e => { console.error(e); process.exit(1); });
