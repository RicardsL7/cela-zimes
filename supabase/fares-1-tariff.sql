-- Ceļa Zīmes — braucienu cena pēc tarifa licencētiem pārvadātājiem (29.11.2026, īpašnieka lēmums „B — īsts pārvadājums”).
--
-- KĀ PALAIST: Supabase → SQL Editor → New query → ielīmē visu šo failu → Run. Var palaist atkārtoti (kamēr nav jaunāku).
-- Palaist PĒC grants-1-tables.sql (secība — supabase/ORDER.txt, Nr. 39).
--
-- Divi režīmi:
--   • LICENCĒTS PĀRVADĀTĀJS (īpašnieks apstiprinājis — admin.html → „Šoferi”): cenu aprēķina datubāze pēc tarifa,
--     šoferis to mainīt nevar: iekāpšana + km × likme + minūtes × likme, ne mazāk par minimumu. Cena tiek fiksēta,
--     kad šoferis nosūta piedāvājumu, un pasažieris to (ar sadalījumu) redz pirms pieņemšanas.
--   • BEZ LICENCES: kā līdz šim — kopbrauciens, tikai ceļa izdevumu daļa (rides-19-cost-share.sql, ride_fare_cap_cents).
-- Kāpēc: Autopārvadājumu likums — pārvadājums par maksu profesionālas darbības veidā ir komercpārvadājums (vajag ATD
-- speciālo atļauju un transportlīdzekļa licences kartīti); platformai, kas piedāvā neatbilstošu pārvadātāju, — naudas
-- sods (57.¹ p.). Tāpēc tarifa cenu var prasīt tikai īpašnieka pārbaudīts pārvadātājs.
--
-- Attālums un laiks: ja pasažiera lietotne pieprasījumam pievienoja maršrutu (route_m, route_s no maršruta servera),
-- izmanto to (datubāze pārbauda, ka tas ir ticams); citādi — taisnā līnija × 1,3 un aptuvens laiks
-- (pirmie 10 km — 2 min/km, tālāk — 1 min/km).
-- Tarifs — tabulā fare_tariffs (vienā rindā). Mainīt: update public.fare_tariffs set per_km_cents = 55 where id = 'default';
-- Jau nosūtītie piedāvājumi saglabā savu cenu un tarifu (ride_offers.fare).

do $$ begin
  if to_regprocedure('public.cz_migration_begin(integer, text)') is null
     or to_regprocedure('public.ride_fare_cap_cents(uuid)') is null
     or to_regprocedure('public.is_app_admin()') is null then
    raise exception 'Vispirms palaid visus iepriekšējos failus līdz grants-1-tables.sql (secība — supabase/ORDER.txt).';
  end if;
end $$;
select public.cz_migration_begin(39, 'fares-1-tariff.sql');

-- ---------- 1) Tarifs ----------
create table if not exists public.fare_tariffs (
  id            text primary key check (id = 'default'),
  base_cents    int not null check (base_cents between 0 and 2000),       -- iekāpšana
  per_km_cents  int not null check (per_km_cents between 0 and 500),      -- par kilometru
  per_min_cents int not null check (per_min_cents between 0 and 200),     -- par minūti (darbs / laiks)
  min_cents     int not null check (min_cents between 100 and 5000),      -- mazākā cena
  updated_at    timestamptz not null default now()
);
alter table public.fare_tariffs enable row level security;            -- tieši — neviens; lasa caur fare_tariff()
insert into public.fare_tariffs (id, base_cents, per_km_cents, per_min_cents, min_cents)
  values ('default', 100, 50, 15, 250) on conflict (id) do nothing;

create or replace function public.fare_tariff() returns jsonb
  language sql stable security definer set search_path = public as
$$
  select jsonb_build_object('base', base_cents, 'per_km', per_km_cents, 'per_min', per_min_cents, 'min', min_cents)
  from fare_tariffs where id = 'default'
$$;
revoke all on function public.fare_tariff() from public;
grant execute on function public.fare_tariff() to anon, authenticated;   -- tarifs ir publisks (cenu lapa)

-- ---------- 2) Pieprasījuma maršruts (no pasažiera lietotnes; neobligāts) ----------
alter table public.ride_requests add column if not exists route_m int check (route_m is null or route_m between 0 and 2000000);
alter table public.ride_requests add column if not exists route_s int check (route_s is null or route_s between 0 and 172800);

-- Neticamu maršrutu neņem vērā (piem. 1 km taisnā līnijā, bet „maršruts” 300 km vai 200 km/h): tad aptuvenais
create or replace function public.ride_request_route_check() returns trigger
  language plpgsql set search_path = public as
