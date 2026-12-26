// Ceļa Zīmes — vienota pieteikšanās (Supabase Auth) kopbraucieniem un ātruma dalīšanai.
//
// Principi (F1):
//   • Atverot lietotni, konts NETIEK veidots. Esoša sesija tiek tikai atjaunota.
//   • Jaunu (anonīmu) kontu izveido tikai, kad tas vajadzīgs — atverot „Kopā”, ziņojot par notikumu, ieslēdzot brīvprātīgu
//     funkciju (ātruma dalīšana, „Rādīt mani citu kartē”) vai ierīcei ziņojot par atrastu radaru (B08, neredzami) — un tikai
//     tad, ja lietotājs ir piekritis noteikumiem un privātuma politikai.
//   • Anonīmu kontu var „saglabāt” ar e-pastu (Magic Link) vai Google — lietotāja ID nemainās.
//   • Ja e-pasts jau pieder citam kontam: pieslēdzas tam, un anonīmā konta dati tiek pārcelti
//     ar vienreizēju pārcelšanas kodu (SQL funkcijas supabase/rides-7-account.sql).
// Viena sesija visām funkcijām: localStorage "cz.auth.session" (vecās cz.rides.session /
// cz.traffic.session tiek pārņemtas, nevis izmestas).

const CZ_TERMS_VERSION = '2026-12-23';        // šofera konta dzēšana pēc atcelta samaksāta brauciena (4. p., Nr. 67) — paziņojums bez jaunas piekrišanas (iepr. 2026-12-22 — automātiskā atmaksa, 6. p.)
const CZ_PRIVACY_VERSION = '2026-12-26';      // 2026-12-26 — darba laiks ārzemju galamērķim: Overpass saņem tikai vietas OpenStreetMap ID (2. p.), paziņojums bez jaunas piekrišanas; 2026-12-25 — brīvprātīgās funkcijas otrajā sākuma lapā „Kopienas funkcijas” (8. p.), paziņojums bez jaunas piekrišanas; 2026-12-24 — vietu pievienošana un apstiprināšana (8., 10., 11. p.; brīvprātīga, sava piekrišana), paziņojums bez jaunas piekrišanas; 2026-12-23 — šofera konta dzēšana (11. p., Nr. 67), paziņojums bez jaunas piekrišanas; iepr. 2026-12-17: pārrakstīta (docs/PRIVATUMS.md); paziņojums bez jaunas piekrišanas (iepr. 2026-11-29); 2026-12-18 — precizējums („Braucieni”); 2026-12-22 — precizējums (account_closures 90 d., 10. p.)
// Piekrišanas modelis (05.12.2026; jurists apstiprināja 09.12.2026 ar labojumiem):
//   • Pirmajā atvēršanā (25.12.2026) — divas lapas: „Noteikumi” (obligāti) un „Kopienas funkcijas” (brīvprātīgi, „Nē, paldies” /
//     „Piekrītu” / „Pielāgot”, nekas nav ieslēgts pirms izvēles), tad „Gatavs” (czConsentGate zemāk).
//   • Ikdienā — nekādu logu un joslu.
//   • material: true — privātuma politikas izmaiņa, kas precizē esošo apstrādi (vai cita būtiska izmaiņa bez piekrišanas):
//     nebloķējoša josla „Kas mainījies” bez jaunas piekrišanas, redzama, līdz lietotājs to aizver („Sapratu” vai ×).
//   • material: false — redakcionāls labojums: nekas netiek rādīts; ieraksts dokumentā un „Privātums” → „Kas mainījies”.
//   • Jauns, nesavietojams nolūks vai jauns datu saņēmējs: informē PIRMS apstrādes (josla, un funkcija sāk darboties tikai
//     pēc tam); ja funkcija balstās uz piekrišanu — piekrišana no jauna (funkcijas versija consents.js / TR_SHARE_VERSION →
//     „Piekrītu un …” vai slēdzis).
//   • consent: true — noteikumu izmaiņa, kas būtiski pasliktina lietotāja tiesības / pienākumus: piekrišanas ekrāns no jauna
//     nākamajā atvēršanā (skaidra piekrišana vai „Nepiekrītu” — pārtraukt lietošanu). Mehānisms paliek; lemj jurists.
//   • Brīvprātīgās funkcijas (ātruma dalīšana, „Rādīt mani citu kartē”, vēlāk B3, B1) — pirmajā ekrānā, iestatījumos
//     „Privātums” vai kopā ar darbību „Piekrītu un …” (consents.js).
// Saraksts = privacy.html / terms.html „Izmaiņas” (tests pārbauda; jaunākā augšā). Ierakstā lapā: material: true →
// „(paziņojums, bez jaunas piekrišanas)”, material: false → „(precizējums, bez jaunas piekrišanas)”.
const CZ_POLICY_CHANGES = [
  { doc: 'privacy', v: '2026-12-26', consent: false, material: true, text: 'Izvēlētam galamērķim ārpus Latvijas bez zināma darba laika Overpass saņem tikai vietas OpenStreetMap ID (bez tavas atrašanās vietas).' },
  { doc: 'privacy', v: '2026-12-25', consent: false, material: true, text: 'Brīvprātīgās funkcijas var ieslēgt otrajā sākuma lapā „Kopienas funkcijas”; apstrāde nemainās.' },
  { doc: 'privacy', v: '2026-12-24', consent: false, material: true, text: 'Vietu pievienošana un apstiprināšana (brīvprātīga); atsaucot piekrišanu, neapstiprinātās vietas un atbildes tiek dzēstas.' },
  { doc: 'terms', v: '2026-12-23', consent: false, material: true, text: 'Šoferis nevar dzēst kontu, kamēr samaksāts atcelts brauciens nav atmaksāts vai izskatīts (ja ziņojuma nav — 30 dienas).' },
  { doc: 'privacy', v: '2026-12-23', consent: false, material: true, text: 'Konta dzēšana: šoferim — pēc atmaksas vai pasažiera ziņojuma izskatīšanas (ja ziņojuma nav — 30 dienas pēc atcelšanas).' },
  { doc: 'terms', v: '2026-12-22', consent: false, material: true, text: 'Automātiskā atmaksa — ja brauciens atcelts pirms izbraukšanas laika vai to atcēla šoferis; citādi atmaksā šoferis vai sniedzējs.' },
  { doc: 'terms', v: '2026-12-18', consent: false, material: true, text: 'Divi braucienu veidi: „Pa ceļam” (kopbrauciens) un „Taksis” (tikai licencēti pārvadātāji, pašlaik Latvijā); „Kopā” tagad saucas „Braucieni”.' },
  { doc: 'terms', v: '2026-12-17', consent: true, text: 'Monētām un tēliem nav naudas vērtības; vecums; telefons braucot; brīdinājumi pēc valsts; satura moderēšana; pārvadātāji.' },
  { doc: 'privacy', v: '2026-12-17', consent: false, material: true, text: 'Politika pārrakstīta vienkāršāk: termiņu tabula, Android lietotne, Stripe, garāmbraukšanas atzīme, konta dzēšana bez lietotnes.' },
  { doc: 'terms', v: '2026-11-29', consent: true, text: 'Braucieni ar licencētiem pārvadātājiem — cena pēc tarifa (iekāpšana + km + minūtes); kopbraucieni bez licences — kā līdz šim.' },
  { doc: 'privacy', v: '2026-11-29', consent: true, text: 'Pārvadātāja licences dati (ja šoferis tos iesniedz); maršruta garums un laiks cenas aprēķinam.' },
  { doc: 'privacy', v: '2026-11-10c', consent: true, text: 'Ziņot par radariem var tikai ar (anonīmu) kontu; ieraksts, kurš konts ziņoja, glabājas 30 dienas.' },
  { doc: 'privacy', v: '2026-11-10b', consent: true, text: 'Pārbaude, ka neesi robots (Cloudflare Turnstile); anonīmi konti, kas 180 dienas nav lietoti, tiek dzēsti.' },
  { doc: 'privacy', v: '2026-11-10', consent: true, text: 'Pilns ārējo karšu pakalpojumu saraksts un to valstis.' },
  { doc: 'privacy', v: '2026-11-08b', consent: true, text: 'Tava vieta citu kartē — atsevišķa izvēle, noklusēti izslēgta.' },
  { doc: 'terms', v: '2026-11-08b', consent: true, text: 'Kopbrauciens — ceļa izdevumu dalīšana; cena ne vairāk kā ~12 c/km.' },
  { doc: 'privacy', v: '2026-11-08', consent: true, text: 'Kas pēc konta dzēšanas paliek otram brauciena dalībniekam.' },
  { doc: 'terms', v: '2026-11-08', consent: true, text: 'Konta dzēšana — kas paliek otram dalībniekam un kad kontu uz laiku nevar dzēst.' },
];
// Jaunākā versija, kurai vajag piekrišanu (consent: true); vecāka saglabātā piekrišana → logs
function czConsentNeed(doc) {
  return CZ_POLICY_CHANGES.filter(c => c.doc === doc && c.consent).map(c => c.v).sort().pop() || '';
}
// Kas mainījies kopš agrāk apstiprinātās versijas (versijas salīdzina kā tekstu: 2026-11-08 < 2026-11-08b < 2026-11-10)
// A1 (01.12.2026): „ir mainīti” un saraksts — tikai, ja saglabātā piekrišana ir īsta (abas versijas „GGGG-MM-DD[burts]”,
// ne jaunākas par pašreizējo). Bojāts, tukšs vai svešs ieraksts (piem. cita lietotne tajā pašā adresē) → kā jaunam lietotājam.
const CZ_VER_RE = /^\d{4}-\d{2}-\d{2}[a-z]?$/;
function czConsentPrevValid(prev) {
  if (!prev || typeof prev !== 'object') return false;
  const ok = (v, cur) => typeof v === 'string' && CZ_VER_RE.test(v) && v <= cur;
  return ok(prev.terms, CZ_TERMS_VERSION) && ok(prev.privacy, CZ_PRIVACY_VERSION);
}
// onlyNotice — tikai būtiskie paziņojumi (consent: false, material: true), joslai; nebūtiskās joslā nekad nerāda
function czPolicyChangesSince(prev, onlyNotice = false) {
  if (!czConsentPrevValid(prev)) return [];
  return CZ_POLICY_CHANGES.filter(c => (!onlyNotice || (!c.consent && c.material === true)) && c.v > String((c.doc === 'terms' ? prev.terms : prev.privacy) || ''));
}
const CZ_AUTH_KEY = 'cz.auth.session';
// A1: preview (ricardsl7.github.io) glabā savu piekrišanu — nesajaucas ar veco vietni tajā pašā adresē
const CZ_CONSENT_KEY = (typeof window !== 'undefined' && window.CZ_PREVIEW === true) ? 'cz.preview.consent' : 'cz.consent';
const CZ_TRANSFER_KEY = 'cz.auth.transfer';

