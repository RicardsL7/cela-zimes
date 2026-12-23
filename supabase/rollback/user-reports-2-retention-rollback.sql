-- Ceļa Zīmes — ATCELŠANA: user-reports-2-retention.sql (Nr. 57, K5 ziņojumi — 1 gads pēc izskatīšanas).
-- Palaid TIKAI, ja pēc Nr. 57 kaut kas nestrādā.
--
-- KĀ PALAIST: Supabase → SQL Editor → New query → ielīmē visu šo failu → Run. Otrreiz palaists — atsakās (nav ko atcelt).
-- Ko dara: pārtrauc nakts tīrīšanu, atjauno admin_user_report_set (stats-f16.sql) vārdu pa vārdam; kolonna reviewed_at paliek
-- (datus nedzēš — audits 21.12 Nr. 20).
-- Jau izdzēstos ziņojumus neatjauno (tie bija izskatīti pirms > 1 gada).

do $$ begin
  if not exists (select 1 from public.cz_migrations where seq = 57) then
    raise exception 'Nr. 57 (user-reports-2-retention.sql) nav palaists — nav ko atcelt.';
  end if;
  if exists (select 1 from public.cz_migrations where seq >= 58) then
    raise exception 'Pēc Nr. 57 palaisti jaunāki faili — vispirms atcel tos (sk. MIGRATIONS.md).';
  end if;
end $$;

select cron.unschedule('cz-user-reports') where exists (select 1 from cron.job where jobname = 'cz-user-reports');
drop function if exists public.cz_user_reports_cleanup();
drop function if exists public.user_report_keep_days();

-- ---------- stats-f16.sql ----------
create or replace function public.admin_user_report_set(p_id bigint, p_status text) returns boolean
  language plpgsql security definer set search_path = public as
$$
begin
  if not is_app_admin() then raise exception 'forbidden'; end if;
  if p_status not in ('new', 'reviewed', 'closed') then raise exception 'bad_status'; end if;
  update user_reports set status = p_status where id = p_id;
  return found;
end
$$;
revoke all on function public.admin_user_report_set(bigint, text) from public, anon;
grant execute on function public.admin_user_report_set(bigint, text) to authenticated;

-- Audits 21.12 Nr. 20: kolonnu reviewed_at (un indeksu) NEizmet — MIGRATIONS.md: atcelšana datus nedzēš; vecā funkcija to
-- neraksta, atkārtoti palaižot Nr. 57, jau izskatītajiem paliek īstais izskatīšanas laiks (termiņš nesākas no jauna).
delete from public.cz_migrations where seq = 57;
