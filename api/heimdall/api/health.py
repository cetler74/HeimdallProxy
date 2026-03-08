"""Health check endpoints."""
from fastapi import APIRouter, status
from fastapi.responses import JSONResponse
from heimdall.database import check_db_health

router = APIRouter()


@router.get("/live")
async def liveness():
    """Kubernetes-style liveness: process is running."""
    return {"status": "ok"}


@router.get("/ready")
async def readiness():
    """Readiness: app can serve traffic (DB reachable)."""
    db_ok = await check_db_health()
    if not db_ok:
        return JSONResponse(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            content={"status": "unhealthy", "database": "unreachable"},
        )
    return {"status": "ok", "database": "connected"}
