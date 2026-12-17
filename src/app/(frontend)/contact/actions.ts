'use server'

/**
 * Server action behind the Contact form (src/components/ContactForm.tsx).
 *
 * 'use server' at the top of the file makes every export a Server Action:
 * the browser never gets this code, only a reference that POSTs the form back
 * to the server, which runs the function. Because of that, every export here
 * must be an async function, and anything else (helpers, constants) lives in
 * src/lib/contactMessages.ts.
 *
 * It works with and without JavaScript:
 *   - with JS, React's `useActionState` sends the form in the background and
 *     re-renders the form with the returned state;
 *   - without JS (or before the page has finished loading), the browser posts
 *     the form normally, Next.js runs this action and sends back the whole page
 *     rendered with the returned state.
 *
 * Anyone can POST to a server action directly, without using the form
 * (Next.js docs: "Treat every action as an untrusted entry point"), so all
 * the checks happen on the server, in submitContactMessage.
 * Docs: node_modules/next/dist/docs/01-app/02-guides/forms.md and server-actions.md
 */
import { headers } from 'next/headers'

import type { ContactFormState, ContactSubmitResult } from '@/lib/contact'
import { clientIpFromHeaders, submitContactMessage } from '@/lib/contactMessages'

/**
 * Called by `useActionState` with the previous state and the submitted form.
 *
 * The previous state isn't needed (each submission stands alone) and isn't
 * trusted either: it is sent by the browser, so it could be anything.
 */
export async function sendContactMessage(
  _previousState: ContactFormState,
  formData: FormData,
): Promise<ContactSubmitResult> {
  // headers() is async in Next.js 15+ and only works during a request, which
  // is why the IP is read here and passed down instead of inside the helper.
  const ip = clientIpFromHeaders(await headers())
  return submitContactMessage(formData, { ip, now: Date.now() })
}
