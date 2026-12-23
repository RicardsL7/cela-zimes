-- Scenāriji supabase/reports-6-passes-cleanup.sql (Nr. 59, audits 21.12 Nr. 8): garāmbraukšanas atzīmes ≤ 2 h.
-- Tikai lokālai datubāzei, NE produkcijai. Viena transakcija, atceļ.
\set QUIET 1
reset role;
create or replace function pg_temp.ok(n text, c boolean) returns void language plpgsql as $$ begin raise notice '%: %', case when c then 'PASS' else 'FAIL' end, n; end $$;
begin;
insert into auth.users (id, is_anonymous) values ('a5900000-0000-0000-0000-00000000000a', true), ('a5900000-0000-0000-0000-00000000000b', true),
  ('a5900000-0000-0000-0000-00000000000c', true) on conflict do nothing;
select set_config('request.jwt.claim.sub', 'a5900000-0000-0000-0000-00000000000a', true);
set local role authenticated;
create temp table p59 as select (report_create('pothole', 56.71, 23.71, 90)->>'id')::uuid as id;
reset role;
insert into report_passes (report_id, user_id, passed_at, speed_kmh, heading) values
  ((select id from p59), 'a5900000-0000-0000-0000-00000000000b', now() - interval '2 hours 1 minute', 50, 90),
  ((select id from p59), 'a5900000-0000-0000-0000-00000000000c', now() - interval '1 hour 59 minutes', 50, 90);
-- Ziņojums vēl derīgs (bedre — dienas), tātad kaskāde atzīmi nedzēstu; agrāk to darīja tikai nākamais report_pass
create temp table r59 as select public.cz_cleanup() as r;
select pg_temp.ok('Nr. 59: cz_cleanup dzēš atzīmi > 2 h, atstāj < 2 h',
  not exists (select 1 from report_passes where user_id = 'a5900000-0000-0000-0000-00000000000b')
  and exists (select 1 from report_passes where user_id = 'a5900000-0000-0000-0000-00000000000c')
  and exists (select 1 from reports where id = (select id from p59)));
select pg_temp.ok('Nr. 59: tīrīšanas rezultātā redzams report_passes = 1, bez kļūdām',
  (select (r->'deleted'->>'report_passes')::int = 1 and (r->>'ok')::boolean from r59));
select pg_temp.ok('Nr. 59: pārējās tīrīšanas tās pašas (reports, presence_viewers, rides_expired)',
  (select r->'deleted' ?& array['reports', 'traffic_samples', 'user_presence', 'presence_viewers', 'stripe_events', 'rides_expired'] from r59));
select pg_temp.ok('Nr. 59: lietotne cz_cleanup izsaukt nevar',
  not has_function_privilege('anon', 'public.cz_cleanup()', 'execute') and not has_function_privilege('authenticated', 'public.cz_cleanup()', 'execute'));
rollback;
