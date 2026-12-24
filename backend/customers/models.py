import uuid
from decimal import Decimal

from django.conf import settings
from django.db import models

from tenancy.base_models import TenantScopedModel



class Country(TenantScopedModel):
    id = models.UUIDField(
        primary_key=True,
        default=uuid.uuid4,
        editable=False,
    )

    name = models.CharField(
        max_length=150,
    )

    code = models.CharField(
        max_length=10,
    )

    is_active = models.BooleanField(
        default=True,
    )

    created_at = models.DateTimeField(
        auto_now_add=True,
    )

    updated_at = models.DateTimeField(
        auto_now=True,
    )

    class Meta:
        db_table = "customers_country"
        ordering = ["name"]

        constraints = [
            models.UniqueConstraint(
                fields=["organization", "code"],
                name="unique_country_code_per_org",
            ),
        ]

    def __str__(self):
        return f"{self.name} ({self.code})"


class City(TenantScopedModel):
    id = models.UUIDField(
        primary_key=True,
        default=uuid.uuid4,
        editable=False,
    )

    country = models.ForeignKey(
        Country,
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="cities",
    )

    name = models.CharField(
        max_length=150,
    )

    code = models.CharField(
        max_length=50,
        blank=True,
    )

    is_active = models.BooleanField(
        default=True,
    )

    created_at = models.DateTimeField(
        auto_now_add=True,
    )

    updated_at = models.DateTimeField(
        auto_now=True,
    )

    class Meta:
        db_table = "customers_city"
        ordering = ["name"]

        constraints = [
            models.UniqueConstraint(
                fields=["organization", "name"],
                name="unique_city_name_per_org",
            ),
        ]

    def __str__(self):
        return self.name


class Area(TenantScopedModel):
    id = models.UUIDField(
        primary_key=True,
        default=uuid.uuid4,
        editable=False,
    )

    city = models.ForeignKey(
        City,
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="areas",
    )

    name = models.CharField(
        max_length=150,
    )

    code = models.CharField(
        max_length=50,
        blank=True,
    )

    postal_code = models.CharField(
        max_length=20,
        blank=True,
    )

    is_active = models.BooleanField(
        default=True,
    )

    created_at = models.DateTimeField(
        auto_now_add=True,
    )

    updated_at = models.DateTimeField(
        auto_now=True,
    )

    class Meta:
        db_table = "customers_area"
        ordering = ["name"]

        constraints = [
            models.UniqueConstraint(
                fields=["organization", "city", "name"],
                name="unique_area_name_per_city_org",
            ),
        ]

    def __str__(self):
        return f"{self.name} - {self.city.name if self.city else ''}"


class Dealer(TenantScopedModel):
    class Status(models.TextChoices):
        ACTIVE = "ACTIVE", "Active"
        INACTIVE = "INACTIVE", "Inactive"
        SUSPENDED = "SUSPENDED", "Suspended"
        TERMINATED = "TERMINATED", "Terminated"

    class CommissionType(models.TextChoices):
        PERCENTAGE = "PERCENTAGE", "Percentage of Revenue"
        FLAT_PER_USER = "FLAT_PER_USER", "Flat Rate Per Subscriber"
        MONTHLY_SLAB = "MONTHLY_SLAB", "Monthly Fixed by Active Users"

    id = models.UUIDField(
        primary_key=True,
        default=uuid.uuid4,
        editable=False,
    )

    dealer_code = models.CharField(
        max_length=50,
    )

    name = models.CharField(
        max_length=150,
    )

    company_name = models.CharField(
        max_length=200,
        blank=True,
    )

    cnic = models.CharField(
        max_length=50,
        blank=True,
    )

    phone = models.CharField(
        max_length=30,
    )

    alternate_phone = models.CharField(
        max_length=30,
        blank=True,
    )

    email = models.EmailField(
        blank=True,
    )

    address_line = models.TextField(
        blank=True,
    )

    country = models.ForeignKey(
        Country,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
    )

    city = models.CharField(
        max_length=150,
        blank=True,
    )

    area = models.CharField(
        max_length=150,
        blank=True,
    )

    assigned_area = models.ForeignKey(
        Area,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="dealers",
    )

    commission_rate_percentage = models.DecimalField(
        max_digits=5,
        decimal_places=2,
        default=0.00,
    )

    commission_type = models.CharField(
        max_length=30,
        choices=CommissionType.choices,
        default=CommissionType.PERCENTAGE,
    )

    # A sub dealer works under this dealer. The ISP pays only the parent
    # dealer, whose active users include the sub dealers' ones; the parent
    # pays its sub dealers itself.
    parent_dealer = models.ForeignKey(
        "self",
        null=True,
        blank=True,
        on_delete=models.PROTECT,
        related_name="sub_dealers",
    )

    joining_date = models.DateField()

    status = models.CharField(
        max_length=30,
        choices=Status.choices,
        default=Status.ACTIVE,
    )

    notes = models.TextField(
        blank=True,
    )

    class BillingMode(models.TextChoices):
        # Every customer gets a monthly bill (on the billing day, the 1st by default).
        AUTO = "AUTO", "Auto bill every month"
        # Customers renew: they pay for a month at a time and run until expiry (prepaid).
        DATEWISE = "DATEWISE", "Datewise (renew customers)"

    # Applies to the dealer's new customers. Only the ISP decides whether the
    # dealer may change it, and whether the dealer may set a customer's own fee.
    billing_mode = models.CharField(
        max_length=20,
        choices=BillingMode.choices,
        default=BillingMode.AUTO,
    )
    allow_billing_mode_change = models.BooleanField(default=False)
    allow_custom_fee = models.BooleanField(default=False)

    # Printed on the dealer's bills and receipts.
    receipt_header = models.CharField(max_length=150, blank=True, default="")
    receipt_slug = models.CharField(max_length=255, blank=True, default="")
    account_details = models.TextField(blank=True, default="")
    show_receipt = models.BooleanField(default=True)

    # Login for the dealer portal; null until the ISP creates one.
    portal_membership = models.OneToOneField(
        "tenancy.OrganizationMembership",
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="dealer_account",
    )

    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="created_dealers",
    )

    created_at = models.DateTimeField(
        auto_now_add=True,
    )

    updated_at = models.DateTimeField(
        auto_now=True,
    )

    class Meta:
        db_table = "customers_dealer"
        ordering = ["-created_at"]

        constraints = [
            models.UniqueConstraint(
                fields=["organization", "dealer_code"],
                name="unique_dealer_code_per_org",
            ),
        ]

        indexes = [
            models.Index(
                fields=["organization", "status"],
                name="dealer_org_status_idx",
            ),
            models.Index(
                fields=["organization", "phone"],
                name="dealer_org_phone_idx",
            ),
        ]

    def __str__(self):
        return f"{self.dealer_code} - {self.name}"


