-- Ceļa Zīmes — ziņojumi, radari un citu braucēju punkti visā pasaulē (globālais audits K4, 29.11.2026).
--
-- KĀ PALAIST: VISPIRMS rezerves kopija (supabase/MIGRATIONS.md → „Visā pasaulē — Nr. 43”). Tad Supabase → SQL Editor →
-- New query → ielīmē visu šo failu → Run. Var palaist atkārtoti (kamēr nav jaunāku). Palaist PĒC skins-4-replace-2.sql
-- (secība — supabase/ORDER.txt, Nr. 43). Atcelšana — supabase/rollback/global-1-anywhere-rollback.sql.
--
-- Problēma: serveris pieņēma ziņojumus, radarus un braucēju punktus TIKAI Latvijas taisnstūrī (55,6–58,1° Z, 20,9–28,3° A):
-- report_create → 'outside_latvia', radar_report klusi izmeta (un negatīvas koordinātas — rietumu / dienvidu puslodi — vispār
-- nesaprata), presence_* nerādīja. Tabulās reports un radar_signs — tādas pašas pārbaudes. radar_list() atdeva visu sarakstu
-- (līdz 20 000) — visai pasaulei tas nav iespējams.
--
-- Labojums (Latvijā viss strādā tāpat kā līdz šim):
--   1) cz_valid_point(lat, lng) — derīgs punkts uz Zemes: skaitļi, −90…90 / −180…180, nav „0, 0” (GPS kļūda).
--      cz_lng_delta(a, b) — garuma starpība −180…180 (pāri antimeridiānam: Fidži, Čukotka).
--      report_dist_m — tā pati formula, bet pāri antimeridiānam pareizi (Latvijā rezultāts nemainās).
--   2) reports, radar_signs: Latvijas pārbaudes nomainītas ar cz_valid_point.
--   3) report_create: derīgs punkts jebkur ('bad_location'); dublikātu meklēšana pareiza arī augstos platuma grādos un pāri
--      antimeridiānam. PASTIPRINĀTS: ≤ 10 stundā (kā līdz šim) + ≤ 40 diennaktī no konta ('rate_limit_day') + servera
--      aizsardzība — ja visā pasaulē pēdējā minūtē > 600 jaunu ziņojumu, jaunus uz brīdi neņem ('busy').
--      Viltus ziņojumi — kā līdz šim: mazas uzticības autoram vajag 1–2 apstiprinājumus (min_yes), citi var atzīmēt „vairs nav”.
--   4) radar_report: negatīvas koordinātas, derīgs punkts jebkur. Kopējie griesti 50 000 → 300 000 (visai pasaulei), uz kontu
--      kā līdz šim (≤ 120 stundā, ≤ 100 jauni diennaktī), + ≤ 3000 jaunu radaru stundā visā pasaulē.
--   5) radar_list_area(min_lat, min_lng, max_lat, max_lng) — radari apgabalā (≤ 3° × 8°, ≤ 5000), lasīt var bez konta.
--      radar_list() (vecās lietotnes versijas) — tikai agrākajā Latvijas taisnstūrī, lai vecās versijas neielādētu visu pasauli.
--   6) presence_update / presence_nearby: derīgs punkts jebkur. Privātums nemainās: punkta režģis ~150 m arī uz ziemeļiem no
--      Latvijas (garuma solis aug ar platumu); meklēšanas laukums 15 km arī augstos platumos un pāri antimeridiānam.
--   7) RLS paliek ieslēgts visām skartajām tabulām (reports, report_votes, radar_signs, radar_votes, user_presence,
--      presence_viewers) — fails to pārbauda PIRMS izmaiņām un apstājas, ja nav.

do $$ begin
  if to_regprocedure('public.cz_migration_begin(integer, text)') is null
     or not exists (select 1 from public.skins where id = 'owl-mehaniska-puce') then
    raise exception 'Vispirms palaid visus iepriekšējos failus līdz skins-4-replace-2.sql (secība — supabase/ORDER.txt).';
  end if;
end $$;
select public.cz_migration_begin(43, 'global-1-anywhere.sql');

-- ---------- 0) RLS — jābūt ieslēgtam visām skartajām tabulām (pārbauda pirms jebkādām izmaiņām) ----------
do $$
declare t text;
begin
  foreach t in array array['reports', 'report_votes', 'radar_signs', 'radar_votes', 'user_presence', 'presence_viewers'] loop
    if not (select relrowsecurity from pg_class where oid = ('public.' || t)::regclass) then
      raise exception 'Tabulai public.% nav ieslēgts RLS — pārtraukts, nekas nav mainīts.', t;
    end if;
  end loop;
