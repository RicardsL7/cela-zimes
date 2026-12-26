// Navigācija: maršruts (OSRM), pagriezienu norādes latviski un progress pa maršrutu.

// Serveru adreses — services.js (CZ_SERVICES.route): galvenais un rezerves (B04)

function navDist(m) {
  if (typeof czDistUnit === 'function' && czDistUnit() === 'mph') return czDist(m, 'mph');   // A2: ASV, Lielbritānija — ft / mi
  // Gala pārskats: krieviski — „м / км” (spidometrs jau „км/ч”), citās valodās „m / km”
  const ru = typeof document !== 'undefined' && document.documentElement && document.documentElement.lang === 'ru', KM = ru ? ' км' : ' km', M = ru ? ' м' : ' m';
  if (m >= 975) return (m / 1000).toLocaleString((typeof czLocale === 'function' ? czLocale() : 'lv-LV'), { maximumFractionDigits: m >= 10000 ? 0 : 1 }) + KM;
  if (m >= 200) return Math.round(m / 50) * 50 + M;   // tuvu pagriezienam — 10 m soļi (data/nav-cues.json display.fineBelowM)
  return Math.max(10, Math.round(m / 10) * 10) + M;
}
function navTime(sec) {
  const min = Math.round(sec / 60);
  if (min < 60) return min + ' min';
  return `${Math.floor(min / 60)} h ${min % 60} min`;   // Z2: viens teksts tulkojumam („{*} h {*} min” → „{*} ч {*} мин”)
}

// Pieprasa maršrutu un sagatavo to sekošanai.
// B04: ja galvenais serveris neatbild, saka „par daudz” (429/5xx) vai ir pauzē pēc kļūmes — jautā rezerves serverim
// (tas pats OSRM API). Atbilde 4xx (piem. „nav maršruta”) — tā pati jebkurā serverī, tāpēc nākamo nejautā.
// 08.12.2026 (preview tests telefonā: „Meklē maršrutu…” palika): ja galvenais OSRM_HEDGE_MS neatbild, rezerves serverim
// jautā PARALĒLI (ņem pirmo atbildi), vienam serverim ne ilgāk par OSRM_TRY_MS → kopā ≤ ~14 s, nevis 24 s katram pieprasījumam.
// Kļūme vai lēna atbilde (> OSRM_SLOW_MS) — tehniskais ieraksts kļūdu žurnālā (serveris, statuss, ms, tīkls; bez koordinātām).
// V1 (audits 09.12): kopā ≤ 10 s, ja abi serveri „karājas” (galvenais ≤ 7 s, rezerve no 3. s līdz 10. s)
const OSRM_TRY_MS = 7000, OSRM_HEDGE_MS = 3000, OSRM_SLOW_MS = 8000;
let osrmDiagAt = 0;
function osrmDiag(kind, tries, ms) {
  if (typeof czReportError !== 'function' || Date.now() - osrmDiagAt < 5 * 60000) return;   // ne biežāk kā reizi 5 min
  osrmDiagAt = Date.now();
  const c = typeof navigator !== 'undefined' && navigator.connection;
  const net = (typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'online') + (c && c.effectiveType ? ' ' + c.effectiveType : '');
  czReportError({ message: kind + ' ' + ms + 'ms; ' + tries.map(t => t.host + '=' + t.r + '/' + t.ms + 'ms').join(', ') + '; ' + net }, 'route-diag');
}
function osrmFetch(pts, extra = '') {
  const path = `${pts.map(p => p.lng + ',' + p.lat).join(';')}?overview=false&geometries=geojson&steps=true${extra}`;
  const bases = czServiceOrder(CZ_SERVICES.route), t0 = Date.now(), tries = [];
  return new Promise((resolve, reject) => {
    let started = 0, running = 0, done = false, lastErr = null, hedge = 0;
    const ctrls = [];
    const finish = (ok, v) => {
      if (done) return;
      done = true; clearTimeout(hedge);
      for (const c of ctrls) if (c) c.abort();                     // otrs vairs nav vajadzīgs
      const ms = Date.now() - t0;
      if (!ok && !(v && v.final)) osrmDiag('fail', tries, ms); else if (ok && ms > OSRM_SLOW_MS) osrmDiag('slow', tries, ms);
      (ok ? resolve : reject)(v);
    };
    const start = () => {
      if (done || started >= bases.length) return;
      const base = bases[started++], host = typeof czServiceHost === 'function' ? czServiceHost(base) : base, ts = Date.now();
      const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      ctrls.push(ctrl);
      const timer = ctrl && setTimeout(() => ctrl.abort(), OSRM_TRY_MS);
      running++;
      fetch(base + path, ctrl ? { signal: ctrl.signal } : {}).then(async res => {
        if (!res.ok) {
          const err = Object.assign(new Error('HTTP ' + res.status), { status: res.status });
          if (res.status >= 400 && res.status < 500 && res.status !== 429) { tries.push({ host, r: res.status, ms: Date.now() - ts }); finish(false, Object.assign(err, { final: true })); return; }
          throw err;
        }
        const j = await res.json();
        tries.push({ host, r: 200, ms: Date.now() - ts });
        finish(true, j);
      }).catch(err => {
        if (done) return;
        tries.push({ host, r: err && err.name === 'AbortError' ? 'timeout' : err && err.status ? err.status : 'net', ms: Date.now() - ts });
        lastErr = err;
        running--;
        if (started < bases.length) start();                         // kļūda — uzreiz nākamais (ja vēl nav sākts)
        else if (!running) finish(false, lastErr || new Error('Maršruta serveris nav pieejams'));
      }).finally(() => { if (timer) clearTimeout(timer); });
    };
    if (!bases.length) { reject(new Error('Maršruta serveris nav pieejams')); return; }
    start();
    hedge = setTimeout(start, OSRM_HEDGE_MS);                        // galvenais lēns — paralēli rezerves serveris
  });
}

