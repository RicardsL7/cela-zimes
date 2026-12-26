// Ceļa Zīmes — brīdinājuma josla (#nextSign) navigācijā un braucot (05.12.2026; 4. posms 25.12.2026 — melna josla apakšā, A „Josla”).
//
// Ātruma radari / kameras, dzelzceļa pārbrauktuves un (4. posms) lietotāju ziņojumi — policija, avārija, sastrēgums, bedre u. c.
// (luksofori, gājēju pārejas u.c. — tikai kartē, joslā ne).
//   • Parādās ~20 s pirms objekta pēc pašreizējā ātruma (pilsētā ~280 m, ārpus ~500 m, šosejā ~800 m; data/nav-cues.json „alerts”).
//   • Tikai uz mana ceļa un manā virzienā: maršrutā — signs.routeSignsAhead (pretējā virziena zīmes / kameras atmestas),
//     bez maršruta — signs.signsAheadOnRoad (līdz krustojumam). Ja nogriežos prom — logs pazūd uzreiz.
//   • Parādījies — paliek līdz objektam (arī stāvot pie luksofora), izgaist ~30 m aiz tā.
//   • Radars: ikona, attālums, ātruma ierobežojums tajā vietā; ātrāk par atļauto → sarkans + viens signāls.
//   • Dzelzceļš: ikona, attālums, ar barjeru / bez (ja OSM ir crossing:barrier).
//   • Divi objekti tuvu (groupM) — tuvākais ar „+1”. Vidējā ātruma posmi (OSM enforcement=average_speed) — ja ir dati.
//   • K5: valstīs, kur radaru brīdinājumi aizliegti, radari netiek rādīti (alertLegal); dzelzceļi — vienmēr.
//   • Skaņa: viens maigs signāls, kad logs parādās; vēl viens — tikai pārsniedzot ātrumu.
// Tīrās funkcijas (navAlertsShowM, navAlertsDecide, navSectionState) — tests/run.js; pārējais — pārlūkā (app-gl.js globālie).

function navAlertsShowM(a, speedMs) { return Math.min(a.maxM, Math.max(a.minM, (speedMs || 0) * a.showS)); }

// cands — [{ key, kind: 'camera'|'rail'|'section', dist (m līdz objektam; < 0 — garām), limit?, limitApprox?, … }]
// mem — { key, lastDist, beeped } (starp izsaukumiem). Atgriež { show, fade, item, more, over, sound }.
function navAlertsDecide(a, mem, cands, speedKmh) {
  const showM = navAlertsShowM(a, (speedKmh || 0) / 3.6);
  const list = cands.slice().sort((x, y) => x.dist - y.dist);
  let cur = mem.key ? list.find(c => c.key === mem.key) : null;
  if (mem.key && !cur) {
    // Pazuda no saraksta: ja biju pie paša objekta — garām (izgaist), citādi nogriezos prom (pazūd uzreiz)
    const passed = mem.lastDist != null && mem.lastDist <= a.passedM;
    Object.assign(mem, { key: null, lastDist: null, beeped: false });
    return { show: false, fade: passed };
  }
  if (cur && cur.dist < -a.afterM) { Object.assign(mem, { key: null, lastDist: null, beeped: false }); return { show: false, fade: true }; }
  let sound = null;
  if (!cur) {
    cur = list.find(c => c.dist >= 0 && c.dist <= showM) || null;
    if (!cur) return { show: false, fade: false };
    Object.assign(mem, { key: cur.key, beeped: false });
    sound = 'appear';
  }
  mem.lastDist = cur.dist;
  const more = list.filter(c => c !== cur && c.dist > cur.dist && c.dist - cur.dist <= a.groupM).length;
  const sp = cur.kind === 'section' && cur.inside ? cur.avgKmh : speedKmh;
  // B4: par aptuvenu ierobežojumu (limitApprox) nebrīdina — ne sarkans logs, ne skaņa
  const over = (cur.kind === 'camera' || cur.kind === 'section') && cur.limit != null && !cur.limitApprox && sp != null && sp > cur.limit + a.overKmh;
  if (over && !mem.beeped) { mem.beeped = true; sound = 'over'; }   // vienā reizē — viens signāls
  return { show: true, fade: false, item: cur, more, over, sound };
}

