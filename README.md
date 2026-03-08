# HeimdallProxy

Bastion host and PAM-style gateway for vendor/third-party SSH (and optional RDP) access to Telcom systems, with session recording, command audit, AD/local login, scheduled access, and notification dashboards.

## How to run the application

**Prerequisites:** PostgreSQL running, Node.js (for web), Python 3.9+ (for API). Optional: Go 1.21+ for the SSH proxy.

### Step 1: Database (one-time)

Create the database and tables:

```bash
cd /path/to/HeimdallProxy
psql -U postgres -f migrations/00_create_database.sql
psql -U postgres -d heimdallproxy_db -f migrations/01_schema.sql
psql -U postgres -d heimdallproxy_db -f migrations/02_asset_account_password.sql
```

If Postgres uses a password or different user, adjust the `psql` connection (e.g. set `PGPASSWORD` or use `postgresql://user:pass@host:5432` in the next step).

### Step 2: API

```bash
cd api
# Create .env if you don't have one (edit DATABASE_URL if needed)
cp ../config/env.example .env
# Install dependencies (use python3 -m pip if pip is not in PATH)
python3 -m pip install -r requirements.txt

# Create the initial admin user (username: admin, password: ChangeMe)
# Run from the api directory so .env is loaded:
cd api
HEIMDALL_ADMIN_USER=admin HEIMDALL_ADMIN_PASSWORD=ChangeMe python3 ../scripts/seed_admin.py

# Start the API (leave this terminal open)
python3 -m uvicorn heimdall.main:app --host 0.0.0.0 --port 8000
```

The API will be at **http://localhost:8000** (docs: http://localhost:8000/docs).

### Step 3: Web app

Open a **new terminal**:

```bash
cd /path/to/HeimdallProxy/web
npm install
npm run dev
```

Open **http://localhost:3000** in your browser. Log in with **admin** / **ChangeMe**.

### Step 4: SSH proxy (optional)

Requires **Go 1.21+** on the machine where you run the proxy. If you don’t have Go:

