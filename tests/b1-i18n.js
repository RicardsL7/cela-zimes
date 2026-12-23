// Z6 (audits 09.12): B1 „Nofotografē zīmi” angliski un krieviski — vai ekrānā nepaliek latviešu teksts.
// Tāpat kā tests/b1-smoke.js (PREVIEW, b1-read aizstāts), bet cz.lang = en / ru; iziet piekrišanas kartīti, visas kartītes
// (JĀ / NĒ / NEVAR DROŠI NOTEIKT, „tikai …”, „izņemot …”, „līdz … h”, maksa, evakuācija) un visas servera kļūdas.
// Lietošana: node tests/b1-i18n.js <repo mape> <izvades prefikss>
const { chromium } = require('playwright');
const { guardedLaunch } = require('./prod-guard.js');   // 17.12: produkcijas datubāze bloķēta
const fs = require('fs'), path = require('path');
const [ROOT, OUT] = process.argv.slice(2);
const STYLE = { version: 8, glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf', sources: {},
  layers: [{ id: 'background', type: 'background', paint: { 'background-color': '#dde' } }] };
const mime = f => f.endsWith('.js') || f.endsWith('.mjs') ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : f.endsWith('.html') ? 'text/html'
  : f.endsWith('.json') ? 'application/json' : f.endsWith('.svg') ? 'image/svg+xml' : f.endsWith('.png') ? 'image/png' : 'application/octet-stream';
const DEF = { name: '', when: null, only_for: [], except_for: [], max_stay_min: null, paid: false, tow: false, distance_m: null, plate_texts: [], plates_unreadable: false, confidence: 1 };
const S = o => Object.assign({}, DEF, o);
// JPEG: SOF0 platums/augstums un vai ir APP1 (EXIF)
function jpegInfo(b) {
  const r = { jpeg: b[0] === 0xff && b[1] === 0xd8, exif: false, w: 0, h: 0 };
  let i = 2;
  while (i + 4 < b.length && b[i] === 0xff) {
    const m = b[i + 1], len = b.readUInt16BE(i + 2);
    if (m === 0xe1) r.exif = true;
    if (m >= 0xc0 && m <= 0xc2) { r.h = b.readUInt16BE(i + 5); r.w = b.readUInt16BE(i + 7); }
    if (m === 0xda) break;
    i += 2 + len;
  }
  return r;
}

