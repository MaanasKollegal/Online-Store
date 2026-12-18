/**
 * Emergency password reset for an admin login, run on the computer or
 * server that has the store's database:
 *
 *   npm run payload -- run src/scripts/reset-admin-password.ts you@example.com
 *
 * It asks for the new password twice (typing is hidden), checks it against
 * the store's password rules (src/lib/auth/passwordPolicy.ts), then:
 *
 *   - sets the new password,
 *   - clears any lockout from wrong guesses, and
 *   - signs that account out everywhere else (Payload ends all other
 *     sessions when a password changes), which also kicks out anyone who
 *     got in with the old password.
 *
 * When to use it: you forgot your password and email isn't set up yet (the
 * admin's "Forgot password" only works with SMTP settings, docs/EMAIL.md),
 * or you're locked out and can't wait the 15 minutes. It needs access to the
 * database file and .env, so only someone who already controls the server
 * can run it. Full context: docs/SECURITY-ADMIN.md.
 *
 * For scripts and CI there's a non-interactive form (the password then sits
 * in your shell history, so prefer the prompt):
 *
 *   NEW_ADMIN_PASSWORD='...' npm run payload -- run src/scripts/reset-admin-password.ts you@example.com
 */
import config from '@payload-config'
import { getPayload } from 'payload'
import { createInterface } from 'node:readline'

import { checkPassword } from '../lib/auth/passwordPolicy'

/**
 * Ask for the new password twice on the terminal, without echoing what is
 * typed. One readline interface for both questions, so piped input
 * (`printf 'pw\npw\n' | ...`) works too.
 */
async function askPasswordTwice(email: string): Promise<[string, string]> {
  const interactive = Boolean(process.stdin.isTTY)
  const rl = createInterface({
    input: process.stdin,
    output: process.stdout,
    terminal: interactive,
  })
  if (interactive) {
    // readline echoes typing through _writeToOutput: print the questions only.
    const internal = rl as unknown as { _writeToOutput: (text: string) => void }
    let questionPending = false
    internal._writeToOutput = (text: string) => {
      if (questionPending) {
        process.stdout.write(text)
        questionPending = false
      }
    }
    const ask = (question: string) =>
      new Promise<string>((resolve) => {
        questionPending = true
        rl.question(question, (answer) => {
          process.stdout.write('\n')
          resolve(answer)
        })
      })
    const first = await ask(`New password for ${email}: `)
    const second = await ask('Type it again: ')
    rl.close()
    return [first, second]
  }
  // Piped input: read the first two lines.
  const lines: string[] = []
  for await (const line of rl) {
    lines.push(line)
    if (lines.length === 2) break
  }
  rl.close()
  return [lines[0] ?? '', lines[1] ?? '']
}

async function main(): Promise<number> {
  const email = process.argv[2]?.trim().toLowerCase()
  if (!email) {
    console.error(
      'Usage: npm run payload -- run src/scripts/reset-admin-password.ts you@example.com',
    )
    return 1
  }

  const payload = await getPayload({ config })
  const { docs } = await payload.find({
    collection: 'users',
    where: { email: { equals: email } },
    limit: 1,
    depth: 0,
  })
  const user = docs[0]
  if (!user) {
    console.error(`No login with the email ${email}. Check the spelling and try again.`)
    return 1
  }

  let password = process.env.NEW_ADMIN_PASSWORD
  if (!password) {
    const [first, again] = await askPasswordTwice(email)
    password = first
    if (password !== again) {
      console.error('The two passwords are different. Nothing was changed.')
      return 1
    }
  }

  const problem = checkPassword(password, { email: user.email, name: user.name })
  if (problem) {
    console.error(`${problem}\nNothing was changed.`)
    return 1
  }

  // One save sets the password and clears the lockout counters (the same
  // fields Payload's own "Force Unlock" resets). The Local API skips access
  // rules, which is fine here: running this script already requires control
  // of the server.
  await payload.update({
    collection: 'users',
    id: user.id,
    data: { password, loginAttempts: 0, lockUntil: null },
  })

  console.log(
    `Done. ${email} can log in with the new password, any lockout is cleared, and every other session was signed out.`,
  )
  return 0
}

// Top-level await: `payload run` waits for the import to finish. Exit
// explicitly so a failure gives a non-zero exit code (payload run would
// otherwise exit with 0).
process.exit(await main())
