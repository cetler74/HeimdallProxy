"""Create initial admin user (local) in heimdallproxy_db. Run once after schema apply."""
import asyncio
import os
import sys

# Add api to path
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "api"))

from heimdall.database import AsyncSessionLocal
from heimdall.auth.service import hash_password
from sqlalchemy import text


async def main():
    username = os.environ.get("HEIMDALL_ADMIN_USER", "admin")
    password = os.environ.get("HEIMDALL_ADMIN_PASSWORD", "ChangeMe")
    async with AsyncSessionLocal() as db:
        r = await db.execute(text("SELECT id FROM users WHERE username = :u"), {"u": username})
        if r.scalar():
            print(f"User {username} already exists.")
            return
        ph = hash_password(password)
        await db.execute(
            text(
                "INSERT INTO users (id, username, email, source, role, password_hash) VALUES (gen_random_uuid(), :u, :e, 'local', 'admin', :ph)"
            ),
            {"u": username, "e": f"{username}@localhost", "ph": ph},
        )
        await db.commit()
        print(f"Created admin user: {username}")


if __name__ == "__main__":
    asyncio.run(main())
