import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import AdminLayout from '../../components/admin/AdminLayout'

interface Session {
  id: string
  session_date: string
  session_number: number
  start_time: string
  end_time: string
  status: string
  registration_open: boolean
  attendance_count: number
}

const formatJumuaDate = (value: string) =>
  new Intl.DateTimeFormat('en-CA', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${value}T12:00:00Z`))

const formatTime = (value: string) =>
  new Intl.DateTimeFormat('en-CA', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'America/Toronto',
  }).format(new Date(value))

const getOttawaDate = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Toronto',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date())

function Dashboard() {
  const [sessions, setSessions] = useState<Session[]>([])
  const [currentSession, setCurrentSession] = useState<Session | null>(null)
  const [latestDate, setLatestDate] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const highestAttendance = Math.max(
    ...sessions.map((session) => session.attendance_count),
    1
  )

  useEffect(() => {
    let isMounted = true

    const loadDashboard = async () => {
      if (isMounted) {
        setError('')
      }

      try {
        // Get current Ottawa date and time
        const now = Date.now()
        const localDate = getOttawaDate()

        // Find the currently active Jumu'a session
        const {
          data: sessionCandidates,
          error: activeSessionError,
        } = await supabase
          .from('sessions')
          .select(
            'id, session_date, session_number, start_time, end_time, status, registration_open'
          )
          .eq('session_date', localDate)
          .eq('registration_open', true)
          .neq('status', 'closed')

        if (activeSessionError) throw activeSessionError

        // Compare complete timestamps
        const activeSession = (sessionCandidates ?? []).find((session) => {
          const startTime = new Date(session.start_time).getTime()
          const endTime = new Date(session.end_time).getTime()

          return now >= startTime && now < endTime
        })

        if (activeSession) {
          const { count, error: countError } = await supabase
            .from('attendance')
            .select('id', {
              count: 'exact',
              head: true,
            })
            .eq('session_id', activeSession.id)

          if (countError) throw countError

          if (isMounted) {
            setCurrentSession({
              ...activeSession,
              attendance_count: count ?? 0,
            })
          }
        } else if (isMounted) {
          setCurrentSession(null)
        }

        // Get the latest configured Jumu'a date
        const { data: latest, error: latestError } =
          await supabase
            .from('sessions')
            .select('session_date')
            .order('session_date', { ascending: false })
            .limit(1)
            .maybeSingle()

        if (latestError) throw latestError

        if (!latest) {
          if (isMounted) {
            setLatestDate(null)
            setSessions([])
          }
          return
        }

        if (isMounted) {
          setLatestDate(latest.session_date)
        }

        // Get all sessions for the latest Jumu'a
        const { data: sessionData, error: sessionError } =
          await supabase
            .from('sessions')
            .select(
              'id, session_date, session_number, start_time, end_time, status, registration_open'
            )
            .eq('session_date', latest.session_date)
            .order('session_number')

        if (sessionError) throw sessionError

        // Get attendance count for each session
        const sessionsWithCounts = await Promise.all(
          (sessionData ?? []).map(async (session) => {
            const { count, error: countError } =
              await supabase
                .from('attendance')
                .select('id', {
                  count: 'exact',
                  head: true,
                })
                .eq('session_id', session.id)

            if (countError) throw countError

            return {
              ...session,
              attendance_count: count ?? 0,
            }
          })
        )

        if (isMounted) {
          setSessions(sessionsWithCounts)
        }
      } catch (err) {
        console.error('Dashboard loading error:', err)

        if (isMounted) {
          setError(
            err instanceof Error
              ? err.message
              : 'Unable to load dashboard data.'
          )
        }
      } finally {
        if (isMounted) {
          setLoading(false)
        }
      }
    }

    // Initial dashboard loading
    void loadDashboard()

    // Refresh dashboard every 15 seconds
    const interval = window.setInterval(() => {
      void loadDashboard()
    }, 15000)

    return () => {
      isMounted = false
      window.clearInterval(interval)
    }
  }, [])

  const statusLabel = (session: Session) =>
    currentSession?.id === session.id
      ? 'Registration open'
      : session.status === 'closed'
        ? 'Closed'
        : 'Scheduled'

  const totalAttendance = sessions.reduce((sum, session) => sum + session.attendance_count, 0)

  return (
    <AdminLayout
      eyebrow="Overview"
      title="Jumu'a attendance"
      description="Live attendance for the current prayer and a summary of the latest configured Jumu'a."
      actions={
        <Link to="/admin/sessions" className="btn-primary">
          Manage sessions
        </Link>
      }
    >
      {error && (
        <div role="alert" className="mb-8 rounded-lg border border-red-100 bg-red-50 p-4 text-sm text-red-700">
          {error}
        </div>
      )}

      {/* Current session */}
      <section aria-labelledby="current-heading" className="grid gap-8 md:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)] md:gap-14">
        <div>
          <div className="flex items-center gap-3">
            <h2 id="current-heading" className="section-title">Current session</h2>
            {currentSession && (
              <span className="badge-live">
                <span className="h-1.5 w-1.5 rounded-full bg-brand-600" />
                Live
              </span>
            )}
          </div>

          {loading ? (
            <p className="meta mt-6">Loading session...</p>
          ) : currentSession ? (
            <div className="mt-6">
              <p className="stat-number text-7xl">{currentSession.attendance_count}</p>
              <p className="meta mt-2">registered so far</p>
            </div>
          ) : (
            <p className="lede mt-4">
              No Jumu'a registration is open right now. Open registration from the Sessions page when a prayer begins.
            </p>
          )}
        </div>

        {currentSession && (
          <dl className="self-end divide-y divide-brand-100 border-y border-brand-100 text-[0.95rem]">
            <div className="flex justify-between gap-4 py-3">
              <dt className="text-slate-500">Session</dt>
              <dd className="font-medium text-slate-900">Session {currentSession.session_number}</dd>
            </div>
            <div className="flex justify-between gap-4 py-3">
              <dt className="text-slate-500">Date</dt>
              <dd className="text-right text-slate-900">{formatJumuaDate(currentSession.session_date)}</dd>
            </div>
            <div className="flex justify-between gap-4 py-3">
              <dt className="text-slate-500">Time</dt>
              <dd className="text-right text-slate-900">
                {formatTime(currentSession.start_time)} – {formatTime(currentSession.end_time)}
              </dd>
            </div>
          </dl>
        )}
      </section>

      {/* Latest Jumu'a */}
      <section aria-labelledby="overview-heading" className="rule mt-12 pt-10">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 id="overview-heading" className="section-title">Latest Jumu'a</h2>
            <p className="meta mt-1">
              {latestDate ? formatJumuaDate(latestDate) : "No Jumu'a sessions configured yet."}
            </p>
          </div>
          {sessions.length > 0 && (
            <p className="text-right">
              <span className="stat-number text-3xl">{totalAttendance}</span>
              <span className="meta ml-2">total across sessions</span>
            </p>
          )}
        </div>

        {loading ? (
          <p className="meta mt-8">Loading attendance data...</p>
        ) : sessions.length === 0 ? (
          <div className="mt-8">
            <p className="lede">Create the three Friday sessions to start counting attendance.</p>
            <Link to="/admin/sessions" className="btn-primary mt-5">
              Configure sessions
            </Link>
          </div>
        ) : (
          <ul className="mt-6 divide-y divide-brand-100 border-y border-brand-100">
            {sessions.map((session) => {
              const percentage = (session.attendance_count / highestAttendance) * 100
              const isCurrent = currentSession?.id === session.id

              return (
                <li key={session.id} className="grid grid-cols-[1fr_auto] items-center gap-x-6 gap-y-3 py-5 md:grid-cols-[12rem_1fr_6rem_9rem]">
                  <div>
                    <h3 className="font-display text-lg font-semibold text-brand-900">Session {session.session_number}</h3>
                    <p className="meta">
                      {formatTime(session.start_time)} – {formatTime(session.end_time)}
                    </p>
                  </div>

                  <div
                    className="order-last col-span-2 h-1.5 overflow-hidden rounded-full bg-brand-50 md:order-none md:col-span-1"
                    role="img"
                    aria-label={`${session.attendance_count} attendees, ${Math.round(percentage)}% of the busiest session`}
                  >
                    <div
                      className={`h-full rounded-full transition-all ${isCurrent ? 'bg-brand-600' : 'bg-brand-300'}`}
                      style={{ width: `${percentage}%` }}
                    />
                  </div>

                  <p className="stat-number text-right text-2xl">{session.attendance_count}</p>

                  <p className="hidden text-right md:block">
                    <span className={isCurrent ? 'badge-live' : session.status === 'closed' ? 'badge-muted' : 'badge-warn'}>
                      {statusLabel(session)}
                    </span>
                  </p>
                </li>
              )
            })}
          </ul>
        )}
      </section>
    </AdminLayout>
  )
}

export default Dashboard