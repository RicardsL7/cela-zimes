-- Scenario test for tools/anon-cleanup-check.sql (audit Z9). Local copy only — never against production.
-- One transaction, rolled back. Prints PASS / FAIL. The check must match what cz_anon_cleanup() really deletes.
\set QUIET 1
-- the check file as one statement (psql variable), so its result can be stored in a temp table
\set chk `cat tools/anon-cleanup-check.sql`
reset role;
create or replace function pg_temp.ok(n text, c boolean) returns void language plpgsql as $$ begin raise notice '%: %', case when c then 'PASS' else 'FAIL' end, n; end $$;

begin;
delete from public.cz_cleanup_runs;
-- A1 anon, idle 200 d → deletable; A2 anon, session refreshed 10 d ago → kept; A3 anon created 20 d ago (first deletion in 160 d);
-- D1 anon with a Stripe driver account → never deleted, not counted; E1 e-mail account → not anonymous
insert into auth.users (id, is_anonymous, email, created_at, last_sign_in_at) values
  ('29000000-0000-0000-0000-0000000000a1', true,  null, now() - interval '200 days', now() - interval '200 days'),
  ('29000000-0000-0000-0000-0000000000a2', true,  null, now() - interval '300 days', now() - interval '300 days'),
  ('29000000-0000-0000-0000-0000000000a3', true,  null, now() - interval '20 days',  now() - interval '20 days'),
  ('29000000-0000-0000-0000-0000000000d1', true,  null, now() - interval '400 days', now() - interval '400 days'),
  ('29000000-0000-0000-0000-0000000000e1', false, 'z9@example.org', now() - interval '400 days', now() - interval '400 days');
insert into auth.sessions (user_id, created_at, updated_at, refreshed_at) values
  ('29000000-0000-0000-0000-0000000000a2', now() - interval '300 days', now() - interval '300 days', (now() - interval '10 days') at time zone 'UTC');
insert into profiles (id, name) values ('29000000-0000-0000-0000-0000000000d1', 'Šoferis Z9');
insert into driver_accounts (user_id, acct) values ('29000000-0000-0000-0000-0000000000d1', 'acct_TESTz9d1');
delete from auth.users a where a.is_anonymous and a.email is null and a.id::text not like '29000000-%';

-- 1) Before any run: the job is scheduled but has never run → problems 9 (no run) shown; A1 deletable now
create temp table c1 as :chk
select pg_temp.ok('Z9: 11 rows, read-only query', (select count(*) from c1) = 11);
select pg_temp.ok('Z9: anonymous accounts 4 (driver included), oldest 400 d',
  (select "vērtība" from c1 where nr = 1) like '% / 4'
  and (select "vērtība" from c1 where nr = 2) = to_char(now() - interval '400 days', 'YYYY-MM-DD'));
select pg_temp.ok('Z9: first possible deletion = A1 (idle 200 d) + 180 d, driver ignored',
  (select "vērtība" from c1 where nr = 3) = to_char(now() - interval '20 days', 'YYYY-MM-DD'));
select pg_temp.ok('Z9: deletable now = 1 (A1)', (select "vērtība" from c1 where nr = 4) = '1');
select pg_temp.ok('Z9: job scheduled → problem 8 = 0', (select "vērtība" from c1 where nr = 8) = '0'
  and (select "vērtība" from c1 where nr = 5) like '23 2 * * *, %');
select pg_temp.ok('Z9: never ran → problem 9 = 1, last run „nav”', (select "vērtība" from c1 where nr = 9) = '1'
  and (select "vērtība" from c1 where nr = 6) = 'nav');
select pg_temp.ok('Z9: A1 idle > 182 d and not deleted → problem 11 = 1', (select "vērtība" from c1 where nr = 11) = '1');

-- 2) After the nightly run: exactly what the check said is deleted; no problems left
create temp table r as select public.cz_anon_cleanup() as j;
create temp table c2 as :chk
select pg_temp.ok('Z9: cleanup deleted exactly the 1 the check counted (A1)', (select (j->>'deleted')::int from r) = 1
  and not exists (select 1 from auth.users where id = '29000000-0000-0000-0000-0000000000a1'));
select pg_temp.ok('Z9: after the run — deletable 0, problems 8–11 all 0',
  (select "vērtība" from c2 where nr = 4) = '0'
  and (select count(*) from c2 where nr between 8 and 11 and "vērtība" = '0') = 4);
select pg_temp.ok('Z9: last run and 30-day totals shown', (select "vērtība" from c2 where nr = 6) like '% UTC · ok · dzēsti 1, izlaisti 1'
  and (select "vērtība" from c2 where nr = 7) = '1 / 1 / 1');   -- D1 (šofera konts) — izlaists
select pg_temp.ok('Z9: next possible deletion = A3 + 180 d', (select "vērtība" from c2 where nr = 3) = to_char(now() + interval '160 days', 'YYYY-MM-DD'));

-- 3) Job switched off → problem 8 = 1
update cron.job set active = false where jobname = 'cz-anon-cleanup';
create temp table c3 as :chk
select pg_temp.ok('Z9: job switched off → problem 8 = 1, shown as IZSLĒGTS', (select "vērtība" from c3 where nr = 8) = '1'
  and (select "vērtība" from c3 where nr = 5) like '%IZSLĒGTS');
rollback;
