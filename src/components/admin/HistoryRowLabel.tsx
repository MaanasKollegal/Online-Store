'use client'

/**
 * Row titles for an order's History list, e.g.
 * "Dec 17, 3:38 PM · Status: New → Shipped", instead of blank rows.
 *
 * `useRowLabel` gives the data of the array row being rendered.
 */
import { useRowLabel } from '@payloadcms/ui'

type Row = { changedAt?: string | null; note?: string | null; changedBy?: string | null }

export function HistoryRowLabel() {
  const { data, rowNumber } = useRowLabel<Row>()
  const when = data?.changedAt
    ? new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeStyle: 'short' }).format(
        new Date(data.changedAt),
      )
    : `Change ${(rowNumber ?? 0) + 1}`
  return (
    <span>
      {when}
      {data?.note ? ` · ${data.note}` : ''}
      {data?.changedBy ? ` (${data.changedBy})` : ''}
    </span>
  )
}