class Customer(TenantScopedModel):
    id = models.UUIDField(
        primary_key=True,
        default=uuid.uuid4,
        editable=False,
    )

    customer_number = models.CharField(
        max_length=50,
    )

    dealer = models.ForeignKey(
        Dealer,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="customers",
    )

    assigned_dealer_employee = models.ForeignKey(
        "DealerEmployee",
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="assigned_customers",
    )

    first_name = models.CharField(
        max_length=150,
    )

    last_name = models.CharField(
        max_length=150,
        blank=True,
    )

    phone = models.CharField(
        max_length=30,
    )

    alternate_phone = models.CharField(
        max_length=30,
        blank=True,
    )

    email = models.EmailField(
        blank=True,
    )

    address_line = models.CharField(
        max_length=255,
    )

    area = models.CharField(
        max_length=150,
        blank=True,
    )

    # A landmark that helps a technician find the house ("near Jamia Masjid").
    nearest_location = models.CharField(
        max_length=255,
        blank=True,
        default="",
    )

    city = models.CharField(
        max_length=150,
    )

    cnic = models.CharField(
        max_length=20,
        blank=True,
    )

    # Customer ID in the ISP's previous software, kept when migrating records.
    legacy_id = models.CharField(
        max_length=100,
        blank=True,
    )

    is_active = models.BooleanField(
        default=True,
    )

    created_at = models.DateTimeField(
        auto_now_add=True,
    )

    updated_at = models.DateTimeField(
        auto_now=True,
    )


    class Meta:
        db_table = "customers_customer"
        ordering = ["-created_at"]

        constraints = [
            models.UniqueConstraint(
                fields=["organization", "customer_number"],
                name="unique_customer_number_per_org",
            ),
        ]

        indexes = [
            models.Index(
                fields=["organization", "phone"],
                name="customer_org_phone_idx",
            ),
            models.Index(
                fields=["organization", "is_active"],
                name="customer_org_active_idx",
            ),
        ]

    @property
    def full_name(self):
        return f"{self.first_name} {self.last_name}".strip()

    def __str__(self):
        return (
            f"{self.customer_number} - "
            f"{self.full_name}"
        )


class InternetPackage(TenantScopedModel):
    id = models.UUIDField(
        primary_key=True,
        default=uuid.uuid4,
        editable=False,
    )

    name = models.CharField(
        max_length=150,
    )

    code = models.CharField(
        max_length=50,
    )

    description = models.TextField(
        blank=True,
    )

    download_speed_mbps = models.PositiveIntegerField()

    upload_speed_mbps = models.PositiveIntegerField()

    monthly_price = models.DecimalField(
        max_digits=12,
        decimal_places=2,
    )

    # PPP profile name on the router; falls back to the package code when blank.
    router_profile = models.CharField(
        max_length=100,
        blank=True,
    )

    is_active = models.BooleanField(
        default=True,
    )

    created_at = models.DateTimeField(
        auto_now_add=True,
    )

    updated_at = models.DateTimeField(
        auto_now=True,
    )

    class Meta:
        db_table = "customers_internet_package"
        ordering = ["monthly_price", "name"]

        constraints = [
            models.UniqueConstraint(
                fields=["organization", "code"],
                name="unique_package_code_per_org",
            ),
        ]

        indexes = [
            models.Index(
                fields=["organization", "is_active"],
                name="package_org_active_idx",
            ),
        ]

    def __str__(self):
        return (
            f"{self.name} - "
            f"{self.download_speed_mbps} Mbps"
        )


