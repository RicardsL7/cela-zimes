// Ātruma ierobežojums zem manis (labojums F7) — loģika bez kartes (testējama).
//   • speedSignKind: vai zīme maina ierobežojumu (ātruma zīme / beigas / apdzīvotas vietas sākums vai beigas);
//   • decideSpeedLimit: prioritāte — garām pabraukta zīme → OSM maxspeed → VALSTS noklusējums (aptuveni; tikai pārbaudītām valstīm);
//   • SpeedLimitHold: aizture pret mirgošanu (ja uz brīdi nav zināms — rāda pēdējo vēl ~5 s / ~100 m);
//   • isOverspeed: brīdinājums (ātrums > ierobežojums + 3; ja ātrums nav zināms vai ierobežojums tikai aptuvens — nav).

// Globālais audits (K1, K2): noklusētie ātrumi un ātruma vienība ir VALSTS dati (data/countries.js, country.js), nevis kods.
// Latvija (verified): 50 / 90 / 20 km/h (CSN 101). Nezināmā valstī noklusējuma nav — rāda tikai zīmi vai OSM tiešo vērtību.
// Zīmes skaitlis ir valsts vienībā (ASV, Lielbritānijā — mph); iekšēji VIENMĒR km/h.
const SL_MPH = 1.609344;
function slCountryAt(lat, lng) { return typeof czCountryAt === 'function' && lat != null && lng != null ? czCountryAt(lat, lng) : null; }
// Pārbaudītas valsts noklusējumi { urban, rural, living } vai null
function slDefaultsAt(lat, lng) {
  const c = slCountryAt(lat, lng), r = c && c.rules;
  return r && r.status === 'verified' && r.speed && r.speed.defaults ? r.speed.defaults : null;
}
// K1 (audits 09.12.2026): kur beidzas ātruma zīmes darbība — VALSTS dati (data/countries.js speed.signZone):
// 'junction' — līdz tuvākajam krustojumam aiz zīmes (LV, CSN 269); null — nav zināms (kā līdz šim: līdz beigu / apdzīvotas
// vietas zīmei vai nogriešanās).
function slSignZoneAt(lat, lng) {
  const c = slCountryAt(lat, lng), r = c && c.rules;
  return (r && r.speed && r.speed.signZone) || null;
}
// Skaitlis uz ātruma zīmes → { kmh, unitKnown }. Vienība nezināma (robežas vēl nav ielādētas / jūra) → skaitlis kā km/h,
// bet unitKnown: false (tad ierobežojums ir tikai aptuvens — par pārsniegšanu nebrīdina).
function slSignKmh(n, lat, lng) {
  if (!n) return { kmh: null, unitKnown: false };
  const c = slCountryAt(lat, lng);
  if (!c) return { kmh: n, unitKnown: false };
  return { kmh: c.speedUnit === 'mph' ? Math.round(n * SL_MPH) : n, unitKnown: true };
}
const SL_OVER_MARGIN = 3;                 // km/h virs ierobežojuma, no kura brīdina
const SL_HOLD_MS = 5000, SL_HOLD_M = 100;  // cik ilgi / tālu rāda pēdējo vērtību, ja uz brīdi nav zināms
// Ceļu klases (OpenMapTiles), kurās bez citas informācijas droši var pieņemt apdzīvotas vietas 50 km/h
const SL_TOWN_CLASSES = new Set(['minor', 'service', 'tertiary']);

// Zīmes nozīme ierobežojumam: { kind: 'speed', limit } | { kind: 'end' } | { kind: 'urban' } | { kind: 'rural' } | null.
// Pašas lietotnes uzliktās zīmes OSM ceļa sākumā (wayStart) neņem — tās ir tikai OSM maxspeed attēlojums.
function speedSignKind(s) {
  if (!s || s.wayStart) return null;
  const v = String(s.value || '').toLowerCase();
  if (/end-of-(maximum-speed|speed-limit)|end-of-living-street|end-of-residential-area/.test(v)) return { kind: 'end' };
  if (/--(living-street|residential-area)--/.test(v)) {                     // dzīvojamā zona — valsts noklusējums (LV: 20 km/h)
    const d = slDefaultsAt(s.lat, s.lng);
    return d && d.living ? { kind: 'speed', limit: d.living } : null;
  }
  if (s.cat === 'speed') {
    let limit = s.limit, approx = s.unitKnown === false;
    if (!limit) { const k = slSignKmh(Number((v.match(/maximum-speed-limit-(\d{1,3})(?!\d)/) || [])[1]) || null, s.lat, s.lng); limit = k.kmh; approx = !k.unitKnown; }
    return limit ? { kind: 'speed', limit, approx } : null;
  }
  if (/end-of-(built-up-area|city-limit|town|settlement)|built-up-area-end|city-limit-end/.test(v)) return { kind: 'rural' };
  if (/built-up-area|city-limit|town-limit|settlement|entering-town/.test(v) || s.kind === 'city') return { kind: 'urban' };   // kodi, ne tulkots nosaukums
  return null;
}

