import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({
  signInWithOtp: vi.fn(),
  resetPasswordForEmail: vi.fn(),
  signInWithPassword: vi.fn(),
  exchangeCodeForSession: vi.fn(),
  getSession: vi.fn(),
  updateUser: vi.fn(),
  signOut: vi.fn(),
  rpc: vi.fn(),
  initial: { search: '', hash: '' },
  handled: false,
}))

vi.mock('../../lib/supabase', () => ({
  supabase: {
    auth: {
      signInWithOtp: m.signInWithOtp,
      resetPasswordForEmail: m.resetPasswordForEmail,
      signInWithPassword: m.signInWithPassword,
      exchangeCodeForSession: m.exchangeCodeForSession,
      getSession: m.getSession,
      updateUser: m.updateUser,
      signOut: m.signOut,
    },
    rpc: m.rpc,
  },
}))
vi.mock('../../lib/initialAuthLink', () => ({
  peekInitialUrl: () => m.initial,
  markInitialUrlHandled: () => { m.handled = true },
  isInitialUrlHandled: () => m.handled,
}))

import AdminLogin from '../admin/AdminLogin'
import AuthCallback from './AuthCallback'
import ResetPassword from './ResetPassword'
import AuthLinkGate from '../../components/AuthLinkGate'
import AttendanceRaw from '../Attendance'

vi.mock('../../lib/attendance', () => ({ registerAttendance: vi.fn(), RegistrationError: class extends Error {} }))

function LoginProbe() {
  const state = useLocation().state as { message?: string; error?: string } | null
  return <p>Login page {state?.message ?? ''} {state?.error ?? ''}</p>
}

const routes = (entry: string) =>
  render(
    <MemoryRouter initialEntries={[entry]}>
      <Routes>
        <Route path="/" element={<AuthLinkGate><AttendanceRaw /></AuthLinkGate>} />
        <Route path="/admin/login" element={<LoginProbe />} />
        <Route path="/admin/dashboard" element={<p>Dashboard</p>} />
        <Route path="/admin/reset-password" element={<ResetPassword />} />
        <Route path="/auth/callback" element={<AuthCallback />} />
      </Routes>
    </MemoryRouter>,
  )

beforeEach(() => {
  Object.values(m).forEach((fn) => typeof fn === 'function' && 'mockReset' in fn && fn.mockReset())
  m.initial = { search: '', hash: '' }
  m.handled = false
  m.signOut.mockResolvedValue({ error: null })
})

describe('Admin Portal navigation', () => {
  it('is a quiet link on the public page that goes to /admin/login', async () => {
    routes('/')
    fireEvent.click(screen.getByRole('link', { name: /admin portal/i }))
    expect(await screen.findByText(/Login page/)).toBeInTheDocument()
    expect(m.rpc).not.toHaveBeenCalled() // no data is fetched by the shortcut
  })
})

