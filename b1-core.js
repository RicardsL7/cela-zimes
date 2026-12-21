// Ceļa Zīmes — B1 (01.12.2026): AI nolasītās zīmes no lietotāja foto → stāvēšanas lēmums. Tīras funkcijas (bez DOM, bez tīkla).
//   • AI (Gemini, instrukcija p2) tikai NOLASA zīmes JSON formā (supabase/functions/b1-pilot/prompt.json shēma).
//   • Lēmumu pieņem parking.js parkVerdict — tas pats kods kā „Vai drīkstu šeit stāvēt?”: foto zīmes kļūst par ctx.signs
//     („tikai ar atļaujām / invalīdiem / elektroauto” stāvvieta mums = stāvēt aizliegts tajā laikā), maksa un ilgums — kā OSM.
//   • Drošība: ja kaut viena stāvēšanai nozīmīga zīme nolasīta ar confidence < 0,8, papildzīme nav nolasāma vai laiks nav
//     saprotams → „NEVAR DROŠI NOTEIKT”. Mūsu auto = parasts vieglais auto bez atļaujām.
// Pārlūkā — klasisks skripts pēc parking.js (globālie parseCondition, parkVerdict, pkWhen); Node — require (tests, tools).
const B1_MIN_CONF = 0.8;
const B1_KINDS = ['no_stopping', 'no_parking', 'no_parking_odd', 'no_parking_even', 'parking', 'paid_zone', 'zone_end', 'restriction_end'];
// 21.12 (foto tests): „tikai klientiem” (veikala stāvvieta) mums NAV aizliegums — tas ir „JĀ, bet pārbaudi: tikai klientiem”
const B1_NOT_US = ['disabled', 'ev', 'taxi', 'bus', 'truck', 'motorcycle', 'residents', 'permit', 'embassy', 'other'];
const B1_DEF = { when: null, only_for: [], except_for: [], max_stay_min: null, paid: false, tow: false, distance_m: null, plate_texts: [], plates_unreadable: false, confidence: 1, name: '',
  zone: false, free_min: null, disc: false };
// 21.12: ne-ceļa plāksnes (videonovērošana, datu pārzinis, reklāma, kontakti) — nav papildzīmes, nerādām un nelietojam
const B1_NOT_ROAD = /pārzin|juridisk|datu\s*aizsardz|personas\s*dat|videonov|novērošan|@|www\.|https?:|tālr|\+\d{3}\s?\d|\bSIA\b/i;
const b1PlateOk = t => typeof t === 'string' && t.trim() !== '' && t.length <= 160 && !B1_NOT_ROAD.test(t);
const B1_NAME = { no_stopping: 'Apstāties aizliegts', no_parking: 'Stāvēt aizliegts', no_parking_odd: 'Stāvēt aizliegts nepāra datumos',
  no_parking_even: 'Stāvēt aizliegts pāra datumos', parking: 'Stāvvieta', paid_zone: 'Maksas stāvvietu zona', zone_end: 'Zonas beigas',
  restriction_end: 'Aizlieguma beigas' };
const B1_FOR = { disabled: 'invalīdiem', ev: 'elektroauto', taxi: 'taksometriem', bus: 'autobusiem', truck: 'kravas auto', motorcycle: 'motocikliem',
  residents: 'iedzīvotājiem', permit: 'ar atļauju', embassy: 'vēstniecībām', customers: 'klientiem', other: 'citiem' };

const B1_T = typeof parseCondition === 'function' ? { parseCondition, timesSetZone: typeof timesSetZone === 'function' ? timesSetZone : null } : require('./times.js');
const B1_P = typeof parkVerdict === 'function' ? { parkVerdict, pkWhen } : require('./parking.js');

