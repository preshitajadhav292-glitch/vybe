-- Songs can now come from Audius and YouTube as well. Rows are still written only by the server or the seed.
alter table public.songs drop constraint songs_provider_check;
alter table public.songs add constraint songs_provider_check check (provider in ('demo', 'apple', 'audius', 'youtube'));
