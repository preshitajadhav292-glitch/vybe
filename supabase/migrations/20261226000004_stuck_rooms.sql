-- Rooms keep working when the host's browser goes away, and close once everyone has gone.
-- Every open browser calls room_heartbeat about every 30 seconds, or once a minute from a background tab.

create index participants_seen_idx on public.room_participants (room_id, last_seen_at);

-- Gives the room to someone who is still there. Afterwards the old host is a moderator, so they still have the controls if they come back.
create function private.replace_missing_host(p_room uuid) returns void language plpgsql security definer set search_path = '' as $$
declare r public.listening_rooms; heir uuid;
begin
  -- The lock stops two heartbeats from choosing two different hosts.
  select * into r from public.listening_rooms where id = p_room and ended_at is null for no key update;
  if r.id is null or exists (select 1 from public.room_participants where room_id = p_room and user_id = r.host_id and last_seen_at > now() - interval '2 minutes') then return; end if;
  select user_id into heir from public.room_participants where room_id = p_room and user_id <> r.host_id and last_seen_at > now() - interval '2 minutes' order by role, joined_at limit 1;
  if heir is null then return; end if;
  update public.room_participants set role = 'moderator' where room_id = p_room and user_id = r.host_id;
  update public.room_participants set role = 'host' where room_id = p_room and user_id = heir;
  update public.listening_rooms set host_id = heir where id = p_room;
end $$;

create function private.close_empty_rooms() returns void language sql security definer set search_path = '' as $$
  update public.listening_rooms set ended_at = now(), is_playing = false where id in (
    select id from public.listening_rooms where ended_at is null and last_active_at < now() - interval '1 hour' limit 50 for update skip locked);
$$;

create or replace function public.room_heartbeat(p_room uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.room_participants set last_seen_at = now() where room_id = p_room and user_id = private.require_user();
  if not found then return; end if;
  perform private.replace_missing_host(p_room);
  delete from public.room_participants where room_id = p_room and role <> 'host' and last_seen_at < now() - interval '10 minutes';
  update public.listening_rooms set last_active_at = now() where id = p_room;
end $$;

create or replace function public.create_room(p_title text, p_description text, p_private boolean, p_queue_mode text, p_hue int, p_song text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare me uuid := private.require_user(); rid uuid;
begin
  perform private.close_empty_rooms();
  insert into public.listening_rooms (host_id, title, description, is_private, queue_mode, hue)
    values (me, btrim(p_title), coalesce(btrim(p_description), ''), p_private, p_queue_mode, p_hue) returning id into rid;
  insert into public.room_invites (room_id, code) values (rid, private.new_code());
  insert into public.room_participants (room_id, user_id, role) values (rid, me, 'host');
  if p_song is not null then
    insert into public.room_queue (room_id, song_id, added_by) values (rid, p_song, me);
    perform public.room_control(rid, 'skip');
  end if;
  return rid;
end $$;

create or replace function public.join_room(p_room uuid, p_code text default null) returns boolean language plpgsql security definer set search_path = '' as $$
declare me uuid := private.require_user(); r public.listening_rooms;
begin
  select * into r from public.listening_rooms where id = p_room and ended_at is null and last_active_at > now() - interval '1 hour';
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
  update public.listening_rooms set last_active_at = now() where id = p_room;
  perform private.replace_missing_host(p_room);
  return true;
end $$;

create or replace function public.leave_room(p_room uuid) returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := private.require_user(); heir uuid;
begin
  delete from public.room_participants where room_id = p_room and user_id = me;
  if not found then return; end if;
  if exists (select 1 from public.listening_rooms where id = p_room and host_id = me) then
    -- Someone whose browser is open comes before someone who has gone quiet.
    select user_id into heir from public.room_participants where room_id = p_room order by (last_seen_at > now() - interval '2 minutes') desc, role, joined_at limit 1;
    if heir is null then update public.listening_rooms set ended_at = now(), is_playing = false where id = p_room;
    else
      update public.room_participants set role = 'host' where room_id = p_room and user_id = heir;
      update public.listening_rooms set host_id = heir where id = p_room;
    end if;
  end if;
end $$;

-- Counts under a lock, so people who join at the same moment are all counted.
create or replace function private.on_participant() returns trigger language plpgsql security definer set search_path = '' as $$
declare rid uuid := coalesce(new.room_id, old.room_id);
begin
  perform 1 from public.listening_rooms where id = rid for no key update; -- "for update" would deadlock with other joins
  update public.listening_rooms set member_count = (select count(*) from public.room_participants where room_id = rid), last_active_at = now(),
      live_epoch = live_epoch + case when tg_op = 'DELETE' and is_private then 1 else 0 end
    where id = rid;
  return null;
end $$;

revoke execute on function private.replace_missing_host(uuid), private.close_empty_rooms() from public, anon, authenticated;
