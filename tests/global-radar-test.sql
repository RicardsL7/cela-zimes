-- Scenario test for supabase/global-2 … global-5 (Nr. 44–47, owner's K4 review points 1–4). Local copy only — never against
-- production. One transaction, rolled back. Prints PASS / FAIL.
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
create or replace function pg_temp.ids(q text) returns text[] language plpgsql as $$
declare r text[]; begin execute 'select coalesce(array_agg(mly_id order by mly_id), ''{}'') from ' || q into r; return r; end $$;
create or replace function pg_temp.item(id text, lat text, lng text) returns jsonb language sql as $$
  select jsonb_build_object('id', id, 'v', 'regulatory--speed-camera--g1', 'lat', lat, 'lng', lng) $$;
create or replace function pg_temp.cnt() returns bigint language sql as $$ select n from cz_counters where name = 'radar_signs' $$;

begin;
insert into auth.users (id, is_anonymous) values ('6a050000-0000-0000-0000-0000000000a1', true), ('6a050000-0000-0000-0000-0000000000a2', true);
delete from radar_signs where mly_id like '6050%';

-- ---------- 1) Antimeridiāns (Nr. 44) ----------
insert into radar_signs (mly_id, value, lat, lng) values
  ('60500001', 'regulatory--speed-camera--g1', -17.8, 179.995),     -- Fidži, austrumu garums
  ('60500002', 'regulatory--speed-camera--g1', -17.8, -179.995),    -- Fidži, rietumu garums (Lau salas)
  ('60500003', 'regulatory--speed-camera--g1', -17.8, 170.0),       -- ārpus apgabala (rietumos)
  ('60500004', 'regulatory--speed-camera--g1', 56.95, 24.10);       -- Rīga
select pg_temp.ok('K4/1: cz_lng_norm', cz_lng_norm(181) = -179 and cz_lng_norm(-185) = 175 and cz_lng_norm(180) = -180 and cz_lng_norm(24.1) = 24.1);
select pg_temp.ok('K4/1: Fidži — apgabals pāri antimeridiānam (min_lng > max_lng) atdod abas puses',
  pg_temp.ids('radar_list_area(-18.5, 177, -16, -178) where mly_id like ''6050%''') = array['60500001', '60500002']);
select pg_temp.ok('K4/1: Fidži — tas pats ar garumu > 180 (MapLibre: 177 … 182)',
  pg_temp.ids('radar_list_area(-18.5, 177, -16, 182) where mly_id like ''6050%''') = array['60500001', '60500002']);
select pg_temp.ok('K4/1: Fidži — divi gabali (kā lietotne sadala, geo.js czBboxSplit) — tas pats kopā',
  pg_temp.ids('(select * from radar_list_area(-18.5, 177, -16, 180) union all select * from radar_list_area(-18.5, -180, -16, -178)) x where mly_id like ''6050%''') = array['60500001', '60500002']);
select pg_temp.ok('K4/1: pāri antimeridiānam par platu (> 8°) — tukšs (servera slodze)',
  (select count(*) from radar_list_area(-18.5, 170, -16, -175)) = 0);
select pg_temp.ok('K4/1: Rīga — kā līdz šim', pg_temp.ids('radar_list_area(56.5, 22.1, 57.4, 26.0) where mly_id like ''6050%''') = array['60500004']);

-- ---------- 2) > 5000 radaru apgabalā — tuvākie centram (Nr. 45) ----------
insert into radar_signs (mly_id, value, lat, lng)
select (60510000 + g)::text, 'regulatory--speed-camera--g1', 10 + (g % 80) * 0.03, 20 + (g / 80) * 0.08
from generate_series(0, 5999) g;                                      -- 6000 radaru 2,4° × 6° režģī
insert into radar_signs (mly_id, value, lat, lng) values ('60519999', 'regulatory--speed-camera--g1', 11.2001, 23.0001);   -- centrā (11,2; 23,0)
select pg_temp.ok('K4/2: apgabalā > 5000 — atgriež tieši 5000', (select count(*) from radar_list_area(10, 20, 12.4, 26)) = 5000);
select pg_temp.ok('K4/2: pirmais — tuvākais centram', (select mly_id from radar_list_area(10, 20, 12.4, 26) limit 1) = '60519999');
select pg_temp.ok('K4/2: tālākie stūri neatgriežas; katrs atgrieztais ir tuvāk par katru neatgriezto',
  not exists (select 1 from radar_list_area(10, 20, 12.4, 26) where mly_id in ('60510000', '60515999'))
  and (select max(report_dist_m(11.2, 23.0, lat, lng)) from radar_list_area(10, 20, 12.4, 26))
      <= (select min(report_dist_m(11.2, 23.0, s.lat, s.lng)) from radar_signs s
          where s.mly_id like '6051%' and s.mly_id not in (select mly_id from radar_list_area(10, 20, 12.4, 26))));
