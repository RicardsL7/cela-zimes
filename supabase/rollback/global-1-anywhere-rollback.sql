-- Ceļa Zīmes — ATCELŠANA: global-1-anywhere.sql (Nr. 43, globālais audits K4). Palaid TIKAI, ja pēc Nr. 43 kaut kas nestrādā.
--
-- KĀ PALAIST: Supabase → SQL Editor → New query → ielīmē visu šo failu → Run. Otrreiz palaists — atsakās (nav ko atcelt).
-- Ko dara: atjauno iepriekšējās funkcijas VĀRDU PA VĀRDAM (report_create, report_dist_m, radar_report, radar_list,
-- presence_update, presence_nearby — teksts ņemts no coins-1.sql, reports.sql, radars-2-votes.sql, radars.sql,
-- presence-2-privacy.sql), izdzēš radar_list_area, cz_lng_delta, jaunos indeksus un Nr. 43 ierakstu no cz_migrations.
-- Jauni ziņojumi / radari / punkti atkal tikai Latvijas taisnstūrī.
--
-- Ko NEdara (apzināti):
--   • Datus nedzēš. Ziņojumi un radari ārpus Latvijas, kas paspēja ienākt, paliek (ziņojumi paši beidzas, radari netiek rādīti
--     vecajā radar_list()). Dzēst — tikai īpašnieka lēmums (MIGRATIONS.md).
--   • Tabulu pārbaudes paliek „derīgs punkts” (cz_valid_point), Latvijas taisnstūra pārbaudes atpakaļ NEliek: ar ārpus
--     Latvijas rindām tabulā katra šo rindu atjaunināšana (balsis, „nav radara”) beigtos ar kļūdu. Ievadi atkal ierobežo funkcijas.
-- Pēc tam: supabase/status.sql no commit PIRMS K4 (git show af2289f:supabase/status.sql) → „VISS KĀRTĪBĀ”.

do $$ begin
  if not exists (select 1 from public.cz_migrations where seq = 43) then
    raise exception 'Nr. 43 (global-1-anywhere.sql) nav palaists — nav ko atcelt.';
  end if;
  if exists (select 1 from public.cz_migrations where seq >= 44) then
    raise exception 'Pēc Nr. 43 palaisti jaunāki faili — šo atcelšanu vairs nedrīkst palaist (sk. MIGRATIONS.md).';
  end if;
end $$;

-- ---------- reports.sql (Nr. 11): report_dist_m ----------
create or replace function public.report_dist_m(lat1 float8, lng1 float8, lat2 float8, lng2 float8) returns float8
  language sql immutable as
$$ select 111320 * sqrt(power(lat2 - lat1, 2) + power((lng2 - lng1) * cos(radians((lat1 + lat2) / 2)), 2)) $$;

-- ---------- coins-1.sql (Nr. 19): report_create ----------
create or replace function public.report_create(p_type text, p_lat float8, p_lng float8,
                                                p_heading int default null, p_minutes int default null) returns jsonb
  language plpgsql security definer set search_path = public as
$$
declare me uuid := auth.uid(); ttl int; h smallint; dup reports; n int; new_id uuid; exp timestamptz; prev text;
        tr real; need smallint;
begin
  if me is null then raise exception 'no_auth'; end if;
  ttl := report_type_ttl(p_type);
  if ttl is null then raise exception 'bad_type'; end if;
  if p_lat is null or p_lng is null or p_lat not between 55.6 and 58.1 or p_lng not between 20.9 and 28.3 then
    raise exception 'outside_latvia';
  end if;
  h := case when p_heading is null then null else ((p_heading % 360) + 360) % 360 end;
  if p_minutes is not null then ttl := least(ttl, greatest(1, p_minutes)); end if;

  delete from reports where expires_at < now() - interval '2 days';   -- housekeeping

  -- Duplicate: same type, active, ≤ 150 m, not the opposite direction → merge as a confirmation (no coins)
  select * into dup from reports r
    where r.type = p_type and not r.hidden and r.expires_at > now()
      and r.lat between p_lat - 0.0015 and p_lat + 0.0015 and r.lng between p_lng - 0.003 and p_lng + 0.003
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

  select count(*) into n from reports where user_id = me and created_at > now() - interval '1 hour';
  if n >= 10 then raise exception 'rate_limit'; end if;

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

