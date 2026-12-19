# B1 pilottests — AI zīmju nolasīšana (tikai testa vide)

Mērķis: noskaidrot, vai **Gemini 3.1 Flash-Lite** vai **Claude Haiku 5.5** (abi caur Google Vertex AI ES galapunktu `eu`)
nolasa Latvijas stāvēšanas zīmes pietiekami droši. Mistral pagaidām izlaižam (īpašnieka lēmums 01.12.2026) — pievienosim tikai,
ja neviens no abiem neatbilst prasībām. Plāns: Claude Doc „B1 pilottests — AI zīmju nolasīšana”.

**Produkcija netiek aiztikta:** funkcija `b1-pilot` tiek izvietota tikai atsevišķā Supabase projektā `cela-zimes-test`;
lietotāju dati netiek izmantoti; lietotnē nekas nemainās.

## Faili

| Fails | Kas |
| --- | --- |
| `photos.json` | 31 atvērtais foto (Wikimedia Commons): avots, izgriezums, autors, licence |
| `SOURCES.md` | autori un licences (CC BY / CC BY-SA) |
| `truth.json` | pareizās atbildes (nolasītas ar aci) un 3 laiki lēmumam |
| `../supabase/functions/b1-pilot/` | Edge Function (`index.ts`) un vienotā instrukcija + JSON shēma (`prompt.json`) |
| `../tools/b1-prepare.js` | foto sagatavošana pārlūkā (izgriež, ≤ 1280 px, bez EXIF) |
| `../tools/b1-pilot-lib.mjs`, `../tools/b1-score.mjs` | lēmums ar `parking.js` un vērtējums |

## Kā notiek

1. **Īpašnieks** izveido bezmaksas Supabase projektu `cela-zimes-test` (Free, reģions — ES, piem. Frankfurt) un Google Cloud
   servisa konta atslēgu (instrukcija plānā). Atslēgas JSON saturu ieliek testa projektā: Edge Functions → Secrets →
   `B1_GOOGLE_SA_JSON`. Atslēgu nekad nesūta čatā.
2. **Claude** (ar īpašnieka atļauju, pārlūkā, tikai testa projektā):
   - SQL: privāta krātuve `insert into storage.buckets (id, name, public) values ('b1-pilot', 'b1-pilot', false);`
   - Edge Functions → izvieto `b1-pilot` (`index.ts` + `prompt.json`), „Verify JWT” ieslēgts;
   - Storage → `b1-pilot` → mape `in/` → `await b1Prepare({ proxy })` (no `tools/b1-prepare.js`) augšupielādē 31 atvērto foto.
     Paneļa CSP neļauj ielādēt upload.wikimedia.org, tāpēc uz šo brīdi izvieto `supabase/functions/b1-img` (atdod tikai Commons
     attēlus, Verify JWT izslēgts) un uzreiz pēc augšupielādes to izdzēš.
     **Pārbaude (audits Z13):** Edge Functions sarakstā `b1-img` NEDRĪKST būt. 15.12.2026 pārbaudīts — testa projektā izvietotas
     tikai `b1-pilot` un `b1-read`; `b1-img` nav. 16.12.2026 īpašnieks izdzēsa arī `b1-pilot` — paliek tikai `b1-read`. Kods paliek repozitorijā tikai sagatavošanas atkārtošanai.
3. **Īpašnieka foto** (~10): pievieno čatā → Claude samazina līdz ≤ 1280 px, noņem EXIF (arī GPS) un atdod failus `own01.jpg`…;
   īpašnieks tos ievelk mapē `in/`. Pareizās atbildes Claude pieliek `truth.json` (bez vietas un laika datiem).
4. Pārbaude bez AI (0 USD): Edge Functions → `b1-pilot` → Test → Add header ▾ → „Add secret key”, ķermenis `{"dry": true}`.
   Funkcija izvietota ar „Verify JWT” izslēgtu — piekļuvi pārbauda kods (tikai projekta servera atslēga).
5. Palaišana pa partijām (≤ 8 foto): `{"run": "r1", "from": 0, "count": 8}`, tad `"from": 8`, … (atbildē `next`).
   Rezultāti — atbildē un krātuvē `results/r1/`.
6. Vērtējums: `node tools/b1-score.mjs <atbilžu JSON faili vai mape>` → tabula. Tad uzlabo instrukciju vienu reizi
   (`prompt.json` → `version: "p2"`) un `{"run": "r2", …}`.
7. Pēc pilottesta: Google servisa konta atslēgu dzēš, testa projektu var pauzēt vai dzēst (īpašnieks).

## Prasības (no plāna)

Nepareizs „JĀ, drīkst” — **0**; zīmes atrastas ≥ 95 %; papildzīmes pareizi ≥ 90 %; „nevar noteikt”, kad var — ≤ 15 %;
izdomātas zīmes — 0; laiks (90. procentile) ≤ 6 s. Lēmumu pieņem kods (`parking.js`), nevis AI; ja kaut viena zīme ar
`confidence` < 0,8 vai nenolasāma papildzīme — „NEVAR DROŠI NOTEIKT”.

## Izmaksas

~41 foto × 2 palaišanas × 2 modeļi ≈ 164 pieprasījumi; ~1 300 ievades + ~400 izvades tokeni katrā → **≈ 0,10–0,15 USD** kopā
(ES cenas: Haiku 0,11 / 0,55 USD, Flash-Lite 0,275 / 1,65 USD par 1M tokenu). Supabase testa projekts — bez maksas (Free).
