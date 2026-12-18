/**
 * Sample catalog for the prototype: 3 collections and 13 products (12
 * published, 1 draft). Every name, price and number here is made up; replace
 * it all in the admin, or edit this file and run `npm run seed:reset`.
 *
 * Prices are in cents (the ecommerce plugin stores money as whole numbers of
 * the smallest unit, so $68.00 is 6800). This avoids floating-point rounding.
 */
import type { Motif } from './images'
import { bulletList, paragraph, richText } from './richText'

export type SeedCategory = {
  key: string
  title: string
  tagline: string
  description: string
  sortOrder: number
  motif: Motif
  colors: { background: string; ink: string }
}

export type SeedProduct = {
  title: string
  category: string // SeedCategory.key
  priceInUSD: number
  compareAtPriceInUSD?: number
  inventory: number
  featured?: boolean
  draft?: boolean
  shortDescription: string
  description: ReturnType<typeof richText>
  photos: { motif: Motif; background: string; ink: string }[]
}

export const categories: SeedCategory[] = [
  {
    key: 'clothing',
    title: 'Clothing',
    tagline: 'Easy, breathable pieces for every day',
    description: 'Small-batch tops, dresses and separates in soft natural fabrics.',
    sortOrder: 1,
    motif: 'dress',
    colors: { background: '#F3E3DA', ink: '#8A4B3C' },
  },
  {
    key: 'sauces',
    title: 'Sauces',
    tagline: 'Homemade, small-batch and full of flavor',
    description:
      'Hot sauces, chutneys and chili crisps made in small batches. Delivered locally and within California.',
    sortOrder: 2,
    motif: 'bottle',
    colors: { background: '#F6E7C8', ink: '#B5451B' },
  },
  {
    key: 'jewelry',
    title: 'Jewelry',
    tagline: 'Light pieces to finish an outfit',
    description: 'Earrings, anklets and small accessories in brass, silver and pearl.',
    sortOrder: 3,
    motif: 'hoops',
    colors: { background: '#E4E7EE', ink: '#6B5B3E' },
  },
]

const clothingCare = bulletList([
  '**Fabric:** 100% cotton',
  '**Care:** cold machine wash, hang to dry',
  '**Fit:** relaxed; size down for a closer fit',
])

