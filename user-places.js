// Ceļa Zīmes — meklēšanas 3. slānis (24.12.2026): lietotāji paši pievieno trūkstošu vietu (supabase/places-1-user.sql, Nr. 68).
//   • Meklēšanas saraksta beigās — „Pievienot vietu” (search.js searchExtras). Pieskāriens → piekrišana (pirmo reizi) →
//     krustiņš kartes centrā („Novieto punktu vietā”) → forma: nosaukums, veids, adrese (neobligāti) → serveris.
//   • Pievienot drīkst tikai konts ar apstiprinātu e-pastu, ne jaunāks par 7 dienām (serveris pārbauda; šeit — paziņojums).
//   • Jauna vieta redzama autoram uzreiz; citiem — kad īpašnieks apstiprina vai 2 citi lietotāji apstiprina uz vietas.
//   • Uz vietas: kad mašīna stāv (≤ 3 km/h, GPS ≤ 50 m, ≥ 10 s) ≤ 100 m no kopienas vietas — kartīte „Vai šī vieta ir šeit?”
//     Ir / Nav šeit / Vietas vairs nav. Redzamās — no user_places_near; gaidošās citu vietas — no user_places_to_confirm (tikai
//     pēc piekrišanas; šūnas centrs 0,01°). Ne biežāk kā reizi 2 min, ≤ 20 diennaktī. Serveris pārbauda ≤ 200 m, ātrumu un GPS;
//     atrašanās vietu neglabā.
//   • Meklēšanā: places-local.js placesLocalNames pievieno šīs vietas (czUserPlacesRows) — apgabala centrs serverim noapaļots
//     līdz 0,1° (~10 km), ne precīza vieta; bez konta pieteikšanās, kamēr nav dota piekrišana (review L1).
// Klasisks skripts pēc app-gl.js daļām; state, map, reportsApi, czToast, ridesOpenAccount — tikai funkcijās.
const UP_FEATURE = 'user_places', UP_CONSENT_V = '1', UP_CACHE_MS = 10 * 60000, UP_NEAR_M = 100, UP_REASK_MS = 30 * 864e5;
const UP_STOP_MS = 10000, UP_GAP_MS = 120000, UP_DAY_MAX = 20;
const UP_USE = { title: 'Vietu pievienošana un apstiprināšana', action: 'Piekrītu un turpināt',
  text: 'Vieta, ko pievieno (nosaukums, veids, punkts kartē, adrese), tiek saglabāta serverī kopā ar tavu kontu, lai ierobežotu surogātu; citi lietotāji redz vietu, bet ne to, kas to pievienoja. Apstiprinot vietu uz vietas, serveris pārbauda, ka esi tuvumā, bet tavu atrašanās vietu nesaglabā; atbilde glabājas, kamēr vieta pastāv (ne ilgāk par tavu kontu).' };
const UP_KINDS = [['food', 'Ēdiens'], ['coffee', 'Kafija'], ['grocery', 'Pārtikas veikali'], ['shopping', 'Iepirkšanās'], ['fuel', 'Degviela'],
  ['ev', 'Elektroauto uzlāde'], ['parking', 'Stāvvieta'], ['carwash', 'Auto mazgātavas'], ['pharmacy', 'Aptiekas'], ['medical', 'Medicīniskā palīdzība'],
  ['hotel', 'Viesnīcas'], ['park', 'Parki'], ['other', 'Cits']];
const UP_ERR = {
  need_account: 'Pievienot un apstiprināt vietas var tikai ar kontu, kuram apstiprināts e-pasts.',
  account_too_new: 'Pievienot un apstiprināt vietas var, kad kontam ir vismaz 7 dienas.',
  bad_name: 'Nosaukumā nedrīkst būt saites, e-pasti, tālruņa numuri vai rupjības (2–80 zīmes).',
  bad_addr: 'Adresē nedrīkst būt saites vai e-pasti.', bad_kind: 'Izvēlies vietas veidu.', bad_point: 'Punkts kartē nav derīgs.',
  limit: 'Šodienas vai mēneša limits ir sasniegts — pamēģini vēlāk.', blocked: 'Vairākas tavas vietas ir noraidītas — jaunas pievienot nevar.',
  not_nearby: 'Apstiprināt var tikai uz vietas (≤ 200 m).', own_place: 'Savu vietu apstiprināt nevar.', not_found: 'Vieta vairs nav atrodama.',
  not_stopped: 'Atbildēt var tikai stāvot.', poor_gps: 'GPS signāls pārāk vājš — pamēģini vēlāk.', gps_suspect: 'GPS signāls pārāk vājš — pamēģini vēlāk.',
};
const upState = { cache: new Map(), conf: new Map(), asked: null, box: null, cur: null, since: 0, shownAt: 0, off: false, picking: null };
const upC = () => /** @type {any} */ (globalThis);

