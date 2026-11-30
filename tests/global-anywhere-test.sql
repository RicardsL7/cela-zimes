-- Scenario test for supabase/global-1-anywhere.sql (global audit K4). Local copy only — never against production.
-- One transaction, rolled back. Test places: Rīga, London, New York, Tokyo, Sydney, São Paulo, Tromsø, Fiji (antimeridian).
-- Prints PASS / FAIL.
\set QUIET 1
reset role;
create or replace function pg_temp.ok(n text, c boolean) returns void language plpgsql as $$ begin raise notice '%: %', case when c then 'PASS' else 'FAIL' end, n; end $$;
create or replace function pg_temp.as_user(u uuid, q text) returns text language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(u::text, ''), true);
  if u is null then set local role anon; else set local role authenticated; end if;
  execute q;
  reset role;
  return null;
exception when others then
  reset role;
  return sqlerrm;
end $$;
create temp table res (j jsonb);
grant insert, select, delete on res to authenticated, anon;
create or replace function pg_temp.call(u uuid, q text) returns jsonb language plpgsql as $$
declare r jsonb; e text;
begin
  delete from res;
  e := pg_temp.as_user(u, 'insert into res (j) select to_jsonb(x) from (select ' || q || ') x');
  if e is not null then return jsonb_build_object('error', e); end if;
  select j into r from res; return r;
end $$;
create or replace function pg_temp.rep(u uuid, lat float8, lng float8, t text default 'police') returns jsonb language sql as $$
  select pg_temp.call(u, format('report_create(%L, %s, %s) as r', t, lat, lng)) $$;
create or replace function pg_temp.err(j jsonb) returns text language sql as $$ select j->>'error' $$;
create or replace function pg_temp.item(id text, lat text, lng text) returns jsonb language sql as $$
  select jsonb_build_object('id', id, 'v', 'regulatory--speed-camera--g1', 'lat', lat, 'lng', lng) $$;

begin;
insert into auth.users (id, is_anonymous) values
  ('6a040000-0000-0000-0000-0000000000a1', true), ('6a040000-0000-0000-0000-0000000000a2', true),
  ('6a040000-0000-0000-0000-0000000000a3', true), ('6a040000-0000-0000-0000-0000000000a4', true),
  ('6a040000-0000-0000-0000-0000000000a5', true);
delete from reports; delete from radar_signs where mly_id like '6040%';

-- ---------- Helpers ----------
select pg_temp.ok('K4: valid points on all continents, invalid ones refused',
  cz_valid_point(56.95, 24.1) and cz_valid_point(51.5, -0.12) and cz_valid_point(40.71, -74.0) and cz_valid_point(-33.87, 151.2)
  and cz_valid_point(-23.55, -46.63) and cz_valid_point(-17.8, 180) and cz_valid_point(-17.8, -180)
  and not cz_valid_point(0, 0) and not cz_valid_point(91, 10) and not cz_valid_point(10, 181) and not cz_valid_point(null, 10)
  and not cz_valid_point('NaN'::float8, 10) and not cz_valid_point(10, 'Infinity'::float8));
select pg_temp.ok('K4: cz_lng_delta goes the short way over the antimeridian',
  abs(cz_lng_delta(179.99, -179.99) - 0.02) < 1e-9 and abs(cz_lng_delta(-179.99, 179.99) + 0.02) < 1e-9 and cz_lng_delta(24.1, 24.2) between 0.0999 and 0.1001);
select pg_temp.ok('K4: report_dist_m — unchanged in Latvia (same as the old formula)',
  abs(report_dist_m(56.95, 24.10, 56.96, 24.13) - 111320 * sqrt(power(0.01, 2) + power(0.03 * cos(radians(56.955)), 2))) < 1e-6);
select pg_temp.ok('K4: report_dist_m — Fiji over the antimeridian is ~2 km, not ~38 000 km',
  report_dist_m(-17.8, 179.99, -17.8, -179.99) between 2000 and 2300);

-- ---------- Table checks ----------
select pg_temp.ok('K4: Latvia-box table checks are gone, point checks are in place',
  not exists (select 1 from pg_constraint where conrelid in ('public.reports'::regclass, 'public.radar_signs'::regclass)
              and contype = 'c' and pg_get_constraintdef(oid) like '%55.6%')
  and exists (select 1 from pg_constraint where conname = 'reports_point_check')
  and exists (select 1 from pg_constraint where conname = 'radar_signs_point_check'));
select pg_temp.ok('K4: RLS still on for every touched table',
  (select bool_and(relrowsecurity) from pg_class where oid in ('public.reports'::regclass, 'public.report_votes'::regclass,
     'public.radar_signs'::regclass, 'public.radar_votes'::regclass, 'public.user_presence'::regclass, 'public.presence_viewers'::regclass)));
