-- Ceļa Zīmes — „Braucieni”: „Pa ceļam” un „Taksis” nesajaucas (īpašnieka lēmumi 18.12.2026).
--
-- KĀ PALAIST: VISPIRMS rezerves kopija (supabase/MIGRATIONS.md). Supabase → SQL Editor → New query → ielīmē visu šo failu → Run.
-- Var palaist atkārtoti (kamēr nav jaunāku). Palaist PĒC user-reports-2-retention.sql (secība — supabase/ORDER.txt, Nr. 58).
-- Atcelšana — supabase/rollback/rides-22-kind-rollback.sql.
--
-- Kas mainās:
--   • ride_requests.kind: 'share' („Pa ceļam” — kopbrauciens, ceļa izdevumu daļa) vai 'taxi' („Taksis” — licencēts pārvadātājs,
--     cena pēc tarifa). Esošie un vecās lietotnes pieprasījumi — 'share'. Pēc izveides nemaināms (mainīt drīkst tikai statusu).
--   • „Taksis” pieprasījums — tikai, ja paņemšanas vieta ir valstī ar licencētu pārvadātāju pārbaudi (cz_taxi_rings; dati no
--     data/countries.js legal.taxiLicence, pašlaik LV; node tools/build-taxi-regions.mjs). Citur — kļūda 'taxi_not_available'.
--   • Piedāvājums uz „Taksis” — tikai šoferim ar apstiprinātu licenci, cena pēc tarifa (kā līdz šim); citam — 'taxi_needs_licence'.
--     Piedāvājums uz „Pa ceļam” — jebkuram šoferim un VIENMĒR ar ceļa izdevumu griestiem (arī licencētam: viņš te ir kopbraucējs).
--   • ride_requests_open(…, p_kind) — šoferis redz tikai sava režīma pieprasījumus; bez p_kind (vecā lietotne) — visus.
--     Abām saraksta funkcijām jauna kolonna kind; tarifa cena (fare) — tikai „Taksis” pieprasījumiem.
--   • Jau nosūtītie piedāvājumi saglabā savu cenu (trigeris maina tikai jaunus); neapstiprinātie atceļas paši pēc 1 h.

do $$ begin
  if to_regprocedure('public.cz_migration_begin(integer, text)') is null
     or not exists (select 1 from public.cz_migrations where seq = 57) then
    raise exception 'Vispirms palaid visus iepriekšējos failus līdz user-reports-2-retention.sql (secība — supabase/ORDER.txt, Nr. 57).';
  end if;
end $$;
select public.cz_migration_begin(58, 'rides-22-kind.sql');

-- ---------- 1) Pieprasījuma veids ----------
alter table public.ride_requests add column if not exists kind text not null default 'share';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'ride_requests_kind_check' and conrelid = 'public.ride_requests'::regclass) then
    alter table public.ride_requests add constraint ride_requests_kind_check check (kind in ('share', 'taxi'));
  end if;
end $$;

-- ---------- 2) Dati: valstis, kur lietotnē ir licencētu pārvadātāju pārbaude ----------
create table if not exists public.cz_taxi_rings (
  poly int not null, ring smallint not null, code text not null,
  minx float8, miny float8, maxx float8, maxy float8,          -- tikai ārējai robežai (ring 0)
  pts float8[] not null,
  primary key (poly, ring)
);
alter table public.cz_taxi_rings enable row level security;
revoke all on public.cz_taxi_rings from public, anon, authenticated;
-- <taxi-data>
truncate public.cz_taxi_rings;
insert into public.cz_taxi_rings (poly, ring, code, minx, miny, maxx, maxy, pts) values
(1,0,'LV',19.648,55.6754,28.2372,58.0831,array[27.347,57.5224,26.9036,57.6282,26.5468,57.5181,26.4653,57.5689,26.2925,57.5924,26.1866,57.6849,26.2029,57.7206,26.081,57.7662,26.0543,57.7611,26.0333,57.7718,26.0242,57.7687,26.0207,57.7717,26.0266,57.7744,26.027,57.7816,26.0246,57.7834,26.0324,57.7904,26.0595,57.8474,25.735,57.9019,25.2958,58.0829,25.2824,57.9854,25.1948,58.0831,24.3579,57.8747,24.2622,57.9179,23.2006,57.567,22.805,57.878,19.8491,57.5788,19.648,57.0647,20.6845,56.0407,21.1502,56.0782,21.2464,56.1692,21.4974,56.2911,21.5789,56.3141,21.7456,56.3318,22.0055,56.4151,22.0973,56.4285,22.3361,56.4016,22.5644,56.3931,22.6935,56.3628,22.8305,56.367,22.9699,56.4121,23.0953,56.3051,23.1731,56.368,23.3161,56.3827,23.4049,56.3769,23.498,56.3431,23.7573,56.3728,24.0266,56.3231,24.1314,56.2488,24.3233,56.3023,24.4275,56.2652,24.5814,56.2913,24.5735,56.3153,24.7002,56.4048,24.8369,56.4157,24.8901,56.4667,25.0576,56.2674,25.0933,56.1878,25.231,56.1915,25.3975,56.1571,25.5362,56.1666,25.6859,56.1473,25.6925,56.0889,25.8177,56.0544,25.8589,56.0019,25.9005,56.0013,26.0382,55.9588,26.1851,55.8681,26.3956,55.7116,26.4666,55.7038,26.5825,55.6754,26.6323,55.6797,26.6489,55.7052,26.718,55.7065,26.7687,55.6766,26.8745,55.7172,26.9715,55.8102,27.1559,55.8503,27.278,55.783,27.3541,55.8089,27.6168,55.7856,27.6307,55.8969,27.9787,56.1185,28.1522,56.1696,28.2372,56.2759,28.166,56.3781,28.1906,56.4464,28.1007,56.524,28.1353,56.5799,28.0477,56.59,27.861,56.882,27.6651,56.8392,27.861,57.294,27.5245,57.4283,27.5683,57.5373,27.347,57.5224]::float8[]);
-- </taxi-data>

