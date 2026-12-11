# Ārējā uzraudzība (UptimeRobot) — audits V12

**Kāpēc:** GitHub Actions „Uzraudzība“ (`.github/workflows/monitor.yml`, `23 * * * *`) reāli palaiž ne ik stundu, bet ik ~10 h
(22.11.–09.12.: min 5,2 h, max 26 h; 10.12. 09:49 → nākamā pēc > 14 h). GitHub ieplānotos darbus aizkavē un izlaiž, un ar koda
izmaiņām to nevar salabot. Tāpēc galvenā uzraudzība — **UptimeRobot** (bezmaksas, pārbauda ik 5 min, sūta e-pastu).
GitHub darbs paliek kā rezerve.

Kontu reģistrē **īpašnieks pats** (Claude neko nereģistrē). Slepenas atslēgas nav vajadzīgas — tikai publiskā atslēga, kas
jau ir `rides-config.js` un ko redz katrs pārlūks. Atbildē nav datu — tikai „strādā / nestrādā“.

**Stāvoklis:** abi monitori izveidoti 11.12.2026 (īpašnieks), abi „Up”; e-pasta brīdinājumi ieslēgti.

## 1. monitors — serveris un vecu datu tīrīšana (obligāts)

UptimeRobot → **+ New monitor**:

| Lauks | Vērtība |
|---|---|
| Monitor type | **Keyword** |
| Friendly name | `Ceļa Zīmes serveris` |
| URL | `https://pkqusuoicxmwcgwsrdqy.supabase.co/rest/v1/rpc/cz_health?apikey=sb_publishable_cL4eCL_RyUVwzlYdX5Vu_A_P9udXgrk` |
| Keyword | `"cleanup_ok": true` |
| Alert when | **Keyword does not exist** (brīdina, ja atslēgvārda NAV) |
| Case sensitive | ne |
| Monitoring interval | **5 minutes** |
| Alert contacts | tavs e-pasts |

Ko tas noķer: Supabase neatbild (jebkura kļūda / HTTP ≠ 200 — arī tad atslēgvārda nav), vecu datu tīrīšana apstājusies
(`cleanup_ok: false` — pēdējā veiksmīgā > 20 min), projekts apturēts (Supabase bezmaksas plānā pēc neaktivitātes).

Pārbaudīts 11.12.2026: tā pati adrese (GET ar `?apikey=`) testa projektā atbild `{"cleanup_ok": true, "cleanup_minutes": 2}`;
produkcija GitHub darbā 10.12. atbildēja `{"cleanup_ok": true, "cleanup_minutes": 4}`.

## 2. monitors — vietne growlab.cc (HTTP)

| Lauks | Vērtība |
|---|---|
| Monitor type | **HTTP(s)** (parasts, bez atslēgvārda) |
| Friendly name | `growlab.cc` |
| URL | `https://growlab.cc/` |
| Monitoring interval | **5 minutes** |

**Kāpēc bez atslēgvārda:** growlab.cc ir aiz **Cloudflare Access** — uzraugs redz tikai Access PIN lapu, nevis lietotni,
tāpēc atslēgvārds „Ceļa Zīmes” nebūtu atrodams. HTTP uzraugs pārbauda, ka vietne (Cloudflare) atbild; lietotnes saturu
tas nepārbauda. Kad Access noņems (publiska palaišana), var pārslēgt uz **Keyword** `Ceļa Zīmes`, „Keyword does not exist”.

## Ja mainās

- **Publiskā atslēga** (`rides-config.js` → `anonKey`) mainīta → nomaini to 1. monitora URL.
- **Jauns Supabase projekts** → nomaini adresi URL (`https://<projekts>.supabase.co`).
- **Brīdinājums pienāca** → atver `admin.html` (sarkans paziņojums augšā) vai Supabase → Integrations → Cron;
  `select started_at, ok, deleted, errors from cz_cleanup_runs order by id desc limit 10;`.
