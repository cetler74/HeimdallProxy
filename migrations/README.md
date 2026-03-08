# HeimdallProxy Migrations

Apply in order:

1. **Create database** (as superuser):
   ```bash
   psql -U postgres -f migrations/00_create_database.sql
   ```

2. **Apply schema**:
   ```bash
   psql -U postgres -d heimdallproxy_db -f migrations/01_schema.sql
   ```

Environment variable `DATABASE_URL` should point to `heimdallproxy_db` for the API (e.g. `postgresql://user:pass@host:5432/heimdallproxy_db`).
