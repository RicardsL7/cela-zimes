-- Ceļa Zīmes — monētu krāpšanas aizsardzība ziņojumu apstiprināšanā (audits A6; īpašnieka lēmumi 10.12.2026).
--
-- KĀ PALAIST: VISPIRMS rezerves kopija (supabase/MIGRATIONS.md). Supabase → SQL Editor → New query → ielīmē visu šo failu → Run.
-- Var palaist atkārtoti (kamēr nav jaunāku). Palaist PĒC reports-3-ask-after-drive.sql (secība — supabase/ORDER.txt, Nr. 51).
-- Atcelšana — supabase/rollback/reports-4-coin-guard-rollback.sql.
--
-- Problēma (A6): anonīms konts izveido 10 ziņojumus ik 333 m, otrs konts tos „apstiprina” ar viltotu GPS → 100 monētas dažās
-- sekundēs, un ziņojumi citiem izskatās apstiprināti.
-- Kas mainās:
--   • „Servera žetons” jautājumam — garāmbraukšanas atzīme report_pass (A4, Nr. 50): bez tās atbildi nepieņem. Tagad report_pass
--     atzīst par viltotu GPS arī īsus lēcienus: > 300 m ar neiespējamu ātrumu (> 250 km/h) kopš pēdējās vietas (agrāk tikai > 1 km).
--   • Monētas par atbildi un autora bonuss — tikai kontiem, kas izveidoti ≥ 7 dienas atpakaļ (anonīmiem arī, ja tie ir veci).
--   • Kontu pāris: viens konts monētas par TĀ PAŠA autora ziņojumiem saņem ≤ 3 reizes 7 dienās (arī autora bonuss — tikai tad).
--     report_coin_pairs glabā tikai: atbildētājs, autors, ziņojums, laiks — 7 dienas (nakts tīrīšana), konta dzēšanā — dzēš.
--   • Jauna konta (< 7 dienas) „JĀ” neskaitās apstiprinājumos (still_count, yes_w, uzticamība kartē) un ziņojumu nepagarina;
--     „NĒ” skaitās kā līdz šim. Balss tiek saglabāta (report_votes.counted = false) — kad konts kļūst vecs, jaunas balsis skaitās.
--   • Atbilde report_confirm saka, kāpēc monētu nav: no_coins = 'account_too_new' / 'pair_limit' (lietotnei).

do $$ begin
  if to_regprocedure('public.cz_migration_begin(integer, text)') is null
     or not exists (select 1 from public.cz_migrations where seq = 50) then
    raise exception 'Vispirms palaid visus iepriekšējos failus līdz reports-3-ask-after-drive.sql (secība — supabase/ORDER.txt, Nr. 50).';
  end if;
end $$;
select public.cz_migration_begin(51, 'reports-4-coin-guard.sql');

-- ---------- 1) Robežas (īpašnieka lēmumi 10.12.2026) ----------
create or replace function public.report_coin_min_account_days() returns int language sql immutable as $$ select 7 $$;
create or replace function public.report_pair_max() returns int language sql immutable as $$ select 3 $$;
create or replace function public.report_pair_days() returns int language sql immutable as $$ select 7 $$;
create or replace function public.report_jump_min_m() returns int language sql immutable as $$ select 300 $$;

-- Vai konts ir pietiekami vecs (monētām un „JĀ” skaitīšanai)
create or replace function public.report_account_old(u uuid) returns boolean
  language sql stable security definer set search_path = public as
$$ select coalesce((select created_at <= now() - make_interval(days => report_coin_min_account_days()) from auth.users where id = u), false) $$;

-- ---------- 2) Kontu pāri ----------
create table if not exists public.report_coin_pairs (
  voter_id  uuid not null references auth.users(id) on delete cascade,
  author_id uuid not null references auth.users(id) on delete cascade,
  report_id uuid,
  at        timestamptz not null default now()
);
create index if not exists report_coin_pairs_pair on public.report_coin_pairs (voter_id, author_id, at);
create index if not exists report_coin_pairs_at on public.report_coin_pairs (at);
alter table public.report_coin_pairs enable row level security;
revoke all on public.report_coin_pairs from public, anon, authenticated;

create or replace function public.cz_report_pairs_cleanup() returns int
  language plpgsql security definer set search_path = public as
