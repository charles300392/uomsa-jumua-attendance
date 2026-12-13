// MUST be imported before anything that creates the Supabase client (see main.tsx).
// supabase-js consumes and clears the URL fragment during start-up, so we remember the
// original query/fragment here. Only parameter *names* are ever inspected, never displayed.
const initialSearch = window.location.search
const initialHash = window.location.hash
let handled = false

/** Original URL parts of this page load. */
export function peekInitialUrl() {
  return { search: initialSearch, hash: initialHash }
}

/** Set by the pages that process an auth link, so the gate stops forwarding afterwards. */
export function markInitialUrlHandled() {
  handled = true
}

export function isInitialUrlHandled() {
  return handled
}
