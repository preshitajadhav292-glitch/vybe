-- VYBE core schema. auth.users (managed by Supabase Auth) is the "users" table.
create extension if not exists citext with schema extensions;
create schema if not exists private;
grant usage on schema private to authenticated;

create type public.visibility as enum ('public', 'followers', 'private');
create type public.room_role as enum ('host', 'moderator', 'listener');
create type public.queue_status as enum ('suggested', 'queued', 'playing', 'played', 'dismissed');
create type public.post_kind as enum ('listening', 'favourite', 'discovery', 'playlist', 'recommendation', 'dna', 'milestone', 'room');

-- ───────────── People ─────────────
-- Identity only: every signed-in user may read this table. Anything a user can hide lives in profile_details,
-- user_preferences, now_playing and listening_history, which have their own policies.
create table public.profiles (
  id uuid primary key references auth.users on delete cascade,
  username extensions.citext not null unique check (username ~ '^[a-z0-9_]{3,20}$'),
  display_name text not null check (char_length(display_name) between 1 and 40),
  avatar_url text check (char_length(avatar_url) < 500 and avatar_url ~ '^https?://[^ ]+/storage/v1/object/public/avatars/'),
  hue int not null default 265 check (hue between 0 and 360),
  visibility public.visibility not null default 'public',
  show_listening boolean not null default true,
  match_opt_in boolean not null default false,
  onboarded_at timestamptz,
  created_at timestamptz not null default now()
);
create table public.profile_details (
  user_id uuid primary key references public.profiles on delete cascade,
  bio text not null default '' check (char_length(bio) <= 240),
  location text not null default '' check (char_length(location) <= 60)
);
create table public.user_preferences (
  user_id uuid primary key references public.profiles on delete cascade,
  favourite_genres text[] not null default '{}' check (cardinality(favourite_genres) <= 20),
  favourite_artists text[] not null default '{}' check (cardinality(favourite_artists) <= 50),
  updated_at timestamptz not null default now()
);
-- Connection status only. The Apple Music user token stays inside MusicKit in the user's browser and is never stored here.
create table public.connected_music_accounts (
  user_id uuid not null references public.profiles on delete cascade,
  provider text not null check (provider in ('apple')),
  storefront text check (storefront ~ '^[a-z]{2}$'),
  can_play boolean not null default false,
  connected_at timestamptz not null default now(),
  primary key (user_id, provider)
);
create table public.follows (
  follower_id uuid not null references public.profiles on delete cascade,
  following_id uuid not null references public.profiles on delete cascade,
  status text not null default 'accepted' check (status in ('accepted', 'pending')),
  created_at timestamptz not null default now(),
  primary key (follower_id, following_id),
  check (follower_id <> following_id)
);
create index follows_following_idx on public.follows (following_id, status);
create table public.blocks (
  blocker_id uuid not null references public.profiles on delete cascade,
  blocked_id uuid not null references public.profiles on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);
create index blocks_blocked_idx on public.blocks (blocked_id);
-- Friends are people who follow each other.
create view public.friendships with (security_invoker = true) as
  select a.follower_id as user_id, a.following_id as friend_id, greatest(a.created_at, b.created_at) as since
  from public.follows a
  join public.follows b on b.follower_id = a.following_id and b.following_id = a.follower_id
  where a.status = 'accepted' and b.status = 'accepted';

-- ───────────── Catalogue ─────────────
-- Written only by the server (service role) or by seeds, so nobody can plant false metadata. Ids are "<provider>:<id>".
create table public.artists (
  id text primary key, provider text not null, name text not null, genres text[] not null default '{}',
  artwork_url text, updated_at timestamptz not null default now()
);
create table public.albums (
  id text primary key, provider text not null, title text not null, artist_id text references public.artists on delete set null,
  artist_name text not null, year int, artwork_url text, updated_at timestamptz not null default now()
);
create table public.songs (
  id text primary key, provider text not null check (provider in ('demo', 'apple')),
  title text not null, artist_name text not null,
  artist_id text references public.artists on delete set null,
  album_name text, album_id text references public.albums on delete set null,
  artwork_url text, duration_ms int not null check (duration_ms > 0),
  genres text[] not null default '{}', year int, url text,
  updated_at timestamptz not null default now()
);
create index songs_artist_idx on public.songs (artist_id);
create index songs_album_idx on public.songs (album_id);