$$
declare n int;
begin
  delete from report_coin_pairs where at < now() - make_interval(days => report_pair_days());
  get diagnostics n = row_count;
  return n;
end
$$;
select cron.schedule('cz-report-pairs', '47 2 * * *', 'select public.cz_report_pairs_cleanup()');

-- ---------- 3) Balsis: jauna konta „JĀ” neskaitās ----------
alter table public.report_votes add column if not exists counted boolean not null default true;

create or replace function public.report_vote_apply(p_id uuid, p_user uuid, p_vote text) returns jsonb
  language plpgsql security definer set search_path = public as
$$
declare r reports; t report_types; ttl int; s int; g int; yw real; nw real; wt real; streak int; maxexp timestamptz; cnt boolean;
begin
  select * into r from reports where id = p_id for update;
  if not found or r.hidden or r.expires_at <= now() then raise exception 'not_found'; end if;
  select trust into wt from user_wallet where user_id = p_user;
  wt := coalesce(wt, 0.7);
  -- A6: jauna konta (< report_coin_min_account_days) „JĀ” neskaitās apstiprinājumos un ziņojumu nepagarina; „NĒ” — kā līdz šim
  cnt := p_vote <> 'still' or report_account_old(p_user);
  insert into report_votes (report_id, user_id, vote, weight, counted) values (p_id, p_user, p_vote, wt, cnt)
    on conflict (report_id, user_id) do update set vote = excluded.vote, weight = excluded.weight, counted = excluded.counted, created_at = now();
  select count(*) filter (where vote = 'still' and counted), count(*) filter (where vote = 'gone'),
         coalesce(sum(weight) filter (where vote = 'still' and counted), 0), coalesce(sum(weight) filter (where vote = 'gone'), 0)
    into s, g, yw, nw from report_votes where report_id = p_id;
  select * into t from report_types where id = r.type;
  ttl := report_type_ttl(r.type);
  maxexp := r.created_at + make_interval(mins => (ttl * coalesce(t.max_lifetime_factor, 2))::int);
  streak := case when p_vote = 'still' and cnt then 0 when p_vote = 'still' then r.no_streak else r.no_streak + 1 end;
  update reports set
      still_count = s, gone_count = g, yes_w = yw, no_w = nw,
      confidence  = round(((yw + 1) / (yw + nw + 2))::numeric, 3),
      no_streak   = streak,
      hidden      = hidden or streak >= 2,
      expires_at  = case when p_vote = 'still' and cnt
                         then greatest(expires_at, least(now() + make_interval(mins => ttl), maxexp))
                         else expires_at end
    where id = p_id
    returning * into r;
  return jsonb_build_object('id', r.id, 'still', s, 'gone', g, 'hidden', r.hidden, 'expires_at', r.expires_at,
                            'confidence', r.confidence);
end
$$;

-- ---------- 4) report_pass: arī īsi GPS lēcieni ----------
create or replace function public.report_pass(p_id uuid, p_lat float8, p_lng float8, p_heading int, p_speed_kmh float8,
    p_accuracy float8 default null, p_mock boolean default false) returns jsonb
  language plpgsql security definer set search_path = public as
