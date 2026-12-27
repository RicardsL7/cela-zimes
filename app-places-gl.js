// Ceļa Zīmes — vietas tuvumā un vietas darbības (Zvanīt · Mājaslapa · Lietotne).
// B16 (audits 2): pārcelts no app-gl.js bez izmaiņām (tas pats globālais tvērums — klasisks skripts, ne modulis).
// Ielādējas PĒC app-gl.js un PIRMS app-start.js (kas izsauc init()): augšējā līmeņa kods šeit drīkst izmantot visu no
// app-gl.js; app-gl.js augšējā līmenī (ārpus funkcijām) šī faila nosaukumus izmantot nedrīkst. Pārbaude: tools/check-js.mjs.

// ---------- Vietas tuvumā (degviela, ēdiens, viesnīcas…) ----------
let placeMarkers = [], placeSeq = 0;
function clearPlaceMarkers() { for (const m of placeMarkers) m.remove(); placeMarkers = []; }
function openPlaces() {
  toggleSettings(false);
  tilePoiSnapshot = readTilePois();
  $('results').hidden = true;
  showPlaceCats();
  $('placesSheet').hidden = false;
}
// Kamēr saraksts atvērts, statusi ("aizveras pēc 12 min") atjaunojas katru minūti
setInterval(() => {
  if ($('placesSheet').hidden || $('placeResults').hidden || !lastPlacesRender) return;
  const { places, catId, c } = lastPlacesRender;
  renderPlaces(places, catId, c, false);
}, 60000);
function closePlaces() {
  $('placesSheet').hidden = true;
  placeSeq++;
  clearPlaceMarkers();
}
function showPlaceCats() {
  placeSeq++;
  clearPlaceMarkers();
  $('placesTitle').textContent = 'Kategorijas';
  $('placesBack').hidden = true;
  $('placeResults').hidden = true;
  $('placeCats').hidden = false;
}
function placeSub(p, st) {
  const bits = [navDist(p.d)];
  if (st && st.text) bits.push(st.text);
  if (p.addr) bits.push(p.addr);
  bits.push(...p.extra);
  return bits.join(' · ');
}
// Ātri (09.12.2026 — lietotājs nekad negaida ilgāk par dažām sekundēm):
//  1) nakts dati (places-local.js; pašlaik Latvijā) — uzreiz, arī ja Photon un Overpass neatbild; pie robežas fonā + tīkls;
//  2) telefona kešatmiņa (tā pati kategorija ~1 km rādiusā, ≤ 24 h) — uzreiz;
//  3) vietas, kas jau ir ielādētajā kartē (flīžu POI) — uzreiz, bez interneta;
//  4) tīkls (placesRace): Photon; ja tas 2 s neatbild vai kļūdās — uzreiz Overpass (rezerves serveris pēc 1,5 s);
//     kopā ne ilgāk par 6 s, tad skaidrs paziņojums; 5) fonā darba laiki pēc OSM id (tikai Photon rezultātiem).
const PLACES_MAX_AGE = 24 * 3600 * 1000;
function placesKey(catId, c) { return 'c2:' + catId + ':' + Math.round(c.lat / 0.01) + ':' + Math.round(c.lng / 0.01); }
function freshPlaces(list, c) {        // attālumi no tagadējās vietas (darba laika statusu renderPlaces rēķina pēc tagadējā laika)
  return resortPlaces(list, c.lat, c.lng).map(p => Object.assign(p,
    // F24: kešatmiņā (≤ 24 h) var būt saraksts no vecākas versijas — apraksta nosaukumu („EV charging type 2”) rāda kā kategoriju
    isGenericName(p.name, p.cat) ? { name: placeLabelOne(p.cat) } : {}));
}
// Otrais (plašākais) solis tikai, ja vēl ir laiks; tā kļūda nesabojā pirmā soļa rezultātu
const placesLeft = deadlineAt => deadlineAt - Date.now() - 100;
async function fetchPhotonPlaces(catId, c, signal, deadlineAt) {
  let places = null;
  for (const km of [5, 25]) {                      // ja tuvumā maz — meklē tālāk
    if (places && placesLeft(deadlineAt) < 800) break;
    let j;
    try { j = await fetchJson(buildPhotonPlacesUrl(catId, c.lat, c.lng, km, 25), { signal }, Math.max(300, placesLeft(deadlineAt))); }
    catch (e) { if (places) break; throw e; }
    places = parsePhotonPlaces(j.features, catId, c.lat, c.lng);
    if (places.length >= 5) break;
  }
  return places;
}
async function fetchOverpassPlaces(catId, c, deadlineAt) {
  let places = null;
  for (const r of PLACES_RADII_M) {
    if (places && placesLeft(deadlineAt) < 800) break;
    let data;
    try { data = await fetchOverpass(buildPlacesQuery(catId, c.lat, c.lng, r), Math.max(300, Math.min(PLACES_OVERPASS_MS, placesLeft(deadlineAt))), PLACES_OVERPASS_HEDGE_MS); }
    catch (e) { if (places) break; throw e; }
    places = parsePlaces(data.elements, catId, c.lat, c.lng);
    if (places.length >= 5) break;
  }
  return places;
}
// Tīkls: { p: vietas, via: 'photon' | 'overpass' } vai kļūda (code 'down' / 'timeout') — ne ilgāk par PLACES_DEADLINE_MS
function placesNet(catId, c) {
  return placesRace(({ signal, deadlineAt }) => fetchPhotonPlaces(catId, c, signal, deadlineAt),
    ({ deadlineAt }) => fetchOverpassPlaces(catId, c, deadlineAt));
}
// Kartes POI nolasa brīdī, kad atver "Atrast tuvumā" (tad karte rāda lietotāja apkārtni);
// vēlāk karte var būt attālināta citas kategorijas rezultātiem, tāpēc izmanto šo momentuzņēmumu.
let tilePoiSnapshot = null;
function readTilePois() {
  try {
    const st = map.getStyle();
    const src = st && Object.keys(st.sources).find(k => st.sources[k].type === 'vector');
    return src ? map.querySourceFeatures(src, { sourceLayer: 'poi' }).map(f => ({ properties: f.properties, geometry: f.geometry })) : [];
  } catch { return []; }
}
// Darba laiki pēc OSM id no OpenStreetMap API (~0,3 s, daudz stabilāk par Overpass);
// ja tas neatbild — Overpass. Atgriež elementus { type, id, tags }.
async function fetchPlaceDetails(places) {
  const ids = { node: [], way: [], relation: [] };
  for (const p of places) if (p.osmType && p.osmId) ids[p.osmType].push(p.osmId);
  try {
    const parts = await Promise.all(Object.entries(ids).filter(([, v]) => v.length).map(([t, v]) =>
      fetchJson(`https://api.openstreetmap.org/api/0.6/${t}s.json?${t}s=${v.join(',')}`, {}, 8000)));
    return parts.flatMap(j => j.elements || []);
  } catch {
    const q = buildPlaceDetailsQuery(places);
    if (!q) return [];
    return (await fetchOverpass(q, 20000)).elements || [];
  }
}
async function enrichPlaces(places, key, catId, c, seq) {
  if (!places.some(p => p.osmType && !p.det)) return;
  try {
    const els = await fetchPlaceDetails(places);
    const merged = mergePlaceDetails(places, els).map(p => Object.assign(p, { det: true }));
    cachePut('places', key, merged);
    if (seq !== placeSeq) return;
    $('placeStatus').textContent = placesStatusText(merged, c);
    renderPlaces(merged, catId, c, false);
  } catch { /* bez darba laikiem saraksts paliek kā ir */ }
}
function tilePlaces(catId, c) {
  if (!tilePoiSnapshot || !tilePoiSnapshot.length) tilePoiSnapshot = readTilePois();
  return parseTilePlaces(tilePoiSnapshot, catId, c.lat, c.lng);
}
function placesStatusText(places, c) {
  return places.length
    ? (state.me ? 'Tuvākās no tavas atrašanās vietas' : 'Tuvākās no kartes centra') + ' · dati: OpenStreetMap'
    : 'Tuvumā nekas netika atrasts.';
}
// ---------- Vietas darbības: Zvanīt · Mājaslapa · Lietotne ----------
const PLATFORM = /android/i.test(navigator.userAgent) ? 'android'
  : (/iphone|ipad|ipod/i.test(navigator.userAgent) || (/macintosh/i.test(navigator.userAgent) && navigator.maxTouchPoints > 1)) ? 'ios' : 'desktop';
