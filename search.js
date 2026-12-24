// Ceļa Zīmes — galamērķa meklēšanas rezultātu kārtība (24.12.2026, meklēšanas tests: 156 vaicājumi).
// Photon savus rezultātus kārto pēc „svarīguma” visā pasaulē; tuvuma priekšroka (lat/lon) ir vāja — „Kult Kafe” no Rīgas
// augšā deva kafejnīcas Polijā, „Inchcape” — klinti Skotijā, „Hilton” no Londonas — ciemu. Šeit tās pašas atbildes
// pārkārto: vispirms vietas, kuru nosaukums atbilst VISIEM vaicājuma vārdiem, un starp tām — tuvākās lietotājam
// (atrašanās vieta, ja nav — kartes centrs). Nekādas „Latvija vienmēr augšā”: cilvēkam Londonā tuvās ir Londonā.
// Tīras funkcijas (bez DOM / tīkla) — testē tests/run.js un tests/search-eval.js ar saglabātām atbildēm.
// Klasisks skripts pirms app-gl.js; augšējā līmenī tikai konstantes un funkcijas.

const SEARCH_NEAR_KM = 50, SEARCH_REGION_KM = 300;   // tuvuma joslas: ≤ 50 km (pilsēta + apkārtne), ≤ 300 km (valsts / reģions)

// Salīdzināšanai: mazie burti, bez diakritikas (ā→a, ļ→l, ß→ss), pieturzīmes → atstarpe
function searchFold(s) {
  return String(s || '').toLowerCase().replace(/ß/g, 'ss').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}
function searchTokens(s) { const f = searchFold(s); return f ? f.split(' ') : []; }
// Vārda celms: latviešu galotnes (pavāri / pavāru, aptieka / aptiekas) — tikai vārdiem ≥ 5 burti, lai „doms” ≠ „doma”
function searchStem(t) { return t.length >= 5 ? t.replace(/(iem|am|em|im|um|as|es|is|us|os|a|e|i|u|s|o)$/, '') : t; }
// Vai vārdi atšķiras ne vairāk kā par vienu burtu (izlaists, lieks, cits vai divi samainīti) — „Akropolle” / „Akropole”
function searchEdit1(a, b) {
  if (a === b) return true;
  const la = a.length, lb = b.length;
  if (Math.abs(la - lb) > 1) return false;
  let i = 0;
  while (i < la && i < lb && a[i] === b[i]) i++;
  if (la === lb) return a.slice(i + 1) === b.slice(i + 1) || (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2));
  return la > lb ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1);
}
// Viena vaicājuma vārda atbilstība nosaukuma vārdam: 3 — vienāds, 2 — tā sākums vai tas pats celms (arī „Hypermarket” /
// „Hyper”), 1 — drukas kļūda (viens burts, vārdi ≥ 5 burti), 0 — nav. Skaitļi tikai vienādi (mājas numurs 22 ≠ 22A).
function searchTokMatch(qt, nt) {
  if (qt === nt) return 3;
  if (/^\d/.test(qt) || /^\d/.test(nt)) return 0;
  if (nt.startsWith(qt)) return 2;
  if (qt.length >= 5 && nt.length >= 5 && searchStem(qt) === searchStem(nt)) return 2;
  if (nt.length >= 4 && qt.startsWith(nt) && (qt.length - nt.length <= 2 || nt.length >= 5)) return 2;   // „Rīgas” / „Rīga”, „Hypermarket” / „Hyper”
  if (qt.length >= 5 && nt.length >= 5 && searchEdit1(qt, nt)) return 1;
  return 0;
}
// 2. punkts: vietas veida vārdi vaicājumā nav obligāti nosaukumā — „Hotel Bergs” OSM ir „Bergs”, „Benu aptieka” — „Benu”,
// „ARS poliklīnika” — „ARS Diagnostikas klīnika”. Ja vaicājumā ir arī citi vārdi, atbilstību vērtē pēc tiem (LV / EN / RU).
const SEARCH_GENERIC = new Set(['viesnica', 'viesnicas', 'hotel', 'hotels', 'hostel', 'гостиница', 'отель', 'restorans', 'restaurant', 'ресторан',
  'kafejnica', 'kafe', 'cafe', 'coffee', 'кафе', 'bars', 'bar', 'pub', 'krogs', 'бар', 'паб', 'aptieka', 'pharmacy', 'аптека',
  'poliklinika', 'klinika', 'clinic', 'поликлиника', 'клиника', 'slimnica', 'hospital', 'больница', 'veikals', 'shop', 'store', 'магазин',
  'muzejs', 'museum', 'музеи', 'teatris', 'theatre', 'theater', 'театр', 'stavvieta', 'parking', 'парковка']);
