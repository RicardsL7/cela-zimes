// 6. posms (26.12.2026): kustība un dizaina sistēma — viens ritms visam.
// Laiki un līkne — dizaina sistēmā (style-gl.css :root --m-*): parādīšanās 260 ms, iebraukšana 380 ms, pazušana 260 ms,
// pieskāriens 120 ms, cubic-bezier(.2, .8, .2, 1); „samazināt kustību” — tikai caurspīdīgums 120 ms.
//
// Pārvietošanās tikai ar transform (FLIP). Spidometrs, sānu pogas, brīdinājuma josla un „Pārskats” maina vietu, kad mainās
// lapas stāvoklis (navigācija sākas / beidzas, josla parādās, kartīte kļūst augstāka). Līdz šim to darīja `top` / `bottom`
// pārejas — katrs kadrs pārrēķināja izkārtojumu. Tagad vieta mainās uzreiz (izkārtojums vienreiz), bet acīm elements
// aizslīd no vecās vietas ar `translate` (GPU, bez izkārtojuma). Pārtraukta kustība turpinās no tās vietas, kur tā ir.
const CZ_MOTION = { inMs: 260, enterMs: 380, outMs: 260, fastMs: 120, ease: 'cubic-bezier(.2, .8, .2, 1)', maxPx: 600 };
const CZ_MOTION_SEL = ['#limitBadge', '.fab-stack', '#nextSign', '#overviewBtn'];
const czMo = { rects: new Map(), anims: new Map(), on: false };

function czMotionReduced() {
  try { return !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches); } catch { return false; }
}
function czMotionOk() {
  try { return typeof CSS !== 'undefined' && CSS.supports && CSS.supports('translate', '1px 1px') && typeof Element.prototype.animate === 'function'; }
  catch { return false; }
}
// Redzama elementa vieta (ar pašreizējo kustību); paslēpts — null. Mēra apakšējās malas vidu: brīdinājuma josla (un navigācijā
// spidometrs, „Pārskats”) ir piesieti apakšai un centrēti — mainoties tikai izmēram (garāks teksts), tie nekustas.
// Kamēr elementam iet sava CSS animācija / pāreja (piem., joslas iebraukšana), vieta nav īsta — null (no tās kustību nesāk).
function czMotionRect(el) {
  if (!el || el.hidden || !el.getClientRects().length) return null;
  if (el.getAnimations && el.getAnimations().some(a => (a.animationName || a.transitionProperty) && a.playState === 'running')) return null;
  if (typeof getComputedStyle === 'function' && getComputedStyle(el).visibility === 'hidden') return null;   // gala pārskats: paslēpts spidometrs neslīd no vecās vietas
  const r = el.getBoundingClientRect();
  return r.width && r.height ? { x: r.left + r.width / 2, y: r.bottom } : null;
}
// Pure: cik jāpārvieto, lai elements sāktu vecajā vietā (null — nekustas / lēciens par lielu / nav redzams)
function czMotionDelta(from, to, maxPx) {
  if (!from || !to) return null;
  const dx = from.x - to.x, dy = from.y - to.y;
  if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return null;
  if (Math.abs(dx) > maxPx || Math.abs(dy) > maxPx) return null;   // piem., ainava ↔ portrets — bez kustības
  return { dx: Math.round(dx * 10) / 10, dy: Math.round(dy * 10) / 10 };
}
function czMotionEls() {
  const out = [];
  for (const s of CZ_MOTION_SEL) { const el = document.querySelector(s); if (el) out.push(el); }
  return out;
}
function czMotionSnap() { for (const el of czMotionEls()) if (!czMo.anims.has(el)) czMo.rects.set(el, czMotionRect(el)); }
// Redzamā vieta kustības laikā = izkārtojuma vieta, kur kustība sākās, + pašreizējais translate (vairākas izmaiņas vienā kadrā
// vai pārtraukta kustība — nākamā sākas tieši no redzamās vietas)
function czMotionNow(el) {
  const a = czMo.anims.get(el);
  if (!a || a.playState !== 'running') return czMo.rects.get(el) || null;
  const t = (getComputedStyle(el).translate || '').split(' ').map(parseFloat);
  const base = a.czBase;
  return base ? { x: base.x + (t[0] || 0), y: base.y + (t[1] || 0) } : null;
}
function czMotionEnd(el, a) { if (czMo.anims.get(el) === a) { czMo.anims.delete(el); czMo.rects.set(el, czMotionRect(el)); } }
function czMotionFlip() {
  if (!czMo.on) return;
  const reduced = czMotionReduced();
  for (const el of czMotionEls()) {
    const from = czMotionNow(el), prev = czMo.anims.get(el);
    if (prev) { prev.cancel(); czMo.anims.delete(el); }
    const to = czMotionRect(el);
    const d = reduced ? null : czMotionDelta(from, to, CZ_MOTION.maxPx);
    czMo.rects.set(el, to);
    if (!d) continue;
    const a = el.animate([{ translate: [d.dx, d.dy].map(v => v + 'px').join(' ') }, { translate: 'none' }],
      { duration: CZ_MOTION.enterMs, easing: CZ_MOTION.ease });
    a.czBase = to;
    a.onfinish = () => czMotionEnd(el, a);
    czMo.anims.set(el, a);
  }
}
function czMotionInit() {
  if (czMo.on || !czMotionOk() || typeof MutationObserver === 'undefined') return;
  czMo.on = true;
  czMotionSnap();
  // html klases (navigating, ns-on, nav-ban-off …) un html style (--ns-b, --ns-h, --nav-ban-b) nosaka šo elementu vietu
  new MutationObserver(czMotionFlip).observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'style'] });
  const ns = document.getElementById('nextSign');
  if (ns) new MutationObserver(czMotionFlip).observe(ns, { attributes: true, attributeFilter: ['hidden'] });
  // Ekrāna pagriešana / izmēra maiņa — bez kustības, tikai jaunas vietas
  addEventListener('resize', () => { for (const a of czMo.anims.values()) a.cancel(); czMo.anims.clear(); czMotionSnap(); });
  // Vieta var mainīties arī bez html izmaiņām (piem., apakšējā josla parādās) — mierā ik pēc 0,5 s pieraksta jaunās vietas,
  // lai nākamā kustība nesāktos no novecojušas vietas (4 mērījumi, bez izkārtojuma maiņas)
  // Gala pārskats: tikai navigācijā (citādi 4 izkārtojuma mērījumi ik pēc 0,5 s visu laiku); ārpus tās vietas pieraksta html izmaiņas
  setInterval(() => { if (!document.hidden && document.documentElement.classList.contains('navigating')) czMotionSnap(); }, 500);
}
if (typeof document !== 'undefined' && typeof window !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', czMotionInit); else czMotionInit();
}
if (typeof module !== 'undefined') module.exports = { CZ_MOTION, CZ_MOTION_SEL, czMotionDelta, czMotionRect };
