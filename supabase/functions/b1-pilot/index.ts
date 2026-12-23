// Ceļa Zīmes — B1 pilottests: AI zīmju nolasīšana (Supabase Edge Function "b1-pilot"). 01.12.2026.
//
// TIKAI ATSEVIŠĶAJĀ TESTA PROJEKTĀ (cela-zimes-test). NEKAD neizvieto produkcijas projektā (pkqusuoicxmwcgwsrdqy):
// tur nav ne krātuves b1-pilot, ne atslēgas, un lietotāju dati pilottestā netiek izmantoti.
//
// KO DARA: paņem sagatavotos foto no privātās krātuves b1-pilot/in/<id>.jpg (atvērtie foto ar licencēm un īpašnieka foto),
// noņem EXIF, nosūta to pašu instrukciju un JSON shēmu (prompt.json) diviem modeļiem Google Vertex AI ES galapunktā:
//   • gemini — Gemini 3.1 Flash-Lite   • haiku — Claude Haiku 5.5
// Atbildes (+ laiks, tokeni) ieraksta b1-pilot/results/<run>/<id>.<model>.json un atdod atbildē. Lēmumu „drīkst / nedrīkst”
// šeit NEpieņem — to dara tools/b1-score.mjs ar parking.js (tas pats kods, kas lietotnē).
//
// DROŠĪBA:
//   • palaist var tikai ar servera atslēgu (service_role vai sb_secret_…), Verify JWT izslēgts (pārbaude kodā);
//   • Google atslēga — tikai Supabase Secrets (B1_GOOGLE_SA_JSON); nekad atbildē, žurnālā vai repozitorijā;
//   • viens izsaukums apstrādā ≤ 8 foto (partijas) — izmaksas un laiks paredzami; {"dry": true} — bez AI (0 USD).
// Iestatījumi (Secrets): B1_GOOGLE_SA_JSON (obligāts); B1_LOCATION (noklusējums 'eu'); B1_GEMINI_MODEL; B1_HAIKU_MODEL.
import PROMPT from './prompt.json' with { type: 'json' };

