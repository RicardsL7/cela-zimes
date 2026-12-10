-- Ceļa Zīmes — ATCELŠANA: client-errors-2-guard.sql (Nr. 52, V6 kļūdu žurnāla aizsardzība). Palaid TIKAI, ja pēc Nr. 52 kaut kas nestrādā.
--
-- KĀ PALAIST: Supabase → SQL Editor → New query → ielīmē visu šo failu → Run. Otrreiz palaists — atsakās (nav ko atcelt).
-- Ko dara: atjauno client_error un admin_client_errors no client-errors.sql (Nr. 36) vārdu pa vārdam, izdzēš kopsavilkuma
-- rindas (pinned) un Origin pārbaudi. Kolonnas n_base, pinned paliek (netiek lietotas).
-- Pēc tam: supabase/status.sql no commit pirms Nr. 52 → „VISS KĀRTĪBĀ”.

do $$ begin
  if not exists (select 1 from public.cz_migrations where seq = 52) then
    raise exception 'Nr. 52 (client-errors-2-guard.sql) nav palaists — nav ko atcelt.';
  end if;
  if exists (select 1 from public.cz_migrations where seq >= 53) then
    raise exception 'Pēc Nr. 52 palaisti jaunāki faili — vispirms atcel tos (sk. MIGRATIONS.md).';
  end if;
end $$;

delete from public.client_errors where pinned;
create or replace function public.client_error(p jsonb) returns boolean
  language plpgsql security definer set search_path = public as
$$
declare
  k text; m text; s text; ln int; cl int; v text; pg text; br text; f text; d date := (now() at time zone 'Europe/Riga')::date;
begin
  if p is null or jsonb_typeof(p) <> 'object' then return false; end if;
  k  := p->>'kind';
  if k is null or k not in ('error', 'rejection', 'report') then return false; end if;
  m  := cz_scrub(p->>'msg', 300);
  if m = '' then return false; end if;
  s  := cz_scrub(p->>'src', 200);
  ln := case when (p->>'line') ~ '^\d{1,7}$' then (p->>'line')::int end;
  cl := case when (p->>'col') ~ '^\d{1,7}$' then (p->>'col')::int end;
  v  := case when (p->>'ver') ~ '^[0-9a-z.]{1,20}$' then p->>'ver' else '' end;
  pg := case when p->>'page' in ('app', 'admin') then p->>'page' else 'other' end;
  br := case when (p->>'browser') ~ '^[A-Za-z ]{2,20} \d{1,4}$' then p->>'browser' else '' end;
  f  := md5(k || '|' || m || '|' || s || '|' || coalesce(ln, 0));
  update client_errors set n = least(n + 1, 1000000), last_at = now(),
         ver = case when v <> '' then v else ver end
   where day = d and fp = f;
  if found then return true; end if;
  if (select count(*) from client_errors where day = d) >= 300 then return false; end if;   -- jaunas kļūdas dienā — ≤ 300
  insert into client_errors (day, fp, kind, msg, src, line, col, ver, page, browser)
    values (d, f, k, m, s, ln, cl, v, pg, br)
    on conflict (day, fp) do update set n = least(client_errors.n + 1, 1000000), last_at = now();
  return true;
end
$$;
revoke all on function public.client_error(jsonb) from public;
grant execute on function public.client_error(jsonb) to anon, authenticated;
drop function if exists public.client_error_origin_ok();
drop function if exists public.admin_client_errors(int);
create or replace function public.admin_client_errors(p_days int default 7)
  returns table (day date, kind text, msg text, src text, line int, col int, ver text, page text, browser text,
                 n int, first_at timestamptz, last_at timestamptz)
  language plpgsql stable security definer set search_path = public as
$$
begin
  if not is_app_admin() then raise exception 'forbidden'; end if;
  return query
    select e.day, e.kind, e.msg, e.src, e.line, e.col, e.ver, e.page, e.browser, e.n, e.first_at, e.last_at
    from client_errors e
    where e.day >= (now() at time zone 'Europe/Riga')::date - greatest(0, least(coalesce(p_days, 7), 30))
    order by e.last_at desc
    limit 500;
end
$$;
revoke all on function public.admin_client_errors(int) from public, anon;
grant execute on function public.admin_client_errors(int) to authenticated;
delete from public.cz_migrations where seq = 52;

-- PĀRBAUDE PĒC PALAIŠANAS:
--   select max(seq) from public.cz_migrations;   -- 51
