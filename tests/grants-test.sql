-- Scenario test for supabase/grants-1-tables.sql (audit 2, B24): the app's roles have only the table rights the app
-- really uses. Local copy only — never against production. One transaction, rolled back. Prints PASS / FAIL.
\set QUIET 1
reset role;
create or replace function pg_temp.ok(n text, c boolean) returns void language plpgsql as $$ begin raise notice '%: %', case when c then 'PASS' else 'FAIL' end, n; end $$;
-- Runs sql as role r (with user u); returns the error text or null
create or replace function pg_temp.ex(u uuid, sql text, r text default 'authenticated') returns text language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(u::text, ''), true);
  execute 'set local role ' || r;
  begin execute sql; exception when others then reset role; return sqlerrm; end;
  reset role; return null;
end $$;
-- "permission denied" = refused by table rights (not by RLS / checks / triggers)
create or replace function pg_temp.denied(e text) returns boolean language sql as $$ select coalesce(e ~ 'permission denied', false) $$;

-- The whole intended picture: table → actions for authenticated (column UPDATE(status) separately below)
create temp table want(t text, act text);
insert into want values
  ('profiles', 'SELECT'), ('profiles', 'INSERT'), ('profiles', 'UPDATE'),
  ('contacts', 'SELECT'), ('contacts', 'INSERT'), ('contacts', 'UPDATE'),
  ('ride_requests', 'SELECT'), ('ride_requests', 'INSERT'),
  ('ride_offers', 'SELECT'), ('ride_offers', 'INSERT'),
  ('ride_messages', 'SELECT'), ('ride_messages', 'INSERT'),
  ('ride_ratings', 'SELECT'), ('ride_ratings', 'INSERT'),
  ('user_reports', 'INSERT'),
  ('user_consents', 'SELECT'), ('user_consents', 'INSERT'),
  ('driver_accounts', 'SELECT'), ('driver_accounts', 'DELETE'),
  ('ride_payments', 'SELECT');
create temp table have as
  select c.relname::text t, r::text r, a::text act from pg_class c, unnest(array['anon', 'authenticated']) r,
    unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) a
  where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and has_table_privilege(r, c.oid, a);

-- ---------- Static picture ----------
select pg_temp.ok('B24: anon (no account) has no table rights at all in public',
  not exists (select 1 from have where r = 'anon'));
select pg_temp.ok('B24: anon has no column rights either',
  not exists (select 1 from pg_attribute a join pg_class c on c.oid = a.attrelid, aclexplode(a.attacl) x
              where c.relnamespace = 'public'::regnamespace and x.grantee = 'anon'::regrole));
select pg_temp.ok('B24: nobody in the app can TRUNCATE (it ignores RLS), REFERENCES or TRIGGER any table',
  not exists (select 1 from have where act in ('TRUNCATE', 'REFERENCES', 'TRIGGER')));
select pg_temp.ok('B24: authenticated has exactly the intended table rights (nothing more)',
  not exists (select 1 from have h where r = 'authenticated' and not exists (select 1 from want w where w.t = h.t and w.act = h.act)));
select pg_temp.ok('B24: authenticated has every intended table right (nothing the app uses is missing)',
  not exists (select 1 from want w where not exists (select 1 from have h where h.r = 'authenticated' and h.t = w.t and h.act = w.act)));
select pg_temp.ok('B24: column rights — only UPDATE(status) on ride_offers and ride_requests (A01 kept)',
  (select array_agg(c.relname || '.' || a.attname || ':' || x.privilege_type order by c.relname, a.attname, x.privilege_type)
     from pg_attribute a join pg_class c on c.oid = a.attrelid, aclexplode(a.attacl) x
     where c.relnamespace = 'public'::regnamespace and x.grantee = 'authenticated'::regrole)
  = array['ride_offers.status:UPDATE', 'ride_requests.status:UPDATE']);