select pg_temp.ok('K4: app roles still cannot write the tables directly',
  not has_table_privilege('authenticated', 'public.reports', 'INSERT') and not has_table_privilege('anon', 'public.radar_signs', 'INSERT')
  and not has_table_privilege('authenticated', 'public.radar_signs', 'UPDATE'));

-- ---------- Reports anywhere ----------
select pg_temp.ok('K4: report in Rīga — works as before', pg_temp.rep('6a040000-0000-0000-0000-0000000000a1', 56.95, 24.10) -> 'r' ? 'id');
select pg_temp.ok('K4: reports in London, New York, Tokyo, Sydney, São Paulo, Tromsø, Fiji',
  (select bool_and(pg_temp.rep('6a040000-0000-0000-0000-0000000000a1', p.lat, p.lng) -> 'r' ? 'id')
   from (values (51.5072, -0.1276), (40.7128, -74.006), (35.6762, 139.6503), (-33.8688, 151.2093),
                (-23.5505, -46.6333), (69.6492, 18.9553), (-17.80, 179.9995)) p(lat, lng)));
select pg_temp.ok('K4: null island / NaN / out of range → bad_location',
  pg_temp.err(pg_temp.rep('6a040000-0000-0000-0000-0000000000a2', 0, 0)) like '%bad_location%'
  and pg_temp.err(pg_temp.rep('6a040000-0000-0000-0000-0000000000a2', 95, 10)) like '%bad_location%'
  and pg_temp.err(pg_temp.call('6a040000-0000-0000-0000-0000000000a2', 'report_create(''police'', ''NaN''::float8, 10) as r')) like '%bad_location%');
select pg_temp.ok('K4: duplicate merge in Tromsø (140 m east at 69.6° — wider longitude window)',
  (pg_temp.rep('6a040000-0000-0000-0000-0000000000a2', 69.6492, 18.9553 + 140 / (111320 * cos(radians(69.6492)))) -> 'r' ->> 'merged')::boolean);
select pg_temp.ok('K4: duplicate merge over the antimeridian in Fiji',
  (pg_temp.rep('6a040000-0000-0000-0000-0000000000a2', -17.80, -179.9995) -> 'r' ->> 'merged')::boolean);
select pg_temp.ok('K4: 500 m away in Tromsø is a new report, not a merge',
  not (pg_temp.rep('6a040000-0000-0000-0000-0000000000a2', 69.6492, 18.9553 + 500 / (111320 * cos(radians(69.6492)))) -> 'r' ->> 'merged')::boolean);
select pg_temp.ok('K4: report_list reads a non-Latvian area (New York)',
  (select count(*) from report_list(40.6, -74.1, 40.8, -73.9)) = 1);

-- Limits: hourly (as before), daily (new), whole-server (new)
insert into reports (user_id, type, lat, lng, expires_at, created_at)
select '6a040000-0000-0000-0000-0000000000a3', 'police', 10 + g * 0.01, 10, now() + interval '1 hour', now() - interval '2 hours' - make_interval(mins => g)
from generate_series(1, 40) g;
select pg_temp.ok('K4: ≤ 40 reports a day per account → rate_limit_day',
  pg_temp.err(pg_temp.rep('6a040000-0000-0000-0000-0000000000a3', 20, 20)) like '%rate_limit_day%');
insert into reports (user_id, type, lat, lng, expires_at, created_at)
select '6a040000-0000-0000-0000-0000000000a4', 'police', 30, 30 + g * 0.01, now() + interval '1 hour', now() - interval '30 minutes'
from generate_series(1, 10) g;
select pg_temp.ok('K4: ≤ 10 an hour per account → rate_limit (unchanged)',
  pg_temp.err(pg_temp.rep('6a040000-0000-0000-0000-0000000000a4', 31, 31)) like '%rate_limit%'
  and pg_temp.err(pg_temp.rep('6a040000-0000-0000-0000-0000000000a4', 31, 31)) not like '%rate_limit_day%');
insert into reports (user_id, type, lat, lng, expires_at, created_at)
select null, 'police', -40, -60 + g * 0.001, now() + interval '1 hour', now() from generate_series(1, 601) g;
select pg_temp.ok('K4: server flood (> 600 new a minute worldwide) → busy',
  pg_temp.err(pg_temp.rep('6a040000-0000-0000-0000-0000000000a5', 45, 45)) like '%busy%');
delete from reports where lat = -40;
select pg_temp.ok('K4: after the flood a normal report goes through again',
  pg_temp.rep('6a040000-0000-0000-0000-0000000000a5', 45, 45) -> 'r' ? 'id');

