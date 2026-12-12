// Concurrency test for register_attendance against the LOCAL Supabase stack only.
// Run: npm run test:db:concurrency   (requires `npx supabase start`)
import { execSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'

const DB = 'supabase_db_uomsa-jumua-attendance'
const sh = (cmd) => execSync(cmd, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
const psql = (sql) => sh(`docker exec ${DB} psql -U postgres -tA -c "${sql.replace(/"/g, '\\"')}"`).trim()

const raw = sh('npx supabase status -o json')
const status = JSON.parse(raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1))
const url = status.API_URL
const key = status.PUBLISHABLE_KEY ?? status.ANON_KEY
if (!/^http:\/\/(127\.0\.0\.1|localhost):/.test(url)) throw new Error(`Refusing to run against non-local URL: ${url}`)

const sessionId = randomUUID()
let failures = 0
const check = (ok, label) => { console.log(`${ok ? 'ok' : 'NOT OK'} - ${label}`); if (!ok) failures++ }

try {
  // Only one session may have registration open (unique index); close any leftover LOCAL one.
  psql('update public.sessions set registration_open = false where registration_open')
  psql(`insert into public.sessions (id, session_date, session_number, start_time, end_time, registration_open) values ('${sessionId}', (now() at time zone 'America/Toronto')::date, 1, now() - interval '10 minutes', now() + interval '30 minutes', true)`)

  const clients = Array.from({ length: 60 }, () => createClient(url, key, { auth: { persistSession: false } }))
  const call = (i, token) => clients[i % clients.length].rpc('register_attendance', { p_anonymous_token: token })

  // 1) 60 parallel requests, ONE token -> exactly one row, exactly one "new" result
  const same = randomUUID()
  const r1 = await Promise.all(Array.from({ length: 60 }, (_, i) => call(i, same)))
  const errors1 = r1.filter((r) => r.error)
  const fresh = r1.filter((r) => r.data?.[0]?.already_registered === false).length
  check(errors1.length === 0, `no RPC errors under contention (${errors1.length} errors)`)
  check(fresh === 1, `exactly one request reported a new registration (got ${fresh})`)
  check(psql(`select count(*) from public.attendance where anonymous_token='${same}'`) === '1', 'database holds exactly 1 row for the shared token')

  // 2) 60 parallel requests, 60 DIFFERENT tokens -> 60 distinct rows
  const tokens = Array.from({ length: 60 }, () => randomUUID())
  const r2 = await Promise.all(tokens.map((t, i) => call(i, t)))
  check(r2.every((r) => !r.error && r.data?.[0]?.already_registered === false), 'all distinct tokens registered successfully')
  check(psql(`select count(*) from public.attendance where session_id='${sessionId}'`) === '61', 'database holds 61 rows (1 + 60 distinct)')

  // 3) mixed: every token repeated 3x, all in parallel -> still no duplicates
  const r3 = await Promise.all(tokens.flatMap((t, i) => [call(i, t), call(i + 1, t), call(i + 2, t)]))
  check(r3.every((r) => !r.error && r.data?.[0]?.already_registered === true), 'repeat registrations all reported already-registered')
  check(psql(`select count(*) from public.attendance where session_id='${sessionId}'`) === '61', 'row count unchanged after 180 repeat requests')
  check(psql(`select count(*) from (select 1 from public.attendance group by session_id, anonymous_token having count(*) > 1) d`) === '0', 'no duplicate (session, token) pairs exist')
} finally {
  psql(`delete from public.attendance where session_id='${sessionId}'; delete from public.sessions where id='${sessionId}'`)
}
console.log(failures === 0 ? 'ALL CONCURRENCY CHECKS PASSED' : `${failures} CHECK(S) FAILED`)
process.exit(failures === 0 ? 0 : 1)
