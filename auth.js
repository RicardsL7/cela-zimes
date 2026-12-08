// Ceļa Zīmes — vienota pieteikšanās (Supabase Auth) kopbraucieniem un ātruma dalīšanai.
//
// Principi (F1):
//   • Atverot lietotni, konts NETIEK veidots. Esoša sesija tiek tikai atjaunota.
//   • Jaunu (anonīmu) kontu izveido tikai pēc lietotāja darbības — atverot „Kopā”, ziņojot par
//     notikumu vai ieslēdzot ātruma dalīšanu — un tikai tad, ja lietotājs ir piekritis noteikumiem un privātuma politikai.
//   • Anonīmu kontu var „saglabāt” ar e-pastu (Magic Link) vai Google — lietotāja ID nemainās.
//   • Ja e-pasts jau pieder citam kontam: pieslēdzas tam, un anonīmā konta dati tiek pārcelti
//     ar vienreizēju pārcelšanas kodu (SQL funkcijas supabase/rides-7-account.sql).
// Viena sesija visām funkcijām: localStorage "cz.auth.session" (vecās cz.rides.session /
// cz.traffic.session tiek pārņemtas, nevis izmestas).

const CZ_TERMS_VERSION = '2026-11-29';        // tarifs licencētiem pārvadātājiem (iepr. 2026-11-08b — B03 izdevumu dalīšana)
const CZ_PRIVACY_VERSION = '2026-11-29';      // pārvadātāja licences dati, maršruta garums (iepr. 2026-11-10c — B08 radaru balsis)
// B23: piekrišanu prasošās izmaiņas — tās pašas, kas privacy.html / terms.html „Izmaiņas” (tests pārbauda; jaunākā augšā).
// Piekrišanas logs (ja agrāk piekrita vecākai versijai) parāda, kas mainījies kopš tās — lai nav „Piekrītu” bez lasīšanas.
// KĀRTĪBA: nebūtisks precizējums → lapā ieraksts „(precizējums, bez jaunas piekrišanas)”, versiju NEMAINA, šeit nepievieno.
// Būtiskas izmaiņas krāj un izlaiž kopā (abus dokumentus vienā dienā): starp laidieniem ≥ 14 dienas (tests). README — B23.
const CZ_POLICY_CHANGES = [
  { doc: 'terms', v: '2026-11-29', text: 'Braucieni ar licencētiem pārvadātājiem — cena pēc tarifa (iekāpšana + km + minūtes); kopbraucieni bez licences — kā līdz šim.' },
  { doc: 'privacy', v: '2026-11-29', text: 'Pārvadātāja licences dati (ja šoferis tos iesniedz); maršruta garums un laiks cenas aprēķinam.' },
  { doc: 'privacy', v: '2026-11-10c', text: 'Ziņot par radariem var tikai ar (anonīmu) kontu; ieraksts, kurš konts ziņoja, glabājas 30 dienas.' },
  { doc: 'privacy', v: '2026-11-10b', text: 'Pārbaude, ka neesi robots (Cloudflare Turnstile); anonīmi konti, kas 180 dienas nav lietoti, tiek dzēsti.' },
  { doc: 'privacy', v: '2026-11-10', text: 'Pilns ārējo karšu pakalpojumu saraksts un to valstis.' },
  { doc: 'privacy', v: '2026-11-08b', text: 'Tava vieta citu kartē — atsevišķa izvēle, noklusēti izslēgta.' },
  { doc: 'terms', v: '2026-11-08b', text: 'Kopbrauciens — ceļa izdevumu dalīšana; cena ne vairāk kā ~12 c/km.' },
  { doc: 'privacy', v: '2026-11-08', text: 'Kas pēc konta dzēšanas paliek otram brauciena dalībniekam.' },
  { doc: 'terms', v: '2026-11-08', text: 'Konta dzēšana — kas paliek otram dalībniekam un kad kontu uz laiku nevar dzēst.' },
];
// Kas mainījies kopš agrāk apstiprinātās versijas (versijas salīdzina kā tekstu: 2026-11-08 < 2026-11-08b < 2026-11-10)
// A1 (01.12.2026): „ir mainīti” un saraksts — tikai, ja saglabātā piekrišana ir īsta (abas versijas „GGGG-MM-DD[burts]”,
// ne jaunākas par pašreizējo). Bojāts, tukšs vai svešs ieraksts (piem. cita lietotne tajā pašā adresē) → kā jaunam lietotājam.
const CZ_VER_RE = /^\d{4}-\d{2}-\d{2}[a-z]?$/;
function czConsentPrevValid(prev) {
  if (!prev || typeof prev !== 'object') return false;
  const ok = (v, cur) => typeof v === 'string' && CZ_VER_RE.test(v) && v <= cur;
  return ok(prev.terms, CZ_TERMS_VERSION) && ok(prev.privacy, CZ_PRIVACY_VERSION);
}
function czPolicyChangesSince(prev) {
  if (!czConsentPrevValid(prev)) return [];
  return CZ_POLICY_CHANGES.filter(c => c.v > String((c.doc === 'terms' ? prev.terms : prev.privacy) || ''));
}
const CZ_AUTH_KEY = 'cz.auth.session';
// A1: preview (ricardsl7.github.io) glabā savu piekrišanu — nesajaucas ar veco vietni tajā pašā adresē
const CZ_CONSENT_KEY = (typeof window !== 'undefined' && window.CZ_PREVIEW === true) ? 'cz.preview.consent' : 'cz.consent';
const CZ_TRANSFER_KEY = 'cz.auth.transfer';

