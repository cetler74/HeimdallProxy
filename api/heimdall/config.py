"""Application configuration from environment."""
from pydantic_settings import BaseSettings
from pydantic import Field
from functools import lru_cache


class Settings(BaseSettings):
    """HeimdallProxy API settings."""

    app_name: str = Field(default="HeimdallProxy API", alias="APP_NAME")
    debug: bool = Field(default=False, alias="DEBUG")

    # Database (heimdallproxy_db)
    database_url: str = Field(
        default="postgresql+asyncpg://postgres:postgres@localhost:5432/heimdallproxy_db",
        alias="DATABASE_URL",
    )

    # Auth
    secret_key: str = Field(default="change-me-in-production", alias="SECRET_KEY")
    access_token_expire_minutes: int = Field(default=60, alias="ACCESS_TOKEN_EXPIRE_MINUTES")
    connection_token_expire_minutes: int = Field(default=15, alias="CONNECTION_TOKEN_EXPIRE_MINUTES")

    # LDAP/AD (optional)
    ldap_enabled: bool = Field(default=False, alias="LDAP_ENABLED")
    ldap_server_uri: str = Field(default="", alias="LDAP_SERVER_URI")
    ldap_base_dn: str = Field(default="", alias="LDAP_BASE_DN")
    ldap_bind_dn: str = Field(default="", alias="LDAP_BIND_DN")
    ldap_bind_password: str = Field(default="", alias="LDAP_BIND_PASSWORD")
    ldap_user_search_filter: str = Field(default="(sAMAccountName={username})", alias="LDAP_USER_SEARCH_FILTER")

    # Session replay storage (.cast files)
    replay_storage_path: str = Field(default="/var/heimdall/replays", alias="REPLAY_STORAGE_PATH")
    replay_storage_s3_bucket: str = Field(default="", alias="REPLAY_STORAGE_S3_BUCKET")
    replay_storage_s3_region: str = Field(default="", alias="REPLAY_STORAGE_S3_REGION")

    # Notifications
    smtp_host: str = Field(default="", alias="SMTP_HOST")
    smtp_port: int = Field(default=587, alias="SMTP_PORT")
    smtp_user: str = Field(default="", alias="SMTP_USER")
    smtp_password: str = Field(default="", alias="SMTP_PASSWORD")
    smtp_from: str = Field(default="heimdall@localhost", alias="SMTP_FROM")
    notification_webhook_url: str = Field(default="", alias="NOTIFICATION_WEBHOOK_URL")

    # API base URL (for proxy callbacks)
    api_base_url: str = Field(default="http://localhost:8000", alias="API_BASE_URL")

    class Config:
        env_file = ".env"
        env_file_encoding = "utf-8"
        extra = "ignore"


@lru_cache
def get_settings() -> Settings:
    return Settings()