// OSRM maršruts → { coords, cum, steps, distance, duration }.
// Ja maršrutam ir starppunkts (alternatīvai), tā "ieradies/sāc" soļus izmet — vadītājam tie nav vajadzīgi.
function parseOsrmRoute(r) {
  const all = r.legs.flatMap(l => l.steps);
  const coords = [];
  for (const st of all) {
    const c = st.geometry.coordinates;
    st._start = Math.max(0, coords.length - 1);
    for (let i = coords.length ? 1 : 0; i < c.length; i++) coords.push(c[i]);
  }
  const last = all.length - 1;
  const steps = all.filter((st, i) => {
    const t = st.maneuver && st.maneuver.type;
    return !((t === 'arrive' && i < last) || (t === 'depart' && i > 0));
  });
  const cum = [0];
  for (let i = 1; i < coords.length; i++) {
    cum.push(cum[i - 1] + metersBetween(coords[i - 1][1], coords[i - 1][0], coords[i][1], coords[i][0]));
  }
  return { coords, cum, steps, distance: r.distance, duration: r.duration, lastIdx: 0 };
}

// opts.bearing — driving direction at the start (degrees). Used when re-routing while driving, so the new
// route continues forward instead of sending the driver back to the road they just left (U-turn).
async function requestRoute(from, to, opts = {}) {
  const b = opts.bearing;
  if (b != null && isFinite(b)) {
    try {
      const data = await osrmFetch([from, to], `&bearings=${Math.round(((b % 360) + 360) % 360)},60;`);
      if (data.routes && data.routes.length) return parseOsrmRoute(data.routes[0]);
    } catch { /* no road in that direction nearby — fall back to a route without the direction */ }
  }
  const data = await osrmFetch([from, to]);
  if (!data.routes || !data.routes.length) throw new Error('Maršruts nav atrasts');
  return parseOsrmRoute(data.routes[0]);
}

// v127: is this GPS fix off the route?
//   off        — metres from the route line;  accuracy — GPS accuracy (m)
//   headingDiff — angle between my driving direction and the route there (deg, null if unknown)
// Off when clearly farther than the GPS error (≥ 45 m), or when driving in another direction on a road
// right next to the route (parallel street, turned off at a junction, driving the wrong way).
function isOffRoute(off, accuracy, headingDiff, speedKmh) {
  const acc = accuracy == null || !isFinite(accuracy) ? 10 : accuracy;
  if (acc > 100) return false;                                  // too vague to judge
  if (off > Math.max(45, acc * 1.5)) return true;
  return off > 25 && (speedKmh || 0) >= 10 && headingDiff != null && headingDiff > 70;
}
// Direction of the route at a located point (from locateOnRoute), degrees.
function routeBearingAt(route, loc) {
  const c = route.coords, i = Math.min(Math.max(0, loc.idx || 0), c.length - 2);
  if (i < 0 || !c[i + 1]) return null;
  const lat1 = c[i][1] * Math.PI / 180, lat2 = c[i + 1][1] * Math.PI / 180, dl = (c[i + 1][0] - c[i][0]) * Math.PI / 180;
  const y = Math.sin(dl) * Math.cos(lat2), x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dl);
  return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
}

// ---------- Alternatīvie maršruti ----------
// Maršruta "pēdas" — ~50 m režģa šūnas, pa kurām tas iet.
function routeCells(route) {
  const set = new Set(), first = new Map(), { coords, cum } = route;
  let samples = 0, again = 0;
  for (let i = 1; i < coords.length; i++) {
    const n = Math.max(1, Math.ceil((cum[i] - cum[i - 1]) / 25));
    for (let k = 0; k <= n; k++) {
      const lng = coords[i - 1][0] + (coords[i][0] - coords[i - 1][0]) * k / n;
      const lat = coords[i - 1][1] + (coords[i][1] - coords[i - 1][1]) * k / n;
      const c = Math.round(lat / 0.00045) + ':' + Math.round(lng / 0.0008), at = cum[i - 1] + (cum[i] - cum[i - 1]) * k / n;
      samples++;
      if (!first.has(c)) first.set(c, at); else if (at - first.get(c) > 250) again++;   // atgriežas tur, kur jau bijis
      set.add(c);
    }
  }
  set.backtrack = samples ? again / samples : 0;
  return set;
}
// Cik liela daļa no maršruta a iet pa to pašu ceļu, kur b (0…1).
function routeOverlap(a, b) {
  const ca = a._cells || (a._cells = routeCells(a)), cb = b._cells || (b._cells = routeCells(b));
  let same = 0;
  for (const c of ca) if (cb.has(c) || cb.has(nearCell(c, 1, 0)) || cb.has(nearCell(c, -1, 0)) || cb.has(nearCell(c, 0, 1)) || cb.has(nearCell(c, 0, -1))) same++;
  return ca.size ? same / ca.size : 1;
}
function nearCell(c, dy, dx) { const [y, x] = c.split(':').map(Number); return (y + dy) + ':' + (x + dx); }

