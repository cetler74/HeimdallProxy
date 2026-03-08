import { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { authFetch } from '../api/auth';

type Session = {
  id: string;
  user_id: string;
  asset_id: string;
  protocol: string;
  started_at: string;
  ended_at: string | null;
  replay_path: string | null;
  client_ip: string | null;
};

export default function Dashboard() {
  const { token } = useAuth();
  const [sessions, setSessions] = useState<Session[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!token) return;
    authFetch('/api/v1/sessions/?active_only=true&limit=20', token)
      .then((r) => r.json())
      .then(setSessions)
      .catch(() => setSessions([]))
      .finally(() => setLoading(false));
  }, [token]);

  const active = sessions.filter((s) => !s.ended_at);

  return (
    <div>
      <h1 style={{ margin: '0 0 24px', fontSize: 22, fontWeight: 600 }}>Dashboard</h1>
      <div className="card">
        <h2 style={{ margin: '0 0 16px', fontSize: 16 }}>Active sessions</h2>
        {loading ? (
          <p style={{ color: 'var(--text-muted)' }}>Loading…</p>
        ) : active.length === 0 ? (
          <p style={{ color: 'var(--text-muted)' }}>No active sessions.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Session ID</th>
                  <th>Asset</th>
                  <th>Started</th>
                  <th>Client IP</th>
                </tr>
              </thead>
              <tbody>
                {active.map((s) => (
                  <tr key={s.id}>
                    <td><code style={{ fontSize: 12 }}>{s.id.slice(0, 8)}…</code></td>
                    <td>{s.asset_id.slice(0, 8)}…</td>
                    <td>{new Date(s.started_at).toLocaleString()}</td>
                    <td>{s.client_ip || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <div className="card">
        <h2 style={{ margin: '0 0 16px', fontSize: 16 }}>Recent sessions</h2>
        {loading ? null : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Session ID</th>
                  <th>Started</th>
                  <th>Ended</th>
                  <th>Replay</th>
                </tr>
              </thead>
              <tbody>
                {sessions.slice(0, 10).map((s) => (
                  <tr key={s.id}>
                    <td><code style={{ fontSize: 12 }}>{s.id.slice(0, 8)}…</code></td>
                    <td>{new Date(s.started_at).toLocaleString()}</td>
                    <td>{s.ended_at ? new Date(s.ended_at).toLocaleString() : '—'}</td>
                    <td>{s.replay_path ? <a href={`/api/replay/${s.id}`} target="_blank" rel="noreferrer">View</a> : '—'}</td>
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
