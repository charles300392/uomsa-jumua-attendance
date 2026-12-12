import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { supabase } from '../../lib/supabase'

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
  const navigate = useNavigate()

  const [sessions, setSessions] = useState<Session[]>([])
  const [currentSession, setCurrentSession] = useState<Session | null>(null)
  const [adminEmail, setAdminEmail] = useState('')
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
        // Get administrator information
        const {
          data: { user },
          error: userError,
        } = await supabase.auth.getUser()

        if (userError) throw userError

        if (isMounted) {
          setAdminEmail(user?.email ?? 'Administrator')
        }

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

  const handleLogout = async () => {
    const { error } = await supabase.auth.signOut()

    if (error) {
      setError('Unable to sign out.')
      return
    }

    navigate('/admin/login', { replace: true })
  }

  return (
    <div className="min-h-screen bg-slate-50 flex">

      {/* Sidebar */}
      <aside className="hidden md:flex w-64 bg-white border-r border-slate-200 flex-col">

        <div className="p-6 border-b border-slate-100">
          <div className="flex items-center gap-3">
            <div className="h-11 w-11 rounded-xl bg-emerald-50 flex items-center justify-center text-emerald-700 text-xl">
              ☪
            </div>

            <div>
              <h1 className="font-bold text-slate-900">UOMSA</h1>
              <p className="text-xs text-slate-500">Admin Portal</p>
            </div>
          </div>
        </div>

        <nav className="flex-1 p-4 space-y-2">
          <Link
            to="/admin/dashboard"
            className="flex items-center gap-3 rounded-xl bg-emerald-50 px-4 py-3 text-emerald-800 font-semibold"
          >
            ▦ Dashboard
          </Link>

          <Link
            to="/admin/sessions"
            className="flex items-center gap-3 rounded-xl px-4 py-3 text-slate-600 hover:bg-slate-50"
          >
            ◷ Sessions
          </Link>

          <Link
            to="/admin/attendance-history"
            className="flex items-center gap-3 rounded-xl px-4 py-3 text-slate-600 hover:bg-slate-50"
          >
            ▤ Attendance History
          </Link>

          <Link
            to="/admin/qr"
            className="flex items-center gap-3 rounded-xl px-4 py-3 text-slate-600 hover:bg-slate-50"
          >
            ▣ QR Code
          </Link>
        </nav>

        <div className="p-4 border-t border-slate-100">
          <button
            onClick={handleLogout}
            className="w-full text-left px-4 py-3 rounded-xl text-red-600 hover:bg-red-50"
          >
            ↪ Sign out
          </button>
        </div>

      </aside>

      {/* Main */}
      <main className="flex-1 min-w-0">

        {/* Header */}
        <header className="bg-white border-b border-slate-200 px-5 md:px-8 py-5 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-xl font-bold text-slate-900">
              Dashboard
            </h2>

            <p className="text-sm text-slate-500 mt-1">
              Jumu'a attendance overview
            </p>
          </div>

          <div className="flex items-center gap-3">
            <div className="hidden sm:block text-right">
              <p className="text-sm font-semibold text-slate-800">
                {adminEmail}
              </p>

              <p className="text-xs text-emerald-700">
                Authorized administrator
              </p>
            </div>

            <div className="h-10 w-10 rounded-full bg-emerald-100 flex items-center justify-center text-emerald-800 font-bold">
              {adminEmail.charAt(0).toUpperCase() || 'A'}
            </div>

            <button
              onClick={handleLogout}
              className="md:hidden text-sm text-red-600"
            >
              Sign out
            </button>
          </div>
        </header>

        {/* Dashboard Content */}
        <div className="p-5 md:p-8 max-w-7xl mx-auto">

          <div className="mb-8">
            <h3 className="text-2xl font-bold text-slate-900">
              Assalamu Alaykum !
            </h3>

            <p className="text-slate-500 mt-2">
              Here's an overview of the current Jumu'a session.
            </p>
          </div>

          {/* Error */}
          {error && (
            <div className="mb-6 rounded-xl bg-red-50 border border-red-100 p-4 text-sm text-red-700">
              {error}
            </div>
          )}

          {/* Current Jumu'a Session */}
          <section className="mb-8 rounded-2xl border border-emerald-200 bg-white p-6 shadow-sm">

            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="text-lg font-bold text-slate-900">
                Current Jumu'a Session
              </h3>

              {currentSession && (
                <span className="flex items-center gap-2 rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">
                  <span className="h-2 w-2 rounded-full bg-emerald-600" />
                  LIVE
                </span>
              )}
            </div>

            {loading ? (
              <p className="mt-6 text-slate-400">
                Loading session...
              </p>
            ) : currentSession ? (
              <>
                <div className="mt-5">
                  <h4 className="text-5xl font-bold text-slate-900">
                    {currentSession.attendance_count}
                  </h4>

                  <p className="mt-1 text-slate-500">
                    Participants registered
                  </p>
                </div>

                <div className="mt-5 divide-y divide-slate-100 border-t border-slate-100">

                  <div className="flex justify-between gap-4 py-3">
                    <span className="font-medium text-slate-600">
                      Session
                    </span>

                    <span className="font-semibold text-slate-900">
                      Session {currentSession.session_number}
                    </span>
                  </div>

                  <div className="flex justify-between gap-4 py-3">
                    <span className="font-medium text-slate-600">
                      Date
                    </span>

                    <span className="text-right text-slate-900">
                      {formatJumuaDate(currentSession.session_date)}
                    </span>
                  </div>

                  <div className="flex justify-between gap-4 py-3">
                    <span className="font-medium text-slate-600">
                      Time
                    </span>

                    <span className="text-right text-slate-900">
                      {formatTime(currentSession.start_time)} – {formatTime(currentSession.end_time)}
                    </span>
                  </div>

                </div>
              </>
            ) : (
              <div className="py-8 text-center">
                <h4 className="text-xl font-semibold text-slate-700">
                  No active session
                </h4>

                <p className="mt-2 text-sm text-slate-500">
                  No Jumu'a registration is currently active.
                </p>
              </div>
            )}

          </section>

          {/* Session Overview */}
          <section className="bg-white border border-slate-200 rounded-2xl shadow-sm">

            <div className="p-6 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-lg font-bold text-slate-900">
                  Session Overview
                </h3>

                <p className="text-sm text-slate-500 mt-1">
                  {latestDate
                    ? formatJumuaDate(latestDate)
                    : "No Jumu'a sessions configured yet."}
                </p>

                {latestDate && (
                  <p className="text-xs text-emerald-700 mt-1">
                    Latest configured Jumu'a
                  </p>
                )}
              </div>

              <Link
                to="/admin/sessions"
                className="text-sm font-semibold text-emerald-700 hover:text-emerald-800"
              >
                Manage Sessions →
              </Link>
            </div>

            <div className="p-6">
              {loading ? (
                <p className="text-center text-slate-500 py-8">
                  Loading attendance data...
                </p>
              ) : sessions.length === 0 ? (
                <div className="text-center py-10">
                  <h4 className="font-semibold text-slate-800">
                    No sessions found
                  </h4>

                  <p className="text-sm text-slate-500 mt-2">
                    Create your first Jumu'a sessions.
                  </p>

                  <Link
                    to="/admin/sessions"
                    className="inline-block mt-5 rounded-xl bg-emerald-700 px-5 py-3 text-sm font-semibold text-white"
                  >
                    Configure sessions
                  </Link>
                </div>
              ) : (
                <div className="space-y-7">
                  {sessions.map((session) => {
                    const percentage =
                      (session.attendance_count / highestAttendance) * 100

                    const isCurrent =
                      currentSession?.id === session.id

                    return (
                      <div key={session.id}>
                        <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
                          <div>
                            <h4 className="font-semibold text-slate-900">
                              Jumu'a Session {session.session_number}
                            </h4>

                            <p className="text-sm text-slate-500 mt-1">
                              {formatTime(session.start_time)} – {formatTime(session.end_time)}
                            </p>
                          </div>

                          <div className="text-right">
                            <p className="text-xl font-bold text-slate-900">
                              {session.attendance_count}
                            </p>

                            <span
                              className={`text-xs font-medium ${
                                isCurrent
                                  ? 'text-emerald-700'
                                  : 'text-slate-500'
                              }`}
                            >
                              {isCurrent
                                ? 'In progress'
                                : session.status === 'closed'
                                  ? 'Closed'
                                  : 'Scheduled'}
                            </span>
                          </div>
                        </div>

                        <div className="h-3 rounded-full bg-slate-100 overflow-hidden">
                          <div
                            className={`h-full rounded-full transition-all ${
                              isCurrent
                                ? 'bg-emerald-600'
                                : 'bg-slate-300'
                            }`}
                            style={{ width: `${percentage}%` }}
                          />
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          </section>

          {/* Footer */}
          <footer className="mt-8 text-center text-xs text-slate-400">
            UOMSA Jumu'a Attendance Management System
          </footer>

        </div>
      </main>
    </div>
  )
}

export default Dashboard