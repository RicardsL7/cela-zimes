// Ceļa Zīmes — kopīgi ziņojumi uz ceļa (F10). Serveris: supabase/reports.sql.
//
//   • „Ziņot” → report_create (vajag kontu; ja tā nav — izveido anonīmo, kā „Kopā”).
//   • Kartē → report_list redzamajam apgabalam (lasīt var arī bez konta).
//   • Pieskaroties ziņojumam → „Vēl ir” / „Vairs nav” (report_vote) vai savam „Dzēst” (report_delete).
// Ziņotāja identitāte netiek atdota — tikai pazīme mine (vai ziņojums ir mans).
// Bez interneta ziņojums NETIEK saglabāts klusi ierīcē — lietotājs redz kļūdu.

const REPORT_REFRESH_MS = 60000;          // apgabala ziņojumus pārlādē ik minūti
const REPORT_AHEAD_M = 500;               // brīdina, ja ziņojums ir priekšā līdz 500 m
const REPORT_HEADING_TOL = 45;            // ziņojuma virziens sakrīt ar manu ±45°
const REPORT_OLD_KEY = 'cz.reports';      // agrākie ziņojumi (tikai šajā ierīcē)

// Servera kļūdu kodi → saprotams teksts
function reportErrorText(code) {
  switch (String(code || '')) {
    case 'rate_limit':     return 'Pārāk daudz ziņojumu — mēģini vēlāk (līdz 10 stundā).';
    case 'vote_limit':     return 'Pārāk daudz atzīmju — mēģini vēlāk.';
    case 'rate_limit_day': return 'Šodien ziņots pārāk daudz — mēģini rīt (līdz 40 diennaktī).';
    case 'busy':           return 'Serveris pašlaik ir pārslogots — mēģini pēc brīža.';
    case 'bad_location':   return 'Atrašanās vieta izskatās nederīga — ziņojumu nevar pievienot.';
    case 'outside_latvia': return 'Šajā vietā ziņot pagaidām nevar.';     // serveris pirms global-1-anywhere.sql (K4)
    case 'police_not_allowed': return 'Šajā valstī ziņojumi par policiju netiek pieņemti.';   // V3: serveris (Nr. 54) — policija tikai atļautās valstīs
    case 'own_report':     return 'Par savu ziņojumu balsot nevar.';
    case 'not_found':      return 'Šis ziņojums vairs nav aktīvs.';
    case 'bad_type':       return 'Šādu notikumu nevar ziņot.';
    case 'no_location':    return 'Atrašanās vieta nav zināma — ziņojumu nevar pievienot.';
    case 'consent':        return 'Vispirms jāpiekrīt lietošanas noteikumiem.';
    case 'network':        return 'Nav savienojuma — ziņojums netika nosūtīts. Mēģini vēlreiz.';
    case 'no_server':      return 'Serveris nav pieejams.';
    // v124: confirmations, coins and the Garage (supabase/coins-1.sql)
    case 'already_answered': return 'Uz šo jautājumu tu jau atbildēji.';
    case 'not_nearby':     return 'Atbildēt var tikai, braucot garām šai vietai.';
    case 'not_driving':    return 'Atbildēt var tikai braucot.';
    // A4 (Nr. 50): atbilde tikai stāvot, pēc garāmbraukšanas
    case 'not_stopped':    return 'Atbildēt var tikai stāvot — pēc brauciena.';
    case 'not_passed':     return 'Atbildēt var tikai par ziņojumu, kuram pabrauci garām.';
    case 'too_late':       return 'Atbildēt var stundas laikā pēc garāmbraukšanas.';
    case 'wrong_direction': return 'Tu brauc citā virzienā — atbilde netika ieskaitīta.';
    case 'poor_gps':       return 'Pārāk neprecīzs GPS — atbilde netika ieskaitīta.';
    case 'gps_suspect':    return 'Atrašanās vieta izskatās nepareiza — atbilde netika ieskaitīta.';
    case 'not_askable':    return 'Par šo notikumu nejautā.';
    case 'need_account':   return 'Lai pirktu, vajag kontu ar apstiprinātu e-pastu.';
    case 'not_enough':     return 'Nepietiek monētu.';
    case 'already_owned':  return 'Šis tēls tev jau ir.';
    case 'bad_skin':       return 'Šāda tēla nav.';
    case 'not_in_shop':    return 'Šis tēls šodien vairs nav veikalā.';           // dienas veikals (Nr. 49)
    case 'not_owned':      return 'Vispirms šo tēlu jānopērk.';
    case 'no_auth':        return 'Vajag pieslēgties.';
    case 'bad_input':      return 'Nederīgi dati — pieprasījums netika pieņemts.';     // radar_report (Nr. 47)
    default:               return 'Neizdevās — mēģini vēlreiz.';
  }
}

