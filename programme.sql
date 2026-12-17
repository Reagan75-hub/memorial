-- Run once in Supabase SQL Editor. Safe to run again. Adds Time and order to Programme items.
alter table public.posts add column if not exists prog_time text check (char_length(prog_time) <= 30);
alter table public.posts add column if not exists sort_order int not null default 0;

-- Allow a post that has a heading but no details (e.g. "Entrance hymn")
do $$
declare r record;
begin
  for r in select conname from pg_constraint
           where conrelid = 'public.posts'::regclass and contype = 'c'
             and pg_get_constraintdef(oid) like '%image_path IS NOT NULL%'
             and pg_get_constraintdef(oid) like '%char_length%'
  loop execute format('alter table public.posts drop constraint %I', r.conname); end loop;
end $$;
alter table public.posts add constraint posts_has_content check (
  image_path is not null or char_length(trim(coalesce(body,''))) > 0 or char_length(trim(coalesce(title,''))) > 0);

grant insert (prog_time, sort_order) on public.posts to authenticated;
grant update (prog_time, sort_order) on public.posts to authenticated;
