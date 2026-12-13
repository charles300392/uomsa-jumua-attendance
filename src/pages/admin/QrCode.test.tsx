import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import QrCodePage from './QrCode'
import { isTemporaryUrl } from '../../lib/url'

describe('isTemporaryUrl', () => {
  it('flags localhost, preview and invalid URLs', () => {
    expect(isTemporaryUrl('http://localhost:5173/')).toBe(true)
    expect(isTemporaryUrl('http://127.0.0.1/')).toBe(true)
    expect(isTemporaryUrl('https://uomsa-jumua-attendance-6aei2c6yc-vertex-23d4.vercel.app/')).toBe(true)
    expect(isTemporaryUrl('not a url')).toBe(true)
  })

  it('accepts a permanent domain', () => {
    expect(isTemporaryUrl('https://attendance.example.org/')).toBe(false)
    expect(isTemporaryUrl('https://uomsa-jumua-attendance.vercel.app/')).toBe(false)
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
