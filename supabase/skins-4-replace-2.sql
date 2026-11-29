-- Ceļa Zīmes — Garāža: 2 Mythic tērpus nomaina pret citiem (29.11.2026, īpašnieka vēlme — bez latviskām tēmām):
--   „Jāņu lapsa” (ligo)          → „Saules lapsa” (solar)
--   „Jāņu pūce” (owl-janu-puce)  → „Mehāniskā pūce” (owl-mehaniska-puce)
-- Vecās rindas NEdzēš — tikai paslēpj (active = false), lai nekas nesalūzt. Ja kāds veco jau nopircis vai uzvilcis,
-- viņam tas pats tiek pārcelts uz jauno tērpu (bez maksas).
--
-- KĀ PALAIST: Supabase → SQL Editor → New query → ielīmē visu šo failu → Run. Var palaist atkārtoti.
-- Palaist PĒC skins-3-mythic-2.sql (secība — supabase/ORDER.txt, Nr. 42).

do $$ begin
  if to_regprocedure('public.cz_migration_begin(integer, text)') is null
     or not exists (select 1 from public.skins where id = 'owl-janu-puce') then
    raise exception 'Vispirms palaid visus iepriekšējos failus līdz skins-3-mythic-2.sql (secība — supabase/ORDER.txt).';
  end if;
end $$;
select public.cz_migration_begin(42, 'skins-4-replace-2.sql');

insert into public.skins (id, name, price, animal, shop_image, map_image, sort) values
  ('solar', 'Saules lapsa', 2500, 'fox', 'skins/solar.svg', 'skins/solar-map.svg', 12),
  ('owl-mehaniska-puce', 'Mehāniskā pūce', 2500, 'owl', 'skins-art.js#owl-mehaniska-puce', 'skins-art.js#owl-mehaniska-puce', 510)
on conflict (id) do update set name = excluded.name, price = excluded.price, animal = excluded.animal,
  shop_image = excluded.shop_image, map_image = excluded.map_image, sort = excluded.sort, active = true;

-- Īpašumu un uzvilkto tērpu pārcelšana (vecais → jaunais)
with m(old_id, new_id) as (values ('ligo', 'solar'), ('owl-janu-puce', 'owl-mehaniska-puce'))
insert into public.user_skins (user_id, skin_id, acquired_at)
select us.user_id, m.new_id, us.acquired_at from public.user_skins us join m on m.old_id = us.skin_id
on conflict (user_id, skin_id) do nothing;
update public.user_wallet set equipped_skin = case equipped_skin when 'ligo' then 'solar' else 'owl-mehaniska-puce' end
where equipped_skin in ('ligo', 'owl-janu-puce');

update public.skins set active = false where id in ('ligo', 'owl-janu-puce');

select public.cz_migration_done(42, 'skins-4-replace-2.sql');
