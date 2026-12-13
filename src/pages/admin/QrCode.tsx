import { useEffect, useState } from 'react'
import QRCode from 'qrcode'
import AdminLayout from '../../components/admin/AdminLayout'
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
    <AdminLayout
      eyebrow="Entrances"
      title="QR code"
      description="Print one code for each of the three entrances. They all open the same attendance page; entrances are not tracked separately."
    >
      <div className="grid gap-10 md:grid-cols-[minmax(0,22rem)_minmax(0,1fr)] md:gap-16">
        <div>
          {svg && (
            <div
              role="img"
              aria-label="QR code for the attendance page"
              className="mx-auto w-full max-w-sm bg-white p-2"
              dangerouslySetInnerHTML={{ __html: svg }}
            />
          )}
          {error && <p className="text-sm text-red-600">{error}</p>}
          <p className="mt-4 break-all text-center text-sm text-slate-700">
            Can't scan? Open: <strong>{url}</strong>
          </p>
        </div>

        <div className="print:hidden">
          <label htmlFor="qr-url" className="meta mb-1.5 block font-medium">
            Public attendance address
          </label>
          <input
            id="qr-url"
            value={url}
            onChange={(e) => setUrl(e.target.value.trim())}
            className="input"
          />
          {temporary && (
            <p role="alert" className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
              This looks like a local or temporary address. Do not print the final QR code until you enter the
              permanent production URL.
            </p>
          )}
          <button onClick={() => window.print()} disabled={!svg} className="btn-primary mt-5">
            Print
          </button>
          <p className="meta mt-4">
            Before printing, scan the code with an iPhone and an Android camera from the screen and confirm that
            it opens the attendance page.
          </p>
        </div>
      </div>
    </AdminLayout>
  )
}

export default QrCodePage
