-- Scenario test for supabase/shop-1-daily.sql (Nr. 49, daily item shop). Local copy only — never against production.
-- One transaction, rolled back. Prints PASS / FAIL.
\set QUIET 1
reset role;
create or replace function pg_temp.ok(n text, c boolean) returns void language plpgsql as $$ begin raise notice '%: %', case when c then 'PASS' else 'FAIL' end, n; end $$;
create or replace function pg_temp.as_user(u uuid) returns void language sql as $$ select set_config('request.jwt.claim.sub', coalesce(u::text, ''), true) $$;
-- Runs sql as user u; returns the error text or null
create or replace function pg_temp.err(u uuid, sql text) returns text language plpgsql as $$
begin
  perform pg_temp.as_user(u);
  begin execute sql; exception when others then return sqlerrm; end;
  return null;
end $$;

begin;
insert into auth.users (id, is_anonymous, email, email_confirmed_at) values
  ('5b000000-0000-0000-0000-0000000000b1', false, 'b1@example.test', now()),   -- pircējs
  ('5b000000-0000-0000-0000-0000000000b2', true,  null, null),                 -- anonīms
  ('5b000000-0000-0000-0000-0000000000b3', false, 'b3@example.test', now()),   -- apvienošanas mērķis
  ('5b000000-0000-0000-0000-0000000000b4', true,  null, null),                 -- apvienošanas avots
  ('5b000000-0000-0000-0000-0000000000b5', false, 'b5@example.test', now()),   -- pirka pa veco cenu
  ('5b000000-0000-0000-0000-0000000000ad', false, 'ad@example.test', now());   -- admins
insert into app_admins (user_id) values ('5b000000-0000-0000-0000-0000000000ad');

-- ---------- Līmeņi un cenas (dati) ----------
select pg_temp.ok('shop: 4 līmeņi datos — Parasts 150–300, Rets 400–700, Epic 900–1500, Leģendārs 2000+',
  (select string_agg(id || ':' || min_price || '-' || coalesce(max_price::text, ''), ',' order by sort) from shop_rarities)
    = 'common:150-300,rare:400-700,epic:900-1500,legendary:2000-');
select pg_temp.ok('shop: katram aktīvam skinam līmenis, cena tā diapazonā',
  (select bool_and(s.price >= r.min_price and (r.max_price is null or s.price <= r.max_price)) from skins s join shop_rarities r on r.id = s.tier where s.active));
select pg_temp.ok('shop: 96 skini — 24 Parasti, 40 Reti, 16 Epic, 16 Leģendāri',
  (select string_agg(tier || '=' || n, ',' order by tier) from (select tier, count(*) n from skins where active group by tier) x)
    = 'common=24,epic=16,legendary=16,rare=40');
select pg_temp.ok('shop: cenas bez pieauguma — 350 → 300, 750 / 800 → 700; Mythic 1200–2500 nemainās',
  not exists (select 1 from skins where price in (350, 750, 800))
  and (select count(*) from skins where active and price in (1200, 1500, 2000, 2500)) = 32);
select pg_temp.ok('shop: skins_list — rarity = līmenis (arī legendary), animal paliek',
  (select count(*) = 96 and count(*) filter (where rarity = 'legendary') = 16 and count(distinct animal) = 8 from skins_list()));
select pg_temp.ok('shop: cena ārpus līmeņa diapazona — trigeris atsaka',
  pg_temp.err(null, $q$update skins set price = 750 where id = (select id from skins where tier = 'rare' limit 1)$q$) like '%neatbilst līmenim%');
create temp table zz as select pg_temp.err(null, $q$insert into skins (id, name, price, animal, shop_image, map_image) values ('zz-test', 'X', 950, 'fox', 'x', 'x')$q$) e;
select pg_temp.ok('shop: jauns skins bez līmeņa — līmenis pēc cenas',
  (select e from zz) is null and (select tier from skins where id = 'zz-test') = 'epic');
delete from skins where id = 'zz-test';

