-- Scenāriji supabase/user-reports-2-retention.sql (Nr. 57, K5): ziņojumi par citu dalībnieku — 1 gads pēc izskatīšanas.
-- Tikai lokālai datubāzei, NE produkcijai. Viena transakcija, atceļ.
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
begin;
alter table public.user_reports disable trigger user;
insert into auth.users (id) values ('c5700000-0000-0000-0000-00000000000a'), ('c5700000-0000-0000-0000-00000000000b'),
  ('c5700000-0000-0000-0000-00000000000c');
insert into app_admins (user_id) values ('c5700000-0000-0000-0000-00000000000a');
insert into public.user_reports (reporter_id, reported_id, reason, details, status, reviewed_at, created_at) values
  ('c5700000-0000-0000-0000-00000000000b', 'c5700000-0000-0000-0000-00000000000c', 'no_show', 'vecs izskatīts', 'closed', now() - interval '366 days', now() - interval '400 days'),
  ('c5700000-0000-0000-0000-00000000000b', 'c5700000-0000-0000-0000-00000000000c', 'behaviour', 'svaigi izskatīts', 'reviewed', now() - interval '100 days', now() - interval '400 days'),
  ('c5700000-0000-0000-0000-00000000000b', 'c5700000-0000-0000-0000-00000000000c', 'other', 'neizskatīts vecs', 'new', null, now() - interval '800 days');
alter table public.user_reports enable trigger user;
create temp table c1 as select public.cz_user_reports_cleanup() as n;
select pg_temp.ok('K5: tīrīšana dzēš tikai izskatītos pirms > 1 gada', (select n from c1) = 1
  and not exists (select 1 from public.user_reports where details = 'vecs izskatīts')
  and exists (select 1 from public.user_reports where details = 'svaigi izskatīts')
  and exists (select 1 from public.user_reports where details = 'neizskatīts vecs'));
create temp table ids as select id, details from public.user_reports;
grant select on ids to authenticated;
create temp table r1 as select pg_temp.ex('c5700000-0000-0000-0000-00000000000a',
  $s$select admin_user_report_set((select id from ids where details = 'neizskatīts vecs'), 'reviewed')$s$) as err;
select pg_temp.ok('K5: izskatot — reviewed_at = tagad (glabāsies 1 gadu no izskatīšanas)', (select err is null from r1)
  and (select status = 'reviewed' and reviewed_at > now() - interval '1 minute' from public.user_reports where details = 'neizskatīts vecs'));
create temp table r2 as select pg_temp.ex('c5700000-0000-0000-0000-00000000000a',
  $s$select admin_user_report_set((select id from ids where details = 'svaigi izskatīts'), 'closed')$s$) as err;
select pg_temp.ok('K5: reviewed → closed — izskatīšanas laiks nemainās', (select err is null from r2)
  and (select reviewed_at < now() - interval '99 days' from public.user_reports where details = 'svaigi izskatīts'));
create temp table r3 as select pg_temp.ex('c5700000-0000-0000-0000-00000000000a',
  $s$select admin_user_report_set((select id from ids where details = 'svaigi izskatīts'), 'new')$s$) as err;
select pg_temp.ok('K5: atpakaļ uz „new” — reviewed_at notīrīts (netiek dzēsts)', (select err is null from r3)
  and (select reviewed_at is null from public.user_reports where details = 'svaigi izskatīts'));
select pg_temp.ok('K5: ne-administrators statusu mainīt nevar',
  pg_temp.ex('c5700000-0000-0000-0000-00000000000b', $s$select admin_user_report_set(1, 'closed')$s$) ~ 'forbidden');
select pg_temp.ok('K5: tīrīšanu un termiņu lietotne izsaukt nevar',
  not has_function_privilege('authenticated', 'public.cz_user_reports_cleanup()', 'execute')
  and not has_function_privilege('anon', 'public.cz_user_reports_cleanup()', 'execute'));
select pg_temp.ok('K5: nakts darbs ieplānots', exists (select 1 from cron.job where jobname = 'cz-user-reports' and command = 'select public.cz_user_reports_cleanup()'));
rollback;
