-- Scenāriji supabase/grants-2-anon-exec.sql (Nr. 61, audits 21.12 Nr. 18). Tikai lokālai datubāzei, NE produkcijai.
-- Viena transakcija, atceļ.
\set QUIET 1
reset role;
create or replace function pg_temp.ok(n text, c boolean) returns void language plpgsql as $$ begin raise notice '%: %', case when c then 'PASS' else 'FAIL' end, n; end $$;
create or replace function pg_temp.err(u uuid, r text, q text) returns text language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(u::text, ''), true);
  execute 'set local role ' || r;
  begin execute q; exception when others then reset role; return sqlerrm; end;
  reset role; return null;
end $$;
begin;
-- 1) Bez konta (anon): tikai kontiem paredzētās funkcijas — nē; publiskās — kā līdz šim
select pg_temp.ok('Nr. 61: anon nevar izpildīt RLS palīgus, trigeru funkcijas, ride_driver_acct(_srv)',
  not exists (select 1 from unnest(array['public.is_request_owner(uuid)', 'public.request_is_open(uuid)', 'public.has_offer_on(uuid)',
    'public.matched_with(uuid)', 'public.is_offer_party(uuid)', 'public.limit_messages()', 'public.limit_open_requests()',
    'public.reopen_on_cancel()', 'public.ride_rating_fill()', 'public.user_report_fill()', 'public.ride_driver_acct(uuid)',
    'public.ride_driver_acct_srv(uuid, uuid)']) f where has_function_privilege('anon', f, 'execute')));
select pg_temp.ok('Nr. 61 (pārskats): neviena trigeru funkcija nav izpildāma anon / authenticated',
  not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.prorettype = 'trigger'::regtype
    and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))));
select pg_temp.ok('Nr. 61: publiskās funkcijas anon — kā līdz šim',
  (select bool_and(has_function_privilege('anon', f, 'execute')) from unnest(array['public.report_list(double precision, double precision, double precision, double precision)',
    'public.radar_list_area(double precision, double precision, double precision, double precision)', 'public.traffic_now(double precision, double precision, double precision, double precision)',
    'public.shop_get(text, double precision, double precision)', 'public.sign_check_list(double precision, double precision, double precision, double precision)',
    'public.fare_tariff()', 'public.client_error(jsonb)', 'public.report_types_list()', 'public.skins_list()', 'public.cz_health()']) f));
select pg_temp.ok('Nr. 61: RLS palīgi kontiem — joprojām (politikas strādā)',
  (select bool_and(has_function_privilege('authenticated', f, 'execute')) from unnest(array['public.is_request_owner(uuid)', 'public.request_is_open(uuid)',
    'public.has_offer_on(uuid)', 'public.matched_with(uuid)', 'public.is_offer_party(uuid)']) f));
-- 2) Šofera Stripe konts: pasažieris tieši caur REST nevar; serveris (service_role) — tikai pasažierim savam braucienam
insert into auth.users (id) values ('a6100000-0000-0000-0000-00000000000a'), ('a6100000-0000-0000-0000-00000000000b'), ('a6100000-0000-0000-0000-00000000000d') on conflict do nothing;
insert into profiles (id, name) values ('a6100000-0000-0000-0000-00000000000a', 'Pasažieris A'), ('a6100000-0000-0000-0000-00000000000b', 'Šoferis B'), ('a6100000-0000-0000-0000-00000000000d', 'Svešais D') on conflict do nothing;
insert into ride_requests (id, user_id, from_lat, from_lng, to_lat, to_lng, depart_at) values
  ('61111111-0000-0000-0000-000000000001', 'a6100000-0000-0000-0000-00000000000a', 56.95, 24.10, 56.97, 24.15, now() + interval '1 hour');
insert into ride_offers (id, request_id, driver_id, eta_min) values ('62222222-0000-0000-0000-00000000000b', '61111111-0000-0000-0000-000000000001', 'a6100000-0000-0000-0000-00000000000b', 5);
update ride_offers set status = 'accepted' where id = '62222222-0000-0000-0000-00000000000b';
insert into driver_accounts (user_id, acct) values ('a6100000-0000-0000-0000-00000000000b', 'acct_TEST1234567890');
select pg_temp.ok('Nr. 61: pasažieris pats ride_driver_acct — permission denied (agrāk atdeva acct_…)',
  pg_temp.err('a6100000-0000-0000-0000-00000000000a', 'authenticated', $q$select ride_driver_acct('62222222-0000-0000-0000-00000000000b')$q$) like '%permission denied%');
select pg_temp.ok('Nr. 61: pasažieris ride_driver_acct_srv — permission denied',
  pg_temp.err('a6100000-0000-0000-0000-00000000000a', 'authenticated', $q$select ride_driver_acct_srv('62222222-0000-0000-0000-00000000000b', 'a6100000-0000-0000-0000-00000000000a')$q$) like '%permission denied%');
set local role service_role;
select pg_temp.ok('Nr. 61: serveris — pasažierim acct, svešam null',
  ride_driver_acct_srv('62222222-0000-0000-0000-00000000000b', 'a6100000-0000-0000-0000-00000000000a') = 'acct_TEST1234567890'
  and ride_driver_acct_srv('62222222-0000-0000-0000-00000000000b', 'a6100000-0000-0000-0000-00000000000d') is null);
reset role;
rollback;
