import type { ReactNode } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { AdminContext, type AdminContextValue } from '../components/admin/adminContext'

const testAdmin: AdminContextValue = {
  email: 'admin@example.com',
  userId: 'user-1',
  role: 'super_admin',
  rolesAvailable: true,
}

/** Router + admin context, as AdminRoute provides in the real app. */
export function AsAdmin({ children, admin = testAdmin }: { children: ReactNode; admin?: AdminContextValue }) {
  return (
    <MemoryRouter>
      <AdminContext.Provider value={admin}>{children}</AdminContext.Provider>
    </MemoryRouter>
  )
}
