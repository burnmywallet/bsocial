"""Email delivery through a pluggable backend, with every message recorded.

Where mail goes is decided at send time, not at import time: an administrator can point the
product at an SMTP server from the dashboard, and the next message uses it. The environment
stays a fallback for an operator who configures mail in ``.env`` and never opens the
dashboard.
"""

from __future__ import annotations

import logging
import smtplib
from datetime import datetime, timezone
from email.message import EmailMessage
from email.utils import formataddr
from typing import Any

from sqlalchemy.orm import Session

from app.models import EmailOutbox
from app.services import email_settings

logger = logging.getLogger("bsocial.email")


def _deliver(config: email_settings.EmailConfig, to: str, subject: str, body: str) -> None:
    """Send one message over SMTP, or raise the reason it could not be sent."""
    message = EmailMessage()
    message["From"] = formataddr((config.from_name, config.from_address))
    message["To"] = to
    message["Subject"] = subject
    message.set_content(body)
    if config.encryption == "ssl":
        client = smtplib.SMTP_SSL(config.host, config.port, timeout=20)
    else:
        client = smtplib.SMTP(config.host, config.port, timeout=20)
    with client:
        if config.encryption == "starttls":
            client.starttls()
        if config.username:
            client.login(config.username, config.password)
        client.send_message(message)


def send_email(
    db: Session,
    *,
    to: str,
    subject: str,
    body: str,
    meta: dict[str, Any] | None = None,
) -> EmailOutbox:
    """Record the message in the outbox, then try to deliver it."""
    record = EmailOutbox(to_address=to, subject=subject, body=body, meta=meta)
    db.add(record)
    db.flush()
    config = email_settings.resolve(db)
    if config.backend == "smtp":
        try:
            _deliver(config, to, subject, body)
            record.sent_at = datetime.now(timezone.utc)
        except Exception as exc:  # noqa: BLE001 - delivery failures are recorded, not raised
            record.error = f"{type(exc).__name__}: {exc}"[:2000]
            logger.error("email_delivery_failed", extra={"to": to, "error": str(exc)})
    else:
        record.sent_at = datetime.now(timezone.utc)
        logger.info("email_console", extra={"to": to, "subject": subject, "body": body})
    return record


def send_test(db: Session, to: str) -> dict[str, Any]:
    """Send one message now and report the outcome, including why it failed.

    This is the dashboard's "send a test email" button. It reports the transport's own
    words rather than a guess, and it never raises: a failure is an answer.
    """
    config = email_settings.resolve(db)
    if config.backend != "smtp":
        return {
            "ok": False,
            "detail": "No SMTP server is configured, so mail is written to the log and the outbox.",
            "error": None,
            "source": config.source,
        }
    body = (
        "This is a test message from Bsocial.\n\n"
        "If you are reading it, the mail settings work: the server accepted the message and "
        "delivered it to this address.\n\n— Bsocial"
    )
    try:
        _deliver(config, to, "Bsocial test email", body)
    except Exception as exc:  # noqa: BLE001 - the reason is the point of the endpoint
        logger.warning("email_test_failed", extra={"to": to, "error": str(exc)})
        return {
            "ok": False,
            "detail": f"{config.host}:{config.port} did not accept the message",
            "error": f"{type(exc).__name__}: {exc}"[:500],
            "source": config.source,
        }
    return {
        "ok": True,
        "detail": f"{config.host}:{config.port} accepted the message for {to}",
        "error": None,
        "source": config.source,
    }


def verification_email(display_name: str, link: str) -> tuple[str, str]:
    subject = "Confirm your Bsocial email"
    body = (
        f"Hi {display_name},\n\n"
        f"Confirm your Bsocial account by opening this link:\n{link}\n\n"
        "The link expires in 60 minutes. If you did not create this account, ignore this email.\n\n"
        "— Bsocial, Connect. Share. Belong."
    )
    return subject, body


def password_set_email(display_name: str) -> tuple[str, str]:
    subject = "A password was added to your Bsocial account"
    body = (
        f"Hi {display_name},\n\n"
        "A password was just added to your account, so you can now sign in with your email and "
        "that password as well as with Facebook.\n\n"
        "If this was not you, reset your password right away and review your sessions.\n\n"
        "— Bsocial, Connect. Share. Belong."
    )
    return subject, body


def password_reset_email(display_name: str, link: str) -> tuple[str, str]:
    subject = "Reset your Bsocial password"
    body = (
        f"Hi {display_name},\n\n"
        f"Reset your password with this link:\n{link}\n\n"
        "The link expires in 30 minutes. If you did not request it, ignore this email and your "
        "password stays unchanged.\n\n— Bsocial, Connect. Share. Belong."
    )
    return subject, body