class ServiceAccount(TenantScopedModel):
    class Status(models.TextChoices):
        ACTIVE = "ACTIVE", "Active"
        GRACE_PERIOD = "GRACE_PERIOD", "Grace Period"
        SUSPENSION_PENDING = (
            "SUSPENSION_PENDING",
            "Suspension Pending",
        )
        SUSPENDED_NON_PAYMENT = (
            "SUSPENDED_NON_PAYMENT",
            "Suspended Non-Payment",
        )
        RESTORE_PENDING = (
            "RESTORE_PENDING",
            "Restore Pending",
        )

    id = models.UUIDField(
        primary_key=True,
        default=uuid.uuid4,
        editable=False,
    )

    service_number = models.CharField(
        max_length=50,
    )

    customer = models.ForeignKey(
        Customer,
        on_delete=models.PROTECT,
        related_name="service_accounts",
    )

    internet_package = models.ForeignKey(
        InternetPackage,
        on_delete=models.PROTECT,
        related_name="service_accounts",
    )

    status = models.CharField(
        max_length=40,
        choices=Status.choices,
        default=Status.ACTIVE,
    )

    activated_at = models.DateTimeField(
        null=True,
        blank=True,
    )

    # Last day of paid access for prepaid (recharge) services.
    expiry_date = models.DateField(
        null=True,
        blank=True,
    )

    # This connection's own monthly fee, when it differs from the package price.
    # Used for bills and recharges from the next one on; empty means the package price.
    custom_monthly_price = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        null=True,
        blank=True,
    )

    created_at = models.DateTimeField(
        auto_now_add=True,
    )

    updated_at = models.DateTimeField(
        auto_now=True,
    )

    class Meta:
        db_table = "customers_service_account"
        ordering = ["-created_at"]

        constraints = [
            models.UniqueConstraint(
                fields=["organization", "service_number"],
                name="unique_service_number_per_org",
            ),
        ]

        indexes = [
            models.Index(
                fields=["organization", "status"],
                name="service_org_status_idx",
            ),
            models.Index(
                fields=["organization", "customer"],
                name="service_org_customer_idx",
            ),
            models.Index(
                fields=["organization", "expiry_date"],
                name="service_org_expiry_idx",
            ),
        ]

    def __str__(self):
        return (
            f"{self.service_number} - "
            f"{self.customer.full_name}"
        )

    @property
    def effective_monthly_price(self):
        """What this connection is billed per month."""
        if self.custom_monthly_price is not None:
            return self.custom_monthly_price
        return self.internet_package.monthly_price


class BillingProfile(TenantScopedModel):
    class BillingCycle(models.TextChoices):
        MONTHLY = "MONTHLY", "Monthly"
        PREPAID = "PREPAID", "Prepaid (Recharge / Expiry)"

    id = models.UUIDField(
        primary_key=True,
        default=uuid.uuid4,
        editable=False,
    )

    service_account = models.OneToOneField(
        ServiceAccount,
        on_delete=models.CASCADE,
        related_name="billing_profile",
    )

    billing_cycle = models.CharField(
        max_length=20,
        choices=BillingCycle.choices,
        default=BillingCycle.MONTHLY,
    )

    billing_day = models.PositiveSmallIntegerField()

    due_day = models.PositiveSmallIntegerField()

    # First month the monthly run may bill (1st of that month). Empty means
    # billing started in the month of connection.
    first_bill_month = models.DateField(
        null=True,
        blank=True,
    )

    is_active = models.BooleanField(
        default=True,
    )

    created_at = models.DateTimeField(
        auto_now_add=True,
    )

    updated_at = models.DateTimeField(
        auto_now=True,
    )

    class Meta:
        db_table = "customers_billing_profile"

        constraints = [
            models.CheckConstraint(
                condition=models.Q(
                    billing_day__gte=1,
                    billing_day__lte=28,
                ),
                name="billing_day_between_1_and_28",
            ),
            models.CheckConstraint(
                condition=models.Q(
                    due_day__gte=1,
                    due_day__lte=28,
                ),
                name="due_day_between_1_and_28",
            ),
        ]

    def __str__(self):
        return (
            f"{self.service_account.service_number} - "
            f"{self.billing_cycle}"
        )


class NotificationPreference(TenantScopedModel):
    id = models.UUIDField(
        primary_key=True,
        default=uuid.uuid4,
        editable=False,
    )

    customer = models.OneToOneField(
        Customer,
        on_delete=models.CASCADE,
        related_name="notification_preference",
    )

    sms_enabled = models.BooleanField(
        default=True,
    )

    whatsapp_enabled = models.BooleanField(
        default=True,
    )

    email_enabled = models.BooleanField(
        default=True,
    )

    created_at = models.DateTimeField(
        auto_now_add=True,
    )

    updated_at = models.DateTimeField(
        auto_now=True,
    )

    class Meta:
        db_table = "customers_notification_preference"

    def __str__(self):
        return (
            f"{self.customer.customer_number} - "
            f"SMS={self.sms_enabled} - "
            f"WHATSAPP={self.whatsapp_enabled}"
        )


