'use client'

import { SORT_OPTIONS, type SortKey } from '@/lib/catalog'

type Props = {
  current: SortKey
  /** Search text to keep when re-sorting search results. */
  query?: string
}

/**
 * "Sort by" dropdown.
 *
 * A plain GET form, so it works even before JavaScript loads (the <noscript>
 * button submits it). With JavaScript, changing the selection submits the
 * form immediately. Changing the sort always goes back to page 1.
 */
export function SortSelect({ current, query }: Props) {
  return (
    <form method="get" className="flex items-center gap-2 text-sm">
      {query && <input type="hidden" name="q" value={query} />}
      <label htmlFor="sort-select">Sort by</label>
      <select
        id="sort-select"
        name="sort"
        defaultValue={current}
        onChange={(event) => event.currentTarget.form?.requestSubmit()}
        className="rounded-lg border border-line bg-surface px-2.5 py-1.5"
      >
        {Object.entries(SORT_OPTIONS).map(([key, option]) => (
          <option key={key} value={key}>
            {option.label}
          </option>
        ))}
      </select>
      <noscript>
        <button type="submit" className="btn btn-outline px-3 py-1.5">
          Apply
        </button>
      </noscript>
    </form>
  )
}
