// Ceļa Zīmes — B1 (01.12.2026): „Nofotografē zīmes” stāvēšanas kartītē → AI nolasa zīmes → „JĀ līdz … / NĒ / NEVAR DROŠI NOTEIKT”.
//   • TIKAI PREVIEW (window.CZ_PREVIEW un window.CZ_B1_URL no tools/build-preview.mjs; testa projekts cela-zimes-test).
//     Produkcijas lietotnē poga neparādās, un nekas netiek sūtīts.
//   • Kamera: <input type=file accept=image/* capture=environment> (telefona kamera; datorā — faila izvēle).
//   • Pirms sūtīšanas foto tiek pagriezts pēc EXIF orientācijas, samazināts līdz ≤ 1280 px un pārkodēts JPEG — EXIF (arī GPS,
//     ierīce, laiks) NEPALIEK; serveris to pārbauda vēlreiz. Foto netiek saglabāts ne telefonā, ne serverī.
//   • Lēmums — b1-core.js (parking.js parkVerdict); kartīte, atgādinājums, kalendārs un „Te noliku mašīnu” — park-gl.js.
//   • A7 (audits 09.12): sūta tikai ar kontu (lietotāja JWT) un pēc piekrišanas, kas ierakstīta serverī (user_consents
//     'parking_photo'); serveris pārbauda abus un skaita kvotu pie konta. Audits 21.12 Nr. 4: piekrišanu dod tikai lietotājs
//     (czFeatureUse „Piekrītu un fotografēt” / „Privātums”), atsaukt — „Privātums” (serverī accepted=false).
// Klasisks skripts (vēlā ielāde) pēc park-gl.js un b1-core.js.
const B1_CONSENT_KIND = 'parking_photo', B1_CONSENT_VERSION = '1';
const B1_MAX_PX = 1280, B1_MAX_BYTES = 1100000;
const B1_CAM_SVG = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M8.5 5.5 9.8 4h4.4l1.3 1.5H19a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7.5a2 2 0 0 1 2-2Z" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/><circle cx="12" cy="12.6" r="3.6" fill="none" stroke="currentColor" stroke-width="1.9"/></svg>';
const B1_ERR = {
  daily_limit: 'Šodienas foto nolasīšanas limits ir sasniegts — mēģini rīt.',
  // Audits 21.12 Nr. 11: jauno anonīmo kontu kopīgais limits — konts ar e-pastu vai Google tajā neskaitās
  new_limit: 'Jauniem kontiem šodienas foto nolasīšanas limits ir sasniegts — mēģini rīt vai saglabā kontu ar e-pastu vai Google.',
  bad_image: 'Foto neizdevās sagatavot — nofotografē vēlreiz.',
  too_large: 'Foto ir par lielu — nofotografē vēlreiz.',
  origin: 'Foto nolasīšana šajā versijā nav pieejama.',
  need_account: 'Foto nolasīšanai vajag kontu — mēģini vēlreiz pēc brīža.',
  // Z6: servera / AI kļūmes — nevis „pārbaudi internetu”
  unavailable: 'Foto nolasīšana šobrīd nav pieejama — mēģini vēlreiz vēlāk.',
  ai_failed: 'Zīmes šobrīd neizdevās nolasīt — mēģini vēlreiz pēc brīža.',
  ai_bad: 'Zīmes šobrīd neizdevās nolasīt — mēģini vēlreiz pēc brīža.',
};

