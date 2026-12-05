# Dread Queue

A shared horror watchlist for phones. It has your queue, suggestions from friends, what you've watched, each person's vote and verdict, where each title is streaming, trailers, ratings and notes.

- **Front end:** plain HTML, CSS and JS with no build step (`index.html`, `app.js`, `style.css`). It's hosted free on Vercel.
- **Sign-in and data:** Supabase (free tier). Sign-in uses an emailed magic link, or a code typed from the email. Only emails on the crew list can see or change anything, and that rule is enforced in the database (`supabase/schema.sql`).
- **Install on a phone:** open the site, then use Share › Add to Home Screen (iPhone) or ⋮ › Add to Home screen (Android).

## One-time setup

Everything here is free. It takes about 20 minutes.

### 1. Create the database (Supabase)
1. Go to https://supabase.com, sign up (signing in with GitHub is easiest), and click **New project**. Pick any name, a region near you and a database password (you won't need the password again).
2. When the project is ready, open **SQL Editor › New query**. Paste in all of [`supabase/schema.sql`](supabase/schema.sql).
3. Near the bottom of that file, replace `you@example.com` and `carrie@example.com` with your two real email addresses, in lowercase. Click **Run**.
4. Click **Connect** (top of the project page), or open **Project Settings › API**. Copy the **Project URL** and the **anon / publishable key**. Put them into `config.js`, either by editing it on GitHub (pencil icon) or by sending them to Claude to commit. The anon key is meant to be public; the database rules protect your data.

### 2. Let Supabase email anyone (Gmail SMTP)
Supabase's built-in email only sends to members of your Supabase team, so Carrie and friends would never get their links. Send through your own Gmail instead:
1. Your Google account needs 2-Step Verification turned on. Then go to https://myaccount.google.com/apppasswords, create an app password named "Dread Queue", and copy the 16-character password.
2. In Supabase, open **Authentication › Emails › SMTP Settings** and turn on **Enable custom SMTP**:
   - Sender email: your Gmail address. Sender name: `Dread Queue`
   - Host: `smtp.gmail.com`. Port: `465`
   - Username: your Gmail address. Password: the app password
3. Optional but recommended: in **Authentication › Emails › Templates › Magic Link**, add this line to the message: `Or type this code in the app: {{ .Token }}`. This helps when a phone opens the link in a different browser.

### 3. Put the site online (Vercel)
1. Go to https://vercel.com and sign up with GitHub (the Hobby plan is free).
2. Click **Add New › Project**, import `dread-queue`, leave every setting as it is (Framework: Other, no build command), and click **Deploy**.
3. Copy the site address it gives you, such as `https://dread-queue.vercel.app`.

### 4. Tell Supabase your site address
In Supabase, open **Authentication › URL Configuration**:
- **Site URL:** your Vercel address
- **Redirect URLs:** add `https://YOUR-SITE.vercel.app/**`

### 5. Sign in
Open the site, enter your email and tap the link in the email. Carrie does the same. To add friends, open **Crew** in the app, add their email and send them the site link.

## Notes
- **Roles:** an *admin* can edit or delete anything and manage the crew. A *friend* can add movies (they go to Suggestions by default), vote, write takes and edit only their own entries.
- **Inactivity:** free Supabase projects pause after about a week with no use. If that happens, open the Supabase dashboard and click **Restore**.
- **Updates:** every push to `main` redeploys automatically on Vercel.
