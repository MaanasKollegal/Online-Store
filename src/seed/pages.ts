/**
 * Starter text for the store's info pages: Delivery, Returns, FAQ, Contact,
 * Privacy and Terms.
 *
 * `npm run seed` (or `npm run seed:pages` on a store that already has
 * products) copies these into the `pages` collection, ONCE: a page whose slug
 * already exists is never touched again. From then on the admin panel is the
 * place to edit them (Content → Pages); changing this file does not update
 * pages that were already created. See src/seed/seedPages.ts.
 *
 * Why the text looks the way it does:
 *
 * - **[PLACEHOLDERS]**: anything only the owner can know (business name, town,
 *   days, prices, numbers of days, email, carrier) is written in capitals in
 *   square brackets. The seed marks every page "Contains placeholder text",
 *   which highlights them in yellow on the storefront and shows shoppers a
 *   draft notice, so a forgotten one is hard to miss. The pattern is defined
 *   in src/lib/placeholders.ts.
 * - **No "(" straight after a placeholder.** The rich-text builder reads
 *   `[text](/path)` as a link (src/seed/richText.ts), so `[14 DAYS](two weeks)`
 *   would become a broken link. Write `[14 DAYS] (two weeks)` or avoid the
 *   brackets. tests/int/seed-pages.int.spec.ts checks for this.
 * - **Plain English, short sentences.** Shoppers skim policies on their phone.
 *   The wording is the store's own voice ("we", "you"), not legalese, and has
 *   no notes to the owner inside it: the draft notice already says the text
 *   needs reviewing.
 * - **No made-up legal facts.** No statute numbers, permit numbers or prices.
 *   The privacy policy covers the topics California's online privacy law
 *   expects a store's policy to cover (what is collected, who it is shared
 *   with, how to review or change it, how changes are announced, Do Not Track,
 *   the effective date), but it is a starting point, not legal advice: the
 *   owner should check it against how the store really works.
 * - **Summaries have no placeholders.** The summary doubles as the page's
 *   meta description in Google results and link previews, where highlighting
 *   can't help, so it is written to be correct as-is.
 * - **Lengths respect the collection's limits** (title 120, summary 300,
 *   question 200 characters; src/collections/Pages.ts). The spec checks them,
 *   because Payload would reject an over-long value and abort the seed.
 */
import type { FooterColumn } from '@/lib/pages'

import { bulletList, heading, paragraph, richText } from './richText'

/** Lexical rich-text JSON, as produced by `richText(...)`. */
type RichText = ReturnType<typeof richText>

/**
 * One starter page. Field names match the `pages` collection, so a SeedPage
 * can be passed to `payload.create` almost as-is (seedPages adds the status,
 * placeholder flag and date).
 */
export type SeedPage = {
  title: string
  /** Becomes the URL: `delivery` → /delivery. Must pass `validatePageSlug`. */
  slug: string
  /** Shown under the title and used as the meta description (max 300 chars). */
  summary: string
  content: RichText
  /** Optional questions shown below the content as open/close rows. */
  faqs?: { question: string; answer: RichText }[]
  footerColumn: FooterColumn
  /** Order within its footer column (lower first). */
  sortOrder: number
}

/**
 * A one-paragraph FAQ answer. Most answers are a few sentences, so this keeps
 * the FAQ arrays readable; pass extra paragraphs for longer answers.
 */
const answer = (...paragraphs: string[]): RichText => richText(...paragraphs.map(paragraph))

// ---------------------------------------------------------------------------
// Delivery & pickup
// ---------------------------------------------------------------------------

