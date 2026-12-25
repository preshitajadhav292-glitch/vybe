-- Helper functions, row level security, triggers and RPCs.

-- ───────────── Helpers (security definer so policies never recurse) ─────────────
create function private.is_blocked(a uuid, b uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.blocks where (blocker_id = a and blocked_id = b) or (blocker_id = b and blocked_id = a));
$$;
create function private.can_view(owner uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select owner = (select auth.uid()) or exists (
    select 1 from public.profiles p where p.id = owner
      and not private.is_blocked(owner, (select auth.uid()))
      and (p.visibility = 'public' or (p.visibility = 'followers' and exists (
        select 1 from public.follows f where f.follower_id = (select auth.uid()) and f.following_id = owner and f.status = 'accepted'))));
$$;
create function private.can_hear(owner uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select owner = (select auth.uid()) or (private.can_view(owner) and exists (select 1 from public.profiles where id = owner and show_listening));
$$;
create function private.is_matchable(owner uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where id = owner and match_opt_in)
    and exists (select 1 from public.profiles where id = (select auth.uid()) and match_opt_in)
    and not private.is_blocked(owner, (select auth.uid()));
$$;
create function private.room_role(room uuid) returns public.room_role language sql stable security definer set search_path = '' as $$
  select role from public.room_participants where room_id = room and user_id = (select auth.uid());
$$;
create function private.can_see_room(room uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.listening_rooms where id = room and (not is_private or host_id = (select auth.uid())))
      or private.room_role(room) is not null;
$$;
create function private.in_conversation(conv uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.conversation_members where conversation_id = conv and user_id = (select auth.uid()));
$$;
create function private.can_message(conv uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select private.in_conversation(conv) and not exists (
    select 1 from public.conversation_members where conversation_id = conv and private.is_blocked(user_id, (select auth.uid())));
$$;
create function private.can_see_message(msg uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.messages m where m.id = msg
    and (private.room_role(m.room_id) is not null or private.in_conversation(m.conversation_id)));
$$;
create function private.can_edit_playlist(pl uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.playlists where id = pl and owner_id = (select auth.uid()))
      or exists (select 1 from public.playlist_collaborators where playlist_id = pl and user_id = (select auth.uid()));
$$;
create function private.can_see_playlist(pl uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.playlists where id = pl and is_public and private.can_view(owner_id)) or private.can_edit_playlist(pl);
$$;
create function private.owns_playlist(pl uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.playlists where id = pl and owner_id = (select auth.uid()));
$$;
create function private.can_see_post(p uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.social_posts where id = p and private.can_view(author_id));
$$;

-- ───────────── Row level security ─────────────
do $$ declare t text; begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;
revoke all on public.friendships from anon, authenticated;
grant select on public.friendships to authenticated;

create policy read on public.profiles for select to authenticated using (true);
create policy edit on public.profiles for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));
grant update (username, display_name, avatar_url, hue, visibility, show_listening, match_opt_in, onboarded_at) on public.profiles to authenticated;

create policy read on public.profile_details for select to authenticated using (private.can_view(user_id));
create policy edit on public.profile_details for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
grant update (bio, location) on public.profile_details to authenticated;
create policy read on public.user_preferences for select to authenticated using (private.can_view(user_id));
create policy edit on public.user_preferences for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
grant update (favourite_genres, favourite_artists, updated_at) on public.user_preferences to authenticated;

create policy own on public.connected_music_accounts for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
grant insert, update, delete on public.connected_music_accounts to authenticated;

create policy read on public.follows for select to authenticated
  using ((select auth.uid()) in (follower_id, following_id) or (status = 'accepted' and private.can_view(following_id) and private.can_view(follower_id)));
create policy follow on public.follows for insert to authenticated
  with check (follower_id = (select auth.uid()) and not private.is_blocked(follower_id, following_id));
create policy accept on public.follows for update to authenticated using (following_id = (select auth.uid())) with check (following_id = (select auth.uid()));
create policy unfollow on public.follows for delete to authenticated using ((select auth.uid()) in (follower_id, following_id));
grant insert (follower_id, following_id), update (status), delete on public.follows to authenticated;
create policy own on public.blocks for all to authenticated using (blocker_id = (select auth.uid())) with check (blocker_id = (select auth.uid()));
grant insert, delete on public.blocks to authenticated;

create policy read on public.artists for select to authenticated using (true);
create policy read on public.albums for select to authenticated using (true);
create policy read on public.songs for select to authenticated using (true);

create policy read on public.listening_history for select to authenticated using (private.can_hear(user_id));
create policy add on public.listening_history for insert to authenticated with check (user_id = (select auth.uid()));
create policy remove on public.listening_history for delete to authenticated using (user_id = (select auth.uid()));
grant insert (user_id, song_id, room_id, listened_ms), delete on public.listening_history to authenticated;
create policy read on public.now_playing for select to authenticated using (private.can_hear(user_id));
create policy add on public.now_playing for insert to authenticated with check (user_id = (select auth.uid()));
create policy edit on public.now_playing for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy remove on public.now_playing for delete to authenticated using (user_id = (select auth.uid()));
grant insert, update, delete on public.now_playing to authenticated;
create policy own on public.saved_songs for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy read on public.saved_songs for select to authenticated using (private.can_view(user_id));
grant insert, update, delete on public.saved_songs to authenticated;
create policy own on public.recommendations for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
grant insert, update, delete on public.recommendations to authenticated;
create policy read on public.music_personality for select to authenticated
  using (private.can_view(user_id) or private.is_matchable(user_id));
create policy add on public.music_personality for insert to authenticated with check (user_id = (select auth.uid()));
create policy edit on public.music_personality for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy remove on public.music_personality for delete to authenticated using (user_id = (select auth.uid()));
grant insert, update, delete on public.music_personality to authenticated;

-- Rooms: reads by policy, writes through the RPCs below.
create policy read on public.listening_rooms for select to authenticated using (private.can_see_room(id));
create policy edit on public.listening_rooms for update to authenticated using (host_id = (select auth.uid())) with check (host_id = (select auth.uid()));
grant update (title, description, is_private, queue_mode, hue) on public.listening_rooms to authenticated;
create policy read on public.room_invites for select to authenticated using (private.room_role(room_id) is not null);
create policy read on public.room_participants for select to authenticated using (private.can_see_room(room_id));
create policy read on public.room_bans for select to authenticated using (private.room_role(room_id) in ('host', 'moderator'));
create policy read on public.room_queue for select to authenticated using (private.can_see_room(room_id));
create policy read on public.queue_votes for select to authenticated
  using (exists (select 1 from public.room_queue q where q.id = item_id and private.room_role(q.room_id) is not null));
create policy vote on public.queue_votes for insert to authenticated
  with check (user_id = (select auth.uid()) and exists (select 1 from public.room_queue q where q.id = item_id and private.room_role(q.room_id) is not null));
create policy unvote on public.queue_votes for delete to authenticated using (user_id = (select auth.uid()));
grant insert, delete on public.queue_votes to authenticated;

create policy read on public.conversations for select to authenticated using (private.in_conversation(id));
create policy read on public.conversation_members for select to authenticated using (private.in_conversation(conversation_id));
create policy edit on public.conversation_members for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
grant update (last_read_at) on public.conversation_members to authenticated;
create policy read on public.messages for select to authenticated
  using ((room_id is not null and private.room_role(room_id) is not null) or (conversation_id is not null and private.in_conversation(conversation_id)));
create policy send on public.messages for insert to authenticated with check (
  author_id = (select auth.uid()) and (char_length(btrim(body)) > 0 or song_id is not null) and (
    (room_id is not null and exists (select 1 from public.room_participants p where p.room_id = messages.room_id and p.user_id = (select auth.uid()) and not p.muted))
    or (conversation_id is not null and private.can_message(conversation_id))));
grant insert (id, room_id, conversation_id, author_id, body, song_id) on public.messages to authenticated;
create policy read on public.message_reactions for select to authenticated using (private.can_see_message(message_id));
create policy react on public.message_reactions for insert to authenticated with check (user_id = (select auth.uid()) and private.can_see_message(message_id));
create policy unreact on public.message_reactions for delete to authenticated using (user_id = (select auth.uid()));
grant insert, delete on public.message_reactions to authenticated;

create policy read on public.playlists for select to authenticated using ((is_public and private.can_view(owner_id)) or owner_id = (select auth.uid()) or private.can_edit_playlist(id));
create policy add on public.playlists for insert to authenticated with check (owner_id = (select auth.uid()));
create policy edit on public.playlists for update to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy remove on public.playlists for delete to authenticated using (owner_id = (select auth.uid()));
grant insert, update (title, description, is_public, hue, updated_at), delete on public.playlists to authenticated;
create policy read on public.playlist_collaborators for select to authenticated using (private.can_see_playlist(playlist_id));
create policy add on public.playlist_collaborators for insert to authenticated
  with check (private.owns_playlist(playlist_id) and not private.is_blocked(user_id, (select auth.uid())));
create policy remove on public.playlist_collaborators for delete to authenticated using (private.owns_playlist(playlist_id) or user_id = (select auth.uid()));
grant insert, delete on public.playlist_collaborators to authenticated;
create policy read on public.playlist_songs for select to authenticated using (private.can_see_playlist(playlist_id));
create policy add on public.playlist_songs for insert to authenticated with check (private.can_edit_playlist(playlist_id) and added_by = (select auth.uid()));
create policy edit on public.playlist_songs for update to authenticated using (private.can_edit_playlist(playlist_id)) with check (private.can_edit_playlist(playlist_id));
create policy remove on public.playlist_songs for delete to authenticated using (private.can_edit_playlist(playlist_id));
grant insert, update (position), delete on public.playlist_songs to authenticated;

create policy read on public.social_posts for select to authenticated using (private.can_view(author_id));
create policy add on public.social_posts for insert to authenticated with check (author_id = (select auth.uid()));
create policy remove on public.social_posts for delete to authenticated using (author_id = (select auth.uid()));
grant insert (id, author_id, kind, body, song_id, playlist_id, room_id, payload), delete on public.social_posts to authenticated;
create policy read on public.post_likes for select to authenticated using (private.can_see_post(post_id));
create policy add on public.post_likes for insert to authenticated with check (user_id = (select auth.uid()) and private.can_see_post(post_id));
create policy edit on public.post_likes for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()) and private.can_see_post(post_id));
create policy remove on public.post_likes for delete to authenticated using (user_id = (select auth.uid()));
grant insert, update, delete on public.post_likes to authenticated;
create policy read on public.post_comments for select to authenticated using (private.can_see_post(post_id));
create policy add on public.post_comments for insert to authenticated with check (author_id = (select auth.uid()) and private.can_see_post(post_id));
create policy remove on public.post_comments for delete to authenticated using (author_id = (select auth.uid()));
grant insert (id, post_id, author_id, body), delete on public.post_comments to authenticated;
create policy own on public.notifications for select to authenticated using (user_id = (select auth.uid()));
create policy mark on public.notifications for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
grant update (read_at) on public.notifications to authenticated;
create policy add on public.reports for insert to authenticated with check (reporter_id = (select auth.uid()));
create policy own on public.reports for select to authenticated using (reporter_id = (select auth.uid()));
grant insert (reporter_id, target_type, target_id, reason) on public.reports to authenticated;

