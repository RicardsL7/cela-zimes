// Ceļa Zīmes — navigācijas vadība (02.12.2026): pakāpeniski manevru brīdinājumi, pozīcijas paredzēšana, plūstoša bulta,
// auto-zoom pie pagrieziena, GPS aizkaves rādītājs (tikai preview).
//
// 1) Pagrieziena logs (05.12.2026): ikdienā NAV redzams (nav „Turpini taisni X km”). Parādās ~30 s pirms pagrieziena pēc
//    ātruma (150…1000 m), paliek līdz pagriezienam, izgaist ~25 m pēc tā (navBannerUpdate). Kad redzams — 1. brīdinājums
//    (prepare), 2. (turnIn), „Tagad” (now); tuvs nākamais pagrieziens — „Pēc tam”. Sākumā / pēc pārrēķināšanas — īsi.
//    Robežas — data/nav-cues.json (attālums UN laiks × ātrums; pilsēta / ārpus pilsētas / šoseja; jūdzēm — savas vērtības).
// 2) Aizkave: agrāk katrs GPS punkts tika animēts 0,9 s no vecās vietas (bulta atpalika par GPS vecumu + ~1 s). Tagad:
//    vieta uz maršruta = pēdējais piesaistītais punkts + ātrums × (tagad − punkta laiks), ≤ 2,5 s uz priekšu; bulta, līnija un
//    kamera kustas katrā kadrā; jauns punkts tikai izlabo (~0,3 s). Attālums līdz pagriezienam — no paredzētās vietas, 4× s.
// 3) Auto-zoom: no 2. brīdinājuma karte pietuvinās krustojumam, pēc pagrieziena (+30 m) atgriežas.
// Tīrās funkcijas (navCues*, navNextSignificant, navPredictAlong) — tests/run.js; pārējais — pārlūkā (app-gl.js globālie).
const NAV_KIND = typeof navManeuverKind === 'function' ? navManeuverKind : require('./nav.js').navManeuverKind;

function navCuesPrepare(cfg, imperial) {
  const conv = v => v.mi != null ? v.mi * 1609.344 : v.ft != null ? v.ft * 0.3048 : v.m;
  const out = {};
  for (const [name, p] of Object.entries(cfg.profiles)) {
    const imp = imperial && cfg.imperial && cfg.imperial[name];
    const cue = k => ({ m: imp && imp[k] ? conv(imp[k]) : p[k].m, s: p[k].s });
    out[name] = Object.assign({}, p, { prepare: cue('prepare'), turnIn: cue('turnIn'), now: cue('now') });
  }
  const res = Object.assign({}, cfg, { profiles: out });
  for (const k of ['banner', 'alerts']) {             // jūdzēm — robežas „apaļos” pēdās / jūdzēs
    const imp = imperial && cfg.imperial && cfg.imperial[k];
    if (!cfg[k] || !imp) continue;
    res[k] = Object.assign({}, cfg[k]);
    for (const f of ['minM', 'maxM']) if (imp[f]) res[k][f] = conv(imp[f]);
  }
  return res;
}
// Ceļa tips: šoseja (OSRM motorway, ierobežojums ≥ 100 vai ātrums ≥ 95), ārpus pilsētas (> 60 / ≥ 65), citādi pilsēta
function navCueProfile(cfg, o) {
  const lim = o.limitKmh, sp = o.speedKmh || 0, cls = o.classes || [];
  if (cls.includes('motorway') || (lim != null && lim >= 100) || sp >= cfg.highwaySpeedKmh) return 'highway';
  if ((lim != null && lim > cfg.profiles.urban.maxLimitKmh) || sp >= cfg.ruralSpeedKmh) return 'rural';
  return 'urban';
}
function navCueThresholds(cfg, profile, speedMs) {
  const p = cfg.profiles[profile], v = Math.max(0, speedMs || 0), th = c => Math.max(c.m, c.s * v);
  return { prepare: th(p.prepare), turnIn: th(p.turnIn), now: Math.max(th(p.now), cfg.minNowM) };
}
const NAV_PHASES = ['far', 'prepare', 'turnIn', 'now'];
// Posms pēc attāluma; ar nelielu histerēzi (neatgriežas tālākā posmā, ja tikai GPS svārstās)
function navCuePhase(toNext, th, prev, hyst = 0.1) {
  const ph = toNext <= th.now ? 'now' : toNext <= th.turnIn ? 'turnIn' : toNext <= th.prepare ? 'prepare' : 'far';
  const pi = NAV_PHASES.indexOf(prev), ci = NAV_PHASES.indexOf(ph);
  if (pi > ci && toNext <= th[prev] * (1 + hyst)) return prev;
  return ph;
}
// Nākamais nozīmīgais manevrs (taisni / ielas nosaukuma maiņa netiek skaitīti) un tas, kas pēc tā
function navNextSignificant(route, along) {
  const sig = st => { const k = NAV_KIND(st); return k !== 'straight' && k !== 'depart'; };
  let next = null, then = null;
  for (const st of route.steps) {
    if (route.cum[st._start] <= along + 5 || !sig(st)) continue;
    if (!next) next = st; else { then = st; break; }
  }
  if (!next) next = route.steps[route.steps.length - 1];
  return { step: next, toNext: Math.max(0, route.cum[next._start] - along), at: route.cum[next._start], then, thenAt: then ? route.cum[then._start] : null };
}
// Paredzētā vieta uz maršruta (m no sākuma) pēc pēdējā piesaistītā GPS punkta
function navPredictAlong(fix, nowMs, cfg) {
  if (!fix) return null;
  const p = cfg.predict, dt = Math.max(0, Math.min(p.maxAheadS, (nowMs - fix.t) / 1000));
  return fix.along + (fix.v >= p.minSpeedMs ? fix.v * dt : 0);
}

