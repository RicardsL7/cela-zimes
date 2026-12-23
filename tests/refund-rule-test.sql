-- Scenāriji supabase/rides-24-refund-rule.sql (Nr. 65, audits 21.12 Nr. 7, lēmums A). Tikai lokālai datubāzei, NE produkcijai. Atceļ.
\set QUIET 1
reset role;
create or replace function pg_temp.ok(n text, c boolean) returns void language plpgsql as $$ begin raise notice '%: %', case when c then 'PASS' else 'FAIL' end, n; end $$;
create or replace function pg_temp.as_user(u uuid, q text) returns text language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', u::text, true);
  set local role authenticated;
  execute q;
  reset role;
  return null;
exception when others then
  reset role;
  return sqlerrm;
end $$;
create temp table cand (id uuid);
grant insert, select, delete on cand to authenticated;
create or replace function pg_temp.cand(u uuid, o uuid) returns boolean language plpgsql as $$
begin
  delete from cand;
  perform pg_temp.as_user(u, 'insert into cand select * from ride_refund_candidates()');
  return exists (select 1 from cand where id = o);
end $$;
create temp table bl (j jsonb);
grant insert, select, delete on bl to authenticated;
create or replace function pg_temp.due(u uuid) returns boolean language plpgsql as $$
begin
  delete from bl;
  perform pg_temp.as_user(u, 'insert into bl select account_delete_check()');
  return exists (select 1 from bl, jsonb_array_elements(j->'blockers') x where x->>'kind' = 'refund_due');
end $$;
-- Brauciens: pieprasījums (depart_at = now() + dt), šofera piedāvājums, saskaņots, samaksāts ar karti
create or replace function pg_temp.pas(n int) returns uuid language sql as $$ select ('65a00000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
create or replace function pg_temp.ride(n int, dt interval) returns uuid language plpgsql as $$
declare rq uuid := ('65110000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid;
        of uuid := ('65220000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid;
begin
  insert into auth.users (id) values (pg_temp.pas(n));
  insert into profiles (id, name) values (pg_temp.pas(n), 'Pasažieris N' || n);
  insert into ride_requests (id, user_id, from_lat, from_lng, to_lat, to_lng, depart_at)
    values (rq, pg_temp.pas(n), 56.95, 24.10, 56.97, 24.15, now() + dt);
  insert into ride_offers (id, request_id, driver_id, eta_min) values (of, rq, '65b00000-0000-0000-0000-00000000000b', 5);
  update ride_offers set status = 'accepted' where id = of;
  update ride_requests set status = 'matched' where id = rq;
  insert into ride_payments (offer_id, session_id) values (of, 'cs_test_N65fixture' || lpad(n::text, 4, '0'));
  perform set_config('cz.pay_mark', 'on', true);
  update ride_payments set status = 'paid' where offer_id = of;
  perform set_config('cz.pay_mark', 'off', true);
  return of;
end $$;
begin;
insert into auth.users (id) values ('65b00000-0000-0000-0000-00000000000b');
insert into profiles (id, name) values ('65b00000-0000-0000-0000-00000000000b', 'Šoferis N');
create temp table o (n int primary key, id uuid);
insert into o select 1, pg_temp.ride(1, interval '2 hours');     -- šoferis atceļ pirms izbraukšanas
insert into o select 2, pg_temp.ride(2, interval '2 hours');     -- pasažieris atceļ pirms izbraukšanas
insert into o select 3, pg_temp.ride(3, interval '-30 minutes'); -- pasažieris atceļ pēc izbraukšanas laika
insert into o select 4, pg_temp.ride(4, interval '-3 hours');    -- termiņš (ride_expire)
insert into o select 5, pg_temp.ride(5, interval '-30 minutes'); -- šoferis atceļ pēc izbraukšanas laika (pirms iekāpšanas)
insert into o select 6, pg_temp.ride(6, interval '2 hours');     -- vecs ieraksts bez cancelled_by
create or replace function pg_temp.oid(n int) returns uuid language sql as $$ select id from o where o.n = $1 $$;
create or replace function pg_temp.rid(n int) returns uuid language sql as $$ select request_id from ride_offers where id = (select id from o where o.n = $1) $$;

-- 1) Šoferis atceļ pirms izbraukšanas → automātiski
select pg_temp.ok('Nr. 65: šoferis atceļ (pirms izbraukšanas) — atcelšana izdodas', pg_temp.as_user('65b00000-0000-0000-0000-00000000000b',
  format($q$update ride_offers set status = 'cancelled' where id = %L$q$, pg_temp.oid(1))) is null);
select pg_temp.ok('Nr. 65: piedāvājumā pierakstīts „driver” un laiks', (select cancelled_by = 'driver' and cancelled_at between now() - interval '1 minute' and clock_timestamp()
  from ride_offers where id = pg_temp.oid(1)));
select pg_temp.ok('Nr. 65: šofera atcelšana → automātiska atmaksa (ride_auto_refund_ok, kandidāts pasažierim un šoferim)',
  ride_auto_refund_ok(pg_temp.oid(1)) and pg_temp.cand(pg_temp.pas(1), pg_temp.oid(1)) and pg_temp.cand('65b00000-0000-0000-0000-00000000000b', pg_temp.oid(1)));
select pg_temp.ok('Nr. 65: konta dzēšanu bloķē nepabeigta automātiskā atmaksa (refund_due)', pg_temp.due(pg_temp.pas(1)));

-- 2) Pasažieris atceļ pirms izbraukšanas → automātiski
select pg_temp.ok('Nr. 65: pasažieris atceļ pirms izbraukšanas laika', pg_temp.as_user(pg_temp.pas(2),
  format($q$update ride_requests set status = 'cancelled' where id = %L$q$, pg_temp.rid(2))) is null);
select pg_temp.ok('Nr. 65: pieprasījumā pierakstīts „passenger”', (select cancelled_by from ride_requests where id = pg_temp.rid(2)) = 'passenger');
select pg_temp.ok('Nr. 65: pasažiera atcelšana pirms izbraukšanas → automātiska atmaksa', ride_auto_refund_ok(pg_temp.oid(2)) and pg_temp.cand(pg_temp.pas(2), pg_temp.oid(2)));

-- 3) Pasažieris atceļ pēc izbraukšanas laika → NAV automātiski
select pg_temp.ok('Nr. 65: pasažieris atceļ pēc izbraukšanas laika — atcelšana izdodas', pg_temp.as_user(pg_temp.pas(3),
  format($q$update ride_requests set status = 'cancelled' where id = %L$q$, pg_temp.rid(3))) is null);
