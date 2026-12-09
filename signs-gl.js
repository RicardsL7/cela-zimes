// Zīmju slānis MapLibre kartē. Zīmes glabājas telpiskā indeksā, bet kartei
// tiek dotas tikai tās, kas ir redzamajā apgabalā. Pārklāšanos nokārto pati
// karte (svarīgākās zīmes paliek, pārējās paslēpjas), un zīmes griežas un
// sasveras kopā ar karti.
//
// Katra zīme tiek piesaistīta konkrētam ceļa posmam (roads-gl.js → snapSign):
// zināms posms, braukšanas virziens, uz kuru tā attiecas, puse un piesaistes
// kvalitāte.
//
// Kuras zīmes attiecas uz MANI, nosaka viena funkcija — getApplicableSigns():
//   1. mans ceļa posms (RoadTracker — kartes piesaiste ar vēsturi),
//   2. braukšanas virziens,
//   3. trajektorija: maršruta posmi vai (bez maršruta) mans ceļš uz priekšu,
//   4. krustojumi un manevri uz tās,
//   5. zīmes, kuru CEĻA POSMS ir šajā trajektorijā (nevis "tuvumā"),
//   6. zīmes virziens; pagriezienu zīmēm — krustojums priekšā, joslu neskaidrība, manevrs,
//   7. statuss: 'confirmed' (attiecas), 'probable' (virziens tikai minēts pēc ceļa puses),
//      'unconfirmed' / 'lane-unknown' / 'contradicts-route' (NErāda kā saistošu).
// Attālums ir tikai papildu kritērijs, nevis pierādījums.

const SIGN_PRIORITY = { speed: 0, priority: 1, camera: 2, rail: 3, signals: 4, calming: 5, crossing: 6, other: 7 };
const SIGN_GRID = 0.01;      // telpiskā indeksa šūna grādos
const SIGN_IMG_PX = 64;      // zīmju attēlu izmērs (pikseļi), rāda kā 32 px
const ROUTE_CELL = 0.002;    // maršruta posmu indeksa šūna (~200 m)
const ROUTE_NEAR_M = 28;     // ātrā atlase: zīme ne tālāk par šo no maršruta ass
const ROUTE_ANGLE = 50;      // cik grādu zīmes virziens drīkst atšķirties no maršruta
const PATH_TOL_M = 1.5;      // kartes posms "iet pa" manu ceļu (dublikāti flīžu malās ir tajā pašā vietā)
const ROUTE_SEG_TOL_M = 4;   // maršruta (OSRM) līnija pret kartes ceļa asi — vienkāršošanas kļūda
const OWN_SIGN_TOL_M = 4;    // OSM zīme (mezgls uz ceļa) pret trajektoriju
const TURN_APPROACH_M = 80;  // pagrieziena zīme — ne tālāk par šo pirms krustojuma
const BOTH_WAYS_CATS = new Set(['signals', 'crossing', 'rail', 'calming']);   // OSM objekti, kas attiecas uz abiem virzieniem
const ENTRY_SIGN = /--no-entry--/;   // iebraukt aizliegts — attiecas uz iebrauktuvi krustojumā
const ENTRY_JUNCTION_M = 40;         // ... tāpēc krustojumam jābūt ne tālāk par šo
// Ceļi, kuros var būt vairākas joslas vienā virzienā. Joslu dati nav pieejami, tāpēc
// obligātā virziena zīmes tajos NEattiecina uz visām joslām.
const MULTI_LANE_CLASSES = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary']);

// Pagriezienu zīmes: { kind: 'only' | 'no', dirs: ['left'|'right'|'straight'|'uturn'] } vai null.
function turnRule(value) {
  const v = String(value || '');
  if (!/^regulatory--/.test(v)) return null;
  if (/no-left-turn/.test(v)) return { kind: 'no', dirs: ['left'] };
  if (/no-right-turn/.test(v)) return { kind: 'no', dirs: ['right'] };
  if (/no-u-turn/.test(v)) return { kind: 'no', dirs: ['uturn'] };
  if (/no-straight-through/.test(v)) return { kind: 'no', dirs: ['straight'] };
  if (/go-straight-or-turn-right/.test(v)) return { kind: 'only', dirs: ['straight', 'right'] };
  if (/go-straight-or-turn-left/.test(v)) return { kind: 'only', dirs: ['straight', 'left'] };
  if (/turn-left-or-(turn-)?right/.test(v)) return { kind: 'only', dirs: ['left', 'right'] };
  if (/--go-straight--/.test(v)) return { kind: 'only', dirs: ['straight'] };
  if (/--turn-right(-ahead)?--/.test(v)) return { kind: 'only', dirs: ['right'] };
  if (/--turn-left(-ahead)?--/.test(v)) return { kind: 'only', dirs: ['left'] };
  return null;
}
// OSRM manevra virziens: 'left' | 'right' | 'straight' | 'uturn'.
function maneuverDir(modifier) {
  const m = String(modifier || 'straight');
  if (/uturn/.test(m)) return 'uturn';
  if (/left/.test(m)) return 'left';
  if (/right/.test(m)) return 'right';
  return 'straight';
}
const SPEED_PASS_M = 60;         // F7: zīme tik tuvu priekšā — gaida, kad to pabrauks garām
const SPEED_PASSED_MAX_M = 80;   // ... un pēc tam tā vairs nav priekšā, bet ir ne tālāk par šo (citādi nogriezos pirms tās)
const SPEED_TURN_DEG = 40;       // cits ceļš un virziens mainījies vismaz par šo — nogriezies
// K1 (audits 09.12.2026): ātruma zīmes darbība līdz tuvākajam krustojumam aiz zīmes (valsts dati speed.signZone = 'junction')
const JUNCTION_LOG_N = 40;       // pēdējie garām pabrauktie krustojumi
const JUNCTION_LOG_MS = 15 * 60 * 1000;
const JUNCTION_AFTER_M = 3;      // krustojums aiz zīmes (ne tas, pie kura zīme stāv)
const JUNCTION_SIGN_WAIT_MS = 40000;   // zīmi pabrauc garām ≤ 80 m (SPEED_PASSED_MAX_M) — arī lēni
const REL_BY_STATUS = { confirmed: 'mine', probable: 'unknown', unconfirmed: 'other', 'lane-unknown': 'other', 'contradicts-route': 'other' };

function angleDiff(a, b) {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
}

class SignStore {
  constructor(map) {
    this.map = map;
    this.grid = new Map();
    this.count = 0;
    this.filter = () => true;
    this.heading = null;
    this.roads = null;       // roadIndex vai null
    this.enabled = true;
    this.decorate = null;    // s → { time, off, unk, info } (laika ierobežojumi)
    this.dotFor = null;      // s → marķiera kods (brīdinājumu režīmā; null — zīmju režīmā)
    this.onDots = null;      // (features) → punkti attālinātā kartē / pārejai (atsevišķā avotā)
    this.onPinsShown = null; // izsauc, kad marķieri parādās no jauna (pēc tuvināšanas)
    this.pinScale = 1; this.pinOpacity = 1;   // marķieru pārejas animācijai
    this.iconFor = null;     // s → attēla id (brīdinājumu režīmā — vienotas ikonas)
    this.titleFor = null;    // s → nosaukums
    this.iconUrl = new Map(); // attēla id -> adrese
    this.loading = new Set();
    this._timer = null;
    // Maršruts
    this.route = null;
    this.routeGrid = null;
    this.routeAlong = null;  // cik metru no maršruta jau nobraukts (navigācijā)
    this.routeList = [];     // [{ s, along, status, reason }] maršruta zīmes pēc kārtas
    this._routeDirty = false;
    this._routePath = null;
    // Brīvā braukšana: kur esmu (RoadTracker) un kuras zīmes uz mana ceļa priekšā
    this.tracker = null;
    this.pos = null;
    this._free = null;       // { list, status: Map s → it, opposite: Set }
    this._freeDirty = true;
    // F7: brīvajā braukšanā garām pabrauktā ātruma zīme (uz mana ceļa, manā virzienā) un apdzīvotas vietas zīme
    this.speedMem = null;    // { limit, approx, roadId, dir, s, zone, dir0, t0, hold }
    this.junctionLog = [];   // K1: garām pabrauktie krustojumi { P: [lng, lat], t }
    this._jPrev = null;
    this.signZoneAt = (lat, lng) => (typeof slSignZoneAt === 'function' ? slSignZoneAt(lat, lng) : null);
    this.settlement = null;  // { urban: true|false, s } — pēdējā garām pabrauktā apdzīvotas vietas sākuma / beigu zīme
    this._speedAhead = [];
    this._turnN = 0;
    this._gen = 0;           // datu / ceļu paaudze — isNoise() kešs
    this.anchors = new Map(); // kind → [{lat,lng}] OSM objekti pirms dublikātu atmešanas (piem. dzelzceļa pārbrauktuves)
    this.cameraMerge = false; // brīdinājumu režīmā: Mapillary „kamera” plāksnes → viens radars (camPlace)
    this.mergeNear = null;   // s → true: tuvas šī veida zīmes kartē apvieno vienā (brīdinājumu režīmā — gājēju pārejas)
  }