function b1Norm(s) {
  const n = Object.assign({}, B1_DEF, s);
  n.plate_texts = (Array.isArray(n.plate_texts) ? n.plate_texts : []).filter(b1PlateOk);
  return n;
}
// „ZONA” zīme darbojas visā zonā līdz zonas beigu zīmei (ne tikai līdz krustojumam). p3: lauks zone; p2: teksts „ZONA”.
const b1IsZone = s => s.zone === true || /\bZONA\b/i.test(s.name || '') || s.plate_texts.some(t => /^\s*ZONA\s*$/i.test(t));
// „Iebraukt aizliegts” (p3: kind no_entry; p2: other + nosaukums)
const b1IsNoEntry = s => s.kind === 'no_entry' || (s.kind === 'other' && /no[\s_-]*entry|do not enter|iebraukt aizliegts/i.test(s.name || ''));
// ---------- 21.12: „Man ir atļauja” (glabājas TIKAI ierīcē; sign-read.js b1PermitsLoad) ----------
// Atļauja: { kind: 'permit'|'residents'|'disabled'|'ev'|'customers', name: 'DzĪB "Anniņmuižas nami"' }
const B1_PERMIT_KINDS = ['permit', 'residents', 'disabled', 'ev', 'customers'];
const B1_PERMIT_NAME = { permit: 'Atļauja', residents: 'Iedzīvotāja atļauja', disabled: 'Invalīda karte', ev: 'Elektroauto', customers: 'Klients' };
const B1_PERMIT_STOP = new Set(['tikai', 'iznemot', 'atlauju', 'atlaujam', 'atlaujas', 'atlauja', 'transportam', 'transportlidzekliem',
  'auto', 'automasinam', 'stavvieta', 'stavvietas', 'karte', 'kartem', 'kartes', 'iedzivotajiem', 'iedzivotaju', 'iedzivotaja', 'iedzivotajs', 'klientiem', 'klients', 'the', 'and']);
const b1Fold = t => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
// Audits 21.12 Nr. 3 — vārdu grupas atļaujas sakritībai:
//   juridiskā forma (DzĪB, SIA …) — nav obligāta nevienā pusē;
//   vispārīgi vārdi (Rīga, centrs, nami, iela, klienti, viesi …) — jāsakrīt, bet paši neidentificē (vajag vēl kādu vārdu);
//   precīzie (skaitļi, viena burta zonas, „R1”) — jāsakrīt tieši abos virzienos (māja 2 ≠ māja 1, zona A ≠ zona B).
const B1_PERMIT_LEGAL = new Set(['dzib', 'dzik', 'sia', 'as', 'biedriba', 'biedribas', 'biedribai', 'pkb', 'mtb', 'nbs']);
const B1_PERMIT_GENERIC = new Set(['riga', 'rigas', 'centrs', 'centra', 'centru', 'nami', 'nams', 'namu', 'maja', 'majas', 'maju', 'iela', 'ielas',
  'zona', 'zonas', 'zonai', 'zone', 'pasvaldiba', 'pasvaldibas', 'dome', 'domes', 'parks', 'parka', 'bez', 'maksas', 'laika', 'darba',
  'city', 'only', 'except', 'korpuss', 'korpusa', 'kvartals', 'kvartala', 'maja', 'nr']);
const B1_PERMIT_GENERIC_ROOT = /^(klient|pircej|apmeklet|viesi|viesn|veikal|customer|client|guest|shop|store|visitor|resident|iedzivot|darbinie|staff|employ)/;
const b1Generic = w => B1_PERMIT_GENERIC.has(w) || B1_PERMIT_GENERIC_ROOT.test(w);
// Divu burtu vārdi, kas nav kodi (saikļi, prievārdi, „Nr.”) — citi divu burtu vārdi („RA”, „II”) ir precīzi
const B1_SHORT_WORDS = new Set(['ar', 'un', 'no', 'uz', 'pa', 'ir', 'nr', 'as', 'to', 'of', 'in', 'on', 'at', 'by', 'or', 'an', 'if', 'ja', 'ka', 'ne', 'pr', 'st', 'iz']);
const b1Exact = w => /^\d+$/.test(w) || w.length === 1 || (w.length === 2 && !B1_SHORT_WORDS.has(w)) || (/\d/.test(w) && /[a-z]/.test(w));
// Laiks un ilgums („19-8”, „7.00-18.00”, „1,5 h”, „90 min”) neidentificē atļauju — pirms salīdzināšanas izmet
const b1NoTimes = t => String(t || '').replace(/\d{1,2}[:.]\d{2}\s*[-–—]\s*\d{1,2}[:.]\d{2}/g, ' ').replace(/(^|\s)\d{1,2}\s*[-–—]\s*\d{1,2}(?=[\s.,;!]|$)/g, ' ')
  .replace(/\d+(?:[.,]\d+)?\s*(?:h|min|st|stundas?|minūtes?|minutes?)(?=[\s.,;!]|$)/gi, ' ');
