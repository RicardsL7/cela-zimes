-- Ceļa Zīmes — ATCELŠANA: rides-24-refund-rule.sql (Nr. 65, automātiskās atmaksas noteikums).
-- Palaid TIKAI, ja pēc Nr. 65 kaut kas nestrādā. PIRMS tam — ride-pay atpakaļ uz versiju bez ride_auto_refund_ok.
--
-- KĀ PALAIST: Supabase → SQL Editor → New query → ielīmē visu šo failu → Run. Otrreiz palaists — atsakās (nav ko atcelt).
-- Ko dara: atjauno ride_expire (rides-4-expire.sql), ride_refund_candidates (rides-15-trip.sql), account_delete_blockers
-- (account-1-delete.sql) vārdu pa vārdam, noņem trigerus un ride_auto_refund_ok. Kolonnas cancelled_at / cancelled_by
-- PALIEK (dati netiek dzēsti; vecais kods tās neizmanto).

do $$ begin
  if not exists (select 1 from public.cz_migrations where seq = 65) then
    raise exception 'Nr. 65 (rides-24-refund-rule.sql) nav palaists — nav ko atcelt.';
  end if;
  if exists (select 1 from public.cz_migrations where seq >= 66) then
    raise exception 'Pēc Nr. 65 palaisti jaunāki faili — vispirms atcel tos (sk. MIGRATIONS.md).';
  end if;
end $$;

-- ---------- rides-4-expire.sql ----------
create or replace function public.ride_expire() returns int
  language plpgsql security definer set search_path = public as
$$
declare n int := 0; k int; ids uuid[]; rids uuid[];
begin
  -- 4. Ceļā pārāk ilgi bez ziņām → pabeigts
  with x as (
    update ride_offers o set trip = 'done'
    from ride_requests r
    where r.id = o.request_id and o.status = 'accepted' and o.trip = 'onboard'
      and greatest(r.depart_at, coalesce(o.drv_at, r.depart_at)) < now() - interval '4 hours'
    returning o.request_id)
  update ride_requests set status = 'done' where id in (select request_id from x) and status <> 'done';
  get diagnostics k = row_count; n := n + k;

  -- 3. Saskaņots, bet nesācies → abi atcelti
  --    (piedāvājuma atcelšana caur trigeri pieprasījumu atver no jauna, tāpēc pēc tam to atceļam)
  select coalesce(array_agg(o.id), '{}'), coalesce(array_agg(o.request_id), '{}') into ids, rids
  from ride_offers o join ride_requests r on r.id = o.request_id
  where o.status = 'accepted' and o.trip in ('', 'coming', 'arrived')
    and r.depart_at < now() - interval '2 hours'
    and coalesce(o.drv_at, r.depart_at) < now() - interval '1 hour';
  update ride_offers set status = 'cancelled' where id = any(ids);
  get diagnostics k = row_count; n := n + k;
  update ride_requests set status = 'cancelled' where id = any(rids) and status in ('open', 'matched');

  -- 1. Neviens nav pieņēmis → pieprasījums atcelts
  update ride_requests set status = 'cancelled'
  where status = 'open' and depart_at < now() - interval '1 hour';
  get diagnostics k = row_count; n := n + k;

  -- 2. Neatbildēti piedāvājumi → noraidīti
  update ride_offers o set status = 'declined'
  from ride_requests r
  where r.id = o.request_id and o.status = 'pending'
    and (r.status <> 'open' or r.depart_at < now() - interval '1 hour');
  get diagnostics k = row_count; n := n + k;

  return n;
end
$$;
revoke all on function public.ride_expire() from public, anon;
grant execute on function public.ride_expire() to authenticated;

-- ---------- rides-15-trip.sql ----------
create or replace function public.ride_refund_candidates() returns setof uuid
  language sql stable security definer set search_path = public as
$$
  select p.offer_id from ride_payments p
    join ride_offers o on o.id = p.offer_id
    join ride_requests r on r.id = o.request_id
  where (o.driver_id = auth.uid() or r.user_id = auth.uid())
    and p.created_at > now() - interval '60 days'
    and (o.status = 'cancelled' or r.status = 'cancelled')
    and o.onboard_at is null and o.trip in ('', 'coming', 'arrived')
  order by p.created_at desc
  limit 20
$$;
revoke all on function public.ride_refund_candidates() from public, anon;
grant execute on function public.ride_refund_candidates() to authenticated;

-- ---------- account-1-delete.sql ----------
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
    -- Samaksāts, atcelts pirms iekāpšanas, bet nauda vēl nav atgriezta pilnībā (tas pats nosacījums kā ride_refund_candidates)
    select 'refund_due', m.id, m.role, m.depart_at, null
    from mine m join ride_payments p on p.offer_id = m.id
    where p.status = 'paid' and (m.status = 'cancelled' or m.rstatus = 'cancelled')
      and m.onboard_at is null and m.trip in ('', 'coming', 'arrived')
  )
  select jsonb_build_object('ok', count(*) = 0,
    'blockers', coalesce(jsonb_agg(jsonb_build_object('kind', kind, 'offer_id', id, 'role', role, 'depart_at', depart_at, 'until', until)
                                   order by depart_at), '[]'::jsonb))
  from b
$$;
revoke all on function public.account_delete_blockers(uuid) from public, anon, authenticated;

drop trigger if exists zz_ride_offers_cancel_stamp on public.ride_offers;
drop trigger if exists zz_ride_requests_cancel_stamp on public.ride_requests;
drop function if exists public.ride_cancel_stamp();
drop function if exists public.ride_auto_refund_ok(uuid);

delete from public.cz_migrations where seq = 65;
