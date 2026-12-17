import type { GlobalConfig } from 'payload'

import { isAdmin, publicAccess } from '@/access'

/**
 * Site settings: store-wide text, branding and contact details.
 *
 * A Payload *global* is a single document (no list, no "add"/"delete"),
 * which is exactly right for settings. Read it on the server with:
 *
 *     const settings = await payload.findGlobal({ slug: 'site-settings' })
 *
 * (src/lib/queries.ts wraps that in `getSiteSettings()`.)
 */
export const SiteSettings: GlobalConfig = {
  slug: 'site-settings',
  label: 'Site settings',
  admin: { group: 'Settings' },
  access: {
    read: publicAccess,
    update: isAdmin,
  },
  fields: [
    {
      type: 'tabs',
      tabs: [
        {
          label: 'Branding',
          fields: [
            {
              name: 'storeName',
              type: 'text',
              required: true,
              defaultValue: 'Sample Store',
              admin: { description: 'Shown in the header, browser tab and emails.' },
            },
            {
              name: 'tagline',
              type: 'text',
              defaultValue: 'Clothing, sauces and small jewelry, made with care',
              admin: {
                description: 'A short line above the headline on the home page and in the footer.',
              },
            },
            {
              name: 'logo',
              type: 'upload',
              relationTo: 'media',
              admin: {
                description:
                  'A PNG with a transparent background works best. If empty, the store name is shown as text.',
              },
            },
            {
              name: 'accentColor',
              type: 'text',
              defaultValue: '#8A4B3C',
              required: true,
              // Validated strictly because it is printed into a <style> tag.
              validate: (value: string | null | undefined) =>
                /^#[0-9A-Fa-f]{6}$/.test(value ?? '') ||
                'Enter a colour as # followed by 6 hex digits, e.g. #8A4B3C.',
              admin: {
                description:
                  'Main brand colour for buttons and links, as #RRGGBB. Pick one from your logo.',
              },
            },
          ],
        },
        {
          label: 'Home page',
          fields: [
            {
              name: 'heroHeading',
              type: 'text',
              required: true,
              defaultValue: 'Made with care, delivered to your door',
            },
            {
              name: 'heroText',
              type: 'textarea',
              defaultValue:
                'Clothing, small-batch sauces and handpicked jewelry. Local drop-off and delivery across California.',
            },
            {
              name: 'heroImage',
              type: 'upload',
              relationTo: 'media',
              admin: {
                description:
                  'Optional wide photo behind the headline (landscape, at least 1600px wide).',
              },
            },
            {
              name: 'announcement',
              type: 'text',
              admin: {
                description:
                  'Optional banner across the top of every page, e.g. "Free local drop-off this weekend". Leave empty to hide it.',
              },
            },
          ],
        },
        {
          label: 'About & contact',
          fields: [
            {
              name: 'about',
              type: 'richText',
              admin: { description: 'Shown on the About page and on the home page.' },
            },
            { name: 'contactEmail', type: 'email' },
            {
              name: 'whatsappNumber',
              type: 'text',
              validate: (value: string | null | undefined) =>
                !value ||
                /^[1-9]\d{6,14}$/.test(value) ||
                'Digits only, starting with the country code, e.g. 14155550123.',
              admin: {
                description:
                  'International format, digits only (e.g. 14155550123). Adds "Ask on WhatsApp" links. Leave empty to hide them.',
              },
            },
            { name: 'instagramUrl', label: 'Instagram URL', type: 'text' },
          ],
        },
        {
          // Defaults for search engines and link previews. Individual pages
          // (products, collections, info pages) override these with their own
          // title, description and photo. See src/lib/seo.ts.
          label: 'SEO & sharing',
          fields: [
            {
              name: 'seoDescription',
              label: 'Store description for search engines',
              type: 'textarea',
              maxLength: 300,
              admin: {
                description:
                  'One or two sentences that Google may show under your store name, e.g. "Handmade clothing, small-batch sauces and jewelry from [city], delivered across California." If empty, the tagline is used.',
              },
            },
            {
              name: 'shareImage',
              label: 'Link preview image',
              type: 'upload',
              relationTo: 'media',
              admin: {
                description:
                  'Shown when someone shares a link to your store on WhatsApp, iMessage, Instagram or Facebook. Landscape, ideally 1200 × 630 px. If empty, a card with your store name and colour is generated automatically.',
              },
            },
          ],
        },
      ],
    },
  ],
}
