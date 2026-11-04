
import {
  BrowserRouter,
  Routes,
  Route,
  Navigate
} from 'react-router-dom'

import Attendance from './pages/Attendance'
import AdminLogin from './pages/admin/AdminLogin'
import Dashboard from './pages/admin/Dashboard'
import Sessions from './pages/admin/Sessions'
import AttendanceHistory from './pages/admin/AttendanceHistory'

import AdminRoute from './components/admin/AdminRoute'

function App() {
  return (
    <BrowserRouter>
      <Routes>

        <Route path="/" element={<Attendance />} />

        <Route path="/admin/login" element={<AdminLogin />} />

        <Route element={<AdminRoute />}>
          <Route
            path="/admin/dashboard"
            element={<Dashboard />}
          />

          <Route
            path="/admin/sessions"
            element={<Sessions />}
          />

          <Route
            path="/admin/attendance-history"
            element={<AttendanceHistory />}
          />
        </Route>

        <Route path="*" element={<Navigate to="/" replace />} />

      </Routes>
    </BrowserRouter>
  )
}

export default App
