// Ceļa Zīmes — manevra bulta uz ceļa (vizuālā pārveide, 1. posms, 24.12.2026).
// Agrāk (nav.js turnArrowGeom + app-gl.js): balta līnija tieši pa maršruta virsotnēm + atsevišķa bultas gala ikona.
// Krustojumā OSRM ģeometrijā ir 1–3 m „drupačas”, tāpēc līnija lūza „Z” formā, gals nesakrita ar līniju, un platums bija
// pikseļos (3D slīpumā neizskatījās kā priekšmets uz ceļa). Tagad bulta ir VIENS daudzstūris uz kartes plaknes:
//   1) maršruta posms ap manevru (pirms: max(40 m, 3 s × ātrums), pēc: ~2 gala garumi; nekad pāri iepriekšējam / nākamajam
//      manevram; divi manevri tuvu — bulta tikai pirmajam (26.12.2026), otrais — „Pēc tam”; aplī — līdz izbrauktuvei + 15 m);
//   2) ass: vienmērīgi punkti ik 1 m → Duglasa–Peikera vienkāršošana (0,4 m) → katrs stūris noapaļots ar fiksētu rādiusu
//      (1,6 × pusplatums, 4…10 m; ne vairāk kā 0,45 no īsākā posma);
//   3) U-pagrieziens — pusloks (labās puses satiksmē pa kreisi, kreisās — pa labi);
//   4) platums pikseļos pārrēķināts metros pie manevra tālummaiņas: kāts = maršruta apmale + 6 px (bulta vienmēr nosedz
//      maršrutu), gals 2,5 × kāts plats, 2 × garš (3D slīpumā × 1,15);
//   5) pārbaude: daudzstūris nedrīkst krustot pats sevi — citādi šaurāks (līdz 3 reizēm) vai bultu nezīmē vispār.
// Bultu būvē reizi manevram (un pēc tālummaiņas maiņas ≥ 0,5), ne katrā kadrā. Maršruta līniju zem bultas nerāda (span).
// Tīrās funkcijas — tests/run.js; pārlūkā — app-gl.js setTurnArrow.

const ARROW_TILE_M = 40075016.686 / 512;     // metri pikselī pie z0 ekvatorā (MapLibre 512 px flīzes)
function arrowMpp(lat, zoom) { return ARROW_TILE_M * Math.cos(lat * Math.PI / 180) / Math.pow(2, zoom); }
// Maršruta apmales platums pikseļos (tā pati izteiksme kā app-gl.js route-casing: exponential 1.5; CZ_ROUTE_WIDTHS.casing).
// 25.12.2026 (īpašnieks: „līnija tumša un smagnēja”): apmale tikai ~1 px katrā pusē ap gaišo līniju.
const ROUTE_CASING_STOPS = [[10, 5.5], [15, 12], [18, 27]];
function routeCasingPx(z) {
  const s = ROUTE_CASING_STOPS;
  if (z <= s[0][0]) return s[0][1];
  if (z >= s[s.length - 1][0]) return s[s.length - 1][1];
  let i = 1; while (z > s[i][0]) i++;
  const [z0, w0] = s[i - 1], [z1, w1] = s[i], base = 1.5;
  const t = (Math.pow(base, z - z0) - 1) / (Math.pow(base, z1 - z0) - 1);
  return w0 + (w1 - w0) * t;
}

