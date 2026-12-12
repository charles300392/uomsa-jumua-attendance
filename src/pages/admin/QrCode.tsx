import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import QRCode from 'qrcode'
import { isTemporaryUrl } from '../../lib/url'

const defaultUrl =
  (import.meta.env.VITE_PUBLIC_ATTENDANCE_URL as string | undefined) ||
  window.location.origin + '/'

function QrCodePage() {
  const [url, setUrl] = useState(defaultUrl)
  const [svg, setSvg] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    QRCode.toString(url, { type: 'svg', errorCorrectionLevel: 'H', margin: 2 })
      .then((out) => {
        if (active) {
          setSvg(out)
          setError('')
        }
      })
      .catch(() => {
        if (active) {
          setSvg('')
          setError('Enter a valid https:// address.')
        }
      })
    return () => {
      active = false
    }
  }, [url])

  const temporary = isTemporaryUrl(url)

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-8">
      <div className="mx-auto max-w-xl">
        <Link to="/admin/dashboard" className="text-sm text-emerald-700 print:hidden">
          ← Back to dashboard
        </Link>

        <div className="mt-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm print:border-0 print:shadow-none">
          <h1 className="text-2xl font-bold text-slate-900 print:text-center">
            Jumu'a Attendance
          </h1>
          <p className="mt-1 text-slate-500 print:text-center">
            Scan to confirm your attendance
          </p>

          {svg && (
            <div
              role="img"
              aria-label="QR code for the attendance page"
              className="mx-auto mt-6 w-full max-w-sm"
              dangerouslySetInnerHTML={{ __html: svg }}
            />
          )}
          {error && <p className="mt-4 text-sm text-red-600">{error}</p>}

          <p className="mt-4 break-all text-center text-sm text-slate-700">
            Can't scan? Open: <strong>{url}</strong>
          </p>

          <div className="mt-6 print:hidden">
            <label htmlFor="qr-url" className="text-sm font-medium text-slate-700">
              Public attendance address
            </label>
            <input
              id="qr-url"
              value={url}
              onChange={(e) => setUrl(e.target.value.trim())}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            {temporary && (
              <p role="alert" className="mt-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
                This looks like a local or temporary address. Do not print the
                final QR code until you enter the permanent production URL.
              </p>
            )}
            <button
              onClick={() => window.print()}
              disabled={!svg}
              className="mt-4 w-full rounded-xl bg-emerald-700 px-6 py-3 font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
            >
              Print
            </button>
            <p className="mt-3 text-xs text-slate-500">
              The same code is used at all three entrances; the system does not
              track which entrance was used.
            </p>
          </div>
        </div>
      </div>
    </main>
  )
}

export default QrCodePage
