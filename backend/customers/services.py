import calendar
from dataclasses import dataclass
from datetime import date, timedelta
from decimal import Decimal, ROUND_HALF_UP
from typing import Any

from django.contrib.auth import get_user_model
from django.db import transaction
from django.utils import timezone

from billing.services import BillingDomainError, generate_service_invoice
from customers.models import (
    BillingProfile,
    Customer,
    Dealer,
    FeasibilityAssessment,
    Inquiry,
    InternetPackage,
    NotificationPreference,
    ServiceAccount,
)
from inventory.models import DeviceAssignment
from inventory.services import (
    InventoryCustodyError,
    assign_device_to_service,
)
from network.models import (
    NetworkAssignment,
    ProvisioningRequest,
)
from network.services import (
    NetworkAssignmentError,
    create_activation_network_request,
)
from tenancy.models import Organization
from tenancy.services import record_audit_log


User = get_user_model()


class CustomerActivationError(Exception):
    pass


class InquiryDomainError(Exception):
    pass


class FeasibilityDomainError(Exception):
    pass


class DealerDomainError(Exception):
    pass


@dataclass(frozen=True)
class CustomerActivationResult:
    customer: Customer
    service_account: ServiceAccount
    billing_profile: BillingProfile
    notification_preference: NotificationPreference
    network_assignment: NetworkAssignment | None = None
    provisioning_request: ProvisioningRequest | None = None
    device_assignment: DeviceAssignment | None = None
    network_password: str = ""


def _lock_organization_for_numbering(*, organization: Organization) -> Organization:
    """Serialize tenant-local customer/service number allocation."""
    return (
        Organization.objects
        .select_for_update()
        .get(id=organization.id)
    )


def generate_inquiry_number(*, organization: Organization) -> str:
    prefix = organization.code.upper()[:12]
    sequence = Inquiry.objects.for_organization(organization).count() + 1
    return f"{prefix}-INQ-{sequence:05d}"


PUBLIC_INQUIRY_DUPLICATE_WINDOW_HOURS = 24

OPEN_INQUIRY_STATUSES = [
    Inquiry.Status.NEW,
    Inquiry.Status.CONTACTED,
    Inquiry.Status.FEASIBILITY_PENDING,
    Inquiry.Status.FEASIBLE,
    Inquiry.Status.FOLLOW_UP,
]


@dataclass(frozen=True)
class PublicInquiryResult:
    inquiry: Inquiry
    created: bool


@transaction.atomic
def create_public_inquiry(
    *,
    organization: Organization,
    full_name: str,
    phone: str,
    address_line: str,
    city: str,
    area: str = "",
    email: str = "",
    preferred_package_id=None,
    connection_type: str = Inquiry.ConnectionType.FIBER,
    notes: str = "",
) -> PublicInquiryResult:
    """Record a connection request a prospect submitted from the ISP's public link.

    A repeat submission from the same phone while an inquiry is still open
    returns that inquiry instead of creating a duplicate.
    """
    if not organization.is_active:
        raise InquiryDomainError("This ISP is not accepting requests right now.")

    # Lock the tenant so concurrent submissions cannot reuse an inquiry number.
    organization = _lock_organization_for_numbering(organization=organization)

    full_name = full_name.strip()
    phone = phone.strip()
    address_line = address_line.strip()
    city = city.strip()

    if not full_name or not phone or not address_line or not city:
        raise InquiryDomainError("Name, phone, address and city are required.")

    recent_open = (
        Inquiry.objects
        .for_organization(organization)
        .filter(
            phone=phone,
            status__in=OPEN_INQUIRY_STATUSES,
            created_at__gte=timezone.now() - timedelta(hours=PUBLIC_INQUIRY_DUPLICATE_WINDOW_HOURS),
        )
        .order_by("-created_at")
        .first()
    )
    if recent_open:
        return PublicInquiryResult(inquiry=recent_open, created=False)

    preferred_package = None
    if preferred_package_id:
        try:
            preferred_package = (
                InternetPackage.objects
                .for_organization(organization)
                .get(id=preferred_package_id, is_active=True)
            )
        except InternetPackage.DoesNotExist as exc:
            raise InquiryDomainError("Selected package is not available.") from exc

    inquiry = Inquiry.objects.create(
        organization=organization,
        inquiry_number=generate_inquiry_number(organization=organization),
        full_name=full_name,
        phone=phone,
        email=email.strip().lower(),
        address_line=address_line,
        city=city,
        area=area.strip(),
        preferred_package=preferred_package,
        connection_type=connection_type,
        source=Inquiry.Source.WEBSITE,
        status=Inquiry.Status.NEW,
        notes=notes.strip(),
    )

    record_audit_log(
        organization=organization,
        actor=None,
        action="INQUIRY_SUBMITTED_ONLINE",
        resource_type="Inquiry",
        resource_id=str(inquiry.id),
        metadata={
            "inquiry_number": inquiry.inquiry_number,
            "full_name": inquiry.full_name,
            "phone": inquiry.phone,
        },
    )

    return PublicInquiryResult(inquiry=inquiry, created=True)


