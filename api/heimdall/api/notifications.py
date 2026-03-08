from __future__ import annotations
from typing import Optional
from fastapi import APIRouter, Depends, Query, status
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import text
from heimdall.database import get_db
from heimdall.auth.service import get_current_user_http

router = APIRouter()


class NotificationRuleResponse(BaseModel):
    id: str
    name: str
    event_type: str
    enabled: bool
    channels: list


class NotificationLogResponse(BaseModel):
    id: str
    rule_id: Optional[str]
    event_type: str
    channel: str
    sent_at: str
    status: str


class AuditLogEntryResponse(BaseModel):
    id: str
    action: str
    resource_type: Optional[str]
    resource_id: Optional[str]
    details: dict
    actor_username: Optional[str]
    ip: Optional[str]
    created_at: str


class NotificationRuleCreate(BaseModel):
    name: str
    event_type: str
    channels: list
    enabled: bool = True


def require_admin(current_user: dict = Depends(get_current_user_http)):
    if current_user.get("role") != "admin":
        from fastapi import HTTPException
        raise HTTPException(status_code=403, detail="Admin required")
    return current_user


@router.get("/rules", response_model=list[NotificationRuleResponse])
async def list_rules(
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(require_admin),
):
    """List notification rules (admin)."""
    r = await db.execute(
        text("SELECT id, name, event_type, enabled, channels FROM notification_rules ORDER BY name")
    )
    rows = r.fetchall()
    return [
        NotificationRuleResponse(id=str(x[0]), name=x[1], event_type=x[2], enabled=x[3], channels=x[4] or [])
        for x in rows
    ]


@router.post("/rules", response_model=NotificationRuleResponse, status_code=status.HTTP_201_CREATED)
async def create_rule(
    data: NotificationRuleCreate,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(require_admin),
):
    """Create notification rule (admin)."""
    import uuid
    import json
    uid = str(uuid.uuid4())
    await db.execute(
        text("""
        INSERT INTO notification_rules (id, name, event_type, channels, enabled)
        VALUES (:id, :name, :et, :ch::jsonb, :enabled)
        """),
        {"id": uid, "name": data.name, "et": data.event_type, "ch": json.dumps(data.channels), "enabled": data.enabled},
    )
    await db.commit()
    return NotificationRuleResponse(id=uid, name=data.name, event_type=data.event_type, enabled=data.enabled, channels=data.channels)


@router.get("/log", response_model=list[NotificationLogResponse])
async def list_notification_log(
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user_http),
    limit: int = Query(100, ge=1, le=500),
):
    """Recent notification log. Admin sees all; others see none or filtered."""
    if current_user.get("role") != "admin":
        return []
    r = await db.execute(
        text("SELECT id, rule_id, event_type, channel, sent_at, status FROM notification_log ORDER BY sent_at DESC LIMIT :limit"),
        {"limit": limit},
    )
    rows = r.fetchall()
    return [
        NotificationLogResponse(
            id=str(x[0]), rule_id=str(x[1]) if x[1] else None, event_type=x[2], channel=x[3],
            sent_at=x[4].isoformat() if x[4] else "", status=x[5],
        )
        for x in rows
    ]


@router.get("/audit-log", response_model=list[AuditLogEntryResponse])
async def list_audit_log(
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user_http),
    limit: int = Query(100, ge=1, le=500),
):
    """Recent audit log (e.g. failed connection token attempts). Admin only."""
    if current_user.get("role") != "admin":
        return []
    r = await db.execute(
        text("""
        SELECT a.id, a.action, a.resource_type, a.resource_id, a.details, a.ip, a.created_at, u.username
        FROM audit_log a
        LEFT JOIN users u ON u.id = a.actor_id
        ORDER BY a.created_at DESC
        LIMIT :limit
        """),
        {"limit": limit},
    )
    rows = r.fetchall()
    return [
        AuditLogEntryResponse(
            id=str(x[0]),
            action=x[1],
            resource_type=x[2],
            resource_id=str(x[3]) if x[3] else None,
            details=(x[4] or {}) if isinstance(x[4], dict) else {},
            ip=str(x[5]) if x[5] else None,
            created_at=x[6].isoformat() if x[6] else "",
            actor_username=x[7],
        )
        for x in rows
    ]