const delivery: SeedPage = {
  title: 'Delivery & pickup',
  slug: 'delivery',
  summary:
    "Free or low-cost local drop-off and pickup near us, and shipping anywhere in California. Here's where we deliver, how long it takes and what it costs.",
  footerColumn: 'help',
  sortOrder: 1,
  content: richText(
    paragraph(
      'We are a small home business in [YOUR CITY], California. Every order is packed by hand, and we deliver **only within California**.',
    ),

    heading('Local drop-off'),
    paragraph('We drop off orders ourselves in and around [YOUR CITY].'),
    bulletList([
      '**Where:** [LIST OF TOWNS OR ZIP CODES]',
      '**When:** [DROP-OFF DAYS AND TIMES]',
      '**Cost:** [LOCAL DROP-OFF FEE], or free on orders over [FREE DROP-OFF MINIMUM]',
    ]),
    paragraph(
      "We'll message you the day before to agree on a time window. If you're not home, we'll leave your order in a safe spot you choose, or bring it back on the next drop-off day.",
    ),

    heading('Pickup'),
    paragraph(
      "Prefer to collect it yourself? Choose pickup and collect your order from [PICKUP LOCATION] on [PICKUP DAYS AND TIMES]. Pickup is always free. We'll let you know as soon as your order is ready. If you can't make it, just tell us and we'll hold it a little longer.",
    ),

    heading('Shipping within California'),
    paragraph('We ship anywhere in California with [CARRIER].'),
    bulletList([
      '**Standard shipping:** [STANDARD SHIPPING RATE], usually arriving in [2–5 BUSINESS DAYS]',
      '**Free shipping** on orders over [FREE SHIPPING MINIMUM]',
    ]),
    paragraph("You'll get an email with a tracking link as soon as your package is on its way."),

    heading('Processing time'),
    paragraph(
      'Most orders are packed and ready within [1–3 BUSINESS DAYS]. Made-to-order clothing can take up to [MADE-TO-ORDER TIME], and the product page says so when that applies. The delivery times above start once your order leaves us.',
    ),

    heading('Outside California'),
    paragraph(
      "We're sorry, but we can't deliver outside California yet. That means no shipping to other US states and no international shipping. Keeping deliveries close to home lets us look after every order properly.",
    ),

    heading('Shipping sauces'),
    bulletList([
      '**Glass bottles and jars** are wrapped and padded carefully so they arrive in one piece.',
      "**Heat waves:** sauces don't like sitting in a hot truck. In very hot weather we may hold sauce orders for a few days, or ship them early in the week so they don't wait in a warehouse over the weekend. We'll tell you if your order is affected.",
      'Check each label for how to store your sauce once it arrives.',
    ]),

    heading('Lost or damaged packages'),
    paragraph(
      "If your order arrives damaged, or a bottle has broken or leaked, please [contact us](/contact) within [48 HOURS] of delivery with your order number and a photo. We'll send a replacement or refund you, whichever you prefer.",
    ),
    paragraph(
      "If tracking says your package was delivered but you can't find it, check with neighbors and around your building first, then get in touch. If it's still missing after [3 DAYS], we'll open a claim with [CARRIER] and work with you on a replacement or refund.",
    ),
  ),
  faqs: [
    {
      question: 'How do I know if I am in the local drop-off area?',
      answer: answer(
        "Local drop-off covers [LIST OF TOWNS OR ZIP CODES]. If you're just outside the area, choose California shipping instead, or [ask us](/contact): we're sometimes nearby anyway.",
      ),
    },
    {
      question: 'Can I change my delivery address after ordering?',
      answer: answer(
        "Yes, as long as your order hasn't been packed yet. [Contact us](/contact) as soon as you can with your order number and the new address. The new address must be in California.",
      ),
    },
    {
      question: 'Can I send an order to someone else as a gift?',
      answer: answer(
        "Of course, as long as the address is in California. Use their name and address for delivery and [let us know](/contact) it's a gift, and we'll leave the prices out of the package.",
      ),
    },
  ],
}

// ---------------------------------------------------------------------------
// Returns & exchanges
// ---------------------------------------------------------------------------

