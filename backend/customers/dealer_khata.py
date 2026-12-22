"""An employee's khata: one page with everything that moves their balance.

Opening balance and the payments they collected add to it; cash handed over
(to the dealer or the ISP office) and approved expenses come off it. The last
running balance equals employee_cash_in_hand().
"""
from datetime import datetime, time
from decimal import Decimal

from django.utils import timezone
from rest_framework.exceptions import PermissionDenied
from rest_framework.response import Response

from billing.models import Payment
from customers.dealer_cash import employee_cash_in_hand
from customers.dealer_employees import _get_employee
from customers.dealer_portal import DealerPortalView, is_owner_or_admin_impersonation
from customers.models import DealerCashHandover, DealerEmployeeExpense

MAX_ENTRIES = 500


def _as_datetime(value):
    if isinstance(value, datetime):
        return value
    return timezone.make_aware(datetime.combine(value, time.min))


def employee_khata(employee) -> dict:
    org_id = employee.organization_id
    user = employee.membership.user
    entries = []

    if employee.opening_balance and employee.opening_balance > 0:
        entries.append({
            "at": employee.opening_balance_set_at or employee.created_at,
            "kind": "OPENING",
            "label": "Opening balance",
            "reference": employee.account_number,
            "amount_in": employee.opening_balance,
            "amount_out": Decimal("0.00"),
            "is_reversed": False,
        })

    payments = (
        Payment.objects.for_organization(org_id)
        .filter(collected_by_id=user.id, service_account__customer__dealer_id=employee.dealer_id)
        .select_related("service_account__customer")
        .order_by("-paid_at")[:MAX_ENTRIES]
    )
    for payment in payments:
        customer = payment.service_account.customer
        entries.append({
            "at": payment.paid_at,
            "kind": "COLLECTION",
            "label": f"Collected from {customer.full_name} ({payment.get_payment_method_display()})",
            "reference": payment.payment_number,
            "amount_in": Decimal("0.00") if payment.is_reversed else payment.amount,
            "amount_out": Decimal("0.00"),
            "is_reversed": payment.is_reversed,
            "original_amount": payment.amount,
        })

    handovers = (
        DealerCashHandover.objects.for_organization(org_id)
        .filter(employee=employee)
        .select_related("received_by")
        .order_by("-created_at")[:MAX_ENTRIES]
    )
    for handover in handovers:
        receiver = handover.received_by
        who = (receiver.get_full_name() or receiver.email) if receiver else ""
        place = "ISP office" if handover.received_by_type == DealerCashHandover.ReceivedBy.ISP else "dealer"
        entries.append({
            "at": handover.created_at,
            "kind": "HANDOVER",
            "label": f"Handed to {place}{f' ({who})' if who else ''}",
            "reference": handover.notes,
            "amount_in": Decimal("0.00"),
            "amount_out": handover.amount,
            "is_reversed": False,
        })

    expenses = (
        DealerEmployeeExpense.objects.for_organization(org_id)
        .filter(employee=employee, status=DealerEmployeeExpense.Status.APPROVED)
        .order_by("-spent_on")[:MAX_ENTRIES]
    )
    for expense in expenses:
        entries.append({
            "at": _as_datetime(expense.spent_on),
            "kind": "EXPENSE",
            "label": f"Expense: {expense.get_category_display()}",
            "reference": expense.description,
            "amount_in": Decimal("0.00"),
            "amount_out": expense.amount,
            "is_reversed": False,
        })

    # Oldest first to run the balance, then newest first for display.
    entries.sort(key=lambda item: item["at"])
    running = Decimal("0.00")
    total_in = Decimal("0.00")
    total_out = Decimal("0.00")
    for item in entries:
        running += item["amount_in"] - item["amount_out"]
        total_in += item["amount_in"]
        total_out += item["amount_out"]
        item["running_balance"] = running

    rows = [
        {
            "at": item["at"].isoformat(),
            "kind": item["kind"],
            "label": item["label"],
            "reference": item["reference"] or "",
            "amount_in": str(item["amount_in"]),
            "amount_out": str(item["amount_out"]),
            "original_amount": str(item.get("original_amount", "")),
            "is_reversed": item["is_reversed"],
            "running_balance": str(item["running_balance"]),
        }
        for item in reversed(entries)
    ]

    return {
        "employee": {
            "id": str(employee.id),
            "name": user.get_full_name() or user.email,
            "email": user.email,
            "phone": employee.phone,
            "account_number": employee.account_number,
            "is_active": employee.membership.is_active and user.is_active,
            "created_at": employee.created_at.isoformat(),
            "last_login": user.last_login.isoformat() if user.last_login else None,
        },
        "total_in": str(total_in),
        "total_out": str(total_out),
        # Same figure the rest of the portal shows; it matches the last running balance.
        "balance": str(employee_cash_in_hand(employee)),
        "entries": rows,
    }


class DealerEmployeeKhataView(DealerPortalView):
    """The dealer (or an employee who manages employees) sees any employee's
    khata; every employee can see their own."""

    def get(self, request, employee_id):
        employee = _get_employee(request, employee_id)
        acting = None if is_owner_or_admin_impersonation(request) else request.dealer_employee
        if acting is not None and acting.id != employee.id and not acting.can_manage_employees:
            raise PermissionDenied("You can only see your own khata.")
        return Response(employee_khata(employee))