end $$;

-- ---------- 1) Palīgfunkcijas ----------
create or replace function public.cz_valid_point(lat float8, lng float8) returns boolean
  language sql immutable as
$$ select coalesce(lat between -90 and 90 and lng between -180 and 180       -- NaN un ±Infinity nav starp → false
                   and not (abs(lat) < 0.001 and abs(lng) < 0.001), false) $$;
create or replace function public.cz_lng_delta(a float8, b float8) returns float8
  language sql immutable as
$$ select (b - a) - 360 * round((b - a) / 360) $$;
create or replace function public.report_dist_m(lat1 float8, lng1 float8, lat2 float8, lng2 float8) returns float8
  language sql immutable as
$$ select 111320 * sqrt(power(lat2 - lat1, 2) + power(public.cz_lng_delta(lng1, lng2) * cos(radians((lat1 + lat2) / 2)), 2)) $$;
revoke all on function public.report_dist_m(float8, float8, float8, float8) from public, anon, authenticated;

-- ---------- 2) Tabulu pārbaudes: Latvijas taisnstūris → derīgs punkts ----------
do $$
declare c record;
begin
  for c in select conrelid::regclass as t, conname from pg_constraint
           where conrelid in ('public.reports'::regclass, 'public.radar_signs'::regclass) and contype = 'c'
             and (pg_get_constraintdef(oid) like '%55.6%' or pg_get_constraintdef(oid) like '%20.9%')
  loop
    execute format('alter table %s drop constraint %I', c.t, c.conname);
  end loop;
end $$;
alter table public.reports drop constraint if exists reports_point_check;
alter table public.reports add constraint reports_point_check check (public.cz_valid_point(lat, lng));
alter table public.radar_signs drop constraint if exists radar_signs_point_check;
alter table public.radar_signs add constraint radar_signs_point_check check (public.cz_valid_point(lat, lng));
create index if not exists reports_created on public.reports (created_at);
create index if not exists radar_signs_area on public.radar_signs (lat, lng);

-- ---------- 3) Ziņojumi ----------
create or replace function public.report_create(p_type text, p_lat float8, p_lng float8,
                                                p_heading int default null, p_minutes int default null) returns jsonb
  language plpgsql security definer set search_path = public as
$$
declare me uuid := auth.uid(); ttl int; h smallint; dup reports; n int; new_id uuid; exp timestamptz; prev text;
        tr real; need smallint; dlng float8; nday int;
begin
  if me is null then raise exception 'no_auth'; end if;
  ttl := report_type_ttl(p_type);
  if ttl is null then raise exception 'bad_type'; end if;
  if not cz_valid_point(p_lat, p_lng) then raise exception 'bad_location'; end if;
  h := case when p_heading is null then null else ((p_heading % 360) + 360) % 360 end;
  if p_minutes is not null then ttl := least(ttl, greatest(1, p_minutes)); end if;
  -- 150 m pa garumu: Latvijā 0,003° (kā līdz šim), tālāk uz ziemeļiem / dienvidiem — plašāk
  dlng := least(180, greatest(0.003, 0.0016 / greatest(cos(radians(p_lat)), 0.00001)));

  delete from reports where expires_at < now() - interval '2 days';   -- housekeeping

  -- Duplicate: same type, active, ≤ 150 m, not the opposite direction → merge as a confirmation (no coins)
  select * into dup from reports r
    where r.type = p_type and not r.hidden and r.expires_at > now()
      and r.lat between p_lat - 0.0015 and p_lat + 0.0015 and abs(cz_lng_delta(p_lng, r.lng)) <= dlng
      and report_dist_m(r.lat, r.lng, p_lat, p_lng) <= 150
      and (r.heading is null or h is null or least(abs(r.heading - h), 360 - abs(r.heading - h)) <= 90)
    order by report_dist_m(r.lat, r.lng, p_lat, p_lng)
    limit 1;
  if found then
    if dup.user_id is distinct from me then
      select vote into prev from report_votes where report_id = dup.id and user_id = me;
      perform report_vote_apply(dup.id, me, 'still');
      if prev is distinct from 'still' then
        perform stat_bump('report_confirm');
        perform stat_user_bump(me, 'confirms');
        perform stat_user_bump(dup.user_id, 'confirmed');
      end if;
    end if;
    return jsonb_build_object('id', dup.id, 'merged', true);
  end if;

  select count(*) filter (where created_at > now() - interval '1 hour'), count(*)
    into n, nday from reports where user_id = me and created_at > now() - interval '1 day';
  if n >= 10 then raise exception 'rate_limit'; end if;
  if nday >= 40 then raise exception 'rate_limit_day'; end if;
  if (select count(*) from reports where created_at > now() - interval '1 minute') > 600 then raise exception 'busy'; end if;

  select trust into tr from user_wallet where user_id = me;
  need := case when coalesce(tr, 0.7) < 0.4 then 2 when coalesce(tr, 0.7) < 0.6 then 1 else 0 end;

  exp := now() + make_interval(mins => ttl);
  insert into reports (user_id, type, lat, lng, heading, expires_at, min_yes)
    values (me, p_type, round(p_lat::numeric, 6), round(p_lng::numeric, 6), h, exp, need)
    returning id into new_id;
  perform stat_bump('report:' || p_type);
  perform stat_user_bump(me, 'reports');
  return jsonb_build_object('id', new_id, 'merged', false, 'expires_at', exp, 'pending', need > 0);
