import { lazy, Suspense } from 'react'
import {
  BrowserRouter,
  Routes,
  Route,
  Navigate
} from 'react-router-dom'

import Attendance from './pages/Attendance'
import AdminRoute from './components/admin/AdminRoute'
import AuthLinkGate from './components/AuthLinkGate'

// Admin pages are only needed by administrators; keep them out of the public bundle.
const AdminLogin = lazy(() => import('./pages/admin/AdminLogin'))
const Dashboard = lazy(() => import('./pages/admin/Dashboard'))
const Sessions = lazy(() => import('./pages/admin/Sessions'))
const AttendanceHistory = lazy(() => import('./pages/admin/AttendanceHistory'))
const Administrators = lazy(() => import('./pages/admin/Administrators'))
const Account = lazy(() => import('./pages/admin/Account'))
const QrCode = lazy(() => import('./pages/admin/QrCode'))
const AuthCallback = lazy(() => import('./pages/auth/AuthCallback'))
const ResetPassword = lazy(() => import('./pages/auth/ResetPassword'))

function App() {
  return (
    <BrowserRouter>
      <Suspense
        fallback={
          <div className="min-h-screen flex items-center justify-center text-slate-500">
            Loading...
          </div>
        }
      >
        <Routes>
          {/* A link from an auth email that lands on "/" (Site URL fallback) is forwarded, not dropped. */}
          <Route path="/" element={<AuthLinkGate><Attendance /></AuthLinkGate>} />

          <Route path="/admin/login" element={<AdminLogin />} />
          <Route path="/auth/callback" element={<AuthCallback />} />
          <Route path="/admin/reset-password" element={<ResetPassword />} />

          <Route element={<AdminRoute />}>
            <Route path="/admin/dashboard" element={<Dashboard />} />
            <Route path="/admin/sessions" element={<Sessions />} />
            <Route path="/admin/attendance-history" element={<AttendanceHistory />} />
            <Route path="/admin/qr" element={<QrCode />} />
            <Route path="/admin/administrators" element={<Administrators />} />
            <Route path="/admin/account" element={<Account />} />
          </Route>

          <Route path="*" element={<AuthLinkGate><Navigate to="/" replace /></AuthLinkGate>} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  )
}

export default App
