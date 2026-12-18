import { getPayload, type Payload } from 'payload'

import config from '../../src/payload.config.js'

/**
 * Payload for the e2e test helpers (seedUser.ts, shopData.ts).
 *
 * The e2e tests share your local database with the running dev server.
 * In development Payload "pushes" the schema (creates or changes tables)
 * every time it starts, and two processes doing that to one SQLite file at
 * the same moment can leave a half-finished table behind (for example
 * `__new_categories`), after which Payload stops and asks whether to drop
 * it. The dev server already keeps the schema up to date, so the test
 * workers skip the push. `PAYLOAD_MIGRATING=true` is the switch the SQLite
 * adapter checks for that (node_modules/@payloadcms/db-sqlite/dist/connect.js);
 * it only affects this test process, not the dev server.
 */
export function getTestPayload(): Promise<Payload> {
  process.env.PAYLOAD_MIGRATING = 'true'
  return getPayload({ config })
}
