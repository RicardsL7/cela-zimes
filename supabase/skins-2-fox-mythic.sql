-- Ceļa Zīmes — Garāža: lapsai 2 Mythic tērpi (29.11.2026, īpašnieka vēlme „Lapsas skiniem nav Mythic”).
-- Tagad katram tēlam ir Mythic: „Deviņastu lapsa” (1200) un „Ziemeļblāzma” (1500). Attēli — skins/<id>.svg (skins.js).
--
-- KĀ PALAIST: Supabase → SQL Editor → New query → ielīmē visu šo failu → Run. Var palaist atkārtoti.
-- Palaist PĒC fares-1-tariff.sql (secība — supabase/ORDER.txt, Nr. 40). Esošie pirkumi un uzvilktie tērpi paliek.
-- Rindas sakrīt ar supabase/coins-3-skins.sql (to ģenerē tools/skins/build.js).

do $$ begin
  if to_regprocedure('public.cz_migration_begin(integer, text)') is null or to_regclass('public.fare_tariffs') is null
     or to_regprocedure('public.skins_list()') is null then
    raise exception 'Vispirms palaid visus iepriekšējos failus līdz fares-1-tariff.sql (secība — supabase/ORDER.txt).';
  end if;
end $$;
select public.cz_migration_begin(40, 'skins-2-fox-mythic.sql');

insert into public.skins (id, name, price, animal, shop_image, map_image, sort) values
  ('kitsune', 'Deviņastu lapsa', 1200, 'fox', 'skins/kitsune.svg', 'skins/kitsune-map.svg', 9),
  ('aurora', 'Ziemeļblāzma', 1500, 'fox', 'skins/aurora.svg', 'skins/aurora-map.svg', 10)
on conflict (id) do update set name = excluded.name, price = excluded.price, animal = excluded.animal,
  shop_image = excluded.shop_image, map_image = excluded.map_image, sort = excluded.sort;

select public.cz_migration_done(40, 'skins-2-fox-mythic.sql');
