import {
  apiBlob,
  apiRequest,
  normalizeList,
  type ListResponse,
  type PaginatedResponse,
} from "@/services/api-client";

import type {
  BadDebtRecoveryPayload,
  BillingModePayload,
  BillingSummary,
  CustomInvoicePayload,
  ExpiringServicesResponse,
  FinancialLedger,
  Invoice,
  InvoiceDetail,
  InvoiceFilters,
  MonthlyBillingRunPayload,
  MonthlyBillingRunResult,
  Payment,
  PaymentFilters,
  PaymentReceipt,
  PaymentReversalPayload,
  RecordInvoicePaymentPayload,
  RecordPaymentWithAllocationsPayload,
  ServiceRechargePayload,
  ServiceRechargeResult,
} from "@/types/billing";

export interface PaginatedInvoiceResult {
  results: Invoice[];
  count: number;
  next: string | null;
  previous: string | null;
}

export interface PaginatedPaymentResult {
  results: Payment[];
  count: number;
  next: string | null;
  previous: string | null;
}

function buildQuery(
  values: Record<string, string | number | undefined>,
): string {
  const params = new URLSearchParams();

  Object.entries(values).forEach(([key, value]) => {
    if (value !== undefined && value !== "") {
      params.set(key, String(value));
    }
  });

  const query = params.toString();

  return query ? `?${query}` : "";
}

