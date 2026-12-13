import type { ReactNode } from 'react'

/** Shared centered card layout for login / callback / reset screens. */
export default function AuthShell({
  title,
  subtitle,
  children,
  footer,
}: {
  title: string
  subtitle?: string
  children: ReactNode
  footer?: ReactNode
}) {
  return (
    <main className="islamic-pattern min-h-screen flex items-center justify-center px-4 py-10">
      <div className="card w-full max-w-md p-8">
        <div className="text-center mb-7">
          <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-full bg-brand-700 text-white text-2xl">
            ☪
          </div>
          <p className="text-sm font-semibold uppercase tracking-widest text-brand-700">UOMSA</p>
          <h1 className="mt-2 text-3xl font-bold text-brand-900">{title}</h1>
          {subtitle && <p className="mt-3 text-slate-600">{subtitle}</p>}
        </div>
        {children}
        {footer && <div className="mt-6 text-center text-sm">{footer}</div>}
      </div>
    </main>
  )
}
