import { apiBlob, apiRequest } from "@/services/api-client";
import { setAuthTokens } from "@/services/auth-storage";

export interface AuthUser {
  id: string;
  email: string;
  first_name: string;
  last_name: string;
}

export interface AuthOrganization {
  id: string;
  name: string;
  code: string;
}

export interface LoginRequest {
  // Sign-in is email + password; the code is optional and no longer sent by the login page.
  organization_code?: string;
  email: string;
  password: string;
}

export interface LoginResponse {
  access: string;
  refresh: string;
  role: string;
  effective_role?: string;
  user: AuthUser;
  organization: AuthOrganization;
}

export interface CurrentSessionResponse {
  user: AuthUser;
  organization: AuthOrganization;
  role: string;
  effective_role?: string;
}

function storeSession(
  session: CurrentSessionResponse,
): void {
  if (typeof window === "undefined") {
    return;
  }

  window.localStorage.setItem(
    "nexora_user",
    JSON.stringify(session.user),
  );

  window.localStorage.setItem(
    "nexora_organization",
    JSON.stringify(session.organization),
  );

  window.localStorage.setItem(
    "nexora_role",
    session.role,
  );

  if (session.effective_role) {
    window.localStorage.setItem(
      "nexora_effective_role",
      session.effective_role,
    );
  } else {
    window.localStorage.removeItem("nexora_effective_role");
  }
}

export async function login(
  data: LoginRequest,
): Promise<LoginResponse> {
  const response = await apiRequest<LoginResponse>(
    "/auth/login/",
    {
      method: "POST",
      body: data,
      skipAuth: true,
      retryOnUnauthorized: false,
    },
  );

  setAuthTokens(
    response.access,
    response.refresh,
  );

  storeSession(response);

  return response;
}

export async function getCurrentSession(): Promise<CurrentSessionResponse> {
  const response =
    await apiRequest<CurrentSessionResponse>(
      "/auth/me/",
      {
        method: "GET",
      },
    );

  storeSession(response);

  return response;
}

// --- Passwords ---------------------------------------------------------------

export function changePassword(currentPassword: string, newPassword: string) {
  return apiRequest<{ detail: string }>("/auth/change-password/", {
    method: "POST",
    body: { current_password: currentPassword, new_password: newPassword },
  });
}

export function requestPasswordReset(email: string) {
  return apiRequest<{ detail: string }>("/auth/password-reset/", {
    method: "POST",
    body: { email },
    skipAuth: true,
  });
}

export function confirmPasswordReset(uid: string, token: string, newPassword: string) {
  return apiRequest<{ detail: string }>("/auth/password-reset/confirm/", {
    method: "POST",
    body: { uid, token, new_password: newPassword },
    skipAuth: true,
  });
}

export interface OwnerSubscriptionStatus {
  tracked: boolean;
  monthly_fee: string;
  paid_until: string | null;
  days_left: number | null;
  lock_date: string | null;
  show_notice: boolean;
  payment: { bank_name: string; account_title: string; account_number: string; iban: string };
  payments: OwnerSubscriptionPayment[];
}

export interface OwnerSubscriptionPayment {
  id: string;
  receipt_number: string;
  amount: string;
  months: number;
  period_start: string;
  period_end: string;
  method: string;
  created_at: string;
}

export function getOwnerSubscription() {
  return apiRequest<OwnerSubscriptionStatus>("/onboarding/subscription/");
}

export function getOwnerSubscriptionReceipt(paymentId: string) {
  return apiBlob(`/onboarding/subscription/payments/${paymentId}/receipt/`);
}
