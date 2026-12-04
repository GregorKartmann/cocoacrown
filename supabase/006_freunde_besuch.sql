-- Cocoa Crown 0.18.0: visit friends (Schaufenster), thumbs up, daily gifts.
-- Run once in the Supabase SQL editor (after 005_konto.sql).
--
-- A day is the German calendar day (Europe/Berlin). Gifts and thumbs are
-- kept for at most 7 days; every call of cc_social removes older ones.
-- Both hang on the player name (profiles), so deleting the name or the
-- account removes them.

-- What friends see when they visit: floors with level and manager, lift,
-- delivery vans, cities. Written by cc_social, read only by friends through
-- cc_friend_visit.
alter table public.profiles add column if not exists showcase jsonb
  check (showcase is null or octet_length(showcase::text) < 6000);

create table if not exists public.friend_gifts (
  id bigint generated always as identity primary key,
  sender uuid not null references public.profiles (user_id) on delete cascade,
  recipient uuid not null references public.profiles (user_id) on delete cascade,
  day date not null default ((now() at time zone 'Europe/Berlin')::date),
  created_at timestamptz not null default now(),
  claimed_at timestamptz,
  check (sender <> recipient),
  unique (sender, recipient, day)
);
create index if not exists friend_gifts_recipient_idx on public.friend_gifts (recipient, day);
create index if not exists friend_gifts_created_idx on public.friend_gifts (created_at);

create table if not exists public.friend_likes (
  liker uuid not null references public.profiles (user_id) on delete cascade,
  owner uuid not null references public.profiles (user_id) on delete cascade,
  day date not null default ((now() at time zone 'Europe/Berlin')::date),
  created_at timestamptz not null default now(),
  check (liker <> owner),
  primary key (liker, owner, day)
);
create index if not exists friend_likes_owner_idx on public.friend_likes (owner, day);
create index if not exists friend_likes_created_idx on public.friend_likes (created_at);

-- Only the functions below read and write these tables.
alter table public.friend_gifts enable row level security;
alter table public.friend_likes enable row level security;
revoke all on public.friend_gifts, public.friend_likes from anon, authenticated;

-- Today in Germany.
create or replace function public.cc_today()
returns date
language sql
stable
set search_path = ''
as $$
  select (now() at time zone 'Europe/Berlin')::date
$$;

-- True if the two players are friends (accepted).
create or replace function public.cc_are_friends(a uuid, b uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.friendships
    where least(requester, addressee) = least(a, b) and greatest(requester, addressee) = greatest(a, b) and status = 'accepted')
$$;

