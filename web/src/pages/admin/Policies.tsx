import { useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { authFetch } from '../../api/auth';

type Policy = {
  id: string;
  name: string;
  user_id: string | null;
  group_id: string | null;
  asset_id: string;
  allowed_commands: string[];
  denied_commands: string[];
};

type Schedule = {
  id: string;
  policy_id: string;
  days_of_week: number[];
  start_time: string;
  end_time: string;
  timezone: string;
  enabled: boolean;
};

type User = { id: string; username: string };
type Asset = { id: string; hostname: string; ip: string; protocol: string; port: number };

const DAY_NAMES: Record<number, string> = {
  1: 'Mon',
  2: 'Tue',
  3: 'Wed',
  4: 'Thu',
  5: 'Fri',
  6: 'Sat',
  7: 'Sun',
};
/** Week order for display: Sun, Mon, Tue, Wed, Thu, Fri, Sat */
const WEEK_ORDER = [7, 1, 2, 3, 4, 5, 6];

function LocalTimeReference() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);
  const str = now.toLocaleString(undefined, { dateStyle: 'full', timeStyle: 'medium' });
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'local';
  return (
    <p style={{ color: 'var(--text-muted)', fontSize: 13, marginBottom: 16 }}>
      <strong>Your local time (reference):</strong> {str} ({tz})
    </p>
  );
}