class Inquiry(TenantScopedModel):
    class Status(models.TextChoices):
        NEW = "NEW", "New"
        CONTACTED = "CONTACTED", "Contacted"
        FEASIBILITY_PENDING = "FEASIBILITY_PENDING", "Feasibility Pending"
        FEASIBLE = "FEASIBLE", "Feasible"
        NOT_FEASIBLE = "NOT_FEASIBLE", "Not Feasible"
        FOLLOW_UP = "FOLLOW_UP", "Follow-up"
        CONVERTED = "CONVERTED", "Converted"
        LOST = "LOST", "Lost"
        CANCELLED = "CANCELLED", "Cancelled"

    class ConnectionType(models.TextChoices):
        FIBER = "FIBER", "Fiber to the Home (FTTH)"
        WIRELESS = "WIRELESS", "Wireless Broadband"
        COPPER = "COPPER", "Copper DSL"
        OTHER = "OTHER", "Other"

    class Source(models.TextChoices):
        WALK_IN = "WALK_IN", "Walk-in"
        PHONE_CALL = "PHONE_CALL", "Phone Call"
        WEBSITE = "WEBSITE", "Website Lead"
        SOCIAL_MEDIA = "SOCIAL_MEDIA", "Social Media"
        DEALER = "DEALER", "Dealer / Sub-ISP"
        REFERRAL = "REFERRAL", "Customer Referral"
        OTHER = "OTHER", "Other"

    id = models.UUIDField(
        primary_key=True,
        default=uuid.uuid4,
        editable=False,
    )

    inquiry_number = models.CharField(
        max_length=50,
    )

    full_name = models.CharField(
        max_length=150,
    )

    phone = models.CharField(
        max_length=30,
    )

    alternate_phone = models.CharField(
        max_length=30,
        blank=True,
    )

    email = models.EmailField(
        blank=True,
    )

    cnic = models.CharField(
        max_length=50,
        blank=True,
    )

    address_line = models.TextField()

    country = models.ForeignKey(
        Country,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
    )

    city = models.CharField(
        max_length=150,
    )

    area = models.CharField(
        max_length=150,
        blank=True,
    )

    preferred_package = models.ForeignKey(
        InternetPackage,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="inquiries",
    )

    connection_type = models.CharField(
        max_length=30,
        choices=ConnectionType.choices,
        default=ConnectionType.FIBER,
    )

    source = models.CharField(
        max_length=30,
        choices=Source.choices,
        default=Source.WALK_IN,
    )

    assigned_staff = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="assigned_inquiries",
    )

    dealer = models.ForeignKey(
        Dealer,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="inquiries",
    )

    # Customer ID typed by the dealer when raising the request. Applied as the
    # customer_number when the office activates this lead (blank = auto-number).
    requested_customer_number = models.CharField(
        max_length=50,
        blank=True,
    )

    # Which of the dealer's own employees this customer should be tagged to once
    # activated. Carried onto Customer.assigned_dealer_employee at conversion.
    requested_dealer_employee = models.ForeignKey(
        "customers.DealerEmployee",
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="requested_inquiries",
    )

    # Asked for by the dealer and used when the office converts the request.
    nearest_location = models.CharField(
        max_length=255,
        blank=True,
        default="",
    )
    requested_billing_day = models.PositiveSmallIntegerField(
        null=True,
        blank=True,
    )
    # True: first bill for the month of connection. False: first bill next month.
    bill_from_this_month = models.BooleanField(
        default=True,
    )
    # Monthly amount the dealer typed for the package (empty: the package price).
    requested_monthly_amount = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        null=True,
        blank=True,
    )
    # Monthly discount the dealer agreed (PKR off that amount, every bill).
    requested_monthly_discount = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        null=True,
        blank=True,
    )

    status = models.CharField(
        max_length=30,
        choices=Status.choices,
        default=Status.NEW,
    )

    notes = models.TextField(
        blank=True,
    )

    follow_up_date = models.DateField(
        null=True,
        blank=True,
    )

    converted_customer = models.ForeignKey(
        Customer,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="converted_from_inquiry",
    )

    converted_at = models.DateTimeField(
        null=True,
        blank=True,
    )

    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="created_inquiries",
    )

    created_at = models.DateTimeField(
        auto_now_add=True,
    )

    updated_at = models.DateTimeField(
        auto_now=True,
    )

    class Meta:
        db_table = "customers_inquiry"
        ordering = ["-created_at"]

        constraints = [
            models.UniqueConstraint(
                fields=["organization", "inquiry_number"],
                name="unique_inquiry_number_per_org",
            ),
        ]

        indexes = [
            models.Index(
                fields=["organization", "status"],
                name="inquiry_org_status_idx",
            ),
            models.Index(
                fields=["organization", "phone"],
                name="inquiry_org_phone_idx",
            ),
            models.Index(
                fields=["organization", "follow_up_date"],
                name="inquiry_org_follow_up_idx",
            ),
        ]

    def __str__(self):
        return f"{self.inquiry_number} - {self.full_name}"


class FeasibilityAssessment(TenantScopedModel):
    class Status(models.TextChoices):
        PENDING = "PENDING", "Pending"
        ASSIGNED = "ASSIGNED", "Assigned"
        IN_PROGRESS = "IN_PROGRESS", "In Progress"
        FEASIBLE = "FEASIBLE", "Feasible"
        NOT_FEASIBLE = "NOT_FEASIBLE", "Not Feasible"
        CANCELLED = "CANCELLED", "Cancelled"

    class NotFeasibleReason(models.TextChoices):
        NO_COVERAGE = "NO_COVERAGE", "No Coverage in Area"
        NO_AVAILABLE_PORT = "NO_AVAILABLE_PORT", "No Available Port on DP / FAT"
        NO_SUITABLE_NODE = "NO_SUITABLE_NODE", "No Suitable Network Node"
        CAPACITY_UNAVAILABLE = "CAPACITY_UNAVAILABLE", "Backhaul Capacity Unavailable"
        INFRASTRUCTURE_UNAVAILABLE = "INFRASTRUCTURE_UNAVAILABLE", "Civil / Pole Infrastructure Unavailable"
        DISTANCE_LIMITATION = "DISTANCE_LIMITATION", "Exceeds Maximum Physical Distance"
        OTHER = "OTHER", "Other Technical Reason"

    id = models.UUIDField(
        primary_key=True,
        default=uuid.uuid4,
        editable=False,
    )

    feasibility_number = models.CharField(
        max_length=50,
    )

    inquiry = models.ForeignKey(
        Inquiry,
        null=True,
        blank=True,
        on_delete=models.CASCADE,
        related_name="feasibility_assessments",
    )

    customer = models.ForeignKey(
        Customer,
        null=True,
        blank=True,
        on_delete=models.CASCADE,
        related_name="feasibility_assessments",
    )

    address_line = models.TextField()

    city = models.CharField(
        max_length=150,
    )

    area = models.CharField(
        max_length=150,
        blank=True,
    )

    package = models.ForeignKey(
        InternetPackage,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="feasibilities",
    )

    connection_type = models.CharField(
        max_length=30,
        choices=Inquiry.ConnectionType.choices,
        default=Inquiry.ConnectionType.FIBER,
    )

    network_node = models.ForeignKey(
        "network.NetworkNode",
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="feasibility_checks",
    )

    assigned_technician = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="assigned_feasibilities",
    )

    status = models.CharField(
        max_length=30,
        choices=Status.choices,
        default=Status.PENDING,
    )

    not_feasible_reason = models.CharField(
        max_length=50,
        choices=NotFeasibleReason.choices,
        blank=True,
    )

    not_feasible_details = models.TextField(
        blank=True,
    )

    assessment_date = models.DateField(
        null=True,
        blank=True,
    )

    completion_date = models.DateTimeField(
        null=True,
        blank=True,
    )

    remarks = models.TextField(
        blank=True,
    )

    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="created_feasibilities",
    )

    created_at = models.DateTimeField(
        auto_now_add=True,
    )

    updated_at = models.DateTimeField(
        auto_now=True,
    )

    class Meta:
        db_table = "customers_feasibility_assessment"
        ordering = ["-created_at"]

        constraints = [
            models.UniqueConstraint(
                fields=["organization", "feasibility_number"],
                name="unique_fsb_number_per_org",
            ),
        ]

        indexes = [
            models.Index(
                fields=["organization", "status"],
                name="fsb_org_status_idx",
            ),
        ]

    def __str__(self):
        return f"{self.feasibility_number} - {self.status}"


