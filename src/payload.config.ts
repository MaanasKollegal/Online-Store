/**
 * Payload configuration: the single source of truth for the back end.
 *
 * Payload reads this file to build the database schema, the admin panel at
 * /admin, the REST API at /api (GraphQL is switched off below), and the
 * TypeScript types in src/payload-types.ts (`npm run generate:types`).
 *
 * Admin login security (password rules, lockout, cookies, CSRF, first-admin
 * signup) is explained in docs/SECURITY-ADMIN.md.
 *
 * Docs: https://payloadcms.com/docs/configuration/overview
 */
import { sqliteAdapter } from '@payloadcms/db-sqlite'
import { lexicalEditor } from '@payloadcms/richtext-lexical'
import path from 'path'
import { buildConfig } from 'payload'
import sharp from 'sharp'
import { fileURLToPath } from 'url'

import { Categories } from './collections/Categories'
import { DeliveryMethods } from './collections/DeliveryMethods'
import { Media } from './collections/Media'
import { OrderEmails } from './collections/OrderEmails'
import { Users } from './collections/Users'
import { CheckoutSettings } from './globals/CheckoutSettings'
import { SiteSettings } from './globals/SiteSettings'
import { requirePayloadSecret, trustedAdminOrigins } from './lib/auth/serverSettings'
import { emailAdapter } from './lib/email/config'
import { plugins } from './plugins'

const filename = fileURLToPath(import.meta.url)
const dirname = path.dirname(filename)

export default buildConfig({
  admin: {
    user: Users.slug, // which collection can log in to the admin
    importMap: { baseDir: path.resolve(dirname) },
    meta: { titleSuffix: ' · Store admin' },
    // Payload's default avatar loads from gravatar.com, which sends a hash of
    // the admin's email to a third party. A plain built-in icon is used instead.
    avatar: 'default',
    components: {
      // "Orders at a glance" above the dashboard's collection cards.
      beforeDashboard: ['/components/admin/OrdersOverview#OrdersOverview'],
    },
  },

  // Collections = database tables with admin screens and APIs.
  // `products` and `orders` are not listed here: the ecommerce plugin adds
  // them (src/plugins.ts), with our overrides.
  collections: [Categories, Media, Users, DeliveryMethods, OrderEmails],

  // Globals = single documents (settings).
  globals: [SiteSettings, CheckoutSettings],

  // Rich-text editor for descriptions and the About text.
  editor: lexicalEditor(),

  /**
   * Signs login tokens. Must be a long random string, set in .env.
   * requirePayloadSecret refuses to start a production server when it is
   * missing, shorter than 32 characters or still the .env.example
   * placeholder, and only warns in development (src/lib/auth/serverSettings.ts).
   */
  secret: requirePayloadSecret(),

  /**
   * Which websites may use the admin login cookie (CSRF protection; see
   * trustedAdminOrigins in src/lib/auth/serverSettings.ts). In production:
   * NEXT_PUBLIC_SERVER_URL plus ADMIN_EXTRA_ORIGINS. Empty (no check) in
   * development. `cors` stays unset, so no other website can call the API
   * from a browser at all.
   */
  csrf: trustedAdminOrigins(),

  /**
   * GraphQL is switched off. Nothing in the store uses it (the storefront
   * uses the Local API, the admin uses REST), and leaving it on would keep a
   * second, separate way into every collection open, one where a single
   * request can carry hundreds of operations (e.g. login attempts), which
   * per-request rate limits can't see. /api/graphql now answers 404. To turn
   * it back on, delete this block; access rules apply to it the same way.
   */
  graphQL: { disable: true },

  typescript: {
    outputFile: path.resolve(dirname, 'payload-types.ts'),
  },

  /**
   * SQLite: a single file (DATABASE_URL, e.g. file:./online-store.db).
   * In development Payload "pushes" schema changes automatically, so no
   * migration files are needed while prototyping. Before going live we will
   * generate migrations (`npm run payload migrate:create`) and may switch to
   * Postgres with @payloadcms/db-postgres; models and queries stay the same.
   */
  db: sqliteAdapter({
    client: { url: process.env.DATABASE_URL || '' },
    // Wait up to 5 s for another process's write (the seed script, a test,
    // a backup) instead of failing at once with "database is locked". With
    // the default of 0, a read that hit a lock could keep holding its own
    // read lock afterwards, so other processes couldn't write until the
    // server restarted. Found by the Phase 2 e2e tests.
    busyTimeout: 5000,
  }),

  // Image processing for uploads (resizing, WebP, focal point crops).
  sharp,

  /**
   * Order emails (src/lib/email). SMTP settings come from .env; without them
   * this is undefined and Payload's console adapter logs each email (to and
   * subject) in the terminal instead of sending it. See docs/EMAIL.md.
   */
  email: emailAdapter(),

  plugins,
})
