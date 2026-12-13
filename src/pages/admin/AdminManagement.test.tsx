import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AsAdmin } from '../../test/adminWrapper'

const { rpc, signInWithPassword, updateUser, invoke } = vi.hoisted(() => ({
  rpc: vi.fn(),
  signInWithPassword: vi.fn(),
  updateUser: vi.fn(),
  invoke: vi.fn(),
}))

vi.mock('../../lib/supabase', () => ({
  supabase: {
    rpc,
    auth: { signInWithPassword, updateUser, signOut: vi.fn() },
    functions: { invoke },
  },
}))

import Administrators from './Administrators'
import Account from './Account'
import PasswordField from '../../components/PasswordField'

const admins = [
  { user_id: 'user-1', email: 'admin@example.com', role: 'super_admin', created_at: '2026-01-01', last_sign_in_at: null, invited_by_email: null },
  { user_id: 'user-2', email: 'helper@example.com', role: 'admin', created_at: '2026-01-02', last_sign_in_at: null, invited_by_email: 'admin@example.com' },
]
const invitations = [
  { id: 'inv-1', email: 'new@example.com', role: 'admin', status: 'pending', invited_by_email: 'admin@example.com', created_at: '2026-01-03', expires_at: '2099-01-10' },
]

const mockRpc = () =>
  rpc.mockImplementation(async (name: string) => {
    if (name === 'list_admins') return { data: admins, error: null }
    if (name === 'list_admin_invitations') return { data: invitations, error: null }
    if (name === 'list_admin_audit') return { data: [], error: null }
    return { data: null, error: null }
  })

describe('Administrators page', () => {
  beforeEach(() => {
    rpc.mockReset()
    invoke.mockReset()
    vi.restoreAllMocks()
    mockRpc()
  })

  it('lists administrators and invitations', async () => {
    render(<AsAdmin><Administrators /></AsAdmin>)
    expect(await screen.findByText('helper@example.com')).toBeInTheDocument()
    expect(screen.getByText('new@example.com')).toBeInTheDocument()
    expect(screen.getByText('Pending')).toBeInTheDocument()
  })

  it('shows a clear notice when the database update has not been applied', () => {
    render(
      <AsAdmin admin={{ email: 'a@b.ca', userId: 'u', role: 'admin', rolesAvailable: false }}>
        <Administrators />
      </AsAdmin>
    )
    expect(screen.getByText(/not available right now/i)).toBeInTheDocument()
    expect(rpc).not.toHaveBeenCalled()
  })

  it('a plain Admin can only invite Admins and cannot remove or re-role anyone', async () => {
    render(
      <AsAdmin admin={{ email: 'helper@example.com', userId: 'user-2', role: 'admin', rolesAvailable: true }}>
        <Administrators />
      </AsAdmin>
    )
    await screen.findByText('new@example.com')
    const role = screen.getByLabelText('Role') as HTMLSelectElement
    expect(within(role).queryByText('Super Admin')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Remove' })).not.toBeInTheDocument()
    expect(screen.queryByText('Recent activity')).not.toBeInTheDocument()
    expect(rpc).not.toHaveBeenCalledWith('list_admin_audit', expect.anything())
  })

  it('sends an invitation through the Edge Function', async () => {
    invoke.mockResolvedValue({ data: { ok: true, emailSent: true }, error: null })
    render(<AsAdmin><Administrators /></AsAdmin>)
    await screen.findByText('helper@example.com')
    fireEvent.change(screen.getByLabelText('Email address'), { target: { value: 'student@example.com' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send invitation' }))
    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith(
        'admin-invitations',
        expect.objectContaining({ body: expect.objectContaining({ action: 'invite', email: 'student@example.com', role: 'admin' }) })
      )
    )
    expect(await screen.findByText(/Invitation sent to student@example.com/)).toBeInTheDocument()
  })

  it('does not remove an administrator when the confirmation is declined', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(false)
    render(<AsAdmin><Administrators /></AsAdmin>)
    await screen.findByText('helper@example.com')
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }))
    expect(rpc).not.toHaveBeenCalledWith('remove_admin', expect.anything())
  })

  it('removes an administrator after confirmation, through the guarded RPC', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    render(<AsAdmin><Administrators /></AsAdmin>)
    await screen.findByText('helper@example.com')
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }))
    await waitFor(() => expect(rpc).toHaveBeenCalledWith('remove_admin', { p_user_id: 'user-2' }))
  })

  it('shows the database refusal, such as the last-Super-Admin rule', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    rpc.mockImplementation(async (name: string) => {
      if (name === 'remove_admin') return { data: null, error: { message: 'The last Super Admin cannot be removed.' } }
      return { data: name === 'list_admins' ? admins : [], error: null }
    })
    render(<AsAdmin><Administrators /></AsAdmin>)
    await screen.findByText('helper@example.com')
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }))
    expect(await screen.findByText('The last Super Admin cannot be removed.')).toBeInTheDocument()
  })
})

describe('Account page: change password', () => {
  beforeEach(() => {
    signInWithPassword.mockReset()
    updateUser.mockReset()
  })

  const fill = (current: string, next: string, confirm: string) => {
    fireEvent.change(screen.getByLabelText('Current password'), { target: { value: current } })
    fireEvent.change(screen.getByLabelText('New password'), { target: { value: next } })
    fireEvent.change(screen.getByLabelText('Confirm new password'), { target: { value: confirm } })
    fireEvent.click(screen.getByRole('button', { name: 'Update password' }))
  }

  it('rejects mismatched passwords without calling Supabase', async () => {
    render(<AsAdmin><Account /></AsAdmin>)
    fill('oldpassword1', 'newpassword1', 'different123')
    expect(await screen.findByText(/do not match/i)).toBeInTheDocument()
    expect(signInWithPassword).not.toHaveBeenCalled()
  })

  it('rejects a short password', async () => {
    render(<AsAdmin><Account /></AsAdmin>)
    fill('oldpassword1', 'short', 'short')
    expect(await screen.findByRole('alert')).toHaveTextContent(/at least 8 characters/i)
    expect(updateUser).not.toHaveBeenCalled()
  })

  it('does not change the password when the current one is wrong', async () => {
    signInWithPassword.mockResolvedValue({ error: { message: 'Invalid login credentials' } })
    render(<AsAdmin><Account /></AsAdmin>)
    fill('wrongpassword', 'newpassword1', 'newpassword1')
    expect(await screen.findByText('Your current password is incorrect.')).toBeInTheDocument()
    expect(updateUser).not.toHaveBeenCalled()
  })

  it('verifies the current password, then updates it', async () => {
    signInWithPassword.mockResolvedValue({ error: null })
    updateUser.mockResolvedValue({ error: null })
    render(<AsAdmin><Account /></AsAdmin>)
    fill('oldpassword1', 'newpassword1', 'newpassword1')
    expect(await screen.findByText('Your password was updated.')).toBeInTheDocument()
    expect(signInWithPassword).toHaveBeenCalledWith({ email: 'admin@example.com', password: 'oldpassword1' })
    expect(updateUser).toHaveBeenCalledWith({ password: 'newpassword1' })
  })
})

describe('PasswordField', () => {
  it('toggles visibility', () => {
    render(<PasswordField id="p" label="Password" value="secret" onChange={() => {}} autoComplete="current-password" />)
    const input = screen.getByLabelText('Password') as HTMLInputElement
    expect(input.type).toBe('password')
    fireEvent.click(screen.getByRole('button', { name: /show password/i }))
    expect(input.type).toBe('text')
    fireEvent.click(screen.getByRole('button', { name: /hide password/i }))
    expect(input.type).toBe('password')
  })
})