// Servera rinda → notikums kartei (tāds pats formāts kā AlertStore)
function reportFromRow(row) {
  const t = typeof ALERT_TYPES !== 'undefined' ? ALERT_TYPES[row.type] : null;
  return {
    id: 'rep:' + row.id, rid: row.id, type: row.type, lat: +row.lat, lng: +row.lng,
    heading: row.heading == null ? null : +row.heading, source: 'shared',
    title: t ? t.label : row.type, mine: !!row.mine, myVote: row.my_vote || null, still: +row.still_count || 0,
    createdAt: Date.parse(row.created_at), expiresAt: Date.parse(row.expires_at),
    // v124: confidence 0…1; pending — a low-trust author's report waiting for YES answers (hidden on the map,
    // but drivers passing by are still asked about it)
    confidence: row.confidence == null ? null : +row.confidence, pending: !!row.pending,
  };
}

function reportAgo(ms) {
  const m = Math.max(0, Math.round(ms / 60000));
  if (m < 1) return 'tikko';
  if (m < 60) return `pirms ${m} min`;
  const h = Math.floor(m / 60);
  if (h < 48) return `pirms ${h} h` + (m % 60 && h < 3 ? ` ${m % 60} min` : '');
  return `pirms ${Math.floor(h / 24)} dienām`;
}
function reportDur(min) {
  if (min >= 2880) return Math.round(min / 1440) + ' dienas';
  if (min >= 60) return String(Math.round(min / 6) / 10).replace('.', ',') + ' h';   // 60 → 1 h, 90 → 1,5 h
  return min + ' min';
}
// Popup teksts
function reportInfo(it, now = Date.now()) {
  const parts = [(it.mine ? 'Tavs ziņojums · ' : 'Ziņots ') + reportAgo(now - it.createdAt)];
  if (it.still) parts.push(`apstiprināja ${it.still}`);
  if (it.myVote === 'still') parts.push('tu atzīmēji „vēl ir”');
  if (it.myVote === 'gone') parts.push('tu atzīmēji „vairs nav”');
  return parts.join(' · ');
}

