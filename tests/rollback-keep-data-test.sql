-- Audits 21.12 Nr. 20: atcelšanas skripti datus nedzēš (Nr. 57 reviewed_at, Nr. 58 kind). Tikai lokālai datubāzei.
-- Palaiž run-sql.sh pēc Nr. 58: atceļ 58 un 57, pārbauda, palaiž atkal 57 un 58 (\ir) un pārbauda, ka dati palikuši.
\set QUIET 1
\set ON_ERROR_STOP 1
reset role;
create or replace function pg_temp.ok(n text, c boolean) returns void language plpgsql as $$ begin raise notice '%: %', case when c then 'PASS' else 'FAIL' end, n; end $$;
insert into auth.users (id) values ('a2000000-0000-0000-0000-00000000000a'), ('a2000000-0000-0000-0000-00000000000b') on conflict do nothing;
insert into profiles (id, name) values ('a2000000-0000-0000-0000-00000000000a', 'Ziņotājs A'), ('a2000000-0000-0000-0000-00000000000b', 'Šoferis B') on conflict do nothing;
alter table public.user_reports disable trigger user;
insert into user_reports (reporter_id, reported_id, reason, details, status, reviewed_at) values
  ('a2000000-0000-0000-0000-00000000000a', 'a2000000-0000-0000-0000-00000000000b', 'other', 'nr20-izskatits', 'reviewed', now() - interval '200 days');
alter table public.user_reports enable trigger user;
alter table public.ride_requests disable trigger user;
insert into ride_requests (id, user_id, from_lat, from_lng, to_lat, to_lng, depart_at, kind, status) values
  ('a2000000-0000-0000-0000-0000000000f1', 'a2000000-0000-0000-0000-00000000000a', 56.95, 24.1, 56.97, 24.15, now() + interval '1 hour', 'taxi', 'matched'),
  ('a2000000-0000-0000-0000-0000000000f2', 'a2000000-0000-0000-0000-00000000000a', 56.95, 24.1, 56.97, 24.15, now() + interval '1 hour', 'taxi', 'open');
alter table public.ride_requests enable trigger user;
\ir ../supabase/rollback/rides-22-kind-rollback.sql
\ir ../supabase/rollback/user-reports-2-retention-rollback.sql
select pg_temp.ok('Nr. 20: pēc atcelšanas kolonnas kind un reviewed_at paliek ar vērtībām',
  (select kind from ride_requests where id = 'a2000000-0000-0000-0000-0000000000f1') = 'taxi'
  and (select reviewed_at < now() - interval '199 days' from user_reports where details = 'nr20-izskatits'));
select pg_temp.ok('Nr. 20: atvērtais „Taksis” pieprasījums atcelts (bez Nr. 58 to varētu pieņemt bez licences), saskaņotais — nē',
  (select status from ride_requests where id = 'a2000000-0000-0000-0000-0000000000f2') = 'cancelled'
  and (select status from ride_requests where id = 'a2000000-0000-0000-0000-0000000000f1') = 'matched');
\ir ../supabase/user-reports-2-retention.sql
\ir ../supabase/rides-22-kind.sql
select pg_temp.ok('Nr. 20: atkārtoti palaižot 57 un 58 — izskatīšanas laiks nesākas no jauna, „Taksis” paliek',
  (select reviewed_at < now() - interval '199 days' from user_reports where details = 'nr20-izskatits')
  and (select kind from ride_requests where id = 'a2000000-0000-0000-0000-0000000000f1') = 'taxi');
delete from ride_requests where id in ('a2000000-0000-0000-0000-0000000000f1', 'a2000000-0000-0000-0000-0000000000f2');
delete from user_reports where details = 'nr20-izskatits';
