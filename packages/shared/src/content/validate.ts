import {
  ContentBundleSchema,
  type AuthoredCard,
  type AuthoredQuestion,
  type ContentBundle,
  type Domain,
  type Topic,
} from './schema.ts'
import {
  ContentValidationError,
  findDuplicates,
  normalizeOptionText,
  type ValidationIssue,
} from './issues.ts'

export { ContentValidationError, findDuplicates, type ValidationIssue } from './issues.ts'

function checkQuestion(
  question: AuthoredQuestion,
  path: string,
  issues: ValidationIssue[],
): void {
  if (question.explanation.trim().length === 0) {
    issues.push({
      path: `${path}.explanation`,
      message: 'every question must explain why the answer is correct',
    })
  }

  const optionIds = question.options.map((o) => o.id)
  const optionIdSet = new Set(optionIds)

  for (const duplicate of findDuplicates(optionIds)) {
    issues.push({
      path: `${path}.options`,
      message: `duplicate option id "${duplicate}"`,
    })
  }

  for (const duplicate of findDuplicates(
    question.options.map((o) => normalizeOptionText(o.text)),
  )) {
    issues.push({
      path: `${path}.options`,
      message: `duplicate option text "${duplicate}"`,
    })
  }

  if (findDuplicates(question.correct).length > 0) {
    issues.push({
      path: `${path}.correct`,
      message: 'the correct answer list has repeated ids',
    })
  }

  for (const id of question.correct) {
    if (!optionIdSet.has(id)) {
      issues.push({
        path: `${path}.correct`,
        message: `"${id}" is listed as correct but no such option exists`,
      })
    }
  }

  switch (question.type) {
    case 'single':
      if (question.correct.length !== 1) {
        issues.push({
          path: `${path}.correct`,
          message: `a "single" question needs exactly 1 correct option, found ${question.correct.length}`,
        })
      }
      break
    case 'multi':
      if (question.correct.length < 2) {
        issues.push({
          path: `${path}.correct`,
          message: `a "multi" question needs at least 2 correct options, found ${question.correct.length}`,
        })
      }
      break
    case 'ordered':
      if (question.correct.length !== optionIds.length) {
        issues.push({
          path: `${path}.correct`,
          message: `an "ordered" question must list every option exactly once (${optionIds.length} expected, ${question.correct.length} found)`,
        })
      }
      break
  }
}

function checkDomains(domains: readonly Domain[], issues: ValidationIssue[]): void {
  for (const duplicate of findDuplicates(domains.map((d) => d.id))) {
    issues.push({ path: 'domains', message: `duplicate domain id "${duplicate}"` })
  }

  for (const duplicate of findDuplicates(domains.map((d) => d.order))) {
    issues.push({ path: 'domains', message: `duplicate domain order "${duplicate}"` })
  }

  const total = domains.reduce((sum, d) => sum + d.weight, 0)
  if (total !== 100) {
    issues.push({
      path: 'domains',
      message: `exam domain weights must add up to 100, got ${total}`,
    })
  }

  if (domains.length !== 6) {
    issues.push({
      path: 'domains',
      message: `the 200-301 blueprint has 6 domains, found ${domains.length}`,
    })
  }
}

function checkTopics(
  topics: readonly Topic[],
  domains: readonly Domain[],
  issues: ValidationIssue[],
): void {
  const domainIds = new Set(domains.map((d) => d.id))

  for (const duplicate of findDuplicates(topics.map((t) => t.id))) {
    issues.push({ path: 'topics', message: `duplicate topic id "${duplicate}"` })
  }

  for (const topic of topics) {
    const path = `topics.${topic.id}`

    if (!domainIds.has(topic.domainId)) {
      issues.push({
        path: `${path}.domainId`,
        message: `"${topic.domainId}" is not a known domain`,
      })
    }

    if (topic.generatorIds.length === 0 && topic.note.trim().length === 0) {
      issues.push({
        path: `${path}.note`,
        message: 'a topic needs either a note or at least one registered generator',
      })
    }
  }
}

function checkQuestions(
  questions: readonly AuthoredQuestion[],
  topics: readonly Topic[],
  issues: ValidationIssue[],
): void {
  const topicIds = new Set(topics.map((t) => t.id))

  for (const duplicate of findDuplicates(questions.map((q) => q.id))) {
    issues.push({ path: 'questions', message: `duplicate question id "${duplicate}"` })
  }

  for (const question of questions) {
    const path = `questions.${question.id}`

    if (!topicIds.has(question.topicId)) {
      issues.push({
        path: `${path}.topicId`,
        message: `"${question.topicId}" is not a known topic`,
      })
    }

    checkQuestion(question, path, issues)
  }
}

function checkCards(
  cards: readonly AuthoredCard[],
  topics: readonly Topic[],
  issues: ValidationIssue[],
): void {
  const topicIds = new Set(topics.map((t) => t.id))

  for (const duplicate of findDuplicates(cards.map((c) => c.id))) {
    issues.push({ path: 'cards', message: `duplicate card id "${duplicate}"` })
  }

  for (const card of cards) {
    const path = `cards.${card.id}`

    if (!topicIds.has(card.topicId)) {
      issues.push({
        path: `${path}.topicId`,
        message: `"${card.topicId}" is not a known topic`,
      })
    }

    if (card.back.trim().length === 0) {
      issues.push({ path: `${path}.back`, message: 'a card must have an answer' })
    }
  }
}

function checkGeneratorRegistration(
  topics: readonly Topic[],
  issues: ValidationIssue[],
): void {
  for (const duplicate of findDuplicates(topics.flatMap((t) => t.generatorIds))) {
    issues.push({
      path: 'topics',
      message: `generator "${duplicate}" is registered by more than one topic`,
    })
  }
}

export function checkContentBundle(bundle: unknown): ValidationIssue[] {
  const issues: ValidationIssue[] = []
  const parsed = ContentBundleSchema.safeParse(bundle)

  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      issues.push({
        path: issue.path.join('.') || '(root)',
        message: issue.message,
      })
    }
    return issues
  }

  const { domains, topics, questions, cards } = parsed.data

  checkDomains(domains, issues)
  checkTopics(topics, domains, issues)
  checkQuestions(questions, topics, issues)
  checkCards(cards, topics, issues)
  checkGeneratorRegistration(topics, issues)

  return issues
}

export function assertValidContent(bundle: unknown): asserts bundle is ContentBundle {
  const issues = checkContentBundle(bundle)
  if (issues.length > 0) throw new ContentValidationError(issues)
}