class SuspensionPolicy(TenantScopedModel):
    id = models.UUIDField(
        primary_key=True,
        default=uuid.uuid4,
        editable=False,
    )

    grace_period_days = models.PositiveSmallIntegerField(
        default=3,
        help_text="Grace period days after due date before overdue penalties/actions",
    )

    suspension_threshold_days = models.PositiveSmallIntegerField(
        default=5,
        help_text="Days past grace period before automated suspension is triggered",
    )

    minimum_outstanding_amount = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        default=Decimal("0.00"),
        help_text="Minimum outstanding debt required to qualify for automated suspension",
    )

    auto_suspension_enabled = models.BooleanField(
        default=True,
        help_text="Enable/disable automated batch suspension processing",
    )

    auto_restoration_enabled = models.BooleanField(
        default=True,
        help_text="Enable/disable automatic service restoration upon full verified payment",
    )

    restore_on_partial_payment = models.BooleanField(
        default=False,
        help_text="If True, restores service on partial payment; if False, requires full balance clearance",
    )

    ptp_exemption_enabled = models.BooleanField(
        default=True,
        help_text="If True, active and unbreached Promise-to-Pay exempts subscriber from suspension",
    )

    warning_days_before_suspension = models.PositiveSmallIntegerField(
        default=2,
        help_text="Days before suspension to dispatch pre-suspension warning notice",
    )

    send_suspension_warning = models.BooleanField(
        default=True,
        help_text="Enable/disable pre-suspension warning notifications",
    )

    created_at = models.DateTimeField(
        auto_now_add=True,
    )

    updated_at = models.DateTimeField(
        auto_now=True,
    )

    class Meta:
        db_table = "customers_suspension_policy"

        constraints = [
            models.UniqueConstraint(
                fields=["organization"],
                name="unique_suspension_policy_per_org",
            ),
        ]

    def __str__(self):
        return f"{self.organization.name} - Suspension Policy"


class ServiceSuspensionLog(TenantScopedModel):
    class EventType(models.TextChoices):
        WARNING = "WARNING", "Suspension Warning"
        SUSPENSION = "SUSPENSION", "Service Suspension"
        RESTORATION = "RESTORATION", "Service Restoration"

    class TriggerType(models.TextChoices):
        SYSTEM_AUTOMATED = "SYSTEM_AUTOMATED", "System Automated"
        MANUAL_STAFF = "MANUAL_STAFF", "Manual Staff Action"
        PAYMENT_TRIGGERED = "PAYMENT_TRIGGERED", "Payment Triggered"
        PTP_EXEMPTION = "PTP_EXEMPTION", "Promise-to-Pay Exemption"
        PREPAID_EXPIRY = "PREPAID_EXPIRY", "Prepaid Expiry"

    id = models.UUIDField(
        primary_key=True,
        default=uuid.uuid4,
        editable=False,
    )

    service_account = models.ForeignKey(
        ServiceAccount,
        on_delete=models.CASCADE,
        related_name="suspension_logs",
    )

    customer = models.ForeignKey(
        Customer,
        on_delete=models.CASCADE,
        related_name="suspension_logs",
    )

    event_type = models.CharField(
        max_length=30,
        choices=EventType.choices,
    )

    trigger_type = models.CharField(
        max_length=30,
        choices=TriggerType.choices,
        default=TriggerType.SYSTEM_AUTOMATED,
    )

    previous_status = models.CharField(
        max_length=40,
    )

    new_status = models.CharField(
        max_length=40,
    )

    outstanding_amount = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        default=Decimal("0.00"),
    )

    reason = models.TextField(
        blank=True,
    )

    actor = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="performed_suspension_logs",
    )

    invoices_snapshot = models.JSONField(
        default=list,
        blank=True,
    )

    linked_payment_id = models.UUIDField(
        null=True,
        blank=True,
    )

    linked_promise_id = models.UUIDField(
        null=True,
        blank=True,
    )

    created_at = models.DateTimeField(
        auto_now_add=True,
    )

    class Meta:
        db_table = "customers_service_suspension_log"
        ordering = ["-created_at"]

        indexes = [
            models.Index(
                fields=["organization", "event_type"],
                name="susp_log_org_event_idx",
            ),
            models.Index(
                fields=["organization", "service_account"],
                name="susp_log_org_svc_idx",
            ),
            models.Index(
                fields=["organization", "customer"],
                name="susp_log_org_cust_idx",
            ),
            models.Index(
                fields=["organization", "created_at"],
                name="susp_log_org_created_idx",
            ),
        ]

    def __str__(self):
        return f"{self.service_account.service_number} - {self.event_type} ({self.created_at})"

