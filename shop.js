// Ceļa Zīmes — Garāža: dienas veikals (itemshop, 1. posms, 04.12.2026). Serveris: supabase/shop-1-daily.sql (Nr. 49) —
// shop_get, shop_buy, streak_checkin. Visa monētu un pirkumu loģika ir serverī; šis fails tikai rāda un sūta pieprasījumus.
//
//   • Cilne „Veikals”: 1 izceltais + 5 skini dienā, vienādi visiem; maiņa lietotāja vietējā pusnaktī (servera laiks, next_at).
//   • Taimeris „Jauns piedāvājums pēc HH:MM:SS” — pēc servera pulksteņa (nobīde pret ierīci tiek ņemta vērā).
//   • Dienas sērija: lietotne pati izsauc streak_checkin, kad tiek atvērta (nekas nav jāspiež); +5 par dienu, ≤ +50.
//   • „Jauns” uz Garāžas pogas, kamēr šīs dienas piedāvājums nav redzēts (atzīme tikai šajā ierīcē).
//   • Braucot (≥ 10 km/h) visa Garāža ir slēgta; atkal pieejama, kad ātrums < 5 km/h vismaz 3 s.
//   • Pirkums: viens pieprasījums ar request_id; vāja interneta atkārtojumi — tas pats id (serveris otru pirkumu neveic).
//   • Bez interneta — pēdējais ielādētais piedāvājums ar uzrakstu, pirkt nevar. Serveris bez Nr. 49 (404) — Garāža kā līdz šim.

const SHOP_LOCK_KMH = 10, SHOP_UNLOCK_KMH = 5, SHOP_UNLOCK_MS = 3000;
const SHOP_SEEN_KEY = 'cz.shop.seen', SHOP_CACHE_KEY = 'cz.shop.cache', SHOP_TAB_KEY = 'cz.garage.tab';

const shop = {
  data: null,          // shop_get atbilde: { day, tz, now, next_at, featured, items, balance, can_spend, owned, streak }
  ok: null,            // true — serverī ir Nr. 49; false — nav (404); null — vēl nav zināms
  offline: false,      // rāda kešatmiņā saglabāto piedāvājumu
  offset: 0,           // servera laiks − ierīces laiks (ms)
  busy: false,
  loading: null,
  loadingOpen: false,  // pašreizējā ielāde — no atvērta veikala (ar vietu, ja ir konts)
  tab: (() => { try { return localStorage.getItem(SHOP_TAB_KEY) || 'shop'; } catch { return 'shop'; } })(),
  moving: false, slowSince: 0, tick: null, dayTimer: null,
};

