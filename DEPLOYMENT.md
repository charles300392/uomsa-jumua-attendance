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

## 2. Supabase Auth (dashboard)
- Authentication → URL Configuration: Site URL = the production URL; add it to Redirect URLs (and `http://localhost:5173` for development only if wanted).
- Authentication → Providers → Email: **disable "Allow new users to sign up"**. Attendees never log in; admins are created by you.
- Create an admin: Authentication → Users → Add user; then in the SQL editor `insert into public.admin_users (user_id) values ('<that user id>');`.
- CORS: the Data API accepts browser calls from any origin by design; protection is RLS, grants and the admin checks inside every RPC, so no CORS change is needed.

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
