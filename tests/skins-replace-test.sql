-- Scenario test for supabase/skins-4-replace-2.sql (Nr. 42): old Midsummer skins hidden, owners moved to the new ones. PASS / FAIL.
\set QUIET 1
reset role;
create or replace function pg_temp.ok(n text, c boolean) returns void language plpgsql as $$ begin raise notice '%: %', case when c then 'PASS' else 'FAIL' end, n; end $$;
begin;
select pg_temp.ok('old skins hidden', (select bool_and(not active) from skins where id in ('ligo', 'owl-janu-puce')) and not exists (select 1 from skins_list() where id in ('ligo', 'owl-janu-puce')));
select pg_temp.ok('new skins listed', (select count(*) = 2 from skins_list() where id in ('solar', 'owl-mehaniska-puce')));
-- someone owned and wore the old fox — re-running the file moves it
insert into auth.users (id) values ('00000000-0000-0000-0000-00000000aa42') on conflict do nothing;
insert into user_wallet (user_id, equipped_skin) values ('00000000-0000-0000-0000-00000000aa42', 'ligo') on conflict (user_id) do update set equipped_skin = 'ligo';
insert into user_skins (user_id, skin_id) values ('00000000-0000-0000-0000-00000000aa42', 'ligo');
\i supabase/skins-4-replace-2.sql
select pg_temp.ok('owner moved to solar', exists (select 1 from user_skins where user_id = '00000000-0000-0000-0000-00000000aa42' and skin_id = 'solar'));
select pg_temp.ok('equipped moved to solar', (select equipped_skin = 'solar' from user_wallet where user_id = '00000000-0000-0000-0000-00000000aa42'));
select pg_temp.ok('old one cannot be bought', not exists (select 1 from skins where id = 'ligo' and active));
rollback;