describe('magic link and recovery requests', () => {
  const login = () => render(<MemoryRouter><AdminLogin /></MemoryRouter>)

  it('requests a magic link with an explicit callback URL and without creating users', async () => {
    m.signInWithOtp.mockResolvedValue({ error: null })
    login()
    fireEvent.click(screen.getByRole('button', { name: /email me a sign-in link/i }))
    fireEvent.change(screen.getByPlaceholderText('admin@example.com'), { target: { value: 'a@b.ca' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send sign-in link' }))

    await waitFor(() => expect(m.signInWithOtp).toHaveBeenCalledTimes(1))
    const arg = m.signInWithOtp.mock.calls[0][0]
    expect(arg.email).toBe('a@b.ca')
    expect(arg.options.emailRedirectTo).toBe(`${window.location.origin}/auth/callback`)
    expect(arg.options.shouldCreateUser).toBe(false)
    expect(await screen.findByRole('status')).toHaveTextContent('If this email belongs')
    // cooldown prevents hammering the email rate limit
    expect(screen.getByRole('button', { name: /wait \d+s/i })).toBeDisabled()
  })

  it('requests a password reset that returns to the reset page', async () => {
    m.resetPasswordForEmail.mockResolvedValue({ error: null })
    login()
    fireEvent.click(screen.getByRole('button', { name: /forgot your password/i }))
    fireEvent.change(screen.getByPlaceholderText('admin@example.com'), { target: { value: 'a@b.ca' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send reset link' }))

    await waitFor(() => expect(m.resetPasswordForEmail).toHaveBeenCalledWith('a@b.ca', {
      redirectTo: `${window.location.origin}/admin/reset-password`,
    }))
  })

  it('explains the email rate limit instead of showing a raw error', async () => {
    m.signInWithOtp.mockResolvedValue({ error: new Error('email rate limit exceeded') })
    login()
    fireEvent.click(screen.getByRole('button', { name: /email me a sign-in link/i }))
    fireEvent.change(screen.getByPlaceholderText('admin@example.com'), { target: { value: 'a@b.ca' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send sign-in link' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Too many emails were requested')
  })
})

describe('auth callback', () => {
  it('shows a friendly message for an expired link (error in the URL fragment)', async () => {
    routes('/auth/callback#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid')
    expect(await screen.findByRole('alert')).toHaveTextContent('expired or was already used')
    expect(m.getSession).not.toHaveBeenCalled()
  })

  it('sends an authorized admin to the dashboard', async () => {
    m.getSession.mockResolvedValue({ data: { session: { user: { id: 'a' } } }, error: null })
    m.rpc.mockResolvedValue({ data: true, error: null })
    routes('/auth/callback#access_token=x&type=magiclink')
    expect(await screen.findByText('Dashboard')).toBeInTheDocument()
    expect(m.rpc).toHaveBeenCalledWith('is_admin')
  })

  it('signs out and denies a signed-in user who is not an admin', async () => {
    m.getSession.mockResolvedValue({ data: { session: { user: { id: 'u' } } }, error: null })
    m.rpc.mockResolvedValue({ data: false, error: null })
    routes('/auth/callback#access_token=x&type=magiclink')
    expect(await screen.findByText(/not authorized/)).toBeInTheDocument()
    expect(m.signOut).toHaveBeenCalledOnce()
  })

  it('reports an invalid or already-used link when no session results', async () => {
    m.getSession.mockResolvedValue({ data: { session: null }, error: null })
    routes('/auth/callback#access_token=x')
    expect(await screen.findByRole('alert')).toHaveTextContent('not valid or has already been used')
  })

  it('exchanges a PKCE code and handles a failed exchange', async () => {
    m.exchangeCodeForSession.mockResolvedValue({ error: new Error('invalid flow state, no valid flow state found') })
    routes('/auth/callback?code=abc')
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(m.exchangeCodeForSession).toHaveBeenCalledWith('abc')
  })

  it('shows a network message when the check cannot be completed', async () => {
    m.getSession.mockRejectedValue(new Error('Failed to fetch'))
    routes('/auth/callback#access_token=x')
    expect(await screen.findByRole('alert')).toHaveTextContent('No connection')
  })

  it('forwards a recovery link to the reset page', async () => {
    m.getSession.mockResolvedValue({ data: { session: { user: { id: 'a' } } }, error: null })
    routes('/auth/callback#access_token=x&type=recovery')
    expect(await screen.findByText('Choose a new password')).toBeInTheDocument()
  })
})

describe('links that land on the public page (Site URL fallback)', () => {
  it('forwards a magic-link landing on "/" to the callback instead of ignoring it', async () => {
    m.initial = { search: '', hash: '#access_token=x&type=magiclink' }
    m.getSession.mockResolvedValue({ data: { session: { user: { id: 'a' } } }, error: null })
    m.rpc.mockResolvedValue({ data: true, error: null })
    routes('/')
    expect(await screen.findByText('Dashboard')).toBeInTheDocument()
  })
})

describe('password reset page', () => {
  const fill = (a: string, b: string) => {
    fireEvent.change(screen.getByLabelText('New password'), { target: { value: a } })
    fireEvent.change(screen.getByLabelText('Confirm new password'), { target: { value: b } })
    fireEvent.click(screen.getByRole('button', { name: 'Update password' }))
  }

  it('rejects an invalid or missing recovery session', async () => {
    m.getSession.mockResolvedValue({ data: { session: null }, error: null })
    routes('/admin/reset-password')
    expect(await screen.findByRole('alert')).toHaveTextContent('not valid or has already been used')
    expect(m.updateUser).not.toHaveBeenCalled()
  })

  it('shows expired-link errors from the URL', async () => {
    routes('/admin/reset-password#error=access_denied&error_code=otp_expired')
    expect(await screen.findByRole('alert')).toHaveTextContent('expired or was already used')
  })

  it('validates length and confirmation, then updates the password and returns to login', async () => {
    m.getSession.mockResolvedValue({ data: { session: { user: { id: 'a' } } }, error: null })
    m.updateUser.mockResolvedValue({ error: null })
    routes('/admin/reset-password#access_token=x&type=recovery')
    await screen.findByText('Choose a new password')

    fill('short', 'short')
    expect(await screen.findByRole('alert')).toHaveTextContent('at least 8')
    fill('long-enough-1', 'different-1')
    expect(await screen.findByRole('alert')).toHaveTextContent('do not match')
    expect(m.updateUser).not.toHaveBeenCalled()

    fill('long-enough-1', 'long-enough-1')
    await waitFor(() => expect(m.updateUser).toHaveBeenCalledWith({ password: 'long-enough-1' }))
    expect(await screen.findByText(/Your password was updated/)).toBeInTheDocument()
    expect(m.signOut).toHaveBeenCalled()
  })

  it('shows a friendly error if the update fails', async () => {
    m.getSession.mockResolvedValue({ data: { session: { user: { id: 'a' } } }, error: null })
    m.updateUser.mockResolvedValue({ error: new Error('New password should be different from the old password.') })
    routes('/admin/reset-password#access_token=x&type=recovery')
    await screen.findByText('Choose a new password')
    fill('long-enough-1', 'long-enough-1')
    expect(await screen.findByRole('alert')).toHaveTextContent('different from the old one')
  })
})
