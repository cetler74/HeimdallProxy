-- HeimdallProxy Schema (heimdallproxy_db)
-- Run after connecting to heimdallproxy_db.
-- Usage: psql -U postgres -d heimdallproxy_db -f 01_schema.sql

-- Identity and auth
CREATE TABLE users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  username VARCHAR(255) NOT NULL UNIQUE,
  email VARCHAR(255),
  source VARCHAR(32) NOT NULL DEFAULT 'local' CHECK (source IN ('local', 'ad')),
  ad_dn TEXT,
  role VARCHAR(64) NOT NULL DEFAULT 'vendor' CHECK (role IN ('admin', 'vendor', 'auditor')),
  password_hash VARCHAR(255),
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_users_username ON users(username);
CREATE INDEX idx_users_source ON users(source);
CREATE INDEX idx_users_is_active ON users(is_active);

CREATE TABLE user_groups (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(255) NOT NULL,
  source VARCHAR(32) NOT NULL DEFAULT 'local' CHECK (source IN ('local', 'ad')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE user_group_members (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  group_id UUID NOT NULL REFERENCES user_groups(id) ON DELETE CASCADE,
  PRIMARY KEY (user_id, group_id)
);

-- Assets and access
CREATE TABLE assets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  hostname VARCHAR(255) NOT NULL,
  ip INET NOT NULL,
  protocol VARCHAR(16) NOT NULL DEFAULT 'ssh' CHECK (protocol IN ('ssh', 'rdp')),
  port INTEGER NOT NULL DEFAULT 22,
  labels JSONB DEFAULT '{}',
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_assets_protocol ON assets(protocol);
CREATE INDEX idx_assets_is_active ON assets(is_active);

CREATE TABLE asset_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  asset_id UUID NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
  account_type VARCHAR(32) NOT NULL DEFAULT 'system' CHECK (account_type IN ('system', 'vault')),
  username VARCHAR(255) NOT NULL,
  credential_ref TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_asset_accounts_asset_id ON asset_accounts(asset_id);

CREATE TABLE access_policies (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(255) NOT NULL,
  user_id UUID REFERENCES users(id) ON DELETE CASCADE,
  group_id UUID REFERENCES user_groups(id) ON DELETE CASCADE,
  asset_id UUID REFERENCES assets(id) ON DELETE CASCADE,
  allowed_commands JSONB DEFAULT '[]',
  denied_commands JSONB DEFAULT '[]',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT access_policy_principal CHECK (
    (user_id IS NOT NULL AND group_id IS NULL) OR (user_id IS NULL AND group_id IS NOT NULL)
  ),
  CONSTRAINT access_policy_asset CHECK (asset_id IS NOT NULL)
);

CREATE INDEX idx_access_policies_user ON access_policies(user_id);
CREATE INDEX idx_access_policies_group ON access_policies(group_id);
CREATE INDEX idx_access_policies_asset ON access_policies(asset_id);

CREATE TABLE access_schedules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  policy_id UUID NOT NULL REFERENCES access_policies(id) ON DELETE CASCADE,
  days_of_week INTEGER[] NOT NULL DEFAULT '{1,2,3,4,5,6,7}',
  start_time TIME NOT NULL,
  end_time TIME NOT NULL,
  timezone VARCHAR(64) NOT NULL DEFAULT 'UTC',
  enabled BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_access_schedules_policy ON access_schedules(policy_id);

-- Sessions and audit
CREATE TABLE sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE SET NULL,
  asset_id UUID NOT NULL REFERENCES assets(id) ON DELETE SET NULL,
  account_id UUID REFERENCES asset_accounts(id) ON DELETE SET NULL,
  protocol VARCHAR(16) NOT NULL DEFAULT 'ssh',
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ended_at TIMESTAMPTZ,
  replay_path TEXT,
  exit_status INTEGER,
  client_ip INET
);

CREATE INDEX idx_sessions_user ON sessions(user_id);
CREATE INDEX idx_sessions_asset ON sessions(asset_id);
CREATE INDEX idx_sessions_started ON sessions(started_at);
CREATE INDEX idx_sessions_ended ON sessions(ended_at);

CREATE TABLE session_commands (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id UUID NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  command TEXT NOT NULL,
  executed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  risk_level VARCHAR(32) CHECK (risk_level IN ('low', 'medium', 'high', 'critical'))
);

CREATE INDEX idx_session_commands_session ON session_commands(session_id);
CREATE INDEX idx_session_commands_executed ON session_commands(executed_at);
CREATE INDEX idx_session_commands_risk ON session_commands(risk_level);

CREATE TABLE audit_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id UUID REFERENCES users(id) ON DELETE SET NULL,
  action VARCHAR(128) NOT NULL,
  resource_type VARCHAR(64),
  resource_id UUID,
  details JSONB DEFAULT '{}',
  ip INET,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_audit_log_actor ON audit_log(actor_id);
CREATE INDEX idx_audit_log_created ON audit_log(created_at);
CREATE INDEX idx_audit_log_resource ON audit_log(resource_type, resource_id);

-- Notifications and alerts
CREATE TABLE notification_rules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(255) NOT NULL,
  event_type VARCHAR(64) NOT NULL CHECK (event_type IN ('session_started', 'session_ended', 'command_alert', 'access_denied')),
  conditions JSONB DEFAULT '{}',
  channels JSONB NOT NULL DEFAULT '[]',
  enabled BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE notification_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  rule_id UUID REFERENCES notification_rules(id) ON DELETE SET NULL,
  event_type VARCHAR(64) NOT NULL,
  event_id UUID,
  channel VARCHAR(64) NOT NULL,
  sent_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  status VARCHAR(32) NOT NULL DEFAULT 'sent' CHECK (status IN ('sent', 'failed', 'pending')),
  payload JSONB DEFAULT '{}'
);

CREATE INDEX idx_notification_log_rule ON notification_log(rule_id);
CREATE INDEX idx_notification_log_sent ON notification_log(sent_at);

-- Updated_at trigger for users and assets (PostgreSQL 11+ uses EXECUTE FUNCTION)
CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER users_updated_at
  BEFORE UPDATE ON users FOR EACH ROW EXECUTE PROCEDURE set_updated_at();
CREATE TRIGGER assets_updated_at
  BEFORE UPDATE ON assets FOR EACH ROW EXECUTE PROCEDURE set_updated_at();
