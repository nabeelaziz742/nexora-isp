"""Charges on a complaint: an item fitted while fixing it (a charger, say).

The customer pays in cash now, or with the next bill. Either way the charge
is its own invoice, so it shows in the customer's balance and ledger; a cash
charge is paid against that invoice straight away and counts in the
collector's balance like any other payment.
"""
import calendar
from datetime import date, timedelta
from decimal import Decimal

from django.db import transaction
from django.utils import timezone
from rest_framework import serializers, status
from rest_framework.exceptions import NotFound, PermissionDenied, ValidationError
from rest_framework.response import Response

from billing.models import Invoice
from billing.services import BillingDomainError, generate_custom_invoice, record_payment_with_allocations
from customers.dealer_portal import (
    DEALER_PAYMENT_METHODS,
    DealerPortalView,
    _resolve_collector,
    is_owner_or_admin_impersonation,
)
from support.models import Complaint, ComplaintCharge, ComplaintTimeline
from tenancy.services import record_audit_log


def charge_row(charge: ComplaintCharge) -> dict:
    return {
        "id": str(charge.id),
        "description": charge.description,
        "quantity": charge.quantity,
        "unit_price": str(charge.unit_price),
        "amount": str(charge.amount),
        "settle_mode": charge.settle_mode,
        "settle_mode_label": charge.get_settle_mode_display(),
        "invoice_number": charge.invoice.invoice_number if charge.invoice_id else "",
        "payment_number": charge.payment.payment_number if charge.payment_id else "",
        "created_at": charge.created_at.isoformat(),
    }


def _next_bill_due_date(service, today: date) -> date:
    """The due date of next month's bill, so the charge is paid with it."""
    first_next = (today.replace(day=1) + timedelta(days=32)).replace(day=1)
    profile = getattr(service, "billing_profile", None)
    wanted = (profile.due_day if profile else None) or 10
    last_day = calendar.monthrange(first_next.year, first_next.month)[1]
    return first_next.replace(day=min(wanted, last_day))


def _free_period(organization, service, today: date) -> tuple[date, date]:
    """A billing period no other invoice of this connection uses (one invoice
    per connection and period is enforced by the database)."""
    for extra_days in range(0, 60):
        end = today + timedelta(days=extra_days)
        taken = (
            Invoice.objects.for_organization(organization)
            .filter(service_account=service, billing_period_start=today, billing_period_end=end)
            .exists()
        )
        if not taken:
            return today, end
    raise ValidationError({"detail": "Too many charges on this connection today. Try again tomorrow."})


