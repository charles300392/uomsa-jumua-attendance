
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { registerAttendance, RegistrationError } from '../lib/attendance'

function Attendance() {
  const [loading, setLoading] = useState(false)
  const [message, setMessage] = useState('')
  const [resultType, setResultType] = useState<
    'success' | 'already' | 'error' | ''
  >('')

  const handleRegistration = async () => {
    if (loading) return

    setLoading(true)
    setMessage('')
    setResultType('')

    try {
      const result = await registerAttendance()

      if (result.alreadyRegistered) {
        setMessage(
          `Your attendance has already been recorded for Session ${result.sessionNumber}.`
        )
        setResultType('already')
      } else {
        setMessage(
          `Your attendance for Session ${result.sessionNumber} has been successfully recorded!`
        )
        setResultType('success')
      }
    } catch (err) {
      const kind = err instanceof RegistrationError ? err.kind : 'unknown'

      if (kind === 'no-session') {
        setMessage(
          'There is currently no active registration. Please try again during one of the Jumu’a sessions.'
        )
      } else if (kind === 'network') {
        setMessage(
          'No connection. Your attendance was NOT recorded. Please check your internet connection and tap the button again.'
        )
      } else {
        setMessage(
          'Unable to record your attendance. Please try again or contact a UOMSA volunteer.'
        )
      }

      setResultType('error')
    } finally {
      setLoading(false)
    }
  }

  return (
    <main className="islamic-pattern min-h-screen flex flex-col items-center justify-center px-4 py-10">
      <div className="card w-full max-w-md p-8">

        {/* Header */}
        <div className="text-center">
          <div className="mx-auto mb-6 flex h-16 w-16 items-center justify-center rounded-full bg-brand-700 text-white text-2xl">
            ☪
          </div>

          <p className="text-sm font-semibold uppercase tracking-widest text-brand-700">
            UOMSA
          </p>

          <h1 className="mt-2 text-3xl font-bold text-brand-900">
            Jumu'a Attendance
          </h1>

          <p className="mt-4 text-slate-500 leading-relaxed">
            Assalamu Alaykum!
            <br />
            Please confirm your attendance for today's Jumu'a prayer.
          </p>
        </div>

        {/* Registration Button */}
        <button
          onClick={handleRegistration}
          disabled={loading}
          className="btn-primary mt-8 w-full py-4 text-lg"
        >
          {loading ? (
            <>
              <span className="h-5 w-5 animate-spin rounded-full border-2 border-white border-t-transparent" />
              Registering...
            </>
          ) : (
            'Confirm my attendance'
          )}
        </button>

        {/* Feedback */}
        {message && (
          <div
            role="status"
            aria-live="polite"
            className={`mt-5 rounded-xl border p-4 text-center text-sm ${
              resultType === 'success'
                ? 'border-brand-200 bg-brand-50 text-brand-800'
                : resultType === 'already'
                  ? 'border-blue-200 bg-blue-50 text-blue-800'
                  : 'border-red-200 bg-red-50 text-red-700'
            }`}
          >
            <p className="font-semibold mb-1">
              {resultType === 'success'
                ? 'Attendance confirmed!'
                : resultType === 'already'
                  ? 'Already registered'
                  : 'Not recorded'}
            </p>

            {message}
          </div>
        )}

        {/* Privacy Notice */}
        <div className="mt-8 border-t border-slate-100 pt-5">
          <p className="text-center text-xs text-slate-400 leading-relaxed">
            Your attendance is recorded anonymously.
            <br />
            No personal information is collected.
          </p>
        </div>

      </div>

      {/* Secondary navigation: deliberately quiet; authorization is enforced by Supabase, not by this link. */}
      <footer className="mt-6 text-center">
        <Link
          to="/admin/login"
          className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs text-brand-800/70 hover:bg-white/70 hover:text-brand-800 focus-visible:outline-2 focus-visible:outline-brand-600"
        >
          <svg aria-hidden="true" viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <rect x="4" y="11" width="16" height="10" rx="2" />
            <path d="M8 11V7a4 4 0 0 1 8 0v4" />
          </svg>
          Admin Portal
        </Link>
      </footer>
    </main>
  )
}

export default Attendance
