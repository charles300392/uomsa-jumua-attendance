import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../../lib/supabase'

interface SessionForm {
  session_number: number
  start_time: string
  end_time: string
}

interface SessionRecord {
  id: string
  session_date: string
  session_number: number
  start_time: string
  end_time: string
  status: string
  registration_open: boolean
}

interface EditForm {
  id: string
  session_date: string
  session_number: number
  start_time: string
  end_time: string
}

const getLocalDate = () => {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Toronto',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date())
}

const getLocalTime = (value: string) =>
  new Intl.DateTimeFormat('en-CA', {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone: 'America/Toronto',
  }).format(new Date(value))

// Convert a wall-clock date/time in America/Toronto to an ISO timestamp.
// This avoids relying on the administrator's browser timezone.
const torontoLocalDateTimeToISOString = (date: string, time: string) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date)
  const timeMatch = /^(\d{2}):(\d{2})$/.exec(time)

  if (!match || !timeMatch) {
    throw new Error('Invalid date or time.')
  }

  const [, year, month, day] = match
  const [, hour, minute] = timeMatch
  const target = Date.UTC(
    Number(year),
    Number(month) - 1,
    Number(day),
    Number(hour),
    Number(minute)
  )

  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Toronto',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  })

  // Resolve the Toronto UTC offset. Iterate to account for daylight saving time.
  let candidate = target

  for (let i = 0; i < 3; i++) {
    const parts = formatter.formatToParts(new Date(candidate))
    const values = Object.fromEntries(
      parts
        .filter((part) => part.type !== 'literal')
        .map((part) => [part.type, Number(part.value)])
    ) as Record<string, number>

    const representedAsUTC = Date.UTC(
      values.year,
      values.month - 1,
      values.day,
      values.hour,
      values.minute
    )

    candidate = target - (representedAsUTC - candidate)
  }

  const finalParts = formatter.formatToParts(new Date(candidate))
  const finalValues = Object.fromEntries(
    finalParts
      .filter((part) => part.type !== 'literal')
      .map((part) => [part.type, part.value])
  )

  if (
    finalValues.year !== year ||
    finalValues.month !== month ||
    finalValues.day !== day ||
    finalValues.hour !== hour ||
    finalValues.minute !== minute
  ) {
    throw new Error(
      'The selected time is invalid in the America/Toronto timezone (possibly due to a daylight-saving transition).'
    )
  }

  return new Date(candidate).toISOString()
}

const formatDate = (value: string) =>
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

const canOpenSession = (
  session: SessionRecord,
  currentTime: number
) => {
  const now = new Date(currentTime)

  const ottawaDate = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Toronto',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now)

  const start = new Date(session.start_time).getTime()
  const end = new Date(session.end_time).getTime()

  return (
    session.session_date === ottawaDate &&
    currentTime >= start &&
    currentTime < end &&
    session.status !== 'closed'
  )
}

const getErrorMessage = (error: unknown, fallback: string) => {
  if (error instanceof Error && error.message) return error.message

  if (typeof error === 'object' && error !== null) {
    const details = error as {
      message?: unknown
      details?: unknown
      hint?: unknown
    }

    for (const value of [details.message, details.details, details.hint]) {
      if (typeof value === 'string' && value) return value
    }
  }

  return fallback
}

const initialSessions: SessionForm[] = [
  { session_number: 1, start_time: '12:00', end_time: '13:00' },
  { session_number: 2, start_time: '13:15', end_time: '14:15' },
  { session_number: 3, start_time: '14:30', end_time: '15:30' },
]