-- ---------- Radars anywhere ----------
select pg_temp.ok('K4: radar report with negative coordinates (New York, São Paulo) and Fiji accepted',
  (pg_temp.call('6a040000-0000-0000-0000-0000000000a1', format('radar_report(%L::jsonb) as n',
     jsonb_build_array(pg_temp.item('60400001', '40.7128', '-74.006'), pg_temp.item('60400002', '-23.5505', '-46.6333'),
                       pg_temp.item('60400003', '-17.8', '179.995'), pg_temp.item('60400004', '56.95', '24.1'))))->>'n')::int = 4);
select pg_temp.ok('K4: malformed / null-island radar coordinates are ignored',
  (pg_temp.call('6a040000-0000-0000-0000-0000000000a1', format('radar_report(%L::jsonb) as n',
     jsonb_build_array(pg_temp.item('60400005', '0', '0'), pg_temp.item('60400006', '1e3', '5'), pg_temp.item('60400007', '--5', '5'),
                       pg_temp.item('60400008', '95', '5'))))->>'n')::int = 0
  and not exists (select 1 from radar_signs where mly_id in ('60400005', '60400006', '60400007', '60400008')));
select pg_temp.ok('K4: radar_list_area — New York area, also without an account',
  (select count(*) from radar_list_area(40.5, -74.5, 41, -73.5) where mly_id = '60400001') = 1
  and pg_temp.as_user(null, 'select * from radar_list_area(40.5, -74.5, 41, -73.5)') is null);
select pg_temp.ok('K4: radar_list_area refuses areas larger than 3° × 8° (server load)',
  (select count(*) from radar_list_area(-90, -180, 90, 180)) = 0);
select pg_temp.ok('K4: old radar_list() (old app versions) — Latvia only, as before',
  exists (select 1 from radar_list() where mly_id = '60400004') and not exists (select 1 from radar_list() where mly_id = '60400001'));
select pg_temp.ok('K4: radar_report still needs an account', not has_function_privilege('anon', 'public.radar_report(jsonb)', 'execute'));

-- ---------- Presence anywhere ----------
insert into user_consents (user_id, kind, version, accepted) values
  ('6a040000-0000-0000-0000-0000000000a1', 'show_on_map', '2026-11-08', true),
  ('6a040000-0000-0000-0000-0000000000a2', 'show_on_map', '2026-11-08', true);
select pg_temp.ok('K4: presence stored in New York (was: outside Latvia → not stored)',
  (pg_temp.call('6a040000-0000-0000-0000-0000000000a1', 'presence_update(40.7128, -74.006, 90, 60) as r') -> 'r' ->> 'stored')::boolean);
select pg_temp.ok('K4: presence stored in Rīga', (pg_temp.call('6a040000-0000-0000-0000-0000000000a2', 'presence_update(56.951234, 24.105678, 90, 60) as r') -> 'r' ->> 'stored')::boolean);
select pg_temp.ok('K4: Rīga grid unchanged (1/400° longitude)',
  (select lng = round(24.105678 * 400) / 400.0 from user_presence where user_id = '6a040000-0000-0000-0000-0000000000a2'));
update user_presence set updated_at = now() - interval '30 seconds' where user_id = '6a040000-0000-0000-0000-0000000000a2';
select pg_temp.call('6a040000-0000-0000-0000-0000000000a2', 'presence_update(69.6492, 18.9553, 90, 60) as r');
select pg_temp.ok('K4: Tromsø — longitude grid coarser so the point stays ≥ ~150 m (privacy)',
  (select abs(lng * g - round(lng * g)) < 1e-6 and 111320 * cos(radians(69.6492)) / g >= 145
   from user_presence, (select 400 * cos(radians(69.6492)) / cos(radians(58.1)) as g) k
   where user_id = '6a040000-0000-0000-0000-0000000000a2'));
-- Fiji: driver S just east of the antimeridian, viewer V just west of it
update user_presence set lat = -17.80, lng = -179.995, started_at = now() - interval '5 minutes', updated_at = now()
  where user_id = '6a040000-0000-0000-0000-0000000000a2';
insert into presence_viewers (user_id, lat, lng, first_lat, first_lng, first_at, last_at)
  values ('6a040000-0000-0000-0000-0000000000a3', -17.80, 179.99, -17.83, 179.99, now() - interval '5 minutes', now() - interval '30 seconds');
select pg_temp.ok('K4: presence_nearby sees a driver over the antimeridian (Fiji)',
  (select (j->'r'->>'ok')::boolean and jsonb_array_length(j->'r'->'points') = 1
   from (select pg_temp.call('6a040000-0000-0000-0000-0000000000a3', 'presence_nearby(-17.80, 179.99, 50) as r') j) x));
select pg_temp.ok('K4: presence_nearby refuses an invalid point',
  (pg_temp.call('6a040000-0000-0000-0000-0000000000a3', 'presence_nearby(0, 0, 50) as r') -> 'r' ->> 'reason') = 'not_moving');

rollback;