// Apgriešanās skaits ne pašā sākumā/galā.
function routeUturns(r) {
  const total = r.cum[r.cum.length - 1];
  return r.steps.filter(st => st.maneuver && st.maneuver.modifier === 'uturn' && st.maneuver.type !== 'depart'
    && r.cum[st._start] > 400 && r.cum[st._start] < total - 400).length;
}
// Atlasa līdz max maršrutiem: tikai tādus, kas tiešām atšķiras un nav daudz garāki par ātrāko.
function pickAlternatives(routes, max = 3) {
  const list = routes.filter(r => r && r.coords && r.coords.length > 1).sort((a, b) => a.duration - b.duration);
  if (!list.length) return [];
  const best = list[0], out = [best];
  for (const r of list.slice(1)) {
    if (out.length >= max) break;
    if (r.duration > best.duration * 1.45 + 120 || r.distance > best.distance * 1.6 + 1000) continue;
    if (routeUturns(r) > routeUturns(best)) continue;        // lieka apgriešanās (apkārtceļš turp un atpakaļ)
    if (out.some(o => routeOverlap(r, o) > 0.8)) continue;
    if (r._cells.backtrack > 0.05) continue;                 // brauc turp un atpakaļ pa to pašu ceļu
    out.push(r);
  }
  for (const r of out) delete r._cells;     // kešatmiņā nav vajadzīgs
  return out;
}

// Starppunkti apkārtceļiem: abās pusēs taisnei starp sākumu un galu.
function detourPoints(from, to) {
  const cos = Math.cos(from.lat * Math.PI / 180);
  const dx = (to.lng - from.lng) * cos, dy = to.lat - from.lat, d = Math.hypot(dx, dy);
  if (!d) return [];
  const off = Math.min(Math.max(d * 0.22, 0.006), 0.03);        // ~0,7–3,3 km sānis
  const out = [];
  for (const f of [0.5, 0.35]) for (const side of [1, -1]) {
    const mx = from.lng + (to.lng - from.lng) * f, my = from.lat + (to.lat - from.lat) * f;
    out.push({ lat: my + side * off * dx / d, lng: mx - side * off * dy / d / cos });
  }
  return out;
}

// ---------- Barjeras un privāti ceļi maršrutā (F4) ----------
// OSRM demo serveris vārtus / barjeras bez access atzīmes uzskata par izbraucamiem, un aizliegt tos tur nevar.
// Tāpēc maršrutu pārbauda pret OpenStreetMap datiem (Overpass) un brīdina / meklē apbraucamo ceļu ar starppunktiem.
// Ilgtermiņā labāk būtu savs maršrutētājs ar stingrāku profilu — tad šī pārbaude kļūtu par drošības tīklu.
const BARRIER_TYPES = new Set(['lift_gate', 'gate', 'swing_gate', 'sliding_gate', 'entrance', 'bollard']);
const BARRIER_OPEN = /^(yes|permissive|destination)$/;
const BARRIER_CLOSED = /^(private|no)$/;
const BARRIER_NODE_M = 4;      // barjeras punkts uz maršruta līnijas (OSRM līnija iet tieši caur ceļa punktiem;
                               // stabiņi gar ietvi parasti ir 5–8 m sānis — tos neskaita)
const BARRIER_WAY_M = 3;       // privāts ceļš: maršruts iet pa to (≤ 3 m no tā līnijas)…
const BARRIER_WAY_MIN_M = 25;  // …vismaz 25 m (šķērsojot citu ceļu, pārklājas tikai ~10 m)
const BARRIER_END_SKIP_M = 30; // pēdējie 30 m pirms galamērķa — paša galamērķa iebrauktuve, neskaita
const BARRIER_NO_CAR = /^(footway|path|cycleway|steps|pedestrian|bridleway|corridor|elevator|platform)$/;

// Vai šim elementam (pēc tagiem) automašīnai iebraukt nevar? Svarīgākā ir konkrētākā atzīme: motorcar → motor_vehicle → access.
function barrierAccess(tags) {
  for (const k of ['motorcar', 'motor_vehicle', 'access']) {
    const v = tags && tags[k];
    if (v == null || v === '') continue;
    if (BARRIER_OPEN.test(v)) return 'open';
    if (BARRIER_CLOSED.test(v)) return 'closed';
  }
  return null;
}
function barrierNodeBlocks(tags) {
  if (!tags || !BARRIER_TYPES.has(tags.barrier)) return false;
  const acc = barrierAccess(tags);
  if (acc === 'open') return false;
  // "entrance" — tikai, ja atzīmes norāda vārtus (vai ka iebraukt nedrīkst)
  if (tags.barrier === 'entrance') return acc === 'closed' || /gate/.test(tags.entrance || '') || tags.gate != null;
  return true;
}
function barrierWayBlocks(tags) {
  return !!tags && !!tags.highway && !BARRIER_NO_CAR.test(tags.highway) && barrierAccess(tags) === 'closed';
}

