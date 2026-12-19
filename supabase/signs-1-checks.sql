-- Ceļa Zīmes — B3: kopienas zīmju pārbaude par monētām (features-v2, īpašnieka lēmums 01.12.2026: tikai ar stāvošu mašīnu).
--
-- KĀ PALAIST: VISPIRMS rezerves kopija (supabase/MIGRATIONS.md). Supabase → SQL Editor → New query → ielīmē visu šo failu → Run.
-- Var palaist atkārtoti (kamēr nav jaunāku). Palaist PĒC client-errors-2-guard.sql (secība — supabase/ORDER.txt, Nr. 53).
-- K4 (audits 09.12): Nr. 49 ir veikals (produkcijā kopš 04.12), Nr. 50 — A4, Nr. 51 — A6, Nr. 52 — V6 (īpašnieka lēmums 10.12: drošības labojumi pirms B3; B3 → Nr. 53); monētu iemeslu ierobežojumā paliek arī veikala
-- 'streak' un 'refund' (agrāk B3 tos izmeta — sērija un atmaksa kristu, un ar esošiem ierakstiem migrācija neizdotos).
-- K3 (audits 09.12, „sybil”): agrāk 3 jauni anonīmi konti ar viltotu GPS varēja paslēpt jebkuru zīmi un dabūt monētas.
--   • atbildēt drīkst TIKAI konts ar apstiprinātu e-pastu (wallet_can_spend), kas izveidots ≥ 7 dienas atpakaļ
--     (sign_check_min_account_days) — citādi 'need_account' / 'account_too_new', nekas netiek ierakstīts;
--   • drošības zīmes (pārejas, pārbrauktuves, luksofori, prioritātes, bīstamības/bērnu, ātrumvaļņi — lietotne sūta p_safety;
--     reiz atzīmēta — paliek) NEKAD nekļūst 'hidden' — tikai 'ok' / 'community';
--   • ātruma zīmes ✓ lietotnē — tikai, ja arī OSM ātrums tajā vietā ir tāds pats (avots), ne tikai kopiena.
-- Atcelšana — supabase/rollback/signs-1-checks-rollback.sql.
--
-- Plūsma: mašīna stāv (≥ 5 s, ātrums ≤ 3 km/h) → lietotne jautā par tuvāko zīmi ≤ 50 m: „Vai šī zīme ir pareiza?”
-- ✅ (yes) / ❌ (no) / „nav zīmes” (none). Serveris pārbauda (sign_check):
--   • pieteicies; stāv (p_speed_kmh ≤ 3); GPS precizitāte ≤ 50 m; zīme ≤ 80 m no lietotāja;
--   • ≤ 20 atbildes dienā; viena zīme vienam lietotājam — ne biežāk kā reizi 30 dienās;
--   • GPS lēciens (kā report_confirm) — neiespējams ātrums kopš pēdējās vietas → atbildi neņem;
--   • uzticamība: atbilde pret līdzšinējo vairākumu (≥ ~2 atbildes) → trust ±; svars = trust;
--   • monētas — TIKAI tad, kad vismaz 2 citi lietotāji atbildējuši tāpat (tad samaksā visiem līdz šim nesamaksātajiem ar šo
--     atbildi; monētu dienas limits un trust koeficients — wallet_award); viltus GPS (p_mock) — bez monētām.
-- Rezultāts zīmei (sign_check_sum.status):
--   • 'hidden'    — ≥ 3 neatkarīgi ❌ vai „nav zīmes” un ≥ 70 % svara pret → kartē slēpta / „iespējams, nav” (atgriezeniski);
--   • 'community' — ≥ 5 ✅ no lietotājiem ar trust ≥ 0,8 un ✅ ≥ 70 % svara → „kopienas apstiprināta” (B4 ķeksis), NE „pārbaudīta”;
--   • 'ok'        — pārējās (nekas nemainās).
-- sign_check_list(apgabals) — tikai zīmes ar statusu ≠ 'ok' (bez lietotāju datiem) — anon drīkst.
-- Privātums: atsevišķas atbildes (lietotājs, vieta, laiks) glabā 12 mēnešus (cz_sign_checks_cleanup), konta dzēšanā — dzēš
-- (FK on delete cascade); kopsavilkumā (sign_check_sum) lietotāju datu nav.
-- Zīmes atslēga: 'm:<Mapillary objekta id>' vai 'o:<OSM punkta id>' (lietotnē s.mid / s.osmId).

