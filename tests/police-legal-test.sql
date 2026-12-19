-- Scenāriji supabase/reports-5-police-legal.sql (Nr. 54, audits V3): ziņojumi par policiju tikai valstīs, kur tie atļauti.
-- Tikai lokālai datubāzei, NE produkcijai.
\set ON_ERROR_STOP 0
\set QUIET 1
reset role;
insert into auth.users (id, is_anonymous, created_at) values ('b3540000-0000-0000-0000-00000000000a', true, now() - interval '30 days')
on conflict do nothing;
delete from reports where user_id = 'b3540000-0000-0000-0000-00000000000a';
create or replace function pg_temp.ok(n text, c boolean) returns void language plpgsql as $$ begin raise notice '%: %', case when c then 'PASS' else 'FAIL' end, n; end $$;
create temp table v3 (k text primary key, j jsonb, err text);
grant all on v3 to authenticated;
create or replace function pg_temp.try_(k text, t text, lat float8, lng float8) returns void language plpgsql as $$
begin
  begin
    insert into v3 values (k, report_create(t, lat, lng, 90), null);
  exception when others then
    insert into v3 values (k, null, sqlerrm);
  end;
end $$;

-- 1) cz_police_ok: atļautās valstis, aizliegtās, nepārbaudītās, jūra, teritorijas, antimeridiāns
select pg_temp.ok('V3: Rīga — atļauts', cz_police_ok(56.9496, 24.1052));
select pg_temp.ok('V3: Viļņa, Stokholma, Amsterdama, Luksemburga, Prāga', cz_police_ok(54.687, 25.279) and cz_police_ok(59.329, 18.069)
  and cz_police_ok(52.370, 4.895) and cz_police_ok(49.611, 6.130) and cz_police_ok(50.075, 14.437));
select pg_temp.ok('V3: Madride, Tenerife (IC), Londona, Ņujorka, Toronto', cz_police_ok(40.417, -3.704) and cz_police_ok(28.29, -16.63)
  and cz_police_ok(51.507, -0.128) and cz_police_ok(40.713, -74.006) and cz_police_ok(43.65, -79.38));
select pg_temp.ok('V3: Aļaska (rietumu Aleutu salas pāri 180°) — ASV', cz_police_ok(64.84, -147.72));
select pg_temp.ok('V3: Berlīne, Parīze, Cīrihe, Vaduca — nē', not cz_police_ok(52.52, 13.405) and not cz_police_ok(48.857, 2.352)
  and not cz_police_ok(47.377, 8.542) and not cz_police_ok(47.14, 9.52));
select pg_temp.ok('V3: Oslo, Brisele, Varšava, Lisabona, Dublina, Nikosija — nē (neskaidrs)', not cz_police_ok(59.91, 10.75)
  and not cz_police_ok(50.85, 4.35) and not cz_police_ok(52.23, 21.01) and not cz_police_ok(38.72, -9.14)
  and not cz_police_ok(53.35, -6.26) and not cz_police_ok(35.17, 33.36));
select pg_temp.ok('V3: Tallina, Kopenhāgena, Vīne, Tokija, Sidneja — nē (nav pārbaudīts)', not cz_police_ok(59.437, 24.754)
  and not cz_police_ok(55.676, 12.568) and not cz_police_ok(48.208, 16.373) and not cz_police_ok(35.68, 139.65)
  and not cz_police_ok(-33.87, 151.21));
select pg_temp.ok('V3: Gibraltārs, Puertoriko — nē (teritorijas nav pārbaudītas)', not cz_police_ok(36.14, -5.35) and not cz_police_ok(18.4, -66.1));
select pg_temp.ok('V3: jūra, null — nē', not cz_police_ok(40, -40) and not cz_police_ok(null, 24.1));
select pg_temp.ok('V3: garums ārpus ±180 normalizēts (Rīga + 360°)', cz_police_ok(56.9496, 24.1052 + 360));

-- 2) report_create
set role authenticated; select set_config('request.jwt.claim.sub', 'b3540000-0000-0000-0000-00000000000a', false);
select pg_temp.try_('riga', 'police', 56.9496, 24.1052);
select pg_temp.try_('riga-hidden', 'police-hidden', 56.9396, 24.1252);
select pg_temp.try_('berlin', 'police', 52.52, 13.405);
select pg_temp.try_('berlin-hidden', 'police-hidden', 52.52, 13.405);
select pg_temp.try_('tokyo', 'police', 35.68, 139.65);
select pg_temp.try_('berlin-jam', 'jam', 52.52, 13.405);
select pg_temp.try_('tokyo-cam', 'camera-mobile', 35.68, 139.65);
reset role;
select pg_temp.ok('V3: Rīgā policija pieņemta', (select j ? 'id' from v3 where k = 'riga'));
select pg_temp.ok('V3: Rīgā slēptā policija pieņemta', (select j ? 'id' from v3 where k = 'riga-hidden'));
select pg_temp.ok('V3: Berlīnē — police_not_allowed', (select err from v3 where k = 'berlin') = 'police_not_allowed'
  and (select err from v3 where k = 'berlin-hidden') = 'police_not_allowed');
select pg_temp.ok('V3: Tokijā — police_not_allowed', (select err from v3 where k = 'tokyo') = 'police_not_allowed');
select pg_temp.ok('V3: citi tipi kā līdz šim (sastrēgums Berlīnē, mobilais radars Tokijā)',
  (select j ? 'id' from v3 where k = 'berlin-jam') and (select j ? 'id' from v3 where k = 'tokyo-cam'));
select pg_temp.ok('V3: noraidītie netika saglabāti', (select count(*) from reports where user_id = 'b3540000-0000-0000-0000-00000000000a'
  and type like 'police%') = 2);

-- 3) Tiesības: tabula un funkcija lietotnei nav pieejamas
select pg_temp.ok('V3: cz_police_rings — anon / authenticated nevar lasīt', not has_table_privilege('anon', 'public.cz_police_rings', 'select')
  and not has_table_privilege('authenticated', 'public.cz_police_rings', 'select'));
select pg_temp.ok('V3: cz_police_ok — lietotne nevar izsaukt', not has_function_privilege('anon', 'public.cz_police_ok(float8, float8)', 'execute')
  and not has_function_privilege('authenticated', 'public.cz_police_ok(float8, float8)', 'execute'));
select pg_temp.ok('V3: report_create — authenticated var', has_function_privilege('authenticated',
  'public.report_create(text, float8, float8, int, int)', 'execute'));
delete from reports where user_id = 'b3540000-0000-0000-0000-00000000000a';
