-- Scenario test for supabase/rides-22-kind.sql (Nr. 58, „Braucieni”: „Pa ceļam” / „Taksis”, 18.12.2026). Local copy only —
-- never against production. One transaction, rolled back. Prints PASS / FAIL.
\set QUIET 1
reset role;
create or replace function pg_temp.ok(n text, c boolean) returns void language plpgsql as $$ begin raise notice '%: %', case when c then 'PASS' else 'FAIL' end, n; end $$;
create or replace function pg_temp.ex(u uuid, sql text, r text default 'authenticated') returns text language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(u::text, ''), true);
  execute 'set local role ' || r;
  begin execute sql; exception when others then reset role; return sqlerrm; end;
  reset role; return null;
end $$;
create temp table out1 (j jsonb); grant all on out1 to authenticated, anon;
create or replace function pg_temp.j(u uuid, sql text, r text default 'authenticated') returns jsonb language plpgsql as $$
declare v jsonb;
begin
  delete from out1;
  perform set_config('request.jwt.claim.sub', coalesce(u::text, ''), true);
  execute 'set local role ' || r;
  begin execute 'insert into out1 select coalesce(jsonb_agg(to_jsonb(x)), ''[]'') from (' || sql || ') x'; exception when others then reset role; return jsonb_build_object('error', sqlerrm); end;
  reset role;
  select j into v from out1; return v;
end $$;

begin;
-- P pasažieris, L licencēts pārvadātājs (apstiprināts), U šoferis bez licences
insert into auth.users (id) values ('f5800000-0000-0000-0000-00000000000a'), ('f5800000-0000-0000-0000-00000000001c'), ('f5800000-0000-0000-0000-0000000000dd');
insert into profiles (id, name, car) values ('f5800000-0000-0000-0000-00000000000a', 'Pasažieris', ''),
  ('f5800000-0000-0000-0000-00000000001c', 'Licencētais', 'Toyota'), ('f5800000-0000-0000-0000-0000000000dd', 'Kaimiņš', 'Opel');
insert into driver_licences (user_id, carrier, permit_no, plate, status, reviewed_at)
  values ('f5800000-0000-0000-0000-00000000001c', 'SIA Ātrie', 'L-58', 'AB5858', 'approved', now());

-- ---------- Valstis ----------
select pg_temp.ok('cz_taxi_ok: Rīga un Daugavpils — jā; Berlīne, Tallina, Viļņa, Tokija — nē (pašlaik tikai LV)',
  cz_taxi_ok(56.9496, 24.1052) and cz_taxi_ok(55.8747, 26.5362)
  and not cz_taxi_ok(52.52, 13.405) and not cz_taxi_ok(59.437, 24.7536) and not cz_taxi_ok(54.6872, 25.2797) and not cz_taxi_ok(35.68, 139.69));
select pg_temp.ok('cz_taxi_ok bez konta nav izsaucams; robežu tabula lietotnei nav lasāma',
  pg_temp.ex(null, 'select cz_taxi_ok(56.95, 24.1)', 'anon') ~ 'permission denied'
  and pg_temp.ex('f5800000-0000-0000-0000-00000000000a', 'select * from cz_taxi_rings') ~ 'permission denied');

-- ---------- Pieprasījumi ----------
-- (darbība atsevišķā vaicājumā — AND secību PostgreSQL negarantē)
create temp table q1 as select pg_temp.ex('f5800000-0000-0000-0000-00000000000a', $s$insert into ride_requests (id, user_id, from_lat, from_lng, from_name, to_lat, to_lng, to_name, depart_at, route_m, route_s)
    values ('f5810000-0000-0000-0000-000000000001', 'f5800000-0000-0000-0000-00000000000a', 56.9496, 24.1052, 'Rīga', 56.6511, 23.7214, 'Jelgava', now() + interval '1 hour', 44000, 2700)$s$) as err;
select pg_temp.ok('pieprasījums bez veida (vecā lietotne) → share',
  (select err is null from q1) and (select kind = 'share' from ride_requests where id = 'f5810000-0000-0000-0000-000000000001'));
