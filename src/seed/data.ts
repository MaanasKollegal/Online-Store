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
  // Default meta description for search results and link previews (pages
  // with their own summary override it; see src/lib/seo.ts). No [PLACEHOLDERS]
  // here: site settings have no "contains placeholder text" flag, so nothing
  // would highlight a forgotten one, and it would show up as-is in Google.
  seoDescription:
    'Small-batch clothing, sauces and jewelry from a California home business, with local drop-off and delivery across California.',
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