// ---------- Ģeometrija metros (lokāla projekcija ap manevru) ----------
function arrowProj(lng0, lat0) {
  const kx = 111320 * Math.cos(lat0 * Math.PI / 180), ky = 110540;
  return { to: p => [(p[0] - lng0) * kx, (p[1] - lat0) * ky], from: x => [lng0 + x[0] / kx, lat0 + x[1] / ky] };
}
function arrowCum(pts) { const c = [0]; for (let i = 1; i < pts.length; i++) c.push(c[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])); return c; }
function arrowAt(pts, cum, d) {
  const n = pts.length; d = Math.max(0, Math.min(d, cum[n - 1]));
  let lo = 0, hi = n - 2;
  while (lo < hi) { const m = (lo + hi + 1) >> 1; if (cum[m] <= d) lo = m; else hi = m - 1; }
  const i = lo, L = cum[i + 1] - cum[i] || 1e-9, t = (d - cum[i]) / L;
  return [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * t, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * t];
}
function arrowResample(pts, step = 1) {
  const cum = arrowCum(pts), L = cum[cum.length - 1], out = [];
  const n = Math.max(1, Math.round(L / step));
  for (let k = 0; k <= n; k++) out.push(arrowAt(pts, cum, L * k / n));
  return out;
}
function arrowDP(pts, tol) {
  if (pts.length < 3) return pts.slice();
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop(); let best = -1, bd = tol;
    const [ax, ay] = pts[a], [bx, by] = pts[b], L = Math.hypot(bx - ax, by - ay) || 1e-9;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs((bx - ax) * (ay - pts[i][1]) - (ax - pts[i][0]) * (by - ay)) / L;
      if (d > bd) { bd = d; best = i; }
    }
    if (best >= 0) { keep[best] = 1; stack.push([a, best], [best, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}
// Krustojuma „drupačas”: posmus < minM saplūdina (abus galus aizstāj ar viduspunktu), pirmo un pēdējo punktu nekustina
function arrowMerge(pts, minM) {
  let p = pts.slice();
  for (let guard = 0; guard < 200 && p.length > 2; guard++) {
    let bi = -1, bl = minM;
    for (let i = 0; i < p.length - 1; i++) { const l = Math.hypot(p[i + 1][0] - p[i][0], p[i + 1][1] - p[i][1]); if (l < bl) { bl = l; bi = i; } }
    if (bi < 0) break;
    if (bi === 0) p.splice(1, 1); else if (bi === p.length - 2) p.splice(p.length - 2, 1);
    else p.splice(bi, 2, [(p[bi][0] + p[bi + 1][0]) / 2, (p[bi][1] + p[bi + 1][1]) / 2]);
  }
  return p;
}
// Stūri noapaļo ar loku (fiksēts rādiuss, ierobežots ar posmu garumu)
function arrowFillet(pts, r0) {
  if (pts.length < 3) return pts.slice();
  const out = [pts[0]];
  for (let i = 1; i < pts.length - 1; i++) {
    const p = pts[i], a = pts[i - 1], b = pts[i + 1];
    const v1 = [a[0] - p[0], a[1] - p[1]], v2 = [b[0] - p[0], b[1] - p[1]];
    const l1 = Math.hypot(v1[0], v1[1]), l2 = Math.hypot(v2[0], v2[1]);
    if (l1 < 1e-6 || l2 < 1e-6) continue;
    const u1 = [v1[0] / l1, v1[1] / l1], u2 = [v2[0] / l2, v2[1] / l2];
    const cosA = Math.max(-1, Math.min(1, u1[0] * u2[0] + u1[1] * u2[1])), ang = Math.acos(cosA);   // leņķis starp posmiem
    const turn = Math.PI - ang;                                         // pagrieziena leņķis
    if (turn < 0.05) { out.push(p); continue; }
    const tanHalf = Math.tan(ang / 2);
    let r = r0, t = r / tanHalf;
    const tMax = 0.45 * Math.min(l1, l2);
    if (t > tMax) { t = tMax; r = t * tanHalf; }
    const s = [p[0] + u1[0] * t, p[1] + u1[1] * t], e = [p[0] + u2[0] * t, p[1] + u2[1] * t];
    const bis = [u1[0] + u2[0], u1[1] + u2[1]], bl = Math.hypot(bis[0], bis[1]) || 1e-9;
    const cd = r / Math.sin(ang / 2), c = [p[0] + bis[0] / bl * cd, p[1] + bis[1] / bl * cd];
    const a0 = Math.atan2(s[1] - c[1], s[0] - c[0]);
    let a1 = Math.atan2(e[1] - c[1], e[0] - c[0]), da = a1 - a0;
    while (da > Math.PI) da -= 2 * Math.PI; while (da < -Math.PI) da += 2 * Math.PI;
    const n = Math.max(2, Math.ceil(Math.abs(da) / (Math.PI / 18)));
    for (let k = 0; k <= n; k++) { const aa = a0 + da * k / n; out.push([c[0] + Math.cos(aa) * r, c[1] + Math.sin(aa) * r]); }
  }
  out.push(pts[pts.length - 1]);
  return out;
}
// Kopējais pagrieziena leņķis gar asi (radiāni, ar zīmi: + pa kreisi)
function arrowTurnTotal(pts) {
  let s = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const a = Math.atan2(pts[i][1] - pts[i - 1][1], pts[i][0] - pts[i - 1][0]), b = Math.atan2(pts[i + 1][1] - pts[i][1], pts[i + 1][0] - pts[i][0]);
    let d = b - a; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; s += d;
  }
  return s;
}
// U-pagrieziens: taisni līdz pagriezienam, pusloks, atpakaļ paralēli līdz maršruta punktam pēc pagrieziena (lai bulta ir
// skaidra, nevis savilkta cilpa, un gals sakrīt ar maršrutu). Puse — kur maršruts atgriežas (otra brauktuve); ja vienā
// līnijā — pēc satiksmes puses (labās puses satiksmē pa kreisi).
function arrowUturnAxis(pts, minR, leftDefault, straightBack) {
  const p0 = pts[0], p1 = pts[Math.min(3, pts.length - 1)];
  let dx = p1[0] - p0[0], dy = p1[1] - p0[1]; const dl = Math.hypot(dx, dy) || 1; dx /= dl; dy /= dl;
  const end = pts[pts.length - 1];
  let far = 0; for (const p of pts) far = Math.max(far, (p[0] - p0[0]) * dx + (p[1] - p0[1]) * dy);
  const lat = dx * (end[1] - p0[1]) - dy * (end[0] - p0[0]);           // > 0 — gals pa kreisi no braukšanas virziena
  const left = Math.abs(lat) > 2 ? lat > 0 : leftDefault;
  const R = Math.max(minR, Math.min(20, Math.abs(lat) / 2));
  const side = left ? 1 : -1, nx = -dy * side, ny = dx * side;
  const projEnd = (end[0] - p0[0]) * dx + (end[1] - p0[1]) * dy;
  const back = Math.max(6, far - projEnd);
  const V = [p0[0] + dx * far, p0[1] + dy * far], C = [V[0] + nx * R, V[1] + ny * R], out = [];
  for (let d = 0; d < far; d += 1) out.push([p0[0] + dx * d, p0[1] + dy * d]);
  const a0 = Math.atan2(V[1] - C[1], V[0] - C[0]);
  for (let k = 0; k <= 18; k++) { const a = a0 + side * Math.PI * k / 18; out.push([C[0] + Math.cos(a) * R, C[1] + Math.sin(a) * R]); }
  // Atpakaļceļš — no pusloka gala tieši uz maršruta punktu posma beigās: gals ir uz ceļa (šaurā cilpā pusloks platāks par
  // ceļu — tad atpakaļceļš nedaudz saiet kopā), matadatā (165°) — izbraukšanas virzienā. Ja gals pārāk tuvu vai tā bulta krusto
  // sevi (straightBack) — taisni atpakaļ (tad maršruta līnija pievienojas no bultas gala, join).
  const E = out[out.length - 1], gx = end[0] - E[0], gy = end[1] - E[1], gl = Math.hypot(gx, gy);
  if (!straightBack && gl >= 6 && (gx * -dx + gy * -dy) / gl > 0.5) { for (let d = 1; d < gl; d += 1) out.push([E[0] + gx * d / gl, E[1] + gy * d / gl]); out.push(end.slice()); }
  else for (let d = 1; d <= back; d += 1) out.push([E[0] - dx * d, E[1] - dy * d]);
  return out;
}
// Daudzstūris: kreisā mala → gals → labā mala atpakaļ → noapaļota aste
function arrowPolygon(axis, shaftW, headW, headL) {
  const cum = arrowCum(axis), L = cum[cum.length - 1], hw = shaftW / 2;
  if (L < headL + 4) return null;
  const shaftEnd = L - headL * 0.85, left = [], right = [];
  const n = Math.max(8, Math.round(shaftEnd / 0.8));
  for (let k = 0; k <= n; k++) {
    const d = shaftEnd * k / n, p = arrowAt(axis, cum, d), b = arrowAt(axis, cum, Math.min(L, d + 1)), a = arrowAt(axis, cum, Math.max(0, d - 1));
    const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1, nx = -dy / l, ny = dx / l;
    left.push([p[0] + nx * hw, p[1] + ny * hw]); right.push([p[0] - nx * hw, p[1] - ny * hw]);
  }
  arrowUnloop(left); arrowUnloop(right);   // asā pagriezienā iekšējā mala veido cilpu (rādiuss < puse kāta) — nogriež
  const tip = axis[axis.length - 1], base = arrowAt(axis, cum, L - headL);
  const dx = tip[0] - base[0], dy = tip[1] - base[1], l = Math.hypot(dx, dy) || 1, nx = -dy / l, ny = dx / l, hh = headW / 2;
  const t0 = axis[0], t1 = arrowAt(axis, cum, 1), ang = Math.atan2(t1[1] - t0[1], t1[0] - t0[0]), cap = [];
  for (let k = 1; k < 10; k++) { const a = ang - Math.PI / 2 - Math.PI * k / 10; cap.push([t0[0] + Math.cos(a) * hw, t0[1] + Math.sin(a) * hw]); }
  const ring = [...left, [base[0] + nx * hh, base[1] + ny * hh], tip, [base[0] - nx * hh, base[1] - ny * hh], ...right.reverse(), ...cap, left[0]];
  ring.join = [base[0] + dx * 0.4, base[1] + dy * 0.4];   // punkts bultas galā (iekšpusē) — stilizētam puslokam maršruts turpinās no šejienes
  return ring;
}
// Lauztas līnijas cilpas (pati sevi krusto) → krustpunkts; vietā. Ass pagrieziens (≥ 150°) citādi nedotu bultu vispār.
function arrowUnloop(pl) {
  const o = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  for (let i = 0; i < pl.length - 3; i++) {
    const a = pl[i], b = pl[i + 1];
    for (let j = pl.length - 2; j >= i + 2; j--) {
      const c = pl[j], d = pl[j + 1], d1 = o(a, b, c), d2 = o(a, b, d), d3 = o(c, d, a), d4 = o(c, d, b);
      if (d1 * d2 < 0 && d3 * d4 < 0) {
        const t = d3 / (d3 - d4);
        pl.splice(i + 1, j - i, [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
        break;
      }
    }
  }
  return pl;
}
function arrowSelfIntersects(ring) {
  const n = ring.length - 1;
  const o = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  for (let i = 0; i < n; i++) {
    const a = ring[i], b = ring[i + 1];
    const minx = Math.min(a[0], b[0]), maxx = Math.max(a[0], b[0]), miny = Math.min(a[1], b[1]), maxy = Math.max(a[1], b[1]);
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      const c = ring[j], d = ring[j + 1];
      if (Math.max(c[0], d[0]) < minx || Math.min(c[0], d[0]) > maxx || Math.max(c[1], d[1]) < miny || Math.min(c[1], d[1]) > maxy) continue;
      if (o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0) return true;
    }
  }
  return false;
}

// ---------- Kurš maršruta posms ----------
const ARROW_ROUND = ['roundabout', 'rotary', 'roundabout turn'];
function arrowKind(step) { return typeof navManeuverKind === 'function' ? navManeuverKind(step) : require('./nav.js').navManeuverKind(step); }
function arrowSignificant(st) { const k = arrowKind(st); return k !== 'straight' && k !== 'depart'; }
// Maršruta virziens (grādi) starp diviem attālumiem
function arrowBearing(route, d0, d1) {
  const pt = d => { const c = route.cum, n = c.length; d = Math.max(0, Math.min(d, c[n - 1])); let i = 0; while (i < n - 2 && c[i + 1] < d) i++;
    const t = (d - c[i]) / ((c[i + 1] - c[i]) || 1e-9), a = route.coords[i], b = route.coords[i + 1]; return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; };
  const a = pt(d0), b = pt(d1), k = Math.cos(a[1] * Math.PI / 180);
  return (Math.atan2((b[0] - a[0]) * k, b[1] - a[1]) * 180 / Math.PI + 360) % 360;
}
// Pirmā vieta pēc at, kur virziens atšķiras no b0 par > 150° (≤ 120 m)
function arrowReverseAt(route, at, b0) {
  const total = route.cum[route.cum.length - 1];
  for (let d = at + 2; d <= Math.min(total, at + 120); d += 2) {
    const b = arrowBearing(route, d, Math.min(total, d + 4)), diff = Math.abs(((b - b0 + 540) % 360) - 180);
    if (diff > 150) return d;
  }
  return null;
}
// Posms metros [a0, a1] pa maršrutu manevram step (route.steps elements ar _start)
function arrowSpan(route, step, o) {
  const cum = route.cum, total = cum[cum.length - 1], at = cum[step._start];
  const steps = route.steps, i = steps.indexOf(step);
  let prevAt = -Infinity, nextAt = Infinity, next = null;
  for (let k = i - 1; k >= 0; k--) if (arrowSignificant(steps[k]) && cum[steps[k]._start] < at - 0.5) { prevAt = cum[steps[k]._start]; break; }
  for (let k = i + 1; k < steps.length; k++) if (cum[steps[k]._start] > at + 0.5) { if (arrowSignificant(steps[k]) || /exit/.test((steps[k].maneuver || {}).type || '')) { nextAt = cum[steps[k]._start]; next = steps[k]; break; } }
  const type = (step.maneuver || {}).type || '';
  let before = Math.max(40, Math.min(90, 3 * (o.speedMs || 0)));
  before = Math.max(12, Math.min(before, at - prevAt - 4));
  let after = Math.max(25, o.headL * 2.2), doneAt = at + 10;   // doneAt — manevrs izbraukts: bulta maigi izgaist
  if (arrowKind(step) === 'uturn') {
    // U-pagrieziens: bultai jāaptver visa cilpa — līdz vietai, kur virziens apgriezies (> 150°), + 1,5 gala garuma
    const b0 = arrowBearing(route, at - 8, at), rev = arrowReverseAt(route, at, b0);
    after = (rev != null ? rev - at : 60) + o.headL * 1.5;
    doneAt = rev != null ? rev : at + 20;
  } else if (ARROW_ROUND.includes(type)) {
    // aplī — līdz izbrauktuvei (nākamais posms 'exit rotary' / 'exit roundabout') + 15 m
    after = next && /exit/.test(next.maneuver.type) ? nextAt - at + 15 : 40;
    doneAt = next && /exit/.test(next.maneuver.type) ? nextAt + 5 : at + 20;
  } else if (next && nextAt - at < Math.max(12, o.headL + 6) && !/arrive/.test(next.maneuver.type)) {
    // Pārskats: tik tuvi (< ~12 m), ka pirmajam pagriezienam nepietiek vietas bultas galam (piem., U-pagrieziens kā divi kreisie
    // šaurā sadalošajā joslā) — viena bulta caur abiem (veido „U”, ne „S”)
    after = nextAt - at + Math.max(20, o.headL * 2);
    doneAt = nextAt + 10;
  } else if (next) after = Math.min(after, Math.max(Math.min(o.headL + 2, nextAt - at - 3), nextAt - at - 6));
  // 26.12.2026 (īpašnieks, kā Waze): divi manevri tuvu — vairs NE viena „savērpta” bulta caur abiem (izskatījās kā S); skaidra bulta
  // pirmajam (gals vienmēr aiz pagrieziena), otrais — kartītē „Pēc tam”; pabraucot pirmo, uzreiz otrā bulta (arrowPick)
  const a1 = Math.min(total, at + after);
  return { a0: Math.max(0, at - before), a1, at, doneAt: Math.min(doneAt, a1) };
}

// Galvenā funkcija. route — { coords, cum, steps }, step — manevrs. o: { zoom, speedMs, pitch, leftHand }.
// Atgriež { ring: [[lng,lat]…], a0, a1 } vai null.
function arrowShape(route, step, o = {}) {
  if (!route || !step || !step.maneuver) return null;
  const kind = arrowKind(step);
  if (kind === 'arrive' || kind === 'depart' || kind === 'straight') return null;
  if (/^exit /.test(step.maneuver.type || '')) return null;   // izbraukšana no apļa — to jau rāda apļa bulta
  const at = route.cum[step._start], c0 = route.coords[step._start];
  const zoom = o.zoom || 17, mpp = arrowMpp(c0[1], zoom);
  const pitchK = (o.pitch || 0) > 30 ? 1.1 : 1;
  // Kā Waze (īpašnieka pārbaude 24.12.): kāts — maršruta platumā (apmale; zem bultas līnija nav zīmēta, tāpēc nekas neizspraucas),
  // gals proporcionāls: garums ~1,4 kāta, platums ~1,85 kāta
  let shaftW = routeCasingPx(zoom) * mpp;
  const headLp = shaftW * 1.4 * pitchK;
  const span = arrowSpan(route, step, Object.assign({}, o, { headL: headLp }));
  if (span.a1 - span.a0 < 12) return null;
  const P = arrowProj(c0[0], c0[1]), cum = route.cum;
  // Projicē tikai posma tuvumu (garš maršruts — ne visas virsotnes)
  let i0 = step._start, i1 = step._start;
  while (i0 > 0 && cum[i0] > span.a0) i0--;
  while (i1 < cum.length - 1 && cum[i1] < span.a1) i1++;
  const pts = route.coords.slice(i0, i1 + 1).map(P.to), cl = cum.slice(i0, i1 + 1);
  // posms [a0, a1] (pa maršruta garumu; lokālā projekcija — tie paši metri ±0,5 %)
  const seg = [arrowAt(pts, cl, span.a0)];
  for (let i = 0; i < pts.length; i++) if (cl[i] > span.a0 + 0.01 && cl[i] < span.a1 - 0.01) seg.push(pts[i]);
  seg.push(arrowAt(pts, cl, span.a1));
  // U-pagrieziens — tikai, ja manevrs pats ir U-pagrieziens (aplī apgriešanās / 4. izbrauktuve seko aplim, nevis puslokam).
  // Vispirms — pa īsto ceļu (cilpa caur sadalošo joslu); ja tik šaurā cilpā bulta krustotu sevi — stilizēts pusloks, un
  // maršruta līniju zem tā nerāda visā posmā (citādi īstā cilpa redzama bultas iekšpusē).
  const uturn = kind === 'uturn', casingHalf = routeCasingPx(zoom) * mpp / 2;
  const build = (stylized, w) => {
    const hw = w / 2;
    let axis = arrowMerge(arrowDP(arrowResample(seg, 1), 0.4), 4);
    if (stylized) axis = arrowUturnAxis(arrowResample(seg, 1), Math.max(1.3 * w, 4), !o.leftHand, stylized === 2);
    else axis = arrowFillet(axis, Math.max(4, Math.min(10, 1.6 * hw)));
    // Gals ne garāks par taisno daļu beigās (citādi trijstūris „nogriež” stūri, ja pēc pagrieziena ceļš īss)
    const straight = arrowStraightTail(axis), headL = Math.max(w * 1.0, Math.min(w * 1.4 * pitchK, straight * 0.95));
    const headW = Math.max(w * 1.6, w * 1.85 * pitchK * Math.min(1, headL / (w * 1.4 * pitchK)));
    const ring = arrowPolygon(axis, w, headW, headL);
    if (ring && !arrowSelfIntersects(ring)) { ring.axis = axis; ring.headW = headW; ring.headL = headL; return ring; }
    return null;
  };
  // Matadata (≥ 140°, ne U-pagrieziens): ja pa īsto ceļu bulta krusto sevi (abi posmi tuvu viens otram) — arī pusloks
  const hairpin = !uturn && Math.abs(arrowTurnTotal(arrowDP(seg, 2))) > 2.44;
  // stylized: 1 — pusloks ar atpakaļceļu uz maršruta punktu; 2 — ar taisnu atpakaļceļu
  const styl = [[1, 1], [1, 0.82], [2, 1], [2, 0.82], [1, 0.67], [2, 0.67]];
  // Matadatai — vienkāršs „U” (taisns atpakaļceļš; maršruta līnija pievienojas no bultas gala), nevis „R”
  // (matadatā: ja pa īsto ceļu neiznāk platā bulta — „U”, nevis ļoti šaura bulta pa ceļu)
  const tries = uturn ? [[false, 1], [false, 0.82], ...styl]
    : hairpin ? [[false, 1], [false, 0.82], [2, 1], [2, 0.82], [2, 0.67], [false, 0.67], [false, 0.55]]
    : [[false, 1], [false, 0.82], [false, 0.67], [false, 0.55]];
  for (const [stylized, k] of tries) {
    const w = shaftW * k, ring = build(stylized, w);
    if (!ring) continue;
    // Kur maršruta ass ir zem bultas — tur līniju nezīmē (arī stūrī, kur noapaļotā bulta iet nedaudz iekšpusē: citādi asais
    // līnijas stūris izspraucas). Kur ass ārpus bultas — līnija paliek: nekad nepazūd ceļš bez bultas. Stilizētam puslokam —
    // viss posms (bulta pati rāda ceļu, īstā šaurā cilpa zem tās tikai traucētu).
    const cover = stylized ? [[span.a0, span.a1]] : arrowCover(pts, cl, span.a0, span.a1, ring, casingHalf, uturn ? 0 : w);
    // Stilizēts pusloks ir platāks par šauru cilpu, tāpēc tā gals ir sānis no ceļa (līdz ~2 kātiem): maršruta līnija pēc bultas
    // sākas zem bultas gala (join) un pievienojas ceļam — bez spraugas starp bultu un līniju.
    return { ring: ring.map(P.from), a0: span.a0, a1: span.a1, at, doneAt: span.doneAt, shaftW: w, uturn, stylized: !!stylized, cover,
      join: stylized && ring.join ? P.from(ring.join) : null, headW: ring.headW, headL: ring.headL, origin: c0, mpp,
      ...arrowAxisAlong(ring.axis, pts, cl, span.a0, span.a1, stylized ? w / 2 : 0) };
  }
  return null;
}
// Bultas ass (ik 1 m) → maršruta metri katram punktam: secīgi tuvākais maršruta punkts (uz priekšu ≤ ~36 m, katrs metrs uz
// priekšu +0,1 m „sods” — noapaļotā stūrī netiek iesprūsts, U puslokā turp-ceļš nepārlec uz atpakaļceļu). Noapaļots stūris (īsāks par ceļu) un stilizēts pusloks
// (garāks par šauru cilpu) tā sakrīt ar braucēja vietu — ne proporcionāli.
function arrowAxisAlong(axis, pts, cl, a0, a1, hold) {
  const A = arrowResample(axis, 1), R = [];
  for (let d = a0; d <= a1 + 1e-6; d += 1) R.push([arrowAt(pts, cl, d), d]);
  const al = [], off = [], sc = arrowCum(A);
  let k = 0;
  for (let i = 0; i < A.length; i++) {
    const lim = Math.min(R.length - 1, k + Math.ceil((i ? sc[i] - sc[i - 1] : 1) * 3) + 36);
    let best = k, bd = Infinity;
    for (let j = k; j <= lim; j++) { const q = R[j][0], dd = Math.hypot(q[0] - A[i][0], q[1] - A[i][1]) + 0.1 * (j - k); if (dd < bd) { bd = dd; best = j; } }
    k = best; al.push(R[k][1]); off.push(Math.hypot(R[k][0][0] - A[i][0], R[k][0][1] - A[i][1]));
  }
  al[al.length - 1] = Math.max(al[al.length - 1], a1);
  if (hold) {   // stilizēts pusloks (~πR) pret šauru cilpu / asu stūri: kamēr bulta uz ceļa, aste seko braucējam; kur pusloks
    // atiet no ceļa (> hold m) — „U” paliek vesels līdz doneAt, tad izgaist (citādi aste aizskrietu braucējam priekšā)
    let i = 0; while (i < off.length - 1 && off[i] <= hold) i++;
    return { axis: A, axisAlong: al, holdS: sc[i] };
  }
  return { axis: A, axisAlong: al };
}
// Bulta „apēdas” līdz ar braucēju (kā Waze): daudzstūris no braucēja vietas (along + 1 m — aste zem bultiņas) līdz galam.
// Vieta uz ass — pēc axisAlong. Gals (galva + 5 m) paliek redzams līdz manevra izbraukšanai (doneAt), tad izgaist (czTurnArrowSet).
// Astes vieta uz ass (metri) braucējam „along”
function arrowTrimS(shape, along) {
  const axis = shape.axis, al = shape.axisAlong, cum = arrowCum(axis), L = cum[cum.length - 1], t = along + 1;
  let i = 0; while (i < al.length - 1 && al[i + 1] <= t) i++;
  let s = cum[i];
  if (i < al.length - 1 && al[i + 1] > al[i]) s += (cum[i + 1] - cum[i]) * Math.min(1, (t - al[i]) / (al[i + 1] - al[i]));
  return { s: Math.min(s, L - shape.headL - 5, shape.holdS != null ? shape.holdS : Infinity), cum, L };
}
function arrowTrim(shape, along) {
  if (!shape || !shape.axis) return shape ? shape.ring : null;
  if (along == null || along + 1 <= shape.a0) return shape.ring;
  const axis = shape.axis, { s, cum } = arrowTrimS(shape, along);
  if (s <= 0.05) return shape.ring;
  const sl = [arrowAt(axis, cum, s)];
  for (let j = 0; j < axis.length; j++) if (cum[j] > s + 0.05) sl.push(axis[j]);
  const ring = arrowPolygon(sl, shape.shaftW, shape.headW, shape.headL);
  if (!ring) return null;
  const P = arrowProj(shape.origin[0], shape.origin[1]);
  return ring.map(P.from);
}
// Taisnās daļas garums ass beigās (virziens ≤ 15° no gala virziena)
function arrowStraightTail(axis) {
  const n = axis.length; if (n < 2) return 0;
  const e = axis[n - 1], q = axis[n - 2], dir = Math.atan2(e[1] - q[1], e[0] - q[0]);
  let len = 0;
  for (let i = n - 1; i > 0; i--) {
    const a = axis[i - 1], b = axis[i], d = Math.atan2(b[1] - a[1], b[0] - a[0]);
    let df = Math.abs(d - dir); if (df > Math.PI) df = 2 * Math.PI - df;
    if (df > 0.26) break;
    len += Math.hypot(b[0] - a[0], b[1] - a[1]);
  }
  return len;
}
function arrowInside(p, ring) {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i], b = ring[j];
    if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]) c = !c;
  }
  return c;
}
function arrowEdgeDist(p, ring) {
  let best = Infinity;
  for (let i = 0; i < ring.length - 1; i++) {
    const a = ring[i], b = ring[i + 1], dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy || 1e-12;
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L));
    best = Math.min(best, Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy));
  }
  return best;
}
// Nosegtie posmi [[no, līdz], …] metros pa maršrutu: ass punkts bultas iekšpusē (paraugi ik 1 m; spraugas < 2 m aizpilda)
// Asā pagriezienā (≥ 120°) noapaļotā bulta iet stūra iekšpusē un maršruta stūra punkts paliek ārpus tās (150° — ~20 m) —
// tur līnija izspraustos. Tāpēc īsu spraugu (≤ 6 kāti + 8 m) STARP diviem nosegtiem posmiem, kuras punkti visi ir bultas
// tuvumā (≤ 4 kāti + 4 m no malas), arī nezīmē: bulta pati rāda pagriezienu (Waze tāpat). U-pagriezienam (fill = 0) nepiepilda:
// īstā cilpa, kas iet ārpus bultas, paliek redzama.
function arrowCover(pts, cum, a0, a1, ring, half, fill) {
  const out = []; let cur = null;
  for (let d = a0; d <= a1 + 1e-6; d += 1) {
    const p = arrowAt(pts, cum, d), ok = arrowInside(p, ring) && arrowEdgeDist(p, ring) >= Math.min(0.3, half * 0.1);
    if (ok) { if (cur && d - cur[1] <= 2.01) cur[1] = d; else { cur = [d, d]; out.push(cur); } }
  }
  const iv = out.filter(c => c[1] - c[0] >= 2), merged = [];
  for (const c of iv) {
    const last = merged[merged.length - 1];
    let near = !!last && !!fill && c[0] - last[1] <= 6 * fill + 8;
    for (let d = last ? last[1] : 0; near && d <= c[0]; d += 1) { const p = arrowAt(pts, cum, d); if (!arrowInside(p, ring) && arrowEdgeDist(p, ring) > 4 * fill + 4) near = false; }
    if (near) last[1] = c[1]; else merged.push(c.slice());
  }
  return merged;
}

