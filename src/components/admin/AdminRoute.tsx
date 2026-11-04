
import { useEffect, useState } from 'react'
import { Navigate, Outlet } from 'react-router-dom'
import { supabase } from '../../lib/supabase'

function AdminRoute() {
  const [loading, setLoading] = useState(true)
  const [authorized, setAuthorized] = useState(false)

  useEffect(() => {
    let active = true

    const checkAccess = async () => {
      const { data: { session } } =
        await supabase.auth.getSession()

      if (!session) {
        if (active) {
          setAuthorized(false)
          setLoading(false)
        }
        return
      }

      const { data, error } = await supabase.rpc('is_admin')

      if (active) {
        setAuthorized(!error && data === true)
        setLoading(false)
      }
    }

    void checkAccess()

    const { data: { subscription } } =
      supabase.auth.onAuthStateChange(() => {
        void checkAccess()
      })

    return () => {
      active = false
      subscription.unsubscribe()
    }
  }, [])

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        Checking authorization...
      </div>
    )
  }

  return authorized
    ? <Outlet />
    : <Navigate to="/admin/login" replace />
}

export default AdminRoute
