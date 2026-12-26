// Ceļa Zīmes — brīvprātīgās funkcijas un to piekrišanas (vienkāršotais piekrišanas modelis, 05.12.2026).
//
// Juridiskais pamats piekrišana (VDAR 6. panta 1. punkta a apakšpunkts) ir TIKAI brīvprātīgām funkcijām:
//   • ātruma dalīšana sastrēgumu kartei (speed_share, traffic-gl.js), „Rādīt mani citu kartē” (show_on_map, presence.js);
//   • vēlāk — kopienas zīmju pārbaude (B3, sign_check) un stāvēšanas zīmju nolasīšana no foto (B1, parking_photo).
// Kur var piekrist (tikai pats lietotājs, nekad noklusēti):
//   1) piekrišanas plūsmas 2. lapā „Kopienas funkcijas” (25.12.2026, auth.js czConsentGate — ātrums un tēls kartē; funkcijas choose);
//   2) iestatījumos „Privātums” (un funkcijas paša slēdzī);
//   3) izmantojot funkciju pirmo reizi — poga „Piekrītu un <darbība>” pie mērķa teksta (czFeatureUse).
//   Funkcija ar gate: false (B3, 17.12.2026) pirmajā ekrānā nav — tikai 2) un 3) (lai mazie ekrāni neizjūk).
// Ikdienā nav piekrišanas logu un joslu; nav atlikšanas („vēlāk”) un atkārtotas jautāšanas. Atsaukt — iestatījumos „Privātums”
// (tikpat viegli kā dot). Serverī ieraksts user_consents (kind = funkcijas id, accepted true / false) — pierādījums.
//
// Funkcijas reģistrē czFeatureRegister({ id, name, desc, get(), set(v) }) — jau esošajām get / set ir to slēdži,
// jaunajām (B3, B1) — czFeatureConsent / czFeatureConsentSave.

const CZ_FEATURES = [];
const CZ_FEATURE_PREFIX = (typeof window !== 'undefined' && window.CZ_PREVIEW === true) ? 'cz.preview.feature.' : 'cz.feature.';

function czFeatureRegister(def) {
  if (!def || !def.id || CZ_FEATURES.some(f => f.id === def.id)) return;
  CZ_FEATURES.push(def);
  if (typeof document !== 'undefined') czPrivacyRender();
}

// Ierīcē saglabātā piekrišana: true (piekrita), false (atteicās / atsauca), null (vēl nav jautāts)
function czFeatureConsent(id, storage = (typeof localStorage !== 'undefined' ? localStorage : null)) {
  try {
    const v = JSON.parse((storage && storage.getItem(CZ_FEATURE_PREFIX + id)) || 'null');
    return v && typeof v.accepted === 'boolean' ? v.accepted : null;
  } catch { return null; }
}
// Saglabā izvēli ierīcē (+ serverī, ja konts jau ir; kontu tikai piekrišanas dēļ neveido)
function czFeatureConsentSave(id, accepted, opts = {}, storage = (typeof localStorage !== 'undefined' ? localStorage : null)) {
  const rec = { accepted: !!accepted, version: opts.version || '', at: new Date().toISOString(), via: opts.via || '' };
  try { if (storage) storage.setItem(CZ_FEATURE_PREFIX + id, JSON.stringify(rec)); } catch { /* privātais režīms */ }
  const a = typeof czAuthGet === 'function' ? czAuthGet() : null;
  if (a && a.hasSession && a.hasSession() && a.syncConsent) a.syncConsent(id, rec.version || '1', rec.accepted).catch(() => {});
  return rec;
}
// Vai pirms funkcijas vajag piekrišanu: nav piekritis (nav jautāts, atsauca) vai piekrita vecākai teksta versijai
function czFeatureNeedsConsent(id, version = '', storage = (typeof localStorage !== 'undefined' ? localStorage : null)) {
  let v = null;
  try { v = JSON.parse((storage && storage.getItem(CZ_FEATURE_PREFIX + id)) || 'null'); } catch { v = null; }
  if (!v || v.accepted !== true) return true;
  return !!(version && String(v.version || '') < String(version));
}