-- ───────────── Rate limits: private.rate_limit(user column, time column, max rows, window seconds) ─────────────
create function private.rate_limit() returns trigger language plpgsql security definer set search_path = '' as $$
declare n int; who uuid := (to_jsonb(new) ->> tg_argv[0])::uuid;
begin
  execute format('select count(*) from %I.%I where %I = $1 and %I > now() - make_interval(secs => $2)', tg_table_schema, tg_table_name, tg_argv[0], tg_argv[1])
    into n using who, tg_argv[3]::int;
  if n >= tg_argv[2]::int then raise exception 'You''re doing that too fast. Try again in a moment.' using errcode = 'P0429'; end if;
  return new;
end $$;
create trigger rate before insert on public.messages for each row execute function private.rate_limit('author_id', 'created_at', '10', '10');
create trigger rate before insert on public.social_posts for each row execute function private.rate_limit('author_id', 'created_at', '10', '600');
create trigger rate before insert on public.post_comments for each row execute function private.rate_limit('author_id', 'created_at', '15', '60');
create trigger rate before insert on public.follows for each row execute function private.rate_limit('follower_id', 'created_at', '60', '600');
create trigger rate before insert on public.reports for each row execute function private.rate_limit('reporter_id', 'created_at', '20', '3600');
create trigger rate before insert on public.playlists for each row execute function private.rate_limit('owner_id', 'created_at', '20', '3600');
create trigger rate before insert on public.listening_rooms for each row execute function private.rate_limit('host_id', 'created_at', '10', '3600');
create trigger rate before insert on public.room_queue for each row execute function private.rate_limit('added_by', 'created_at', '20', '60');
create trigger rate before insert on public.listening_history for each row execute function private.rate_limit('user_id', 'played_at', '30', '600');

