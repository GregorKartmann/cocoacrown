-- Cocoa Crown 0.19.0: Holding-Woche (weekly goal with Bronze, Silber, Gold)
-- and the holding's Pinnwand with quick messages.
-- Run once in the Supabase SQL editor (after 006_freunde_besuch.sql).
--
-- A week runs Monday to Sunday, German time. Each week one resource counts,
-- in turn: Rezeptpunkte, Anteile, Kronen, Manager-Punkte (starting with the
-- week of 7 December 2026). Members give it from their own game, within the
-- same 24-hour limits as for the stages (the gifts are booked in
-- holding_contributions with category 'woche'). Targets per member, counted
-- for at least 3 members, are the same as in src/config/holdingWeek.ts.
-- Rewards are given by the game; the server only records which medal of
-- which week a player took, so nobody takes one twice.

-- Monday of the running week in Germany.
create or replace function public.cc_week_start()
returns date
language sql
stable
set search_path = ''
as $$
  select date_trunc('week', now() at time zone 'Europe/Berlin')::date
$$;

create or replace function public.cc_week_resource(p_week date)
returns text
language sql
immutable
set search_path = ''
as $$
  select (array['rezeptpunkte', 'anteile', 'kronen', 'manager'])[((((p_week - date '2026-12-07') / 7) % 4) + 4) % 4 + 1]
$$;

-- Bronze, Silber and Gold for a holding with p_members members.
create or replace function public.cc_week_targets(p_resource text, p_members int)
returns int[]
language sql
immutable
set search_path = ''
as $$
  select array(select t * greatest(3, p_members) from unnest(case p_resource
    when 'rezeptpunkte' then array[80, 250, 600]
    when 'anteile' then array[60, 200, 500]
    when 'kronen' then array[30, 100, 250]
    else array[4, 12, 30] end) as t)
$$;

create table if not exists public.holding_weeks (
  holding_id uuid not null references public.holdings (id) on delete cascade,
  week date not null,
  progress int not null default 0 check (progress >= 0),
  bronze_at timestamptz,
  silber_at timestamptz,
  gold_at timestamptz,
  primary key (holding_id, week)
);

-- Which medal of which week a player took (once per week and medal, in any holding).
create table if not exists public.holding_week_claims (
  user_id uuid not null references public.profiles (user_id) on delete cascade,
  week date not null,
  tier smallint not null check (tier between 1 and 3),
  holding_id uuid references public.holdings (id) on delete set null,
  claimed_at timestamptz not null default now(),
  primary key (user_id, week, tier)
);

-- Pinnwand: only codes of fixed sentences (src/config/holdingWeek.ts), no free text.
create table if not exists public.holding_messages (
  id bigint generated always as identity primary key,
  holding_id uuid not null references public.holdings (id) on delete cascade,
  user_id uuid not null references public.profiles (user_id) on delete cascade,
  code smallint not null check (code between 0 and 11),
  created_at timestamptz not null default now()
);
create index if not exists holding_messages_holding_idx on public.holding_messages (holding_id, created_at desc);
create index if not exists holding_messages_user_idx on public.holding_messages (user_id, created_at desc);

alter table public.holding_weeks enable row level security;
alter table public.holding_week_claims enable row level security;
alter table public.holding_messages enable row level security;
revoke all on public.holding_weeks, public.holding_week_claims, public.holding_messages from anon, authenticated;

-- The weekly goal of the caller's holding, medals the caller can take (this
-- and last week) and the Pinnwand. Also removes old weeks, claims and messages.
create or replace function public.cc_holding_week()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  me public.holding_members;
  w date := public.cc_week_start();
  res text := public.cc_week_resource(w);
  n int;
  wk public.holding_weeks;
