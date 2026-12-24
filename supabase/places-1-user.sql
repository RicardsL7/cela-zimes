-- Ceļa Zīmes — meklēšanas 3. slānis: lietotāji paši pievieno trūkstošu vietu (īpašnieka lēmumi 24.12.2026).
--
-- KĀ PALAIST: VISPIRMS rezerves kopija (supabase/MIGRATIONS.md). Supabase → SQL Editor → New query → ielīmē visu šo failu → Run.
-- Var palaist atkārtoti (kamēr nav jaunāku). Palaist PĒC account-4-refund-review.sql (secība — supabase/ORDER.txt, Nr. 68).
-- Atcelšana — supabase/rollback/places-1-user-rollback.sql.
--
-- Plūsma: meklēšanā vietu neatrod → „Pievienot vietu” (nosaukums, veids, punkts kartē, adrese — neobligāti).
--   • pievienot drīkst TIKAI konts ar apstiprinātu e-pastu, ne jaunāks par 7 dienām (sign_check_account_err — tas pats, kas
--     zīmju pārbaudei); ≤ 5 vietas diennaktī un ≤ 20 30 dienās no konta; ja kontam ≥ 3 vietas noraidītas 90 dienās — vairs nē;
--   • nosaukums 2–80 zīmes, bez saitēm, e-pastiem, tālruņu numuriem un rupjībām (LV / EN / RU);
--   • ja ≤ 150 m jau ir vieta ar tādu pašu nosaukumu (arī gaidoša) — jaunu neveido ('exists'; svešas negaidošas id neatklāj);
--   • jauna vieta ir 'pending' — meklēšanā redzama tikai autoram; apstiprināšanai uz vietas to parāda arī citiem kontiem, kas
--     drīkst balsot (user_places_to_confirm: ~1 km šūna, bez autora);
--   • 'visible' (redzama visiem): īpašnieks apstiprina admin.html VAI 2 dažādi lietotāji (ne autors) apstiprina uz vietas
--     (≤ 200 m no punkta, stāvot, GPS ≤ 50 m; atrašanās vietu neglabā — tikai pārbauda) un apstiprinājumu ir vairāk nekā noraidījumu;
--     reiz ar balsīm apstiprināta (confirmed) paliek redzama, ja vien to neslēpj „nav” balsis;
--   • 'hidden': ≥ 3 lietotāji saka „nav šeit” / „vietas vairs nav” un tādu ir vairāk nekā apstiprinājumu;
--   • īpašnieka lēmums (admin_state 'visible' / 'hidden') ir galīgs — balsis to nemaina; 'rejected': īpašnieks noraida.
-- Privātums: user_places — tikai tas, ko lietotājs ievada par vietu, un autora konts (citiem netiek rādīts; konta dzēšanā —
--   null: apstiprinātās paliek bez autora, gaidošās / noraidītās — tiek dzēstas naktī). user_place_votes — kurš konts par kuru
--   vietu atbildējis (lai viens cilvēks neskaitītos divreiz), kamēr vieta pastāv; atbildes laiks — tikai 2 dienas (dienas
--   limitam); konta dzēšanā — uzreiz (on delete cascade), skaiti pārrēķināti naktī; atrašanās vietu neglabā (arī ne makā). Gaidošās — 180 dienas, slēptās — 1 gads, noraidītās — 90 dienas.
--   Abas tabulas lietotnei tieši nav pieejamas (RLS bez politikām, tiesības atņemtas) — tikai funkcijām zemāk.

do $$ begin
  if to_regprocedure('public.cz_migration_begin(integer, text)') is null
     or not exists (select 1 from public.cz_migrations where seq = 67)
     or to_regprocedure('public.sign_check_account_err(uuid)') is null
     or to_regprocedure('public.report_dist_m(double precision, double precision, double precision, double precision)') is null then
    raise exception 'Vispirms palaid visus iepriekšējos failus līdz account-4-refund-review.sql (secība — supabase/ORDER.txt, Nr. 67).';
  end if;
end $$;
select public.cz_migration_begin(68, 'places-1-user.sql');