// ---------- Piekrišana noteikumiem ----------
function czConsentGet(storage) {
  try { return JSON.parse(storage.getItem(CZ_CONSENT_KEY) || 'null'); } catch { return null; }
}
// Derīga piekrišana: ne vecāka par jaunāko piekrišanu prasošo izmaiņu (consent: true) un ne jaunāka par pašreizējo versiju
function czConsentOk(storage = (typeof localStorage !== 'undefined' ? localStorage : null)) {
  const c = storage && czConsentGet(storage);
  return !!(c && czConsentPrevValid(c) && c.terms >= czConsentNeed('terms') && c.privacy >= czConsentNeed('privacy'));
}
// ---------- Paziņojums par izmaiņām bez jaunas piekrišanas (josla) ----------
const CZ_SEEN_KEY = (typeof window !== 'undefined' && window.CZ_PREVIEW === true) ? 'cz.preview.policy.seen' : 'cz.policy.seen';
// Redzētais: lielākais no piekrišanas un pēdējās aizvērtās joslas
function czPolicySeen(storage) {
  const c = czConsentGet(storage) || {};
  let s = null; try { s = JSON.parse(storage.getItem(CZ_SEEN_KEY) || 'null'); } catch { /* */ }
  const pick = k => [c[k], s && s[k]].filter(v => typeof v === 'string' && CZ_VER_RE.test(v)).sort().pop();
  return { terms: pick('terms'), privacy: pick('privacy') };
}
// Kas joslā jārāda (tukšs — josla nav vajadzīga)
function czPolicyNoticeItems(storage = (typeof localStorage !== 'undefined' ? localStorage : null)) {
  if (!storage || !czConsentOk(storage)) return [];
  return czPolicyChangesSince(czPolicySeen(storage), true);
}
function czPolicySeenSave(storage) {
  try { storage.setItem(CZ_SEEN_KEY, JSON.stringify({ terms: CZ_TERMS_VERSION, privacy: CZ_PRIVACY_VERSION, at: new Date().toISOString() })); } catch { /* */ }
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
  // Serverim — tā versija, kurai lietotājs tiešām piekrita (paziņojuma josla nav piekrišana)
  async syncTermsConsent() {
    if (!czConsentOk(this.storage)) return;
    const c = czConsentGet(this.storage);
    await this.syncConsent('terms', c.terms);
    await this.syncConsent('privacy', c.privacy);
  }
}

