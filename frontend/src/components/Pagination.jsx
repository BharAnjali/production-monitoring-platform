/** Previous / next pager driven by the API's pagination meta. */
export function Pagination({ meta, onPageChange }) {
  if (!meta || meta.total === 0) return null
  const from = (meta.page - 1) * meta.limit + 1
  const to = Math.min(meta.page * meta.limit, meta.total)
  return (
    <nav className="pagination" aria-label="Pagination">
      <span className="muted">
        {from}–{to} of {meta.total}
      </span>
      <div className="pagination__buttons">
        <button className="btn btn--sm" disabled={meta.page <= 1} onClick={() => onPageChange(meta.page - 1)}>
          Previous
        </button>
        <button
          className="btn btn--sm"
          disabled={meta.page >= meta.totalPages}
          onClick={() => onPageChange(meta.page + 1)}
        >
          Next
        </button>
      </div>
    </nav>
  )
}