const returns: SeedPage = {
  title: 'Returns & exchanges',
  slug: 'returns',
  summary:
    "Changed your mind or need a different size? Here's how returns and exchanges work for our clothing, sauces and jewelry, and what to do if something arrives damaged.",
  footerColumn: 'help',
  sortOrder: 2,
  content: richText(
    paragraph(
      "We want you to love what you ordered. If something isn't right, we'll do our best to fix it. Here's how it works for each kind of product.",
    ),

    heading('Clothing'),
    paragraph(
      "You can return or exchange clothing within **[14 DAYS]** of receiving it, as long as it's unworn, unwashed and still has its tags attached.",
    ),
    bulletList([
      "**Wrong size?** We're happy to exchange it for another size if we have it in stock. If we don't, we'll refund you instead.",
      '**Not sure about your size?** Check the size information on the product page, or [ask us](/contact) before you order.',
    ]),

    heading('Sauces and other food'),
    paragraph(
      "For food-safety reasons, we can't take back sauces or other food once they have left our kitchen. But if a bottle or jar arrives **damaged, leaking or not what you ordered**, we'll replace it or refund you. Just send us a photo within [48 HOURS] of delivery.",
    ),

    heading('Jewelry'),
    paragraph(
      'For hygiene reasons, **earrings are final sale** and cannot be returned or exchanged, unless they arrive damaged or not as described. Other jewelry, such as anklets, follows the same rules as clothing: send it back unworn, in its original packaging, within [14 DAYS].',
    ),

    heading('How to start a return'),
    bulletList([
      'Send us a message through the [contact form](/contact) with your **order number** and the item you would like to return or exchange.',
      "We'll reply within [2 BUSINESS DAYS] with the return address, or arrange a pickup if you're in our local drop-off area.",
      'Pack the item securely and send it back. Keep the tracking number until your refund or exchange is done.',
    ]),

    heading('Return shipping'),
    paragraph(
      'For change-of-mind returns and size exchanges, return shipping is paid by [THE CUSTOMER OR THE STORE]. If we made a mistake, or the item arrived damaged, we always cover it.',
    ),

    heading('Refunds'),
    paragraph(
      "Once your return reaches us and we've checked it, we'll refund the item price to the card you paid with within [5 BUSINESS DAYS]. Your bank may take a few more days to show it. Original delivery charges are [REFUNDED OR NOT REFUNDED], unless the mistake was ours.",
    ),

    heading('Damaged or wrong items'),
    paragraph(
      "If anything arrives damaged, faulty or isn't what you ordered, [contact us](/contact) within [48 HOURS] of delivery with your order number and a photo. We'll send a replacement or give you a full refund, including delivery, whichever you prefer.",
    ),
  ),
  faqs: [
    {
      question: 'Can I exchange an item for a different product?',
      answer: answer(
        "Yes. Start a return for the item you're sending back and tell us what you'd like instead. If the price is different, we'll refund or charge the difference.",
      ),
    },
    {
      question: 'Can I return something I received as a gift?',
      answer: answer(
        'Yes, the same rules apply. Ask the person who ordered it for the order number, or [send us a message](/contact) with their name, and we can give you store credit or an exchange.',
      ),
    },
  ],
}

// ---------------------------------------------------------------------------
// Frequently asked questions
// ---------------------------------------------------------------------------

