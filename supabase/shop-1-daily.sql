-- Ceļa Zīmes — Garāža: dienas veikals (itemshop, 1. posms; īpašnieka lēmumi 04.12.2026).
--
-- KĀ PALAIST: VISPIRMS rezerves kopija (supabase/MIGRATIONS.md). Supabase → SQL Editor → New query → ielīmē visu šo failu → Run.
-- Var palaist atkārtoti (kamēr nav jaunāku). Palaist PĒC global-6-coin-day-tz.sql (secība — supabase/ORDER.txt, Nr. 49).
-- Atcelšana — supabase/rollback/shop-1-daily-rollback.sql.
--
-- Kas mainās:
--   • Retuma līmeņi DATOS (shop_rarities): Parasts 150–300, Rets 400–700, Epic 900–1500, Leģendārs 2000+; cik bieži parādās veikalā.
--     skins.tier — skina līmenis; trigeris neļauj cenu ārpus līmeņa diapazona. Mythic → Epic (1200, 1500) / Leģendārs (2000, 2500).
--   • Cenas bez pieauguma: 350 → 300, 750 → 700, 800 → 700. Kas šos skinus nopirka agrāk — starpība atpakaļ (coin_ledger 'refund').
--   • Dienas piedāvājums: 1 izcelts (Epic / Leģendārs, ne tas pats, kas vakar) + 5 citi, ≤ 2 viena tēla. Vienāds visiem vienā datumā;
--     diena — lietotāja joslā (coin_day_in(coin_tz), Nr. 48), maiņa vietējā pusnaktī. Izloze no slepenas sēklas (nākotni iepriekš
--     aprēķināt nevar); pirmajā pieprasījumā diena tiek pierakstīta shop_days (vēsture; īpašnieks var ielikt savu dienu iepriekš).
--   • Pirkt var TIKAI šodienas piedāvājumā (variants A): shop_buy; vecais skin_buy dara to pašu. Atkārtots pieprasījums ar to pašu
--     request_id (vājš internets) — tas pats rezultāts, nevis otrs pirkums. Pusnakts brīdī ± 2 min der arī vakardienas piedāvājums.
--   • Dienas sērija: streak_checkin() (lietotne izsauc, atverot; nekas nav jāspiež): +5 par katru dienu pēc kārtas, ne vairāk par +50;
--     izlaista diena — no jauna. Arī anonīmiem kontiem. Neskaitās dienas limitā (100). Joslas maiņa jaunu dienu nedod.
--   • Kontu apvienošana (wallet_merge): sērijas monētas — tikai viena konta (lielākās), nevis summa; sērija — garākā.
--   • Atsaukšana: admin_purchase_refund (tikai is_app_admin) — monētas atpakaļ, skins noņemts, ieraksts 'refund'; divreiz nevar.
--     admin_purchases — pēdējie pirkumi admin.html.
--   • Visas tabulas — RLS bez politikām, lietotnei nepieejamas; viss caur funkcijām.

do $$ begin
  if to_regprocedure('public.cz_migration_begin(integer, text)') is null
     or not exists (select 1 from public.cz_migrations where seq = 48) then
    raise exception 'Vispirms palaid visus iepriekšējos failus līdz global-6-coin-day-tz.sql (secība — supabase/ORDER.txt).';
  end if;
end $$;
select public.cz_migration_begin(49, 'shop-1-daily.sql');

-- ---------- 1) Retuma līmeņi un iestatījumi (dati, ne kods) ----------
create table if not exists public.shop_rarities (
  id              text primary key,                                  -- common | rare | epic | legendary (lietotne tulko)
  label           text not null,                                     -- latviski (admin pārskatam)
  min_price       int  not null check (min_price > 0),
  max_price       int  check (max_price is null or max_price >= min_price),   -- null = bez augšējās robežas
  weight          numeric not null check (weight >= 0),              -- līmeņa daļa parastajās vietās (relatīvi, piem. 45 = 45 %)
  featured_weight numeric not null default 0 check (featured_weight >= 0),   -- līmeņa daļa izceltajā vietā
  sort            int  not null default 0
);
alter table public.shop_rarities enable row level security;
insert into public.shop_rarities (id, label, min_price, max_price, weight, featured_weight, sort) values
  ('common',    'Parasts',    150,  300,  45, 0,  1),
  ('rare',      'Rets',       400,  700,  37, 0,  2),
  ('epic',      'Epic',       900,  1500, 13, 75, 3),
  ('legendary', 'Leģendārs',  2000, null, 5,  25, 4)
