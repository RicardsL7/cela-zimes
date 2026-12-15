-- Ceļa Zīmes — sastrēgumu karte: publiski tikai šūnas ar ≥ 3 mērījumiem (audits Z10, 15.12.2026).
--
-- KĀ PALAIST: VISPIRMS rezerves kopija (supabase/MIGRATIONS.md). Supabase → SQL Editor → New query → ielīmē visu šo failu → Run.
-- Var palaist atkārtoti (kamēr nav jaunāku). Palaist PĒC shop-2-tz-location.sql (secība — supabase/ORDER.txt, Nr. 56).
-- Atcelšana — supabase/rollback/traffic-3-min-samples-rollback.sql.
--
-- Problēma (Z10): traffic_now (ikviens, arī bez konta) rādīja šūnu (~55 × 30 m, virziens) ar ≥ 2 mērījumiem pēdējās 20 min.
-- Mērījumos nav lietotāja ID, tāpēc 2 mērījumi var būt no VIENAS mašīnas (piem. aplis, turp un atpakaļ tajā pašā virzienā) —
-- tad publiski redzams viena cilvēka ātrums konkrētā vietā un laikā.
-- Kas mainās: traffic_now rāda tikai šūnas ar ≥ 3 mērījumiem pēdējās 20 min. Pārējais — vārdu pa vārdam kā traffic.sql (Nr. 9):
-- tas pats apgabala ierobežojums (≤ 0,6°), parastais ātrums (28 dienas), ≤ 5000 rindas, tiesības (anon, authenticated).
-- Jauni dati netiek vākti; lietotne nav jāmaina (retāk redzamas šūnas ar maz braucējiem).

do $$ begin
  if to_regprocedure('public.cz_migration_begin(integer, text)') is null
     or not exists (select 1 from public.cz_migrations where seq = 55) then
    raise exception 'Vispirms palaid visus iepriekšējos failus līdz shop-2-tz-location.sql (secība — supabase/ORDER.txt, Nr. 55).';
  end if;
end $$;
select public.cz_migration_begin(56, 'traffic-3-min-samples.sql');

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
    having count(*) >= 3          -- Z10: ≥ 3 mērījumi (agrāk 2 — var būt no viena brauciena)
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

select public.cz_migration_done(56, 'traffic-3-min-samples.sql');

-- PĀRBAUDE PĒC PALAIŠANAS:
--   supabase/status.sql → „VISS KĀRTĪBĀ”
--   select position('count(*) >= 3' in prosrc) > 0 from pg_proc where proname = 'traffic_now';    -- true
