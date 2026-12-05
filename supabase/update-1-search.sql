-- Dread Queue update 1: movie search and auto-fill.
-- Paste into Supabase > SQL Editor > New query and press Run. Safe to run again.
-- It adds a column for posters, synopsis and links. It doesn't touch your movies or passcodes.

alter table public.dq_movies add column if not exists meta jsonb not null default '{}'::jsonb;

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
      meta       = case when jsonb_typeof(m->'meta') = 'object' then m->'meta' else meta end
    where id = (m->>'id')::uuid and queue_id = q
    returning id into new_id;
  else
    insert into dq_movies (queue_id, title, year, kind, where_to, price, trailer, rating, from_who, notes, status, watched_at, added_by, meta)
    values (q, m->>'title', coalesce(m->>'year',''), coalesce(m->>'kind','Feature'),
            array(select jsonb_array_elements_text(coalesce(m->'where_to','[]'::jsonb))),
            coalesce(m->>'price',''), coalesce(m->>'trailer',''), coalesce(m->>'rating',''),
            coalesce(m->>'from_who',''), coalesce(m->>'notes',''), coalesce(m->>'status','queue'),
            (m->>'watched_at')::date, left(coalesce(m->>'added_by',''), 40),
            case when jsonb_typeof(m->'meta') = 'object' then m->'meta' else '{}'::jsonb end)
    returning id into new_id;
  end if;
  return new_id;
end $$;

