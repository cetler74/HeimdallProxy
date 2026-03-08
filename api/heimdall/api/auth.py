"""Auth endpoints: login, tokens (JWT and connection token)."""
from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import text
from heimdall.database import get_db
from heimdall.auth import service as auth_service

router = APIRouter()


class LoginRequest(BaseModel):
    username: str
    password: str


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    expires_in: int


class ConnectionTokenRequest(BaseModel):
    asset_id: str


class ConnectionTokenResponse(BaseModel):
    connection_token: str
    expires_in: int
    asset_hostname: str
    asset_ip: str
    asset_port: int


@router.post("/login", response_model=TokenResponse)
async def login(data: LoginRequest, db: AsyncSession = Depends(get_db)):
    """Authenticate user (local or LDAP) and return JWT."""
    user = await auth_service.authenticate(db, data.username, data.password)
    if not user:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid credentials")
    token = auth_service.create_access_token(user["id"], user["username"], user["role"])
    return TokenResponse(
        access_token=token,
        token_type="bearer",
        expires_in=auth_service.get_token_expire_seconds(),
    )


@router.post("/connection-token", response_model=ConnectionTokenResponse)
async def get_connection_token(
    data: ConnectionTokenRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(auth_service.get_current_user_http),
):
    """Issue short-lived connection token for SSH proxy (admin or allowed vendor)."""
    token_data = await auth_service.create_connection_token(db, current_user["id"], data.asset_id)
    if not token_data:
        # Record failed attempt in audit log so it appears in Alerts / security events
        client_ip = request.client.host if request.client else None
        await db.execute(
            text("""
            INSERT INTO audit_log (actor_id, action, resource_type, resource_id, details, ip)
            VALUES (:actor_id, 'connection_token_denied', 'asset', :asset_id::uuid, :details::jsonb, :ip::inet)
            """),
            {
                "actor_id": current_user["id"],
                "asset_id": data.asset_id,
                "details": '{"reason": "Access denied or asset not found / outside schedule"}',
                "ip": client_ip,
            },
        )
        await db.commit()
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access denied or asset not found / outside schedule",
        )
    return ConnectionTokenResponse(**token_data)
