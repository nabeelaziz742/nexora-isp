import logging
from datetime import timedelta

from django.db import transaction
from django.utils import timezone

from communications.models import (
    CommunicationLog,
    CommunicationQueue,
)
from communications.providers.factory import ProviderFactory


logger = logging.getLogger(__name__)


class CommunicationDispatcher:
    """
    Processes pending communication queue items safely.

    Handles:
    - scheduled messages
    - retry timing
    - maximum retry attempts
    - stale PROCESSING jobs
    - provider failures
    """

    PROCESSING_TIMEOUT_MINUTES = 10
    RETRY_BACKOFF_MINUTES = 5

    @classmethod
    def dispatch_next(cls):
        """Pick the next communication that is ready to be processed."""
        now = timezone.now()

        with transaction.atomic():
            cls.recover_stale_processing(now)

            queue = (
                CommunicationQueue.objects
                .select_related("provider")
                .select_for_update(of=("self",), skip_locked=True)
                .filter(
                    status=CommunicationQueue.Status.PENDING,
                    scheduled_at__lte=now,
                    next_retry_at__isnull=True,
                )
                .order_by("priority", "created_at")
                .first()
            )

            if queue is None:
                queue = (
                    CommunicationQueue.objects
                    .select_related("provider")
                    .select_for_update(of=("self",), skip_locked=True)
                    .filter(
                        status=CommunicationQueue.Status.PENDING,
                        scheduled_at__lte=now,
                        next_retry_at__lte=now,
                    )
                    .order_by("priority", "created_at")
                    .first()
                )

            if queue is None:
                return None

            queue.status = CommunicationQueue.Status.PROCESSING
            queue.processing_started_at = now
            queue.save(update_fields=["status", "processing_started_at"])

        return cls.process(queue)

    @classmethod
    def recover_stale_processing(cls, now):
        """Recover queue items that have been stuck in PROCESSING."""
        cutoff = now - timedelta(minutes=cls.PROCESSING_TIMEOUT_MINUTES)

        stale_items = CommunicationQueue.objects.filter(
            status=CommunicationQueue.Status.PROCESSING,
            processing_started_at__lt=cutoff,
        )

        for queue in stale_items:
            queue.status = CommunicationQueue.Status.PENDING
            queue.processing_started_at = None
            queue.next_retry_at = now
            queue.last_error = "Recovered stale processing queue item."
            queue.save(
                update_fields=[
                    "status",
                    "processing_started_at",
                    "next_retry_at",
                    "last_error",
                ]
            )

    @classmethod
    def process(cls, queue):
        """Send one queue item through its configured provider."""
        try:
            provider = ProviderFactory.get(queue.provider)
            if not provider.is_configured(provider=queue.provider):
                # Fail closed without calling the external API so the
                # attempt stays visible in communication logs.
                result = cls.not_configured_result()
            else:
                result = provider.send(
                    recipient=queue.recipient,
                    subject=queue.rendered_subject,
                    message=queue.rendered_body,
                    provider=queue.provider,
                    template_message=cls.build_template_message(queue),
                )
        except Exception as exc:
            logger.exception(
                "Communication %s provider error.",
                queue.id,
            )
            result = {
                "success": False,
                "retryable": True,
                "error": "Communication provider request failed.",
                "response": {},
            }

        if result.get("success"):
            return cls.mark_success(queue, result)

        return cls.mark_failure(queue, result)

    @staticmethod
    def build_template_message(queue):
        """Approved-template details for this queue item, or None for plain text.

        Parameter values come from the queue payload (the event context) in the
        order the template declares, so they match Meta's {{1}}, {{2}}, ...
        """
        template = queue.template
        if not template or not template.whatsapp_template_name:
            return None

        payload = queue.payload if isinstance(queue.payload, dict) else {}
        return {
            "name": template.whatsapp_template_name.strip(),
            "language": (template.whatsapp_template_language or "en").strip(),
            "parameters": [
                "" if payload.get(variable) is None else str(payload.get(variable))
                for variable in (template.whatsapp_template_params or [])
            ],
        }

    @staticmethod
    def not_configured_result():
        return {
            "success": False,
            "provider_message_id": "",
            "status_code": None,
            "retryable": False,
            "response": {"status": "not_configured"},
            "error": "Communication provider is not configured.",
        }

    @classmethod
    def mark_success(cls, queue, result):
        """
        Mark a provider-accepted communication as SENT.

        Delivery/read confirmation is a separate provider webhook concern.
        """
        now = timezone.now()

        queue.status = CommunicationQueue.Status.SENT
        queue.sent_at = now
        queue.processed_at = now
        queue.processing_started_at = None
        queue.next_retry_at = None
        queue.provider_response = result.get("response", {})
        queue.save(
            update_fields=[
                "status",
                "sent_at",
                "processed_at",
                "processing_started_at",
                "next_retry_at",
                "provider_response",
            ]
        )

        updated = CommunicationLog.objects.filter(queue=queue).update(
            status=CommunicationLog.Status.SENT,
            provider_message_id=result.get("provider_message_id", ""),
            provider_response=str(result.get("response", {})),
        )
        if not updated:
            CommunicationLog.objects.create(
                organization=queue.organization,
                queue=queue,
                recipient=queue.recipient,
                subject=queue.rendered_subject,
                message=queue.rendered_body,
                status=CommunicationLog.Status.SENT,
                provider_message_id=result.get("provider_message_id", ""),
                provider_response=str(result.get("response", {})),
            )

        logger.info("Communication %s accepted by provider.", queue.id)
        return True

    @classmethod
    def mark_failure(cls, queue, result):
        """Record a failed attempt and retry only when the provider says it is retryable."""
        now = timezone.now()
        queue.attempts += 1
        queue.retry_count = queue.attempts
        queue.last_error = result.get(
            "error",
            "Communication provider failed.",
        )
        queue.error_message = queue.last_error
        queue.provider_response = result.get("response", {})
        queue.processing_started_at = None

        retryable = bool(result.get("retryable", False))
        attempts_remaining = queue.attempts < queue.max_attempts

        if retryable and attempts_remaining:
            queue.status = CommunicationQueue.Status.PENDING
            backoff_minutes = cls.RETRY_BACKOFF_MINUTES * (
                2 ** max(queue.attempts - 1, 0)
            )
            queue.next_retry_at = now + timedelta(minutes=backoff_minutes)
        else:
            queue.status = CommunicationQueue.Status.FAILED
            queue.next_retry_at = None

        queue.save(
            update_fields=[
                "attempts",
                "retry_count",
                "last_error",
                "error_message",
                "provider_response",
                "processing_started_at",
                "status",
                "next_retry_at",
            ]
        )

        updated = CommunicationLog.objects.filter(queue=queue).update(
            status=CommunicationLog.Status.FAILED,
            retry_count=queue.attempts,
            last_retry_at=now,
            error_message=queue.last_error,
            provider_response=str(queue.provider_response),
        )
        if not updated:
            CommunicationLog.objects.create(
                organization=queue.organization,
                queue=queue,
                recipient=queue.recipient,
                subject=queue.rendered_subject,
                message=queue.rendered_body,
                status=CommunicationLog.Status.FAILED,
                retry_count=queue.attempts,
                last_retry_at=now,
                error_message=queue.last_error,
                provider_response=str(queue.provider_response),
            )

        logger.error(
            "Communication %s failed: %s",
            queue.id,
            queue.last_error,
        )
        return False
