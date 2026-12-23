// ĢENERĒTS (node tools/b1-bundle.mjs) — nelabo ar roku; avots: b1-read/index.ts, _shared/b1-gemini.ts, b1-pilot/prompt.json
// Ceļa Zīmes — B1: zīmju nolasīšana no lietotāja foto (Supabase Edge Function "b1-read"). 01.12.2026.
//
// PAGAIDĀM TIKAI TESTA PROJEKTĀ (cela-zimes-test) UN PREVIEW VERSIJAI. Produkcijā netiek izvietota, kamēr nav jurista
// apstiprinājuma un īpašnieka atļaujas.
//
// KO DARA: saņem vienu jau samazinātu JPEG (lietotne: ≤ 1280 px, pārkodēts — EXIF nav), vēlreiz noņem EXIF, nosūta
// Gemini 3.1 Flash-Lite Vertex AI ES galapunktā (`eu`) ar instrukciju p2 (b1-pilot/prompt.json) un atdod nolasītās zīmes
// JSON. Lēmumu „drīkst / nedrīkst” pieņem lietotne (b1-core.js + parking.js). Foto netiek saglabāts un nenonāk žurnālā.
//
// AIZSARDZĪBA (A7, audits 09.12 — Origin viens pats nav aizsardzība, to var viltot):
//   1) pieteicies konts — lietotāja JWT (Authorization: Bearer …) pārbauda Supabase Auth (/auth/v1/user); bez tā — 401;
//   2) piekrišana SERVERĪ — pēdējais user_consents 'parking_photo' ar accepted = true (b1_take); bez tās — 403 'no_consent';
//   3) kvota pie KONTA: ≤ B1_USER_DAY dienā kontam un ≤ B1_TOTAL_DAY kopā; jauniem anonīmiem kontiem (< 7 d.) kopā ≤ trešdaļa
//      no B1_TOTAL_DAY — 429 'new_limit' (audits 21.12 Nr. 11) (b1-pilot/sql/b1-read-quota.sql). Glabā tikai
//      HMAC-SHA256(slepena sāls, Rīgas datums + konta id) — bez sāls nevar uzzināt kontu; tikai šodiena (privātuma politika: 1 diena).
//      IP netiek lietota un netiek glabāta;
//   4) tikai atļautās lapas (Origin) — papildus; foto ≤ 1,2 MB, tikai JPEG bez EXIF. Atslēgas — tikai Secrets.
// Iestatījumi (Secrets): B1_GOOGLE_SA_JSON (obligāts); B1_LOCATION ('eu'); B1_GEMINI_MODEL; B1_USER_DAY (30); B1_TOTAL_DAY (300);
//   B1_QUOTA_SALT (nav obligāts — ja nav, sāli atvasina no servera atslēgas, kas jau ir Secrets).
const PROMPT = {
 "version": "p4",
 "note": "B1 pilottests: viena instrukcija un viena JSON shēma visiem pakalpojumiem. Mainot — jāmaina version (rezultātos redzams, ar kuru instrukciju iegūti).",
 "system": "You read road signs in ONE photo taken in Latvia, for a parking app. Latvian signs follow the Vienna convention and Latvian traffic rules (MK noteikumi Nr. 279). Report ONLY signs that you can actually see in the photo. Never guess and never add signs that are not visible. If you are not sure about a sign or about any of its plates, lower its confidence. Plate texts are usually in Latvian.",
 "user": "List every road sign visible in this photo.\n\nFor each MAIN sign give `kind`:\n- no_stopping: round, blue background, red border, red X (Apstāties aizliegts)\n- no_parking: round, blue background, red border, one red diagonal (Stāvēt aizliegts)\n  (a round sign with a WHITE inside and red border is NOT no_parking / no_stopping — it is `other`, e.g. no vehicles, no entry)\n- no_parking_odd / no_parking_even: no_parking with one / two white vertical bars (odd / even days of the month)\n- parking: blue square with white P (Stāvvieta)\n- paid_zone: only the rectangular zone-entry sign of a paid / tariff zone. A P sign with payment plates (parking meter, \"Tarifu zona\") is `parking` with paid = true\n- zone_end: end of a parking zone\n- no_entry: round, red, white horizontal bar (Iebraukt aizliegts)\n- restriction_end: end of no-stopping / no-parking (sign crossed out)\n- other: any other sign (write a short English name in `name`)\n\nAdditional plates (papildzīmes) directly below a main sign belong to THAT sign. The plain grey BACK side of another sign is not a plate — ignore it. Boards that are not traffic plates (video surveillance / data protection notices, company or contact information, advertising) are NOT plates — ignore them completely:\n- `when`: when the sign applies, in OpenStreetMap opening_hours syntax, local time, e.g. \"Mo-Fr 08:00-18:00; Sa 08:00-15:00\". Crossed hammers symbol = working days (Mo-Fr). A time without day symbols applies every day (e.g. \"06:00-24:00\"). null if there is no time plate.\n- `only_for`: the sign applies ONLY to these (from plate pictograms or text such as \"Tikai ar atļaujām\", \"Tikai vēstniecību transportam\", disabled symbol, EV charging symbol): disabled, ev, taxi, bus, truck, motorcycle, residents, permit, embassy, customers, other. Empty list if none.\n- `except_for`: the sign does NOT apply to these (plate \"izņemot …\"), same values. Empty list if none.\n- `max_stay_min`: maximum parking time in minutes (e.g. \"2 h\" = 120), or null.\n- `paid`: true if a plate or symbol shows payment (parking meter, \"maksas\", \"Tarifu zona\", \"Samaksa\"), else false.\n- `tow`: true if a tow-truck plate is present, else false.\n- `zone`: true if the main sign itself is a square ZONE sign (the pictogram with the word \"ZONA\" on the same sign board), else false. A zone sign applies in the whole zone until the zone-end sign, not only to the next junction.\n- `free_min`: free parking time in minutes from a plate such as \"45 min. bez maksas\" or \"bezmaksas laiks līdz 1,5 h\" (= 90), else null. Free time is NOT `max_stay_min`: put it only in `free_min`.\n- `disc`: true if the plate requires showing the arrival time (e.g. \"norādot stāvēšanas laiku\", parking disc symbol), else false.\n- `distance_m`: distance from an arrow/distance plate (e.g. \"↑ 100 m\" = 100), or null.\n- `plate_texts`: the exact texts you read on the plates below this sign (empty list if none).\n- `plates_unreadable`: true if this sign has plates that you cannot read.\n- `confidence`: 0..1 — how sure you are about the kind AND all fields of this sign.\n- `box`: where this sign is in the photo, as [ymin, xmin, ymax, xmax] integers 0..1000 (0,0 = top-left), covering the main sign AND all its plates.\n\nSet `unreadable` = true only if the whole photo is unusable (too dark, blurred, no road scene). If there are no signs, return an empty `signs` list.",
 "schema": {
  "type": "object",
  "additionalProperties": false,
  "required": [
   "signs",
   "unreadable"
  ],
  "properties": {
   "unreadable": {
    "type": "boolean"
   },
   "signs": {
    "type": "array",
    "items": {
     "type": "object",
     "additionalProperties": false,
     "required": [
      "kind",
      "name",
      "when",
      "only_for",
      "except_for",
      "max_stay_min",
      "paid",
      "tow",
      "distance_m",
      "plate_texts",
      "plates_unreadable",
      "confidence",
      "zone",
      "free_min",
      "disc",
      "box"
     ],
     "properties": {
      "kind": {
       "type": "string",
       "enum": [
        "no_stopping",
        "no_parking",
        "no_parking_odd",
        "no_parking_even",
        "parking",
        "paid_zone",
        "zone_end",
        "restriction_end",
        "no_entry",
        "other"
       ]
      },
      "name": {
       "type": "string"
      },
      "when": {
       "type": [
        "string",
        "null"
       ]
      },
      "only_for": {
       "type": "array",
       "items": {
        "type": "string",
        "enum": [
         "disabled",
         "ev",
         "taxi",
         "bus",
         "truck",
         "motorcycle",
         "residents",
         "permit",
         "embassy",
         "customers",
         "other"
        ]
       }
      },
      "except_for": {
       "type": "array",
       "items": {
        "type": "string",
        "enum": [
         "disabled",
         "ev",
         "taxi",
         "bus",
         "truck",
         "motorcycle",
         "residents",
         "permit",
         "embassy",
         "customers",
         "other"
        ]
       }
      },
      "max_stay_min": {
       "type": [
        "integer",
        "null"
       ]
      },
      "paid": {
       "type": "boolean"
      },
      "tow": {
       "type": "boolean"
      },
      "distance_m": {
       "type": [
        "integer",
        "null"
       ]
      },
      "plate_texts": {
       "type": "array",
       "items": {
        "type": "string"
       }
      },
      "plates_unreadable": {
       "type": "boolean"
      },
      "confidence": {
       "type": "number"
      },
      "zone": {
       "type": "boolean"
      },
      "free_min": {
       "type": [
        "integer",
        "null"
       ]
      },
      "disc": {
       "type": "boolean"
      },
      "box": {
       "type": "array",
       "items": {
        "type": "integer"
       }
      }
     }
    }
   }
  }
 }
};
// ---- _shared/b1-gemini.ts ----
// Ceļa Zīmes — B1: Gemini (Google Vertex AI, ES galapunkts) zīmju nolasīšanai. Kopīgs b1-read funkcijai (01.12.2026).
// Tās pašas funkcijas kā b1-pilot/index.ts (pilottests r2: Gemini 3.1 Flash-Lite + instrukcija p2 atbilst prasībām).
// Bez Deno.serve — tikai funkcijas; tools/b1-bundle.mjs ieliek šo failu b1-read/deploy.ts (izvietošanai no Supabase paneļa).

