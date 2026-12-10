-- Scenāriji supabase/reports-3-ask-after-drive.sql (Nr. 50, audits A4): garāmbraukšanas atzīme braucot (report_pass),
-- atbilde tikai stāvot un ≤ 60 min pēc garāmbraukšanas (report_confirm). Tikai lokālai datubāzei, NE produkcijai.
-- Lietotāji: A autors, B/C/D/E braucēji, M testa režīms (mock).
\set ON_ERROR_STOP 0
\set QUIET 1
reset role;
insert into auth.users (id, is_anonymous) values
 ('a4000000-0000-0000-0000-00000000000a', true), ('a4000000-0000-0000-0000-00000000000b', true),
 ('a4000000-0000-0000-0000-00000000000c', true), ('a4000000-0000-0000-0000-00000000000d', true),
 ('a4000000-0000-0000-0000-00000000000e', true), ('a4000000-0000-0000-0000-0000000000a1', true)
on conflict do nothing;
create or replace function pg_temp.as_(u text) returns void language plpgsql as $$ begin perform set_config('request.jwt.claim.sub', coalesce(u, ''), false); end $$;
create or replace function pg_temp.ok(n text, c boolean) returns void language plpgsql as $$ begin raise notice '%: %', case when c then 'PASS' else 'FAIL' end, n; end $$;
create or replace function pg_temp.err(n text, q text, code text) returns void language plpgsql as $$
begin
  begin execute q; raise notice 'FAIL: % (no error)', n;
  exception when others then raise notice '%: % (%)', case when sqlerrm = code then 'PASS' else 'FAIL' end, n, sqlerrm; end;
end $$;
create temp table a4 (k text primary key, id uuid);
grant all on a4 to authenticated;
\set A '''a4000000-0000-0000-0000-00000000000a'''
\set B '''a4000000-0000-0000-0000-00000000000b'''
\set C '''a4000000-0000-0000-0000-00000000000c'''
\set D '''a4000000-0000-0000-0000-00000000000d'''
\set E '''a4000000-0000-0000-0000-00000000000e'''
\set M '''a4000000-0000-0000-0000-0000000000a1'''

-- Ziņojums: policija 56.70, 23.70, uz austrumiem (90°). Garāmbraucēja vieta ~200 m pirms tā: 23.6967; ~3 km tālāk: 23.65.
set role authenticated; select pg_temp.as_(:A);
insert into a4 select 'p', (report_create('police', 56.70, 23.70, 90)->>'id')::uuid;
insert into a4 select 'j', (report_create('accident', 56.80, 23.90, 90)->>'id')::uuid;

-- ===== Garāmbraukšana (report_pass) — tās pašas pārbaudes, kas agrāk bija atbildot =====
select pg_temp.err('pass: savs ziņojums', format($q$select report_pass(%L, 56.70, 23.6967, 90, 50, 10)$q$, (select id from a4 where k='p')), 'own_report');
select pg_temp.as_(:B);
select pg_temp.err('pass: par tālu', format($q$select report_pass(%L, 56.70, 23.65, 90, 50, 10)$q$, (select id from a4 where k='p')), 'not_nearby');
select pg_temp.err('pass: stāv (3 km/h)', format($q$select report_pass(%L, 56.70, 23.6967, 90, 3, 10)$q$, (select id from a4 where k='p')), 'not_driving');
select pg_temp.err('pass: pretējā virzienā', format($q$select report_pass(%L, 56.70, 23.6967, 270, 50, 10)$q$, (select id from a4 where k='p')), 'wrong_direction');
select pg_temp.err('pass: slikts GPS', format($q$select report_pass(%L, 56.70, 23.6967, 90, 50, 200)$q$, (select id from a4 where k='p')), 'poor_gps');
select pg_temp.err('atbilde bez garāmbraukšanas', format($q$select report_confirm(%L, 'yes', null, null, null, 0)$q$, (select id from a4 where k='p')), 'not_passed');
select pg_temp.ok('pass: brauc garām → atzīme', (report_pass((select id from a4 where k='p'), 56.70, 23.6967, 88, 50, 10)->>'ok')::boolean);
reset role;
select pg_temp.ok('atzīmē nav koordinātu (tikai laiks, ātrums, virziens)',
  not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'report_passes' and column_name in ('lat', 'lng'))
  and (select speed_kmh = 50 and heading = 88 from report_passes where report_id = (select id from a4 where k='p') and user_id = :B));
set role authenticated; select pg_temp.as_(:B);

-- ===== Atbilde (report_confirm) — tikai stāvot =====
select pg_temp.err('atbilde braucot (vecā versija) — noraidīta', format($q$select report_confirm(%L, 'yes', 56.70, 23.6967, 90, 50, 10)$q$, (select id from a4 where k='p')), 'not_stopped');
select pg_temp.err('atbilde 4 km/h — noraidīta', format($q$select report_confirm(%L, 'yes', 56.72, 23.80, 90, 4, 10)$q$, (select id from a4 where k='p')), 'not_stopped');
select pg_temp.ok('stāvot pēc brauciena, citā vietā: JĀ → 10 monētas',
  (report_confirm((select id from a4 where k='p'), 'yes', 56.80, 24.20, null, 0, 10)->>'coins')::int = 10);
