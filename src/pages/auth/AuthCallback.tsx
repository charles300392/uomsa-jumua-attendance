import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import AuthShell from '../../components/AuthShell'
import { markInitialUrlHandled, peekInitialUrl } from '../../lib/initialAuthLink'
import {
  NOT_AUTHORIZED_MESSAGE,
  friendlyAuthError,
  ensureAdminAccess,
  readAuthParams,
} from '../../lib/auth'

/**
 * Landing page for emailed sign-in (magic) links.
 * Handles: provider errors in the URL, PKCE codes, implicit-flow tokens, recovery links,
 * unauthorized users and network failures.
 */
function AuthCallback() {
  const navigate = useNavigate()
  const location = useLocation()
  const started = useRef(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (started.current) return // React StrictMode runs effects twice; a link must be used once
    started.current = true
    markInitialUrlHandled()

    const run = async () => {
      // supabase-js may already have cleared the URL, so fall back to what we captured at load.
      let params = readAuthParams(location.search, location.hash)
      if (!params.hasError && !params.code && !params.hasToken) {
        const initial = peekInitialUrl()
        params = readAuthParams(initial.search, initial.hash)
      }

      if (params.hasError) {
        setError(friendlyAuthError(params.errorCode))
        return
      }

      try {
        if (params.code) {
          const { error: exchangeError } = await supabase.auth.exchangeCodeForSession(params.code)
          if (exchangeError) throw exchangeError
        }

        const { data, error: sessionError } = await supabase.auth.getSession()
        if (sessionError) throw sessionError
        if (!data.session) {
          setError('This link is not valid or has already been used. Please request a new one.')
          return
        }

        if (params.type === 'recovery') {
          navigate('/admin/reset-password', { replace: true })
          return
        }

        if (params.type === 'invite') {
          navigate('/admin/reset-password?invite=1', { replace: true })
          return
        }

        // Also accepts a pending invitation addressed to this verified email.
        if (!(await ensureAdminAccess()).admin) {
          await supabase.auth.signOut()
          navigate('/admin/login', { replace: true, state: { error: NOT_AUTHORIZED_MESSAGE } })
          return
        }

        navigate('/admin/dashboard', { replace: true })
      } catch (err) {
        setError(friendlyAuthError(err instanceof Error ? err.message : ''))
      }
    }

    void run()
  }, [location.hash, location.search, navigate])

  if (error) {
    return (
      <AuthShell title="Link problem">
        <div role="alert" className="rounded-lg border border-red-100 bg-red-50 p-4 text-sm text-red-700">
          {error}
        </div>
        <Link to="/admin/login" className="btn-primary mt-6 w-full">
          Back to sign in
        </Link>
      </AuthShell>
    )
  }

  return (
    <AuthShell title="Signing you in">
      <div role="status" aria-live="polite" className="flex flex-col items-center gap-4 py-4 text-slate-600">
        <span className="h-8 w-8 animate-spin rounded-full border-2 border-brand-700 border-t-transparent" />
        Verifying your link...
      </div>
    </AuthShell>
  )
}

export default AuthCallback