// Vidējā ātruma posms uz maršruta: a0…a1 (m no sākuma). mem — { t0, a0 } ieejot. Atgriež kandidātu vai null.
function navSectionState(sec, along, nowMs, mem) {
  if (along > sec.a1) { mem.t0 = null; return null; }
  if (along < sec.a0) { mem.t0 = null; return { key: sec.key, kind: 'section', dist: sec.a0 - along, limit: sec.limit, len: sec.a1 - sec.a0, inside: false }; }
  if (mem.t0 == null) { mem.t0 = nowMs; mem.a0 = along; }
  const dt = (nowMs - mem.t0) / 1000;
  const avgKmh = dt >= 5 ? ((along - mem.a0) / dt) * 3.6 : null;
  return { key: sec.key, kind: 'section', dist: 0, limit: sec.limit, inside: true, avgKmh, left: sec.a1 - along };
}

// ---------- Pārlūkā ----------
const navA = { mem: { key: null, lastDist: null, beeped: false }, sec: {}, fadeT: 0, audio: null };
const NAV_ALERTS_FALLBACK = { types: ['camera', 'rail', 'report'], showS: 20, minM: 250, maxM: 900, afterM: 30, passedM: 40, groupM: 300, overKmh: 3, fadeS: 0.6,
  sound: { on: true, appearHz: 880, overHz: 1320, ms: 180, gain: 0.18 }, section: { startM: 400, matchM: 40 } };
