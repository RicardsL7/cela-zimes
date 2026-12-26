// Piekrišanas plūsma (25.12.2026; agrāk — Z4 viena loga mērījums): 1. lapa „Noteikumi” → 2. lapa „Kopienas funkcijas” → „Gatavs”.
// Playwright (Chromium), BEZ interneta (visi citi serveri — 503): LV / EN / RU × 320×568, 360×640, 375×667, 390×844 + ainava 844×390, 667×375;
// tumšā (A) un gaišā (B) tēma. Pārbauda:
//   • 1. lapa: virsraksts, valodas (4 pogas ≥ 40 px), „Piekrītu” un „Nepiekrītu” redzami, pogu josla ekrānā, nekas nepārplīst sāniski;
//     „Piekrītu” neiedegas, kamēr nav izlasīts līdz beigām (ja ietilpst — uzreiz); poga nekad nav disabled / aria-disabled;
//     nospiežot pirms beigām — noritina, nevis turpina; izlasīts → iedegas (zaļa) → saglabā cz.consent → 2. lapa.
//   • 2. lapa: „Nē, paldies” un „Piekrītu” vienā augstumā, „Pielāgot” redzams; slēdži izslēgti; izvēle (LV — „Nē, paldies”, EN — „Piekrītu”,
//     RU — „Pielāgot”: tikai tēls kartē) → „Gatavs” ar atbilstošu tekstu → pēc ~2 s pati uz karti; saglabāts cz.feature.* (via: gate).
//   • Valodas maiņa 2. lapā (pārlādē) → atkal 2. lapa jau citā valodā. Esošs lietotājs — nekā; vecāka piekrišana (consent: true izmaiņa) —
//     tikai 1. lapa ar „kas mainījies”, bez 2. lapas.
// Ekrānuzņēmumi: <izvade>-<valoda>-<platums>x<augstums>-<solis>.png. Lietošana: node tests/gate-fit.js <vietnes mape> <izvade>
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const { guardedLaunch } = require('./prod-guard.js');   // 17.12: produkcijas datubāze bloķēta
const [ROOT, OUT] = process.argv.slice(2);
const mime = f => /\.m?js$/.test(f) ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : f.endsWith('.html') ? 'text/html' : f.endsWith('.json') ? 'application/json'
  : f.endsWith('.svg') ? 'image/svg+xml' : f.endsWith('.png') ? 'image/png' : f.endsWith('.woff2') ? 'font/woff2' : f.endsWith('.woff') ? 'font/woff' : 'application/octet-stream';
const DONE = {
  lv: { no: 'Vari sākt braukt.', yes: 'Ātrums sastrēgumu kartei un tavs tēls kartē ieslēgti.', custom: 'Tavs tēls kartē ieslēgts.' },
  en: { no: 'You can start driving.', yes: 'Speed for the traffic map and your character on the map are on.', custom: 'Your character on the map is on.' },
  ru: { no: 'Можно отправляться в путь.', yes: 'Скорость для карты пробок и ваш образ на карте включены.', custom: 'Ваш образ на карте включён.' },
};
const H2 = { lv: 'Kopienas funkcijas', en: 'Community features', ru: 'Функции сообщества' };
const CHOICE = { lv: 'no', en: 'yes', ru: 'custom' };

