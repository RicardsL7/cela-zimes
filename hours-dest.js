// Ceļa Zīmes — darba laiki, 2. posms (26.12.2026): statuss meklēšanas rezultātos un ierašanās brīdinājums maršruta kartītē.
// Vērtē tikai hours.js (hoursStatus / hoursArrival); šeit — kur ņemt darba laiku un kur to parādīt.
//
// Darba laiks galamērķim (bez jauniem pakalpojumiem):
//   • „Atrast tuvumā” vieta — jau ir (p.oh, p.chk);
//   • Nominatim rezultāts — extratags (tas pats pieprasījums, app-gl.js nominatimItem);
//   • datu valstī (Latvijā) — mūsu nakts dati pēc OSM ID: nosaukumu rinda dod kategoriju, kategorijas fails — birkas;
//   • ārpus datu valsts izvēlētam galamērķim — viens Overpass pieprasījums pēc OSM ID (bez lietotāja vietas), kešs 24 h,
//     bez tīkla — vecāks kešs (≤ 14 d.). Sarakstam Overpass nejautā (tikai izvēlētajam galamērķim).
// Saraksts: statuss „tagad” (ceļa laiks vēl nav zināms); kartīte: ierašanās brīdis (tagad + maršruta laiks ar sastrēgumiem).
// Nedrošs / nezināms → neko nerāda. Braucot kartīte nav redzama (V5: braucot nekā jauna).
// Klasisks skripts pēc places-local.js un app-places-gl.js; augšējā līmenī tikai konstantes un funkcijas.

const CZ_OH_DAY = 24 * 3600 * 1000, CZ_OH_OLD = 14 * CZ_OH_DAY, CZ_OH_OVP_MS = 8000;
const czOhNow = () => (typeof hoursNow === 'function' ? hoursNow() : Date.now());   // preview: ?cz_now= (tools/build-preview.mjs)
// 'N123' / 'W5' / 'R7' → OSM tips Overpass vaicājumam
const CZ_OH_TYPES = { N: 'node', W: 'way', R: 'relation' };
function czOhId(osm) { const m = /^([NWR])(\d{1,15})$/.exec(String(osm || '')); return m ? { type: CZ_OH_TYPES[m[1]], id: m[2] } : null; }
// OSM birkas → { oh, chk } (check_date:opening_hours precīzākais)
function czOhFromTags(t) { t = t || {}; return { oh: String(t.opening_hours || ''), chk: String(t['check_date:opening_hours'] || t.check_date || '') }; }
function czOhOverpassQuery(osm) { const x = czOhId(osm); return x ? `[out:json][timeout:10];\n${x.type}(${x.id});\nout tags;` : null; }
// Vai vietai darba laiks jau zināms (arī tukšs — „meklēts, nav”)
const czOhKnown = it => !!it && typeof it.oh === 'string';

// ---------- Datu valsts: nakts dati pēc OSM ID ----------
// rows — nosaukumu rindas [nosaukums, kategorija, lat, lon, OSM id, adrese] (places-local.js placesLocalNames). → { oh, chk } | null
async function czOhLocal(it, rows) {
  if (!it || !it.osm || typeof placesLocalIndex !== 'function') return null;
  const idx = await placesLocalIndex();
  if (!idx || !idx.country || !idx.sets) return null;
  const at = typeof czCountryAt === 'function' ? czCountryAt(it.lat, it.lng) : null;
  if (!at || at.code !== idx.country) return null;
  let cat = it.local ? it.cat : '', lat = it.lat, lng = it.lng;
  if (!cat && Array.isArray(rows)) { const r = rows.find(x => x[4] === it.osm); if (r) { cat = r[1]; lat = r[2]; lng = r[3]; } }
  if (!cat || !idx.sets[cat]) return null;
  const C = idx.cell || 0.25, key = Math.floor(lat / C) + '_' + Math.floor(lng / C);
  if (!idx.sets[cat].has(key)) return null;
  const f = await placesLocalFile(cat, key);
  const el = f && (f.elements || []).find(e => e && String(e.type || '')[0] && String(e.type)[0].toUpperCase() + e.id === it.osm);
  return el ? Object.assign(czOhFromTags(el.tags), { cat }) : null;   // kategorija — „Atrast atvērtu tuvumā” (hours-alt.js)
}
// Pievieno darba laiku meklēšanas rezultātiem no nakts datiem (ne vairāk kā 7 vietām, paralēli; tas pats fails — vienreiz, places-local.js
// placesLocalFile). Stāvvietas izlaiž: darba laiks tām gandrīz nekad nav (0,4 %), bet faili ir lielākie. → vai kaut kas mainījās
const CZ_OH_SKIP_CAT = new Set(['parking']);
async function czOhFillResults(items, rows) {
  const want = (items || []).slice(0, 7).filter(it => it && !it.placeCat && !it.addPlace && !czOhKnown(it) && it.osm);
  const cat = it => it.local ? it.cat : ((Array.isArray(rows) ? rows.find(x => x[4] === it.osm) : null) || [])[1];
  const got = await Promise.all(want.map(it => CZ_OH_SKIP_CAT.has(cat(it)) ? null : czOhLocal(it, rows).catch(() => null)));
  let changed = false;
  want.forEach((it, i) => { if (got[i]) { it.oh = got[i].oh; it.chk = got[i].chk; if (!it.cat) it.cat = got[i].cat; changed = changed || !!got[i].oh; } });
  return changed;
}

