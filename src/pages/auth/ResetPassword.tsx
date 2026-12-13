import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import AuthShell from '../../components/AuthShell'
import { markInitialUrlHandled, peekInitialUrl } from '../../lib/initialAuthLink'
import { friendlyAuthError, readAuthParams } from '../../lib/auth'

const MIN_LENGTH = 8

/** Page opened from the password-recovery email. */
function ResetPassword() {
  const navigate = useNavigate()
  const location = useLocation()
  const [status, setStatus] = useState<'checking' | 'ready' | 'invalid'>('checking')
  const [linkError, setLinkError] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    let active = true
    markInitialUrlHandled()

    const check = async () => {
      const initial = peekInitialUrl()
      const params = readAuthParams(
        location.search || initial.search,
        location.hash || initial.hash
      )

      if (params.hasError) {
        if (active) {
          setLinkError(friendlyAuthError(params.errorCode))
          setStatus('invalid')
        }
        return
      }

      try {
        const { data } = await supabase.auth.getSession()
        if (!active) return
        if (data.session) {
          setStatus('ready')
        } else {
          setLinkError('This reset link is not valid or has already been used. Please request a new one.')
          setStatus('invalid')
        }
      } catch (err) {
        if (!active) return
        setLinkError(friendlyAuthError(err instanceof Error ? err.message : ''))
        setStatus('invalid')
      }
    }

    void check()
    return () => {
      active = false
    }
  }, [location.search, location.hash])

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setError('')

    if (password.length < MIN_LENGTH) {
      setError(`Your password must be at least ${MIN_LENGTH} characters.`)
      return
    }
    if (password !== confirm) {
      setError('The two passwords do not match.')
      return
    }

    setSaving(true)
    try {
      const { error: updateError } = await supabase.auth.updateUser({ password })
      if (updateError) throw updateError

      await supabase.auth.signOut()
      navigate('/admin/login', {
        replace: true,
        state: { message: 'Your password was updated. Please sign in with your new password.' },
      })
    } catch (err) {
      setError(friendlyAuthError(err instanceof Error ? err.message : ''))
    } finally {
      setSaving(false)
    }
  }

  if (status === 'checking') {
    return (
      <AuthShell title="Reset password">
        <div role="status" aria-live="polite" className="py-4 text-center text-slate-600">
          Checking your link...
        </div>
      </AuthShell>
    )
  }

  if (status === 'invalid') {
    return (
      <AuthShell title="Link problem">
        <div role="alert" className="rounded-xl bg-red-50 p-4 text-sm text-red-700">
          {linkError}
        </div>
        <Link to="/admin/login" className="btn-primary mt-6 w-full">
          Back to sign in
        </Link>
      </AuthShell>
    )
  }

  return (
    <AuthShell title="Choose a new password" subtitle={`At least ${MIN_LENGTH} characters.`}>
      <form onSubmit={handleSubmit} className="space-y-5">
        <div>
          <label htmlFor="new-password" className="mb-2 block text-sm font-medium text-slate-700">
            New password
          </label>
          <input
            id="new-password"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            minLength={MIN_LENGTH}
            autoComplete="new-password"
            className="input"
          />
        </div>
        <div>
          <label htmlFor="confirm-password" className="mb-2 block text-sm font-medium text-slate-700">
            Confirm new password
          </label>
          <input
            id="confirm-password"
            type="password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            required
            autoComplete="new-password"
            className="input"
          />
        </div>

        {error && (
          <div role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">
            {error}
          </div>
        )}

        <button type="submit" disabled={saving} className="btn-primary w-full py-4">
          {saving ? 'Saving...' : 'Update password'}
        </button>
      </form>
    </AuthShell>
  )
}

export default ResetPassword
