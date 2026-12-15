// Ceļa Zīmes — B1 (01.12.2026): AI nolasītās zīmes no lietotāja foto → stāvēšanas lēmums. Tīras funkcijas (bez DOM, bez tīkla).
//   • AI (Gemini, instrukcija p2) tikai NOLASA zīmes JSON formā (supabase/functions/b1-pilot/prompt.json shēma).
//   • Lēmumu pieņem parking.js parkVerdict — tas pats kods kā „Vai drīkstu šeit stāvēt?”: foto zīmes kļūst par ctx.signs
//     („tikai ar atļaujām / invalīdiem / elektroauto” stāvvieta mums = stāvēt aizliegts tajā laikā), maksa un ilgums — kā OSM.
//   • Drošība: ja kaut viena stāvēšanai nozīmīga zīme nolasīta ar confidence < 0,8, papildzīme nav nolasāma vai laiks nav
//     saprotams → „NEVAR DROŠI NOTEIKT”. Mūsu auto = parasts vieglais auto bez atļaujām.
// Pārlūkā — klasisks skripts pēc parking.js (globālie parseCondition, parkVerdict, pkWhen); Node — require (tests, tools).
const B1_MIN_CONF = 0.8;
const B1_KINDS = ['no_stopping', 'no_parking', 'no_parking_odd', 'no_parking_even', 'parking', 'paid_zone', 'zone_end', 'restriction_end'];
const B1_NOT_US = ['disabled', 'ev', 'taxi', 'bus', 'truck', 'motorcycle', 'residents', 'permit', 'embassy', 'customers', 'other'];
const B1_DEF = { when: null, only_for: [], except_for: [], max_stay_min: null, paid: false, tow: false, distance_m: null, plate_texts: [], plates_unreadable: false, confidence: 1, name: '' };
const B1_NAME = { no_stopping: 'Apstāties aizliegts', no_parking: 'Stāvēt aizliegts', no_parking_odd: 'Stāvēt aizliegts nepāra datumos',
  no_parking_even: 'Stāvēt aizliegts pāra datumos', parking: 'Stāvvieta', paid_zone: 'Maksas stāvvietu zona', zone_end: 'Zonas beigas',
  restriction_end: 'Aizlieguma beigas' };
const B1_FOR = { disabled: 'invalīdiem', ev: 'elektroauto', taxi: 'taksometriem', bus: 'autobusiem', truck: 'kravas auto', motorcycle: 'motocikliem',
  residents: 'iedzīvotājiem', permit: 'ar atļauju', embassy: 'vēstniecībām', customers: 'klientiem', other: 'citiem' };

const B1_T = typeof parseCondition === 'function' ? { parseCondition, timesSetZone: typeof timesSetZone === 'function' ? timesSetZone : null } : require('./times.js');
const B1_P = typeof parkVerdict === 'function' ? { parkVerdict, pkWhen } : require('./parking.js');

function b1Norm(s) { return Object.assign({}, B1_DEF, s); }
const b1ForUs = s => !(s.only_for.length && s.only_for.every(v => B1_NOT_US.includes(v)));   // „tikai kravas auto” uz mums neattiecas

// Pārbauda AI atbildi: null — der; teksts — kāpēc NEVAR DROŠI NOTEIKT
function b1Doubt(read) {
  if (!read || typeof read !== 'object' || !Array.isArray(read.signs)) return 'AI atbilde nav saprotama';
  if (read.unreadable) return 'Foto nav nolasāms — nofotografē vēlreiz tuvāk un gaišākā vietā';
  for (const s0 of read.signs) {
    const s = b1Norm(s0);
    if (!B1_KINDS.includes(s.kind)) continue;
    if (!(typeof s.confidence === 'number' && s.confidence >= B1_MIN_CONF)) return `„${B1_NAME[s.kind]}” nolasīta nedroši`;
    if (s.plates_unreadable) return `Zem zīmes „${B1_NAME[s.kind]}” ir papildzīme, ko nevar nolasīt`;
    if (s.when != null && !/^\s*24\/7\s*$/.test(s.when) && !B1_T.parseCondition(s.when).known) return `Laiku „${s.when}” nevar droši saprast`;
  }
  return null;
}
function b1Cond(when) {
  if (when == null || /^\s*24\/7\s*$/.test(when)) return null;
  const c = B1_T.parseCondition(when);
  return c.known ? c : null;
}
// Pāra / nepāra datumi (vietējā laikā)
function b1Parity(odd) {
  const day = d => +new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Riga', day: 'numeric' }).format(d);
  return { known: true, test: d => (day(d) % 2 === 1) === odd, ui: odd ? 'nepāra datumos' : 'pāra datumos' };
}
// Īss apraksts sarakstam: „Stāvvieta · ar atļauju · darbdienās 7–18”
function b1Label(s) {
  const c = b1Cond(s.when);
  return [B1_NAME[s.kind] || s.name || 'Zīme', s.only_for.length ? 'tikai ' + s.only_for.map(v => B1_FOR[v] || v).join(', ') : '',
    s.except_for.length ? 'izņemot ' + s.except_for.map(v => B1_FOR[v] || v).join(', ') : '', c ? c.ui : '',
    s.max_stay_min != null ? 'līdz ' + (s.max_stay_min % 60 ? s.max_stay_min + ' min' : s.max_stay_min / 60 + ' h') : '',
    s.paid ? 'par maksu' : '', s.tow ? 'evakuācija' : ''].filter(Boolean).join(' · ');
}

