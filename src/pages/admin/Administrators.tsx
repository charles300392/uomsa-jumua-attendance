import { useCallback, useEffect, useState } from 'react'
import AdminLayout from '../../components/admin/AdminLayout'
import { useAdmin } from '../../components/admin/adminContext'
import { supabase } from '../../lib/supabase'
import { callInvitationFunction } from '../../lib/adminApi'
import { ROLE_LABEL, type AdminRole } from '../../lib/auth'

interface AdminRow {
  user_id: string
  email: string
  role: AdminRole
  created_at: string
  last_sign_in_at: string | null
  invited_by_email: string | null
}

interface InvitationRow {
  id: string
  email: string
  role: AdminRole
  status: 'pending' | 'expired' | 'accepted' | 'revoked'
  invited_by_email: string | null
  created_at: string
  expires_at: string
}

interface AuditRow {
  id: number
  created_at: string
  actor_email: string | null
  action: string
  target_email: string | null
}

const dateTime = (value: string | null) =>
  value
    ? new Intl.DateTimeFormat('en-CA', {
        dateStyle: 'medium',
        timeStyle: 'short',
        timeZone: 'America/Toronto',
      }).format(new Date(value))
    : 'Never'

const ACTION_LABEL: Record<string, string> = {
  invitation_created: 'Invited',
  invitation_resent: 'Resent invitation to',
  invitation_revoked: 'Revoked invitation for',
  invitation_accepted: 'Accepted invitation:',
  admin_removed: 'Removed',
  role_changed: 'Changed role of',
}

const STATUS_BADGE: Record<InvitationRow['status'], string> = {
  pending: 'badge-warn',
  expired: 'badge-danger',
  accepted: 'badge-ok',
  revoked: 'badge-muted',
}

const errorText = (err: unknown, fallback: string) =>
  err && typeof err === 'object' && 'message' in err && typeof (err as { message: unknown }).message === 'string'
    ? (err as { message: string }).message
    : fallback