// Galīgais ierobežojums. sign — garām pabrauktās zīmes ierobežojums km/h (signApprox — zīmes vienība nav zināma);
// osm — { limit, implicit } no OSM ceļa (km/h); urban — true / false / null (nav zināms); cls — ceļa klase;
// living — dzīvojamā zona; defaults — valsts noklusējumi { urban, rural, living } (tikai pārbaudītām valstīm) vai null.
// Atgriež { limit, source: 'sign' | 'osm' | 'default', approx, basis, verified? } vai null (nerāda neko).
// B4: basis — uz kā balstīts (skaidrojumam): 'sign' | 'osm' | 'osm-type' | 'living' | 'urban' | 'rural' | 'class';
// verified — zīme no pārbaudīto zīmju datiem (signVerified; vēlāk arī kopienas apstiprinātas, B3).
function decideSpeedLimit({ sign = null, signApprox = false, signVerified = false, osm = null, urban = null, cls = null, living = false, defaults = null } = {}) {
  if (sign) return Object.assign({ limit: sign, source: 'sign', approx: !!signApprox, basis: 'sign' }, signVerified && !signApprox ? { verified: true } : null);
  if (osm && osm.limit && !osm.implicit) return { limit: osm.limit, source: 'osm', approx: false, basis: 'osm' };
  if (osm && osm.limit) return { limit: osm.limit, source: 'default', approx: true, basis: 'osm-type' };   // OSM maxspeed:type (piem. LV:urban) — no valsts datiem
  const d = defaults;
  if (!d) return null;                                                                  // nezināma valsts — neminē
  if (living && d.living) return { limit: d.living, source: 'default', approx: true, basis: 'living' };
  if (urban === true && d.urban) return { limit: d.urban, source: 'default', approx: true, basis: 'urban' };
  if (urban === false && d.rural) return { limit: d.rural, source: 'default', approx: true, basis: 'rural' };
  if (cls && SL_TOWN_CLASSES.has(cls) && d.urban) return { limit: d.urban, source: 'default', approx: true, basis: 'class' };
  return null;
}

// B4: vienas rindas skaidrojums (pieskaroties ātruma zīmei, stāvot). cite — valsts likuma atsauce (LV: 'CSN 101').
// „Aptuveni” → par pārsniegšanu nebrīdina (isOverspeed) — to pasaka arī teksts.
function speedLimitExplain(res, cite = '') {
  if (!res) return '';
  const c = cite ? ' (' + cite + ')' : '';
  if (res.verified) return 'Pārbaudīta zīme';
  switch (res.basis) {
    case 'sign': return res.approx ? 'Pēc ceļa zīmes, bet vienība nav droša — aptuveni' : 'Pēc ceļa zīmes (zīmju dati)';
    case 'osm': return 'Pēc ceļa datiem (OpenStreetMap)';
    case 'osm-type': return 'Aptuveni: ceļa tips OpenStreetMap; zīme nav zināma';
    case 'living': return `Aptuveni: dzīvojamā zona — likumā noteiktais${c}; zīme nav zināma`;
    case 'urban': return `Aptuveni: apdzīvotā vietā — likumā noteiktais${c}; zīme nav zināma`;
    case 'rural': return `Aptuveni: ārpus apdzīvotām vietām — likumā noteiktais${c}; zīme nav zināma`;
    case 'class': return `Aptuveni: pilsētas iela — likumā noteiktais${c}; zīme nav zināma`;
    default: return res.approx ? 'Aptuveni; zīme nav zināma' : '';
  }
}

// v128: only a KNOWN limit (passed sign or OSM maxspeed) turns the dial red. A guessed default
// ("apdzīvotā vietā 50", approx: true) does not — a missing 70 sign in the data must not raise a false alarm.
function isOverspeed(speedKmh, res, warn = true) {
  return !!(warn && res && res.limit != null && !res.approx && speedKmh != null && !isNaN(speedKmh) && speedKmh > res.limit + SL_OVER_MARGIN);
}

