// Darba laiki (23.12.2026): visus tests/hours-cases.json piemērus novērtē ar hours.js + opening_hours.js tajā procesā, kurā palaists.
// tests/run.js to palaiž atsevišķos procesos ar citu ierīces laika joslu (TZ=UTC, America/New_York, Asia/Tokyo …), lai pārbaudītu,
// ka rezultāts nav atkarīgs no telefona joslas (vieta vērtēta savā joslā). Izdrukā JSON: [{ i, got }] un ierīces joslu.
// Lietošana: TZ=Asia/Tokyo node tests/hours-eval.js
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..'), rd = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

function hoursEvalContext() {
  const ctx = vm.createContext({ console, Intl, Date, Math, Map, Set, JSON, Number, String, Array, Object, isNaN });
  for (const f of ['vendor/tz-lookup-11.8.0.js', 'data/countries.js', 'country.js', 'times.js', 'vendor/opening_hours-3.16.0.js', 'hours.js'])
    vm.runInContext(rd(f).replace(/\n(\/\/ Node testiem|if \(typeof module)[\s\S]*$/, '\n'), ctx, { filename: f });
  vm.runInContext('czCountryIndex', ctx)(JSON.parse(rd('data/borders.json')));
  return ctx;
}
// Viens piemērs → "stāvoklis | teksts" vai null
function hoursEvalCase(ctx, c) {
  const at = Date.parse(c.at);
  const r = vm.runInContext('hoursAt', ctx)(c.oh, { lat: c.lat != null ? c.lat : 56.95, lng: c.lng != null ? c.lng : 24.1, cc: c.cc || 'lv', state: c.state, at });
  const l = vm.runInContext('hoursLabel', ctx)(r, at);
  return l ? l.state + ' | ' + l.text : null;
}

if (require.main === module) {
  const ctx = hoursEvalContext(), cases = JSON.parse(rd('tests/hours-cases.json')).cases;
  process.stdout.write(JSON.stringify({ tz: new Intl.DateTimeFormat().resolvedOptions().timeZone, got: cases.map(c => hoursEvalCase(ctx, c)) }));
}
module.exports = { hoursEvalContext, hoursEvalCase };