function searchCoreTokens(qt) { const c = qt.filter(t => !SEARCH_GENERIC.has(t)); return c.length ? c : qt; }
// Cik labi rezultāts atbilst vaicājumam:
//   5 — nosaukums tieši vaicājums; 4 — visi vārdi ir nosaukumā kā veseli vārdi; 3 — visi vārdi nosaukumā (sākums / celms);
//   2 — visi vārdi nosaukumā ar drukas kļūdu vai nosaukumā + adreses rindā („Kult Kafe Liepājas iela 3”); 1 — daļa; 0 — neviens.
// Nosaukumi: galvenais + citās valodās (it.alt — Nominatim namedetails: „Юрмала” → Jūrmala, „Домский собор” → Rīgas Doms)
// 3. punkts: vietas veida vārds skaitās atrasts, ja vietas veids tam atbilst („Hotel Bergs” → „Bergs”, tourism=hotel), citādi
// atbilstība ne augstāka par 3 — kafejnīca „Promenāde” Rīgā nav „Promenade Hotel” (Liepājā). Veids: Photon / Nominatim kind
// (osm_key=osm_value) vai mūsu nakts datu kategorija (cat).
const SEARCH_GENERIC_KIND = [
  [/^(viesnica|viesnicas|hotel|hotels|hostel|гостиница|отель)$/, /^tourism=(hotel|hostel|guest_house|motel|apartment)$|^hotel$/],
  [/^(restorans|restaurant|ресторан)$/, /^amenity=(restaurant|fast_food|food_court)$|^food$/],
  [/^(kafejnica|kafe|cafe|coffee|кафе)$/, /^amenity=(cafe|restaurant)$|^shop=coffee$|^(coffee|food)$/],
  [/^(bars|bar|pub|krogs|бар|паб)$/, /^amenity=(bar|pub|nightclub)$/],
  [/^(aptieka|pharmacy|аптека)$/, /^amenity=pharmacy$|^shop=chemist$|^pharmacy$/],
  [/^(poliklinika|klinika|clinic|поликлиника|клиника|slimnica|hospital|больница)$/, /^amenity=(clinic|hospital|doctors)$|^healthcare=|^medical$/],
  [/^(veikals|shop|store|магазин)$/, /^shop=|^(grocery|shopping)$/],
  [/^(muzejs|museum|музеи)$/, /^tourism=museum$|^amenity=arts_centre$/],
  [/^(teatris|theatre|theater|театр)$/, /^amenity=theatre$/],
  [/^(stavvieta|parking|парковка)$/, /^amenity=parking$|^parking$/],
];
function searchKindMatch(g, it) {
  const k = it.kind || it.cat || '';
  return !!k && SEARCH_GENERIC_KIND.some(([w, re]) => w.test(g) && re.test(k));
}
// Vaicājuma daļas — vienreiz katram vaicājumam (pārskats 24.12: nakts datos ~4 500 vietu Rīgā), ne vairāk kā 8 vārdi
const SEARCH_MAX_TOKENS = 8;
let searchQMemo = null;
function searchQuery(q) {
  if (searchQMemo && searchQMemo.q === q) return searchQMemo;
  const all = searchTokens(String(q || '').slice(0, 200)).slice(0, SEARCH_MAX_TOKENS), qt = searchCoreTokens(all);
  searchQMemo = { q, all, qt, full: all.slice().sort().join(' '), core: qt.slice().sort().join(' '),   // vārdu secība nav svarīga
    gen: qt.length < all.length ? all.filter(t => SEARCH_GENERIC.has(t)) : [] };
  return searchQMemo;
}
function searchMatchScore(q, it, nameToks) {
  const { all, qt, full, core, gen } = searchQuery(q);
  if (!all.length) return 0;
  const names = [it.name].concat(Array.isArray(it.alt) ? it.alt : []).filter(Boolean);
  const best = (q1, toks) => q1.map(t => toks.reduce((m, n) => Math.max(m, searchTokMatch(t, n)), 0));
  let s = 0;
  for (const nm of names) {
    const nt = nameToks && nm === it.name ? nameToks : searchTokens(nm), f = nt.slice().sort().join(' ');
    if (f && f === full) return 5;
    const genOk = gen.every(g => searchKindMatch(g, it) || nt.some(n => searchTokMatch(g, n) >= 2));
    const byName = best(qt, nt);
    let v = f && f === core ? 5 : byName.every(x => x === 3) ? 4 : byName.every(x => x >= 2) ? 3 : byName.every(x => x > 0) ? 2 : 0;
    if (!genOk) v = Math.min(v, 3);
    s = Math.max(s, v);
  }
  if (s) return s;
  const withSub = best(qt, searchTokens(it.name).concat(searchTokens(it.sub)));
  if (withSub.every(v => v > 0)) return 2;
  return withSub.some(v => v > 0) ? 1 : 0;
}
function searchDistKm(a, b) {
  const r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
  return 12742 * Math.asin(Math.min(1, Math.sqrt(x)));
}
function searchBand(origin, it) {
  if (!origin || !Number.isFinite(it.lat) || !Number.isFinite(it.lng)) return 1;
  const d = searchDistKm(origin, it);
  return d <= SEARCH_NEAR_KM ? 0 : d <= SEARCH_REGION_KM ? 1 : 2;
}
// Atbilstības grupa: 2 — visi vārdi kā veseli vārdi (≥ 4), 1 — visi vārdi daļēji (2–3), 0 — pārējie.
// „Pāvilosta” (pilsēta, 200 km) ir pirms „Pāvilostas iela” (Rīgā): tieša sakritība svarīgāka par tuvumu, bet starp
// vienlīdz labām — tuvākā („Hilton London Paddington” pirms ciema „Hilton” 90 km attālumā).
function searchGroup(s) { return s >= 4 ? 2 : s >= 2 ? 1 : 0; }
// 4. punkts: vietas veids (Photon osm_key=osm_value, Nominatim category=type). Slēgtas / tukšas telpas nerāda vispār
// („Coffee Inn” Tērbatas ielā — shop=vacant); teritorijas, būvlaukumi, pieturas un perons — zem īstajām vietām ar to pašu
// nosaukumu („Lidl” noliktavas teritorija zem Lidl veikaliem, „Elvi” būvlaukums zem veikaliem, „Alfa” pietura zem …).
const SEARCH_HIDE_KIND = /^(shop|amenity)=vacant$|^(disused|abandoned|was|demolished|razed|removed)(:[a-z_]+)?=/;
const SEARCH_MINOR_KIND = /^(landuse|construction|public_transport)=|^highway=(bus_stop|platform|proposed|construction)$|^railway=(platform|tram_stop)$/;
function searchKindWeight(it) { return SEARCH_MINOR_KIND.test(it.kind || '') ? 1 : 0; }
function searchHidden(it) { return SEARCH_HIDE_KIND.test(it.kind || ''); }
// Pārkārto (jauns masīvs, ievade netiek mainīta; slēgtās vietas izmestas). Kārtība:
//   1) atbilstības grupa;  2) tuvuma josla (≤ 50 km, ≤ 300 km, tālāk);  3) vietas veids (teritorijas / pieturas zem pārējām
//   tajā pašā joslā — „Viru Keskus” Tallinā ir tikai teritorija, tā paliek virs tirdzniecības centra Sillamäe);
//   4) atbilstības pakāpe;  5) servera secība (Photon svarīgums).
function searchRank(items, q, origin) {
  return (items || []).filter(it => !searchHidden(it)).map((it, i) => ({ it, i, s: searchMatchScore(q, it), b: searchBand(origin, it), w: searchKindWeight(it) }))
    .sort((x, y) => (searchGroup(y.s) - searchGroup(x.s)) || (x.b - y.b) || (x.w - y.w) || (y.s - x.s) || (x.i - y.i))
    .map(x => x.it);
}

