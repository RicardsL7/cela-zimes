// Ceļa Zīmes — galamērķa lauka „Meklēt” / Enter (08.12.2026).
// Problēma: iPhone Safari ar latviešu / krievu tastatūru pirmais „Search” tikai apstiprina teksta ievadi (kompozīcija —
// iezīmētais vārds / automātiskais labojums), formas „submit” nenotiek → bija jāspiež divreiz.
// Risinājums:
//   • laukā autocorrect / autocapitalize / spellcheck izslēgti (index.html) — mazāk kompozīcijas;
//   • Enter tver jau keydown (arī isComposing / keyCode 229): ja kompozīcija vēl notiek — meklē uzreiz pēc compositionend
//     (vai pēc COMPOSE_WAIT_MS, ja tas nepienāk);
//   • formas submit — rezerve; tas pats Enter netiek apstrādāts divreiz (DEDUP_MS).
// czSearchKeys(input, form, onEnter, opts) — onEnter(q) izsauc vienreiz katram „Meklēt” spiedienam.
const CZ_SEARCH_DEDUP_MS = 250, CZ_SEARCH_COMPOSE_WAIT_MS = 350;

function czSearchKeys(input, form, onEnter, opts = {}) {
  const now = opts.now || (() => Date.now());
  const later = opts.setTimeout || ((f, ms) => setTimeout(f, ms));
  const cancel = opts.clearTimeout || (t => clearTimeout(t));
  let composing = false, pending = false, waitT = null, lastAt = -1e9;
  const fire = () => {
    pending = false; if (waitT) { cancel(waitT); waitT = null; }
    if (now() - lastAt < CZ_SEARCH_DEDUP_MS) return;                 // keydown + submit par vienu spiedienu
    lastAt = now();
    onEnter(String(input.value || '').trim());
  };
  input.addEventListener('compositionstart', () => { composing = true; });
  input.addEventListener('compositionend', () => {
    composing = false;
    if (pending) later(fire, 0);                                      // vērtība jau apstiprināta — meklē ar to
  });
  input.addEventListener('keydown', e => {
    if (e.key !== 'Enter' && e.keyCode !== 13) return;
    e.preventDefault();
    if (e.isComposing || e.keyCode === 229 || composing) {
      pending = true;
      if (!waitT) waitT = later(() => { waitT = null; if (pending) fire(); }, CZ_SEARCH_COMPOSE_WAIT_MS);
      return;
    }
    fire();
  });
  if (form) form.addEventListener('submit', e => { e.preventDefault(); if (composing) { pending = true; return; } fire(); });
  return { fire };
}

if (typeof module !== 'undefined') module.exports = { czSearchKeys, CZ_SEARCH_DEDUP_MS, CZ_SEARCH_COMPOSE_WAIT_MS };