// ---------- Meklēšanai ----------
// Apgabala šūna (0,1°) → vietas no servera (redzamās + paša gaidošās), atmiņā 10 min
function upCellKey(c) { return (Math.round(c.lat * 10) / 10).toFixed(1) + ',' + (Math.round(c.lng * 10) / 10).toFixed(1); }
async function czUserPlacesList(c) {
  if (!c || upState.off || typeof reportsApi === 'undefined' || !reportsApi || !reportsApi._rpc) return [];
  const key = upCellKey(c), hit = upState.cache.get(key);
  if (hit && Date.now() - hit.at < UP_CACHE_MS) return hit.p;
  const [la, lo] = key.split(',').map(Number);
  // Bez piekrišanas — bez konta pieteikšanās (serveris neredz, kurš konts skatās šo apgabalu); savas vietas ir tikai pēc piekrišanas
  const p = reportsApi._rpc('user_places_near', { p_lat: la, p_lng: lo }, { anon: upFeature() !== true }).then(r => Array.isArray(r) ? r : [])
    .catch(e => { if (e && e.status === 404) upState.off = true; upCacheSet(upState.cache, key, { at: Date.now() - UP_CACHE_MS + 60000, p: Promise.resolve([]) }); return []; });
  upCacheSet(upState.cache, key, { at: Date.now(), p });
  return p;
}
function upCacheSet(m, key, v) {   // ne vairāk kā 40 šūnu atmiņā
  m.delete(key); m.set(key, v);
  while (m.size > 40) m.delete(m.keys().next().value);
}
// Gaidošās citu vietas apstiprināšanai (tikai ar piekrišanu un kontu, kas drīkst balsot): šūna 0,01° (~1 km), atmiņā 10 min
function upConfCellKey(c) { return (Math.round(c.lat * 100) / 100).toFixed(2) + ',' + (Math.round(c.lng * 100) / 100).toFixed(2); }
async function upConfirmList(c) {
  if (!c || upState.off || upFeature() !== true || typeof reportsApi === 'undefined' || !reportsApi || !reportsApi._rpc) return [];
  const key = upConfCellKey(c), hit = upState.conf.get(key);
  if (hit && Date.now() - hit.at < UP_CACHE_MS) return hit.p;
  const [la, lo] = key.split(',').map(Number);
  const p = reportsApi._rpc('user_places_to_confirm', { p_lat: la, p_lng: lo }).then(r => Array.isArray(r) ? r : [])
    .catch(() => { upCacheSet(upState.conf, key, { at: Date.now() - UP_CACHE_MS + 60000, p: Promise.resolve([]) }); return []; });   // kļūda — atkārto pēc 1 min, ne ik 2 s
  upCacheSet(upState.conf, key, { at: Date.now(), p });
  return p;
}
// Rindas meklēšanai (tāda pati forma kā nakts datiem): [nosaukums, veids, lat, lon, 'U'+id, adrese / „gaida apstiprinājumu”]
async function czUserPlacesRows(c) {
  return (await czUserPlacesList(c)).map(r => [r.name, r.kind, r.lat, r.lng, 'U' + r.id,
    r.mine && r.status === 'pending' ? 'Tava vieta · gaida apstiprinājumu' : (r.addr || 'Kopienas pievienota vieta')]);
}
function upForget() { upState.cache.clear(); upState.conf.clear(); }

