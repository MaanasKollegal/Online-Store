/**
 * Add the starter info pages (Delivery, Returns, FAQ, Contact, Privacy, Terms)
 * to a store that already has products, without touching anything else.
 *
 *   npm run seed:pages
 *
 * Why a separate command: `npm run seed` refuses to run once the catalog has
 * products or collections (so it can't add sample products to a real store),
 * and `npm run seed:reset` would delete the catalog. This command only creates
 * the pages that are missing, so it is safe to run on a live store, and safe
 * to run again: pages that already exist (published or draft, edited or not)
 * are left exactly as they are. To restore one page's starter text, delete it
 * in the admin (Content → Pages) and run this again.
 *
 * Like src/seed/index.ts, it runs through `payload run`, which loads .env and
 * payload.config.ts and then executes this file with the Local API. No web
 * server is needed (stop `npm run dev` first if SQLite reports the database
 * is busy).
 */
import config from '@payload-config'
import { getPayload } from 'payload'

import { logSeedPagesResult, seedPages } from './seedPages'

const payload = await getPayload({ config })

// Top-level await matters: `payload run` imports this file, waits for the
// import to finish, then exits the process. A floating promise would be cut
// off. Errors propagate to `payload run`, which prints them and exits with 1.
logSeedPagesResult(payload, await seedPages(payload))
