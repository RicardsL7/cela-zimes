-- Scenāriji supabase/reports-4-coin-guard.sql (Nr. 51, audits A6): monētas tikai veciem kontiem, kontu pāru limits,
-- jauna konta „JĀ” neskaitās, īsi GPS lēcieni. Tikai lokālai datubāzei, NE produkcijai.
-- Lietotāji: A — vecs autors, Y — jauns autors, B — vecs braucējs, N — jauns braucējs (2 dienas).
\set ON_ERROR_STOP 0
\set QUIET 1
reset role;
insert into auth.users (id, is_anonymous, created_at) values
 ('a6000000-0000-0000-0000-00000000000a', true, now() - interval '30 days'),
 ('a6000000-0000-0000-0000-0000000000a1', true, now() - interval '1 day'),
 ('a6000000-0000-0000-0000-00000000000b', true, now() - interval '30 days'),
 ('a6000000-0000-0000-0000-00000000000c', true, now() - interval '2 days')
on conflict do nothing;
create or replace function pg_temp.as_(u text) returns void language plpgsql as $$ begin perform set_config('request.jwt.claim.sub', coalesce(u, ''), false); end $$;
create or replace function pg_temp.ok(n text, c boolean) returns void language plpgsql as $$ begin raise notice '%: %', case when c then 'PASS' else 'FAIL' end, n; end $$;
create temp table a6 (k text primary key, id uuid);
create temp table a6r (k text primary key, j jsonb);
grant all on a6, a6r to authenticated;
\set A '''a6000000-0000-0000-0000-00000000000a'''
\set Y '''a6000000-0000-0000-0000-0000000000a1'''
\set B '''a6000000-0000-0000-0000-00000000000b'''
\set N '''a6000000-0000-0000-0000-00000000000c'''

-- Ziņojumi (policija, uz austrumiem): A — p1..p4 ik ~3 km, Y — y1. Braucējs garām ~200 m pirms ziņojuma (lng − 0,0033).
set role authenticated; select pg_temp.as_(:A);
insert into a6 select 'p' || i, (report_create('police', 56.60, 23.40 + i * 0.05, 90)->>'id')::uuid from generate_series(1, 4) i;
select pg_temp.as_(:Y);
insert into a6 select 'y1', (report_create('police', 56.65, 23.40, 90)->>'id')::uuid;
reset role;
select pg_temp.ok('A6: sagatavots — 5 ziņojumi', (select count(*) from a6 where id is not null) = 5);

-- Garāmbraukšana + atbilde stāvot (pirms katras garāmbraukšanas — pēdējā vieta nodzēsta, lai 3 km starp ziņojumiem nav „lēciens”)
create or replace function pg_temp.pass_answer(u text, k text, lat float8, lng float8, ans text default 'yes') returns jsonb language plpgsql as $$
declare j jsonb;
begin
  update user_wallet set last_fix_at = null where user_id = u::uuid;
  perform set_config('request.jwt.claim.sub', u, false);
  set local role authenticated;
  j := report_pass((select id from a6 where a6.k = pass_answer.k), lat, lng - 0.0033, 90, 50, 10);
  if j ? 'error' then reset role; return j; end if;
  j := report_confirm((select id from a6 where a6.k = pass_answer.k), ans, null, null, null, 0, 10);
  reset role;
  return j;
exception when others then reset role; return jsonb_build_object('exc', sqlerrm);
end $$;

-- ===== Jauns konts (2 dienas): balss saglabāta, bet monētu nav un „JĀ” neskaitās =====
insert into a6r select 'n1', pg_temp.pass_answer(:N, 'p1', 56.60, 23.45);
select pg_temp.ok('A6: jauns konts — 0 monētas, iemesls account_too_new',
  ((select j from a6r where k='n1')->>'coins')::int = 0 and (select j from a6r where k='n1')->>'no_coins' = 'account_too_new');
select pg_temp.ok('A6: jauna konta „JĀ” neskaitās — still_count 0, nav pagarināts, autoram nav bonusa',
  (select still_count = 0 and yes_w = 0 from reports where id = (select id from a6 where k='p1'))
  and (select not counted and vote = 'still' from report_votes where report_id = (select id from a6 where k='p1') and user_id = :N)
  and not exists (select 1 from coin_ledger where user_id = :A and reason = 'author_bonus')
  and not exists (select 1 from coin_ledger where user_id = :N));
insert into a6r select 'n2', pg_temp.pass_answer(:N, 'p2', 56.60, 23.50, 'no');
select pg_temp.ok('A6: jauna konta „NĒ” skaitās kā līdz šim',
  (select gone_count = 1 and no_w > 0 from reports where id = (select id from a6 where k='p2')));

