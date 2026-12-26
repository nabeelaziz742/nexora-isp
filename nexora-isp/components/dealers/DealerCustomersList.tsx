"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Ban,
  BookOpen,
  Download,
  Eye,
  Loader2,
  MessageSquare,
  Pencil,
  Plus,
  Printer,
  RefreshCw,
  Search,
  UserCheck,
  Wallet,
  X,
  Zap,
} from "lucide-react";
import { toast } from "sonner";

import { canSeeCustomers, isFullDealerAccess, useDealerMe } from "@/components/dealers/DealerMeContext";
import Pagination from "@/components/ui/Pagination";
import { ApiError } from "@/services/api-error";
import {
  dealerPortalService,
  type DealerAssignOption,
  type DealerCustomerEditPayload,
  type DealerCustomerLedger,
  type DealerCompanyInfo,
  type DealerCustomerRow,
  type DealerPaymentMethod,
  type DealerReceipt,
  type DealerCustomerOrdering,
  type DealerSmsTemplate,
} from "@/services/dealer-portal.service";

const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch] ?? ch);

const METHODS: { value: DealerPaymentMethod; label: string }[] = [
  { value: "CASH", label: "Cash" },
  { value: "MOBILE_WALLET", label: "JazzCash / Easypaisa" },
  { value: "BANK_TRANSFER", label: "Bank Transfer" },
];

const FILTERS = [
  { value: "", label: "All" },
  { value: "due", label: "Payment due" },
  { value: "expiring", label: "Expiring" },
] as const;

const pkr = (value: string | number) => `PKR ${Number(value).toLocaleString("en-PK", { maximumFractionDigits: 0 })}`;

const inputClass =
  "mt-1 h-11 w-full rounded-lg border border-[#263142] bg-[#070A0F] px-3 text-sm text-slate-200 placeholder-slate-500 focus:border-blue-500 focus:outline-none";

function statusLabel(row: DealerCustomerRow) {
  if (row.status === "ACTIVE") return { text: "Active", cls: "text-emerald-400" };
  if (row.status.startsWith("SUSPENDED")) return { text: "Suspended", cls: "text-red-400" };
  return { text: row.status.replaceAll("_", " ").toLowerCase(), cls: "text-amber-400" };
}

function expiryText(row: DealerCustomerRow) {
  if (row.billing_mode !== "PREPAID" || row.days_to_expiry === null) return null;
  if (row.days_to_expiry < 0) return { text: `Expired ${Math.abs(row.days_to_expiry)}d ago`, cls: "text-red-400" };
  if (row.days_to_expiry <= 3) return { text: `${row.days_to_expiry}d left`, cls: "text-amber-400" };
  return { text: `${row.days_to_expiry}d left`, cls: "text-slate-500" };
}

