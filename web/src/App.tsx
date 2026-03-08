import { Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import Login from './pages/Login';
import Layout from './pages/Layout';
import Dashboard from './pages/Dashboard';
import Audit from './pages/Audit';
import Alerts from './pages/Alerts';
import Users from './pages/admin/Users';
import Assets from './pages/Assets';
import Policies from './pages/admin/Policies';
import Notifications from './pages/admin/Notifications';

function Protected({ children, admin }: { children: React.ReactNode; admin?: boolean }) {
  const { token, user } = useAuth();
  if (!token) return <Navigate to="/login" replace />;
  if (admin && user?.role !== 'admin') return <Navigate to="/" replace />;
  return <>{children}</>;
}

export default function App() {
  return (
    <AuthProvider>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route
          path="/"
          element={
            <Protected>
              <Layout />
            </Protected>
          }
        >
          <Route index element={<Dashboard />} />
          <Route path="audit" element={<Audit />} />
          <Route path="alerts" element={<Alerts />} />
          <Route path="assets" element={<Assets />} />
          <Route
            path="users"
            element={
              <Protected admin>
                <Users />
              </Protected>
            }
          />
          <Route
            path="policies"
            element={
              <Protected admin>
                <Policies />
              </Protected>
            }
          />
          <Route
            path="notifications"
            element={
              <Protected admin>
                <Notifications />
              </Protected>
            }
          />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </AuthProvider>
  );
}