$$
declare me uuid := auth.uid(); r reports; t report_types; w user_wallet; d float8; n int; dt float8; jump float8; h smallint;
begin
  if me is null then raise exception 'no_auth'; end if;
  delete from report_passes where passed_at < now() - interval '2 hours';   -- vecās atzīmes (jebkura lietotāja) — pirms pārbaudēm
  select * into r from reports where id = p_id;
  if not found or r.hidden or r.expires_at <= now() then raise exception 'not_found'; end if;
  select * into t from report_types where id = r.type;
  if not found or not t.ask_confirmation then raise exception 'not_askable'; end if;
  if r.user_id = me then raise exception 'own_report'; end if;
  if exists (select 1 from report_votes where report_id = p_id and user_id = me) then raise exception 'already_answered'; end if;
  select count(*) into n from report_passes where user_id = me and passed_at > now() - interval '1 hour';
  if n >= 120 then raise exception 'pass_limit'; end if;

  -- Fiziski brauc garām? (tās pašas pārbaudes, kas agrāk bija report_confirm)
  if p_lat is null or p_lng is null then raise exception 'not_nearby'; end if;
  d := report_dist_m(r.lat, r.lng, p_lat, p_lng);
  if d > t.ask_distance_m + 250 then raise exception 'not_nearby'; end if;
  if p_speed_kmh is null or p_speed_kmh < 5 or p_speed_kmh > 220 then raise exception 'not_driving'; end if;
  if p_accuracy is not null and p_accuracy > 80 then raise exception 'poor_gps'; end if;
  h := case when p_heading is null then null else ((p_heading % 360) + 360) % 360 end;
  if h is null then raise exception 'wrong_direction'; end if;
  if r.heading is not null and least(abs(r.heading - h), 360 - abs(r.heading - h)) > 60 then raise exception 'wrong_direction'; end if;

  -- GPS lēciens pret pēdējo pieņemto vietu (neiespējams ātrums ⇒ viltots GPS) — kā report_confirm līdz šim
  w := wallet_lock(me);
  if w.last_fix_at is not null and now() - w.last_fix_at < interval '15 minutes' then
    dt := greatest(extract(epoch from now() - w.last_fix_at), 1);
    jump := report_dist_m(w.last_lat, w.last_lng, p_lat, p_lng);
    if jump > report_jump_min_m() and jump / dt * 3.6 > 250 then   -- A6: arī īsi lēcieni (agrāk tikai > 1 km)
      update user_wallet set gps_flags = gps_flags + 1 where user_id = me;
      return jsonb_build_object('error', 'gps_suspect');
    end if;
  end if;
  update user_wallet set last_lat = p_lat, last_lng = p_lng, last_fix_at = now(),
    gps_flags = gps_flags + case when p_mock then 1 else 0 end where user_id = me;

  insert into report_passes (report_id, user_id, passed_at, speed_kmh, heading) values (p_id, me, now(), p_speed_kmh, h)
    on conflict (report_id, user_id) do update set passed_at = excluded.passed_at, speed_kmh = excluded.speed_kmh, heading = excluded.heading;
  return jsonb_build_object('ok', true, 'answer_until', now() + make_interval(mins => report_ask_window_min()));
end
$$;

-- ---------- 5) report_confirm: monētas tikai veciem kontiem, kontu pāru limits ----------
create or replace function public.report_confirm(p_id uuid, p_answer text, p_lat float8, p_lng float8,
    p_heading int, p_speed_kmh float8, p_accuracy float8 default null, p_mock boolean default false) returns jsonb
  language plpgsql security definer set search_path = public as
$$
declare me uuid := auth.uid(); r reports; t report_types; w user_wallet; v text; n int; ps report_passes; pay boolean; why text := null;
        prev_yes real; prev_no real; v_agreed boolean := null; res jsonb; paid int := 0; bonus int := 0; old_exp timestamptz;
