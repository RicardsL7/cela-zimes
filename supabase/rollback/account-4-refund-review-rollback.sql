-- Ceļa Zīmes — ATCELŠANA: account-4-refund-review.sql (Nr. 67, šofera konta dzēšana pēc atcelta samaksāta brauciena).
-- Palaid TIKAI, ja pēc Nr. 67 kaut kas nestrādā.
--
-- KĀ PALAIST: Supabase → SQL Editor → New query → ielīmē visu šo failu → Run. Otrreiz palaists — atsakās (nav ko atcelt).
-- Ko dara: atjauno account_delete_blockers no rides-24-refund-rule.sql vārdu pa vārdam. Datus nemaina.

do $$ begin
  if not exists (select 1 from public.cz_migrations where seq = 67) then
    raise exception 'Nr. 67 (account-4-refund-review.sql) nav palaists — nav ko atcelt.';
  end if;
  if exists (select 1 from public.cz_migrations where seq >= 68) then
    raise exception 'Pēc Nr. 67 palaisti jaunāki faili — vispirms atcel tos (sk. MIGRATIONS.md).';
  end if;
end $$;

-- ---------- rides-24-refund-rule.sql ----------
create or replace function public.account_delete_blockers(me uuid) returns jsonb
  language sql stable security definer set search_path = public as
$$
  with mine as (
    select o.id, o.status, o.trip, o.onboard_at, r.status as rstatus, r.depart_at,
           case when o.driver_id = me then 'driver' else 'passenger' end as role
    from ride_offers o join ride_requests r on r.id = o.request_id
    where me is not null and (o.driver_id = me or r.user_id = me)
  ), b as (
    -- Saskaņots brauciens vēl nav beidzies
    select 'active_ride' as kind, m.id, m.role, m.depart_at, null::timestamptz as until
    from mine m where m.status = 'accepted' and m.trip <> 'done' and m.rstatus in ('open', 'matched')
    union all
    -- Maksājuma lapa vēl derīga (Stripe Checkout sesija dzīvo līdz 24 h)
    select 'payment_open', m.id, m.role, m.depart_at, p.created_at + interval '24 hours'
    from mine m join ride_payments p on p.offer_id = m.id
    where p.status = 'created' and p.created_at > now() - interval '24 hours'
    union all
    -- Samaksāts, automātiskā atmaksa pienākas, bet nauda vēl nav atgriezta pilnībā (tas pats nosacījums kā ride_refund_candidates;
    -- Nr. 65: tikai, ja atcelts pirms izbraukšanas laika vai to atcēla šoferis — citādi atmaksa nav automātiska un nebloķē)
    select 'refund_due', m.id, m.role, m.depart_at, null
    from mine m join ride_payments p on p.offer_id = m.id
    where p.status = 'paid' and ride_auto_refund_ok(m.id)
  )
  select jsonb_build_object('ok', count(*) = 0,
    'blockers', coalesce(jsonb_agg(jsonb_build_object('kind', kind, 'offer_id', id, 'role', role, 'depart_at', depart_at, 'until', until)
                                   order by depart_at), '[]'::jsonb))
  from b
$$;
revoke all on function public.account_delete_blockers(uuid) from public, anon, authenticated;

delete from public.cz_migrations where seq = 67;