// ---------- Piekrišanas ekrāns (pirmajā atvēršanā un pēc būtiskām izmaiņām noteikumos) ----------
const czConsentWaiters = [];
// 25.12.2026: kamēr piekrišanas plūsma atvērta (arī 2. lapa un „Gatavs” pēc noteikumu piekrišanas), lietotne vēl nesākas —
// atrašanās vietas atļaujas logs u. c. neparādās pāri lapām; sākas, kad plūsma beidzas
let czGateBusy = false;
function czWhenConsent(fn) {
  if (czConsentOk() && !czGateBusy) { fn(); return; }
  czConsentWaiters.push(fn);
}
// A2: valoda piekrišanas logā. Cita valoda → saglabā un pārlādē (logs atveras atkal jau tajā valodā, tajā pašā lapā); tā pati → tikai atzīmē.
function czConsentLangPick(gate, l) {
  const set = v => { if (typeof window.czLangSet === 'function') window.czLangSet(v); };
  const cur = typeof window.czLang === 'function' ? window.czLang() : 'lv';
  if (l === 'other') {
    for (const h of gate.querySelectorAll('.consent-lang-hint')) h.hidden = false;
    if (cur !== 'en') window.setTimeout(() => set('en'), 2600); else set('en');
    return;
  }
  set(l);
  for (const b of gate.querySelectorAll('.consent-lang-opt')) b.setAttribute('aria-pressed', String(b.dataset.lang === l));
}