export const products: SeedProduct[] = [
  // ----- Clothing -----
  {
    title: 'Linen Wrap Dress',
    category: 'clothing',
    priceInUSD: 6800,
    inventory: 6,
    featured: true,
    shortDescription: 'A midi wrap dress in washed linen with a tie waist and flutter sleeves.',
    description: richText(
      paragraph(
        'Cut from pre-washed linen that gets softer with every wear. The wrap front adjusts to fit.',
      ),
      bulletList([
        '**Fabric:** 100% linen',
        '**Care:** gentle machine wash, line dry',
        '**Sizes:** XS to XL',
      ]),
    ),
    photos: [
      { motif: 'dress', background: '#F3E3DA', ink: '#8A4B3C' },
      { motif: 'dress', background: '#EADBD0', ink: '#6E3A2E' },
    ],
  },
  {
    title: 'Embroidered Cotton Top',
    category: 'clothing',
    priceInUSD: 4200,
    inventory: 10,
    shortDescription: 'A loose cotton top with hand embroidery around the neckline.',
    description: richText(
      paragraph(
        'Light and easy for warm days. Each piece is embroidered by hand, so no two are exactly alike.',
      ),
      clothingCare,
    ),
    photos: [{ motif: 'top', background: '#E8EFE6', ink: '#4F6B4A' }],
  },
  {
    title: 'Block-Print Palazzo Pants',
    category: 'clothing',
    priceInUSD: 4800,
    inventory: 2,
    shortDescription: 'Wide-leg pants in a hand block-printed cotton with an elastic waist.',
    description: richText(
      paragraph('Flowy, comfortable and printed by hand with carved wooden blocks.'),
      clothingCare,
    ),
    photos: [{ motif: 'pants', background: '#E3E8F2', ink: '#3E4E7A' }],
  },
  {
    title: 'Silk Blend Scarf',
    category: 'clothing',
    priceInUSD: 2800,
    compareAtPriceInUSD: 3600,
    inventory: 8,
    featured: true,
    shortDescription: 'A light silk-blend scarf with a soft fringe. On sale this month.',
    description: richText(
      paragraph('Wear it as a scarf, a shawl or a hair wrap.'),
      bulletList(['**Fabric:** silk and modal blend', '**Size:** 70 × 180 cm']),
    ),
    photos: [{ motif: 'scarf', background: '#F1E4EC', ink: '#8E4A6B' }],
  },

  // ----- Sauces -----
  {
    title: 'Mango Habanero Hot Sauce',
    category: 'sauces',
    priceInUSD: 1100,
    inventory: 24,
    shortDescription: 'Sweet ripe mango with a slow habanero burn. 5 oz bottle.',
    description: richText(
      paragraph('Great on tacos, eggs and grilled chicken.'),
      bulletList([
        '**Heat:** hot',
        '**Size:** 5 oz (148 ml)',
        '**Storage:** refrigerate after opening',
      ]),
    ),
    photos: [
      { motif: 'bottle', background: '#FBE8C8', ink: '#D9811E' },
      { motif: 'bottle', background: '#F7DDB2', ink: '#B5651B' },
    ],
  },
  {
    title: 'Smoky Chipotle Salsa',
    category: 'sauces',
    priceInUSD: 900,
    inventory: 18,
    shortDescription: 'Roasted tomato and chipotle salsa with a gentle smoky heat. 12 oz jar.',
    description: richText(
      paragraph('Fire-roasted tomatoes, chipotle peppers, garlic and lime.'),
      bulletList(['**Heat:** medium', '**Size:** 12 oz jar']),
    ),
    photos: [{ motif: 'jar', background: '#F5DED6', ink: '#9C3B26' }],
  },
  {
    title: 'Garlic Chili Crisp',
    category: 'sauces',
    priceInUSD: 1400,
    inventory: 12,
    featured: true,
    shortDescription: 'Crunchy fried garlic and chili flakes in aromatic oil. 8 oz jar.',
    description: richText(
      paragraph('Spoon it over noodles, rice, eggs or ice cream (really).'),
      bulletList(['**Heat:** medium', '**Size:** 8 oz jar']),
    ),
    photos: [{ motif: 'jar', background: '#F6E2CF', ink: '#A1371F' }],
  },
  {
    title: 'Tamarind Date Chutney',
    category: 'sauces',
    priceInUSD: 1000,
    inventory: 3,
    shortDescription: 'Sweet and tangy tamarind chutney with dates and roasted cumin. 8 oz jar.',
    description: richText(
      paragraph('The classic chaat chutney. Also great as a glaze.'),
      bulletList(['**Heat:** mild', '**Size:** 8 oz jar']),
    ),
    photos: [{ motif: 'jar', background: '#EFE0D3', ink: '#5E3A22' }],
  },

  // ----- Jewelry -----
  {
    title: 'Hammered Brass Hoops',
    category: 'jewelry',
    priceInUSD: 2400,
    inventory: 9,
    featured: true,
    shortDescription: 'Lightweight hand-hammered brass hoops, 1.5 in across.',
    description: richText(
      paragraph('Hand-hammered so they catch the light. Nickel-free hooks.'),
      bulletList(['**Material:** brass', '**Size:** 1.5 in (38 mm)']),
    ),
    photos: [{ motif: 'hoops', background: '#F2EAD7', ink: '#B08A3E' }],
  },
  {
    title: 'Freshwater Pearl Studs',
    category: 'jewelry',
    priceInUSD: 3200,
    inventory: 5,
    shortDescription: 'Simple freshwater pearl studs on sterling silver posts.',
    description: richText(
      paragraph('Everyday pearls. Each one has a slightly different shape.'),
      bulletList(['**Material:** freshwater pearl, sterling silver']),
    ),
    photos: [{ motif: 'studs', background: '#ECEEF2', ink: '#C9C3B6' }],
  },
  {
    title: 'Beaded Anklet',
    category: 'jewelry',
    priceInUSD: 1800,
    inventory: 0,
    shortDescription: 'A delicate anklet with tiny glass beads and an adjustable chain.',
    description: richText(
      paragraph('Sold out for now: message us on WhatsApp to hear when it is back.'),
    ),
    photos: [{ motif: 'anklet', background: '#E2EEF0', ink: '#2F7A86' }],
  },
  {
    title: 'Oxidized Silver Jhumkas',
    category: 'jewelry',
    priceInUSD: 3600,
    inventory: 4,
    shortDescription: 'Bell-shaped drop earrings in oxidized silver.',
    description: richText(
      paragraph('Statement earrings that still feel light.'),
      bulletList(['**Material:** oxidized 925 silver']),
    ),
    photos: [{ motif: 'drops', background: '#E6E6EA', ink: '#55555F' }],
  },

  // A draft: visible in the admin, hidden from shoppers until published.
  {
    title: 'Cardamom Chai Syrup',
    category: 'sauces',
    priceInUSD: 1200,
    inventory: 10,
    draft: true,
    shortDescription: 'Coming soon: a spiced chai syrup for lattes and desserts.',
    description: richText(
      paragraph('This product is a draft. Publish it in the admin to show it in the store.'),
    ),
    photos: [{ motif: 'bottle', background: '#F1E6D6', ink: '#7A5230' }],
  },
]