async function newCtx(browser, w, h, lang, theme, init) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, timezoneId: 'Europe/Riga',
    locale: { lv: 'lv-LV', en: 'en-US', ru: 'ru-RU' }[lang], serviceWorkers: 'block' });
  await ctx.addInitScript(a => {
    try { if (!sessionStorage.getItem('gf')) { sessionStorage.setItem('gf', '1'); localStorage.setItem('cz.lang', a.lang); localStorage.setItem('cz.theme', JSON.stringify(a.theme)); if (a.init) for (const [k, v] of Object.entries(a.init)) localStorage.setItem(k, v); } } catch (e) {}
  }, { lang, theme, init: init || null });
  await ctx.route('**/*', route => {
    const u = new URL(route.request().url());
    if (u.hostname === 'app.test') {
      const f = path.join(ROOT, decodeURIComponent(u.pathname === '/' ? '/index.html' : u.pathname));
      return fs.existsSync(f) && fs.statSync(f).isFile() ? route.fulfill({ status: 200, body: fs.readFileSync(f), headers: { 'content-type': mime(f) } }) : route.fulfill({ status: 404, body: '' });
    }
    return route.fulfill({ status: 503, body: '', headers: { 'access-control-allow-origin': '*' } });   // bez interneta
  });
  return ctx;
}
const measure = page => page.evaluate(() => {
  const vh = innerHeight, vw = innerWidth, p = document.querySelector('#consentGate .cg-page:not([hidden])');
  const R = el => el && el.getBoundingClientRect();
  const vis = el => { const b = R(el); return !!b && b.height > 0 && b.top >= -0.5 && b.bottom <= vh + 0.5 && b.left >= -0.5 && b.right <= vw + 0.5; };
  const sc = p && p.querySelector('.cg-scroll'), go = p && p.querySelector('.cg-go');
  const langs = p ? [...p.querySelectorAll('.consent-lang button')] : [];
  return { step: p && p.dataset.step, read: !!(p && p.classList.contains('cg-read')), title: vis(p && p.querySelector('h1')),
    langs: langs.length, langOk: langs.every(b => vis(b) && R(b).height >= 44 && R(b).width >= 42),
    go: vis(go), goH: go ? Math.round(R(go).height) : 0, goBg: go ? getComputedStyle(go).backgroundColor : '', dis: !!go && (go.disabled || go.hasAttribute('aria-disabled')),
    no: vis(p && p.querySelector('.cg-no')), noH: p && p.querySelector('.cg-no') ? Math.round(R(p.querySelector('.cg-no')).height) : 0,
    custom: vis(p && p.querySelector('[data-act="custom"]')), decline: vis(p && p.querySelector('[data-act="decline"]')),
    bar: vis(p && p.querySelector('.cg-bar')), overflowX: sc ? sc.scrollWidth > sc.clientWidth + 1 : false,
    needScroll: sc ? sc.scrollHeight - sc.clientHeight > 24 : false, scrollTop: sc ? sc.scrollTop : 0,
    theme: document.documentElement.dataset.theme, gateBar: getComputedStyle(document.getElementById('consentGate')).getPropertyValue('--cg-bar').trim(),
    lang: document.documentElement.lang, h1: p && p.querySelector('h1') ? p.querySelector('h1').textContent.trim() : '',
    sw: [...document.querySelectorAll('#cgCustom input')].map(i => i.checked) };
});
const toEnd = page => page.evaluate(() => { const s = document.querySelector('#consentGate .cg-page:not([hidden]) .cg-scroll'); if (s) s.scrollTop = s.scrollHeight; });

