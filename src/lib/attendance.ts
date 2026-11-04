
import { supabase } from './supabase'

const TOKEN_KEY = 'uomsa_anonymous_token'

function getAnonymousToken(): string {
  let token = localStorage.getItem(TOKEN_KEY)

  if (!token) {
    token = crypto.randomUUID()
    localStorage.setItem(TOKEN_KEY, token)
  }

  return token
}

export async function registerAttendance() {
  const anonymousToken = getAnonymousToken()

  const { data, error } = await supabase.rpc(
    'register_attendance',
    {
      p_anonymous_token: anonymousToken,
    }
  )

  if (error) {
    throw new Error(error.message)
  }

  const result = data?.[0]

  if (!result) {
    throw new Error('No registration result returned')
  }

  return {
    sessionNumber: result.session_number,
    sessionDate: result.session_date,
    alreadyRegistered: result.already_registered,
  }
}