  // ---------- Dati ----------
  add(s) {
    const k = Math.floor(s.lat / SIGN_GRID) + ':' + Math.floor(s.lng / SIGN_GRID);
    if (!this.grid.has(k)) this.grid.set(k, []);
    this.grid.get(k).push(s);
    this.count++;
    if (!this.iconUrl.has(s.icon)) this.iconUrl.set(s.icon, s.src);
    if (this.route) this._routeDirty = true;
    this._genDirty = true;   // paaudzi maina vienreiz pēc partijas (isNoise), ne pie katras zīmes
  }

  // Īsta objekta vieta no OSM (saglabā arī tad, ja kartē to aizstāj tuva Mapillary zīme)
  addAnchor(kind, lat, lng) {
    const key = kind + ':' + Math.floor(lat / SIGN_GRID) + ':' + Math.floor(lng / SIGN_GRID);
    const l = this.anchors.get(key);
    if (l) { if (l.some(a => a.lat === lat && a.lng === lng)) return; l.push({ lat, lng }); } else this.anchors.set(key, [{ lat, lng }]);
    this._genDirty = true;
  }
  anchorNear(kind, lat, lng, maxM) { return !!this.anchorNearest(kind, lat, lng, maxM); }
  anchorNearest(kind, lat, lng, maxM) {
    const k = 111320, cos = Math.cos(lat * Math.PI / 180);
    const rl = Math.ceil(maxM / k / SIGN_GRID), rg = Math.ceil(maxM / (k * cos) / SIGN_GRID);
    const la = Math.floor(lat / SIGN_GRID), lo = Math.floor(lng / SIGN_GRID);
    let best = null, bd = maxM;
    for (let i = -rl; i <= rl; i++) for (let j = -rg; j <= rg; j++)
      for (const a of this.anchors.get(kind + ':' + (la + i) + ':' + (lo + j)) || []) {
        const d = Math.hypot((a.lat - lat) * k, (a.lng - lng) * k * cos);
        if (d <= bd) { bd = d; best = a; }
      }
    return best;
  }
  anchorsWithin(kind, lat, lng, maxM) {
    const k = 111320, cos = Math.cos(lat * Math.PI / 180), out = [];
    const la = Math.floor(lat / SIGN_GRID), lo = Math.floor(lng / SIGN_GRID);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++)
      for (const a of this.anchors.get(kind + ':' + (la + i) + ':' + (lo + j)) || [])
        if (Math.hypot((a.lat - lat) * k, (a.lng - lng) * k * cos) <= maxM) out.push(a);
    return out;
  }
  _genNow() { if (this._genDirty) { this._gen++; this._genDirty = false; } return this._gen; }

  // 29.11.2026 (īpašnieks: Vienības gatvē 5 „radari” 100 m garumā; Waze rāda vienu — pie luksofora krustojumā):
  // Mapillary „kamera” zīmes ir brīdinājuma plāksnes ap radaru (abos virzienos, viena zīme vairākās bildēs), to vieta
  // aprēķināta no foto. Ja tuvumā ir OSM radars — rāda tikai to; citādi visas plāksnes ≤ CAM_GROUP_M — VIENS radars:
  // pie tuvākā luksofora (krustojuma kamera), ja tāds ir ≤ CAM_SIGNAL_M, citādi plākšņu vidū. null — nerādīt.
  camPlace(s) {
    const gen = this._genNow();
    if (s._cp && s._cp[0] === gen) return s._cp[1];
    let res = null;
    if (!this.findNear(s.lat, s.lng, CAM_OSM_M, x => x.cat === 'camera' && !x.value)) {
      const k = 111320, cos = Math.cos(s.lat * Math.PI / 180), dl = CAM_GROUP_M / k, dg = dl / cos;
      const grp = [];
      this.eachInBox(s.lat - dl, s.lng - dg, s.lat + dl, s.lng + dg, x => {
        if (x.cat === 'camera' && x.value && Math.hypot((x.lat - s.lat) * k, (x.lng - s.lng) * k * cos) <= CAM_GROUP_M) grp.push(x);
      });
      const rep = grp.reduce((a, b) => (String(b.uid) < String(a.uid) ? b : a), s);
      if (rep === s) {
        const c = { lat: grp.reduce((t, x) => t + x.lat, 0) / grp.length, lng: grp.reduce((t, x) => t + x.lng, 0) / grp.length };
        // Krustojuma kamera: tā strādā VISOS virzienos — vieta ir krustojuma vidus (visu luksoforu ≤ 60 m no tuvākā vidus)
        const sig = this.anchorNearest('signals', c.lat, c.lng, CAM_SIGNAL_M);
        if (sig) {
          const all = this.anchorsWithin('signals', sig.lat, sig.lng, CAM_JUNCTION_M);
          res = { lat: all.reduce((t, a) => t + a.lat, 0) / all.length, lng: all.reduce((t, a) => t + a.lng, 0) / all.length };
        } else res = c;
      }
    }
    s._cp = [gen, res];
    return res;
  }

  // 29.11.2026 (īpašnieks: „vai tiešām tik daudz gājēju pāreju?”, „M uz mašīnas jumta nav skolas zīme”):
  // objekti, kas autovadītājam nav īsta zīme / brīdinājums. Kešots līdz nākamajiem datiem vai ceļiem.
  isNoise(s) {
    if (s.cat !== 'crossing' && !isWarningSignValue(s.value)) return false;
    this._genNow();
    if (s._nz && s._nz[0] === this._gen) return s._nz[1];
    const v = this._noise(s);
    s._nz = [this._gen, v];
    return v;
  }
  _noise(s) {
    if (s.cat === 'crossing') {
      // Pāreja ar luksoforu (pie krustojuma) — brīdina pats luksofors
      if (this.anchorNear('signals', s.lat, s.lng, CROSSING_SIGNAL_M) || this.findNear(s.lat, s.lng, CROSSING_SIGNAL_M, x => x.cat === 'signals' && !x.value)) return true;
      // OSM pārejas mezgls, kas nav uz brauktuves (ietve × veloceliņš, parks, krastmalas celiņi)
      if (!s.value && this.roads && this.roads.ready && this.roads.covers(s.lat, s.lng)) {
        const m = this.roads.snapSign(s.lat, s.lng, null, '');
        if (!m || m.dist > CROSSING_ROAD_M) return true;
      }
      return false;
    }
    // Mācību auto „M” trijstūris uz jumta / autoskolas izkārtne — Mapillary to sajauc ar brīdinājuma zīmēm
    // („Bērni”, „Dzelzceļa pārbrauktuve” u.c.). 1) Dzelzceļa zīme bez OSM pārbrauktuves tuvumā — nav īsta.
    if (s.cat === 'rail' && !this.anchorNear('rail', s.lat, s.lng, RAIL_SIGN_NEAR_M)) return true;
    // 2) Brīdinājuma trijstūris pašā brauktuvē — uz mašīnas, ne ceļa malā (īstās zīmes stāv malā)
    const m = this.match(s);
    return !!(m && m.edge && m.dist < m.edge * SCHOOL_ON_ROAD_K);
  }

  // Tuvas pārejas (abas ceļa puses, abas brauktuves, Mapillary zīmes + OSM mezgls) kartē — viena ikona.
  // Priekšroka: uz mana ceļa → OSM mezgls (precīzā vieta) → pārējās.
  _mergeClose(list) {
    const idx = [];
    for (let i = 0; i < list.length; i++) if (this.mergeNear(list[i].s)) idx.push(i);
    if (idx.length < 2) return;
    const rr = { mine: 0, unknown: 1, other: 2 };
    idx.sort((a, b) => (rr[list[a].rel] ?? 3) - (rr[list[b].rel] ?? 3) || (list[a].s.value ? 1 : 0) - (list[b].s.value ? 1 : 0) ||
      list[a].pos.lat - list[b].pos.lat || list[a].pos.lng - list[b].pos.lng);
    const k = 111320, cos = Math.cos(list[idx[0]].pos.lat * Math.PI / 180), cl = CROSSING_MERGE_M / k, cg = cl / cos;
    const kept = new Map(), drop = new Set();
    for (const i of idx) {
      const p = list[i].pos, y = Math.floor(p.lat / cl), x = Math.floor(p.lng / cg);
      let dup = false;
      for (let a = -1; a <= 1 && !dup; a++) for (let b = -1; b <= 1 && !dup; b++)
        for (const q of kept.get((y + a) + ':' + (x + b)) || [])
          if (Math.hypot((q.lat - p.lat) * k, (q.lng - p.lng) * k * cos) < CROSSING_MERGE_M) { dup = true; break; }
      if (dup) { drop.add(i); continue; }
      const key = y + ':' + x;
      if (!kept.has(key)) kept.set(key, []);
      kept.get(key).push(p);
    }
    if (!drop.size) return;
    let w = 0;
    for (let i = 0; i < list.length; i++) if (!drop.has(i)) list[w++] = list[i];
    list.length = w;
  }

  eachInBox(s, w, n, e, fn) {
    // A6: pāri antimeridiānam (w > e vai garums ārpus ±180 — MapLibre robežas) — divas daļas
    if ((w < -180 || e > 180 || w > e) && typeof czBboxSplit === 'function') {
      for (const [S, W, N, E] of czBboxSplit([s, w, n, e])) this.eachInBox(S, W, N, E, fn);
      return;
    }
    for (let la = Math.floor(s / SIGN_GRID); la <= Math.floor(n / SIGN_GRID); la++)
      for (let lo = Math.floor(w / SIGN_GRID); lo <= Math.floor(e / SIGN_GRID); lo++)
        for (const x of this.grid.get(la + ':' + lo) || [])
          if (x.lat >= s && x.lat <= n && x.lng >= w && x.lng <= e) fn(x);
  }

  findNear(lat, lng, maxM, test) {
    let best = null, bestD = maxM;
    const la = Math.floor(lat / SIGN_GRID), lo = Math.floor(lng / SIGN_GRID);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      for (const s of this.grid.get((la + i) + ':' + (lo + j)) || []) {
        if (test && !test(s)) continue;
        const d = Math.hypot((s.lat - lat) * 111320, (s.lng - lng) * 111320 * Math.cos(lat * Math.PI / 180));
        if (d < bestD) { bestD = d; best = s; }
      }
    }
    return best;
  }

  setFilter(fn) { this.filter = fn; this.refresh(); }
  setHeading(deg) { this.heading = deg; this._freeDirty = true; this.refresh(); }
  // Jauns GPS mērījums: kartes piesaiste ar vēsturi (vienreiz katram mērījumam).
  setPosition(lat, lng, heading, accuracy) {
    if (!this.tracker && this.roads && typeof RoadTracker !== 'undefined') this.tracker = new RoadTracker(this.roads);
    this.pos = this.tracker ? this.tracker.update(lat, lng, heading, accuracy) : null;
    this._freeDirty = true;
    this._trackJunctions();
    this._updateSpeedMemory();
    this.refresh();
    return this.pos;
  }

  // ---------- F7: ātruma zīmju atmiņa brīvajā braukšanā ----------
  // Zīme, kas bija uz mana ceļa priekšā (≤ SPEED_PASS_M) un tagad vairs nav priekšā (tātad garām pabraukta),
  // kļūst par spēkā esošo ierobežojumu līdz: citai ātruma zīmei, ierobežojuma beigām, apdzīvotas vietas
  // sākumam / beigām vai nogriešanās (cits ceļš un virziens mainījies ≥ 40°, divos mērījumos pēc kārtas).
  _updateSpeedMemory() {
    const pos = this.pos;
    if (this.route || !pos) return;                       // navigācijā — lastRouteSignBefore()
    if (this.speedMem && this.speedMem.zone === 'junction' && !this.speedMem.hold && this._junctionAfter(this.speedMem.s, this.speedMem.dir0, pos.P, this.speedMem.t0 - JUNCTION_SIGN_WAIT_MS)) {
      this.speedMem = null; this._turnN = 0;                   // K1: krustojums aiz zīmes — zīmes darbība beigusies (CSN 269)
    }
    const mem = this.speedMem;
    if (mem && pos.dir != null) {
      if (pos.roadId === mem.roadId) { mem.dir = pos.dir; this._turnN = 0; }
      else if (angleDiff(pos.dir, mem.dir) >= SPEED_TURN_DEG) {
        if (++this._turnN >= 2) { this.speedMem = null; this._turnN = 0; }   // nogriezies (ne GPS lēciens)
      } else { mem.roadId = pos.roadId; mem.dir = pos.dir; this._turnN = 0; }  // tas pats ceļš (cits kartes fragments)
    }
    const f = this.heading != null ? this._freeApplicable() : null;
    const near = [];
    if (f) for (const it of f.list) {
      if (it.status !== 'confirmed' && it.status !== 'probable') continue;
      const k = typeof speedSignKind === 'function' ? speedSignKind(it.s) : null;
      if (k && it.along - f.path.from <= SPEED_PASS_M) near.push(Object.assign({ s: it.s, along: it.along - f.path.from }, k));
    }
    const k = 111320, cos = Math.cos(pos.P[1] * Math.PI / 180);
    const passed = (this._speedAhead || []).filter(p => {
      if (near.some(n => n.s === p.s) || (f && f.opposite.has(p.s))) return false;
      const m = p.s._m, q = m && m.roadPoint ? m.roadPoint : [p.s.lng, p.s.lat];
      return Math.hypot((q[0] - pos.P[0]) * k * cos, (q[1] - pos.P[1]) * k) <= SPEED_PASSED_MAX_M;   // ne nogriezies pirms tās
    }).sort((a, b) => a.along - b.along);
    for (const p of passed) {
      if (p.kind === 'speed') {
        const zone = this.signZoneAt(p.s.lat, p.s.lng), t0 = Date.now();
        // K1: krustojums starp zīmi un šo brīdi (zīmi pamana ar nobīdi) — zīme jau vairs nav spēkā
        this.speedMem = zone === 'junction' && this._junctionAfter(p.s, pos.dir, pos.P, t0 - JUNCTION_SIGN_WAIT_MS) ? null
          : { limit: p.limit, approx: !!p.approx, roadId: pos.roadId, dir: pos.dir, s: p.s, zone, dir0: pos.dir, t0, hold: null };
      } else if (p.kind === 'urban' && this.speedMem && this.speedMem.zone === 'junction') {
        this.speedMem.hold = 'settlement';                // K1: zīme pirms apdzīvotas vietas — līdz tās beigām (CSN 269)
      } else this.speedMem = null;                        // beigas / apdzīvotas vietas zīme — iepriekšējais nav spēkā
      if (p.kind === 'urban' || p.kind === 'rural') this.settlement = { urban: p.kind === 'urban', s: p.s };
      this._turnN = 0;
    }
    this._speedAhead = near;
  }
  // K1: garām pabrauktie krustojumi (abos režīmos). Krustojums — ceļu indeksa walk(): vairāk par vienu turpinājumu,
  // bez iebrauktuvēm (service — pagalmi, stāvvietas, DUS) un lauku / meža ceļiem (nav ceļu indeksā) — kā CSN 269 izņēmumi.
  _trackJunctions() {
    const pos = this.pos;
    if (!pos || !pos.next || !this.roads || !this.roads.ready || !this.roads.walk) { this._jPrev = null; return; }
    const prev = this._jPrev, now = Date.now();
    if (prev && prev.J) {
      const k = 111320, cos = Math.cos(pos.P[1] * Math.PI / 180);
      const moved = Math.hypot((pos.P[0] - prev.P[0]) * k * cos, (pos.P[1] - prev.P[1]) * k);
      if (moved >= prev.Jd - 1) {                          // aizbraucu līdz nākamajam krustojumam vai garām tam
        const last = this.junctionLog[this.junctionLog.length - 1];
        if (!last || last.P[0] !== prev.J[0] || last.P[1] !== prev.J[1]) this.junctionLog.push({ P: prev.J, t: now });
        while (this.junctionLog.length > JUNCTION_LOG_N || (this.junctionLog.length && now - this.junctionLog[0].t > JUNCTION_LOG_MS)) this.junctionLog.shift();
      }
    }
    const ahead = this.roads.walk(pos.P, pos.next, 300, true);
    const Jd = ahead.junctions && ahead.junctions.length ? ahead.junctions[0] : null;
    this._jPrev = { P: pos.P, Jd, J: Jd != null && ahead.junctionPts ? ahead.junctionPts[0] : null };
  }
  // Vai kopš `since` garām pabraukts krustojums, kas ir AIZ zīmes s braukšanas virzienā dir (un ne priekšā man P)?
  _junctionAfter(s, dir, P, since) {
    if (!s || dir == null || !this.junctionLog.length) return false;
    const m = s._m, S = m && m.roadPoint ? m.roadPoint : [s.lng, s.lat];
    const k = 111320, cos = Math.cos(S[1] * Math.PI / 180), ux = Math.sin(dir * Math.PI / 180), uy = Math.cos(dir * Math.PI / 180);
    const along = q => (q[0] - S[0]) * k * cos * ux + (q[1] - S[1]) * k * uy;
    const me = along(P);
    return this.junctionLog.some(j => j.t >= since && along(j.P) > JUNCTION_AFTER_M && along(j.P) <= me + 5);
  }
  // Navigācijā: garām pabraukts krustojums maršrutā starp a0 un a1 (m no maršruta sākuma)?
  _routeJunctionBetween(a0, a1) {
    for (const j of this.junctionLog) {
      const r = this._matchRoute(j.P[1], j.P[0]);
      if (r && r.along > a0 + JUNCTION_AFTER_M && r.along <= a1 + 5) return true;
    }
    return false;
  }
  // Navigācijā spēkā esošā maršruta zīme → { s, limit, approx, along } vai null. Ņem vērā beigu un apdzīvotas vietas zīmes
  // un (valstīs ar speed.signZone = 'junction') krustojumu aiz zīmes; zīme pirms apdzīvotas vietas — līdz tās beigām.
  routeSpeedSign(at) {
    if (!this.route || at == null || typeof speedSignKind !== 'function') return null;
    const kind = x => speedSignKind(x);
    const last = this.lastRouteSignBefore(at + 10, 2000, x => !!kind(x));
    if (!last) return null;
    const k = kind(last.s);
    if (k.kind === 'speed') {
      if (this.signZoneAt(last.s.lat, last.s.lng) === 'junction' && this._routeJunctionBetween(last.along, at)) return null;
      return { s: last.s, limit: k.limit, approx: !!k.approx, along: last.along };
    }
    if (k.kind === 'urban') {
      const prev = this.lastRouteSignBefore(last.along - 0.01, 2000 - (at - last.along), x => !!kind(x));
      const pk = prev && kind(prev.s);
      if (pk && pk.kind === 'speed' && this.signZoneAt(prev.s.lat, prev.s.lng) === 'junction' && !this._routeJunctionBetween(prev.along, last.along))
        return { s: prev.s, limit: pk.limit, approx: !!pk.approx, along: prev.along, settlement: true };
    }
    return null;
  }
  // Garām pabrauktās zīmes ierobežojums (tikai brīvajā braukšanā) vai null.
  speedMemory() { return !this.route && this.speedMem ? this.speedMem : null; }
  setEnabled(v) { this.enabled = v; this.refresh(); }
  // Zīmes virziens mainījies (ielādēts no Mapillary) — piesaisti jārēķina no jauna.
  faceChanged(s) { s._m = undefined; }
  facesChanged() { if (this.route) this._routeDirty = true; this._freeDirty = true; this.refresh(); }
  setRoads(idx) {
    this.roads = idx; this._gen++;
    this.tracker = idx && typeof RoadTracker !== 'undefined' ? new RoadTracker(idx) : null;   // A2: bez ceļiem — bez piesaistes
    this.pos = null;
    for (const list of this.grid.values()) for (const s of list) s._m = undefined;
    this.refresh();
  }
  // Kartē ielādēti jauni ceļi: maršruta zīmes jāpārvērtē (provizoriskās var kļūt precīzas).
  roadsChanged() { this._gen++; if (this.route) this._routeDirty = true; this._freeDirty = true; this.refresh(); }

  // Zīmes piesaiste ceļam (kešota). undefined — ceļi šai vietai vēl nav zināmi;
  // null — tuvumā nav braucama ceļa (ūdenī, parkā u.c.).
  match(s) {
    if (this.cameraMerge && s.cat === 'camera' && s.value) {   // apvienots radars: vieta = krustojums, visos virzienos
      const p = this.camPlace(s);
      return p ? { lat: p.lat, lng: p.lng, own: true, allWays: true, quality: 'ok', travelDir: null, dirSource: null } : null;
    }
    if (!s.value) {   // OSM zīme: novietota uz ceļa jau datos
      return s._m || (s._m = { lat: s.lat, lng: s.lng, own: true, quality: 'ok',
        travelDir: s.face != null ? (s.face + 180) % 360 : null, dirSource: s.face != null ? 'face' : null });
    }
    if (s._m !== undefined) return s._m;
    if (!this.roads || !this.roads.ready || !this.roads.covers(s.lat, s.lng)) return undefined;
    return (s._m = this.roads.snapSign(s.lat, s.lng, s.face, s.value) || null);
  }

  // Zīmes braukšanas virziens un cik tas drošs.
  _dir(s) {
    if (this.cameraMerge && s.cat === 'camera' && s.value) return null;   // krustojuma radars — visos virzienos
    const m = s._m;
    if (m && m.travelDir != null) return { dir: m.travelDir, sure: m.dirSource === 'face' || m.dirSource === 'oneway' };
    if (s.face != null) return { dir: (s.face + 180) % 360, sure: true };
    return null;
  }

  // Kā zīmi rādīt brīvā braukšanā: 'mine' — attiecas uz mani (uz mana ceļa, manā virzienā);
  // 'unknown' — virziens nav apstiprināts vai nav zināms, kur esmu; 'other' — cits ceļš /
  // neskaidrs (blāva); 'opposite' — mana ceļa pretējais virziens (nerāda).
  // NEnosaka pēc kompasa vien: zīmes ceļa posmam jābūt uz mana ceļa priekšā.
  relation(s) {
    if (!this.pos || this.heading == null) return 'unknown';
    const f = this._freeApplicable();
    if (!f) return 'unknown';
    if (f.opposite.has(s)) return 'opposite';
    const it = f.status.get(s);
    return it ? REL_BY_STATUS[it.status] : 'other';
  }

  // ---------- Maršruts ----------
  setRoute(route) {
    this.route = route;
    this.speedMem = null; this._speedAhead = []; this._turnN = 0;
    this.routeAlong = null;
    this.routeGrid = null;
    this.routeList = [];
    this._routePath = null;
    this._routeSegs = null;
    if (route) {
      const g = new Map(), c = route.coords;
      for (let i = 0; i + 1 < c.length; i++) {
        const a = c[i], b = c[i + 1];
        const la0 = Math.floor(Math.min(a[1], b[1]) / ROUTE_CELL), la1 = Math.floor(Math.max(a[1], b[1]) / ROUTE_CELL);
        const lo0 = Math.floor(Math.min(a[0], b[0]) / ROUTE_CELL), lo1 = Math.floor(Math.max(a[0], b[0]) / ROUTE_CELL);
        for (let la = la0; la <= la1; la++) for (let lo = lo0; lo <= lo1; lo++) {
          const k = la + ':' + lo;
          if (!g.has(k)) g.set(k, []);
          g.get(k).push(i);
        }
      }
      this.routeGrid = g;
      this._routeDirty = true;
    }
    this.refresh();
  }
  setRouteProgress(along) { this.routeAlong = along; this.refresh(); }

  // Tuvākais maršruta posms zīmei: { along, bearing, side (+1 pa labi, -1 pa kreisi) } vai null.
  _matchRoute(lat, lng) {
    const c = this.route.coords, cum = this.route.cum;
    const k = 111320, cos = Math.cos(lat * Math.PI / 180);
    const la = Math.floor(lat / ROUTE_CELL), lo = Math.floor(lng / ROUTE_CELL);
    let best = null;
    const seen = new Set();
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      for (const idx of this.routeGrid.get((la + i) + ':' + (lo + j)) || []) {
        if (seen.has(idx)) continue;
        seen.add(idx);
        const ax = (c[idx][0] - lng) * k * cos, ay = (c[idx][1] - lat) * k;
        const bx = (c[idx + 1][0] - lng) * k * cos, by = (c[idx + 1][1] - lat) * k;
        const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
        if (!l2) continue;
        const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2));
        const px = ax + t * dx, py = ay + t * dy; // tuvākais maršruta punkts (zīme ir 0,0)
        const d = Math.hypot(px, py);
        if (d <= ROUTE_NEAR_M && (!best || d < best.d)) {
          // Zīmes puse: brauciena virziens × (zīme − punkts). < 0 → zīme pa labi.
          const cross = dx * (-py) - dy * (-px);
          best = {
            d,
            along: cum[idx] + t * (cum[idx + 1] - cum[idx]),
            bearing: (Math.atan2(dx, dy) * 180 / Math.PI + 360) % 360,
            side: cross < 0 ? 1 : -1,
          };
        }
      }
    }
    return best;
  }

  // ---------- Trajektorija un zīmju atlase ----------
  // Maršruta trajektorija: kartes posmi, kas iet pa maršrutu, un krustojumi ar manevriem.
  _routePathObj() {
    const roadsGen = this.roads ? this.roads.gen : -1;
    if (this._routePath && this._routePath.gen === roadsGen) return this._routePath;
    const c = this.route.coords;
    let S = 90, W = 180, N = -90, E = -180;
    for (const p of c) { if (p[1] < S) S = p[1]; if (p[1] > N) N = p[1]; if (p[0] < W) W = p[0]; if (p[0] > E) E = p[0]; }
    const project = (lng, lat) => this._matchRoute(lat, lng);
    // Kartē vienlaikus ir tikai redzamās apkārtnes ceļi — maršruta posmus uzkrāj (ID ir stabili).
    const segs = this._routeSegs || (this._routeSegs = new Map());
    if (this.roads && this.roads.ready) for (const [id, v] of this.roads.segmentsAlong([S, W, N, E], project, ROUTE_SEG_TOL_M)) segs.set(id, v);
    // Krustojumi no OSRM (intersections) un manevru virzieni tajos.
    const junctions = [];
    for (const st of this.route.steps || []) {
      (st.intersections || []).forEach((ix, i) => {
        if (!ix.location || (ix.bearings && ix.bearings.length < 3 && i > 0)) return;
        const r = this._matchRoute(ix.location[1], ix.location[0]);
        if (!r) return;
        const dir = i === 0 ? (st.maneuver && st.maneuver.type === 'depart' ? null : maneuverDir(st.maneuver && st.maneuver.modifier)) : 'straight';
        junctions.push({ along: r.along, dir });
      });
    }
    junctions.sort((x, y) => x.along - y.along);
    this._routePath = { gen: roadsGen, segs, project, bbox: [S, W, N, E], junctions, from: -Infinity, to: Infinity, route: true };
    return this._routePath;
  }

  // Brīvā braukšana: mans ceļš uz priekšu (līdz maxM, krustojumos taisni).
  _freePathObj(maxM = 400) {
    const pos = this.pos;
    if (!pos || !this.roads || !this.roads.ready) return null;
    const ahead = this.roads.walk(pos.P, pos.next, maxM, true);
    if (ahead.length < 2) return null;
    // Līnija sākas pašreizējā posma sākumā (lai šis posms arī ir trajektorijā), "from" — mana vieta.
    const k = 111320, cos = Math.cos(pos.P[1] * Math.PI / 180);
    const back = this._backPoint(pos);
    const line = back ? [back, ...ahead] : ahead;
    const off = back ? Math.hypot((pos.P[0] - back[0]) * k * cos, (pos.P[1] - back[1]) * k) : 0;
    let S = 90, W = 180, N = -90, E = -180;
    for (const p of line) { S = Math.min(S, p[1]); N = Math.max(N, p[1]); W = Math.min(W, p[0]); E = Math.max(E, p[0]); }
    const project = (lng, lat) => projectOnLine(line, lng, lat);
    const pad = 0.0002;
    const segs = this.roads.segmentsAlong([S - pad, W - pad, N + pad, E + pad], project, PATH_TOL_M);
    const junctions = ahead.junctions.map(a => ({ along: a + off, dir: null }));
    return { segs, project, bbox: [S, W, N, E], junctions, from: off + 2, to: off + maxM, route: false, uncertain: pos.uncertain, end: ahead.end };
  }
  // Pašreizējā posma gals AIZ manis (pretēji braukšanas virzienam).
  _backPoint(pos) {
    let best = null;
    this.roads.eachSegInBox(pos.P[1] - 0.0002, pos.P[0] - 0.0004, pos.P[1] + 0.0002, pos.P[0] + 0.0004, seg => {
      if (seg.id !== pos.segId) return;
      best = (seg.b[0] === pos.next[0] && seg.b[1] === pos.next[1]) ? seg.a : seg.b;
    });
    return best;
  }

  // Zīmes novērtējums trajektorijā: { along, status, reason } vai null (nav uz trajektorijas),
  // vai { opposite: true } (uz trajektorijas, bet pretējā virzienā).
  _judge(x, path) {
    const m = this.match(x);
    if (m === null) return null;
    let at, provisional = false;
    if (m === undefined) {
      // Ceļi šai vietai vēl nav ielādēti (tikai maršrutam): pagaidu, NEapstiprināts.
      if (!path.route) return null;
      const r = path.project(x.lng, x.lat);
      if (!r || r.d > 18) return null;
      const ok = x.face != null ? angleDiff((x.face + 180) % 360, r.bearing) <= ROUTE_ANGLE
        : r.side === (typeof czNearSide === 'function' ? czNearSide(x.lat, x.lng) : 1);   // K3: braucēja pusē (kreisās puses satiksmē — pa kreisi)
      return ok ? { along: r.along, status: 'probable', reason: 'roads-not-loaded', provisional: true } : null;
    }
    if (m.own) {
      at = path.project(m.lng != null ? m.lng : x.lng, m.lat != null ? m.lat : x.lat);
      if (!at || at.d > OWN_SIGN_TOL_M) return null;
    } else {
      if (m.quality === 'uncertain') return null;                   // nav zināms, kuram ceļam zīme pieder
      if (!path.segs.has(m.segId)) {
        // Maršrutam: šīs vietas ceļi kartē pašlaik nav ielādēti (zīme piesaistīta agrāk) —
        // pagaidu vērtējums pēc zīmes ceļa ass (stingri ≤ 4 m un tas pats virziens), NEapstiprināts.
        if (!path.route || this.roads.covers(m.roadPoint[1], m.roadPoint[0])) return null;   // cits ceļa posms
        const r = path.project(m.roadPoint[0], m.roadPoint[1]);
        if (!r || r.d > ROUTE_SEG_TOL_M) return null;
        const ax = angleDiff(m.roadBearing, r.bearing);
        if (Math.min(ax, 180 - ax) > 25 || angleDiff(m.travelDir, r.bearing) > ROUTE_ANGLE) return null;
        return { along: r.along, status: 'probable', reason: 'roads-not-loaded', provisional: true };
      }
      at = path.project(m.roadPoint[0], m.roadPoint[1]);
      if (!at) return null;
    }
    if (at.along < path.from || at.along > path.to) return null;
    const d = this._dir(x);
    if (d && angleDiff(d.dir, at.bearing) > ROUTE_ANGLE) return { opposite: true };
    const sure = !!(d && d.sure) || x.verifiedDir != null;
    const rule = turnRule(x.value);
    const res = { along: at.along, status: 'confirmed', reason: '', provisional };
    if (!rule && ENTRY_SIGN.test(x.value || '')) {
      // "Iebraukt aizliegts" stāv pie IEBRAUKTUVES (krustojumā). Ja uz mana ceļa priekšā tuvu nav
      // krustojuma, zīme attiecas uz citu iebrauktuvi (piebrauktuvi, sliedēm u.c.), nevis manu ceļu.
      const j = path.junctions.find(q => q.along >= at.along - 5);
      if (!sure) { res.status = 'unconfirmed'; res.reason = 'dir-unknown'; }
      else if (!j || j.along - at.along > ENTRY_JUNCTION_M) { res.status = 'unconfirmed'; res.reason = 'no-junction'; }
    } else if (!rule) {
      if (!d && m.own && (BOTH_WAYS_CATS.has(x.cat) || m.allWays)) { /* OSM mezgls uz paša ceļa: luksofors, pāreja u.c. — abos virzienos */ }
      else if (!d) { res.status = 'probable'; res.reason = 'dir-unknown'; }
      else if (!sure) { res.status = 'probable'; res.reason = 'dir-side'; }
    } else {
      // Pagriezienu zīmes: virzienam jābūt apstiprinātam un krustojumam priekšā.
      const j = path.junctions.find(q => q.along >= at.along - 5);
      if (!sure) { res.status = 'unconfirmed'; res.reason = 'dir-unknown'; }
      else if (!j || j.along - at.along > TURN_APPROACH_M) { res.status = 'unconfirmed'; res.reason = 'no-junction'; }
      else if (rule.kind === 'only') {
        res.junction = j.along; res.rule = rule;
        if (path.route && j.dir && !rule.dirs.includes(j.dir)) { res.status = 'contradicts-route'; res.reason = 'route-' + j.dir; }
        else if (!path.route && MULTI_LANE_CLASSES.has(m.cls || (this.roads && this._segCls(m.segId)))) { res.status = 'lane-unknown'; res.reason = 'multi-lane'; }
        else if (path.route && MULTI_LANE_CLASSES.has(m.cls || this._segCls(m.segId))) { res.reason = 'lane-maybe'; }
      }
    }
    // Bez maršruta: aiz nākamā krustojuma nav zināms, vai brauksi taisni — tikai "iespējams".
    if (!path.route && res.status === 'confirmed' && path.junctions.some(q => q.along > path.from && q.along < at.along - 5)) {
      res.status = 'probable'; res.reason = 'after-junction';
    }
    if (path.uncertain && res.status === 'confirmed') { res.status = 'probable'; res.reason = 'gps-uncertain'; }
    if (x.source === 'osm-turn') res.mapRule = true;               // kartes ierobežojums, ne pārbaudīta fiziska zīme
    return res;
  }
  _segCls(segId) {
    const p = this._routePath && this._routePath.segs.get(segId) || this._free && this._free.path && this._free.path.segs.get(segId);
    return p && p.seg ? p.seg.cls : null;
  }

  // Galvenā atlase: zīmes, kas attiecas uz trajektoriju. Atgriež
  // { list: [{ s, along, status, reason }], status: Map s → ieraksts, opposite: Set }.
  _evaluate(path) {
    const [S, W, N, E] = path.bbox, pad = 0.0005;
    const list = [], opposite = new Set();
    this.eachInBox(S - pad, W - pad, N + pad, E + pad, x => {
      const r = this._judge(x, path);
      if (!r) return;
      if (r.opposite) { opposite.add(x); return; }
      list.push(Object.assign({ s: x }, r));
    });
    // Apvienotā radara plāksnes var būt līdz CAM_GROUP_M no krustojuma, pa kuru brauc — tās meklē plašāk
    if (this.cameraMerge) {
      const cp = CAM_GROUP_M / 111320 + pad;
      this.eachInBox(S - cp, W - cp * 2, N + cp, E + cp * 2, x => {
        if (x.cat !== 'camera' || !x.value) return;
        if (x.lat >= S - pad && x.lat <= N + pad && x.lng >= W - pad && x.lng <= E + pad) return;   // jau novērtēts
        const r = this._judge(x, path);
        if (r && !r.opposite) list.push(Object.assign({ s: x }, r));
      });
    }
    // Vienā krustojuma pieejā dažādas obligātā virziena zīmes (piem. "tikai pa labi" un
    // "tikai taisni") — tās ir joslām, kuras nezinām. Nevienu nepiemēro visām joslām.
    const byJ = new Map();
    for (const it of list) if (it.rule && it.rule.kind === 'only' && it.junction != null) {
      const k = Math.round(it.junction);
      if (!byJ.has(k)) byJ.set(k, []);
      byJ.get(k).push(it);
    }
    for (const group of byJ.values()) {
      const sets = new Set(group.map(it => it.rule.dirs.join(',')));
      if (sets.size > 1) for (const it of group) if (it.status === 'confirmed' || it.status === 'contradicts-route') { it.status = 'lane-unknown'; it.reason = 'lane-conflict'; }
    }
    list.sort((a, b) => a.along - b.along);
    const status = new Map();
    for (const it of list) { status.set(it.s, it); it.s._app = it; }
    return { list, status, opposite };
  }

  _freeApplicable() {
    if (!this._freeDirty && this._free) return this._free;
    this._freeDirty = false;
    const path = this._freePathObj(400);
    this._free = path ? Object.assign(this._evaluate(path), { path }) : null;
    return this._free;
  }

  // Centralizēta atlase (skat. faila sākumu). Ar maršrutu — maršruta zīmes no "along";
  // bez maršruta — zīmes uz mana ceļa priekšā. statuses — kurus statusus atgriezt.
  getApplicableSigns({ along = null, maxM = 400, test = null, statuses = ['confirmed', 'probable'] } = {}) {
    let list;
    if (this.route) {
      if (this._routeDirty) this._rebuildRouteList();
      const from = along == null ? -Infinity : along;
      const to = along == null ? Infinity : along + maxM;
      list = this.routeList.filter(it => it.along >= from && it.along <= to)
        .map(it => Object.assign({}, it, { dist: along == null ? it.along : it.along - along }));
    } else {
      const f = this._freeApplicable();
      if (!f) return [];
      list = f.list.filter(it => it.along - f.path.from <= maxM).map(it => Object.assign({}, it, { dist: it.along - f.path.from + 2 }));
    }
    list = list.filter(it => statuses.includes(it.status) && this.filter(it.s) && (!test || test(it.s)));
    return dedupeAlong(list, 25);
  }

  _rebuildRouteList() {
    this._routeDirty = false;
    const r = this._evaluate(this._routePathObj());
    this.routeList = dedupeAlong(r.list, 25);
  }

  // Brīvā braukšana: zīmes uz MANA ceļa priekšā (tikai apstiprinātas vai ar minētu virzienu,
  // pagriezienu zīmes — tikai apstiprinātas). lat/lng/heading tiek ņemti no setPosition().
  signsAheadOnRoad(lat, lng, heading, accuracy, maxM = 400, test) {
    if (heading == null || !this.pos) return [];
    return this.getApplicableSigns({ maxM, test }).map(it => Object.assign(it, { along: it.dist }));
  }

  // Maršruta zīmes priekšā: no "from" līdz "from + ahead" metriem.
  routeSignsAhead(from, ahead, test) {
    if (!this.route) return [];
    if (this._routeDirty) this._rebuildRouteList();
    const out = [];
    for (const it of this.routeList) {
      if (it.along < from) continue;
      if (it.along > from + ahead) break;
      if (!this.filter(it.s)) continue;
      if (it.s._m === null) continue; // nav uz ceļa
      if (it.status !== 'confirmed' && it.status !== 'probable') continue;   // neapstiprinātas nav saistošas
      if (!test || test(it.s)) out.push(it);
    }
    return out;
  }

  // Pēdējā garām pabrauktā zīme (ne tālāk par "within" m atpakaļ), kas atbilst testam.
  lastRouteSignBefore(at, within, test) {
    if (!this.route) return null;
    if (this._routeDirty) this._rebuildRouteList();
    let found = null;
    for (const it of this.routeList) {
      if (it.along > at) break;
      if (it.status !== 'confirmed' && it.status !== 'probable') continue;
      if (it.along >= at - within && test(it.s)) found = it;
    }
    return found;
  }

  // ---------- Karte ----------
  // Pievieno avotu un slāņus (jāizsauc pēc katras stila ielādes).
  install(beforeId) {
    const map = this.map;
    if (map.getSource('signs')) return;
    map.addSource('signs', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    const relCase = (mine, other, unknown) => ['match', ['get', 'rel'], 'mine', mine, 'other', other, unknown];
    map.addLayer({
      id: 'signs', type: 'symbol', source: 'signs',
      minzoom: SIGNS_MIN_ZOOM,
      // ātruma kameras brīdinājumu režīmā rāda radaru slānis (app-gl), nevis šis
      filter: ['!', ['in', ['get', 'icon'], ['literal', ['alert:camera-fixed', 'alert:camera-mobile']]]],          // attālinātā kartē tūkstošiem zīmju tikai bremzē — tās nerāda
      layout: {
        'icon-image': ['get', 'icon'],
        'icon-size': signsIconSize(this.pinScale),
        // Marķiera burbuļa aste (apakšā pa kreisi) rāda precīzo vietu; luksofors un pārējās zīmes — centrā.
        // v144: traffic light and railway crossing (St Andrew's cross) have no pin — centred on the spot
        // 29.11.2026: + gājēju pāreja (dzeltens rombs) — saraksts no alerts.js (ALERT_STANDALONE_ICONS)
        'icon-anchor': ['case', ['in', ['get', 'icon'], ['literal', SIGN_STANDALONE_ICONS()]], 'center', ['has', 'pin'], 'bottom', 'center'],   // v121: spraudas smaile
        'icon-offset': ['case', ['in', ['get', 'icon'], ['literal', SIGN_STANDALONE_ICONS()]], ['literal', [0, 0]], ['has', 'pin'], ['literal', [0, 0.5]], ['literal', [0, 0]]],
        'symbol-sort-key': ['get', 'prio'],
        'icon-padding': 1,
        'icon-pitch-alignment': 'viewport',
        'icon-rotation-alignment': 'viewport',
        // Laiks zem zīmes, piem. "P–Pk 7–19" (paslēpjas, ja nav vietas).
        'text-field': ['coalesce', ['get', 'time'], ''],
        'text-font': ['Noto Sans Bold'],
        'text-size': ['interpolate', ['linear'], ['zoom'], 13, 10, 17, 12.5],
        'text-anchor': 'top',
        'text-offset': [0, 1.2],
        'text-optional': true,
        'text-padding': 1,
      },
      paint: {
        // Ja aizliegums tagad nav spēkā — zīme blāva.
        // Marķieru (pin) caurspīdību vada pārejas animācija (punkts ↔ ikona); pārējās zīmes kā līdz šim.
        'icon-opacity': signsIconOpacity(this.pinOpacity),
        'text-opacity': ['case', ['has', 'pin'], this.pinOpacity, 1],
        'text-color': ['case', ['any', ['boolean', ['get', 'off'], false], ['boolean', ['get', 'unk'], false]], '#5f6b7a', '#c62828'],
        'text-halo-color': '#ffffff',
        'text-halo-width': 2.2,
      },
    }, beforeId);
    this.refresh(true);
  }

  // Atzīmju "izlēciena" animācija: maina ikonu izmēru (k = 0…1,1…1).
  // Marķieru pārejas animācija: izmērs (k) un caurspīdība (op) tikai brīdinājumu marķieriem.
  setPinAnim(k, op) {
    const L = this.map.getLayer('signs');
    if (L && k !== this.pinScale) this.map.setLayoutProperty('signs', 'icon-size', signsIconSize(k));
    if (L && op !== this.pinOpacity) {
      this.map.setPaintProperty('signs', 'icon-opacity', signsIconOpacity(op));
      this.map.setPaintProperty('signs', 'text-opacity', ['case', ['has', 'pin'], op, 1]);
    }
    this.pinScale = k; this.pinOpacity = op;
  }

  _dots(feats) {
    if (!this.onDots) return;
    if (!feats.length && this._dotsEmpty) return;
    this._dotsEmpty = !feats.length;
    this.onDots(feats);
  }

  // Karte prasa attēlu, kura vēl nav: ielādē to un uzzīmē 64×64.
  // A07: atgriež solījumu (Promise), kas izpildās, kad attēls pievienots (vai neizdevās) — MapLibre 6
  // setMissingStyleImageResolver to sagaida; vecākā versijā (styleimagemissing notikums) atgriezto vērtību neizmanto.
  loadImage(id) {
    if (this.map.hasImage(id)) return Promise.resolve();
    if (!this._pend) this._pend = new Map();
    if (this._pend.has(id)) return this._pend.get(id);
    this.loading.add(id);
    let finish;
    const p = new Promise(res => { finish = res; });
    this._pend.set(id, p);
    const end = () => { this.loading.delete(id); this._pend.delete(id); finish(); };
    const url = this.iconUrl.get(id) || svgDataUrl({ kind: 'other' });
    // Brīdinājumu ikonas — 4× izšķirtspējā (asas arī telefonu ekrānos ar augstu blīvumu).
    const hi = /^alert:/.test(id), PX = hi ? Math.round(SIGN_IMG_PX * 2.25) : SIGN_IMG_PX;   // v121: laukums 72 (bija 64) — galva tikpat liela
    const done = (img) => {
      if (this.map.hasImage(id)) return end();
      const c = document.createElement('canvas'); c.width = c.height = PX;
      const g = c.getContext('2d');
      const w = img.naturalWidth || PX, h = img.naturalHeight || PX;
      const k = Math.min(PX / w, PX / h);
      try {
        g.drawImage(img, (PX - w * k) / 2, (PX - h * k) / 2, w * k, h * k);
        this.map.addImage(id, g.getImageData(0, 0, PX, PX), { pixelRatio: hi ? 4 : 2 });
      } catch { return fallback(); }
      end();
      this.refresh();
    };
    const fallback = () => {
      if (url === svgDataUrl({ kind: 'other' })) return end();
      const f = new Image();
      f.onload = () => done(f);
      f.onerror = end;
      f.src = svgDataUrl({ kind: 'other' });
    };
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => done(img);
    img.onerror = fallback;
    img.src = url;
    return p;
  }

  // Atjauno kartē redzamās zīmes (ne biežāk kā ~8 reizes sekundē).
  refresh(now) {
    if (now) { clearTimeout(this._timer); this._timer = null; return this._update(); }
    if (this._timer) return;
    this._timer = setTimeout(() => { this._timer = null; this._update(); }, 120);
  }

  // Zīmes vieta kartē: piesieta ceļam; null — paslēpt (ūdenī / ceļi vēl nav zināmi).
  // onRoute: zīme jau ir uz maršruta (tātad uz ceļa) — ja ceļi vēl nav zināmi, rāda uzreiz.
  _place(s, onRoute) {
    if (this.cameraMerge && s.cat === 'camera' && s.value) return this.camPlace(s);
    if (!this.roads) return s;
    const m = this.match(s);
    if (m === undefined) return onRoute ? s : null;
    return m;
  }

  _update() {
    const map = this.map, src = map.getSource && map.getSource('signs');
    if (!src) return;
    if (!this.enabled) { src.setData({ type: 'FeatureCollection', features: [] }); this._dots([]); this._pinsShown = false; return; }
    // Attālinātā kartē zīmes nerāda un nerēķina (tas bija galvenais bremzētājs, attālinot karti).
    if (map.getZoom() < SIGNS_MIN_ZOOM) {
      // Brīdinājumu režīmā — tikai krāsaini punkti (bez piesaistes ceļam: ātri, arī ja to ir tūkstošiem).
      if (this.dotFor && map.getZoom() >= SIGN_DOTS_MIN_ZOOM) {
        const b = map.getBounds(), feats = [];
        this.eachInBox(b.getSouth(), b.getWest(), b.getNorth(), b.getEast(), s => {
          if (feats.length >= 4000 || !this.filter(s)) return;
          const code = this.dotFor(s);
          if (code == null) return;
          const p = this.cameraMerge && s.cat === 'camera' && s.value ? this.camPlace(s) : s;   // plāksnes → viens radars
          if (p) feats.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [p.lng, p.lat] }, properties: { code } });
        });
        if (!this._emptyShown) { src.setData({ type: 'FeatureCollection', features: [] }); this._emptyShown = true; }
        this._dots(feats); this._pinsShown = false;
        return;
      }
      if (!this._emptyShown) { src.setData({ type: 'FeatureCollection', features: [] }); this._emptyShown = true; }
      this._dots([]); this._pinsShown = false;
      return;
    }
    this._emptyShown = false;
    const b = map.getBounds();
    const padLat = (b.getNorth() - b.getSouth()) * 0.25, padLng = (b.getEast() - b.getWest()) * 0.25;
    const S = b.getSouth() - padLat, W = b.getWest() - padLng, N = b.getNorth() + padLat, E = b.getEast() + padLng;
    const c = map.getCenter();
    const list = [];

    if (this.route) {
      // Tikai maršruta zīmes manā virzienā; braucot — bez garām pabrauktajām.
      if (this._routeDirty) this._rebuildRouteList();
      const from = this.routeAlong == null ? -Infinity : this.routeAlong - 15;
      for (const it of this.routeList) {
        if (it.along < from) continue;
        const s = it.s;
        if (s.lat < S || s.lat > N || s.lng < W || s.lng > E || !this.filter(s)) continue;
        const pos = this._place(s, true);
        if (!pos) continue;
        list.push({ s, pos, rel: REL_BY_STATUS[it.status] || 'other' });
      }
    } else {
      const f = this.pos && this.heading != null ? this._freeApplicable() : null;
      this.eachInBox(S, W, N, E, s => {
        if (!this.filter(s)) return;
        const pos = this._place(s);
        if (!pos) return;
        let rel = 'unknown';
        if (f) {
          if (f.opposite.has(s)) return;                    // mana ceļa pretējais virziens — nerāda
          const it = f.status.get(s);
          rel = it ? REL_BY_STATUS[it.status] : 'other';    // nav uz mana ceļa — blāva
          if (!it) s._app = null;
        } else s._app = null;
        list.push({ s, pos, rel });
      });
    }
    // v145: some signs are not drawn on the map at all, but stay in the data (e.g. the "next ahead" card still sees them).
    if (this.hideOnMap) for (let i = list.length - 1; i >= 0; i--) if (this.hideOnMap(list[i].s)) list.splice(i, 1);
    if (this.mergeNear) this._mergeClose(list);
    // Ja zīmju ir ļoti daudz, ņem tās, kas tuvāk centram.
    if (list.length > 5000) {
      list.sort((a, d) => Math.hypot(a.pos.lat - c.lat, a.pos.lng - c.lng) - Math.hypot(d.pos.lat - c.lat, d.pos.lng - c.lng));
      list.length = 5000;
    }
    // Zīmes ar zināmu darbības laiku ir svarīgākas — tās neaizsedz citas zīmes.
    const rank = { mine: 0, unknown: 10, other: 20 };
    src.setData({
      type: 'FeatureCollection',
      features: list.map(({ s, pos, rel }) => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [pos.lng, pos.lat] },
        properties: Object.assign({ icon: this.iconFor ? this.iconFor(s) : s.icon, title: this.titleFor ? this.titleFor(s) : s.title, rel, prio: rank[rel] + SIGN_PRIORITY[s.cat] - (s.restriction && s.restriction.known ? 8 : 0) },
          s.mid ? { mid: s.mid } : null,
          s._m && s._m.quality === 'uncertain' ? { unsure: s._m.reason || 'piesaiste nav droša' } : null,
          s.conflict ? { conflict: true } : null,
          this.decorate ? this.decorate(s) : null,
          this.dotFor ? { code: this.dotFor(s), pin: 1 } : null),
      })),
    });
    // Punkti tieši marķieru vietās (pārejai punkts ↔ ikona bez pozīcijas lēcieniem).
    this._dots(this.dotFor ? list.map(({ s, pos, rel }) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [pos.lng, pos.lat] }, properties: { code: this.dotFor(s), rel } })) : []);
    // Marķieri parādījās (pēc tuvināšanas no punktiem) — pāreja var sākties.
    const pinsNow = !!this.dotFor && list.length > 0;
    if (pinsNow && !this._pinsShown && this.onPinsShown) this.onPinsShown();
    this._pinsShown = pinsNow;
  }
}