-- ───────────── Realtime fan-out ─────────────
create function private.emit(topic text, tbl text, op text, record jsonb) returns void language plpgsql security definer set search_path = '' as $$
begin perform realtime.send(jsonb_build_object('table', tbl, 'op', op, 'row', record), 'change', topic, true); end $$;

create function private.emit_change() returns trigger language plpgsql security definer set search_path = '' as $$
declare r jsonb := to_jsonb(coalesce(new, old)); topic text; rid uuid; cid uuid;
begin
  case tg_table_name
    when 'listening_rooms' then topic := 'room:' || (r ->> 'id');
    when 'room_participants', 'room_queue' then topic := 'room:' || (r ->> 'room_id');
    when 'messages' then topic := coalesce('room:' || (r ->> 'room_id'), 'dm:' || (r ->> 'conversation_id'));
    when 'message_reactions' then
      select room_id, conversation_id into rid, cid from public.messages where id = (r ->> 'message_id')::uuid;
      topic := coalesce('room:' || rid, 'dm:' || cid);
    when 'notifications' then topic := 'user:' || (r ->> 'user_id');
  end case;
  if topic is not null then perform private.emit(topic, tg_table_name, tg_op, r); end if;
  return null;
end $$;
do $$ declare t text; begin
  foreach t in array array['room_participants', 'room_queue', 'messages', 'message_reactions', 'notifications'] loop
    execute format('create trigger emit after insert or update or delete on public.%I for each row execute function private.emit_change()', t);
  end loop;
