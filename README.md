# UOMSA Jumu'a Attendance

Anonymous attendance counting for the three Friday Jumu'a sessions. React + TypeScript + Vite + Tailwind, backed by Supabase (PostgreSQL), hosted on Vercel.

## Live demo
🌐 **[https://uomsa-jumua-attendance.vercel.app](https://uomsa-jumua-attendance.vercel.app)**

## How it works
- **Attendees** scan the QR code (same code at all three entrances) and tap *Confirm my attendance*. The browser stores a random UUID in `localStorage`; the `register_attendance` RPC records one row per (session, token) using server time.
- **Admins** sign in at `/admin/login` to manage sessions (`/admin/sessions`), see live counts (`/admin/dashboard`), history/CSV export (`/admin/attendance-history`) and print the QR code (`/admin/qr`).
- All authorization is enforced in PostgreSQL (RLS + `is_admin()` checks inside every admin RPC), not in the frontend.

## Known limitations
- The token lives in one browser. Clearing site data, private browsing or a second device lets the same person register again, and the same entrance/URL means entrances are **not** distinguished. Counts are a close estimate, not a proof of unique people.
- Historical attendance is protected: sessions with attendance cannot be deleted, moved or re-timed (DB-enforced); past sessions cannot be edited.

## Development
```sh
npm ci
cp .env.example .env     # fill with LOCAL values (npx supabase status)
npx supabase start       # needs Docker
npx supabase migration up --local
npm run dev
```
Never point tests at production. Never put a secret/service-role key in `.env`.

Scripts: `npm run lint`, `npm run build`, `npm test`, `npx supabase test db`.

See [TESTING.md](TESTING.md) and [DEPLOYMENT.md](DEPLOYMENT.md).

## Security model and honest limits
- RLS is enabled on all tables; `anon` has no table access and can execute only `register_attendance`. Every admin RPC is `SECURITY DEFINER` with an empty `search_path` and checks `is_admin()` itself, so calling the API directly cannot bypass the UI.
- The browser holds only the Supabase URL and the publishable key.
- **The anonymous token is not an identity.** It is a random UUID in `localStorage`. Clearing site data, private browsing or another phone creates a new token, so a determined person can register more than once; the count is a close estimate.
- **Rate limiting:** not implemented on purpose. Limits per IP would block legitimate attendees because a whole mosque often shares one Wi-Fi/carrier address, and the project has no attendee accounts. Mitigations: registration only works while an admin has opened a session inside its time window; the dashboard shows the live count so unusual jumps are visible; an admin can close registration at once. Supabase's built-in API rate limits still apply.
- Owner-level access (SQL editor, `service_role`) can still edit or delete rows; the protections apply to the app and its RPCs.
