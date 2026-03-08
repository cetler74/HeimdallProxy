import { useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { authFetch } from '../../api/auth';

type User = {
  id: string;
  username: string;
  email: string | null;
  source: string;
  role: string;
  is_active: boolean;
};

export default function Users() {
  const { token } = useAuth();
  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitSuccess, setSubmitSuccess] = useState(false);
  const [form, setForm] = useState({ username: '', email: '', password: '', source: 'local', role: 'vendor' });

  const loadUsers = () => {
    if (!token) return;
    authFetch('/api/v1/users/', token)
      .then((r) => r.json())
      .then(setUsers)
      .catch(() => setUsers([]))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    if (!token) return;
    setLoading(true);
    loadUsers();
  }, [token]);

  async function handleAddUser(e: React.FormEvent) {
    e.preventDefault();
    setSubmitError(null);
    setSubmitSuccess(false);
    if (!token) return;
    if (!form.username.trim()) {
      setSubmitError('Username is required.');
      return;
    }
    if (form.source === 'local' && !form.password) {
      setSubmitError('Password is required for local users.');
      return;
    }
    try {
      const r = await authFetch('/api/v1/users/', token, {
        method: 'POST',
        body: JSON.stringify({
          username: form.username.trim(),
          email: form.email.trim() || undefined,
          password: form.password || undefined,
          source: form.source,
          role: form.role,
        }),
      });
      if (!r.ok) {
        const err = await r.json().catch(() => ({}));
        throw new Error(err.detail || `Request failed (${r.status})`);
      }
      setSubmitSuccess(true);
      setForm({ username: '', email: '', password: '', source: 'local', role: 'vendor' });
      loadUsers();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Failed to create user.');
    }
  }

  return (
    <div>
      <h1 style={{ margin: '0 0 24px', fontSize: 22, fontWeight: 600 }}>Users</h1>

      <div className="card">
        <h2 style={{ margin: '0 0 16px', fontSize: 16 }}>Add user</h2>
        <form onSubmit={handleAddUser} style={{ maxWidth: 400 }}>
          <div className="form-group">
            <label>Username *</label>
            <input
              value={form.username}
              onChange={(e) => setForm((f) => ({ ...f, username: e.target.value }))}
              required
              autoComplete="off"
            />
          </div>
          <div className="form-group">
            <label>Email</label>
            <input
              type="email"
              value={form.email}
              onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
              autoComplete="off"
            />
          </div>
          <div className="form-group">
            <label>Password (required for local)</label>
            <input
              type="password"
              value={form.password}
              onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))}
              autoComplete="new-password"
            />
          </div>
          <div className="form-group">
            <label>Source</label>
            <select value={form.source} onChange={(e) => setForm((f) => ({ ...f, source: e.target.value }))}>
              <option value="local">local</option>
              <option value="ad">ad</option>
            </select>
          </div>
          <div className="form-group">
            <label>Role</label>
            <select value={form.role} onChange={(e) => setForm((f) => ({ ...f, role: e.target.value }))}>
              <option value="vendor">vendor</option>
              <option value="admin">admin</option>
              <option value="auditor">auditor</option>
            </select>
          </div>
          {submitError && <p style={{ color: 'var(--danger)', marginBottom: 12 }}>{submitError}</p>}
          {submitSuccess && <p style={{ color: 'var(--success)', marginBottom: 12 }}>User created.</p>}
          <button type="submit" className="btn btn-primary">Add user</button>
        </form>
      </div>

      <div className="card">
        <h2 style={{ margin: '0 0 16px', fontSize: 16 }}>All users (admin)</h2>
        {loading ? (
          <p style={{ color: 'var(--text-muted)' }}>Loading…</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Username</th>
                  <th>Email</th>
                  <th>Source</th>
                  <th>Role</th>
                  <th>Active</th>
                </tr>
              </thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.id}>
                    <td>{u.username}</td>
                    <td>{u.email || '—'}</td>
                    <td>{u.source}</td>
                    <td><span className="badge badge-muted">{u.role}</span></td>
                    <td>{u.is_active ? <span className="badge badge-success">yes</span> : <span className="badge badge-danger">no</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