// ---------- 2. punkts: Nominatim pēc „Meklēt” arī tad, ja Photon nedod labu tuvu atbildi ----------
// Agrāk Nominatim jautāja tikai tad, ja Photon atdeva tukšu sarakstu — bet Photon gandrīz vienmēr atdod KAUT KO (tālu vai citu),
// tāpēc 15 vaicājumos Nominatim atrastā vieta lietotājam netika parādīta (Hotel Bergs, Avalon, ARS, krieviski rakstīti …).
// Labs: visi vārdi nosaukumā (vai nosaukumā + adresē) ≤ 50 km no lietotāja. „Benu aptieka” — Photon dod tikai Benu Alūksnē
// (180 km), Nominatim — Benu Rīgā. Tālu galamērķi („Pāvilosta” no Rīgas) maksā vienu Nominatim pieprasījumu. Kirilica — vienmēr (Photon vārdus nesaista ar
// latviskajiem nosaukumiem; Nominatim namedetails — saista). Tikai pēc „Meklēt” (Nominatim noteikumi aizliedz autocomplete).
function searchHasCyrillic(q) { return /[\u0400-\u04ff]/.test(String(q || '')); }
function searchNeedsNominatim(q, items, origin) {
  if (searchCategory(q)) return false;   // Meklēšana 5: „аптека”, „degviela” — atbilde ir rinda „Atrast tuvumā”, ne vietas nosaukums
  if (searchHasCyrillic(q)) return true;
  return !(items || []).some(it => searchMatchScore(q, it) >= 2 && searchBand(origin, it) === 0);
}
// Apvieno (Photon pirmie, tad Nominatim); viena un tā pati vieta — vienreiz: tas pats OSM objekts vai tas pats nosaukums ≤ 150 m.
// Paliek pirmā versija, bet ar otras nosaukumiem citās valodās (alt) — „Юрмала” jāatrod arī tad, ja Photon deva to pašu vietu.
function searchMerge(a, b) {
  const out = [];
  for (const it of (a || []).concat(b || [])) {
    const f = searchFold(it.name);
    const j = out.findIndex(o => (it.osm && o.osm === it.osm) || (f && searchFold(o.name) === f && searchDistKm(o, it) <= 0.15));
    if (j < 0) { out.push(it); continue; }
    const alt = [...new Set([].concat(out[j].alt || [], it.alt || []))];
    if (alt.length > (out[j].alt || []).length) out[j] = Object.assign({}, out[j], { alt });
  }
  return out;
}

