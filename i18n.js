// Ceļa Zīmes — valodas (audits 2, B20): latviešu (pamata), angļu, krievu. Citas valodas — pārlūka tulkotājs no angļu.
//
// Kā strādā: viss lietotnes kods raksta latviski (kā līdz šim). Šis fails (ielādējas pirmais, <head>) pēc izvēlētās
// valodas ielādē vārdnīcu (i18n-en.js / i18n-ru.js: „latviešu teksts” → tulkojums) un tulko lapā redzamo tekstu un
// atribūtus (title, aria-label, placeholder, alt) — arī visu, ko kods pievieno vēlāk (MutationObserver). Teksti ar
// mainīgajiem: vārdnīcā {*} (piem. „Atmaksāts {*}” → „Refunded {*}”); tulkojumā {1}, {2} — ja secība cita.
// Netulko: elementus ar data-noi18n vai translate="no" (lietotāju teksts — čats, vārdi, adreses), ievades laukus.
// Nav tulkojuma → paliek latviski (nekas nesalūst). tools/i18n-extract.mjs + tests/run.js pārbauda, ka tulkojumi ir visiem.
//
// Valoda: ?lang=xx → saglabātā izvēle (localStorage cz.lang) → pārlūka valodas. Pirmajā atvēršanā — izvēles logs
// (pirms noteikumu piekrišanas). Mainot valodu, lapa pārlādējas. Datu (servera) un koda loģika valodu nezina.
(function (w) {
  'use strict';
  const LANGS = ['lv', 'en', 'ru'];
  const LOCALE = { lv: 'lv-LV', en: 'en-GB', ru: 'ru-RU' };
  const RTL = new Set(['ar', 'he', 'fa', 'ur']);   // V5: valodas, ko raksta no labās uz kreiso
  const czDirFor = lang => RTL.has(lang) ? 'rtl' : 'ltr';
  // V5: daudzskaitļa forma pēc valodas likumiem (Intl.PluralRules): czPlural(n, { one: 'radars', other: 'radari', zero: 'radaru' })
  function czPluralFor(locale, n, forms) {
    let k = 'other';
    try { k = new Intl.PluralRules(locale).select(n); } catch { /* vecs pārlūks */ }
    return (forms && (forms[k] || forms.other)) || '';
  }
  const KEY = 'cz.lang';
  const d = w.document;

  function get(k) { try { return w.localStorage.getItem(k); } catch { return null; } }
  function set(k, v) { try { w.localStorage.setItem(k, v); } catch { /* privātais režīms */ } }

  // Pārlūka valodas → mūsu valoda: latviešu, ja tā ir sarakstā; krievu, ja tā ir pirmā; citādi angļu (pārlūks to var
  // pārtulkot uz lietotāja valodu). Tas ir tikai priekšlikums — pirmajā atvēršanā cilvēks izvēlas pats.
  function czLangGuess(list) {
    const l = (list || []).map(x => String(x || '').toLowerCase().slice(0, 2)).filter(Boolean);
    if (!l.length || l.includes('lv')) return 'lv';
    return l[0] === 'ru' ? 'ru' : 'en';
  }

  function czLangPick(search, saved, nav) {
    const q = /[?&]lang=(lv|en|ru)\b/.exec(search || '');
    if (q) return { lang: q[1], chosen: true, fromUrl: true };
    if (LANGS.includes(saved)) return { lang: saved, chosen: true };
    return { lang: czLangGuess(nav), chosen: false };
  }

  // --- Tulkotājs ---
  function compile(dict) {
    const exact = new Map(), pats = [];
    for (const [k, v] of Object.entries(dict || {})) {
      if (typeof v !== 'string') continue;
      if (k.includes('{*}')) {
        if (!/[A-Za-zĀ-ž]/.test(k.replace(/\{\*\}/g, ''))) continue;      // „{*} {*}” — der visam, nelieto
        const parts = k.split('{*}');
        const re = new RegExp('^' + parts.map(p => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('([\\s\\S]*?)') + '$');
        pats.push({ re, v, lit: k.replace(/\{\*\}/g, '').length });
      } else exact.set(k, v);
    }
    pats.sort((a, b) => b.lit - a.lit);           // garākais nemainīgais teksts — precīzākais
    return { exact, pats };
  }

  function fill(tpl, args, tr) {
    let i = 0;
    return tpl.replace(/\{(\*|\d)\}/g, (m, k) => {
      const a = k === '*' ? args[i++] : args[+k - 1];
      return a == null ? '' : tr(a);
    });
  }

  function czI18nMake(dict) {
    const c = compile(dict);
    const LETTER = /[A-Za-zĀ-žА-я]/;
    // 29.11.2026 (īpašnieks: angliski redzēja „Parking allowed 70 m no galamērķa”, „iela bez nosaukuma · bez laika
    // ierobežojuma”, „🚗 Šobrīd neviens nepalīdz…”): kods saliek tekstus no gabaliem, tāpēc pēc precīzā un {*} meklēšanas
    // vēl mēģina (ierobežots dziļums, lai nav bezgalīgas rekursijas):
    //  • mainīgo gabalus tulko tāpat (arī ar {*}), ne tikai precīzi;  • „a · b · c” — katru daļu atsevišķi;
    //  • emocijzīme / simbols priekšā — tulko pārējo;  • mazais sākuma burts („skolas zona / bērni”) — kā ar lielo.
    function one(key, depth) {
      let v = c.exact.get(key);
      if (v != null) return v;
      for (const p of c.pats) {
        const m = p.re.exec(key);
        if (m) return fill(p.v, m.slice(1), a => depth < 4 ? tr(a, depth + 1) : a);
      }
      if (depth >= 5) return null;
      const pre = /^((?:\d+\s*[×x]\s*)|[^A-Za-zĀ-žА-я0-9]+)(\S[\s\S]*)$/.exec(key);   // „🚗 …”, „13 × …”, „· tavs foto · …”
      if (pre && LETTER.test(pre[2])) { const t = tr(pre[2], depth + 1); return t !== pre[2] ? pre[1] + t : null; }
      if (key.includes(' · ')) {
        // Z6: blakus daļas, kas kopā ir vārdnīcā („„7.00-18.00” · tavs foto · AI nolasīja”), tulko kopā
        const parts = key.split(' · '), src = [], out = [];
        for (let i = 0; i < parts.length;) {
          let j = parts.length;
          for (; j > i + 1; j--) if (c.exact.has(parts.slice(i, j).join(' · '))) break;
          const x = parts.slice(i, j).join(' · ');
          src.push(x); out.push(j > i + 1 ? c.exact.get(x) : tr(x, depth + 1)); i = j;
        }
        return out.some((x, i) => x !== src[i]) ? out.join(' · ') : null;
      }
      // Z6 (15.12.2026): „Pārliecība: zema — mašīnas virziens nav zināms, OpenStreetMap dati nav ielādēti”,
      // „Stāvēt aizliegts · nepāra datumos — tagad ir spēkā”, „izņemot invalīdiem, iedzīvotājiem” — arī „a — b” un „a, b”
      // pa daļām; daļa pēc „ — ” vispirms kā „— …” (vārdnīcā „— tagad ir spēkā”).
      if (key.includes(' — ')) {
        const parts = key.split(' — '), out = parts.map((x, i) => {
          if (i) { const d = '— ' + x, t = tr(d, depth + 1); if (t !== d && /^—\s/.test(t)) return t.replace(/^—\s*/, ''); }
          return tr(x, depth + 1);
        });
        return out.some((x, i) => x !== parts[i]) ? out.join(' — ') : null;
      }
      if (key.includes(', ')) {
        const parts = key.split(', '), out = parts.map(x => tr(x, depth + 1));
        return out.some((x, i) => x !== parts[i]) ? out.join(', ') : null;
      }
      const f = key[0];
      if (f && f !== f.toUpperCase() && f.toUpperCase() !== f.toLowerCase()) {
        const up = f.toUpperCase() + key.slice(1), t = one(up, depth + 1);
        if (t != null && t !== up) return t[0].toLowerCase() + t.slice(1);
      }
      return null;
    }
    function tr(s, depth = 0) {
      if (typeof s !== 'string' || !s) return s;
      const lead = /^\s*/.exec(s)[0], trail = /\s*$/.exec(s.slice(lead.length))[0];
      const core = s.slice(lead.length, s.length - trail.length);
      if (!core || !LETTER.test(core)) return s;
      const v = one(core.replace(/\s+/g, ' '), depth);
      return v == null ? s : lead + v + trail;
    }
    return { tr, size: c.exact.size + c.pats.length };
  }

  // --- DOM ---
  const ATTRS = ['title', 'aria-label', 'placeholder', 'alt'];
  const SKIP_TAG = /^(SCRIPT|STYLE|TEXTAREA|CODE|PRE|NOSCRIPT|svg|path)$/;
  function czI18nDom(root, tr) {
    const seen = new WeakMap();                    // teksta mezgls → mūsu ierakstītais tulkojums
    const seenA = new WeakMap();                   // elements → { atribūts: mūsu tulkojums }
    const skip = el => { for (let e = el; e && e.nodeType === 1; e = e.parentNode) { if (SKIP_TAG.test(e.nodeName) || e.hasAttribute('data-noi18n') || e.getAttribute('translate') === 'no' || e.isContentEditable) return true; } return false; };
    function text(n) {
      if (!n.parentNode || skip(n.parentNode)) return;
      const cur = n.nodeValue;
      if (seen.get(n) === cur) return;
      const out = tr(cur);
      seen.set(n, out);
      if (out !== cur) n.nodeValue = out;
    }
    function attrs(el) {
      if (skip(el)) return;
      let m = seenA.get(el); if (!m) { m = {}; seenA.set(el, m); }
      for (const a of ATTRS) {
        const cur = el.getAttribute(a);
        if (cur == null || m[a] === cur) continue;
        const out = tr(cur); m[a] = out;
        if (out !== cur) el.setAttribute(a, out);
      }
      if (el.nodeName === 'A' && LEGAL.lang) { const h = el.getAttribute('href') || ''; const r = legalHref(h, LEGAL.lang); if (r !== h) el.setAttribute('href', r); }
    }
    function walk(node) {
      if (node.nodeType === 3) return text(node);
      if (node.nodeType !== 1 && node.nodeType !== 9 && node.nodeType !== 11) return;
      if (node.nodeType === 1) { if (skip(node)) return; attrs(node); }
      const tw = d.createTreeWalker(node, 5 /* ELEMENT | TEXT */);
      for (let n = tw.nextNode(); n; n = tw.nextNode()) { if (n.nodeType === 3) text(n); else attrs(n); }
    }
    walk(root);
    const mo = new w.MutationObserver(list => {
      for (const r of list) {
        if (r.type === 'characterData') text(r.target);
        else if (r.type === 'attributes') attrs(r.target);
        else for (const n of r.addedNodes) walk(n);
      }
    });
    mo.observe(root, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS.concat('href') });
    return mo;
  }

  // Privātuma politika / noteikumi — tās pašas lapas tulkojums (privacy-en.html), latviešu versija ir noteicošā
  const LEGAL = { lang: null };
  function legalHref(h, lang) {
    if (lang === 'lv') return h;
    return h.replace(/^(\.\/)?(privacy|terms)\.html(?=$|[?#])/, (m, p, n) => (p || '') + n + '-' + lang + '.html');
  }

  // --- Valodas izvēles logs (pirmā atvēršana) ---
  const NAMES = { lv: 'Latviešu', en: 'English', ru: 'Русский' };
  function czLangDialog(cur, onPick) {
    const box = d.createElement('div');
    box.id = 'langGate'; box.className = 'lang-gate'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true');
    box.setAttribute('aria-labelledby', 'langGateTitle'); box.setAttribute('data-noi18n', ''); box.setAttribute('data-cz-top', '');
    const opts = ['lv', 'en', 'ru'].map(l => `<button type="button" class="lang-opt" data-lang="${l}" aria-pressed="${l === cur}"${l === cur ? ' autofocus' : ''}><span lang="${l}">${NAMES[l]}</span></button>`).join('');
    box.innerHTML = `<div class="lang-card"><div class="lang-globe" aria-hidden="true">🌐</div>
      <h2 id="langGateTitle"><span lang="lv">Izvēlies valodu</span> · <span lang="en">Choose language</span> · <span lang="ru">Выберите язык</span></h2>
      <div class="lang-opts">${opts}</div>
      <button type="button" class="lang-other" data-lang="other"><span lang="en">Other language</span> · <span lang="lv">Cita valoda</span> · <span lang="ru">Другой язык</span></button>
      <p class="lang-hint" hidden><span lang="en">The app opens in English — use your browser's “Translate” to read it in your language.</span></p>
      <p class="lang-note"><span lang="lv">Valodu var mainīt iestatījumos.</span> <span lang="en">You can change it in Settings.</span></p></div>`;
    box.addEventListener('click', ev => {
      const b = ev.target.closest('button[data-lang]'); if (!b) return;
      const l = b.getAttribute('data-lang');
      if (l === 'other') {
        box.querySelector('.lang-hint').hidden = false;
        b.disabled = true;
        w.setTimeout(() => onPick('en', box), 2600);
        return;
      }
      onPick(l, box);
    });
    return box;
  }

  function czLangSet(lang, reload = true) {
    if (!LANGS.includes(lang)) return;
    set(KEY, lang);
    if (reload) {
      const u = new URL(w.location.href); u.searchParams.delete('lang');
      if (lang === CZ.lang) return;
      w.location.replace(u.pathname + u.search + u.hash);
    }
  }

  // --- Palaišana ---
  const CZ = { lang: 'lv', chosen: true, tr: s => s, ready: false };
  function start() {
    const p = czLangPick(w.location.search, get(KEY), w.navigator.languages || [w.navigator.language]);
    if (p.fromUrl) set(KEY, p.lang);
    CZ.lang = p.lang; CZ.chosen = p.chosen; LEGAL.lang = p.lang;
    d.documentElement.lang = p.lang;
    d.documentElement.dir = czDirFor(p.lang);   // V5: arābu / ivrita valodām (kad tās pievienos) — no labās uz kreiso
    const show = () => { d.documentElement.style.visibility = ''; };
    const run = () => {
      const dict = ((w.CZ_I18N || {})[p.lang]) || null;
      if (dict) { const m = czI18nMake(dict); CZ.tr = m.tr; }
      CZ.ready = true;
      czI18nDom(d.documentElement, CZ.tr);
      show();
    };
    if (p.lang === 'lv') CZ.ready = true;
    else {
      // Vārdnīca: <script type="text/x-cz-i18n" data-lang="en" src="i18n-en.js?v=…"> (index.html — versija no būvēšanas)
      const tag = d.querySelector('script[type="text/x-cz-i18n"][data-lang="' + p.lang + '"]');
      const src = tag ? tag.getAttribute('src') : 'i18n-' + p.lang + '.js';
      d.documentElement.style.visibility = 'hidden';
      const t = w.setTimeout(show, 3000);            // vārdnīca neielādējas → latviski, bet lapa redzama
      const s = d.createElement('script');
      s.src = src;
      s.addEventListener('load', () => { w.clearTimeout(t); run(); });
      s.addEventListener('error', () => { w.clearTimeout(t); CZ.ready = true; show(); });
      d.head.appendChild(s);
    }
    // Pirmā atvēršana — valodas izvēle (redzama virs noteikumu piekrišanas)
    if (!p.chosen) {
      const open = () => {
        if (d.getElementById('langGate')) return;
        // A2: piekrišanas logā jau ir valodas izvēle — atsevišķu logu nerāda
        if (d.documentElement.classList.contains('consent-open')) return;
        const box = czLangDialog(p.lang, (l, el) => { el.remove(); if (l === p.lang) set(KEY, l); else czLangSet(l); });
        d.body.appendChild(box);
        // Drošībai: ja kāds cits kods (pārklājuma fons) padara logu „inert” / paslēptu — uzreiz atpakaļ (citādi pogas nestrādā)
        const live = () => { if (box.inert) box.inert = false; if (box.hasAttribute('aria-hidden')) box.removeAttribute('aria-hidden'); };
        new w.MutationObserver(live).observe(box, { attributes: true, attributeFilter: ['inert', 'aria-hidden'] });
        // Fokuss paliek logā (arī ja piekrišanas logs zem tā mēģina to paņemt); Tab riņķo pa pogām
        const first = () => box.querySelector('[aria-pressed="true"]') || box.querySelector('button');
        const trap = ev => {
          if (!box.isConnected) { d.removeEventListener('focusin', trap, true); return; }
          if (!box.contains(ev.target)) { const f = first(); if (f) f.focus(); }
        };
        d.addEventListener('focusin', trap, true);
        box.addEventListener('keydown', ev => {
          if (ev.key !== 'Tab') return;
          const bs = [...box.querySelectorAll('button:not([disabled])')];
          const i = bs.indexOf(d.activeElement);
          if (ev.shiftKey && i <= 0) { ev.preventDefault(); bs[bs.length - 1].focus(); }
          else if (!ev.shiftKey && i === bs.length - 1) { ev.preventDefault(); bs[0].focus(); }
        });
        const f = first(); if (f) f.focus();
      };
      if (d.body) open(); else d.addEventListener('DOMContentLoaded', open);
    }
    // Iestatījumu izvēlne (index.html #langSelect)
    d.addEventListener('change', ev => { if (ev.target && ev.target.id === 'langSelect') czLangSet(ev.target.value); });
    d.addEventListener('DOMContentLoaded', () => { const sel = d.getElementById('langSelect'); if (sel) sel.value = p.lang; });
    // Pārlūka logi (apstiprinājums) — tas pats tulkojums
    for (const f of ['alert', 'confirm', 'prompt']) {
      const orig = w[f]; if (typeof orig !== 'function') continue;
      w[f] = function (m, ...r) { return orig.call(w, CZ.tr(String(m == null ? '' : m)), ...r); };
    }
  }

  // Kodam: czT('latviešu teksts') — tulkojums (piem. paziņojumiem ārpus lapas); czLocale() — skaitļu / datumu formāts
  w.czT = s => CZ.tr(s);
  w.czLang = () => CZ.lang;
  w.czPlural = (n, forms) => czPluralFor(w.czLocale(), n, forms);
  // V4: valodas reģions no ierīces, ja valoda sakrīt (angliski ASV ierīcē → en-US: 12 h, mm/dd); citādi — noklusējums
  w.czLocale = () => {
    const nav = String((w.navigator && w.navigator.language) || '');
    // Z2: nederīgu valodas kodu (piem. Linux „en-US@posix”) Intl nepieņem — tad lietotnes valodas noklusējums, nevis kļūda
    if (CZ.lang !== 'lv' && nav.toLowerCase().startsWith(CZ.lang + '-')) { try { if (Intl.getCanonicalLocales(nav).length) return nav; } catch (e) {} }
    return LOCALE[CZ.lang] || 'lv-LV';
  };
  w.czLangSet = czLangSet;
  w.CZ_I18N_API = { czLangGuess, czLangPick, czI18nMake, czI18nDom, czLangDialog, legalHref, LANGS, czPluralFor, czDirFor };
  if (!w.CZ_I18N_TEST) start();
})(typeof window !== 'undefined' ? window : globalThis);
