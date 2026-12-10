-- Scenario test for supabase/signs-1-checks.sql (Nr. 51, B3: community sign checks for coins, stopped car only).
-- Local copy only — never against production. One transaction, rolled back. Prints PASS / FAIL.
\set QUIET 1
reset role;
create or replace function pg_temp.ok(n text, c boolean) returns void language plpgsql as $$ begin raise notice '%: %', case when c then 'PASS' else 'FAIL' end, n; end $$;
create or replace function pg_temp.as_user(u uuid, q text, r text default 'authenticated') returns text language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(u::text, ''), true);
  execute 'set local role ' || r;
  execute q;
  reset role;
  return null;
exception when others then
  reset role;
  return sqlerrm;
end $$;
create temp table res (j jsonb);
grant all on res to authenticated, anon;
-- Atbilde no lietotāja u pie zīmes (56.95, 24.10); lietotājs dlat metrus uz ziemeļiem; ātrums sp; precizitāte acc
create or replace function pg_temp.chk(u uuid, k text, v text, dm float8 default 10, sp real default 0, acc real default 8, mock boolean default false,
    safety boolean default false) returns text language sql as $$
  select pg_temp.as_user(u, format('insert into res select sign_check(%L, %L, %s, 24.10, 56.95, 24.10, %s, %s, %L, %L)',
    k, v, 56.95 + dm / 111320.0, sp, acc, mock, safety)) $$;
create or replace function pg_temp.last() returns jsonb language sql as $$ select j from res order by ctid desc limit 1 $$;

begin;
-- K3: u01..u12 — īsti konti (apstiprināts e-pasts, 30 dienas veci); u13 — anonīms, u14 — e-pasts nav apstiprināts, u15 — 2 dienas vecs
insert into auth.users (id, is_anonymous, email, email_confirmed_at, created_at)
  select ('5c000000-0000-0000-0000-0000000000' || lpad(i::text, 2, '0'))::uuid, false, 'sc' || i || '@example.test', now() - interval '30 days',
    now() - interval '30 days' from generate_series(1, 12) i;
insert into auth.users (id, is_anonymous, email, email_confirmed_at, created_at) values
  ('5c000000-0000-0000-0000-000000000013', true, null, null, now() - interval '60 days'),
  ('5c000000-0000-0000-0000-000000000014', false, 'sc14@example.test', null, now() - interval '60 days'),
  ('5c000000-0000-0000-0000-000000000015', false, 'sc15@example.test', now() - interval '2 days', now() - interval '2 days');
-- u10..u12 — augsta uzticamība
insert into user_wallet (user_id, trust) select id, case when id::text > '5c000000-0000-0000-0000-000000000009' then 0.9 else 0.7 end from auth.users
  where id::text like '5c000000-%' on conflict (user_id) do update set trust = excluded.trust;

-- ---------- Tiesības ----------
select pg_temp.ok('B3: anon nevar atbildēt; tabulas lietotnei nav redzamas',
  pg_temp.as_user(null, $q$select sign_check('m:1', 'yes', 56.95, 24.1, 56.95, 24.1, 0, 5)$q$, 'anon') ~ 'permission denied'
  and not has_table_privilege('authenticated', 'public.sign_checks', 'SELECT') and not has_table_privilege('anon', 'public.sign_check_sum', 'SELECT')
  and has_function_privilege('anon', 'public.sign_check_list(float8, float8, float8, float8)', 'execute'));

-- ---------- K3: tikai īsti konti (e-pasts apstiprināts, ≥ 7 dienas) ----------
select pg_temp.ok('K3: anonīms konts — need_account, nekas netiek ierakstīts',
  pg_temp.chk('5c000000-0000-0000-0000-000000000013', 'm:100', 'no') ~ 'need_account'
  and not exists (select 1 from sign_checks where user_id = '5c000000-0000-0000-0000-000000000013')
  and not exists (select 1 from sign_check_sum where sign_key = 'm:100'));
