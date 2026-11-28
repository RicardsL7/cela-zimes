-- Scenario test for supabase/fares-1-tariff.sql (tariff for licensed carriers, 29.11.2026). Local copy only — never against
-- production. One transaction, rolled back. Prints PASS / FAIL.
\set QUIET 1
reset role;
create or replace function pg_temp.ok(n text, c boolean) returns void language plpgsql as $$ begin raise notice '%: %', case when c then 'PASS' else 'FAIL' end, n; end $$;
-- Runs sql as role r (with user u); returns the error text or null
create or replace function pg_temp.ex(u uuid, sql text, r text default 'authenticated') returns text language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(u::text, ''), true);
  execute 'set local role ' || r;
  begin execute sql; exception when others then reset role; return sqlerrm; end;
  reset role; return null;
end $$;
-- Same, but returns the first column of the first row as jsonb
create temp table out1 (j jsonb); grant all on out1 to authenticated, anon;
create or replace function pg_temp.j(u uuid, sql text, r text default 'authenticated') returns jsonb language plpgsql as $$
declare v jsonb;
begin
  delete from out1;
  perform set_config('request.jwt.claim.sub', coalesce(u::text, ''), true);
  execute 'set local role ' || r;
  begin execute 'insert into out1 select to_jsonb((' || sql || '))'; exception when others then reset role; return jsonb_build_object('error', sqlerrm); end;
  reset role;
  select j into v from out1; return v;
end $$;

begin;
-- P passenger, L licensed carrier, U unlicensed driver, A admin, X stranger
insert into auth.users (id) values ('f0000000-0000-0000-0000-00000000000a'), ('f0000000-0000-0000-0000-00000000001c'),
  ('f0000000-0000-0000-0000-0000000000dd'), ('f0000000-0000-0000-0000-0000000000ad'), ('f0000000-0000-0000-0000-0000000000ff');
insert into profiles (id, name, car) values ('f0000000-0000-0000-0000-00000000000a', 'Pasažieris', ''),
  ('f0000000-0000-0000-0000-00000000001c', 'Licencētais', 'Toyota'), ('f0000000-0000-0000-0000-0000000000dd', 'Kaimiņš', 'Opel'),
  ('f0000000-0000-0000-0000-0000000000ad', 'Admins', ''), ('f0000000-0000-0000-0000-0000000000ff', 'Svešais', '');
insert into app_admins (user_id) values ('f0000000-0000-0000-0000-0000000000ad') on conflict do nothing;

-- ---------- Tariff and estimate ----------
select pg_temp.ok('tariff is public (also without an account): 1 € + 0,50 €/km + 0,15 €/min, min 2,50 €',
  pg_temp.j(null, 'select fare_tariff()', 'anon') = '{"base": 100, "per_km": 50, "per_min": 15, "min": 250}'::jsonb);
select pg_temp.ok('the tariff table itself is not readable by the app',
  pg_temp.ex('f0000000-0000-0000-0000-00000000000a', 'select * from fare_tariffs') ~ 'permission denied');
select pg_temp.ok('estimate without a route: straight line × 1.3, first 10 km 2 min/km then 1 min/km (Rīga → Jelgava)',
  (select km between 48 and 55 and mins between 55 and 66 from ride_trip_estimate(56.9496, 24.1052, 56.6511, 23.7214, null, null)));
select pg_temp.ok('estimate with a route uses the route (12,3 km / 21 min)',
  (select km = 12.3 and mins = 21 from ride_trip_estimate(56.9496, 24.1052, 56.9, 24.2, 12345, 1260)));
select pg_temp.ok('quote: 10 km / 20 min = 1,00 + 5,00 + 3,00 = 9,00 €',
  (ride_tariff_quote(10, 20) ->> 'total')::int = 900 and ride_tariff_quote(10, 20) ->> 'kind' = 'tariff');