-- ---------- 1) Tabulas ----------
create table if not exists public.user_places (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (char_length(name) between 2 and 80),
  kind       text not null check (kind in ('fuel', 'parking', 'ev', 'food', 'coffee', 'grocery', 'carwash', 'pharmacy', 'medical',
                                           'hotel', 'shopping', 'park', 'other')),
  lat        double precision not null check (lat between -85 and 85),
  lng        double precision not null check (lng between -180 and 180),
  addr       text not null default '' check (char_length(addr) <= 120),
  status     text not null default 'pending' check (status in ('pending', 'visible', 'hidden', 'rejected')),
  admin_state text check (admin_state in ('visible', 'hidden')),  -- īpašnieka lēmums (galīgs); null — lemj balsis
  confirmed  boolean not null default false,                 -- reiz apstiprināta ar balsīm (paliek, ja balsotājs dzēš kontu)
  yes_n      int not null default 0,                         -- apstiprinājumi uz vietas (ne autors) — no user_place_votes
  no_n       int not null default 0,                         -- „nav šeit” / „vietas vairs nav” — no user_place_votes
  author     uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists user_places_geo on public.user_places (lat, lng) where status = 'visible';
create index if not exists user_places_geo_pending on public.user_places (lat, lng) where status = 'pending';
create index if not exists user_places_author on public.user_places (author, created_at);
create index if not exists user_places_status on public.user_places (status, created_at);
alter table public.user_places enable row level security;     -- bez politikām: lietotne tieši neredz un neraksta
revoke all on public.user_places from public, anon, authenticated;

create table if not exists public.user_place_votes (
  place_id uuid not null references public.user_places (id) on delete cascade,
  user_id  uuid not null references auth.users (id) on delete cascade,
  vote     char(1) not null check (vote in ('y', 'n', 'g')),  -- y — ir šeit, n — nav šeit, g — vietas vairs nav
  at       timestamptz default now(),                         -- tikai dienas limitam: pēc 2 dienām — null (nav „kur un kad”)
  primary key (place_id, user_id)
);
-- Ja kādā datubāzē jau bija agrāka šī faila versija (24.12 melnraksts) — kolonnas pielāgo
alter table public.user_places add column if not exists admin_state text check (admin_state in ('visible', 'hidden'));
alter table public.user_places add column if not exists confirmed boolean not null default false;
alter table public.user_places drop column if exists admin_ok;
alter table public.user_place_votes alter column at drop not null;
create index if not exists user_place_votes_at on public.user_place_votes (at);
create index if not exists user_place_votes_user on public.user_place_votes (user_id, at);
alter table public.user_place_votes enable row level security;
revoke all on public.user_place_votes from public, anon, authenticated;

-- ---------- 2) Nosaukuma pārbaude ----------
-- null — derīgs; citādi iemesls. Saites, e-pasti, tālruņi (≥ 7 cipari pēc kārtas ar atstarpēm / svītrām), rupjības.
create or replace function public.user_place_name_err(p text) returns text language sql immutable as
$$ select case
     when p is null or char_length(btrim(p)) < 2 or char_length(btrim(p)) > 80 then 'bad_name'
     when p ~ '[[:cntrl:]\u00ad\u034f\u180e\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufe00-\ufe0f\ufeff]' then 'bad_name'   -- arī neredzamas / virziena zīmes
     when p ~* '(https?://|www\.|\.(lv|com|net|org|eu|ru|io)\M|@)' then 'bad_name'
     when p ~ '[0-9][0-9 ()+-]{5,}[0-9]' then 'bad_name'
     when lower(p) ~ '(fuck|shit|cunt|bitch|pizd|pidar|pidor|dirsa|mauka|хуй|хуе|пизд|бля|еба|ёба|пидор|сука)' then 'bad_name'
     end $$;

-- ---------- 3) Pievienot ----------
create or replace function public.user_place_add(p_name text, p_kind text, p_lat double precision, p_lng double precision, p_addr text default '')
  returns jsonb language plpgsql security definer set search_path = public, pg_temp as
$$
declare
  me uuid := auth.uid(); nm text := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
  ad text := btrim(regexp_replace(coalesce(p_addr, ''), '\s+', ' ', 'g')); acc text; e text; op user_places; new_id uuid;