select pg_temp.ok('B24: tables used only through functions — no rights for the app',
  not exists (select 1 from have where t in ('user_wallet', 'coin_ledger', 'reports', 'report_votes', 'report_types', 'radar_signs',
    'user_presence', 'traffic_samples', 'traffic_quota', 'skins', 'user_skins', 'stat_daily', 'stat_meta', 'user_stat_counters',
    'app_admins', 'app_admin_pending', 'account_aliases', 'account_closures', 'account_transfers', 'client_errors', 'stripe_events',
    'presence_viewers', 'radar_votes', 'cz_migrations', 'cz_cleanup_runs')));
select pg_temp.ok('B24: service_role (server functions) keeps its rights',
  has_table_privilege('service_role', 'public.ride_payments', 'select, insert, update')
  and has_table_privilege('service_role', 'public.stripe_events', 'insert'));
select pg_temp.ok('B24: RLS stays on for every table (rights are an extra layer, not a replacement)',
  not exists (select 1 from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and not c.relrowsecurity));

begin;
-- ---------- New tables get no app rights automatically ----------
create table public.b24_probe (id int);
select pg_temp.ok('B24: a NEW table (created by the owner) gets no anon / authenticated rights by default',
  not has_table_privilege('anon', 'public.b24_probe', 'select, insert, update, delete, truncate')
  and not has_table_privilege('authenticated', 'public.b24_probe', 'select, insert, update, delete, truncate')
  and has_table_privilege('service_role', 'public.b24_probe', 'select'));
drop table public.b24_probe;

-- ---------- Behaviour: what the app does still works, the rest is refused by rights ----------
insert into auth.users (id) values ('b2400000-0000-0000-0000-00000000000a'), ('b2400000-0000-0000-0000-00000000000b');
create temp table e(n text, err text);
insert into e select 'profile upsert', pg_temp.ex('b2400000-0000-0000-0000-00000000000a',
  $s$insert into profiles (id, name) values ('b2400000-0000-0000-0000-00000000000a', 'Pasažieris') on conflict (id) do update set name = excluded.name$s$);
insert into e select 'profile upsert 2', pg_temp.ex('b2400000-0000-0000-0000-00000000000a',
  $s$insert into profiles (id, name) values ('b2400000-0000-0000-0000-00000000000a', 'Pasažieris 2') on conflict (id) do update set name = excluded.name$s$);
insert into e select 'driver profile', pg_temp.ex('b2400000-0000-0000-0000-00000000000b',
  $s$insert into profiles (id, name, car) values ('b2400000-0000-0000-0000-00000000000b', 'Šoferis', 'Zils Golf')$s$);
insert into e select 'contacts upsert', pg_temp.ex('b2400000-0000-0000-0000-00000000000a',
  $s$insert into contacts (id, phone) values ('b2400000-0000-0000-0000-00000000000a', '+37120000024') on conflict (id) do update set phone = excluded.phone$s$);
insert into e select 'request', pg_temp.ex('b2400000-0000-0000-0000-00000000000a',
  $s$insert into ride_requests (id, user_id, from_lat, from_lng, from_name, to_lat, to_lng, to_name, depart_at)
     values ('b2400000-0000-0000-0000-0000000000aa', 'b2400000-0000-0000-0000-00000000000a', 56.95, 24.1, 'Rīga', 56.65, 23.72, 'Jelgava', now() + interval '1 hour')$s$);
insert into e select 'offer', pg_temp.ex('b2400000-0000-0000-0000-00000000000b',
  $s$insert into ride_offers (id, request_id, driver_id, status, note) values
     ('b2400000-0000-0000-0000-0000000000bb', 'b2400000-0000-0000-0000-0000000000aa', 'b2400000-0000-0000-0000-00000000000b', 'pending', 'Varu')$s$);
insert into e select 'read offers with embedded request + profile (PostgREST embed)', pg_temp.ex('b2400000-0000-0000-0000-00000000000a',
  $s$select o.id, r.user_id, p.name from ride_offers o join ride_requests r on r.id = o.request_id left join profiles p on p.id = o.driver_id$s$);