select pg_temp.ok('quote: very short ride → minimum 2,50 €', (ride_tariff_quote(0.5, 1) ->> 'total')::int = 250);
select pg_temp.ok('quote: never above the 300 € column limit', (ride_tariff_quote(900, 700) ->> 'total')::int = 30000);
select pg_temp.ok('quote is not callable without an account (internal)',
  pg_temp.ex(null, 'select ride_fare_quote(gen_random_uuid())', 'anon') ~ 'permission denied');

-- ---------- Route sanity on the request ----------
insert into ride_requests (id, user_id, from_lat, from_lng, from_name, to_lat, to_lng, to_name, depart_at, route_m, route_s) values
  ('f1000000-0000-0000-0000-000000000001', 'f0000000-0000-0000-0000-00000000000a', 56.9496, 24.1052, 'Rīga', 56.6511, 23.7214, 'Jelgava', now() + interval '1 hour', 44000, 2700),
  ('f1000000-0000-0000-0000-000000000002', 'f0000000-0000-0000-0000-00000000000a', 56.9496, 24.1052, 'Centrs', 56.9600, 24.1300, 'Teika', now() + interval '1 hour', 300000, 60),
  ('f1000000-0000-0000-0000-000000000003', 'f0000000-0000-0000-0000-00000000000a', 56.9496, 24.1052, 'Centrs', 56.9600, 24.1300, 'Teika', now() + interval '1 hour', 2600, 30);
select pg_temp.ok('a plausible route is kept (44 km / 45 min for Rīga → Jelgava)',
  (select route_m = 44000 and route_s = 2700 from ride_requests where id = 'f1000000-0000-0000-0000-000000000001'));
select pg_temp.ok('an impossible route (300 km for a 2 km trip) is dropped → estimate is used',
  (select route_m is null and route_s is null from ride_requests where id = 'f1000000-0000-0000-0000-000000000002'));
select pg_temp.ok('an impossible time (2,6 km in 30 s) is dropped, distance kept',
  (select route_m = 2600 and route_s is null from ride_requests where id = 'f1000000-0000-0000-0000-000000000003'));
select pg_temp.ok('the passenger cannot change the route later (only status may be changed — B24 / A01)',
  pg_temp.ex('f0000000-0000-0000-0000-00000000000a', $s$update ride_requests set route_m = 1 where id = 'f1000000-0000-0000-0000-000000000001'$s$) ~ 'permission denied');

-- ---------- Licence: submit / review ----------
select pg_temp.ok('licence: anon cannot submit', pg_temp.ex(null, $s$select driver_licence_submit('SIA X', 'A1', 'AB1234')$s$, 'anon') ~ 'permission denied');
select pg_temp.ok('licence: bad plate refused with a clear message',
  pg_temp.ex('f0000000-0000-0000-0000-00000000001c', $s$select driver_licence_submit('SIA Ātrie', 'L-123', '!!')$s$) ~ 'valsts numuru');
select pg_temp.ok('licence: submit → pending, plate normalised (ab-1234 → AB1234)',
  (select j ->> 'status' = 'pending' and j ->> 'plate' = 'AB1234' and j ->> 'permit_no' = 'L-123'
   from (select pg_temp.j('f0000000-0000-0000-0000-00000000001c', $s$select driver_licence_submit('SIA Ātrie', 'l-123', 'ab-1234')$s$) j) x));
select pg_temp.ok('licence: own status readable; other people''s — not (no table rights, function returns only own)',
  pg_temp.j('f0000000-0000-0000-0000-00000000001c', 'select driver_licence_my()') ->> 'carrier' = 'SIA Ātrie'
  and pg_temp.j('f0000000-0000-0000-0000-0000000000ff', 'select driver_licence_my()') is null
  and pg_temp.ex('f0000000-0000-0000-0000-0000000000ff', 'select * from driver_licences') ~ 'permission denied');
