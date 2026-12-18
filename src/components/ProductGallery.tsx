'use client'

import Image from 'next/image'
import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type TouchEvent,
} from 'react'

import type { Media } from '@/payload-types'
import { mediaUrl } from '@/lib/media'
import { cn } from '@/lib/cn'

import { ImagePlaceholder } from './ImagePlaceholder'

/**
 * Product photo gallery: a large main photo plus clickable thumbnails.
 *
 * A Client Component because clicking a thumbnail changes state in the
 * browser. The server page passes in already-fetched Media documents, so this
 * component never touches the database.
 */
export function ProductGallery({ images, title }: { images: Media[]; title: string }) {
  const [selected, setSelected] = useState(0)
  const [expanded, setExpanded] = useState(false)
  const [zoomed, setZoomed] = useState(false)
  const viewport = useRef<HTMLDivElement>(null)
  const viewer = useRef<HTMLDialogElement>(null)
  const panHint = useId()
  const touch = useRef<{ x: number; y: number } | null>(null)
  const current = selected < images.length ? selected : 0
  const main = images[current]
  const position = `Photo ${current + 1} of ${images.length}`

  useLayoutEffect(() => {
    const area = viewport.current
    if (!area || !zoomed) return
    area.scrollTo(
      (area.scrollWidth - area.clientWidth) / 2,
      (area.scrollHeight - area.clientHeight) / 2,
    )
  }, [zoomed])

  function move(step: number) {
    setZoomed(false)
    setSelected((index) => (index + step + images.length) % images.length)
  }

  function handleViewerKey(event: KeyboardEvent<HTMLDialogElement>) {
    if (event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return
    const dx = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0
    const dy = event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0
    if (!dx && !dy) return

    if (!zoomed) {
      if (dx && images.length > 1) {
        event.preventDefault()
        move(dx)
      }
      return
    }

    // Keep focus on the button that toggled zoom so Enter or Space still
    // zooms out. Pan the photo even if that button is outside the viewport.
    const area = viewport.current
    if (!area) return
    event.preventDefault()
    area.scrollBy((dx * area.clientWidth) / 5, (dy * area.clientHeight) / 5)
  }

  // Leave vertical scrolling and multi-touch zoom to the browser.
  function startSwipe(event: TouchEvent) {
    const point = event.touches[0]
    touch.current = event.touches.length === 1 ? { x: point.clientX, y: point.clientY } : null
  }

  function endSwipe(event: TouchEvent) {
    const start = touch.current
    touch.current = null
    if (!start || images.length < 2) return
    const point = event.changedTouches[0]
    const dx = point.clientX - start.x
    if (Math.abs(dx) > Math.max(44, Math.abs(point.clientY - start.y) * 1.5)) move(dx < 0 ? 1 : -1)
  }

  const swipe = { onTouchStart: startSwipe, onTouchEnd: endSwipe }

  return (
    <div className="min-w-0">
      <div className="relative mx-auto aspect-[4/5] w-full max-w-[52svh] overflow-hidden rounded-[10px] bg-placeholder lg:max-w-none">
        {main ? (
          <button
            type="button"
            aria-label={`Enlarge photo ${current + 1} of ${images.length} for ${title}`}
            aria-haspopup="dialog"
            className="absolute inset-0 cursor-zoom-in touch-pan-y touch-pinch-zoom focus-visible:-outline-offset-4"
            {...swipe}
            onClick={() => {
              setExpanded(true)
              viewer.current?.showModal()
            }}
          >
            <Image
              src={mediaUrl(main, 'large')}
              alt={main.alt}
              fill
              loading="eager"
              fetchPriority="high"
              sizes="(min-width: 1024px) 600px, 100vw"
              className="object-contain"
            />
            <span
              aria-hidden
              className="absolute right-3 bottom-3 grid size-11 place-items-center rounded-full bg-surface/95 shadow-card"
            >
              <svg
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
              >
                <circle cx="10" cy="10" r="7" />
                <path d="m15 15 6 6M7 10h6m-3-3v6" />
              </svg>
            </span>
          </button>
        ) : (
          <ImagePlaceholder label={title} />
        )}
      </div>

      {images.length > 1 && (
        <div className="mt-3 flex flex-wrap gap-2.5">
          {images.map((image, index) => (
            <button
              key={`${image.id}-${index}`}
              type="button"
              onClick={() => setSelected(index)}
              aria-label={`Show photo ${index + 1}`}
              aria-pressed={index === current}
              className={cn(
                'relative size-[72px] overflow-hidden rounded-lg border-2',
                index === current ? 'border-accent' : 'border-transparent',
              )}
            >
              <Image
                src={mediaUrl(image, 'thumbnail')}
                alt=""
                fill
                sizes="72px"
                className="object-cover"
              />
            </button>
          ))}
          <span role="status" className="sr-only">
            {position}. {main?.alt}
          </span>
        </div>
      )}
      {main && (
        <dialog
          ref={viewer}
          aria-label={`Photos of ${title}`}
          className="m-auto h-dvh max-h-none w-full max-w-none bg-ink text-white backdrop:bg-ink"
          onClose={() => {
            setZoomed(false)
            setExpanded(false)
          }}
          onKeyDown={handleViewerKey}
        >
          <div className="flex h-full flex-col gap-3 p-4 sm:px-8">
            <div className="flex items-center justify-between gap-4">
              <p className="truncate font-display text-xl">{title}</p>
              <button
                type="button"
                aria-label="Close photos"
                className="grid size-11 shrink-0 place-items-center rounded-full border border-white/40 hover:bg-white/15 focus-visible:outline-white"
                onClick={() => viewer.current?.close()}
              >
                <svg
                  aria-hidden
                  width="20"
                  height="20"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                >
                  <path d="m5 5 14 14M19 5 5 19" />
                </svg>
              </button>
            </div>
            <div
              ref={viewport}
              className={cn(
                'relative min-h-0 flex-1 overflow-auto overscroll-contain has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-white',
                !zoomed && 'touch-pan-y touch-pinch-zoom',
              )}
              {...(zoomed ? {} : swipe)}
            >
              {expanded && (
                <button
                  type="button"
                  aria-label={zoomed ? 'Zoom out' : 'Zoom in'}
                  aria-describedby={zoomed ? panHint : undefined}
                  className={cn(
                    'relative block focus-visible:outline-none',
                    zoomed ? 'h-[200%] w-[200%] cursor-zoom-out' : 'size-full cursor-zoom-in',
                  )}
                  onClick={() => setZoomed(!zoomed)}
                >
                  <Image
                    src={mediaUrl(main)}
                    alt={main.alt}
                    fill
                    sizes={zoomed ? '200vw' : '100vw'}
                    loading="eager"
                    className="object-contain"
                  />
                </button>
              )}
            </div>
            {zoomed && (
              <p id={panHint} className="text-center text-sm">
                Swipe or use the arrow keys to pan.
              </p>
            )}
            <div className="flex items-center justify-center gap-6 pb-[env(safe-area-inset-bottom)]">
              {images.length > 1 && (
                <button
                  type="button"
                  className="size-11 rounded-full border border-white/40 text-xl hover:bg-white/15 focus-visible:outline-white"
                  aria-label="Previous photo"
                  onClick={() => move(-1)}
                >
                  ←
                </button>
              )}
              <p role="status" className="text-sm tabular-nums">
                {position}
                <span className="sr-only">. {main.alt}</span>
              </p>
              <button
                type="button"
                aria-label="Double magnification"
                aria-describedby={zoomed ? panHint : undefined}
                aria-pressed={zoomed}
                onClick={() => setZoomed(!zoomed)}
                className="size-11 rounded-full border border-white/40 font-semibold hover:bg-white/15 focus-visible:outline-white aria-pressed:bg-white aria-pressed:text-ink"
              >
                2×
              </button>
              {images.length > 1 && (
                <button
                  type="button"
                  className="size-11 rounded-full border border-white/40 text-xl hover:bg-white/15 focus-visible:outline-white"
                  aria-label="Next photo"
                  onClick={() => move(1)}
                >
                  →
                </button>
              )}
            </div>
          </div>
        </dialog>
      )}
    </div>
  )
}
