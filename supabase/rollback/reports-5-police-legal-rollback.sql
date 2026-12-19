-- Ceļa Zīmes — ATCELŠANA: reports-5-police-legal.sql (Nr. 54, V3 policijas ziņojumi tikai atļautās valstīs).
-- Palaid TIKAI, ja pēc Nr. 54 kaut kas nestrādā.
--
-- KĀ PALAIST: Supabase → SQL Editor → New query → ielīmē visu šo failu → Run. Otrreiz palaists — atsakās (nav ko atcelt).
-- Ko dara: atjauno report_create (global-1-anywhere.sql, Nr. 43) vārdu pa vārdam, izdzēš cz_police_ok un cz_police_rings.
-- Pēc tam: supabase/status.sql no commit pirms Nr. 54 → „VISS KĀRTĪBĀ”.

do $$ begin
  if not exists (select 1 from public.cz_migrations where seq = 54) then
    raise exception 'Nr. 54 (reports-5-police-legal.sql) nav palaists — nav ko atcelt.';
  end if;
  if exists (select 1 from public.cz_migrations where seq >= 55) then
    raise exception 'Pēc Nr. 54 palaisti jaunāki faili — vispirms atcel tos (sk. MIGRATIONS.md).';
  end if;
end $$;

-- ---------- global-1-anywhere.sql (Nr. 43): report_create ----------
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

drop function if exists public.cz_police_ok(float8, float8);
drop table if exists public.cz_police_rings;
delete from public.cz_migrations where seq = 54;

-- PĀRBAUDE PĒC PALAIŠANAS:
--   select max(seq) from public.cz_migrations;       -- 53
--   select to_regclass('public.cz_police_rings');    -- null
