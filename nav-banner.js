// Ceļa Zīmes — manevra kartīte (vizuālā pārveide, 2. posms, 25.12.2026; īpašnieka izvēle: variants C „Kartīte”).
// Gaiša dienā / tumša naktī (data-theme), ikona zaļā kvadrātā. Augšā — attālums (skaitlis līdz 10 m, nekad „Tagad”) un ielas
// nosaukums lieliem burtiem; bez nosaukuma — ceļa numurs; ja nav arī tā — darbība („Pagriezies pa labi”), nekad „Ceļš bez
// nosaukuma”. Zem — joslas (ja OSRM tās dod: intersections[].lanes) un „Pēc tam ↱ …”, ja nākamais manevrs tuvu.
// „Tagad” (≤ fāzes now attāluma): ikona īsi pulsē; balss lietotnē nav (noņemta agrāk).
// Ekrāna lasītājs: pilns teikums slēptā aria-live elementā — tikai, kad mainās manevrs vai fāze (ne ik 10 m).
// DOM — tikai, ja teksts mainās. Tīrās funkcijas — tests/run.js; pārlūkā — nav-guide.js navRenderCard → nbRender.

// Ielas nosaukums manevram: nosaukums, tad ceļa numurs (pirmais no „A;B”), citādi '' (nekad „bez nosaukuma”)
function nbStreet(step) {
  const n = step && (step.name || step.ref);
  return n ? String(n).split(';')[0].trim() : '';
}
// Darbība bez ielas („Pagriezies pa labi”) — tas pats teikums, ko maneuverText dod bez nosaukuma (tulkojums jau ir)
function nbAction(step) {
  const mt = typeof maneuverText === 'function' ? maneuverText : require('./nav.js').maneuverText;
  return mt(Object.assign({}, step, { name: '', ref: '' }));
}
function nbKind(step) { return (typeof navManeuverKind === 'function' ? navManeuverKind : require('./nav.js').navManeuverKind)(step); }

// Joslas: OSRM manevra krustojums (soļa pirmais intersection) → [{ ok, ind }] vai null.
// Rāda, ja ≥ 2 joslas un vismaz viena nav derīga (ja visas der — informācijas nav). ind — bultas veids joslai:
// derīgai — tas virziens, kas sakrīt ar manevru (valid_indication, ja OSRM to dod), citādi pirmais.
const NB_IND = { 'sharp left': 'sharp-left', left: 'left', 'slight left': 'slight-left', straight: 'straight', 'slight right': 'slight-right', right: 'right', 'sharp right': 'sharp-right', uturn: 'uturn', none: 'straight' };
function nbLanes(step) {
  const x = step && step.intersections && step.intersections[0], L = x && x.lanes;
  if (!Array.isArray(L) || L.length < 2 || L.every(l => l.valid) || !L.some(l => l.valid)) return null;
  const kind = nbKind(step), side = /left/.test(kind) ? 'left' : /right/.test(kind) ? 'right' : '';
  return L.map(l => {
    const inds = (l.indications && l.indications.length ? l.indications : ['none']).map(i => NB_IND[i] || 'straight');
    let ind = inds[0];
    if (l.valid) {
      const vi = l.valid_indication && NB_IND[l.valid_indication];
      ind = vi || inds.find(i => i === kind) || inds.find(i => side && i.endsWith(side)) || (kind === 'straight' || !side ? inds.find(i => i === 'straight') : null) || inds[0];
    }
    return { ok: !!l.valid, ind };
  });
}

// Kartītes saturs. ban — nav-guide.js navCardLevel rezultāts (+ prep: sagatavošanās — BEZ skaitļa), phase — attēlotā fāze.
function nbModel(ban, phase) {
  const st = ban.step, kind = nbKind(st), arrive = kind === 'arrive';
  const street = nbStreet(st), dist = ban.passed || ban.prep ? '' : (typeof navDist === 'function' ? navDist : require('./nav.js').navDist)(ban.toNext);
  const main = street || nbAction(st);
  const then = ban.then ? { kind: nbKind(ban.then), exit: (ban.then.maneuver || {}).exit, text: nbAction(ban.then) } : null;
  return {
    kind, exit: (st.maneuver || {}).exit, dist, main, mainIsStreet: !!street, then,
    lanes: arrive || ban.passed ? null : nbLanes(st),
    pulse: phase === 'now' && !arrive && !ban.passed,
    // ekrāna lasītājam — pilns teikums, pa daļām (katru tulko atsevišķi: „Pēc {*}”, maneuverText ar ielu, „Pēc tam”)
    sr: [dist ? 'Pēc ' + dist : '', (typeof maneuverText === 'function' ? maneuverText : require('./nav.js').maneuverText)(st), then ? 'Pēc tam' : '', then ? then.text : ''].filter(Boolean),
  };
}