class CustomerImportBatch(TenantScopedModel):
    """One bulk upload of customers from a spreadsheet (import history)."""

    id = models.UUIDField(
        primary_key=True,
        default=uuid.uuid4,
        editable=False,
    )

    file_name = models.CharField(
        max_length=255,
        blank=True,
    )

    total_rows = models.PositiveIntegerField(
        default=0,
    )

    imported_count = models.PositiveIntegerField(
        default=0,
    )

    skipped_count = models.PositiveIntegerField(
        default=0,
    )

    create_on_router = models.BooleanField(
        default=False,
    )

    # Rows that were not imported: [{"row": 5, "errors": ["..."]}, ...]
    errors = models.JSONField(
        default=list,
        blank=True,
    )

    dealer = models.ForeignKey(
        Dealer,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="import_batches",
    )

    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="customer_import_batches",
    )

    created_at = models.DateTimeField(
        auto_now_add=True,
    )

    class Meta:
        db_table = "customers_import_batch"
        ordering = ["-created_at"]

    def __str__(self):
        return f"{self.file_name} ({self.imported_count}/{self.total_rows})"


class DealerEmployee(TenantScopedModel):
    """A person working for a dealer (collector, counter staff) with their own portal login.

    The dealer decides what each employee may do; the dealer's own login always
    has every right.
    """

    RIGHT_GROUPS = (
        {
            "key": "customer",
            "label": "Customer",
            "rights": (
                ("can_view_all_customers", "All customers"),
                ("can_view_customers", "Customer list"),
                ("can_request_customers", "Add customer"),
                ("can_import_customers", "Import customers"),
                ("can_export_customers", "PDF / Excel export"),
                ("can_edit_customers", "Edit customer"),
                ("can_deactivate_customers", "Deactivate customer"),
                ("can_recharge", "Renew bill"),
            ),
        },
        {
            "key": "collection",
            "label": "Collection",
            "rights": (
                ("can_collect_payments", "Collect fee"),
                ("can_view_collections", "Collection view"),
                ("can_view_ledger", "Customer ledger"),
            ),
        },
        {
            "key": "system",
            "label": "System",
            "rights": (
                ("can_manage_complaints", "Complaint"),
                ("can_web_login", "Web login"),
                ("can_mobile_login", "Mobile login"),
                ("can_view_packages", "Packages"),
                ("can_manage_sms_templates", "SMS templates"),
                ("can_view_sms_log", "View SMS log"),
                ("can_view_areas", "Areas"),
                ("can_manage_areas", "Add / update areas"),
            ),
        },
        {
            "key": "admin",
            "label": "Admin",
            "rights": (
                ("can_manage_employees", "Add / edit employees"),
                ("can_view_dashboard", "Dashboard"),
                ("can_change_payment_date", "Change payment date"),
                ("can_reverse_payments", "Reverse fee"),
                ("can_view_all_collections", "All collections"),
                ("can_edit_company_info", "Company info"),
            ),
        },
        {
            "key": "messaging",
            "label": "Messaging",
            "rights": (
                ("can_send_sms", "Send SMS"),
                ("can_broadcast_sms", "Broadcast SMS"),
                ("can_cancel_sms", "Cancel pending SMS"),
            ),
        },
        {
            "key": "accounts",
            "label": "Accounts",
            "rights": (
                ("can_view_accounts", "Accounts"),
                ("can_view_journal", "Journal view"),
                ("can_add_journal_entries", "Journal add"),
                ("can_void_journal_entries", "Void journal entry"),
            ),
        },
    )

    RIGHTS = tuple(key for group in RIGHT_GROUPS for key, _ in group["rights"])

    @classmethod
    def right_groups_schema(cls) -> list[dict]:
        return [
            {
                "key": group["key"],
                "label": group["label"],
                "rights": [{"key": key, "label": label} for key, label in group["rights"]],
            }
            for group in cls.RIGHT_GROUPS
        ]

    id = models.UUIDField(
        primary_key=True,
        default=uuid.uuid4,
        editable=False,
    )

    dealer = models.ForeignKey(
        Dealer,
        on_delete=models.CASCADE,
        related_name="employees",
    )

    membership = models.OneToOneField(
        "tenancy.OrganizationMembership",
        on_delete=models.CASCADE,
        related_name="dealer_employee",
    )

    phone = models.CharField(
        max_length=30,
        blank=True,
    )

    # Customer
    can_view_all_customers = models.BooleanField(default=False)
    can_view_customers = models.BooleanField(default=True)
    can_request_customers = models.BooleanField(default=False)
    can_import_customers = models.BooleanField(default=False)
    can_export_customers = models.BooleanField(default=False)
    can_edit_customers = models.BooleanField(default=False)
    can_deactivate_customers = models.BooleanField(default=False)
    can_recharge = models.BooleanField(default=False)

    # Collection
    can_collect_payments = models.BooleanField(default=True)
    can_view_collections = models.BooleanField(default=False)
    can_view_ledger = models.BooleanField(default=False)

    # System
    can_manage_complaints = models.BooleanField(default=False)
    can_web_login = models.BooleanField(default=True)
    can_mobile_login = models.BooleanField(default=False)
    can_view_packages = models.BooleanField(default=False)
    can_manage_sms_templates = models.BooleanField(default=False)
    can_view_sms_log = models.BooleanField(default=False)
    can_view_areas = models.BooleanField(default=False)
    can_manage_areas = models.BooleanField(default=False)

    # Admin
    can_manage_employees = models.BooleanField(default=False)
    can_view_dashboard = models.BooleanField(default=True)
    can_change_payment_date = models.BooleanField(default=False)
    can_reverse_payments = models.BooleanField(default=False)
    can_view_all_collections = models.BooleanField(default=False)
    can_edit_company_info = models.BooleanField(default=False)

    # Messaging
    can_send_sms = models.BooleanField(default=False)
    can_broadcast_sms = models.BooleanField(default=False)
    can_cancel_sms = models.BooleanField(default=False)

    # Accounts
    can_view_accounts = models.BooleanField(default=False)
    can_view_journal = models.BooleanField(default=False)
    can_add_journal_entries = models.BooleanField(default=False)
    can_void_journal_entries = models.BooleanField(default=False)

    # The employee's own account in the dealer's books, e.g. EMP-D001-003.
    # Numbered per dealer when the employee is created and never reused.
    account_number = models.CharField(max_length=50, blank=True, default="")
    account_sequence = models.PositiveIntegerField(default=0)
    # Cash the employee already held when the dealer moved to Nexora.
    opening_balance = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal("0.00"))
    opening_balance_set_at = models.DateTimeField(null=True, blank=True)

    created_at = models.DateTimeField(
        auto_now_add=True,
    )

    updated_at = models.DateTimeField(
        auto_now=True,
    )

    class Meta:
        db_table = "customers_dealer_employee"
        ordering = ["created_at"]

    def __str__(self):
        return f"{self.membership.user.get_full_name() or self.membership.user.email} ({self.dealer.dealer_code})"

    def save(self, *args, **kwargs):
        if not self.account_number and self.dealer_id:
            last = (
                DealerEmployee.objects.filter(dealer_id=self.dealer_id)
                .exclude(pk=self.pk)
                .aggregate(top=models.Max("account_sequence"))["top"]
                or 0
            )
            self.account_sequence = last + 1
            self.account_number = f"EMP-{self.dealer.dealer_code}-{self.account_sequence:03d}"
            if kwargs.get("update_fields") is not None:
                kwargs["update_fields"] = list(kwargs["update_fields"]) + ["account_number", "account_sequence"]
        super().save(*args, **kwargs)

