-- Ceļa Zīmes — radaru apgabals pāri antimeridiānam (globālais audits, īpašnieka pārskats K4, punkts 1; 29.11.2026).
--
-- KĀ PALAIST: Supabase → SQL Editor → New query → ielīmē visu šo failu → Run. Var palaist atkārtoti (kamēr nav jaunāku).
-- Palaist PĒC global-1-anywhere.sql (secība — supabase/ORDER.txt, Nr. 44). Atcelšana — supabase/rollback/global-2-radar-area-wrap-rollback.sql.
--
-- Problēma: radar_list_area (Nr. 43) apgabalu, kas šķērso antimeridiānu (Fidži, Čukotka, Aļaskas Aleutu salas), nesaprata:
-- min_lng > max_lng → least / greatest samainīja vietām → „platums” ~350° > 8° → tukšs saraksts. Garums ārpus ±180
-- (MapLibre dod 181°, −185° u.tml.) — arī tukšs.
-- Labojums:
--   • cz_lng_norm(x) — garums [−180, 180).
--   • radar_list_area: abus garumus normalizē; ja rietumu mala > austrumu malas — apgabals iet pāri antimeridiānam
--     (lng ≥ rietumu VAI lng ≤ austrumu). Platums = (austrumu − rietumu + 360) mod 360 ≤ 8°, augstums ≤ 3° — kā līdz šim.
--   Lietotne jau tagad sadala šādu apgabalu divos (geo.js czBboxSplit) — strādā ar abām servera versijām.

do $$ begin
  if to_regprocedure('public.cz_migration_begin(integer, text)') is null
     or to_regprocedure('public.radar_list_area(double precision, double precision, double precision, double precision)') is null then
    raise exception 'Vispirms palaid visus iepriekšējos failus līdz global-1-anywhere.sql (secība — supabase/ORDER.txt).';
  end if;
end $$;
select public.cz_migration_begin(44, 'global-2-radar-area-wrap.sql');

create or replace function public.cz_lng_norm(x float8) returns float8
  language sql immutable as
$$ select x - 360 * floor((x + 180) / 360) $$;

create or replace function public.radar_list_area(min_lat float8, min_lng float8, max_lat float8, max_lng float8)
returns table (mly_id text, value text, lat double precision, lng double precision)
language sql stable security definer set search_path = public as
$$
  with b as (
    select least(min_lat, max_lat) as s, greatest(min_lat, max_lat) as n,
           cz_lng_norm(min_lng) as w, cz_lng_norm(max_lng) as e
  ), bb as (
    select s, n, w, e, case when e >= w then e - w else e - w + 360 end as span from b
  )
  select x.mly_id, x.value, x.lat, x.lng from radar_signs x, bb
  where (x.bad < 3 or x.good > x.bad * 2) and x.last_seen > now() - interval '365 days'
    and bb.n - bb.s <= 3 and bb.span <= 8
    and x.lat between bb.s and bb.n
    and (case when bb.e >= bb.w then x.lng between bb.w and bb.e else (x.lng >= bb.w or x.lng <= bb.e) end)
  order by x.mly_id
  limit 5000
$$;
revoke all on function public.radar_list_area(float8, float8, float8, float8) from public;
grant execute on function public.radar_list_area(float8, float8, float8, float8) to anon, authenticated;

select public.cz_migration_done(44, 'global-2-radar-area-wrap.sql');

-- PĀRBAUDE PĒC PALAIŠANAS:
--   supabase/status.sql (zara global-audit versija, gaida Nr. 47) → pēc šī faila vēl rāda tikai Nr. 45–47 lietas;
--   „VISS KĀRTĪBĀ” — pēc Nr. 47
--   select public.cz_lng_norm(181), public.cz_lng_norm(-185);                          -- -179, 175
--   select count(*) from public.radar_list_area(-18.5, 177, -16, -178);                 -- Fidži: bez kļūdas (0 vai vairāk)
-- ATCELŠANA: supabase/rollback/global-2-radar-area-wrap-rollback.sql.
