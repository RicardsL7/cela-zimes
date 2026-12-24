// Ceļa Zīmes — ziņošana, kopīgi ziņojumi (F10), „Vai policija vēl ir šeit?”.
// B16 (audits 2): pārcelts no app-gl.js bez izmaiņām (tas pats globālais tvērums — klasisks skripts, ne modulis).
// Ielādējas PĒC app-gl.js un PIRMS app-start.js (kas izsauc init()): augšējā līmeņa kods šeit drīkst izmantot visu no
// app-gl.js; app-gl.js augšējā līmenī (ārpus funkcijām) šī faila nosaukumus izmantot nedrīkst. Pārbaude: tools/check-js.mjs.

// ---------- Ziņot (lietotāja ziņojumi) ----------
function wireAlerts() {
  // v124: big buttons for the 5 community report types only (tap "Ziņot" → tap a type = sent).
  const grid = $('reportGrid');
  grid.classList.add('report-grid-big');
  for (const type of REPORT_PICKER) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'report-btn report-btn-big'; b.dataset.type = type;
    b.innerHTML = `<img src="${alertDataUrl(type)}" alt="" width="64" height="64"><span></span>`;
    b.querySelector('span').textContent = REPORT_TYPE_CONFIG[type].label;
    b.addEventListener('click', () => reportAlert(type));
    grid.appendChild(b);
  }
  $('reportBtn').addEventListener('click', () => { reportSheetMsg(''); $('reportSheet').hidden = false; reportGpsRefresh(); reportLegalRefresh(); });
  window.addEventListener('cz-country', czEnforcementCountryChanged);
  // Nr. 5: robežas ielādētas (arī bez GPS, karti skatoties) — radaru ikonas / pogas pēc valsts likuma
  if (typeof czCountryReady === 'function') czCountryReady().then(ok => { if (ok) czEnforcementCountryChanged(null); });
  $('reportGpsBtn').addEventListener('click', () => {
    if (getLocationState() === 'denied') { openGpsHelp(); return; }
    gpsTimeouts = 0; gpsClear(); startGps(); reportGpsRefresh();             // „Mēģināt vēlreiz”
  });
  $('closeReport').addEventListener('click', () => { $('reportSheet').hidden = true; });
  setInterval(() => { if (!document.hidden) loadWeather(false); }, 60000);   // A13: fona cilnē nepieprasa
}

// K5 + V3: kur radaru / policijas brīdinājumi nav atļauti — šīs pogas paslēptas, un logā paskaidrots kāpēc.
// Radari izslēgti tikai, kur likums aizliedz / ierobežo; policija — visur, kur atļauja nav pārbaudīta (country.js).
function reportLegalRefresh() {
  const me = state.me;
  let hidden = 0;
  for (const b of $('reportGrid').querySelectorAll('[data-type]')) {
    const off = !!me && !alertLegal(b.dataset.type, me.lat, me.lng);
    b.hidden = off; if (off) hidden++;
  }
  const note = $('reportLegalNote');
  if (note) {
    note.hidden = !hidden;
    if (hidden) note.textContent = czEnforcementText(true);
  }
}
// Teksts: radari + policija izslēgti (likums) vai tikai policija (nav atļauta / nav pārbaudīta šajā valstī)
function czEnforcementText(sheet) {
  const c = typeof czCountryCurrent === 'function' && czCountryCurrent(), n = c ? czCountryName(c.code) : '—', me = state.me;
  const cam = !me || alertLegal('camera-fixed', me.lat, me.lng);
  // Audits 21.12 Nr. 5: valsts vēl nav noteikta (robežas ielādējas) — radari aizturēti, bet tas nav likums
  if (!c && !cam && typeof czCountryState !== 'undefined' && !czCountryState.index) return 'Valsts vēl nav noteikta — radaru un policijas ziņojumi būs pieejami pēc mirkļa.';
  if (sheet) return cam ? `Šajā valstī (${n}) ziņojumi par policiju lietotnē netiek rādīti.`
    : `Šajā valstī (${n}) policijas un radaru ziņojumi lietotnē izslēgti — to nosaka vietējais likums.`;
  return cam ? `${n}: ziņojumi par policiju šajā valstī netiek rādīti.` : `${n}: radaru un policijas brīdinājumi izslēgti — to nosaka vietējais likums.`;
}
// Robežas šķērsošana: brīdinājumi atjaunojas pēc jaunās valsts; ja radari / policija tur nav atļauti — pasaka vienreiz sesijā
const czEnforcementTold = new Set();
function czEnforcementCountryChanged(e) {
  const c = e && e.detail;
  reportLegalRefresh();
  if (typeof refreshAlerts === 'function') refreshAlerts();
  if (typeof signs !== 'undefined' && signs) signs.refresh();
  if (!c || !state.me || czEnforcementTold.has(c.code)) return;
  if (!alertLegal('camera-fixed', state.me.lat, state.me.lng) || !alertLegal('police', state.me.lat, state.me.lng)) {
    czEnforcementTold.add(c.code);
    czToast(czEnforcementText(false), true);
  }
}

