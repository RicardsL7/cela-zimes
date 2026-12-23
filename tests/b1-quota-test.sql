-- B1 + A7: b1_take — piekrišana serverī un kvota pie konta (b1-pilot/sql/b1-read-quota.sql — tikai testa projektam).
-- Viena transakcija, rollback.
\set QUIET 1
reset role;
begin;
\ir ../b1-pilot/sql/b1-read-quota.sql
create or replace function pg_temp.ok(n text, c boolean) returns void language plpgsql as $$ begin raise notice '%: %', case when c then 'PASS' else 'FAIL' end, n; end $$;
insert into auth.users (id, is_anonymous) values
  ('b1000000-0000-0000-0000-000000000001', true), ('b1000000-0000-0000-0000-000000000002', false), ('b1000000-0000-0000-0000-000000000003', false);
insert into user_consents (user_id, kind, version, accepted) values
  ('b1000000-0000-0000-0000-000000000001', 'parking_photo', '1', true),
  ('b1000000-0000-0000-0000-000000000002', 'parking_photo', '1', true);
select pg_temp.ok('B1 kvota: anon un authenticated nevar izsaukt; tabula nav redzama',
  not has_function_privilege('anon', 'public.b1_take(uuid, text, int, int)', 'execute') and not has_function_privilege('authenticated', 'public.b1_take(uuid, text, int, int)', 'execute')
  and has_function_privilege('service_role', 'public.b1_take(uuid, text, int, int)', 'execute') and not has_table_privilege('anon', 'public.b1_read_quota', 'select')
  and not has_function_privilege('authenticated', 'public.b1_consent_ok(uuid)', 'execute') and to_regprocedure('public.b1_take(text, int, int)') is null);
select pg_temp.ok('A7: bez piekrišanas — no_consent, nekas netiek skaitīts',
  b1_take('b1000000-0000-0000-0000-000000000003', repeat('c', 32), 3, 100) = 'no_consent' and not exists (select 1 from b1_read_quota where key = repeat('c', 32)));
select pg_temp.ok('B1 kvota: 3 atļauti, 4. — daily_limit (kontam)', b1_take('b1000000-0000-0000-0000-000000000001', repeat('a', 32), 3, 100) = 'ok'
  and b1_take('b1000000-0000-0000-0000-000000000001', repeat('a', 32), 3, 100) = 'ok' and b1_take('b1000000-0000-0000-0000-000000000001', repeat('a', 32), 3, 100) = 'ok'
  and b1_take('b1000000-0000-0000-0000-000000000001', repeat('a', 32), 3, 100) = 'daily_limit');
select pg_temp.ok('B1 kvota: cits konts — drīkst; kopējais limits strādā', b1_take('b1000000-0000-0000-0000-000000000002', repeat('b', 32), 3, 4) = 'ok'
  and b1_take('b1000000-0000-0000-0000-000000000002', repeat('b', 32), 3, 4) = 'daily_limit');
insert into user_consents (user_id, kind, version, accepted) values ('b1000000-0000-0000-0000-000000000002', 'parking_photo', '1', false);
select pg_temp.ok('A7: piekrišana atsaukta — no_consent', b1_take('b1000000-0000-0000-0000-000000000002', repeat('b', 32), 30, 100) = 'no_consent');
-- Audits 21.12 Nr. 4: piekrišana vecākai teksta versijai (< b1_consent_min) neder
insert into user_consents (user_id, kind, version, accepted, created_at) values ('b1000000-0000-0000-0000-000000000002', 'parking_photo', '0', true, now() + interval '1 second');
select pg_temp.ok('Nr. 4: piekrišana versijai 0 (< b1_consent_min) — no_consent', b1_take('b1000000-0000-0000-0000-000000000002', repeat('b', 32), 30, 100) = 'no_consent');
insert into user_consents (user_id, kind, version, accepted, created_at) values ('b1000000-0000-0000-0000-000000000002', 'parking_photo', '1', true, now() + interval '2 seconds');
select pg_temp.ok('Nr. 4: piekrišana versijai 1 — der', b1_consent_ok('b1000000-0000-0000-0000-000000000002'));
select pg_temp.ok('A7: tabulā nav konta id — tikai 32 heksadecimālas zīmes', (select count(*) from b1_read_quota where key !~ '^[0-9a-f]{32}$' and key <> '*') = 0
  and not exists (select 1 from b1_read_quota where key like '%b1000000%'));
do $$ begin perform b1_take('b1000000-0000-0000-0000-000000000001', '1.2.3.4', 3, 5); raise notice 'FAIL: B1 kvota: nederīga atslēga'; exception when others then raise notice 'PASS: B1 kvota: nederīga atslēga (piem., IP) — kļūda'; end $$;
insert into b1_read_quota values ((now() at time zone 'Europe/Riga')::date - 1, repeat('d', 32), 9);
select b1_take('b1000000-0000-0000-0000-000000000001', repeat('e', 32), 3, 100);
select pg_temp.ok('A7: vakardiena dzēsta — glabā tikai šodienu (1 diena)', not exists (select 1 from b1_read_quota where day < (now() at time zone 'Europe/Riga')::date));
rollback;