end
$$;

-- ---------- 4) Radaru paziņošana ----------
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

-- ---------- 5) Radaru saraksts apgabalā ----------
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

-- Vecās lietotnes versijas (ielādē visu sarakstu vienā reizē) — tikai agrākajā apgabalā, kā līdz šim
create or replace function public.radar_list()
returns table (mly_id text, value text, lat double precision, lng double precision)
language sql stable security definer set search_path = public as
$$
  select mly_id, value, lat, lng from radar_signs
  where (bad < 3 or good > bad * 2) and last_seen > now() - interval '365 days'
    and lat between 55.6 and 58.1 and lng between 20.9 and 28.3
  order by mly_id
  limit 20000
$$;

-- ---------- 6) Citu braucēju punkti ----------
create or replace function public.presence_update(p_lat float8, p_lng float8, p_heading int, p_speed_kmh float8)
  returns jsonb
  language plpgsql security definer set search_path = public as
$$
declare me uuid := auth.uid(); h smallint; cur user_presence; g float8;
begin
  if me is null then raise exception 'no_auth'; end if;
  delete from user_presence where updated_at < now() - interval '10 minutes';   -- housekeeping
  if not presence_allowed(me) or not cz_valid_point(p_lat, p_lng)
     or p_speed_kmh is null or p_speed_kmh < 15 or p_speed_kmh > 220 then
    delete from user_presence where user_id = me;                               -- apstājies / nerāda → dzēš uzreiz
    return jsonb_build_object('stored', false, 'shown', false);
  end if;
  select * into cur from user_presence where user_id = me;
  if found and cur.updated_at > now() - interval '25 seconds' then              -- ne biežāk kā ik 25 s
    return jsonb_build_object('stored', true, 'shown', cur.started_at <= now() - interval '60 seconds');
  end if;
  h := case when p_heading is null then null else ((p_heading % 360) + 360) % 360 end;
  -- garuma režģis: līdz 58,1° — 1/400° (kā līdz šim); tālāk no ekvatora — retāks, lai solis paliek ≥ ~150 m (privātums)
  g := case when abs(p_lat) <= 58.1 then 400 else greatest(1, 400 * cos(radians(p_lat)) / cos(radians(58.1))) end;
  insert into user_presence as up (user_id, lat, lng, heading, skin, started_at, updated_at)
    values (me, round(p_lat::numeric * 700) / 700, round((p_lng * g)::numeric) / g, h,
            (select equipped_skin from user_wallet where user_id = me), now(), now())
    on conflict (user_id) do update set lat = excluded.lat, lng = excluded.lng, heading = excluded.heading,
      skin = excluded.skin,
      started_at = case when up.updated_at < now() - interval '2 minutes' then now() else up.started_at end,
      updated_at = now()
    returning * into cur;
  return jsonb_build_object('stored', true, 'shown', cur.started_at <= now() - interval '60 seconds');
end
$$;
revoke all on function public.presence_update(float8, float8, int, float8) from public, anon;
grant execute on function public.presence_update(float8, float8, int, float8) to authenticated;

