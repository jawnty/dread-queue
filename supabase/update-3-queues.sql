-- Dread Queue update 3: create and rename queues from the app.
-- Paste into Supabase > SQL Editor > New query and press Run. Safe to run again.
-- It doesn't touch your movies or passcodes.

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
