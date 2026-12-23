-- Ceļa Zīmes — veikals bez konta: diena pēc UTC, klienta koordinātām netic (audits 21.12, atradums Nr. 22).
--
-- KĀ PALAIST: VISPIRMS rezerves kopija (supabase/MIGRATIONS.md). Supabase → SQL Editor → New query → ielīmē visu šo failu → Run.
-- Var palaist atkārtoti (kamēr nav jaunāku). Palaist PĒC grants-2-anon-exec.sql (secība — supabase/ORDER.txt, Nr. 62).
-- Atcelšana — supabase/rollback/shop-3-anon-utc-rollback.sql.
--
-- Problēma: shop_get bez konta noteica joslu pēc atsūtītām koordinātām — ar Kiribati (UTC+14) koordinātām bija redzams rītdienas
-- piedāvājums (pirkt bez konta nevar). Lietotne bez konta vietu vairs nesūta (PR #65, īpašnieka lēmums A 22.12: maiņas laiku rāda
-- telefona laikā). Kas mainās: bez konta p_lat / p_lng netiek ņemti vērā → UTC diena. Kontam — kā līdz šim (Nr. 55).

do $$ begin
  if to_regprocedure('public.cz_migration_begin(integer, text)') is null
     or not exists (select 1 from public.cz_migrations where seq = 61) then
    raise exception 'Vispirms palaid visus iepriekšējos failus līdz grants-2-anon-exec.sql (secība — supabase/ORDER.txt, Nr. 61).';
  end if;
end $$;
select public.cz_migration_begin(62, 'shop-3-anon-utc.sql');

create or replace function public.shop_get(p_tz text default null, p_lat float8 default null, p_lng float8 default null) returns jsonb
  language plpgsql security definer set search_path = public as
$$
declare me uuid := auth.uid(); w user_wallet; tz text; d date; o shop_days; c shop_config; nxt int; z text;
begin
  select * into c from shop_config;
  -- V10: josla tikai no vietas (serveris pats — cz_tz_at), ne no ierīces atsūtītā nosaukuma (p_tz paliek vecām versijām, netiek lietots)
  -- Nr. 62 (audits 21.12 Nr. 22): vietu ņem vērā TIKAI kontam — bez konta lietotne vietu nesūta (PR #65), un svešas koordinātas
  -- (piem. Kiribati +14 h) ļāva redzēt rītdienas piedāvājumu; bez konta — UTC diena (lietotne maiņas laiku rāda telefona laikā)
  if me is not null and p_lat is not null and p_lng is not null and cz_valid_point(p_lat, p_lng) then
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

select public.cz_migration_done(62, 'shop-3-anon-utc.sql');

-- PĀRBAUDE PĒC PALAIŠANAS: supabase/status.sql → „VISS KĀRTĪBĀ”. Bez konta: select shop_get(null, 35.68, 139.69) ->> 'tz' → UTC.