// Pagrieziena loga redzamība. mem — { step, at, flashUntil } (saglabājas starp kadriem). Atgriež
// { show, step, toNext, then, passed, flash }. Loga attālums: showS × ātrums, robežās minM…maxM. Parādījies — piesaistās
// manevram (nemirgo, ja ātrums mainās vai stāvu pie luksofora), pēc pagrieziena vēl afterTurnM, tad pazūd.
function navBannerShowM(b, speedMs) { return Math.min(b.maxM, Math.max(b.minM, (speedMs || 0) * b.showS)); }
function navBannerUpdate(b, mem, n, along, speedMs, now) {
  const showM = navBannerShowM(b, speedMs);
  const near = n.toNext <= showM;
  if (mem.step && mem.step !== n.step) {
    // Pagrieziens izbraukts: vecais manevrs vēl afterTurnM (ja nākamais nav jau tuvu — tad uzreiz nākamais)
    if (!near && along < mem.at + b.afterTurnM) return { show: true, step: mem.step, toNext: 0, then: null, passed: true };
    mem.step = null;
  }
  if (!mem.step && near) { mem.step = n.step; mem.at = n.at; }
  const then = n.then && n.thenAt != null && n.thenAt - n.at < b.thenM ? n.then : null;
  if (mem.step === n.step) return { show: true, step: n.step, toNext: n.toNext, then };
  if (now < (mem.flashUntil || 0)) return { show: true, step: n.step, toNext: n.toNext, then, flash: true };
  return { show: false, step: n.step, toNext: n.toNext, then: null };
}

// ---------- Pārlūkā ----------
let NAV_CUES_RAW = null;
const NAV_CUES_FALLBACK = { profiles: { urban: { maxLimitKmh: 60, prepare: { m: 800, s: 40 }, turnIn: { m: 250, s: 15 }, now: { m: 50, s: 5 }, zoomTurn: 17.3 },
  rural: { maxLimitKmh: 90, prepare: { m: 800, s: 40 }, turnIn: { m: 250, s: 15 }, now: { m: 50, s: 5 }, zoomTurn: 17 },
  highway: { prepare: { m: 800, s: 40 }, turnIn: { m: 250, s: 15 }, now: { m: 50, s: 5 }, zoomTurn: 16.4 } },
  highwaySpeedKmh: 95, ruralSpeedKmh: 65, hysteresis: 0.1, minNowM: 12, afterTurnM: 30,
  predict: { maxAheadS: 2.5, minSpeedMs: 0.8, correctS: 0.3, maxBackM: 30 }, zoomEaseS: 1.2,
  banner: { showS: 30, minM: 150, maxM: 1000, afterTurnM: 25, thenM: 300, startFlashS: 5, rerouteFlashS: 4, fadeS: 0.6 } };   // ja konfigurāciju neizdodas ielādēt
function navCuesLoad() {
  if (navCuesLoad._p) return navCuesLoad._p;
  return (navCuesLoad._p = fetch('data/nav-cues.json').then(r => r.json()).then(j => { NAV_CUES_RAW = j; }).catch(() => { NAV_CUES_RAW = null; }));
}
function navCues() {
  const imp = typeof czDistUnit === 'function' && czDistUnit() === 'mph';
  return navCuesPrepare(NAV_CUES_RAW || NAV_CUES_FALLBACK, imp);
}