def generate_feasibility_number(*, organization: Organization) -> str:
    prefix = organization.code.upper()[:12]
    sequence = FeasibilityAssessment.objects.for_organization(organization).count() + 1
    return f"{prefix}-FSB-{sequence:05d}"


def generate_dealer_code(*, organization: Organization) -> str:
    prefix = organization.code.upper()[:12]
    sequence = Dealer.objects.for_organization(organization).count() + 1
    return f"{prefix}-DLR-{sequence:04d}"


def _build_customer_number(*, organization: Organization) -> str:
    prefix = organization.code.upper()[:12]

    sequence = Customer.objects.for_organization(organization).count() + 1
    number = f"{prefix}-CUST-{sequence:06d}"

    # Dealers may type manual customer IDs, so an auto number could collide with
    # one already taken. Advance the sequence until a free number is found.
    while (
        Customer.objects.for_organization(organization)
        .filter(customer_number=number)
        .exists()
    ):
        sequence += 1
        number = f"{prefix}-CUST-{sequence:06d}"

    return number


def _build_service_number(*, organization: Organization) -> str:
    prefix = organization.code.upper()[:12]

    sequence = (
        ServiceAccount.objects.for_organization(organization).count() + 1
    )

    return f"{prefix}-SRV-{sequence:06d}"



def _first_month_billing_dates(*, activated_at, due_day: int) -> tuple[date, date]:
    """Create the first invoice in the customer's activation month.

    The first invoice is generated immediately for the activation month. The
    next monthly billing run then starts the normal calendar-month cycle.
    The due date cannot be earlier than the activation date.
    """
    activation_date = timezone.localtime(activated_at).date()
    last_day = __import__("calendar").monthrange(
        activation_date.year,
        activation_date.month,
    )[1]
    safe_due_day = min(due_day, last_day)
    due_date = date(
        activation_date.year,
        activation_date.month,
        safe_due_day,
    )

    if due_date < activation_date:
        due_date = activation_date

    return activation_date, due_date


