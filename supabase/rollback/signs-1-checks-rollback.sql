-- Ceļa Zīmes — ATCELŠANA: signs-1-checks.sql (Nr. 53). Palaid TIKAI, ja pēc Nr. 53 kaut kas nestrādā.
--
-- KĀ PALAIST: Supabase → SQL Editor → New query → ielīmē visu šo failu → Run. Otrreiz palaists — atsakās (nav ko atcelt).
-- Ko dara: atceļ zīmju pārbaudes funkcijas (sign_check, sign_check_list), nakts tīrīšanu un monētu iemeslu „sign_check”.
-- Datus nedzēš. Ja pēc Nr. 53 palaisti jaunāki faili — vispirms atcel tos (no jaunākā), citādi šis atsakās.
-- Pēc tam: supabase/status.sql no commit pirms Nr. 53 → „VISS KĀRTĪBĀ”.

do $$ begin
  if not exists (select 1 from public.cz_migrations where seq = 53) then
    raise exception 'Nr. 53 (signs-1-checks.sql) nav palaists — nav ko atcelt.';
  end if;
  if exists (select 1 from public.cz_migrations where seq >= 54) then
    raise exception 'Pēc Nr. 53 palaisti jaunāki faili — vispirms atcel tos (sk. MIGRATIONS.md).';
  end if;
end $$;

-- Funkcijas un nakts tīrīšana prom (lietotne bez tām zīmju pārbaudi vienkārši nerāda; atbildes / kopsavilkums paliek tabulās)
do $$ begin perform cron.unschedule('cz-sign-checks'); exception when others then null; end $$;
drop function if exists public.sign_check(text, text, double precision, double precision, double precision, double precision, real, real, boolean);
drop function if exists public.sign_check(text, text, double precision, double precision, double precision, double precision, real, real, boolean, boolean);   -- K3
drop function if exists public.sign_check_account_err(uuid);
drop function if exists public.sign_check_min_account_days();
drop function if exists public.sign_check_list(double precision, double precision, double precision, double precision);
drop function if exists public.cz_sign_checks_cleanup();
drop function if exists public.sign_check_status(public.sign_check_sum);
-- Monētu žurnāla iemesli — kā pirms Nr. 53 (ar veikala 'streak', 'refund' — K4) (NOT VALID: jau esošās 'sign_check' rindas paliek, jaunas nevar rasties)
alter table public.coin_ledger drop constraint if exists coin_ledger_reason_check;
alter table public.coin_ledger add constraint coin_ledger_reason_check
  check (reason in ('answer', 'author_bonus', 'purchase', 'merge', 'admin', 'streak', 'refund')) not valid;

-- Tabulas sign_checks un sign_check_sum paliek (dati); ja tās vairs nevajag — dzēš īpašnieks pats.
delete from public.cz_migrations where seq = 53;

-- PĀRBAUDE PĒC PALAIŠANAS:
--   select max(seq) from public.cz_migrations;     -- 52
--   select to_regprocedure('public.sign_check(text, text, double precision, double precision, double precision, double precision, real, real, boolean, boolean)');   -- null
