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

type Command = {
  id: string;
  session_id: string;
  command: string;
  executed_at: string;
  risk_level: string | null;
};

export default function Audit() {
  const { token } = useAuth();
  const [sessions, setSessions] = useState<Session[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [commands, setCommands] = useState<Command[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!token) return;
    authFetch('/api/v1/sessions/?limit=100', token)
      .then((r) => r.json())
      .then(setSessions)
      .catch(() => setSessions([]))
      .finally(() => setLoading(false));
  }, [token]);

  useEffect(() => {
    if (!token || !selected) {
      setCommands([]);
      return;
    }
    authFetch(`/api/v1/sessions/${selected}/commands`, token)
      .then((r) => r.json())
      .then(setCommands)
      .catch(() => setCommands([]));
  }, [token, selected]);

  return (
    <div>
      <h1 style={{ margin: '0 0 24px', fontSize: 22, fontWeight: 600 }}>Audit</h1>
      <div className="card">
        <h2 style={{ margin: '0 0 16px', fontSize: 16 }}>Sessions</h2>
        {loading ? (
          <p style={{ color: 'var(--text-muted)' }}>Loading…</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Session ID</th>
                  <th>User ID</th>
                  <th>Asset ID</th>
                  <th>Started</th>
                  <th>Ended</th>
                  <th>Replay</th>
                </tr>
              </thead>
              <tbody>
                {sessions.map((s) => (
                  <tr
                    key={s.id}
                    onClick={() => setSelected(s.id)}
                    style={{ cursor: 'pointer', background: selected === s.id ? 'rgba(88,166,255,0.1)' : undefined }}
                  >
                    <td><code style={{ fontSize: 12 }}>{s.id.slice(0, 8)}…</code></td>
                    <td><code style={{ fontSize: 12 }}>{s.user_id.slice(0, 8)}…</code></td>
                    <td><code style={{ fontSize: 12 }}>{s.asset_id.slice(0, 8)}…</code></td>
                    <td>{new Date(s.started_at).toLocaleString()}</td>
                    <td>{s.ended_at ? new Date(s.ended_at).toLocaleString() : '—'}</td>
                    <td>{s.replay_path ? <a href={s.replay_path} target="_blank" rel="noreferrer">.cast</a> : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {selected && (
        <div className="card">
          <h2 style={{ margin: '0 0 16px', fontSize: 16 }}>Commands — {selected.slice(0, 8)}…</h2>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Time</th>
                  <th>Command</th>
                  <th>Risk</th>
                </tr>
              </thead>
              <tbody>
                {commands.map((c) => (
                  <tr key={c.id}>
                    <td>{new Date(c.executed_at).toLocaleString()}</td>
                    <td><code style={{ fontFamily: 'var(--font-mono)', fontSize: 13 }}>{c.command}</code></td>
                    <td>{c.risk_level ? <span className={`badge badge-${c.risk_level === 'high' || c.risk_level === 'critical' ? 'danger' : 'muted'}`}>{c.risk_level}</span> : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