type B1Usage = { in: number; out: number };
// deno-lint-ignore no-explicit-any
type B1Prompt = { version: string; system: string; user: string; schema: any };

function vertexHost(location: string): string {
  if (location === 'global') return 'aiplatform.googleapis.com';
  if (location === 'eu' || location === 'us') return `aiplatform.${location}.rep.googleapis.com`;
  return `${location}-aiplatform.googleapis.com`;
}
function vertexUrl(location: string, project: string, model: string): string {
  return `https://${vertexHost(location)}/v1/projects/${encodeURIComponent(project)}/locations/${location}/publishers/google/models/${encodeURIComponent(model)}:generateContent`;
}
// JPEG bez EXIF/XMP (APP1) un IPTC (APP13); attēls netiek pārkodēts
// Audits 21.12 Nr. 23: pieprasījuma ķermenis ar izmēra robežu, nolasot straumi — nevis uzticoties `content-length` galvenei (bez tās,
// piem. chunked, req.json() nolasītu visu, un garums tiktu pārbaudīts tikai pēc tam). Pārsniedz → null (straume pārtraukta).
async function readLimited(req: Request, max: number): Promise<Uint8Array | null> {
  if (!req.body) return new Uint8Array(0);
  const reader = req.body.getReader(), parts: Uint8Array[] = [];
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    n += value.byteLength;
    if (n > max) { try { await reader.cancel(); } catch { /* */ } return null; }
    parts.push(value);
  }
  const out = new Uint8Array(n);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.byteLength; }
  return out;
}
function stripExif(b: Uint8Array): Uint8Array {
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return b;
  const out: number[] = [0xff, 0xd8];
  let i = 2;
  while (i + 4 <= b.length) {
    if (b[i] !== 0xff) break;
    const m = b[i + 1];
    if (m === 0xda) { for (let k = i; k < b.length; k++) out.push(b[k]); return new Uint8Array(out); }
    const len = (b[i + 2] << 8) | b[i + 3];
    if (len < 2 || i + 2 + len > b.length) break;
    if (m !== 0xe1 && m !== 0xed) for (let k = i; k < i + 2 + len; k++) out.push(b[k]);
    i += 2 + len;
  }
  return b;
}
function hasExif(b: Uint8Array): boolean {
  if (b[0] !== 0xff || b[1] !== 0xd8) return false;
  let i = 2;
  while (i + 4 <= b.length && b[i] === 0xff && b[i + 1] !== 0xda) {
    if (b[i + 1] === 0xe1 || b[i + 1] === 0xed) return true;
    i += 2 + ((b[i + 2] << 8) | b[i + 3]);
  }
  return false;
}
function b64(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}
function unb64(s: string): Uint8Array {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
function mimeOf(b: Uint8Array): string {
  if (b[0] === 0xff && b[1] === 0xd8) return 'image/jpeg';
  return '';
}
// deno-lint-ignore no-explicit-any
function toGeminiSchema(s: any): any {
  const types = Array.isArray(s.type) ? s.type : [s.type];
  const t = types.find((x: string) => x !== 'null');
  // deno-lint-ignore no-explicit-any
  const o: any = { type: String(t).toUpperCase() };
  if (types.includes('null')) o.nullable = true;
  if (s.enum) o.enum = s.enum;
  if (s.properties) {
    o.properties = Object.fromEntries(Object.entries(s.properties).map(([k, v]) => [k, toGeminiSchema(v)]));
    o.required = s.required || [];
    o.propertyOrdering = Object.keys(s.properties);
  }
  if (s.items) o.items = toGeminiSchema(s.items);
  return o;
}
function geminiBody(P: B1Prompt, mime: string, data: string) {
  return {
    systemInstruction: { parts: [{ text: P.system }] },
    contents: [{ role: 'user', parts: [{ inlineData: { mimeType: mime, data } }, { text: P.user }] }],
    generationConfig: { temperature: 0, maxOutputTokens: 4096, responseMimeType: 'application/json', responseSchema: toGeminiSchema(P.schema) },
  };
}
// deno-lint-ignore no-explicit-any
function geminiParse(j: any): { out: unknown; usage: B1Usage } {
  const u = j?.usageMetadata || {};
  const usage = { in: u.promptTokenCount || 0, out: (u.candidatesTokenCount || 0) + (u.thoughtsTokenCount || 0) };
  const c = j?.candidates?.[0];
  // deno-lint-ignore no-explicit-any
  const text = (c?.content?.parts || []).filter((p: any) => typeof p.text === 'string' && !p.thought).map((p: any) => p.text).join('');
  if (!text) throw Object.assign(new Error('empty'), { usage });
  try { return { out: JSON.parse(text), usage }; } catch { throw Object.assign(new Error('not json'), { usage }); }
}
// Īsa pārbaude pirms atdot lietotnei (pilna — lietotnē, b1-core.js)
// deno-lint-ignore no-explicit-any
function b1ReadOk(o: any, kinds: string[]): boolean {
  return !!o && typeof o === 'object' && typeof o.unreadable === 'boolean' && Array.isArray(o.signs) && o.signs.length <= 30
    // deno-lint-ignore no-explicit-any
    && o.signs.every((s: any) => s && typeof s === 'object' && (kinds.includes(s.kind) || s.kind === 'other') && typeof s.confidence === 'number');
}
function shouldRetry(status: number, msg: string): boolean {
  return status === 429 || status === 503 || (status === 403 && /eligible paid billing|quota|rate/i.test(msg));
}

// Google piekļuves atslēga (servisa konta JWT → OAuth), kešota
let tok: { v: string; exp: number } | null = null;
function b64url(s: string | Uint8Array): string {
  const b = typeof s === 'string' ? new TextEncoder().encode(s) : s;
  return b64(b).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
async function googleToken(sa: { client_email: string; private_key: string }): Promise<string> {
  if (tok && tok.exp > Date.now() + 60000) return tok.v;
  const now = Math.floor(Date.now() / 1000);
  const head = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = b64url(JSON.stringify({ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/cloud-platform', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 }));
  const pem = sa.private_key.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
  const der = Uint8Array.from(atob(pem), c => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(head + '.' + claims)));
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: head + '.' + claims + '.' + b64url(sig) }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) throw new Error('google auth ' + r.status);
  tok = { v: j.access_token, exp: Date.now() + (j.expires_in || 3600) * 1000 };
  return tok.v;
}
// ---- /_shared ----

const SB_URL = (Deno.env.get('SUPABASE_URL') ?? '').replace(/\/$/, '');
function serverKey(): string {
  const legacy = (Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '').trim();
  if (legacy) return legacy;
  try { for (const v of Object.values(JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}'))) if (typeof v === 'string' && v) return v; } catch { /* nav */ }
  return '';
}
const KINDS = PROMPT.schema.properties.signs.items.properties.kind.enum.filter((k: string) => k !== 'other');

// <b1-read-core> (tīras funkcijas — tests/run.js)
const B1_ORIGINS = ['https://ricardsl7.github.io'];
const B1_LOCAL = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;
const B1_MAX_BYTES = 1_200_000;
function originOk(o: string | null): boolean {
  return !!o && (B1_ORIGINS.includes(o) || B1_LOCAL.test(o));
}
// Lietotāja JWT no Authorization galvenes (publiskā atslēga / anon JWT — nav lietotājs; to izšķir Supabase Auth)
function bearer(h: Headers): string {
  const m = /^Bearer\s+([A-Za-z0-9._~+/=-]{20,4096})$/.exec((h.get('authorization') || '').trim());
  return m ? m[1] : '';
}
// Kvotas diena — Rīgas laikā (tā pati, ko b1_take)
function rigaDay(d: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Riga', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}
// Konta id netiek glabāts: HMAC-SHA256(slepena sāls, datums + konts) — bez sāls nav saistāms ne ar kontu, ne ar citu dienu
async function quotaKey(salt: string, userId: string, day: string): Promise<string> {
  if (!salt || salt.length < 16) throw new Error('salt');
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(salt), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const d = new Uint8Array(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode('b1|' + day + '|' + userId)));
  return Array.from(d.slice(0, 16), x => x.toString(16).padStart(2, '0')).join('');
}
// </b1-read-core>

const cors = (o: string | null) => ({ 'Access-Control-Allow-Origin': originOk(o) ? o! : B1_ORIGINS[0], 'Access-Control-Allow-Headers': 'content-type, apikey, authorization, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Vary': 'Origin' });
const json = (o: string | null, body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors(o), 'content-type': 'application/json', 'cache-control': 'no-store' } });

// Sāls: B1_QUOTA_SALT vai atvasināta no servera atslēgas (tā jau ir Secrets; nekur netiek sūtīta)
async function quotaSalt(): Promise<string> {
  const own = (Deno.env.get('B1_QUOTA_SALT') ?? '').trim();
  if (own.length >= 16) return own;
  const sk = serverKey();
  if (!sk) return '';
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('cz-b1-quota-salt|' + sk)));
  return Array.from(d, x => x.toString(16).padStart(2, '0')).join('');
}
// Kas ir pieteicies: Supabase Auth pārbauda JWT (parakstu, derīgumu, atsaukumu). null — nav derīga lietotāja.
async function userOf(jwt: string, apikey: string): Promise<string | null> {
  if (!jwt || !apikey) return null;
  const r = await fetch(`${SB_URL}/auth/v1/user`, { headers: { authorization: 'Bearer ' + jwt, apikey }, signal: AbortSignal.timeout(8000) });
  if (r.status === 401 || r.status === 403) return null;
  if (!r.ok) throw new Error('auth ' + r.status);
  // deno-lint-ignore no-explicit-any
  const u: any = await r.json().catch(() => null);
  return typeof u?.id === 'string' && /^[0-9a-f-]{36}$/.test(u.id) ? u.id : null;
}
async function takeQuota(userId: string, key: string): Promise<string> {
  const sk = serverKey();
  const r = await fetch(`${SB_URL}/rest/v1/rpc/b1_take`, {
    method: 'POST', headers: { authorization: 'Bearer ' + sk, apikey: sk, 'content-type': 'application/json' },
    body: JSON.stringify({ p_user: userId, p_key: key, p_user_max: Number(Deno.env.get('B1_USER_DAY') || 30), p_total_max: Number(Deno.env.get('B1_TOTAL_DAY') || 300) }),
  });
  if (!r.ok) throw new Error('quota ' + r.status);
  return String(await r.json());
}

