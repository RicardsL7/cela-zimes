// Z4 (audits): piekrišanas logs (PR #7) mazā ekrānā — vai visas „Pēc izvēles” izvēles un poga „Piekrītu” redzamas bez ritināšanas.
// Playwright (Chromium): LV / EN / RU × 360×640, 375×667, 390×844. Mēra ar lietotnes fontiem (fonts/) vai DejaVu Sans
// kirilicai (platākais izplatītais). Ekrānuzņēmumi: <izvade>-<valoda>-<platums>x<augstums>.png.
// Lietošana: node tests/gate-fit.js <vietnes mape> <izvade>   (izeja 1, ja kas nav redzams)
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const { guardedLaunch } = require('./prod-guard.js');   // 17.12: produkcijas datubāze bloķēta
const [ROOT, OUT] = process.argv.slice(2);
const mime = f => /\.m?js$/.test(f) ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : f.endsWith('.html') ? 'text/html' : f.endsWith('.json') ? 'application/json'
  : f.endsWith('.svg') ? 'image/svg+xml' : f.endsWith('.png') ? 'image/png' : f.endsWith('.woff2') ? 'font/woff2' : f.endsWith('.woff') ? 'font/woff' : 'application/octet-stream';
(async () => {
  const browser = await guardedLaunch(chromium, { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const bad = [], all = {};
  for (const lang of ['lv', 'en', 'ru']) for (const [w, h] of [[320, 568], [360, 640], [375, 667], [390, 844]]) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, timezoneId: 'Europe/Riga',
      locale: { lv: 'lv-LV', en: 'en-US', ru: 'ru-RU' }[lang], serviceWorkers: 'block' });
    await ctx.addInitScript(l => { try { localStorage.setItem('cz.lang', l); localStorage.removeItem('cz.consent'); } catch (e) {} }, lang);
    await ctx.route('**/*', route => {
      const u = new URL(route.request().url());
      if (u.hostname === 'app.test') {
        const f = path.join(ROOT, decodeURIComponent(u.pathname === '/' ? '/index.html' : u.pathname));
        return fs.existsSync(f) && fs.statSync(f).isFile() ? route.fulfill({ status: 200, body: fs.readFileSync(f), headers: { 'content-type': mime(f) } }) : route.fulfill({ status: 404, body: '' });
      }
      if (u.hostname === 'fonts.googleapis.com' || u.hostname === 'fonts.gstatic.com') return route.continue();
      return route.fulfill({ status: 503, body: '', headers: { 'access-control-allow-origin': '*' } });
    });
    const page = await ctx.newPage();
    await page.goto('https://app.test/index.html');
    await page.waitForFunction(l => document.documentElement.lang === l && !document.getElementById('consentGate').hidden
      && document.querySelectorAll('#gateFeatures input[data-feat]').length > 0, lang, { timeout: 30000 });
    // Trešā izvēle (B3 „zīmju pārbaude” — PR #4) vēl var nebūt reģistrēta: pievieno līdzīga garuma testa rindu, lai pārbaude
    // aptver 3 slēdžus (audits 09.12: „redzams 1 no 3”)
    await page.evaluate(l => {
      if (CZ_FEATURES.length >= 3) return;
      const T = { lv: ['Pārbaudīt zīmes par monētām', 'Stāvot jautā, vai zīme vēl ir; atbilde un aptuvenā vieta — pārbaudei.'],
        en: ['Check signs for coins', 'When stopped, asks whether a sign is still there; the answer and approximate place — for the check.'],
        ru: ['Проверять знаки за монеты', 'На стоянке спрашивает, есть ли ещё знак; ответ и примерное место — для проверки.'] }[l];
      czFeatureRegister({ id: 'test_third', name: T[0], desc: T[1], short: T[1], get: () => false, set: () => {} });
      czGateFeaturesRender();
    }, lang);
    await page.addStyleTag({ content: ':root { --font-body: "Barlow", "DejaVu Sans", sans-serif !important; --font-sign: "Barlow Condensed", "DejaVu Sans Condensed", "DejaVu Sans", sans-serif !important; }' });
    await page.evaluate(() => document.fonts && document.fonts.ready);
    await page.waitForTimeout(300); // kā lietotājs: pēc pāris kadriem (bultiņa pārrēķinās, kad mainās saturs)
    const r = await page.evaluate(() => {
      const vh = innerHeight, vis = el => { const b = el.getBoundingClientRect(); return b.top >= 0 && b.bottom <= vh + 0.5 && b.height > 0; };
      const card = document.querySelector('.consent-card[data-step="ask"]');
      const sw = [...document.querySelectorAll('#gateFeatures input[data-feat]')];
      const rows = [...document.querySelectorAll('#gateFeatures .gf-row')];
      const btns = document.querySelector('.consent-card[data-step="ask"] .consent-btns').getBoundingClientRect();
      // redzams = rinda ekrānā un nav aiz pielīmētās pogu joslas
      const shown = rows.map(rw => { const b = rw.getBoundingClientRect(); return vis(rw) && b.bottom <= btns.top + 0.5; });
      return { n: sw.length, shown: shown.filter(Boolean).length, go: vis(document.querySelector('.consent-go')), decline: vis(document.querySelector('.consent-decline')),
        scroll: card.scrollHeight - card.clientHeight, links: vis(document.querySelector('.consent-links')), title: vis(document.getElementById('consentTitle')),
        free: Math.round(innerHeight - card.getBoundingClientRect().top - card.scrollHeight),   // vieta, kas paliek (≥ 0 — viss ietilpst)
        cue: card.classList.contains('more-below') && vis(document.querySelector('.consent-more-cue')) };
    });
    await page.screenshot({ path: `${OUT}-${lang}-${w}x${h}.png` });
    all[`${lang} ${w}x${h}`] = r;
    const p = [];
    // Stingri (visas izvēles bez ritināšanas) — ar lietotnes fontiem: Barlow (fonts/) un krieviski Fira (Z3, fonts/firasans-*).
    // Ja to nav (piem. zars bez A1 / Z3), pietiek ar bultiņu „vēl izvēles” virs pogām.
    const has = f => fs.existsSync(path.join(ROOT, 'fonts')) && fs.readdirSync(path.join(ROOT, 'fonts')).some(x => x.startsWith(f));
    const strict = has('barlow-') && (lang !== 'ru' || has('firasans-'));
    r.strict = strict;
    if (r.shown < r.n && (strict || !r.cue)) p.push(`redzamas ${r.shown} no ${r.n} izvēlēm` + (strict ? '' : ' un nav bultiņas „vēl izvēles”'));
    if (!r.go || !r.decline) p.push('pogas nav redzamas');
    if (!r.title) p.push('virsraksts nav redzams');
    if (!r.links) p.push('saites uz noteikumiem / politiku nav redzamas');
    if (p.length) bad.push(`${lang} ${w}×${h}: ` + p.join('; ') + ' ' + JSON.stringify(r));   // mērījumi CI žurnālā (fonti CI atšķiras)
    await ctx.close();
  }
  fs.writeFileSync(OUT + '.json', JSON.stringify(all, null, 1));
  await browser.close();
  if (bad.length) { console.log('NAV REDZAMS BEZ RITINĀŠANAS:\n  ' + bad.join('\n  ')); process.exit(1); }
  console.log('Piekrišanas logs: viss redzams bez ritināšanas (LV / EN / RU, 320×568, 360×640, 375×667, 390×844)' + (Object.values(all).some(r => !r.strict) ? ' — bez lietotnes fontiem daļā: ar bultiņu „vēl izvēles”' : ''));
})().catch(e => { console.error(e); process.exit(1); });
