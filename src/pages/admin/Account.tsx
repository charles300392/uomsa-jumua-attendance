import { useState } from 'react'
import AdminLayout from '../../components/admin/AdminLayout'
import { useAdmin } from '../../components/admin/adminContext'
import PasswordField from '../../components/PasswordField'
import { supabase } from '../../lib/supabase'
import { MIN_PASSWORD_LENGTH, ROLE_LABEL, friendlyAuthError, passwordProblem } from '../../lib/auth'

function Account() {
  const admin = useAdmin()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState('')

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setError('')
    setDone('')

    const problem = passwordProblem(next)
    if (problem) return setError(problem)
    if (next !== confirm) return setError('The two new passwords do not match.')
    if (next === current) return setError('Your new password must be different from your current one.')

    setSaving(true)
    try {
      // Verify the current password with Supabase Auth before allowing a change.
      const { error: verifyError } = await supabase.auth.signInWithPassword({
        email: admin.email,
        password: current,
      })
      if (verifyError) {
        setError('Your current password is incorrect.')
        return
      }

      const { error: updateError } = await supabase.auth.updateUser({ password: next })
      if (updateError) throw updateError

      setCurrent('')
      setNext('')
      setConfirm('')
      setDone('Your password was updated.')
    } catch (err) {
      setError(friendlyAuthError(err instanceof Error ? err.message : ''))
    } finally {
      setSaving(false)
    }
  }

  return (
    <AdminLayout eyebrow="Your account" title="Account" description="Your sign-in details and password.">
      <dl className="max-w-xl divide-y divide-brand-100 border-y border-brand-100 text-[0.95rem]">
        <div className="flex justify-between gap-4 py-3">
          <dt className="text-slate-500">Email</dt>
          <dd className="text-right font-medium text-slate-900">{admin.email}</dd>
        </div>
        <div className="flex justify-between gap-4 py-3">
          <dt className="text-slate-500">Role</dt>
          <dd className="text-right font-medium text-slate-900">{ROLE_LABEL[admin.role]}</dd>
        </div>
      </dl>

      <section aria-labelledby="password-heading" className="mt-12 grid gap-10 md:grid-cols-[minmax(0,26rem)_minmax(0,1fr)] md:gap-16">
        <form onSubmit={handleSubmit} className="space-y-5">
          <h2 id="password-heading" className="section-title">Change password</h2>

          <PasswordField id="current-password" label="Current password" value={current} onChange={setCurrent} autoComplete="current-password" />
          <PasswordField id="account-new-password" label="New password" value={next} onChange={setNext} autoComplete="new-password" minLength={MIN_PASSWORD_LENGTH} />
          <PasswordField id="account-confirm-password" label="Confirm new password" value={confirm} onChange={setConfirm} autoComplete="new-password" />

          {error && <div role="alert" className="rounded-lg border border-red-100 bg-red-50 p-3 text-sm text-red-700">{error}</div>}
          {done && <div role="status" className="rounded-lg border border-brand-100 bg-brand-50 p-3 text-sm text-brand-900">{done}</div>}

          <button type="submit" disabled={saving} className="btn-primary">
            {saving ? 'Saving...' : 'Update password'}
          </button>
        </form>

        <aside aria-label="Password requirements">
          <h3 className="eyebrow">Requirements</h3>
          <ul className="meta mt-3 list-disc space-y-1.5 pl-5">
            <li>At least {MIN_PASSWORD_LENGTH} characters.</li>
            <li>Different from your current password.</li>
            <li>Use a phrase you do not use anywhere else.</li>
          </ul>
        </aside>
      </section>
    </AdminLayout>
  )
}

export default Account
