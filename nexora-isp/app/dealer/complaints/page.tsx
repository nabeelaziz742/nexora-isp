"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2, MessageSquareWarning, Package, Plus, X } from "lucide-react";
import { toast } from "sonner";

import { isFullDealerAccess, useDealerMe } from "@/components/dealers/DealerMeContext";
import { ApiError } from "@/services/api-error";
import {
  dealerPortalService,
  type DealerComplaintCustomerOption,
  type DealerComplaintRow,
  type DealerPaymentMethod,
} from "@/services/dealer-portal.service";

const inputClass =
  "mt-1 h-10 w-full rounded-lg border border-[#263142] bg-[#070B12] px-3 text-sm text-white placeholder:text-slate-600 focus:border-blue-500 focus:outline-none";

function statusBadge(status: string) {
  if (status === "RESOLVED" || status === "CLOSED" || status === "CUSTOMER_CONFIRMED") {
    return "bg-emerald-500/15 text-emerald-400";
  }
  if (status === "CANCELLED") {
    return "bg-slate-500/15 text-slate-400";
  }
  if (status === "ESCALATED") {
    return "bg-red-500/15 text-red-400";
  }
  return "bg-amber-500/15 text-amber-400";
}

export default function DealerComplaintsPage() {
  const me = useDealerMe();
  const allowed = isFullDealerAccess(me) || me.rights.can_manage_complaints;
  const canManageStatus = Boolean(me.is_owner_impersonation);
  const [managingId, setManagingId] = useState("");

  const [rows, setRows] = useState<DealerComplaintRow[]>([]);
  const [customers, setCustomers] = useState<DealerComplaintCustomerOption[]>([]);
  const [categories, setCategories] = useState<{ value: string; label: string }[]>([]);
  const [priorities, setPriorities] = useState<{ value: string; label: string }[]>([]);
  const [statusFilter, setStatusFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [openModal, setOpenModal] = useState(false);
  const [selectedServiceId, setSelectedServiceId] = useState("");
  const [category, setCategory] = useState("CONNECTIVITY");
  const [priority, setPriority] = useState("MEDIUM");
  const [subject, setSubject] = useState("");
  const [description, setDescription] = useState("");
  const [saving, setSaving] = useState(false);

  // Item fitted while fixing a complaint (charger, patch cord...).
  const canCollect = isFullDealerAccess(me) || me.rights.can_collect_payments;
  const [chargeRow, setChargeRow] = useState<DealerComplaintRow | null>(null);
  const [chargeItem, setChargeItem] = useState("");
  const [chargeQty, setChargeQty] = useState("1");
  const [chargePrice, setChargePrice] = useState("");
  const [chargeMode, setChargeMode] = useState<"CASH_NOW" | "NEXT_BILL">("NEXT_BILL");
  const [chargeMethod, setChargeMethod] = useState<DealerPaymentMethod>("CASH");
  const [chargeSaving, setChargeSaving] = useState(false);

  function openCharge(row: DealerComplaintRow) {
    setChargeRow(row);
    setChargeItem("");
    setChargeQty("1");
    setChargePrice("");
    setChargeMode("NEXT_BILL");
    setChargeMethod("CASH");
  }

  async function saveCharge() {
    if (!chargeRow || !chargeItem.trim() || !(Number(chargePrice) > 0)) return;
    setChargeSaving(true);
    try {
      const res = await dealerPortalService.addComplaintCharge(chargeRow.id, {
        description: chargeItem.trim(),
        quantity: Math.max(1, Number(chargeQty) || 1),
        unit_price: chargePrice,
        settle_mode: chargeMode,
        ...(chargeMode === "CASH_NOW" ? { payment_method: chargeMethod } : {}),
      });
      toast.success(
        res.charge.settle_mode === "CASH_NOW"
          ? `PKR ${Number(res.charge.amount).toLocaleString("en-PK")} received for ${res.charge.description}.`
          : `${res.charge.description} added to the next bill.`,
      );
      setChargeRow(null);
      void load(statusFilter);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Unable to add the charge.");
    } finally {
      setChargeSaving(false);
    }
  }

  const load = useCallback(async (filter: string) => {
    if (!allowed) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const res = await dealerPortalService.getComplaints(filter);
      setRows(res.results);
      setCustomers(res.customers);
      setCategories(res.categories);
      setPriorities(res.priorities);
      setError("");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Unable to load complaints.");
    } finally {
      setLoading(false);
    }
  }, [allowed]);

  useEffect(() => {
    void load(statusFilter);
  }, [load, statusFilter]);

  function openNewModal() {
    const first = customers[0];
    setSelectedServiceId(first ? first.service_id : "");
    setCategory(categories[0]?.value ?? "CONNECTIVITY");
    setPriority("MEDIUM");
    setSubject("");
    setDescription("");
    setOpenModal(true);
  }

  async function handleCreate(event: React.FormEvent) {
    event.preventDefault();
    const chosen = customers.find((c) => c.service_id === selectedServiceId);
    if (!chosen) {
      toast.error("Select a customer first.");
      return;
    }
    if (!subject.trim() || !description.trim()) {
      toast.error("Subject and details are required.");
      return;
    }
    setSaving(true);
    try {
      await dealerPortalService.createComplaint({
        customer_id: chosen.customer_id,
        service_account_id: chosen.service_id,
        category,
        priority,
        subject: subject.trim(),
        description: description.trim(),
      });
      toast.success("Complaint sent to the ISP support team.");
      setOpenModal(false);
      void load(statusFilter);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not log complaint.");
    } finally {
      setSaving(false);
    }
  }

  async function handleStatusAction(row: DealerComplaintRow, action: "IN_PROGRESS" | "RESOLVE" | "CLOSE") {
    let resolutionSummary = "";
    if (action === "RESOLVE") {
      const promptText = window.prompt(`Resolution summary for ${row.complaint_number}:`, "Issue resolved by ISP team");
      if (promptText === null) return;
      resolutionSummary = promptText.trim() || "Issue resolved by ISP team";
    }
    setManagingId(row.id);
    try {
      const updated = await dealerPortalService.manageComplaint(row.id, {
        action,
        ...(action === "RESOLVE" ? { resolution_summary: resolutionSummary } : {}),
      });
      setRows((current) => current.map((item) => (item.id === updated.id ? updated : item)));
      toast.success(`Complaint ${updated.complaint_number} updated.`);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Unable to update complaint.");
    } finally {
      setManagingId("");
    }
  }

  if (!allowed) {
    return (
      <div className="rounded-xl border border-[#1C2431] bg-[#0D1117] p-8 text-center text-sm text-slate-400">
        You do not have permission to view or log complaints.
      </div>
    );
  }

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-white">Complaints</h1>
          <p className="text-sm text-slate-400">
            Log customer issues for the ISP support desk and track their status.
          </p>
        </div>
        <button
          type="button"
          onClick={openNewModal}
          disabled={customers.length === 0}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-blue-600 px-4 text-xs font-semibold text-white hover:bg-blue-500 disabled:cursor-not-allowed disabled:bg-slate-600"
        >
          <Plus className="h-3.5 w-3.5" /> New Complaint
        </button>
      </div>

      <div className="mb-4 flex flex-wrap gap-2">
        {[
          { value: "", label: "All" },
          { value: "OPEN", label: "Open" },
          { value: "IN_PROGRESS", label: "In Progress" },
          { value: "RESOLVED", label: "Resolved" },
        ].map((chip) => (
          <button
            key={chip.label}
            type="button"
            onClick={() => setStatusFilter(chip.value)}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium ${
              statusFilter === chip.value
                ? "bg-blue-600 text-white"
                : "border border-[#1C2431] bg-[#0D1117] text-slate-400 hover:text-white"
            }`}
          >
            {chip.label}
          </button>
        ))}
      </div>

      {error && (
        <div className="mb-4 rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-400">
          {error}
        </div>
      )}

      {loading ? (
        <div className="flex justify-center py-12">
          <Loader2 className="h-6 w-6 animate-spin text-blue-500" />
        </div>
      ) : rows.length === 0 ? (
        <div className="rounded-xl border border-[#1C2431] bg-[#0D1117] p-8 text-center text-sm text-slate-500">
          <MessageSquareWarning className="mx-auto mb-2 h-6 w-6 text-slate-600" />
          No complaints found.
        </div>
      ) : (
        <ul className="space-y-2.5">
          {rows.map((row) => (
            <li key={row.id} className="rounded-xl border border-[#1C2431] bg-[#0D1117] p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs text-slate-500">{row.complaint_number}</span>
                    <span className={`rounded px-1.5 py-0.5 text-[11px] font-medium ${statusBadge(row.status)}`}>
                      {row.status_label}
                    </span>
                    <span className="rounded bg-[#111927] px-1.5 py-0.5 text-[11px] text-slate-400">
                      {row.category_label} · {row.priority_label}
                    </span>
                  </div>
                  <p className="mt-1.5 text-sm font-semibold text-white">{row.subject}</p>
                  <p className="mt-0.5 text-xs text-slate-400">
                    {row.customer_name} · {row.service_number || row.customer_phone}
                  </p>
                </div>
                <span className="text-xs text-slate-500">
                  {new Date(row.created_at).toLocaleDateString("en-GB", {
                    day: "2-digit",
                    month: "short",
                    year: "numeric",
                  })}
                </span>
              </div>
              <p className="mt-2 whitespace-pre-wrap text-xs text-slate-300">{row.description}</p>
              {row.resolution_summary && (
                <div className="mt-2.5 rounded-lg border border-emerald-500/20 bg-emerald-500/5 px-3 py-2 text-xs text-emerald-300">
                  Resolution: {row.resolution_summary}
                </div>
              )}
              {(row.charges ?? []).length > 0 && (
                <ul className="mt-2.5 space-y-1 rounded-lg border border-[#1C2431] bg-[#070B12] px-3 py-2 text-xs">
                  {(row.charges ?? []).map((charge) => (
                    <li key={charge.id} className="flex justify-between gap-2 text-slate-300">
                      <span>
                        {charge.description} x{charge.quantity}
                        <span className={charge.settle_mode === "CASH_NOW" ? "ml-1 text-emerald-400" : "ml-1 text-amber-400"}>
                          · {charge.settle_mode_label}
                        </span>
                      </span>
                      <span className="font-semibold text-white">PKR {Number(charge.amount).toLocaleString("en-PK")}</span>
                    </li>
                  ))}
                </ul>
              )}
              {row.status !== "CANCELLED" && (
                <button
                  type="button"
                  onClick={() => openCharge(row)}
                  className="mt-2.5 inline-flex h-8 items-center gap-1 rounded-lg border border-[#263142] px-2.5 text-xs text-slate-200 hover:bg-[#121821]"
                >
                  <Package className="h-3.5 w-3.5" /> Add item / charge
                </button>
              )}
              {canManageStatus && !["CLOSED", "CANCELLED"].includes(row.status) && (
                <div className="mt-3 flex flex-wrap gap-2">
                  {["NEW", "OPEN", "ACKNOWLEDGED", "ASSIGNED"].includes(row.status) && (
                    <button
                      type="button"
                      onClick={() => void handleStatusAction(row, "IN_PROGRESS")}
                      disabled={managingId === row.id}
                      className="rounded-lg border border-blue-500/30 bg-blue-500/10 px-2.5 py-1 text-xs font-medium text-blue-300 hover:bg-blue-500/20 disabled:opacity-50"
                    >
                      Mark In Progress
                    </button>
                  )}
                  {row.status !== "RESOLVED" && row.status !== "CUSTOMER_CONFIRMED" && (
                    <button
                      type="button"
                      onClick={() => void handleStatusAction(row, "RESOLVE")}
                      disabled={managingId === row.id}
                      className="rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
                    >
                      Resolve
                    </button>
                  )}
                  {["RESOLVED", "CUSTOMER_CONFIRMED"].includes(row.status) && (
                    <button
                      type="button"
                      onClick={() => void handleStatusAction(row, "CLOSE")}
                      disabled={managingId === row.id}
                      className="rounded-lg border border-[#263142] bg-[#121821] px-2.5 py-1 text-xs font-medium text-slate-200 hover:bg-[#1C2431] disabled:opacity-50"
                    >
                      Close
                    </button>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {chargeRow && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 sm:items-center" onClick={() => !chargeSaving && setChargeRow(null)}>
          <div onClick={(e) => e.stopPropagation()} className="w-full max-w-md rounded-t-2xl border border-[#263142] bg-[#0D1117] p-5 sm:rounded-2xl">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-bold text-white">Item fitted</h2>
              <button type="button" onClick={() => setChargeRow(null)} className="text-slate-400 hover:text-white" aria-label="Close">
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-1 text-sm text-slate-400">
              {chargeRow.complaint_number} · {chargeRow.customer_name}
            </p>
            <label className="mt-4 block text-xs text-slate-400">
              Item
              <input value={chargeItem} onChange={(e) => setChargeItem(e.target.value)} placeholder="e.g. Router charger" className={inputClass} />
            </label>
            <div className="mt-3 grid grid-cols-2 gap-3">
              <label className="text-xs text-slate-400">
                Quantity
                <input type="number" min="1" value={chargeQty} onChange={(e) => setChargeQty(e.target.value)} className={inputClass} />
              </label>
              <label className="text-xs text-slate-400">
                Price each (PKR)
                <input type="number" min="1" inputMode="numeric" value={chargePrice} onChange={(e) => setChargePrice(e.target.value)} className={inputClass} />
              </label>
            </div>
            <div className="mt-3 space-y-2 text-sm text-slate-200">
              <label className="flex items-center gap-2">
                <input type="radio" checked={chargeMode === "NEXT_BILL"} onChange={() => setChargeMode("NEXT_BILL")} />
                Add to the next bill
              </label>
              <label className={`flex items-center gap-2 ${canCollect ? "" : "opacity-50"}`}>
                <input type="radio" disabled={!canCollect} checked={chargeMode === "CASH_NOW"} onChange={() => setChargeMode("CASH_NOW")} />
                Customer paid now
              </label>
            </div>
            {chargeMode === "CASH_NOW" && (
              <label className="mt-3 block text-xs text-slate-400">
                Paid as
                <select value={chargeMethod} onChange={(e) => setChargeMethod(e.target.value as DealerPaymentMethod)} className={inputClass}>
                  <option value="CASH">Cash</option>
                  <option value="MOBILE_WALLET">JazzCash / Easypaisa</option>
                  <option value="BANK_TRANSFER">Bank Transfer</option>
                </select>
              </label>
            )}
            {Number(chargePrice) > 0 && (
              <p className="mt-3 text-sm text-slate-300">
                Total: <span className="font-semibold text-white">PKR {(Number(chargePrice) * Math.max(1, Number(chargeQty) || 1)).toLocaleString("en-PK")}</span>
              </p>
            )}
            <div className="mt-5 flex gap-2">
              <button type="button" onClick={() => setChargeRow(null)} disabled={chargeSaving} className="h-9 flex-1 rounded-lg border border-[#263142] text-sm text-slate-300">
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void saveCharge()}
                disabled={chargeSaving || !chargeItem.trim() || !(Number(chargePrice) > 0)}
                className="flex h-9 flex-1 items-center justify-center gap-2 rounded-lg bg-blue-600 text-sm font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
              >
                {chargeSaving && <Loader2 className="h-4 w-4 animate-spin" />} Save
              </button>
            </div>
          </div>
        </div>
      )}

      {openModal && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 sm:items-center"
          onClick={() => !saving && setOpenModal(false)}
        >
          <form
            onSubmit={handleCreate}
            onClick={(e) => e.stopPropagation()}
            className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-t-2xl border border-[#263142] bg-[#0D1117] p-5 sm:rounded-2xl"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-white">Log customer complaint</h2>
              <button
                type="button"
                onClick={() => setOpenModal(false)}
                className="text-slate-400 hover:text-white"
                aria-label="Close"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <label className="mt-4 block text-xs text-slate-400">
              Customer *
              <select
                value={selectedServiceId}
                onChange={(e) => setSelectedServiceId(e.target.value)}
                className={inputClass}
              >
                {customers.map((c) => (
                  <option key={c.service_id} value={c.service_id}>
                    {c.customer_name} · {c.service_number} ({c.phone})
                  </option>
                ))}
              </select>
            </label>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <label className="text-xs text-slate-400">
                Category
                <select value={category} onChange={(e) => setCategory(e.target.value)} className={inputClass}>
                  {categories.map((c) => (
                    <option key={c.value} value={c.value}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-xs text-slate-400">
                Priority
                <select value={priority} onChange={(e) => setPriority(e.target.value)} className={inputClass}>
                  {priorities.map((p) => (
                    <option key={p.value} value={p.value}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label className="mt-3 block text-xs text-slate-400">
              Subject *
              <input
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="e.g. Red light blinking on ONU"
                className={inputClass}
              />
            </label>
            <label className="mt-3 block text-xs text-slate-400">
              Problem details *
              <textarea
                rows={4}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Describe the issue and customer availability"
                className="mt-1 w-full rounded-lg border border-[#263142] bg-[#070B12] p-2.5 text-sm text-white focus:border-blue-500 focus:outline-none"
              />
            </label>
            <div className="mt-5 flex gap-2">
              <button
                type="button"
                onClick={() => setOpenModal(false)}
                disabled={saving}
                className="h-9 flex-1 rounded-lg border border-[#263142] text-sm text-slate-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving || !subject.trim() || !description.trim()}
                className="flex h-9 flex-1 items-center justify-center gap-2 rounded-lg bg-blue-600 text-sm font-semibold text-white hover:bg-blue-500 disabled:cursor-not-allowed disabled:bg-slate-600"
              >
                {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                Submit Complaint
              </button>
            </div>
          </form>
        </div>
      )}
    </>
  );
}