function Sessions() {
  const [activeTab, setActiveTab] = useState<'edit' | 'create'>('edit')

  const [selectedDate, setSelectedDate] = useState(getLocalDate())
  const [sessions, setSessions] = useState<SessionForm[]>(initialSessions)
  const [existing, setExisting] = useState<SessionRecord[]>([])
  const [upcomingSessions, setUpcomingSessions] = useState<SessionRecord[]>([])

  const [editingSession, setEditingSession] = useState<EditForm | null>(null)

  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [updatingRegistrationId, setUpdatingRegistrationId] = useState<string | null>(null)

  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  // Keep the current time updated so buttons unlock at the correct time
  const [currentTime, setCurrentTime] = useState(0)

  useEffect(() => {
    const updateCurrentTime = () => {
      setCurrentTime(Date.now())
    }

    updateCurrentTime()
    const interval = window.setInterval(updateCurrentTime, 15000)

    return () => window.clearInterval(interval)
  }, [])

  const groupedSessions = useMemo(() => {
    return upcomingSessions.reduce<Record<string, SessionRecord[]>>(
      (groups, session) => {
        if (!groups[session.session_date]) {
          groups[session.session_date] = []
        }

        groups[session.session_date].push(session)
        return groups
      },
      {}
    )
  }, [upcomingSessions])

  const loadUpcomingSessions = async () => {
    const { data, error } = await supabase
      .from('sessions')
      .select('*')
      .gte('session_date', getLocalDate())
      .order('session_date')
      .order('session_number')

    if (error) throw error

    setUpcomingSessions(data ?? [])
  }

  // Open or close registration for a session
  const toggleRegistration = async (session: SessionRecord) => {
    const newValue = !session.registration_open

    setError('')
    setMessage('')
    setUpdatingRegistrationId(session.id)

    try {
      const { error } = await supabase.rpc('set_session_registration', {
        p_session_id: session.id,
        p_open: newValue,
      })

      if (error) throw error

      await loadUpcomingSessions()

      const { data, error: reloadError } = await supabase
        .from('sessions')
        .select('*')
        .eq('session_date', session.session_date)
        .order('session_number')

      if (reloadError) throw reloadError

      setExisting(data ?? [])

      setMessage(
        `Registration ${newValue ? 'opened' : 'closed'} for Session ${session.session_number}.`
      )
    } catch (err) {
      console.error('Registration update error:', err)

      setError(
        err instanceof Error
          ? err.message
          : 'Unable to update registration status.'
      )
    } finally {
      setUpdatingRegistrationId(null)
    }
  }

  // Delete one session via guarded RPC (refuses if it has attendance records)
  const deleteSession = async (session: SessionRecord) => {
    const confirmed = window.confirm(
      `Are you sure you want to delete Jumu'a Session ${session.session_number} on ${formatDate(session.session_date)}? Sessions that already have attendance records cannot be deleted.`
    )

    if (!confirmed) return

    setDeleting(true)
    setError('')
    setMessage('')

    try {
      const { error } = await supabase.rpc('delete_session', {
        p_session_id: session.id,
      })

      if (error) throw error

      if (editingSession?.id === session.id) {
        setEditingSession(null)
      }

      await loadUpcomingSessions()

      setMessage(
        `Jumu'a Session ${session.session_number} deleted successfully.`
      )
    } catch (err: unknown) {
      console.error('Delete session error:', err)
      setError(getErrorMessage(err, 'Unable to delete session.'))
    } finally {
      setDeleting(false)
    }
  }

  // Delete all sessions for one Jumu'a date via guarded RPC
  const deleteEntireJumua = async (
    date: string,
    dateSessions: SessionRecord[]
  ) => {
    const confirmed = window.confirm(
      `Are you sure you want to delete the entire Jumu'a schedule for ${formatDate(date)}? This will delete all ${dateSessions.length} configured session(s) This cannot be undone. A Jumu'a that already has attendance records cannot be deleted.`
    )

    if (!confirmed) return

    setDeleting(true)
    setError('')
    setMessage('')

    try {
      const { error } = await supabase.rpc('delete_jumua_date', {
        p_session_date: date,
      })

      if (error) throw error

      if (editingSession && editingSession.session_date === date) {
        setEditingSession(null)
      }

      await loadUpcomingSessions()

      setMessage(
        `The entire Jumu'a schedule for ${formatDate(date)} was deleted successfully.`
      )
    } catch (err: unknown) {
      console.error('Delete entire Jumu’a error:', err)

      setError(
        getErrorMessage(err, '') ||
        'Unable to delete the Jumu’a schedule.'
      )
    } finally {
      setDeleting(false)
    }
  }

  // Load upcoming sessions
  useEffect(() => {
    const load = async () => {
      try {
        await loadUpcomingSessions()
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : 'Unable to load upcoming sessions.'
        )
      }
    }

    void load()
  }, [])

  // Load sessions for the selected date
  useEffect(() => {
    const loadSessions = async () => {
      setLoading(true)
      setError('')
      setMessage('')

      const { data, error } = await supabase
        .from('sessions')
        .select('*')
        .eq('session_date', selectedDate)
        .order('session_number')

      if (error) {
        setError(error.message)
        setLoading(false)
        return
      }

      setExisting(data ?? [])

      const updated = initialSessions.map((defaultSession) => {
        const record = data?.find(
          (item) =>
            item.session_number === defaultSession.session_number
        )

        return record
          ? {
              session_number: record.session_number,
              start_time: getLocalTime(record.start_time),
              end_time: getLocalTime(record.end_time),
            }
          : defaultSession
      })

      setSessions(updated)
      setLoading(false)
    }

    void loadSessions()
  }, [selectedDate])

  const updateTime = (
    index: number,
    field: 'start_time' | 'end_time',
    value: string
  ) => {
    setSessions((previous) =>
      previous.map((session, i) =>
        i === index
          ? { ...session, [field]: value }
          : session
      )
    )
  }

  // Create or update the three sessions through the protected database RPC
  const saveSchedule = async () => {
    setError('')
    setMessage('')

    if (selectedDate < getLocalDate()) {
      setError('Please select today or a future date.')
      return
    }

    let payload: {
      session_number: number
      start_time: string
      end_time: string
    }[]

    try {
      payload = sessions.map((session) => ({
        session_number: session.session_number,
        start_time: torontoLocalDateTimeToISOString(
          selectedDate,
          session.start_time
        ),
        end_time: torontoLocalDateTimeToISOString(
          selectedDate,
          session.end_time
        ),
      }))
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Invalid session date or time.'
      )
      return
    }

    for (const session of payload) {
      if (new Date(session.end_time) <= new Date(session.start_time)) {
        setError(`Invalid times for Session ${session.session_number}.`)
        return
      }
    }

    const sorted = [...payload].sort(
      (a, b) => new Date(a.start_time).getTime() - new Date(b.start_time).getTime()
    )

    for (let i = 1; i < sorted.length; i++) {
      if (new Date(sorted[i].start_time) < new Date(sorted[i - 1].end_time)) {
        setError('Sessions cannot overlap.')
        return
      }
    }

    setSaving(true)

    try {
      const { error } = await supabase.rpc('save_jumua_schedule', {
        p_session_date: selectedDate,
        p_sessions: payload,
      })

      if (error) throw error

      await loadUpcomingSessions()

      const { data, error: reloadError } = await supabase
        .from('sessions')
        .select('*')
        .eq('session_date', selectedDate)
        .order('session_number')

      if (reloadError) throw reloadError

      setExisting(data ?? [])
      setMessage('Schedule saved successfully!')
    } catch (err) {
      console.error('Save schedule error:', err)
      setError(
        err instanceof Error ? err.message : 'Unable to save schedule.'
      )
    } finally {
      setSaving(false)
    }
  }

  const openEditor = (session: SessionRecord) => {
    setEditingSession({
      id: session.id,
      session_date: session.session_date,
      session_number: session.session_number,
      start_time: getLocalTime(session.start_time),
      end_time: getLocalTime(session.end_time),
    })

    setError('')
    setMessage('')
  }

  // Edit one session through the protected database RPC
  const saveEditedSession = async () => {
    if (!editingSession) return

    setError('')
    setMessage('')

    const {
      id,
      session_date,
      session_number,
      start_time,
      end_time,
    } = editingSession

    if (!session_date || session_date < getLocalDate()) {
      setError('Please select today or a future date.')
      return
    }

    let startISOString: string
    let endISOString: string

    try {
      startISOString = torontoLocalDateTimeToISOString(
        session_date,
        start_time
      )
      endISOString = torontoLocalDateTimeToISOString(
        session_date,
        end_time
      )
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Invalid session date or time.'
      )
      return
    }

    if (new Date(endISOString) <= new Date(startISOString)) {
      setError('End time must be later than start time.')
      return
    }

    setSaving(true)

    try {
      const { error } = await supabase.rpc('update_session_schedule', {
        p_session_id: id,
        p_session_date: session_date,
        p_start_time: startISOString,
        p_end_time: endISOString,
      })

      if (error) throw error

      await loadUpcomingSessions()

      if (selectedDate === session_date) {
        const { data, error: reloadError } = await supabase
          .from('sessions')
          .select('*')
          .eq('session_date', session_date)
          .order('session_number')

        if (reloadError) throw reloadError
        setExisting(data ?? [])
      }

      setEditingSession(null)
      setMessage(`Session ${session_number} updated successfully!`)
    } catch (err) {
      console.error('Update session error:', err)
      setError(
        err instanceof Error ? err.message : 'Unable to update session.'
      )
    } finally {
      setSaving(false)
    }
  }

  const getStatusStyle = (status: string) => {
    if (status === 'open') {
      return 'bg-emerald-50 text-emerald-700'
    }

    if (status === 'closed') {
      return 'bg-slate-100 text-slate-600'
    }

    return 'bg-blue-50 text-blue-700'
  }

  return (
    <div className="min-h-screen bg-slate-50">

      {/* Header */}
      <header className="bg-white border-b border-slate-200 px-6 py-5">
        <div className="max-w-6xl mx-auto flex items-center justify-between">
          <div>
            <h1 className="text-xl font-bold text-slate-900">UOMSA</h1>
            <p className="text-sm text-slate-500">Session Management</p>
          </div>

          <Link
            to="/admin/dashboard"
            className="text-sm font-medium text-emerald-700 hover:text-emerald-900"
          >
            ← Dashboard
          </Link>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-5 py-8">

        <div className="mb-8">
          <h2 className="text-2xl font-bold text-slate-900">
            Manage Jumu'a Sessions
          </h2>
          <p className="text-slate-500 mt-2">
            Plan, review and edit Friday prayer sessions.
          </p>
        </div>

        {/* Feedback */}
        {error && (
          <div
            role="alert"
            className="mb-5 rounded-xl bg-red-50 p-4 text-sm text-red-700"
          >
            {error}
          </div>
        )}

        {message && (
          <div
            role="status"
            className="mb-5 rounded-xl bg-emerald-50 p-4 text-sm text-emerald-800"
          >
            {message}
          </div>
        )}

        {/* Horizontal tabs */}
        <div className="mb-8 border-b border-slate-200">
          <div className="flex gap-8 overflow-x-auto">

            <button
              onClick={() => {
                setActiveTab('edit')
                setError('')
                setMessage('')
                setEditingSession(null)
              }}
              className={`whitespace-nowrap pb-4 text-sm font-semibold border-b-2 transition ${
                activeTab === 'edit'
                  ? 'border-emerald-600 text-emerald-700'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              Edit Existing Sessions
            </button>

            <button
              onClick={() => {
                setActiveTab('create')
                setError('')
                setMessage('')
                setEditingSession(null)
              }}
              className={`whitespace-nowrap pb-4 text-sm font-semibold border-b-2 transition ${
                activeTab === 'create'
                  ? 'border-emerald-600 text-emerald-700'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              Create New Sessions
            </button>

          </div>
        </div>

        {/* EDIT EXISTING SESSIONS */}
        {activeTab === 'edit' && (
          <>
            <section className="mb-10">

              <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
                <div>
                  <h3 className="text-xl font-bold text-slate-900">
                    Upcoming Sessions
                  </h3>
                  <p className="text-sm text-slate-500 mt-1">
                    All configured sessions from today onward.
                  </p>
                </div>

                <span className="rounded-full bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-700">
                  {upcomingSessions.length} sessions
                </span>
              </div>

              {Object.keys(groupedSessions).length === 0 ? (
                <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center">
                  <p className="font-semibold text-slate-800">
                    No upcoming sessions
                  </p>
                  <p className="text-sm text-slate-500 mt-2">
                    Create your first Friday schedule.
                  </p>
                </div>
              ) : (
                <div className="space-y-5">
                  {Object.entries(groupedSessions).map(([date, dateSessions]) => (
                    <div
                      key={date}
                      className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden"
                    >
                      <div className="px-6 py-4 bg-slate-50 border-b border-slate-200 flex flex-wrap justify-between items-center gap-3">
                        <div>
                          <h4 className="font-bold text-slate-900">
                            {formatDate(date)}
                          </h4>
                          <p className="text-xs text-slate-500 mt-1">
                            {dateSessions.length} configured session(s)
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-4">
                          <button
                            onClick={() => {
                              setSelectedDate(date)
                              setActiveTab('create')
                            }}
                            className="text-sm font-semibold text-emerald-700 hover:text-emerald-900"
                          >
                            View schedule ↓
                          </button>

                          <button
                            onClick={() =>
                              deleteEntireJumua(date, dateSessions)
                            }
                            disabled={deleting}
                            className="rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-sm font-semibold text-red-700 hover:bg-red-100 disabled:opacity-50"
                          >
                            {deleting ? 'Deleting...' : 'Delete entire Jumu’a'}
                          </button>
                        </div>
                      </div>

                      <div className="divide-y divide-slate-100">
                        {dateSessions.map((session) => {
                          const canOpen = canOpenSession(session, currentTime)

                          return (
                            <div
                              key={session.id}
                              className="px-6 py-5 flex flex-wrap items-center justify-between gap-4"
                            >
                              <div>
                                <h5 className="font-semibold text-slate-900">
                                  Jumu'a Session {session.session_number}
                                </h5>

                                <p className="text-sm text-slate-500 mt-1">
                                  {formatTime(session.start_time)} – {formatTime(session.end_time)}
                                </p>

                                <span className={`inline-block mt-2 rounded-full px-3 py-1 text-xs font-medium ${getStatusStyle(session.status)}`}>
                                  {session.status}
                                </span>

                                <div className="mt-3 flex flex-wrap items-center gap-3">
                                  <span
                                    className={`rounded-full px-3 py-1 text-xs font-medium ${
                                      session.registration_open
                                        ? 'bg-emerald-50 text-emerald-700'
                                        : 'bg-slate-100 text-slate-600'
                                    }`}
                                  >
                                    {session.registration_open
                                      ? 'Registration open'
                                      : 'Registration closed'}
                                  </span>

                                  <button
                                    onClick={() => toggleRegistration(session)}
                                    disabled={
                                      deleting ||
                                      updatingRegistrationId !== null ||
                                      (!session.registration_open && !canOpen)
                                    }
                                    className={`rounded-lg px-3 py-2 text-sm font-semibold disabled:opacity-50 ${
                                      session.registration_open
                                        ? 'border border-red-200 bg-red-50 text-red-700 hover:bg-red-100'
                                        : 'border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                                    }`}
                                  >
                                    {updatingRegistrationId === session.id
                                      ? 'Updating...'
                                      : session.registration_open
                                        ? 'Close registration'
                                        : 'Open registration'}
                                  </button>

                                  {!session.registration_open && !canOpen && (
                                    <p className="w-full text-xs text-slate-500">
                                      Registration can only be opened during the scheduled session time.
                                    </p>
                                  )}
                                </div>
                              </div>

                              <div className="flex flex-wrap gap-2">
                                <button
                                  onClick={() => openEditor(session)}
                                  disabled={deleting}
                                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                                >
                                  Edit session
                                </button>

                                <button
                                  onClick={() => deleteSession(session)}
                                  disabled={deleting}
                                  className="rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm font-semibold text-red-700 hover:bg-red-100 disabled:opacity-50"
                                >
                                  Delete session
                                </button>
                              </div>
                            </div>
                          )
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Individual editor */}
            {editingSession && (
              <section className="mb-10 bg-white border-2 border-emerald-200 rounded-2xl p-6 shadow-sm">

                <div className="flex justify-between items-center mb-6">
                  <div>
                    <h3 className="text-lg font-bold text-slate-900">
                      Edit Jumu'a Session {editingSession.session_number}
                    </h3>
                    <p className="text-sm text-slate-500 mt-1">
                      Modify this session without changing the others.
                    </p>
                  </div>

                  <button
                    onClick={() => setEditingSession(null)}
                    className="text-slate-500 hover:text-slate-900"
                  >
                    ✕
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">

                  <div>
                    <label className="block text-sm font-medium text-slate-600 mb-2">
                      Jumu'a date
                    </label>
                    <input
                      type="date"
                      min={getLocalDate()}
                      value={editingSession.session_date}
                      onChange={(e) =>
                        setEditingSession({
                          ...editingSession,
                          session_date: e.target.value,
                        })
                      }
                      className="w-full rounded-xl border border-slate-300 px-4 py-3"
                    />
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-slate-600 mb-2">
                      Start time
                    </label>
                    <input
                      type="time"
                      value={editingSession.start_time}
                      onChange={(e) =>
                        setEditingSession({
                          ...editingSession,
                          start_time: e.target.value,
                        })
                      }
                      className="w-full rounded-xl border border-slate-300 px-4 py-3"
                    />
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-slate-600 mb-2">
                      End time
                    </label>
                    <input
                      type="time"
                      value={editingSession.end_time}
                      onChange={(e) =>
                        setEditingSession({
                          ...editingSession,
                          end_time: e.target.value,
                        })
                      }
                      className="w-full rounded-xl border border-slate-300 px-4 py-3"
                    />
                  </div>

                </div>

                <div className="flex flex-wrap justify-end gap-3 mt-6">
                  <button
                    onClick={() => setEditingSession(null)}
                    className="rounded-xl border border-slate-300 px-5 py-3 text-sm font-semibold text-slate-700"
                  >
                    Cancel
                  </button>

                  <button
                    onClick={saveEditedSession}
                    disabled={saving}
                    className="rounded-xl bg-emerald-700 px-6 py-3 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                  >
                    {saving ? 'Saving...' : 'Save changes'}
                  </button>
                </div>
              </section>
            )}
          </>
        )}

        {/* CREATE NEW SESSIONS */}
        {activeTab === 'create' && (
          <section className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm">

            <div className="mb-6">
              <h3 className="text-xl font-bold text-slate-900">
                Create / Configure Schedule
              </h3>
              <p className="text-sm text-slate-500 mt-1">
                Configure all three sessions for a selected Friday.
              </p>
            </div>

            <div className="mb-6">
              <label className="block text-sm font-semibold text-slate-700 mb-3">
                Select Jumu'a date
              </label>

              <input
                type="date"
                min={getLocalDate()}
                value={selectedDate}
                onChange={(e) => setSelectedDate(e.target.value)}
                className="w-full sm:w-auto rounded-xl border border-slate-300 px-4 py-3"
              />
            </div>

            <div className="space-y-5">

              {sessions.map((session, index) => (
                <div
                  key={session.session_number}
                  className="rounded-xl border border-slate-200 p-5"
                >
                  <div className="flex justify-between items-center mb-5">
                    <h4 className="font-bold text-slate-900">
                      Jumu'a Session {session.session_number}
                    </h4>

                    <span className="text-xs text-slate-500">
                      {existing.some(
                        (item) => item.session_number === session.session_number
                      )
                        ? 'Existing session'
                        : 'New session'}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">

                    <div>
                      <label className="block text-sm text-slate-600 mb-2">
                        Start time
                      </label>
                      <input
                        type="time"
                        value={session.start_time}
                        onChange={(e) =>
                          updateTime(index, 'start_time', e.target.value)
                        }
                        className="w-full rounded-xl border border-slate-300 px-4 py-3"
                      />
                    </div>

                    <div>
                      <label className="block text-sm text-slate-600 mb-2">
                        End time
                      </label>
                      <input
                        type="time"
                        value={session.end_time}
                        onChange={(e) =>
                          updateTime(index, 'end_time', e.target.value)
                        }
                        className="w-full rounded-xl border border-slate-300 px-4 py-3"
                      />
                    </div>

                  </div>
                </div>
              ))}

            </div>

            <div className="flex justify-end mt-7">
              <button
                onClick={saveSchedule}
                disabled={loading || saving}
                className="w-full sm:w-auto rounded-xl bg-emerald-700 px-7 py-4 font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
              >
                {loading
                  ? 'Loading...'
                  : saving
                    ? 'Saving...'
                    : 'Save Schedule'}
              </button>
            </div>

          </section>
        )}

      </main>
    </div>
  )
}

export default Sessions
