"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2, Send, UserPlus } from "lucide-react";
import { toast } from "sonner";

import { useDealerMe } from "@/components/dealers/DealerMeContext";
import { ApiError } from "@/services/api-error";
import {
  dealerPortalService,
  type DealerRequestPayload,
  type DealerRequestRow,
} from "@/services/dealer-portal.service";

const inputClass =
  "mt-1 h-11 w-full rounded-lg border border-[#263142] bg-[#070A0F] px-3 text-sm text-slate-200 placeholder-slate-500 focus:border-blue-500 focus:outline-none";

const EMPTY: DealerRequestPayload = {
  full_name: "",
  customer_number: "",
  phone: "",
  alternate_phone: "",
  email: "",
  cnic: "",
  address_line: "",
  city: "",
  area: "",
  nearest_location: "",
  billing_day: null,
  bill_this_month: true,
  monthly_amount: "",
  monthly_discount: "",
  preferred_package: "",
  assigned_employee: "",
  notes: "",
};

function statusClass(status: string) {
  if (status === "CONVERTED") return "text-emerald-400";
  if (["LOST", "CANCELLED", "NOT_FEASIBLE"].includes(status)) return "text-slate-500";
  return "text-amber-400";
}

export default function DealerRequestsPage() {
  const me = useDealerMe();
  const canManageStatus = Boolean(me.is_owner_impersonation);
  const [rows, setRows] = useState<DealerRequestRow[]>([]);
  const [packages, setPackages] = useState<{ id: string; name: string; monthly_price: string }[]>([]);
  const [areas, setAreas] = useState<{ id: string; name: string; city: string }[]>([]);
  const [employees, setEmployees] = useState<{ id: string; name: string }[]>([]);
  const [form, setForm] = useState<DealerRequestPayload>(EMPTY);
  const [defaultCity, setDefaultCity] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [updatingId, setUpdatingId] = useState("");
  const [error, setError] = useState("");
  // Discounts lower the ISP's bill, so the field shows only when the ISP allows it.
  const [canDiscount, setCanDiscount] = useState(Boolean(me.is_owner_impersonation));

  useEffect(() => {
    dealerPortalService
      .getCompanyInfo()
      .then((info) => setCanDiscount(info.allow_custom_fee || Boolean(me.is_owner_impersonation)))
      .catch(() => undefined);
  }, [me.is_owner_impersonation]);

  const chosenPackage = packages.find((p) => p.id === form.preferred_package);
  const amountValue = Number(form.monthly_amount || chosenPackage?.monthly_price || 0);
  const discountValue = Number(form.monthly_discount || 0);
  const totalValue = amountValue - discountValue;
  const discountTooBig = Boolean(amountValue && discountValue >= amountValue);

  const load = useCallback(async () => {
    try {
      const data = await dealerPortalService.getRequests();
      setRows(data.results);
      setPackages(data.packages);
      setAreas(data.areas ?? []);
      setEmployees(data.employees ?? []);
      setDefaultCity(data.default_city);
      setForm((current) => (current.city ? current : { ...current, city: data.default_city }));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Unable to load your requests.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const set = <K extends keyof DealerRequestPayload>(key: K, value: DealerRequestPayload[K]) =>
    setForm((current) => ({ ...current, [key]: value }));

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError("");
    try {
      const row = await dealerPortalService.createRequest({
        ...form,
        preferred_package: form.preferred_package || null,
        monthly_amount: canDiscount && form.monthly_amount ? form.monthly_amount : null,
        monthly_discount: canDiscount && form.monthly_discount ? form.monthly_discount : null,
        assigned_employee: form.assigned_employee || null,
      });
      toast.success(`Sent to the office as ${row.inquiry_number}. They will install the connection.`);
      setForm({ ...EMPTY, city: defaultCity });
      setRows((current) => [row, ...current]);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Unable to send the request.");
    } finally {
      setSaving(false);
    }
  }

  async function updateRequestStatus(
    row: DealerRequestRow,
    nextStatus: "NEW" | "CONTACTED" | "FEASIBILITY_PENDING" | "FEASIBLE" | "NOT_FEASIBLE" | "FOLLOW_UP" | "LOST" | "CANCELLED",
  ) {
    setUpdatingId(row.id);
    try {
      const updated = await dealerPortalService.manageRequest(row.id, { status: nextStatus });
      setRows((current) => current.map((item) => (item.id === updated.id ? updated : item)));
      toast.success(`Updated ${row.inquiry_number} status.`);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Unable to update request status.");
    } finally {
      setUpdatingId("");
    }
  }

  const canSubmit =
    form.full_name.trim() &&
    form.customer_number.trim() &&
    form.phone.trim() &&
    form.address_line.trim() &&
    form.city.trim() &&
    !saving;

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_1fr]">
      <form onSubmit={submit} className="rounded-xl border border-[#1C2431] bg-[#0D1117] p-4">
        <div className="flex items-center gap-2">
          <UserPlus className="h-5 w-5 text-blue-400" />
          <h1 className="text-lg font-bold text-white">New customer</h1>
        </div>
        <p className="mt-1 text-xs text-slate-400">
          Send a new connection to the office. They check the area, install it and the customer is added under you.
        </p>

        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <label className="text-xs text-slate-400 sm:col-span-2">
            Customer name *
            <input value={form.full_name} onChange={(e) => set("full_name", e.target.value)} className={inputClass} />
          </label>
          <label className="text-xs text-slate-400 sm:col-span-2">
            Customer ID *
            <input
              value={form.customer_number}
              onChange={(e) => set("customer_number", e.target.value)}
              placeholder="Enter customer ID (e.g. 1001)"
              className={inputClass}
            />
          </label>
          <label className="text-xs text-slate-400">
            Mobile number *
            <input inputMode="tel" value={form.phone} onChange={(e) => set("phone", e.target.value)} placeholder="03001234567" className={inputClass} />
          </label>
          <label className="text-xs text-slate-400">
            Other number
            <input inputMode="tel" value={form.alternate_phone} onChange={(e) => set("alternate_phone", e.target.value)} className={inputClass} />
          </label>
          <label className="text-xs text-slate-400 sm:col-span-2">
            Email
            <input type="email" value={form.email} onChange={(e) => set("email", e.target.value)} placeholder="Optional" className={inputClass} />
          </label>
          <label className="text-xs text-slate-400 sm:col-span-2">
            Address *
            <input value={form.address_line} onChange={(e) => set("address_line", e.target.value)} placeholder="House / street / block" className={inputClass} />
          </label>
          <label className="text-xs text-slate-400 sm:col-span-2">
            Nearest location
            <input
              value={form.nearest_location}
              onChange={(e) => set("nearest_location", e.target.value)}
              placeholder="e.g. near Jamia Masjid"
              className={inputClass}
            />
          </label>
          <label className="text-xs text-slate-400">
            Area
            {areas.length > 0 ? (
              <select
                value={form.area}
                onChange={(e) => {
                  const selected = areas.find((a) => a.name === e.target.value);
                  set("area", e.target.value);
                  if (selected?.city && (!form.city || form.city === defaultCity)) {
                    set("city", selected.city);
                  }
                }}
                className={inputClass}
              >
                <option value="">Select area</option>
                {areas.map((area) => (
                  <option key={area.id} value={area.name}>
                    {area.name}{area.city ? ` (${area.city})` : ""}
                  </option>
                ))}
              </select>
            ) : (
              <input value={form.area} onChange={(e) => set("area", e.target.value)} className={inputClass} />
            )}
          </label>
          <label className="text-xs text-slate-400">
            City *
            <input value={form.city} onChange={(e) => set("city", e.target.value)} className={inputClass} />
          </label>
          <label className="text-xs text-slate-400">
            CNIC
            <input value={form.cnic} onChange={(e) => set("cnic", e.target.value)} placeholder="35202-1234567-1" className={inputClass} />
          </label>
          <label className="text-xs text-slate-400">
            Package
            <select
              value={form.preferred_package ?? ""}
              onChange={(e) => {
                const picked = packages.find((p) => p.id === e.target.value);
                setForm((current) => ({
                  ...current,
                  preferred_package: e.target.value,
                  monthly_amount: picked ? String(Number(picked.monthly_price)) : "",
                }));
              }}
              className={inputClass}
            >
              <option value="">Not decided</option>
              {packages.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} · PKR {Number(p.monthly_price).toLocaleString("en-PK", { maximumFractionDigits: 0 })}
                </option>
              ))}
            </select>
          </label>
          {canDiscount && (
            <>
              <label className="text-xs text-slate-400">
                Package amount (PKR / month)
                <input
                  type="number"
                  min="1"
                  inputMode="numeric"
                  value={form.monthly_amount ?? ""}
                  onChange={(e) => set("monthly_amount", e.target.value)}
                  disabled={!chosenPackage}
                  placeholder={chosenPackage ? String(Number(chosenPackage.monthly_price)) : "Choose a package first"}
                  className={inputClass}
                />
              </label>
              <label className="text-xs text-slate-400">
                Discount (PKR / month)
                <input
                  type="number"
                  min="0"
                  inputMode="numeric"
                  value={form.monthly_discount ?? ""}
                  onChange={(e) => set("monthly_discount", e.target.value)}
                  placeholder="0"
                  className={inputClass}
                />
              </label>
              <div className="rounded-lg border border-[#263142] bg-[#070A0F] px-3 py-2 text-xs sm:col-span-2">
                {discountTooBig ? (
                  <span className="text-red-400">Discount must be less than the package amount.</span>
                ) : (
                  <span className="text-slate-400">
                    Monthly bill (amount − discount):{" "}
                    <span className="text-base font-bold text-white">
                      PKR {(amountValue ? totalValue : 0).toLocaleString("en-PK", { maximumFractionDigits: 0 })}
                    </span>
                    {" "}every month
                  </span>
                )}
              </div>
            </>
          )}
          <label className="text-xs text-slate-400">
            Billing date
            <select
              value={form.billing_day ?? ""}
              onChange={(e) => set("billing_day", e.target.value ? Number(e.target.value) : null)}
              className={inputClass}
            >
              <option value="">Office decides</option>
              {Array.from({ length: 28 }, (_, i) => i + 1).map((day) => (
                <option key={day} value={day}>{day} of every month</option>
              ))}
            </select>
          </label>
          <label className="flex items-start gap-2 self-end pb-2 text-xs text-slate-300">
            <input
              type="checkbox"
              checked={form.bill_this_month ?? true}
              onChange={(e) => set("bill_this_month", e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-[#263142] bg-[#070A0F]"
            />
            <span>
              Bill from this month
              <span className="block text-[11px] text-slate-500">
                {form.bill_this_month ?? true ? "First bill is made for the month of connection." : "No bill this month. First bill next month."}
              </span>
            </span>
          </label>

            <label className="text-xs text-slate-400 sm:col-span-2">
              Assign Employee
              <select
                value={form.assigned_employee ?? ""}
                onChange={(e) => set("assigned_employee", e.target.value)}
                className={inputClass}
              >
                <option value="">Not assigned</option>
                {employees.map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {emp.name}
                  </option>
                ))}
              </select>
            </label>
          <label className="text-xs text-slate-400 sm:col-span-2">
            Notes for the office
            <textarea value={form.notes} onChange={(e) => set("notes", e.target.value)} rows={2}
              placeholder="e.g. best time to visit"
              className="mt-1 w-full rounded-lg border border-[#263142] bg-[#070A0F] px-3 py-2 text-sm text-slate-200 placeholder-slate-500 focus:border-blue-500 focus:outline-none" />
          </label>
        </div>

        {error && <p className="mt-3 text-sm text-red-400">{error}</p>}
        <button
          type="submit"
          disabled={!canSubmit}
          className="mt-4 flex h-9 w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-500 disabled:cursor-not-allowed disabled:bg-slate-500"
        >
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} Send to Office
        </button>
      </form>

      <section>
        <h2 className="mb-2 text-sm font-semibold text-white">My requests</h2>
        {loading ? (
          <div className="flex justify-center py-10"><Loader2 className="h-5 w-5 animate-spin text-blue-500" /></div>
        ) : rows.length === 0 ? (
          <div className="rounded-xl border border-[#1C2431] bg-[#0D1117] p-6 text-center text-sm text-slate-500">No requests yet.</div>
        ) : (
          <ul className="divide-y divide-[#1C2431] rounded-xl border border-[#1C2431] bg-[#0D1117]">
            {rows.map((row) => (
              <li key={row.id} className="flex items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-slate-200">
                    {row.full_name}
                    {row.customer_number ? <span className="text-slate-500"> · ID {row.customer_number}</span> : ""}
                  </p>
                  <p className="text-xs text-slate-500">
                    {row.phone}{row.area ? ` · ${row.area}` : ""}{row.nearest_location ? ` (${row.nearest_location})` : ""}
                    {row.package_name ? ` · ${row.package_name}` : ""}
                    {row.bill_this_month === false ? " · first bill next month" : ""}
                    {row.monthly_amount ? ` · amount PKR ${Number(row.monthly_amount).toLocaleString("en-PK")}` : ""}
                    {row.monthly_discount ? ` · PKR ${Number(row.monthly_discount).toLocaleString("en-PK")} off monthly` : ""}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    {row.inquiry_number} · {new Date(row.created_at).toLocaleDateString("en-GB", { day: "2-digit", month: "short" })}
                    {row.assigned_employee_name ? ` · ${row.assigned_employee_name}` : ""}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <span className={`text-xs font-semibold ${statusClass(row.status)}`}>{row.status_label}</span>
                  {canManageStatus && row.status !== "CONVERTED" && (
                    <select
                      aria-label={`Status for ${row.inquiry_number}`}
                      value={row.status}
                      disabled={updatingId === row.id}
                      onChange={(e) =>
                        void updateRequestStatus(
                          row,
                          e.target.value as "NEW" | "CONTACTED" | "FEASIBILITY_PENDING" | "FEASIBLE" | "NOT_FEASIBLE" | "FOLLOW_UP" | "LOST" | "CANCELLED",
                        )
                      }
                      className="h-8 rounded-lg border border-[#263142] bg-[#070A0F] px-2 text-xs text-slate-200 focus:border-blue-500 focus:outline-none disabled:opacity-50"
                    >
                      <option value="NEW">New</option>
                      <option value="CONTACTED">Contacted</option>
                      <option value="FEASIBILITY_PENDING">Feasibility Pending</option>
                      <option value="FEASIBLE">Feasible</option>
                      <option value="NOT_FEASIBLE">Not Feasible</option>
                      <option value="FOLLOW_UP">Follow-up</option>
                      <option value="LOST">Not Proceeding</option>
                      <option value="CANCELLED">Cancelled</option>
                    </select>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