begin
  if me is null then return jsonb_build_object('error', 'need_account'); end if;
  acc := sign_check_account_err(me);
  if acc is not null then return jsonb_build_object('error', acc); end if;
  e := user_place_name_err(nm);
  if e is not null then return jsonb_build_object('error', e); end if;
  if ad <> '' and (char_length(ad) > 120 or ad ~ '[[:cntrl:]\u00ad\u034f\u180e\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufe00-\ufe0f\ufeff]' or ad ~* '(https?://|www\.|@)') then
    return jsonb_build_object('error', 'bad_addr');
  end if;
  if p_kind is null or p_kind not in ('fuel', 'parking', 'ev', 'food', 'coffee', 'grocery', 'carwash', 'pharmacy', 'medical',
                                       'hotel', 'shopping', 'park', 'other') then return jsonb_build_object('error', 'bad_kind'); end if;
  if p_lat is null or p_lng is null or p_lat not between -85 and 85 or p_lng not between -180 and 180 then
    return jsonb_build_object('error', 'bad_point');
  end if;
  perform pg_advisory_xact_lock(hashtext('cz-user-place-' || me::text));       -- viena konta pievienošana pēc kārtas
  perform pg_advisory_xact_lock(hashtext('cz-user-place-name-' || lower(nm)));  -- tā paša nosaukuma pievienošana pēc kārtas (dublikāti)
  if (select count(*) from user_places where author = me and status = 'rejected' and updated_at > now() - interval '90 days') >= 3 then
    return jsonb_build_object('error', 'blocked');
  end if;
  if (select count(*) from user_places where author = me and created_at > now() - interval '1 day') >= 5
     or (select count(*) from user_places where author = me and created_at > now() - interval '30 days') >= 20 then
    return jsonb_build_object('error', 'limit');
  end if;
  if (select count(*) from user_places where status = 'pending') >= 50000 then return jsonb_build_object('error', 'limit'); end if;
  -- Tā pati vieta ≤ 150 m (tas pats nosaukums, reģistrs nav svarīgs) — esošā
  select * into op from user_places
   where status <> 'rejected' and lower(name) = lower(nm)
     and lat between p_lat - 0.002 and p_lat + 0.002 and lng between p_lng - 0.004 and p_lng + 0.004
     and report_dist_m(lat, lng, p_lat, p_lng) <= 150
   order by created_at limit 1;
  if found then   -- svešas gaidošas / slēptas vietas id neatklāj (citādi to varētu atrast, minot nosaukumus)
    if op.status = 'visible' or op.author = me then return jsonb_build_object('ok', true, 'id', op.id, 'exists', true); end if;
    return jsonb_build_object('ok', true, 'exists', true);
  end if;
  insert into user_places (name, kind, lat, lng, addr, author) values (nm, p_kind, p_lat, p_lng, ad, me) returning id into new_id;
  return jsonb_build_object('ok', true, 'id', new_id, 'status', 'pending');
end
$$;
revoke all on function public.user_place_add(text, text, double precision, double precision, text) from public, anon;
grant execute on function public.user_place_add(text, text, double precision, double precision, text) to authenticated;

-- ---------- 4) Apstiprināt / noraidīt uz vietas ----------
-- Statuss: noraidīta paliek; īpašnieka lēmums galīgs; tad balsis (confirmed — reiz apstiprināta ar balsīm)
create or replace function public.user_place_status(p user_places) returns text language sql immutable as
$$ select case
     when p.status = 'rejected' then 'rejected'
     when p.admin_state is not null then p.admin_state
     when p.no_n >= 3 and p.no_n > p.yes_n then 'hidden'
     when p.confirmed or (p.yes_n >= 2 and p.yes_n > p.no_n) then 'visible'
     else 'pending' end $$;

-- Skaiti no balsīm (viens konts — viena balss, kamēr vieta pastāv) un statuss
create or replace function public.user_place_recount(p_id uuid) returns user_places
  language plpgsql security definer set search_path = public, pg_temp as
