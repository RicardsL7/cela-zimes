// Z2 (audits): vai teksti ietilpst mazos ekrānos visās valodās (LV / EN / RU) — 320, 360, 375 un 390 px platumā.
// Playwright (Chromium) ar lietotnes fontiem. Pārbauda: navigācijas josla (ierašanās laiks ↔ „Beigt”), ziņošanas poga,
// meklēšanas vietturis, spidometra vienība, apakšējās pogas. Ekrānuzņēmumi: <izvade>-<valoda>-<platums>.png.
// Lietošana: node tests/ui-fit.js <vietnes mape> <izvade>   (izeja 1, ja kaut kas neietilpst)
const { chromium } = require('playwright');
const { guardedLaunch } = require('./prod-guard.js');   // 17.12: produkcijas datubāze bloķēta
const fs = require('fs'), path = require('path');
const [ROOT, OUT] = process.argv.slice(2);
const mime = f => /\.m?js$/.test(f) ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : f.endsWith('.html') ? 'text/html' : f.endsWith('.json') ? 'application/json'
  : f.endsWith('.svg') ? 'image/svg+xml' : f.endsWith('.png') ? 'image/png' : f.endsWith('.woff2') ? 'font/woff2' : 'application/octet-stream';
const STYLE = { version: 8, sources: {}, layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#dde' } }] };
(async () => {
  const browser = await guardedLaunch(chromium, { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const authSrc = fs.readFileSync(path.join(ROOT, 'auth.js'), 'utf8');
  const v = { terms: (authSrc.match(/CZ_TERMS_VERSION = '([^']+)'/) || [])[1], privacy: (authSrc.match(/CZ_PRIVACY_VERSION = '([^']+)'/) || [])[1] };
  const all = {}, bad = [];
  // 2. posms: + zems ekrāns 320 × 568 (sānu pogas nedrīkst nobraukt uz apakšējās joslas)
  for (const lang of ['lv', 'en', 'ru']) for (const w0 of [320, 360, 375, 390, 'short']) {
    const w = w0 === 'short' ? 320 : w0, H = w0 === 'short' ? 568 : 780, tag = w0 === 'short' ? '320x568' : String(w);
    const ctx = await browser.newContext({ viewport: { width: w, height: H }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, timezoneId: 'Europe/Riga',
      locale: { lv: 'lv-LV', en: 'en-US', ru: 'ru-RU' }[lang],   // CI vidē bez tā pārlūka valoda ir „en-US@posix” (Intl to nepieņem)
      serviceWorkers: 'block', geolocation: { latitude: 56.95, longitude: 24.11 }, permissions: ['geolocation'] });
    await ctx.addInitScript(a => { try { localStorage.setItem('cz.consent', JSON.stringify({ terms: a.v.terms, privacy: a.v.privacy, at: 'x' })); localStorage.setItem('cz.lang', a.lang); localStorage.setItem('cz.traffic.share', 'no'); localStorage.setItem('cz.traffic.shareVer', '9999'); } catch (e) {} }, { v, lang });
    await ctx.route('**/*', route => {
      const u = new URL(route.request().url());
      if (u.hostname === 'app.test') {
        const f = path.join(ROOT, decodeURIComponent(u.pathname === '/' ? '/index.html' : u.pathname));
        return fs.existsSync(f) && fs.statSync(f).isFile() ? route.fulfill({ status: 200, body: fs.readFileSync(f), headers: { 'content-type': mime(f) } }) : route.fulfill({ status: 404, body: '' });
      }
      // Lietotnes fonti (Barlow): ja tie nav repozitorijā (fonts/), — no Google Fonts kā īstā lietotnē; bez tiem mēra citu fontu
      if (u.hostname === 'fonts.googleapis.com' || u.hostname === 'fonts.gstatic.com') return route.continue();
      if (u.hostname === 'tiles.openfreemap.org' && u.pathname.startsWith('/styles/')) return route.fulfill({ status: 200, body: JSON.stringify(STYLE), headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*' } });
      return route.fulfill({ status: 503, body: '', headers: { 'access-control-allow-origin': '*' } });
    });
    const page = await ctx.newPage();
    await page.goto('https://app.test/index.html');
    await page.waitForFunction(l => document.documentElement.lang === l && typeof onFix === 'function' && typeof map !== 'undefined' && !!map, lang, { timeout: 30000 });
    // Barlow nav kirilicas — krievu teksts tālrunī ir rezerves fontā (Android Roboto, iOS SF). Mērām ar platāko izplatīto
    // (DejaVu Sans; CI Linux noklusējums) — ja ietilpst tajā, ietilps arī tālrunī. Vienāds rezultāts lokāli un CI.
    await page.addStyleTag({ content: ':root { --font-body: "Barlow", "DejaVu Sans", sans-serif !important; --font-sign: "Barlow Condensed", "DejaVu Sans Condensed", "DejaVu Sans", sans-serif !important; }' });
    await page.evaluate(() => document.fonts && document.fonts.ready);
    // Mēra tikai ar īstajiem fontiem (citādi platumi ir cita fonta — CI Linux „DejaVu Sans” ir par ~10 % platāks)
    const fontOk = await page.evaluate(async () => { try { await document.fonts.load('500 17px Barlow'); await document.fonts.load('700 28px "Barlow Condensed"'); } catch (e) {}
      return document.fonts.check('500 17px Barlow') && [...document.fonts].some(f => f.family.replace(/"/g, '') === 'Barlow' && f.status === 'loaded'); });
    if (!fontOk) { await ctx.close(); if (process.env.CI) { bad.push(`${lang} ${w}px: lietotnes fonts Barlow neielādējās`); continue; } console.log(`IZLAISTS ${lang} ${w}px: nav fonta Barlow (nav fonts/ un nav pieejams Google Fonts)`); continue; }
    const r = await page.evaluate(async () => {
      const out = {}, rect = el => el.getBoundingClientRect();
      const over = (a, b) => { const x = rect(a), y = rect(b); return Math.max(0, Math.min(x.right, y.right) - Math.max(x.left, y.left)) > 0.5 && Math.max(0, Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top)) > 0.5; };
      const clipped = el => el && (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1);
      const outside = (el, box) => { const a = rect(el), b = rect(box); return a.left < b.left - 0.5 || a.right > b.right + 0.5; };
      // Vieta un ātrums — spidometrs redzams
      state.testMode = false; onFix(56.95, 24.11, 47, 90, 0, 5); updateLimit();
      out.unit = (document.querySelector('#limitBadge .speedo-unit') || {}).textContent;
      // Meklēšanas vietturis — vai viss teksts redzams
      const q = $('searchInput'), cs = getComputedStyle(q), cv = document.createElement('canvas').getContext('2d');
      cv.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      const room = q.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
      out.placeholder = { text: q.placeholder, need: Math.round(cv.measureText(q.placeholder).width), room: Math.round(room) };
      // Ziņošanas poga
      const fab = $('reportBtn'), lab = fab.querySelector('.fab-label');
      out.report = { text: lab && lab.textContent, clipped: !!(lab && (clipped(lab) || outside(lab, fab) || lab.scrollWidth > rect(fab).width - 4)), lw: lab && Math.round(lab.scrollWidth), bw: Math.round(rect(fab).width) };
      // Navigācijas josla: ierašanās laiks + „Beigt”
      $('etaBox').hidden = false; $('endNav').hidden = false;
      // sliktākais gadījums: 12 h pulkstenis (EN „11:58 PM”), garš brauciens (3 h 59 min · 123 km) — tāpat kā app-gl.js formatē
      $('etaTime').textContent = czClock(new Date(2026, 0, 1, 23, 58).getTime());
      const nbT = x => czT(x).replace(/ /g, '\u00a0');
      $('etaMeta').textContent = `${nbT(navTime(3 * 3600 + 59 * 60))}\u00a0· ${nbT(navDist(123456))}`;   // tieši kā app-gl.js
      await new Promise(r => setTimeout(r, 50));   // i18n.js tulko izmaiņas (MutationObserver)
      const textRight = el => { const r = document.createRange(); r.selectNodeContents(el); return r.getBoundingClientRect().right; };
      // kā startNav (app-gl.js): navigācijas josla apakšā
      document.documentElement.classList.add('navigating');
      $('bottombar').hidden = false; $('navBanner').hidden = false; $('statusBox').hidden = true; $('streetBox').hidden = false;
      $('streetName').textContent = 'Krišjāņa Valdemāra iela';
      out.nav = { overlap: over($('etaBox'), $('endNav')) || over($('etaMeta'), $('endNav')) || over($('etaTime'), $('endNav')),
        gap: Math.round(rect($('endNav')).left - Math.max(textRight($('etaTime')), textRight($('etaMeta')))),
        metaLines: Math.round(rect($('etaMeta')).height / parseFloat(getComputedStyle($('etaMeta')).lineHeight || 17)),
        endClipped: clipped($('endNav')), etaClipped: clipped($('etaMeta')), end: $('endNav').textContent, meta: $('etaMeta').textContent,
        // 21.12 Nr. 14: rezerve citiem fontiem (CI nogrieza RU 320 px, lokāli — nē): garākais nedalāmais gabals ≤ 83 % platuma (kirilicai Barlow nav — sistēmas fonts; CI DejaVu ~10–15 % platāks)
        metaRoom: (() => { const m = $('etaMeta'), c = getComputedStyle(m), cx = document.createElement('canvas').getContext('2d');
          cx.font = `${c.fontStyle} ${c.fontWeight} ${c.fontSize} ${c.fontFamily}`;
          const widest = Math.max(...m.textContent.split(' ').map(x => cx.measureText(x).width));
          return Math.round(m.clientWidth / widest * 100) / 100; })(),
        statusOverlap: !$('statusBox').hidden && rect($('statusBox')).width > 0 && over($('statusBox'), $('endNav')) };
      // 2. posms (25.12.2026): manevra kartīte — garš nosaukums, „Pēc tam”, joslas; nekas nepārplīst un nepārklāj sānu pogas
      const longSt = { _start: 1, maneuver: { type: 'turn', modifier: 'right' }, name: 'Ādolfa Alunāna un Rūdolfa Blaumaņa krastmalas iela',
        intersections: [{ lanes: [{ valid: false, indications: ['left'] }, { valid: false, indications: ['straight'] }, { valid: false, indications: ['straight'] }, { valid: true, indications: ['straight', 'right'] }, { valid: true, indications: ['right'] }] }] };
      const thenSt = { _start: 2, maneuver: { type: 'end of road', modifier: 'left' }, name: '' };
      nbRender($('navBanner'), { step: longSt, toNext: 950, then: thenSt }, 'turnIn');
      document.documentElement.classList.remove('nav-ban-off');
      await new Promise(r => setTimeout(r, 400));   // tulkojums + pāreja (top .3s)
      nbHeight($('navBanner'));
      await new Promise(r => setTimeout(r, 400));
      const ban = $('navBanner'), instr = $('navInstr'), lh = parseFloat(getComputedStyle(instr).lineHeight) || 28;
      const fabs = document.querySelector('.fab-stack');
      out.banner = { lines: Math.round(rect(instr).height / lh), distClipped: $('navDist').scrollWidth > $('navDist').clientWidth + 1, thenOut: outside($('navThen'), ban), lanesOut: outside($('navLanes'), ban),
        lanesClipped: clipped($('navLanes')), fabOver: !!(fabs && getComputedStyle(fabs).display !== 'none' && over(ban, fabs)), fabBar: !!(fabs && getComputedStyle(fabs).display !== 'none' && over(fabs, $('bottombar'))), fabR: fabs && [Math.round(rect(fabs).top), Math.round(rect(fabs).bottom)], banB: getComputedStyle(document.documentElement).getPropertyValue('--nav-ban-b'), banR: Math.round(rect(ban).bottom), h: Math.round(rect(ban).height), then: $('navThen').textContent };
      // 3. posms (25.12.2026): karte pabīdīta — „Centrēt · laiks · attālums”, „Pārskats”, „Beigt” vienā joslā; nekas nepārklājas
      $('streetBox').hidden = true; $('etaBox').hidden = true; $('recenterBtn').hidden = false; $('overviewBtn').hidden = false;
      $('recenterMeta').textContent = $('etaMeta').textContent;
      await new Promise(r => setTimeout(r, 400));   // tulkojums + parādīšanās (.26 s)
      const rb = $('recenterBtn'), ob = $('overviewBtn'), eb = $('endNav'), bar = $('bottombar');
      const txtR = el => { const r = document.createRange(); r.selectNodeContents(el); return r.getBoundingClientRect().right; };
      out.moved = { overlap: over(rb, ob) || over(ob, eb) || over($('recenterMeta'), ob) || txtR(rb.querySelector('b')) > rect(eb).left - 4 || txtR($('recenterMeta')) > rect(eb).left - 4, recClipped: clipped(rb.querySelector('b')) || clipped($('recenterMeta')),
        ovClipped: clipped(ob) || ob.scrollWidth > ob.clientWidth + 1, outBar: outside(eb, bar) || over(ob, bar) || rect(ob).left < 0 || rect(ob).right > innerWidth,
        ovFab: !!(document.querySelector('.fab-stack') && getComputedStyle(document.querySelector('.fab-stack')).display !== 'none' && over(ob, document.querySelector('.fab-stack'))), ovSpeedo: !$('limitBadge').hidden && over(ob, $('limitBadge')), ov: ob.textContent.trim(), ovH: Math.round(rect(ob).height), ovW: Math.round(rect(ob).width),
        metaLines: Math.round(rect($('recenterMeta')).height / (parseFloat(getComputedStyle($('recenterMeta')).lineHeight) || 17)) };
      // 4. posms (25.12.2026): brīdinājuma josla apakšā (garākais teksts, ierobežojums, „+1”) — ne pāri apakšējai joslai, spidometram,
      // sānu pogām, „Pārskats”; nepārplīst; burti ≥ 15 px. Mēra arī ar pabīdītu karti („Centrēt” + „Pārskats”).
      const ns = $('nextSign'), spd = $('limitBadge');
      spd.hidden = false; document.documentElement.classList.add('has-limit');
      $('nextSignTitle').textContent = czT('Dzelzceļa pārbrauktuve'); $('nextSignDist').textContent = czT('Pēc') + ' 950 m'; $('nextSignSub').textContent = czT('Bez barjeras');
      $('nextSignLimit').hidden = true; $('nextSignMore').hidden = false; $('nextSignMore').textContent = '+1';   // dzelzceļam ierobežojuma nav (navAlertsRender)
      ns.hidden = false; ns.style.animation = 'none';
      // spidometrs paceļas ar pāreju (.3 s) — gaida, līdz tā vieta vairs nemainās (lēnā CI 450 ms nepietika)
      const nsMeasure = async () => { navAlertsPlace(); await new Promise(r => setTimeout(r, 450));
        for (let i = 0, prev = ''; i < 20; i++) { const cur = JSON.stringify(rect(spd)); if (cur === prev) break; prev = cur; await new Promise(r => setTimeout(r, 120)); }
        const f = document.querySelector('.fab-stack'), fs2 = [...ns.querySelectorAll('.ns-title, .ns-dist, .ns-sub, .ns-more')].map(e => parseFloat(getComputedStyle(e).fontSize));
        return { bar: over(ns, $('bottombar')), speedo: over(ns, spd), fab: !!(f && getComputedStyle(f).display !== 'none' && over(ns, f)), ov: !$('overviewBtn').hidden && over(ns, $('overviewBtn')),
          ovSpeedo: !$('overviewBtn').hidden && over($('overviewBtn'), spd), out: rect(ns).left < 0 || rect(ns).right > innerWidth || rect(ns).top < 0, clipped: [...ns.querySelectorAll('.ns-title, .ns-dist, .ns-sub')].some(clipped),
          speedoBan: !spd.hidden && !$('navBanner').hidden && rect(spd).top < rect($('navBanner')).bottom - 0.5 && rect(spd).left < rect($('navBanner')).right,
          minFont: Math.min(...fs2), h: Math.round(rect(ns).height), r: [rect(ns).top, rect(ns).bottom].map(Math.round) }; };
      out.alert = await nsMeasure();
      // radars ar ierobežojumu: „Vidējā ātruma kontrole” (garākais radara nosaukums) + 130
      $('nextSignTitle').textContent = czT('Vidējā ātruma kontrole'); $('nextSignSub').textContent = ''; $('nextSignLimit').hidden = false; $('nextSignLimit').textContent = '130';
      out.alertCam = await nsMeasure();
      $('nextSignTitle').textContent = czT('Dzelzceļa pārbrauktuve'); $('nextSignSub').textContent = czT('Bez barjeras'); $('nextSignLimit').hidden = true;
      $('streetBox').hidden = true; $('etaBox').hidden = true; $('recenterBtn').hidden = false; $('overviewBtn').hidden = false;
      out.alertMoved = await nsMeasure();
      ns.hidden = true; navAlertsPlace();
      $('streetBox').hidden = false; $('etaBox').hidden = false; $('recenterBtn').hidden = true; $('overviewBtn').hidden = true;
      // Visas redzamās pogas apakšējā joslā — teksts nav nogriezts
      out.bottom = [...document.querySelectorAll('.bottombar button, footer button')].filter(b => !b.hidden && b.offsetParent).map(b => ({ id: b.id || b.className, t: b.textContent.trim().slice(0, 30), clipped: clipped(b) })).filter(b => b.clipped);
      return out;
    });
    await page.screenshot({ path: `${OUT}-${lang}-${tag}.png` });
    all[lang + tag] = r;
    const p = [];
    if (lang === 'ru' && r.unit !== 'км/ч') p.push('spidometra vienība ' + r.unit);
    if (r.placeholder.need > r.placeholder.room) p.push(`vietturis nogriezts (${r.placeholder.need} > ${r.placeholder.room}): ${r.placeholder.text}`);
    if (r.report.clipped) p.push(`„${r.report.text}” neietilpst pogā (${r.report.lw} / ${r.report.bw})`);
    if (r.nav.overlap || r.nav.gap < 4) p.push(`ierašanās laiks pārklājas / pieskaras „${r.nav.end}” (atstarpe ${r.nav.gap} px)`);
    if (r.nav.metaLines > 2) p.push(`„${r.nav.meta}” — ${r.nav.metaLines} rindas`);
    if (r.nav.endClipped) p.push(`„${r.nav.end}” nogriezts`);
    if (r.nav.etaClipped) p.push(`„${r.nav.meta}” nogriezts`);
    if (!(r.nav.metaRoom >= 1.2)) p.push(`„${r.nav.meta}” bez rezerves citiem fontiem (${r.nav.metaRoom} < 1,2)`);
    for (const b of r.bottom) p.push(`poga „${b.t}” nogriezta`);
    if (r.moved.overlap || r.moved.recClipped || r.moved.ovClipped || r.moved.outBar || r.moved.ovFab || r.moved.ovSpeedo) p.push(`pabīdītas kartes josla pārplīst (${JSON.stringify(r.moved)})`);
    for (const [k, al] of [['', r.alert], [' (radars)', r.alertCam], [' (karte pabīdīta)', r.alertMoved]]) {
      const bad2 = ['bar', 'speedo', 'fab', 'ov', 'ovSpeedo', 'out', 'clipped', 'speedoBan'].filter(x => al[x]);
      if (bad2.length) p.push(`brīdinājuma josla${k} pārklājas / pārplīst: ${bad2.join(', ')} ${JSON.stringify(al)}`);
      if (al.minFont < 15) p.push(`brīdinājuma joslā burti < 15 px (${al.minFont})`);
    }
    if (r.moved.ovH < 48 || r.moved.ovW < 48) p.push(`„${r.moved.ov}” pieskāriena laukums < 48 px (${r.moved.ovW}×${r.moved.ovH})`);
    if (r.moved.metaLines > 3) p.push(`„Centrēt” laiks/attālums ${r.moved.metaLines} rindās`);
    if (r.banner.lines > 2) p.push(`manevra kartītē iela ${r.banner.lines} rindās`);
    if (r.banner.distClipped || r.banner.thenOut || r.banner.lanesOut || r.banner.lanesClipped) p.push(`manevra kartīte pārplīst (${JSON.stringify(r.banner)})`);
    if (r.banner.fabOver && H > 600) p.push(`manevra kartīte pārklāj sānu pogas (augstums ${r.banner.h} px)`);
    if (r.banner.fabBar) p.push(`sānu pogas pārklāj apakšējo joslu (${w}×${H})`);
    if (p.length) bad.push(`${lang} ${tag}px: ` + p.join('; '));
    await ctx.close();
  }
  fs.writeFileSync(OUT + '.json', JSON.stringify(all, null, 1));
  await browser.close();
  if (bad.length) { console.log('NEIETILPST:\n  ' + bad.join('\n  ')); process.exit(1); }
  console.log('Viss ietilpst (LV / EN / RU, 320 / 360 / 375 / 390 px, 320 × 568)');
})().catch(e => { console.error(e); process.exit(1); });
