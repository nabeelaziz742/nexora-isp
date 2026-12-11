"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { ChevronDown, Loader2, Search, X } from "lucide-react";

import {
  customersService,
  type CustomerListItem,
} from "@/services/customers.service";

interface CustomerComboboxProps {
  value: string;
  onChange: (customerId: string, customer?: CustomerListItem) => void;
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
  activeOnly?: boolean;
  selectedLabel?: string;
  className?: string;
}

export default function CustomerCombobox({
  value,
  onChange,
  placeholder = "Search subscriber by name, account #, or phone...",
  required = false,
  disabled = false,
  activeOnly = false,
  selectedLabel,
  className = "",
}: CustomerComboboxProps) {
  const listboxId = useId();
  const containerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const requestSeqRef = useRef(0);

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<CustomerListItem[]>([]);
  const [selectedCustomer, setSelectedCustomer] =
    useState<CustomerListItem | null>(null);
  const [page, setPage] = useState(1);
  const [totalCount, setTotalCount] = useState(0);
  const [hasNext, setHasNext] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);

  const fetchCustomers = useCallback(
    async (searchText: string, targetPage: number, append: boolean) => {
      const seq = ++requestSeqRef.current;
      if (append) {
        setLoadingMore(true);
      } else {
        setLoading(true);
      }

      try {
        const res = await customersService.getCustomersPaginated({
          search: searchText.trim() || undefined,
          page: targetPage,
          page_size: 20,
          ...(activeOnly ? { is_active: true } : {}),
        });

        if (seq !== requestSeqRef.current) return;

        setResults((prev) => {
          if (!append) return res.results;
          const existingIds = new Set(prev.map((item) => item.id));
          return [
            ...prev,
            ...res.results.filter((item) => !existingIds.has(item.id)),
          ];
        });
        setTotalCount(res.count);
        setHasNext(Boolean(res.next));
        setPage(targetPage);
      } catch {
        if (seq !== requestSeqRef.current) return;
        if (!append) {
          setResults([]);
          setTotalCount(0);
          setHasNext(false);
        }
      } finally {
        if (seq === requestSeqRef.current) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [activeOnly],
  );

  useEffect(() => {
    if (!value) {
      setSelectedCustomer(null);
    }
  }, [value]);

  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(
      () => {
        void fetchCustomers(query, 1, false);
      },
      query.trim() ? 250 : 0,
    );
    return () => window.clearTimeout(timer);
  }, [open, query, fetchCustomers]);

  useEffect(() => {
    if (!open) return;
    searchInputRef.current?.focus();

    const handleClickOutside = (event: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
      }
    };

    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  const resolvedSelected =
    selectedCustomer && selectedCustomer.id === value
      ? selectedCustomer
      : results.find((item) => item.id === value) ?? null;

  const displayText = value
    ? resolvedSelected
      ? `${resolvedSelected.full_name} (${resolvedSelected.customer_number})${resolvedSelected.phone ? ` — ${resolvedSelected.phone}` : ""}`
      : selectedLabel || "Subscriber selected"
    : "";

  const handleSelect = (customer: CustomerListItem) => {
    setSelectedCustomer(customer);
    setOpen(false);
    setQuery("");
    onChange(customer.id, customer);
  };

  const handleClear = (event: React.MouseEvent) => {
    event.stopPropagation();
    setSelectedCustomer(null);
    setQuery("");
    onChange("", undefined);
  };

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      {required && (
        <input
          type="text"
          tabIndex={-1}
          aria-hidden="true"
          required
          value={value}
          onChange={() => undefined}
          className="pointer-events-none absolute inset-0 h-0 w-0 opacity-0"
        />
      )}

      <div
        role="combobox"
        aria-expanded={open}
        aria-controls={listboxId}
        aria-haspopup="listbox"
        tabIndex={disabled ? -1 : 0}
        onClick={() => {
          if (!disabled) setOpen((prev) => !prev);
        }}
        onKeyDown={(e) => {
          if (!disabled && (e.key === "Enter" || e.key === " ")) {
            e.preventDefault();
            setOpen((prev) => !prev);
          }
        }}
        className={`flex min-h-9 w-full items-center justify-between gap-2 rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 py-1.5 text-xs transition-colors ${
          disabled
            ? "cursor-not-allowed opacity-60"
            : "cursor-pointer hover:border-slate-500"
        } ${open ? "border-blue-500" : ""}`}
      >
        <span
          className={`truncate ${
            displayText ? "text-white" : "text-slate-500"
          }`}
        >
          {displayText || placeholder}
        </span>

        <div className="flex shrink-0 items-center gap-1">
          {value && !disabled && (
            <button
              type="button"
              onClick={handleClear}
              aria-label="Clear selected customer"
              className="rounded p-0.5 text-slate-400 hover:bg-white/10 hover:text-white"
            >
              <X className="size-3.5" />
            </button>
          )}
          <ChevronDown
            className={`size-3.5 text-slate-400 transition-transform ${
              open ? "rotate-180" : ""
            }`}
          />
        </div>
      </div>

      {open && !disabled && (
        <div className="absolute left-0 right-0 z-[120] mt-1 overflow-hidden rounded-lg border border-[var(--border)] bg-[#0D1117] shadow-2xl">
          <div className="border-b border-[var(--border)] p-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-slate-500" />
              <input
                ref={searchInputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={placeholder}
                className="h-8 w-full rounded border border-[var(--border)] bg-[#070A0F] pl-8 pr-2.5 text-xs text-white placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
              />
            </div>
          </div>

          <div
            id={listboxId}
            role="listbox"
            className="max-h-60 overflow-y-auto divide-y divide-[var(--border)]/60"
          >
            {loading ? (
              <div className="flex items-center justify-center gap-2 py-5 text-xs text-slate-400">
                <Loader2 className="size-3.5 animate-spin" />
                Searching subscribers...
              </div>
            ) : results.length === 0 ? (
              <div className="py-5 text-center text-xs text-slate-500">
                No matching subscribers found.
              </div>
            ) : (
              <>
                {results.map((cust) => {
                  const isSelected = cust.id === value;
                  return (
                    <button
                      key={cust.id}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      onClick={() => handleSelect(cust)}
                      className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs transition-colors ${
                        isSelected
                          ? "bg-blue-600/20 text-blue-300"
                          : "text-slate-200 hover:bg-white/[0.04]"
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="truncate font-medium">
                          {cust.full_name}
                        </p>
                        <p className="truncate text-[11px] text-slate-400">
                          {cust.customer_number}
                          {cust.phone ? ` · ${cust.phone}` : ""}
                          {cust.service_number ? ` · ${cust.service_number}` : ""}
                        </p>
                      </div>
                      {cust.package_name && (
                        <span className="shrink-0 rounded bg-white/5 px-1.5 py-0.5 text-[10px] text-slate-400">
                          {cust.package_name}
                        </span>
                      )}
                    </button>
                  );
                })}

                {hasNext && (
                  <button
                    type="button"
                    disabled={loadingMore}
                    onClick={() => void fetchCustomers(query, page + 1, true)}
                    className="flex w-full items-center justify-center gap-1.5 bg-[#090D13] py-2 text-[11px] font-medium text-blue-400 hover:bg-blue-500/10 disabled:opacity-50"
                  >
                    {loadingMore && <Loader2 className="size-3 animate-spin" />}
                    Load more ({results.length} of {totalCount})
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