select pg_temp.ok('Nr. 65: pasažiera atcelšana pēc izbraukšanas → nav automātiskas atmaksas, nav kandidāts',
  not ride_auto_refund_ok(pg_temp.oid(3)) and not pg_temp.cand(pg_temp.pas(3), pg_temp.oid(3)) and not pg_temp.cand('65b00000-0000-0000-0000-00000000000b', pg_temp.oid(3)));

-- 4) Termiņš (ride_expire; to izsauc arī pasažieris) → „system”, NAV automātiski
select pg_temp.as_user(pg_temp.pas(4), 'select ride_expire()');
select pg_temp.ok('Nr. 65: termiņš atceļ kā „system” (arī ja ride_expire izsauc pasažieris)',
  (select o.status = 'cancelled' and o.cancelled_by = 'system' and r.cancelled_by = 'system' from ride_offers o join ride_requests r on r.id = o.request_id where o.id = pg_temp.oid(4)));
select pg_temp.ok('Nr. 65: pēc ride_expire tajā pašā transakcijā atcelšana atkal pēc lomas (cz.cancel_by atjaunots)', coalesce(current_setting('cz.cancel_by', true), '') = '');
select pg_temp.ok('Nr. 65: termiņš → nav automātiskas atmaksas (agrāk — pilna atmaksa)', not ride_auto_refund_ok(pg_temp.oid(4)) and not pg_temp.cand(pg_temp.pas(4), pg_temp.oid(4)));
select pg_temp.ok('Nr. 65: termiņš un vēla pasažiera atcelšana — konta dzēšanu nebloķē (refund_due tikai automātiskajām)',
  not pg_temp.due(pg_temp.pas(4)) and not pg_temp.due(pg_temp.pas(3)));

-- 5) Šoferis atceļ pēc izbraukšanas laika (pirms iekāpšanas) → automātiski
select pg_temp.as_user('65b00000-0000-0000-0000-00000000000b', format($q$update ride_offers set status = 'cancelled' where id = %L$q$, pg_temp.oid(5)));
select pg_temp.ok('Nr. 65: šoferis atceļ arī pēc izbraukšanas laika → automātiski', ride_auto_refund_ok(pg_temp.oid(5)));

-- 6) Viltot nevar; svešs nav ne šoferis, ne pasažieris
select pg_temp.as_user(pg_temp.pas(3), format($q$update ride_requests set cancelled_by = 'driver', cancelled_at = now() - interval '1 day' where id = %L$q$, pg_temp.rid(3)));
select pg_temp.ok('Nr. 65: pasažieris nevar pārrakstīt cancelled_by / cancelled_at', (select cancelled_by = 'passenger' and cancelled_at > now() - interval '1 minute' from ride_requests where id = pg_temp.rid(3))
  and not ride_auto_refund_ok(pg_temp.oid(3)));
