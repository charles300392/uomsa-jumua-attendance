// Percent-encodes the password in a postgres:// URL read from env URL_RAW. Prints only the result.
const raw = process.env.URL_RAW ?? ''
const m = raw.match(/^(postgres(?:ql)?:\/\/)([^:@/]+):(.*)@([^@]+)$/s)
if (!m) {
  process.stdout.write(raw)
} else {
  const [, scheme, user, pass, rest] = m
  const enc = pass
    .replace(/%(?![0-9a-fA-F]{2})/g, '%25')
    .replace(/[^A-Za-z0-9%._~-]/g, (c) => encodeURIComponent(c))
  process.stdout.write(`${scheme}${user}:${enc}@${rest}`)
}