// Zonas / mājas / korpusa apzīmējums jebkurā plāksnē („Zona B”, „Mājai Nr. 2”) — jāsakrīt arī tad, ja tas nav izņēmuma plāksnē
const B1_MARK_RE = /^(zona|zonas|zonai|zone|maja|majai|majas|nr|korpuss|korpusa|korpusam|kvartals|kvartala|sekcija|sekcijas|maju)$/;
// Vārdi no teksta → { words: nozīmīgie (≥ 3 burti, bez „tikai”, „atļauja”, juridiskās formas), exact: precīzie }
function b1PermitTokens(text) {
  const t = b1Fold(b1NoTimes(text)).split(' ').filter(Boolean);
  return { words: t.filter(w => !b1Exact(w) && w.length >= 3 && !B1_PERMIT_STOP.has(w) && !B1_PERMIT_LEGAL.has(w)), exact: t.filter(b1Exact) };
}
const b1PermitWords = name => b1PermitTokens(name).words;
const b1Distinct = words => words.filter(w => !b1Generic(w));
// Identificējošs: ne vispārīgs vārds vai kods ar burtiem un cipariem („R1”, „A12”) — tīrs skaitlis vai viens burts vien nepietiek
const b1HasId = T => b1Distinct(T.words).length > 0;   // kods vien („R1”) neidentificē — tāds var būt vairākās pilsētās
function b1Marks(text) {
  const t = b1Fold(b1NoTimes(text)).split(' ').filter(Boolean), out = [];
  for (let i = 0; i < t.length - 1; i++) if (B1_MARK_RE.test(t[i])) { let j = i + 1; if (t[j] === 'nr' && j + 1 < t.length) j++; if (b1Exact(t[j])) out.push(t[j]); }
  return out;
}
// Vārds tekstā ar locījumu: ≤ 5 burti — tieši; garākiem kopīgs sākums ≥ garums − 2 („iedzīvotāja” ~ „iedzīvotājiem”)
function b1WordIn(w, words) {
  if (w.length <= 5) return words.some(x => x === w || (w.length >= 4 && x.length - w.length <= 2 && x.length - w.length >= -2 && (x.startsWith(w) || w.startsWith(x))));
  const k = w.length - 2;
  return words.some(x => x === w || (x.length >= k && x.slice(0, k) === w.slice(0, k)));
}
const B1_EXEMPT_RE = /tikai|izņemot|iznemot|atļauj|atlauj|iedzīvotāj|iedzivotaj|klient|apmeklētāj|apmekletaj|pircēj|viesi|only|except|permit|resident/i;
const B1_QUOTE_RE = /[„"“”«»]/;
// Zīmes plāksnes, kas attiecas uz izņēmumu: ar izņēmuma vārdu vai nosaukumu pēdiņās (citādi — visas)
function b1PermitPlates(s) {
  const pl = s.plate_texts.filter(t => B1_EXEMPT_RE.test(t) || B1_QUOTE_RE.test(t));
  return pl.length ? pl : s.plate_texts;
}
// Zīmes „tikai …” / „izņemot …” un mūsu atļaujas → { sure, permit } | { maybe } | null
//   sure (audits 21.12 Nr. 3 — nepareizs „JĀ” ir dārgākā kļūda, tāpēc stingri):
//     • invalīda karte / elektroauto — pēc veida (tie der jebkur);
//     • nosaukta atļauja / iedzīvotāja atļauja — zīme prasa atļauju vai iedzīvotāja atļauju (NE „other”, piem. „domes transportam”);
//       VISI izņēmuma plāksnes nozīmīgie vārdi ir atļaujas nosaukumā UN visi atļaujas vārdi ir zīmē; precīzie (skaitļi,
//       burti) sakrīt tieši abos virzienos; abās pusēs ir identificējošs (ne vispārīgs) vārds;
//     • klienta atļauja — tikai ar veikala nosaukumu: tā identificējošie vārdi tieši (bez locījuma) ir plāksnē par klientiem;
//   maybe: zīme prasa atļauju / iedzīvotāja atļauju, bet droši nesakrīt (vai uz zīmes nav nosaukuma).
function b1PermitMatch(s, permits) {
  const cats = s.kind === 'parking' || s.kind === 'paid_zone' ? s.only_for : s.except_for;
  if (!cats || !cats.length || !Array.isArray(permits) || !permits.length) return null;
  const A = b1PermitTokens(s.plate_texts.join(' ')), K = b1PermitTokens(b1PermitPlates(s).join(' '));
  for (const x of b1Marks(s.plate_texts.join(' '))) if (!K.exact.includes(x)) K.exact.push(x);
  for (const p of permits) {
    if (!p || !B1_PERMIT_KINDS.includes(p.kind)) continue;
    if ((p.kind === 'disabled' || p.kind === 'ev') && cats.includes(p.kind)) return { sure: true, permit: p };
    const P = b1PermitTokens(p.name), DP = b1Distinct(P.words);   // DP — klientam (veikala nosaukums)
    if (p.kind === 'customers') {
      const plate = b1Fold(s.plate_texts.filter(t => B1_EXEMPT_RE.test(t)).join(' ')).split(' ');
      if (cats.includes('customers') && DP.length && DP.every(x => plate.includes(x)) && P.exact.every(x => plate.includes(x))) return { sure: true, permit: p };
      continue;
    }
    if ((p.kind === 'permit' || p.kind === 'residents') && (cats.includes('permit') || cats.includes('residents'))) {
      if (b1HasId(P) && b1HasId(K)
        && K.words.every(x => b1WordIn(x, P.words)) && P.words.every(x => b1WordIn(x, A.words))
        && K.exact.every(x => P.exact.includes(x)) && P.exact.every(x => A.exact.includes(x))) return { sure: true, permit: p };
    }
  }
  return cats.some(c => c === 'permit' || c === 'residents') ? { maybe: true } : null;
}
// Ieteikums pogai „Man ir šī atļauja”: veids un nosaukums no zīmes teksta. Audits 21.12 Nr. 3: tikai, ja tādu atļauju var
// droši salīdzināt (ne „other”; nosaukumā ir identificējošs vārds) — citādi poga tikai radītu atļauju, kas nekad nesakrīt.
function b1PermitSuggest(s) {
  const cats = s.kind === 'parking' || s.kind === 'paid_zone' ? s.only_for : s.except_for;
  const kind = ['disabled', 'ev', 'residents', 'permit'].find(k => cats.includes(k)) || null;
  if (!kind) return null;
  if (kind === 'disabled' || kind === 'ev') return { kind, name: '' };
  const name = b1PermitPlates(s).map(t => t.replace(/^\s*(tikai|izņemot)\s+(ar\s+)?/i, '').replace(/(^|\s+)(ar\s+)?(atļaujām|atļaujas|atļauju|transportam)\.?\s*$/i, '').trim())
    .filter(Boolean).join(' ');
  return b1Distinct(b1PermitWords(name)).length ? { kind, name } : null;
}

// Laika aizliegums plāksnes TEKSTĀ („Periodā 00:00 - 6:00 autostāvvietu izmantot aizliegts!”) → opening_hours vai null
function b1TextBan(s) {
  for (const t of s.plate_texts) {
    const m = /(\d{1,2})[:.](\d{2})\s*[-–—]\s*(\d{1,2})[:.](\d{2})[^.!]*aizliegt/i.exec(t);
    if (m) return `${m[1].padStart(2, '0')}:${m[2]}-${m[3].padStart(2, '0')}:${m[4]}`;
  }
  return null;
}
// Bezmaksas laiks („45 min. bez maksas norādot stāvēšanas laiku”, „bezmaksas laiks līdz 1.5 h”) — tas NAV maksimālais laiks:
// pēc tā stāvēt drīkst, bet par maksu. → { min, disc } vai null
function b1Free(s) {
  const all = s.plate_texts.join(' · ');
  let min = Number.isInteger(s.free_min) && s.free_min > 0 ? s.free_min : null;
  if (min == null) {
    const m = /(\d+(?:[.,]\d+)?)\s*(h|st\.?|stund\w*|min\.?\w*)\s*bez\s*maksas/i.exec(all)
      || /bez\s*maksas\s*laiks\s*(?:līdz\s*)?(\d+(?:[.,]\d+)?)\s*(h|st\.?|stund\w*|min\.?\w*)/i.exec(all)
      || /bezmaksas\s*laiks\s*(?:līdz\s*)?(\d+(?:[.,]\d+)?)\s*(h|st\.?|stund\w*|min\.?\w*)/i.exec(all);
    if (m) { const v = parseFloat(m[1].replace(',', '.')); min = Math.round(/^min/i.test(m[2]) ? v : v * 60); }
  }
  if (!(min > 0)) return null;
  return { min, disc: s.disc === true || /norādot\s+(?:stāvēšanas\s+)?(?:sākuma\s+|ierašanās\s+)?laiku|stāvēšanas\s+(?:disk|pulkst)|stāvdisk/i.test(all) };
}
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
    s.max_stay_min != null && !(b1Free(s) && (s.paid || s.kind === 'paid_zone')) ? 'līdz ' + (s.max_stay_min % 60 ? s.max_stay_min + ' min' : s.max_stay_min / 60 + ' h') : '',
    s.paid ? 'par maksu' : '', s.tow ? 'evakuācija' : ''].filter(Boolean).join(' · ');
}

