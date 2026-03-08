"""Notification delivery: email (SMTP) and webhook."""
import json
from typing import Any
from heimdall.config import get_settings

settings = get_settings()


async def send_notification(event_type: str, event_id: str, channel: str, payload: dict[str, Any]) -> bool:
    """Send notification to the given channel (email or webhook). Returns True if sent."""
    if channel == "email":
        return await send_email(payload.get("to"), payload.get("subject", "HeimdallProxy"), payload.get("body", ""))
    if channel == "webhook":
        return await send_webhook(settings.notification_webhook_url or payload.get("url"), payload)
    return False


async def send_email(to: str, subject: str, body: str) -> bool:
    if not to or not settings.smtp_host:
        return False
    try:
        import aiosmtplib
        from email.mime.text import MIMEText
        from email.mime.multipart import MIMEMultipart

        msg = MIMEMultipart()
        msg["From"] = settings.smtp_from
        msg["To"] = to
        msg["Subject"] = subject
        msg.attach(MIMEText(body, "plain"))
        await aiosmtplib.send(
            msg,
            hostname=settings.smtp_host,
            port=settings.smtp_port,
            username=settings.smtp_user or None,
            password=settings.smtp_password or None,
            use_tls=settings.smtp_port == 587,
        )
        return True
    except Exception:
        return False


async def send_webhook(url: str, payload: dict[str, Any]) -> bool:
    if not url:
        return False
    try:
        import httpx
        async with httpx.AsyncClient() as client:
            r = await client.post(url, json=payload, timeout=10.0)
            return r.is_success
    except Exception:
        return False


async def fire_event(db, event_type: str, event_id: str, payload: dict[str, Any]) -> None:
    """Load notification_rules for event_type, then send and log."""
    from sqlalchemy import text

    r = await db.execute(
        text(
            "SELECT id, name, channels FROM notification_rules WHERE event_type = :et AND enabled = true"
        ),
        {"et": event_type},
    )
    rules = r.fetchall()
    for rule_id, name, channels in rules:
        chans = channels if isinstance(channels, list) else (json.loads(channels) if isinstance(channels, str) else [])
        for ch in chans:
            if isinstance(ch, dict):
                ch_name = ch.get("type", "webhook")
                to = ch.get("email") or ch.get("url")
                pl = {**payload, "rule": name, "to": to, "url": to}
            else:
                ch_name = ch
                to = None
                pl = {**payload, "rule": name}
            if ch_name == "email" and to:
                pl.setdefault("subject", f"HeimdallProxy: {event_type}")
                pl.setdefault("body", f"Event: {event_type}\n\n{json.dumps(payload, indent=2)}")
            ok = await send_notification(event_type, event_id, ch_name, pl)
            await db.execute(
                text("""
                INSERT INTO notification_log (id, rule_id, event_type, event_id, channel, status, payload)
                VALUES (gen_random_uuid(), :rid, :et, :eid::uuid, :ch, :status, :payload::jsonb)
                """),
                {
                    "rid": rule_id, "et": event_type, "eid": event_id, "ch": ch_name,
                    "status": "sent" if ok else "failed", "payload": json.dumps(pl),
                },
            )
    await db.commit()