function shopStore(k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* privātais režīms */ } }
function shopRead(k) { try { return localStorage.getItem(k); } catch { return null; } }
function shopApi() { return typeof reportsApi !== 'undefined' && reportsApi ? reportsApi : null; }
function shopTz() { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || null; } catch { return null; } }
// V10: serveris joslu nosaka pats pēc aptuvenas vietas (~1 km — joslai pietiek); tikai GPS (state.me), ne kartes centrs.
// Bez GPS: konts — saglabātā josla, bez konta — UTC diena.
// Audits 21.12 (Nr. 2): vietu sūta TIKAI, ja ir konts UN lietotājs pats atvēris veikalu (politika: „Veikala laika josla (ja ir
// konts). Atverot veikalu … Bez konta šī vieta netiek sūtīta”). Startā, pusnaktī, atgriežoties lietotnē — bez vietas
// (serveris lieto kontam saglabāto joslu, bez konta — UTC).
function shopLoc(open) {
  if (!open) return null;
  const a = typeof czAuthGet === 'function' ? czAuthGet() : null;
  if (!a || !a.hasSession || !a.hasSession()) return null;
  const me = typeof state !== 'undefined' && state && state.me;
  if (!me || !isFinite(me.lat) || !isFinite(me.lng)) return null;
  return { lat: Math.round(me.lat * 100) / 100, lng: Math.round(me.lng * 100) / 100 };
}
function shopNow() { return Date.now() + shop.offset; }
function shopActive() { return shop.ok === true && !!shop.data; }
function shopUuid() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  const b = new Uint8Array(16); crypto.getRandomValues(b); b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
  const h = [...b].map(x => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
// Atlikušais laiks HH:MM:SS (cipari ir vienādi visās valodās)
function shopClock(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const p = n => String(n).padStart(2, '0');
  return `${p(Math.floor(s / 3600))}:${p(Math.floor(s / 60) % 60)}:${p(s % 60)}`;
}
function shopInOffer(d, id) { return !!d && ((d.featured && d.featured.id === id) || (d.items || []).some(x => x.id === id)); }
function shopOwns(d, id) { return !!d && Array.isArray(d.owned) && d.owned.includes(id); }
// Kartes stāvoklis veikalā: 'owned' | 'account' | 'buy' | 'short'
function shopCardState(skin, d) {
  if (shopOwns(d, skin.id)) return 'owned';
  if (!d || !d.can_spend) return 'account';
  return (+d.balance || 0) >= skin.price ? 'buy' : 'short';
}

// ---------- Braucot — slēgts ----------
function shopSpeed() { return typeof state !== 'undefined' && state && state.me && isFinite(state.me.speedKmh) ? +state.me.speedKmh : 0; }
// Histerēze: slēdz no 10 km/h, atver, kad < 5 km/h vismaz 3 s. Atgriež true, ja stāvoklis mainījās.
function shopMovingUpdate(v = shopSpeed(), now = Date.now()) {
  const was = shop.moving;
  if (v >= SHOP_LOCK_KMH) { shop.moving = true; shop.slowSince = 0; }
  else if (shop.moving) {
    if (v < SHOP_UNLOCK_KMH) { if (!shop.slowSince) shop.slowSince = now; if (now - shop.slowSince >= SHOP_UNLOCK_MS) shop.moving = false; }
    else shop.slowSince = 0;
  }
  return was !== shop.moving;
}

// ---------- „Jauns” uz Garāžas pogas ----------
function shopBadge() {
  const b = $('garageNew');
  if (!b) return;
  const show = shopActive() && !shop.offline && shopRead(SHOP_SEEN_KEY) !== shop.data.day;
  b.hidden = !show;
  const btn = $('garageBtn');
  if (btn) btn.classList.toggle('has-new', show);
}
function shopMarkSeen() { if (shopActive() && !shop.offline) { shopStore(SHOP_SEEN_KEY, shop.data.day); shopBadge(); } }

// ---------- Ielāde ----------
// open — lietotājs pats atvēris veikalu (Garāža atvērta): tikai tad drīkst sūtīt vietu (shopLoc)
async function shopLoad({ open = false } = {}) {
  const api = shopApi();
  if (!api || !api.shopGet) return null;
  if (shop.loading) {
    // Fonā jau ielādē bez vietas, bet lietotājs atvēra veikalu — pēc tam vēlreiz ar vietu (ja to drīkst sūtīt)
    if (open && !shop.loadingOpen && shopLoc(true)) return shop.loading.then(() => shopLoad({ open }));
    return shop.loading;
  }
  shop.loadingOpen = open;
  shop.loading = (async () => {
    try {
      const t0 = Date.now();
      const loc = shopLoc(open);
      // Serverī vēl nav Nr. 55 (shop_get ar vietu nav) → 404; tad vēlreiz bez vietas (Nr. 49 — kā agrāk)
      const d = await api.shopGet(shopTz(), loc).catch(e => { if (loc && e && e.status === 404) return api.shopGet(shopTz()); throw e; });
      if (d && d.now) shop.offset = Date.parse(d.now) - Math.round((t0 + Date.now()) / 2);
      shop.data = d; shop.ok = true; shop.offline = false;
      shopStore(SHOP_CACHE_KEY, JSON.stringify(d));
      if (typeof garage !== 'undefined' && garage.wallet && d) { garage.wallet.balance = d.balance; garage.wallet.owned = d.owned; }
    } catch (e) {
      if (e.status === 404) shop.ok = false;                   // serverī vēl nav Nr. 49 — Garāža kā līdz šim
      else if (e.code === 'network') {
        const c = shopRead(SHOP_CACHE_KEY);
        if (c) { try { shop.data = JSON.parse(c); shop.ok = true; shop.offline = true; } catch { /* */ } }
      } else console.warn('Veikals nav ielādēts', e);
    } finally { shop.loading = null; shop.loadingOpen = false; }
    shopBadge();
    shopScheduleDay();
    return shop.data;
  })();
  return shop.loading;
}
// Vietējā pusnaktī — jauns piedāvājums (arī ja lietotne atvērta visu nakti)
function shopScheduleDay() {
  clearTimeout(shop.dayTimer);
  if (!shopActive() || shop.offline) return;
  const ms = Date.parse(shop.data.next_at) - shopNow();
  if (!(ms > 0)) return;
  shop.dayTimer = setTimeout(() => { shopLoad().then(() => { shopRender(); shopStreak(); }); }, Math.min(ms + 1500, 2 ** 31 - 1));
}

// ---------- Dienas sērija ----------
async function shopStreak() {
  const api = shopApi();
  const a = typeof czAuthGet === 'function' ? czAuthGet() : null;
  if (!api || !api.streakCheckin || shop.ok === false || !a || !a.hasSession || !a.hasSession()) return;   // kontu tikai sērijas dēļ neveido
  try {
    const r = await api.streakCheckin();
    if (!r) return;
    if (typeof garageSetBalance === 'function' && isFinite(r.balance)) garageSetBalance(r.balance);
    if (shop.data) {
      shop.data.balance = r.balance;
      shop.data.streak = Object.assign({}, shop.data.streak, { len: r.len, claimed: true, today: r.bonus || (shop.data.streak && shop.data.streak.today) });
    }
    if (r.bonus > 0 && !shop.moving && shopSpeed() < SHOP_LOCK_KMH && typeof czToast === 'function') czToast(`Dienas pēc kārtas: ${r.len} · +${r.bonus} monētas`);
    shopRender();
  } catch (e) { if (e.status === 404) shop.ok = false; }
}

// ---------- Zīmēšana ----------
function shopCoins(n) { return typeof garageCoins === 'function' ? garageCoins(n) : String(n); }
function shopCard(s, d, featured) {
  const st = shopCardState(s, d);
  const rar = s.tier || (typeof skinRarity === 'function' ? skinRarity(s.price) : 'common');
  const card = document.createElement('div');
  card.className = `gr-card sh-card rar-${rar} st-${st}` + (featured ? ' sh-feat' : '');
  card.innerHTML = `<div class="gr-rar"></div><button type="button" class="gr-img" title="Apskatīt kartē"><img alt="" decoding="async"></button>
    <div class="gr-name"></div><div class="gr-price"><span class="coin" aria-hidden="true"></span><b></b></div><div class="gr-act"></div>`;
  card.querySelector('.gr-rar').textContent = (typeof SKIN_RARITY_LABEL !== 'undefined' && SKIN_RARITY_LABEL[rar]) || '';
  if (featured) { const f = document.createElement('div'); f.className = 'sh-feat-tag'; f.textContent = 'Dienas izceltais'; card.prepend(f); }
  const img = card.querySelector('img');
  img.src = typeof skinDataUrl === 'function' ? skinDataUrl(s.id) : ''; img.width = featured ? 170 : 96; img.height = featured ? 175 : 99;
  card.querySelector('.gr-name').textContent = s.name;
  card.querySelector('.gr-price b').textContent = shopCoins(s.price);
  card.querySelector('.gr-img').addEventListener('click', () => { if (typeof garagePreview === 'function') garagePreview(s); });
  const act = card.querySelector('.gr-act');
  const btn = (text, cls, fn) => {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'btn ' + (featured ? '' : 'small ') + cls; b.textContent = text;
    b.disabled = shop.busy || shop.offline || shop.moving; b.addEventListener('click', fn); act.appendChild(b); return b;
  };
  if (st === 'owned') {
    const own = document.createElement('div'); own.className = 'sh-owned'; own.textContent = '✓ Tev jau pieder'; act.appendChild(own);
  } else if (st === 'account') {
    btn('Vajag kontu', 'ghost', () => shopConfirmBuy(s));
  } else if (st === 'buy') {
    btn('Pirkt', 'primary', () => shopConfirmBuy(s));
  } else {
    const lock = document.createElement('div'); lock.className = 'gr-lock';
    lock.innerHTML = '<div class="gr-prog"><i></i></div><div class="gr-prog-t"></div>';
    lock.querySelector('i').style.width = Math.min(100, Math.round((+d.balance || 0) / s.price * 100)) + '%';
    lock.querySelector('.gr-prog-t').textContent = `Trūkst ${shopCoins(s.price - (+d.balance || 0))}`;
    act.appendChild(lock);
  }
  return card;
}

// Maiņas brīdis telefona laika joslā „HH:MM” (bez joslas nosaukuma sūtīšanas serverim)
function shopLocalTime(ms) {
  if (!Number.isFinite(ms)) return null;
  try { return new Intl.DateTimeFormat('lv-LV', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(ms)); } catch { return null; }
}
function shopRenderTimer() {
  const t = $('shopTimer');
  if (!t || !shopActive()) return;
  if (shop.offline) { t.textContent = 'Bez savienojuma — pirkt nevar.'; return; }
  const ms = Date.parse(shop.data.next_at) - shopNow();
  // Audits 21.12 Nr. 2 (īpašnieka lēmums A, 22.12): bez konta piedāvājums mainās servera dienā (UTC) — ja tā nav telefona pusnakts,
  // maiņas brīdi rāda telefona laikā (piem. „Jauns piedāvājums 02:00 (pēc 1:23:45)”); vietu tam nesūta
  const at = shopLocalTime(Date.parse(shop.data.next_at));
  t.textContent = at && at !== '00:00' ? `Jauns piedāvājums ${at} (pēc ${shopClock(ms)})` : `Jauns piedāvājums pēc ${shopClock(ms)}`;
  if (ms <= 0 && !shop.loading) shopLoad({ open: !$('garageSheet').hidden }).then(() => { shopRender(); shopStreak(); });
}

function shopRenderStreak(box, d) {
  const s = d.streak || {};
  const max = +s.max || 50, step = +s.step || 5, len = +s.len || 0;
  const dots = Math.max(1, Math.round(max / Math.max(1, step)));
  box.textContent = '';
  const t = document.createElement('div'); t.className = 'sh-streak-t';
  const n = document.createElement('b'); n.textContent = `Dienas pēc kārtas: ${len}`;
  const bonus = document.createElement('span');
  bonus.textContent = s.claimed ? `Šodien +${s.today || 0} ✓` : `Šodien +${s.today || step}`;
  t.append(n, bonus);
  const row = document.createElement('div'); row.className = 'sh-dots'; row.setAttribute('aria-hidden', 'true');
  for (let i = 1; i <= dots; i++) { const p = document.createElement('i'); if (i <= Math.min(len, dots)) p.className = 'on'; row.appendChild(p); }
  const f = document.createElement('div'); f.className = 'sh-streak-f';
  f.textContent = `+${step} par katru dienu pēc kārtas, līdz +${max}. Izlaid dienu — sērija sākas no jauna.`;
  box.append(t, row, f);
}

function shopRender() {
  const pane = $('shopPane');
  if (!pane) return;
  if (pane.hidden) { shopBadge(); return; }
  pane.textContent = '';
  if (shop.ok === false) {
    const p = document.createElement('p'); p.className = 'gr-note'; p.textContent = 'Dienas veikals drīz būs pieejams. Pagaidām tēlus vari nopirkt cilnē „Garāža”.';
    pane.appendChild(p); return;
  }
  if (!shopActive()) {
    const p = document.createElement('p'); p.className = 'gr-empty'; p.textContent = shop.loading ? 'Ielādē veikalu…' : 'Veikalu neizdevās ielādēt. Mēģini vēlreiz.';
    pane.appendChild(p);
    if (!shop.loading) shopLoad({ open: true }).then(d => { if (d) shopRender(); });
    return;
  }
  const d = shop.data;
  const head = document.createElement('div'); head.className = 'sh-head';
  const bal = document.createElement('div'); bal.className = 'gr-balance';
  bal.innerHTML = '<span class="coin big" aria-hidden="true"></span><b></b><span>monētas</span>';
  bal.querySelector('b').textContent = shopCoins(d.balance);
  const tm = document.createElement('div'); tm.id = 'shopTimer'; tm.className = 'sh-timer'; tm.setAttribute('role', 'timer');
  head.append(bal, tm);
  const streak = document.createElement('div'); streak.className = 'sh-streak'; shopRenderStreak(streak, d);
  const msg = document.createElement('p'); msg.id = 'shopMsg'; msg.className = 'rep-msg'; msg.setAttribute('role', 'status'); msg.hidden = true;
  pane.append(head, streak, msg);
  if (!d.can_spend) {
    const n = document.createElement('p'); n.className = 'gr-note';
    n.textContent = 'Monētas krāj arī bez konta. Lai pirktu tēlu, vajag kontu ar apstiprinātu e-pastu.'; pane.appendChild(n);
  }
  if (d.featured) pane.appendChild(shopCard(d.featured, d, true));
  const grid = document.createElement('div'); grid.className = 'gr-grid sh-grid';
  for (const s of d.items || []) grid.appendChild(shopCard(s, d, false));
  pane.appendChild(grid);
  shopRenderTimer();
  shopMarkSeen();
}
function shopMsg(text, kind = 'err') {
  const m = $('shopMsg');
  if (!m) return;
  m.textContent = text; m.hidden = !text; m.className = 'rep-msg ' + kind;
}

// ---------- Pirkšana ----------
function shopConfirmBuy(s) {
  const d = shop.data;
  if (!d || shop.busy || shop.offline || shop.moving) return;
  if (!d.can_spend) { if (typeof garageConfirmBuy === 'function') garageConfirmBuy(s, { need: true }); return; }
  const dlg = $('garageDlg');
  dlg.textContent = '';
  const box = document.createElement('div'); box.className = 'gr-dlg-box';
  const img = document.createElement('img'); img.src = typeof skinDataUrl === 'function' ? skinDataUrl(s.id) : ''; img.alt = ''; img.width = 110; img.height = 113;
  const t = document.createElement('div'); t.className = 'gr-dlg-t'; t.textContent = `Pirkt „${s.name}”?`;
  const sub = document.createElement('div'); sub.className = 'gr-dlg-s';
  sub.textContent = `Cena: ${shopCoins(s.price)} monētas. Pēc pirkuma paliks ${shopCoins((+d.balance || 0) - s.price)}.`;
  const row = document.createElement('div'); row.className = 'gr-dlg-b';
  const close = () => { dlg.hidden = true; };
  const mk = (text, cls, fn) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'btn ' + cls; b.textContent = text; b.addEventListener('click', fn); row.appendChild(b); };
  mk('Atcelt', 'ghost', close);
  mk('Pirkt', 'primary', () => { close(); shopBuy(s); });
  box.append(img, t, sub, row);
  dlg.appendChild(box);
  dlg.hidden = false;
  dlg.onclick = ev => { if (ev.target === dlg) close(); };
}