-- Vai punkts ir valstī ar licencētu pārvadātāju pārbaudi (tas pats noteikums kā lietotnē rides-ui.js ridesTaxiAt)
create or replace function public.cz_taxi_ok(lat float8, lng float8) returns boolean
  language plpgsql stable security definer set search_path = public as
$$
declare x float8 := lng - 360 * floor((lng + 180) / 360); p record;
begin
  if lat is null or lng is null then return false; end if;
  for p in select r.poly, r.pts from cz_taxi_rings r
           where r.ring = 0 and x between r.minx and r.maxx and lat between r.miny and r.maxy loop
    if cz_pt_in_ring(x, lat, p.pts) and not exists (
         select 1 from cz_taxi_rings h where h.poly = p.poly and h.ring > 0 and cz_pt_in_ring(x, lat, h.pts)) then
      return true;
    end if;
  end loop;
  return false;
end
$$;
revoke all on function public.cz_taxi_ok(float8, float8) from public, anon;
grant execute on function public.cz_taxi_ok(float8, float8) to authenticated;     -- vajag pieteikušamies (trigeris)

-- Pieprasījuma veids (trigerim; šoferis pats pieprasījumu var neredzēt RLS dēļ)
create or replace function public.ride_request_kind(rid uuid) returns text
  language sql stable security definer set search_path = public as
$$ select kind from ride_requests where id = rid $$;
revoke all on function public.ride_request_kind(uuid) from public, anon;
grant execute on function public.ride_request_kind(uuid) to authenticated;

-- ---------- 3) Pieprasījums: „Taksis” tikai atļautā valstī; veids nemaināms ----------
create or replace function public.ride_request_kind_check() returns trigger
  language plpgsql set search_path = public as
$$
begin
  if tg_op = 'UPDATE' then new.kind := old.kind; return new; end if;
  if new.kind = 'taxi' and not cz_taxi_ok(new.from_lat, new.from_lng) then
    raise exception 'taxi_not_available';
  end if;
  return new;
end
$$;
drop trigger if exists ride_request_kind on public.ride_requests;
create trigger ride_request_kind before insert or update on public.ride_requests
  for each row execute function public.ride_request_kind_check();

-- ---------- 4) Piedāvājums: cena pēc pieprasījuma veida (fares-1-tariff.sql, Nr. 39 — pēc šofera licences) ----------
create or replace function public.ride_offer_price_check() returns trigger
  language plpgsql set search_path = public as
$$
declare cap int; q jsonb; k text;
begin
  if tg_op = 'UPDATE' then
    if new.price_cents is distinct from old.price_cents then
      raise exception 'Cenu pēc piedāvājuma nosūtīšanas mainīt nevar';
    end if;
    new.fare := old.fare;
    return new;
  end if;
  k := public.ride_request_kind(new.request_id);
  if k is null then raise exception 'Brauciens nav atrasts'; end if;
  if k = 'taxi' then                                              -- „Taksis”: tikai licencēts pārvadātājs, cena pēc tarifa
    if not public.ride_driver_licensed(new.driver_id) then raise exception 'taxi_needs_licence'; end if;
    q := public.ride_fare_quote(new.request_id);
    if q is null then raise exception 'Brauciens nav atrasts'; end if;
    new.price_cents := (q ->> 'total')::int;                      -- tarifs; šofera ievadītā summa netiek ņemta
    new.fare := q;
    return new;
  end if;
  new.fare := null;                                               -- „Pa ceļam”: jebkurš šoferis (arī licencēts) — griesti
  if new.price_cents is not null then
    cap := public.ride_fare_cap_cents(new.request_id);
    if cap is null or new.price_cents > cap then
      raise exception 'Cena pārsniedz maksimālo (% EUR)', round(cap / 100.0, 2);
    end if;
    new.fare := jsonb_build_object('kind', 'share', 'cap', cap);
  end if;
  return new;
