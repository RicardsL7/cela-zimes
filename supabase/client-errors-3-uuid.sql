-- Ceļa Zīmes — kļūdu žurnāla tīrītājs aizvieto arī UUID (audits 21.12, ieteikums Nr. 29).
--
-- KĀ PALAIST: VISPIRMS rezerves kopija (supabase/MIGRATIONS.md). Supabase → SQL Editor → New query → ielīmē visu šo failu → Run.
-- Var palaist atkārtoti (kamēr nav jaunāku). Palaist PĒC shop-3-anon-utc.sql (secība — supabase/ORDER.txt, Nr. 63).
-- Atcelšana — supabase/rollback/client-errors-3-uuid-rollback.sql.
--
-- Problēma: cz_scrub (un errlog.js) neaizvietoja UUID — kļūdas tekstā (piem. „ride … 5b62…-… not found”) varēja nonākt lietotāja,
-- brauciena vai piedāvājuma ID, ko var sasaistīt ar personu. Turklāt garā ciparu virkne UUID iekšā tika aizvietota tikai daļēji.
-- Kas mainās: UUID (8-4-4-4-12 heksadecimālie, jebkuros burtos) → „…”, PIRMS pārējiem aizvietojumiem. Pārējais — kā client-errors.sql.
-- Jau saglabātās kļūdas netiek pārrakstītas (glabā 30 dienas; unikālā atslēga pēc teksta).

do $$ begin
  if to_regprocedure('public.cz_migration_begin(integer, text)') is null
     or not exists (select 1 from public.cz_migrations where seq = 62) then
    raise exception 'Vispirms palaid visus iepriekšējos failus līdz shop-3-anon-utc.sql (secība — supabase/ORDER.txt, Nr. 62).';
  end if;
end $$;
select public.cz_migration_begin(63, 'client-errors-3-uuid.sql');

-- Teksta attīrīšana (tā pati kā errlog.js — arī šeit, ja kāds sūta tieši)
create or replace function public.cz_scrub(t text, maxlen int) returns text
  language sql immutable set search_path = public as
$$
  select left(btrim(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(
           coalesce(t, ''),
           '[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}', '…', 'g'),  -- UUID (Nr. 63)
           '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}', '…', 'g'),                    -- e-pasti
           'eyJ[A-Za-z0-9_-]{8,}(\.[A-Za-z0-9_-]+)*', '…', 'g'),                              -- JWT
           '\m(sk|pk|rk|sb|whsec|acct|cus|pi|ch|re)_[A-Za-z0-9_]{6,}', '…', 'g'),             -- atslēgas, ID
           '[?#][^\s"'')]*', '', 'g'),                                                       -- URL parametri
           '-?\d{1,3}\.\d{3,}', '…', 'g'),                                                    -- koordinātas
           '\d{6,}', '…', 'g')),                                                             -- garas ciparu virknes
         maxlen)
$$;
revoke all on function public.cz_scrub(text, int) from public, anon, authenticated;

select public.cz_migration_done(63, 'client-errors-3-uuid.sql');

-- PĀRBAUDE PĒC PALAIŠANAS: supabase/status.sql → „VISS KĀRTĪBĀ”.
-- select cz_scrub('ride 5b620000-0000-0000-0000-0000000000a1 nav', 300) → 'ride … nav'.
