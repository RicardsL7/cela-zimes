// Ceļa Zīmes — darba laiki (23.12.2026, darba laiki 1. posms): vienīgā vieta, kur tiek vērtēts OSM opening_hours.
//
// Vērtē bibliotēka opening_hours.js (vendor/opening_hours-3.16.0.js, LGPL-3.0-only, nemainīta; tools/build-opening-hours.mjs),
// kas ielādējas vēlāk (lazy.js, data-init="czHoursLibReady"). Līdz tam statusu nav (izņemot „24/7”) — nevis vecais parseris.
// times.js parseCondition paliek zīmju laikiem (ierobežojumi), šis to neaizstāj.
//
// Galvenie noteikumi:
//   • VIETAS laika josla (czTzAt pēc koordinātām), nevis telefona. Bibliotēka strādā ar ierīces Date, tāpēc tai padodam
//     „sienas pulksteni” vietā un pārbaudām, ka tas ierīcē pastāv (vasaras laika maiņas nakts) — ja nē, null.
//   • null = nedrošs → neko nerāda: komentārs ("…"), unknown, atvērtas beigas (18:00+), SH (skolu brīvdienas — dati nepilni),
//     PH valstī bez svētku datiem vai reģionālu svētku valstī bez reģiona, kļūdains pieraksts, nakts daļa, ko „;” pārraksta.
//   • Ierašanās laiks: hoursAt(oh, { at }) — jebkuram brīdim; hoursArrival — maršruta kartītei (2. posms, pēc ETA).
// API: hoursAt(oh, {lat, lng, cc, state, at, checkDate}) → null | { state, until, next, allDay, stale, zone }
//      hoursLabel(r, at) → { state, text } (latviski; i18n.js tulko)   hoursStatus(oh, place, at) → { state, text } | null
const HOURS_CLOSING_MIN = 30, HOURS_OPENING_MIN = 60;      // „Slēdzas pēc …” ≤ 30 min, „Atver pēc …” ≤ 60 min
const HOURS_HORIZON_MS = 8 * 864e5;                        // nākamā maiņa — ne tālāk par 8 dienām
const HOURS_STALE_MONTHS = 24;                             // check_date vecāks → statuss bez krāsas
// Valstis, kurām bibliotēkā ir valsts svētki (PH). Iegūts no opening_hours 3.16.0 holiday definitions (bez ad, al, li — tām PH nav).
const HOURS_PH_CC = new Set([
  'ar', 'at', 'au', 'be', 'bg', 'br', 'by', 'ca', 'ch', 'ci', 'cn', 'cz', 'de', 'dk', 'ee', 'es', 'fi', 'fr', 'gb', 'ge',
  'gg', 'gi', 'gr', 'hr', 'hu', 'ie', 'im', 'it', 'je', 'jp', 'lt', 'lu', 'lv', 'mc', 'md', 'mt', 'mx', 'na', 'nf', 'nl',
  'no', 'nz', 'pl', 'pm', 'pt', 'ro', 'rs', 'ru', 'se', 'si', 'sj', 'sk', 'sm', 'ua', 'us', 'vn', 'xa', 'za']);
// Valstis ar reģionāliem svētkiem (bibliotēkā — pa štatiem / zemēm): bez reģiona PH nav drošs (piem. Bavārijā Fronleichnam)
const HOURS_PH_REGIONAL = new Set(['au', 'br', 'ca', 'ch', 'cn', 'de', 'es', 'fr', 'gb', 'ru', 'us']);
const HOURS_MAX = 500;
const hoursCache = new Map();                              // pieraksts+valsts+reģions(+vieta saulei) → bibliotēkas objekts | null
const hoursWallFmt = new Map();
const hoursListeners = [];

