-- Ceļa Zīmes — ATCELŠANA: rides-23-coarse-metres.sql (Nr. 64, braucienu aptuvenā vieta metros).
-- Palaid TIKAI, ja pēc Nr. 64 kaut kas nestrādā.
--
-- KĀ PALAIST: Supabase → SQL Editor → New query → ielīmē visu šo failu → Run. Otrreiz palaists — atsakās (nav ko atcelt).
-- Ko dara: atjauno ride_requests_open / ride_requests_coarse no rides-22-kind.sql un ride_profile_erase no account-1-delete.sql
-- vārdu pa vārdam, noņem cz_coarse_lng. Datus nemaina (jau noapaļotie ieraksti paliek, kā ir).

do $$ begin
  if not exists (select 1 from public.cz_migrations where seq = 64) then
    raise exception 'Nr. 64 (rides-23-coarse-metres.sql) nav palaists — nav ko atcelt.';
  end if;
  if exists (select 1 from public.cz_migrations where seq >= 65) then
    raise exception 'Pēc Nr. 64 palaisti jaunāki faili — vispirms atcel tos (sk. MIGRATIONS.md).';
  end if;
end $$;

-- ---------- rides-22-kind.sql ----------
create or replace function public.ride_requests_open(p_s float8 default null, p_w float8 default null,
                                          p_n float8 default null, p_e float8 default null, p_kind text default null)
  returns table (id uuid, from_lat float8, from_lng float8, from_area text, to_lat float8, to_lng float8, to_area text,
                 depart_at timestamptz, seats smallint, status text, created_at timestamptz, mine boolean,
                 pas_avg numeric, pas_count int, pas_rides int, cap_cents int, fare jsonb, kind text)
  language sql stable security definer set search_path = public as
$$
  select r.id,
         round(r.from_lat::numeric * 100) / 100, round(r.from_lng::numeric * 60) / 60, ride_area(r.from_name),
         round(r.to_lat::numeric * 100) / 100,   round(r.to_lng::numeric * 60) / 60,   ride_area(r.to_name),
         r.depart_at, r.seats, r.status, r.created_at, r.user_id = auth.uid(),
         s.avg, coalesce(s.count, 0), coalesce(s.rides, 0),
         ride_cost_cap(r.from_lat, r.from_lng, r.to_lat, r.to_lng),
         case when r.kind = 'taxi' then ride_fare_quote(r.id) end,
         r.kind
  from ride_requests r
  left join lateral (select * from rating_summary(array[r.user_id])) s on true
  where auth.uid() is not null
    and r.status = 'open' and r.depart_at >= now() - interval '30 minutes'
    and (p_s is null or r.from_lat between p_s and p_n) and (p_w is null or r.from_lng between p_w and p_e)
    and (p_kind is null or r.kind = p_kind)
  order by r.depart_at
  limit 200
$$;
revoke all on function public.ride_requests_open(float8, float8, float8, float8, text) from public, anon;
grant execute on function public.ride_requests_open(float8, float8, float8, float8, text) to authenticated;

create or replace function public.ride_requests_coarse(ids uuid[])
  returns table (id uuid, from_lat float8, from_lng float8, from_area text, to_lat float8, to_lng float8, to_area text,
                 depart_at timestamptz, seats smallint, status text, created_at timestamptz, mine boolean,
                 pas_avg numeric, pas_count int, pas_rides int, cap_cents int, fare jsonb, kind text)
  language sql stable security definer set search_path = public as
$$
  select r.id,
         round(r.from_lat::numeric * 100) / 100, round(r.from_lng::numeric * 60) / 60, ride_area(r.from_name),
         round(r.to_lat::numeric * 100) / 100,   round(r.to_lng::numeric * 60) / 60,   ride_area(r.to_name),
         r.depart_at, r.seats, r.status, r.created_at, r.user_id = auth.uid(),
         s.avg, coalesce(s.count, 0), coalesce(s.rides, 0),
         ride_cost_cap(r.from_lat, r.from_lng, r.to_lat, r.to_lng),
         case when r.kind = 'taxi' then ride_fare_quote(r.id) end,
         r.kind
  from ride_requests r
  left join lateral (select * from rating_summary(array[r.user_id])) s on true
  where auth.uid() is not null and r.id = any(coalesce(ids[1:100], '{}'))
    and (r.status = 'open' or exists (select 1 from ride_offers o where o.request_id = r.id and o.driver_id = auth.uid()))
