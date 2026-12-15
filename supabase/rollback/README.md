# Atcelšanas skripti (supabase/rollback)

`<fails>-rollback.sql` — atceļ vienu migrāciju no `../ORDER.txt`. Palaiž **no jaunākā uz vecāko**, katru atsevišķi
(SQL Editor → ielīmē visu → Run), tikai pēc īpašnieka atļaujas un rezerves kopijas; pēc tam `../status.sql`.

- Skripti ir **Nr. 43 un jaunākiem** (obligāti katrai jaunai migrācijai). Katrs atsakās, ja fails nav palaists vai ir
  palaisti jaunāki; atjauno iepriekšējās funkciju versijas; datus nedzēš; izņem savu numuru no `cz_migrations`.
- **Nr. 1–42 skriptu nav** (lēmums Z8, 15.12.2026): labo uz priekšu ar jaunu migrāciju vai atjauno no rezerves kopijas.
  Kāpēc un kā — `../MIGRATIONS.md`, sadaļa „Atcelšana — kuriem failiem ir skripts”.
