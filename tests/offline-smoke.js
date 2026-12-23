// B14: bezsaistes režīma tests (Playwright, Chromium). Īsts HTTP serveris uz 127.0.0.1 (service worker vajag drošu adresi),
// ārējie serveri — aizstāti (pamatkartes stils un flīze) vai bloķēti. Pārbauda:
//   1) ar tīklu: sw.js reģistrēts, lapa kontrolēta, lietotnes faili un kartes stils saglabāti; nekas no Supabase/admin kešā;
//   2) bez tīkla (serveris izslēgts + pārlūks offline): lapa atveras no kešatmiņas, skripti strādā, karte ielādē
//      saglabāto stilu, redzams „Nav interneta”, nav lapas kļūdu;
//   3) tīkls atpakaļ: „Internets atkal ir”;
//   4) Android lietotnē (Capacitor) sw.js netiek reģistrēts;
//   5) avārijas izslēgšana (tools/sw-kill.js sw.js vietā) noņem sw.js un tā kešus;
//   6) (audits 21.12 Nr. 32) bez tīkla flīzes nāk no kešatmiņas un karte ir uzzīmēta; otrs tēmas stils (gaišs/tumšs — pēc saules)
//      arī saglabāts un der, ja izvēlētā nav; ja šai vietai flīžu nav — paziņojums to saka godīgi.
// Lietošana: node tests/offline-smoke.js <repo mape> <izvades prefikss>  → <prefikss>.json, <prefikss>.png
process.env.PW_EXPERIMENTAL_SERVICE_WORKER_NETWORK_EVENTS = '1';   // service worker pieprasījumi arī caur ctx.route
const { chromium } = require('playwright');
const { guardedLaunch } = require('./prod-guard.js');   // 17.12: produkcijas datubāze bloķēta
const http = require('http'), fs = require('fs'), path = require('path');
const [ROOT, OUT] = process.argv.slice(2);
// Kartes stils: testa stils ar avotu „t” ielādēts (nevis rezerves klasiskais). map.isStyleLoaded() gaida arī visus avotus un
// attēlus, ko lietotne visu laiku atjauno, — tas nav stabils signāls (lokāli ≈ 1 no 7 reizēm false 30 s).
const STYLE = {
  version: 8,
  sources: { t: { type: 'vector', tiles: ['https://tiles.openfreemap.org/planet/test/{z}/{x}/{y}.pbf'], maxzoom: 14 } },
  layers: [{ id: 'background', type: 'background', paint: { 'background-color': '#dde' } },
    { id: 'fill', type: 'fill', source: 't', 'source-layer': 't', paint: { 'fill-color': '#468' } }],
};
// Nr. 32: īsta vektoru flīze (MVT) — slānis „t” ar vienu daudzstūri pāri visai flīzei (lai var pārbaudīt, ka karte uzzīmēta)
function mvtTile() {
  const varint = n => { const o = []; while (n > 127) { o.push((n & 127) | 128); n >>>= 7; } o.push(n); return o; };
  const field = (f, bytes) => [...varint((f << 3) | 2), ...varint(bytes.length), ...bytes];
  const zz = n => (n << 1) ^ (n >> 31);
  const geom = [9, zz(0), zz(0), 26, zz(4096), zz(0), zz(0), zz(4096), zz(-4096), zz(0), 15].flatMap(varint);
  const feature = [...varint((3 << 3) | 0), 3, ...field(4, geom)];                    // type = POLYGON, geometry
  const layer = [...varint((15 << 3) | 0), 2, ...field(1, [...Buffer.from('t')]), ...field(2, feature), ...varint((5 << 3) | 0), ...varint(4096)];
  return Buffer.from(field(3, layer));
}
const TILE = mvtTile();
const mime = f => /\.m?js$/.test(f) ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : f.endsWith('.html') ? 'text/html; charset=utf-8'
  : f.endsWith('.json') ? 'application/json' : f.endsWith('.webmanifest') ? 'application/manifest+json' : f.endsWith('.svg') ? 'image/svg+xml'
  : f.endsWith('.png') ? 'image/png' : 'application/octet-stream';

let swOverride = null;   // 5) avārijas izslēgšana: sw.js vietā tools/sw-kill.js
function serve(port) {
  const srv = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/sw.js' && swOverride) { res.writeHead(200, { 'content-type': 'text/javascript' }); return res.end(swOverride); }
    const f = path.join(path.resolve(ROOT), decodeURIComponent(u.pathname.endsWith('/') ? u.pathname + 'index.html' : u.pathname));
    if (!f.startsWith(path.resolve(ROOT)) || !fs.existsSync(f) || !fs.statSync(f).isFile()) { res.writeHead(404); return res.end('nf'); }
    res.writeHead(200, { 'content-type': mime(f), 'cache-control': 'max-age=600', date: new Date().toUTCString() });
    res.end(fs.readFileSync(f));
  });
  return new Promise(r => srv.listen(port, '127.0.0.1', () => r(srv)));
}