begin
  if uid is null then
    raise exception 'not signed in';
  end if;
  delete from public.holding_messages where created_at < now() - interval '7 days';
  delete from public.holding_weeks where week < w - 35;
  delete from public.holding_week_claims where week < w - 35;
  select * into me from public.holding_members where user_id = uid;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_member');
  end if;
  select count(*) into n from public.holding_members where holding_id = me.holding_id;
  select * into wk from public.holding_weeks where holding_id = me.holding_id and week = w;
  return jsonb_build_object('ok', true,
    'week', w,
    'ends', ((w + 7)::timestamp at time zone 'Europe/Berlin'),
    'resource', res,
    'next_resource', public.cc_week_resource(w + 7),
    'members', n,
    'targets', to_jsonb(public.cc_week_targets(res, n)),
    'progress', coalesce(wk.progress, 0),
    'reached', jsonb_build_array(wk.bronze_at, wk.silber_at, wk.gold_at),
    'claimable', coalesce((
      select jsonb_agg(jsonb_build_object('week', x.week, 'tier', x.tier) order by x.week, x.tier)
      from public.holding_weeks hw
      cross join lateral (values (hw.week, 1, hw.bronze_at), (hw.week, 2, hw.silber_at), (hw.week, 3, hw.gold_at)) as x(week, tier, at)
      where hw.holding_id = me.holding_id and hw.week in (w, w - 7) and x.at is not null and x.at >= me.joined_at
        and not exists (select 1 from public.holding_week_claims c where c.user_id = uid and c.week = x.week and c.tier = x.tier)), '[]'::jsonb),
    'messages', coalesce((
      select jsonb_agg(jsonb_build_object('username', coalesce(p.username, '?'), 'code', m.code, 'at', m.created_at) order by m.created_at desc)
      from (select * from public.holding_messages where holding_id = me.holding_id order by created_at desc limit 30) m
      left join public.profiles p on p.user_id = m.user_id), '[]'::jsonb));
end;
$$;

-- A member gives p_amount of this week's resource (managers in points, always
-- whole). Booked like a stage gift, capped at the gold target and the daily
-- limit. Returns how much was accepted and which medal was just reached.
create or replace function public.cc_week_contribute(p_resource text, p_amount int)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  me public.holding_members;
  w date := public.cc_week_start();
  res text := public.cc_week_resource(w);
  n int;
  t int[];
  wk public.holding_weeks;
  cap int;
  used int;
  accepted int;
  total int;
  up int := 0;
begin
  if uid is null then
    raise exception 'not signed in';
  end if;
  if p_amount is null or p_amount < 1 or p_amount > 1000000 then
    return jsonb_build_object('ok', false, 'error', 'invalid_amount');
  end if;
  select * into me from public.holding_members where user_id = uid;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_member');
  end if;
  if p_resource is distinct from res then
    return jsonb_build_object('ok', false, 'error', 'wrong_resource', 'resource', res);
  end if;
  perform 1 from public.holdings where id = me.holding_id for update;
  insert into public.holding_weeks (holding_id, week) values (me.holding_id, w) on conflict do nothing;
  select * into wk from public.holding_weeks where holding_id = me.holding_id and week = w;
  select count(*) into n from public.holding_members where holding_id = me.holding_id;
  t := public.cc_week_targets(res, n);
  if wk.progress >= t[3] then
    return jsonb_build_object('ok', false, 'error', 'week_full');
  end if;
  select per_day into cap from public.holding_limits where resource = res;
  select coalesce(sum(amount), 0) into used from public.holding_contributions
    where user_id = uid and resource = res and created_at > now() - interval '24 hours';
  if used >= cap or (res = 'manager' and used + p_amount > cap) then
    return jsonb_build_object('ok', false, 'error', 'daily_limit', 'left', greatest(cap - used, 0));
  end if;
  if res = 'manager' then
    accepted := p_amount;
  else
    accepted := least(p_amount, t[3] - wk.progress, cap - used);
  end if;
  insert into public.holding_contributions (holding_id, user_id, category, resource, amount)
    values (me.holding_id, uid, 'woche', res, accepted);
  total := wk.progress + accepted;
  if wk.bronze_at is null and total >= t[1] then up := 1; end if;
  if wk.silber_at is null and total >= t[2] then up := 2; end if;
  if wk.gold_at is null and total >= t[3] then up := 3; end if;
  update public.holding_weeks set
    progress = total,
    bronze_at = coalesce(bronze_at, case when total >= t[1] then now() end),
    silber_at = coalesce(silber_at, case when total >= t[2] then now() end),
    gold_at = coalesce(gold_at, case when total >= t[3] then now() end)
  where holding_id = me.holding_id and week = w;
  return jsonb_build_object('ok', true, 'accepted', accepted, 'progress', total, 'up', up);
end;
$$;

-- Takes every medal of this and last week that the caller earned (member
-- before it was reached) and has not taken yet. The game turns them into rewards.
create or replace function public.cc_week_claim()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  me public.holding_members;
  w date := public.cc_week_start();
  taken jsonb;
