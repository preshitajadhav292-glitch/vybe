-- ───────────── One person can't flood another ─────────────
-- The same news (a follow, a like on one post, an invite to one playlist) is told once a day, however often it is undone
-- and repeated, and nobody can cause more than 20 notifications an hour for the same person.
create or replace function private.notify(target uuid, actor uuid, kind text, info jsonb) returns void language sql security definer set search_path = '' as $$
  insert into public.notifications (user_id, actor_id, type, data)
  select target, actor, kind, info where target is distinct from actor and not private.is_blocked(target, actor)
    and (select count(*) from public.notifications where user_id = target and actor_id = actor and created_at > now() - interval '1 hour') < 20
    and not (kind in ('follow', 'follow_request', 'follow_accepted', 'like', 'playlist_invite') and exists (
      select 1 from public.notifications n where n.user_id = target and n.actor_id = actor and n.type = kind and n.created_at > now() - interval '1 day'
        and n.data ->> 'post_id' is not distinct from info ->> 'post_id' and n.data ->> 'playlist_id' is not distinct from info ->> 'playlist_id'));
$$;

-- ───────────── Only VYBEE's own reactions (the same lists as REACTIONS and EMOJI in src/lib/reactions.ts) ─────────────
delete from public.message_reactions where emoji not in ('❤️', '🔥', '😂', '🥹', '🙌', '💃');
update public.post_likes set emoji = '♥' where emoji not in ('♥', '🔥', '🥹', '💃');
alter table public.message_reactions drop constraint message_reactions_emoji_check, add constraint message_reactions_emoji_check check (emoji in ('❤️', '🔥', '😂', '🥹', '🙌', '💃'));
alter table public.post_likes drop constraint post_likes_emoji_check, add constraint post_likes_emoji_check check (emoji in ('♥', '🔥', '🥹', '💃'));

-- ───────────── The inbox in one request ─────────────
-- Runs with the caller's own rights, so the usual privacy rules decide what it can see.
create function public.inbox() returns table (id uuid, last_message_at timestamptz, last_read_at timestamptz, other_id uuid, last_message jsonb)
language sql stable security invoker set search_path = '' as $$
  select c.id, c.last_message_at, mine.last_read_at,
    (select o.user_id from public.conversation_members o where o.conversation_id = c.id and o.user_id <> mine.user_id limit 1),
    (select to_jsonb(m) from public.messages m where m.conversation_id = c.id order by m.created_at desc limit 1)
  from public.conversation_members mine join public.conversations c on c.id = mine.conversation_id
  where mine.user_id = (select auth.uid()) order by c.last_message_at desc limit 200;
$$;

-- ───────────── Delete my account ─────────────
-- Needs a password typed in the last 10 minutes, so a borrowed or stolen browser can't do it. Everything the person made
-- goes with the account. Rooms they host are passed on first, the same way as when a host leaves.
create function public.delete_my_account() returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := private.require_user(); r uuid;
begin
  if not exists (select 1 from jsonb_array_elements(case jsonb_typeof(auth.jwt() -> 'amr') when 'array' then auth.jwt() -> 'amr' else '[]' end) a
      where a ->> 'method' = 'password' and (a ->> 'timestamp')::bigint > extract(epoch from now()) - 600) then
    raise exception 'Type your password again to delete your account.';
  end if;
  for r in select room_id from public.room_participants where user_id = me loop perform public.leave_room(r); end loop;
  -- A closed room is removed with its host. An open one that wasn't left above has nobody in it.
  delete from auth.users where id = me;
end $$;

-- ───────────── Reports: someone can read them ─────────────
-- Add a moderator from the Supabase SQL editor. There is no way to do it from the app:
--   insert into private.moderators select id from public.profiles where username = 'your_username';
create table private.moderators (user_id uuid primary key references public.profiles on delete cascade);
-- What was reported is copied, so deleting it afterwards doesn't hide it.
alter table public.reports add column about jsonb, add column handled_at timestamptz, add column handled_by uuid references public.profiles on delete set null;
create index reports_open_idx on public.reports (created_at) where handled_at is null;
revoke select on public.reports from authenticated;
grant select (id, reporter_id, target_type, target_id, reason, created_at) on public.reports to authenticated;

