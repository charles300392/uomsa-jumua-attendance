
import { useState } from 'react'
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
    <main className="min-h-screen bg-slate-50 flex items-center justify-center px-4 py-10">
      <div className="w-full max-w-md rounded-2xl bg-white p-8 shadow-sm border border-slate-200">

        {/* Header */}
        <div className="text-center">
          <div className="mx-auto mb-6 flex h-16 w-16 items-center justify-center rounded-full bg-emerald-50 text-emerald-700 text-2xl">
            ☪
          </div>

          <p className="text-sm font-semibold uppercase tracking-widest text-emerald-700">
            UOMSA
          </p>

          <h1 className="mt-2 text-3xl font-bold text-slate-900">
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
          className="mt-8 w-full rounded-xl bg-emerald-700 px-6 py-4 font-semibold text-white transition hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-60 flex items-center justify-center gap-2"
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
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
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
    </main>
  )
}

export default Attendance