function navAlertsCfg() {
  const c = typeof navCues === 'function' ? navCues().alerts : null;
  return Object.assign({}, NAV_ALERTS_FALLBACK, c || {});
}
function navAlertsReset() {
  Object.assign(navA.mem, { key: null, lastDist: null, beeped: false });
  navA.sec = {};
  const card = typeof $ === 'function' && $('nextSign');
  if (card) { card.hidden = true; card.classList.remove('ns-gone', 'ns-over'); navAlertsPlace(); }
}
// Skaņa: iOS / Chrome atļauj tikai pēc pieskāriena — atbloķē, sākot navigāciju (app-gl.js startNav)
function navAlertsUnlock() {
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    if (!navA.audio) navA.audio = new AC();
    if (navA.audio.state === 'suspended') navA.audio.resume();
  } catch { navA.audio = null; }
}
function navAlertsBeep(kind, a) {
  const s = a.sound;
  if (!s || !s.on || !navA.audio) return;
  try {
    const ctx = navA.audio, t = ctx.currentTime, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'sine'; o.frequency.value = kind === 'over' ? s.overHz : s.appearHz;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(s.gain, t + 0.02);                 // maigs sākums un beigas (bez klikšķa)
    g.gain.exponentialRampToValueAtTime(0.0001, t + s.ms / 1000);
    o.connect(g).connect(ctx.destination);
    o.start(t); o.stop(t + s.ms / 1000 + 0.05);
  } catch { /* skaņa nav pieejama */ }
}
// Ierobežojums kameras vietā: kameras maxspeed (OSM) → pēdējā maršruta ātruma zīme pirms tās → OSM ceļa maxspeed → pašreizējais
// Ierobežojums pie kameras → { limit, approx } vai null. B4: aptuvens (valsts noklusējums, OSM maxspeed:type, zīme ar nedrošu
// vienību) tiek rādīts ar „≈” un par to NEbrīdina (navAlertsDecide) — trūkstoša 70 zīme datos nedrīkst radīt viltus trauksmi.
function navAlertLimitAt(s, alongAbs) {
  if (s.camLimit) return { limit: s.camLimit, approx: false };
  if (alongAbs != null && signs.route) {
    const last = signs.lastRouteSignBefore(alongAbs, 2000, x => x.cat === 'speed' && x.limit);
    if (last) return { limit: last.s.limit, approx: last.s.unitKnown === false };
  }
  const o = typeof nearestLimit === 'function' ? nearestLimit(s.lat, s.lng, state.heading, null) : null;
  if (o && o.limit) return { limit: o.limit, approx: !!o.implicit };
  return state.limitKmh ? { limit: state.limitKmh, approx: state.limitApprox !== false } : null;
}
const navAlertLimitFields = l => ({ limit: l ? l.limit : null, limitApprox: !!(l && l.approx) });
function navAlertTest(a) {
  return x => (a.types.includes('camera') && x.cat === 'camera' && alertLegal('camera-fixed', x.lat, x.lng)) || (a.types.includes('rail') && x.cat === 'rail');
}
// Kandidāti priekšā uz mana ceļa (m līdz objektam)
function navAlertCands(a) {
  const out = [], test = navAlertTest(a), sp = state.me && state.me.speedKmh != null ? state.me.speedKmh / 3.6 : 0;
  const reach = navAlertsShowM(a, sp) + a.groupM;
  const add = (s, dist, alongAbs) => out.push({ key: s.uid || (s.lat + ',' + s.lng), kind: s.cat, dist, s, barrier: s.barrier,
    ...navAlertLimitFields(s.cat === 'camera' ? navAlertLimitAt(s, alongAbs) : null) });
  const nav = state.nav.active && state.nav.along != null;
  if (nav) {
    if (state.nav.onRoute === false) return out;                     // nogriezies no maršruta — nekas
    if (navA.sectionsDirty || navA.routeRef !== state.nav.route) { navA.routeRef = state.nav.route; navSectionsForRoute(); }
    for (const it of signs.routeSignsAhead(state.nav.along - a.afterM - 5, reach + a.afterM, test)) add(it.s, it.along - state.nav.along, it.along);
    for (const sec of navA.sections || []) {                         // vidējā ātruma posmi
      const c = navSectionState(sec, state.nav.along, Date.now(), navA.sec[sec.key] || (navA.sec[sec.key] = {}));
      if (c && (c.inside || c.dist <= a.section.startM)) out.push(c);
    }
  } else if (!state.nav.route && state.me && state.heading != null && (state.me.speedKmh ?? 0) > 8 && state.gpsQuality !== 'poor') {
    for (const it of signs.signsAheadOnRoad(state.me.lat, state.me.lng, state.heading, state.me.accuracy || 10, reach, test)) add(it.s, it.along, null);
  }
  // Citu ziņotie / mani radari (mobilie un stacionārie) — tikai brīdinājumu slāņa dati, K5
  if (a.types.includes('camera') && typeof nextAlertAhead === 'function' && typeof alerts !== 'undefined' && alerts) {
    const radars = alerts.list().filter(it => RADAR_TYPES.includes(it.type) && alertLegal(it.type, it.lat, it.lng));
    const r = radars.length ? nextAlertAhead(radars) : null;
    if (r) out.push({ key: 'alert:' + r.it.id, kind: 'camera', dist: r.dist, s: r.it, alertType: r.it.type, ...navAlertLimitFields(navAlertLimitAt(r.it, nav ? state.nav.along + r.dist : null)) });
  }
  // 4. posms (īpašnieks 25.12.2026): arī lietotāju ziņojumi — policija, avārija, sastrēgums, bedre, šķērslis u. c. (manējie un citu).
  // Tie paši noteikumi kā līdz šim (nextAlertAhead: uz mana ceļa / maršruta, manā virzienā; citu — līdz 500 m, ±45°) un tie paši
  // joslas attālumi (navAlertsShowM). Ziņošanas plūsma („Ziņot”, „Vai vēl ir?”) nemainās.
  if (a.types.includes('report') && typeof nextAlertAhead === 'function' && typeof alerts !== 'undefined' && alerts) {
    const reps = alerts.list().filter(it => (it.source === 'user' || it.source === 'shared') && ALERT_TYPES[it.type] && ALERT_TYPES[it.type].report &&
      !RADAR_TYPES.includes(it.type) && alertLegal(it.type, it.lat, it.lng));
    const r = reps.length ? nextAlertAhead(reps) : null;
    if (r) out.push({ key: 'alert:' + r.it.id, kind: 'report', dist: r.dist, s: r.it, alertType: r.it.type, limit: null, limitApprox: false });
  }
  return out;
}
// Galvenā: atjauno logu (app-gl.js updateNextSign)
function navAlertsUpdate() {
  const a = navAlertsCfg(), card = $('nextSign');
  if (!card) return;
  const cands = state.signsOn ? navAlertCands(a) : [];
  const d = navAlertsDecide(a, navA.mem, cands, state.me ? state.me.speedKmh : null);
  if (!d.show) {
    if (card.hidden) return;
    if (d.fade) {
      if (!card.classList.contains('ns-gone')) {
        card.classList.add('ns-gone');
        clearTimeout(navA.fadeT);
        navA.fadeT = setTimeout(() => { if (card.classList.contains('ns-gone')) { card.hidden = true; card.classList.remove('ns-gone', 'ns-over'); navAlertsPlace(); } }, a.fadeS * 1000);
      }
    } else { card.hidden = true; card.classList.remove('ns-gone', 'ns-over'); navAlertsPlace(); }
    return;
  }
  clearTimeout(navA.fadeT);
  card.classList.remove('ns-gone');
  navAlertsRender(card, d);
  card.hidden = false;
  navAlertsPlace();   // katrā atjauninājumā (≈ 1 s): teksta augstums, atvērti paneļi, apakšējā josla — vienmēr izmērīts
  if (d.sound) navAlertsBeep(d.sound, a);
}
function navAlertsRender(card, d) {
  const it = d.item, su = czSpeedUnit(czCountryCurrent()), sv = v => Math.round(czKmhTo(v, su));
  const type = it.kind === 'rail' ? 'rail' : it.alertType || 'camera-fixed';
  const src = alertDataUrl(type);
  const img = $('nextSignImg');
  if (img.dataset.src !== src) { img.src = src; img.dataset.src = src; }
  let dist, title, sub = '';
  if (it.kind === 'section') {
    title = 'Vidējā ātruma kontrole';
    if (it.inside) {
      dist = it.avgKmh != null ? 'Vidējais ' + sv(it.avgKmh) + ' ' + su : 'Posms sākās';
      sub = 'Līdz beigām ' + navDist(it.left);
    } else { dist = 'Pēc ' + navDist(it.dist); sub = 'Posms ' + navDist(it.len); }
  } else {
    dist = it.dist < 30 ? 'Tagad' : 'Pēc ' + navDist(it.dist);
    title = it.kind === 'rail' ? 'Dzelzceļa pārbrauktuve' : ALERT_TYPES[type].label;
    if (it.kind === 'rail') sub = it.barrier === true ? 'Ar barjeru' : it.barrier === false ? 'Bez barjeras' : '';
  }
  // 4. posms: DOM tikai, ja teksts mainās (ekrāna lasītājs nesaņem to pašu katrā kadrā; mazāk darba)
  // (pārskats: salīdzina ar LV avotu, nevis ar tulkoto tekstu — citādi EN/RU rakstīja katru reizi)
  const put = (id, t) => { const el = $(id); if (el.dataset.raw !== t) { el.dataset.raw = t; el.textContent = t; } };
  put('nextSignDist', dist); put('nextSignTitle', title); put('nextSignSub', sub);
  const lim = $('nextSignLimit');
  lim.hidden = !(it.limit && it.kind !== 'rail');
  if (!lim.hidden && lim.textContent !== String(sv(it.limit))) lim.textContent = String(sv(it.limit));
  lim.classList.toggle('approx', !lim.hidden && !!it.limitApprox);   // B4: pelēks ar „≈”, kā spidometra ierobežojums
  const more = $('nextSignMore');
  more.hidden = !d.more;
  if (d.more) more.textContent = '+' + d.more;
  card.classList.toggle('ns-over', !!d.over);
}

