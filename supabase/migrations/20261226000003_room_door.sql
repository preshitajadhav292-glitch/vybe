-- The room door: removing someone cuts their live connection, and invite links can be cancelled, expire and can't be guessed.

-- ───────────── Live channel ─────────────
-- Realtime checks who may listen when they join a channel, then trusts them until their sign-in token renews (up to an
-- hour). So when someone is removed the room moves to a new channel, which only people still in the room can join.
alter table public.listening_rooms add column live_epoch int not null default 0;

create function private.room_topic(room uuid) returns text language sql stable security definer set search_path = '' as $$
  select 'room:' || id || ':' || live_epoch from public.listening_rooms where id = room;
$$;

create or replace function private.emit_change() returns trigger language plpgsql security definer set search_path = '' as $$
declare r jsonb := to_jsonb(coalesce(new, old)); topic text; rid uuid; cid uuid;
begin
  case tg_table_name
    when 'listening_rooms' then rid := (r ->> 'id')::uuid;
    when 'room_participants', 'room_queue' then rid := (r ->> 'room_id')::uuid;
    when 'messages' then rid := (r ->> 'room_id')::uuid; cid := (r ->> 'conversation_id')::uuid;
    when 'message_reactions' then
      select room_id, conversation_id into rid, cid from public.messages where id = (r ->> 'message_id')::uuid;
    when 'notifications' then topic := 'user:' || (r ->> 'user_id');
  end case;
  topic := coalesce(topic, private.room_topic(rid), 'dm:' || cid);
  if topic is not null then perform private.emit(topic, tg_table_name, tg_op, r); end if;
  return null;
end $$;

create or replace function private.can_use_topic(topic text) returns boolean language plpgsql stable security definer set search_path = '' as $$
declare kind text := split_part(topic, ':', 1); id uuid;
begin
  begin id := split_part(topic, ':', 2)::uuid; exception when others then return false; end;
  return case kind
    when 'room' then private.room_role(id) is not null and topic = private.room_topic(id)
    when 'dm' then private.in_conversation(id)
    when 'user' then id = (select auth.uid())
    else false end;
end $$;
create or replace function private.is_muted(topic text) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.room_participants p where p.room_id::text = split_part(topic, ':', 2) and split_part(topic, ':', 1) = 'room'
    and p.user_id = (select auth.uid()) and p.muted);
$$;

-- Leaving a private room moves it too, or someone could leave, keep listening and no longer be there to remove.
-- This runs after the "emit" trigger, so the news that someone left still reaches everyone on the old channel.
create or replace function private.on_participant() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.listening_rooms set member_count = (select count(*) from public.room_participants where room_id = coalesce(new.room_id, old.room_id)), last_active_at = now(),
      live_epoch = live_epoch + case when tg_op = 'DELETE' and is_private then 1 else 0 end
    where id = coalesce(new.room_id, old.room_id);
  return null;
end $$;
create function private.on_room_private() returns trigger language plpgsql set search_path = '' as $$
begin new.live_epoch := new.live_epoch + 1; return new; end $$;
create trigger on_room_private before update on public.listening_rooms for each row
  when (new.is_private and not old.is_private) execute function private.on_room_private();

-- ───────────── Invites ─────────────
alter table public.room_invites add column expires_at timestamptz not null default now() + interval '7 days';

