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
import PROMPT from '../b1-pilot/prompt.json' with { type: 'json' };
import { b1ReadOk, b64, geminiBody, geminiParse, googleToken, hasExif, mimeOf, readLimited, shouldRetry, stripExif, unb64, vertexUrl } from '../_shared/b1-gemini.ts';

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
