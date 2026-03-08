import { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { authFetch } from '../api/auth';

type LogEntry = {
  id: string;
  rule_id: string | null;
  event_type: string;
  channel: string;
  sent_at: string;
  status: string;
};

type AuditEntry = {
  id: string;
  action: string;
  resource_type: string | null;
  resource_id: string | null;
  details: Record<string, unknown>;
  actor_username: string | null;
  ip: string | null;
  created_at: string;
};

export default function Alerts() {
  const { token } = useAuth();
  const [log, setLog] = useState<LogEntry[]>([]);
  const [auditLog, setAuditLog] = useState<AuditEntry[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!token) return;
    Promise.all([
      authFetch('/api/v1/notifications/log?limit=100', token).then((r) => r.json()),
      authFetch('/api/v1/notifications/audit-log?limit=100', token).then((r) => r.json()).catch(() => []),
    ])
      .then(([logData, auditData]) => {
        setLog(logData);
        setAuditLog(Array.isArray(auditData) ? auditData : []);
      })
      .catch(() => { setLog([]); setAuditLog([]); })
      .finally(() => setLoading(false));
  }, [token]);

  return (
    <div>
      <h1 style={{ margin: '0 0 24px', fontSize: 22, fontWeight: 600 }}>Alerts</h1>

      <div className="card" style={{ marginBottom: 24 }}>
        <h2 style={{ margin: '0 0 16px', fontSize: 16 }}>Recent security events</h2>
        {loading ? (
          <p style={{ color: 'var(--text-muted)' }}>Loading…</p>
        ) : auditLog.length === 0 ? (
          <p style={{ color: 'var(--text-muted)' }}>No security events yet. Failed connection token attempts will appear here.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Time</th>
                  <th>Action</th>
                  <th>User</th>
                  <th>Resource</th>
                  <th>Details</th>
                  <th>IP</th>
                </tr>
              </thead>
              <tbody>
                {auditLog.map((e) => (
                  <tr key={e.id}>
                    <td>{new Date(e.created_at).toLocaleString()}</td>
                    <td><span className="badge badge-danger">{e.action}</span></td>
                    <td>{e.actor_username ?? '—'}</td>
                    <td>{e.resource_type && e.resource_id ? `${e.resource_type}:${e.resource_id.slice(0, 8)}…` : '—'}</td>
                    <td>{typeof e.details?.reason === 'string' ? e.details.reason : (Object.keys(e.details || {}).length ? JSON.stringify(e.details) : '—')}</td>
                    <td>{e.ip ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="card">
        <h2 style={{ margin: '0 0 16px', fontSize: 16 }}>Notification log</h2>
        {loading ? (
          <p style={{ color: 'var(--text-muted)' }}>Loading…</p>
        ) : log.length === 0 ? (
          <p style={{ color: 'var(--text-muted)' }}>No notifications yet.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Time</th>
                  <th>Event</th>
                  <th>Channel</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {log.map((e) => (
                  <tr key={e.id}>
                    <td>{new Date(e.sent_at).toLocaleString()}</td>
                    <td>{e.event_type}</td>
                    <td>{e.channel}</td>
                    <td><span className={`badge badge-${e.status === 'sent' ? 'success' : 'danger'}`}>{e.status}</span></td>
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