do $$ begin
  if to_regprocedure('public.cz_migration_begin(integer, text)') is null
     or not exists (select 1 from public.cz_migrations where seq = 52) then
    raise exception 'Vispirms palaid visus iepriekšējos failus līdz client-errors-2-guard.sql (secība — supabase/ORDER.txt, Nr. 52).';
  end if;
end $$;
select public.cz_migration_begin(53, 'signs-1-checks.sql');

-- ---------- 1) Tabulas ----------
create table if not exists public.sign_checks (
  sign_key  text not null check (sign_key ~ '^[mo]:[0-9]{1,20}$'),
  user_id   uuid not null references auth.users (id) on delete cascade,
  verdict   char(1) not null check (verdict in ('y', 'n', 'x')),           -- y — pareiza, n — nepareiza, x — nav zīmes
  weight    real not null default 0.7,                                    -- lietotāja trust atbildes brīdī
  lat       double precision not null,
  lng       double precision not null,
  agreed    boolean,                                                      -- sakrita ar līdzšinējo vairākumu (null — vēl nebija)
  coins     int not null default 0,
  paid      boolean not null default false,
  mock      boolean not null default false,
  at        timestamptz not null default now(),
  primary key (sign_key, user_id)
);
create index if not exists sign_checks_user_at on public.sign_checks (user_id, at);
create index if not exists sign_checks_at on public.sign_checks (at);
alter table public.sign_checks enable row level security;              -- bez politikām: lietotne tieši neredz un neraksta
revoke all on public.sign_checks from public, anon, authenticated;

create table if not exists public.sign_check_sum (
  sign_key   text primary key check (sign_key ~ '^[mo]:[0-9]{1,20}$'),
  lat        double precision not null,                                 -- zīmes vieta (pirmās atbildes brīdī)
  lng        double precision not null,
  yes_w      real not null default 0,
  no_w       real not null default 0,                                   -- ❌ un „nav zīmes” kopā
  n_yes      int not null default 0,
  n_no       int not null default 0,
  n_yes_trusted int not null default 0,                                 -- ✅ no lietotājiem ar trust ≥ 0,8
  safety     boolean not null default false,                            -- K3: drošības zīme — nekad 'hidden'
  status     text not null default 'ok' check (status in ('ok', 'hidden', 'community')),
  updated_at timestamptz not null default now()
);
create index if not exists sign_check_sum_geo on public.sign_check_sum (lat, lng) where status <> 'ok';
alter table public.sign_check_sum enable row level security;
revoke all on public.sign_check_sum from public, anon, authenticated;

-- Monētu žurnālā jauns iemesls (vecās vērtības paliek)
alter table public.coin_ledger drop constraint if exists coin_ledger_reason_check;
alter table public.coin_ledger add constraint coin_ledger_reason_check
  check (reason in ('answer', 'author_bonus', 'purchase', 'merge', 'admin', 'streak', 'refund', 'sign_check'));   -- K4: + veikala (Nr. 49)

-- ---------- 2) Atbilde ----------
create or replace function public.sign_check_status(s sign_check_sum) returns text
  language sql immutable as
$$ select case
     when not s.safety and s.n_no >= 3 and s.no_w >= 0.7 * (s.yes_w + s.no_w) then 'hidden'
     when s.n_yes_trusted >= 5 and s.yes_w >= 0.7 * (s.yes_w + s.no_w) then 'community'
     else 'ok' end $$;

-- K3: kas drīkst atbildēt — konts ar apstiprinātu e-pastu, ne jaunāks par N dienām (null — drīkst; citādi kļūdas kods)
create or replace function public.sign_check_min_account_days() returns int language sql immutable as $$ select 7 $$;
create or replace function public.sign_check_account_err(u uuid) returns text
  language sql stable security definer set search_path = public as
$$ select case
     when not wallet_can_spend(u) then 'need_account'
     when coalesce((select created_at from auth.users where id = u), now()) > now() - make_interval(days => sign_check_min_account_days())
       then 'account_too_new'
     end $$;

