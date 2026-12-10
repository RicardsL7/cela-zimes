// Ceļu indekss no kartes datiem (OpenFreeMap / OpenMapTiles "transportation").
// Ar to katru zīmi piesien KONKRĒTAM ceļa posmam (nevis tikai tuvākajam punktam):
//   • attālums līdz ceļa asij (pēc ceļa klases),
//   • zīmes virziens pret ceļa virzienu (zīme skatās gar savu ceļu, nevis šķērsām),
//   • vienvirziena ielas (tur zīmes var būt arī kreisajā pusē).
// Ja divi dažādi ceļi ir gandrīz vienlīdz piemēroti un zīmes virziens nav zināms,
// piesaisti atzīmē kā NESKAIDRU, nevis izvēlas uz labu laimi.

const ROAD_CLASSES = {
  // klase: [cik tālu no ceļa ass zīme drīkst būt (m), kur to novietot (m no ass)]
  motorway: [40, 12], trunk: [38, 11], primary: [32, 9], secondary: [28, 8],
  tertiary: [25, 7], minor: [22, 5], service: [18, 4],
};
const ROAD_CELL = 0.0015;        // ~150 m
const SNAP_AMBIGUOUS = 0.18;     // ja 2. labākais ceļš ir tik tuvu vērtējumā — neskaidrs
const FACE_AXIS_OK = 35;         // zīme skatās gar ceļu (± grādi)
const NON_CAR_CLASSES = new Set(['path', 'transit']);   // veloceliņi/ietves, tramvaja sliedes
const NON_CAR_NEAR_M = 3;        // zīme ≤ 3 m no tāda ceļa ass (un tuvāk nekā brauktuvei) — neskaidra

function roadAngleDiff(a, b) {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
}
// Starpība starp divām asīm (virziens nav svarīgs): 0..90
function roadAxisDiff(a, b) {
  const d = roadAngleDiff(a, b);
  return d > 90 ? 180 - d : d;
}