function b1Enabled() {
  return typeof window !== 'undefined' && window.CZ_PREVIEW === true && typeof window.CZ_B1_URL === 'string' && /^https:\/\/[\w.-]+\.supabase\.co\/functions\/v1\/b1-read$/.test(window.CZ_B1_URL);
}
// Izmērs pēc samazināšanas (tīra funkcija — tests)
function b1Fit(w, h, max = B1_MAX_PX) {
  const k = Math.min(1, max / Math.max(w, h));
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) };
}
// Foto atvēršana (pagriezts pēc EXIF; EXIF pašu nesūtām — pārkodējam caur canvas)
async function b1Open(file) {
  try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); }
  catch {
    const url = URL.createObjectURL(file), im = new Image();
    im.src = url;
    try { await im.decode(); } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
    return im;
  }
}
const b1Size = src => ({ W: src.width || src.naturalWidth, H: src.height || src.naturalHeight });
// Iezīmētais apgabals pikseļos (crop — daļas [x0, y0, x1, y1] vai null = viss foto); tīra funkcija — tests
function b1Rect(W, H, crop) {
  if (!Array.isArray(crop) || crop.length !== 4) return { x: 0, y: 0, w: W, h: H };
  const x0 = Math.max(0, Math.min(crop[0], crop[2])), x1 = Math.min(1, Math.max(crop[0], crop[2]));
  const y0 = Math.max(0, Math.min(crop[1], crop[3])), y1 = Math.min(1, Math.max(crop[1], crop[3]));
  const x = Math.round(x0 * W), y = Math.round(y0 * H);
  return { x, y, w: Math.max(1, Math.round(x1 * W) - x), h: Math.max(1, Math.round(y1 * H) - y) };
}
// Kvalitāte (gaišums, asums) iezīmētajam apgabalam — samazināts līdz 320 px (b1-core.js b1Quality)
function b1Check(src, crop) {
  const { W, H } = b1Size(src), r = b1Rect(W, H, crop), s = b1Fit(r.w, r.h, 320), cv = document.createElement('canvas');
  cv.width = s.w; cv.height = s.h;
  const g = cv.getContext('2d', { willReadFrequently: true });
  g.drawImage(src, r.x, r.y, r.w, r.h, 0, 0, s.w, s.h);
  return b1Quality(g.getImageData(0, 0, s.w, s.h).data, s.w, s.h);
}
// Foto (vai iezīmētais apgabals) → JPEG ≤ 1280 px bez EXIF (pārkodēts caur canvas)
async function b1Encode(src, crop) {
  const { W, H } = b1Size(src), r = b1Rect(W, H, crop);
  for (const [max, q] of [[B1_MAX_PX, 0.85], [1024, 0.75], [800, 0.7]]) {
    const s = b1Fit(r.w, r.h, max), cv = document.createElement('canvas');
    cv.width = s.w; cv.height = s.h;
    cv.getContext('2d').drawImage(src, r.x, r.y, r.w, r.h, 0, 0, s.w, s.h);
    const blob = await new Promise(res => cv.toBlob(res, 'image/jpeg', q));
    if (blob && blob.size <= B1_MAX_BYTES) return blob;
  }
  throw new Error('too_large');
}
function b1Base64(blob) {
  return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).replace(/^data:[^,]*,/, '')); r.onerror = rej; r.readAsDataURL(blob); });
}
// Kamera / faila izvēle (jāizsauc lietotāja pieskārienā)
function b1Pick() {
  return new Promise(resolve => {
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = 'image/*'; inp.setAttribute('capture', 'environment'); inp.hidden = true;
    let done = false;
    const fin = f => { if (done) return; done = true; inp.remove(); resolve(f || null); };
    inp.addEventListener('change', () => fin(inp.files && inp.files[0]));
    inp.addEventListener('cancel', () => fin(null));
    document.body.appendChild(inp);
    inp.click();
  });
}
// A7: konts (anonīms ir derīgs) un piekrišana serverī — pirms sūtīšanas.
// Audits 21.12 Nr. 4: piekrišanu dod TIKAI lietotājs (kartīte „Piekrītu un fotografēt” vai iestatījumi „Privātums”) — ierīcē
// czFeatureConsent; šeit to NEraksta, tikai pārbauda un, ja konts izveidots tikai tagad, nosūta serverim to pašu lietotāja izvēli
// (czFeatureConsentSave serverim sūta tikai, ja konts jau ir). Nav piekrišanas → need_consent (nekas netiek sūtīts).
// Piekrišana pieder tam kontam, ar kuru tā pirmoreiz nosūtīta (B1_OWNER_KEY): citam kontam (izrakstījās, ierakstījās cits,
// jauns anonīms konts) tā nav derīga — jautā vēlreiz (nevis ieraksta citam kontam „true” bez tā darbības).
const B1_OWNER_KEY = () => (typeof CZ_FEATURE_PREFIX === 'string' ? CZ_FEATURE_PREFIX : 'cz.feature.') + B1_CONSENT_KIND + '.user';
function b1Consented() { return typeof czFeatureConsent === 'function' && czFeatureConsent(B1_CONSENT_KIND) === true && !czFeatureNeedsConsent(B1_CONSENT_KIND, B1_CONSENT_VERSION); }
function b1ConsentForget() {
  try { localStorage.removeItem(CZ_FEATURE_PREFIX + B1_CONSENT_KIND); localStorage.removeItem(B1_OWNER_KEY()); } catch { /* */ }
  if (typeof czPrivacyRender === 'function') czPrivacyRender();
}
// Ierīces izvēle ↔ konts ↔ serveris: cits konts → piekrišana nav derīga; atsaukta (false) → serverim false (arī ja atsauca bez
// tīkla / bez sesijas — nosūta, tiklīdz ir sesija; syncConsent kešs nesūta divreiz)
function b1ConsentReconcile() {
  const a = typeof czAuthGet === 'function' ? czAuthGet() : null;
  if (!a || !a.hasSession || !a.hasSession()) return;
  let owner = null; try { owner = localStorage.getItem(B1_OWNER_KEY()); } catch { /* */ }
  if (owner && owner !== a.userId && czFeatureConsent(B1_CONSENT_KIND) === true) { b1ConsentForget(); return; }
  if (czFeatureConsent(B1_CONSENT_KIND) === false && a.syncConsent) a.syncConsent(B1_CONSENT_KIND, B1_CONSENT_VERSION, false).catch(() => {});
}
async function b1Auth() {
  if (!b1Consented()) throw Object.assign(new Error('need_consent'), { code: 'need_consent' });
  const a = typeof czAuthGet === 'function' ? czAuthGet() : null;
  let token = null;
  try { token = a && await a.token({ create: true }); } catch { token = null; }
  if (!a || !token) throw Object.assign(new Error('need_account'), { code: 'need_account' });
  let owner = null; try { owner = localStorage.getItem(B1_OWNER_KEY()); } catch { /* */ }
  if (owner && owner !== a.userId) { b1ConsentForget(); throw Object.assign(new Error('need_consent'), { code: 'need_consent' }); }
  if (!b1Consented()) throw Object.assign(new Error('need_consent'), { code: 'need_consent' });   // atsauca, kamēr veidoja kontu
  try { if (!owner) localStorage.setItem(B1_OWNER_KEY(), a.userId); } catch { /* */ }
  try { await a.syncConsent(B1_CONSENT_KIND, B1_CONSENT_VERSION, true); } catch { /* serveris pateiks no_consent */ }
  return { token, apikey: (typeof RIDES_CONFIG !== 'undefined' && RIDES_CONFIG && RIDES_CONFIG.anonKey) || '' };
}
async function b1Send(blob) {
  const au = await b1Auth();
  const body = JSON.stringify({ image: await b1Base64(blob) });
  if (!b1Consented()) throw Object.assign(new Error('need_consent'), { code: 'need_consent' });   // atsauca sūtīšanas brīdī
  const r = await fetch(window.CZ_B1_URL, { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + au.token, apikey: au.apikey },
    body, signal: AbortSignal.timeout ? AbortSignal.timeout(35000) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.ok) throw Object.assign(new Error(j.error || 'http_' + r.status), { code: j.error || '' });
  return j;
}