drop function if exists public.sign_check(text, text, double precision, double precision, double precision, double precision, real, real, boolean);
create or replace function public.sign_check(p_key text, p_verdict text, p_lat double precision, p_lng double precision,
    p_sign_lat double precision, p_sign_lng double precision, p_speed_kmh real, p_accuracy real, p_mock boolean default false,
    p_safety boolean default false)
  returns jsonb language plpgsql security definer set search_path = public as
$$
declare
  me uuid := auth.uid(); v char(1); w user_wallet; s sign_check_sum; prev sign_checks;
  n_day int; d float8; dt float8; jump float8; v_agreed boolean := null; same int; v_paid int := 0; r record; st text; acc text;
begin
  if me is null then raise exception 'no_auth'; end if;
  acc := sign_check_account_err(me);                                     -- K3: anonīmi / jauni konti — neko neieraksta
  if acc is not null then raise exception '%', acc; end if;
  v := case p_verdict when 'yes' then 'y' when 'no' then 'n' when 'none' then 'x' end;
  if v is null or p_key is null or p_key !~ '^[mo]:[0-9]{1,20}$' then raise exception 'bad_input'; end if;
  if p_lat is null or p_lng is null or p_sign_lat is null or p_sign_lng is null
     or abs(p_lat) > 90 or abs(p_lng) > 180 or abs(p_sign_lat) > 90 or abs(p_sign_lng) > 180 then raise exception 'bad_input'; end if;
  -- Tikai stāvot (īpašnieka lēmums): nekādas mijiedarbības braukšanas laikā
  if p_speed_kmh is null or p_speed_kmh > 3 then raise exception 'not_stopped'; end if;
  if p_accuracy is null or p_accuracy > 50 then raise exception 'poor_gps'; end if;

  perform pg_advisory_xact_lock(hashtext('cz-sign-' || p_key));          -- vienas zīmes atbildes pēc kārtas
  select * into s from sign_check_sum where sign_key = p_key;
  -- Zīmes vieta: pirmajā reizē — no lietotnes, pēc tam — saglabātā (nevar „pārvietot” zīmi)
  d := report_dist_m(coalesce(s.lat, p_sign_lat), coalesce(s.lng, p_sign_lng), p_lat, p_lng);
  if d > 80 then raise exception 'not_nearby'; end if;

  select * into prev from sign_checks where sign_key = p_key and user_id = me;
  if found and prev.at > now() - interval '30 days' then raise exception 'already_answered'; end if;
  select count(*) into n_day from sign_checks where user_id = me and at > now() - interval '1 day';
  if n_day >= 20 then raise exception 'daily_limit'; end if;

  -- GPS lēciens pret pēdējo pieņemto vietu (kā report_confirm)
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
  perform wallet_tz_note(me, p_lat, p_lng);

  if s.sign_key is null then
    insert into sign_check_sum (sign_key, lat, lng) values (p_key, p_sign_lat, p_sign_lng) returning * into s;
  end if;
  if coalesce(p_safety, false) and not s.safety then                       -- K3: reiz drošības — vienmēr drošības
    update sign_check_sum set safety = true where sign_key = p_key returning * into s;
  end if;
  -- Vecā atbilde (> 30 d.) — izņem no kopsavilkuma, tad aizstāj
  if prev.sign_key is not null then
    update sign_check_sum set
      yes_w = greatest(0, yes_w - case when prev.verdict = 'y' then prev.weight else 0 end),
      no_w = greatest(0, no_w - case when prev.verdict <> 'y' then prev.weight else 0 end),
      n_yes = greatest(0, n_yes - case when prev.verdict = 'y' then 1 else 0 end),
      n_no = greatest(0, n_no - case when prev.verdict <> 'y' then 1 else 0 end),
      n_yes_trusted = greatest(0, n_yes_trusted - case when prev.verdict = 'y' and prev.weight >= 0.8 then 1 else 0 end)
     where sign_key = p_key returning * into s;
    delete from sign_checks where sign_key = p_key and user_id = me;
  end if;

  -- Uzticamība: pret līdzšinējo vairākumu (vajag ~2 iepriekšējas atbildes)
  if s.yes_w + s.no_w >= 1.2 then
    v_agreed := (v = 'y') = (s.yes_w >= s.no_w);
    perform wallet_trust_adjust(me, case when v_agreed then 0.02 else -0.06 end);
  end if;

  insert into sign_checks (sign_key, user_id, verdict, weight, lat, lng, agreed, mock)
    values (p_key, me, v, w.trust, p_lat, p_lng, v_agreed, coalesce(p_mock, false));
  update sign_check_sum set
    yes_w = yes_w + case when v = 'y' then w.trust else 0 end,
    no_w = no_w + case when v <> 'y' then w.trust else 0 end,
    n_yes = n_yes + case when v = 'y' then 1 else 0 end,
    n_no = n_no + case when v <> 'y' then 1 else 0 end,
    n_yes_trusted = n_yes_trusted + case when v = 'y' and w.trust >= 0.8 then 1 else 0 end,
    updated_at = now()
   where sign_key = p_key returning * into s;
  st := sign_check_status(s);
  update sign_check_sum set status = st where sign_key = p_key;

  -- Monētas: kad ≥ 3 lietotāji (es + vismaz 2 citi) atbildējuši tāpat — visiem nesamaksātajiem ar šo atbildi
  -- (❌ un „nav zīmes” skaitās kā viena puse)
  select count(*) into same from sign_checks where sign_key = p_key and (verdict = 'y') = (v = 'y');
  if same >= 3 then
    for r in select user_id from sign_checks where sign_key = p_key and (verdict = 'y') = (v = 'y') and not paid and not mock
    loop
      update sign_checks set paid = true, coins = wallet_award(r.user_id, 2, 'sign_check', null)
       where sign_key = p_key and user_id = r.user_id;
      if r.user_id = me then select sc.coins into v_paid from sign_checks sc where sc.sign_key = p_key and sc.user_id = me; end if;
    end loop;
  end if;

  perform stat_bump('sign_check');
  select * into w from user_wallet where user_id = me;
  return jsonb_build_object('status', st, 'coins', v_paid, 'pending', same < 3 and not coalesce(p_mock, false),
    'balance', w.balance, 'daily_left', greatest(0, coin_daily_cap() - w.earned_today), 'left_today', 19 - n_day);