$$
declare pl user_places; st text;
begin
  perform pg_advisory_xact_lock(hashtext('cz-user-place-vote-' || p_id::text));   -- nakts pārrēķins nesacenšas ar balsi
  update user_places p set
      yes_n = (select count(*) from user_place_votes v where v.place_id = p.id and v.vote = 'y'),
      no_n  = (select count(*) from user_place_votes v where v.place_id = p.id and v.vote in ('n', 'g'))
    where p.id = p_id returning * into pl;
  if not found then return null; end if;
  st := user_place_status(pl);
  if st is distinct from pl.status or (st = 'visible' and pl.admin_state is null and not pl.confirmed) then
    update user_places set status = st, confirmed = confirmed or (st = 'visible' and admin_state is null), updated_at = now()
      where id = p_id returning * into pl;
  end if;
  return pl;
end
$$;
revoke all on function public.user_place_recount(uuid) from public, anon, authenticated;

drop function if exists public.user_place_vote(uuid, text, double precision, double precision);
create or replace function public.user_place_vote(p_id uuid, p_vote text, p_lat double precision, p_lng double precision,
    p_speed_kmh real, p_accuracy real, p_mock boolean default false)
  returns jsonb language plpgsql security definer set search_path = public, pg_temp as
$$
declare
  me uuid := auth.uid(); v char(1); acc text; pl user_places; prev char(1); n_day int; w user_wallet; dt float8; jump float8;
begin
  if me is null then return jsonb_build_object('error', 'need_account'); end if;
  acc := sign_check_account_err(me);
  if acc is not null then return jsonb_build_object('error', acc); end if;
  v := case p_vote when 'yes' then 'y' when 'no' then 'n' when 'gone' then 'g' end;
  if v is null or p_id is null or p_lat is null or p_lng is null or abs(p_lat) > 90 or abs(p_lng) > 180 then
    return jsonb_build_object('error', 'bad_input');
  end if;
  -- Tikai stāvot un ar labu GPS (kā zīmju pārbaudē)
  if p_speed_kmh is null or p_speed_kmh > 3 then return jsonb_build_object('error', 'not_stopped'); end if;
  if p_accuracy is null or p_accuracy > 50 then return jsonb_build_object('error', 'poor_gps'); end if;
  w := wallet_lock(me);                                                       -- viena konta balsis pēc kārtas (dienas limits)
  perform pg_advisory_xact_lock(hashtext('cz-user-place-vote-' || p_id::text));
  select * into pl from user_places where id = p_id;
  if not found or pl.status = 'rejected' then return jsonb_build_object('error', 'not_found'); end if;
  if pl.author = me then return jsonb_build_object('error', 'own_place'); end if;
  -- Tikai uz vietas: ≤ 200 m no punkta (atrašanās vietu neglabā)
  if report_dist_m(pl.lat, pl.lng, p_lat, p_lng) > 200 then return jsonb_build_object('error', 'not_nearby'); end if;
  select vote into prev from user_place_votes where place_id = p_id and user_id = me;
  if prev is not null and prev = v then return jsonb_build_object('ok', true, 'status', pl.status); end if;
  select count(*) into n_day from user_place_votes where user_id = me and at > now() - interval '1 day';
  if n_day >= 30 then return jsonb_build_object('error', 'limit'); end if;
  -- GPS lēciens pret pēdējo citur pieņemto vietu (kā sign_check) — tikai nolasa; šī balss vietu NEsaglabā
  if w.last_fix_at is not null and now() - w.last_fix_at < interval '15 minutes' then
    dt := greatest(extract(epoch from now() - w.last_fix_at), 1);
    jump := report_dist_m(w.last_lat, w.last_lng, p_lat, p_lng);
    if jump > 1000 and jump / dt * 3.6 > 250 then
      update user_wallet set gps_flags = gps_flags + 1 where user_id = me;
      return jsonb_build_object('error', 'gps_suspect');
    end if;
  end if;
  if p_mock then update user_wallet set gps_flags = gps_flags + 1 where user_id = me; end if;
  insert into user_place_votes (place_id, user_id, vote) values (p_id, me, v)
    on conflict (place_id, user_id) do update set vote = excluded.vote, at = now();
  pl := user_place_recount(p_id);
  return jsonb_build_object('ok', true, 'status', pl.status);