const faq: SeedPage = {
  title: 'Frequently asked questions',
  slug: 'faq',
  summary:
    "Quick answers about ordering, payment, delivery, sizing, our sauces and caring for your jewelry. Can't find what you're looking for? Send us a message.",
  footerColumn: 'help',
  sortOrder: 3,
  // The questions are the page; the content is only a short intro above them.
  content: richText(
    paragraph(
      "Here are the questions we hear most often. If yours isn't here, [send us a message](/contact) and we'll get back to you.",
    ),
  ),
  faqs: [
    {
      question: 'How do I place an order?',
      answer: answer(
        "Add the items you'd like to your cart and check out. You don't need an account: we just ask for your name, email, phone number and delivery details. You'll get an email confirming your order.",
      ),
    },
    {
      question: 'Which payment methods do you accept?',
      answer: answer(
        'We accept major credit and debit cards. Payments are processed securely by Stripe, so your card number never reaches us. Our [privacy policy](/privacy) explains what we do with your details.',
      ),
    },
    {
      question: 'Where do you deliver?',
      answer: answer(
        'Anywhere in California. We offer local drop-off and pickup around [YOUR CITY], and shipping everywhere else in the state. See [Delivery & pickup](/delivery) for times and costs.',
      ),
    },
    {
      question: 'Can I pick up my order myself?',
      answer: answer(
        "Yes. Choose pickup and collect your order from [PICKUP LOCATION] on [PICKUP DAYS AND TIMES]. Pickup is free, and we'll let you know when your order is ready.",
      ),
    },
    {
      question: 'Do you ship outside California?',
      answer: answer(
        "Not at the moment. We only deliver within California, so we can't ship to other states or abroad. We'd love to change that one day.",
      ),
    },
    {
      question: 'How do I find my size?',
      answer: answer(
        'Each clothing product page has size and fit notes: [WHERE TO FIND SIZE INFO, E.G. A SIZE CHART IN INCHES]. Between sizes? [Ask us](/contact) with your usual size and we will help. Size exchanges are easy, too: see [Returns & exchanges](/returns).',
      ),
    },
    {
      question: 'How hot are your sauces?',
      answer: answer(
        "Each sauce shows its heat level on the product page: [HOW YOU RATE HEAT, E.G. 1 TO 5 CHILIES]. If you're new to spicy food, start with a mild one and work your way up.",
      ),
    },
    {
      question: 'What allergens are in your sauces?',
      answer: answer(
        'Every product page and label lists the ingredients. Our kitchen also handles [ALLERGENS HANDLED IN THE KITCHEN], so we cannot promise any product is free from traces. If you have a serious allergy, please [ask us](/contact) before ordering.',
      ),
    },
    {
      question: 'How should I store your sauces?',
      answer: answer(
        'Keep unopened bottles and jars in a cool, dark place. Once opened, keep them in the fridge and enjoy them within [4 WEEKS]. Always check the label for the best-by date.',
      ),
    },
    {
      question: 'What is your jewelry made of, and how do I care for it?',
      answer: answer(
        'Materials are listed on each product page: [MATERIALS YOU USE, E.G. BRASS, STERLING SILVER, FRESHWATER PEARL]. To keep pieces looking their best, take them off before swimming, showering or exercising, keep them away from perfume and lotion, and store them dry in the pouch they came in.',
      ),
    },
    {
      question: 'Do you take gift, custom or bulk orders?',
      answer: answer(
        "We'd love to hear about it. We can [GIFT OPTIONS YOU OFFER, E.G. GIFT WRAP AND SAUCE GIFT BOXES]. For custom or bulk orders, [send us a message](/contact) with what you have in mind and when you need it. Larger orders need at least [2 WEEKS] notice.",
      ),
    },
    {
      question: 'How can I contact you?',
      answer: answer(
        "Use our [contact form](/contact) and we'll reply within [1–2 BUSINESS DAYS]. If it's about an order, please include your order number.",
      ),
    },
  ],
}

// ---------------------------------------------------------------------------
// Contact us (intro text only)
// ---------------------------------------------------------------------------

/**
 * The page with slug `contact` (CONTACT_PAGE_SLUG in src/lib/pages.ts) is not
 * a full page on its own: /contact shows this text first, then adds the
 * contact form and the store's contact details below it. So it stays short.
 */
const contact: SeedPage = {
  title: 'Contact us',
  slug: 'contact',
  summary:
    "Questions about an order, sizing or our sauces? Send us a message and we'll get back to you.",
  footerColumn: 'help',
  sortOrder: 4,
  content: richText(
    paragraph('We read every message ourselves and usually reply within [1–2 BUSINESS DAYS].'),
    paragraph(
      'If your message is about an order, please include your **order number** so we can find it quickly. Thinking of sending something back? [Returns & exchanges](/returns) explains what we need.',
    ),
  ),
}

// ---------------------------------------------------------------------------
// Privacy policy
// ---------------------------------------------------------------------------

/**
 * Written to cover what California's online privacy law expects of a store's
 * policy, in plain words. Each heading maps to one of its topics, so the owner
 * can check a section against how the store really works:
 *
 *   What we collect              → categories of personal information
 *   Who we share it with         → categories of third parties; never sold;
 *                                  no third-party tracking across sites
 *   Cookies / Do Not Track       → how the site responds to DNT signals
 *   Seeing, correcting...        → how a customer can review and change data
 *   Changes to this policy       → how changes are announced
 *   (Last updated, shown above)  → the effective date
 *
 * If the store ever adds analytics, a newsletter or advertising pixels, the
 * Cookies, Do Not Track and sharing sections must change BEFORE they go live.
 */
