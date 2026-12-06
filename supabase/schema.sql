-- Dread Queue database setup (shared-passcode version, several queues).
-- 1. At the BOTTOM, set a name and passcode for each queue (e.g. one for you two, one for friends).
-- 2. Paste this whole file into Supabase > SQL Editor > New query and press Run.
-- Safe to run again: it keeps your movies and resets each listed queue's passcode.
--
-- How it's protected: the tables are locked (row level security on, no policies),
-- so the public key alone can't read or write anything. Every read and write goes
-- through the functions below, and each one checks the passcode first. A passcode
-- only opens its own queue.

create extension if not exists pgcrypto with schema extensions;

create table if not exists public.dq_queues (
  id        uuid primary key default gen_random_uuid(),
  name      text not null unique check (char_length(name) between 1 and 40),
  pass_hash text not null,
  tonight   uuid
);

create table if not exists public.dq_movies (
  id          uuid primary key default gen_random_uuid(),
  queue_id    uuid not null references public.dq_queues(id) on delete cascade,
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
alter table public.dq_movies add column if not exists meta jsonb not null default '{}'::jsonb;
alter table public.dq_movies add column if not exists pos double precision;

-- One row per person per movie, keyed by the name they entered.
create table if not exists public.dq_reactions (
  movie_id  uuid not null references public.dq_movies(id) on delete cascade,
  who       text not null check (char_length(who) between 1 and 40),
  pre       text not null default '' check (pre in ('','in','maybe','out')),
  post      text not null default '' check (post in ('','loved','fine','hated')),
  review    text not null default '' check (char_length(review) <= 2000),
  primary key (movie_id, who)
);

alter table public.dq_queues    enable row level security;
alter table public.dq_movies    enable row level security;
alter table public.dq_reactions enable row level security;
revoke all on public.dq_queues, public.dq_movies, public.dq_reactions from anon, authenticated;

create index if not exists dq_movies_queue on public.dq_movies(queue_id);

-- Which queue a passcode opens (null if none). Passcodes should differ between queues.
create or replace function public.dq_queue_for(pass text) returns uuid
language sql stable security definer set search_path = public, extensions as $$
  select id from dq_queues where pass_hash = crypt(coalesce(pass,''), pass_hash) limit 1;
$$;
revoke execute on function public.dq_queue_for(text) from public, anon, authenticated;

create or replace function public.dq_need(pass text) returns uuid
language plpgsql stable security definer set search_path = public, extensions as $$
declare q uuid := dq_queue_for(pass);
begin
  if q is null then raise exception 'bad passcode'; end if;
  return q;
end $$;
revoke execute on function public.dq_need(text) from public, anon, authenticated;

-- Returns {id, name} of the queue, or null after a 1-second pause (slows guessing).
create or replace function public.dq_check(pass text) returns json
language plpgsql security definer set search_path = public, extensions as $$
declare q dq_queues;
begin
  select * into q from dq_queues where id = dq_queue_for(pass);
  if q.id is null then perform pg_sleep(1); return null; end if;
  return json_build_object('id', q.id, 'name', q.name);
end $$;

create or replace function public.dq_load(pass text) returns json
language plpgsql stable security definer set search_path = public, extensions as $$
declare q uuid := dq_need(pass);
begin
  return json_build_object(
    'queue',     (select name from dq_queues where id = q),
    'movies',    coalesce((select json_agg(m) from dq_movies m where m.queue_id = q), '[]'::json),
    'reactions', coalesce((select json_agg(r) from dq_reactions r join dq_movies m on m.id = r.movie_id where m.queue_id = q), '[]'::json),
    'tonight',   (select tonight from dq_queues where id = q));
end $$;

-- Add (no id) or update (with id) a movie. Only the fields present in m change.
create or replace function public.dq_save_movie(pass text, m jsonb) returns uuid
language plpgsql security definer set search_path = public, extensions as $$
declare q uuid := dq_need(pass); new_id uuid;
begin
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
      watched_at = case when m ? 'watched_at' then (m->>'watched_at')::date else watched_at end,
      meta       = case when jsonb_typeof(m->'meta') = 'object' then m->'meta' else meta end,
      pos        = coalesce((m->>'pos')::double precision, pos)
    where id = (m->>'id')::uuid and queue_id = q
    returning id into new_id;
  else
    insert into dq_movies (queue_id, title, year, kind, where_to, price, trailer, rating, from_who, notes, status, watched_at, added_by, meta, pos)
    values (q, m->>'title', coalesce(m->>'year',''), coalesce(m->>'kind','Feature'),
            array(select jsonb_array_elements_text(coalesce(m->'where_to','[]'::jsonb))),
            coalesce(m->>'price',''), coalesce(m->>'trailer',''), coalesce(m->>'rating',''),
            coalesce(m->>'from_who',''), coalesce(m->>'notes',''), coalesce(m->>'status','queue'),
            (m->>'watched_at')::date, left(coalesce(m->>'added_by',''), 40),
            case when jsonb_typeof(m->'meta') = 'object' then m->'meta' else '{}'::jsonb end,
            coalesce((m->>'pos')::double precision, (select coalesce(max(pos), 0) + 1 from dq_movies where queue_id = q)))
    returning id into new_id;
  end if;
  return new_id;
end $$;

-- Save the queue order: ids in the order they should appear.
create or replace function public.dq_reorder(pass text, ids uuid[]) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare q uuid := dq_need(pass);
begin
  update dq_movies d set pos = t.ord
    from unnest(ids) with ordinality as t(id, ord)
   where d.id = t.id and d.queue_id = q;
end $$;

create or replace function public.dq_delete_movie(pass text, movie uuid) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare q uuid := dq_need(pass);
begin
  delete from dq_movies where id = movie and queue_id = q;
end $$;

-- Set one person's vote, verdict or take. A null argument leaves that field as it was.
create or replace function public.dq_react(pass text, movie uuid, person text, p_pre text default null, p_post text default null, p_review text default null) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare q uuid := dq_need(pass);
begin
  if not exists (select 1 from dq_movies where id = movie and queue_id = q) then raise exception 'not in this queue'; end if;
  insert into dq_reactions as r (movie_id, who, pre, post, review)
  values (movie, left(trim(person), 40), coalesce(p_pre,''), coalesce(p_post,''), left(coalesce(p_review,''), 2000))
  on conflict (movie_id, who) do update set
    pre    = coalesce(p_pre, r.pre),
    post   = coalesce(p_post, r.post),
    review = coalesce(left(p_review, 2000), r.review);
end $$;

create or replace function public.dq_set_tonight(pass text, movie uuid) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare q uuid := dq_need(pass);
begin
  update dq_queues set tonight = (select id from dq_movies where id = movie and queue_id = q) where id = q;
end $$;

-- Rename the queue this passcode opens.
create or replace function public.dq_rename_queue(pass text, new_name text) returns json
language plpgsql security definer set search_path = public, extensions as $$
declare q uuid := dq_need(pass); n text := left(trim(coalesce(new_name,'')), 40);
begin
  if n = '' then raise exception 'Give the queue a name.'; end if;
  if exists (select 1 from dq_queues where lower(name) = lower(n) and id <> q) then raise exception 'Another queue already has that name.'; end if;
  update dq_queues set name = n where id = q;
  return json_build_object('id', q, 'name', n);
end $$;

-- Make a new queue. Only someone who already has a working passcode can do this.
create or replace function public.dq_create_queue(pass text, new_name text, new_pass text) returns json
language plpgsql security definer set search_path = public, extensions as $$
declare q uuid := dq_need(pass); n text := left(trim(coalesce(new_name,'')), 40); p text := trim(coalesce(new_pass,'')); id uuid;
begin
  if n = '' then raise exception 'Give the queue a name.'; end if;
  if char_length(p) < 4 then raise exception 'Use a passcode of at least 4 characters.'; end if;
  if exists (select 1 from dq_queues where lower(name) = lower(n)) then raise exception 'Another queue already has that name.'; end if;
  if dq_queue_for(p) is not null then perform pg_sleep(1); raise exception 'That passcode is already used by another queue. Pick a different one.'; end if;
  if (select count(*) from dq_queues) >= 50 then raise exception 'That''s a lot of queues already.'; end if;
  insert into dq_queues (name, pass_hash) values (n, crypt(p, gen_salt('bf'))) returning dq_queues.id into id;
  return json_build_object('id', id, 'name', n);
end $$;

grant execute on function public.dq_rename_queue(text, text), public.dq_create_queue(text, text, text) to anon, authenticated;

grant execute on function public.dq_check(text), public.dq_load(text), public.dq_save_movie(text, jsonb),
  public.dq_delete_movie(text, uuid), public.dq_react(text, uuid, text, text, text, text),
  public.dq_set_tonight(text, uuid), public.dq_reorder(text, uuid[]) to anon, authenticated;

-- >>> YOUR QUEUES: one line per queue, as ('Queue name', 'its passcode').
-- Use a different passcode for each. Share each passcode only with that queue's crew.
-- Add more lines for more queues. Then Run.
insert into public.dq_queues (name, pass_hash)
select name, extensions.crypt(pass, extensions.gen_salt('bf')) from (values
  ('John & Carrie', 'change-me-our-passcode'),
  ('Friends',       'change-me-friends-passcode')
) as v(name, pass)
on conflict (name) do update set pass_hash = excluded.pass_hash;
