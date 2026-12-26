// ☰ Izvēlne un iestatījumi pa sadaļām (29.11.2026, kā Waze).
//  • Sānu izvēlne (#menuDrawer): Braukt kopā, Atrast tuvumā, Stāvēšana, Ziņot, Garāža (spiež tās pašas pogas, kas
//    kartē — tāpēc „slinkā” ielāde un viss pārējais strādā kā līdz šim), tumšā režīma ātrā maiņa, Iestatījumi,
//    Par lietotni, Palīdzība. Aizveras ar ×, Esc (sheets.js), pieskārienu ārpus, vilkšanu pa kreisi.
//  • Iestatījumi (#settings): galvenā lapa → apakšlapas (data-page) ar „‹ Iestatījumi” atpakaļ; elementu id nemainās,
//    tāpēc app-gl.js, traffic-gl.js u.c. tos atrod kā agrāk.
//  • Tumšais režīms (theme.js) un kartes skats: 3D / Auto / 2D, ziemeļi augšā, automātiska tālummaiņa (app-gl.js
//    followCamera nolasa czCamPrefs()).
const CZ_THEME_LABELS = { auto: 'Pēc saules', light: 'Gaišs', dark: 'Tumšs', system: 'Kā telefonā' };
const CZ_THEME_ORDER = ['auto', 'dark', 'light', 'system'];

function czMenuEl(id) { return document.getElementById(id); }

