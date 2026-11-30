// Ceļa Zīmes — mērvienības un formāti visai pasaulei (globālais audits, 3. posms, 29.11.2026).
// Iekšēji VIENMĒR SI: ātrums km/h, attālums metri, temperatūra °C. Rādīšanai — vienības, kādas ir uz ceļa konkrētajā
// valstī (country.js → speedUnit: 'km/h' | 'mph'), ja lietotājs iestatījumos nav izvēlējies citādi ('cz.units').
// Skaitļi un laiki — pēc lietotāja valodas (i18n.js czLocale()), nevis cieti 'lv-LV'.
const CZ_MI = 1609.344, CZ_FT = 0.3048;

// Lietotāja izvēle: 'auto' (pēc valsts, noklusējums) | 'metric' | 'imperial'
function czUnitsPref() { try { const v = localStorage.getItem('cz.units'); return v === 'metric' || v === 'imperial' ? v : 'auto'; } catch { return 'auto'; } }
// Ātruma vienība rādīšanai. country — czCountryAt() rezultāts vai null (nezināms → km/h)
function czSpeedUnit(country, pref = czUnitsPref()) {
  if (pref === 'metric') return 'km/h';
  if (pref === 'imperial') return 'mph';
  return country && country.speedUnit === 'mph' ? 'mph' : 'km/h';
}
function czKmhTo(kmh, unit) { return kmh == null || isNaN(kmh) ? kmh : unit === 'mph' ? kmh * 1000 / CZ_MI : kmh; }
function czToKmh(v, unit) { return v == null || isNaN(v) ? v : unit === 'mph' ? v * CZ_MI / 1000 : v; }
function czLoc() { return typeof czLocale === 'function' ? czLocale() : undefined; }
function czNum(n, digits = 0) { return Number(n).toLocaleString(czLoc(), { maximumFractionDigits: digits, minimumFractionDigits: 0 }); }
// Attālums: metriski — m / km; imperiāli (mph valstis) — ft / mi (kā uz ceļa zīmēm)
function czDist(m, unit) {
  if (m == null || isNaN(m)) return '';
  if (unit === 'mph') {
    const mi = m / CZ_MI;
    if (mi < 0.1) return czNum(Math.round(m / CZ_FT / 10) * 10) + ' ft';
    return czNum(mi, mi < 10 ? 1 : 0) + ' mi';
  }
  if (m >= 975) return czNum(m / 1000, m >= 10000 ? 0 : 1) + ' km';
  if (m >= 100) return czNum(Math.round(m / 50) * 50) + ' m';
  return czNum(Math.max(10, Math.round(m / 10) * 10)) + ' m';
}
// V7: temperatūra — °F tur, kur tā ir ikdienas vienība (vienošanās, ne likums): ASV un tās teritorijas, Bahamas, Beliza,
// Kaimanu salas, Palau, Libērija, Mikronēzija, Māršala salas. Lietotāja izvēle: metric → °C, imperial → °F.
const CZ_FAHRENHEIT = new Set(['US', 'PR', 'GU', 'VI', 'AS', 'MP', 'UM', 'BS', 'BZ', 'KY', 'PW', 'LR', 'FM', 'MH']);
function czTempUnit(country, pref = czUnitsPref()) {
  if (pref === 'metric') return 'C';
  if (pref === 'imperial') return 'F';
  return country && CZ_FAHRENHEIT.has(country.code) ? 'F' : 'C';
}
function czTemp(c, unit) { return unit === 'F' ? Math.round(c * 9 / 5 + 32) + ' °F' : Math.round(c) + ' °C'; }
// Vējš: m/s (kā līdz šim); mph valstīs / izvēlē — mph
function czWind(ms, unit) { return unit === 'mph' ? Math.round(ms * 3600 / CZ_MI) + ' mph' : Math.round(ms) + ' m/s'; }
// V1: vietu / ielu nosaukumu atslēga lietotāja valodā ('name:lv' | 'name:en' | 'name:ru'); rezerve — 'name' (vietējais)
function czNameKey() { return 'name:' + ((typeof czLang === 'function' && czLang()) || 'lv'); }
function czPlaceName(props) { return props ? (props[czNameKey()] || props.name || '') : ''; }
// A2: vienība attālumiem šeit — braucēja valsts (GPS), bez GPS — punkta valsts; lietotāja izvēle ('cz.units') noteicošā
function czDistUnit(lat, lng) {
  const c = (typeof czCountryCurrent === 'function' && czCountryCurrent()) ||
    (lat != null && typeof czCountryAt === 'function' ? czCountryAt(lat, lng) : null);
  return czSpeedUnit(c);
}
// Iestatījumi: vienību izvēle (index.html #unitsSelect) — 'auto' | 'metric' | 'imperial'
function czUnitsSet(v) {
  try { if (v === 'metric' || v === 'imperial') localStorage.setItem('cz.units', v); else localStorage.removeItem('cz.units'); } catch { /* privātais režīms */ }
  try { window.dispatchEvent(new CustomEvent('cz-units', { detail: czUnitsPref() })); } catch { /* testi */ }
}
if (typeof document !== 'undefined') {
  document.addEventListener('change', ev => { const t = ev.target; if (t && t.id === 'unitsSelect') czUnitsSet(t.value); });
  document.addEventListener('DOMContentLoaded', () => { const el = document.getElementById('unitsSelect'); if (el) el.value = czUnitsPref(); });
}
// Pulksteņa laiks pēc valodas (12 h / 24 h kā lokālē); zone — IANA laika josla (nav — ierīces)
function czClock(date, zone) {
  const o = { hour: '2-digit', minute: '2-digit' };
  if (zone) o.timeZone = zone;
  try { return new Date(date).toLocaleTimeString(czLoc(), o); } catch { return new Date(date).toLocaleTimeString(czLoc(), { hour: '2-digit', minute: '2-digit' }); }
}
if (typeof module !== 'undefined') module.exports = { czSpeedUnit, czKmhTo, czToKmh, czDist, czNum, czClock, czUnitsPref, czDistUnit, czUnitsSet, czNameKey, czPlaceName, czTempUnit, czTemp, czWind };