// ---------- Kopīgi ziņojumi (F10, reports.js + supabase/reports.sql) ----------
let reportsApi = null;
const reportsState = { timer: null, seq: 0, sending: false, watch: null, warned: new Set(),
  pending: new Map(),          // v124: low-trust reports waiting for YES — not drawn, but drivers are asked
  odo: 0,                      // v124: metres driven
  // A4: garāmbrauktie (serveris atzīmi pieņēma) → jautā pēc brauciena
  passed: new Set(), queue: [], stoppedSince: 0, stopAt: null, navEndedAt: 0, askedInRow: 0, serverOld: false,
  prompt: null };              // jautājums ekrānā { it, box, q }

// Uznirstošs paziņojums virs visa (nevis statusa joslā aiz loga)
function czToast(text, loud) { if (typeof parkToast === 'function') parkToast(text, loud); else setStatus(text); }
// Ziņa ziņošanas logā pie pogām
function reportSheetMsg(text, kind = 'err') {
  const m = $('reportMsg');
  if (!m) return;
  m.textContent = text; m.hidden = !text; m.className = 'rep-msg ' + kind;
}

function reportsInit() {
  reportsApi = new ReportsApi(typeof czAuthGet === 'function' ? czAuthGet() : null);
  const start = () => { loadReports(true); migrateOldReports(); };
  if (typeof czWhenConsent === 'function') czWhenConsent(start); else start();
  setInterval(() => { if (!document.hidden) loadReports(true); }, REPORT_REFRESH_MS);
  setInterval(reportAskTick, REPORT_ASK_TICK_MS);                       // A4: jautājums pēc brauciena
  document.addEventListener('visibilitychange', () => { if (!document.hidden) loadReports(true); });
}
function loadReportsSoon() { clearTimeout(reportsState.timer); reportsState.timer = setTimeout(() => loadReports(false), 700); }

