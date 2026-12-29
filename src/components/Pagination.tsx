interface PaginationProps {
  page: number
  totalPages: number
  onChange: (page: number) => void
  label: string
}

export function Pagination({ page, totalPages, onChange, label }: PaginationProps) {
  if (totalPages <= 1) return null

  return (
    <nav className="pagination" aria-label={label}>
      <button type="button" className="toggle-btn" disabled={page <= 1} onClick={() => onChange(page - 1)}>
        Previous
      </button>
      <span aria-live="polite">Page {page} of {totalPages}</span>
      <button type="button" className="toggle-btn" disabled={page >= totalPages} onClick={() => onChange(page + 1)}>
        Next
      </button>
    </nav>
  )
}