// AI nolasījums → parkVerdict konteksts (foto zīmes + vietas noteikumi no base, ja ir)
function b1Context(base, read, permits) {
  // Zīmes ir foto — ceļa un virziena dati tām nav vajadzīgi (pārejas, krustojumi u. c. no base paliek, ja zināmi)
  const ctx = Object.assign({ osmOk: true, acc: 6, country: 'LV', zone: 'Europe/Riga', near: {} }, base || {}, { roadKnown: true, dirKnown: true });
  const signs = (ctx.signs || []).slice(), ref = { b1: true };
  let fee = null, maxstay = null;
  for (const s0 of read.signs || []) {
    const s = b1Norm(s0);
    if (!B1_KINDS.includes(s.kind)) continue;
    const cond = b1Cond(s.when);
    const pm = b1PermitMatch(s, permits);
    if (pm && pm.sure) { ctx.b1Permit = pm.permit; ctx.b1PermitSign = s; }
    else if (pm && pm.maybe) ctx.b1PermitMaybe = s;
    if ((s.kind === 'no_stopping' || s.kind === 'no_parking') && pm && pm.sure) continue;          // „izņemot ar …” — tava atļauja
    if ((s.kind === 'no_stopping' || s.kind === 'no_parking') && b1ForUs(s))
      signs.push({ kind: s.kind === 'no_stopping' ? 'no-stopping' : 'no-parking', at: -5, cond, sure: true, tow: s.tow, title: B1_NAME[s.kind], ref });
    else if (s.kind === 'no_parking_odd' || s.kind === 'no_parking_even')
      signs.push({ kind: 'no-parking', at: -5, cond: b1Parity(s.kind === 'no_parking_odd'), sure: true, tow: s.tow, title: B1_NAME[s.kind], ref });
    else if (s.kind === 'parking' || s.kind === 'paid_zone') {
      // Stāvvieta „tikai …” (atļaujas, invalīdi, …) — mums tajā laikā stāvēt aizliegts
      if (!b1ForUs(s) && !(pm && pm.sure)) { signs.push({ kind: 'no-parking', at: -5, cond, sure: true, tow: s.tow, title: B1_NAME[s.kind] + ' — ' + b1Label(s), ref }); continue; }
      const free = b1Free(s);
      if (s.paid || s.kind === 'paid_zone') fee = { test: cond ? d => cond.test(d) : null, label: cond ? cond.ui : '' };
      // Bezmaksas laiks nav maksimālais laiks (AI to dažreiz liek max_stay_min) — pēc tā maksā, nevis jābrauc prom
      if (free) ctx.b1Free = free;
      // bez maksas symbola „N min bez maksas” = drīkst N min (maksimālais laiks)
      const lim = free && fee ? null : s.max_stay_min != null ? s.max_stay_min : free ? free.min : null;
      if (lim != null) maxstay = Math.min(maxstay ?? Infinity, lim * 60000);
      if (s.only_for.includes('customers')) ctx.b1Customers = true;
      const tb = b1TextBan(s), tc = tb ? b1Cond(tb) : null;
      if (tc) signs.push({ kind: 'no-parking', at: -5, cond: tc, sure: true, title: 'Stāvēt aizliegts', ref });
      if (fee || maxstay) ctx.b1PhotoRules = true;
    }
  }
  ctx.signs = signs;
  ctx.mly = true;
  if (fee || maxstay) ctx.osm = Object.assign({}, ctx.osm || {}, fee ? { fee } : {}, maxstay ? { maxstay } : {});
  return ctx;
}

