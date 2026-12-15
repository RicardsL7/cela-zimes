-- Ceļa Zīmes — nelietotu anonīmu kontu dzēšanas pārbaude (audits Z9; dzēšana — supabase/account-2-anon-cleanup.sql, B07).
-- TIKAI LASA — neko nemaina. Rāda arī, KAD dzēšana pirmo reizi var kaut ko izdzēst (līdz tam „dzēsti 0” ir pareizi).
-- KĀ: Supabase → SQL Editor → New query → ielīmē visu → Run. Rezultāts — tabula: nr | pārbaude | vērtība.
-- Rindām „problēma: …” jābūt 0. Konta identifikatorus un e-pastus nerāda.
with
p as (select 180 as days),
-- Kad anonīmais konts pēdējo reizi bija aktīvs — tieši kā cz_anon_cleanup(): izveide, pieslēgšanās, sesijas atjaunošana
anon as (
  select a.id, a.created_at,
         greatest(a.created_at, coalesce(a.last_sign_in_at, a.created_at),
                  coalesce((select max(greatest(s.created_at, coalesce(s.updated_at, s.created_at),
                                                coalesce(s.refreshed_at at time zone 'UTC', s.created_at)))
                            from auth.sessions s where s.user_id = a.id), a.created_at)) as last_active,
         exists (select 1 from public.driver_accounts d where d.user_id = a.id) as driver
  from auth.users a
  where a.is_anonymous and a.email is null
),
runs as (
  select * from public.cz_cleanup_runs where deleted ? 'anon_accounts'
),
last_run as (select * from runs order by started_at desc limit 1),
job as (select schedule, active from cron.job where jobname = 'cz-anon-cleanup'),
rows(nr, kas, vertiba) as (
  select 1, 'konti kopā / anonīmi (bez e-pasta)',
         (select count(*) from auth.users)::text || ' / ' || (select count(*) from anon)::text
  union all
  select 2, 'vecākais anonīmais konts (izveidots)', coalesce((select to_char(min(created_at), 'YYYY-MM-DD') from anon), '—')
  union all
  select 3, 'pirmā iespējamā dzēšana (neaktīvs ' || (select days from p) || ' d.)',
         coalesce((select to_char(min(last_active) + make_interval(days => (select days from p)), 'YYYY-MM-DD') from anon where not driver), '—')
  union all
  select 4, 'tagad dzēšami (neaktīvi ≥ ' || (select days from p) || ' d., nav šofera konta)',
         (select count(*) from anon where not driver and last_active < now() - make_interval(days => (select days from p)))::text
  union all
  select 5, 'plānotājs cz-anon-cleanup (katru nakti 02:23 UTC)',
         coalesce((select schedule || case when active then ', ieslēgts' else ', IZSLĒGTS' end from job), 'NAV')
  union all
  select 6, 'pēdējā palaišana',
         coalesce((select to_char(started_at, 'YYYY-MM-DD HH24:MI') || ' UTC · ' || case when ok then 'ok' else 'KĻŪDA' end
                          || ' · dzēsti ' || (deleted->>'anon_accounts') || ', izlaisti ' || (deleted->>'anon_skipped') from last_run), 'nav')
  union all
  select 7, 'pēdējās 7 dienās (žurnāls glabājas 7 d.): palaišanas / dzēsti / izlaisti',
         (select count(*)::text || ' / ' || coalesce(sum((deleted->>'anon_accounts')::int), 0)::text || ' / '
                 || coalesce(sum((deleted->>'anon_skipped')::int), 0)::text
          from runs where started_at > now() - interval '7 days')
  union all
  select 8, 'problēma: plānotājs nav ieslēgts', (not exists (select 1 from job where active))::int::text
  union all
  select 9, 'problēma: nav veiksmīgas palaišanas pēdējās 2 dienās',
         (not exists (select 1 from runs where ok and started_at > now() - interval '2 days'))::int::text
  union all
  select 10, 'problēma: kļūdas pēdējās 7 dienās', (select count(*) from runs where not ok and finished_at is not null and started_at > now() - interval '7 days')::text
  union all
  select 11, 'problēma: dzēšami, bet palikuši > 2 dienas (izņemot izlaistos — atvērts brauciens / maksājums)',
         greatest(0, (select count(*) from anon where not driver and last_active < now() - make_interval(days => (select days from p) + 2))
                     - coalesce((select (deleted->>'anon_skipped')::int from last_run), 0))::text
)
select nr, kas as "pārbaude", vertiba as "vērtība" from rows order by nr;
