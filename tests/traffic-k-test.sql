-- Scenāriji supabase/traffic-3-min-samples.sql (Nr. 56, audits Z10): publiski tikai šūnas ar ≥ 3 mērījumiem.
-- Tikai lokālai datubāzei, NE produkcijai. Viena transakcija, atceļ.
\set QUIET 1
reset role;
create or replace function pg_temp.ok(n text, c boolean) returns void language plpgsql as $$ begin raise notice '%: %', case when c then 'PASS' else 'FAIL' end, n; end $$;
begin;
delete from public.traffic_samples;
-- Šūnas Rīgā (lat 56.95 → 113900, lng 24.10 → 48200):
--   A — 2 mērījumi (viena mašīna turp / atpakaļ) → NEDRĪKST rādīt;  B — 3 mērījumi → rāda;
--   C — 2 svaigi + 5 vecāki par 20 min → nerāda (vecie neskaitās);  D — 3, bet citā virzienā katrs (1+1+1) → nerāda
insert into public.traffic_samples (cell, dir, kmh, cls, at) values
  ('113900_48200', 2, 12, 3, now() - interval '2 minutes'), ('113900_48200', 2, 14, 3, now() - interval '9 minutes'),
  ('113901_48200', 2, 10, 3, now() - interval '1 minute'), ('113901_48200', 2, 20, 3, now() - interval '5 minutes'),
  ('113901_48200', 2, 30, 3, now() - interval '15 minutes'), ('113901_48200', 2, 50, 3, now() - interval '3 days'),
  ('113902_48200', 2, 11, 3, now() - interval '1 minute'), ('113902_48200', 2, 12, 3, now() - interval '2 minutes'),
  ('113902_48200', 2, 40, 3, now() - interval '30 minutes'), ('113902_48200', 2, 40, 3, now() - interval '40 minutes'),
  ('113902_48200', 2, 40, 3, now() - interval '50 minutes'), ('113902_48200', 2, 40, 3, now() - interval '2 hours'),
  ('113902_48200', 2, 40, 3, now() - interval '1 day'),
  ('113903_48200', 1, 10, 3, now() - interval '1 minute'), ('113903_48200', 2, 10, 3, now() - interval '1 minute'),
  ('113903_48200', 3, 10, 3, now() - interval '1 minute');
set local role anon;
create temp table r as select * from public.traffic_now(56.94, 24.09, 56.96, 24.11);
reset role;
select pg_temp.ok('Z10: 2 mērījumi (var būt viena mašīna) — nav redzami', not exists (select 1 from r where cell = '113900_48200'));
select pg_temp.ok('Z10: 3 mērījumi — redzami (mediāna 20, 3 mērījumi)',
  exists (select 1 from r where cell = '113901_48200' and dir = 2 and kmh = 20 and samples = 3));
select pg_temp.ok('Z10: parastais ātrums — no 28 dienām (arī vecais 50 km/h)',
  (select typical from r where cell = '113901_48200') > 30);
select pg_temp.ok('Z10: vecāki par 20 min neskaitās (2 svaigi + 5 veci) — nav redzami', not exists (select 1 from r where cell = '113902_48200'));
select pg_temp.ok('Z10: katrs virziens atsevišķi (1 + 1 + 1) — nav redzami', not exists (select 1 from r where cell = '113903_48200'));
select pg_temp.ok('Z10: kopā tieši 1 šūna', (select count(*) from r) = 1);
select pg_temp.ok('Z10: apgabals > 0,6° — tukšs', (select count(*) from public.traffic_now(56.0, 24.0, 57.0, 24.1)) = 0);
select pg_temp.ok('Z10: tiesības — anon un authenticated var lasīt, tabulu tieši — nē',
  has_function_privilege('anon', 'public.traffic_now(float8, float8, float8, float8)', 'execute')
  and has_function_privilege('authenticated', 'public.traffic_now(float8, float8, float8, float8)', 'execute')
  and not has_table_privilege('anon', 'public.traffic_samples', 'select'));
rollback;