-- 0.18.0: cc_social also stores the Schaufenster and returns gifts and thumbs.
drop function if exists public.cc_social(jsonb);
create or replace function public.cc_social(p_summary jsonb default null, p_showcase jsonb default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  me public.profiles;
  prov text;
  meta jsonb;
  today date := public.cc_today();
begin
  if uid is null then
    raise exception 'not signed in';
  end if;
  delete from public.friend_gifts where created_at < now() - interval '7 days';
  delete from public.friend_likes where created_at < now() - interval '7 days';
  if p_summary is not null and octet_length(p_summary::text) < 4000 then
    update public.profiles set summary = p_summary, updated_at = now() where user_id = uid;
  end if;
  if p_showcase is not null and jsonb_typeof(p_showcase) = 'object' and octet_length(p_showcase::text) < 6000 then
    update public.profiles set showcase = p_showcase where user_id = uid;
  end if;
  select * into me from public.profiles where user_id = uid;
  if not found then
    select coalesce(raw_app_meta_data ->> 'provider', ''), coalesce(raw_user_meta_data, '{}'::jsonb)
      into prov, meta from auth.users where id = uid;
    return jsonb_build_object('me', null, 'provider', prov,
      'discord', case when prov = 'discord' then public.cc_discord_name(meta) end,
      'friends', '[]'::jsonb, 'incoming', '[]'::jsonb, 'outgoing', '[]'::jsonb);
  end if;
  return jsonb_build_object(
    'me', jsonb_build_object('username', me.username, 'provider', me.provider),
    'provider', me.provider,
    'friends', coalesce((
      select jsonb_agg(jsonb_build_object('user_id', p.user_id, 'username', p.username, 'provider', p.provider,
               'summary', p.summary, 'seen', p.updated_at, 'since', f.created_at) order by p.username)
      from public.friendships f
      join public.profiles p on p.user_id = case when f.requester = uid then f.addressee else f.requester end
      where uid in (f.requester, f.addressee) and f.status = 'accepted'), '[]'::jsonb),
    'incoming', coalesce((
      select jsonb_agg(jsonb_build_object('id', f.id, 'user_id', p.user_id, 'username', p.username, 'provider', p.provider, 'at', f.created_at) order by f.created_at)
      from public.friendships f join public.profiles p on p.user_id = f.requester
      where f.addressee = uid and f.status = 'pending'), '[]'::jsonb),
    'outgoing', coalesce((
      select jsonb_agg(jsonb_build_object('id', f.id, 'user_id', p.user_id, 'username', p.username, 'provider', p.provider, 'at', f.created_at) order by f.created_at)
      from public.friendships f join public.profiles p on p.user_id = f.addressee
      where f.requester = uid and f.status = 'pending'), '[]'::jsonb),
    'gifts', coalesce((
      select jsonb_agg(jsonb_build_object('from', p.username, 'at', g.created_at) order by g.created_at)
      from public.friend_gifts g join public.profiles p on p.user_id = g.sender
      where g.recipient = uid and g.claimed_at is null), '[]'::jsonb),
    'received_today', (select count(*) from public.friend_gifts where recipient = uid and day = today),
    'sent_today', coalesce((select jsonb_agg(recipient) from public.friend_gifts where sender = uid and day = today), '[]'::jsonb),
    'liked_today', coalesce((select jsonb_agg(owner) from public.friend_likes where liker = uid and day = today), '[]'::jsonb),
    'likes_today', coalesce((
      select jsonb_agg(jsonb_build_object('username', p.username, 'at', l.created_at) order by l.created_at)
      from public.friend_likes l join public.profiles p on p.user_id = l.liker
      where l.owner = uid and l.day = today), '[]'::jsonb)
  );
end;
$$;

-- A friend's Schaufenster. Visiting itself is not recorded.
create or replace function public.cc_friend_visit(p_user uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  p public.profiles;
  today date := public.cc_today();
begin
  if uid is null then
    raise exception 'not signed in';
  end if;
  if not public.cc_are_friends(uid, p_user) then
    return jsonb_build_object('ok', false, 'error', 'not_friend');
  end if;
  select * into p from public.profiles where user_id = p_user;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_friend');
  end if;
  return jsonb_build_object('ok', true,
    'username', p.username,
    'summary', p.summary,
    'showcase', p.showcase,
    'seen', p.updated_at,
    'liked', exists (select 1 from public.friend_likes where liker = uid and owner = p_user and day = today),
    'gifted', exists (select 1 from public.friend_gifts where sender = uid and recipient = p_user and day = today),
    'likes_today', (select count(*) from public.friend_likes where owner = p_user and day = today));
end;
$$;

-- One thumbs up per friend and day.
create or replace function public.cc_friend_like(p_user uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'not signed in';
  end if;
  if not public.cc_are_friends(uid, p_user) then
    return jsonb_build_object('ok', false, 'error', 'not_friend');
  end if;
  insert into public.friend_likes (liker, owner) values (uid, p_user) on conflict do nothing;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'already');
  end if;
  return jsonb_build_object('ok', true);
end;
$$;

-- One gift per friend and day; a player receives at most 10 gifts a day.
create or replace function public.cc_gift_send(p_user uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  today date := public.cc_today();
begin
  if uid is null then
    raise exception 'not signed in';
  end if;
  if not public.cc_are_friends(uid, p_user) then
    return jsonb_build_object('ok', false, 'error', 'not_friend');
  end if;
  -- serialises gifts to the same player, so the daily limit holds
  perform 1 from public.profiles where user_id = p_user for update;
  if exists (select 1 from public.friend_gifts where sender = uid and recipient = p_user and day = today) then
    return jsonb_build_object('ok', false, 'error', 'already');
  end if;
  if (select count(*) from public.friend_gifts where recipient = p_user and day = today) >= 10 then
    return jsonb_build_object('ok', false, 'error', 'full');
  end if;
  insert into public.friend_gifts (sender, recipient) values (uid, p_user);
  return jsonb_build_object('ok', true);
end;
$$;

-- Takes all waiting gifts; the game turns each into a boost in the player's stock.
create or replace function public.cc_gift_claim()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  senders jsonb;
begin
  if uid is null then
    raise exception 'not signed in';
  end if;
  with taken as (
    update public.friend_gifts set claimed_at = now()
    where recipient = uid and claimed_at is null
    returning sender
  )
  select coalesce(jsonb_agg(p.username order by p.username), '[]'::jsonb) into senders
    from taken t join public.profiles p on p.user_id = t.sender;
  return jsonb_build_object('ok', true, 'count', jsonb_array_length(senders), 'from', senders);
end;
$$;

-- 0.18.0: the data download also lists Schaufenster, gifts and thumbs.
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
    'holding_beitraege', coalesce((
      select jsonb_agg(jsonb_build_object('holding', h.name, 'kategorie', c.category, 'ressource', c.resource,
                                          'menge', c.amount, 'am', c.created_at) order by c.created_at)
      from public.holding_contributions c join public.holdings h on h.id = c.holding_id
      where c.user_id = uid), '[]'::jsonb)
  );
end;
$$;

revoke execute on function public.cc_today() from public, anon, authenticated;
revoke execute on function public.cc_are_friends(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.cc_social(jsonb, jsonb) from public, anon;
revoke execute on function public.cc_friend_visit(uuid) from public, anon;
revoke execute on function public.cc_friend_like(uuid) from public, anon;
revoke execute on function public.cc_gift_send(uuid) from public, anon;
revoke execute on function public.cc_gift_claim() from public, anon;
revoke execute on function public.cc_account_export() from public, anon;
grant execute on function public.cc_social(jsonb, jsonb) to authenticated;
grant execute on function public.cc_friend_visit(uuid) to authenticated;
grant execute on function public.cc_friend_like(uuid) to authenticated;
grant execute on function public.cc_gift_send(uuid) to authenticated;
grant execute on function public.cc_gift_claim() to authenticated;
grant execute on function public.cc_account_export() to authenticated;
