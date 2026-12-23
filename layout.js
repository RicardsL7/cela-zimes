// Ceļa Zīmes — V4 (audits 09.12.2026): ainavas režīms (telefons turētājā, augstums ≤ 500 px).
// CSS (style-gl.css, „V4”) liek meklēšanu, navigācijas kartīti, apakšējo joslu, maršruta kartīti un paneļus kreisajā kolonnā;
// šeit — kartes kamera ņem vērā šo kolonnu: bulta un izvēlētās vietas ir labajā, redzamajā kartes daļā, nevis zem paneļiem.
// Portretā viss kā līdz šim (paneļi apakšā — kamera atkāpjas uz augšu).
const CZ_LAND_MQ = '(orientation: landscape) and (max-height: 500px)';
function czLandscape() {
  return typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia(CZ_LAND_MQ).matches;
}
// Kreisās kolonnas platums (px) ainavā, citādi 0 — pēc meklēšanas joslas (tā vienmēr ir kolonnā, arī navigācijā paslēpta)
function czSideInset() {
  if (!czLandscape()) return 0;
  const t = document.getElementById('topbar');
  const r = t ? t.getBoundingClientRect() : null;
  return r && r.width ? Math.round(r.left + r.width + 12) : Math.round(Math.min(380, window.innerWidth * 0.46) + 24);
}
// Ainavā kartei pastāvīgi atkāpe no kreisās = kolonna (MapLibre to pieskaita arī fitBounds un offset), tāpēc zemāk
// ainavā atkāpes / nobīdes ir tikai mazas. Mainot orientāciju — atkāpe tiek atjaunota.
function czApplySideInset() {
  if (typeof map === 'undefined' || !map || !map.getPadding) return;
  const p = map.getPadding(), left = czSideInset();
  if (Math.round(p.left || 0) !== left) map.easeTo({ padding: Object.assign({}, p, { left }), duration: 0 });
}
if (typeof window !== 'undefined' && window.matchMedia) {
  const mq = window.matchMedia(CZ_LAND_MQ);
  const on = () => setTimeout(czApplySideInset, 50);                 // pēc CSS pārkārtošanās
  if (mq.addEventListener) mq.addEventListener('change', on); else if (mq.addListener) mq.addListener(on);
}
// fitBounds atkāpes ar paneli: portretā — no apakšas (paneļa augstums), ainavā — panelis kolonnā (atkāpe jau kartē)
function czSheetPad(sheet, p) {
  const H = typeof map !== 'undefined' && map ? map.getContainer().clientHeight : window.innerHeight;
  const out = Object.assign({ top: 90, bottom: 30, left: 40, right: 90 }, p);
  delete out.extra; delete out.reserve;
  if (czLandscape()) { czApplySideInset(); return Object.assign(out, { top: Math.min(out.top, 40), bottom: 30, left: 20 }); }
  const sh = sheet ? sheet.offsetHeight || 0 : 0;
  return Object.assign(out, { bottom: Math.min(sh + (p && p.extra != null ? p.extra : 30), H - (p && p.reserve != null ? p.reserve : 200)) });
}
// easeTo nobīde, lai vieta būtu redzamajā kartes daļā virs paneļa (portretā) vai pa labi no kolonnas (ainavā)
function czSheetOffset(sheet, extra = 20) {
  const H = typeof map !== 'undefined' && map ? map.getContainer().clientHeight : window.innerHeight;
  if (czLandscape()) { czApplySideInset(); return [0, 0]; }
  const sh = Math.min((sheet && sheet.offsetHeight) || H * 0.5, H * 0.62);
  return [0, Math.max(90, (H - sh) / 2 + extra) - H / 2];
}
// Audits 21.12 Nr. 14: ļoti šaurā ekrānā (≤ 340 px, piem. 320 px) meklēšanas vietturis nogriezās („Kur brauksi? Ievadi galam…”) —
// tur īsāks „Kur brauksi?” (i18n.js tulko arī mainītu placeholder). Mainot platumu / pagriežot — atjauno.
const CZ_SEARCH_PH = 'Kur brauksi? Ievadi galamērķi', CZ_SEARCH_PH_SHORT = 'Kur brauksi?', CZ_NARROW_MQ = '(max-width: 340px)';
function czSearchPlaceholder() {
  const q = typeof document !== 'undefined' && document.getElementById('searchInput');
  if (!q || !window.matchMedia) return;
  const want = window.matchMedia(CZ_NARROW_MQ).matches ? CZ_SEARCH_PH_SHORT : CZ_SEARCH_PH;
  if (q.dataset.czPh !== want) { q.dataset.czPh = want; q.placeholder = want; }
}
if (typeof window !== 'undefined' && window.matchMedia && typeof document !== 'undefined') {
  const mq = window.matchMedia(CZ_NARROW_MQ);
  if (mq.addEventListener) mq.addEventListener('change', czSearchPlaceholder);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', czSearchPlaceholder); else czSearchPlaceholder();
}

if (typeof module !== 'undefined') module.exports = { CZ_LAND_MQ, czLandscape, czSideInset, czApplySideInset, czSheetPad, czSheetOffset };
