// Ceļa Zīmes — B3 (01.12.2026): kopienas zīmju pārbaude par monētām — TIKAI ar stāvošu mašīnu (īpašnieka lēmums).
//   • Kad mašīna stāv ≥ 10 s (ātrums ≤ 3 km/h, GPS ≤ 50 m, nav navigācijas), apakšā viena kartīte par tuvāko zīmi ≤ 50 m:
//     „Vai šī zīme ir pareiza?” ✅ / ❌ / „Nav zīmes”. Tiklīdz mašīna sakustas (> 3 km/h) — kartīte pazūd uzreiz.
//   • Serveris (supabase/signs-1-checks.sql, Nr. 53) pārbauda to pašu vēlreiz; monētas — tikai, kad vismaz 2 citi atbild tāpat.
//   • Kartē: zīmes, kuras kopiena atzīmējusi kā „nav / nepareiza” (status 'hidden'), netiek zīmētas; „kopienas apstiprināta”
//     ātruma zīme — B4 ķeksis (✓). Nekas netiek dzēsts — tikai paslēpts (atgriezeniski).
//   • Ja Nr. 53 serverī vēl nav palaists (404) — funkcija klusi izslēdzas.
//   • K3 (audits 09.12): jautā tikai kontam ar apstiprinātu e-pastu (serveris prasa arī ≥ 7 dienas vecu kontu); drošības zīmes
//     (pārejas, pārbrauktuves, luksofori, prioritāte, bīstamība, bērni, ātrumvaļņi) kartē NEKAD nepaslēpj, serverim — p_safety.
// Klasisks skripts pēc app-gl.js daļām; state, signs, reportsApi, czToast, czConsentOk — tikai funkcijās.
const SC_STOP_MS = 10000, SC_NEAR_M = 50, SC_REASK_MS = 30 * 864e5, SC_GAP_MS = 120000, SC_DAY_MAX = 20;
const scState = { since: 0, shownAt: 0, box: null, cur: null, off: false, declined: false, status: new Map(), listKey: '', listTimer: 0 };
// 17.12.2026 (īpašnieka lēmums, variants A): B3 — brīvprātīga funkcija ar savu piekrišanu (consents.js, id 'sign_check').
//   • Pirmajā ekrānā slēdža NAV (gate: false — mazie ekrāni neizjūk); iestatījumos „Privātums” — ir (dot / atsaukt).
//   • Jautājuma kartīte pati neko nesūta; pirmo reizi atbildot — „Piekrītu un nosūtīt” (czFeatureUse, kā B1); tikai tad atbilde aiziet.
//   • „Atcelt” — nekas netiek saglabāts un šajā sesijā vairs nejautā; atsaukta piekrišana — kartīte vairs nerādās.
//   • Ja piekrišanu modulis (consents.js) nav ielādēts — B3 nejautā vispār (droši pēc noklusējuma).
const SC_FEATURE = 'sign_check', SC_CONSENT_V = '1';
const SC_USE = { title: 'Kopienas zīmju pārbaude', action: 'Piekrītu un nosūtīt',
  text: 'Tava atbilde, zīme, atrašanās vieta un laiks kopā ar kontu tiek nosūtīti serverim — lai uzlabotu zīmju precizitāti un novērstu krāpšanos; glabājas 12 mēnešus. Par atbildēm, kas sakrīt ar citu lietotāju atbildēm, saņem monētas.' };
// Funkcijas piekrišana: 'none' (nav consents.js), true, false (atteicās / atsauca), null (vēl nav jautāts)
// consents.js funkcijas — caur globalThis (šis fails strādā arī bez tā: tad B3 nejautā)
const scC = () => /** @type {any} */ (globalThis);
function scFeature() {
  const C = scC();
  if (typeof C.czFeatureUse !== 'function' || typeof C.czFeatureConsent !== 'function') return 'none';
  return C.czFeatureConsent(SC_FEATURE);
}

