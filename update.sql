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