select pg_temp.err('otrreiz — nē', format($q$select report_confirm(%L, 'no', null, null, null, 0)$q$, (select id from a4 where k='p')), 'already_answered');
select pg_temp.err('pēc atbildes garāmbraukšana — nē', format($q$select report_pass(%L, 56.70, 23.6967, 90, 50, 10)$q$, (select id from a4 where k='p')), 'already_answered');
reset role;
select pg_temp.ok('atbildot atzīme izdzēsta; balsī — ātrums un virziens no garāmbraukšanas',
  not exists (select 1 from report_passes where user_id = :B)
  and (select speed_kmh = 50 and heading = 88 and coins = 10 and vote = 'still' from report_votes where report_id = (select id from a4 where k='p') and user_id = :B));
select pg_temp.ok('autors saņem bonusu par JĀ', exists (select 1 from coin_ledger where user_id = :A and reason = 'author_bonus' and report_id = (select id from a4 where k='p')));

-- ===== Ātrums nav zināms (GPS stāvot bieži nedod ātrumu) — der =====
set role authenticated; select pg_temp.as_(:C);
select report_pass((select id from a4 where k='p'), 56.70, 23.6980, 92, 40, 8);
select pg_temp.ok('ātrums null → pieņemts', (report_confirm((select id from a4 where k='p'), 'no', null, null, null, null)->>'coins')::int = 10);

-- ===== Par vēlu (> 60 min pēc garāmbraukšanas) =====
select pg_temp.as_(:D);
select report_pass((select id from a4 where k='p'), 56.70, 23.6970, 90, 60, 10);
reset role;
update report_passes set passed_at = now() - interval '61 minutes' where user_id = :D;
set role authenticated; select pg_temp.as_(:D);
select pg_temp.err('61 min pēc garāmbraukšanas — par vēlu', format($q$select report_confirm(%L, 'yes', null, null, null, 0)$q$, (select id from a4 where k='p')), 'too_late');
reset role;
update report_passes set passed_at = now() - interval '59 minutes' where user_id = :D;
set role authenticated; select pg_temp.as_(:D);
select pg_temp.ok('59 min — vēl der', (report_confirm((select id from a4 where k='p'), 'yes', null, null, null, 0)->>'coins')::int = 10);

-- ===== „JĀ” pagarina no garāmbraukšanas brīža, nevis no atbildes =====
select pg_temp.as_(:E);
select report_pass((select id from a4 where k='j'), 56.80, 23.8967, 90, 50, 10);
reset role;
update reports set created_at = now() - interval '20 minutes', expires_at = now() + interval '2 minutes' where id = (select id from a4 where k='j');
update report_passes set passed_at = now() - interval '30 minutes' where user_id = :E;
set role authenticated; select pg_temp.as_(:E);
select report_confirm((select id from a4 where k='j'), 'yes', null, null, null, 0);
reset role;
select pg_temp.ok('JĀ: avārija (60 min) dzīvo līdz garāmbraukšana + 60 min (= tagad + 30), nevis tagad + 60',
  (select abs(extract(epoch from expires_at - (now() + interval '30 minutes'))) < 60 from reports where id = (select id from a4 where k='j')));

-- ===== Testa režīms — bez monētām =====
set role authenticated; select pg_temp.as_(:M);
select report_pass((select id from a4 where k='j'), 56.80, 23.8967, 90, 50, 10, true);
select pg_temp.ok('testa režīms: atbilde pieņemta, 0 monētu', (report_confirm((select id from a4 where k='j'), 'no', null, null, null, 0, null, true)->>'coins')::int = 0);

-- ===== Vecas atzīmes (> 2 h) tiek izdzēstas =====
reset role;
insert into report_passes (report_id, user_id, passed_at) values ((select id from a4 where k='p'), :M, now() - interval '3 hours');
set role authenticated; select pg_temp.as_(:M);
select pg_temp.as_(:C);
select report_pass((select id from a4 where k='j'), 56.80, 23.8967, 90, 50, 10, true);   -- jebkura garāmbraukšana iztīra vecās
reset role;
select pg_temp.ok('atzīmes > 2 h izdzēstas', not exists (select 1 from report_passes where passed_at < now() - interval '2 hours'));

-- ===== GPS lēciens garāmbraucot — aizdomas, atzīme netiek ierakstīta =====
delete from report_votes where user_id = :D;
update user_wallet set last_lat = 57.70, last_lng = 26.50, last_fix_at = now() - interval '1 minute' where user_id = :D;
set role authenticated; select pg_temp.as_(:D);
select pg_temp.ok('GPS lēciens → gps_suspect', (report_pass((select id from a4 where k='p'), 56.70, 23.6967, 90, 50, 10)->>'error') = 'gps_suspect');
reset role;
select pg_temp.ok('… atzīme nav ierakstīta', not exists (select 1 from report_passes where user_id = :D));

-- ===== Tiesības =====
select pg_temp.ok('anon nevar report_pass', not has_function_privilege('anon', 'public.report_pass(uuid, float8, float8, int, float8, float8, boolean)', 'execute'));
select pg_temp.ok('authenticated var report_pass', has_function_privilege('authenticated', 'public.report_pass(uuid, float8, float8, int, float8, float8, boolean)', 'execute'));
select pg_temp.ok('report_passes tieši nelasa neviens', not has_table_privilege('authenticated', 'public.report_passes', 'select')
  and not has_table_privilege('anon', 'public.report_passes', 'select'));
select pg_temp.ok('report_ask_window_min — tikai iekšēja', not has_function_privilege('authenticated', 'public.report_ask_window_min()', 'execute'));

-- Tīrīšana
delete from reports where user_id = :A;
delete from auth.users where id::text like 'a4000000-%';