on conflict (id) do update set label = excluded.label, min_price = excluded.min_price, max_price = excluded.max_price,
  weight = excluded.weight, featured_weight = excluded.featured_weight, sort = excluded.sort;

create table if not exists public.shop_config (
  id           boolean primary key default true check (id),            -- viena rinda
  slots        int  not null default 5  check (slots between 1 and 12),          -- parastās vietas (+ 1 izceltā)
  max_per_char int  not null default 2  check (max_per_char between 1 and 12),   -- viena tēla skini vienā dienā
  streak_step  int  not null default 5  check (streak_step between 0 and 100),
  streak_max   int  not null default 50 check (streak_max between 0 and 1000),
  grace_min    int  not null default 2  check (grace_min between 0 and 30),      -- pusnakts brīdī der arī vakardiena
  seed         text not null default gen_random_uuid()::text           -- slepena: bez tās nākotnes piedāvājumu nevar aprēķināt
);
alter table public.shop_config enable row level security;
insert into public.shop_config (id) values (true) on conflict (id) do nothing;   -- sēkla paliek, palaižot atkārtoti

-- Diena → piedāvājums. Pierakstās pirmajā pieprasījumā (source 'auto'); īpašnieks var ielikt savu iepriekš (source 'manual').
create table if not exists public.shop_days (
  day        date primary key,
  featured   text not null references public.skins(id),
  items      text[] not null,
  source     text not null default 'auto' check (source in ('auto', 'manual')),
  created_at timestamptz not null default now()
);
alter table public.shop_days enable row level security;

-- ---------- 2) Maks un vēsture ----------
alter table public.user_wallet add column if not exists streak_day date;
alter table public.user_wallet add column if not exists streak_len int not null default 0;
alter table public.coin_ledger add column if not exists request_id uuid;      -- pirkuma pieprasījums (atkārtojumi — viens pirkums)
alter table public.coin_ledger add column if not exists ref_id bigint;        -- atsaukšana → pirkuma ieraksts
alter table public.coin_ledger drop constraint if exists coin_ledger_reason_check;
alter table public.coin_ledger add constraint coin_ledger_reason_check
  check (reason in ('answer', 'author_bonus', 'purchase', 'merge', 'admin', 'streak', 'refund'));
create unique index if not exists coin_ledger_request on public.coin_ledger (user_id, request_id) where request_id is not null;
create unique index if not exists coin_ledger_refund_once on public.coin_ledger (ref_id) where reason = 'refund' and ref_id is not null;

-- ---------- 3) Skinu līmenis un cenas ----------
alter table public.skins add column if not exists tier text references public.shop_rarities(id);

-- Cenas bez pieauguma: 350 → 300, 750 → 700, 800 → 700 (atkārtoti — neko nedara: cena jau jaunā).
update public.skins set price = case when price = 350 then 300 else 700 end where price in (350, 750, 800);
-- Kas nopirka pa veco cenu (coin_ledger 'purchase', delta = −samaksātais) un skins joprojām pieder — starpība atpakaļ.
-- Vienreiz katram pirkumam (atkārtoti — jau ir 'refund' pēc pirkuma).
do $$
declare r record;
begin
  for r in select l.user_id, l.skin_id, (-l.delta) - s.price amt
             from public.coin_ledger l join public.skins s on s.id = l.skin_id
            where l.reason = 'purchase' and (-l.delta) in (350, 750, 800) and (-l.delta) > s.price
              and exists (select 1 from public.user_skins u where u.user_id = l.user_id and u.skin_id = l.skin_id)
              and not exists (select 1 from public.coin_ledger x where x.reason = 'refund' and x.user_id = l.user_id
                                and x.skin_id = l.skin_id and x.created_at >= l.created_at) loop
    update public.user_wallet set balance = balance + r.amt, updated_at = now() where user_id = r.user_id;
    insert into public.coin_ledger (user_id, delta, reason, skin_id) values (r.user_id, r.amt, 'refund', r.skin_id);
  end loop;
