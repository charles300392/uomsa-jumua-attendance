/** True for addresses that must not be printed as the permanent QR code. */
export function isTemporaryUrl(value: string) {
  try {
    const { hostname } = new URL(value)
    return (
      hostname === 'localhost' ||
      hostname === '127.0.0.1' ||
      hostname.endsWith('.local') ||
      /-[a-z0-9]{9}-[a-z0-9-]+\.vercel\.app$/.test(hostname)
    )
  } catch {
    return true
  }
}