end
$$;

-- ---------- 3) Kartei: tikai zīmes ar statusu (bez lietotāju datiem) ----------
create or replace function public.sign_check_list(min_lat double precision, min_lng double precision,
    max_lat double precision, max_lng double precision)
  returns table (sign_key text, status text) language sql stable security definer set search_path = public as
$$ select s.sign_key, s.status from sign_check_sum s
   where s.status <> 'ok' and max_lat - min_lat <= 1 and max_lng - min_lng <= 2
     and s.lat between min_lat and max_lat and s.lng between min_lng and max_lng
   limit 2000 $$;

revoke all on function public.sign_check_status(sign_check_sum) from public, anon, authenticated;
revoke all on function public.sign_check_account_err(uuid) from public, anon, authenticated;
revoke all on function public.sign_check(text, text, double precision, double precision, double precision, double precision, real, real, boolean, boolean) from public, anon;
grant execute on function public.sign_check(text, text, double precision, double precision, double precision, double precision, real, real, boolean, boolean) to authenticated;
revoke all on function public.sign_check_list(double precision, double precision, double precision, double precision) from public;
grant execute on function public.sign_check_list(double precision, double precision, double precision, double precision) to anon, authenticated;

-- ---------- 4) Atsevišķas atbildes glabā 12 mēnešus ----------
create or replace function public.cz_sign_checks_cleanup() returns int
  language plpgsql security definer set search_path = public as
$$
declare n int;
begin
  delete from sign_checks where at < now() - interval '365 days';
  get diagnostics n = row_count;
  return n;
end
$$;
revoke all on function public.cz_sign_checks_cleanup() from public, anon, authenticated;
select cron.schedule('cz-sign-checks', '43 2 * * *', 'select public.cz_sign_checks_cleanup()');

select public.cz_migration_done(53, 'signs-1-checks.sql');

-- PĀRBAUDE PĒC PALAIŠANAS:
--   supabase/status.sql → „VISS KĀRTĪBĀ”
--   select count(*) from public.sign_check_list(55.6, 20.9, 56.6, 22.9);   -- 0 (vēl nav atbilžu)
-- ATCELŠANA: supabase/rollback/signs-1-checks-rollback.sql.