const privacy: SeedPage = {
  title: 'Privacy policy',
  slug: 'privacy',
  summary:
    'What personal information we collect when you shop or contact us, why we need it, who we share it with, and how you can see, correct or delete it. We never sell your data.',
  footerColumn: 'legal',
  sortOrder: 1,
  content: richText(
    paragraph(
      'This policy explains what information [BUSINESS NAME] ("we") collects when you shop with us or send us a message, and what we do with it. We only collect what we need to run the store. It takes effect on the "Last updated" date shown above.',
    ),

    heading('What we collect'),
    bulletList([
      '**When you send a message** through our [contact form](/contact): your name, email address, phone number (if you choose to give it) and your message.',
      '**When you place an order:** your name, email address, phone number, delivery address and the details of your order.',
      '**When you pay:** card payments are handled by our payment processor, Stripe. Your card number goes straight to Stripe and never reaches us. We only see the card type, the last four digits and whether the payment went through.',
    ]),
    paragraph(
      'Our hosting provider also keeps basic technical logs, such as IP addresses and pages visited, to keep the site running and secure.',
    ),

    heading('How we use it'),
    bulletList([
      'To prepare, deliver and support your order, and send you updates about it.',
      'To reply to your messages and handle returns and refunds.',
      'To keep the records the law requires, such as for taxes.',
      'To protect the store from fraud and misuse.',
    ]),
    paragraph("We won't send you marketing emails unless you ask us to."),

    heading('Who we share it with'),
    paragraph(
      'We **never sell** your personal information. We share only what is needed with the companies that help us run the store:',
    ),
    bulletList([
      '**Stripe**, our payment processor, to take card payments.',
      '**[CARRIER]**, our delivery carrier, which receives your name, address and phone number to deliver your package.',
      '**[HOSTING PROVIDER]**, which hosts our website and stores its data.',
    ]),
    paragraph(
      "They may only use your information to provide their service to us. We may also share information when the law requires it. We don't allow other companies to collect information about your activity on our site or across other websites.",
    ),

    heading('Cookies'),
    paragraph(
      'We use only **essential cookies**: small files the site needs to work, such as the one that remembers your cart and the one that keeps the store owner signed in. We use no advertising or analytics cookies and no third-party trackers. When you pay by card, Stripe may use its own cookies to help prevent fraud.',
    ),

    heading('Do Not Track'),
    paragraph(
      'Because we don\'t track you across websites, our site works the same way whether or not your browser sends a "Do Not Track" signal.',
    ),

    heading('How long we keep it'),
    paragraph(
      'We keep order records for [HOW LONG YOU KEEP ORDER RECORDS] for tax and accounting. Contact form messages are kept for [HOW LONG YOU KEEP MESSAGES] and then deleted.',
    ),

    heading('Seeing, correcting or deleting your information'),
    paragraph(
      "You can ask us to show you the personal information we hold about you, correct anything that's wrong, or delete it. Send a request through our [contact form](/contact) or email [EMAIL ADDRESS]. We may need to confirm it's really you, and we'll reply within [30 DAYS]. We may have to keep some order records where the law requires it.",
    ),

    heading('Your California privacy rights'),
    paragraph(
      "We don't sell your personal information, and we don't share it with anyone for advertising or for their own marketing. As a California resident, you can ask us what personal information we have about you and who we have shared it with, and ask us to correct or delete it. We will never treat you differently for asking.",
    ),

    heading('Children'),
    paragraph(
      "Our store isn't directed at children under 13, and we don't knowingly collect information from them. If you think a child has sent us their details, [contact us](/contact) and we'll delete them.",
    ),

    heading('Changes to this policy'),
    paragraph(
      'If we change this policy, we will update this page and its "Last updated" date. For important changes, we will also show a notice on our home page for at least [30 DAYS].',
    ),

    heading('Contact us'),
    paragraph(
      'Questions about this policy or your information? Contact [BUSINESS NAME] at [EMAIL ADDRESS], by mail at [MAILING ADDRESS], or through our [contact form](/contact).',
    ),
  ),
}

// ---------------------------------------------------------------------------
// Terms of service
// ---------------------------------------------------------------------------

