import { SORT_OPTIONS, type SortKey } from '@/lib/catalog'

type Props = {
  current: SortKey
  /** Search text to keep when re-sorting search results. */
  query?: string
}

/**
 * Submit explicitly so arrow keys can explore every option without navigating.
 * Sorting keeps the search text and starts at page one, even without JavaScript.
 */
export function SortSelect({ current, query }: Props) {
  return (
    <form method="get" className="flex flex-wrap items-center gap-2 text-sm">
      {query && <input type="hidden" name="q" value={query} />}
      <label htmlFor="sort-select">Sort by</label>
      <select
        id="sort-select"
        name="sort"
        defaultValue={current}
        className="min-h-11 rounded-lg border border-line bg-surface px-2.5 py-1.5"
      >
        {Object.entries(SORT_OPTIONS).map(([key, option]) => (
          <option key={key} value={key}>
            {option.label}
          </option>
        ))}
      </select>
      <button type="submit" className="btn btn-outline min-h-11 px-3 py-1.5">
        Apply
      </button>
    </form>
  )
}
