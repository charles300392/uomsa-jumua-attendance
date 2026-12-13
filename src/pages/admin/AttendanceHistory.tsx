
import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import AdminLayout from '../../components/admin/AdminLayout'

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
  const [sessions, setSessions] = useState<SessionRecord[]>([])
  const [startDate, setStartDate] = useState('')
  const [endDate, setEndDate] = useState('')
  const [sessionFilter, setSessionFilter] = useState('all')
  const [search, setSearch] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    const loadHistory = async () => {
      setLoading(true)
      setError('')

      try {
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

      const query = search.trim().toLowerCase()
      const matchesSearch =
        !query ||
        [formatJumuaDate(session.session_date), `session ${session.session_number}`, session.status, session.session_date]
          .join(' ')
          .toLowerCase()
          .includes(query)

      return (
        matchesStartDate &&
        matchesEndDate &&
        matchesSession &&
        matchesSearch
      )
    })
  }, [sessions, startDate, endDate, sessionFilter, search])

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

  const highestAttendance = Math.max(
    ...filteredSessions.map((session) => session.attendance_count),
    1
  )

  const hasFilters = Boolean(startDate || endDate || search || sessionFilter !== 'all')
  const clearFilters = () => {
    setStartDate('')
    setEndDate('')
    setSearch('')
    setSessionFilter('all')
  }

  return (
    <AdminLayout
      eyebrow="Records"
      title="Attendance history"
      description="Every Jumu'a session on record. Historical attendance is protected and cannot be edited or deleted from the application."
      actions={
        <button onClick={exportCSV} disabled={filteredSessions.length === 0} className="btn-secondary">
          Export CSV
        </button>
      }
    >
      {error && (
        <div role="alert" className="mb-8 rounded-lg border border-red-100 bg-red-50 p-4 text-sm text-red-700">
          {error}
        </div>
      )}

      {/* Filters */}
      <form
        onSubmit={(event) => event.preventDefault()}
        aria-label="Filter attendance"
        className="grid gap-4 sm:grid-cols-2 lg:grid-cols-[1.4fr_1fr_1fr_1fr_auto] lg:items-end"
      >
        <div>
          <label htmlFor="history-search" className="meta mb-1.5 block font-medium">Search</label>
          <input
            id="history-search"
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Date, session or status"
            className="input py-2.5"
          />
        </div>
        <div>
          <label htmlFor="history-from" className="meta mb-1.5 block font-medium">From</label>
          <input id="history-from" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="input py-2.5" />
        </div>
        <div>
          <label htmlFor="history-to" className="meta mb-1.5 block font-medium">To</label>
          <input id="history-to" type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="input py-2.5" />
        </div>
        <div>
          <label htmlFor="history-session" className="meta mb-1.5 block font-medium">Session</label>
          <select id="history-session" value={sessionFilter} onChange={(e) => setSessionFilter(e.target.value)} className="input py-2.5">
            <option value="all">All sessions</option>
            <option value="1">Session 1</option>
            <option value="2">Session 2</option>
            <option value="3">Session 3</option>
          </select>
        </div>
        <button type="button" onClick={clearFilters} disabled={!hasFilters} className="btn-secondary py-2.5">
          Clear
        </button>
      </form>

      {/* Records */}
      <section aria-labelledby="records-heading" className="rule mt-10 pt-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 id="records-heading" className="section-title">Attendance Records</h2>
            <p className="meta mt-1">
              {loading ? 'Loading...' : `${filteredSessions.length} of ${sessions.length} sessions shown`}
            </p>
          </div>
          <p className="text-right">
            <span className="stat-number text-4xl">{totalAttendance}</span>
            <span className="meta ml-2">total attendance</span>
          </p>
        </div>

        {loading ? (
          <p className="meta mt-10">Loading attendance history...</p>
        ) : filteredSessions.length === 0 ? (
          <div className="mt-10">
            <p className="lede">
              {sessions.length === 0
                ? "No Jumu'a sessions have been recorded yet."
                : 'No sessions match these filters.'}
            </p>
            {sessions.length === 0 ? (
              <Link to="/admin/sessions" className="btn-primary mt-5">Configure sessions</Link>
            ) : (
              <button onClick={clearFilters} className="btn-secondary mt-5">Clear filters</button>
            )}
          </div>
        ) : (
          <div className="mt-6 overflow-x-auto">
            <table className="w-full min-w-[34rem] border-collapse text-[0.95rem]">
              <thead>
                <tr className="border-b border-brand-200">
                  <th scope="col" className="table-head py-3 pr-4">Jumu'a</th>
                  <th scope="col" className="table-head py-3 pr-4">Session</th>
                  <th scope="col" className="table-head hidden py-3 pr-4 sm:table-cell">Time</th>
                  <th scope="col" className="table-head hidden py-3 pr-4 sm:table-cell">Status</th>
                  <th scope="col" className="table-head py-3 text-right">Attendance</th>
                </tr>
              </thead>
              <tbody>
                {filteredSessions.map((session) => (
                  <tr key={session.id} className="border-b border-brand-100 align-middle">
                    <td className="py-4 pr-4 text-slate-900">{formatJumuaDate(session.session_date)}</td>
                    <td className="py-4 pr-4 font-medium text-brand-900">Session {session.session_number}</td>
                    <td className="meta hidden py-4 pr-4 sm:table-cell">
                      {formatTime(session.start_time)} – {formatTime(session.end_time)}
                    </td>
                    <td className="hidden py-4 pr-4 sm:table-cell">
                      <span className={session.registration_open ? 'badge-live' : session.status === 'closed' ? 'badge-muted' : 'badge-warn'}>
                        {session.registration_open ? 'Open' : session.status === 'closed' ? 'Closed' : 'Scheduled'}
                      </span>
                    </td>
                    <td className="py-4 text-right">
                      <span className="stat-number text-xl">{session.attendance_count}</span>
                      <div
                        className="ml-auto mt-1.5 h-1 w-24 overflow-hidden rounded-full bg-brand-50"
                        role="img"
                        aria-label={`${Math.round((session.attendance_count / highestAttendance) * 100)}% of the busiest session shown`}
                      >
                        <div className="h-full rounded-full bg-brand-400" style={{ width: `${(session.attendance_count / highestAttendance) * 100}%` }} />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </AdminLayout>
  )
}

export default AttendanceHistory
