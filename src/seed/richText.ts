/**
 * Tiny builders for Lexical rich-text JSON, so seed data can contain formatted
 * text without hand-writing the editor's nested JSON format.
 *
 * Shape reference: what the Payload admin's rich-text editor saves. Open any
 * product in the admin, edit "Description", and compare with
 * GET /api/products/<id> to see the same structure.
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

export const paragraph = (value: string) => ({
  ...element,
  type: 'paragraph' as const,
  textFormat: 0,
  textStyle: '',
  children: [text(value)],
})

/** A bullet list; `**Label:** rest` makes "Label:" bold. */
export const bulletList = (items: string[]) => ({
  ...element,
  type: 'list' as const,
  listType: 'bullet' as const,
  tag: 'ul' as const,
  start: 1,
  children: items.map((item, index) => {
    const match = /^\*\*(.+?)\*\*\s*(.*)$/.exec(item)
    return {
      ...element,
      type: 'listitem' as const,
      value: index + 1,
      children: match ? [text(match[1], true), text(` ${match[2]}`)] : [text(item)],
    }
  }),
})

type Block = ReturnType<typeof paragraph> | ReturnType<typeof bulletList>

/** Wrap blocks in the root node every rich-text field value starts with. */
export const richText = (...children: Block[]) => ({
  root: { ...element, type: 'root', children },
})