end $$;
create trigger emit after update on public.listening_rooms for each row
  when (row(old.title, old.description, old.is_private, old.queue_mode, old.host_id, old.current_item_id, old.is_playing, old.started_at, old.paused_ms, old.ended_at)
     is distinct from row(new.title, new.description, new.is_private, new.queue_mode, new.host_id, new.current_item_id, new.is_playing, new.started_at, new.paused_ms, new.ended_at))
  execute function private.emit_change();

-- Who may listen and speak on each private channel.
create function private.can_use_topic(topic text) returns boolean language plpgsql stable security definer set search_path = '' as $$
declare kind text := split_part(topic, ':', 1); id uuid;
begin
  begin id := split_part(topic, ':', 2)::uuid; exception when others then return false; end;
  return case kind
    when 'room' then private.room_role(id) is not null
    when 'dm' then private.in_conversation(id)
    when 'user' then id = (select auth.uid())
    else false end;
end $$;
create function private.is_muted(topic text) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.room_participants p where 'room:' || p.room_id = topic and p.user_id = (select auth.uid()) and p.muted);
$$;
create policy vybe_receive on realtime.messages for select to authenticated using (private.can_use_topic((select realtime.topic())));
create policy vybe_send on realtime.messages for insert to authenticated
  with check (extension in ('broadcast', 'presence') and private.can_use_topic((select realtime.topic()))
    -- muted people stay visible as present but can't push typing or reaction events
    and (extension = 'presence' or not private.is_muted((select realtime.topic()))));

