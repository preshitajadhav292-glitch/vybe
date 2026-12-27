-- A video that was removed, or can't be shown outside YouTube, no longer holds up a room for its whole length.
-- Browsers report it. One report from the host or a moderator is enough; otherwise half of the people in the room must agree,
-- because a video can be blocked in one country and fine in another.
alter table public.room_queue add column unplayable_for uuid[] not null default '{}';

alter function public.room_control(uuid, text, uuid, int) rename to room_control_play;
alter function public.room_control_play(uuid, text, uuid, int) set schema private;

create function private.report_unplayable(p_room uuid, p_item uuid) returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := private.require_user(); my_role public.room_role := private.room_role(p_room); r public.listening_rooms; reports int; people int;
begin
  select * into r from public.listening_rooms where id = p_room and ended_at is null for no key update;
  if r.id is null or my_role is null then raise exception 'Join the room first.' using errcode = 'P0403'; end if;
  if p_item is null or r.current_item_id is distinct from p_item then return; end if; -- the room has already moved on
  update public.room_queue set unplayable_for = array_append(unplayable_for, me) where id = p_item and not me = any (unplayable_for);
  select count(*) filter (where p.user_id = any (q.unplayable_for)), count(*) into reports, people
    from public.room_participants p join public.room_queue q on q.id = p_item
    where p.room_id = p_room and (p.last_seen_at > now() - interval '2 minutes' or p.user_id = me);
  if my_role <> 'listener' or reports * 2 >= people then perform private.play_next(p_room); end if;
end $$;

create function public.room_control(p_room uuid, p_action text, p_item uuid default null, p_ms int default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_action = 'unplayable' then perform private.report_unplayable(p_room, p_item);
  else perform private.room_control_play(p_room, p_action, p_item, p_ms); end if;
end $$;
revoke execute on function public.room_control(uuid, text, uuid, int), private.room_control_play(uuid, text, uuid, int), private.report_unplayable(uuid, uuid) from public, anon, authenticated;
grant execute on function public.room_control(uuid, text, uuid, int) to authenticated, service_role;