// Ierīces laika josla (bibliotēka un suncalc strādā ar to)
function hoursDeviceZone() { try { return new Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch { return ''; } }
// „Tagad” darba laikiem. Tikai PREVIEW būvējumā (tools/build-preview.mjs, ?cz_now=…) laiku var pārbīdīt testēšanai; growlab.cc — vienmēr īstais.
function hoursNow() {
  const w = typeof window !== 'undefined' ? window : null;
  return w && w.CZ_PREVIEW === true && typeof w.czPreviewNow === 'function' ? w.czPreviewNow() : Date.now();
}
function hoursLib() { return typeof opening_hours === 'function' ? opening_hours : null; }
// lazy.js izsauc, kad bibliotēka ielādēta — saraksti pārzīmē statusu
function czHoursLibReady() { for (const fn of hoursListeners.splice(0)) { try { fn(); } catch (e) { console.error('[hours]', e); } } }
function hoursOnReady(fn) { if (hoursLib()) return false; hoursListeners.push(fn); return true; }

// ---------- Laika josla un „sienas pulkstenis” ----------
function hoursZone(lat, lng, cc) {
  if (typeof tzlookup !== 'function') return cc === 'lv' ? 'Europe/Riga' : null;    // czTzAt bez tz-lookup klusi dotu Rīgu
  try { return typeof czTzAt === 'function' ? czTzAt(lat, lng) : tzlookup(lat, lng); } catch { return null; }
}
function hoursWall(ms, zone) {
  let f = hoursWallFmt.get(zone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
    hoursWallFmt.set(zone, f);
  }
  const p = {}; for (const x of f.formatToParts(new Date(ms))) p[x.type] = x.value;
  return { y: +p.year, mo: +p.month, d: +p.day, h: +p.hour % 24, mi: +p.minute, s: +p.second };
}
const hoursSame = (a, b) => a.y === b.y && a.mo === b.mo && a.d === b.d && a.h === b.h && a.mi === b.mi;
// Sienas pulkstenis → ierīces Date ar tiem pašiem skaitļiem (bibliotēkai). Ierīcē neeksistē (vasaras laika lēciens) → null.
function hoursToDevice(w) {
  const L = new Date(w.y, w.mo - 1, w.d, w.h, w.mi, 0, 0);
  return L.getFullYear() === w.y && L.getMonth() === w.mo - 1 && L.getDate() === w.d && L.getHours() === w.h && L.getMinutes() === w.mi ? L : null;
}
const hoursFromDevice = L => ({ y: L.getFullYear(), mo: L.getMonth() + 1, d: L.getDate(), h: L.getHours(), mi: L.getMinutes(), s: 0 });
// Sienas pulkstenis vietā → īstais brīdis (ms). Neeksistē vai divdomīgs (rudens stunda divreiz) → null.
function hoursFromWall(w, zone) {
  const guess = Date.UTC(w.y, w.mo - 1, w.d, w.h, w.mi);
  const off = t => { const x = hoursWall(t, zone); return Date.UTC(x.y, x.mo - 1, x.d, x.h, x.mi, x.s) - Math.floor(t / 1000) * 1000; };
  const cands = [...new Set([guess - off(guess - 12 * 36e5), guess - off(guess + 12 * 36e5)])].filter(t => hoursSame(hoursWall(t, zone), w));
  return cands.length === 1 ? cands[0] : null;
}

// ---------- Bibliotēkas objekts (kešā) ----------
function hoursParse(oh, cc, state, lat, lng) {
  const Lib = hoursLib();
  if (!Lib) return null;
  const sun = /sunrise|sunset|dawn|dusk/.test(oh);
  const key = cc + '|' + (state || '') + '|' + (sun ? lat.toFixed(1) + ',' + lng.toFixed(1) : '') + '|' + oh;
  if (hoursCache.has(key)) { const v = hoursCache.get(key); hoursCache.delete(key); hoursCache.set(key, v); return v; }
  let v = null;
  const err = console.error; console.error = () => {};    // bibliotēka kļūdu arī izdrukā — mums tā ir tikai „nedrošs”
  try { v = new Lib(oh, { lat: String(lat), lon: String(lng), address: { country_code: cc, state: state || '' } }, { mode: 0, tag_key: 'opening_hours', locale: 'en' }); }
  catch { v = null; } finally { console.error = err; }
  hoursCache.set(key, v);
  if (hoursCache.size > HOURS_MAX) hoursCache.delete(hoursCache.keys().next().value);
  return v;
}
// Pēc specifikācijas vēlāks „;” noteikums pārraksta VISU savu dienu, arī iepriekšējās dienas nakts daļu pēc 00:00:
// „Mo-Su 11:00-02:00; Su 12:00-22:00” — svētdien 01:00 būtu „slēgts”, lai gan kartētājs gandrīz noteikti domāja „atvērts”.
// Bibliotēka par to brīdina ne vienmēr, tāpēc pēc paša pieraksta: ja intervāls iet pāri pusnaktij un aiz tā noteikuma ir vēl
// kāds „;” noteikums — nakts logā (00:00 … vēlākās nakts beigas) un tad, ja maiņa ir tieši 00:00, statusu nerādām.
// Ja vēlākie noteikumi ir tikai svētkiem („PH off”) — tikai svētku dienās (citādi neko nepārraksta).
const hoursNightCache = new Map();
function hoursNight(oh) {
  if (hoursNightCache.has(oh)) return hoursNightCache.get(oh);
  const rules = oh.split(';').map(x => x.trim()).filter(Boolean);
  let end = 0, phOnly = true;
  rules.forEach((r, i) => {
    if (i === rules.length - 1) return;
    let e = 0;
    for (const m of r.matchAll(/(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})/g)) {
      const a = +m[1] * 60 + +m[2], b = +m[3] * 60 + +m[4];
      if ((b <= a && b > 0) || b > 1440) e = Math.max(e, b % 1440);     // „17:00-00:00” — līdz pusnaktij, nav nakts
    }
    if (!e) return;
    end = Math.max(end, e);
    if (!rules.slice(i + 1).every(x => /^PH(\s|$)/.test(x))) phOnly = false;      // „PH off” — jā; „PH,Su off” — nē
  });
  const v = end ? { end, phOnly } : null;
  hoursNightCache.set(oh, v);
  if (hoursNightCache.size > HOURS_MAX) hoursNightCache.delete(hoursNightCache.keys().next().value);
  return v;
}
// Vai šī diena (vietas sienas pulksteņa datums) vietas valstī ir svētku diena (bibliotēkas dati); back — arī iepriekšējā diena
function hoursIsPH(cc, state, lat, lng, w, back) {
  const probe = hoursParse('PH', cc, state, lat, lng);
  if (!probe) return false;
  for (let i = 0; i <= (back ? 1 : 0); i++) if (probe.getState(new Date(w.y, w.mo - 1, w.d - i, 12, 0, 0, 0))) return true;
  return false;
}
function hoursCheckStale(checkDate, atMs) {
  const m = /^(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?$/.exec(String(checkDate || '').trim());
  if (!m) return false;
  const t = Date.UTC(+m[1], (+m[2] || 12) - 1, +m[3] || 28);
  const lim = new Date(atMs); lim.setUTCMonth(lim.getUTCMonth() - HOURS_STALE_MONTHS);
  return t < lim.getTime();
}

// ---------- Galvenā funkcija ----------
function hoursAt(oh, opt = {}) {
  if (typeof oh !== 'string') return null;
  const v = oh.trim();
  const atMs = opt.at == null ? Date.now() : +opt.at;
  if (!v || !Number.isFinite(atMs)) return null;
  const stale = hoursCheckStale(opt.checkDate, atMs), checked = stale ? String(opt.checkDate).slice(0, 4) : '';
  if (/^24\/7$/.test(v)) return { state: 'open', until: null, next: null, allDay: true, stale, checked, zone: null };
  if (/"/.test(v) || /\bSH\b/.test(v) || /\bunknown\b/i.test(v)) return null;
  const cc = String(opt.cc || '').toLowerCase(), lat = +opt.lat, lng = +opt.lng;
  if (!cc || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (/\bPH\b/.test(v) && (!HOURS_PH_CC.has(cc) || (HOURS_PH_REGIONAL.has(cc) && !opt.state))) return null;
  const zone = opt.zone || hoursZone(lat, lng, cc);
  if (!zone) return null;
  // Saullēkts / saulriets: suncalc dod īstu brīdi ierīces laikā, ko nevar pārbīdīt kā sienas pulksteni — tikai, ja joslas sakrīt
  if (/sunrise|sunset|dawn|dusk/.test(v) && zone !== hoursDeviceZone()) return null;
  const obj = hoursParse(v, cc, opt.state, lat, lng);
  if (!obj) return null;
  const err = console.error; console.error = () => {};
  try {
    const wAt = hoursWall(atMs, zone), L = hoursToDevice(wAt);
    if (!L) return null;
    if (obj.getUnknown(L)) return null;
    const open = !!obj.getState(L), mins = w => w.h * 60 + w.mi;
    // Svētki: pieraksts bez PH svētku dienā — nav zināms, vai strādā (specifikācija saka „kā parasti”, bet bieži slēgts)
    const phRule = /\bPH\b/.test(v), phKnown = HOURS_PH_CC.has(cc);
    if (!phRule && phKnown && hoursIsPH(cc, opt.state, lat, lng, wAt)) return null;
    const night = hoursNight(v);
    const nightApplies = night && (!night.phOnly || (phKnown && hoursIsPH(cc, opt.state, lat, lng, wAt, true)));
    if (nightApplies && mins(wAt) < night.end) return null;
    const limit = new Date(L.getTime() + HOURS_HORIZON_MS), nd = obj.getNextChange(L, limit);
    // Ierīces vasaras laika maiņa līdz nākamajai maiņai, un vietas nobīde ≠ ierīces nobīdei: bibliotēka var izlaist stundu → nerādām
    // (salīdzina nobīdes, ne nosaukumus: Viļņa / Tallina ar ierīci Rīgā — tās pašas maiņas, nekas nav jāslēpj)
    const endD = nd || limit, zOff = t => { const w = hoursWall(t, zone); return Math.round((Date.UTC(w.y, w.mo - 1, w.d, w.h, w.mi) - Math.floor(t / 60000) * 60000) / 60000); };
    if (L.getTimezoneOffset() !== endD.getTimezoneOffset() && (zOff(atMs) !== -L.getTimezoneOffset() || zOff(endD.getTime()) !== -endD.getTimezoneOffset())) return null;
    let next = null;
    if (nd) {
      const nw = hoursFromDevice(nd);
      next = hoursFromWall(nw, zone);
      if (next == null || next <= atMs || obj.getUnknown(nd)) return null;
      if (night && mins(nw) === 0 && (!night.phOnly || (phKnown && hoursIsPH(cc, opt.state, lat, lng, nw, true)))) return null;
      // Maiņa svētku dienā, pierakstā PH nav: atvērts — nav zināms, līdz kuram laikam → nerādām; slēgts — „Slēgts” bez atvēršanas laika
      if (!phRule && phKnown && hoursIsPH(cc, opt.state, lat, lng, nw)) {
        if (open) return null;
        return Object.assign({ state: 'closed', until: null, next: null, allDay: false }, { stale, checked, zone });
      }
      // Pārbaude abos virzienos: minūti pirms maiņas — vecais stāvoklis, maiņā — jaunais
      const before = hoursToDevice(hoursWall(next - 60000, zone)), at = hoursToDevice(hoursWall(next, zone));
      if (!before || !at || !!obj.getState(before) !== open || !!obj.getState(at) === open) return null;
    }
    const base = { stale, checked, zone };
    if (open) {
      if (next == null) return Object.assign({ state: 'open', until: null, next: null, allDay: true }, base);
      return Object.assign({ state: next - atMs <= HOURS_CLOSING_MIN * 60000 ? 'closing' : 'open', until: next, next, allDay: false }, base);
    }
    if (next == null) return Object.assign({ state: 'closed', until: null, next: null, allDay: false }, base);
    return Object.assign({ state: next - atMs <= HOURS_OPENING_MIN * 60000 ? 'opening' : 'closed', until: null, next, allDay: false }, base);
  } catch (e) {
    // Bibliotēkas kļūdas ir virknes („nedrošs”); mūsu pašu koda kļūdas — kļūdu žurnālā (errlog.js), lai nepaliek nepamanītas
    if ((e instanceof TypeError || e instanceof ReferenceError) && typeof czReportError === 'function') czReportError(e, 'hoursAt');
    return null;
  } finally { console.error = err; }
}

// ---------- Teksts (latviski; i18n.js tulko pēc vārdnīcas — katrai dienai savs teksts, lai tulkojumā pareizs locījums) ----------
const HOURS_UNTIL_DAY = [hm => `Atvērts līdz svētdien ${hm}`, hm => `Atvērts līdz pirmdien ${hm}`, hm => `Atvērts līdz otrdien ${hm}`,
  hm => `Atvērts līdz trešdien ${hm}`, hm => `Atvērts līdz ceturtdien ${hm}`, hm => `Atvērts līdz piektdien ${hm}`, hm => `Atvērts līdz sestdien ${hm}`];
const HOURS_OPENS_DAY = [hm => `Slēgts · atver svētdien ${hm}`, hm => `Slēgts · atver pirmdien ${hm}`, hm => `Slēgts · atver otrdien ${hm}`,
  hm => `Slēgts · atver trešdien ${hm}`, hm => `Slēgts · atver ceturtdien ${hm}`, hm => `Slēgts · atver piektdien ${hm}`, hm => `Slēgts · atver sestdien ${hm}`];
const hoursHm = w => String(w.h).padStart(2, '0') + ':' + String(w.mi).padStart(2, '0');
const hoursDayNo = w => Math.round(Date.UTC(w.y, w.mo - 1, w.d) / 864e5);
const hoursDm = w => String(w.d).padStart(2, '0') + '.' + String(w.mo).padStart(2, '0') + '.';
// Kad (vietas laikā): { k: 'today' | 'tomorrow' | 'day' | 'date', hm, dow, dm }. „Līdz” pusnaktij — iepriekšējās dienas 24:00
// („līdz 24:00”, „līdz piektdien 24:00”); atver pusnaktī — „rīt 00:00”. Nedēļas diena tikai 2–6 dienu attālumā, tālāk — datums.
// Pulksteņa formāts kā ierašanās laikam (units.js czClock — lietotnes valoda + ierīces reģions): 12 h lokālē (en-US) „09:00 PM”,
// citādi „21:00” / „24:00” bez izmaiņām. Laiks jau ir vietas joslā — formatē kā UTC sienas pulksteni.
function hoursH12() {
  const L = typeof czLoc === 'function' ? czLoc() : undefined;
  if (!L) return false;
  try { return new Intl.DateTimeFormat(L, { hour: 'numeric' }).resolvedOptions().hour12 === true; } catch { return false; }
}
function hoursClockFmt(hm) {
  if (!hoursH12()) return hm;
  const [h, m] = String(hm).split(':').map(Number);
  try { return new Date(Date.UTC(2000, 0, 1, h % 24, m)).toLocaleTimeString(czLoc(), { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' }); } catch { return hm; }
}
function hoursWhen(t, atMs, zone, until) {
  const a = hoursWall(atMs, zone);
  let b = hoursWall(t, zone), hm = hoursHm(b);
  if (until && b.h === 0 && b.mi === 0) { b = hoursWall(t - 36e5, zone); hm = '24:00'; }
  hm = hoursClockFmt(hm);
  const dd = hoursDayNo(b) - hoursDayNo(a);
  if (dd <= 0) return { k: 'today', hm };
  if (dd === 1) return { k: 'tomorrow', hm };
  if (dd <= 6) return { k: 'day', hm, dow: new Date(Date.UTC(b.y, b.mo - 1, b.d)).getUTCDay() };
  return { k: 'date', hm, dm: hoursDm(b) };
}
function hoursLabel(r, at) {
  if (!r) return null;
  const atMs = at == null ? Date.now() : +at, zone = r.zone || 'Europe/Riga';
  const min = t => Math.max(1, Math.ceil((t - atMs) / 60000));
  if (r.state === 'open') {
    if (r.allDay) return { state: 'open', text: 'Atvērts visu diennakti' };
    const w = hoursWhen(r.until, atMs, zone, true);
    return { state: 'open', text: w.k === 'today' ? `Atvērts līdz ${w.hm}` : w.k === 'tomorrow' ? `Atvērts līdz rīt ${w.hm}`
      : w.k === 'day' ? HOURS_UNTIL_DAY[w.dow](w.hm) : `Atvērts līdz ${w.dm} ${w.hm}` };
  }
  if (r.state === 'closing') return { state: 'closing', text: `Slēdzas pēc ${min(r.until)} min` };
  if (r.state === 'opening') return { state: 'opening', text: `Atver pēc ${min(r.next)} min` };
  if (!r.next) return { state: 'closed', text: 'Slēgts' };
  const w = hoursWhen(r.next, atMs, zone, false);
  return { state: 'closed', text: w.k === 'today' ? `Slēgts · atver ${w.hm}` : w.k === 'tomorrow' ? `Slēgts · atver rīt ${w.hm}`
    : w.k === 'day' ? HOURS_OPENS_DAY[w.dow](w.hm) : `Slēgts · atver ${w.dm} ${w.hm}` };
}
// Vietai (p.oh, p.lat, p.lng, p.chk) — statuss un teksts vai null (nerādīt neko)
function hoursStatus(oh, p, at) {
  if (!oh || !p) return null;
  const c = typeof czCountryAt === 'function' ? czCountryAt(p.lat, p.lng) : null;
  const r = hoursAt(oh, { lat: p.lat, lng: p.lng, cc: c && c.code, state: p.region, at, checkDate: p.chk });
  const l = hoursLabel(r, at);
  return l ? Object.assign(l, { stale: !!r.stale, checked: r.checked || '' }) : null;
}

// ---------- 2. posms (26.12.2026): ierašanās brīdis — maršruta kartītei pirms „Sākt” ----------
// Brīdina tikai par to, kas ierodoties ir slikti; viss kārtībā vai nedrošs → null (neko nerāda).
//   tight  — „var nepaspēt”: ierašanās no 15 min pirms līdz 5 min pēc slēgšanas (nesimetriski, lai nepārklājas ar „slēgts”)
//   closed — ierodoties slēgts (slēdzas pirms ierašanās vai visu dienu slēgts); next — kad atvērs (ja zināms)
//   opens  — ierodoties vēl slēgts, atver tajā pašā dienā (vietas laikā) vēlāk
// Abi brīži vērtēti VIETAS laika joslā (hoursAt); now / eta — ms (eta = tagad + maršruta laiks ar sastrēgumiem).
const HOURS_TIGHT_BEFORE_MIN = 15, HOURS_TIGHT_AFTER_MIN = 5, HOURS_REOPEN_SOON_MIN = 180;
function hoursArrival(oh, p, nowMs, etaMs) {
  if (!oh || !p || !Number.isFinite(+nowMs) || !Number.isFinite(+etaMs) || +etaMs < +nowMs) return null;
  const c = typeof czCountryAt === 'function' ? czCountryAt(p.lat, p.lng) : null;
  const opt = { lat: p.lat, lng: p.lng, cc: c && c.code, state: p.region, checkDate: p.chk };
  const at = t => hoursAt(oh, Object.assign({ at: t }, opt)), isOpen = r => r && (r.state === 'open' || r.state === 'closing');
  // Ierašanās — veselā minūtē (kā rāda): 21:05:30 un 21:05:00 ir viens un tas pats „ieradīsies 21:05”
  const now = +nowMs, eta = Math.max(now, Math.floor(+etaMs / 60000) * 60000), rEta = at(eta);
  if (!rEta || !rEta.zone) return null;                       // nedrošs vai 24/7 (zone null — vienmēr atvērts)
  const base = { eta, now, zone: rEta.zone, stale: !!rEta.stale, checked: rEta.checked || '', atEta: rEta };
  const day = t => hoursDayNo(hoursWall(t, rEta.zone));
  if (isOpen(rEta)) {
    if (rEta.until == null || rEta.until - eta > HOURS_TIGHT_BEFORE_MIN * 60000) return null;
    return Object.assign({ kind: 'tight', close: rEta.until, next: null }, base);
  }
  // Slēgts ierodoties. Slēdza ≤ 5 min pirms ierašanās → „var nepaspēt” (arī ja brauciena sākumā vēl nebija atvērts)
  // (vērtē minūti pirms robežas: slēgšanas brīdī pašā jau „slēgts”)
  const lim = eta - HOURS_TIGHT_AFTER_MIN * 60000, probe = Math.max(now, lim - 60000), rT = probe < eta ? at(probe) : null;
  if (isOpen(rT) && rT.until != null && rT.until >= lim && rT.until <= eta) return Object.assign({ kind: 'tight', close: rT.until, next: null }, base);
  const opensSameDay = rEta.next != null && day(rEta.next) === day(eta);
  // Drīz atkal atver (≤ 3 h, tā pati diena — piem. pusdienu pārtraukums) → „atver 13:00” noderīgāk nekā „slēdzas 12:00”
  if (opensSameDay && rEta.next - eta <= HOURS_REOPEN_SOON_MIN * 60000) return Object.assign({ kind: 'opens', close: null, next: rEta.next }, base);
  // Slēdzas brauciena laikā un līdz ierašanās brīdim vairs neatver (tas pats slēgtais posms, tā pati diena) → „bet slēdzas …”
  const rNow = at(now);
  if (isOpen(rNow) && rNow.until != null && rNow.until <= eta && day(rNow.until) === day(eta)) {
    const rClose = at(rNow.until);
    if (rClose && !isOpen(rClose) && rClose.next === rEta.next) return Object.assign({ kind: 'closed', close: rNow.until, next: rEta.next }, base);
  }
  if (opensSameDay) return Object.assign({ kind: 'opens', close: null, next: rEta.next }, base);
  return Object.assign({ kind: 'closed', close: null, next: rEta.next }, base);
}
// → { kind, text, sub, local, stale, checked, close, next } (latviski; i18n.js tulko). Laiki vietas joslā; local — vietā pulkstenis rāda citu laiku nekā
// telefonā (UI piebilst „vietējais laiks”; Helsinki no Rīgas — nē, Berlīne — jā).
// sub — kad atvērs (tas pats teksts kā sarakstā, skatīts no tagad), tikai „slēgts” gadījumā.
function hoursArrivalLabel(a) {
  if (!a) return null;
  const hm = (t, until) => hoursWhen(t, t, a.zone, until).hm, eta = hm(a.eta, false);
  const dz = hoursDeviceZone() || a.zone, local = hoursHm(hoursWall(a.eta, dz)) !== hoursHm(hoursWall(a.eta, a.zone)), x = { stale: a.stale, checked: a.checked, close: a.close, next: a.next };
  if (a.kind === 'tight') return Object.assign({ kind: 'tight', text: `Var nepaspēt: ieradīsies ${eta}, slēdzas ${hm(a.close, true)}`, sub: '', local }, x);
  if (a.kind === 'opens') return Object.assign({ kind: 'opens', text: `Ieradīsies ${eta}, atver ${hm(a.next, false)}`, sub: '', local }, x);
  // Kad atvērs — skatīts no TAGAD (cilvēks lasa tagad): „Slēgts · atver rīt 08:00”; bez „pēc N min”
  const later = a.next != null ? hoursLabel({ state: 'closed', next: a.next, zone: a.zone }, a.now) : null;
  return Object.assign({ kind: 'closed', text: a.close != null ? `Ieradīsies ${eta}, bet slēdzas ${hm(a.close, true)}` : `Ieradīsies ${eta} — slēgts`,
    sub: later ? later.text : '', local }, x);
}

// ---------- 3. posms (26.12.2026): navigācijas laikā un ierodoties ----------
// Klusa rindiņa pie ierašanās laika (apakšējā joslā). Teksti bez ierašanās minūtes (to jau rāda josla), lai rindiņa nemainās ik minūti.
function hoursNavLabel(a) {
  if (!a) return null;
  const hm = (t, until) => hoursWhen(t, t, a.zone, until).hm;
  const text = a.kind === 'tight' ? `Var nepaspēt — slēdzas ${hm(a.close, true)}`
    : a.kind === 'opens' ? `Vēl slēgts — atver ${hm(a.next, false)}`
    : a.close != null ? `Slēgts no ${hm(a.close, true)}` : 'Ierodoties būs slēgts';
  const dz = hoursDeviceZone() || a.zone;
  // Atslēga — tas, kas rādīts: „slēgts” paliek „slēgts” (arī ja pēc slēgšanas teksts „Slēgts no 21:00” kļūtu par „Ierodoties būs slēgts”)
  return { kind: a.kind, text, stale: a.stale, checked: a.checked, local: hoursHm(hoursWall(a.eta, dz)) !== hoursHm(hoursWall(a.eta, a.zone)),
    key: [a.kind, a.kind === 'tight' ? a.close : a.kind === 'opens' ? a.next : '', a.stale].join('|') };
}
// Histerēze (plāns, 23.12.): pārrēķina tikai, ja ierašanās brīdis pārbīdījies > 2 min; rindiņa mainās tikai kategorijas maiņā,
// ne biežāk kā reizi 5 min un ne pirmo minūti pēc maršruta pārrēķina (tad ETA vēl lēkā). Pirmā vērtība (navigācijas sākumā) — uzreiz.
// mem — iepriekšējais stāvoklis (null navigācijas sākumā); evalAt(etaMs) → hoursNavLabel | null; rerouteAgeMs — cik sen pārrēķināts
// maršruts (Infinity — nav). → { mem, changed }
const HOURS_NAV_ETA_MS = 2 * 60000, HOURS_NAV_HOLD_MS = 5 * 60000, HOURS_NAV_REROUTE_MS = 60000;
function hoursNavStep(mem, evalAt, nowMs, etaMs, rerouteAgeMs) {
  const now = +nowMs, eta = +etaMs;
  if (!mem) { const l = evalAt(eta); return { mem: { shown: l, key: l ? l.key : '', since: now, etaAt: eta, pending: false }, changed: true }; }
  const m = Object.assign({}, mem);
  const moved = m.etaAt == null || Math.abs(eta - m.etaAt) > HOURS_NAV_ETA_MS;
  const holdOver = now - m.since >= HOURS_NAV_HOLD_MS, afterReroute = +rerouteAgeMs >= 0 && +rerouteAgeMs < HOURS_NAV_REROUTE_MS;
  if (!moved && !(m.pending && holdOver)) return { mem: m, changed: false };
  if (afterReroute) return { mem: m, changed: false };          // ETA pēc pārrēķina vēl nostabilizējas — vēlāk
  const l = evalAt(eta), key = l ? l.key : '';
  m.etaAt = eta;
  if (key === m.key) { m.pending = false; return { mem: m, changed: false }; }
  if (!holdOver) { m.pending = true; return { mem: m, changed: false }; }   // turas vēl < 5 min — gaida
  Object.assign(m, { shown: l, key, since: now, pending: false });
  return { mem: m, changed: true };
}
// Ierodoties („Esi klāt!”): slēdzas ≤ 30 min — „Slēdzas pēc 15 min (21:00)”; slēdza pēdējās 15 min (ceļā bija „var nepaspēt”) —
// „Slēgts no 21:00”; drīz atver (≤ 60 min) — „Atver pēc 50 min”; citādi nekā. → { kind: 'closing' | 'closed' | 'opening', text } | null
const HOURS_ARRIVE_JUST_MIN = 15;
function hoursArriveNote(oh, p, nowMs) {
  if (!oh || !p) return null;
  const c = typeof czCountryAt === 'function' ? czCountryAt(p.lat, p.lng) : null, now = +nowMs;
  const at = t => hoursAt(oh, { lat: p.lat, lng: p.lng, cc: c && c.code, state: p.region, checkDate: p.chk, at: t });
  const r = at(now);
  if (!r || r.stale) return null;
  if (r.state === 'closing' && r.until != null)
    return { kind: 'closing', text: `Slēdzas pēc ${Math.max(1, Math.ceil((r.until - now) / 60000))} min (${hoursWhen(r.until, r.until, r.zone, true).hm})` };
  // Drīz atver (≤ 60 min, piem. pusdienu pārtraukums) — „Atver pēc 50 min” noderīgāk nekā „Slēgts no 12:00”
  if (r.state === 'opening' && r.next != null) return { kind: 'opening', text: `Atver pēc ${Math.max(1, Math.ceil((r.next - now) / 60000))} min` };
  if (r.state !== 'closed') return null;
  const b = at(now - HOURS_ARRIVE_JUST_MIN * 60000);
  if (b && (b.state === 'open' || b.state === 'closing') && b.until != null && b.until <= now)
    return { kind: 'closed', text: `Slēgts no ${hoursWhen(b.until, b.until, b.zone, true).hm}` };
  return null;
}

// ---------- 4. posms (27.12.2026): alternatīvas — atvērts ierašanās brīdī ----------
// Droši atvērts ierodoties un vēl vismaz 15 min pēc tam (nevis „var nepaspēt”). → { state, text, eta } | null (latviski; i18n.js tulko)
function hoursOpenAt(oh, p, etaMs) {
  if (!oh || !p || !Number.isFinite(+etaMs)) return null;
  const c = typeof czCountryAt === 'function' ? czCountryAt(p.lat, p.lng) : null, eta = Math.floor(+etaMs / 60000) * 60000;
  const r = hoursAt(oh, { lat: p.lat, lng: p.lng, cc: c && c.code, state: p.region, checkDate: p.chk, at: eta });
  if (!r || r.stale || (r.state !== 'open' && r.state !== 'closing')) return null;
  if (r.until != null && r.until - eta <= HOURS_TIGHT_BEFORE_MIN * 60000) return null;
  const l = hoursLabel(Object.assign({}, r, { state: 'open' }), eta);   // „Atvērts līdz 21:00”, nevis „Slēdzas pēc 16 min” (skaitītu no ierašanās)
  const z = r.zone || hoursZone(p.lat, p.lng, c && c.code);   // 24/7 — josla no vietas (tikai ierašanās laikam)
  return { state: 'open', text: l.text, eta: z ? hoursWhen(eta, eta, z, false).hm : null };
}

if (typeof module !== 'undefined') {
  module.exports = { hoursAt, hoursLabel, hoursStatus, hoursOpenAt, hoursClockFmt, hoursArrival, hoursArrivalLabel, hoursNavLabel, hoursNavStep, hoursArriveNote, HOURS_NAV_ETA_MS, HOURS_NAV_HOLD_MS, HOURS_NAV_REROUTE_MS, HOURS_TIGHT_BEFORE_MIN, HOURS_TIGHT_AFTER_MIN, hoursNow, hoursNight, hoursIsPH, hoursWall, hoursFromWall, hoursToDevice, hoursZone, hoursCheckStale, czHoursLibReady, hoursOnReady,
    HOURS_PH_CC, HOURS_PH_REGIONAL, HOURS_CLOSING_MIN, HOURS_OPENING_MIN };
}