// Kartes apgabals pieprasījumam (K4 — jebkur pasaulē): nedaudz plašāks par redzamo, bet ne lielāks par servera robežu
// (report_list: ≤ 3° × 8°) — tālu attālinot, ap ekrāna centru. Pāri antimeridiānam (Fidži) — divi apgabali.
// → [{ min_lat, min_lng, max_lat, max_lng }, …] vai null
const REPORT_BOX_MAX_LAT = 2.97, REPORT_BOX_MAX_LNG = 7.97;   // + režģis (czGridBox) — vēl < 3° × 8°
function reportBBox(b, pad = 0.25) {
  let { s, w, n, e } = b || {};
  if (![s, w, n, e].every(Number.isFinite) || s >= n) return null;
  if (e < w) e += 360;                                   // jau iet pāri antimeridiānam
  const dy = (n - s) * pad, dx = (e - w) * pad;
  s -= dy; n += dy; w -= dx; e += dx;
  if (n - s > REPORT_BOX_MAX_LAT) { const c = (s + n) / 2; s = c - REPORT_BOX_MAX_LAT / 2; n = c + REPORT_BOX_MAX_LAT / 2; }
  if (e - w > REPORT_BOX_MAX_LNG) { const c = (w + e) / 2; w = c - REPORT_BOX_MAX_LNG / 2; e = c + REPORT_BOX_MAX_LNG / 2; }
  s = Math.max(-90, s); n = Math.min(90, n);
  if (s >= n) return null;
  // Audits 21.12 Nr. 1: malas režģī uz āru (~1 km) — serveris neredz precīzu vietu (karte seko braucējam)
  if (typeof czGridBox === 'function') [s, w, n, e] = czGridBox([s, w, n, e]);
  const out = czBboxSplit([s, w, n, e])
    .map(([S, W, N, E]) => ({ min_lat: +S.toFixed(4), min_lng: +W.toFixed(4), max_lat: +N.toFixed(4), max_lng: +E.toFixed(4) }))
    .filter(x => x.max_lng > x.min_lng);
  return out.length ? out : null;
}
// Vai redzamais apgabals ir ielādētajos (lai braucot nepārprasītu katru sekundi)
function reportBoxesCover(boxes, b) {
  if (!boxes || !boxes.length || !b) return false;
  const parts = czBboxSplit([b.s, b.w, b.n, b.e]);
  return parts.every(([S, W, N, E]) => boxes.some(x => S >= x.min_lat && N <= x.max_lat && W >= x.min_lng && E <= x.max_lng));
}

// Agrākie (tikai ierīcē saglabātie) ziņojumi, kurus vēl vērts augšupielādēt: aktīvi, ≥ 5 min atlicis, jaunākie 10
function reportsToMigrate(list, now = Date.now()) {
  return (Array.isArray(list) ? list : [])
    .filter(it => it && it.source === 'user' && it.type && isFinite(it.lat) && isFinite(it.lng) &&
      it.expiresAt && it.expiresAt - now >= 5 * 60000)
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
    .slice(0, 10)
    .map(it => ({ type: it.type, lat: it.lat, lng: it.lng, heading: it.heading == null ? null : Math.round(it.heading),
      minutes: Math.round((it.expiresAt - now) / 60000) }));
}

// PREVIEW / TESTS versija (tools/build-preview.mjs ieliek preview.js, kas uzliek window.CZ_PREVIEW) — tā pati produkcijas
// datubāze, tāpēc: ziņojumi ≤ 2 min, atbildes uz citu ziņojumiem un sava vieta citu kartē serverim netiek sūtītas.
function czIsPreview() { return typeof window !== 'undefined' && window.CZ_PREVIEW === true; }
// Preview ar produkcijas datubāzi: ziņojumi īsi, atbildes nesūta. Preview ar TESTA projektu (tools/build-preview.mjs czPreviewDb →
// CZ_PREVIEW_TESTDB) — viss kā īstajā lietotnē, lai var pārbaudīt arī atbildes un monētas (A4).
function czPreviewProdDb() { return czIsPreview() && window.CZ_PREVIEW_TESTDB !== true; }

