-- A profile photo is now the file's place in VYBEE's own storage ("<person>/<time>.webp") instead of a full address.
-- Before, an account could point its photo at any website, which then learned the internet address of everyone who saw it.
alter table public.profiles drop constraint profiles_avatar_url_check;
update public.profiles set avatar_url = regexp_replace(avatar_url, '^.*/storage/v1/object/public/avatars/', '') where avatar_url is not null;
update public.profiles set avatar_url = null where avatar_url !~ ('^' || id || '/[0-9]{1,16}\.webp$');
alter table public.profiles add constraint profiles_avatar_url_check check (avatar_url ~ ('^' || id || '/[0-9]{1,16}\.webp$'));