@transaction.atomic
def activate_customer_service(
    *,
    organization: Organization,
    actor: User,
    internet_package_id,
    dealer_id=None,
    customer_number: str = "",
    assigned_dealer_employee=None,
    first_name: str,
    last_name: str = "",
    phone: str,
    alternate_phone: str = "",
    email: str = "",
    address_line: str,
    area: str = "",
    city: str,
    cnic: str = "",
    nearest_location: str = "",
    billing_day: int,
    due_day: int,
    billing_cycle: str = BillingProfile.BillingCycle.MONTHLY,
    # False: no bill for the month of connection; the first bill is next month.
    bill_first_month: bool = True,
    # This connection's own monthly fee (package price less a discount), if any.
    custom_monthly_price=None,
    sms_enabled: bool = True,
    whatsapp_enabled: bool = True,
    network_node_id=None,
    network_username: str = "",
    network_password: str = "",
    network_ip_address: str | None = None,
    device_id=None,
    device_assignment_notes: str = "",
    provisioning_payload: dict[str, Any] | None = None,
    activation_metadata: dict[str, Any] | None = None,
) -> CustomerActivationResult:
    if not organization.is_active:
        raise CustomerActivationError("Organization is inactive.")

    # Lock the tenant before allocating customer/service numbers.
    # Billing uses the same organization-first lock order, preventing races
    # between concurrent activations and billing operations.
    organization = _lock_organization_for_numbering(organization=organization)

    first_name = first_name.strip()
    last_name = last_name.strip()
    phone = phone.strip()
    alternate_phone = alternate_phone.strip()
    email = email.strip().lower()
    address_line = address_line.strip()
    area = area.strip()
    city = city.strip()
    device_assignment_notes = device_assignment_notes.strip()

    if not first_name:
        raise CustomerActivationError("Customer first name is required.")

    if not phone:
        raise CustomerActivationError("Customer phone is required.")

    if not address_line:
        raise CustomerActivationError("Service address is required.")

    if not city:
        raise CustomerActivationError("Customer city is required.")

    if billing_day < 1 or billing_day > 28:
        raise CustomerActivationError("Billing day must be between 1 and 28.")

    if due_day < 1 or due_day > 28:
        raise CustomerActivationError("Due day must be between 1 and 28.")

    # The monthly run cannot make a bill whose due date is before its issue
    # date, so such a connection would silently never be billed.
    if billing_cycle != BillingProfile.BillingCycle.PREPAID and due_day < billing_day:
        raise CustomerActivationError("Due day cannot be before the billing day.")

    if billing_cycle not in BillingProfile.BillingCycle.values:
        raise CustomerActivationError("Invalid billing mode.")

    is_prepaid = billing_cycle == BillingProfile.BillingCycle.PREPAID

    dealer = None
    if dealer_id:
        try:
            dealer = Dealer.objects.for_organization(organization).get(id=dealer_id)
        except Dealer.DoesNotExist as exc:
            raise CustomerActivationError("Dealer was not found for this organization.") from exc

    try:
        internet_package = (
            InternetPackage.objects
            .for_organization(organization)
            .get(id=internet_package_id, is_active=True)
        )
    except InternetPackage.DoesNotExist as exc:
        raise CustomerActivationError(
            "Active internet package was not found for this organization."
        ) from exc

    duplicate_phone_exists = (
        Customer.objects
        .for_organization(organization)
        .filter(phone=phone)
        .exists()
    )

    if duplicate_phone_exists:
        raise CustomerActivationError(
            "A customer with this phone already exists in this organization."
        )

    # Use the customer ID typed by the dealer when present; otherwise auto-number.
    requested_number = (customer_number or "").strip()
    if requested_number:
        if (
            Customer.objects.for_organization(organization)
            .filter(customer_number__iexact=requested_number)
            .exists()
        ):
            raise CustomerActivationError(
                "A customer with this ID already exists in this organization."
            )
        resolved_customer_number = requested_number
    else:
        resolved_customer_number = _build_customer_number(organization=organization)

    customer = Customer.objects.create(
        organization=organization,
        customer_number=resolved_customer_number,
        dealer=dealer,
        assigned_dealer_employee=assigned_dealer_employee,
        first_name=first_name,
        last_name=last_name,
        phone=phone,
        alternate_phone=alternate_phone,
        email=email,
        address_line=address_line,
        area=area,
        nearest_location=nearest_location.strip(),
        city=city,
        cnic=cnic.strip(),
        is_active=True,
    )

    service_account = ServiceAccount.objects.create(
        organization=organization,
        service_number=_build_service_number(organization=organization),
        customer=customer,
        internet_package=internet_package,
        status=ServiceAccount.Status.ACTIVE,
        activated_at=timezone.now(),
        # A prepaid service is usable on its activation day; the first
        # recharge extends it, otherwise the nightly expiry run suspends it.
        expiry_date=timezone.localdate() if is_prepaid else None,
        custom_monthly_price=custom_monthly_price,
    )

    network_assignment = None
    provisioning_request = None
    device_assignment = None
    network_password = network_password if network_node_id is not None else ""

    if network_node_id is not None:
        try:
            network_result = create_activation_network_request(
                organization=organization,
                service_account=service_account,
                network_node_id=network_node_id,
                username=network_username,
                password=network_password,
                ip_address=network_ip_address,
                provisioning_payload=provisioning_payload,
            )
        except NetworkAssignmentError as exc:
            raise CustomerActivationError(str(exc)) from exc

        network_assignment = network_result.network_assignment
        provisioning_request = network_result.provisioning_request
        network_password = network_result.network_password

    if device_id is not None:
        try:
            inventory_result = assign_device_to_service(
                organization=organization,
                actor=actor,
                device_id=device_id,
                service_account_id=service_account.id,
                assignment_notes=device_assignment_notes,
            )
        except InventoryCustodyError as exc:
            raise CustomerActivationError(str(exc)) from exc

        device_assignment = inventory_result.assignment

    billing_profile = BillingProfile.objects.create(
        organization=organization,
        service_account=service_account,
        billing_cycle=billing_cycle,
        billing_day=billing_day,
        due_day=due_day,
    )

    notification_preference = NotificationPreference.objects.create(
        organization=organization,
        customer=customer,
        sms_enabled=sms_enabled,
        whatsapp_enabled=whatsapp_enabled,
    )

    # Business rule: an activated customer receives the bill for the same
    # calendar month immediately. The regular monthly billing command will
    # generate the following month and later months. The unique billing-period
    # constraint prevents the first invoice from being generated twice.
    activation_date, first_due_date = _first_month_billing_dates(
        activated_at=service_account.activated_at,
        due_day=due_day,
    )

    first_invoice_month = None if is_prepaid else activation_date.replace(day=1)
    if not is_prepaid and not bill_first_month:
        # The dealer asked to start billing next month: the monthly run skips
        # this month for this connection, and no first invoice is made now.
        first_invoice_month = (activation_date.replace(day=1) + timedelta(days=32)).replace(day=1)
        billing_profile.first_bill_month = first_invoice_month
        billing_profile.save(update_fields=["first_bill_month", "updated_at"])

    # Prepaid services are invoiced by their recharges instead.
    if not is_prepaid and bill_first_month:
        cycle_start = activation_date.replace(day=1)
        cycle_end = activation_date.replace(
            day=calendar.monthrange(
                activation_date.year,
                activation_date.month,
            )[1]
        )
        total_cycle_days = (cycle_end - cycle_start).days + 1
        active_days = max(1, (cycle_end - activation_date).days + 1)

        prorated_amount = None
        prorated_description = None
        if active_days < total_cycle_days:
            prorated_amount = (
                service_account.effective_monthly_price
                * Decimal(active_days)
                / Decimal(total_cycle_days)
            ).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
            prorated_description = (
                f"{internet_package.name} pro-rata service "
                f"({activation_date.isoformat()} to {cycle_end.isoformat()}, "
                f"{active_days}/{total_cycle_days} days)"
            )

        try:
            generate_service_invoice(
                organization=organization,
                actor=actor,
                service_account_id=service_account.id,
                billing_period_start=cycle_start,
                billing_period_end=cycle_end,
                issue_date=activation_date,
                due_date=first_due_date,
                amount_override=prorated_amount,
                line_description=prorated_description,
            )
        except BillingDomainError as exc:
            raise CustomerActivationError(
                f"Customer was not activated because the first monthly invoice could not be generated: {exc}"
            ) from exc

    record_audit_log(
        organization=organization,
        actor=actor,
        action="CUSTOMER_SERVICE_ACTIVATED",
        resource_type="ServiceAccount",
        resource_id=service_account.id,
        metadata={
            "customer_id": str(customer.id),
            "customer_number": customer.customer_number,
            "service_number": service_account.service_number,
            "internet_package_id": str(internet_package.id),
            "network_assignment_id": (
                str(network_assignment.id) if network_assignment else None
            ),
            "provisioning_request_id": (
                str(provisioning_request.id)
                if provisioning_request
                else None
            ),
            "device_assignment_id": (
                str(device_assignment.id) if device_assignment else None
            ),
            "device_id": (
                str(device_assignment.device_id)
                if device_assignment
                else None
            ),
            "activation_date": activation_date.isoformat(),
            "first_invoice_month": (
                first_invoice_month.strftime("%Y-%m") if first_invoice_month else None
            ),
            "billing_cycle": billing_cycle,
            **(activation_metadata or {}),
        },
    )

    return CustomerActivationResult(
        customer=customer,
        service_account=service_account,
        billing_profile=billing_profile,
        notification_preference=notification_preference,
        network_assignment=network_assignment,
        provisioning_request=provisioning_request,
        device_assignment=device_assignment,
        network_password=network_password,
    )


