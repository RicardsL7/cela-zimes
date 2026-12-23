-- Ceļa Zīmes — ATCELŠANA: client-errors-3-uuid.sql (Nr. 63, kļūdu tīrītājs — UUID).
-- Palaid TIKAI, ja pēc Nr. 63 kaut kas nestrādā.
--
-- KĀ PALAIST: Supabase → SQL Editor → New query → ielīmē visu šo failu → Run. Otrreiz palaists — atsakās (nav ko atcelt).
-- Ko dara: atjauno cz_scrub no client-errors.sql vārdu pa vārdam. Datus nemaina.

do $$ begin
  if not exists (select 1 from public.cz_migrations where seq = 63) then
    raise exception 'Nr. 63 (client-errors-3-uuid.sql) nav palaists — nav ko atcelt.';
  end if;
  if exists (select 1 from public.cz_migrations where seq >= 64) then
    raise exception 'Pēc Nr. 63 palaisti jaunāki faili — vispirms atcel tos (sk. MIGRATIONS.md).';
  end if;
end $$;

-- ---------- client-errors.sql ----------
create or replace function public.cz_scrub(t text, maxlen int) returns text
  language sql immutable set search_path = public as
$$
  select left(btrim(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(
           coalesce(t, ''),
           '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}', '…', 'g'),                    -- e-pasti
           'eyJ[A-Za-z0-9_-]{8,}(\.[A-Za-z0-9_-]+)*', '…', 'g'),                              -- JWT
           '\m(sk|pk|rk|sb|whsec|acct|cus|pi|ch|re)_[A-Za-z0-9_]{6,}', '…', 'g'),             -- atslēgas, ID
           '[?#][^\s"'')]*', '', 'g'),                                                       -- URL parametri
           '-?\d{1,3}\.\d{3,}', '…', 'g'),                                                    -- koordinātas
           '\d{6,}', '…', 'g')),                                                             -- garas ciparu virknes
         maxlen)
$$;
revoke all on function public.cz_scrub(text, int) from public, anon, authenticated;

delete from public.cz_migrations where seq = 63;
