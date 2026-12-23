-- Scenāriji supabase/presence-3-viewers.sql (Nr. 60, audits 21.12 Nr. 15): presence_viewers ne ilgāk par 10 min.
-- Tikai lokālai datubāzei, NE produkcijai. Viena transakcija, atceļ.
\set QUIET 1
reset role;
create or replace function pg_temp.ok(n text, c boolean) returns void language plpgsql as $$ begin raise notice '%: %', case when c then 'PASS' else 'FAIL' end, n; end $$;
begin;
insert into auth.users (id) values ('a6000000-0000-0000-0000-00000000000a'), ('a6000000-0000-0000-0000-00000000000b'), ('a6000000-0000-0000-0000-00000000000c') on conflict do nothing;
insert into presence_viewers (user_id, lat, lng, first_lat, first_lng, first_at, last_at) values
  ('a6000000-0000-0000-0000-00000000000a', 56.95, 24.1, 56.95, 24.1, now() - interval '20 minutes', now() - interval '5 minutes 30 seconds'),
  ('a6000000-0000-0000-0000-00000000000b', 56.95, 24.1, 56.95, 24.1, now() - interval '20 minutes', now() - interval '4 minutes');
create temp table r60 as select public.cz_cleanup() as r;
select pg_temp.ok('Nr. 60: cz_cleanup dzēš > 5 min (ar plānotāju ik 5 min — ≤ 10 min), atstāj < 5 min',
  not exists (select 1 from presence_viewers where user_id = 'a6000000-0000-0000-0000-00000000000a')
  and exists (select 1 from presence_viewers where user_id = 'a6000000-0000-0000-0000-00000000000b')
  and (select (r->'deleted'->>'presence_viewers')::int = 1 and (r->>'ok')::boolean from r60));
-- presence_nearby (jebkura lietotāja izsaukums) arī dzēš vecākas par 5 min
update presence_viewers set last_at = now() - interval '6 minutes' where user_id = 'a6000000-0000-0000-0000-00000000000b';
select set_config('request.jwt.claim.sub', 'a6000000-0000-0000-0000-00000000000c', true);
set local role authenticated;
create temp table n60 as select public.presence_nearby(56.95, 24.1, 50) as r;
reset role;
select pg_temp.ok('Nr. 60: presence_nearby dzēš citu lietotāju rindas > 5 min',
  not exists (select 1 from presence_viewers where user_id = 'a6000000-0000-0000-0000-00000000000b')
  and exists (select 1 from presence_viewers where user_id = 'a6000000-0000-0000-0000-00000000000c'));
rollback;
