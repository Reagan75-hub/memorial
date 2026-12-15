-- Run in Supabase SQL Editor. Safe to run again. Lets the treasurer sign in with one code.
alter table public.settings add column if not exists treasurer_code text not null default '';

create or replace function public.join_treasurer(code text) returns boolean language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null then return false; end if;
  if length(trim(code)) < 4 then return false; end if;
  if not exists (select 1 from public.settings s where s.treasurer_code <> '' and lower(s.treasurer_code) = lower(trim(code))) then return false; end if;
  insert into public.family_members (user_id) values (auth.uid()) on conflict do nothing;
  insert into public.treasurers (user_id) values (auth.uid()) on conflict do nothing;
  return true;
end $$;
revoke all on function public.join_treasurer(text) from public, anon;
grant execute on function public.join_treasurer(text) to authenticated;

-- Set the treasurer code (change the words between the quotes, at least 4 characters):
update public.settings set treasurer_code = 'CHANGE-ME-TREASURER' where treasurer_code = '';
