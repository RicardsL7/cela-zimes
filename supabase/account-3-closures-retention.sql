-- Ceļa Zīmes — neaizvērto šoferu Stripe kontu ID (account_closures) — ne ilgāk par 90 dienām
-- (audits 21.12 Nr. 27, īpašnieka lēmums A, 22.12.2026; privātuma politikas 10. punkts).
--
-- KĀ PALAIST: VISPIRMS rezerves kopija (supabase/MIGRATIONS.md). Supabase → SQL Editor → New query → ielīmē visu šo failu → Run.
-- Var palaist atkārtoti (kamēr nav jaunāku). Palaist PĒC rides-24-refund-rule.sql (secība — supabase/ORDER.txt, Nr. 66).
-- Atcelšana — supabase/rollback/account-3-closures-retention-rollback.sql.
--
-- account_closures glabā šofera Stripe konta ID (acct_…), ja dzēšot kontu to neizdevās aizvērt automātiski — lietotnes sniedzējs
-- to aizver Stripe panelī. Agrāk — bez termiņa. Tagad cz_cleanup dzēš ierakstus, kas vecāki par 90 dienām (requested_at).
-- Kas mainās: tikai cz_cleanup (no presence-3-viewers.sql, Nr. 60) — viens jauns solis; pārējais vārdu pa vārdam.
-- Pirmā cz_cleanup palaišana pēc šī faila dzēš arī jau esošos vecākos ierakstus.

do $$ begin
  if to_regprocedure('public.cz_migration_begin(integer, text)') is null
     or not exists (select 1 from public.cz_migrations where seq = 65) then
    raise exception 'Vispirms palaid visus iepriekšējos failus līdz rides-24-refund-rule.sql (secība — supabase/ORDER.txt, Nr. 65).';
  end if;
end $$;
select public.cz_migration_begin(66, 'account-3-closures-retention.sql');

-- ---------- Tīrīšana (no presence-3-viewers.sql; pievienots account_closures solis) ----------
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

  -- Nr. 60 (audits 21.12 Nr. 15): 5 min + plānotājs ik 5 min = ne ilgāk par 10 min (politika: „līdz apstājies vai 10 minūtes”)
  begin delete from presence_viewers where last_at < now() - interval '5 minutes';             -- A16
        get diagnostics k = row_count; d := d || jsonb_build_object('presence_viewers', k);
  exception when others then errs := errs || ('presence_viewers: ' || sqlerrm); end;

  begin delete from account_transfers where expires_at < now();
        get diagnostics k = row_count; d := d || jsonb_build_object('account_transfers', k);
  exception when others then errs := errs || ('account_transfers: ' || sqlerrm); end;

  begin delete from stripe_events where created_at < now() - interval '90 days';
        get diagnostics k = row_count; d := d || jsonb_build_object('stripe_events', k);
  exception when others then errs := errs || ('stripe_events: ' || sqlerrm); end;

  -- Nr. 66 (audits 21.12 Nr. 27, lēmums A): neaizvērto šoferu Stripe kontu ID — ne ilgāk par 90 dienām (politika 10. punkts)
  begin delete from account_closures where requested_at < now() - interval '90 days';
        get diagnostics k = row_count; d := d || jsonb_build_object('account_closures', k);
  exception when others then errs := errs || ('account_closures: ' || sqlerrm); end;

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

select public.cz_migration_done(66, 'account-3-closures-retention.sql');

-- PĀRBAUDE PĒC PALAIŠANAS: supabase/status.sql → „VISS KĀRTĪBĀ”; select cz_cleanup() → deleted.account_closures.