// 21.12: foto kvalitāte PIRMS sūtīšanas (tīra funkcija). rgba — samazināts attēls (≤ 320 px garākajā malā), Uint8ClampedArray.
// Gaišums: 95. procentile (atstarojošās zīmes naktī ir gaišākā vieta); asums: |Laplace| 99. procentile.
// Robežas no 21.12 nakts testa (7 foto: gaišums ≥ 87, asums ≥ 80; mākslīgi tumši ≤ 43, stipri izplūduši ≤ 13).
const B1_DARK = 50, B1_BLUR = 20;
function b1Quality(rgba, w, h) {
  const n = w * h, y = new Float32Array(n);
  for (let i = 0; i < n; i++) y[i] = 0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2];
  const pct = (arr, p) => { const a = Array.from(arr).sort((x, z) => x - z); return a.length ? a[Math.min(a.length - 1, Math.floor(p * a.length))] : 0; };
  const lap = [];
  for (let r = 1; r < h - 1; r++) for (let c = 1; c < w - 1; c++) {
    const i = r * w + c;
    lap.push(Math.abs(-4 * y[i] + y[i - 1] + y[i + 1] + y[i - w] + y[i + w]));
  }
  const bright = pct(y, 0.95), sharp = pct(lap, 0.99);
  return { bright: Math.round(bright), sharp: Math.round(sharp), dark: bright < B1_DARK, blurry: bright >= B1_DARK && sharp < B1_BLUR };
}

