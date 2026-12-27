import {
  ContentValidationError,
  assertValidContent,
  checkGenerators,
  type ContentBundle,
} from '@ccna/shared'
import { cards } from './cards.ts'
import { domains } from './domains.ts'
import { questions } from './questions.ts'
import { topics } from './topics.ts'
import { generators } from './generators/index.ts'

export const bundle: ContentBundle = {
  domains,
  topics,
  questions,
  cards,
}

export { cards, domains, generators, questions, topics }

export function validatedBundle(): ContentBundle {
  assertValidContent(bundle)
  const quotaByDomain = Object.fromEntries(bundle.domains.map((d) => [d.id, d.weight]))
  const generatorIssues = checkGenerators(bundle.topics, generators, {
    domainCoverage: { quotaByDomain },
  })
  if (generatorIssues.length > 0) {
    throw new ContentValidationError(generatorIssues)
  }
  return bundle
}
