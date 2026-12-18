/**
 * What the Media collection accepts (src/collections/Media.ts): ordinary
 * photos yes; SVG, disguised HTML and anything else no; location data in
 * photos is removed.
 */
import config from '@payload-config'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { getPayload, type Payload } from 'payload'
import sharp from 'sharp'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

let payload: Payload
const created: number[] = []

beforeAll(async () => {
  payload = await getPayload({ config })
})

afterAll(async () => {
  // Deleting the documents also deletes their files from the media folder.
  for (const id of created) await payload.delete({ collection: 'media', id })
})

const upload = (data: Buffer, mimetype: string, name: string) =>
  payload.create({
    collection: 'media',
    data: { alt: 'Upload security test' },
    file: { data, mimetype, name, size: data.length },
  })

const photo = (format: 'png' | 'jpeg' | 'webp') =>
  sharp({ create: { width: 64, height: 48, channels: 3, background: '#c33' } })
    [format]()
    .toBuffer()

describe('Media uploads', () => {
  it.each([
    ['png', 'image/png'],
    ['jpeg', 'image/jpeg'],
    ['webp', 'image/webp'],
  ] as const)('accepts a %s photo', async (format, mimetype) => {
    const doc = await upload(await photo(format), mimetype, `test-photo.${format}`)
    created.push(doc.id)
    expect(doc.mimeType).toBe(mimetype)
  })

  it('refuses SVG entirely, even a harmless one (SVG is XML and can carry scripts)', async () => {
    // Payload 3.96 already rejects SVGs with <script>; the allowlist in
    // Media.ts goes further and refuses every SVG.
    const harmless = Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10"/></svg>',
    )
    const scripted = Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><script>alert(1)</script></svg>',
    )
    await expect(upload(harmless, 'image/svg+xml', 'logo.svg')).rejects.toThrow(/invalid: file/)
    await expect(upload(scripted, 'image/svg+xml', 'logo.svg')).rejects.toThrow()
  })

  it('refuses HTML pretending to be a JPEG (content is checked, not the name)', async () => {
    const html = Buffer.from('<!doctype html><html><script>alert(document.cookie)</script></html>')
    await expect(upload(html, 'image/jpeg', 'photo.jpg')).rejects.toThrow()
  })

  it('refuses a PDF', async () => {
    const pdf = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF')
    await expect(upload(pdf, 'application/pdf', 'menu.pdf')).rejects.toThrow()
  })

  it('removes EXIF data such as GPS location from uploaded photos', async () => {
    const withLocation = await sharp({
      create: { width: 64, height: 48, channels: 3, background: '#3c3' },
    })
      .jpeg()
      .withExif({
        IFD0: { Artist: 'Store Owner' },
        IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '37/1 46/1 30/1' },
      })
      .toBuffer()
    expect((await sharp(withLocation).metadata()).exif).toBeDefined()

    const doc = await upload(withLocation, 'image/jpeg', 'kitchen.jpg')
    created.push(doc.id)

    const staticDir = payload.collections.media.config.upload.staticDir || 'media'
    const stored = await readFile(path.resolve(staticDir, doc.filename!))
    expect((await sharp(stored).metadata()).exif).toBeUndefined()
  })
})
