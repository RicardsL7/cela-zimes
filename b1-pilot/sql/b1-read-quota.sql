-- B1 (01.12.2026, A7 — 10.12.2026): b1-read piekrišana un dienas kvotas. TIKAI TESTA PROJEKTĀ (cela-zimes-test) — nav
-- supabase/ORDER.txt, produkcijā nepalaiž (produkcijai — atsevišķa numurēta migrācija, kad B1 aktivizēs).
-- A7 (audits 09.12): kvota pie KONTA (nevis IP): glabā tikai HMAC-SHA256(slepena sāls, datums + konta id) pirmos 16 baitus un
-- skaitu — bez sāls nav atgūstams, kuram kontam ieraksts pieder; glabā TIKAI šodienu (Rīgas laiks) — vakardienas rindas
-- dzēš katrā izsaukumā (privātuma politika: „pie konta 1 dienu glabājas, cik foto šodien nosūtīts”).
-- Piekrišana pārbaudīta serverī: pēdējais user_consents ieraksts kind = 'parking_photo' ar accepted = true.
-- Palaižama atkārtoti.

-- Piekrišanas veids B1 funkcijai (consents.js, PR #7: funkcijas id 'parking_photo')
alter table public.user_consents drop constraint if exists user_consents_kind_check;
alter table public.user_consents add constraint user_consents_kind_check
  check (kind in ('terms', 'privacy', 'speed_share', 'show_on_map', 'parking_photo'));

create table if not exists public.b1_read_quota (
  day date not null,
  key text not null check (key ~ '^[0-9a-f]{32}$|^\*$|^new$'),
  n integer not null default 0,
  primary key (day, key)
);
-- Audits 21.12 Nr. 11: rinda 'new' — jauno anonīmo kontu kopīgais skaits (tabula var jau būt ar veco pārbaudi)
alter table public.b1_read_quota drop constraint if exists b1_read_quota_key_check;
alter table public.b1_read_quota add constraint b1_read_quota_key_check check (key ~ '^[0-9a-f]{32}$|^\*$|^new$');
alter table public.b1_read_quota enable row level security;
revoke all on public.b1_read_quota from anon, authenticated;

-- Vai konts piekritis foto nolasīšanai (pēdējā izvēle; atsaukums — accepted = false). Audits 21.12 Nr. 4: arī teksta versija ≥
-- b1_consent_min() (skaitliski) — mainot piekrišanas tekstu, paaugstina abus (te un sign-read.js B1_CONSENT_VERSION).
create or replace function public.b1_consent_min() returns int language sql immutable as $$ select 1 $$;
create or replace function public.b1_consent_ok(u uuid) returns boolean
  language sql stable security definer set search_path = public as
$$ select coalesce((select accepted and coalesce(nullif(regexp_replace(coalesce(version, ''), '\D', '', 'g'), '')::int, 0) >= b1_consent_min()
                    from user_consents where user_id = u and kind = 'parking_photo'
                    order by created_at desc, id desc limit 1), false) $$;
revoke all on function public.b1_consent_min() from public, anon, authenticated;
revoke all on function public.b1_consent_ok(uuid) from public, anon, authenticated;

-- Vecā (IP) versija prom
drop function if exists public.b1_take(text, int, int);

-- 'ok' — drīkst nolasīt (skaitītājs palielināts); 'no_consent' — nav piekrišanas; 'daily_limit' — limits (kontam vai kopā);
-- 'new_limit' — audits 21.12 Nr. 11 (lēmums A, 22.12.2026): jauniem anonīmiem kontiem (bez e-pasta / Google, jaunāki par 7 dienām)
-- kopīgs apakšlimits — trešdaļa no kopējā (300 → 100). Tā daudzi tikko izveidoti anonīmi konti (katrs ≤ kontam atļauto) nevar
-- iztērēt visu dienas kopējo kvotu; konti ar e-pastu / Google vai vecāki par 7 dienām apakšlimitā neskaitās.
create or replace function public.b1_take(p_user uuid, p_key text, p_user_max int, p_total_max int) returns text
language plpgsql security definer set search_path = public as $$
declare v_user int; v_total int; v_new int; v_day date := (now() at time zone 'Europe/Riga')::date;
        v_is_new boolean; v_new_max int := greatest(1, p_total_max / 3);
begin
  if p_user is null or p_key is null or p_key !~ '^[0-9a-f]{32}$' then raise exception 'bad_key'; end if;
  if not b1_consent_ok(p_user) then return 'no_consent'; end if;
  delete from b1_read_quota where day < v_day;                          -- tikai šodiena (1 diena)
  insert into b1_read_quota (day, key, n) values (v_day, '*', 0) on conflict do nothing;
  select n into v_total from b1_read_quota where day = v_day and key = '*' for update;
  select n into v_user from b1_read_quota where day = v_day and key = p_key for update;
  if v_total >= p_total_max or coalesce(v_user, 0) >= p_user_max then return 'daily_limit'; end if;
  -- Nr. 11: jauns anonīms konts — kopīgais apakšlimits (rinda 'new', bez konta id)
  select coalesce(u.is_anonymous, false) and u.created_at > now() - interval '7 days' into v_is_new from auth.users u where u.id = p_user;
  if coalesce(v_is_new, false) then
    insert into b1_read_quota (day, key, n) values (v_day, 'new', 0) on conflict do nothing;
    select n into v_new from b1_read_quota where day = v_day and key = 'new' for update;
    if v_new >= v_new_max then return 'new_limit'; end if;
    update b1_read_quota set n = n + 1 where day = v_day and key = 'new';
  end if;
  insert into b1_read_quota (day, key, n) values (v_day, p_key, 1) on conflict (day, key) do update set n = b1_read_quota.n + 1;
  update b1_read_quota set n = n + 1 where day = v_day and key = '*';
  return 'ok';
end $$;
revoke all on function public.b1_take(uuid, text, int, int) from public, anon, authenticated;
grant execute on function public.b1_take(uuid, text, int, int) to service_role;