@transaction.atomic
def convert_inquiry_to_customer(
    *,
    inquiry_id,
    organization: Organization,
    actor: User,
    internet_package_id=None,
    billing_day: int | None = None,
    due_day: int = 10,
    sms_enabled: bool = True,
    whatsapp_enabled: bool = True,
    network_node_id=None,
    network_username: str = "",
    network_ip_address: str | None = None,
    device_id=None,
    device_assignment_notes: str = "",
) -> CustomerActivationResult:
    try:
        inquiry = (
            Inquiry.objects.for_organization(organization)
            .select_for_update()
            .get(id=inquiry_id)
        )
    except Inquiry.DoesNotExist as exc:
        raise InquiryDomainError("Inquiry was not found for this organization.") from exc

    if inquiry.status == Inquiry.Status.CONVERTED:
        raise InquiryDomainError("This inquiry has already been converted to a customer.")

    if inquiry.status == Inquiry.Status.CANCELLED:
        raise InquiryDomainError("Cannot convert a cancelled inquiry.")

    name_parts = inquiry.full_name.strip().split(" ", 1)
    first_name = name_parts[0]
    last_name = name_parts[1] if len(name_parts) > 1 else ""

    resolved_billing_day = billing_day or inquiry.requested_billing_day or 1
    pkg_id = internet_package_id or (inquiry.preferred_package_id if inquiry.preferred_package else None)
    if not pkg_id:
        raise InquiryDomainError("An internet package must be selected for conversion.")

    # The dealer's amount less their discount becomes the connection's own fee.
    custom_monthly_price = None
    discount = inquiry.requested_monthly_discount or Decimal("0.00")
    if inquiry.requested_monthly_amount or discount > 0:
        package = InternetPackage.objects.for_organization(organization).filter(id=pkg_id).first()
        if package is None:
            raise InquiryDomainError("Selected internet package was not found.")
        base = inquiry.requested_monthly_amount or package.monthly_price
        custom_monthly_price = base - discount
        if custom_monthly_price < Decimal("1.00"):
            raise InquiryDomainError(
                f"The dealer's discount (PKR {discount}) is not less than the amount (PKR {base})."
            )
        if custom_monthly_price == package.monthly_price:
            custom_monthly_price = None

    result = activate_customer_service(
        organization=organization,
        actor=actor,
        internet_package_id=pkg_id,
        dealer_id=inquiry.dealer_id if inquiry.dealer else None,
        customer_number=inquiry.requested_customer_number,
        assigned_dealer_employee=inquiry.requested_dealer_employee,
        first_name=first_name,
        last_name=last_name,
        phone=inquiry.phone,
        alternate_phone=inquiry.alternate_phone,
        email=inquiry.email,
        address_line=inquiry.address_line,
        area=inquiry.area,
        city=inquiry.city,
        cnic=inquiry.cnic,
        nearest_location=inquiry.nearest_location,
        # The office's choice wins; otherwise the day the dealer asked for.
        billing_day=resolved_billing_day,
        # A bill is due on or after the day it is made: a week later by default.
        due_day=due_day if due_day >= resolved_billing_day else min(resolved_billing_day + 7, 28),
        bill_first_month=inquiry.bill_from_this_month,
        custom_monthly_price=custom_monthly_price,
        # A dealer on datewise billing gets renew (prepaid) customers.
        billing_cycle=(
            BillingProfile.BillingCycle.PREPAID
            if inquiry.dealer_id and inquiry.dealer.billing_mode == Dealer.BillingMode.DATEWISE
            else BillingProfile.BillingCycle.MONTHLY
        ),
        sms_enabled=sms_enabled,
        whatsapp_enabled=whatsapp_enabled,
        network_node_id=network_node_id,
        network_username=network_username,
        network_ip_address=network_ip_address,
        device_id=device_id,
        device_assignment_notes=device_assignment_notes,
    )

    inquiry.converted_customer = result.customer
    inquiry.converted_at = timezone.now()
    inquiry.status = Inquiry.Status.CONVERTED
    inquiry.save(update_fields=["converted_customer", "converted_at", "status", "updated_at"])

    record_audit_log(
        organization=organization,
        actor=actor,
        action="INQUIRY_CONVERTED",
        resource_type="Inquiry",
        resource_id=str(inquiry.id),
        metadata={
            "customer_id": str(result.customer.id),
            "customer_number": result.customer.customer_number,
            "service_number": result.service_account.service_number,
        },
    )

    return result