// ---------- Rinda meklēšanas sarakstā ----------
const UP_PLUS = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><circle cx="12" cy="12" r="10" fill="currentColor"/><path d="M12 7v10M7 12h10" stroke="#fff" stroke-width="2.4" stroke-linecap="round"/></svg>';
function czUserPlaceRow(btn, it) {
  btn.className = 'r-add';
  btn.innerHTML = `<span class="r-ico">${UP_PLUS}</span><strong></strong><span class="r-sub"></span>`;
  btn.querySelector('strong').textContent = it.only ? 'Nekas netika atrasts' : 'Pievienot vietu';
  btn.querySelector('.r-sub').textContent = it.only ? 'Pievienot vietu kartei' : 'Nav, ko meklē? Pievieno to kartei';
  btn.addEventListener('click', () => czUserPlaceStart(it.addPlace));
}

// ---------- Pievienošana ----------
function upFeature() {
  const C = upC();
  if (typeof C.czFeatureUse !== 'function' || typeof C.czFeatureConsent !== 'function') return 'none';
  return C.czFeatureConsent(UP_FEATURE);
}
function czUserPlaceStart(name) {
  const C = upC();
  const go = () => upPick(name);
  if (upFeature() === 'none') return;
  // Konts bez apstiprināta e-pasta — uzreiz pasaka (nevis pēc krustiņa un formas; review L7)
  if (!upAccountOk()) { czToast(UP_ERR.need_account, true); if (typeof ridesOpenAccount === 'function') ridesOpenAccount(); return; }
  if (typeof C.czFeatureNeedsConsent === 'function' && !C.czFeatureNeedsConsent(UP_FEATURE, UP_CONSENT_V)) return go();
  C.czFeatureUse({ id: UP_FEATURE, version: UP_CONSENT_V, title: UP_USE.title, text: UP_USE.text, action: UP_USE.action, run: go, cancel: () => {} });
}
// 1. solis: krustiņš kartes centrā — lietotājs pavelk karti, lai punkts ir vietā
function upPick(name) {
  const input = document.getElementById('searchInput');
  if (input) input.blur();
  const res = document.getElementById('results');
  if (res) res.hidden = true;
  upPickClose();
  const box = document.createElement('div'); box.id = 'upPick'; box.className = 'up-pick';
  box.innerHTML = '<div class="up-cross" aria-hidden="true"></div><div class="up-bar" role="dialog" aria-label="Novieto punktu"><b></b><span></span><div class="up-btns">'
    + '<button type="button" class="btn small" data-act="cancel">Atcelt</button><button type="button" class="btn small primary" data-act="next">Tālāk</button></div></div>';
  box.querySelector('b').textContent = 'Novieto punktu vietā';
  box.querySelector('span').textContent = 'Pavelc karti, lai krustiņš ir tieši uz vietas.';
  box.querySelector('[data-act="cancel"]').addEventListener('click', upPickClose);
  box.querySelector('[data-act="next"]').addEventListener('click', () => {
    const c = typeof map !== 'undefined' && map ? map.getCenter() : null;
    upPickClose();
    if (c) upForm(name, { lat: c.lat, lng: c.lng });
  });
  document.body.appendChild(box);
  upState.picking = box;
}
function upPickClose() { if (upState.picking) { upState.picking.remove(); upState.picking = null; } }
// 2. solis: forma
function upForm(name, pt) {
  upFormClose();
  const sh = document.createElement('section'); sh.id = 'upForm'; sh.className = 'sheet up-form'; sh.setAttribute('aria-labelledby', 'upFormTitle');
  sh.innerHTML = '<div class="sheet-head"><h2 id="upFormTitle"></h2><button type="button" class="icon-btn" data-act="close" aria-label="Aizvērt">×</button></div>'
    + '<label class="up-l"><span></span><input id="upName" type="text" maxlength="80" autocomplete="off" required></label>'
    + '<label class="up-l"><span></span><select id="upKind"></select></label>'
    + '<label class="up-l"><span></span><input id="upAddr" type="text" maxlength="120" autocomplete="off"></label>'
    + '<p class="up-note"></p><div class="up-btns"><button type="button" class="btn primary" data-act="send"></button></div>';
  sh.querySelector('h2').textContent = 'Pievienot vietu';
  const ls = sh.querySelectorAll('.up-l > span');
  ls[0].textContent = 'Nosaukums'; ls[1].textContent = 'Veids'; ls[2].textContent = 'Adrese (neobligāti)';
  sh.querySelector('.up-note').textContent = 'Vieta būs redzama tev uzreiz, citiem — kad to apstiprinās.';
  sh.querySelector('[data-act="send"]').textContent = 'Pievienot';
  const sel = sh.querySelector('#upKind');
  for (const [v, t] of UP_KINDS) { const o = document.createElement('option'); o.value = v; o.textContent = t; sel.appendChild(o); }
  sel.value = 'other';
  sh.querySelector('#upName').value = name || '';
  sh.querySelector('[data-act="close"]').addEventListener('click', upFormClose);
  sh.querySelector('[data-act="send"]').addEventListener('click', () => upSend(sh, pt));
  document.body.appendChild(sh);
  sh.querySelector('#upName').focus();
}
function upFormClose() { const f = document.getElementById('upForm'); if (f) f.remove(); }
async function upSend(sh, pt) {
  const btn = sh.querySelector('[data-act="send"]');
  const name = sh.querySelector('#upName').value.trim(), kind = sh.querySelector('#upKind').value, addr = sh.querySelector('#upAddr').value.trim();
  if (name.length < 2) { czToast(UP_ERR.bad_name, true); return; }
  if (typeof czPreviewProdDb === 'function' && czPreviewProdDb()) { upFormClose(); czToast('Paldies! (PREVIEW — serverim netiek sūtīts)'); return; }
  btn.disabled = true;
  try {
    const r = await reportsApi._rpc('user_place_add', { p_name: name, p_kind: kind, p_lat: pt.lat, p_lng: pt.lng, p_addr: addr }, { account: true });
    if (r && r.error) throw Object.assign(new Error(r.error), { code: r.error });
    upFormClose(); upForget();
    czToast(r && r.exists ? 'Šī vieta jau ir pievienota — paldies!' : 'Paldies! Vieta redzama tev; citiem — kad to apstiprinās.');
  } catch (e) {
    btn.disabled = false;
    const code = e && (e.code || e.message);
    czToast(UP_ERR[code] || 'Vietu neizdevās nosūtīt.', true);
    if (code === 'need_account' && typeof ridesOpenAccount === 'function') { upFormClose(); ridesOpenAccount(); }
  }
}

