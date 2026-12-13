import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import AuthShell from '../../components/AuthShell'
import {
  MAGIC_LINK_REDIRECT,
  NOT_AUTHORIZED_MESSAGE,
  RECOVERY_REDIRECT,
  authRedirectUrl,
  friendlyAuthError,
  isCurrentUserAdmin,
} from '../../lib/auth'

type Mode = 'password' | 'magic' | 'forgot'
const COOLDOWN_SECONDS = 60

function AdminLogin() {
  const navigate = useNavigate()
  const location = useLocation()
  const state = location.state as { message?: string; error?: string } | null

  const [mode, setMode] = useState<Mode>('password')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(state?.error ?? '')
  const [notice, setNotice] = useState(state?.message ?? '')
  const [cooldown, setCooldown] = useState(0)

  useEffect(() => {
    if (cooldown <= 0) return
    const timer = window.setTimeout(() => setCooldown((c) => c - 1), 1000)
    return () => window.clearTimeout(timer)
  }, [cooldown])

  const switchMode = (next: Mode) => {
    setMode(next)
    setError('')
    setNotice('')
  }

  const handlePasswordLogin = async () => {
    const { error: loginError } = await supabase.auth.signInWithPassword({ email, password })
    if (loginError) throw loginError

    if (!(await isCurrentUserAdmin())) {
      await supabase.auth.signOut()
      throw new Error(NOT_AUTHORIZED_MESSAGE)
    }
    navigate('/admin/dashboard', { replace: true })
  }

  const handleEmailLink = async () => {
    if (mode === 'magic') {
      const { error: otpError } = await supabase.auth.signInWithOtp({
        email,
        options: {
          emailRedirectTo: authRedirectUrl(MAGIC_LINK_REDIRECT),
          shouldCreateUser: false, // never create accounts from the public login form
        },
      })
      if (otpError) throw otpError
    } else {
      const { error: resetError } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: authRedirectUrl(RECOVERY_REDIRECT),
      })
      if (resetError) throw resetError
    }
    setCooldown(COOLDOWN_SECONDS)
    // Same wording whether or not the address exists, so accounts cannot be enumerated.
    setNotice('If this email belongs to an administrator, a link is on its way. Check your inbox (and spam).')
  }

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (loading || (mode !== 'password' && cooldown > 0)) return

    setLoading(true)
    setError('')
    setNotice('')

    try {
      if (mode === 'password') await handlePasswordLogin()
      else await handleEmailLink()
    } catch (err) {
      const raw = err instanceof Error ? err.message : ''
      setError(raw === NOT_AUTHORIZED_MESSAGE ? raw : friendlyAuthError(raw))
    } finally {
      setLoading(false)
    }
  }

  const titles: Record<Mode, [string, string]> = {
    password: ['Admin Portal', 'Sign in to manage Jumu\'a attendance.'],
    magic: ['Email me a link', 'We will email you a one-time sign-in link.'],
    forgot: ['Reset password', 'Enter your email and we will send a reset link.'],
  }
  const submitLabel =
    mode === 'password' ? 'Sign in' : cooldown > 0 ? `Wait ${cooldown}s to resend` : mode === 'magic' ? 'Send sign-in link' : 'Send reset link'

  return (
    <AuthShell
      title={titles[mode][0]}
      subtitle={titles[mode][1]}
      footer={
        <Link to="/" className="link">
          ← Back to attendance page
        </Link>
      }
    >
      <form onSubmit={handleSubmit} className="space-y-5">
        <div>
          <label htmlFor="email" className="mb-2 block text-sm font-medium text-slate-700">
            Email address
          </label>
          <input
            id="email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            autoComplete="username"
            placeholder="admin@example.com"
            className="input"
          />
        </div>

        {mode === 'password' && (
          <div>
            <label htmlFor="password" className="mb-2 block text-sm font-medium text-slate-700">
              Password
            </label>
            <input
              id="password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              autoComplete="current-password"
              placeholder="Enter your password"
              className="input"
            />
          </div>
        )}

        {error && (
          <div role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">
            {error}
          </div>
        )}
        {notice && (
          <div role="status" className="rounded-xl bg-brand-50 p-3 text-sm text-brand-900">
            {notice}
          </div>
        )}

        <button
          type="submit"
          disabled={loading || (mode !== 'password' && cooldown > 0)}
          className="btn-primary w-full py-4"
        >
          {loading ? 'Please wait...' : submitLabel}
        </button>
      </form>

      <div className="mt-5 flex flex-col items-center gap-2 text-sm">
        {mode === 'password' ? (
          <>
            <button type="button" onClick={() => switchMode('magic')} className="link">
              Email me a sign-in link instead
            </button>
            <button type="button" onClick={() => switchMode('forgot')} className="link">
              Forgot your password?
            </button>
          </>
        ) : (
          <button type="button" onClick={() => switchMode('password')} className="link">
            Back to password sign-in
          </button>
        )}
      </div>

      <p className="mt-6 text-center text-xs text-slate-400">Authorized UOMSA personnel only.</p>
    </AuthShell>
  )
}

export default AdminLogin