end
$$;

-- ---------- 5) Šoferu saraksts: tikai sava režīma pieprasījumi; kolonna kind ----------
drop function if exists public.ride_requests_open(float8, float8, float8, float8);
drop function if exists public.ride_requests_open(float8, float8, float8, float8, text);
drop function if exists public.ride_requests_coarse(uuid[]);

create function public.ride_requests_open(p_s float8 default null, p_w float8 default null,
                                          p_n float8 default null, p_e float8 default null, p_kind text default null)
  returns table (id uuid, from_lat float8, from_lng float8, from_area text, to_lat float8, to_lng float8, to_area text,
                 depart_at timestamptz, seats smallint, status text, created_at timestamptz, mine boolean,
                 pas_avg numeric, pas_count int, pas_rides int, cap_cents int, fare jsonb, kind text)
  language sql stable security definer set search_path = public as
$$
  select r.id,
         round(r.from_lat::numeric * 100) / 100, round(r.from_lng::numeric * 60) / 60, ride_area(r.from_name),
         round(r.to_lat::numeric * 100) / 100,   round(r.to_lng::numeric * 60) / 60,   ride_area(r.to_name),
         r.depart_at, r.seats, r.status, r.created_at, r.user_id = auth.uid(),
         s.avg, coalesce(s.count, 0), coalesce(s.rides, 0),
         ride_cost_cap(r.from_lat, r.from_lng, r.to_lat, r.to_lng),
         case when r.kind = 'taxi' then ride_fare_quote(r.id) end,
         r.kind
  from ride_requests r
  left join lateral (select * from rating_summary(array[r.user_id])) s on true
  where auth.uid() is not null
    and r.status = 'open' and r.depart_at >= now() - interval '30 minutes'
    and (p_s is null or r.from_lat between p_s and p_n) and (p_w is null or r.from_lng between p_w and p_e)
    and (p_kind is null or r.kind = p_kind)
  order by r.depart_at
  limit 200
$$;
revoke all on function public.ride_requests_open(float8, float8, float8, float8, text) from public, anon;
grant execute on function public.ride_requests_open(float8, float8, float8, float8, text) to authenticated;

create function public.ride_requests_coarse(ids uuid[])
  returns table (id uuid, from_lat float8, from_lng float8, from_area text, to_lat float8, to_lng float8, to_area text,
                 depart_at timestamptz, seats smallint, status text, created_at timestamptz, mine boolean,
                 pas_avg numeric, pas_count int, pas_rides int, cap_cents int, fare jsonb, kind text)
  language sql stable security definer set search_path = public as
$$
  select r.id,
         round(r.from_lat::numeric * 100) / 100, round(r.from_lng::numeric * 60) / 60, ride_area(r.from_name),
         round(r.to_lat::numeric * 100) / 100,   round(r.to_lng::numeric * 60) / 60,   ride_area(r.to_name),
         r.depart_at, r.seats, r.status, r.created_at, r.user_id = auth.uid(),
         s.avg, coalesce(s.count, 0), coalesce(s.rides, 0),
         ride_cost_cap(r.from_lat, r.from_lng, r.to_lat, r.to_lng),
         case when r.kind = 'taxi' then ride_fare_quote(r.id) end,
         r.kind
  from ride_requests r
  left join lateral (select * from rating_summary(array[r.user_id])) s on true
  where auth.uid() is not null and r.id = any(coalesce(ids[1:100], '{}'))
    and (r.status = 'open' or exists (select 1 from ride_offers o where o.request_id = r.id and o.driver_id = auth.uid()))
$$;
revoke all on function public.ride_requests_coarse(uuid[]) from public, anon;
grant execute on function public.ride_requests_coarse(uuid[]) to authenticated;

select public.cz_migration_done(58, 'rides-22-kind.sql');

-- PĀRBAUDE PĒC PALAIŠANAS:
--   supabase/status.sql → „VISS KĀRTĪBĀ”
--   select public.cz_taxi_ok(56.95, 24.10), public.cz_taxi_ok(52.52, 13.40);   -- true, false (Rīga, Berlīne)
--   select kind, count(*) from public.ride_requests group by kind;             -- tikai 'share'
-- ATCELŠANA: supabase/rollback/rides-22-kind-rollback.sql.
