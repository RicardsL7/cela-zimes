-- Scenario test for supabase/global-6-coin-day-tz.sql (Nr. 48, Z4: coin day in the user's local time zone).
-- Local copy only — never against production. One transaction, rolled back. Prints PASS / FAIL.
\set QUIET 1
reset role;
create or replace function pg_temp.ok(n text, c boolean) returns void language plpgsql as $$ begin raise notice '%: %', case when c then 'PASS' else 'FAIL' end, n; end $$;
create or replace function pg_temp.rep(u uuid, lat float8, lng float8) returns uuid language sql as $$
  insert into reports (user_id, type, lat, lng, expires_at) values (u, 'police', lat, lng, now() + interval '1 hour') returning id $$;

begin;
insert into auth.users (id, is_anonymous) values
  ('6a060000-0000-0000-0000-0000000000a1', true), ('6a060000-0000-0000-0000-0000000000a2', true),
  ('6a060000-0000-0000-0000-0000000000a3', true), ('6a060000-0000-0000-0000-0000000000a4', true);

-- ---------- Josla pēc vietas ----------
select pg_temp.ok('Z4: Latvija (Rīga, Daugavpils, Liepāja, Zilupe, Valka, Ainaži) — Europe/Riga',
  (select bool_and(cz_tz_at(la, lo) = 'Europe/Riga') from (values (56.95, 24.11), (55.875, 26.536), (56.51, 21.01), (56.386, 28.12),
     (57.775, 26.02), (57.866, 24.36)) p(la, lo)));
select pg_temp.ok('Z4: citur — IANA josla (Tokija, Ņujorka, Sidneja, Maskava, Viļņa, Londona, Sanpaulu)',
  cz_tz_at(35.68, 139.69) = 'Asia/Tokyo' and cz_tz_at(40.71, -74.0) = 'America/New_York' and cz_tz_at(-33.87, 151.21) = 'Australia/Sydney'
  and cz_tz_at(55.75, 37.62) = 'Europe/Moscow' and cz_tz_at(54.69, 25.28) = 'Europe/Vilnius' and cz_tz_at(51.5, -0.12) = 'Europe/London'
  and cz_tz_at(-23.55, -46.63) = 'America/Sao_Paulo');
select pg_temp.ok('Z4: Fidži pāri antimeridiānam, nederīgs punkts → null',
  cz_tz_at(-17.8, 178.0) = 'Pacific/Fiji' and cz_tz_at(-17.2, -178.8) = 'Pacific/Fiji' and cz_tz_at(0, 0) is null and cz_tz_at('NaN'::float8, 1) is null);
select pg_temp.ok('Z4: Krievijas puse ārpus 10 km pierobežas (Pleskavas apgabals) — Europe/Moscow',
  cz_tz_at(57.3, 28.7) = 'Europe/Moscow' and cz_tz_at(55.9, 28.3) = 'Europe/Minsk');
select pg_temp.ok('Z4: režģī ≥ 98 % joslu serverim zināmas (pārējās netiek lietotas)',
  (select count(*) filter (where exists (select 1 from pg_timezone_names p where p.name = n.name))::float / count(*) >= 0.98 from cz_tz_names n));
select pg_temp.ok('Z4: dati un funkcijas lietotnei nav pieejami',
  not has_table_privilege('anon', 'public.cz_tz_grid', 'SELECT') and not has_table_privilege('authenticated', 'public.cz_tz_names', 'SELECT')
  and not has_function_privilege('authenticated', 'public.cz_tz_at(float8, float8)', 'execute')
  and not has_function_privilege('authenticated', 'public.wallet_tz_note(uuid, float8, float8)', 'execute'));

-- ---------- Latvijas lietotājs — kā līdz šim ----------
create temp table aw (n int);
insert into aw select wallet_award('6a060000-0000-0000-0000-0000000000a1', 5, 'answer', pg_temp.rep(null, 56.95, 24.11));
select pg_temp.ok('Z4: Latvijas lietotājs — josla Europe/Riga, diena = Rīgas diena (kā coin_today)',
  (select n from aw) = 5
  and (select coin_tz = 'Europe/Riga' and earned_day = coin_today() and earned_today = 5 from user_wallet where user_id = '6a060000-0000-0000-0000-0000000000a1'));
update user_wallet set earned_day = coin_today() - 1, earned_today = 100 where user_id = '6a060000-0000-0000-0000-0000000000a1';
select pg_temp.ok('Z4: Latvijā jauna diena → skaitītājs no jauna (kā līdz šim)',
  wallet_award('6a060000-0000-0000-0000-0000000000a1', 5, 'answer', pg_temp.rep(null, 56.95, 24.11)) = 5);
select pg_temp.ok('Z4: vecs maks bez joslas un bez vietas — Rīgas diena (kā līdz šim)',
  (select (wallet_lock('6a060000-0000-0000-0000-0000000000a4')).earned_day = coin_today()));

-- ---------- Tokijas lietotājs ----------
delete from aw; insert into aw select wallet_award('6a060000-0000-0000-0000-0000000000a2', 5, 'answer', pg_temp.rep(null, 35.68, 139.69));
select pg_temp.ok('Z4: Tokijā — josla Asia/Tokyo, diena Tokijas laikā',
  (select n from aw) = 5
  and (select coin_tz = 'Asia/Tokyo' and earned_day = coin_day_in('Asia/Tokyo') from user_wallet where user_id = '6a060000-0000-0000-0000-0000000000a2'));

-- ---------- Aizsardzība pret dubultām monētām ----------
update user_wallet set coin_tz = 'Europe/Riga', coin_tz_at = now(), earned_day = coin_today(), earned_today = 100
 where user_id = '6a060000-0000-0000-0000-0000000000a1';
delete from aw; insert into aw select wallet_award('6a060000-0000-0000-0000-0000000000a1', 5, 'answer', pg_temp.rep(null, 35.68, 139.69));
select pg_temp.ok('Z4: limits sasniegts; ziņojums Tokijā tajā pašā nedēļā — josla nemainās, monētu nav',
  (select n from aw) = 0
  and (select coin_tz from user_wallet where user_id = '6a060000-0000-0000-0000-0000000000a1') = 'Europe/Riga');
update user_wallet set coin_tz_at = now() - interval '8 days' where user_id = '6a060000-0000-0000-0000-0000000000a1';
delete from aw; insert into aw select wallet_award('6a060000-0000-0000-0000-0000000000a1', 5, 'answer', pg_temp.rep(null, 35.68, 139.69));
select pg_temp.ok('Z4: pēc 7 dienām josla mainās, bet skaitītājs paliek — „jaunu dienu” ar maiņu neiegūst',
  (select n from aw) = 0
  and (select coin_tz = 'Asia/Tokyo' and earned_today = 100 and earned_day >= coin_today() from user_wallet where user_id = '6a060000-0000-0000-0000-0000000000a1'));
insert into user_wallet (user_id) values ('6a060000-0000-0000-0000-0000000000a3') on conflict do nothing;
update user_wallet set coin_tz = 'Pacific/Kiritimati', coin_tz_at = now() - interval '8 days', earned_day = coin_day_in('Pacific/Kiritimati'), earned_today = 100
 where user_id = '6a060000-0000-0000-0000-0000000000a3';
delete from aw; insert into aw select wallet_award('6a060000-0000-0000-0000-0000000000a3', 5, 'answer', pg_temp.rep(null, 40.71, -74.0));
select pg_temp.ok('Z4: uz rietumiem (Kiritimati UTC+14 → Ņujorka) — diena neatkārtojas, monētu nav',
  (select n from aw) = 0
  and (select coin_tz = 'America/New_York' and earned_today = 100 from user_wallet where user_id = '6a060000-0000-0000-0000-0000000000a3'));
update user_wallet set earned_day = coin_day_in('America/New_York') - 1 where user_id = '6a060000-0000-0000-0000-0000000000a3';
select pg_temp.ok('Z4: nākamajā dienā jaunajā joslā — atkal var nopelnīt',
  wallet_award('6a060000-0000-0000-0000-0000000000a3', 5, 'answer', pg_temp.rep(null, 40.71, -74.0)) = 5);

rollback;
