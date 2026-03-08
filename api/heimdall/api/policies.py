from __future__ import annotations
from datetime import datetime as dt
from typing import Optional, List
from fastapi import APIRouter, Depends, HTTPException, status, Query
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import text
import json
import uuid
from heimdall.database import get_db
from heimdall.auth.service import get_current_user_http

router = APIRouter()


class ScheduleCreate(BaseModel):
    policy_id: str
    days_of_week: list[int] = [1, 2, 3, 4, 5, 6, 7]
    start_time: str  # "09:00"
    end_time: str    # "17:00"
    timezone: str = "UTC"
    enabled: bool = True


class PolicyCreate(BaseModel):
    name: str
    user_id: Optional[str] = None
    group_id: Optional[str] = None
    asset_id: str
    allowed_commands: list[str] = []
    denied_commands: list[str] = []


class PolicyResponse(BaseModel):
    id: str
    name: str
    user_id: Optional[str]
    group_id: Optional[str]
    asset_id: str
    allowed_commands: list
    denied_commands: list


class ScheduleResponse(BaseModel):
    id: str
    policy_id: str
    days_of_week: list
    start_time: str
    end_time: str
    timezone: str
    enabled: bool


def require_admin(current_user: dict = Depends(get_current_user_http)):
    if current_user.get("role") != "admin":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Admin required")
    return current_user


@router.get("/schedules", response_model=List[ScheduleResponse])
async def list_schedules(
    policy_id: Optional[str] = Query(None),
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(require_admin),
):
    """List access schedules (admin). Optionally filter by policy_id."""
    if policy_id:
        r = await db.execute(
            text("SELECT id, policy_id, days_of_week, start_time, end_time, timezone, enabled FROM access_schedules WHERE policy_id = :pid ORDER BY start_time"),
            {"pid": policy_id},
        )
    else:
        r = await db.execute(
            text("SELECT id, policy_id, days_of_week, start_time, end_time, timezone, enabled FROM access_schedules ORDER BY policy_id, start_time")
        )
    rows = r.fetchall()
    return [
        ScheduleResponse(
            id=str(x[0]), policy_id=str(x[1]), days_of_week=list(x[2]) if x[2] else [],
            start_time=str(x[3]) if x[3] else "00:00", end_time=str(x[4]) if x[4] else "23:59",
            timezone=x[5] or "UTC", enabled=bool(x[6]),
        )
        for x in rows
    ]


@router.get("/", response_model=list[PolicyResponse])
async def list_policies(
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(require_admin),
):
    """List access policies (admin)."""
    r = await db.execute(
        text("SELECT id, name, user_id, group_id, asset_id, allowed_commands, denied_commands FROM access_policies ORDER BY name")
    )
    rows = r.fetchall()
    return [
        PolicyResponse(
            id=str(x[0]), name=x[1], user_id=str(x[2]) if x[2] else None, group_id=str(x[3]) if x[3] else None,
            asset_id=str(x[4]), allowed_commands=x[5] or [], denied_commands=x[6] or [],
        )
        for x in rows
    ]


@router.post("/", response_model=PolicyResponse, status_code=status.HTTP_201_CREATED)
async def create_policy(
    data: PolicyCreate,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(require_admin),
):
    """Create access policy (admin)."""
    uid = str(uuid.uuid4())
    await db.execute(
        text("""
        INSERT INTO access_policies (id, name, user_id, group_id, asset_id, allowed_commands, denied_commands)
        VALUES (:id, :name, :uid, :gid, :aid, CAST(:allowed AS jsonb), CAST(:denied AS jsonb))
        """),
        {
            "id": uid, "name": data.name, "uid": data.user_id or None, "gid": data.group_id or None,
            "aid": data.asset_id, "allowed": json.dumps(data.allowed_commands), "denied": json.dumps(data.denied_commands),
        },
    )
    await db.commit()
    return PolicyResponse(
        id=uid, name=data.name, user_id=data.user_id, group_id=data.group_id, asset_id=data.asset_id,
        allowed_commands=data.allowed_commands, denied_commands=data.denied_commands,
    )


@router.delete("/{policy_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_policy(
    policy_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(require_admin),
):
    """Delete a policy (admin). Schedules for this policy are removed by CASCADE."""
    r = await db.execute(text("DELETE FROM access_policies WHERE id = :pid RETURNING id"), {"pid": policy_id})
    if not r.fetchone():
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Policy not found")
    await db.commit()


@router.post("/schedules", status_code=status.HTTP_201_CREATED)
async def create_schedule(
    data: ScheduleCreate,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(require_admin),
):
    """Create access schedule for a policy (admin)."""
    uid = str(uuid.uuid4())
    try:
        st = dt.strptime(data.start_time, "%H:%M").time()
        et = dt.strptime(data.end_time, "%H:%M").time()
    except ValueError:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="start_time and end_time must be HH:MM")
    await db.execute(
        text("""
        INSERT INTO access_schedules (id, policy_id, days_of_week, start_time, end_time, timezone, enabled)
        VALUES (:id, :pid, :dow, :st, :et, :tz, :enabled)
        """),
        {
            "id": uid, "pid": data.policy_id, "dow": data.days_of_week, "st": st, "et": et,
            "tz": data.timezone, "enabled": data.enabled,
        },
    )
    await db.commit()
    return {"id": uid, "policy_id": data.policy_id}
