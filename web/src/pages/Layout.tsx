import { Outlet, NavLink } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

const nav = [
  { to: '/', label: 'Dashboard' },
  { to: '/audit', label: 'Audit' },
  { to: '/alerts', label: 'Alerts' },
  { to: '/assets', label: 'Assets' },
  { to: '/users', label: 'Users', admin: true },
  { to: '/policies', label: 'Policies', admin: true },
  { to: '/notifications', label: 'Notifications', admin: true },
];

export default function Layout() {
  const { user, logout } = useAuth();
  const isAdmin = user?.role === 'admin';

  return (
    <div style={{ display: 'flex', minHeight: '100vh' }}>
      <aside style={{ width: 220, background: 'var(--surface)', borderRight: '1px solid var(--border)', padding: '20px 0' }}>
        <div style={{ padding: '0 16px 16px', borderBottom: '1px solid var(--border)', marginBottom: 16 }}>
          <strong style={{ fontSize: 16 }}>HeimdallProxy</strong>
        </div>
        <nav>
          {nav.filter((n) => !n.admin || isAdmin).map(({ to, label }) => (
            <NavLink
              key={to}
              to={to}
              end={to === '/'}
              style={({ isActive }) => ({
                display: 'block',
                padding: '10px 16px',
                color: isActive ? 'var(--accent)' : 'var(--text-muted)',
                textDecoration: 'none',
                borderLeft: isActive ? '3px solid var(--accent)' : '3px solid transparent',
              })}
            >
              {label}
            </NavLink>
          ))}
        </nav>
      </aside>
      <main style={{ flex: 1, padding: 24, overflow: 'auto' }}>
        <header style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 16, marginBottom: 24 }}>
          <span style={{ color: 'var(--text-muted)' }}>{user?.username}</span>
          <span className="badge badge-muted">{user?.role}</span>
          <button type="button" className="btn" onClick={logout}>
            Log out
          </button>
        </header>
        <Outlet />
      </main>
    </div>
  );
}