const roadIndex = {
  ready: false,
  grid: new Map(),
  coverage: null, // [s, w, n, e] apgabals, kuram ceļi ir zināmi
  gen: 0,         // palielinās pēc katras pārbūves

  // Pārbūvē indeksu no kartē ielādētajiem ceļiem.
  rebuild(gl) {
    if (gl.getZoom() < 13.5) return false; // attālinātā kartē mazās ielas nav datos
    let feats;
    try { feats = gl.querySourceFeatures('openmaptiles', { sourceLayer: 'transportation' }); }
    catch { return false; }
    const segs = [], nonCar = [];
    for (const f of feats) {
      const cls = String(f.properties.class || '').replace('_construction', '');
      if (NON_CAR_CLASSES.has(cls)) {          // veloceliņi, ietves, tramvaja sliedes — tikai zīmju piesaistei
        const g = f.geometry;
        for (const line of g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : [])
          for (let i = 1; i < line.length; i++) nonCar.push({ a: line[i - 1], b: line[i], cls });
        continue;
      }
      if (!ROAD_CLASSES[cls]) continue;
      const g = f.geometry;
      const lines = g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : [];
      for (const line of lines) {
        for (let i = 1; i < line.length; i++) {
          segs.push({ a: line[i - 1], b: line[i], cls, roadId: f.id != null ? String(f.id) : null, oneway: f.properties.oneway === 1 });
        }
      }
    }
    const b = gl.getBounds();
    let cov = [b.getSouth(), b.getWest(), b.getNorth(), b.getEast()];
    // Sasvērtā skatā tālumā karte ielādē mazāk detalizētus datus (bez mazajām
    // ielām), tāpēc zīmes pārbauda tikai ~500 m ap centru.
    if (gl.getPitch && gl.getPitch() > 10) {
      const c = gl.getCenter(), dLat = 0.0045, dLng = 0.0045 / Math.cos(c.lat * Math.PI / 180);
      cov = [Math.max(cov[0], c.lat - dLat), Math.max(cov[1], c.lng - dLng), Math.min(cov[2], c.lat + dLat), Math.min(cov[3], c.lng + dLng)];
    }
    this.setSegments(segs, cov, nonCar);
    return true;
  },

  // Ievieto posmus indeksā (izmanto arī testos). seg: { a, b, cls, roadId, oneway }
  // nonCar: [{ a, b, cls }] — ceļi, pa kuriem auto nebrauc (zīmju piesaistes pārbaudei).
  setSegments(segs, coverage, nonCar = []) {
    const ncGrid = new Map();
    for (const s of nonCar) {
      const k = Math.floor((s.a[1] + s.b[1]) / 2 / ROAD_CELL) + ':' + Math.floor((s.a[0] + s.b[0]) / 2 / ROAD_CELL);
      if (!ncGrid.has(k)) ncGrid.set(k, []);
      ncGrid.get(k).push(s);
    }
    this.nonCar = ncGrid;
    const grid = new Map();
    let n = 0;
    for (const s of segs) {
      const conf = ROAD_CLASSES[s.cls] || ROAD_CLASSES.minor;
      const seg = Object.assign({ max: conf[0], edge: conf[1] }, s);
      if (!seg.roadId) seg.roadId = 'r' + n;
      n++;
      // Stabils ID (nemainās, kad karti pārbūvē): ceļš + posma galu koordinātas.
      // Vienu un to pašu posmu flīžu malās kartē glabā vairākkārt — tiem ir viens ID.
      seg.id = seg.roadId + ':' + seg.a[0].toFixed(6) + ',' + seg.a[1].toFixed(6) + '>' + seg.b[0].toFixed(6) + ',' + seg.b[1].toFixed(6);
      const la0 = Math.floor(Math.min(seg.a[1], seg.b[1]) / ROAD_CELL), la1 = Math.floor(Math.max(seg.a[1], seg.b[1]) / ROAD_CELL);
      const lo0 = Math.floor(Math.min(seg.a[0], seg.b[0]) / ROAD_CELL), lo1 = Math.floor(Math.max(seg.a[0], seg.b[0]) / ROAD_CELL);
      for (let la = la0; la <= la1; la++) for (let lo = lo0; lo <= lo1; lo++) {
        const k = la + ':' + lo;
        if (!grid.has(k)) grid.set(k, []);
        grid.get(k).push(seg);
      }
    }
    this.grid = grid;
    this.coverage = coverage;
    this.ready = true;
    this.gen++;
  },

  covers(lat, lng) {
    const c = this.coverage;
    return !!c && lat >= c[0] && lat <= c[2] && lng >= c[1] && lng <= c[3];
  },

  // Visi ceļu posmi ap punktu ar ģeometriju metros.
  _candidates(lat, lng, extra = 0) {
    const k = 111320, cos = Math.cos(lat * Math.PI / 180);
    const la = Math.floor(lat / ROAD_CELL), lo = Math.floor(lng / ROAD_CELL);
    const out = [], seen = new Set();
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      for (const seg of this.grid.get((la + i) + ':' + (lo + j)) || []) {
        if (seen.has(seg)) continue;
        seen.add(seg);
        const ax = (seg.a[0] - lng) * k * cos, ay = (seg.a[1] - lat) * k;
        const bx = (seg.b[0] - lng) * k * cos, by = (seg.b[1] - lat) * k;
        const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
        if (!l2) continue;
        const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2));
        const px = ax + t * dx, py = ay + t * dy, d = Math.hypot(px, py);
        if (d > seg.max + extra) continue;
        out.push({
          seg, d, px, py,
          bearing: (Math.atan2(dx, dy) * 180 / Math.PI + 360) % 360,   // a→b
          right: dx * (-py) - dy * (-px) < 0,                          // punkts pa labi no a→b
          P: [lng + px / (k * cos), lat + py / k],                     // tuvākais punkts uz ass
        });
      }
    }
    return out;
  },

  // Piesaista zīmi ceļa posmam. face — virziens, uz kuru skatās zīmes priekšpuse
  // (null, ja nezināms). value — zīmes kods (vajag "iebraukt aizliegts" gadījumam).
  // Atgriež null (tuvumā nav ceļa) vai:
  // { lat, lng, segId, roadId, roadBearing, travelDir, dirSource, side (+1 pa labi no braukšanas virziena), near (braucēja pusē), dist, quality, reason }
  snapSign(lat, lng, face, value) {
    const cands = this._candidates(lat, lng);
    if (!cands.length) return null;
    const hasFace = face != null && !isNaN(face);
    for (const c of cands) {
      c.score = c.d / c.seg.max;
      if (hasFace) {
        c.axis = roadAxisDiff(face, c.bearing);
        c.score += c.axis <= FACE_AXIS_OK ? c.axis / 90 * 0.3 : 1;   // zīme šķērsām šim ceļam
      }
    }
    cands.sort((x, y) => x.score - y.score);
    const best = cands[0];
    // Labākais cits ceļš (ne tas pats ceļš un ne paralēls dublikāts uz tās pašas ass).
    const rival = cands.find(c => c.seg.roadId !== best.seg.roadId &&
      !(roadAxisDiff(c.bearing, best.bearing) < 15 && Math.hypot(c.px - best.px, c.py - best.py) < 3));
    let quality = 'ok', reason = '';
    if (rival && rival.score - best.score < SNAP_AMBIGUOUS) { quality = 'uncertain'; reason = 'tuvumā ir vairāki ceļi'; }
    if (hasFace && best.axis > FACE_AXIS_OK) { quality = 'uncertain'; reason = 'zīme nav vērsta gar nevienu tuvāko ceļu'; }
    // Zīme stāv tieši pie veloceliņa / ietves / tramvaja sliedēm un tālu no brauktuves ass —
    // visticamāk tā ir šim ceļam, nevis auto ceļam.
    const nc = this._nearestNonCar(lat, lng);
    if (nc && nc.d < NON_CAR_NEAR_M && nc.d < best.d - 2) { quality = 'uncertain'; reason = nc.cls === 'transit' ? 'zīme pie tramvaja sliedēm' : 'zīme pie veloceliņa vai ietves'; }

    // Braukšanas virziens, uz kuru zīme attiecas.
    const ab = best.bearing, ba = (ab + 180) % 360;
    const near = typeof czNearSide === 'function' ? czNearSide(lat, lng) : 1;   // K3: braukšanas puse valstī
    let travelDir, dirSource;
    if (hasFace) {
      const t = (face + 180) % 360;       // vadītājs brauc pretī zīmes priekšpusei
      travelDir = roadAngleDiff(t, ab) <= roadAngleDiff(t, ba) ? ab : ba;
      dirSource = 'face';
    } else if (best.seg.oneway) {
      // Vienvirziena ielā zīmes attiecas uz atļauto virzienu, lai kurā pusē tās stāv;
      // izņēmums — "iebraukt aizliegts" ielas galā ir pretējā virziena braucējiem.
      travelDir = /no-entry/.test(value || '') ? ba : ab;
      dirSource = 'oneway';
    } else {
      // K3: zīme stāv braucēja pusē — labās puses satiksmē pa labi, kreisās (GB, JP, AU, IN …) — pa kreisi
      travelDir = (best.right ? 1 : -1) === near ? ab : ba;
      dirSource = 'side';
    }
    const rightOfTravel = travelDir === ab ? best.right : !best.right;

    // Novieto zīmi ceļa malā tajā pusē, kur tā bija (edge metri no ass).
    let pos = { lat, lng };
    if (best.d > best.seg.edge) {
      const f = (best.d - best.seg.edge) / best.d, k = 111320, cos = Math.cos(lat * Math.PI / 180);
      pos = { lat: lat + (best.py * f) / k, lng: lng + (best.px * f) / (k * cos) };
    }
    return {
      lat: pos.lat, lng: pos.lng, segId: best.seg.id, roadId: best.seg.roadId, cls: best.seg.cls, roadPoint: best.P,
      roadBearing: ab, oneway: best.seg.oneway, travelDir, dirSource,
      side: rightOfTravel ? 1 : -1, near: (rightOfTravel ? 1 : -1) === near, dist: Math.round(best.d * 10) / 10, quality, reason, edge: best.seg.edge,
    };
  },

  _nearestNonCar(lat, lng) {
    if (!this.nonCar || !this.nonCar.size) return null;
    const k = 111320, cos = Math.cos(lat * Math.PI / 180);
    const la = Math.floor(lat / ROAD_CELL), lo = Math.floor(lng / ROAD_CELL);
    let best = null;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      for (const s of this.nonCar.get((la + i) + ':' + (lo + j)) || []) {
        const ax = (s.a[0] - lng) * k * cos, ay = (s.a[1] - lat) * k;
        const dx = (s.b[0] - s.a[0]) * k * cos, dy = (s.b[1] - s.a[1]) * k, l2 = dx * dx + dy * dy;
        if (!l2) continue;
        const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2));
        const d = Math.hypot(ax + t * dx, ay + t * dy);
        if (!best || d < best.d) best = { d, cls: s.cls };
      }
    }
    return best;
  },

  // Saderības dēļ: tikai jaunā vieta.
  snap(lat, lng) {
    const m = this.snapSign(lat, lng, null, '');
    return m ? { lat: m.lat, lng: m.lng } : null;
  },

  // Uz kura ceļa un kurā virzienā esmu? heading — GPS kurss (var būt null).
  matchPosition(lat, lng, heading, accuracy = 10) {
    const cands = this._candidates(lat, lng, Math.min(30, Math.max(0, accuracy - 10)));
    if (!cands.length) return null;
    let best = null;
    for (const c of cands) {
      let score = c.d / (c.seg.max + accuracy);
      let dir = c.bearing;
      if (heading != null) {
        const ax = roadAxisDiff(heading, c.bearing);
        if (ax > 50) continue;                                      // braucu šķērsām šim ceļam
        score += ax / 90;
        dir = roadAngleDiff(heading, c.bearing) <= 90 ? c.bearing : (c.bearing + 180) % 360;
      }
      if (c.seg.oneway && roadAngleDiff(dir, c.bearing) > 90) score += 0.5; // pret vienvirziena kustību
      if (!best || score < best.score) best = { score, c, dir };
    }
    if (!best) return null;
    const { c, dir } = best;
    let next = roadAngleDiff(dir, c.bearing) <= 90 ? c.seg.b : c.seg.a;
    // Stāvu tieši posmu savienojumā — turpinājumu ņem no nākamā posma tajā pašā virzienā.
    const k = 111320, cos = Math.cos(lat * Math.PI / 180);
    const near = (p, q) => Math.hypot((q[0] - p[0]) * k * cos, (q[1] - p[1]) * k) < 1;
    if (near(c.P, next)) {
      for (const o of cands) {
        if (near(o.seg.a, next) && roadAngleDiff(o.bearing, dir) < 45) { next = o.seg.b; break; }
        if (near(o.seg.b, next) && roadAngleDiff((o.bearing + 180) % 360, dir) < 45) { next = o.seg.a; break; }
      }
    }
    return { roadId: c.seg.roadId, segId: c.seg.id, P: c.P, dir, dist: c.d, next };
  },

  // Visi posmi taisnstūrī (katrs vienreiz).
  eachSegInBox(s, w, n, e, fn) {
    const seen = new Set();
    for (let la = Math.floor(s / ROAD_CELL); la <= Math.floor(n / ROAD_CELL); la++)
      for (let lo = Math.floor(w / ROAD_CELL); lo <= Math.floor(e / ROAD_CELL); lo++)
        for (const seg of this.grid.get(la + ':' + lo) || []) {
          if (seen.has(seg)) continue;
          seen.add(seg);
          fn(seg);
        }
  },

  // Ceļa posmi, kas IET PA līniju (abi gali ≤ tol m no tās un virziens sakrīt).
  // Tā tiek iegūts ceļa tīkla posmu kopums braukšanas trajektorijai — nevis "viss, kas tuvumā".
  // project(lng, lat) → { d, along, bearing } (līnijas projekcija). Atgriež Map segId → { along, forward }.
  segmentsAlong(bbox, project, tol) {
    const out = new Map();
    this.eachSegInBox(bbox[0], bbox[1], bbox[2], bbox[3], seg => {
      const pa = project(seg.a[0], seg.a[1]), pb = project(seg.b[0], seg.b[1]);
      if (!pa || !pb || pa.d > tol || pb.d > tol) return;
      if (Math.abs(pb.along - pa.along) < 0.5) return;                       // šķērsām (krustojumā)
      const k = 111320, cos = Math.cos(seg.a[1] * Math.PI / 180);
      const sb = (Math.atan2((seg.b[0] - seg.a[0]) * k * cos, (seg.b[1] - seg.a[1]) * k) * 180 / Math.PI + 360) % 360;
      if (roadAxisDiff(sb, pa.bearing) > 25) return;
      out.set(seg.id, { along: Math.min(pa.along, pb.along), forward: pb.along > pa.along, seg });
    });
    return out;
  },

  // Iet pa ceļu no P caur "next", līdz krustojumam, strupceļam vai maxM metriem.
  // Atgriež līniju [[lng, lat], ...]; line.end = 'junction' | 'dead-end' | 'turn' | 'max'.
  // through: krustojumos turpina taisni (ja ir tieši viens taisns turpinājums), krustojumu
  // vietas (metri no sākuma) — line.junctions. Kurp vadītājs nogriezīsies, nav zināms.
  walk(P, next, maxM, through = false) {
    const k = 111320, cos = Math.cos(P[1] * Math.PI / 180);
    const dist = (p, q) => Math.hypot((q[0] - p[0]) * k * cos, (q[1] - p[1]) * k);
    const brg = (p, q) => (Math.atan2((q[0] - p[0]) * cos, q[1] - p[1]) * 180 / Math.PI + 360) % 360;
    const line = [P];
    line.end = 'max';
    line.junctions = [];
    line.junctionPts = [];   // K1: krustojumu punkti [lng, lat] (tie paši, kas junctions)
    let prev = P, cur = next, total = 0;
    for (let step = 0; step < 80; step++) {
      const d = dist(prev, cur);
      if (!d) break;
      if (total + d >= maxM) { const f = (maxM - total) / d; line.push([prev[0] + (cur[0] - prev[0]) * f, prev[1] + (cur[1] - prev[1]) * f]); line.end = 'max'; break; }
      total += d;
      line.push(cur);
      // Kurp no šejienes var braukt tālāk (bez iebrauktuvēm)? Līdzīgus virzienus apvieno
      // (vienu ceļu kartē bieži glabā vairākas reizes — flīžu malās).
      const back = brg(cur, prev), dirs = [];
      const la = Math.floor(cur[1] / ROAD_CELL), lo = Math.floor(cur[0] / ROAD_CELL);
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
        for (const seg of this.grid.get((la + i) + ':' + (lo + j)) || []) {
          if (seg.cls === 'service') continue;
          const da = dist(cur, seg.a), db = dist(cur, seg.b);
          const cand = [];
          if (da < 2.5 && db > 2.5) cand.push(seg.b);
          else if (db < 2.5 && da > 2.5) cand.push(seg.a);
          else if (da > 2.5 && db > 2.5) {
            const ax = (seg.a[0] - cur[0]) * k * cos, ay = (seg.a[1] - cur[1]) * k;
            const dx = (seg.b[0] - seg.a[0]) * k * cos, dy = (seg.b[1] - seg.a[1]) * k, l2 = dx * dx + dy * dy;
            const t = l2 ? -(ax * dx + ay * dy) / l2 : -1;
            if (t > 0 && t < 1 && Math.hypot(ax + t * dx, ay + t * dy) < 2.5) cand.push(seg.a, seg.b);
          }
          for (const q of cand) {
            const b = brg(cur, q);
            if (roadAngleDiff(b, back) < 30) continue;            // atpakaļ
            const c = dirs.find(x => roadAngleDiff(x.b, b) < 25);
            if (c) { if (dist(cur, q) > dist(cur, c.q)) c.q = q; } else dirs.push({ b, q });
          }
        }
      }
      if (dirs.length > 1 && through) {
        const here = brg(prev, cur), straight = dirs.filter(x => roadAngleDiff(x.b, here) < 20);
        if (straight.length === 1) { line.junctions.push(total); line.junctionPts.push(cur); prev = cur; cur = straight[0].q; continue; }
      }
      if (dirs.length !== 1) { line.end = dirs.length ? 'junction' : 'dead-end'; if (dirs.length) { line.junctions.push(total); line.junctionPts.push(cur); } break; }   // krustojums vai strupceļš
      if (roadAngleDiff(dirs[0].b, brg(prev, cur)) > 70) { line.end = 'turn'; break; }      // ass pagrieziens
      prev = cur; cur = dirs[0].q;
    }
    return line;
  },
};

