// Ceļa Zīmes — B1: zīmju nolasīšana no lietotāja foto (Supabase Edge Function "b1-read"). 01.12.2026.
//
// PAGAIDĀM TIKAI TESTA PROJEKTĀ (cela-zimes-test) UN PREVIEW VERSIJAI. Produkcijā netiek izvietota, kamēr nav jurista
// apstiprinājuma un īpašnieka atļaujas (tad — pieteikšanās pārbaude, piekrišana serverī, kvotas uz kontu).
//
// KO DARA: saņem vienu jau samazinātu JPEG (lietotne: ≤ 1280 px, pārkodēts — EXIF nav), vēlreiz noņem EXIF, nosūta
// Gemini 3.1 Flash-Lite Vertex AI ES galapunktā (`eu`) ar instrukciju p2 (b1-pilot/prompt.json) un atdod nolasītās zīmes
// JSON. Lēmumu „drīkst / nedrīkst” pieņem lietotne (b1-core.js + parking.js). Foto netiek saglabāts un nenonāk žurnālā.
//
// AIZSARDZĪBA (preview): tikai atļautās lapas (Origin); ≤ B1_USER_DAY nolasījumi dienā no vienas IP (glabāta tikai SHA-256 ar
// dienas sāli) un ≤ B1_TOTAL_DAY kopā dienā (b1-pilot/sql/b1-read-quota.sql); foto ≤ 1,2 MB. Atslēga — tikai Secrets.
// Iestatījumi (Secrets): B1_GOOGLE_SA_JSON (obligāts); B1_LOCATION ('eu'); B1_GEMINI_MODEL; B1_USER_DAY (30); B1_TOTAL_DAY (300).
import PROMPT from '../b1-pilot/prompt.json' with { type: 'json' };
import { b1ReadOk, b64, geminiBody, geminiParse, googleToken, hasExif, mimeOf, shouldRetry, stripExif, unb64, vertexUrl } from '../_shared/b1-gemini.ts';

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
function clientIp(h: Headers): string {
  return (h.get('cf-connecting-ip') || (h.get('x-forwarded-for') || '').split(',')[0] || '').trim() || 'unknown';
}
// IP netiek glabāta: tikai SHA-256(IP + datums) — nākamajā dienā vairs nav saistāma
async function quotaKey(ip: string, day: string): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('b1|' + day + '|' + ip)));
  return Array.from(d.slice(0, 16), x => x.toString(16).padStart(2, '0')).join('');
}
// </b1-read-core>

const cors = (o: string | null) => ({ 'Access-Control-Allow-Origin': originOk(o) ? o! : B1_ORIGINS[0], 'Access-Control-Allow-Headers': 'content-type, apikey, authorization, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Vary': 'Origin' });
const json = (o: string | null, body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors(o), 'content-type': 'application/json', 'cache-control': 'no-store' } });

async function takeQuota(key: string): Promise<boolean> {
  const sk = serverKey();
  const r = await fetch(`${SB_URL}/rest/v1/rpc/b1_take`, {
    method: 'POST', headers: { authorization: 'Bearer ' + sk, apikey: sk, 'content-type': 'application/json' },
    body: JSON.stringify({ p_key: key, p_user_max: Number(Deno.env.get('B1_USER_DAY') || 30), p_total_max: Number(Deno.env.get('B1_TOTAL_DAY') || 300) }),
  });
  if (!r.ok) throw new Error('quota ' + r.status);
  return (await r.json()) === true;
}

Deno.serve(async req => {
  const o = req.headers.get('origin');
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors(o) });
  if (req.method !== 'POST') return json(o, { error: 'method' }, 405);
  if (!originOk(o)) return json(o, { error: 'origin' }, 403);
  if (Number(req.headers.get('content-length') || 0) > B1_MAX_BYTES * 1.4 + 1000) return json(o, { error: 'too_large' }, 413);
  // deno-lint-ignore no-explicit-any
  const body: any = await req.json().catch(() => null);
  if (!body || typeof body.image !== 'string' || body.image.length > B1_MAX_BYTES * 1.4) return json(o, { error: 'bad_input' }, 400);
  let img: Uint8Array;
  try { img = stripExif(unb64(body.image)); } catch { return json(o, { error: 'bad_input' }, 400); }
  if (mimeOf(img) !== 'image/jpeg' || hasExif(img) || img.length > B1_MAX_BYTES || img.length < 1000) return json(o, { error: 'bad_image' }, 400);
  try {
    if (!(await takeQuota(await quotaKey(clientIp(req.headers), new Date().toISOString().slice(0, 10))))) return json(o, { error: 'daily_limit' }, 429);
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
