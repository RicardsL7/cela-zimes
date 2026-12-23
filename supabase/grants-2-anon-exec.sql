-- Ceļa Zīmes — funkcijas, kas paredzētas tikai kontiem, bez konta (anon) izsaukt nevar; šofera Stripe konta ID tikai serverim
-- (audits 21.12, atradums Nr. 18).
--
-- KĀ PALAIST: VISPIRMS rezerves kopija (supabase/MIGRATIONS.md). Supabase → SQL Editor → New query → ielīmē visu šo failu → Run.
-- Var palaist atkārtoti (kamēr nav jaunāku). Palaist PĒC presence-3-viewers.sql (secība — supabase/ORDER.txt, Nr. 61).
-- IZVIETOŠANAS SECĪBA: VISPIRMS jaunā ride-pay (Edge Function, šis PR — izmanto ride_driver_acct_srv, bet bez tās strādā kā
-- agrāk), TAD šis fails. Pretējā secībā vecā ride-pay vairs nevar nolasīt šofera kontu (kartes maksājums — „nav pieslēdzis”).
-- Atcelšana — supabase/rollback/grants-2-anon-exec-rollback.sql.
--
-- Problēma: Supabase noklusējumā funkcijām dod EXECUTE arī anon / public. 10 funkcijām, kas paredzētas tikai kontiem (RLS
-- palīgi, trigeru funkcijas), bija anon izpilde (drošas, jo pārbauda auth.uid(), bet pretēji iecerei), un ride_driver_acct
-- atdeva pasažierim šofera Stripe konta ID (acct_…) tieši caur REST, lai gan ride-pay sola, ka „šofera konta ID netiek atdots”.
-- Kas mainās:
--   • RLS palīgi (is_request_owner, request_is_open, has_offer_on, matched_with, is_offer_party) — tikai authenticated;
--   • VISAS trigeru funkcijas (returns trigger, pašlaik 17: limit_messages, ride_guard_*, ride_payment_guard* …) — neviens
--     (trigeri darbojas kā līdz šim — izpildes tiesības pārbauda tikai trigera izveidē; tieši izsaukt tās nevar jebkurā gadījumā);
--   • ride_driver_acct_srv(oid, p_user_id) — tikai service_role (ride-pay); ride_driver_acct — vairs ne anon, ne authenticated.
--   Publiskās funkcijas (report_list, radar_list_area, traffic_now, shop_get, sign_check_list, fare_tariff, client_error …) —
--   kā līdz šim.

do $$ begin
  if to_regprocedure('public.cz_migration_begin(integer, text)') is null
     or not exists (select 1 from public.cz_migrations where seq = 60) then
    raise exception 'Vispirms palaid visus iepriekšējos failus līdz presence-3-viewers.sql (secība — supabase/ORDER.txt, Nr. 60).';
  end if;
end $$;
select public.cz_migration_begin(61, 'grants-2-anon-exec.sql');

-- RLS palīgi — tikai kontiem
revoke all on function public.is_request_owner(uuid) from public, anon;
revoke all on function public.request_is_open(uuid) from public, anon;
revoke all on function public.has_offer_on(uuid) from public, anon;
revoke all on function public.matched_with(uuid) from public, anon;
revoke all on function public.is_offer_party(uuid) from public, anon;
grant execute on function public.is_request_owner(uuid) to authenticated;
grant execute on function public.request_is_open(uuid) to authenticated;
grant execute on function public.has_offer_on(uuid) to authenticated;
grant execute on function public.matched_with(uuid) to authenticated;
grant execute on function public.is_offer_party(uuid) to authenticated;

-- Trigeru funkcijas — tieši neviens (visas public shēmas funkcijas, kas atgriež trigger)
do $$ declare f regprocedure; begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.prorettype = 'trigger'::regtype loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
end $$;

-- Šofera Stripe konts — tikai serverim (ride-pay ar servisa atslēgu; lietotājs — no pārbaudītas pieteikšanās)
create or replace function public.ride_driver_acct_srv(oid uuid, p_user_id uuid) returns text
  language sql stable security definer set search_path = public as
$$
  select d.acct from ride_offers o
    join ride_requests r on r.id = o.request_id
    join driver_accounts d on d.user_id = o.driver_id
  where o.id = oid and r.user_id = p_user_id and o.status = 'accepted'
$$;
revoke all on function public.ride_driver_acct_srv(uuid, uuid) from public, anon, authenticated;
grant execute on function public.ride_driver_acct_srv(uuid, uuid) to service_role;
revoke all on function public.ride_driver_acct(uuid) from public, anon, authenticated;

select public.cz_migration_done(61, 'grants-2-anon-exec.sql');

-- PĀRBAUDE PĒC PALAIŠANAS: supabase/status.sql → „VISS KĀRTĪBĀ”. Lietotnē: kartes maksājums braucienam (testa režīmā) strādā.