// ---------- Apstiprināšana uz vietas ----------
function upAskedGet() { try { return JSON.parse(localStorage.getItem('cz.userplace') || '{}') || {}; } catch { return {}; } }
function upAskedSet(k) {
  const o = upAskedGet(), now = Date.now(); o[k] = now;
  for (const [id, t] of Object.entries(o)) if (now - t > UP_REASK_MS) delete o[id];   // veci ieraksti — prom
  try { localStorage.setItem('cz.userplace', JSON.stringify(o)); } catch { /* */ }
}
function upAskedToday(o, now) { return Object.values(o).filter(t => now - t < 864e5).length; }
function upAccountOk() { return typeof garage !== 'undefined' && !!(garage.wallet && garage.wallet.can_spend); }
// Vai drīkst jautāt (tīra funkcija — testiem; tie paši nosacījumi kā zīmju pārbaudē, sign-check.js scCanAsk)
function upCanAsk(o) {
  if (!o.consent || o.off || !o.account || !o.me || o.nav || o.busy) return false;
  if (o.feature === false || o.feature === 'none') return false;
  if (o.me.speedKmh == null || isNaN(o.me.speedKmh) || o.me.speedKmh > 3) return false;
  if (o.me.accuracy == null || o.me.accuracy > 50) return false;
  if (!o.since || o.now - o.since < UP_STOP_MS) return false;
  if (o.now - o.shownAt < UP_GAP_MS) return false;
  return o.today < UP_DAY_MAX;
}
const upDist = (a, b, c, d) => Math.hypot((a - c) * 111320, (b - d) * 111320 * Math.cos(a * Math.PI / 180));
// Tuvākā svešā kopienas vieta ≤ 100 m, par kuru 30 dienās nav jautāts (tikai jau ielādētās — jauns pieprasījums netiek sūtīts)
function upPick1(me, list, asked, now) {
  let best = null, bd = Infinity;
  for (const r of list || []) {
    if (r.mine || (asked[r.id] && now - asked[r.id] < UP_REASK_MS)) continue;
    const d = upDist(me.lat, me.lng, r.lat, r.lng);
    if (d <= UP_NEAR_M && d < bd) { bd = d; best = r; }
  }
  return best;
}
const upStopped = me => !!me && me.speedKmh != null && !isNaN(me.speedKmh) && me.speedKmh <= 3;
async function upTick(now = Date.now()) {
  const me = typeof state !== 'undefined' ? state.me : null;
  if (!upStopped(me) || (state.nav && state.nav.active)) { upState.since = 0; if (upState.cur) upHide(); return; }
  if (!upState.since) upState.since = now;
  if (upState.cur) return;
  const asked = upAskedGet();
  // Jautā tikai kontam, kas drīkst atbildēt (apstiprināts e-pasts), ar lietotnes piekrišanu, ja funkcija nav atsaukta
  const ok = upCanAsk({ consent: typeof czConsentOk === 'function' && czConsentOk(), off: upState.off, account: upAccountOk(), me,
    feature: upFeature(), nav: false, since: upState.since, now, today: upAskedToday(asked, now),
    shownAt: Math.max(upState.shownAt, typeof CZ_STOP_ASK !== 'undefined' ? CZ_STOP_ASK.lastAt : 0),   // kopīga starpa ar ziņojumu jautājumiem
    busy: !!document.querySelector('.sheet:not([hidden])') || !!document.querySelector('.rep-prompt.show') });
  if (!ok) return;
  const [vis, pend] = await Promise.all([czUserPlacesList(me), upConfirmList(me)]);
  const r = upPick1(me, vis.concat(pend), asked, now);
  // Pēc gaidīšanas — vēlreiz: joprojām stāv, nav navigācijas un cita jautājuma
  const me2 = state.me;
  if (!r || upState.cur || !upStopped(me2) || (state.nav && state.nav.active) || document.querySelector('.rep-prompt.show')
      || document.querySelector('.sheet:not([hidden])') || upDist(me2.lat, me2.lng, r.lat, r.lng) > UP_NEAR_M) return;
  upShow(r);
}
function upHide() { if (upState.box) upState.box.classList.remove('show'); upState.cur = null; }
function upShow(r) {
  let box = upState.box;
  if (!box) {
    box = document.createElement('div'); box.id = 'upPrompt'; box.className = 'rep-prompt up-prompt';
    box.setAttribute('role', 'dialog'); box.setAttribute('aria-live', 'polite'); box.setAttribute('aria-label', 'Kopienas vieta');
    document.body.appendChild(box); upState.box = box;
  }
  box.textContent = '';
  const head = document.createElement('div'); head.className = 'rp-head';
  const q = document.createElement('div'); q.className = 'rp-q';
  const t = document.createElement('b'); t.textContent = r.name;
  const qq = document.createElement('span'); qq.textContent = 'Vai šī vieta ir šeit?';
  q.append(t, document.createElement('br'), qq);
  const x = document.createElement('button'); x.type = 'button'; x.className = 'rp-x'; x.textContent = '×'; x.setAttribute('aria-label', 'Ne tagad');
  x.addEventListener('click', () => { upAskedSet(r.id); upHide(); });
  head.append(q, x);
  const btns = document.createElement('div'); btns.className = 'rp-btns';
  for (const [text, cls, v] of [['Ir', 'yes', 'yes'], ['Nav šeit', 'no', 'no'], ['Vietas vairs nav', 'no none', 'gone']]) {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'rp-btn ' + cls; b.textContent = text;
    b.addEventListener('click', () => { upHide(); upVoteWithConsent(r, v); });
    btns.appendChild(b);
  }
  box.append(head, btns);
  box.classList.add('show');
  upState.cur = r; upState.shownAt = Date.now();
  if (typeof CZ_STOP_ASK !== 'undefined') CZ_STOP_ASK.lastAt = upState.shownAt;
}
// Pirmo reizi atbildot — „Piekrītu un turpināt” (kā zīmju pārbaudē); „Atcelt” — nekas netiek sūtīts
function upVoteWithConsent(r, v) {
  const C = upC();
  if (typeof C.czFeatureNeedsConsent === 'function' && !C.czFeatureNeedsConsent(UP_FEATURE, UP_CONSENT_V)) return upVote(r, v);
  C.czFeatureUse({ id: UP_FEATURE, version: UP_CONSENT_V, title: UP_USE.title, text: UP_USE.text, action: UP_USE.action,
    run: () => upVote(r, v), cancel: () => upAskedSet(r.id) });
}
async function upVote(r, v) {
  upAskedSet(r.id);
  const me = state.me || {};
  if (typeof czPreviewProdDb === 'function' && czPreviewProdDb()) { czToast('Paldies! (PREVIEW — serverim netiek sūtīts)'); return; }
  try {
    const res = await reportsApi._rpc('user_place_vote', { p_id: r.id, p_vote: v, p_lat: me.lat, p_lng: me.lng,
      p_speed_kmh: me.speedKmh == null ? null : +me.speedKmh, p_accuracy: me.accuracy == null ? null : +me.accuracy, p_mock: !!state.testMode }, { account: true });
    if (res && res.error) throw Object.assign(new Error(res.error), { code: res.error });
    upForget();
    czToast('Paldies!');
  } catch (e) {
    const code = e && (e.code || e.message);
    if (code === 'need_account' || code === 'account_too_new') upState.off = true;
    czToast(UP_ERR[code] || 'Atbildi neizdevās nosūtīt.', true);
  }
}