// Attālums (m) no punkta līdz nogrieznim a–b (lng/lat masīvi) un t (0…1) — vietējā plaknē.
function segDist(lat, lng, a, b) {
  const k = 111320, cos = Math.cos(lat * Math.PI / 180);
  const ax = (a[0] - lng) * k * cos, ay = (a[1] - lat) * k, bx = (b[0] - lng) * k * cos, by = (b[1] - lat) * k;
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2)) : 0;
  return { off: Math.hypot(ax + t * dx, ay + t * dy), t };
}
// Tuvākā vieta uz maršruta visā tā garumā: { off, along }.
function nearestOnRoute(route, lat, lng) {
  const { coords, cum } = route;
  let best = { off: Infinity, along: 0 };
  for (let i = 0; i < coords.length - 1; i++) {
    const s = segDist(lat, lng, coords[i], coords[i + 1]);
    if (s.off < best.off) best = { off: s.off, along: cum[i] + s.t * (cum[i + 1] - cum[i]) };
  }
  return best;
}

// Barjeras un privātie ceļi, pa kuriem maršruts iet. elements — Overpass "out body geom" elementi.
// Atgriež [{ kind: 'barrier'|'private', id, type, lat, lng, along, off }] pēc attāluma no sākuma.
function routeBarriers(route, elements) {
  if (!route || !route.coords || route.coords.length < 2 || !Array.isArray(elements)) return [];
  const { coords, cum } = route, total = cum[cum.length - 1];
  const end = coords[coords.length - 1];
  let s = 90, w = 180, n = -90, e = -180;
  for (const c of coords) { s = Math.min(s, c[1]); n = Math.max(n, c[1]); w = Math.min(w, c[0]); e = Math.max(e, c[0]); }
  const pad = 0.0004, inBox = (la, lo) => la >= s - pad && la <= n + pad && lo >= w - pad * 2 && lo <= e + pad * 2;
  const out = [];
  for (const el of elements) {
    if (!el || !el.tags) continue;
    if (el.type === 'node') {
      if (el.lat == null || !inBox(el.lat, el.lon) || !barrierNodeBlocks(el.tags)) continue;
      const p = nearestOnRoute(route, el.lat, el.lon);
      if (p.off > BARRIER_NODE_M || p.along > total - BARRIER_END_SKIP_M) continue;
      out.push({ kind: 'barrier', id: el.id, type: el.tags.barrier, lat: el.lat, lng: el.lon, along: p.along, off: p.off });
    } else if (el.type === 'way') {
      const g = (el.geometry || []).filter(Boolean).map(x => [x.lon, x.lat]);
      if (g.length < 2 || !barrierWayBlocks(el.tags) || !g.some(x => inBox(x[1], x[0]))) continue;
      // Piebrauktuve pašā galamērķī (service=driveway) — tas ir galamērķis, nevis šķērslis
      if (el.tags.service === 'driveway' && g.some(x => metersBetween(x[1], x[0], end[1], end[0]) < 60)) continue;
      let on = 0, first = null, at = null;
      for (let i = 0; i < coords.length - 1; i++) {
        const len = cum[i + 1] - cum[i];
        if (!len) continue;
        const steps = Math.max(1, Math.ceil(len / 5));
        for (let j = 0; j < steps; j++) {
          const t = (j + 0.5) / steps, along = cum[i] + len * t;
          if (along > total - BARRIER_END_SKIP_M) break;
          const lng = coords[i][0] + (coords[i + 1][0] - coords[i][0]) * t, lat = coords[i][1] + (coords[i + 1][1] - coords[i][1]) * t;
          let off = Infinity;
          for (let q = 0; q < g.length - 1 && off > BARRIER_WAY_M; q++) off = Math.min(off, segDist(lat, lng, g[q], g[q + 1]).off);
          if (off <= BARRIER_WAY_M) { on += len / steps; if (first == null) { first = along; at = { lat, lng }; } }
        }
      }
      if (on >= BARRIER_WAY_MIN_M) out.push({ kind: 'private', id: el.id, type: el.tags.highway, lat: at.lat, lng: at.lng, along: first, off: 0 });
    }
  }
  // Vairāki stabiņi / vārti vienā vietā — viens ieraksts
  out.sort((a, b) => a.along - b.along);
  return out.filter((b, i) => !out.slice(0, i).some(o => o.kind === b.kind && Math.abs(o.along - b.along) < 25));
}