// 4. posms: josla apakšā — virs tā, kas apakšā redzams (apakšējā josla ar „Beigt” / „Centrēt”, „Centrēt” tablete bez navigācijas).
// --ns-b — atkāpe no apakšas, --ns-h — joslas augstums (spidometrs un „Pārskats” paceļas virs tās; style-gl.css html.ns-on).
// Ainavā josla ir kartes laukuma augšā (CSS) — mainīgos nevajag.
// Neatkarīgais pārskats: virs arī maršruta kartītes, „Vai policija vēl bija tur?”, laikapstākļu, „braucot slēgts” un atvērta paneļa
// („Ziņot” u. c.) — citādi tie josla aizsedza. Panelis, kas aizņem gandrīz visu ekrānu (augša < 35 %), netiek ņemts vērā.
// navA.place — skaitļi kamerai (nav-guide.js: bultiņa nekad zem joslas).
const NS_ANCHORS = '#bottombar, #recenterPill, #routeCard, .rep-prompt.show, #wxBar, .drive-lock, .sheet';
function navAlertsPlace() {
  const card = $('nextSign'), root = document.documentElement;
  if (!card) return;
  const on = !card.hidden && !(typeof czLandscape === 'function' && czLandscape());
  navA.place = { on: false, b: 0, h: 0 };
  // Gala pārskats: ns-on maina vienreiz (agrāk iesl. → izsl. tajā pašā izsaukumā — 2 stila pārrēķini un novērotāji ik sekundi)
  if (!on) { root.classList.toggle('ns-on', false); if (card.classList) card.classList.remove('ns-covered'); return; }
  let top = innerHeight, bySheet = false;
  for (const el of document.querySelectorAll(NS_ANCHORS)) {
    if (el.hidden || !el.getClientRects().length) continue;   // fixed — offsetParent ir null
    const r = el.getBoundingClientRect();
    if (r.height && r.top >= innerHeight * 0.35 && r.top < innerHeight && r.top <= top) { top = r.top; bySheet = !!(el.classList && el.classList.contains('sheet')); }
  }
  // 26.12.2026: augsts atvērts panelis („Ziņot” ar garāku sarakstu / lielāku fontu) pacēla joslu līdz sānu pogām un bultiņai.
  // Ja virs paneļa joslai nav vietas zem sānu pogām, josla paslēpjas, kamēr panelis atvērts (paneli aizverot — atkal redzama).
  const fab = bySheet && document.querySelector('.fab-stack'), fr = fab && fab.getClientRects().length ? fab.getBoundingClientRect() : null;
  const covered = !!(fr && top - 12 - card.offsetHeight < fr.bottom + 8);
  if (card.classList) card.classList.toggle('ns-covered', covered);
  root.classList.toggle('ns-on', !covered);
  if (covered) return;
  const b = top < innerHeight ? Math.round(innerHeight - top + 12) : null, set = (k, v) => { if (typeof root.style.getPropertyValue !== 'function' || root.style.getPropertyValue(k) !== v) { if (v) root.style.setProperty(k, v); else root.style.removeProperty(k); } };
  set('--ns-b', b != null ? b + 'px' : '');
  set('--ns-h', card.offsetHeight + 'px');
  navA.place = { on: true, b: b != null ? b : 28, h: card.offsetHeight };
}
if (typeof window !== 'undefined') window.addEventListener('resize', () => { if (typeof $ === 'function') navAlertsPlace(); });

