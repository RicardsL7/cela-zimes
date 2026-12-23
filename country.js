// Ceļa Zīmes — valsts (un tās noteikumi) pēc koordinātām, bezsaistē (globālais audits, 3. posms, 29.11.2026).
//
// Kāpēc: lietotne darbojas visā pasaulē. Ātruma vienības, braukšanas puse, noklusējuma ātrumi, stāvēšanas noteikumi,
// radaru brīdinājumu likumība un maksājumi ir atkarīgi no VALSTS, kurā ir punkts (laika josla nav valsts).
//
// Dati:
//   • data/borders.json — robežas (country-coder, ISC; tools/build-borders.mjs): ISO 3166-1 alpha-2 kods, braukšanas puse,
//     ātruma vienība katrai teritorijai. Ielādē fonā pēc lapas atvēršanas (~180 KB saspiests), tad strādā bez interneta (sw.js).
//   • data/countries.js — valstu noteikumi (CZ_COUNTRY_DATA): status verified / partial / unknown + avoti. NEKAD neizdomāti.
//
// API:
//   czCountryAt(lat, lng)  → { code, parent, name, driveSide: 'left'|'right', speedUnit: 'km/h'|'mph', status, rules } | null
//                            (null — robežas vēl nav ielādētas vai punkts ir jūrā / nav nevienā valstī → droša noklusējuma uzvedība)
//   czCountryRules(code)   → valsts noteikumi (CZ_COUNTRY_DATA[code] pārklāts pār _default)
//   czCountryOnFix(lat, lng) — braucot: ja valsts mainās (robežas šķērsošana, 2 mērījumi pēc kārtas) → notikums 'cz-country'
//   czCountryReady()       → Promise (robežas ielādētas)
const czCountryState = { index: null, loading: null, last: null, cur: null, cand: null };   // last — pēdējā trāpītā teritorija
const czCountryWin = typeof window !== 'undefined' ? window : globalThis;           // last — pēdējā trāpītā teritorija (ātrāk nākamajam punktam)

