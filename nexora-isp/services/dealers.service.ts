import { apiRequest, normalizeList, type ListResponse } from "@/services/api-client";

export type DealerStatus = "ACTIVE" | "INACTIVE" | "SUSPENDED" | "TERMINATED";
export type CommissionType = "PERCENTAGE" | "FLAT_PER_USER" | "MONTHLY_SLAB";

// MONTHLY_SLAB dealers get the monthly_amount of the highest slab their active users reach.
export interface PayoutSlab {
  min_active_users: number;
  monthly_amount: string;
}

export interface DealerPayout {
  amount: string;
  basis: CommissionType | "PAID_BY_PARENT";
  active_users: number;
  slab: PayoutSlab | null;
  next_slab: PayoutSlab | null;
}

export interface DealerItem {
  id: string;
  dealer_code: string;
  name: string;
  company_name?: string;
  cnic?: string;
  phone: string;
  alternate_phone?: string;
  email?: string;
  address_line?: string;
  country?: string;
  city?: string;
  area?: string;
  assigned_area?: string;
  assigned_area_name?: string;
  commission_rate_percentage: string | number;
  commission_type: CommissionType;
  payout_slabs: PayoutSlab[];
  // New customers: AUTO = monthly bill, DATEWISE = renew (prepaid). The ISP decides what the dealer may change.
  billing_mode?: "AUTO" | "DATEWISE";
  allow_billing_mode_change?: boolean;
  allow_custom_fee?: boolean;
  parent_dealer: string | null;
  parent_dealer_name: string | null;
  parent_dealer_code: string | null;
  sub_dealers_count: number;
  has_portal_login?: boolean;
  joining_date: string;
  status: DealerStatus;
  notes?: string;
  customers_count?: number;
  created_at: string;
  updated_at: string;
}

export interface DealerCreatePayload {
  name: string;
  company_name?: string;
  cnic?: string;
  phone: string;
  alternate_phone?: string;
  email?: string;
  address_line?: string;
  country?: string;
  city?: string;
  area?: string;
  assigned_area?: string;
  commission_rate_percentage?: number | string;
  commission_type?: CommissionType;
  payout_slabs?: { min_active_users: number; monthly_amount: string | number }[];
  billing_mode?: "AUTO" | "DATEWISE";
  allow_billing_mode_change?: boolean;
  allow_custom_fee?: boolean;
  parent_dealer?: string | null;
  // New dealers only: create their portal login in the same step; the password is emailed to them (WhatsApp too when connected).
  portal_email?: string;
  joining_date?: string;
  status?: DealerStatus;
  notes?: string;
}

export interface Dealer360Data {
  dealer: DealerItem;
  metrics: {
    total_customers: number;
    active_customers: number;
    inactive_customers: number;
    total_invoiced: string;
    total_collected: string;
    total_outstanding: string;
    calculated_commission: string;
    payout: DealerPayout;
  };
  sub_dealers: { id: string; dealer_code: string; name: string; status: DealerStatus }[];
  areas?: { id: string; name: string; city: string; notes: string; is_active: boolean }[];
  customers: {
    id: string;
    customer_number: string;
    full_name: string;
    phone: string;
    is_active: boolean;
    created_at: string;
    service_number: string | null;
    service_status: string | null;
    package_name: string | null;
    monthly_price: string | number | null;
  }[];
  recent_collections: {
    id: string;
    payment_number: string;
    amount: string;
    payment_method: string;
    paid_at: string;
    customer_name: string;
    customer_number: string;
  }[];
}

export const dealersService = {
  async getDealers(params?: { status?: string; city?: string; area?: string; search?: string }): Promise<DealerItem[]> {
    const query = new URLSearchParams();
    if (params?.status) query.set("status", params.status);
    if (params?.city) query.set("city", params.city);
    if (params?.area) query.set("area", params.area);
    if (params?.search) query.set("search", params.search);

    const qs = query.toString();
    const res = await apiRequest<ListResponse<DealerItem>>(`/customers/dealers/${qs ? `?${qs}` : ""}`);
    return normalizeList<DealerItem>(res);
  },

  getDealer(id: string) {
    return apiRequest<DealerItem>(`/customers/dealers/${id}/`);
  },

  createDealer(data: DealerCreatePayload) {
    return apiRequest<DealerItem & { login_sent_to?: string | null }>("/customers/dealers/", {
      method: "POST",
      body: data,
    });
  },

  updateDealer(id: string, data: Partial<DealerCreatePayload>) {
    return apiRequest<DealerItem>(`/customers/dealers/${id}/`, {
      method: "PATCH",
      body: data,
    });
  },

  toggleStatus(id: string) {
    return apiRequest<{ id: string; dealer_code: string; name: string; status: DealerStatus }>(
      `/customers/dealers/${id}/status/`,
      {
        method: "PATCH",
      }
    );
  },

  getDealer360(id: string) {
    return apiRequest<Dealer360Data>(`/customers/dealers/${id}/360/`);
  },
};
