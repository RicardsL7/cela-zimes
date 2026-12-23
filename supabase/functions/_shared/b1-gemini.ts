// Ceļa Zīmes — B1: Gemini (Google Vertex AI, ES galapunkts) zīmju nolasīšanai. Kopīgs b1-read funkcijai (01.12.2026).
// Tās pašas funkcijas kā b1-pilot/index.ts (pilottests r2: Gemini 3.1 Flash-Lite + instrukcija p2 atbilst prasībām).
// Bez Deno.serve — tikai funkcijas; tools/b1-bundle.mjs ieliek šo failu b1-read/deploy.ts (izvietošanai no Supabase paneļa).

export type B1Usage = { in: number; out: number };
// deno-lint-ignore no-explicit-any
export type B1Prompt = { version: string; system: string; user: string; schema: any };

export function vertexHost(location: string): string {
  if (location === 'global') return 'aiplatform.googleapis.com';
  if (location === 'eu' || location === 'us') return `aiplatform.${location}.rep.googleapis.com`;
  return `${location}-aiplatform.googleapis.com`;
}
export function vertexUrl(location: string, project: string, model: string): string {
  return `https://${vertexHost(location)}/v1/projects/${encodeURIComponent(project)}/locations/${location}/publishers/google/models/${encodeURIComponent(model)}:generateContent`;
}
// JPEG bez EXIF/XMP (APP1) un IPTC (APP13); attēls netiek pārkodēts
// Audits 21.12 Nr. 23: pieprasījuma ķermenis ar izmēra robežu, nolasot straumi — nevis uzticoties `content-length` galvenei (bez tās,
// piem. chunked, req.json() nolasītu visu, un garums tiktu pārbaudīts tikai pēc tam). Pārsniedz → null (straume pārtraukta).
export async function readLimited(req: Request, max: number): Promise<Uint8Array | null> {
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
export function stripExif(b: Uint8Array): Uint8Array {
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
export function hasExif(b: Uint8Array): boolean {
  if (b[0] !== 0xff || b[1] !== 0xd8) return false;
  let i = 2;
  while (i + 4 <= b.length && b[i] === 0xff && b[i + 1] !== 0xda) {
    if (b[i + 1] === 0xe1 || b[i + 1] === 0xed) return true;
    i += 2 + ((b[i + 2] << 8) | b[i + 3]);
  }
  return false;
}
export function b64(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}
export function unb64(s: string): Uint8Array {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
export function mimeOf(b: Uint8Array): string {
  if (b[0] === 0xff && b[1] === 0xd8) return 'image/jpeg';
  return '';
}
// deno-lint-ignore no-explicit-any
export function toGeminiSchema(s: any): any {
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
export function geminiBody(P: B1Prompt, mime: string, data: string) {
  return {
    systemInstruction: { parts: [{ text: P.system }] },
    contents: [{ role: 'user', parts: [{ inlineData: { mimeType: mime, data } }, { text: P.user }] }],
    generationConfig: { temperature: 0, maxOutputTokens: 4096, responseMimeType: 'application/json', responseSchema: toGeminiSchema(P.schema) },
  };
}
// deno-lint-ignore no-explicit-any
export function geminiParse(j: any): { out: unknown; usage: B1Usage } {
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
export function b1ReadOk(o: any, kinds: string[]): boolean {
  return !!o && typeof o === 'object' && typeof o.unreadable === 'boolean' && Array.isArray(o.signs) && o.signs.length <= 30
    // deno-lint-ignore no-explicit-any
    && o.signs.every((s: any) => s && typeof s === 'object' && (kinds.includes(s.kind) || s.kind === 'other') && typeof s.confidence === 'number');
}
export function shouldRetry(status: number, msg: string): boolean {
  return status === 429 || status === 503 || (status === 403 && /eligible paid billing|quota|rate/i.test(msg));
}

// Google piekļuves atslēga (servisa konta JWT → OAuth), kešota
let tok: { v: string; exp: number } | null = null;
function b64url(s: string | Uint8Array): string {
  const b = typeof s === 'string' ? new TextEncoder().encode(s) : s;
  return b64(b).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export async function googleToken(sa: { client_email: string; private_key: string }): Promise<string> {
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