class ReportsApi {
  // auth — CzAuth (auth.js): sesija, url un atslēga
  constructor(auth) { this.auth = auth; }
  // anon: true — bez konta pieteikšanās arī tad, ja sesija ir (publiski dati; serveris neredz, kurš konts jautā)
  async _rpc(name, body, { account = false, anon = false } = {}) {
    const a = this.auth;
    if (!a) throw Object.assign(new Error('no_server'), { code: 'no_server' });
    let token = null;
    if (!anon || account) try { token = await a.token({ create: account }); }
    catch (e) { if (account) throw Object.assign(new Error(e.code || 'network'), { code: e.code || 'network' }); }
    if (account && !token) throw Object.assign(new Error('network'), { code: 'network' });
    if (account) a.syncTermsConsent().catch(() => {});
    const headers = { apikey: a.key, 'content-type': 'application/json' };
    if (token) headers.Authorization = 'Bearer ' + token;
    let r;
    try { r = await a.fetch(a.url + '/rest/v1/rpc/' + name, { method: 'POST', headers, body: JSON.stringify(body || {}) }); }
    catch { throw Object.assign(new Error('network'), { code: 'network' }); }
    const t = await r.text(); let j = null; try { j = t ? JSON.parse(t) : null; } catch { /* */ }
    if (!r.ok) {
      const m = j && (j.message || j.error) || '';
      const code = /^[a-z_]+$/.test(m) ? m : (r.status >= 500 ? 'network' : 'error');
      throw Object.assign(new Error(code), { code, status: r.status });
    }
    return j;
  }
  create(type, lat, lng, heading, minutes = null) {
    if (czPreviewProdDb()) minutes = Math.min(minutes || 2, 2);   // PREVIEW / TESTS: ziņojums dzīvo ≤ 2 min — netraucē īstiem lietotājiem
    return this._rpc('report_create', { p_type: type, p_lat: lat, p_lng: lng,
      p_heading: heading == null || !isFinite(heading) ? null : Math.round(heading), p_minutes: minutes }, { account: true });
  }
  async list(bbox) { return ((await this._rpc('report_list', bbox)) || []).map(reportFromRow); }
  vote(rid, vote) { if (czPreviewProdDb()) return Promise.resolve({ preview: true }); return this._rpc('report_vote', { p_id: rid, p_vote: vote }, { account: true }); }
  remove(rid) { return this._rpc('report_delete', { p_id: rid }, { account: true }); }

  // A4: braucot — „pabraucu garām” (bez lietotāja darbības). ev — { lat, lng, heading, speedKmh, accuracy, mock }, ko serveris
  // pārbauda (tuvumā, brauc, virziens). Serveris bez Nr. 50 (404) → { old: true }: tad par ziņojumiem nejautā vispār.
  async pass(rid, ev = {}) {
    if (czPreviewProdDb()) return { ok: true, preview: true };
    const num = v => (v == null || !isFinite(v) ? null : +v);
    try {
      const r = await this._rpc('report_pass', {
        p_id: rid, p_lat: num(ev.lat), p_lng: num(ev.lng), p_heading: num(ev.heading) == null ? null : Math.round(ev.heading),
        p_speed_kmh: num(ev.speedKmh), p_accuracy: num(ev.accuracy), p_mock: !!ev.mock }, { account: true });
      if (r && r.error) throw Object.assign(new Error(r.error), { code: r.error });   // gps_suspect (atgriezts, ne izmests)
      return r;
    } catch (e) {
      if (e.status === 404) return { old: true };
      throw e;
    }
  }
  // Atbilde uz jautājumu (A4: tikai stāvot, pēc garāmbraukšanas; ev — { speedKmh, mock }). Serverim bez report_confirm
  // (monētu SQL nav — 404) — vecais balsojums bez monētām.
  async confirm(rid, answer, ev = {}) {
    if (czPreviewProdDb()) return { coins: 0, preview: true };   // PREVIEW ar produkcijas datubāzi: atbildes nesūta
    const num = v => (v == null || !isFinite(v) ? null : +v);
    try {
      const r = await this._rpc('report_confirm', {
        p_id: rid, p_answer: answer === 'yes' ? 'yes' : 'no', p_lat: num(ev.lat), p_lng: num(ev.lng),
        p_heading: num(ev.heading) == null ? null : Math.round(ev.heading), p_speed_kmh: num(ev.speedKmh),
        p_accuracy: num(ev.accuracy), p_mock: !!ev.mock }, { account: true });
      if (r && r.error) throw Object.assign(new Error(r.error), { code: r.error });   // e.g. gps_suspect (returned, not raised)
      return r;
    } catch (e) {
      if (e.status !== 404) throw e;
      const r = await this.vote(rid, answer === 'yes' ? 'still' : 'gone');
      return Object.assign({ coins: 0, legacy: true }, r);
    }
  }

