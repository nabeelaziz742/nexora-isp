from datetime import timedelta

from django.db.models import Count, Q
from django.utils import timezone

from notifications.models import NotificationJob

from .models import (
    CommunicationAutomation,
    CommunicationLog,
    CommunicationProvider,
    CommunicationQueue,
    CommunicationSchedule,
    CommunicationTemplate,
)


def _linked_notification_job_ids(organization) -> set[str]:
    linked: set[str] = set()
    for payload in (
        CommunicationLog.objects.filter(organization=organization)
        .exclude(queue__isnull=True)
        .values_list("queue__payload", flat=True)
    ):
        if isinstance(payload, dict) and payload.get("notification_job_id"):
            linked.add(str(payload["notification_job_id"]))
    return linked


def _unlinked_notification_jobs(organization):
    linked_ids = _linked_notification_job_ids(organization)
    qs = NotificationJob.objects.for_organization(organization).select_related("customer")
    if linked_ids:
        qs = qs.exclude(id__in=linked_ids)
    # Exclude cancelled notification placeholders where an automation delivered instead.
    return qs.exclude(
        status=NotificationJob.Status.CANCELLED,
        failure_reason="Delivered by communication automation.",
    )


def get_unified_communication_logs(organization, *, limit: int | None = None) -> list[dict]:
    """Return combined CommunicationLog rows and unlinked NotificationJob records."""
    logs_qs = (
        CommunicationLog.objects.filter(organization=organization)
        .select_related("queue", "queue__customer", "queue__template", "queue__provider")
        .order_by("-created_at")
    )
    if limit is not None:
        logs_qs = logs_qs[:limit]

    entries: list[dict] = []
    for log in logs_qs:
        q = log.queue
        entries.append({
            "id": str(log.id),
            "customer_name": q.customer.full_name if q and q.customer_id else None,
            "template_name": q.template.name if q and q.template_id else None,
            "communication_provider_name": q.provider.name if q and q.provider_id else None,
            "provider_type": q.provider.provider_type if q and q.provider_id else None,
            "is_connected": q.provider.is_connected if q and q.provider_id else False,
            "recipient": log.recipient,
            "subject": log.subject,
            "message": log.message,
            "status": log.status,
            "provider_response": log.provider_response,
            "provider_response_code": log.provider_response_code,
            "error_message": log.error_message,
            "retry_count": log.retry_count,
            "delivered_at": log.delivered_at.isoformat() if log.delivered_at else None,
            "created_at": log.created_at.isoformat(),
            "_sort_dt": log.created_at,
            "source": "log",
            "can_retry": bool(q is not None and log.status == CommunicationLog.Status.FAILED),
        })

    jobs_qs = _unlinked_notification_jobs(organization).order_by("-created_at")
    if limit is not None:
        jobs_qs = jobs_qs[:limit]

    for job in jobs_qs:
        channel_label = job.get_channel_display() if hasattr(job, "get_channel_display") else job.channel
        entries.append({
            "id": f"job:{job.id}",
            "customer_name": job.customer.full_name if job.customer_id else None,
            "template_name": job.event_type.replace("_", " ").title(),
            "communication_provider_name": channel_label,
            "provider_type": job.channel,
            "is_connected": False,
            "recipient": job.recipient,
            "subject": job.subject,
            "message": job.message,
            "status": job.status,
            "provider_response": job.failure_reason or job.provider_name or "",
            "provider_response_code": "",
            "error_message": job.failure_reason,
            "retry_count": job.attempt_count,
            "delivered_at": job.sent_at.isoformat() if job.sent_at else None,
            "created_at": job.created_at.isoformat(),
            "_sort_dt": job.created_at,
            "source": "notification_job",
            "can_retry": False,
        })

    entries.sort(key=lambda item: item["_sort_dt"], reverse=True)
    if limit is not None:
        entries = entries[:limit]
    for item in entries:
        item.pop("_sort_dt", None)
    return entries