-- ───────────── Triggers that keep data consistent ─────────────
create function private.handle_new_user() returns trigger language plpgsql security definer set search_path = '' as $$
declare base text; candidate text; n int := 0;
begin
  base := left(regexp_replace(lower(coalesce(new.raw_user_meta_data ->> 'username', split_part(new.email, '@', 1), 'listener')), '[^a-z0-9_]', '', 'g'), 16);
  if char_length(base) < 3 then base := base || 'vybe'; end if;
  candidate := base;
  while exists (select 1 from public.profiles where username = candidate::extensions.citext) loop
    n := n + 1; candidate := base || (floor(random() * 9000) + 1000)::int;
    if n > 20 then raise exception 'Could not allocate a username'; end if;
  end loop;
  insert into public.profiles (id, username, display_name, hue)
    values (new.id, candidate, left(coalesce(nullif(btrim(new.raw_user_meta_data ->> 'display_name'), ''), candidate), 40), floor(random() * 360)::int);
  insert into public.profile_details (user_id) values (new.id);
  insert into public.user_preferences (user_id) values (new.id);
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function private.handle_new_user();

create function private.notify(target uuid, actor uuid, kind text, info jsonb) returns void language sql security definer set search_path = '' as $$
  insert into public.notifications (user_id, actor_id, type, data)
  select target, actor, kind, info where target is distinct from actor and not private.is_blocked(target, actor);
$$;
create function private.on_follow() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.status := case when (select visibility from public.profiles where id = new.following_id) = 'public' then 'accepted' else 'pending' end;
    perform private.notify(new.following_id, new.follower_id, case new.status when 'pending' then 'follow_request' else 'follow' end, '{}');
  elsif new.status = 'accepted' and old.status = 'pending' then
    perform private.notify(new.follower_id, new.following_id, 'follow_accepted', '{}');
  end if;
  return new;
end $$;
create trigger on_follow before insert or update on public.follows for each row execute function private.on_follow();
create function private.on_block() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  delete from public.follows where (follower_id, following_id) in ((new.blocker_id, new.blocked_id), (new.blocked_id, new.blocker_id));
  return new;
end $$;
create trigger on_block after insert on public.blocks for each row execute function private.on_block();
create function private.on_like() returns trigger language plpgsql security definer set search_path = '' as $$
declare a uuid;
begin
  if tg_op = 'INSERT' then
    update public.social_posts set like_count = like_count + 1 where id = new.post_id returning author_id into a;
    perform private.notify(a, new.user_id, 'like', jsonb_build_object('post_id', new.post_id, 'emoji', new.emoji));
  else update public.social_posts set like_count = like_count - 1 where id = old.post_id; end if;
  return null;
end $$;
create trigger on_like after insert or delete on public.post_likes for each row execute function private.on_like();
create function private.on_comment() returns trigger language plpgsql security definer set search_path = '' as $$
declare a uuid;
begin
  if tg_op = 'INSERT' then
    update public.social_posts set comment_count = comment_count + 1 where id = new.post_id returning author_id into a;
    perform private.notify(a, new.author_id, 'comment', jsonb_build_object('post_id', new.post_id, 'body', left(new.body, 80)));
  else update public.social_posts set comment_count = comment_count - 1 where id = old.post_id; end if;
  return null;
end $$;
create trigger on_comment after insert or delete on public.post_comments for each row execute function private.on_comment();
create function private.on_vote() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.room_queue set vote_count = vote_count + case tg_op when 'INSERT' then 1 else -1 end where id = coalesce(new.item_id, old.item_id);
  return null;
end $$;
create trigger on_vote after insert or delete on public.queue_votes for each row execute function private.on_vote();
create function private.on_participant() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.listening_rooms set member_count = (select count(*) from public.room_participants where room_id = coalesce(new.room_id, old.room_id)), last_active_at = now()
    where id = coalesce(new.room_id, old.room_id);
  return null;
end $$;
create trigger on_participant after insert or delete on public.room_participants for each row execute function private.on_participant();
create function private.on_collaborator() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform private.notify(new.user_id, (select auth.uid()), 'playlist_invite',
    (select jsonb_build_object('playlist_id', id, 'title', title) from public.playlists where id = new.playlist_id));
  return null;
