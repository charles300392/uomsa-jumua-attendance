import { createContext, useContext } from 'react'
import type { AdminRole } from '../../lib/auth'

export interface AdminContextValue {
  email: string
  userId: string
  role: AdminRole
  /** False until the administrator-management migration is applied on the database. */
  rolesAvailable: boolean
}

export const AdminContext = createContext<AdminContextValue | null>(null)

export function useAdmin(): AdminContextValue {
  const value = useContext(AdminContext)
  if (!value) throw new Error('useAdmin must be used inside AdminRoute')
  return value
}
