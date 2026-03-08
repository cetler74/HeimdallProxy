import { useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { authFetch } from '../../api/auth';

type Rule = {
  id: string;
  name: string;
  event_type: string;
  enabled: boolean;
  channels: unknown[];
};

export default function Notifications() {
  const { token } = useAuth();
  const [rules, setRules] = useState<Rule[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!token) return;
    authFetch('/api/v1/notifications/rules', token)
      .then((r) => r.json())
      .then(setRules)
      .catch(() => setRules([]))
      .finally(() => setLoading(false));
  }, [token]);

  return (
    <div>
      <h1 style={{ margin: '0 0 24px', fontSize: 22, fontWeight: 600 }}>Notification rules</h1>
      <div className="card">
        <h2 style={{ margin: '0 0 16px', fontSize: 16 }}>Rules (admin)</h2>
        {loading ? (
          <p style={{ color: 'var(--text-muted)' }}>Loading…</p>
        ) : rules.length === 0 ? (
          <p style={{ color: 'var(--text-muted)' }}>No rules. Create via API.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Event type</th>
                  <th>Channels</th>
                  <th>Enabled</th>
                </tr>
              </thead>
              <tbody>
                {rules.map((r) => (
                  <tr key={r.id}>
                    <td>{r.name}</td>
                    <td>{r.event_type}</td>
                    <td>{Array.isArray(r.channels) ? r.channels.map((c: unknown) => typeof c === 'object' && c && 'type' in c ? (c as { type: string }).type : String(c)).join(', ') : '—'}</td>
                    <td>{r.enabled ? <span className="badge badge-success">yes</span> : <span className="badge badge-muted">no</span>}</td>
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
