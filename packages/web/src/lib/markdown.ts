import { Marked, type Tokens } from 'marked'

const HTML_ESCAPE_MAP: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (char) => HTML_ESCAPE_MAP[char] ?? char)
}

function hasControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i)
    if (code <= 0x1f || code === 0x7f) {
      return true
    }
  }
  return false
}

function isSafeUrl(rawHref: string): boolean {
  const trimmed = rawHref.trim()
  if (trimmed === '' || hasControlChars(trimmed)) {
    return false
  }
  if (trimmed.startsWith('#')) {
    return true
  }
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return true
  }
  try {
    const parsed = new URL(trimmed)
    return (
      parsed.protocol === 'http:' ||
      parsed.protocol === 'https:' ||
      parsed.protocol === 'mailto:'
    )
  } catch {
    return false
  }
}

const safeMarked = new Marked({
  gfm: true,
  breaks: true,
  renderer: {
    html({ text }: Tokens.HTML | Tokens.Tag): string {
      return escapeHtml(text)
    },
    link({ href, text, tokens, autolink }: Tokens.Link): string | false {
      if (isSafeUrl(href)) {
        return false
      }
      return autolink ? escapeHtml(text) : this.parser.parseInline(tokens)
    },
    image({ href, text, tokens }: Tokens.Image): string | false {
      if (isSafeUrl(href)) {
        return false
      }
      const alt = tokens
        ? this.parser.parseInline(tokens, this.parser.textRenderer)
        : text
      return escapeHtml(alt)
    },
  },
})

export function renderSafeMarkdown(md: string): string {
  return safeMarked.parse(md) as string
}
