// Vizuālā pārveide, 4. posms (25.12.2026): brīdinājuma josla A „Josla” apakšā — pārlūkā (Playwright, Chromium).
// Navigācijā (50 km/h, radars / dzelzceļa pārbrauktuve priekšā) dažādos ekrānos (390×844, 375×667, 360×640, 320×568) un stāvokļos
// (parasti, karte pabīdīta, „Vai policija vēl bija tur?”, atvērts „Ziņot”): josla nedrīkst aizsegt braucēja bultiņu, apakšējo joslu,
// spidometru, „Pārskats”, sānu pogas, manevra kartīti; to nedrīkst aizsegt atvērts panelis / jautājums. EN/RU — teksts DOM netiek
// pārrakstīts katrā atjauninājumā (ekrāna lasītājs). Lietotāju ziņojumi (citu „Policija”, mans „Bedre uz ceļa”) — tajā pašā joslā. Lietošana: node tests/alert-smoke.js <repo mape> <izvades prefikss>
const { chromium } = require('playwright');
const { guardedLaunch } = require('./prod-guard.js');   // produkcijas datubāze bloķēta
const fs = require('fs'), path = require('path');
const ROOT = process.argv[2] || '.', OUT = process.argv[3] || '/tmp/alert-smoke';
const STYLE = { version: 8, sources: {}, layers: [{ id: 'background', type: 'background', paint: { 'background-color': '#1b2638' } }] };
const mime = f => /\.m?js$/.test(f) ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : f.endsWith('.html') ? 'text/html' : f.endsWith('.json') ? 'application/json' : f.endsWith('.svg') ? 'image/svg+xml' : f.endsWith('.png') ? 'image/png' : 'application/octet-stream';