insert into e select 'accept (ride_offer_accept)', pg_temp.ex('b2400000-0000-0000-0000-00000000000a',
  $s$select ride_offer_accept('b2400000-0000-0000-0000-0000000000bb')$s$);
insert into e select 'message', pg_temp.ex('b2400000-0000-0000-0000-00000000000b',
  $s$insert into ride_messages (offer_id, sender, body) values ('b2400000-0000-0000-0000-0000000000bb', 'b2400000-0000-0000-0000-00000000000b', 'Būšu 5 min')$s$);
insert into e select 'read messages', pg_temp.ex('b2400000-0000-0000-0000-00000000000a', $s$select * from ride_messages$s$);
insert into e select 'consent', pg_temp.ex('b2400000-0000-0000-0000-00000000000a',
  $s$insert into user_consents (kind, version, accepted) values ('terms', '2026-11-08b', true)$s$);
insert into e select 'read consents', pg_temp.ex('b2400000-0000-0000-0000-00000000000a', $s$select * from user_consents$s$);
insert into e select 'driver cancels (table update, status only)', pg_temp.ex('b2400000-0000-0000-0000-00000000000b',
  $s$update ride_offers set status = 'cancelled' where id = 'b2400000-0000-0000-0000-0000000000bb'$s$);
insert into e select 'user report', pg_temp.ex('b2400000-0000-0000-0000-00000000000a',
  $s$insert into user_reports (offer_id, reported_id, reason) values ('b2400000-0000-0000-0000-0000000000bb', 'b2400000-0000-0000-0000-00000000000b', 'other')$s$);
insert into e select 'read payments', pg_temp.ex('b2400000-0000-0000-0000-00000000000a', $s$select * from ride_payments$s$);
insert into e select 'read / delete own driver account', pg_temp.ex('b2400000-0000-0000-0000-00000000000b',
  $s$select * from driver_accounts; delete from driver_accounts where user_id = auth.uid()$s$);
insert into e select 'cancel request (status only)', pg_temp.ex('b2400000-0000-0000-0000-00000000000a',
  $s$update ride_requests set status = status where id = 'b2400000-0000-0000-0000-0000000000aa'$s$);
select pg_temp.ok('B24: the app flow (profile, phone, request, offer, embed, accept, chat, consent, cancel, report, payments, driver account) — no errors',
  not exists (select 1 from e where err is not null));
select pg_temp.ok('B24: … and the rows really exist (writes went through)',
  exists (select 1 from ride_offers where id = 'b2400000-0000-0000-0000-0000000000bb' and status = 'cancelled' and was_accepted)
  and exists (select 1 from user_reports where reporter_id = 'b2400000-0000-0000-0000-00000000000a')
  and exists (select 1 from ride_messages where offer_id = 'b2400000-0000-0000-0000-0000000000bb')
  and (select name from profiles where id = 'b2400000-0000-0000-0000-00000000000a') = 'Pasažieris 2'
  and exists (select 1 from user_consents where user_id = 'b2400000-0000-0000-0000-00000000000a'));

select pg_temp.ok('B24: authenticated cannot read the wallet / coin ledger / presence / admins directly',
  pg_temp.denied(pg_temp.ex('b2400000-0000-0000-0000-00000000000a', $s$select * from user_wallet$s$))
  and pg_temp.denied(pg_temp.ex('b2400000-0000-0000-0000-00000000000a', $s$select * from coin_ledger$s$))
  and pg_temp.denied(pg_temp.ex('b2400000-0000-0000-0000-00000000000a', $s$select * from user_presence$s$))
  and pg_temp.denied(pg_temp.ex('b2400000-0000-0000-0000-00000000000a', $s$select * from app_admins$s$)));