$$
declare line float8;
begin
  if tg_op = 'UPDATE' then new.route_m := old.route_m; new.route_s := old.route_s; return new; end if;   -- nemaināms
  line := 2 * 6371000 * asin(sqrt(power(sin(radians(new.to_lat - new.from_lat) / 2), 2)
          + cos(radians(new.from_lat)) * cos(radians(new.to_lat)) * power(sin(radians(new.to_lng - new.from_lng) / 2), 2)));
  if new.route_m is not null and (new.route_m < line * 0.98 or new.route_m > greatest(line * 3, line + 3000)) then
    new.route_m := null;
  end if;
  if new.route_m is null then new.route_s := null; end if;
  if new.route_s is not null and (new.route_s < new.route_m / 36.1 or new.route_s > new.route_m / 1.4 + 600) then   -- 130 km/h … 5 km/h
    new.route_s := null;
  end if;
  return new;
end
$$;
drop trigger if exists ride_request_route on public.ride_requests;
create trigger ride_request_route before insert or update on public.ride_requests
  for each row execute function public.ride_request_route_check();

-- ---------- 3) Cenas aprēķins ----------
-- Attālums (km) un laiks (min) braucienam: maršruts, ja ir, citādi aptuveni
create or replace function public.ride_trip_estimate(flat float8, flng float8, tlat float8, tlng float8, rm int, rs int,
                                                     out km numeric, out mins int)
  language sql immutable set search_path = public as
$$
  with d as (
    select coalesce(rm / 1000.0, 2 * 6371 * asin(sqrt(power(sin(radians(tlat - flat) / 2), 2)
             + cos(radians(flat)) * cos(radians(tlat)) * power(sin(radians(tlng - flng) / 2), 2))) * 1.3)::numeric as k
  )
  select round(k, 1),
         greatest(1, coalesce(round(rs / 60.0)::int, round(least(k, 10) * 2 + greatest(k - 10, 0))::int))
  from d
$$;

-- Tarifa cena ar sadalījumu (jsonb — saglabājas piedāvājumā, lietotne to rāda)
create or replace function public.ride_tariff_quote(p_km numeric, p_min int) returns jsonb
  language sql stable security definer set search_path = public as
$$
  select jsonb_build_object('kind', 'tariff', 'km', p_km, 'min', p_min,
           'base', t.base_cents, 'per_km', t.per_km_cents, 'per_min', t.per_min_cents, 'min_cents', t.min_cents,
           'total', least(30000, greatest(t.min_cents,
              t.base_cents + round(p_km * t.per_km_cents)::int + p_min * t.per_min_cents)))
  from fare_tariffs t where t.id = 'default'
$$;
revoke all on function public.ride_tariff_quote(numeric, int) from public, anon;
grant execute on function public.ride_tariff_quote(numeric, int) to authenticated;

create or replace function public.ride_fare_quote(rid uuid) returns jsonb
  language sql stable security definer set search_path = public as
$$
  select ride_tariff_quote(e.km, e.mins)
  from ride_requests r, lateral ride_trip_estimate(r.from_lat, r.from_lng, r.to_lat, r.to_lng, r.route_m, r.route_s) e
  where r.id = rid
$$;
revoke all on function public.ride_fare_quote(uuid) from public, anon;
grant execute on function public.ride_fare_quote(uuid) to authenticated;     -- trigeris (lietotāja vārdā)

-- ---------- 4) Pārvadātāja licence (šoferis iesniedz, īpašnieks apstiprina) ----------
create table if not exists public.driver_licences (
  user_id      uuid primary key references public.profiles on delete cascade,   -- dzēšot kontu — dzēšas
  carrier      text not null check (char_length(carrier) between 2 and 120),    -- pārvadātājs (uzņēmums / IK)
  permit_no    text not null check (char_length(permit_no) between 2 and 40),   -- ATD speciālās atļaujas (licences) Nr.
  plate        text not null check (plate ~ '^[A-Z0-9]{2,10}$'),                -- auto valsts numurs
  status       text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  note         text not null default '' check (char_length(note) <= 300),       -- īpašnieka piezīme (piem. kāpēc atteikts)
  submitted_at timestamptz not null default now(),
  reviewed_at  timestamptz
);
alter table public.driver_licences enable row level security;          -- tieši — neviens; tikai caur funkcijām

create or replace function public.ride_driver_licensed(uid uuid) returns boolean
  language sql stable security definer set search_path = public as
$$ select uid is not null and exists (select 1 from driver_licences where user_id = uid and status = 'approved') $$;
revoke all on function public.ride_driver_licensed(uuid) from public, anon;
grant execute on function public.ride_driver_licensed(uuid) to authenticated;

create or replace function public.driver_licence_my() returns jsonb
  language sql stable security definer set search_path = public as
$$
  select to_jsonb(x) from (select carrier, permit_no, plate, status, note, submitted_at, reviewed_at
                           from driver_licences where user_id = auth.uid()) x
$$;
revoke all on function public.driver_licence_my() from public, anon;
grant execute on function public.driver_licence_my() to authenticated;

create or replace function public.driver_licence_submit(p_carrier text, p_permit text, p_plate text) returns jsonb
  language plpgsql security definer set search_path = public as
