import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { from, rpc } = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn() }))
vi.mock('../../lib/supabase', () => ({
  supabase: { from, rpc, auth: { getUser: vi.fn(), signOut: vi.fn() } },
}))

import Sessions from './Sessions'

const future = '2999-01-01'
const sessions = [1, 2, 3].map((n) => ({
  id: `s${n}`,
  session_date: future,
  session_number: n,
  start_time: `${future}T1${n}:00:00Z`,
  end_time: `${future}T1${n}:45:00Z`,
  status: 'scheduled',
  registration_open: false,
}))

function query() {
  const q: Record<string, unknown> = {}
  for (const m of ['select', 'gte', 'eq', 'neq', 'order', 'limit']) q[m] = () => q
  q.then = (resolve: (v: unknown) => unknown) =>
    Promise.resolve({ data: sessions, error: null }).then(resolve)
  return q
}

describe('session deletion uses guarded RPCs', () => {
  beforeEach(() => {
    from.mockReset().mockImplementation(() => query())
    rpc.mockReset().mockResolvedValue({ data: null, error: null })
    vi.spyOn(window, 'confirm').mockReturnValue(true)
  })

  it('deletes a whole date through delete_jumua_date (no raw table delete)', async () => {
    render(<MemoryRouter><Sessions /></MemoryRouter>)
    fireEvent.click(await screen.findByRole('button', { name: /Delete entire Jumu/ }))

    await waitFor(() =>
      expect(rpc).toHaveBeenCalledWith('delete_jumua_date', { p_session_date: future })
    )
    expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining('cannot be deleted'))
  })

  it('shows the database refusal when attendance exists', async () => {
    rpc.mockResolvedValue({
      data: null,
      error: { message: "This Jumu'a has attendance records and cannot be deleted." },
    })
    render(<MemoryRouter><Sessions /></MemoryRouter>)
    fireEvent.click(await screen.findByRole('button', { name: /Delete entire Jumu/ }))

    expect(await screen.findByText(/has attendance records and cannot be deleted/)).toBeInTheDocument()
  })

  it('does nothing when the confirmation is declined', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(false)
    render(<MemoryRouter><Sessions /></MemoryRouter>)
    fireEvent.click(await screen.findByRole('button', { name: /Delete entire Jumu/ }))
    expect(rpc).not.toHaveBeenCalled()
  })
})