class DealerCashHandover(TenantScopedModel):
    """Cash an employee handed over: to their dealer, or to the ISP office.

    An employee's cash in hand is everything they collected minus these
    handovers, so recording one brings their balance back to zero.
    """

    class ReceivedBy(models.TextChoices):
        DEALER = "DEALER", "Dealer"
        ISP = "ISP", "ISP office"

    id = models.UUIDField(
        primary_key=True,
        default=uuid.uuid4,
        editable=False,
    )

    dealer = models.ForeignKey(
        Dealer,
        on_delete=models.CASCADE,
        related_name="cash_handovers",
    )

    employee = models.ForeignKey(
        DealerEmployee,
        on_delete=models.CASCADE,
        related_name="cash_handovers",
    )

    amount = models.DecimalField(
        max_digits=12,
        decimal_places=2,
    )

    received_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="dealer_cash_received",
    )

    received_by_type = models.CharField(
        max_length=10,
        choices=ReceivedBy.choices,
    )

    notes = models.CharField(
        max_length=255,
        blank=True,
    )

    created_at = models.DateTimeField(
        auto_now_add=True,
    )

    class Meta:
        db_table = "customers_dealer_cash_handover"
        ordering = ["-created_at"]

    def __str__(self):
        return f"{self.amount} from {self.employee_id} ({self.received_by_type})"

class DealerCashRemittance(TenantScopedModel):
    """Cash the dealer handed over to the ISP office.

    Recorded by the office when it receives the money; it comes off the
    dealer's own cash in hand. Never edited or deleted.
    """

    id = models.UUIDField(
        primary_key=True,
        default=uuid.uuid4,
        editable=False,
    )

    dealer = models.ForeignKey(
        Dealer,
        on_delete=models.CASCADE,
        related_name="cash_remittances",
    )

    amount = models.DecimalField(
        max_digits=12,
        decimal_places=2,
    )

    received_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="dealer_remittances_received",
    )

    notes = models.CharField(
        max_length=255,
        blank=True,
    )

    created_at = models.DateTimeField(
        auto_now_add=True,
    )

    class Meta:
        db_table = "customers_dealer_cash_remittance"
        ordering = ["-created_at"]

    def __str__(self):
        return f"{self.amount} from dealer {self.dealer_id}"


