# Setup and deployment

## Supabase

1. Create a Supabase project. Run the SQL files in [supabase/migrations](../supabase/migrations/) in order in the SQL Editor.
2. In Authentication, enable sign-ups and email/password sign-in, disable email confirmation and anonymous sign-ins, and set a minimum password length of eight characters. The app uses names to generate internal `.invalid` email addresses; confirm each applicant's identity before approving them.
3. Copy `.env.example` to `.env.local` and fill in the project URL and publishable key. Add the server secret if you need administrator password resets locally, then restart Vite. Never put the server secret in a `VITE_` variable.
4. Sign up for an account. Find its ID in Authentication → Users and promote that account in the SQL Editor:

   ```sql
   select id, name, status from public.members where status = 'pending';

   update public.members
   set status = 'active', role = 'admin'
   where id = 'YOUR_VERIFIED_USER_UUID'::uuid and status = 'pending'
   returning id, name, status, role;
   ```

5. Select **Check status**, then approve other members in Settings → Manage members. Test a second account's access before and after approval.

Archived records are hidden from the app, not securely deleted. Sign out on shared computers to clear the account's local cache and drafts.

## Cloudflare Pages

Connect the repository to a Pages project and use the repository root. The `functions` directory must be included for the API routes.

| Setting | Value |
| --- | --- |
| Build command | `npm run build` |
| Build output | `dist` |
| Node version | `NODE_VERSION=24` |
| Build and runtime variables | `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` |
| Encrypted runtime secret | `SUPABASE_SECRET_KEY` for administrator password resets |

Set the variables before building. Keep production secrets out of untrusted preview branches. After deploying, check sign-in and event search on the devices and network the team will use.

## Import BIOBUZZ scouting data

The [importer](../scripts/import.mjs) reads team 19682's data from [Cindy's scouting app](https://github.com/CindyChen125/FTC-scouting-project). Keep the destination calendar empty until the import, and have scouts sync pending submissions in the old app first. Device-only drafts cannot be imported.

1. On a trusted computer, create an ignored `.env.import`:

   ```dotenv
   SCOUTING_URL=
   SCOUTING_SECRET_KEY=
   IMAGINE_URL=
   IMAGINE_SECRET_KEY=
   ```

2. Optionally set `AUTHOR_MAP=authors.local` to a JSON file mapping verified old user UUIDs to new member UUIDs. Unmapped entries retain the original scout name but do not gain edit ownership.
3. Run `npm run import:scouting` for a read-only rehearsal. Review the output and keep a backup before proceeding.
4. Pause submissions in the old app, then run `npm run import:scouting -- --apply`. Check counts, dates, authors, photos, and rankings before switching to the new app. Remove the local import secrets when finished.
