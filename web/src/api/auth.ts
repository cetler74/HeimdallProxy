const API_BASE = '';

/** Called when any authFetch gets 401 (expired/invalid token). Set by AuthProvider to logout and force redirect to login. */
let onUnauthorized: (() => void) | null = null;
export function setOnUnauthorized(handler: (() => void) | null) {
  onUnauthorized = handler;
}

export async function login(username: string, password: string): Promise<{ access_token: string; expires_in: number }> {
  const r = await fetch(`${API_BASE}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  if (!r.ok) {
    const e = await r.json().catch(() => ({}));
    throw new Error(e.detail || 'Login failed');
  }
  return r.json();
}

export async function getConnectionToken(assetId: string, token: string): Promise<{
  connection_token: string;
  expires_in: number;
  asset_hostname: string;
  asset_ip: string;
  asset_port: number;
}> {
  const r = await fetch(`${API_BASE}/api/v1/auth/connection-token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ asset_id: assetId }),
  });
  if (!r.ok) {
    const e = await r.json().catch(() => ({}));
    throw new Error(e.detail || 'Failed to get connection token');
  }
  return r.json();
}

export function authFetch(path: string, token: string, init?: RequestInit): Promise<Response> {
  return fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      ...(init?.headers as object),
    },
  }).then((r) => {
    if (r.status === 401 && onUnauthorized) onUnauthorized();
    return r;
  });
}
