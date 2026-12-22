"use client";

import { useCallback, useEffect, useState } from "react";
import { Landmark, Loader2 } from "lucide-react";
import { toast } from "sonner";

import { ApiError } from "@/services/api-error";
import type { EmployeeCashTeam } from "@/services/dealer-portal.service";

const pkr = (value: string | number) => `PKR ${Number(value).toLocaleString("en-PK", { maximumFractionDigits: 0 })}`;

// ISP office: the dealer's own cash in hand, and a form to record cash he handed over.
export default function DealerRemittancePanel({
  load,
  receive,
}: {
  load: () => Promise<EmployeeCashTeam>;
  receive: (amount: string, notes: string) => Promise<unknown>;
}) {
  const [team, setTeam] = useState<EmployeeCashTeam | null>(null);
  const [amount, setAmount] = useState("");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const refresh = useCallback(async () => {
    try {
      setTeam(await load());
      setError("");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Unable to load the dealer's cash.");
    }
  }, [load]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!amount || Number(amount) <= 0) return;
    setSaving(true);
    try {
      await receive(amount, notes);
      toast.success(`${pkr(amount)} received from the dealer.`);
      setAmount("");
      setNotes("");
      await refresh();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "That could not be saved. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  if (error) {
    return <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-400">{error}</div>;
  }
  if (!team) {
    return <div className="flex justify-center py-6"><Loader2 className="h-5 w-5 animate-spin text-blue-500" /></div>;
  }

  const held = team.dealer_cash_in_hand ?? "0";
  const history = team.remittances ?? [];

  return (
    <section className="rounded-xl border border-[#1C2431] bg-[#0D1117]">
      <div className="flex items-center justify-between gap-3 border-b border-[#1C2431] px-4 py-3">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 text-sm font-semibold text-white">
            <Landmark className="h-4 w-4 text-emerald-400" /> Cash with the dealer
          </p>
          <p className="text-xs text-slate-500">Collected by the dealer himself and received from his employees, less what he gave the office.</p>
        </div>
        <span className="whitespace-nowrap text-lg font-bold text-emerald-400">{pkr(held)}</span>
      </div>
      <form onSubmit={save} className="flex flex-wrap items-end gap-2 px-4 py-3">
        <label className="text-xs text-slate-400">
          Amount received
          <input
            type="number"
            min="1"
            inputMode="numeric"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            className="mt-1 block h-9 w-40 rounded-lg border border-[#263142] bg-[#070A0F] px-2 text-sm text-slate-200 focus:border-blue-500 focus:outline-none"
          />
        </label>
        <label className="min-w-[10rem] flex-1 text-xs text-slate-400">
          Notes
          <input
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Optional"
            className="mt-1 block h-9 w-full rounded-lg border border-[#263142] bg-[#070A0F] px-2 text-sm text-slate-200 focus:border-blue-500 focus:outline-none"
          />
        </label>
        <button
          type="submit"
          disabled={saving || !amount || Number(amount) <= 0}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-emerald-600 px-3 text-xs font-semibold text-white hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          Received at office
        </button>
      </form>
      {history.length > 0 && (
        <ul className="divide-y divide-[#1C2431] border-t border-[#1C2431]">
          {history.slice(0, 5).map((item) => (
            <li key={item.id} className="flex justify-between gap-3 px-4 py-2 text-xs">
              <span className="text-slate-400">
                {new Date(item.created_at).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })}
                {item.received_by ? ` · by ${item.received_by}` : ""}
                {item.notes ? ` · ${item.notes}` : ""}
              </span>
              <span className="font-semibold text-slate-200">{pkr(item.amount)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
