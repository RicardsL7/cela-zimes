// B14 avārijas izslēgšana (tools/sw-kill.js sw.js vietā) — atsevišķā procesā, svaigā pārlūkā, BEZ Playwright eksperimentālās
// service worker pieprasījumu pārtveršanas un bez tīkla emulācijas (ctx.setOffline). 23.12.2026: līdz šim tas bija
// offline-smoke.js 5. solis pēc bezsaistes posma; tur pārlāde izslēgšanas aktivācijas brīdī CI ~2 no 100 reizēm iestrēga
// (vecā sw.js navigācijas pieprasījums + worker apturēts tajā pašā ms). Šeit (tie paši laiki, tie paši keši) — 0 no 200
// (zars offline-repeat, ar un bez pārtveršanas); lokāli ar mākslīgi lēnu aktivāciju — lapa ielādējas. Pārbaudes tās pašas, kas agrāk offline-smoke.js 5. solī:
//   sw.js noņemts (0 reģistrāciju), tā keši (cz-shell/data/tiles) dzēsti, citi (cz-api-v1) paliek, lapa nepārlādējas cilpā.
// Lai izslēgšana dzēš tikpat daudz kā īstenībā (Nr. 32: flīzes + abi tēmas stili), cz-tiles-v1 kešā ieliek 60 ierakstus.
// Ārējie serveri: pārlūkā neatrisinās (lapas un service worker pieprasījumi) — tests nesasniedz internetu.
// Lietošana: node tests/sw-kill-smoke.js <repo mape> <izvades prefikss>  → <prefikss>.json
delete process.env.PW_EXPERIMENTAL_SERVICE_WORKER_NETWORK_EVENTS;
const { chromium } = require('playwright');
const { guardedLaunch } = require('./prod-guard.js');
const http = require('http'), fs = require('fs'), path = require('path');
const [ROOT, OUT] = process.argv.slice(2);
const mime = f => /\.m?js$/.test(f) ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : f.endsWith('.html') ? 'text/html; charset=utf-8'
  : f.endsWith('.json') ? 'application/json' : f.endsWith('.webmanifest') ? 'application/manifest+json' : f.endsWith('.svg') ? 'image/svg+xml'
  : f.endsWith('.png') ? 'image/png' : 'application/octet-stream';
let swOverride = null;
const srv = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/sw.js' && swOverride) { res.writeHead(200, { 'content-type': 'text/javascript' }); return res.end(swOverride); }
  const f = path.join(path.resolve(ROOT), decodeURIComponent(u.pathname.endsWith('/') ? u.pathname + 'index.html' : u.pathname));
  if (!f.startsWith(path.resolve(ROOT)) || !fs.existsSync(f) || !fs.statSync(f).isFile()) { res.writeHead(404); return res.end('nf'); }
  res.writeHead(200, { 'content-type': mime(f), 'cache-control': 'max-age=600', date: new Date().toUTCString() });
  res.end(fs.readFileSync(f));
});
srv.listen(0, '127.0.0.1', async () => {
  const res = {};
  const T0 = Date.now(), step = m => process.stderr.write('[' + m + ' ' + ((Date.now() - T0) / 1000).toFixed(1) + 's] ');
  try {
    const base = `http://127.0.0.1:${srv.address().port}/`;
    const browser = await guardedLaunch(chromium, { args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
    const ctx = await browser.newContext({ timezoneId: 'Europe/Riga' });
    const authSrc = fs.readFileSync(path.join(__dirname, '..', 'auth.js'), 'utf8');
    const consentV = { terms: (authSrc.match(/CZ_TERMS_VERSION = '([^']+)'/) || [])[1], privacy: (authSrc.match(/CZ_PRIVACY_VERSION = '([^']+)'/) || [])[1] };
    await ctx.addInitScript(v => { try { localStorage.setItem('cz.consent', JSON.stringify({ terms: v.terms, privacy: v.privacy, at: 'x' })); localStorage.setItem('cz.lang', 'lv'); } catch (e) {} }, consentV);
    await ctx.route(u => u.hostname !== '127.0.0.1', r => r.fulfill({ status: 503, body: '', headers: { 'access-control-allow-origin': '*' } }));
    const page = await ctx.newPage();
    await page.goto(base);
    step('goto');
    await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 15000 }).catch(() => {});
    await page.reload({ waitUntil: 'load' });
    await page.waitForTimeout(2500);
    res.before = await page.evaluate(async () => {
      const c = await caches.open('cz-tiles-v1');
      for (let i = 0; i < 60; i++) await c.put('https://tiles.openfreemap.org/planet/test/14/' + i + '/0.pbf', new Response(new Uint8Array(4096), { headers: { 'content-type': 'application/x-protobuf' } }));
      await (await caches.open('cz-api-v1')).put(location.origin + '/__cz-api-test', new Response('{}'));   // cache.js kešs — jāpaliek
      return { regs: (await navigator.serviceWorker.getRegistrations()).length, controlled: !!navigator.serviceWorker.controller, caches: await caches.keys() };
    });
    step('ready');
    swOverride = fs.readFileSync(path.join(__dirname, '..', 'tools', 'sw-kill.js'));
    await page.evaluate(async () => { const r = await navigator.serviceWorker.getRegistration(); if (r) await r.update(); }).catch(() => {});
    await page.waitForTimeout(4000);
    const navs = []; page.on('framenavigated', f => { if (f === page.mainFrame()) navs.push(f.url()); });
    step('kill-reload');
    const pending = new Map(); ctx.on('request', r => pending.set(r, r.method() + ' ' + r.url().slice(0, 120) + ' ' + r.resourceType()));
    ctx.on('requestfinished', r => pending.delete(r)); ctx.on('requestfailed', r => pending.delete(r));
    await page.reload().catch(e => { res.pending = [...pending.values()]; throw e; });   // nākamā atvēršana — pwa.js reģistrē atkal; nedrīkst pārlādēt cilpā
    await page.waitForTimeout(5000);
    res.killNavs = navs.length;
    res.kill = await page.evaluate(async () => ({ regs: (await navigator.serviceWorker.getRegistrations()).length, caches: await caches.keys() })).catch(e => 'ERR ' + e.message);
    step('kill');
    await browser.close();
  } catch (e) { res.error = String(e && e.message || e).split('\n')[0]; }
  srv.close();
  fs.writeFileSync(OUT + '.json', JSON.stringify(res, null, 1));
  const fails = [];
  const need = (c, m) => { if (!c) fails.push(m); };
  need(!res.error, 'bez kļūdām: ' + res.error);
  need(res.before && res.before.regs === 1 && res.before.controlled && res.before.caches.includes('cz-shell-v1'), 'pirms izslēgšanas sw.js reģistrēts un kešs ir: ' + JSON.stringify(res.before && res.before.caches));
  need(res.kill && res.kill.regs === 0 && !res.kill.caches.some(n => /^cz-(shell|data|tiles)-/.test(n)) && res.kill.caches.includes('cz-api-v1'),
    'avārijas izslēgšana (tools/sw-kill.js): ' + JSON.stringify(res.kill));
  need(res.killNavs === 1, 'pēc izslēgšanas lapa nepārlādējas cilpā (' + res.killNavs + ')');
  console.log(JSON.stringify(res));
  if (fails.length) { console.log('NEIZDEVĀS:\n  ' + fails.join('\n  ')); process.exit(1); }
  console.log('Avārijas izslēgšanas tests: viss kārtībā');
});