// ---------- Vidējā ātruma posmi (OSM relation type=enforcement, enforcement=average_speed) ----------
// Relācija → { key, from: [lat, lng], to: [lat, lng], limit } (app-osm-gl.js); maršrutam — a0 / a1 pēc projekcijas.
const navSectionsAll = new Map();
function navSectionFromRelation(el) {
  if (!el || !el.tags || el.tags.enforcement !== 'average_speed' || !Array.isArray(el.members)) return null;
  const pt = role => {
    const m = el.members.find(x => x.role === role);
    if (!m) return null;
    if (m.lat != null) return [m.lat, m.lon];
    if (m.geometry && m.geometry.length) { const g = m.geometry[role === 'to' ? m.geometry.length - 1 : 0]; return [g.lat, g.lon]; }
    return null;
  };
  const from = pt('from'), to = pt('to');
  const lim = typeof parseMaxspeed === 'function' ? parseMaxspeed(el.tags.maxspeed) : parseInt(el.tags.maxspeed, 10) || null;
  if (!from || !to) return null;
  return { key: 'sec:' + el.id, from, to, limit: lim };
}
function navSectionAdd(sec) { if (sec && !navSectionsAll.has(sec.key)) { navSectionsAll.set(sec.key, sec); navA.sectionsDirty = true; } }
// Maršrutam (signs.setRoute pēc): posmi, kuru sākums un beigas ir uz maršruta un pareizā secībā
function navSectionsForRoute() {
  const a = navAlertsCfg(), out = [];
  if (!state.nav.route) { navA.sections = []; return; }
  for (const sec of navSectionsAll.values()) {
    const r0 = signs._matchRoute(sec.from[0], sec.from[1]), r1 = signs._matchRoute(sec.to[0], sec.to[1]);
    if (r0 && r1 && r0.d <= a.section.matchM && r1.d <= a.section.matchM && r1.along > r0.along + 100) out.push({ key: sec.key, a0: r0.along, a1: r1.along, limit: sec.limit });
  }
  navA.sections = out;
  navA.sectionsDirty = false;
}

if (typeof module !== 'undefined') module.exports = { navAlertsShowM, navAlertsDecide, navSectionState, navSectionFromRelation, navAlertLimitAt, navAlertLimitFields };
