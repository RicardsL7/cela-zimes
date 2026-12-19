-- Ceļa Zīmes — jautājums par ziņojumu tikai PĒC brauciena (audits A4; īpašnieka lēmumi 10.12.2026).
--
-- KĀ PALAIST: VISPIRMS rezerves kopija (supabase/MIGRATIONS.md). Supabase → SQL Editor → New query → ielīmē visu šo failu → Run.
-- Var palaist atkārtoti (kamēr nav jaunāku). Palaist PĒC shop-1-daily.sql (secība — supabase/ORDER.txt, Nr. 50).
-- Atcelšana — supabase/rollback/reports-3-ask-after-drive-rollback.sql.
--
-- Kas mainās:
--   • Braucot lietotne NEKO nejautā. Kad braucējs pabrauc garām cita ziņojumam (policija, radars, sastrēgums, avārija,
--     šķērslis), lietotne fonā izsauc report_pass(...). Serveris pārbauda to pašu, ko agrāk pārbaudīja atbildot: tuvumā
--     (≤ ask_distance_m + 250 m), brauc (5–220 km/h), pareizā virzienā (±60°), GPS precizitāte, GPS lēcieni, limiti — un
--     saglabā GARĀMBRAUKŠANAS ATZĪMI report_passes: tikai ziņojums, lietotājs, laiks, ātrums un virziens (bez koordinātām).
--   • report_confirm (tas pats paraksts) atbildi pieņem TIKAI stāvot (ātrums ≤ 3 km/h vai nav zināms) un tikai, ja ir
--     garāmbraukšanas atzīme, ne vecāka par 60 min. Atbildi braucot (vecās lietotnes versijas) — kļūda 'not_stopped'.
--     Monētas — kā līdz šim (+coin_reward atbildētājam, author_bonus autoram par JĀ, dienas limits).
--   • „JĀ” pagarina ziņojumu no garāmbraukšanas brīža (nevis no atbildes brīža — atbilde var būt līdz 60 min vēlāk).
--   • Atzīmes dzēš: atbildot, kopā ar ziņojumu (cascade), kontu dzēšot (cascade) un visas, kas vecākas par 2 h.

do $$ begin
  if to_regprocedure('public.cz_migration_begin(integer, text)') is null
     or not exists (select 1 from public.cz_migrations where seq = 49) then
    raise exception 'Vispirms palaid visus iepriekšējos failus līdz shop-1-daily.sql (secība — supabase/ORDER.txt).';
  end if;
end $$;
select public.cz_migration_begin(50, 'reports-3-ask-after-drive.sql');

-- ---------- 1) Garāmbraukšanas atzīmes ----------
create table if not exists public.report_passes (
  report_id uuid not null references public.reports(id) on delete cascade,
  user_id   uuid not null references auth.users(id) on delete cascade,
  passed_at timestamptz not null default now(),
  speed_kmh real,
  heading   smallint,
  primary key (report_id, user_id)
);
create index if not exists report_passes_user_time on public.report_passes (user_id, passed_at);
create index if not exists report_passes_time on public.report_passes (passed_at);
alter table public.report_passes enable row level security;
-- Politiku nav: tieši lasīt / rakstīt nevar neviens (arī anon / authenticated), tikai caur funkcijām.

-- Cik ilgi pēc garāmbraukšanas drīkst atbildēt (minūtes). Lietotne pēc valsts var jautāt arī īsāk (data/countries.js).
create or replace function public.report_ask_window_min() returns int language sql immutable as $$ select 60 $$;

-- ---------- 2) report_pass: braucot, bez lietotāja darbības ----------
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

-- ---------- 3) report_confirm: tikai stāvot, pēc garāmbraukšanas ----------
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

-- ---------- 4) Tiesības ----------
revoke all on table public.report_passes from anon, authenticated;
revoke all on function public.report_ask_window_min() from public, anon, authenticated;
revoke all on function public.report_pass(uuid, float8, float8, int, float8, float8, boolean) from public, anon;
revoke all on function public.report_confirm(uuid, text, float8, float8, int, float8, float8, boolean) from public, anon;
grant execute on function public.report_pass(uuid, float8, float8, int, float8, float8, boolean) to authenticated;
grant execute on function public.report_confirm(uuid, text, float8, float8, int, float8, float8, boolean) to authenticated;

select public.cz_migration_done(50, 'reports-3-ask-after-drive.sql');