Deno.serve(async req => {
  const o = req.headers.get('origin');
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors(o) });
  if (req.method !== 'POST') return json(o, { error: 'method' }, 405);
  if (!originOk(o)) return json(o, { error: 'origin' }, 403);
  if (Number(req.headers.get('content-length') || 0) > B1_MAX_BYTES * 1.4 + 1000) return json(o, { error: 'too_large' }, 413);
  // A7: tikai pieteicies konts (JWT pārbauda Supabase Auth)
  let userId: string | null;
  try { userId = await userOf(bearer(req.headers), (Deno.env.get('SUPABASE_ANON_KEY') || req.headers.get('apikey') || '').trim()); }
  catch { return json(o, { error: 'unavailable' }, 503); }
  if (!userId) return json(o, { error: 'need_account' }, 401);
  // Audits 21.12 Nr. 23: robeža arī bez content-length (chunked) — lasa straumi līdz robežai
  let raw: Uint8Array | null;
  try { raw = await readLimited(req, B1_MAX_BYTES * 1.4 + 1000); } catch { return json(o, { error: 'bad_input' }, 400); }
  if (!raw) return json(o, { error: 'too_large' }, 413);
  // deno-lint-ignore no-explicit-any
  let body: any = null;
  try { body = JSON.parse(new TextDecoder().decode(raw)); } catch { body = null; }
  if (!body || typeof body.image !== 'string' || body.image.length > B1_MAX_BYTES * 1.4) return json(o, { error: 'bad_input' }, 400);
  let img: Uint8Array;
  try { img = stripExif(unb64(body.image)); } catch { return json(o, { error: 'bad_input' }, 400); }
  if (mimeOf(img) !== 'image/jpeg' || hasExif(img) || img.length > B1_MAX_BYTES || img.length < 1000) return json(o, { error: 'bad_image' }, 400);
  // A7: piekrišana un kvota serverī (pie konta)
  try {
    const t = await takeQuota(userId, await quotaKey(await quotaSalt(), userId, rigaDay(new Date())));
    if (t === 'no_consent') return json(o, { error: 'no_consent' }, 403);
    if (t === 'new_limit') return json(o, { error: 'new_limit' }, 429);   // Nr. 11: jauno anonīmo kontu apakšlimits
    if (t !== 'ok') return json(o, { error: 'daily_limit' }, 429);
  } catch { return json(o, { error: 'unavailable' }, 503); }
  // deno-lint-ignore no-explicit-any
  let sa: any = null;
  try { sa = JSON.parse(Deno.env.get('B1_GOOGLE_SA_JSON') || 'null'); } catch { sa = null; }
  if (!sa?.private_key) return json(o, { error: 'unavailable' }, 503);
  const url = vertexUrl((Deno.env.get('B1_LOCATION') || 'eu').trim(), (Deno.env.get('B1_GCP_PROJECT') || sa.project_id || '').trim(),
    (Deno.env.get('B1_GEMINI_MODEL') || 'gemini-3.1-flash-lite').trim());
  const t0 = Date.now();
  try {
    const token = await googleToken(sa);
    const payload = JSON.stringify(geminiBody(PROMPT, 'image/jpeg', b64(img)));
    // deno-lint-ignore no-explicit-any
    let r: Response, j: any;
    for (let k = 0; ; k++) {
      r = await fetch(url, { method: 'POST', headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' }, body: payload, signal: AbortSignal.timeout(25000) });
      j = await r.json().catch(() => ({}));
      if (r.ok || k >= 2 || !shouldRetry(r.status, String(j?.error?.message || ''))) break;
      await new Promise(res => setTimeout(res, 2000));
    }
    if (!r.ok) return json(o, { error: 'ai_failed' }, 502);
    const p = geminiParse(j);
    if (!b1ReadOk(p.out, KINDS)) return json(o, { error: 'ai_bad' }, 502);
    return json(o, { ok: true, prompt: PROMPT.version, read: p.out, ms: Date.now() - t0 });
  } catch { return json(o, { error: 'ai_failed' }, 502); }
});
