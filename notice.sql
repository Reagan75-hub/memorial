-- Run once in Supabase SQL Editor. Safe to run again. A short note shown under the countdown (admin edits it on the site).
create table if not exists public.notice (
  id int primary key default 1 check (id = 1),
  message text not null default '' check (char_length(message) <= 200)
);
insert into public.notice (id) values (1) on conflict do nothing;
alter table public.notice enable row level security;
revoke all on public.notice from anon, authenticated;
grant select on public.notice to anon, authenticated;
grant update (message) on public.notice to authenticated;
drop policy if exists "everyone reads notice" on public.notice;
create policy "everyone reads notice" on public.notice for select to anon, authenticated using (true);
drop policy if exists "admin edits notice" on public.notice;
create policy "admin edits notice" on public.notice for update to authenticated
  using (public.is_admin()) with check (public.is_admin());
