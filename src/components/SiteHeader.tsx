import Image from 'next/image'
import Link from 'next/link'

import type { Category, SiteSetting } from '@/payload-types'
import { asMedia, mediaUrl } from '@/lib/media'

import { CartButton } from './cart/CartButton'
import { NavLink } from './NavLink'

type Props = {
  settings: SiteSetting
  categories: Category[]
  /** Items in the visitor's bag (read from the bag cookie by the layout). */
  cartCount: number
}

/** Announcement bar, logo, search box, bag button and the collections menu. */
export function SiteHeader({ settings, categories, cartCount }: Props) {
  const logo = asMedia(settings.logo)

  return (
    <>
      {settings.announcement && (
        <div className="bg-accent px-4 py-2 text-center text-sm text-white">
          {settings.announcement}
        </div>
      )}
      <header className="border-b border-line bg-surface">
        {/*
          Top row. Desktop: logo on the left, then search and bag on the right.
          Phones: logo and bag share the first line and the search box wraps to
          a full-width second line (the `order-*` classes swap their order).
        */}
        <div className="container-page flex flex-wrap items-center gap-2.5 py-3 sm:gap-4 sm:py-4">
          <Link
            href="/"
            className="mr-auto min-w-0 max-w-[calc(100%-8rem)] no-underline [overflow-wrap:anywhere]"
            aria-label={`${settings.storeName} home`}
          >
            {logo ? (
              <Image
                src={mediaUrl(logo)}
                alt={settings.storeName}
                width={logo.width ?? 200}
                height={logo.height ?? 56}
                className="h-14 w-auto max-w-full object-contain object-left"
                priority
              />
            ) : (
              <span className="font-display text-2xl font-semibold">{settings.storeName}</span>
            )}
          </Link>

          {/* Plain GET form: /search?q=... works with or without JavaScript. */}
          <form
            action="/search"
            method="get"
            role="search"
            className="order-last flex w-full items-center rounded-full border border-line bg-page focus-within:outline-3 focus-within:outline-accent sm:order-none sm:w-auto"
          >
            <label htmlFor="search-input" className="sr-only">
              Search products
            </label>
            <input
              id="search-input"
              type="search"
              name="q"
              placeholder="Search products"
              maxLength={100}
              className="w-full bg-transparent py-2 pr-1 pl-4 outline-none sm:w-64"
            />
            <button
              type="submit"
              aria-label="Search"
              className="grid size-11 shrink-0 place-items-center rounded-full text-muted"
            >
              <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden>
                <path
                  fill="currentColor"
                  d="M10 2a8 8 0 0 1 6.32 12.9l5.39 5.4-1.41 1.4-5.4-5.39A8 8 0 1 1 10 2Zm0 2a6 6 0 1 0 0 12 6 6 0 0 0 0-12Z"
                />
              </svg>
            </button>
          </form>

          <CartButton count={cartCount} />
        </div>

        <nav aria-label="Main" className="border-t border-line">
          {/* All destinations remain discoverable even on a narrow phone. */}
          <div className="container-page flex flex-wrap items-center justify-between gap-x-3 sm:justify-start sm:gap-x-7 sm:py-1">
            <NavLink href="/">Home</NavLink>
            {categories.map((category) => (
              <NavLink key={category.id} href={`/shop/${category.slug}`}>
                {category.title}
              </NavLink>
            ))}
            <NavLink href="/about">About</NavLink>
          </div>
        </nav>
      </header>
    </>
  )
}