create temp table q2 as select pg_temp.ex('f5800000-0000-0000-0000-00000000000a', $s$insert into ride_requests (id, user_id, kind, from_lat, from_lng, from_name, to_lat, to_lng, to_name, depart_at, route_m, route_s)
    values ('f5810000-0000-0000-0000-000000000002', 'f5800000-0000-0000-0000-00000000000a', 'taxi', 56.9496, 24.1052, 'Rīga', 56.6511, 23.7214, 'Jelgava', now() + interval '1 hour', 44000, 2700)$s$) as err;
select pg_temp.ok('„Taksis” Rīgā — pieņemts',
  (select err is null from q2) and (select kind = 'taxi' from ride_requests where id = 'f5810000-0000-0000-0000-000000000002'));
create temp table q3 as select
  pg_temp.ex('f5800000-0000-0000-0000-00000000000a', $s$insert into ride_requests (user_id, kind, from_lat, from_lng, from_name, to_lat, to_lng, to_name, depart_at)
    values ('f5800000-0000-0000-0000-00000000000a', 'taxi', 52.52, 13.405, 'Berlin', 52.4, 13.3, 'Wannsee', now() + interval '1 hour')$s$) as taxi_err;
create temp table q4 as select
  pg_temp.ex('f5800000-0000-0000-0000-00000000000a', $s$insert into ride_requests (id, user_id, kind, from_lat, from_lng, from_name, to_lat, to_lng, to_name, depart_at)
    values ('f5810000-0000-0000-0000-000000000003', 'f5800000-0000-0000-0000-00000000000a', 'share', 52.52, 13.405, 'Berlin', 52.4, 13.3, 'Wannsee', now() + interval '1 hour')$s$) as share_err;
select pg_temp.ok('„Taksis” Berlīnē — taxi_not_available; „Pa ceļam” Berlīnē — pieņemts (strādā visur)',
  (select taxi_err ~ 'taxi_not_available' from q3) and (select share_err is null from q4)
  and exists (select 1 from ride_requests where id = 'f5810000-0000-0000-0000-000000000003'));
select pg_temp.ok('nezināms veids — atteikts (check)',
  pg_temp.ex('f5800000-0000-0000-0000-00000000000a', $s$insert into ride_requests (user_id, kind, from_lat, from_lng, to_lat, to_lng, depart_at)
    values ('f5800000-0000-0000-0000-00000000000a', 'both', 56.95, 24.1, 56.9, 24.2, now() + interval '1 hour')$s$) ~ 'ride_requests_kind_check');
select pg_temp.ok('veidu pēc izveides mainīt nevar (tiesības — tikai statuss; trigeris arī saglabā veco)',
  pg_temp.ex('f5800000-0000-0000-0000-00000000000a', $s$update ride_requests set kind = 'taxi' where id = 'f5810000-0000-0000-0000-000000000001'$s$) ~ 'permission denied');
update ride_requests set kind = 'taxi' where id = 'f5810000-0000-0000-0000-000000000001';
select pg_temp.ok('… arī ar pilnām tiesībām veids paliek share (trigeris)', (select kind = 'share' from ride_requests where id = 'f5810000-0000-0000-0000-000000000001'));

-- ---------- Piedāvājumi ----------
select pg_temp.ok('„Taksis”: šoferis bez licences — taxi_needs_licence',
  pg_temp.ex('f5800000-0000-0000-0000-0000000000dd', $s$insert into ride_offers (request_id, driver_id, price_cents) values ('f5810000-0000-0000-0000-000000000002', 'f5800000-0000-0000-0000-0000000000dd', 500)$s$) ~ 'taxi_needs_licence'
  and pg_temp.ex('f5800000-0000-0000-0000-0000000000dd', $s$insert into ride_offers (request_id, driver_id) values ('f5810000-0000-0000-0000-000000000002', 'f5800000-0000-0000-0000-0000000000dd')$s$) ~ 'taxi_needs_licence');
create temp table e1 as select pg_temp.ex('f5800000-0000-0000-0000-00000000001c',
  $s$insert into ride_offers (id, request_id, driver_id, price_cents) values ('f5820000-0000-0000-0000-000000000001', 'f5810000-0000-0000-0000-000000000002', 'f5800000-0000-0000-0000-00000000001c', 1)$s$) as err;
select pg_temp.ok('„Taksis”: licencēts — cena pēc tarifa (29,75 €), šofera summa netiek ņemta',
  (select err is null from e1) and (select price_cents = 2975 and fare ->> 'kind' = 'tariff' from ride_offers where id = 'f5820000-0000-0000-0000-000000000001'));
