import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { registerAttendance, RegistrationError } = vi.hoisted(() => {
  class RegistrationError extends Error {
    kind: string
    constructor(kind: string, message: string) {
      super(message)
      this.kind = kind
    }
  }
  return { registerAttendance: vi.fn(), RegistrationError }
})
vi.mock('../lib/attendance', () => ({ registerAttendance, RegistrationError }))

import { MemoryRouter } from 'react-router-dom'
import AttendanceRaw from './Attendance'
const Attendance = () => <MemoryRouter><AttendanceRaw /></MemoryRouter>

describe('attendance registration page', () => {
  beforeEach(() => registerAttendance.mockReset())

  it('registers successfully and announces the session', async () => {
    registerAttendance.mockResolvedValue({ sessionNumber: 2, alreadyRegistered: false })
    render(<Attendance />)
    fireEvent.click(screen.getByRole('button', { name: 'Confirm my attendance' }))

    expect(await screen.findByText('Attendance confirmed!')).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Session 2')
    expect(registerAttendance).toHaveBeenCalledTimes(1)
  })

  it('shows the duplicate-registration response', async () => {
    registerAttendance.mockResolvedValue({ sessionNumber: 1, alreadyRegistered: true })
    render(<Attendance />)
    fireEvent.click(screen.getByRole('button', { name: 'Confirm my attendance' }))

    expect(await screen.findByText('Already registered')).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('already been recorded')
  })

  it('prevents a second submit while the first request is pending', async () => {
    let finish!: (value: { sessionNumber: number; alreadyRegistered: boolean }) => void
    registerAttendance.mockReturnValue(new Promise((resolve) => { finish = resolve }))
    render(<Attendance />)

    const button = screen.getByRole('button', { name: 'Confirm my attendance' })
    fireEvent.click(button)
    expect(await screen.findByRole('button', { name: 'Registering...' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Registering...' }))
    expect(registerAttendance).toHaveBeenCalledTimes(1)

    finish({ sessionNumber: 3, alreadyRegistered: false })
    await waitFor(() => expect(screen.getByRole('button', { name: 'Confirm my attendance' })).toBeEnabled())
  })

  it('handles inactive-session and unexpected errors', async () => {
    registerAttendance.mockRejectedValueOnce(new RegistrationError('no-session', 'No active Jumu\'a session'))
    render(<Attendance />)
    fireEvent.click(screen.getByRole('button', { name: 'Confirm my attendance' }))
    expect(await screen.findByRole('status')).toHaveTextContent('no active registration')

    registerAttendance.mockRejectedValueOnce(new RegistrationError('unknown', 'boom'))
    fireEvent.click(screen.getByRole('button', { name: 'Confirm my attendance' }))
    expect(await screen.findByRole('status')).toHaveTextContent('Unable to record your attendance')
  })

  it('never shows a success message when the network fails', async () => {
    registerAttendance.mockRejectedValueOnce(new RegistrationError('network', 'Failed to fetch'))
    render(<Attendance />)
    fireEvent.click(screen.getByRole('button', { name: 'Confirm my attendance' }))

    const status = await screen.findByRole('status')
    expect(status).toHaveTextContent('NOT recorded')
    expect(screen.queryByText('Attendance confirmed!')).not.toBeInTheDocument()
    expect(screen.queryByText('Already registered')).not.toBeInTheDocument()
  })
})
