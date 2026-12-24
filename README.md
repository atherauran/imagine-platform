# Imagineers team workspace

A private BIOBUZZ workspace for FTC 19682. The app uses React, TypeScript, Vite, Supabase and two Cloudflare Pages Functions. Node 24 and npm were used for development.

## Try the local demo

```sh
npm ci
npm run dev
```

Open the address printed by Vite. Without Supabase configuration, the local demo uses sample team records stored only in this browser. The competition browser can still fetch public FTCScout information. The demo does not create accounts or copy records into Supabase. A public production build without configuration shows a setup message.

Use the avatar on desktop or the menu on phones to open Settings. The language button switches between English and Simplified Chinese. The plus button opens quick entry. Press Cmd K or Ctrl K to search.

## Connect a new Supabase project

1. Create a dedicated project for Imagine. Keep the old scouting project intact. In the new project's SQL Editor run [the workspace migration](supabase/migrations/202612240001_workspace.sql), then [the avatar migration](supabase/migrations/202612240002_avatars.sql), once each. Existing projects need the avatar migration before using this version of the app. It creates membership and record policies, note revisions, private pit storage and Realtime subscriptions. The signup trigger is specific to this app.
2. In Authentication, allow new users and email/password sign-in. Turn **Confirm email** off. Keep anonymous sign-ins disabled. Set the minimum password length to eight or more. Members enter only a unique name and password. The app converts a normalized name to an internal login identifier in the reserved `.invalid` domain for [Supabase password authentication](https://supabase.com/docs/guides/auth/passwords). No real email address or email delivery is used. A name is not verified identity. Confirm applicants with the team before approval.
3. For local testing copy `.env.example` to `.env.local`. Fill in the project URL, publishable key and, for admin password resets, a server secret. Restart Vite. Never use the server secret in a variable starting with `VITE_`. See [Supabase's key guide](https://supabase.com/docs/guides/getting-started/api-keys).
4. Create your account from **Create account**. It should say **Awaiting approval**. In SQL Editor run the first query. Match the new user ID with Authentication → Users. Replace the placeholder in the second query with that exact UUID and run it once.

```sql
select id, name, status from public.members where status = 'pending';

update public.members
set status = 'active', role = 'admin'
where id = 'YOUR_VERIFIED_USER_UUID'::uuid and status = 'pending'
returning id, name, status, role;
```

5. Choose **Check status**. In Settings → Manage members approve the team leader and mentors, then grant admin access as appropriate. Test a second account in a private browser. It should see no records before approval, see your test entry after approval and lose access when disabled. Test a photo, note revision and admin password reset before the first meet. After an admin reset, have the member change their password in Settings.

Active members can contribute, edit their attributed records and collaborate on tasks, notes and pit profiles. Admins can correct and archive records, recover them from Settings, and pin announcements. Archiving hides a record in the app. It is not secure deletion. Sign out on shared machines to clear the account's local data cache and drafts.

## Deploy later to Cloudflare Pages

Use a Pages project with Git integration, with this directory as the root. Use the [Pages build settings](https://developers.cloudflare.com/pages/configuration/build-configuration/) below. Keep the root `functions` directory in the deployment source. Uploading just the static files omits FTCScout and password resets.

| Setting | Value |
| --- | --- |
| Build | `npm run build` |
| Output | `dist` |
| Node | `NODE_VERSION=24` |
| Build and runtime variable | `VITE_SUPABASE_URL` |
| Build and runtime variable | `VITE_SUPABASE_PUBLISHABLE_KEY` |
| Encrypted runtime secret | `SUPABASE_SECRET_KEY` for admin resets |

Set the variables in [Pages Functions settings](https://developers.cloudflare.com/pages/functions/bindings/) before building. Redeploy after changes. Keep production secrets out of untrusted preview branches. No FTCScout key is needed. Check the deployed site on a phone, including an authenticated deep link and an event search. Check access from the actual school network.

## Move BIOBUZZ scouting once

The [importer](scripts/import.mjs) expects the multi-team Supabase schema from [Cindy's scouting app](https://github.com/CindyChen125/FTC-scouting-project). It reads only organization 19682, retains raw match observations and pit profiles, and copies referenced photos to private storage. Older seasons are excluded. It never writes to the source. Missing season metadata, mismatched transferred records and conflicting destination events stop the import.

1. Keep the target calendar empty until the import. Ask scouts to open the old app online and finish pending submissions. Device-only drafts cannot be retrieved through the database.
2. Create a local, ignored `.env.import` with the four variables below. Use server keys from the respective projects only on a trusted computer. Do not put the old project's secret into Pages, any client build or a chat. If someone else operates the source, they can run the import with authorized access.

```dotenv
SCOUTING_URL=
SCOUTING_SECRET_KEY=
IMAGINE_URL=
IMAGINE_SECRET_KEY=
```

3. To give members edit ownership of their previous observations, optionally set `AUTHOR_MAP=authors.local` in that file. Supply a JSON object in the ignored file mapping verified old user UUIDs to new member UUIDs. Unmapped entries keep their original scout names for attribution. Admins can correct them. No accounts or passwords transfer.
4. Run `npm run import:scouting` for the read-only rehearsal. Review totals, unmapped authors and photo size. It reads the original photos, which uses source bandwidth. If the source has a different schema, resolve it before proceeding. Keep a backup before cutover.
5. Pause old submissions for 19682. Run `npm run import:scouting -- --apply` once. It verifies photo bytes, inserts new rows in one transaction and reads them back. Repeating with identical input skips existing records. Interrupted transfers can leave private files pending the next run. Resolve any conflicts instead of overwriting edits.
6. Compare actual counts and spot-check dates, author names, photos and rankings. Imported events without calendar dates can be dated in Competitions. Use only Imagine for new submissions once verified. Keep Cindy's app for history, and remove the local import secrets when finished.

## Keeping usage small

- [Supabase Free](https://supabase.com/pricing) currently includes 500 MB of database space, 1 GB file storage and 5 GB of uncached egress. Check the project's usage before importing, then again after a busy practice or event. A free project can pause after a week of inactivity. Open it ahead of a meet.
- The first visit downloads the team's records in pages of 500. Returning browsers check active membership before reading an account-specific IndexedDB snapshot and fetching changes. Realtime handles shared edits. A five-minute foreground check and a check on return catch missed updates. Drafts live in the current tab. Saves require a connection.
- New pit photos are reduced to at most 1280 pixels on the longest side and 256 KiB per file. Existing imported originals retain their bytes. Private photo links are requested on opening a profile. Removing a photo reference does not delete the underlying object. Review unreferenced uploads if storage grows. Logs are text-only.
- FTCScout responses are cached outside Supabase. Match and standings caches last a minute. Times indicate the last successful fetch. The proxy spaces upstream requests per running instance and follows [FTCScout usage guidance](https://ftcscout.org/api/terms/). Verify time-sensitive changes at the field.

## Verification

`npm test` runs the metric and CSV tests, a local Postgres permissions test with simulated Auth and Storage schemas, and an importer test with mock services. `npm run build` checks types and builds the site.

For browser checks install the Playwright Chromium binary or set `CHROME_PATH`. Run the unconfigured local demo on port 5173. Use `node tests/screens.mjs` for layout checks and `node tests/browser.mjs` for entry, editing, exports, the timer, scouting, language and live FTCScout checks. These tests use isolated browser profiles. The latter requires internet access. `tests/auth.mjs` targets a separate preview on port 4173 built with mock settings. Never point it at a real project.

```sh
VITE_SUPABASE_URL=https://mock.supabase.co VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_test npm run build
npm run preview
# In another terminal
node tests/auth.mjs
```

Rebuild with the real project variables before deployment.
