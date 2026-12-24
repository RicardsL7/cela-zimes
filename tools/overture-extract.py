#!/usr/bin/env python3
# Overture Maps vietas (places) vienai valstij → NDJSON (24.12.2026, meklēšanas 2. slānis).
# Lieto GitHub Action reizi mēnesī (.github/workflows/overture-data.yml); tālāk tools/build-overture-places.mjs filtrē,
# izmet dublikātus ar OSM un sagatavo data/overture-places/. Nolasa TIKAI tās Parquet rindu grupas, kuru robežas krustojas
# ar valsts taisnstūri (HTTP Range pieprasījumi publiskajai S3 krātuvei, bez AWS konta), ~13 no ~8 000 Latvijai.
# Lietošana: python3 tools/overture-extract.py LV out.ndjson [laidiens, piem. 2026-12-16.0]
import io, json, re, sys, time, urllib.request
import pyarrow.compute as pc
import pyarrow.parquet as pq

BASE = 'https://overturemaps-us-west-2.s3.us-west-2.amazonaws.com/'
BBOX = {'LV': (20.9, 55.6, 28.3, 58.1)}   # xmin, ymin, xmax, ymax — ar rezervi; precīzi pēc addresses.country
UA = {'User-Agent': 'CelaZimes-overture/1.0 (+https://growlab.cc)'}


def get(url, rng=None):
    h = dict(UA)
    if rng: h['Range'] = 'bytes=%d-%d' % rng
    err = None
    for i in range(6):
        try:
            return urllib.request.urlopen(urllib.request.Request(url, headers=h), timeout=120).read()
        except Exception as e:  # tīkla traucējumi — mēģina vēlreiz (1, 2, 4 … s)
            err = e
            time.sleep(2 ** i)
    raise err


class RangeFile(io.RawIOBase):
    def __init__(self, key, size): self.url, self.size, self.pos = BASE + key, size, 0
    def readable(self): return True
    def seekable(self): return True
    def tell(self): return self.pos
    def seek(self, o, w=0):
        self.pos = o if w == 0 else self.pos + o if w == 1 else self.size + o
        return self.pos
    def readinto(self, b):
        if self.pos >= self.size: return 0
        end = min(self.size, self.pos + len(b)) - 1
        d = get(self.url, (self.pos, end))
        b[:len(d)] = d
        self.pos += len(d)
        return len(d)


def listing(prefix, delimiter=''):
    q = '?list-type=2&prefix=' + prefix + ('&delimiter=' + delimiter if delimiter else '')
    x = get(BASE + q).decode()
    if '<IsTruncated>true</IsTruncated>' in x: raise SystemExit('S3 saraksts nepilns (> 1000 ierakstu) — skripts jāpapildina')
    return x


def latest_release():
    rel = re.findall(r'<Prefix>release/([0-9]{4}-[0-9]{2}-[0-9]{2}\.[0-9]+)/</Prefix>', listing('release/', '/'))
    if not rel: raise SystemExit('Overture laidieni nav atrasti')
    return sorted(rel)[-1]


def main(country, out, release=None):
    box = BBOX[country]
    release = release or latest_release()
    x = listing('release/%s/theme=places/type=place/' % release)
    files = list(zip(re.findall(r'<Key>([^<]*\.parquet)</Key>', x), map(int, re.findall(r'<Size>(\d+)</Size>', x))))
    if not files: raise SystemExit('Laidienā %s nav vietu failu' % release)
    n = 0
    with open(out, 'w', encoding='utf-8') as fo:
        for key, size in files:
            f = pq.ParquetFile(RangeFile(key, size))
            md = f.metadata
            idx = {md.schema.column(i).path: i for i in range(md.num_columns)}
            for g in range(md.num_row_groups):
                rg = md.row_group(g)
                sx, sy = rg.column(idx['bbox.xmin']).statistics, rg.column(idx['bbox.ymin']).statistics
                if not (sx and sy and sx.has_min_max and sy.has_min_max): continue
                if sx.max < box[0] or sx.min > box[2] or sy.max < box[1] or sy.min > box[3]: continue
                t = f.read_row_group(g)
                b = t.column('bbox').combine_chunks()
                bx, by = pc.struct_field(b, 'xmin'), pc.struct_field(b, 'ymin')
                m = pc.and_(pc.and_(pc.greater_equal(bx, box[0]), pc.less_equal(bx, box[2])), pc.and_(pc.greater_equal(by, box[1]), pc.less_equal(by, box[3])))
                for r in t.filter(m).to_pylist():
                    addrs = r.get('addresses') or []
                    if not any((a or {}).get('country') == country for a in addrs): continue
                    a = next((a for a in addrs if (a or {}).get('country') == country), {}) or {}
                    bb = r['bbox']
                    fo.write(json.dumps({
                        'id': r['id'], 'name': ((r.get('names') or {}).get('primary') or ''),
                        'cat': r.get('basic_category'), 'conf': r.get('confidence'),
                        'lat': round((bb['ymin'] + bb['ymax']) / 2, 6), 'lon': round((bb['xmin'] + bb['xmax']) / 2, 6),
                        'addr': a.get('freeform') or '', 'city': a.get('locality') or '',
                        'src': sorted({s.get('dataset') for s in (r.get('sources') or []) if s.get('dataset') and s.get('dataset') != 'Overture'}),
                        'status': r.get('operating_status'),
                    }, ensure_ascii=False) + '\n')
                    n += 1
    print('Overture %s: %s vietas (%s)' % (release, n, country))
    with open(out + '.release', 'w') as fr: fr.write(release)


if __name__ == '__main__':
    if len(sys.argv) < 3: raise SystemExit('Lietošana: overture-extract.py LV out.ndjson [laidiens]')
    main(sys.argv[1], sys.argv[2], sys.argv[3] if len(sys.argv) > 3 else None)