begin
  if uid is null then
    raise exception 'not signed in';
  end if;
  select * into me from public.holding_members where user_id = uid;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_member');
  end if;
  with due as (
    select x.week, x.tier
    from public.holding_weeks hw
    cross join lateral (values (hw.week, 1, hw.bronze_at), (hw.week, 2, hw.silber_at), (hw.week, 3, hw.gold_at)) as x(week, tier, at)
    where hw.holding_id = me.holding_id and hw.week in (w, w - 7) and x.at is not null and x.at >= me.joined_at
  ), ins as (
    insert into public.holding_week_claims (user_id, week, tier, holding_id)
    select uid, d.week, d.tier, me.holding_id from due d
    on conflict do nothing
    returning week, tier
  )
  select coalesce(jsonb_agg(jsonb_build_object('week', week, 'tier', tier) order by week, tier), '[]'::jsonb) into taken from ins;
  return jsonb_build_object('ok', true, 'claimed', taken);
end;
$$;

-- One of the fixed sentences on the Pinnwand; at most one every 10 seconds and 20 an hour.
create or replace function public.cc_holding_say(p_code int)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  me public.holding_members;
begin
  if uid is null then
    raise exception 'not signed in';
  end if;
  if p_code is null or p_code < 0 or p_code > 11 then
    return jsonb_build_object('ok', false, 'error', 'invalid_code');
  end if;
  select * into me from public.holding_members where user_id = uid;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_member');
  end if;
  if exists (select 1 from public.holding_messages where user_id = uid and created_at > now() - interval '10 seconds')
     or (select count(*) from public.holding_messages where user_id = uid and created_at > now() - interval '1 hour') >= 20 then
    return jsonb_build_object('ok', false, 'error', 'too_fast');
  end if;
  insert into public.holding_messages (holding_id, user_id, code) values (me.holding_id, uid, p_code);
  return jsonb_build_object('ok', true);
end;
$$;

-- 0.19.0: the data download also lists weekly rewards taken and messages written.
create or replace function public.cc_account_export()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  konto jsonb;
  anmeldungen jsonb;
  sitzungen jsonb;