// K3: drošības zīme — kopiena to nevar paslēpt (arī ja serveris kādreiz atbildētu 'hidden')
function scSafety(s) {
  if (!s) return false;
  if (['rail', 'signals', 'crossing', 'priority', 'calming'].includes(s.cat)) return true;
  const v = String(s.value || '');
  return v.startsWith('warning--') || v.includes('school-zone') || v.includes('pedestrians-crossing') || v.includes('stop--') || v.includes('yield');
}
// K3: atbildēt drīkst tikai konts ar apstiprinātu e-pastu (anonīmiem — nejautā vispār)
function scAccountOk() { return typeof garage !== 'undefined' && !!(garage.wallet && garage.wallet.can_spend); }
function scKey(s) { return s && s.mid && /^[0-9]{1,20}$/.test(String(s.mid)) ? 'm:' + s.mid : s && s.oid ? 'o:' + s.oid : null; }
function scAskedGet() { try { return JSON.parse(localStorage.getItem('cz.signcheck') || '{}') || {}; } catch { return {}; } }
function scAskedSet(o) { try { localStorage.setItem('cz.signcheck', JSON.stringify(o)); } catch { /* */ } }
function scAskedToday(o) { const d = Date.now() - 864e5; return Object.values(o).filter(t => t > d).length; }
const scDist = (a, b, c, d) => Math.hypot((a - c) * 111320, (b - d) * 111320 * Math.cos(a * Math.PI / 180));

// Vai drīkst jautāt (tīra funkcija — testiem): stāv pietiekami ilgi, labs GPS, nav navigācijas, nav cita jautājuma
function scCanAsk(o) {
  if (!o.consent || o.off || !o.account || !o.me || o.nav || o.busy) return false;
  if (o.feature === false || o.feature === 'none') return false;          // atsaukta B3 piekrišana / nav piekrišanu moduļa — nejautā
  if (o.me.speedKmh == null || isNaN(o.me.speedKmh) || o.me.speedKmh > 3) return false;
  if (o.me.accuracy == null || o.me.accuracy > 50) return false;
  if (!o.since || o.now - o.since < SC_STOP_MS) return false;
  if (o.now - o.shownAt < SC_GAP_MS) return false;
  return o.today < SC_DAY_MAX;
}
// Tuvākā zīme ≤ 50 m ar atslēgu, par kuru 30 dienās nav jautāts
function scPickSign(me, asked, now) {
  if (typeof signs === 'undefined' || !signs.eachInBox) return null;
  const d = SC_NEAR_M / 111320, dl = d / Math.max(0.2, Math.cos(me.lat * Math.PI / 180));
  let best = null, bd = Infinity;
  signs.eachInBox(me.lat - d, me.lng - dl, me.lat + d, me.lng + dl, s => {
    const k = scKey(s);
    if (!k || (asked[k] && now - asked[k] < SC_REASK_MS) || s.dupOfSign) return;
    const m = scDist(me.lat, me.lng, s.lat, s.lng);
    if (m <= SC_NEAR_M && m < bd) { bd = m; best = s; }
  });
  return best;
}
function scHide() {
  if (!scState.box) return;
  scState.box.classList.remove('show');
  scState.cur = null;
}
function scShow(s) {
  let box = scState.box;
  if (!box) {
    box = document.createElement('div'); box.id = 'signPrompt'; box.className = 'rep-prompt sign-prompt';
    box.setAttribute('role', 'dialog'); box.setAttribute('aria-live', 'polite'); box.setAttribute('aria-label', 'Zīmes pārbaude');
    document.body.appendChild(box); scState.box = box;
  }
  box.textContent = '';
  const head = document.createElement('div'); head.className = 'rp-head';
  const img = document.createElement('img'); img.alt = ''; img.width = 44; img.height = 44;
  const fb = () => (typeof svgDataUrl === 'function' ? svgDataUrl({ kind: 'other' }) : '');
  img.onerror = () => { img.onerror = null; img.src = fb(); };
  img.src = (signs.iconUrl && signs.iconUrl.get(s.icon)) || s.src || fb();
  const q = document.createElement('div'); q.className = 'rp-q';
  const t = document.createElement('b'); t.textContent = s.title || 'Ceļa zīme';
  const qq = document.createElement('span'); qq.textContent = 'Vai šī zīme te ir un ir pareiza?';
  q.append(t, document.createElement('br'), qq);
  const x = document.createElement('button'); x.type = 'button'; x.className = 'rp-x'; x.textContent = '×'; x.setAttribute('aria-label', 'Ne tagad');
  x.addEventListener('click', () => { scMarkAsked(scKey(s)); scHide(); });
  head.append(img, q, x);
  const btns = document.createElement('div'); btns.className = 'rp-btns';
  const mk = (text, cls, v) => {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'rp-btn ' + cls; b.textContent = text;
    b.addEventListener('click', () => { scHide(); scAnswerWithConsent(s, v); });
    btns.appendChild(b);
  };
  mk('Pareiza', 'yes', 'yes'); mk('Nepareiza', 'no', 'no'); mk('Nav zīmes', 'no none', 'none');
  const note = document.createElement('div'); note.className = 'sp-note'; note.textContent = 'Monētas — kad vēl 2 cilvēki atbildēs tāpat.';
  box.append(head, btns, note);
  box.classList.add('show');
  scState.cur = s; scState.shownAt = Date.now();
}
function scMarkAsked(k) { if (!k) return; const o = scAskedGet(); o[k] = Date.now(); scAskedSet(o); }