// Ikonas — noapaļotas pagrieziena bultas (kā lielās navigācijās); aplim — izbrauktuves numurs. data-kind — testiem.
const NB_SW = 'fill="none" stroke="currentColor" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"';
function nbIcon(kind, exit) {
  if (kind === 'arrive') return '<svg viewBox="0 0 48 48" data-kind="arrive"><path d="M24 4c-7.7 0-14 6-14 13.6C10 28 24 44 24 44s14-16 14-26.4C38 10 31.7 4 24 4Z" fill="currentColor"/><circle cx="24" cy="17.5" r="5.5" fill="rgba(0,0,0,.35)"/></svg>';
  if (kind === 'roundabout') {
    const n = parseInt(exit, 10);
    // neitrāls (izbrauktuves virzienu nezinām no numura): aplis, bulta augšup, numurs aplī
    return `<svg viewBox="0 0 48 48" data-kind="roundabout"><circle cx="24" cy="27" r="9.5" ${NB_SW}/><path d="M24 17.5V5m-7 7 7-7 7 7" ${NB_SW}/><path d="M24 36.5V45" ${NB_SW}/>` +
      (n > 0 && n < 10 ? `<text x="24" y="31.5" text-anchor="middle" font-size="12" font-weight="800" fill="currentColor" font-family="system-ui,sans-serif">${n}</text>` : '') + '</svg>';
  }
  const flip = /left/.test(kind) ? ' transform="translate(48 0) scale(-1 1)"' : '', k = String(kind).replace(/-?(left|right)$/, '') || 'turn';
  let body;
  if (kind === 'straight' || kind === 'depart') body = `<path d="M24 43V8" ${NB_SW}/><path d="m14 17 10-10 10 10" ${NB_SW}/>`;
  else if (kind === 'uturn') body = `<path d="M31 43V19a9 9 0 0 0-18 0v10" ${NB_SW}/><path d="m6 22 7 8 7-8" ${NB_SW}/>`;
  else if (k === 'slight') body = `<path d="M17 43V29c0-4 1.6-7 4.8-9.8L33 10" ${NB_SW}/><path d="M23.5 8.5H34V19" ${NB_SW}/>`;
  else if (k === 'sharp') body = `<path d="M15 43V17a7 7 0 0 1 12.6-4.2L36 26" ${NB_SW}/><path d="M37.5 15.5V27H26" ${NB_SW}/>`;
  else body = `<path d="M15 43V26a9 9 0 0 1 9-9h14" ${NB_SW}/><path d="m31 9 8 8-8 8" ${NB_SW}/>`;
  return `<svg viewBox="0 0 48 48" data-kind="${kind}"><g${flip}>${body}</g></svg>`;
}

