"""Sessions and audit: list sessions, session commands, replay path."""
from __future__ import annotations
from typing import Optional
from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import text
from heimdall.database import get_db
from heimdall.auth.service import get_current_user_http

router = APIRouter()


class SessionResponse(BaseModel):
    id: str
    user_id: str
    asset_id: str
    protocol: str
    started_at: str
    ended_at: Optional[str]
    replay_path: Optional[str]
    client_ip: Optional[str]


class SessionCommandResponse(BaseModel):
    id: str
    session_id: str
    command: str
    executed_at: str
    risk_level: Optional[str]


@router.get("/", response_model=list[SessionResponse])
async def list_sessions(
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user_http),
    active_only: bool = Query(False),
    asset_id: Optional[str] = Query(None),
    limit: int = Query(50, ge=1, le=200),
):
    """List sessions. Admin sees all; vendor sees own."""
    if current_user.get("role") == "admin":
        q = "SELECT id, user_id, asset_id, protocol, started_at, ended_at, replay_path, client_ip FROM sessions WHERE 1=1"
        params = {"limit": limit}
        if active_only:
            q += " AND ended_at IS NULL"
        if asset_id:
            q += " AND asset_id = :aid"
            params["aid"] = asset_id
        q += " ORDER BY started_at DESC LIMIT :limit"
        r = await db.execute(text(q), params)
    else:
        q = """
        SELECT id, user_id, asset_id, protocol, started_at, ended_at, replay_path, client_ip
        FROM sessions WHERE user_id = :uid
        """
        params = {"uid": current_user["id"], "limit": limit}
        if active_only:
            q += " AND ended_at IS NULL"
        if asset_id:
            q += " AND asset_id = :aid"
            params["aid"] = asset_id
        q += " ORDER BY started_at DESC LIMIT :limit"
        r = await db.execute(text(q), params)
    rows = r.fetchall()
    return [
        SessionResponse(
            id=str(x[0]), user_id=str(x[1]), asset_id=str(x[2]), protocol=x[3],
            started_at=x[4].isoformat() if x[4] else "", ended_at=x[5].isoformat() if x[5] else None,
            replay_path=x[6], client_ip=str(x[7]) if x[7] else None,
        )
        for x in rows
    ]


@router.get("/{session_id}/commands", response_model=list[SessionCommandResponse])
async def list_session_commands(
    session_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user_http),
):
    """List commands for a session. Admin or session owner only."""
    r = await db.execute(
        text("SELECT s.user_id FROM sessions s WHERE s.id = :sid"), {"sid": session_id}
    )
    row = r.fetchone()
    if not row:
        return []
    if current_user.get("role") != "admin" and str(row[0]) != current_user["id"]:
        return []
    r = await db.execute(
        text("SELECT id, session_id, command, executed_at, risk_level FROM session_commands WHERE session_id = :sid ORDER BY executed_at"),
        {"sid": session_id},
    )
    rows = r.fetchall()
    return [
        SessionCommandResponse(
            id=str(x[0]), session_id=str(x[1]), command=x[2],
            executed_at=x[3].isoformat() if x[3] else "", risk_level=x[4],
        )
        for x in rows
    ]


@router.get("/{session_id}/replay")
async def get_replay_url(
    session_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user_http),
):
    """Return replay file URL or path for .cast file. Admin or session owner."""
    r = await db.execute(
        text("SELECT user_id, replay_path FROM sessions WHERE id = :sid"), {"sid": session_id}
    )
    row = r.fetchone()
    if not row:
        return {"replay_path": None}
    if current_user.get("role") != "admin" and str(row[0]) != current_user["id"]:
        return {"replay_path": None}
    return {"replay_path": row[1]}
