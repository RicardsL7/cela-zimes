// 7. posms (26.12.2026): meklēšana iestatījumos. Meklē redzamajā (jau iztulkotajā — i18n.js) tekstā, tāpēc strādā LV / EN / RU.
// Rezultāts → atver to lapu, ritina līdz rindai un uz brīdi to izceļ; fokuss — rindas slēdzim / izvēlei (ekrāna lasītājam).
// Neviens iestatījums netiek pārvietots: meklēšana tikai norāda, kur tas ir (visi id paliek savās lapās).

// Pure: salīdzināšanai — mazie burti, bez garumzīmēm un mīkstinājumiem (ā → a, ļ → l, ё → е)
function czSetNorm(t) {
  return String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ё/g, 'е').replace(/\s+/g, ' ').trim();
}
// Pure: vai visi vaicājuma vārdi ir tekstā (secība nav svarīga)
function czSetMatch(text, q) {
  const words = czSetNorm(q).split(' ').filter(Boolean);
  if (!words.length) return false;
  const t = czSetNorm(text);
  return words.every(w => t.includes(w));
}
// Pure: kārtība — vispirms tie, kuru nosaukumā ir vaicājums, tad pārējie (lapu secībā)
function czSetRank(items, q) {
  const hit = items.filter(it => czSetMatch(it.title + ' ' + it.sub + ' ' + it.extra + ' ' + it.pageTitle, q));
  return hit.filter(it => czSetMatch(it.title, q)).concat(hit.filter(it => !czSetMatch(it.title, q)));
}

// Visas iestatījumu rindas: apakšlapu rindas, brīdinājumu kategorijas (#catList, veido app-gl.js) un galvenās lapas saites
// (piem., „Konts un dati” — tam nav apakšlapas). Izstrādātāja rīki — ne.
function czSetIndex(sh) {
  const out = [], mains = [];                                        // galvenās lapas saites — beigās (konkrētais iestatījums svarīgāks)
  for (const page of sh.querySelectorAll('.set-page[data-page]')) {
    const id = page.dataset.page;
    if (id === 'main') {
      const t = typeof czT === 'function' ? czT('Iestatījumi') : 'Iestatījumi';
      for (const row of page.querySelectorAll('.set-groups .set-row')) {
        const b = row.querySelector('b'), sm = row.querySelector('small');
        if (b) mains.push({ page: 'main', pageTitle: t, title: b.textContent.trim(), sub: sm ? sm.textContent.trim() : '', extra: '', row, main: true });
      }
      continue;
    }
    const pageTitle = typeof czT === 'function' ? czT(page.dataset.title || '') : (page.dataset.title || '');
    for (const row of page.querySelectorAll('.row.cat')) {           // „Ātruma kameras”, „Luksofori” …
      const n = row.querySelector('.cat-name');
      if (n && n.textContent.trim()) out.push({ page: id, pageTitle, title: n.textContent.trim(), sub: '', extra: '', row });
    }
    for (const row of page.querySelectorAll('.set-row')) {
      if (row.closest('.dev-box')) continue;
      let el = row.parentElement, hiddenInside = false;                 // paslēpta rinda pašā lapā (ne lapa) — neskaita
      while (el && el !== page) { if (el.hidden) { hiddenInside = true; break; } el = el.parentElement; }
      if (hiddenInside || row.hidden) continue;
      const b = row.querySelector('b'), sm = row.querySelector('small');
      const title = (b ? b.textContent : row.textContent).trim();
      if (!title) continue;
      const sub = sm ? sm.textContent.trim() : '';
      const extra = Array.from(row.querySelectorAll('option')).map(o => o.textContent).join(' ');   // „mph” → Mērvienības
      out.push({ page: id, pageTitle, title, sub, extra, row });
    }
  }
  return out.concat(mains);
}