const terms: SeedPage = {
  title: 'Terms of service',
  slug: 'terms',
  summary:
    'The terms that apply when you shop with us: orders, prices, payment, delivery within California, returns, and what to know about our handmade clothing, sauces and jewelry.',
  footerColumn: 'legal',
  sortOrder: 2,
  content: richText(
    paragraph(
      "These terms apply when you shop on our website. By placing an order, you agree to them. We've kept them as short and plain as we can.",
    ),

    heading('Who we are'),
    paragraph(
      'This store is run by [BUSINESS NAME], a small home business based in [YOUR CITY], California. You can reach us through our [contact form](/contact) or at [EMAIL ADDRESS].',
    ),

    heading('Orders'),
    paragraph(
      "After you order, we'll email you to confirm we've received it. We accept your order when we send it out or tell you it's ready for pickup. We may cancel an order, for example if an item has sold out or was listed at the wrong price. If we do, we'll tell you and refund you in full.",
    ),

    heading('Prices'),
    paragraph(
      "All prices are in US dollars (USD). Sales tax is [ADDED AT CHECKOUT / INCLUDED IN THE PRICE] where it applies, and delivery costs are shown before you pay. If we find a pricing mistake on something you've ordered, we'll contact you so you can pay the correct price or cancel for a full refund.",
    ),

    heading('Payment'),
    paragraph(
      'We accept card payments, processed securely by Stripe. Your card is charged when you place your order. We never see or store your full card number.',
    ),

    heading('Delivery'),
    paragraph(
      'We deliver **only within California**, by local drop-off, pickup or shipping. Delivery times are estimates, not guarantees. See [Delivery & pickup](/delivery) for areas, times and costs.',
    ),

    heading('Returns'),
    paragraph(
      'You can return most clothing and some jewelry. Sauces and earrings can only be returned if they arrive damaged or wrong. The details are in [Returns & exchanges](/returns).',
    ),

    heading('Our products'),
    bulletList([
      '**Handmade means unique.** Our clothing and jewelry are made in small batches, often by hand, so small differences in color, print or finish are normal.',
      '**Colors on screen** can look slightly different from real life, depending on your device.',
      "We describe every product as accurately as we can. If something isn't as described, [contact us](/contact).",
    ]),

    heading('Food products'),
    paragraph(
      "Ingredients and allergen information are on each product page and label. Our kitchen also handles [ALLERGENS HANDLED IN THE KITCHEN], so please check carefully if you have allergies. Store sauces as the label says, refrigerate them after opening and enjoy them by the date on the label. Don't eat anything that has leaked or seems spoiled; contact us instead.",
    ),

    heading('Jewelry care'),
    paragraph(
      'Our jewelry is made for everyday wear but needs a little care. Keep it dry and away from perfume and lotion. Some metals, such as [MATERIALS THAT MAY TARNISH], can darken naturally over time. If you have sensitive skin, check the materials listed on the product page.',
    ),

    heading('Our content'),
    paragraph(
      'The photos, text, designs and logo on this site belong to [BUSINESS NAME]. Please ask before using them. Sharing links to our products is always welcome!',
    ),

    heading('Limitation of liability'),
    paragraph(
      "If something goes wrong with an order, the most we are responsible for is the amount you paid for it. We aren't responsible for indirect losses, or for delays caused by things outside our control, such as carrier delays or extreme weather. Nothing in these terms takes away rights you have under California law that can't be limited.",
    ),

    heading('Governing law'),
    paragraph(
      'These terms are governed by the laws of the State of California. Any dispute will be handled in the courts of [YOUR COUNTY], California.',
    ),

    heading('Changes to these terms'),
    paragraph(
      'We may update these terms from time to time. The "Last updated" date above shows when they last changed. The terms shown when you placed your order apply to that order.',
    ),

    heading('Contact'),
    paragraph(
      'Questions about these terms? Get in touch through our [contact form](/contact) or at [EMAIL ADDRESS].',
    ),
  ),
}

/**
 * All starter pages, in the order they are created (and listed in the seed's
 * log). Footer order comes from each page's `sortOrder`, not from this array.
 */
export const pages: SeedPage[] = [delivery, returns, faq, contact, privacy, terms]
