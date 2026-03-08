from __future__ import annotations
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, status, BackgroundTasks
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import text
from sqlalchemy.exc import ProgrammingError
from heimdall.database import get_db, AsyncSessionLocal
from heimdall.auth.service import decode_token
from heimdall.notifications import fire_event

router = APIRouter()


class ValidateTokenResponse(BaseModel):
    user_id: str
    username: str
    asset_id: str
    asset_hostname: str
    asset_ip: str
    asset_port: int
    account_username: str
    account_credential_ref: Optional[str] = None
    account_password: Optional[str] = None


class SessionStartRequest(BaseModel):
    connection_token: str
    client_ip: Optional[str] = None


class SessionStartResponse(BaseModel):
    session_id: str


class SessionEndRequest(BaseModel):
    session_id: str
    exit_status: Optional[int] = None
    replay_path: Optional[str] = None


class CommandAppendRequest(BaseModel):
    session_id: str
    command: str
    risk_level: Optional[str] = None


def _validate_connection_token(token: str) -> dict:
    payload = decode_token(token)
    if not payload or payload.get("type") != "connection":
        return None
    return payload


class ValidateTokenRequest(BaseModel):
    connection_token: str


@router.post("/validate", response_model=ValidateTokenResponse)
async def validate_connection_token(
    data: ValidateTokenRequest,
    db: AsyncSession = Depends(get_db),
):
    """Validate connection token and return asset + account for proxy. Internal use by proxy."""
    payload = _validate_connection_token(data.connection_token)
    if not payload:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid or expired token")
    user_id = payload["sub"]
    asset_id = payload["asset_id"]
    # Query without ac.password so it works before migration 02; ORDER BY so one account row is deterministic
    r = await db.execute(
        text("""
        SELECT a.id, a.hostname, a.ip, a.port, ac.username, ac.credential_ref
        FROM assets a
        LEFT JOIN asset_accounts ac ON ac.asset_id = a.id
        WHERE a.id = :aid AND a.is_active = true
        ORDER BY ac.id DESC NULLS LAST
        LIMIT 1
        """),
        {"aid": asset_id},
    )
    row = r.fetchone()
    if not row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Asset not found")
    account_password = None
    try:
        r2 = await db.execute(
            text("SELECT password FROM asset_accounts WHERE asset_id = :aid LIMIT 1"),
            {"aid": asset_id},
        )
        acc_row = r2.fetchone()
        if acc_row and acc_row[0]:
            account_password = acc_row[0]
    except ProgrammingError:
        pass  # password column does not exist (migration 02 not run)
    return ValidateTokenResponse(
        user_id=user_id,
        username=payload.get("username", ""),
        asset_id=asset_id,
        asset_hostname=row[1],
        asset_ip=str(row[2]),
        asset_port=row[3],
        account_username=row[4] or "root",
        account_credential_ref=row[5],
        account_password=account_password,
    )


@router.post("/sessions", response_model=SessionStartResponse, status_code=status.HTTP_201_CREATED)
async def start_session(
    data: SessionStartRequest,
    background_tasks: BackgroundTasks,
    db: AsyncSession = Depends(get_db),
):
    """Create session record. Proxy calls after validating token."""
    payload = _validate_connection_token(data.connection_token)
    if not payload:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid or expired token")
    import uuid
    session_id = str(uuid.uuid4())
    user_id = payload["sub"]
    asset_id = payload["asset_id"]
    r = await db.execute(
        text("SELECT id FROM asset_accounts WHERE asset_id = :aid LIMIT 1"),
        {"aid": asset_id},
    )
    acc = r.fetchone()
    account_id = str(acc[0]) if acc else None
    # Proxy sends client_ip as "host:port"; extract IP for inet column
    client_ip_val = data.client_ip or None
    if client_ip_val and ":" in client_ip_val:
        if client_ip_val.startswith("["):
            client_ip_val = client_ip_val[1:].split("]")[0]
        else:
            client_ip_val = client_ip_val.rsplit(":", 1)[0]
    await db.execute(
        text("""
        INSERT INTO sessions (id, user_id, asset_id, account_id, protocol, client_ip)
        VALUES (:id, :uid, :aid, :accid, 'ssh', CAST(:ip AS inet))
        """),
        {"id": session_id, "uid": user_id, "aid": asset_id, "accid": account_id, "ip": client_ip_val},
    )
    await db.commit()
    # Notify session_started in background
    async def _notify_start():
        async with AsyncSessionLocal() as sess:
            await fire_event(sess, "session_started", session_id, {"session_id": session_id, "user_id": user_id, "asset_id": asset_id})
    background_tasks.add_task(_notify_start)
    return SessionStartResponse(session_id=session_id)


@router.post("/sessions/end")
async def end_session(
    data: SessionEndRequest,
    background_tasks: BackgroundTasks,
    db: AsyncSession = Depends(get_db),
):
    """End session and optionally set replay_path and exit_status."""
    await db.execute(
        text("""
        UPDATE sessions SET ended_at = now(), exit_status = :exit, replay_path = :path
        WHERE id = :sid
        """),
        {"sid": data.session_id, "exit": data.exit_status, "path": data.replay_path},
    )
    await db.commit()

    async def _notify_end():
        async with AsyncSessionLocal() as sess:
            await fire_event(sess, "session_ended", data.session_id, {"session_id": data.session_id, "replay_path": data.replay_path})
    background_tasks.add_task(_notify_end)
    return {"ok": True}


@router.post("/sessions/commands", status_code=status.HTTP_201_CREATED)
async def append_command(
    data: CommandAppendRequest,
    db: AsyncSession = Depends(get_db),
):
    """Append a command to session_commands. Proxy calls for audit."""
    import uuid
    cmd_id = str(uuid.uuid4())
    await db.execute(
        text("""
        INSERT INTO session_commands (id, session_id, command, risk_level)
        VALUES (:id, :sid, :cmd, :risk)
        """),
        {"id": cmd_id, "sid": data.session_id, "cmd": data.command, "risk": data.risk_level},
    )
    await db.commit()
    return {"id": cmd_id}
