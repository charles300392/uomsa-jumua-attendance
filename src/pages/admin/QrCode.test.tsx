import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import QrCodePage from './QrCode'
import { isTemporaryUrl } from '../../lib/url'

describe('isTemporaryUrl', () => {
  it('flags localhost, preview and invalid URLs', () => {
    expect(isTemporaryUrl('http://localhost:5173/')).toBe(true)
    expect(isTemporaryUrl('http://127.0.0.1/')).toBe(true)
    expect(isTemporaryUrl('https://uomsa-abc123-team.vercel.app/')).toBe(true)
    expect(isTemporaryUrl('not a url')).toBe(true)
  })

  it('accepts a permanent domain', () => {
    expect(isTemporaryUrl('https://attendance.example.org/')).toBe(false)
  })
})

describe('QrCodePage', () => {
  it('renders a QR image, a fallback URL and a warning for temporary addresses', async () => {
    render(<MemoryRouter><QrCodePage /></MemoryRouter>)
    expect(await screen.findByRole('img', { name: /qr code/i })).toBeInTheDocument()
    expect(screen.getByText(/can't scan/i)).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent(/temporary/i)
  })
})