  // ---- B3: kopienas zīmju pārbaude (tikai stāvot; serveris pārbauda vēlreiz — signs-1-checks.sql) ----
  async signCheck(key, verdict, ev = {}) {
    if (czIsPreview()) return { coins: 0, preview: true };   // PREVIEW: atbildes serverim nesūta
    const num = v => (v == null || !isFinite(v) ? null : +v);
    const r = await this._rpc('sign_check', { p_key: key, p_verdict: verdict, p_lat: num(ev.lat), p_lng: num(ev.lng),
      p_sign_lat: num(ev.signLat), p_sign_lng: num(ev.signLng), p_speed_kmh: num(ev.speedKmh), p_accuracy: num(ev.accuracy),
      p_mock: !!ev.mock, p_safety: !!ev.safety }, { account: true });   // K3: drošības zīme — serveris nekad nepaslēpj
    if (r && r.error) throw Object.assign(new Error(r.error), { code: r.error });
    return r;
  }
  async signCheckList(bbox) { return (await this._rpc('sign_check_list', bbox)) || []; }

  // ---- Coins and the Garage ----
  // Wallet: { balance, earned_today, daily_cap, equipped, can_spend, owned: [...] }.
  // Without a session returns null (no account is created just to look).
  async wallet({ create = false } = {}) {
    if (!create && this.auth && !this.auth.hasSession()) return null;
    return this._rpc('wallet_get', {}, { account: true });
  }
  async skins() { return (await this._rpc('skins_list', {})) || []; }
  buy(skin) { return this._rpc('skin_buy', { p_skin: skin }, { account: true }); }
  // Dienas veikals (supabase/shop-1-daily.sql, Nr. 49). Apskatīt var bez konta (tad bez maka); kontu tikai apskatei neveido.
  // V10: josla — no aptuvenas vietas (serveris, Nr. 55); p_tz vecajam serverim (Nr. 49) un saderībai
  shopGet(tz, loc) {
    const a = { p_tz: tz || null };
    if (loc && isFinite(loc.lat) && isFinite(loc.lng)) { a.p_lat = loc.lat; a.p_lng = loc.lng; }
    return this._rpc('shop_get', a);
  }
  shopBuy(skin, requestId) { return this._rpc('shop_buy', { p_skin: skin, p_request: requestId }, { account: true }); }
  streakCheckin() { return this._rpc('streak_checkin', {}, { account: true }); }
  equip(skin) { return this._rpc('skin_equip', { p_skin: skin || null }, { account: true }); }

  // ---- Other drivers on the map (supabase/coins-2-presence.sql) ----
  presenceUpdate(lat, lng, heading, speedKmh) {
    if (czIsPreview()) return Promise.resolve({ stored: false, shown: false });   // PREVIEW: citiem kartē nerāda
    return this._rpc('presence_update', { p_lat: lat, p_lng: lng,
      p_heading: heading == null || !isFinite(heading) ? null : Math.round(heading), p_speed_kmh: speedKmh }, { account: true });
  }
  presenceClear() { return this._rpc('presence_clear', {}, { account: true }); }
  // A16: only signed in and only while driving — p = { p_lat, p_lng, p_speed_kmh } (my own position and speed).
  // Returns { ok, reason, points: [{ lat, lng, heading, skin, age_s }] }; without an account no request is made.
  async presenceNearby(p) {
    if (!this.auth || !this.auth.hasSession || !this.auth.hasSession()) return { ok: false, reason: 'no_account', points: [] };
    return (await this._rpc('presence_nearby', p)) || { ok: false, reason: 'error', points: [] };
  }
}

// A4 (audits 09.12; īpašnieka lēmumi 10.12.2026): par citu ziņojumiem NEKAD nejautā braucot. Braucot lietotne tikai
// atzīmē, ka pabrauca garām (report_pass — serveris pārbauda vietu, ātrumu, virzienu), bet jautā PĒC brauciena:
// kad mašīna stāv ≥ stopS sekundes vai navigācija pabeigta, ≤ windowMin min pēc garāmbraukšanas, ≤ maxRow jautājumi
// pēc kārtas, viens reizē, starp jautājumiem (kopā ar citiem jautājumiem stāvot, piem. B3 zīmju pārbaudi) ≥ gapS sekundes.
// Robežas — valstu datos (data/countries.js reportAsk), šeit tikai rezerve.
const REPORT_ASK_DEFAULT = { stopS: 120, afterNavEnd: true, windowMin: 60, maxRow: 3, gapS: 120 };
// Kopīgs visiem jautājumiem stāvot (pēdējā jautājuma laiks) — lai divi dažādi jautājumi neparādās viens pēc otra.
const CZ_STOP_ASK = { lastAt: 0 };
function reportAskRules(lat, lng) {
  const c = typeof czCountryAt === 'function' ? czCountryAt(lat, lng) : null;
  const r = c && c.rules ? c.rules : (typeof czCountryRules === 'function' ? czCountryRules(null) : null);
  return Object.assign({}, REPORT_ASK_DEFAULT, r && r.reportAsk);
}