function Administrators() {
  const me = useAdmin()
  const isSuper = me.role === 'super_admin'

  const [admins, setAdmins] = useState<AdminRow[]>([])
  const [invitations, setInvitations] = useState<InvitationRow[]>([])
  const [audit, setAudit] = useState<AuditRow[]>([])
  const [loaded, setLoaded] = useState(false)
  const loading = me.rolesAvailable && !loaded
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState('')

  const [email, setEmail] = useState('')
  const [role, setRole] = useState<AdminRole>('admin')

  const load = useCallback(async () => {
    const [adminsRes, invitationsRes] = await Promise.all([
      supabase.rpc('list_admins'),
      supabase.rpc('list_admin_invitations'),
    ])
    if (adminsRes.error) throw adminsRes.error
    if (invitationsRes.error) throw invitationsRes.error
    setAdmins((adminsRes.data ?? []) as AdminRow[])
    setInvitations((invitationsRes.data ?? []) as InvitationRow[])

    if (isSuper) {
      const auditRes = await supabase.rpc('list_admin_audit', { p_limit: 25 })
      if (!auditRes.error) setAudit((auditRes.data ?? []) as AuditRow[])
    }
  }, [isSuper])

  useEffect(() => {
    if (!me.rolesAvailable) return
    const initialLoad = async () => {
      try {
        await load()
      } catch (err) {
        setError(errorText(err, 'Unable to load administrators.'))
      } finally {
        setLoaded(true)
      }
    }
    void initialLoad()
  }, [load, me.rolesAvailable])

  const run = async (key: string, action: () => Promise<string | void>) => {
    setBusy(key)
    setError('')
    setMessage('')
    try {
      const done = await action()
      if (done) setMessage(done)
      await load()
    } catch (err) {
      setError(errorText(err, 'That did not work. Please try again.'))
    } finally {
      setBusy('')
    }
  }

  const invite = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    void run('invite', async () => {
      const result = await callInvitationFunction({ action: 'invite', email, role })
      if (!result.ok) throw new Error(result.message)
      setEmail('')
      return result.existingAccount
        ? `${email} already has an account. They will get access the next time they sign in.`
        : `Invitation sent to ${email}. It expires in 7 days.`
    })
  }

  const resend = (row: InvitationRow) =>
    run(`resend-${row.id}`, async () => {
      const result = await callInvitationFunction({ action: 'resend', invitationId: row.id })
      if (!result.ok) throw new Error(result.message)
      return result.existingAccount
        ? `${row.email} already has an account; the invitation was renewed.`
        : `Invitation resent to ${row.email}.`
    })

  const revoke = (row: InvitationRow) => {
    if (!window.confirm(`Revoke the invitation for ${row.email}? They will no longer be able to accept it.`)) return
    void run(`revoke-${row.id}`, async () => {
      const { error: rpcError } = await supabase.rpc('revoke_admin_invitation', { p_id: row.id })
      if (rpcError) throw rpcError
      return `Invitation for ${row.email} revoked.`
    })
  }

  const removeAdmin = (row: AdminRow) => {
    if (
      !window.confirm(
        `Remove ${row.email} as an administrator? They will immediately lose access to the admin portal. Attendance records are not affected.`
      )
    ) return
    void run(`remove-${row.user_id}`, async () => {
      const { error: rpcError } = await supabase.rpc('remove_admin', { p_user_id: row.user_id })
      if (rpcError) throw rpcError
      return `${row.email} was removed.`
    })
  }

  const changeRole = (row: AdminRow, next: AdminRole) => {
    if (next === row.role) return
    if (!window.confirm(`Change ${row.email} from ${ROLE_LABEL[row.role]} to ${ROLE_LABEL[next]}?`)) return
    void run(`role-${row.user_id}`, async () => {
      const { error: rpcError } = await supabase.rpc('set_admin_role', { p_user_id: row.user_id, p_role: next })
      if (rpcError) throw rpcError
      return `${row.email} is now ${ROLE_LABEL[next]}.`
    })
  }

  if (!me.rolesAvailable) {
    return (
      <AdminLayout eyebrow="Team" title="Administrators" description="Invite and manage the people who run Jumu'a attendance.">
        <div role="status" className="max-w-xl rounded-lg border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900">
          <p className="font-semibold">Administrator management is not available yet.</p>
          <p className="mt-2">
            The database update that adds roles and invitations has not been applied. Everything else in the portal
            keeps working. See DEPLOYMENT.md for the steps.
          </p>
        </div>
      </AdminLayout>
    )
  }

  return (
    <AdminLayout
      eyebrow="Team"
      title="Administrators"
      description="Invite and manage the people who run Jumu'a attendance. Access changes take effect immediately."
    >
      {error && <div role="alert" className="mb-6 rounded-lg border border-red-100 bg-red-50 p-4 text-sm text-red-700">{error}</div>}
      {message && <div role="status" className="mb-6 rounded-lg border border-brand-100 bg-brand-50 p-4 text-sm text-brand-900">{message}</div>}

      {/* Invite */}
      <section aria-labelledby="invite-heading" className="grid gap-6 md:grid-cols-[minmax(0,16rem)_minmax(0,1fr)] md:gap-14">
        <div>
          <h2 id="invite-heading" className="section-title">Invite an administrator</h2>
          <p className="meta mt-2">
            They receive an email, choose a password, and can then sign in at /admin/login.
            {!isSuper && ' Admins can invite other Admins; only a Super Admin can invite a Super Admin.'}
          </p>
        </div>
        <form onSubmit={invite} className="grid gap-4 sm:grid-cols-[1fr_auto_auto] sm:items-end">
          <div>
            <label htmlFor="invite-email" className="meta mb-1.5 block font-medium">Email address</label>
            <input id="invite-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="student@example.com" className="input py-2.5" />
          </div>
          <div>
            <label htmlFor="invite-role" className="meta mb-1.5 block font-medium">Role</label>
            <select id="invite-role" value={role} onChange={(e) => setRole(e.target.value as AdminRole)} className="input py-2.5">
              <option value="admin">Admin</option>
              {isSuper && <option value="super_admin">Super Admin</option>}
            </select>
          </div>
          <button type="submit" disabled={busy === 'invite'} className="btn-primary py-2.5">
            {busy === 'invite' ? 'Sending...' : 'Send invitation'}
          </button>
        </form>
      </section>

      {/* Administrators */}
      <section aria-labelledby="admins-heading" className="rule mt-12 pt-10">
        <h2 id="admins-heading" className="section-title">Current administrators</h2>
        {loading ? (
          <p className="meta mt-6">Loading...</p>
        ) : (
          <div className="mt-5 overflow-x-auto">
            <table className="w-full min-w-[36rem] border-collapse text-[0.95rem]">
              <thead>
                <tr className="border-b border-brand-200">
                  <th scope="col" className="table-head py-3 pr-4">Person</th>
                  <th scope="col" className="table-head py-3 pr-4">Role</th>
                  <th scope="col" className="table-head hidden py-3 pr-4 md:table-cell">Last sign-in</th>
                  <th scope="col" className="table-head py-3 text-right"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {admins.map((row) => {
                  const isMe = row.user_id === me.userId
                  return (
                    <tr key={row.user_id} className="border-b border-brand-100">
                      <td className="py-4 pr-4">
                        <p className="font-medium text-slate-900">{row.email}{isMe && <span className="meta ml-2">(you)</span>}</p>
                        {row.invited_by_email && <p className="meta">Invited by {row.invited_by_email}</p>}
                      </td>
                      <td className="py-4 pr-4">
                        {isSuper && !isMe ? (
                          <select
                            aria-label={`Role for ${row.email}`}
                            value={row.role}
                            disabled={busy === `role-${row.user_id}`}
                            onChange={(e) => changeRole(row, e.target.value as AdminRole)}
                            className="input w-auto py-1.5 text-sm"
                          >
                            <option value="admin">Admin</option>
                            <option value="super_admin">Super Admin</option>
                          </select>
                        ) : (
                          <span className={row.role === 'super_admin' ? 'badge-live' : 'badge-muted'}>{ROLE_LABEL[row.role]}</span>
                        )}
                      </td>
                      <td className="meta hidden py-4 pr-4 md:table-cell">{dateTime(row.last_sign_in_at)}</td>
                      <td className="py-4 text-right">
                        {isSuper && !isMe && (
                          <button onClick={() => removeAdmin(row)} disabled={busy === `remove-${row.user_id}`} className="btn-danger btn-sm">
                            Remove
                          </button>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Invitations */}
      <section aria-labelledby="invitations-heading" className="rule mt-12 pt-10">
        <h2 id="invitations-heading" className="section-title">Invitations</h2>
        {!loading && invitations.length === 0 ? (
          <p className="meta mt-4">No invitations yet.</p>
        ) : (
          <div className="mt-5 overflow-x-auto">
            <table className="w-full min-w-[36rem] border-collapse text-[0.95rem]">
              <thead>
                <tr className="border-b border-brand-200">
                  <th scope="col" className="table-head py-3 pr-4">Email</th>
                  <th scope="col" className="table-head py-3 pr-4">Role</th>
                  <th scope="col" className="table-head py-3 pr-4">Status</th>
                  <th scope="col" className="table-head hidden py-3 pr-4 md:table-cell">Expires</th>
                  <th scope="col" className="table-head py-3 text-right"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {invitations.map((row) => {
                  const open = row.status === 'pending' || row.status === 'expired'
                  const locked = row.role === 'super_admin' && !isSuper
                  return (
                    <tr key={row.id} className="border-b border-brand-100">
                      <td className="py-4 pr-4">
                        <p className="font-medium text-slate-900">{row.email}</p>
                        {row.invited_by_email && <p className="meta">By {row.invited_by_email}</p>}
                      </td>
                      <td className="py-4 pr-4">{ROLE_LABEL[row.role]}</td>
                      <td className="py-4 pr-4"><span className={STATUS_BADGE[row.status]}>{row.status[0].toUpperCase() + row.status.slice(1)}</span></td>
                      <td className="meta hidden py-4 pr-4 md:table-cell">{open ? dateTime(row.expires_at) : '—'}</td>
                      <td className="py-4 text-right">
                        {open && !locked && (
                          <div className="flex flex-wrap justify-end gap-2">
                            <button onClick={() => resend(row)} disabled={busy === `resend-${row.id}`} className="btn-secondary btn-sm">Resend</button>
                            <button onClick={() => revoke(row)} disabled={busy === `revoke-${row.id}`} className="btn-danger btn-sm">Revoke</button>
                          </div>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Audit log */}
      {isSuper && (
        <section aria-labelledby="audit-heading" className="rule mt-12 pt-10">
          <h2 id="audit-heading" className="section-title">Recent activity</h2>
          {audit.length === 0 ? (
            <p className="meta mt-4">No activity recorded yet.</p>
          ) : (
            <ul className="mt-5 divide-y divide-brand-100 border-y border-brand-100 text-[0.95rem]">
              {audit.map((row) => (
                <li key={row.id} className="flex flex-wrap justify-between gap-x-6 gap-y-1 py-3">
                  <span>
                    <span className="font-medium text-slate-900">{row.actor_email ?? 'System'}</span>{' '}
                    <span className="text-slate-600">{ACTION_LABEL[row.action] ?? row.action}</span>{' '}
                    <span className="text-slate-900">{row.target_email}</span>
                  </span>
                  <span className="meta">{dateTime(row.created_at)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </AdminLayout>
  )
}

export default Administrators
