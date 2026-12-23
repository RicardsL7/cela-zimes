-- Scenāriji supabase/account-4-refund-review.sql (Nr. 67, audits 21.12 Nr. 7 — īpašnieka lēmums 23.12: šoferis nevar dzēst kontu,
-- kamēr ar karti samaksāts brauciens atcelts bez automātiskas atmaksas un nav atmaksāts / izskatīts). Tikai lokālai datubāzei. Atceļ.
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
create temp table bl (j jsonb);
grant insert, select, delete on bl to authenticated;
-- Lietotāja paša pārbaude (account_delete_check) → šī brauciena 'refund_review' ieraksts vai null
create or replace function pg_temp.rv(u uuid, o uuid) returns jsonb language plpgsql as $$
begin
  delete from bl;
  perform pg_temp.as_user(u, 'insert into bl select account_delete_check()');
  return (select x from bl, jsonb_array_elements(j->'blockers') x where x->>'kind' = 'refund_review' and x->>'offer_id' = o::text limit 1);
end $$;
create or replace function pg_temp.kinds(u uuid, o uuid) returns text language plpgsql as $$
begin
  delete from bl;
  perform pg_temp.as_user(u, 'insert into bl select account_delete_check()');
  return (select coalesce(string_agg(x->>'kind', ',' order by x->>'kind'), '') from bl, jsonb_array_elements(j->'blockers') x where x->>'offer_id' = o::text);
