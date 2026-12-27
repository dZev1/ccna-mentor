import {
  DEFAULT_MIN_DISTINCT_STEMS,
  DEFAULT_VARIETY_DRAWS,
  createRng,
  type Difficulty,
  type QuestionGenerator,
} from '@ccna/shared'
import { generators, topics } from '../index.ts'

const DRAWS = DEFAULT_VARIETY_DRAWS
const MIN_DISTINCT_STEMS = DEFAULT_MIN_DISTINCT_STEMS

interface Row {
  readonly id: string
  readonly topicId: string
  readonly worst: number
  readonly perDifficulty: readonly {
    readonly difficulty: Difficulty
    readonly stems: number
  }[]
}

function measure(generator: QuestionGenerator, topicId: string, domainId: string): Row {
  const perDifficulty: { difficulty: Difficulty; stems: number }[] = []

  for (let d = generator.minDifficulty; d <= generator.maxDifficulty; d += 1) {
    const stems = new Set<string>()
    for (let run = 0; run < DRAWS; run += 1) {
      const question = generator.generate({
        rng: createRng(`${generator.id}:variety:${d}:${run}`),
        difficulty: d as Difficulty,
        topicId,
        domainId,
      })
      stems.add(question.stem)
    }
    perDifficulty.push({ difficulty: d as Difficulty, stems: stems.size })
  }

  const counts = perDifficulty.map((entry) => entry.stems)
  return {
    id: generator.id,
    topicId,
    worst: counts.length === 0 ? 0 : Math.min(...counts),
    perDifficulty,
  }
}

const rows: Row[] = []
for (const generator of generators) {
  const topic = topics.find((candidate) => candidate.generatorIds.includes(generator.id))
  if (topic === undefined) {
    rows.push({
      id: generator.id,
      topicId: '(sin topic)',
      worst: 0,
      perDifficulty: [],
    })
    continue
  }
  rows.push(measure(generator, topic.id, topic.domainId))
}

rows.sort((a, b) => a.worst - b.worst || a.id.localeCompare(b.id))

const failing = rows.filter((row) => row.worst < MIN_DISTINCT_STEMS)

console.log(
  `variety: ${rows.length} generators, min ${MIN_DISTINCT_STEMS} distinct stems per difficulty over ${DRAWS} draws\n`,
)
console.log('generator'.padEnd(28), 'topic'.padEnd(22), 'worst', 'detail')
for (const row of rows) {
  const detail = row.perDifficulty.map((e) => `d${e.difficulty}=${e.stems}`).join(' ')
  const mark = row.worst < MIN_DISTINCT_STEMS ? 'FAIL' : 'ok  '
  console.log(`${row.id.padEnd(28)} ${row.topicId.padEnd(22)} ${mark} ${detail}`)
}

console.log(`\n${failing.length} generator(s) below the threshold`)

const topicRows = topics
  .map((topic) => {
    const stems = new Set<string>()
    for (const generator of generators) {
      if (!topic.generatorIds.includes(generator.id)) continue
      for (let d = generator.minDifficulty; d <= generator.maxDifficulty; d += 1) {
        for (let run = 0; run < DRAWS; run += 1) {
          stems.add(
            generator.generate({
              rng: createRng(`${generator.id}:variety:${d}:${run}`),
              difficulty: d as Difficulty,
              topicId: topic.id,
              domainId: topic.domainId,
            }).stem,
          )
        }
      }
    }
    return { topicId: topic.id, domainId: topic.domainId, stems: stems.size }
  })
  .sort((a, b) => a.stems - b.stems)

console.log('\nunique stems per topic')
for (const row of topicRows) {
  console.log(`${row.topicId.padEnd(28)} ${row.domainId.padEnd(6)} ${row.stems}`)
}

if (failing.length > 0) process.exit(1)
