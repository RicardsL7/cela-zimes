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

## V8 — publiska privātuma politika un Cloudflare (11.12.2026)

Īpašnieks LV tekstu apstiprināja 11.12.2026; EN / RU — tulkojums. Ielikts versijā **2026-12-05** (PR #7), 7. punktā un
10. punkta ierakstā. Politika un noteikumi būs publiski (Cloudflare Access „Bypass” tikai juridiskajām lapām,
`docs/PUBLISKAS-LAPAS.md`) — pēc PR #7 apvienošanas.

**Teksts (7. punkts, LV):**
> **Cloudflare** (ASV) — visa growlab.cc satiksme iet caur Cloudflare tīklu (aizsardzība pret uzbrukumiem un ātrāka piegāde):
> Cloudflare saņem IP adresi, pieprasīto adresi un pārlūka tehniskos datus; pārbaude, ka neesi robots (3. punkts); kamēr
> lietotne ir testēšanā, to var atvērt tikai testētāji (Cloudflare Access) — testētājs ievada e-pastu un saņem vienreizēju kodu,
> Cloudflare reģistrē e-pastu, IP adresi un pieteikšanās laiku un saglabā sīkdatni, kas atceras pieteikšanos. Privātuma politika
> un lietošanas noteikumi ir pieejami visiem bez pieteikšanās. Cloudflare darbojas kā apstrādātājs, saskaņā ar ES un ASV datu
> privātuma regulējumu. Pamatojums — leģitīmās intereses: droša vietne un piekļuve testa versijai tikai testētājiem.

**10. punkts (pievienots 2026-12-05 ierakstam):** „aprakstīts Cloudflare tīkls un testētāju pieeja (Cloudflare Access) (7. punkts)”.

**Jautājumi:**
1. **Cloudflare DPA:** tekstā Cloudflare ir „apstrādātājs”. Jāpārbauda, vai īpašnieka Cloudflare kontā datu apstrādes
   līgums (Cloudflare Data Processing Addendum) ir spēkā — Cloudflare to iekļauj pakalpojuma noteikumos, bet juristam
   jāapstiprina, ka tas der (un vai vajag to pieņemt / saglabāt atsevišķi).
2. Vai testētāju e-pasta un IP reģistrēšanai (Access) pietiek ar leģitīmajām interesēm un šo aprakstu, vai testētājiem
   vajag atsevišķu paziņojumu pirms pieteikšanās (Access PIN lapā)?
3. Vai Access sīkdatne (pieteikšanās atcerēšanās) ir „stingri nepieciešama” un neprasa piekrišanu?
