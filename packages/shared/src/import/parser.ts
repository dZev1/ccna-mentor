export type ImportFormat = 'csv' | 'tsv'

export interface ParsedCard {
  readonly front: string
  readonly back: string
  readonly hint: string | null
  readonly topicId: string | null
}

export interface ParseResult {
  readonly cards: ParsedCard[]
  readonly skipped: number
}

const REQUIRED_COLUMNS = ['front', 'back'] as const

function parseRows(text: string, delimiter: ',' | '\t'): string[][] {
  const rows: string[][] = []
  let cells: string[] = []
  let current = ''
  let quoted = false

  const pushCell = (): void => {
    cells.push(current.trim())
    current = ''
  }

  const pushRow = (): void => {
    pushCell()
    if (cells.some((cell) => cell.length > 0)) {
      rows.push(cells)
    }
    cells = []
  }

  for (let i = 0; i < text.length; i += 1) {
    const char = text[i]!
    if (quoted) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          current += '"'
          i += 1
        } else {
          quoted = false
        }
      } else {
        current += char
      }
      continue
    }

    if (char === '"') {
      quoted = true
    } else if (char === delimiter) {
      pushCell()
    } else if (char === '\r' && text[i + 1] === '\n') {
      pushRow()
      i += 1
    } else if (char === '\n' || char === '\r') {
      pushRow()
    } else {
      current += char
    }
  }

  if (current.length > 0 || cells.length > 0) {
    pushRow()
  }

  return rows
}

export function parseTabular(text: string, format: ImportFormat): ParseResult {
  const delimiter = format === 'csv' ? ',' : '\t'
  const rows = parseRows(text, delimiter)
  if (rows.length === 0) return { cards: [], skipped: 0 }

  const header = rows[0]!.map((c) => c.toLowerCase())
  const colIndex = new Map(header.map((cell, i) => [cell, i]))
  for (const required of REQUIRED_COLUMNS) {
    if (!colIndex.has(required)) {
      throw new Error(
        `missing required column "${required}" (found: ${header.join(', ') || 'none'})`,
      )
    }
  }

  const frontCol = colIndex.get('front')!
  const backCol = colIndex.get('back')!
  const hintCol = colIndex.get('hint')
  const topicCol = colIndex.get('topic')

  const cards: ParsedCard[] = []
  let skipped = 0
  for (const cells of rows.slice(1)) {
    const front = cells[frontCol]?.trim() ?? ''
    const back = cells[backCol]?.trim() ?? ''
    if (front === '' || back === '') {
      skipped += 1
      continue
    }
    const hint = hintCol === undefined ? null : cells[hintCol]?.trim() || null
    const topicId = topicCol === undefined ? null : cells[topicCol]?.trim() || null
    cards.push({ front, back, hint, topicId })
  }

  return { cards, skipped }
}
