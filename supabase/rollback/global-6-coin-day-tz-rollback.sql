-- Ceļa Zīmes — ATCELŠANA: global-6-coin-day-tz.sql (Nr. 48). Palaid TIKAI, ja pēc Nr. 48 kaut kas nestrādā.
--
-- KĀ PALAIST: Supabase → SQL Editor → New query → ielīmē visu šo failu → Run. Otrreiz palaists — atsakās (nav ko atcelt).
-- Ko dara: atjauno wallet_lock un wallet_award no coins-1.sql vārdu pa vārdam (monētu diena — atkal Rīgas laikā visiem), izdzēš joslu funkcijas un ģenerētās tabulas.
-- Datus nedzēš. Ja pēc Nr. 48 palaisti jaunāki faili — vispirms atcel tos (no jaunākā), citādi šis atsakās.
-- Pēc tam: supabase/status.sql no commit pirms Nr. 48 → „VISS KĀRTĪBĀ”.

do $$ begin
  if not exists (select 1 from public.cz_migrations where seq = 48) then
    raise exception 'Nr. 48 (global-6-coin-day-tz.sql) nav palaists — nav ko atcelt.';
  end if;
  if exists (select 1 from public.cz_migrations where seq >= 49) then
    raise exception 'Pēc Nr. 48 palaisti jaunāki faili — vispirms atcel tos (sk. MIGRATIONS.md).';
  end if;
end $$;

-- ---------- coins-1.sql (Nr. 19): wallet_lock, wallet_award ----------
-- Wallet row for a user (created on first use). Returns the row locked for update.
create or replace function public.wallet_lock(u uuid) returns public.user_wallet
  language plpgsql security definer set search_path = public as
$$
declare w user_wallet;
begin
  insert into user_wallet (user_id) values (u) on conflict (user_id) do nothing;
  select * into w from user_wallet where user_id = u for update;
  if w.earned_day is distinct from coin_today() then        -- new day: reset the daily counter
    update user_wallet set earned_day = coin_today(), earned_today = 0 where user_id = u returning * into w;
  end if;
  return w;
end
$$;

-- Award coins (trust factor + daily cap applied). Returns the number of coins actually paid.
create or replace function public.wallet_award(u uuid, amount int, why text, rid uuid) returns int
  language plpgsql security definer set search_path = public as
$$
declare w user_wallet; paid int;
begin
  if u is null or amount <= 0 then return 0; end if;
  w := wallet_lock(u);
  paid := floor(amount * coin_trust_factor(w.trust))::int;
  paid := greatest(0, least(paid, coin_daily_cap() - w.earned_today));
  if paid > 0 then
    update user_wallet set balance = balance + paid, earned_today = earned_today + paid,
      lifetime = lifetime + paid, updated_at = now() where user_id = u;
    insert into coin_ledger (user_id, delta, reason, report_id) values (u, paid, why, rid);
  end if;
  return paid;
end
$$;
revoke all on function public.wallet_lock(uuid) from public, anon, authenticated;
revoke all on function public.wallet_award(uuid, int, text, uuid) from public, anon, authenticated;

drop function if exists public.wallet_tz_note(uuid, float8, float8);
drop function if exists public.coin_day_in(text);
drop function if exists public.cz_tz_at(float8, float8);
drop function if exists public.cz_ring_dist_m(float8, float8, float8[]);
drop function if exists public.cz_pt_in_ring(float8, float8, float8[]);
drop table if exists public.cz_tz_names, public.cz_tz_grid, public.cz_lv_ring;   -- ģenerēti dati (no tz-lookup / robežām), ne lietotāju dati
-- user_wallet.coin_tz / coin_tz_at PALIEK (datus nedzēš; vecās funkcijas tās nelieto; Nr. 48 atkārtoti — tās atkal lieto)
delete from public.cz_migrations where seq = 48;

-- PĀRBAUDE PĒC PALAIŠANAS:
--   select max(seq) from public.cz_migrations;     -- 47
--   select public.coin_today();     -- Rīgas diena (kā pirms Nr. 48)
