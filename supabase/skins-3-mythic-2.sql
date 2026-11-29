-- Ceļa Zīmes — Garāža: otrā Mythic kārta — katram no 8 tēliem vēl 2 tērpi (2000 un 2500 monētas), 29.11.2026,
-- īpašnieka vēlme. Jaunas tēmas: lava, mežs, neons, sakura, zibens, kristāls, okeāns, konfektes, spoki, Jāņi.
-- Lapsu attēli — skins/<id>.svg (skins.js), pārējo tēlu — skins-art.js (zīmē lietotne).
--
-- KĀ PALAIST: Supabase → SQL Editor → New query → ielīmē visu šo failu → Run. Var palaist atkārtoti.
-- Palaist PĒC skins-2-fox-mythic.sql (secība — supabase/ORDER.txt, Nr. 41). Esošie pirkumi un uzvilktie tērpi paliek.
-- Rindas sakrīt ar supabase/coins-3-skins.sql (to ģenerē tools/skins/build.js).

do $$ begin
  if to_regprocedure('public.cz_migration_begin(integer, text)') is null or to_regprocedure('public.skins_list()') is null
     or not exists (select 1 from public.skins where id = 'kitsune') then
    raise exception 'Vispirms palaid visus iepriekšējos failus līdz skins-2-fox-mythic.sql (secība — supabase/ORDER.txt).';
  end if;
end $$;
select public.cz_migration_begin(41, 'skins-3-mythic-2.sql');

insert into public.skins (id, name, price, animal, shop_image, map_image, sort) values
  ('thunder', 'Zibens lapsa', 2000, 'fox', 'skins/thunder.svg', 'skins/thunder-map.svg', 11),
  ('ligo', 'Jāņu lapsa', 2500, 'fox', 'skins/ligo.svg', 'skins/ligo-map.svg', 12),
  ('bear-lavas-lacis', 'Lavas lācis', 2000, 'bear', 'skins-art.js#bear-lavas-lacis', 'skins-art.js#bear-lavas-lacis', 501),
  ('bear-meza-gars', 'Meža gars', 2500, 'bear', 'skins-art.js#bear-meza-gars', 'skins-art.js#bear-meza-gars', 502),
  ('cat-neona-kakis', 'Neona kaķis', 2000, 'cat', 'skins-art.js#cat-neona-kakis', 'skins-art.js#cat-neona-kakis', 503),
  ('cat-sakuras-kakis', 'Sakuras kaķis', 2500, 'cat', 'skins-art.js#cat-sakuras-kakis', 'skins-art.js#cat-sakuras-kakis', 504),
  ('panda-zibens-panda', 'Zibens panda', 2000, 'panda', 'skins-art.js#panda-zibens-panda', 'skins-art.js#panda-zibens-panda', 505),
  ('panda-kristala-panda', 'Kristāla panda', 2500, 'panda', 'skins-art.js#panda-kristala-panda', 'skins-art.js#panda-kristala-panda', 506),
  ('penguin-okeana-valdnieks', 'Okeāna valdnieks', 2000, 'penguin', 'skins-art.js#penguin-okeana-valdnieks', 'skins-art.js#penguin-okeana-valdnieks', 507),
  ('penguin-konfeksu-pingvins', 'Konfekšu pingvīns', 2500, 'penguin', 'skins-art.js#penguin-konfeksu-pingvins', 'skins-art.js#penguin-konfeksu-pingvins', 508),
  ('owl-spoku-puce', 'Spoku pūce', 2000, 'owl', 'skins-art.js#owl-spoku-puce', 'skins-art.js#owl-spoku-puce', 509),
  ('owl-janu-puce', 'Jāņu pūce', 2500, 'owl', 'skins-art.js#owl-janu-puce', 'skins-art.js#owl-janu-puce', 510),
  ('bunny-ziedu-zakis', 'Ziedu zaķis', 2000, 'bunny', 'skins-art.js#bunny-ziedu-zakis', 'skins-art.js#bunny-ziedu-zakis', 511),
  ('bunny-dargakmens-zakis', 'Dārgakmens zaķis', 2500, 'bunny', 'skins-art.js#bunny-dargakmens-zakis', 'skins-art.js#bunny-dargakmens-zakis', 512),
  ('raccoon-neona-jenots', 'Neona jenots', 2000, 'raccoon', 'skins-art.js#raccoon-neona-jenots', 'skins-art.js#raccoon-neona-jenots', 513),
  ('raccoon-vulkana-jenots', 'Vulkāna jenots', 2500, 'raccoon', 'skins-art.js#raccoon-vulkana-jenots', 'skins-art.js#raccoon-vulkana-jenots', 514)
on conflict (id) do update set name = excluded.name, price = excluded.price, animal = excluded.animal,
  shop_image = excluded.shop_image, map_image = excluded.map_image, sort = excluded.sort;

select public.cz_migration_done(41, 'skins-3-mythic-2.sql');
