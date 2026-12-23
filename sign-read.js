// Ceļa Zīmes — B1 (01.12.2026): „Nofotografē zīmes” stāvēšanas kartītē → AI nolasa zīmes → „JĀ līdz … / NĒ / NEVAR DROŠI NOTEIKT”.
//   • TIKAI PREVIEW (window.CZ_PREVIEW un window.CZ_B1_URL no tools/build-preview.mjs; testa projekts cela-zimes-test).
//     Produkcijas lietotnē poga neparādās, un nekas netiek sūtīts.
//   • Kamera: <input type=file accept=image/* capture=environment> (telefona kamera; datorā — faila izvēle).
//   • Pirms sūtīšanas foto tiek pagriezts pēc EXIF orientācijas, samazināts līdz ≤ 1280 px un pārkodēts JPEG — EXIF (arī GPS,
//     ierīce, laiks) NEPALIEK; serveris to pārbauda vēlreiz. Foto netiek saglabāts ne telefonā, ne serverī.
//   • Lēmums — b1-core.js (parking.js parkVerdict); kartīte, atgādinājums, kalendārs un „Te noliku mašīnu” — park-gl.js.
//   • A7 (audits 09.12): sūta tikai ar kontu (lietotāja JWT) un pēc piekrišanas, kas ierakstīta serverī (user_consents
//     'parking_photo'); serveris pārbauda abus un skaita kvotu pie konta.
// Klasisks skripts (vēlā ielāde) pēc park-gl.js un b1-core.js.
const B1_CONSENT_KIND = 'parking_photo', B1_CONSENT_VERSION = '1';
const B1_MAX_PX = 1280, B1_MAX_BYTES = 1100000, B1_NOTICE_KEY = 'cz.b1.notice';
const B1_CAM_SVG = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M8.5 5.5 9.8 4h4.4l1.3 1.5H19a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7.5a2 2 0 0 1 2-2Z" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/><circle cx="12" cy="12.6" r="3.6" fill="none" stroke="currentColor" stroke-width="1.9"/></svg>';
const B1_ERR = {
  daily_limit: 'Šodienas foto nolasīšanas limits ir sasniegts — mēģini rīt.',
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
// Foto → JPEG ≤ 1280 px bez EXIF (pārkodēts caur canvas)
async function b1Shrink(file) {
  let src = null, url = null;
  try { src = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
  catch {
    url = URL.createObjectURL(file);
    src = new Image(); src.src = url;
    await src.decode();
  }
  try {
    const W = src.width || src.naturalWidth, H = src.height || src.naturalHeight;
    for (const [max, q] of [[B1_MAX_PX, 0.85], [1024, 0.75], [800, 0.7]]) {
      const s = b1Fit(W, H, max), cv = document.createElement('canvas');
      cv.width = s.w; cv.height = s.h;
      cv.getContext('2d').drawImage(src, 0, 0, s.w, s.h);
      const blob = await new Promise(res => cv.toBlob(res, 'image/jpeg', q));
      if (blob && blob.size <= B1_MAX_BYTES) return blob;
    }
    throw new Error('too_large');
  } finally {
    if (src && src.close) src.close();
    if (url) URL.revokeObjectURL(url);
  }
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
// A7: konts (anonīms ir derīgs) un piekrišana serverī — pirms sūtīšanas
async function b1Auth() {
  const a = typeof czAuthGet === 'function' ? czAuthGet() : null;
  let token = null;
  try { token = a && await a.token({ create: true }); } catch { token = null; }
  if (!a || !token) throw Object.assign(new Error('need_account'), { code: 'need_account' });
  try { await a.syncConsent(B1_CONSENT_KIND, B1_CONSENT_VERSION, true); } catch { /* serveris pateiks no_consent */ }
  return { token, apikey: (typeof RIDES_CONFIG !== 'undefined' && RIDES_CONFIG && RIDES_CONFIG.anonKey) || '' };
}
async function b1Send(blob) {
  const au = await b1Auth();
  const r = await fetch(window.CZ_B1_URL, { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + au.token, apikey: au.apikey },
    body: JSON.stringify({ image: await b1Base64(blob) }), signal: AbortSignal.timeout ? AbortSignal.timeout(35000) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.ok) throw Object.assign(new Error(j.error || 'http_' + r.status), { code: j.error || '' });
  return j;
}

// Pirmajā reizē — īss paziņojums (PREVIEW; galīgo tekstu un piekrišanu apstiprinās jurists)
function b1Notice(p) {
  const body = $('parkBody');
  if (!body || body.querySelector('.b1-notice')) return;
  const box = document.createElement('div');
  box.className = 'b1-notice'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', 'Zīmju nolasīšana no foto');
  const h = document.createElement('b'); h.textContent = 'Zīmju nolasīšana no foto (PREVIEW)';
  const t = document.createElement('p');
  t.textContent = 'Foto (bez atrašanās vietas un citiem EXIF datiem) tiks nosūtīts Google Gemini ES datu centrā, lai nolasītu zīmes. Foto netiek saglabāts. Lēmumu pieņem lietotne pēc Ceļu satiksmes noteikumiem — noteicošās ir zīmes uz vietas.';
  const s = document.createElement('p'); s.className = 'b1-draft'; s.textContent = 'Melnraksts — galīgo tekstu apstiprinās jurists.';
  const row = document.createElement('div'); row.className = 'b1-row';
  const ok = document.createElement('button'); ok.type = 'button'; ok.className = 'pk-btn b1-go'; ok.textContent = 'Turpināt';
  const no = document.createElement('button'); no.type = 'button'; no.className = 'link-btn'; no.textContent = 'Atcelt';
  ok.addEventListener('click', () => { try { localStorage.setItem(B1_NOTICE_KEY, '1'); } catch { /* */ } box.remove(); b1Shoot(p); });
  no.addEventListener('click', () => box.remove());
  row.append(ok, no); box.append(h, t, s, row);
  body.prepend(box);
  ok.focus();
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
  let seen = false;
  try { seen = localStorage.getItem(B1_NOTICE_KEY) === '1'; } catch { /* */ }
  if (!seen) { b1Notice(p); return; }
  b1Shoot(p);
}
async function b1Shoot(p) {
  const file = await b1Pick();
  if (!file) return;
  if (parkCur !== p) return;                                       // pa to laiku pārbaudīta cita vieta
  const body = $('parkBody');
  const wait = document.createElement('div'); wait.className = 'b1-wait'; wait.setAttribute('role', 'status');
  wait.textContent = 'Nolasu zīmes no foto…';
  body.prepend(wait);
  try {
    const blob = await b1Shrink(file);
    const res = await b1Send(blob);
    if (parkCur !== p) return;
    p.b1 = res.read;
    p.verdict = b1Decide(p.ctx, res.read, new Date());
    const car = parkLoadCar();
    if (car && distM(car.lat, car.lng, p.lat, p.lng) < 25) parkSaveCar(p);   // saglabātajai mašīnai — jaunā atbilde
    parkRender();
    parkDrawZone();
  } catch (e) {
    wait.remove();
    if (e && e.code === 'no_consent') {                             // A7: serverī piekrišanas nav — jautā vēlreiz
      try { localStorage.removeItem(B1_NOTICE_KEY); localStorage.removeItem('cz.consent.sent.' + B1_CONSENT_KIND); } catch { /* */ }
      if (parkCur === p) b1Notice(p);
      return;
    }
    parkToast(B1_ERR[e && (e.code || e.message)] || 'Neizdevās nolasīt zīmes — pārbaudi internetu un mēģini vēlreiz.', true);
  }
}

if (typeof module !== 'undefined') module.exports = { b1Fit, b1Enabled };
