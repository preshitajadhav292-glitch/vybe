-- YouTube allows about 100 searches a day for the whole app, so an answer is kept and shared by everyone.
-- Only the server may use any of this (it holds the secret key).
create table public.youtube_searches (
  q text primary key check (char_length(q) <= 120),
  songs jsonb,                                  -- null until YouTube has answered for the first time
  found_at timestamptz, claimed_at timestamptz  -- claimed_at: a server is asking YouTube right now
);
create table public.youtube_search_use (
  user_id uuid not null references public.profiles on delete cascade, day date not null, searches int not null default 0,
  primary key (user_id, day)
);
alter table public.youtube_searches enable row level security;
alter table public.youtube_search_use enable row level security;
revoke all on public.youtube_searches, public.youtube_search_use from anon, authenticated;
grant all on public.youtube_searches, public.youtube_search_use to service_role;

-- Says what to do about a search: "hit" (use these songs), "search" (ask YouTube, then call youtube_search_end),
-- "wait" (somebody is asking already) or "limit" (this person has used their share of the day).
-- An answer is fresh for 7 days. YouTube allows keeping details for 30, so older ones are only a fallback, and then deleted.
create function public.youtube_search_begin(p_user uuid, p_q text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare s public.youtube_searches; today date := (now() at time zone 'America/Los_Angeles')::date; -- when YouTube's own day starts
begin
  delete from public.youtube_searches where found_at < now() - interval '30 days';
  delete from public.youtube_search_use where day < today - 7;
  insert into public.youtube_searches (q) values (p_q) on conflict do nothing;
  select * into s from public.youtube_searches where q = p_q for update;
  if s.found_at > now() - interval '7 days' then return jsonb_build_object('state', 'hit', 'songs', s.songs); end if;
  if s.claimed_at > now() - interval '15 seconds' then return jsonb_build_object('state', 'wait'); end if;
  insert into public.youtube_search_use as u (user_id, day, searches) values (p_user, today, 1)
    on conflict (user_id, day) do update set searches = u.searches + 1 where u.searches < 25;
  if not found then return jsonb_build_object('state', 'limit', 'songs', s.songs); end if;
  update public.youtube_searches set claimed_at = now() where q = p_q;
  return jsonb_build_object('state', 'search', 'songs', s.songs);
end $$;

-- p_songs is null when YouTube didn't answer, so the next person can try again.
create function public.youtube_search_end(p_q text, p_songs jsonb) returns void language sql security definer set search_path = '' as $$
  update public.youtube_searches set claimed_at = null, songs = coalesce(p_songs, songs), found_at = case when p_songs is null then found_at else now() end where q = p_q;
  delete from public.youtube_searches where q = p_q and songs is null;
$$;
revoke execute on function public.youtube_search_begin(uuid, text), public.youtube_search_end(text, jsonb) from public, anon, authenticated;
grant execute on function public.youtube_search_begin(uuid, text), public.youtube_search_end(text, jsonb) to service_role;