select pg_temp.ok('K4/2: secība pēc attāluma nedilst',
  (select bool_and(d >= pd) from (select d, lag(d, 1, 0) over (order by rn) pd from (
     select report_dist_m(11.2, 23.0, lat, lng) d, row_number() over () rn from radar_list_area(10, 20, 12.4, 26)) a) b));

-- ---------- 3) Skaitītājs (Nr. 46) ----------
select pg_temp.ok('K4/3: skaitītājs = count(*) (arī pēc 6000 ievietošanas vienā komandā)', pg_temp.cnt() = (select count(*) from radar_signs));
delete from radar_signs where mly_id like '6051%';
select pg_temp.ok('K4/3: pēc dzēšanas — skaitītājs = count(*)', pg_temp.cnt() = (select count(*) from radar_signs));
select pg_temp.ok('K4/3: radar_report vairs neskaita visu tabulu',
  pg_get_functiondef('public.radar_report(jsonb)'::regprocedure) not like '%count(*) into total from radar_signs%'
  and pg_get_functiondef('public.radar_report(jsonb)'::regprocedure) like '%cz_counters%');
create temp table k4c as select pg_temp.cnt() as before;
select pg_temp.as_user('6a050000-0000-0000-0000-0000000000a1', format('select radar_report(%L::jsonb)', jsonb_build_array(pg_temp.item('60520001', '51.5', '-0.12'))));
select pg_temp.ok('K4/3: jauns radars caur radar_report palielina skaitītāju par 1',
  pg_temp.cnt() = (select before + 1 from k4c) and pg_temp.cnt() = (select count(*) from radar_signs));
update cz_counters set n = 300000 where name = 'radar_signs';
select pg_temp.as_user('6a050000-0000-0000-0000-0000000000a2', format('select radar_report(%L::jsonb)',
  jsonb_build_array(pg_temp.item('60520002', '48.85', '2.35'), pg_temp.item('60520001', '51.5', '-0.12'))));
select pg_temp.ok('K4/3: griesti 300 000 pēc skaitītāja — jaunu neņem, esošo apstiprina',
  not exists (select 1 from radar_signs where mly_id = '60520002') and (select good from radar_signs where mly_id = '60520001') = 2);
update cz_counters set n = (select count(*) from radar_signs) where name = 'radar_signs';
select pg_temp.ok('K4/3: skaitītāja tabula lietotnei nav pieejama',
  not has_table_privilege('anon', 'public.cz_counters', 'SELECT') and not has_table_privilege('authenticated', 'public.cz_counters', 'UPDATE')
  and (select relrowsecurity from pg_class where oid = 'public.cz_counters'::regclass));

-- ---------- 4) Kļūdu kodi (Nr. 47) ----------
select pg_temp.ok('K4/4: anon radar_report / radar_bad izsaukt nevar (kā līdz šim)',
  not has_function_privilege('anon', 'public.radar_report(jsonb)', 'execute') and not has_function_privilege('anon', 'public.radar_bad(text[])', 'execute'));
-- authenticated bez sub (anon tiesību nav vispār) → funkcija pati atsaka ar kodu
create or replace function pg_temp.as_auth_nosub(q text) returns text language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', '', true); set local role authenticated; execute q; reset role; return null;
exception when others then reset role; return sqlerrm; end $$;
select pg_temp.ok('K4/4: radar_report bez sub → no_auth', pg_temp.as_auth_nosub($q$select radar_report('[{"id":"60530001"}]')$q$) = 'no_auth');
select pg_temp.ok('K4/4: radar_bad bez sub → no_auth', pg_temp.as_auth_nosub($q$select radar_bad(array['60530001'])$q$) = 'no_auth');
select pg_temp.ok('K4/4: nederīgs saraksts → bad_input',
  pg_temp.as_user('6a050000-0000-0000-0000-0000000000a1', $q$select radar_report('{}')$q$) = 'bad_input'
  and pg_temp.as_user('6a050000-0000-0000-0000-0000000000a1', $q$select radar_report('[]')$q$) = 'bad_input');

rollback;
