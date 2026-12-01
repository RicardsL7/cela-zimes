-- B1: b1_take kvotas (b1-pilot/sql/b1-read-quota.sql — tikai testa projektam). Viena transakcija, rollback.
\set QUIET 1
reset role;
begin;
\ir ../b1-pilot/sql/b1-read-quota.sql
create or replace function pg_temp.ok(n text, c boolean) returns void language plpgsql as $$ begin raise notice '%: %', case when c then 'PASS' else 'FAIL' end, n; end $$;
select pg_temp.ok('B1 kvota: anon un authenticated nevar izsaukt',
  not has_function_privilege('anon', 'public.b1_take(text, int, int)', 'execute') and not has_function_privilege('authenticated', 'public.b1_take(text, int, int)', 'execute')
  and has_function_privilege('service_role', 'public.b1_take(text, int, int)', 'execute') and not has_table_privilege('anon', 'public.b1_read_quota', 'select'));
select pg_temp.ok('B1 kvota: 3 atļauti, 4. — nē (lietotājam)', b1_take(repeat('a', 32), 3, 100) and b1_take(repeat('a', 32), 3, 100) and b1_take(repeat('a', 32), 3, 100)
  and not b1_take(repeat('a', 32), 3, 100));
select pg_temp.ok('B1 kvota: cits lietotājs — drīkst; kopējais limits strādā', b1_take(repeat('b', 32), 3, 4) and b1_take(repeat('c', 32), 3, 4) is false);
select pg_temp.ok('B1 kvota: atslēga tikai heksadecimāla (IP netiek glabāta)', (select count(*) from b1_read_quota where key !~ '^[0-9a-f]{32}$' and key <> '*') = 0);
do $$ begin perform b1_take('1.2.3.4', 3, 5); raise notice 'FAIL: B1 kvota: nederīga atslēga'; exception when others then raise notice 'PASS: B1 kvota: nederīga atslēga (piem., IP) — kļūda'; end $$;
insert into b1_read_quota values (current_date - 5, repeat('d', 32), 9);
select b1_take(repeat('e', 32), 3, 100);
select pg_temp.ok('B1 kvota: vecas dienas dzēstas', not exists (select 1 from b1_read_quota where day < current_date - 1));
rollback;