end $$;
create or replace function pg_temp.drv() returns uuid language sql as $$ select '67b00000-0000-0000-0000-00000000000b'::uuid $$;
-- 1. scenārijam — atsevišķs šoferis (citu viņa braucienu nav, tāpēc dzēšanu bloķē tikai refund_review)
create or replace function pg_temp.drv1() returns uuid language sql as $$ select '67b00000-0000-0000-0000-00000000000c'::uuid $$;
create or replace function pg_temp.pas(n int) returns uuid language sql as $$ select ('67a00000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
-- Brauciens n: pieprasījums (depart_at = now() + dt), šofera piedāvājums, saskaņots; paid — samaksāts ar karti
create or replace function pg_temp.ride(n int, dt interval, paid boolean default true, d uuid default '67b00000-0000-0000-0000-00000000000b') returns uuid language plpgsql as $$
declare rq uuid := ('67110000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid;
        of uuid := ('67220000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid;
begin
  insert into auth.users (id) values (pg_temp.pas(n));
  insert into profiles (id, name) values (pg_temp.pas(n), 'Pasažieris R' || n);
  insert into ride_requests (id, user_id, from_lat, from_lng, to_lat, to_lng, depart_at)
    values (rq, pg_temp.pas(n), 56.95, 24.10, 56.97, 24.15, now() + dt);
  insert into ride_offers (id, request_id, driver_id, eta_min) values (of, rq, d, 5);
  update ride_offers set status = 'accepted' where id = of;
  update ride_requests set status = 'matched' where id = rq;
  if paid then
    insert into ride_payments (offer_id, session_id) values (of, 'cs_test_N67fixture' || lpad(n::text, 4, '0'));
    perform set_config('cz.pay_mark', 'on', true);
    update ride_payments set status = 'paid' where offer_id = of;
    perform set_config('cz.pay_mark', 'off', true);
  end if;
  return of;
end $$;
-- Pasažieris atceļ (pieprasījumu) kā lietotājs
create or replace function pg_temp.pcancel(n int) returns text language sql as $$
  select pg_temp.as_user(pg_temp.pas(n), format($q$update ride_requests set status = 'cancelled' where id = (select request_id from ride_offers where id = %L)$q$,
    ('67220000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid)) $$;
-- Atcelšanu „pārceļ pagātnē” (trigeri izslēgti tikai šim UPDATE — tā laiku raksta tikai trigeris)
create or replace function pg_temp.age(o uuid, d interval) returns void language plpgsql as $$
begin
  set local session_replication_role = replica;
  update ride_requests set cancelled_at = cancelled_at - d, depart_at = depart_at - d where id = (select request_id from ride_offers where id = o);
  update ride_offers set cancelled_at = cancelled_at - d where id = o;
  set local session_replication_role = origin;
end $$;
-- Ziņojums par braucienu (kā lietotājs)
create or replace function pg_temp.report(u uuid, o uuid) returns text language sql as $$
  select pg_temp.as_user(u, format($q$insert into user_reports (offer_id, reason, details) values (%L, 'payment', 'nav atmaksāts')$q$, o)) $$;

begin;
insert into auth.users (id) values (pg_temp.drv());
insert into profiles (id, name) values (pg_temp.drv(), 'Šoferis R');
insert into auth.users (id) values (pg_temp.drv1());
insert into profiles (id, name) values (pg_temp.drv1(), 'Šoferis R1');
create temp table o (n int primary key, id uuid);
insert into o select 1, pg_temp.ride(1, interval '-30 minutes', true, pg_temp.drv1());   -- pasažieris atceļ pēc izbraukšanas laika (šoferis R1)
insert into o select 2, pg_temp.ride(2, interval '-30 minutes');          -- tas pats, šoferis pēc tam atmaksā
insert into o select 3, pg_temp.ride(3, interval '-30 minutes');          -- ziņojums: gaida → izskatīts → jauns
insert into o select 4, pg_temp.ride(4, interval '-30 minutes');          -- > 30 dienas, ziņojuma nav
insert into o select 5, pg_temp.ride(5, interval '-30 minutes');          -- > 30 dienas, ziņojums gaida
insert into o select 6, pg_temp.ride(6, interval '2 hours');              -- šoferis atceļ pirms izbraukšanas (automātiski)
insert into o select 7, pg_temp.ride(7, interval '-30 minutes', false);   -- skaidrā naudā, atcelts pēc laika
insert into o select 8, pg_temp.ride(8, interval '-3 hours');             -- termiņš (ride_expire — šoferis neapstiprināja iekāpšanu)
insert into o select 9, pg_temp.ride(9, interval '-30 minutes');          -- pasažieris pēc tam dzēš kontu
insert into o select 10, pg_temp.ride(10, interval '-30 minutes');        -- pasažieris bija iekāpis, brauciens atcelts
create or replace function pg_temp.oid(n int) returns uuid language sql as $$ select id from o where o.n = $1 $$;

-- 1) Pasažieris atceļ pēc izbraukšanas laika → nav automātiski → šoferim bloķē 30 dienas
select pg_temp.ok('Nr. 67: pasažieris atceļ pēc izbraukšanas laika', pg_temp.pcancel(1) is null);
select pg_temp.ok('Nr. 67: automātiskas atmaksas nav (Nr. 65)', not ride_auto_refund_ok(pg_temp.oid(1)));
select pg_temp.ok('Nr. 67: šoferim konta dzēšanu bloķē refund_review (agrāk — varēja dzēst)', pg_temp.rv(pg_temp.drv1(), pg_temp.oid(1)) is not null);
select pg_temp.ok('Nr. 67: until — 30 dienas pēc atcelšanas',
  (select (pg_temp.rv(pg_temp.drv1(), pg_temp.oid(1))->>'until')::timestamptz - cancelled_at = interval '30 days'
   from ride_requests where id = (select request_id from ride_offers where id = pg_temp.oid(1))));
select pg_temp.ok('Nr. 67: role = driver', pg_temp.rv(pg_temp.drv1(), pg_temp.oid(1))->>'role' = 'driver');
select pg_temp.ok('Nr. 67: pasažiera konta dzēšanu tas nebloķē', pg_temp.kinds(pg_temp.pas(1), pg_temp.oid(1)) = '');
select pg_temp.ok('Nr. 67: delete_my_account šoferim atsakās (account_busy)',
  coalesce(pg_temp.as_user(pg_temp.drv1(), 'select delete_my_account()'), '') like 'account_busy%');
select pg_temp.ok('Nr. 67: šoferis nav dzēsts', exists (select 1 from auth.users where id = pg_temp.drv1()));
select pg_temp.ok('Nr. 67: servera pārbaude (ride-pay close, account_delete_blockers) — tas pats',
  exists (select 1 from jsonb_array_elements(account_delete_blockers(pg_temp.drv1())->'blockers') x where x->>'kind' = 'refund_review' and x->>'offer_id' = pg_temp.oid(1)::text));

-- 2) Šoferis atmaksā → vairs nebloķē
select pg_temp.pcancel(2);
select pg_temp.ok('Nr. 67: pirms atmaksas — bloķē', pg_temp.rv(pg_temp.drv(), pg_temp.oid(2)) is not null);
select ride_payment_mark(pg_temp.drv(), pg_temp.oid(2), 'refunded', 're_TESTN67refund02', 'driver_refund', 1000);
select pg_temp.ok('Nr. 67: pēc atmaksas (status refunded) — nebloķē', pg_temp.rv(pg_temp.drv(), pg_temp.oid(2)) is null);

-- 3) Pasažiera ziņojums: gaida → until nav (līdz izskatīšanai); izskatīts → nebloķē; jauns ziņojums → atkal bloķē
select pg_temp.pcancel(3);
select pg_temp.ok('Nr. 67: pasažieris ziņo par braucienu', pg_temp.report(pg_temp.pas(3), pg_temp.oid(3)) is null);
select pg_temp.ok('Nr. 67: ziņojums gaida izskatīšanu → bloķē, until = null', (select x ? 'until' and x->'until' = 'null'::jsonb from (select pg_temp.rv(pg_temp.drv(), pg_temp.oid(3)) x) s));
update user_reports set status = 'reviewed', reviewed_at = now() where offer_id = pg_temp.oid(3);   -- kā admin_user_report_set
select pg_temp.ok('Nr. 67: sniedzējs izskatīja ziņojumu → nebloķē (arī 30 dienu laikā)', pg_temp.rv(pg_temp.drv(), pg_temp.oid(3)) is null);
select pg_temp.report(pg_temp.pas(3), pg_temp.oid(3));
select pg_temp.ok('Nr. 67: jauns neizskatīts ziņojums → atkal bloķē', pg_temp.rv(pg_temp.drv(), pg_temp.oid(3)) is not null);
update user_reports set status = 'closed', reviewed_at = now() where offer_id = pg_temp.oid(3) and status = 'new';
select pg_temp.ok('Nr. 67: slēgts (closed) → nebloķē', pg_temp.rv(pg_temp.drv(), pg_temp.oid(3)) is null);

-- 4) > 30 dienas pēc atcelšanas, ziņojuma nav → nebloķē
select pg_temp.pcancel(4);
select pg_temp.age(pg_temp.oid(4), interval '29 days');
select pg_temp.ok('Nr. 67: 29 dienas pēc atcelšanas — vēl bloķē', pg_temp.rv(pg_temp.drv(), pg_temp.oid(4)) is not null);
select pg_temp.age(pg_temp.oid(4), interval '2 days');
select pg_temp.ok('Nr. 67: 31 diena, ziņojuma nav — nebloķē', pg_temp.rv(pg_temp.drv(), pg_temp.oid(4)) is null);

-- 5) > 30 dienas, ziņojums gaida → bloķē (līdz izskatīšanai)
select pg_temp.pcancel(5);
select pg_temp.report(pg_temp.pas(5), pg_temp.oid(5));
select pg_temp.age(pg_temp.oid(5), interval '40 days');
select pg_temp.ok('Nr. 67: 40 dienas, ziņojums gaida — bloķē', pg_temp.rv(pg_temp.drv(), pg_temp.oid(5)) is not null);
-- šofera paša ziņojums par pasažieri neskaitās
update user_reports set status = 'reviewed', reviewed_at = now() where offer_id = pg_temp.oid(5);
select pg_temp.ok('Nr. 67: šoferis ziņo par šo braucienu', pg_temp.report(pg_temp.drv(), pg_temp.oid(5)) is null);
select pg_temp.ok('Nr. 67: šofera paša ziņojums nebloķē (tikai pasažiera)', pg_temp.rv(pg_temp.drv(), pg_temp.oid(5)) is null);

-- 6) Šoferis atceļ pirms izbraukšanas → automātiska atmaksa: refund_due (Nr. 65), nevis refund_review
select pg_temp.as_user(pg_temp.drv(), format($q$update ride_offers set status = 'cancelled' where id = %L$q$, pg_temp.oid(6)));
select pg_temp.ok('Nr. 67: automātiskā atmaksa — tikai refund_due (bez refund_review)', pg_temp.kinds(pg_temp.drv(), pg_temp.oid(6)) = 'refund_due');

