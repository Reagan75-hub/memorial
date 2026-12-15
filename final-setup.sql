-- ONE-TIME SETUP: run once in Supabase SQL Editor (contributions + treasurer code). Safe to run again.
-- Contributions page. Run in Supabase SQL Editor after update.sql. Safe to run more than once.
create table if not exists public.treasurers (user_id uuid primary key references auth.users on delete cascade);
alter table public.treasurers enable row level security;

create or replace function public.is_treasurer() returns boolean language sql stable security definer set search_path = ''
as $$ select public.is_admin() or exists (select 1 from public.treasurers where user_id = auth.uid()) $$;

create table if not exists public.fund (
  id int primary key default 1 check (id = 1),
  treasurer_name text not null default '',
  phone text not null default '',
  phone_name text not null default '',
  target int not null default 0 check (target >= 0)
);
insert into public.fund (id) values (1) on conflict do nothing;

create table if not exists public.contributions (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 1 and 80),
  family_position text not null default '' check (char_length(family_position) <= 40),
  pledge int not null default 0 check (pledge between 0 and 10000000),
  amount int not null default 0 check (amount between 0 and 10000000),
  status text not null default 'paid' check (status in ('paid','pledged')),
  created_at timestamptz not null default now()
);

alter table public.contributions add column if not exists family_position text not null default '' check (char_length(family_position) <= 40);

alter table public.contributions add column if not exists pledge int not null default 0 check (pledge between 0 and 10000000);
alter table public.contributions drop constraint if exists contributions_amount_check;
alter table public.contributions add constraint contributions_amount_check check (amount between 0 and 10000000);

alter table public.fund enable row level security;
alter table public.contributions enable row level security;
revoke all on public.fund, public.contributions from anon, authenticated;
grant select, update on public.fund to authenticated;
grant select, insert, update, delete on public.contributions to authenticated;

drop policy if exists "family sees fund" on public.fund;
create policy "family sees fund" on public.fund for select to authenticated
  using (public.is_family() or public.is_treasurer());
drop policy if exists "treasurer edits fund" on public.fund;
create policy "treasurer edits fund" on public.fund for update to authenticated
  using (public.is_treasurer()) with check (public.is_treasurer());
drop policy if exists "family sees contributions" on public.contributions;
create policy "family sees contributions" on public.contributions for select to authenticated
  using (public.is_family() or public.is_treasurer());
drop policy if exists "treasurer manages contributions" on public.contributions;
create policy "treasurer manages contributions" on public.contributions for all to authenticated
  using (public.is_treasurer()) with check (public.is_treasurer());

-- Starting details (only filled while still empty, so later edits are never overwritten)
update public.fund set treasurer_name = 'Dennis Ouko', phone = '0700114656'
where id = 1 and treasurer_name = '' and phone = '';

-- First records (only added while the list is empty). pledge = promised, amount = paid so far
insert into public.contributions (name, family_position, pledge, amount, created_at)
select v.n, v.fp, v.p, v.a, now() + v.o * interval '1 second' from (values ('Dennis Ouko','Treasurer',10000,10000,0),('Francis Odero','',10000,10000,1),('Kennedy Odero','',10000,2000,2)) as v(n,fp,p,a,o)
where not exists (select 1 from public.contributions);

-- Dennis's position, if his record was already added without it
update public.contributions set family_position = 'Treasurer' where name = 'Dennis Ouko' and family_position = '';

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
