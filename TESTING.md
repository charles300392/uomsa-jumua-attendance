# Testing

All database tests run against the **local** Supabase stack (`npx supabase start`, needs Docker). `supabase test db` targets local unless `--remote` is passed; never pass it.

| Layer | Command | Real DB? |
|---|---|---|
| Frontend unit/component (Vitest, Supabase client mocked) | `npm test` | 7 files, 41/41 tests passed |
| Database rules, grants, RLS, RPCs (pgTAP) | `npm run test:db` | Yes (local) |
| Parallel registration (60 concurrent API calls) | `npm run test:db:concurrency` | Yes (local) |
| Lint / build | `npm run lint` / `npm run build` | — |

## pgTAP coverage (`supabase/tests/database/`, 72 assertions)
- `rules.test.sql` (23): anon has no table, `is_admin` or admin-RPC access; anonymous registration works; duplicate token reported as already registered; null token rejected; registration rejected when closed; non-admin sees nothing (RLS) and gets `Unauthorized` from admin RPCs; admin can read; no raw DELETE for anyone but the owner.
- `sessions_and_deletion.test.sql` (49): superuser DELETE of a session with attendance refused by the FK; anon and non-admin denied on `delete_session`, `delete_jumua_date`, `update_session_schedule`, `save_jumua_schedule`; admin can delete empty sessions/dates; cannot delete sessions/dates with attendance, open dates, unknown ids; attendance count unchanged after every refused deletion; `update_session_schedule` re-times a future session without attendance, but **freezes** a session with attendance (date, start and end each rejected; an identical resubmission is a harmless no-op), rejects past sessions (including moving a past session, with or without attendance, to a future date), overlaps, end<=start and timestamp/date mismatch; `save_jumua_schedule` accepts a valid schedule and rejects overlaps, past dates, wrong session count, duplicate numbers, open registration, and any weekly schedule that changes a session with attendance (the rejection is atomic: nothing else in the schedule changes); an accepted save keeps the attendance session's id, exact times and rows.

## Concurrency (`supabase/tests/concurrency.mjs`)
Through the local REST API: 60 parallel calls with one token give exactly one new registration and one row; 60 parallel distinct tokens give 60 rows; 180 repeat calls add nothing; no duplicate (session, token) pairs. It refuses to run against a non-local URL.

## Last full run (2026-12-12, local stack)
| Command | Result |
|---|---|
| `npm run test:db` | 2 files, 72/72 assertions passed |
| `npm run test:db:concurrency` | 8/8 checks passed |
| `npm test` | 6 files, 25/25 tests passed |
| `npm run lint` | no errors |
| `npm run build` | succeeded |
| `npm audit` | 0 vulnerabilities |

Frontend tests include: successful registration, duplicate registration, no active session, network failure (never shows success), blocked localStorage, double-tap prevention, admin login/role checks, protected routing, overlap validation, deletion confirmation and RPC refusal display, QR page and temporary-URL warning.

## Auth flows (verified 2026-12-12)
- Unit/component tests (mocked Supabase): magic-link and recovery requests send explicit `/auth/callback` and `/admin/reset-password` redirects; `shouldCreateUser: false`; 60 s resend cooldown; rate-limit message; callback handling of expired links, missing sessions, PKCE code failures, network errors, non-admin sign-out, recovery forwarding; links landing on `/` are forwarded; reset-page validation and `updateUser`; Admin Portal link navigation.
- Real local Supabase (Mailpit inbox, no production email): the magic-link email redirects to `/auth/callback#...type=magiclink`; the recovery email redirects to `/admin/reset-password#...type=recovery`; reusing a link returns `error_code=otp_expired`; `create_user:false` for an unknown address returns 422 and creates no account. Local-only auth config is in `supabase/config.toml`.

## Not tested (no real devices or production access)
- The browser could not load the local dev server during this round, so the redesign was **not** viewed in a real browser or on a phone, and responsive layouts are unverified visually. The callback/reset pages were verified in jsdom plus the real redirect checks above.
- No production emails were sent.
- No real phone, camera-scan or browser end-to-end run has been performed.
- Nothing has been run against production or a deployed URL; the production migration is unapplied.

## Known limits
- Frontend tests mock Supabase and prove UI behaviour only; security is proven by the pgTAP and concurrency tests.
- Sessions with attendance are frozen at the RPC level, but the Supabase SQL editor / `service_role` / `postgres` can still run `UPDATE`/`DELETE` directly. The foreign key protects sessions from deletion, not attendance rows or session times from owner-level edits.
- Expired-JWT handling, real phones and camera QR scanning need manual checks.
- localStorage tokens cannot guarantee one registration per real person.
