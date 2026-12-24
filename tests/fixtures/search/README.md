# Meklēšanas testa saglabātās atbildes (24.12.2026)

156 vaicājumi un servera atbildes, ko izmanto `tests/search-eval.js` (un `tests/run.js` testi „Meklēšana N”) — bez tīkla.

- `queries.json` — vaicājums, kategorija, pilsēta, kārtības centrs (`origin`: Rīga visiem Latvijas vaicājumiem; Londona,
  Berlīne, Tallina vai Varšava 22 ārzemju vaicājumiem) un sagaidāmais rezultāts:
  - `toks` — vārdi, kam jābūt nosaukumā (bez diakritikas, `a+b` — abi), vai `ADDR:iela nr`; `c` un `km` — kur tam jābūt;
  - `kinds` / `notKinds` — pieļaujamie / nepieļaujamie OSM veidi (`shop`, `amenity=fuel` …), piemēram, „Lidl” — veikals,
    nevis noliktavas teritorija;
  - `near` + `km` — ārzemju vaicājumi: augšā jābūt vietai ≤ 60 km no lietotāja.
- `photon.json` — `photon.komoot.io/api/?q=…&limit=7&lat=…&lon=…&lang=default` atbildes (kā lietotnē rakstot);
- `nominatim.json` — `nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&namedetails=1&limit=6&accept-language=lv&viewbox=…&bounded=0`
  atbildes (kā lietotnē pēc „Meklēt”; ≤ 1 pieprasījums sekundē).

- `names-riga.json` — mūsu nakts datu nosaukumu rādītājs (`node tools/build-osm-places.mjs --names-only`, OSM 23.12.2026)
  3 × 3 šūnās ap Rīgu — tas, ko lietotne ielādē Rīgā (Meklēšana 3).

Atbildes saņemtas 24.12.2026 un saīsinātas līdz laukiem, ko izmanto lietotne. Dati: © OpenStreetMap līdzautori, ODbL 1.0.