// ---------- Piekrišanas plūsma (25.12.2026): 1. „Noteikumi” → 2. „Kopienas funkcijas” → „Gatavs” ----------
// • 1. lapa obligāta; „Piekrītu” iedegas, kad izlasīts līdz beigām (ja ietilpst — uzreiz). Poga nekad nav atslēgta (ne disabled,
//   ne aria-disabled); ar ekrāna lasītāju / tastatūru (click detail 0) piekrīt uzreiz; pirkstam pirms beigām — maigi noritina.
// • 2. lapa — tikai jaunam lietotājam (nav derīgas iepriekšējās piekrišanas); „Nē, paldies” tikpat redzams kā „Piekrītu”;
//   „Pielāgot” — divi slēdži, abi izslēgti, līdz lietotājs izvēlas. Valodas maiņa pārlādē lapu — CZ_GATE_P2_KEY atgriež 2. lapā.
// • „Gatavs — laimīgu ceļu!” — teksts pēc izvēles; pēc ~2 s pati pāriet uz karti, pieskaroties — uzreiz.
// • Pierādījums: cz.consent { terms, privacy, at } un cz.feature.<id> { accepted, version, at, via: 'gate' } (ar kontu — arī serverī).
const CZ_GATE_P2_KEY = (typeof window !== 'undefined' && window.CZ_PREVIEW === true) ? 'cz.preview.gate.p2' : 'cz.gate.p2';
const CZ_GATE_FEATS = ['speed_share', 'show_on_map'];
const CZ_GATE_DONE_MS = 2000;
// Teksts „Gatavs” lapā (pilni teikumi — tulkojami); bez ieslēgtām funkcijām — nekā par tām
function czGateDoneText(on) {
  if (on.speed_share && on.show_on_map) return 'Ātrums sastrēgumu kartei un tavs tēls kartē ieslēgti. Mainīt vari iestatījumos „Privātums”.';
  if (on.speed_share) return 'Ātrums sastrēgumu kartei ieslēgts. Mainīt vari iestatījumos „Privātums”.';
  if (on.show_on_map) return 'Tavs tēls kartē ieslēgts. Mainīt vari iestatījumos „Privātums”.';
  return 'Vari sākt braukt.';
}
// Kādas funkcijas ieslēgt pēc pogas: 'yes' — abas, 'no' — nevienu, 'custom' — kā slēdžos
function czGateChoice(act, sw = {}) {
  const on = {};
  for (const id of CZ_GATE_FEATS) on[id] = act === 'yes' ? true : act === 'custom' ? !!sw[id] : false;
  return on;
}
// prev — piekrišanas ieraksts pirms šīs plūsmas (lai „Nepiekrītu” arī pēc pārlādes to atjaunotu); null — nebija
function czGateStore(storage, v, prev = null) {
  try {
    if (v) { storage.setItem(CZ_GATE_P2_KEY, '1'); if (prev != null) storage.setItem(CZ_GATE_P2_KEY + '.prev', prev); else storage.removeItem(CZ_GATE_P2_KEY + '.prev'); }
    else { storage.removeItem(CZ_GATE_P2_KEY); storage.removeItem(CZ_GATE_P2_KEY + '.prev'); }
  } catch { /* */ }
}
function czGatePrev(storage) { try { return storage.getItem(CZ_GATE_P2_KEY + '.prev'); } catch { return null; } }
function czGateP2Pending(storage) { try { return storage.getItem(CZ_GATE_P2_KEY) === '1'; } catch { return false; } }