// Garāmbraukšana: vai šo ziņojumu tagad atzīmēt kā „pabraucu garām”. '' — atzīmēt, citādi iemesls (testiem).
//   a   — { it, dist } no nextAlertAhead() (dist — metri uz priekšu pa manu ceļu)
//   ctx — { passed: Set (jau atzīmētie), speedKmh }
function reportPassBlock(a, ctx) {
  if (!a || !a.it || a.it.source !== 'shared') return 'none';
  const it = a.it, cfg = typeof REPORT_TYPE_CONFIG !== 'undefined' ? REPORT_TYPE_CONFIG[it.type] : null;
  if (!cfg || !cfg.ask) return 'type';
  if (it.mine) return 'mine';
  if (it.myVote) return 'voted';
  if (ctx.passed && ctx.passed.has(it.id)) return 'passed';
  if (a.dist > cfg.askDistance || a.dist < 40) return 'distance';
  if (!(ctx.speedKmh >= 5)) return 'speed';
  return '';
}

// Jautājums pēc brauciena: { item } — par ko jautāt tagad, vai { reason } — kāpēc ne.
//   queue — [{ it, at }] garāmbrauktie ziņojumi (serveris atzīmi pieņēma), at — garāmbraukšanas laiks (ms)
//   ctx   — { now, speedKmh, stoppedSince (ms vai 0), navEndedAt (ms vai 0), lastAskAt (ms, kopīgs), askedInRow, busy, rules }
function reportAskPick(queue, ctx) {
  const R = Object.assign({}, REPORT_ASK_DEFAULT, ctx.rules), now = ctx.now;
  if (ctx.busy) return { reason: 'busy' };
  if (ctx.speedKmh != null && ctx.speedKmh > 3) return { reason: 'moving' };
  const stopped = ctx.stoppedSince && now - ctx.stoppedSince >= R.stopS * 1000;
  const navDone = R.afterNavEnd && ctx.navEndedAt && ctx.navEndedAt <= now;
  if (!stopped && !navDone) return { reason: 'not_stopped' };
  if (ctx.lastAskAt && now - ctx.lastAskAt < R.gapS * 1000) return { reason: 'gap' };
  if ((ctx.askedInRow || 0) >= R.maxRow) return { reason: 'row' };
  const ok = (queue || []).filter(q => q && q.it && !q.it.myVote && now - q.at <= R.windowMin * 60000 && !(q.it.expiresAt && q.it.expiresAt <= now));
  if (!ok.length) return { reason: 'none' };
  return { item: ok.reduce((a, b) => (b.at > a.at ? b : a)) };            // jaunākais
}
// Rinda: tikai ≤ windowMin vecie un neatbildētie (pārējos izmet)
function reportAskPrune(queue, now, rules) {
  const R = Object.assign({}, REPORT_ASK_DEFAULT, rules);
  return (queue || []).filter(q => q && q.it && !q.it.myVote && now - q.at <= R.windowMin * 60000);
}

if (typeof module !== 'undefined') {
  module.exports = { ReportsApi, reportPassBlock, reportAskPick, reportAskPrune, reportAskRules, REPORT_ASK_DEFAULT, CZ_STOP_ASK, reportErrorText, reportFromRow, reportInfo, reportBBox, reportBoxesCover, reportsToMigrate, reportAgo, reportDur };
}