// Ielādē aktīvos ziņojumus redzamajam kartes apgabalam un aizstāj iepriekšējos
async function loadReports(force) {
  if (!reportsApi || !map || !alerts) return;
  if (typeof czConsentOk === 'function' && !czConsentOk()) return;
  const b = map.getBounds();
  const view = { s: b.getSouth(), w: b.getWest(), n: b.getNorth(), e: b.getEast() };
  // Kartei pārvietojoties (arī braucot) — jauns pieprasījums tikai, ja redzamais apgabals iziet ārpus ielādētā
  if (!force && Date.now() - reportsState.at < REPORT_REFRESH_MS && reportBoxesCover(reportsState.boxes, view)) return;
  const boxes = reportBBox(view);
  if (!boxes) return;
  reportsState.boxes = boxes; reportsState.at = Date.now();
  const seq = ++reportsState.seq;
  let list;
  try { list = (await Promise.all(boxes.map(bb => reportsApi.list(bb)))).flat(); }
  catch (e) { reportsState.boxes = null; console.warn('Ziņojumi nav ielādēti', e); return; }
  if (seq !== reportsState.seq) return;              // pa to laiku pieprasīts jaunāks
  for (const [id, it] of alerts.items) if (it.source === 'shared') alerts.items.delete(id);
  reportsState.pending.clear();
  for (const it of list) {
    if (!ALERT_TYPES[it.type]) continue;
    if (!alertLegal(it.type, it.lat, it.lng)) continue;                 // K5: ne rāda, ne jautā
    if (it.pending && !it.mine) reportsState.pending.set(it.id, it);   // v124: hidden until confirmed
    else alerts.items.set(it.id, it);
  }
  refreshAlerts();
}

// Mana vieta ziņojumam: uz ceļa, kur esmu (kartes piesaiste), citādi GPS vieta
// F20: ziņošanas logā — kāpēc nevar ziņot (pēc īstā iemesla) un pogas pelēkas, kamēr vietas nav
const REPORT_GPS = {
  denied: ['Atrašanās vieta nav atļauta — ieslēdz to, lai varētu ziņot.', 'Kā ieslēgt?'],
  searching: ['Meklē tavu atrašanās vietu…', ''],
  unavailable: ['Neizdodas noteikt atrašanās vietu. Pārbaudi, vai telefonā ir ieslēgta atrašanās vieta (GPS), un mēģini vēlreiz.', 'Mēģināt vēlreiz'],
};
function reportGpsRefresh() {
  const box = $('reportGps');
  if (!box) return;
  const st = getLocationState(), ok = st === 'ok' && !!reportPlace();
  const [text, btn] = ok ? ['', ''] : REPORT_GPS[st] || REPORT_GPS.searching;
  box.hidden = ok;
  box.className = 'rep-gps ' + (st === 'searching' ? 'info' : 'err');
  $('reportGpsText').textContent = text;
  $('reportGpsBtn').textContent = btn; $('reportGpsBtn').hidden = !btn;
  if (!reportsState.sending) for (const b of document.querySelectorAll('#reportGrid button')) b.disabled = !ok;
}
function reportPlace() {
  return signs.pos && !signs.pos.uncertain ? { lat: signs.pos.P[1], lng: signs.pos.P[0] } : state.me;
}
async function reportAlert(type) {
  if (reportsState.sending) return;
  const p = reportPlace();
  if (!p || getLocationState() !== 'ok') { reportGpsRefresh(); return; }                 // F20: iemesls un poga — loga augšā
  if (!alertLegal(type, p.lat, p.lng)) { reportLegalRefresh(); return; }                 // K5: šeit likums aizliedz
  reportsState.sending = true;
  const btns = [...document.querySelectorAll('#reportGrid button')];
  btns.forEach(x => { x.disabled = true; });
  reportSheetMsg('Sūta…', 'info');
  try {
    const res = await reportsApi.create(type, p.lat, p.lng, state.heading);
    $('reportSheet').hidden = true;
    reportSheetMsg('');
    const cfg = REPORT_TYPE_CONFIG[type] || ALERT_TYPES[type], label = cfg.label;
    if (res && res.merged) czToast(`Paldies! „${label}” šeit jau bija ziņots — tavs apstiprinājums pieskaitīts.`);
    else czToast(`Paldies! „${label}” nosūtīts — to redz braucēji tajā pašā virzienā ${reportDur(cfg.ttl)}. ` +
      'Kad citi apstiprinās, saņemsi monētas.');
    await loadReports(true);
  } catch (e) {
    reportSheetMsg(reportErrorText(e.code));       // logs paliek atvērts — ziņa redzama pie pogām
  } finally {
    reportsState.sending = false;
    btns.forEach(x => { x.disabled = false; });
    reportGpsRefresh();
  }
}