-- ===== Vecs braucējs, jauns autors: braucējam monētas, autoram bonusa nav =====
insert into a6r select 'by', pg_temp.pass_answer(:B, 'y1', 56.65, 23.40);
select pg_temp.ok('A6: vecs braucējs saņem monētas; jaunam autoram bonusa nav',
  ((select j from a6r where k='by')->>'coins')::int > 0 and not exists (select 1 from coin_ledger where user_id = :Y)
  and (select still_count = 1 from reports where id = (select id from a6 where k='y1')));

-- ===== Kontu pāris B → A: ≤ 3 reizes 7 dienās =====
insert into a6r select 'b' || i, pg_temp.pass_answer(:B, 'p' || i, 56.60, 23.40 + i * 0.05) from generate_series(1, 4) i;
select pg_temp.ok('A6: pāris — 3 reizes monētas un autora bonuss',
  (select count(*) from a6r where k in ('b1', 'b2', 'b3') and (j->>'coins')::int > 0) = 3
  and (select count(*) from coin_ledger where user_id = :A and reason = 'author_bonus') = 3);
select pg_temp.ok('A6: 4. reize — 0 monētas (pair_limit), autoram bonusa nav; balss skaitās',
  ((select j from a6r where k='b4')->>'coins')::int = 0 and (select j from a6r where k='b4')->>'no_coins' = 'pair_limit'
  and (select count(*) from coin_ledger where user_id = :A and reason = 'author_bonus') = 3
  and (select still_count = 1 from reports where id = (select id from a6 where k='p4')));
select pg_temp.ok('A6: pāru tabulā — tikai atbildētājs, autors, ziņojums, laiks (bez vietas)',
  (select count(*) from report_coin_pairs where voter_id = :B and author_id = :A) = 3
  and not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'report_coin_pairs' and column_name in ('lat', 'lng')));
update report_coin_pairs set at = now() - interval '8 days' where voter_id = :B and author_id = :A;
insert into a6r select 'cl', to_jsonb(public.cz_report_pairs_cleanup());
select pg_temp.ok('A6: pēc 7 dienām pāris atkal drīkst; nakts tīrīšana dzēš vecos', (select j from a6r where k='cl')::int = 3
  and not exists (select 1 from report_coin_pairs where voter_id = :B and author_id = :A)
  and exists (select 1 from cron.job where jobname = 'cz-report-pairs'));

-- ===== Īsi GPS lēcieni (viltots GPS ziņojumiem ik 333 m) =====
set role authenticated; select pg_temp.as_(:A);
insert into a6 select 'q1', (report_create('police', 56.62, 23.60, 90)->>'id')::uuid;
insert into a6 select 'q2', (report_create('police', 56.62, 23.6055, 90)->>'id')::uuid;
reset role;
update user_wallet set last_fix_at = null where user_id = :B;
set role authenticated; select pg_temp.as_(:B);
insert into a6r select 'q1', report_pass((select id from a6 where k='q1'), 56.62, 23.5967, 90, 50, 10);
insert into a6r select 'q2', report_pass((select id from a6 where k='q2'), 56.62, 23.6022, 90, 50, 10);
reset role;
select pg_temp.ok('A6: lēciens ~340 m vienā sekundē — gps_suspect (agrāk pieņēma, ja < 1 km)',
  ((select j from a6r where k='q1')->>'ok')::boolean and (select j from a6r where k='q2')->>'error' = 'gps_suspect'
  and not exists (select 1 from report_passes where user_id = :B and report_id = (select id from a6 where k='q2')));

-- ===== Tiesības, robežas, konta dzēšana =====
select pg_temp.ok('A6: lietotne pāru tabulu neredz; palīgfunkcijas izsaukt nevar',
  not has_table_privilege('authenticated', 'public.report_coin_pairs', 'select') and not has_table_privilege('anon', 'public.report_coin_pairs', 'select')
  and not has_function_privilege('authenticated', 'public.report_account_old(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'public.cz_report_pairs_cleanup()', 'execute'));
select pg_temp.ok('A6: robežas — 7 dienas, 3 reizes / 7 dienās, lēciens > 300 m',
  public.report_coin_min_account_days() = 7 and public.report_pair_max() = 3 and public.report_pair_days() = 7 and public.report_jump_min_m() = 300);
insert into report_coin_pairs (voter_id, author_id) values (:N, :A);
delete from auth.users where id = :N;
select pg_temp.ok('A6: konta dzēšana — pāri dzēsti', not exists (select 1 from report_coin_pairs where voter_id = :N));

-- Uzkopšana
delete from reports where id in (select id from a6);
delete from auth.users where id in (:A, :Y, :B);