// Maršruta līnija Overpass "around" filtram (lat,lng,…): vienkāršota (Douglas–Peucker, 2 m pielaide — līkumi
// paliek precīzi, taisnos posmos punktu maz), lai garam maršrutam vaicājums nav milzīgs. Vaicā tikai gar pašu līniju.
function routeAroundLine(route, tolM = 2, maxPts = 600) {
  const c = route.coords;
  if (c.length < 3) return c.map(p => p[1].toFixed(5) + ',' + p[0].toFixed(5)).join(',');
  const keep = new Uint8Array(c.length);
  keep[0] = keep[c.length - 1] = 1;
  const stack = [[0, c.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    let far = -1, fd = tolM;
    for (let i = a + 1; i < b; i++) { const d = segDist(c[i][1], c[i][0], c[a], c[b]).off; if (d > fd) { fd = d; far = i; } }
    if (far > 0) { keep[far] = 1; stack.push([a, far], [far, b]); }
  }
  let pts = c.filter((_, i) => keep[i]);
  if (pts.length > maxPts) return routeAroundLine(route, tolM * 2, maxPts);
  return pts.map(p => p[1].toFixed(5) + ',' + p[0].toFixed(5)).join(',');
}
// Kuras maršruta daļas pārbaudīt: īsu (≤ 12 km) — visu; garu — pirmos un pēdējos 3 km (barjeras / slēgtas teritorijas
// gandrīz vienmēr ir pie sākuma vai galamērķa; starppilsētu posmos maršrutētājs ņem lielos ceļus, un viss maršruts
// vienā Overpass vaicājumā pārslogotam serverim nepaspēj).
const BARRIER_FULL_M = 12000, BARRIER_END_M = 3000;
function routeCheckParts(route) {
  const { coords, cum } = route, total = cum[cum.length - 1];
  if (total <= BARRIER_FULL_M) return [{ coords }];
  const part = (a, b) => {
    const pa = routePointAt(route, a), pb = routePointAt(route, b), out = [[pa.lng, pa.lat]];
    for (let i = pa.idx + 1; i <= pb.idx; i++) out.push(coords[i]);
    out.push([pb.lng, pb.lat]);
    return { coords: out };
  };
  return [part(0, BARRIER_END_M), part(total - BARRIER_END_M, total)];
}
// Viens vaicājums visiem maršrutiem: ceļi gar līniju (kopa .w) → no tiem privātie; barjeru punkti gar līniju.
function barrierQuery(routes) {
  const lines = [...new Set(routes.flatMap(r => routeCheckParts(r).map(p => routeAroundLine(p))))];
  const ways = lines.map(l => `way(around:${BARRIER_WAY_M + 2},${l})["highway"];`).join('');
  const nodes = lines.map(l => `node(around:${BARRIER_NODE_M + 2},${l})["barrier"~"^(lift_gate|gate|swing_gate|sliding_gate|entrance|bollard)$"];`).join('');
  return `[out:json][timeout:25];(${ways})->.w;(${nodes}way.w["access"~"^(private|no)$"];way.w["motor_vehicle"~"^(private|no)$"];way.w["motorcar"~"^(private|no)$"];);out body geom;`;
}

// Starppunkti barjeras apbraukšanai: ~200 un ~300 m sāniski no barjeras abās pusēs (perpendikulāri maršrutam).
function barrierDetourPoints(route, bar) {
  const a = routePointAt(route, Math.max(0, bar.along - 15)), b = routePointAt(route, bar.along + 15);
  const cos = Math.cos(bar.lat * Math.PI / 180);
  const dx = (b.lng - a.lng) * cos, dy = b.lat - a.lat, d = Math.hypot(dx, dy) || 1;
  const out = [];
  for (const m of [200, 300]) for (const side of [1, -1]) {
    const off = m / 111320;
    out.push({ lat: bar.lat + side * off * dx / d, lng: bar.lng - side * off * dy / d / cos });
  }
  return out;
}
// Barjera pie paša galamērķa (galamērķis slēgtā teritorijā) — pēdējie 400 m.
const BARRIER_DEST_M = 400;
function barrierAtDestination(route, bar) { return route.cum[route.cum.length - 1] - bar.along <= BARRIER_DEST_M; }
// Maršruts līdz vietai `along` (m no sākuma): tas pats ceļš, nogriezts — saglabājas arī apbraukšana; jauns soļa „ieradies” beigās.
function routeTruncate(route, along) {
  const total = route.cum[route.cum.length - 1] || 1, a = Math.max(0, Math.min(total, along));
  const p = routePointAt(route, a);
  const coords = route.coords.slice(0, p.idx + 1).concat([[p.lng, p.lat]]);
  const cum = route.cum.slice(0, p.idx + 1).concat([a]);
  const last = coords.length - 1;
  const steps = route.steps.filter(st => st._start < last && !(st.maneuver && st.maneuver.type === 'arrive'))
    .concat([{ maneuver: { type: 'arrive', modifier: 'straight' }, name: '', _start: last, intersections: [] }]);
  return { coords, cum, steps, distance: route.distance * a / total, duration: route.duration * a / total, lastIdx: 0 };
}
// Punkts maršrutā tieši pirms barjeras (ieeja) — tur beidzas „maršruts līdz ieejai”.
function barrierEntryPoint(route, bar) { const p = routePointAt(route, Math.max(0, bar.along - 15)); return { lat: p.lat, lng: p.lng }; }

// Laiks ar sastrēgumiem.
const routeEta = r => r.duration + (r.jamSec || 0);

// Nosaukumi sarakstam: Ātrākais / Īsākais / Mazāk sastrēgumu / Alternatīva.
function labelRoutes(routes) {
  if (!routes.length) return [];
  const fast = routes.reduce((a, b) => routeEta(b) < routeEta(a) ? b : a);
  const lbl = new Map([[fast, 'Ātrākais']]);
  const short = routes.reduce((a, b) => b.distance < a.distance ? b : a);
  if (short !== fast && short.distance < fast.distance - 300) lbl.set(short, 'Īsākais');
  if ((fast.jamSec || 0) >= 60) {
    const calm = routes.filter(r => !lbl.has(r)).sort((a, b) => (a.jamSec || 0) - (b.jamSec || 0))[0];
    if (calm && (calm.jamSec || 0) < fast.jamSec - 60) lbl.set(calm, 'Mazāk sastrēgumu');
  }
  return routes.map(r => lbl.get(r) || 'Alternatīva');
}

// Vieta uzrakstam uz maršruta: tās daļas vidū, kur tas atšķiras no pārējiem.
function routeLabelPoint(route, others) {
  const cells = others.map(o => routeCells(o));
  const { coords, cum } = route, own = [];
  for (let i = 0; i < coords.length; i++) {
    const c = Math.round(coords[i][1] / 0.00045) + ':' + Math.round(coords[i][0] / 0.0008);
    if (!cells.some(set => set.has(c) || set.has(nearCell(c, 1, 0)) || set.has(nearCell(c, -1, 0)) || set.has(nearCell(c, 0, 1)) || set.has(nearCell(c, 0, -1)))) own.push(i);
  }
  if (own.length) return coords[own[Math.floor(own.length / 2)]];
  const half = cum[cum.length - 1] / 2;
  const p = routePointAt(route, half);
  return [p.lng, p.lat];
}

// 2–3 maršruti: OSRM alternatīvas; ja to nav, mēģina caur starppunktiem.
// opts.later — starppunktu alternatīvas nemeklē uzreiz: atgriež galveno(-os) uzreiz, papildu — routes.more (Promise)
// (08.12.2026: maršruta kartīte parādās, tiklīdz ir pirmā atbilde; alternatīvas pievienojas pēc tam).
async function requestRoutes(from, to, max = 3, opts = {}) {
  const data = await osrmFetch([from, to], '&alternatives=' + max);
  if (!data.routes || !data.routes.length) throw new Error('Maršruts nav atrasts');
  const first = pickAlternatives(data.routes.map(parseOsrmRoute), max);
  if (first.length >= 2 || metersBetween(from.lat, from.lng, to.lat, to.lng) <= 1500) return first;
  const viaSearch = async () => {
    let routes = first;
    const vias = detourPoints(from, to);
    const extra = [];
    for (let i = 0; i < vias.length && extra.length < 2; i += 2) {      // vispirms vidū, tad tuvāk sākumam
      const got = await Promise.all(vias.slice(i, i + 2).map(v =>
        osrmFetch([from, v, to], '&continue_straight=true').then(d => d.routes && d.routes[0] && parseOsrmRoute(d.routes[0])).catch(() => null)));
      extra.push(...got.filter(Boolean));
      routes = pickAlternatives(routes.concat(extra), max);
      if (routes.length >= 2) break;
    }
    return routes;
  };
  if (opts.later) { first.more = viaSearch().catch(() => null); return first; }
  return viaSearch();
}

function metersBetween(lat1, lng1, lat2, lng2) {
  const k = 111320, x = (lng2 - lng1) * k * Math.cos(((lat1 + lat2) / 2) * Math.PI / 180), y = (lat2 - lat1) * k;
  return Math.hypot(x, y);
}

// Kur uz maršruta es esmu? Atgriež { idx, t, off (m no maršruta), along (m no sākuma) }.
function locateOnRoute(route, lat, lng) {
  const { coords, cum } = route;
  const from = Math.max(0, route.lastIdx - 30), to = Math.min(coords.length - 1, route.lastIdx + 400);
  const k = 111320, cos = Math.cos(lat * Math.PI / 180);
  let best = { off: Infinity };
  const scan = (a, b) => {
    for (let i = a; i < b; i++) {
      const ax = (coords[i][0] - lng) * k * cos, ay = (coords[i][1] - lat) * k;
      const bx = (coords[i + 1][0] - lng) * k * cos, by = (coords[i + 1][1] - lat) * k;
      const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
      const t = l2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2)) : 0;
      const off = Math.hypot(ax + t * dx, ay + t * dy);
      if (off < best.off) best = { idx: i, t, off };
    }
  };
  scan(from, to);
  if (best.off > 80) scan(0, coords.length - 1); // pazaudēts: meklē visā maršrutā
  best.along = cum[best.idx] + best.t * (cum[best.idx + 1] - cum[best.idx]);
  route.lastIdx = best.idx;
  return best;
}

