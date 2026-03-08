-- Per-asset account password so one proxy can connect to many targets with different credentials.
-- Optional: when set, the API returns it to the proxy for this asset; otherwise proxy uses HEIMDALL_TARGET_PASSWORD.
-- For production, prefer credential_ref (vault) and resolve in API instead of storing plaintext here.
ALTER TABLE asset_accounts ADD COLUMN IF NOT EXISTS password TEXT;
