#!/usr/bin/env python3
"""Run HeimdallProxy API with uvicorn."""
import uvicorn
from heimdall.config import get_settings

if __name__ == "__main__":
    settings = get_settings()
    uvicorn.run(
        "heimdall.main:app",
        host="0.0.0.0",
        port=8000,
        reload=settings.debug,
    )
