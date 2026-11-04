
import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { supabase } from '../../lib/supabase'

interface SessionRecord {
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

function AttendanceHistory() {
  const navigate = useNavigate()

  const [sessions, setSessions] = useState<SessionRecord[]>([])
  const [adminEmail, setAdminEmail] = useState('')
  const [startDate, setStartDate] = useState('')
  const [endDate, setEndDate] = useState('')
  const [sessionFilter, setSessionFilter] = useState('all')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    const loadHistory = async () => {
      setLoading(true)
      setError('')

      try {
        const {
          data: { user },
          error: userError,
        } = await supabase.auth.getUser()

        if (userError) throw userError

        setAdminEmail(user?.email ?? 'Administrator')

        const { data: sessionData, error: sessionError } =
          await supabase
            .from('sessions')
            .select(
              'id, session_date, session_number, start_time, end_time, status, registration_open'
            )
            .order('session_date', { ascending: false })
            .order('session_number')

        if (sessionError) throw sessionError

        const sessionsWithCounts = await Promise.all(
          (sessionData ?? []).map(async (session) => {
            const { count, error: countError } = await supabase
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

        setSessions(sessionsWithCounts)
      } catch (err) {
        console.error('Attendance history error:', err)

        setError(
          err instanceof Error
            ? err.message
            : 'Unable to load attendance history.'
        )
      } finally {
        setLoading(false)
      }
    }

    void loadHistory()
  }, [])

  const filteredSessions = useMemo(() => {
    return sessions.filter((session) => {
      const matchesStartDate =
        !startDate || session.session_date >= startDate

      const matchesEndDate =
        !endDate || session.session_date <= endDate

      const matchesSession =
        sessionFilter === 'all' ||
        session.session_number.toString() === sessionFilter

      return (
        matchesStartDate &&
        matchesEndDate &&
        matchesSession
      )
    })
  }, [sessions, startDate, endDate, sessionFilter])

  const totalAttendance = filteredSessions.reduce(
    (total, session) => total + session.attendance_count,
    0
  )

  const exportCSV = () => {
    const headers = [
      'Jumu’a Date',
      'Session',
      'Start Time',
      'End Time',
      'Attendance Count',
      'Status',
    ]

    const rows = filteredSessions.map((session) => [
      session.session_date,
      `Session ${session.session_number}`,
      formatTime(session.start_time),
      formatTime(session.end_time),
      session.attendance_count,
      session.status,
    ])

    const escapeCSV = (value: string | number) =>
      `"${String(value).replace(/"/g, '""')}"`

    const csvContent = [
      headers.map(escapeCSV).join(','),
      ...rows.map((row) => row.map(escapeCSV).join(',')),
    ].join('\n')

    const blob = new Blob(
      ['\uFEFF' + csvContent],
      { type: 'text/csv;charset=utf-8;' }
    )

    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')

    link.href = url
    link.download = 'uomsa-attendance-history.csv'

    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)

    URL.revokeObjectURL(url)
  }

  const handleLogout = async () => {
    const { error } = await supabase.auth.signOut()

    if (error) {
      setError('Unable to sign out.')
      return
    }

    navigate('/admin/login', { replace: true })
  }

  const highestAttendance = Math.max(
    ...filteredSessions.map((session) => session.attendance_count),
    1
  )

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
            className="flex items-center gap-3 rounded-xl px-4 py-3 text-slate-600 hover:bg-slate-50"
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
            className="flex items-center gap-3 rounded-xl bg-emerald-50 px-4 py-3 text-emerald-800 font-semibold"
          >
            ▤ Attendance History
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

        <header className="bg-white border-b border-slate-200 px-5 md:px-8 py-5 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-xl font-bold text-slate-900">
              Attendance History
            </h2>

            <p className="text-sm text-slate-500 mt-1">
              Historical Jumu'a attendance records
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

        <div className="p-5 md:p-8 max-w-7xl mx-auto">

          <div className="mb-8">
            <h3 className="text-2xl font-bold text-slate-900">
              Attendance Overview
            </h3>

            <p className="text-slate-500 mt-2">
              Review and export historical attendance data.
            </p>
          </div>

          {error && (
            <div className="mb-6 rounded-xl bg-red-50 border border-red-100 p-4 text-sm text-red-700">
              {error}
            </div>
          )}

          {/* Summary */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 mb-8">

            <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-sm">
              <p className="text-sm text-slate-500">
                Total Attendance
              </p>

              <h3 className="text-4xl font-bold text-slate-900 mt-3">
                {loading ? '—' : totalAttendance}
              </h3>

              <p className="text-xs text-slate-400 mt-3">
                Based on current filters
              </p>
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-sm">
              <p className="text-sm text-slate-500">
                Sessions Found
              </p>

              <h3 className="text-4xl font-bold text-slate-900 mt-3">
                {loading ? '—' : filteredSessions.length}
              </h3>

              <p className="text-xs text-slate-400 mt-3">
                Based on current filters
              </p>
            </div>

          </div>

          {/* Filters */}
          <section className="bg-white border border-slate-200 rounded-2xl p-6 shadow-sm mb-8">

            <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
              <h3 className="text-lg font-bold text-slate-900">
                Filters
              </h3>

              <button
                onClick={() => {
                  setStartDate('')
                  setEndDate('')
                  setSessionFilter('all')
                }}
                className="text-sm font-semibold text-emerald-700 hover:text-emerald-800"
              >
                Clear filters
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-2">
                  From
                </label>

                <input
                  type="date"
                  value={startDate}
                  max={endDate || undefined}
                  onChange={(event) => setStartDate(event.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-2">
                  To
                </label>

                <input
                  type="date"
                  value={endDate}
                  min={startDate || undefined}
                  onChange={(event) => setEndDate(event.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-2">
                  Session
                </label>

                <select
                  value={sessionFilter}
                  onChange={(event) => setSessionFilter(event.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-4 py-3 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                >
                  <option value="all">All sessions</option>
                  <option value="1">Session 1</option>
                  <option value="2">Session 2</option>
                  <option value="3">Session 3</option>
                </select>
              </div>

            </div>
          </section>

          {/* History Table */}
          <section className="bg-white border border-slate-200 rounded-2xl shadow-sm">

            <div className="p-6 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-lg font-bold text-slate-900">
                  Attendance Records
                </h3>

                <p className="text-sm text-slate-500 mt-1">
                  {filteredSessions.length} session(s) found
                </p>
              </div>

              <button
                onClick={exportCSV}
                disabled={loading || filteredSessions.length === 0}
                className="rounded-xl bg-emerald-700 px-5 py-3 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
              >
                ↓ Export CSV
              </button>
            </div>

            <div className="overflow-x-auto">

              {loading ? (
                <p className="text-center text-slate-500 py-12">
                  Loading attendance history...
                </p>
              ) : filteredSessions.length === 0 ? (
                <div className="text-center py-12">
                  <h4 className="font-semibold text-slate-800">
                    No attendance records found
                  </h4>

                  <p className="text-sm text-slate-500 mt-2">
                    Try changing your filters or configure some sessions.
                  </p>
                </div>
              ) : (
                <table className="w-full text-sm text-left">
                  <thead className="bg-slate-50 text-slate-500">
                    <tr>
                      <th className="px-6 py-4 font-semibold">Date</th>
                      <th className="px-6 py-4 font-semibold">Session</th>
                      <th className="px-6 py-4 font-semibold">Time</th>
                      <th className="px-6 py-4 font-semibold">Attendance</th>
                      <th className="px-6 py-4 font-semibold">Status</th>
                    </tr>
                  </thead>

                  <tbody className="divide-y divide-slate-100">
                    {filteredSessions.map((session) => {
                      const percentage =
                        (session.attendance_count / highestAttendance) * 100

                      return (
                        <tr key={session.id} className="hover:bg-slate-50">
                          <td className="px-6 py-4 font-medium text-slate-800 whitespace-nowrap">
                            {formatJumuaDate(session.session_date)}
                          </td>

                          <td className="px-6 py-4 text-slate-700 whitespace-nowrap">
                            Session {session.session_number}
                          </td>

                          <td className="px-6 py-4 text-slate-600 whitespace-nowrap">
                            {formatTime(session.start_time)} – {formatTime(session.end_time)}
                          </td>

                          <td className="px-6 py-4 min-w-40">
                            <div className="flex items-center gap-3">
                              <span className="font-semibold text-slate-800">
                                {session.attendance_count}
                              </span>

                              <div className="h-2 flex-1 rounded-full bg-slate-100 overflow-hidden">
                                <div
                                  className="h-full rounded-full bg-emerald-600"
                                  style={{ width: `${percentage}%` }}
                                />
                              </div>
                            </div>
                          </td>

                          <td className="px-6 py-4 whitespace-nowrap">
                            <span className={`rounded-full px-3 py-1 text-xs font-medium ${
                              session.status === 'closed'
                                ? 'bg-slate-100 text-slate-600'
                                : 'bg-emerald-50 text-emerald-700'
                            }`}>
                              {session.status === 'closed'
                                ? 'Closed'
                                : 'Scheduled'}
                            </span>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              )}

            </div>
          </section>

          <footer className="mt-8 text-center text-xs text-slate-400">
            UOMSA Jumu'a Attendance Management System
          </footer>

        </div>
      </main>
    </div>
  )
}

export default AttendanceHistory