// Punkts daudzstūrī (pāra / nepāra krustojumu likums; caurumi — nākamie gredzeni)
function czInRing(x, y, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
function czInFeature(x, y, f) {
  const b = f.b;
  if (x < b[0] || x > b[2] || y < b[1] || y > b[3]) return false;
  for (const poly of f.g) {
    if (!czInRing(x, y, poly[0])) continue;
    let hole = false;
    for (let k = 1; k < poly.length && !hole; k++) hole = czInRing(x, y, poly[k]);
    if (!hole) return true;
  }
  return false;
}
const czCountryNormLng = lng => ((((lng + 180) % 360) + 360) % 360) - 180;

function czCountryIndex(json) { czCountryState.index = json && Array.isArray(json.f) ? json.f : null; czCountryState.last = null; return !!czCountryState.index; }

function czCountryRules(code) {
  let D = czCountryWin.CZ_COUNTRY_DATA;
  if (!D && typeof require === 'function') { try { D = require('./data/countries.js').CZ_COUNTRY_DATA; } catch { /* lapā — nav */ } }
  D = D || {};
  const base = D._default || { status: 'unknown' };
  const own = code && D[code];
  if (!own) return Object.assign({}, base, { code: code || null });
  const out = Object.assign({}, base, own, { code });
  for (const k of ['speed', 'parking', 'legal', 'money', 'reportAsk']) if (base[k] && own[k]) out[k] = Object.assign({}, base[k], own[k]);
  return out;
}

function czCountryAt(lat, lng) {
  if (!czCountryState.index || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  const x = czCountryNormLng(lng), y = lat;
  let f = czCountryState.last && czInFeature(x, y, czCountryState.last) ? czCountryState.last : null;
  if (!f) for (const g of czCountryState.index) if (czInFeature(x, y, g)) { f = g; break; }
  if (!f) return null;
  czCountryState.last = f;
  // Teritorija bez saviem datiem (Francijas kontinentālā daļa „FX”, Gviāna „GF” …) → vecākvalsts noteikumi (FR)
  const own = czCountryRules(f.c), rules = own.status === 'unknown' && f.p && f.p !== f.c ? czCountryRules(f.p) : own;
  return { code: f.c, parent: f.p, name: f.n, driveSide: f.d === 'L' ? 'left' : 'right', speedUnit: f.u, status: rules.status, rules };
}

// Braucot: robežas šķērsošana. Jaunu valsti pieņem pēc 2 mērījumiem pēc kārtas (GPS lēciens pie robežas nemirgo).
function czCountryOnFix(lat, lng) {
  const S = czCountryState, c = czCountryAt(lat, lng), code = c ? c.code : null;
  if (S.cur && code === S.cur.code) { S.cand = null; return S.cur; }
  if (!S.cur && c) { S.cur = c; S.cand = null; czCountryRemember(c, lat, lng); czCountryFire(); return S.cur; }
  if (S.cand === code) { S.cur = c; S.cand = null; czCountryRemember(c, lat, lng); czCountryFire(); return S.cur; }
  S.cand = code;
  return S.cur;
}
function czCountryFire() { try { czCountryWin.dispatchEvent(new czCountryWin.CustomEvent('cz-country', { detail: czCountryState.cur })); } catch { /* vecs pārlūks / testi */ } }
// Braukšanas puse punktā: +1 — labā (lielākā daļa pasaules), −1 — kreisā (GB, IE, JP, AU, IN, ZA …). Nezināms → +1 (kā līdz šim).
function czNearSide(lat, lng) { const c = czCountryAt(lat, lng); return c && c.driveSide === 'left' ? -1 : 1; }
function czCountryCurrent() { return czCountryState.cur; }

// K5 + V3: radaru / policijas brīdinājumi pēc likuma (data/countries.js legal.speedCameraAlerts / policeAlerts).
// Noteicošā ir valsts, kurā braucējs ir (GPS); bez GPS (karti skatoties) — punkta valsts. kind: 'camera' | 'police'.
//   radari:   'forbidden' / 'restricted' → false; 'allowed' / 'unknown' / jūra → true; robežas vēl nav → sk. zemāk (Nr. 5)
//   policija: TIKAI 'allowed' → true (V3, īpašnieka lēmums 11.12.2026). Nezināma valsts, jūra, nepārbaudīta valsts → false.
//             Atkarīgā teritorija (piem. GB aizjūras) — tikai, ja tā ir vecākvalsts legal.policeTerritories sarakstā.
// Serveris (report_create) to pašu policijas noteikumu pārbauda ar tools/build-police-regions.mjs datiem (migrācija Nr. 54).
// Audits 21.12 Nr. 5: kamēr robežas nav ielādētas (pirmās sekundes, bez interneta, kļūda), radari NErādās (agrāk — rādījās arī
// DE, FR, CH). Izņēmums: pēdējā zināmā valsts (ierīcē, czCountryRemember), ja punkts ir ≤ 2° no vietas, kur tā noteikta —
// tad tās noteikumi (LV atverot — radari uzreiz). Robežas ielādētas, bet punkts nav nevienā valstī (jūra) — kā līdz šim.
const CZ_COUNTRY_KEY = 'cz.country.last', CZ_COUNTRY_NEAR_DEG = 2;
function czCountryStore() { try { return czCountryWin.localStorage || null; } catch { return null; } }
function czCountryRemember(c, lat, lng) {
  const st = czCountryStore();
  if (!st || !c || !c.code || !Number.isFinite(lat) || !Number.isFinite(lng)) return;
  try { st.setItem(CZ_COUNTRY_KEY, JSON.stringify({ c: c.code, lat: Math.round(lat), lng: Math.round(lng) })); } catch { /* pilns / privātais */ }
}
function czCountryRecall(lat, lng) {
  const st = czCountryStore();
  let v = null;
  try { v = st && JSON.parse(st.getItem(CZ_COUNTRY_KEY) || 'null'); } catch { v = null; }
  if (!v || !v.c || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (Math.abs(lat - v.lat) > CZ_COUNTRY_NEAR_DEG || Math.abs(czCountryNormLng(lng - v.lng)) > CZ_COUNTRY_NEAR_DEG) return null;
  const rules = czCountryRules(v.c);
  return { code: v.c, rules, recalled: true };
}
function czEnforcementAllowed(kind, lat, lng) {
  const c = czCountryState.cur || czCountryAt(lat, lng);
  if (kind === 'police') return czPoliceOk(c);
  if (!c && !czCountryState.index) {                        // valsts vēl nav zināma — tikai pēdējā zināmā tuvumā, citādi nē
    const r = czCountryRecall(lat, lng);
    const v = r && r.rules && r.rules.legal ? r.rules.legal.speedCameraAlerts : null;
    return !!v && v !== 'forbidden' && v !== 'restricted';
  }
  const L = c && c.rules && c.rules.legal;
  const v = L ? L.speedCameraAlerts : 'unknown';
  return v !== 'forbidden' && v !== 'restricted';
}
function czPoliceOk(c) {
  const L = c && c.rules && c.rules.legal;
  if (!L || L.policeAlerts !== 'allowed') return false;
  return c.code === c.rules.code || (Array.isArray(L.policeTerritories) && L.policeTerritories.includes(c.code));
}
// Valsts nosaukums lietotāja valodā (Intl), ja nav — no datiem / kods
function czCountryName(code) {
  try {
    const lang = (typeof czLang === 'function' && czLang()) || (typeof navigator !== 'undefined' && navigator.language) || 'lv';
    const n = new Intl.DisplayNames([lang, 'en'], { type: 'region' }).of(code);
    if (n && n !== code) return n;
  } catch { /* vecs pārlūks */ }
  const r = czCountryRules(code);
  return (r && r.name) || code || '';
}

function czCountryReady() {
  const S = czCountryState;
  if (S.index) return Promise.resolve(true);
  if (S.loading) return S.loading;
  if (typeof fetch !== 'function') return Promise.resolve(false);
  // V9: robežas (~180 KB gzip) — pēc lapas „load” un ar zemu prioritāti, lai nekonkurē ar karti pirmajā atvēršanā.
  // Līdz tam valsts nav zināma (droši: policija nerādās, vienības — no iepriekšējā), nākamais GPS punkts to nosaka.
  const doc = czCountryWin.document, after = doc && doc.readyState !== 'complete'
    ? new Promise(r => czCountryWin.addEventListener('load', () => r(), { once: true })) : Promise.resolve();
  S.loading = after.then(() => fetch('data/borders.json', { priority: 'low' })).then(r => r.ok ? r.json() : null).then(j => czCountryIndex(j))
    .catch(e => { if (typeof czReportError === 'function') czReportError(e, 'country'); S.loading = null; return false; });
  return S.loading;
}

// Node testiem — tās pašas funkcijas kā globālās (lapā tās ir globālas, jo fails nav modulis)
if (typeof module !== 'undefined') {
  Object.assign(globalThis, { czCountryAt, czCountryRules, czNearSide, czEnforcementAllowed });
  module.exports = { czCountryAt, czCountryRules, czCountryOnFix, czCountryIndex, czCountryCurrent, czNearSide, czEnforcementAllowed, czCountryName, czCountryState, czCountryRemember, czCountryRecall, CZ_COUNTRY_KEY };
} else if (czCountryWin.document && !czCountryWin.CZ_COUNTRY_NO_AUTOLOAD) czCountryReady();
