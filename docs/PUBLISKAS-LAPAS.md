# Publiskas juridiskās lapas (audits V8, 11.12.2026)

growlab.cc ir aiz **Cloudflare Access** (PIN tikai testētājiem). Google Play prasa publisku privātuma politikas adresi,
tāpēc juridiskās lapas tajā pašā adresē ir publiskas ar atsevišķu Access lietotni „Bypass — Everyone”.
Failu saraksts — `data/public-paths.json` (tests `tests/run.js` „V8” pārbauda, ka juridiskās lapas ielādē tikai tos).

**Kad:** tikai PĒC tam, kad PR #7 (politikas versija 2026-12-05) ir apvienots ar main un vietne atjaunota — lai publiski
redzama būtu jaunā politika (īpašnieka lēmums 11.12.2026). Cloudflare soļus dara **īpašnieks**.

## Cloudflare soļi

1. Cloudflare → **Zero Trust** → **Access** → **Applications** → **Add an application** → **Self-hosted**.
2. Nosaukums: `Ceļa Zīmes — juridiskās lapas (publiskas)`. Sesijas ilgums — nemainīt.
3. **Application domain** — 8 ieraksti, katrs ar domēnu `growlab.cc` un ceļu no `data/public-paths.json`:
   `privacy.html`, `privacy-en.html`, `privacy-ru.html`, `terms.html`, `terms-en.html`, `terms-ru.html`, `legal.css`, `guard.js`.
4. **Policy**: nosaukums `Publiski`, **Action: Bypass**, **Include: Everyone**. Saglabā.
5. Esošo lietotni `celazimes` (PIN visai vietnei) **nemaina** — Access izmanto precīzāko ceļu.
6. Pārbaude privātā logā (bez sīkdatnēm): growlab.cc/privacy.html → politika (nevis PIN lapa); growlab.cc/legal.css → CSS;
   growlab.cc/ → joprojām PIN lapa.

Jauns fails juridiskajā lapā (attēls, skripts, stils) → tests krīt → pievieno to `data/public-paths.json` **un** šai Access
lietotnei. Lapa `preview.js` ir tikai preview būvējumā (GitHub Pages), produkcijā tās nav.

## 3. UptimeRobot uzraugs (izveido īpašnieks pēc Cloudflare soļiem)

Papildina `docs/UZRAUDZIBA.md` (main zarā; apvienojot pārnest turp):

- Nosaukums: `Ceļa Zīmes — privātuma politika (publiska)`; tips **Keyword**; URL `https://growlab.cc/privacy.html`.
- Atslēgvārds: `Privātuma politika`; trauksme, ja **atslēgvārda nav** (piem. Access atkal rāda PIN lapu); ik 5 min, e-pasts.
