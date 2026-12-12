import { beforeEach, describe, expect, it, vi } from 'vitest'

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }))
vi.mock('./supabase', () => ({ supabase: { rpc } }))

import { registerAttendance, RegistrationError } from './attendance'

describe('registerAttendance', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.stubGlobal('crypto', { randomUUID: vi.fn(() => 'token-123') })
  })

  it('creates an anonymous token and calls the registration RPC', async () => {
    rpc.mockResolvedValue({
      data: [{ session_number: 2, session_date: '2026-11-13', already_registered: false }],
      error: null,
    })

    await expect(registerAttendance()).resolves.toEqual({
      sessionNumber: 2,
      sessionDate: '2026-11-13',
      alreadyRegistered: false,
    })
    expect(localStorage.getItem('uomsa_anonymous_token')).toBe('token-123')
    expect(rpc).toHaveBeenCalledWith('register_attendance', {
      p_anonymous_token: 'token-123',
    })
  })

  it('reuses the token across registrations in the same browser', async () => {
    localStorage.setItem('uomsa_anonymous_token', 'existing-token')
    rpc.mockResolvedValue({ data: [{ session_number: 1, session_date: '2026-11-13', already_registered: true }], error: null })

    await registerAttendance()

    expect(rpc).toHaveBeenCalledWith('register_attendance', {
      p_anonymous_token: 'existing-token',
    })
    expect(crypto.randomUUID).not.toHaveBeenCalled()
  })

  it('replaces an empty stored token and rejects a missing RPC result', async () => {
    localStorage.setItem('uomsa_anonymous_token', '')
    rpc.mockResolvedValue({ data: null, error: null })

    await expect(registerAttendance()).rejects.toThrow('No registration result returned')

    expect(localStorage.getItem('uomsa_anonymous_token')).toBe('token-123')
    expect(rpc).toHaveBeenCalledWith('register_attendance', {
      p_anonymous_token: 'token-123',
    })
  })

  it('surfaces database errors and rejects empty RPC results', async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { message: 'No active Jumu\'a session' } })
    await expect(registerAttendance()).rejects.toThrow('No active Jumu\'a session')

    rpc.mockResolvedValueOnce({ data: [], error: null })
    await expect(registerAttendance()).rejects.toThrow('No registration result returned')
  })

  it('classifies failures so the UI never reports a false success', async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { message: "No active Jumu'a session" } })
    await expect(registerAttendance()).rejects.toMatchObject({ kind: 'no-session' })

    rpc.mockResolvedValueOnce({ data: null, error: { message: 'TypeError: Failed to fetch' } })
    await expect(registerAttendance()).rejects.toMatchObject({ kind: 'network' })

    rpc.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    await expect(registerAttendance()).rejects.toBeInstanceOf(RegistrationError)

    rpc.mockResolvedValueOnce({ data: null, error: { message: 'permission denied' } })
    await expect(registerAttendance()).rejects.toMatchObject({ kind: 'unknown' })
  })

  it('still works when localStorage is blocked', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked') })
    rpc.mockResolvedValue({ data: [{ session_number: 1, session_date: '2026-11-13', already_registered: false }], error: null })

    await expect(registerAttendance()).resolves.toMatchObject({ sessionNumber: 1 })
    expect(rpc).toHaveBeenCalledWith('register_attendance', { p_anonymous_token: 'token-123' })
  })
})
