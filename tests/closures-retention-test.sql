-- Scenāriji supabase/account-3-closures-retention.sql (Nr. 66, audits 21.12 Nr. 27, lēmums A). Tikai lokālai datubāzei, NE produkcijai. Atceļ.
\set QUIET 1
reset role;
create or replace function pg_temp.ok(n text, c boolean) returns void language plpgsql as $$ begin raise notice '%: %', case when c then 'PASS' else 'FAIL' end, n; end $$;
begin;
insert into account_closures (acct, requested_at) values
  ('acct_N66old0001', now() - interval '91 days'),
  ('acct_N66edge001', now() - interval '89 days'),
  ('acct_N66new0001', now() - interval '1 day');
create temp table r66 as select cz_cleanup() j;
select pg_temp.ok('Nr. 66: cz_cleanup dzēš account_closures, kas vecāki par 90 dienām', not exists (select 1 from account_closures where acct = 'acct_N66old0001'));
select pg_temp.ok('Nr. 66: jaunākus (89 d., 1 d.) atstāj — īpašniekam vēl jāaizver', (select count(*) from account_closures where acct in ('acct_N66edge001', 'acct_N66new0001')) = 2);
select pg_temp.ok('Nr. 66: skaits tīrīšanas žurnālā (deleted.account_closures), bez kļūdām',
  (select (j->'deleted'->>'account_closures')::int >= 1 and (j->>'ok')::boolean from r66));
select pg_temp.ok('Nr. 66: pārējie soļi kā agrāk (report_passes, presence_viewers, stripe_events, ride_expire)',
  (select j->'deleted' ?& array['reports', 'report_passes', 'traffic_samples', 'presence_viewers', 'stripe_events', 'rides_expired'] from r66));
select pg_temp.ok('Nr. 66: tiesības — cz_cleanup tieši neizsauc anon / authenticated',
  not has_function_privilege('anon', 'public.cz_cleanup()', 'execute') and not has_function_privilege('authenticated', 'public.cz_cleanup()', 'execute'));
rollback;
