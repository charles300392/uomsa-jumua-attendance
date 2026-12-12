import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { from, rpc, getUser, signOut } = vi.hoisted(() => ({
  from: vi.fn(),
  rpc: vi.fn(),
  getUser: vi.fn(),
  signOut: vi.fn(),
}))
vi.mock('../../lib/supabase', () => ({
  supabase: { from, rpc, auth: { getUser, signOut } },
}))

import AttendanceHistory from './AttendanceHistory'
import Sessions from './Sessions'

const records = [
  { id: 'one', session_date: '2026-10-02', session_number: 1, start_time: '2026-10-02T16:00:00Z', end_time: '2026-10-02T17:00:00Z', status: 'closed', registration_open: false },
  { id: 'two', session_date: '2026-10-09', session_number: 2, start_time: '2026-10-09T17:00:00Z', end_time: '2026-10-09T18:00:00Z', status: 'closed', registration_open: false },
]

type QueryValue = { data: typeof records; error: null } | { count: number; error: null }

interface MockQuery extends PromiseLike<QueryValue> {
  select: (...args: unknown[]) => MockQuery
  order: (...args: unknown[]) => MockQuery
  gte: (...args: unknown[]) => MockQuery
  eq: (...args: unknown[]) => MockQuery
  neq: (...args: unknown[]) => MockQuery
  limit: (...args: unknown[]) => MockQuery
}

function queryResult(table: string) {
  const query = {} as MockQuery
  let exactDateLookup = false
  let sessionId: unknown
  let value: QueryValue = { data: records, error: null }

  Object.assign(query, {
    select: () => query,
    order: () => query,
    gte: () => query,
    eq: (_column: unknown, filterValue: unknown) => {
      exactDateLookup = true
      sessionId = filterValue
      if (table === 'attendance') {
        value = { count: sessionId === 'two' ? 4 : 7, error: null }
      }
      return query
    },
    neq: () => query,
    limit: () => query,
    then: (resolve?: (value: QueryValue) => unknown, reject?: (reason: unknown) => unknown) => {
      const result = table === 'sessions' && exactDateLookup
        ? { data: [], error: null }
        : value
      return Promise.resolve(result as QueryValue).then(resolve, reject)
    },
  })

  return query
}

describe('admin session and history views', () => {
  beforeEach(() => {
    from.mockReset().mockImplementation((table: string) => queryResult(table))
    rpc.mockReset().mockResolvedValue({ data: null, error: null })
    getUser.mockReset().mockResolvedValue({ data: { user: { email: 'admin@example.com' } }, error: null })
    signOut.mockReset().mockResolvedValue({ error: null })
  })

  it('filters attendance history by session and updates totals', async () => {
    render(<MemoryRouter><AttendanceHistory /></MemoryRouter>)
    expect(await screen.findByText('Attendance Records')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByText('11')).toBeInTheDocument())

    fireEvent.change(screen.getByRole('combobox'), { target: { value: '2' } })

    expect(screen.getAllByText('4')).toHaveLength(2)
    expect(screen.getByRole('row', { name: /Session 2/ })).toBeInTheDocument()
    expect(screen.queryByRole('row', { name: /Session 1/ })).not.toBeInTheDocument()
  })

  it('blocks overlapping session schedules before calling the schedule RPC', async () => {
    render(<MemoryRouter><Sessions /></MemoryRouter>)
    fireEvent.click(screen.getByRole('button', { name: 'Create New Sessions' }))
    await screen.findByRole('button', { name: 'Save Schedule' })

    const secondSessionStart = screen.getByDisplayValue('13:15')
    fireEvent.change(secondSessionStart, { target: { value: '12:30' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save Schedule' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Sessions cannot overlap.')
    expect(rpc).not.toHaveBeenCalled()
  })
})