end $$;

update public.skins set tier = case when price >= 2000 then 'legendary' when price >= 900 then 'epic'
                                    when price >= 400 then 'rare' else 'common' end
 where tier is null;

-- Cena jābūt sava līmeņa diapazonā; līmenis, ja nav dots, — pēc cenas.
create or replace function public.skins_tier_check() returns trigger
  language plpgsql set search_path = public as
$$
declare r shop_rarities;
begin
  if new.tier is null then
    select * into r from shop_rarities where new.price >= min_price and (max_price is null or new.price <= max_price) order by sort limit 1;
    new.tier := r.id;
  end if;
  select * into r from shop_rarities where id = new.tier;
  if not found or new.price < r.min_price or (r.max_price is not null and new.price > r.max_price) then
    raise exception 'skins %: cena % neatbilst līmenim % (shop_rarities)', new.id, new.price, coalesce(new.tier, '—');
  end if;
  return new;
end
$$;
drop trigger if exists skins_tier_check on public.skins;
create trigger skins_tier_check before insert or update of price, tier on public.skins
  for each row execute function public.skins_tier_check();
alter table public.skins alter column tier set not null;

-- ---------- 4) Dienas piedāvājums ----------
-- Vienmērīgs skaitlis (0, 1) no sēklas + dienas + atslēgas.
create or replace function public.shop_rand(d date, k text) returns float8
  language sql stable set search_path = public as
$$ select greatest(1e-12, (('x' || substr(md5((select seed from shop_config) || ':' || d::text || ':' || k), 1, 12))::bit(48)::bigint)::float8 / 281474976710656) $$;

-- Izceltā vieta bez „vakar” — tikai pēc izlozes (vakardienas pieraksts var nebūt).
create or replace function public.shop_featured_raw(d date, not_id text) returns text
  language sql stable set search_path = public as
$$ select s.id from skins s join shop_rarities r on r.id = s.tier
     join (select tier, count(*) n from skins where active group by tier) t on t.tier = s.tier
    where s.active and r.featured_weight > 0 and s.id is distinct from not_id
    order by -ln(shop_rand(d, 'f:' || s.id)) / (r.featured_weight / t.n), s.id limit 1 $$;

-- Dienas piedāvājums: pierakstīts (shop_days) vai jauns — tad pieraksta. Vienāds visiem vienā datumā.
create or replace function public.shop_offer(d date) returns public.shop_days
  language plpgsql security definer set search_path = public as
$$
declare o shop_days; prev text; f text; c shop_config; it text[] := '{}'; per jsonb := '{}'; s record; n int;
begin
  select * into o from shop_days where day = d;
  if found then return o; end if;
  select * into c from shop_config;
  select featured into prev from shop_days where day = d - 1;
  if not found then prev := shop_featured_raw(d - 1, null); end if;
  f := shop_featured_raw(d, prev);
  if f is null then f := shop_featured_raw(d, null); end if;
  if f is null then raise exception 'shop_empty'; end if;
  per := jsonb_build_object((select animal from skins where id = f), 1);
  -- Svars uz LĪMENI (ne uz skinu): varbūtība vietai ≈ shop_rarities.weight neatkarīgi no skinu skaita līmenī
  for s in select k.id, k.animal from skins k join shop_rarities r on r.id = k.tier
             join (select tier, count(*) n from skins where active group by tier) t on t.tier = k.tier
            where k.active and k.id <> f and r.weight > 0
            order by -ln(shop_rand(d, 'i:' || k.id)) / (r.weight / t.n), k.id loop
    n := coalesce((per ->> s.animal)::int, 0);
    continue when n >= c.max_per_char;
    it := it || s.id; per := per || jsonb_build_object(s.animal, n + 1);
    exit when cardinality(it) >= c.slots;
  end loop;
  insert into shop_days (day, featured, items) values (d, f, it) on conflict (day) do nothing;
  select * into o from shop_days where day = d;
  return o;
end
$$;

-- Lietotāja josla pirmo reizi — no ierīces (IANA), ja serveris to zina; tālāk — tikai pēc vietas (Nr. 48 noteikumi).
create or replace function public.shop_tz_init(u uuid, tz text) returns void
  language plpgsql security definer set search_path = public as