// Manevra veids — VIENS avots gan tekstam, gan bultai (02.12.2026: OSRM „continue” + „uturn” rādīja „Turpini taisni”
// ar U bultu). Atgriež: arrive | depart | roundabout | uturn | sharp-left | left | slight-left | straight | slight-right | right | sharp-right.
// OSRM modifikatoru pārbauda pret ģeometriju (bearing_before → bearing_after): ja tas saka „taisni”, bet ceļš griežas > 60°,
// vai saka otru pusi par > 45°, ticam ģeometrijai.
const NAV_ROUNDABOUT = ['roundabout', 'rotary', 'exit roundabout', 'exit rotary', 'roundabout turn'];
function navTurnAngle(m) {
  if (m.bearing_before == null || m.bearing_after == null) return null;
  return ((m.bearing_after - m.bearing_before + 540) % 360) - 180;          // −180…180, + = pa labi
}
function navKindFromAngle(a) {
  const x = Math.abs(a), side = a < 0 ? 'left' : 'right';
  if (x < 25) return 'straight';
  if (x < 60) return 'slight-' + side;
  if (x < 135) return side;
  if (x < 165) return 'sharp-' + side;
  return 'uturn';
}
function navManeuverKind(step) {
  const m = (step && step.maneuver) || {}, type = m.type || '', mod = m.modifier || '';
  if (type === 'arrive') return 'arrive';
  if (type === 'depart') return 'depart';
  if (NAV_ROUNDABOUT.includes(type)) return 'roundabout';
  let kind = mod === 'uturn' ? 'uturn' : /left|right/.test(mod) ? (mod.startsWith('slight') ? 'slight-' : mod.startsWith('sharp') ? 'sharp-' : '') + (/left/.test(mod) ? 'left' : 'right') : 'straight';
  const a = navTurnAngle(m);
  if (a != null && type !== 'fork' && type !== 'merge' && type !== 'on ramp' && type !== 'off ramp') {
    const g = navKindFromAngle(a);
    if (kind === 'straight' && Math.abs(a) > 60) kind = g;
    else if (kind !== 'straight' && kind !== 'uturn' && g !== 'straight' && g !== 'uturn' && g.endsWith('left') !== kind.endsWith('left') && Math.abs(a) > 45) kind = g;
  }
  return kind;
}

