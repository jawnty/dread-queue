-- Dread Queue database setup.
-- Paste this whole file into Supabase > SQL Editor > New query, edit the two
-- emails at the bottom, and press Run. Safe to run again.

create extension if not exists pgcrypto;

-- Who may use the app. Only these emails can see or change anything.
create table if not exists public.members (
  email      text primary key check (email = lower(email)),
  user_id    uuid unique references auth.users(id) on delete set null,
  name       text not null default '',
  role       text not null default 'friend' check (role in ('admin','friend')),
  added_at   timestamptz not null default now()
);

create table if not exists public.movies (
  id          uuid primary key default gen_random_uuid(),
  title       text not null check (char_length(title) between 1 and 120),
  year        text not null default '',
  kind        text not null default 'Feature',
  where_to    text[] not null default '{}',
  price       text not null default '',
  trailer     text not null default '',
  rating      text not null default '',
  from_who    text not null default '',
  notes       text not null default '' check (char_length(notes) <= 2000),
  status      text not null default 'queue' check (status in ('queue','suggested','watched')),
  watched_at  date,
  added_by    uuid default auth.uid() references auth.users(id) on delete set null,
  added_at    timestamptz not null default now()
);

-- One row per person per movie: their vote before, verdict after, and their take.
create table if not exists public.reactions (
  movie_id  uuid not null references public.movies(id) on delete cascade,
  user_id   uuid not null default auth.uid() references auth.users(id) on delete cascade,
  pre       text not null default '' check (pre in ('','in','maybe','out')),
  post      text not null default '' check (post in ('','loved','fine','hated')),
  review    text not null default '' check (char_length(review) <= 2000),
  updated_at timestamptz not null default now(),
  primary key (movie_id, user_id)
);

-- Tonight's pick (a single row).
create table if not exists public.app_state (
  id       int primary key default 1 check (id = 1),
  tonight  uuid references public.movies(id) on delete set null
);
insert into public.app_state (id) values (1) on conflict do nothing;

-- Helpers used by the access rules.
create or replace function public.is_member() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from members where email = lower(coalesce(auth.jwt()->>'email','')));
$$;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from members where email = lower(coalesce(auth.jwt()->>'email','')) and role = 'admin');
$$;

-- Called by the app after sign-in: links the signed-in account to its member row.
create or replace function public.claim_membership(display_name text default null)
returns public.members
language plpgsql security definer set search_path = public as $$
declare m members;
begin
  update members
     set user_id = auth.uid(),
         name = case when coalesce(display_name,'') <> '' then left(display_name, 40) else name end
   where email = lower(coalesce(auth.jwt()->>'email',''))
  returning * into m;
  return m;
end $$;

alter table public.members   enable row level security;
alter table public.movies    enable row level security;
alter table public.reactions enable row level security;
alter table public.app_state enable row level security;

drop policy if exists "members read"   on public.members;
drop policy if exists "admins manage"  on public.members;
create policy "members read"  on public.members for select using (public.is_member());
create policy "admins manage" on public.members for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists "movies read"   on public.movies;
drop policy if exists "movies add"    on public.movies;
drop policy if exists "movies change" on public.movies;
drop policy if exists "movies remove" on public.movies;
create policy "movies read"   on public.movies for select using (public.is_member());
create policy "movies add"    on public.movies for insert with check (public.is_member() and added_by = auth.uid());
create policy "movies change" on public.movies for update using (public.is_admin() or added_by = auth.uid());
create policy "movies remove" on public.movies for delete using (public.is_admin() or added_by = auth.uid());

drop policy if exists "reactions read" on public.reactions;
drop policy if exists "reactions own"  on public.reactions;
create policy "reactions read" on public.reactions for select using (public.is_member());
create policy "reactions own"  on public.reactions for all
  using (public.is_member() and user_id = auth.uid())
  with check (public.is_member() and user_id = auth.uid());

drop policy if exists "state read"   on public.app_state;
drop policy if exists "state change" on public.app_state;
create policy "state read"   on public.app_state for select using (public.is_member());
create policy "state change" on public.app_state for update using (public.is_member());

-- Live updates on every phone.
do $$ begin
  alter publication supabase_realtime add table public.movies, public.reactions, public.app_state, public.members;
exception when duplicate_object then null; end $$;

-- >>> EDIT THESE TWO LINES: your email and Carrie's (lowercase). Admins can invite friends from the app.
insert into public.members (email, name, role) values
  ('you@example.com',    'John',   'admin'),
  ('carrie@example.com', 'Carrie', 'admin')
on conflict (email) do update set role = excluded.role, name = excluded.name;