const SIGNS_MIN_ZOOM = 12;
// 29.11.2026: gājēju pāreju un „bērnu” zīmju troksnis (SignStore.isNoise / _mergeClose)
const CROSSING_SIGNAL_M = 25;   // pāreja tik tuvu luksoforam — ar luksoforu
const CROSSING_ROAD_M = 4;      // OSM pārejas mezgls tālāk par šo no brauktuves ass — nav uz auto ceļa
const CROSSING_MERGE_M = 30;    // tuvākas pārejas kartē — viena ikona
const SCHOOL_ON_ROAD_K = 0.6;   // brīdinājuma zīme tuvāk ass nekā 60 % no brauktuves malas — uz auto jumta
function isWarningSignValue(v) { return !!v && v.startsWith('warning--'); }
const CAM_OSM_M = 300;     // OSM radars tik tuvu — Mapillary plāksnes nerāda
const CAM_GROUP_M = 200;   // plāksnes tik tuvu — viens radars
const CAM_JUNCTION_M = 60;  // viena krustojuma luksofori (krustojuma vidum)
const CAM_SIGNAL_M = 150;  // radars pie luksofora (krustojuma kamera), ja luksofors tik tuvu plākšņu vidum
const RAIL_SIGN_NEAR_M = 320;   // dzelzceļa brīdinājuma zīme stāv 50–300 m pirms pārbrauktuves
// Brīdinājumi bez spraudas (luksofors, pārbrauktuve, gājēju pāreja) — enkurs centrā; alerts.js ielādējas vēlāk, tāpēc funkcija
function SIGN_STANDALONE_ICONS() { return typeof ALERT_STANDALONE_ICONS !== 'undefined' ? ALERT_STANDALONE_ICONS : ['alert:traffic-light', 'alert:rail', 'alert:crossing']; }
const SIGN_DOTS_MIN_ZOOM = 9;   // no šī tuvinājuma brīdinājumi redzami kā punkti
function signsIconOpacity(op) {
  const rel = ['match', ['get', 'rel'], 'mine', 1, 'other', 0.4, 1];
  return ['case', ['has', 'pin'], op, ['boolean', ['get', 'off'], false], 0.45, rel];
}
// v141: traffic lights at half size (owner, 03.11.2026). Checked FIRST — in alerts mode every sign has 'pin',
// so a check after ['has', 'pin'] would never be reached.
const TRAFFIC_LIGHT_SCALE = 0.5;
function signsIconSize(k) {
  // Brīdinājumu marķieri (pin) — kā ziņojumu marķieri (k — pārejas animācijai); pārējās zīmes pēc piederības ceļam.
  const S = TRAFFIC_LIGHT_SCALE;
  const relCase = (pin, mine, other, unknown) => ['case',
    ['==', ['get', 'icon'], 'alert:traffic-light'], ['case', ['has', 'pin'], pin * k * S, ['match', ['get', 'rel'], 'mine', mine * S, 'other', other * S, unknown * S]],
    ['has', 'pin'], pin * k,
    ['match', ['get', 'rel'], 'mine', mine, 'other', other, unknown]];
  return ['interpolate', ['linear'], ['zoom'],
    13, relCase(0.68, 0.62, 0.42, 0.55),
    16, relCase(1, 0.95, 0.6, 0.82),
    18.5, relCase(1.25, 1.3, 0.8, 1.1)];
}

