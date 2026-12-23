-- Ceļa Zīmes — garāmbraukšanas atzīmes (report_passes) ne ilgāk par 2 stundām (audits 21.12, atradums Nr. 8).
--
-- KĀ PALAIST: VISPIRMS rezerves kopija (supabase/MIGRATIONS.md). Supabase → SQL Editor → New query → ielīmē visu šo failu → Run.
-- Var palaist atkārtoti (kamēr nav jaunāku). Palaist PĒC rides-22-kind.sql (secība — supabase/ORDER.txt, Nr. 59).
-- Atcelšana — supabase/rollback/reports-6-passes-cleanup-rollback.sql.
--
-- Problēma: privātuma politika (7. un 10. punkts) sola „Garāmbraukšanas atzīme — 2 stundas”, bet report_passes dzēsa tikai
-- nākamais report_pass izsaukums (jebkura lietotāja) vai kaskāde kopā ar ziņojumu (derīgums + 2 dienas). Ja neviens ilgi
-- negarāmbrauc, atzīme palika līdz pat ~5 dienām.
-- Kas mainās: cz_cleanup() (pg_cron „cz-cleanup”, ik 5 min) dzēš arī atzīmes, kas vecākas par 2 stundām — tātad ne ilgāk par
-- ~2 h 5 min. Pārējās tīrīšanas — vārdu pa vārdam kā presence-2-privacy.sql (Nr. 29). Lietotne nav jāmaina.

do $$ begin
  if to_regprocedure('public.cz_migration_begin(integer, text)') is null
     or not exists (select 1 from public.cz_migrations where seq = 58) then
    raise exception 'Vispirms palaid visus iepriekšējos failus līdz rides-22-kind.sql (secība — supabase/ORDER.txt, Nr. 58).';
  end if;
end $$;
select public.cz_migration_begin(59, 'reports-6-passes-cleanup.sql');

create or replace function public.cz_cleanup() returns jsonb
  language plpgsql security definer set search_path = public as
$$
declare
  run_id bigint; d jsonb := '{}'::jsonb; errs text[] := '{}'; k int;
begin
  insert into cz_cleanup_runs default values returning id into run_id;

  begin delete from reports where expires_at < now() - interval '2 days';
        get diagnostics k = row_count; d := d || jsonb_build_object('reports', k);
  exception when others then errs := errs || ('reports: ' || sqlerrm); end;

  -- Nr. 59 (audits 21.12 Nr. 8): garāmbraukšanas atzīmes — ne ilgāk par 2 stundām (politika 7. un 10. punkts)
  begin delete from report_passes where passed_at < now() - interval '2 hours';
        get diagnostics k = row_count; d := d || jsonb_build_object('report_passes', k);
  exception when others then errs := errs || ('report_passes: ' || sqlerrm); end;

  begin delete from traffic_samples where at < now() - interval '28 days';
        get diagnostics k = row_count; d := d || jsonb_build_object('traffic_samples', k);
  exception when others then errs := errs || ('traffic_samples: ' || sqlerrm); end;

  begin delete from traffic_quota where window_start < now() - interval '1 day';
        get diagnostics k = row_count; d := d || jsonb_build_object('traffic_quota', k);
  exception when others then errs := errs || ('traffic_quota: ' || sqlerrm); end;

  begin delete from user_presence where updated_at < now() - interval '5 minutes';
        get diagnostics k = row_count; d := d || jsonb_build_object('user_presence', k);
  exception when others then errs := errs || ('user_presence: ' || sqlerrm); end;

  begin delete from presence_viewers where last_at < now() - interval '10 minutes';            -- A16
        get diagnostics k = row_count; d := d || jsonb_build_object('presence_viewers', k);
  exception when others then errs := errs || ('presence_viewers: ' || sqlerrm); end;

  begin delete from account_transfers where expires_at < now();
        get diagnostics k = row_count; d := d || jsonb_build_object('account_transfers', k);
  exception when others then errs := errs || ('account_transfers: ' || sqlerrm); end;

  begin delete from stripe_events where created_at < now() - interval '90 days';
        get diagnostics k = row_count; d := d || jsonb_build_object('stripe_events', k);
  exception when others then errs := errs || ('stripe_events: ' || sqlerrm); end;

  begin k := ride_expire(); d := d || jsonb_build_object('rides_expired', k);
  exception when others then errs := errs || ('ride_expire: ' || sqlerrm); end;

  -- Plānotāja paša vēsture (pg_cron to netīra): 7 dienas
  begin
    if to_regclass('cron.job_run_details') is not null then
      execute 'delete from cron.job_run_details where end_time < now() - interval ''7 days''';
      get diagnostics k = row_count; d := d || jsonb_build_object('cron_history', k);
    end if;
  exception when others then errs := errs || ('cron_history: ' || sqlerrm); end;

  delete from cz_cleanup_runs where started_at < now() - interval '7 days';

  update cz_cleanup_runs
     set finished_at = clock_timestamp(), ok = cardinality(errs) = 0, deleted = d,
         errors = nullif(array_to_string(errs, E'\n'), '')
   where id = run_id;
  return jsonb_build_object('ok', cardinality(errs) = 0, 'deleted', d, 'errors', to_jsonb(errs));
end
$$;
revoke all on function public.cz_cleanup() from public, anon, authenticated;

-- Uzreiz notīra jau uzkrātās vecās atzīmes
delete from public.report_passes where passed_at < now() - interval '2 hours';

select public.cz_migration_done(59, 'reports-6-passes-cleanup.sql');

-- PĀRBAUDE PĒC PALAIŠANAS: supabase/status.sql → „VISS KĀRTĪBĀ”. Pēc ≤ 5 min: select deleted from cz_cleanup_runs order by id desc
-- limit 1 — tajā ir 'report_passes'.
