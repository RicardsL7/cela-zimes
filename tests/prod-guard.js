'use strict';
// 17.12.2026: neviens tests nedrīkst sūtīt pieprasījumus uz produkcijas datubāzi (pkqusuoicxmwcgwsrdqy.supabase.co).
// guardedLaunch(chromium, opts[, opt]) aizstāj chromium.launch(opts):
//  - pārlūkā produkcijas adrese neatrisinās (--host-resolver-rules; esošos noteikumus papildina);
//  - katram kontekstam (browser.newContext) — viltotas atbildes uz produkcijas adresi (503, CORS priekšpārbaude — 204);
//    testa paša maršruti produkcijas pieprasījumu drīkst atbildēt / atcelt (piem., outage-smoke „neatbild”), bet
//    route.continue() / fallback() uz tīklu tiek aizstāts ar viltotu atbildi;
//  - pārbaude: ja kāds produkcijas pieprasījums beidzas, nebūdams atbildēts testā (konteksts bez sarga, service worker,
//    tīkls), vai pārlūka tīkla žurnālā (--log-net-log) ir īsts mēģinājums (piem., errlog.js keepalive, aizverot lapu —
//    to Playwright nepārtver), to pieraksta, un procesa beigās tests krīt (exit code 1).
// opt.route: 'cdp' — viltotās atbildes caur CDP Fetch (Playwright maršrutēšana izslēdz pārlūka HTTP kešatmiņu, ko mēra
// first-open.js). PROD_GUARD_OFF=1 — bez viltotām atbildēm (lai pārbaudītu, ka pārbaude mēģinājumu noķer).
const fs = require('fs'), os = require('os'), path = require('path');
const PROD_HOST = 'pkqusuoicxmwcgwsrdqy.supabase.co';
const netlogs = [];
const MARK = 'x-cz-test-fake';
const state = { faked: 0, escaped: [] };
const handled = new WeakSet();
const isProd = url => { try { return new URL(url).hostname === PROD_HOST; } catch (e) { return false; } };
const FAKE_BODY = JSON.stringify({ message: 'tests: produkcijas datubāze bloķēta' });
const fakeHeaders = opts => ({ 'access-control-allow-origin': '*', 'access-control-allow-headers': '*',
  'access-control-allow-methods': 'GET, POST, PATCH, DELETE, OPTIONS', 'content-type': 'application/json', [MARK]: '1' });

function fakeProd(route) {
  const req = route.request(); state.faked++; handled.add(req);
  const opts = req.method() === 'OPTIONS';
  return route.fulfill({ status: opts ? 204 : 503, body: opts ? '' : FAKE_BODY, headers: fakeHeaders(opts) });
}
// Testa maršruta apstrādātājam: produkcijas pieprasījumu drīkst atbildēt vai atcelt, bet ne palaist tīklā
function wrapRoute(route) {
  const req = route.request();
  if (!isProd(req.url())) return route;
  return new Proxy(route, { get(t, k) {
    if (k === 'fulfill' || k === 'abort') return (...a) => { handled.add(req); return t[k](...a); };
    if (k === 'continue' || k === 'fallback') return () => fakeProd(t);
    const v = t[k]; return typeof v === 'function' ? v.bind(t) : v;
  } });
}

// Vai produkcijas pieprasījums, ko testa maršruts nav atbildējis, ir mēģinājums sasniegt produkciju → apraksts vai null.
// 23.12.2026 (bezsaistes testa nestabilitāte): net::ERR_ABORTED — pieprasījumu pārtrauca pārlūks (lapas pārlāde / aizvēršana),
// pirms tas sasniedza testa maršrutu vai tīklu; tas nav mēģinājums. Ja pārlūks tomēr būtu sācis īstu savienojumu, to
// pieraksta tīkla žurnāls (netlogEscapes — URL_REQUEST_START_JOB), un tests krīt kā līdz šim; produkcijas adrese pārlūkā
// turklāt neatrisinās (--host-resolver-rules).
function prodEscape(req, res) {
  if (res && res.headers()[MARK] === '1') return null;                 // viltota atbilde caur CDP
  const f = req.failure();
  if (!res && f && f.errorText === 'net::ERR_ABORTED') return null;
  const sw = (() => { try { return !!req.serviceWorker(); } catch (e) { return false; } })();
  return req.method() + ' ' + req.url().split('?')[0] + ' [' + (f ? f.errorText : res ? 'atbilde ' + res.status() : 'bez atbildes')
    + ', ' + req.resourceType() + (sw ? ', service worker' : '') + ']';
}

async function guardContext(ctx, opt = {}) {
  const check = async req => {
    if (!isProd(req.url()) || handled.has(req)) return;
    const e = prodEscape(req, await req.response().catch(() => null));
    if (e) state.escaped.push(e);
  };
  ctx.on('requestfinished', check);
  ctx.on('requestfailed', check);
  if (process.env.PROD_GUARD_OFF === '1') return ctx;
  if (opt.route === 'cdp') {
    const newPage = ctx.newPage.bind(ctx);
    ctx.newPage = async (...a) => {
      const page = await newPage(...a), cdp = await ctx.newCDPSession(page);
      cdp.on('Fetch.requestPaused', e => {
        state.faked++;
        const opts = e.request.method === 'OPTIONS';
        cdp.send('Fetch.fulfillRequest', { requestId: e.requestId, responseCode: opts ? 204 : 503,
          responseHeaders: Object.entries(fakeHeaders(opts)).map(([name, value]) => ({ name, value })),
          body: Buffer.from(opts ? '' : FAKE_BODY).toString('base64') }).catch(() => {});
      });
      await cdp.send('Fetch.enable', { patterns: [{ urlPattern: 'https://' + PROD_HOST + '/*' }] });
      return page;
    };
    return ctx;
  }
  const route = ctx.route.bind(ctx);
  ctx.route = (url, handler, o) => route(url, (r, req) => handler(wrapRoute(r), req), o);
  await route(u => u.hostname === PROD_HOST, fakeProd);              // kontekstiem bez sava maršruta
  return ctx;
}

