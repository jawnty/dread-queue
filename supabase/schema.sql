-- Dread Queue database setup (shared-passcode version).
-- 1. Change the passcode on the LAST line below.
-- 2. Paste this whole file into Supabase > SQL Editor > New query and press Run.
-- Safe to run again (it keeps your movies; it resets the passcode to the last line).
--
-- How it's protected: the tables are locked (row level security on, no policies),
-- so the public key alone can't read or write anything. Every read and write goes
-- through the functions below, and each one checks the passcode first.

create extension if not exists pgcrypto with schema extensions;

create table if not exists public.dq_config (
  id        int primary key default 1 check (id = 1),
  pass_hash text not null,
  tonight   uuid
);

create table if not exists public.dq_movies (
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
  added_by    text not null default '',
  added_at    timestamptz not null default now()
);

-- One row per person per movie, keyed by the name they entered.
create table if not exists public.dq_reactions (
  movie_id  uuid not null references public.dq_movies(id) on delete cascade,
  who       text not null check (char_length(who) between 1 and 40),
  pre       text not null default '' check (pre in ('','in','maybe','out')),
  post      text not null default '' check (post in ('','loved','fine','hated')),
  review    text not null default '' check (char_length(review) <= 2000),
  primary key (movie_id, who)
);

alter table public.dq_config    enable row level security;
alter table public.dq_movies    enable row level security;
alter table public.dq_reactions enable row level security;
revoke all on public.dq_config, public.dq_movies, public.dq_reactions from anon, authenticated;

create or replace function public.dq_ok(pass text) returns boolean
language sql stable security definer set search_path = public, extensions as $$
  select exists (select 1 from dq_config where pass_hash = crypt(coalesce(pass,''), pass_hash));
$$;
revoke execute on function public.dq_ok(text) from public, anon, authenticated;

create or replace function public.dq_check(pass text) returns boolean
language plpgsql security definer set search_path = public, extensions as $$
begin
  if not dq_ok(pass) then perform pg_sleep(1); return false; end if;  -- slows guessing
  return true;
end $$;

create or replace function public.dq_load(pass text) returns json
language plpgsql stable security definer set search_path = public, extensions as $$
begin
  if not dq_ok(pass) then raise exception 'bad passcode'; end if;
  return json_build_object(
    'movies',    coalesce((select json_agg(m) from dq_movies m), '[]'::json),
    'reactions', coalesce((select json_agg(r) from dq_reactions r), '[]'::json),
    'tonight',   (select tonight from dq_config where id = 1));
end $$;

-- Add (no id) or update (with id) a movie. Only the fields present in m change.
create or replace function public.dq_save_movie(pass text, m jsonb) returns uuid
language plpgsql security definer set search_path = public, extensions as $$
declare new_id uuid;
begin
  if not dq_ok(pass) then raise exception 'bad passcode'; end if;
  if m ? 'id' then
    update dq_movies set
      title      = coalesce(m->>'title', title),
      year       = coalesce(m->>'year', year),
      kind       = coalesce(m->>'kind', kind),
      where_to   = case when m ? 'where_to' then array(select jsonb_array_elements_text(m->'where_to')) else where_to end,
      price      = coalesce(m->>'price', price),
      trailer    = coalesce(m->>'trailer', trailer),
      rating     = coalesce(m->>'rating', rating),
      from_who   = coalesce(m->>'from_who', from_who),
      notes      = coalesce(m->>'notes', notes),
      status     = coalesce(m->>'status', status),
      watched_at = case when m ? 'watched_at' then (m->>'watched_at')::date else watched_at end
    where id = (m->>'id')::uuid
    returning id into new_id;
  else
    insert into dq_movies (title, year, kind, where_to, price, trailer, rating, from_who, notes, status, watched_at, added_by)
    values (m->>'title', coalesce(m->>'year',''), coalesce(m->>'kind','Feature'),
            array(select jsonb_array_elements_text(coalesce(m->'where_to','[]'::jsonb))),
            coalesce(m->>'price',''), coalesce(m->>'trailer',''), coalesce(m->>'rating',''),
            coalesce(m->>'from_who',''), coalesce(m->>'notes',''), coalesce(m->>'status','queue'),
            (m->>'watched_at')::date, left(coalesce(m->>'added_by',''), 40))
    returning id into new_id;
  end if;
  return new_id;
end $$;

create or replace function public.dq_delete_movie(pass text, movie uuid) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  if not dq_ok(pass) then raise exception 'bad passcode'; end if;
  delete from dq_movies where id = movie;
end $$;

-- Set one person's vote, verdict or take. A null argument leaves that field as it was.
create or replace function public.dq_react(pass text, movie uuid, person text, p_pre text default null, p_post text default null, p_review text default null) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  if not dq_ok(pass) then raise exception 'bad passcode'; end if;
  insert into dq_reactions as r (movie_id, who, pre, post, review)
  values (movie, left(trim(person), 40), coalesce(p_pre,''), coalesce(p_post,''), left(coalesce(p_review,''), 2000))
  on conflict (movie_id, who) do update set
    pre    = coalesce(p_pre, r.pre),
    post   = coalesce(p_post, r.post),
    review = coalesce(left(p_review, 2000), r.review);
end $$;

create or replace function public.dq_set_tonight(pass text, movie uuid) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  if not dq_ok(pass) then raise exception 'bad passcode'; end if;
  update dq_config set tonight = movie where id = 1;
end $$;

grant execute on function public.dq_check(text), public.dq_load(text), public.dq_save_movie(text, jsonb),
  public.dq_delete_movie(text, uuid), public.dq_react(text, uuid, text, text, text, text),
  public.dq_set_tonight(text, uuid) to anon, authenticated;

-- >>> YOUR PASSCODE: change the words in quotes, then Run. Share it only with your crew.
insert into public.dq_config (id, pass_hash) values (1, extensions.crypt('change-me-to-something-spooky', extensions.gen_salt('bf')))
on conflict (id) do update set pass_hash = excluded.pass_hash;
