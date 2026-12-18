'use client'

/**
 * Row titles for an order's Items list, e.g. "2 × Garlic Chili Crisp",
 * instead of "Item 01". Uses the name saved at the time of the order, so
 * the label still makes sense if the product is renamed or deleted later.
 */
import { useRowLabel } from '@payloadcms/ui'

type Row = { quantity?: number | null; title?: string | null }

export function OrderItemRowLabel() {
  const { data, rowNumber } = useRowLabel<Row>()
  const name = data?.title || `Item ${(rowNumber ?? 0) + 1}`
  return <span>{data?.quantity ? `${data.quantity} × ${name}` : name}</span>
}
