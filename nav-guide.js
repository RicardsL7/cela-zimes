// Ceļa Zīmes — navigācijas vadība (02.12.2026): pakāpeniski manevru brīdinājumi, pozīcijas paredzēšana, plūstoša bulta,
// auto-zoom pie pagrieziena, GPS aizkaves rādītājs (tikai preview).
//
// 1) Manevra kartīte pēc LAIKA līdz manevram (īpašnieks 25.12.2026; navCardLevel, data/nav-cues.json „cards”):
//    klusums — maza tablete ar pašreizējās ielas nosaukumu; sagatavošanās (~35 s, šosejā ~60 s) — maza kartīte bez skaitļa
//    (+ joslas); darbība (~12 s) — pilna kartīte ar attālumu līdz 10 m un baltā 3D bulta; pēc pagrieziena — atpakaļ tabletē.
//    Ātrums — izlīdzināts īstais (sastrēgumā laiks pēc īstā ātruma), robežas metros ne tuvāk / ne tālāk par Min/Max.
//    Līmenis manevram tikai pieaug (nemirgo). Profili (pilsēta / ārpus / šoseja) — tuvināšanai un šosejas noteikšanai.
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
  for (const k of ['alerts']) {             // jūdzēm — robežas „apaļos” pēdās / jūdzēs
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

// ---------- Manevra kartīte pēc laika (25.12.2026) ----------
// Šosejas nobrauktuve / atzarojums uz šosejas — sagatavošanās agrāk (hwPrepS)
function navIsHighwayStep(step) {
  const t = step && step.maneuver && step.maneuver.type, x = step && step.intersections && step.intersections[0], cls = (x && x.classes) || [];
  if (t === 'on ramp') return false;   // uzbrauktuve uz šosejas no pilsētas — vēl pilsēta
  return t === 'off ramp' || cls.includes('motorway') || (t === 'fork' && (step.ref || '').length > 0 && /^[AE]\d/.test(step.ref));
}
// Robežas metros: laiks × izlīdzināts ātrums, robežās Min…Max. sys — variants (A/B/C), profile — navCueProfile.
function navCardThresholds(cards, sys, profile, step, vEff) {
  const v = cards.variants[sys] || cards.variants[cards.default], hw = profile === 'highway' || navIsHighwayStep(step), sp = Math.max(0, vEff || 0);
  const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
  const act = clamp((hw ? v.hwActS : v.actS) * sp, cards.actMinM, cards.actMaxM);
  return { prep: Math.max(act + 20, clamp((hw ? v.hwPrepS : v.prepS) * sp, cards.prepMinM, cards.prepMaxM)), act, now: Math.max(10, Math.min(act * 0.5, cards.nowS * sp)), hw, pill: v.pill !== false };
}
const NAV_LEVELS = ['quiet', 'prep', 'act'];
// Līmenis. mem — { step, at, level, flashUntil } starp kadriem. n — navNextSignificant. Atgriež
// { level: quiet | prep | act, step, toNext, then, passed, flash, now }. Vienam manevram līmenis tikai pieaug (nemirgo);
// pēc pagrieziena vēl afterTurnM (ja nākamais nav jau tuvu), tad klusums.
function navCardLevel(cards, mem, n, th, along, vEff, now) {
  const raw = n.toNext <= th.act ? 'act' : n.toNext <= th.prep ? 'prep' : 'quiet';
  if (mem.step && mem.step !== n.step) {
    if (raw === 'quiet' && along < mem.at + cards.afterTurnM) return { level: mem.level, step: mem.step, toNext: 0, then: null, passed: true };
    mem.step = null; mem.level = 'quiet';
  }
  let level = raw;
  if (mem.step === n.step && NAV_LEVELS.indexOf(mem.level) > NAV_LEVELS.indexOf(raw)) level = mem.level;   // tikai pieaug
  if (level !== 'quiet') { mem.step = n.step; mem.at = n.at; mem.level = level; }
  const thenGap = Math.max(cards.thenMinM, Math.max(0, vEff || 0) * cards.thenS);
  let then = level !== 'quiet' && n.then && n.thenAt != null && n.thenAt - n.at <= thenGap ? n.then : null;
  // parādījies „Pēc tam” paliek līdz manevram (bremzējot vEff krītas — tas nedrīkst pazust tieši tad, kad vajag)
  if (level !== 'quiet') { if (mem.thenFor === n.step && mem.then && mem.then === n.then) then = mem.then; else if (then) { mem.then = then; mem.thenFor = n.step; } }
  if (level === 'quiet' && now < (mem.flashUntil || 0)) return { level: 'prep', step: n.step, toNext: n.toNext, then: null, flash: true };
  return { level, step: n.step, toNext: n.toNext, then, now: level === 'act' && n.toNext <= th.now };
}
// Izlīdzināts ātrums: pieaug uzreiz (pēc luksofora brīdinājumi nenokavējas), krītas lēni (sastrēgumā laiks pēc īstā ātruma, bez lēcieniem)
function navSmoothSpeed(prev, speedMs, dtS, tauS) {
  const v = Math.max(0, speedMs || 0);
  if (prev == null || v >= prev) return v;
  return prev + (v - prev) * Math.min(1, dtS / tauS);
}
// Vecie posmu nosaukumi (kamera, GPS rādītājs, testi): quiet → far, prep → prepare, act → turnIn / now
function navLevelPhase(c) { return c.passed ? 'now' : c.level === 'act' ? (c.now ? 'now' : 'turnIn') : c.level === 'prep' ? 'prepare' : 'far'; }

// ---------- Pārlūkā ----------
let NAV_CUES_RAW = null;
const NAV_CUES_FALLBACK = { profiles: { urban: { maxLimitKmh: 60, prepare: { m: 800, s: 40 }, turnIn: { m: 250, s: 15 }, now: { m: 50, s: 5 }, zoomTurn: 17.3 },
  rural: { maxLimitKmh: 90, prepare: { m: 800, s: 40 }, turnIn: { m: 250, s: 15 }, now: { m: 50, s: 5 }, zoomTurn: 17 },
  highway: { prepare: { m: 800, s: 40 }, turnIn: { m: 250, s: 15 }, now: { m: 50, s: 5 }, zoomTurn: 16.4 } },
  highwaySpeedKmh: 95, ruralSpeedKmh: 65, hysteresis: 0.1, minNowM: 12, afterTurnM: 30,
  predict: { maxAheadS: 2.5, minSpeedMs: 0.8, correctS: 0.3, maxBackM: 30 }, zoomEaseS: 1.2,
  cards: { default: 'A', variants: { A: { prepS: 35, actS: 12, hwPrepS: 60, hwActS: 15, pill: true } }, prepMinM: 60, prepMaxM: 2500, actMinM: 25, actMaxM: 700,
    nowS: 3, thenS: 10, thenMinM: 60, afterTurnM: 15, speedTauS: 3, startFlashS: 5, rerouteFlashS: 4 } };   // ja konfigurāciju neizdodas ielādēt
function navCuesLoad() {
  if (navCuesLoad._p) return navCuesLoad._p;
  return (navCuesLoad._p = fetch('data/nav-cues.json').then(r => r.json()).then(j => { NAV_CUES_RAW = j; }).catch(() => { NAV_CUES_RAW = null; }));
}
function navCues() {
  const imp = typeof czDistUnit === 'function' && czDistUnit() === 'mph';
  const c = navCuesPrepare(NAV_CUES_RAW || NAV_CUES_FALLBACK, imp);
  if (!c.cards) c.cards = NAV_CUES_FALLBACK.cards;   // vecs nav-cues.json kešatmiņā (pirms 25.12.2026) — kartītes tik un tā strādā
  return c;
}

const navG = { fix: null, shown: null, raf: 0, lastT: 0, lastCard: 0, lastDist: 0, cardAt: null, lastDraw: 0, phase: 'far', stepRef: null, zoom: null, bearing: null,
  turnAt: null, lag: null, vEff: null, vT: 0, ban: { step: null, at: 0, level: 'quiet', flashUntil: 0 } };
function navGuideReset() {
  cancelAnimationFrame(navG.raf);
  if (typeof nbReset === 'function') nbReset();
  Object.assign(navG, { fix: null, shown: null, raf: 0, lastT: 0, cardAt: null, phase: 'far', stepRef: null, zoom: null, bearing: null, turnAt: null,
    vEff: null, vT: 0, ban: { step: null, at: 0, level: 'quiet', flashUntil: 0 } });
}
// Brauciena sākumā / pēc pārrēķināšanas — pirmais virziens īsi redzams (app-gl.js startNav, reroute)
function navBannerFlash(kind) {
  const b = navCues().cards;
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
    // 2. posms: tuvu pagriezienam attālums kartītē ik 100 ms (skaitlis skaitās līdz 10 m — nedrīkst atpalikt); viss pārējais — ik 250 ms
    else if (navG.cardAt != null && ts - navG.lastDist > 100 && typeof nbDist === 'function') { navG.lastDist = ts; nbDist(navDist(Math.max(0, navG.cardAt - s))); }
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
  // 4. posms (pārskats): bultiņa (≈ 0,71 ekrāna augstuma) nedrīkst palikt zem brīdinājuma joslas apakšā — zemos ekrānos kameras
  // apakšējā atkāpe tik, lai bultiņa ir ≥ 8 px virs joslas; maiga (0,5 s), nevis lēciens
  const H = map.getContainer().clientHeight, pl = typeof navA !== 'undefined' && navA.place;
  const needB = pl && pl.on ? Math.max(0, (opts.padding.top || 0) + 2 * 22 + 16 + 2 * (pl.b + pl.h) - H) : 0;
  navG.padB = navG.padB == null ? needB : navG.padB + (needB - navG.padB) * Math.min(1, dt / 0.5);
  if (navG.padB > 0.5) opts.padding = Object.assign({}, opts.padding, { bottom: navG.padB });
  // 3. posms (nav-gesture.js): pirksts uz kartes — kameru neaiztiek (jumpTo atiestatītu žestu); pēc atgriešanās — maiga pāreja;
  // niecīgas izmaiņas (stāvot) — bez jumpTo
  const o = typeof czGestureCam === 'function' ? czGestureCam(opts) : opts;
  if (o) map.jumpTo(o);
}
// Kartītes sistēmas variants: lietotnē — default; preview — ?cards=A|B|C vai demo pārslēdzējs (localStorage)
function navCardSys(cards) {
  try {
    if (typeof czIsPreview === 'function' && czIsPreview()) {
      if (!navCardSys.urlRead) {   // adreses ?cards= — tikai vienreiz (pēc tam demo pārslēdzējs var mainīt)
        navCardSys.urlRead = true;
        const q = /[?&]cards=([ABC])(&|$)/.exec(location.search);
        if (q) localStorage.setItem('cz.cardSys', q[1]);
      }
      const v = localStorage.getItem('cz.cardSys');
      if (v && cards.variants[v]) return v;
    }
  } catch { /* privātais režīms */ }
  return cards.default;
}
// Kartīte (25.12.2026): līmenis pēc laika līdz manevram, tablete / maza kartīte / pilna kartīte; baltā bulta — tikai darbībā
function navRenderCard(along) {
  const route = state.nav.route;
  if (!route || state.nav.arrived) { navG.cardAt = null; return; }   // ieradies — „Esi klāt!” (app-gl.js updateNav); gala pārskats: kadros attālumu vairs nerāda
  const cfg = navCues(), cards = cfg.cards, n = navNextSignificant(route, along), now = Date.now();
  const me = state.me || {}, speedMs = me.speedKmh != null ? me.speedKmh / 3.6 : navG.fix ? navG.fix.v : 0;
  // izlīdzināts īstais ātrums (laiks līdz manevram sastrēgumā — pēc īstā ātruma, bet bez lēcieniem)
  const dt = navG.vT ? Math.min(2, (now - navG.vT) / 1000) : 0;
  navG.vEff = navSmoothSpeed(navG.vEff, speedMs, dt, cards.speedTauS);
  navG.vT = now;
  const prof = navCueProfile(cfg, { limitKmh: state.limitKmh, speedKmh: me.speedKmh, classes: (n.step.intersections && n.step.intersections[0] && n.step.intersections[0].classes) || [] });
  const sys = navCardSys(cards), th = navCardThresholds(cards, sys, prof, n.step, navG.vEff);
  const c = navCardLevel(cards, navG.ban, n, th, along, navG.vEff, now);
  const phase = navLevelPhase(c);
  navG.phase = phase; navG.prof = prof; navG.sys = sys;
  if (c.level === 'act' && !c.passed) navG.turnAt = n.at;
  const banner = $('navBanner'), show = c.level !== 'quiet';
  navBannerVisible(banner, show);
  if (show) {
    for (const ph of NAV_PHASES) banner.classList.toggle('nav-' + ph, ph === phase);
    banner.classList.toggle('nb-prep', c.level === 'prep' && !c.passed);
    banner.classList.toggle('nb-act', c.level === 'act' || !!c.passed);
    nbRender(banner, Object.assign({}, c, { prep: c.level === 'prep' && !c.passed }), phase);   // nav-banner.js
  }
  // Tablete klusumā: pašreizējās ielas nosaukums (app-gl.js updateNav → state.nav.street); C variantā — nav
  if (typeof nbPill === 'function') nbPill(!show && th.pill ? state.nav.street || '' : '');
  document.documentElement.classList.toggle('nav-pill-sys', th.pill);   // ar tableti iela ir augšā — apakšā nedublē (visu braucienu, nemirgo)
  navG.cardAt = show && !c.passed && c.level === 'act' && c.step === n.step ? n.at : null;
  document.documentElement.classList.toggle('nav-then-on', !!(show && c.then));
  setTurnArrow(c.level === 'act' && !c.passed ? turnArrowGeom(route, n.step, Math.min(n.toNext, TURN_ARROW_SHOW_M), along) : null);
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

if (typeof module !== 'undefined') module.exports = { navCuesPrepare, navCueProfile, navCueThresholds, navCuePhase, navNextSignificant, navPredictAlong, navIsHighwayStep, navCardThresholds, navCardLevel, navLevelPhase, navSmoothSpeed, NAV_LEVELS, NAV_PHASES };
