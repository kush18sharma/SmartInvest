"""Notification dispatcher: Telegram + macOS desktop banner.

All transports are optional and best-effort. Failures are logged and never raise.
"""
from __future__ import annotations

import logging
import platform
import shlex
import subprocess
from typing import Any

import requests

from app.config import get_settings

log = logging.getLogger(__name__)

TELEGRAM_TIMEOUT = 8
TELEGRAM_MAX_LEN = 4000
MAX_DESKTOP_LEN = 250


def telegram_configured() -> bool:
    s = get_settings()
    return bool(s.telegram_bot_token and s.telegram_chat_id)


def desktop_supported() -> bool:
    """macOS osascript banner only. We do not invoke shell on other OSes."""
    s = get_settings()
    return bool(s.desktop_notifications) and platform.system() == "Darwin"


def send_telegram(text: str) -> bool:
    s = get_settings()
    if not telegram_configured():
        return False
    body = (text or "")[:TELEGRAM_MAX_LEN]
    if not body.strip():
        return False
    url = f"https://api.telegram.org/bot{s.telegram_bot_token}/sendMessage"
    try:
        resp = requests.post(
            url,
            json={
                "chat_id": s.telegram_chat_id,
                "text": body,
                "parse_mode": "Markdown",
                "disable_web_page_preview": True,
            },
            timeout=TELEGRAM_TIMEOUT,
        )
        if resp.status_code != 200:
            log.warning("Telegram send failed: %s %s", resp.status_code, resp.text[:200])
            return False
        return True
    except Exception as e:
        log.warning("Telegram send error: %s", e)
        return False


def _osascript_quote(s: str) -> str:
    """Strip control chars and escape quotes for AppleScript string literal."""
    cleaned = "".join(ch for ch in s if 32 <= ord(ch) < 127 or ch in ("\n", "\t"))
    cleaned = cleaned.replace("\\", "\\\\").replace('"', '\\"').replace("\n", " ")
    return cleaned[:MAX_DESKTOP_LEN]


def send_desktop(title: str, message: str) -> bool:
    """macOS notification banner via osascript.

    Inputs are sanitized and the command is invoked with explicit argv (no shell).
    """
    if not desktop_supported():
        return False
    try:
        clean_title = _osascript_quote(title or "Terminal")
        clean_msg = _osascript_quote(message or "")
        script = f'display notification "{clean_msg}" with title "{clean_title}"'
        # Use argv form, no shell, no untrusted concatenation past the literal builder above.
        proc = subprocess.run(
            ["osascript", "-e", script],
            check=False,
            capture_output=True,
            text=True,
            timeout=5,
        )
        if proc.returncode != 0:
            log.warning("osascript failed: %s", proc.stderr[:200])
            return False
        return True
    except Exception as e:
        log.warning("Desktop notify error: %s", e)
        return False


def send(title: str, message: str) -> dict[str, bool]:
    """Send to all enabled channels. Returns per-channel delivery booleans."""
    full_text = f"*{title}*\n{message}" if title else message
    return {
        "telegram": send_telegram(full_text),
        "desktop": send_desktop(title or "Terminal", message),
    }


def status() -> dict[str, Any]:
    return {
        "telegram_configured": telegram_configured(),
        "desktop_supported": desktop_supported(),
    }
