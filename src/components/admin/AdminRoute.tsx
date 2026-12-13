import { useEffect, useState } from 'react'
import { Navigate, Outlet } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { fetchAdminRole } from '../../lib/auth'
import { AdminContext, type AdminContextValue } from './adminContext'

/**
 * Guards every admin page. The server-side `is_admin()` function is the authority; this component
 * only decides what to render. Real protection is RLS and the checks inside each RPC.
 */
function AdminRoute() {
  const [loading, setLoading] = useState(true)
  const [admin, setAdmin] = useState<AdminContextValue | null>(null)

  useEffect(() => {
    let active = true

    const checkAccess = async () => {
      const { data: { session } } = await supabase.auth.getSession()

      if (!session) {
        if (active) {
          setAdmin(null)
          setLoading(false)
        }
        return
      }

      const { data, error } = await supabase.rpc('is_admin')
      if (error || data !== true) {
        if (active) {
          setAdmin(null)
          setLoading(false)
        }
        return
      }

      const { role, rolesAvailable } = await fetchAdminRole()

      if (active) {
        setAdmin({
          email: session.user?.email ?? 'Administrator',
          userId: session.user?.id ?? '',
          role,
          rolesAvailable,
        })
        setLoading(false)
      }
    }

    void checkAccess()

    const { data: { subscription } } = supabase.auth.onAuthStateChange(() => {
      void checkAccess()
    })

    return () => {
      active = false
      subscription.unsubscribe()
    }
  }, [])

  if (loading) {
    return (
      <div className="islamic-pattern min-h-screen flex items-center justify-center text-slate-600">
        Checking authorization...
      </div>
    )
  }

  return admin
    ? <AdminContext.Provider value={admin}><Outlet /></AdminContext.Provider>
    : <Navigate to="/admin/login" replace />
}

export default AdminRoute