// ---------- Piekrišana noteikumiem ----------
function czConsentGet(storage) {
  try { return JSON.parse(storage.getItem(CZ_CONSENT_KEY) || 'null'); } catch { return null; }
}
function czConsentOk(storage = (typeof localStorage !== 'undefined' ? localStorage : null)) {
  const c = storage && czConsentGet(storage);
  return !!(c && c.terms === CZ_TERMS_VERSION && c.privacy === CZ_PRIVACY_VERSION);
}
function czConsentSave(storage) {
  const c = { terms: CZ_TERMS_VERSION, privacy: CZ_PRIVACY_VERSION, at: new Date().toISOString() };
  try { storage.setItem(CZ_CONSENT_KEY, JSON.stringify(c)); } catch { /* */ }
  return c;
}

// JWT saturs (bez pārbaudes — tikai lai zinātu ID / e-pastu; tiesības pārbauda serveris)
function czJwt(token) {
  try {
    const p = String(token).split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const s = typeof atob === 'function' ? atob(p) : Buffer.from(p, 'base64').toString('binary');
    return JSON.parse(decodeURIComponent(escape(s)));
  } catch { return null; }
}

// Atgriešanās no e-pasta saites / Google: #access_token=…&refresh_token=… vai #error=…
function czParseAuthReturn(hash, search = '') {
  const h = new URLSearchParams(String(hash || '').replace(/^#/, ''));
  const q = new URLSearchParams(String(search || '').replace(/^\?/, ''));
  const get = k => h.get(k) || q.get(k);
  if (get('error') || get('error_code')) {
    return { error: get('error_code') || get('error'), description: get('error_description') || '' };
  }
  if (h.get('access_token') && h.get('refresh_token')) {
    return { session: { access_token: h.get('access_token'), refresh_token: h.get('refresh_token'), expires_in: Number(h.get('expires_in')) || 3600 },
      type: h.get('type') || '' };
  }
  if (h.get('message')) return { message: h.get('message') };       // piem. „apstiprini arī otru e-pastu”
  return null;
}

// Saprotams kļūdas teksts (bez API tekstiem)
function czAuthErrorText(code, status) {
  const c = String(code || '');
  if (/otp_expired|expired/.test(c)) return 'Saite vairs nav derīga (tā der 1 stundu un tikai vienu reizi). Pieprasi jaunu saiti.';
  if (/access_denied/.test(c)) return 'Pieslēgšanās tika atcelta vai saite nav derīga. Pamēģini vēlreiz.';
  if (/rate_limit|over_email/.test(c) || status === 429) return 'Pārāk daudz mēģinājumu. Pagaidi dažas minūtes un mēģini vēlreiz.';
  if (/email_exists|already/.test(c)) return 'Šis e-pasts jau pieder citam kontam.';
  if (/identity_already_exists/.test(c)) return 'Šis Google konts jau ir piesaistīts citam kontam.';
  if (/invalid_email|email_address_invalid|validation/.test(c)) return 'E-pasta adrese izskatās nepareiza.';
  if (/not_authorized|address_not_authorized/.test(c)) return 'Uz šo adresi pagaidām nevar nosūtīt e-pastu (lietotne vēl testēšanā).';
  if (/anonymous_provider_disabled/.test(c)) return 'Serverī šobrīd nevar izveidot anonīmu kontu (anonīmie konti izslēgti).';
  if (/captcha_needed/.test(c)) return 'Vajag īsu pārbaudi, ka neesi robots. Kad esi apstājies, mēģini vēlreiz.';
  if (/captcha_cancel/.test(c)) return 'Pārbaude atcelta. Mēģini vēlreiz, kad esi gatavs.';
  if (/captcha/.test(c)) return 'Neizdevās pārbaude, ka neesi robots. Pārlādē lapu un mēģini vēlreiz.';
  if (/network/.test(c)) return 'Nav interneta savienojuma. Pārbaudi to un mēģini vēlreiz.';
  return 'Neizdevās. Pamēģini vēlreiz vēlāk.';
}
const czEmailOk = e => /^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,24}$/i.test(String(e || '').trim());

class CzAuth {
  constructor(cfg, opts = {}) {
    this.url = cfg.url.replace(/\/$/, ''); this.key = cfg.anonKey;
    this.storage = opts.storage || (typeof localStorage !== 'undefined' ? localStorage : null);
    this.fetch = opts.fetch || ((...a) => fetch(...a));
    // B07: CAPTCHA žetona avots (Turnstile — captcha.js). Tukšs captchaSiteKey → bez CAPTCHA (kā līdz šim).
    // Ja Cloudflare prasa darbību (reti), logu rāda tikai, ja lietotājs NEbrauc — braucot kļūda 'captcha_needed'.
    this.captcha = opts.captcha !== undefined ? opts.captcha
      : (cfg.captchaSiteKey ? o => (typeof czCaptchaToken === 'function' ? czCaptchaToken(cfg.captchaSiteKey, document, o)
                                                                         : Promise.reject(Object.assign(new Error('captcha'), { code: 'captcha' }))) : null);
    this.isMoving = opts.isMoving || (() => typeof state !== 'undefined' && !!state && !!state.me && state.me.speedKmh > 10);
    this.session = null; this.listeners = new Set(); this._refreshing = null;
    this._load();
  }
  // ---------- Sesija ----------
  _load() {
    const read = k => { try { return JSON.parse(this.storage.getItem(k) || 'null'); } catch { return null; } };
    let s = read(CZ_AUTH_KEY);
    if (!s) {                                   // pāreja no vecajām atsevišķajām sesijām — dati nepazūd
      const r = read('cz.rides.session'), t = read('cz.traffic.session');
      if (r && r.refresh_token) s = { access_token: r.access_token, refresh_token: r.refresh_token, expires_at: r.expires_at || 0, user_id: r.user_id };
      else if (t && t.refresh) s = { access_token: t.token, refresh_token: t.refresh, expires_at: t.exp || 0, user_id: (czJwt(t.token) || {}).sub || null };
      if (s) this._save(s);
    }
    if (s && s.refresh_token) { this.session = s; this._claims(); }
  }
  _claims() {
    const j = czJwt(this.session && this.session.access_token) || {};
    if (j.sub) this.session.user_id = j.sub;
    this.session.email = j.email || '';
    this.session.anon = j.is_anonymous !== false && !j.email;
  }
  _save(s) { try { this.storage.setItem(CZ_AUTH_KEY, JSON.stringify(s)); } catch { /* */ } }
  _keep(s) {
    this.session = { access_token: s.access_token, refresh_token: s.refresh_token, expires_at: Date.now() + (s.expires_in || 3600) * 1000, user_id: s.user ? s.user.id : null };
    this._claims(); this._save(this.session); this._emit();
  }
  _clear() {
    this.session = null;
    for (const k of [CZ_AUTH_KEY, 'cz.rides.session', 'cz.traffic.session']) { try { this.storage.removeItem(k); } catch { /* */ } }
    this._emit();
  }
  _emit() { for (const f of this.listeners) { try { f(this.session); } catch { /* */ } } }
  onChange(f) { this.listeners.add(f); return () => this.listeners.delete(f); }
  get userId() { return this.session ? this.session.user_id : null; }
  get isAnon() { return !!(this.session && this.session.anon); }
  get email() { return this.session ? this.session.email : ''; }
  hasSession() { return !!(this.session && this.session.refresh_token); }

  _h(extra = {}, auth = true) {
    const h = { apikey: this.key, 'content-type': 'application/json', ...extra };
    if (auth && this.session) h.Authorization = 'Bearer ' + this.session.access_token;
    return h;
  }
  async _req(path, { method = 'GET', body, auth = true, query } = {}) {
    let r;
    const q = query ? '?' + new URLSearchParams(query).toString() : '';
    try { r = await this.fetch(this.url + '/auth/v1/' + path + q, { method, headers: this._h({}, auth), body: body ? JSON.stringify(body) : undefined }); }
    catch { const e = new Error('network'); e.code = 'network'; throw e; }
    const t = await r.text(); let j = null; try { j = t ? JSON.parse(t) : null; } catch { /* */ }
    if (!r.ok) { const e = new Error('auth ' + r.status); e.status = r.status; e.code = (j && (j.error_code || j.code || j.error)) || String(r.status); throw e; }
    return j;
  }
  // B07: Supabase Auth ar CAPTCHA — /signup un /otp vajag žetonu (gotrue_meta_security). Bez CAPTCHA — nekas.
  async _security(interactive = true) {
    if (!this.captcha) return {};
    let moving = false; try { moving = !!this.isMoving(); } catch { /* */ }
    const t = await this.captcha({ interactive: interactive && !moving });
    return t ? { gotrue_meta_security: { captcha_token: t } } : {};
  }
  // Derīga piekļuves atslēga. create=true — ja konta nav, izveido anonīmu (tikai ar piekrišanu).
  // interactive=false (B07) — fonā: CAPTCHA tikai neredzamā; ja Cloudflare prasa darbību — kļūda 'captcha_needed'.
  async token({ create = false, interactive = true } = {}) {
    if (this.session && this.session.expires_at - Date.now() > 60000) return this.session.access_token;
    if (this.session && this.session.refresh_token) {
      if (!this._refreshing) this._refreshing = (async () => {
        try { this._keep(await this._req('token?grant_type=refresh_token', { method: 'POST', auth: false, body: { refresh_token: this.session.refresh_token } })); }
        catch (e) { if (e.status === 400 || e.status === 401) this._clear(); else throw e; }       // atsaukta sesija — jāpieslēdzas no jauna
        finally { this._refreshing = null; }
      })();
      await this._refreshing;
      if (this.session) return this.session.access_token;
    }
    if (!create) return null;
    if (!czConsentOk(this.storage)) { const e = new Error('consent'); e.code = 'consent'; throw e; }
    this._keep(await this._req('signup', { method: 'POST', auth: false, body: { data: {}, ...(await this._security(interactive)) } }));   // anonīms konts
    return this.session.access_token;
  }
  async user() { await this.token(); return this.session ? this._req('user') : null; }
  async providers() {
    try { const s = await this._req('settings', { auth: false }); return (s && s.external) || {}; } catch { return {}; }
  }
  // ---------- E-pasts (Magic Link) ----------
  // Anonīmam kontam: piesaista e-pastu (ID nemainās). Citādi: pieslēgšanās saite (konts tiek izveidots, ja vajag).
  async sendLink(email, redirectTo) {
    email = String(email || '').trim().toLowerCase();
    if (!czEmailOk(email)) { const e = new Error('invalid_email'); e.code = 'invalid_email'; throw e; }
    if (this.hasSession() && this.isAnon) {
      await this.token();
      await this._req('user', { method: 'PUT', body: { email }, query: { redirect_to: redirectTo } });
      return { mode: 'link' };
    }
    await this._req('otp', { method: 'POST', auth: false, body: { email, create_user: true, data: {}, ...(await this._security()) }, query: { redirect_to: redirectTo } });
    return { mode: 'signin' };
  }
  // Pieslēgties CITAM (esošam) kontam. Ja ir anonīms konts — vispirms sagatavo datu pārcelšanu.
  async signInOther(email, redirectTo) {
    email = String(email || '').trim().toLowerCase();
    if (!czEmailOk(email)) { const e = new Error('invalid_email'); e.code = 'invalid_email'; throw e; }
    await this._prepareTransfer();
    await this._req('otp', { method: 'POST', auth: false, body: { email, create_user: true, data: {}, ...(await this._security()) }, query: { redirect_to: redirectTo } });
  }
  async _prepareTransfer() {
    if (!(this.hasSession() && this.isAnon)) return;
    await this.token();
    const r = await this.fetch(this.url + '/rest/v1/rpc/account_transfer_start', { method: 'POST', headers: this._h(), body: '{}' });
    if (!r.ok) throw Object.assign(new Error('transfer'), { code: 'transfer' });
    const code = await r.json();
    try {
      this.storage.setItem(CZ_TRANSFER_KEY, JSON.stringify({ code, from: this.userId, at: Date.now() }));
      this.storage.setItem('cz.auth.prev', JSON.stringify(this.session));     // ja pārcelšana neizdodas — var atgriezties
    } catch { /* */ }
  }
  // Ir iepriekšējais (anonīmais) konts, kura datus neizdevās pārcelt?
  hasPrevious() { try { const p = JSON.parse(this.storage.getItem('cz.auth.prev') || 'null'); return !!(p && p.refresh_token && p.user_id !== this.userId); } catch { return false; } }
  restorePrevious() {
    let p = null; try { p = JSON.parse(this.storage.getItem('cz.auth.prev') || 'null'); } catch { /* */ }
    if (!p || !p.refresh_token) return false;
    this.session = p; this._claims(); this._save(p);
    for (const k of ['cz.auth.prev', CZ_TRANSFER_KEY]) { try { this.storage.removeItem(k); } catch { /* */ } }
    this._emit();
    return true;
  }
  // Nepabeigta pārcelšana (piem. pārtrūka internets) — mēģina vēlreiz
  async claimPending() {
    let t = null; try { t = JSON.parse(this.storage.getItem(CZ_TRANSFER_KEY) || 'null'); } catch { /* */ }
    if (!t || !t.code || !this.hasSession() || this.isAnon || t.from === this.userId) return null;
    await this.token();
    const r = await this.fetch(this.url + '/rest/v1/rpc/account_transfer_claim', { method: 'POST', headers: this._h(), body: JSON.stringify({ code: t.code }) });
    const res = r.ok ? await r.json() : { ok: false, reason: 'error' };
    if (res.ok || res.reason === 'expired') for (const k of [CZ_TRANSFER_KEY, ...(res.ok ? ['cz.auth.prev'] : [])]) { try { this.storage.removeItem(k); } catch { /* */ } }
    return res;
  }
  // ---------- Google ----------
  async oauthUrl(provider, redirectTo, { other = false } = {}) {
    if (this.hasSession() && this.isAnon && !other) {
      await this.token();
      try {
        const j = await this._req('user/identities/authorize', { query: { provider, redirect_to: redirectTo, skip_http_redirect: 'true' } });
        if (j && j.url) return j.url;
      } catch { /* manuālā piesaiste izslēgta — pieslēdzas un pārceļ datus */ }
    }
    if (this.hasSession() && this.isAnon) await this._prepareTransfer();
    return this.url + '/auth/v1/authorize?' + new URLSearchParams({ provider, redirect_to: redirectTo }).toString();
  }
  // ---------- Atgriešanās lietotnē ----------
  // Atgriež { ok, type, transfer: {…} | null, error, message }
  async handleReturn(hash, search) {
    const p = czParseAuthReturn(hash, search);
    if (!p) return null;
    if (p.error) return { ok: false, error: p.error, text: czAuthErrorText(p.error) };
    if (p.message) return { ok: true, message: p.message };
    const before = this.userId;
    this._keep({ ...p.session, user: null });
    let transfer = null;
    let t = null; try { t = JSON.parse(this.storage.getItem(CZ_TRANSFER_KEY) || 'null'); } catch { /* */ }
    if (t && t.code && t.from && t.from !== this.userId && Date.now() - t.at < 2 * 3600e3) {
      try {
        const r = await this.fetch(this.url + '/rest/v1/rpc/account_transfer_claim', { method: 'POST', headers: this._h(), body: JSON.stringify({ code: t.code }) });
        transfer = r.ok ? await r.json() : { ok: false, reason: 'error' };
      } catch { transfer = { ok: false, reason: 'network' }; }
    }
    if (transfer && transfer.ok) for (const k of [CZ_TRANSFER_KEY, 'cz.auth.prev']) { try { this.storage.removeItem(k); } catch { /* */ } }
    return { ok: true, type: p.type, switched: !!before && before !== this.userId, transfer };
  }
  async signOut() {
    try { if (this.session) await this._req('logout', { method: 'POST' }); } catch { /* */ }
    this._clear();
  }
  // Pēc konta dzēšanas — notīra visu lokālo, kas attiecas uz kontu
  forgetLocal() {
    for (const k of [CZ_TRANSFER_KEY, 'cz.rides.seenMsg']) { try { this.storage.removeItem(k); } catch { /* */ } }
    this._clear();
  }
  // Ieraksta piekrišanu serverī (pēc konta izveides) — vienreiz katrai versijai
  async syncConsent(kind, version, accepted = true) {
    if (!this.hasSession()) return;
    const mark = `cz.consent.sent.${kind}`;
    const v = `${this.userId}|${version}|${accepted}`;
    try { if (this.storage.getItem(mark) === v) return; } catch { /* */ }
    // B17: vienlaicīgi izsaukumi (konta izveide + piekrišanas ekrāns u.c.) — viens ieraksts serverī, ne divi
    const key = mark + '|' + v;
    if (!this._consentBusy) this._consentBusy = new Map();
    if (this._consentBusy.has(key)) return this._consentBusy.get(key);
    const job = (async () => {
      await this.token();
      const r = await this.fetch(this.url + '/rest/v1/user_consents', { method: 'POST', headers: this._h({ Prefer: 'return=minimal' }), body: JSON.stringify({ kind, version, accepted }) });
      if (r.ok) { try { this.storage.setItem(mark, v); } catch { /* */ } }
    })().finally(() => this._consentBusy.delete(key));
    this._consentBusy.set(key, job);
    return job;
  }
  async syncTermsConsent() {
    if (!czConsentOk(this.storage)) return;
    await this.syncConsent('terms', CZ_TERMS_VERSION);
    await this.syncConsent('privacy', CZ_PRIVACY_VERSION);
  }
}

// ---------- Piekrišanas ekrāns (pirmajā atvēršanā un pēc būtiskām izmaiņām noteikumos) ----------
const czConsentWaiters = [];
function czWhenConsent(fn) {
  if (czConsentOk()) { fn(); return; }
  czConsentWaiters.push(fn);
}
// A2: valoda piekrišanas logā. Cita valoda → saglabā un pārlādē (logs atveras atkal jau tajā valodā); tā pati → tikai atzīmē.
function czConsentLangPick(gate, l) {
  const set = v => { if (typeof window.czLangSet === 'function') window.czLangSet(v); };
  const cur = typeof window.czLang === 'function' ? window.czLang() : 'lv';
  if (l === 'other') {
    const h = gate.querySelector('.consent-lang-hint'); if (h) h.hidden = false;
    if (cur !== 'en') window.setTimeout(() => set('en'), 2600); else set('en');
    return;
  }
  set(l);
  for (const b of gate.querySelectorAll('.consent-lang-opt')) b.setAttribute('aria-pressed', String(b.dataset.lang === l));
}
function czConsentGate() {
  const gate = document.getElementById('consentGate');
  if (!gate) return;
  if (czConsentOk()) { gate.hidden = true; return; }
  const prev = czConsentGet(localStorage);
  const ch = czPolicyChangesSince(prev).slice(0, 6);
  const upd = document.getElementById('consentUpdated');
  if (upd) upd.hidden = !ch.length;                 // A1: tikai, ja agrāk piekrita vecākai versijai un ir, kas mainījies
  // B23: ko tieši mainīja (ne vairāk par 6; pārējais — saitēs uz dokumentiem)
  const list = document.getElementById('consentChanges');
  if (list) {
    list.replaceChildren(...ch.map(c => { const li = document.createElement('li'); li.textContent = c.text; return li; }));
    list.hidden = !ch.length;
  }
  // A2: valodas izvēle tajā pašā logā — atsevišķo valodas logu (ja jau atvērts) aizver
  const lg = document.getElementById('langGate'); if (lg) lg.remove();
  const cur = typeof window.czLang === 'function' ? window.czLang() : 'lv';
  for (const b of gate.querySelectorAll('.consent-lang-opt')) b.setAttribute('aria-pressed', String(b.dataset.lang === cur));
  gate.hidden = false;
  document.documentElement.classList.add('consent-open');
  const show = which => { for (const el of gate.querySelectorAll('[data-step]')) el.hidden = el.dataset.step !== which; };
  show('ask');
  gate.addEventListener('click', ev => {
    const lb = ev.target.closest('button[data-lang]');
    if (lb) { czConsentLangPick(gate, lb.dataset.lang); return; }
    const b = ev.target.closest('button[data-act]');
    if (!b) return;
    if (b.dataset.act === 'accept') {
      czConsentSave(localStorage);
      try { if (!localStorage.getItem('cz.lang') && typeof window.czLang === 'function') localStorage.setItem('cz.lang', window.czLang()); } catch { /* */ }
      gate.hidden = true;
      document.documentElement.classList.remove('consent-open');
      const a = czAuthGet();
      if (a && a.hasSession()) a.syncTermsConsent().catch(() => {});
      for (const fn of czConsentWaiters.splice(0)) { try { fn(); } catch (e) { console.warn(e); } }
    } else if (b.dataset.act === 'decline') show('declined');
    else if (b.dataset.act === 'back') show('ask');
  });
}
if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', czConsentGate); else czConsentGate();
}

// Viena kopīga instance lietotnē
let czAuth = null;
function czAuthGet() {
  if (!czAuth && typeof RIDES_CONFIG !== 'undefined' && RIDES_CONFIG && RIDES_CONFIG.url && RIDES_CONFIG.anonKey) czAuth = new CzAuth(RIDES_CONFIG);
  return czAuth;
}
// Adrese, uz kuru atgriezties no e-pasta / Google (bez ?… un #…)
function czReturnUrl() { return location.origin + location.pathname; }

if (typeof module !== 'undefined') {
  module.exports = { CzAuth, czParseAuthReturn, czAuthErrorText, czConsentOk, czConsentSave, czJwt, czEmailOk, CZ_TERMS_VERSION, CZ_PRIVACY_VERSION, CZ_POLICY_CHANGES, czPolicyChangesSince, czConsentPrevValid };
}
