import { supabase } from './supabase'

const TOKEN_KEY = 'uomsa_anonymous_token'

// Used only when the browser blocks localStorage (e.g. some private modes); lasts until the page closes.
let memoryToken: string | null = null

/**
 * Anonymous per-browser token. It is NOT an identity: clearing site data, private browsing
 * or another device produces a new token, so it prevents accidental double taps and
 * repeat scans in the same browser, not a determined person.
 */
function getAnonymousToken(): string {
  try {
    let token = localStorage.getItem(TOKEN_KEY)
    if (!token) {
      token = crypto.randomUUID()
      localStorage.setItem(TOKEN_KEY, token)
    }
    return token
  } catch {
    memoryToken ??= crypto.randomUUID()
    return memoryToken
  }
}

export type RegistrationFailure = 'no-session' | 'network' | 'unknown'

export class RegistrationError extends Error {
  kind: RegistrationFailure

  constructor(kind: RegistrationFailure, message: string) {
    super(message)
    this.name = 'RegistrationError'
    this.kind = kind
  }
}

function classify(message: string): RegistrationFailure {
  if (message.includes('No active Jumu')) return 'no-session'
  if (/failed to fetch|networkerror|network request failed|load failed|timeout|offline/i.test(message)) {
    return 'network'
  }
  return 'unknown'
}

export async function registerAttendance() {
  const anonymousToken = getAnonymousToken()

  let response
  try {
    response = await supabase.rpc('register_attendance', {
      p_anonymous_token: anonymousToken,
    })
  } catch (err) {
    const message = err instanceof Error ? err.message : ''
    throw new RegistrationError(classify(message) === 'unknown' ? 'network' : classify(message), message)
  }

  const { data, error } = response

  if (error) {
    throw new RegistrationError(classify(error.message), error.message)
  }

  const result = data?.[0]

  if (!result) {
    throw new RegistrationError('unknown', 'No registration result returned')
  }

  return {
    sessionNumber: result.session_number,
    sessionDate: result.session_date,
    alreadyRegistered: result.already_registered,
  }
}