@transaction.atomic
def add_complaint_charge(*, request, complaint: Complaint, data: dict) -> ComplaintCharge:
    organization = request.organization
    service = complaint.service_account
    if service is None:
        service = complaint.customer.service_accounts.order_by("service_number").first()
    if service is None:
        raise ValidationError({"detail": "This customer has no connection to bill."})

    quantity = data["quantity"]
    unit_price = data["unit_price"]
    amount = (unit_price * quantity).quantize(Decimal("0.01"))
    mode = data["settle_mode"]
    today = timezone.localdate()
    due_date = today if mode == ComplaintCharge.SettleMode.CASH_NOW else _next_bill_due_date(service, today)
    period_start, period_end = _free_period(organization, service, today)
    description = data["description"].strip()

    try:
        invoice = generate_custom_invoice(
            organization=organization,
            actor=request.user,
            service_account_id=service.id,
            billing_period_start=period_start,
            billing_period_end=period_end,
            issue_date=today,
            due_date=due_date,
            line_items=[{
                "description": f"{description} (complaint {complaint.complaint_number})",
                "quantity": quantity,
                "unit_price": unit_price,
                "amount": amount,
            }],
            notes=f"Complaint charge, {ComplaintCharge.SettleMode(mode).label.lower()}",
        )
        payment = None
        if mode == ComplaintCharge.SettleMode.CASH_NOW:
            invoice.refresh_from_db()
            to_pay = invoice.outstanding_amount
            if to_pay > 0:
                payment = record_payment_with_allocations(
                    organization=organization,
                    actor=request.user,
                    service_account_id=service.id,
                    amount=to_pay,
                    payment_method=data["payment_method"],
                    reference=complaint.complaint_number,
                    notes=f"Paid for {description} (complaint {complaint.complaint_number}).",
                    allocations=[{"invoice_id": invoice.id, "amount": to_pay}],
                    collected_by=_resolve_collector(request, data.get("collected_by_employee")),
                )
    except BillingDomainError as exc:
        raise ValidationError({"detail": str(exc)}) from exc

    charge = ComplaintCharge.objects.create(
        organization=organization,
        complaint=complaint,
        description=description,
        quantity=quantity,
        unit_price=unit_price,
        amount=amount,
        settle_mode=mode,
        invoice=invoice,
        payment=payment,
        created_by=request.user,
    )
    ComplaintTimeline.objects.create(
        organization=organization,
        complaint=complaint,
        event_type="CHARGE_ADDED",
        actor=request.user,
        new_value=mode,
        summary=f"{description} x{quantity}: PKR {amount} ({charge.get_settle_mode_display().lower()})",
        metadata={"invoice_number": invoice.invoice_number, "payment_number": payment.payment_number if payment else None},
    )
    record_audit_log(
        organization=organization,
        actor=request.user,
        action="DEALER_COMPLAINT_CHARGE_ADDED",
        resource_type="Complaint",
        resource_id=str(complaint.id),
        metadata={
            "dealer_code": request.dealer.dealer_code,
            "complaint_number": complaint.complaint_number,
            "description": description,
            "amount": str(amount),
            "settle_mode": mode,
            "invoice_number": invoice.invoice_number,
        },
    )
    return charge


class ComplaintChargeSerializer(serializers.Serializer):
    description = serializers.CharField(max_length=200)
    quantity = serializers.IntegerField(min_value=1, max_value=100, default=1)
    unit_price = serializers.DecimalField(max_digits=12, decimal_places=2, min_value=Decimal("1.00"))
    settle_mode = serializers.ChoiceField(choices=ComplaintCharge.SettleMode.choices)
    payment_method = serializers.ChoiceField(
        choices=[(m.value, m.label) for m in DEALER_PAYMENT_METHODS], required=False, default="CASH"
    )
    collected_by_employee = serializers.UUIDField(required=False, allow_null=True, default=None)

    def validate_description(self, value):
        cleaned = value.strip()
        if not cleaned:
            raise serializers.ValidationError("Write what was fitted, e.g. Charger.")
        return cleaned


class DealerComplaintChargeView(DealerPortalView):
    required_rights = ("can_manage_complaints",)

    def post(self, request, complaint_id):
        employee = None if is_owner_or_admin_impersonation(request) else request.dealer_employee
        complaint = (
            Complaint.objects.for_organization(request.organization)
            .filter(id=complaint_id, customer__dealer=request.dealer)
            .select_related("customer", "service_account__billing_profile")
            .first()
        )
        if complaint is None:
            raise NotFound("Complaint was not found for your account.")
        if employee is not None and not employee.can_view_all_customers:
            if complaint.customer.assigned_dealer_employee_id != employee.id:
                raise NotFound("Complaint was not found for your account.")
        if complaint.status == Complaint.Status.CANCELLED:
            raise ValidationError({"detail": "This complaint was cancelled."})

        serializer = ComplaintChargeSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        if (
            data["settle_mode"] == ComplaintCharge.SettleMode.CASH_NOW
            and employee is not None
            and not employee.can_collect_payments
        ):
            raise PermissionDenied("You are not allowed to take payments.")

        charge = add_complaint_charge(request=request, complaint=complaint, data=data)
        return Response({"charge": charge_row(charge)}, status=status.HTTP_201_CREATED)
