-- Scenāriji supabase/client-errors-2-guard.sql (Nr. 52, audits V6). Tikai lokālai datubāzei. Viena transakcija, rollback.
\set QUIET 1
reset role;
create or replace function pg_temp.ok(n text, c boolean) returns void language plpgsql as $$ begin raise notice '%: %', case when c then 'PASS' else 'FAIL' end, n; end $$;
create or replace function pg_temp.send(msg text, origin text default null) returns boolean language plpgsql as $$
declare r boolean;
begin
  perform set_config('request.headers', case when origin is null then '' else json_build_object('origin', origin)::text end, true);
  set local role anon;
  r := client_error(jsonb_build_object('kind', 'error', 'msg', msg, 'src', 'app-gl.js', 'line', 10, 'page', 'app'));
  reset role;
  perform set_config('request.headers', '', true);
  return r;
end $$;
begin;
delete from client_errors;

-- 1) Avots (Origin)
select pg_temp.ok('V6: no lietotnes lapas — ieraksta', pg_temp.send('TypeError: a', 'https://growlab.cc') and pg_temp.send('TypeError: b', 'https://ricardsl7.github.io')
  and pg_temp.send('TypeError: c', 'http://localhost:8080'));
select pg_temp.ok('V6: no svešas lapas / bez Origin caur API — neieraksta',
  not pg_temp.send('junk 1', 'https://evil.example') and not pg_temp.send('junk 2', 'https://growlab.cc.evil.example')
  and not exists (select 1 from client_errors where msg like 'junk%'));
do $$ begin perform set_config('request.headers', '{"user-agent":"curl"}', true); end $$;
set local role anon;
select client_error('{"kind":"error","msg":"no origin"}'::jsonb) as no_origin \gset
reset role;
select pg_temp.ok('V6: API bez Origin — neieraksta', not :'no_origin'::boolean and not exists (select 1 from client_errors where msg = 'no origin'));
do $$ begin perform set_config('request.headers', '', true); end $$;

-- 2) Īsta kļūda atkārtojas (n = 50), tad kāds piepilda žurnālu ar 600 izdomātām kļūdām
delete from client_errors;
select count(*) from (select pg_temp.send('TypeError: real bug', 'https://growlab.cc') from generate_series(1, 50)) x \gset
select count(*) from (select pg_temp.send('fake ' || g, 'https://growlab.cc') from generate_series(1, 600) g) x \gset
select pg_temp.ok('V6: pēc 600 viltotām — īstā kļūda (×50) joprojām žurnālā',
  exists (select 1 from client_errors where msg = 'TypeError: real bug' and n = 50 and n_base = 0));
select pg_temp.ok('V6: rindu skaits nepārsniedz 300 (+ kopsavilkums)',
  (select count(*) from client_errors where not pinned) = 300 and (select count(*) from client_errors where pinned) = 1);
select pg_temp.ok('V6: pārpilde redzama — kopsavilkuma rindā aizvietojumu skaits',
  (select n from client_errors where pinned) = 301 and (select msg from client_errors where pinned) like 'Žurnāls pārpildīts%');
-- 3) Jauna īsta kļūda pēc pārpildes tiek ierakstīta (aizvieto retāko), īstais skaits = n − n_base
select pg_temp.send('TypeError: new bug', 'https://growlab.cc');
select pg_temp.send('TypeError: new bug', 'https://growlab.cc');
select pg_temp.ok('V6: jauna kļūda pēc pārpildes — ierakstīta, skaits 2 (n − n_base)',
  (select n - n_base from client_errors where msg = 'TypeError: new bug') = 2);
select pg_temp.ok('V6: kopsavilkuma rinda netiek aizvietota un nesaņem citu kļūdu skaitu',
  (select count(*) from client_errors where pinned) = 1 and (select src from client_errors where pinned) = 'žurnāls');
-- 4) Tiesības
select pg_temp.ok('V6: anon nevar izsaukt Origin pārbaudi; tabula neredzama',
  not has_function_privilege('anon', 'public.client_error_origin_ok()', 'execute') and not has_table_privilege('anon', 'public.client_errors', 'select')
  and has_function_privilege('anon', 'public.client_error(jsonb)', 'execute'));
rollback;
