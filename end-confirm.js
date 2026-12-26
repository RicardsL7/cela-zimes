// 8. posms (26.12.2026, īpašnieka izvēle): „Beigt” — ar apstiprinājumu, lai navigāciju neizbeidz nejaušs pieskāriens braucot.
// Pieskāriens „Beigt” → virs apakšējās joslas kartīte „Beigt navigāciju?” ar „Turpināt” (droša izvēle, fokuss) un „Beigt”.
// Pati aizveras pēc 8 s vai ja navigācija beidzas citādi (ierašanās, Braucieni…). Pēc ierašanās („Esi klāt!”) — bez jautājuma.
const CZ_END_ASK = { ms: 8000 };
const czEndAskSt = { t: 0 };
// Pure: vai jāprasa apstiprinājums
function czEndNeedsAsk(nav) { return !!(nav && nav.active && !nav.arrived); }
// Pure: kur novietot kartīti — virs apakšējās joslas un virs visa, kas ir tās kolonnā (spidometrs, brīdinājuma josla), lai tie
// paliek redzami; tikpat plata kā josla (ainavā — joslas kolonnā kreisajā pusē, pie „Beigt” pogas). r: { l, r, t, b }
function czEndPlace(bar, obstacles, vh) {
  if (!bar) return null;
  let top = bar.t;
  for (const o of obstacles) if (o && o.r > bar.l + 4 && o.l < bar.r - 4 && o.b > top - 140 && o.t < top) top = Math.min(top, o.t);
  return { left: Math.round(bar.l), width: Math.round(bar.r - bar.l), bottom: Math.max(12, Math.round(vh - top + 10)) };
}
function czEndPlaceBox(box) {
  const R = id => { const el = typeof id === 'string' ? document.getElementById(id) : id; if (!el || el.hidden || !el.getClientRects().length) return null;
    if (getComputedStyle(el).visibility === 'hidden') return null; const b = el.getBoundingClientRect(); return { l: b.left, r: b.right, t: b.top, b: b.bottom }; };
  const p = czEndPlace(R(document.querySelector('.bottombar')), [R('limitBadge'), R('nextSign')], innerHeight);
  if (!p) { box.style.left = box.style.width = box.style.bottom = box.style.right = ''; return; }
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
  box.addEventListener('keydown', e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); czEndAskClose(true); } });
  // Navigācija beigusies citādi (ierašanās, Braucieni, demo) — jautājums pazūd
  new MutationObserver(() => { if (!document.documentElement.classList.contains('navigating')) czEndAskClose(false); })
    .observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
}
if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', czEndAskInit); else czEndAskInit();
}
if (typeof module !== 'undefined') module.exports = { czEndNeedsAsk, CZ_END_ASK, czEndPlace };