// AI nolasījums → parkVerdict konteksts (foto zīmes + vietas noteikumi no base, ja ir)
function b1Context(base, read) {
  // Zīmes ir foto — ceļa un virziena dati tām nav vajadzīgi (pārejas, krustojumi u. c. no base paliek, ja zināmi)
  const ctx = Object.assign({ osmOk: true, acc: 6, country: 'LV', zone: 'Europe/Riga', near: {} }, base || {}, { roadKnown: true, dirKnown: true });
  const signs = (ctx.signs || []).slice(), ref = { b1: true };
  let fee = null, maxstay = null;
  for (const s0 of read.signs || []) {
    const s = b1Norm(s0);
    if (!B1_KINDS.includes(s.kind)) continue;
    const cond = b1Cond(s.when);
    if ((s.kind === 'no_stopping' || s.kind === 'no_parking') && b1ForUs(s))
      signs.push({ kind: s.kind === 'no_stopping' ? 'no-stopping' : 'no-parking', at: -5, cond, sure: true, tow: s.tow, title: B1_NAME[s.kind], ref });
    else if (s.kind === 'no_parking_odd' || s.kind === 'no_parking_even')
      signs.push({ kind: 'no-parking', at: -5, cond: b1Parity(s.kind === 'no_parking_odd'), sure: true, tow: s.tow, title: B1_NAME[s.kind], ref });
    else if (s.kind === 'parking' || s.kind === 'paid_zone') {
      // Stāvvieta „tikai …” — mums tajā laikā stāvēt aizliegts
      if (!b1ForUs(s)) { signs.push({ kind: 'no-parking', at: -5, cond, sure: true, tow: s.tow, title: B1_NAME[s.kind] + ' — ' + b1Label(s), ref }); continue; }
      if (s.paid || s.kind === 'paid_zone') fee = { test: cond ? d => cond.test(d) : null, label: cond ? cond.ui : '' };
      if (s.max_stay_min != null) maxstay = Math.min(maxstay ?? Infinity, s.max_stay_min * 60000);
    }
  }
  ctx.signs = signs;
  ctx.mly = true;
  if (fee || maxstay) ctx.osm = Object.assign({}, ctx.osm || {}, fee ? { fee } : {}, maxstay ? { maxstay } : {});
  return ctx;
}

// Lēmums lietotnes kartītei (parkVerdict formā: state, headline, sub, until, remindAt, reasons, …)
function b1Decide(base, read, now = new Date()) {
  const doubt = b1Doubt(read);
  const lines = ((read && read.signs) || []).map(b1Norm).filter(s => B1_KINDS.includes(s.kind))
    .map(s => ({ level: 'info', text: b1Label(s), detail: s.plate_texts.length ? '„' + s.plate_texts.join('”, „') + '”' : '', src: 'tavs foto · AI nolasīja' }));
  if (doubt) return { state: 'unknown', headline: 'NEVAR DROŠI NOTEIKT', sub: doubt, until: null, from: null, remindAt: null, b1: true,
    reasons: lines.length ? lines : [{ level: 'info', text: 'Stāvēšanai nozīmīgas zīmes foto nav atrastas', src: 'tavs foto · AI nolasīja' }],
    confidence: 'low', confidenceText: 'Pārbaudi zīmes pats vai nofotografē vēlreiz', proof: null };
  const ctx = b1Context(base, read);
  if (B1_T.timesSetZone) B1_T.timesSetZone(ctx.zone || 'Europe/Riga');
  const v = B1_P.parkVerdict(ctx, now);
  const reasons = v.reasons.map(r => r.ref && r.ref.b1 ? Object.assign({}, r, { ref: null, src: 'tavs foto' }) : r);
  if (!lines.length) reasons.push({ level: 'info', text: 'Stāvēšanai nozīmīgas zīmes foto nav atrastas — pārbaudi, vai nofotografēji visas zīmes līdz krustojumam', src: 'tavs foto · AI nolasīja' });
  // Pilni teksti (ne salikti no gabaliem) — lai tulkojums (i18n.js) tos atrod
  const t = v.until ? B1_P.pkWhen(v.until, now) : '', paid = v.state === 'warn' && !!v.paid, check = v.state === 'warn' && !paid;
  // Z6: JĀ / NĒ pēc lēmuma laukiem (stop, paid), nevis pēc latviešu virsraksta teksta
  const head = v.state === 'no' ? (v.stop ? 'NĒ — apstāties aizliegts' : 'NĒ — stāvēt nedrīkst')
    : v.state === 'unknown' ? 'NEVAR DROŠI NOTEIKT'
      : paid ? (t ? `JĀ līdz ${t}, par maksu` : 'JĀ, par maksu') : check ? (t ? `JĀ līdz ${t}, bet pārbaudi` : 'JĀ, bet pārbaudi') : (t ? `JĀ līdz ${t}` : 'JĀ');
  return Object.assign({}, v, { headline: head, reasons: lines.concat(reasons), b1: true,
    confidenceText: 'Zīmes no tava foto nolasīja AI — pārbaudi, vai tās attiecas uz vietu, kur stāvi' });
}

if (typeof module !== 'undefined') module.exports = { B1_MIN_CONF, B1_KINDS, b1Norm, b1Doubt, b1Context, b1Decide, b1Label };
