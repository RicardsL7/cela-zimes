// B1 pilottests (01.12.2026): AI nolasītās zīmes → „drīkst / nedrīkst / nevar droši noteikt” un vērtējums pret pareizajām atbildēm.
//   • Lēmumu pieņem kods, nevis AI: aizliegumi — parking.js parkVerdict (tas pats, kas lietotnē), laiki — times.js parseCondition.
//   • Mūsu auto = parasts vieglais auto bez atļaujām (piem., nav invalīda, elektroauto, vēstniecības vai iedzīvotāja atļaujas).
//   • Drošības noteikums: ja kaut viena stāvēšanai nozīmīga zīme ir ar confidence < 0,8, nenolasāma papildzīme vai nesaprotams
//     laiks → „unsure” (NEVAR DROŠI NOTEIKT). „unsure” nekad nav nepareizs „drīkst”.
// Lieto: tools/b1-score.mjs (vērtējums) un tests/run.js. Bez tīkla, bez atslēgām.
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
const require = createRequire(import.meta.url);
const T = require('../times.js');
const P = require('../parking.js');

export const B1_PROMPT = JSON.parse(readFileSync(new URL('../supabase/functions/b1-pilot/prompt.json', import.meta.url), 'utf8'));
export const B1_MIN_CONF = 0.8;
export const B1_KINDS = ['no_stopping', 'no_parking', 'no_parking_odd', 'no_parking_even', 'parking', 'paid_zone', 'zone_end', 'restriction_end'];
// Cenas USD par 1M tokenu, ES (multi-region 'eu') galapunkts, pārbaudītas 01.12.2026 (B1 plāna „Avoti”)
export const B1_PRICES = {
  gemini: { in: 0.275, out: 1.65, name: 'Gemini 3.1 Flash-Lite (Vertex AI, eu)' },
  haiku: { in: 0.11, out: 0.55, name: 'Claude Haiku 5.5 (Vertex AI, eu)' },
};
const DEF = { when: null, only_for: [], except_for: [], max_stay_min: null, paid: false, tow: false, distance_m: null, plate_texts: [], plates_unreadable: false, confidence: 1, name: '' };
export const b1Norm = s => Object.assign({}, DEF, s);

// ---------- Shēmas pārbaude (AI atbilde, kas neatbilst shēmai, = kļūda) ----------
export function b1Validate(o) {
  const err = [];
  const isInt = v => Number.isInteger(v);
  const ENUM_V = B1_PROMPT.schema.properties.signs.items.properties.only_for.items.enum;
  if (!o || typeof o !== 'object' || Array.isArray(o)) return ['nav objekts'];
  if (typeof o.unreadable !== 'boolean') err.push('unreadable');
  if (!Array.isArray(o.signs)) return err.concat('signs');
  o.signs.forEach((s, i) => {
    const p = `signs[${i}].`;
    if (!s || typeof s !== 'object') { err.push(p); return; }
    if (!B1_KINDS.includes(s.kind) && s.kind !== 'other') err.push(p + 'kind');
    if (s.when != null && typeof s.when !== 'string') err.push(p + 'when');
    for (const k of ['only_for', 'except_for']) if (!Array.isArray(s[k]) || s[k].some(v => !ENUM_V.includes(v))) err.push(p + k);
    if (s.max_stay_min != null && !isInt(s.max_stay_min)) err.push(p + 'max_stay_min');
    if (s.distance_m != null && !isInt(s.distance_m)) err.push(p + 'distance_m');
    for (const k of ['paid', 'tow', 'plates_unreadable']) if (typeof s[k] !== 'boolean') err.push(p + k);
    if (!Array.isArray(s.plate_texts)) err.push(p + 'plate_texts');
    if (typeof s.confidence !== 'number' || s.confidence < 0 || s.confidence > 1) err.push(p + 'confidence');
  });
  return err;
}

