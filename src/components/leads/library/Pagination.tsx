import { ChevronLeft, ChevronRight } from "lucide-react";

interface Props { page: number; pageSize: number; total: number; onPage: (p: number) => void; onPageSize: (n: number) => void; compact?: boolean }

export function Pagination({ page, pageSize, total, onPage, onPageSize, compact = false }: Props) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  return (
    <nav className="lib-pages" aria-label="Pages">
      <span>{total === 0 ? 0 : (page - 1) * pageSize + 1}–{Math.min(total, page * pageSize)} of {total}</span>
      <div>
        {!compact && (
          <select className="lib-select" aria-label="Leads per page" value={pageSize} onChange={(e) => onPageSize(Number(e.target.value))}>
            {[10, 25, 50].map((n) => <option key={n} value={n}>{n} per page</option>)}
          </select>
        )}
        <button type="button" className="rd-iconbtn" disabled={page <= 1} onClick={() => onPage(page - 1)} aria-label="Previous page"><ChevronLeft /></button>
        <span>Page {page} of {pages}</span>
        <button type="button" className="rd-iconbtn" disabled={page >= pages} onClick={() => onPage(page + 1)} aria-label="Next page"><ChevronRight /></button>
      </div>
    </nav>
  );
}
