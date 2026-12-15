# Burti (A1 no audita 09.12.2026)

Barlow un Barlow Condensed — no lietotnes pašas lapas, nevis no Google Fonts (tas bloķēja lietotnes ielādi, ja
fonts.googleapis.com neatbildēja, un nosūtīja IP adresi Google jau pirms piekrišanas).

- Avots: https://github.com/jpt/barlow (commit dc2940e2e04ef4ec96c07e23e0f02aefbddd343b, `fonts/woff2/`), licence SIL OFL 1.1 (`OFL.txt`).
- Apgriezti ar fontTools (`--no-hinting --desubroutinize`) divās daļās, kā Google Fonts:
  `*-latin.woff2` (U+0000-00FF u.c.) un `*-ext.woff2` (latīņu paplašinājums — ā, č, ē …); pārlūks ielādē tikai vajadzīgo.
- Kirilicas Barlow nav (Z3, audits 09.12.2026): krievu burti — **Fira Sans** (Barlow) un **Fira Sans Compressed** (Barlow Condensed),
  avots https://github.com/bBoxType/FiraSans (commit f54eeb3124c63fe9b5bcd36d09d1cd46788cd15e, `Fira_Sans_4_3/Fonts/Fira_Sans_TTF_4301/`),
  licence SIL OFL 1.1 (`OFL-FiraSans.txt`). Tikai kirilica (U+0400-045F, U+0490-0491, U+04B0-04B1, U+2116, U+0301), fontTools
  `--no-hinting --desubroutinize`, WOFF (~10 KB katrs). `@font-face` ar to pašu saimes nosaukumu ('Barlow' / 'Barlow Condensed')
  un `unicode-range` — latīņu burti paliek Barlow, krievu — Fira; pārlūks Fira ielādē tikai tad, ja lapā ir kirilica.
  `size-adjust` 96 % / 97 % — Barlow x-augstums 509 / 514, Fira 529 / 531 (vienāds burtu augstums jauktā tekstā).
  Kāpēc Fira: tas pats humānistiskais groteska stils, ir kirilica un saspiestais variants (Compressed ≈ Barlow Condensed platumā).
- Svari: Barlow 400 / 500 / 600 / 700, Barlow Condensed 600 / 700. `@font-face` — `style-gl.css` un `admin.css` sākumā.