-- ---------- radars-2-votes.sql (Nr. 33): radar_report ----------
create or replace function public.radar_report(items jsonb)
returns int language plpgsql security definer set search_path = public as
$$
declare
  me uuid := auth.uid();
  n int := 0; k int := 0;
  hour_n int; day_new int; total int;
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

  for it in
    select distinct on (x->>'id') x->>'id' as id, x->>'v' as v, (x->>'lat')::float8 as lat, (x->>'lng')::float8 as lng
    from jsonb_array_elements(items) x
    where (x->>'id') ~ '^[0-9]{6,20}$'
      and (x->>'v') ~ '^[a-z0-9-]+--[a-z0-9-]+--g[0-9]+$' and (x->>'v') ~ '(camera|photo-enforced|speed-enforcement)'
      and (x->>'lat') ~ '^[0-9.]{1,12}$' and (x->>'lng') ~ '^[0-9.]{1,12}$'
      and (x->>'lat')::float8 between 55.6 and 58.1 and (x->>'lng')::float8 between 20.9 and 28.3
  loop
    voted := exists (select 1 from radar_votes where mly_id = it.id and user_id = me and kind = 'g');
    if exists (select 1 from radar_signs where mly_id = it.id) then
      update radar_signs set last_seen = now(), good = case when voted then good else least(good + 1, 1000000) end
       where mly_id = it.id;
      was_new := false;
    elsif day_new < 100 and total < 50000 then                               -- jauni — ar griestiem uz kontu un kopā
      insert into radar_signs (mly_id, value, lat, lng) values (it.id, it.v, it.lat, it.lng) on conflict (mly_id) do nothing;
      if not found then continue; end if;                                      -- vienlaikus pievienoja cits
      was_new := true; day_new := day_new + 1; total := total + 1; k := k + 1;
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

-- ---------- radars.sql (Nr. 8): radar_list ----------
create or replace function public.radar_list()
returns table (mly_id text, value text, lat double precision, lng double precision)
language sql stable security definer set search_path = public as
$$
  select mly_id, value, lat, lng from radar_signs
  where (bad < 3 or good > bad * 2) and last_seen > now() - interval '365 days'
  order by mly_id
  limit 20000
$$;

-- ---------- presence-2-privacy.sql (Nr. 29): presence_update, presence_nearby ----------
create or replace function public.presence_update(p_lat float8, p_lng float8, p_heading int, p_speed_kmh float8)
  returns jsonb
  language plpgsql security definer set search_path = public as
$$
declare me uuid := auth.uid(); h smallint; cur user_presence;
begin
  if me is null then raise exception 'no_auth'; end if;
  delete from user_presence where updated_at < now() - interval '10 minutes';   -- housekeeping
  if not presence_allowed(me) or p_lat is null or p_lng is null
     or p_lat not between 55.6 and 58.1 or p_lng not between 20.9 and 28.3
     or p_speed_kmh is null or p_speed_kmh < 15 or p_speed_kmh > 220 then
    delete from user_presence where user_id = me;                               -- apstājies / nerāda → dzēš uzreiz
    return jsonb_build_object('stored', false, 'shown', false);
  end if;
  select * into cur from user_presence where user_id = me;
  if found and cur.updated_at > now() - interval '25 seconds' then              -- ne biežāk kā ik 25 s
    return jsonb_build_object('stored', true, 'shown', cur.started_at <= now() - interval '60 seconds');
  end if;
  h := case when p_heading is null then null else ((p_heading % 360) + 360) % 360 end;
  insert into user_presence as up (user_id, lat, lng, heading, skin, started_at, updated_at)
    values (me, round(p_lat::numeric * 700) / 700, round(p_lng::numeric * 400) / 400, h,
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
declare me uuid := auth.uid(); v presence_viewers; la float8; lo float8; dt float8; pts jsonb;
begin
  if me is null then raise exception 'no_auth'; end if;
  delete from presence_viewers where last_at < now() - interval '10 minutes';
  if p_lat is null or p_lng is null or p_lat not between 55.6 and 58.1 or p_lng not between 20.9 and 28.3
     or p_speed_kmh is null or p_speed_kmh < 15 or p_speed_kmh > 220 then
    delete from presence_viewers where user_id = me;
    return jsonb_build_object('ok', false, 'reason', 'not_moving', 'points', '[]'::jsonb);
  end if;
  la := round(p_lat::numeric * 2000) / 2000; lo := round(p_lng::numeric * 1100) / 1100;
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
      and p.lat between la - 0.14 and la + 0.14 and p.lng between lo - 0.25 and lo + 0.25
      and report_dist_m(la, lo, p.lat, p.lng) <= 15000
    order by 6 limit 50
  ) x;
  return jsonb_build_object('ok', true, 'points', pts);
end
$$;
revoke all on function public.presence_nearby(float8, float8, float8) from public, anon;
grant execute on function public.presence_nearby(float8, float8, float8) to authenticated;

-- ---------- Nr. 43 jaunais — prom ----------
drop function if exists public.radar_list_area(float8, float8, float8, float8);
drop function if exists public.cz_lng_delta(float8, float8);
drop index if exists public.reports_created;
drop index if exists public.radar_signs_area;
delete from public.cz_migrations where seq = 43;

-- PĀRBAUDE PĒC PALAIŠANAS:
--   select seq, name from public.cz_migrations order by seq desc limit 1;     -- 42 | skins-4-replace-2.sql
--   git show af2289f:supabase/status.sql → SQL Editor → „VISS KĀRTĪBĀ”