- **macOS (Homebrew):** `brew install go`
- **Or** download an installer from [go.dev/dl](https://go.dev/dl/)

**Do all assets need the same target password?** No. You can either use one fallback for every target via `HEIMDALL_TARGET_PASSWORD`, or (recommended for multiple assets) set a **different password per asset** in the API so the proxy gets the right credential for each target (see "One proxy, many targets" below).

When you need bastion SSH, in another terminal:

```bash
cd /path/to/HeimdallProxy/proxy
go build -o heimdall-ssh .
export HEIMDALL_API_URL=http://localhost:8000
export HEIMDALL_REPLAY_DIR=./replays
# Password of the TARGET asset (e.g. local-vm), not the connection token.
# The proxy uses this to SSH from the bastion into the target machine on your behalf.
# You can omit this if every asset has its own password set (see "One proxy, many targets" below).
export HEIMDALL_TARGET_PASSWORD=password-for-root-on-local-vm
./heimdall-ssh
```

**One proxy, many targets:** You do *not* need a separate proxy per target. Set a password **per asset** so one proxy can connect to many different SSH servers:

1. **Run migration** `02_asset_account_password.sql` (adds `asset_accounts.password`).
2. **Per asset:** Either when creating the asset (API accepts optional `account_username` and `account_password`), or for existing assets call `PUT /api/v1/assets/{asset_id}/account` with `{"username": "root", "password": "that-asset-password"}`. The API returns this password to the proxy when you use a connection token for that asset.
3. **Fallback:** If an asset has no account/password set, the proxy uses `HEIMDALL_TARGET_PASSWORD` for that connection. So you can still use one env var for all targets that share the same password, or set per-asset and leave the env unset.

Then connect with: `ssh -p 2222 heimdall@localhost` and use the **connection token** (from the Assets page) as the password — not `HEIMDALL_TARGET_PASSWORD`.

### How the admin (or any user) accesses an asset (e.g. local-vm)

**Two different passwords:**

| What | Who uses it | Meaning |
|------|-------------|---------|
| **Connection token** | You (the user) | You paste this when SSH asks for password to the **bastion** (`ssh -p 2222 heimdall@localhost`). You get it from the web app (Assets → Get connection token). |
| **HEIMDALL_TARGET_PASSWORD** (optional) | The proxy (bastion) | Fallback: the real SSH password of target machines when an asset has no per-asset password set. You can set **per-asset** passwords instead (see "One proxy, many targets" above) and leave this unset. |

1. **In the web app:** Log in → go to **Assets** → click **Get connection token** for the asset (e.g. local-vm). Copy the token.
2. **From your terminal:** Run one SSH command to the **bastion**: `ssh -p 2222 heimdall@localhost` (or your bastion hostname).
3. **When prompted for password:** Paste the **connection token** (the long string from the web app). Do *not* use your web login password or `HEIMDALL_TARGET_PASSWORD`.
4. **What happens:** The proxy validates the token, then uses the **per-asset password** (from the API) or `HEIMDALL_TARGET_PASSWORD` to SSH into the target (e.g. local-vm) and streams that shell to you.

The bastion hostname is simply the host where you started `heimdall-ssh` (e.g. `localhost` for local dev, or your server’s DNS name or IP in production).

**If you get `Connection refused` on port 2222:** the SSH proxy is not running. Open a terminal, go to the proxy directory, and start it (Step 4 above). Leave that terminal open while you use `ssh -p 2222 heimdall@localhost`.

**If you get `WARNING: REMOTE HOST IDENTIFICATION HAS CHANGED`:** Do this **once** (or whenever you delete the proxy’s host key file): run `ssh-keygen -R "[localhost]:2222"`, then `ssh -p 2222 heimdall@localhost` again and type `yes` when asked to accept the host key. The proxy now **persists** its host key (by default in the same directory as the replay dir, file `host_key`), so after you accept it once, restarts will not change the key and you won’t see this warning again. To use a different directory for the key, set `HEIMDALL_HOST_KEY_DIR`.

### Separate audits when two web users use the same asset

If two different web users (e.g. admin and vendor) both get a connection token for the same asset (e.g. local-vm), they both connect to local-vm using the **same target account** (e.g. root). So:

| Where | What is recorded |
|-------|-------------------|
| **HeimdallProxy (sessions, Audit page, replays)** | **Separate per web user.** Each session has `user_id` (the web portal user). Commands are stored in `session_commands` linked to that session. So you see "admin ran these commands" and "vendor ran these commands" in the Audit view, and each session has its own replay (`.cast`) and command list. You do **not** mix up who did what in our system. |
| **On the target (local-vm)** | **One account only.** The target OS (e.g. Linux) sees a single user (e.g. root). So `last`, `wtmp`, `auth.log`, `.bash_history` on local-vm all show that one user. The target **cannot** tell which web user ran which command from its own logs. |

So: **audit inside HeimdallProxy is per web user**; **audit on the target machine is per target account** (one account for all web users hitting that asset). To get per-web-user identity **on the target** as well, you would create separate OS users on the target (e.g. `heimdall_alice`, `heimdall_bob`) and map each web user to a different target account; that would require a "per (asset, web user) credential" feature (e.g. asset_accounts per user or a mapping table), which can be added later if needed.

---

## Structure

- **api/** – FastAPI core API (auth, assets, policies, sessions, notifications, proxy endpoints)
- **proxy/** – Go SSH proxy (token validation, target connect, Asciicast recording)
- **web/** – React dashboard (login, audit, alerts, admin UI)
- **migrations/** – Postgres schema for `heimdallproxy_db`
- **config/** – Example env

## Quick start (summary)

Same as above: (1) run migrations (including `02_asset_account_password.sql` for per-asset credentials), (2) start API and seed admin, (3) start web, (4) optionally start proxy.

## Features

- **Bastion SSH**: All SSH flows through the proxy; connection token from API; session recorded as `.cast`.
- **Auth**: Local users + optional LDAP/AD; JWT and short-lived connection tokens.
- **Access policies & schedules**: Time windows and policy checks before granting connection token.
- **Command allow/deny (policy)**: Each policy can list **allowed commands** and **denied commands** (e.g. `ls`, `cat`, `vim` or `rm`, `sudo`, `su`). Enter as comma- or newline-separated in the Add policy form. **Semantics:** If **allowed** is non-empty, only those command names may run (allowlist). If **denied** is non-empty, those command names may not run (denylist). Empty = no restriction. Matching is by program name (first token of the command line). Values are stored now; SSH proxy enforcement is planned.
- **Audit**: Sessions and session_commands in Postgres; replay path stored per session.
- **Notifications**: Rules for session_started, session_ended, etc.; email and webhook delivery.
- **RDP**: Phase 5 placeholder; deferred.

## License

Proprietary / as per your project.
