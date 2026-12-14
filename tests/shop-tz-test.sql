-- Scenāriji supabase/shop-2-tz-location.sql (Nr. 55, audits V10): veikala josla tikai no atrašanās vietas.
-- Tikai lokālai datubāzei, NE produkcijai. Viena transakcija, atceļ.
\set QUIET 1
reset role;
create or replace function pg_temp.ok(n text, c boolean) returns void language plpgsql as $$ begin raise notice '%: %', case when c then 'PASS' else 'FAIL' end, n; end $$;
create or replace function pg_temp.as_user(u uuid) returns void language sql as $$ select set_config('request.jwt.claim.sub', coalesce(u::text, ''), true) $$;
begin;
insert into auth.users (id, is_anonymous, email, email_confirmed_at) values
  ('5b550000-0000-0000-0000-0000000000a1', true, null, null),
  ('5b550000-0000-0000-0000-0000000000a2', true, null, null),
  ('5b550000-0000-0000-0000-0000000000a3', true, null, null);

-- Bez konta
select pg_temp.as_user(null);
select pg_temp.ok('V10: bez konta, bez vietas — ierīces joslai (+14 h) netic → UTC',
  (select shop_get('Pacific/Kiritimati') ->> 'tz') = 'UTC' and (select (shop_get('Pacific/Kiritimati') ->> 'day')::date) = (now() at time zone 'UTC')::date);
select pg_temp.ok('V10: bez konta ar vietu — josla no vietas (Tokija, Rīga, Ņujorka, Fidži pāri 180°)',
  (select shop_get('Pacific/Kiritimati', 35.68, 139.69) ->> 'tz') = 'Asia/Tokyo'
  and (select shop_get(null, 56.95, 24.11) ->> 'tz') = 'Europe/Riga'
  and (select shop_get(null, 40.71, -74.0) ->> 'tz') = 'America/New_York'
  and (select shop_get(null, -17.2, -178.8) ->> 'tz') = 'Pacific/Fiji');
select pg_temp.ok('V10: nederīga vieta (0,0 / ārpus robežām / tikai viena koordināta) → UTC',
  (select shop_get('Asia/Tokyo', 0, 0) ->> 'tz') = 'UTC' and (select shop_get(null, 95, 10) ->> 'tz') = 'UTC'
  and (select shop_get(null, 56.95, null) ->> 'tz') = 'UTC');
select pg_temp.ok('V10: diena un taimeris — vietējā pusnakts pēc vietas',
  (select ((j ->> 'next_at')::timestamptz at time zone 'Asia/Tokyo')::time = '00:00' and (j ->> 'day')::date = (now() at time zone 'Asia/Tokyo')::date
     from (select shop_get(null, 35.68, 139.69) j) x));

-- Konts
select pg_temp.as_user('5b550000-0000-0000-0000-0000000000a1');
create temp table v10b as select shop_get('Pacific/Kiritimati') ->> 'tz' z;
select pg_temp.ok('V10: konts bez vietas — ierīces josla netiek pierakstīta (Europe/Riga noklusējums)',
  (select z from v10b) = 'Europe/Riga'
  and (select coin_tz from user_wallet where user_id = '5b550000-0000-0000-0000-0000000000a1') is null);
create temp table v10a as select shop_get('Pacific/Kiritimati', 35.68, 139.69) ->> 'tz' z;   -- atsevišķi: AND secība nav noteikta
select pg_temp.ok('V10: konts ar vietu — josla no vietas, pierakstīta',
  (select z from v10a) = 'Asia/Tokyo'
  and (select coin_tz from user_wallet where user_id = '5b550000-0000-0000-0000-0000000000a1') = 'Asia/Tokyo');
select pg_temp.ok('V10: cita vieta tajās pašās 7 dienās — josla nemainās (Nr. 48 noteikums)',
  (select shop_get(null, 40.71, -74.0) ->> 'tz') = 'Asia/Tokyo');
reset role;
update user_wallet set coin_tz_at = now() - interval '8 days' where user_id = '5b550000-0000-0000-0000-0000000000a1';
select pg_temp.as_user('5b550000-0000-0000-0000-0000000000a1');
select pg_temp.ok('V10: pēc 7 dienām — josla mainās pēc jaunās vietas',
  (select shop_get(null, 40.71, -74.0) ->> 'tz') = 'America/New_York');
-- Agrāk (Nr. 49) ar ierīces joslu pierakstīta +14 h — paliek līdz vietas maiņai (pēc 7 dienām no pieraksta)
reset role;
insert into user_wallet (user_id, coin_tz, coin_tz_at) values ('5b550000-0000-0000-0000-0000000000a2', 'Pacific/Kiritimati', now() - interval '10 days')
  on conflict (user_id) do update set coin_tz = excluded.coin_tz, coin_tz_at = excluded.coin_tz_at;
select pg_temp.as_user('5b550000-0000-0000-0000-0000000000a2');
select pg_temp.ok('V10: agrāk izvēlētā +14 h josla — pirmajā pieprasījumā ar vietu labojas (Rīga)',
  (select shop_get('Pacific/Kiritimati', 56.95, 24.11) ->> 'tz') = 'Europe/Riga');

-- Tiesības un vecās funkcijas
reset role;
select pg_temp.ok('V10: shop_tz_init un shop_get(text) vairs nav',
  to_regprocedure('public.shop_tz_init(uuid, text)') is null and to_regprocedure('public.shop_get(text)') is null);
select pg_temp.ok('V10: shop_get(text, float8, float8) — anon un authenticated drīkst',
  has_function_privilege('anon', 'public.shop_get(text, float8, float8)', 'execute')
  and has_function_privilege('authenticated', 'public.shop_get(text, float8, float8)', 'execute'));
rollback;