select pg_temp.ok('„Pa ceļam”: licencēts šoferis ir kopbraucējs — virs griestiem atteikts',
  pg_temp.ex('f5800000-0000-0000-0000-00000000001c', $s$insert into ride_offers (request_id, driver_id, price_cents) values ('f5810000-0000-0000-0000-000000000001', 'f5800000-0000-0000-0000-00000000001c', 2975)$s$) ~ 'pārsniedz maksimālo');
create temp table e2 as select pg_temp.ex('f5800000-0000-0000-0000-00000000001c',
  $s$insert into ride_offers (id, request_id, driver_id, price_cents) values ('f5820000-0000-0000-0000-000000000002', 'f5810000-0000-0000-0000-000000000001', 'f5800000-0000-0000-0000-00000000001c', 500)$s$) as err;
select pg_temp.ok('„Pa ceļam”: licencēts šoferis ar summu zem griestiem — pieņemts kā kopbrauciens (fare share, nav tarifa)',
  (select err is null from e2) and (select price_cents = 500 and fare ->> 'kind' = 'share' from ride_offers where id = 'f5820000-0000-0000-0000-000000000002'));
create temp table e3 as select pg_temp.ex('f5800000-0000-0000-0000-0000000000dd',
  $s$insert into ride_offers (id, request_id, driver_id) values ('f5820000-0000-0000-0000-000000000003', 'f5810000-0000-0000-0000-000000000001', 'f5800000-0000-0000-0000-0000000000dd')$s$) as err;
select pg_temp.ok('„Pa ceļam”: šoferis bez licences, bez cenas — pieņemts (kā līdz šim)',
  (select err is null from e3) and (select price_cents is null and fare is null from ride_offers where id = 'f5820000-0000-0000-0000-000000000003'));
select pg_temp.ok('cenu pēc nosūtīšanas mainīt nevar (kā līdz šim)',
  pg_temp.ex('f5800000-0000-0000-0000-00000000001c', $s$update ride_offers set price_cents = 100 where id = 'f5820000-0000-0000-0000-000000000002'$s$) is not null);

-- ---------- Šoferu saraksts ----------
select pg_temp.ok('saraksts: p_kind taxi — tikai „Taksis” (ar tarifu); share — tikai „Pa ceļam” (bez tarifa); bez p_kind — abi',
  (select jsonb_array_length(j) = 1 and j -> 0 ->> 'kind' = 'taxi' and (j -> 0 -> 'fare' ->> 'kind') = 'tariff'
   from (select pg_temp.j('f5800000-0000-0000-0000-00000000001c', $s$select * from ride_requests_open(56.9, 24.0, 57.0, 24.2, 'taxi')$s$) j) x)
  and (select jsonb_array_length(j) = 1 and j -> 0 ->> 'kind' = 'share' and j -> 0 -> 'fare' = 'null'::jsonb and (j -> 0 ->> 'cap_cents')::int > 0
   from (select pg_temp.j('f5800000-0000-0000-0000-0000000000dd', $s$select * from ride_requests_open(56.9, 24.0, 57.0, 24.2, 'share')$s$) j) x)
  and (select jsonb_array_length(j) = 2 from (select pg_temp.j('f5800000-0000-0000-0000-0000000000dd', $s$select * from ride_requests_open(56.9, 24.0, 57.0, 24.2)$s$) j) x));
select pg_temp.ok('vecā lietotne (4 parametri, bez p_kind) joprojām strādā',
  (select jsonb_array_length(j) = 2 from (select pg_temp.j('f5800000-0000-0000-0000-0000000000dd', $s$select * from ride_requests_open(p_s => 56.9, p_w => 24.0, p_n => 57.0, p_e => 24.2)$s$) j) x));
select pg_temp.ok('ride_requests_coarse: arī kind',
  (select j -> 0 ->> 'kind' = 'taxi' from (select pg_temp.j('f5800000-0000-0000-0000-00000000001c', $s$select * from ride_requests_coarse(array['f5810000-0000-0000-0000-000000000002']::uuid[])$s$) j) x));
select pg_temp.ok('saraksts bez konta — nav pieejams', pg_temp.j(null, 'select * from ride_requests_open()', 'anon') ? 'error');

rollback;
