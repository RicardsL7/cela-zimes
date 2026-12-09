// 09.12.2026: „Atrast tuvumā” tīkla sacensības laiki (places.js placesRace). Atsevišķā procesā — citi testi neaizkavē laikus.
//   node tests/places-race.js   (izsauc tests/run.js)
const P = require('../places.js');
let fail = 0;
const ok = (c, m) => { if (!c) { fail++; console.log('✗ ' + m); } else console.log('✓ ' + m); };
const eq = (a, b, m) => ok(a === b, (m || '') + ' — sagaidīts ' + JSON.stringify(b) + ', ir ' + JSON.stringify(a));
(async () => {
  eq([P.PLACES_PHOTON_MS, P.PLACES_DEADLINE_MS, P.PLACES_OVERPASS_HEDGE_MS].join(), '2000,6000,1500', 'Photon 2 s, kopā 6 s, rezerves Overpass 1,5 s');
  const O = { photonMs: 300, deadlineMs: 1500 };   // mērogā (citi testi darbojas paralēli — rezerve laikiem)
  const wait = (ms, v, signal) => new Promise((res, rej) => { const t = setTimeout(() => res(v), ms); if (signal) signal.addEventListener('abort', () => { clearTimeout(t); rej(new Error('abort')); }); });
  const never = ({ signal }) => wait(1e6, null, signal);
  const T0 = () => { const t = Date.now(); return () => Date.now() - t; };
  // a) Photon ātri — Overpass netiek jautāts
  let ovp = 0, el = T0();
  let r = await P.placesRace(() => wait(10, [1]), () => { ovp++; return [2]; }, O);
  ok(r.via === 'photon' && ovp === 0 && el() < 250, 'Photon atbild — tikai Photon (' + el() + ' ms)');
  // b) Photon neatbild — Overpass sākas pēc photonMs, rezultāts no Overpass
  let ovpAt = 0; el = T0();
  r = await P.placesRace(never, () => { ovpAt = el(); return wait(20, [2]); }, O);
  ok(r.via === 'overpass' && ovpAt >= 290 && ovpAt < 600 && el() < 900, 'Photon klusē → Overpass pēc ' + ovpAt + ' ms, rezultāts ' + el() + ' ms');
  // c) Photon kļūdās uzreiz — Overpass uzreiz (negaida photonMs)
  el = T0();
  r = await P.placesRace(async () => { throw new Error('502'); }, () => { ovpAt = el(); return [3]; }, O);
  ok(r.via === 'overpass' && ovpAt < 200, 'Photon kļūda → Overpass uzreiz (' + ovpAt + ' ms)');
  // d) neviens neatbild — kļūda 'timeout' tieši pēc termiņa; pieprasījumi atcelti
  let aborted = 0; el = T0();
  const nv = ({ signal }) => { signal.addEventListener('abort', () => aborted++); return wait(1e6, null, signal); };
  let e = await P.placesRace(nv, nv, O).catch(x => x);
  ok(e.code === 'timeout' && el() >= 1490 && el() < 2000 && aborted === 2, 'termiņš ' + el() + ' ms, abi atcelti');
  // e) abi kļūdās — kļūda 'down' uzreiz (negaida termiņu)
  el = T0();
  e = await P.placesRace(async () => { throw new Error('a'); }, async () => { throw new Error('b'); }, O).catch(x => x);
  ok(e.code === 'down' && el() < 300, 'abi kļūdās → uzreiz paziņojums (' + el() + ' ms)');
  // f) Overpass kļūdās, Photon vēlu atbild (pirms termiņa) — Photon rezultāts
  r = await P.placesRace(() => wait(700, [9]), async () => { throw new Error('x'); }, O);
  ok(r.via === 'photon' && r.p[0] === 9, 'Overpass kļūda — gaida Photon līdz termiņam');
  // g) otrais (plašākais) solis — tikai, ja ir laiks (deadlineAt nodots)
  let gotDl = 0; await P.placesRace(({ deadlineAt }) => { gotDl = deadlineAt; return [1]; }, never, O);
  ok(gotDl > Date.now() + 1000 && gotDl <= Date.now() + 1500, 'deadlineAt nodots meklēšanai');
})().then(() => process.exit(fail ? 1 : 0), e => { console.log('✗ ' + e.stack); process.exit(1); });
