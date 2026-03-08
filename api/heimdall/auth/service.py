"""Auth service: local + LDAP auth, JWT and connection tokens."""
from __future__ import annotations
import uuid
from datetime import datetime, timedelta
from typing import Optional, Tuple, List
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials, OAuth2PasswordBearer
from jose import JWTError, jwt
from passlib.context import CryptContext
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import text
from heimdall.database import get_db
from heimdall.config import get_settings

settings = get_settings()
pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")
oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/api/v1/auth/login", auto_error=False)


def verify_password(plain: str, hashed: str) -> bool:
    return pwd_context.verify(plain, hashed)


def hash_password(plain: str) -> str:
    return pwd_context.hash(plain)


def create_access_token(user_id: str, username: str, role: str) -> str:
    expire = datetime.utcnow() + timedelta(minutes=settings.access_token_expire_minutes)
    payload = {"sub": user_id, "username": username, "role": role, "exp": expire, "type": "access"}
    return jwt.encode(payload, settings.secret_key, algorithm="HS256")


def create_connection_token_payload(user_id: str, username: str, asset_id: str) -> str:
    expire = datetime.utcnow() + timedelta(minutes=settings.connection_token_expire_minutes)
    payload = {
        "sub": user_id,
        "username": username,
        "asset_id": asset_id,
        "exp": expire,
        "type": "connection",
    }
    return jwt.encode(payload, settings.secret_key, algorithm="HS256")


def decode_token(token: str) -> Optional[dict]:
    try:
        return jwt.decode(token, settings.secret_key, algorithms=["HS256"])
    except JWTError:
        return None


async def authenticate_ldap(username: str, password: str) -> Optional[dict]:
    if not settings.ldap_enabled or not settings.ldap_server_uri:
        return None
    try:
        from ldap3 import Server, Connection, ALL, SUBTREE
        from ldap3.core.exceptions import LDAPException

        server = Server(settings.ldap_server_uri, get_info=ALL)
        conn = Connection(
            server,
            user=settings.ldap_bind_dn or None,
            password=settings.ldap_bind_password or None,
            auto_bind=True,
        )
        search_filter = settings.ldap_user_search_filter.replace("{username}", username)
        conn.search(
            settings.ldap_base_dn,
            search_filter,
            search_scope=SUBTREE,
            attributes=["cn", "mail", "distinguishedName"],
        )
        if not conn.entries:
            return None
        entry = conn.entries[0]
        bind_dn = str(entry.entry_dn)
        if not conn.rebind(user=bind_dn, password=password):
            return None
        return {
            "username": username,
            "email": getattr(entry.mail, "value", [None])[0] if hasattr(entry, "mail") else None,
            "ad_dn": bind_dn,
        }
    except Exception:
        return None


async def authenticate(db: AsyncSession, username: str, password: str) -> Optional[dict]:
    # Try LDAP first if enabled
    if settings.ldap_enabled:
        ldap_user = await authenticate_ldap(username, password)
        if ldap_user:
            row = await db.execute(
                text(
                    "SELECT id, username, role, is_active FROM users WHERE username = :u AND source = 'ad' AND is_active = true"
                ),
                {"u": username},
            )
            user_row = row.fetchone()
            if user_row:
                return {"id": str(user_row[0]), "username": user_row[1], "role": user_row[2]}
            # First-time AD login: create user record (optional, or require pre-provisioning)
            from uuid import uuid4
            await db.execute(
                text(
                    "INSERT INTO users (id, username, email, source, ad_dn, role, is_active) VALUES (:id, :u, :email, 'ad', :ad_dn, 'vendor', true)"
                ),
                {
                    "id": str(uuid4()),
                    "u": username,
                    "email": ldap_user.get("email") or "",
                    "ad_dn": ldap_user.get("ad_dn") or "",
                },
            )
            await db.commit()
            row = await db.execute(text("SELECT id, username, role FROM users WHERE username = :u"), {"u": username})
            user_row = row.fetchone()
            if user_row:
                return {"id": str(user_row[0]), "username": user_row[1], "role": user_row[2]}

    # Local user
    row = await db.execute(
        text(
            "SELECT id, username, password_hash, role, is_active FROM users WHERE username = :u AND source = 'local' AND is_active = true"
        ),
        {"u": username},
    )
    user_row = row.fetchone()
    if not user_row or not user_row[2]:
        return None
    if not verify_password(password, user_row[2]):
        return None
    return {"id": str(user_row[0]), "username": user_row[1], "role": user_row[3]}


async def get_current_user_http(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(HTTPBearer(auto_error=False)),
    db: AsyncSession = Depends(get_db),
) -> dict:
    if not credentials:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Not authenticated")
    payload = decode_token(credentials.credentials)
    if not payload or payload.get("type") != "access":
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid token")
    user_id = payload.get("sub")
    if not user_id:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid token")
    return {"id": user_id, "username": payload.get("username"), "role": payload.get("role", "vendor")}


def get_token_expire_seconds() -> int:
    return settings.access_token_expire_minutes * 60


