-- Ceļa Zīmes — ATCELŠANA: shop-2-tz-location.sql (Nr. 55, V10 veikala josla no vietas).
-- Palaid TIKAI, ja pēc Nr. 55 kaut kas nestrādā.
--
-- KĀ PALAIST: Supabase → SQL Editor → New query → ielīmē visu šo failu → Run. Otrreiz palaists — atsakās (nav ko atcelt).
-- Ko dara: atjauno shop_get(text) un shop_tz_init (shop-1-daily.sql, Nr. 49) vārdu pa vārdam.

do $$ begin
  if not exists (select 1 from public.cz_migrations where seq = 55) then
    raise exception 'Nr. 55 (shop-2-tz-location.sql) nav palaists — nav ko atcelt.';
  end if;
  if exists (select 1 from public.cz_migrations where seq >= 56) then
    raise exception 'Pēc Nr. 55 palaisti jaunāki faili — vispirms atcel tos (sk. MIGRATIONS.md).';
  end if;
end $$;

drop function if exists public.shop_get(text, float8, float8);
-- ---------- shop-1-daily.sql (Nr. 49) ----------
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

revoke all on function public.shop_tz_init(uuid, text) from public, anon, authenticated;
revoke all on function public.shop_get(text) from public;
grant execute on function public.shop_get(text) to anon, authenticated;
delete from public.cz_migrations where seq = 55;

-- PĀRBAUDE PĒC PALAIŠANAS:
--   select max(seq) from public.cz_migrations;               -- 54
--   select to_regprocedure('public.shop_get(text)');         -- nav null
