-- Ceļa Zīmes — ATCELŠANA: reports-3-ask-after-drive.sql (Nr. 50, jautājums pēc brauciena). Palaid TIKAI, ja pēc Nr. 50 kaut kas nestrādā.
--
-- KĀ PALAIST: Supabase → SQL Editor → New query → ielīmē visu šo failu → Run. Otrreiz palaists — atsakās (nav ko atcelt).
-- Ko dara: atjauno report_confirm no coins-1.sql (Nr. 19) vārdu pa vārdam (atbilde braucot, ~300 m pirms ziņojuma), izdzēš
-- report_pass, report_ask_window_min un garāmbraukšanas atzīmes (report_passes — tikai īslaicīgi dati, ≤ 2 h).
-- Lietotnes jaunā versija pēc atcelšanas atbildes nevarēs nosūtīt (serveris prasīs braukt) — vajag arī lietotnes atcelšanu.
-- Pēc tam: supabase/status.sql no commit pirms Nr. 50 → „VISS KĀRTĪBĀ”.

do $$ begin
  if not exists (select 1 from public.cz_migrations where seq = 50) then
    raise exception 'Nr. 50 (reports-3-ask-after-drive.sql) nav palaists — nav ko atcelt.';
  end if;
  if exists (select 1 from public.cz_migrations where seq >= 51) then
    raise exception 'Pēc Nr. 50 palaisti jaunāki faili — vispirms atcel tos (sk. MIGRATIONS.md).';
  end if;
end $$;

-- ---------- coins-1.sql (Nr. 19): report_confirm ----------
create or replace function public.report_confirm(p_id uuid, p_answer text, p_lat float8, p_lng float8,
    p_heading int, p_speed_kmh float8, p_accuracy float8 default null, p_mock boolean default false) returns jsonb
  language plpgsql security definer set search_path = public as
$$
declare me uuid := auth.uid(); r reports; t report_types; w user_wallet; v text; d float8; n int;
        prev_yes real; prev_no real; v_agreed boolean := null; res jsonb; paid int := 0; bonus int := 0;
        dt float8; jump float8; h smallint;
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

  -- Physically driving past?
  if p_lat is null or p_lng is null then raise exception 'not_nearby'; end if;
  d := report_dist_m(r.lat, r.lng, p_lat, p_lng);
  if d > t.ask_distance_m + 250 then raise exception 'not_nearby'; end if;                  -- prompt at ~300 m, answered within ~7 s
  if p_speed_kmh is null or p_speed_kmh < 5 or p_speed_kmh > 220 then raise exception 'not_driving'; end if;
  if p_accuracy is not null and p_accuracy > 80 then raise exception 'poor_gps'; end if;
  h := case when p_heading is null then null else ((p_heading % 360) + 360) % 360 end;
  if h is null then raise exception 'wrong_direction'; end if;
  if r.heading is not null and least(abs(r.heading - h), 360 - abs(r.heading - h)) > 60 then raise exception 'wrong_direction'; end if;

  -- GPS jump check against the last accepted position (impossible speed ⇒ spoofed / teleported GPS)
  w := wallet_lock(me);
  if w.last_fix_at is not null and now() - w.last_fix_at < interval '15 minutes' then
    dt := greatest(extract(epoch from now() - w.last_fix_at), 1);
    jump := report_dist_m(w.last_lat, w.last_lng, p_lat, p_lng);
    if jump > 1000 and jump / dt * 3.6 > 250 then
      -- Returned (not raised) so the flag is stored; the client treats "error" like a raised code.
      update user_wallet set gps_flags = gps_flags + 1 where user_id = me;
      return jsonb_build_object('error', 'gps_suspect');
    end if;
  end if;
  update user_wallet set last_lat = p_lat, last_lng = p_lng, last_fix_at = now(),
    gps_flags = gps_flags + case when p_mock then 1 else 0 end where user_id = me;

  -- Agreement with the majority so far (needs at least ~2 earlier answers) → trust
  prev_yes := r.yes_w; prev_no := r.no_w;
  if prev_yes + prev_no >= 1.2 then
    v_agreed := (v = 'still') = (prev_yes >= prev_no);
    perform wallet_trust_adjust(me, case when v_agreed then 0.03 else -0.08 end);
  end if;

  res := report_vote_apply(p_id, me, v);
  update report_votes set lat = p_lat, lng = p_lng, speed_kmh = p_speed_kmh, heading = h, agreed = v_agreed
    where report_id = p_id and user_id = me;

  -- Coins: the answerer (once per report — guaranteed by the vote primary key) …
  if not p_mock then paid := wallet_award(me, t.coin_reward, 'answer', p_id); end if;
  update report_votes set coins = paid where report_id = p_id and user_id = me;
  -- … and the author gets a bonus for every YES from someone else
  if v = 'still' and r.user_id is not null and not p_mock then
    bonus := wallet_award(r.user_id, t.author_bonus, 'author_bonus', p_id);
    perform wallet_trust_adjust(r.user_id, 0.01);
  end if;
  -- A report hidden by NO answers before anyone said YES looks fake → the author's trust drops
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

drop function if exists public.report_pass(uuid, float8, float8, int, float8, float8, boolean);
drop function if exists public.report_ask_window_min();
drop table if exists public.report_passes;
revoke all on function public.report_confirm(uuid, text, float8, float8, int, float8, float8, boolean) from public, anon;
grant execute on function public.report_confirm(uuid, text, float8, float8, int, float8, float8, boolean) to authenticated;

delete from public.cz_migrations where seq = 50;

-- PĀRBAUDE PĒC PALAIŠANAS:
--   select max(seq) from public.cz_migrations;     -- 49
--   select to_regprocedure('public.report_pass(uuid, float8, float8, int, float8, float8, boolean)');     -- null