select pg_temp.ok('K3: e-pasts nav apstiprināts — need_account', pg_temp.chk('5c000000-0000-0000-0000-000000000014', 'm:100', 'no') ~ 'need_account');
select pg_temp.ok('K3: konts jaunāks par 7 dienām — account_too_new', pg_temp.chk('5c000000-0000-0000-0000-000000000015', 'm:100', 'no') ~ 'account_too_new'
  and not exists (select 1 from sign_checks where sign_key = 'm:100'));
select pg_temp.ok('K3: robeža 7 dienas — sign_check_min_account_days()', sign_check_min_account_days() = 7
  and not has_function_privilege('anon', 'public.sign_check_account_err(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'public.sign_check_account_err(uuid)', 'execute'));

-- ---------- Tikai stāvot, tuvu, ar labu GPS, pareizi dati ----------
select pg_temp.ok('B3: braucot (≥ 4 km/h) — not_stopped', pg_temp.chk('5c000000-0000-0000-0000-000000000001', 'm:100', 'yes', 10, 20) ~ 'not_stopped');
select pg_temp.ok('B3: ātrums nezināms — not_stopped', pg_temp.as_user('5c000000-0000-0000-0000-000000000001',
  $q$select sign_check('m:100', 'yes', 56.95, 24.1, 56.95, 24.1, null, 5)$q$) ~ 'not_stopped');
select pg_temp.ok('B3: slikts GPS (> 50 m) — poor_gps', pg_temp.chk('5c000000-0000-0000-0000-000000000001', 'm:100', 'yes', 10, 0, 80) ~ 'poor_gps');
select pg_temp.ok('B3: tālāk par 80 m — not_nearby', pg_temp.chk('5c000000-0000-0000-0000-000000000001', 'm:100', 'yes', 120) ~ 'not_nearby');
select pg_temp.ok('B3: nederīga atslēga / atbilde — bad_input',
  pg_temp.chk('5c000000-0000-0000-0000-000000000001', 'x:100', 'yes') ~ 'bad_input' and pg_temp.chk('5c000000-0000-0000-0000-000000000001', 'm:100', 'maybe') ~ 'bad_input');

-- ---------- Monētas tikai pēc 2 citu apstiprinājuma ----------
create temp table e1 as select pg_temp.chk('5c000000-0000-0000-0000-000000000001', 'm:100', 'yes') e;
select pg_temp.ok('B3: 1. ✅ — pieņemts, monētu vēl nav (pending)', (select e from e1) is null
  and (pg_temp.last()->>'coins')::int = 0 and (pg_temp.last()->>'pending')::boolean and pg_temp.last()->>'status' = 'ok');
select pg_temp.ok('B3: tā pati zīme vēlreiz 30 dienu laikā — already_answered', pg_temp.chk('5c000000-0000-0000-0000-000000000001', 'm:100', 'yes') ~ 'already_answered');
create temp table e2 as select pg_temp.chk('5c000000-0000-0000-0000-000000000002', 'm:100', 'yes') e;
select pg_temp.ok('B3: 2. ✅ — vēl bez monētām', (select e from e2) is null and (pg_temp.last()->>'coins')::int = 0);
create temp table e3 as select pg_temp.chk('5c000000-0000-0000-0000-000000000003', 'm:100', 'yes') e;
select pg_temp.ok('B3: 3. ✅ — monētas visiem trim (wallet_award, žurnālā „sign_check”)', (select e from e3) is null
  and (pg_temp.last()->>'coins')::int > 0
  and (select count(*) from sign_checks where sign_key = 'm:100' and paid and coins > 0) = 3
  and (select count(*) from coin_ledger where reason = 'sign_check' and user_id::text like '5c000000-%') = 3);
create temp table e4 as select pg_temp.chk('5c000000-0000-0000-0000-000000000004', 'm:100', 'yes', 10, 0, 8, true) e;
select pg_temp.ok('B3: viltus GPS (mock) — bez monētām, gps_flags +1', (select e from e4) is null
  and (select not paid and coins = 0 from sign_checks where sign_key = 'm:100' and user_id = '5c000000-0000-0000-0000-000000000004')
  and (select gps_flags >= 1 from user_wallet where user_id = '5c000000-0000-0000-0000-000000000004'));
create temp table e5 as select pg_temp.chk('5c000000-0000-0000-0000-000000000005', 'm:100', 'no') e;
select pg_temp.ok('B3: pret vairākumu — trust samazinās', (select e from e5) is null
  and (select trust < 0.69 from user_wallet where user_id = '5c000000-0000-0000-0000-000000000005'));

-- ---------- Zīmes statuss ----------
select pg_temp.chk('5c000000-0000-0000-0000-000000000006', 'o:200', 'no'), pg_temp.chk('5c000000-0000-0000-0000-000000000007', 'o:200', 'none');
select pg_temp.ok('B3: 2 pret — vēl „ok”', (select status from sign_check_sum where sign_key = 'o:200') = 'ok');
select pg_temp.chk('5c000000-0000-0000-0000-000000000008', 'o:200', 'none');
select pg_temp.ok('B3: 3 neatkarīgi ❌ / „nav zīmes” — „hidden”; sarakstā kartei', (select status from sign_check_sum where sign_key = 'o:200') = 'hidden'
  and (select status from sign_check_list(56.9, 24.0, 57.0, 24.2) where sign_key = 'o:200') = 'hidden'
  and (select count(*) from sign_check_list(56.9, 24.0, 57.0, 24.2) where sign_key = 'm:100') = 0);
select pg_temp.chk(('5c000000-0000-0000-0000-0000000000' || i)::uuid, 'm:300', 'yes') from generate_series(10, 12) i;
select pg_temp.chk(('5c000000-0000-0000-0000-00000000000' || i)::uuid, 'm:300', 'yes') from generate_series(1, 2) i;
select pg_temp.ok('B3: 5 ✅ (3 ar trust ≥ 0,8) — vēl nav „community”', (select status from sign_check_sum where sign_key = 'm:300') = 'ok');
update user_wallet set trust = 0.9 where user_id in ('5c000000-0000-0000-0000-000000000003', '5c000000-0000-0000-0000-000000000006');
select pg_temp.chk('5c000000-0000-0000-0000-000000000003', 'm:300', 'yes'), pg_temp.chk('5c000000-0000-0000-0000-000000000006', 'm:300', 'yes');
select pg_temp.ok('B3: 5 ✅ no uzticamiem — „community” (ne „pārbaudīta”)', (select status from sign_check_sum where sign_key = 'm:300') = 'community');

-- ---------- Zīmi nevar „pārvietot”; dienas limits; GPS lēciens ----------
select pg_temp.ok('B3: zīmes vieta — no pirmās atbildes (cita vieta nākamajā pieprasījumā netiek ņemta)',
  pg_temp.as_user('5c000000-0000-0000-0000-000000000009', $q$select sign_check('o:200', 'yes', 57.5, 24.1, 57.5, 24.1, 0, 5)$q$) ~ 'not_nearby');
update sign_checks set at = now() - interval '2 hours' where user_id = '5c000000-0000-0000-0000-000000000009';
select pg_temp.chk('5c000000-0000-0000-0000-000000000009', 'm:' || (1000 + i), 'yes') from generate_series(1, 20) i;
select pg_temp.ok('B3: ≤ 20 atbildes dienā — daily_limit', pg_temp.chk('5c000000-0000-0000-0000-000000000009', 'm:2000', 'yes') ~ 'daily_limit');
update user_wallet set last_lat = 56.0, last_lng = 21.0, last_fix_at = now() - interval '1 minute' where user_id = '5c000000-0000-0000-0000-000000000008';
create temp table e7 as select pg_temp.chk('5c000000-0000-0000-0000-000000000008', 'm:400', 'yes') e;
select pg_temp.ok('B3: GPS lēciens (200 km minūtē) — gps_suspect, atbilde netiek ņemta',
  (select e from e7) is null and pg_temp.last()->>'error' = 'gps_suspect'
  and not exists (select 1 from sign_checks where sign_key = 'm:400'));
select pg_temp.ok('B3: saraksts — apgabals ierobežots (≤ 1° × 2°)', (select count(*) from sign_check_list(0, 0, 80, 80)) = 0);

-- ---------- Glabāšana un konta dzēšana ----------
update sign_checks set at = now() - interval '400 days' where sign_key = 'o:200';
create temp table e6 as select cz_sign_checks_cleanup() n;
select pg_temp.ok('B3: atbildes > 12 mēn. — dzēš; kopsavilkums paliek', (select n from e6) >= 3
  and not exists (select 1 from sign_checks where sign_key = 'o:200') and exists (select 1 from sign_check_sum where sign_key = 'o:200'));
select account_erase('5c000000-0000-0000-0000-000000000001');
select pg_temp.ok('B3: konta dzēšana — atbildes dzēstas', not exists (select 1 from sign_checks where user_id = '5c000000-0000-0000-0000-000000000001'));
-- ---------- K3: drošības zīmi kopiena nevar paslēpt ----------
select pg_temp.chk(('5c000000-0000-0000-0000-0000000000' || i)::uuid, 'o:500', 'none', 10, 0, 8, false, true) from generate_series(10, 12) i;
select pg_temp.ok('K3: 3 „nav zīmes” drošības zīmei (pāreja u.c.) — paliek „ok”, sarakstā nav',
  (select status from sign_check_sum where sign_key = 'o:500') = 'ok' and (select safety from sign_check_sum where sign_key = 'o:500')
  and (select count(*) from sign_check_list(56.9, 24.0, 57.0, 24.2) where sign_key = 'o:500') = 0);
select pg_temp.chk('5c000000-0000-0000-0000-000000000010', 'o:600', 'no', 10, 0, 8, false, false),
       pg_temp.chk('5c000000-0000-0000-0000-000000000011', 'o:600', 'no', 10, 0, 8, false, true),
       pg_temp.chk('5c000000-0000-0000-0000-000000000012', 'o:600', 'none', 10, 0, 8, false, false);
select pg_temp.ok('K3: drošības atzīme paliek (viltus „nav drošības” pēc tam to nenoņem) — nav „hidden”',
  (select safety and status = 'ok' from sign_check_sum where sign_key = 'o:600'));

-- ---------- K4: pēc Nr. 51 veikala sērija un atmaksa joprojām strādā ----------
select pg_temp.ok('K4: monētu iemeslos ir streak, refund un sign_check',
  (select pg_get_constraintdef(oid) from pg_constraint where conname = 'coin_ledger_reason_check') ~ 'streak'
  and (select pg_get_constraintdef(oid) from pg_constraint where conname = 'coin_ledger_reason_check') ~ 'refund'
  and (select pg_get_constraintdef(oid) from pg_constraint where conname = 'coin_ledger_reason_check') ~ 'sign_check');
create temp table k4 as select pg_temp.as_user('5c000000-0000-0000-0000-000000000002', $q$select streak_checkin()$q$) e;
select pg_temp.ok('K4: streak_checkin() pēc Nr. 51 — +bonuss un ieraksts streak',
  (select e from k4) is null
  and exists (select 1 from coin_ledger where user_id = '5c000000-0000-0000-0000-000000000002' and reason = 'streak'));
insert into coin_ledger (user_id, delta, reason) values ('5c000000-0000-0000-0000-000000000002', 50, 'refund');
select pg_temp.ok('K4: ieraksts refund pieņemts', exists (select 1 from coin_ledger where user_id = '5c000000-0000-0000-0000-000000000002' and reason = 'refund'));
rollback;