select pg_temp.ok('licence: a normal user cannot review (approve themselves)',
  pg_temp.ex('f0000000-0000-0000-0000-00000000001c', $s$select admin_driver_licence_review('f0000000-0000-0000-0000-00000000001c', 'approved')$s$) ~ 'forbidden'
  and pg_temp.ex('f0000000-0000-0000-0000-00000000001c', 'select * from admin_driver_licences()') ~ 'forbidden');
select pg_temp.ok('pending licence = not licensed yet', not ride_driver_licensed('f0000000-0000-0000-0000-00000000001c'));
select pg_temp.ok('admin sees the pending licence with name and car',
  (select j ->> 'status' = 'pending' and j ->> 'name' = 'Licencētais' and j ->> 'car' = 'Toyota'
   from (select pg_temp.j('f0000000-0000-0000-0000-0000000000ad', 'select x from admin_driver_licences() x limit 1') j) y));
-- (darbība atsevišķā vaicājumā — AND secību PostgreSQL negarantē)
create temp table a1 as select pg_temp.ex('f0000000-0000-0000-0000-0000000000ad',
  $s$select admin_driver_licence_review('f0000000-0000-0000-0000-00000000001c', 'approved', 'Pārbaudīts ATD sarakstā')$s$) as err;
select pg_temp.ok('admin approves', (select err is null from a1) and ride_driver_licensed('f0000000-0000-0000-0000-00000000001c'));

-- ---------- Offers: licensed → tariff (driver cannot choose), unlicensed → cost-share cap ----------
create temp table e1 as select pg_temp.ex('f0000000-0000-0000-0000-00000000001c',
  $s$insert into ride_offers (id, request_id, driver_id, price_cents) values ('f2000000-0000-0000-0000-000000000001', 'f1000000-0000-0000-0000-000000000001', 'f0000000-0000-0000-0000-00000000001c', 1)$s$) as err;
select pg_temp.ok('licensed: offer accepted; price = tariff (44 km / 45 min = 1 + 22 + 6,75 = 29,75 €), the driver''s 0,01 € ignored',
  (select err is null from e1)
  and (select price_cents = 2975 and fare ->> 'kind' = 'tariff' and (fare ->> 'km')::numeric = 44 and (fare ->> 'min')::int = 45
       from ride_offers where id = 'f2000000-0000-0000-0000-000000000001'));
create temp table e2 as select pg_temp.ex('f0000000-0000-0000-0000-00000000001c',
  $s$insert into ride_offers (id, request_id, driver_id) values ('f2000000-0000-0000-0000-000000000002', 'f1000000-0000-0000-0000-000000000002', 'f0000000-0000-0000-0000-00000000001c')$s$) as err;
select pg_temp.ok('licensed, short city ride without a usable route → estimate, at least the 2,50 € minimum; no price = still tariff',
  (select err is null from e2) and (select price_cents >= 250 and fare ->> 'kind' = 'tariff' from ride_offers where id = 'f2000000-0000-0000-0000-000000000002'));
select pg_temp.ok('unlicensed: above the cost share refused (as before)',
  pg_temp.ex('f0000000-0000-0000-0000-0000000000dd',
    $s$insert into ride_offers (request_id, driver_id, price_cents) values ('f1000000-0000-0000-0000-000000000001', 'f0000000-0000-0000-0000-0000000000dd', 2975)$s$) ~ 'pārsniedz');
create temp table e3 as select pg_temp.ex('f0000000-0000-0000-0000-0000000000dd',
  $s$insert into ride_offers (id, request_id, driver_id, price_cents) values ('f2000000-0000-0000-0000-000000000003', 'f1000000-0000-0000-0000-000000000001', 'f0000000-0000-0000-0000-0000000000dd', 500)$s$) as err;
select pg_temp.ok('unlicensed: within the cost share → kind share with the cap',
  (select err is null from e3) and (select price_cents = 500 and fare ->> 'kind' = 'share' and (fare ->> 'cap')::int > 500
   from ride_offers where id = 'f2000000-0000-0000-0000-000000000003'));