const navG = { fix: null, shown: null, raf: 0, lastT: 0, lastCard: 0, lastDraw: 0, phase: 'far', stepRef: null, zoom: null, bearing: null,
  turnAt: null, lag: null, ban: { step: null, at: 0, flashUntil: 0 } };
function navGuideReset() {
  cancelAnimationFrame(navG.raf);
  Object.assign(navG, { fix: null, shown: null, raf: 0, lastT: 0, phase: 'far', stepRef: null, zoom: null, bearing: null, turnAt: null,
    ban: { step: null, at: 0, flashUntil: 0 } });
}
// Brauciena sākumā / pēc pārrēķināšanas — pirmais virziens īsi redzams (app-gl.js startNav, reroute)
function navBannerFlash(kind) {
  const b = navCues().banner;
  navG.ban.flashUntil = Date.now() + (kind === 'reroute' ? b.rerouteFlashS : b.startFlashS) * 1000;
}
// Kamera pieder navigācijas kadriem (bulta uz maršruta, svaigs GPS punkts)
function navGuideOwnsCamera() {
  return !!(state.nav.active && state.nav.onRoute && navG.fix && navG.raf && Date.now() - navG.fix.wall < 4000);
}
// Jauns GPS punkts uz maršruta (app-gl.js onFix)
function navGuideFix(along, fixTime, speedKmh, accuracy) {
  const cfg = navCues(), now = Date.now();
  const prev = navG.fix;
  let v = speedKmh != null && !isNaN(speedKmh) ? speedKmh / 3.6 : null;
  if (v == null && prev && fixTime > prev.t) v = Math.max(0, (along - prev.along) / ((fixTime - prev.t) / 1000));
  const a = prev ? smoothProgress(prev.along, along, cfg.predict.maxBackM) : along;
  navG.fix = { along: a, t: Math.min(fixTime || now, now), v: v || 0, wall: now };
  if (navG.shown == null || Math.abs(navG.shown - a) > 400) navG.shown = a;
  navG.lag = { age: Math.max(0, now - (fixTime || now)), acc: accuracy };
  if (!navG.raf) navG.raf = requestAnimationFrame(navGuideFrame);
}
function navGuideFrame(ts) {
  navG.raf = 0;
  if (!state.nav.active || !state.nav.route || !navG.fix) return;
  const cfg = navCues(), route = state.nav.route, now = Date.now();
  const dt = navG.lastT ? Math.min(0.25, (ts - navG.lastT) / 1000) : 0;
  navG.lastT = ts;
  if (state.nav.onRoute && now - navG.fix.wall < 4000) {
    const pred = navPredictAlong(navG.fix, now, cfg);
    // Plūstoši tuvojas paredzētajai vietai (bez lēcieniem atpakaļ svārstību dēļ)
    let s = navG.shown == null ? pred : navG.shown + (pred - navG.shown) * Math.min(1, dt / cfg.predict.correctS);
    if (navG.shown != null && s < navG.shown && navG.shown - s <= cfg.predict.maxBackM) s = navG.shown;
    navG.shown = s;
    state.nav.shown = s; state.nav.target = s;
    const p = routePointAt(route, s);
    if (typeof czPuckStop === 'function') { czPuckStop(); czPuckAccFollow(p.lng, p.lat); }   // me-puck.js: bez „vilkšanas” atpakaļ; aplis seko bultai
    if (meMarker) meMarker.setLngLat([p.lng, p.lat]); else createMeMarker(p.lng, p.lat);
    // Virziens — maršruta virziens ~12 m priekšā, izlīdzināts
    const b = routePointAt(route, s + 12).bearing;
    navG.bearing = navG.bearing == null ? b : (navG.bearing + angleDiffSigned(navG.bearing, b) * Math.min(1, dt / 0.35) + 360) % 360;
    if (meMarker) { meMarker.setRotation(navG.bearing); if (typeof czPuckRotationNow === 'function') czPuckRotationNow(navG.bearing); }
    if (ts - navG.lastDraw > 200) { navG.lastDraw = ts; drawRoute(route, s); }
    if (ts - navG.lastCard > 250) { navG.lastCard = ts; navRenderCard(s); }
    if (state.follow) navGuideCamera(p, dt, cfg);
    navLagShow(pred);
  }
  navG.raf = requestAnimationFrame(navGuideFrame);
}
function angleDiffSigned(a, b) { return ((b - a + 540) % 360) - 180; }
function navGuideCamera(p, dt, cfg) {
  const opts = camOpts([p.lng, p.lat], navG.bearing);
  const cam = typeof czCamPrefs === 'function' ? czCamPrefs() : { autoZoom: true };
  const near = navG.phase === 'turnIn' || navG.phase === 'now' || (navG.turnAt != null && navG.shown < navG.turnAt + cfg.afterTurnM);
  const target = cam.autoZoom !== false && near && navG.prof ? Math.max(opts.zoom, cfg.profiles[navG.prof].zoomTurn) : opts.zoom;
  navG.zoom = navG.zoom == null ? target : navG.zoom + (target - navG.zoom) * Math.min(1, dt / cfg.zoomEaseS);
  opts.zoom = navG.zoom;
  map.jumpTo(opts);
}
// Kartīte: posms, bulta, attālums, teksts; pagrieziena bulta kartē no 2. brīdinājuma
function navRenderCard(along) {
  const route = state.nav.route;
  if (!route) return;
  const cfg = navCues(), n = navNextSignificant(route, along);
  const me = state.me || {}, speedMs = me.speedKmh != null ? me.speedKmh / 3.6 : navG.fix ? navG.fix.v : 0;
  const prof = navCueProfile(cfg, { limitKmh: state.limitKmh, speedKmh: me.speedKmh, classes: (n.step.intersections && n.step.intersections[0] && n.step.intersections[0].classes) || [] });
  if (n.step !== navG.stepRef) { navG.stepRef = n.step; navG.phase = 'far'; }
  const phase = navCuePhase(n.toNext, navCueThresholds(cfg, prof, speedMs), navG.phase, cfg.hysteresis);
  navG.phase = phase; navG.prof = prof;
  if (phase === 'turnIn' || phase === 'now') navG.turnAt = n.at;
  const ban = navBannerUpdate(cfg.banner, navG.ban, n, along, speedMs, Date.now());
  const banner = $('navBanner');
  navBannerVisible(banner, ban.show);
  if (ban.show) {
    const st = ban.step, arrive = navManeuverKind(st) === 'arrive';
    const shownPhase = ban.passed ? 'now' : phase === 'far' ? 'prepare' : phase;    // redzams logs — vismaz 1. brīdinājums
    for (const ph of NAV_PHASES) banner.classList.toggle('nav-' + ph, ph === shownPhase);
    $('navIcon').innerHTML = maneuverIcon(st);
    $('navDist').textContent = shownPhase === 'now' && !arrive ? 'Tagad' : navDist(ban.toNext);
    $('navInstr').textContent = maneuverText(st);
    const then = $('navThen');
    if (then) {
      then.hidden = !ban.then;
      if (ban.then) then.querySelector('.nav-then-t').textContent = maneuverText(ban.then);
    }
  }
  document.documentElement.classList.toggle('nav-then-on', !!(ban.show && ban.then));
  setTurnArrow(phase === 'turnIn' || phase === 'now' ? turnArrowGeom(route, n.step, Math.min(n.toNext, TURN_ARROW_SHOW_M), along) : null);
  state.nav.toNext = n.toNext;
  state.nav.phase = phase;
}
// Logs parādās / izgaist (bez lēciena): klase nav-gone (CSS pāreja), html.nav-ban-off — brīdinājuma logs paceļas augšā
function navBannerVisible(el, on) {
  if (!el || el.hidden) return;
  if (el.classList.contains('nav-gone') === !on) return;
  el.classList.toggle('nav-gone', !on);
  el.setAttribute('aria-hidden', on ? 'false' : 'true');
  document.documentElement.classList.toggle('nav-ban-off', !on);
}
// GPS aizkaves rādītājs — tikai preview (mērījumiem braucot)
function navLagShow(pred) {
  if (typeof window === 'undefined' || window.CZ_PREVIEW !== true || !navG.lag) return;
  let el = $('navLag');
  if (!el) { el = document.createElement('div'); el.id = 'navLag'; el.className = 'nav-lag'; el.setAttribute('aria-hidden', 'true'); document.body.appendChild(el); }
  const ahead = Math.round(pred - navG.fix.along), age = (navG.lag.age / 1000).toFixed(1);
  const txt = `GPS ${age} s · +${ahead} m · ±${navG.lag.acc == null ? '?' : Math.round(navG.lag.acc)} m · ${navG.phase}`;
  if (el.textContent !== txt) el.textContent = txt;
}

if (typeof module !== 'undefined') module.exports = { navCuesPrepare, navCueProfile, navCueThresholds, navCuePhase, navNextSignificant, navPredictAlong, navBannerShowM, navBannerUpdate, NAV_PHASES };
