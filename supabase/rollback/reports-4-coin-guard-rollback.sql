-- Ceļa Zīmes — ATCELŠANA: reports-4-coin-guard.sql (Nr. 51, A6 monētu krāpšanas aizsardzība). Palaid TIKAI, ja pēc Nr. 51 kaut kas nestrādā.
--
-- KĀ PALAIST: Supabase → SQL Editor → New query → ielīmē visu šo failu → Run. Otrreiz palaists — atsakās (nav ko atcelt).
-- Ko dara: atjauno report_vote_apply (coins-1.sql, Nr. 19), report_pass un report_confirm (reports-3-ask-after-drive.sql, Nr. 50)
-- vārdu pa vārdam, izdzēš kontu pāru tabulu un tās tīrīšanu, robežu funkcijas. report_votes.counted paliek (netiek lietota).
-- Pēc tam: supabase/status.sql no commit pirms Nr. 51 → „VISS KĀRTĪBĀ”.

do $$ begin
  if not exists (select 1 from public.cz_migrations where seq = 51) then
    raise exception 'Nr. 51 (reports-4-coin-guard.sql) nav palaists — nav ko atcelt.';
  end if;
  if exists (select 1 from public.cz_migrations where seq >= 52) then
    raise exception 'Pēc Nr. 51 palaisti jaunāki faili — vispirms atcel tos (sk. MIGRATIONS.md).';
  end if;
end $$;

-- ---------- coins-1.sql (Nr. 19): report_vote_apply ----------
create or replace function public.report_vote_apply(p_id uuid, p_user uuid, p_vote text) returns jsonb
  language plpgsql security definer set search_path = public as
$$
declare r reports; t report_types; ttl int; s int; g int; yw real; nw real; wt real; streak int; maxexp timestamptz;
begin
  select * into r from reports where id = p_id for update;
  if not found or r.hidden or r.expires_at <= now() then raise exception 'not_found'; end if;
  select trust into wt from user_wallet where user_id = p_user;
  wt := coalesce(wt, 0.7);
  insert into report_votes (report_id, user_id, vote, weight) values (p_id, p_user, p_vote, wt)
    on conflict (report_id, user_id) do update set vote = excluded.vote, weight = excluded.weight, created_at = now();
  select count(*) filter (where vote = 'still'), count(*) filter (where vote = 'gone'),
         coalesce(sum(weight) filter (where vote = 'still'), 0), coalesce(sum(weight) filter (where vote = 'gone'), 0)
    into s, g, yw, nw from report_votes where report_id = p_id;
  select * into t from report_types where id = r.type;
  ttl := report_type_ttl(r.type);
  maxexp := r.created_at + make_interval(mins => (ttl * coalesce(t.max_lifetime_factor, 2))::int);
  streak := case when p_vote = 'still' then 0 else r.no_streak + 1 end;
  update reports set
      still_count = s, gone_count = g, yes_w = yw, no_w = nw,
      confidence  = round(((yw + 1) / (yw + nw + 2))::numeric, 3),
      no_streak   = streak,
      hidden      = hidden or streak >= 2,
      expires_at  = case when p_vote = 'still'
                         then greatest(expires_at, least(now() + make_interval(mins => ttl), maxexp))
                         else expires_at end
    where id = p_id
    returning * into r;
  return jsonb_build_object('id', r.id, 'still', s, 'gone', g, 'hidden', r.hidden, 'expires_at', r.expires_at,
                            'confidence', r.confidence);
end
$$;

-- ---------- reports-3-ask-after-drive.sql (Nr. 50): report_pass, report_confirm ----------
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
    if jump > 1000 and jump / dt * 3.6 > 250 then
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

create or replace function public.report_confirm(p_id uuid, p_answer text, p_lat float8, p_lng float8,
    p_heading int, p_speed_kmh float8, p_accuracy float8 default null, p_mock boolean default false) returns jsonb
  language plpgsql security definer set search_path = public as
$$
declare me uuid := auth.uid(); r reports; t report_types; w user_wallet; v text; n int; ps report_passes;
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
  -- „JĀ” attiecas uz garāmbraukšanas brīdi: pagarina no tā, nevis no atbildes brīža
  if v = 'still' then
    update reports set expires_at = greatest(old_exp, least(expires_at, ps.passed_at + make_interval(mins => report_type_ttl(r.type))))
      where id = p_id returning expires_at into r.expires_at;
    res := res || jsonb_build_object('expires_at', r.expires_at);
  end if;
  update report_votes set speed_kmh = ps.speed_kmh, heading = ps.heading, agreed = v_agreed
    where report_id = p_id and user_id = me;
  delete from report_passes where report_id = p_id and user_id = me;

  -- Monētas: atbildētājam (vienreiz par ziņojumu — to garantē balsojuma primārā atslēga) …
  if not p_mock then paid := wallet_award(me, t.coin_reward, 'answer', p_id); end if;
  update report_votes set coins = paid where report_id = p_id and user_id = me;
  -- … un autoram bonuss par katru cita JĀ
  if v = 'still' and r.user_id is not null and not p_mock then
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
    'daily_left', greatest(0, coin_daily_cap() - w.earned_today), 'author_bonus', bonus);
end
$$;

do $$ begin perform cron.unschedule('cz-report-pairs'); exception when others then null; end $$;
drop function if exists public.cz_report_pairs_cleanup();
drop table if exists public.report_coin_pairs;
drop function if exists public.report_account_old(uuid);
drop function if exists public.report_coin_min_account_days();
drop function if exists public.report_pair_max();
drop function if exists public.report_pair_days();
drop function if exists public.report_jump_min_m();
revoke all on function public.report_vote_apply(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.report_pass(uuid, float8, float8, int, float8, float8, boolean) from public, anon;
revoke all on function public.report_confirm(uuid, text, float8, float8, int, float8, float8, boolean) from public, anon;
grant execute on function public.report_pass(uuid, float8, float8, int, float8, float8, boolean) to authenticated;
grant execute on function public.report_confirm(uuid, text, float8, float8, int, float8, float8, boolean) to authenticated;
delete from public.cz_migrations where seq = 51;

-- PĀRBAUDE PĒC PALAIŠANAS:
--   select max(seq) from public.cz_migrations;     -- 50
--   select to_regclass('public.report_coin_pairs');  -- null
