import { index, integer, real, sqliteTable, text } from 'drizzle-orm/sqlite-core'

export const domains = sqliteTable('domains', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  weight: integer('weight').notNull(),
  order: integer('order').notNull(),
  objectives: text('objectives', { mode: 'json' }).$type<string[]>().notNull(),
})

export const topics = sqliteTable(
  'topics',
  {
    id: text('id').primaryKey(),
    domainId: text('domain_id')
      .notNull()
      .references(() => domains.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    objectives: text('objectives', { mode: 'json' }).$type<string[]>().notNull(),
    note: text('note').notNull(),
    generatorIds: text('generator_ids', { mode: 'json' }).$type<string[]>().notNull(),
  },
  (table) => [index('topics_domain_id_idx').on(table.domainId)],
)

export const questions = sqliteTable(
  'questions',
  {
    id: text('id').primaryKey(),
    topicId: text('topic_id')
      .notNull()
      .references(() => topics.id, { onDelete: 'cascade' }),
    type: text('type', { enum: ['single', 'multi', 'ordered'] }).notNull(),
    stem: text('stem').notNull(),
    options: text('options', { mode: 'json' })
      .$type<{ id: string; text: string }[]>()
      .notNull(),
    correct: text('correct', { mode: 'json' }).$type<string[]>().notNull(),
    explanation: text('explanation').notNull(),
    difficulty: integer('difficulty').notNull(),
    tags: text('tags', { mode: 'json' }).$type<string[]>().notNull(),
    source: text('source', { enum: ['original', 'imported', 'custom'] }).notNull(),
  },
  (table) => [index('questions_topic_id_idx').on(table.topicId)],
)

export const cards = sqliteTable(
  'cards',
  {
    id: text('id').primaryKey(),
    topicId: text('topic_id')
      .notNull()
      .references(() => topics.id, { onDelete: 'cascade' }),
    front: text('front').notNull(),
    back: text('back').notNull(),
    hint: text('hint'),
    source: text('source', { enum: ['original', 'imported', 'custom'] }).notNull(),
  },
  (table) => [index('cards_topic_id_idx').on(table.topicId)],
)

export const contentMeta = sqliteTable('content_meta', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
})

export const settings = sqliteTable('settings', {
  key: text('key').primaryKey(),
  value: text('value', { mode: 'json' }).$type<unknown>().notNull(),
})

export const imports = sqliteTable('imports', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  format: text('format').notNull(),
  importedAt: text('imported_at').notNull(),
  itemCount: integer('item_count').notNull(),
})

export const attempts = sqliteTable(
  'attempts',
  {
    id: text('id').primaryKey(),
    kind: text('kind', { enum: ['practice', 'exam'] }).notNull(),
    seed: text('seed').notNull(),
    count: integer('count').notNull(),
    cutoff: integer('cutoff').notNull(),
    startedAt: text('started_at').notNull(),
    finishedAt: text('finished_at'),
    durationMs: integer('duration_ms'),
    rawScore: real('raw_score'),
    scaledScore: integer('scaled_score'),
    passed: integer('passed'),
    breakdown: text('breakdown', { mode: 'json' }).$type<
      { domainId: string; total: number; correct: number; accuracy: number }[]
    >(),
  },
  (table) => [
    index('attempts_started_at_idx').on(table.startedAt),
    index('attempts_finished_at_idx').on(table.finishedAt),
  ],
)

export const attemptItems = sqliteTable(
  'attempt_items',
  {
    id: text('id').primaryKey(),
    attemptId: text('attempt_id')
      .notNull()
      .references(() => attempts.id, { onDelete: 'cascade' }),
    itemIndex: integer('item_index').notNull(),
    source: text('source', { enum: ['authored', 'generated'] }).notNull(),
    questionId: text('question_id').notNull(),
    type: text('type', { enum: ['single', 'multi', 'ordered'] }).notNull(),
    stem: text('stem').notNull(),
    options: text('options', { mode: 'json' })
      .$type<{ id: string; text: string }[]>()
      .notNull(),
    correct: text('correct', { mode: 'json' }).$type<string[]>().notNull(),
    explanation: text('explanation').notNull(),
    difficulty: integer('difficulty').notNull(),
    domainId: text('domain_id').notNull(),
    topicId: text('topic_id').notNull(),
    tags: text('tags', { mode: 'json' }).$type<string[]>().notNull(),
    chosen: text('chosen', { mode: 'json' }).$type<string[]>(),
    correctFlag: integer('correct_flag'),
    timeMs: integer('time_ms'),
    flagged: integer('flagged').notNull().default(0),
  },
  (table) => [index('attempt_items_attempt_id_idx').on(table.attemptId)],
)

export const srsCards = sqliteTable(
  'srs_cards',
  {
    cardId: text('card_id')
      .primaryKey()
      .references(() => cards.id, { onDelete: 'cascade' }),
    fsrsState: text('fsrs_state').notNull(),
    due: text('due').notNull(),
    stability: real('stability').notNull(),
    difficulty: real('difficulty').notNull(),
    reps: integer('reps').notNull(),
    lapses: integer('lapses').notNull(),
    source: text('source').notNull().default('fsrs-6'),
  },
  (table) => [index('srs_cards_due_idx').on(table.due)],
)

export const reviewLog = sqliteTable(
  'review_log',
  {
    id: text('id').primaryKey(),
    cardId: text('card_id')
      .notNull()
      .references(() => cards.id, { onDelete: 'cascade' }),
    ts: text('ts').notNull(),
    grade: integer('grade').notNull(),
    durationMs: integer('duration_ms').notNull(),
    mode: text('mode').notNull().default('review'),
    state: integer('state').notNull(),
    scheduledDays: integer('scheduled_days').notNull(),
    stability: real('stability').notNull(),
    difficulty: real('difficulty').notNull(),
  },
  (table) => [index('review_log_card_id_idx').on(table.cardId)],
)

export const labSessions = sqliteTable(
  'lab_sessions',
  {
    id: text('id').primaryKey(),
    labId: text('lab_id').notNull(),
    status: text('status', {
      enum: ['in-progress', 'downloaded', 'deployed', 'solved', 'gave-up'],
    }).notNull(),
    startedAt: text('started_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [index('lab_sessions_lab_id_idx').on(table.labId)],
)

export const subnetSessions = sqliteTable('subnet_sessions', {
  id: text('id').primaryKey(),
  ts: text('ts').notNull(),
  type: text('type').notNull(),
  difficulty: integer('difficulty').notNull(),
  seed: text('seed').notNull(),
  score: integer('score').notNull(),
  durationMs: integer('duration_ms').notNull(),
})

export const showSessions = sqliteTable('show_sessions', {
  id: text('id').primaryKey(),
  ts: text('ts').notNull(),
  type: text('type').notNull(),
  difficulty: integer('difficulty').notNull(),
  seed: text('seed').notNull(),
  score: integer('score').notNull(),
  durationMs: integer('duration_ms').notNull(),
})

export const schema = {
  attempts,
  attemptItems,
  domains,
  topics,
  questions,
  cards,
  contentMeta,
  settings,
  imports,
  srsCards,
  reviewLog,
  labSessions,
  subnetSessions,
  showSessions,
}
