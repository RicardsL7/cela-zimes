-- Ceļa Zīmes — tabulu tiesības: lietotnei tikai tās darbības, ko tā tiešām dara (audits 2, B24 — 28.11.2026).
--
-- KĀ PALAIST: Supabase → SQL Editor → New query → ielīmē visu šo failu → Run. Var palaist atkārtoti (kamēr nav jaunāku).
-- Palaist PĒC reports-2-vote-once.sql (secība — supabase/ORDER.txt, Nr. 38).
--
-- Problēma: Supabase pēc noklusējuma katrai jaunai tabulai iedod lomām anon (bez konta) un authenticated (ar kontu)
-- VISAS tiesības (SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER). Līdz šim no datu noplūdes sargāja
-- tikai RLS (tabulās bez politikām — nekas nav atļauts). Taču:
--   • TRUNCATE RLS neievēro — tas ir tikai viena „grant” attāluma no tā, ka kāds var iztukšot tabulu;
--   • tabulas, kuras lietotne lieto TIKAI caur funkcijām (maciņš, monētu žurnāls, ziņojumi, klātbūtne, statistika,
--     admini u.c.), nevienam nav jābūt pieejamām tieši — ja kādreiz kāds pievienos politiku vai izslēgs RLS, tās
--     uzreiz būtu atvērtas;
--   • jaunas tabulas automātiski saņemtu visas tiesības.
--
-- Labojums:
--   1) visām public tabulām noņem VISAS anon un authenticated tiesības (arī kolonnu tiesības);
--   2) authenticated atpakaļ iedod tikai to, ko lietotne (rides.js, auth.js, traffic-gl.js) un ride-pay ar lietotāja
--      pieteikšanos tiešām izmanto (skat. tabulu zemāk). anon (bez konta) tabulām tieši netiek klāt vispār —
--      viss, kas pieejams bez konta (ziņojumu saraksts, radari, satiksme), iet caur funkcijām;
--   3) jaunām tabulām (ko izveido postgres) anon / authenticated tiesības vairs netiek dotas automātiski —
--      katrai jaunai tabulai, kuru lietotne lieto tieši, tās jāpiešķir migrācijā ar roku (supabase/MIGRATIONS.md).
-- service_role (servera funkcijas) un funkciju (security definer) darbību tas nemaina.
-- RLS politikas paliek kā bija — tiesības ir otrs, neatkarīgs slānis.

do $$ begin
  if to_regprocedure('public.cz_migration_begin(integer, text)') is null
     or to_regprocedure('public.client_error(jsonb)') is null
     or not exists (select 1 from pg_proc where proname = 'report_vote' and pronamespace = 'public'::regnamespace) then
    raise exception 'Vispirms palaid visus iepriekšējos failus līdz reports-2-vote-once.sql (secība — supabase/ORDER.txt).';
  end if;
end $$;
select public.cz_migration_begin(38, 'grants-1-tables.sql');

-- 1) Viss nost (tabulu un kolonnu tiesības) — lietotnes lomām visās public tabulās
revoke all on all tables in schema public from anon, authenticated;

-- 2) Tikai vajadzīgais (tikai ar kontu). Rindas joprojām ierobežo RLS politikas.
--    tabula             darbības                     kas lieto
grant select, insert, update on public.profiles       to authenticated;   -- rides.js: vārds, auto (upsert)
grant select, insert, update on public.contacts       to authenticated;   -- rides.js: tālrunis (upsert)
grant select, insert         on public.ride_requests  to authenticated;   -- rides.js: brauciena pieprasījums
grant update (status)        on public.ride_requests  to authenticated;   --   A01: mainīt drīkst tikai statusu
grant select, insert         on public.ride_offers    to authenticated;   -- rides.js: piedāvājumi; ride-pay
grant update (status)        on public.ride_offers    to authenticated;   --   A01: mainīt drīkst tikai statusu
grant select, insert         on public.ride_messages  to authenticated;   -- rides.js: tērzēšana
grant select, insert         on public.ride_ratings   to authenticated;   -- rides.js: vērtējumi
grant insert                 on public.user_reports   to authenticated;   -- rides.js: sūdzība (return=minimal — lasīt nevajag)
grant select, insert         on public.user_consents  to authenticated;   -- auth.js, traffic-gl.js: piekrišanas
grant select, delete         on public.driver_accounts to authenticated;  -- rides.js, ride-pay: šofera Stripe konts
grant select                 on public.ride_payments  to authenticated;   -- ride-pay: maksājuma stāvoklis (raksta tikai funkcijas)
-- Pārējās tabulas (user_wallet, coin_ledger, reports, report_votes, report_types, radar_signs, user_presence,
-- traffic_samples, traffic_quota, skins, user_skins, stat_daily, stat_meta, user_stat_counters, app_admins,
-- app_admin_pending, account_aliases, account_closures, account_transfers, client_errors, stripe_events,
-- presence_viewers, radar_votes, cz_migrations, cz_cleanup_runs) — tikai caur funkcijām, tieši — neviens.

-- 3) Jaunām tabulām — nekādu automātisku tiesību lietotnes lomām
alter default privileges in schema public revoke all on tables from anon, authenticated;

select public.cz_migration_done(38, 'grants-1-tables.sql');

-- PĀRBAUDE PĒC PALAIŠANAS:
--   supabase/status.sql → „VISS KĀRTĪBĀ” (tā pārbauda arī TRUNCATE / REFERENCES / TRIGGER un to, ka nevienai citai
--   tabulai lietotnes lomām tiesību nav)
--   Lietotnē: „Kopā” → izveido braucienu, piedāvājumu, tērzē — viss strādā kā iepriekš.
-- ATCELŠANA: NEatdod „grant all” visam (tas atvērtu arī stripe_events, client_errors u.c., kurām tiesību nebija nekad).
--   Ja lietotnē kāda darbība atsakās ar „permission denied for table X”, iedod tieši to vienu darbību, piem.:
--     grant select on public.X to authenticated;
--   un pieraksti to šajā failā (2. daļā), lai status.sql un testi to zinātu.
