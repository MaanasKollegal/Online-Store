import Link from 'next/link'

/**
 * Header link to the bag, with a badge showing how many items it holds.
 *
 * A Server Component: the layout reads the bag cookie on every request and
 * passes the count in, so the number is right on first paint (no flash of
 * "0" while JavaScript loads). Adding or removing items calls a Server Action
 * that changes the cookie, and Next.js re-renders the layout with the new count.
 */
export function CartButton({ count }: { count: number }) {
  // "Bag, 1 item" / "Bag, 3 items" / "Bag, empty" for screen readers; the
  // visible badge alone wouldn't say what the number means.
  const label = count === 0 ? 'Bag, empty' : `Bag, ${count} ${count === 1 ? 'item' : 'items'}`
  // Keep the badge narrow: 3 digits is plenty for a small shop's bag.
  const badge = count > 99 ? '99+' : String(count)

  return (
    <Link
      href="/cart"
      aria-label={label}
      className="relative inline-flex h-10 items-center gap-2 rounded-full border border-line bg-page px-3.5 text-ink no-underline hover:border-accent"
    >
      <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden>
        {/* A shopping bag: body plus handle. */}
        <path
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinejoin="round"
          d="M5 8h14l-1 12.5a1 1 0 0 1-1 .9H7a1 1 0 0 1-1-.9L5 8Z"
        />
        <path
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          d="M9 10V6.5a3 3 0 0 1 6 0V10"
        />
      </svg>
      <span className="text-sm font-semibold">Bag</span>
      {count > 0 && (
        <span
          aria-hidden
          className="grid h-5 min-w-5 place-items-center rounded-full bg-accent px-1.5 text-xs leading-none font-semibold text-white"
        >
          {badge}
        </span>
      )}
    </Link>
  )
}
