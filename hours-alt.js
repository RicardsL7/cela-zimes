// Ceļa Zīmes — darba laiki, 4. posms (27.12.2026): „Tikai atvērtās” (Atrast tuvumā) un „Atrast atvērtu tuvumā” (maršruta kartītē).
// Vērtē tikai hours.js (placeStatus / hoursOpenAt). Bez jauniem pakalpojumiem:
//   • „Tikai atvērtās” — filtrs sarakstā (izvēle atceras ierīcē, cz.places.openOnly); slēgtās paslēptas, vietas bez darba laika —
//     saraksta beigās „+N bez darba laika — rādīt” (lai naktī nepazūd vienīgā aptieka). Līdz bibliotēka ielādējusies — rāda visas.
//   • „Atrast atvērtu tuvumā” — tā pati kategorija ap galamērķi (Latvijā nakts dati, ārzemēs „Atrast tuvumā” tīkls + darba laiki pēc ID),
//     katrai vietai sava ierašanās aplēse — viens OSRM /table pieprasījums (tavs sākums + līdz 10 vietām; tas pats maršruta serveris),
//     līdz 5 vietām, kas ierodoties droši atvērtas (≥ 15 min līdz slēgšanai). Tikai pēc pieskāriena; braucot neatveras pats.
// Klasisks skripts pēc app-places-gl.js un hours-dest.js; augšējā līmenī tikai konstantes un funkcijas.

const CZ_OPEN_ONLY_KEY = 'cz.places.openOnly', CZ_ALT_MAX = 5, CZ_ALT_CAND = 10, CZ_ALT_TABLE_MS = 6000;
// Kategorijas, kurās filtru NERĀDA un nelieto: palīdzība (policija, ugunsdzēsēji, patvertnes darba laika gandrīz nekad nav),
// medicīna (poliklīnikas laiki ≠ uzņemšanas nodaļa naktī), stāvvietas un parki (darba laiks ~0,4 % / ~3 %)
const CZ_OPEN_NOFILTER = new Set(['crisis', 'medical', 'parking', 'park']);
let czOpenShowUnknown = false;   // „+N bez darba laika — rādīt” — līdz nākamajai kategorijai
function czOpenOnly() { try { return localStorage.getItem(CZ_OPEN_ONLY_KEY) === '1'; } catch { return false; } }
function czOpenOnlySet(on) { try { localStorage.setItem(CZ_OPEN_ONLY_KEY, on ? '1' : '0'); } catch { /* privātais režīms */ } }
// Tīrs filtrs: statuses[i] — placeStatus rezultāts (null — nezināms). → { show: [indeksi], unknown: N }
function czOpenFilter(statuses, showUnknown) {
  const show = [], unk = [];
  // Veci dati (> 24 mēn.) — kā nezināmi (alternatīvās tos arī neņem)
  statuses.forEach((st, i) => { if (!st || st.stale) unk.push(i); else if (st.state === 'open' || st.state === 'closing') show.push(i); });
  return { show: showUnknown ? show.concat(unk) : show, unknown: showUnknown ? 0 : unk.length };
}
// Filtra poga virs saraksta (aria-pressed); pārzīmē esošo sarakstu
function czOpenOnlyButton() {
  const b = typeof $ === 'function' ? $('placesOpenOnly') : null;
  if (!b || b._wired) return b;
  b._wired = true;
  b.addEventListener('click', () => {
    const on = !czOpenOnly(); czOpenOnlySet(on); czOpenShowUnknown = false;
    b.setAttribute('aria-pressed', String(on));
    const r = typeof lastPlacesRender !== 'undefined' ? lastPlacesRender : null;
    if (r && !$('placeResults').hidden) renderPlaces(r.places, r.catId, r.c, false);
  });
  return b;
}

