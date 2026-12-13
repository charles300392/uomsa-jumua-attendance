import { supabase } from './supabase'

/** Absolute URL for an in-app path, based on the origin the user is on (localhost or production). */
export function authRedirectUrl(path: string) {
  return `${window.location.origin}${path}`
}

export const MAGIC_LINK_REDIRECT = '/auth/callback'
export const RECOVERY_REDIRECT = '/admin/reset-password'

export { readAuthParams, looksLikeAuthLink } from './authParams'
export type { AuthLinkParams } from './authParams'

/** Friendly, non-sensitive explanations. */
export function friendlyAuthError(codeOrMessage: string): string {
  const v = (codeOrMessage || '').toLowerCase()
  if (v.includes('invalid login credentials')) {
    return 'Incorrect email or password.'
  }
  if (v.includes('otp_expired') || v.includes('expired') || v.includes('invalid or has expired')) {
    return 'This link has expired or was already used. Please request a new one.'
  }
  if (v.includes('access_denied') || v.includes('invalid') || v.includes('bad_jwt')) {
    return 'This link is not valid. Please request a new one.'
  }
  if (v.includes('rate limit') || v.includes('over_email_send_rate_limit') || v.includes('429')) {
    return 'Too many emails were requested. Please wait a few minutes before trying again, or sign in with your password.'
  }
  if (v.includes('failed to fetch') || v.includes('network') || v.includes('load failed')) {
    return 'No connection. Please check your internet connection and try again.'
  }
  if (v.includes('same password') || v.includes('different from the old')) {
    return 'Your new password must be different from the old one.'
  }
  if (v.includes('weak') || v.includes('at least')) {
    return 'That password is too weak. Use at least 8 characters.'
  }
  return 'Something went wrong. Please try again.'
}

export const NOT_AUTHORIZED_MESSAGE =
  'This account is not authorized to use the admin portal. Ask a UOMSA administrator to grant access.'

/** Server-side admin check (is_admin RPC). Never trusts the client. */
export async function isCurrentUserAdmin(): Promise<boolean> {
  const { data, error } = await supabase.rpc('is_admin')
  return !error && data === true
}

export type AdminRole = 'super_admin' | 'admin'

export const ROLE_LABEL: Record<AdminRole, string> = {
  super_admin: 'Super Admin',
  admin: 'Admin',
}

/**
 * Is the signed-in user an administrator? If not, accept a pending invitation addressed to their own
 * verified email (the database decides; it is a no-op without a valid invitation, and before the
 * invitation migration exists it simply fails and is ignored).
 */
export async function ensureAdminAccess(): Promise<{ admin: boolean; claimedRole: string | null }> {
  if (await isCurrentUserAdmin()) return { admin: true, claimedRole: null }

  const { data, error } = await supabase.rpc('claim_admin_invitation')
  if (error || typeof data !== 'string') return { admin: false, claimedRole: null }

  return { admin: await isCurrentUserAdmin(), claimedRole: data }
}

/** Role of the signed-in administrator; falls back to a plain Admin if roles are not available yet. */
export async function fetchAdminRole(): Promise<{ role: AdminRole; rolesAvailable: boolean }> {
  const { data, error } = await supabase.rpc('get_my_admin_role')
  if (!error && (data === 'super_admin' || data === 'admin')) {
    return { role: data, rolesAvailable: true }
  }
  return { role: 'admin', rolesAvailable: false }
}

export const MIN_PASSWORD_LENGTH = 8

export function passwordProblem(password: string): string {
  if (password.length < MIN_PASSWORD_LENGTH) return `Your password must be at least ${MIN_PASSWORD_LENGTH} characters.`
  return ''
}
