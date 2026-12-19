-- Ceļa Zīmes — ATCELŠANA: traffic-3-min-samples.sql (Nr. 56, Z10 sastrēgumu karte — ≥ 3 mērījumi).
-- Palaid TIKAI, ja pēc Nr. 56 kaut kas nestrādā.
--
-- KĀ PALAIST: Supabase → SQL Editor → New query → ielīmē visu šo failu → Run. Otrreiz palaists — atsakās (nav ko atcelt).
-- Ko dara: atjauno traffic_now (traffic.sql, Nr. 9) vārdu pa vārdam — atkal ≥ 2 mērījumi. Datus nemaina.

do $$ begin
  if not exists (select 1 from public.cz_migrations where seq = 56) then
    raise exception 'Nr. 56 (traffic-3-min-samples.sql) nav palaists — nav ko atcelt.';
  end if;
  if exists (select 1 from public.cz_migrations where seq >= 57) then
    raise exception 'Pēc Nr. 56 palaisti jaunāki faili — vispirms atcel tos (sk. MIGRATIONS.md).';
  end if;
end $$;

-- ---------- traffic.sql (Nr. 9) ----------
create or replace function public.traffic_now(s float8, w float8, n float8, e float8)
returns table (cell text, dir smallint, kmh real, typical real, cls smallint, samples int)
language sql
stable
security definer
set search_path = public
as $$
  with box as (
    select floor(s * 2000)::int a0, floor(n * 2000)::int a1, floor(w * 2000)::int b0, floor(e * 2000)::int b1
    where n - s between 0 and 0.6 and e - w between 0 and 0.6
  ), recent as (
    select t.cell, t.dir,
           percentile_cont(0.5) within group (order by t.kmh) as kmh,
           mode() within group (order by t.cls) as cls,
           count(*) as cnt
    from public.traffic_samples t, box
    where t.at > now() - interval '20 minutes'
      and split_part(t.cell, '_', 1)::int between box.a0 and box.a1
      and split_part(t.cell, '_', 2)::int between box.b0 and box.b1
    group by t.cell, t.dir
    having count(*) >= 2
  )
  select r.cell, r.dir, r.kmh::real,
         (select percentile_cont(0.85) within group (order by h.kmh)
            from public.traffic_samples h
           where h.cell = r.cell and h.dir = r.dir and h.at > now() - interval '28 days')::real,
         r.cls::smallint, r.cnt::int
  from recent r
  limit 5000;
$$;

revoke all on function public.traffic_now(float8, float8, float8, float8) from public;
grant execute on function public.traffic_now(float8, float8, float8, float8) to anon, authenticated;

delete from public.cz_migrations where seq = 56;

-- PĀRBAUDE PĒC PALAIŠANAS:
--   select max(seq) from public.cz_migrations;               -- 55
--   select position('count(*) >= 2' in prosrc) > 0 from pg_proc where proname = 'traffic_now';    -- true
