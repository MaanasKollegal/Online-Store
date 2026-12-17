/**
 * Tiny builders for Lexical rich-text JSON, so seed data can contain formatted
 * text without hand-writing the editor's nested JSON format.
 *
 * Shape reference: what the Payload admin's rich-text editor saves. Open any
 * product in the admin, edit "Description", and compare with
 * GET /api/products/<id> to see the same structure.
 *
 * Inline formatting: every builder that takes text understands two bits of
 * Markdown-like syntax, so seed copy stays readable:
 *
 *   **bold text**            → bold
 *   [link text](/returns)    → a link (internal paths and https:// URLs)
 *
 * @example
 *   richText(
 *     heading('Delivery areas'),
 *     paragraph('See our [returns policy](/returns) for **perishable** items.'),
 *     bulletList(['**Local drop-off:** free', 'California shipping: $8']),
 *   )
 */
type TextNode = {
  type: 'text'
  text: string
  format: number // bit flags: 1 = bold, 2 = italic, ...
  detail: 0
  mode: 'normal'
  style: ''
  version: 1
}

type ElementBase = { format: ''; indent: 0; version: 1; direction: 'ltr' }

/** A Lexical link node, as saved by Payload's LinkFeature (version 3). */
type LinkNode = Omit<ElementBase, 'version'> & {
  type: 'link'
  version: 3
  fields: { linkType: 'custom'; url: string; newTab: boolean }
  children: TextNode[]
}

type InlineNode = TextNode | LinkNode

const text = (value: string, bold = false): TextNode => ({
  type: 'text',
  text: value,
  format: bold ? 1 : 0,
  detail: 0,
  mode: 'normal',
  style: '',
  version: 1,
})

const element = {
  format: '',
  indent: 0,
  version: 1,
  direction: 'ltr',
} as const satisfies ElementBase

const link = (label: string, url: string): LinkNode => ({
  ...element,
  type: 'link',
  version: 3,
  // External links open in a new tab; links within the store don't.
  fields: { linkType: 'custom', url, newTab: /^https?:\/\//.test(url) },
  children: [text(label)],
})

/**
 * Split a line into text, bold and link nodes.
 *
 * The regex finds either `**bold**` (group 1) or `[label](url)` (groups 2, 3);
 * the plain text between matches becomes ordinary text nodes.
 */
export const inline = (value: string): InlineNode[] => {
  const nodes: InlineNode[] = []
  const pattern = /\*\*(.+?)\*\*|\[([^\]]+)\]\(([^)\s]+)\)/g
  let last = 0
  for (const match of value.matchAll(pattern)) {
    const index = match.index ?? 0
    if (index > last) nodes.push(text(value.slice(last, index)))
    if (match[1] !== undefined) nodes.push(text(match[1], true))
    else nodes.push(link(match[2], match[3]))
    last = index + match[0].length
  }
  if (last < value.length) nodes.push(text(value.slice(last)))
  return nodes
}

export const paragraph = (value: string) => ({
  ...element,
  type: 'paragraph' as const,
  textFormat: 0,
  textStyle: '',
  children: inline(value),
})

/** A section heading. Pages already use <h1> for their title, so default to <h2>. */
export const heading = (value: string, tag: 'h2' | 'h3' = 'h2') => ({
  ...element,
  type: 'heading' as const,
  tag,
  children: inline(value),
})

/** A bullet list; `**Label:** rest` makes "Label:" bold, `[text](/url)` makes a link. */
export const bulletList = (items: string[]) => ({
  ...element,
  type: 'list' as const,
  listType: 'bullet' as const,
  tag: 'ul' as const,
  start: 1,
  children: items.map((item, index) => ({
    ...element,
    type: 'listitem' as const,
    value: index + 1,
    children: inline(item),
  })),
})

type Block =
  ReturnType<typeof paragraph> | ReturnType<typeof heading> | ReturnType<typeof bulletList>

/** Wrap blocks in the root node every rich-text field value starts with. */
export const richText = (...children: Block[]) => ({
  root: { ...element, type: 'root', children },
})
