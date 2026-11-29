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
// Pulksteņa laiks pēc valodas (12 h / 24 h kā lokālē); zone — IANA laika josla (nav — ierīces)
function czClock(date, zone) {
  const o = { hour: '2-digit', minute: '2-digit' };
  if (zone) o.timeZone = zone;
  try { return new Date(date).toLocaleTimeString(czLoc(), o); } catch { return new Date(date).toLocaleTimeString(czLoc(), { hour: '2-digit', minute: '2-digit' }); }
}
if (typeof module !== 'undefined') module.exports = { czSpeedUnit, czKmhTo, czToKmh, czDist, czNum, czClock, czUnitsPref };
