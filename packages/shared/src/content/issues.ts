export interface ValidationIssue {
  readonly path: string
  readonly message: string
}

export class ContentValidationError extends Error {
  readonly issues: readonly ValidationIssue[]

  constructor(issues: readonly ValidationIssue[]) {
    super(
      `Invalid content (${issues.length} ${issues.length === 1 ? 'issue' : 'issues'}):\n` +
        issues.map((i) => `  - ${i.path}: ${i.message}`).join('\n'),
    )
    this.name = 'ContentValidationError'
    this.issues = issues
  }
}

export function findDuplicates<T>(values: readonly T[]): T[] {
  const seen = new Set<T>()
  const duplicates = new Set<T>()
  for (const value of values) {
    if (seen.has(value)) duplicates.add(value)
    seen.add(value)
  }
  return [...duplicates]
}

export function normalizeOptionText(text: string): string {
  return text.trim().replace(/\s+/g, ' ').toLowerCase()
}
