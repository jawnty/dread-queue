# Dread Queue

A shared horror watchlist for phones. Search for a movie or show and add it to the queue. Drag to reorder, and tick a checkbox once you've watched something. Tap any title for its page: poster, synopsis, trailer, where it's streaming, and links.

- **Front end:** plain HTML, CSS and JS with no build step (`index.html`, `app.js`, `style.css`).
- **Data:** a free Supabase database.
- **Queues and passcodes:** each queue (for example, one for the two of you and one for friends) has its own passcode, and a passcode only opens its own queue. Each person types their name once on their phone, and that name labels their votes and takes. Phones remember every queue they've opened. Tap the queue name at the top right to switch. Passcodes are checked inside the database (`supabase/schema.sql`), so the site's public key can't read or change anything without one.
- **Install on a phone:** open the site, then use Share › Add to Home Screen (iPhone) or ⋮ › Add to Home screen (Android).

## Setup (about 5 minutes)

1. Go to https://supabase.com, sign up (signing in with GitHub is easiest), and click **New project**. Pick any name and a region near you. You won't need the database password again.
2. When the project is ready, open **SQL Editor › New query** and paste in all of [`supabase/schema.sql`](supabase/schema.sql). **At the bottom, set the name and passcode for each queue** (it starts with `John & Carrie` and `Friends`; give each a different passcode), then click **Run**.
3. Click **Connect** (top of the project page), or open **Project Settings › API**. Copy the **Project URL** and the **anon / publishable key**. Both are safe to share. They go into `config.js`.

Then open the site, type your name and a passcode, and you're in. To open your second queue, tap the queue name at the top right and enter its passcode. To invite someone, send them the link and the passcode for the queue they should see.

## Movie search (optional)
Search, posters, synopsis, trailers and live "where to watch" come from [TMDB](https://www.themoviedb.org) (streaming data by JustWatch). Get a free API key at TMDB › Settings › API and put it in `config.js` as `TMDB_KEY`. Without a key, you can still paste YouTube links or add movies by hand. If your database was set up before December 5, 2026, run [`supabase/update-2-order.sql`](supabase/update-2-order.sql) once in the SQL Editor. It adds search data and queue order.

## Changing a passcode or adding a queue
Run this in Supabase's SQL Editor. An existing name changes that queue's passcode; a new name creates a new queue:
```sql
insert into dq_queues (name, pass_hash) values ('Friends', extensions.crypt('new passcode', extensions.gen_salt('bf')))
on conflict (name) do update set pass_hash = excluded.pass_hash;
```
Everyone is asked for the new passcode the next time they open the app.

## Notes
- Anyone with a queue's passcode can add, edit or delete any movie in that queue. It's meant for a trusted crew.
- **Inactivity:** free Supabase projects pause after about a week with no use. If that happens, open the Supabase dashboard and click **Restore**. Your data is kept.
- **Hosting:** any static host works. GitHub Pages serves it straight from this repo.
