// 7. posms (26.12.2026): iestatījumi — pārlūkā (Playwright, Chromium). Grupas ar virsrakstiem, meklēšana LV / EN / RU (iztulkotajā
// tekstā), „nekas neatrasts”, rezultāts atver lapu, ritina līdz rindai, fokusē slēdzi; atpakaļ — galvenā lapa; 320 px ietilpst.
// Lietošana: node tests/settings-smoke.js <repo mape> <izvades prefikss>
let Q = null;
const { chromium } = require('playwright');
const { guardedLaunch } = require('./prod-guard.js');   // produkcijas datubāze bloķēta
const fs = require('fs'), path = require('path');
const ROOT = process.argv[2] || '.', OUT = process.argv[3] || '/tmp/settings-smoke';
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
  await page.waitForFunction(() => typeof map !== 'undefined' && map && map.isStyleLoaded && map.isStyleLoaded() && typeof onPosition === 'function' && typeof czSetSearchRender === 'function' && typeof toggleSettings === 'function', null, { timeout: 30000 });
  await page.waitForTimeout(1200);
  const r = await page.evaluate(async (Q) => {
    const T = ms => new Promise(r => setTimeout(r, ms));
    const sh = document.getElementById('settings'), inp = document.getElementById('setSearch');
    toggleSettings(true); await T(500);
    const out = {};
    const R = el => { const b = el.getBoundingClientRect(); return { l: Math.round(b.left), r: Math.round(b.right), w: Math.round(b.width), h: Math.round(b.height) }; };
    out.caps = [...sh.querySelectorAll('.set-cap')].map(h => h.textContent.trim());
    out.search = R(inp); out.vw = innerWidth;
    out.placeholder = inp.placeholder;
    const type = async q => { inp.focus(); inp.value = q; inp.dispatchEvent(new Event('input')); await T(150); return [...document.querySelectorAll('#setResults .set-result b')].map(b => b.textContent.trim()); };
    out.q1 = await type(Q.q1);
    out.groupsHiddenWhileSearching = sh.querySelector('.set-groups').hidden;
    out.none = (await type('zzzqqq')).length === 0 && !document.getElementById('setNoResults').hidden;
    out.q2 = await type(Q.q2);
    // Atver pirmo rezultātu
    document.querySelector('#setResults .set-result').click();
    for (let i = 0; i < 30 && !document.querySelector('.set-row.set-hit'); i++) await T(100);   // lēnā CI
    out.page = sh.dataset.page;
    const tgt = document.getElementById(Q.id), row = tgt.closest('.set-row'), b = row.getBoundingClientRect();
    out.inView = b.top >= 0 && b.bottom <= innerHeight;
    out.focused = document.activeElement === tgt;
    out.hit = row.classList.contains('set-hit');
    out.searchCleared = inp.value === '';
    // Pārskats: atrod arī „Konts un dati” (galvenā lapa) un brīdinājumu kategorijas (#catList); rezultāti — pogas saraksta vienumos
    await new Promise(r => setTimeout(r, 1)); document.getElementById('setBack').click(); await T(300);
    out.qAcc = await type(Q.qAcc); out.qCat = await type(Q.qCat);
    out.roles = [...document.querySelectorAll('#setResults > *')].every(li => li.getAttribute('role') === 'listitem' && li.firstElementChild.tagName === 'BUTTON' && !li.firstElementChild.hasAttribute('role'));
    // Segmentētā vadīkla (Tumšais režīms): fokuss redzamajai pogai, ne paslēptajam <select>
    await type(Q.qTheme); document.querySelector('#setResults .set-result').click(); await T(500);
    const ae = document.activeElement; out.themeFocus = { tag: ae.tagName, hidden: ae.getAttribute('aria-hidden'), id: ae.id, cls: ae.className, vis: ae.getBoundingClientRect().width > 0 };
    // Atpakaļ — galvenā lapa ar grupām
    document.getElementById('setBack').click(); await T(300);
    out.back = sh.dataset.page === 'main' && !sh.querySelector('.set-groups').hidden;
    // Rezultāti ietilpst ekrānā (320 px)
    await type(Q.q1);
    out.overflow = [...document.querySelectorAll('#setResults .set-result')].some(x => x.getBoundingClientRect().right > innerWidth + 1);
    return out;
  }, Q);
  await page.screenshot({ path: `${OUT}-${W}x${H}-${lang}.png` });
  r.errs = errs;
  await ctx.close();
  return r;
}
const QS = {
  lv: { qAcc: 'konts', wantAcc: 'Konts un dati', qCat: 'kameras', wantCat: 'Ātruma kameras', qTheme: 'tumšais', q1: '3d', want1: '3D ēkas', q2: 'mph', want2: 'Mērvienības', id: 'unitsSelect', caps: ['Braucot', 'Karte un valoda', 'Konts, privātums un palīdzība'], ph: 'Meklēt iestatījumos' },
  en: { qAcc: 'account', wantAcc: 'Account and data', qCat: 'traffic lights', wantCat: 'Traffic lights', qTheme: 'dark mode', q1: 'dark', want1: 'Dark mode', q2: 'language', want2: 'Language', id: 'langSelect', caps: ['While driving', 'Map and language', 'Account, privacy and help'], ph: 'Search settings' },
  ru: { qAcc: 'аккаунт', wantAcc: null, qCat: 'светофоры', wantCat: 'Светофоры', qTheme: 'тёмный', q1: 'пробки', want1: null, q2: 'язык', want2: 'Язык', id: 'langSelect', caps: ['В поездке', 'Карта и язык', 'Аккаунт, конфиденциальность и помощь'], ph: 'Поиск в настройках' },
};
(async () => {
  const browser = await guardedLaunch(chromium, { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const fails = [], all = {};
  for (const [W, H, lang] of [[390, 844, 'lv'], [320, 568, 'en'], [360, 640, 'ru']]) {
    Q = QS[lang];
    const r = await run(browser, W, H, 'set', lang, false), tag = `${W}×${H} ${lang}`;
    all[tag] = r;
    if (JSON.stringify(r.caps) !== JSON.stringify(Q.caps)) fails.push(`${tag}: grupas ${JSON.stringify(r.caps)}`);
    if (r.placeholder !== Q.ph) fails.push(`${tag}: meklēšanas lauks „${r.placeholder}”`);
    if (r.search.h < 44 || r.search.r > r.vw) fails.push(`${tag}: meklēšanas lauks ${JSON.stringify(r.search)}`);
    if (!r.q1.length || (Q.want1 && !r.q1.includes(Q.want1))) fails.push(`${tag}: „${Q.q1}” → ${JSON.stringify(r.q1)}`);
    if (!r.groupsHiddenWhileSearching) fails.push(`${tag}: meklējot grupas jāpaslēpj`);
    if (!r.none) fails.push(`${tag}: „nekas neatrasts” nerādās`);
    if (r.q2[0] !== Q.want2) fails.push(`${tag}: „${Q.q2}” → ${JSON.stringify(r.q2)} (jābūt pirmajam ${Q.want2})`);
    if (!r.inView || !r.focused || !r.hit || !r.searchCleared) fails.push(`${tag}: rezultāts neatvēra rindu ${JSON.stringify({ page: r.page, inView: r.inView, focused: r.focused, hit: r.hit })}`);
    if (!r.back) fails.push(`${tag}: atpakaļ — nav galvenās lapas`);
    if (!r.qAcc.length || (Q.wantAcc && !r.qAcc.includes(Q.wantAcc))) fails.push(`${tag}: „${Q.qAcc}” → ${JSON.stringify(r.qAcc)}`);
    if (!r.qCat.includes(Q.wantCat)) fails.push(`${tag}: „${Q.qCat}” → ${JSON.stringify(r.qCat)}`);
    if (!r.roles) fails.push(`${tag}: rezultātiem jābūt pogām saraksta vienumos`);
    if (r.themeFocus.tag !== 'BUTTON' || r.themeFocus.hidden === 'true' || !r.themeFocus.vis) fails.push(`${tag}: tumšā režīma rinda — fokuss ${JSON.stringify(r.themeFocus)}`);
    if (r.overflow) fails.push(`${tag}: rezultāti neietilpst ekrānā`);
    if (r.errs.length) fails.push(`${tag}: lapas kļūdas ${r.errs.join(' | ')}`);
  }
  await browser.close();
  fs.writeFileSync(OUT + '.json', JSON.stringify(all, null, 1));
  if (fails.length) { console.log('NEIZDEVĀS:\n  ' + fails.join('\n  ')); process.exit(1); }
  console.log('Iestatījumi: viss kārtībā (meklēšana LV / EN / RU, grupas, rezultāts atver rindu, 320 px)');
})().catch(e => { console.error(e); process.exit(1); });
