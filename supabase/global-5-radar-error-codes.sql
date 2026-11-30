-- Ceļa Zīmes — radaru funkciju kļūdas kā kodi (globālais audits, īpašnieka pārskats K4, punkts 4; 29.11.2026).
--
-- KĀ PALAIST: Supabase → SQL Editor → New query → ielīmē visu šo failu → Run. Var palaist atkārtoti (kamēr nav jaunāku).
-- Palaist PĒC global-4-radar-counter.sql (secība — supabase/ORDER.txt, Nr. 47). Atcelšana — supabase/rollback/global-5-radar-error-codes-rollback.sql.
--
-- Problēma: radar_report / radar_bad atgrieza latviešu tekstu ('nepieciešama pieteikšanās', 'nederīgi dati') — lietotne to
-- nevar pārtulkot un atšķirt. report_create jau lieto kodus.
-- Labojums: 'no_auth' (nav pieteicies) un 'bad_input' (nederīgs saraksts). Lietotne (reports.js reportErrorText) tos tulko
-- lv / en / ru; radarRpc kodu nolasa no servera atbildes. Pārējā loģika — bez izmaiņām.

do $$ begin
  if to_regprocedure('public.cz_migration_begin(integer, text)') is null
     or to_regclass('public.cz_counters') is null then
    raise exception 'Vispirms palaid visus iepriekšējos failus līdz global-4-radar-counter.sql (secība — supabase/ORDER.txt).';
  end if;
end $$;
select public.cz_migration_begin(47, 'global-5-radar-error-codes.sql');

-- ---------- radar_report ----------
create or replace function public.radar_report(items jsonb)
returns int language plpgsql security definer set search_path = public as
$$
declare
  me uuid := auth.uid();
  n int := 0; k int := 0;
  hour_n int; day_new int; total int; world_hour int;
  it record; was_new boolean; voted boolean;
begin
  if me is null then raise exception 'no_auth'; end if;
  if jsonb_typeof(items) <> 'array' or jsonb_array_length(items) = 0 or jsonb_array_length(items) > 30 then
    raise exception 'bad_input';
  end if;
  perform pg_advisory_xact_lock(hashtext('cz-radar-' || me::text));          -- viena konta pieprasījumi pēc kārtas
  select count(*) filter (where kind = 'g' and at > now() - interval '1 hour'),
         count(*) filter (where created and at > now() - interval '1 day')
    into hour_n, day_new from radar_votes where user_id = me and at > now() - interval '1 day';
  if hour_n + jsonb_array_length(items) > 120 then return 0; end if;          -- par daudz stundā — neņem
  select coalesce((select c.n from cz_counters c where c.name = 'radar_signs'), 0) into total;   -- Nr. 46: skaitītājs, ne count(*)
  select count(*) into world_hour from radar_votes where created and at > now() - interval '1 hour';   -- daļējais indekss radar_votes_created_at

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

-- ---------- radar_bad ----------
create or replace function public.radar_bad(ids text[])
returns int language plpgsql security definer set search_path = public as
$$
declare me uuid := auth.uid(); n int := 0; hour_n int; id text;
begin
  if me is null then raise exception 'no_auth'; end if;
  if array_length(ids, 1) is null or array_length(ids, 1) > 50 then return 0; end if;
  perform pg_advisory_xact_lock(hashtext('cz-radar-' || me::text));
  select count(*) into hour_n from radar_votes where user_id = me and kind = 'b' and at > now() - interval '1 hour';
  for id in select distinct x from unnest(ids) x where x ~ '^[0-9]{6,20}$' loop
    exit when hour_n >= 100;                                                   -- ≤ 100 balsis stundā
    if not exists (select 1 from radar_signs where mly_id = id) then continue; end if;
    insert into radar_votes (mly_id, user_id, kind) values (id, me, 'b') on conflict do nothing;
    if found then
      update radar_signs set bad = least(bad + 1, 1000000) where mly_id = id;
      n := n + 1; hour_n := hour_n + 1;
    end if;
  end loop;
  return n;
end
$$;
revoke all on function public.radar_bad(text[]) from public, anon;
grant execute on function public.radar_bad(text[]) to authenticated;

select public.cz_migration_done(47, 'global-5-radar-error-codes.sql');

-- PĀRBAUDE PĒC PALAIŠANAS:
--   supabase/status.sql (zara global-audit versija) → „VISS KĀRTĪBĀ”
-- ATCELŠANA: supabase/rollback/global-5-radar-error-codes-rollback.sql.
