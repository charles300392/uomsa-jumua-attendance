import type { ReactNode } from 'react'
import { Navigate } from 'react-router-dom'
import { isInitialUrlHandled, peekInitialUrl } from '../lib/initialAuthLink'
import { looksLikeAuthLink, readAuthParams } from '../lib/authParams'

/**
 * If the page was opened from an auth email but landed on a route that does not handle it
 * (for example the Supabase "Site URL" fallback `/`), forward once to the right handler.
 * Otherwise render the normal page.
 */
export default function AuthLinkGate({ children }: { children: ReactNode }) {
  const { search, hash } = peekInitialUrl()

  if (!isInitialUrlHandled() && looksLikeAuthLink(search, hash)) {
    const target = readAuthParams(search, hash).type === 'recovery' ? '/admin/reset-password' : '/auth/callback'
    return <Navigate to={target} replace />
  }

  return <>{children}</>
}
