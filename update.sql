-- Run in Supabase SQL Editor, after setup.sql. Safe to run more than once.
alter table public.posts drop constraint if exists posts_section_check;
alter table public.posts add constraint posts_section_check
  check (section in ('home','programme','gallery','family','tributes'));
drop policy if exists "only admin adds programme" on public.posts;
drop policy if exists "owner or admin can edit" on public.posts;
drop policy if exists "family can edit" on public.posts;
create policy "family can edit" on public.posts for update to authenticated
  using (public.is_family() or public.is_admin())
  with check (public.is_family() or public.is_admin());

-- Allow pictures, PDF, documents, audio and video, up to 10 MB each
update storage.buckets set file_size_limit = 10485760, allowed_mime_types = array[
  'image/jpeg','image/png','image/gif','image/webp','image/heic','image/heif','image/bmp',
  'application/pdf','text/plain',
  'application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint','application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'audio/mpeg','audio/mp4','audio/ogg','video/mp4','video/3gpp']
where id = 'photos';
