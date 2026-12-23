-- Ceļa Zīmes — automātiskā atmaksa tikai, ja brauciens atcelts pirms izbraukšanas laika vai to atcēla šoferis
-- (audits 21.12 Nr. 7, īpašnieka lēmums A, 22.12.2026; noteikumu 6. punkts).
--
-- KĀ PALAIST: VISPIRMS rezerves kopija (supabase/MIGRATIONS.md). Supabase → SQL Editor → New query → ielīmē visu šo failu → Run.
-- Var palaist atkārtoti (kamēr nav jaunāku). Palaist PĒC rides-23-coarse-metres.sql (secība — supabase/ORDER.txt, Nr. 65).
-- IZVIETOŠANAS SECĪBA: vispirms šis SQL, tad ride-pay (tā pārbauda ride_auto_refund_ok; ja funkcijas nav — automātiski neatmaksā).
-- Atcelšana — supabase/rollback/rides-24-refund-rule-rollback.sql.
--
-- Problēma: ja šoferis nenospieda „Pasažieris iekāpa”, ride_expire pēc 2 h braucienu atcēla → pilna automātiska atmaksa;
-- pasažieris pēc brauciena varēja pats atcelt → atmaksa. Kas mainās:
--   • ride_offers / ride_requests: cancelled_at, cancelled_by ('driver' | 'passenger' | 'system') — raksta TIKAI trigeris
--     ride_cancel_stamp, kad statuss kļūst 'cancelled' (klienta vērtības tiek pārrakstītas);
--   • ride_expire atceļ kā 'system';
--   • ride_auto_refund_ok(offer): pasažieris nebija iekāpis un pirmā atcelšana (piedāvājuma vai pieprasījuma) bija pirms norunātā
--     izbraukšanas laika (jebkurš: pasažieris, šoferis, konta dzēšana) vai to veica šoferis (arī vēlāk). Termiņš (ride_expire —
--     tikai pēc depart_at + 2 h) un vēlāka pasažiera atcelšana — nav automātiski (atmaksā šoferis ar „Atmaksāt” vai sniedzējs).
--     Atcelšanas pirms Nr. 65 (cancelled_at nav, ieraksts vecāks par Nr. 65 palaišanu) — kā līdz šim (tobrīd spēkā esošie
--     noteikumi: automātiski); jaunāks ieraksts bez atzīmes — nav automātiski.
--   • ride_refund_candidates un account_delete_blockers ('refund_due') — pēc ride_auto_refund_ok.

do $$ begin
  if to_regprocedure('public.cz_migration_begin(integer, text)') is null
     or not exists (select 1 from public.cz_migrations where seq = 64) then
    raise exception 'Vispirms palaid visus iepriekšējos failus līdz rides-23-coarse-metres.sql (secība — supabase/ORDER.txt, Nr. 64).';
  end if;
end $$;
select public.cz_migration_begin(65, 'rides-24-refund-rule.sql');

