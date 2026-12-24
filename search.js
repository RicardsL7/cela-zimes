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
// Viena vaicājuma vārda atbilstība nosaukuma vārdam: 3 — vienāds, 2 — tā sākums vai tas pats celms, 0 — nav.
// Skaitļi tikai vienādi (mājas numurs 22 ≠ 22A).
function searchTokMatch(qt, nt) {
  if (qt === nt) return 3;
  if (/^\d/.test(qt)) return 0;
  if (nt.startsWith(qt)) return 2;
  if (qt.length >= 5 && nt.length >= 5 && searchStem(qt) === searchStem(nt)) return 2;
  return 0;
}
// Cik labi rezultāts atbilst vaicājumam:
//   5 — nosaukums tieši vaicājums; 4 — visi vārdi ir nosaukumā kā veseli vārdi; 3 — visi vārdi nosaukumā (sākums / celms);
//   2 — visi vārdi nosaukumā + adreses rindā („Kult Kafe Liepājas iela 3”); 1 — daļa vārdu; 0 — neviens.
function searchMatchScore(q, it) {
  const qt = searchTokens(q);
  if (!qt.length) return 0;
  const nameF = searchFold(it.name);
  if (nameF && nameF === qt.join(' ')) return 5;
  const nt = searchTokens(it.name), st = nt.concat(searchTokens(it.sub));
  const best = toks => qt.map(t => toks.reduce((m, n) => Math.max(m, searchTokMatch(t, n)), 0));
  const byName = best(nt);
  if (byName.every(v => v === 3)) return 4;
  if (byName.every(v => v > 0)) return 3;
  const withSub = best(st);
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
// Pārkārto (jauns masīvs, ievade netiek mainīta). Kārtība:
//   1) atbilstības grupa;  2) tuvuma josla (≤ 50 km, ≤ 300 km, tālāk);  3) atbilstības pakāpe;
//   4) servera secība (Photon svarīgums) — tāpēc vienlīdzīgas vietas paliek tā, kā serveris tās deva.
function searchRank(items, q, origin) {
  return (items || []).map((it, i) => ({ it, i, s: searchMatchScore(q, it), b: searchBand(origin, it) }))
    .sort((x, y) => (searchGroup(y.s) - searchGroup(x.s)) || (x.b - y.b) || (y.s - x.s) || (x.i - y.i))
    .map(x => x.it);
}

if (typeof module !== 'undefined') {
  module.exports = { SEARCH_NEAR_KM, SEARCH_REGION_KM, searchFold, searchTokens, searchStem, searchTokMatch, searchMatchScore, searchDistKm,
    searchBand, searchGroup, searchRank };
}