-- 7) Skaidrā naudā → nebloķē
select pg_temp.pcancel(7);
select pg_temp.ok('Nr. 67: skaidrā naudā (bez kartes maksājuma) — nebloķē', pg_temp.kinds(pg_temp.drv(), pg_temp.oid(7)) = '');

-- 8) Termiņš (šoferis neapstiprināja iekāpšanu) → bloķē
select ride_expire();
select pg_temp.ok('Nr. 67: termiņa atcelšana (neapstiprināta iekāpšana) — bloķē', pg_temp.rv(pg_temp.drv(), pg_temp.oid(8)) is not null);

-- 10) Pasažieris dzēš kontu (arī savus ziņojumus) → vairs nebloķē (agrāk izskatīts ziņojums neatbloķētu atpakaļ)
select pg_temp.pcancel(9);
select pg_temp.ok('Nr. 67: pirms pasažiera konta dzēšanas — bloķē', pg_temp.rv(pg_temp.drv(), pg_temp.oid(9)) is not null);
select pg_temp.ok('Nr. 67: pasažieris dzēš kontu', pg_temp.as_user(pg_temp.pas(9), 'select delete_my_account()') is null);
select pg_temp.ok('Nr. 67: pasažieris dzēsis kontu — nebloķē', pg_temp.rv(pg_temp.drv(), pg_temp.oid(9)) is null);