// Audits 21.12 Nr. 4: pirmajā reizē — piekrišana kopā ar darbību (consents.js czFeatureUse): mērķis un viena poga
// „Piekrītu un fotografēt”; „Atcelt” — nekas netiek saglabāts un sūtīts. Atsaukt — iestatījumos „Privātums” (b1ConsentInit).
const B1_USE = {
  title: 'Zīmju nolasīšana no foto',
  text: 'Foto (bez atrašanās vietas un citiem EXIF datiem) tiks nosūtīts Google Gemini ES datu centrā, lai nolasītu zīmes. Pēc nolasīšanas foto netiek glabāts serverī; lietotnē tas paliek tikai ierīces atmiņā un tiek izdzēsts, aizverot rezultātu. Lēmumu pieņem lietotne pēc Ceļu satiksmes noteikumiem — noteicošās ir zīmes uz vietas.',
  action: 'Piekrītu un fotografēt',
};
function b1Notice(p) {
  czFeatureUse({ id: B1_CONSENT_KIND, version: B1_CONSENT_VERSION, title: B1_USE.title, text: B1_USE.text, action: B1_USE.action, run: () => b1Shoot(p) });
}
// Iestatījumos „Privātums” (pirmajā ekrānā — nē): dot vai atsaukt tikpat viegli; atsaucot — serverī accepted=false
function b1ConsentInit() {
  if (!b1Enabled() || typeof czFeatureRegister !== 'function') return;
  czFeatureRegister({ id: B1_CONSENT_KIND, gate: false, name: 'Zīmju nolasīšana no foto',
    desc: 'Nofotografētās stāvēšanas zīmes nolasa Google Gemini (ES); foto netiek glabāts.',
    get: () => b1Consented(),
    set: on => czFeatureConsentSave(B1_CONSENT_KIND, !!on, { version: B1_CONSENT_VERSION, via: 'settings' }) });
  b1ConsentReconcile();
  const a = typeof czAuthGet === 'function' ? czAuthGet() : null;
  if (a && a.onChange) a.onChange(() => b1ConsentReconcile());
}
// Liela dzeltena poga stāvēšanas loga augšā; „Jauns” — līdz pirmajai izmantošanai
const B1_NEW_KEY = 'cz.b1.used';
function b1Button(p) {
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'pk-photo b1-big';
  b.title = 'AI nolasa zīmes no foto, lēmumu pieņem lietotne';
  b.innerHTML = B1_CAM_SVG.replace(/width="18" height="18"/, 'width="28" height="28"') + '<span class="b1-big-t"></span>';
  b.querySelector('.b1-big-t').textContent = p && p.b1 ? 'Nofotografē vēlreiz' : 'Nofotografē zīmi';
  let used = true;
  try { used = localStorage.getItem(B1_NEW_KEY) === '1'; } catch { /* */ }
  if (!used) { const n = document.createElement('span'); n.className = 'b1-new'; n.textContent = 'Jauns'; b.appendChild(n); }
  b.addEventListener('click', () => {
    try { localStorage.setItem(B1_NEW_KEY, '1'); } catch { /* */ }
    const n = b.querySelector('.b1-new'); if (n) n.remove();
    b1Start(p);
  });
  return b;
}
function b1Start(p) {
  if (!b1Enabled() || !p) return;
  if (!b1Consented()) { b1Notice(p); return; }
  b1Shoot(p);
}
// 21.12: pirms sūtīšanas — „Iezīmē zīmi” (velc pāri zīmēm; var sūtīt arī visu foto) un gaišuma / asuma pārbaude.
// Atrisina: { crop } — sūtīt; { again: true } — fotografēt vēlreiz; null — atcelts.
function b1Review(src) {
  return new Promise(resolve => {
    const { W, H } = b1Size(src);
    const box = document.createElement('div');
    box.className = 'b1-crop'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-label', 'Iezīmē zīmi');
    const head = document.createElement('div'); head.className = 'b1-crop-head';
    const h = document.createElement('b'); h.textContent = 'Iezīmē zīmi';
    const hint = document.createElement('p'); hint.textContent = 'Velc ar pirkstu pāri zīmei un visām plāksnītēm zem tās — vai sūti visu foto.';
    head.append(h, hint);
    const stage = document.createElement('div'); stage.className = 'b1-crop-stage';
    const cv = document.createElement('canvas'); cv.className = 'b1-crop-img';
    const k = Math.min(1, 1600 / Math.max(W, H)); cv.width = Math.round(W * k); cv.height = Math.round(H * k);
    cv.getContext('2d').drawImage(src, 0, 0, cv.width, cv.height);
    const sel = document.createElement('div'); sel.className = 'b1-crop-sel'; sel.hidden = true;
    stage.append(cv, sel);
    const warn = document.createElement('p'); warn.className = 'b1-crop-warn'; warn.setAttribute('role', 'alert'); warn.hidden = true;
    const row = document.createElement('div'); row.className = 'b1-crop-row';
    const btn = (cls, t) => { const b = document.createElement('button'); b.type = 'button'; b.className = cls; b.textContent = t; return b; };
    const send = btn('pk-btn b1-go', 'Sūtīt visu foto'), again = btn('link-btn b1-again', 'Nofotografē vēlreiz'), cancel = btn('link-btn b1-cancel', 'Atcelt');
    row.append(send, again, cancel);
    box.append(head, stage, warn, row);
    document.body.appendChild(box);
    let crop = null, start = null, forced = false;
    const done = v => { box.remove(); document.removeEventListener('keydown', esc); resolve(v); };
    const esc = e => { if (e.key === 'Escape') done(null); };
    document.addEventListener('keydown', esc);
    const pt = e => { const b = cv.getBoundingClientRect(); return [Math.min(1, Math.max(0, (e.clientX - b.left) / b.width)), Math.min(1, Math.max(0, (e.clientY - b.top) / b.height))]; };
    const draw = () => {
      if (!crop) { sel.hidden = true; send.textContent = 'Sūtīt visu foto'; return; }
      const b = cv.getBoundingClientRect(), sb = stage.getBoundingClientRect();
      Object.assign(sel.style, { left: (b.left - sb.left + Math.min(crop[0], crop[2]) * b.width) + 'px', top: (b.top - sb.top + Math.min(crop[1], crop[3]) * b.height) + 'px',
        width: Math.abs(crop[2] - crop[0]) * b.width + 'px', height: Math.abs(crop[3] - crop[1]) * b.height + 'px' });
      sel.hidden = false; send.textContent = 'Sūtīt iezīmēto';
    };
    cv.addEventListener('pointerdown', e => { e.preventDefault(); cv.setPointerCapture(e.pointerId); start = pt(e); crop = null; draw(); });
    cv.addEventListener('pointermove', e => { if (!start) return; const q = pt(e); crop = [start[0], start[1], q[0], q[1]]; draw(); });
    cv.addEventListener('pointerup', () => {
      start = null;
      // Pārāk mazs — kā pieskāriens: viss foto
      if (crop && (Math.abs(crop[2] - crop[0]) < 0.06 || Math.abs(crop[3] - crop[1]) < 0.06)) crop = null;
      forced = false; warn.hidden = true; box.classList.remove('b1-bad'); draw();
    });
    send.addEventListener('click', () => {
      const c = crop ? [Math.min(crop[0], crop[2]), Math.min(crop[1], crop[3]), Math.max(crop[0], crop[2]), Math.max(crop[1], crop[3])] : null;
      if (!forced) {
        let q = null;
        try { q = b1Check(src, c); } catch { q = null; }
        if (q && (q.dark || q.blurry)) {
          warn.textContent = q.dark ? 'Par tumšu — ieslēdz zibspuldzi vai pieej tuvāk.' : 'Foto ir izplūdis — turi telefonu mierīgi un pieej tuvāk.';
          warn.hidden = false; forced = true; send.textContent = 'Sūtīt tik un tā'; box.classList.add('b1-bad'); again.focus();
          return;
        }
      }
      done({ crop: c });
    });
    again.addEventListener('click', () => done({ again: true }));
    cancel.addEventListener('click', () => done(null));
    send.focus();
  });
}
async function b1Shoot(p) {
  let file = null, src = null, pick = null;
  for (;;) {
    // Audits 21.12 Nr. 26 (V5): braucot (≥ 10 km/h) fotografēt nevar — tā pati kartīte ar „Esmu pasažieris” (drive-lock.js)
    if (typeof czDriveLockBlock === 'function' && czDriveLockBlock('camera')) return;
    file = await b1Pick();
    if (!file || parkCur !== p) return;                            // pa to laiku pārbaudīta cita vieta
    try { src = await b1Open(file); } catch { parkToast(B1_ERR.bad_image, true); return; }
    pick = await b1Review(src);
    if (pick && pick.again) { if (src.close) src.close(); continue; }
    break;
  }
  if (!pick || parkCur !== p) { if (src && src.close) src.close(); return; }
  const body = $('parkBody');
  const wait = document.createElement('div'); wait.className = 'b1-wait'; wait.setAttribute('role', 'status');
  wait.textContent = 'Nolasu zīmes no foto…';
  body.prepend(wait);
  try {
    let blob;
    try { blob = await b1Encode(src, pick.crop); } finally { if (src.close) src.close(); }
    const res = await b1Send(blob);
    if (parkCur !== p) return;
    // 21.12: „Kāpēc tā?” — nosūtītais (samazinātais / iezīmētais) foto TIKAI atmiņā līdz kartītes aizvēršanai
    b1Forget(p);
    p.b1Img = URL.createObjectURL(blob);
    p.b1 = res.read;
    p.verdict = b1Decide(p.ctx, res.read, new Date());
    const car = parkLoadCar();
    if (car && distM(car.lat, car.lng, p.lat, p.lng) < 25) parkSaveCar(p);   // saglabātajai mašīnai — jaunā atbilde
    parkRender();
    parkDrawZone();
  } catch (e) {
    wait.remove();
    if (e && (e.code === 'no_consent' || e.code === 'need_consent')) {   // A7: serverī / ierīcē piekrišanas nav — jautā lietotājam vēlreiz
      // no_consent (serverī nav / atsaukts / vecāka versija): ierīces „true” vairs neder; need_consent: ierīces izvēli (arī
      // atsaukumu „false”) nemaina — tikai parāda kartīti
      if (e.code === 'no_consent') { try { localStorage.removeItem('cz.consent.sent.' + B1_CONSENT_KIND); } catch { /* */ } b1ConsentForget(); }
      if (parkCur === p) b1Notice(p);
      return;
    }
    parkToast(B1_ERR[e && (e.code || e.message)] || 'Neizdevās nolasīt zīmes — pārbaudi internetu un mēģini vēlreiz.', true);
  }
}