async function shopBuy(s) {
  const api = shopApi();
  if (!api || shop.busy) return;
  shop.busy = true; shopRender(); shopMsg('Sūta…', 'info');
  const rid = shopUuid();                      // viens pirkums — viens id; atkārtojumi ar to pašu id
  let w = null, err = null;
  for (let i = 0; i < 3; i++) {
    try { w = await api.shopBuy(s.id, rid); err = null; break; }
    catch (e) { err = e; if (e.code !== 'network') break; await new Promise(r => setTimeout(r, 800 * (i + 1))); }
  }
  shop.busy = false;
  if (w) {
    if (typeof garage !== 'undefined') garage.wallet = w;
    if (shop.data) { shop.data.balance = w.balance; shop.data.owned = w.owned; }
    if (typeof garageSetBalance === 'function') garageSetBalance(w.balance);
    shopRender();
    shopMsg(`Apsveicam! „${s.name}” ir tavs. Uzvelc to cilnē „Garāža”.`, 'ok');
  } else {
    shopRender();
    shopMsg(typeof reportErrorText === 'function' ? reportErrorText(err && err.code) : 'Neizdevās — mēģini vēlreiz.');
    if (err && ['not_enough', 'already_owned', 'not_in_shop', 'need_account'].includes(err.code)) shopLoad({ open: true }).then(() => shopRender());
  }
}

