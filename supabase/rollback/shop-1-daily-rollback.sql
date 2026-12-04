-- Ceļa Zīmes — ATCELŠANA: shop-1-daily.sql (Nr. 49, dienas veikals). Palaid TIKAI, ja pēc Nr. 49 kaut kas nestrādā.
--
-- KĀ PALAIST: Supabase → SQL Editor → New query → ielīmē visu šo failu → Run. Otrreiz palaists — atsakās (nav ko atcelt).
-- Ko dara: atjauno skins_list (coins-3), skin_buy un wallet_merge (coins-1) vārdu pa vārdam (pirkt var jebkuru skinu, kā līdz šim),
-- izdzēš veikala, sērijas un administrēšanas funkcijas un cenu trigeri.
-- Datus nedzēš: shop_rarities, shop_config, shop_days, skins.tier, user_wallet.streak_*, coin_ledger request_id / ref_id paliek
-- (vecās funkcijas tās nelieto). Cenas un jau izmaksātās starpības / sērijas monētas NETIEK atgrieztas.
-- Ja pēc Nr. 49 palaisti jaunāki faili — vispirms atcel tos (no jaunākā), citādi šis atsakās.
-- Pēc tam: supabase/status.sql no commit pirms Nr. 49 → „VISS KĀRTĪBĀ”.

do $$ begin
  if not exists (select 1 from public.cz_migrations where seq = 49) then
    raise exception 'Nr. 49 (shop-1-daily.sql) nav palaists — nav ko atcelt.';
  end if;
  if exists (select 1 from public.cz_migrations where seq >= 50) then
    raise exception 'Pēc Nr. 49 palaisti jaunāki faili — vispirms atcel tos (sk. MIGRATIONS.md).';
  end if;
end $$;

-- ---------- coins-3-skins.sql (Nr. 21): skins_list; coins-1.sql (Nr. 19): skin_buy, wallet_merge ----------
-- (coins-3-skins.sql, Nr. 21)
create or replace function public.skins_list() returns table (id text, name text, price int, rarity text, animal text,
    shop_image text, map_image text)
  language sql stable security definer set search_path = public as
$$ select id, name, price, rarity, animal, shop_image, map_image from skins where active order by price, sort $$;

create or replace function public.skin_buy(p_skin text) returns jsonb
  language plpgsql security definer set search_path = public as
$$
declare me uuid := auth.uid(); s skins; w user_wallet;
begin
  if me is null then raise exception 'no_auth'; end if;
  if not wallet_can_spend(me) then raise exception 'need_account'; end if;
  select * into s from skins where id = p_skin and active;
  if not found then raise exception 'bad_skin'; end if;
  w := wallet_lock(me);                                             -- row lock: concurrent buys run one after another
  if exists (select 1 from user_skins where user_id = me and skin_id = p_skin) then raise exception 'already_owned'; end if;
  if w.balance < s.price then raise exception 'not_enough'; end if;
  update user_wallet set balance = balance - s.price, updated_at = now() where user_id = me;
  insert into user_skins (user_id, skin_id) values (me, p_skin);
  insert into coin_ledger (user_id, delta, reason, skin_id) values (me, -s.price, 'purchase', p_skin);
  return wallet_get();
end
$$;

create or replace function public.wallet_merge(src uuid, dst uuid) returns void
  language plpgsql security definer set search_path = public as
$$
declare ws user_wallet;
begin
  select * into ws from user_wallet where user_id = src;
  if found then
    perform wallet_lock(dst);
    update user_wallet d set balance = d.balance + ws.balance, lifetime = d.lifetime + ws.lifetime,
      trust = least(d.trust, ws.trust), gps_flags = d.gps_flags + ws.gps_flags,
      equipped_skin = coalesce(d.equipped_skin, ws.equipped_skin), updated_at = now()
      where d.user_id = dst;
    if ws.balance <> 0 then insert into coin_ledger (user_id, delta, reason) values (dst, ws.balance, 'merge'); end if;
  end if;
  insert into user_skins (user_id, skin_id, acquired_at) select dst, skin_id, acquired_at from user_skins where user_id = src
    on conflict do nothing;
  update coin_ledger set user_id = dst where user_id = src;
end
$$;

revoke all on function public.skins_list() from public;
revoke all on function public.skin_buy(text) from public, anon;
revoke all on function public.wallet_merge(uuid, uuid) from public, anon, authenticated;
grant execute on function public.skins_list() to anon, authenticated;
grant execute on function public.skin_buy(text) to authenticated;

drop trigger if exists skins_tier_check on public.skins;
drop function if exists public.skins_tier_check();
alter table public.skins alter column tier drop not null;          -- vecie faili ievieto skinus bez līmeņa
drop function if exists public.shop_get(text);
drop function if exists public.shop_buy(text, uuid);
drop function if exists public.streak_checkin();
drop function if exists public.admin_purchases(int);
drop function if exists public.admin_purchase_refund(bigint);
drop function if exists public.shop_offer(date);
drop function if exists public.shop_featured_raw(date, text);
drop function if exists public.shop_rand(date, text);
drop function if exists public.shop_tz_init(uuid, text);
drop function if exists public.shop_skin_json(text);
delete from public.cz_migrations where seq = 49;

-- PĀRBAUDE PĒC PALAIŠANAS:
--   select max(seq) from public.cz_migrations;     -- 48
--   select to_regprocedure('public.shop_get(text)');     -- null