def _format_schedule_summary(rows: list) -> str:
    """Format schedule rows into a short summary string."""
    day_names = ["", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
    parts = []
    for r in rows:
        dow, start_time, end_time, tz = r[0], r[1], r[2], (r[3] or "UTC")
        if hasattr(start_time, "isoformat"):
            st = start_time.isoformat()[:5]
        else:
            st = str(start_time)[:5]
        if hasattr(end_time, "isoformat"):
            et = end_time.isoformat()[:5]
        else:
            et = str(end_time)[:5]
        days = dow if isinstance(dow, list) else (list(dow) if dow else [])
        if days == [1, 2, 3, 4, 5]:
            day_str = "Mon–Fri"
        elif days == [1, 2, 3, 4, 5, 6, 7] or not days:
            day_str = "Daily"
        else:
            day_str = ",".join(day_names[d] for d in sorted(set(days)) if 1 <= d <= 7)
        parts.append(f"{day_str} {st}–{et} {tz}")
    return "; ".join(parts)


async def get_token_availability(db: AsyncSession, user_id: str, asset_id: str) -> Tuple[bool, str]:
    """
    Return (can_request_token_now, message) for this user and asset.
    """
    r = await db.execute(
        text("""
        SELECT a.id FROM assets a
        WHERE a.id = :aid AND a.is_active = true
        AND EXISTS (
          SELECT 1 FROM access_policies p
          LEFT JOIN user_group_members m ON m.group_id = p.group_id AND m.user_id = :uid
          WHERE p.asset_id = a.id AND (p.user_id = :uid OR m.user_id IS NOT NULL)
        )
        """),
        {"aid": asset_id, "uid": user_id},
    )
    if not r.fetchone():
        return (False, "No access policy")

    r = await db.execute(
        text("""
        SELECT s.days_of_week, s.start_time, s.end_time, s.timezone
        FROM access_schedules s
        JOIN access_policies p ON p.id = s.policy_id
        LEFT JOIN user_group_members m ON m.group_id = p.group_id AND m.user_id = :uid
        WHERE p.asset_id = :aid AND (p.user_id = :uid OR m.user_id IS NOT NULL) AND s.enabled = true
        ORDER BY s.start_time
        """),
        {"aid": asset_id, "uid": user_id},
    )
    schedule_rows = r.fetchall()

    r = await db.execute(
        text("""
        SELECT 1
        FROM assets a
        WHERE a.id = :aid AND a.is_active = true
        AND EXISTS (
          SELECT 1 FROM access_policies p
          LEFT JOIN user_group_members m ON m.group_id = p.group_id AND m.user_id = :uid
          WHERE p.asset_id = a.id AND (p.user_id = :uid OR m.user_id IS NOT NULL)
          AND (
            NOT EXISTS (SELECT 1 FROM access_schedules s WHERE s.policy_id = p.id AND s.enabled)
            OR EXISTS (
              SELECT 1 FROM access_schedules s
              WHERE s.policy_id = p.id AND s.enabled
              AND EXTRACT(ISODOW FROM (now() AT TIME ZONE COALESCE(s.timezone, 'UTC')))::int = ANY(s.days_of_week)
              AND (now() AT TIME ZONE COALESCE(s.timezone, 'UTC'))::time BETWEEN s.start_time AND s.end_time
            )
          )
        )
        """),
        {"aid": asset_id, "uid": user_id},
    )
    can_now = r.fetchone() is not None

    if can_now:
        if not schedule_rows:
            return (True, "Available 24/7")
        return (True, "Available")
    if not schedule_rows:
        return (False, "No access policy")
    summary = _format_schedule_summary(schedule_rows)
    return (False, f"Outside schedule. Allowed: {summary}")


async def create_connection_token(db: AsyncSession, user_id: str, asset_id: str) -> Optional[dict]:
    """Check policy + schedule, then return connection token and asset info."""
    # Resolve user + asset; check access_policies and access_schedules
    row = await db.execute(
        text("""
        SELECT a.id, a.hostname, a.ip, a.port
        FROM assets a
        WHERE a.id = :aid AND a.is_active = true
        AND EXISTS (
          SELECT 1 FROM access_policies p
          LEFT JOIN user_group_members m ON m.group_id = p.group_id AND m.user_id = :uid
          WHERE p.asset_id = a.id AND (p.user_id = :uid OR m.user_id IS NOT NULL)
          AND (
            NOT EXISTS (SELECT 1 FROM access_schedules s WHERE s.policy_id = p.id AND s.enabled)
            OR EXISTS (
              SELECT 1 FROM access_schedules s
              WHERE s.policy_id = p.id AND s.enabled
              AND EXTRACT(ISODOW FROM (now() AT TIME ZONE COALESCE(s.timezone, 'UTC')))::int = ANY(s.days_of_week)
              AND (now() AT TIME ZONE COALESCE(s.timezone, 'UTC'))::time BETWEEN s.start_time AND s.end_time
            )
          )
        )
        """),
        {"aid": asset_id, "uid": user_id},
    )
    asset = row.fetchone()
    if not asset:
        return None
    user_row = await db.execute(text("SELECT username FROM users WHERE id = :id"), {"id": user_id})
    u = user_row.fetchone()
    username = u[0] if u else ""
    token = create_connection_token_payload(user_id, username, asset_id)
    return {
        "connection_token": token,
        "expires_in": settings.connection_token_expire_minutes * 60,
        "asset_hostname": asset[1],
        "asset_ip": str(asset[2]),
        "asset_port": asset[3],
    }