end
$$;
revoke all on function public.user_place_vote(uuid, text, double precision, double precision, real, real, boolean) from public, anon;
grant execute on function public.user_place_vote(uuid, text, double precision, double precision, real, real, boolean) to authenticated;

-- ---------- 5) Vietas apgabalā (meklēšanai) ----------
-- Visas redzamās vietas ~±55 km × ±60 km ap apgabala centru (lietotne sūta centru, noapaļotu līdz 0,1° — ne precīzu vietu),
-- un paša gaidošās. Bez autora un balsu datiem. Var arī bez konta (redzamās).
create or replace function public.user_places_near(p_lat double precision, p_lng double precision)
  returns table (id uuid, name text, kind text, lat double precision, lng double precision, addr text, status text, mine boolean)
  language sql stable security definer set search_path = public, pg_temp as
$$
  select p.id, p.name, p.kind, p.lat, p.lng, p.addr, p.status, coalesce(p.author = auth.uid(), false)
  from user_places p
  where p_lat between -85 and 85 and p_lng between -180 and 180
    and p.lat between p_lat - 0.5 and p_lat + 0.5 and p.lng between p_lng - 1.0 and p_lng + 1.0
    and (p.status = 'visible' or (p.status = 'pending' and auth.uid() is not null and p.author = auth.uid()))
  order by p.created_at desc
  limit 3000
$$;
revoke all on function public.user_places_near(double precision, double precision) from public;
grant execute on function public.user_places_near(double precision, double precision) to anon, authenticated;

-- Gaidošās vietas apstiprināšanai uz vietas: tikai kontam, kas drīkst balsot; lietotne sūta šūnas centru (0,01° ≈ 1 km,
-- ne precīzu vietu); bez autora; bez paša un jau atbildētajām; ne vairāk kā 50.
create or replace function public.user_places_to_confirm(p_lat double precision, p_lng double precision)
  returns table (id uuid, name text, kind text, lat double precision, lng double precision, addr text)
  language plpgsql stable security definer set search_path = public, pg_temp as
$$
declare me uuid := auth.uid();
begin
  if me is null or sign_check_account_err(me) is not null or p_lat is null or p_lng is null
     or p_lat not between -85 and 85 or p_lng not between -180 and 180 then return; end if;
  return query
    select p.id, p.name, p.kind, p.lat, p.lng, p.addr
    from user_places p
    where p.status = 'pending' and p.admin_state is null and p.author is distinct from me
      and p.lat between p_lat - 0.012 and p_lat + 0.012 and p.lng between p_lng - 0.02 and p_lng + 0.02
      and not exists (select 1 from user_place_votes v where v.place_id = p.id and v.user_id = me)
    order by report_dist_m(p.lat, p.lng, p_lat, p_lng)
    limit 50;
end
$$;
revoke all on function public.user_places_to_confirm(double precision, double precision) from public, anon;
grant execute on function public.user_places_to_confirm(double precision, double precision) to authenticated;

-- ---------- 5b) Piekrišanas atsaukšana (īpašnieka lēmums 24.12) ----------
-- Tāpat kā konta dzēšanā: neapstiprinātās (gaidošās, slēptās, noraidītās) vietas un visas konta atbildes — dzēstas;
-- apstiprinātās (redzamās) — paliek bez saites uz kontu. Skaiti vietās, par kurām atbildēja, — pārrēķināti.
create or replace function public.user_places_forget() returns jsonb
  language plpgsql security definer set search_path = public, pg_temp as
$$
declare me uuid := auth.uid(); ids uuid[]; i uuid; n_votes int; n_del int; n_kept int;
begin
  if me is null then return jsonb_build_object('error', 'need_account'); end if;
  perform pg_advisory_xact_lock(hashtext('cz-user-place-' || me::text));       -- ne vienlaikus ar pievienošanu
  perform 1 from user_wallet where user_id = me for update;                    -- ne vienlaikus ar balsošanu
  with d as (delete from user_place_votes where user_id = me returning place_id) select array_agg(place_id) into ids from d;
  n_votes := coalesce(cardinality(ids), 0);
  delete from user_places where author = me and status <> 'visible';
  get diagnostics n_del = row_count;
  update user_places set author = null, updated_at = now() where author = me;
  get diagnostics n_kept = row_count;
  foreach i in array coalesce(ids, '{}') loop perform user_place_recount(i); end loop;
  return jsonb_build_object('ok', true, 'votes', n_votes, 'deleted', n_del, 'kept', n_kept);