// ---------- 21.12: atļaujas (TIKAI šajā ierīcē; uz serveri netiek sūtītas) ----------
const B1_PERMITS_KEY = 'cz.b1.permits';
// Audits 21.12 Nr. 3: klienta atļaujas bez veikala (agrākās versijas) nekad nesakrīt — izmet
function b1PermitsLoad() {
  try {
    const a = JSON.parse(localStorage.getItem(B1_PERMITS_KEY) || '[]');
    return Array.isArray(a) ? a.filter(x => x && typeof x.kind === 'string' && B1_PERMIT_KINDS.includes(x.kind)).map(x => ({ kind: x.kind, name: String(x.name || '').slice(0, 120) })).filter(x => x.kind !== 'customers' || x.name.trim()) : [];
  } catch { return []; }
}
function b1PermitsSave(list) { try { localStorage.setItem(B1_PERMITS_KEY, JSON.stringify(list.slice(0, 30))); } catch { /* */ } }
function b1PermitAdd(kind, name) {
  const list = b1PermitsLoad(), n = String(name || '').trim().slice(0, 120);
  if (!B1_PERMIT_KINDS.includes(kind)) return false;
  if ((kind === 'permit' || kind === 'residents' || kind === 'customers') && !n) return false;   // audits 21.12 Nr. 3: klientam — veikals
  if (!list.some(x => x.kind === kind && x.name.toLowerCase() === n.toLowerCase())) list.push({ kind, name: n });
  b1PermitsSave(list);
  return true;
}
function b1PermitRemove(i) { const list = b1PermitsLoad(); list.splice(i, 1); b1PermitsSave(list); }
const B1_PERMIT_SUB = { permit: 'atļauja', residents: 'iedzīvotāja atļauja', disabled: 'invalīdiem', ev: 'elektroauto', customers: 'klients' };
// Foto tikai atmiņā: aizverot kartīti vai uzņemot jaunu — izdzēš
function b1Forget(p) { if (p && p.b1Img) { try { URL.revokeObjectURL(p.b1Img); } catch { /* */ } p.b1Img = null; } }
function b1Redecide(p) {
  if (!p || !p.b1) return;
  p.verdict = b1Decide(p.ctx, p.b1, new Date());
  parkRender();
  parkDrawZone();
}
// Atļaujas forma (kartītē un iestatījumos)
function b1PermitForm(pre, onSave, onCancel) {
  const f = document.createElement('div'); f.className = 'b1-pform';
  const kl = document.createElement('label'); kl.className = 'b1-pf-row';
  const kt = document.createElement('span'); kt.textContent = 'Veids';
  const sel = document.createElement('select'); sel.className = 'set-select b1-pf-kind';
  for (const k of B1_PERMIT_KINDS) { const o = document.createElement('option'); o.value = k; o.textContent = B1_PERMIT_NAME[k]; sel.appendChild(o); }
  sel.value = pre && pre.kind ? pre.kind : 'permit';
  kl.append(kt, sel);
  const nl = document.createElement('label'); nl.className = 'b1-pf-row';
  const nt = document.createElement('span'); nt.textContent = 'Nosaukums kā uz zīmes';
  const inp = document.createElement('input'); inp.type = 'text'; inp.className = 'b1-pf-name'; inp.maxLength = 120; inp.autocomplete = 'off';
  inp.placeholder = 'piem. DzĪB "Anniņmuižas nami"'; inp.value = pre && pre.name ? pre.name : '';
  nl.append(nt, inp);
  const err = document.createElement('p'); err.className = 'b1-pf-err'; err.setAttribute('role', 'alert'); err.hidden = true;
  const note = document.createElement('p'); note.className = 'b1-pf-note'; note.textContent = 'Glabājas tikai šajā ierīcē, uz serveri netiek sūtīta.';
  const row = document.createElement('div'); row.className = 'b1-row';
  const ok = document.createElement('button'); ok.type = 'button'; ok.className = 'pk-btn b1-pf-save'; ok.textContent = 'Saglabāt atļauju';
  row.appendChild(ok);
  if (onCancel) { const no = document.createElement('button'); no.type = 'button'; no.className = 'link-btn'; no.textContent = 'Atcelt'; no.addEventListener('click', onCancel); row.appendChild(no); }
  // Audits 21.12 Nr. 3: klienta atļaujai vajag veikala nosaukumu (bez tā der jebkuram „tikai klientiem” — nepareizs „JĀ”)
  const named = () => sel.value === 'permit' || sel.value === 'residents' || sel.value === 'customers';
  const shop = () => sel.value === 'customers';
  const sync = () => {
    nl.hidden = !named(); err.hidden = true;
    nt.textContent = shop() ? 'Veikals kā uz zīmes' : 'Nosaukums kā uz zīmes';
    inp.placeholder = shop() ? 'piem. LIDL' : 'piem. DzĪB "Anniņmuižas nami"';
  };
  sel.addEventListener('change', sync); inp.addEventListener('input', () => { err.hidden = true; });
  sync();
  ok.addEventListener('click', () => {
    if (named() && !inp.value.trim()) { err.textContent = shop() ? 'Ieraksti veikala nosaukumu, kā tas rakstīts uz zīmes.' : 'Ieraksti atļaujas nosaukumu, kā tas rakstīts uz zīmes.'; err.hidden = false; inp.focus(); return; }
    if (b1PermitAdd(sel.value, named() ? inp.value : '')) onSave();
  });
  f.append(kl, nl, err, note, row);
  return f;
}
// Kartītē: „Kāpēc tā?” (foto ar rāmjiem) + „Man ir šī atļauja” / „Noņemt atļauju”
function b1CardExtras(p, body) {
  const v = p.verdict;
  if (p.b1Img) {
    const w = document.createElement('figure'); w.className = 'b1-why';
    const cap = document.createElement('figcaption'); cap.className = 'b1-why-t';
    const main = (v.b1Boxes || []).filter(b => b.main);
    cap.textContent = main.length ? 'Kāpēc tā? Lēmums no iezīmētās zīmes' : 'Kāpēc tā? Tavs foto';
    const st = document.createElement('div'); st.className = 'b1-why-img';
    const im = document.createElement('img'); im.alt = 'Tavs foto ar nolasītajām zīmēm'; im.src = p.b1Img;
    st.appendChild(im);
    for (const b of v.b1Boxes || []) {
      const r = document.createElement('span'); r.className = 'b1-why-box' + (b.main ? ' main' : '');
      Object.assign(r.style, { top: b.box[0] / 10 + '%', left: b.box[1] / 10 + '%', height: (b.box[2] - b.box[0]) / 10 + '%', width: (b.box[3] - b.box[1]) / 10 + '%' });
      r.title = b.label;
      st.appendChild(r);
    }
    w.append(cap, st);
    body.appendChild(w);
  }
  const have = v.reasons.some(r => /^Tava atļauja sakrīt ar zīmi/.test(r.text));
  if (v.b1Ask && !have) {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'pk-btn b1-iperm'; b.textContent = 'Man ir šī atļauja';
    b.addEventListener('click', () => {
      const f = b1PermitForm(v.b1Ask, () => b1Redecide(p), () => { f.replaceWith(b); b.focus(); });
      b.replaceWith(f);
      const n = f.querySelector('.b1-pf-name'); (n && !n.closest('[hidden]') ? n : f.querySelector('select')).focus();
    });
    body.appendChild(b);
  } else if (have) {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'link-btn b1-noperm'; b.textContent = 'Pārvaldīt atļaujas';
    b.addEventListener('click', () => { if (typeof czOpenSettings === 'function') { czOpenSettings('permits'); b1PermitsPage(); } });
    body.appendChild(b);
  }
}
// Iestatījumi → „Manas atļaujas” (redzams tikai, kur B1 ieslēgts)
function b1PermitsPage() {
  const list = $('permitsList');
  if (!list) return;
  list.textContent = '';
  const items = b1PermitsLoad();
  if (!items.length) { const e = document.createElement('p'); e.className = 'b1-pf-empty'; e.textContent = 'Vēl nav saglabātu atļauju.'; list.appendChild(e); }
  items.forEach((x, i) => {
    const r = document.createElement('div'); r.className = 'set-row b1-perm-row';
    const t = document.createElement('span'); t.className = 'set-txt';
    const b = document.createElement('b'); b.textContent = x.name || B1_PERMIT_NAME[x.kind];
    const sm = document.createElement('small'); sm.textContent = B1_PERMIT_SUB[x.kind];
    t.append(b, sm);
    const del = document.createElement('button'); del.type = 'button'; del.className = 'link-btn'; del.textContent = 'Dzēst';
    del.setAttribute('aria-label', 'Dzēst atļauju');
    del.addEventListener('click', () => { b1PermitRemove(i); b1PermitsPage(); if (parkCur && parkCur.b1) b1Redecide(parkCur); });
    r.append(t, del);
    list.appendChild(r);
  });
  const add = $('permitAddBox');
  if (add && !add.firstChild) add.appendChild(b1PermitForm(null, () => { add.textContent = ''; b1PermitsPage(); if (parkCur && parkCur.b1) b1Redecide(parkCur); }, null));
}
function b1PermitsInit() {
  b1ConsentInit();
  const row = $('permitsRow');
  if (!row) return;
  row.hidden = !b1Enabled();
  row.addEventListener('click', () => b1PermitsPage());
}
if (typeof document !== 'undefined') { if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', b1PermitsInit); else b1PermitsInit(); }

if (typeof module !== 'undefined') module.exports = { b1Fit, b1Enabled, b1Rect };