$$
begin
  if u is null or tz is null or length(tz) > 64 or not exists (select 1 from pg_timezone_names where name = tz) then return; end if;
  update user_wallet set coin_tz = tz, coin_tz_at = now(),
    earned_day = case when earned_day is null then null else greatest(earned_day, coin_day_in(tz)) end
   where user_id = u and coin_tz is null;
end
$$;

-- Skina apraksts lietotnei
create or replace function public.shop_skin_json(p_id text) returns jsonb
  language sql stable security definer set search_path = public as
$$ select jsonb_build_object('id', id, 'name', name, 'price', price, 'tier', tier, 'animal', animal) from skins where id = p_id $$;

-- Veikals: šodiena lietotāja joslā, piedāvājums, laiks līdz maiņai, sērija, kas pieder. Bez konta — tikai piedāvājums.
create or replace function public.shop_get(p_tz text default null) returns jsonb
  language plpgsql security definer set search_path = public as
$$
declare me uuid := auth.uid(); w user_wallet; tz text; d date; o shop_days; c shop_config; nxt int;
begin
  select * into c from shop_config;
  if me is not null then
    perform wallet_lock(me);
    perform shop_tz_init(me, p_tz);
    w := wallet_lock(me);
    tz := coalesce(w.coin_tz, 'Europe/Riga');
  else
    tz := case when p_tz is not null and length(p_tz) <= 64 and exists (select 1 from pg_timezone_names where name = p_tz) then p_tz else 'UTC' end;
  end if;
  d := coin_day_in(tz);
  o := shop_offer(d);
  nxt := case when w.streak_day = d then w.streak_len when w.streak_day = d - 1 then w.streak_len + 1 else 1 end;
  return jsonb_build_object(
    'day', d, 'tz', tz, 'now', now(), 'next_at', ((d + 1)::timestamp at time zone tz),
    'featured', shop_skin_json(o.featured),
    'items', coalesce((select jsonb_agg(shop_skin_json(x) order by i) from unnest(o.items) with ordinality t(x, i)), '[]'::jsonb),
    'balance', coalesce(w.balance, 0), 'can_spend', me is not null and wallet_can_spend(me),
    'owned', case when me is null then '[]'::jsonb
                  else coalesce((select jsonb_agg(skin_id order by acquired_at) from user_skins where user_id = me), '[]'::jsonb) end,
    'streak', jsonb_build_object('len', coalesce(case when w.streak_day >= d - 1 then w.streak_len end, 0),
                                 'claimed', coalesce(w.streak_day >= d, false),
                                 'today', least(c.streak_step * coalesce(case when w.streak_day >= d then w.streak_len else nxt end, 1), c.streak_max),
                                 'step', c.streak_step, 'max', c.streak_max));
end
$$;

-- Pirkums no šodienas piedāvājuma. Kļūdas: no_auth, need_account, bad_skin, not_in_shop, already_owned, not_enough.
create or replace function public.shop_buy(p_skin text, p_request uuid default null) returns jsonb
  language plpgsql security definer set search_path = public as
$$
declare me uuid := auth.uid(); s skins; w user_wallet; tz text; d date; o shop_days; ok boolean; c shop_config;
begin
  if me is null then raise exception 'no_auth'; end if;
  if not wallet_can_spend(me) then raise exception 'need_account'; end if;
  select * into s from skins where id = p_skin and active;
  if not found then raise exception 'bad_skin'; end if;
  w := wallet_lock(me);                                             -- rindas bloķēšana: vienlaicīgi pirkumi — pēc kārtas
  if p_request is not null and exists (select 1 from coin_ledger where user_id = me and request_id = p_request) then
    return wallet_get() || jsonb_build_object('repeat', true);       -- atkārtots pieprasījums — tas pats rezultāts
  end if;
  select * into c from shop_config;
  tz := coalesce(w.coin_tz, 'Europe/Riga');
  d := coin_day_in(tz);
  o := shop_offer(d);
  ok := p_skin = o.featured or p_skin = any (o.items);
  if not ok and now() < (d::timestamp at time zone tz) + make_interval(mins => c.grace_min) then
    o := shop_offer(d - 1);
    ok := p_skin = o.featured or p_skin = any (o.items);
  end if;
  if not ok then raise exception 'not_in_shop'; end if;
  if exists (select 1 from user_skins where user_id = me and skin_id = p_skin) then raise exception 'already_owned'; end if;
  if w.balance < s.price then raise exception 'not_enough'; end if;
  update user_wallet set balance = balance - s.price, updated_at = now() where user_id = me;
  insert into user_skins (user_id, skin_id) values (me, p_skin);
  insert into coin_ledger (user_id, delta, reason, skin_id, request_id) values (me, -s.price, 'purchase', p_skin, p_request);
  return wallet_get();