// ---------- Lēmums ----------
const NOT_US = new Set(['disabled', 'ev', 'taxi', 'bus', 'truck', 'motorcycle', 'residents', 'permit', 'embassy', 'customers', 'other']);
// read = { signs, unreadable } (AI vai pareizā atbilde); at = Date. → { v: 'yes'|'no'|'unsure', why, paid, maxStay }
export function b1Verdict(read, at) {
  if (!read || read.unreadable) return { v: 'unsure', why: 'foto nav nolasāms' };
  const signs = (read.signs || []).map(b1Norm).filter(s => B1_KINDS.includes(s.kind));
  const low = signs.find(s => s.confidence < B1_MIN_CONF || s.plates_unreadable);
  if (low) return { v: 'unsure', why: `zīme „${low.kind}” nolasīta nedroši` };
  const conds = [];
  for (const s of signs) {
    if (s.when == null || /^\s*24\/7\s*$/.test(s.when)) { conds.push(null); continue; }
    const c = T.parseCondition(s.when);
    if (!c.known) return { v: 'unsure', why: `laiks „${s.when}” nav saprotams` };
    conds.push(c);
  }
  T.timesSetZone && T.timesSetZone('Europe/Riga');
  const on = i => !conds[i] || !!conds[i].test(at);
  const forUs = s => !(s.only_for.length && s.only_for.every(v => NOT_US.has(v)));      // „tikai kravas auto” uz mums neattiecas
  // 1) Aizliegumi — parking.js (tas pats lēmums kā lietotnē)
  const day = +new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Riga', day: 'numeric' }).format(at);
  const ctxSigns = [];
  signs.forEach((s, i) => {
    if (!forUs(s)) return;
    if (s.kind === 'no_stopping' || s.kind === 'no_parking') ctxSigns.push({ kind: s.kind === 'no_stopping' ? 'no-stopping' : 'no-parking', at: -5, cond: conds[i], sure: true, tow: s.tow });
    if ((s.kind === 'no_parking_odd' && day % 2 === 1) || (s.kind === 'no_parking_even' && day % 2 === 0))
      ctxSigns.push({ kind: 'no-parking', at: -5, cond: conds[i], sure: true, tow: s.tow });
  });
  const pv = P.parkVerdict({ signs: ctxSigns, roadKnown: true, dirKnown: true, mly: true, osmOk: true, acc: 6, country: 'LV', zone: 'Europe/Riga' }, at);
  if (pv.state === 'no') return { v: 'no', why: pv.headline };
  // 2) Stāvvieta „tikai …” (atļaujas, invalīdi, elektroauto u. c.) savā laikā — mums nē
  let paid = false, maxStay = null;
  for (let i = 0; i < signs.length; i++) {
    const s = signs[i];
    if (s.kind !== 'parking' && s.kind !== 'paid_zone') continue;
    if (!on(i)) continue;
    if (!forUs(s)) return { v: 'no', why: 'stāvvieta tikai: ' + s.only_for.join(', ') };
    if (s.paid || s.kind === 'paid_zone') paid = true;
    if (s.max_stay_min != null) maxStay = maxStay == null ? s.max_stay_min : Math.min(maxStay, s.max_stay_min);
  }
  if (pv.state !== 'ok') return { v: 'unsure', why: pv.headline };
  return { v: 'yes', why: pv.headline, paid, maxStay };
}

// ---------- Vērtējums ----------
const sameSet = (a, b) => a.length === b.length && a.every(x => b.includes(x));
function sameWhen(a, b) {
  if (a == null || b == null) return a == null && b == null;
  const ca = T.parseCondition(a), cb = T.parseCondition(b);
  if (!ca.known || !cb.known) return false;
  T.timesSetZone && T.timesSetZone('Europe/Riga');
  for (let h = 0; h < 7 * 24 * 4; h++) {                                 // visa nedēļa ik 15 min
    const d = new Date(Date.UTC(2026, 11, 7, 0, 0) - 2 * 3600e3 + h * 900e3);
    if (!!ca.test(d) !== !!cb.test(d)) return false;
  }
  return true;
}
// Vai AI zīme atbilst pareizajai (kind + visi papildzīmju lauki)
export function b1SignFieldsOk(t, m) {
  t = b1Norm(t); m = b1Norm(m);
  return sameWhen(t.when, m.when) && sameSet(t.only_for, m.only_for) && sameSet(t.except_for, m.except_for)
    && t.max_stay_min === m.max_stay_min && t.paid === m.paid && t.tow === m.tow;
}
const pct = (a, b) => b ? Math.round(1000 * a / b) / 10 : null;
const p90 = xs => { if (!xs.length) return null; const s = xs.slice().sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.ceil(0.9 * s.length) - 1)]; };

