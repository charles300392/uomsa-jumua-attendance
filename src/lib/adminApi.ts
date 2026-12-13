import { supabase } from './supabase'

export interface InvitationResult {
  ok: boolean
  message?: string
  emailSent?: boolean
  existingAccount?: boolean
}

/**
 * Calls the `admin-invitations` Edge Function. The function re-checks the caller's role in the
 * database, so this client code is only a convenience, not a security boundary.
 */
export async function callInvitationFunction(
  body: { action: 'invite'; email: string; role: string } | { action: 'resend'; invitationId: string }
): Promise<InvitationResult> {
  const { data, error } = await supabase.functions.invoke('admin-invitations', {
    body: { ...body, redirectTo: window.location.origin },
  })

  if (error) {
    const response = (error as { context?: Response }).context
    if (response && typeof response.json === 'function') {
      try {
        const payload = (await response.json()) as { error?: string }
        if (payload?.error) return { ok: false, message: payload.error }
        if (response.status === 404) {
          return { ok: false, message: 'The invitation service has not been deployed yet.' }
        }
      } catch {
        // fall through
      }
    }
    return {
      ok: false,
      message: 'The invitation service could not be reached. Check your connection and try again.',
    }
  }

  const result = data as { ok?: boolean; emailSent?: boolean; existingAccount?: boolean }
  return { ok: Boolean(result?.ok), emailSent: result?.emailSent, existingAccount: result?.existingAccount }
}