async function run(browser, W, H, mode, lang) {
  const ctx = await browser.newContext({ timezoneId: 'Europe/Riga', serviceWorkers: 'block', viewport: { width: W, height: H }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: { lv: 'lv-LV', en: 'en-US', ru: 'ru-RU' }[lang] });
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
  await page.waitForFunction(() => typeof map !== 'undefined' && map && map.isStyleLoaded && map.isStyleLoaded() && typeof onPosition === 'function', null, { timeout: 30000 });
  await page.waitForTimeout(1200);
  const r = await page.evaluate(async mode => {
    const T = ms => new Promise(r => setTimeout(r, ms));
    const LAT = 56.95, LNG = 24.10, KX = 111320 * Math.cos(LAT * Math.PI / 180), E = 3000, line = [];
    for (let d = 0; d <= E; d += 100) line.push([LNG + d / KX, LAT]);
    const rt = parseOsrmRoute({ distance: E, duration: E / 14, legs: [{ steps: [
      { geometry: { coordinates: line }, maneuver: { type: 'depart', location: line[0], bearing_after: 90 }, distance: E, duration: E / 14, name: 'Jūrmalas gatve' },
      { geometry: { coordinates: [line[line.length - 1], line[line.length - 1]] }, maneuver: { type: 'arrive', location: line[line.length - 1] }, distance: 0, duration: 0, name: '' } ] }] });
    const ms = 50 / 3.6; let a = 0;
    const fix = () => { const p = routePointAt(rt, a); onPosition({ timestamp: Date.now(), coords: { latitude: p.lat, longitude: p.lng, speed: ms, heading: 90, accuracy: 5 } }); };
    fix(); await T(300);
    if (mode === 'police' || mode === 'pothole') {   // lietotāju ziņojumi (citu / mans) — tajā pašā joslā
      alerts.add({ id: 'test:' + mode, type: mode, lat: LAT, lng: LNG + 300 / KX, heading: 90, source: mode === 'police' ? 'shared' : 'user', title: ALERT_TYPES[mode].label,
        info: '', createdAt: Date.now(), expiresAt: Date.now() + 3600e3 });
    } else if (mode === 'rail') addSign(LAT, LNG + 300 / KX, { cat: 'rail', kind: 'rail', title: 'Dzelzceļa pārbrauktuve', barrier: false });
    else addSign(LAT, LNG + 300 / KX, { cat: 'camera', kind: 'camera', title: 'Ātruma kamera', camLimit: 50 });
    state.nav.dest = { lat: LAT, lng: line[line.length - 1][0], name: 'x' }; state.nav.route = rt; signs.setRoute(rt); startNav();
    for (let i = 0; i < 6; i++) { a += ms * 0.5; fix(); await T(500); }
    if (mode === 'moved') { state.follow = false; if (typeof czGest !== 'undefined') czGest.mode = 'pan'; syncRecenter(); }
    if (mode === 'prompt') { const b = document.createElement('div'); b.id = 'repPrompt'; b.className = 'rep-prompt show'; b.style.height = '120px'; b.textContent = 'Vai policija vēl bija tur?'; document.body.appendChild(b); }
    if (mode === 'report') { document.getElementById('reportSheet').hidden = false; }
    // 26.12.2026: augstāks panelis (citi fonti / garāks saraksts — CI tas bija ~20 px augstāks) — josla tik augstu, ka bultiņai kamera jāpaceļ
    if (mode === 'report-tall') { const s = document.getElementById('reportSheet'); s.hidden = false; s.style.minHeight = Math.round(innerHeight * 0.56) + 'px'; }
    // Teksta pārrakstīšanas skaitītājs (EN/RU — i18n tulko; nedrīkst rakstīt LV no jauna katrā atjauninājumā)
    let writes = 0; const mo = new MutationObserver(l => { writes += l.length; }); mo.observe(document.getElementById('nextSignTitle'), { childList: true, characterData: true, subtree: true });
    for (let i = 0; i < 6; i++) { if (mode !== 'moved') { a += ms * 0.1; fix(); } else navAlertsUpdate(); await T(400); }
    mo.disconnect();
    await T(800);
    // kamera (nav-guide.js) bultiņu paceļ maigi — gaida, līdz bultiņas vieta vairs nemainās (lēnā CI)
    for (let i = 0, prev = ''; i < 25; i++) { const m = document.querySelector('.me-icon'), cur = m ? JSON.stringify(m.getBoundingClientRect()) : ''; if (cur === prev) break; prev = cur; await T(150); }
    const R = el => { if (!el || el.hidden || !el.getClientRects().length) return null; const b = el.getBoundingClientRect(); return b.width && b.height ? { l: b.left, t: b.top, r: b.right, b: b.bottom } : null; };
    const ns = R(document.getElementById('nextSign'));
    const me = document.querySelector('.me-icon');
    const others = { puck: R(me && (me.querySelector('svg, img') || me)), bar: R(document.getElementById('bottombar')), speedo: R(document.getElementById('limitBadge')),
      overview: R(document.getElementById('overviewBtn')), fabs: R(document.querySelector('.fab-stack')), banner: R(document.getElementById('navBanner')), pill: R(document.querySelector('.nav-pill.on')),
      prompt: R(document.querySelector('.rep-prompt.show')), sheet: R(document.querySelector('.sheet:not([hidden])')) };
    const over = (x, y) => x && y && Math.min(x.r, y.r) - Math.max(x.l, y.l) > 0.5 && Math.min(x.b, y.b) - Math.max(x.t, y.t) > 0.5;
    const card = document.getElementById('nextSign'), covered = !!(card && card.classList.contains('ns-covered') && getComputedStyle(card).visibility === 'hidden');
    const hits = covered ? [] : ns ? Object.entries(others).filter(([k, b]) => over(ns, b)).map(([k]) => k) : ['nav brīdinājuma'];
    const sp = others.speedo, hitsSp = sp ? ['overview', 'banner', 'fabs'].filter(k => over(sp, others[k])) : [];
    return { covered, ns, hits, hitsSp, writes, text: (document.getElementById('nextSignTitle') || {}).textContent, out: ns && (ns.l < 0 || ns.r > innerWidth || ns.t < 0) };
  }, mode);
  await page.screenshot({ path: `${OUT}-${W}x${H}-${mode}-${lang}.png` });
  r.errs = errs;
  await ctx.close();
  return r;
}
(async () => {
  const browser = await guardedLaunch(chromium, { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const fails = [], all = {};
  const cases = [];
  for (const [W, H] of [[390, 844], [375, 667], [360, 640], [320, 568]]) for (const mode of ['camera', 'rail', 'moved', 'prompt']) cases.push([W, H, mode, 'lv']);
  cases.push([390, 844, 'police', 'lv'], [360, 640, 'pothole', 'lv'], [390, 844, 'report', 'lv'], [390, 844, 'report-tall', 'lv'], [390, 844, 'camera', 'ru'], [320, 568, 'rail', 'ru'], [375, 667, 'camera', 'en']);
  for (const [W, H, mode, lang] of cases) {
    const r = await run(browser, W, H, mode, lang), tag = `${W}×${H} ${mode} ${lang}`;
    all[tag] = r;
    if (mode === 'report-tall' && W === 390 && !r.covered && r.hits.length) fails.push(`${tag}: augstam panelim josla jāpaslēpj (nav vietas)`);
    if (mode === 'report' && r.covered) fails.push(`${tag}: parastam panelim josla redzama virs tā`);
    if (r.hits.length) fails.push(`${tag}: josla pārklājas ar ${r.hits.join(', ')} ${JSON.stringify(r.ns)}`);
    if (r.hitsSp.length) fails.push(`${tag}: spidometrs pārklājas ar ${r.hitsSp.join(', ')}`);
    if (r.out) fails.push(`${tag}: josla ārpus ekrāna`);
    const want = { police: 'Policija', pothole: 'Bedre uz ceļa' }[mode];
    if (want && r.text !== want) fails.push(`${tag}: lietotāja ziņojums joslā nerādās (${JSON.stringify(r.text)})`);
    if (r.writes > 2) fails.push(`${tag}: nosaukums pārrakstīts ${r.writes}× (ekrāna lasītājs)`);
    if (r.errs.length) fails.push(`${tag}: lapas kļūdas ${r.errs.join(' | ')}`);
  }
  await browser.close();
  fs.writeFileSync(OUT + '.json', JSON.stringify(all, null, 1));
  if (fails.length) { console.log('NEIZDEVĀS:\n  ' + fails.join('\n  ')); process.exit(1); }
  console.log(`Brīdinājuma josla: viss kārtībā (${cases.length} gadījumi)`);
})().catch(e => { console.error(e); process.exit(1); });