// ---------- Ārpus datu valsts: viens Overpass pieprasījums izvēlētajam galamērķim ----------
async function czOhOverpass(osm) {
  const q = czOhOverpassQuery(osm);
  if (!q || typeof fetchOverpass !== 'function' || typeof cachedJson !== 'function') return null;
  // Rezerves serverim — tikai, ja pirmais kļūdās (hedgeMs = viss laiks): galamērķa ID nesūta diviem serveriem bez vajadzības
  const load = () => fetchOverpass(q, CZ_OH_OVP_MS, CZ_OH_OVP_MS).then(j => {
    if (!j || !Array.isArray(j.elements) || /error|timed out/i.test(j.remark || '')) throw new Error('overpass');
    return czOhFromTags((j.elements[0] || {}).tags);
  });
  try { return await cachedJson('ohid', osm, CZ_OH_DAY, load); }
  catch { return typeof cacheGet === 'function' ? await cacheGet('ohid', osm, CZ_OH_OLD).catch(() => null) : null; }
}
// Galamērķim (state.nav.dest): ja darba laiks nav zināms — nakts dati vai Overpass; pēc tam kartīte pārzīmējas.
async function czOhDest(dest, rows) {
  if (!dest || czOhKnown(dest) || !czOhId(dest.osm)) return;
  let got = await czOhLocal(dest, rows).catch(() => null);
  if (!got) {
    // Overpass — tikai, ja droši zināms, ka vieta ir ĀRPUS datu valsts (valsts un nakts datu rādītājs zināmi); citādi nekā
    const idx = typeof placesLocalIndex === 'function' ? await placesLocalIndex().catch(() => null) : null;
    const at = typeof czCountryAt === 'function' ? czCountryAt(dest.lat, dest.lng) : null;
    if (!idx || !idx.country || !at || !at.code || at.code === idx.country) return;
    got = await czOhOverpass(dest.osm);
  }
  if (!got || czOhKnown(dest)) return;
  dest.oh = got.oh; dest.chk = got.chk; if (!dest.cat && got.cat) dest.cat = got.cat;
  if (got.oh && typeof state !== 'undefined' && state.nav && state.nav.dest === dest && state.nav.routeFor === dest && !state.nav.active && state.nav.route) czRouteHours(state.nav.route);
}