const PA_ICON = {
  call: '<path d="M6.6 3.5 9 3l1.6 4.2-2 1.5a11 11 0 0 0 6.7 6.7l1.5-2L21 15l-.5 2.4a2 2 0 0 1-2 1.6A15.5 15.5 0 0 1 5 5.5a2 2 0 0 1 1.6-2Z" fill="currentColor"/>',
  web: '<circle cx="12" cy="12" r="8.6" fill="none" stroke="currentColor" stroke-width="1.9"/><path d="M3.6 12h16.8M12 3.4c2.6 2.4 3.6 5.4 3.6 8.6s-1 6.2-3.6 8.6c-2.6-2.4-3.6-5.4-3.6-8.6s1-6.2 3.6-8.6Z" fill="none" stroke="currentColor" stroke-width="1.7"/>',
  app: '<rect x="6.5" y="2.8" width="11" height="18.4" rx="2.6" fill="none" stroke="currentColor" stroke-width="1.9"/><path d="M12 7.4v6.4m-2.8-2.8L12 13.8l2.8-2.8" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/><path d="M10.4 18h3.2" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>',
};
function paLink(kind, href, text, title, ext) {
  const a = document.createElement('a');
  a.className = 'pa pa-' + kind; a.href = href; a.title = title;
  if (ext) { a.target = '_blank'; a.rel = 'noopener noreferrer external'; a.referrerPolicy = 'no-referrer'; }
  a.innerHTML = '<svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true">' + PA_ICON[kind] + '</svg><span></span>';
  a.querySelector('span').textContent = text;
  a.addEventListener('click', ev => ev.stopPropagation());
  return a;
}
// Atgriež pogu rindu vai null. Saites veidotas tikai no places.js pārbaudītām vērtībām (tel:+cipari, https://domēns).
function placeActionsEl(ct) {
  if (!ct) return null;
  const row = document.createElement('div');
  row.className = 'place-acts';
  if (ct.phone && /^tel:\+?\d{7,15}$/.test(ct.phone.tel)) row.append(paLink('call', ct.phone.tel, 'Zvanīt', 'Zvanīt ' + ct.phone.label, false));
  if (ct.web && /^https:\/\//.test(ct.web.url)) row.append(paLink('web', ct.web.url, ct.web.host, (ct.brandWeb ? 'Tīkla oficiālā mājaslapa: ' : 'Mājaslapa: ') + ct.web.host, true));
  const store = ct.app && ct.app[PLATFORM];
  if (store && /^https:\/\/(play\.google\.com|apps\.apple\.com)\//.test(store)) row.append(paLink('app', store, ct.app.name + ' lietotne', (PLATFORM === 'ios' ? 'App Store' : 'Google Play') + ': oficiālā ' + ct.app.name + ' lietotne', true));
  return row.childNodes.length ? row : null;
}
// Darba laika statuss (hours.js): krāsa + forma + teksts — ● atvērts, ◐ slēdzas drīz, ◔ drīz atvērs, ○ slēgts. Nezināms → nekā.
const PLACE_ST_SHAPE = { open: 'M6 1a5 5 0 1 1 0 10A5 5 0 1 1 6 1Z', closing: 'M6 1a5 5 0 0 1 0 10Z', opening: 'M6 6V1a5 5 0 0 1 5 5Z', closed: '' };
function placeStatusEl(st) {
  const em = document.createElement('span');
  em.className = 'pl-st st-' + st.state + (st.stale ? ' st-stale' : '');
  if (!st.stale) {
    const NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg'), ring = document.createElementNS(NS, 'circle');
    svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('width', '12'); svg.setAttribute('height', '12'); svg.setAttribute('viewBox', '0 0 12 12');
    ring.setAttribute('cx', '6'); ring.setAttribute('cy', '6'); ring.setAttribute('r', '5'); svg.appendChild(ring);
    if (PLACE_ST_SHAPE[st.state]) { const fill = document.createElementNS(NS, 'path'); fill.setAttribute('d', PLACE_ST_SHAPE[st.state]); svg.appendChild(fill); }
    em.appendChild(svg);
  }
  em.append(st.text);
  // Veci dati (check_date > 24 mēn.): bez krāsas un formas, bet ar skaidru norādi — arī ekrāna lasītājam
  if (st.stale && st.checked) { const chk = document.createElement('span'); chk.className = 'pl-chk'; chk.textContent = ` · pārbaudīts ${st.checked}`; em.appendChild(chk); }
  return em;
}
let lastPlacesRender = null, placesHoursWait = false;
function renderPlaces(places, catId, c, fit) {
  lastPlacesRender = { places, catId, c };
  // Bibliotēka vēl ielādējas (lazy.js) — kad gatava, saraksts tiek pārzīmēts ar statusiem (bez kartes pārvietošanas)
  if (!placesHoursWait && typeof hoursOnReady === 'function') placesHoursWait = hoursOnReady(() => {
    placesHoursWait = false;
    const r = lastPlacesRender;
    if (r && !$('placeResults').hidden) renderPlaces(r.places, r.catId, r.c, false);
  });
  const ul = $('placeList');
  ul.textContent = '';
  clearPlaceMarkers();
  const now = new Date(typeof hoursNow === 'function' ? hoursNow() : Date.now());    // preview: ?cz_now= (tools/build-preview.mjs)
  // Darba laiki 4. posms (hours-alt.js): alternatīvām — statuss ierodoties (p.arrSt); „Tikai atvērtās” — slēgtās paslēptas, nezināmās beigās
  const alt = places.some(p => p.arrSt), sts = places.map(p => p.arrSt || placeStatus(p, now));
  const ob = typeof czOpenOnlyButton === 'function' ? czOpenOnlyButton() : null;
  const noF = alt || CZ_OPEN_NOFILTER.has(catId);   // palīdzība, medicīna, stāvvietas, parki — bez filtra (hours-alt.js)
  if (ob) { ob.hidden = noF; ob.setAttribute('aria-pressed', String(czOpenOnly())); }
  const filt = !noF && ob && czOpenOnly() && typeof hoursLib === 'function' && hoursLib() ? czOpenFilter(sts, czOpenShowUnknown) : null;
  const order = filt ? filt.show : places.map((_, i) => i);
  for (const i of order) {
    const p = places[i], st = sts[i];
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'place-item';
    b.innerHTML = placeIconSvg(catId, 34) + '<span class="pl-text"><strong></strong><span class="pl-sub"></span></span><span class="pl-go">Braukt</span>';
    b.querySelector('strong').textContent = p.name;
    b.querySelector('.pl-sub').textContent = placeSub(p, null);
    if (st && st.eta) { const e = document.createElement('span'); e.className = 'pl-eta'; e.textContent = `Ieradīsies ${st.eta}`; b.querySelector('.pl-text').appendChild(e); }
    if (st) b.querySelector('.pl-text').appendChild(placeStatusEl(st));
    b.addEventListener('click', () => goToPlace(p));
    li.appendChild(b);
    const acts = placeActionsEl(p.ct);
    if (acts) { li.classList.add('has-acts'); li.appendChild(acts); }
    ul.appendChild(li);
    const el = document.createElement('button');
    el.type = 'button'; el.className = 'place-marker'; el.title = p.name + (st ? ' — ' + st.text : '');
    el.innerHTML = placeIconSvg(catId, 30);
    if (st && !st.stale) { const dot = document.createElement('span'); dot.classList.add('pm-dot', 'st-' + st.state); el.appendChild(dot); }
    el.addEventListener('click', ev => { ev.stopPropagation(); goToPlace(p); });
    placeMarkers.push(new maplibregl.Marker({ element: el }).setLngLat([p.lng, p.lat]).addTo(map));
  }
  if (filt) {
    const li = document.createElement('li');
    if (filt.unknown) {
      const m = document.createElement('button'); m.type = 'button'; m.className = 'link-btn pl-more';
      m.textContent = `+${filt.unknown} bez darba laika — rādīt`;
      m.addEventListener('click', () => { czOpenShowUnknown = true; renderPlaces(places, catId, c, false); });
      li.appendChild(m); ul.appendChild(li);
    } else if (!order.length && places.length) { li.className = 'empty'; li.textContent = 'Šobrīd tuvumā nekas nav atvērts.'; ul.appendChild(li); }
  }
  if (fit && places.length) {
    state.follow = false;
    const pts = order.slice(0, 8).map(i => [places[i].lng, places[i].lat]).concat([[c.lng, c.lat]]);   // tikai redzamās (filtrs)
    const lngs = pts.map(q => q[0]), lats = pts.map(q => q[1]);
    map.fitBounds([[Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]],
      { padding: czSheetPad($('placesSheet'), { top: 90, left: 40, right: 90 }), maxZoom: 16, pitch: 0, bearing: 0, duration: 800 });   // V4
  }
}
async function showPlaces(catId) {
  const cat = PLACE_CATEGORIES.find(c => c.id === catId);
  if (typeof czOpenShowUnknown !== 'undefined') czOpenShowUnknown = false;
  if ($('placesOpenOnly') && typeof CZ_OPEN_NOFILTER !== 'undefined') $('placesOpenOnly').hidden = CZ_OPEN_NOFILTER.has(catId);   // arī pirms saraksta
  const seq = ++placeSeq;
  clearPlaceMarkers();
  $('placesTitle').textContent = cat.label;
  $('placesBack').hidden = false;
  $('call112').hidden = catId !== 'crisis';                 // v133: emergency → big 112 button on top
  $('placeCats').hidden = true;
  $('placeResults').hidden = false;
  $('placeList').textContent = '';
  const c = state.me || { lat: map.getCenter().lat, lng: map.getCenter().lng };
  const key = placesKey(catId, c);

  // 1) Nakts dati (Latvijā) — uzreiz, bez ārējiem serveriem
  const local = await placesLocal(catId, c).catch(() => null);
  if (seq !== placeSeq) return;
  if (local) {
    let places = local.places.slice(0, 25);
    const tile = places.length ? [] : tilePlaces(catId, c).slice(0, 25);
    if (!places.length && tile.length) places = tile;
    $('placeStatus').textContent = placesStatusText(places, c);
    renderPlaces(places, catId, c, true);
    if (!local.edge) return;
    // Pie robežas: fonā arī tīkls (vietas otrpus robežas), apvieno pēc OSM id
    try {
      const net = await placesNet(catId, c);
      if (seq !== placeSeq || !net.p.length) return;
      const merged = placesMerge(local.places, net.p).slice(0, 25);
      $('placeStatus').textContent = placesStatusText(merged, c);
      renderPlaces(merged, catId, c, false);
    } catch { /* tīkls neatbild — paliek nakts dati */ }
    return;
  }

  // 2) Kešatmiņa
  const hit = await cacheGet('places', key, PLACES_MAX_AGE);
  if (seq !== placeSeq) return;
  if (hit) {
    const list = freshPlaces(hit, c).slice(0, 25);
    $('placeStatus').textContent = placesStatusText(list, c);
    renderPlaces(list, catId, c, true);
    return enrichPlaces(hit, key, catId, c, seq);     // ja saglabātajam sarakstam vēl nav darba laiku
  }

  // 3) Uzreiz no kartes
  const tile = tilePlaces(catId, c).slice(0, 25);
  if (tile.length) {
    $('placeStatus').textContent = 'Tuvākās kartē · meklē vēl…';
    renderPlaces(tile, catId, c, true);
  } else $('placeStatus').textContent = 'Meklē tuvumā…';

  // 4) Tīkls: Photon → (2 s) Overpass; ne ilgāk par PLACES_DEADLINE_MS
  let result;
  try { result = await placesNet(catId, c); }
  catch {
    if (seq !== placeSeq) return;
    if (tile.length) { $('placeStatus').textContent = 'Rādītas vietas no kartes (meklēšanas serveri šobrīd neatbild).'; return; }
    $('placeStatus').textContent = 'Vietu meklēšanas serveri šobrīd neatbild. ';
    const retry = document.createElement('button');
    retry.type = 'button'; retry.className = 'link-btn'; retry.textContent = 'Mēģināt vēlreiz';
    retry.addEventListener('click', () => showPlaces(catId));
    $('placeStatus').appendChild(retry);
    return;
  }
  let places = result.p.slice(0, 25);
  if (!places.length && tile.length) places = tile;     // tīklā nekas — paliek kartes vietas
  cachePut('places', key, places);
  if (seq !== placeSeq) return;
  $('placeStatus').textContent = placesStatusText(places, c);
  renderPlaces(places, catId, c, !tile.length);
  if (result.via !== 'photon' || !places.length) return;
  // Fonā: darba laiks (krāsainais punkts), maksa, vietu skaits
  await enrichPlaces(places, key, catId, c, seq);
}
function goToPlace(p) {
  closePlaces();
  const label = placeLabelOne(p.cat);
  // F24: ja nosaukums jau ir kategorija („Elektroauto uzlāde · Elektrum”), to otrreiz nerāda
  // Darba laiki 2. posms: darba laiks līdzi — maršruta kartīte vērtē ierašanās brīdi (hours-dest.js czRouteHours)
  selectDestination({ name: p.name, sub: [p.addr, p.name.startsWith(label) ? '' : label].filter(Boolean).join(', '), lat: p.lat, lng: p.lng, ct: p.ct || null,
    oh: p.oh ? p.oh : p.det ? '' : undefined, chk: p.chk || '', cat: p.cat, region: p.region, osm: p.osmType && p.osmId ? p.osmType[0].toUpperCase() + p.osmId : /^(node|way|relation)\d+$/.test(p.id || '') ? p.id[0].toUpperCase() + p.id.replace(/^\D+/, '') : '' });
}
function wirePlaces() {
  const icons = $('placesBtnIcons');
  for (const id of ['fuel', 'parking', 'food', 'coffee']) icons.insertAdjacentHTML('beforeend', placeIconSvg(id, 26));
  const ul = $('placeCats');
  for (const c of PLACE_CATEGORIES) {
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'place-cat';
    b.innerHTML = placeIconSvg(c.id, 34) + '<span></span><svg class="pc-chev" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="m9 6 6 6-6 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    b.querySelector('span').textContent = c.label;
    b.addEventListener('click', () => showPlaces(c.id));
    li.appendChild(b); ul.appendChild(li);
  }
  $('placesBtn').addEventListener('click', openPlaces);
  $('placesBack').addEventListener('click', showPlaceCats);
  $('closePlaces').addEventListener('click', closePlaces);
  if (typeof ridesInit === 'function') ridesInit();      // kopbraucieni (rides-ui.js)
}

// ---------- Galamērķa meklēšana (24.12.2026, search.js) — pārcelts šeit app-gl.js izmēra robežas dēļ (B16) ----------
// Kārtības centrs: lietotāja atrašanās vieta, ja nav — kartes centrs (tas pats, ko Photon saņem kā lat/lon)
function searchOrigin() { return state.me || (typeof map !== 'undefined' && map ? { lat: map.getCenter().lat, lng: map.getCenter().lng } : null); }
// Meklēšana 5: kategorijas rinda rezultātos („aptieka”, „degviela tuvumā” …) — atver „Atrast tuvumā” šajā kategorijā.
// Nosaukums no PLACE_CATEGORIES (tulkojas tāpat kā kategoriju sarakstā), apakšā „Atrast tuvumā”.
function placeCatResult(btn, catId) {
  btn.className = 'r-cat';
  btn.innerHTML = `<span class="r-ico">${placeIconSvg(catId, 20)}</span><strong></strong><span class="r-sub">Atrast tuvumā</span>`;
  btn.querySelector('strong').textContent = PLACE_CATEGORIES.find(c => c.id === catId).label;
  btn.addEventListener('click', () => { $('searchInput').blur(); openPlaces(); showPlaces(catId); });
}

// ---------- Maršruta kartīte: saraušana (pārcelts no app-gl.js — izmēra robeža B16) ----------
// 29.11.2026 (īpašnieks): maršruta kartīte aizsedz piedāvātos maršrutus — to var saraut (velkot rokturi uz leju vai
// pieskaroties), tad kartē redzami visi maršruti; izvēlas, pieskaroties līnijai / laikam, un velk atpakaļ uz augšu.
function setRouteCardCollapsed(on) {
  const card = $('routeCard'), grip = $('routeGrip');
  if (!card) return;
  card.classList.toggle('collapsed', !!on);
  if (grip) {
    grip.setAttribute('aria-expanded', String(!on));
    grip.title = on ? 'Parādīt maršruta informāciju' : 'Parādīt maršrutus kartē';
  }
  state.nav.cardCollapsed = !!on;
  requestAnimationFrame(() => fitRoute());
}
function installRouteCardGrip() {
  const card = $('routeCard'), grip = $('routeGrip');
  if (!card || !grip || grip._cz) return;
  grip._cz = true;
  let y0 = null, moved = 0;
  grip.addEventListener('pointerdown', e => { y0 = e.clientY; moved = 0; card.classList.add('dragging'); try { grip.setPointerCapture(e.pointerId); } catch { /* */ } });
  grip.addEventListener('pointermove', e => {
    if (y0 == null) return;
    moved = e.clientY - y0;
    card.style.transform = moved > 0 && !card.classList.contains('collapsed') ? `translateY(${Math.min(moved, 160)}px)` : '';
  });
  const end = () => {
    if (y0 == null) return;
    y0 = null; card.classList.remove('dragging'); card.style.transform = '';
    const col = card.classList.contains('collapsed');
    if (Math.abs(moved) < 8) setRouteCardCollapsed(!col);          // pieskāriens — pārslēdz
    else if (moved > 40 && !col) setRouteCardCollapsed(true);        // uz leju — saraut
    else if (moved < -40 && col) setRouteCardCollapsed(false);       // uz augšu — atvērt
  };
  grip.addEventListener('pointerup', end);
  grip.addEventListener('pointercancel', end);
  grip.addEventListener('keydown', e => { if (e.key === 'ArrowDown') setRouteCardCollapsed(true); else if (e.key === 'ArrowUp') setRouteCardCollapsed(false); });
  // Pele / pirksts — pointerup; tastatūra (Enter / atstarpe) — click bez pointer notikuma (detail === 0)
  grip.addEventListener('click', e => { if (e.detail === 0) setRouteCardCollapsed(!card.classList.contains('collapsed')); });
}