function czSetSearchRender(q) {
  const sh = document.getElementById('settings'), box = document.getElementById('setResults'), none = document.getElementById('setNoResults');
  const groups = sh && sh.querySelector('.set-groups');
  if (!sh || !box || !none || !groups) return;
  const query = String(q || '').trim();
  box.textContent = '';
  sh.classList.toggle('set-searching', !!query);                     // izstrādātāja rīki meklējot paslēpti
  const cnt = document.getElementById('setCount');   // gala pārskats: ekrāna lasītājs dzird, cik atrasts
  if (!query) { box.hidden = true; none.hidden = true; groups.hidden = false; if (cnt) cnt.textContent = ''; return; }
  const seen = new Set();                                             // „Privātuma politika” divās lapās — vienreiz
  const found = czSetRank(czSetIndex(sh), query).filter(it => { const k = it.title + '|' + (it.row.getAttribute('href') || it.page); if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 30);
  groups.hidden = true;
  box.hidden = !found.length; none.hidden = !!found.length;
  if (cnt) cnt.textContent = found.length ? `Atrasti: ${found.length}` : '';
  for (const it of found) {
    const li = document.createElement('div'); li.setAttribute('role', 'listitem');   // poga paliek poga (ekrāna lasītājam)
    const btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'set-row set-link set-result';
    const txt = document.createElement('span'); txt.className = 'set-txt';
    const b = document.createElement('b'); b.textContent = it.title;
    const sm = document.createElement('small'); sm.textContent = it.pageTitle + (it.sub ? ' · ' + it.sub : '');
    b.setAttribute('data-noi18n', ''); sm.setAttribute('data-noi18n', '');   // jau iztulkots
    txt.append(b, sm); btn.append(txt);
    btn.addEventListener('click', () => czSetSearchGo(it));
    li.append(btn); box.append(li);
  }
}
// Pure-ish: kuru vadīklu rindā fokusēt — redzamo (ne paslēpto <select>, ko app-gl.js segmentize aizstāj ar pogām), slēdzi pirms pogām
function czSetFocusTarget(row) {
  const vis = el => el && !el.closest('[aria-hidden="true"]') && el.getAttribute('tabindex') !== '-1' && !el.classList.contains('seg-hidden');
  const pick = sel => Array.from(row.querySelectorAll(sel)).find(vis);
  return pick('.set-seg button.on, [role="radiogroup"] [aria-checked="true"]') || pick('input.switch, input[type="checkbox"]') || pick('select, input, textarea')
    || pick('.arrow-colors button[aria-pressed="true"], .arrow-colors button') || (row.matches('button, a, summary') ? row : null) || pick('button, a');
}
function czSetSearchGo(it) {
  const inp = document.getElementById('setSearch');
  if (it.main) { if (inp) { inp.value = ''; czSetSearchRender(''); } it.row.click(); return; }   // galvenās lapas saite — kā pieskāriens
  if (typeof czSetPage === 'function') czSetPage(it.page);
  if (inp) { inp.value = ''; czSetSearchRender(''); }
  const row = it.row;
  if (row.matches('summary') && row.parentElement && row.parentElement.tagName === 'DETAILS') row.parentElement.open = true;
  // Uzreiz (ne nākamajā kadrā: lēnā telefonā ar karti kadrs var ilgt > 0,5 s) — scrollIntoView pats aprēķina jauno lapu
  (() => {
    try { row.scrollIntoView({ block: 'center', behavior: 'instant' }); } catch { row.scrollIntoView(); }
    row.classList.remove('set-hit'); void row.offsetWidth; row.classList.add('set-hit');
    setTimeout(() => row.classList.remove('set-hit'), 1800);
    const ctl = czSetFocusTarget(row);
    if (ctl) try { ctl.focus({ preventScroll: true }); } catch { /* */ }
  })();
}
function czSetSearchInit() {
  const inp = document.getElementById('setSearch'), sh = document.getElementById('settings');
  if (!inp || !sh || inp.dataset.ready) return;
  inp.dataset.ready = '1';
  inp.addEventListener('input', () => czSetSearchRender(inp.value));
  inp.addEventListener('keydown', e => {
    if (e.key === 'Escape' && inp.value) { e.preventDefault(); e.stopPropagation(); inp.value = ''; czSetSearchRender(''); }
    if (e.key === 'Enter') { const first = document.querySelector('#setResults .set-result'); if (first) { e.preventDefault(); first.click(); } }
  });
  // Aizverot vai pārejot uz citu lapu — meklēšana notīrās
  new MutationObserver(() => { if (sh.hidden || sh.dataset.page !== 'main') { if (inp.value) { inp.value = ''; czSetSearchRender(''); } } })
    .observe(sh, { attributes: true, attributeFilter: ['hidden', 'data-page'] });
}
if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', czSetSearchInit); else czSetSearchInit();
}
if (typeof module !== 'undefined') module.exports = { czSetNorm, czSetMatch, czSetRank, czSetFocusTarget };