// ---------- 3. punkts: meklēšana mūsu nakts OSM datos (data/osm-places/names_*.json) ----------
// Vietas, kuras Photon neatdod starp 7 rezultātiem („3 pavāri” → „3 Pavāru restorāns”; „Akropolle”), bet kuras ir mūsu
// datos (kafejnīcas, ēdināšana, veikali, DUS, aptiekas, viesnīcas …). Tikai stingra atbilstība — visi vaicājuma vārdi
// nosaukumā (sākums / celms / viena burta kļūda), nekad virs tiešas Photon sakritības (kārtību nosaka searchRank).
// rows: [nosaukums, kategorija, lat, lon, OSM id, adrese] (tools/build-osm-places.mjs czPlaceNames).
const SEARCH_LOCAL_LIMIT = 5, SEARCH_LOCAL_WAIT_MS = 400;
// Ja nakts dati vēl nav ielādēti (pirmā meklēšana, lēns tīkls), serveru rezultātus negaida ilgāk par SEARCH_LOCAL_WAIT_MS
function searchLocalWait(p) { return Promise.race([p, new Promise(r => setTimeout(() => r(null), SEARCH_LOCAL_WAIT_MS))]); }
// Vaicājums < 3 burti (bez atstarpēm) — nemeklē (ar 2 burtiem atbilstu gandrīz viss). Nosaukuma vārdi tiek saglabāti rindā
// (r.t — atmiņā ielādētie faili), lai katrā meklēšanā tie nav jāsadala no jauna; vispirms ātrā pārbaude ar pirmo vaicājuma vārdu.
function searchLocal(q, rows, origin, limit = SEARCH_LOCAL_LIMIT) {
  const { qt } = searchQuery(q), out = [];
  if (!qt.length || qt.join('').length < 3) return out;
  for (const r of rows || []) {
    if (!r.t) Object.defineProperty(r, 't', { value: searchTokens(r[0]), enumerable: false });
    if (!r.t.some(n => searchTokMatch(qt[0], n) > 0)) continue;
    const it = { name: r[0], sub: r[5] || '', lat: r[2], lng: r[3], osm: r[4] || '', cat: r[1], local: true };
    const sc = searchMatchScore(q, { name: it.name, sub: '', cat: it.cat }, r.t);   // tikai nosaukums (adrese nevar „pabeigt” atbilstību)
    if (sc >= 2) out.push({ it, sc, d: origin ? searchDistKm(origin, it) : 0 });
  }
  return out.sort((a, b) => (b.sc - a.sc) || (a.d - b.d)).slice(0, limit).map(x => x.it);
}