// Maršruta daļa [from, to] metros pa maršrutu (ar visiem līkumiem) — routePointAt no nav.js
function routeSliceM(route, from, to) {
  const rp = typeof routePointAt === 'function' ? routePointAt : require('./nav.js').routePointAt;
  if (to - from < 0.5) return [];
  const a = rp(route, from), b = rp(route, to), out = [[a.lng, a.lat]];
  for (let i = a.idx + 1; i <= b.idx; i++) out.push(route.coords[i]);
  out.push([b.lng, b.lat]);
  return out;
}
// Atlikusī maršruta daļa bez posmiem zem bultas (span.cover — kur bulta maršrutu nosedz pilnībā): nekas neizspraucas
function routeRestMinusSpan(route, along, span) {
  const total = route.cum[route.cum.length - 1], a = Math.max(0, along || 0);
  const cover = (span && span.cover) || [], out = [];
  let from = a;
  for (const [c0, c1] of cover) {
    if (c1 <= from) continue;
    if (c0 > from) out.push(routeSliceM(route, from, Math.min(total, c0 + 0.5)));
    from = Math.max(from, c1 - 0.5);
  }
  const rest = routeSliceM(route, from, total);
  if (span && span.join && rest.length && cover.length && from >= cover[cover.length - 1][1] - 0.5) rest.unshift(span.join);
  out.push(rest);
  return out.filter(l => l.length >= 2);
}

