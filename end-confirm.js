// 8. posms (26.12.2026, īpašnieka izvēle): „Beigt” — ar apstiprinājumu, lai navigāciju neizbeidz nejaušs pieskāriens braucot.
// Pieskāriens „Beigt” → virs apakšējās joslas kartīte „Beigt navigāciju?” ar „Turpināt” (droša izvēle, fokuss) un „Beigt”.
// Pati aizveras pēc 8 s vai ja navigācija beidzas citādi (ierašanās, Braucieni…). Pēc ierašanās („Esi klāt!”) — bez jautājuma.
const CZ_END_ASK = { ms: 8000 };
const czEndAskSt = { t: 0 };
// Pure: vai jāprasa apstiprinājums
function czEndNeedsAsk(nav) { return !!(nav && nav.active && !nav.arrived); }
// Pure: kur novietot kartīti — virs apakšējās joslas un virs visa, kas ir tās kolonnā (spidometrs, brīdinājuma josla), lai tie
// paliek redzami; tikpat plata kā josla (ainavā — joslas kolonnā kreisajā pusē, pie „Beigt” pogas). r: { l, r, t, b }
// Gala pārskats: nekad virs manevra kartītes (o.banB — tās apakšmala) un ne pāri sānu pogām (o.fab); ja vietas nav — kompakta
// (bez virsraksta), ja arī tad nav — pāri apakšējai joslai (tās „Beigt” jau nospiests). o.boxH — kartītes augstums.
function czEndPlace(bar, obstacles, vh, o = {}) {
  if (!bar) return null;
  let top = bar.t;
  for (const ob of obstacles) if (ob && ob.r > bar.l + 4 && ob.l < bar.r - 4 && ob.b > top - 140 && ob.t < top) top = Math.min(top, ob.t);
  let bottom = Math.max(12, Math.round(vh - top + 10)), left = Math.round(bar.l), width = Math.round(bar.r - bar.l), compact = false;
  const boxH = o.boxH || 124, minTop = (o.banB || 0) + 8, H = k => (k ? (o.boxHc || 88) : boxH);
  if (vh - bottom - H(false) < minTop) {
    compact = true;
    if (vh - bottom - H(true) < minTop) bottom = Math.max(4, Math.round(vh - bar.b));   // pāri apakšējai joslai
  }
  const cardT = vh - bottom - H(compact), cardB = vh - bottom, f = o.fab;
  if (f && f.l < left + width && f.r > left && f.t < cardB && f.b > cardT) width = Math.max(200, Math.round(f.l - 8 - left));
  return { left, width, bottom, compact };
}
function czEndPlaceBox(box) {
  const R = id => { const el = typeof id === 'string' ? document.getElementById(id) : id; if (!el || el.hidden || !el.getClientRects().length) return null;
    if (getComputedStyle(el).visibility === 'hidden') return null; const b = el.getBoundingClientRect(); return { l: b.left, r: b.right, t: b.top, b: b.bottom }; };
  const ban = R('navBanner'), fab = R(document.querySelector('.fab-stack'));
  box.classList.remove('end-compact');
  const boxH = box.getBoundingClientRect().height || 124;
  box.classList.add('end-compact'); const boxHc = box.getBoundingClientRect().height || 88; box.classList.remove('end-compact');
  const p = czEndPlace(R(document.querySelector('.bottombar')), [R('limitBadge'), R('nextSign')], innerHeight, { banB: ban ? ban.b : 0, fab, boxH, boxHc });
  if (!p) { box.style.left = box.style.width = box.style.bottom = box.style.right = ''; return; }
  box.classList.toggle('end-compact', p.compact);
  box.style.left = p.left + 'px'; box.style.right = 'auto'; box.style.width = p.width + 'px'; box.style.bottom = p.bottom + 'px';
}
function czEndAskClose(back) {
  const box = document.getElementById('endConfirm');
  clearTimeout(czEndAskSt.t); czEndAskSt.t = 0;
  if (!box || box.hidden) return;
  const hadFocus = box.contains(document.activeElement);
  box.hidden = true;
  if (back || hadFocus) { const b = document.getElementById('endNav'); if (b && !b.hidden) try { b.focus({ preventScroll: true }); } catch { /* */ } }
}
function czEndAsk() {
  const nav = typeof state !== 'undefined' ? state.nav : null;
  if (!czEndNeedsAsk(nav)) { if (typeof endNav === 'function') endNav(); return; }
  const box = document.getElementById('endConfirm');
  if (!box) { if (typeof endNav === 'function') endNav(); return; }
  if (!box.hidden) { czEndAskClose(true); return; }   // otrs pieskāriens „Beigt” pogai — aizver jautājumu (nevis beidz)
  box.hidden = false;
  czEndPlaceBox(box);
  const keep = document.getElementById('endKeep');
  if (keep) try { keep.focus({ preventScroll: true }); } catch { /* */ }
  clearTimeout(czEndAskSt.t);
  czEndAskSt.t = setTimeout(() => czEndAskClose(false), CZ_END_ASK.ms);
}
function czEndAskInit() {
  const box = document.getElementById('endConfirm');
  if (!box || box.dataset.ready) return;
  box.dataset.ready = '1';
  document.getElementById('endKeep').addEventListener('click', () => czEndAskClose(true));
  document.getElementById('endYes').addEventListener('click', () => { czEndAskClose(false); if (typeof endNav === 'function') endNav(); });
  addEventListener('resize', () => { if (!box.hidden) czEndPlaceBox(box); });   // pagriešana — jaunā vieta
  // Gala pārskats: kamēr atvērta — brīdinājums parādās / spidometrs paceļas (html klase un --ns-b) → jaunā vieta
  new MutationObserver(() => { if (!box.hidden) czEndPlaceBox(box); }).observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'style'] });
  // Pamatcēlonis CI kļūmei (27.12): klase mainās uzreiz, bet spidometrs / brīdinājums pārvietojas ar CSS pāreju — vieta tika mērīta pārejas
  // vidū un pēc tās vairs netika pārrēķināta. Pāreja beidzas → vēlreiz.
  for (const id of ['limitBadge', 'nextSign']) { const el = document.getElementById(id); if (el) el.addEventListener('transitionend', () => { if (!box.hidden) czEndPlaceBox(box); }); }
  box.addEventListener('keydown', e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); czEndAskClose(true); } });
  // Navigācija beigusies citādi (ierašanās, Braucieni, demo) — jautājums pazūd
  new MutationObserver(() => { if (!document.documentElement.classList.contains('navigating')) czEndAskClose(false); })
    .observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
}
if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', czEndAskInit); else czEndAskInit();
}
if (typeof module !== 'undefined') module.exports = { czEndNeedsAsk, CZ_END_ASK, czEndPlace };
