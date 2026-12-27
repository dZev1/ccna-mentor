import {
  checkLabsCatalog,
  checkGenerators,
  checkContentBundle,
  LAB_CATALOG,
  type ValidationIssue,
} from '@ccna/shared'
import { bundle, generators } from '../index.ts'

const quotaByDomain = Object.fromEntries(bundle.domains.map((d) => [d.id, d.weight]))

const issues: ValidationIssue[] = [
  ...checkContentBundle(bundle),
  ...checkGenerators(bundle.topics, generators, { domainCoverage: { quotaByDomain } }),
  ...checkLabsCatalog(LAB_CATALOG, { domains: bundle.domains, topics: bundle.topics }),
]

if (issues.length > 0) {
  console.error(`content validation failed with ${issues.length} issue(s):\n`)
  for (const issue of issues) {
    console.error(`  - ${issue.path}: ${issue.message}`)
  }
  process.exit(1)
}

const domains = bundle.domains.length
const topics = bundle.topics.length
const questions = bundle.questions.length
const cards = bundle.cards.length

const byType = { single: 0, multi: 0, ordered: 0 }
for (const question of bundle.questions) byType[question.type] += 1

console.log('content ok')
console.log(`  domains    ${domains}`)
console.log(`  topics     ${topics}`)
console.log(`  generators ${generators.length}`)
console.log(
  `  questions  ${questions} (${byType.single} single, ${byType.multi} multi, ${byType.ordered} ordered)`,
)
console.log(`  cards      ${cards}`)
console.log(`  labs       ${LAB_CATALOG.length}`)