$$
declare me uuid := auth.uid(); c text := btrim(coalesce(p_carrier, '')); pn text := upper(btrim(coalesce(p_permit, '')));
        pl text := upper(regexp_replace(coalesce(p_plate, ''), '[\s-]', '', 'g')); cur driver_licences;
begin
  if me is null then raise exception 'no_auth'; end if;
  if not exists (select 1 from profiles where id = me) then raise exception 'Vispirms saglabā savu profilu (vārdu)'; end if;
  if char_length(c) not between 2 and 120 then raise exception 'Ieraksti pārvadātāja nosaukumu'; end if;
  if char_length(pn) not between 2 and 40 then raise exception 'Ieraksti licences numuru'; end if;
  if pl !~ '^[A-Z0-9]{2,10}$' then raise exception 'Ieraksti auto valsts numuru, piem. AB1234'; end if;
  select * into cur from driver_licences where user_id = me;
  if found and cur.carrier = c and cur.permit_no = pn and cur.plate = pl and cur.status <> 'rejected' then
    return driver_licence_my();                                     -- nekas nav mainījies
  end if;
  insert into driver_licences (user_id, carrier, permit_no, plate, status, note, submitted_at, reviewed_at)
    values (me, c, pn, pl, 'pending', '', now(), null)
    on conflict (user_id) do update set carrier = excluded.carrier, permit_no = excluded.permit_no, plate = excluded.plate,
      status = 'pending', note = '', submitted_at = now(), reviewed_at = null;   -- mainīti dati → jāpārbauda vēlreiz
  return driver_licence_my();
end
$$;
revoke all on function public.driver_licence_submit(text, text, text) from public, anon;
grant execute on function public.driver_licence_submit(text, text, text) to authenticated;

create or replace function public.driver_licence_withdraw() returns boolean
  language sql security definer set search_path = public as
$$ delete from driver_licences where user_id = auth.uid() returning true $$;
revoke all on function public.driver_licence_withdraw() from public, anon;
grant execute on function public.driver_licence_withdraw() to authenticated;

create or replace function public.admin_driver_licences()
  returns table (user_id uuid, name text, car text, carrier text, permit_no text, plate text, status text, note text,
                 submitted_at timestamptz, reviewed_at timestamptz, offers bigint)
  language plpgsql stable security definer set search_path = public as
$$
begin
  if not is_app_admin() then raise exception 'forbidden'; end if;
  return query
    select l.user_id, p.name, p.car, l.carrier, l.permit_no, l.plate, l.status, l.note, l.submitted_at, l.reviewed_at,
           (select count(*) from ride_offers o where o.driver_id = l.user_id)
    from driver_licences l join profiles p on p.id = l.user_id
    order by (l.status = 'pending') desc, l.submitted_at desc
    limit 500;
end
$$;
revoke all on function public.admin_driver_licences() from public, anon;
grant execute on function public.admin_driver_licences() to authenticated;

create or replace function public.admin_driver_licence_review(p_user uuid, p_status text, p_note text default '') returns boolean
  language plpgsql security definer set search_path = public as
$$
begin
  if not is_app_admin() then raise exception 'forbidden'; end if;
  if p_status not in ('approved', 'rejected', 'pending') then raise exception 'bad_status'; end if;
  update driver_licences set status = p_status, note = left(coalesce(p_note, ''), 300),
         reviewed_at = case when p_status = 'pending' then null else now() end
   where user_id = p_user;
  return found;
end
$$;
revoke all on function public.admin_driver_licence_review(uuid, text, text) from public, anon;
grant execute on function public.admin_driver_licence_review(uuid, text, text) to authenticated;

-- ---------- 5) Piedāvājuma cena: licencētam — tarifs (šoferis nemaina), citiem — izdevumu griesti ----------
alter table public.ride_offers add column if not exists fare jsonb;     -- cenas sadalījums (lietotnei); maina tikai trigeris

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

-- ---------- 6) Šoferu saraksts: arī tarifa cena (fare_cents) — licencēts šoferis redz cenu pirms piedāvājuma ----------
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

-- B24: jaunajām kolonnām tabulu tiesības nemainās (ride_requests / ride_offers — lasīt, pievienot; mainīt tikai status)

select public.cz_migration_done(39, 'fares-1-tariff.sql');

-- PĀRBAUDE PĒC PALAIŠANAS:
--   supabase/status.sql → „VISS KĀRTĪBĀ”
--   select fare_tariff();                                        -- {"base": 100, "per_km": 50, "per_min": 15, "min": 250}
--   select * from ride_trip_estimate(56.9496, 24.1052, 56.6511, 23.7214, null, null);   -- Rīga → Jelgava ≈ 52 km, ~62 min
-- ATCELŠANA: palaid vēlreiz ride_offer_price_check no rides-6-price.sql un rides-19-cost-share.sql 2. daļu
--   (šoferu saraksts bez fare) — tad visiem atkal tikai izdevumu griesti.
