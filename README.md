# Dread Queue

A shared horror watchlist for phones. It has your queue, suggestions from friends, what you've watched, each person's vote and verdict, where each title is streaming, trailers, ratings and notes.

- **Front end:** plain HTML, CSS and JS with no build step (`index.html`, `app.js`, `style.css`).
- **Data:** a free Supabase database.
- **Sign-in:** one shared passcode. Each person types their name once on their phone, and that name labels their votes and takes. The passcode is checked inside the database (`supabase/schema.sql`), so the site's public key can't read or change anything without it.
- **Install on a phone:** open the site, then use Share › Add to Home Screen (iPhone) or ⋮ › Add to Home screen (Android).

## Setup (about 5 minutes)

1. Go to https://supabase.com, sign up (signing in with GitHub is easiest), and click **New project**. Pick any name and a region near you. You won't need the database password again.
2. When the project is ready, open **SQL Editor › New query** and paste in all of [`supabase/schema.sql`](supabase/schema.sql). **On the last line, change `change-me-to-something-spooky` to your passcode**, then click **Run**.
3. Click **Connect** (top of the project page), or open **Project Settings › API**. Copy the **Project URL** and the **anon / publishable key**. Both are safe to share. They go into `config.js`.

Then open the site, type your name and the passcode, and you're in. To add Carrie or a friend, send them the link and the passcode.

## Changing the passcode
Run this in Supabase's SQL Editor:
```sql
update dq_config set pass_hash = extensions.crypt('new passcode', extensions.gen_salt('bf'));
```
Everyone is asked for the new passcode the next time they open the app.

## Notes
- Anyone with the passcode can add, edit or delete any movie. It's meant for a trusted crew.
- **Inactivity:** free Supabase projects pause after about a week with no use. If that happens, open the Supabase dashboard and click **Restore**. Your data is kept.
- **Hosting:** any static host works. GitHub Pages serves it straight from this repo.