function czConsentGate() {
  const gate = document.getElementById('consentGate');
  if (!gate) return;
  const p2 = czGateP2Pending(localStorage);
  if (czConsentOk() && !p2) { gate.hidden = true; return; }
  const prev = czConsentGet(localStorage);
  let prevRaw = null; try { prevRaw = localStorage.getItem(CZ_CONSENT_KEY); } catch { /* */ }
  let isNew = !czConsentPrevValid(prev);
  // Pārskats: 2. lapa vajadzīga jaunam lietotājam VAI ja tā vēl gaida (pārlāde / aizvērts 2. lapā) — citādi „Atpakaļ” → „Piekrītu” to izlaida
  const needP2 = () => isNew || czGateP2Pending(localStorage);
  let savedNow = false;
  const ch = czConsentOk() ? [] : czPolicyChangesSince(prev).slice(0, 6);
  const upd = document.getElementById('consentUpdated');
  if (upd) upd.hidden = !ch.length;                 // A1: tikai, ja agrāk piekrita vecākai versijai un ir, kas mainījies
  // B23: ko tieši mainīja (ne vairāk par 6; pārējais — saitēs uz dokumentiem)
  const list = document.getElementById('consentChanges');
  if (list) {
    list.replaceChildren(...ch.map(c => { const li = document.createElement('li'); li.textContent = c.text; return li; }));
    list.hidden = !ch.length;
  }
  const tv = document.getElementById('cgTermsV'), pv = document.getElementById('cgPrivV');
  if (tv) tv.textContent = CZ_TERMS_VERSION;
  if (pv) pv.textContent = CZ_PRIVACY_VERSION;
  // A2: valodas izvēle tajā pašā logā — atsevišķo valodas logu (ja jau atvērts) aizver
  const lg = document.getElementById('langGate'); if (lg) lg.remove();
  const cur = typeof window.czLang === 'function' ? window.czLang() : 'lv';
  for (const b of gate.querySelectorAll('.consent-lang-opt')) b.setAttribute('aria-pressed', String(b.dataset.lang === cur));
  gate.hidden = false;
  czGateBusy = true;
  document.documentElement.classList.add('consent-open');
  const pages = [...gate.querySelectorAll('.cg-page')];
  const page = step => pages.find(p => p.dataset.step === step);
  const reduce = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  // Izlasīts līdz beigām (24 px rezerve); ja ietilpst — uzreiz. Pārrēķina, mainoties izmēram (fonti, valoda, „Pielāgot”).
  const check = p => { const sc = p && p.querySelector('.cg-scroll'); if (sc && !p.hidden && sc.scrollHeight - sc.clientHeight - sc.scrollTop <= 24) p.classList.add('cg-read'); };
  for (const p of pages) {
    const sc = p.querySelector('.cg-scroll');
    if (!sc) continue;
    sc.addEventListener('scroll', () => check(p), { passive: true });
    if (typeof ResizeObserver !== 'undefined') { const ro = new ResizeObserver(() => check(p)); ro.observe(sc); for (const c of sc.children) ro.observe(c); }
  }
  window.addEventListener('resize', () => pages.forEach(check));
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => pages.forEach(check));
  let shown = null, shownAt = 0;
  const show = (step, back) => {
    gate.classList.toggle('cg-back-anim', !!back);
    for (const p of pages) p.hidden = p.dataset.step !== step;
    shown = step; shownAt = Date.now();
    const p = page(step), sc = p.querySelector('.cg-scroll');
    const h1 = p.querySelector('h1'); if (h1 && h1.id) gate.setAttribute('aria-labelledby', h1.id);   // dialoga nosaukums — pašreizējā lapa
    if (sc) sc.scrollTop = 0;
    if (step !== 'declined') p.classList.remove('cg-read');
    requestAnimationFrame(() => { check(p); const h = p.querySelector('h1'); if (h) h.focus({ preventScroll: true }); });
  };
  // Nospiests pirms beigām — maigi līdz beigām (nevis atteikums)
  const needRead = p => {
    check(p);
    if (p.classList.contains('cg-read')) return false;
    const sc = p.querySelector('.cg-scroll');
    sc.scrollTo({ top: sc.scrollHeight, behavior: reduce() ? 'auto' : 'smooth' });
    return true;
  };
  let doneT = 0;
  const end = () => {
    clearTimeout(doneT);
    if (gate.hidden) return;
    gate.hidden = true;
    gate.classList.remove('cg-leaving');
    czGateBusy = false;
    document.documentElement.classList.remove('consent-open');
    for (const fn of czConsentWaiters.splice(0)) { try { fn(); } catch (e) { console.warn(e); } }
  };
  const leave = () => {   // „Gatavs” → karte: maigi izgaist (samazinātā kustībā — uzreiz)
    if (gate.hidden) return;
    if (reduce()) return end();
    gate.classList.add('cg-leaving');
    window.setTimeout(end, 260);
  };
  const decide = act => {
    const sw = {};
    for (const i of gate.querySelectorAll('#cgCustom input[data-feat]')) sw[i.dataset.feat] = i.checked;
    const on = czGateChoice(act, sw);
    const ver = { speed_share: typeof TR_SHARE_VERSION !== 'undefined' ? TR_SHARE_VERSION : '1', show_on_map: typeof PRESENCE_SHOW_VERSION !== 'undefined' ? PRESENCE_SHOW_VERSION : '1' };
    // Pārskats: pa vienai (otrā gaida pirmo) — citādi divas vienlaicīgas anonīmā konta izveides (divi konti / CAPTCHA sacīkstes)
    let chain = Promise.resolve();
    for (const id of CZ_GATE_FEATS) {
      if (typeof czFeatureConsentSave === 'function') czFeatureConsentSave(id, on[id], { version: ver[id], via: 'gate' });
      const f = typeof CZ_FEATURES !== 'undefined' ? CZ_FEATURES.find(x => x.id === id) : null;
      chain = chain.then(() => (f && typeof f.choose === 'function' ? f.choose(on[id]) : (f && on[id] ? f.set(true) : null))).catch(e => console.warn(e));
    }
    if (typeof czPrivacyRender === 'function') czPrivacyRender();
    czGateStore(localStorage, false);
    const t = document.getElementById('cgDoneTxt'); if (t) t.textContent = czGateDoneText(on);
    show('done');
    doneT = window.setTimeout(leave, CZ_GATE_DONE_MS);
  };
  show(czConsentOk() && p2 ? 'features' : 'ask');
  gate.addEventListener('click', ev => {
    if (shown === 'done') { leave(); return; }      // pieskaroties „Gatavs” — uzreiz uz karti
    const lb = ev.target.closest('button[data-lang]');
    if (lb) { czConsentLangPick(gate, lb.dataset.lang); return; }
    const b = ev.target.closest('button[data-act]');
    if (!b) return;
    const act = b.dataset.act, p = b.closest('.cg-page');
    // Pārskats: dubultskāriens 1. lapas „Piekrītu” trāpīja 2. lapas „Piekrītu” (tā pati vieta) un ieslēdza abas funkcijas, lapu
    // neredzot — jaunā lapā pirmās 600 ms pogas nereaģē
    if (Date.now() - shownAt < 600 && act !== 'prev') return;
    // Ekrāna lasītājs / tastatūra (click ar detail 0): ritināšana pogu nebloķē
    const viaAT = ev.detail === 0;
    if (act === 'accept') {
      if (!viaAT && needRead(p)) return;
      czConsentSave(localStorage); savedNow = true;
      try { if (!localStorage.getItem('cz.lang') && typeof window.czLang === 'function') localStorage.setItem('cz.lang', window.czLang()); } catch { /* */ }
      const a = czAuthGet();
      if (a && a.hasSession()) a.syncTermsConsent().catch(() => {});
      if (needP2()) { if (!czGateP2Pending(localStorage)) czGateStore(localStorage, true, prevRaw); show('features'); }
      else end();
    } else if (act === 'prev') show('ask', true);
    else if (act === 'yes') {
      if (!viaAT && needRead(p)) return;
      decide(document.getElementById('cgCustom').hidden ? 'yes' : 'custom');
    } else if (act === 'no') decide('no');
    else if (act === 'custom') {
      const cu = document.getElementById('cgCustom'); cu.hidden = !cu.hidden;
      b.setAttribute('aria-expanded', String(!cu.hidden));
      const go = p.querySelector('.cg-go'); if (go) go.textContent = cu.hidden ? 'Piekrītu' : 'Saglabāt izvēli';
      if (!cu.hidden) { const first = cu.querySelector('input'); cu.scrollIntoView({ behavior: reduce() ? 'auto' : 'smooth', block: 'nearest' }); if (first) first.focus({ preventScroll: true }); }
      check(p);
    } else if (act === 'decline') {
      // Jurists (09.12.2026): noteikumu izmaiņai, kurai vajag piekrišanu, — iespēja nepiekrist un pārtraukt lietošanu.
      // Ja agrāk jau piekrita (konts var būt), teksts saka, ka konts paliek un kā to dzēst.
      // Pārskats: 1. lapā jau piekrita, tad „Atpakaļ” → „Nepiekrītu” — piekrišana atsaukta (atjauno iepriekšējo ierakstu)
      // (arī pēc pārlādes 2. lapā — tad iepriekšējais ieraksts saglabāts kopā ar 2. lapas gaidīšanu)
      const pend = czGateP2Pending(localStorage);
      if (savedNow || pend) {
        const back = pend ? czGatePrev(localStorage) : prevRaw;
        try { if (back == null) localStorage.removeItem(CZ_CONSENT_KEY); else localStorage.setItem(CZ_CONSENT_KEY, back); } catch { /* */ }
        savedNow = false;
      }
      czGateStore(localStorage, false);
      const now = czConsentGet(localStorage);
      try { prevRaw = localStorage.getItem(CZ_CONSENT_KEY); } catch { /* */ }
      isNew = !czConsentPrevValid(now);                 // atsaukusi pirmo piekrišanu — atkal jauns (pēc „Pārskatīt vēlreiz” — arī 2. lapa)
      const again = czConsentPrevValid(now);
      const pNew = gate.querySelector('.declined-new'), pOld = gate.querySelector('.declined-again');
      if (pNew) pNew.hidden = again;
      if (pOld) pOld.hidden = !again;
      show('declined');
    } else if (act === 'back') show('ask', true);
  });
  gate.addEventListener('keydown', ev => { if (shown === 'done' && (ev.key === 'Enter' || ev.key === ' ')) { ev.preventDefault(); leave(); } });
}