// Popup pogas: citu ziņojumam „Vēl ir” / „Vairs nav”, savam — „Dzēst”
function reportPopupActions(el, it, popup, infoEl) {
  const row = document.createElement('div'); row.className = 'popup-actions';
  const msg = document.createElement('div'); msg.className = 'popup-msg'; msg.hidden = true;
  const say = (t, kind = 'err') => { msg.textContent = t; msg.hidden = !t; msg.className = 'popup-msg ' + kind; };
  const mk = (text, cls, fn) => {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'btn small popup-btn ' + cls; b.textContent = text;
    b.addEventListener('click', async () => {
      row.querySelectorAll('button').forEach(x => { x.disabled = true; });
      say('Sūta…', 'info');
      try { await fn(); } catch (e) { say(reportErrorText(e.code)); row.querySelectorAll('button').forEach(x => { x.disabled = false; }); }
    });
    row.appendChild(b);
  };
  if (it.mine) {
    mk('Dzēst savu ziņojumu', 'ghost', async () => {
      await reportsApi.remove(it.rid);
      alerts.items.delete(it.id); refreshAlerts(); popup.remove();
      czToast('Ziņojums izdzēsts.');
    });
  } else {
    const vote = v => async () => {
      const r = await reportsApi.vote(it.rid, v);
      reportsState.passed.add(it.id); reportsState.queue = reportsState.queue.filter(q => q.it.id !== it.id);   // jau atbildēts — nejautā
      if (r && r.hidden) { alerts.items.delete(it.id); refreshAlerts(); popup.remove(); czToast('Paldies! Ziņojums noņemts no kartes.'); return; }
      it.myVote = v; it.still = r ? r.still : it.still;
      if (r && r.expires_at) it.expiresAt = Date.parse(r.expires_at);
      infoEl.textContent = reportInfo(it);
      say(v === 'still' ? 'Paldies! Apstiprināts.' : 'Paldies! Ja vēl kāds atzīmēs „vairs nav”, ziņojums pazudīs.', 'ok');
      row.querySelectorAll('button').forEach(x => { x.disabled = false; });
    };
    mk('Vēl ir', 'primary', vote('still'));
    mk('Vairs nav', 'ghost', vote('gone'));
  }
  el.append(row, msg);
}

// Driving: another driver's report ahead (≤ 500 m, same direction) → warning hook, and the v124 confirmation prompt.
// a — nextAlertAhead() result; undefined — alerts are off (nothing is asked).
function reportWatchAhead(a) {
  if (a === undefined) { reportsState.watch = null; return; }
  if (a && a.it.source === 'shared' && !a.it.mine && !reportsState.warned.has(a.it.id)) {
    reportsState.warned.add(a.it.id); reportAheadAlert(a.it, a.dist);
  }
  reportPassTick();
}
// Hook for a spoken warning (F8). The "next" card already shows it visually.
function reportAheadAlert(it, dist) { /* e.g. voiceSay(`Pēc ${Math.round(dist / 50) * 50} metriem — ${it.title}`) */ }

