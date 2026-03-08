"""User CRUD (admin-only)."""
from __future__ import annotations
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, status, Query
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import text
from heimdall.database import get_db
from heimdall.auth.service import get_current_user_http, hash_password

router = APIRouter()


class UserCreate(BaseModel):
    username: str
    email: Optional[str] = None
    password: Optional[str] = None
    source: str = "local"
    role: str = "vendor"


class UserResponse(BaseModel):
    id: str
    username: str
    email: Optional[str]
    source: str
    role: str
    is_active: bool


def require_admin(current_user: dict = Depends(get_current_user_http)):
    if current_user.get("role") != "admin":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Admin required")
    return current_user


@router.get("/", response_model=list[UserResponse])
async def list_users(
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(require_admin),
    skip: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=200),
):
    """List users (admin)."""
    r = await db.execute(
        text("SELECT id, username, email, source, role, is_active FROM users ORDER BY username OFFSET :skip LIMIT :limit"),
        {"skip": skip, "limit": limit},
    )
    rows = r.fetchall()
    return [UserResponse(id=str(x[0]), username=x[1], email=x[2], source=x[3], role=x[4], is_active=x[5]) for x in rows]


@router.post("/", response_model=UserResponse, status_code=status.HTTP_201_CREATED)
async def create_user(
    data: UserCreate,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(require_admin),
):
    """Create user (admin)."""
    import uuid
    uid = str(uuid.uuid4())
    ph = hash_password(data.password) if data.password else None
    await db.execute(
        text(
            "INSERT INTO users (id, username, email, source, role, password_hash) VALUES (:id, :u, :email, :src, :role, :ph)"
        ),
        {"id": uid, "u": data.username, "email": data.email or "", "src": data.source, "role": data.role, "ph": ph},
    )
    await db.commit()
    return UserResponse(id=uid, username=data.username, email=data.email, source=data.source, role=data.role, is_active=True)