-- ---------- Dienas piedāvājums ----------
create temp table offs as select d::date d, (shop_offer(d::date)).* from generate_series(date '2027-01-01', date '2027-01-01' + 1999, interval '1 day') d;
select pg_temp.ok('shop: katru dienu 1 izceltais + 5, bez atkārtojumiem, visi aktīvi',
  (select bool_and(cardinality(items) = 5 and not (featured = any (items))
     and (select count(distinct x) from unnest(items) x) = 5
     and (select bool_and(active) from skins where id = any (items || featured))) from offs));
select pg_temp.ok('shop: ne vairāk par 2 viena tēla skiniem dienā',
  (select bool_and(m <= 2) from (select o.d, max(c) m from offs o,
     lateral (select count(*) c from skins s where s.id = any (o.items || o.featured) group by s.animal) z group by o.d) x));
select pg_temp.ok('shop: izceltais — tikai Epic vai Leģendārs, ne tas pats, kas vakar',
  (select bool_and(s.tier in ('epic', 'legendary')) from offs o join skins s on s.id = o.featured)
  and not exists (select 1 from offs a join offs b on b.d = a.d + 1 where a.featured = b.featured));
select pg_temp.ok('shop: izceltajā ~75 % Epic / ~25 % Leģendārs (2000 dienas)',
  (select avg((s.tier = 'epic')::int) between 0.70 and 0.80 from offs o join skins s on s.id = o.featured));
select pg_temp.ok('shop: parastajās vietās līmeņu daļa ≈ 45 / 37 / 13 / 5 % (10 000 vietas)',
  (select bool_and(case tier when 'common' then p between 0.40 and 0.50 when 'rare' then p between 0.32 and 0.42
                             when 'epic' then p between 0.10 and 0.16 else p between 0.03 and 0.07 end)
     from (select s.tier, count(*)::float / sum(count(*)) over () p from offs o, unnest(o.items) x join skins s on s.id = x group by s.tier) z));
select pg_temp.ok('shop: retāks skins parādās retāk (vidēji uz vienu skinu)',
  (select bool_and(a > b) from (select avg(n) a, lead(avg(n)) over (order by r.sort) b from
     (select s.id, s.tier, count(x) n from skins s left join (select unnest(items) x from offs) u on u.x = s.id where s.active group by s.id, s.tier) c
     join shop_rarities r on r.id = c.tier group by r.sort) z where b is not null));
select pg_temp.ok('shop: tā pati diena — tas pats piedāvājums (pierakstīts shop_days)',
  (select (shop_offer('2027-03-01')).featured = featured and (shop_offer('2027-03-01')).items = items from offs where d = '2027-03-01'));
select pg_temp.ok('shop: dažādas dienas — dažādi piedāvājumi',
  (select count(distinct items) > 1990 from offs));
insert into shop_days (day, featured, items, source)
  values ('2040-01-01', (select id from skins where tier = 'legendary' limit 1), array(select id from skins where tier = 'common' limit 5), 'manual');
select pg_temp.ok('shop: īpašnieka iepriekš ielikta diena — tiek rādīta tā',
  (select (shop_offer('2040-01-01')).source = 'manual'));

-- ---------- shop_get: josla, taimeris, bez konta ----------
select pg_temp.as_user(null);
select pg_temp.ok('shop: bez konta — piedāvājums redzams (ierīces josla), bez īpašumiem',
  (select (j -> 'featured' ->> 'id') is not null and jsonb_array_length(j -> 'items') = 5 and j ->> 'tz' = 'Asia/Tokyo'
     and jsonb_array_length(j -> 'owned') = 0 and not (j ->> 'can_spend')::boolean from (select shop_get('Asia/Tokyo') j) x));
select pg_temp.ok('shop: nederīga josla bez konta → UTC',
  (select shop_get('Mars/Base') ->> 'tz') = 'UTC');