// ---------- Kartes piesaiste (map matching) ar vēsturi ----------
// Nosaka, pa kuru ceļa posmu braucu, ņemot vērā ne tikai attālumu, bet arī:
//   • GPS precizitāti un kursu (šķērsām ceļam nepiesaista),
//   • vienvirziena kustību,
//   • iepriekšējo stāvokli: turpinājums pa to pašu ceļu vai ceļu tīklā savienotu posmu
//     (krustojumā nogriežoties) ir ticamāks;
//   • pāreju uz NEsavienotu ceļu (piem. GPS "pārlec" uz blakus ielu) pieņem tikai pēc
//     TRACK_CONFIRM pēc kārtas sekojošiem mērījumiem;
//   • ja divi nesavienoti ceļi ir gandrīz vienlīdz ticami — stāvoklis "uncertain".
const TRACK_CONFIRM = 2;
const TRACK_TIE = 0.12;
class RoadTracker {
  constructor(index) { this.index = index; this.reset(); }
  reset() { this.cur = null; this.pending = null; this._ahead = null; this._last = null; }

  // Vai kandidāts ir ceļu tīklā savienots ar pašreizējo stāvokli (tas pats ceļš, ceļš
  // priekšā vai atzars kādā no krustojumiem priekšā)?
  _connected(c) {
    const cur = this.cur;
    if (!cur) return false;
    if (c.seg.roadId === cur.roadId) return true;
    const line = this._ahead;
    if (!line || line.length < 2) return false;
    const k = 111320, cos = Math.cos(line[0][1] * Math.PI / 180);
    const near = (p, q) => Math.hypot((q[0] - p[0]) * k * cos, (q[1] - p[1]) * k) < 3;
    for (const p of line) if (near(c.seg.a, p) || near(c.seg.b, p)) return true;
    for (let i = 1; i < line.length; i++) {                         // punkts uz līnijas priekšā
      const ax = (line[i - 1][0] - c.P[0]) * k * cos, ay = (line[i - 1][1] - c.P[1]) * k;
      const dx = (line[i][0] - line[i - 1][0]) * k * cos, dy = (line[i][1] - line[i - 1][1]) * k, l2 = dx * dx + dy * dy;
      if (!l2) continue;
      const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2));
      if (Math.hypot(ax + t * dx, ay + t * dy) < 3) return true;
    }
    return false;
  }

  _state(c, dir, uncertain) {
    let next = roadAngleDiff(dir, c.bearing) <= 90 ? c.seg.b : c.seg.a;
    const k = 111320, cos = Math.cos(c.P[1] * Math.PI / 180);
    const close = (p, q) => Math.hypot((q[0] - p[0]) * k * cos, (q[1] - p[1]) * k) < 1;
    if (close(c.P, next)) {
      for (const o of this._last || []) {
        if (o.seg === c.seg) continue;
        if (close(o.seg.a, next) && roadAngleDiff(o.bearing, dir) < 45) { next = o.seg.b; break; }
        if (close(o.seg.b, next) && roadAngleDiff((o.bearing + 180) % 360, dir) < 45) { next = o.seg.a; break; }
      }
    }
    return { roadId: c.seg.roadId, segId: c.seg.id, cls: c.seg.cls, P: c.P, dir, next, dist: c.d, uncertain: !!uncertain };
  }

  // Jauns GPS mērījums. Atgriež stāvokli { roadId, segId, cls, P, dir, next, uncertain } vai null.
  update(lat, lng, heading, accuracy = 10) {
    const idx = this.index;
    if (accuracy == null || isNaN(accuracy)) accuracy = 10;
    // A2 (audits 09.12): bez vektoru kartes (OpenFreeMap nestrādā → vienkāršā karte) ceļu indeksa nav — GPS apstrāde turpinās bez piesaistes.
    if (!idx || !idx.ready || !idx.covers(lat, lng)) return this.cur;
    if (accuracy > 40 && this.cur) return this.cur;                  // vājš signāls — ceļu nemaina
    // Pašreizējo ceļu meklē plašāk (lai GPS lēciena brīdī to varētu paturēt).
    const extra = Math.min(30, Math.max(0, accuracy - 10));
    const cands = idx._candidates(lat, lng, Math.max(extra, 20)).filter(c =>
      c.d <= c.seg.max + extra || (this.cur && c.seg.roadId === this.cur.roadId));
    this._last = cands;
    const scored = [];
    for (const c of cands) {
      let score = c.d / (c.seg.max + accuracy), dir = c.bearing;
      if (heading != null) {
        const ax = roadAxisDiff(heading, c.bearing);
        if (ax > 50) continue;                                       // braucu šķērsām šim ceļam
        score += ax / 90;
        dir = roadAngleDiff(heading, c.bearing) <= 90 ? c.bearing : (c.bearing + 180) % 360;
      }
      if (c.seg.oneway && roadAngleDiff(dir, c.bearing) > 90) score += 0.5;   // pret vienvirziena kustību
      const conn = this._connected(c);
      if (conn) score -= this.cur && c.seg.roadId === this.cur.roadId ? 0.35 : 0.2;
      scored.push({ c, dir, score, conn });
    }
    if (!scored.length) { this.reset(); return null; }
    scored.sort((a, b) => a.score - b.score);
    let pick = scored[0];
    if (this.cur && !pick.conn) {
      // Pāreja uz NEsavienotu ceļu — tikai, ja tā atkārtojas (GPS lēciens uz blakus ielu nav pāreja).
      const keep = scored.find(x => x.conn);
      if (this.pending && this.pending.roadId === pick.c.seg.roadId) this.pending.n++;
      else this.pending = { roadId: pick.c.seg.roadId, n: 1 };
      if (keep && this.pending.n < TRACK_CONFIRM) pick = keep;
      else this.pending = null;
    } else {
      this.pending = null;
    }
    // Neskaidrs: cits nesavienots ceļš gandrīz tikpat ticams.
    const rival = scored.find(x => x !== pick && x.c.seg.roadId !== pick.c.seg.roadId && !x.conn &&
      !(roadAxisDiff(x.c.bearing, pick.c.bearing) < 15 && Math.hypot(x.c.px - pick.c.px, x.c.py - pick.c.py) < 3));
    const uncertain = !pick.conn && !!rival && rival.score - pick.score < TRACK_TIE;
    this.cur = this._state(pick.c, pick.dir, uncertain);
    this._ahead = idx.walk(this.cur.P, this.cur.next, 150, true);
    return this.cur;
  }
}

if (typeof module !== 'undefined') module.exports = { roadIndex, RoadTracker, roadAngleDiff, roadAxisDiff, ROAD_CLASSES };