// Pārvērš mūsu SVG ikonu par attēla adresi (vienreiz katram veidam).
const svgUrlCache = new Map();
function svgDataUrl(sign) {
  const key = sign.kind + ':' + (sign.value || '');
  if (!svgUrlCache.has(key)) {
    svgUrlCache.set(key, 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(signSvg(sign, 64)));
  }
  return svgUrlCache.get(key);
}

// Vienādas zīmes tuvāk par "gap" metriem pa ceļu neko jaunu nepasaka — atstāj vienu.
function dedupeAlong(list, gap) {
  const kept = [], lastAt = new Map();
  for (const it of list) {
    const key = it.s.value || it.s.icon, prev = lastAt.get(key);
    if (prev != null && it.along - prev < gap) continue;
    lastAt.set(key, it.along);
    kept.push(it);
  }
  return kept;
}

// Punkta projekcija uz līnijas [[lng, lat], ...]: { d, along, bearing } metros/grādos.
function projectOnLine(line, lng, lat) {
  const k = 111320, cos = Math.cos(lat * Math.PI / 180);
  let best = null, acc = 0;
  for (let i = 1; i < line.length; i++) {
    const ax = (line[i - 1][0] - lng) * k * cos, ay = (line[i - 1][1] - lat) * k;
    const bx = (line[i][0] - lng) * k * cos, by = (line[i][1] - lat) * k;
    const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy, len = Math.sqrt(l2);
    if (l2) {
      const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2));
      const d = Math.hypot(ax + t * dx, ay + t * dy);
      if (!best || d < best.d) best = { d, along: acc + t * len, bearing: (Math.atan2(dx, dy) * 180 / Math.PI + 360) % 360 };
    }
    acc += len;
  }
  return best;
}

if (typeof module !== 'undefined') module.exports = { SignStore, dedupeAlong, projectOnLine, angleDiff, turnRule, maneuverDir };
