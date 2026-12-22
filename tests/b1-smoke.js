// B1 (01.12.2026): „Nofotografē zīmes” pārlūkā (Playwright, Chromium), bez īsta servera un AI.
// Atver lietotni kā PREVIEW (index.html caur tools/build-preview.mjs czPreviewHtml + preview.js), b1-read atbildi aizstāj.
// Pārbauda: poga ir tikai preview; pirmajā reizē paziņojums; kamera (faila izvēle) → uz serveri aiziet JPEG ≤ 1280 px BEZ EXIF
// (arī GPS); kartīte „NĒ — apstāties aizliegts” / „JĀ līdz …” ar atgādinājumu / „NEVAR DROŠI NOTEIKT”; limita kļūda;
// „Te noliku mašīnu” saglabā B1 atbildi; nav CSP pārkāpumu un lapas kļūdu. Produkcijas režīmā poga neparādās.
// Lietošana: node tests/b1-smoke.js <repo mape> <izvades prefikss>   (vendor/ jābūt — bash tools/vendor.sh)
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
  const run = async preview => {
    const ctx = await browser.newContext({ timezoneId: 'Europe/Riga', serviceWorkers: 'block', viewport: { width: 420, height: 860 },
      geolocation: { latitude: 56.95, longitude: 24.11 }, permissions: ['geolocation'] });
    await ctx.addInitScript(v => { try { for (const k of ['cz.consent', 'cz.preview.consent']) localStorage.setItem(k, JSON.stringify({ terms: v.terms, privacy: v.privacy, at: 'x' })); localStorage.setItem('cz.lang', 'lv'); } catch (e) {} }, consentV);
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
        if (reply.delay) await new Promise(r => setTimeout(r, reply.delay));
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

  // 1) Produkcija — pogas nav
  {
    const { ctx, page } = await run(false);
    res.steps.prodNoButton = await page.evaluate(() => !document.querySelector('#parkBody .pk-photo') && !b1Enabled());
    res.steps.prodCsp = await page.evaluate(() => window.__csp.length);
    await ctx.close();
  }
  // 2) Preview
  const { ctx, page } = await run(true);
  res.steps.previewButton = await page.evaluate(() => !!document.querySelector('#parkBody .pk-photo'));
  // Dizains: pirmais elements, pilna platuma, dzeltens, liels skāriena laukums, „Jauns” līdz pirmajai izmantošanai
  res.steps.design = await page.evaluate(() => {
    const b = document.querySelector('#parkBody .b1-big'), body = document.getElementById('parkBody'), cs = getComputedStyle(b), r = b.getBoundingClientRect();
    return { first: body.firstElementChild === b, bg: cs.backgroundColor, color: cs.color, h: Math.round(r.height), wide: r.width >= body.clientWidth - 40,
      text: b.textContent, isNew: !!b.querySelector('.b1-new'), weight: +cs.fontWeight, size: parseFloat(cs.fontSize) };
  });
  // Testa foto: 2400×1800 JPEG ar EXIF (GPS)
  // (zīme ar svītrām — ass, gaišs; tumšais — tas pats ar 12 % gaišuma: 21.12 gaišuma pārbaude)
  const mkJpg = async k => Buffer.from(await page.evaluate(async k => {
    const c = document.createElement('canvas'); c.width = 2400; c.height = 1800;
    const g = c.getContext('2d'); g.fillStyle = '#2a6'; g.fillRect(0, 0, 2400, 1800); g.fillStyle = '#c00'; g.beginPath(); g.arc(1200, 900, 400, 0, 7); g.fill();
    g.fillStyle = '#fff'; for (let x = 0; x < 2400; x += 60) g.fillRect(x, 0, 24, 1800);
    if (k < 1) { g.fillStyle = `rgba(0,0,0,${1 - k})`; g.fillRect(0, 0, 2400, 1800); }
    const b = new Uint8Array(await (await new Promise(r => c.toBlob(r, 'image/jpeg', 0.9))).arrayBuffer());
    return Array.from(b);
  }, k));
  const jpg = await mkJpg(1), dark = await mkJpg(0.12);
  const app1 = Buffer.concat([Buffer.from([0xff, 0xe1, 0, 0]), Buffer.from('Exif\0\0GPS 56.950000 24.110000 iPhone')]);
  app1.writeUInt16BE(app1.length - 2, 2);
  const photo = Buffer.concat([jpg.subarray(0, 2), app1, jpg.subarray(2)]);
  res.steps.photoHasExif = jpegInfo(photo).exif;
  const shoot = async (opts = {}) => {
    const fc = page.waitForEvent('filechooser', { timeout: 10000 }).catch(() => null);
    await page.click('#parkBody .pk-photo');
    let chooser;
    if (await page.$('#fcUse [data-act="accept"]')) {
      // Audits 21.12 Nr. 4: piekrišanas kartīte (czFeatureUse) — līdz „Piekrītu un fotografēt” serverī nekas netiek ierakstīts
      res.steps.notice = (await page.$eval('#fcUse [data-act="accept"]', e => e.textContent)) === 'Piekrītu un fotografēt';
      res.steps.noConsentBeforeAccept = !consents.some(c => c.kind === 'parking_photo') && calls === 0;
      const fc2 = page.waitForEvent('filechooser', { timeout: 10000 });
      await page.click('#fcUse [data-act="accept"]');
      chooser = await fc2;
    } else chooser = await fc;
    if (!chooser) throw new Error('kamera neatvērās: ' + JSON.stringify(await page.evaluate(() => [document.querySelector('#parkBody').innerText.slice(0, 300), typeof b1Start, typeof b1Pick])));
    await chooser.setFiles({ name: 'zime.jpg', mimeType: 'image/jpeg', buffer: opts.buf || photo });
    // 21.12: „Iezīmē zīmi” — pēc izvēles iezīmē apgabalu (daļās) un sūta
    await page.waitForSelector('.b1-crop .b1-crop-img', { timeout: 10000 });
    res.steps.cropShown = true;
    if (opts.crop) {
      const b = await page.$eval('.b1-crop .b1-crop-img', e => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; });
      await page.mouse.move(b[0] + b[2] * opts.crop[0], b[1] + b[3] * opts.crop[1]); await page.mouse.down();
      await page.mouse.move(b[0] + b[2] * opts.crop[2], b[1] + b[3] * opts.crop[3], { steps: 5 }); await page.mouse.up();
      res.steps.cropLabel = await page.$eval('.b1-crop .b1-go', e => e.textContent);
      if (!res.steps.cropShot) { res.steps.cropShot = true; await page.screenshot({ path: OUT + '-crop.png' }); }
    }
    if (opts.stop) return;
    await page.click('.b1-crop .b1-go');
  };
  // a) Apstāties aizliegts
  reply = { body: { ok: true, prompt: 'p2', read: { unreadable: false, signs: [S({ kind: 'no_stopping' }), S({ kind: 'other', name: 'speed limit 30' })] } } };
  await shoot({ crop: [0.25, 0.25, 0.75, 0.75] });
  await page.waitForFunction(() => /NĒ — apstāties aizliegts/.test(document.querySelector('#parkBody .pk-head').textContent), null, { timeout: 15000 })
    .catch(async e => { console.error('DEBUG', calls, res.errors, await page.evaluate(() => [document.querySelector('#parkBody .pk-head').textContent, (document.getElementById('parkToast') || {}).textContent, window.__csp, !!document.querySelector('#fcUse'), !!document.querySelector('.b1-wait')]), await page.evaluate(async () => { const a = czAuthGet(); try { return [!!a, typeof RIDES_CONFIG !== 'undefined' && RIDES_CONFIG.url, !!(a && a.captcha), await a.token({ create: true })]; } catch (x) { return ['ERR', x.code, x.message, x.status]; } })); throw e; });
  const sent = Buffer.from(lastBody.image, 'base64'), info = jpegInfo(sent);
  res.steps.sentJpeg = info.jpeg; res.steps.sentNoExif = !info.exif && !sent.includes(Buffer.from('GPS 56.95'));
  res.steps.sentSize = [info.w, info.h]; res.steps.cropSent = info.w === 1200 && info.h === 900; res.steps.sentMax1280 = Math.max(info.w, info.h) <= 1280 && info.w > 0;
  res.steps.onlyImageSent = JSON.stringify(Object.keys(lastBody)) === '["image"]';
  // A7: ar konta JWT un piekrišanu serverī (parking_photo) — pirms foto sūtīšanas
  res.steps.sentJwt = lastHeaders.authorization === 'Bearer ' + JWT && !!lastHeaders.apikey;
  res.steps.consentSaved = consents.some(c => c.kind === 'parking_photo' && c.accepted === true);
  res.steps.reasonFromPhoto = await page.evaluate(() => [...document.querySelectorAll('#parkBody .pk-rs')].some(e => /tavs foto/.test(e.textContent)));
  res.steps.fineB1 = await page.evaluate(() => /AI nolasīja no tava foto/.test(document.querySelector('#parkBody .pk-fine').textContent));
  res.steps.noticeOnce = await page.evaluate(() => czFeatureConsent('parking_photo') === true && !localStorage.getItem('cz.b1.notice'));
  res.steps.newGone = await page.evaluate(() => !document.querySelector('#parkBody .b1-new') && /Nofotografē vēlreiz/.test(document.querySelector('#parkBody .b1-big').textContent));
  // a2) Tumšs foto → „Par tumšu …”, netiek sūtīts; „Nofotografē vēlreiz” atver kameru atkal → labs foto tiek sūtīts
  {
    const before = calls;
    await shoot({ buf: dark, stop: true });
    await page.click('.b1-crop .b1-go');
    await page.waitForSelector('.b1-crop .b1-crop-warn:not([hidden])', { timeout: 5000 });
    res.steps.darkWarn = await page.$eval('.b1-crop .b1-crop-warn', e => e.textContent);
    await page.screenshot({ path: OUT + '-dark.png' });
    res.steps.darkNotSent = calls === before;
    const fc = page.waitForEvent('filechooser', { timeout: 10000 });
    await page.click('.b1-crop .b1-again');
    await (await fc).setFiles({ name: 'zime.jpg', mimeType: 'image/jpeg', buffer: photo });
    await page.waitForSelector('.b1-crop .b1-go', { timeout: 10000 });
    await page.click('.b1-crop .b1-go');
    for (let i = 0; i < 150 && calls < before + 1; i++) await page.waitForTimeout(100);
    await page.waitForFunction(() => !document.querySelector('.b1-crop') && !document.querySelector('#parkBody .b1-wait'), null, { timeout: 15000 });
    res.steps.retakeSent = calls === before + 1;
  }
  // b) Stāvvieta tikai ar atļauju darbdienās 7–18; pārbaude pirmdien 06:00 → JĀ līdz 07:00 + atgādinājums
  await page.evaluate(() => { const D = Date; const t = new D('2026-12-07T06:00:00+02:00').getTime(); window.Date = class extends D { constructor(...a) { super(...(a.length ? a : [t])); } static now() { return t; } }; });
  reply = { body: { ok: true, prompt: 'p2', read: { unreadable: false, signs: [S({ kind: 'parking', when: 'Mo-Fr 07:00-18:00', only_for: ['permit'], plate_texts: ['7.00-18.00', 'Tikai ar atļaujām'] })] } } };
  await shoot();
  await page.waitForFunction(() => /JĀ līdz 07:00/.test(document.querySelector('#parkBody .pk-head').textContent), null, { timeout: 15000 });
  res.steps.yesUntil = true;
  res.steps.reminder = await page.evaluate(() => !!document.querySelector('#parkBody .pk-remind') && !!document.querySelector('#parkBody .pk-cal'));
  await page.click('#parkBody .pk-savecar');
  res.steps.carSaved = await page.evaluate(() => { const c = parkLoadCar(); return !!c && /JĀ līdz 07:00/.test(c.headline) && c.until === new Date('2026-12-07T07:00:00+02:00').getTime(); });
  res.steps.liveKeepsB1 = await page.evaluate(() => { parkRefreshLive(); return /JĀ līdz 07:00/.test(document.querySelector('#parkBody .pk-head').textContent); });
  // b2) 21.12: divi atgādinājumi (bezmaksas beigas + aizlieguma sākums) un „Kāpēc tā?” — foto ar rāmi (p4 box)
  reply = { body: { ok: true, prompt: 'p4', read: { unreadable: false, signs: [
    S({ kind: 'parking', paid: true, when: '06:00-24:00', only_for: ['customers'], max_stay_min: 90, plate_texts: ['Veikala LIDL apmeklētājiem 1,5 h bez maksas'], box: [100, 80, 700, 480] }),
    S({ kind: 'no_parking', when: '00:00-06:00', plate_texts: ['ZONA', '00.00-6.00'], box: [120, 540, 700, 920] })] } } };
  await shoot();
  await page.waitForFunction(() => /JĀ, 90 min bez maksas/.test(document.querySelector('#parkBody .pk-head').textContent), null, { timeout: 15000 });
  res.steps.twoReminders = await page.evaluate(() => (document.querySelector('#parkBody .pk-remind') || {}).textContent);
  res.steps.calTwo = await page.evaluate(() => (document.querySelector('#parkBody .pk-cal') || {}).textContent);
  res.steps.why = await page.evaluate(() => { const w = document.querySelector('#parkBody .b1-why'); return w ? [w.querySelectorAll('.b1-why-box').length, w.querySelectorAll('.b1-why-box.main').length, /^blob:/.test(w.querySelector('img').src)] : null; });
  await page.screenshot({ path: OUT + '-why.png' });
  await page.click('#parkBody .pk-remind');
  res.steps.carRems = await page.evaluate(() => { const c = parkLoadCar(); return c && c.reminders ? c.reminders.map(r => new Date(r.at).toTimeString().slice(0, 5)) : null; });
  res.steps.noPhotoInCar = await page.evaluate(() => !JSON.stringify(parkLoadCar()).includes('blob:') && !Object.keys(localStorage).some(k => /blob:/.test(localStorage.getItem(k) || '')));
  // b3) 21.12: „Man ir šī atļauja” → saglabā ierīcē → „JĀ — tev ir atļauja”; nekas netiek sūtīts
  reply = { body: { ok: true, prompt: 'p4', read: { unreadable: false, signs: [S({ kind: 'parking', zone: true, only_for: ['permit'], plate_texts: ['Tikai ar DzĪB "Anniņmuižas nami" atļaujām'], box: [50, 300, 800, 700] })] } } };
  await shoot();
  await page.waitForFunction(() => /NĒ — stāvēt nedrīkst/.test(document.querySelector('#parkBody .pk-head').textContent), null, { timeout: 15000 });
  const callsBefore = calls;
  await page.click('#parkBody .b1-iperm');
  res.steps.permitPrefill = await page.$eval('#parkBody .b1-pf-name', e => e.value);
  await page.screenshot({ path: OUT + '-permit.png' });
  await page.click('#parkBody .b1-pf-save');
  await page.waitForFunction(() => /JĀ — tev ir atļauja/.test(document.querySelector('#parkBody .pk-head').textContent), null, { timeout: 5000 });
  res.steps.permitYes = true;
  res.steps.permitStored = await page.evaluate(() => localStorage.getItem('cz.b1.permits'));
  res.steps.permitNotSent = calls === callsBefore;
  res.steps.permitsRow = await page.evaluate(() => !document.getElementById('permitsRow').hidden);
  // Audits 21.12 Nr. 3: klienta atļaujai jānorāda veikals (bez tā nesaglabā)
  res.steps.shopForm = await page.evaluate(() => {
    let saved = 0; const f = b1PermitForm(null, () => { saved++; }, null); document.body.appendChild(f);
    const sel = f.querySelector('.b1-pf-kind'); sel.value = 'customers'; sel.dispatchEvent(new Event('change'));
    f.querySelector('.b1-pf-save').click();
    const out = { label: f.querySelector('.b1-pf-row:nth-of-type(2) span').textContent, err: f.querySelector('.b1-pf-err').textContent, saved };
    f.querySelector('.b1-pf-name').value = 'LIDL'; f.querySelector('.b1-pf-save').click(); out.saved2 = saved;
    out.stored = JSON.parse(localStorage.getItem('cz.b1.permits') || '[]').some(p => p.kind === 'customers' && p.name === 'LIDL');
    b1PermitsSave(JSON.parse(localStorage.getItem('cz.b1.permits') || '[]').filter(p => p.kind !== 'customers')); f.remove();
    return out;
  });
  // c) Nedroša nolasīšana
  reply = { body: { ok: true, prompt: 'p2', read: { unreadable: false, signs: [S({ kind: 'no_parking', confidence: 0.6 })] } } };
  await shoot();
  await page.waitForFunction(() => /NEVAR DROŠI NOTEIKT/.test(document.querySelector('#parkBody .pk-head').textContent), null, { timeout: 15000 });
  res.steps.unsure = true;
  // d) Dienas limits — kartīte nemainās, paziņojums
  reply = { status: 429, body: { error: 'daily_limit' } };
  await shoot();
  await page.waitForFunction(() => /limits ir sasniegts/.test((document.getElementById('parkToast') || {}).textContent || ''), null, { timeout: 15000 });
  res.steps.limitToast = true;
  // e) A7: serverī nav piekrišanas — atkal piekrišanas teksts (nevis kļūda)
  reply = { status: 403, body: { error: 'no_consent' } };
  {
    const fc = page.waitForEvent('filechooser', { timeout: 10000 });
    await page.click('#parkBody .pk-photo');
    await (await fc).setFiles({ name: 'zime.jpg', mimeType: 'image/jpeg', buffer: photo });
    await page.click('.b1-crop .b1-go');
  }
  await page.waitForSelector('#fcUse [data-act="accept"]', { timeout: 15000 });
  res.steps.noConsentAsks = await page.evaluate(() => czFeatureConsent('parking_photo') === null);
  // f) Audits 21.12 Nr. 4: atsaukšana iestatījumos „Privātums” — serverī accepted=false; nākamais foto — kartīte, nekas netiek sūtīts
  {
    await page.click('#fcUse [data-act="accept"]').catch(() => {});        // atkal piekrīt (kamera atveras — aizveram)
    await page.waitForTimeout(300);
    await page.evaluate(() => { const c = document.querySelector('.b1-crop'); if (c) c.remove(); });
    const sw = await page.evaluate(() => { const e = document.getElementById('fc-parking_photo'); return e ? e.checked : 'nav'; });
    res.steps.settingsToggleOn = sw === true;
    const before = consents.length, callsBefore = calls;
    await page.evaluate(() => { const e = document.getElementById('fc-parking_photo'); e.checked = false; e.dispatchEvent(new Event('change')); });
    await page.waitForTimeout(500);
    res.steps.revokeSent = consents.slice(before).some(c => c.kind === 'parking_photo' && c.accepted === false);
    res.steps.revokedLocal = await page.evaluate(() => czFeatureConsent('parking_photo') === false);
    const fc3 = page.waitForEvent('filechooser', { timeout: 3000 }).catch(() => null);
    await page.click('#parkBody .pk-photo');
    res.steps.revokedAsks = !!(await page.waitForSelector('#fcUse [data-act="accept"]', { timeout: 5000 }).catch(() => null)) && !(await fc3);
    res.steps.revokedNoSend = calls === callsBefore && !consents.slice(before).some(c => c.kind === 'parking_photo' && c.accepted === true);
    await page.click('#fcUse [data-act="cancel"]');
    res.steps.cancelNoConsent = await page.evaluate(() => czFeatureConsent('parking_photo') === false);
    // b1Auth pats piekrišanu neieraksta: bez piekrišanas — need_consent, bez pieprasījumiem
    res.steps.authNeedsConsent = await page.evaluate(async () => { try { await b1Auth(); return 'ok'; } catch (e) { return e.code; } }) === 'need_consent';
    // Pārskats (PR #72): piekrišana citam kontam neder — jautā vēlreiz, serverim „true” netiek sūtīts
    const b2 = consents.length;
    res.steps.otherAccount = await page.evaluate(async () => {
      czFeatureConsentSave('parking_photo', true, { version: '1', via: 'test' });
      localStorage.setItem(CZ_FEATURE_PREFIX + 'parking_photo.user', 'cits-konts');
      let code = 'ok'; try { await b1Auth(); } catch (e) { code = e.code; }
      return code === 'need_consent' && czFeatureConsent('parking_photo') === null && !localStorage.getItem(CZ_FEATURE_PREFIX + 'parking_photo.user');
    }) && !consents.slice(b2).some(c => c.kind === 'parking_photo' && c.accepted === true);
    // Pārskats: atsaukums, kas nenonāca serverī (bez tīkla / sesijas), tiek nosūtīts, tiklīdz ir sesija (b1ConsentReconcile)
    const b3 = consents.length;
    await page.evaluate(() => {
      localStorage.removeItem('cz.consent.sent.parking_photo');
      localStorage.setItem(CZ_FEATURE_PREFIX + 'parking_photo', JSON.stringify({ accepted: false, version: '1', at: 'x', via: 'settings' }));
      b1ConsentReconcile();
    });
    await page.waitForTimeout(500);
    res.steps.revokeReconciled = consents.slice(b3).some(c => c.kind === 'parking_photo' && c.accepted === false);
  }
  res.steps.calls = calls;
  // g) Audits 21.12 Nr. 10: foto atmiņā izdzēsts arī, pārbaudot citu vietu (agrāk — tikai aizverot), un netiek izveidots, ja
  //    kartīte aizvērta, kamēr foto vēl tiek nolasīts
  await page.evaluate(() => { window.__rev = []; window.__mk = 0; const r = URL.revokeObjectURL.bind(URL), c = URL.createObjectURL.bind(URL);
    URL.revokeObjectURL = u => { window.__rev.push(u); return r(u); }; URL.createObjectURL = b => { window.__mk++; return c(b); }; });
  res.steps.otherPlaceForgets = await page.evaluate(() => {
    const old = parkCur && parkCur.b1Img; if (!old) return 'nav foto';
    parkCheck(parkCur.lat + 0.002, parkCur.lng + 0.002, { own: false });
    return window.__rev.includes(old) && !(parkCur && parkCur.b1Img);
  });
  await page.waitForFunction(() => parkCur && !parkCur.b1 && document.querySelector('#parkBody .pk-photo'), null, { timeout: 30000 });
  await page.evaluate(() => czFeatureConsentSave('parking_photo', true, { version: '1', via: 'test' }));
  reply = { delay: 2500, body: { ok: true, prompt: 'p4', read: { unreadable: false, signs: [S({ kind: 'no_stopping' })] } } };
  {
    const callsBefore = calls;
    await shoot();
    await page.waitForFunction(() => document.querySelector('.b1-wait'), null, { timeout: 10000 });
    const mk0 = await page.evaluate(() => { closeParkSheet(); return window.__mk; });
    await page.waitForTimeout(3500);
    res.steps.closedInFlight = await page.evaluate(m => window.__mk === m && !parkCur, mk0) && calls === callsBefore + 1;
  }
  // h) Audits 21.12 Nr. 26 (V5): braucot (≥ 10 km/h) kamera neatveras — kartīte „Braucot fotografēt nevar.”; „Esmu pasažieris” — atveras
  {
    await page.evaluate(() => parkCheck(56.95, 24.11, { own: false }));
    await page.waitForFunction(() => parkCur && document.querySelector('#parkBody .pk-photo'), null, { timeout: 30000 });
    await page.evaluate(() => { driveLock.moving = true; driveLock.passenger = false; });
    const callsBefore = calls;
    const fc = page.waitForEvent('filechooser', { timeout: 2000 }).then(() => true, () => false);
    await page.click('#parkBody .pk-photo');
    const opened = await fc;
    const card = await page.evaluate(() => { const c = document.getElementById('driveLockCard'); return c && !c.hidden ? document.getElementById('driveLockTitle').textContent : null; });
    const fc2 = page.waitForEvent('filechooser', { timeout: 5000 }).catch(() => null);
    await page.click('#driveLockPassenger');
    await page.click('#parkBody .pk-photo');
    const ch2 = await fc2;
    if (ch2) await ch2.setFiles([]);
    await page.waitForTimeout(300);
    res.steps.drivingNoCamera = { opened, card, passenger: !!ch2, calls: calls - callsBefore };
    await page.evaluate(() => { driveLock.moving = false; driveLock.passenger = false; });
  }
  reply = { body: { ok: true, prompt: 'p2', read: { unreadable: false, signs: [] } } };
  // 21.12: aizverot kartīti — foto atmiņā izdzēsts
  await page.evaluate(() => closeParkSheet());
  res.steps.photoForgotten = await page.evaluate(() => !parkCur || !parkCur.b1Img);
  res.steps.previewCsp = await page.evaluate(() => window.__csp);
  await page.screenshot({ path: OUT + '.png' });
  await ctx.close();
  await browser.close();
  fs.writeFileSync(OUT + '.json', JSON.stringify(res, null, 1));
  const s = res.steps;
  const d = s.design || {};
  const designOk = d.first && d.bg === 'rgb(255, 198, 26)' && d.color === 'rgb(42, 31, 0)' && d.h >= 56 && d.wide && /Nofotografē zīmi/.test(d.text) && d.isNew && d.weight >= 700 && d.size >= 18;
  const ok = designOk && s.newGone && s.prodNoButton && !s.prodCsp && s.previewButton && s.notice && s.photoHasExif && s.sentJpeg && s.sentNoExif && s.sentMax1280 && s.onlyImageSent
    && s.reasonFromPhoto && s.fineB1 && s.noticeOnce && s.yesUntil && s.reminder && s.carSaved && s.liveKeepsB1 && s.unsure && s.limitToast && s.calls === 8
    && s.cropShown && s.cropSent && s.cropLabel === 'Sūtīt iezīmēto' && /Par tumšu/.test(s.darkWarn || '') && s.darkNotSent && s.retakeSent
    && s.twoReminders === 'Atgādināt 07:15 un 23:45' && s.calTwo === 'Kalendārā (2)' && JSON.stringify(s.why) === '[2,1,true]' && JSON.stringify(s.carRems) === '["07:15","23:45"]' && s.noPhotoInCar
    && s.noConsentBeforeAccept && s.settingsToggleOn && s.revokeSent && s.revokedLocal && s.revokedAsks && s.revokedNoSend && s.cancelNoConsent && s.authNeedsConsent && s.otherAccount && s.revokeReconciled && s.shopForm && s.shopForm.label === 'Veikals kā uz zīmes' && /veikala nosaukumu/.test(s.shopForm.err) && s.shopForm.saved === 0 && s.shopForm.saved2 === 1 && s.shopForm.stored && s.permitPrefill === 'DzĪB "Anniņmuižas nami"' && s.permitYes && /Anniņmuižas nami/.test(s.permitStored || '') && s.permitNotSent && s.permitsRow && s.photoForgotten && s.otherPlaceForgets === true && s.closedInFlight
    && s.sentJwt && s.consentSaved && s.noConsentAsks
    && JSON.stringify(s.drivingNoCamera) === JSON.stringify({ opened: false, card: 'Braucot fotografēt nevar.', passenger: true, calls: 0 })
    && !s.previewCsp.length && !res.errors.length;
  console.log(ok ? 'B1 tests: viss kārtībā' : 'B1 tests: KĻŪDA ' + JSON.stringify(res));
  process.exit(ok ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
