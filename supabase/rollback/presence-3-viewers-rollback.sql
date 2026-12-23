-- Ceļa Zīmes — ATCELŠANA: presence-3-viewers.sql (Nr. 60, presence_viewers ≤ 10 min).
-- Palaid TIKAI, ja pēc Nr. 60 kaut kas nestrādā.
--
-- KĀ PALAIST: Supabase → SQL Editor → New query → ielīmē visu šo failu → Run. Otrreiz palaists — atsakās (nav ko atcelt).
-- Ko dara: atjauno cz_cleanup() (Nr. 59) un presence_nearby (global-1-anywhere.sql) vārdu pa vārdam. Datus nedzēš.

do $$ begin
  if not exists (select 1 from public.cz_migrations where seq = 60) then
    raise exception 'Nr. 60 (presence-3-viewers.sql) nav palaists — nav ko atcelt.';
  end if;
  if exists (select 1 from public.cz_migrations where seq >= 61) then
    raise exception 'Pēc Nr. 60 palaisti jaunāki faili — vispirms atcel tos (sk. MIGRATIONS.md).';
  end if;
end $$;

-- ---------- reports-6-passes-cleanup.sql ----------
create or replace function public.cz_cleanup() returns jsonb
  language plpgsql security definer set search_path = public as
$$
declare
  run_id bigint; d jsonb := '{}'::jsonb; errs text[] := '{}'; k int;
begin
  insert into cz_cleanup_runs default values returning id into run_id;

  begin delete from reports where expires_at < now() - interval '2 days';
        get diagnostics k = row_count; d := d || jsonb_build_object('reports', k);
  exception when others then errs := errs || ('reports: ' || sqlerrm); end;

  -- Nr. 59 (audits 21.12 Nr. 8): garāmbraukšanas atzīmes — ne ilgāk par 2 stundām (politika 7. un 10. punkts)
  begin delete from report_passes where passed_at < now() - interval '2 hours';
        get diagnostics k = row_count; d := d || jsonb_build_object('report_passes', k);
  exception when others then errs := errs || ('report_passes: ' || sqlerrm); end;

  begin delete from traffic_samples where at < now() - interval '28 days';
        get diagnostics k = row_count; d := d || jsonb_build_object('traffic_samples', k);
  exception when others then errs := errs || ('traffic_samples: ' || sqlerrm); end;

  begin delete from traffic_quota where window_start < now() - interval '1 day';
        get diagnostics k = row_count; d := d || jsonb_build_object('traffic_quota', k);
  exception when others then errs := errs || ('traffic_quota: ' || sqlerrm); end;

  begin delete from user_presence where updated_at < now() - interval '5 minutes';
        get diagnostics k = row_count; d := d || jsonb_build_object('user_presence', k);
  exception when others then errs := errs || ('user_presence: ' || sqlerrm); end;

  begin delete from presence_viewers where last_at < now() - interval '10 minutes';            -- A16
        get diagnostics k = row_count; d := d || jsonb_build_object('presence_viewers', k);
  exception when others then errs := errs || ('presence_viewers: ' || sqlerrm); end;

  begin delete from account_transfers where expires_at < now();
        get diagnostics k = row_count; d := d || jsonb_build_object('account_transfers', k);
  exception when others then errs := errs || ('account_transfers: ' || sqlerrm); end;

  begin delete from stripe_events where created_at < now() - interval '90 days';
        get diagnostics k = row_count; d := d || jsonb_build_object('stripe_events', k);
  exception when others then errs := errs || ('stripe_events: ' || sqlerrm); end;

  begin k := ride_expire(); d := d || jsonb_build_object('rides_expired', k);
  exception when others then errs := errs || ('ride_expire: ' || sqlerrm); end;

  -- Plānotāja paša vēsture (pg_cron to netīra): 7 dienas
  begin
    if to_regclass('cron.job_run_details') is not null then
      execute 'delete from cron.job_run_details where end_time < now() - interval ''7 days''';
      get diagnostics k = row_count; d := d || jsonb_build_object('cron_history', k);
    end if;
  exception when others then errs := errs || ('cron_history: ' || sqlerrm); end;

  delete from cz_cleanup_runs where started_at < now() - interval '7 days';

  update cz_cleanup_runs
     set finished_at = clock_timestamp(), ok = cardinality(errs) = 0, deleted = d,
         errors = nullif(array_to_string(errs, E'\n'), '')
   where id = run_id;
  return jsonb_build_object('ok', cardinality(errs) = 0, 'deleted', d, 'errors', to_jsonb(errs));
end
$$;
revoke all on function public.cz_cleanup() from public, anon, authenticated;

-- ---------- global-1-anywhere.sql ----------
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

delete from public.cz_migrations where seq = 60;
