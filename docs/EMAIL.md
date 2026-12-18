# Order emails

The shop emails customers when something happens to their order, and emails
you when a new order comes in. Out of the box nothing is really sent: emails
are printed in the terminal where the server runs. To send real emails, add
SMTP settings to `.env` (section 2 below).

Code: `src/lib/email/` (settings, templates, sending rules) and
`src/collections/OrderEmails.ts` (the Email log). Architecture notes:
[ARCHITECTURE.md → Order emails](ARCHITECTURE.md#order-emails).

## 1. Which emails go out, and when

| What happens                                         | The customer gets                                                 | You get         |
| ---------------------------------------------------- | ----------------------------------------------------------------- | --------------- |
| An order with "Pay after ordering" is placed         | Order received                                                    | New-order alert |
| A card payment goes through (Stripe)                 | Order confirmed, paid by card                                     | New-order alert |
| You set Payment status to Paid (pay-after orders)    | Payment received                                                  |                 |
| You set Status to Ready (for pickup or drop-off)     | Your order is ready                                               |                 |
| You set Status to Shipped                            | Your order has shipped (with the tracking link, if you added one) |                 |
| You set Status to Cancelled (after it was confirmed) | Your order was cancelled                                          |                 |

- Each kind of email goes out **at most once per order**. Saving an order again
  without changing it, or a Stripe webhook arriving twice, sends nothing more.
- A card checkout that is never paid sends nothing: the customer never had an
  order, and Stripe's expiry cancels it quietly after 60 minutes.
- Emails are sent **after** the save, in the background. A slow or broken mail
  server never slows down or breaks the checkout or your admin save.
- A failed email is **not retried** automatically. The Email log shows the
  error, so you can contact the customer yourself.
- Customer emails show your store name, accent colour and contact email from
  **Site settings**, and the pay-after instructions from **Checkout settings**.
  Replies from customers go to your contact email. Replies to a new-order alert
  go to the customer.

See every email with sample data in your browser:

```bash
npm run email:preview
```

It writes `email-previews/index.html` (git-ignored). Open it and click
through. Nothing is sent.

| Customer confirmation                   | New-order alert to you                     |
| --------------------------------------- | ------------------------------------------ |
| ![](screenshots/email-confirmation.jpg) | ![](screenshots/email-new-order-alert.jpg) |

## 2. Send real emails (SMTP)

Any email provider that offers SMTP works. Add five lines to `.env` and
restart the server (`Ctrl+C`, then `npm run dev`):

```dotenv
SMTP_HOST=smtp.example.com
SMTP_PORT=587
SMTP_USER=the-login
SMTP_PASS=the-password-or-api-key
EMAIL_FROM="Your Store <orders@yourstore.com>"
```

Then open **Admin → Orders → Checkout settings**. The "Order emails" box
says "Sending through …" when the settings are picked up.

| Setting             | What it is                                                                |
| ------------------- | ------------------------------------------------------------------------- |
| `SMTP_HOST`         | The provider's SMTP server. Without it, emails are only printed.          |
| `SMTP_PORT`         | `587` (default, STARTTLS) or `465` (TLS from the start). Others work too. |
| `SMTP_USER`         | The SMTP login. Some providers use a fixed name (see below).              |
| `SMTP_PASS`         | The SMTP password, app password or API key. **Secret**: `.env` only.      |
| `EMAIL_FROM`        | The sender customers see. `Name <address>` or just the address.           |
| `EMAIL_REDIRECT_TO` | Optional, for testing: every email goes here instead (see section 4).     |

### Gmail (quickest to try)

Fine for trying it out and for a small shop. Google's own limit for a personal
account is about 500 recipients a day.

1. Turn on **2-Step Verification** for the Google account.
2. Google Account → Security → **App passwords** → create one for "Mail".
   Google shows a 16-character password once.
3. In `.env`:

   ```dotenv
   SMTP_HOST=smtp.gmail.com
   SMTP_PORT=587
   SMTP_USER=you@gmail.com
   SMTP_PASS=the16characterpassword
   EMAIL_FROM="Your Store <you@gmail.com>"
   ```

Gmail always sends from the account's own address (or an alias you added in
Gmail), whatever `EMAIL_FROM` says. Nodemailer's guide says Gmail isn't meant
for production use, and Google may block a login from an unusual place, such as
a server in another country. When the store goes live, a transactional email
service (below) is the safer choice.