export const billingService = {
  getSummary(): Promise<BillingSummary> {
    return apiRequest<BillingSummary>(
      "/billing/summary/",
    );
  },

  async getInvoices(
    filters: InvoiceFilters = {},
  ): Promise<Invoice[]> {
    const query = buildQuery({
      status: filters.status,
      search: filters.search,
      billing_period: filters.billing_period,
      due_state: filters.due_state,
      service_account_id:
        filters.service_account_id,
      customer_id: filters.customer_id,
      page: filters.page,
      page_size: filters.page_size,
    });

    const res = await apiRequest<ListResponse<Invoice>>(
      `/billing/invoices/${query}`,
    );
    return normalizeList<Invoice>(res);
  },

  async getInvoicesPaginated(
    filters: InvoiceFilters = {},
  ): Promise<PaginatedInvoiceResult> {
    const query = buildQuery({
      status: filters.status,
      search: filters.search,
      billing_period: filters.billing_period,
      due_state: filters.due_state,
      service_account_id: filters.service_account_id,
      customer_id: filters.customer_id,
      page: filters.page,
      page_size: filters.page_size,
    });

    const res = await apiRequest<ListResponse<Invoice>>(
      `/billing/invoices/${query}`,
    );
    if (typeof res === "object" && res !== null && "results" in res) {
      const paginated = res as PaginatedResponse<Invoice>;
      return {
        results: paginated.results ?? [],
        count: paginated.count ?? 0,
        next: paginated.next ?? null,
        previous: paginated.previous ?? null,
      };
    }
    const list = Array.isArray(res) ? res : [];
    return { results: list, count: list.length, next: null, previous: null };
  },

  getInvoice(
    invoiceId: string,
  ): Promise<InvoiceDetail> {
    return apiRequest<InvoiceDetail>(
      `/billing/invoices/${invoiceId}/`,
    );
  },

  cancelInvoice(
    invoiceId: string,
    cancellationReason: string,
  ): Promise<Invoice> {
    return apiRequest<Invoice>(
      `/billing/invoices/${invoiceId}/cancel/`,
      {
        method: "POST",
        body: { cancellation_reason: cancellationReason },
      },
    );
  },

  writeOffInvoice(
    invoiceId: string,
    writeOffReason: string,
  ): Promise<Invoice> {
    return apiRequest<Invoice>(
      `/billing/invoices/${invoiceId}/write-off/`,
      {
        method: "POST",
        body: { write_off_reason: writeOffReason },
      },
    );
  },

  recoverBadDebt(
    invoiceId: string,
    payload: BadDebtRecoveryPayload,
  ): Promise<Payment> {
    return apiRequest<Payment>(
      `/billing/invoices/${invoiceId}/bad-debt-recovery/`,
      {
        method: "POST",
        body: payload,
      },
    );
  },

  uploadPaymentProof(paymentId: string, file: File): Promise<Payment> {
    const form = new FormData();
    form.append("proof_file", file);
    return apiRequest<Payment>(`/billing/payments/${paymentId}/proof/`, {
      method: "POST",
      body: form,
    });
  },

  // Object URL for the proof file; revoke it with URL.revokeObjectURL when done.
  async getPaymentProofUrl(paymentId: string): Promise<string> {
    const blob = await apiBlob(`/billing/payments/${paymentId}/proof/`);
    return URL.createObjectURL(blob);
  },

  rechargeService(
    serviceAccountId: string,
    payload: ServiceRechargePayload,
  ): Promise<ServiceRechargeResult> {
    return apiRequest<ServiceRechargeResult>(
      `/billing/services/${serviceAccountId}/recharge/`,
      {
        method: "POST",
        body: payload,
      },
    );
  },

  changeBillingMode(
    serviceAccountId: string,
    payload: BillingModePayload,
  ): Promise<{ service_account_id: string; billing_cycle: string; expiry_date: string | null }> {
    return apiRequest(
      `/billing/services/${serviceAccountId}/billing-mode/`,
      {
        method: "PUT",
        body: payload,
      },
    );
  },

  getExpiringServices(days = 3): Promise<ExpiringServicesResponse> {
    return apiRequest<ExpiringServicesResponse>(
      `/billing/prepaid/expiring/?days=${days}`,
    );
  },

  createCustomInvoice(
    payload: CustomInvoicePayload,
  ): Promise<InvoiceDetail> {
    return apiRequest<InvoiceDetail>(
      "/billing/invoices/custom/",
      {
        method: "POST",
        body: payload,
      },
    );
  },

  runMonthlyBilling(
    payload: MonthlyBillingRunPayload,
  ): Promise<MonthlyBillingRunResult> {
    return apiRequest<MonthlyBillingRunResult>(
      "/billing/invoices/monthly-run/",
      {
        method: "POST",
        body: payload,
      },
    );
  },

  async getPayments(
    filters: PaymentFilters = {},
  ): Promise<Payment[]> {
    const query = buildQuery({
      search: filters.search,
      payment_method: filters.payment_method,
      service_account_id:
        filters.service_account_id,
      customer_id: filters.customer_id,
      page: filters.page,
      page_size: filters.page_size,
    });

    const res = await apiRequest<ListResponse<Payment>>(
      `/billing/payments/${query}`,
    );
    return normalizeList<Payment>(res);
  },

  async getPaymentsPaginated(
    filters: PaymentFilters = {},
  ): Promise<PaginatedPaymentResult> {
    const query = buildQuery({
      search: filters.search,
      payment_method: filters.payment_method,
      service_account_id: filters.service_account_id,
      customer_id: filters.customer_id,
      page: filters.page,
      page_size: filters.page_size,
    });

    const res = await apiRequest<ListResponse<Payment>>(
      `/billing/payments/${query}`,
    );
    if (typeof res === "object" && res !== null && "results" in res) {
      const paginated = res as PaginatedResponse<Payment>;
      return {
        results: paginated.results ?? [],
        count: paginated.count ?? 0,
        next: paginated.next ?? null,
        previous: paginated.previous ?? null,
      };
    }
    const list = Array.isArray(res) ? res : [];
    return { results: list, count: list.length, next: null, previous: null };
  },

  recordInvoicePayment(
    invoiceId: string,
    payload: RecordInvoicePaymentPayload,
  ): Promise<Payment> {
    return apiRequest<Payment>(
      `/billing/invoices/${invoiceId}/payments/`,
      {
        method: "POST",
        body: payload,
      },
    );
  },

  recordPaymentWithAllocations(
    payload: RecordPaymentWithAllocationsPayload,
  ): Promise<Payment> {
    return apiRequest<Payment>(
      "/billing/payments/record/",
      {
        method: "POST",
        body: payload,
      },
    );
  },

  reversePayment(
    paymentId: string,
    payload: PaymentReversalPayload,
  ): Promise<Payment> {
    return apiRequest<Payment>(
      `/billing/payments/${paymentId}/reverse/`,
      {
        method: "POST",
        body: payload,
      },
    );
  },

  getReceipt(
    paymentId: string,
  ): Promise<PaymentReceipt> {
    return apiRequest<PaymentReceipt>(
      `/billing/payments/${paymentId}/receipt/`,
    );
  },

  getLedger(params: {
    customer_id?: string;
    service_account_id?: string;
    start_date?: string;
    end_date?: string;
  } = {}): Promise<FinancialLedger> {
    const query = buildQuery(params);
    return apiRequest<FinancialLedger>(
      `/billing/ledger/${query}`,
    );
  },

  generateInvoice(payload: {
    service_account_id: string;
    billing_year: number;
    billing_month: number;
  }): Promise<Invoice> {
    return apiRequest<Invoice>(
      "/billing/invoices/generate/",
      {
        method: "POST",
        body: payload,
      },
    );
  },
};