alter table public.ride_offers add column if not exists cancelled_at timestamptz;
alter table public.ride_offers add column if not exists cancelled_by text;
alter table public.ride_requests add column if not exists cancelled_at timestamptz;
alter table public.ride_requests add column if not exists cancelled_by text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'ride_offers_cancelled_by_check') then
    alter table public.ride_offers add constraint ride_offers_cancelled_by_check check (cancelled_by is null or cancelled_by in ('driver', 'passenger', 'system'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'ride_requests_cancelled_by_check') then
    alter table public.ride_requests add constraint ride_requests_cancelled_by_check check (cancelled_by is null or cancelled_by in ('driver', 'passenger', 'system'));
  end if;
end $$;

-- Kurš un kad atcēla. Tikai šis trigeris raksta šīs kolonnas: pārejā uz 'cancelled' — now() un loma pēc auth.uid();
-- servera funkcija ar cz.cancel_by = 'system' (ride_expire) vai bez lietotāja (service_role) — 'system'. Laiks — clock_timestamp().
create or replace function public.ride_cancel_stamp() returns trigger
  language plpgsql security definer set search_path = public as
$$
declare me uuid := auth.uid(); pas uuid; who text;
begin
  if new.status = 'cancelled' and (tg_op = 'INSERT' or old.status is distinct from 'cancelled') then
    if coalesce(current_setting('cz.cancel_by', true), '') = 'system' or me is null then who := 'system';
    elsif tg_table_name = 'ride_offers' then
      select r.user_id into pas from ride_requests r where r.id = new.request_id;
      who := case when me = new.driver_id then 'driver' when me = pas then 'passenger' else 'system' end;
    else
      who := case when me = new.user_id then 'passenger'
                  when exists (select 1 from ride_offers o where o.request_id = new.id and o.driver_id = me) then 'driver'
                  else 'system' end;
    end if;
    new.cancelled_at := clock_timestamp(); new.cancelled_by := who;   -- clock_timestamp: secība arī vienā transakcijā
  elsif tg_op = 'UPDATE' then
    new.cancelled_at := old.cancelled_at; new.cancelled_by := old.cancelled_by;   -- nevar mainīt ar roku
    -- (vecs atcelts ieraksts bez atzīmēm paliek bez tām — ride_auto_refund_ok to vērtē pēc agrākajiem noteikumiem)
    if new.status is distinct from 'cancelled' then new.cancelled_at := null; new.cancelled_by := null; end if;
  else
    new.cancelled_at := null; new.cancelled_by := null;
  end if;
  return new;
end
$$;
revoke all on function public.ride_cancel_stamp() from public, anon, authenticated;
-- „zz_” — pēc pārējiem BEFORE trigeriem (tie var mainīt statusu, piem. pieprasījuma atkalatvēršana)
drop trigger if exists zz_ride_offers_cancel_stamp on public.ride_offers;
create trigger zz_ride_offers_cancel_stamp before insert or update on public.ride_offers
  for each row execute function public.ride_cancel_stamp();
drop trigger if exists zz_ride_requests_cancel_stamp on public.ride_requests;
create trigger zz_ride_requests_cancel_stamp before insert or update on public.ride_requests
  for each row execute function public.ride_cancel_stamp();

-- Vai atmaksa pienākas automātiski (noteikumu 6. punkts)
create or replace function public.ride_auto_refund_ok(p_offer uuid) returns boolean
  language sql stable security definer set search_path = public as
$$
  select coalesce((
    select case
             -- atcelts pirms Nr. 65 (bez atzīmes, izveidots pirms Nr. 65) — agrākie noteikumi: automātiski. Jaunāks ieraksts bez
             -- atzīmes (piem. trigeris bija atslēgts) — nav automātiski (piesardzīgi)
             when (o.status = 'cancelled' and o.cancelled_at is null and o.created_at < m.at)
               or (r.status = 'cancelled' and r.cancelled_at is null and r.created_at < m.at) then true
             when (o.status = 'cancelled' and o.cancelled_at is null) or (r.status = 'cancelled' and r.cancelled_at is null) then false
             else (e.by = 'driver') or (e.at < r.depart_at)
           end
    from ride_offers o
    join ride_requests r on r.id = o.request_id
    cross join (select coalesce((select applied_at from cz_migrations where seq = 65), '-infinity'::timestamptz) as at) m
    left join lateral (
      select x.by, x.at from (values
        (case when o.status = 'cancelled' then o.cancelled_by end, case when o.status = 'cancelled' then o.cancelled_at end),
        (case when r.status = 'cancelled' then r.cancelled_by end, case when r.status = 'cancelled' then r.cancelled_at end)
      ) x(by, at)
      where x.at is not null
      order by x.at, x.by = 'driver'                -- vienāds laiks (viena darbība) — šoferis pēdējais (piesardzīgi)
      limit 1) e on true
    where o.id = p_offer and o.onboard_at is null and o.trip in ('', 'coming', 'arrived')
      and (o.status = 'cancelled' or r.status = 'cancelled')), false)
$$;
revoke all on function public.ride_auto_refund_ok(uuid) from public, anon, authenticated;
grant execute on function public.ride_auto_refund_ok(uuid) to service_role;

-- ---------- Termiņš (no rides-4-expire.sql; pievienots tikai cz.cancel_by) ----------
create or replace function public.ride_expire() returns int
  language plpgsql security definer set search_path = public as
$$
declare n int := 0; k int; ids uuid[]; rids uuid[]; prev text;
begin
  -- Nr. 65: atcelšanas, ko veic šī funkcija (termiņš), ir „system” — automātiskai atmaksai tās neder (ride_cancel_stamp).
  -- Beigās atjauno iepriekšējo vērtību (citas atcelšanas tajā pašā transakcijā paliek kā bija).
  prev := current_setting('cz.cancel_by', true);
  perform set_config('cz.cancel_by', 'system', true);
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

  perform set_config('cz.cancel_by', coalesce(prev, ''), true);
  return n;
end
$$;
revoke all on function public.ride_expire() from public, anon;
grant execute on function public.ride_expire() to authenticated;

-- ---------- Automātiskās atmaksas saraksts (no rides-15-trip.sql) ----------
create or replace function public.ride_refund_candidates() returns setof uuid
  language sql stable security definer set search_path = public as
$$
  select p.offer_id from ride_payments p
    join ride_offers o on o.id = p.offer_id
    join ride_requests r on r.id = o.request_id
  where (o.driver_id = auth.uid() or r.user_id = auth.uid())
    and p.created_at > now() - interval '60 days'
    and ride_auto_refund_ok(o.id)                -- Nr. 65: atcelts pirms izbraukšanas laika vai šoferis
  order by p.created_at desc
  limit 20
$$;
revoke all on function public.ride_refund_candidates() from public, anon;
grant execute on function public.ride_refund_candidates() to authenticated;

-- ---------- Konta dzēšanas pārbaude (no account-1-delete.sql) ----------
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

select public.cz_migration_done(65, 'rides-24-refund-rule.sql');

-- PĀRBAUDE PĒC PALAIŠANAS: supabase/status.sql → „VISS KĀRTĪBĀ”.