// Teksts manevram — pilni teikumi (ne salikti no gabaliem), lai tulkojums (i18n.js) tos atrod visās valodās.
function maneuverText(step) {
  const m = step.maneuver || {}, type = m.type || '', kind = navManeuverKind(step);
  const name = step.name || step.ref || '';
  const onto = name ? `: ${name}` : '';   // iela pēc kola — bez locījuma problēmām
  if (kind === 'arrive') return 'Galamērķis';
  if (kind === 'depart') return name ? `Sāc braucienu: ${name}` : 'Dodies ceļā';
  if (kind === 'roundabout') return m.exit ? `Aplī izbrauc ${m.exit}. izbrauktuvē${onto}` : `Brauc pa apli${onto}`;
  if (kind === 'uturn') return `Apgriezies${onto}`;
  if (kind === 'straight') return type === 'fork' ? `Turies taisni${onto}` : `Turpini taisni${onto}`;
  const left = kind.endsWith('left');
  switch (type) {
    case 'merge': return left ? `Iekļaujies satiksmē pa kreisi${onto}` : `Iekļaujies satiksmē pa labi${onto}`;
    case 'on ramp': return left ? `Brauc uzbrauktuvē pa kreisi${onto}` : `Brauc uzbrauktuvē pa labi${onto}`;
    case 'off ramp': return left ? `Nobrauc pa kreisi${onto}` : `Nobrauc pa labi${onto}`;
    case 'fork': return left ? `Turies pa kreisi${onto}` : `Turies pa labi${onto}`;
    case 'end of road': return left ? `Ceļa galā pagriezies pa kreisi${onto}` : `Ceļa galā pagriezies pa labi${onto}`;
  }
  if (kind.startsWith('slight')) return left ? `Nogriezies pa kreisi${onto}` : `Nogriezies pa labi${onto}`;
  if (kind.startsWith('sharp')) return left ? `Strauji pagriezies pa kreisi${onto}` : `Strauji pagriezies pa labi${onto}`;
  return left ? `Pagriezies pa kreisi${onto}` : `Pagriezies pa labi${onto}`;
}

// Bultas ikona manevram (SVG) — no tā paša navManeuverKind kā teksts.
const NAV_ROT = { straight: 0, 'slight-right': 35, right: 90, 'sharp-right': 135, 'slight-left': -35, left: -90, 'sharp-left': -135 };
function maneuverIcon(step) {
  const kind = navManeuverKind(step);
  if (kind === 'arrive') {
    return '<svg viewBox="0 0 48 48"><path d="M24 4c-7.7 0-14 6-14 13.6C10 28 24 44 24 44s14-16 14-26.4C38 10 31.7 4 24 4Z" fill="currentColor"/><circle cx="24" cy="17.5" r="5.5" fill="var(--nav-bg)"/></svg>';
  }
  if (kind === 'roundabout') {
    return '<svg viewBox="0 0 48 48"><circle cx="24" cy="26" r="9" fill="none" stroke="currentColor" stroke-width="5"/><path d="M24 17V4m-7 7 7-7 7 7" fill="none" stroke="currentColor" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/><path d="M24 35v10" stroke="currentColor" stroke-width="5" stroke-linecap="round"/></svg>';
  }
  if (kind === 'uturn') {
    return '<svg viewBox="0 0 48 48"><path d="M30 44V20a10 10 0 0 0-20 0v6" fill="none" stroke="currentColor" stroke-width="5" stroke-linecap="round"/><path d="m3 20 7 8 7-8" fill="none" stroke="currentColor" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  }
  const rot = NAV_ROT[kind] ?? 0;
  return `<svg viewBox="0 0 48 48" data-kind="${kind}"><g transform="rotate(${rot} 24 26)"><path d="M24 44V10" stroke="currentColor" stroke-width="5.5" stroke-linecap="round"/><path d="m13 20 11-12 11 12" fill="none" stroke="currentColor" stroke-width="5.5" stroke-linecap="round" stroke-linejoin="round"/></g></svg>`;
}

// Progress: nākamais manevrs, attālums līdz tam, atlikušais ceļš un laiks.
function routeProgress(route, lat, lng) {
  const loc = locateOnRoute(route, lat, lng);
  const total = route.cum[route.cum.length - 1];
  const remaining = Math.max(0, total - loc.along);
  let next = null;
  for (const st of route.steps) {
    if (route.cum[st._start] > loc.along + 5) { next = st; break; }
  }
  if (!next) next = route.steps[route.steps.length - 1];
  // v122: pašreizējais posms (iela, pa kuru brauc) — pēdējais, kas sākas pirms manas vietas
  let cur = route.steps[0] || null;
  for (const st of route.steps) { if (route.cum[st._start] <= loc.along + 5) cur = st; else break; }
  const toNext = Math.max(0, route.cum[next._start] - loc.along);
  const timeLeft = route.duration * (total ? remaining / total : 0);
  return { loc, next, cur, toNext, remaining, timeLeft, arrived: remaining < 25 };
}

// ---------- Nobrauktā / atlikušā maršruta daļa ----------
// Punkts uz maršruta pēc nobrauktā attāluma (metri no sākuma) — pa maršruta punktiem,
// nevis taisnā līnijā. Atgriež { lng, lat, idx, t, bearing }.
function routePointAt(route, along) {
  const { coords, cum } = route;
  const n = coords.length;
  if (n < 2) return { lng: coords[0][0], lat: coords[0][1], idx: 0, t: 0, bearing: 0 };
  const total = cum[n - 1];
  const a = Math.max(0, Math.min(total, along));
  let lo = 0, hi = n - 2;                       // meklē posmu: cum[i] <= a <= cum[i + 1]
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (cum[mid] <= a) lo = mid; else hi = mid - 1;
  }
  const i = lo, len = cum[i + 1] - cum[i];
  const t = len > 0 ? (a - cum[i]) / len : 0;
  const p = coords[i], q = coords[i + 1];
  const cos = Math.cos(p[1] * Math.PI / 180);
  const bearing = (Math.atan2((q[0] - p[0]) * cos, q[1] - p[1]) * 180 / Math.PI + 360) % 360;
  return { lng: p[0] + (q[0] - p[0]) * t, lat: p[1] + (q[1] - p[1]) * t, idx: i, t, bearing };
}