// Piekrišana kopā ar darbību (05.12.2026): nav atsevišķa piekrišanas loga un atlikšanas („vēlāk”).
// Pirmo reizi izmantojot funkciju, tās vietā kartīte ar mērķi un vienu pogu „Piekrītu un <darbība>” (piem. „Piekrītu un fotografēt”).
// Nospiežot — piekrišana saglabājas un darbība notiek uzreiz; „Atcelt” — nekas netiek saglabāts un nekas nenotiek
// (nākamreiz, kad lietotājs pats izmantos funkciju, kartīte būs atkal). Ja jau piekrita — run() uzreiz, bez kartītes.
// Atsaukt: iestatījumos „Privātums”.
function czFeatureUse({ id, version = '1', title, text, action, run, cancel, host }) {
  if (!czFeatureNeedsConsent(id, version)) { if (typeof run === 'function') run(); return null; }
  const old = document.getElementById('fcUse'); if (old) old.remove();
  const wrap = document.createElement('div'); wrap.id = 'fcUse'; wrap.className = 'fc-use';
  const card = document.createElement('div');
  card.className = 'fc-card';
  card.setAttribute('role', 'dialog'); card.setAttribute('aria-modal', 'true'); card.setAttribute('aria-label', title);
  const h = document.createElement('div'); h.className = 'fc-title'; h.textContent = title;
  const p = document.createElement('p'); p.className = 'fc-text'; p.textContent = text;
  const f = document.createElement('p'); f.className = 'fc-fine';
  f.append('Brīvprātīgi — bez tā lietotne strādā tāpat. Atsaukt vari iestatījumos „Privātums”. ');
  const a = document.createElement('a'); a.href = 'privacy.html'; a.target = '_blank'; a.rel = 'noopener'; a.textContent = 'Privātuma politika';
  f.append(a);
  const row = document.createElement('div'); row.className = 'fc-btns';
  const close = () => { wrap.remove(); };
  // „Atcelt” / pieskāriens ārpus kartītes: nekas netiek saglabāts; cancel() — funkcijai (piem. B3 šajā sesijā vairs nejautā)
  const dismiss = () => { close(); if (typeof cancel === 'function') cancel(); };
  const no = document.createElement('button'); no.type = 'button'; no.className = 'btn ghost'; no.dataset.act = 'cancel'; no.textContent = 'Atcelt';
  no.addEventListener('click', dismiss);
  const yes = document.createElement('button'); yes.type = 'button'; yes.className = 'btn primary'; yes.dataset.act = 'accept'; yes.textContent = action;
  yes.addEventListener('click', () => {
    czFeatureConsentSave(id, true, { version, via: 'action' });
    close();
    czPrivacyRender();
    if (typeof run === 'function') run();
  });
  row.append(no, yes);
  card.append(h, p, f, row);
  wrap.appendChild(card);
  wrap.addEventListener('click', ev => { if (ev.target === wrap) dismiss(); });
  (host || document.body).appendChild(wrap);
  yes.focus();
  return wrap;
}

// ---------- Iestatījumi → „Privātums” ----------
function czPrivacyRender() {
  const box = typeof document !== 'undefined' && document.getElementById('featConsents');
  if (!box) return;
  box.textContent = '';
  for (const f of CZ_FEATURES) {
    const row = document.createElement('label');
    row.className = 'set-row';
    const txt = document.createElement('span'); txt.className = 'set-txt';
    const b = document.createElement('b'); b.textContent = f.name;
    const sm = document.createElement('small'); sm.textContent = f.desc;
    txt.append(b, sm);
    const sw = document.createElement('input'); sw.type = 'checkbox'; sw.className = 'switch'; sw.id = 'fc-' + f.id;
    let on = false; try { on = !!f.get(); } catch { on = false; }
    sw.checked = on;
    sw.addEventListener('change', () => { try { f.set(sw.checked); } catch (e) { console.warn(e); } czPrivacyRender(); });
    row.append(txt, sw);
    box.appendChild(row);
  }
  const none = document.getElementById('featConsentsNone');
  if (none) none.hidden = CZ_FEATURES.length > 0;
  czGateFeaturesRender();
  czPolicyChangesRender();
}

// ---------- Pirmais ekrāns: „Pēc izvēles” — slēdži noklusēti izslēgti; ieslēgtos ieslēdz tikai pēc „Piekrītu un turpināt” ----------
function czGateFeaturesRender() {
  const box = typeof document !== 'undefined' && document.getElementById('gateFeatures');
  if (!box) return;
  const was = {};
  for (const i of box.querySelectorAll('input[data-feat]')) was[i.dataset.feat] = i.checked;
  box.textContent = '';
  const inGate = CZ_FEATURES.filter(f => f.gate !== false);   // 17.12.2026: gate: false (B3) — tikai „Privātums” un pirmajā izmantošanā
  for (const f of inGate) {
    const row = document.createElement('label'); row.className = 'gf-row';
    const txt = document.createElement('span'); txt.className = 'set-txt';
    const b = document.createElement('b'); b.textContent = f.name;
    const sm = document.createElement('small'); sm.textContent = f.short || f.desc;   // īsāks teksts (ekrāns ietilpst telefonā); pilnais — „Privātums”
    txt.append(b, sm);
    const sw = document.createElement('input'); sw.type = 'checkbox'; sw.className = 'switch'; sw.dataset.feat = f.id;
    sw.checked = was[f.id] === true;                  // nekad noklusēti ieslēgts
    row.append(txt, sw);
    box.appendChild(row);
  }
  const wrap = document.getElementById('gateOptional');
  if (wrap) wrap.hidden = inGate.length === 0;
}
// Pēc „Piekrītu un turpināt”: ieslēdz tikai tās, ko lietotājs pats ieslēdza (tas pats ceļš, kas iestatījumu slēdzim)
function czGateFeaturesApply(box = (typeof document !== 'undefined' ? document.getElementById('gateFeatures') : null)) {
  const on = [];
  if (!box) return on;
  for (const i of box.querySelectorAll('input[data-feat]')) {
    if (!i.checked) continue;
    const f = CZ_FEATURES.find(x => x.id === i.dataset.feat);
    if (!f) continue;
    try { f.set(true); on.push(f.id); } catch (e) { console.warn(e); }
  }
  czPrivacyRender();
  return on;
}