const SC_ERR = {
  not_stopped: 'Atbildēt var tikai, kad mašīna stāv.', poor_gps: 'GPS signāls par vāju — pamēģini vēlāk.',
  not_nearby: 'Tu esi par tālu no zīmes.', already_answered: 'Par šo zīmi tu jau atbildēji.',
  daily_limit: 'Šodienas atbilžu limits (20) ir sasniegts.', gps_suspect: 'GPS atrašanās vieta izskatās neticama — atbilde netika ņemta.',
  need_account: 'Zīmes pārbaudīt var tikai ar kontu, kuram apstiprināts e-pasts.',
  account_too_new: 'Zīmes pārbaudīt var, kad kontam ir vismaz 7 dienas.',
};
// Atbilde tikai ar B3 piekrišanu: jau piekritis — uzreiz; citādi „Piekrītu un nosūtīt”; „Atcelt” — nekas netiek sūtīts
function scAnswerWithConsent(s, v) {
  if (scFeature() === 'none') return;
  const C = scC();
  if (typeof C.czFeatureNeedsConsent === 'function' && !C.czFeatureNeedsConsent(SC_FEATURE, SC_CONSENT_V)) return scAnswer(s, v);
  C.czFeatureUse({ id: SC_FEATURE, version: SC_CONSENT_V, title: SC_USE.title, text: SC_USE.text, action: SC_USE.action,
    run: () => scAnswer(s, v), cancel: () => { scMarkAsked(scKey(s)); scState.declined = true; } });
}
async function scAnswer(s, v) {
  const k = scKey(s), me = state.me || {};
  scMarkAsked(k);
  if (!reportsApi || !reportsApi.signCheck) return;
  try {
    const r = await reportsApi.signCheck(k, v, { lat: me.lat, lng: me.lng, signLat: s.lat, signLng: s.lng,
      speedKmh: me.speedKmh, accuracy: me.accuracy, mock: !!state.testMode, safety: scSafety(s) });
    if (r && r.preview) { czToast('Paldies! (PREVIEW — serverim netiek sūtīts)'); return; }
    const coins = r && +r.coins || 0;
    czToast(coins > 0 ? `Paldies! +${coins} monētas` : r && r.pending ? 'Paldies! Monētas — kad vēl 2 cilvēki atbildēs tāpat.' : 'Paldies!');
    if (r && r.status) { scState.status.set(k, r.status); s.ccHidden = r.status === 'hidden'; s.ccOk = r.status === 'community'; scApply(); }
    if (r && r.balance != null && typeof garageSetBalance === 'function') garageSetBalance(+r.balance);
  } catch (e) {
    if (e && e.status === 404) { scState.off = true; return; }
    const code = e && (e.code || e.message);
    if (code === 'need_account' || code === 'account_too_new') scState.off = true;   // K3: šajā sesijā vairs nejautā
    czToast(SC_ERR[code] || 'Atbildi neizdevās nosūtīt.', true);
  }
}

// Ik sekundi: stāv? → varbūt jautā; sakustējās → uzreiz paslēpj
function scTick(now = Date.now()) {
  const me = state.me;
  const stopped = me && me.speedKmh != null && !isNaN(me.speedKmh) && me.speedKmh <= 3;
  if (!stopped) { scState.since = 0; if (scState.cur) scHide(); return; }
  if (!scState.since) scState.since = now;
  if (scState.cur) return;
  const asked = scAskedGet();
  const ok = scCanAsk({ consent: typeof czConsentOk === 'function' && czConsentOk(), off: scState.off || scState.declined, feature: scFeature(), account: scAccountOk(), me, nav: !!(state.nav && state.nav.active),
    busy: !!(typeof reportsState !== 'undefined' && reportsState.prompt) || !!document.querySelector('.sheet:not([hidden])')
      || !!document.querySelector('#upPrompt.show'),   // kopienas vietas jautājums (user-places.js) — nekad divi viens virs otra
    since: scState.since, now, shownAt: scState.shownAt, today: scAskedToday(asked) });
  if (!ok) return;
  const s = scPickSign(me, asked, now);
  if (s) scShow(s);
}