begin
  if me is null then raise exception 'no_auth'; end if;
  if p_answer not in ('yes', 'no') then raise exception 'bad_answer'; end if;
  v := case when p_answer = 'yes' then 'still' else 'gone' end;
  select * into r from reports where id = p_id;
  if not found or r.hidden or r.expires_at <= now() then raise exception 'not_found'; end if;
  select * into t from report_types where id = r.type;
  if not found or not t.ask_confirmation then raise exception 'not_askable'; end if;
  if r.user_id = me then raise exception 'own_report'; end if;
  if exists (select 1 from report_votes where report_id = p_id and user_id = me) then raise exception 'already_answered'; end if;
  select count(*) into n from report_votes where user_id = me and created_at > now() - interval '1 hour';
  if n >= 60 then raise exception 'vote_limit'; end if;

  -- A4: atbild tikai stāvot (pēc brauciena) un tikai par ziņojumu, kuram tiešām pabrauca garām (report_pass)
  if p_speed_kmh is not null and p_speed_kmh > 3 then raise exception 'not_stopped'; end if;
  select * into ps from report_passes where report_id = p_id and user_id = me;
  if not found then raise exception 'not_passed'; end if;
  if ps.passed_at < now() - make_interval(mins => report_ask_window_min()) then raise exception 'too_late'; end if;

  -- Piekrīt līdzšinējam vairākumam (vajag ≥ ~2 agrākas atbildes) → uzticamība
  prev_yes := r.yes_w; prev_no := r.no_w;
  if prev_yes + prev_no >= 1.2 then
    v_agreed := (v = 'still') = (prev_yes >= prev_no);
    perform wallet_trust_adjust(me, case when v_agreed then 0.03 else -0.08 end);
  end if;

  old_exp := r.expires_at;
  res := report_vote_apply(p_id, me, v);
  -- „JĀ” attiecas uz garāmbraukšanas brīdi: pagarina no tā, nevis no atbildes brīža (A6: tikai, ja balss skaitās)
  if v = 'still' and report_account_old(me) then
    update reports set expires_at = greatest(old_exp, least(expires_at, ps.passed_at + make_interval(mins => report_type_ttl(r.type))))
      where id = p_id returning expires_at into r.expires_at;
    res := res || jsonb_build_object('expires_at', r.expires_at);
  end if;
  update report_votes set speed_kmh = ps.speed_kmh, heading = ps.heading, agreed = v_agreed
    where report_id = p_id and user_id = me;
  delete from report_passes where report_id = p_id and user_id = me;

  -- A6: monētas tikai kontam, kas vecāks par report_coin_min_account_days, un ne vairāk kā report_pair_max() reizes
  -- report_pair_days() dienās par TĀ PAŠA autora ziņojumiem (kontu pāris: atbildētājs → autors)
  pay := not coalesce(p_mock, false);
  if pay and not report_account_old(me) then pay := false; why := 'account_too_new'; end if;
  if pay and r.user_id is not null and (select count(*) from report_coin_pairs
       where voter_id = me and author_id = r.user_id and at > now() - make_interval(days => report_pair_days())) >= report_pair_max() then
    pay := false; why := 'pair_limit';
  end if;
  -- Monētas: atbildētājam (vienreiz par ziņojumu — to garantē balsojuma primārā atslēga) …
  if pay then
    paid := wallet_award(me, t.coin_reward, 'answer', p_id);
    if r.user_id is not null then insert into report_coin_pairs (voter_id, author_id, report_id) values (me, r.user_id, p_id); end if;
  end if;
  update report_votes set coins = paid where report_id = p_id and user_id = me;
  -- … un autoram bonuss par katru cita JĀ (A6: arī autoram jābūt vecākam kontam)
  if v = 'still' and r.user_id is not null and pay and report_account_old(r.user_id) then
    bonus := wallet_award(r.user_id, t.author_bonus, 'author_bonus', p_id);
    perform wallet_trust_adjust(r.user_id, 0.01);
  end if;
  -- Ziņojums paslēpts ar NĒ atbildēm, pirms kāds teica JĀ — izskatās viltots → autora uzticamība krītas
  if (res->>'hidden')::boolean and r.still_count = 0 and r.user_id is not null then
    perform wallet_trust_adjust(r.user_id, -0.1);
  end if;

  perform stat_bump('report_confirm');
  perform stat_user_bump(me, 'confirms');
  if v = 'still' then perform stat_user_bump(r.user_id, 'confirmed'); end if;

  select * into w from user_wallet where user_id = me;
  return res || jsonb_build_object('coins', paid, 'balance', w.balance,
    'daily_left', greatest(0, coin_daily_cap() - w.earned_today), 'author_bonus', bonus, 'no_coins', why);
end
$$;

-- ---------- 6) Tiesības ----------
revoke all on function public.report_coin_min_account_days() from public, anon, authenticated;
revoke all on function public.report_pair_max() from public, anon, authenticated;
revoke all on function public.report_pair_days() from public, anon, authenticated;
revoke all on function public.report_jump_min_m() from public, anon, authenticated;
revoke all on function public.report_account_old(uuid) from public, anon, authenticated;
revoke all on function public.cz_report_pairs_cleanup() from public, anon, authenticated;
revoke all on function public.report_vote_apply(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.report_pass(uuid, float8, float8, int, float8, float8, boolean) from public, anon;
revoke all on function public.report_confirm(uuid, text, float8, float8, int, float8, float8, boolean) from public, anon;
grant execute on function public.report_pass(uuid, float8, float8, int, float8, float8, boolean) to authenticated;
grant execute on function public.report_confirm(uuid, text, float8, float8, int, float8, float8, boolean) to authenticated;

select public.cz_migration_done(51, 'reports-4-coin-guard.sql');

-- PĀRBAUDE PĒC PALAIŠANAS:
--   supabase/status.sql → „VISS KĀRTĪBĀ”
--   select public.report_account_old(auth.uid());   -- SQL Editor: null/false (nav lietotāja)
-- ATCELŠANA: supabase/rollback/reports-4-coin-guard-rollback.sql.