// ---------- Iestatījumi → „Privātums” → „Kas mainījies” (visas izmaiņas, arī nebūtiskās; tikai šeit un dokumentos) ----------
function czPolicyChangesRender() {
  const box = typeof document !== 'undefined' && document.getElementById('policyChanges');
  if (!box || typeof CZ_POLICY_CHANGES === 'undefined') return;
  const name = { privacy: 'Privātuma politika', terms: 'Lietošanas noteikumi' };
  box.replaceChildren(...CZ_POLICY_CHANGES.slice(0, 8).map(c => {
    const li = document.createElement('li');
    const d = document.createElement('b'); d.textContent = c.v.slice(0, 10) + ' · ' + name[c.doc];
    const t = document.createElement('span'); t.textContent = c.text;
    li.append(d, t);
    return li;
  }));
}

// Jau esošās brīvprātīgās funkcijas: to slēdži dzīvo iestatījumos „Sastrēgumi un braucēji”; šeit (un pirmajā ekrānā) — tie paši
// choose(v) — 25.12.2026 piekrišanas plūsmas 2. lapa: funkcijas pašas izvēle (saglabā „jā” / „nē”, bez paziņojuma), lai pēc
// „Nē, paldies” funkcija vēlāk nejautā atkal (piem. trafficOffer braucot)
function czFeatureSwitch(id, name, desc, elId, short = desc, choose = null) {
  const el = () => document.getElementById(elId);
  czFeatureRegister({
    id, name, desc, short, choose,
    get: () => !!(el() && el().checked),
    set: v => { const e = el(); if (e && e.checked !== !!v) { e.checked = !!v; e.dispatchEvent(new Event('change', { bubbles: true })); } },
  });
  const e = el();
  if (e) e.addEventListener('change', () => czPrivacyRender());
}

// Funkcija no vēlāk ielādējama faila (lazy.js) — izsauc, kad tā ir (līdz 20 s), citādi neko
function czWhenFn(name, run, ms = 20000) {
  const g = typeof window !== 'undefined' ? window : globalThis;
  if (typeof g[name] === 'function') return Promise.resolve(run(g[name]));
  return new Promise(ok => {
    const t0 = Date.now(), iv = setInterval(() => {
      if (typeof g[name] === 'function') { clearInterval(iv); ok(run(g[name])); }
      else if (Date.now() - t0 > ms) { clearInterval(iv); ok(null); }
    }, 200);
  });
}
function czConsentsInit() {
  czFeatureSwitch('speed_share', 'Dalīties ar ātrumu anonīmi', 'Ātrums, aptuvenā vieta (~50 m) un virziens sastrēgumu kartei — bez vārda un maršruta, bez brauciena pirmajiem un pēdējiem 400 m. Glabājas 28 dienas. Tava vieta citiem netiek rādīta.', 'trafficShare',
    'Ātrums, aptuvenā vieta un virziens sastrēgumu kartei — anonīmi, glabājas 28 dienas.',
    v => czWhenFn('trShareChoice', fn => fn(!!v, false)));
  czFeatureSwitch('show_on_map', 'Rādīt mani citu kartē', 'Braucot citi braucēji kartē redz tavu Garāžas tēlu aptuveni (~150 m), bez vārda.', 'presenceShow',
    'Braucot citi redz tavu tēlu aptuveni (~150 m), bez vārda.',
    v => czWhenFn('presenceShowChoice', fn => fn(!!v, false)));   // presence.js ielādējas vēlāk (lazy.js) — sagaida
  czPrivacyRender();
}
if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', czConsentsInit); else czConsentsInit();
}

if (typeof module !== 'undefined') module.exports = { CZ_FEATURES, czFeatureRegister, czFeatureConsent, czFeatureConsentSave, czFeatureNeedsConsent, czFeatureUse, czGateFeaturesRender, czGateFeaturesApply };