end
$$;

-- Vecais pirkums (vecas lietotnes versijas no kešatmiņas) — tie paši noteikumi: tikai šodienas piedāvājums.
create or replace function public.skin_buy(p_skin text) returns jsonb
  language plpgsql security definer set search_path = public as
$$ begin return shop_buy(p_skin, null); end $$;

-- Katalogs: līmenis no shop_rarities (rarity = tier)
create or replace function public.skins_list() returns table (id text, name text, price int, rarity text, animal text,
    shop_image text, map_image text)
  language sql stable security definer set search_path = public as
$$ select id, name, price, tier, animal, shop_image, map_image from skins where active order by price, sort $$;

-- ---------- 5) Dienas sērija ----------
-- Reizi lietotāja dienā: vakar bija → +1, citādi 1. Bonuss = min(solis × sērija, max). Neskaitās dienas limitā.
create or replace function public.streak_checkin() returns jsonb
  language plpgsql security definer set search_path = public as
$$
declare me uuid := auth.uid(); w user_wallet; d date; len int; bonus int; c shop_config;
begin
  if me is null then raise exception 'no_auth'; end if;
  select * into c from shop_config;
  w := wallet_lock(me);
  d := coin_day_in(w.coin_tz);
  if w.streak_day is not null and w.streak_day >= d then              -- šodien jau (arī pēc joslas maiņas uz rietumiem)
    return jsonb_build_object('len', w.streak_len, 'bonus', 0, 'balance', w.balance, 'claimed', true);
  end if;
  len := case when w.streak_day = d - 1 then w.streak_len + 1 else 1 end;
  bonus := least(c.streak_step * len, c.streak_max);
  update user_wallet set streak_day = d, streak_len = len, balance = balance + bonus, lifetime = lifetime + bonus, updated_at = now()
   where user_id = me returning * into w;
  if bonus > 0 then insert into coin_ledger (user_id, delta, reason) values (me, bonus, 'streak'); end if;
  return jsonb_build_object('len', len, 'bonus', bonus, 'balance', w.balance, 'claimed', false);
end
$$;

-- ---------- 6) Kontu apvienošana: sērijas monētas — tikai viena konta (lielākās) ----------
create or replace function public.wallet_merge(src uuid, dst uuid) returns void
  language plpgsql security definer set search_path = public as
$$
declare ws user_wallet; wd user_wallet; s_src int; s_dst int; excl int; moved int;
begin
  select * into ws from user_wallet where user_id = src;
  if found then
    wd := wallet_lock(dst);
    s_src := coalesce((select sum(delta) from coin_ledger where user_id = src and reason = 'streak'), 0);
    s_dst := coalesce((select sum(delta) from coin_ledger where user_id = dst and reason = 'streak'), 0);
    excl := least(ws.balance, least(s_src, s_dst));                  -- paliek tikai lielākā konta sērijas monētas
    moved := ws.balance - excl;
    update user_wallet d set balance = d.balance + moved, lifetime = d.lifetime + greatest(0, ws.lifetime - excl),
      trust = least(d.trust, ws.trust), gps_flags = d.gps_flags + ws.gps_flags,
      equipped_skin = coalesce(d.equipped_skin, ws.equipped_skin),
      streak_day = case when ws.streak_day > d.streak_day or d.streak_day is null then ws.streak_day else d.streak_day end,
      streak_len = case when ws.streak_day > d.streak_day or d.streak_day is null then ws.streak_len
                        when ws.streak_day = d.streak_day then greatest(ws.streak_len, d.streak_len) else d.streak_len end,
      updated_at = now()
      where d.user_id = dst;
    if moved <> 0 then insert into coin_ledger (user_id, delta, reason) values (dst, moved, 'merge'); end if;
  end if;
  insert into user_skins (user_id, skin_id, acquired_at) select dst, skin_id, acquired_at from user_skins where user_id = src
    on conflict do nothing;
  update coin_ledger set user_id = dst where user_id = src;
