# Jautājumi un teksti juristam

Saraksts ar lietām, kas jāparāda juristam, pirms tās nonāk produkcijas juridiskajos tekstos (privātuma politika, noteikumi).
Juridiskos tekstus (`privacy*.html`, `terms*.html`) bez īpašnieka atļaujas nemaina.

## A4 — jautājums par ziņojumu pēc brauciena (Nr. 50, 10.12.2026)

**Teikums privātuma politikai (melnraksts, LV — EN / RU pēc apstiprināšanas):**
> Garāmbraukšanas atzīme: kad pabrauc garām cita lietotāja ziņojumam (policija, radars, sastrēgums, avārija, šķērslis),
> serveris līdz 2 stundām saglabā, ka tu tam pabrauci garām — ziņojums, laiks, ātrums un braukšanas virziens (bez atrašanās
> vietas), lai pēc brauciena (kad stāvi) varētu pajautāt, vai notikums vēl bija tur. Ja atbildi, ātrums un virziens tiek
> saglabāti kopā ar atbildi (kā līdz šim). Pamats — leģitīmās intereses (ziņojumu precizitāte, krāpšanas novēršana).

**Jautājumi:**
1. Vai teikums ir pietiekams (vieta politikā: 3. punkts „Kādus datus apstrādājam”, glabāšana — 8. punkts)?
2. Vai jautāt tikai pēc brauciena (stāv ≥ 2 min vai navigācija pabeigta) pietiek attiecībā uz noteikumiem par telefona
   lietošanu, vadot transportlīdzekli (Latvijā un citur)? Robežas ir valstu datos (`data/countries.js` → `reportAsk`), tās
   var mainīt pa valstīm.

## A6 — monētu krāpšanas aizsardzība (Nr. 51, 10.12.2026)

**Teikums privātuma politikai (melnraksts, LV — EN / RU pēc apstiprināšanas):**
> Lai novērstu monētu krāpšanu, kad saņem monētas par atbildi uz cita lietotāja ziņojumu, serveris 7 dienas saglabā, ka tu
> atbildēji uz šī lietotāja ziņojumu (tu, ziņojuma autors, ziņojums un laiks — bez atrašanās vietas). Monētas par atbildēm
> un autora bonuss tiek doti tikai kontiem, kas izveidoti vismaz pirms 7 dienām. Pamats — leģitīmās intereses (krāpšanas
> novēršana).

**Jautājumi:**
1. Vai teikums pietiekams (3. punkts — dati, 8. punkts — glabāšana 7 dienas; 5. punkts — monētas)?
2. Vai noteikumos (monētas) jāpiemin, ka jauniem kontiem (< 7 dienas) un vairāk nekā 3 reizes nedēļā par viena lietotāja
   ziņojumiem monētas netiek dotas?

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

## V10 — veikala laika josla pēc atrašanās vietas (14.12.2026)

Īpašnieks LV tekstu apstiprināja 14.12.2026; EN / RU — tulkojums. Ielikts versijā **2026-12-05** (PR #7), 5. punktā un
10. punkta ierakstā. Kods — PR #35 (servera migrācija Nr. 55): josla vairs netiek ņemta no ierīces iestatījuma, to nosaka
serveris pēc aptuvenās vietas (~1 km), lai lietotājs nevarētu izvēlēties citu joslu un redzēt / pirkt rītdienas piedāvājumu agrāk.

**Teksts (5. punkts, LV):**
> laika josla — to nosaka serveris pēc tavas aptuvenās atrašanās vietas (~1 km), atverot veikalu vai apstiprinot ziņojumus,
> un maina ne biežāk kā reizi 7 dienās (lai „šodiena” un dienas piedāvājums veikalā mainītos tavā pusnaktī); bez konta šī
> vieta netiek saglabāta

**10. punkts (pievienots 2026-12-05 ierakstam):** „veikala laika josla — pēc aptuvenās atrašanās vietas, nevis ierīces iestatījuma (5. punkts)”.

**Jautājumi:**
1. Vai aptuvenās vietas (~1 km) nosūtīšana, atverot veikalu, ir pietiekami aprakstīta 5. punktā (pamatojums — līgums un
   leģitīmās intereses: godīgs dienas piedāvājums visiem), vai to jāmin arī 2. punktā („Lietošana bez konta”)?
2. Saglabāta tiek tikai laika josla (ne vieta) — vai tas jāpasaka tekstā skaidrāk?

## V3 — radaru un policijas brīdinājumi pa valstīm (Nr. 54, 11.12.2026)

Īpašnieks tabulu nosūta juristam; ieviešana netiek apturēta. Statuss un avoti katrai valstij — `data/countries.js`
(`legal.speedCameraAlerts`, `legal.policeAlerts`, `sources`, `quality: 'secondary'` — neoficiāls avots).

**Kā lietotne rīkojas:**
- Ziņojumi par policiju — tikai LV, LT, SE, NL, LU, CZ, ES (+ Kanāriju salas), GB, US, CA (likums pārbaudīts, aizlieguma nav).
  Visur citur (aizliegts, neskaidrs, nav pārbaudīts, nezināma valsts) — nerāda, nevar ziņot; serveris noraida (`police_not_allowed`).
- Radaru brīdinājumi — nerāda DE, FR, CH, LI (aizliegts) un NO, BE, IE, PL, PT, CY (neskaidrs); citur — kā līdz šim.
- Igaunija (22.12.2026, audits 21.12 Nr. 6): radari — „atļauts” (LS § 73 lg 8 aizliedz tikai detektorus; no 01.08.2026 policijai
  pirms mobilajām kamerām jāliek brīdinājuma zīmes); policija — nepārbaudīta, nerāda. Turcija, Krievija, Baltkrievija — nav datos.
- Noteicošā ir valsts, kurā braucējs atrodas (GPS). ES statusu pārbauda ik pusgadu (DGT gatavo aizliegumu; nākamā — 06.2027).
- ES tiesas spriedums C-190/24 (16.06.2026) ļauj valstīm aizliegt noteiktu kontroļu pārraidīšanu — saraksts jāpārskata ik pusgadu.

**Jautājumi:**
1. Vai sekundāri avoti (autoklubi, prese) ir pietiekami „atļauts” statusam LT, NL, ES, GB, US, CA (policija) un radariem?
2. Vai lietotnes noteikumos jāpiemin, ka brīdinājumi atkarīgi no valsts un lietotājs pats atbild par vietējo likumu ievērošanu?
3. ASV / Kanādā / Austrālijā noteikumi atšķiras pa štatiem / provincēm — vai valsts līmeņa statuss ir pietiekams?
