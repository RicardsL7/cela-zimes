# Burti (A1 no audita 09.12.2026)

Barlow un Barlow Condensed — no lietotnes pašas lapas, nevis no Google Fonts (tas bloķēja lietotnes ielādi, ja
fonts.googleapis.com neatbildēja, un nosūtīja IP adresi Google jau pirms piekrišanas).

- Avots: https://github.com/jpt/barlow (commit dc2940e2e04ef4ec96c07e23e0f02aefbddd343b, `fonts/woff2/`), licence SIL OFL 1.1 (`OFL.txt`).
- Apgriezti ar fontTools (`--no-hinting --desubroutinize`) divās daļās, kā Google Fonts:
  `*-latin.woff2` (U+0000-00FF u.c.) un `*-ext.woff2` (latīņu paplašinājums — ā, č, ē …); pārlūks ielādē tikai vajadzīgo.
- Kirilicas Barlow nav — krievu tekstam pārlūks ņem sistēmas burtus (kā līdz šim).
- Svari: Barlow 400 / 500 / 600 / 700, Barlow Condensed 600 / 700. `@font-face` — `style-gl.css` un `admin.css` sākumā.
