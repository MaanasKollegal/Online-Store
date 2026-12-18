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
    /**
     * Only ordinary photo formats. Security notes:
     *
     * - Not `image/*`: that includes SVG, which is XML that can contain
     *   <script>. Payload 3.96 already serves SVGs with a script-blocking CSP,
     *   but a store has no need for them, so they are refused outright. A logo
     *   should be uploaded as PNG or WebP.
     * - Payload checks the file's real contents (magic bytes, via the
     *   `file-type` package), not just its name or the browser's claimed type,
     *   so `evil.html` renamed to `photo.jpg` is rejected. It also always
     *   blocks executables, HTML and scripts, sanitises file names, and stops
     *   path tricks like `../../`.
     * - Size: Payload refuses uploads over 20 MB (its default). The photo is
     *   then shrunk to 2400 px below, and sharp refuses images over ~268
     *   megapixels ("decompression bombs").
     * - Upload needs an admin login (`create: isAdmin` above).
     * - Privacy: phone photos carry EXIF data, often including the GPS
     *   location where they were taken (your home or kitchen). Every original
     *   passes through sharp because `resizeOptions` is set below, and sharp
     *   drops EXIF unless `withMetadata` is turned on, so it never reaches
     *   shoppers. Keep it that way: don't add `withMetadata: true`.
     *
     * iPhones convert HEIC photos to JPEG automatically when the site only
     * accepts these types.
     */
    mimeTypes: ['image/jpeg', 'image/png', 'image/webp', 'image/avif', 'image/gif'],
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