/** Text for Admin → Site settings. */
export const siteSettings = {
  storeName: 'Sample Store',
  tagline: 'Clothing, sauces and small jewelry, made with care',
  accentColor: '#8A4B3C',
  heroHeading: 'Made with care, delivered to your door',
  heroText:
    'Small-batch clothing, sauces and jewelry. Local drop-off nearby, and delivery anywhere in California.',
  announcement: 'This is sample data. Change any of it in the admin at /admin.',
  about: richText(
    paragraph('We are a small home business making clothes, sauces and jewelry in small batches.'),
    paragraph(
      'We started by selling to friends over WhatsApp. This site makes it easier to see everything we have in one place.',
    ),
  ),
  contactEmail: 'hello@example.com',
  // 555-01xx numbers are reserved for fiction, so this never reaches a real person.
  whatsappNumber: '14155550123',
}

// -----------------------------------------------------------------------------
// Phase 2: delivery options, checkout settings and sample orders
// -----------------------------------------------------------------------------

/**
 * Sample delivery options (Admin → Orders → Delivery options). Fees are in
 * cents like product prices. Review every one before taking real orders:
 * the drop-off ZIP area and pickup details are placeholders.
 */
export const deliveryMethods = [
  {
    name: 'California shipping',
    type: 'shipping' as const,
    description: 'Tracked USPS Ground Advantage to any address in California.',
    estimate: '3–5 business days',
    fee: 800,
    freeOver: 7500,
    allowedStates: ['CA' as const],
    active: true,
    sortOrder: 10,
  },
  {
    name: 'Local drop-off',
    type: 'local_delivery' as const,
    description:
      'We bring it to your door and text you a time. (Store owner: set your ZIP code area in the admin before going live.)',
    estimate: 'Within 2 days',
    fee: 500,
    allowedStates: ['CA' as const],
    // Left empty on purpose: the owner fills in their real ZIP codes.
    allowedZipCodes: '',
    active: true,
    sortOrder: 20,
  },
  {
    name: 'Pickup',
    type: 'pickup' as const,
    description: 'Collect your order from us for free.',
    estimate: 'Ready in 1–2 days',
    fee: 0,
    pickupInstructions:
      'Placeholder: replace with your pickup address and hours, e.g. "123 Example St, Saturdays 10am–2pm. Text us when you arrive."',
    // Off until the owner adds real pickup details.
    active: false,
    sortOrder: 30,
  },
]