end
$$;

-- ---------- 7) Administrēšana ----------
-- Pēdējie pirkumi (bez personas datiem: lietotājs — pirmās 8 zīmes)
create or replace function public.admin_purchases(p_days int default 30) returns table (id bigint, created_at timestamptz,
    user_short text, skin_id text, price int, refunded boolean)
  language plpgsql stable security definer set search_path = public as
$$
begin
  if not is_app_admin() then raise exception 'forbidden'; end if;
  return query select l.id, l.created_at, left(l.user_id::text, 8), l.skin_id, -l.delta,
      exists (select 1 from coin_ledger r where r.ref_id = l.id and r.reason = 'refund')
    from coin_ledger l where l.reason = 'purchase' and l.created_at > now() - make_interval(days => least(greatest(p_days, 1), 365))
    order by l.id desc limit 500;
end
$$;

-- Pirkuma atsaukšana: monētas atpakaļ (atskaitot jau atmaksāto cenu starpību), skins noņemts. Divreiz nevar.
create or replace function public.admin_purchase_refund(p_ledger bigint) returns jsonb
  language plpgsql security definer set search_path = public as
$$
declare l coin_ledger; amt int;
begin
  if not is_app_admin() then raise exception 'forbidden'; end if;
  select * into l from coin_ledger where id = p_ledger and reason = 'purchase';
  if not found then raise exception 'bad_purchase'; end if;
  perform wallet_lock(l.user_id);
  if exists (select 1 from coin_ledger where ref_id = l.id and reason = 'refund') then raise exception 'already_refunded'; end if;
  amt := greatest(0, -l.delta - coalesce((select sum(delta) from coin_ledger where reason = 'refund' and ref_id is null
            and user_id = l.user_id and skin_id = l.skin_id and created_at >= l.created_at), 0));
  update user_wallet set balance = balance + amt,
    equipped_skin = case when equipped_skin = l.skin_id then null else equipped_skin end, updated_at = now()
   where user_id = l.user_id;
  delete from user_skins where user_id = l.user_id and skin_id = l.skin_id;
  insert into coin_ledger (user_id, delta, reason, skin_id, ref_id) values (l.user_id, amt, 'refund', l.skin_id, l.id);
  return jsonb_build_object('refunded', amt, 'skin', l.skin_id);
end
$$;

-- ---------- 8) Tiesības ----------
revoke all on function public.skins_tier_check() from public, anon, authenticated;
revoke all on function public.shop_rand(date, text) from public, anon, authenticated;
revoke all on function public.shop_featured_raw(date, text) from public, anon, authenticated;
revoke all on function public.shop_offer(date) from public, anon, authenticated;
revoke all on function public.shop_tz_init(uuid, text) from public, anon, authenticated;
revoke all on function public.shop_skin_json(text) from public, anon, authenticated;
revoke all on function public.wallet_merge(uuid, uuid) from public, anon, authenticated;
revoke all on function public.shop_get(text) from public;
revoke all on function public.shop_buy(text, uuid) from public, anon;
revoke all on function public.skin_buy(text) from public, anon;
revoke all on function public.skins_list() from public;
revoke all on function public.streak_checkin() from public, anon;
revoke all on function public.admin_purchases(int) from public, anon;
revoke all on function public.admin_purchase_refund(bigint) from public, anon;
grant execute on function public.shop_get(text) to anon, authenticated;
grant execute on function public.shop_buy(text, uuid) to authenticated;
grant execute on function public.skin_buy(text) to authenticated;
grant execute on function public.skins_list() to anon, authenticated;
grant execute on function public.streak_checkin() to authenticated;
grant execute on function public.admin_purchases(int) to authenticated;
grant execute on function public.admin_purchase_refund(bigint) to authenticated;
revoke all on table public.shop_rarities, public.shop_config, public.shop_days from anon, authenticated;

select public.cz_migration_done(49, 'shop-1-daily.sql');
