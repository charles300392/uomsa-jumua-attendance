// Generate the permanent QR assets for the public attendance URL.
// Usage: npm run qr -- https://your-permanent-domain.example/
// Writes qr-output/attendance-qr.png (2400 px), attendance-qr.svg and print-sheet.html.
import { mkdirSync, writeFileSync } from 'node:fs'
import QRCode from 'qrcode'

const url = process.argv[2]

// Keep in sync with src/lib/url.ts (isTemporaryUrl).
function problem(value) {
  let u
  try { u = new URL(value) } catch { return 'not a valid URL' }
  if (u.protocol !== 'https:') return 'must use https://'
  if (u.hostname === 'localhost' || u.hostname === '127.0.0.1' || u.hostname.endsWith('.local')) return 'local address'
  if (/-[a-z0-9]{9}-[a-z0-9-]+\.vercel\.app$/.test(u.hostname)) return 'temporary Vercel preview address'
  return null
}

if (!url) {
  console.error('Usage: npm run qr -- https://your-permanent-domain.example/')
  process.exit(1)
}
const bad = problem(url)
if (bad) {
  console.error(`Refusing to generate the permanent QR code: ${bad} (${url}).`)
  process.exit(1)
}

const opts = { errorCorrectionLevel: 'H', margin: 4 }
mkdirSync('qr-output', { recursive: true })
await QRCode.toFile('qr-output/attendance-qr.png', url, { ...opts, width: 2400 })
const svg = await QRCode.toString(url, { ...opts, type: 'svg' })
writeFileSync('qr-output/attendance-qr.svg', svg)

const escaped = url.replace(/&/g, '&amp;').replace(/</g, '&lt;')
writeFileSync('qr-output/print-sheet.html', `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Jumu'a Attendance QR</title>
<style>
  @page { size: letter; margin: 0.6in }
  body { font-family: system-ui, sans-serif; text-align: center; color: #0f172a }
  h1 { font-size: 40px; margin: 0 }
  p { font-size: 22px; margin: 12px 0 }
  img { width: 5.5in; max-width: 100% }
  .url { font-size: 26px; font-weight: 700; word-break: break-all }
</style></head><body>
<h1>Jumu'a Attendance</h1>
<p>1. Open your phone camera &nbsp; 2. Point it at this code &nbsp; 3. Tap the link, then <b>Confirm my attendance</b></p>
<img src="attendance-qr.png" alt="QR code">
<p>Can't scan? Open this address in your browser:</p>
<p class="url">${escaped}</p>
<p style="font-size:16px">Attendance is anonymous. Please register once per session.</p>
</body></html>`)
console.log(`Wrote qr-output/ for ${url}\nNext: open the code with a phone camera on the deployed site BEFORE printing.`)
