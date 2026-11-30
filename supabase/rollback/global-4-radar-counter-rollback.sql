-- Ceļa Zīmes — ATCELŠANA: global-4-radar-counter.sql (Nr. 46). Palaid TIKAI, ja pēc Nr. 46 kaut kas nestrādā.
--
-- KĀ PALAIST: Supabase → SQL Editor → New query → ielīmē visu šo failu → Run. Otrreiz palaists — atsakās (nav ko atcelt).
-- Ko dara: atjauno radar_report no Nr. 43 vārdu pa vārdam (count(*)), izdzēš skaitītāju cz_counters, tā trigerus un daļējo indeksu.
-- Datus nedzēš. Ja pēc Nr. 46 palaisti jaunāki faili — vispirms atcel tos (no jaunākā), citādi šis atsakās.
-- Pēc tam: supabase/status.sql no commit pirms Nr. 46 → „VISS KĀRTĪBĀ”.

do $$ begin
  if not exists (select 1 from public.cz_migrations where seq = 46) then
    raise exception 'Nr. 46 (global-4-radar-counter.sql) nav palaists — nav ko atcelt.';
  end if;
  if exists (select 1 from public.cz_migrations where seq >= 47) then
    raise exception 'Pēc Nr. 46 palaisti jaunāki faili — vispirms atcel tos (sk. MIGRATIONS.md).';
  end if;
end $$;

-- ---------- global-1-anywhere.sql (Nr. 43): radar_report ----------
create or replace function public.radar_report(items jsonb)
returns int language plpgsql security definer set search_path = public as
$$
declare
  me uuid := auth.uid();
  n int := 0; k int := 0;
  hour_n int; day_new int; total int; world_hour int;
  it record; was_new boolean; voted boolean;
begin
  if me is null then raise exception 'nepieciešama pieteikšanās'; end if;
  if jsonb_typeof(items) <> 'array' or jsonb_array_length(items) = 0 or jsonb_array_length(items) > 30 then
    raise exception 'nederīgi dati';
  end if;
  perform pg_advisory_xact_lock(hashtext('cz-radar-' || me::text));          -- viena konta pieprasījumi pēc kārtas
  select count(*) filter (where kind = 'g' and at > now() - interval '1 hour'),
         count(*) filter (where created and at > now() - interval '1 day')
    into hour_n, day_new from radar_votes where user_id = me and at > now() - interval '1 day';
  if hour_n + jsonb_array_length(items) > 120 then return 0; end if;          -- par daudz stundā — neņem
  select count(*) into total from radar_signs;
  select count(*) into world_hour from radar_votes where created and at > now() - interval '1 hour';

  for it in
    select distinct on (x->>'id') x->>'id' as id, x->>'v' as v, (x->>'lat')::float8 as lat, (x->>'lng')::float8 as lng
    from jsonb_array_elements(items) x
    where (x->>'id') ~ '^[0-9]{6,20}$'
      and (x->>'v') ~ '^[a-z0-9-]+--[a-z0-9-]+--g[0-9]+$' and (x->>'v') ~ '(camera|photo-enforced|speed-enforcement)'
      and (x->>'lat') ~ '^-?[0-9]{1,3}(\.[0-9]{1,12})?$' and (x->>'lng') ~ '^-?[0-9]{1,3}(\.[0-9]{1,12})?$'
      and cz_valid_point((x->>'lat')::float8, (x->>'lng')::float8)
  loop
    voted := exists (select 1 from radar_votes where mly_id = it.id and user_id = me and kind = 'g');
    if exists (select 1 from radar_signs where mly_id = it.id) then
      update radar_signs set last_seen = now(), good = case when voted then good else least(good + 1, 1000000) end
       where mly_id = it.id;
      was_new := false;
    elsif day_new < 100 and total < 300000 and world_hour < 3000 then          -- jauni — ar griestiem uz kontu un kopā
      insert into radar_signs (mly_id, value, lat, lng) values (it.id, it.v, it.lat, it.lng) on conflict (mly_id) do nothing;
      if not found then continue; end if;                                      -- vienlaikus pievienoja cits
      was_new := true; day_new := day_new + 1; total := total + 1; world_hour := world_hour + 1; k := k + 1;
    else
      continue;
    end if;
    insert into radar_votes (mly_id, user_id, kind, created) values (it.id, me, 'g', was_new)
      on conflict (mly_id, user_id, kind) do update set at = now();
    n := n + 1;
  end loop;

  if k > 0 then                                                               -- F16: jauni radari
    perform stat_bump('radar_new', k);
    perform stat_user_bump(me, 'radars', k);
  end if;
  return n;
end
$$;
revoke all on function public.radar_report(jsonb) from public, anon;
grant execute on function public.radar_report(jsonb) to authenticated;

drop trigger if exists cz_radar_signs_ins on public.radar_signs;
drop trigger if exists cz_radar_signs_del on public.radar_signs;
drop trigger if exists cz_radar_signs_trunc on public.radar_signs;
drop function if exists public.cz_radar_signs_ins();
drop function if exists public.cz_radar_signs_del();
drop function if exists public.cz_radar_signs_trunc();
drop table if exists public.cz_counters;
drop index if exists public.radar_votes_created_at;
delete from public.cz_migrations where seq = 46;

-- PĀRBAUDE PĒC PALAIŠANAS:
--   select max(seq) from public.cz_migrations;     -- 45
--   select to_regclass('public.cz_counters');      -- null
