-- Scenāriji supabase/shop-3-anon-utc.sql (Nr. 62, audits 21.12 Nr. 22). Tikai lokālai datubāzei, NE produkcijai. Atceļ.
\set QUIET 1
reset role;
create or replace function pg_temp.ok(n text, c boolean) returns void language plpgsql as $$ begin raise notice '%: %', case when c then 'PASS' else 'FAIL' end, n; end $$;
create or replace function pg_temp.as_user(u uuid) returns void language sql as $$ select set_config('request.jwt.claim.sub', coalesce(u::text, ''), true) $$;
begin;
insert into auth.users (id, is_anonymous) values ('5b620000-0000-0000-0000-0000000000a1', true);
select pg_temp.as_user(null);
select pg_temp.ok('Nr. 62: bez konta — svešām koordinātām netic (Kiribati, Tokija) → UTC diena',
  (select shop_get(null, 1.87, -157.4) ->> 'tz') = 'UTC' and (select shop_get('Pacific/Kiritimati', 35.68, 139.69) ->> 'tz') = 'UTC'
  and (select (shop_get(null, 1.87, -157.4) ->> 'day')::date) = (now() at time zone 'UTC')::date);
select pg_temp.as_user('5b620000-0000-0000-0000-0000000000a1');
create temp table k62 as select shop_get(null, 35.68, 139.69) ->> 'tz' z;
select pg_temp.ok('Nr. 62: kontam — josla no vietas kā līdz šim (Nr. 55)', (select z from k62) = 'Asia/Tokyo');
rollback;