select pg_temp.ok('shop: taimeris — nākamā vietējā pusnakts (Tokija, Ņujorka, Sidneja, Fidži, Kiritimati +14, Midveja −11, Rīga)',
  (select bool_and(((j ->> 'next_at')::timestamptz at time zone z)::time = '00:00'
                   and (j ->> 'next_at')::timestamptz > now() and (j ->> 'next_at')::timestamptz <= now() + interval '25 hours'
                   and (j ->> 'day')::date = (now() at time zone z)::date)
     from (values ('Asia/Tokyo'), ('America/New_York'), ('Australia/Sydney'), ('Pacific/Fiji'), ('Pacific/Kiritimati'),
                  ('Pacific/Midway'), ('Europe/Riga')) t(z), lateral (select shop_get(z) j) x));
select pg_temp.as_user('5b000000-0000-0000-0000-0000000000b2');
create temp table tz1 as select shop_get('America/Sao_Paulo') ->> 'tz' z;
create temp table tz2 as select shop_get('Asia/Tokyo') ->> 'tz' z;
select pg_temp.ok('shop: konts bez joslas — josla no ierīces vienreiz (pēc tam — tikai pēc vietas, Nr. 48)',
  (select z from tz1) = 'America/Sao_Paulo' and (select z from tz2) = 'America/Sao_Paulo'
  and (select coin_tz from user_wallet where user_id = '5b000000-0000-0000-0000-0000000000b2') = 'America/Sao_Paulo');
select pg_temp.as_user('5b000000-0000-0000-0000-0000000000b1');
select pg_temp.ok('shop: nederīga josla kontam netiek pierakstīta',
  (select shop_get('Bad/Zone') ->> 'tz') = 'Europe/Riga'
  and (select coin_tz from user_wallet where user_id = '5b000000-0000-0000-0000-0000000000b1') is null);
select pg_temp.ok('shop: vienā datumā un joslā — vienāds piedāvājums visiem',
  (select shop_get(null) -> 'featured' from (select pg_temp.as_user('5b000000-0000-0000-0000-0000000000b1')) a)
  = (select shop_get(null) -> 'featured' from (select pg_temp.as_user('5b000000-0000-0000-0000-0000000000b3')) b));

-- ---------- Pirkšana ----------
select pg_temp.as_user('5b000000-0000-0000-0000-0000000000b1');
create temp table tod as select (shop_offer(coin_day_in('Europe/Riga'))).*;
update user_wallet set balance = 10000 where user_id = '5b000000-0000-0000-0000-0000000000b1';
select pg_temp.ok('shop: skinu, kura nav šodienas piedāvājumā, nopirkt nevar (arī ar veco skin_buy)',
  pg_temp.err('5b000000-0000-0000-0000-0000000000b1', $q$select shop_buy((select id from skins where active and id <> all (array(select unnest(items || featured) from tod)) limit 1), gen_random_uuid())$q$) like '%not_in_shop%'
  and pg_temp.err('5b000000-0000-0000-0000-0000000000b1', $q$select skin_buy((select id from skins where active and id <> all (array(select unnest(items || featured) from tod)) limit 1))$q$) like '%not_in_shop%');
select pg_temp.ok('shop: anonīms pirkt nevar (need_account)',
  pg_temp.err('5b000000-0000-0000-0000-0000000000b2', $q$select shop_buy((select featured from tod), null)$q$) like '%need_account%');
create temp table rq as select gen_random_uuid() r;
select pg_temp.as_user('5b000000-0000-0000-0000-0000000000b1');
create temp table b1 as select shop_buy((select featured from tod), (select r from rq)) j;
select pg_temp.ok('shop: pirkums — atlikums samazinās par cenu, skins pieder, vēsturē ar request_id',
  (select (j ->> 'balance')::int from b1) = 10000 - (select price from skins where id = (select featured from tod))
  and exists (select 1 from user_skins where user_id = '5b000000-0000-0000-0000-0000000000b1' and skin_id = (select featured from tod))
  and (select count(*) from coin_ledger where user_id = '5b000000-0000-0000-0000-0000000000b1' and reason = 'purchase' and request_id = (select r from rq)) = 1);
