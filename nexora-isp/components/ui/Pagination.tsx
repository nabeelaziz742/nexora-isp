import { ChevronLeft, ChevronRight } from "lucide-react";

interface PaginationProps {
  currentPage: number;
  totalCount: number;
  pageSize?: number;
  onPageChange: (page: number) => void;
  loading?: boolean;
  itemLabel?: string;
}

export default function Pagination({
  currentPage,
  totalCount,
  pageSize = 25,
  onPageChange,
  loading = false,
  itemLabel = "results",
}: PaginationProps) {
  const totalPages = Math.ceil(totalCount / pageSize);
  if (totalPages <= 1) return null;

  const startItem = (currentPage - 1) * pageSize + 1;
  const endItem = Math.min(currentPage * pageSize, totalCount);

  const pageNumbers = Array.from({ length: totalPages }, (_, i) => i + 1)
    .filter((page) => page === 1 || page === totalPages || Math.abs(page - currentPage) <= 1)
    .reduce<(number | "ellipsis")[]>((acc, page, idx, arr) => {
      if (idx > 0 && page - (arr[idx - 1] ?? 0) > 1) {
        acc.push("ellipsis");
      }
      acc.push(page);
      return acc;
    }, []);

  return (
    <div className="mt-4 flex flex-col gap-3 border border-[var(--border)] bg-[var(--surface)] px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
      <p className="text-xs text-[var(--text-secondary)]">
        Showing <span className="font-medium text-white">{startItem}</span> to{" "}
        <span className="font-medium text-white">{endItem}</span> of{" "}
        <span className="font-medium text-white">{totalCount.toLocaleString()}</span> {itemLabel}
      </p>

      <div className="flex items-center gap-1">
        <button
          type="button"
          disabled={currentPage <= 1 || loading}
          onClick={() => onPageChange(currentPage - 1)}
          aria-label="Previous page"
          className="flex size-8 items-center justify-center border border-[var(--border)] bg-[var(--background)] text-[var(--text-secondary)] transition-colors hover:text-white disabled:cursor-not-allowed disabled:opacity-30"
        >
          <ChevronLeft className="size-4" />
        </button>

        {pageNumbers.map((item, idx) =>
          item === "ellipsis" ? (
            <span
              key={`ellipsis-${idx}`}
              className="flex size-8 items-center justify-center text-xs text-[var(--text-muted)]"
            >
              …
            </span>
          ) : (
            <button
              key={item}
              type="button"
              disabled={loading}
              onClick={() => onPageChange(item)}
              className={`flex size-8 items-center justify-center border text-xs font-medium transition-colors ${
                item === currentPage
                  ? "border-blue-500 bg-blue-500/10 text-blue-400"
                  : "border-[var(--border)] bg-[var(--background)] text-[var(--text-secondary)] hover:text-white"
              }`}
            >
              {item}
            </button>
          ),
        )}

        <button
          type="button"
          disabled={currentPage >= totalPages || loading}
          onClick={() => onPageChange(currentPage + 1)}
          aria-label="Next page"
          className="flex size-8 items-center justify-center border border-[var(--border)] bg-[var(--background)] text-[var(--text-secondary)] transition-colors hover:text-white disabled:cursor-not-allowed disabled:opacity-30"
        >
          <ChevronRight className="size-4" />
        </button>
      </div>
    </div>
  );
}
