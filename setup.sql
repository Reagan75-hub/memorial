-- Run this once in Supabase: SQL Editor > New query > paste > Run.
-- FIRST change the family code on the line marked CHANGE THIS.

create table public.settings (id int primary key default 1 check (id = 1), family_code text not null);
insert into public.settings (family_code) values ('CHANGE-ME-2026');  -- CHANGE THIS

create table public.family_members (user_id uuid primary key references auth.users on delete cascade);
create table public.admins (user_id uuid primary key references auth.users on delete cascade);

create table public.posts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  section text not null check (section in ('home','gallery','family','tributes')),
  author_name text not null check (char_length(trim(author_name)) between 1 and 80),
  title text check (char_length(title) <= 150),
  body text check (char_length(body) <= 5000),
  language text not null default 'English' check (language in ('English','Kiswahili','Dholuo','Other')),
  image_path text,
  created_at timestamptz not null default now(),
  check (image_path is null or image_path like user_id::text || '/%'),
  check (image_path is not null or char_length(trim(coalesce(body,''))) > 0)
);

-- These three tables have no policies, so the website cannot read or change them.
alter table public.settings enable row level security;
alter table public.family_members enable row level security;
alter table public.admins enable row level security;
alter table public.posts enable row level security;

create function public.is_admin() returns boolean language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.admins where user_id = auth.uid()) $$;

create function public.is_family() returns boolean language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.family_members where user_id = auth.uid()) $$;

create function public.join_family(code text) returns boolean language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null then return false; end if;
  if not exists (select 1 from public.settings s where lower(s.family_code) = lower(trim(code))) then return false; end if;
  insert into public.family_members (user_id) values (auth.uid()) on conflict do nothing;
  return true;
end $$;

revoke all on public.posts from anon, authenticated;
grant select on public.posts to anon, authenticated;
grant insert (section, author_name, title, body, language, image_path) on public.posts to authenticated;
grant update (author_name, title, body, language, image_path) on public.posts to authenticated;
grant delete on public.posts to authenticated;

create policy "anyone can read" on public.posts for select using (true);
create policy "family can add" on public.posts for insert to authenticated
  with check (user_id = auth.uid() and (public.is_family() or public.is_admin()));
create policy "owner or admin can edit" on public.posts for update to authenticated
  using (user_id = auth.uid() or public.is_admin())
  with check (user_id = auth.uid() or public.is_admin());
create policy "owner or admin can delete" on public.posts for delete to authenticated
  using (user_id = auth.uid() or public.is_admin());

-- Photo storage
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('photos', 'photos', true, 2097152, array['image/jpeg']);

create policy "family uploads own photos" on storage.objects for insert to authenticated
  with check (bucket_id = 'photos' and (public.is_admin()
              or (public.is_family() and (storage.foldername(name))[1] = auth.uid()::text)));
create policy "owner or admin sees photo rows" on storage.objects for select to authenticated
  using (bucket_id = 'photos' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));
create policy "owner or admin removes photos" on storage.objects for delete to authenticated
  using (bucket_id = 'photos' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));
