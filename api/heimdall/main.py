"""FastAPI application entry point."""
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from heimdall.config import get_settings
from heimdall.database import check_db_health
from heimdall.api import health, auth, users, assets, policies, sessions, notifications, proxy

settings = get_settings()

app = FastAPI(
    title=settings.app_name,
    version="0.1.0",
    description="Bastion PAM API for SSH/RDP proxy, session recording, and audit.",
    docs_url="/docs",
    redoc_url="/redoc",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(health.router, prefix="/health", tags=["health"])
app.include_router(auth.router, prefix="/api/v1/auth", tags=["auth"])
app.include_router(users.router, prefix="/api/v1/users", tags=["users"])
app.include_router(assets.router, prefix="/api/v1/assets", tags=["assets"])
app.include_router(policies.router, prefix="/api/v1/policies", tags=["policies"])
app.include_router(sessions.router, prefix="/api/v1/sessions", tags=["sessions"])
app.include_router(notifications.router, prefix="/api/v1/notifications", tags=["notifications"])
app.include_router(proxy.router, prefix="/api/v1/proxy", tags=["proxy"])


@app.get("/")
async def root():
    return {"service": settings.app_name, "version": "0.1.0", "docs": "/docs"}
