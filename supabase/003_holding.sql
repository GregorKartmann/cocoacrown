-- Cocoa Crown 0.15.0: holdings (player groups) with roles.
-- Run once in the Supabase SQL editor (after 002_freunde.sql).
--
-- A player is in at most one holding. Founder ("gruender") leads, up to three
-- deputies ("vize") help, everyone else is a member ("mitglied"). Only friends
-- of a founder or deputy can be invited; at most 15 members per holding.

create table public.holdings (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 3 and 24 and name ~ '^[A-Za-zÄÖÜäöüß0-9][A-Za-zÄÖÜäöüß0-9 .&''-]*$'),
  created_at timestamptz not null default now()
);
create unique index holdings_name_key on public.holdings (lower(name));

create table public.holding_members (
  user_id uuid primary key references auth.users (id) on delete cascade,
  holding_id uuid not null references public.holdings (id) on delete cascade,
  role text not null default 'mitglied' check (role in ('gruender', 'vize', 'mitglied')),
  joined_at timestamptz not null default now()
);
create index holding_members_holding_idx on public.holding_members (holding_id);

create table public.holding_invites (
  holding_id uuid not null references public.holdings (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  invited_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (holding_id, user_id)
);
create index holding_invites_user_idx on public.holding_invites (user_id);

alter table public.holdings enable row level security;
alter table public.holding_members enable row level security;
alter table public.holding_invites enable row level security;
create policy "Eigene Mitgliedschaft lesen" on public.holding_members
  for select to authenticated using ((select auth.uid()) = user_id);
grant select on public.holding_members to authenticated;

-- Normalises a holding name: trimmed, single spaces.
create or replace function public.cc_holding_name(p_name text)
returns text
language sql
immutable
set search_path = ''
as $$
  select regexp_replace(trim(coalesce(p_name, '')), '\s+', ' ', 'g')
$$;

-- Removes a player from their holding. A leaving founder hands over to the
-- longest-serving deputy, else to the longest-serving member; the last one
-- out dissolves the holding. Returns the new founder's name, if any.
create or replace function public.cc_holding_remove_member(p_user uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  m public.holding_members;
  heir uuid;
  heir_name text;
begin
  select * into m from public.holding_members where user_id = p_user;
  if not found then
    return null;
  end if;
  perform 1 from public.holdings where id = m.holding_id for update;
  delete from public.holding_members where user_id = p_user;
  if m.role = 'gruender' then
    select user_id into heir from public.holding_members
      where holding_id = m.holding_id
      order by case role when 'vize' then 0 else 1 end, joined_at
      limit 1;
    if heir is null then
      delete from public.holdings where id = m.holding_id;
      return null;
    end if;
    update public.holding_members set role = 'gruender' where user_id = heir;
    select username into heir_name from public.profiles where user_id = heir;
    return heir_name;
  end if;
  return null;
end;
$$;

create or replace function public.cc_holding_found(p_name text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  n text := public.cc_holding_name(p_name);
  hid uuid;
begin
  if uid is null then
    raise exception 'not signed in';
  end if;
  if not exists (select 1 from public.profiles where user_id = uid) then
    return jsonb_build_object('ok', false, 'error', 'no_profile');
  end if;
  if exists (select 1 from public.holding_members where user_id = uid) then
    return jsonb_build_object('ok', false, 'error', 'in_holding');
  end if;
  if char_length(n) not between 3 and 24 or n !~ '^[A-Za-zÄÖÜäöüß0-9][A-Za-zÄÖÜäöüß0-9 .&''-]*$' then
    return jsonb_build_object('ok', false, 'error', 'invalid');
  end if;
  if exists (select 1 from public.holdings where lower(name) = lower(n)) then
    return jsonb_build_object('ok', false, 'error', 'taken');
  end if;
  insert into public.holdings (name) values (n) returning id into hid;
  insert into public.holding_members (user_id, holding_id, role) values (uid, hid, 'gruender');
  delete from public.holding_invites where user_id = uid;
  return jsonb_build_object('ok', true, 'id', hid, 'name', n);
exception
  when unique_violation then
    return jsonb_build_object('ok', false, 'error', 'taken');
end;
$$;

create or replace function public.cc_holding_rename(p_name text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  me public.holding_members;
  n text := public.cc_holding_name(p_name);
begin
  if uid is null then
    raise exception 'not signed in';
  end if;
  select * into me from public.holding_members where user_id = uid;
  if not found or me.role <> 'gruender' then
    return jsonb_build_object('ok', false, 'error', 'not_allowed');
  end if;
  if char_length(n) not between 3 and 24 or n !~ '^[A-Za-zÄÖÜäöüß0-9][A-Za-zÄÖÜäöüß0-9 .&''-]*$' then
    return jsonb_build_object('ok', false, 'error', 'invalid');
  end if;
  if exists (select 1 from public.holdings where lower(name) = lower(n) and id <> me.holding_id) then
    return jsonb_build_object('ok', false, 'error', 'taken');
  end if;
  update public.holdings set name = n where id = me.holding_id;
  return jsonb_build_object('ok', true, 'name', n);
exception
  when unique_violation then
    return jsonb_build_object('ok', false, 'error', 'taken');
end;
$$;

-- Founder or deputy invites one of their friends.
create or replace function public.cc_holding_invite(p_user uuid)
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
  select * into me from public.holding_members where user_id = uid;
  if not found or me.role not in ('gruender', 'vize') then
    return jsonb_build_object('ok', false, 'error', 'not_allowed');
  end if;
  if not exists (select 1 from public.friendships
      where status = 'accepted' and least(requester, addressee) = least(uid, p_user) and greatest(requester, addressee) = greatest(uid, p_user)) then
    return jsonb_build_object('ok', false, 'error', 'not_friend');
  end if;
  if exists (select 1 from public.holding_members where user_id = p_user) then
    return jsonb_build_object('ok', false, 'error', 'in_holding');
  end if;
  if exists (select 1 from public.holding_invites where holding_id = me.holding_id and user_id = p_user) then
    return jsonb_build_object('ok', false, 'error', 'already_invited');
  end if;
  if (select count(*) from public.holding_members where holding_id = me.holding_id) >= 15 then
    return jsonb_build_object('ok', false, 'error', 'full');
  end if;
  if (select count(*) from public.holding_invites where holding_id = me.holding_id) >= 15 then
    return jsonb_build_object('ok', false, 'error', 'too_many_invites');
  end if;
  insert into public.holding_invites (holding_id, user_id, invited_by) values (me.holding_id, p_user, uid);
  return jsonb_build_object('ok', true);
end;
$$;

-- Founder or deputy withdraws an invitation.
create or replace function public.cc_holding_withdraw(p_user uuid)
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
  select * into me from public.holding_members where user_id = uid;
  if not found or me.role not in ('gruender', 'vize') then
    return jsonb_build_object('ok', false, 'error', 'not_allowed');
  end if;
  delete from public.holding_invites where holding_id = me.holding_id and user_id = p_user;
  return jsonb_build_object('ok', found);
end;
$$;

-- The invited player accepts or declines.
create or replace function public.cc_holding_answer(p_holding uuid, p_accept boolean)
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
  if not exists (select 1 from public.holding_invites where holding_id = p_holding and user_id = uid) then
    return jsonb_build_object('ok', false, 'error', 'no_invite');
  end if;
  if not p_accept then
    delete from public.holding_invites where holding_id = p_holding and user_id = uid;
    return jsonb_build_object('ok', true);
  end if;
  if exists (select 1 from public.holding_members where user_id = uid) then
    return jsonb_build_object('ok', false, 'error', 'in_holding');
  end if;
  perform 1 from public.holdings where id = p_holding for update;
  if (select count(*) from public.holding_members where holding_id = p_holding) >= 15 then
    return jsonb_build_object('ok', false, 'error', 'full');
  end if;
  insert into public.holding_members (user_id, holding_id, role) values (uid, p_holding, 'mitglied');
  delete from public.holding_invites where user_id = uid;
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.cc_holding_leave()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  heir text;
begin
  if uid is null then
    raise exception 'not signed in';
  end if;
  if not exists (select 1 from public.holding_members where user_id = uid) then
    return jsonb_build_object('ok', false, 'error', 'not_member');
  end if;
  heir := public.cc_holding_remove_member(uid);
  return jsonb_build_object('ok', true, 'heir', heir);
end;
$$;

-- Founder removes anyone, a deputy removes plain members.
create or replace function public.cc_holding_kick(p_user uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  me public.holding_members;
  them public.holding_members;
begin
  if uid is null then
    raise exception 'not signed in';
  end if;
  select * into me from public.holding_members where user_id = uid;
  select * into them from public.holding_members where user_id = p_user;
  if me.user_id is null or them.user_id is null or me.holding_id <> them.holding_id or p_user = uid
     or not (me.role = 'gruender' or (me.role = 'vize' and them.role = 'mitglied')) then
    return jsonb_build_object('ok', false, 'error', 'not_allowed');
  end if;
  delete from public.holding_members where user_id = p_user;
  return jsonb_build_object('ok', true);
end;
$$;

-- Founder makes a member deputy (at most three) or back to member.
create or replace function public.cc_holding_role(p_user uuid, p_role text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  me public.holding_members;
  them public.holding_members;
begin
  if uid is null then
    raise exception 'not signed in';
  end if;
  select * into me from public.holding_members where user_id = uid;
  select * into them from public.holding_members where user_id = p_user;
  if me.user_id is null or them.user_id is null or me.holding_id <> them.holding_id or me.role <> 'gruender'
     or p_user = uid or p_role not in ('vize', 'mitglied') then
    return jsonb_build_object('ok', false, 'error', 'not_allowed');
  end if;
  if p_role = 'vize' and them.role <> 'vize'
     and (select count(*) from public.holding_members where holding_id = me.holding_id and role = 'vize') >= 3 then
    return jsonb_build_object('ok', false, 'error', 'too_many_vize');
  end if;
  update public.holding_members set role = p_role where user_id = p_user;
  return jsonb_build_object('ok', true);
end;
$$;

-- Founder hands the lead to another member and becomes deputy.
create or replace function public.cc_holding_transfer(p_user uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  me public.holding_members;
  them public.holding_members;
begin
  if uid is null then
    raise exception 'not signed in';
  end if;
  select * into me from public.holding_members where user_id = uid;
  select * into them from public.holding_members where user_id = p_user;
  if me.user_id is null or them.user_id is null or me.holding_id <> them.holding_id or me.role <> 'gruender' or p_user = uid then
    return jsonb_build_object('ok', false, 'error', 'not_allowed');
  end if;
  update public.holding_members set role = 'gruender' where user_id = p_user;
  update public.holding_members set role = 'vize' where user_id = uid;
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.cc_holding_disband()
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
  select * into me from public.holding_members where user_id = uid;
  if not found or me.role <> 'gruender' then
    return jsonb_build_object('ok', false, 'error', 'not_allowed');
  end if;
  delete from public.holdings where id = me.holding_id;
  return jsonb_build_object('ok', true);
end;
$$;

-- Everything the holding screen shows.
create or replace function public.cc_holding()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  me public.holding_members;
  h public.holdings;
  invites_for_me jsonb;
begin
  if uid is null then
    raise exception 'not signed in';
  end if;
  invites_for_me := coalesce((
    select jsonb_agg(jsonb_build_object('holding_id', i.holding_id, 'name', ho.name,
             'members', (select count(*) from public.holding_members x where x.holding_id = i.holding_id),
             'by', (select username from public.profiles where user_id = i.invited_by), 'at', i.created_at) order by i.created_at)
    from public.holding_invites i join public.holdings ho on ho.id = i.holding_id
    where i.user_id = uid), '[]'::jsonb);
  select * into me from public.holding_members where user_id = uid;
  if not found then
    return jsonb_build_object('holding', null, 'invites', invites_for_me);
  end if;
  -- a holding whose founder's account was deleted gets a new one
  if not exists (select 1 from public.holding_members where holding_id = me.holding_id and role = 'gruender') then
    update public.holding_members set role = 'gruender'
      where user_id = (select user_id from public.holding_members where holding_id = me.holding_id
                        order by case role when 'vize' then 0 else 1 end, joined_at limit 1);
    select * into me from public.holding_members where user_id = uid;
  end if;
  select * into h from public.holdings where id = me.holding_id;
  return jsonb_build_object(
    'holding', jsonb_build_object(
      'id', h.id, 'name', h.name, 'created_at', h.created_at, 'role', me.role,
      'members', coalesce((
        select jsonb_agg(jsonb_build_object('user_id', m.user_id, 'username', coalesce(p.username, '?'), 'provider', coalesce(p.provider, ''),
                 'role', m.role, 'joined_at', m.joined_at, 'summary', coalesce(p.summary, '{}'::jsonb), 'seen', p.updated_at)
                 order by case m.role when 'gruender' then 0 when 'vize' then 1 else 2 end, m.joined_at)
        from public.holding_members m left join public.profiles p on p.user_id = m.user_id
        where m.holding_id = h.id), '[]'::jsonb),
      'invited', coalesce((
        select jsonb_agg(jsonb_build_object('user_id', i.user_id, 'username', coalesce(p.username, '?'), 'at', i.created_at) order by i.created_at)
        from public.holding_invites i left join public.profiles p on p.user_id = i.user_id
        where i.holding_id = h.id), '[]'::jsonb),
      'invitable', case when me.role in ('gruender', 'vize') then coalesce((
        select jsonb_agg(jsonb_build_object('user_id', p.user_id, 'username', p.username) order by p.username)
        from public.friendships f
        join public.profiles p on p.user_id = case when f.requester = uid then f.addressee else f.requester end
        where uid in (f.requester, f.addressee) and f.status = 'accepted'
          and not exists (select 1 from public.holding_members x where x.user_id = p.user_id)
          and not exists (select 1 from public.holding_invites x where x.user_id = p.user_id and x.holding_id = h.id)), '[]'::jsonb)
        else '[]'::jsonb end
    ),
    'invites', invites_for_me);
end;
$$;

-- Deleting the player name now also leaves the holding.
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
  perform public.cc_holding_remove_member(uid);
  delete from public.holding_invites where user_id = uid;
  delete from public.friendships where uid in (requester, addressee);
  delete from public.profiles where user_id = uid;
  return jsonb_build_object('ok', true);
end;
$$;

revoke execute on function public.cc_holding_name(text) from public, anon, authenticated;
revoke execute on function public.cc_holding_remove_member(uuid) from public, anon, authenticated;
revoke execute on function public.cc_holding_found(text) from public, anon;
revoke execute on function public.cc_holding_rename(text) from public, anon;
revoke execute on function public.cc_holding_invite(uuid) from public, anon;
revoke execute on function public.cc_holding_withdraw(uuid) from public, anon;
revoke execute on function public.cc_holding_answer(uuid, boolean) from public, anon;
revoke execute on function public.cc_holding_leave() from public, anon;
revoke execute on function public.cc_holding_kick(uuid) from public, anon;
revoke execute on function public.cc_holding_role(uuid, text) from public, anon;
revoke execute on function public.cc_holding_transfer(uuid) from public, anon;
revoke execute on function public.cc_holding_disband() from public, anon;
revoke execute on function public.cc_holding() from public, anon;
revoke execute on function public.cc_profile_delete() from public, anon;
grant execute on function public.cc_holding_found(text) to authenticated;
grant execute on function public.cc_holding_rename(text) to authenticated;
grant execute on function public.cc_holding_invite(uuid) to authenticated;
grant execute on function public.cc_holding_withdraw(uuid) to authenticated;
grant execute on function public.cc_holding_answer(uuid, boolean) to authenticated;
grant execute on function public.cc_holding_leave() to authenticated;
grant execute on function public.cc_holding_kick(uuid) to authenticated;
grant execute on function public.cc_holding_role(uuid, text) to authenticated;
grant execute on function public.cc_holding_transfer(uuid) to authenticated;
grant execute on function public.cc_holding_disband() to authenticated;
grant execute on function public.cc_holding() to authenticated;
grant execute on function public.cc_profile_delete() to authenticated;