function localDateString(offsetDays = 0) {
  const dt = new Date();
  dt.setDate(dt.getDate() + offsetDays);
  const year = dt.getFullYear();
  const month = String(dt.getMonth() + 1).padStart(2, "0");
  const day = String(dt.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function saveBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
}

type Action = { kind: "collect" | "recharge"; row: DealerCustomerRow } | null;

export default function DealerCustomersList({
  onChanged,
  showExport = false,
}: {
  onChanged?: () => void;
  showExport?: boolean;
}) {
  const me = useDealerMe();
  const fullAccess = isFullDealerAccess(me);
  const showCustomers = fullAccess || canSeeCustomers(me.rights);
  const canCollect = fullAccess || me.rights.can_collect_payments;
  const canRecharge = fullAccess || me.rights.can_recharge;
  const canAssign = fullAccess || me.rights.can_manage_employees;
  const canEdit = fullAccess || me.rights.can_edit_customers;
  const canDeactivate = fullAccess || me.rights.can_deactivate_customers;
  const canReactivate = Boolean(me.is_owner_impersonation);
  const canLedger = fullAccess || me.rights.can_view_ledger;
  const canSms = fullAccess || me.rights.can_send_sms;
  const canBulkSms = fullAccess || me.rights.can_broadcast_sms;
  const canAddCustomer = fullAccess || me.rights.can_request_customers;
  // Ticking customers is for assigning them or messaging them.
  const canSelect = canAssign || canBulkSms;
  const canExport = fullAccess || me.rights.can_export_customers;
  const canChangePaymentDate = fullAccess || me.rights.can_change_payment_date;
  const todayStr = localDateString(0);
  const minPayDateStr = localDateString(-7);

  const [rows, setRows] = useState<DealerCustomerRow[]>([]);
  const [search, setSearch] = useState("");
  const [show, setShow] = useState<"" | "due" | "expiring">("");
  const [currentPage, setCurrentPage] = useState(1);
  const [totalCount, setTotalCount] = useState(0);
  const pageSize = 25;
  const [loading, setLoading] = useState(showCustomers);
  const [error, setError] = useState("");
  const [action, setAction] = useState<Action>(null);
  const [amount, setAmount] = useState("");
  const [months, setMonths] = useState(1);
  const [method, setMethod] = useState<DealerPaymentMethod>("CASH");
  // Dealer only: which employee took the money ("" = the dealer himself).
  const [collector, setCollector] = useState("");
  const [reference, setReference] = useState("");
  const [paidAtDate, setPaidAtDate] = useState("");
  const [saving, setSaving] = useState(false);

  // Assignment
  const [employees, setEmployees] = useState<DealerAssignOption[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [assignEmployeeId, setAssignEmployeeId] = useState<string>("");
  const [assigning, setAssigning] = useState(false);

  // Detail modal (read-only)
  const [detailRow, setDetailRow] = useState<DealerCustomerRow | null>(null);

  // Edit contact
  const [editRow, setEditRow] = useState<DealerCustomerRow | null>(null);
  const [editUserId, setEditUserId] = useState("");
  const [editForm, setEditForm] = useState<DealerCustomerEditPayload>({
    first_name: "",
    last_name: "",
    phone: "",
    alternate_phone: "",
    cnic: "",
    address_line: "",
    area: "",
    nearest_location: "",
  });
  const [editAreas, setEditAreas] = useState<{ id: string; name: string; city: string }[]>([]);
  const [editSaving, setEditSaving] = useState(false);

  // Deactivate / Reactivate
  const [deactivateRow, setDeactivateRow] = useState<DealerCustomerRow | null>(null);
  const [deactivateReason, setDeactivateReason] = useState("");
  const [deactivating, setDeactivating] = useState(false);
  const [reactivatingId, setReactivatingId] = useState<string | null>(null);

  // Receipt settings and what the ISP allows this dealer (custom fee).
  const [company, setCompany] = useState<DealerCompanyInfo | null>(null);
  const [feeRow, setFeeRow] = useState<DealerCustomerRow | null>(null);
  const [feeAmount, setFeeAmount] = useState("");
  const [feeReason, setFeeReason] = useState("");
  const [feeSaving, setFeeSaving] = useState(false);

  // SMS to one customer, or to the ticked ones
  const [smsTarget, setSmsTarget] = useState<{ kind: "one"; row: DealerCustomerRow } | { kind: "selected" } | null>(null);
  const [smsTemplates, setSmsTemplates] = useState<DealerSmsTemplate[] | null>(null);
  const [smsTemplateId, setSmsTemplateId] = useState("");
  const [smsMessage, setSmsMessage] = useState("");
  const [smsSending, setSmsSending] = useState(false);

  // Ledger
  const [ledgerRow, setLedgerRow] = useState<DealerCustomerRow | null>(null);
  const [ledgerData, setLedgerData] = useState<DealerCustomerLedger | null>(null);
  const [ledgerLoading, setLedgerLoading] = useState(false);

  // Export
  const [exporting, setExporting] = useState<"" | "xlsx" | "pdf">("");

  // Sort by Fee or Balance: first click highest first, second lowest first, third off.
  const [ordering, setOrdering] = useState<DealerCustomerOrdering>("");
  function toggleSort(field: "fee" | "balance") {
    setOrdering((current) => (current === `-${field}` ? field : current === field ? "" : `-${field}`));
  }
  function sortIcon(field: "fee" | "balance") {
    if (ordering === `-${field}`) return <ArrowDown className="h-3.5 w-3.5 text-blue-400" />;
    if (ordering === field) return <ArrowUp className="h-3.5 w-3.5 text-blue-400" />;
    return <ArrowUpDown className="h-3.5 w-3.5 opacity-50" />;
  }

  const loadRows = useCallback(async (query: string, filter: typeof show, page = 1) => {
    if (!showCustomers) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const data = await dealerPortalService.getCustomers({
        search: query,
        show: filter,
        ordering,
        page,
        page_size: pageSize,
      });
      setRows(data.results);
      setTotalCount(data.count);
      setCurrentPage(page);
      setError("");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Unable to load your customers.");
    } finally {
      setLoading(false);
    }
  }, [showCustomers, pageSize, ordering]);

  useEffect(() => {
    const timer = setTimeout(() => void loadRows(search.trim(), show, 1), 300);
    return () => clearTimeout(timer);
  }, [search, show, loadRows]);

  useEffect(() => {
    dealerPortalService
      .getCompanyInfo()
      .then(setCompany)
      .catch(() => setCompany(null));
  }, []);

  const canSetFee = canEdit && Boolean(company?.allow_custom_fee || me.is_owner_impersonation);

  useEffect(() => {
    if (!canAssign) return;
    dealerPortalService
      .getAssignOptions()
      .then((res) => setEmployees(res.employees))
      .catch(() => setEmployees([]));
  }, [canAssign]);

  if (!showCustomers) return null;

  function open(kind: "collect" | "recharge", row: DealerCustomerRow) {
    setAction({ kind, row });
    setAmount(kind === "collect" ? (Number(row.outstanding) > 0 ? row.outstanding : row.monthly_price) : "");
    setMonths(1);
    setMethod("CASH");
    setReference("");
    setPaidAtDate(todayStr);
    setCollector("");
  }

  async function submit() {
    if (!action) return;
    setSaving(true);
    try {
      const paidAtPayload = canChangePaymentDate && paidAtDate && paidAtDate !== todayStr ? paidAtDate : undefined;
      if (action.kind === "collect") {
        const result = await dealerPortalService.collectPayment(action.row.service_id, {
          amount,
          payment_method: method,
          reference,
          ...(paidAtPayload ? { paid_at: paidAtPayload } : {}),
          ...(collector ? { collected_by_employee: collector } : {}),
        });
        const paidRow = action.row;
        toast.success(
          `Received ${pkr(result.receipt.amount)} from ${paidRow.customer_name}. Receipt ${result.receipt.payment_number}.`,
          company?.show_receipt ?? true
            ? { action: { label: "Print receipt", onClick: () => printReceipt(result.receipt, paidRow) }, duration: 10000 }
            : undefined,
        );
      } else {
        const result = await dealerPortalService.recharge(action.row.service_id, {
          months,
          payment_method: method,
          reference,
          ...(paidAtPayload ? { paid_at: paidAtPayload } : {}),
          ...(collector ? { collected_by_employee: collector } : {}),
        });
        toast.success(
          `${action.row.customer_name} recharged until ${new Date(`${result.new_expiry_date}T00:00:00`).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })}.`,
        );
      }
      setAction(null);
      onChanged?.();
      void loadRows(search.trim(), show, currentPage);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "That could not be saved. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  function toggleSelect(customerId: string) {
    setSelectedIds((prev) =>
      prev.includes(customerId) ? prev.filter((id) => id !== customerId) : [...prev, customerId],
    );
  }

  async function handleAssign() {
    if (!selectedIds.length) return;
    setAssigning(true);
    try {
      await dealerPortalService.assignCustomers(selectedIds, assignEmployeeId || null);
      toast.success(
        assignEmployeeId
          ? `Assigned ${selectedIds.length} customer(s).`
          : `Unassigned ${selectedIds.length} customer(s).`,
      );
      setSelectedIds([]);
      void loadRows(search.trim(), show, currentPage);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Unable to assign customers.");
    } finally {
      setAssigning(false);
    }
  }

  async function openEdit(row: DealerCustomerRow) {
    setEditRow(row);
    setEditUserId(row.user_id);
    setEditForm({
      first_name: row.first_name,
      last_name: row.last_name,
      phone: row.phone,
      alternate_phone: row.alternate_phone,
      cnic: row.cnic,
      address_line: row.address_line,
      area: row.area,
      nearest_location: row.nearest_location ?? "",
    });
    try {
      const opts = await dealerPortalService.getCustomerEditOptions(row.customer_id);
      setEditUserId(opts.customer.user_id || row.user_id);
      setEditForm({
        first_name: opts.customer.first_name,
        last_name: opts.customer.last_name ?? "",
        phone: opts.customer.phone,
        alternate_phone: opts.customer.alternate_phone ?? "",
        cnic: opts.customer.cnic ?? "",
        address_line: opts.customer.address_line,
        area: opts.customer.area ?? "",
        nearest_location: opts.customer.nearest_location ?? "",
      });
      setEditAreas(opts.areas);
    } catch {
      setEditAreas([]);
    }
  }

  async function saveEdit(event: React.FormEvent) {
    event.preventDefault();
    if (!editRow) return;
    setEditSaving(true);
    try {
      await dealerPortalService.updateCustomer(editRow.customer_id, editForm);
      toast.success(`Updated ${editForm.first_name}.`);
      setEditRow(null);
      void loadRows(search.trim(), show, currentPage);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Unable to update customer.");
    } finally {
      setEditSaving(false);
    }
  }

  async function handleDeactivate(event: React.FormEvent) {
    event.preventDefault();
    if (!deactivateRow || !deactivateReason.trim()) return;
    setDeactivating(true);
    try {
      await dealerPortalService.deactivateCustomer(deactivateRow.customer_id, deactivateReason.trim());
      toast.success(`${deactivateRow.customer_name} deactivated.`);
      setDeactivateRow(null);
      setDeactivateReason("");
      onChanged?.();
      void loadRows(search.trim(), show, currentPage);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Unable to deactivate customer.");
    } finally {
      setDeactivating(false);
    }
  }

  async function handleReactivate(row: DealerCustomerRow) {
    setReactivatingId(row.customer_id);
    try {
      await dealerPortalService.reactivateCustomer(row.customer_id);
      toast.success(`${row.customer_name} reactivated.`);
      onChanged?.();
      void loadRows(search.trim(), show, currentPage);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Unable to reactivate customer.");
    } finally {
      setReactivatingId(null);
    }
  }

  function openSms(target: { kind: "one"; row: DealerCustomerRow } | { kind: "selected" }) {
    setSmsTarget(target);
    setSmsTemplateId("");
    setSmsMessage("");
    if (smsTemplates === null) {
      dealerPortalService
        .getSmsOptions()
        .then((res) => setSmsTemplates(res.templates.filter((t) => t.is_active)))
        .catch(() => setSmsTemplates([]));
    }
  }

  async function sendSmsNow() {
    if (!smsTarget || (!smsTemplateId && !smsMessage.trim())) return;
    setSmsSending(true);
    try {
      const body = { template_id: smsTemplateId || null, message: smsMessage.trim() };
      const res =
        smsTarget.kind === "one"
          ? await dealerPortalService.sendSms({ customer_id: smsTarget.row.customer_id, ...body })
          : await dealerPortalService.broadcastSms({ audience: "SELECTED", customer_ids: selectedIds, ...body });
      toast.success(`${res.queued} SMS queued.`);
      if (!res.gateway_connected && res.banner) toast.message(res.banner);
      setSmsTarget(null);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Unable to send the SMS.");
    } finally {
      setSmsSending(false);
    }
  }

  function receiptHeaderHtml() {
    const title = escapeHtml(company?.receipt_header || company?.company_name || me.name);
    const slug = company?.receipt_slug ? `<p>${escapeHtml(company.receipt_slug)}</p>` : "";
    return `<h1>${title}</h1>${slug}`;
  }

  function receiptFooterHtml() {
    return company?.account_details
      ? `<p style="margin-top:12px;white-space:pre-line"><b>Pay to:</b> ${escapeHtml(company.account_details)}</p>`
      : "";
  }

  function printReceipt(receipt: DealerReceipt, row: DealerCustomerRow) {
    const win = window.open("", "_blank", "width=420,height=600");
    if (!win) {
      toast.error("Allow pop-ups to print the receipt.");
      return;
    }
    const when = receipt.paid_at ? new Date(receipt.paid_at).toLocaleString("en-GB") : new Date().toLocaleString("en-GB");
    win.document.write(`<!doctype html><html><head><title>Receipt ${escapeHtml(receipt.payment_number)}</title>
      <style>body{font-family:Arial,sans-serif;margin:16px;color:#111;font-size:13px}h1{font-size:16px;margin:0 0 4px}
      p{margin:3px 0}.amt{font-size:18px;font-weight:bold;margin:10px 0}</style></head><body>
      ${receiptHeaderHtml()}<hr/>
      <p><b>Receipt:</b> ${escapeHtml(receipt.payment_number)}</p>
      <p><b>Date:</b> ${escapeHtml(when)}</p>
      <p><b>Customer:</b> ${escapeHtml(row.customer_name)} (${escapeHtml(row.user_id || row.customer_number)})</p>
      <p><b>Package:</b> ${escapeHtml(row.package_name)}</p>
      <p class="amt">Received: ${escapeHtml(pkr(receipt.amount))}</p>
      <p><b>Paid by:</b> ${escapeHtml(receipt.payment_method)}</p>
      ${receiptFooterHtml()}</body></html>`);
    win.document.close();
    win.focus();
    win.print();
  }

  async function saveFee() {
    if (!feeRow) return;
    setFeeSaving(true);
    try {
      await dealerPortalService.setCustomFee(feeRow.service_id, feeAmount.trim() ? feeAmount.trim() : null, feeReason);
      toast.success(`Monthly fee for ${feeRow.customer_name} saved. It applies from the next bill.`);
      setFeeRow(null);
      void loadRows(search.trim(), show, currentPage);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Unable to save the fee.");
    } finally {
      setFeeSaving(false);
    }
  }

  function printLedger() {
    if (!ledgerRow || !ledgerData) return;
    const win = window.open("", "_blank", "width=800,height=900");
    if (!win) {
      toast.error("Allow pop-ups to print the bill.");
      return;
    }
    const name = escapeHtml(ledgerData.customer.customer_name || ledgerRow.customer_name);
    const rowsHtml = ledgerData.entries
      .map(
        (e) => `<tr${e.is_reversed ? ' style="text-decoration:line-through;color:#999"' : ""}>
          <td>${escapeHtml(e.date)}</td><td>${e.type === "INVOICE" ? "Bill" : "Payment"}</td>
          <td>${escapeHtml(e.reference)} ${escapeHtml(e.description)}</td>
          <td style="text-align:right">${e.type === "INVOICE" ? escapeHtml(pkr(e.debit)) : ""}</td>
          <td style="text-align:right">${e.type === "PAYMENT" ? escapeHtml(pkr(e.credit)) : ""}</td>
          <td style="text-align:right">${escapeHtml(pkr(e.running_balance))}</td></tr>`,
      )
      .join("");
    win.document.write(`<!doctype html><html><head><title>Bill - ${name}</title>
      <style>body{font-family:Arial,sans-serif;margin:24px;color:#111}h1{font-size:18px;margin:0}
      p{margin:4px 0;font-size:13px}table{width:100%;border-collapse:collapse;margin-top:16px;font-size:12px}
      th,td{border:1px solid #ccc;padding:6px}th{background:#f2f2f2;text-align:left}.total{font-size:16px;font-weight:bold;margin-top:12px}</style>
      </head><body>${receiptHeaderHtml()}
      <p><b>Customer:</b> ${name} &middot; ${escapeHtml(ledgerRow.customer_number)} &middot; ${escapeHtml(ledgerRow.phone)}</p>
      <p><b>Package:</b> ${escapeHtml(ledgerRow.package_name)} &middot; <b>Printed:</b> ${escapeHtml(new Date().toLocaleDateString("en-GB"))}</p>
      <table><thead><tr><th>Date</th><th>Type</th><th>Details</th><th>Bill</th><th>Paid</th><th>Balance</th></tr></thead>
      <tbody>${rowsHtml}</tbody></table>
      <p class="total">Amount due: ${escapeHtml(pkr(ledgerData.current_balance))}</p>${receiptFooterHtml()}</body></html>`);
    win.document.close();
    win.focus();
    win.print();
  }

  async function openLedger(row: DealerCustomerRow) {
    setLedgerRow(row);
    setLedgerData(null);
    setLedgerLoading(true);
    try {
      setLedgerData(await dealerPortalService.getCustomerLedger(row.customer_id));
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Unable to load ledger.");
      setLedgerRow(null);
    } finally {
      setLedgerLoading(false);
    }
  }

  async function handleExport(fmt: "xlsx" | "pdf") {
    setExporting(fmt);
    try {
      const blob = await dealerPortalService.exportCustomers(fmt, { search: search.trim(), show });
      saveBlob(blob, `dealer_customers.${fmt}`);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Unable to export customers.");
    } finally {
      setExporting("");
    }
  }

  const amountValid = action?.kind !== "collect" || (Number(amount) >= 1 && Number.isFinite(Number(amount)));
  const rechargeTotal = action?.kind === "recharge" ? Number(action.row.monthly_price) * months : 0;

  return (
    <>
      {error && <div className="mb-4 rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-400">{error}</div>}

      <div className="mb-3 flex flex-col gap-2 sm:flex-row">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by Customer Name, User ID, phone or ID"
            className="h-11 w-full rounded-lg border border-[#263142] bg-[#0D1117] pl-9 pr-3 text-sm text-slate-200 placeholder-slate-500 focus:border-blue-500 focus:outline-none"
          />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {canAddCustomer && (
            <Link
              href="/dealer/requests"
              className="flex h-11 items-center gap-1.5 rounded-lg bg-blue-600 px-3 text-xs font-semibold text-white hover:bg-blue-500"
            >
              <Plus className="h-3.5 w-3.5" /> Add
            </Link>
          )}
          {FILTERS.map((filter) => (
            <button
              key={filter.value}
              onClick={() => setShow(filter.value)}
              className={`h-11 flex-1 rounded-lg border px-3 text-sm sm:flex-none ${
                show === filter.value ? "border-blue-600 bg-blue-600 font-semibold text-white" : "border-[#263142] text-slate-300 hover:bg-[#121821]"
              }`}
            >
              {filter.label}
            </button>
          ))}
          <select
            value={ordering}
            onChange={(e) => setOrdering(e.target.value as DealerCustomerOrdering)}
            aria-label="Sort customers"
            className="h-11 rounded-lg border border-[#263142] bg-[#0D1117] px-2 text-sm text-slate-300 focus:border-blue-500 focus:outline-none md:hidden"
          >
            <option value="">Sort: Name</option>
            <option value="-fee">Fee: high → low</option>
            <option value="fee">Fee: low → high</option>
            <option value="-balance">Balance: high → low</option>
            <option value="balance">Balance: low → high</option>
          </select>
          {showExport && canExport && (
            <>
              <button
                type="button"
                onClick={() => void handleExport("xlsx")}
                disabled={exporting !== ""}
                className="flex h-11 items-center gap-1.5 rounded-lg border border-[#263142] px-3 text-xs font-medium text-slate-200 hover:bg-[#121821] disabled:opacity-50"
              >
                {exporting === "xlsx" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
                Excel
              </button>
              <button
                type="button"
                onClick={() => void handleExport("pdf")}
                disabled={exporting !== ""}
                className="flex h-11 items-center gap-1.5 rounded-lg border border-[#263142] px-3 text-xs font-medium text-slate-200 hover:bg-[#121821] disabled:opacity-50"
              >
                {exporting === "pdf" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
                PDF
              </button>
            </>
          )}
          <button
            onClick={() => {
              onChanged?.();
              void loadRows(search.trim(), show, currentPage);
            }}
            aria-label="Refresh"
            className="h-11 rounded-lg border border-[#263142] px-3 text-slate-300 hover:bg-[#121821]"
          >
            <RefreshCw className="h-4 w-4" />
          </button>
        </div>
      </div>

      {canSelect && selectedIds.length > 0 && (
        <div className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-blue-500/30 bg-blue-500/10 p-3">
          <span className="text-xs font-semibold text-blue-300">{selectedIds.length} selected</span>
          {canBulkSms && (
            <button
              type="button"
              onClick={() => openSms({ kind: "selected" })}
              className="flex h-9 items-center gap-1.5 rounded-lg bg-emerald-600 px-3 text-xs font-semibold text-white hover:bg-emerald-500"
            >
              <MessageSquare className="h-3.5 w-3.5" /> Send SMS
            </button>
          )}
          {canAssign && (
          <>
          <select
            value={assignEmployeeId}
            onChange={(e) => setAssignEmployeeId(e.target.value)}
            className="h-9 rounded-lg border border-[#263142] bg-[#070A0F] px-2.5 text-xs text-slate-200 focus:border-blue-500 focus:outline-none"
          >
            <option value="">Unassigned</option>
            {employees.map((emp) => (
              <option key={emp.id} value={emp.id}>
                {emp.full_name}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => void handleAssign()}
            disabled={assigning}
            className="flex h-9 items-center gap-1.5 rounded-lg bg-blue-600 px-3 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
          >
            {assigning ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <UserCheck className="h-3.5 w-3.5" />}
            Assign
          </button>
          </>
          )}
          <button
            type="button"
            onClick={() => setSelectedIds([])}
            className="h-9 rounded-lg border border-[#263142] px-2.5 text-xs text-slate-300 hover:bg-[#121821]"
          >
            Clear
          </button>
        </div>
      )}

      {loading && rows.length === 0 ? (
        <div className="flex justify-center py-12"><Loader2 className="h-6 w-6 animate-spin text-blue-500" /></div>
      ) : rows.length === 0 ? (
        <div className="rounded-xl border border-[#1C2431] bg-[#0D1117] p-8 text-center text-sm text-slate-500">No customers here.</div>
      ) : (
        <>
          <div className="hidden overflow-x-auto rounded-xl border border-[#1C2431] bg-[#0D1117] md:block">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#1C2431] bg-[#070A0F] text-[11px] uppercase tracking-wider text-slate-500">
                <tr>
                  {canSelect && <th className="w-8 px-3 py-3" />}
                  <th className="px-3 py-3">Customer Name</th>
                  <th className="px-3 py-3">User ID</th>
                  <th className="px-3 py-3">Phone</th>
                  <th className="px-3 py-3">Package</th>
                  <th className="px-3 py-3 text-right">
                    <button
                      type="button"
                      onClick={() => toggleSort("fee")}
                      className="ml-auto inline-flex items-center gap-1 uppercase tracking-wider hover:text-white"
                      title="Sort by monthly fee"
                    >
                      Fee {sortIcon("fee")}
                    </button>
                  </th>
                  <th className="px-3 py-3">Status</th>
                  <th className="px-3 py-3 text-right">
                    <button
                      type="button"
                      onClick={() => toggleSort("balance")}
                      className="ml-auto inline-flex items-center gap-1 uppercase tracking-wider hover:text-white"
                      title="Sort by balance"
                    >
                      Balance {sortIcon("balance")}
                    </button>
                  </th>
                  <th className="px-3 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1C2431]">
                {rows.map((row) => {
                  const st = statusLabel(row);
                  const exp = expiryText(row);
                  const due = Number(row.outstanding);
                  const isSelected = selectedIds.includes(row.customer_id);
                  const canSuspend = ["ACTIVE", "GRACE_PERIOD", "SUSPENSION_PENDING"].includes(row.status);
                  return (
                    <tr key={row.service_id} className="hover:bg-[#111927]/50">
                      {canSelect && (
                        <td className="px-3 py-3">
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => toggleSelect(row.customer_id)}
                            aria-label={`Select ${row.customer_name}`}
                            className="size-4 accent-blue-500"
                          />
                        </td>
                      )}
                      <td className="px-3 py-3">
                        <button
                          type="button"
                          onClick={() => setDetailRow(row)}
                          className="text-left font-semibold text-white hover:text-blue-400"
                        >
                          {row.customer_name}
                        </button>
                        <div className="text-[11px] text-slate-500">
                          {row.customer_number}
                          {row.area ? ` · ${row.area}` : ""}
                          {row.nearest_location ? ` (${row.nearest_location})` : ""}
                          {row.assigned_employee_name ? ` · ${row.assigned_employee_name}` : ""}
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 font-mono text-xs text-slate-200">
                        {row.user_id}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3">
                        <a href={`tel:${row.phone}`} className="text-blue-400 hover:underline">
                          {row.phone}
                        </a>
                      </td>
                      <td className="px-3 py-3 text-slate-300">
                        <div>{row.package_name}</div>
                        <div className="text-[11px] text-slate-500">
                          {row.billing_mode === "PREPAID" ? "Prepaid" : "Monthly"}
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-right text-slate-200">
                        {pkr(row.monthly_price)}
                        {row.custom_fee && <div className="text-[11px] text-slate-500">own fee</div>}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3">
                        <div className={`font-semibold ${st.cls}`}>{st.text}</div>
                        {exp && <div className={`text-[11px] ${exp.cls}`}>{exp.text}</div>}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-right">
                        <span className={`font-bold ${due > 0 ? "text-amber-400" : "text-emerald-400"}`}>
                          {due > 0 ? `${pkr(due)} due` : "0"}
                        </span>
                      </td>
                      <td className="px-3 py-3 text-right">
                        <div className="flex flex-wrap justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => setDetailRow(row)}
                            className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#263142] px-2 text-xs text-slate-300 hover:bg-[#121821]"
                          >
                            <Eye className="h-3.5 w-3.5" /> Detail
                          </button>
                          {canCollect && (
                            <button
                              type="button"
                              onClick={() => open("collect", row)}
                              className="inline-flex h-8 items-center gap-1 rounded-lg bg-emerald-600 px-2.5 text-xs font-semibold text-white hover:bg-emerald-500"
                            >
                              <Wallet className="h-3.5 w-3.5" /> Collect
                            </button>
                          )}
                          {row.billing_mode === "PREPAID" && canRecharge && (
                            <button
                              type="button"
                              onClick={() => open("recharge", row)}
                              className="inline-flex h-8 items-center gap-1 rounded-lg bg-blue-600 px-2.5 text-xs font-semibold text-white hover:bg-blue-500"
                            >
                              <Zap className="h-3.5 w-3.5" /> Recharge
                            </button>
                          )}
                          {canLedger && (
                            <button
                              type="button"
                              onClick={() => void openLedger(row)}
                              className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#263142] px-2 text-xs text-slate-200 hover:bg-[#121821]"
                            >
                              <BookOpen className="h-3.5 w-3.5" /> Ledger
                            </button>
                          )}
                          {canSms && (
                            <button
                              type="button"
                              onClick={() => openSms({ kind: "one", row })}
                              className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#263142] px-2 text-xs text-slate-200 hover:bg-[#121821]"
                            >
                              <MessageSquare className="h-3.5 w-3.5" /> SMS
                            </button>
                          )}
                          {canSetFee && (
                            <button
                              type="button"
                              onClick={() => {
                                setFeeRow(row);
                                setFeeAmount(row.custom_fee ? String(Number(row.custom_fee)) : "");
                                setFeeReason("");
                              }}
                              className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#263142] px-2 text-xs text-slate-200 hover:bg-[#121821]"
                            >
                              <Wallet className="h-3.5 w-3.5" /> Fee
                            </button>
                          )}
                          {canEdit && (
                            <button
                              type="button"
                              onClick={() => void openEdit(row)}
                              className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#263142] px-2 text-xs text-slate-200 hover:bg-[#121821]"
                            >
                              <Pencil className="h-3.5 w-3.5" /> Edit
                            </button>
                          )}
                          {canDeactivate && canSuspend && (
                            <button
                              type="button"
                              onClick={() => {
                                setDeactivateRow(row);
                                setDeactivateReason("");
                              }}
                              className="inline-flex h-8 items-center gap-1 rounded-lg border border-red-500/40 px-2 text-xs text-red-400 hover:bg-red-500/10"
                            >
                              <Ban className="h-3.5 w-3.5" /> Deactivate
                            </button>
                          )}
                          {canReactivate && row.status.startsWith("SUSPENDED") && (
                            <button
                              type="button"
                              onClick={() => void handleReactivate(row)}
                              disabled={reactivatingId === row.customer_id}
                              className="inline-flex h-8 items-center gap-1 rounded-lg border border-emerald-500/40 px-2 text-xs text-emerald-400 hover:bg-emerald-500/10 disabled:opacity-50"
                            >
                              {reactivatingId === row.customer_id ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <RefreshCw className="h-3.5 w-3.5" />
                              )}
                              Reactivate
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <ul className="space-y-2 md:hidden">
            {rows.map((row) => {
              const st = statusLabel(row);
              const exp = expiryText(row);
              const due = Number(row.outstanding);
              const isSelected = selectedIds.includes(row.customer_id);
              const canSuspend = ["ACTIVE", "GRACE_PERIOD", "SUSPENSION_PENDING"].includes(row.status);
              return (
                <li key={row.service_id} className="rounded-xl border border-[#1C2431] bg-[#0D1117] p-3.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-start gap-2.5">
                      {canSelect && (
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleSelect(row.customer_id)}
                          aria-label={`Select ${row.customer_name}`}
                          className="mt-1 size-4 shrink-0 accent-blue-500"
                        />
                      )}
                      <div className="min-w-0">
                        <button
                          type="button"
                          onClick={() => setDetailRow(row)}
                          className="block max-w-full truncate text-left font-semibold text-white hover:text-blue-400"
                        >
                          {row.customer_name}
                        </button>
                        <p className="truncate font-mono text-xs text-slate-400">
                          User ID: {row.user_id}
                        </p>
                        <p className="mt-0.5 text-xs text-slate-500">
                          <a href={`tel:${row.phone}`} className="text-blue-400">{row.phone}</a> · {row.customer_number}
                        </p>
                        <p className="mt-1 text-xs text-slate-400">
                          {row.package_name} · {row.billing_mode === "PREPAID" ? "Prepaid" : "Monthly"} · Fee {pkr(row.monthly_price)}
                          {row.area ? ` · ${row.area}` : ""}
                          {row.nearest_location ? ` (${row.nearest_location})` : ""}
                          {row.assigned_employee_name ? ` · Assigned: ${row.assigned_employee_name}` : ""}
                        </p>
                      </div>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className={`text-xs font-semibold ${st.cls}`}>{st.text}</p>
                      {exp && <p className={`text-xs ${exp.cls}`}>{exp.text}</p>}
                      <p className={`mt-1 text-sm font-bold ${due > 0 ? "text-amber-400" : "text-emerald-400"}`}>
                        {due > 0 ? `${pkr(due)} due` : "0"}
                      </p>
                    </div>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2 empty:hidden">
                    <button
                      type="button"
                      onClick={() => setDetailRow(row)}
                      className="flex h-10 items-center justify-center gap-1.5 rounded-lg border border-[#263142] px-3 text-xs font-medium text-slate-200 hover:bg-[#121821]"
                    >
                      <Eye className="h-3.5 w-3.5" /> Detail
                    </button>
                    {canCollect && (
                      <button
                        onClick={() => open("collect", row)}
                        className="flex h-10 min-w-[110px] flex-1 items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 text-sm font-semibold text-white hover:bg-emerald-500"
                      >
                        <Wallet className="h-4 w-4" /> Collect
                      </button>
                    )}
                    {row.billing_mode === "PREPAID" && canRecharge && (
                      <button
                        onClick={() => open("recharge", row)}
                        className="flex h-10 min-w-[110px] flex-1 items-center justify-center gap-1.5 rounded-lg bg-blue-600 px-3 text-sm font-semibold text-white hover:bg-blue-500"
                      >
                        <Zap className="h-4 w-4" /> Recharge
                      </button>
                    )}
                    {canLedger && (
                      <button
                        onClick={() => void openLedger(row)}
                        className="flex h-10 items-center justify-center gap-1.5 rounded-lg border border-[#263142] px-3 text-xs font-medium text-slate-200 hover:bg-[#121821]"
                      >
                        <BookOpen className="h-3.5 w-3.5" /> Ledger
                      </button>
                    )}
                    {canSms && (
                      <button
                        onClick={() => openSms({ kind: "one", row })}
                        className="flex h-10 items-center justify-center gap-1.5 rounded-lg border border-[#263142] px-3 text-xs font-medium text-slate-200 hover:bg-[#121821]"
                      >
                        <MessageSquare className="h-3.5 w-3.5" /> SMS
                      </button>
                    )}
                    {canSetFee && (
                      <button
                        onClick={() => {
                          setFeeRow(row);
                          setFeeAmount(row.custom_fee ? String(Number(row.custom_fee)) : "");
                          setFeeReason("");
                        }}
                        className="flex h-10 items-center justify-center gap-1.5 rounded-lg border border-[#263142] px-3 text-xs font-medium text-slate-200 hover:bg-[#121821]"
                      >
                        <Wallet className="h-3.5 w-3.5" /> Fee
                      </button>
                    )}
                    {canEdit && (
                      <button
                        onClick={() => void openEdit(row)}
                        className="flex h-10 items-center justify-center gap-1.5 rounded-lg border border-[#263142] px-3 text-xs font-medium text-slate-200 hover:bg-[#121821]"
                      >
                        <Pencil className="h-3.5 w-3.5" /> Edit
                      </button>
                    )}
                    {canDeactivate && canSuspend && (
                      <button
                        onClick={() => {
                          setDeactivateRow(row);
                          setDeactivateReason("");
                        }}
                        className="flex h-10 items-center justify-center gap-1.5 rounded-lg border border-red-500/40 px-3 text-xs font-medium text-red-400 hover:bg-red-500/10"
                      >
                        <Ban className="h-3.5 w-3.5" /> Deactivate
                      </button>
                    )}
                    {canReactivate && row.status.startsWith("SUSPENDED") && (
                      <button
                        onClick={() => void handleReactivate(row)}
                        disabled={reactivatingId === row.customer_id}
                        className="flex h-10 items-center justify-center gap-1.5 rounded-lg border border-emerald-500/40 px-3 text-xs font-medium text-emerald-400 hover:bg-emerald-500/10 disabled:opacity-50"
                      >
                        {reactivatingId === row.customer_id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <RefreshCw className="h-3.5 w-3.5" />
                        )}
                        Reactivate
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>

          <Pagination
            currentPage={currentPage}
            totalCount={totalCount}
            pageSize={pageSize}
            loading={loading}
            itemLabel="customers"
            onPageChange={(nextPage) => void loadRows(search.trim(), show, nextPage)}
          />
        </>
      )}

      {action && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 sm:items-center" onClick={() => !saving && setAction(null)}>
          <div className="w-full max-w-md rounded-t-2xl border border-[#263142] bg-[#0D1117] p-5 sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
            <h2 className="text-base font-bold text-white">
              {action.kind === "collect" ? "Collect payment" : "Recharge connection"}
            </h2>
            <p className="mt-1 text-sm text-slate-400">
              {action.row.customer_name} · User ID: <span className="font-mono text-slate-200">{action.row.user_id}</span>
              {Number(action.row.outstanding) > 0 && ` · ${pkr(action.row.outstanding)} due`}
            </p>

            {action.kind === "collect" ? (
              <label className="mt-4 block text-xs text-slate-400">
                Amount received (PKR)
                <input type="number" min="1" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} className={inputClass} />
              </label>
            ) : (
              <label className="mt-4 block text-xs text-slate-400">
                Months
                <select value={months} onChange={(e) => setMonths(Number(e.target.value))} className={inputClass}>
                  {[1, 2, 3, 6, 12].map((m) => <option key={m} value={m}>{m} month{m > 1 ? "s" : ""} · {pkr(Number(action.row.monthly_price) * m)}</option>)}
                </select>
              </label>
            )}

            <label className="mt-3 block text-xs text-slate-400">
              Received as
              <select value={method} onChange={(e) => setMethod(e.target.value as DealerPaymentMethod)} className={inputClass}>
                {METHODS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
              </select>
            </label>
            {fullAccess && employees.length > 0 && (
              <label className="mt-3 block text-xs text-slate-400">
                Collected by
                <select value={collector} onChange={(e) => setCollector(e.target.value)} className={inputClass}>
                  <option value="">Me ({me.name})</option>
                  {employees.map((e) => <option key={e.id} value={e.id}>{e.full_name}</option>)}
                </select>
                {collector && (
                  <span className="mt-1 block text-[11px] text-slate-500">This amount is added to their balance with you.</span>
                )}
              </label>
            )}
            {method !== "CASH" && (
              <label className="mt-3 block text-xs text-slate-400">
                Transaction ID
                <input value={reference} onChange={(e) => setReference(e.target.value)} placeholder="Optional" className={inputClass} />
              </label>
            )}
            {canChangePaymentDate && (
              <label className="mt-3 block text-xs text-slate-400">
                Payment date (up to 7 days back)
                <input
                  type="date"
                  min={minPayDateStr}
                  max={todayStr}
                  value={paidAtDate}
                  onChange={(e) => setPaidAtDate(e.target.value)}
                  className={inputClass}
                />
              </label>
            )}

            {action.kind === "recharge" && (
              <p className="mt-3 text-sm text-slate-300">Collect <span className="font-bold text-white">{pkr(rechargeTotal)}</span> from the customer.</p>
            )}

            <div className="mt-5 flex gap-2">
              <button onClick={() => setAction(null)} disabled={saving} className="h-11 flex-1 rounded-lg border border-[#263142] text-sm text-slate-300">
                Cancel
              </button>
              <button
                onClick={() => void submit()}
                disabled={saving || !amountValid}
                className="flex h-11 flex-1 items-center justify-center gap-2 rounded-lg bg-emerald-600 text-sm font-semibold text-white hover:bg-emerald-500 disabled:cursor-not-allowed disabled:bg-slate-500"
              >
                {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                {action.kind === "collect" ? `Confirm ${amount ? pkr(amount) : ""}` : "Confirm Recharge"}
              </button>
            </div>
          </div>
        </div>
      )}

      {editRow && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 sm:items-center" onClick={() => !editSaving && setEditRow(null)}>
          <form
            onSubmit={saveEdit}
            onClick={(e) => e.stopPropagation()}
            className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-t-2xl border border-[#263142] bg-[#0D1117] p-5 sm:rounded-2xl"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-white">Edit contact details</h2>
              <button type="button" onClick={() => setEditRow(null)} className="text-slate-400 hover:text-white" aria-label="Close">
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-0.5 text-xs text-slate-500">
              {editRow.customer_name} · User ID: <span className="font-mono text-slate-300">{editUserId || editRow.user_id}</span> · Package, User ID, and billing cannot be changed here.
            </p>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <label className="text-xs text-slate-400">
                First name *
                <input value={editForm.first_name} onChange={(e) => setEditForm((f) => ({ ...f, first_name: e.target.value }))} className={inputClass} />
              </label>
              <label className="text-xs text-slate-400">
                Last name
                <input value={editForm.last_name ?? ""} onChange={(e) => setEditForm((f) => ({ ...f, last_name: e.target.value }))} className={inputClass} />
              </label>
              <label className="text-xs text-slate-400">
                Phone *
                <input inputMode="tel" value={editForm.phone} onChange={(e) => setEditForm((f) => ({ ...f, phone: e.target.value }))} className={inputClass} />
              </label>
              <label className="text-xs text-slate-400">
                Alternate phone
                <input inputMode="tel" value={editForm.alternate_phone ?? ""} onChange={(e) => setEditForm((f) => ({ ...f, alternate_phone: e.target.value }))} className={inputClass} />
              </label>
              <label className="text-xs text-slate-400">
                CNIC
                <input value={editForm.cnic ?? ""} onChange={(e) => setEditForm((f) => ({ ...f, cnic: e.target.value }))} className={inputClass} />
              </label>
              <label className="text-xs text-slate-400">
                Area
                <select value={editForm.area ?? ""} onChange={(e) => setEditForm((f) => ({ ...f, area: e.target.value }))} className={inputClass}>
                  <option value="">No area</option>
                  {editForm.area && !editAreas.some((a) => a.name === editForm.area) && (
                    <option value={editForm.area}>{editForm.area}</option>
                  )}
                  {editAreas.map((area) => (
                    <option key={area.id} value={area.name}>
                      {area.name}{area.city ? ` (${area.city})` : ""}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-xs text-slate-400 sm:col-span-2">
                Address *
                <input value={editForm.address_line} onChange={(e) => setEditForm((f) => ({ ...f, address_line: e.target.value }))} className={inputClass} />
              </label>
              <label className="text-xs text-slate-400 sm:col-span-2">
                Nearest location
                <input
                  value={editForm.nearest_location ?? ""}
                  onChange={(e) => setEditForm((f) => ({ ...f, nearest_location: e.target.value }))}
                  placeholder="e.g. near Jamia Masjid"
                  className={inputClass}
                />
              </label>
            </div>
            <div className="mt-5 flex gap-2">
              <button type="button" onClick={() => setEditRow(null)} disabled={editSaving} className="h-9 flex-1 rounded-lg border border-[#263142] text-sm text-slate-300">
                Cancel
              </button>
              <button
                type="submit"
                disabled={editSaving || !editForm.first_name.trim() || !editForm.phone.trim() || !editForm.address_line.trim()}
                className="flex h-9 flex-1 items-center justify-center gap-2 rounded-lg bg-blue-600 text-sm font-semibold text-white hover:bg-blue-500 disabled:cursor-not-allowed disabled:bg-slate-500"
              >
                {editSaving && <Loader2 className="h-4 w-4 animate-spin" />} Save
              </button>
            </div>
          </form>
        </div>
      )}

      {deactivateRow && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 sm:items-center" onClick={() => !deactivating && setDeactivateRow(null)}>
          <form onSubmit={handleDeactivate} onClick={(e) => e.stopPropagation()} className="w-full max-w-md rounded-t-2xl border border-[#263142] bg-[#0D1117] p-5 sm:rounded-2xl">
            <h2 className="text-base font-bold text-white">Deactivate {deactivateRow.customer_name}?</h2>
            <p className="mt-1 text-xs text-slate-400">
              This suspends the connection while keeping all records and payment history. Only the ISP can reactivate it.
            </p>
            <label className="mt-4 block text-xs text-slate-400">
              Reason *
              <input
                value={deactivateReason}
                onChange={(e) => setDeactivateReason(e.target.value)}
                placeholder="e.g. Customer requested temporary disconnection"
                className={inputClass}
              />
            </label>
            <div className="mt-5 flex gap-2">
              <button type="button" onClick={() => setDeactivateRow(null)} disabled={deactivating} className="h-9 flex-1 rounded-lg border border-[#263142] text-sm text-slate-300">
                Cancel
              </button>
              <button
                type="submit"
                disabled={deactivating || !deactivateReason.trim()}
                className="flex h-9 flex-1 items-center justify-center gap-2 rounded-lg bg-red-600 text-sm font-semibold text-white hover:bg-red-500 disabled:cursor-not-allowed disabled:bg-slate-500"
              >
                {deactivating && <Loader2 className="h-4 w-4 animate-spin" />} Deactivate
              </button>
            </div>
          </form>
        </div>
      )}

      {ledgerRow && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 sm:items-center" onClick={() => setLedgerRow(null)}>
          <div onClick={(e) => e.stopPropagation()} className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-t-2xl border border-[#263142] bg-[#0D1117] p-5 sm:rounded-2xl">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-white">
                  Ledger · {ledgerData?.customer.customer_name || ledgerRow.customer_name}
                </h2>
                <p className="text-xs text-slate-500">
                  User ID: <span className="font-mono text-slate-300">{ledgerData?.customer.user_id || ledgerRow.user_id}</span>
                  {" · "}{ledgerRow.customer_number}
                  {ledgerData && ` · Current balance: ${pkr(ledgerData.current_balance)}`}
                </p>
              </div>
              <div className="flex items-center gap-2">
              {ledgerData && (
                <button
                  type="button"
                  onClick={printLedger}
                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#263142] px-2 text-xs text-slate-200 hover:bg-[#121821]"
                >
                  <Printer className="h-3.5 w-3.5" /> Print bill
                </button>
              )}
              <button type="button" onClick={() => setLedgerRow(null)} className="text-slate-400 hover:text-white" aria-label="Close">
                <X className="h-4 w-4" />
              </button>
              </div>
            </div>
            {ledgerLoading ? (
              <div className="flex justify-center py-10"><Loader2 className="h-5 w-5 animate-spin text-blue-500" /></div>
            ) : !ledgerData || ledgerData.entries.length === 0 ? (
              <p className="py-8 text-center text-sm text-slate-500">No invoices or payments yet.</p>
            ) : (
              <div className="mt-4 overflow-x-auto rounded-lg border border-[#1C2431]">
                <table className="w-full min-w-[520px] text-left text-xs">
                  <thead className="bg-[#070A0F] text-[10px] uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="px-3 py-2">Date</th>
                      <th className="px-3 py-2">Type</th>
                      <th className="px-3 py-2">Details</th>
                      <th className="px-3 py-2 text-right">Amount</th>
                      <th className="px-3 py-2 text-right">Balance</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1C2431]">
                    {ledgerData.entries.map((entry) => (
                      <tr key={entry.id} className={entry.is_reversed ? "opacity-50 line-through" : ""}>
                        <td className="whitespace-nowrap px-3 py-2 text-slate-400">{entry.date}</td>
                        <td className="px-3 py-2 font-medium text-slate-200">{entry.type === "INVOICE" ? "Invoice" : "Payment"}</td>
                        <td className="px-3 py-2 text-slate-300">
                          <span className="font-mono text-[11px] text-slate-400">{entry.reference}</span> · {entry.description}
                        </td>
                        <td className={`whitespace-nowrap px-3 py-2 text-right font-semibold ${entry.type === "INVOICE" ? "text-amber-400" : "text-emerald-400"}`}>
                          {entry.type === "INVOICE" ? `+${pkr(entry.debit)}` : `-${pkr(entry.credit)}`}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2 text-right font-mono text-white">
                          {pkr(entry.running_balance)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {feeRow && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 sm:items-center" onClick={() => !feeSaving && setFeeRow(null)}>
          <div onClick={(e) => e.stopPropagation()} className="w-full max-w-md rounded-t-2xl border border-[#263142] bg-[#0D1117] p-5 sm:rounded-2xl">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-bold text-white">Monthly fee</h2>
              <button type="button" onClick={() => setFeeRow(null)} className="text-slate-400 hover:text-white" aria-label="Close">
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-1 text-sm text-slate-400">
              {feeRow.customer_name} · {feeRow.package_name} (package price {pkr(feeRow.package_price ?? feeRow.monthly_price)})
            </p>
            <label className="mt-4 block text-xs text-slate-400">
              Own monthly fee (PKR)
              <input
                type="number"
                min="1"
                inputMode="numeric"
                value={feeAmount}
                onChange={(e) => setFeeAmount(e.target.value)}
                placeholder="Leave empty for the package price"
                className={inputClass}
              />
            </label>
            <label className="mt-3 block text-xs text-slate-400">
              Reason
              <input value={feeReason} onChange={(e) => setFeeReason(e.target.value)} placeholder="Optional" className={inputClass} />
            </label>
            <p className="mt-2 text-[11px] text-slate-500">Applies from the next bill or recharge. Bills already made do not change.</p>
            <div className="mt-5 flex gap-2">
              <button type="button" onClick={() => setFeeRow(null)} disabled={feeSaving} className="h-9 flex-1 rounded-lg border border-[#263142] text-sm text-slate-300">
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void saveFee()}
                disabled={feeSaving}
                className="flex h-9 flex-1 items-center justify-center gap-2 rounded-lg bg-blue-600 text-sm font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
              >
                {feeSaving && <Loader2 className="h-4 w-4 animate-spin" />} Save
              </button>
            </div>
          </div>
        </div>
      )}

      {smsTarget && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 sm:items-center" onClick={() => !smsSending && setSmsTarget(null)}>
          <div onClick={(e) => e.stopPropagation()} className="w-full max-w-md rounded-t-2xl border border-[#263142] bg-[#0D1117] p-5 sm:rounded-2xl">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-bold text-white">Send SMS</h2>
              <button type="button" onClick={() => setSmsTarget(null)} className="text-slate-400 hover:text-white" aria-label="Close">
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-1 text-sm text-slate-400">
              {smsTarget.kind === "one"
                ? `To ${smsTarget.row.customer_name} (${smsTarget.row.phone})`
                : `To ${selectedIds.length} selected customer${selectedIds.length === 1 ? "" : "s"}`}
            </p>
            <label className="mt-4 block text-xs text-slate-400">
              Template
              <select value={smsTemplateId} onChange={(e) => setSmsTemplateId(e.target.value)} className={inputClass}>
                <option value="">Write my own message</option>
                {(smsTemplates ?? []).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            </label>
            {smsTemplateId ? (
              <p className="mt-2 rounded-lg border border-[#1C2431] bg-[#070A0F] p-2 text-xs text-slate-400">
                {(smsTemplates ?? []).find((t) => t.id === smsTemplateId)?.body}
              </p>
            ) : (
              <label className="mt-3 block text-xs text-slate-400">
                Message
                <textarea
                  value={smsMessage}
                  onChange={(e) => setSmsMessage(e.target.value)}
                  rows={4}
                  maxLength={1000}
                  className="mt-1 w-full rounded-lg border border-[#263142] bg-[#070A0F] px-3 py-2 text-sm text-slate-200 focus:border-blue-500 focus:outline-none"
                />
              </label>
            )}
            <div className="mt-5 flex gap-2">
              <button type="button" onClick={() => setSmsTarget(null)} disabled={smsSending} className="h-9 flex-1 rounded-lg border border-[#263142] text-sm text-slate-300">
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void sendSmsNow()}
                disabled={smsSending || (!smsTemplateId && !smsMessage.trim())}
                className="flex h-9 flex-1 items-center justify-center gap-2 rounded-lg bg-emerald-600 text-sm font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
              >
                {smsSending && <Loader2 className="h-4 w-4 animate-spin" />} Send
              </button>
            </div>
          </div>
        </div>
      )}

      {detailRow && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 sm:items-center" onClick={() => setDetailRow(null)}>
          <div onClick={(e) => e.stopPropagation()} className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-t-2xl border border-[#263142] bg-[#0D1117] p-5 sm:rounded-2xl">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-white">Customer Details</h2>
                <p className="text-xs text-slate-500">{detailRow.customer_number} · {detailRow.service_number}</p>
              </div>
              <button type="button" onClick={() => setDetailRow(null)} className="text-slate-400 hover:text-white" aria-label="Close">
                <X className="h-4 w-4" />
              </button>
            </div>
            <dl className="mt-4 grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
              <div className="rounded-lg border border-[#1C2431] bg-[#070A0F] p-3">
                <dt className="text-slate-500">Customer Name</dt>
                <dd className="mt-1 text-sm font-semibold text-white">{detailRow.customer_name}</dd>
              </div>
              <div className="rounded-lg border border-[#1C2431] bg-[#070A0F] p-3">
                <dt className="text-slate-500">User ID (read-only)</dt>
                <dd className="mt-1 font-mono text-sm font-semibold text-blue-300">{detailRow.user_id}</dd>
              </div>
              <div className="rounded-lg border border-[#1C2431] bg-[#070A0F] p-3">
                <dt className="text-slate-500">Phone</dt>
                <dd className="mt-1 text-slate-200">{detailRow.phone}{detailRow.alternate_phone ? ` · ${detailRow.alternate_phone}` : ""}</dd>
              </div>
              <div className="rounded-lg border border-[#1C2431] bg-[#070A0F] p-3">
                <dt className="text-slate-500">Package & Mode</dt>
                <dd className="mt-1 text-slate-200">{detailRow.package_name} ({detailRow.billing_mode === "PREPAID" ? "Prepaid" : "Monthly"})</dd>
              </div>
              <div className="rounded-lg border border-[#1C2431] bg-[#070A0F] p-3">
                <dt className="text-slate-500">Status</dt>
                <dd className={`mt-1 font-semibold ${statusLabel(detailRow).cls}`}>{statusLabel(detailRow).text}</dd>
              </div>
              <div className="rounded-lg border border-[#1C2431] bg-[#070A0F] p-3">
                <dt className="text-slate-500">Balance</dt>
                <dd className={`mt-1 font-semibold ${Number(detailRow.outstanding) > 0 ? "text-amber-400" : "text-emerald-400"}`}>
                  {Number(detailRow.outstanding) > 0 ? `${pkr(detailRow.outstanding)} due` : "Paid up"}
                </dd>
              </div>
              <div className="rounded-lg border border-[#1C2431] bg-[#070A0F] p-3 sm:col-span-2">
                <dt className="text-slate-500">Address & Area</dt>
                <dd className="mt-1 text-slate-200">
                  {detailRow.address_line}
                  {detailRow.area ? `, ${detailRow.area}` : ""}
                  {detailRow.city ? `, ${detailRow.city}` : ""}
                </dd>
              </div>
              {detailRow.assigned_employee_name && (
                <div className="rounded-lg border border-[#1C2431] bg-[#070A0F] p-3 sm:col-span-2">
                  <dt className="text-slate-500">Assigned Employee</dt>
                  <dd className="mt-1 text-slate-200">{detailRow.assigned_employee_name}</dd>
                </div>
              )}
            </dl>
          </div>
        </div>
      )}
    </>
  );
}
