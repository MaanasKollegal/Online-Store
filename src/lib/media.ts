import type { Media } from '@/payload-types'

export type ImageSize = 'thumbnail' | 'card' | 'large'

/**
 * Narrow a populated-or-not upload field to a Media document.
 *
 * Payload returns related documents as full objects when the query's `depth`
 * is high enough, and as plain IDs otherwise. Components only render images
 * from populated objects.
 */
export const asMedia = (value: number | Media | null | undefined): Media | null =>
  value && typeof value === 'object' ? value : null

/**
 * URL of the requested generated size (see collections/Media.ts), falling
 * back to the original upload if that size doesn't exist (e.g. a small image
 * that was never enlarged).
 */
export const mediaUrl = (media: Media, size?: ImageSize): string => {
  const sized = size ? media.sizes?.[size]?.url : null
  return sized || media.url || ''
}
