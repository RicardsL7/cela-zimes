-- Ceļa Zīmes — šoferis nevar dzēst kontu, kamēr ar karti samaksāts brauciens atcelts bez automātiskas atmaksas un nav atmaksāts
-- (audits 21.12 Nr. 7, neatkarīgās pārbaudes 3. punkts; īpašnieka lēmums 23.12.2026; noteikumu 4. punkts, politikas 11. punkts).
--
-- KĀ PALAIST: VISPIRMS rezerves kopija (supabase/MIGRATIONS.md). Supabase → SQL Editor → New query → ielīmē visu šo failu → Run.
-- Var palaist atkārtoti (kamēr nav jaunāku). Palaist PĒC account-3-closures-retention.sql (secība — supabase/ORDER.txt, Nr. 67).
-- Atcelšana — supabase/rollback/account-4-refund-review-rollback.sql.
--
-- Problēma: pēc Nr. 65 brauciens, kas atcelts pēc izbraukšanas laika (arī termiņa atcelšana, ja šoferis neapstiprināja
-- iekāpšanu), netiek atmaksāts automātiski — atmaksā šoferis vai lietotnes sniedzējs pēc pasažiera ziņojuma. Bet šoferis varēja
-- uzreiz dzēst kontu: tad tiek slēgts arī viņa Stripe konts, un atmaksu vairs nevar izdarīt no šofera daļas.
-- Kas mainās: tikai account_delete_blockers (no rides-24-refund-rule.sql) — jauns iemesls 'refund_review' šoferim:
--   • ride_payments.status = 'paid' (nav atmaksāts), brauciens atcelts (piedāvājums vai pieprasījums) pirms iekāpšanas,
--     ride_auto_refund_ok = false, pasažieris nav dzēsis kontu;
--   • bloķē, kamēr pasažiera ziņojums par šo braucienu ir 'new', vai, ja neviens tā ziņojums nav izskatīts, 30 dienas pēc
--     atcelšanas (until — kad beigsies); izskatīts ziņojums ('reviewed' / 'closed') vai atmaksa — vairs nebloķē.
-- To pašu pārbaudi izmanto: lietotnes „Dzēst kontu”, ride-pay 'close' (Stripe konta slēgšana), anonīmo kontu tīrīšana.
-- Pasažiera konta dzēšanu šis nebloķē.

do $$ begin
  if to_regprocedure('public.cz_migration_begin(integer, text)') is null
     or not exists (select 1 from public.cz_migrations where seq = 66) then
    raise exception 'Vispirms palaid visus iepriekšējos failus līdz account-3-closures-retention.sql (secība — supabase/ORDER.txt, Nr. 66).';
  end if;
end $$;
select public.cz_migration_begin(67, 'account-4-refund-review.sql');

-- ---------- Konta dzēšanas pārbaude (no rides-24-refund-rule.sql; pievienots 'refund_review') ----------
create or replace function public.account_delete_blockers(me uuid) returns jsonb
  language sql stable security definer set search_path = public as
$$
  with mine as (
    select o.id, o.status, o.trip, o.onboard_at, r.status as rstatus, r.depart_at,
           case when o.driver_id = me then 'driver' else 'passenger' end as role,
           r.user_id as passenger_id,
           -- Nr. 67: kad atcelts (agrākā atzīme; ja atzīmes nav — izbraukšanas laiks)
           coalesce(least(case when o.status = 'cancelled' then o.cancelled_at end,
                          case when r.status = 'cancelled' then r.cancelled_at end), r.depart_at) as cancel_at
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
    union all
    -- Nr. 67 (audits 21.12 Nr. 7, īpašnieka lēmums 23.12; noteikumu 4. punkts): šoferis — ar karti samaksāts brauciens atcelts
    -- bez automātiskas atmaksas un nav atmaksāts. Bloķē, kamēr pasažiera ziņojums par šo braucienu gaida izskatīšanu ('new'),
    -- vai — ja neviens ziņojums vēl nav izskatīts — 30 dienas pēc atcelšanas (until). Beidzas, kad šoferis atmaksā („Atmaksāt”)
    -- vai lietotnes sniedzējs ziņojumu izskata ('reviewed' / 'closed').
    select 'refund_review', m.id, m.role, m.depart_at,
           case when q.pending then null else m.cancel_at + interval '30 days' end
    from mine m join ride_payments p on p.offer_id = m.id
    cross join lateral (
      select coalesce(bool_or(u.status = 'new'), false) as pending,
             coalesce(bool_or(u.status in ('reviewed', 'closed')), false) as reviewed
      from user_reports u where u.offer_id = m.id and u.reporter_id = m.passenger_id) q
    where m.role = 'driver' and p.status = 'paid'
      and (m.status = 'cancelled' or m.rstatus = 'cancelled')
      and m.onboard_at is null and m.trip in ('', 'coming', 'arrived')   -- pasažieris nebija iekāpis (kā ride_auto_refund_ok)
      and m.passenger_id is not null       -- pasažieris dzēsis kontu (arī savus ziņojumus) — vairs nebloķē
      and not ride_auto_refund_ok(m.id)
      and (q.pending or (not q.reviewed and m.cancel_at > now() - interval '30 days'))
  )
  select jsonb_build_object('ok', count(*) = 0,
    'blockers', coalesce(jsonb_agg(jsonb_build_object('kind', kind, 'offer_id', id, 'role', role, 'depart_at', depart_at, 'until', until)
                                   order by depart_at), '[]'::jsonb))
  from b
$$;
revoke all on function public.account_delete_blockers(uuid) from public, anon, authenticated;

select public.cz_migration_done(67, 'account-4-refund-review.sql');

-- PĀRBAUDE PĒC PALAIŠANAS: supabase/status.sql → „VISS KĀRTĪBĀ”.