begin
  if uid is null then
    raise exception 'not signed in';
  end if;

  select jsonb_build_object(
           'id', x ->> 'id',
           'email', x ->> 'email',
           'angelegt_am', x -> 'created_at',
           'letzte_anmeldung', x -> 'last_sign_in_at',
           'anbieter', x -> 'raw_app_meta_data',
           'daten_vom_anbieter', x -> 'raw_user_meta_data')
    into konto
    from (select to_jsonb(u) as x from auth.users u where u.id = uid) t;

  begin
    select coalesce(jsonb_agg(jsonb_build_object(
             'anbieter', x ->> 'provider',
             'daten_vom_anbieter', x -> 'identity_data',
             'angelegt_am', x -> 'created_at',
             'letzte_anmeldung', x -> 'last_sign_in_at')), '[]'::jsonb)
      into anmeldungen
      from (select to_jsonb(i) as x from auth.identities i where i.user_id = uid) t;
  exception when insufficient_privilege or undefined_table then
    anmeldungen := null;
  end;

  begin
    select coalesce(jsonb_agg(jsonb_build_object(
             'angelegt_am', x -> 'created_at',
             'zuletzt_genutzt', coalesce(x -> 'refreshed_at', x -> 'updated_at'),
             'geraet', x ->> 'user_agent',
             'ip_adresse', x ->> 'ip')), '[]'::jsonb)
      into sitzungen
      from (select to_jsonb(s) as x from auth.sessions s where s.user_id = uid) t;
  exception when insufficient_privilege or undefined_table then
    sitzungen := null;
  end;

  return jsonb_build_object(
    'hinweis', 'Alle Daten, die der Server von Cocoa Crown zu deinem Konto speichert. Der Spielstand auf deinem Gerät ist hier nicht enthalten; den exportierst du in den Einstellungen unter „Als Datei“.',
    'exportiert_am', now(),
    'konto', konto,
    'anmeldungen', anmeldungen,
    'sitzungen', sitzungen,
    'profil', (
      select jsonb_build_object('spielername', p.username, 'anbieter', p.provider, 'fortschritt_fuer_freunde', p.summary,
                                'schaufenster', p.showcase, 'angelegt_am', p.created_at, 'zuletzt_aktiv', p.updated_at)
      from public.profiles p where p.user_id = uid),
    'cloud_spielstand', (
      select jsonb_build_object('uebersicht', s.summary, 'gesichert_am', s.updated_at, 'daten', s.data)
      from public.saves s where s.user_id = uid),
    'freundschaften', coalesce((
      select jsonb_agg(jsonb_build_object(
               'mit', coalesce(p.username, '?'),
               'status', case f.status when 'accepted' then 'befreundet' else 'angefragt' end,
               'angefragt_von', case when f.requester = uid then 'dir' else 'der anderen Person' end,
               'seit', f.created_at) order by f.created_at)
      from public.friendships f
      left join public.profiles p on p.user_id = case when f.requester = uid then f.addressee else f.requester end
      where uid in (f.requester, f.addressee)), '[]'::jsonb),
    'geschenke_von_dir', coalesce((
      select jsonb_agg(jsonb_build_object('an', p.username, 'am', g.created_at, 'abgeholt', g.claimed_at is not null) order by g.created_at)
      from public.friend_gifts g join public.profiles p on p.user_id = g.recipient
      where g.sender = uid), '[]'::jsonb),
    'geschenke_an_dich', coalesce((
      select jsonb_agg(jsonb_build_object('von', p.username, 'am', g.created_at, 'abgeholt_am', g.claimed_at) order by g.created_at)
      from public.friend_gifts g join public.profiles p on p.user_id = g.sender
      where g.recipient = uid), '[]'::jsonb),
    'daumen_von_dir', coalesce((
      select jsonb_agg(jsonb_build_object('an', p.username, 'am', l.created_at) order by l.created_at)
      from public.friend_likes l join public.profiles p on p.user_id = l.owner
      where l.liker = uid), '[]'::jsonb),
    'daumen_an_dich', coalesce((
      select jsonb_agg(jsonb_build_object('von', p.username, 'am', l.created_at) order by l.created_at)
      from public.friend_likes l join public.profiles p on p.user_id = l.liker
      where l.owner = uid), '[]'::jsonb),
    'holding', (
      select jsonb_build_object('name', h.name, 'rolle', m.role, 'beigetreten_am', m.joined_at)
      from public.holding_members m join public.holdings h on h.id = m.holding_id
      where m.user_id = uid),
    'holding_einladungen_an_dich', coalesce((
      select jsonb_agg(jsonb_build_object('holding', h.name, 'von', coalesce(p.username, '?'), 'am', i.created_at) order by i.created_at)
      from public.holding_invites i join public.holdings h on h.id = i.holding_id
      left join public.profiles p on p.user_id = i.invited_by
      where i.user_id = uid), '[]'::jsonb),
    'holding_einladungen_von_dir', coalesce((
      select jsonb_agg(jsonb_build_object('holding', h.name, 'an', coalesce(p.username, '?'), 'am', i.created_at) order by i.created_at)
      from public.holding_invites i join public.holdings h on h.id = i.holding_id
      left join public.profiles p on p.user_id = i.user_id
      where i.invited_by = uid), '[]'::jsonb),
    'holding_wochenbelohnungen', coalesce((
      select jsonb_agg(jsonb_build_object('woche', c.week, 'medaille', case c.tier when 1 then 'Bronze' when 2 then 'Silber' else 'Gold' end,
                                          'abgeholt_am', c.claimed_at) order by c.week, c.tier)
      from public.holding_week_claims c where c.user_id = uid), '[]'::jsonb),
    'holding_nachrichten', coalesce((
      select jsonb_agg(jsonb_build_object('holding', h.name, 'nachricht_nr', m.code, 'am', m.created_at) order by m.created_at)
      from public.holding_messages m join public.holdings h on h.id = m.holding_id
      where m.user_id = uid), '[]'::jsonb),
    'holding_beitraege', coalesce((
      select jsonb_agg(jsonb_build_object('holding', h.name, 'kategorie', c.category, 'ressource', c.resource,
                                          'menge', c.amount, 'am', c.created_at) order by c.created_at)
      from public.holding_contributions c join public.holdings h on h.id = c.holding_id
      where c.user_id = uid), '[]'::jsonb)
  );
end;
$$;

revoke execute on function public.cc_week_start() from public, anon, authenticated;
revoke execute on function public.cc_week_resource(date) from public, anon, authenticated;
revoke execute on function public.cc_week_targets(text, int) from public, anon, authenticated;
revoke execute on function public.cc_holding_week() from public, anon;
revoke execute on function public.cc_week_contribute(text, int) from public, anon;
revoke execute on function public.cc_week_claim() from public, anon;
revoke execute on function public.cc_holding_say(int) from public, anon;
revoke execute on function public.cc_account_export() from public, anon;
grant execute on function public.cc_holding_week() to authenticated;
grant execute on function public.cc_week_contribute(text, int) to authenticated;
grant execute on function public.cc_week_claim() to authenticated;
grant execute on function public.cc_holding_say(int) to authenticated;
grant execute on function public.cc_account_export() to authenticated;