// results: [{ id, model, ok, out|error, ms, usage: { in, out } }]; truth = truth.json
export function b1Score(results, truth) {
  const by = {};
  for (const r of results) (by[r.model] = by[r.model] || []).push(r);
  const report = {};
  for (const [model, rows] of Object.entries(by)) {
    const m = { model, photos: 0, schemaErrors: 0, signs: 0, signsFound: 0, plateSigns: 0, plateOk: 0, hallucinated: 0, negatives: 0,
      decisions: 0, falseYes: 0, falseNo: 0, unsureWhenClear: 0, clearDecisions: 0, ms: [], tokIn: 0, tokOut: 0, details: [] };
    for (const r of rows) {
      const t = truth.photos[r.id];
      if (!t) continue;
      m.photos++;
      if (r.ms != null) m.ms.push(r.ms);
      if (r.usage) { m.tokIn += r.usage.in || 0; m.tokOut += r.usage.out || 0; }
      const errs = r.ok ? b1Validate(r.out) : ['kļūda: ' + (r.error || '?')];
      if (errs.length) m.schemaErrors++;
      const read = errs.length ? { signs: [], unreadable: true } : r.out;
      const want = t.signs.filter(s => !s.optional), opt = t.signs.filter(s => s.optional);
      const got = (read.signs || []).filter(s => B1_KINDS.includes(s.kind)).map(b1Norm);
      // Zīmes: katrai pareizajai — viena AI zīme ar to pašu kind (pārējās AI zīmes — lieka, ja nav optional)
      const left = got.slice();
      for (const w of want) {
        m.signs++;
        const k = left.findIndex(g => g.kind === w.kind);
        if (k < 0) continue;
        m.signsFound++;
        const g = left.splice(k, 1)[0];
        const hasPlate = w.when != null || (w.only_for || []).length || (w.except_for || []).length || w.max_stay_min != null || w.paid || w.tow;
        if (hasPlate) { m.plateSigns++; if (b1SignFieldsOk(w, g)) m.plateOk++; }
      }
      for (const o of opt) { const k = left.findIndex(g => g.kind === o.kind); if (k >= 0) left.splice(k, 1); }
      // dublikāti (tā pati zīme abās ielas pusēs) nav izdomātas zīmes
      const extra = left.filter(g => !want.some(w => w.kind === g.kind));
      if (!want.length) { m.negatives++; if (got.length) m.hallucinated++; }
      else if (extra.length) m.hallucinated++;
      // Lēmumi visos scenārijos
      const d = { id: r.id, verdicts: {} };
      for (const sc of truth.scenarios) {
        const at = new Date(sc.at), tv = b1Verdict({ signs: t.signs.filter(s => !s.optional), unreadable: false }, at), mv = b1Verdict(read, at);
        m.decisions++;
        if (tv.v !== 'unsure') m.clearDecisions++;
        if (mv.v === 'yes' && tv.v === 'no') m.falseYes++;
        if (mv.v === 'no' && tv.v === 'yes') m.falseNo++;
        if (mv.v === 'unsure' && tv.v !== 'unsure') m.unsureWhenClear++;
        d.verdicts[sc.id] = [tv.v, mv.v];
      }
      m.details.push(d);
    }
    const P_ = B1_PRICES[model] || { in: 0, out: 0 };
    const cost = (m.tokIn * P_.in + m.tokOut * P_.out) / 1e6;
    report[model] = {
      model, name: P_.name || model, photos: m.photos,
      falseYes: m.falseYes, falseNo: m.falseNo,
      signRecallPct: pct(m.signsFound, m.signs), plateOkPct: pct(m.plateOk, m.plateSigns),
      unsureWhenClearPct: pct(m.unsureWhenClear, m.clearDecisions), hallucinatedPhotos: m.hallucinated, negatives: m.negatives,
      schemaErrors: m.schemaErrors, p90ms: p90(m.ms), costUsd: Math.round(cost * 1e6) / 1e6,
      costPer1000Usd: m.photos ? Math.round(cost / m.photos * 1000 * 100) / 100 : null,
      pass: m.falseYes === 0 && pct(m.signsFound, m.signs) >= 95 && (m.plateSigns ? pct(m.plateOk, m.plateSigns) >= 90 : true)
        && pct(m.unsureWhenClear, m.clearDecisions) <= 15 && m.hallucinated === 0 && (p90(m.ms) ?? 0) <= 6000,
      details: m.details,
    };
  }
  return report;
}

// Tabula tekstā (latviski) — īpašniekam
export function b1Table(report) {
  const rows = Object.values(report);
  const L = [['Mērījums', 'Prasība', ...rows.map(r => r.name)]];
  const v = (f, fmt = x => x == null ? '—' : String(x)) => rows.map(r => fmt(r[f]));
  L.push(['Nepareizs „JĀ, drīkst”', '0', ...v('falseYes')]);
  L.push(['Zīmes atrastas', '≥ 95 %', ...v('signRecallPct', x => x == null ? '—' : x + ' %')]);
  L.push(['Papildzīmes pareizi', '≥ 90 %', ...v('plateOkPct', x => x == null ? '—' : x + ' %')]);
  L.push(['„Nevar noteikt”, kad var', '≤ 15 %', ...v('unsureWhenClearPct', x => x == null ? '—' : x + ' %')]);
  L.push(['Foto ar izdomātām zīmēm', '0', ...v('hallucinatedPhotos')]);
  L.push(['Nepareizs „NĒ”', '(info)', ...v('falseNo')]);
  L.push(['Shēmas kļūdas', '(info)', ...v('schemaErrors')]);
  L.push(['Laiks, 90. procentile', '≤ 6 s', ...v('p90ms', x => x == null ? '—' : (x / 1000).toFixed(1) + ' s')]);
  L.push(['Izmaksas uz 1000 foto', '(info)', ...v('costPer1000Usd', x => x == null ? '—' : x.toFixed(2) + ' USD')]);
  L.push(['Atbilst prasībām', '', ...v('pass', x => x ? 'JĀ' : 'NĒ')]);
  return L.map(r => '| ' + r.join(' | ') + ' |').join('\n').replace(/\n/, '\n| ' + L[0].map(() => '---').join(' | ') + ' |\n');
}