create temp table b2 as select shop_buy((select featured from tod), (select r from rq)) j;
select pg_temp.ok('shop: atkārtots pieprasījums (tas pats request_id) — tas pats rezultāts, otra pirkuma nav',
  (select (j ->> 'repeat')::boolean and (j ->> 'balance')::int = (select (j ->> 'balance')::int from b1) from b2)
  and (select count(*) from coin_ledger where user_id = '5b000000-0000-0000-0000-0000000000b1' and reason = 'purchase') = 1);
select pg_temp.ok('shop: otrs klikšķis (cits pieprasījums) — already_owned, monētas netiek noņemtas',
  pg_temp.err('5b000000-0000-0000-0000-0000000000b1', $q$select shop_buy((select featured from tod), gen_random_uuid())$q$) like '%already_owned%'
  and (select balance from user_wallet where user_id = '5b000000-0000-0000-0000-0000000000b1') = (select (j ->> 'balance')::int from b1));
update user_wallet set balance = 10 where user_id = '5b000000-0000-0000-0000-0000000000b1';
select pg_temp.ok('shop: nepietiek monētu — not_enough',
  pg_temp.err('5b000000-0000-0000-0000-0000000000b1', $q$select shop_buy((select items[1] from tod), gen_random_uuid())$q$) like '%not_enough%');
select pg_temp.as_user('5b000000-0000-0000-0000-0000000000b1');
select pg_temp.ok('shop: shop_get — pieder / atlikums / var tērēt',
  (select (j -> 'owned') ? (select featured from tod) and (j ->> 'balance')::int = 10 and (j ->> 'can_spend')::boolean from (select shop_get(null) j) x));

-- ---------- Dienas sērija ----------
update user_wallet set earned_day = coin_today(), earned_today = 100 where user_id = '5b000000-0000-0000-0000-0000000000b2';
select pg_temp.as_user('5b000000-0000-0000-0000-0000000000b2');
create temp table st as select 1 k, streak_checkin() j;
select pg_temp.ok('streak: pirmā diena +5 (arī anonīmam; dienas limits 100 to neaptur, earned_today nemainās)',
  (select (j ->> 'bonus')::int = 5 and (j ->> 'len')::int = 1 from st where k = 1)
  and (select earned_today from user_wallet where user_id = '5b000000-0000-0000-0000-0000000000b2') = 100);
insert into st select 2, streak_checkin();
select pg_temp.ok('streak: otrreiz tajā pašā dienā — 0',
  (select (j ->> 'bonus')::int = 0 and (j ->> 'claimed')::boolean from st where k = 2));
create temp table ser (len int, bonus int);
do $$ declare i int; j jsonb; begin
  for i in 1..12 loop
    update user_wallet set streak_day = coin_day_in(coin_tz) - 1 where user_id = '5b000000-0000-0000-0000-0000000000b2';
    j := streak_checkin(); insert into ser values ((j ->> 'len')::int, (j ->> 'bonus')::int);
  end loop; end $$;
select pg_temp.ok('streak: dienas pēc kārtas — +10, +15 … +50, tālāk +50 (max)',
  (select string_agg(bonus::text, ',' order by len) from ser) = '10,15,20,25,30,35,40,45,50,50,50,50');
update user_wallet set streak_day = coin_day_in(coin_tz) - 2 where user_id = '5b000000-0000-0000-0000-0000000000b2';
insert into st select 3, streak_checkin();
select pg_temp.ok('streak: izlaista diena — no jauna (+5)',
  (select (j ->> 'bonus')::int = 5 and (j ->> 'len')::int = 1 from st where k = 3));
update user_wallet set coin_tz = 'Pacific/Kiritimati', streak_day = coin_day_in('Pacific/Kiritimati') - 1 where user_id = '5b000000-0000-0000-0000-0000000000b2';
insert into st select 4, streak_checkin();
update user_wallet set coin_tz = 'Pacific/Midway' where user_id = '5b000000-0000-0000-0000-0000000000b2';
insert into st select 5, streak_checkin();
select pg_temp.ok('streak: joslas maiņa uz rietumiem (Kiritimati +14 → Midveja −11) jaunu dienu nedod',
  (select (j ->> 'bonus')::int > 0 from st where k = 4) and (select (j ->> 'bonus')::int = 0 from st where k = 5));