class DealerEmployeeExpense(TenantScopedModel):
    """Money a dealer's employee spent on the job (bike repair, food, ...).

    The employee asks; the ISP approves or rejects. An approved expense comes
    off the employee's cash in hand, because it was paid from that cash.
    """

    class Category(models.TextChoices):
        BIKE = "BIKE", "Bike repair / fuel"
        FOOD = "FOOD", "Food & drinks"
        OTHER = "OTHER", "Other"

    class Status(models.TextChoices):
        PENDING = "PENDING", "Pending"
        APPROVED = "APPROVED", "Approved"
        REJECTED = "REJECTED", "Rejected"

    id = models.UUIDField(
        primary_key=True,
        default=uuid.uuid4,
        editable=False,
    )

    dealer = models.ForeignKey(
        Dealer,
        on_delete=models.CASCADE,
        related_name="employee_expenses",
    )

    employee = models.ForeignKey(
        DealerEmployee,
        on_delete=models.CASCADE,
        related_name="expenses",
    )

    category = models.CharField(
        max_length=10,
        choices=Category.choices,
    )

    amount = models.DecimalField(
        max_digits=12,
        decimal_places=2,
    )

    spent_on = models.DateField()

    description = models.CharField(
        max_length=255,
        blank=True,
    )

    status = models.CharField(
        max_length=10,
        choices=Status.choices,
        default=Status.PENDING,
        db_index=True,
    )

    reviewed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="dealer_expenses_reviewed",
    )

    reviewed_at = models.DateTimeField(
        null=True,
        blank=True,
    )

    review_note = models.CharField(
        max_length=255,
        blank=True,
    )

    created_at = models.DateTimeField(
        auto_now_add=True,
    )

    class Meta:
        db_table = "customers_dealer_employee_expense"
        ordering = ["-created_at"]

    def __str__(self):
        return f"{self.get_category_display()} {self.amount} ({self.status})"


class DealerPayoutSlab(TenantScopedModel):
    """One row of a dealer's monthly payout table (MONTHLY_SLAB dealers).

    The dealer gets the monthly_amount of the highest slab whose
    min_active_users they have reached; below the first slab they get nothing.
    """

    id = models.UUIDField(
        primary_key=True,
        default=uuid.uuid4,
        editable=False,
    )

    dealer = models.ForeignKey(
        Dealer,
        on_delete=models.CASCADE,
        related_name="payout_slabs",
    )

    min_active_users = models.PositiveIntegerField()

    monthly_amount = models.DecimalField(
        max_digits=12,
        decimal_places=2,
    )

    created_at = models.DateTimeField(
        auto_now_add=True,
    )

    class Meta:
        db_table = "customers_dealer_payout_slab"
        ordering = ["min_active_users"]
        constraints = [
            models.UniqueConstraint(
                fields=["dealer", "min_active_users"],
                name="unique_dealer_payout_slab",
            ),
        ]

    def __str__(self):
        return f"{self.min_active_users}+ users: {self.monthly_amount}"


class DealerArea(TenantScopedModel):
    """Area managed by a dealer for their own customers; separate from ISP areas."""

    id = models.UUIDField(
        primary_key=True,
        default=uuid.uuid4,
        editable=False,
    )

    dealer = models.ForeignKey(
        Dealer,
        on_delete=models.CASCADE,
        related_name="dealer_areas",
    )

    name = models.CharField(
        max_length=150,
    )

    city = models.CharField(
        max_length=150,
        blank=True,
    )

    notes = models.TextField(
        blank=True,
    )

    is_active = models.BooleanField(
        default=True,
    )

    created_at = models.DateTimeField(
        auto_now_add=True,
    )

    updated_at = models.DateTimeField(
        auto_now=True,
    )

    class Meta:
        db_table = "customers_dealer_area"
        ordering = ["name"]
        constraints = [
            models.UniqueConstraint(
                fields=["dealer", "name"],
                name="unique_dealer_area_name",
            ),
        ]

    def __str__(self):
        return f"{self.name} ({self.dealer.dealer_code})"


class DealerJournalEntry(TenantScopedModel):
    """Manual income/expense journal entry recorded by a dealer."""

    class Kind(models.TextChoices):
        INCOME = "INCOME", "Income"
        EXPENSE = "EXPENSE", "Expense"

    id = models.UUIDField(
        primary_key=True,
        default=uuid.uuid4,
        editable=False,
    )

    dealer = models.ForeignKey(
        Dealer,
        on_delete=models.CASCADE,
        related_name="journal_entries",
    )

    date = models.DateField()

    kind = models.CharField(
        max_length=10,
        choices=Kind.choices,
    )

    amount = models.DecimalField(
        max_digits=12,
        decimal_places=2,
    )

    description = models.CharField(
        max_length=500,
    )

    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="dealer_journal_entries_created",
    )

    is_void = models.BooleanField(
        default=False,
    )

    void_reason = models.CharField(
        max_length=500,
        blank=True,
    )

    voided_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="dealer_journal_entries_voided",
    )

    voided_at = models.DateTimeField(
        null=True,
        blank=True,
    )

    created_at = models.DateTimeField(
        auto_now_add=True,
    )

    updated_at = models.DateTimeField(
        auto_now=True,
    )

    class Meta:
        db_table = "customers_dealer_journal_entry"
        ordering = ["-date", "-created_at"]

    def __str__(self):
        return f"{self.date} {self.kind} {self.amount} ({self.dealer.dealer_code})"


class DealerSmsTemplate(TenantScopedModel):
    """Reusable SMS message template owned by a dealer."""

    id = models.UUIDField(
        primary_key=True,
        default=uuid.uuid4,
        editable=False,
    )

    dealer = models.ForeignKey(
        Dealer,
        on_delete=models.CASCADE,
        related_name="sms_templates",
    )

    name = models.CharField(
        max_length=120,
    )

    body = models.TextField()

    is_active = models.BooleanField(
        default=True,
    )

    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="dealer_sms_templates",
    )

    created_at = models.DateTimeField(
        auto_now_add=True,
    )

    updated_at = models.DateTimeField(
        auto_now=True,
    )

    class Meta:
        db_table = "customers_dealer_sms_template"
        ordering = ["name"]
        constraints = [
            models.UniqueConstraint(
                fields=["dealer", "name"],
                name="unique_dealer_sms_template_name",
            ),
        ]

    def __str__(self):
        return f"{self.name} ({self.dealer.dealer_code})"