create or replace function public.presence_nearby(p_lat float8, p_lng float8, p_speed_kmh float8) returns jsonb
  language plpgsql security definer set search_path = public as
$$
declare me uuid := auth.uid(); v presence_viewers; la float8; lo float8; dt float8; pts jsonb; w float8;
begin
  if me is null then raise exception 'no_auth'; end if;
  delete from presence_viewers where last_at < now() - interval '10 minutes';
  if not cz_valid_point(p_lat, p_lng)
     or p_speed_kmh is null or p_speed_kmh < 15 or p_speed_kmh > 220 then
    delete from presence_viewers where user_id = me;
    return jsonb_build_object('ok', false, 'reason', 'not_moving', 'points', '[]'::jsonb);
  end if;
  la := round(p_lat::numeric * 2000) / 2000; lo := round(p_lng::numeric * 1100) / 1100;
  -- 15 km pa garumu: Latvijā 0,25° (kā līdz šim), tālāk uz ziemeļiem / dienvidiem — plašāk
  w := least(180, greatest(0.25, 0.136 / greatest(cos(radians(la)), 0.00001)));
  select * into v from presence_viewers where user_id = me for update;
  if found and v.last_at > now() - interval '12 seconds' then
    return jsonb_build_object('ok', false, 'reason', 'throttled', 'points', '[]'::jsonb);
  end if;
  if found and v.last_at > now() - interval '2 minutes' then
    dt := greatest(1, extract(epoch from now() - v.last_at));
    if greatest(0, report_dist_m(v.lat, v.lng, la, lo) - 120) / dt * 3.6 > 250 then          -- neiespējams lēciens
      update presence_viewers set lat = la, lng = lo, first_lat = la, first_lng = lo, first_at = now(), last_at = now()
        where user_id = me;
      return jsonb_build_object('ok', false, 'reason', 'warming_up', 'points', '[]'::jsonb);
    end if;
    update presence_viewers set lat = la, lng = lo, last_at = now() where user_id = me returning * into v;
  else
    insert into presence_viewers as pv (user_id, lat, lng, first_lat, first_lng, first_at, last_at)
      values (me, la, lo, la, lo, now(), now())
      on conflict (user_id) do update set lat = la, lng = lo, first_lat = la, first_lng = lo, first_at = now(), last_at = now()
      returning * into v;
  end if;
  if v.first_at > now() - interval '60 seconds' or report_dist_m(v.first_lat, v.first_lng, la, lo) < 200 then
    return jsonb_build_object('ok', false, 'reason', 'warming_up', 'points', '[]'::jsonb);
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('lat', x.lat, 'lng', x.lng, 'heading', x.heading, 'skin', x.skin, 'age_s', x.age_s)
                            order by x.d), '[]'::jsonb) into pts
  from (
    select p.lat, p.lng, p.heading, p.skin, (floor(extract(epoch from now() - p.updated_at) / 10) * 10)::int as age_s,
           report_dist_m(la, lo, p.lat, p.lng) as d
    from user_presence p
    where p.updated_at > now() - interval '2 minutes' and p.started_at <= now() - interval '60 seconds'
      and p.user_id <> me
      and p.lat between la - 0.14 and la + 0.14 and abs(cz_lng_delta(lo, p.lng)) <= w
      and report_dist_m(la, lo, p.lat, p.lng) <= 15000
    order by 6 limit 50
  ) x;
  return jsonb_build_object('ok', true, 'points', pts);
end
$$;
revoke all on function public.presence_nearby(float8, float8, float8) from public, anon;
grant execute on function public.presence_nearby(float8, float8, float8) to authenticated;

select public.cz_migration_done(43, 'global-1-anywhere.sql');

-- PĀRBAUDE PĒC PALAIŠANAS:
--   supabase/status.sql → „VISS KĀRTĪBĀ”
--   select public.cz_valid_point(51.5, -0.12), public.cz_valid_point(0, 0);                                -- true, false
--   select conname from pg_constraint where conrelid = 'public.reports'::regclass and contype = 'c';      -- reports_point_check, …
--   select count(*) from public.radar_list_area(55.6, 20.9, 58.1, 28.3);                                  -- = radar_list() skaits
-- ATCELŠANA: supabase/rollback/global-1-anywhere-rollback.sql (atjauno iepriekšējās funkcijas; datus nedzēš).
