import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { getSession, onAuthStateChange, signInWithPassword, signOut, rpc } = vi.hoisted(() => ({
  getSession: vi.fn(),
  onAuthStateChange: vi.fn(),
  signInWithPassword: vi.fn(),
  signOut: vi.fn(),
  rpc: vi.fn(),
}))

vi.mock('../../lib/supabase', () => ({
  supabase: {
    auth: { getSession, onAuthStateChange, signInWithPassword, signOut },
    rpc,
  },
}))

import AdminRoute from '../../components/admin/AdminRoute'
import AdminLogin from './AdminLogin'

const guardedRoutes = (session: unknown) => {
  getSession.mockResolvedValue({ data: { session }, error: null })
  onAuthStateChange.mockReturnValue({ data: { subscription: { unsubscribe: vi.fn() } } })

  return render(
    <MemoryRouter initialEntries={['/admin/dashboard']}>
      <Routes>
        <Route path="/admin/login" element={<p>Login destination</p>} />
        <Route element={<AdminRoute />}>
          <Route path="/admin/dashboard" element={<p>Protected dashboard</p>} />
        </Route>
      </Routes>
    </MemoryRouter>,
  )
}

describe('admin authentication and route protection', () => {
  beforeEach(() => {
    getSession.mockReset()
    onAuthStateChange.mockReset()
    signInWithPassword.mockReset()
    signOut.mockReset()
    rpc.mockReset()
  })

  it('redirects unauthenticated users away from protected routes', async () => {
    guardedRoutes(null)
    expect(await screen.findByText('Login destination')).toBeInTheDocument()
    expect(screen.queryByText('Protected dashboard')).not.toBeInTheDocument()
    expect(rpc).not.toHaveBeenCalled()
  })

  it('denies an authenticated non-admin', async () => {
    rpc.mockResolvedValue({ data: false, error: null })
    guardedRoutes({ user: { id: 'user-1' } })
    expect(await screen.findByText('Login destination')).toBeInTheDocument()
    expect(rpc).toHaveBeenCalledWith('is_admin')
  })

  it('renders protected content only when the is_admin RPC succeeds', async () => {
    rpc.mockResolvedValue({ data: true, error: null })
    guardedRoutes({ user: { id: 'admin-1' } })
    expect(await screen.findByText('Protected dashboard')).toBeInTheDocument()
  })

  it('signs out and denies login when the authenticated account is not an admin', async () => {
    signInWithPassword.mockResolvedValue({ error: null })
    rpc.mockResolvedValue({ data: false, error: null })
    signOut.mockResolvedValue({ error: null })

    render(<MemoryRouter><AdminLogin /></MemoryRouter>)
    fireEvent.change(screen.getByPlaceholderText('admin@example.com'), { target: { value: 'user@example.com' } })
    fireEvent.change(screen.getByPlaceholderText('Enter your password'), { target: { value: 'password' } })
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('not authorized')
    expect(signOut).toHaveBeenCalledOnce()
  })

  it('accepts an administrator login after the RPC check', async () => {
    signInWithPassword.mockResolvedValue({ error: null })
    rpc.mockResolvedValue({ data: true, error: null })

    render(
      <MemoryRouter initialEntries={['/admin/login']}>
        <Routes>
          <Route path="/admin/login" element={<AdminLogin />} />
          <Route path="/admin/dashboard" element={<p>Dashboard destination</p>} />
        </Routes>
      </MemoryRouter>,
    )
    fireEvent.change(screen.getByPlaceholderText('admin@example.com'), { target: { value: 'admin@example.com' } })
    fireEvent.change(screen.getByPlaceholderText('Enter your password'), { target: { value: 'secure-password' } })
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))

    await waitFor(() => expect(screen.getByText('Dashboard destination')).toBeInTheDocument())
    expect(signInWithPassword).toHaveBeenCalledWith({
      email: 'admin@example.com',
      password: 'secure-password',
    })
    expect(rpc).toHaveBeenCalledWith('is_admin')
  })

  it('shows authentication failures without checking the admin role', async () => {
    signInWithPassword.mockResolvedValue({
      error: new Error('Invalid login credentials'),
    })

    render(<MemoryRouter><AdminLogin /></MemoryRouter>)
    fireEvent.change(screen.getByPlaceholderText('admin@example.com'), { target: { value: 'admin@example.com' } })
    fireEvent.change(screen.getByPlaceholderText('Enter your password'), { target: { value: 'wrong-password' } })
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Incorrect email or password')
    expect(rpc).not.toHaveBeenCalled()
    expect(signOut).not.toHaveBeenCalled()
  })
})