// ---------- Rādīšana ----------
// Meklēšanas rezultātu saraksts: statuss tagad zem adreses (tā pati rinda kā „Atrast tuvumā” — krāsa + forma + teksts)
function czResultHours(btn, it) {
  if (!btn || !it || !it.oh || typeof hoursStatus !== 'function' || typeof placeStatusEl !== 'function') return;
  const old = btn.querySelector('.pl-st');
  const st = hoursStatus(it.oh, it, czOhNow());
  if (old) old.remove();
  btn.classList.toggle('has-st', !!st);
  if (st) btn.appendChild(placeStatusEl(st));
}
// Pēc bibliotēkas ielādes vai nakts datiem — statusi esošajā sarakstā (bez pārzīmēšanas: fokuss un ritinājums paliek)
function czResultsHoursPaint(items) {
  const ul = typeof $ === 'function' ? $('results') : null;
  if (!ul || ul.hidden) return;
  for (const btn of ul.querySelectorAll('button[data-ri]')) czResultHours(btn, (items || [])[+btn.dataset.ri]);
}
let czOhResultsWait = false, czOhRouteWait = false;
function czResultsHoursLater(items) {
  if (czOhResultsWait || typeof hoursOnReady !== 'function') return;
  czOhResultsWait = hoursOnReady(() => { czOhResultsWait = false; if (typeof lastResults !== 'undefined') czResultsHoursPaint(lastResults); });
}
// Maršruta kartīte: ierašanās brīdinājums un „Braukt tik un tā” vietā „Sākt”, ja ierodoties slēgts.
//   • tikai, ja maršruts ir šim galamērķim (state.nav.routeFor) un sākums ir tava vieta (bez GPS maršruts ir no kartes centra — ETA nav jēgas);
//   • veci dati (check_date > 24 mēn.) — bez krāsas un formas, „Sākt” paliek, bet ar piezīmi „darba laiks pārbaudīts 2021” (kā sarakstā);
//   • #routeHours (role=status) vienmēr lapā; mainās tikai iekšējais saturs un tikai tad, ja teksts mainījies — ekrāna lasītājs
//     paziņo vienreiz, ne pēc katra sastrēgumu / alternatīvu pārrēķina;
//   • kamēr kartīte atvērta, pārrēķina reizi minūtē (tagad + ETA mainās arī stāvot).
let czOhRouteKey = '', czOhTick = null;
function czRouteHoursEval(route) {
  const dest = typeof state !== 'undefined' && state.nav ? state.nav.dest : null;
  if (!route || !dest || !dest.oh || state.nav.routeFor !== dest || state.nav.active || !state.nav.routeFromMe) return { a: null, dest };
  if (typeof hoursArrival !== 'function' || typeof routeEta !== 'function') return { a: null, dest };
  const now = czOhNow();
  return { a: hoursArrivalLabel(hoursArrival(dest.oh, dest, now, now + routeEta(route) * 1000)), dest };
}
// quiet — minūtes pārbaude: DOM mainās tikai, ja mainījusies nozīme (veids / slēgšana / atvēršana / veci dati), nevis tikai ierašanās minūte
function czRouteHours(route, quiet) {
  const box = typeof $ === 'function' ? $('routeHours') : null;
  if (!box) return;
  const { a, dest } = czRouteHoursEval(route);
  if (!a && dest && dest.oh && typeof hoursLib === 'function' && !hoursLib() && !czOhRouteWait && typeof hoursOnReady === 'function')
    czOhRouteWait = hoursOnReady(() => { czOhRouteWait = false; if (state.nav.route && !state.nav.active) czRouteHours(state.nav.route); });
  clearTimeout(czOhTick);
  if (dest && dest.oh && route && !state.nav.active) czOhTick = setTimeout(() => { if (state.nav.route === route && !state.nav.active && !$('routeCard').hidden) czRouteHours(route, true); }, 60000);
  const any = !!a && a.kind !== 'tight' && !a.stale;
  const go = $('startNav');
  if (go) { const sg = go.querySelector('.sn-go'), sx = go.querySelector('.sn-any'); if (sg && sx) { sg.hidden = any; sx.hidden = !any; } }
  // Ekrāna lasītājs: nozīmes atslēga bez ierašanās minūtes. Tā pati nozīme — minūtes pārbaudē nekā; pēc sastrēgumu / cita maršruta —
  // tikai teksts esošajā mezglā (tas pats „ieradīsies”, ko rāda kartīte augstāk), kaste netiek pārbūvēta
  const key = a ? [a.kind, a.sub, a.local, a.stale, a.checked, a.close, a.next].join('|') : '';
  if (key === czOhRouteKey && (!!box.firstChild === !!a)) {
    const sp = a && box.querySelector('.rh-main span');
    if (sp && !quiet && sp.textContent !== a.text) sp.textContent = a.text;
    return;
  }
  czOhRouteKey = key;
  box.textContent = '';
  if (!a) return;
  const card = document.createElement('div');
  card.className = 'rh-box st-' + (a.kind === 'tight' ? 'closing' : 'closed') + (a.stale ? ' st-stale' : '');
  const line = document.createElement('div');
  line.className = 'rh-main';
  if (!a.stale) line.insertAdjacentHTML('beforeend', '<svg aria-hidden="true" width="14" height="14" viewBox="0 0 12 12"><circle cx="6" cy="6" r="5"/>'
    + (a.kind === 'tight' ? '<path d="M6 1a5 5 0 0 1 0 10Z"/>' : '') + '</svg>');
  const t = document.createElement('span'); t.textContent = a.text; line.appendChild(t);
  card.appendChild(line);
  const extra = [a.sub, a.local ? 'vietējais laiks' : '', a.stale && a.checked ? `darba laiks pārbaudīts ${a.checked}` : ''].filter(Boolean);
  if (extra.length) {
    const sub = document.createElement('div');
    sub.className = 'rh-sub';
    // Katra daļa savā mezglā — tulkojums (i18n.js) atrod katru tekstu
    extra.forEach((x, i) => { if (i) sub.append(' · '); const sp = document.createElement('span'); sp.textContent = x; sub.appendChild(sp); });
    card.appendChild(sub);
  }
  if (!a.stale && typeof czAltButton === 'function') czAltButton(card);   // „Atrast atvērtu tuvumā” (hours-alt.js, 4. posms)
  box.appendChild(card);
}