// Lēmums lietotnes kartītei (parkVerdict formā: state, headline, sub, until, remindAt, reasons, …)
function b1Decide(base, read, now = new Date(), opts = {}) {
  const permits = Array.isArray(opts.permits) ? opts.permits : typeof b1PermitsLoad === 'function' ? b1PermitsLoad() : [];
  const doubt = b1Doubt(read);
  const all = ((read && read.signs) || []).map(b1Norm);
  const lines = all.filter(s => B1_KINDS.includes(s.kind))
    .map(s => ({ level: 'info', text: b1Label(s), detail: s.plate_texts.length ? '„' + s.plate_texts.join('”, „') + '”' : '', src: 'tavs foto · AI nolasīja' }));
  // 21.12: „Iebraukt aizliegts” blakus — pieminam (stāvēšanu tieši nenosaka, bet bez atļaujas tur iebraukt nedrīkst)
  for (const s of all.filter(b1IsNoEntry))
    lines.push({ level: 'warn', text: s.except_for.length ? 'Iebraukt aizliegts · izņemot ' + s.except_for.map(v => B1_FOR[v] || v).join(', ') : 'Iebraukt aizliegts',
      detail: s.plate_texts.length ? '„' + s.plate_texts.join('”, „') + '”' : '', src: 'tavs foto · AI nolasīja' });
  if (doubt) return { state: 'unknown', headline: 'NEVAR DROŠI NOTEIKT', sub: doubt, until: null, from: null, remindAt: null, b1: true,
    reasons: lines.length ? lines : [{ level: 'info', text: 'Stāvēšanai nozīmīgas zīmes foto nav atrastas', src: 'tavs foto · AI nolasīja' }],
    confidence: 'low', confidenceText: 'Pārbaudi zīmes pats vai nofotografē vēlreiz', proof: null };
  const ctx = b1Context(base, read, permits);
  if (B1_T.timesSetZone) B1_T.timesSetZone(ctx.zone || 'Europe/Riga');
  const v = Object.assign({}, B1_P.parkVerdict(ctx, now));
  // Maksa / ilgums no foto (parkVerdict tos sauc par OpenStreetMap, jo tie iet caur ctx.osm)
  const photoRule = r => ctx.b1PhotoRules && r.src === 'OpenStreetMap' && /^(Maksas stāvēšana|Maksimālais stāvēšanas laiks|Šobrīd bez maksas)/.test(r.text);
  const reasons = v.reasons.map(r => r.ref && r.ref.b1 ? Object.assign({}, r, { ref: null, src: 'tavs foto' }) : photoRule(r) ? Object.assign({}, r, { src: 'tavs foto' }) : r);
  if (!lines.length) reasons.push({ level: 'info', text: 'Stāvēšanai nozīmīgas zīmes foto nav atrastas — pārbaudi, vai nofotografēji visas zīmes līdz krustojumam', src: 'tavs foto · AI nolasīja' });
  // Foto zīmei attālums nav zināms („5 m aiz tevis” bija tikai iekšēja vieta): ZONA — visā zonā, citādi — līdz krustojumam
  const zone = all.some(s => (s.kind === 'no_stopping' || s.kind === 'no_parking' || s.kind === 'parking') && b1IsZone(s));
  if (v.state === 'no' && /\(līdz krustojumam\)$/.test(v.sub || ''))
    v.sub = zone ? 'Visu diennakti · visā zonā līdz zonas beigu zīmei' : 'Visu diennakti · no zīmes līdz tuvākajam krustojumam';
  for (const r of reasons) if (/^zīme \d+ m aiz tevis/.test(r.src || '')) r.src = zone ? 'tavs foto · visā zonā' : 'tavs foto';
  if (ctx.b1Customers) { reasons.push({ level: 'warn', text: 'Tikai klientiem', src: 'tavs foto' }); if (v.state === 'ok') v.state = 'warn'; }
  if (all.some(b1IsNoEntry) && v.state === 'ok') v.state = 'warn';
  // 21.12: atļauja (tikai ierīcē) — „JĀ — tev ir atļauja” (oranžs: derīgumu un redzamību lietotne nezina)
  const permitYes = !!ctx.b1Permit && v.state !== 'no' && v.state !== 'unknown';
  if (ctx.b1Permit) {
    const nm = ctx.b1Permit.name ? '„' + ctx.b1Permit.name + '”' : B1_PERMIT_NAME[ctx.b1Permit.kind];
    reasons.unshift({ level: 'ok', text: 'Tava atļauja sakrīt ar zīmi: ' + nm, detail: 'saglabāta tikai šajā ierīcē', src: 'tavs foto' });
    if (v.state === 'ok') v.state = 'warn';
  } else if (ctx.b1PermitMaybe && v.state === 'no')
    reasons.push({ level: 'info', text: 'Ja tev ir šīs vietas atļauja, te drīkst stāvēt — pārbaudi, vai tā der šai zīmei', src: 'tavs foto' });
  const askSign = all.find(s => B1_KINDS.includes(s.kind) && b1PermitSuggest(s));
  const ask = !ctx.b1Permit && askSign ? b1PermitSuggest(askSign) : null;
  // Bezmaksas laiks maksas stāvvietā: „JĀ, 45 min bez maksas” + norādi ierašanās laiku; pēc tam — par maksu
  const free = v.state !== 'no' && v.state !== 'unknown' && v.paid ? ctx.b1Free : null;
  let freeEnd = null;
  if (free) {
    freeEnd = new Date(now.getTime() + free.min * 60000);
    if (v.until && v.until < freeEnd) freeEnd = null;                 // aizliegums sākas agrāk — tas ir svarīgāks
  }
  // Pilni teksti (ne salikti no gabaliem) — lai tulkojums (i18n.js) tos atrod
  const t = v.until ? B1_P.pkWhen(v.until, now) : '', paid = v.state === 'warn' && !!v.paid, check = v.state === 'warn' && !paid;
  const fm = free ? (free.min % 60 ? free.min + ' min' : free.min / 60 + ' h') : '';
  // Z6: JĀ / NĒ pēc lēmuma laukiem (stop, paid), nevis pēc latviešu virsraksta teksta
  const head = v.state === 'no' ? (v.stop ? 'NĒ — apstāties aizliegts' : 'NĒ — stāvēt nedrīkst')
    : v.state === 'unknown' ? 'NEVAR DROŠI NOTEIKT'
      : permitYes && !freeEnd && !t ? 'JĀ — tev ir atļauja'
      : freeEnd ? `JĀ, ${fm} bez maksas`
        : paid ? (t ? `JĀ līdz ${t}, par maksu` : 'JĀ, par maksu') : check ? (t ? `JĀ līdz ${t}, bet pārbaudi` : 'JĀ, bet pārbaudi') : (t ? `JĀ līdz ${t}` : 'JĀ');
  if (freeEnd) {
    const fe = B1_P.pkWhen(freeEnd, now);
    v.sub = free.disc ? `Norādi ierašanās laiku (stāvēšanas disks) · bez maksas līdz ${fe}, pēc tam par maksu` : `Bez maksas līdz ${fe}, pēc tam par maksu`;
    v.freeUntil = freeEnd;
    reasons.unshift({ level: 'warn', text: free.disc ? `Pirmās ${fm} bez maksas, ja norādi ierašanās laiku (stāvēšanas disks vai pulkstenis aiz stikla); pēc tam — par maksu` : `Pirmās ${fm} bez maksas; pēc tam — par maksu`, src: 'tavs foto' });
  }
  if (permitYes && !freeEnd) {
    const nm = ctx.b1Permit.name ? '„' + ctx.b1Permit.name + '”' : B1_PERMIT_NAME[ctx.b1Permit.kind];
    v.sub = t ? `līdz ${t} · ${nm} · pārliecinies, ka atļauja ir derīga un redzama` : `${nm} · pārliecinies, ka atļauja ir derīga un redzama`;
  }
  // 21.12: atgādinājumi — bezmaksas laika beigas UN aizlieguma / maks. laika sākums (15 min pirms; ja tuvāk — 5 min)
  const rem = [];
  const before = d => new Date(d.getTime() - (d - now > 40 * 60000 ? 15 : 5) * 60000);
  if (freeEnd) rem.push({ at: before(freeEnd), end: freeEnd, kind: 'free', text: `Beidzas bezmaksas laiks (${B1_P.pkWhen(freeEnd, now)}) — samaksā vai pārliec mašīnu` });
  if (v.until && v.state !== 'no' && v.state !== 'unknown') {
    const banSoon = reasons.some(r => /^No .* te stāvēt būs aizliegts$/.test(r.text));
    rem.push({ at: before(v.until), end: v.until, kind: banSoon ? 'ban' : 'max',
      text: banSoon ? `No ${t} stāvēt aizliegts — pārliec mašīnu` : `Beidzas atļautais stāvēšanas laiks (${t}) — pārliec mašīnu` });
  }
  v.reminders = rem.filter(r => r.at > now).sort((a, b) => a.at - b.at);
  v.remindAt = v.reminders.length ? v.reminders[0].at : null;
  // 21.12: „Kāpēc tā?” — zīmes, no kurām nāk lēmums (AI rāmis box: [ymin, xmin, ymax, xmax] 0…1000, p4)
  const active = s => { const c = b1Cond(s.when); return !c || !!c.test(now); };
  const decisive = s => v.state === 'no'
    ? ((s.kind === 'no_stopping' || s.kind === 'no_parking' || s.kind === 'no_parking_odd' || s.kind === 'no_parking_even') && active(s)) || ((s.kind === 'parking' || s.kind === 'paid_zone') && !b1ForUs(s) && !(b1PermitMatch(s, permits) || {}).sure) || (s.kind === 'parking' && !!b1TextBan(s))
    : s.kind === 'parking' || s.kind === 'paid_zone' || s.kind === 'zone_end' || s.kind === 'restriction_end' || (ctx.b1Permit && s === ctx.b1PermitSign);
  const boxOk = b => Array.isArray(b) && b.length === 4 && b.every(x => typeof x === 'number' && x >= 0 && x <= 1000) && b[2] > b[0] && b[3] > b[1];
  v.b1Boxes = all.filter(s => (B1_KINDS.includes(s.kind) || b1IsNoEntry(s)) && boxOk(s.box)).map(s => ({ box: s.box, main: !!decisive(s), label: b1Label(s) }));
  return Object.assign({}, v, { headline: head, reasons: lines.concat(reasons), b1: true, b1Ask: ask,
    confidenceText: 'Zīmes no tava foto nolasīja AI — pārbaudi, vai tās attiecas uz vietu, kur stāvi' });
}

if (typeof module !== 'undefined') module.exports = { B1_MIN_CONF, B1_KINDS, b1Norm, b1Doubt, b1Context, b1Decide, b1Label, b1Free, b1IsZone, b1PlateOk, b1Quality, b1PermitMatch, b1PermitSuggest, B1_PERMIT_KINDS, B1_PERMIT_NAME };
