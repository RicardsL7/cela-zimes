-- Ceļa Zīmes — ATCELŠANA: shop-3-anon-utc.sql (Nr. 62, veikals bez konta — UTC).
-- Palaid TIKAI, ja pēc Nr. 62 kaut kas nestrādā.
--
-- KĀ PALAIST: Supabase → SQL Editor → New query → ielīmē visu šo failu → Run. Otrreiz palaists — atsakās (nav ko atcelt).
-- Ko dara: atjauno shop_get no shop-2-tz-location.sql (Nr. 55) vārdu pa vārdam. Datus nemaina.

do $$ begin
  if not exists (select 1 from public.cz_migrations where seq = 62) then
    raise exception 'Nr. 62 (shop-3-anon-utc.sql) nav palaists — nav ko atcelt.';
  end if;
  if exists (select 1 from public.cz_migrations where seq >= 63) then
    raise exception 'Pēc Nr. 62 palaisti jaunāki faili — vispirms atcel tos (sk. MIGRATIONS.md).';
  end if;
end $$;

-- ---------- shop-2-tz-location.sql ----------
create or replace function public.shop_get(p_tz text default null, p_lat float8 default null, p_lng float8 default null) returns jsonb
  language plpgsql security definer set search_path = public as
$$
declare me uuid := auth.uid(); w user_wallet; tz text; d date; o shop_days; c shop_config; nxt int; z text;
begin
  select * into c from shop_config;
  -- V10: josla tikai no vietas (serveris pats — cz_tz_at), ne no ierīces atsūtītā nosaukuma (p_tz paliek vecām versijām, netiek lietots)
  if p_lat is not null and p_lng is not null and cz_valid_point(p_lat, p_lng) then
    z := cz_tz_at(p_lat, p_lng);
    if z is not null and not exists (select 1 from pg_timezone_names where name = z) then z := null; end if;
  end if;
  if me is not null then
    perform wallet_lock(me);
    if z is not null then perform wallet_tz_note(me, p_lat, p_lng); end if;   -- pirmā reize — uzreiz; maiņa — reizi 7 dienās (Nr. 48)
    w := wallet_lock(me);
    tz := coalesce(w.coin_tz, 'Europe/Riga');
  else
    tz := coalesce(z, 'UTC');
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
revoke all on function public.shop_get(text, float8, float8) from public;
grant execute on function public.shop_get(text, float8, float8) to anon, authenticated;

delete from public.cz_migrations where seq = 62;