end $$;
create trigger on_collaborator after insert on public.playlist_collaborators for each row execute function private.on_collaborator();
create function private.on_playlist_song() returns trigger language plpgsql security definer set search_path = '' as $$
begin update public.playlists set updated_at = now() where id = coalesce(new.playlist_id, old.playlist_id); return null; end $$;
create trigger on_playlist_song after insert or delete on public.playlist_songs for each row execute function private.on_playlist_song();
create function private.on_message() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.conversation_id is not null then
    update public.conversations set last_message_at = now() where id = new.conversation_id;
    perform private.emit('user:' || user_id, 'conversations', 'UPDATE', jsonb_build_object('id', new.conversation_id, 'author_id', new.author_id))
      from public.conversation_members where conversation_id = new.conversation_id and user_id <> new.author_id;
  end if;
  return null;
end $$;
create trigger on_message after insert on public.messages for each row execute function private.on_message();

-- ───────────── RPCs ─────────────
create function public.username_available(name text) returns boolean language sql stable security definer set search_path = '' as $$
  select lower(name) ~ '^[a-z0-9_]{3,20}$' and not exists (select 1 from public.profiles where username = lower(name)::extensions.citext);
$$;

create function private.require_user() returns uuid language plpgsql stable set search_path = '' as $$
begin if auth.uid() is null then raise exception 'Sign in first' using errcode = '42501'; end if; return auth.uid(); end $$;
create function private.new_code() returns text language sql volatile set search_path = '' as $$
  select string_agg(substr('ABCDEFGHJKMNPQRSTUVWXYZ23456789', 1 + (get_byte(b, i) % 31), 1), '') from (select extensions.gen_random_bytes(10) b) x, generate_series(0, 9) i;
$$;

