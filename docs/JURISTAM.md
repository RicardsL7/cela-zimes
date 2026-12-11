# Jautājumi un teksti juristam

Saraksts ar lietām, kas jāparāda juristam, pirms tās nonāk produkcijas juridiskajos tekstos (privātuma politika, noteikumi).
Juridiskos tekstus (`privacy*.html`, `terms*.html`) bez īpašnieka atļaujas nemaina.

## V7 — atrašanās vieta ārējiem pakalpojumiem (11.12.2026)

Īpašnieks LV tekstu apstiprināja 11.12.2026; EN / RU — tulkojums. Ielikts privātuma politikas versijā **2026-12-05**
(PR #7, vēl nav publicēta), 2. punktā un 10. punkta ierakstā. Paziņojums lietotājiem — bez jaunas piekrišanas (dati tiek samazināti).

**Kas mainās kodā:** „Atrast tuvumā” (Photon, Overpass) un „Vai drīkstu šeit stāvēt?” (Overpass, Mapillary) ārējie pakalpojumi
saņem tikai aptuvenu vietu — punkts piesaistīts ~100 m režģim (agrāk ~1 m / ~0,1 m). Precīzo atlasi dara ierīce;
stāvēšanas atbilde paliek tā pati (testi ar Rīgas OSM datiem).

**Teksts (2. punkts, LV):**
> „Atrast tuvumā” — Photon saņem izvēlēto kategoriju un tavu aptuveno vietu (noapaļotu līdz ~100 m);
>
> ceļa zīmes — Mapillary (Meta), saņem redzamo kartes apgabalu (kad karte seko tev, — apgabalu ap tavu atrašanās vietu),
> bet „Vai drīkstu šeit stāvēt?” — apgabalu ap pārbaudāmo vietu, noapaļotu līdz ~100 m;
>
> ielu dati, vietas un darba laiki — Overpass (…) un OpenStreetMap API, saņem redzamo kartes apgabalu (kad karte seko tev,
> tas ir apgabals ap tavu atrašanās vietu); „Atrast tuvumā” un „Vai drīkstu šeit stāvēt?” — tavu aptuveno vietu (noapaļotu līdz
> ~100 m); navigācijā — maršruta līniju tā pirmajos un pēdējos 3 km (garākam maršrutam) vai visu (līdz 12 km), lai atrastu
> barjeras un slēgtus ceļus;

**10. punkts (pievienots 2026-12-05 ierakstam):**
> dati tiek samazināti: „Atrast tuvumā” un „Vai drīkstu šeit stāvēt?” ārējie pakalpojumi saņem tikai aptuvenu vietu (~100 m);
> precizēts, ka kartes apgabals, kad karte seko tev, ir ap tavu vietu, un ka navigācija pārbauda maršruta līniju (2. punkts).

**Jautājumi:**
1. Vai pietiek ar paziņojumu bez jaunas piekrišanas (dati tiek samazināti, nolūki nemainās)?
2. Vai precīzā maršruta sākuma / galamērķa un maršruta līnijas nosūtīšana (OSRM, Overpass) ir pietiekami aprakstīta un
   pamatota ar līguma izpildi (lietotājs pats plāno maršrutu)?
3. (Atrisināts 11.12.2026: tekstā lietots precīzs pogas nosaukums „Vai drīkstu šeit stāvēt?” / “Can I park here?” /
   «Можно ли здесь стоять?», kā lietotnē — īpašnieka norāde.)
