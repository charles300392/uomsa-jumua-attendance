# Deployment

Project ref: `aphapexeacsoshivpbxr`. Nothing here has been executed against production yet.

## 0. Status
- `20261110020536_remote_schema.sql`: pulled from production and recorded as applied there (could not be re-verified: the CLI's remote connection currently times out with `Failed to create login role`).
- `20261212000000_protect_attendance_history.sql`: **local only, pending**. Row-safe (no data changes). It:
  - changes `attendance.session_id` FK from `ON DELETE CASCADE` to `RESTRICT`;
  - drops the admin DELETE policies and revokes `DELETE` on `sessions`/`attendance` from `authenticated`;
  - adds `delete_session` / `delete_jumua_date` (admin only; refuse open sessions and sessions with attendance);
  - redefines `update_session_schedule` (rejects past sessions; freezes sessions with attendance);
  - redefines `save_jumua_schedule` (freezes sessions with attendance; atomic).

## 1. Production database (needs owner authorization)
Do these in order. Stop if any step fails.
1. **Backup** (required). Preferred: Supabase dashboard → Database → Backups (download/confirm a recent one). Or from a local terminal, with the DB connection string from Dashboard → Connect, kept in your terminal only (never in Git or chat):
   `npx supabase db dump --db-url "<connection-string>" -f ../backups/schema.sql` and again with `--data-only -f ../backups/data.sql`.
   Check the files are non-empty and contain your `attendance` rows.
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
- [ ] Verified backup exists (step 1.1)
- [ ] Remote migration list checked, dry run shows only the one migration
- [ ] `db push` applied and verified (owner approval)
- [ ] Supabase Auth Site URL / Redirect URLs set, public sign-ups disabled
- [ ] Admin user created and in `admin_users`
- [ ] Vercel env vars set, deployed, `/` and `/admin/login` load, refresh on `/admin/dashboard` works
- [ ] Log in as admin, save the three Friday sessions, open registration at the right time
- [ ] Register from a phone; second tap shows "Already registered"; close registration; a new scan shows "no active registration"
- [ ] `npm run qr` with the real URL; scan with iPhone and Android; print 3 copies
- [ ] Delete the test attendance rows (SQL editor, owner role) before the first real Jumu'a