export default function Policies() {
  const { token } = useAuth();
  const [policies, setPolicies] = useState<Policy[]>([]);
  const [schedules, setSchedules] = useState<Schedule[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [assets, setAssets] = useState<Asset[]>([]);
  const [loading, setLoading] = useState(true);
  const [policyForm, setPolicyForm] = useState({
    name: '',
    user_id: '',
    asset_id: '',
    allowed_commands: '',
    denied_commands: '',
  });
  const [policyError, setPolicyError] = useState<string | null>(null);
  const [policySuccess, setPolicySuccess] = useState(false);
  const [scheduleForm, setScheduleForm] = useState({
    policy_id: '',
    start_time: '09:00',
    end_time: '17:00',
    days_of_week: [1, 2, 3, 4, 5],
    timezone: 'UTC',
  });
  const [scheduleError, setScheduleError] = useState<string | null>(null);
  const [scheduleSuccess, setScheduleSuccess] = useState(false);

  const loadPolicies = () => {
    if (!token) return;
    authFetch('/api/v1/policies/', token).then((r) => r.json()).then(setPolicies).catch(() => setPolicies([]));
  };
  const loadSchedules = () => {
    if (!token) return;
    authFetch('/api/v1/policies/schedules', token).then((r) => r.json()).then(setSchedules).catch(() => setSchedules([]));
  };

  useEffect(() => {
    if (!token) {
      setLoading(false);
      return;
    }
    setLoading(true);
    Promise.all([
      authFetch('/api/v1/policies/', token).then((r) => r.json()),
      authFetch('/api/v1/policies/schedules', token).then((r) => r.json()),
      authFetch('/api/v1/users/', token).then((r) => r.json()),
      authFetch('/api/v1/assets/', token).then((r) => r.json()),
    ])
      .then(([p, s, u, a]) => {
        setPolicies(p);
        setSchedules(s);
        setUsers(u);
        setAssets(a);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [token]);

  function userName(id: string | null) {
    if (!id) return '—';
    const u = users.find((x) => x.id === id);
    return u ? u.username : `${id.slice(0, 8)}…`;
  }
  function assetName(id: string) {
    const a = assets.find((x) => x.id === id);
    return a ? a.hostname : `${id.slice(0, 8)}…`;
  }
  function schedulesForPolicy(policyId: string) {
    return schedules.filter((s) => s.policy_id === policyId);
  }

  function parseCommandList(s: string): string[] {
    return s
      .split(/[\n,]+/)
      .map((x) => x.trim())
      .filter((x) => x.length > 0);
  }

  async function handleAddPolicy(e: React.FormEvent) {
    e.preventDefault();
    setPolicyError(null);
    setPolicySuccess(false);
    if (!token) return;
    if (!policyForm.name.trim()) {
      setPolicyError('Policy name is required.');
      return;
    }
    if (!policyForm.user_id) {
      setPolicyError('Select a user.');
      return;
    }
    if (!policyForm.asset_id) {
      setPolicyError('Select an asset.');
      return;
    }
    try {
      const r = await authFetch('/api/v1/policies/', token, {
        method: 'POST',
        body: JSON.stringify({
          name: policyForm.name.trim(),
          user_id: policyForm.user_id,
          group_id: null,
          asset_id: policyForm.asset_id,
          allowed_commands: parseCommandList(policyForm.allowed_commands),
          denied_commands: parseCommandList(policyForm.denied_commands),
        }),
      });
      if (!r.ok) {
        const err = await r.json().catch(() => ({}));
        throw new Error(err.detail || `Request failed (${r.status})`);
      }
      setPolicySuccess(true);
      setPolicyForm({ name: '', user_id: '', asset_id: '', allowed_commands: '', denied_commands: '' });
      loadPolicies();
    } catch (err) {
      setPolicyError(err instanceof Error ? err.message : 'Failed to create policy.');
    }
  }

  function toggleDay(d: number) {
    setScheduleForm((f) => ({
      ...f,
      days_of_week: f.days_of_week.includes(d)
        ? f.days_of_week.filter((x) => x !== d)
        : [...f.days_of_week, d].sort((a, b) => a - b),
    }));
  }

  async function handleAddSchedule(e: React.FormEvent) {
    e.preventDefault();
    setScheduleError(null);
    setScheduleSuccess(false);
    if (!token) return;
    if (!scheduleForm.policy_id) {
      setScheduleError('Select a policy.');
      return;
    }
    if (scheduleForm.days_of_week.length === 0) {
      setScheduleError('Select at least one day.');
      return;
    }
    try {
      const r = await authFetch('/api/v1/policies/schedules', token, {
        method: 'POST',
        body: JSON.stringify({
          policy_id: scheduleForm.policy_id,
          start_time: scheduleForm.start_time,
          end_time: scheduleForm.end_time,
          days_of_week: scheduleForm.days_of_week,
          timezone: scheduleForm.timezone,
          enabled: true,
        }),
      });
      if (!r.ok) {
        const err = await r.json().catch(() => ({}));
        throw new Error(err.detail || `Request failed (${r.status})`);
      }
      setScheduleSuccess(true);
      loadSchedules();
    } catch (err) {
      setScheduleError(err instanceof Error ? err.message : 'Failed to create schedule.');
    }
  }

  async function handleDeletePolicy(policyId: string, policyName: string) {
    if (!token) return;
    if (!window.confirm(`Delete policy "${policyName}"? Its schedules will be removed.`)) return;
    try {
      const r = await authFetch(`/api/v1/policies/${policyId}`, token, { method: 'DELETE' });
      if (!r.ok) {
        const err = await r.json().catch(() => ({}));
        throw new Error(err.detail || `Failed to delete (${r.status})`);
      }
      loadPolicies();
      loadSchedules();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Failed to delete policy.');
    }
  }

  return (
    <div>
      <h1 style={{ margin: '0 0 24px', fontSize: 22, fontWeight: 600 }}>Access policies</h1>

      <div className="card">
        <h2 style={{ margin: '0 0 16px', fontSize: 16 }}>Add policy</h2>
        <p style={{ color: 'var(--text-muted)', marginBottom: 16 }}>
          A policy grants a user access to an asset. With no schedule, access is 24/7. You can optionally set allowed or denied commands (see below). Enforcement in the SSH proxy is planned; values are stored for audit and display.
        </p>
        <form onSubmit={handleAddPolicy} style={{ maxWidth: 480 }}>
          <div className="form-group">
            <label>Policy name *</label>
            <input
              value={policyForm.name}
              onChange={(e) => setPolicyForm((f) => ({ ...f, name: e.target.value }))}
              placeholder="e.g. Vendor A → local-vm"
              required
            />
          </div>
          <div className="form-group">
            <label>User *</label>
            <select
              value={policyForm.user_id}
              onChange={(e) => setPolicyForm((f) => ({ ...f, user_id: e.target.value }))}
              required
            >
              <option value="">— Select user —</option>
              {users.map((u) => (
                <option key={u.id} value={u.id}>{u.username}</option>
              ))}
            </select>
          </div>
          <div className="form-group">
            <label>Asset *</label>
            <select
              value={policyForm.asset_id}
              onChange={(e) => setPolicyForm((f) => ({ ...f, asset_id: e.target.value }))}
              required
            >
              <option value="">— Select asset —</option>
              {assets.map((a) => (
                <option key={a.id} value={a.id}>{a.hostname}</option>
              ))}
            </select>
          </div>
          <div className="form-group">
            <label>Allowed commands (optional)</label>
            <input
              value={policyForm.allowed_commands}
              onChange={(e) => setPolicyForm((f) => ({ ...f, allowed_commands: e.target.value }))}
              placeholder="e.g. ls, cat, tail, vim"
              title="Comma- or newline-separated. If set, only these commands may run (allowlist). Empty = no restriction."
            />
            <small style={{ color: 'var(--text-muted)', display: 'block', marginTop: 4 }}>
              Comma or newline separated. If non-empty, only these command names may run. Empty = no restriction.
            </small>
          </div>
          <div className="form-group">
            <label>Denied commands (optional)</label>
            <input
              value={policyForm.denied_commands}
              onChange={(e) => setPolicyForm((f) => ({ ...f, denied_commands: e.target.value }))}
              placeholder="e.g. rm, sudo, su, reboot"
              title="Comma- or newline-separated. These commands may not run (denylist). Empty = no restriction."
            />
            <small style={{ color: 'var(--text-muted)', display: 'block', marginTop: 4 }}>
              Comma or newline separated. These command names are forbidden. Empty = no restriction.
            </small>
          </div>
          {policyError && <p style={{ color: 'var(--danger)', marginBottom: 12 }}>{policyError}</p>}
          {policySuccess && <p style={{ color: 'var(--success)', marginBottom: 12 }}>Policy created. User can request a connection token for that asset (24/7 until you add a schedule).</p>}
          <button type="submit" className="btn btn-primary">Add policy</button>
        </form>
      </div>

      <div className="card">
        <h2 style={{ margin: '0 0 16px', fontSize: 16 }}>Add schedule (optional)</h2>
        <p style={{ color: 'var(--text-muted)', marginBottom: 16 }}>
          Restrict when a policy is active. If a policy has no schedules, it is always active. If it has schedules, access is allowed only during the configured windows (timezone-aware).
        </p>
        <form onSubmit={handleAddSchedule} style={{ maxWidth: 520 }}>
          <div className="form-group">
            <label>Policy *</label>
            <select
              value={scheduleForm.policy_id}
              onChange={(e) => setScheduleForm((f) => ({ ...f, policy_id: e.target.value }))}
            >
              <option value="">— Select policy —</option>
              {policies.map((p) => (
                <option key={p.id} value={p.id}>{p.name} ({userName(p.user_id)} → {assetName(p.asset_id)})</option>
              ))}
            </select>
          </div>
          <div className="form-group">
            <label>Days of week</label>
            <small style={{ display: 'block', color: 'var(--text-muted)', marginBottom: 8 }}>
              Select the days when access is allowed (Sun–Sat)
            </small>
            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                gap: 10,
                padding: '12px 14px',
                background: 'var(--bg)',
                borderRadius: 8,
                border: '1px solid var(--border)',
              }}
            >
              {WEEK_ORDER.map((d) => (
                <label
                  key={d}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                    cursor: 'pointer',
                    padding: '4px 8px',
                    borderRadius: 6,
                    background: scheduleForm.days_of_week.includes(d) ? 'var(--primary)' : 'transparent',
                    color: scheduleForm.days_of_week.includes(d) ? 'white' : 'inherit',
                  }}
                >
                  <input
                    type="checkbox"
                    checked={scheduleForm.days_of_week.includes(d)}
                    onChange={() => toggleDay(d)}
                    style={{ margin: 0 }}
                  />
                  {DAY_NAMES[d]}
                </label>
              ))}
            </div>
          </div>
          <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
            <div className="form-group">
              <label>Start time</label>
              <input
                type="time"
                value={scheduleForm.start_time}
                onChange={(e) => setScheduleForm((f) => ({ ...f, start_time: e.target.value }))}
              />
            </div>
            <div className="form-group">
              <label>End time</label>
              <input
                type="time"
                value={scheduleForm.end_time}
                onChange={(e) => setScheduleForm((f) => ({ ...f, end_time: e.target.value }))}
              />
            </div>
            <div className="form-group">
              <label>Timezone</label>
              <input
                value={scheduleForm.timezone}
                onChange={(e) => setScheduleForm((f) => ({ ...f, timezone: e.target.value }))}
                placeholder="UTC"
              />
            </div>
          </div>
          <LocalTimeReference />
          {scheduleError && <p style={{ color: 'var(--danger)', marginBottom: 12 }}>{scheduleError}</p>}
          {scheduleSuccess && <p style={{ color: 'var(--success)', marginBottom: 12 }}>Schedule created.</p>}
          <button type="submit" className="btn btn-primary">Add schedule</button>
        </form>
      </div>

      <div className="card">
        <h2 style={{ margin: '0 0 16px', fontSize: 16 }}>Policies</h2>
        {loading ? (
          <p style={{ color: 'var(--text-muted)' }}>Loading…</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Name</th>
                  <th>User</th>
                  <th>Asset</th>
                  <th>Schedule</th>
                  <th>Allowed / Denied commands</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {policies.map((p) => {
                  const scheds = schedulesForPolicy(p.id);
                  const scheduleText = scheds.length === 0
                    ? '24/7'
                    : scheds.map((s) => `${s.start_time}–${s.end_time} ${(s.days_of_week || []).map((d) => DAY_NAMES[d] ?? '?').join(', ')} ${s.timezone}`).join('; ');
                  return (
                    <tr key={p.id}>
                      <td>{p.name}</td>
                      <td>{userName(p.user_id)}</td>
                      <td>{assetName(p.asset_id)}</td>
                      <td style={{ fontSize: 12 }}>{scheduleText}</td>
                      <td>{(p.allowed_commands?.length || 0) > 0 ? p.allowed_commands.join(', ') : '—'} / {(p.denied_commands?.length || 0) > 0 ? p.denied_commands.join(', ') : '—'}</td>
                      <td>
                        <button
                          type="button"
                          className="btn"
                          style={{ background: 'var(--danger)', color: 'white', border: 'none', padding: '6px 12px', borderRadius: 6, cursor: 'pointer', fontSize: 13 }}
                          onClick={() => handleDeletePolicy(p.id, p.name)}
                          title="Delete this policy"
                        >
                          Delete
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