select pg_temp.ok('B24: authenticated cannot write reports / votes / wallet directly (only through functions)',
  pg_temp.denied(pg_temp.ex('b2400000-0000-0000-0000-00000000000a', $s$insert into reports (type, lat, lng) values ('police', 56.9, 24.1)$s$))
  and pg_temp.denied(pg_temp.ex('b2400000-0000-0000-0000-00000000000a', $s$delete from report_votes$s$))
  and pg_temp.denied(pg_temp.ex('b2400000-0000-0000-0000-00000000000a', $s$update user_wallet set balance = 999999$s$)));
select pg_temp.ok('B24: TRUNCATE refused everywhere (it would ignore RLS)',
  pg_temp.denied(pg_temp.ex('b2400000-0000-0000-0000-00000000000a', $s$truncate ride_messages$s$))
  and pg_temp.denied(pg_temp.ex('b2400000-0000-0000-0000-00000000000a', $s$truncate profiles cascade$s$))
  and pg_temp.denied(pg_temp.ex(null, $s$truncate reports cascade$s$, 'anon')));
select pg_temp.ok('B24: ride_payments — the app cannot insert / update / delete (only ride-pay / webhook functions write)',
  pg_temp.denied(pg_temp.ex('b2400000-0000-0000-0000-00000000000a', $s$insert into ride_payments (offer_id, session_id) values ('b2400000-0000-0000-0000-0000000000bb', 'cs_test_x')$s$))
  and pg_temp.denied(pg_temp.ex('b2400000-0000-0000-0000-00000000000a', $s$update ride_payments set status = 'paid'$s$))
  and pg_temp.denied(pg_temp.ex('b2400000-0000-0000-0000-00000000000a', $s$delete from ride_payments$s$)));
select pg_temp.ok('B24: nobody deletes ride rows / messages / ratings / consents directly',
  pg_temp.denied(pg_temp.ex('b2400000-0000-0000-0000-00000000000a', $s$delete from ride_requests$s$))
  and pg_temp.denied(pg_temp.ex('b2400000-0000-0000-0000-00000000000b', $s$delete from ride_offers$s$))
  and pg_temp.denied(pg_temp.ex('b2400000-0000-0000-0000-00000000000a', $s$delete from ride_messages$s$))
  and pg_temp.denied(pg_temp.ex('b2400000-0000-0000-0000-00000000000a', $s$delete from user_consents$s$))
  and pg_temp.denied(pg_temp.ex('b2400000-0000-0000-0000-00000000000a', $s$update user_consents set accepted = false$s$)));
select pg_temp.ok('B24: A01 still holds — only status may be changed on offers / requests',
  pg_temp.denied(pg_temp.ex('b2400000-0000-0000-0000-00000000000b', $s$update ride_offers set price_cents = 1 where id = 'b2400000-0000-0000-0000-0000000000bb'$s$))
  and pg_temp.denied(pg_temp.ex('b2400000-0000-0000-0000-00000000000a', $s$update ride_requests set from_lat = 0 where id = 'b2400000-0000-0000-0000-0000000000aa'$s$)));
select pg_temp.ok('B24: anon (no account) cannot read anything directly — not even profiles or offers',
  pg_temp.denied(pg_temp.ex(null, $s$select * from profiles$s$, 'anon'))
  and pg_temp.denied(pg_temp.ex(null, $s$select * from ride_requests$s$, 'anon'))
  and pg_temp.denied(pg_temp.ex(null, $s$select * from reports$s$, 'anon')));
select pg_temp.ok('B24: what anon needs still works — through functions (report list, helpers count)',
  pg_temp.ex(null, $s$select report_list(56.9, 24.0, 57.0, 24.2)$s$, 'anon') is null
  and pg_temp.ex(null, $s$select traffic_helpers()$s$, 'anon') is null);
select pg_temp.ok('B24: functions with an account still work (wallet, reports, stats)',
  pg_temp.ex('b2400000-0000-0000-0000-00000000000a', $s$select my_stats()$s$) is null
  and not pg_temp.denied(pg_temp.ex('b2400000-0000-0000-0000-00000000000a', $s$select report_create('police', 56.95, 24.1, null, null)$s$)));
rollback;
