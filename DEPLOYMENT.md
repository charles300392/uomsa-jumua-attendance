# Deployment

Project ref: `aphapexeacsoshivpbxr`. Production database migration applied 2026-12-12 (see section 0). Frontend deployed to Vercel (project `uomsa-jumua-attendance`, production alias https://uomsa-jumua-attendance.vercel.app) on 2026-12-12 via the CLI; Vercel is not yet connected to GitHub for automatic deploys (connect a GitHub login under Vercel account settings, then Project → Settings → Git).

## 0. Status
- `20261110020536_remote_schema.sql`: pulled from production and recorded as applied there (could not be re-verified: the CLI's remote connection currently times out with `Failed to create login role`).
- `20261212000000_protect_attendance_history.sql`: **applied to production on 2026-12-12** after a verified backup (`backups/uomsa-production-backup.dump`) and a dry run that listed only this migration. Verified afterwards: remote history lists both migrations, FK is `RESTRICT`, admin functions are `SECURITY DEFINER` with empty `search_path` and not executable by `anon`, `authenticated` has no `DELETE` on `sessions`/`attendance`. Row-safe (no data changes). It:
  - changes `attendance.session_id` FK from `ON DELETE CASCADE` to `RESTRICT`;
  - drops the admin DELETE policies and revokes `DELETE` on `sessions`/`attendance` from `authenticated`;
  - adds `delete_session` / `delete_jumua_date` (admin only; refuse open sessions and sessions with attendance);
  - redefines `update_session_schedule` (rejects past sessions; freezes sessions with attendance);
  - redefines `save_jumua_schedule` (freezes sessions with attendance; atomic).

## 1. Production database (DONE for 20261212000000; kept as the procedure for future migrations)
Do these in order. Stop if any step fails.
1. **Backup** (required; works on the free plan). No PostgreSQL install is needed: `scripts/backup-production.sh` runs `pg_dump`/`pg_restore` from a Docker image, and it only reads from production.
   - Supabase dashboard → **Connect** → *Session pooler* connection string (IPv4-friendly). Replace `[YOUR-PASSWORD]` with the database password (reset it under Settings → Database if unknown; this does not affect the API keys).
   - Save that single line in a text file **outside the repo**: `..ackupsprod-db-url.txt`. Never paste it into chat or commit it.
   - Run `bash scripts/backup-production.sh` (Docker running; `npx supabase start` for the restore test). It checks the connection, lists the remote migration history and row counts, writes `../backups/uomsa-production-backup.dump`, verifies it with `pg_restore --list`, restores it into a scratch local database and compares row counts.
   - Delete `prod-db-url.txt` afterwards. Expect about 3 harmless restore warnings (Supabase-managed `vault` secrets and a restricted role setting).
2. **Check remote history:** `npx supabase migration list --remote` must show `20261110020536` on both sides and `20261212000000` local-only.
3. **Dry run:** `npx supabase db push --dry-run` must list only `20261212000000_protect_attendance_history.sql`.
4. **Apply:** `npx supabase db push`.
5. **Verify** in the SQL editor: `select proname from pg_proc where proname in ('delete_session','delete_jumua_date');` returns 2 rows; `select confdeltype from pg_constraint where conname='attendance_session_id_fkey';` returns `r` (restrict).
The migration must be applied **before or together with** the frontend deploy, because the admin UI calls the new delete functions.

## 2. Supabase Auth (dashboard, manual)
**Why links used to land on the attendance page:** the app never requested magic links or resets itself; they were sent from the dashboard (Users → Send magic link / recovery), which carries no `redirect_to`, so Supabase fell back to the Site URL (`/`). The app also had no route for returning links, and the catch-all sent unknown paths to `/`, dropping the URL fragment (including `error=otp_expired`). Now the login page requests links with explicit redirects and the app has `/auth/callback` and `/admin/reset-password`; a link that still lands on `/` is forwarded to the right handler.

Set these in Authentication → URL Configuration:
- **Site URL:** `https://uomsa-jumua-attendance.vercel.app`
- **Redirect URLs** (one per line):
  - `https://uomsa-jumua-attendance.vercel.app/**`
  - `http://localhost:5173/**` (development only; remove if not needed)
  Do **not** add Vercel preview URLs unless you really use them.

Authentication → Email Templates: check **Magic Link** and **Reset Password** (and Confirm signup / Invite). Their button/link must use `{{ .ConfirmationURL }}` (which already includes the `redirect_to` the app sends). Remove any hard-coded `{{ .SiteURL }}` links. If you ever replace the link with a custom one, use `{{ .RedirectTo }}` rather than `{{ .SiteURL }}`.

Authentication → Providers → Email: **disable "Allow new users to sign up"**. (The app also calls `signInWithOtp` with `shouldCreateUser: false`.)

Create an admin: Authentication → Users → Add user (auto-confirm), then in the SQL editor `insert into public.admin_users (user_id) select id from auth.users where email = '<their email>';`.

### Email sending limits (the `429 email rate limit exceeded`)
This is separate from the redirect problem. Supabase's built-in email service is meant for testing: it allows only a handful of emails per hour for the whole project and each dashboard "send" counts. It is **not** suitable for production. Free fix: Authentication → Emails → SMTP Settings → enable custom SMTP with a free provider (for example Resend, free tier about 3,000 emails/month, or Brevo, about 300/day). That needs a verified sender domain or address on the provider side. Until then, use password sign-in, and wait about an hour after the last `429` before requesting another link. The login page enforces a 60-second pause between email requests. I could not read the production email settings from here, so the current provider and limit are unverified; check them in the dashboard.

## 3. Vercel
1. Vercel → Add New Project → import the GitHub repo. Framework preset: Vite. Build: `npm run build`. Output: `dist`.
2. Environment variables (Production), values from Supabase → Settings → API:
   - `VITE_SUPABASE_URL` = `https://aphapexeacsoshivpbxr.supabase.co`
   - `VITE_SUPABASE_PUBLISHABLE_KEY` = the **publishable** key (`sb_publishable_...`). Never the secret/service-role key.
   - `VITE_PUBLIC_ATTENDANCE_URL` = the permanent public URL (optional; pre-fills the QR page).
3. Add the permanent domain (Settings → Domains) and follow Vercel's DNS instructions.
4. `vercel.json` rewrites every path to `index.html`, so refreshing `/admin/dashboard` works.

## 4. QR code (after the permanent HTTPS domain works)
`npm run qr -- https://<permanent-domain>/` writes `qr-output/attendance-qr.png` (2400 px), `.svg` and `print-sheet.html` (instructions + printed fallback URL). It refuses localhost, non-HTTPS and Vercel preview URLs. **Scan it with at least one iPhone and one Android camera on the deployed site before printing.** The same code is used at all three entrances; entrances are not tracked. If the domain changes, rerun and reprint.

## 5. Recovery
- Take a dashboard backup or dump before every production migration.
- Export each Friday's attendance CSV from Admin → Attendance History.
- Restore: load the dump into a fresh/local database with `psql` and verify before touching production.

## 6. Launch checklist
- [x] Verified backup exists (2026-12-12; see DEPLOYMENT.md step 1)
- [x] Remote migration list checked; dry run showed only the one migration
- [x] `db push` applied and verified
- [ ] Supabase Auth Site URL / Redirect URLs set, public sign-ups disabled
- [ ] Admin user created and in `admin_users`
- [ ] Vercel env vars set, deployed, `/` and `/admin/login` load, refresh on `/admin/dashboard` works
- [ ] Log in as admin, save the three Friday sessions, open registration at the right time
- [ ] Register from a phone; second tap shows "Already registered"; close registration; a new scan shows "no active registration"
- [ ] `npm run qr` with the real URL; scan with iPhone and Android; print 3 copies
- [ ] Delete the test attendance rows (SQL editor, owner role) before the first real Jumu'a

## Administrator management (roles and invitations)

Requires migration `supabase/migrations/20261213000000_admin_management.sql` and the Edge Function
`supabase/functions/admin-invitations`. Until both are applied the portal still works; the
Administrators page shows "not available yet".

1. **Review and approve** the migration SQL. Rollback: `supabase/rollbacks/20261213000000_admin_management_down.sql`.
2. Apply it (after a fresh backup): `supabase db push --db-url "<session pooler url>"`.
3. Deploy the function: `supabase functions deploy admin-invitations --project-ref aphapexeacsoshivpbxr`.
   The service-role key is provided to the function by Supabase automatically; never put it in the frontend or repo.
   Optional secret: `ALLOWED_REDIRECT_ORIGINS` (comma separated; defaults to the production Vercel URL + localhost).
4. In Supabase Auth > URL Configuration, make sure `https://uomsa-jumua-attendance.vercel.app/**` is an allowed redirect.
5. Invitation emails use Supabase's "Invite user" template. The built-in mailer is heavily rate limited; configure custom SMTP for real use.
6. The existing administrator becomes `super_admin` automatically; nobody else is touched.