// ---------- Pārlūkā ----------
const nbMem = { key: null, icon: null, lanes: null, then: null, shape: null, bottom: 0 };
function nbSet(el, prop, v) { if (el && el[prop] !== v) el[prop] = v; }
// Uzbūvē kartītes daļas (vienreiz; index.html — #navBanner ar #navIcon, #navDist, #navInstr, #navThen)
function nbEnsure(banner) {
  if (banner._nb) return banner._nb;
  const q = id => document.getElementById(id);
  let lanes = q('navLanes');
  if (!lanes) { lanes = document.createElement('div'); lanes.id = 'navLanes'; lanes.className = 'nav-lanes'; lanes.hidden = true; banner.appendChild(lanes); }
  let sr = q('navSr');
  if (!sr) { sr = document.createElement('div'); sr.id = 'navSr'; sr.className = 'sr-only'; sr.setAttribute('aria-live', 'polite'); sr.setAttribute('aria-atomic', 'true'); document.body.appendChild(sr); }
  banner.removeAttribute('aria-live');   // ik 10 m skaitļi netiek lasīti priekšā — tikai #navSr
  const then = q('navThen');
  banner.addEventListener && banner.addEventListener('transitionend', ev => { if (ev.target === banner || ev.propertyName === 'max-height') nbHeight(banner); });   // augstums — pēc pārejas
  banner._nb = { icon: q('navIcon'), dist: q('navDist'), main: q('navInstr'), then, thenIco: then && then.querySelector('.nav-then-i'), thenT: then && then.querySelector('.nav-then-t'), lanes, sr };
  return banner._nb;
}
// Ierašanās piezīmes rinda (darba laiks) — tikai „Esi klāt!” stāvoklī
function nbNote(banner) {
  if (banner && banner._nbNote) return banner._nbNote;
  let n = document.getElementById('navNote');
  if (!n) {
    n = document.createElement('div'); n.id = 'navNote'; n.className = 'nav-note st-closing'; n.hidden = true;
    const ins = document.getElementById('navInstr');
    if (ins && typeof ins.after === 'function') ins.after(n); else if (banner && typeof banner.appendChild === 'function') banner.appendChild(n);
  }
  if (banner) banner._nbNote = n;
  return n;
}
function nbRender(banner, ban, phase) {
  if (!banner) return;
  const e = nbEnsure(banner), m = nbModel(ban, phase), T = nbT;
  const note = banner._nbNote;
  if (note && !note.hidden) note.hidden = true;
  const ik = m.kind + ':' + (m.exit || '');
  if (nbMem.icon !== ik) { nbMem.icon = ik; e.icon.innerHTML = nbIcon(m.kind, m.exit); }
  // salīdzina ar jau tulkoto tekstu (i18n.js tulko DOM) — EN/RU nepārraksta ik kadru
  nbSet(e.dist, 'textContent', T(m.dist));
  // bez skaitļa (sagatavošanās / izbraukts) — rinda saraujas maigi (CSS .nb-nodist), nevis pazūd ar lēcienu
  banner.classList.toggle('nb-nodist', !m.dist);
  if (e.main.hasAttribute && e.main.hasAttribute('data-noi18n')) e.main.removeAttribute('data-noi18n');   // pēc ierašanās (nbArrive) — atkal tulkojams
  nbSet(e.main, 'textContent', T(m.main));
  e.main.classList.toggle('nav-street', m.mainIsStreet);
  banner.classList.toggle('nav-pulse', m.pulse);
  if (e.then) {
    e.then.hidden = !m.then;
    const tk = m.then ? m.then.kind + ':' + (m.then.exit || '') : '';
    if (m.then && e.thenIco && nbMem.then !== tk) { nbMem.then = tk; e.thenIco.innerHTML = nbIcon(m.then.kind, m.then.exit); }
    if (m.then && e.thenT) nbSet(e.thenT, 'textContent', T(m.then.text));
  }
  const lk = m.lanes ? m.lanes.map(l => (l.ok ? '+' : '-') + l.ind).join(',') : '';
  if (nbMem.lanes !== lk) {
    nbMem.lanes = lk;
    e.lanes.hidden = !m.lanes;
    e.lanes.innerHTML = m.lanes ? m.lanes.map(l => `<span class="lane${l.ok ? ' ok' : ''}">${nbIcon(l.ind)}</span>`).join('') : '';
    if (m.lanes) { e.lanes.setAttribute('role', 'img'); e.lanes.setAttribute('aria-label', T('Joslas: derīgās izceltas')); }
  }
  banner.classList.toggle('nav-has-lanes', !!m.lanes);
  // Ekrāna lasītājs: manevrs + fāze mainās → pilns teikums (ne katru kadru; pēc pagrieziena — vairs nelasa)
  const key = (ban.step && ban.step._start) + ':' + phase + ':' + !!m.then + ':' + !!ban.passed;
  if (nbMem.key !== key && !ban.passed) {
    e.sr.textContent = '';
    for (const part of m.sr) {
      const s = document.createElement('span');
      s.textContent = T(part);
      e.sr.appendChild(s); e.sr.appendChild(document.createTextNode('. '));
    }
  }
  nbMem.key = key;
  // augstums mainās tikai, ja mainās rindas (iela, joslas, „Pēc tam”, attālums redzams / nē) — tad mēra (ne katru reizi)
  const shape = m.main + '|' + lk + '|' + !!m.then + '|' + !!m.dist;
  if (nbMem.shape !== shape) { nbMem.shape = shape; nbHeight(banner); }
}
// Tikai attālums (nav-guide.js ik 100 ms tuvu pagriezienam) — DOM tikai, ja teksts mainās
function nbDist(text) {
  const el = document.getElementById('navDist');
  const b = document.getElementById('navBanner');
  if (nbMem.key === 'arrive') return;   // gala pārskats: „Esi klāt!” nepārraksta ar attālumu
  if (el && !(b && b.classList && b.classList.contains('nb-nodist'))) nbSet(el, 'textContent', nbT(text));
}
function nbT(x) { return x && typeof czT === 'function' ? czT(x) : x; }
// Kartītes apakšmala → CSS --nav-ban-b (sānu pogas un brīdinājums zem tās, nekas nepārklājas)
// Zems ekrāns (320 × 568): sānu pogas nedrīkst nobraukt uz apakšējās joslas — tad tās paliek, kur ietilpst (kā līdz šim).
function nbHeight(banner) {
  // offsetTop + offsetHeight — bez transform (kartīte var būt slīdēšanas / izgaišanas animācijā)
  let b = Math.round(banner.offsetHeight ? banner.offsetTop + banner.offsetHeight : banner.getBoundingClientRect().bottom);
  // Īstā apakšmala (bez sānu pogu ierobežojuma) — paziņojumam (CI 27.12: ainavā 667 × 375 ierobežotā vērtība bija virs kartītes apakšas)
  if (b > 0 && nbMem.real !== b) { nbMem.real = b; document.documentElement.style.setProperty('--nav-ban-real', b + 'px'); }
  const fab = document.querySelector && document.querySelector('.fab-stack'), bar = document.getElementById('bottombar');
  if (fab && bar && !bar.hidden) {
    const room = Math.round(bar.getBoundingClientRect().top - fab.getBoundingClientRect().height - 20);
    if (room > 0) b = Math.min(b, room);
  }
  if (b > 0 && nbMem.bottom !== b) { nbMem.bottom = b; document.documentElement.style.setProperty('--nav-ban-b', b + 'px'); }
}
// Tablete klusumā (25.12.2026): tikai pašreizējās ielas nosaukums, bez skaitļiem; '' — paslēpta. DOM — tikai pie izmaiņām.
function nbPill(text) {
  const el = document.getElementById('navPill');
  if (!el) return;
  const T = nbT(text || ''), on = !!text;
  if (el.textContent !== T) el.textContent = T;
  if (el.classList.contains('on') !== on) { el.classList.toggle('on', on); document.documentElement.classList.toggle('nav-pill-on', on); }
}
function nbReset() {
  nbPill('');
  if (typeof document !== 'undefined' && document.documentElement && document.documentElement.classList) document.documentElement.classList.remove('nav-pill-sys');
  Object.assign(nbMem, { key: null, icon: null, lanes: null, then: null, shape: null, bottom: 0 });
  const l = typeof document !== 'undefined' && document.getElementById && document.getElementById('navLanes');
  if (l) { l.hidden = true; l.innerHTML = ''; }
  const n = typeof document !== 'undefined' && document.getElementById && document.getElementById('navNote');
  if (n) n.hidden = true;   // ierašanās piezīme — tikai „Esi klāt!” stāvoklī
}
// Ierašanās (app-gl.js updateNav): „Esi klāt!” + galamērķis; joslas un „Pēc tam” prom
// note — darba laiks ierodoties ({ kind: 'closing' | 'closed', text }, hours-dest.js czArriveHours) vai null — atsevišķā rindā, tulkojama
function nbArrive(banner, title, sub, note) {
  if (!banner || nbMem.key === 'arrive') return;   // vienreiz (ekrāna lasītājs nelasa atkal un atkal)
  const e = nbEnsure(banner);
  if (typeof navBannerVisible === 'function') navBannerVisible(banner, true);   // kartīte var būt bijusi paslēpta (tablete) — „Esi klāt!” redzams
  nbPill('');
  nbMem.icon = 'arrive:'; e.icon.innerHTML = nbIcon('arrive');
  banner.classList.remove('nb-nodist', 'nb-prep'); banner.classList.add('nb-act'); e.dist.textContent = title; e.main.textContent = sub; e.main.classList.add('nav-street');
  e.main.setAttribute('data-noi18n', '');   // gala pārskats: galamērķa nosaukums netiek tulkots („Centrs” paliek „Centrs”)
  if (e.then) e.then.hidden = true;
  e.lanes.hidden = true; nbMem.lanes = '';
  banner.classList.remove('nav-pulse', 'nav-has-lanes');
  const n = nbNote(banner), nt = note && note.text ? note.text : '';
  n.textContent = nt; n.hidden = !nt; n.className = 'nav-note st-' + (note && (note.kind === 'closed' || note.kind === 'opening') ? note.kind : 'closing');
  e.sr.textContent = nbT(title) + ' ' + nbT(sub) + (nt ? '. ' + nbT(nt) : '');
  nbMem.key = 'arrive'; nbMem.shape = null;
  nbHeight(banner);
}

if (typeof module !== 'undefined') module.exports = { nbStreet, nbAction, nbLanes, nbModel, nbIcon, NB_IND };
