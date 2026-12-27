-- Anyone can start a sign-up with somebody else's email. Without this, the password they chose would start working as
-- soon as the real owner opened the confirmation link. So a password set before the email is confirmed is thrown away,
-- and the owner chooses one afterwards (/finish-signup).
create function private.drop_unconfirmed_password() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  -- Accounts that are confirmed the moment they are made (by an administrator, or with confirmation switched off) keep theirs.
  if new.confirmation_sent_at is not null or new.created_at < now() - interval '1 minute' then new.encrypted_password := ''; end if;
  return new;
end $$;
revoke execute on function private.drop_unconfirmed_password() from public, anon, authenticated;
create trigger drop_unconfirmed_password before update on auth.users for each row
  when (old.email_confirmed_at is null and new.email_confirmed_at is not null)
  execute function private.drop_unconfirmed_password();