select pg_temp.ok('price and fare cannot be changed afterwards (column rights + trigger)',
  pg_temp.ex('f0000000-0000-0000-0000-00000000001c', $s$update ride_offers set fare = '{}' where id = 'f2000000-0000-0000-0000-000000000001'$s$) ~ 'permission denied'
  and pg_temp.ex('f0000000-0000-0000-0000-00000000001c', $s$update ride_offers set price_cents = 100 where id = 'f2000000-0000-0000-0000-000000000001'$s$) ~ 'permission denied');
select pg_temp.ok('the passenger sees the price and the breakdown before accepting',
  (select j ->> 'kind' = 'tariff' and (j ->> 'total')::int = 2975
   from (select pg_temp.j('f0000000-0000-0000-0000-00000000000a', $s$select fare from ride_offers where id = 'f2000000-0000-0000-0000-000000000001'$s$) j) x));
-- Tariff changes later: an already sent offer keeps its price
update fare_tariffs set per_km_cents = 80 where id = 'default';
select pg_temp.ok('tariff change does not touch sent offers; new quotes use the new rate',
  (select price_cents = 2975 from ride_offers where id = 'f2000000-0000-0000-0000-000000000001')
  and (ride_fare_quote('f1000000-0000-0000-0000-000000000001') ->> 'total')::int = 100 + 3520 + 675);
update fare_tariffs set per_km_cents = 50 where id = 'default';

-- ---------- Driver list shows the tariff quote ----------
select pg_temp.ok('driver list: fare (tariff quote) next to cap_cents; still no exact place (B02)',
  (select j -> 'fare' ->> 'kind' = 'tariff' and (j -> 'fare' ->> 'total')::int = 2975 and (j ->> 'cap_cents')::int > 0 and not (j ? 'note')
   from (select pg_temp.j('f0000000-0000-0000-0000-0000000000ff',
     $s$select x from ride_requests_coarse(array['f1000000-0000-0000-0000-000000000001'::uuid]) x$s$) j) y));

-- ---------- Rejected / withdrawn / changed data ----------
select pg_temp.ex('f0000000-0000-0000-0000-0000000000ad', $s$select admin_driver_licence_review('f0000000-0000-0000-0000-00000000001c', 'rejected', 'Licence nav ATD sarakstā')$s$);
select pg_temp.ok('rejected → not licensed; the driver sees the reason',
  not ride_driver_licensed('f0000000-0000-0000-0000-00000000001c')
  and pg_temp.j('f0000000-0000-0000-0000-00000000001c', 'select driver_licence_my()') ->> 'note' = 'Licence nav ATD sarakstā');
select pg_temp.ex('f0000000-0000-0000-0000-0000000000ad', $s$select admin_driver_licence_review('f0000000-0000-0000-0000-00000000001c', 'approved')$s$);
create temp table a2 as select pg_temp.j('f0000000-0000-0000-0000-00000000001c', $s$select driver_licence_submit('SIA Ātrie', 'L-123', 'XY9999')$s$) as j;
select pg_temp.ok('changing the data of an approved licence sends it back to review',
  (select j ->> 'status' = 'pending' from a2) and not ride_driver_licensed('f0000000-0000-0000-0000-00000000001c'));
create temp table a3 as select pg_temp.ex('f0000000-0000-0000-0000-00000000001c', 'select driver_licence_withdraw()') as err;
select pg_temp.ok('withdraw removes the licence', (select err is null from a3)
  and not exists (select 1 from driver_licences where user_id = 'f0000000-0000-0000-0000-00000000001c'));
select pg_temp.ex('f0000000-0000-0000-0000-00000000001c', $s$select driver_licence_submit('SIA Ātrie', 'L-123', 'AB1234')$s$);
delete from profiles where id = 'f0000000-0000-0000-0000-00000000001c';
select pg_temp.ok('deleting the account deletes the licence data', not exists (select 1 from driver_licences where user_id = 'f0000000-0000-0000-0000-00000000001c'));
rollback;
