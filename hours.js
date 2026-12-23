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
//   • Ierašanās laiks: hoursAt(oh, { at }) — jebkuram brīdim (2. posmā — pēc maršruta ETA).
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
// Pēc specifikācijas „Mo-Th 10:00-02:00; Fr 10:00-06:00” piektdienas noteikums nodzēš ceturtdienas nakti pēc 00:00 — kartētājs
// gandrīz noteikti domāja citādi. Ja bibliotēka par to brīdina: nakts daļā (00:00 … vēlākās nakts beigas) un tad, ja tā saka
// „slēdzas 24:00” (nogrieztā nakts), statusu nerādām.
function hoursNightEnd(oh, obj) {
  if (obj.__czNight !== undefined) return obj.__czNight;
  let end = 0;
  if (oh.includes(';')) {
    for (const m of oh.matchAll(/(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})/g)) {
      const a = +m[1] * 60 + +m[2], b = +m[3] * 60 + +m[4];
      if (b <= a || b > 1440) end = Math.max(end, b % 1440);
    }
  }
  let warn = false;
  if (end) {
    const err = console.error; console.error = () => {};
    try { warn = (obj.getWarnings() || []).some(x => /overwrites parts of the previous rule/.test(x)); } catch { warn = true; } finally { console.error = err; }
  }
  obj.__czNight = warn ? end : 0;
  return obj.__czNight;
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
  const stale = hoursCheckStale(opt.checkDate, atMs);
  if (/^24\/7$/.test(v)) return { state: 'open', until: null, next: null, allDay: true, stale, zone: null };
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
    const open = !!obj.getState(L);
    const nightEnd = hoursNightEnd(v, obj), mins = w => w.h * 60 + w.mi;
    if (nightEnd && mins(wAt) < nightEnd) return null;
    const nd = obj.getNextChange(L, new Date(L.getTime() + HOURS_HORIZON_MS));
    let next = null;
    if (nd) {
      const nw = hoursFromDevice(nd);
      next = hoursFromWall(nw, zone);
      if (next == null || next <= atMs || obj.getUnknown(nd)) return null;
      if (nightEnd && mins(nw) === 0) return null;
      // Pārbaude abos virzienos (ierīces vasaras laika maiņa starp „tagad” un maiņu): minūti pirms — vecais, maiņā — jaunais
      const before = hoursToDevice(hoursWall(next - 60000, zone)), at = hoursToDevice(hoursWall(next, zone));
      if (!before || !at || !!obj.getState(before) !== open || !!obj.getState(at) === open) return null;
    }
    if (open) {
      if (next == null) return { state: 'open', until: null, next: null, allDay: true, stale, zone };
      return { state: next - atMs <= HOURS_CLOSING_MIN * 60000 ? 'closing' : 'open', until: next, next, allDay: false, stale, zone };
    }
    if (next == null) return { state: 'closed', until: null, next: null, allDay: false, stale, zone };
    return { state: next - atMs <= HOURS_OPENING_MIN * 60000 ? 'opening' : 'closed', until: null, next, allDay: false, stale, zone };
  } catch { return null; } finally { console.error = err; }
}

// ---------- Teksts (latviski; i18n.js tulko pēc vārdnīcas — katrai dienai savs teksts, lai tulkojumā pareizs locījums) ----------
const HOURS_UNTIL_DAY = [hm => `Atvērts līdz svētdien ${hm}`, hm => `Atvērts līdz pirmdien ${hm}`, hm => `Atvērts līdz otrdien ${hm}`,
  hm => `Atvērts līdz trešdien ${hm}`, hm => `Atvērts līdz ceturtdien ${hm}`, hm => `Atvērts līdz piektdien ${hm}`, hm => `Atvērts līdz sestdien ${hm}`];
const HOURS_OPENS_DAY = [hm => `Slēgts · atver svētdien ${hm}`, hm => `Slēgts · atver pirmdien ${hm}`, hm => `Slēgts · atver otrdien ${hm}`,
  hm => `Slēgts · atver trešdien ${hm}`, hm => `Slēgts · atver ceturtdien ${hm}`, hm => `Slēgts · atver piektdien ${hm}`, hm => `Slēgts · atver sestdien ${hm}`];
const hoursHm = w => String(w.h).padStart(2, '0') + ':' + String(w.mi).padStart(2, '0');
const hoursDayNo = w => Math.round(Date.UTC(w.y, w.mo - 1, w.d) / 864e5);
// Kad (vietas laikā): { k: 'today' | 'tomorrow' | 'day', hm, dow } — šodien "22:00", rīt "02:00" (pusnakts — šodien "24:00"), citādi diena
function hoursWhen(t, atMs, zone) {
  const a = hoursWall(atMs, zone), b = hoursWall(t, zone), dd = hoursDayNo(b) - hoursDayNo(a);
  if (dd === 0) return { k: 'today', hm: hoursHm(b) };
  if (dd === 1) return b.h === 0 && b.mi === 0 ? { k: 'today', hm: '24:00' } : { k: 'tomorrow', hm: hoursHm(b) };
  return { k: 'day', hm: hoursHm(b), dow: new Date(Date.UTC(b.y, b.mo - 1, b.d)).getUTCDay() };
}
function hoursLabel(r, at) {
  if (!r) return null;
  const atMs = at == null ? Date.now() : +at, zone = r.zone || 'Europe/Riga';
  const min = t => Math.max(1, Math.ceil((t - atMs) / 60000));
  if (r.state === 'open') {
    if (r.allDay) return { state: 'open', text: 'Atvērts visu diennakti' };
    const w = hoursWhen(r.until, atMs, zone);
    return { state: 'open', text: w.k === 'today' ? `Atvērts līdz ${w.hm}` : w.k === 'tomorrow' ? `Atvērts līdz rīt ${w.hm}` : HOURS_UNTIL_DAY[w.dow](w.hm) };
  }
  if (r.state === 'closing') return { state: 'closing', text: `Slēdzas pēc ${min(r.until)} min` };
  if (r.state === 'opening') return { state: 'opening', text: `Atver pēc ${min(r.next)} min` };
  if (!r.next) return { state: 'closed', text: 'Slēgts' };
  const w = hoursWhen(r.next, atMs, zone);
  return { state: 'closed', text: w.k === 'today' ? `Slēgts · atver ${w.hm}` : w.k === 'tomorrow' ? `Slēgts · atver rīt ${w.hm}` : HOURS_OPENS_DAY[w.dow](w.hm) };
}
// Vietai (p.oh, p.lat, p.lng, p.chk) — statuss un teksts vai null (nerādīt neko)
function hoursStatus(oh, p, at) {
  if (!oh || !p) return null;
  const c = typeof czCountryAt === 'function' ? czCountryAt(p.lat, p.lng) : null;
  const r = hoursAt(oh, { lat: p.lat, lng: p.lng, cc: c && c.code, state: p.region, at, checkDate: p.chk });
  const l = hoursLabel(r, at);
  return l ? Object.assign(l, { stale: !!r.stale }) : null;
}

if (typeof module !== 'undefined') {
  module.exports = { hoursAt, hoursLabel, hoursStatus, hoursNow, hoursWall, hoursFromWall, hoursToDevice, hoursZone, hoursCheckStale, czHoursLibReady, hoursOnReady,
    HOURS_PH_CC, HOURS_PH_REGIONAL, HOURS_CLOSING_MIN, HOURS_OPENING_MIN };
}