select pg_temp.ok('streak: katrs bonuss vēsturē (streak)',
  (select sum(delta) from coin_ledger where user_id = '5b000000-0000-0000-0000-0000000000b2' and reason = 'streak')
  = 5 + (select sum(bonus) from ser) + 5 + (select (j ->> 'bonus')::int from st where k = 4));

-- ---------- Kontu apvienošana: sērijas monētas tikai no viena (lielākā) ----------
-- avots b4: 80 monētas, no tām 50 sērijas; mērķis b3: 100, no tām 30 sērijas → mērķim +80 − min(50, 30) = +50
insert into user_wallet (user_id, balance, lifetime, streak_day, streak_len) values
  ('5b000000-0000-0000-0000-0000000000b4', 80, 80, coin_today(), 9), ('5b000000-0000-0000-0000-0000000000b3', 100, 100, coin_today() - 1, 3)
  on conflict (user_id) do update set balance = excluded.balance, lifetime = excluded.lifetime, streak_day = excluded.streak_day, streak_len = excluded.streak_len;
insert into coin_ledger (user_id, delta, reason) values
  ('5b000000-0000-0000-0000-0000000000b4', 50, 'streak'), ('5b000000-0000-0000-0000-0000000000b4', 30, 'answer'),
  ('5b000000-0000-0000-0000-0000000000b3', 30, 'streak'), ('5b000000-0000-0000-0000-0000000000b3', 70, 'answer');
select wallet_merge('5b000000-0000-0000-0000-0000000000b4', '5b000000-0000-0000-0000-0000000000b3');
select pg_temp.ok('merge: sērijas monētas netiek summētas — paliek lielākā konta (50), nevis 80',
  (select balance from user_wallet where user_id = '5b000000-0000-0000-0000-0000000000b3') = 150);
select pg_temp.ok('merge: sērija — jaunākā / garākā (šodien, 9)',
  (select streak_day = coin_today() and streak_len = 9 from user_wallet where user_id = '5b000000-0000-0000-0000-0000000000b3'));
-- otrādi: avotam mazāk sērijas monētu (20) nekā mērķim (≥ 80 pēc iepriekšējās) → no avota nāk tikai ne-sērijas monētas
insert into auth.users (id, is_anonymous) values ('5b000000-0000-0000-0000-0000000000b6', true);
insert into user_wallet (user_id, balance, lifetime) values ('5b000000-0000-0000-0000-0000000000b6', 45, 45);
insert into coin_ledger (user_id, delta, reason) values ('5b000000-0000-0000-0000-0000000000b6', 20, 'streak'), ('5b000000-0000-0000-0000-0000000000b6', 25, 'answer');
select wallet_merge('5b000000-0000-0000-0000-0000000000b6', '5b000000-0000-0000-0000-0000000000b3');
select pg_temp.ok('merge: vairāki anonīmi konti — to sērijas monētas nekrājas (+25, ne +45)',
  (select balance from user_wallet where user_id = '5b000000-0000-0000-0000-0000000000b3') = 175);
select pg_temp.ok('merge: skini un vēsture pāriet kā līdz šim',
  not exists (select 1 from coin_ledger where user_id in ('5b000000-0000-0000-0000-0000000000b4', '5b000000-0000-0000-0000-0000000000b6')));

-- ---------- Cenu starpības atmaksa (migrācija, arī atkārtoti — vienreiz) ----------
insert into user_wallet (user_id, balance) values ('5b000000-0000-0000-0000-0000000000b5', 0) on conflict (user_id) do update set balance = 0;
insert into user_skins (user_id, skin_id) values ('5b000000-0000-0000-0000-0000000000b5', (select id from skins where price = 700 and tier = 'rare' order by id limit 1));
insert into coin_ledger (user_id, delta, reason, skin_id, created_at)
  values ('5b000000-0000-0000-0000-0000000000b5', -800, 'purchase', (select id from skins where price = 700 and tier = 'rare' order by id limit 1), now() - interval '3 days');
