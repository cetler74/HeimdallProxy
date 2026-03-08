# HeimdallProxy SSH Proxy

Go SSH bastion that validates connection tokens via the API, connects to target assets, and records sessions in Asciicast (`.cast`) format.

## Build

Requires Go 1.21+:

```bash
go mod tidy
go build -o heimdall-ssh .
```

## Run

```bash
export HEIMDALL_API_URL=http://localhost:8000
export HEIMDALL_REPLAY_DIR=./replays
export HEIMDALL_TARGET_PASSWORD=secret   # optional; target SSH password for asset account
./heimdall-ssh
```

Listens on `:2222` by default. Override with `HEIMDALL_LISTEN=:22`.

## User flow

1. User logs in to the Web App and obtains a **connection token** for an asset (POST `/api/v1/auth/connection-token` with `asset_id`).
2. User runs: `ssh -p 2222 heimdall@bastion-host` and when prompted for password, pastes the **connection token**.
3. Proxy validates the token with the API, starts a session, connects to the target asset, and records the PTY to a `.cast` file.
4. On disconnect, proxy ends the session and sends the replay path to the API.

## Session recording

- PTY output and input are written in [Asciicast v2](https://github.com/asciinema/asciinema/blob/master/doc/asciicast-v2.md) format to `REPLAY_DIR/<session_id>.cast`.
- The API stores `replay_path` in the `sessions` table for replay in the dashboard.