// ---------- Pārlūkā (app-gl.js installRouteLayers / setTurnArrow / drawRoute) ----------
// Maršruta līnija (25.12.2026, īpašnieka pārbaude telefonā: „tumša un smagnēja — vajag gaiši zilu ar smalku, nedaudz tumšāku
// maliņu”): bez gaišās ārmalas, apmale ~1 px katrā pusē. Toņi — CZ_ROUTE_THEMES (3 varianti izvēlei; preview: ?line=1|2|3).
// Nobrauktā daļa — pelēka, alternatīvie — pelēkzili (kā līdz šim).
const CZ_ROUTE_W = (a, b, c) => ['interpolate', ['exponential', 1.5], ['zoom'], 10, a, 15, b, 18, c];
const CZ_ROUTE_WIDTHS = { line: [4, 9.5, 23], casing: ROUTE_CASING_STOPS.map(x => x[1]), done: [3, 7, 17] };
const CZ_ROUTE_THEMES = {   // 1 — gaišzils (Waze), 2 — debeszils, 3 — klasiskais zils
  1: { night: { line: '#5ab8ff', casing: '#2a7fd8' }, day: { line: '#2f9bff', casing: '#1667c8' } },
  2: { night: { line: '#4fd0ff', casing: '#1b98d0' }, day: { line: '#12a6ec', casing: '#0a7bb4' } },
  3: { night: { line: '#6aa8ff', casing: '#3a6fd8' }, day: { line: '#4a8ef7', casing: '#1d56c4' } },
};
const CZ_ROUTE_THEME_DEFAULT = 1;
function czRouteThemeId() {
  try {
    if (typeof czIsPreview === 'function' && czIsPreview()) {   // tikai preview — īpašnieks salīdzina toņus
      const q = /[?&]line=([123])(&|$)/.exec(location.search);
      if (q) { localStorage.setItem('cz.routeTheme', q[1]); return +q[1]; }
      const v = +localStorage.getItem('cz.routeTheme');
      if (CZ_ROUTE_THEMES[v]) return v;
    }
  } catch { /* privātais režīms */ }
  return CZ_ROUTE_THEME_DEFAULT;
}
function czRouteColors(themeId) {
  const dark = typeof ALERT_THEME === 'undefined' || ALERT_THEME !== 'light', t = CZ_ROUTE_THEMES[themeId || czRouteThemeId()] || CZ_ROUTE_THEMES[1];
  const tone = dark ? t.night : t.day;
  return dark ? { halo: 'rgba(0,0,0,0)', casing: tone.casing, line: tone.line, done: '#4a5363', altCasing: '#3b5a86', alt: '#8fb2dd', arrowCase: '#173252', arrowCaseW: 3 }
    : { halo: 'rgba(0,0,0,0)', casing: tone.casing, line: tone.line, done: '#a3acb9', altCasing: '#7d93b3', alt: '#c3d5ee', arrowCase: '#0b2a4a', arrowCaseW: 4 };
}
// Bulta TIEŠI kā /design/ paraugā „3D” (īpašnieks 25.12.2026: „lietotnē kļuva plāna, plakana, malas robainas”): balta ar
// 1,1 m biezumu (fill-extrusion, vertikāls gradients — redzams pelēks sāns), ēna 5 px (0,32), tumša apmale 3 px (dienā 4).
// Cēlonis robainām malām: 0,3 m biezumam sāni bija 0–1 px šķēlītes (bez izlīdzināšanas) — 1,1 m sāns ir vienmērīgs gradients.
// Platums — maršruta platumā (arrowShape). Otrs avots (turn-arrow-ghost) — izgaistošajai bultai.
const CZ_ARROW_H = 1.1, CZ_ARROW_SHADOW = 0.32;
function czTurnArrowLayers(map, emptyFc) {
  const c = czRouteColors();
  for (const id of ['turn-arrow-ghost', 'turn-arrow']) {
    map.addSource(id, { type: 'geojson', data: emptyFc });
    map.addLayer({ id: id + '-shadow', type: 'fill', source: id, minzoom: 13,
      paint: { 'fill-color': '#000', 'fill-opacity': CZ_ARROW_SHADOW, 'fill-translate': [0, 5], 'fill-translate-anchor': 'viewport' } });
    map.addLayer({ id: id + '-casing', type: 'line', source: id, minzoom: 13, layout: { 'line-join': 'round' },
      paint: { 'line-color': c.arrowCase, 'line-width': c.arrowCaseW, 'line-opacity': 1 } });
    map.addLayer({ id: id + '-fill', type: 'fill-extrusion', source: id, minzoom: 13,
      paint: { 'fill-extrusion-color': '#ffffff', 'fill-extrusion-height': CZ_ARROW_H, 'fill-extrusion-base': 0, 'fill-extrusion-opacity': 1, 'fill-extrusion-vertical-gradient': true } });
    // 5. posms (neatkarīgais pārskats): visi fill-extrusion slāņi dala vienu dziļuma buferi — 3D ēka starp kameru un bultu
    // izgrieza bultas balto ķermeni (palika tikai apmale). Plakana balta kopija ZEM ēku slāņa: ēka (puscaurspīdīga) to
    // pārklāj, bulta „spīd cauri”; kur ēkas nav, 3D bulta zīmējas pāri — izskats nemainās. Bez 3D ēkām slāņa nav.
    if (map.getLayer('building-3d')) map.addLayer({ id: id + '-xray', type: 'fill', source: id, minzoom: 13,
      paint: { 'fill-color': '#ffffff', 'fill-opacity': 1 } }, 'building-3d');
  }
  czArrow.key = null; czArrow.shape = null; czArrow.ring = null; czArrow.finished = new Set();
  if (czArrow.fadeRaf) cancelAnimationFrame(czArrow.fadeRaf);
  czArrow.fadeRaf = 0;
  if (typeof state !== 'undefined' && state.nav) state.nav.arrowSpan = null;   // jauns stils — bulta vēl nav uzzīmēta, maršruts pilns
  czRouteZoomWatch(map);
}
const czArrow = { key: null, shape: null, step: null, route: null, ring: null, along: null, finished: new Set(), fadeRaf: 0 };
const CZ_ARROW_FADE_MS = 400;
// Izgaišana: pašreizējais daudzstūris → ghost avots, necaurspīdība 1 → 0 (400 ms), tad tukšs. Galvenais avots — uzreiz tukšs.
function czArrowFade(map) {
  const ring = czArrow.ring, main = map.getSource('turn-arrow'), ghost = map.getSource('turn-arrow-ghost');
  czArrow.ring = null;
  if (main) main.setData({ type: 'FeatureCollection', features: [] });
  if (!ring || !ghost || typeof requestAnimationFrame !== 'function') return;
  ghost.setData({ type: 'Feature', geometry: { type: 'Polygon', coordinates: [ring] }, properties: {} });
  if (czArrow.fadeRaf) cancelAnimationFrame(czArrow.fadeRaf);
  const t0 = performance.now();
  const set = k => {
    if (!map.getLayer('turn-arrow-ghost-fill')) return;
    map.setPaintProperty('turn-arrow-ghost-fill', 'fill-extrusion-opacity', k);
    map.setPaintProperty('turn-arrow-ghost-casing', 'line-opacity', k);
    map.setPaintProperty('turn-arrow-ghost-shadow', 'fill-opacity', CZ_ARROW_SHADOW * k);
    if (map.getLayer('turn-arrow-ghost-xray')) map.setPaintProperty('turn-arrow-ghost-xray', 'fill-opacity', k);
  };
  const step = () => {
    const k = 1 - Math.min(1, (performance.now() - t0) / CZ_ARROW_FADE_MS);
    set(k * k);
    if (k > 0) czArrow.fadeRaf = requestAnimationFrame(step);
    else { czArrow.fadeRaf = 0; ghost.setData({ type: 'FeatureCollection', features: [] }); set(1); }
  };
  step();
}
// Bulta redzama no tālummaiņas 13 — kad robeža pārkāpta, maršrutu pārzīmē uzreiz (citādi līdz nākamajam GPS punktam
// redzama sprauga bez bultas vai līnija zem bultas). Reizi kartei (stila maiņa klausītāju nedubulto).
function czRouteZoomWatch(map) {
  if (!map || map._czZoomWatch) return;
  map._czZoomWatch = true;
  let above = map.getZoom() >= 13;
  map.on('zoom', () => {
    const now = map.getZoom() >= 13;
    if (now === above) return;
    above = now;
    if (typeof state !== 'undefined' && state.nav && state.nav.route && state.nav.arrowSpan && typeof drawRoute === 'function') drawRoute(state.nav.route, state.nav.shown);
  });
}
// Bultu rāda, līdz braucējs pabraucis garām tās galam (a1 − 3 m) — arī aplī līdz izbrauktuvei; tikai tad nākamā / nekā
// Izņēmums: ja nākamā bulta jau gaida (tuvs nākamais manevrs) un šis manevrs jau izbraukts (> 5 m aiz tā) — uzreiz nākamā,
// citādi tā parādītos tikai ~9 m pirms sava pagrieziena. Aplī nākamais solis ir izbraukšana (bultu nerāda) — tur paliek.
function arrowStepShows(step) {
  if (!step || !step.maneuver) return false;
  const kind = arrowKind(step);
  return !(kind === 'arrive' || kind === 'depart' || kind === 'straight' || /^exit /.test(step.maneuver.type || ''));
}
function arrowKeep(cur, geo, route, along) {
  if (!cur || !cur.shape || cur.route !== route || along == null) return geo;
  if (geo && geo.step === cur.step) return geo;
  if (geo && arrowStepShows(geo.step) && along > Math.min(cur.shape.at + 5, cur.shape.doneAt != null ? cur.shape.doneAt : Infinity)) return geo;
  const end = cur.shape.doneAt != null ? cur.shape.doneAt + 2 : cur.shape.a1 - 3;
  return along < end && along > cur.shape.a0 - 600 ? { step: cur.step, kept: true } : geo;
}
// Jauns maršruts (pārrēķins) — vecā bulta uzreiz prom (citādi ~1 s virs jaunā, negrieztā maršruta)
function czTurnArrowClear(map) {
  czArrow.key = ''; czArrow.shape = null; czArrow.step = null; czArrow.route = null; czArrow.ring = null;
  for (const id of ['turn-arrow', 'turn-arrow-ghost']) { const src = map && map.getSource && map.getSource(id); if (src) src.setData({ type: 'FeatureCollection', features: [] }); }
}
// geo — nav.js turnArrowGeom rezultāts ({ step, … }) vai null. Pilno daudzstūri būvē reizi manevram / tālummaiņas solim (0,5);
// katrā kadrā (ik ≥ 0,4 m) to „apgriež” līdz braucējam (arrowTrim). Manevrs izbraukts (doneAt) vai palicis tikai gals — izgaist,
// un šis manevrs vairs netiek rādīts (finished), arī ja nav-guide vēl uz to norāda.
function czTurnArrowSet(map, geo, route, o) {
  const src = map && map.getSource('turn-arrow');
  if (!src) return null;
  if (czArrow.route !== route) czArrow.finished = new Set();
  geo = arrowKeep(czArrow, geo, route, o.along);
  if (geo && czArrow.finished.has(geo.step)) geo = null;
  if (!geo || !route || !geo.step) {
    if (czArrow.key !== '') { czArrow.key = ''; czArrow.shape = null; czArrow.step = null; czArrowFade(map); }
    return null;
  }
  const z = Math.round((o.zoom || 17) * 2) / 2, key = geo.step._start + ':' + z;
  if (key !== czArrow.key || czArrow.route !== route) {
    const sameStep = czArrow.step === geo.step && czArrow.route === route;
    if (!sameStep && czArrow.ring) czArrowFade(map);             // iepriekšējā (izbraukta) — izgaist, jaunā parādās uzreiz
    czArrow.key = key; czArrow.route = route; czArrow.step = geo.step; czArrow.along = null;
    czArrow.shape = arrowShape(route, geo.step, Object.assign({}, o, { zoom: z }));
  }
  const shape = czArrow.shape;
  if (!shape) { if (czArrow.ring) czArrowFade(map); return null; }
  const along = o.along;
  if (along != null && along > shape.doneAt + 2) { czArrow.finished.add(geo.step); czArrow.key = ''; czArrow.shape = null; czArrow.step = null; czArrowFade(map); return null; }
  // Pārzīmē, kad braucējs pavirzījies ≥ 2 ekrāna px (min 0,4 m) — ne katrā kadrā (MapLibre katru reizi pārstrādā datus)
  if (czArrow.ring && czArrow.along != null && along != null && Math.abs(along - czArrow.along) < Math.max(0.4, 2 * (shape.mpp || 0.2))) return shape;
  const ring = arrowTrim(shape, along);
  if (!ring) { czArrow.finished.add(geo.step); czArrow.key = ''; czArrow.shape = null; czArrow.step = null; czArrowFade(map); return null; }
  czArrow.ring = ring; czArrow.along = along;
  src.setData({ type: 'Feature', geometry: { type: 'Polygon', coordinates: [ring] }, properties: {} });
  return shape;
}

if (typeof module !== 'undefined') module.exports = { czTurnArrowLayers, arrowShape, arrowSpan, arrowMpp, routeCasingPx, arrowProj, arrowResample, arrowDP, arrowFillet,
  arrowPolygon, arrowSelfIntersects, arrowUnloop, arrowTurnTotal, arrowUturnAxis, arrowCover, arrowStraightTail, arrowMerge, arrowInside, ROUTE_CASING_STOPS, arrowKeep, arrowStepShows, arrowTrim, arrowTrimS, czRouteZoomWatch, routeSliceM, routeRestMinusSpan, czRouteColors, CZ_ROUTE_THEMES, CZ_ROUTE_WIDTHS };
