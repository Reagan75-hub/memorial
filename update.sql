-- Run in Supabase SQL Editor, after setup.sql. Safe to run more than once.
alter table public.posts drop constraint if exists posts_section_check;
alter table public.posts add constraint posts_section_check
  check (section in ('home','programme','gallery','family','tributes'));
drop policy if exists "only admin adds programme" on public.posts;
drop policy if exists "owner or admin can edit" on public.posts;
drop policy if exists "family can edit" on public.posts;
create policy "family can edit" on public.posts for update to authenticated
  using (public.is_admin() or (public.is_family() and (section <> 'tributes' or user_id = auth.uid())))
  with check (public.is_admin() or (public.is_family() and (section <> 'tributes' or user_id = auth.uid())));

-- Allow pictures, PDF, documents, audio and video, up to 10 MB each
update storage.buckets set file_size_limit = 10485760, allowed_mime_types = array[
  'image/jpeg','image/png','image/gif','image/webp','image/heic','image/heif','image/bmp',
  'application/pdf','text/plain',
  'application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint','application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'audio/mpeg','audio/mp4','audio/ogg','video/mp4','video/3gpp']
where id = 'photos';

-- Lets a signed-in admin change their own email from the website
create or replace function public.admin_change_email(new_email text, current_password text)
returns text language plpgsql security definer set search_path = ''
as $$
declare mail text := lower(trim(new_email));
begin
  if not public.is_admin() then return 'Only the admin can do this.'; end if;
  if not exists (select 1 from auth.users u where u.id = auth.uid()
                 and u.encrypted_password = extensions.crypt(current_password, u.encrypted_password))
  then return 'The current password is wrong.'; end if;
  if mail !~ '^[^@ ]+@[^@ ]+\.[^@ ]+$' then return 'That email does not look right.'; end if;
  if exists (select 1 from auth.users u where lower(u.email) = mail and u.id <> auth.uid())
  then return 'That email is already used.'; end if;
  update auth.users set email = mail, updated_at = now() where id = auth.uid();
  update auth.identities set identity_data = jsonb_set(identity_data, '{email}', to_jsonb(mail))
    where user_id = auth.uid() and provider = 'email';
  return 'ok';
end $$;
revoke all on function public.admin_change_email(text, text) from public, anon;
grant execute on function public.admin_change_email(text, text) to authenticated;