-- Wrong codes, so that guessing stops after ten different ones in ten minutes.
create table private.invite_tries (
  user_id uuid not null references public.profiles on delete cascade, code text not null, at timestamptz not null default now(),
  primary key (user_id, code)
);
create function private.check_invite_tries(me uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  if (select count(*) from private.invite_tries where user_id = me and at > now() - interval '10 minutes') >= 10 then
    raise exception 'Too many wrong invite codes. Try again in 10 minutes.' using errcode = 'P0429'; end if;
end $$;
create function private.wrong_invite(me uuid, p_code text) returns void language plpgsql security definer set search_path = '' as $$
begin
  delete from private.invite_tries where user_id = me and at < now() - interval '10 minutes';
  insert into private.invite_tries (user_id, code) values (me, left(upper(p_code), 40)) on conflict (user_id, code) do update set at = now();
end $$;

drop function public.room_by_invite(text);
create function public.room_by_invite(p_code text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare me uuid := private.require_user(); found_room jsonb;
begin
  perform private.check_invite_tries(me);
  select jsonb_build_object('id', r.id, 'title', r.title, 'description', r.description, 'hue', r.hue, 'member_count', r.member_count, 'host', p.display_name) into found_room
    from public.room_invites i join public.listening_rooms r on r.id = i.room_id join public.profiles p on p.id = r.host_id
    where i.code = upper(p_code) and i.expires_at > now() and r.ended_at is null;
  if found_room is null then perform private.wrong_invite(me, p_code); end if;
  return found_room;
end $$;

-- Returns false when a private room needs a working invite. Raising instead would undo the count of wrong codes.
drop function public.join_room(uuid, text);
create function public.join_room(p_room uuid, p_code text default null) returns boolean language plpgsql security definer set search_path = '' as $$
declare me uuid := private.require_user(); r public.listening_rooms;
begin
  select * into r from public.listening_rooms where id = p_room and ended_at is null;
  if r.id is null then raise exception 'This room has ended.' using errcode = 'P0404'; end if;
  if exists (select 1 from public.room_bans where room_id = p_room and user_id = me) or private.is_blocked(r.host_id, me) then
    raise exception 'You can''t join this room.' using errcode = 'P0403'; end if;
  if r.is_private and r.host_id <> me and private.room_role(p_room) is null then
    if p_code is null then return false; end if;
    perform private.check_invite_tries(me);
    if not exists (select 1 from public.room_invites where room_id = p_room and code = upper(p_code) and expires_at > now()) then
      perform private.wrong_invite(me, p_code); return false; end if;
  end if;
  insert into public.room_participants (room_id, user_id, role) values (p_room, me, case when r.host_id = me then 'host' else 'listener' end::public.room_role)
    on conflict (room_id, user_id) do update set last_seen_at = now();
  return true;
end $$;

create function private.renew_invite(p_room uuid) returns text language sql security definer set search_path = '' as $$
  update public.room_invites set code = private.new_code(), created_at = now(), expires_at = now() + interval '7 days' where room_id = p_room returning code;
$$;
create function public.reset_room_invite(p_room uuid) returns text language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(private.room_role(p_room), 'listener') = 'listener' then
    raise exception 'Only the host and moderators can make a new invite link.' using errcode = 'P0403'; end if;
  return private.renew_invite(p_room);
end $$;

create or replace function public.invite_to_room(p_room uuid, p_user uuid) returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := private.require_user(); my_role public.room_role := private.room_role(p_room); v_code text;
begin
  if my_role is null then raise exception 'Join the room first.' using errcode = 'P0403'; end if;
  if (select count(*) from public.notifications where actor_id = me and type = 'room_invite' and created_at > now() - interval '10 minutes') >= 30 then
    raise exception 'You''re doing that too fast. Try again in a moment.' using errcode = 'P0429'; end if;
  select code into v_code from public.room_invites where room_id = p_room and expires_at > now();
  if v_code is null then
    if my_role = 'listener' then raise exception 'The invite link has expired. Ask the host for a new one.' using errcode = 'P0403'; end if;
    v_code := private.renew_invite(p_room);
  end if;
  -- Asking the same person again within ten minutes does nothing, unless the earlier invite has been cancelled.
  if exists (select 1 from public.notifications where user_id = p_user and actor_id = me and type = 'room_invite' and data ->> 'code' = v_code and created_at > now() - interval '10 minutes') then return; end if;
  perform private.notify(p_user, me, 'room_invite', (select jsonb_build_object('room_id', id, 'title', title, 'code', v_code) from public.listening_rooms where id = p_room));
end $$;

create or replace function public.room_moderate(p_room uuid, p_user uuid, p_action text) returns void language plpgsql security definer set search_path = '' as $$
declare mine public.room_role := private.room_role(p_room); theirs public.room_role;
begin
  select role into theirs from public.room_participants where room_id = p_room and user_id = p_user;
  if mine is null or mine = 'listener' or theirs is null or theirs = 'host' or (mine = 'moderator' and theirs = 'moderator') then
    raise exception 'You don''t have permission to do that.' using errcode = 'P0403'; end if;
  if p_action in ('promote', 'demote') and mine <> 'host' then raise exception 'Only the host can change roles.' using errcode = 'P0403'; end if;
  case p_action
    when 'mute' then update public.room_participants set muted = true where room_id = p_room and user_id = p_user;
    when 'unmute' then update public.room_participants set muted = false where room_id = p_room and user_id = p_user;
    when 'promote' then update public.room_participants set role = 'moderator' where room_id = p_room and user_id = p_user;
    when 'demote' then update public.room_participants set role = 'listener' where room_id = p_room and user_id = p_user;
    when 'remove' then
      insert into public.room_bans values (p_room, p_user) on conflict do nothing;
      delete from public.room_participants where room_id = p_room and user_id = p_user;
      update public.listening_rooms set live_epoch = live_epoch + 1 where id = p_room;
    else raise exception 'Unknown action';
  end case;
end $$;

revoke execute on function public.room_by_invite(text), public.join_room(uuid, text), public.reset_room_invite(uuid) from public, anon;
grant execute on function public.room_by_invite(text), public.join_room(uuid, text), public.reset_room_invite(uuid) to authenticated, service_role;
revoke execute on function private.room_topic(uuid), private.on_room_private(), private.check_invite_tries(uuid), private.wrong_invite(uuid, text), private.renew_invite(uuid) from public, anon, authenticated;
