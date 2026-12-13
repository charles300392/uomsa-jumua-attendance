import type { ReactNode } from 'react'
import { NavLink, useNavigate } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { ROLE_LABEL } from '../../lib/auth'
import { useAdmin } from './adminContext'

const ALL_NAV = [
  { to: '/admin/dashboard', label: 'Overview' },
  { to: '/admin/sessions', label: 'Sessions' },
  { to: '/admin/attendance-history', label: 'Attendance' },
  { to: '/admin/administrators', label: 'Administrators' },
  { to: '/admin/qr', label: 'QR code' },
  { to: '/admin/account', label: 'Account' },
]

const railLink = ({ isActive }: { isActive: boolean }) =>
  `block border-l-2 px-5 py-2.5 text-[0.95rem] transition ${
    isActive
      ? 'border-brand-700 bg-brand-50/60 font-semibold text-brand-900'
      : 'border-transparent text-slate-600 hover:bg-brand-50/40 hover:text-brand-900'
  }`

const topLink = ({ isActive }: { isActive: boolean }) =>
  `whitespace-nowrap border-b-2 px-3 py-2.5 text-sm transition ${
    isActive ? 'border-white font-semibold text-white' : 'border-transparent text-white/75 hover:text-white'
  }`

interface Props {
  eyebrow?: string
  title: string
  description?: string
  actions?: ReactNode
  children: ReactNode
}

/** Shared frame for every admin page: navigation, identity, sign-out and an editorial page header. */
export default function AdminLayout({ eyebrow = 'Administration', title, description, actions, children }: Props) {
  const navigate = useNavigate()
  const admin = useAdmin()
  // Only show Administrators when role management exists on the database.
  const NAV = ALL_NAV.filter((item) => item.to !== '/admin/administrators' || admin.rolesAvailable)

  const signOut = async () => {
    await supabase.auth.signOut()
    navigate('/admin/login', { replace: true })
  }

  return (
    <div className="min-h-screen bg-cream md:flex">
      {/* Desktop rail */}
      <aside className="hidden w-64 shrink-0 flex-col border-r border-brand-100 bg-white md:flex print:hidden">
        <div className="px-5 pb-6 pt-8">
          <p className="eyebrow">UOMSA</p>
          <p className="font-display mt-1 text-xl font-semibold leading-tight text-brand-900">Jumu'a Attendance</p>
        </div>
        <nav aria-label="Administration" className="rule flex-1 py-4">
          {NAV.map((item) => (
            <NavLink key={item.to} to={item.to} className={railLink}>
              {item.label}
            </NavLink>
          ))}
        </nav>
        <div className="rule px-5 py-5 text-sm">
          <p className="truncate font-medium text-slate-800" title={admin.email}>{admin.email}</p>
          <p className="meta mt-0.5">{ROLE_LABEL[admin.role]}</p>
          <button onClick={signOut} className="link mt-3 text-sm">Sign out</button>
        </div>
      </aside>

      <div className="min-w-0 flex-1">
        {/* Mobile band */}
        <header className="islamic-pattern-dark text-white md:hidden print:hidden">
          <div className="flex items-center justify-between px-4 pt-4">
            <div>
              <p className="text-[0.7rem] font-semibold uppercase tracking-[0.14em] text-white/70">UOMSA</p>
              <p className="font-display text-lg font-semibold leading-tight">Jumu'a Attendance</p>
            </div>
            <button onClick={signOut} className="rounded-lg px-3 py-2 text-sm text-white/85 hover:bg-white/10">
              Sign out
            </button>
          </div>
          <nav aria-label="Administration" className="mt-2 flex overflow-x-auto px-2">
            {NAV.map((item) => (
              <NavLink key={item.to} to={item.to} className={topLink}>
                {item.label}
              </NavLink>
            ))}
          </nav>
        </header>

        <main className="mx-auto max-w-6xl px-5 py-8 md:px-10 md:py-12">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="eyebrow">{eyebrow}</p>
              <h1 className="page-title mt-2">{title}</h1>
              {description && <p className="lede mt-3">{description}</p>}
            </div>
            {actions && <div className="flex flex-wrap gap-3">{actions}</div>}
          </div>
          <div className="rule mt-6 pt-8">{children}</div>
        </main>
      </div>
    </div>
  )
}
