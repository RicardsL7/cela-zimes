-- Ceļa Zīmes — radaru kopskaits bez count(*) katrā ziņojumā (globālais audits, īpašnieka pārskats K4, punkts 3; 29.11.2026).
--
-- KĀ PALAIST: Supabase → SQL Editor → New query → ielīmē visu šo failu → Run. Var palaist atkārtoti (kamēr nav jaunāku).
-- Palaist PĒC global-3-radar-area-nearest.sql (secība — supabase/ORDER.txt, Nr. 46). Atcelšana — supabase/rollback/global-4-radar-counter-rollback.sql.
--
-- Problēma: radar_report katrā izsaukumā skaitīja visu tabulu (select count(*) from radar_signs) — pie 300 000 rindām tas ir
-- pilns tabulas caurskats ik reizi, kad kāds braucējs paziņo radarus.
-- Labojums:
--   • cz_counters (name, n) — precīzs skaitītājs; radar_signs trigeri (pēc INSERT / DELETE — vienreiz uz komandu, ar
--     pārejas tabulām; TRUNCATE → 0) to uztur. Sākuma vērtību saskaita vienreiz, tabulu uz to brīdi bloķējot rakstīšanai.
--     Tabula lietotnei nav pieejama (RLS bez politikām, tiesības atņemtas) — tikai funkcijām.
--   • radar_report lasa skaitītāju (viena rinda pēc atslēgas). Pārējais — kā Nr. 43.
--   • Daļējais indekss radar_votes (at) where created — „jauni radari pēdējā stundā visā pasaulē” bez lieka darba.

do $$ begin
  if to_regprocedure('public.cz_migration_begin(integer, text)') is null
     or not exists (select 1 from public.cz_migrations where seq = 45) then
    raise exception 'Vispirms palaid visus iepriekšējos failus līdz global-3-radar-area-nearest.sql (secība — supabase/ORDER.txt).';
  end if;
end $$;
select public.cz_migration_begin(46, 'global-4-radar-counter.sql');

create table if not exists public.cz_counters (
  name text primary key,
  n    bigint not null default 0 check (n >= 0)
);
alter table public.cz_counters enable row level security;    -- bez politikām: lietotne tieši neredz un neraksta
revoke all on public.cz_counters from public, anon, authenticated;

create or replace function public.cz_radar_signs_ins() returns trigger
  language plpgsql security definer set search_path = public as
$$ begin
  update cz_counters set n = n + (select count(*) from nt) where name = 'radar_signs';
  return null;
end $$;
create or replace function public.cz_radar_signs_del() returns trigger
  language plpgsql security definer set search_path = public as
$$ begin
  update cz_counters set n = greatest(0, n - (select count(*) from ot)) where name = 'radar_signs';
  return null;
end $$;
create or replace function public.cz_radar_signs_trunc() returns trigger
  language plpgsql security definer set search_path = public as
$$ begin
  update cz_counters set n = 0 where name = 'radar_signs';
  return null;
end $$;
revoke all on function public.cz_radar_signs_ins() from public, anon, authenticated;
revoke all on function public.cz_radar_signs_del() from public, anon, authenticated;
revoke all on function public.cz_radar_signs_trunc() from public, anon, authenticated;

-- Trigeri un sākuma vērtība vienā solī (tabula uz to brīdi bloķēta rakstīšanai — neviens ieraksts nepazūd no skaita)
do $$ begin
  lock table public.radar_signs in share row exclusive mode;
  drop trigger if exists cz_radar_signs_ins on public.radar_signs;
  drop trigger if exists cz_radar_signs_del on public.radar_signs;
  drop trigger if exists cz_radar_signs_trunc on public.radar_signs;
  create trigger cz_radar_signs_ins after insert on public.radar_signs
    referencing new table as nt for each statement execute function public.cz_radar_signs_ins();
  create trigger cz_radar_signs_del after delete on public.radar_signs
    referencing old table as ot for each statement execute function public.cz_radar_signs_del();
  create trigger cz_radar_signs_trunc after truncate on public.radar_signs
    for each statement execute function public.cz_radar_signs_trunc();
  insert into public.cz_counters (name, n) values ('radar_signs', (select count(*) from public.radar_signs))
    on conflict (name) do update set n = excluded.n;
end $$;

create index if not exists radar_votes_created_at on public.radar_votes (at) where created;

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
  if me is null then raise exception 'nepieciešama pieteikšanās'; end if;
  if jsonb_typeof(items) <> 'array' or jsonb_array_length(items) = 0 or jsonb_array_length(items) > 30 then
    raise exception 'nederīgi dati';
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

select public.cz_migration_done(46, 'global-4-radar-counter.sql');

-- PĀRBAUDE PĒC PALAIŠANAS:
--   supabase/status.sql (zara global-audit versija, gaida Nr. 47) → pēc šī faila vēl rāda tikai Nr. 47 lietas;
--   „VISS KĀRTĪBĀ” — pēc Nr. 47
--   select n = (select count(*) from public.radar_signs) from public.cz_counters where name = 'radar_signs';   -- true
-- ATCELŠANA: supabase/rollback/global-4-radar-counter-rollback.sql.
