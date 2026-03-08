import { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { authFetch, getConnectionToken } from '../api/auth';

function LocalTimeReference() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);
  const str = now.toLocaleString(undefined, { dateStyle: 'full', timeStyle: 'medium' });
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'local';
  return (
    <p style={{ color: 'var(--text-muted)', fontSize: 13, marginBottom: 8 }}>
      <strong>Your local time (reference):</strong> {str} ({tz})
    </p>
  );
}

type Asset = {
  id: string;
  hostname: string;
  ip: string;
  protocol: string;
  port: number;
  is_active: boolean;
  can_request_token?: boolean;
  token_availability_message?: string;
};

export default function Assets() {
  const { token, user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const [assets, setAssets] = useState<Asset[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tokenFor, setTokenFor] = useState<Asset | null>(null);
  const [connectionToken, setConnectionToken] = useState<string | null>(null);
  const [copyOk, setCopyOk] = useState(false);
  const [assetForm, setAssetForm] = useState({ hostname: '', ip: '', protocol: 'ssh', port: 22 });
  const [assetError, setAssetError] = useState<string | null>(null);
  const [assetSuccess, setAssetSuccess] = useState(false);
  const [accountFor, setAccountFor] = useState<Asset | null>(null);
  const [accountForm, setAccountForm] = useState({ username: 'root', password: '' });
  const [accountError, setAccountError] = useState<string | null>(null);
  const [accountSuccess, setAccountSuccess] = useState(false);

  const loadAssets = () => {
    if (!token) return;
    setError(null);
    authFetch('/api/v1/assets/', token)
      .then((r) => {
        if (!r.ok) throw new Error(r.status === 401 ? 'Please log in again.' : `Failed to load assets (${r.status})`);
        return r.json();
      })
      .then((data) => setAssets(Array.isArray(data) ? data : []))
      .catch((err) => {
        setAssets([]);
        setError(err instanceof Error ? err.message : 'Failed to load assets.');
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    if (!token) {
      setLoading(false);
      return;
    }
    setLoading(true);
    loadAssets();
  }, [token]);

  async function handleAddAsset(e: React.FormEvent) {
    e.preventDefault();
    setAssetError(null);
    setAssetSuccess(false);
    if (!token) return;
    if (!assetForm.hostname.trim() || !assetForm.ip.trim()) {
      setAssetError('Hostname and IP are required.');
      return;
    }
    try {
      const r = await authFetch('/api/v1/assets/', token, {
        method: 'POST',
        body: JSON.stringify({
          hostname: assetForm.hostname.trim(),
          ip: assetForm.ip.trim(),
          protocol: assetForm.protocol,
          port: Number(assetForm.port) || 22,
        }),
      });
      if (!r.ok) {
        const err = await r.json().catch(() => ({}));
        throw new Error(err.detail || `Request failed (${r.status})`);
      }
      setAssetSuccess(true);
      setAssetForm({ hostname: '', ip: '', protocol: 'ssh', port: 22 });
      loadAssets();
    } catch (err) {
      setAssetError(err instanceof Error ? err.message : 'Failed to create asset.');
    }
  }

  async function requestToken(asset: Asset) {
    if (!token) return;
    setTokenFor(asset);
    setConnectionToken(null);
    try {
      const res = await getConnectionToken(asset.id, token);
      setConnectionToken(res.connection_token);
    } catch {
      setConnectionToken('(access denied or outside schedule)');
    }
  }

  function copyToken() {
    if (connectionToken && connectionToken.startsWith('ey')) {
      navigator.clipboard.writeText(connectionToken);
      setCopyOk(true);
      setTimeout(() => setCopyOk(false), 2000);
    }
  }

  async function handleSetAccount(e: React.FormEvent) {
    e.preventDefault();
    if (!token || !accountFor) return;
    setAccountError(null);
    setAccountSuccess(false);
    try {
      const r = await authFetch(`/api/v1/assets/${accountFor.id}/account`, token, {
        method: 'PUT',
        body: JSON.stringify({ username: accountForm.username.trim() || 'root', password: accountForm.password || undefined }),
      });
      if (!r.ok) {
        const err = await r.json().catch(() => ({}));
        throw new Error(err.detail || `Request failed (${r.status})`);
      }
      const body = await r.json().catch(() => ({}));
      const savedUsername = (body as { username?: string }).username ?? (accountForm.username.trim() || 'root');
      setAccountSuccess(true);
      setAccountForm({ username: savedUsername, password: '' });
      setTimeout(() => { setAccountFor(null); setAccountSuccess(false); }, 3000);
    } catch (err) {
      setAccountError(err instanceof Error ? err.message : 'Failed to set account.');
    }
  }

  function openAccountForm(asset: Asset) {
    setAccountFor(asset);
    setAccountForm({ username: 'root', password: '' });
    setAccountError(null);
    setAccountSuccess(false);
  }

  return (
    <div>
      <h1 style={{ margin: '0 0 24px', fontSize: 22, fontWeight: 600 }}>Assets</h1>

      {isAdmin && (
        <div className="card">
          <h2 style={{ margin: '0 0 16px', fontSize: 16 }}>Add asset</h2>
          <form onSubmit={handleAddAsset} style={{ maxWidth: 400 }}>
            <div className="form-group">
              <label>Hostname *</label>
              <input
                value={assetForm.hostname}
                onChange={(e) => setAssetForm((f) => ({ ...f, hostname: e.target.value }))}
                placeholder="e.g. linux-vm-01"
                required
              />
            </div>
            <div className="form-group">
              <label>IP address *</label>
              <input
                value={assetForm.ip}
                onChange={(e) => setAssetForm((f) => ({ ...f, ip: e.target.value }))}
                placeholder="e.g. 192.168.1.10"
                required
              />
            </div>
            <div className="form-group">
              <label>Protocol</label>
              <select value={assetForm.protocol} onChange={(e) => setAssetForm((f) => ({ ...f, protocol: e.target.value }))}>
                <option value="ssh">ssh</option>
                <option value="rdp">rdp</option>
              </select>
            </div>
            <div className="form-group">
              <label>Port</label>
              <input
                type="number"
                value={assetForm.port}
                onChange={(e) => setAssetForm((f) => ({ ...f, port: Number(e.target.value) || 22 }))}
                min={1}
                max={65535}
              />
            </div>
            {assetError && <p style={{ color: 'var(--danger)', marginBottom: 12 }}>{assetError}</p>}
            {assetSuccess && <p style={{ color: 'var(--success)', marginBottom: 12 }}>Asset created.</p>}
            <button type="submit" className="btn btn-primary">Add asset</button>
          </form>
        </div>
      )}

      <div className="card">
        <h2 style={{ margin: '0 0 16px', fontSize: 16 }}>Allowed assets</h2>
        <p style={{ color: 'var(--text-muted)', marginBottom: 16 }}>
          Request a connection token to SSH via the bastion. Use username <code>heimdall</code> and paste the token as password.
        </p>
        {loading ? (
          <p style={{ color: 'var(--text-muted)' }}>Loading…</p>
        ) : error ? (
          <p style={{ color: 'var(--danger)' }}>{error}</p>
        ) : assets.length === 0 ? (
          <p style={{ color: 'var(--text-muted)' }}>
            No assets yet. When an admin adds assets and grants you access via a policy, they will appear here. You can then request a connection token to SSH through the bastion.
          </p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Hostname</th>
                  <th>IP</th>
                  <th>Port</th>
                  <th>Protocol</th>
                  <th>Action</th>
                  {isAdmin && <th>Target account</th>}
                </tr>
              </thead>
              <tbody>
                {assets.map((a) => (
                  <tr key={a.id}>
                    <td>{a.hostname}</td>
                    <td>{a.ip}</td>
                    <td>{a.port}</td>
                    <td>{a.protocol}</td>
                    <td>
                      <div>
                        <button
                          type="button"
                          className="btn btn-primary"
                          onClick={() => requestToken(a)}
                          disabled={a.can_request_token === false}
                          title={a.can_request_token === false ? (a.token_availability_message || 'Outside schedule') : undefined}
                        >
                          Get connection token
                        </button>
                        {a.can_request_token === false && a.token_availability_message && (
                          <p style={{ margin: '6px 0 0', fontSize: 12, color: 'var(--text-muted)' }}>
                            {a.token_availability_message}
                          </p>
                        )}
                      </div>
                    </td>
                    {isAdmin && (
                      <td>
                        <button type="button" className="btn" onClick={() => openAccountForm(a)}>
                          Set username / password
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {isAdmin && accountFor && (
        <div className="card">
          <h2 style={{ margin: '0 0 16px', fontSize: 16 }}>Target account — {accountFor.hostname}</h2>
          <p style={{ color: 'var(--text-muted)', marginBottom: 16 }}>
            SSH username and password the proxy uses to connect to this asset.
          </p>
          <form onSubmit={handleSetAccount} style={{ maxWidth: 360 }}>
            <div className="form-group">
              <label>Username</label>
              <input
                value={accountForm.username}
                onChange={(e) => setAccountForm((f) => ({ ...f, username: e.target.value }))}
                placeholder="root"
              />
            </div>
            <div className="form-group">
              <label>Password</label>
              <input
                type="password"
                value={accountForm.password}
                onChange={(e) => setAccountForm((f) => ({ ...f, password: e.target.value }))}
                placeholder="Target SSH password"
                autoComplete="new-password"
              />
            </div>
            {accountError && <p style={{ color: 'var(--danger)', marginBottom: 12 }}>{accountError}</p>}
            {accountSuccess && <p style={{ color: 'var(--success)', marginBottom: 12 }}>Saved. The proxy will use username <strong>{accountForm.username || 'root'}</strong> when connecting to {accountFor.hostname}. Get a new connection token after saving.</p>}
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="submit" className="btn btn-primary">Save</button>
              <button type="button" className="btn" onClick={() => { setAccountFor(null); setAccountError(null); setAccountSuccess(false); }}>Cancel</button>
            </div>
          </form>
        </div>
      )}

      {tokenFor && connectionToken && (
        <div className="card">
          <h2 style={{ margin: '0 0 16px', fontSize: 16 }}>Connection token — {tokenFor.hostname}</h2>
          <LocalTimeReference />
          {connectionToken.startsWith('ey') ? (
            <>
              <p style={{ color: 'var(--text-muted)', marginBottom: 8 }}>
                <strong>How to connect to {tokenFor.hostname}:</strong> You run <em>one</em> SSH command to the bastion. The bastion validates your token and connects you straight to the asset — you get the asset’s shell directly (no second SSH command).
              </p>
              <p style={{ color: 'var(--text-muted)', marginBottom: 4 }}>
                1. Run: <code>ssh -p 2222 heimdall@&lt;bastion-host&gt;</code><br />
                <small style={{ opacity: 0.9 }}>Replace <code>&lt;bastion-host&gt;</code> with the hostname or IP where the HeimdallProxy SSH proxy is running (e.g. <code>localhost</code> for local dev, or your server’s hostname).</small>
              </p>
              <p style={{ color: 'var(--text-muted)', marginBottom: 8 }}>
                2. When prompted for password, paste the token below.
              </p>
              <pre style={{ background: 'var(--bg)', padding: 12, borderRadius: 8, overflow: 'auto', fontSize: 12 }}>{connectionToken}</pre>
              <button type="button" className="btn btn-primary" onClick={copyToken} style={{ marginTop: 8 }}>
                {copyOk ? 'Copied!' : 'Copy token'}
              </button>
            </>
          ) : (
            <p style={{ color: 'var(--danger)' }}>{connectionToken}</p>
          )}
        </div>
      )}
    </div>
  );
}
