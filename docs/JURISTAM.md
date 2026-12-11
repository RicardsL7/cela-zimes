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

## V3 — radaru un policijas brīdinājumi pa valstīm (Nr. 54, 11.12.2026)

Īpašnieks tabulu nosūta juristam; ieviešana netiek apturēta. Statuss un avoti katrai valstij — `data/countries.js`
(`legal.speedCameraAlerts`, `legal.policeAlerts`, `sources`, `quality: 'secondary'` — neoficiāls avots).

**Kā lietotne rīkojas:**
- Ziņojumi par policiju — tikai LV, LT, SE, NL, LU, CZ, ES (+ Kanāriju salas), GB, US, CA (likums pārbaudīts, aizlieguma nav).
  Visur citur (aizliegts, neskaidrs, nav pārbaudīts, nezināma valsts) — nerāda, nevar ziņot; serveris noraida (`police_not_allowed`).
- Radaru brīdinājumi — nerāda DE, FR, CH, LI (aizliegts) un NO, BE, IE, PL, PT, CY (neskaidrs); citur — kā līdz šim.
- Noteicošā ir valsts, kurā braucējs atrodas (GPS). ES statusu pārbauda ik pusgadu (DGT gatavo aizliegumu; nākamā — 06.2027).
- ES tiesas spriedums C-190/24 (16.06.2026) ļauj valstīm aizliegt noteiktu kontroļu pārraidīšanu — saraksts jāpārskata ik pusgadu.

**Jautājumi:**
1. Vai sekundāri avoti (autoklubi, prese) ir pietiekami „atļauts” statusam LT, NL, ES, GB, US, CA (policija) un radariem?
2. Vai lietotnes noteikumos jāpiemin, ka brīdinājumi atkarīgi no valsts un lietotājs pats atbild par vietējo likumu ievērošanu?
3. ASV / Kanādā / Austrālijā noteikumi atšķiras pa štatiem / provincēm — vai valsts līmeņa statuss ir pietiekams?
