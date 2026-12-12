import { lazy, Suspense } from 'react'
import {
  BrowserRouter,
  Routes,
  Route,
  Navigate
} from 'react-router-dom'

import Attendance from './pages/Attendance'
import AdminRoute from './components/admin/AdminRoute'

// Admin pages are only needed by administrators; keep them out of the public bundle.
const AdminLogin = lazy(() => import('./pages/admin/AdminLogin'))
const Dashboard = lazy(() => import('./pages/admin/Dashboard'))
const Sessions = lazy(() => import('./pages/admin/Sessions'))
const AttendanceHistory = lazy(() => import('./pages/admin/AttendanceHistory'))
const QrCode = lazy(() => import('./pages/admin/QrCode'))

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
          <Route path="/" element={<Attendance />} />

          <Route path="/admin/login" element={<AdminLogin />} />

          <Route element={<AdminRoute />}>
            <Route path="/admin/dashboard" element={<Dashboard />} />
            <Route path="/admin/sessions" element={<Sessions />} />
            <Route path="/admin/attendance-history" element={<AttendanceHistory />} />
            <Route path="/admin/qr" element={<QrCode />} />
          </Route>

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  )
}

export default App
