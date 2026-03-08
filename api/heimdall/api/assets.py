from __future__ import annotations
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, status, Query
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import text
import json
import uuid
from heimdall.database import get_db
from heimdall.auth.service import get_current_user_http, get_token_availability

router = APIRouter()


class AssetCreate(BaseModel):
    hostname: str
    ip: str
    protocol: str = "ssh"
    port: int = 22
    labels: Optional[dict] = None
    account_username: Optional[str] = None
    account_password: Optional[str] = None


class AssetAccountUpdate(BaseModel):
    username: str = "root"
    password: Optional[str] = None


class AssetResponse(BaseModel):
    id: str
    hostname: str
    ip: str
    protocol: str
    port: int
    is_active: bool
    can_request_token: Optional[bool] = None
    token_availability_message: Optional[str] = None


def require_admin(current_user: dict = Depends(get_current_user_http)):
    if current_user.get("role") != "admin":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Admin required")
    return current_user


@router.get("/", response_model=list[AssetResponse])
async def list_assets(
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user_http),
    protocol: Optional[str] = Query(None),
):
    """List assets. Admin sees all; vendor sees only allowed (via policies)."""
    if current_user.get("role") == "admin":
        q = "SELECT id, hostname, CAST(ip AS text), protocol, port, is_active FROM assets WHERE 1=1"
        params = {}
        if protocol:
            q += " AND protocol = :p"
            params["p"] = protocol
        q += " ORDER BY hostname"
        r = await db.execute(text(q), params)
    else:
        r = await db.execute(
            text("""
            SELECT DISTINCT a.id, a.hostname, CAST(a.ip AS text), a.protocol, a.port, a.is_active
            FROM assets a
            JOIN access_policies p ON p.asset_id = a.id AND (p.user_id = :uid OR p.group_id IN (SELECT group_id FROM user_group_members WHERE user_id = :uid))
            WHERE a.is_active = true
            ORDER BY a.hostname
            """),
            {"uid": current_user["id"]},
        )
    rows = r.fetchall()
    out = []
    for x in rows:
        aid, hostname, ip_str, protocol, port, is_active = str(x[0]), x[1], str(x[2]), x[3], x[4], x[5]
        can_request, msg = await get_token_availability(db, current_user["id"], aid)
        out.append(AssetResponse(
            id=aid, hostname=hostname, ip=ip_str, protocol=protocol, port=port, is_active=is_active,
            can_request_token=can_request, token_availability_message=msg,
        ))
    return out


@router.post("/", response_model=AssetResponse, status_code=status.HTTP_201_CREATED)
async def create_asset(
    data: AssetCreate,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(require_admin),
):
    """Create asset (admin). Optionally set account_username and account_password for per-asset SSH login."""
    uid = str(uuid.uuid4())
    await db.execute(
        text("INSERT INTO assets (id, hostname, ip, protocol, port, labels) VALUES (:id, :h, CAST(:ip AS inet), :proto, :port, CAST(:labels AS jsonb))"),
        {"id": uid, "h": data.hostname, "ip": data.ip, "proto": data.protocol, "port": data.port, "labels": json.dumps(data.labels or {})},
    )
    if data.account_username:
        acc_id = str(uuid.uuid4())
        await db.execute(
            text("""
            INSERT INTO asset_accounts (id, asset_id, username, password)
            VALUES (:id, :aid, :u, :p)
            """),
            {"id": acc_id, "aid": uid, "u": data.account_username, "p": data.account_password},
        )
    await db.commit()
    return AssetResponse(id=uid, hostname=data.hostname, ip=data.ip, protocol=data.protocol, port=data.port, is_active=True)


@router.put("/{asset_id}/account", status_code=status.HTTP_200_OK)
async def set_asset_account(
    asset_id: str,
    data: AssetAccountUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(require_admin),
):
    """Set or update the SSH account (username + password) for an asset. One proxy can then connect to many targets."""
    r = await db.execute(
        text("SELECT id FROM asset_accounts WHERE asset_id = :aid LIMIT 1"),
        {"aid": asset_id},
    )
    row = r.fetchone()
    if row:
        await db.execute(
            text("UPDATE asset_accounts SET username = :u, password = :p WHERE asset_id = :aid"),
            {"u": data.username, "p": data.password, "aid": asset_id},
        )
    else:
        acc_id = str(uuid.uuid4())
        await db.execute(
            text("INSERT INTO asset_accounts (id, asset_id, username, password) VALUES (:id, :aid, :u, :p)"),
            {"id": acc_id, "aid": asset_id, "u": data.username, "p": data.password},
        )
    await db.commit()
    return {"ok": True, "username": data.username}