(async () => {
  const browser = await guardedLaunch(chromium, { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const bad = [], all = {};
  const views = [[320, 568], [360, 640], [375, 667], [390, 844], [844, 390], [667, 375]];
  let n = 0;
  for (const lang of ['lv', 'en', 'ru']) for (const [w, h] of views) {
    const theme = (n++ % 2) ? 'light' : 'dark', tag = `${lang} ${w}×${h} ${theme}`, p = [], shot = s => page.screenshot({ path: `${OUT}-${lang}-${w}x${h}-${s}.png` });
    const ctx = await newCtx(browser, w, h, lang, theme);
    const page = await ctx.newPage();
    const errs = []; page.on('pageerror', e => errs.push(String(e.message).slice(0, 160)));
    await page.goto('https://app.test/index.html');
    await page.waitForFunction(l => document.documentElement.lang === l && !document.getElementById('consentGate').hidden, lang, { timeout: 30000 });
    await page.evaluate(() => document.fonts && document.fonts.ready);
    await page.waitForTimeout(500);
    const r = { p1: await measure(page) };
    await shot('1');
    if (r.p1.step !== 'ask') p.push('nav 1. lapas');
    if (!r.p1.title || !r.p1.go || !r.p1.decline || !r.p1.bar) p.push('1. lapā nav redzams virsraksts / „Piekrītu” / „Nepiekrītu” / pogu josla');
    if (r.p1.langs !== 4 || !r.p1.langOk) p.push('valodas pogas (4, augstums ≥ 44 px)');
    if (r.p1.overflowX) p.push('teksts pārplīst sāniski');
    if (r.p1.dis) p.push('poga atslēgta (ekrāna lasītājs to nevar nospiest)');
    if (r.p1.goH < 48) p.push('„Piekrītu” < 48 px');
    if (r.p1.needScroll && r.p1.read) p.push('poga iedegusies pirms izlasīšanas');
    if (!r.p1.needScroll && !r.p1.read) p.push('teksts ietilpst, bet poga neiedegas');
    if ((theme === 'light') !== (r.p1.theme === 'light')) p.push('tēma neseko iestatījumam: ' + r.p1.theme);
    if (r.p1.needScroll) {   // nospiests pirms beigām — noritina, paliek 1. lapā
      await page.waitForTimeout(700);   // jaunā lapā pirmās 600 ms pogas nereaģē — lēnā CI 500 ms + mērīšana nepietika
      await page.click('#consentGate [data-act="accept"]');
      await page.waitForTimeout(900);
      const m = await measure(page);
      if (m.step !== 'ask' || !(m.scrollTop > 0)) p.push('„Piekrītu” pirms beigām: ' + JSON.stringify({ step: m.step, top: m.scrollTop }));
    }
    await toEnd(page); await page.waitForTimeout(700);
    r.p1read = await measure(page);
    if (!r.p1read.read || !/31, 157, 85/.test(r.p1read.goBg)) p.push('izlasīts — poga neiedegas zaļa: ' + r.p1read.goBg);
    await shot('2');
    await page.click('#consentGate [data-act="accept"]');
    await page.waitForTimeout(700);
    r.p2 = await measure(page);
    r.saved1 = await page.evaluate(() => ({ c: !!localStorage.getItem('cz.consent'), p2: localStorage.getItem('cz.gate.p2'), gps: typeof state !== 'undefined' && !!state.watchId }));
    await shot('3');
    if (r.p2.step !== 'features' || !r.saved1.c || r.saved1.p2 !== '1') p.push('pēc 1. lapas nav 2. lapas / nav saglabāts: ' + JSON.stringify(r.saved1));
    if (!r.p2.title || !r.p2.go || !r.p2.no || !r.p2.custom || !r.p2.bar) p.push('2. lapā nav redzams virsraksts / „Piekrītu” / „Nē, paldies” / „Pielāgot”');
    if (Math.abs(r.p2.goH - r.p2.noH) > 1) p.push('„Nē, paldies” nav tikpat liela kā „Piekrītu”');
    if (r.p2.langs !== 4 || !r.p2.langOk || r.p2.overflowX) p.push('2. lapa: valodas / pārplīst');
    if (r.p2.sw.some(Boolean)) p.push('slēdži ieslēgti pirms izvēles');
    if (r.p2.h1 !== H2[lang]) p.push('2. lapas virsraksts nav tulkots: ' + r.p2.h1);
    const choice = CHOICE[lang];
    if (choice === 'custom') {
      await page.click('#consentGate [data-act="custom"]'); await page.waitForTimeout(400);
      await page.click('#consentGate label.cg-sw:nth-of-type(2)');
      await toEnd(page); await page.waitForTimeout(500); await shot('4');
      await page.click('#consentGate [data-act="yes"]');
    } else if (choice === 'yes') { await toEnd(page); await page.waitForTimeout(500); await page.click('#consentGate [data-act="yes"]'); }
    else await page.click('#consentGate [data-act="no"]');
    await page.waitForTimeout(450);
    r.done = await page.evaluate(() => ({ step: (document.querySelector('#consentGate .cg-page:not([hidden])') || {}).dataset?.step, txt: (document.getElementById('cgDoneTxt') || {}).textContent }));
    await shot('5');
    if (r.done.step !== 'done' || !String(r.done.txt).startsWith(DONE[lang][choice])) p.push('„Gatavs”: ' + JSON.stringify(r.done));
    await page.waitForTimeout(2700);
    r.end = await page.evaluate(() => ({ gate: !document.getElementById('consentGate').hidden, open: document.documentElement.classList.contains('consent-open'),
      f1: JSON.parse(localStorage.getItem('cz.feature.speed_share') || 'null'), f2: JSON.parse(localStorage.getItem('cz.feature.show_on_map') || 'null'),
      tr: localStorage.getItem('cz.traffic.share'), pr: localStorage.getItem('cz.presence.show'), p2: localStorage.getItem('cz.gate.p2') }));
    const want = { no: [false, false], yes: [true, true], custom: [false, true] }[choice];
    if (r.end.gate || r.end.open) p.push('pēc ~2 s nepāriet uz karti');
    if (!r.end.f1 || r.end.f1.accepted !== want[0] || r.end.f1.via !== 'gate' || !r.end.f2 || r.end.f2.accepted !== want[1]) p.push('nav saglabāta izvēle: ' + JSON.stringify([r.end.f1, r.end.f2]));
    if (r.end.tr !== (want[0] ? 'yes' : 'no') || r.end.pr !== (want[1] ? 'yes' : 'no') || r.end.p2 != null) p.push('funkciju iestatījumi: ' + JSON.stringify(r.end));
    if (errs.length) p.push('lapas kļūdas: ' + errs.join(' | '));
    all[tag] = r;
    if (p.length) bad.push(tag + ': ' + p.join('; '));
    await ctx.close();
  }
  // Valodas maiņa 2. lapā → pārlādē, atkal 2. lapa jau angliski; tad krieviski
  { const ctx = await newCtx(browser, 390, 844, 'lv', 'dark'), page = await ctx.newPage(), p = [];
    await page.goto('https://app.test/index.html'); await page.waitForSelector('#consentGate:not([hidden])'); await page.waitForTimeout(500);
    await toEnd(page); await page.waitForTimeout(500); await page.click('#consentGate [data-act="accept"]'); await page.waitForTimeout(500);
    await page.click('#consentGate [data-step="features"] .consent-lang-opt[data-lang="en"]');
    await page.waitForFunction(() => document.documentElement.lang === 'en' && !document.getElementById('consentGate').hidden, null, { timeout: 15000 });
    await page.waitForTimeout(600);
    const m = await measure(page);
    if (m.step !== 'features' || m.h1 !== H2.en) p.push('pēc valodas maiņas: ' + JSON.stringify({ step: m.step, h1: m.h1 }));
    const pressed = await page.evaluate(() => [...document.querySelectorAll('#consentGate .cg-page:not([hidden]) .consent-lang-opt[aria-pressed="true"]')].map(b => b.dataset.lang).join());
    if (pressed !== 'en') p.push('atzīmētā valoda: ' + pressed);
    all.langSwitch = m;
    if (p.length) bad.push('valodas maiņa 2. lapā: ' + p.join('; '));
    await ctx.close(); }
  // Neatkarīgā pārskata gadījumi (25.12): 1) dubultskāriens 1. lapas „Piekrītu” (2. lapa ietilpst — 430×932) neieslēdz funkcijas;
  // 2) pārlāde 2. lapā → „Atpakaļ” → „Piekrītu” — atkal 2. lapa (nevis izlaiž); 3) „Nepiekrītu” pēc piekrišanas — piekrišana atsaukta;
  // 4) bezsaistē „Piekrītu” 2. lapā — bez kļūdas paziņojuma par robotu pārbaudi; 5) tastatūra / ekrāna lasītājs (Enter) — piekrīt bez ritināšanas
  { const ctx = await newCtx(browser, 430, 932, 'lv', 'dark'), page = await ctx.newPage(), p = [];
    await page.goto('https://app.test/index.html'); await page.waitForSelector('#consentGate:not([hidden])'); await page.waitForTimeout(800);
    await toEnd(page); await page.waitForTimeout(500);
    const box = await page.locator('#consentGate [data-step="ask"] [data-act="accept"]').boundingBox();
    const x = box.x + box.width * 0.75, y = box.y + box.height / 2;
    await page.mouse.click(x, y); await page.waitForTimeout(120); await page.mouse.click(x, y); await page.waitForTimeout(500);
    const d = await page.evaluate(() => ({ step: document.querySelector('#consentGate .cg-page:not([hidden])').dataset.step, f: localStorage.getItem('cz.feature.speed_share'), tr: localStorage.getItem('cz.traffic.share') }));
    if (d.step !== 'features' || d.f || d.tr) p.push('dubultskāriens: ' + JSON.stringify(d));
    // 4) bezsaistē „Piekrītu” 2. lapā
    await page.waitForTimeout(400); await toEnd(page); await page.waitForTimeout(400);
    await page.click('#consentGate [data-act="yes"]'); await page.waitForTimeout(3500);
    const t = await page.evaluate(() => document.body.innerText);
    if (/robot/i.test(t) || /Pašlaik neizdevās pieslēgties/.test(t)) p.push('bezsaistē kļūdas paziņojums pēc „Piekrītu”');
    all.doubleTap = d;
    if (p.length) bad.push('pārskata gadījumi (dubultskāriens / bezsaiste): ' + p.join('; '));
    await ctx.close(); }
  { const ctx = await newCtx(browser, 390, 844, 'lv', 'light'), page = await ctx.newPage(), p = [];
    await page.goto('https://app.test/index.html'); await page.waitForSelector('#consentGate:not([hidden])'); await page.waitForTimeout(800);
    await toEnd(page); await page.waitForTimeout(400); await page.click('#consentGate [data-act="accept"]'); await page.waitForTimeout(800);
    await page.reload(); await page.waitForSelector('#consentGate:not([hidden])'); await page.waitForTimeout(900);
    await page.click('#consentGate [data-act="prev"]'); await page.waitForTimeout(800);
    await toEnd(page); await page.waitForTimeout(400); await page.click('#consentGate [data-act="accept"]'); await page.waitForTimeout(800);
    const r2 = await page.evaluate(() => ({ gate: !document.getElementById('consentGate').hidden, step: (document.querySelector('#consentGate .cg-page:not([hidden])') || {}).dataset?.step }));
    if (!r2.gate || r2.step !== 'features') p.push('pārlāde → Atpakaļ → Piekrītu izlaida 2. lapu: ' + JSON.stringify(r2));
    // 3) „Atpakaļ” → „Nepiekrītu” — piekrišana atsaukta
    await page.click('#consentGate [data-act="prev"]'); await page.waitForTimeout(800);
    await page.click('#consentGate [data-act="decline"]'); await page.waitForTimeout(800);   // jaunā lapā pirmās 600 ms pogas nereaģē
    const r3 = await page.evaluate(() => ({ c: localStorage.getItem('cz.consent'), p2: localStorage.getItem('cz.gate.p2'), step: document.querySelector('#consentGate .cg-page:not([hidden])').dataset.step }));
    if (r3.c || r3.p2 || r3.step !== 'declined') p.push('„Nepiekrītu” pēc piekrišanas: ' + JSON.stringify(r3));
    // 5) „Pārskatīt vēlreiz” → tastatūra: Enter uz „Piekrītu” bez ritināšanas → 2. lapa
    await page.click('#consentGate [data-act="back"]'); await page.waitForTimeout(800);
    await page.focus('#consentGate [data-step="ask"] [data-act="accept"]'); await page.keyboard.press('Enter'); await page.waitForTimeout(600);
    const r5 = await page.evaluate(() => (document.querySelector('#consentGate .cg-page:not([hidden])') || {}).dataset?.step);
    if (r5 !== 'features') p.push('tastatūra / ekrāna lasītājs: ritināšana bloķē pogu (' + r5 + ')');
    all.reloadBack = { r2, r3, r5 };
    if (p.length) bad.push('pārskata gadījumi (pārlāde / Nepiekrītu / tastatūra): ' + p.join('; '));
    await ctx.close(); }
  // Esošs lietotājs — nekas netiek jautāts; vecāka piekrišana (pirms consent: true izmaiņas) — tikai 1. lapa, bez 2. lapas
  { const A = require(path.join(path.resolve(ROOT), 'auth.js'));
    for (const [name, rec, expect] of [['esošs', { terms: A.CZ_TERMS_VERSION, privacy: A.CZ_PRIVACY_VERSION, at: 'x' }, 'none'], ['esošs (vecāka politika, paziņojums)', { terms: A.CZ_TERMS_VERSION, privacy: '2026-12-17', at: 'x' }, 'none'],
      ['vecāka piekrišana', { terms: '2026-11-08', privacy: '2026-11-10', at: 'x' }, 'p1only']]) {
      const ctx = await newCtx(browser, 390, 844, 'lv', 'dark', { 'cz.consent': JSON.stringify(rec) }), page = await ctx.newPage(), p = [];
      await page.goto('https://app.test/index.html'); await page.waitForTimeout(2500);
      const g = await page.evaluate(() => ({ gate: !document.getElementById('consentGate').hidden, upd: !document.getElementById('consentUpdated').hidden }));
      if (expect === 'none' && g.gate) p.push('logs parādījās esošam lietotājam');
      if (expect === 'p1only') {
        if (!g.gate || !g.upd) p.push('vecākai piekrišanai nav 1. lapas ar „kas mainījies”: ' + JSON.stringify(g));
        await toEnd(page); await page.waitForTimeout(500); await page.click('#consentGate [data-act="accept"]'); await page.waitForTimeout(600);
        const after = await page.evaluate(() => ({ gate: !document.getElementById('consentGate').hidden, p2: localStorage.getItem('cz.gate.p2') }));
        if (after.gate || after.p2) p.push('vecākai piekrišanai rādīta 2. lapa: ' + JSON.stringify(after));
      }
      all[name] = g;
      if (p.length) bad.push(name + ': ' + p.join('; '));
      await ctx.close();
    } }
  fs.writeFileSync(OUT + '.json', JSON.stringify(all, null, 1));
  await browser.close();
  if (bad.length) { console.log('PIEKRIŠANAS PLŪSMA — NEIZDEVĀS:\n  ' + bad.join('\n  ')); process.exit(1); }
  console.log('Piekrišanas plūsma: viss kārtībā (LV / EN / RU × 4 ekrāni + ainava, tumšā / gaišā tēma, bez interneta; valodas maiņa; esošie lietotāji)');
})().catch(e => { console.error(e); process.exit(1); });
