"""Stateless-friendly Web Push notification manager (VAPID).

Stores only ephemeral push endpoint subscriptions in memory (zero personal
chat, memory, or account data is persisted to disk). If VAPID_PUBLIC_KEY and
VAPID_PRIVATE_KEY are provided in environment variables, they are reused across
restarts; otherwise valid EC keys are generated automatically on startup.
"""

from __future__ import annotations

import asyncio
import base64
import json
import logging
from typing import Any, Dict, List, Optional

from cryptography.hazmat.primitives import serialization
from py_vapid import Vapid
from pywebpush import WebPushException, webpush

logger = logging.getLogger("scout.push")


def _export_public_key_b64(vapid: Vapid) -> str:
    raw = vapid.public_key.public_bytes(
        encoding=serialization.Encoding.X962,
        format=serialization.PublicFormat.UncompressedPoint,
    )
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


class PushService:
    """Manages Web Push subscriptions and dispatches background task notifications."""

    def __init__(
        self,
        *,
        public_key: str = "",
        private_key: str = "",
        subject: str = "mailto:scout@localhost",
    ) -> None:
        self.subject = subject or "mailto:scout@localhost"
        self._vapid: Optional[Vapid] = None
        self.public_key_b64: str = ""
        self._private_pem_str: str = ""
        # Keyed by subscription endpoint URL for deduplication
        self._subscriptions: Dict[str, Dict[str, Any]] = {}
        self._init_vapid(public_key, private_key)

    def _init_vapid(self, public_key: str, private_key: str) -> None:
        try:
            if private_key.strip():
                pem = private_key.strip().replace("\\n", "\n").encode("utf-8")
                vapid = Vapid.from_pem(pem)
                self._vapid = vapid
                self.public_key_b64 = public_key.strip() or _export_public_key_b64(vapid)
                self._private_pem_str = vapid.private_pem().decode("utf-8")
                logger.info("Web Push initialized from configured VAPID keys.")
                return
        except Exception as exc:
            logger.warning("Invalid configured VAPID keys (%s); generating ephemeral keys.", exc)

        vapid = Vapid()
        vapid.generate_keys()
        self._vapid = vapid
        self.public_key_b64 = _export_public_key_b64(vapid)
        self._private_pem_str = vapid.private_pem().decode("utf-8")
        logger.info("Web Push initialized with auto-generated VAPID keys.")

    @property
    def subscription_count(self) -> int:
        return len(self._subscriptions)

    def subscribe(self, subscription: Dict[str, Any]) -> bool:
        endpoint = str(subscription.get("endpoint") or "").strip()
        if not endpoint:
            return False
        self._subscriptions[endpoint] = subscription
        logger.info("Registered push subscription (total=%d).", len(self._subscriptions))
        return True

    def unsubscribe(self, endpoint: str) -> bool:
        ep = endpoint.strip()
        removed = self._subscriptions.pop(ep, None) is not None
        if removed:
            logger.info("Removed push subscription (total=%d).", len(self._subscriptions))
        return removed

    def _send_one_sync(self, subscription: Dict[str, Any], payload_str: str) -> bool:
        """Returns False if subscription is expired/invalid and should be pruned."""
        if not self._private_pem_str:
            return True
        try:
            webpush(
                subscription_info=subscription,
                data=payload_str,
                vapid_private_key=self._private_pem_str,
                vapid_claims={"sub": self.subject},
                ttl=60 * 60,
            )
            return True
        except WebPushException as exc:
            status = getattr(getattr(exc, "response", None), "status_code", None)
            if status in (404, 410):
                return False
            logger.debug("Web Push delivery warning (status=%s): %s", status, exc)
            return True
        except Exception as exc:
            logger.debug("Web Push send failed: %s", exc)
            return True

    async def notify_all(self, *, title: str, body: str, url: str = "/") -> int:
        if not self._subscriptions:
            return 0
        payload_str = json.dumps(
            {
                "title": title[:80],
                "body": body[:180],
                "url": url,
            },
            ensure_ascii=False,
        )
        items = list(self._subscriptions.items())
        expired: List[str] = []
        sent = 0

        for endpoint, sub in items:
            keep = await asyncio.to_thread(self._send_one_sync, sub, payload_str)
            if keep:
                sent += 1
            else:
                expired.append(endpoint)

        for endpoint in expired:
            self._subscriptions.pop(endpoint, None)

        return sent
