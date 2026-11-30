-- Ceļa Zīmes — ATCELŠANA: global-3-radar-area-nearest.sql (Nr. 45). Palaid TIKAI, ja pēc Nr. 45 kaut kas nestrādā.
--
-- KĀ PALAIST: Supabase → SQL Editor → New query → ielīmē visu šo failu → Run. Otrreiz palaists — atsakās (nav ko atcelt).
-- Ko dara: atjauno radar_list_area no Nr. 44 vārdu pa vārdam (kārtots pēc mly_id).
-- Datus nedzēš. Ja pēc Nr. 45 palaisti jaunāki faili — vispirms atcel tos (no jaunākā), citādi šis atsakās.
-- Pēc tam: supabase/status.sql no commit pirms Nr. 45 → „VISS KĀRTĪBĀ”.

do $$ begin
  if not exists (select 1 from public.cz_migrations where seq = 45) then
    raise exception 'Nr. 45 (global-3-radar-area-nearest.sql) nav palaists — nav ko atcelt.';
  end if;
  if exists (select 1 from public.cz_migrations where seq >= 46) then
    raise exception 'Pēc Nr. 45 palaisti jaunāki faili — vispirms atcel tos (sk. MIGRATIONS.md).';
  end if;
end $$;

-- ---------- global-2-radar-area-wrap.sql (Nr. 44): radar_list_area ----------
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


delete from public.cz_migrations where seq = 45;

-- PĀRBAUDE PĒC PALAIŠANAS:
--   select max(seq) from public.cz_migrations;     -- 44
--   (radar_list_area atkal kārtots pēc mly_id)