// V13 (audits): daži pārlūki / ierīces nedod GPS ātrumu (coords.speed = null) — tad spidometrs rādīja „–”.
// Rezerve: ātrums no pēdējo ≤ 5 s punktiem (pirmais un pēdējais logā, laiks pēc GPS laikspiedoliem, ≥ 2 s starp tiem).
//   • punkts ar precizitāti > 30 m — logs sākas no jauna (lēcieni dotu nereālu ātrumu), rezultāts null;
//   • pārvietojums ≤ trokšņa (puse no abu precizitāšu summas) — 0 (stāvot GPS „peld”);
//   • > 300 km/h — null (lēciens); logs < 2 s — null.
// Tas ir APTUVENS ātrums: spidometrs to rāda, bet ātruma pārsniegšanas brīdinājums no tā neskan (app-osm-gl.js; drošāk nekļūdīties).
const GPS_SPEED_WIN_MS = 5000, GPS_SPEED_MIN_MS = 2000, GPS_SPEED_MAX_ACC = 30, GPS_SPEED_MAX_KMH = 300;
function gpsSpeedDistM(a, b) {
  const r = Math.PI / 180, x = Math.sin((b.lat - a.lat) * r / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin((b.lng - a.lng) * r / 2) ** 2;
  return 12742000 * Math.asin(Math.sqrt(x));
}
class GpsSpeedEstimate {
  constructor() { this.buf = []; }
  // → km/h vai null; fix — { lat, lng, t (ms), acc (m) }
  push(fix) {
    if (!fix || !isFinite(fix.lat) || !isFinite(fix.lng) || !isFinite(fix.t)) return null;
    const acc = isFinite(fix.acc) ? fix.acc : 20;
    if (acc > GPS_SPEED_MAX_ACC) { this.buf = []; return null; }
    const last = this.buf[this.buf.length - 1];
    if (last && fix.t <= last.t) return null;                       // tas pats / vecāks punkts
    this.buf.push({ lat: fix.lat, lng: fix.lng, t: fix.t, acc });
    while (this.buf.length > 1 && fix.t - this.buf[0].t > GPS_SPEED_WIN_MS) this.buf.shift();
    const a = this.buf[0], dt = fix.t - a.t;
    if (dt < GPS_SPEED_MIN_MS) return null;
    const d = gpsSpeedDistM(a, fix), noise = (a.acc + acc) / 2;
    if (d <= noise) return 0;
    const kmh = d / (dt / 1000) * 3.6;
    return kmh > GPS_SPEED_MAX_KMH ? null : kmh;
  }
}

// Aizture: jauns null nenomaina rādīto vērtību uzreiz — tikai pēc ~5 s vai ~100 m.
class SpeedLimitHold {
  constructor() { this.last = null; this.at = 0; this.pos = null; }
  reset() { this.last = null; this.at = 0; this.pos = null; }
  // res — šī brīža rezultāts (vai null); now — ms; lat/lng — mana vieta
  update(res, now, lat, lng) {
    if (res) { this.last = res; this.at = now; this.pos = { lat, lng }; return res; }
    if (!this.last) return null;
    const moved = this.pos && lat != null ? slDist(this.pos.lat, this.pos.lng, lat, lng) : 0;
    if (now - this.at > SL_HOLD_MS || moved > SL_HOLD_M) { this.reset(); return null; }
    return Object.assign({}, this.last, { held: true });
  }
}
function slDist(lat1, lng1, lat2, lng2) {
  const k = 111320, x = (lng2 - lng1) * k * Math.cos(((lat1 + lat2) / 2) * Math.PI / 180), y = (lat2 - lat1) * k;
  return Math.hypot(x, y);
}
// Vai rezultāts mainījies (notikumam 'speedlimitchange')
function speedLimitKey(res) { return res ? res.limit + '|' + res.source + '|' + (res.approx ? 1 : 0) + '|' + (res.basis || '') + '|' + (res.verified ? 1 : 0) : ''; }

if (typeof module !== 'undefined') module.exports = { GpsSpeedEstimate, slSignKmh, slDefaultsAt, slSignZoneAt, speedSignKind, decideSpeedLimit, speedLimitExplain, isOverspeed, SpeedLimitHold, speedLimitKey };