/**
 * Admin → Orders → Checkout settings. The same as the field defaults, except
 * the payment instructions: the field's default still says "No payment is
 * taken online yet" (Phase 2 wording), which would contradict the card option
 * once Stripe is on. The default itself is left alone because changing a
 * column default makes Payload's dev push rebuild the table, which breaks the
 * in-place upgrade from a Phase 2 database (see CheckoutSettings.ts).
 */
export const checkoutSettings = {
  acceptingOrders: true,
  pausedMessage: 'We are not taking new orders right now. Please check back soon!',
  // Card payments stay off until Stripe keys are in .env and the owner picks
  // "Card or pay after ordering" here (docs/STRIPE.md).
  paymentOptions: 'pay_later' as const,
  paymentInstructions:
    "After you order, we'll text or email you to arrange payment by Venmo, Zelle or cash on drop-off.",
  maxQuantityPerItem: 10,
  firstOrderNumber: 1001,
}

/** What happens to a sample order after it is placed, to show each stage in the admin. */
export type SampleOrderStage = 'new' | 'preparing' | 'shipped' | 'cancelled'

export type SampleOrder = {
  stage: SampleOrderStage
  /** Product titles (from `products` above) and quantities. */
  items: { title: string; quantity: number }[]
  /** Name of one of the `deliveryMethods` above. */
  delivery: string
  customer: { name: string; email: string; phone?: string; note?: string }
  /** Needed for shipping and drop-off; omitted for pickup. */
  address?: {
    addressLine1: string
    addressLine2?: string
    city: string
    state: 'CA'
    postalCode: string
  }
}

/**
 * Sample orders, placed through the real checkout code (placeOrder), so they
 * have proper numbers, totals, stock deductions and history. All people and
 * addresses are made up (example.com emails, 555-01xx phone numbers).
 */
export const sampleOrders: SampleOrder[] = [
  {
    stage: 'new',
    items: [
      { title: 'Garlic Chili Crisp', quantity: 2 },
      { title: 'Mango Habanero Hot Sauce', quantity: 1 },
    ],
    delivery: 'Local drop-off',
    customer: {
      name: 'Maya Fernandez',
      email: 'maya@example.com',
      phone: '(415) 555-0142',
      note: 'Please leave it with the front desk if I am out.',
    },
    address: {
      addressLine1: '742 Valencia St',
      addressLine2: 'Apt 3',
      city: 'San Francisco',
      state: 'CA',
      postalCode: '94110',
    },
  },
  {
    stage: 'preparing',
    items: [{ title: 'Embroidered Cotton Top', quantity: 1 }],
    delivery: 'Local drop-off',
    customer: { name: 'Priya Shah', email: 'priya@example.com', phone: '(510) 555-0178' },
    address: {
      addressLine1: '1200 Shattuck Ave',
      city: 'Berkeley',
      state: 'CA',
      postalCode: '94709',
    },
  },
  {
    stage: 'shipped',
    items: [
      { title: 'Linen Wrap Dress', quantity: 1 },
      { title: 'Hammered Brass Hoops', quantity: 1 },
    ],
    delivery: 'California shipping',
    customer: { name: 'Jordan Lee', email: 'jordan@example.com' },
    address: {
      addressLine1: '88 Ocean Ave',
      city: 'Santa Monica',
      state: 'CA',
      postalCode: '90401',
    },
  },
  {
    stage: 'cancelled',
    items: [{ title: 'Tamarind Date Chutney', quantity: 1 }],
    delivery: 'California shipping',
    customer: { name: 'Sam Rivera', email: 'sam@example.com', phone: '(213) 555-0119' },
    address: {
      addressLine1: '500 S Main St',
      city: 'Los Angeles',
      state: 'CA',
      postalCode: '90013',
    },
  },
]
