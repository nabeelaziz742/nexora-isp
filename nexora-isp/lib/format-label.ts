const EXACT_LABELS: Record<string, string> = {
  // Service & subscription statuses
  ACTIVE: "Active",
  INACTIVE: "Inactive",
  GRACE_PERIOD: "Grace Period",
  SUSPENSION_PENDING: "Suspension Pending",
  SUSPENDED_NON_PAYMENT: "Suspended",
  RESTORE_PENDING: "Restore Pending",

  // Common statuses & billing/field/accounting abbreviations
  PARTIALLY_PAID: "Partially Paid",
  WRITTEN_OFF: "Written Off",
  DEVICE_REPLACEMENT: "Device Replacement",
  BANK_TRANSFER: "Bank Transfer",
  MOBILE_WALLET: "Mobile Wallet",
  MANUAL_STAFF: "Manual Staff",
  PAYMENT_COLLECTED: "Payment Collected",
  PROMISE_RECEIVED: "Promise Received",
  PTP_EXEMPT: "PTP Exempt",
  NO_RESPONSE: "No Response",

  // Preserve acronyms when splitting snake_case tokens
  SMS: "SMS",
  SLA: "SLA",
  PTP: "PTP",
  POS: "POS",
  GL: "GL",
  CPE: "CPE",
  ONU: "ONU",
  ONT: "ONT",
  COD: "COD",
  ISP: "ISP",
  COA: "COA",
};

/**
 * Format raw backend enum strings (e.g. "PARTIALLY_PAID", "DEVICE_REPLACEMENT")
 * into clean human-readable labels for the UI.
 */
export function formatEnumLabel(
  value: string | null | undefined,
  fallback = "—",
): string {
  if (!value) return fallback;
  const trimmed = String(value).trim();
  if (!trimmed) return fallback;

  if (EXACT_LABELS[trimmed]) {
    return EXACT_LABELS[trimmed];
  }

  // Already mixed-case prose (e.g. "Delivered", "Pending"): preserve as-is.
  if (!/[_-]/.test(trimmed) && trimmed !== trimmed.toUpperCase()) {
    return trimmed;
  }

  return trimmed
    .toLowerCase()
    .split(/[_-]+/)
    .filter(Boolean)
    .map(
      (part) =>
        EXACT_LABELS[part.toUpperCase()] ??
        part.charAt(0).toUpperCase() + part.slice(1),
    )
    .join(" ");
}