// ---------- „Atrast atvērtu tuvumā” ----------
// OSRM /table: tavs sākums → vietas; → sekundes (null — nav ceļa). Tas pats serveris un noteikumi kā maršrutam (≤ 1 / s, netguard).
async function czAltTable(from, places) {
  const pts = [from].concat(places).map(p => (+p.lng).toFixed(5) + ',' + (+p.lat).toFixed(5)).join(';');
  const bases = typeof czServiceOrder === 'function' ? czServiceOrder(CZ_SERVICES.route) : CZ_SERVICES.route;
  let last = null;
  for (const base of bases) {
    try {
      const j = await fetchJson(base.replace('/route/v1/', '/table/v1/') + pts + '?sources=0&annotations=duration', {}, CZ_ALT_TABLE_MS);
      if (j && j.code === 'Ok' && Array.isArray(j.durations) && j.durations[0]) return j.durations[0].slice(1);
      last = new Error('osrm table');
    } catch (e) { last = e; }
  }
  throw last || new Error('osrm table');
}
// Tīra izvēle: kandidāti ar ierašanās sekundēm → līdz 5 atvērtām ierodoties, tuvākās pēc laika pirmās
function czAltPick(cands, secs, nowMs) {
  return cands.map((p, i) => ({ p, s: secs[i] }))
    .filter(x => Number.isFinite(x.s) && x.p.oh)
    .map(x => Object.assign(x, { o: hoursOpenAt(x.p.oh, x.p, nowMs + x.s * 1000) }))
    .filter(x => x.o).sort((a, b) => a.s - b.s).slice(0, CZ_ALT_MAX)
    .map(x => Object.assign({}, x.p, { arrSt: { state: 'open', text: x.o.text, eta: x.o.eta } }));
}
// Kandidāti tajā pašā kategorijā ap galamērķi (bez paša galamērķa), ar darba laikiem
async function czAltCandidates(dest) {
  const c = { lat: dest.lat, lng: dest.lng };
  let places = null;
  const local = typeof placesLocal === 'function' ? await placesLocal(dest.cat, c).catch(() => null) : null;
  if (local) places = local.places;
  else {
    const net = await placesNet(dest.cat, c);
    places = net.p || [];
    if (places.some(p => p.osmType && !p.oh)) places = mergePlaceDetails(places, await fetchPlaceDetails(places).catch(() => []));
  }
  const same = p => (dest.osm && p.id && p.id[0].toUpperCase() + p.id.replace(/^\D+/, '') === dest.osm) || (Math.abs(p.lat - dest.lat) < 1e-4 && Math.abs(p.lng - dest.lng) < 1e-4);
  return places.filter(p => p.oh && !same(p)).sort((a, b) => a.d - b.d).slice(0, CZ_ALT_CAND);
}
async function czAltOpen() {
  const dest = typeof state !== 'undefined' && state.nav ? state.nav.dest : null;
  if (!dest || !dest.cat || !state.me || state.nav.active) return;
  const cat = PLACE_CATEGORIES.find(x => x.id === dest.cat);
  openPlaces();
  // Tas pats skaitītājs kā „Atrast tuvumā” (placeSeq): cita kategorija vai aizvērts logs (arī izvēlēta cita vieta — goToPlace aizver) —
  // vēlais rezultāts netiek rādīts. (Saraksta atvēršana maršruta priekšskatījumu aizver, tāpēc galamērķis te ir saglabātais `dest`.)
  const seq = ++placeSeq, live = () => seq === placeSeq && !state.nav.active && !$('placesSheet').hidden;
  lastPlacesRender = null; $('placesOpenOnly').hidden = true;   // minūtes pārzīmēšana nerāda veco sarakstu
  $('placesTitle').textContent = 'Atvērts ierodoties';
  $('placesBack').hidden = false; $('placeCats').hidden = true; $('placeResults').hidden = false; $('call112').hidden = true;
  $('placeList').textContent = ''; clearPlaceMarkers();
  $('placeStatus').textContent = 'Meklē atvērtas vietas…';
  let list = [];
  try {
    const cands = await czAltCandidates(dest);
    if (!live()) return;
    if (cands.length) list = czAltPick(cands, await czAltTable(state.me, cands), czOhNow());
  } catch {
    if (!live()) return;
    $('placeStatus').textContent = 'Atvērtas vietas šobrīd atrast neizdevās — pamēģini pēc brīža.';
    return;
  }
  if (!live()) return;
  $('placesTitle').textContent = cat ? cat.label : 'Atvērts ierodoties';
  $('placeStatus').textContent = list.length ? 'Atvērts ierodoties · tuvākās pēc brauciena laika' : 'Tuvumā nav vietu, kas ierodoties droši būtu atvērtas.';
  if (list.length) renderPlaces(list, dest.cat, { lat: dest.lat, lng: dest.lng }, true);
}
// Poga kartītes brīdinājumā (hours-dest.js czRouteHours) — tikai, ja galamērķa kategorija zināma
function czAltButton(box) {
  const dest = typeof state !== 'undefined' && state.nav ? state.nav.dest : null;
  if (!box || !dest || !dest.cat || typeof PLACE_CATEGORIES === 'undefined' || !PLACE_CATEGORIES.some(x => x.id === dest.cat)) return;
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'rh-alt link-btn'; b.textContent = 'Atrast atvērtu tuvumā';
  b.addEventListener('click', czAltOpen);
  box.appendChild(b);
}

if (typeof module !== 'undefined') module.exports = { czOpenFilter, czAltPick, CZ_OPEN_NOFILTER, CZ_ALT_MAX, CZ_ALT_CAND, CZ_OPEN_ONLY_KEY };
