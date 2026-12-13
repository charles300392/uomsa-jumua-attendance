export interface AuthLinkParams {
  /** Provider error code (e.g. otp_expired, access_denied) or '' */
  errorCode: string
  hasError: boolean
  /** PKCE code, if the link used the code flow */
  code: string
  /** Implicit-flow token present (session is created by supabase-js itself) */
  hasToken: boolean
  type: string
}

/** Reads auth parameters from the URL query and fragment without ever returning token values. */
export function readAuthParams(search: string, hash: string): AuthLinkParams {
  const q = new URLSearchParams(search)
  const h = new URLSearchParams(hash.startsWith('#') ? hash.slice(1) : hash)
  const get = (k: string) => h.get(k) ?? q.get(k) ?? ''
  const errorCode = get('error_code') || get('error')
  return {
    errorCode,
    hasError: Boolean(errorCode || get('error_description')),
    code: q.get('code') ?? '',
    hasToken: Boolean(h.get('access_token')),
    type: get('type'),
  }
}

export function looksLikeAuthLink(search: string, hash: string) {
  const p = readAuthParams(search, hash)
  return p.hasError || Boolean(p.code) || p.hasToken
}