\i supabase/shop-1-daily.sql
\i supabase/shop-1-daily.sql
select pg_temp.ok('refund: pirka par 800, tagad 700 — +100 vienreiz (arī palaižot migrāciju atkārtoti), vēsturē refund',
  (select balance from user_wallet where user_id = '5b000000-0000-0000-0000-0000000000b5') = 100
  and (select count(*) from coin_ledger where user_id = '5b000000-0000-0000-0000-0000000000b5' and reason = 'refund' and delta = 100) = 1);

-- ---------- Atsaukšana (admins) ----------
create temp table pl as select id from coin_ledger where user_id = '5b000000-0000-0000-0000-0000000000b1' and reason = 'purchase';
update user_wallet set equipped_skin = (select featured from tod), balance = 0 where user_id = '5b000000-0000-0000-0000-0000000000b1';
select pg_temp.ok('refund: ne-adminam — forbidden (arī pirkumu saraksts)',
  pg_temp.err('5b000000-0000-0000-0000-0000000000b1', $q$select admin_purchase_refund((select id from pl))$q$) like '%forbidden%'
  and pg_temp.err('5b000000-0000-0000-0000-0000000000b1', $q$select * from admin_purchases(30)$q$) like '%forbidden%');
select pg_temp.as_user('5b000000-0000-0000-0000-0000000000ad');
select admin_purchase_refund((select id from pl));
select pg_temp.ok('refund: admins — monētas atpakaļ, skins noņemts, nav uzvilkts, ieraksts ar atsauci uz pirkumu',
  (select balance = (select price from skins where id = (select featured from tod)) and equipped_skin is null from user_wallet where user_id = '5b000000-0000-0000-0000-0000000000b1')
  and not exists (select 1 from user_skins where user_id = '5b000000-0000-0000-0000-0000000000b1' and skin_id = (select featured from tod))
  and exists (select 1 from coin_ledger where reason = 'refund' and ref_id = (select id from pl)));
select pg_temp.ok('refund: otrreiz — already_refunded',
  pg_temp.err('5b000000-0000-0000-0000-0000000000ad', $q$select admin_purchase_refund((select id from pl))$q$) like '%already_refunded%');
select pg_temp.as_user('5b000000-0000-0000-0000-0000000000ad');
select pg_temp.ok('refund: pirkumu sarakstā — atsaukts, lietotājs tikai 8 zīmes',
  (select refunded and length(user_short) = 8 from admin_purchases(30) where id = (select id from pl)));

-- ---------- Tiesības ----------
select pg_temp.ok('tiesības: bez konta (anon) — tikai shop_get / skins_list; pirkt, sērija, admin — nē',
  has_function_privilege('anon', 'public.shop_get(text)', 'execute') and has_function_privilege('anon', 'public.skins_list()', 'execute')
  and not has_function_privilege('anon', 'public.shop_buy(text, uuid)', 'execute') and not has_function_privilege('anon', 'public.streak_checkin()', 'execute')
  and not has_function_privilege('anon', 'public.admin_purchase_refund(bigint)', 'execute'));
select pg_temp.ok('tiesības: lietotnei iekšējās funkcijas un tabulas nav pieejamas (sēkla, dienas, izloze, apvienošana)',
  not has_function_privilege('authenticated', 'public.shop_offer(date)', 'execute')
  and not has_function_privilege('authenticated', 'public.shop_rand(date, text)', 'execute')
  and not has_function_privilege('authenticated', 'public.shop_tz_init(uuid, text)', 'execute')
  and not has_function_privilege('authenticated', 'public.wallet_merge(uuid, uuid)', 'execute')
  and not has_table_privilege('authenticated', 'public.shop_config', 'SELECT') and not has_table_privilege('anon', 'public.shop_days', 'SELECT')
  and not has_table_privilege('authenticated', 'public.shop_rarities', 'SELECT'));
select pg_temp.ok('tiesības: shop_get atbildē nav sēklas',
  position((select seed from shop_config) in (select shop_get(null)::text)) = 0);

rollback;
