// B1 pilottests: atvērto foto sagatavošana PĀRLŪKĀ (01.12.2026). Bez servera, bez atslēgām; attēla baiti nenonāk ne čatā, ne repozitorijā.
//   1) Supabase TESTA projekts → Storage → b1-pilot → mape in/ (atvērta pārlūkā).
//   2) Izstrādes rīkos (vai Claude pārlūkā) ielīmē šo failu un izsauc:  await b1Prepare({ proxy })  → foto tiek augšupielādēti mapē in/
//      (proxy — sk. b1PhotoFile; b1-img testa projektā izvieto tikai uz šo brīdi un pēc tam izdzēš).
// Ko dara: katram b1-pilot/photos.json ierakstam ielādē Wikimedia Commons attēlu (CORS atļauts), izgriež crop apgabalu,
// samazina līdz ≤ 1280 px garākajā malā un pārkodē JPEG (EXIF nepaliek), tad iedod lapas augšupielādes laukam (input[type=file]).
// Licences (CC BY / CC BY-SA) un autori — b1-pilot/SOURCES.md; apgriezti foto tiek glabāti tikai privātā testa krātuvē.
const B1_MAX = 1280;
const B1_PHOTOS_URL = 'https://raw.githubusercontent.com/RicardsL7/cela-zimes/b1-pilot/b1-pilot/photos.json';

// Izgriešanas taisnstūris pikseļos un izvades izmērs (tīra funkcija — tests/run.js)
function b1CropRect(w, h, crop, max = B1_MAX) {
  const c = Array.isArray(crop) && crop.length === 4 ? crop : [0, 0, 1, 1];
  const sx = Math.round(c[0] * w), sy = Math.round(c[1] * h);
  const sw = Math.max(1, Math.round((c[2] - c[0]) * w)), sh = Math.max(1, Math.round((c[3] - c[1]) * h));
  const k = Math.min(1, max / Math.max(sw, sh));
  return { sx, sy, sw, sh, dw: Math.max(1, Math.round(sw * k)), dh: Math.max(1, Math.round(sh * k)) };
}

// proxy — Supabase panelī (CSP neļauj upload.wikimedia.org): testa projekta funkcija b1-img, piem.
//   'https://<testa-projekts>.supabase.co/functions/v1/b1-img?u='
async function b1PhotoFile(p, proxy) {
  const res = await fetch(proxy ? proxy + encodeURIComponent(p.src) : p.src);
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const url = URL.createObjectURL(await res.blob());
  const im = new Image();
  im.src = url;
  try { await im.decode(); } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
  // crop ir daļās no ORIĢINĀLA; avots var būt samazināts (1920 px) — daļas nemainās
  const r = b1CropRect(im.naturalWidth, im.naturalHeight, p.crop);
  const cv = document.createElement('canvas');
  cv.width = r.dw; cv.height = r.dh;
  cv.getContext('2d').drawImage(im, r.sx, r.sy, r.sw, r.sh, 0, 0, r.dw, r.dh);
  const blob = await new Promise(res => cv.toBlob(res, 'image/jpeg', 0.9));
  return new File([blob], p.id + '.jpg', { type: 'image/jpeg' });
}

async function b1Prepare(opts = {}) {
  const man = opts.photos ? { photos: opts.photos } : await (await fetch(opts.url || B1_PHOTOS_URL)).json();
  const list = man.photos.filter(p => !opts.ids || opts.ids.includes(p.id));
  const files = [], errors = [];
  for (const p of list) { try { files.push(await b1PhotoFile(p, opts.proxy)); } catch (e) { errors.push(p.id + ': ' + (e && e.message || e)); } }
  if (opts.attach !== false) {
    const inp = document.querySelector('input[type=file]');
    if (!inp) return { files: files.length, errors, attached: false, hint: 'Atver Storage → b1-pilot → in/ (augšupielādes lauks nav atrasts)' };
    const dt = new DataTransfer();
    for (const f of files) dt.items.add(f);
    inp.files = dt.files;
    inp.dispatchEvent(new Event('change', { bubbles: true }));
  }
  window.b1Files = files;
  return { files: files.length, bytes: files.reduce((s, f) => s + f.size, 0), errors, attached: opts.attach !== false };
}

if (typeof module !== 'undefined') module.exports = { b1CropRect, B1_MAX };