def get_communication_dashboard_summary(organization):
    now = timezone.localtime()
    today = now.date()
    month_start = today.replace(day=1)

    queue = CommunicationQueue.objects.filter(organization=organization)
    logs = CommunicationLog.objects.filter(organization=organization)
    unlinked_jobs = _unlinked_notification_jobs(organization)
    providers = CommunicationProvider.objects.filter(organization=organization)
    automations_qs = CommunicationAutomation.objects.filter(organization=organization)
    schedules_qs = (
        CommunicationSchedule.objects.filter(organization=organization)
        .select_related("automation", "automation__template__communication_provider")
        .order_by("next_run")
    )

    log_delivered = logs.filter(
        status__in=[
            CommunicationLog.Status.SENT,
            CommunicationLog.Status.DELIVERED,
            CommunicationLog.Status.READ,
        ],
    ).count()
    job_delivered = unlinked_jobs.filter(status=NotificationJob.Status.SENT).count()
    delivered = log_delivered + job_delivered

    log_failed = logs.filter(status=CommunicationLog.Status.FAILED).count()
    job_failed = unlinked_jobs.filter(status=NotificationJob.Status.FAILED).count()
    failed = log_failed + job_failed

    queue_pending = queue.filter(
        status__in=[CommunicationQueue.Status.PENDING, CommunicationQueue.Status.PROCESSING],
    ).count()
    job_pending = unlinked_jobs.filter(
        status__in=[NotificationJob.Status.PENDING, NotificationJob.Status.PROCESSING],
    ).count()
    pending = queue_pending + job_pending

    messages_today = (
        queue.filter(created_at__date=today).count()
        + unlinked_jobs.filter(created_at__date=today).count()
    )

    completed = delivered + failed
    success_rate = round((delivered / completed) * 100, 1) if completed else 0

    # Broadcast batches (queue rows created via BroadcastAPIView store payload["audience"])
    broadcast_rows = list(
        queue.filter(payload__has_key="audience")
        .values("rendered_subject", "payload", "status", "created_at")
        .order_by("-created_at")[:500]
    )
    month_batches = set()
    recent_broadcast_map: dict[tuple[str, str], dict] = {}
    for row in broadcast_rows:
        dt_local = timezone.localtime(row["created_at"])
        minute_key = dt_local.strftime("%Y-%m-%d %H:%M")
        title = row["rendered_subject"] or "Broadcast"
        if dt_local.date() >= month_start:
            month_batches.add((title, minute_key))
        key = (title, minute_key)
        bucket = recent_broadcast_map.setdefault(
            key,
            {
                "title": title,
                "audience": str((row["payload"] or {}).get("audience", "CUSTOMERS")).replace("_", " ").title(),
                "count": 0,
                "sent": 0,
                "failed": 0,
                "pending": 0,
                "created_at": dt_local.isoformat(),
            },
        )
        bucket["count"] += 1
        if row["status"] == CommunicationQueue.Status.SENT:
            bucket["sent"] += 1
        elif row["status"] == CommunicationQueue.Status.FAILED:
            bucket["failed"] += 1
        elif row["status"] in (CommunicationQueue.Status.PENDING, CommunicationQueue.Status.PROCESSING):
            bucket["pending"] += 1

    recent_broadcasts = []
    for bucket in list(recent_broadcast_map.values())[:5]:
        if bucket["pending"] > 0:
            status_label = "Queued"
        elif bucket["failed"] > 0 and bucket["sent"] == 0:
            status_label = "Failed"
        else:
            status_label = "Completed"
        recent_broadcasts.append({
            "title": bucket["title"],
            "audience": f"{bucket['count']} Customer(s) · {bucket['audience']}",
            "status": status_label,
            "created_at": bucket["created_at"],
        })

    # Provider details & usage distribution
    channel_counts = {"WHATSAPP": 0, "SMS": 0, "EMAIL": 0}
    for item in queue.values("provider__provider_type").annotate(total=Count("id")):
        ptype = item["provider__provider_type"]
        if ptype in channel_counts:
            channel_counts[ptype] += item["total"]
    for item in unlinked_jobs.values("channel").annotate(total=Count("id")):
        ch = item["channel"]
        if ch in channel_counts:
            channel_counts[ch] += item["total"]

    total_usage = sum(channel_counts.values())
    usage_distribution = [
        {
            "name": "WhatsApp",
            "count": channel_counts["WHATSAPP"],
            "value": round((channel_counts["WHATSAPP"] / total_usage) * 100) if total_usage else 0,
        },
        {
            "name": "SMS",
            "count": channel_counts["SMS"],
            "value": round((channel_counts["SMS"] / total_usage) * 100) if total_usage else 0,
        },
        {
            "name": "Email",
            "count": channel_counts["EMAIL"],
            "value": round((channel_counts["EMAIL"] / total_usage) * 100) if total_usage else 0,
        },
    ]

    provider_details = []
    for ptype, label in (
        (CommunicationProvider.ProviderType.WHATSAPP, "WhatsApp"),
        (CommunicationProvider.ProviderType.SMS, "SMS"),
        (CommunicationProvider.ProviderType.EMAIL, "Email"),
    ):
        prov = (
            providers.filter(provider_type=ptype)
            .order_by("-is_connected", "-status", "-is_default", "created_at")
            .first()
        )
        connected = bool(
            prov and prov.status == CommunicationProvider.Status.ACTIVE and prov.is_connected
        )
        provider_details.append({
            "provider_type": ptype,
            "label": label,
            "name": prov.name if prov else "Not configured",
            "is_connected": connected,
            "status": prov.status if prov else "NOT_CONFIGURED",
            "last_health_check": prov.last_health_check.isoformat() if prov and prov.last_health_check else None,
            "messages_count": channel_counts[ptype],
        })

    # 7-day trend (local dates from today - 6 days to today)
    start_7d = today - timedelta(days=6)
    day_counts: dict[str, int] = {(start_7d + timedelta(days=i)).isoformat(): 0 for i in range(7)}
    for dt in queue.filter(created_at__date__gte=start_7d).values_list("created_at", flat=True):
        key = timezone.localtime(dt).date().isoformat()
        if key in day_counts:
            day_counts[key] += 1
    for dt in unlinked_jobs.filter(created_at__date__gte=start_7d).values_list("created_at", flat=True):
        key = timezone.localtime(dt).date().isoformat()
        if key in day_counts:
            day_counts[key] += 1

    delivery_trend = []
    for i in range(7):
        d = start_7d + timedelta(days=i)
        delivery_trend.append({
            "day": d.strftime("%a"),
            "date": d.isoformat(),
            "messages": day_counts[d.isoformat()],
        })

    active_automations = automations_qs.filter(is_enabled=True).count()
    disabled_automations = automations_qs.filter(is_enabled=False).count()
    executed_today = automations_qs.filter(last_executed_at__date=today).count()

    recent_logs = get_unified_communication_logs(organization, limit=8)
    recent_activity = [
        {
            "id": item["id"],
            "customer": item["customer_name"] or item["recipient"] or "Subscriber",
            "type": item["template_name"] or item["subject"] or "Notification",
            "provider": item["communication_provider_name"] or item["provider_type"] or "System",
            "status": item["status"],
            "created_at": item["created_at"],
        }
        for item in recent_logs
    ]

    schedules = [
        {
            "id": str(s.id),
            "title": s.automation.name if s.automation_id else "Scheduled Job",
            "frequency": s.frequency,
            "next_run": s.next_run.isoformat() if s.next_run else None,
            "last_run": s.last_run.isoformat() if s.last_run else None,
            "is_enabled": s.is_enabled,
        }
        for s in schedules_qs[:8]
    ]

    return {
        "messages_today": messages_today,
        "delivered": delivered,
        "accepted": delivered,
        "failed": failed,
        "pending": pending,
        "scheduled_jobs": schedules_qs.filter(is_enabled=True).count(),
        "templates": CommunicationTemplate.objects.filter(
            organization=organization,
            status=CommunicationTemplate.Status.ACTIVE,
        ).count(),
        "success_rate": success_rate,
        "broadcasts_this_month": len(month_batches),
        "automations": {
            "active": active_automations,
            "disabled": disabled_automations,
            "executed_today": executed_today,
            "queued": queue_pending,
        },
        "providers": {
            "whatsapp": any(p["provider_type"] == "WHATSAPP" and p["is_connected"] for p in provider_details),
            "sms": any(p["provider_type"] == "SMS" and p["is_connected"] for p in provider_details),
            "email": any(p["provider_type"] == "EMAIL" and p["is_connected"] for p in provider_details),
        },
        "provider_details": provider_details,
        "usage_distribution": usage_distribution,
        "delivery_trend": delivery_trend,
        "recent_activity": recent_activity,
        "recent_broadcasts": recent_broadcasts,
        "schedules": schedules,
    }


def get_templates(organization):
    return CommunicationTemplate.objects.filter(organization=organization)


def get_logs(organization):
    return CommunicationLog.objects.filter(
        organization=organization,
    ).select_related("queue")


def get_provider_status(organization):
    return CommunicationProvider.objects.filter(organization=organization)


def get_schedules(organization):
    return CommunicationSchedule.objects.filter(organization=organization)
