-- Run once in Supabase SQL Editor. Safe to run again. Counts visits (one small row per day, no names) for the admin panel.
create table if not exists public.visit_days (
  day date primary key,
  visits int not null default 0,
  new_browsers int not null default 0
);
alter table public.visit_days enable row level security;
revoke all on public.visit_days from anon, authenticated;

create or replace function public.record_visit(is_new boolean) returns void language plpgsql security definer set search_path = ''
as $$
declare d date := (now() at time zone 'Africa/Nairobi')::date;
begin
  insert into public.visit_days (day, visits, new_browsers) values (d, 1, case when is_new then 1 else 0 end)
  on conflict (day) do update set visits = public.visit_days.visits + 1,
    new_browsers = public.visit_days.new_browsers + case when is_new then 1 else 0 end;
end $$;
revoke all on function public.record_visit(boolean) from public;
grant execute on function public.record_visit(boolean) to anon, authenticated;

create or replace function public.visit_stats() returns json language plpgsql stable security definer set search_path = ''
as $$
declare d date := (now() at time zone 'Africa/Nairobi')::date;
begin
  if not public.is_admin() then return null; end if;
  return json_build_object(
    'today', coalesce((select visits from public.visit_days where day = d), 0),
    'unique', coalesce((select sum(new_browsers) from public.visit_days), 0),
    'joined', (select count(*) from public.family_members),
    'days', coalesce((select json_agg(x) from (select day, visits from public.visit_days order by day desc limit 14) x), '[]'::json));
end $$;
revoke all on function public.visit_stats() from public, anon;
grant execute on function public.visit_stats() to authenticated;