// ---------- 5. punkts: kategorijas vārdi → rinda „Atrast tuvumā” ----------
// „aptieka”, „degviela”, „aptieka tuvumā”, „аптека” nav konkrētas vietas nosaukums — cilvēks meklē tuvāko. Photon / Nominatim
// tad atdod nejaušas vietas ar šādu nosaukumu (veikals „Degviela” Ogrē, mājas „aptieka 1”). Ja vaicājums ir TIKAI kategorijas
// vārdi (+ „tuvumā” u. tml.), saraksta augšā rinda, kas atver „Atrast tuvumā” šajā kategorijā; servera rezultāti — zem tās.
const SEARCH_CATEGORY_WORDS = {
  fuel: ['degviela', 'degvielas', 'dus', 'benzins', 'benzintanks', 'fuel', 'petrol', 'заправка', 'заправки', 'азс', 'бензин'],
  parking: ['stavvieta', 'stavvietas', 'autostavvieta', 'autostavvietas', 'parking', 'парковка', 'стоянка'],
  ev: ['uzlade', 'uzlades', 'elektroauto', 'charging', 'charger', 'зарядка'],
  food: ['ediens', 'restorans', 'restorani', 'food', 'restaurant', 'restaurants', 'еда', 'ресторан', 'рестораны'],
  coffee: ['kafija', 'kafejnica', 'kafejnicas', 'coffee', 'cafe', 'кофе', 'кафе'],
  grocery: ['partika', 'partikas', 'veikals', 'veikali', 'lielveikals', 'grocery', 'supermarket', 'продукты', 'магазин', 'супермаркет'],
  carwash: ['mazgatava', 'automazgatava', 'mazgatavas', 'carwash', 'wash', 'мойка', 'автомойка'],
  pharmacy: ['aptieka', 'aptiekas', 'pharmacy', 'аптека', 'аптеки'],
  medical: ['slimnica', 'poliklinika', 'arsts', 'traumpunkts', 'hospital', 'clinic', 'doctor', 'больница', 'поликлиника', 'врач', 'травмпункт'],
  hotel: ['viesnica', 'viesnicas', 'hotel', 'hotels', 'hostel', 'гостиница', 'отель', 'хостел'],
  shopping: ['iepirksanas', 'shopping', 'mall', 'торговыи'],
  park: ['parks', 'parki', 'park', 'парк'],
};
// Vārdi, kas kategorijas vaicājumu nepadara par vietas nosaukumu
const SEARCH_CATEGORY_FILLER = new Set(['tuvuma', 'tuvaka', 'tuvakais', 'tuvako', 'tuvakie', 'tuvakas', 'tuvu', 'near', 'nearby', 'nearest', 'closest', 'me',
  'рядом', 'ближаишая', 'ближаишии', 'ближаишее', 'поблизости', 'uzpildes', 'stacija', 'stacijas', 'station', 'car', 'centrs', 'centri', 'center', 'centre', 'центр']);
