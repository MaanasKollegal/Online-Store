'use client'

import Link from 'next/link'
import type { ReactNode } from 'react'
import { usePathname } from 'next/navigation'

import { cn } from '@/lib/cn'

/** Menu link that underlines itself (and sets aria-current) on its own page. */
export function NavLink({ href, children }: { href: string; children: ReactNode }) {
  const pathname = usePathname()
  const active = pathname === href || (href !== '/' && pathname.startsWith(`${href}/`))

  return (
    <Link
      href={href}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'inline-flex min-h-11 min-w-0 items-center text-sm no-underline [overflow-wrap:anywhere] sm:text-[0.95rem]',
        active
          ? 'text-ink shadow-[inset_0_-2px_0_var(--color-accent)]'
          : 'text-muted hover:text-ink',
      )}
    >
      {children}
    </Link>
  )
}
