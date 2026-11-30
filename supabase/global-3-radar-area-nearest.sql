-- Ceļa Zīmes — radaru apgabals: vispirms tuvākie centram (globālais audits, īpašnieka pārskats K4, punkts 2; 29.11.2026).
--
-- KĀ PALAIST: Supabase → SQL Editor → New query → ielīmē visu šo failu → Run. Var palaist atkārtoti (kamēr nav jaunāku).
-- Palaist PĒC global-2-radar-area-wrap.sql (secība — supabase/ORDER.txt, Nr. 45). Atcelšana — supabase/rollback/global-3-radar-area-nearest-rollback.sql.
--
-- Problēma: radar_list_area atdod ≤ 5000, sakārtotus pēc mly_id. Blīvā apgabalā (> 5000 radaru) tie, kas ir tuvu braucējam
-- (apgabala centrā), varēja neatgriezties — atgriezās „pirmie pēc numura” jebkur apgabalā.
-- Labojums: kārto pēc attāluma no apgabala centra (report_dist_m, pāri antimeridiānam pareizi), tad pēc mly_id (vienāda secība).
-- Lietotne prasa apgabalu ap braucēju (centrs = braucējs), tātad atgriežas tuvākie 5000.

do $$ begin
  if to_regprocedure('public.cz_migration_begin(integer, text)') is null
     or to_regprocedure('public.cz_lng_norm(double precision)') is null then
    raise exception 'Vispirms palaid visus iepriekšējos failus līdz global-2-radar-area-wrap.sql (secība — supabase/ORDER.txt).';
  end if;
end $$;
select public.cz_migration_begin(45, 'global-3-radar-area-nearest.sql');

create or replace function public.radar_list_area(min_lat float8, min_lng float8, max_lat float8, max_lng float8)
returns table (mly_id text, value text, lat double precision, lng double precision)
language sql stable security definer set search_path = public as
$$
  with b as (
    select least(min_lat, max_lat) as s, greatest(min_lat, max_lat) as n,
           cz_lng_norm(min_lng) as w, cz_lng_norm(max_lng) as e
  ), bb as (
    select s, n, w, e, case when e >= w then e - w else e - w + 360 end as span from b
  ), c as (
    select bb.*, (s + n) / 2 as clat, cz_lng_norm(w + span / 2) as clng from bb
  )
  select x.mly_id, x.value, x.lat, x.lng from radar_signs x, c
  where (x.bad < 3 or x.good > x.bad * 2) and x.last_seen > now() - interval '365 days'
    and c.n - c.s <= 3 and c.span <= 8
    and x.lat between c.s and c.n
    and (case when c.e >= c.w then x.lng between c.w and c.e else (x.lng >= c.w or x.lng <= c.e) end)
  order by report_dist_m(c.clat, c.clng, x.lat, x.lng), x.mly_id
  limit 5000
$$;
revoke all on function public.radar_list_area(float8, float8, float8, float8) from public;
grant execute on function public.radar_list_area(float8, float8, float8, float8) to anon, authenticated;

select public.cz_migration_done(45, 'global-3-radar-area-nearest.sql');

-- PĀRBAUDE PĒC PALAIŠANAS:
--   supabase/status.sql (zara global-audit versija, gaida Nr. 47) → pēc šī faila vēl rāda tikai Nr. 46–47 lietas;
--   „VISS KĀRTĪBĀ” — pēc Nr. 47
--   select * from public.radar_list_area(56.45, 22.15, 57.45, 26.05) limit 3;           -- tuvākie Rīgas centram pirmie
-- ATCELŠANA: supabase/rollback/global-3-radar-area-nearest-rollback.sql.
