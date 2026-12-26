// 8. posms (26.12.2026): „Beigt” ar apstiprinājumu — pārlūkā (Playwright, Chromium). Jautājums parādās, navigācija turpinās;
// „Turpināt” aizver; otrs „Beigt” pieskāriens aizver (nebeidz); pati aizveras; „Beigt” beidz; pēc ierašanās — bez jautājuma.
// Lietošana: node tests/end-smoke.js <repo mape> <izvades prefikss>
const { chromium } = require('playwright');
const { guardedLaunch } = require('./prod-guard.js');   // produkcijas datubāze bloķēta
const fs = require('fs'), path = require('path');
const ROOT = process.argv[2] || '.', OUT = process.argv[3] || '/tmp/end-smoke';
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
  await page.waitForFunction(() => typeof map !== 'undefined' && map && map.isStyleLoaded && map.isStyleLoaded() && typeof onPosition === 'function' && typeof czEndAsk === 'function', null, { timeout: 30000 });
  await page.waitForTimeout(1200);
  const r = await page.evaluate(async () => {
    const T = ms => new Promise(r => setTimeout(r, ms));
    const LAT = 56.95, LNG = 24.10, KX = 111320 * Math.cos(LAT * Math.PI / 180), E = 3000, line = [];
    for (let d = 0; d <= E; d += 100) line.push([LNG + d / KX, LAT]);
    const rt = parseOsrmRoute({ distance: E, duration: E / 14, legs: [{ steps: [
      { geometry: { coordinates: line }, maneuver: { type: 'depart', location: line[0], bearing_after: 90 }, distance: E, duration: E / 14, name: 'Jūrmalas gatve' },
      { geometry: { coordinates: [line[line.length - 1], line[line.length - 1]] }, maneuver: { type: 'arrive', location: line[line.length - 1] }, distance: 0, duration: 0, name: '' } ] }] });
    let a = 0; const ms = 13;
    const fix = () => { const p = routePointAt(rt, a); onPosition({ timestamp: Date.now(), coords: { latitude: p.lat, longitude: p.lng, speed: ms, heading: 90, accuracy: 5 } }); };
    const start = async () => { fix(); await T(200); addSign(LAT, LNG + (a + 300) / KX, { cat: 'camera', kind: 'camera', title: 'Ātruma kamera', camLimit: 50 }); state.nav.dest = { lat: LAT, lng: line[line.length - 1][0], name: 'x' }; state.nav.route = rt; signs.setRoute(rt); startNav(); for (let i = 0; i < 6; i++) { a += 30; fix(); await T(250); } await T(600); };
    const box = document.getElementById('endConfirm'), end = document.getElementById('endNav');
    const R = el => { const b = el.getBoundingClientRect(); return { t: Math.round(b.top), b: Math.round(b.bottom), l: Math.round(b.left), r: Math.round(b.right) }; };
    const out = {};
    await start();
    end.click(); await T(450);
    out.ask = { shown: !box.hidden, active: state.nav.active, focus: document.activeElement && document.activeElement.id, title: document.getElementById('endConfirmT').textContent, keep: document.getElementById('endKeep').textContent, yes: document.getElementById('endYes').textContent,
      box: R(box), bar: R(document.querySelector('.bottombar')), speedo: R(document.getElementById('limitBadge')), ns: document.getElementById('nextSign').hidden ? null : R(document.getElementById('nextSign')), endBtn: R(end), vw: innerWidth, vh: innerHeight, keepH: Math.round(document.getElementById('endKeep').getBoundingClientRect().height), role: box.getAttribute('role') };
    await new Promise(r => setTimeout(r, 0));
    document.getElementById('endKeep').click(); await T(200);
    out.keep = { shown: !box.hidden, active: state.nav.active, focus: document.activeElement && document.activeElement.id };
    end.click(); await T(200); end.click(); await T(200);
    out.twice = { shown: !box.hidden, active: state.nav.active };                         // otrs pieskāriens „Beigt” — aizver, nebeidz
    CZ_END_ASK.ms = 600; end.click(); await T(900);
    out.timeout = { shown: !box.hidden, active: state.nav.active, focus: document.activeElement && document.activeElement.id };
    // Escape aizver; navigācija beidzas citādi (piem., Braucieni) — kartīte pazūd
    CZ_END_ASK.ms = 8000; end.click(); await T(200);
    document.getElementById('endKeep').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await T(150);
    out.esc = { shown: !box.hidden, active: state.nav.active };
    end.click(); await T(200); document.getElementById('endYes').click(); await T(300);
    out.yes = { shown: !box.hidden, active: state.nav.active, navCls: document.documentElement.classList.contains('navigating') };
    await start(); state.nav.arrived = true; end.click(); await T(300);
    out.arrived = { shown: !box.hidden, active: state.nav.active };                     // pēc ierašanās — bez jautājuma
    return out;
  });
  await page.screenshot({ path: `${OUT}-${W}x${H}-${lang}.png` });
  r.errs = errs;
  await ctx.close();
  return r;
}
const TXT = { lv: ['Beigt navigāciju?', 'Turpināt', 'Beigt'], en: ['End navigation?', 'Continue', 'End'], ru: ['Завершить навигацию?', 'Продолжить', 'Завершить'] };
(async () => {
  const browser = await guardedLaunch(chromium, { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const fails = [], all = {};
  for (const [W, H, lang] of [[390, 844, 'lv'], [320, 568, 'ru'], [844, 390, 'en']]) {
    const r = await run(browser, W, H, 'end', lang, false), tag = `${W}×${H} ${lang}`, A = r.ask;
    all[tag] = r;
    if (!A.shown || !A.active || A.focus !== 'endKeep' || A.role !== 'alertdialog') fails.push(`${tag}: „Beigt” — jautājums ${JSON.stringify({ shown: A.shown, active: A.active, focus: A.focus })}`);
    if (JSON.stringify([A.title, A.keep, A.yes]) !== JSON.stringify(TXT[lang])) fails.push(`${tag}: teksti ${JSON.stringify([A.title, A.keep, A.yes])}`);
    if (A.box.l < 0 || A.box.r > A.vw || A.box.t < 0 || A.box.b > A.vh) fails.push(`${tag}: kartīte ārpus ekrāna ${JSON.stringify(A.box)}`);
    if (A.box.b > A.bar.t) fails.push(`${tag}: kartīte pārklāj apakšējo joslu ${JSON.stringify([A.box, A.bar])}`);
    if (A.keepH < 48) fails.push(`${tag}: pogas < 48 px`);
    if (r.keep.shown || !r.keep.active || r.keep.focus !== 'endNav') fails.push(`${tag}: „Turpināt” ${JSON.stringify(r.keep)}`);
    if (r.twice.shown || !r.twice.active) fails.push(`${tag}: otrs „Beigt” pieskāriens ${JSON.stringify(r.twice)}`);
    if (r.timeout.shown || !r.timeout.active || r.timeout.focus !== 'endNav') fails.push(`${tag}: pati neaizvērās / fokuss ${JSON.stringify(r.timeout)}`);
    if (r.esc.shown || !r.esc.active) fails.push(`${tag}: Escape ${JSON.stringify(r.esc)}`);
    const ov = (a, b) => a && b && a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b;
    if (ov(A.box, A.speedo) || ov(A.box, A.ns)) fails.push(`${tag}: kartīte aizsedz spidometru / brīdinājumu ${JSON.stringify([A.box, A.speedo, A.ns])}`);
    if (A.box.l > A.endBtn.r || A.box.r < A.endBtn.l) fails.push(`${tag}: kartīte nav pie „Beigt” pogas (kolonnā) ${JSON.stringify([A.box, A.endBtn])}`);
    if (r.yes.shown || r.yes.active || r.yes.navCls) fails.push(`${tag}: „Beigt” apstiprināts — navigācija nebeidzās ${JSON.stringify(r.yes)}`);
    if (r.arrived.shown || r.arrived.active) fails.push(`${tag}: pēc ierašanās — jābeidz bez jautājuma ${JSON.stringify(r.arrived)}`);
    if (r.errs.length) fails.push(`${tag}: lapas kļūdas ${r.errs.join(' | ')}`);
  }
  await browser.close();
  fs.writeFileSync(OUT + '.json', JSON.stringify(all, null, 1));
  if (fails.length) { console.log('NEIZDEVĀS:\n  ' + fails.join('\n  ')); process.exit(1); }
  console.log('„Beigt” ar apstiprinājumu: viss kārtībā (Turpināt / Beigt / pati aizveras / pēc ierašanās bez jautājuma; LV / RU 320 / EN ainava)');
})().catch(e => { console.error(e); process.exit(1); });
