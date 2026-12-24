-- Ceļa Zīmes — ATCELŠANA: places-1-user.sql (Nr. 68, lietotāju pievienotas vietas). Palaid TIKAI, ja pēc Nr. 68 kaut kas nestrādā.
--
-- KĀ PALAIST: Supabase → SQL Editor → New query → ielīmē visu šo failu → Run. Otrreiz palaists — atsakās (nav ko atcelt).
-- Ko dara: atceļ funkcijas (pievienot, balsot, vietas apgabalā, admin) un nakts tīrīšanu. Tabulas user_places un
-- user_place_votes paliek (datus nedzēš — audits 21.12 Nr. 20; lietotnei tās nav pieejamas — RLS bez politikām).
-- Bez nakts tīrīšanas glabāšanas termiņi (gaidošās 180 d., noraidītās 90 d., dzēstu kontu vietas) vairs neizpildās — ja
-- atcelšana ir uz ilgāku laiku, pirms tās palaid `select public.cz_user_places_cleanup();` un pēc tam izlem par tabulām.
-- Lietotne bez funkcijām vietu pievienošanu vienkārši nerāda. Ja pēc Nr. 68 palaisti jaunāki faili — vispirms atcel tos.
-- Pēc tam: supabase/status.sql no commit pirms Nr. 68 → „VISS KĀRTĪBĀ”.

do $$ begin
  if not exists (select 1 from public.cz_migrations where seq = 68) then
    raise exception 'Nr. 68 (places-1-user.sql) nav palaists — nav ko atcelt.';
  end if;
  if exists (select 1 from public.cz_migrations where seq >= 69) then
    raise exception 'Pēc Nr. 68 palaisti jaunāki faili — vispirms atcel tos (sk. MIGRATIONS.md).';
  end if;
end $$;

select cron.unschedule('cz-user-places') where exists (select 1 from cron.job where jobname = 'cz-user-places');
drop function if exists public.cz_user_places_cleanup();
drop function if exists public.admin_user_place_review(uuid, text);
drop function if exists public.admin_user_places(text);
drop function if exists public.user_places_near(double precision, double precision);
drop function if exists public.user_places_forget();
drop function if exists public.user_places_to_confirm(double precision, double precision);
drop function if exists public.user_place_vote(uuid, text, double precision, double precision, real, real, boolean);
drop function if exists public.user_place_vote(uuid, text, double precision, double precision);
drop function if exists public.user_place_recount(uuid);
drop function if exists public.user_place_status(public.user_places);
drop function if exists public.user_place_add(text, text, double precision, double precision, text);
drop function if exists public.user_place_name_err(text);

delete from public.cz_migrations where seq = 68;
