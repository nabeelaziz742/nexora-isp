import {
  apiRequest,
  normalizeList,
  type ListResponse,
  type PaginatedResponse,
} from "@/services/api-client";

export type PromiseStatus =
  | "PENDING"
  | "ACTIVE"
  | "FULFILLED"
  | "BROKEN"
  | "EXPIRED"
  | "CANCELLED";

export interface PromiseToPayItem {
  id: string;
  promise_number: string;
  customer: string;
  customer_name: string;
  customer_number: string;
  customer_phone: string;
  service_account: string;
  service_number: string;
  invoice?: string | null;
  invoice_number?: string | null;
  outstanding_amount: string | number;
  promised_amount: string | number;
  promise_date: string;
  deadline: string;
  status: PromiseStatus;
  notes?: string;
  failure_reason?: string;
  completed_at?: string | null;
  created_by?: string;
  created_by_name?: string;
  created_at: string;
  updated_at: string;
}

export interface PromiseCreatePayload {
  customer_id: string;
  service_account_id: string;
  invoice_id?: string;
  promised_amount: string | number;
  promise_date: string;
  deadline: string;
  notes?: string;
  status?: PromiseStatus;
}

export interface PromiseSummaryCounts {
  total: number;
  active: number;
  fulfilled: number;
  broken_or_expired: number;
}

export interface PaginatedPromiseResult {
  results: PromiseToPayItem[];
  count: number;
  next: string | null;
  previous: string | null;
  summary?: PromiseSummaryCounts;
}

export interface GetPromisesParams {
  customer_id?: string;
  service_account_id?: string;
  status?: string;
  search?: string;
  page?: number;
  page_size?: number;
}

export const promisesService = {
  async getPromises(params?: GetPromisesParams): Promise<PromiseToPayItem[]> {
    const query = new URLSearchParams();
    if (params?.customer_id) query.set("customer_id", params.customer_id);
    if (params?.service_account_id) query.set("service_account_id", params.service_account_id);
    if (params?.status) query.set("status", params.status);
    if (params?.search) query.set("search", params.search);
    if (params?.page) query.set("page", String(params.page));
    if (params?.page_size) query.set("page_size", String(params.page_size));

    const qs = query.toString();
    const res = await apiRequest<ListResponse<PromiseToPayItem>>(`/billing/promises/${qs ? `?${qs}` : ""}`);
    return normalizeList<PromiseToPayItem>(res);
  },

  async getPromisesPaginated(params?: GetPromisesParams): Promise<PaginatedPromiseResult> {
    const query = new URLSearchParams();
    if (params?.customer_id) query.set("customer_id", params.customer_id);
    if (params?.service_account_id) query.set("service_account_id", params.service_account_id);
    if (params?.status) query.set("status", params.status);
    if (params?.search) query.set("search", params.search);
    if (params?.page) query.set("page", String(params.page));
    if (params?.page_size) query.set("page_size", String(params.page_size));

    const qs = query.toString();
    const res = await apiRequest<ListResponse<PromiseToPayItem>>(`/billing/promises/${qs ? `?${qs}` : ""}`);
    if (typeof res === "object" && res !== null && "results" in res) {
      const paginated = res as PaginatedResponse<PromiseToPayItem> & {
        summary?: PromiseSummaryCounts;
      };
      return {
        results: paginated.results ?? [],
        count: paginated.count ?? 0,
        next: paginated.next ?? null,
        previous: paginated.previous ?? null,
        summary: paginated.summary,
      };
    }
    const list = Array.isArray(res) ? res : [];
    return { results: list, count: list.length, next: null, previous: null };
  },

  getPromise(id: string) {
    return apiRequest<PromiseToPayItem>(`/billing/promises/${id}/`);
  },

  createPromise(data: PromiseCreatePayload) {
    return apiRequest<PromiseToPayItem>("/billing/promises/", {
      method: "POST",
      body: data,
    });
  },

  updatePromise(id: string, data: { notes?: string; deadline?: string }) {
    return apiRequest<PromiseToPayItem>(`/billing/promises/${id}/`, {
      method: "PATCH",
      body: data,
    });
  },

  transitionStatus(
    id: string,
    data: { status: PromiseStatus; failure_reason?: string; notes?: string }
  ) {
    return apiRequest<PromiseToPayItem>(`/billing/promises/${id}/status-transitions/`, {
      method: "POST",
      body: data,
    });
  },
};