(async () => {
  const res = {}, logs = [];
  let srv = await serve(0);
  const port = srv.address().port, base = `http://127.0.0.1:${port}/`;
  const browser = await guardedLaunch(chromium, { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = await browser.newContext({ timezoneId: 'Europe/Riga', viewport: { width: 420, height: 860 } });
  const authSrc = fs.readFileSync(path.join(__dirname, '..', 'auth.js'), 'utf8');
  const consentV = { terms: (authSrc.match(/CZ_TERMS_VERSION = '([^']+)'/) || [])[1], privacy: (authSrc.match(/CZ_PRIVACY_VERSION = '([^']+)'/) || [])[1] };
  await ctx.addInitScript(v => { try { localStorage.setItem('cz.consent', JSON.stringify({ terms: v.terms, privacy: v.privacy, at: 'x' })); localStorage.setItem('cz.lang', 'lv'); } catch (e) {} }, consentV);
  const ext = new Set();
  let noNet = false;
  await ctx.route(u => u.hostname !== '127.0.0.1', route => {
    const u = new URL(route.request().url());
    if (noNet) return route.abort('internetdisconnected');                 // Nr. 32: bez tīkla — tikai no kešatmiņas
    if (u.hostname === 'tiles.openfreemap.org' && u.pathname.startsWith('/styles/'))
      return route.fulfill({ status: 200, body: JSON.stringify(STYLE), headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*', date: new Date().toUTCString(), 'cache-control': 'no-store' } });   // Nr. 32: bez tīkla — tikai sw.js kešs, ne pārlūka HTTP kešs
    if (u.hostname === 'tiles.openfreemap.org' && u.pathname.startsWith('/planet/test/'))
      return route.fulfill({ status: 200, body: TILE, headers: { 'content-type': 'application/x-protobuf', 'access-control-allow-origin': '*', date: new Date().toUTCString(), 'cache-control': 'no-store' } });
    ext.add(u.hostname);
    return route.fulfill({ status: 503, body: '', headers: { 'access-control-allow-origin': '*' } });
  });
  const page = await ctx.newPage();
  page.on('pageerror', e => logs.push('PAGEERROR: ' + String(e && e.stack || e).slice(0, 400)));
  page.on('console', m => { if (m.type() === 'error') logs.push('error: ' + m.text().slice(0, 200)); });

  const T0 = Date.now();
  const step = m => process.stderr.write('[' + m + ' ' + ((Date.now() - T0) / 1000).toFixed(1) + 's] ');   // kur tests apstājās, ja apstājas
  // Diagnostika (nestabilitāte kopš 23.12): nepabeigtie pieprasījumi, lapas notikumi, service worker starti / beigas.
  // Ja pārlāde iestrēgst — viss uz <OUT>-diag.json un stderr. Pārbaudes un gaidīšanas laiki nav mainīti.
  const diag = { pending: new Map(), events: [], sw: [] };
  const ev = (k, x) => { diag.events.push([((Date.now() - T0) / 1000).toFixed(2), k, x]); if (diag.events.length > 400) diag.events.shift(); };
  ctx.on('request', r => diag.pending.set(r, { t: ((Date.now() - T0) / 1000).toFixed(2), m: r.method(), u: r.url().slice(0, 140), type: r.resourceType(), nav: r.isNavigationRequest() }));
  ctx.on('requestfinished', r => diag.pending.delete(r));
  ctx.on('requestfailed', r => { const f = r.failure(); if (r.isNavigationRequest() || /sw(-kill)?\.js/.test(r.url())) ev('requestfailed', r.url().slice(0, 100) + ' ' + (f && f.errorText)); diag.pending.delete(r); });
  page.on('framenavigated', f => { if (f === page.mainFrame()) ev('navigated', f.url()); });
  page.on('domcontentloaded', () => ev('domcontentloaded'));
  page.on('load', () => ev('load'));
  // Service worker starts / beidzas (Playwright notikumi; CDP sesija lapai traucē ctx.setOffline — paziņojums „Nav interneta” nerādās)
  ctx.on('serviceworker', w => { const u = w.url().replace(base, '/'); diag.sw.push([((Date.now() - T0) / 1000).toFixed(2), 'start', u]); w.on('close', () => diag.sw.push([((Date.now() - T0) / 1000).toFixed(2), 'close', u])); });
  const dumpDiag = async why => {
    const pageState = await Promise.race([
      page.evaluate(async () => ({ readyState: document.readyState, url: location.href, controller: !!navigator.serviceWorker.controller,
        regs: (await navigator.serviceWorker.getRegistrations()).map(r => ({ a: r.active && r.active.state, w: r.waiting && r.waiting.state, i: r.installing && r.installing.state })),
        caches: await caches.keys() })).catch(e => 'ERR ' + String(e).slice(0, 120)),
      new Promise(r => setTimeout(() => r('lapa neatbild 5 s'), 5000))]);
    const out = { why, at: ((Date.now() - T0) / 1000).toFixed(1), pageState, pending: [...diag.pending.values()], events: diag.events.slice(-80), sw: diag.sw.slice(-60) };
    try { fs.writeFileSync(OUT + '-diag.json', JSON.stringify(out, null, 1)); } catch (e) { /* */ }
    console.error('\nDIAGNOSTIKA (' + why + '):\n' + JSON.stringify(out, null, 1).slice(0, 12000));
  };
  // 1) Ar tīklu
  await page.goto(base);
  step('goto');
  res.registered = await page.evaluate(async () => { const r = await navigator.serviceWorker.ready; return !!(r && r.active); });
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 15000 }).catch(() => {});
  step('ready');
  res.controlled = await page.evaluate(() => !!navigator.serviceWorker.controller);
  await page.waitForFunction(() => (typeof map !== 'undefined' && map && map.style && map.style._loaded && !!map.getStyle().sources.t), null, { timeout: 30000 }).catch(() => {});
  step('style');
  res.styleOnline = await page.evaluate(() => !!(typeof map !== 'undefined' && map && map.style && map.style._loaded && !!map.getStyle().sources.t));
  // Otrā atvēršana ar tīklu (pirmajā lapa vēl nav kontrolēta — stils un flīzes iet garām sw.js)
  await page.reload({ waitUntil: 'load' });
  await page.waitForFunction(() => (typeof map !== 'undefined' && map && map.style && map.style._loaded && !!map.getStyle().sources.t), null, { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(2500);
  // Nr. 32: otras tēmas stilu lietotne ielādē fonā ~15 s pēc kartes (basemapWarm) — gaida līdz 30 s
  for (let i = 0; i < 30; i++) {
    if (await page.evaluate(async () => (await (await caches.open('cz-tiles-v1')).keys()).filter(k => /\/styles\//.test(k.url)).length >= 2)) break;
    await page.waitForTimeout(1000);
  }
  res.caches = await page.evaluate(async () => {
    const out = {};
    for (const n of await caches.keys()) out[n] = (await (await caches.open(n)).keys()).map(r => r.url);
    return out;
  });
  const all = Object.values(res.caches).flat();
  res.shellCount = (res.caches['cz-shell-v1'] || []).length;
  res.forbidden = all.filter(u => /supabase|admin\.|mapillary\.com|\/sw\.js|challenges\.cloudflare/.test(u));
  res.hasIndex = all.includes(base + 'index.html');
  res.hasAppGl = all.some(u => /\/app-gl\.js\?v=[0-9a-z]+$/.test(u));
  res.hasStyle = all.some(u => u.startsWith('https://tiles.openfreemap.org/styles/'));
  res.version = await page.evaluate(() => new Promise(r => { const c = new MessageChannel(); c.port1.onmessage = e => r(e.data); navigator.serviceWorker.controller.postMessage('cz-sw-version', [c.port2]); setTimeout(() => r(null), 3000); }));

  step('cached');
  // 2) Bez tīkla: serveris izslēgts, pārlūks offline
  res.tilesCached = (res.caches['cz-tiles-v1'] || []).filter(u => u.includes('/planet/test/')).length;
  res.bothStyles = ['dark', 'positron'].every(s => (res.caches['cz-tiles-v1'] || []).includes('https://tiles.openfreemap.org/styles/' + s));
  await new Promise(r => srv.close(r));
  noNet = true;
  await ctx.setOffline(true);
  logs.length = 0;
  await page.reload({ waitUntil: 'load' }).catch(e => logs.push('RELOAD: ' + e.message));
  step('reloaded');
  res.offlineTitle = await page.title().catch(() => '');
  res.offlineScripts = await page.evaluate(() => ['czPwaInit', 'czNetHost', 'czAuthGet'].map(f => typeof window[f] === 'function' || typeof eval(f) === 'function')).catch(e => 'ERR ' + e.message);
  await page.waitForFunction(() => (typeof map !== 'undefined' && map && map.style && map.style._loaded && !!map.getStyle().sources.t), null, { timeout: 20000 }).catch(() => {});
  res.styleOffline = await page.evaluate(() => !!(typeof map !== 'undefined' && map && map.style && map.style._loaded && !!map.getStyle().sources.t)).catch(() => false);
  await page.waitForTimeout(1500);
  res.offlineLazy = await page.evaluate(() => typeof CZ_LAZY !== 'undefined' ? CZ_LAZY.done.size + '/' + CZ_LAZY.queue.length : 'nav').catch(() => 'ERR');   // B15
  res.bannerOffline = await page.evaluate(() => { const b = document.getElementById('offlineBanner'); return b && !b.hidden ? b.textContent : null; });
  res.bannerBox = await page.evaluate(() => { const b = document.getElementById('offlineBanner'), t = document.getElementById('topbar');
    return b && t ? { top: Math.round(b.getBoundingClientRect().top), topbarBottom: Math.round(t.getBoundingClientRect().bottom) } : null; });
  await page.screenshot({ path: OUT + '.png' });
  res.offlineErrors = logs.filter(l => l.startsWith('PAGEERROR') || l.startsWith('RELOAD'));
  // 6) Nr. 32: uzzīmēts no saglabātajām flīzēm; otrs tēmas stils; flīžu nav → godīgs paziņojums
  const drawn = () => page.waitForFunction(() => typeof map !== 'undefined' && map && map.getLayer('fill') && map.queryRenderedFeatures({ layers: ['fill'] }).length > 0, null, { timeout: 15000 }).then(() => true, () => false);
  res.drawnOffline = await drawn();
  const cacheDel = re => page.evaluate(async src => { const c = await caches.open('cz-tiles-v1'); const r = new RegExp(src); let n = 0;
    for (const k of await c.keys()) if (r.test(k.url)) { await c.delete(k); n++; } return n; }, re);
  res.curTheme = await page.evaluate(() => state.basemap);
  res.delStyle = await cacheDel('/styles/' + (res.curTheme === 'dark' ? 'dark' : 'positron') + '$');
  await page.reload({ waitUntil: 'load' }).catch(e => logs.push('RELOAD: ' + e.message));
  res.altVector = (await drawn()) && await page.evaluate(() => state.vector === true);
  res.delTiles = await cacheDel('/planet/test/');
  await page.reload({ waitUntil: 'load' }).catch(e => logs.push('RELOAD: ' + e.message));
  res.bannerNoMap = await page.waitForFunction(() => { const b = document.getElementById('offlineBanner'); return b && !b.hidden && /nav saglabāta/.test(b.textContent) ? b.textContent : false; }, null, { timeout: 20000 })
    .then(h => h.jsonValue(), () => page.evaluate(() => { const b = document.getElementById('offlineBanner'); return 'NAV: ' + (b && b.textContent); }));
  await page.screenshot({ path: OUT + '-nomap.png' });
  // Lapa, kas nav saglabāta (admin.html) — sw.js to neaiztiek, pārlūks rāda savu kļūdu
  const p2 = await ctx.newPage();
  res.adminOffline = await p2.goto(base + 'admin.html').then(r => 'served ' + (r && r.status()), e => 'neatvērās (pareizi)');
  await p2.close();

  step('offline-ok');
  // 3) Tīkls atpakaļ
  srv = await serve(port);
  noNet = false;
  await ctx.setOffline(false);
  await page.waitForTimeout(800);
  res.bannerOnline = await page.evaluate(() => { const b = document.getElementById('offlineBanner'); return b && !b.hidden ? b.textContent : null; });
  await page.waitForTimeout(3500);
  res.bannerHidden = await page.evaluate(() => { const b = document.getElementById('offlineBanner'); return !b || b.hidden; });

  step('online');
  // 5) Avārijas izslēgšana (README): sw.js → tools/sw-kill.js — sw.js noņemts, tā keši dzēsti, citi paliek
  swOverride = fs.readFileSync(path.join(__dirname, '..', 'tools', 'sw-kill.js'));
  await page.evaluate(async () => { const r = await navigator.serviceWorker.getRegistration(); if (r) await r.update(); }).catch(() => {});
  await page.waitForTimeout(4000);
  const navs = []; page.on('framenavigated', f => { if (f === page.mainFrame()) navs.push(f.url()); });
  step('kill-reload');
  await page.reload().catch(async e => { await dumpDiag('avārijas izslēgšana — pārlāde: ' + String(e.message).split('\n')[0]); throw e; });   // nākamā atvēršana — pwa.js reģistrē atkal; nedrīkst pārlādēt cilpā
  await page.waitForTimeout(5000);
  res.killNavs = navs.length;
  res.kill = await page.evaluate(async () => ({ regs: (await navigator.serviceWorker.getRegistrations()).length, caches: await caches.keys() })).catch(e => 'ERR ' + e.message);
  step('kill');
  // 4) Android lietotne (Capacitor): sw.js netiek reģistrēts, vecais tiek noņemts
  const ctx3 = await browser.newContext({ timezoneId: 'Europe/Riga' });
  await ctx3.addInitScript(() => { window.Capacitor = { isNativePlatform: () => true, Plugins: {} }; });
  await ctx3.route(u => u.hostname !== '127.0.0.1', r => r.fulfill({ status: 503, body: '' }));
  const p3 = await ctx3.newPage();
  await p3.goto(base);
  await p3.waitForTimeout(2500);
  res.nativeRegs = await p3.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length);
  await ctx3.close();

  await browser.close();
  srv.close();
  res.external = [...ext];
  fs.writeFileSync(OUT + '.json', JSON.stringify({ res, logs }, null, 1));
  const fails = [];
  const need = (c, m) => { if (!c) fails.push(m); };
  need(res.registered && res.controlled, 'sw.js reģistrēts un kontrolē lapu');
  need(res.version && /^\d+$/.test(res.version), 'sw.js versija');
  need(res.shellCount >= 30 && res.hasIndex && res.hasAppGl, 'lietotnes faili kešā (' + res.shellCount + ')');
  need(res.styleOnline && res.hasStyle, 'kartes stils kešā');
  need(!res.forbidden.length, 'kešā nav Supabase/admin/Mapillary: ' + res.forbidden.join(', '));
  need(res.offlineTitle === 'Ceļa Zīmes', 'bez tīkla lapa atveras (' + res.offlineTitle + ')');
  need(Array.isArray(res.offlineScripts) && res.offlineScripts.every(Boolean), 'bez tīkla skripti strādā');
  need(res.styleOffline, 'bez tīkla karte ielādē saglabāto stilu');
  need(/^(\d+)\/\1$/.test(res.offlineLazy) && parseInt(res.offlineLazy) >= 9, 'bez tīkla vēlā ielāde (B15) no kešatmiņas: ' + res.offlineLazy);
  need(res.bannerOffline && /Nav interneta/.test(res.bannerOffline), '„Nav interneta” redzams');
  need(res.bannerBox && res.bannerBox.top >= res.bannerBox.topbarBottom, 'paziņojums zem augšējās joslas');
  need(!res.offlineErrors.length, 'bez lapas kļūdām: ' + res.offlineErrors.join(' | '));
  need(/neatvērās|served 5/.test(res.adminOffline), 'admin.html netiek rādīts no kešatmiņas (' + res.adminOffline + ')');
  need(res.bannerOnline && /atkal ir/.test(res.bannerOnline) && res.bannerHidden, '„Internets atkal ir” un paslēpjas');
  need(res.kill && res.kill.regs === 0 && !res.kill.caches.some(n => /^cz-(shell|data|tiles)-/.test(n)) && res.kill.caches.includes('cz-api-v1'),
    'avārijas izslēgšana (tools/sw-kill.js): ' + JSON.stringify(res.kill));
  need(res.killNavs === 1, 'pēc izslēgšanas lapa nepārlādējas cilpā (' + res.killNavs + ')');
  need(res.nativeRegs === 0, 'Android lietotnē sw.js nav reģistrēts');
  need(res.tilesCached > 0 && res.drawnOffline, 'Nr. 32: bez tīkla flīzes no kešatmiņas, karte uzzīmēta (' + res.tilesCached + ' flīzes)');
  need(res.bothStyles, 'Nr. 32: abi tēmas stili (tumšs un gaišs) saglabāti — tēma mainās pēc saules');
  need(res.delStyle === 1 && res.altVector, 'Nr. 32: izvēlētās tēmas stila nav → otrs saglabātais vektoru stils, nevis tukša rezerves karte');
  need(res.delTiles > 0 && /nav saglabāta/.test(res.bannerNoMap || ''), 'Nr. 32: flīžu nav → „karte šai vietai nav saglabāta” (' + res.bannerNoMap + ')');
  console.log(JSON.stringify(res, (k, v) => k === 'caches' ? Object.fromEntries(Object.entries(v).map(([n, l]) => [n, l.length])) : v, 1));
  if (fails.length) { console.log('NEIZDEVĀS:\n  ' + fails.join('\n  ')); process.exit(1); }
  console.log('Bezsaistes tests: viss kārtībā');
})().catch(e => { console.error(e); process.exit(1); });
