-- Ceļa Zīmes — kļūdu žurnāla aizsardzība pret piepildīšanu (audits V6, 10.12.2026).
--
-- KĀ PALAIST: VISPIRMS rezerves kopija (supabase/MIGRATIONS.md). Supabase → SQL Editor → New query → ielīmē visu šo failu → Run.
-- Var palaist atkārtoti (kamēr nav jaunāku). Palaist PĒC reports-4-coin-guard.sql (secība — supabase/ORDER.txt, Nr. 52).
-- Atcelšana — supabase/rollback/client-errors-2-guard-rollback.sql.
--
-- Problēma (V6): client_error (Nr. 36) var izsaukt bez konta; ≤ 300 atšķirīgas kļūdas dienā — pēc tam jaunas neieraksta.
-- Kāds ar 300 izdomātām kļūdām dienā var panākt, ka īstās kļūdas vairs neieraksta.
-- Kas mainās (personas dati joprojām netiek glabāti: nav lietotāja ID, IP, vietas):
--   1) Avots: ja pieprasījums nāk caur API (PostgREST), Origin galvenei jābūt lietotnes lapai (growlab.cc, preview
--      ricardsl7.github.io, lokāli localhost) — citādi neieraksta. (Origin var viltot ārpus pārlūka — tāpēc vēl 2.)
--   2) Rindu aizsardzība („Space-Saving”): kad dienā jau ir 300 kļūdu, jauna kļūda aizvieto RETĀKO šodienas kļūdu (mazākais
--      skaits; vienādiem — vecākā) un manto tās skaitu (n_base). Īsta kļūda, kas atkārtojas pie daudziem lietotājiem, paliek:
--      lai to izspiestu, vajag desmitiem tūkstošu viltotu pieprasījumu. Īstais skaitītājs = n − n_base.
--   3) Pārpilde redzama: šodienas aizvietojumu skaits — kopsavilkuma rindā („Žurnāls pārpildīts …”), to neaizvieto.

do $$ begin
  if to_regprocedure('public.cz_migration_begin(integer, text)') is null
     or not exists (select 1 from public.cz_migrations where seq = 51) then
    raise exception 'Vispirms palaid visus iepriekšējos failus līdz reports-4-coin-guard.sql (secība — supabase/ORDER.txt, Nr. 51).';
  end if;
end $$;
select public.cz_migration_begin(52, 'client-errors-2-guard.sql');

alter table public.client_errors add column if not exists n_base int not null default 0;     -- mantotais skaits (aizvietojot)
alter table public.client_errors add column if not exists pinned boolean not null default false;  -- kopsavilkums — neaizvieto

-- Atļautās lapas (Origin). Bez request.headers (tieši SQL, testi) — atļauts.
create or replace function public.client_error_origin_ok() returns boolean
  language plpgsql stable set search_path = public as
$$
declare h text := current_setting('request.headers', true); o text;
begin
  if h is null or h = '' then return true; end if;
  begin o := lower(coalesce(h::json->>'origin', '')); exception when others then return false; end;
  return o in ('https://growlab.cc', 'https://www.growlab.cc', 'https://ricardsl7.github.io')
      or o ~ '^http://(localhost|127\.0\.0\.1)(:[0-9]{1,5})?$';
end
$$;

create or replace function public.client_error(p jsonb) returns boolean
  language plpgsql security definer set search_path = public as
$$
declare
  k text; m text; s text; ln int; cl int; v text; pg text; br text; f text; d date := (now() at time zone 'Europe/Riga')::date;
  victim client_errors;
begin
  if p is null or jsonb_typeof(p) <> 'object' then return false; end if;
  if not client_error_origin_ok() then return false; end if;                      -- V6: tikai no lietotnes lapas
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
   where day = d and fp = f and not pinned;
  if found then return true; end if;
  if (select count(*) from client_errors where day = d and not pinned) >= 300 then
    -- V6: pilns — aizvieto retāko šodienas kļūdu (Space-Saving), jaunā manto tās skaitu
    perform pg_advisory_xact_lock(hashtext('cz_client_errors'));
    select * into victim from client_errors where day = d and not pinned order by n, last_at limit 1 for update;
    if not found then return false; end if;
    update client_errors set fp = f, kind = k, msg = m, src = s, line = ln, col = cl, ver = v, page = pg, browser = br,
           n = least(victim.n + 1, 1000000), n_base = victim.n, first_at = now(), last_at = now()
     where id = victim.id;
    insert into client_errors (day, fp, kind, msg, src, ver, page, n, pinned)
      values (d, md5('cz-overflow|' || d), 'report', 'Žurnāls pārpildīts — retākās kļūdas aizvietotas (V6)', 'žurnāls', '', 'other', 1, true)
      on conflict (day, fp) do update set n = least(client_errors.n + 1, 1000000), last_at = now();
    return true;
  end if;
  insert into client_errors (day, fp, kind, msg, src, line, col, ver, page, browser)
    values (d, f, k, m, s, ln, cl, v, pg, br)
    on conflict (day, fp) do update set n = least(client_errors.n + 1, 1000000), last_at = now();
  return true;
end
$$;
revoke all on function public.client_error(jsonb) from public;
grant execute on function public.client_error(jsonb) to anon, authenticated;
revoke all on function public.client_error_origin_ok() from public, anon, authenticated;

-- Administrēšanas saraksts: + mantotais skaits (īstais = n − n_base); kopsavilkuma rinda vispirms
drop function if exists public.admin_client_errors(int);
create or replace function public.admin_client_errors(p_days int default 7)
  returns table (day date, kind text, msg text, src text, line int, col int, ver text, page text, browser text,
                 n int, first_at timestamptz, last_at timestamptz, n_base int)
  language plpgsql stable security definer set search_path = public as
$$
begin
  if not is_app_admin() then raise exception 'forbidden'; end if;
  return query
    select e.day, e.kind, e.msg, e.src, e.line, e.col, e.ver, e.page, e.browser, e.n, e.first_at, e.last_at, e.n_base
    from client_errors e
    where e.day >= (now() at time zone 'Europe/Riga')::date - greatest(0, least(coalesce(p_days, 7), 30))
    order by e.pinned desc, e.last_at desc
    limit 500;
end
$$;
revoke all on function public.admin_client_errors(int) from public, anon;
grant execute on function public.admin_client_errors(int) to authenticated;

select public.cz_migration_done(52, 'client-errors-2-guard.sql');

-- PĀRBAUDE PĒC PALAIŠANAS:
--   supabase/status.sql → „VISS KĀRTĪBĀ”
--   admin.html → Kļūdas: saraksts kā līdz šim.
-- ATCELŠANA: supabase/rollback/client-errors-2-guard-rollback.sql.