// Kartes skata izvēles (glabājas šajā ierīcē; app-gl.js followCamera)
// Gala pārskats: kamera to sauc katrā kadrā — nolasa vienreiz (atmiņā), atjauno pie maiņas (czCamSet) vai citā cilnē (storage)
let czCamCache = null, czCamCacheT = 0;
function czCamPrefs() {
  const now = Date.now();
  if (czCamCache && now - czCamCacheT < 1000) return czCamCache;   // ≤ 1 nolasījums sekundē (agrāk ~60)
  czCamCacheT = now;
  const g = (k, d) => { try { const v = localStorage.getItem('cz.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } };
  const view = g('mapView', 'auto');
  czCamCache = { view: ['3d', 'auto', '2d'].includes(view) ? view : 'auto', northUp: g('northUp', false) === true, autoZoom: g('autoZoom', true) !== false };
  return czCamCache;
}
if (typeof window !== 'undefined' && window.addEventListener) window.addEventListener('storage', () => { czCamCache = null; });
function czCamSet(k, v) {
  try { localStorage.setItem('cz.' + k, JSON.stringify(v)); } catch { /* privātais režīms */ }
  czCamCache = null;
  window.dispatchEvent(new CustomEvent('cz-camera', { detail: czCamPrefs() }));
}

// ---------- Sānu izvēlne ----------
function czMenuOpen(open) {
  const d = czMenuEl('menuDrawer'), b = czMenuEl('menuBtn');
  if (!d) return;
  if (open) {
    // Citi paneļi apakšā aizveras (izvēlne ir augšējais slānis), lai nekas nepārklājas
    if (typeof toggleSettings === 'function' && !czMenuEl('settings').hidden) toggleSettings(false);
    czMenuSyncTheme();
    d.hidden = false;
    requestAnimationFrame(() => d.classList.add('open'));
  } else {
    d.classList.remove('open');
    d.hidden = true;
  }
  if (b) b.setAttribute('aria-expanded', String(!!open));
}
// Izvēlnes punkts → aizver izvēlni un nospiež īsto pogu (tās pašas, kas kartē)
function czMenuGo(id) {
  czMenuOpen(false);
  const t = czMenuEl(id);
  if (t) setTimeout(() => t.click(), 0);
}

// ---------- Iestatījumu lapas ----------
function czSetPage(page) {
  const sh = czMenuEl('settings');
  if (!sh) return;
  page = page || 'main';
  let found = false;
  for (const p of sh.querySelectorAll('.set-page')) { const on = p.dataset.page === page; p.hidden = !on; if (on) found = true; }
  if (!found) return czSetPage('main');
  sh.dataset.page = page;
  const sub = page !== 'main';
  const cur = sh.querySelector(`.set-page[data-page="${page}"]`);
  czMenuEl('settingsTitle').textContent = sub ? cur.dataset.title : 'Iestatījumi';
  czMenuEl('setBack').hidden = !sub;
  sh.scrollTop = 0;
  if (page === 'map') czThemeNote();
  const h = czMenuEl('settingsTitle');                       // ekrāna lasītājam: jaunā lapa
  if (h && sh.contains(document.activeElement)) { if (!h.hasAttribute('tabindex')) h.setAttribute('tabindex', '-1'); h.focus({ preventScroll: true }); }
}
function czOpenSettings(page) {
  czMenuOpen(false);
  if (typeof toggleSettings !== 'function') return;
  czSetPage(page || 'main');
  toggleSettings(true);
}

// ---------- Tumšais režīms ----------
function czHm(d) { return d ? String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0') : '—'; }
function czThemeNote() {
  const n = czMenuEl('themeNote'), T = window.czTheme;
  if (!n || !T) return;
  if (T.pref === 'auto') {
    const s = T.todaySun();
    n.textContent = s.rise && s.set ? `Šodien gaišs ${czHm(s.rise)}–${czHm(s.set)}, pārējā laikā tumšs` : 'Tumšs no saulrieta līdz saullēktam';
  } else if (T.pref === 'system') n.textContent = 'Kā telefona iestatījumos';
  else n.textContent = T.pref === 'dark' ? 'Vienmēr tumšs' : 'Vienmēr gaišs';
}
function czMenuSyncTheme() {
  const T = window.czTheme;
  if (!T) return;
  const b = czMenuEl('menuThemeBtn'), n = czMenuEl('menuThemeNote'), sel = czMenuEl('themeSelect');
  if (b) b.textContent = CZ_THEME_LABELS[T.pref] || CZ_THEME_LABELS.auto;
  if (n) n.textContent = T.current === 'dark' ? 'Tagad tumšs' : 'Tagad gaišs';
  if (sel && sel.value !== T.pref) { sel.value = T.pref; sel.dispatchEvent(new Event('change')); }
  czThemeNote();
}

function czMenuInit() {
  const d = czMenuEl('menuDrawer');
  if (!d || d.dataset.ready) return;
  d.dataset.ready = '1';
  czMenuEl('menuBtn').addEventListener('click', () => czMenuOpen(d.hidden));
  czMenuEl('menuClose').addEventListener('click', () => czMenuOpen(false));
  // Iestatījumi: izvēlne aizveras, atveras galvenā iestatījumu lapa (pašu atvēršanu dara app-gl.js — toggleSettings)
  czMenuEl('settingsBtn').addEventListener('click', () => { czMenuOpen(false); czSetPage('main'); });
  d.querySelector('[data-close]').addEventListener('click', () => czMenuOpen(false));
  for (const b of d.querySelectorAll('[data-go]')) b.addEventListener('click', () => czMenuGo(b.dataset.go));
  for (const b of d.querySelectorAll('[data-set]')) b.addEventListener('click', () => czOpenSettings(b.dataset.set));
  // Vilkšana pa kreisi aizver (kā Waze / Google)
  const panel = d.querySelector('.drawer-panel');
  let x0 = null, dx = 0;
  panel.addEventListener('pointerdown', e => { if (e.pointerType === 'mouse') return; x0 = e.clientX; dx = 0; });
  panel.addEventListener('pointermove', e => {
    if (x0 == null) return;
    dx = Math.min(0, e.clientX - x0);
    if (dx < -8) panel.style.transform = `translateX(${dx}px)`;
  });
  const end = () => { if (x0 == null) return; x0 = null; panel.style.transform = ''; if (dx < -70) czMenuOpen(false); };
  panel.addEventListener('pointerup', end); panel.addEventListener('pointercancel', end);

  // Monētas izvēlnē = monētas uz Garāžas pogas
  const bal = czMenuEl('garageBal'), mc = czMenuEl('menuCoins');
  if (bal && mc) {
    const copy = () => { mc.textContent = bal.textContent; };
    copy(); new MutationObserver(copy).observe(bal, { childList: true, characterData: true, subtree: true });
  }

  // Iestatījumu lapas
  const sh = czMenuEl('settings');
  for (const b of sh.querySelectorAll('[data-set-page]')) b.addEventListener('click', () => czSetPage(b.dataset.setPage));
  czMenuEl('setBack').addEventListener('click', () => czSetPage('main'));
  // Aizverot — nākamreiz sākas ar galveno lapu
  new MutationObserver(() => { if (sh.hidden) czSetPage('main'); }).observe(sh, { attributes: true, attributeFilter: ['hidden'] });

  // Tumšais režīms: izvēle iestatījumos un ātrā poga izvēlnē
  const sel = czMenuEl('themeSelect');
  if (sel && window.czTheme) {
    sel.value = window.czTheme.pref;
    sel.addEventListener('change', () => { if (sel.value !== window.czTheme.pref) window.czTheme.set(sel.value); czMenuSyncTheme(); });
  }
  czMenuEl('menuThemeBtn').addEventListener('click', () => {
    const T = window.czTheme; if (!T) return;
    T.set(CZ_THEME_ORDER[(CZ_THEME_ORDER.indexOf(T.pref) + 1) % CZ_THEME_ORDER.length]);
    czMenuSyncTheme();
  });
  window.addEventListener('cz-theme', czMenuSyncTheme);
  czMenuSyncTheme();

  // Kartes skats
  const p = czCamPrefs(), view = czMenuEl('viewSelect'), north = czMenuEl('northUp'), zoom = czMenuEl('autoZoom');
  if (view) { view.value = p.view; view.addEventListener('change', () => czCamSet('mapView', view.value)); }
  if (north) { north.checked = p.northUp; north.addEventListener('change', () => czCamSet('northUp', north.checked)); }
  if (zoom) { zoom.checked = p.autoZoom; zoom.addEventListener('change', () => czCamSet('autoZoom', zoom.checked)); }
}
if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', czMenuInit); else czMenuInit();
}
if (typeof module !== 'undefined') module.exports = { czCamPrefs, CZ_THEME_LABELS, CZ_THEME_ORDER };
