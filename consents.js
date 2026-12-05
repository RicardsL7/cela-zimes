// Ceļa Zīmes — brīvprātīgās funkcijas un to piekrišanas (jaunais piekrišanas modelis, jurista apstiprināts 05.12.2026).
//
// Juridiskais pamats piekrišana (VDAR 6. panta 1. punkta a apakšpunkts) ir TIKAI brīvprātīgām funkcijām:
//   • ātruma dalīšana sastrēgumu kartei (speed_share, traffic-gl.js), „Rādīt mani citu kartē” (show_on_map, presence.js);
//   • vēlāk — kopienas zīmju pārbaude (B3, sign_check) un stāvēšanas zīmju nolasīšana no foto (B1, parking_photo).
// Piekrišanu jautā funkcijas kartītē, tikai tad, kad lietotājs funkciju pats izmanto pirmo reizi, vienreiz katrai funkcijai
// (czFeatureConsentCard). Atsaukt var vienā vietā — iestatījumos „Privātums” (tikpat viegli kā dot). Atsaucot funkcija
// apstājas un vairs nejautā. Serverī ieraksts user_consents (kind = funkcijas id, accepted true / false) — pierādījums.
//
// Funkcijas reģistrē czFeatureRegister({ id, name, desc, version, get(), set(v) }) — jau esošajām get / set ir to slēdži,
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
// „Ne tagad” — vairs nejautā līdz `until` (ms); atsaukums iestatījumos — vairs nejautā vispār (until: null)
function czFeatureConsentSave(id, accepted, opts = {}, storage = (typeof localStorage !== 'undefined' ? localStorage : null)) {
  const rec = { accepted: !!accepted, version: opts.version || '', at: new Date().toISOString(), until: opts.until || null };
  try { if (storage) storage.setItem(CZ_FEATURE_PREFIX + id, JSON.stringify(rec)); } catch { /* privātais režīms */ }
  // Serverim — tikai, ja konts jau ir (kontu tikai piekrišanas dēļ neveido); atsaukums aiziet vienmēr, ja ir sesija
  const a = typeof czAuthGet === 'function' ? czAuthGet() : null;
  if (a && a.hasSession && a.hasSession() && a.syncConsent) a.syncConsent(id, rec.version || '1', rec.accepted).catch(() => {});
  return rec;
}
// Vai kartīti rādīt: nav jautāts, vai „Ne tagad” termiņš beidzies
function czFeatureShouldAsk(id, now = Date.now(), storage = (typeof localStorage !== 'undefined' ? localStorage : null)) {
  let v = null;
  try { v = JSON.parse((storage && storage.getItem(CZ_FEATURE_PREFIX + id)) || 'null'); } catch { v = null; }
  if (!v || typeof v.accepted !== 'boolean') return true;
  if (v.accepted) return false;
  return !!(v.until && now >= v.until);
}

// Piekrišanas kartīte funkcijas vietā: virsraksts, teksts, „Piekrītu” / „Ne tagad”, saite uz privātuma politiku.
// onDone(accepted) — pēc izvēles. „Ne tagad” → nejautā laterDays dienas (noklusēti 30).
function czFeatureConsentCard({ id, title, text, version = '1', laterDays = 30, onDone }) {
  const card = document.createElement('div');
  card.className = 'fc-card';
  card.setAttribute('role', 'group');
  card.setAttribute('aria-label', title);
  const h = document.createElement('div'); h.className = 'fc-title'; h.textContent = title;
  const p = document.createElement('p'); p.className = 'fc-text'; p.textContent = text;
  const f = document.createElement('p'); f.className = 'fc-fine';
  f.append('Dalība ir brīvprātīga; bez tās lietotne strādā tāpat. Piekrišanu vari atsaukt iestatījumos „Privātums”. ');
  const a = document.createElement('a'); a.href = 'privacy.html'; a.target = '_blank'; a.rel = 'noopener'; a.textContent = 'Privātuma politika';
  f.append(a);
  const row = document.createElement('div'); row.className = 'fc-btns';
  const mk = (txt, cls, yes) => {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'btn ' + cls; b.textContent = txt;
    b.addEventListener('click', () => {
      czFeatureConsentSave(id, yes, { version, until: yes ? null : Date.now() + laterDays * 86400000 });
      czPrivacyRender();
      if (typeof onDone === 'function') onDone(yes);
    });
    row.appendChild(b);
  };
  mk('Ne tagad', 'ghost', false);
  mk('Piekrītu', 'primary', true);
  card.append(h, p, f, row);
  return card;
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
}

// Jau esošās brīvprātīgās funkcijas: to slēdži dzīvo iestatījumos „Sastrēgumi un braucēji”; šeit — tie paši, otrā vietā
function czFeatureSwitch(id, name, desc, elId) {
  const el = () => document.getElementById(elId);
  czFeatureRegister({
    id, name, desc,
    get: () => !!(el() && el().checked),
    set: v => { const e = el(); if (e && e.checked !== !!v) { e.checked = !!v; e.dispatchEvent(new Event('change', { bubbles: true })); } },
  });
  const e = el();
  if (e) e.addEventListener('change', () => czPrivacyRender());
}

function czConsentsInit() {
  czFeatureSwitch('speed_share', 'Dalīties ar ātrumu anonīmi', 'Sastrēgumu kartei — ātrums un aptuvenā vieta, bez vārda. Glabājas 28 dienas.', 'trafficShare');
  czFeatureSwitch('show_on_map', 'Rādīt mani citu kartē', 'Citi braucēji redz tavu Garāžas tēlu aptuveni (~150 m), bez vārda.', 'presenceShow');
  czPrivacyRender();
}
if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', czConsentsInit); else czConsentsInit();
}

if (typeof module !== 'undefined') module.exports = { CZ_FEATURES, czFeatureRegister, czFeatureConsent, czFeatureConsentSave, czFeatureShouldAsk };