// Josla „Kas mainījies” — būtiskām izmaiņām (material: true); nebloķējoša; līdz lietotājs to aizver; tad saglabājas redzētā versija (tikai ierīcē)
function czPolicyNotice() {
  const bar = document.getElementById('policyNotice');
  if (!bar) return;
  const items = czPolicyNoticeItems();
  bar.hidden = !items.length;
  if (!items.length) return;
  const list = document.getElementById('policyNoticeList');
  if (list) list.replaceChildren(...items.map(c => { const li = document.createElement('li'); li.textContent = c.text; return li; }));
  const docs = new Set(items.map(c => c.doc)), t = bar.querySelector('.pn-t');
  if (t) t.textContent = docs.size > 1 ? 'Atjaunināti noteikumi un privātuma politika' : docs.has('terms') ? 'Atjaunināti lietošanas noteikumi' : 'Atjaunināta privātuma politika';
  // Jurists (09.12.2026): josla redzama, līdz lietotājs to aktīvi aizver („Sapratu” vai ×) — redzētā versija
  // saglabājas TIKAI tad (nevis parādīšanās brīdī); neaizvērta josla parādās arī nākamajā atvēršanā.
  if (bar.dataset.ready) return;
  bar.dataset.ready = '1';
  bar.addEventListener('click', ev => {
    const b = ev.target.closest('[data-act]');
    if (!b) return;
    if (b.dataset.act === 'more') { const d = document.getElementById('policyNoticeMore'); if (d) d.hidden = !d.hidden; b.setAttribute('aria-expanded', String(!d.hidden)); return; }
    czPolicySeenSave(localStorage);
    bar.hidden = true;
  });
}
if (typeof document !== 'undefined') {
  const start = () => { czConsentGate(); czWhenConsent(czPolicyNotice); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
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
  module.exports = { CzAuth, czParseAuthReturn, czAuthErrorText, czConsentOk, czConsentSave, czJwt, czEmailOk, CZ_TERMS_VERSION, CZ_PRIVACY_VERSION, CZ_POLICY_CHANGES, czPolicyChangesSince, czConsentPrevValid,
    czConsentNeed, czPolicyNoticeItems, czPolicySeenSave, czPolicySeen, czGateDoneText, czGateChoice, czGateP2Pending, czGateStore, CZ_GATE_FEATS };
}