### Resend, SendGrid and others (for the live store)

These services are built for shop emails and land in inboxes more reliably.
They ask you to verify your domain first (a few DNS records, with step-by-step
instructions on their site). That also lets you send from your own address,
e.g. `orders@yourstore.com`.

| Provider | `SMTP_HOST`         | `SMTP_USER`                | `SMTP_PASS`                       |
| -------- | ------------------- | -------------------------- | --------------------------------- |
| Resend   | `smtp.resend.com`   | `resend`                   | your API key                      |
| SendGrid | `smtp.sendgrid.net` | `apikey` (that exact word) | an API key with "Mail" permission |

Both work with `SMTP_PORT=587`. Amazon SES, Postmark, Mailgun and Brevo work
the same way: copy the host, login and password from their SMTP settings page.

## 3. Where new-order alerts go

**Checkout settings → "Send new-order alerts to"**. Leave it empty to use the
contact email from Site settings. If both are empty, the alert is skipped and
the Email log says why.

## 4. Testing without emailing real customers

- **Test addresses never get email.** Orders whose customer email ends in
  `@example.com`, `@example.net`, `@example.org` or a `.test`, `.example`,
  `.invalid` or `.localhost` domain send nothing at all, not even your alert.
  The sample orders from `npm run seed` and the automated tests use these, so
  re-seeding never floods an inbox. The Email log lists them as "Not sent".
- **Redirect everything to yourself.** With real SMTP settings, add
  `EMAIL_REDIRECT_TO=you@gmail.com` to `.env`. Every email, to customers and to
  you, then goes to that address. The Checkout settings box warns while it's on.
  Remove the line when you go live.
- **No SMTP at all.** Leave `SMTP_HOST` out and watch the terminal: each email
  shows up as `Email attempted without being configured. To: …, Subject: …`.

### Protection against spam

Order emails go to whatever address a shopper types, so the checkout limits
(at most 3 unpaid orders per email, 5 orders per network per hour, and a
store-wide brake) stop anyone using your store to email strangers, and names
and addresses can't contain web links. See
[SECURITY-CHECKOUT.md](SECURITY-CHECKOUT.md).

## 5. The Email log

**Admin → Orders → Email log** lists every order email, newest first:
which email, to whom, and whether it was **Sent**, **Failed** (with the mail
server's error) or **Not sent** (with the reason, e.g. a test address). Each
order also has an **Emails** tab with just its own emails.

![The Emails tab of an order](screenshots/admin-order-emails.jpg)

The log is read-only. Deleting an entry lets that kind of email go out again
the next time its change happens (e.g. set the status to Shipped again).

## Troubleshooting

| Symptom                                    | What to check                                                                                                            |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------ |
| Checkout settings says "Not set up"        | `SMTP_HOST` is missing from `.env`, or the server wasn't restarted after editing `.env`.                                 |
| It says "EMAIL_FROM is missing or invalid" | Use `Name <address>` with the angle brackets, in quotes: `EMAIL_FROM="Your Store <orders@yourstore.com>"`.               |
| Email log shows "Failed: Invalid login"    | Wrong `SMTP_USER`/`SMTP_PASS`. For Gmail it must be an app password, not your normal password.                           |
| "Failed: … timeout" or "ECONNREFUSED"      | Wrong `SMTP_HOST` or `SMTP_PORT`, or the network blocks outgoing SMTP. Try port 587, then 465.                           |
| Emails arrive in spam                      | Verify your domain with the provider (SPF/DKIM records) and send from an address on that domain.                         |
| A customer got no email                    | Open the order → Emails tab. "Not sent" says why; no entry means the change that sends it didn't happen (see section 1). |