// Piekrišanas atsaukšana (lēmums 24.12) — kā konta dzēšanā: serverī neapstiprinātās vietas un atbildes dzēstas, apstiprinātās
// paliek bez saites uz kontu. Ja neizdodas (nav tīkla), atzīme paliek un tiek mēģināts vēlreiz nākamajā atvēršanā.
const UP_FORGET_KEY = 'cz.userplace.forget';
async function upForgetServer(retryOnly = false) {
  let pending = false;
  try { pending = localStorage.getItem(UP_FORGET_KEY) === '1'; } catch { /* */ }
  if (retryOnly && !pending) return;
  try { localStorage.setItem(UP_FORGET_KEY, '1'); localStorage.removeItem('cz.userplace'); } catch { /* */ }
  upForget(); upHide();
  if (typeof reportsApi === 'undefined' || !reportsApi || !reportsApi._rpc) return;
  if (typeof czPreviewProdDb === 'function' && czPreviewProdDb()) { try { localStorage.removeItem(UP_FORGET_KEY); } catch { /* */ } return; }
  try {
    const r = await reportsApi._rpc('user_places_forget', {});   // bez sesijas — nav ko dzēst (serveris atbild need_account)
    if (r && r.error && r.error !== 'need_account') throw new Error(r.error);
    try { localStorage.removeItem(UP_FORGET_KEY); } catch { /* */ }
  } catch (e) {
    if (e && (e.status === 401 || e.code === 'need_account')) { try { localStorage.removeItem(UP_FORGET_KEY); } catch { /* */ } }
  }
}
function userPlacesInit() {
  const C = upC();
  if (typeof C.czFeatureRegister === 'function' && typeof C.czFeatureConsentSave === 'function') {
    C.czFeatureRegister({ id: UP_FEATURE, gate: false, name: 'Pievienot un apstiprināt vietas',
      desc: 'Vari pievienot vietu, kuras kartē nav, un apstiprināt citu pievienotās vietas uz vietas; tikai kontam ar apstiprinātu e-pastu.',
      get: () => C.czFeatureConsent(UP_FEATURE) === true,
      set: on => { C.czFeatureConsentSave(UP_FEATURE, !!on, { version: UP_CONSENT_V, via: 'settings' }); if (!on) upForgetServer(); } });
  }
  upForgetServer(true);   // iepriekš neizdevusies atsaukšana (bez tīkla) — vēlreiz
  setInterval(() => { upTick().catch(() => {}); }, 2000);
}
if (typeof window !== 'undefined') window.addEventListener('load', () => setTimeout(() => { try { userPlacesInit(); } catch (e) { console.warn('user-places', e); } }, 1600));
if (typeof module !== 'undefined') module.exports = { upForgetServer, upCellKey, upConfCellKey, upPick1, upCanAsk, UP_KINDS, UP_ERR, UP_NEAR_M, UP_GAP_MS, UP_DAY_MAX };
