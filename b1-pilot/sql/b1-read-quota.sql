-- B1 (01.12.2026): b1-read dienas kvotas. TIKAI TESTA PROJEKTĀ (cela-zimes-test) — nav supabase/ORDER.txt, produkcijā nepalaiž.
-- Glabā tikai SHA-256(IP + datums) pirmos 16 baitus un skaitu; dati vecāki par 2 dienām tiek dzēsti katrā izsaukumā.
-- Palaižama atkārtoti.
create table if not exists public.b1_read_quota (
  day date not null,
  key text not null check (key ~ '^[0-9a-f]{32}$|^\*$'),
  n integer not null default 0,
  primary key (day, key)
);
alter table public.b1_read_quota enable row level security;
revoke all on public.b1_read_quota from anon, authenticated;

-- true — drīkst nolasīt (un skaitītājs palielināts); false — dienas limits (lietotājam vai kopā)
create or replace function public.b1_take(p_key text, p_user_max int, p_total_max int) returns boolean
language plpgsql security definer set search_path = public as $$
declare v_user int; v_total int; v_day date := (now() at time zone 'Europe/Riga')::date;
begin
  if p_key !~ '^[0-9a-f]{32}$' then raise exception 'bad_key'; end if;
  delete from b1_read_quota where day < v_day - 1;
  insert into b1_read_quota (day, key, n) values (v_day, '*', 0) on conflict do nothing;
  select n into v_total from b1_read_quota where day = v_day and key = '*' for update;
  select n into v_user from b1_read_quota where day = v_day and key = p_key for update;
  if v_total >= p_total_max or coalesce(v_user, 0) >= p_user_max then return false; end if;
  insert into b1_read_quota (day, key, n) values (v_day, p_key, 1) on conflict (day, key) do update set n = b1_read_quota.n + 1;
  update b1_read_quota set n = n + 1 where day = v_day and key = '*';
  return true;
end $$;
revoke all on function public.b1_take(text, int, int) from public, anon, authenticated;
grant execute on function public.b1_take(text, int, int) to service_role;
