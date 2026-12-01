// Ceļa Zīmes — B1 pilottests: Wikimedia Commons attēlu starpnieks (01.12.2026). TIKAI testa projektā, TIKAI uz laiku.
//
// KĀPĒC: Supabase panelis (kur tools/b1-prepare.js izgriež foto un augšupielādē krātuvē) savas drošības politikas (CSP) dēļ
// nedrīkst ielādēt attēlus no upload.wikimedia.org, bet drīkst no *.supabase.co. Šī funkcija atdod TIKAI Wikimedia Commons
// attēlus (publiski, ar licencēm) — nekā cita. Izvieto ar „Verify JWT” izslēgtu, palaid sagatavošanu un uzreiz izdzēs funkciju.
const OK = /^https:\/\/upload\.wikimedia\.org\/wikipedia\/commons\/(thumb\/)?[0-9a-f]\/[0-9a-f]{2}\/[^?#\s]+\.(jpe?g|png)(\/\d{3,4}px-[^?#\s]+\.(jpe?g|png))?$/i;
const STUDIO = ['https://supabase.com', 'https://app.supabase.com'];

function b1ImgAllowed(u: string | null): boolean {
  return !!u && u.length < 600 && OK.test(u) && !u.includes('..');
}

Deno.serve(async req => {
  const o = req.headers.get('origin');
  const cors = { 'Access-Control-Allow-Origin': o && STUDIO.includes(o) ? o : STUDIO[0], 'Vary': 'Origin' };
  if (req.method !== 'GET') return new Response('GET only', { status: 405, headers: cors });
  const u = new URL(req.url).searchParams.get('u');
  if (!b1ImgAllowed(u)) return new Response('only upload.wikimedia.org commons images', { status: 400, headers: cors });
  const r = await fetch(u!, { headers: { 'user-agent': 'cela-zimes-b1-pilot/1.0 (https://github.com/RicardsL7/cela-zimes; test)' }, redirect: 'error' });
  const ct = r.headers.get('content-type') || '';
  if (!r.ok || !/^image\/(jpeg|png)$/.test(ct)) return new Response('upstream ' + r.status, { status: 502, headers: cors });
  return new Response(r.body, { headers: { ...cors, 'content-type': ct, 'cache-control': 'no-store' } });
});
