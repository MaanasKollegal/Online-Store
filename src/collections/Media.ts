import type { CollectionConfig } from 'payload'

import { isAdmin, publicAccess } from '@/access'

/**
 * Media: every uploaded image (product photos, collection covers, logo, ...).
 *
 * Files are stored on disk in `<project root>/media/` (git-ignored: uploads
 * are data, not code). On a live server this can be swapped for S3/R2 storage
 * with a Payload storage adapter, without changing anything else.
 *
 * Image processing is done by `sharp` (passed in payload.config.ts):
 *   - `resizeOptions` shrinks the *original* so phone photos (often 4000px,
 *     5+ MB) are capped at 2400px on the longest side. Never enlarges.
 *   - `imageSizes` generates extra WebP copies at upload time. The storefront
 *     picks the smallest one that fits (see src/components/ProductImage.tsx),
 *     so a product grid never downloads a full-size photo.
 *   - `focalPoint` lets you click the important part of a photo in the admin;
 *     crops keep that point in view.
 */
export const Media: CollectionConfig = {
  slug: 'media',
  admin: {
    group: 'Catalog',
    defaultColumns: ['filename', 'alt', 'updatedAt'],
  },
  access: {
    read: publicAccess, // images must be viewable by shoppers
    create: isAdmin,
    update: isAdmin,
    delete: isAdmin,
  },
  fields: [
    {
      name: 'alt',
      label: 'Description for screen readers',
      type: 'text',
      required: true,
      admin: {
        description:
          'Describe the photo in a few words, e.g. "Red linen dress, front view". Helps blind shoppers and search engines.',
      },
    },
  ],
  upload: {
    mimeTypes: ['image/*'],
    focalPoint: true,
    resizeOptions: {
      width: 2400,
      height: 2400,
      fit: 'inside',
      withoutEnlargement: true,
    },
    imageSizes: [
      // Used for thumbnails in the admin and the product gallery strip.
      {
        name: 'thumbnail',
        width: 300,
        height: 300,
        position: 'centre',
        formatOptions: { format: 'webp', options: { quality: 80 } },
      },
      // Product cards in grids (4:5 portrait).
      {
        name: 'card',
        width: 640,
        height: 800,
        position: 'centre',
        formatOptions: { format: 'webp', options: { quality: 80 } },
      },
      // Main photo on the product page.
      {
        name: 'large',
        width: 1280,
        withoutEnlargement: true,
        formatOptions: { format: 'webp', options: { quality: 82 } },
      },
    ],
    adminThumbnail: 'thumbnail',
  },
}
