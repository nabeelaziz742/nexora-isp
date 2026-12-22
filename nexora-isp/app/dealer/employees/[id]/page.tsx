"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, Loader2, Printer, RefreshCw } from "lucide-react";
import { toast } from "sonner";

import { isFullDealerAccess, useDealerMe } from "@/components/dealers/DealerMeContext";
import { ApiError } from "@/services/api-error";
import { dealerPortalService, type EmployeeKhata, type EmployeeKhataEntry } from "@/services/dealer-portal.service";

const pkr = (value: string | number) => `PKR ${Number(value).toLocaleString("en-PK", { maximumFractionDigits: 0 })}`;

const TABS = [
  { value: "ALL", label: "Khata" },
  { value: "COLLECTION", label: "Wasooli" },
  { value: "HANDOVER", label: "Jama" },
  { value: "EXPENSE", label: "Kharcha" },
] as const;

const KIND_CLASS: Record<EmployeeKhataEntry["kind"], string> = {
  OPENING: "text-slate-300",
  COLLECTION: "text-emerald-400",
  HANDOVER: "text-blue-400",
  EXPENSE: "text-amber-400",
};

const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch] ?? ch);

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

// One employee's khata: profile, money in and out, and the balance they owe the dealer.
export default function DealerEmployeeKhataPage() {
  const params = useParams<{ id: string }>();
  const me = useDealerMe();
  const [data, setData] = useState<EmployeeKhata | null>(null);
  const [tab, setTab] = useState<(typeof TABS)[number]["value"]>("ALL");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setData(await dealerPortalService.getEmployeeKhata(params.id));
      setError("");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Unable to load the khata.");
    } finally {
      setLoading(false);
    }
  }, [params.id]);

  useEffect(() => {
    void load();
  }, [load]);

  const canSeeList = isFullDealerAccess(me) || me.rights.can_manage_employees;
  const entries = data ? data.entries.filter((e) => tab === "ALL" || e.kind === tab) : [];

  function printKhata() {
    if (!data) return;
    const win = window.open("", "_blank", "width=800,height=900");
    if (!win) {
      toast.error("Allow pop-ups to print the khata.");
      return;
    }
    const rows = data.entries
      .map(
        (e) => `<tr${e.is_reversed ? ' style="text-decoration:line-through;color:#999"' : ""}>
          <td>${escapeHtml(when(e.at))}</td><td>${escapeHtml(e.label)}</td><td>${escapeHtml(e.reference)}</td>
          <td style="text-align:right">${Number(e.amount_in) ? escapeHtml(pkr(e.amount_in)) : ""}</td>
          <td style="text-align:right">${Number(e.amount_out) ? escapeHtml(pkr(e.amount_out)) : ""}</td>
          <td style="text-align:right">${escapeHtml(pkr(e.running_balance))}</td></tr>`,
      )
      .join("");
    win.document.write(`<!doctype html><html><head><title>Khata - ${escapeHtml(data.employee.name)}</title>
      <style>body{font-family:Arial,sans-serif;margin:24px;color:#111}h1{font-size:18px;margin:0}p{margin:4px 0;font-size:13px}
      table{width:100%;border-collapse:collapse;margin-top:16px;font-size:12px}th,td{border:1px solid #ccc;padding:6px}
      th{background:#f2f2f2;text-align:left}.total{font-size:16px;font-weight:bold;margin-top:12px}</style></head><body>
      <h1>Khata: ${escapeHtml(data.employee.name)}</h1>
      <p>${escapeHtml(data.employee.account_number)} &middot; ${escapeHtml(data.employee.phone)} &middot; Printed ${escapeHtml(new Date().toLocaleDateString("en-GB"))}</p>
      <table><thead><tr><th>Date</th><th>Details</th><th>Ref</th><th>In</th><th>Out</th><th>Balance</th></tr></thead>
      <tbody>${rows}</tbody></table>
      <p class="total">Balance to settle: ${escapeHtml(pkr(data.balance))}</p></body></html>`);
    win.document.close();
    win.focus();
    win.print();
  }

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          {canSeeList && (
            <Link href="/dealer/employees" className="rounded-md p-1.5 text-slate-400 hover:bg-[#121821] hover:text-white" aria-label="Back to employees">
              <ArrowLeft className="h-4 w-4" />
            </Link>
          )}
          <div>
            <h1 className="text-xl font-bold text-white">{data ? data.employee.name : "Khata"}</h1>
            {data && (
              <p className="text-xs text-slate-500">
                {data.employee.account_number} · {data.employee.phone || data.employee.email}
                {data.employee.last_login ? ` · Last login ${when(data.employee.last_login)}` : ""}
                {!data.employee.is_active && <span className="ml-1 text-red-400">· Login off</span>}
              </p>
            )}
          </div>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={printKhata}
            disabled={!data}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#263142] px-3 text-xs text-slate-200 hover:bg-[#121821] disabled:opacity-40"
          >
            <Printer className="h-3.5 w-3.5" /> Print
          </button>
          <button
            type="button"
            onClick={() => void load()}
            aria-label="Refresh"
            className="h-9 rounded-lg border border-[#263142] px-3 text-slate-300 hover:bg-[#121821]"
          >
            <RefreshCw className="h-4 w-4" />
          </button>
        </div>
      </div>

      {error && <div className="mb-4 rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-400">{error}</div>}

      {data && (
        <div className="mb-4 grid grid-cols-3 gap-2">
          {[
            { label: "Total in", value: data.total_in, tone: "text-emerald-400" },
            { label: "Total out", value: data.total_out, tone: "text-blue-400" },
            { label: "Balance to settle", value: data.balance, tone: "text-amber-400" },
          ].map((card) => (
            <div key={card.label} className="rounded-xl border border-[#1C2431] bg-[#0D1117] p-3">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">{card.label}</p>
              <p className={`mt-1 text-base font-bold sm:text-lg ${card.tone}`}>{pkr(card.value)}</p>
            </div>
          ))}
        </div>
      )}

      <div className="mb-3 flex flex-wrap gap-2">
        {TABS.map((t) => (
          <button
            key={t.value}
            type="button"
            onClick={() => setTab(t.value)}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium ${
              tab === t.value ? "bg-blue-600 text-white" : "border border-[#1C2431] bg-[#0D1117] text-slate-400 hover:text-white"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {loading && !data ? (
        <div className="flex justify-center py-12"><Loader2 className="h-6 w-6 animate-spin text-blue-500" /></div>
      ) : entries.length === 0 ? (
        <div className="rounded-xl border border-[#1C2431] bg-[#0D1117] p-8 text-center text-sm text-slate-500">Nothing here yet.</div>
      ) : (
        <ul className="divide-y divide-[#1C2431] rounded-xl border border-[#1C2431] bg-[#0D1117]">
          {entries.map((e, index) => (
            <li key={`${e.kind}-${e.at}-${index}`} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <p className={`text-sm font-medium ${e.is_reversed ? "text-slate-500 line-through" : "text-slate-200"}`}>
                  {e.label}
                  {e.is_reversed && <span className="ml-2 rounded bg-red-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-red-400 no-underline">Reversed</span>}
                </p>
                <p className="text-xs text-slate-500">
                  {when(e.at)}
                  {e.reference ? ` · ${e.reference}` : ""}
                </p>
              </div>
              <div className="text-right">
                <p className={`text-sm font-bold ${KIND_CLASS[e.kind]}`}>
                  {Number(e.amount_in) > 0 && `+${pkr(e.amount_in)}`}
                  {Number(e.amount_out) > 0 && `-${pkr(e.amount_out)}`}
                  {e.is_reversed && pkr(e.original_amount || "0")}
                </p>
                <p className="text-[11px] text-slate-500">Balance {pkr(e.running_balance)}</p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
