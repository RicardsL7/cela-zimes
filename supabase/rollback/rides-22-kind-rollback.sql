-- Ceļa Zīmes — ATCELŠANA: rides-22-kind.sql (Nr. 58, „Braucieni”: „Pa ceļam” / „Taksis”).
-- Palaid TIKAI, ja pēc Nr. 58 kaut kas nestrādā.
--
-- KĀ PALAIST: Supabase → SQL Editor → New query → ielīmē visu šo failu → Run. Otrreiz palaists — atsakās (nav ko atcelt).
-- Ko dara: atjauno ride_offer_price_check, ride_requests_open un ride_requests_coarse no fares-1-tariff.sql (Nr. 39) vārdu pa
-- vārdam, izdzēš ride_request_kind_check trigeri, cz_taxi_ok, ride_request_kind un cz_taxi_rings (visi pieprasījumi atkal vienā
-- sarakstā; cenu atkal nosaka šofera licence). Kolonna ride_requests.kind paliek (datus nedzēš — audits 21.12 Nr. 20); atvērtie
-- „Taksis” pieprasījumi tiek atcelti (bez Nr. 58 tos varētu pieņemt šoferis bez licences).
-- Pēc tam: supabase/status.sql no commit pirms Nr. 58 → „VISS KĀRTĪBĀ”.

do $$ begin
  if not exists (select 1 from public.cz_migrations where seq = 58) then
    raise exception 'Nr. 58 (rides-22-kind.sql) nav palaists — nav ko atcelt.';
  end if;
  if exists (select 1 from public.cz_migrations where seq >= 59) then
    raise exception 'Pēc Nr. 58 palaisti jaunāki faili — vispirms atcel tos (sk. MIGRATIONS.md).';
  end if;
end $$;

-- ---------- fares-1-tariff.sql (Nr. 39): ride_offer_price_check ----------
create or replace function public.ride_offer_price_check() returns trigger
  language plpgsql set search_path = public as
$$
declare cap int; q jsonb;
begin
  if tg_op = 'UPDATE' then
    if new.price_cents is distinct from old.price_cents then
      raise exception 'Cenu pēc piedāvājuma nosūtīšanas mainīt nevar';
    end if;
    new.fare := old.fare;
    return new;
  end if;
  if public.ride_driver_licensed(new.driver_id) then
    q := public.ride_fare_quote(new.request_id);
    if q is null then raise exception 'Brauciens nav atrasts'; end if;
    new.price_cents := (q ->> 'total')::int;                      -- tarifs; šofera ievadītā summa netiek ņemta
    new.fare := q;
    return new;
  end if;
  new.fare := null;
  if new.price_cents is not null then
    cap := public.ride_fare_cap_cents(new.request_id);
    if cap is null or new.price_cents > cap then
      raise exception 'Cena pārsniedz maksimālo (% EUR)', round(cap / 100.0, 2);
    end if;
    new.fare := jsonb_build_object('kind', 'share', 'cap', cap);
  end if;
  return new;
end
$$;

-- ---------- fares-1-tariff.sql (Nr. 39): šoferu saraksti ----------
drop function if exists public.ride_requests_open(float8, float8, float8, float8, text);
drop function if exists public.ride_requests_open(float8, float8, float8, float8);
drop function if exists public.ride_requests_coarse(uuid[]);

create function public.ride_requests_open(p_s float8 default null, p_w float8 default null,
                                          p_n float8 default null, p_e float8 default null)
  returns table (id uuid, from_lat float8, from_lng float8, from_area text, to_lat float8, to_lng float8, to_area text,
                 depart_at timestamptz, seats smallint, status text, created_at timestamptz, mine boolean,
                 pas_avg numeric, pas_count int, pas_rides int, cap_cents int, fare jsonb)
  language sql stable security definer set search_path = public as
$$
  select r.id,
         round(r.from_lat::numeric * 100) / 100, round(r.from_lng::numeric * 60) / 60, ride_area(r.from_name),
         round(r.to_lat::numeric * 100) / 100,   round(r.to_lng::numeric * 60) / 60,   ride_area(r.to_name),
         r.depart_at, r.seats, r.status, r.created_at, r.user_id = auth.uid(),
         s.avg, coalesce(s.count, 0), coalesce(s.rides, 0),
         ride_cost_cap(r.from_lat, r.from_lng, r.to_lat, r.to_lng),
         ride_fare_quote(r.id)
  from ride_requests r
  left join lateral (select * from rating_summary(array[r.user_id])) s on true
  where auth.uid() is not null
    and r.status = 'open' and r.depart_at >= now() - interval '30 minutes'
    and (p_s is null or r.from_lat between p_s and p_n) and (p_w is null or r.from_lng between p_w and p_e)
  order by r.depart_at
  limit 200
$$;
revoke all on function public.ride_requests_open(float8, float8, float8, float8) from public, anon;
grant execute on function public.ride_requests_open(float8, float8, float8, float8) to authenticated;

create function public.ride_requests_coarse(ids uuid[])
  returns table (id uuid, from_lat float8, from_lng float8, from_area text, to_lat float8, to_lng float8, to_area text,
                 depart_at timestamptz, seats smallint, status text, created_at timestamptz, mine boolean,
                 pas_avg numeric, pas_count int, pas_rides int, cap_cents int, fare jsonb)
  language sql stable security definer set search_path = public as
$$
  select r.id,
         round(r.from_lat::numeric * 100) / 100, round(r.from_lng::numeric * 60) / 60, ride_area(r.from_name),
         round(r.to_lat::numeric * 100) / 100,   round(r.to_lng::numeric * 60) / 60,   ride_area(r.to_name),
         r.depart_at, r.seats, r.status, r.created_at, r.user_id = auth.uid(),
         s.avg, coalesce(s.count, 0), coalesce(s.rides, 0),
         ride_cost_cap(r.from_lat, r.from_lng, r.to_lat, r.to_lng),
         ride_fare_quote(r.id)
  from ride_requests r
  left join lateral (select * from rating_summary(array[r.user_id])) s on true
  where auth.uid() is not null and r.id = any(coalesce(ids[1:100], '{}'))
    and (r.status = 'open' or exists (select 1 from ride_offers o where o.request_id = r.id and o.driver_id = auth.uid()))
$$;
revoke all on function public.ride_requests_coarse(uuid[]) from public, anon;
grant execute on function public.ride_requests_coarse(uuid[]) to authenticated;

drop trigger if exists ride_request_kind on public.ride_requests;
drop function if exists public.ride_request_kind_check();
drop function if exists public.ride_request_kind(uuid);
drop function if exists public.cz_taxi_ok(float8, float8);
drop table if exists public.cz_taxi_rings;
-- Audits 21.12 Nr. 20: kolonnu kind (ar tās pārbaudi) NEizmet — MIGRATIONS.md: atcelšana datus nedzēš; vecās funkcijas to
-- neredz, jauni pieprasījumi saņem noklusējumu 'share'; atkārtoti palaižot Nr. 58, „Taksis” pieprasījumi nepazūd.
-- Atvērtos „Taksis” pieprasījumus atceļ (statuss, ne dzēšana): bez Nr. 58 tos varētu pieņemt šoferis bez pārvadātāja licences.
update public.ride_requests set status = 'cancelled' where kind = 'taxi' and status = 'open';
delete from public.cz_migrations where seq = 58;

-- PĀRBAUDE PĒC PALAIŠANAS:
--   select max(seq) from public.cz_migrations;                          -- 57
--   select to_regclass('public.cz_taxi_rings');                         -- null
