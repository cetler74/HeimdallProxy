# RDP Proxy (Phase 5 – Delayed)

RDP support is deferred. All early effort is on SSH, audit, and dashboards.

When implemented:

- Add an RDP proxy component (e.g. Go or integrate an existing RDP proxy library).
- Reuse the same API: connection token validation, session start/end, session_commands for input audit.
- Replay format for RDP is TBD (e.g. binary or existing RDP replay format).
- Reuse `sessions` and `session_commands` tables; `protocol` is already `ssh` | `rdp`.