// ---------- Cilnes un slēgšana braucot ----------
function shopSetTab(tab) {
  shop.tab = tab === 'garage' ? 'garage' : 'shop';
  shopStore(SHOP_TAB_KEY, shop.tab);
  shopApplyView();
}
function shopApplyView() {
  const sp = $('shopPane'), gp = $('garagePane'), lock = $('garageMoving');
  if (!sp || !gp) return;
  const locked = shop.moving;
  if (lock) lock.hidden = !locked;
  for (const [id, k] of [['grTabShop', 'shop'], ['grTabGarage', 'garage']]) {
    const b = $(id); if (!b) continue;
    b.classList.toggle('on', shop.tab === k); b.setAttribute('aria-selected', shop.tab === k); b.disabled = locked;
  }
  sp.hidden = locked || shop.tab !== 'shop';
  gp.hidden = locked || shop.tab !== 'garage';
  if (locked) { const dlg = $('garageDlg'); if (dlg) dlg.hidden = true; }
  if (!sp.hidden) shopRender();
  else if (!gp.hidden && typeof garageRender === 'function') garageRender();
}
// Garāžas atvēršanas brīdī: jauns piedāvājums → uzreiz „Veikals”
function shopOnOpen() {
  shopMovingUpdate(); shopMovingUpdate();
  if (shopActive() && !shop.offline && shopRead(SHOP_SEEN_KEY) !== shop.data.day) shop.tab = 'shop';
  shopApplyView();
  shopLoad({ open: true }).then(() => { if (!$('garageSheet').hidden) shopApplyView(); });
  clearInterval(shop.tick);
  shop.tick = setInterval(() => {
    if ($('garageSheet').hidden) { clearInterval(shop.tick); shop.tick = null; return; }
    if (shopMovingUpdate()) shopApplyView();
    shopRenderTimer();
  }, 1000);
}