// Kartei: kopienas statusi redzamajā apgabalā (tuvinājums ≥ 14) → 'hidden' nezīmē, 'community' — B4 ✓
function scApply() {
  if (typeof signs === 'undefined' || !signs.eachInBox || !map) return;
  const b = map.getBounds();
  signs.eachInBox(b.getSouth(), b.getWest(), b.getNorth(), b.getEast(), s => {
    const st = scState.status.get(scKey(s));
    s.ccHidden = st === 'hidden'; s.ccOk = st === 'community';
  });
  signs.refresh();
}
async function scLoadList() {
  if (scState.off || !map || map.getZoom() < 14 || !reportsApi || !reportsApi.signCheckList) return;
  const b = map.getBounds(), r3 = v => Math.round(v * 200) / 200;
  // Audits 21.12 Nr. 16: pāri antimeridiānam (MapLibre getWest/getEast var būt ārpus ±180 vai w > e) — divi apgabali
  const parts = typeof czBboxSplit === 'function' ? czBboxSplit([b.getSouth(), b.getWest(), b.getNorth(), b.getEast()]) : [[b.getSouth(), b.getWest(), b.getNorth(), b.getEast()]];
  const boxes = parts.map(([s, w, n, e]) => ({ min_lat: r3(s), min_lng: r3(w), max_lat: r3(n), max_lng: r3(e) }));
  const key = JSON.stringify(boxes);
  if (key === scState.listKey) return;
  scState.listKey = key;
  try {
    const rows = (await Promise.all(boxes.map(box => reportsApi.signCheckList(box)))).flat();
    for (const r of rows || []) scState.status.set(r.sign_key, r.status);
    scApply();
  } catch (e) { if (e && e.status === 404 && !(typeof czIsPreview === 'function' && czIsPreview())) scState.off = true; }   // preview: kartīti rāda (atbildes nesūta)
}
function signCheckInit() {
  // B3 iestatījumos „Privātums” (pirmajā ekrānā — nē): dot vai atsaukt piekrišanu tikpat viegli
  const C = scC();
  if (typeof C.czFeatureRegister === 'function' && typeof C.czFeatureConsentSave === 'function') {
    C.czFeatureRegister({ id: SC_FEATURE, gate: false, name: 'Pārbaudīt zīmes par monētām',
      desc: 'Stāvot lietotne var pajautāt, vai tuvākā zīme ir pareiza. Tava atbilde, vieta un laiks — zīmju precizitātei; tikai kontam ar apstiprinātu e-pastu.',
      get: () => C.czFeatureConsent(SC_FEATURE) === true,
      set: on => { C.czFeatureConsentSave(SC_FEATURE, !!on, { version: SC_CONSENT_V, via: 'settings' }); if (on) scState.declined = false; } });
  }
  // Kopienas „nav / nepareiza” zīmes kartē nezīmē (papildus esošajam v145 nosacījumam)
  if (typeof applySignVisibility === 'function' && !applySignVisibility._sc) {
    const orig = applySignVisibility;
    applySignVisibility = function () {                          // eslint-disable-line no-global-assign
      orig.apply(this, arguments);
      const base = signs.hideOnMap;
      signs.hideOnMap = s => (!!s.ccHidden && !scSafety(s)) || (base ? base(s) : false);   // K3: drošības zīmes — nekad
      signs.refresh();
    };
    applySignVisibility._sc = true;
    applySignVisibility();
  }
  if (map) map.on('moveend', () => { clearTimeout(scState.listTimer); scState.listTimer = setTimeout(scLoadList, 800); });
  setInterval(() => { try { scTick(); } catch { /* */ } }, 1000);
}
if (typeof window !== 'undefined') window.addEventListener('load', () => setTimeout(() => { try { signCheckInit(); } catch (e) { console.warn('B3', e); } }, 1500));