create function public.create_room(p_title text, p_description text, p_private boolean, p_queue_mode text, p_hue int, p_song text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare me uuid := private.require_user(); rid uuid;
begin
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

create function public.room_by_invite(p_code text) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', r.id, 'title', r.title, 'description', r.description, 'hue', r.hue, 'member_count', r.member_count, 'host', p.display_name)
  from public.room_invites i join public.listening_rooms r on r.id = i.room_id join public.profiles p on p.id = r.host_id
  where i.code = upper(p_code) and r.ended_at is null;
$$;

create function public.join_room(p_room uuid, p_code text default null) returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := private.require_user(); r public.listening_rooms;
begin
  select * into r from public.listening_rooms where id = p_room and ended_at is null;
  if r.id is null then raise exception 'This room has ended.' using errcode = 'P0404'; end if;
  if exists (select 1 from public.room_bans where room_id = p_room and user_id = me) or private.is_blocked(r.host_id, me) then
    raise exception 'You can''t join this room.' using errcode = 'P0403'; end if;
  if r.is_private and r.host_id <> me and private.room_role(p_room) is null
     and not exists (select 1 from public.room_invites where room_id = p_room and code = upper(p_code)) then
    raise exception 'You need an invitation to join this room.' using errcode = 'P0403'; end if;
  insert into public.room_participants (room_id, user_id, role) values (p_room, me, case when r.host_id = me then 'host' else 'listener' end::public.room_role)
    on conflict (room_id, user_id) do update set last_seen_at = now();
end $$;

create function public.leave_room(p_room uuid) returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := private.require_user(); heir uuid;
begin
  delete from public.room_participants where room_id = p_room and user_id = me;
  if not found then return; end if;
  if exists (select 1 from public.listening_rooms where id = p_room and host_id = me) then
    select user_id into heir from public.room_participants where room_id = p_room order by role, joined_at limit 1;
    if heir is null then update public.listening_rooms set ended_at = now(), is_playing = false where id = p_room;
    else
      update public.room_participants set role = 'host' where room_id = p_room and user_id = heir;
      update public.listening_rooms set host_id = heir where id = p_room;
    end if;
  end if;
end $$;

create function public.end_room(p_room uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.listening_rooms set ended_at = now(), is_playing = false where id = p_room and host_id = private.require_user();
  if not found then raise exception 'Only the host can end this room.' using errcode = 'P0403'; end if;
end $$;

-- Keeps presence honest: refreshes the caller and clears people whose browser went away.
create function public.room_heartbeat(p_room uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.room_participants set last_seen_at = now() where room_id = p_room and user_id = private.require_user();
  if not found then return; end if;
  delete from public.room_participants where room_id = p_room and role <> 'host' and last_seen_at < now() - interval '10 minutes';
  update public.listening_rooms set last_active_at = now() where id = p_room;
end $$;

create function public.room_add_song(p_room uuid, p_song text) returns uuid language plpgsql security definer set search_path = '' as $$
declare me uuid := private.require_user(); my_role public.room_role := private.room_role(p_room); r public.listening_rooms; qid uuid; st public.queue_status;
begin
  if my_role is null then raise exception 'Join the room first.' using errcode = 'P0403'; end if;
  select * into r from public.listening_rooms where id = p_room and ended_at is null;
  if r.id is null then raise exception 'This room has ended.' using errcode = 'P0404'; end if;
  st := case when r.queue_mode = 'open' or my_role <> 'listener' then 'queued' else 'suggested' end;
  if exists (select 1 from public.room_queue where room_id = p_room and song_id = p_song and status in ('queued', 'suggested')) then
    raise exception 'That song is already in line.' using errcode = 'P0409'; end if;
  insert into public.room_queue (room_id, song_id, added_by, status) values (p_room, p_song, me, st) returning id into qid;
  if st = 'queued' and r.current_item_id is null then perform private.play_next(p_room); end if;
  return qid;
end $$;

create function private.play_next(p_room uuid, p_item uuid default null) returns void language plpgsql security definer set search_path = '' as $$
declare q public.room_queue;
begin
  update public.room_queue set status = 'played' where room_id = p_room and status = 'playing';
  if p_item is not null then select * into q from public.room_queue where id = p_item and room_id = p_room;
  else select * into q from public.room_queue where room_id = p_room and status = 'queued' order by position limit 1; end if;
  if q.id is null then
    update public.listening_rooms set current_item_id = null, current_song_id = null, is_playing = false, started_at = null, paused_ms = 0 where id = p_room;
  else
    update public.room_queue set status = 'playing' where id = q.id;
    update public.listening_rooms set current_item_id = q.id, current_song_id = q.song_id, is_playing = true, started_at = now(), paused_ms = 0, last_active_at = now() where id = p_room;
  end if;
end $$;

-- One entry point for shared playback state. It moves metadata only; no audio passes through VYBE.
create function public.room_control(p_room uuid, p_action text, p_item uuid default null, p_ms int default null) returns void
language plpgsql security definer set search_path = '' as $$
declare my_role public.room_role := private.room_role(p_room); r public.listening_rooms; dur int; pos int;
begin
  select * into r from public.listening_rooms where id = p_room and ended_at is null for update;
  if r.id is null or my_role is null then raise exception 'Join the room first.' using errcode = 'P0403'; end if;
  if p_action = 'advance' then
    -- Any member's client may report that the song finished. The clock decides, and p_item makes repeat reports harmless.
    if r.current_item_id is distinct from p_item or not r.is_playing then return; end if;
    select duration_ms into dur from public.songs where id = r.current_song_id;
    if now() < r.started_at + make_interval(secs => dur / 1000.0 - 1.5) then return; end if;
    perform private.play_next(p_room); return;
  end if;
  if my_role = 'listener' then raise exception 'Only the host and moderators can control the music.' using errcode = 'P0403'; end if;
  pos := case when r.is_playing then (extract(epoch from now() - r.started_at) * 1000)::int else r.paused_ms end;
  case p_action
    when 'skip' then perform private.play_next(p_room);
    when 'play_item' then perform private.play_next(p_room, p_item);
    when 'pause' then update public.listening_rooms set is_playing = false, paused_ms = greatest(pos, 0) where id = p_room;
    when 'resume' then
      if r.current_item_id is null then perform private.play_next(p_room);
      else update public.listening_rooms set is_playing = true, started_at = now() - make_interval(secs => r.paused_ms / 1000.0) where id = p_room and not is_playing; end if;
    when 'seek' then update public.listening_rooms set started_at = now() - make_interval(secs => greatest(p_ms, 0) / 1000.0), paused_ms = greatest(p_ms, 0) where id = p_room;
    when 'approve' then update public.room_queue set status = 'queued', position = extract(epoch from clock_timestamp()) where id = p_item and room_id = p_room and status = 'suggested';
      if r.current_item_id is null then perform private.play_next(p_room); end if;
    when 'remove' then update public.room_queue set status = 'dismissed' where id = p_item and room_id = p_room and status in ('queued', 'suggested');
    when 'top' then update public.room_queue set position = coalesce((select min(position) from public.room_queue where room_id = p_room and status = 'queued'), 1) - 1 where id = p_item and room_id = p_room and status = 'queued';
    else raise exception 'Unknown action';
  end case;
end $$;

create function public.room_moderate(p_room uuid, p_user uuid, p_action text) returns void language plpgsql security definer set search_path = '' as $$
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
    else raise exception 'Unknown action';
  end case;
end $$;

create function public.invite_to_room(p_room uuid, p_user uuid) returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := private.require_user();
begin
  if private.room_role(p_room) is null then raise exception 'Join the room first.' using errcode = 'P0403'; end if;
  if (select count(*) from public.notifications where actor_id = me and type = 'room_invite' and created_at > now() - interval '10 minutes') >= 30 then
    raise exception 'You''re doing that too fast. Try again in a moment.' using errcode = 'P0429'; end if;
  if exists (select 1 from public.notifications where user_id = p_user and actor_id = me and type = 'room_invite' and data ->> 'room_id' = p_room::text and created_at > now() - interval '10 minutes') then return; end if;
  perform private.notify(p_user, me, 'room_invite', (select jsonb_build_object('room_id', r.id, 'title', r.title, 'code', i.code)
    from public.listening_rooms r join public.room_invites i on i.room_id = r.id where r.id = p_room));
end $$;

create function public.start_conversation(p_user uuid) returns uuid language plpgsql security definer set search_path = '' as $$
declare me uuid := private.require_user(); cid uuid;
begin
  if p_user = me then raise exception 'You can''t message yourself.'; end if;
  if private.is_blocked(me, p_user) or not exists (select 1 from public.profiles where id = p_user) then raise exception 'You can''t message this person.' using errcode = 'P0403'; end if;
  perform pg_advisory_xact_lock(hashtextextended(least(me, p_user)::text || greatest(me, p_user)::text, 0));
  select a.conversation_id into cid from public.conversation_members a join public.conversation_members b using (conversation_id) where a.user_id = me and b.user_id = p_user limit 1;
  if cid is null then
    insert into public.conversations default values returning id into cid;
    insert into public.conversation_members (conversation_id, user_id) values (cid, me), (cid, p_user);
  end if;
  return cid;
end $$;

create function public.delete_message(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
declare m public.messages;
begin
  select * into m from public.messages where id = p_id;
  if m.author_id = private.require_user() or private.room_role(m.room_id) in ('host', 'moderator') then
    update public.messages set deleted_at = now(), body = '', song_id = null where id = p_id;
  else raise exception 'You can''t delete this message.' using errcode = 'P0403'; end if;
end $$;

-- Functions are callable by PUBLIC unless revoked.
revoke execute on all functions in schema public from public, anon;
revoke execute on all functions in schema private from public, anon, authenticated;
grant execute on all functions in schema public to authenticated, service_role;
grant execute on function public.username_available(text) to anon;
grant execute on all functions in schema private to service_role;
grant execute on function private.is_blocked, private.can_view, private.can_hear, private.is_matchable, private.room_role, private.can_see_room, private.in_conversation,
  private.can_message, private.can_see_message, private.can_edit_playlist, private.can_see_playlist, private.owns_playlist, private.can_see_post, private.can_use_topic, private.is_muted to authenticated;

-- ───────────── Profile pictures ─────────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('avatars', 'avatars', true, 2097152, array['image/png', 'image/jpeg', 'image/webp']) on conflict do nothing;
create policy avatar_add on storage.objects for insert to authenticated with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy avatar_edit on storage.objects for update to authenticated using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy avatar_remove on storage.objects for delete to authenticated using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy avatar_read on storage.objects for select to authenticated using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
