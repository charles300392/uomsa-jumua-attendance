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
