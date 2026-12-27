import { useCallback, useEffect, useMemo, useState } from 'react'
import type { Meta, MetaTopic } from '@ccna/shared'
import { fetchMeta, fetchTopic, type TopicDetail } from '../api.ts'
import { ContentEditor } from '../components/ContentEditor.tsx'
import { errorMessage } from '../hooks/useApi.ts'
import { useI18n } from '../i18n/index.ts'
import { renderSafeMarkdown } from '../lib/markdown.ts'

export function Content() {
  const { t } = useI18n()
  const [meta, setMeta] = useState<Meta | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [detail, setDetail] = useState<TopicDetail | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [refreshTick, setRefreshTick] = useState(0)

  const handleContentChanged = useCallback(() => {
    setRefreshTick((tick) => tick + 1)
  }, [])

  useEffect(() => {
    let alive = true
    fetchMeta()
      .then((data) => {
        if (alive) setMeta(data)
      })
      .catch((reason: unknown) => {
        if (alive) setError(errorMessage(String(reason)))
      })
    return () => {
      alive = false
    }
  }, [refreshTick])

  useEffect(() => {
    if (selected === null) {
      setDetail(null)
      return
    }
    let alive = true
    setError(null)
    fetchTopic(selected)
      .then((data) => {
        if (alive) setDetail(data)
      })
      .catch((reason: unknown) => {
        if (alive) setError(errorMessage(String(reason)))
      })
    return () => {
      alive = false
    }
  }, [selected, refreshTick])

  const topics = useMemo(() => meta?.domains.flatMap((d) => d.topics) ?? [], [meta])

  if (meta === null && error !== null) {
    return (
      <section className="rounded-lg border border-warn/40 bg-warn/10 p-4 text-sm text-warn">
        {error}
      </section>
    )
  }

  if (meta === null) {
    return <p className="text-sm text-ink-muted">{t('content.loading')}</p>
  }

  return (
    <div className="flex flex-col gap-4">
      <header>
        <h2 className="text-lg font-medium">{t('content.title')}</h2>
        <p className="text-sm text-ink-muted">{t('content.subtitle')}</p>
      </header>

      {error !== null ? (
        <section className="rounded-lg border border-warn/40 bg-warn/10 p-4 text-sm text-warn">
          {error}
        </section>
      ) : null}

      <ContentEditor onContentChanged={handleContentChanged} />

      {selected === null ? (
        <TopicList meta={meta} topics={topics} onSelect={setSelected} />
      ) : (
        <TopicDetailView
          detail={detail}
          topics={topics}
          selected={selected}
          onBack={() => setSelected(null)}
        />
      )}
    </div>
  )
}

function TopicList({
  meta,
  topics,
  onSelect,
}: {
  meta: Meta
  topics: MetaTopic[]
  onSelect: (id: string) => void
}) {
  const { t } = useI18n()

  return (
    <div className="flex flex-col gap-4">
      {meta.domains
        .filter((domain) => domain.topics.length > 0)
        .map((domain) => (
          <section key={domain.id} className="rounded-lg bg-surface-raised p-4">
            <h3 className="text-sm font-medium tracking-wide uppercase text-ink-muted">
              {domain.order}. {domain.name}
            </h3>
            <ul className="mt-2 flex flex-col">
              {domain.topics.map((topic) => (
                <li key={topic.id}>
                  <button
                    type="button"
                    onClick={() => onSelect(topic.id)}
                    className="flex w-full items-baseline justify-between gap-3 rounded-md px-2 py-2 text-left text-sm hover:bg-surface"
                  >
                    <span>{topic.name}</span>
                    <span className="shrink-0 text-xs tabular-nums text-ink-muted">
                      {t('content.topicCounts', {
                        questions: topic.questionCount,
                        cards: topic.cardCount,
                      })}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
      {topics.length === 0 ? (
        <p className="text-sm text-ink-muted">{t('content.noTopics')}</p>
      ) : null}
    </div>
  )
}

function TopicDetailView({
  detail,
  topics,
  selected,
  onBack,
}: {
  detail: TopicDetail | null
  topics: MetaTopic[]
  selected: string
  onBack: () => void
}) {
  const { t } = useI18n()
  const topic = topics.find((item) => item.id === selected)
  const objectivesHeading = t('content.objectivesHeading')
  const markdown = useMemo(() => {
    const note = detail?.note ?? ''
    const header = topic === undefined ? '' : `# ${topic.name}\n`
    const objectives =
      (detail?.objectives.length ?? 0) > 0
        ? `\n## ${objectivesHeading}\n${(detail?.objectives ?? [])
            .map((objective) => `- ${objective}`)
            .join('\n')}\n`
        : ''
    return renderSafeMarkdown(`${header}${objectives}\n${note}`)
  }, [detail, objectivesHeading, topic])

  return (
    <div className="flex flex-col gap-4">
      <button
        type="button"
        onClick={onBack}
        className="self-start rounded-md px-2 py-1 text-sm text-accent hover:bg-surface-raised"
      >
        {t('content.backToTopics')}
      </button>

      {detail === null ? (
        <p className="text-sm text-ink-muted">{t('content.loadingTopic')}</p>
      ) : (
        <article className="rounded-lg bg-surface-raised p-6">
          <h2 className="text-lg font-medium">{detail.name}</h2>
          <p className="text-xs text-ink-muted">
            {t('content.detailCounts', {
              questions: detail.questions.length,
              cards: detail.cards.length,
              generators: detail.generatorIds.length,
            })}
          </p>
          <div
            className="md mt-4 flex flex-col gap-4 text-sm leading-relaxed"
            dangerouslySetInnerHTML={{ __html: markdown }}
          />
        </article>
      )}
    </div>
  )
}