select pg_temp.ok('Nr. 65: jauns ieraksts ar cancelled_by — notīrīts', pg_temp.as_user(pg_temp.pas(3),
  $q$insert into ride_requests (id, user_id, from_lat, from_lng, to_lat, to_lng, depart_at, cancelled_by, cancelled_at)
     values ('65110000-0000-0000-0000-000000000099', '65a00000-0000-0000-0000-000000000003', 56.95, 24.10, 56.97, 24.15, now() + interval '1 hour', 'driver', now())$q$) is null);
select pg_temp.ok('Nr. 65: … un cancelled_by / cancelled_at tukši', (select cancelled_by is null and cancelled_at is null from ride_requests where id = '65110000-0000-0000-0000-000000000099'));

-- 7) Vecs ieraksts (atcelts pirms Nr. 65, cancelled_by nav) → nav automātiski
alter table ride_offers disable trigger zz_ride_offers_cancel_stamp;
update ride_offers set status = 'cancelled' where id = pg_temp.oid(6);
alter table ride_offers enable trigger zz_ride_offers_cancel_stamp;
select pg_temp.ok('Nr. 65: ieraksts pēc Nr. 65 bez atzīmes (trigeris bija atslēgts) → nav automātiski (piesardzīgi)', not ride_auto_refund_ok(pg_temp.oid(6)));
update ride_offers set created_at = (select applied_at from cz_migrations where seq = 65) - interval '1 hour' where id = pg_temp.oid(6);
select pg_temp.ok('Nr. 65: atcelts pirms Nr. 65 (vecs ieraksts bez atzīmes) → kā agrāk (tobrīd spēkā esošie noteikumi: automātiski)', ride_auto_refund_ok(pg_temp.oid(6)));

-- 9) Bez lietotāja (konta dzēšana panelī, service_role) pirms izbraukšanas → automātiski; secības
insert into o select 7, pg_temp.ride(7, interval '2 hours');
insert into o select 8, pg_temp.ride(8, interval '-30 minutes');
insert into o select 9, pg_temp.ride(9, interval '-30 minutes');
select set_config('request.jwt.claim.sub', '', true);
update ride_offers set status = 'cancelled' where id = pg_temp.oid(7);
select pg_temp.ok('Nr. 65: atcelts bez lietotāja (piem. konta dzēšana panelī) pirms izbraukšanas → „system”, automātiski',
  (select cancelled_by from ride_offers where id = pg_temp.oid(7)) = 'system' and ride_auto_refund_ok(pg_temp.oid(7)));
select pg_temp.as_user('65b00000-0000-0000-0000-00000000000b', format($q$update ride_offers set status = 'cancelled' where id = %L$q$, pg_temp.oid(8)));
select pg_temp.as_user(pg_temp.pas(8), format($q$update ride_requests set status = 'cancelled' where id = %L$q$, pg_temp.rid(8)));
select pg_temp.ok('Nr. 65: šoferis atceļ → pieprasījums atveras → pasažieris atceļ vēlu ⇒ pirmā atcelšana (šoferis) — automātiski',
  (select status from ride_requests where id = pg_temp.rid(8)) = 'cancelled' and ride_auto_refund_ok(pg_temp.oid(8)));
select pg_temp.as_user(pg_temp.pas(9), format($q$update ride_requests set status = 'cancelled' where id = %L$q$, pg_temp.rid(9)));
select pg_temp.as_user('65b00000-0000-0000-0000-00000000000b', format($q$update ride_offers set status = 'cancelled' where id = %L$q$, pg_temp.oid(9)));
select pg_temp.ok('Nr. 65: pasažieris atceļ vēlu → pēc tam šoferis ⇒ pirmā atcelšana (pasažieris, vēlu) — nav automātiski', not ride_auto_refund_ok(pg_temp.oid(9)));
insert into o select 10, pg_temp.ride(10, interval '-30 minutes');
select pg_temp.ok('Nr. 65: neatcelts (saskaņots) brauciens — nav automātiski', not ride_auto_refund_ok(pg_temp.oid(10)));

-- 8) Atvērts no jauna → atzīmes notīrītas; tiesības
select pg_temp.ok('Nr. 65: pieprasījums atkal atvērts (šoferis atcēla) — tam nav atcelšanas atzīmes',
  (select status = 'open' and cancelled_by is null and cancelled_at is null from ride_requests where id = pg_temp.rid(1)));
select pg_temp.ok('Nr. 65: ride_auto_refund_ok — tikai serverim (service_role), ne anon / authenticated',
  not has_function_privilege('anon', 'public.ride_auto_refund_ok(uuid)', 'execute') and not has_function_privilege('authenticated', 'public.ride_auto_refund_ok(uuid)', 'execute')
  and has_function_privilege('service_role', 'public.ride_auto_refund_ok(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'public.ride_cancel_stamp()', 'execute'));
rollback;
