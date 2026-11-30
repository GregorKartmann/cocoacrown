-- Cocoa Crown 0.14.0: player names and friends.
-- Run once in the Supabase SQL editor (after 001_saves.sql).
--
-- Tables can only be read for the caller's own rows. Everything else
-- (searching a name, friend requests, the friends list) goes through the
-- functions below, which run with the owner's rights and check auth.uid().

create table public.profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  username text not null check (username ~ '^[a-z0-9_.]{2,32}$'),
  provider text not null default '',
  summary jsonb not null default '{}'::jsonb check (octet_length(summary::text) < 4000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index profiles_username_key on public.profiles (username);
alter table public.profiles enable row level security;
create policy "Eigenes Profil lesen" on public.profiles
  for select to authenticated using ((select auth.uid()) = user_id);

create table public.friendships (
  id bigint generated always as identity primary key,
  requester uuid not null references auth.users (id) on delete cascade,
  addressee uuid not null references auth.users (id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted')),
  created_at timestamptz not null default now(),
  check (requester <> addressee)
);
create unique index friendships_pair_key on public.friendships (least(requester, addressee), greatest(requester, addressee));
create index friendships_addressee_idx on public.friendships (addressee);
alter table public.friendships enable row level security;
create policy "Eigene Freundschaften lesen" on public.friendships
  for select to authenticated using ((select auth.uid()) in (requester, addressee));

grant select on public.profiles, public.friendships to authenticated;

-- Discord username from the sign-in data: Supabase stores it as full_name
-- and as name = "username#discriminator".
create or replace function public.cc_discord_name(meta jsonb)
returns text
language sql
immutable
set search_path = ''
as $$
  select n from (
    select lower(coalesce(meta ->> 'full_name', '')) as n, 1 as o
    union all
    select lower(split_part(coalesce(meta ->> 'name', ''), '#', 1)), 2
  ) c
  where n ~ '^[a-z0-9_.]{2,32}$'
  order by o
  limit 1
$$;

-- Sets the caller's player name. Discord accounts always get their Discord
-- name (p_name is ignored), unless another player already has it; then they
-- choose like everyone else. Google accounts choose 3 to 20 characters.
create or replace function public.cc_claim_name(p_name text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  prov text;
  meta jsonb;
  dname text;
  wanted text;
  locked boolean := false;
begin
  if uid is null then
    raise exception 'not signed in';
  end if;
  select coalesce(raw_app_meta_data ->> 'provider', ''), coalesce(raw_user_meta_data, '{}'::jsonb)
    into prov, meta from auth.users where id = uid;
  if prov = 'discord' then
    dname := public.cc_discord_name(meta);
  end if;
  if dname is not null and not exists (select 1 from public.profiles where username = dname and user_id <> uid) then
    wanted := dname;
    locked := true;
  else
    wanted := lower(trim(coalesce(p_name, '')));
    if wanted = '' then
      return jsonb_build_object('ok', false, 'error', case when dname is not null then 'discord_taken' else 'missing' end, 'discord', dname);
    end if;
    if wanted !~ '^[a-z0-9_.]{3,20}$' then
      return jsonb_build_object('ok', false, 'error', 'invalid');
    end if;
    if exists (select 1 from public.profiles where username = wanted and user_id <> uid) then
      return jsonb_build_object('ok', false, 'error', 'taken');
    end if;
  end if;
  insert into public.profiles (user_id, username, provider)
    values (uid, wanted, prov)
    on conflict (user_id) do update set username = excluded.username, provider = excluded.provider, updated_at = now();
  return jsonb_build_object('ok', true, 'username', wanted, 'provider', prov, 'locked', locked);
exception
  when unique_violation then
    return jsonb_build_object('ok', false, 'error', 'taken');
end;
$$;

-- Friend request by player name (Discord name for Discord players). If the
-- other player already asked the caller, the friendship is accepted instead.
create or replace function public.cc_friend_request(p_username text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  target uuid;
  existing public.friendships;
begin
  if uid is null then
    raise exception 'not signed in';
  end if;
  if not exists (select 1 from public.profiles where user_id = uid) then
    return jsonb_build_object('ok', false, 'error', 'no_profile');
  end if;
  select user_id into target from public.profiles where username = lower(trim(coalesce(p_username, '')));
  if target is null then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  if target = uid then
    return jsonb_build_object('ok', false, 'error', 'self');
  end if;
  select * into existing from public.friendships
    where least(requester, addressee) = least(uid, target) and greatest(requester, addressee) = greatest(uid, target);
  if found then
    if existing.status = 'accepted' then
      return jsonb_build_object('ok', false, 'error', 'already_friends');
    end if;
    if existing.requester = uid then
      return jsonb_build_object('ok', false, 'error', 'already_sent');
    end if;
    update public.friendships set status = 'accepted' where id = existing.id;
    return jsonb_build_object('ok', true, 'accepted', true);
  end if;
  if (select count(*) from public.friendships where requester = uid and status = 'pending') >= 20 then
    return jsonb_build_object('ok', false, 'error', 'too_many_pending');
  end if;
  if (select count(*) from public.friendships where uid in (requester, addressee) and status = 'accepted') >= 200 then
    return jsonb_build_object('ok', false, 'error', 'too_many_friends');
  end if;
  insert into public.friendships (requester, addressee) values (uid, target);
  return jsonb_build_object('ok', true, 'accepted', false);
end;
$$;

-- Accept or decline a request addressed to the caller.
create or replace function public.cc_friend_answer(p_id bigint, p_accept boolean)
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
  if p_accept then
    update public.friendships set status = 'accepted' where id = p_id and addressee = uid and status = 'pending';
  else
    delete from public.friendships where id = p_id and addressee = uid and status = 'pending';
  end if;
  return jsonb_build_object('ok', found);
end;
$$;

-- Ends a friendship or withdraws a request, from either side.
create or replace function public.cc_friend_remove(p_user uuid)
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
  delete from public.friendships
    where least(requester, addressee) = least(uid, p_user) and greatest(requester, addressee) = greatest(uid, p_user);
  return jsonb_build_object('ok', found);
end;
$$;

-- Everything the friends screen shows. Also stores the caller's progress
-- summary (what friends see) and with it the time of last activity.
create or replace function public.cc_social(p_summary jsonb default null)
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
begin
  if uid is null then
    raise exception 'not signed in';
  end if;
  if p_summary is not null and octet_length(p_summary::text) < 4000 then
    update public.profiles set summary = p_summary, updated_at = now() where user_id = uid;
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
      where f.requester = uid and f.status = 'pending'), '[]'::jsonb)
  );
end;
$$;

-- Removes the caller's player name and all friendships.
create or replace function public.cc_profile_delete()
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
  delete from public.friendships where uid in (requester, addressee);
  delete from public.profiles where user_id = uid;
  return jsonb_build_object('ok', true);
end;
$$;

revoke execute on function public.cc_discord_name(jsonb) from public, anon, authenticated;
revoke execute on function public.cc_claim_name(text) from public, anon;
revoke execute on function public.cc_friend_request(text) from public, anon;
revoke execute on function public.cc_friend_answer(bigint, boolean) from public, anon;
revoke execute on function public.cc_friend_remove(uuid) from public, anon;
revoke execute on function public.cc_social(jsonb) from public, anon;
revoke execute on function public.cc_profile_delete() from public, anon;
grant execute on function public.cc_claim_name(text) to authenticated;
grant execute on function public.cc_friend_request(text) to authenticated;
grant execute on function public.cc_friend_answer(bigint, boolean) to authenticated;
grant execute on function public.cc_friend_remove(uuid) to authenticated;
grant execute on function public.cc_social(jsonb) to authenticated;
grant execute on function public.cc_profile_delete() to authenticated;
