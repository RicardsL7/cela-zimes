-- Ceļa Zīmes — ATCELŠANA: grants-2-anon-exec.sql (Nr. 61, anon izpilde un šofera Stripe konts).
-- Palaid TIKAI, ja pēc Nr. 61 kaut kas nestrādā.
--
-- KĀ PALAIST: Supabase → SQL Editor → New query → ielīmē visu šo failu → Run. Otrreiz palaists — atsakās (nav ko atcelt).
-- Ko dara: atjauno iepriekšējās tiesības (RLS palīgi un trigeru funkcijas — public; ride_driver_acct — anon, authenticated) un izmet
-- ride_driver_acct_srv. Datus nemaina. (Jaunā ride-pay bez ride_driver_acct_srv strādā kā agrāk.)

do $$ begin
  if not exists (select 1 from public.cz_migrations where seq = 61) then
    raise exception 'Nr. 61 (grants-2-anon-exec.sql) nav palaists — nav ko atcelt.';
  end if;
  if exists (select 1 from public.cz_migrations where seq >= 62) then
    raise exception 'Pēc Nr. 61 palaisti jaunāki faili — vispirms atcel tos (sk. MIGRATIONS.md).';
  end if;
end $$;

grant execute on function public.is_request_owner(uuid) to public;
grant execute on function public.request_is_open(uuid) to public;
grant execute on function public.has_offer_on(uuid) to public;
grant execute on function public.matched_with(uuid) to public;
grant execute on function public.is_offer_party(uuid) to public;
-- Trigeru funkcijas, kurām pirms Nr. 61 bija izpilde visiem (pārējām jau agrāk bija atņemta — tās neaiztiek)
grant execute on function public.limit_messages() to public;
grant execute on function public.limit_open_requests() to public;
grant execute on function public.reopen_on_cancel() to public;
grant execute on function public.ride_rating_fill() to public;
grant execute on function public.user_report_fill() to public;
grant execute on function public.ride_guard_participants() to public;
grant execute on function public.ride_guard_request_started() to public;
grant execute on function public.ride_guard_status() to public;
grant execute on function public.ride_guard_trip() to public;
grant execute on function public.ride_offer_mark_accepted() to public;
grant execute on function public.ride_offer_price_check() to public;
grant execute on function public.ride_offer_responded() to public;
grant execute on function public.ride_payment_attempt_guard() to public;
grant execute on function public.ride_payment_guard() to public;
grant execute on function public.ride_payment_guard_ins() to public;
grant execute on function public.ride_request_kind_check() to public;
grant execute on function public.ride_request_route_check() to public;
-- Pirms Nr. 61 produkcijā anon to varēja izpildīt (Supabase noklusējums; vecais status.sql to gaida) — atjauno tieši tā
grant execute on function public.ride_driver_acct(uuid) to anon, authenticated;
drop function if exists public.ride_driver_acct_srv(uuid, uuid);

delete from public.cz_migrations where seq = 61;