create function private.is_moderator() returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from private.moderators where user_id = (select auth.uid()));
$$;
create function private.on_report() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  -- The same thing reported twice by one person is one report.
  if exists (select 1 from public.reports where reporter_id = new.reporter_id and target_type = new.target_type and target_id = new.target_id and handled_at is null) then return null; end if;
  new.about := case new.target_type
    when 'message' then (select jsonb_build_object('user_id', author_id, 'body', body, 'song_id', song_id, 'where', case when room_id is null then 'a private message' else 'a room chat' end) from public.messages where id = new.target_id and private.can_see_message(id))
    when 'post' then (select jsonb_build_object('user_id', author_id, 'body', body, 'song_id', song_id) from public.social_posts where id = new.target_id and private.can_see_post(id))
    when 'comment' then (select jsonb_build_object('user_id', author_id, 'body', body) from public.post_comments where id = new.target_id and private.can_see_post(post_id))
    when 'room' then (select jsonb_build_object('user_id', host_id, 'body', title || case when description = '' then '' else ': ' || description end) from public.listening_rooms where id = new.target_id and private.can_see_room(id))
    when 'user' then (select jsonb_build_object('user_id', p.id, 'body', p.display_name || case when d.bio = '' then '' else ': ' || d.bio end) from public.profiles p join public.profile_details d on d.user_id = p.id where p.id = new.target_id)
  end;
  if new.about is null then raise exception 'That can''t be reported.'; end if;
  return new;
end $$;
create trigger about before insert on public.reports for each row execute function private.on_report();

create function public.am_moderator() returns boolean language sql stable set search_path = '' as $$ select private.is_moderator(); $$;
create function public.open_reports() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_moderator() then raise exception 'Only moderators can see reports.'; end if;
  return (select coalesce(jsonb_agg(x order by x.created_at), '[]') from (
    select r.id, r.target_type, r.target_id, r.created_at, r.about ->> 'body' as body, r.about ->> 'where' as place,
      jsonb_build_object('username', p.username, 'display_name', p.display_name) as person, by.username as reported_by,
      (select count(*) from public.reports o where o.target_type = r.target_type and o.target_id = r.target_id and o.handled_at is null) as times
    from public.reports r left join public.profiles p on p.id = (r.about ->> 'user_id')::uuid join public.profiles by on by.id = r.reporter_id
    where r.handled_at is null order by r.created_at limit 100) x);
end $$;
-- Closes every open report about the same thing. p_remove also takes down the message, post, comment or room. A person's
-- account is never closed from here.
create function public.handle_report(p_id uuid, p_remove boolean) returns void language plpgsql security definer set search_path = '' as $$
declare r public.reports;
begin
  if not private.is_moderator() then raise exception 'Only moderators can handle reports.'; end if;
  select * into r from public.reports where id = p_id; if not found then return; end if;
  if p_remove then
    case r.target_type
      when 'message' then update public.messages set deleted_at = now(), body = '', song_id = null where id = r.target_id;
      when 'post' then delete from public.social_posts where id = r.target_id;
      when 'comment' then delete from public.post_comments where id = r.target_id;
      when 'room' then update public.listening_rooms set ended_at = now(), is_playing = false where id = r.target_id and ended_at is null;
      else raise exception 'A person can''t be removed from here.';
    end case;
  end if;
  update public.reports set handled_at = now(), handled_by = (select auth.uid()) where target_type = r.target_type and target_id = r.target_id and handled_at is null;
end $$;

-- ───────────── YouTube details are never kept past 30 days, used or not ─────────────
-- The old date stays, so the details are fetched again if somebody opens the song.
create function public.tidy_youtube() returns void language sql security definer set search_path = '' as $$
  update public.songs set title = 'YouTube video', artist_name = 'YouTube', artwork_url = null
    where provider = 'youtube' and updated_at < now() - interval '30 days' and (title, artist_name) is distinct from ('YouTube video', 'YouTube');
  delete from public.youtube_searches where found_at < now() - interval '30 days';
$$;
do $$ begin
  create extension if not exists pg_cron;
  perform cron.schedule('tidy-youtube', '17 3 * * *', 'select public.tidy_youtube()');
exception when others then raise notice 'No daily timer here (%), so run public.tidy_youtube() once a day another way.', sqlerrm; end $$;

revoke execute on function public.inbox(), public.delete_my_account(), public.am_moderator(), public.open_reports(), public.handle_report(uuid, boolean), public.tidy_youtube(), private.on_report(), private.is_moderator() from public, anon, authenticated;
grant execute on function public.inbox(), public.delete_my_account(), public.am_moderator(), public.open_reports(), public.handle_report(uuid, boolean), private.is_moderator() to authenticated;
grant execute on function public.tidy_youtube() to service_role;