create table public.listening_history (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles on delete cascade,
  song_id text not null references public.songs on delete cascade,
  room_id uuid,
  listened_ms int not null default 0 check (listened_ms between 0 and 36000000),
  played_at timestamptz not null default now()
);
create index history_user_idx on public.listening_history (user_id, played_at desc);
create table public.now_playing (
  user_id uuid primary key references public.profiles on delete cascade,
  song_id text not null references public.songs on delete cascade,
  room_id uuid,
  updated_at timestamptz not null default now()
);
create table public.saved_songs (
  user_id uuid not null references public.profiles on delete cascade,
  song_id text not null references public.songs on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, song_id)
);
create table public.recommendations (
  user_id uuid not null references public.profiles on delete cascade,
  song_id text not null references public.songs on delete cascade,
  category text not null, reason text not null default '',
  feedback text check (feedback in ('like', 'dislike')),
  created_at timestamptz not null default now(),
  primary key (user_id, song_id)
);
create table public.music_personality (
  user_id uuid primary key references public.profiles on delete cascade,
  headline text not null check (char_length(headline) <= 80),
  summary text not null check (char_length(summary) <= 600),
  source text not null default 'rules' check (source in ('rules', 'ai')),
  taste jsonb not null check (pg_column_size(taste) < 16000 and coalesce(
    jsonb_typeof(taste -> 'genres') = 'object' and jsonb_typeof(taste -> 'artists') = 'object' and jsonb_typeof(taste -> 'moods') = 'object'
    and jsonb_typeof(taste -> 'hours') = 'array' and jsonb_typeof(taste -> 'plays') = 'number', false)),
  computed_at timestamptz not null default now()
);

-- ───────────── Rooms ─────────────
create table public.listening_rooms (
  id uuid primary key default gen_random_uuid(),
  host_id uuid not null references public.profiles on delete cascade,
  title text not null check (char_length(title) between 1 and 60),
  description text not null default '' check (char_length(description) <= 200),
  is_private boolean not null default false,
  queue_mode text not null default 'open' check (queue_mode in ('open', 'suggest')),
  hue int not null default 265 check (hue between 0 and 360),
  current_item_id uuid, current_song_id text references public.songs on delete set null,
  is_playing boolean not null default false,
  started_at timestamptz,              -- when position 0 of the current song happened, while playing
  paused_ms int not null default 0,    -- position, while paused
  member_count int not null default 0,
  last_active_at timestamptz not null default now(),
  ended_at timestamptz, created_at timestamptz not null default now()
);
create index rooms_active_idx on public.listening_rooms (last_active_at desc) where ended_at is null and not is_private;
create table public.room_invites (
  room_id uuid primary key references public.listening_rooms on delete cascade,
  code text not null unique,
  created_at timestamptz not null default now()
);
create table public.room_participants (
  room_id uuid not null references public.listening_rooms on delete cascade,
  user_id uuid not null references public.profiles on delete cascade,
  role public.room_role not null default 'listener',
  muted boolean not null default false,
  joined_at timestamptz not null default now(), last_seen_at timestamptz not null default now(),
  primary key (room_id, user_id)
);
create index participants_user_idx on public.room_participants (user_id);
create table public.room_bans (
  room_id uuid not null references public.listening_rooms on delete cascade,
  user_id uuid not null references public.profiles on delete cascade,
  primary key (room_id, user_id)
);
create table public.room_queue (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.listening_rooms on delete cascade,
  song_id text not null references public.songs on delete cascade,
  added_by uuid references public.profiles on delete set null,
  status public.queue_status not null default 'queued',
  position double precision not null default extract(epoch from clock_timestamp()),
  vote_count int not null default 0,
  created_at timestamptz not null default now()
);
create index queue_room_idx on public.room_queue (room_id, status, position);
create table public.queue_votes (
  item_id uuid not null references public.room_queue on delete cascade,
  user_id uuid not null references public.profiles on delete cascade,
  primary key (item_id, user_id)
);

