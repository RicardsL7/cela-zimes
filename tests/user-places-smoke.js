// Meklēšanas 3. slānis (24.12.2026): lietotāju pievienotas vietas pārlūkā (Playwright, Chromium). Serveris — testa aizstājējs
// (atbildes dod tests; datubāzes adrese pārlūkā neatrisinās — prod-guard.js): RPC user_places_near / user_place_add / user_place_vote.
//   1) Meklējot — saraksta beigās „Pievienot vietu”; ja nekas netika atrasts — „Nekas netika atrasts · Pievienot vietu kartei”.
//   2) Pieskāriens → krustiņš kartes centrā → „Tālāk” → forma (nosaukums jau ielikts) → „Pievienot” → serverim nosaukums, veids,
//      kartes centrs; paziņojums „Paldies!”.
//   3) Pēc tam tā pati meklēšana → sava vieta augšā ar „Tava vieta · gaida apstiprinājumu”.
//   4) Mašīna stāv ≤ 100 m no citas kopienas vietas → kartīte „Vai šī vieta ir šeit?” → „Ir” → serverim balss un vieta.
//   5) user_places_near saņem apgabala centru noapaļotu līdz 0,1° (ne precīzu vietu).
// Lietošana: node tests/user-places-smoke.js <repo mape> <izvades prefikss>
const { chromium } = require('playwright');
const { guardedLaunch } = require('./prod-guard.js');
const fs = require('fs'), path = require('path');
// Datubāzes adrese no rides-config.js — pieprasījumus atbild ŠIS tests (pārlūkā tā neatrisinās, prod-guard.js); tīklā nekas neiziet
const ARGS = process.argv.slice(2);
const ROOT = ARGS[0], OUT = ARGS[1] || '/tmp/user-places-smoke';
const SB = new URL((fs.readFileSync(path.join(ROOT, 'rides-config.js'), 'utf8').match(/url: '([^']+)'/) || [])[1]).hostname;
const STYLE = { version: 8, sources: {}, layers: [{ id: 'background', type: 'background', paint: { 'background-color': '#dde' } }] };
const mime = f => f.endsWith('.js') || f.endsWith('.mjs') ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : f.endsWith('.html') ? 'text/html' : f.endsWith('.json') ? 'application/json' : f.endsWith('.svg') ? 'image/svg+xml' : f.endsWith('.png') ? 'image/png' : 'application/octet-stream';

(async () => {
  const browser = await guardedLaunch(chromium, { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = await browser.newContext({ timezoneId: 'Europe/Riga', serviceWorkers: 'block', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const authSrc = fs.readFileSync(path.join(ROOT, 'auth.js'), 'utf8');
  const v = { terms: (authSrc.match(/CZ_TERMS_VERSION = '([^']+)'/) || [])[1], privacy: (authSrc.match(/CZ_PRIVACY_VERSION = '([^']+)'/) || [])[1] };
  await ctx.addInitScript(v => {
    try {
      localStorage.setItem('cz.consent', JSON.stringify({ terms: v.terms, privacy: v.privacy, at: 'x' }));
      localStorage.setItem('cz.lang', 'lv'); localStorage.setItem('cz.traffic.share', 'no');
      localStorage.setItem('cz.auth.session', JSON.stringify({ access_token: 'test-token', refresh_token: 'r', expires_at: Date.now() + 3600e3,
        user: { id: '9a000000-0000-0000-0000-000000000001', email: 'a@example.test', is_anonymous: false } }));
    } catch (e) {}
  }, v);
  const rpc = [];
  let near = [], confirm = [];
  await ctx.route('**/*', route => {
    const u = new URL(route.request().url());
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, apikey, content-type, x-client-info, prefer, accept-profile, content-profile', 'access-control-allow-methods': 'GET, POST, PATCH, DELETE, OPTIONS', 'content-type': 'application/json' };
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    if (u.hostname === 'app.test') {
      // Overture vietas (#109) šeit neattiecas: tajās ir īsts „Vincents” Rīgā — bez tā tests atkarīgs no ielādes ātruma (CI krita)
      if (u.pathname.startsWith('/data/overture-places/')) return route.fulfill({ status: 404, body: 'nf' });
      const f = path.join(path.resolve(ROOT), decodeURIComponent(u.pathname));
      if (f.startsWith(path.resolve(ROOT)) && fs.existsSync(f) && fs.statSync(f).isFile()) return route.fulfill({ status: 200, body: fs.readFileSync(f), headers: { 'content-type': mime(f) } });
      return route.fulfill({ status: 404, body: 'nf' });
    }
    if (u.hostname === 'tiles.openfreemap.org' && u.pathname.startsWith('/styles/')) return route.fulfill({ status: 200, body: JSON.stringify(STYLE), headers: cors });
    if (u.hostname === 'photon.komoot.io') return route.fulfill({ status: 200, headers: cors, body: JSON.stringify({ type: 'FeatureCollection', features: [] }) });
    if (u.hostname === 'nominatim.openstreetmap.org') return route.fulfill({ status: 200, headers: cors, body: '[]' });
    if (u.hostname === SB && u.pathname.startsWith('/rest/v1/rpc/')) {
      const name = u.pathname.slice('/rest/v1/rpc/'.length);
      let body = {}; try { body = JSON.parse(route.request().postData() || '{}'); } catch (e) {}
      rpc.push({ name, body, auth: route.request().headers().authorization || '' });
      if (name === 'user_places_near') return route.fulfill({ status: 200, headers: cors, body: JSON.stringify(near) });
      if (name === 'user_places_to_confirm') return route.fulfill({ status: 200, headers: cors, body: JSON.stringify(confirm) });
      if (name === 'user_place_add') return route.fulfill({ status: 200, headers: cors, body: JSON.stringify({ ok: true, id: '7c000000-0000-0000-0000-000000000001', status: 'pending' }) });
      if (name === 'user_place_vote') return route.fulfill({ status: 200, headers: cors, body: JSON.stringify({ ok: true, status: 'visible' }) });
      if (name === 'user_places_forget') return route.fulfill({ status: 200, headers: cors, body: JSON.stringify({ ok: true, votes: 1, deleted: 1, kept: 0 }) });
      if (name === 'wallet_get') return route.fulfill({ status: 200, headers: cors, body: JSON.stringify({ balance: 0, can_spend: true }) });
      return route.fulfill({ status: 200, headers: cors, body: '[]' });
    }
    if (u.hostname === SB) return route.fulfill({ status: 200, headers: cors, body: '{}' });
    return route.fulfill({ status: 503, body: '', headers: cors });
  });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', e => errs.push(String(e && e.message || e).slice(0, 300)));
  if (process.env.UP_DEBUG) page.on('console', m => console.log('console', m.type(), m.text().slice(0, 300)));
  await page.goto('https://app.test/index.html');
  await page.waitForFunction(() => typeof map !== 'undefined' && map && map.isStyleLoaded && map.isStyleLoaded() && typeof czUserPlaceStart === 'function'
    && typeof czFeatureConsentSave === 'function', null, { timeout: 30000 })
    .catch(async e => { throw new Error('lapa negatavojas: ' + await page.evaluate(() => [typeof map, typeof czUserPlaceStart, typeof czFeatureConsentSave, document.readyState].join('/')).catch(x => x.message) + ' ' + errs.join(' | ')); });
  await page.evaluate(() => { map.jumpTo({ center: [24.1052, 56.9496], zoom: 15 }); });
  await page.waitForTimeout(1800);
  const res = { steps: {} }, S = res.steps;
  const buttons = () => page.evaluate(() => [...document.querySelectorAll('#results li button')].map(b => b.className + ':' + b.textContent));
  const search = async q => {
    await page.evaluate(() => { if (typeof cancelPreview === 'function') cancelPreview(); const i = document.getElementById('searchInput'); i.value = ''; i.focus(); });
    await page.waitForTimeout(200);
    await page.keyboard.type(q, { delay: 20 });
    await page.waitForFunction(() => document.querySelectorAll('#results li button').length > 0 && !document.getElementById('results').hidden, null, { timeout: 6000 }).catch(() => {});
    await page.waitForTimeout(700);
    return buttons();
  };

  // 1) Nekas netika atrasts → viena rinda „Nekas netika atrasts · Pievienot vietu kartei”
  S.emptyRow = await search('Vincents');
  // 5) apgabala centrs noapaļots līdz 0,1°
  const n1 = rpc.find(r => r.name === 'user_places_near');
  S.nearCoarse = !!n1 && Math.abs(n1.body.p_lat * 10 - Math.round(n1.body.p_lat * 10)) < 1e-9 && Math.abs(n1.body.p_lng * 10 - Math.round(n1.body.p_lng * 10)) < 1e-9;
  // 6) bez piekrišanas — bez konta pieteikšanās (review L1)
  S.nearAnon = !!n1 && n1.auth === '';
  await page.evaluate(() => czFeatureConsentSave('user_places', true, { version: '1', via: 'test' }));
  // 2) Pievienot: krustiņš → Tālāk → forma → Pievienot
  await page.evaluate(() => { const b = document.querySelector('#results li button.r-add'); if (b) b.click(); });
  await page.waitForTimeout(400);
  S.cross = await page.evaluate(() => !!document.querySelector('#upPick .up-cross') && document.getElementById('results').hidden);
  await page.screenshot({ path: OUT + '-pick.png' });
  await page.click('#upPick [data-act="next"]');
  await page.waitForSelector('#upForm', { timeout: 3000 }).catch(() => {});
  S.formName = await page.evaluate(() => (document.getElementById('upName') || {}).value);
  await page.selectOption('#upKind', 'food');
  await page.fill('#upAddr', 'Elizabetes iela 19');
  await page.waitForTimeout(400);
  await page.screenshot({ path: OUT + '-form.png' });
  const center = await page.evaluate(() => { const c = map.getCenter(); return { lat: c.lat, lng: c.lng }; });
  await page.click('#upForm [data-act="send"]');
  await page.waitForTimeout(800);
  const add = rpc.find(r => r.name === 'user_place_add');
  S.addBody = add ? { ...add.body, auth: add.auth } : null;
  S.addOk = !!add && add.body.p_name === 'Vincents' && add.body.p_kind === 'food' && add.body.p_addr === 'Elizabetes iela 19'
    && Math.abs(add.body.p_lat - center.lat) < 1e-6 && Math.abs(add.body.p_lng - center.lng) < 1e-6 && add.auth === 'Bearer test-token';
  S.formClosed = await page.evaluate(() => !document.getElementById('upForm'));
  // 3) Sava vieta meklēšanā (serveris to tagad atdod)
  near = [{ id: '7c000000-0000-0000-0000-000000000001', name: 'Vincents', kind: 'food', lat: center.lat, lng: center.lng, addr: 'Elizabetes iela 19', status: 'pending', mine: true }];
  // Cita lietotāja gaidošā vieta — tikai apstiprināšanai uz vietas (user_places_to_confirm; review H1)
  confirm = [{ id: '7c000000-0000-0000-0000-000000000002', name: 'Taka', kind: 'food', lat: 56.9590, lng: 24.1430, addr: 'Miera iela 10' }];
  S.mine = await search('Vincents');
  S.nearWithAuth = rpc.filter(r => r.name === 'user_places_near').pop().auth === 'Bearer test-token';
  // 4) Stāv ≤ 100 m no „Taka” → jautājums → „Ir”
  await page.evaluate(() => {
    if (typeof cancelPreview === 'function') cancelPreview();
    document.getElementById('searchInput').blur();
    window.garage = window.garage || {}; if (typeof garage !== 'undefined') garage.wallet = Object.assign({}, garage.wallet, { can_spend: true });
    state.me = { lat: 56.95905, lng: 24.14305, speedKmh: 0, accuracy: 8, heading: 0 };
  });
  await page.waitForSelector('#upPrompt.show', { timeout: 20000 }).catch(() => {});
  S.prompt = await page.evaluate(() => { const b = document.querySelector('#upPrompt.show'); return b ? b.textContent : ''; });
  await page.screenshot({ path: OUT + '-prompt.png' });
  await page.evaluate(() => { const b = document.querySelector('#upPrompt .rp-btn.yes'); if (b) b.click(); });
  await page.waitForTimeout(800);
  const vote = rpc.find(r => r.name === 'user_place_vote');
  S.voteOk = !!vote && vote.body.p_id === '7c000000-0000-0000-0000-000000000002' && vote.body.p_vote === 'yes' && Math.abs(vote.body.p_lat - 56.95905) < 1e-9
    && vote.body.p_speed_kmh === 0 && vote.body.p_accuracy === 8 && vote.body.p_mock === false;
  const cf = rpc.find(r => r.name === 'user_places_to_confirm');
  S.confirmCoarse = !!cf && cf.body.p_lat === 56.96 && cf.body.p_lng === 24.14 && cf.auth === 'Bearer test-token';
  // 7) Otrs jautājums ne ātrāk kā pēc 2 min (cita vieta blakus)
  confirm = [{ id: '7c000000-0000-0000-0000-000000000003', name: 'Milda', kind: 'food', lat: 56.95906, lng: 24.14306, addr: '' }];
  await page.evaluate(() => { if (typeof upForget === 'function') upForget(); });
  await page.waitForTimeout(5000);
  S.noSecond = await page.evaluate(() => !document.querySelector('#upPrompt.show'));
  // 8) Piekrišanas atsaukšana iestatījumos „Privātums” → serverī user_places_forget (ar kontu), atzīme notīrīta (lēmums 24.12)
  await page.evaluate(() => CZ_FEATURES.find(f => f.id === 'user_places').set(false));
  await page.waitForTimeout(800);
  const fg = rpc.find(r => r.name === 'user_places_forget');
  S.forget = !!fg && fg.auth === 'Bearer test-token' && await page.evaluate(() => localStorage.getItem('cz.userplace.forget') === null
    && localStorage.getItem('cz.userplace') === null && czFeatureConsent('user_places') === false);
  res.errors = errs;
  await browser.close();
  fs.writeFileSync(OUT + '.json', JSON.stringify(res, null, 1));
  const ok = S.emptyRow.length === 1 && /^r-add:Nekas netika atrastsPievienot vietu kartei$/.test(S.emptyRow[0]) && S.nearCoarse && S.nearAnon && S.nearWithAuth && S.cross
    && S.formName === 'Vincents' && S.addOk && S.formClosed
    && /^:?VincentsTava vieta · gaida apstiprinājumu$/.test(S.mine[0]) && /^r-add:Pievienot vietu/.test(S.mine[S.mine.length - 1])
    && /TakaVai šī vieta ir šeit\?/.test(S.prompt) && S.voteOk && S.confirmCoarse && S.noSecond && S.forget && !errs.length;
  console.log('Lietotāju vietu tests: ' + (ok ? 'viss kārtībā' : 'KĻŪDA ' + JSON.stringify(res)));
  process.exit(ok ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