async function guardedLaunch(chromium, opts = {}, opt = {}) {
  const rule = 'MAP ' + PROD_HOST + ' ~NOTFOUND', a0 = opts.args || [], i = a0.findIndex(x => x.startsWith('--host-resolver-rules='));
  const args = i < 0 ? a0.concat(['--host-resolver-rules=' + rule]) : a0.map((x, k) => k === i ? x + ', ' + rule : x);
  // Pārlūka tīkla žurnāls: arī pieprasījumi, ko Playwright neredz (keepalive, aizverot lapu — errlog.js; service worker)
  const netlog = path.join(os.tmpdir(), 'cz-prod-guard-' + process.pid + '-' + (netlogs.length + 1) + '.json');
  netlogs.push(netlog); args.push('--log-net-log=' + netlog);
  const browser = await chromium.launch(Object.assign({}, opts, { args }));
  // Pārlūka līmenī (visām lapām, arī pēc lapas aizvēršanas — keepalive) — viltota atbilde produkcijas adresei
  if (process.env.PROD_GUARD_OFF !== '1') {
    const bcdp = await browser.newBrowserCDPSession();
    bcdp.on('Fetch.requestPaused', e => {
      state.faked++;
      const o = e.request.method === 'OPTIONS';
      bcdp.send('Fetch.fulfillRequest', { requestId: e.requestId, responseCode: o ? 204 : 503,
        responseHeaders: Object.entries(fakeHeaders(o)).map(([name, value]) => ({ name, value })),
        body: Buffer.from(o ? '' : FAKE_BODY).toString('base64') }).catch(() => {});
    });
    await bcdp.send('Fetch.enable', { patterns: [{ urlPattern: 'https://' + PROD_HOST + '/*' }] });
  }
  const newContext = browser.newContext.bind(browser);
  browser.newContext = async (...a) => guardContext(await newContext(...a), opt);
  return browser;
}

// Node testiem (run.js): īstais fetch, http(s).request uz produkcijas adresi — kļūda + pieraksts (testu aizstājēji fetch neskarti)
function guardNode() {
  const f0 = global.fetch;
  if (typeof f0 === 'function' && !f0.__czProdGuard) {
    const g = (u, o) => {
      const url = typeof u === 'string' ? u : (u && (u.url || u.href)) || String(u);
      if (isProd(url)) { state.escaped.push('fetch ' + url.split('?')[0]); return Promise.reject(new Error('tests: produkcijas datubāze bloķēta')); }
      return f0(u, o);
    };
    g.__czProdGuard = true; global.fetch = g;
  }
  for (const m of ['http', 'https']) {
    const mod = require(m);
    for (const k of ['request', 'get']) {
      const o = mod[k]; if (o.__czProdGuard) continue;
      const w = function (a, ...r) {
        const host = typeof a === 'string' ? (() => { try { return new URL(a).hostname; } catch (e) { return ''; } })() : a instanceof URL ? a.hostname : a && (a.hostname || a.host);
        if (String(host || '').split(':')[0] === PROD_HOST) { state.escaped.push(m + '.' + k + ' ' + PROD_HOST); throw new Error('tests: produkcijas datubāze bloķēta'); }
        return o.call(this, a, ...r);
      };
      w.__czProdGuard = true; mod[k] = w;
    }
  }
}

// Tīkla žurnālā īsts mēģinājums = URL_REQUEST_START_JOB ar produkcijas adresi (pārtverts pieprasījums tur nenonāk)
function netlogEscapes(file) {
  let txt; try { txt = fs.readFileSync(file, 'utf8'); } catch (e) { return []; }
  const lines = txt.split('\n'), out = [];
  let id = null;
  try { id = JSON.parse(lines[0].replace(/"events": \[$/, '').replace(/,$/, '') + '}').constants.logEventTypes.URL_REQUEST_START_JOB; } catch (e) { /* galva nolasāma zemāk */ }
  if (id == null) { const m = /"URL_REQUEST_START_JOB":(\d+)/.exec(txt); id = m ? +m[1] : null; }
  for (const l of lines) {
    if (!l.includes(PROD_HOST) || !l.startsWith('{')) continue;
    try { const e = JSON.parse(l.replace(/,$/, '')); if (e.type === id && e.params && isProd(e.params.url)) out.push((e.params.method || 'GET') + ' ' + e.params.url.split('?')[0] + ' (tīkla žurnāls)'); } catch (e) { /* nepabeigta rinda */ }
  }
  return out;
}

process.on('exit', code => {
  for (const f of netlogs) { state.escaped.push(...netlogEscapes(f)); try { fs.unlinkSync(f); } catch (e) { /* nav */ } }
  if (process.env.PROD_GUARD_REPORT) console.log('prod-guard: viltotas atbildes ' + state.faked + ', mēģinājumi sasniegt produkciju ' + state.escaped.length);
  if (state.escaped.length) {
    console.log('\nTESTS MĒĢINĀJA SASNIEGT PRODUKCIJAS DATUBĀZI (' + PROD_HOST + '):\n  ' + [...new Set(state.escaped)].slice(0, 20).join('\n  '));
    if (!code) process.exitCode = 1;
  }
});

module.exports = { prodEscape, netlogEscapes, PROD_HOST, guardedLaunch, guardContext, guardNode, prodGuardState: state, isProd };