function shopInit() {
  const t1 = $('grTabShop'), t2 = $('grTabGarage');
  if (t1) t1.addEventListener('click', () => shopSetTab('shop'));
  if (t2) t2.addEventListener('click', () => shopSetTab('garage'));
  const start = () => { shopLoad().then(() => shopStreak()); };
  if (typeof czWhenConsent === 'function') czWhenConsent(start); else start();
  const a = typeof czAuthGet === 'function' ? czAuthGet() : null;
  let uid = a ? a.userId : null;
  if (a && a.onChange) a.onChange(sess => {               // pieslēdzās / izrakstījās — cits maks un sērija
    const u = sess ? sess.user_id : null;
    if (u === uid) return;
    uid = u; shopLoad().then(() => { shopStreak(); shopRender(); });
  });
  document.addEventListener('visibilitychange', () => {   // atgriežoties lietotnē jaunā dienā
    if (document.visibilityState !== 'visible' || !shopActive()) return;
    if (Date.parse(shop.data.next_at) <= shopNow()) shopLoad().then(() => { shopStreak(); shopRender(); });
  });
}

if (typeof module !== 'undefined') module.exports = { shop, shopLocalTime, shopClock, shopCardState, shopInOffer, shopOwns, shopMovingUpdate, shopUuid };