-- 11) Pasažieris bija iekāpis (atcelts tikai, ja sniedzējs dzēš kontu brauciena laikā) → nebloķē
set local session_replication_role = replica;
update ride_offers set onboard_at = now() - interval '20 minutes', trip = 'onboard' where id = pg_temp.oid(10);
update ride_requests set status = 'cancelled', cancelled_at = now(), cancelled_by = 'system' where id = (select request_id from ride_offers where id = pg_temp.oid(10));
set local session_replication_role = origin;
select pg_temp.ok('Nr. 67: iekāpis pasažieris — refund_review nav', pg_temp.rv(pg_temp.drv(), pg_temp.oid(10)) is null);

-- 9) Kad nekas vairs nebloķē, šoferis var dzēst kontu
select ride_payment_mark(pg_temp.drv(), id, 'refunded', 're_TESTN67refall' || n, 'driver_refund', 1000) from o where n in (8, 10);
update user_reports set status = 'reviewed', reviewed_at = now() where offer_id = pg_temp.oid(5) and status = 'new';
select ride_payment_mark(pg_temp.drv(), pg_temp.oid(6), 'refunded', 're_TESTN67refall6', 'cancelled_before_pickup', 1000);
select pg_temp.ok('Nr. 67: viss atmaksāts / izskatīts — šoferis var dzēst kontu', pg_temp.as_user(pg_temp.drv(), 'select delete_my_account()') is null);
select pg_temp.ok('Nr. 67: šoferis dzēsts', not exists (select 1 from auth.users where id = pg_temp.drv()));
rollback;