-- ───────────── Messages (room chat and direct messages share one table) ─────────────
create table public.conversations (
  id uuid primary key default gen_random_uuid(),
  last_message_at timestamptz not null default now(), created_at timestamptz not null default now()
);
create table public.conversation_members (
  conversation_id uuid not null references public.conversations on delete cascade,
  user_id uuid not null references public.profiles on delete cascade,
  last_read_at timestamptz not null default now(),
  primary key (conversation_id, user_id)
);
create index conversation_members_user_idx on public.conversation_members (user_id);
create table public.messages (
  id uuid primary key default gen_random_uuid(),
  room_id uuid references public.listening_rooms on delete cascade,
  conversation_id uuid references public.conversations on delete cascade,
  author_id uuid not null references public.profiles on delete cascade,
  body text not null default '' check (char_length(body) <= 1000),
  song_id text references public.songs on delete set null,
  deleted_at timestamptz, created_at timestamptz not null default now(),
  check (num_nonnulls(room_id, conversation_id) = 1)
);
create index messages_room_idx on public.messages (room_id, created_at desc) where room_id is not null;
create index messages_conversation_idx on public.messages (conversation_id, created_at desc) where conversation_id is not null;
create index messages_author_idx on public.messages (author_id, created_at desc);
create table public.message_reactions (
  message_id uuid not null references public.messages on delete cascade,
  user_id uuid not null references public.profiles on delete cascade,
  emoji text not null check (char_length(emoji) <= 16),
  created_at timestamptz not null default now(),
  primary key (message_id, user_id, emoji)
);

-- ───────────── Playlists ─────────────
create table public.playlists (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles on delete cascade,
  title text not null check (char_length(title) between 1 and 80),
  description text not null default '' check (char_length(description) <= 300),
  is_public boolean not null default true,
  hue int not null default 265 check (hue between 0 and 360),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index playlists_owner_idx on public.playlists (owner_id);
create index playlists_public_idx on public.playlists (updated_at desc) where is_public;
create table public.playlist_collaborators (
  playlist_id uuid not null references public.playlists on delete cascade,
  user_id uuid not null references public.profiles on delete cascade,
  created_at timestamptz not null default now(),
  primary key (playlist_id, user_id)
);
create index collaborators_user_idx on public.playlist_collaborators (user_id);
create table public.playlist_songs (
  id uuid primary key default gen_random_uuid(),
  playlist_id uuid not null references public.playlists on delete cascade,
  song_id text not null references public.songs on delete cascade,
  added_by uuid references public.profiles on delete set null,
  position double precision not null default extract(epoch from clock_timestamp()),
  created_at timestamptz not null default now(),
  unique (playlist_id, song_id)
);
create index playlist_songs_idx on public.playlist_songs (playlist_id, position);

-- ───────────── Feed ─────────────
create table public.social_posts (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references public.profiles on delete cascade,
  kind public.post_kind not null,
  body text not null default '' check (char_length(body) <= 500),
  song_id text references public.songs on delete set null,
  playlist_id uuid references public.playlists on delete set null,
  room_id uuid references public.listening_rooms on delete set null,
  payload jsonb not null default '{}' check (pg_column_size(payload) < 4000),
  like_count int not null default 0, comment_count int not null default 0,
  created_at timestamptz not null default now()
);
create index posts_recent_idx on public.social_posts (created_at desc);
create index posts_author_idx on public.social_posts (author_id, created_at desc);
-- One reaction per person per post. A plain like is '♥'.
create table public.post_likes (
  post_id uuid not null references public.social_posts on delete cascade,
  user_id uuid not null references public.profiles on delete cascade,
  emoji text not null default '♥' check (char_length(emoji) <= 16),
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);
create table public.post_comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.social_posts on delete cascade,
  author_id uuid not null references public.profiles on delete cascade,
  body text not null check (char_length(body) between 1 and 500),
  created_at timestamptz not null default now()
);
create index comments_post_idx on public.post_comments (post_id, created_at);
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles on delete cascade,
  actor_id uuid references public.profiles on delete cascade,
  type text not null, data jsonb not null default '{}',
  read_at timestamptz, created_at timestamptz not null default now()
);
create index notifications_user_idx on public.notifications (user_id, created_at desc);
create table public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.profiles on delete cascade,
  target_type text not null check (target_type in ('message', 'post', 'user', 'room', 'comment')),
  target_id uuid not null, reason text not null default '' check (char_length(reason) <= 500),
  created_at timestamptz not null default now()
);