(async () => {
  const { czPreviewHtml, PREVIEW_JS } = await import(require('url').pathToFileURL(path.join(ROOT, 'tools', 'build-preview.mjs')).href);
  const browser = await guardedLaunch(chromium, { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const res = { steps: {}, errors: [] };
  const authSrc = fs.readFileSync(path.join(__dirname, '..', 'auth.js'), 'utf8');   // avots (būvētajā vietnē saspiests)
  const consentV = { terms: (authSrc.match(/CZ_TERMS_VERSION = '([^']+)'/) || [])[1], privacy: (authSrc.match(/CZ_PRIVACY_VERSION = '([^']+)'/) || [])[1] };
  let reply = null, lastBody = null, lastHeaders = null, calls = 0;
  // A7: anonīms konts (GoTrue signup) un piekrišanas ieraksts (user_consents) — aizvietoti
  const b64u = o => Buffer.from(JSON.stringify(o)).toString('base64url');
  const JWT = b64u({ alg: 'HS256', typ: 'JWT' }) + '.' + b64u({ sub: 'b1000000-0000-0000-0000-00000000000a', is_anonymous: true, role: 'authenticated', exp: 4102444800 }) + '.c2ln';
  const consents = [];
  let LANG = 'en';
  const run = async preview => {
    const ctx = await browser.newContext({ timezoneId: 'Europe/Riga', locale: LANG === 'ru' ? 'ru-RU' : 'en-GB', serviceWorkers: 'block', viewport: { width: 420, height: 860 },
      geolocation: { latitude: 56.95, longitude: 24.11 }, permissions: ['geolocation'] });
    await ctx.addInitScript(v => { try { for (const k of ['cz.consent', 'cz.preview.consent']) localStorage.setItem(k, JSON.stringify({ terms: v.terms, privacy: v.privacy, at: 'x' })); localStorage.setItem('cz.lang', v.lang); } catch (e) {} }, Object.assign({ lang: LANG }, consentV));
    await ctx.addInitScript(() => { window.__csp = []; document.addEventListener('securitypolicyviolation', e => window.__csp.push(e.effectiveDirective + ' ' + (e.blockedURI || ''))); });
    await ctx.route('**/*', async route => {
      const u = new URL(route.request().url());
      if (u.hostname === 'app.test') {
        if (preview && u.pathname === '/preview.js') return route.fulfill({ status: 200, body: PREVIEW_JS('smoke'), headers: { 'content-type': 'text/javascript' } });
        const f = path.join(ROOT, decodeURIComponent(u.pathname === '/' ? '/index.html' : u.pathname));
        if (!fs.existsSync(f) || !fs.statSync(f).isFile()) return route.fulfill({ status: 404, body: 'nf' });
        let body = fs.readFileSync(f);
        if (preview && u.pathname === '/index.html') body = czPreviewHtml(body.toString('utf8'), 'smoke');
        return route.fulfill({ status: 200, body, headers: { 'content-type': mime(f) } });
      }
      if (u.hostname === 'tiles.openfreemap.org' && u.pathname.startsWith('/styles/')) return route.fulfill({ status: 200, body: JSON.stringify(STYLE), headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*' } });
      const sbh = { 'access-control-allow-origin': 'https://app.test', 'access-control-allow-headers': 'content-type, apikey, authorization, x-client-info, prefer', 'access-control-allow-methods': 'GET, POST, OPTIONS', 'content-type': 'application/json' };
      if (/\.supabase\.co$/.test(u.hostname) && (u.pathname === '/auth/v1/signup' || u.pathname === '/rest/v1/user_consents')) {
        if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: sbh });
        if (u.pathname === '/auth/v1/signup') return route.fulfill({ status: 200, headers: sbh,
          body: JSON.stringify({ access_token: JWT, token_type: 'bearer', expires_in: 3600, refresh_token: 'r1', user: { id: 'b1000000-0000-0000-0000-00000000000a', is_anonymous: true } }) });
        consents.push(JSON.parse(route.request().postData() || '{}'));
        return route.fulfill({ status: 201, body: '', headers: sbh });
      }
      if (u.hostname === 'imhewfxwxkxfdxxenugz.supabase.co' && u.pathname === '/functions/v1/b1-read') {
        const h = sbh;
        if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: h });
        calls++; lastBody = JSON.parse(route.request().postData() || '{}'); lastHeaders = route.request().headers();
        return route.fulfill({ status: reply.status || 200, body: JSON.stringify(reply.body), headers: h });
      }
      return route.fulfill({ status: 503, body: '', headers: { 'access-control-allow-origin': '*' } });
    });
    const page = await ctx.newPage();
    page.on('pageerror', e => res.errors.push((preview ? 'P ' : 'N ') + String(e && e.message || e).slice(0, 300)));
    await page.goto('https://app.test/index.html');
    await page.waitForFunction(() => typeof parkCheck === 'function' && typeof b1Decide === 'function' && typeof b1Start === 'function', null, { timeout: 40000 });
    await page.evaluate(() => { const a = typeof czAuthGet === 'function' && czAuthGet(); if (a) a.captcha = async () => 'smoke-captcha'; });   // A7: Turnstile aizvietots
    await page.evaluate(() => { roadIndex.covers = () => true; parkEnsureView = async () => true; parkLoadSigns = async () => true; parkLoadOsm = async () => null; });
    await page.evaluate(() => parkCheck(56.95, 24.11, { own: false }));
    await page.waitForSelector('#parkBody .pk-verdict', { timeout: 20000 });
    return { ctx, page };
  };


  // Latviešu teksts ekrānā: garumzīmes / mīkstinājumi vai bieži LV vārdi. Zīmes uzraksti no foto („…”) un nosaukums „Ceļa Zīmes” — drīkst.
  const LV_WORDS = /\b(un|vai|nav|tikai|līdz|izņemot|stāvēt|zīme|zīmes|foto nav|mēģini|pārbaudi|nolasīja|tavs|par maksu|evakuācija|aizliegts|stāvvieta|Turpināt|Nofotografē|JĀ|NĒ)\b/i;
  const lvIn = s => { const t = String(s || '').replace(/„[^”]*”|“[^”]*”|«[^»]*»/g, '').replace(/Ceļa Zīmes/g, '');
    return /[āčēģīķļņšūžĀČĒĢĪĶĻŅŠŪŽ]/.test(t) || LV_WORDS.test(t) ? t.replace(/\s+/g, ' ').trim().slice(0, 200) : ''; };
  const grab = async () => page.evaluate(() => {
    const out = [];
    for (const sel of ['#parkBody', '#parkToast', '#fcUse', '.b1-crop']) for (const el of document.querySelectorAll(sel)) {
      if (el.offsetParent === null && getComputedStyle(el).position !== 'fixed') continue;
      for (const n of el.querySelectorAll('*')) if (!n.children.length && n.textContent.trim()) out.push(n.textContent.trim());
      for (const n of el.querySelectorAll('[title],[aria-label]')) out.push(n.getAttribute('title') || '', n.getAttribute('aria-label') || '');
      if (el.getAttribute('aria-label')) out.push(el.getAttribute('aria-label'));
    }
    return out.filter(Boolean);
  });
  const found = {}, heads = [];
  const check = async name => { await page.waitForTimeout(250); const bad = [...new Set((await grab()).map(lvIn).filter(Boolean))]; if (bad.length) found[LANG + ' ' + name] = bad; };
  const shoot = async () => {
    const fc = page.waitForEvent('filechooser', { timeout: 10000 }).catch(() => null);
    await page.click('#parkBody .pk-photo');
    let chooser;
    if (await page.$('#fcUse [data-act="accept"]')) {                // audits 21.12 Nr. 4: czFeatureUse kartīte
      await check('piekrišanas kartīte');
      const fc2 = page.waitForEvent('filechooser', { timeout: 10000 });
      await page.click('#fcUse [data-act="accept"]');
      chooser = await fc2;
    } else chooser = await fc;
    await chooser.setFiles({ name: 'zime.jpg', mimeType: 'image/jpeg', buffer: photo });
    // 21.12: „Iezīmē zīmi” + (melns testa foto) „Par tumšu …” → „Sūtīt tik un tā” — arī šie teksti jātulko
    await page.waitForSelector('.b1-crop .b1-go', { timeout: 10000 });
    if (!cropChecked) { cropChecked = true; await check('iezīmē zīmi'); }
    await page.click('.b1-crop .b1-go');
    if (await page.$('.b1-crop .b1-crop-warn:not([hidden])')) {
      if (!darkChecked) { darkChecked = true; await check('par tumšu'); }
      await page.click('.b1-crop .b1-go');
    }
  };
  let cropChecked = false, darkChecked = false;
  const card = async (name, signs, extra) => {
    reply = { body: { ok: true, prompt: 'p2', read: Object.assign({ unreadable: false, signs }, extra || {}) } };
    await page.evaluate(() => { document.querySelector('#parkBody .pk-head').textContent = ''; });
    await shoot();
    const done = await page.waitForFunction(() => !document.querySelector('#parkBody .b1-wait') && (document.querySelector('#parkBody .pk-head') || {}).textContent, null, { timeout: 15000 }).then(() => true, () => false);
    if (!done) { res.errors.push(LANG + ' ' + name + ': kartīte neatjaunojās'); return; }
    heads.push(LANG + ' ' + name + ': ' + await page.evaluate(() => document.querySelector('#parkBody .pk-head').textContent));
    await check(name);
  };
  const toast = async code => {
    reply = { status: code === 'daily_limit' ? 429 : 400, body: { error: code } };
    await page.evaluate(() => { const t = document.getElementById('parkToast'); if (t) t.textContent = ''; });
    await shoot();
    const done = await page.waitForFunction(() => ((document.getElementById('parkToast') || {}).textContent || '').length > 3, null, { timeout: 15000 }).then(() => true, () => false);
    if (!done) { res.errors.push(LANG + ' kļūda ' + code + ': paziņojums neparādījās'); return; }
    heads.push(LANG + ' kļūda ' + code + ': ' + await page.evaluate(() => document.getElementById('parkToast').textContent));
    await check('kļūda ' + code);
  };
  let page, ctx, photo;
  for (const L of ['en', 'ru']) {
    LANG = L; cropChecked = false; darkChecked = false;
    ({ ctx, page } = await run(true));
    await check('poga');
    const jpg = Buffer.from(await page.evaluate(async () => {
      const c = document.createElement('canvas'); c.width = 400; c.height = 300; c.getContext('2d').fillRect(0, 0, 400, 300);
      return Array.from(new Uint8Array(await (await new Promise(r => c.toBlob(r, 'image/jpeg', 0.9))).arrayBuffer()));
    }));
    photo = jpg;
    await page.evaluate(() => { const D = Date; const t = new D('2026-12-07T06:00:00+02:00').getTime(); window.Date = class extends D { constructor(...a) { super(...(a.length ? a : [t])); } static now() { return t; } }; });
    await card('NĒ — apstāties', [S({ kind: 'no_stopping' }), S({ kind: 'other', name: 'speed limit 30' })]);
    await card('NĒ — stāvēt', [S({ kind: 'no_parking', except_for: ['disabled', 'residents'], tow: true })]);
    await card('nepāra datumi', [S({ kind: 'no_parking_odd' })]);
    await card('JĀ līdz', [S({ kind: 'parking', when: 'Mo-Fr 07:00-18:00', only_for: ['permit', 'ev'], plate_texts: ['7.00-18.00'] })]);
    await card('JĀ, par maksu', [S({ kind: 'paid_zone', paid: true, max_stay_min: 120 })]);
    await card('JĀ līdz (maks. laiks)', [S({ kind: 'parking', max_stay_min: 90, except_for: ['customers'] })]);
    await card('NĒ — tikai klientiem', [S({ kind: 'parking', only_for: ['customers', 'truck', 'motorcycle', 'bus', 'taxi', 'embassy', 'other'] })]);
    await card('nedroši', [S({ kind: 'no_parking', confidence: 0.6 })]);
    // 21.12 regresija: bezmaksas laiks ar disku, ZONA, „Iebraukt aizliegts”, tikai klientiem
    await card('45 min bez maksas (disks)', [S({ kind: 'parking', paid: true, max_stay_min: 45, plate_texts: ['45 min. bez maksas norādot stāvēšanas laiku'] })]);
    await card('ZONA — visā zonā', [S({ kind: 'no_parking', zone: true, except_for: ['permit'] }), S({ kind: 'no_entry', except_for: ['permit'] })]);
    await card('tikai ar atļauju (poga)', [S({ kind: 'parking', zone: true, only_for: ['permit'], plate_texts: ['Tikai ar DzĪB "Anniņmuižas nami" atļaujām'], box: [50, 300, 800, 700] })]);
    await page.click('#parkBody .b1-iperm'); await check('atļaujas forma');
    await page.click('#parkBody .b1-pf-save');
    await page.waitForFunction(() => !document.querySelector('#parkBody .b1-pform'), null, { timeout: 5000 });
    heads.push(LANG + ' ar atļauju: ' + await page.evaluate(() => document.querySelector('#parkBody .pk-head').textContent)); await check('ar atļauju');
    await page.evaluate(() => localStorage.removeItem('cz.b1.permits'));
    await card('tikai klientiem', [S({ kind: 'parking', paid: true, only_for: ['customers'], when: '06:00-24:00', plate_texts: ['1,5 h bez maksas'] })]);
    await card('papildzīme nenolasāma', [S({ kind: 'parking', plates_unreadable: true })]);
    await card('laiks nesaprotams', [S({ kind: 'parking', when: 'skolas dienās' })]);
    await card('foto nenolasāms', [], { unreadable: true });
    await card('zīmes nav', []);
    for (const code of ['daily_limit', 'bad_image', 'too_large', 'origin', 'need_account', 'unavailable', 'ai_failed', 'ai_bad', 'bad_input', 'method', 'network'])
      await toast(code);
    await page.screenshot({ path: OUT + '-' + L + '.png' });
    await ctx.close();
  }
  await browser.close();
  fs.writeFileSync(OUT + '.json', JSON.stringify({ found, heads, errors: res.errors }, null, 1));
  const n = Object.keys(found).length;
  if (n || res.errors.length) {
    console.log('B1 EN / RU: latviski palicis (' + n + ' vietās):');
    for (const [k, v] of Object.entries(found)) console.log('  ' + k + ': ' + v.join(' | '));
    if (res.errors.length) console.log('  lapas kļūdas: ' + res.errors.join(' | '));
    process.exit(1);
  }
  console.log('B1 EN / RU: ekrānā nav latviešu teksta (poga, piekrišanas kartīte, 12 kartītes, 11 kļūdas)');
})().catch(e => { console.error(e); process.exit(1); });