// v134: already driven part — from the start to "along" (drawn faded under the route, like Waze).
function routeDone(route, along) {
  if (along == null || along <= 0) return [];
  const p = routePointAt(route, along);
  const out = route.coords.slice(0, p.idx + 1);
  out.push([p.lng, p.lat]);
  return out.length >= 2 ? out : [];
}

// Vēl nenobrauktā maršruta daļa: no punkta "along" līdz galamērķim (ar visiem līkumiem).
function routeRemaining(route, along) {
  if (along == null || along <= 0) return route.coords;
  const p = routePointAt(route, along);
  const out = [[p.lng, p.lat]];
  for (let i = p.idx + 1; i < route.coords.length; i++) out.push(route.coords[i]);
  if (out.length === 1) out.push([p.lng, p.lat]);   // galamērķis sasniegts — tukša līnija
  return out;
}

// Balta pagrieziena bulta uz maršruta (kā Waze, 29.11.2026): tuvojoties pagriezienam (≤ TURN_ARROW_SHOW_M) uz maršruta
// līnijas zīmē īsu baltu posmu ap pagrieziena vietu — TURN_ARROW_BEFORE_M pirms un TURN_ARROW_AFTER_M pēc — ar bultas galu.
// Atgriež { line: [[lng,lat]…], tip: { lng, lat, bearing } } vai null (taisni, ierašanās, tālu, jau garām).
const TURN_ARROW_SHOW_M = 600, TURN_ARROW_BEFORE_M = 35, TURN_ARROW_AFTER_M = 30;
function turnArrowGeom(route, step, toNext, along) {
  if (!route || !step || !step.maneuver || toNext == null || toNext > TURN_ARROW_SHOW_M) return null;
  const kind = navManeuverKind(step);
  if (kind === 'arrive' || kind === 'depart' || kind === 'straight') return null;   // taisni — bultu nevajag
  const { coords, cum } = route, total = cum[cum.length - 1], at = cum[step._start];
  const a0 = Math.max(at - TURN_ARROW_BEFORE_M, along || 0, 0), a1 = Math.min(at + TURN_ARROW_AFTER_M, total);
  if (a1 - at < 4 || a1 - a0 < 8) return null;
  const p0 = routePointAt(route, a0), p1 = routePointAt(route, a1);
  const line = [[p0.lng, p0.lat]];
  for (let i = p0.idx + 1; i <= p1.idx; i++) line.push(coords[i]);
  line.push([p1.lng, p1.lat]);
  const tail = routePointAt(route, Math.max(a0, a1 - 3));   // bultas virziens — pēdējie metri
  return { line, tip: { lng: p1.lng, lat: p1.lat, bearing: tail.bearing }, step };   // step — manevra bultas daudzstūrim (nav-arrow.js)
}

// Progress bez lēkāšanas: GPS svārstības atpakaļ (līdz maxBack m) neņem vērā,
// lai nobrauktā līnija neparādītos atkal. Lielāks solis atpakaļ — īsts (piem. pēc pārrēķina).
function smoothProgress(prev, next, maxBack = 30) {
  if (prev == null || next == null) return next;
  if (next >= prev) return next;
  return prev - next <= maxBack ? prev : next;
}

if (typeof module !== 'undefined') module.exports = { navDist, navManeuverKind, maneuverText, maneuverIcon, navTurnAngle, turnArrowGeom, TURN_ARROW_SHOW_M, isOffRoute, routeBearingAt, requestRoute, routeBarriers, barrierNodeBlocks, barrierWayBlocks, barrierQuery, routeAroundLine, routeCheckParts,
  barrierDetourPoints, barrierAtDestination, barrierEntryPoint, routeTruncate, nearestOnRoute, routeEta, labelRoutes, routeLabelPoint, parseOsrmRoute, pickAlternatives, routeOverlap, detourPoints, routePointAt, routeRemaining, routeDone, smoothProgress, locateOnRoute, routeProgress };
