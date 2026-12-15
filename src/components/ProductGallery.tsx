'use client'

import Image from 'next/image'
import { useState } from 'react'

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
  const main = images[selected]

  return (
    <div>
      <div className="relative aspect-[4/5] overflow-hidden rounded-[10px] bg-placeholder">
        {main ? (
          <Image
            src={mediaUrl(main, 'large')}
            alt={main.alt}
            fill
            priority // the main photo is the most important image on the page
            sizes="(min-width: 1024px) 600px, 100vw"
            className="object-cover"
          />
        ) : (
          <ImagePlaceholder label={title} />
        )}
      </div>

      {images.length > 1 && (
        <div className="mt-3 flex flex-wrap gap-2.5">
          {images.map((image, index) => (
            <button
              key={image.id}
              type="button"
              onClick={() => setSelected(index)}
              aria-label={`Show photo ${index + 1}`}
              aria-pressed={index === selected}
              className={cn(
                'relative size-[72px] overflow-hidden rounded-lg border-2',
                index === selected ? 'border-accent' : 'border-transparent',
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
        </div>
      )}
    </div>
  )
}