const SEARCH_CATEGORY_INDEX = (() => {
  const m = new Map();
  for (const [cat, words] of Object.entries(SEARCH_CATEGORY_WORDS)) for (const w of words) m.set(searchFold(w), cat);
  return m;
})();
// → kategorijas id (places.js PLACE_CATEGORIES) vai null
function searchCategory(q) {
  const t = searchTokens(q);
  if (!t.length || t.length > 4) return null;
  let cat = null;
  for (const w of t) {
    const c = SEARCH_CATEGORY_INDEX.get(w);
    if (c) { if (cat && cat !== c) return null; cat = c; continue; }
    if (!SEARCH_CATEGORY_FILLER.has(w)) return null;
  }
  return cat;
}

// ---------- Meklēšana, 2. slānis (24.12.2026): Overture — tikai tukšumu aizpildīšanai ----------
// Overture vietas (data/overture-places) pievieno TIKAI tad, ja serveri un OSM nakts dati nedod labu atbildi: neviena rezultāta
// ar visiem vārdiem kā veseliem vārdiem (≥ 4) ≤ 300 km, kas nav teritorija / pietura. Pārbaudīts ar 156 vaicājumiem: ja Overture
// vietas liek līdzvērtīgi pārējām, Rīgas uzņēmums „Liepaja” nonāk virs Liepājas pilsētas (6 vaicājumi pasliktinās).
function searchNeedsFill(q, items, origin) {
  return !(items || []).some(it => !it.placeCat && searchMatchScore(q, it) >= 4 && searchBand(origin, it) <= 1 && !searchKindWeight(it));
}
// rows — OSM nosaukumu rindas (places-local.js placesLocalNames), rows.ov — Overture rindas tajās pašās šūnās
function searchAddLocal(items, q, rows, origin) {
  let out = rows && rows.length ? searchMerge(items, searchLocal(q, rows, origin)) : items;
  const ov = rows && rows.ov;
  if (ov && ov.length && searchNeedsFill(q, out, origin))
    out = searchMerge(out, searchLocal(q, ov, origin).map(it => Object.assign(it, { kind: it.cat, src: 'overture' })));
  return out;
}

// ---------- Meklēšanas 3. slānis (24.12.2026): kategorijas rinda augšā, „Pievienot vietu” apakšā ----------
// → { items, down }: kategorijas vaicājumam — rinda „Atrast tuvumā” augšā (arī serveriem neatbildot, down = null);
// canAdd (user-places.js ielādēts) un vaicājums ≥ 3 burti, serveri atbildēja — rinda „Pievienot vietu” saraksta beigās.
function searchExtras(items, q, down, canAdd) {
  const cat = searchCategory(q);
  let out = cat ? [{ placeCat: cat }].concat(items || []) : (items || []);
  if (canAdd && !down && searchTokens(q).join('').length >= 3) out = out.concat([{ addPlace: String(q).trim().slice(0, 80), only: !out.length }]);
  return { items: out, down: cat ? null : down };
}

if (typeof module !== 'undefined') {
  module.exports = { SEARCH_NEAR_KM, SEARCH_REGION_KM, searchFold, searchTokens, searchStem, searchTokMatch, searchMatchScore, searchDistKm,
    searchBand, searchGroup, searchRank, SEARCH_GENERIC, searchCoreTokens, searchHasCyrillic, searchNeedsNominatim, searchMerge, searchEdit1, SEARCH_LOCAL_LIMIT, SEARCH_LOCAL_WAIT_MS, searchLocalWait, searchLocal, SEARCH_GENERIC_KIND, searchKindMatch, SEARCH_MAX_TOKENS, searchQuery,
    SEARCH_HIDE_KIND, SEARCH_MINOR_KIND, searchKindWeight, searchHidden, SEARCH_CATEGORY_WORDS, SEARCH_CATEGORY_FILLER, searchCategory,
    searchNeedsFill, searchAddLocal, searchExtras };
}
