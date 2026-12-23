-- Scenāriji supabase/client-errors-3-uuid.sql (Nr. 63, audits 21.12 ieteikums Nr. 29). Tikai lokālai datubāzei, NE produkcijai. Atceļ.
\set QUIET 1
reset role;
create or replace function pg_temp.ok(n text, c boolean) returns void language plpgsql as $$ begin raise notice '%: %', case when c then 'PASS' else 'FAIL' end, n; end $$;
begin;
select pg_temp.ok('Nr. 63: UUID (mazie un lielie burti) → …', cz_scrub('ride 5b620000-0000-4000-8000-0000000000a1 nav; offer 5B62ABCD-1234-4ABC-9DEF-ABCDEF012345 atcelts', 300) = 'ride … nav; offer … atcelts');
select pg_temp.ok('Nr. 63: UUID ar daudz cipariem — pilnībā, ne pa daļām', cz_scrub('id=x 12345678-1234-1234-1234-123456789012 beigas', 300) = 'id=x … beigas');
select pg_temp.ok('Nr. 63: pārējais kā līdz šim (e-pasts, koordinātas, īsi skaitļi paliek)', cz_scrub('a@b.lv 56.95123 rinda 42', 300) = '… … rinda 42');
do $$ begin perform set_config('request.headers', json_build_object('origin', 'https://growlab.cc')::text, true); end $$;
set local role anon;
create temp table r63 as select client_error('{"kind":"error","msg":"TypeError at user 0d0f0c1e-aaaa-4bbb-8ccc-0123456789ab","src":"app-gl.js","line":1}'::jsonb) ok;
reset role;
select pg_temp.ok('Nr. 63: client_error (anon no lietotnes) saglabā attīrītu tekstu', (select ok from r63)
  and exists (select 1 from client_errors where msg like 'TypeError at user …%') and not exists (select 1 from client_errors where msg ~ '[0-9a-f]{8}-[0-9a-f]{4}'));
select pg_temp.ok('Nr. 63: tiesības kā agrāk — anon/authenticated cz_scrub izsaukt nevar', not has_function_privilege('anon', 'public.cz_scrub(text, int)', 'execute') and not has_function_privilege('authenticated', 'public.cz_scrub(text, int)', 'execute'));
rollback;
