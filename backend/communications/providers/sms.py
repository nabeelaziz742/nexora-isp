import logging

import requests

from .base import BaseCommunicationProvider

logger = logging.getLogger(__name__)

TEXTBEE_DEFAULT_URL = "https://api.textbee.dev"


def normalize_pk_number(recipient) -> str:
    """03001234567 / 923001234567 / +92 300 1234567 -> +923001234567."""
    number = "".join(ch for ch in str(recipient) if ch.isdigit() or ch == "+")
    if number.startswith("+"):
        return number
    if number.startswith("00"):
        return "+" + number[2:]
    if number.startswith("0"):
        return "+92" + number[1:]
    if number.startswith("92"):
        return "+" + number
    return "+" + number


class SMSProvider(BaseCommunicationProvider):
    """SMS through textbee: an Android phone with a SIM sends the messages.

    Provider fields used: access_token = textbee API key, phone_number_id =
    textbee device ID (optional; the default device is used when empty),
    api_url = textbee API base (defaults to https://api.textbee.dev).
    Fails closed: nothing is reported as sent unless textbee accepted it.
    """

    @staticmethod
    def _base_url(provider) -> str:
        return (getattr(provider, "api_url", "") or TEXTBEE_DEFAULT_URL).rstrip("/")

    @staticmethod
    def _headers(provider) -> dict:
        return {"x-api-key": getattr(provider, "access_token", ""), "Content-Type": "application/json"}

    def is_configured(self, *, provider):
        return bool(getattr(provider, "is_connected", False) and getattr(provider, "access_token", ""))

    def health_check(self, *, provider):
        if not getattr(provider, "access_token", ""):
            return {"success": False, "message": "SMS API key is required."}
        try:
            response = requests.get(
                f"{self._base_url(provider)}/api/v1/gateway/devices",
                headers=self._headers(provider),
                timeout=15,
            )
        except requests.RequestException:
            logger.exception("SMS provider health check failed.")
            return {"success": False, "message": "SMS gateway is unreachable."}
        if response.status_code in (401, 403):
            return {"success": False, "message": "SMS API key was rejected."}
        if not response.ok:
            return {"success": False, "message": f"SMS gateway answered with status {response.status_code}."}
        try:
            data = response.json()
        except ValueError:
            data = {}
        devices = data.get("data") if isinstance(data, dict) else None
        count = len(devices) if isinstance(devices, list) else None
        if count == 0:
            return {"success": False, "message": "API key works, but no phone is registered in textbee yet."}
        return {
            "success": True,
            "message": "SMS gateway is reachable." + (f" {count} phone(s) registered." if count else ""),
            "devices": count,
        }

    def send(self, *, recipient, subject="", message="", provider, template_message=None):
        if not getattr(provider, "access_token", ""):
            return {
                "success": False,
                "provider_message_id": "",
                "status_code": None,
                "retryable": False,
                "response": {"status": "not_configured"},
                "error": "SMS provider is not configured.",
            }
        if not message:
            return {
                "success": False,
                "provider_message_id": "",
                "status_code": None,
                "retryable": False,
                "response": {},
                "error": "Message cannot be empty.",
            }

        payload = {"recipients": [normalize_pk_number(recipient)], "message": message}
        device_id = getattr(provider, "phone_number_id", "")
        if device_id:
            payload["deviceId"] = device_id

        try:
            response = requests.post(
                f"{self._base_url(provider)}/api/v1/gateway/send-sms",
                headers=self._headers(provider),
                json=payload,
                timeout=30,
            )
        except requests.RequestException:
            logger.exception("SMS provider request failed unexpectedly.")
            return {
                "success": False,
                "provider_message_id": "",
                "status_code": None,
                "retryable": True,
                "response": {},
                "error": "SMS gateway is unreachable.",
            }

        try:
            data = response.json()
        except ValueError:
            data = {}
        body = data.get("data") if isinstance(data, dict) and isinstance(data.get("data"), dict) else {}
        message_id = str(body.get("smsBatchId") or body.get("id") or body.get("_id") or "")

        if not response.ok:
            error = ""
            if isinstance(data, dict):
                error = str(data.get("message") or data.get("error") or "")
            logger.warning("SMS provider request failed with status %s", response.status_code)
            return {
                "success": False,
                "provider_message_id": "",
                "status_code": response.status_code,
                "retryable": response.status_code in {429, 500, 502, 503, 504},
                "response": {"status_code": response.status_code},
                "error": error[:250] or "SMS gateway rejected the message.",
            }

        return {
            "success": True,
            "provider_message_id": message_id,
            "status_code": response.status_code,
            "retryable": False,
            "response": {"batch_id": message_id} if message_id else {},
            "error": "",
        }