$$;
revoke all on function public.ride_requests_coarse(uuid[]) from public, anon;
grant execute on function public.ride_requests_coarse(uuid[]) to authenticated;

-- ---------- account-1-delete.sql ----------
create or replace function public.ride_profile_erase() returns trigger
  language plpgsql security definer set search_path = public as
$$
declare me uuid := old.id;
begin
  -- a) Bez vēstures (neviens nepieņēma, nav maksājuma) — dzēš pilnībā. Šoferu neatbildētie piedāvājumi pazūd kopā ar pieprasījumu.
  delete from ride_requests r where r.user_id = me
    and not exists (select 1 from ride_offers o where o.request_id = r.id
                    and (o.was_accepted or exists (select 1 from ride_payments p where p.offer_id = o.id)));
  delete from ride_offers o where o.driver_id = me and not o.was_accepted
    and not exists (select 1 from ride_payments p where p.offer_id = o.id);

  -- b) Ja otrs dalībnieks jau dzēsis kontu — brauciens nevienam vairs nav vajadzīgs
  delete from ride_offers o using ride_requests r
    where r.id = o.request_id and ((r.user_id = me and o.driver_id is null) or (o.driver_id = me and r.user_id is null));
  delete from ride_requests r where (r.user_id = me or r.user_id is null)
    and not exists (select 1 from ride_offers o where o.request_id = r.id);

  -- c) Atlikušie braucieni ar vēsturi. Parasti tie jau beigušies (account_delete_check); ja kontu dzēš īpašnieks
  --    panelī brauciena laikā — brauciens tiek atcelts (lai nepaliek „aktīvs” brauciens ar dzēstu cilvēku).
  update ride_offers o set status = 'declined'
    from ride_requests r where r.id = o.request_id and r.user_id = me and o.status = 'pending';
  update ride_offers o set status = 'cancelled'
    from ride_requests r where r.id = o.request_id and o.status = 'accepted' and o.trip <> 'done'
      and (r.user_id = me or o.driver_id = me);
  -- (pasažiera pieprasījums pēc šofera atcelšanas atveras no jauna — kā parasti, kad šoferis atceļ: reopen_on_cancel)
  update ride_requests set status = 'cancelled' where user_id = me and status in ('open', 'matched');

  -- d) Minimālais ieraksts otram: bez adreses, piezīmes un precīzām koordinātām; bez pēdējām atrašanās vietām
  update ride_requests set note = '', from_name = '', to_name = '',
      from_lat = round(from_lat::numeric, 2)::double precision, from_lng = round(from_lng::numeric, 2)::double precision,
      to_lat = round(to_lat::numeric, 2)::double precision, to_lng = round(to_lng::numeric, 2)::double precision
    where user_id = me;
  update ride_offers o set note = case when o.driver_id = me then '' else o.note end,
      drv_lat = null, drv_lng = null, drv_heading = null, drv_at = null, pas_lat = null, pas_lng = null, pas_at = null
    from ride_requests r where r.id = o.request_id and (o.driver_id = me or r.user_id = me);

  -- e) Vērtējumi: viņa dotie paliek bez komentāra (autors kļūst NULL — ārējā atslēga), par viņu — dzēsti (kaskāde)
  update ride_ratings set comment = '' where rater_id = me;
  return old;
end
$$;
revoke all on function public.ride_profile_erase() from public, anon, authenticated;

drop function if exists public.cz_coarse_lng(float8, float8);

delete from public.cz_migrations where seq = 64;
