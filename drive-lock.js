// Ceļa Zīmes — V5 (audits 09.12.2026): braucot nevar rakstīt un mainīt iestatījumus.
// Kad mašīna brauc (≥ 10 km/h; atkal brīvs, kad < 5 km/h vismaz 3 s — tā pati histerēze kā Garāžai, shop.js):
//   • meklēšanas laukā rakstīt nevar (fokuss netiek dots),
//   • iestatījumi un „Braukt kopā” (formas, čats) neatveras; ja bija atvērti — aizveras,
//   • tā vietā kartīte: „Braucot rakstīt un mainīt iestatījumus nevar” + „Esmu pasažieris” un „Labi”.
// „Esmu pasažieris” atbloķē līdz brauciena beigām (mašīna apstājas) — nākamajā braucienā jāapstiprina vēlreiz.
// Kartes skatīšana, navigācija, „Ziņot”, „Atrast tuvumā” un „Vai drīkstu šeit stāvēt?” strādā kā līdz šim (pieskārieni).
// Audits 21.12 Nr. 26: B1 „Nofotografē zīmi” braucot — nē (kamera ir vairāk nekā pieskāriens); „Ziņot” — kā V5 lēmumā (strādā).
const DRIVE_LOCK_KMH = 10, DRIVE_UNLOCK_KMH = 5, DRIVE_UNLOCK_MS = 3000;
const driveLock = { moving: false, slowSince: 0, passenger: false, timer: null };
const driveLockVals = new WeakMap();   // lauka vērtība pirms brauciena (ievadi braucot atceļ)

// Histerēze. Atgriež true, ja „brauc” stāvoklis mainījās. Mašīna apstājusies → „pasažieris” beidzas.
function driveLockUpdate(v, now = Date.now()) {
  const was = driveLock.moving;
  v = isFinite(v) ? +v : 0;
  if (v >= DRIVE_LOCK_KMH) { driveLock.moving = true; driveLock.slowSince = 0; }
  else if (driveLock.moving) {
    if (v < DRIVE_UNLOCK_KMH) {
      if (!driveLock.slowSince) driveLock.slowSince = now;
      if (now - driveLock.slowSince >= DRIVE_UNLOCK_MS) driveLock.moving = false;
    } else driveLock.slowSince = 0;
  }
  if (was && !driveLock.moving) driveLock.passenger = false;
  return was !== driveLock.moving;
}
const driveLocked = () => driveLock.moving && !driveLock.passenger;

// Vai šo darbību tagad aizliegt? what: 'search' | 'settings' | 'rides' | 'form' | 'camera'. Aizliegts → parāda kartīti, atgriež true.
function czDriveLockBlock(what) {
  if (!driveLocked()) return false;
  driveLockCard(what);
  return true;
}

const DRIVE_LOCK_TITLE = { camera: 'Braucot fotografēt nevar.' };
function driveLockCard(what) {
  if (typeof document === 'undefined') return;
  let box = document.getElementById('driveLockCard');
  if (!box) {
    box = document.createElement('div');
    box.id = 'driveLockCard'; box.className = 'drive-lock'; box.setAttribute('role', 'alertdialog');
    box.setAttribute('aria-labelledby', 'driveLockTitle');
    const t = document.createElement('b'); t.id = 'driveLockTitle'; t.textContent = 'Braucot rakstīt un mainīt iestatījumus nevar.';
    const p = document.createElement('p'); p.textContent = 'Apstājies drošā vietā. Ja esi pasažieris, vari turpināt.';
    const row = document.createElement('div'); row.className = 'dl-btns';
    const pass = document.createElement('button'); pass.type = 'button'; pass.className = 'btn ghost'; pass.id = 'driveLockPassenger';
    pass.textContent = 'Esmu pasažieris';
    const ok = document.createElement('button'); ok.type = 'button'; ok.className = 'btn primary'; ok.id = 'driveLockOk'; ok.textContent = 'Labi';
    pass.addEventListener('click', () => { driveLock.passenger = true; driveLockHide(); });
    ok.addEventListener('click', driveLockHide);
    row.append(pass, ok);
    box.append(t, p, row);
    document.body.appendChild(box);
  }
  document.getElementById('driveLockTitle').textContent = DRIVE_LOCK_TITLE[what] || 'Braucot rakstīt un mainīt iestatījumus nevar.';
  box.hidden = false;
  try { document.getElementById('driveLockOk').focus({ preventScroll: true }); } catch { /* */ }
}
function driveLockHide() { const b = document.getElementById('driveLockCard'); if (b) b.hidden = true; }

// Sāk braukt: atvērtie iestatījumi / „Braukt kopā” aizveras, rakstīšana tiek pārtraukta. Apstājas: kartīte pazūd.
function driveLockApply() {
  if (driveLocked()) {
    for (const el of document.querySelectorAll('#searchInput, #settings input, #settings textarea, #ridesSheet input, #ridesSheet textarea')) driveLockVals.set(el, el.value);
    const a = document.activeElement;
    if (a && /^(INPUT|TEXTAREA)$/.test(a.tagName) && driveLockGuarded(a)) a.blur();
    const s = document.getElementById('settings');
    if (s && !s.hidden && typeof toggleSettings === 'function') toggleSettings(false);
    const r = document.getElementById('ridesSheet');
    if (r && !r.hidden && typeof ridesOpen === 'function') ridesOpen(false);
  } else driveLockHide();
}
// Ievades lauki, kurus braucot slēdz: meklēšana, iestatījumi, „Braukt kopā”
function driveLockGuarded(el) {
  return !!el && (el.id === 'searchInput' || !!el.closest('#settings, #ridesSheet'));
}
// Katrā GPS punktā (app-gl.js onFix — uzreiz, 16.12.2026) un reizi sekundē (taimeris — apstāšanās pēc 3 s bez jauna punkta)
function driveLockTick() {
  const v = typeof state !== 'undefined' && state && state.me ? state.me.speedKmh : 0;
  if (driveLockUpdate(v)) driveLockApply();
}
function driveLockInit() {
  document.addEventListener('focusin', e => {
    const el = e.target;
    if (!/^(INPUT|TEXTAREA)$/.test(el.tagName) || !driveLockGuarded(el)) return;
    if (czDriveLockBlock(el.id === 'searchInput' ? 'search' : 'form')) el.blur();
  });
  // Drošībai: ja fokuss tomēr palicis (piem. ārēja tastatūra), braucot teksts netiek ievadīts
  document.addEventListener('beforeinput', e => {
    if (driveLocked() && driveLockGuarded(e.target)) { e.preventDefault(); e.target.blur(); driveLockCard(); }
  }, true);
  // … un ja ievade apiet beforeinput (dažas tastatūras / IME), braucot ievadītais tiek atcelts
  document.addEventListener('input', e => {
    const el = e.target;
    if (!driveLockGuarded(el) || !('value' in el)) return;
    if (!driveLocked()) { driveLockVals.set(el, el.value); return; }
    el.value = driveLockVals.has(el) ? driveLockVals.get(el) : '';
    el.blur(); driveLockCard();
  }, true);
  clearInterval(driveLock.timer);
  driveLock.timer = setInterval(driveLockTick, 1000);
}
if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', driveLockInit); else driveLockInit();
}

if (typeof module !== 'undefined') module.exports = { driveLock, driveLockUpdate, driveLocked, czDriveLockBlock, driveLockCard, DRIVE_LOCK_TITLE, DRIVE_LOCK_KMH, DRIVE_UNLOCK_KMH, DRIVE_UNLOCK_MS };
