-- Scenāriji supabase/rides-23-coarse-metres.sql (Nr. 64, audits 21.12 ieteikums Nr. 30). Tikai lokālai datubāzei, NE produkcijai. Atceļ.
\set QUIET 1
reset role;
create or replace function pg_temp.ok(n text, c boolean) returns void language plpgsql as $$ begin raise notice '%: %', case when c then 'PASS' else 'FAIL' end, n; end $$;
-- Attālums metros starp diviem garumiem uz viena platuma
create or replace function pg_temp.dx(lat float8, a float8, b float8) returns float8 language sql as $$ select abs(a - b) * 111320 * cos(radians(lat)) $$;
create temp table res (j jsonb);
grant insert, select, delete on res to authenticated;
create or replace function pg_temp.q(u uuid, sql text) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  delete from res;
  perform set_config('request.jwt.claim.sub', u::text, true);
  set local role authenticated;
  execute 'insert into res (j) select coalesce(jsonb_agg(to_jsonb(x)), ''[]''::jsonb) from (' || sql || ') x';
  reset role;
  select j into r from res; return r;
end $$;
begin;
-- 1) Solis metros visos platumos ~1,1 km (Rīga 56,95°, Tromsø 69,65°, ekvators, Svalbāra 78,2°)
select pg_temp.ok('Nr. 64: garuma šūna ~1,1 km visos platumos (ekvators, Rīga, Tromsø, Svalbāra)',
  (select bool_and(m between 1000 and 1250) from (
     select pg_temp.dx(round(lat::numeric, 2)::float8, cz_coarse_lng(lat, 10.0), cz_coarse_lng(lat, 10.0 + 0.01 / cos(radians(round(lat::numeric, 2)::float8)) * 1.0001)) m
     from unnest(array[0.3, 56.95, 69.65, 78.2]) lat) x));
select pg_temp.ok('Nr. 64: Tromsø — vairs ne ~0,6 km (1/60°): divi punkti 0,7 km attālumā var būt vienā šūnā',
  pg_temp.dx(69.65, 18.938, 18.956) between 600 and 800 and cz_coarse_lng(69.65, 18.938) = cz_coarse_lng(69.65, 18.956)
  and round(18.938 * 60) <> round(18.956 * 60));
select pg_temp.ok('Nr. 64: noapaļojums ne vairāk kā pusšūna (≤ ~560 m)',
  (select bool_and(pg_temp.dx(lat, lng, cz_coarse_lng(lat, lng)) <= 560) from (select 56.95 + i * 0.37 lat, 24.0 + i * 0.0137 lng from generate_series(0, 30) i) x));
select pg_temp.ok('Nr. 64: solis neizpauž precīzu platumu (vienā 0,01° joslā — viens solis)',
  cz_coarse_lng(69.6501, 18.97) = cz_coarse_lng(69.6549, 18.97));
select pg_temp.ok('Nr. 64: robežas un null — −180…180, pie poliem bez dalīšanas ar 0',
  cz_coarse_lng(56.95, 179.999) <= 180 and cz_coarse_lng(56.95, -179.999) >= -180 and cz_coarse_lng(90, 10) is not null and cz_coarse_lng(null, 10) is null);
-- 2) Šoferu saraksts un dzēsta konta ieraksts lieto cz_coarse_lng
insert into auth.users (id) values ('64a00000-0000-0000-0000-00000000000a'), ('64f00000-0000-0000-0000-00000000000f');
insert into profiles (id, name, car) values ('64a00000-0000-0000-0000-00000000000a', 'Pasažieris T', ''), ('64f00000-0000-0000-0000-00000000000f', 'Šoferis T', '');
insert into ride_requests (id, user_id, from_lat, from_lng, from_name, to_lat, to_lng, to_name, depart_at) values
  ('64111111-0000-0000-0000-000000000001', '64a00000-0000-0000-0000-00000000000a', 69.651234, 18.955678, 'Storgata 1, Tromsø',
   69.681234, 18.995678, 'Kvaløya', now() + interval '1 hour');
select pg_temp.ok('Nr. 64: šoferu sarakstā — garums metros (Tromsø), platums 1/100°',
  (select (j->0->>'from_lng')::float8 = cz_coarse_lng(69.651234, 18.955678) and (j->0->>'from_lat')::numeric = 69.65
          and (j->0->>'to_lng')::float8 = cz_coarse_lng(69.681234, 18.995678)
   from (select pg_temp.q('64f00000-0000-0000-0000-00000000000f', 'select * from ride_requests_open()') j) x));
select pg_temp.ok('Nr. 64: ride_requests_coarse — tas pats',
  (select (j->0->>'from_lng')::float8 = cz_coarse_lng(69.651234, 18.955678)
   from (select pg_temp.q('64f00000-0000-0000-0000-00000000000f', 'select * from ride_requests_coarse(array[''64111111-0000-0000-0000-000000000001''::uuid])') j) x));
select pg_temp.ok('Nr. 64: tiesības — anon / authenticated cz_coarse_lng tieši neizsauc',
  not has_function_privilege('anon', 'public.cz_coarse_lng(float8, float8)', 'execute') and not has_function_privilege('authenticated', 'public.cz_coarse_lng(float8, float8)', 'execute'));
rollback;