end
$$;
revoke all on function public.user_places_forget() from public, anon;
grant execute on function public.user_places_forget() to authenticated;

-- ---------- 6) Īpašniekam (admin.html) ----------
create or replace function public.admin_user_places(p_status text default 'pending')
  returns table (id uuid, name text, kind text, lat double precision, lng double precision, addr text, status text, admin_state text,
                 yes_n int, no_n int, created_at timestamptz, author_rejected int, author_total int)
  language plpgsql stable security definer set search_path = public, pg_temp as
$$
begin
  if not is_app_admin() then raise exception 'forbidden'; end if;
  return query
    select p.id, p.name, p.kind, p.lat, p.lng, p.addr, p.status, p.admin_state, p.yes_n, p.no_n, p.created_at,
           (select count(*)::int from user_places q where q.author = p.author and q.status = 'rejected'),
           (select count(*)::int from user_places q where q.author = p.author)
    from user_places p
    where p_status is null or p.status = p_status
    order by (p.status = 'pending') desc, p.created_at desc   -- gaidošās vienmēr pirmās (neviena nepazūd aiz 500)
    limit 500;
end
$$;
revoke all on function public.admin_user_places(text) from public, anon;
grant execute on function public.admin_user_places(text) to authenticated;

create or replace function public.admin_user_place_review(p_id uuid, p_status text) returns text
  language plpgsql security definer set search_path = public, pg_temp as
$$
declare pl user_places;
begin
  if not is_app_admin() then raise exception 'forbidden'; end if;
  if p_status not in ('visible', 'rejected', 'hidden') then raise exception 'bad_input'; end if;
  update user_places set admin_state = case when p_status = 'rejected' then null else p_status end, status = p_status, updated_at = now()
    where id = p_id returning * into pl;
  if not found then raise exception 'not_found'; end if;
  return pl.status;
end
$$;
revoke all on function public.admin_user_place_review(uuid, text) from public, anon;
grant execute on function public.admin_user_place_review(uuid, text) to authenticated;

-- ---------- 7) Nakts tīrīšana ----------
-- Dzēsta konta gaidošās / noraidītās vietas — prom; noraidītās — 90 dienas pēc noraidīšanas; gaidošās — 180 dienas;
-- slēptās — 1 gads. Balsis paliek, kamēr vieta pastāv (dzēstu kontu balsis jau prom — skaitus pārrēķina).
create or replace function public.cz_user_places_cleanup() returns int
  language plpgsql security definer set search_path = public, pg_temp as
$$
declare n int := 0; m int; r record;
begin
  for r in select p.id from user_places p
            where p.status <> 'rejected' and (p.yes_n, p.no_n) is distinct from
              ((select count(*)::int from user_place_votes v where v.place_id = p.id and v.vote = 'y'),
               (select count(*)::int from user_place_votes v where v.place_id = p.id and v.vote in ('n', 'g'))) loop
    perform user_place_recount(r.id); n := n + 1;
  end loop;
  update user_place_votes set at = null where at < now() - interval '2 days';   -- balss paliek, laiks — ne
  delete from user_places where (author is null and status in ('pending', 'rejected'))
                             or (status = 'rejected' and updated_at < now() - interval '90 days')
                             or (status = 'pending' and created_at < now() - interval '180 days')
                             or (status = 'hidden' and updated_at < now() - interval '1 year');
  get diagnostics m = row_count;
  return n + m;
end
$$;
revoke all on function public.cz_user_places_cleanup() from public, anon, authenticated;
select cron.schedule('cz-user-places', '53 2 * * *', 'select public.cz_user_places_cleanup()');

select public.cz_migration_done(68, 'places-1-user.sql');

-- PĀRBAUDE PĒC PALAIŠANAS:
--   supabase/status.sql → „VISS KĀRTĪBĀ”
--   select count(*) from public.user_places_near(56.9, 24.1);   -- 0 (vēl nav vietu)
-- ATCELŠANA: supabase/rollback/places-1-user-rollback.sql.