const BUCKET = 'b1-pilot';
const SB_URL = (Deno.env.get('SUPABASE_URL') ?? '').replace(/\/$/, '');
// Servera atslēgas: vecā service_role (JWT) un/vai jaunās sb_secret_… (SUPABASE_SECRET_KEYS — JSON {nosaukums: atslēga})
function secretKeys(): string[] {
  const out: string[] = [];
  const legacy = (Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '').trim();
  if (legacy) out.push(legacy);
  try { for (const v of Object.values(JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}'))) if (typeof v === 'string' && v) out.push(v); } catch { /* nav */ }
  return out;
}
const SB_KEYS = secretKeys();
const SB_KEY = SB_KEYS[0] ?? '';
// CORS — tikai Supabase panelim (Edge Functions → Test); citur (curl) CORS nav vajadzīgs
const STUDIO = ['https://supabase.com', 'https://app.supabase.com'];
const corsFor = (o: string | null) => ({ 'Access-Control-Allow-Origin': o && STUDIO.includes(o) ? o : STUDIO[0], 'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Vary': 'Origin' });
let CORS = corsFor(null);

// <b1-core> (tīras funkcijas — tests/run.js tās pārbauda bez tīkla)
type Usage = { in: number; out: number };
const B1_MODELS = ['gemini', 'haiku'] as const;
type B1Model = typeof B1_MODELS[number];

function vertexHost(location: string): string {
  if (location === 'global') return 'aiplatform.googleapis.com';
  if (location === 'eu' || location === 'us') return `aiplatform.${location}.rep.googleapis.com`;
  return `${location}-aiplatform.googleapis.com`;
}
function vertexUrl(location: string, project: string, publisher: string, model: string, method: string): string {
  return `https://${vertexHost(location)}/v1/projects/${encodeURIComponent(project)}/locations/${location}/publishers/${publisher}/models/${encodeURIComponent(model)}:${method}`;
}

// JPEG bez EXIF/XMP (APP1) un IPTC (APP13) — atrašanās vieta, ierīce, laiks. Attēls netiek pārkodēts.
function stripExif(b: Uint8Array): Uint8Array {
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return b;
  const out: number[] = [0xff, 0xd8];
  let i = 2;
  while (i + 4 <= b.length) {
    if (b[i] !== 0xff) break;
    const m = b[i + 1];
    if (m === 0xda) { for (let k = i; k < b.length; k++) out.push(b[k]); return new Uint8Array(out); }   // SOS — tālāk attēla dati
    const len = (b[i + 2] << 8) | b[i + 3];
    if (len < 2 || i + 2 + len > b.length) break;
    if (m !== 0xe1 && m !== 0xed) for (let k = i; k < i + 2 + len; k++) out.push(b[k]);
    i += 2 + len;
  }
  return b;                                                    // neparasts fails — atstāj kā ir (pārbaude zemāk)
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
function mimeOf(b: Uint8Array): string {
  if (b[0] === 0xff && b[1] === 0xd8) return 'image/jpeg';
  if (b[0] === 0x89 && b[1] === 0x50) return 'image/png';
  if (b[0] === 0x52 && b[1] === 0x49 && b[8] === 0x57) return 'image/webp';
  return '';
}

// JSON Schema → Gemini responseSchema (OpenAPI apakškopa: type lielajiem burtiem, nullable, bez additionalProperties)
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
function geminiBody(mime: string, data: string) {
  return {
    systemInstruction: { parts: [{ text: PROMPT.system }] },
    contents: [{ role: 'user', parts: [{ inlineData: { mimeType: mime, data } }, { text: PROMPT.user }] }],
    generationConfig: { temperature: 0, maxOutputTokens: 4096, responseMimeType: 'application/json', responseSchema: toGeminiSchema(PROMPT.schema) },
  };
}
// deno-lint-ignore no-explicit-any
function geminiParse(j: any): { out: unknown; usage: Usage } {
  const u = j?.usageMetadata || {};
  const usage = { in: u.promptTokenCount || 0, out: (u.candidatesTokenCount || 0) + (u.thoughtsTokenCount || 0) };
  const c = j?.candidates?.[0];
  // deno-lint-ignore no-explicit-any
  const text = (c?.content?.parts || []).filter((p: any) => typeof p.text === 'string' && !p.thought).map((p: any) => p.text).join('');
  if (!text) throw Object.assign(new Error('tukša atbilde' + (c?.finishReason ? ' (' + c.finishReason + ')' : '')), { usage });
  try { return { out: JSON.parse(text), usage }; } catch { throw Object.assign(new Error('nav JSON'), { usage }); }
}
function claudeBody(mime: string, data: string) {
  return {
    anthropic_version: 'vertex-2023-10-16',
    max_tokens: 4096,
    system: PROMPT.system,
    tools: [{ name: 'report_signs', description: 'Report the road signs visible in the photo.', input_schema: PROMPT.schema }],
    tool_choice: { type: 'tool', name: 'report_signs' },
    messages: [{ role: 'user', content: [{ type: 'image', source: { type: 'base64', media_type: mime, data } }, { type: 'text', text: PROMPT.user }] }],
  };
}
// deno-lint-ignore no-explicit-any
function claudeParse(j: any): { out: unknown; usage: Usage } {
  const usage = { in: j?.usage?.input_tokens || 0, out: j?.usage?.output_tokens || 0 };
  // deno-lint-ignore no-explicit-any
  const t = (j?.content || []).find((c: any) => c.type === 'tool_use' && c.name === 'report_signs');
  if (!t || typeof t.input !== 'object') throw Object.assign(new Error('nav tool_use' + (j?.stop_reason ? ' (' + j.stop_reason + ')' : '')), { usage });
  return { out: t.input, usage };
}
// Kuri foto šajā izsaukumā: ids (ja doti) vai from/count no sakārtotā saraksta; ≤ 8
function pickBatch(all: string[], body: { ids?: unknown; from?: unknown; count?: unknown }): string[] {
  const sorted = all.slice().sort();
  if (Array.isArray(body.ids)) return body.ids.filter((x): x is string => typeof x === 'string' && sorted.includes(x)).slice(0, 8);
  const from = Math.max(0, Math.floor(Number(body.from) || 0));
  const count = Math.min(8, Math.max(1, Math.floor(Number(body.count) || 5)));
  return sorted.slice(from, from + count);
}
const RUN_RE = /^[a-z0-9][a-z0-9-]{0,39}$/;
// Google izmēģinājuma konts: ātri pēc kārtas sūtīti pieprasījumi dažkārt saņem 403 („eligible paid billing account”) vai 429 —
// tas ir ātruma ierobežojums. Atkārto (≤ 2 reizes, ar pauzi); citas kļūdas neatkārto.
const B1_PACE_MS = 2500, B1_RETRY_MS = 4000, B1_RETRIES = 2;
function shouldRetry(status: number, msg: string): boolean {
  return status === 429 || status === 503 || (status === 403 && /eligible paid billing|quota|rate/i.test(msg));
}
const ID_RE = /^[a-z0-9][a-z0-9_-]{0,39}$/;
// </b1-core>

// ---------- Google piekļuves atslēga (servisa konta JWT → OAuth) ----------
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
  if (!r.ok || !j.access_token) throw new Error('Google piekļuve neizdevās: ' + String(j.error_description || j.error || r.status).slice(0, 200));
  tok = { v: j.access_token, exp: Date.now() + (j.expires_in || 3600) * 1000 };
  return tok.v;
}

// ---------- Krātuve (service_role — tikai serverī) ----------
const sbHead = () => ({ authorization: 'Bearer ' + SB_KEY, apikey: SB_KEY });
// id → faila nosaukums mapē in/ (c04.jpg, own03.jpg …)
async function listInputs(): Promise<Map<string, string>> {
  const r = await fetch(`${SB_URL}/storage/v1/object/list/${BUCKET}`, { method: 'POST', headers: { ...sbHead(), 'content-type': 'application/json' }, body: JSON.stringify({ prefix: 'in/', limit: 1000 }) });
  if (!r.ok) throw new Error('krātuve: saraksts ' + r.status);
  const names = new Map<string, string>();
  // deno-lint-ignore no-explicit-any
  for (const o of (await r.json()) as any[]) {
    const n = String(o.name || ''), id = n.replace(/\.[^.]+$/, '');
    if (/\.(jpe?g|png|webp)$/i.test(n) && ID_RE.test(id)) names.set(id, n);
  }
  return names;
}
async function getInput(id: string, names: Map<string, string>): Promise<Uint8Array> {
  const r = await fetch(`${SB_URL}/storage/v1/object/${BUCKET}/in/${encodeURIComponent(names.get(id) || id + '.jpg')}`, { headers: sbHead() });
  if (!r.ok) throw new Error('krātuve: foto ' + id + ' ' + r.status);
  return new Uint8Array(await r.arrayBuffer());
}
async function putResult(run: string, id: string, model: string, obj: unknown): Promise<void> {
  await fetch(`${SB_URL}/storage/v1/object/${BUCKET}/results/${run}/${id}.${model}.json`, {
    method: 'POST', headers: { ...sbHead(), 'content-type': 'application/json', 'x-upsert': 'true' }, body: JSON.stringify(obj),
  });
}

// ---------- Viens modelis, viens foto ----------
async function callModel(model: B1Model, cfg: { project: string; location: string; gemini: string; haiku: string }, token: string, mime: string, data: string) {
  const t0 = Date.now();
  const isG = model === 'gemini';
  const url = vertexUrl(cfg.location, cfg.project, isG ? 'google' : 'anthropic', isG ? cfg.gemini : cfg.haiku, isG ? 'generateContent' : 'rawPredict');
  try {
    const body = JSON.stringify(isG ? geminiBody(mime, data) : claudeBody(mime, data));
    // deno-lint-ignore no-explicit-any
    let r: Response, j: any, tries = 0, t1 = Date.now();
    for (;;) {
      t1 = Date.now();
      r = await fetch(url, { method: 'POST', headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' }, body, signal: AbortSignal.timeout(60000) });
      j = await r.json().catch(() => ({}));
      if (r.ok || tries >= B1_RETRIES || !shouldRetry(r.status, String(j?.error?.message || j?.message || ''))) break;
      tries++;
      await new Promise(res => setTimeout(res, B1_RETRY_MS));
    }
    if (!r.ok) return { ok: false, error: `HTTP ${r.status}: ${String(j?.error?.message || j?.message || '').slice(0, 300)}`, ms: Date.now() - t1, tries, usage: { in: 0, out: 0 } };
    const p = isG ? geminiParse(j) : claudeParse(j);
    return { ok: true, out: p.out, ms: Date.now() - t1, tries, usage: p.usage };   // ms — tikai veiksmīgais pieprasījums
  } catch (e) {
    // deno-lint-ignore no-explicit-any
    return { ok: false, error: String((e as any)?.message || e).slice(0, 300), ms: Date.now() - t0, usage: (e as any)?.usage || { in: 0, out: 0 } };
  }
}

// Palaist var tikai ar servera atslēgu (service_role vai sb_secret_…) — salīdzina ar projekta atslēgām, nevis tic JWT saturam.
// Izvieto ar „Verify JWT” IZSLĒGTU (jaunās sb_secret_ atslēgas nav JWT); šī pārbaude to aizstāj.
function sameStr(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
function isServiceRole(req: Request): boolean {
  const bearer = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
  const apikey = (req.headers.get('apikey') || '').trim();
  return SB_KEYS.length > 0 && SB_KEYS.some(k => (bearer && sameStr(bearer, k)) || (apikey && sameStr(apikey, k)));
}
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o, null, 1), { status, headers: { ...CORS, 'content-type': 'application/json' } });

Deno.serve(async req => {
  CORS = corsFor(req.headers.get('origin'));
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'tikai POST' }, 405);
  if (!isServiceRole(req)) return json({ error: 'tikai ar servera atslēgu (service_role / secret)' }, 403);
  // deno-lint-ignore no-explicit-any
  const body: any = await req.json().catch(() => ({}));
  const run = String(body.run || 'r1');
  if (!RUN_RE.test(run)) return json({ error: 'run: a-z, 0-9, „-”' }, 400);
  const models = (Array.isArray(body.models) ? body.models : B1_MODELS).filter((m: string): m is B1Model => (B1_MODELS as readonly string[]).includes(m));
  let sa: { client_email: string; private_key: string; project_id: string } | null = null;
  try { sa = JSON.parse(Deno.env.get('B1_GOOGLE_SA_JSON') || 'null'); } catch { sa = null; }
  const cfg = {
    project: (Deno.env.get('B1_GCP_PROJECT') || sa?.project_id || '').trim(),
    location: (Deno.env.get('B1_LOCATION') || 'eu').trim(),
    gemini: (Deno.env.get('B1_GEMINI_MODEL') || 'gemini-3.1-flash-lite').trim(),
    haiku: (Deno.env.get('B1_HAIKU_MODEL') || 'claude-haiku-5-5').trim(),
  };
  let ids: string[], names: Map<string, string>;
  try {
    names = await listInputs();
    const raw = [...names.keys()];
    ids = pickBatch(raw, body);
    if (body.dry) return json({ dry: true, prompt: PROMPT.version, photos: raw.length, all: raw.sort(), batch: ids, models, location: cfg.location, gemini: cfg.gemini, haiku: cfg.haiku, key: !!sa?.private_key, project: !!cfg.project });
  } catch (e) { return json({ error: String((e as Error).message) }, 500); }
  if (!sa?.private_key || !sa.client_email || !cfg.project) return json({ error: 'nav B1_GOOGLE_SA_JSON (Supabase → Edge Functions → Secrets)' }, 500);
  let token: string;
  try { token = await googleToken(sa); } catch (e) { return json({ error: String((e as Error).message) }, 502); }
  const results = [];
  for (const [n, id] of ids.entries()) {
    if (n) await new Promise(res => setTimeout(res, B1_PACE_MS));
    let img: Uint8Array;
    try { img = stripExif(await getInput(id, names)); } catch (e) { results.push({ id, error: String((e as Error).message) }); continue; }
    const mime = mimeOf(img);
    if (!mime || hasExif(img)) { results.push({ id, error: !mime ? 'nav JPEG/PNG/WebP' : 'EXIF nevarēja noņemt — foto netiek sūtīts' }); continue; }
    if (img.length > 3.5e6) { results.push({ id, error: 'foto > 3,5 MB — samazini (tools/b1-prepare)' }); continue; }
    const data = b64(img);
    const rs = await Promise.all(models.map((m: B1Model) => callModel(m, cfg, token, mime, data)));
    for (let k = 0; k < models.length; k++) {
      const row = { id, model: models[k], prompt: PROMPT.version, at: new Date().toISOString(), bytes: img.length, ...rs[k] };
      await putResult(run, id, models[k], row).catch(() => {});
      results.push(row);
    }
  }
  return json({ run, prompt: PROMPT.version, batch: ids, next: body.ids ? null : (Math.max(0, Math.floor(Number(body.from) || 0)) + ids.length), results });
});
