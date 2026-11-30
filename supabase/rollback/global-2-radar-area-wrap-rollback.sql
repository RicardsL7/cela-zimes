-- Ceļa Zīmes — ATCELŠANA: global-2-radar-area-wrap.sql (Nr. 44). Palaid TIKAI, ja pēc Nr. 44 kaut kas nestrādā.
--
-- KĀ PALAIST: Supabase → SQL Editor → New query → ielīmē visu šo failu → Run. Otrreiz palaists — atsakās (nav ko atcelt).
-- Ko dara: atjauno radar_list_area no Nr. 43 vārdu pa vārdam (pāri antimeridiānam — atkal tukšs), izdzēš cz_lng_norm.
-- Datus nedzēš. Ja pēc Nr. 44 palaisti jaunāki faili — vispirms atcel tos (no jaunākā), citādi šis atsakās.
-- Pēc tam: supabase/status.sql no commit pirms Nr. 44 → „VISS KĀRTĪBĀ”.

do $$ begin
  if not exists (select 1 from public.cz_migrations where seq = 44) then
    raise exception 'Nr. 44 (global-2-radar-area-wrap.sql) nav palaists — nav ko atcelt.';
  end if;
  if exists (select 1 from public.cz_migrations where seq >= 45) then
    raise exception 'Pēc Nr. 44 palaisti jaunāki faili — vispirms atcel tos (sk. MIGRATIONS.md).';
  end if;
end $$;

-- ---------- global-1-anywhere.sql (Nr. 43): radar_list_area ----------
create or replace function public.radar_list_area(min_lat float8, min_lng float8, max_lat float8, max_lng float8)
returns table (mly_id text, value text, lat double precision, lng double precision)
language sql stable security definer set search_path = public as
$$
  select s.mly_id, s.value, s.lat, s.lng from radar_signs s
  where (s.bad < 3 or s.good > s.bad * 2) and s.last_seen > now() - interval '365 days'
    and abs(max_lat - min_lat) <= 3 and abs(max_lng - min_lng) <= 8
    and s.lat between least(min_lat, max_lat) and greatest(min_lat, max_lat)
    and s.lng between least(min_lng, max_lng) and greatest(min_lng, max_lng)
  order by s.mly_id
  limit 5000
$$;
revoke all on function public.radar_list_area(float8, float8, float8, float8) from public;
grant execute on function public.radar_list_area(float8, float8, float8, float8) to anon, authenticated;

drop function if exists public.cz_lng_norm(float8);
delete from public.cz_migrations where seq = 44;

-- PĀRBAUDE PĒC PALAIŠANAS:
--   select max(seq) from public.cz_migrations;     -- 43
--   select count(*) from public.radar_list_area(-19, 177, -15, -178);   -- 0 (kā Nr. 43)