// ---------- A4 (audits 09.12, īpašnieka lēmumi 10.12.2026): jautājums par ziņojumu tikai PĒC brauciena ----------
// Braucot: ~300 m pirms cita ziņojuma (sastrēgumam — iebraucot) lietotne bez jebkāda paziņojuma nosūta report_pass
// (serveris pārbauda vietu, ātrumu, virzienu). Jautā tikai, kad mašīna stāv ≥ 2 min vai navigācija pabeigta
// (reportAskPick, reports.js; robežas — valstu datos), ≤ 60 min pēc garāmbraukšanas, ≤ 3 pēc kārtas, viens reizē.
// Bez skaitītāja: atbildēt var mierīgi. Mašīna sāk braukt → kartīte pazūd (jautājums paliek nākamajai apstāšanās reizei).
const REPORT_ASK_TICK_MS = 3000;
function reportPassTick() {
  if (!alerts || !state.me || !reportsApi || reportsState.serverOld) return;
  const cands = [...alerts.list().filter(it => it.source === 'shared' && !it.mine), ...reportsState.pending.values()];
  if (!cands.length) return;
  const a = nextAlertAhead(cands);
  if (reportPassBlock(a, { passed: reportsState.passed, speedKmh: state.me.speedKmh })) return;
  const it = a.it, me = state.me;
  reportsState.passed.add(it.id);
  reportsApi.pass(it.rid, { lat: me.lat, lng: me.lng, heading: state.heading, speedKmh: me.speedKmh, accuracy: me.accuracy, mock: !!state.testMode })
    .then(r => {
      if (r && r.old) { reportsState.serverOld = true; return; }          // serveris bez Nr. 50 — nejautā vispār
      reportsState.queue.push({ it, at: Date.now() });
    })
    .catch(() => { /* braucot nekādu ziņu: neder (par tālu, virziens …) — vienkārši nejautās */ });
}
// Stāv? (ātrums ≤ 3 km/h vai nav zināms un vieta ≤ 40 m no apstāšanās vietas)
function reportStopTrack(now) {
  const me = state.me;
  if (!me) return;
  const sp = me.speedKmh, a = reportsState.stopAt;
  const moving = (sp != null && sp > 5) || (a && distM(a.lat, a.lng, me.lat, me.lng) > 40);
  if (moving) {
    reportsState.stoppedSince = 0; reportsState.stopAt = null; reportsState.askedInRow = 0;
    if (reportsState.prompt && (sp == null || sp > 10 || !a)) reportPromptHide();
  } else if (sp == null || sp <= 3) {
    if (!reportsState.stoppedSince) { reportsState.stoppedSince = now; reportsState.stopAt = { lat: me.lat, lng: me.lng }; }
  }
}
function reportAskTick() {
  if (!reportsApi || reportsState.serverOld || !state.me) return;
  const now = Date.now();
  reportStopTrack(now);
  const rules = reportAskRules(state.me.lat, state.me.lng);
  reportsState.queue = reportAskPrune(reportsState.queue, now, rules);
  if (!reportsState.queue.length) return;
  const p = reportAskPick(reportsState.queue, { now, speedKmh: state.me.speedKmh, stoppedSince: reportsState.stoppedSince,
    navEndedAt: reportsState.navEndedAt && now - reportsState.navEndedAt <= 300000 ? reportsState.navEndedAt : 0,
    lastAskAt: CZ_STOP_ASK.lastAt, askedInRow: reportsState.askedInRow, rules,
    busy: !!reportsState.prompt || !!document.querySelector('#upPrompt.show') });   // kopienas vietas jautājums — nekad divi viens virs otra
  if (!p.item) return;
  CZ_STOP_ASK.lastAt = now;
  reportsState.askedInRow++;
  reportPromptShow(p.item);
}
// Navigācija pabeigta (galamērķis sasniegts) — app-gl.js updateNav
function reportNavArrived() { reportsState.navEndedAt = Date.now(); }
function reportPromptHide() {
  const p = reportsState.prompt;
  if (!p) return;
  p.box.classList.remove('show');
  reportsState.prompt = null;
}
function reportPromptShow(q) {
  const it = q.it, cfg = REPORT_TYPE_CONFIG[it.type];
  let box = $('repPrompt');
  if (!box) {
    box = document.createElement('div'); box.id = 'repPrompt'; box.className = 'rep-prompt';
    box.setAttribute('role', 'dialog'); box.setAttribute('aria-live', 'polite');
    document.body.appendChild(box);
  }
  box.textContent = '';
  const head = document.createElement('div'); head.className = 'rp-head';
  const img = document.createElement('img'); img.src = alertDataUrl(it.type); img.alt = ''; img.width = 44; img.height = 44;
  const q2 = document.createElement('div'); q2.className = 'rp-q';
  const t = document.createElement('span'); t.textContent = cfg.questionAfter;
  const ago = document.createElement('small'); ago.className = 'rp-ago';
  ago.textContent = `Pabrauci garām pirms ${Math.max(1, Math.round((Date.now() - q.at) / 60000))} min`;
  q2.append(t, ago);
  const coin = document.createElement('div'); coin.className = 'rp-coin'; coin.textContent = '+' + cfg.reward;
  coin.title = 'Monētas par atbildi';
  head.append(img, q2, coin);
  const btns = document.createElement('div'); btns.className = 'rp-btns';
  const done = () => { reportPromptHide(); reportsState.queue = reportsState.queue.filter(x => x !== q); CZ_STOP_ASK.lastAt = Date.now(); };
  const mk = (text, cls, answer) => {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'rp-btn ' + cls; b.textContent = text;
    b.addEventListener('click', () => { done(); if (answer) reportAnswer(it, answer); });
    btns.appendChild(b);
  };
  mk('JĀ', 'yes', 'yes'); mk('NĒ', 'no', 'no'); mk('Nezinu', 'skip', null);
  box.append(head, btns);
  box.classList.add('show');
  reportsState.prompt = { it, box, q };
}
// Atbilde (stāvot): serveris pārbauda, ka stāvu un ka pabraucu garām (report_pass ≤ 60 min).
async function reportAnswer(it, answer) {
  const me = state.me || {};
  try {
    const r = await reportsApi.confirm(it.rid, answer, { lat: me.lat, lng: me.lng, heading: state.heading,
      speedKmh: me.speedKmh, accuracy: me.accuracy, mock: !!state.testMode });
    it.myVote = answer === 'yes' ? 'still' : 'gone';
    if (r && r.hidden) { alerts.items.delete(it.id); reportsState.pending.delete(it.id); refreshAlerts(); }
    else if (r && r.expires_at) it.expiresAt = Date.parse(r.expires_at);
    const coins = r && +r.coins || 0;
    if (coins > 0) czToast(`Paldies! +${coins} monētas`);
    else if (r && r.legacy) czToast('Paldies!');
    else if (state.testMode) czToast('Paldies! (testa režīmā monētas netiek dotas)');
    else if (r && r.no_coins === 'account_too_new') czToast('Paldies! Monētas par atbildēm — kad kontam būs vismaz 7 dienas.');   // A6
    else if (r && r.no_coins === 'pair_limit') czToast('Paldies! Par šī lietotāja ziņojumiem monētas šonedēļ jau saņemtas.');      // A6
    else czToast(r && r.daily_left === 0 ? 'Paldies! Šodienas monētu limits (100) ir sasniegts.' : 'Paldies!');
    if (r && r.balance != null && typeof garageSetBalance === 'function') garageSetBalance(+r.balance);
  } catch (e) { czToast(reportErrorText(e.code), true); }
}

// Agrākie ierīcē saglabātie ziņojumi: aktīvos vienreiz augšupielādē serverī, tad atslēgu iztīra
async function migrateOldReports() {
  const old = store.get('reports', null);
  if (old == null) return;
  const todo = reportsToMigrate(old);
  let sent = 0;
  for (const r of todo) {
    try { await reportsApi.create(r.type, r.lat, r.lng, r.heading, r.minutes); sent++; }
    catch (e) { if (e.code === 'network' || e.code === 'consent') return; }   // vēlāk mēģinās vēlreiz
  }
  try { localStorage.removeItem(REPORT_OLD_KEY); } catch { /* */ }
  if (sent) { czToast(`Tavi agrākie ziņojumi (${sent}) tagad redzami visiem.`); loadReports(true); }
}
