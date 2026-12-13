// Edge Function: send / resend administrator invitation emails.
//
// Security model
//  * The caller must present a valid user JWT. We verify it with Supabase Auth.
//  * Authorization is decided by the DATABASE: we first call create_admin_invitation /
//    resend_admin_invitation *as the caller* (their JWT), and those SECURITY DEFINER functions enforce
//    "admins only", "only Super Admins invite Super Admins", duplicate prevention and audit logging.
//  * Only after that succeeds do we use the service-role key (server-side secret, never sent to the
//    browser) to send the email through the Auth admin API.
//  * The service-role key is read from the function environment and is never logged or returned.
import { createClient } from 'npm:@supabase/supabase-js@2'

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!
const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!

// Origins that invitation links may return to. Override with the ALLOWED_REDIRECT_ORIGINS secret.
const ALLOWED_ORIGINS = (
  Deno.env.get('ALLOWED_REDIRECT_ORIGINS') ??
  'https://uomsa-jumua-attendance.vercel.app,http://localhost:5173,http://127.0.0.1:5173'
)
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean)

function corsHeaders(req: Request) {
  const origin = req.headers.get('Origin') ?? ''
  return {
    'Access-Control-Allow-Origin': ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0],
    'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  }
}

function json(req: Request, body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(req), 'Content-Type': 'application/json' },
  })
}

function redirectUrl(requested: unknown) {
  try {
    const origin = new URL(String(requested)).origin
    if (ALLOWED_ORIGINS.includes(origin)) return `${origin}/auth/callback`
  } catch {
    // fall through to the default
  }
  return `${ALLOWED_ORIGINS[0]}/auth/callback`
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders(req) })
  if (req.method !== 'POST') return json(req, { error: 'Method not allowed' }, 405)

  const authorization = req.headers.get('Authorization') ?? ''
  if (!authorization.startsWith('Bearer ')) return json(req, { error: 'Please sign in again.' }, 401)

  let payload: { action?: string; email?: string; role?: string; invitationId?: string; redirectTo?: string }
  try {
    payload = await req.json()
  } catch {
    return json(req, { error: 'Invalid request.' }, 400)
  }

  // Everything below runs as the caller, so RLS and the role checks in the database apply to them.
  const userClient = createClient(SUPABASE_URL, ANON_KEY, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data: userData, error: userError } = await userClient.auth.getUser()
  if (userError || !userData.user) return json(req, { error: 'Please sign in again.' }, 401)

  let invitation: { id: string; email: string; role: string; expires_at: string } | undefined

  if (payload.action === 'invite') {
    const { data, error } = await userClient.rpc('create_admin_invitation', {
      p_email: payload.email ?? '',
      p_role: payload.role ?? 'admin',
    })
    if (error) return json(req, { error: error.message }, error.code === 'P0001' ? 400 : 500)
    invitation = data?.[0]
  } else if (payload.action === 'resend') {
    const { data, error } = await userClient.rpc('resend_admin_invitation', {
      p_id: payload.invitationId ?? '',
    })
    if (error) return json(req, { error: error.message }, error.code === 'P0001' ? 400 : 500)
    invitation = data?.[0]
  } else {
    return json(req, { error: 'Unknown action.' }, 400)
  }

  if (!invitation) return json(req, { error: 'Invitation could not be created.' }, 500)

  // Server-side only: send the email with the service-role client.
  const admin = createClient(SUPABASE_URL, SERVICE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { error: mailError } = await admin.auth.admin.inviteUserByEmail(invitation.email, {
    redirectTo: redirectUrl(payload.redirectTo),
  })

  if (mailError) {
    const message = mailError.message.toLowerCase()
    if (message.includes('already') && message.includes('registered')) {
      // They already have an account: no email is needed. Access is granted when they next sign in.
      return json(req, { ok: true, emailSent: false, existingAccount: true, invitation })
    }
    if (message.includes('rate limit')) {
      return json(req, {
        error: 'The email service is rate limited. The invitation was saved; use "Resend" in a little while.',
        invitation,
      }, 429)
    }
    if (payload.action === 'invite') {
      // Do not leave a pending invitation behind for an email that could not be sent.
      await userClient.rpc('revoke_admin_invitation', { p_id: invitation.id })
    }
    return json(req, { error: 'The invitation email could not be sent. Please try again later.' }, 502)
  }

  return json(req, { ok: true, emailSent: true, invitation })
})