// ---------- 3. posms (26.12.2026): navigācijas laikā (klusa rindiņa pie ierašanās laika) un ierodoties ----------
// Braucot: nekādu logu, skaņu vai pieskārienu (V5). Rindiņa mainās tikai kategorijas maiņā (hours.js hoursNavStep — histerēze);
// ekrāna lasītājam paziņo tikai stāvot (< 5 km/h), braucot — nē (tekstu var izlasīt joslā).
let czOhNavMem = null, czOhNavSay = '';
// Rindiņa redzama tikai kopā ar ierašanās laiku (karte pabīdīta → „Centrēt”, rindiņa paslēpta) — klase html.eta-hours-on paceļ spidometru
function czEtaHoursSync() {
  const el = typeof $ === 'function' ? $('etaHours') : null, box = el && $('etaBox');
  const on = !!el && !el.hidden && !!box && !box.hidden;
  if (typeof document !== 'undefined' && document.documentElement) document.documentElement.classList.toggle('eta-hours-on', on);
}
function czNavHoursReset() {
  czOhNavMem = null; czOhNavSay = '';
  const el = typeof $ === 'function' ? $('etaHours') : null, sr = typeof $ === 'function' ? $('etaHoursSr') : null;
  if (el) { el.hidden = true; el.textContent = ''; }
  if (sr) sr.textContent = '';
  czEtaHoursSync();
}
// Ekrāna lasītājam — tikai stāvot (ātrums zināms un < 5 km/h); braucot sakrāj un pasaka, kad apstājas. Katra daļa tulkota atsevišķi.
const czOhT = x => (typeof czT === 'function' ? czT(x) : x);
function czNavHoursSay() {
  const sr = $('etaHoursSr'), me = state.me;
  if (!sr || !czOhNavSay || !me || !Number.isFinite(me.speedKmh) || me.speedKmh >= 5) return;
  sr.textContent = czOhNavSay; czOhNavSay = '';
}
// timeLeftSec — atlikušais laiks (app-gl.js updateNav, ar sastrēgumiem kā kartītē)
function czNavHours(timeLeftSec) {
  const el = typeof $ === 'function' ? $('etaHours') : null, dest = typeof state !== 'undefined' && state.nav ? state.nav.dest : null;
  if (!el || !dest || !dest.oh || !state.nav.active || state.nav.arrived || typeof hoursNavStep !== 'function' || !Number.isFinite(+timeLeftSec)) return;
  if (typeof hoursLib === 'function' && !hoursLib()) return;          // bibliotēka vēl ielādējas — nākamajā punktā
  const now = czOhNow(), rr = state.nav.lastReroute ? Date.now() - state.nav.lastReroute : Infinity;   // vecums — tas pats pulkstenis (arī ar ?cz_now=)
  const evalAt = eta => hoursNavLabel(hoursArrival(dest.oh, dest, now, eta));
  const step = hoursNavStep(czOhNavMem, evalAt, now, now + timeLeftSec * 1000, rr);
  czOhNavMem = step.mem;
  if (step.changed) {
    const l = step.mem.shown, sr = $('etaHoursSr');
    el.textContent = '';
    el.hidden = !l;
    if (!l) { czOhNavSay = ''; if (sr) sr.textContent = ''; }
    else {
      el.className = 'eta-hours st-' + (l.kind === 'tight' ? 'closing' : 'closed') + (l.stale ? ' st-stale' : '');
      if (!l.stale) el.insertAdjacentHTML('beforeend', '<svg aria-hidden="true" width="12" height="12" viewBox="0 0 12 12"><circle cx="6" cy="6" r="5"/>'
        + (l.kind === 'tight' ? '<path d="M6 1a5 5 0 0 1 0 10Z"/>' : '') + '</svg>');
      // Redzamajā rindā tikai galvenais (viena rinda, šaurā joslā); „vietējais laiks” un vecie dati — ekrāna lasītājam
      const t = document.createElement('span'); t.textContent = l.text; el.appendChild(t);
      czOhNavSay = [czOhT(l.text), l.local ? czOhT('vietējais laiks') : '', l.stale && l.checked ? czOhT(`darba laiks pārbaudīts ${l.checked}`) : ''].filter(Boolean).join(' · ');
    }
    czEtaHoursSync();
  }
  czNavHoursSay();
}
// Ierodoties: piezīme „Esi klāt!” kartītē (nav-banner.js nbArrive) — { kind, text } vai null
function czArriveHours() {
  const dest = typeof state !== 'undefined' && state.nav ? state.nav.dest : null;
  return dest && dest.oh && typeof hoursArriveNote === 'function' ? hoursArriveNote(dest.oh, dest, czOhNow()) : null;
}

if (typeof module !== 'undefined') {
  module.exports = { czNavHours, czNavHoursReset, czEtaHoursSync, czArriveHours, czOhId, czOhFromTags, czOhOverpassQuery, czOhKnown, czOhLocal, czOhFillResults, czOhOverpass, czOhDest, CZ_OH_DAY, CZ_OH_OLD };
}
