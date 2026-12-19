-- Ceļa Zīmes — K5: ziņojumi par citu kopbrauciena dalībnieku glabājas 1 gadu pēc izskatīšanas (īpašnieka lēmums 17.12.2026,
-- „Juristam” 2-B un 1. posma jautājums 1-A; docs/PRIVATUMS.md).
--
-- KĀ PALAIST: VISPIRMS rezerves kopija (supabase/MIGRATIONS.md). Supabase → SQL Editor → New query → ielīmē visu šo failu → Run.
-- Var palaist atkārtoti (kamēr nav jaunāku). Palaist PĒC traffic-3-min-samples.sql (secība — supabase/ORDER.txt, Nr. 57).
-- Atcelšana — supabase/rollback/user-reports-2-retention-rollback.sql.
--
-- Agrāk: user_reports glabājās līdz ziņotāja konta dzēšanai (bez termiņa).
-- Tagad:
--   • jauna kolonna reviewed_at — kad īpašnieks ziņojumu izskatīja (statuss 'reviewed' vai 'closed');
--     admin_user_report_set to ieraksta (atgriežot 'new' — notīra); jau izskatītiem ziņojumiem — palaišanas brīdis
--     (tātad tie glabāsies vēl 1 gadu no šodienas, ne mazāk);
--   • cz_user_reports_cleanup() katru nakti 02:41 (UTC, „cz-user-reports”) dzēš ziņojumus, kas izskatīti pirms > 1 gada;
--     neizskatīti ('new') netiek dzēsti; dzēšot ziņotāja kontu — tāpat kā līdz šim uzreiz (on delete cascade).
-- Lietotne nav jāmaina; administrēšanas lapa strādā kā līdz šim.

do $$ begin
  if to_regprocedure('public.cz_migration_begin(integer, text)') is null
     or not exists (select 1 from public.cz_migrations where seq = 56) then
    raise exception 'Vispirms palaid visus iepriekšējos failus līdz traffic-3-min-samples.sql (secība — supabase/ORDER.txt, Nr. 56).';
  end if;
end $$;
select public.cz_migration_begin(57, 'user-reports-2-retention.sql');

alter table public.user_reports add column if not exists reviewed_at timestamptz;
update public.user_reports set reviewed_at = now() where status <> 'new' and reviewed_at is null;
create index if not exists user_reports_reviewed_at on public.user_reports (reviewed_at) where reviewed_at is not null;

create or replace function public.admin_user_report_set(p_id bigint, p_status text) returns boolean
  language plpgsql security definer set search_path = public as
$$
begin
  if not is_app_admin() then raise exception 'forbidden'; end if;
  if p_status not in ('new', 'reviewed', 'closed') then raise exception 'bad_status'; end if;
  update user_reports
     set status = p_status,
         reviewed_at = case when p_status = 'new' then null else coalesce(reviewed_at, now()) end
   where id = p_id;
  return found;
end
$$;
revoke all on function public.admin_user_report_set(bigint, text) from public, anon;
grant execute on function public.admin_user_report_set(bigint, text) to authenticated;

-- Cik ilgi glabā pēc izskatīšanas (dienas)
create or replace function public.user_report_keep_days() returns int language sql immutable as $$ select 365 $$;

create or replace function public.cz_user_reports_cleanup() returns int
  language plpgsql security definer set search_path = public as
$$
declare n int;
begin
  delete from user_reports where reviewed_at < now() - make_interval(days => user_report_keep_days());
  get diagnostics n = row_count;
  return n;
end
$$;
revoke all on function public.cz_user_reports_cleanup() from public, anon, authenticated;
revoke all on function public.user_report_keep_days() from public, anon, authenticated;
select cron.schedule('cz-user-reports', '41 2 * * *', 'select public.cz_user_reports_cleanup()');

select public.cz_migration_done(57, 'user-reports-2-retention.sql');

-- PĀRBAUDE PĒC PALAIŠANAS: supabase/status.sql → „VISS KĀRTĪBĀ”. Administrēšanas lapā ziņojuma statusa maiņa strādā kā līdz šim.
